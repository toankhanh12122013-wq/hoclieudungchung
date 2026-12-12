// Xuất đề thi ra file .docx (Word) bằng thư viện `docx`.
//
// CÔNG THỨC TOÁN — MathType thật (OLE Equation.DSMT4), dự phòng Equation:
// Mọi đoạn $...$ / $$...$$ trong câu hỏi, đáp án, ý đúng/sai, lời giải
// được sinh thành đối tượng MathType thật (lib/mathtype-write.ts) để
// giáo viên nhấp đúp sửa bằng MathType như file đề vẫn làm. Công thức
// nào ngoài tập con MathType writer hỗ trợ thì tự quay về Equation thật
// của Word (OMML, lib/latex-to-omml.ts); đoạn nào cả hai đều không parse
// được thì GIỮ NGUYÊN chuỗi LaTeX dạng văn bản — không bao giờ mất nội
// dung, không bao giờ xuất OLE hỏng. Cách làm: khi dựng văn bản, công
// thức MathType được ghi bằng chuỗi giữ chỗ; sau khi `docx` đóng gói,
// injectMathTypeObjects() thay chuỗi giữ chỗ bằng <w:object> và thêm
// embeddings/media/rels/content-types vào gói .docx. Nếu khâu chèn lỗi,
// toàn bộ file được dựng lại chỉ với Equation như trước.
// HÌNH VẼ — khối mã TikZ trong câu hỏi KHÔNG được đổ mã thô vào file
// Word (lỗi thực tế: bảng biến thiên hiện nguyên mã \begin{tikzpicture}):
// bảng biến thiên/xét dấu thành bảng Word thật, đồ thị/hình đơn giản
// thành ảnh PNG vẽ từ SVG (sharp), hình phức tạp còn lại thành dòng
// ghi chú "[Hình vẽ — xem hình trong bản đề trên web]".

import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  LineRuleType,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { ExamParts } from "./exam-types";
import {
  formatVnNumber,
  stripOptionLabel,
  stripQuestionPrefix,
  stripStatementLabel,
  tfScoringLabel,
} from "./exam-types";
import { richChildren } from "./latex-to-omml";
import { ensureFigureFont } from "./figure-font";
import {
  buildMathTypeFormula,
  buildPreviewSvg,
  type FormulaLayout,
} from "./mathtype-write";
import {
  parseTikzTable,
  splitTikzSegments,
  tikzPlotToSvg,
  tikzSimpleToSvg,
} from "./tikz-plot";

export interface WordExportExam {
  title: string;
  subject: string;
  grade: string;
  /** Dòng đầu đề, vd "TRƯỜNG THPT ...". Bỏ trống nếu không có. */
  schoolHeader?: string;
  /** Tiêu đề kỳ thi, vd "KIỂM TRA GIỮA KỲ I". Mặc định "ĐỀ THI TƯƠNG TỰ". */
  examTitle?: string;
  /** Thời gian làm bài (phút). */
  durationMinutes?: number;
  /** Mã đề (A/B/C/D) — in trên đầu đề khi xuất theo mã. */
  code?: string;
  parts: ExamParts;
  /** true -> thêm trang ĐÁP ÁN ở cuối file. Mặc định true. */
  includeSolutions?: boolean;
  /** true -> trang đáp án kèm lời giải từng câu (nếu đề có lời giải). */
  includeExplanations?: boolean;
  /** true (mặc định) -> dòng Trường/Lớp/Họ tên/SBD/Mã đề cho học sinh điền. */
  studentHeader?: boolean;
  /**
   * true (mặc định) -> công thức xuất thẳng MathType, công thức ngoài
   * khả năng tự quay về Equation. false -> chỉ Equation như trước.
   */
  mathType?: boolean;
}

const FONT = "Times New Roman";
/**
 * CỜ XUẤT MATHTYPE: false (mặc định) = xuất Equation (OMML) như cũ,
 * chờ thầy xác nhận file thử MathType trong Word thật. Đổi thành true
 * để xuất thẳng MathType OLE (công thức ngoài khả năng tự về Equation).
 */
export const MATHTYPE_EXPORT_DEFAULT = false;
// docx tính cỡ chữ bằng nửa point: 13pt = 26.
const SIZE = 26;
const LETTERS = ["A", "B", "C", "D"];
const TF_LETTERS = ["a", "b", "c", "d"];

