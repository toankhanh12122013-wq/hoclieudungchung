// Các prompt tiếng Việt dùng chung cho Gemini AI.
// Mọi công thức Toán trong output yêu cầu giữ dạng LaTeX trong $...$.
// PROMPT_GENERATE / PROMPT_GRADE là hàm vì cần chèn tham số từng lần gọi.

/** Bóc tách đề thi từ văn bản/ảnh thành JSON đúng hình dạng ExamParts. */
export const PROMPT_EXTRACT = `Bạn là trợ lý soạn đề thi cho giáo viên Việt Nam. Nhiệm vụ: đọc nội dung đề thi dưới đây (dạng văn bản hoặc ảnh chụp đề) và bóc tách thành JSON đúng cấu trúc sau, KHÔNG thêm giải thích ngoài JSON:

{
  "title": "Tên đề thi (suy ra từ nội dung, nếu không có thì để trống)",
  "subject": "Môn học, ví dụ: Toán",
  "grade": "Khối lớp, ví dụ: 12",
  "parts": {
    "mcq": [
      {"question": "Nội dung câu hỏi", "options": ["Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D"], "answer": 0, "points": 0.25}
    ],
    "tf": [
      {"question": "Nội dung câu hỏi", "statements": [{"text": "Ý a)", "answer": true}, {"text": "Ý b)", "answer": false}, {"text": "Ý c)", "answer": true}, {"text": "Ý d)", "answer": false}], "pointsPerStatement": 0.25}
    ],
    "short": [
      {"question": "Nội dung câu hỏi", "answer": "Đáp số đúng", "points": 0.5}
    ],
    "essay": [
      {"question": "Nội dung câu hỏi", "rubric": "Hướng dẫn chấm (nếu có)", "points": 1}
    ]
  }
}

Quy tắc:
- Chỉ trả về JSON hợp lệ, không bọc trong markdown, không thêm chữ giải thích.
- Giữ nguyên nội dung câu hỏi, kể cả công thức Toán viết dạng LaTeX trong $...$ (ví dụ $x^2+1$, $\\frac{a}{b}$). Không chuyển công thức thành văn bản thường.
- "answer" của trắc nghiệm là chỉ số 0–3 tương ứng đáp án đúng (A=0, B=1, C=2, D=3). Nếu đề gốc không ghi đáp án đúng, hãy chọn đáp án đúng theo kiến thức và ghi đúng nhất có thể.
- Mỗi câu Đúng/Sai phải có đúng 4 ý; nếu đề gốc thiếu ý thì suy ra từ ngữ cảnh, không được để trống.
- Điểm mặc định: trắc nghiệm 0.25/câu, Đúng/Sai 0.25/ý, trả lời ngắn 0.5/câu, tự luận 1/câu (kèm rubric nếu suy ra được). Nếu đề gốc ghi điểm khác thì dùng điểm của đề.
- Bỏ qua phần hướng dẫn chung, tiêu đề trường/lớp, họ tên học sinh... chỉ lấy câu hỏi.
- Nếu một phần không có câu nào thì để mảng rỗng [].
- Không bịa thêm câu hỏi không có trong đề.
- "explanation": TỐI ĐA 1-2 câu ngắn nêu ý chính/đáp số, không trình bày dài (ưu tiên tốc độ). Không suy ra được thì để "".
- Câu nào nhắc tới hình/đồ thị/bảng biến thiên kèm khối mã TikZ ngắn gọn trong câu hỏi dạng \`\`\`tikz ... \`\`\` (chỉ dùng \\draw, \\node, \\fill; đồ thị bằng \draw[domain=a:b, smooth] plot (\\x, {công thức})); tuyệt đối không viết \begin{tikzpicture} trần ngoài khối tikz, không ghi nhãn "A." vào nội dung đáp án, vectơ viết $\\overrightarrow{AB}$.
- Trong JSON, dấu gạch chéo của LaTeX phải escape thành \\ (ví dụ \\frac).`;

export interface GeneratePromptOptions {
  description: string;
  subject: string;
  grade: string;
  difficulty: string;
  durationMinutes: number;
  mcqCount: number;
  tfCount: number;
  shortCount?: number;
  essayCount?: number;
}

