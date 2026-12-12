"use client";

import { useCallback, useEffect, useState } from "react";
import {
  fmtDateTimeVN,
  maxAttemptsLabel,
  toDatetimeLocalValue,
} from "@/lib/exam-window";
import { matchesSearch } from "@/lib/search-text";

interface ExamItem {
  id: number;
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  questionCount: number;
}

interface ClassItem {
  id: number;
  name: string;
  hasPin: boolean;
  studentCount: number;
}

interface RoomItem {
  id: number;
  examId: number;
  classId: number;
  name: string;
  durationMinutes: number;
  openAt: string | null;
  closeAt: string | null;
  maxAttempts: number;
  code: string;
  shuffleQuestions: boolean;
  shuffleAnswers: boolean;
  examTitle: string;
  className: string;
}

function roomStatus(r: RoomItem): { label: string; cls: string } {
  const now = Date.now();
  const open = r.openAt ? new Date(r.openAt).getTime() : null;
  const close = r.closeAt ? new Date(r.closeAt).getTime() : null;
  if (close !== null && now > close) return { label: "Đã đóng", cls: "badge-gray" };
  if (open !== null && now < open) return { label: "Sắp mở", cls: "badge-yellow" };
  return { label: "Đang mở", cls: "badge-green" };
}

function fmtTime(v: string | null): string {
  return fmtDateTimeVN(v);
}

