// Đề thi thử của giáo viên: GET danh sách, POST tạo từ một đề có sẵn.
import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { exams, mockAttempts, mockExams } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  randomCode,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

function mockJson(
  m: typeof mockExams.$inferSelect,
  examTitle: string,
  attemptCount: number
) {
  return { ...m, examTitle, attemptCount };
}

export async function GET() {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const [rows, myExams] = await Promise.all([
      db
        .select()
        .from(mockExams)
        .where(eq(mockExams.teacherId, session.id))
        .orderBy(desc(mockExams.createdAt)),
      db
        .select({
          id: exams.id, title: exams.title, subject: exams.subject,
          grade: exams.grade, durationMinutes: exams.durationMinutes, status: exams.status,
        })
        .from(exams)
        .where(eq(exams.teacherId, session.id)),
    ]);
    const examById = new Map(myExams.map((e) => [e.id, e]));
    const attempts = rows.length
      ? await db
          .select({ mockExamId: mockAttempts.mockExamId, n: count() })
          .from(mockAttempts)
          .where(and(inArray(mockAttempts.mockExamId, rows.map((m) => m.id)), isNotNull(mockAttempts.submittedAt)))
          .groupBy(mockAttempts.mockExamId)
      : [];
    const countByMock = new Map(attempts.map((a) => [a.mockExamId, a.n]));
    return NextResponse.json({
      mockExams: rows.map((m) =>
        mockJson(m, examById.get(m.examId)?.title ?? "(đề đã xóa)", countByMock.get(m.id) ?? 0)
      ),
      exams: myExams,
    });
  } catch (e) {
    return errorResponse(
      "Chưa tải được danh sách thi thử. Nếu vừa nâng cấp, thầy hãy chạy file chay-trong-neon.sql trong Neon SQL Editor trước. (" +
        (e instanceof Error ? e.message : "") +
        ")",
      500
    );
  }
}

export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    const examId = Number(body?.examId);
    if (!Number.isInteger(examId))
      return errorResponse("Vui lòng chọn đề để làm đề thi thử.", 400);
    const examRows = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.teacherId, session.id)))
      .limit(1);
    const exam = examRows[0];
    if (!exam)
      return errorResponse("Đề thi không tồn tại hoặc không phải đề của bạn.", 404);
    const title =
      typeof body?.title === "string" && body.title.trim()
        ? body.title.trim()
        : `Thi thử: ${exam.title}`;
    const openAt = body?.openAt ? new Date(body.openAt) : null;
    const closeAt = body?.closeAt ? new Date(body.closeAt) : null;
    if (openAt && Number.isNaN(openAt.getTime()))
      return errorResponse("Thời gian mở không hợp lệ.", 400);
    if (closeAt && Number.isNaN(closeAt.getTime()))
      return errorResponse("Thời gian đóng không hợp lệ.", 400);
    if (openAt && closeAt && closeAt <= openAt)
      return errorResponse("Thời gian đóng phải sau thời gian mở.", 400);
    const duration = Number(body?.durationMinutes);
    const maxAttemptsRaw = Number(body?.maxAttempts);
    let code =
      typeof body?.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!code) code = randomCode(6);
    const dup = await db
      .select({ id: mockExams.id })
      .from(mockExams)
      .where(eq(mockExams.code, code))
      .limit(1);
    if (dup.length > 0)
      return errorResponse(`Mã "${code}" đã được dùng. Hãy đổi mã khác.`, 409);
    const inserted = await db
      .insert(mockExams)
      .values({
        teacherId: session.id,
        examId,
        title,
        code,
        durationMinutes:
          Number.isFinite(duration) && duration > 0
            ? Math.round(duration)
            : exam.durationMinutes,
        openAt,
        closeAt,
        showAnswers: body?.showAnswers !== false,
        showLeaderboard: body?.showLeaderboard !== false,
        maxAttempts: Number.isFinite(maxAttemptsRaw)
          ? Math.max(0, Math.round(maxAttemptsRaw))
          : 1,
        isPublished: Boolean(body?.isPublished),
      })
      .returning();
    return NextResponse.json(
      { mockExam: mockJson(inserted[0], exam.title, 0) },
      { status: 201 }
    );
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không tạo được đề thi thử.",
      500
    );
  }
}
