// Trích xuất nội dung file đề thi: PDF / DOCX / TXT / CSV / MD -> text,
// ảnh (JPG/PNG/WebP/BMP) -> base64 để gửi kèm cho Gemini.
// pdf-parse không kèm type (xem lib/pdf-parse.d.ts), và file index.js của
// nó chạy code test khi được load làm module chính (lỗi trong Next.js),
// nên import thẳng core lib "pdf-parse/lib/pdf-parse.js" thay vì "pdf-parse".

import mammoth from "mammoth";
import pdfParse from "pdf-parse/lib/pdf-parse.js";

export type ExtractedFileContent =
  | { kind: "text"; text: string }
  | { kind: "image"; mimeType: string; base64: string }
  // PDF scan (không có lớp chữ): gửi nguyên file cho Gemini đọc bằng vision.
  | { kind: "pdf"; base64: string };

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "bmp"]);
const TEXT_EXTS = new Set(["txt", "csv", "md"]);

export function getFileExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

/**
 * Đọc file thành text (PDF/DOCX/TXT/CSV/MD) hoặc base64 (ảnh).
 * Loại file khác ném Error với thông báo rõ ràng.
 */
export async function extractFileContent(
  file: File
): Promise<ExtractedFileContent> {
  const ext = getFileExt(file.name);
  const buffer = Buffer.from(await file.arrayBuffer());

  if (IMAGE_EXTS.has(ext)) {
    const mimeType =
      file.type || `image/${ext === "jpg" ? "jpeg" : ext}`;
    return { kind: "image", mimeType, base64: buffer.toString("base64") };
  }

  if (ext === "pdf") {
    // PDF có lớp chữ: trích chữ cục bộ rồi gửi TEXT cho Gemini sắp xếp —
    // nhanh hơn nhiều so với gửi nguyên PDF (ít token đầu vào, không phải
    // "đọc ảnh" từng trang). Đánh đổi: công thức trong lớp chữ có thể mất
    // định dạng LaTeX đẹp, AI phải khôi phục từ ký tự thô; hình vẽ không
    // qua được đường này (AI vẽ lại TikZ từ mô tả trong đề).
    const data = (await pdfParse(buffer).catch(() => ({ text: "" }))) as {
      text?: string;
    };
    const text = (data.text ?? "").trim();
    if (text.length >= 300) return { kind: "text", text };
    // Chữ quá ít -> PDF scan/ảnh: gửi nguyên file cho Gemini vision.
    if (buffer.length > 18 * 1024 * 1024) {
      throw new Error(
        "PDF này là bản scan và lớn hơn 18MB nên AI không đọc trực tiếp được. Thầy nén nhỏ lại hoặc tách trang rồi thử lại."
      );
    }
    return { kind: "pdf", base64: buffer.toString("base64") };
  }

  if (ext === "docx") {
    // Đọc cục bộ bằng bộ đọc MathType/OMML (lib/docx-math.ts) để công
    // thức MathType thành LaTeX $...$; lỗi/rỗng thì dự phòng mammoth.
    try {
      const { extractDocxWithMath } = await import("./docx-math");
      const result = await extractDocxWithMath(buffer);
      if (result.text.trim()) return { kind: "text", text: result.text.trim() };
    } catch { /* dự phòng bên dưới */ }
    const result = await mammoth.extractRawText({ buffer });
    return { kind: "text", text: result.value.trim() };
  }

  if (TEXT_EXTS.has(ext)) {
    return { kind: "text", text: buffer.toString("utf8") };
  }

  throw new Error(
    `Định dạng file .${ext || "?"} chưa được hỗ trợ. Hỗ trợ: PDF, DOCX, TXT, CSV, MD và ảnh (JPG, PNG, WebP, BMP).`
  );
}
