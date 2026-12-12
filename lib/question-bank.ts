// Ngân hàng câu hỏi: tách câu lẻ từ đề nguyên bộ, gắn nhãn chương/mức độ,
// bốc câu theo ma trận ghép thành đề mới. Hàm thuần, dùng chung API + kiểm thử.
import type {
  ExamParts,
  McqQuestion,
  ShortQuestion,
  TfQuestion,
} from "./exam-types";
import { newId } from "./exam-types";

export type BankQuestionType = "mcq" | "tf" | "short";
export type BankContent = McqQuestion | TfQuestion | ShortQuestion;

export const BANK_TYPES: { value: BankQuestionType; label: string }[] = [
  { value: "mcq", label: "Trắc nghiệm" },
  { value: "tf", label: "Đúng/Sai" },
  { value: "short", label: "Trả lời ngắn" },
];

export const CHAPTERS = [
  "Hàm số và đạo hàm",
  "Nguyên hàm – Tích phân",
  "Mũ – Logarit",
  "Vectơ và tọa độ Oxyz",
  "Hình học không gian",
  "Thống kê",
  "Xác suất",
  "Dãy số – Cấp số",
  "Chưa phân loại",
] as const;

export const LEVELS = [
  "Nhận biết",
  "Thông hiểu",
  "Vận dụng",
  "Vận dụng cao",
  "Chưa phân loại",
] as const;

export interface ExtractedQuestion {
  type: BankQuestionType;
  content: BankContent;
  chapter: string;
  level: string;
  sourceTitle: string;
  contentHash: string;
}

