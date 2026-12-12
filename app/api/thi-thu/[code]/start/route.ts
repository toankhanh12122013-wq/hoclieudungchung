// POST /api/thi-thu/[code]/start { studentName, className }
// Học sinh bấm "Bắt đầu" mới gọi route này: server ghi giờ bắt đầu lượt,
// phát đề ĐÃ GỠ ĐÁP ÁN. Hạn nộp = min(bắt đầu + thời hạn, giờ đóng khung).
// Đang làm dở (chưa nộp) thì vào lại đúng lượt cũ, giờ bắt đầu giữ nguyên
// (tải lại trang không được thêm giờ).
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { exams, mockAttempts, mockExams } from "@/lib/db/schema";
import { stripAnswers, studentKey } from "@/lib/mock";
import {
  attemptDeadline,
  canStartAttempt,
  isShortWindow,
  remainingSeconds,
  windowRemainingSeconds,
  windowState,
} from "@/lib/exam-window";
import { scoreSubmission } from "@/lib/scoring";

export const dynamic = "force-dynamic";

/** Cho phép nộp trễ tối đa 2 phút sau hạn nộp để chống kẹt mạng. */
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
  const studentName =
    typeof body?.studentName === "string" ? body.studentName.trim() : "";
  const className =
    typeof body?.className === "string" ? body.className.trim() : "";
  if (!studentName) return err("Vui lòng nhập họ tên.", 400);
  if (!className) return err("Vui lòng nhập lớp.", 400);

  const db = getDb();
  let mock;
  try {
    const rows = await db
      .select()
      .from(mockExams)
      .where(eq(mockExams.code, code.toUpperCase()))
      .limit(1);
    mock = rows[0];
  } catch {
    return err(
      "Chưa dùng được thi thử. Giáo viên cần chạy file chay-trong-neon.sql trong Neon trước.",
      503
    );
  }
  if (!mock || !mock.isPublished)
    return err("Không tìm thấy đề thi thử hoặc đề chưa được mở.", 404);

  const examRows = await db
    .select()
    .from(exams)
    .where(eq(exams.id, mock.examId))
    .limit(1);
  const exam = examRows[0];
  if (!exam) return err("Không tìm thấy đề thi.", 404);

  const now = new Date();
  const state = windowState(mock.openAt, mock.closeAt, now);

  const key = studentKey(studentName, className);
  const all = await db
    .select()
    .from(mockAttempts)
    .where(eq(mockAttempts.mockExamId, mock.id));
  const mine = all
    .filter((a) => studentKey(a.studentName, a.className) === key)
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  let submittedCount = mine.filter((a) => a.submittedAt).length;
  let inProgress = mine.find((a) => !a.submittedAt);

  // Lượt làm dở đã quá hạn nộp + 2 phút ân hạn (học sinh bỏ dở / mất mạng
  // lâu): hệ thống tự chốt lượt đó với đáp án đã lưu trên server (thường là
  // trống) để học sinh không bị kẹt mãi ở một lượt không nộp được nữa.
  if (inProgress) {
    const dl = attemptDeadline(
      inProgress.startedAt,
      mock.durationMinutes,
      mock.closeAt
    );
    if (now.getTime() > dl.getTime() + LATE_GRACE_MS) {
      const result = scoreSubmission(
        exam.parts,
        inProgress.answers ?? {},
        {},
        Number(exam.totalPoints) || 10
      );
      await db
        .update(mockAttempts)
        .set({
          submittedAt: dl,
          autoScore: String(result.autoScaled),
          totalScore:
            result.scaledTotal !== null ? String(result.scaledTotal) : null,
          essayPending: !result.fullyGraded,
          durationSeconds: Math.max(
            0,
            Math.round((dl.getTime() - inProgress.startedAt.getTime()) / 1000)
          ),
        })
        .where(eq(mockAttempts.id, inProgress.id));
      submittedCount += 1;
      inProgress = undefined;
    }
  }

  // Chưa đến giờ mở: không bắt đầu được (kể cả lượt làm dở — lượt làm dở chỉ
  // tồn tại khi đã từng mở, trừ khi giáo viên sửa giờ mở lùi lại).
  if (state === "not-open") return err("Đề thi thử chưa đến giờ mở.", 403);
  // Đã đóng: không bắt đầu lượt MỚI; lượt đang làm dở vẫn vào lại được để
  // nộp ngay trong thời gian ân hạn (đồng hồ về 0, tự nộp).
  if (state === "closed" && !inProgress)
    return err("Đề thi thử đã đóng.", 403);

  let attempt = inProgress;
  const resumed = Boolean(inProgress);
  if (!attempt) {
    if (!canStartAttempt(submittedCount, mock.maxAttempts)) {
      return err(`Bạn đã làm đủ ${mock.maxAttempts} lượt cho đề này.`, 403);
    }
    const inserted = await db
      .insert(mockAttempts)
      .values({
        mockExamId: mock.id,
        studentName,
        className,
        startedAt: now,
      })
      .returning();
    attempt = inserted[0];
  }

  const deadline = attemptDeadline(
    attempt.startedAt,
    mock.durationMinutes,
    mock.closeAt
  );
  const attemptNumber = submittedCount + 1;
  return NextResponse.json({
    attemptId: attempt.id,
    resumed,
    attemptNumber,
    attemptsUsed: submittedCount,
    maxAttempts: mock.maxAttempts,
    remainingSeconds: remainingSeconds(deadline, now),
    deadline: deadline.toISOString(),
    serverNow: now.toISOString(),
    openAt: mock.openAt,
    closeAt: mock.closeAt,
    windowRemainingSeconds: windowRemainingSeconds(mock.closeAt, now),
    warningShortWindow:
      !resumed && isShortWindow(mock.closeAt, mock.durationMinutes, now),
    mock: {
      title: mock.title,
      code: mock.code,
      durationMinutes: mock.durationMinutes,
      maxAttempts: mock.maxAttempts,
      openAt: mock.openAt,
      closeAt: mock.closeAt,
      showAnswers: mock.showAnswers,
      showLeaderboard: mock.showLeaderboard,
    },
    exam: {
      title: exam.title,
      subject: exam.subject,
      grade: exam.grade,
      totalPoints: Number(exam.totalPoints),
      parts: stripAnswers(exam.parts),
    },
  });
}
