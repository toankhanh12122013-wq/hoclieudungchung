import { NextRequest, NextResponse } from "next/server";
import { count, eq } from "drizzle-orm";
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

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Đếm số quản trị viên hiện có (để chặn xóa/hạ quyền admin cuối cùng). */
async function countAdmins(db: ReturnType<typeof getDb>): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(teachers)
    .where(eq(teachers.role, "admin"));
  return n;
}

/**
 * PATCH /api/admin/accounts/[id] — đổi isActive, role, password, kích hoạt
 * dùng AI không giới hạn (isPro), cộng lượt dùng thử (addTrialUses) (chỉ admin).
 * Body: { isActive?: boolean, role?: "teacher" | "admin", password?: string,
 *         isPro?: boolean, addTrialUses?: number }
 * Chặn: vô hiệu hóa chính mình, hạ quyền chính mình, hạ quyền admin cuối cùng.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;
  const teacherId = parseId(id);
  if (teacherId === null) {
    return NextResponse.json(
      { error: "Mã tài khoản không hợp lệ." },
      { status: 400 }
    );
  }

  let body: {
    isActive?: unknown;
    role?: unknown;
    password?: unknown;
    isPro?: unknown;
    addTrialUses?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }

  const updates: Partial<typeof teachers.$inferInsert> = {};
  if (typeof body.isActive === "boolean") updates.isActive = body.isActive;
  if (body.role === "teacher" || body.role === "admin") {
    updates.role = body.role;
  }
  if (typeof body.password === "string" && body.password.length > 0) {
    if (body.password.length < 6) {
      return NextResponse.json(
        { error: "Mật khẩu mới phải có ít nhất 6 ký tự." },
        { status: 400 }
      );
    }
    updates.passwordHash = await hashPassword(body.password);
  }
  if (typeof body.isPro === "boolean") updates.isPro = body.isPro;
  let addUses = 0;
  if (body.addTrialUses !== undefined) {
    const n = Number(body.addTrialUses);
    if (!Number.isInteger(n) || n <= 0 || n > 1000) {
      return NextResponse.json(
        { error: "Số lượt cộng thêm phải là số nguyên từ 1 đến 1000." },
        { status: 400 }
      );
    }
    addUses = n;
  }
  if (Object.keys(updates).length === 0 && addUses === 0) {
    return NextResponse.json(
      { error: "Không có thay đổi nào để cập nhật." },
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
    const [target] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, teacherId))
      .limit(1);
    if (!target) {
      return NextResponse.json(
        { error: "Không tìm thấy tài khoản." },
        { status: 404 }
      );
    }

    // Không được vô hiệu hóa chính tài khoản của mình.
    if (teacherId === session.id && updates.isActive === false) {
      return NextResponse.json(
        { error: "Không thể vô hiệu hóa chính tài khoản của mình." },
        { status: 403 }
      );
    }
    // Không được hạ quyền chính mình, và không được hạ quyền admin cuối cùng.
    if (updates.role === "teacher" && target.role === "admin") {
      if (teacherId === session.id) {
        return NextResponse.json(
          { error: "Không thể hạ quyền chính tài khoản của mình." },
          { status: 403 }
        );
      }
      const adminCount = await countAdmins(db);
      if (adminCount <= 1) {
        return NextResponse.json(
          { error: "Không thể hạ quyền quản trị viên cuối cùng." },
          { status: 403 }
        );
      }
    }

    if (addUses > 0) {
      updates.trialUsesLeft = target.trialUsesLeft + addUses;
    }
    // Nâng lên admin thì tự kích hoạt không giới hạn.
    if (updates.role === "admin") updates.isPro = true;

    await db
      .update(teachers)
      .set(updates)
      .where(eq(teachers.id, teacherId));
    const [updated] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, teacherId))
      .limit(1);
    if (!updated) {
      return NextResponse.json(
        { error: "Không cập nhật được tài khoản." },
        { status: 500 }
      );
    }
    return NextResponse.json({ ok: true, teacher: toPublicTeacher(updated) });
  } catch (err) {
    console.error("[admin/accounts PATCH] Lỗi:", err);
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/accounts/[id] — xóa tài khoản (chỉ admin).
 * Chặn: xóa chính mình, xóa admin cuối cùng.
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;
  const teacherId = parseId(id);
  if (teacherId === null) {
    return NextResponse.json(
      { error: "Mã tài khoản không hợp lệ." },
      { status: 400 }
    );
  }

  if (teacherId === session.id) {
    return NextResponse.json(
      { error: "Không thể xóa chính tài khoản của mình." },
      { status: 403 }
    );
  }

  let db;
  try {
    db = getDb();
  } catch (err) {
    return dbUnavailableResponse(err);
  }

  try {
    const [target] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, teacherId))
      .limit(1);
    if (!target) {
      return NextResponse.json(
        { error: "Không tìm thấy tài khoản." },
        { status: 404 }
      );
    }
    if (target.role === "admin") {
      const adminCount = await countAdmins(db);
      if (adminCount <= 1) {
        return NextResponse.json(
          { error: "Không thể xóa quản trị viên cuối cùng." },
          { status: 403 }
        );
      }
    }

    await db.delete(teachers).where(eq(teachers.id, teacherId));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[admin/accounts DELETE] Lỗi:", err);
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}
