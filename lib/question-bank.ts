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

export const GRADES = ["10", "11", "12"] as const;
export type Grade = (typeof GRADES)[number];

/**
 * Chuyên đề = tên chương SGK Toán Kết nối tri thức với cuộc sống,
 * đúng mục lục sách thầy gửi (10: 9 chương I–IX, 11: 9 chương I–IX,
 * 12: 6 chương I–VI), xếp theo thứ tự chương trong sách.
 * Lọc chọn khối trước, rồi chuyên đề của khối đó.
 */
export const CHAPTERS_BY_GRADE: Record<Grade, string[]> = {
  "10": [
    "Mệnh đề và tập hợp",
    "Bất phương trình và hệ bất phương trình bậc nhất hai ẩn",
    "Hệ thức lượng trong tam giác",
    "Vectơ",
    "Các số đặc trưng của mẫu số liệu không ghép nhóm",
    "Hàm số, đồ thị và ứng dụng",
    "Phương pháp toạ độ trong mặt phẳng",
    "Đại số tổ hợp",
    "Tính xác suất theo định nghĩa cổ điển",
  ],
  "11": [
    "Hàm số lượng giác và phương trình lượng giác",
    "Dãy số. Cấp số cộng và cấp số nhân",
    "Các số đặc trưng đo xu thế trung tâm của mẫu số liệu ghép nhóm",
    "Quan hệ song song trong không gian",
    "Giới hạn. Hàm số liên tục",
    "Hàm số mũ và hàm số lôgarit",
    "Quan hệ vuông góc trong không gian",
    "Các quy tắc tính xác suất",
    "Đạo hàm",
  ],
  "12": [
    "Ứng dụng đạo hàm để khảo sát và vẽ đồ thị hàm số",
    "Vectơ và hệ trục toạ độ trong không gian",
    "Các số đặc trưng đo mức độ phân tán của mẫu số liệu ghép nhóm",
    "Nguyên hàm và tích phân",
    "Phương pháp toạ độ trong không gian",
    "Xác suất có điều kiện",
  ],
};

export const CHAPTERS = [
  ...CHAPTERS_BY_GRADE["10"],
  ...CHAPTERS_BY_GRADE["11"],
  ...CHAPTERS_BY_GRADE["12"],
  "Chưa phân loại",
] as const;

/**
 * Tên chuyên đề cũ (trước khi đối chiếu mục lục SGK KNTT) còn nằm trong
 * ngân hàng: khi tách lại đề, câu mang nhãn cũ được gắn lại theo tên
 * chương sách. "Vectơ và tọa độ Oxyz" cũ gộp chương II + V Toán 12 nên
 * phải gắn lại theo nội dung; "Hình học không gian" không phải chương
 * KNTT (thể tích/khoảng cách nằm ở chương VII Toán 11).
 */
export const LEGACY_CHAPTERS = [
  "Mệnh đề – Tập hợp",
  "Bất phương trình – Hệ bất phương trình bậc nhất hai ẩn",
  "Thống kê",
  "Phương pháp tọa độ trong mặt phẳng",
  "Xác suất cổ điển",
  "Hàm số lượng giác – Phương trình lượng giác",
  "Dãy số – Cấp số",
  "Các số đặc trưng của mẫu số liệu ghép nhóm",
  "Giới hạn – Hàm số liên tục",
  "Mũ – Logarit",
  "Hàm số và đạo hàm",
  "Vectơ và tọa độ Oxyz",
  "Các số đặc trưng đo mức độ phân tán",
  "Nguyên hàm – Tích phân",
  "Hình học không gian",
  "Xác suất",
] as const;

export function isLegacyChapter(chapter: string): boolean {
  return (LEGACY_CHAPTERS as readonly string[]).includes(chapter);
}

export function gradeOfChapter(chapter: string): string {
  for (const g of GRADES) if (CHAPTERS_BY_GRADE[g].includes(chapter)) return g;
  return "";
}

export function normalizeGrade(v: unknown): string {
  const m = String(v ?? "").match(/1[012]/);
  return m ? m[0] : "";
}

/** Đoán khối từ tên đề: "K10", "Khối 11", "Lớp 12", "Toán 10"... */
export function inferGradeFromTitle(title: string): string {
  const t = ` ${normalizeText(title)} `;
  const m = t.match(/\b(?:k|khoi|lop|toan)\s?(10|11|12)\b/);
  return m ? m[1] : "";
}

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
  grade: string;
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

