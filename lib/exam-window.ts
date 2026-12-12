// Logic thuần về khung giờ mở/đóng, thời hạn làm bài và số lượt làm,
// dùng chung cho Phòng thi và Đề thi thử. Không import gì khác để kiểm thử
// độc lập bằng node (xem test ở /tmp khi phát triển).
//
// Quy ước:
// - Giáo viên đặt: thời hạn làm bài (phút) + khung giờ mở (mở từ — đóng lúc)
//   + số lần làm tối đa (0 = không giới hạn).
// - Học sinh bắt đầu bất cứ lúc nào trong khung giờ; đồng hồ chỉ chạy từ
//   lúc bấm "Bắt đầu" (server ghi startedAt).
// - Hạn nộp của một lượt = min(startedAt + thời hạn, giờ đóng khung).
//   Bắt đầu sát giờ đóng thì thời gian làm bị rút ngắn theo giờ đóng.

export type WindowState = "not-open" | "open" | "closed";

/** Trạng thái khung giờ tại thời điểm now. openAt/closeAt null = không giới hạn phía đó. */
export function windowState(
  openAt: Date | null,
  closeAt: Date | null,
  now: Date
): WindowState {
  if (openAt && now.getTime() < openAt.getTime()) return "not-open";
  if (closeAt && now.getTime() > closeAt.getTime()) return "closed";
  return "open";
}

/**
 * Hạn nộp của một lượt làm: min(bắt đầu + thời hạn, giờ đóng khung).
 * closeAt null (không đóng) thì chỉ theo thời hạn làm bài.
 */
export function attemptDeadline(
  startedAt: Date,
  durationMinutes: number,
  closeAt: Date | null
): Date {
  const byDuration = startedAt.getTime() + durationMinutes * 60 * 1000;
  const t = closeAt ? Math.min(byDuration, closeAt.getTime()) : byDuration;
  return new Date(t);
}

/** Số giây còn lại tới deadline (không âm). */
export function remainingSeconds(deadline: Date, now: Date): number {
  return Math.max(0, Math.floor((deadline.getTime() - now.getTime()) / 1000));
}

/** Số giây còn lại của khung giờ tới giờ đóng; null nếu không có giờ đóng. */
export function windowRemainingSeconds(
  closeAt: Date | null,
  now: Date
): number | null {
  if (!closeAt) return null;
  return Math.max(0, Math.floor((closeAt.getTime() - now.getTime()) / 1000));
}

/** maxAttempts = 0 nghĩa là không giới hạn số lượt. */
export function canStartAttempt(
  submittedCount: number,
  maxAttempts: number
): boolean {
  if (maxAttempts <= 0) return true;
  return submittedCount < maxAttempts;
}

/**
 * Cảnh báo trước khi bắt đầu: khung giờ còn lại ngắn hơn thời hạn làm bài,
 * tức bắt đầu bây giờ sẽ không được đủ số phút như quy định.
 */
export function isShortWindow(
  closeAt: Date | null,
  durationMinutes: number,
  now: Date
): boolean {
  const left = windowRemainingSeconds(closeAt, now);
  return left !== null && left < durationMinutes * 60;
}

/** Thông tin lượt làm trả cho học sinh TRƯỚC khi bắt đầu (chưa tính giờ). */
export interface AttemptInfo {
  title: string;
  durationMinutes: number;
  /** 0 = không giới hạn. */
  maxAttempts: number;
  /** Số lượt đã nộp của học sinh này. */
  attemptsUsed: number;
  /** Đang có một lượt làm dở chưa nộp (vào lại sẽ làm tiếp lượt đó). */
  hasInProgress: boolean;
  inProgressAttemptNumber: number | null;
  /** Hạn nộp của lượt đang làm dở (ISO), null nếu không có. */
  inProgressDeadline: string | null;
  openAt: string | null;
  closeAt: string | null;
  windowState: WindowState;
  serverNow: string;
  windowRemainingSeconds: number | null;
  /** Khung giờ còn lại < thời hạn làm bài: bắt đầu ngay sẽ bị rút ngắn giờ. */
  warningShortWindow: boolean;
  canStart: boolean;
  cannotStartReason: string | null;
}

/**
 * Dựng AttemptInfo từ cài đặt của giáo viên + tình trạng lượt của học sinh.
 * Dùng chung cho API info của thi thử và phòng thi.
 */
export function buildAttemptInfo(args: {
  title: string;
  durationMinutes: number;
  maxAttempts: number;
  openAt: Date | null;
  closeAt: Date | null;
  attemptsUsed: number;
  inProgress: { attemptNumber: number; startedAt: Date } | null;
  now: Date;
}): AttemptInfo {
  const state = windowState(args.openAt, args.closeAt, args.now);
  const hasInProgress = args.inProgress !== null;
  let canStart = true;
  let cannotStartReason: string | null = null;
  if (state === "not-open") {
    canStart = false;
    cannotStartReason = "Chưa đến giờ mở.";
  } else if (state === "closed" && !hasInProgress) {
    canStart = false;
    cannotStartReason = "Đã đóng, không thể bắt đầu lượt mới.";
  } else if (!hasInProgress && !canStartAttempt(args.attemptsUsed, args.maxAttempts)) {
    canStart = false;
    cannotStartReason = `Bạn đã làm đủ ${args.maxAttempts} lượt cho đề này.`;
  }
  return {
    title: args.title,
    durationMinutes: args.durationMinutes,
    maxAttempts: args.maxAttempts,
    attemptsUsed: args.attemptsUsed,
    hasInProgress,
    inProgressAttemptNumber: args.inProgress?.attemptNumber ?? null,
    inProgressDeadline: args.inProgress
      ? attemptDeadline(
          args.inProgress.startedAt,
          args.durationMinutes,
          args.closeAt
        ).toISOString()
      : null,
    openAt: args.openAt ? args.openAt.toISOString() : null,
    closeAt: args.closeAt ? args.closeAt.toISOString() : null,
    windowState: state,
    serverNow: args.now.toISOString(),
    windowRemainingSeconds: windowRemainingSeconds(args.closeAt, args.now),
    warningShortWindow:
      state === "open" &&
      !hasInProgress &&
      isShortWindow(args.closeAt, args.durationMinutes, args.now),
    canStart,
    cannotStartReason,
  };
}

// ---------- Định dạng hiển thị (giờ Việt Nam) ----------

/** "08:30 09/12/2026" theo giờ Việt Nam; null/rỗng -> "—". */
export function fmtDateTimeVN(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Saigon",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Số giây -> "12 phút 30 giây" / "45 giây". */
export function fmtDurationSeconds(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined) return "—";
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r} giây`;
  return r === 0 ? `${m} phút` : `${m} phút ${r} giây`;
}

/** Nhãn số lượt tối đa: 0 -> "không giới hạn". */
export function maxAttemptsLabel(maxAttempts: number): string {
  return maxAttempts <= 0 ? "không giới hạn" : `${maxAttempts} lượt`;
}

/**
 * ISO -> giá trị cho <input type="datetime-local"> theo giờ máy giáo viên
 * (trình duyệt ở Việt Nam nên khớp giờ hiển thị).
 */
export function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}
