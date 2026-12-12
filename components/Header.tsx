import Link from "next/link";
import { getSession } from "@/lib/auth";
import { getTrialState, trialBadgeText } from "@/lib/trial";
import HeaderNav, { type NavGroup, type NavItem } from "@/components/HeaderNav";

export default async function Header() {
  const session = await getSession();
  const trial = !session ? null : session.role === "admin"
    ? { role: "admin", isPro: true, trialUsesLeft: 0 }
    : await getTrialState(session.id);

  const publicItems: NavItem[] = [
    { href: "/", label: "Trang chủ", icon: "🏠" },
    { href: "/hoc-lieu", label: "Kho học liệu", icon: "📚" },
    { href: "/thi", label: "Vào lớp của em", icon: "🔑" },
    { href: "/thi-thu", label: "Thi thử", icon: "⏱️" },
  ];
  const groups: NavGroup[] = session
    ? [
        {
          label: "Đề & Ngân hàng",
          items: [
            { href: "/admin/exams/create", label: "Tạo đề AI", icon: "🤖" },
            { href: "/admin/exams", label: "Kho đề thi", icon: "🗂️" },
            { href: "/admin/questions", label: "Ngân hàng câu hỏi", icon: "❓" },
            { href: "/admin/mock-exams", label: "Đề thi thử", icon: "📝" },
          ],
        },
        {
          label: "Lớp & Phòng thi",
          items: [
            { href: "/admin/classes", label: "Lớp & Học sinh", icon: "👥" },
            { href: "/admin/exams/assign", label: "Giao đề & Phòng thi", icon: "🚪" },
            { href: "/admin/results", label: "Kết quả & Chấm điểm", icon: "✅" },
            { href: "/admin/cay-hanh-phuc", label: "Cây Hạnh Phúc", icon: "🌳" },
            { href: "/admin/analytics", label: "Thống kê nội dung sai", icon: "📊" },
            { href: "/admin/feedback", label: "Phản hồi học sinh", icon: "💬" },
          ],
        },
        {
          label: "Học liệu",
          items: [{ href: "/admin/materials", label: "Học liệu của tôi", icon: "📂" }],
        },
        ...(session.role === "admin"
          ? [
              {
                label: "Quản lý",
                items: [
                  { href: "/admin/accounts", label: "Quản lý tài khoản", icon: "🛡️" },
                  { href: "/admin/usage", label: "Dung lượng hệ thống", icon: "📦" },
                ],
              },
            ]
          : []),
      ]
    : [];

  const initial = (session?.name ?? "?").trim().charAt(0).toUpperCase() || "?";

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="brand">
          <span className="brand-mark">📝</span>
          <span>
            Kho Đề Thầy Tâm — THỬ NGHIỆM
            <small>Bản thử R2, không phải trang chính thức</small>
          </span>
        </Link>
        <HeaderNav publicItems={publicItems} groups={groups} />
        <div className="header-user">
          {session ? (
            <>
              <div className="user-chip">
                <span className="user-ava">{initial}</span>
                <span className="user-meta">
                  <span className="nm">{session.name}</span>
                  <br />
                  <span className="rl">
                    {session.role === "admin" ? "Quản trị viên" : "Giáo viên"}
                  </span>
                </span>
              </div>
              {trial && (
                <span
                  className={`badge ${trial.isPro || trial.role === "admin" ? "badge-green" : trial.trialUsesLeft > 0 ? "badge-blue" : "badge-gray"}`}
                >
                  {trialBadgeText(trial)}
                </span>
              )}
              <form action="/api/auth/logout" method="post">
                <button className="btn btn-sm" type="submit">
                  Đăng xuất
                </button>
              </form>
            </>
          ) : (
            <Link href="/login" className="btn btn-sm btn-primary">
              Đăng nhập
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
