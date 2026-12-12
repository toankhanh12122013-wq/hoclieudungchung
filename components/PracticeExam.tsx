"use client";
import Link from "next/link";
// Luyện tập đề thầy gợi ý: làm Phần I–III, nộp xem điểm + câu sai/lời giải.
// Không tính vào kết quả chính thức.
import { useEffect, useState } from "react";
import { MathText } from "@/components/Katex";
import type { ExamParts, StudentAnswers } from "@/lib/exam-types";

const LETTERS = ["A", "B", "C", "D"];
interface Wrong { part: string; num: number; question: string; yours: string; correct: string; explanation: string }

export default function PracticeExam({ examId }: { examId: number }) {
  const [title, setTitle] = useState(""); const [parts, setParts] = useState<ExamParts | null>(null);
  const [answers, setAnswers] = useState<StudentAnswers>({});
  const [result, setResult] = useState<{ autoScore: number; totalPoints: number; wrong: Wrong[] } | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const pin = typeof window !== "undefined" ? sessionStorage.getItem("pts-feedback-pin") ?? "" : "";
  const studentId = typeof window !== "undefined" ? Number(sessionStorage.getItem("pts-feedback-student")) : 0;

  useEffect(() => {
    if (!pin || !studentId) { setErr("Em vào Hộp thư phản hồi nhập PIN và chọn tên trước nhé."); return; }
    fetch("/api/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin, studentId, examId }) })
      .then((r) => r.json()).then((j) => { if (j.error) setErr(j.error); else { setTitle(j.title); setParts(j.parts); } })
      .catch(() => setErr("Không tải được đề luyện tập."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId]);

  async function submit() {
    setBusy(true);
    try {
      const r = await fetch("/api/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin, studentId, examId, answers }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error ?? "Chấm bài thất bại."); return; }
      setResult(j); window.scrollTo({ top: 0, behavior: "smooth" });
    } finally { setBusy(false); }
  }

  if (err) return <div><p className="alert alert-error">{err}</p><Link className="btn" href="/phan-hoi">💬 Về hộp thư phản hồi</Link></div>;
  if (!parts) return <p className="muted">Đang tải đề luyện tập…</p>;
  return (
    <div>
      <h2>📚 Luyện tập: {title}</h2>
      <p className="muted">Làm thử để ôn lại, không tính điểm chính thức. Nộp xong em xem ngay câu sai và lời giải.</p>
      {result && (
        <div className="card">
          <p className="alert alert-ok">Điểm luyện tập: <strong>{result.autoScore}/{result.totalPoints}</strong> · Sai/bỏ trống {result.wrong.length} câu.</p>
          {result.wrong.map((w, i) => (
            <div key={i} style={{ borderTop: "1px solid #e5e7eb", padding: "0.6rem 0" }}>
              <strong>{w.part} câu {w.num}</strong><MathText text={w.question} />
              <div>Em chọn: <span style={{ color: "#dc2626" }}><MathText text={w.yours} /></span></div>
              <div>Đáp án đúng: <strong style={{ color: "#16a34a" }}><MathText text={w.correct} /></strong></div>
              {w.explanation && <div className="muted">Lời giải: <MathText text={w.explanation} /></div>}
            </div>
          ))}
          <p><Link className="btn" href="/phan-hoi">💬 Về hộp thư phản hồi</Link></p>
        </div>
      )}
      {parts.mcq.map((q, i) => (
        <div key={q.id} className="card"><strong>Phần I câu {i + 1}.</strong><MathText text={q.question} />
          {q.options.map((o, j) => (
            <label key={j} style={{ display: "block", margin: "0.3rem 0" }}>
              <input type="radio" name={q.id} checked={answers.mcq?.[q.id] === j}
                onChange={() => setAnswers((a) => ({ ...a, mcq: { ...a.mcq, [q.id]: j } }))} />{" "}
              {LETTERS[j]}. <MathText text={o} />
            </label>))}
        </div>
      ))}
      {parts.tf.map((q, i) => (
        <div key={q.id} className="card"><strong>Phần II câu {i + 1}.</strong><MathText text={q.question} />
          {q.statements.map((s, j) => (
            <div key={j} style={{ margin: "0.3rem 0" }}>{"abcd"[j]}) <MathText text={s.text} />{" "}
              {[true, false].map((v) => (
                <label key={String(v)} style={{ marginRight: 10 }}>
                  <input type="radio" name={`${q.id}-${j}`} checked={answers.tf?.[q.id]?.[j] === v}
                    onChange={() => setAnswers((a) => { const arr = [...(a.tf?.[q.id] ?? [null, null, null, null])]; arr[j] = v; return { ...a, tf: { ...a.tf, [q.id]: arr } }; })} />{" "}
                  {v ? "Đúng" : "Sai"}
                </label>))}
            </div>))}
        </div>
      ))}
      {parts.short.map((q, i) => (
        <div key={q.id} className="card"><strong>Phần III câu {i + 1}.</strong><MathText text={q.question} />
          <input className="input" placeholder="Đáp số của em" value={answers.short?.[q.id] ?? ""}
            onChange={(e) => setAnswers((a) => ({ ...a, short: { ...a.short, [q.id]: e.target.value } }))} />
        </div>
      ))}
      <p><button className="btn btn-primary" disabled={busy} onClick={() => void submit()}>
        {busy ? "Đang chấm…" : result ? "Nộp lại xem điểm mới" : "Nộp bài luyện tập"}</button></p>
    </div>
  );
}
