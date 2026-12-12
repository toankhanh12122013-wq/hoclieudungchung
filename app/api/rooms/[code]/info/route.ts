// POST /api/rooms/[code]/info { studentId, pin? }
// Xem thông tin lượt làm TRƯỚC khi bắt đầu: thời hạn, khung giờ mở/đóng,
// số lần đã làm/tối đa, có lượt đang làm dở không. KHÔNG ghi lượt mới,
// KHÔNG tính giờ — đồng hồ chỉ chạy khi học sinh bấm "Bắt đầu"
// (POST /api/rooms/[code]/exam).
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms, submissions } from "@/lib/db/schema";
import { studentKey } from "@/lib/mock";
import { checkClassPin, pickRosterStudent } from "@/lib/room-access";
import { buildAttemptInfo } from "@/lib/exam-window";

export const dynamic = "force-dynamic";

function err(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isDbConfigured())
    return err(
      "DATABASE_URL chưa được cấu hình. Hãy tạo database Neon và khai báo biến môi trường DATABASE_URL.",
      503
    );
  const { code } = await params;
  const body = await req.json().catch(() => ({}));

  const db = getDb();
  let room;
  try {
    const roomRows = await db
      .select()
      .from(rooms)
      .where(eq(rooms.code, code))
      .limit(1);
    room = roomRows[0];
  } catch {
    return err(
      "Chưa dùng được phòng thi. Giáo viên cần chạy file chay-trong-neon-thoi-gian-lam-bai.sql trong Neon trước.",
      503
    );
  }
  if (!room) return err("Không tìm thấy phòng thi.", 404);

  const examRows = await db
    .select()
    .from(exams)
    .where(eq(exams.id, room.examId))
    .limit(1);
  const exam = examRows[0];
  if (!exam) return err("Không tìm thấy đề thi.", 404);
  if (exam.status !== "published")
    return err("Đề thi chưa được phát hành.", 403);

  const classRows = await db
    .select()
    .from(classes)
    .where(eq(classes.id, room.classId))
    .limit(1);
  const roomClass = classRows[0] ?? null;

  // Mã PIN của lớp + chọn tên từ danh sách lớp (không gõ tay).
  const pinCheck = await checkClassPin(req, room, roomClass, body?.pin);
  if (!pinCheck.ok)
    return NextResponse.json(
      { error: pinCheck.error, pinRequired: true, pinNotSet: pinCheck.pinNotSet ?? false },
      { status: pinCheck.status }
    );
  const pick = await pickRosterStudent(db, room, body?.studentId);
  if (!pick.ok) return err(pick.error, pick.status);
  const studentName = pick.canonicalName;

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

  const info = buildAttemptInfo({
    title: exam.title,
    durationMinutes: room.durationMinutes,
    maxAttempts: room.maxAttempts,
    openAt: room.openAt,
    closeAt: room.closeAt,
    attemptsUsed: submittedCount,
    inProgress: inProgress
      ? {
          attemptNumber: inProgress.attemptNo,
          // Dòng làm dở thiếu giờ bắt đầu (dữ liệu lạ): tạm tính từ bây giờ,
          // route exam sẽ ghi mốc thật khi học sinh vào lại.
          startedAt: inProgress.startedAt ?? new Date(),
        }
      : null,
    now: new Date(),
  });
  return NextResponse.json({
    info: {
      ...info,
      roomName: room.name,
      className: roomClass?.name ?? "",
      studentName,
    },
  });
}