// Ảnh xem trước của đối tượng MathType: "wmf" là dạng MathType thật vẫn
// dùng trong file đề của giáo viên; "png" là ảnh raster vẽ từ cùng bố
// cục. Đổi một dòng này nếu giáo viên chọn bản PNG đẹp hơn.
const MATHTYPE_PREVIEW: "wmf" | "png" = "wmf";

interface CollectedFormula {
  latex: string;
  oleBin: Buffer;
  layout: FormulaLayout;
  wmf: Buffer;
}

/**
 * Thu thập công thức MathType trong lúc dựng văn bản. Mỗi công thức sinh
 * được thành một chuỗi giữ chỗ duy nhất (ký tự vùng dùng riêng, không
 * xuất hiện trong nội dung đề) để injectMathTypeObjects() thay bằng
 * <w:object> sau khi đóng gói. Công thức ngoài tập con -> null, phía
 * gọi quay về Equation.
 */
class MathTypeCollector {
  formulas: CollectedFormula[] = [];

  placeholder = (latex: string): string | null => {
    try {
      const built = buildMathTypeFormula(latex.trim(), SIZE / 2);
      const idx = this.formulas.length;
      this.formulas.push({ latex: latex.trim(), ...built });
      return `\uE000MT${idx}\uE001`;
    } catch {
      return null;
    }
  };
}

function run(text: string, opts?: { bold?: boolean; italic?: boolean }): TextRun {
  return new TextRun({
    text,
    font: FONT,
    size: SIZE,
    bold: opts?.bold ?? false,
    italics: opts?.italic ?? false,
  });
}

function para(
  text: string,
  opts?: {
    bold?: boolean;
    italic?: boolean;
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
    after?: number;
    before?: number;
  },
  collector?: MathTypeCollector | null
): Paragraph {
  // richChildren: đoạn chữ thường -> TextRun, đoạn $...$ -> chuỗi giữ
  // chỗ MathType (nếu sinh được) hoặc Equation thật của Word, đoạn
  // không parse được -> giữ nguyên chuỗi LaTeX.
  return new Paragraph({
    children: richChildren(text, {
      ...opts,
      mathPlaceholder: collector ? collector.placeholder : undefined,
    }),
    alignment: opts?.alignment ?? AlignmentType.JUSTIFIED,
    spacing: { after: opts?.after ?? 120, before: opts?.before ?? 0 },
  });
}

function blankLine(): Paragraph {
  return new Paragraph({ children: [run(" ")], spacing: { after: 60 } });
}

type Block = Paragraph | Table;

/** Bảng biến thiên/xét dấu -> bảng Word thật (sửa được, có kẻ khung). */
function tikzTableBlock(code: string): Table | null {
  const parsed = parseTikzTable(code);
  if (!parsed) return null;
  const border = { style: BorderStyle.SINGLE, size: 6, color: "404040" };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: border,
      bottom: border,
      left: border,
      right: border,
      insideHorizontal: border,
      insideVertical: border,
    },
    rows: parsed.rows.map(
      (row) =>
        new TableRow({
          children: row.map(
            (cell) =>
              new TableCell({
                children: [
                  new Paragraph({
                    // Mũi tên ↗/↘/→: Times New Roman không có glyph này
                    // (hiện ô vuông trong Word) nên đưa qua Equation
                    // (Cambria Math) — Word nào cũng vẽ được.
                    children: richChildren(
                      cell === "↗"
                        ? "$\\nearrow$"
                        : cell === "↘"
                          ? "$\\searrow$"
                          : cell === "→"
                            ? "$\\rightarrow$"
                            : cell
                    ),
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 40, before: 40 },
                  }),
                ],
              })
          ),
        })
    ),
  });
}

/** SVG (đồ thị/hình đơn giản) -> ảnh PNG nhúng trong Word bằng sharp.
 *  Sharp lỗi/thiếu thì trả null để phía gọi dùng ghi chú thay thế. */
