// Xáo đề thi một cách xác định (deterministic) theo seed.
//
// Mục đích: cùng một seed thì thứ tự câu hỏi / đáp án xáo ra giống hệt nhau
// ở cả lúc phát đề (GET exam) và lúc chấm (POST submit), nên server có thể
// "gỡ xáo" đáp án học sinh nộp về đúng thứ tự gốc rồi chấm bằng
// scoreSubmission() trên đề gốc.
//
// Quy ước seed: mỗi học sinh có seed riêng = hash(`${room.code}:${tên}`),
// tính ở cả hai route bằng cùng một cách chuẩn hoá tên (trim).
// Mỗi phép xáo dùng seed con suy ra từ (seed + hậu tố riêng) để việc xáo
// từng câu hỏi / từng nhóm đáp án độc lập nhau — nhờ đó hàm gỡ xáo có thể
// tính lại từng hoán vị mà không cần chạy lại toàn bộ luồng ngẫu nhiên.

import type { ExamParts, StudentAnswers } from "./exam-types";

/** Băm FNV-1a 32-bit: chuỗi -> số nguyên không dấu. */
export function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** PRNG mulberry32: seed số -> hàm random() trả về [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Xáo Fisher–Yates xác định: cùng mảng đầu vào + cùng seed -> cùng thứ tự.
 * Không sửa mảng gốc, trả về mảng mới.
 */
export function shuffleWithSeed<T>(arr: readonly T[], seed: number): T[] {
  const out = [...arr];
  const rand = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** Hoán vị của [0..n-1] theo seed (dùng để xáo / gỡ xáo đáp án). */
function permutation(n: number, seed: number): number[] {
  return shuffleWithSeed(
    Array.from({ length: n }, (_, i) => i),
    seed
  );
}

/** Seed con cho thứ tự câu hỏi của một phần. */
function questionSeed(seed: number, part: string): number {
  return hashString(`${seed}:q:${part}`);
}

/** Seed con cho thứ tự đáp án của một câu trắc nghiệm. */
function optionSeed(seed: number, questionId: string): number {
  return hashString(`${seed}:opt:${questionId}`);
}

/**
 * Trả về bản sao ExamParts đã xáo theo seed.
 * - shuffleQuestions: đảo thứ tự câu hỏi trong từng phần (I, II, III, IV).
 * - shuffleAnswers: đảo thứ tự 4 đáp án của câu trắc nghiệm, đồng thời đảo
 *   luôn chỉ số đáp án đúng (q.answer) cho khớp với thứ tự mới.
 * Câu Đúng/Sai không đảo thứ tự các ý (đáp án học sinh lưu theo vị trí ý).
 */
export function shuffleExamParts(
  parts: ExamParts,
  seed: number,
  shuffleQuestions: boolean,
  shuffleAnswers: boolean
): ExamParts {
  // Deep-copy để không sửa đề gốc (parts là JSON thuần).
  const out: ExamParts = JSON.parse(JSON.stringify(parts));

  if (shuffleQuestions) {
    out.mcq = shuffleWithSeed(out.mcq, questionSeed(seed, "mcq"));
    out.tf = shuffleWithSeed(out.tf, questionSeed(seed, "tf"));
    out.short = shuffleWithSeed(out.short, questionSeed(seed, "short"));
    out.essay = shuffleWithSeed(out.essay, questionSeed(seed, "essay"));
  }

  if (shuffleAnswers) {
    for (const q of out.mcq) {
      const perm = permutation(q.options.length, optionSeed(seed, q.id));
      const oldOptions = [...q.options];
      const oldAnswer = q.answer;
      q.options = perm.map(
        (idx) => oldOptions[idx]
      ) as [string, string, string, string];
      q.answer = perm.indexOf(oldAnswer);
    }
  }

  return out;
}

/**
 * "Gỡ xáo" đáp án học sinh (đang ở khung đề đã xáo) về khung đề gốc.
 * - Trắc nghiệm: chỉ số đáp án đã chọn trong thứ tự đã xáo -> chỉ số trong
 *   thứ tự gốc, nhờ tính lại đúng hoán vị đã dùng khi phát đề.
 * - Đúng/Sai, trả lời ngắn, tự luận: lưu theo id câu nên không phụ thuộc
 *   thứ tự câu hỏi, giữ nguyên.
 * Trả về bản sao StudentAnswers mới; không sửa đối số đầu vào.
 */
export function unshuffleStudentAnswers(
  originalParts: ExamParts,
  answers: StudentAnswers,
  seed: number,
  shuffleQuestions: boolean,
  shuffleAnswers: boolean
): StudentAnswers {
  void shuffleQuestions; // Thứ tự câu hỏi không ảnh hưởng đáp án (lưu theo id).
  const out: StudentAnswers = JSON.parse(JSON.stringify(answers ?? {}));

  if (shuffleAnswers && answers.mcq) {
    const fixed: Record<string, number> = {};
    for (const q of originalParts.mcq) {
      const chosen = answers.mcq[q.id];
      if (typeof chosen !== "number") continue;
      const perm = permutation(q.options.length, optionSeed(seed, q.id));
      const originalIndex = perm[chosen];
      if (typeof originalIndex === "number") fixed[q.id] = originalIndex;
    }
    out.mcq = fixed;
  }

  return out;
}