export function questionText(type: BankQuestionType, c: BankContent): string {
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
 * Dãy số vì từ "so hang" — nay "so hang" đơn lẻ không còn là
 * bằng chứng; "dãy số liệu" (thống kê) cũng không tính là "dãy số".
 */
const CHAPTER_RULES: [string, string[], string[]][] = [
  // ---- Khối 10 ----
  ["Mệnh đề và tập hợp",
    ["menh de", "tap hop", "tap con", "phan bu", "dieu kien can", "dieu kien du"],
    ["khoang", "doan", "nua khoang", "giao cua", "hop cua"]],
  ["Bất phương trình và hệ bất phương trình bậc nhất hai ẩn",
    ["bat phuong trinh bac nhat hai an", "he bat phuong trinh", "mien nghiem", "hai an"],
    ["bat phuong trinh", "he bat"]],
  ["Hệ thức lượng trong tam giác",
    ["he thuc luong", "dinh li sin", "dinh ly sin", "dinh li cosin", "dinh ly cosin", "dinh li co sin", "ban kinh duong tron ngoai tiep", "dien tich tam giac"],
    ["tam giac abc", "goc a", "canh bc"]],
  ["Vectơ",
    ["vecto", "tich vo huong", "hai vecto bang nhau", "vecto doi", "vecto khong", "quy tac hinh binh hanh", "quy tac ba diem"],
    ["trung diem", "trong tam"]],
  ["Các số đặc trưng của mẫu số liệu không ghép nhóm",
    ["khong ghep nhom", "so gan dung", "sai so", "mau so lieu", "bang tan so", "so trung binh", "trung vi", "so dac trung xu the", "do phan tan"],
    ["tan so", "so lieu", "bieu do", "tu phan vi", "phuong sai", "do lech chuan"]],
  ["Hàm số, đồ thị và ứng dụng",
    ["ham so bac hai", "parabol", "dau tam thuc", "tam thuc bac hai", "bat phuong trinh bac hai", "phuong trinh quy ve bac hai", "dinh cua parabol", "truc doi xung"],
    ["ham so", "do thi", "tap xac dinh"]],
  ["Phương pháp toạ độ trong mặt phẳng",
    ["phuong trinh duong tron", "duong elip", "elip", "hypebol", "ba duong conic", "duong conic", "tieu diem", "trong mat phang oxy", "mat phang oxy", "phuong trinh tham so cua duong thang", "phuong trinh tong quat cua duong thang"],
    ["duong thang", "duong tron", "toa do", "khoang cach tu diem"]],
  ["Đại số tổ hợp",
    ["quy tac dem", "quy tac cong", "quy tac nhan", "hoan vi", "chinh hop", "to hop", "nhi thuc niu ton", "nhi thuc newton", "khai trien nhi thuc", "so cach chon", "so cach xep"],
    ["chon ngau nhien", "xep thanh hang", "giai thua"]],
  ["Tính xác suất theo định nghĩa cổ điển",
    ["xac suat co dien", "khong gian mau", "bien co", "xac suat cua bien co"],
    ["xac suat", "xuc xac", "dong xu", "rut ngau nhien", "chon ngau nhien"]],
  // ---- Khối 11 ----
  ["Hàm số lượng giác và phương trình lượng giác",
    ["ham so luong giac", "phuong trinh luong giac", "goc luong giac", "cung luong giac", "duong tron luong giac", "sin", "cos", "tan", "cot"],
    ["luong giac", "tuan hoan"]],
  ["Dãy số. Cấp số cộng và cấp số nhân",
    ["cap so cong", "cap so nhan", "cap so", "cong sai", "cong boi", "day so", "so hang tong quat", "so hang thu", "day truy hoi"],
    ["so hang dau", "u n"]],
  ["Các số đặc trưng đo xu thế trung tâm của mẫu số liệu ghép nhóm",
    ["ghep nhom", "xu the trung tam", "so dac trung", "nhom chua trung vi", "nhom chua tu phan vi"],
    ["thong ke", "mau so lieu", "trung vi", "tu phan vi", "so trung binh"]],
  ["Quan hệ song song trong không gian",
    ["quan he song song", "duong thang song song voi mat phang", "hai mat phang song song", "phep chieu song song", "hinh bieu dien", "thiet dien"],
    ["song song", "giao tuyen", "mat phang"]],
  ["Giới hạn. Hàm số liên tục",
    ["gioi han", "ham so lien tuc", "lien tuc tai", "lien tuc tren", "lim"],
    ["lien tuc", "vo cuc"]],
  ["Hàm số mũ và hàm số lôgarit",
    ["logarit", "log", "ln", "ham mu", "ham so mu", "phuong trinh mu", "bat phuong trinh mu", "mu va logarit", "luy thua", "can bac"],
    ["lai suat", "tang truong", "phan ra phong xa", "chu ki ban ra"]],
  ["Quan hệ vuông góc trong không gian",
    ["quan he vuong goc", "duong thang vuong goc voi mat phang", "hai mat phang vuong goc", "hai duong thang vuong goc", "goc nhi dien", "hinh chieu vuong goc", "duong vuong goc chung", "goc giua duong thang va mat phang", "goc giua hai mat phang", "the tich khoi", "the tich cua khoi", "hinh chop", "lang tru", "tu dien", "hinh tru", "hinh non", "hinh cau", "khoi chop", "khoi lang tru", "khoi tu dien", "khoi tru", "khoi non", "khoi cau", "khoi da dien"],
    ["vuong goc", "khoang cach", "goc giua", "the tich", "dien tich xung quanh", "dien tich toan phan", "mat ben", "canh ben"]],
  ["Các quy tắc tính xác suất",
    ["quy tac cong xac suat", "quy tac nhan xac suat", "bien co doc lap", "bien co xung khac", "bien co doi", "cong thuc cong xac suat"],
    ["xac suat", "doc lap", "xung khac"]],
  ["Đạo hàm",
    ["dao ham cap hai", "dinh nghia dao ham", "quy tac tinh dao ham", "tinh dao ham", "dao ham cua ham so", "y nghia cua dao ham", "dao ham"],
    ["tiep tuyen", "he so goc"]],
  // ---- Khối 12 ----
  ["Ứng dụng đạo hàm để khảo sát và vẽ đồ thị hàm số",
    ["ung dung dao ham", "khao sat va ve do thi", "cuc tri", "dong bien", "nghich bien", "tiem can", "bang bien thien", "tiep tuyen", "don dieu", "diem cuc dai", "diem cuc tieu", "ham so bac ba", "ham so bac bon", "do thi ham so", "khao sat ham so"],
    ["ham so", "do thi", "gia tri lon nhat", "gia tri nho nhat"]],
  ["Vectơ và hệ trục toạ độ trong không gian",
    ["vecto trong khong gian", "he truc toa do", "bieu thuc toa do", "toa do cua vecto", "toa do vecto", "tich vo huong trong khong gian", "hai vecto cung phuong", "ba vecto dong phang", "do dai cua vecto", "trong khong gian voi he toa do"],
    ["oxyz", "vecto", "toa do", "trung diem", "trong tam"]],
  ["Phương pháp toạ độ trong không gian",
    ["phuong trinh mat phang", "phuong trinh duong thang trong khong gian", "phuong trinh mat cau", "mat cau", "phap tuyen", "chi phuong", "tich co huong", "cong thuc tinh goc trong khong gian", "phuong phap toa do trong khong gian"],
    ["oxyz", "toa do", "mat phang", "duong thang", "goc giua"]],
  ["Các số đặc trưng đo mức độ phân tán của mẫu số liệu ghép nhóm",
    ["muc do phan tan", "khoang tu phan vi", "phuong sai", "do lech chuan", "khoang bien thien"],
    ["thong ke", "ghep nhom", "mau so lieu"]],
  ["Nguyên hàm và tích phân",
    ["nguyen ham", "tich phan", "dien tich hinh phang", "the tich khoi tron xoay"],
    ["dien tich", "the tich"]],
  ["Xác suất có điều kiện",
    ["xac suat co dieu kien", "cong thuc bayes", "bayes", "cong thuc xac suat toan phan", "so do hinh cay"],
    ["xac suat", "dieu kien"]],
  // Nhãn chung cũ (giữ để rà nhãn cũ; câu mới ưu tiên chuyên đề theo khối ở trên)
  ["Xác suất",
    ["xac suat"],
    ["bien co", "khong gian mau"]],
];

function chapterScores(text: string, gradeHint = ""): Map<string, number> {
  // Giữ lại lệnh LaTeX mang nghĩa chương trước khi normalizeText xóa chúng:
  // \log, \ln (Hàm số mũ và hàm số lôgarit), \int (Tích phân), \vec (Vectơ).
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
    // Biết khối của đề nguồn thì chuyên đề cùng khối được cộng điểm:
    // "vectơ" ở đề K10 là Vectơ 10, ở đề K12 là Oxyz; "thống kê/xác suất"
    // mỗi khối một chuyên đề riêng.
    if (score > 0 && gradeHint && gradeOfChapter(chapter) === gradeHint) score += 2;
    scores.set(chapter, score);
  }
  return scores;
}

