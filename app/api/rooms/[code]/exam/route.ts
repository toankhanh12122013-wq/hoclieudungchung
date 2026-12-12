import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms, submissions } from "@/lib/db/schema";
import { hashString, shuffleExamParts } from "@/lib/shuffle";
import { studentKey } from "@/lib/mock";
import {
  attemptDeadline,
  canStartAttempt,
  isShortWindow,
  remainingSeconds,
  windowRemainingSeconds,
  windowState,
} from "@/lib/exam-window";
import { scoreSubmission } from "@/lib/scoring";
import { checkClassPin, pickRosterStudent } from "@/lib/room-access";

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
 * POST /api/rooms/[code]/exam  { studentId, pin? } — studentId là học sinh
 * chọn từ danh sách lớp (sau khi qua mã PIN lớp nếu lớp có đặt PIN).
 * Đây là lúc học sinh bấm "Bắt đầu": server ghi giờ bắt đầu lượt làm
 * (submissions.started_at, submitted_at = null = đang làm) và phát đề đã
 * xáo (nếu phòng bật xáo). Hạn nộp = min(bắt đầu + thời hạn, giờ đóng).
 * Đang làm dở thì vào lại đúng lượt cũ — tải lại trang không được thêm giờ.
 * Trước khi bấm Bắt đầu, học sinh xem thông tin qua POST .../info.
 *
 * LƯU Ý BẢO MẬT (thiết kế hiện tại của dự án): parts trả về VẪN chứa trường
 * answer của câu trắc nghiệm / Đúng-Sai / trả lời ngắn, tức đáp án đi kèm đề
 * ở phía client. Việc chấm chính thức luôn thực hiện ở server khi nộp bài
 * (POST /api/rooms/[code]/submit chấm lại trên đề GỐC), nên điểm hiển thị
 * cho học sinh chỉ lấy từ kết quả server trả về, không tin điểm tính ở client.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isDbConfigured()) return dbError();
  const { code } = await params;

  let body: { studentId?: number; pin?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body JSON không hợp lệ." }, { status: 400 });
  }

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
  const state = windowState(room.openAt, room.closeAt, now);

  // Các lượt của học sinh này trong phòng (khớp tên không phân biệt hoa/thường).
  const key = studentKey(studentName, "");
  const all = await db
    .select()
    .from(submissions)
    .where(eq(submissions.roomId, room.id));
  const mine = all
    .filter((s) => studentKey(s.studentName, "") === key)
    .sort((a, b) => a.attemptNo - b.attemptNo || a.id - b.id);
  let submittedCount = mine.filter((s) => s.submittedAt).length;
  let inProgress = mine.find((s) => !s.submittedAt);

  // Lượt làm dở đã quá hạn nộp + 2 phút ân hạn (bỏ dở / mất mạng lâu):
  // hệ thống tự chốt lượt đó với đáp án đã lưu trên server (thường trống)
  // để học sinh không bị kẹt mãi ở lượt không nộp được nữa.
  if (inProgress?.startedAt) {
    const dl = attemptDeadline(
      inProgress.startedAt,
      room.durationMinutes,
      room.closeAt
    );
    if (now.getTime() > dl.getTime() + LATE_GRACE_MS) {
      const result = scoreSubmission(
        exam.parts,
        inProgress.answers ?? {},
        {},
        Number(exam.totalPoints) || 10
      );
      await db
        .update(submissions)
        .set({
          autoScore: String(result.autoScaled),
          essayScores: {},
          totalScore:
            result.scaledTotal !== null ? String(result.scaledTotal) : null,
          submittedAt: dl,
          durationSeconds: Math.max(
            0,
            Math.round((dl.getTime() - inProgress.startedAt.getTime()) / 1000)
          ),
        })
        .where(eq(submissions.id, inProgress.id));
      submittedCount += 1;
      inProgress = undefined;
    }
  }

  if (state === "not-open") {
    return NextResponse.json(
      { error: "Phòng thi chưa đến giờ mở." },
      { status: 403 }
    );
  }
  // Đã đóng: không bắt đầu lượt MỚI; lượt đang làm dở vẫn vào lại được để
  // nộp ngay trong thời gian ân hạn (đồng hồ về 0, tự nộp).
  if (state === "closed" && !inProgress) {
    return NextResponse.json({ error: "Phòng thi đã đóng." }, { status: 403 });
  }

  let attempt = inProgress;
  const resumed = Boolean(inProgress);
  if (!attempt) {
    if (!canStartAttempt(submittedCount, room.maxAttempts)) {
      return NextResponse.json(
        { error: `Bạn đã làm đủ ${room.maxAttempts} lượt cho phòng thi này.` },
        { status: 403 }
      );
    }
    const inserted = await db
      .insert(submissions)
      .values({
        roomId: room.id,
        studentName,
        classId: room.classId,
        answers: {},
        essayScores: {},
        startedAt: now,
        attemptNo: submittedCount + 1,
        submittedAt: null,
      })
      .returning();
    attempt = inserted[0];
  } else if (!attempt.startedAt) {
    // Dòng đang làm dở thiếu giờ bắt đầu (dữ liệu lạ): ghi giờ bắt đầu là
    // bây giờ để đồng hồ có mốc server.
    const updated = await db
      .update(submissions)
      .set({ startedAt: now })
      .where(eq(submissions.id, attempt.id))
      .returning();
    attempt = updated[0];
  }

  const startedAt = attempt.startedAt ?? now;
  const deadline = attemptDeadline(
    startedAt,
    room.durationMinutes,
    room.closeAt
  );

  // Seed riêng cho từng học sinh: cùng tên + cùng phòng -> cùng đề đã xáo,
  // để lúc nộp bài server tính lại cùng seed và gỡ xáo chính xác. Dùng tên
  // đã lưu ở lượt làm (lần nhập đầu tiên) để vào lại với cách viết hoa/thường
  // khác vẫn ra đúng đề đã xáo cũ.
  const seed = hashString(`${room.code}:${attempt.studentName}`);
  const parts =
    room.shuffleQuestions || room.shuffleAnswers
      ? shuffleExamParts(exam.parts, seed, room.shuffleQuestions, room.shuffleAnswers)
      : exam.parts;

  return NextResponse.json({
    submissionId: attempt.id,
    resumed,
    attemptNumber: attempt.attemptNo,
    attemptsUsed: submittedCount,
    maxAttempts: room.maxAttempts,
    remainingSeconds: remainingSeconds(deadline, now),
    deadline: deadline.toISOString(),
    serverNow: now.toISOString(),
    openAt: room.openAt,
    closeAt: room.closeAt,
    windowRemainingSeconds: windowRemainingSeconds(room.closeAt, now),
    warningShortWindow:
      !resumed && isShortWindow(room.closeAt, room.durationMinutes, now),
    room: {
      name: room.name,
      code: room.code,
      durationMinutes: room.durationMinutes,
      openAt: room.openAt,
      closeAt: room.closeAt,
      maxAttempts: room.maxAttempts,
      className: roomClass?.name ?? "",
    },
    exam: {
      title: exam.title,
      subject: exam.subject,
      grade: exam.grade,
      durationMinutes: exam.durationMinutes,
      totalPoints: Number(exam.totalPoints),
      parts,
    },
  });
}
