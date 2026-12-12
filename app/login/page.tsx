import Link from "next/link";
import { redirect } from "next/navigation";
import { count } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import LoginForm from "./LoginForm";
import { GOOGLE_ERRORS } from "@/lib/google-auth";
import GoogleButton from "@/components/GoogleButton";

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, string> = {
  ...GOOGLE_ERRORS,
  invalid: "Tên đăng nhập hoặc mật khẩu không đúng.",
  db: "Cơ sở dữ liệu chưa được cấu hình. Vui lòng liên hệ quản trị viên.",
  required: "Vui lòng nhập tên đăng nhập và mật khẩu.",
};

/** Trang đăng nhập giáo viên. Đã đăng nhập thì chuyển về trang chủ. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; registered?: string }>;
}) {
  const session = await getSession();
  if (session) redirect("/");

  const params = await searchParams;
  const errorMsg = params.error
    ? (ERROR_MESSAGES[params.error] ?? "Đã xảy ra lỗi, vui lòng thử lại.")
    : null;

  // Link đăng ký: tài khoản đầu tiên là quản trị, sau đó dùng thử 5 lượt.
  let isFirst = false;
  let dbError = false;
  if (!isDbConfigured()) {
    dbError = true;
  } else {
    try {
      const db = getDb();
      const [{ n }] = await db.select({ n: count() }).from(teachers);
      isFirst = n === 0;
    } catch {
      dbError = true;
    }
  }

  return (
    <div className="auth-wrap">
      <h1>Đăng nhập khu vực Giáo viên</h1>
      <p className="muted">
        Dành cho giáo viên quản lý lớp, đề thi và phòng thi trực tuyến.
      </p>

      {params.registered === "1" && (
        <div className="alert alert-ok">
          Đăng ký thành công. Hãy đăng nhập bằng tài khoản vừa tạo.
        </div>
      )}
      {dbError && (
        <div className="alert alert-error">
          Cơ sở dữ liệu chưa được cấu hình (thiếu DATABASE_URL). Hãy tạo
          database Neon và khai báo biến môi trường DATABASE_URL trước khi đăng
          nhập.
        </div>
      )}

      <div className="card auth-card">
        <LoginForm initialError={errorMsg} />
        <GoogleButton />
      </div>

      <p>
        <Link href="/">← Quay lại Trang chủ</Link>
      </p>
      <p className="alert alert-info">
        {isFirst ? (
          <>
            Hệ thống chưa có tài khoản nào.{" "}
            <Link href="/register">Tạo tài khoản quản trị đầu tiên</Link>
          </>
        ) : (
          <>
            Chưa có tài khoản?{" "}
            <Link href="/register">
              Đăng ký tài khoản giáo viên — dùng thử 5 lượt AI miễn phí
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
