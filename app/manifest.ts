import type { MetadataRoute } from "next";

// PWA: học sinh "Thêm vào màn hình chính" mở như app, vào thẳng trang lớp.
// Cần đủ: id + start_url + scope + display + biểu tượng 192/512 (kèm bản
// maskable có vùng an toàn) + service worker (public/sw.js) thì Chrome /
// Samsung Internet mới hiện hộp "Cài đặt ứng dụng".
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/thi",
    name: "Kho Đề Thầy Tâm — Lớp của em",
    short_name: "Lớp của em",
    description:
      "Học sinh nhập mã PIN vào lớp: làm bài thi, xem Cây Hạnh Phúc, nhận xét của thầy và đề ôn luyện.",
    start_url: "/thi",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    lang: "vi",
    dir: "ltr",
    categories: ["education"],
    prefer_related_applications: false,
    background_color: "#eff6ff",
    theme_color: "#2563eb",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Vào lớp của em",
        short_name: "Vào lớp",
        url: "/thi",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Cây Hạnh Phúc của em",
        short_name: "Cây Hạnh Phúc",
        url: "/cay-hanh-phuc",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
