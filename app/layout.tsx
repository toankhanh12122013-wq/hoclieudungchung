import type { Metadata, Viewport } from "next";
import Header from "@/components/Header";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import UsageBanner from "@/components/UsageBanner";
import { getSession } from "@/lib/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kho Đề Thầy Tâm — Kiểm tra & Chấm tự luận AI",
  description:
    "Số hóa đề thi Toán từ PDF, Ảnh, Word; tổ chức kho đề thầy Tâm cho học sinh và chấm tự luận bằng AI.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Lớp của em", statusBarStyle: "default" },
  icons: { apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#2563eb" };

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  return (
    <html lang="vi">
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css"
        />
        {/* Bắt sự kiện cài app thật sớm: Chrome có thể bắn
            beforeinstallprompt trước khi React gắn nút bấm, không bắt ở
            đây thì bấm nút sẽ không hiện hộp cài đặt. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.__lopInstallPrompt=null;window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__lopInstallPrompt=e;window.dispatchEvent(new Event('lop-install-ready'));});",
          }}
        />
      </head>
      <body>
        <ServiceWorkerRegister />
        <Header />
        <main className="container">{session?.role === "admin" && <UsageBanner />}{children}</main>
        <footer className="footer">
          Powered by Gemini Free Tier &amp; KaTeX Math Engine
        </footer>
      </body>
    </html>
  );
}
