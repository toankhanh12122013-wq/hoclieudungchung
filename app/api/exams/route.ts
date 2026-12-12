import { NextResponse } from "next/server";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { exams, teachers } from "@/lib/db/schema";
import {
  emptyParts,
  normalizeTfScoring,
  type ExamParts,
} from "@/lib/exam-types";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import { matchesSearch } from "@/lib/search-text";
import { convertFiguresToBlob } from "@/lib/figure-blob";
import { trackPayload } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function countQuestions(parts: ExamParts): number {
  return (
    parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length
  );
}

function normalizeParts(input: unknown): ExamParts {
  const p = (input ?? {}) as Partial<ExamParts>;
  const tfScoring = normalizeTfScoring(p.tfScoring);
  return {
    mcq: Array.isArray(p.mcq) ? p.mcq : [],
    tf: Array.isArray(p.tf) ? p.tf : [],
    short: Array.isArray(p.short) ? p.short : [],
    essay: Array.isArray(p.essay) ? p.essay : [],
    ...(tfScoring ? { tfScoring } : {}),
  };
}

/**
 * GET — danh sách đề của giáo viên (CHỈ thông tin đề, không kèm nội dung
 * câu hỏi cho nhẹ; bấm Xem/Sửa mới tải chi tiết 1 đề qua /api/exams/[id]).
 * Lọc theo query: ?q= (tìm trong tiêu đề) &subject= &grade= &status=draft|published
 * ?full=1 -> kèm parts như bản cũ (chỉ dùng khi thật cần).
 */
export async function GET(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim();
  const subject = sp.get("subject") ?? "";
  const grade = sp.get("grade") ?? "";
  const status = sp.get("status") ?? "";
  const full = sp.get("full") === "1";
  // ?scope=shared -> "Đề dùng chung": đề đồng nghiệp đã chia sẻ (không gồm đề của mình).
  const scope = sp.get("scope");
  try {
    const conds = [
      scope === "shared"
        ? and(eq(exams.shared, true), ne(exams.teacherId, session.id))
        : eq(exams.teacherId, session.id),
    ];
    // q lọc không dấu ở dưới (matchesSearch), không dùng ilike vì nhạy dấu tiếng Việt.
    if (subject) conds.push(eq(exams.subject, subject));
    if (grade) conds.push(eq(exams.grade, grade));
    if (status) conds.push(eq(exams.status, status));
    const partLen = (key: string) =>
      sql<number>`coalesce(jsonb_array_length(${exams.parts} -> ${key}), 0)`;
    const rows = await db
      .select({
        id: exams.id,
        teacherId: exams.teacherId,
        title: exams.title,
        subject: exams.subject,
        grade: exams.grade,
        durationMinutes: exams.durationMinutes,
        totalPoints: exams.totalPoints,
        status: exams.status,
        shared: exams.shared,
        createdAt: exams.createdAt,
        updatedAt: exams.updatedAt,
        ownerName: teachers.name,
        mcqCount: partLen("mcq"),
        tfCount: partLen("tf"),
        shortCount: partLen("short"),
        essayCount: partLen("essay"),
        ...(full ? { parts: exams.parts } : {}),
      })
      .from(exams)
      .leftJoin(teachers, eq(teachers.id, exams.teacherId))
      .where(and(...conds))
      .orderBy(desc(exams.updatedAt))
      .limit(Math.min(500, Math.max(1, Number(sp.get("limit")) || 300)));
    const payload = {
      exams: rows.filter((e) => matchesSearch(e.title, q)).map((e) => ({
        id: e.id,
        title: e.title,
        subject: e.subject,
        grade: e.grade,
        durationMinutes: e.durationMinutes,
        totalPoints: Number(e.totalPoints),
        status: e.status,
        shared: e.shared,
        isMine: e.teacherId === session.id,
        ownerName: e.ownerName ?? "Giáo viên",
        questionCount: e.mcqCount + e.tfCount + e.shortCount + e.essayCount,
        partCounts: {
          mcq: e.mcqCount,
          tf: e.tfCount,
          short: e.shortCount,
          essay: e.essayCount,
        },
        rawTotalPoints: Number(e.totalPoints),
        ...(full ? { parts: (e as { parts?: ExamParts }).parts ?? emptyParts() } : {}),
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      })),
    };
    void trackPayload(db, JSON.stringify(payload).length);
    return NextResponse.json(payload);
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không tải được kho đề thi.",
      500
    );
  }
}

/** POST — tạo đề mới { title, subject, grade, durationMinutes, totalPoints, status, parts }. */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) return errorResponse("Vui lòng nhập tên đề thi.", 400);
    const subject =
      typeof body?.subject === "string" && body.subject.trim()
        ? body.subject.trim()
        : "Toán";
    const grade =
      typeof body?.grade === "string" && body.grade.trim()
        ? body.grade.trim()
        : "12";
    const durationMinutes = Number(body?.durationMinutes);
    const totalPoints = Number(body?.totalPoints);
    const status = body?.status === "published" ? "published" : "draft";
    const parts = (await convertFiguresToBlob(normalizeParts(body?.parts))).value;
    const inserted = await db
      .insert(exams)
      .values({
        teacherId: session.id,
        title,
        subject,
        grade,
        durationMinutes:
          Number.isFinite(durationMinutes) && durationMinutes > 0
            ? Math.round(durationMinutes)
            : 45,
        totalPoints:
          Number.isFinite(totalPoints) && totalPoints > 0
            ? String(totalPoints)
            : "10",
        status,
        shared: body?.shared === true,
        parts,
      })
      .returning();
    const e = inserted[0];
    return NextResponse.json(
      {
        exam: {
          id: e.id,
          title: e.title,
          subject: e.subject,
          grade: e.grade,
          durationMinutes: e.durationMinutes,
          totalPoints: Number(e.totalPoints),
          status: e.status,
          shared: e.shared,
          isMine: true,
          questionCount: countQuestions(parts),
          parts,
          createdAt: e.createdAt,
          updatedAt: e.updatedAt,
        },
      },
      { status: 201 }
    );
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không tạo được đề thi.",
      500
    );
  }
}