export default function AssignManager() {
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [roomsList, setRoomsList] = useState<RoomItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [examSearch, setExamSearch] = useState("");
  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<number | null>(null);

  const [roomName, setRoomName] = useState("");
  const [duration, setDuration] = useState(45);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [openAt, setOpenAt] = useState("");
  const [closeAt, setCloseAt] = useState("");
  const [shuffleQ, setShuffleQ] = useState(false);
  const [shuffleA, setShuffleA] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string>("");

  // Sửa cài đặt một phòng đã tạo (thời hạn / khung giờ / số lần làm...).
  const [editing, setEditing] = useState<RoomItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editDuration, setEditDuration] = useState(45);
  const [editMaxAttempts, setEditMaxAttempts] = useState(1);
  const [editOpenAt, setEditOpenAt] = useState("");
  const [editCloseAt, setEditCloseAt] = useState("");
  const [editShuffleQ, setEditShuffleQ] = useState(false);
  const [editShuffleA, setEditShuffleA] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadRooms = useCallback(async () => {
    try {
      const res = await fetch("/api/rooms");
      const data = await res.json().catch(() => ({}));
      if (res.ok) setRoomsList(data.rooms ?? []);
    } catch {
      /* giữ danh sách cũ */
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setError("");
      try {
        const [er, cr] = await Promise.all([
          fetch("/api/exams?status=published"),
          fetch("/api/classes"),
        ]);
        const ed = await er.json().catch(() => ({}));
        const cd = await cr.json().catch(() => ({}));
        if (!er.ok) {
          setError(ed?.error || "Không tải được danh sách đề thi.");
        } else {
          setExams(ed.exams ?? []);
        }
        if (!cr.ok) {
          setError(cd?.error || "Không tải được danh sách lớp.");
        } else {
          setClasses(cd.classes ?? []);
        }
        await loadRooms();
      } catch {
        setError("Không kết nối được máy chủ.");
      } finally {
        setLoading(false);
      }
    })();
  }, [loadRooms]);

  const selectedExam = exams.find((e) => e.id === selectedExamId) ?? null;
  const selectedClass = classes.find((c) => c.id === selectedClassId) ?? null;
  const filteredExams = exams.filter((e) => matchesSearch(e.title, examSearch));

  function pickExam(e: ExamItem) {
    setSelectedExamId(e.id);
    setDuration(e.durationMinutes);
    if (!roomName.trim()) setRoomName(e.title);
  }

  async function createRoom() {
    if (!selectedExamId || !selectedClassId) {
      setError("Vui lòng chọn đề thi và lớp nhận đề.");
      return;
    }
    if (!roomName.trim()) {
      setError("Vui lòng nhập tên phòng thi.");
      return;
    }
    setCreating(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examId: selectedExamId,
          classId: selectedClassId,
          name: roomName.trim(),
          durationMinutes: duration,
          maxAttempts,
          openAt: openAt ? new Date(openAt).toISOString() : null,
          closeAt: closeAt ? new Date(closeAt).toISOString() : null,
          shuffleQuestions: shuffleQ,
          shuffleAnswers: shuffleA,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tạo được phòng thi.");
        return;
      }
      setNotice(
        `Đã tạo phòng thi "${data.room.name}". Học sinh vào trang chủ, nhập mã PIN của lớp là thấy phòng thi này.`
      );
      await loadRooms();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setCreating(false);
    }
  }

  function startEdit(r: RoomItem) {
    setEditing(r);
    setEditName(r.name);
    setEditDuration(r.durationMinutes);
    setEditMaxAttempts(r.maxAttempts ?? 1);
    setEditOpenAt(toDatetimeLocalValue(r.openAt));
    setEditCloseAt(toDatetimeLocalValue(r.closeAt));
    setEditShuffleQ(r.shuffleQuestions);
    setEditShuffleA(r.shuffleAnswers);
    setError("");
    setNotice("");
  }

  async function saveEdit() {
    if (!editing) return;
    setSavingEdit(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/rooms/by-id/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          durationMinutes: editDuration,
          maxAttempts: editMaxAttempts,
          openAt: editOpenAt ? new Date(editOpenAt).toISOString() : null,
          closeAt: editCloseAt ? new Date(editCloseAt).toISOString() : null,
          shuffleQuestions: editShuffleQ,
          shuffleAnswers: editShuffleA,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không sửa được phòng thi.");
        return;
      }
      setNotice(`Đã sửa cài đặt phòng thi "${data.room.name}".`);
      setEditing(null);
      await loadRooms();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteRoom(r: RoomItem) {
    if (!confirm(`Xóa phòng thi "${r.name}"?`)) return;
    try {
      const res = await fetch(`/api/rooms/by-id/${r.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không xóa được phòng thi.");
        return;
      }
      setNotice(`Đã xóa phòng thi "${r.name}".`);
      await loadRooms();
    } catch {
      setError("Không kết nối được máy chủ.");
    }
  }

  async function copyLink(r: RoomItem) {
    const url = `${window.location.origin}/thi`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(r.code);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setError("Không sao chép được link. Link thi: " + url);
    }
  }

  return (
    <div>
      <h1>Giao đề &amp; Phòng thi</h1>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-ok">{notice}</div>}
      {loading && <p className="muted">Đang tải...</p>}

      {/* Bước 1 */}
      <div className="card">
        <h2>Bước 1 — Chọn đề thi (chỉ đề đã xuất bản)</h2>
        <input
          className="input"
          value={examSearch}
          onChange={(e) => setExamSearch(e.target.value)}
          placeholder="🔍 Gõ tên đề để tìm nhanh (không dấu cũng được)..."
        />
        {exams.length === 0 && !loading ? (
          <p className="muted" style={{ marginTop: "0.5rem" }}>
            Chưa có đề thi nào đã xuất bản. Hãy vào Kho đề thi để xuất bản một đề.
          </p>
        ) : (
          <div style={{ marginTop: "0.5rem", maxHeight: "260px", overflowY: "auto" }}>
            {filteredExams.map((e) => (
              <label
                key={e.id}
                className="checkbox-row"
                style={{
                  border: selectedExamId === e.id ? "1px solid #2563eb" : "1px solid #e5e7eb",
                  borderRadius: "0.5rem",
                  padding: "0.5rem 0.75rem",
                  background: selectedExamId === e.id ? "#eff6ff" : "#fff",
                  cursor: "pointer",
                }}
              >
                <input
                  type="radio"
                  name="exam"
                  checked={selectedExamId === e.id}
                  onChange={() => pickExam(e)}
                />
                <span>
                  <strong>{e.title}</strong>{" "}
                  <span className="muted">
                    — {e.subject} · Khối {e.grade} · {e.durationMinutes} phút · {e.questionCount} câu
                  </span>
                </span>
              </label>
            ))}
            {filteredExams.length === 0 && (
              <p className="muted">Không tìm thấy đề thi phù hợp.</p>
            )}
          </div>
        )}
      </div>

      {/* Bước 2 */}
      <div className="card">
        <h2>Bước 2 — Chọn lớp nhận đề</h2>
        {classes.length === 0 && !loading ? (
          <p className="muted">
            Chưa có lớp nào. Hãy tạo lớp ở mục Quản lý lớp học trước.
          </p>
        ) : (
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {classes.map((c) => (
              <button
                key={c.id}
                className="btn"
                onClick={() => setSelectedClassId(c.id)}
                style={
                  selectedClassId === c.id
                    ? { borderColor: "#2563eb", background: "#eff6ff", fontWeight: 700 }
                    : undefined
                }
              >
                {c.name} ({c.studentCount} HS){c.hasPin ? "" : " — chưa có PIN"}
              </button>
            ))}
          </div>
        )}
        {selectedClass && (
          <p style={{ marginTop: "0.5rem" }}>
            Đã chọn lớp: <strong>{selectedClass.name}</strong>
          </p>
        )}
        {selectedClass && !selectedClass.hasPin && (
          <p className="alert alert-warn">
            Lớp {selectedClass.name} chưa có mã PIN vào lớp nên học sinh chưa
            vào thi được. Thầy vào mục{" "}
            <a href="/admin/classes">Lớp &amp; Học sinh</a> đặt mã PIN cho lớp
            trước, rồi quay lại giao đề.
          </p>
        )}
      </div>

      {/* Bước 3 */}
      <div className="card">
        <h2>Bước 3 — Cài đặt phòng thi</h2>
        <label className="label">Tên phòng thi</label>
        <input
          className="input"
          value={roomName}
          onChange={(e) => setRoomName(e.target.value)}
          placeholder="Ví dụ: Kiểm tra 45 phút — 12A1"
        />
        <p className="muted">
          Học sinh bắt đầu bất cứ lúc nào trong khung giờ mở; đồng hồ chỉ chạy
          khi học sinh bấm “Bắt đầu”. Hạn nộp của mỗi lượt là lúc sớm hơn trong
          hai mốc: bắt đầu + thời hạn làm bài, hoặc giờ đóng.
        </p>
        <div className="form-row">
          <div>
            <label className="label">Thời hạn làm bài (phút)</label>
            <input
              className="input"
              type="number"
              min={1}
              max={300}
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value) || 45)}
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
              value={maxAttempts}
              onChange={(e) =>
                setMaxAttempts(Math.max(0, Number(e.target.value) || 0))
              }
            />
          </div>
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
            checked={shuffleQ}
            onChange={(e) => setShuffleQ(e.target.checked)}
          />
          Đảo thứ tự câu hỏi
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={shuffleA}
            onChange={(e) => setShuffleA(e.target.checked)}
          />
          Đảo thứ tự đáp án
        </label>
        <div style={{ marginTop: "0.75rem" }}>
          <button
            className="btn btn-primary"
            onClick={createRoom}
            disabled={creating || !selectedExamId || !selectedClassId || !selectedClass?.hasPin}
          >
            {creating ? "Đang tạo..." : "Tạo phòng thi & Giao đề"}
          </button>
          {selectedExam && (
            <span className="muted" style={{ marginLeft: "0.75rem" }}>
              Đề: {selectedExam.title}
              {selectedClass ? ` — Lớp: ${selectedClass.name}` : ""}
            </span>
          )}
        </div>
      </div>

      {/* Sửa cài đặt phòng đã tạo */}
      {editing && (
        <div className="card">
          <h2>Sửa cài đặt phòng thi “{editing.name}”</h2>
          <label className="label">Tên phòng thi</label>
          <input
            className="input"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />
          <div className="form-row">
            <div>
              <label className="label">Thời hạn làm bài (phút)</label>
              <input
                className="input"
                type="number"
                min={1}
                max={300}
                value={editDuration}
                onChange={(e) => setEditDuration(Number(e.target.value) || 45)}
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
                onChange={(e) =>
                  setEditMaxAttempts(Math.max(0, Number(e.target.value) || 0))
                }
              />
            </div>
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
              checked={editShuffleQ}
              onChange={(e) => setEditShuffleQ(e.target.checked)}
            />
            Đảo thứ tự câu hỏi
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={editShuffleA}
              onChange={(e) => setEditShuffleA(e.target.checked)}
            />
            Đảo thứ tự đáp án
          </label>
          <div style={{ marginTop: "0.75rem", display: "flex", gap: "0.5rem" }}>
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
        </div>
      )}

      {/* Danh sách phòng đã tạo */}
      <div className="card">
        <h2>Danh sách phòng thi đã tạo</h2>
        {roomsList.length === 0 ? (
          <p className="muted">Chưa có phòng thi nào.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Phòng thi</th>
                <th>Đề thi</th>
                <th>Lớp</th>
                <th>Trạng thái</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {roomsList.map((r) => {
                const st = roomStatus(r);
                return (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.name}</strong>
                      <br />
                      <span className="muted" style={{ fontSize: "0.85rem" }}>
                        Thời hạn {r.durationMinutes} phút · Tối đa{" "}
                        {maxAttemptsLabel(r.maxAttempts ?? 1)} · Mở từ:{" "}
                        {fmtTime(r.openAt)} · Đóng lúc: {fmtTime(r.closeAt)}
                      </span>
                    </td>
                    <td>{r.examTitle}</td>
                    <td>{r.className}</td>
                    <td>
                      <span className={`badge ${st.cls}`}>{st.label}</span>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button className="btn btn-sm" onClick={() => copyLink(r)}>
                        {copied === r.code ? "Đã sao chép ✓" : "Sao chép link vào lớp"}
                      </button>{" "}
                      <button className="btn btn-sm" onClick={() => startEdit(r)}>
                        Sửa cài đặt
                      </button>{" "}
                      <button className="btn btn-sm btn-danger" onClick={() => deleteRoom(r)}>
                        Xóa
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
