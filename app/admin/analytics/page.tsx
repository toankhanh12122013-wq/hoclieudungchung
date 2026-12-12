"use client";
import { useCallback, useEffect, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import FeedbackComposer from "@/components/FeedbackComposer";
interface Bucket { name: string; total: number; wrong: number; blank: number; wrongRate: number }
interface Student { name:string; className:string; attempts:number; avgScore:number|null; tabExits:number; chapters:Bucket[]; levels:Bucket[]; weakChapters:Bucket[]; weakLevel:Bucket|null; group?:string }
interface Pair { student:string; className:string; chapter:string; wrongRate:number; tutor:string; tutorCorrectRate:number; tutorGroup?:string; reason:string }
interface Data { sourceExams?: { title: string; attempts: number }[]; students?:Student[]; pairs?:Pair[]; attempts: number; totalAnswers: number; overallWrongRate: number; chapters: Bucket[]; levels: Bucket[]; types: Bucket[]; questions: { examTitle: string; part: string; num: number; chapter: string; level: string; text: string; total: number; wrong: number; wrongRate: number }[]; recommendations: string[]; classes: { id: number; name: string }[]; exams: { id: number; title: string }[]; tabFlags: { studentName: string; className: string; examTitle: string; count: number }[] }
function Table({ title, rows }: { title: string; rows: Bucket[] }) {
  return <div className="card"><h2>{title}</h2><table><thead><tr><th>Nội dung</th><th>Lượt trả lời</th><th>Sai</th><th>Bỏ trống</th><th>Tỉ lệ sai</th></tr></thead>
  <tbody>{rows.map(r => <tr key={r.name}><td>{r.name}</td><td>{r.total}</td><td>{r.wrong}</td><td>{r.blank}</td><td><strong style={{ color: r.wrongRate >= 60 ? "#dc2626" : r.wrongRate >= 40 ? "#d97706" : undefined }}>{r.wrongRate}%</strong></td></tr>)}</tbody></table></div>;
}
export default function AnalyticsPage() {
  const [sel, setSel] = useState<Student|null>(null); const [data, setData] = useState<Data | null>(null); const [classId, setClassId] = useState(""); const [examId, setExamId] = useState(""); const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const q = new URLSearchParams(); if (classId) q.set("classId", classId); if (examId) q.set("examId", examId);
    const r = await fetch(`/api/analytics?${q}`); const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error ?? "Không tải được thống kê."); return; } setErr(""); setData(j);
  }, [classId, examId]);
  useEffect(() => { void load(); }, [load]);
  return <div>
    <h1>📊 Thống kê nội dung học sinh sai nhiều</h1>
    <p>Tổng hợp từ bài nộp phòng thi và thi thử của các đề liệt kê ngay dưới đây. Nhãn chương ưu tiên lấy từ ngân hàng câu hỏi; câu chưa có nhãn chỉ được gắn chương khi nội dung có từ khóa rõ ràng, còn lại để “Chưa phân loại” chứ không đoán bừa — thầy rà lại trước khi kết luận.</p>
    <div className="card" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
      <label>Lớp <select value={classId} onChange={e => setClassId(e.target.value)}><option value="">Tất cả lớp</option>{data?.classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label style={{display:"flex",alignItems:"center",gap:8,flex:1,minWidth:320}}>🔍 Đề <SearchableSelect value={examId} onChange={setExamId} emptyLabel="Tất cả đề (gộp mọi đề đã có bài nộp)" placeholder="Gõ tên đề để tìm nhanh (không dấu cũng được)..." options={(data?.exams??[]).map(e=>({value:String(e.id),label:e.title}))} /></label>
      {(classId || examId) && <button onClick={() => { setClassId(""); setExamId(""); setSel(null); }}>✕ Xóa lọc, xem tất cả</button>}
      <button onClick={() => window.print()}>🖨 In / Lưu PDF thống kê</button>
    </div>
    {err && <p className="alert alert-error">{err}</p>}
    {data && <>
      <div className="card"><strong>{data.attempts}</strong> bài nộp · <strong>{data.totalAnswers}</strong> lượt trả lời · tỉ lệ sai chung <strong>{data.overallWrongRate}%</strong>
        <p>📄 Dữ liệu lấy từ {(data.sourceExams ?? []).length} đề: {(data.sourceExams ?? []).length ? (data.sourceExams ?? []).map(e => `${e.title} (${e.attempts} bài nộp)`).join("; ") : "chưa có bài nộp nào"}. Muốn xem riêng một đề, gõ tên đề ở ô tìm kiếm phía trên.</p>
        <h2>🎯 Nội dung cần ôn trong lớp</h2><ul>{data.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
      <Table title="Sai nhiều theo chương/nội dung" rows={data.chapters} />
      <Table title="Sai nhiều theo mức độ" rows={data.levels} />
      <Table title="Sai nhiều theo dạng câu" rows={data.types} />
      <div className="card"><h2>Câu sai nhiều nhất</h2><table><thead><tr><th>Câu</th><th>Chương</th><th>Mức</th><th>Sai/Tổng</th><th>Tỉ lệ</th></tr></thead>
        <tbody>{data.questions.map((q, i) => <tr key={i}><td>{q.part} câu {q.num} — {q.text}</td><td>{q.chapter}</td><td>{q.level}</td><td>{q.wrong}/{q.total}</td><td><strong>{q.wrongRate}%</strong></td></tr>)}</tbody></table></div>
      
      <div className="card"><h2>👤 Thống kê từng học sinh</h2>
        <p>Bấm tên học sinh để xem nội dung cần ôn và bạn kèm đề xuất. Chỉ giáo viên đăng nhập mới thấy bảng này.</p>
        <table><thead><tr><th>Học sinh</th><th>Lớp</th><th>Bài nộp</th><th>Điểm TB</th><th>Chương yếu nhất</th><th>Mức yếu</th><th>Thoát tab</th><th>Nhóm Cây</th></tr></thead>
        <tbody>{(data.students??[]).map((st,i)=><tr key={i}><td><button onClick={()=>setSel(st)}>{st.name}</button></td><td>{st.className}</td><td>{st.attempts}</td><td>{st.avgScore??"—"}</td>
        <td>{st.weakChapters.length?st.weakChapters.map(c=>`${c.name} sai ${c.wrongRate}%`).join("; "):"Chưa rõ"}</td><td>{st.weakLevel?`${st.weakLevel.name} sai ${st.weakLevel.wrongRate}%`:"—"}</td>
        <td>{st.tabExits>3?`🚩 ${st.tabExits}`:st.tabExits}</td><td>{st.group??"—"}</td></tr>)}</tbody></table></div>
      {sel && <div className="card"><h2>🎯 {sel.name} ({sel.className}) — cần ôn gì</h2>
        {sel.weakChapters.length?<ul>{sel.weakChapters.map(c=><li key={c.name}>Ôn <strong>{c.name}</strong>: sai {c.wrongRate}% ({c.wrong}/{c.total}). <a href={`/admin/questions?chapter=${encodeURIComponent(c.name)}`}>Mở Ngân hàng câu hỏi chương này để bốc bài luyện →</a></li>)}</ul>
        :<p>Chưa có chương nào sai từ 40% (tối thiểu 3 lượt trả lời) — tiếp tục theo dõi.</p>}
        <h3>Bạn kèm đề xuất</h3>
        {(data.pairs??[]).filter(x=>x.student===sel.name&&x.className===sel.className).length
          ?<ul>{(data.pairs??[]).filter(x=>x.student===sel.name&&x.className===sel.className).map((x,i)=><li key={i}><strong>{x.tutor}</strong> kèm chương {x.chapter} — {x.reason}</li>)}</ul>
          :<p>Chưa tìm được bạn cùng lớp mạnh rõ ở chương yếu (đúng ≥70%); thầy kèm trực tiếp hoặc giao bài luyện theo chương.</p>}
        <h3>💬 Viết nhận xét gửi {sel.name}</h3>
        <FeedbackComposer key={sel.name+sel.className} presetClassName={sel.className} presetStudentName={sel.name} presetWeak={sel.weakChapters.map(c=>c.name).join("; ")} />
        <button onClick={()=>setSel(null)}>Đóng chi tiết</button></div>}
      <div className="card"><h2>🤝 Đề xuất cặp bạn kèm bạn</h2>
        {(data.pairs??[]).length?<><table><thead><tr><th>Học sinh cần kèm</th><th>Lớp</th><th>Chương yếu</th><th>Sai</th><th>Bạn kèm</th><th>Đúng chương này</th><th>Nhóm Cây</th></tr></thead>
        <tbody>{(data.pairs??[]).map((x,i)=><tr key={i}><td>{x.student}</td><td>{x.className}</td><td>{x.chapter}</td><td>{x.wrongRate}%</td><td><strong>{x.tutor}</strong></td><td>{x.tutorCorrectRate}%</td><td>{x.tutorGroup??"—"}</td></tr>)}</tbody></table>
        <p>Mỗi bạn kèm tối đa 2 lượt chương. Thầy bấm In / Lưu PDF ở trên để in danh sách cặp.</p></>
        :<p>Chưa đủ dữ liệu ghép cặp: cần học sinh yếu một chương (sai ≥40%) và bạn cùng lớp đúng ≥70% chương đó.</p>}</div>
      <div className="card"><h2>📱 Thoát màn hình khi làm bài</h2>
        {data.tabFlags.length ? <table><thead><tr><th>Học sinh</th><th>Lớp</th><th>Đề</th><th>Số lần thoát</th></tr></thead><tbody>
          {data.tabFlags.map((f, i) => <tr key={i}><td>{f.studentName}</td><td>{f.className}</td><td>{f.examTitle}</td><td>{f.count > 3 ? `🚩 ${f.count}` : f.count}</td></tr>)}</tbody></table>
        : <p>Chưa ghi nhận lượt thoát màn hình nào.</p>}
        <p><em>Lưu ý điện thoại: hệ thống ghi nhận khi học sinh chuyển ứng dụng, khóa màn hình hoặc thoát toàn màn hình; không chặn tuyệt đối được việc dùng máy khác.</em></p></div>
    </>}
  </div>;
}
