"use client";
import Link from "next/link";

// Cửa vào duy nhất của học sinh: nhập mã PIN vào lớp, hệ thống tự tìm lớp
// và các phòng thi đang mở của lớp đó. Một phòng -> vào thẳng; nhiều phòng
// -> em chọn phòng. Sau đó chọn tên trong danh sách lớp ở trang phòng thi.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { fmtDateTimeVN, maxAttemptsLabel } from "@/lib/exam-window";
import InstallGuide from "@/components/InstallGuide";

interface OpenRoom {
  code: string;
  name: string;
  examTitle: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  maxAttempts: number;
  openAt: string | null;
  closeAt: string | null;
  state: "not-open" | "open" | "closed";
}

export default function PinEntry() {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [className, setClassName] = useState("");
  const [rooms, setRooms] = useState<OpenRoom[] | null>(null);
  const [roster, setRoster] = useState<{ id: number; name: string; stt: number }[]>([]);
  const [unread, setUnread] = useState<number | null>(null);
  const [studentId, setStudentId] = useState(0);

  function saveSession(id: number) {
    sessionStorage.setItem("pts-feedback-pin", pin);
    sessionStorage.setItem("pts-feedback-student", String(id));
  }

  async function chooseStudent(id: number) {
    setStudentId(id);
    setUnread(null);
    if (!id) return;
    saveSession(id);
    try {
      const r = await fetch("/api/feedback/student", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin, studentId: id }),
      });
      const j = await r.json().catch(() => ({}));
      setUnread(typeof j.unread === "number" ? j.unread : null);
    } catch { setUnread(null); }
  }

  async function enter() {
    if (pin.length < 4) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/vao-lop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error ?? "Mã PIN chưa đúng. Em thử lại nhé.");
        return;
      }
      const list = (json.rooms ?? []) as OpenRoom[];
      setClassName(json.className ?? "");
      setRoster(json.roster ?? []);
      setRooms(list);
    } catch {
      setError("Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.");
    } finally {
      setLoading(false);
    }
  }

  if (rooms !== null) {
    return (
      <div>
        <h2>🏫 Lớp {className} — lớp của em</h2>
        <p className="muted">
          Em chọn tên của mình trước, rồi bấm vào mục em muốn xem. Không cần
          vào thi mới xem được quá trình của mình đâu nhé!
        </p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center", marginBottom: "0.75rem" }}>
          <select className="select" value={studentId || ""} onChange={(e) => void chooseStudent(Number(e.target.value))}>
            <option value="">— Em là ai? Chọn tên của em —</option>
            {roster.map((s) => <option key={s.id} value={s.id}>{s.stt}. {s.name}</option>)}
          </select>
          <InstallGuide />
        </div>
        {!studentId && <p className="alert alert-warn">Em chọn tên của mình ở ô trên để xem Cây Hạnh Phúc, nhận xét của thầy và đề ôn luyện của riêng em nhé.</p>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: "0.6rem", marginBottom: "1rem" }}>
          <a className="card" href="#phong-thi-mo" style={{ textDecoration: "none", textAlign: "center", padding: "1rem 0.5rem" }}>
            <div style={{ fontSize: "2rem" }}>📝</div><strong>Làm bài thi</strong>
            <div className="muted" style={{ fontSize: "0.85rem" }}>{rooms.length ? `${rooms.length} phòng thi của lớp` : "Chưa có phòng đang mở"}</div>
          </a>
          <Link className="card" href="/cay-hanh-phuc" onClick={(e) => { if (!studentId) { e.preventDefault(); alert("Em chọn tên của mình trước nhé!"); } else saveSession(studentId); }} style={{ textDecoration: "none", textAlign: "center", padding: "1rem 0.5rem" }}>
            <div style={{ fontSize: "2rem" }}>🌳</div><strong>Cây Hạnh Phúc của em</strong>
            <div className="muted" style={{ fontSize: "0.85rem" }}>Em đang ở giai đoạn nào?</div>
          </Link>
          <Link className="card" href="/phan-hoi" onClick={(e) => { if (!studentId) { e.preventDefault(); alert("Em chọn tên của mình trước nhé!"); } else saveSession(studentId); }} style={{ textDecoration: "none", textAlign: "center", padding: "1rem 0.5rem" }}>
            <div style={{ fontSize: "2rem" }}>💬</div><strong>Nhận xét của thầy</strong>
            <div className="muted" style={{ fontSize: "0.85rem" }}>{unread !== null && unread > 0 ? `🔴 ${unread} nhận xét mới!` : unread === 0 ? "Chưa có nhận xét mới" : "Xem thầy nhắn gì cho em"}</div>
          </Link>
          <Link className="card" href="/phan-hoi#de-on-luyen" onClick={(e) => { if (!studentId) { e.preventDefault(); alert("Em chọn tên của mình trước nhé!"); } else saveSession(studentId); }} style={{ textDecoration: "none", textAlign: "center", padding: "1rem 0.5rem" }}>
            <div style={{ fontSize: "2rem" }}>📚</div><strong>Đề ôn luyện</strong>
            <div className="muted" style={{ fontSize: "0.85rem" }}>Đề gợi ý theo phần em hay sai</div>
          </Link>
        </div>
        <h3 id="phong-thi-mo">📝 Làm bài thi — phòng thi của lớp {className}</h3>
        {rooms.length === 0 ? (
          <p className="alert alert-warn">
            Lớp {className} hiện chưa có phòng thi nào đang mở. Em chờ giáo
            viên giao đề, hoặc kiểm tra lại khung giờ mở nhé.
          </p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Phòng thi</th>
                <th>Thời gian</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.code}>
                  <td>
                    <strong>{r.name}</strong>
                    <br />
                    <span className="muted" style={{ fontSize: "0.85rem" }}>
                      {r.examTitle}
                      {r.subject ? ` — ${r.subject}` : ""}
                      {r.grade ? ` lớp ${r.grade}` : ""} · thời hạn{" "}
                      {r.durationMinutes} phút · tối đa{" "}
                      {maxAttemptsLabel(r.maxAttempts)}
                    </span>
                  </td>
                  <td>
                    {r.state === "not-open" ? (
                      <>Mở lúc: {fmtDateTimeVN(r.openAt)}</>
                    ) : (
                      <>
                        Đang mở
                        {r.closeAt ? (
                          <>
                            <br />
                            Đóng lúc: {fmtDateTimeVN(r.closeAt)}
                          </>
                        ) : null}
                      </>
                    )}
                  </td>
                  <td>
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        router.push(`/thi/${encodeURIComponent(r.code)}`)
                      }
                    >
                      Vào thi
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ marginTop: "0.75rem" }}>
          <button
            className="btn"
            onClick={() => {
              setRooms(null);
              setStudentId(0);
              setUnread(null);
              setPin("");
              setClassName("");
              setError("");
            }}
          >
            Nhập mã PIN lớp khác
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h2>🏫 Vào lớp của em</h2>
      <p className="muted">
        Em chỉ cần nhập <strong>mã PIN vào lớp</strong> giáo viên đã cho,
        chọn tên của mình là vào được lớp của em: làm bài thi, xem{" "}
        <strong>Cây Hạnh Phúc của em</strong>, <strong>nhận xét của thầy</strong>{" "}
        và <strong>đề ôn luyện</strong> — không cần vào thi mới xem được quá
        trình của mình.
      </p>
      {error && <p className="alert alert-error">{error}</p>}
      <label className="label" htmlFor="pinEntry">
        Mã PIN vào lớp
      </label>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <input
          id="pinEntry"
          className="input"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          onKeyDown={(e) => {
            if (e.key === "Enter") void enter();
          }}
          placeholder="Ví dụ: 1234"
          inputMode="numeric"
          autoComplete="off"
          style={{
            maxWidth: "220px",
            letterSpacing: "0.3em",
            fontSize: "1.2rem",
          }}
        />
        <button
          className="btn btn-primary"
          onClick={() => void enter()}
          disabled={loading || pin.length < 4}
        >
          {loading ? "Đang kiểm tra…" : "Vào lớp của em"}
        </button>
      </div>
      <p style={{ marginTop: "1rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <InstallGuide />
      </p>
      <p className="muted" style={{ fontSize: "0.9rem" }}>
        Không cần cài app: mở trình duyệt điện thoại vào trang này là dùng
        được. Bấm “Thêm vào màn hình chính” để có biểu tượng mở một chạm như app.
      </p>
    </div>
  );
}
