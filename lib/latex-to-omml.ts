// Chuyển công thức LaTeX thành công thức Equation thật của Word (OMML).
//
// Dùng hàm `latexToMath` có sẵn của docx 9.x (gói `docx/math`): nó đọc
// LaTeX kiểu MathJax/KaTeX (phân số, căn, lũy thừa, tích phân, tổng,
// giới hạn, hàm sin/cos/log, ma trận, \mathbb, \text, chữ Hy Lạp, dấu
// vectơ...) và trả về các thành phần OMML (<m:oMath>) mà Word hiển thị
// và cho sửa như công thức gõ tay. Không cần thêm thư viện nào khác.
//
// Nguyên tắc an toàn:
// - Mọi đoạn $...$ / $$...$$ / \(...\) / \[...\] đều thử chuyển; nếu
//   `latexToMath` ném lỗi (lệnh lạ, thiếu dấu }) thì GIỮ NGUYÊN chuỗi
//   LaTeX gốc dưới dạng văn bản thường — không bao giờ làm mất câu hỏi,
//   không bao giờ ném lỗi ra ngoài, không bao giờ ra kết quả rỗng.
// - Đoạn không có dấu $ thì đi qua như văn bản thường, không đổi gì.

import { Math, TextRun } from "docx";
import type { ParagraphChild } from "docx";
import { latexToMath } from "docx/math";

export const MATH_FONT = "Times New Roman";
// docx tính cỡ chữ bằng nửa point: 13pt = 26.
export const MATH_SIZE = 26;

export interface MathSegment {
  type: "text" | "math";
  /** Nội dung: với math là LaTeX bên trong dấu $ (không kèm $). */
  value: string;
  /** Chuỗi gốc đầy đủ (kèm dấu $) — dùng khi fallback về văn bản. */
  raw: string;
}

/**
 * Tách văn bản thành các đoạn chữ thường và đoạn công thức $...$.
 * Hỗ trợ $...$, $$...$$, \(...\), \[...\]. Dấu $ không đóng, hoặc
 * \$ (đô-la thoát), được coi là chữ thường.
 */
export function splitMathSegments(text: string): MathSegment[] {
  const out: MathSegment[] = [];
  let buf = "";
  let i = 0;
  const n = text.length;
  const flushText = () => {
    if (buf) {
      out.push({ type: "text", value: buf, raw: buf });
      buf = "";
    }
  };
  while (i < n) {
    const ch = text[i];
    // \$ -> đô-la chữ thường.
    if (ch === "\\" && i + 1 < n && text[i + 1] === "$") {
      buf += "$";
      i += 2;
      continue;
    }
    // \(...\) và \[...\]
    if (ch === "\\" && i + 1 < n && (text[i + 1] === "(" || text[i + 1] === "[")) {
      const close = text[i + 1] === "(" ? "\\)" : "\\]";
      const end = text.indexOf(close, i + 2);
      if (end === -1) {
        buf += text.slice(i);
        break;
      }
      flushText();
      out.push({
        type: "math",
        value: text.slice(i + 2, end),
        raw: text.slice(i, end + 2),
      });
      i = end + 2;
      continue;
    }
    if (ch === "$") {
      const display = text[i + 1] === "$";
      const openLen = display ? 2 : 1;
      const close = display ? "$$" : "$";
      const end = text.indexOf(close, i + openLen);
      if (end === -1) {
        // Không có dấu đóng -> coi phần còn lại là chữ thường.
        buf += text.slice(i);
        break;
      }
      flushText();
      out.push({
        type: "math",
        value: text.slice(i + openLen, end),
        raw: text.slice(i, end + openLen),
      });
      i = end + openLen;
      continue;
    }
    buf += ch;
    i++;
  }
  flushText();
  return out;
}

/**
 * Chuyển một chuỗi LaTeX (không kèm dấu $) thành các thành phần OMML.
 * Trả null khi chuỗi rỗng hoặc không parse được — phía gọi sẽ giữ
 * nguyên chuỗi LaTeX gốc dưới dạng văn bản thường.
 */
export function latexToMathOrNull(
  latex: string
): ReturnType<typeof latexToMath> | null {
  // Chuẩn hoá nhẹ cho đẹp trong đoạn văn: \dfrac/\tfrac thành \frac
  // (Word tự co giãn theo ngữ cảnh, tránh phân số cao làm giãn dòng),
  // bỏ \displaystyle (không có nghĩa trong Equation nội dòng).
  const inner = latex
    .trim()
    .replace(/\\[dt]frac\b/g, "\\frac")
    .replace(/\\displaystyle\b/g, "");
  if (!inner) return null;
  try {
    const comps = latexToMath(inner);
    return comps.length > 0 ? comps : null;
  } catch {
    return null;
  }
}

export interface RichTextOptions {
  bold?: boolean;
  italic?: boolean;
  font?: string;
  /** Cỡ chữ theo đơn vị nửa point của docx (26 = 13pt). */
  size?: number;
  /**
   * Xuất MathType trực tiếp: phía gọi nhận LaTeX của từng công thức,
   * nếu sinh được đối tượng MathType thì trả chuỗi giữ chỗ (placeholder)
   * để chèn vào văn bản — sau khi đóng gói .docx, phía gọi thay chuỗi
   * giữ chỗ bằng <w:object> MathType thật. Trả null -> quay về Equation
   * (OMML) như cũ. Không bao giờ để công thức biến mất.
   */
  mathPlaceholder?: (latex: string) => string | null;
}

/**
 * Chuyển văn bản (có thể chứa $...$) thành danh sách con của Paragraph:
 * đoạn chữ thường -> TextRun, đoạn công thức -> Math (<m:oMath>) thật
 * của Word; đoạn công thức không parse được -> TextRun giữ nguyên chuỗi
 * LaTeX gốc. Không bao giờ ném lỗi.
 */
export function richChildren(
  text: string,
  opts?: RichTextOptions
): ParagraphChild[] {
  const font = opts?.font ?? MATH_FONT;
  const size = opts?.size ?? MATH_SIZE;
  const bold = opts?.bold ?? false;
  const italics = opts?.italic ?? false;
  const out: ParagraphChild[] = [];
  for (const seg of splitMathSegments(text ?? "")) {
    if (seg.type === "text") {
      out.push(new TextRun({ text: seg.value, font, size, bold, italics }));
    } else {
      const placeholder = opts?.mathPlaceholder?.(seg.value);
      if (placeholder) {
        out.push(new TextRun({ text: placeholder, font, size, bold, italics }));
        continue;
      }
      const comps = latexToMathOrNull(seg.value);
      if (comps) {
        out.push(new Math({ children: comps }));
      } else {
        out.push(new TextRun({ text: seg.raw, font, size, bold, italics }));
      }
    }
  }
  if (out.length === 0) {
    out.push(new TextRun({ text: "", font, size, bold, italics }));
  }
  return out;
}
