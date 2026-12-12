import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { teachers } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/** GET — trả { hasKey: boolean } cho giáo viên hiện tại. */
export async function GET() {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const rows = await db
      .select({ geminiApiKey: teachers.geminiApiKey })
      .from(teachers)
      .where(eq(teachers.id, session.id))
      .limit(1);
    return NextResponse.json({ hasKey: Boolean(rows[0]?.geminiApiKey) });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không đọc được trạng thái key.",
      500
    );
  }
}

/** POST { key } — lưu Gemini API Key cá nhân của giáo viên. */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    const key = typeof body?.key === "string" ? body.key.trim() : "";
    if (!key) return errorResponse("Vui lòng nhập Gemini API Key.", 400);
    if (key.length > 512) return errorResponse("API Key quá dài.", 400);
    await db
      .update(teachers)
      .set({ geminiApiKey: key })
      .where(eq(teachers.id, session.id));
    return NextResponse.json({ ok: true, hasKey: true });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không lưu được API Key.",
      500
    );
  }
}

/** DELETE — xóa Gemini API Key cá nhân. */
export async function DELETE() {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    await db
      .update(teachers)
      .set({ geminiApiKey: null })
      .where(eq(teachers.id, session.id));
    return NextResponse.json({ ok: true, hasKey: false });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không xóa được API Key.",
      500
    );
  }
}
