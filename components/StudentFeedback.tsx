"use client";
import Link from "next/link";
// Hộp thư phản hồi của học sinh: PIN lớp -> chọn tên -> nhận xét của thầy,
// chương yếu, đề luyện gợi ý, kết quả gần đây kèm câu sai + lời giải.
import { useEffect, useState } from "react";
import { MathText } from "@/components/Katex";

interface Wrong { part: string; num: number; question: string; chapter: string; yours: string; correct: string; explanation: string; blank: boolean }
interface Rec { examId: number; title: string; mockCode: string | null; roomCode: string | null; reason?: string; matchCount?: number }
interface Data {
  className: string; studentName: string; unread: number;
  feedback: { id: number; message: string; examTitle: string; weakChapters: string; toClass: boolean; read: boolean; createdAt: string; recommended: Rec | null }[];
  weakChapters: { name: string; wrongRate: number; wrong: number; total: number; suggestion: string }[];
  suggestedExams: Rec[];
  recentResults: { id: number; examTitle: string; submittedAt: string; totalScore: number | null; totalPoints: number; wrong: Wrong[] }[];
}

export function PracticeButton({ rec, pin, studentId }: { rec: Rec; pin: string; studentId: number }) {
  if (rec.mockCode) return <Link className="btn btn-sm btn-primary" href={`/thi-thu/${encodeURIComponent(rec.mockCode)}`}>⏱️ Vào thi thử: {rec.title}</Link>;
  if (rec.roomCode) return <Link className="btn btn-sm btn-primary" href={`/thi/${encodeURIComponent(rec.roomCode)}`}>🚪 Vào phòng thi: {rec.title}</Link>;
  return (
    <button className="btn btn-sm btn-primary" onClick={() => {
      sessionStorage.setItem("pts-feedback-pin", pin);
      sessionStorage.setItem("pts-feedback-student", String(studentId));
      location.href = `/luyen-tap?examId=${rec.examId}`;
    }}>📚 Luyện tập ngay: {rec.title}</button>
  );
}

