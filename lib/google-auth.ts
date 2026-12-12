/** Đăng nhập bằng Google (OAuth 2.0 authorization code, viết tay không thư viện).
 *  Cần GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET trong biến môi trường Vercel. */
export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}
export function googleRedirectUri(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/auth/google/callback`;
}
export function buildGoogleAuthUrl(origin: string, state: string): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: googleRedirectUri(origin),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p.toString()}`;
}
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
/** Tên đăng nhập suy từ email, cắt 64 ký tự. */
export function usernameFromEmail(email: string): string {
  const local = normalizeEmail(email).split("@")[0].replace(/[^a-z0-9._-]/g, "");
  return (local || "giaovien").slice(0, 64);
}
/** Quyết định liên kết tài khoản: pure, dễ kiểm thử. */
export function decideGoogleLink(args: {
  byGoogleId: number | null;
  byEmail: number | null;
  byUsername: number | null;
}): { action: "login" | "link" | "create"; teacherId: number | null; usernameTaken: boolean } {
  if (args.byGoogleId) return { action: "login", teacherId: args.byGoogleId, usernameTaken: false };
  if (args.byEmail) return { action: "link", teacherId: args.byEmail, usernameTaken: false };
  return { action: "create", teacherId: null, usernameTaken: Boolean(args.byUsername) };
}
export const GOOGLE_STATE_COOKIE = "pts_google_state";
export const GOOGLE_ERRORS: Record<string, string> = {
  google_chua_cau_hinh: "Đăng nhập bằng Google chưa được quản trị viên cấu hình. Vui lòng đăng nhập bằng tên đăng nhập và mật khẩu.",
  google_huy: "Thầy/cô đã hủy đăng nhập bằng Google. Vui lòng thử lại.",
  google_loi: "Đăng nhập bằng Google không thành công. Vui lòng thử lại.",
  google_email: "Tài khoản Google chưa xác thực email nên không đăng nhập được.",
  google_khoa: "Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.",
};
