import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { classes, students } from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import { hashPin, isValidPin, pinLookup } from "@/lib/class-pin";
import { isPinTakenByOtherClass } from "@/lib/room-access";

export const dynamic = "force-dynamic";

async function ownClass(db: Db, teacherId: number, id: number) {
  const rows = await db
    .select()
    .from(classes)
    .where(and(eq(classes.id, id), eq(classes.teacherId, teacherId)))
    .limit(1);
  return rows[0] ?? null;
}

/** GET — chi tiết lớp + danh sách học sinh. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Mã lớp không hợp lệ.", 400);
  try {
    const cls = await ownClass(db, session.id, id);
    if (!cls) return errorResponse("Không tìm thấy lớp hoặc không phải lớp của bạn.", 404);
    const list = await db
      .select()
      .from(students)
      .where(eq(students.classId, id))
      .orderBy(asc(students.id));
    return NextResponse.json({
      class: {
        id: cls.id,
        name: cls.name,
        hasPin: Boolean(cls.pinHash),
        createdAt: cls.createdAt,
      },
      students: list.map((s) => ({ id: s.id, name: s.name })),
    });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không tải được lớp.",
      500
    );
  }
}

/** DELETE — xóa lớp (chỉ lớp của mình). Học sinh trong lớp bị xóa theo (cascade). */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Mã lớp không hợp lệ.", 400);
  try {
    const cls = await ownClass(db, session.id, id);
    if (!cls) return errorResponse("Không tìm thấy lớp hoặc không phải lớp của bạn.", 404);
    await db.delete(classes).where(eq(classes.id, id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không xóa được lớp.",
      500
    );
  }
}

/**
 * PATCH { pin } — đặt/đổi mã PIN vào lớp (4–6 số, duy nhất toàn hệ thống).
 * Không gỡ PIN được nữa: PIN là mã duy nhất học sinh nhập để vào lớp.
 * Chỉ lưu băm bcrypt + khóa tra cứu HMAC, không trả PIN gốc.
 */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Lớp không hợp lệ.", 400);
  try {
    const cls = await ownClass(db, session.id, id);
    if (!cls) return errorResponse("Không tìm thấy lớp hoặc không phải lớp của bạn.", 404);
    const body = await req.json().catch(() => ({}));
    if (!isValidPin(body?.pin)) {
      return errorResponse(
        "Mã PIN vào lớp phải gồm 4 đến 6 chữ số. Lớp luôn cần một mã PIN để học sinh vào.",
        400
      );
    }
    if (await isPinTakenByOtherClass(db, body.pin, id)) {
      return errorResponse(
        "Mã PIN này đã có lớp khác dùng. Thầy chọn mã PIN khác để học sinh không vào nhầm lớp.",
        409
      );
    }
    const pinHash = await hashPin(body.pin);
    await db
      .update(classes)
      .set({ pinHash, pinLookup: pinLookup(body.pin) })
      .where(eq(classes.id, id));
    return NextResponse.json({ ok: true, hasPin: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/pin_lookup|duplicate key|unique/i.test(msg)) {
      return errorResponse(
        "Mã PIN này đã có lớp khác dùng. Thầy chọn mã PIN khác để học sinh không vào nhầm lớp.",
        409
      );
    }
    return errorResponse(msg || "Không lưu được mã PIN.", 500);
  }
}
