import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms, submissions } from "@/lib/db/schema";
import { checkClassPin, pickRosterStudent } from "@/lib/room-access";
import { hashString, unshuffleStudentAnswers } from "@/lib/shuffle";
import { scoreSubmission } from "@/lib/scoring";
import { wrongReview } from "@/lib/feedback";
import { studentKey } from "@/lib/mock";
import { attemptDeadline, canStartAttempt } from "@/lib/exam-window";
import type { StudentAnswers } from "@/lib/exam-types";

export const dynamic = "force-dynamic";

/** Cho phép nộp trễ tối đa 2 phút sau hạn nộp để chống kẹt mạng. */
const LATE_GRACE_MS = 2 * 60 * 1000;

function dbError() {
  return NextResponse.json(
    { error: "DATABASE_URL chưa được cấu hình. Hãy tạo database Neon và khai báo biến môi trường DATABASE_URL." },
    { status: 503 }
  );
}

/**
 * POST /api/rooms/[code]/submit  { studentId, pin?, answers }
 * Nộp lượt đang làm dở (dòng submissions có submitted_at = null, do
 * POST .../exam tạo khi học sinh bấm "Bắt đầu"). Hạn nộp =
 * min(bắt đầu + thời hạn, giờ đóng phòng) + 2 phút ân hạn mạng.
 * Chấm chính thức ở server: tính lại cùng seed như lúc phát đề để "gỡ xáo"
 * đáp án về thứ tự gốc, rồi chấm bằng scoreSubmission() trên đề GỐC.
 * Đáp án lưu trong DB luôn ở khung đề gốc để trang kết quả so sánh trực tiếp.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isDbConfigured()) return dbError();
  const { code } = await params;

  let body: { studentId?: number; pin?: string; answers?: StudentAnswers };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body JSON không hợp lệ." }, { status: 400 });
  }
  const answers: StudentAnswers = body.answers ?? {};

  let db;
  try {
    db = getDb();
  } catch {
    return dbError();
  }

  let room;
  try {
    const roomRows = await db
      .select()
      .from(rooms)
      .where(eq(rooms.code, code))
      .limit(1);
    room = roomRows[0];
  } catch {
    return NextResponse.json(
      {
        error:
          "Chưa dùng được phòng thi. Giáo viên cần chạy file chay-trong-neon-thoi-gian-lam-bai.sql trong Neon trước.",
      },
      { status: 503 }
    );
  }
  if (!room) {
    return NextResponse.json({ error: "Không tìm thấy phòng thi." }, { status: 404 });
  }

  const examRows = await db
    .select()
    .from(exams)
    .where(eq(exams.id, room.examId))
    .limit(1);
  const exam = examRows[0];
  if (!exam) {
    return NextResponse.json({ error: "Không tìm thấy đề thi." }, { status: 404 });
  }
  if (exam.status !== "published") {
    return NextResponse.json({ error: "Đề thi chưa được phát hành." }, { status: 403 });
  }

  const classRows = await db
    .select()
    .from(classes)
    .where(eq(classes.id, room.classId))
    .limit(1);
  const roomClass = classRows[0] ?? null;

  // Mã PIN của lớp + chọn tên từ danh sách lớp (không gõ tay).
  const pinCheck = await checkClassPin(req, room, roomClass, body.pin);
  if (!pinCheck.ok) {
    return NextResponse.json(
      { error: pinCheck.error, pinRequired: true, pinNotSet: pinCheck.pinNotSet ?? false },
      { status: pinCheck.status }
    );
  }
  const pick = await pickRosterStudent(db, room, body.studentId);
  if (!pick.ok) {
    return NextResponse.json({ error: pick.error }, { status: pick.status });
  }
  const studentName = pick.canonicalName;

  const now = new Date();
  if (room.openAt && now < room.openAt) {
    return NextResponse.json(
      { error: "Phòng thi chưa đến giờ mở." },
      { status: 403 }
    );
  }

  // Các lượt của học sinh này trong phòng.
  const key = studentKey(studentName, "");
  const all = await db
    .select()
    .from(submissions)
    .where(eq(submissions.roomId, room.id));
  const mine = all
    .filter((s) => studentKey(s.studentName, "") === key)
    .sort((a, b) => a.attemptNo - b.attemptNo || a.id - b.id);
  const submittedCount = mine.filter((s) => s.submittedAt).length;
  const inProgress = mine.find((s) => !s.submittedAt);

  // Hạn nộp của lượt đang làm; không có lượt đang làm (nộp thẳng kiểu cũ)
  // thì hạn là giờ đóng phòng.
  let deadline: Date | null = null;
  if (inProgress?.startedAt) {
    deadline = attemptDeadline(
      inProgress.startedAt,
      room.durationMinutes,
      room.closeAt
    );
  } else if (room.closeAt) {
    deadline = room.closeAt;
  }
  if (deadline && now.getTime() > deadline.getTime() + LATE_GRACE_MS) {
    return NextResponse.json(
      { error: "Đã quá thời gian làm bài." },
      { status: 403 }
    );
  }
  if (!inProgress && !canStartAttempt(submittedCount, room.maxAttempts)) {
    return NextResponse.json(
      { error: `Bạn đã làm đủ ${room.maxAttempts} lượt cho phòng thi này.` },
      { status: 403 }
    );
  }

  // Gỡ xáo: cùng seed như lúc phát đề (tên đã lưu ở lượt làm nếu có).
  const seedName = inProgress?.studentName ?? studentName;
  const seed = hashString(`${room.code}:${seedName}`);
  const originalAnswers = unshuffleStudentAnswers(
    exam.parts,
    answers,
    seed,
    room.shuffleQuestions,
    room.shuffleAnswers
  );

  const totalPoints = Number(exam.totalPoints) || 10;
  const result = scoreSubmission(exam.parts, originalAnswers, {}, totalPoints);

  // totalScore chỉ có khi đã chấm xong (không còn tự luận chờ chấm);
  // ngược lại để null chờ giáo viên chấm tự luận.
  const startedAt = inProgress?.startedAt ?? null;
  const durationSeconds = startedAt
    ? Math.max(
        0,
        Math.round(
          (Math.min(now.getTime(), deadline?.getTime() ?? now.getTime()) -
            startedAt.getTime()) /
            1000
        )
      )
    : null;
  const newScores = {
    answers: originalAnswers,
    autoScore: String(result.autoScaled),
    essayScores: {},
    totalScore: result.scaledTotal !== null ? String(result.scaledTotal) : null,
    submittedAt: now,
    durationSeconds,
  };
  const row = inProgress
    ? (
        await db
          .update(submissions)
          .set(newScores)
          .where(eq(submissions.id, inProgress.id))
          .returning()
      )[0]
    : (
        await db
          .insert(submissions)
          .values({
            roomId: room.id,
            studentName,
            classId: room.classId,
            startedAt: null,
            attemptNo: submittedCount + 1,
            ...newScores,
          })
          .returning()
      )[0];

  return NextResponse.json({
    autoScore: result.autoScaled,
    totalScore: result.scaledTotal,
    essayPending: !result.fullyGraded,
    attemptNumber: row?.attemptNo ?? submittedCount + 1,
    attemptsUsed: submittedCount + 1,
    maxAttempts: room.maxAttempts,
    durationSeconds,
    submittedAt: row?.submittedAt ?? now,
    wrong: wrongReview(exam.parts, originalAnswers),
  });
}