/** Bỏ dấu tiếng Việt + LaTeX để so trùng/tìm kiếm/gắn nhãn. */
export function normalizeText(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\\[a-zA-Z]+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function questionText(type: BankQuestionType, c: BankContent): string {
  if (type === "mcq") {
    const q = c as McqQuestion;
    return `${q.question} ${(q.options || []).join(" ")}`;
  }
  if (type === "tf") {
    const q = c as TfQuestion;
    return `${q.question} ${(q.statements || []).map((s) => s.text).join(" ")}`;
  }
  return (c as ShortQuestion).question || "";
}

/** Hash nội dung (FNV-1a 64-bit dạng hex) để chống trùng trong ngân hàng của một giáo viên. */
export function contentHash(type: BankQuestionType, c: BankContent): string {
  const text = `${type}|${normalizeText(questionText(type, c))}`;
  let h1 = BigInt("0xcbf29ce484222325");
  const prime = BigInt("0x100000001b3");
  const mask = BigInt("0xffffffffffffffff");
  for (let i = 0; i < text.length; i++) {
    h1 ^= BigInt(text.charCodeAt(i));
    h1 = (h1 * prime) & mask;
  }
  return h1.toString(16).padStart(16, "0");
}

/**
 * Luật gắn chương CHẶT: [chương, từ khóa mạnh (3 điểm), từ khóa phụ (1 điểm)].
 * Chỉ gắn chương khi điểm cao nhất >= 3 và thắng hẳn chương thứ hai;
 * mơ hồ/thiếu bằng chứng -> "Chưa phân loại" thay vì đoán bừa.
 * Ví dụ lỗi cũ: "số hạng chứa x^5 trong khai triển nhị thức" bị gắn
 * Dãy số – Cấp số vì từ "so hang" — nay "so hang" đơn lẻ không còn là
 * bằng chứng; "dãy số liệu" (thống kê) cũng không tính là "dãy số".
 */
const CHAPTER_RULES: [string, string[], string[]][] = [
  ["Nguyên hàm – Tích phân",
    ["nguyen ham", "tich phan", "dien tich hinh phang", "the tich khoi tron xoay"],
    ["dien tich", "the tich"]],
  ["Mũ – Logarit",
    ["logarit", "log", "ln", "ham mu", "ham so mu", "phuong trinh mu", "bat phuong trinh mu", "mu va logarit"],
    ["lai suat", "tang truong", "phan ra phong xa", "chu ki ban ra"]],
  ["Vectơ và tọa độ Oxyz",
    ["oxyz", "vecto", "tich vo huong", "tich co huong", "phuong trinh mat phang", "phuong trinh duong thang", "phuong trinh mat cau", "phuong trinh tong quat", "phap tuyen", "chi phuong", "toa do trong khong gian", "he truc toa do"],
    ["toa do", "mat phang", "mat cau", "duong thang", "khoang cach", "goc giua"]],
  ["Thống kê",
    ["thong ke", "phuong sai", "do lech chuan", "tu phan vi", "trung vi", "mau so lieu", "ghep nhom", "khoang bien thien", "bang tan so"],
    ["tan so", "so lieu", "bieu do"]],
  ["Xác suất",
    ["xac suat", "bien co", "khong gian mau"],
    ["to hop", "chinh hop", "hoan vi", "nhi thuc", "chon ngau nhien", "rut ngau nhien", "xuc xac", "dong xu", "so cach chon"]],
  ["Dãy số – Cấp số",
    ["cap so cong", "cap so nhan", "cap so", "cong sai", "cong boi", "day so", "so hang tong quat", "so hang thu", "day truy hoi"],
    ["so hang dau", "u n"]],
  ["Hình học không gian",
    ["hinh chop", "lang tru", "tu dien", "hinh tru", "hinh non", "hinh cau", "khoi chop", "khoi lang tru", "khoi tu dien", "khoi tru", "khoi non", "khoi cau", "khoi da dien", "goc giua duong thang va mat phang", "goc giua hai mat phang"],
    ["goc giua", "khoang cach", "the tich", "dien tich xung quanh", "dien tich toan phan", "mat ben", "canh ben"]],
  ["Hàm số và đạo hàm",
    ["dao ham", "cuc tri", "dong bien", "nghich bien", "tiem can", "bang bien thien", "tiep tuyen", "don dieu", "diem cuc dai", "diem cuc tieu", "ham so bac ba", "ham so bac bon", "do thi ham so"],
    ["ham so", "do thi", "gia tri lon nhat", "gia tri nho nhat", "tap xac dinh"]],
];

function chapterScores(text: string): Map<string, number> {
  // Giữ lại lệnh LaTeX mang nghĩa chương trước khi normalizeText xóa chúng:
  // \log, \ln (Mũ – Logarit), \int (Tích phân), \vec (Vectơ).
  const kept = (text || "")
    .replace(/\\overrightarrow|\\vec/g, " vecto ")
    .replace(/\\log(?![a-zA-Z])/g, " log ")
    .replace(/\\ln(?![a-zA-Z])/g, " ln ")
    .replace(/\\int(?![a-zA-Z])/g, " tich phan ");
  // "dãy số liệu" là thống kê, không phải dãy số: gỡ cụm này trước khi khớp.
  const t = ` ${normalizeText(kept).replace(/day so lieu/g, "so lieu")} `;
  const scores = new Map<string, number>();
  for (const [chapter, strong, support] of CHAPTER_RULES) {
    let score = 0;
    for (const k of strong) if (t.includes(` ${k} `)) score += 3;
    for (const k of support) if (t.includes(` ${k} `)) score += 1;
    scores.set(chapter, score);
  }
  return scores;
}

export function autoTagChapter(text: string): string {
  const ranked = [...chapterScores(text).entries()].sort((a, b) => b[1] - a[1]);
  const [best, bestScore] = ranked[0] ?? ["Chưa phân loại", 0];
  const secondScore = ranked[1]?.[1] ?? 0;
  return bestScore >= 3 && bestScore > secondScore ? best : "Chưa phân loại";
}

/**
 * Câu có bằng chứng nội dung nào cho chương này không (từ khóa mạnh/phụ).
 * Dùng để rà nhãn ngân hàng cũ: nhãn gắn từ luật lỏng trước đây mà nội dung
 * không có bằng chứng (vd Dãy số nhưng chỉ có chữ "số hạng" của nhị thức)
 * thì không tin nữa. Nhãn thầy tự sửa mà nội dung có bằng chứng vẫn giữ.
 */
export function chapterHasEvidence(chapter: string, text: string): boolean {
  return (chapterScores(text).get(chapter) ?? 0) > 0;
}

export function autoTagLevel(text: string, type: BankQuestionType): string {
  const t = normalizeText(text);
  const hard = ["thuc te", "toi uu", "chi phi", "loi nhuan", "doanh thu", "san xuat", "trong thuc tien", "bai toan thuc"];
  if (hard.some((k) => t.includes(k))) return "Vận dụng cao";
  const easy = ["dinh nghia", "cong thuc", "tinh dao ham cua", "nguyen ham cua", "gia tri cua", "tap xac dinh"];
  if (type === "mcq" && easy.some((k) => t.includes(k)) && t.length < 220)
    return "Nhận biết";
  if (type === "tf") return "Thông hiểu";
  if (t.length > 420) return "Vận dụng";
  return "Thông hiểu";
}

/** Tách mọi câu mcq/tf/short của một đề thành câu lẻ cho ngân hàng (bỏ tự luận). */
export function extractQuestions(
  parts: ExamParts,
  sourceTitle: string
): ExtractedQuestion[] {
  const out: ExtractedQuestion[] = [];
  const push = (type: BankQuestionType, content: BankContent) => {
    if (!content || !String((content as { question?: string }).question || "").trim())
      return;
    const text = questionText(type, content);
    out.push({
      type,
      content: JSON.parse(JSON.stringify(content)) as BankContent,
      chapter: autoTagChapter(text),
      level: autoTagLevel(text, type),
      sourceTitle,
      contentHash: contentHash(type, content),
    });
  };
  for (const q of parts?.mcq || []) push("mcq", q);
  for (const q of parts?.tf || []) push("tf", q);
  for (const q of parts?.short || []) push("short", q);
  return out;
}

export interface MatrixCounts {
  mcq: number;
  tf: number;
  short: number;
}

/** Bốn mức độ của ma trận đề (không tính "Chưa phân loại"). */
export const MATRIX_LEVELS = [
  "Nhận biết",
  "Thông hiểu",
  "Vận dụng",
  "Vận dụng cao",
] as const;
export type MatrixLevel = (typeof MATRIX_LEVELS)[number];

/** Ma trận mức độ: mỗi phần (dạng câu) × 4 mức NB/TH/VD/VDC. */
export type LevelMatrix = Record<BankQuestionType, Record<MatrixLevel, number>>;

/** Ma trận mặc định: Phần I 5/4/2/1=12, Phần II 1/1/1/1=4, Phần III 1/2/2/1=6. */
export const DEFAULT_LEVEL_MATRIX: LevelMatrix = {
  mcq: { "Nhận biết": 5, "Thông hiểu": 4, "Vận dụng": 2, "Vận dụng cao": 1 },
  tf: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 1, "Vận dụng cao": 1 },
  short: { "Nhận biết": 1, "Thông hiểu": 2, "Vận dụng": 2, "Vận dụng cao": 1 },
};

