import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { buildGoogleAuthUrl, googleConfigured, GOOGLE_STATE_COOKIE } from "@/lib/google-auth";
export const dynamic = "force-dynamic";
/** GET /api/auth/google — chuyển sang Google đăng nhập. */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  if (!googleConfigured()) {
    return NextResponse.redirect(new URL("/login?error=google_chua_cau_hinh", origin));
  }
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(buildGoogleAuthUrl(origin, state));
  res.cookies.set(GOOGLE_STATE_COOKIE, state, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 600,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
