import { createHmac, timingSafeEqual } from "crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";

export interface SessionTeacher {
  id: number;
  username: string;
  name: string;
  role: string;
}

const COOKIE_NAME = "pts_session";
const SESSION_DAYS = 7;

function getSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET chưa được cấu hình.");
  }
  console.warn(
    "[auth] SESSION_SECRET chưa cấu hình, dùng khóa mặc định cho dev. Đổi trước khi triển khai production."
  );
  return "dev-only-secret-change-in-production";
}

export async function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 10);
}

export async function verifyPassword(
  pw: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}

function sign(payload: string): string {
  return createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

export async function createSessionCookie(
  teacher: SessionTeacher
): Promise<string> {
  const payload = Buffer.from(
    JSON.stringify({
      ...teacher,
      exp: Date.now() + SESSION_DAYS * 24 * 3600 * 1000,
    })
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export async function setSessionCookie(
  teacher: SessionTeacher
): Promise<void> {
  const value = await createSessionCookie(teacher);
  const store = await cookies();
  store.set(COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getSession(): Promise<SessionTeacher | null> {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) return null;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof data.exp !== "number" || data.exp < Date.now()) return null;
    return {
      id: data.id,
      username: data.username,
      name: data.name,
      role: data.role,
    };
  } catch {
    return null;
  }
}