function cleanCount(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 200) : 0;
}

/**
 * Chuẩn hóa ma trận từ client: nhận dạng {mcq:{"Nhận biết":5,...}}
 * hoặc {mcq:[5,4,2,1]} theo thứ tự NB/TH/VD/VDC. Thiếu/sai -> 0.
 */
export function normalizeLevelMatrix(input: unknown): LevelMatrix {
  const src = (input || {}) as Record<string, unknown>;
  const out = {} as LevelMatrix;
  for (const t of BANK_TYPES) {
    const row = src[t.value];
    out[t.value] = {} as Record<MatrixLevel, number>;
    MATRIX_LEVELS.forEach((level, i) => {
      out[t.value][level] = cleanCount(
        Array.isArray(row) ? row[i] : (row as Record<string, unknown> | null)?.[level]
      );
    });
  }
  return out;
}

/** Tổng số câu từng phần + từng mức + toàn đề từ ma trận. */
export function levelMatrixTotals(matrix: LevelMatrix) {
  const byType: MatrixCounts = { mcq: 0, tf: 0, short: 0 };
  const byLevel = Object.fromEntries(
    MATRIX_LEVELS.map((l) => [l, 0])
  ) as Record<MatrixLevel, number>;
  for (const t of BANK_TYPES) {
    for (const level of MATRIX_LEVELS) {
      const n = cleanCount(matrix?.[t.value]?.[level]);
      byType[t.value] += n;
      byLevel[level] += n;
    }
  }
  return {
    byType,
    byLevel,
    total: byType.mcq + byType.tf + byType.short,
  };
}

export interface MatrixPoolItem {
  id: number;
  type: BankQuestionType;
  chapter: string;
  level: string;
  content: BankContent;
}

export interface MatrixResult {
  picked: MatrixPoolItem[];
  shortages: { type: BankQuestionType; need: number; have: number }[];
}

export interface LevelMatrixShortage {
  type: BankQuestionType;
  level: MatrixLevel;
  need: number;
  have: number;
}

export interface LevelMatrixResult {
  picked: MatrixPoolItem[];
  shortages: LevelMatrixShortage[];
}

/** Số câu sẵn có theo dạng × mức độ (lọc chương nếu có) để thầy đặt ma trận. */
export function countByTypeLevel(
  pool: MatrixPoolItem[],
  chapters: string[] = []
): LevelMatrix {
  const out = normalizeLevelMatrix(null);
  const wanted = chapters.filter(Boolean);
  for (const q of pool) {
    if (wanted.length && !wanted.includes(q.chapter)) continue;
    if ((MATRIX_LEVELS as readonly string[]).includes(q.level))
      out[q.type][q.level as MatrixLevel] += 1;
  }
  return out;
}

