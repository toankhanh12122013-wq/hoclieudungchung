"use client";

// Quản lý đề thi thử của giáo viên: tạo từ đề có sẵn, mở/đóng, xem kết quả.
import Link from "next/link";
import SearchableSelect from "./SearchableSelect";
import { useCallback, useEffect, useState } from "react";
import {
  fmtDateTimeVN,
  fmtDurationSeconds,
  maxAttemptsLabel,
  toDatetimeLocalValue,
} from "@/lib/exam-window";

interface ExamLite {
  id: number;
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  status: string;
}

interface MockExam {
  id: number;
  examId: number;
  examTitle: string;
  title: string;
  code: string;
  durationMinutes: number;
  openAt: string | null;
  closeAt: string | null;
  showAnswers: boolean;
  showLeaderboard: boolean;
  maxAttempts: number;
  isPublished: boolean;
  attemptCount: number;
}

interface ResultRow {
  id: number;
  studentName: string;
  className: string;
  attemptNumber: number;
  autoScore: number | null;
  totalScore: number | null;
  essayPending: boolean;
  durationSeconds: number | null;
  submittedAt: string;
}

function fmtTime(d: string | null): string {
  return fmtDateTimeVN(d);
}

export default function MockExamsManager() {
  const [mocks, setMocks] = useState<MockExam[]>([]);
  const [exams, setExams] = useState<ExamLite[]>([]);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Record<number, ResultRow[]>>({});

  const [examId, setExamId] = useState("");
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState("45");
  const [maxAttempts, setMaxAttempts] = useState("1");
  const [openAt, setOpenAt] = useState("");
  const [closeAt, setCloseAt] = useState("");
  const [showAnswers, setShowAnswers] = useState(true);
  const [showLeaderboard, setShowLeaderboard] = useState(true);
  const [publishNow, setPublishNow] = useState(true);

  // Sửa cài đặt một đề thi thử đã tạo.
  const [editing, setEditing] = useState<MockExam | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDuration, setEditDuration] = useState("45");
  const [editMaxAttempts, setEditMaxAttempts] = useState("1");
  const [editOpenAt, setEditOpenAt] = useState("");
  const [editCloseAt, setEditCloseAt] = useState("");
  const [editShowAnswers, setEditShowAnswers] = useState(true);
  const [editShowLeaderboard, setEditShowLeaderboard] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/mock-exams");
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Không tải được danh sách thi thử.");
      setMocks(json.mockExams ?? []);
      setExams(json.exams ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được danh sách thi thử.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setError("");
    setOk("");
    if (!examId) {
      setError("Thầy chọn đề để làm đề thi thử trước nhé.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/mock-exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examId: Number(examId),
          title,
          durationMinutes: Number(duration),
          maxAttempts: Number(maxAttempts),
          openAt: openAt ? new Date(openAt).toISOString() : null,
          closeAt: closeAt ? new Date(closeAt).toISOString() : null,
          showAnswers,
          showLeaderboard,
          isPublished: publishNow,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Không tạo được đề thi thử.");
      setOk(
        `Đã tạo đề thi thử. Link cho học sinh: /thi-thu/${json.mockExam.code}`
      );
      setTitle("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tạo được đề thi thử.");
    } finally {
      setBusy(false);
    }
  }

  async function patch(id: number, body: Record<string, unknown>) {
    const res = await fetch(`/api/mock-exams/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? "Không sửa được đề thi thử.");
      return;
    }
    await load();
  }

  function startEdit(m: MockExam) {
    setEditing(m);
    setEditTitle(m.title);
    setEditDuration(String(m.durationMinutes));
    setEditMaxAttempts(String(m.maxAttempts));
    setEditOpenAt(toDatetimeLocalValue(m.openAt));
    setEditCloseAt(toDatetimeLocalValue(m.closeAt));
    setEditShowAnswers(m.showAnswers);
    setEditShowLeaderboard(m.showLeaderboard);
    setError("");
    setOk("");
  }

  async function saveEdit() {
    if (!editing) return;
    setSavingEdit(true);
    setError("");
    setOk("");
    try {
      const res = await fetch(`/api/mock-exams/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle,
          durationMinutes: Number(editDuration),
          maxAttempts: Number(editMaxAttempts),
          openAt: editOpenAt ? new Date(editOpenAt).toISOString() : null,
          closeAt: editCloseAt ? new Date(editCloseAt).toISOString() : null,
          showAnswers: editShowAnswers,
          showLeaderboard: editShowLeaderboard,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Không sửa được đề thi thử.");
      setOk(`Đã sửa cài đặt đề thi thử "${json.mockExam.title}".`);
      setEditing(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không sửa được đề thi thử.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function remove(m: MockExam) {
    if (!window.confirm(`Xóa đề thi thử "${m.title}" và toàn bộ kết quả?`))
      return;
    const res = await fetch(`/api/mock-exams/${m.id}`, { method: "DELETE" });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? "Không xóa được đề thi thử.");
      return;
    }
    await load();
  }

  async function toggleResults(m: MockExam) {
    if (results[m.id]) {
      setResults((r) => {
        const next = { ...r };
        delete next[m.id];
        return next;
      });
      return;
    }
    const res = await fetch(`/api/mock-exams/${m.id}/results`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error ?? "Không tải được kết quả.");
      return;
    }
    setResults((r) => ({ ...r, [m.id]: json.results ?? [] }));
  }

  function copyLink(code: string) {
    const url = `${window.location.origin}/thi-thu/${code}`;
    void navigator.clipboard?.writeText(url);
    setOk(`Đã sao chép link: ${url}`);
  }

  return (
    <div>
      <h1>Đề thi thử</h1>
      <p className="muted">
        Học sinh mở link, nhập họ tên + lớp (không cần tài khoản), làm bài tính
        giờ và được chấm tự động. Danh sách đề đang mở ở trang{" "}
        <Link href="/thi-thu">/thi-thu</Link>.
      </p>
      {error && <p className="alert alert-error">{error}</p>}
      {ok && <p className="alert alert-ok">{ok}</p>}

      <section className="card">
        <h2>Tạo đề thi thử từ đề có sẵn</h2>
        <p className="muted">
          Học sinh bắt đầu bất cứ lúc nào trong khung giờ mở; đồng hồ chỉ chạy
          khi học sinh bấm “Bắt đầu”. Hạn nộp của mỗi lượt là lúc sớm hơn trong
          hai mốc: bắt đầu + thời hạn làm bài, hoặc giờ đóng.
        </p>
        <label className="label">Chọn đề trong kho đề thi</label>
        <SearchableSelect
          value={examId}
          placeholder="🔍 Gõ tên đề để tìm nhanh (không dấu cũng được)..."
          options={exams.map((e) => ({
            value: String(e.id),
            label: e.title,
            hint: `${e.subject} — Khối ${e.grade}${e.status !== "published" ? " [chưa phát hành]" : ""}`,
          }))}
          onChange={(v) => {
            setExamId(v);
            const ex = exams.find((x) => x.id === Number(v));
            if (ex) setDuration(String(ex.durationMinutes));
          }}
        />
        <label className="label">Tên đề thi thử (để trống sẽ tự đặt)</label>
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="VD: Thi thử cuối kì 1 — Toán 12 (lần 1)"
        />
        <div className="form-row">
          <div>
            <label className="label">Thời hạn làm bài (phút)</label>
            <input
              className="input"
              type="number"
              min={1}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Số lần làm tối đa (0 = không giới hạn)</label>
            <input
              className="input"
              type="number"
              min={0}
              value={maxAttempts}
              onChange={(e) => setMaxAttempts(e.target.value)}
            />
          </div>
        </div>
        <div className="form-row">
          <div>
            <label className="label">Mở từ (để trống = mở ngay)</label>
            <input
              className="input"
              type="datetime-local"
              value={openAt}
              onChange={(e) => setOpenAt(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Đóng lúc (để trống = không đóng)</label>
            <input
              className="input"
              type="datetime-local"
              value={closeAt}
              onChange={(e) => setCloseAt(e.target.value)}
            />
          </div>
        </div>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={showAnswers}
            onChange={(e) => setShowAnswers(e.target.checked)}
          />{" "}
          Nộp xong cho xem đáp án đúng / sai từng câu
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={showLeaderboard}
            onChange={(e) => setShowLeaderboard(e.target.checked)}
          />{" "}
          Hiện bảng xếp hạng
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={publishNow}
            onChange={(e) => setPublishNow(e.target.checked)}
          />{" "}
          Mở ngay cho học sinh (bỏ chọn để chuẩn bị trước, mở sau)
        </label>
        <div style={{ marginTop: "1rem" }}>
          <button
            className="btn btn-primary"
            onClick={() => void create()}
            disabled={busy}
          >
            {busy ? "Đang tạo…" : "Tạo đề thi thử"}
          </button>
        </div>
      </section>

      {editing && (
        <section className="card">
          <h2>Sửa cài đặt đề thi thử “{editing.title}”</h2>
          <label className="label">Tên đề thi thử</label>
          <input
            className="input"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
          />
          <div className="form-row">
            <div>
              <label className="label">Thời hạn làm bài (phút)</label>
              <input
                className="input"
                type="number"
                min={1}
                value={editDuration}
                onChange={(e) => setEditDuration(e.target.value)}
              />
            </div>
            <div>
              <label className="label">
                Số lần làm tối đa (0 = không giới hạn)
              </label>
              <input
                className="input"
                type="number"
                min={0}
                value={editMaxAttempts}
                onChange={(e) => setEditMaxAttempts(e.target.value)}
              />
            </div>
          </div>
          <div className="form-row">
            <div>
              <label className="label">Mở từ (để trống = mở ngay)</label>
              <input
                className="input"
                type="datetime-local"
                value={editOpenAt}
                onChange={(e) => setEditOpenAt(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Đóng lúc (để trống = không đóng)</label>
              <input
                className="input"
                type="datetime-local"
                value={editCloseAt}
                onChange={(e) => setEditCloseAt(e.target.value)}
              />
            </div>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={editShowAnswers}
              onChange={(e) => setEditShowAnswers(e.target.checked)}
            />{" "}
            Nộp xong cho xem đáp án đúng / sai từng câu
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={editShowLeaderboard}
              onChange={(e) => setEditShowLeaderboard(e.target.checked)}
            />{" "}
            Hiện bảng xếp hạng
          </label>
          <div style={{ marginTop: "1rem", display: "flex", gap: "0.5rem" }}>
            <button
              className="btn btn-primary"
              onClick={() => void saveEdit()}
              disabled={savingEdit}
            >
              {savingEdit ? "Đang lưu…" : "Lưu cài đặt"}
            </button>
            <button className="btn" onClick={() => setEditing(null)}>
              Hủy
            </button>
          </div>
        </section>
      )}

      <section className="card">
        <h2>Đề thi thử của thầy ({mocks.length})</h2>
        {mocks.length === 0 ? (
          <p className="muted">Chưa có đề thi thử nào.</p>
        ) : (
          mocks.map((m) => (
            <div key={m.id} className="q-block">
              <div className="q-head">
                <strong>{m.title}</strong>
                <span
                  className={`badge ${m.isPublished ? "badge-green" : "badge-gray"}`}
                >
                  {m.isPublished ? "Đang mở" : "Đang đóng"}
                </span>
              </div>
              <p className="muted" style={{ margin: "0.25rem 0" }}>
                Đề gốc: {m.examTitle} · Thời hạn {m.durationMinutes} phút ·
                Tối đa {maxAttemptsLabel(m.maxAttempts)} · Đã nộp:{" "}
                {m.attemptCount} bài · Mở từ: {fmtTime(m.openAt)} · Đóng lúc:{" "}
                {fmtTime(m.closeAt)}
                <br />
                Link học sinh: <code>/thi-thu/{m.code}</code>
              </p>
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                <button className="btn btn-sm" onClick={() => copyLink(m.code)}>
                  Sao chép link
                </button>
                <button className="btn btn-sm" onClick={() => startEdit(m)}>
                  Sửa cài đặt
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    void patch(m.id, { isPublished: !m.isPublished })
                  }
                >
                  {m.isPublished ? "Đóng đề" : "Mở đề"}
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => void toggleResults(m)}
                >
                  {results[m.id] ? "Ẩn kết quả" : "Xem kết quả"}
                </button>
                <a
                  className="btn btn-sm"
                  href={`/api/mock-exams/${m.id}/results?format=csv`}
                >
                  Tải CSV
                </a>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => void remove(m)}
                >
                  Xóa
                </button>
              </div>
              {results[m.id] && (
                <table className="tbl" style={{ marginTop: "0.75rem" }}>
                  <thead>
                    <tr>
                      <th>Họ tên</th>
                      <th>Lớp</th>
                      <th>Lượt làm</th>
                      <th>Điểm trắc nghiệm</th>
                      <th>Tổng điểm</th>
                      <th>Thời gian làm</th>
                      <th>Nộp lúc</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results[m.id].length === 0 ? (
                      <tr>
                        <td colSpan={7} className="muted">
                          Chưa có học sinh nộp bài.
                        </td>
                      </tr>
                    ) : (
                      results[m.id].map((r) => (
                        <tr key={r.id}>
                          <td>{r.studentName}</td>
                          <td>{r.className}</td>
                          <td>{r.attemptNumber}</td>
                          <td>{r.autoScore ?? "—"}</td>
                          <td>
                            {r.totalScore ?? "—"}
                            {r.essayPending ? " (chờ chấm tự luận)" : ""}
                          </td>
                          <td>{fmtDurationSeconds(r.durationSeconds)}</td>
                          <td>{fmtTime(r.submittedAt)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
