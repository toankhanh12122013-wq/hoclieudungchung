// Logic thuần cho đề thi thử: gỡ đáp án trước khi phát đề, xét đáp án sau
// khi nộp, bảng xếp hạng, giới hạn lượt làm. Tách riêng để kiểm thử độc lập.
import type { ExamParts, StudentAnswers } from "./exam-types";
import { shortAnswerCorrect } from "./scoring";

// Khung giờ / lượt làm dùng chung với phòng thi ở lib/exam-window.ts;
// giữ tên cũ ở đây để các nơi đang import từ lib/mock không phải sửa.
export {
  canStartAttempt,
  windowState as mockWindowState,
  type WindowState as MockWindowState,
} from "./exam-window";

/** Chuẩn hoá tên + lớp để đếm lượt làm (không phân biệt hoa/thường, khoảng trắng). */
export function studentKey(name: string, className: string): string {
  return `${name.trim().toLowerCase().replace(/\s+/g, " ")}|${className
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")}`;
}

/**
 * Gỡ đáp án/lời giải khỏi đề trước khi gửi cho học sinh.
 * Khác phòng thi cũ (đáp án đi kèm đề), đề thi thử không lộ đáp án ở client.
 */
export function stripAnswers(parts: ExamParts): ExamParts {
  return {
    mcq: parts.mcq.map((q) => ({ ...q, answer: -1, explanation: undefined })),
    tf: parts.tf.map((q) => ({
      ...q,
      explanation: undefined,
      statements: q.statements.map((s) => ({ text: s.text, answer: false })),
    })),
    short: parts.short.map((q) => ({ ...q, answer: "", explanation: undefined })),
    essay: parts.essay.map((q) => ({
      ...q,
      rubric: undefined,
      explanation: undefined,
    })),
    // Giữ cài đặt thang điểm để học sinh thấy đúng cách chấm của đề.
    ...(parts.tfScoring ? { tfScoring: parts.tfScoring } : {}),
  };
}

export interface ReviewItem {
  part: "mcq" | "tf" | "short" | "essay";
  id: string;
  correct: boolean | null; // null = tự luận chờ chấm
  correctText: string;
  explanation: string;
}

const LETTERS = ["A", "B", "C", "D"];

/** Xét đúng/sai từng câu để hiện sau khi nộp (khi giáo viên bật xem đáp án). */
export function buildReview(
  parts: ExamParts,
  answers: StudentAnswers
): ReviewItem[] {
  const out: ReviewItem[] = [];
  for (const q of parts.mcq) {
    out.push({
      part: "mcq",
      id: q.id,
      correct: answers.mcq?.[q.id] === q.answer,
      correctText: `Đáp án đúng: ${LETTERS[q.answer] ?? "?"}`,
      explanation: q.explanation ?? "",
    });
  }
  for (const q of parts.tf) {
    const given = answers.tf?.[q.id] ?? [];
    const all = q.statements.every((s, i) => given[i] === s.answer);
    out.push({
      part: "tf",
      id: q.id,
      correct: all,
      correctText:
        "Đáp án đúng: " +
        q.statements
          .map((s, i) => `${String.fromCharCode(97 + i)}) ${s.answer ? "Đúng" : "Sai"}`)
          .join(", "),
      explanation: q.explanation ?? "",
    });
  }
  for (const q of parts.short) {
    const given = answers.short?.[q.id] ?? "";
    out.push({
      part: "short",
      id: q.id,
      correct: given.trim() !== "" && shortAnswerCorrect(q.answer, given),
      correctText: `Đáp án đúng: ${q.answer}`,
      explanation: q.explanation ?? "",
    });
  }
  for (const q of parts.essay) {
    out.push({
      part: "essay",
      id: q.id,
      correct: null,
      correctText: "Phần tự luận chờ giáo viên chấm.",
      explanation: q.explanation ?? q.rubric ?? "",
    });
  }
  return out;
}

export interface LeaderboardRow {
  studentName: string;
  className: string;
  score: number;
  durationSeconds: number | null;
  submittedAt: string;
}

/** Xếp hạng: điểm cao trước; bằng điểm thì làm nhanh hơn đứng trước. Mỗi học sinh lấy lượt tốt nhất. */
export function buildLeaderboard(
  rows: (LeaderboardRow & { key: string })[],
  limit = 50
): LeaderboardRow[] {
  const best = new Map<string, LeaderboardRow & { key: string }>();
  for (const r of rows) {
    const cur = best.get(r.key);
    if (
      !cur ||
      r.score > cur.score ||
      (r.score === cur.score &&
        (r.durationSeconds ?? Infinity) < (cur.durationSeconds ?? Infinity))
    ) {
      best.set(r.key, r);
    }
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.durationSeconds ?? Infinity) - (b.durationSeconds ?? Infinity) ||
        a.submittedAt.localeCompare(b.submittedAt)
    )
    .slice(0, limit)
    .map((r) => ({
      studentName: r.studentName,
      className: r.className,
      score: r.score,
      durationSeconds: r.durationSeconds,
      submittedAt: r.submittedAt,
    }));
}
