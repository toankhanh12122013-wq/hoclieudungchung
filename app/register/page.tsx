import Link from "next/link";
import { redirect } from "next/navigation";
import { count } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import RegisterForm from "./RegisterForm";
import GoogleButton from "@/components/GoogleButton";

export const dynamic = "force-dynamic";

/**
 * Trang đăng ký tài khoản giáo viên.
 * Tài khoản đầu tiên là quản trị viên; sau đó giáo viên tự đăng ký dùng thử
 * 5 lượt AI miễn phí. Đã đăng nhập thì về trang chủ.
 */
export default async function RegisterPage() {
  const session = await getSession();
  if (session) redirect("/");

  let dbError = false;
  let isFirst = false;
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
      <h1>{isFirst ? "Tạo tài khoản quản trị đầu tiên" : "Đăng ký tài khoản giáo viên"}</h1>
      <p className="muted">
        {isFirst
          ? "Tài khoản này có quyền quản trị toàn bộ hệ thống: tạo tài khoản giáo viên, quản lý lớp, đề thi và phòng thi."
          : "Đăng ký miễn phí, dùng thử 5 lượt tính năng AI (bóc tách đề, sinh đề, đề tương tự, chấm tự luận). Hết lượt, liên hệ quản trị viên để được kích hoạt dùng không giới hạn. Mỗi giáo viên tự nhập khóa Gemini của mình trong trang Cài đặt."}
      </p>

      {dbError && (
        <div className="alert alert-error">
          Cơ sở dữ liệu chưa được cấu hình (thiếu DATABASE_URL). Hãy tạo
          database Neon và khai báo biến môi trường DATABASE_URL trước khi tạo
          tài khoản.
        </div>
      )}

      <div className="card auth-card">
        <RegisterForm isFirst={isFirst} />
        <GoogleButton />
      </div>

      <p>
        <Link href="/login">← Quay lại Đăng nhập</Link>
      </p>
    </div>
  );
}