async function svgImageBlock(svg: string): Promise<Paragraph | null> {
  try {
    // Đăng ký font hình vẽ với fontconfig TRƯỚC khi nạp sharp: máy chủ
    // Vercel không có font hệ thống, thiếu bước này nhãn số trên đồ thị
    // thành ô vuông rỗng trong file Word (xem lib/figure-font.ts).
    ensureFigureFont();
    const { default: sharp } = await import("sharp");
    const png = await sharp(Buffer.from(svg), { density: 200 })
      .png()
      .toBuffer();
    const wm = /width="(\d+)"/.exec(svg);
    const hm = /height="(\d+)"/.exec(svg);
    const w = wm ? Number(wm[1]) : 600;
    const h = hm ? Number(hm[1]) : 380;
    const width = Math.min(440, Math.max(240, w));
    const height = Math.round((width * h) / Math.max(1, w));
    return new Paragraph({
      children: [
        new ImageRun({
          type: "png",
          data: png,
          transformation: { width, height },
        }),
      ],
      alignment: AlignmentType.CENTER,
      spacing: { after: 120, before: 60 },
    });
  } catch {
    return null;
  }
}

/** Ảnh gốc nhúng base64 trong nội dung -> ảnh trong Word (giữ nguyên hình đề gốc). */
async function imageBlock(src: string): Promise<Block> {
  const m = /^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if (m || /^https?:\/\//.test(src)) {
    try {
      const data = m
        ? Buffer.from(m[2], "base64")
        : Buffer.from(await (await fetch(src)).arrayBuffer());
      const { default: sharp } = await import("sharp");
      const meta = await sharp(data).metadata();
      const w = meta.width || 600;
      const h = meta.height || 400;
      const width = Math.min(460, Math.max(200, w));
      const height = Math.round((width * h) / Math.max(1, w));
      const png = await sharp(data).png().toBuffer();
      return new Paragraph({
        children: [new ImageRun({ type: "png", data: png, transformation: { width, height } })],
        alignment: AlignmentType.CENTER,
        spacing: { after: 120, before: 60 },
      });
    } catch { /* rơi xuống ghi chú */ }
  }
  return para("[Hình vẽ — xem hình trong bản đề trên web]", {
    italic: true,
    alignment: AlignmentType.CENTER,
  });
}

/** Một khối mã TikZ -> khối hiển thị trong Word (bảng / ảnh / ghi chú).
 *  Không bao giờ đổ mã TikZ thô vào file Word. */
async function tikzBlock(code: string): Promise<Block> {
  const table = tikzTableBlock(code);
  if (table) return table;
  const svg = tikzPlotToSvg(code) ?? tikzSimpleToSvg(code);
  if (svg) {
    const img = await svgImageBlock(svg);
    if (img) return img;
  }
  return para("[Hình vẽ — xem hình trong bản đề trên web]", {
    italic: true,
    alignment: AlignmentType.CENTER,
  });
}

/**
 * Văn bản câu hỏi/đáp án (có thể chứa khối TikZ) -> danh sách khối Word:
 * đoạn chữ thành Paragraph (công thức $...$ thành Equation thật), khối
 * TikZ thành bảng/ảnh/ghi chú. Đây là đường duy nhất nội dung câu hỏi
 * đi vào file Word, để mã TikZ không bao giờ lọt ra dạng text thô.
 */
async function contentBlocks(
  text: string,
  opts?: { bold?: boolean; italic?: boolean; after?: number },
  collector?: MathTypeCollector | null
): Promise<Block[]> {
  const out: Block[] = [];
  for (const seg of splitTikzSegments(text ?? "")) {
    if (seg.kind === "tikz") {
      out.push(await tikzBlock(seg.value));
    } else if (seg.kind === "image") {
      out.push(await imageBlock(seg.value));
    } else if (seg.value.trim()) {
      out.push(para(seg.value.trim(), opts, collector));
    }
  }
  if (out.length === 0) out.push(para("", opts, collector));
  return out;
}

function partTitle(n: number, title: string): Paragraph {
  const roman = ["I", "II", "III", "IV"][n] ?? String(n + 1);
  return new Paragraph({
    children: [run(`Phần ${roman}. ${title}`, { bold: true })],
    heading: HeadingLevel.HEADING_2,
    alignment: AlignmentType.LEFT,
    spacing: { before: 240, after: 120 },
  });
}

function totalPoints(parts: ExamParts): number {
  let total = 0;
  for (const q of parts.mcq) total += q.points || 0;
  for (const q of parts.tf)
    total += (q.pointsPerStatement || 0.25) * (q.statements?.length ?? 0);
  for (const q of parts.short) total += q.points || 0;
  for (const q of parts.essay) total += q.points || 0;
  return Math.round(total * 100) / 100;
}

