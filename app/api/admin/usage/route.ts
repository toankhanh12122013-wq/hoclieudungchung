import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import { currentMonth, getUsage } from "@/lib/usage";

export const dynamic = "force-dynamic";

/** GET — dung lượng Neon ước tính (chỉ quản trị viên). */
export async function GET(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  if (session.role !== "admin")
    return errorResponse("Chỉ quản trị viên xem được dung lượng hệ thống.", 403);
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const light = new URL(req.url).searchParams.get("light") === "1";
  return NextResponse.json({ usage: await getUsage(db, light) });
}

/** POST { transferGB } — hiệu chỉnh theo số Network transfer trên Neon Console. */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  if (session.role !== "admin")
    return errorResponse("Chỉ quản trị viên hiệu chỉnh được dung lượng.", 403);
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const body = await req.json().catch(() => ({}));
  const gb = Number(body?.transferGB);
  if (!Number.isFinite(gb) || gb < 0)
    return errorResponse("Nhập số GB đã dùng trên Neon Console (vd 1,25).", 400);
  const bytes = Math.round(gb * 1024 * 1024 * 1024);
  try {
    await db.execute(sql`
      INSERT INTO app_usage_monthly (month, payload_bytes, calibrated_bytes, requests)
      VALUES (${currentMonth()}, 0, ${bytes}, 0)
      ON CONFLICT (month) DO UPDATE
      SET calibrated_bytes = EXCLUDED.calibrated_bytes, updated_at = now()
    `);
  } catch {
    return errorResponse(
      "Chưa chạy SQL bảng theo dõi dung lượng. Thầy chạy file chay-trong-neon-hinh-blob-dung-luong.sql trong Neon trước.",
      500
    );
  }
  return NextResponse.json({ usage: await getUsage(db) });
}
