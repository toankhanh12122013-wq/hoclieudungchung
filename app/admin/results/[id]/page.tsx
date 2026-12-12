import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms, submissions } from "@/lib/db/schema";
import { scoreSubmission } from "@/lib/scoring";
import { MathText } from "@/components/Katex";
import FeedbackComposer from "@/components/FeedbackComposer";
import { PART_TITLES, tfScoringLabel, type EssayScores } from "@/lib/exam-types";
import { fmtDateTimeVN, fmtDurationSeconds } from "@/lib/exam-window";

export const dynamic = "force-dynamic";

const LETTERS = ["A", "B", "C", "D"];

function fmtDate(d: Date | string): string {
  return fmtDateTimeVN(d);
}

/** URL gốc của chính app này, để server action gọi lại API nội bộ. */
async function internalBaseUrl(): Promise<string> {
  const h = await headers();
  const host =
    h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

/** Tải bài nộp + đề, chỉ khi đề thuộc về teacher đang đăng nhập. */
async function loadOwned(submissionId: number, teacherId: number) {
  const db = getDb();
  const subRows = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  const sub = subRows[0];
  if (!sub) return null;
  const roomRows = await db
    .select()
    .from(rooms)
    .where(eq(rooms.id, sub.roomId))
    .limit(1);
  const room = roomRows[0];
  if (!room) return null;
  const examRows = await db
    .select()
    .from(exams)
    .where(eq(exams.id, room.examId))
    .limit(1);
  const exam = examRows[0];
  if (!exam || exam.teacherId !== teacherId) return null;
  const classRows = await db
    .select()
    .from(classes)
    .where(eq(classes.id, sub.classId))
    .limit(1);
  return { db, sub, room, exam, className: classRows[0]?.name ?? "" };
}

/** Lưu điểm tự luận nhập tay, tính lại tổng điểm rồi lưu. */
async function saveEssayScores(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) redirect("/login");
  const submissionId = Number(formData.get("submissionId"));
  if (!Number.isInteger(submissionId)) redirect("/admin/results");

  const loaded = await loadOwned(submissionId, session.id);
  if (!loaded) redirect("/admin/results");
  if (!loaded.sub.submittedAt) redirect(`/admin/results/${submissionId}`);
  const { db, sub, exam } = loaded;

  const maxById = new Map(exam.parts.essay.map((q) => [q.id, q.points || 0]));
  const clean: EssayScores = {};
  for (const q of exam.parts.essay) {
    const raw = formData.get(`score-${q.id}`);
    if (raw === null || raw === "") continue; // Bỏ trống = chưa chấm câu này.
    const v = Number(raw);
    const max = maxById.get(q.id) ?? 0;
    if (Number.isNaN(v) || v < 0 || v > max) {
      redirect(
        `/admin/results/${submissionId}?saveError=${encodeURIComponent(
          `Điểm câu tự luận phải từ 0 đến ${max}.`
        )}`
      );
    }
    clean[q.id] = Math.round(v * 100) / 100;
  }

  const totalPoints = Number(exam.totalPoints) || 10;
  const score = scoreSubmission(exam.parts, sub.answers, clean, totalPoints);
  await db
    .update(submissions)
    .set({
      essayScores: clean,
      totalScore: score.scaledTotal !== null ? String(score.scaledTotal) : null,
    })
    .where(eq(submissions.id, submissionId));

  redirect(`/admin/results/${submissionId}?saved=1`);
}

/**
 * Chấm một câu tự luận bằng AI qua API /api/ai/grade (nhóm khác làm).
 * Điểm AI trả về được lưu luôn vào điểm câu đó; giáo viên vẫn có thể sửa
 * tay sau đó rồi bấm "Lưu điểm".
 */
