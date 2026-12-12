// POST /api/rooms/[code]/verify-pin { pin? }
// Cửa vào phòng thi: học sinh nhập mã PIN vào lớp (mã duy nhất) mới xem
// được danh sách lớp để chọn tên của mình. Đúng PIN -> cấp cookie vé
// 12 giờ, tải lại trang không phải nhập lại. Lớp chưa đặt PIN -> chặn,
// báo em nhờ giáo viên đặt PIN.
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb, isDbConfigured } from "@/lib/db";
import { PIN_COOKIE, PIN_TICKET_HOURS, createPinTicket } from "@/lib/class-pin";
import { checkClassPin, loadRoomAndClass, loadRoster } from "@/lib/room-access";

export const dynamic = "force-dynamic";

function err(message: string, status: number, extra?: object) {
  return NextResponse.json({ error: message, ...extra }, { status });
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
  let loaded;
  try {
    loaded = await loadRoomAndClass(db, code);
  } catch {
    return err(
      "Chưa dùng được phòng thi. Giáo viên cần chạy file chay-trong-neon-ma-pin-lop.sql trong Neon trước.",
      503
    );
  }
  if (!loaded) return err("Không tìm thấy phòng thi.", 404);
  const { room, roomClass } = loaded;

  const check = await checkClassPin(req, room, roomClass, body?.pin);
  if (!check.ok) {
    return err(check.error, check.status, {
      pinRequired: true,
      pinNotSet: check.pinNotSet ?? false,
      className: roomClass?.name ?? "",
    });
  }

  // Nhập đúng PIN bằng tay -> cấp vé cookie để lần sau khỏi nhập lại.
  if (roomClass?.pinHash && typeof body?.pin === "string" && body.pin) {
    const store = await cookies();
    store.set(PIN_COOKIE, createPinTicket(roomClass.id, roomClass.pinHash), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: PIN_TICKET_HOURS * 3600,
    });
  }

  const roster = await loadRoster(db, room.classId);
  return NextResponse.json({
    pinRequired: false,
    className: roomClass?.name ?? "",
    roster,
    rosterEmpty: roster.length === 0,
  });
}
