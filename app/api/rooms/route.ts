import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { classes, exams, rooms } from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import {
  errorResponse,
  isErrorResponse,
  randomCode,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

function roomJson(
  r: typeof rooms.$inferSelect,
  examTitle: string,
  className: string
) {
  return {
    id: r.id,
    examId: r.examId,
    classId: r.classId,
    name: r.name,
    durationMinutes: r.durationMinutes,
    openAt: r.openAt,
    closeAt: r.closeAt,
    maxAttempts: r.maxAttempts,
    code: r.code,
    shuffleQuestions: r.shuffleQuestions,
    shuffleAnswers: r.shuffleAnswers,
    examTitle,
    className,
    createdAt: r.createdAt,
  };
}

/**
 * Lấy các phòng thi thuộc giáo viên (phòng của đề do mình tạo).
 * Trả kèm tên đề + tên lớp.
 */
async function listTeacherRooms(db: Db, teacherId: number) {
  const rows = await db
    .select({ room: rooms, examTitle: exams.title, className: classes.name })
    .from(rooms)
    .innerJoin(exams, eq(exams.id, rooms.examId))
    .leftJoin(classes, eq(classes.id, rooms.classId))
    .where(eq(exams.teacherId, teacherId))
    .orderBy(desc(rooms.createdAt));
  return rows.map((r) =>
    roomJson(r.room, r.examTitle, r.className ?? "(lớp đã xóa)")
  );
}

/** GET — danh sách phòng thi của giáo viên (kèm tên đề, tên lớp). */
export async function GET() {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const list = await listTeacherRooms(db, session.id);
    return NextResponse.json({ rooms: list });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không tải được danh sách phòng thi.",
      500
    );
  }
}

/**
 * POST — tạo phòng thi.
 * Body: { examId, classId, name, durationMinutes, openAt?, closeAt?,
 *         maxAttempts? (0 = không giới hạn, mặc định 1),
 *         shuffleQuestions?, shuffleAnswers? }
 * Lớp phải có mã PIN vào lớp trước (học sinh chỉ nhập PIN để vào).
 * Mã phòng nội bộ tự sinh, không hiện cho giáo viên/học sinh.
 */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    const examId = Number(body?.examId);
    const classId = Number(body?.classId);
    if (!Number.isInteger(examId) || !Number.isInteger(classId)) {
      return errorResponse("Vui lòng chọn đề thi và lớp nhận đề.", 400);
    }
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name) return errorResponse("Vui lòng nhập tên phòng thi.", 400);
    const examRows = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.teacherId, session.id)))
      .limit(1);
    if (examRows.length === 0) {
      return errorResponse("Đề thi không tồn tại hoặc không phải đề của bạn.", 404);
    }
    const classRows = await db
      .select()
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.teacherId, session.id)))
      .limit(1);
    if (classRows.length === 0) {
      return errorResponse("Lớp không tồn tại hoặc không phải lớp của bạn.", 404);
    }
    if (!classRows[0].pinHash) {
      return errorResponse(
        `Lớp "${classRows[0].name}" chưa có mã PIN vào lớp. Thầy vào mục Lớp & Học sinh đặt mã PIN cho lớp trước, rồi giao đề.`,
        400
      );
    }
    const durationMinutes = Number(body?.durationMinutes);
    const openAt = body?.openAt ? new Date(body.openAt) : null;
    const closeAt = body?.closeAt ? new Date(body.closeAt) : null;
    if (openAt && Number.isNaN(openAt.getTime())) {
      return errorResponse("Thời gian mở đề không hợp lệ.", 400);
    }
    if (closeAt && Number.isNaN(closeAt.getTime())) {
      return errorResponse("Thời gian đóng đề không hợp lệ.", 400);
    }
    if (openAt && closeAt && closeAt <= openAt) {
      return errorResponse("Thời gian đóng đề phải sau thời gian mở đề.", 400);
    }
    const maxAttemptsRaw =
      body?.maxAttempts === undefined ? 1 : Number(body.maxAttempts);
    if (!Number.isFinite(maxAttemptsRaw) || maxAttemptsRaw < 0) {
      return errorResponse(
        "Số lần làm tối đa phải từ 0 trở lên (0 = không giới hạn).",
        400
      );
    }
    let code = randomCode(8);
    for (let i = 0; i < 5; i++) {
      const dup = await db
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.code, code))
        .limit(1);
      if (dup.length === 0) break;
      code = randomCode(8);
    }
    const inserted = await db
      .insert(rooms)
      .values({
        examId,
        classId,
        name,
        durationMinutes:
          Number.isFinite(durationMinutes) && durationMinutes > 0
            ? Math.round(durationMinutes)
            : examRows[0].durationMinutes,
        openAt,
        closeAt,
        maxAttempts: Math.round(maxAttemptsRaw),
        code,
        shuffleQuestions: Boolean(body?.shuffleQuestions),
        shuffleAnswers: Boolean(body?.shuffleAnswers),
      })
      .returning();
    const r = inserted[0];
    return NextResponse.json(
      { room: roomJson(r, examRows[0].title, classRows[0].name) },
      { status: 201 }
    );
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không tạo được phòng thi.",
      500
    );
  }
}