/** Sinh đề thi mới theo mô tả, đúng 4 phần, đúng số câu yêu cầu. */
export function PROMPT_GENERATE(opts: GeneratePromptOptions): string {
  const shortCount = opts.shortCount ?? 3;
  const essayCount = opts.essayCount ?? 2;
  return `Bạn là trợ lý soạn đề thi cho giáo viên Việt Nam. Hãy soạn một đề thi môn ${opts.subject}, khối lớp ${opts.grade}, độ khó ${opts.difficulty}, thời gian làm bài ${opts.durationMinutes} phút, theo đúng mô tả sau:

${opts.description}

Yêu cầu về cấu trúc — trả về CHỈ JSON hợp lệ theo đúng hình dạng sau, không thêm giải thích ngoài JSON:

{
  "title": "Tên đề thi ngắn gọn, phù hợp nội dung",
  "parts": {
    "mcq": [
      {"question": "Nội dung câu hỏi", "options": ["Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D"], "answer": 0, "points": 0.25}
    ],
    "tf": [
      {"question": "Nội dung câu hỏi", "statements": [{"text": "Ý a)", "answer": true}, {"text": "Ý b)", "answer": false}, {"text": "Ý c)", "answer": true}, {"text": "Ý d)", "answer": false}], "pointsPerStatement": 0.25}
    ],
    "short": [
      {"question": "Nội dung câu hỏi", "answer": "Đáp số đúng", "points": 0.5}
    ],
    "essay": [
      {"question": "Nội dung câu hỏi", "rubric": "Hướng dẫn chấm chi tiết", "points": 1}
    ]
  }
}

Số lượng bắt buộc:
- Phần I — Trắc nghiệm nhiều lựa chọn: đúng ${opts.mcqCount} câu, mỗi câu đúng 4 đáp án.
- Phần II — Đúng/Sai: đúng ${opts.tfCount} câu, mỗi câu đúng 4 ý.
- Phần III — Trả lời ngắn: đúng ${shortCount} câu, đáp số nên là số (hoặc phân số, căn thức) khi có thể.
- Phần IV — Tự luận: đúng ${essayCount} câu, mỗi câu kèm rubric chấm chi tiết.

Quy tắc:
- Mọi công thức Toán viết dạng LaTeX trong $...$ (ví dụ $x^2+1$, $\\frac{a}{b}$).
- Phân bố đáp án đúng của trắc nghiệm đều giữa A, B, C, D, không dồn vào một đáp án.
- Câu hỏi bám sát chương trình phổ thông Việt Nam, ngôn ngữ chuẩn xác, không gây hiểu lầm.
- Điểm mặc định: trắc nghiệm 0.25/câu, Đúng/Sai 0.25/ý, trả lời ngắn 0.5/câu, tự luận 1/câu.
- Không thêm câu nào ngoài số lượng yêu cầu.
- "explanation": TỐI ĐA 1-2 câu ngắn nêu ý chính/đáp số, không trình bày dài (ưu tiên tốc độ). Không suy ra được thì để "".
- Câu nào nhắc tới hình/đồ thị/bảng biến thiên kèm khối mã TikZ ngắn gọn trong câu hỏi dạng \`\`\`tikz ... \`\`\` (chỉ dùng \\draw, \\node, \\fill; đồ thị bằng \draw[domain=a:b, smooth] plot (\\x, {công thức})); tuyệt đối không viết \begin{tikzpicture} trần ngoài khối tikz, không ghi nhãn "A." vào nội dung đáp án, vectơ viết $\\overrightarrow{AB}$.
- Trong JSON, dấu gạch chéo của LaTeX phải escape thành \\ (ví dụ \\frac).`;
}

export interface GradePromptOptions {
  question: string;
  rubric?: string;
  maxScore: number;
  answer: string;
}

/** Chấm một câu tự luận theo rubric, trả JSON {score, maxScore, comment}. */
export function PROMPT_GRADE(opts: GradePromptOptions): string {
  return `Bạn là giáo viên chấm bài tự luận. Hãy chấm bài làm sau theo rubric và trả về CHỈ JSON hợp lệ dạng:
{"score": <số điểm, có thể lẻ 0.25>, "maxScore": ${opts.maxScore}, "comment": "<nhận xét bằng tiếng Việt>"}

Quy tắc:
- Chấm chặt theo rubric; bài làm đúng ý nào cho điểm ý đó; không cho điểm cảm tính.
- score nằm trong khoảng [0, ${opts.maxScore}].
- comment ngắn gọn, mang tính xây dựng, bằng tiếng Việt: chỉ rõ đúng/sai chỗ nào và gợi ý sửa.
- Nếu bài làm trống hoặc chỉ ghi "không biết" thì score = 0 và comment ghi rõ học sinh chưa làm bài.

Câu hỏi:
${opts.question}

Rubric / hướng dẫn chấm:
${opts.rubric?.trim() ? opts.rubric : "(Không có rubric — chấm theo đáp án chuẩn và lập luận đúng của môn học.)"}

Điểm tối đa: ${opts.maxScore}

Bài làm của học sinh:
${opts.answer}`;
}

/** Sinh đề tương tự từ đề gốc (cùng cấu trúc/độ khó, đổi số liệu và ngữ cảnh). */
export function PROMPT_SIMILAR(sourceJson: string): string {
  return `Bạn là trợ lý soạn đề thi cho giáo viên Việt Nam. Dưới đây là một đề thi gốc dạng JSON. Hãy soạn một đề MỚI tương tự: giữ nguyên cấu trúc 4 phần, số câu từng phần, dạng bài, độ khó và điểm từng câu; thay đổi số liệu, ngữ cảnh và cách hỏi để học sinh không học thuộc đáp án; đáp án đúng phân bố đều A/B/C/D. Trả về CHỈ JSON hợp lệ cùng hình dạng {title, parts:{mcq, tf, short, essay}}, không giải thích ngoài JSON. Mọi công thức LaTeX trong $...$; câu nhắc hình/đồ thị/bảng biến thiên phải kèm khối \`\`\`tikz ... \`\`\`; mỗi câu kèm "explanation" ngắn; không ghi nhãn "A." vào đáp án; vectơ $\\overrightarrow{AB}$; trong JSON escape dấu gạch chéo thành \\\\.

ĐỀ GỐC:
${sourceJson}`;
}
