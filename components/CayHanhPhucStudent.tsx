"use client";
// Học sinh xem Cây Hạnh Phúc bằng mã PIN lớp (dùng chung PIN Vào lớp của em).
// Riêng tư: em chỉ thấy lá/giai đoạn/nhóm của mình và cây lớp ẩn danh —
// không tên, không điểm của bạn khác.
import { useEffect, useState } from "react";
import { GROUP_COLORS, hasCertificate, STAGES, type GroupName } from "@/lib/cay-hanh-phuc";
import { Scatter, TreeVisual } from "@/components/CayHanhPhucTree";
import { CertificateView, printCertificate } from "@/components/CayHanhPhucCertificate";

interface Roster { id: number; name: string; stt: number }
interface CritEvent { date: string; type: "pos" | "neg"; name: string; points: number }
interface Me {
  id: number; name: string; avg: number | null; latest: number | null;
  attempts: number; points: number; stage: string; stageIcon: string;
  monthPoints?: number; viol?: number; eligible?: boolean; stt?: number;
  promotion?: { month: string; fromStage: number; toStage: number; points: number; eligible: boolean } | null;
  group: GroupName; x: number | null; y: number | null;
  month?: string; dishonesty?: boolean; events?: CritEvent[];
}
interface Leaf { id: number; stageIdx: number; group: GroupName; x: number | null; y: number | null; isMe: boolean }