async function gradeWithAI(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) redirect("/login");
  const submissionId = Number(formData.get("submissionId"));
  const questionId = String(formData.get("questionId") ?? "");
  if (!Number.isInteger(submissionId) || !questionId) {
    redirect("/admin/results");
  }

  const loaded = await loadOwned(submissionId, session.id);
  if (!loaded) redirect("/admin/results");
  if (!loaded.sub.submittedAt) redirect(`/admin/results/${submissionId}`);
  const { db, sub, exam } = loaded;
  const question = exam.parts.essay.find((q) => q.id === questionId);
  if (!question) redirect(`/admin/results/${submissionId}`);

  const base = await internalBaseUrl();
  const cookie = (await headers()).get("cookie") ?? "";
  let res: Response;
  try {
    res = await fetch(`${base}/api/ai/grade`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie,
      },
      body: JSON.stringify({ submissionId, questionId }),
      cache: "no-store",
    });
  } catch {
    redirect(
      `/admin/results/${submissionId}?aiError=${encodeURIComponent(
        "Không gọi được dịch vụ chấm AI. Hãy kiểm tra mạng rồi thử lại."
      )}`
    );
  }

  if (res.status === 503) {
    redirect(
      `/admin/results/${submissionId}?aiError=${encodeURIComponent(
        "Chưa cấu hình API key Gemini nên chưa chấm được bằng AI. Hãy nhập điểm tay cho câu này."
      )}`
    );
  }
  if (!res.ok) {
    const msg =
      res.status === 401
        ? "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi thử chấm AI."
        : "Chấm bằng AI thất bại. Hãy nhập điểm tay cho câu này.";
    redirect(
      `/admin/results/${submissionId}?aiError=${encodeURIComponent(msg)}`
    );
  }

  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const nested =
    (json.data as Record<string, unknown> | undefined) ??
    (json.result as Record<string, unknown> | undefined) ??
    {};
  const rawScore =
    json.score ?? json.suggestedScore ?? json.points ?? json.earned ??
    nested.score ?? nested.suggestedScore ?? nested.points ?? nested.earned;
  const aiScore = typeof rawScore === "number" ? rawScore : Number(rawScore);
  if (Number.isNaN(aiScore)) {
    redirect(
      `/admin/results/${submissionId}?aiError=${encodeURIComponent(
        "AI không trả về điểm số cho câu này. Hãy nhập điểm tay."
      )}`
    );
  }
  const max = question.points || 0;
  if (aiScore < 0 || aiScore > max) {
    redirect(
      `/admin/results/${submissionId}?aiError=${encodeURIComponent(
        `AI trả về điểm ${aiScore} vượt khoảng 0–${max}. Hãy nhập điểm tay.`
      )}`
    );
  }

  const merged: EssayScores = {
    ...sub.essayScores,
    [questionId]: Math.round(aiScore * 100) / 100,
  };
  const totalPoints = Number(exam.totalPoints) || 10;
  const score = scoreSubmission(exam.parts, sub.answers, merged, totalPoints);
  await db
    .update(submissions)
    .set({
      essayScores: merged,
      totalScore: score.scaledTotal !== null ? String(score.scaledTotal) : null,
    })
    .where(eq(submissions.id, submissionId));

  redirect(
    `/admin/results/${submissionId}?aiOk=1&aiScore=${encodeURIComponent(
      String(merged[questionId])
    )}`
  );
}

