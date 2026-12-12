// POST /api/thi-thu/[code]/submit { attemptId, answers }
// Chấm chính thức ở server trên đề gốc. Tự luận để chờ giáo viên chấm.
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { exams, mockAttempts, mockExams } from "@/lib/db/schema";
import { scoreSubmission } from "@/lib/scoring";
import { buildLeaderboard, buildReview, studentKey } from "@/lib/mock";
import { attemptDeadline } from "@/lib/exam-window";
import type { StudentAnswers } from "@/lib/exam-types";

export const dynamic = "force-dynamic";

/** Cho phép nộp trễ tối đa 2 phút sau khi hết giờ để chống kẹt mạng. */
const LATE_GRACE_MS = 2 * 60 * 1000;

function err(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isDbConfigured()) return err("Hệ thống chưa cấu hình cơ sở dữ liệu.", 503);
  const { code } = await params;
  const body = await req.json().catch(() => ({}));
  const attemptId = Number(body?.attemptId);
  if (!Number.isInteger(attemptId)) return err("Lượt làm bài không hợp lệ.", 400);
  const answers: StudentAnswers =
    body?.answers && typeof body.answers === "object" ? body.answers : {};

  const db = getDb();
  const mockRows = await db
    .select()
    .from(mockExams)
    .where(eq(mockExams.code, code.toUpperCase()))
    .limit(1);
  const mock = mockRows[0];
  if (!mock) return err("Không tìm thấy đề thi thử.", 404);
  const attemptRows = await db
    .select()
    .from(mockAttempts)
    .where(eq(mockAttempts.id, attemptId))
    .limit(1);
  const attempt = attemptRows[0];
  if (!attempt || attempt.mockExamId !== mock.id)
    return err("Lượt làm bài không hợp lệ.", 404);
  if (attempt.submittedAt) return err("Bài này đã nộp rồi.", 409);

  const now = new Date();
  // Hạn nộp = min(bắt đầu + thời hạn, giờ đóng khung) + 2 phút ân hạn mạng.
  const deadline = attemptDeadline(
    attempt.startedAt,
    mock.durationMinutes,
    mock.closeAt
  );
  if (now.getTime() > deadline.getTime() + LATE_GRACE_MS)
    return err("Đã quá thời gian làm bài.", 403);

  const examRows = await db
    .select()
    .from(exams)
    .where(eq(exams.id, mock.examId))
    .limit(1);
  const exam = examRows[0];
  if (!exam) return err("Không tìm thấy đề thi.", 404);

  const totalPoints = Number(exam.totalPoints) || 10;
  const result = scoreSubmission(exam.parts, answers, {}, totalPoints);
  // Thời gian làm tính tới hạn nộp (nộp trong ân hạn mạng không bị tính lố).
  const durationSeconds = Math.max(
    0,
    Math.round(
      (Math.min(now.getTime(), deadline.getTime()) -
        attempt.startedAt.getTime()) /
        1000
    )
  );
  await db
    .update(mockAttempts)
    .set({
      answers,
      submittedAt: now,
      autoScore: String(result.autoScaled),
      totalScore: result.scaledTotal !== null ? String(result.scaledTotal) : null,
      essayPending: !result.fullyGraded,
      durationSeconds,
    })
    .where(eq(mockAttempts.id, attempt.id));

  const all = await db
    .select()
    .from(mockAttempts)
    .where(eq(mockAttempts.mockExamId, mock.id));
  // Lượt thứ mấy của học sinh này (theo thứ tự bắt đầu các lượt đã nộp).
  const key = studentKey(attempt.studentName, attempt.className);
  const mineSubmitted = all
    .filter((a) => a.submittedAt && studentKey(a.studentName, a.className) === key)
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const attemptNumber =
    mineSubmitted.findIndex((a) => a.id === attempt.id) + 1 ||
    mineSubmitted.length + 1;

  let leaderboard = null;
  if (mock.showLeaderboard) {
    leaderboard = buildLeaderboard(
      all
        .filter((a) => a.submittedAt)
        .map((a) => ({
          key: studentKey(a.studentName, a.className),
          studentName: a.studentName,
          className: a.className,
          score: Number(a.totalScore ?? a.autoScore ?? 0),
          durationSeconds: a.durationSeconds,
          submittedAt: (a.submittedAt as Date).toISOString(),
        }))
    );
  }

  return NextResponse.json({
    autoScore: result.autoScaled,
    totalScore: result.scaledTotal,
    essayPending: !result.fullyGraded,
    durationSeconds,
    attemptNumber,
    attemptsUsed: mineSubmitted.length,
    maxAttempts: mock.maxAttempts,
    submittedAt: now.toISOString(),
    review: mock.showAnswers ? buildReview(exam.parts, answers) : null,
    parts: mock.showAnswers ? exam.parts : null,
    leaderboard,
  });
}
