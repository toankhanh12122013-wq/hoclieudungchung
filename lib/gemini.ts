// Tích hợp Gemini AI: gọi model, bóc JSON, lấy API key của giáo viên,
// và chuẩn hoá output AI về đúng hình dạng ExamParts (lib/exam-types.ts).
// KHÔNG bao giờ log apiKey hay đưa key vào thông báo lỗi.

import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "./db";
import { teachers } from "./db/schema";
import { newId, normalizeTfScoring, stripOptionLabel, stripQuestionPrefix, stripStatementLabel, type ExamParts } from "./exam-types";
import { closeTruncatedJson, repairJsonText } from "./json-repair";

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
// Model dự phòng khi model chính quá tải (503) hoặc hết quota tạm thời (429).
const FALLBACK_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.7-flash",
].filter((m) => m !== GEMINI_MODEL);

function geminiUrl(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface GeminiImageInput {
  mimeType: string;
  base64: string;
}

export interface CallGeminiOptions {
  apiKey: string;
  prompt: string;
  images?: GeminiImageInput[];
  /** true -> yêu cầu Gemini trả JSON thuần (tự escape LaTeX đúng). */
  jsonMode?: boolean;
  /** Danh sách model thử theo thứ tự (mặc định model chính + dự phòng). */
  models?: string[];
  maxOutputTokens?: number;
  /** Tác vụ tương tác cần nhanh: chờ dự phòng ngắn hơn, hạn chế "suy nghĩ". */
  fast?: boolean;
}

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string }[] };
  }[];
}

/**
 * Gọi Gemini generateContent. Trả về text của candidate đầu tiên.
 * Ném Error với thông báo rõ ràng (không chứa apiKey) khi HTTP lỗi.
 */
export async function callGemini({
  apiKey,
  prompt,
  images,
  jsonMode,
  models: modelOverride,
  maxOutputTokens,
  fast,
}: CallGeminiOptions): Promise<string> {
  const parts: Record<string, unknown>[] = [{ text: prompt }];
  for (const img of images ?? []) {
    parts.push({
      inlineData: { mimeType: img.mimeType, data: img.base64 },
    });
  }

  // fast: thinkingBudget thấp cho tác vụ sắp xếp cấu trúc (không cần suy
  // luận dài). Nếu model không nhận trường này (400) sẽ tự bỏ và thử lại.
  let useThinkingCap = !!fast;
  const buildBody = () =>
    JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.2,
        ...(maxOutputTokens ? { maxOutputTokens } : {}),
        ...(useThinkingCap
          ? { thinkingConfig: { thinkingBudget: 512 } }
          : {}),
        ...(jsonMode ? { responseMimeType: "application/json" } : {}),
      },
    });
  let body = buildBody();

  // Thử model chính, quá tải (503) hoặc hết quota tạm thời (429) thì
  // chờ ngắn rồi chuyển sang model dự phòng, thay vì báo lỗi ngay.
  const baseModels = modelOverride?.length ? modelOverride : [GEMINI_MODEL, ...FALLBACK_MODELS];
  // Hai vòng thử: vòng 1 qua các model, chờ 15 giây rồi vòng 2,
  // vì quá tải 503 thường hết sau vài chục giây.
  const models = [...baseModels, ...baseModels];
  let res: Response | null = null;
  let lastStatus = 0;
  for (let i = 0; i < models.length; i++) {
    if (i === baseModels.length) await sleep(fast ? 8000 : 15000);
    else if (i > 0) await sleep(fast ? 2000 : 4000);
    try {
      res = await fetch(geminiUrl(models[i]), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body,
      });
    } catch (err) {
      if (i === models.length - 1) {
        throw new Error(
          `Không kết nối được tới Gemini: ${
            err instanceof Error ? err.message : "lỗi mạng"
          }`
        );
      }
      continue;
    }
    if (res.ok) break;
    lastStatus = res.status;
    if (res.status === 400 && useThinkingCap) {
      useThinkingCap = false;
      body = buildBody();
      i--;
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "Gemini API Key không đúng hoặc không có quyền. Kiểm tra lại key trong Cài đặt."
      );
    }
    if (res.status !== 503 && res.status !== 429 && res.status < 500) {
      break;
    }
    // 503/429/5xx: thử model tiếp theo.
    res = null;
  }

  if (!res || !res.ok) {
    if (lastStatus === 503 || lastStatus >= 500) {
      throw new Error(
        "Model Gemini đang quá tải tạm thời (503), app đã thử cả model dự phòng mà chưa được. Thầy chờ vài phút rồi bấm lại nhé."
      );
    }
    if (lastStatus === 429) {
      throw new Error(
        "Gemini đã hết quota (429). Thử lại sau ít phút hoặc dùng API Key khác."
      );
    }
    throw new Error(`Gemini trả lỗi HTTP ${lastStatus}. Thử lại sau ít phút.`);
  }

  const data = (await res.json()) as GeminiResponse;
  const text =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("") ?? "";
  if (!text.trim()) {
    throw new Error("Gemini không trả về nội dung.");
  }
  return text;
}

