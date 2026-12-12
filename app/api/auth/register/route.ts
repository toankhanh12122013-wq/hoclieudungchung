import { NextRequest, NextResponse } from "next/server";
import { count, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import { hashPassword } from "@/lib/auth";
import { dbUnavailableResponse } from "@/lib/teacher-guard";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/register — { username, password, name }
 * Giáo viên tự đăng ký (giống SimilarExam Studio): tài khoản đầu tiên là
 * quản trị viên + đã kích hoạt; các tài khoản sau là giáo viên dùng thử
 * 5 lượt AI miễn phí, quản trị viên kích hoạt ở /admin/accounts.
 */
export async function POST(req: NextRequest) {
  let body: { username?: unknown; password?: unknown; name?: unknown };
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
  const name = typeof body.name === "string" ? body.name.trim() : "";

  if (username.length < 3) {
    return NextResponse.json(
      { error: "Tên đăng nhập phải có ít nhất 3 ký tự." },
      { status: 400 }
    );
  }
  if (password.length < 6) {
    return NextResponse.json(
      { error: "Mật khẩu phải có ít nhất 6 ký tự." },
      { status: 400 }
    );
  }
  if (!name) {
    return NextResponse.json(
      { error: "Vui lòng nhập họ tên hiển thị." },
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
        { error: "Tên đăng nhập này đã tồn tại. Vui lòng chọn tên khác." },
        { status: 409 }
      );
    }

    const [{ n }] = await db.select({ n: count() }).from(teachers);
    const isFirst = n === 0;

    const passwordHash = await hashPassword(password);
    await db.insert(teachers).values({
      username,
      passwordHash,
      name,
      role: isFirst ? "admin" : "teacher",
      isActive: true,
      trialUsesLeft: 5,
      isPro: isFirst,
    });
    const [created] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.username, username))
      .limit(1);

    return NextResponse.json(
      {
        ok: true,
        teacher: created
          ? {
              id: created.id,
              username: created.username,
              name: created.name,
              role: created.role,
              trialUsesLeft: created.trialUsesLeft,
              isPro: created.isPro,
            }
          : { username, name, role: isFirst ? "admin" : "teacher" },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[auth/register] Lỗi:", err);
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}
