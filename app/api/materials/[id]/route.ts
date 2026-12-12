// Sửa / xóa một học liệu của giáo viên (chỉ chủ sở hữu).
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { del } from "@vercel/blob";
import { materials } from "@/lib/db/schema";
import { MATERIAL_VISIBILITIES, normalizeVisibility } from "@/lib/sharing";
import { blobConfigured } from "@/lib/material-upload";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

async function ownMaterial(
  db: ReturnType<typeof requireDb>,
  id: number,
  teacherId: number
) {
  if (isErrorResponse(db)) return null;
  const rows = await db
    .select()
    .from(materials)
    .where(and(eq(materials.id, id), eq(materials.teacherId, teacherId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Học liệu không hợp lệ.", 400);
  const found = await ownMaterial(db, id, session.id);
  if (!found)
    return errorResponse("Không tìm thấy học liệu hoặc không phải của bạn.", 404);
  const body = await req.json().catch(() => ({}));
  const patch: Partial<typeof materials.$inferInsert> = { updatedAt: new Date() };
  if (typeof body?.title === "string" && body.title.trim())
    patch.title = body.title.trim();
  if (typeof body?.description === "string")
    patch.description = body.description.trim();
  if (typeof body?.grade === "string" && body.grade) patch.grade = body.grade;
  if (typeof body?.topic === "string") patch.topic = body.topic.trim();
  if (MATERIAL_VISIBILITIES.includes(body?.visibility))
    patch.visibility = normalizeVisibility(body.visibility);
  const updated = await db
    .update(materials)
    .set(patch)
    .where(eq(materials.id, id))
    .returning();
  return NextResponse.json({ material: updated[0] });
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
  if (!Number.isInteger(id)) return errorResponse("Học liệu không hợp lệ.", 400);
  const found = await ownMaterial(db, id, session.id);
  if (!found)
    return errorResponse("Không tìm thấy học liệu hoặc không phải của bạn.", 404);
  await db.delete(materials).where(eq(materials.id, id));
  // Xóa file trên Blob nếu kho đã cấu hình (OIDC hoặc token); lỗi xóa
  // file không chặn việc xóa bản ghi.
  if (blobConfigured()) {
    try {
      await del(found.blobUrl);
    } catch {
      // Bỏ qua: bản ghi đã xóa, file mồ côi có thể dọn sau trong Vercel Storage.
    }
  }
  return NextResponse.json({ ok: true });
}