/** Đánh số câu liên tục qua cả 4 phần, bắt đầu từ 1. */
async function buildQuestionParagraphs(
  parts: ExamParts,
  collector?: MathTypeCollector | null
): Promise<Block[]> {
  const out: Block[] = [];
  let n = 0;

  if (parts.mcq.length > 0) {
    out.push(partTitle(0, "Trắc nghiệm nhiều lựa chọn"));
    for (const q of parts.mcq) {
      n++;
      out.push(
        ...(await contentBlocks(
          `Câu ${n}. ${stripQuestionPrefix(q.question)} (${q.points ?? 0} điểm)`,
          { after: 60 },
          collector
        ))
      );
      for (let i = 0; i < (q.options ?? []).length; i++) {
        out.push(
          ...(await contentBlocks(
            `${LETTERS[i] ?? String(i + 1)}. ${stripOptionLabel(q.options[i])}`,
            { after: 40 },
            collector
          ))
        );
      }
      out.push(blankLine());
    }
  }

  if (parts.tf.length > 0) {
    out.push(
      partTitle(1, `Trắc nghiệm đúng/sai (${tfScoringLabel(parts.tfScoring)})`)
    );
    for (const q of parts.tf) {
      n++;
      out.push(
        ...(await contentBlocks(
          `Câu ${n}. ${stripQuestionPrefix(q.question)} (${formatVnNumber((q.pointsPerStatement || 0.25) * (q.statements?.length || 4))} điểm)`,
          { after: 60 },
          collector
        ))
      );
      for (let i = 0; i < (q.statements ?? []).length; i++) {
        out.push(
          ...(await contentBlocks(
            `${TF_LETTERS[i] ?? String(i + 1)}) ${stripStatementLabel(q.statements[i].text)}`,
            { after: 40 },
            collector
          ))
        );
      }
      out.push(blankLine());
    }
  }

  if (parts.short.length > 0) {
    out.push(partTitle(2, "Trả lời ngắn"));
    for (const q of parts.short) {
      n++;
      out.push(
        ...(await contentBlocks(
          `Câu ${n}. ${stripQuestionPrefix(q.question)} (${q.points ?? 0} điểm)`,
          { after: 60 },
          collector
        ))
      );
      out.push(para("Đáp số: ........................................................", { after: 60 }));
      out.push(blankLine());
    }
  }

  if (parts.essay.length > 0) {
    out.push(partTitle(3, "Tự luận"));
    for (const q of parts.essay) {
      n++;
      out.push(
        ...(await contentBlocks(
          `Câu ${n}. ${stripQuestionPrefix(q.question)} (${q.points ?? 0} điểm)`,
          { after: 60 },
          collector
        ))
      );
      // Dòng trống để học sinh làm bài.
      out.push(blankLine());
      out.push(blankLine());
      out.push(blankLine());
      out.push(blankLine());
    }
  }

  return out;
}

async function buildAnswerParagraphs(
  parts: ExamParts,
  collector?: MathTypeCollector | null,
  includeExplanations = false
): Promise<Block[]> {
  const explanation = async (q: { explanation?: string }) => {
    if (includeExplanations && q.explanation?.trim())
      out.push(...(await contentBlocks(`Lời giải: ${q.explanation.trim()}`, { italic: true, after: 120 }, collector)));
  };
  const out: Block[] = [];
  let n = 0;

  if (parts.mcq.length > 0) {
    out.push(partTitle(0, "Trắc nghiệm nhiều lựa chọn"));
    for (const q of parts.mcq) {
      n++;
      const letter = LETTERS[q.answer] ?? "?";
      const content = stripOptionLabel(q.options?.[q.answer] ?? "");
      out.push(...(await contentBlocks(`Câu ${n}: ${letter} — ${content}`, { after: 60 }, collector)));
      await explanation(q);
    }
  }

  if (parts.tf.length > 0) {
    out.push(partTitle(1, "Trắc nghiệm đúng/sai"));
    for (const q of parts.tf) {
      n++;
      const marks = (q.statements ?? [])
        .map((st, i) => `${TF_LETTERS[i] ?? String(i + 1)}) ${st.answer ? "Đúng" : "Sai"}`)
        .join("  ;  ");
      out.push(para(`Câu ${n}: ${marks}`, { after: 60 }));
      await explanation(q);
    }
  }

  if (parts.short.length > 0) {
    out.push(partTitle(2, "Trả lời ngắn"));
    for (const q of parts.short) {
      n++;
      out.push(...(await contentBlocks(`Câu ${n}: ${q.answer}`, { after: 60 }, collector)));
      await explanation(q);
    }
  }

  if (parts.essay.length > 0) {
    out.push(partTitle(3, "Tự luận (gợi ý chấm)"));
    for (const q of parts.essay) {
      n++;
      out.push(
        ...(await contentBlocks(
          `Câu ${n}: ${q.rubric ? q.rubric : `(${q.points ?? 0} điểm — chấm theo thang điểm của giáo viên.)`}`,
          { after: 60 },
          collector
        ))
      );
      await explanation(q);
    }
  }

  return out;
}