/**
 * Bóc JSON từ text AI trả về (chịu được ```json ... ``` và chữ thừa xung quanh).
 * Lỗi thì ném Error "AI trả về không phải JSON hợp lệ".
 */
export function extractJson<T>(text: string): T {
  const candidates: string[] = [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) candidates.push(fenced[1].trim());
  candidates.push(text.trim());
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));

  for (const candidate of candidates) {
    try {
      return JSON.parse(repairJsonText(candidate)) as T;
    } catch {
      try {
        return JSON.parse(closeTruncatedJson(repairJsonText(candidate))) as T;
      } catch {
        // Thử ứng viên tiếp theo.
      }
    }
  }
  throw new Error("AI trả về không phải JSON hợp lệ");
}

/**
 * Lấy Gemini API Key cho giáo viên: ưu tiên key riêng lưu trong
 * teachers.geminiApiKey, sau đó key chung GEMINI_API_KEY, nếu vẫn trống trả null.
 * DB chưa cấu hình hoặc lỗi thì lặng lẽ dùng key chung (không để lộ key trong lỗi).
 */
export async function getGeminiKeyForTeacher(
  teacherId: number
): Promise<string | null> {
  const envKey = process.env.GEMINI_API_KEY?.trim() || null;
  if (!isDbConfigured()) return envKey;
  try {
    const db = getDb();
    const rows = await db
      .select({ key: teachers.geminiApiKey })
      .from(teachers)
      .where(eq(teachers.id, teacherId))
      .limit(1);
    const saved = rows[0]?.key?.trim();
    if (saved) return saved;
  } catch {
    // DB lỗi: dùng key chung nếu có.
  }
  return envKey;
}

// ---------------------------------------------------------------------------
// Chuẩn hoá output AI về ExamParts hợp lệ.
// Mọi JSON Gemini trả về đều phải qua đây trước khi trả về client:
// bù field thiếu bằng mặc định, bỏ câu rỗng, đảm bảo MCQ đủ 4 đáp án,
// Đ/S đủ 4 ý, answer hợp lệ.
// ---------------------------------------------------------------------------

function asString(v: unknown): string {
  if (typeof v === "string") return v;
  if (v == null) return "";
  return String(v);
}

function asPositiveNumber(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function asBool(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (["đúng", "dung", "true", "1", "d", "đ"].includes(s)) return true;
    if (["sai", "false", "0", "s"].includes(s)) return false;
  }
  if (typeof v === "number") return v !== 0;
  return false;
}

