import { NextResponse } from "next/server";
import { count, desc, eq } from "drizzle-orm";
import { classes, students } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  randomCode,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import { hashPin, isValidPin, pinLookup } from "@/lib/class-pin";
import { isPinTakenByOtherClass } from "@/lib/room-access";

export const dynamic = "force-dynamic";

/** GET — danh sách lớp của giáo viên, kèm số học sinh mỗi lớp. */
export async function GET() {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const rows = await db
      .select({ id: classes.id, name: classes.name, pinHash: classes.pinHash, createdAt: classes.createdAt, studentCount: count(students.id) })
      .from(classes)
      .leftJoin(students, eq(students.classId, classes.id))
      .where(eq(classes.teacherId, session.id))
      .groupBy(classes.id)
      .orderBy(desc(classes.createdAt));
    const countByClass = new Map(rows.map((c) => [c.id, c.studentCount]));
    return NextResponse.json({
      classes: rows.map((c) => ({
        id: c.id,
        name: c.name,
        hasPin: Boolean(c.pinHash),
        studentCount: countByClass.get(c.id) ?? 0,
        createdAt: c.createdAt,
      })),
    });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không tải được danh sách lớp.",
      500
    );
  }
}

/** POST { name, pin } — tạo lớp mới. pin: mã PIN vào lớp 4–6 số (bắt buộc,
 *  duy nhất toàn hệ thống vì học sinh chỉ nhập PIN để vào đúng lớp). */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name) return errorResponse("Vui lòng nhập tên lớp.", 400);
    if (!isValidPin(body?.pin)) {
      return errorResponse(
        "Vui lòng đặt mã PIN vào lớp gồm 4 đến 6 chữ số. Học sinh chỉ nhập mã PIN này để vào lớp.",
        400
      );
    }
    if (await isPinTakenByOtherClass(db, body.pin)) {
      return errorResponse(
        "Mã PIN này đã có lớp khác dùng. Thầy chọn mã PIN khác để học sinh không vào nhầm lớp.",
        409
      );
    }
    const pinHash = await hashPin(body.pin);
    // access_code giữ nội bộ cho tương thích dữ liệu cũ, tự sinh, không hiện ra.
    let accessCode = randomCode(8);
    for (let i = 0; i < 5; i++) {
      const dup = await db
        .select({ id: classes.id })
        .from(classes)
        .where(eq(classes.accessCode, accessCode))
        .limit(1);
      if (dup.length === 0) break;
      accessCode = randomCode(8);
    }
    const inserted = await db
      .insert(classes)
      .values({ teacherId: session.id, name, accessCode, pinHash, pinLookup: pinLookup(body.pin) })
      .returning();
    const c = inserted[0];
    return NextResponse.json(
      {
        class: {
          id: c.id,
          name: c.name,
            hasPin: Boolean(c.pinHash),
          studentCount: 0,
          createdAt: c.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/pin_lookup|duplicate key|unique/i.test(msg)) {
      return errorResponse(
        "Mã PIN này đã có lớp khác dùng. Thầy chọn mã PIN khác để học sinh không vào nhầm lớp.",
        409
      );
    }
    return errorResponse(msg || "Không tạo được lớp.", 500);
  }
}
