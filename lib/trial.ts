import { NextResponse } from "next/server";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb } from "./db";
import { teachers } from "./db/schema";

/** Số lượt dùng AI miễn phí cho giáo viên tự đăng ký (giống SimilarExam Studio). */
export const TRIAL_FREE_USES = 5;

export interface TrialState {
  role: string;
  isPro: boolean;
  trialUsesLeft: number;
}

/** Admin và tài khoản đã kích hoạt (is_pro) dùng AI không giới hạn. */
export function isUnlimited(t: TrialState): boolean {
  return t.role === "admin" || t.isPro;
}

/** Còn được dùng tính năng AI không (chưa trừ lượt). */
export function canUseAi(t: TrialState): boolean {
  return isUnlimited(t) || t.trialUsesLeft > 0;
}

/**
 * Trừ 1 lượt sau khi AI chạy THÀNH CÔNG (hàm thuần, để kiểm thử).
 * Tài khoản không giới hạn giữ nguyên; lượt không bao giờ âm.
 */
export function applyAiUse<T extends TrialState>(t: T): T {
  if (isUnlimited(t)) return t;
  return { ...t, trialUsesLeft: Math.max(0, t.trialUsesLeft - 1) };
}

/** Admin cộng thêm lượt dùng thử (hàm thuần). */
export function applyAddUses<T extends TrialState>(t: T, add: number): T {
  const n = Number.isInteger(add) && add > 0 ? add : 0;
  return { ...t, trialUsesLeft: t.trialUsesLeft + n };
}

/** Admin kích hoạt / bỏ kích hoạt không giới hạn (hàm thuần). */
export function applySetPro<T extends TrialState>(t: T, isPro: boolean): T {
  return { ...t, isPro };
}

/** Nhãn hiển thị ở header / trang chủ. */
export function trialBadgeText(t: TrialState): string {
  if (isUnlimited(t)) return "Đã kích hoạt — dùng AI không giới hạn";
  return `Dùng thử: còn ${Math.max(0, t.trialUsesLeft)}/${TRIAL_FREE_USES} lượt AI`;
}

export const TRIAL_EXHAUSTED_MESSAGE =
  "Bạn đã dùng hết 5 lượt dùng thử miễn phí. Vui lòng liên hệ quản trị viên để được kích hoạt dùng không giới hạn. Các chức năng không dùng AI (kho đề, ngân hàng câu hỏi, phòng thi, thi thử, học liệu) vẫn dùng bình thường.";

async function loadTrial(teacherId: number): Promise<TrialState | null> {
  const db = getDb();
  const [row] = await db
    .select({
      role: teachers.role,
      isPro: teachers.isPro,
      trialUsesLeft: teachers.trialUsesLeft,
    })
    .from(teachers)
    .where(eq(teachers.id, teacherId))
    .limit(1);
  return row ?? null;
}

/**
 * Kiểm tra trước khi gọi AI. Trả NextResponse 403 nếu hết lượt dùng thử,
 * null nếu được dùng tiếp. Lỗi DB (chưa chạy SQL) thì không chặn oan:
 * để route tự báo lỗi DB như trước.
 */
export async function checkAiTrial(
  teacherId: number
): Promise<NextResponse | null> {
  let state: TrialState | null;
  try {
    state = await loadTrial(teacherId);
  } catch {
    return null;
  }
  if (!state) return null;
  if (canUseAi(state)) return null;
  return NextResponse.json(
    { error: TRIAL_EXHAUSTED_MESSAGE, trialExhausted: true, trialUsesLeft: 0 },
    { status: 403 }
  );
}

/**
 * Trừ 1 lượt sau khi AI thành công. Cập nhật nguyên tử trong DB:
 * chỉ trừ khi chưa kích hoạt, không phải admin và còn lượt.
 * Trả số lượt còn lại (null = không giới hạn / không trừ được).
 * Không bao giờ ném lỗi làm hỏng kết quả AI đã thành công.
 */
export async function consumeAiUse(
  teacherId: number
): Promise<number | null> {
  try {
    const db = getDb();
    const rows = await db
      .update(teachers)
      .set({ trialUsesLeft: sql`${teachers.trialUsesLeft} - 1` })
      .where(
        and(
          eq(teachers.id, teacherId),
          eq(teachers.isPro, false),
          gt(teachers.trialUsesLeft, 0),
          sql`${teachers.role} <> 'admin'`
        )
      )
      .returning({ trialUsesLeft: teachers.trialUsesLeft });
    if (rows.length > 0) return rows[0].trialUsesLeft;
    const state = await loadTrial(teacherId);
    if (state && isUnlimited(state)) return null;
    return state ? Math.max(0, state.trialUsesLeft) : null;
  } catch {
    return null;
  }
}

/** Trạng thái dùng thử để hiện badge; null nếu không đọc được DB. */
const trialCache = new Map<number, { at: number; state: TrialState | null }>();
export async function getTrialState(
  teacherId: number
): Promise<TrialState | null> {
  const hit = trialCache.get(teacherId);
  if (hit && Date.now() - hit.at < 30_000) return hit.state;
  try {
    const state = await loadTrial(teacherId);
    trialCache.set(teacherId, { at: Date.now(), state });
    return state;
  } catch {
    return null;
  }
}