/**
/**
 * Tạo file .docx cho một đề thi.
 * Font Times New Roman, cỡ 13 cho toàn bộ văn bản.
 * Công thức LaTeX $...$ xuất thẳng MathType (nhấp đúp sửa được bằng
 * MathType); công thức ngoài khả năng MathType writer tự quay về
 * Equation thật của Word (OMML); đoạn nào cả hai không parse được thì
 * giữ nguyên chuỗi LaTeX trong văn bản (xem ghi chú ở đầu file).
 * Nếu khâu chèn đối tượng MathType vào gói .docx gặp bất kỳ lỗi nào,
 * file được dựng lại chỉ với Equation như trước — không bao giờ xuất
 * file hỏng hay còn chuỗi giữ chỗ.
 */
export async function buildExamDocx(exam: WordExportExam): Promise<Buffer> {
  return buildDocxWithMathType(
    exam.mathType ?? MATHTYPE_EXPORT_DEFAULT,
    (collector) => examBlocks(exam, collector)
  );
}

export interface MultiExamDocxOptions {
  /** true -> cuối file thêm bảng đáp án từng mã đề. Mặc định true. */
  includeAnswerKeys?: boolean;
  /** true -> sau bảng đáp án, thêm đáp án + lời giải chi tiết từng mã. */
  includeExplanations?: boolean;
  mathType?: boolean;
}

/**
 * Xuất nhiều mã đề (đã trộn) vào MỘT file Word: mỗi mã một phần riêng
 * bắt đầu ở trang mới, cuối file là bảng đáp án từng mã để giáo viên
 * chấm. Từng mã không kèm đáp án trong phần đề học sinh.
 */
export async function buildMultiExamDocx(
  exams: WordExportExam[],
  opts: MultiExamDocxOptions = {}
): Promise<Buffer> {
  return buildDocxWithMathType(
    opts.mathType ?? MATHTYPE_EXPORT_DEFAULT,
    async (collector) => {
      const children: Block[] = [];
      for (let i = 0; i < exams.length; i++) {
        if (i > 0)
          children.push(new Paragraph({ children: [new PageBreak()] }));
        children.push(
          ...(await examBlocks(
            { ...exams[i], includeSolutions: false },
            collector
          ))
        );
      }
      if (opts.includeAnswerKeys ?? true) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
        children.push(
          new Paragraph({
            children: [run("BẢNG ĐÁP ÁN CÁC MÃ ĐỀ", { bold: true })],
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.CENTER,
            spacing: { after: 240 },
          })
        );
        for (const exam of exams) {
          children.push(
            para(`Mã đề ${exam.code ?? ""} — ${exam.title}`, {
              bold: true,
              before: 180,
              after: 60,
            })
          );
          children.push(...answerKeyBlocks(exam.parts));
          if (opts.includeExplanations) {
            children.push(
              para(`Đáp án và lời giải chi tiết mã ${exam.code ?? ""}:`, {
                bold: true,
                italic: true,
                before: 120,
                after: 60,
              })
            );
            children.push(
              ...(await buildAnswerParagraphs(exam.parts, collector, true))
            );
          }
        }
      }
      return children;
    }
  );
}

