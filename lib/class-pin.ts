// Mã PIN vào lớp: mã DUY NHẤT học sinh nhập (không còn mã lớp / mã phòng
// phải nhớ). Nhập đúng PIN -> hệ thống tự tìm lớp + phòng thi đang mở của
// lớp đó. PIN lưu dạng băm bcrypt (classes.pin_hash) + cột tra cứu
// pin_lookup = HMAC(PIN) để tìm lớp theo PIN và chặn PIN trùng giữa các
// lớp; không bao giờ trả PIN gốc qua API.
import { createHmac, timingSafeEqual } from "crypto";
import bcrypt from "bcryptjs";

/** PIN hợp lệ: 4–6 chữ số. */
export function isValidPin(pin: unknown): pin is string {
  return typeof pin === "string" && /^\d{4,6}$/.test(pin.trim());
}

export function normalizePin(pin: string): string {
  return pin.trim();
}

export async function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(normalizePin(pin), 10);
}

export async function verifyPin(
  pin: string,
  pinHash: string | null | undefined
): Promise<boolean> {
  if (!pinHash || !isValidPin(pin)) return false;
  try {
    return await bcrypt.compare(normalizePin(pin), pinHash);
  } catch {
    return false;
  }
}

/**
 * Khóa tra cứu lớp theo PIN: HMAC-SHA256 với SESSION_SECRET.
 * Deterministic nên tra cứu/chặn trùng bằng một query index, nhưng không
 * suy ngược được PIN nếu lộ DB (không có secret). Đổi SESSION_SECRET thì
 * pin_lookup cũ không khớp nữa — giáo viên đặt lại PIN cho từng lớp.
 */
export function pinLookup(pin: string): string {
  return createHmac("sha256", pinSecret())
    .update(`class-pin-lookup:${normalizePin(pin)}`)
    .digest("hex");
}

/** Sinh PIN ngẫu nhiên 4 số cho nút "Tạo PIN ngẫu nhiên" phía giáo viên. */
export function randomPin(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(1000 + (bytes[0] % 9000));
}

// ---------- Chống đoán PIN: khóa tạm sau nhiều lần nhập sai ----------
// Bộ đếm trong bộ nhớ tiến trình (mỗi instance serverless một bộ đếm riêng):
// đủ chặn học sinh đoán mò trong lớp; không cần bảng DB riêng.
export class PinRateLimiter {
  private attempts = new Map<string, { fails: number; lockedUntil: number }>();

  constructor(
    private maxFails = 5,
    private lockMs = 60_000
  ) {}

  /** Còn bị khóa không? Trả về số giây phải chờ (0 = không khóa). */
  lockedSeconds(key: string, now = Date.now()): number {
    const rec = this.attempts.get(key);
    if (!rec || rec.lockedUntil <= now) return 0;
    return Math.ceil((rec.lockedUntil - now) / 1000);
  }

  /** Ghi một lần nhập sai; đủ số lần thì khóa. Trả về số giây khóa (0 nếu chưa). */
  recordFail(key: string, now = Date.now()): number {
    const rec = this.attempts.get(key) ?? { fails: 0, lockedUntil: 0 };
    rec.fails += 1;
    if (rec.fails >= this.maxFails) {
      rec.lockedUntil = now + this.lockMs;
      rec.fails = 0;
    }
    this.attempts.set(key, rec);
    return this.lockedSeconds(key, now);
  }

  recordSuccess(key: string): void {
    this.attempts.delete(key);
  }
}

export const pinRateLimiter = new PinRateLimiter();

// ---------- Vé "đã nhập đúng PIN" (cookie ký HMAC) ----------
// Sau khi nhập đúng PIN, server cấp cookie để tải lại trang giữa chừng
// không phải nhập lại. Vé gắn với pin_hash hiện tại: giáo viên đổi PIN
// thì vé cũ tự hết hiệu lực.
const PIN_COOKIE = "pts_class_pin";
const PIN_TICKET_HOURS = 12;

function pinSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET chưa được cấu hình.");
  }
  return "dev-only-secret-change-in-production";
}

function ticketSig(classId: number, exp: number, pinHash: string): string {
  return createHmac("sha256", pinSecret())
    .update(`class-pin:${classId}:${exp}:${pinHash}`)
    .digest("base64url");
}

export function createPinTicket(classId: number, pinHash: string): string {
  const exp = Date.now() + PIN_TICKET_HOURS * 3600 * 1000;
  const payload = Buffer.from(JSON.stringify({ classId, exp })).toString(
    "base64url"
  );
  return `${payload}.${ticketSig(classId, exp, pinHash)}`;
}

export function verifyPinTicket(
  ticket: string | undefined | null,
  classId: number,
  pinHash: string | null | undefined
): boolean {
  if (!ticket || !pinHash) return false;
  const [payload, sig] = ticket.split(".");
  if (!payload || !sig) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.classId !== classId || typeof data.exp !== "number") return false;
    if (data.exp < Date.now()) return false;
    const expected = ticketSig(classId, data.exp, pinHash);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export { PIN_COOKIE, PIN_TICKET_HOURS };
