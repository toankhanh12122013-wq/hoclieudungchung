import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { questions } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import { CHAPTERS, LEVELS, gradeOfChapter } from "@/lib/question-bank";

export const dynamic = "force-dynamic";

/** PATCH — sửa nhãn chương/mức độ, bật/tắt chia sẻ. Chỉ chủ sở hữu. */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isFinite(id)) return errorResponse("Mã câu hỏi không hợp lệ.", 400);
  try {
    const body = await req.json().catch(() => ({}));
    const patch: Record<string, unknown> = {};
    if (typeof body?.chapter === "string" && body.chapter.trim()) {
      patch.chapter = body.chapter.trim().slice(0, 128);
      // Đổi chuyên đề thì khối đi theo chuyên đề đó.
      patch.grade = gradeOfChapter(patch.chapter as string);
    }
    if (["10", "11", "12", ""].includes(body?.grade)) patch.grade = body.grade;
    if (typeof body?.level === "string" && body.level.trim())
      patch.level = body.level.trim().slice(0, 32);
    if (typeof body?.shared === "boolean") patch.shared = body.shared;
    if (Object.keys(patch).length === 0)
      return errorResponse("Không có thay đổi nào.", 400);
    // Nhãn lạ vẫn nhận (giáo viên tự đặt tên chương), chỉ chặn chuỗi rỗng ở trên.
    void CHAPTERS;
    void LEVELS;
    const updated = await db
      .update(questions)
      .set(patch)
      .where(and(eq(questions.id, id), eq(questions.teacherId, session.id)))
      .returning();
    if (updated.length === 0)
      return errorResponse("Không tìm thấy câu hỏi của thầy để sửa.", 404);
    return NextResponse.json({ ok: true, question: updated[0] });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không sửa được câu hỏi.",
      500
    );
  }
}

/** DELETE — xóa câu khỏi ngân hàng. Chỉ chủ sở hữu. */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isFinite(id)) return errorResponse("Mã câu hỏi không hợp lệ.", 400);
  try {
    const deleted = await db
      .delete(questions)
      .where(and(eq(questions.id, id), eq(questions.teacherId, session.id)))
      .returning();
    if (deleted.length === 0)
      return errorResponse("Không tìm thấy câu hỏi của thầy để xóa.", 404);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không xóa được câu hỏi.",
      500
    );
  }
}