/** Bảng đáp án gọn một mã: mỗi phần một dòng "1.A  2.B  ...". */
function answerKeyBlocks(parts: ExamParts): Block[] {
  const out: Block[] = [];
  const line = (label: string, items: string[]) => {
    // Chia 6 đáp án một dòng cho dễ dò khi chấm.
    for (let i = 0; i < items.length; i += 6) {
      const chunk = items
        .slice(i, i + 6)
        .map((v, j) => `${i + j + 1}.${v}`)
        .join("    ");
      out.push(para(i === 0 ? `${label}: ${chunk}` : `        ${chunk}`, { after: 40 }));
    }
  };
  if (parts.mcq.length)
    line("Phần I", parts.mcq.map((q) => LETTERS[q.answer] ?? "?"));
  if (parts.tf.length)
    line(
      "Phần II (a/b/c/d)",
      parts.tf.map((q) =>
        q.statements.map((st) => (st.answer ? "Đ" : "S")).join("")
      )
    );
  if (parts.short.length)
    line("Phần III", parts.short.map((q) => String(q.answer)));
  if (parts.essay.length)
    line("Phần IV", parts.essay.map((q) => `(${q.points ?? 0}đ)`));
  return out;
}

async function buildDocxWithMathType(
  useMathType: boolean,
  build: (collector: MathTypeCollector | null) => Promise<Block[]>
): Promise<Buffer> {
  if (useMathType) {
    try {
      const collector = new MathTypeCollector();
      const buf = await packBlocks(await build(collector));
      if (collector.formulas.length === 0) return buf;
      return await injectMathTypeObjects(buf, collector.formulas);
    } catch {
      // Quay về Equation toàn bộ ở dưới.
    }
  }
  return packBlocks(await build(null));
}

