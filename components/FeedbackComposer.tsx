"use client";
// Khung viết nhận xét gửi học sinh: dùng ở trang Phản hồi, Thống kê từng
// học sinh và chi tiết bài nộp. Mẫu nhanh + đính kèm đề luyện gợi ý.
import { useEffect, useMemo, useState } from "react";
import { FEEDBACK_TEMPLATES, rankPracticeExams } from "@/lib/feedback";

interface Meta {
  classes: { id: number; name: string }[];
  roster: { id: number; classId: number; name: string }[];
  exams: { id: number; title: string; status: string; chapters: Record<string, number> }[];
  items: FeedbackItem[];
}
export interface FeedbackItem {
  id: number; classId: number; studentId: number | null; studentName: string;
  examTitle: string; weakChapters: string; message: string; readCount: number;
  recommendedExamId: number | null; createdAt: string;
}

export default function FeedbackComposer({
  presetClassName = "", presetStudentName = "", presetWeak = "", submissionId,
  onSent,
}: {
  presetClassName?: string; presetStudentName?: string; presetWeak?: string;
  submissionId?: number; onSent?: () => void;
}) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [classId, setClassId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [message, setMessage] = useState("");
  const [weak, setWeak] = useState(presetWeak);
  const [examId, setExamId] = useState("");
  const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/feedback").then((r) => r.json()).then((j) => {
      if (j.error) { setErr(j.error); return; }
      setMeta(j);
      const cls = j.classes.find((c: { name: string }) => c.name === presetClassName) ?? j.classes[0];
      if (cls) {
        setClassId(String(cls.id));
        const st = j.roster.find((s: { classId: number; name: string }) => s.classId === cls.id && s.name === presetStudentName);
        if (st) setStudentId(String(st.id));
      }
    }).catch(() => setErr("Không tải được danh sách lớp."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const weakList = useMemo(() => weak.split(/[;,]/).map((x) => x.trim()).filter(Boolean), [weak]);
  const suggested = useMemo(() => meta
    ? rankPracticeExams(meta.exams.filter((e) => e.status === "published")
        .map((e) => ({ examId: e.id, title: e.title, chapters: e.chapters, total: 0 })), weakList)
    : [], [meta, weakList]);

  async function send() {
    setBusy(true); setErr(""); setOk("");
    try {
      const r = await fetch("/api/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: Number(classId), studentId: studentId ? Number(studentId) : null,
          submissionId, message, weakChapters: weak,
          recommendedExamId: examId ? Number(examId) : null,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error ?? "Gửi nhận xét thất bại."); return; }
      setOk(studentId ? "Đã gửi nhận xét riêng, học sinh vào hộp thư phản hồi sẽ thấy." : "Đã gửi nhận xét cho cả lớp.");
      setMessage(""); onSent?.();
    } finally { setBusy(false); }
  }

  if (!meta) return <div>{err ? <p className="alert alert-error">{err}</p> : <p className="muted">Đang tải…</p>}</div>;
  const roster = meta.roster.filter((s) => String(s.classId) === classId);
  return (
    <div>
      {err && <p className="alert alert-error">{err}</p>}
      {ok && <p className="alert alert-ok">{ok}</p>}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <label>Lớp{" "}
          <select value={classId} onChange={(e) => { setClassId(e.target.value); setStudentId(""); }}>
            {meta.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        <label>Gửi cho{" "}
          <select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
            <option value="">📢 Cả lớp</option>
            {roster.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>
      </div>
      <p style={{ margin: "0.6rem 0 0.3rem" }}><strong>Mẫu nhanh</strong> <span className="muted">(bấm để chèn, sửa lại theo ý thầy)</span></p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {FEEDBACK_TEMPLATES.map((t, i) => (
          <button key={i} type="button" className="btn btn-sm" title={t}
            onClick={() => setMessage((m) => (m ? `${m}\n${t}` : t))}>Mẫu {i + 1}</button>
        ))}
      </div>
      <textarea className="input" rows={4} value={message} onChange={(e) => setMessage(e.target.value)}
        placeholder="Viết nhận xét cho học sinh, ví dụ: Bài này em sai nhiều ở phần logarit, em xem lại câu sai và làm đề luyện thầy đính kèm nhé…"
        style={{ width: "100%", marginTop: "0.6rem" }} />
      <label className="label">Chương cần ôn (cách nhau dấu ;)</label>
      <input className="input" value={weak} onChange={(e) => setWeak(e.target.value)}
        placeholder="Ví dụ: Hàm số mũ và hàm số lôgarit; Quan hệ vuông góc trong không gian" style={{ width: "100%" }} />
      {suggested.length > 0 && (
        <p className="muted">💡 Đề khớp chương cần ôn: {suggested.map((e) => (
          <button key={e.examId} type="button" className="btn btn-sm" style={{ marginRight: 6 }}
            title={e.reason} onClick={() => setExamId(String(e.examId))}>{e.title} ({e.matchCount} câu)</button>
        ))}</p>
      )}
      <label className="label">📚 Đính kèm đề luyện tập / ôn lại (học sinh bấm vào làm ngay)</label>
      <select className="select" value={examId} onChange={(e) => setExamId(e.target.value)} style={{ width: "100%" }}>
        <option value="">— Không đính kèm (hệ thống tự gợi ý theo chương yếu) —</option>
        {meta.exams.map((e) => <option key={e.id} value={e.id}>{e.title}{e.status !== "published" ? " (chưa phát hành)" : ""}</option>)}
      </select>
      <p style={{ marginTop: "0.8rem" }}>
        <button className="btn btn-primary" disabled={busy || !message.trim() || !classId} onClick={() => void send()}>
          {busy ? "Đang gửi…" : "💬 Gửi nhận xét"}
        </button>
      </p>
    </div>
  );
}
