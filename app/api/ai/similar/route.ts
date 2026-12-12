// POST /api/ai/similar — {examId} -> sinh đề tương tự bằng Gemini, lưu thành đề mới.
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getSession } from "../../../../lib/auth";
import { getDb } from "../../../../lib/db";
import { exams } from "../../../../lib/db/schema";
import { callGemini, extractJson, getGeminiKeyForTeacher, normalizeExamParts } from "../../../../lib/gemini";
import { PROMPT_SIMILAR } from "../../../../lib/ai-prompts";
import { checkAiTrial, consumeAiUse } from "../../../../lib/trial";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { examId?: unknown } | null;
  const examId = Number(body?.examId);
  if (!Number.isInteger(examId)) return NextResponse.json({ error: "Thiếu examId." }, { status: 400 });
  const trialBlock = await checkAiTrial(session.id);
  if (trialBlock) return trialBlock;
  const apiKey = await getGeminiKeyForTeacher(session.id);
  if (!apiKey) return NextResponse.json({ error: "Chưa cấu hình Gemini API Key. Vào Cài đặt để nhập key." }, { status: 503 });
  const db = getDb();
  const [src] = await db.select().from(exams).where(and(eq(exams.id, examId), eq(exams.teacherId, session.id))).limit(1);
  if (!src) return NextResponse.json({ error: "Không tìm thấy đề gốc." }, { status: 404 });
  try {
    const raw = await callGemini({ apiKey, prompt: PROMPT_SIMILAR(JSON.stringify({ title: src.title, parts: src.parts })), jsonMode: true });
    const parsed = extractJson<{ title?: string; parts?: unknown }>(raw);
    const parts = normalizeExamParts(parsed);
    const total = parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length;
    if (total === 0) return NextResponse.json({ error: "AI không sinh được câu hỏi nào. Thử lại." }, { status: 502 });
    const [created] = await db.insert(exams).values({
      teacherId: session.id,
      title: (typeof parsed.title === "string" && parsed.title.trim()) || `${src.title} (tương tự)`,
      subject: src.subject, grade: src.grade, durationMinutes: src.durationMinutes,
      totalPoints: src.totalPoints, status: "draft", parts,
    }).returning({ id: exams.id, title: exams.title });
    const trialUsesLeft = await consumeAiUse(session.id);
    return NextResponse.json({ ok: true, exam: created, trialUsesLeft });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Lỗi sinh đề tương tự." }, { status: 502 });
  }
}
