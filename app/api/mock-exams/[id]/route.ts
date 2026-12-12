// Sửa cài đặt / xóa một đề thi thử (chỉ chủ sở hữu).
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { mockExams } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Đề thi thử không hợp lệ.", 400);
  const rows = await db
    .select()
    .from(mockExams)
    .where(and(eq(mockExams.id, id), eq(mockExams.teacherId, session.id)))
    .limit(1);
  if (!rows[0])
    return errorResponse("Không tìm thấy đề thi thử hoặc không phải của bạn.", 404);
  const body = await req.json().catch(() => ({}));
  const patch: Partial<typeof mockExams.$inferInsert> = {};
  if (typeof body?.title === "string" && body.title.trim())
    patch.title = body.title.trim();
  if (typeof body?.isPublished === "boolean") patch.isPublished = body.isPublished;
  if (typeof body?.showAnswers === "boolean") patch.showAnswers = body.showAnswers;
  if (typeof body?.showLeaderboard === "boolean")
    patch.showLeaderboard = body.showLeaderboard;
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
  if ("openAt" in body) patch.openAt = body.openAt ? new Date(body.openAt) : null;
  if ("closeAt" in body) patch.closeAt = body.closeAt ? new Date(body.closeAt) : null;
  if (patch.openAt && Number.isNaN(patch.openAt.getTime()))
    return errorResponse("Thời gian mở không hợp lệ.", 400);
  if (patch.closeAt && Number.isNaN(patch.closeAt.getTime()))
    return errorResponse("Thời gian đóng không hợp lệ.", 400);
  const nextOpenAt = "openAt" in patch ? patch.openAt : rows[0].openAt;
  const nextCloseAt = "closeAt" in patch ? patch.closeAt : rows[0].closeAt;
  if (nextOpenAt && nextCloseAt && nextCloseAt <= nextOpenAt)
    return errorResponse("Thời gian đóng phải sau thời gian mở.", 400);
  const updated = await db
    .update(mockExams)
    .set(patch)
    .where(eq(mockExams.id, id))
    .returning();
  return NextResponse.json({ mockExam: updated[0] });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Đề thi thử không hợp lệ.", 400);
  const rows = await db
    .select()
    .from(mockExams)
    .where(and(eq(mockExams.id, id), eq(mockExams.teacherId, session.id)))
    .limit(1);
  if (!rows[0])
    return errorResponse("Không tìm thấy đề thi thử hoặc không phải của bạn.", 404);
  await db.delete(mockExams).where(eq(mockExams.id, id));
  return NextResponse.json({ ok: true });
}