export default function CayHanhPhucStudent() {
  const [pin, setPin] = useState("");
  const [className, setClassName] = useState("");
  const [roster, setRoster] = useState<Roster[] | null>(null);
  const [search, setSearch] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [leaves, setLeaves] = useState<Leaf[]>([]);
  const [stageCounts, setStageCounts] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function post(body: object) {
    const res = await fetch("/api/cay-hanh-phuc/student", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j?.error ?? "Chưa vào được. Em thử lại nhé.");
    return j;
  }

  async function enterPin(p = pin) {
    setLoading(true); setError("");
    try {
      const j = await post({ pin: p });
      setClassName(j.className ?? "");
      setRoster(j.roster ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : "Lỗi kết nối."); }
    finally { setLoading(false); }
  }

  async function pick(studentId: number, p = pin) {
    setLoading(true); setError("");
    try {
      const j = await post({ pin: p, studentId });
      setMe(j.me); setLeaves(j.classmates ?? []); setStageCounts(j.stageCounts ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : "Lỗi kết nối."); }
    finally { setLoading(false); }
  }

  // Vào từ menu "Vào lớp của em": đã có PIN + tên thì vào thẳng cây của em.
  useEffect(() => {
    const p = sessionStorage.getItem("pts-feedback-pin");
    const s = Number(sessionStorage.getItem("pts-feedback-student"));
    if (p && s) {
      setPin(p);
      void (async () => {
        try {
          const j = await post({ pin: p });
          setClassName(j.className ?? "");
          setRoster(j.roster ?? []);
          await pick(s, p);
        } catch { /* để em tự nhập PIN lại */ }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (me) {
    const stageIdx = STAGES.findIndex((x) => x.name === me.stage);
    const pts = Math.max(0, me.points);
    const next = STAGES[stageIdx + 1];
    const lo = STAGES[stageIdx].min;
    const progress = next ? Math.min(100, Math.max(0, ((pts - lo) / (next.min - lo)) * 100)) : 100;
    const remain = next ? Math.max(0, next.min - pts) : 0;
    const events = me.events ?? [];
    const gained = events.filter((e) => e.points > 0).reduce((a, e) => a + e.points, 0);
    const lost = events.filter((e) => e.points < 0).reduce((a, e) => a + e.points, 0);
    const byName = new Map<string, { name: string; count: number; points: number; type: string }>();
    for (const e of events) {
      const k = e.type + e.name; const cur = byName.get(k) ?? { name: e.name, count: 0, points: 0, type: e.type };
      cur.count++; cur.points += e.points; byName.set(k, cur);
    }
    const breakdown = [...byName.values()].sort((a, b) => b.points - a.points);
    const certData = {
      name: me.name, className, stt: me.stt ?? 0,
      points: me.eligible ? (me.monthPoints ?? me.points)
        : (me.promotion?.points ?? me.monthPoints ?? me.points),
      month: me.promotion?.month ?? new Date().toISOString().slice(0, 7),
      stageIdx: me.eligible ? STAGES.length - 1 : (me.promotion?.toStage ?? stageIdx),
    };
    const showCertificate = hasCertificate({
      toStage: certData.stageIdx, points: certData.points,
      eligible: (me.promotion?.eligible ?? false) || (me.eligible ?? false),
    });
    const celebrate = Boolean(me.eligible || me.promotion);
    const MOTIVATION = [
      "Hạt mầm đã gieo rồi — chăm chỉ mỗi buổi học, cây sẽ nảy mầm xanh! 🌱",
      "Mầm xanh đang lớn — thêm vài điểm nữa là thành Chồi non! 🌿",
      "Chồi non vươn cao — giữ nhịp học tập để cây ra Lá nhé! 🌲",
      "Lá xanh um rồi — sắp nở Hoa, cố lên em! 🍃",
      "Hoa đã nở — chỉ còn một chặng nữa là kết Trái! 🌸",
      "Cây của em đã kết Trái 🍎 — giai đoạn cao nhất, giữ vững phong độ nhé!",
    ];
    return (
      <div>
        <style>{`
          @keyframes cayFall { 0%{transform:translateY(-10vh) rotate(0)} 100%{transform:translateY(105vh) rotate(540deg)} }
          @keyframes caySway { 0%,100%{transform:rotate(-1.2deg)} 50%{transform:rotate(1.2deg)} }
          @keyframes cayPulse { 0%,100%{transform:scale(1)} 50%{transform:scale(1.12)} }
          @keyframes cayGrow { from{width:0} }
          .cay-confetti{position:fixed;top:0;pointer-events:none;z-index:50;animation:cayFall linear forwards}
        `}</style>
        {celebrate && Array.from({ length: 36 }).map((_, i) => (
          <span key={i} className="cay-confetti" style={{
            left: `${(i * 37) % 100}%`, fontSize: 16 + (i % 4) * 6,
            animationDuration: `${2.6 + (i % 5) * 0.5}s`, animationDelay: `${(i % 9) * 0.18}s`,
          }}>{["🍃", "🌸", "⭐", "🎉", "🍎"][i % 5]}</span>
        ))}
        <h1>🌳 Cây Hạnh Phúc lớp {className}</h1>
        {/* Cây lớn của riêng em, như app gốc */}
        <div className="card" style={{
          textAlign: "center", border: "none", color: "#14532d",
          background: "linear-gradient(180deg,#bae6fd 0%,#e0f2fe 45%,#dcfce7 78%,#bbf7d0 100%)",
          borderRadius: 20, overflow: "hidden",
        }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>☀️ Cây của em</div>
          <h2 style={{ margin: "4px 0" }}>{me.name}</h2>
          <div style={{ position: "relative", display: "inline-block", animation: "caySway 4s ease-in-out infinite", transformOrigin: "50% 100%" }}>
            <div style={{ fontSize: 120 + stageIdx * 14, lineHeight: 1.05 }}>
              {stageIdx === 0 ? "🌱" : stageIdx === 1 ? "🌿" : "🌳"}
            </div>
            <div style={{
              position: "absolute", top: "6%", right: "-14%", fontSize: 44,
              animation: "cayPulse 1.6s ease-in-out infinite",
              filter: "drop-shadow(0 0 8px #facc15)",
            }}>{me.stageIcon}</div>
            <div style={{
              position: "absolute", top: "38%", left: "50%", transform: "translateX(-50%)",
              background: "#fef9c3", border: "2px solid #eab308", borderRadius: 999,
              padding: "2px 12px", fontWeight: 800, fontSize: 14, whiteSpace: "nowrap",
            }}>⭐ {me.name}</div>
          </div>
          <div style={{ fontSize: 30, fontWeight: 900, color: STAGES[stageIdx].color }}>
            {me.stageIcon} {me.stage} · {me.points}/30 điểm
          </div>
          <p style={{ fontWeight: 600, margin: "6px 0" }}>{MOTIVATION[stageIdx]}</p>
          {/* Hành trình 6 giai đoạn */}
          <div style={{ display: "flex", justifyContent: "space-between", maxWidth: 560, margin: "14px auto 4px" }}>
            {STAGES.map((st, i) => (
              <div key={st.name} style={{ flex: 1, opacity: i <= stageIdx ? 1 : 0.35, textAlign: "center" }}>
                <div style={{ fontSize: i === stageIdx ? 34 : 24 }}>{st.icon}</div>
                <div style={{ fontSize: 12, fontWeight: i === stageIdx ? 900 : 600 }}>{st.name}</div>
                <div style={{ fontSize: 11 }} className="muted">{st.min}đ</div>
              </div>
            ))}
          </div>
          <div style={{ maxWidth: 560, margin: "6px auto", height: 18, background: "#ffffffaa", borderRadius: 999, overflow: "hidden", border: "1px solid #86efac" }}>
            <div style={{
              width: `${next ? ((pts / 30) * 100) : 100}%`, height: "100%",
              background: "linear-gradient(90deg,#4ade80,#16a34a,#f59e0b)",
              borderRadius: 999, animation: "cayGrow 1.2s ease-out",
            }} />
          </div>
          {next ? (
            <p>Còn <strong>{remain} điểm</strong> nữa là cây lên giai đoạn {next.icon} <strong>{next.name}</strong> (mốc {next.min} điểm) — em đã đi {Math.round(progress)}% chặng này.</p>
          ) : (
            <p>🎉 Cây của em đã đạt giai đoạn cao nhất — Trái 🍎!</p>
          )}
          <p style={{ fontSize: 14 }}>
            {me.avg !== null && <>Điểm trung bình <strong>{me.avg}</strong> · </>}
            {me.latest !== null && <>bài gần nhất <strong>{me.latest}</strong> · </>}
            đã làm {me.attempts} bài · nhóm <strong style={{ color: GROUP_COLORS[me.group] }}>{me.group}</strong>
            {me.eligible && <> · 🏆 đủ điều kiện thăng hạng</>}
          </p>
        </div>

        {(me.eligible || me.promotion) && (
          <div className="card" style={{ textAlign: "center", borderColor: "#facc15", background: "#fefce8" }}>
            <div style={{ fontSize: 40 }}>🎉</div>
            <h2>{showCertificate ? "THÔNG BÁO THĂNG HẠNG CÂY HẠNH PHÚC!" : "CHÚC MỪNG LÊN GIAI ĐOẠN MỚI!"}</h2>
            <p>Chúc mừng em <strong>{me.name}</strong>
              {me.promotion && <> — {STAGES[me.promotion.fromStage].icon} {STAGES[me.promotion.fromStage].name}
                {" ➜ "}{STAGES[me.promotion.toStage].icon} <strong>{STAGES[me.promotion.toStage].name}</strong></>}
            </p>
            {showCertificate ? (
              <>
                <CertificateView data={certData} />
                <button className="btn btn-primary" style={{ marginTop: 12 }}
                  onClick={() => printCertificate(certData)}>🖨️ In chứng nhận của em</button>
              </>
            ) : (
              <p>🎉 Chúc mừng em đã lên giai đoạn mới! Chứng nhận chỉ cấp khi đạt <strong>Trái (30 điểm)</strong> — em cố gắng thêm nhé.</p>
            )}
          </div>
        )}

        {/* Điểm tiêu chí tháng này của riêng em */}
        <div className="card">
          <h2>⭐ Điểm của em tháng {me.month ? `${me.month.slice(5)}/${me.month.slice(0, 4)}` : "này"}</h2>
          <p>
            Cộng <strong style={{ color: "#16a34a" }}>+{gained} điểm</strong>
            {lost < 0 && <> · trừ <strong style={{ color: "#dc2626" }}>{lost} điểm</strong></>}
            {" "}· tổng tháng <strong>{me.monthPoints ?? 0} điểm</strong>
            {typeof me.viol === "number" && me.viol > 0 && <> · {me.viol} lần cần cải thiện</>}
          </p>
          {breakdown.length === 0 ? (
            <p className="muted">Tháng này thầy chưa chấm tiêu chí cho em. Em tham gia tiết học, làm bài tập đầy đủ, thi online để cây lớn nhanh nhé!</p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 8 }}>
              {breakdown.map((b) => (
                <div key={b.type + b.name} style={{
                  border: `1px solid ${b.points >= 0 ? "#bbf7d0" : "#fecaca"}`,
                  background: b.points >= 0 ? "#f0fdf4" : "#fef2f2",
                  borderRadius: 12, padding: "8px 12px",
                }}>
                  <strong style={{ color: b.points >= 0 ? "#16a34a" : "#dc2626" }}>
                    {b.points > 0 ? `+${b.points}` : b.points} điểm
                  </strong>{" "}{b.name}{b.count > 1 ? ` (×${b.count} lần)` : ""}
                </div>
              ))}
            </div>
          )}
          {next && (
            <p style={{ marginTop: 12 }}>💡 <strong>Cách lên {next.name} nhanh:</strong> tham gia tiết học (+2), làm đầy đủ bài tập (+2),
              xây dựng bài (+2), giúp bạn học tập (+5), thi online (+1), điểm thi thử từ 6,5 (+10).</p>
          )}
        </div>

        <div className="card">
          <h2>🌳 Cây của cả lớp (ẩn danh)</h2>
          <TreeVisual stageCounts={stageCounts} total={leaves.length} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", marginTop: 10 }}>
            {leaves.map((l) => (
              <span key={l.id} title={l.isMe ? "Lá của em" : "Lá ẩn danh"}
                style={{
                  fontSize: l.isMe ? 30 : 19, padding: "2px 5px", borderRadius: 10,
                  background: l.isMe ? "#fef9c3" : "transparent",
                  outline: l.isMe ? "3px solid #eab308" : "none",
                }}>
                {STAGES[l.stageIdx].icon}{l.isMe ? "⭐" : ""}
              </span>
            ))}
          </div>
          <p className="muted" style={{ textAlign: "center" }}>
            🔒 Lá viền vàng ⭐ là lá của em. Bạn khác là lá ẩn danh — không hiện tên, điểm của bạn nào.
            Lớp đang có {stageCounts.map((n, i) => n ? `${n} em ${STAGES[i].name}` : "").filter(Boolean).join(" · ")}.
          </p>
        </div>
        <div className="card">
          <h2>Vị trí của em trong lớp</h2>
          <Scatter points={leaves.map((l) => ({
            id: l.id, x: l.x, y: l.y, group: l.group, isMe: l.isMe,
            label: l.isMe ? "Em ở đây" : "Bạn cùng lớp (ẩn danh)",
          }))} />
        </div>
        <button className="btn" onClick={() => { setMe(null); setRoster(null); setPin(""); }}>
          Xem lớp khác
        </button>
      </div>
    );
  }

  if (roster) {
    const list = roster.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
    return (
      <div>
        <h1>🌳 Cây Hạnh Phúc lớp {className}</h1>
        <p className="muted">Em chọn đúng tên của mình để xem lá của em trên cây lớp. Trang chỉ hiện thông tin của riêng em, không hiện tên/điểm của bạn khác.</p>
        {error && <p className="alert alert-error">{error}</p>}
        {roster.length === 0 ? (
          <p className="alert alert-warn">Lớp chưa có danh sách học sinh. Em báo giáo viên nhập danh sách lớp nhé.</p>
        ) : (
          <>
            <input className="input" placeholder="Tìm tên của em…" value={search}
              onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: "0.75rem" }} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: 8 }}>
              {list.map((r) => (
                <button key={r.id} className="btn" disabled={loading} onClick={() => void pick(r.id)}
                  style={{ textAlign: "left" }}>
                  {r.stt}. {r.name}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div>
      <h1>🌳 Cây Hạnh Phúc</h1>
      <p className="muted">
        Em nhập <strong>mã PIN vào lớp</strong> (cùng mã PIN vào lớp thi, giáo viên đã cho),
        chọn tên của mình để xem lá của em trên cây hạnh phúc của lớp.
        🔒 Em chỉ thấy thông tin của riêng mình và cây lớp ẩn danh — không thấy tên, điểm của bạn khác.
      </p>
      {error && <p className="alert alert-error">{error}</p>}
      <label className="label" htmlFor="cayPin">Mã PIN vào lớp</label>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <input id="cayPin" className="input" value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          onKeyDown={(e) => { if (e.key === "Enter") void enterPin(); }}
          placeholder="Ví dụ: 1234" inputMode="numeric" autoComplete="off"
          style={{ maxWidth: 220, letterSpacing: "0.3em", fontSize: "1.2rem" }} />
        <button className="btn btn-primary" onClick={() => void enterPin()}
          disabled={loading || pin.length < 4}>
          {loading ? "Đang kiểm tra…" : "Xem cây của lớp"}
        </button>
      </div>
    </div>
  );
}
