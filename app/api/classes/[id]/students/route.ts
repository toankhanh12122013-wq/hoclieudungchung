import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { classes, students } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/** POST { name } — thêm 1 học sinh; hoặc { names: string[] } — thêm nhiều học sinh. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const classId = Number((await params).id);
  if (!Number.isInteger(classId)) return errorResponse("Mã lớp không hợp lệ.", 400);
  try {
    const own = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.teacherId, session.id)))
      .limit(1);
    if (own.length === 0) {
      return errorResponse("Không tìm thấy lớp hoặc không phải lớp của bạn.", 404);
    }
    const body = await req.json().catch(() => ({}));
    let names: string[] = [];
    if (typeof body?.name === "string") names = [body.name];
    else if (Array.isArray(body?.names)) names = body.names;
    names = names
      .filter((n): n is string => typeof n === "string")
      .map((n) => n.trim())
      .filter((n) => n.length > 0);
    if (names.length === 0) {
      return errorResponse("Vui lòng nhập tên học sinh.", 400);
    }
    if (names.length > 500) {
      return errorResponse("Mỗi lần nhập tối đa 500 học sinh.", 400);
    }
    const inserted = await db
      .insert(students)
      .values(names.map((name) => ({ classId, name })))
      .returning();
    return NextResponse.json(
      {
        students: inserted.map((s) => ({ id: s.id, name: s.name })),
        added: inserted.length,
      },
      { status: 201 }
    );
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không thêm được học sinh.",
      500
    );
  }
}

/** DELETE ?studentId= — xóa 1 học sinh khỏi lớp (chỉ lớp của mình). */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const classId = Number((await params).id);
  if (!Number.isInteger(classId)) return errorResponse("Mã lớp không hợp lệ.", 400);
  const studentId = Number(new URL(req.url).searchParams.get("studentId"));
  if (!Number.isInteger(studentId)) {
    return errorResponse("Thiếu mã học sinh cần xóa.", 400);
  }
  try {
    const own = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.teacherId, session.id)))
      .limit(1);
    if (own.length === 0) {
      return errorResponse("Không tìm thấy lớp hoặc không phải lớp của bạn.", 404);
    }
    const deleted = await db
      .delete(students)
      .where(and(eq(students.id, studentId), eq(students.classId, classId)))
      .returning({ id: students.id });
    if (deleted.length === 0) {
      return errorResponse("Không tìm thấy học sinh trong lớp này.", 404);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không xóa được học sinh.",
      500
    );
  }
}
