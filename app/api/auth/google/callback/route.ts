import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { count, eq, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import {
  decideGoogleLink, googleConfigured, googleRedirectUri,
  normalizeEmail, usernameFromEmail, GOOGLE_STATE_COOKIE,
} from "@/lib/google-auth";
export const dynamic = "force-dynamic";

function fail(origin: string, code: string) {
  const res = NextResponse.redirect(new URL(`/login?error=${code}`, origin));
  res.cookies.set(GOOGLE_STATE_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

/** GET /api/auth/google/callback — Google trả về sau khi giáo viên đồng ý. */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  if (!googleConfigured()) return fail(origin, "google_chua_cau_hinh");
  const params = req.nextUrl.searchParams;
  if (params.get("error")) return fail(origin, "google_huy");
  const code = params.get("code");
  const state = params.get("state");
  const savedState = req.cookies.get(GOOGLE_STATE_COOKIE)?.value;
  if (!code || !state || !savedState || state !== savedState) {
    return fail(origin, "google_loi");
  }
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID ?? "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        redirect_uri: googleRedirectUri(origin),
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) return fail(origin, "google_loi");
    const token = (await tokenRes.json()) as { access_token?: string };
    if (!token.access_token) return fail(origin, "google_loi");

    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (!infoRes.ok) return fail(origin, "google_loi");
    const info = (await infoRes.json()) as {
      sub?: string; email?: string; email_verified?: boolean; name?: string;
    };
    if (!info.sub || !info.email) return fail(origin, "google_loi");
    if (info.email_verified === false) return fail(origin, "google_email");
    const email = normalizeEmail(info.email);
    const googleId = info.sub;

    const db = getDb();
    const byGoogle = await db.select().from(teachers)
      .where(eq(teachers.googleId, googleId)).limit(1);
    const byEmail = byGoogle.length ? [] : await db.select().from(teachers)
      .where(eq(teachers.email, email)).limit(1);
    // Tài khoản cũ đăng ký bằng tên = email cũng được liên kết.
    const byUsernameEmail = byGoogle.length || byEmail.length ? [] :
      await db.select().from(teachers)
        .where(or(eq(teachers.username, email))).limit(1);
    const linked = byEmail[0] ?? byUsernameEmail[0] ?? null;
    const baseUsername = usernameFromEmail(email);
    const usernameRows = byGoogle.length || linked ? [] :
      await db.select({ id: teachers.id }).from(teachers)
        .where(eq(teachers.username, baseUsername)).limit(1);
    const decision = decideGoogleLink({
      byGoogleId: byGoogle[0]?.id ?? null,
      byEmail: linked?.id ?? null,
      byUsername: usernameRows[0]?.id ?? null,
    });

    let teacher = byGoogle[0] ?? linked ?? null;
    if (decision.action === "link" && teacher) {
      await db.update(teachers)
        .set({ googleId, email })
        .where(eq(teachers.id, teacher.id));
    } else if (decision.action === "create") {
      const [{ n }] = await db.select({ n: count() }).from(teachers);
      const isFirst = n === 0;
      const username = decision.usernameTaken
        ? `${baseUsername.slice(0, 56)}-${randomBytes(3).toString("hex")}`
        : baseUsername;
      // Mật khẩu ngẫu nhiên không dùng đến; giáo viên đăng nhập bằng Google.
      const passwordHash = await hashPassword(randomBytes(24).toString("base64url"));
      const [created] = await db.insert(teachers).values({
        username, passwordHash,
        name: (info.name ?? email).slice(0, 128),
        role: isFirst ? "admin" : "teacher",
        isActive: true, trialUsesLeft: 5, isPro: isFirst,
        email, googleId,
      }).returning();
      teacher = created;
    }
    if (!teacher) return fail(origin, "google_loi");
    if (!teacher.isActive) return fail(origin, "google_khoa");

    await setSessionCookie({
      id: teacher.id, username: teacher.username,
      name: teacher.name, role: teacher.role,
    });
    const res = NextResponse.redirect(new URL("/", origin));
    res.cookies.set(GOOGLE_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (err) {
    console.error("[auth/google] Lỗi:", err);
    return fail(origin, "google_loi");
  }
}
