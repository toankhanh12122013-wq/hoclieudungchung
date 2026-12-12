// POST /api/vao-lop { pin }
// Cửa vào duy nhất của học sinh: nhập mã PIN vào lớp, hệ thống tự tìm lớp
// theo PIN rồi trả các phòng thi chưa đóng của lớp đó để em chọn.
// Đúng PIN -> cấp cookie vé 12 giờ (vào phòng không phải nhập lại).
// Nhập sai bị đếm và khóa tạm 1 phút sau 5 lần (theo IP).
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { desc, eq, inArray } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { exams, rooms } from "@/lib/db/schema";
import {
  PIN_COOKIE,
  PIN_TICKET_HOURS,
  createPinTicket,
  isValidPin,
  pinRateLimiter,
} from "@/lib/class-pin";
import { findClassByPin, loadRoster } from "@/lib/room-access";
import { windowState } from "@/lib/exam-window";

export const dynamic = "force-dynamic";

function err(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: NextRequest) {
  if (!isDbConfigured())
    return err(
      "Chưa cấu hình cơ sở dữ liệu. Em báo giáo viên kiểm tra lại trang nhé.",
      503
    );
  const body = await req.json().catch(() => ({}));
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  if (!isValidPin(pin)) {
    return err("Em nhập mã PIN vào lớp gồm 4 đến 6 chữ số nhé.", 400);
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const key = `${ip}:vao-lop`;
  const locked = pinRateLimiter.lockedSeconds(key);
  if (locked > 0) {
    return err(
      `Em đã nhập sai mã PIN nhiều lần. Hãy chờ ${locked} giây rồi thử lại, hoặc hỏi giáo viên.`,
      429
    );
  }

  const db = getDb();
  let cls;
  try {
    cls = await findClassByPin(db, pin);
  } catch {
    return err(
      "Chưa dùng được mã PIN. Giáo viên cần chạy file chay-trong-neon-ma-pin-lop.sql trong Neon trước.",
      503
    );
  }
  if (!cls || !cls.pinHash) {
    const lockSeconds = pinRateLimiter.recordFail(key);
    return err(
      lockSeconds > 0
        ? `Mã PIN chưa đúng. Em đã nhập sai nhiều lần, hãy chờ ${lockSeconds} giây rồi thử lại.`
        : "Mã PIN chưa đúng. Em kiểm tra lại mã PIN vào lớp của mình nhé.",
      401
    );
  }
  pinRateLimiter.recordSuccess(key);

  const store = await cookies();
  store.set(PIN_COOKIE, createPinTicket(cls.id, cls.pinHash), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: PIN_TICKET_HOURS * 3600,
  });

  const now = new Date();
  const roomRows = await db
    .select()
    .from(rooms)
    .where(eq(rooms.classId, cls.id))
    .orderBy(desc(rooms.createdAt));
  const examIds = [...new Set(roomRows.map((r) => r.examId))];
  const examRows = examIds.length ? await db.select({id:exams.id,title:exams.title,subject:exams.subject,grade:exams.grade,status:exams.status}).from(exams).where(inArray(exams.id, examIds)) : [];
  const examById = new Map(examRows.map((e) => [e.id, e]));
  const openRooms = roomRows
    .map((r) => {
      const exam = examById.get(r.examId);
      return { room: r, exam, state: windowState(r.openAt, r.closeAt, now) };
    })
    .filter((x) => x.exam?.status === "published" && x.state !== "closed")
    .map(({ room: r, exam, state }) => ({
      code: r.code,
      name: r.name,
      examTitle: exam?.title ?? "",
      subject: exam?.subject ?? "",
      grade: exam?.grade ?? "",
      durationMinutes: r.durationMinutes,
      maxAttempts: r.maxAttempts,
      openAt: r.openAt,
      closeAt: r.closeAt,
      state,
    }));

  const roster = await loadRoster(db, cls.id);
  return NextResponse.json({
    className: cls.name,
    roster,
    rosterEmpty: roster.length === 0,
    rooms: openRooms,
  });
}
