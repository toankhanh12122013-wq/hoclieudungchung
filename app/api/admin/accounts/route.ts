import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import { hashPassword } from "@/lib/auth";
import { dbUnavailableResponse, requireAdmin } from "@/lib/teacher-guard";

export const dynamic = "force-dynamic";

/** Dạng tài khoản trả về cho client — không bao giờ chứa passwordHash. */
function toPublicTeacher(t: typeof teachers.$inferSelect) {
  return {
    id: t.id,
    username: t.username,
    name: t.name,
    role: t.role,
    isActive: t.isActive,
    isPro: t.isPro,
    trialUsesLeft: t.trialUsesLeft,
    createdAt: t.createdAt,
  };
}

/** GET /api/admin/accounts — danh sách giáo viên (chỉ admin). */
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;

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
      .orderBy(asc(teachers.id));
    return NextResponse.json({
      ok: true,
      teachers: rows.map(toPublicTeacher),
    });
  } catch (err) {
    console.error("[admin/accounts GET] Lỗi:", err);
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/accounts — tạo tài khoản mới (chỉ admin).
 * Body: { username, name, password, role?: "teacher" | "admin" }
 */
export async function POST(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;

  let body: {
    username?: unknown;
    name?: unknown;
    password?: unknown;
    role?: unknown;
  };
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
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const role = body.role === "admin" ? "admin" : "teacher";

  if (username.length < 3) {
    return NextResponse.json(
      { error: "Tên đăng nhập phải có ít nhất 3 ký tự." },
      { status: 400 }
    );
  }
  if (!name) {
    return NextResponse.json(
      { error: "Vui lòng nhập họ tên hiển thị." },
      { status: 400 }
    );
  }
  if (password.length < 6) {
    return NextResponse.json(
      { error: "Mật khẩu phải có ít nhất 6 ký tự." },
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
    const existing = await db
      .select({ id: teachers.id })
      .from(teachers)
      .where(eq(teachers.username, username))
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json(
        { error: "Tên đăng nhập này đã tồn tại." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    await db.insert(teachers).values({
      username,
      passwordHash,
      name,
      role,
      isActive: true,
      trialUsesLeft: 5,
      isPro: role === "admin",
    });
    const [created] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.username, username))
      .limit(1);
    if (!created) {
      return NextResponse.json(
        { error: "Không tạo được tài khoản, vui lòng thử lại." },
        { status: 500 }
      );
    }
    return NextResponse.json(
      { ok: true, teacher: toPublicTeacher(created) },
      { status: 201 }
    );
  } catch (err) {
    console.error("[admin/accounts POST] Lỗi:", err);
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}
