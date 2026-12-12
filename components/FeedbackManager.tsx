"use client";
// Trang giáo viên: viết nhận xét + danh sách đã gửi (sửa/xóa, số em đã đọc).
import { useCallback, useEffect, useState } from "react";
import FeedbackComposer, { type FeedbackItem } from "@/components/FeedbackComposer";

export default function FeedbackManager() {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [classes, setClasses] = useState<{ id: number; name: string }[]>([]);
  const [exams, setExams] = useState<{ id: number; title: string }[]>([]);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/feedback"); const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error ?? "Không tải được nhận xét."); return; }
    setErr(""); setItems(j.items ?? []); setClasses(j.classes ?? []); setExams(j.exams ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function edit(it: FeedbackItem) {
    const message = window.prompt("Sửa nội dung nhận xét:", it.message);
    if (!message?.trim()) return;
    await fetch(`/api/feedback/${it.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message }) });
    void load();
  }
  async function remove(it: FeedbackItem) {
    if (!window.confirm("Xóa nhận xét này? Học sinh sẽ không thấy nữa.")) return;
    await fetch(`/api/feedback/${it.id}`, { method: "DELETE" });
    void load();
  }
  const className = (id: number) => classes.find((c) => c.id === id)?.name ?? "";
  const examTitle = (id: number | null) => exams.find((e) => e.id === id)?.title ?? "";

  return (
    <div>
      <div className="card">
        <h2>💬 Viết nhận xét gửi học sinh</h2>
        <p className="muted">Học sinh vào <strong>Vào lớp của em → nhập PIN → chọn tên → Nhận xét của thầy</strong> sẽ thấy nhận xét của thầy, chương cần ôn, câu sai và đề luyện gợi ý. Nhận xét riêng chỉ em đó thấy.</p>
        <FeedbackComposer onSent={() => void load()} />
      </div>
      <div className="card">
        <h2>Nhận xét đã gửi ({items.length})</h2>
        {err && <p className="alert alert-error">{err}</p>}
        {items.length === 0 ? <p className="muted">Chưa gửi nhận xét nào.</p> : (
          <table className="tbl"><thead><tr><th>Thời gian</th><th>Gửi cho</th><th>Nội dung</th><th>Đã đọc</th><th></th></tr></thead>
            <tbody>{items.map((it) => (
              <tr key={it.id}>
                <td>{new Date(it.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Saigon" })}</td>
                <td>{it.studentId ? it.studentName : `📢 Cả lớp ${className(it.classId)}`}
                  {it.examTitle && <><br /><span className="muted">{it.examTitle}</span></>}</td>
                <td>{it.message}
                  {it.weakChapters && <><br /><span className="muted">Cần ôn: {it.weakChapters}</span></>}
                  {it.recommendedExamId && <><br /><span className="muted">📚 Đề luyện: {examTitle(it.recommendedExamId)}</span></>}</td>
                <td>{it.readCount} em</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn btn-sm" onClick={() => void edit(it)}>Sửa</button>{" "}
                  <button className="btn btn-sm" onClick={() => void remove(it)}>Xóa</button>
                </td>
              </tr>))}</tbody></table>
        )}
      </div>
    </div>
  );
}
