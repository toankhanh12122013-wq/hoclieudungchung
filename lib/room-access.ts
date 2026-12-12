// Kiểm tra quyền vào phòng thi của học sinh: chỉ một mã PIN vào lớp
// (hệ thống tự tìm lớp theo PIN) + chọn tên từ danh sách lớp (không gõ tay).
import { cookies } from "next/headers";
import { and, asc, eq, isNotNull, isNull, ne } from "drizzle-orm";
import type { Db } from "./db";
import { classes, rooms, students } from "./db/schema";
import {
  PIN_COOKIE,
  isValidPin,
  pinLookup,
  pinRateLimiter,
  verifyPin,
  verifyPinTicket,
} from "./class-pin";

export type RoomRow = typeof rooms.$inferSelect;
export type ClassRow = typeof classes.$inferSelect;

export interface RosterEntry {
  id: number;
  name: string;
  /** Số thứ tự trong danh sách lớp (theo thứ tự nhập) để phân biệt trùng tên. */
  stt: number;
}

export async function loadRoomAndClass(
  db: Db,
  code: string
): Promise<{ room: RoomRow; roomClass: ClassRow | null } | null> {
  const roomRows = await db
    .select()
    .from(rooms)
    .where(eq(rooms.code, code))
    .limit(1);
  const room = roomRows[0];
  if (!room) return null;
  const classRows = await db
    .select()
    .from(classes)
    .where(eq(classes.id, room.classId))
    .limit(1);
  return { room, roomClass: classRows[0] ?? null };
}

/**
 * Tìm lớp theo mã PIN học sinh nhập (cửa vào duy nhất).
 * Tra nhanh bằng pin_lookup; lớp cũ đặt PIN trước khi có cột tra cứu
 * (pin_lookup NULL) thì so bcrypt từng lớp rồi ghi bổ sung pin_lookup.
 */
export async function findClassByPin(
  db: Db,
  pin: string
): Promise<ClassRow | null> {
  if (!isValidPin(pin)) return null;
  const lookup = pinLookup(pin);
  const rows = await db
    .select()
    .from(classes)
    .where(eq(classes.pinLookup, lookup))
    .limit(1);
  if (rows[0]) {
    // Lớp tra được vẫn phải khớp bcrypt (phòng khi lookup bị ghi sai).
    return (await verifyPin(pin, rows[0].pinHash)) ? rows[0] : null;
  }
  const legacy = await db
    .select()
    .from(classes)
    .where(and(isNotNull(classes.pinHash), isNull(classes.pinLookup)));
  for (const cls of legacy) {
    if (await verifyPin(pin, cls.pinHash)) {
      await db
        .update(classes)
        .set({ pinLookup: lookup })
        .where(eq(classes.id, cls.id))
        .catch(() => undefined);
      return { ...cls, pinLookup: lookup };
    }
  }
  return null;
}

/** PIN đã có lớp KHÁC dùng chưa? (PIN phải duy nhất toàn hệ thống.) */
export async function isPinTakenByOtherClass(
  db: Db,
  pin: string,
  excludeClassId?: number
): Promise<boolean> {
  const lookup = pinLookup(pin);
  const conds = [eq(classes.pinLookup, lookup)];
  if (excludeClassId !== undefined) conds.push(ne(classes.id, excludeClassId));
  const rows = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(...conds))
    .limit(1);
  if (rows.length > 0) return true;
  // Lớp cũ chưa có pin_lookup: so bcrypt để không cấp trùng PIN của họ.
  const legacyConds = [isNotNull(classes.pinHash), isNull(classes.pinLookup)];
  if (excludeClassId !== undefined) legacyConds.push(ne(classes.id, excludeClassId));
  const legacy = await db
    .select()
    .from(classes)
    .where(and(...legacyConds));
  for (const cls of legacy) {
    if (await verifyPin(pin, cls.pinHash)) return true;
  }
  return false;
}

export async function loadRoster(db: Db, classId: number): Promise<RosterEntry[]> {
  const list = await db
    .select()
    .from(students)
    .where(eq(students.classId, classId))
    .orderBy(asc(students.id));
  return list.map((s, i) => ({ id: s.id, name: s.name, stt: i + 1 }));
}

