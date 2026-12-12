"use client";

// Học sinh làm đề thi thử: nhập tên + lớp → xem thông tin lượt làm (thời
// hạn, khung giờ mở/đóng, số lượt) → bấm Bắt đầu mới tính giờ (giờ bắt đầu
// do server ghi) → nộp → xem điểm, đáp án từng câu và bảng xếp hạng.
import { useEffect, useMemo, useRef, useState } from "react";
import { MathText } from "@/components/Katex";
import {
  PART_TITLES,
  tfScoringLabel,
  type ExamParts,
  type StudentAnswers,
} from "@/lib/exam-types";
import type { LeaderboardRow, ReviewItem } from "@/lib/mock";
import {
  fmtDateTimeVN,
  fmtDurationSeconds,
  type AttemptInfo,
} from "@/lib/exam-window";
import ExamAttemptConfirm from "@/components/ExamAttemptConfirm";
import TabMonitor from "@/components/TabMonitor";

interface StartPayload {
  attemptId: number;
  resumed: boolean;
  attemptNumber: number;
  attemptsUsed: number;
  maxAttempts: number;
  remainingSeconds: number;
  deadline: string;
  serverNow: string;
  closeAt: string | null;
  warningShortWindow: boolean;
  mock: {
    title: string;
    code: string;
    durationMinutes: number;
    maxAttempts: number;
    openAt: string | null;
    closeAt: string | null;
    showAnswers: boolean;
    showLeaderboard: boolean;
  };
  exam: {
    title: string;
    subject: string;
    grade: string;
    totalPoints: number;
    parts: ExamParts;
  };
}

interface SubmitResult {
  autoScore: number;
  totalScore: number | null;
  essayPending: boolean;
  durationSeconds: number;
  attemptNumber: number;
  attemptsUsed: number;
  maxAttempts: number;
  review: ReviewItem[] | null;
  parts: ExamParts | null;
  leaderboard: LeaderboardRow[] | null;
}

const LETTERS = ["A", "B", "C", "D"];

function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function answersKey(code: string, attemptId: number): string {
  return `mock-answers-${code}-${attemptId}`;
}

