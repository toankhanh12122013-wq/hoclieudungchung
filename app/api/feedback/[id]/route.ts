// PATCH /api/feedback/[id] { message } — sửa nhận xét của mình.
// DELETE /api/feedback/[id] — xóa nhận xét của mình.
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { teacherFeedback } from "@/lib/db/schema";

export const dynamic = "force-dynamic";
const err = (m: string, s: number) => NextResponse.json({ error: m }, { status: s });

async function own(id: number, teacherId: number) {
  const db = getDb();
  const row = (await db.select().from(teacherFeedback)
    .where(and(eq(teacherFeedback.id, id), eq(teacherFeedback.teacherId, teacherId))).limit(1))[0];
  return { db, row };
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return err("Chưa đăng nhập.", 401);
  if (!isDbConfigured()) return err("Chưa cấu hình cơ sở dữ liệu.", 503);
  const body = await req.json().catch(() => ({}));
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) return err("Nội dung nhận xét không được trống.", 400);
  const { db, row } = await own(Number((await params).id), session.id);
  if (!row) return err("Không tìm thấy nhận xét.", 404);
  const [updated] = await db.update(teacherFeedback)
    .set({ message, updatedAt: new Date() }).where(eq(teacherFeedback.id, row.id)).returning();
  return NextResponse.json({ item: updated });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return err("Chưa đăng nhập.", 401);
  if (!isDbConfigured()) return err("Chưa cấu hình cơ sở dữ liệu.", 503);
  const { db, row } = await own(Number((await params).id), session.id);
  if (!row) return err("Không tìm thấy nhận xét.", 404);
  await db.delete(teacherFeedback).where(eq(teacherFeedback.id, row.id));
  return NextResponse.json({ ok: true });
}
