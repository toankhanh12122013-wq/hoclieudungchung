"use client";

import { useCallback, useEffect, useState } from "react";

interface Usage {
  month: string;
  storageBytes: number;
  storageLimit: number;
  storagePercent: number;
  transferBytes: number;
  transferLimit: number;
  transferPercent: number;
  requests: number;
  remainingDataUriFigures: number;
  level: string;
}

const gb = (n: number) => `${(n / 1024 ** 3).toFixed(2)} GB`;
const mb = (n: number) => `${(n / 1024 ** 2).toFixed(1)} MB`;

function Bar({ percent }: { percent: number }) {
  const color = percent >= 95 ? "#dc2626" : percent >= 85 ? "#ea580c" : percent >= 70 ? "#d97706" : "#16a34a";
  return (
    <div style={{ background: "#e5e7eb", borderRadius: 999, height: 16, overflow: "hidden" }}>
      <div style={{ width: `${Math.min(100, percent)}%`, background: color, height: "100%" }} />
    </div>
  );
}

export default function UsagePage() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState("");
  const [calibrate, setCalibrate] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/usage");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setError(d.error || "Không tải được dung lượng.");
    else setUsage(d.usage);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function saveCalibrate() {
    setBusy(true); setMsg("");
    const r = await fetch("/api/admin/usage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transferGB: Number(calibrate.replace(",", ".")) }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) setMsg(d.error || "Không lưu được.");
    else { setUsage(d.usage); setMsg("Đã hiệu chỉnh theo số Neon Console."); }
  }

  async function migrate() {
    setBusy(true); setMsg("Đang chuyển hình thành file ảnh…");
    let guard = 0;
    while (guard++ < 100) {
      const r = await fetch("/api/admin/migrate-figures", { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(d.error || "Chuyển hình thất bại."); break; }
      setMsg(d.message);
      if (d.remaining === 0 || (d.converted === 0 && d.failed > 0)) break;
    }
    setBusy(false);
    load();
  }

  if (error) return <div className="card"><h1>Dung lượng hệ thống</h1><p>{error}</p></div>;
  if (!usage) return <div className="card"><h1>Dung lượng hệ thống</h1><p>Đang tải…</p></div>;
  return (
    <div className="card">
      <h1>Dung lượng hệ thống (Neon miễn phí)</h1>
      <p>Tháng {usage.month}. Trang tự cảnh báo khi đạt 70%, 85%, 95% hạn mức để thầy xử lý trước khi bị tạm dừng.</p>
      <h3>Truyền dữ liệu: {gb(usage.transferBytes)} / {gb(usage.transferLimit)} ({usage.transferPercent.toFixed(1)}%)</h3>
      <Bar percent={usage.transferPercent} />
      <p>Số này app tự ước tính từ dữ liệu trả về ({usage.requests} lượt). Số chính xác xem ở Neon Console → Usage → Network transfer, nhập vào ô dưới để hiệu chỉnh.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={calibrate} onChange={(e) => setCalibrate(e.target.value)} placeholder="vd 1,25 (GB trên Neon)" />
        <button onClick={saveCalibrate} disabled={busy}>Hiệu chỉnh</button>
      </div>
      <h3>Lưu trữ: {mb(usage.storageBytes)} / {gb(usage.storageLimit)} ({usage.storagePercent.toFixed(1)}%)</h3>
      <Bar percent={usage.storagePercent} />
      <h3>Hình đề</h3>
      <p>
        Hình mới nhập vào tự thành file ảnh trên Cloudflare R2 (đã nén; R2 lỗi thì dự phòng Vercel Blob), Neon chỉ giữ đường link.
        Còn khoảng {usage.remainingDataUriFigures} hình nhúng cũ trong đề/ngân hàng.
      </p>
      <button onClick={migrate} disabled={busy}>
        {busy ? "Đang xử lý…" : "Chuyển hình cũ thành file ảnh"}
      </button>
      {msg && <p>{msg}</p>}
    </div>
  );
}
