// Trộn đề thành nhiều mã đề (101, 102, ...) để in phát cho học sinh.
//
// Mỗi mã là một bản sao ExamParts đã xáo xác định theo seed:
// - Phần I: đảo thứ tự câu + đảo 4 phương án, đáp án đúng đi theo.
// - Phần II: đảo thứ tự câu + đảo thứ tự 4 ý a/b/c/d, đáp án Đúng/Sai
//   đi theo từng ý (khác xáo phòng thi online, ở đó đáp án lưu theo vị
//   trí ý nên không đảo ý; đề in giấy thì đảo ý được vì bảng đáp án
//   in kèm được tính lại từ chính bản đã đảo).
// - Phần III/IV: đảo thứ tự câu.
// Cùng seed -> cùng mã đề, nên xuất Word và in PDF cùng một lượt trộn
// cho ra đúng các mã giống nhau, bảng đáp án khớp từng mã.

import type { ExamParts } from "./exam-types";
import { hashString, shuffleWithSeed } from "./shuffle";

export const VARIANT_COUNTS = [2, 4, 6, 8] as const;

/** Chuẩn hoá số mã đề từ query/body: chỉ nhận 2/4/6/8, còn lại = 1 (không trộn). */
export function normalizeVariantCount(v: unknown): number {
  const n = Math.floor(Number(v));
  return (VARIANT_COUNTS as readonly number[]).includes(n) ? n : 1;
}

/** Mã đề thứ i: 101, 102, 103, ... */
export function variantCode(index: number): string {
  return String(101 + index);
}

function perm(n: number, seed: number): number[] {
  return shuffleWithSeed(
    Array.from({ length: n }, (_, i) => i),
    seed
  );
}

/** Một mã đề đã trộn từ đề gốc theo seed. Không sửa đề gốc. */
export function makeExamVariant(parts: ExamParts, seed: number): ExamParts {
  const out: ExamParts = JSON.parse(JSON.stringify(parts));

  out.mcq = shuffleWithSeed(out.mcq, hashString(`${seed}:v:mcq`));
  for (const q of out.mcq) {
    const p = perm(q.options.length, hashString(`${seed}:v:opt:${q.id}`));
    const oldOptions = [...q.options];
    const oldAnswer = q.answer;
    q.options = p.map((idx) => oldOptions[idx]) as typeof q.options;
    q.answer = p.indexOf(oldAnswer);
  }

  out.tf = shuffleWithSeed(out.tf, hashString(`${seed}:v:tf`));
  for (const q of out.tf) {
    const p = perm(q.statements.length, hashString(`${seed}:v:st:${q.id}`));
    const old = [...q.statements];
    q.statements = p.map((idx) => old[idx]);
  }

  out.short = shuffleWithSeed(out.short, hashString(`${seed}:v:short`));
  out.essay = shuffleWithSeed(out.essay, hashString(`${seed}:v:essay`));
  return out;
}

/** Chữ ký thứ tự câu/phương án để bảo đảm các mã không trùng nhau. */
function variantSignature(parts: ExamParts): string {
  return [
    parts.mcq.map((q) => `${q.id}:${q.answer}`).join(","),
    parts.tf
      .map((q) => `${q.id}:${q.statements.map((s) => (s.answer ? 1 : 0)).join("")}`)
      .join(","),
    parts.short.map((q) => q.id).join(","),
    parts.essay.map((q) => q.id).join(","),
  ].join("|");
}

export interface ExamVariant {
  code: string;
  parts: ExamParts;
}

/**
 * Sinh `count` mã đề khác nhau từ đề gốc. Seed gốc cố định theo đề
 * (vd id + tiêu đề) để xuất Word / in PDF hai lần vẫn ra cùng các mã;
 * giáo viên muốn bộ mã khác thì truyền seed khác (nút "Trộn lại").
 */
export function makeExamVariants(
  parts: ExamParts,
  count: number,
  seedBase: string | number
): ExamVariant[] {
  const n = normalizeVariantCount(count);
  const total = n === 1 ? 1 : n;
  const variants: ExamVariant[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < total; i++) {
    let attempt = 0;
    let variant = makeExamVariant(
      parts,
      hashString(`${seedBase}:variant:${i}:${attempt}`)
    );
    // Đề quá ít câu có thể xáo ra trùng mã trước: thử seed khác vài lần.
    while (seen.has(variantSignature(variant)) && attempt < 20) {
      attempt++;
      variant = makeExamVariant(
        parts,
        hashString(`${seedBase}:variant:${i}:${attempt}`)
      );
    }
    seen.add(variantSignature(variant));
    variants.push({ code: variantCode(i), parts: variant });
  }
  return variants;
}

export interface AnswerKeyRow {
  part: string;
  /** Đáp án từng câu theo thứ tự trong mã đề này. */
  items: string[];
}

const LETTERS = ["A", "B", "C", "D"];

/** Bảng đáp án gọn của một mã đề (Phần I chữ cái, II chuỗi Đ/S, III đáp số). */
export function answerKeyRows(parts: ExamParts): AnswerKeyRow[] {
  const rows: AnswerKeyRow[] = [];
  if (parts.mcq.length)
    rows.push({
      part: "Phần I",
      items: parts.mcq.map((q) => LETTERS[q.answer] ?? "?"),
    });
  if (parts.tf.length)
    rows.push({
      part: "Phần II",
      items: parts.tf.map((q) =>
        q.statements.map((s) => (s.answer ? "Đ" : "S")).join("")
      ),
    });
  if (parts.short.length)
    rows.push({
      part: "Phần III",
      items: parts.short.map((q) => String(q.answer)),
    });
  if (parts.essay.length)
    rows.push({
      part: "Phần IV",
      items: parts.essay.map((q) => `(${q.points ?? 0} điểm)`),
    });
  return rows;
}