/** Chi tiết một bài nộp: /admin/results/[id] */
export default async function ResultDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    saved?: string;
    saveError?: string;
    aiOk?: string;
    aiScore?: string;
    aiError?: string;
  }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const { id } = await params;
  const query = await searchParams;
  const submissionId = Number(id);

  if (!isDbConfigured()) {
    return (
      <div className="card">
        <h1>Chi tiết bài nộp</h1>
        <p className="alert alert-error">
          Chưa cấu hình cơ sở dữ liệu (DATABASE_URL).
        </p>
      </div>
    );
  }
  if (!Number.isInteger(submissionId)) {
    return (
      <div className="card">
        <h1>Chi tiết bài nộp</h1>
        <p className="alert alert-error">Không tìm thấy bài nộp.</p>
      </div>
    );
  }

  const loaded = await loadOwned(submissionId, session.id);
  if (!loaded) {
    return (
      <div className="card">
        <h1>Chi tiết bài nộp</h1>
        <p className="alert alert-error">Không tìm thấy bài nộp.</p>
      </div>
    );
  }
  const { sub, room, exam, className } = loaded;
  if (!sub.submittedAt) {
    return (
      <div className="card">
        <h1>Chi tiết bài nộp</h1>
        <p className="alert alert-warn">
          Học sinh <strong>{sub.studentName}</strong> đang làm lượt{" "}
          {sub.attemptNo}, chưa nộp bài nên chưa có kết quả để chấm.
        </p>
      </div>
    );
  }
  const totalPoints = Number(exam.totalPoints) || 10;
  const score = scoreSubmission(exam.parts, sub.answers, sub.essayScores, totalPoints);
  const parts = exam.parts;
  let running = 0;

  return (
    <div>
      <h1>Chi tiết bài nộp</h1>

      {query.saved === "1" && (
        <p className="alert alert-ok">Đã lưu điểm tự luận.</p>
      )}
      {query.saveError && (
        <p className="alert alert-error">{query.saveError}</p>
      )}
      {query.aiOk === "1" && (
        <p className="alert alert-ok">
          AI đã chấm: {query.aiScore} điểm (đã lưu, có thể sửa tay bên dưới).
        </p>
      )}
      {query.aiError && <p className="alert alert-error">{query.aiError}</p>}

      <div className="card">
        <h2>💬 Nhận xét gửi học sinh này</h2>
        <p className="muted">Nhận xét gắn với bài nộp này; chương câu sai tự điền, thầy đính kèm thêm đề luyện nếu muốn. Học sinh thấy trong hộp thư phản hồi.</p>
        <FeedbackComposer presetClassName={className} presetStudentName={sub.studentName.replace(/ \(STT \d+\)$/, "")} submissionId={sub.id} />
      </div>
      <div className="card">
        <p>
          Học sinh: <strong>{sub.studentName}</strong> — Lớp{" "}
          <strong>{className}</strong>
        </p>
        <p>
          Phòng: <strong>{room.name}</strong> · Đề:{" "}
          <strong>{exam.title}</strong> ({exam.subject} lớp {exam.grade})
        </p>
        <p>
          Lượt làm thứ <strong>{sub.attemptNo}</strong>
          {sub.startedAt ? (
            <>
              {" "}· Bắt đầu: <strong>{fmtDate(sub.startedAt)}</strong>
            </>
          ) : null}{" "}
          · Thời gian làm:{" "}
          <strong>{fmtDurationSeconds(sub.durationSeconds)}</strong> · Thời
          gian nộp: <strong>{fmtDate(sub.submittedAt)}</strong>
        </p>
        <div className="stat-grid">
          <div className="stat-card">
            <div className="num">
              {score.autoScaled} / {totalPoints}
            </div>
            <div className="lbl">Điểm trắc nghiệm (Phần I–III)</div>
          </div>
          <div className="stat-card">
            <div className="num">
              {score.essayEarned !== null ? score.essayEarned : "—"}
              {score.essayTotal > 0 ? ` / ${score.essayTotal}` : ""}
            </div>
            <div className="lbl">Điểm tự luận (điểm thô)</div>
          </div>
          <div className="stat-card">
            <div className="num">
              {score.scaledTotal !== null
                ? `${score.scaledTotal} / ${totalPoints}`
                : "—"}
            </div>
            <div className="lbl">Tổng điểm</div>
          </div>
          <div className="stat-card">
            <div className="num">
              {score.fullyGraded ? "Đã chấm xong" : "Chờ chấm"}
            </div>
            <div className="lbl">Trạng thái chấm</div>
          </div>
        </div>
        <a
          className="btn"
          href={`/api/results/export?examId=${exam.id}`}
        >
          Xuất Excel
        </a>{" "}
        <a className="btn" href={`/admin/results?examId=${exam.id}`}>
          Về danh sách kết quả
        </a>
      </div>

      {/* Phần I — Trắc nghiệm */}
      {parts.mcq.length > 0 && (
        <div className="card">
          <h2>{PART_TITLES[0]}</h2>
          {parts.mcq.map((q) => {
            const num = ++running;
            const chosen = sub.answers.mcq?.[q.id];
            return (
              <div key={q.id} className="q-block">
                <div className="q-head">
                  <strong>Câu {num}.</strong>
                  <span className="badge badge-blue">{q.points} điểm</span>
                </div>
                <p>
                  <MathText text={q.question} />
                </p>
                {q.options.map((opt, i) => {
                  const isChosen = chosen === i;
                  const isCorrect = q.answer === i;
                  return (
                    <p key={i} style={{ margin: "0.3rem 0" }}>
                      <strong>{LETTERS[i]}.</strong>{" "}
                      <MathText text={opt} />{" "}
                      {isCorrect && (
                        <span className="badge badge-green">Đáp án đúng</span>
                      )}{" "}
                      {isChosen && (
                        <span
                          className={`badge ${
                            isCorrect ? "badge-green" : "badge-red"
                          }`}
                        >
                          Em chọn{isCorrect ? " — đúng" : " — sai"}
                        </span>
                      )}
                    </p>
                  );
                })}
                {chosen === undefined && (
                  <p className="muted">Học sinh không chọn đáp án.</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Phần II — Đúng/Sai */}
      {parts.tf.length > 0 && (
        <div className="card">
          <h2>{PART_TITLES[1]}</h2>
          {parts.tf.map((q) => {
            const num = ++running;
            const given = sub.answers.tf?.[q.id] ?? [];
            return (
              <div key={q.id} className="q-block">
                <div className="q-head">
                  <strong>Câu {num}.</strong>
                  <span className="badge badge-blue">
                    {tfScoringLabel(parts.tfScoring)}
                  </span>
                </div>
                <p>
                  <MathText text={q.question} />
                </p>
                {q.statements.map((s, i) => {
                  const g = given[i];
                  const ok = g !== null && g !== undefined && g === s.answer;
                  return (
                    <p key={i} style={{ margin: "0.3rem 0" }}>
                      <strong>{String.fromCharCode(97 + i)}) </strong>
                      <MathText text={s.text} /> — Đáp án đúng:{" "}
                      <strong>{s.answer ? "Đúng" : "Sai"}</strong> · Em chọn:{" "}
                      <strong>
                        {g === null || g === undefined
                          ? "không chọn"
                          : g
                            ? "Đúng"
                            : "Sai"}
                      </strong>{" "}
                      <span
                        className={`badge ${
                          ok ? "badge-green" : "badge-red"
                        }`}
                      >
                        {ok ? "Đúng" : "Sai"}
                      </span>
                    </p>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* Phần III — Trả lời ngắn */}
      {parts.short.length > 0 && (
        <div className="card">
          <h2>{PART_TITLES[2]}</h2>
          {parts.short.map((q) => {
            const num = ++running;
            const given = sub.answers.short?.[q.id];
            const ok =
              typeof given === "string" &&
              given.trim() !== "" &&
              // So khớp như lúc chấm: chuẩn hoá dấu phẩy thập phân.
              given.trim().toLowerCase().replace(/,/g, ".").replace(/\s+/g, "") ===
                q.answer.trim().toLowerCase().replace(/,/g, ".").replace(/\s+/g, "");
            return (
              <div key={q.id} className="q-block">
                <div className="q-head">
                  <strong>Câu {num}.</strong>
                  <span className="badge badge-blue">{q.points} điểm</span>
                </div>
                <p>
                  <MathText text={q.question} />
                </p>
                <p>
                  Đáp án đúng: <strong>{q.answer}</strong> · Em trả lời:{" "}
                  <strong>{given ?? "—"}</strong>{" "}
                  <span
                    className={`badge ${ok ? "badge-green" : "badge-red"}`}
                  >
                    {ok ? "Đúng" : "Sai"}
                  </span>
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Phần IV — Tự luận: chấm AI + chấm tay */}
      {parts.essay.length > 0 && (
        <div className="card">
          <h2>{PART_TITLES[3]}</h2>
          <form action={saveEssayScores}>
            <input type="hidden" name="submissionId" value={sub.id} />
            {parts.essay.map((q) => {
              const num = ++running;
              const text = sub.answers.essay?.[q.id] ?? "";
              const currentScore = sub.essayScores[q.id];
              return (
                <div key={q.id} className="q-block">
                  <div className="q-head">
                    <strong>Câu {num}.</strong>
                    <span className="badge badge-blue">
                      Tối đa {q.points} điểm
                    </span>
                  </div>
                  <p>
                    <MathText text={q.question} />
                  </p>
                  {q.rubric && (
                    <p className="muted">
                      Hướng dẫn chấm: <MathText text={q.rubric} />
                    </p>
                  )}
                  <p>
                    <strong>Bài làm của học sinh:</strong>
                  </p>
                  <p
                    style={{
                      whiteSpace: "pre-wrap",
                      background: "#f9fafb",
                      border: "1px solid #e5e7eb",
                      borderRadius: "0.5rem",
                      padding: "0.75rem",
                    }}
                  >
                    {text.trim() !== "" ? text : "(Học sinh chưa làm câu này)"}
                  </p>
                  <label className="label" htmlFor={`score-${q.id}`}>
                    Điểm chấm tay (0–{q.points})
                  </label>
                  <input
                    id={`score-${q.id}`}
                    name={`score-${q.id}`}
                    className="input"
                    type="number"
                    min={0}
                    max={q.points}
                    step={0.25}
                    defaultValue={
                      typeof currentScore === "number" ? currentScore : ""
                    }
                    placeholder={`0–${q.points}`}
                  />
                </div>
              );
            })}
            <button className="btn btn-primary" type="submit">
              Lưu điểm
            </button>
          </form>

          <h3>Chấm bằng AI</h3>
          <p className="muted">
            Bấm “Chấm bằng AI” cho từng câu — điểm AI sẽ được lưu ngay, giáo
            viên vẫn có thể sửa tay ở ô trên rồi bấm “Lưu điểm”.
          </p>
          {parts.essay.map((q) => (
            <form
              key={q.id}
              action={gradeWithAI}
              style={{ display: "inline-block", margin: "0 0.5rem 0.5rem 0" }}
            >
              <input type="hidden" name="submissionId" value={sub.id} />
              <input type="hidden" name="questionId" value={q.id} />
              <button className="btn" type="submit">
                Chấm bằng AI — câu tự luận {parts.essay.indexOf(q) + 1}
              </button>
            </form>
          ))}
        </div>
      )}
    </div>
  );
}
