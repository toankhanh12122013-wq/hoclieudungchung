import { NextResponse } from "next/server";
import { and, eq, inArray, or } from "drizzle-orm";
import { exams, questions } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import { canViewExam } from "@/lib/sharing";
import {
  chapterHasEvidence,
  extractQuestions,
  isLegacyChapter,
  questionText,
  type BankContent,
} from "@/lib/question-bank";
import type { ExamParts } from "@/lib/exam-types";
import { convertFiguresToBlob } from "@/lib/figure-blob";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST — tách câu vào ngân hàng của mình.
 * { examId } tách một đề (đề của mình hoặc đề dùng chung);
 * { all: true } tách tất cả đề của mình. Câu trùng nội dung tự bỏ qua.
 */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    let examRows;
    if (body?.all === true) {
      examRows = await db
        .select()
        .from(exams)
        .where(eq(exams.teacherId, session.id));
    } else {
      const examId = Number(body?.examId);
      if (!Number.isFinite(examId))
        return errorResponse("Thiếu mã đề cần tách câu.", 400);
      examRows = await db
        .select()
        .from(exams)
        .where(
          and(
            eq(exams.id, examId),
            or(eq(exams.teacherId, session.id), eq(exams.shared, true))
          )
        );
      if (examRows.length === 0 || !canViewExam(examRows[0], session.id))
        return errorResponse("Không tìm thấy đề hoặc đề chưa được chia sẻ.", 404);
    }
    if (examRows.length === 0)
      return errorResponse("Chưa có đề nào để tách câu.", 400);

    const existing = await db
      .select({
        id: questions.id,
        contentHash: questions.contentHash,
        grade: questions.grade,
        chapter: questions.chapter,
      })
      .from(questions)
      .where(eq(questions.teacherId, session.id));
    const known = new Set(existing.map((r) => r.contentHash));
    const existingByHash = new Map(existing.map((r) => [r.contentHash, r]));
    // Nhãn chương cũ gắn bằng luật đoán lỏng (vd câu nhị thức bị gắn
    // "Dãy số – Cấp số" vì chữ "số hạng") vẫn nằm trong ngân hàng và
    // lọc/ma trận dùng thẳng nhãn đó. Khi tách lại, câu trùng không
    // chèn mới nhưng được rà nhãn: nhãn cũ không có bằng chứng trong
    // nội dung thì gắn lại theo luật chặt; nhãn có bằng chứng (kể cả
    // thầy tự sửa) giữ nguyên.
    const retagByChapter = new Map<string, number[]>(); // khóa "khối|chuyên đề"
    const retagSeen = new Set<number>();

    let added = 0;
    let skipped = 0;
    const perExam: { title: string; added: number; skipped: number }[] = [];
    // Gom mọi câu mới rồi chèn hàng loạt theo lô 100 câu: chèn từng câu
    // một với kho vài chục đề dễ vượt thời gian chờ của Vercel và tách dở dang.
    const pending: {
      teacherId: number;
      type: string;
      content: unknown;
      grade: string;
      chapter: string;
      level: string;
      sourceTitle: string;
      contentHash: string;
    }[] = [];
    for (const exam of examRows) {
      const items = extractQuestions(
        (exam.parts || {}) as ExamParts,
        exam.title,
        exam.grade
      );
      let a = 0;
      let s = 0;
      for (const item of items) {
        if (known.has(item.contentHash)) {
          s++;
          const old = existingByHash.get(item.contentHash);
          // Gắn lại khi: chưa có khối, nhãn tên cũ trước khi đối chiếu
          // mục lục SGK KNTT (vd "Mũ – Logarit", "Vectơ và tọa độ Oxyz"
          // gộp chương II+V Toán 12), chưa phân loại, hoặc nhãn cũ không
          // có bằng chứng nội dung. Nhãn thầy tự sửa theo tên chương
          // sách, có bằng chứng, thì giữ nguyên.
          const genericOld = old && isLegacyChapter(old.chapter);
          if (
            old &&
            !retagSeen.has(old.id) &&
            (old.chapter !== item.chapter || (item.grade && old.grade !== item.grade)) &&
            (!old.grade ||
              genericOld ||
              old.chapter === "Chưa phân loại" ||
              !chapterHasEvidence(
                old.chapter,
                questionText(item.type, item.content as BankContent)
              ))
          ) {
            retagSeen.add(old.id);
            const key = `${item.grade}|${item.chapter}`;
            const ids = retagByChapter.get(key) || [];
            ids.push(old.id);
            retagByChapter.set(key, ids);
          }
          continue;
        }
        known.add(item.contentHash);
        pending.push({
          teacherId: session.id,
          type: item.type,
          content: item.content,
          grade: item.grade,
          chapter: item.chapter,
          level: item.level,
          sourceTitle: item.sourceTitle.slice(0, 256),
          contentHash: item.contentHash,
        });
        a++;
      }
      skipped += s;
      perExam.push({ title: exam.title, added: a, skipped: s });
    }
    for (const item of pending) {
      item.content = (await convertFiguresToBlob(item.content)).value;
    }
    for (let i = 0; i < pending.length; i += 100) {
      const chunk = pending.slice(i, i + 100);
      const inserted = await db
        .insert(questions)
        .values(chunk as never[])
        .onConflictDoNothing()
        .returning({ id: questions.id });
      added += inserted.length;
    }
    if (added < pending.length) skipped += pending.length - added;
    let retagged = 0;
    for (const [key, ids] of retagByChapter) {
      const [grade, chapter] = key.split("|");
      for (let i = 0; i < ids.length; i += 100) {
        await db
          .update(questions)
          .set({ grade, chapter })
          .where(
            and(
              eq(questions.teacherId, session.id),
              inArray(questions.id, ids.slice(i, i + 100))
            )
          );
      }
      retagged += ids.length;
    }
    return NextResponse.json({
      ok: true,
      added,
      skipped,
      examCount: examRows.length,
      perExam,
      retagged,
      message: `Đã tách ${added} câu mới vào ngân hàng${skipped ? `, bỏ qua ${skipped} câu trùng` : ""}${retagged ? `, gắn lại nhãn chương cho ${retagged} câu cũ bị gắn nhầm/thiếu nhãn` : ""}.`,
    });
  } catch (e) {
    return errorResponse(
      e instanceof Error
        ? `${e.message} (nếu chưa chạy SQL ngân hàng câu hỏi trong Neon, hãy chạy file chay-trong-neon-ngan-hang-cau-hoi.sql trước)`
        : "Không tách được câu vào ngân hàng.",
      500
    );
  }
}
