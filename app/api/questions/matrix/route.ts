import { NextResponse } from "next/server";
import { eq, or } from "drizzle-orm";
import { exams, questions } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import {
  BANK_TYPES,
  buildPartsFromPicked,
  countByTypeLevel,
  levelMatrixTotals,
  normalizeLevelMatrix,
  pickLevelMatrix,
  pickMatrix,
  pickReplacement,
  type BankQuestionType,
  type LevelMatrixShortage,
  type MatrixPoolItem,
} from "@/lib/question-bank";
import { rawTotalPoints } from "@/lib/exam-types";

export const dynamic = "force-dynamic";

const PART_LABEL: Record<BankQuestionType, string> = {
  mcq: "Phần I (Trắc nghiệm)",
  tf: "Phần II (Đúng/Sai)",
  short: "Phần III (Trả lời ngắn)",
};

/**
 * POST — tạo đề theo ma trận từ ngân hàng câu hỏi.
 * Ma trận mức độ (ưu tiên): { matrix: { mcq: {"Nhận biết":5,"Thông hiểu":4,
 *   "Vận dụng":2,"Vận dụng cao":1}, tf: {...}, short: {...} }, chapters: [] }
 *   -> bốc đúng số câu từng ô phần × mức độ, báo thiếu theo từng ô.
 * Tương thích cũ: { counts:{mcq,tf,short}, chapters:[], levels:[] }.
 * { availableOnly:true, chapters:[] } -> chỉ trả số câu sẵn có dạng × mức độ.
 * { preview:true } chỉ bốc thử xem trước, không lưu.
 * Không preview + pickedIds: lưu đúng các câu đã xem trước thành đề nháp.
 */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    const chapters = Array.isArray(body?.chapters)
      ? body.chapters.filter((c: unknown) => typeof c === "string")
      : [];
    const grade = ["10", "11", "12"].includes(String(body?.grade)) ? String(body.grade) : "";
    const levels = Array.isArray(body?.levels)
      ? body.levels.filter((c: unknown) => typeof c === "string")
      : [];
    const hasMatrix = body?.matrix != null;
    const matrix = hasMatrix ? normalizeLevelMatrix(body.matrix) : null;
    const counts = matrix
      ? levelMatrixTotals(matrix).byType
      : {
          mcq: Math.max(0, Math.floor(Number(body?.counts?.mcq ?? 12)) || 0),
          tf: Math.max(0, Math.floor(Number(body?.counts?.tf ?? 4)) || 0),
          short: Math.max(0, Math.floor(Number(body?.counts?.short ?? 6)) || 0),
        };
    if (
      !body?.replace?.type &&
      !body?.availableOnly &&
      counts.mcq + counts.tf + counts.short === 0
    )
      return errorResponse(
        "Ma trận đang trống. Hãy nhập số câu cho ít nhất một ô mức độ.",
        400
      );

    const rows = await db
      .select()
      .from(questions)
      .where(
        or(eq(questions.teacherId, session.id), eq(questions.shared, true))
      );
    const pool: MatrixPoolItem[] = rows.map((r) => ({
      id: r.id,
      type: r.type as BankQuestionType,
      grade: r.grade,
      chapter: r.chapter,
      level: r.level,
      content: r.content,
    }));
    const available = countByTypeLevel(pool, chapters, grade);

    if (body?.availableOnly === true) {
      return NextResponse.json({ ok: true, available });
    }

    if (body?.replace?.type) {
      // Đổi câu trong xem trước: giữ đúng mức độ của ô ma trận câu cũ.
      const replaceLevel =
        typeof body.replace.level === "string" && body.replace.level
          ? [body.replace.level]
          : levels;
      const item = pickReplacement(
        pool,
        body.replace.type,
        Array.isArray(body.replace.excludeIds) ? body.replace.excludeIds : [],
        { chapters, levels: replaceLevel, grade }
      );
      if (!item)
        return errorResponse(
          replaceLevel.length
            ? `Không còn câu ${replaceLevel[0]} khác cùng dạng khớp bộ lọc để đổi.`
            : "Không còn câu khác cùng dạng khớp bộ lọc để đổi.",
          400
        );
      return NextResponse.json({ ok: true, item });
    }

    let picked: MatrixPoolItem[];
    let shortages: LevelMatrixShortage[] = [];
    let legacyShortageText = "";
    if (Array.isArray(body?.pickedIds) && body.pickedIds.length && body?.preview !== true) {
      const byId = new Map(pool.map((x) => [x.id, x]));
      picked = body.pickedIds.map((id: number) => byId.get(id)).filter(Boolean);
      if (picked.length !== body.pickedIds.length)
        return errorResponse("Có câu trong bản xem trước không còn trong ngân hàng. Hãy bốc thử lại.", 400);
    } else if (matrix) {
      ({ picked, shortages } = pickLevelMatrix(pool, matrix, { chapters, grade }));
    } else {
      const legacy = pickMatrix(pool, counts, { chapters, levels, grade });
      picked = legacy.picked;
      legacyShortageText = legacy.shortages
        .map((s) => {
          const label =
            BANK_TYPES.find((t) => t.value === s.type)?.label || s.type;
          return `${label}: cần ${s.need}, ngân hàng chỉ có ${s.have} câu khớp lọc`;
        })
        .join("; ");
    }
    const shortageText =
      shortages
        .map(
          (s) =>
            `${PART_LABEL[s.type]} mức ${s.level}: cần ${s.need}, ngân hàng chỉ có ${s.have}`
        )
        .join("; ") || legacyShortageText;
    const hasShortage = shortages.length > 0 || legacyShortageText !== "";

    if (body?.preview === true) {
      return NextResponse.json({
        ok: !hasShortage,
        pickedCount: picked.length,
        shortages,
        available,
        matrix,
        totals: matrix ? levelMatrixTotals(matrix) : null,
        warning: shortageText
          ? `Chưa đủ câu — ${shortageText}. Hãy giảm số câu ở ô thiếu, tách thêm đề vào ngân hàng, gắn lại nhãn mức độ cho câu chưa phân loại, hoặc bỏ lọc chương.`
          : "",
        picked: picked.map((p) => ({
          id: p.id,
          type: p.type,
          grade: p.grade || grade,
          chapter: p.chapter,
          level: p.level,
          content: p.content,
        })),
      });
    }

    if (hasShortage)
      return errorResponse(
        `Chưa đủ câu để tạo đề — ${shortageText}. Hãy giảm số câu ở ô thiếu, tách thêm đề vào ngân hàng, gắn lại nhãn mức độ cho câu chưa phân loại, hoặc bỏ lọc chương.`,
        400
      );

    const title =
      typeof body?.title === "string" && body.title.trim()
        ? body.title.trim().slice(0, 256)
        : "Đề tạo theo ma trận từ ngân hàng câu hỏi";
    const durationMinutes = Number(body?.durationMinutes);
    const parts = buildPartsFromPicked(picked);
    const inserted = await db
      .insert(exams)
      .values({
        teacherId: session.id,
        title,
        subject: "Toán",
        grade: grade || "12",
        durationMinutes:
          Number.isFinite(durationMinutes) && durationMinutes > 0
            ? Math.round(durationMinutes)
            : 90,
        totalPoints: "10",
        status: "draft",
        shared: false,
        parts,
      })
      .returning();
    return NextResponse.json(
      {
        ok: true,
        examId: inserted[0].id,
        title,
        pickedCount: picked.length,
        matrix,
        totals: matrix ? levelMatrixTotals(matrix) : null,
        rawTotalPoints: rawTotalPoints(parts),
        message: `Đã tạo đề nháp "${title}" với ${picked.length} câu trong Kho đề thi. Thầy mở đề kiểm tra rồi xuất bản/giao cho lớp.`,
      },
      { status: 201 }
    );
  } catch (e) {
    return errorResponse(
      e instanceof Error
        ? `${e.message} (nếu chưa chạy SQL ngân hàng câu hỏi trong Neon, hãy chạy file chay-trong-neon-ngan-hang-cau-hoi.sql trước)`
        : "Không tạo được đề theo ma trận.",
      500
    );
  }
}
