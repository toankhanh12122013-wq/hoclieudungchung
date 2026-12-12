import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { mockAttempts, submissions } from "@/lib/db/schema";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  if (!isDbConfigured()) return NextResponse.json({ count: 0 });
  const body = await req.json().catch(() => ({})) as { kind?: string; id?: number; exitKind?: string };
  const id = Number(body.id); if (!id) return NextResponse.json({ error: "Thiếu mã lượt làm." }, { status: 400 });
  const db = getDb(); const entry = { at: new Date().toISOString(), kind: String(body.exitKind ?? "hidden").slice(0, 32) };
  try {
    if (body.kind === "mock") {
      const [row] = await db.select().from(mockAttempts).where(eq(mockAttempts.id, id));
      if (!row || row.submittedAt) return NextResponse.json({ count: row?.tabExitCount ?? 0 });
      const exits = [...(row.tabExits ?? []), entry].slice(-100);
      await db.update(mockAttempts).set({ tabExitCount: exits.length, tabExits: exits }).where(eq(mockAttempts.id, id));
      return NextResponse.json({ count: exits.length });
    }
    const [row] = await db.select().from(submissions).where(eq(submissions.id, id));
    if (!row || row.submittedAt) return NextResponse.json({ count: row?.tabExitCount ?? 0 });
    const exits = [...(row.tabExits ?? []), entry].slice(-100);
    await db.update(submissions).set({ tabExitCount: exits.length, tabExits: exits }).where(eq(submissions.id, id));
    return NextResponse.json({ count: exits.length });
  } catch { return NextResponse.json({ count: 0 }); } // chưa chạy SQL thì không chặn bài làm
}
