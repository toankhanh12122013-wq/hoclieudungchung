import { NextResponse } from "next/server";
import { getSession, type SessionTeacher } from "./auth";
import { getDb, isDbConfigured } from "./db";

/** Trả 503 JSON khi chưa cấu hình DATABASE_URL. */
export function dbUnavailableResponse(): NextResponse {
  return NextResponse.json(
    {
      error:
        "Chưa cấu hình DATABASE_URL. Hãy tạo database Neon và khai báo biến môi trường DATABASE_URL.",
    },
    { status: 503 }
  );
}

export function errorResponse(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Lấy session giáo viên cho API route.
 * Trả về session, hoặc NextResponse 401 khi chưa đăng nhập.
 */
export async function requireTeacher(): Promise<
  SessionTeacher | NextResponse
> {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Bạn chưa đăng nhập. Vui lòng đăng nhập lại." },
      { status: 401 }
    );
  }
  return session;
}

/** Lấy DB hoặc trả về NextResponse 503 (để route return luôn). */
export function requireDb(): ReturnType<typeof getDb> | NextResponse {
  if (!isDbConfigured()) return dbUnavailableResponse();
  try {
    return getDb();
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không kết nối được database." },
      { status: 503 }
    );
  }
}

/** Sinh mã ngẫu nhiên (chữ hoa + số), dùng cho mã lớp / mã phòng thi. */
export function randomCode(length = 6): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < length; i++) out += chars[bytes[i] % chars.length];
  return out;
}

/** Kiểm tra một giá trị có phải NextResponse (lỗi) hay không. */
export function isErrorResponse(
  v: unknown
): v is NextResponse {
  return v instanceof NextResponse;
}