async function packBlocks(children: Block[]): Promise<Buffer> {
  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: FONT, size: SIZE },
          // lineRule AUTO bắt buộc: thiếu nó, LibreOffice hiểu giãn
          // dòng là cố định và cắt cụt ảnh hình vẽ nhúng trong đoạn.
          paragraph: { spacing: { line: 276, lineRule: LineRuleType.AUTO } },
        },
        heading1: {
          run: { font: FONT, size: 32, bold: true },
          paragraph: { spacing: { before: 240, after: 120 } },
        },
        heading2: {
          run: { font: FONT, size: SIZE, bold: true },
          paragraph: { spacing: { before: 240, after: 120 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4 (twips)
            margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
          },
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

/** Toàn bộ khối của một đề: đầu đề, dòng học sinh, câu hỏi, đáp án. */
async function examBlocks(
  exam: WordExportExam,
  collector: MathTypeCollector | null
): Promise<Block[]> {
  const parts = exam.parts;
  const includeSolutions = exam.includeSolutions ?? true;
  const children: Block[] = [];

  if (exam.schoolHeader?.trim()) {
    children.push(
      para(exam.schoolHeader.trim(), {
        bold: true,
        alignment: AlignmentType.CENTER,
        after: 60,
      })
    );
  }
  children.push(
    para(exam.examTitle?.trim() || "ĐỀ KIỂM TRA", {
      bold: true,
      alignment: AlignmentType.CENTER,
      after: 60,
    })
  );
  children.push(
    para(
      exam.title,
      {
        bold: true,
        alignment: AlignmentType.CENTER,
        after: 120,
      },
      collector
    )
  );
  const meta: string[] = [`Môn: ${exam.subject}`, `Khối: ${exam.grade}`];
  if (exam.durationMinutes) meta.push(`Thời gian: ${exam.durationMinutes} phút (không kể thời gian phát đề)`);
  if (exam.code) meta.push(`Mã đề: ${exam.code}`);
  children.push(
    para(meta.join("  —  "), { alignment: AlignmentType.CENTER, after: 60 })
  );
  children.push(
    para(`Tổng điểm: ${totalPoints(parts)} điểm`, {
      italic: true,
      alignment: AlignmentType.CENTER,
      after: 120,
    })
  );
  if (exam.studentHeader ?? true) {
    children.push(
      para(
        "Trường: ....................................................    Lớp: ...................." +
          (exam.code ? `    Mã đề: ${exam.code}` : ""),
        { after: 60 }
      )
    );
    children.push(
      para(
        "Họ và tên: ....................................................    Số báo danh: ....................",
        { after: 180 }
      )
    );
  }

  children.push(...(await buildQuestionParagraphs(parts, collector)));

  children.push(blankLine());
  children.push(
    para("----- HẾT -----", { alignment: AlignmentType.CENTER, before: 240 })
  );

  // Trang đáp án riêng ở cuối.
  if (includeSolutions) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(
      new Paragraph({
        children: [run("ĐÁP ÁN", { bold: true })],
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
      })
    );
    children.push(
      ...(await buildAnswerParagraphs(
        parts,
        collector,
        exam.includeExplanations ?? false
      ))
    );
  }

  return children;
}

// ---------------------------------------------------------------------------
// Chèn đối tượng MathType vào gói .docx đã đóng gói
// ---------------------------------------------------------------------------

const SHAPETYPE_XML =
  `<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" ` +
  `o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f">` +
  `<v:stroke joinstyle="miter"/><v:formulas>` +
  `<v:f eqn="if lineDrawn pixelLineWidth 0"/><v:f eqn="sum @0 1 0"/>` +
  `<v:f eqn="sum 0 0 @1"/><v:f eqn="prod @2 1 2"/>` +
  `<v:f eqn="prod @3 21600 pixelWidth"/><v:f eqn="prod @3 21600 pixelHeight"/>` +
  `<v:f eqn="sum @0 0 1"/><v:f eqn="prod @6 1 2"/>` +
  `<v:f eqn="prod @7 21600 pixelWidth"/><v:f eqn="sum @8 21600 0"/>` +
  `<v:f eqn="prod @7 21600 pixelHeight"/><v:f eqn="sum @10 21600 0"/>` +
  `</v:formulas><v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/>` +
  `<o:lock v:ext="edit" aspectratio="t"/></v:shapetype>`;

/** Ảnh xem trước PNG từ cùng bố cục (sharp + font đóng gói). */
async function previewPng(layout: FormulaLayout): Promise<Buffer> {
  ensureFigureFont();
  const { default: sharp } = await import("sharp");
  const svg = buildPreviewSvg(layout, 4);
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Thay từng chuỗi giữ chỗ trong word/document.xml bằng <w:object>
 * MathType thật (cấu trúc sao chép từ file đề thật của giáo viên, xem
 * lib/mathtype-write.ts), đồng thời thêm embeddings/oleObjectN.bin,
 * media xem trước, quan hệ trong document.xml.rels và khai báo
 * content-type còn thiếu. Ném lỗi nếu bất kỳ chuỗi giữ chỗ nào không
 * tìm thấy — phía gọi sẽ dựng lại file chỉ với Equation.
 */
async function injectMathTypeObjects(
  docxBuf: Buffer,
  formulas: CollectedFormula[]
): Promise<Buffer> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(docxBuf);

  const docFile = zip.file("word/document.xml");
  const relsFile = zip.file("word/_rels/document.xml.rels");
  const ctFile = zip.file("[Content_Types].xml");
  if (!docFile || !relsFile || !ctFile) {
    throw new Error("MathType inject: gói docx thiếu thành phần bắt buộc");
  }
  let documentXml = await docFile.async("string");
  let relsXml = await relsFile.async("string");
  let ctXml = await ctFile.async("string");
  const paraCountBefore = (documentXml.match(/<w:p[ >]/g) ?? []).length;

  // document.xml phải khai báo namespace v/o/r cho <w:object> VML/OLE.
  const rootTag = /<w:document\b[^>]*>/.exec(documentXml)?.[0] ?? "";
  const addNs: string[] = [];
  if (!rootTag.includes("xmlns:v=")) addNs.push(`xmlns:v="urn:schemas-microsoft-com:vml"`);
  if (!rootTag.includes("xmlns:o=")) addNs.push(`xmlns:o="urn:schemas-microsoft-com:office:office"`);
  if (!rootTag.includes("xmlns:r="))
    addNs.push(`xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"`);
  if (addNs.length > 0) {
    documentXml = documentXml.replace(
      /<w:document\b/,
      `<w:document ${addNs.join(" ")}`
    );
  }

  // rId mới không trùng quan hệ sẵn có (ảnh hình vẽ, styles...).
  let nextRid =
    Math.max(
      0,
      ...[...relsXml.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]))
    ) + 1;
  const usedNames = new Set(Object.keys(zip.files));
  const freeName = (dir: string, base: string, ext: string): string => {
    let n = 1;
    while (usedNames.has(`${dir}/${base}${n}.${ext}`)) n++;
    const name = `${dir}/${base}${n}.${ext}`;
    usedNames.add(name);
    return name;
  };

  const newRels: string[] = [];
  for (let i = 0; i < formulas.length; i++) {
    const f = formulas[i];
    const token = `\uE000MT${i}\uE001`;
    // Chuỗi giữ chỗ nằm trọn trong một run <w:r>...</w:r>. Phần rPr
    // không được chứa <w:t> hay </w:r> — nếu để [\s\S]*? tự do, biểu
    // thức sẽ khớp từ một run ở xa phía trước và nuốt mất nội dung
    // giữa hai run (lỗi đã gặp khi thử: mất gần hết đề).
    const runRe = new RegExp(
      `<w:r>(?:<w:rPr>(?:(?!<w:t[ >]|</w:r>)[\\s\\S])*?</w:rPr>)?<w:t[^>]*>${token}</w:t></w:r>`
    );
    if (!runRe.test(documentXml)) {
      throw new Error(`MathType inject: không thấy chuỗi giữ chỗ ${i}`);
    }

    const oleName = freeName("word/embeddings", "oleObject", "bin");
    const previewExt = MATHTYPE_PREVIEW;
    const previewName = freeName("word/media", "mathtype", previewExt);
    zip.file(oleName, f.oleBin);
    zip.file(
      previewName,
      previewExt === "wmf" ? f.wmf : await previewPng(f.layout)
    );

    const imgRid = `rId${nextRid++}`;
    const oleRid = `rId${nextRid++}`;
    newRels.push(
      `<Relationship Id="${imgRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${previewName.replace("word/", "")}"/>`,
      `<Relationship Id="${oleRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="${oleName.replace("word/", "")}"/>`
    );

    const shapeId = `_x0000_i${1025 + i}`;
    const wPt = f.layout.widthPt;
    const hPt = f.layout.heightPt;
    // Hạ đối tượng xuống để đường nền công thức khớp đường nền chữ:
    // phần dưới đường nền = heightPt - ascentPt; w:position tính bằng
    // nửa point, âm là hạ xuống.
    const descentPt = Math.max(0, hPt - f.layout.ascentPt);
    const position = -Math.round(descentPt * 2);
    const objectXml =
      `<w:r><w:rPr><w:position w:val="${position}"/></w:rPr>` +
      `<w:object w:dxaOrig="${Math.round(wPt * 20)}" w:dyaOrig="${Math.round(hPt * 20)}">` +
      (i === 0 ? SHAPETYPE_XML : "") +
      `<v:shape id="${shapeId}" type="#_x0000_t75" ` +
      `style="width:${wPt.toFixed(2)}pt;height:${hPt.toFixed(2)}pt" o:ole="">` +
      `<v:imagedata r:id="${imgRid}" o:title=""/></v:shape>` +
      `<o:OLEObject Type="Embed" ProgID="Equation.DSMT4" ShapeID="${shapeId}" ` +
      `DrawAspect="Content" ObjectID="_${1857958912 + i}" r:id="${oleRid}"/>` +
      `</w:object></w:r>`;
    documentXml = documentXml.replace(runRe, objectXml);
  }

  if (documentXml.includes("\uE000MT")) {
    throw new Error("MathType inject: còn chuỗi giữ chỗ chưa thay");
  }
  // Chốt an toàn: số đoạn văn không đổi và đủ một <w:object> cho mỗi
  // công thức — sai bất kỳ điều nào thì bỏ, dựng lại chỉ với Equation.
  const paraCountAfter = (documentXml.match(/<w:p[ >]/g) ?? []).length;
  const objectCount = (documentXml.match(/<w:object[ >]/g) ?? []).length;
  if (paraCountAfter !== paraCountBefore || objectCount !== formulas.length) {
    throw new Error(
      `MathType inject: kiểm tra cấu trúc thất bại (đoạn ${paraCountBefore}->${paraCountAfter}, đối tượng ${objectCount}/${formulas.length})`
    );
  }
  relsXml = relsXml.replace(
    "</Relationships>",
    `${newRels.join("")}</Relationships>`
  );

  const addDefault = (ext: string, contentType: string) => {
    if (!new RegExp(`Extension="${ext}"`, "i").test(ctXml)) {
      ctXml = ctXml.replace(
        "</Types>",
        `<Default Extension="${ext}" ContentType="${contentType}"/></Types>`
      );
    }
  };
  addDefault("bin", "application/vnd.openxmlformats-officedocument.oleObject");
  if (MATHTYPE_PREVIEW === "wmf") addDefault("wmf", "image/x-wmf");
  if (MATHTYPE_PREVIEW === "png") addDefault("png", "image/png");

  zip.file("word/document.xml", documentXml);
  zip.file("word/_rels/document.xml.rels", relsXml);
  zip.file("[Content_Types].xml", ctXml);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
