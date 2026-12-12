import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { dbUnavailableResponse } from "@/lib/teacher-guard";

export const dynamic = "force-dynamic";

/** POST /api/auth/login — { username, password } */
export async function POST(req: NextRequest) {
  let body: { username?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }

  const username =
    typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) {
    return NextResponse.json(
      { error: "Vui lòng nhập tên đăng nhập và mật khẩu." },
      { status: 400 }
    );
  }

  let db;
  try {
    db = getDb();
  } catch (err) {
    return dbUnavailableResponse(err);
  }

  try {
    const rows = await db
      .select()
      .from(teachers)
      .where(eq(teachers.username, username))
      .limit(1);
    const teacher = rows[0];

    // Tài khoản không tồn tại, đã bị khóa hay sai mật khẩu đều trả cùng
    // một thông báo chung để không lộ tài khoản nào tồn tại.
    if (!teacher || !teacher.isActive) {
      return NextResponse.json(
        { error: "Tên đăng nhập hoặc mật khẩu không đúng." },
        { status: 401 }
      );
    }
    const ok = await verifyPassword(password, teacher.passwordHash);
    if (!ok) {
      return NextResponse.json(
        { error: "Tên đăng nhập hoặc mật khẩu không đúng." },
        { status: 401 }
      );
    }

    await setSessionCookie({
      id: teacher.id,
      username: teacher.username,
      name: teacher.name,
      role: teacher.role,
    });
    return NextResponse.json({
      ok: true,
      teacher: {
        id: teacher.id,
        username: teacher.username,
        name: teacher.name,
        role: teacher.role,
      },
    });
  } catch (err) {
    console.error("[auth/login] Lỗi truy vấn:", err);
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}
