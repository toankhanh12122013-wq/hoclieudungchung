import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

export type Db = ReturnType<typeof drizzle<typeof schema>>;

let cached: Db | null = null;

/** True khi DATABASE_URL đã được khai báo. */
export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

/**
 * Lấy kết nối Drizzle (lazy). Ném lỗi rõ ràng khi chưa cấu hình DATABASE_URL,
 * để API route trả về 503 kèm hướng dẫn thay vì crash.
 */
export function getDb(): Db {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL chưa được cấu hình. Hãy tạo database Neon và khai báo biến môi trường DATABASE_URL (xem README.md)."
    );
  }
  // Tự dùng endpoint pooled (-pooler) của Neon nếu chuỗi chưa có: nhiều
  // request đồng thời (cả lớp nộp bài) không bị nghẽn kết nối.
  let pooled = url;
  try {
    const u = new URL(url);
    if (u.hostname.startsWith("ep-") && !u.hostname.includes("-pooler")) {
      u.hostname = u.hostname.replace(/^(ep-[^.]+)/, "$1-pooler");
      pooled = u.toString();
    }
  } catch { /* giữ nguyên chuỗi gốc */ }
  cached = drizzle(neon(pooled), { schema });
  return cached;
}
