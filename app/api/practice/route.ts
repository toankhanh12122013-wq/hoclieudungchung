// POST /api/practice { pin, studentId, examId } -> đề luyện (đã bỏ đáp án)
// POST { pin, studentId, examId, answers } -> chấm luyện tập + câu sai/lời giải.
// Chỉ đề đã phát hành của giáo viên chủ nhiệm lớp (theo PIN) mới luyện được.
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { exams } from "@/lib/db/schema";
import { isValidPin, pinRateLimiter } from "@/lib/class-pin";
import { findClassByPin, loadRoster } from "@/lib/room-access";
import { scoreSubmission } from "@/lib/scoring";
import { wrongReview } from "@/lib/feedback";
import type { ExamParts, StudentAnswers } from "@/lib/exam-types";

export const dynamic = "force-dynamic";
const err = (m: string, s: number) => NextResponse.json({ error: m }, { status: s });

function stripAnswers(parts: ExamParts): ExamParts {
  return {
    mcq: parts.mcq.map((q) => ({ ...q, answer: -1, explanation: undefined })),
    tf: parts.tf.map((q) => ({ ...q, explanation: undefined, statements: q.statements.map((s) => ({ text: s.text, answer: false })) })),
    short: parts.short.map((q) => ({ ...q, answer: "", explanation: undefined })),
    essay: parts.essay.map((q) => ({ ...q, rubric: undefined, explanation: undefined })),
    tfScoring: parts.tfScoring,
  };
}

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) return err("Chưa cấu hình cơ sở dữ liệu.", 503);
  const body = await req.json().catch(() => ({}));
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  if (!isValidPin(pin)) return err("Em nhập mã PIN vào lớp nhé.", 400);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const key = `${ip}:luyen-tap`;
  if (pinRateLimiter.lockedSeconds(key) > 0) return err("Em nhập sai PIN nhiều lần, chờ một phút rồi thử lại.", 429);
  const db = getDb();
  const cls = await findClassByPin(db, pin).catch(() => null);
  if (!cls) { pinRateLimiter.recordFail(key); return err("Mã PIN chưa đúng.", 401); }
  pinRateLimiter.recordSuccess(key);
  const roster = await loadRoster(db, cls.id);
  if (!roster.some((r) => r.id === Number(body?.studentId))) return err("Em chọn lại tên của mình nhé.", 400);
  const exam = (await db.select().from(exams).where(eq(exams.id, Number(body?.examId))).limit(1))[0];
  if (!exam || exam.teacherId !== cls.teacherId || exam.status !== "published")
    return err("Đề luyện tập này chưa mở cho lớp em.", 404);
  const totalPoints = Number(exam.totalPoints) || 10;
  if (body?.answers && typeof body.answers === "object") {
    const answers = body.answers as StudentAnswers;
    const score = scoreSubmission(exam.parts, answers, {}, totalPoints);
    return NextResponse.json({
      title: exam.title, totalPoints, autoScore: score.autoScaled,
      wrong: wrongReview(exam.parts, answers),
    });
  }
  return NextResponse.json({ title: exam.title, totalPoints, parts: stripAnswers(exam.parts) });
}
