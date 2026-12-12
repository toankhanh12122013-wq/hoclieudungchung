"use client";
// Chứng nhận thăng hạng theo mẫu file Cây Hạnh Phúc gốc của thầy.
import { STAGES } from "@/lib/cay-hanh-phuc";

export interface CertificateData {
  name: string; className: string; stt: number;
  points: number; month: string; stageIdx: number;
}

export function monthLabel(month: string): string {
  const [y, m] = month.split("-");
  return `tháng ${Number(m)}/${y}`;
}

export function CertificateView({ data }: { data: CertificateData }) {
  const stage = STAGES[data.stageIdx];
  return (
    <div style={{
      border: "3px double #16a34a", borderRadius: 16, padding: "28px 24px",
      textAlign: "center", background: "#f0fdf4", color: "#14532d", maxWidth: 640, margin: "0 auto",
    }}>
      <div style={{ fontWeight: 700, letterSpacing: 1 }}>Trường THPT Ba Tri</div>
      <div style={{ fontSize: 44, margin: "6px 0" }}>🌳</div>
      <h2 style={{ margin: "4px 0", letterSpacing: 1 }}>CHỨNG NHẬN THĂNG HẠNG</h2>
      <div style={{ fontSize: 15, letterSpacing: 1 }}>CÂY HẠNH PHÚC — HỌC TOÁN CÙNG THẦY TÂM</div>
      <p style={{ marginTop: 16 }}>Trân trọng chứng nhận học viên</p>
      <div style={{ fontSize: 30, fontWeight: 800 }}>{data.name}</div>
      <p>Lớp {data.className} · Số thứ tự {data.stt}</p>
      <p>
        Đã đạt <strong>{data.points} điểm</strong> Cây Hạnh Phúc trong {monthLabel(data.month)},
        giai đoạn {stage.icon} <strong>{stage.name}</strong>, với không quá 1 lần vi phạm
        tiêu chí cần cải thiện — xứng đáng được thăng hạng và nhận phần quà khích lệ của giáo viên.
      </p>
      <div style={{ textAlign: "right", marginTop: 28, paddingRight: 32 }}>
        Giáo viên bộ môn<br /><br /><br /><strong>Nguyễn Văn Tâm</strong>
      </div>
    </div>
  );
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function printCertificate(data: CertificateData) {
  const stage = STAGES[data.stageIdx];
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8">
<title>Chứng nhận thăng hạng — ${esc(data.name)}</title>
<style>body{font-family:"Times New Roman",serif;margin:40px;color:#14532d}
.cert{border:3px double #16a34a;border-radius:16px;padding:36px 32px;text-align:center;background:#f0fdf4}
h2{letter-spacing:1px}.name{font-size:32px;font-weight:800}.sign{text-align:right;margin-top:36px;padding-right:40px}
@media print{body{margin:12mm}}</style></head><body><div class="cert">
<div><b>Trường THPT Ba Tri</b></div><div style="font-size:48px">🌳</div>
<h2>CHỨNG NHẬN THĂNG HẠNG</h2><div>CÂY HẠNH PHÚC — HỌC TOÁN CÙNG THẦY TÂM</div>
<p style="margin-top:18px">Trân trọng chứng nhận học viên</p>
<div class="name">${esc(data.name)}</div>
<p>Lớp ${esc(data.className)} · Số thứ tự ${data.stt}</p>
<p>Đã đạt <b>${data.points} điểm</b> Cây Hạnh Phúc trong ${esc(monthLabel(data.month))},
giai đoạn ${stage.icon} <b>${esc(stage.name)}</b>, với không quá 1 lần vi phạm tiêu chí
cần cải thiện — xứng đáng được thăng hạng và nhận phần quà khích lệ của giáo viên.</p>
<div class="sign">Giáo viên bộ môn<br><br><br><b>Nguyễn Văn Tâm</b></div>
</div><script>window.onload=function(){window.print()}<\/script></body></html>`);
  w.document.close();
}
