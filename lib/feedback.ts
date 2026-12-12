// Phản hồi giáo viên -> học sinh: mẫu nhận xét nhanh, câu sai của một bài,
// chương yếu + gợi ý luyện tập. Hàm thuần để kiểm thử.
import type { ExamParts, StudentAnswers } from "./exam-types";
import { autoTagChapter } from "./question-bank";
import { shortAnswerCorrect } from "./scoring";
import { aggregateStudents, type AttemptData } from "./analytics";

export const FEEDBACK_TEMPLATES = [
  "Em làm tốt rồi, cố gắng giữ phong độ nhé! Thầy tin em sẽ tiến bộ hơn nữa.",
  "Bài này em sai chủ yếu ở phần thầy ghi bên dưới. Em xem lại lời giải các câu sai, làm lại một lượt rồi báo thầy nhé.",
  "Em cần ôn kỹ chương yếu bên dưới: đọc lại lý thuyết, làm 10 câu luyện tập từ dễ đến khó, chỗ nào chưa hiểu hỏi thầy ngay.",
  "Kết quả chưa như mong muốn nhưng không sao, quan trọng là sửa được lỗi sai. Em tập trung ôn phần yếu, lần sau sẽ tốt hơn.",
  "Em tiến bộ rõ so với lần trước. Thầy khen em! Tiếp tục phát huy và thử sức các câu vận dụng cao nhé.",
  "Em còn bỏ trống một số câu. Lần sau em phân bổ thời gian tốt hơn, câu khó để sau, đừng bỏ trống nhé.",
];

export interface WrongItem {
  part: string; num: number; question: string; chapter: string;
  yours: string; correct: string; explanation: string; blank: boolean;
}
const LETTERS = ["A", "B", "C", "D"];

/** Danh sách câu sai/bỏ trống của một bài (Phần I–III), kèm đáp án đúng + lời giải nếu có. */
export function wrongReview(parts: ExamParts, answers: StudentAnswers): WrongItem[] {
  const out: WrongItem[] = [];
  parts.mcq.forEach((q, i) => {
    const g = answers.mcq?.[q.id];
    if (g === q.answer) return;
    out.push({ part: "Phần I", num: i + 1, question: q.question,
      chapter: autoTagChapter(`${q.question} ${(q.options ?? []).join(" ")}`),
      yours: g === undefined ? "(bỏ trống)" : `${LETTERS[g]}. ${q.options[g] ?? ""}`,
      correct: `${LETTERS[q.answer]}. ${q.options[q.answer] ?? ""}`,
      explanation: q.explanation ?? "", blank: g === undefined });
  });
  parts.tf.forEach((q, i) => {
    const g = answers.tf?.[q.id] ?? [];
    q.statements.forEach((s, j) => {
      if (g[j] === s.answer) return;
      out.push({ part: "Phần II", num: i + 1, question: `${q.question} — ${"abcd"[j]}) ${s.text}`,
        chapter: autoTagChapter(`${q.question} ${q.statements.map((x) => x.text).join(" ")}`),
        yours: g[j] == null ? "(bỏ trống)" : g[j] ? "Đúng" : "Sai",
        correct: s.answer ? "Đúng" : "Sai",
        explanation: q.explanation ?? "", blank: g[j] == null });
    });
  });
  parts.short.forEach((q, i) => {
    const g = answers.short?.[q.id] ?? "";
    if (shortAnswerCorrect(q.answer, g)) return;
    out.push({ part: "Phần III", num: i + 1, question: q.question,
      chapter: autoTagChapter(q.question),
      yours: g.trim() ? g : "(bỏ trống)", correct: q.answer,
      explanation: q.explanation ?? "", blank: !g.trim() });
  });
  return out;
}

/** Chương yếu nhất từ các bài đã nộp của một học sinh (sai >=40%, tối thiểu 3 lượt). */
export function weakChaptersOf(attempts: AttemptData[]) {
  const { students } = aggregateStudents(attempts);
  return students[0]?.weakChapters ?? [];
}

export function practiceSuggestion(chapter: string): string {
  return `Ôn ${chapter}: đọc lại lý thuyết trong sách, xem lại các câu sai chương này ở dưới, làm thêm 10 câu luyện tập (dễ trước, khó sau) rồi nhờ bạn kèm hoặc hỏi thầy chỗ chưa hiểu.`;
}

export interface ExamChapterInfo { examId: number; title: string; chapters: Record<string, number>; total: number }
/** Đếm câu theo chương trong một đề (để gợi ý đề luyện đúng chương yếu). */
export function examChapters(parts: ExamParts): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (text: string) => { const c = autoTagChapter(text); if (c !== "Chưa phân loại") out[c] = (out[c] ?? 0) + 1; };
  parts.mcq.forEach((q) => add(`${q.question} ${(q.options ?? []).join(" ")}`));
  parts.tf.forEach((q) => add(`${q.question} ${q.statements.map((s) => s.text).join(" ")}`));
  parts.short.forEach((q) => add(q.question));
  return out;
}
/** Xếp hạng đề theo số câu thuộc chương yếu + tên đề chứa tên chương. */
export function rankPracticeExams<T extends ExamChapterInfo>(exams: T[], weak: string[]): (T & { matchCount: number; reason: string })[] {
  if (!weak.length) return [];
  return exams.map((e) => {
    const matchCount = weak.reduce((n, c) => n + (e.chapters[c] ?? 0), 0);
    const titleHit = weak.some((c) => e.title.toLowerCase().includes(c.toLowerCase().split("–")[0].trim()));
    return { ...e, matchCount, reason: matchCount > 0
      ? `Có ${matchCount} câu thuộc chương em cần ôn (${weak.filter((c) => e.chapters[c]).join(", ")})`
      : titleHit ? "Tên đề khớp chương em cần ôn" : "", titleHit };
  }).filter((e) => e.matchCount > 0 || e.titleHit)
    .sort((a, b) => b.matchCount - a.matchCount).slice(0, 5);
}