export function autoTagChapter(text: string, gradeHint = ""): string {
  const ranked = [...chapterScores(text, normalizeGrade(gradeHint)).entries()].sort((a, b) => b[1] - a[1]);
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
  if (chapter === "Thống kê")
    return ["Các số đặc trưng của mẫu số liệu không ghép nhóm", "Các số đặc trưng đo xu thế trung tâm của mẫu số liệu ghép nhóm", "Các số đặc trưng đo mức độ phân tán của mẫu số liệu ghép nhóm"].some(
      (c) => (chapterScores(text).get(c) ?? 0) > 0
    );
  if (chapter === "Xác suất")
    return ["Tính xác suất theo định nghĩa cổ điển", "Các quy tắc tính xác suất", "Xác suất có điều kiện"].some(
      (c) => (chapterScores(text).get(c) ?? 0) > 0
    );
  const legacyMap: Record<string, string[]> = {
    "Vectơ và tọa độ Oxyz": ["Vectơ và hệ trục toạ độ trong không gian", "Phương pháp toạ độ trong không gian"],
    "Hình học không gian": ["Quan hệ vuông góc trong không gian"],
    "Hàm số và đạo hàm": ["Ứng dụng đạo hàm để khảo sát và vẽ đồ thị hàm số", "Đạo hàm"],
    "Mũ – Logarit": ["Hàm số mũ và hàm số lôgarit"],
    "Xác suất cổ điển": ["Tính xác suất theo định nghĩa cổ điển"],
  };
  const mapped = legacyMap[chapter];
  if (mapped) return mapped.some((c) => (chapterScores(text).get(c) ?? 0) > 0);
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
  sourceTitle: string,
  gradeHint = ""
): ExtractedQuestion[] {
  const examGrade = normalizeGrade(gradeHint) || inferGradeFromTitle(sourceTitle);
  const out: ExtractedQuestion[] = [];
  const push = (type: BankQuestionType, content: BankContent) => {
    if (!content || !String((content as { question?: string }).question || "").trim())
      return;
    const text = questionText(type, content);
    const chapter = autoTagChapter(text, examGrade);
    out.push({
      type,
      content: JSON.parse(JSON.stringify(content)) as BankContent,
      grade: examGrade || gradeOfChapter(chapter),
      chapter,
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
  grade?: string;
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
  chapters: string[] = [],
  grade = ""
): LevelMatrix {
  const out = normalizeLevelMatrix(null);
  const wanted = chapters.filter(Boolean);
  for (const q of pool) {
    if (grade && (q.grade || gradeOfChapter(q.chapter)) !== grade) continue;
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
  filters: { chapters?: string[]; grade?: string } = {},
  rng: () => number = Math.random
): LevelMatrixResult {
  const chapters = filters.chapters?.filter(Boolean) || [];
  const eligible = pool.filter(
    (q) =>
      (!filters.grade || (q.grade || gradeOfChapter(q.chapter)) === filters.grade) &&
      (chapters.length === 0 || chapters.includes(q.chapter))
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
  filters: { chapters?: string[]; levels?: string[]; grade?: string } = {},
  rng: () => number = Math.random
): MatrixResult {
  const chapters = filters.chapters?.filter(Boolean) || [];
  const levels = filters.levels?.filter(Boolean) || [];
  const eligible = pool.filter(
    (q) =>
      (!filters.grade || (q.grade || gradeOfChapter(q.chapter)) === filters.grade) &&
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
  filters: { chapters?: string[]; levels?: string[]; grade?: string } = {},
  rng: () => number = Math.random
): MatrixPoolItem | null {
  const chapters = filters.chapters?.filter(Boolean) || [];
  const levels = filters.levels?.filter(Boolean) || [];
  const exclude = new Set(excludeIds);
  const candidates = pool.filter(
    (q) =>
      q.type === type &&
      !exclude.has(q.id) &&
      (!filters.grade || (q.grade || gradeOfChapter(q.chapter)) === filters.grade) &&
      (chapters.length === 0 || chapters.includes(q.chapter)) &&
      (levels.length === 0 || levels.includes(q.level))
  );
  if (!candidates.length) return null;
  return candidates[Math.floor(rng() * candidates.length)];
}