/**
 * Bốc đúng số câu từng ô phần × mức độ của ma trận (lọc chương thêm nếu có),
 * không trùng câu, báo thiếu theo từng ô: phần, mức, cần, có.
 */
export function pickLevelMatrix(
  pool: MatrixPoolItem[],
  matrix: LevelMatrix,
  filters: { chapters?: string[] } = {},
  rng: () => number = Math.random
): LevelMatrixResult {
  const chapters = filters.chapters?.filter(Boolean) || [];
  const eligible = pool.filter(
    (q) => chapters.length === 0 || chapters.includes(q.chapter)
  );
  const picked: MatrixPoolItem[] = [];
  const shortages: LevelMatrixShortage[] = [];
  const used = new Set<number>();
  for (const t of BANK_TYPES) {
    for (const level of MATRIX_LEVELS) {
      const need = cleanCount(matrix?.[t.value]?.[level]);
      if (need === 0) continue;
      const candidates = shuffled(
        eligible.filter(
          (q) => q.type === t.value && q.level === level && !used.has(q.id)
        ),
        rng
      );
      const take = candidates.slice(0, need);
      take.forEach((q) => used.add(q.id));
      picked.push(...take);
      if (take.length < need)
        shortages.push({ type: t.value, level, need, have: candidates.length });
    }
  }
  return { picked, shortages };
}

function shuffled<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Bốc câu theo ma trận: lọc chương/mức độ (rỗng = tất cả), xáo trộn,
 * không trùng câu, báo thiếu nếu ngân hàng không đủ.
 */
export function pickMatrix(
  pool: MatrixPoolItem[],
  counts: MatrixCounts,
  filters: { chapters?: string[]; levels?: string[] } = {},
  rng: () => number = Math.random
): MatrixResult {
  const chapters = filters.chapters?.filter(Boolean) || [];
  const levels = filters.levels?.filter(Boolean) || [];
  const eligible = pool.filter(
    (q) =>
      (chapters.length === 0 || chapters.includes(q.chapter)) &&
      (levels.length === 0 || levels.includes(q.level))
  );
  const picked: MatrixPoolItem[] = [];
  const shortages: MatrixResult["shortages"] = [];
  const used = new Set<number>();
  (Object.keys(counts) as BankQuestionType[]).forEach((type) => {
    const need = Math.max(0, Math.floor(counts[type] || 0));
    const candidates = shuffled(
      eligible.filter((q) => q.type === type && !used.has(q.id)),
      rng
    );
    const take = candidates.slice(0, need);
    take.forEach((q) => used.add(q.id));
    picked.push(...take);
    if (take.length < need)
      shortages.push({ type, need, have: candidates.length });
  });
  return { picked, shortages };
}

/** Ghép câu đã bốc thành ExamParts chuẩn (điểm mặc định Bộ, id mới). */
export function buildPartsFromPicked(
  picked: MatrixPoolItem[],
  deterministicIds = false
): ExamParts {
  const parts: ExamParts = {
    mcq: [],
    tf: [],
    short: [],
    essay: [],
    tfScoring: { mode: "bo" },
  };
  for (const item of picked) {
    const c = JSON.parse(JSON.stringify(item.content)) as BankContent;
    (c as { id: string }).id = deterministicIds
      ? `bank-${item.id}`
      : newId();
    if (item.type === "mcq") {
      (c as McqQuestion).points = 0.25;
      parts.mcq.push(c as McqQuestion);
    } else if (item.type === "tf") {
      (c as TfQuestion).pointsPerStatement = 0.25;
      parts.tf.push(c as TfQuestion);
    } else {
      (c as ShortQuestion).points = 0.5;
      parts.short.push(c as ShortQuestion);
    }
  }
  return parts;
}

/** Bốc 1 câu thay thế cùng dạng/lọc, không trùng câu đã chọn. */
export function pickReplacement(
  pool: MatrixPoolItem[],
  type: BankQuestionType,
  excludeIds: number[],
  filters: { chapters?: string[]; levels?: string[] } = {},
  rng: () => number = Math.random
): MatrixPoolItem | null {
  const chapters = filters.chapters?.filter(Boolean) || [];
  const levels = filters.levels?.filter(Boolean) || [];
  const exclude = new Set(excludeIds);
  const candidates = pool.filter(
    (q) =>
      q.type === type &&
      !exclude.has(q.id) &&
      (chapters.length === 0 || chapters.includes(q.chapter)) &&
      (levels.length === 0 || levels.includes(q.level))
  );
  if (!candidates.length) return null;
  return candidates[Math.floor(rng() * candidates.length)];
}
