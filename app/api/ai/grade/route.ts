// POST /api/ai/grade — chấm một câu tự luận của một bài nộp bằng Gemini.
// Body JSON: {submissionId, questionId}. Chỉ chấm bài nộp thuộc đề của
// giáo viên đang đăng nhập. Lưu điểm vào submissions.essayScores[questionId],
// tính lại totalScore bằng scoreSubmission rồi cập nhật submission.
// Trả {score, maxScore, comment, totalScore}.
// Thiếu DB -> 503; thiếu Gemini API Key -> 503; lỗi Gemini -> 502.
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getSession } from "../../../../lib/auth";
import { getDb, isDbConfigured } from "../../../../lib/db";
import { exams, rooms, submissions } from "../../../../lib/db/schema";
import {
  callGemini,
  extractJson,
  getGeminiKeyForTeacher,
} from "../../../../lib/gemini";
import { PROMPT_GRADE } from "../../../../lib/ai-prompts";
import { scoreSubmission } from "../../../../lib/scoring";
import type { EssayScores, StudentAnswers } from "../../../../lib/exam-types";
import { checkAiTrial, consumeAiUse } from "../../../../lib/trial";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Chưa đăng nhập. Vui lòng đăng nhập lại." },
      { status: 401 }
    );
  }

  const trialBlock = await checkAiTrial(session.id);
  if (trialBlock) return trialBlock;

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const submissionId = Number(body?.submissionId);
  const questionId =
    typeof body?.questionId === "string" ? body.questionId : "";
  if (!Number.isInteger(submissionId) || submissionId <= 0 || !questionId) {
    return NextResponse.json(
      { error: "Thiếu submissionId hoặc questionId." },
      { status: 400 }
    );
  }

  if (!isDbConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL chưa được cấu hình." },
      { status: 503 }
    );
  }
  let db: ReturnType<typeof getDb>;
  try {
    db = getDb();
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "DATABASE_URL chưa được cấu hình.",
      },
      { status: 503 }
    );
  }

  const rows = await db
    .select({ submission: submissions, exam: exams })
    .from(submissions)
    .innerJoin(rooms, eq(submissions.roomId, rooms.id))
    .innerJoin(exams, eq(rooms.examId, exams.id))
    .where(eq(submissions.id, submissionId))
    .limit(1);
  const row = rows[0];
  if (!row) {
    return NextResponse.json(
      { error: "Không tìm thấy bài nộp." },
      { status: 404 }
    );
  }
  if (row.exam.teacherId !== session.id) {
    return NextResponse.json(
      { error: "Bạn không có quyền chấm bài này." },
      { status: 403 }
    );
  }
  if (!row.submission.submittedAt) {
    return NextResponse.json(
      { error: "Học sinh đang làm bài, chưa nộp nên chưa chấm được." },
      { status: 409 }
    );
  }

  const question = row.exam.parts.essay.find((q) => q.id === questionId);
  if (!question) {
    return NextResponse.json(
      { error: "Không tìm thấy câu tự luận này trong đề." },
      { status: 404 }
    );
  }

  const answers = (row.submission.answers ?? {}) as StudentAnswers;
  const studentAnswer = answers.essay?.[questionId] ?? "";
  const imageUrl = answers.essayImages?.[questionId];
  if (!studentAnswer.trim() && !imageUrl) {
    return NextResponse.json(
      { error: "Học sinh chưa làm câu tự luận này." },
      { status: 400 }
    );
  }
  const answerText = [
    studentAnswer,
    imageUrl ? `(Bài làm dạng ảnh: ${imageUrl})` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const apiKey = await getGeminiKeyForTeacher(session.id);
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Chưa cấu hình Gemini API Key. Vào Cài đặt để nhập key hoặc khai báo biến môi trường GEMINI_API_KEY.",
      },
      { status: 503 }
    );
  }

  const maxScore = question.points || 1;
  let rawText: string;
  try {
    rawText = await callGemini({
      apiKey,
      prompt: PROMPT_GRADE({
        question: question.question,
        rubric: question.rubric,
        maxScore,
        answer: answerText,
      }),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Lỗi khi gọi Gemini." },
      { status: 502 }
    );
  }

  let graded: Record<string, unknown>;
  try {
    graded = extractJson<Record<string, unknown>>(rawText);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "AI trả về không phải JSON hợp lệ",
      },
      { status: 502 }
    );
  }

  let score =
    typeof graded.score === "number"
      ? graded.score
      : Number(graded.score);
  if (!Number.isFinite(score)) score = 0;
  score = Math.min(Math.max(score, 0), maxScore);
  score = Math.round(score * 100) / 100;
  const comment =
    typeof graded.comment === "string" && graded.comment.trim()
      ? graded.comment.trim()
      : "Đã chấm bằng AI.";

  const essayScores: EssayScores = {
    ...(row.submission.essayScores ?? {}),
    [questionId]: score,
  };
  const result = scoreSubmission(
    row.exam.parts,
    answers,
    essayScores,
    Number(row.exam.totalPoints) || 10
  );
  const totalScore = result.scaledTotal ?? result.autoScaled;

  await db
    .update(submissions)
    .set({ essayScores, totalScore: String(totalScore) })
    .where(eq(submissions.id, submissionId));

  const trialUsesLeft = await consumeAiUse(session.id);
  return NextResponse.json({ score, maxScore, comment, totalScore, trialUsesLeft });
}
