"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface Usage {
  storagePercent: number;
  transferPercent: number;
  level: string;
}

/** Băng cảnh báo cho quản trị viên khi gần hết hạn mức Neon miễn phí. */
export default function UsageBanner() {
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    (() => {
      try {
        const c = sessionStorage.getItem("usage-banner");
        if (c) { const j = JSON.parse(c); if (Date.now() - j.at < 600_000) return Promise.resolve(j.data); }
      } catch {}
      return fetch("/api/admin/usage?light=1").then((r) => (r.ok ? r.json() : null)).then((d) => {
        try { sessionStorage.setItem("usage-banner", JSON.stringify({ at: Date.now(), data: d })); } catch {}
        return d;
      });
    })()
      .then((d) => d?.usage && setUsage(d.usage))
      .catch(() => {});
  }, []);
  if (!usage || usage.level === "ok") return null;
  const worst = Math.max(usage.storagePercent, usage.transferPercent);
  const danger = usage.level === "warn95";
  return (
    <div
      style={{
        background: danger ? "#fee2e2" : "#fef3c7",
        border: `1px solid ${danger ? "#f87171" : "#f59e0b"}`,
        color: danger ? "#7f1d1d" : "#78350f",
        borderRadius: 10,
        padding: "10px 14px",
        margin: "12px 0",
        fontWeight: 600,
      }}
    >
      ⚠️ Dung lượng Neon đã dùng khoảng {worst.toFixed(0)}% hạn mức miễn phí
      (truyền dữ liệu {usage.transferPercent.toFixed(0)}%, lưu trữ{" "}
      {usage.storagePercent.toFixed(0)}%).
      {danger
        ? " Sắp bị tạm dừng như lần trước, thầy xử lý ngay giúp em."
        : " Thầy xem trước để tránh bị tạm dừng."}{" "}
      <Link href="/admin/usage">Xem dung lượng hệ thống</Link>
    </div>
  );
}