export default function StudentFeedback() {
  const [pin, setPin] = useState(""); const [roster, setRoster] = useState<{ id: number; name: string; stt: number }[] | null>(null);
  const [className, setClassName] = useState(""); const [studentId, setStudentId] = useState(0);
  const [data, setData] = useState<Data | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);

  async function call(body: object) {
    const r = await fetch("/api/feedback/student", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? "Không kết nối được máy chủ.");
    return j;
  }
  async function enterPin(p = pin) {
    setBusy(true); setErr("");
    try { const j = await call({ pin: p }); setClassName(j.className); setRoster(j.roster); }
    catch (e) { setErr(e instanceof Error ? e.message : "Lỗi."); } finally { setBusy(false); }
  }
  async function pick(id: number, p = pin) {
    setBusy(true); setErr(""); setStudentId(id);
    try {
      const j = await call({ pin: p, studentId: id }); setData(j);
      sessionStorage.setItem("pts-feedback-pin", p);
      sessionStorage.setItem("pts-feedback-student", String(id));
      if (j.unread > 0) void call({ pin: p, studentId: id, action: "markRead" }).catch(() => undefined);
    } catch (e) { setErr(e instanceof Error ? e.message : "Lỗi."); } finally { setBusy(false); }
  }
  useEffect(() => {
    const p = sessionStorage.getItem("pts-feedback-pin"); const s = Number(sessionStorage.getItem("pts-feedback-student"));
    if (p && s) { setPin(p); void enterPin(p).then(() => pick(s, p)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (data && location.hash === "#de-on-luyen") document.getElementById("de-on-luyen")?.scrollIntoView({ behavior: "smooth" });
  }, [data]);

  if (!data) return (
    <div>
      <h2>💬 Hộp thư phản hồi của thầy</h2>
      <p className="muted">Em nhập mã PIN vào lớp, chọn tên của mình để xem nhận xét của thầy, phần cần ôn và đề luyện tập dành cho em.</p>
      {err && <p className="alert alert-error">{err}</p>}
      {!roster ? (
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input className="input" value={pin} inputMode="numeric" autoComplete="off" placeholder="Mã PIN lớp"
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            onKeyDown={(e) => { if (e.key === "Enter" && pin.length >= 4) void enterPin(); }}
            style={{ maxWidth: 220, letterSpacing: "0.3em", fontSize: "1.2rem" }} />
          <button className="btn btn-primary" disabled={busy || pin.length < 4} onClick={() => void enterPin()}>Vào xem</button>
        </div>
      ) : (
        <div>
          <p>Lớp <strong>{className}</strong> — em chọn tên của mình:</p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {roster.map((s) => <button key={s.id} className="btn btn-sm" disabled={busy} onClick={() => void pick(s.id)}>{s.stt}. {s.name}</button>)}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div>
      <h2>💬 Phản hồi của thầy dành cho {data.studentName} (lớp {data.className})
        {data.unread > 0 && <span className="badge" style={{ marginLeft: 8, background: "#dc2626", color: "#fff", borderRadius: 999, padding: "2px 10px", fontSize: "0.85rem" }}>{data.unread} mới</span>}
      </h2>
      {data.feedback.length === 0 && <p className="alert alert-info">Thầy chưa gửi nhận xét nào. Em xem phần cần ôn và câu sai bên dưới để tự luyện nhé!</p>}
      {data.feedback.map((f) => (
        <div key={f.id} className="card" style={{ borderLeft: f.read ? undefined : "5px solid #dc2626" }}>
          <p style={{ margin: 0 }}>{f.message}</p>
          <p className="muted" style={{ marginBottom: 0 }}>
            {f.toClass ? "📢 Gửi cả lớp" : "✉️ Gửi riêng cho em"}
            {f.examTitle ? ` · Đề: ${f.examTitle}` : ""}
            {f.weakChapters ? ` · Cần ôn: ${f.weakChapters}` : ""}
            {" · "}{new Date(f.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Saigon" })}
          </p>
          {f.recommended && <p style={{ marginBottom: 0 }}><PracticeButton rec={f.recommended} pin={pin} studentId={studentId} /></p>}
        </div>
      ))}

      <h3>🎯 Phần em cần ôn</h3>
      {data.weakChapters.length === 0
        ? <p className="muted">Chưa có chương nào em sai nhiều. Cố gắng giữ phong độ nhé!</p>
        : <ul>{data.weakChapters.map((w) => <li key={w.name}><strong>{w.name}</strong> — sai {w.wrongRate}% ({w.wrong}/{w.total} lượt). {w.suggestion}</li>)}</ul>}

      <h3 id="de-on-luyen">📚 Đề ôn luyện gợi ý cho em</h3>
      {data.suggestedExams.length === 0
        ? <p className="muted">Chưa có đề nào khớp chương cần ôn. Em hỏi thầy để được giao đề luyện nhé.</p>
        : data.suggestedExams.map((e) => (
          <p key={e.examId}><PracticeButton rec={e} pin={pin} studentId={studentId} />
            {e.reason && <span className="muted"> — {e.reason}</span>}</p>
        ))}

      <h3>📝 Kết quả gần đây và câu em làm sai</h3>
      {data.recentResults.length === 0 && <p className="muted">Em chưa có bài nộp nào trong lớp.</p>}
      {data.recentResults.map((r) => (
        <div key={r.id} className="card">
          <strong>{r.examTitle}</strong>
          {r.totalScore !== null && <> — {r.totalScore}/{r.totalPoints} điểm</>}
          <span className="muted"> · {new Date(r.submittedAt).toLocaleString("vi-VN", { timeZone: "Asia/Saigon" })}</span>
          {r.wrong.length === 0 ? <p className="alert alert-ok">🎉 Em không sai câu nào phần trắc nghiệm!</p> : (
            <details>
              <summary>Xem {r.wrong.length} câu sai/bỏ trống và lời giải</summary>
              {r.wrong.map((w, i) => (
                <div key={i} style={{ borderTop: "1px solid #e5e7eb", padding: "0.6rem 0" }}>
                  <strong>{w.part} câu {w.num}</strong> <span className="muted">({w.chapter})</span>
                  <MathText text={w.question} />
                  <div>Em chọn: <span style={{ color: "#dc2626" }}><MathText text={w.yours} /></span></div>
                  <div>Đáp án đúng: <strong style={{ color: "#16a34a" }}><MathText text={w.correct} /></strong></div>
                  {w.explanation && <div className="muted">Lời giải: <MathText text={w.explanation} /></div>}
                </div>
              ))}
            </details>
          )}
        </div>
      ))}
      <p><Link className="btn" href="/thi">🔑 Về trang Vào lớp của em</Link>{" "}
        <Link className="btn" href="/cay-hanh-phuc">🌳 Cây Hạnh Phúc của em</Link></p>
    </div>
  );
}
