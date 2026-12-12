"use client";
// Hình cây + thẻ giai đoạn + biểu đồ phân tán DBSCAN dùng chung
// cho trang giáo viên và trang học sinh (PIN lớp).
import { GROUP_COLORS, STAGES, type GroupName } from "@/lib/cay-hanh-phuc";

export interface ScatterPt {
  id: number; x: number | null; y: number | null;
  group: GroupName; label?: string; isMe?: boolean;
}

export function TreeVisual({ stageCounts, total }: { stageCounts: number[]; total: number }) {
  const grown = stageCounts.reduce((s, n, i) => s + n * i, 0);
  const ratio = total ? grown / (total * 5) : 0; // 0 hạt mầm .. 1 toàn Trái
  const canopyR = 46 + ratio * 54;
  return (
    <div style={{ textAlign: "center" }}>
      <svg viewBox="0 0 260 240" style={{ width: "100%", maxWidth: 300, height: "auto" }} role="img" aria-label="Cây Hạnh Phúc của lớp">
        <ellipse cx="130" cy="222" rx="86" ry="10" fill="#dcfce7" />
        <path d="M124 222 C126 190 127 168 130 146 C133 168 134 190 136 222 Z" fill="#92400e" />
        <path d="M130 168 C112 156 100 142 94 126 M130 158 C148 148 160 134 166 118" stroke="#92400e" strokeWidth="7" fill="none" strokeLinecap="round" />
        <circle cx="130" cy={118 - ratio * 18} r={canopyR} fill="#22c55e" opacity="0.85" />
        <circle cx={130 - canopyR * 0.55} cy={132 - ratio * 14} r={canopyR * 0.62} fill="#16a34a" opacity="0.8" />
        <circle cx={130 + canopyR * 0.55} cy={132 - ratio * 14} r={canopyR * 0.62} fill="#4ade80" opacity="0.85" />
        {stageCounts[5] > 0 && Array.from({ length: Math.min(14, stageCounts[5]) }).map((_, i) => {
          const a = (i / Math.min(14, stageCounts[5])) * Math.PI * 2;
          return <circle key={i} cx={130 + Math.cos(a) * canopyR * 0.72} cy={118 - ratio * 18 + Math.sin(a) * canopyR * 0.72} r="6" fill="#ef4444" stroke="#fff" strokeWidth="1.5" />;
        })}
        {stageCounts[4] > 0 && Array.from({ length: Math.min(10, stageCounts[4]) }).map((_, i) => {
          const a = (i / Math.min(10, stageCounts[4])) * Math.PI * 2 + 0.4;
          return <circle key={i} cx={130 + Math.cos(a) * canopyR * 0.45} cy={118 - ratio * 18 + Math.sin(a) * canopyR * 0.45} r="5" fill="#f9a8d4" stroke="#fff" strokeWidth="1.2" />;
        })}
        <text x="130" y="238" textAnchor="middle" fontSize="13" fontWeight="700" fill="#166534">
          {total} học sinh · độ trưởng thành {Math.round(ratio * 100)}%
        </text>
      </svg>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(104px,1fr))", gap: 8, marginTop: 8 }}>
        {STAGES.map((st, i) => (
          <div key={st.name} style={{ border: `2px solid ${st.color}33`, borderRadius: 12, padding: "8px 6px", background: "#fff" }}>
            <div style={{ fontSize: 24 }}>{st.icon}</div>
            <div style={{ fontWeight: 800, color: st.color }}>{st.name}</div>
            <div className="muted" style={{ fontSize: 12 }}>{st.min}{i < 5 ? `–${STAGES[i + 1].min - 1}` : "+"} điểm cây</div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{stageCounts[i] ?? 0} em</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Scatter({ points }: { points: ScatterPt[] }) {
  const W = 520, H = 380, pad = 44;
  const sx = (v: number) => pad + (v / 10) * (W - pad * 2);
  const sy = (v: number) => H - pad - (v / 10) * (H - pad * 2);
  const pts = points.filter((p) => p.x !== null && p.y !== null);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxWidth: 560, height: "auto", display: "block", margin: "0 auto" }} role="img" aria-label="Biểu đồ phân tán DBSCAN">
        {[0, 2, 4, 6, 8, 10].map((v) => (
          <g key={v}>
            <line x1={sx(v)} y1={pad} x2={sx(v)} y2={H - pad} stroke="#e5e7eb" />
            <line x1={pad} y1={sy(v)} x2={W - pad} y2={sy(v)} stroke="#e5e7eb" />
            <text x={sx(v)} y={H - pad + 18} textAnchor="middle" fontSize="11" fill="#6b7280">{v}</text>
            <text x={pad - 8} y={sy(v) + 4} textAnchor="end" fontSize="11" fill="#6b7280">{v}</text>
          </g>
        ))}
        <line x1={sx(0)} y1={sy(0)} x2={sx(10)} y2={sy(10)} stroke="#cbd5e1" strokeDasharray="5 5" />
        {pts.map((p) => (
          <g key={p.id}>
            <circle cx={sx(p.x!)} cy={sy(p.y!)} r={p.isMe ? 10 : 6}
              fill={GROUP_COLORS[p.group]} fillOpacity={p.isMe ? 1 : 0.75}
              stroke={p.isMe ? "#111827" : "#fff"} strokeWidth={p.isMe ? 3 : 1.2}>
              <title>{p.label ?? ""}</title>
            </circle>
            {p.isMe && <text x={sx(p.x!)} y={sy(p.y!) - 16} textAnchor="middle" fontSize="13" fontWeight="800" fill="#111827">⭐ Em ở đây</text>}
          </g>
        ))}
        <text x={W / 2} y={H - 4} textAnchor="middle" fontSize="12" fill="#374151">Điểm xuất phát (TB nửa đầu các bài)</text>
        <text x={14} y={H / 2} textAnchor="middle" fontSize="12" fill="#374151" transform={`rotate(-90 14 ${H / 2})`}>Điểm hiện tại (TB nửa sau)</text>
      </svg>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", justifyContent: "center", fontSize: 13 }}>
        {(Object.keys(GROUP_COLORS) as GroupName[]).filter((g) => g !== "Chưa có điểm").map((g) => (
          <span key={g}><span style={{ display: "inline-block", width: 11, height: 11, borderRadius: "50%", background: GROUP_COLORS[g], marginRight: 5 }} />{g}</span>
        ))}
      </div>
    </div>
  );
}