/**
 * Tên lưu vào bài nộp: tên trong danh sách; nếu lớp có học sinh trùng tên
 * thì kèm STT để phân biệt lượt làm/kết quả của từng em.
 */
export function canonicalStudentName(
  roster: RosterEntry[],
  entry: RosterEntry
): string {
  const dup = roster.filter(
    (r) => r.name.trim().toLowerCase() === entry.name.trim().toLowerCase()
  ).length;
  return dup > 1 ? `${entry.name} (STT ${entry.stt})` : entry.name;
}

export type PinCheck =
  | { ok: true }
  | {
      ok: false;
      status: number;
      error: string;
      pinRequired: true;
      /** true = lớp chưa đặt PIN, học sinh không vào được (báo giáo viên). */
      pinNotSet?: true;
    };

/**
 * PIN là cửa vào duy nhất: lớp chưa đặt PIN -> chặn, báo học sinh nhờ
 * giáo viên đặt PIN. Đã đặt PIN -> chấp nhận vé cookie "đã nhập đúng PIN"
 * hoặc PIN gửi kèm body; nhập sai bị đếm và khóa tạm 1 phút sau 5 lần sai.
 */
export async function checkClassPin(
  req: Request,
  room: RoomRow,
  roomClass: ClassRow | null,
  pinFromBody: unknown
): Promise<PinCheck> {
  const pinHash = roomClass?.pinHash ?? null;
  if (!pinHash || !roomClass) {
    return {
      ok: false,
      status: 403,
      pinRequired: true,
      pinNotSet: true,
      error:
        "Lớp chưa đặt mã PIN vào lớp nên chưa vào thi được. Em báo giáo viên đặt mã PIN cho lớp trong mục Lớp & Học sinh nhé.",
    };
  }

  const store = await cookies();
  if (verifyPinTicket(store.get(PIN_COOKIE)?.value, roomClass.id, pinHash)) {
    return { ok: true };
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const key = `${ip}:${room.code}`;
  const locked = pinRateLimiter.lockedSeconds(key);
  if (locked > 0) {
    return {
      ok: false,
      status: 429,
      pinRequired: true,
      error: `Em đã nhập sai mã PIN nhiều lần. Hãy chờ ${locked} giây rồi thử lại, hoặc hỏi giáo viên.`,
    };
  }

  const pin = typeof pinFromBody === "string" ? pinFromBody : "";
  if (!pin) {
    return {
      ok: false,
      status: 401,
      pinRequired: true,
      error: "Em nhập mã PIN vào lớp mà giáo viên đã cho nhé.",
    };
  }
  if (await verifyPin(pin, pinHash)) {
    pinRateLimiter.recordSuccess(key);
    return { ok: true };
  }
  const lockSeconds = pinRateLimiter.recordFail(key);
  return {
    ok: false,
    status: 401,
    pinRequired: true,
    error:
      lockSeconds > 0
        ? `Mã PIN chưa đúng. Em đã nhập sai nhiều lần, hãy chờ ${lockSeconds} giây rồi thử lại.`
        : "Mã PIN chưa đúng. Em kiểm tra lại mã PIN vào lớp của mình nhé.",
  };
}

export type RosterPick =
  | { ok: true; entry: RosterEntry; canonicalName: string; roster: RosterEntry[] }
  | { ok: false; status: number; error: string };

/** Học sinh phải chọn tên có sẵn trong danh sách lớp của phòng thi. */
export async function pickRosterStudent(
  db: Db,
  room: RoomRow,
  studentIdRaw: unknown
): Promise<RosterPick> {
  const roster = await loadRoster(db, room.classId);
  if (roster.length === 0) {
    return {
      ok: false,
      status: 403,
      error:
        "Lớp chưa có danh sách học sinh. Em báo giáo viên nhập danh sách lớp trước nhé.",
    };
  }
  const studentId = Number(studentIdRaw);
  const entry = roster.find((r) => r.id === studentId);
  if (!entry) {
    return {
      ok: false,
      status: 400,
      error: "Em hãy chọn tên của mình trong danh sách lớp.",
    };
  }
  return { ok: true, entry, canonicalName: canonicalStudentName(roster, entry), roster };
}
