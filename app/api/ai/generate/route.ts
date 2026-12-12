// POST /api/ai/generate — sinh đề thi mới theo mô tả bằng Gemini.
// Body JSON: {description, subject, grade, difficulty, durationMinutes,
//   mcqCount, tfCount}. Trả {title, parts}.
// Nếu AI trả thiếu câu trả lời ngắn / tự luận thì gọi thêm một lượt chỉ
// để bổ sung đúng phần thiếu. Thiếu Gemini API Key -> 503; lỗi Gemini -> 502.
import { NextResponse } from "next/server";
import { getSession } from "../../../../lib/auth";
import {
  callGemini,
  extractJson,
  getGeminiKeyForTeacher,
  normalizeExamParts,
} from "../../../../lib/gemini";
import { PROMPT_GENERATE } from "../../../../lib/ai-prompts";
import type { ExamParts } from "../../../../lib/exam-types";
import { checkAiTrial, consumeAiUse } from "../../../../lib/trial";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SHORT_COUNT = 3;
const ESSAY_COUNT = 2;

function asInt(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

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
  if (
    !body ||
    typeof body.description !== "string" ||
    !body.description.trim()
  ) {
    return NextResponse.json(
      { error: "Thiếu mô tả đề cần sinh (description)." },
      { status: 400 }
    );
  }

  const description = body.description.trim();
  const subject =
    typeof body.subject === "string" && body.subject.trim()
      ? body.subject.trim()
      : "Toán";
  const grade =
    typeof body.grade === "string" && body.grade.trim()
      ? body.grade.trim()
      : "12";
  const difficulty =
    typeof body.difficulty === "string" && body.difficulty.trim()
      ? body.difficulty.trim()
      : "Trung bình";
  const durationMinutes = asInt(body.durationMinutes, 45);
  const mcqCount = Math.min(asInt(body.mcqCount, 12), 30);
  const tfCount = Math.min(asInt(body.tfCount, 4), 10);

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

  const prompt = PROMPT_GENERATE({
    description,
    subject,
    grade,
    difficulty,
    durationMinutes,
    mcqCount,
    tfCount,
    shortCount: SHORT_COUNT,
    essayCount: ESSAY_COUNT,
  });

  let rawText: string;
  try {
    rawText = await callGemini({ apiKey, prompt, jsonMode: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Lỗi khi gọi Gemini." },
      { status: 502 }
    );
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = extractJson<Record<string, unknown>>(rawText);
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

  const parts: ExamParts = normalizeExamParts(parsed);

  // Bổ sung Phần III / Phần IV nếu AI trả thiếu (chỉ gọi thêm một lượt).
  const missingShort = Math.max(0, SHORT_COUNT - parts.short.length);
  const missingEssay = Math.max(0, ESSAY_COUNT - parts.essay.length);
  if (missingShort > 0 || missingEssay > 0) {
    try {
      const followUp =
        `Đề thi môn ${subject}, khối lớp ${grade}, độ khó ${difficulty}, ` +
        `chủ đề: ${description}. ` +
        `Hãy bổ sung thêm câu hỏi cho đề này, trả về CHỈ JSON hợp lệ dạng ` +
        `{"parts": {"short": [{"question": "...", "answer": "Đáp số đúng", "points": 0.5}], ` +
        `"essay": [{"question": "...", "rubric": "Hướng dẫn chấm", "points": 1}]}} ` +
        `với đúng ${missingShort} câu trả lời ngắn và ${missingEssay} câu tự luận. ` +
        `Công thức Toán viết dạng LaTeX trong $...$. Không thêm giải thích ngoài JSON.`;
      const raw2 = await callGemini({ apiKey, prompt: followUp, jsonMode: true });
      const parsed2 = extractJson<Record<string, unknown>>(raw2);
      const extra = normalizeExamParts(parsed2);
      parts.short.push(...extra.short.slice(0, missingShort));
      parts.essay.push(...extra.essay.slice(0, missingEssay));
    } catch {
      // Giữ nguyên phần đã sinh được, không làm hỏng cả đề.
    }
  }

  const title =
    typeof parsed.title === "string" && parsed.title.trim()
      ? parsed.title.trim()
      : `Đề ${subject} ${grade} — ${difficulty}`;

  const trialUsesLeft = await consumeAiUse(session.id);
  return NextResponse.json({ title, parts, trialUsesLeft });
}