export default function MockExamStudent({ code }: { code: string }) {
  const [step, setStep] = useState<"info" | "confirm" | "exam" | "done">("info");
  const [info, setInfo] = useState<AttemptInfo | null>(null);
  const [studentName, setStudentName] = useState("");
  const [className, setClassName] = useState("");
  const [data, setData] = useState<StartPayload | null>(null);
  const [answers, setAnswers] = useState<StudentAnswers>({});
  const [remaining, setRemaining] = useState(0);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const deadlineRef = useRef(0);
  const submittedRef = useRef(false);
  const autoSubmitFailedRef = useRef(false);
  const submitRef = useRef<() => void>(() => {});

  const parts = data?.exam.parts ?? null;
  const totalQuestions = useMemo(
    () =>
      parts
        ? parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length
        : 0,
    [parts]
  );

  // Nhớ họ tên/lớp trong phiên để tải lại trang khỏi nhập lại.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(`mock-student-${code}`);
      if (raw) {
        const saved = JSON.parse(raw) as { studentName?: string; className?: string };
        if (saved.studentName) setStudentName(saved.studentName);
        if (saved.className) setClassName(saved.className);
      }
    } catch {
      // Bỏ qua.
    }
  }, [code]);

  // Tự lưu đáp án vào máy để tải lại trang vẫn còn bài đang làm dở.
  useEffect(() => {
    if (step !== "exam" || !data) return;
    try {
      localStorage.setItem(
        answersKey(code, data.attemptId),
        JSON.stringify(answers)
      );
    } catch {
      // Bộ nhớ trình duyệt đầy / bị chặn: bỏ qua.
    }
  }, [answers, step, data, code]);

  useEffect(() => {
    if (step !== "exam" || !data) return;
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((deadlineRef.current - Date.now()) / 1000)
      );
      setRemaining(left);
      if (left <= 0 && !autoSubmitFailedRef.current) submitRef.current();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [step, data]);

  /** Bước 1: xem thông tin lượt làm — chưa tính giờ. */
  async function fetchInfo() {
    if (!studentName.trim()) {
      setError("Vui lòng nhập họ tên.");
      return;
    }
    if (!className.trim()) {
      setError("Vui lòng nhập lớp.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      sessionStorage.setItem(
        `mock-student-${code}`,
        JSON.stringify({
          studentName: studentName.trim(),
          className: className.trim(),
        })
      );
    } catch {
      // Bỏ qua.
    }
    try {
      const res = await fetch(`/api/thi-thu/${encodeURIComponent(code)}/info`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName: studentName.trim(),
          className: className.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Không lấy được thông tin đề thi thử. Hãy thử lại.");
        return;
      }
      setInfo(json.info as AttemptInfo);
      setStep("confirm");
    } catch {
      setError("Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.");
    } finally {
      setLoading(false);
    }
  }

  /** Bước 2: bấm Bắt đầu — server ghi giờ bắt đầu, đồng hồ chạy từ đây. */
  async function start() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`/api/thi-thu/${encodeURIComponent(code)}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName: studentName.trim(),
          className: className.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Không lấy được đề thi thử. Hãy thử lại.");
        return;
      }
      const payload = json as StartPayload;
      setData(payload);
      // Khôi phục đáp án đã lưu dở của đúng lượt này (nếu tải lại trang).
      let restored: StudentAnswers = {};
      try {
        const raw = localStorage.getItem(answersKey(code, payload.attemptId));
        if (raw) restored = JSON.parse(raw) as StudentAnswers;
      } catch {
        restored = {};
      }
      setAnswers(restored);
      submittedRef.current = false;
      autoSubmitFailedRef.current = false;
      // Mốc hạn nộp theo đồng hồ server (chênh lệch giờ máy học sinh không
      // làm sai đồng hồ đếm ngược).
      deadlineRef.current =
        Date.now() +
        (new Date(payload.deadline).getTime() -
          new Date(payload.serverNow).getTime());
      setRemaining(payload.remainingSeconds);
      setStep("exam");
    } catch {
      setError("Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.");
    } finally {
      setLoading(false);
    }
  }

  async function doSubmit(auto: boolean) {
    if (submittedRef.current || !data) return;
    if (!auto && !window.confirm("Nộp bài ngay?")) return;
    submittedRef.current = true;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/thi-thu/${encodeURIComponent(code)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId: data.attemptId, answers }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        submittedRef.current = false;
        if (auto) autoSubmitFailedRef.current = true;
        setError(json.error ?? "Nộp bài thất bại. Hãy thử lại.");
        return;
      }
      try {
        localStorage.removeItem(answersKey(code, data.attemptId));
      } catch {
        // Bỏ qua.
      }
      setResult(json as SubmitResult);
      setStep("done");
    } catch {
      submittedRef.current = false;
      if (auto) autoSubmitFailedRef.current = true;
      setError("Không kết nối được máy chủ. Bài làm vẫn còn, hãy nộp lại.");
    } finally {
      setSubmitting(false);
    }
  }
  submitRef.current = () => void doSubmit(true);

  if (step === "info") {
    return (
      <div className="card">
        <h2>Đề thi thử</h2>
        <p className="muted">
          Nhập họ tên và lớp để xem thời hạn làm bài, khung giờ mở/đóng và số
          lượt làm. Đồng hồ chỉ chạy khi em bấm “Bắt đầu làm bài”; hết giờ hệ
          thống tự nộp bài.
        </p>
        {error && <p className="alert alert-error">{error}</p>}
        <label className="label" htmlFor="mockName">Họ tên</label>
        <input
          id="mockName"
          className="input"
          value={studentName}
          onChange={(e) => setStudentName(e.target.value)}
          placeholder="VD: Nguyễn Văn A"
          autoComplete="name"
        />
        <label className="label" htmlFor="mockClass">Lớp</label>
        <input
          id="mockClass"
          className="input"
          value={className}
          onChange={(e) => setClassName(e.target.value)}
          placeholder="VD: 12A1"
        />
        <div style={{ marginTop: "1rem" }}>
          <button
            className="btn btn-primary"
            onClick={() => void fetchInfo()}
            disabled={loading}
          >
            {loading ? "Đang kiểm tra…" : "Xem thông tin lượt làm"}
          </button>
        </div>
      </div>
    );
  }

  if (step === "confirm" && info) {
    return (
      <ExamAttemptConfirm
        info={info}
        studentName={studentName.trim()}
        className={className.trim()}
        starting={loading}
        error={error}
        onStart={() => void start()}
        onBack={() => {
          setError("");
          setStep("info");
        }}
      />
    );
  }

  if (step === "done" && result && data) {
    const reviewById = new Map((result.review ?? []).map((r) => [r.id, r]));
    let num = 0;
    const reviewBlock = (
      part: "mcq" | "tf" | "short" | "essay",
      id: string,
      question: string
    ) => {
      const r = reviewById.get(id);
      num += 1;
      if (!r) return null;
      return (
        <div key={id} className="q-block">
          <div className="q-head">
            <strong>Câu {num}.</strong>
            <span
              className={`badge ${
                r.correct === null
                  ? "badge-yellow"
                  : r.correct
                    ? "badge-green"
                    : "badge-red"
              }`}
            >
              {r.correct === null ? "Chờ chấm" : r.correct ? "Đúng" : "Sai"}
            </span>
          </div>
          <p>
            <MathText text={question} />
          </p>
          <p className="muted">{r.correctText}</p>
          {r.explanation && (
            <p>
              <strong>Lời giải:</strong> <MathText text={r.explanation} />
            </p>
          )}
        </div>
      );
    };
    return (
      <div>
        <div className="card">
          <h2>Kết quả thi thử</h2>
          <p>
            Học sinh: <strong>{studentName.trim()}</strong> — Lớp{" "}
            <strong>{className.trim()}</strong> · Đề:{" "}
            <strong>{data.mock.title}</strong>
            <br />
            Lượt làm thứ <strong>{result.attemptNumber}</strong>
            {result.maxAttempts > 0
              ? ` / tối đa ${result.maxAttempts} lượt`
              : " (không giới hạn lượt)"}{" "}
            · Thời gian làm:{" "}
            <strong>{fmtDurationSeconds(result.durationSeconds)}</strong>
          </p>
          <div className="stat-grid">
            <div className="stat-card">
              <div className="num">
                {result.autoScore} / {data.exam.totalPoints}
              </div>
              <div className="lbl">Điểm trắc nghiệm (Phần I–III)</div>
            </div>
            <div className="stat-card">
              <div className="num">
                {result.totalScore !== null
                  ? `${result.totalScore} / ${data.exam.totalPoints}`
                  : "—"}
              </div>
              <div className="lbl">Tổng điểm</div>
            </div>
            <div className="stat-card">
              <div className="num">{fmtClock(result.durationSeconds)}</div>
              <div className="lbl">Thời gian làm bài</div>
            </div>
          </div>
          {result.essayPending && (
            <p className="alert alert-warn">
              Phần tự luận đang chờ giáo viên chấm. Tổng điểm sẽ cập nhật sau.
            </p>
          )}
        </div>

        {result.leaderboard && (
          <div className="card">
            <h2>Bảng xếp hạng</h2>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Hạng</th>
                  <th>Họ tên</th>
                  <th>Lớp</th>
                  <th>Điểm</th>
                  <th>Thời gian</th>
                </tr>
              </thead>
              <tbody>
                {result.leaderboard.map((r, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{r.studentName}</td>
                    <td>{r.className}</td>
                    <td>
                      <strong>{r.score}</strong>
                    </td>
                    <td>
                      {r.durationSeconds !== null
                        ? fmtClock(r.durationSeconds)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {result.parts && result.review && (
          <div className="card">
            <h2>Đáp án từng câu</h2>
            {result.parts.mcq.map((q) => reviewBlock("mcq", q.id, q.question))}
            {result.parts.tf.map((q) => reviewBlock("tf", q.id, q.question))}
            {result.parts.short.map((q) =>
              reviewBlock("short", q.id, q.question)
            )}
            {result.parts.essay.map((q) =>
              reviewBlock("essay", q.id, q.question)
            )}
          </div>
        )}
      </div>
    );
  }

  if (!data || !parts) return null;
  let running = 0;
  return (
    <div>
      <div
        className="card"
        style={{ position: "sticky", top: "60px", zIndex: 10, background: "#fff" }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: "1rem",
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <div>
            <strong>{data.mock.title}</strong>
            <div className="muted">
              {studentName.trim()} — Lớp {className.trim()} · {totalQuestions} câu
              {" "}· Lượt {data.attemptNumber}
              {data.maxAttempts > 0 ? `/${data.maxAttempts}` : ""}
              {data.resumed ? " · Đang làm tiếp lượt cũ" : ""}
              {data.closeAt
                ? ` · Đóng lúc ${fmtDateTimeVN(data.closeAt)}`
                : ""}
            </div>
          </div>
          <div className={`timer ${remaining > 300 ? "ok" : ""}`}>
            ⏱ {fmtClock(remaining)}
          </div>
        </div>
      </div>
      {error && <p className="alert alert-error">{error}</p>}
      <TabMonitor kind="mock" id={data.attemptId} />
      {data.warningShortWindow && (
        <p className="alert alert-warn">
          Đề đóng lúc {fmtDateTimeVN(data.closeAt)} — bài sẽ tự nộp lúc đó,
          sớm hơn thời hạn {data.mock.durationMinutes} phút.
        </p>
      )}

      {parts.mcq.length > 0 && (
        <div className="card">
          <h2>{PART_TITLES[0]}</h2>
          {parts.mcq.map((q) => {
            const n = ++running;
            const chosen = answers.mcq?.[q.id];
            return (
              <div key={q.id} className="q-block">
                <div className="q-head">
                  <strong>Câu {n}.</strong>
                  <span className="badge badge-blue">{q.points} điểm</span>
                </div>
                <p>
                  <MathText text={q.question} />
                </p>
                {q.options.map((opt, i) => (
                  <label key={i} className="opt-row">
                    <input
                      type="radio"
                      name={`mcq-${q.id}`}
                      checked={chosen === i}
                      onChange={() =>
                        setAnswers((a) => ({
                          ...a,
                          mcq: { ...(a.mcq ?? {}), [q.id]: i },
                        }))
                      }
                    />
                    <strong>{LETTERS[i]}.</strong>
                    <span>
                      <MathText text={opt} />
                    </span>
                  </label>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {parts.tf.length > 0 && (
        <div className="card">
          <h2>{PART_TITLES[1]}</h2>
          {parts.tf.map((q) => {
            const n = ++running;
            const given = answers.tf?.[q.id] ?? [null, null, null, null];
            return (
              <div key={q.id} className="q-block">
                <div className="q-head">
                  <strong>Câu {n}.</strong>
                  <span className="badge badge-blue">
                    {tfScoringLabel(parts.tfScoring)}
                  </span>
                </div>
                <p>
                  <MathText text={q.question} />
                </p>
                {q.statements.map((s, i) => (
                  <div key={i} className="opt-row">
                    <span style={{ flex: 1 }}>
                      <strong>{String.fromCharCode(97 + i)}) </strong>
                      <MathText text={s.text} />
                    </span>
                    {(["Đúng", "Sai"] as const).map((label, v) => {
                      const val = v === 0;
                      return (
                        <button
                          key={label}
                          type="button"
                          className={`btn btn-sm ${given[i] === val ? "btn-primary" : ""}`}
                          onClick={() =>
                            setAnswers((a) => {
                              const prev = a.tf?.[q.id] ?? [null, null, null, null];
                              const next = [...prev];
                              next[i] = prev[i] === val ? null : val;
                              return { ...a, tf: { ...(a.tf ?? {}), [q.id]: next } };
                            })
                          }
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {parts.short.length > 0 && (
        <div className="card">
          <h2>{PART_TITLES[2]}</h2>
          {parts.short.map((q) => {
            const n = ++running;
            return (
              <div key={q.id} className="q-block">
                <div className="q-head">
                  <strong>Câu {n}.</strong>
                  <span className="badge badge-blue">{q.points} điểm</span>
                </div>
                <p>
                  <MathText text={q.question} />
                </p>
                <input
                  className="input"
                  value={answers.short?.[q.id] ?? ""}
                  onChange={(e) =>
                    setAnswers((a) => ({
                      ...a,
                      short: { ...(a.short ?? {}), [q.id]: e.target.value },
                    }))
                  }
                  placeholder="Nhập đáp số"
                />
              </div>
            );
          })}
        </div>
      )}

      {parts.essay.length > 0 && (
        <div className="card">
          <h2>{PART_TITLES[3]}</h2>
          {parts.essay.map((q) => {
            const n = ++running;
            return (
              <div key={q.id} className="q-block">
                <div className="q-head">
                  <strong>Câu {n}.</strong>
                  <span className="badge badge-blue">{q.points} điểm</span>
                </div>
                <p>
                  <MathText text={q.question} />
                </p>
                <textarea
                  className="textarea"
                  value={answers.essay?.[q.id] ?? ""}
                  onChange={(e) =>
                    setAnswers((a) => ({
                      ...a,
                      essay: { ...(a.essay ?? {}), [q.id]: e.target.value },
                    }))
                  }
                  placeholder="Nhập bài làm tự luận tại đây"
                />
              </div>
            );
          })}
        </div>
      )}

      <div className="card" style={{ textAlign: "center" }}>
        <button
          className="btn btn-success"
          onClick={() => void doSubmit(false)}
          disabled={submitting}
        >
          {submitting ? "Đang nộp bài…" : "Nộp bài"}
        </button>
      </div>
    </div>
  );
}
