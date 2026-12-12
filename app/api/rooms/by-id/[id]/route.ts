import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { classes, exams, rooms } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET — chi tiết 1 phòng thi (chỉ phòng của đề do mình tạo). */
export async function GET(_req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Mã phòng không hợp lệ.", 400);
  try {
    const rows = await db
      .select()
      .from(rooms)
      .where(eq(rooms.id, id))
      .limit(1);
    const r = rows[0];
    if (!r) return errorResponse("Không tìm thấy phòng thi.", 404);
    const examRows = await db
      .select()
      .from(exams)
      .where(eq(exams.id, r.examId))
      .limit(1);
    const exam = examRows[0];
    if (!exam || exam.teacherId !== session.id) {
      return errorResponse("Không tìm thấy phòng thi hoặc không phải phòng của bạn.", 404);
    }
    const classRows = await db
      .select()
      .from(classes)
      .where(eq(classes.id, r.classId))
      .limit(1);
    return NextResponse.json({
      room: {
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
        examTitle: exam.title,
        className: classRows[0]?.name ?? "(lớp đã xóa)",
        createdAt: r.createdAt,
      },
    });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không tải được phòng thi.",
      500
    );
  }
}

/** DELETE — xóa phòng thi (chỉ phòng của mình). */
export async function DELETE(_req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Mã phòng không hợp lệ.", 400);
  try {
    const rows = await db
      .select()
      .from(rooms)
      .where(eq(rooms.id, id))
      .limit(1);
    const r = rows[0];
    if (!r) return errorResponse("Không tìm thấy phòng thi.", 404);
    const examRows = await db
      .select({ teacherId: exams.teacherId })
      .from(exams)
      .where(eq(exams.id, r.examId))
      .limit(1);
    if (!examRows[0] || examRows[0].teacherId !== session.id) {
      return errorResponse("Không tìm thấy phòng thi hoặc không phải phòng của bạn.", 404);
    }
    await db.delete(rooms).where(eq(rooms.id, id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không xóa được phòng thi.",
      500
    );
  }
}

/**
 * PATCH — sửa cài đặt phòng thi (chỉ phòng của mình):
 * { name?, durationMinutes?, maxAttempts?, openAt?, closeAt?,
 *   shuffleQuestions?, shuffleAnswers? }
 * maxAttempts 0 = không giới hạn. Giờ đóng phải sau giờ mở.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Mã phòng không hợp lệ.", 400);
  try {
    const rows = await db
      .select()
      .from(rooms)
      .where(eq(rooms.id, id))
      .limit(1);
    const r = rows[0];
    if (!r) return errorResponse("Không tìm thấy phòng thi.", 404);
    const examRows = await db
      .select()
      .from(exams)
      .where(eq(exams.id, r.examId))
      .limit(1);
    const exam = examRows[0];
    if (!exam || exam.teacherId !== session.id) {
      return errorResponse("Không tìm thấy phòng thi hoặc không phải phòng của bạn.", 404);
    }
    const body = await req.json().catch(() => ({}));
    const patch: Partial<typeof rooms.$inferInsert> = {};
    if (typeof body?.name === "string" && body.name.trim())
      patch.name = body.name.trim();
    if ("durationMinutes" in body) {
      const d = Number(body.durationMinutes);
      if (!Number.isFinite(d) || d <= 0)
        return errorResponse("Thời hạn làm bài phải lớn hơn 0 phút.", 400);
      patch.durationMinutes = Math.round(d);
    }
    if ("maxAttempts" in body) {
      const m = Number(body.maxAttempts);
      if (!Number.isFinite(m) || m < 0)
        return errorResponse(
          "Số lần làm tối đa phải từ 0 trở lên (0 = không giới hạn).",
          400
        );
      patch.maxAttempts = Math.round(m);
    }
    if ("openAt" in body)
      patch.openAt = body.openAt ? new Date(body.openAt) : null;
    if ("closeAt" in body)
      patch.closeAt = body.closeAt ? new Date(body.closeAt) : null;
    if (patch.openAt && Number.isNaN(patch.openAt.getTime()))
      return errorResponse("Thời gian mở không hợp lệ.", 400);
    if (patch.closeAt && Number.isNaN(patch.closeAt.getTime()))
      return errorResponse("Thời gian đóng không hợp lệ.", 400);
    const nextOpenAt = "openAt" in patch ? patch.openAt : r.openAt;
    const nextCloseAt = "closeAt" in patch ? patch.closeAt : r.closeAt;
    if (nextOpenAt && nextCloseAt && nextCloseAt <= nextOpenAt)
      return errorResponse("Thời gian đóng phải sau thời gian mở.", 400);
    if (typeof body?.shuffleQuestions === "boolean")
      patch.shuffleQuestions = body.shuffleQuestions;
    if (typeof body?.shuffleAnswers === "boolean")
      patch.shuffleAnswers = body.shuffleAnswers;

    const updated = await db
      .update(rooms)
      .set(patch)
      .where(eq(rooms.id, id))
      .returning();
    const u = updated[0];
    const classRows = await db
      .select()
      .from(classes)
      .where(eq(classes.id, u.classId))
      .limit(1);
    return NextResponse.json({
      room: {
        id: u.id,
        examId: u.examId,
        classId: u.classId,
        name: u.name,
        durationMinutes: u.durationMinutes,
        openAt: u.openAt,
        closeAt: u.closeAt,
        maxAttempts: u.maxAttempts,
        code: u.code,
        shuffleQuestions: u.shuffleQuestions,
        shuffleAnswers: u.shuffleAnswers,
        examTitle: exam.title,
        className: classRows[0]?.name ?? "(lớp đã xóa)",
        createdAt: u.createdAt,
      },
    });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không sửa được phòng thi.",
      500
    );
  }
}
