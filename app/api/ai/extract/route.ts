// POST /api/ai/extract — nhận file đề thi (PDF/DOCX/TXT/CSV/MD/ảnh),
// dùng Gemini bóc tách thành ExamParts. Giới hạn file 100MB.
// Thiếu Gemini API Key -> 503; lỗi Gemini -> 502.
import { NextResponse } from "next/server";
import { getSession } from "../../../../lib/auth";
import { extractFileContent } from "../../../../lib/files";
import {
  callGemini,
  extractJson,
  getGeminiKeyForTeacher,
  normalizeExamParts,
} from "../../../../lib/gemini";
import { PROMPT_EXTRACT } from "../../../../lib/ai-prompts";
import { checkAiTrial, consumeAiUse } from "../../../../lib/trial";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB
const MAX_TEXT_CHARS = 150_000;

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Chưa đăng nhập. Vui lòng đăng nhập lại." },
      { status: 401 }
    );
  }

  const form = await req.formData().catch(() => null);
  const trialBlock = await checkAiTrial(session.id);
  if (trialBlock) return trialBlock;
  if (!form) {
    return NextResponse.json(
      { error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json(
      { error: "Chưa chọn file hoặc file rỗng." },
      { status: 400 }
    );
  }
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json(
      { error: "File vượt quá giới hạn 100MB." },
      { status: 413 }
    );
  }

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

  let content;
  try {
    content = await extractFileContent(file);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Không đọc được nội dung file.",
      },
      { status: 400 }
    );
  }

  let prompt = PROMPT_EXTRACT;
  let images: { mimeType: string; base64: string }[] | undefined;
  if (content.kind === "image" || content.kind === "pdf") {
    images = [
      {
        mimeType: content.kind === "pdf" ? "application/pdf" : content.mimeType,
        base64: content.base64,
      },
    ];
    prompt +=
      content.kind === "pdf"
        ? "\n\nĐề thi nằm trong file PDF đính kèm (bản scan). Hãy đọc kỹ và bóc tách."
        : "\n\nĐề thi nằm trong ảnh đính kèm. Hãy đọc kỹ toàn bộ ảnh và bóc tách.";
  } else {
    const text =
      content.text.length > MAX_TEXT_CHARS
        ? content.text.slice(0, MAX_TEXT_CHARS)
        : content.text;
    if (!text.trim()) {
      return NextResponse.json(
        {
          error:
            "Không trích xuất được chữ từ file này. Thử dùng file PDF/ảnh rõ hơn.",
        },
        { status: 400 }
      );
    }
    prompt += `\n\n---\nNỘI DUNG ĐỀ THI:\n${text}`;
  }

  // Một lần gọi + phân tích. Trả null nếu AI trả JSON nhưng 0 câu hỏi
  // (xảy ra khi đầu ra bị cắt cụt rồi được "vá" thành parts rỗng, hoặc
  // model bỏ cuộc vì chữ trích từ PDF quá rối) — không bao giờ coi đó
  // là thành công.
  async function attempt(
    promptText: string,
    models: string[]
  ): Promise<Record<string, unknown> | null> {
    const rawText = await callGemini({
      apiKey: apiKey as string,
      prompt: promptText,
      images,
      jsonMode: true,
      fast: true,
      maxOutputTokens: 16384,
      models,
    });
    const parsed = extractJson<Record<string, unknown>>(rawText);
    const p = normalizeExamParts(parsed);
    const total = p.mcq.length + p.tf.length + p.short.length + p.essay.length;
    return total > 0 ? parsed : null;
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    // Model Lite trước cho nhanh (tác vụ sắp xếp cấu trúc), lỗi/quá tải
    // tự chuyển các model Flash mạnh hơn; fast: chờ dự phòng ngắn.
    parsed = await attempt(prompt, [
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "gemini-3.5-flash",
      "gemini-3.6-flash",
      "gemini-3.7-flash",
    ]);
    if (!parsed) {
      // Thử lại một lần bằng model mạnh + nhắc rõ không được để trống.
      parsed = await attempt(
        prompt +
          "\n\nLƯU Ý QUAN TRỌNG: Lần trả lời trước bị rỗng (0 câu hỏi). Nội dung đề ở trên CHẮC CHẮN có câu hỏi. Hãy bóc tách TOÀN BỘ câu hỏi vào parts.mcq / parts.tf / parts.short / parts.essay, tuyệt đối không để các mảng trống.",
        ["gemini-3.8-flash", "gemini-3.5-flash", "gemini-3.7-flash"]
      );
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Lỗi khi gọi Gemini." },
      { status: 502 }
    );
  }
  if (!parsed) {
    return NextResponse.json(
      {
        error:
          "AI chưa bóc tách được câu hỏi nào từ file này (đã thử lại 1 lần). Thầy thử lại sau ít phút, hoặc gửi file Word gốc — Word đọc công thức MathType chính xác hơn PDF.",
      },
      { status: 502 }
    );
  }

  const parts = normalizeExamParts(parsed);
  const title =
    typeof parsed.title === "string" && parsed.title.trim()
      ? parsed.title.trim()
      : undefined;
  const subject =
    typeof parsed.subject === "string" && parsed.subject.trim()
      ? parsed.subject.trim()
      : undefined;
  const grade =
    typeof parsed.grade === "string" && parsed.grade.trim()
      ? parsed.grade.trim()
      : undefined;

  const trialUsesLeft = await consumeAiUse(session.id);
  return NextResponse.json({ title, subject, grade, parts, trialUsesLeft });
}