export function normalizeExamParts(raw: unknown): ExamParts {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const partsRaw =
    obj.parts && typeof obj.parts === "object"
      ? (obj.parts as Record<string, unknown>)
      : obj;

  const parts: ExamParts = { mcq: [], tf: [], short: [], essay: [] };

  // Phần I — Trắc nghiệm nhiều lựa chọn.
  if (Array.isArray(partsRaw.mcq)) {
    for (const item of partsRaw.mcq) {
      if (!item || typeof item !== "object") continue;
      const q = item as Record<string, unknown>;
      const question = stripQuestionPrefix(asString(q.question).trim());
      if (!question) continue;
      const optsRaw = Array.isArray(q.options)
        ? q.options.map((o) => stripOptionLabel(asString(o).trim()))
        : [];
      const options: [string, string, string, string] = ["", "", "", ""];
      for (let i = 0; i < 4; i++) options[i] = optsRaw[i] ?? "";
      let answer =
        typeof q.answer === "number" ? q.answer : Number(q.answer);
      if (!Number.isInteger(answer) || answer < 0 || answer > 3) answer = 0;
      if (!options[answer]) {
        const firstFilled = options.findIndex((o) => o !== "");
        if (firstFilled >= 0) answer = firstFilled;
      }
      parts.mcq.push({
        id: asString(q.id) || newId(),
        question,
        options,
        answer,
        points: asPositiveNumber(q.points, 0.25),
        ...(asString(q.explanation).trim() ? { explanation: asString(q.explanation).trim() } : {}),
      });
    }
  }

  // Phần II — Đúng/Sai: đúng 4 ý.
  if (Array.isArray(partsRaw.tf)) {
    for (const item of partsRaw.tf) {
      if (!item || typeof item !== "object") continue;
      const q = item as Record<string, unknown>;
      const question = stripQuestionPrefix(asString(q.question).trim());
      if (!question) continue;
      const stmtsRaw = Array.isArray(q.statements) ? q.statements : [];
      const statements = stmtsRaw.slice(0, 4).map((s) => {
        if (!s || typeof s !== "object") return { text: "", answer: false };
        const st = s as Record<string, unknown>;
        return { text: stripStatementLabel(asString(st.text).trim()), answer: asBool(st.answer) };
      });
      while (statements.length < 4) {
        statements.push({ text: "", answer: false });
      }
      parts.tf.push({
        id: asString(q.id) || newId(),
        question,
        statements,
        pointsPerStatement: asPositiveNumber(q.pointsPerStatement, 0.25),
        ...(asString(q.explanation).trim() ? { explanation: asString(q.explanation).trim() } : {}),
      });
    }
  }

  // Phần III — Trả lời ngắn.
  if (Array.isArray(partsRaw.short)) {
    for (const item of partsRaw.short) {
      if (!item || typeof item !== "object") continue;
      const q = item as Record<string, unknown>;
      const question = stripQuestionPrefix(asString(q.question).trim());
      if (!question) continue;
      parts.short.push({
        id: asString(q.id) || newId(),
        question,
        answer: asString(q.answer).trim(),
        points: asPositiveNumber(q.points, 0.5),
        ...(asString(q.explanation).trim() ? { explanation: asString(q.explanation).trim() } : {}),
      });
    }
  }

  // Phần IV — Tự luận.
  if (Array.isArray(partsRaw.essay)) {
    for (const item of partsRaw.essay) {
      if (!item || typeof item !== "object") continue;
      const q = item as Record<string, unknown>;
      const question = stripQuestionPrefix(asString(q.question).trim());
      if (!question) continue;
      const rubric = asString(q.rubric).trim();
      parts.essay.push({
        id: asString(q.id) || newId(),
        question,
        ...(rubric ? { rubric } : {}),
        ...(asString(q.explanation).trim() ? { explanation: asString(q.explanation).trim() } : {}),
        points: asPositiveNumber(q.points, 1),
      });
    }
  }

  const tfScoring = normalizeTfScoring(partsRaw.tfScoring ?? obj.tfScoring);
  if (tfScoring) parts.tfScoring = tfScoring;

  return parts;
}
