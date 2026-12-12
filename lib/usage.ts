// Theo dõi hạn mức Neon gói miễn phí: 5 GB network transfer/tháng,
// 1 GB storage/project. Neon không cho app đọc số transfer thật, nên
// app tự cộng dồn dung lượng payload các API nặng trả về (ước tính)
// và cho quản trị viên hiệu chỉnh theo số trên Neon Console.
// Dung lượng lưu trữ lấy thật bằng pg_database_size.
import { sql } from "drizzle-orm";
import type { Db } from "./db";

export const NEON_TRANSFER_LIMIT = 5 * 1024 * 1024 * 1024;
export const NEON_STORAGE_LIMIT = 1024 * 1024 * 1024;

export function currentMonth(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Cộng dồn payload đã trả về trong tháng (không chặn request nếu lỗi). */
export async function trackPayload(db: Db, bytes: number): Promise<void> {
  if (!Number.isFinite(bytes) || bytes <= 0) return;
  try {
    await db.execute(sql`
      INSERT INTO app_usage_monthly (month, payload_bytes, requests)
      VALUES (${currentMonth()}, ${Math.round(bytes)}, 1)
      ON CONFLICT (month) DO UPDATE
      SET payload_bytes = app_usage_monthly.payload_bytes + EXCLUDED.payload_bytes,
          requests = app_usage_monthly.requests + 1,
          updated_at = now()
    `);
  } catch {
    // Chưa chạy SQL bảng theo dõi thì bỏ qua, không làm hỏng request chính.
  }
}

export interface UsageInfo {
  month: string;
  storageBytes: number;
  storageLimit: number;
  storagePercent: number;
  transferBytes: number;
  transferLimit: number;
  transferPercent: number;
  calibratedBytes: number;
  trackedBytes: number;
  requests: number;
  remainingDataUriFigures: number;
  level: "ok" | "warn70" | "warn85" | "warn95";
}

export async function getUsage(db: Db, light = false): Promise<UsageInfo> {
  const month = currentMonth();
  let storageBytes = 0;
  let trackedBytes = 0;
  let calibratedBytes = 0;
  let requests = 0;
  let remaining = 0;
  try {
    const rows = (await db.execute(sql`
      SELECT pg_database_size(current_database())::bigint AS storage
    `)) as unknown as { rows?: { storage: string | number }[] } | { storage: string | number }[];
    const list = Array.isArray(rows) ? rows : rows.rows ?? [];
    storageBytes = Number(list[0]?.storage ?? 0);
  } catch { /* giữ 0 */ }
  try {
    const rows = (await db.execute(sql`
      SELECT payload_bytes, calibrated_bytes, requests
      FROM app_usage_monthly WHERE month = ${month} LIMIT 1
    `)) as unknown as { rows?: Record<string, unknown>[] } | Record<string, unknown>[];
    const list = Array.isArray(rows) ? rows : rows.rows ?? [];
    trackedBytes = Number(list[0]?.payload_bytes ?? 0);
    calibratedBytes = Number(list[0]?.calibrated_bytes ?? 0);
    requests = Number(list[0]?.requests ?? 0);
  } catch { /* chưa có bảng */ }
  if (!light) try {
    const rows = (await db.execute(sql`
      SELECT
        (SELECT coalesce(sum((length(parts::text) - length(replace(parts::text, 'data:image', ''))) / 10), 0) FROM exams)
        + (SELECT coalesce(sum((length(content::text) - length(replace(content::text, 'data:image', ''))) / 10), 0) FROM questions)
        AS n
    `)) as unknown as { rows?: { n: string | number }[] } | { n: string | number }[];
    const list = Array.isArray(rows) ? rows : rows.rows ?? [];
    remaining = Math.round(Number(list[0]?.n ?? 0));
  } catch { /* giữ 0 */ }
  const transferBytes = Math.max(trackedBytes, calibratedBytes);
  const storagePercent = (storageBytes / NEON_STORAGE_LIMIT) * 100;
  const transferPercent = (transferBytes / NEON_TRANSFER_LIMIT) * 100;
  const worst = Math.max(storagePercent, transferPercent);
  return {
    month,
    storageBytes,
    storageLimit: NEON_STORAGE_LIMIT,
    storagePercent,
    transferBytes,
    transferLimit: NEON_TRANSFER_LIMIT,
    transferPercent,
    calibratedBytes,
    trackedBytes,
    requests,
    remainingDataUriFigures: remaining,
    level: worst >= 95 ? "warn95" : worst >= 85 ? "warn85" : worst >= 70 ? "warn70" : "ok",
  };
}
