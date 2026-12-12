import {
  rawTotalPoints,
  tfScoringFractions,
  type EssayScores,
  type ExamParts,
  type StudentAnswers,
} from "./exam-types";

/** Chuẩn hoá đáp số trả lời ngắn: bỏ khoảng trắng, thống nhất dấu thập phân. */
export function normalizeShortAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/,/g, ".").replace(/\s+/g, "");
}

export function shortAnswerCorrect(
  expected: string,
  given: string
): boolean {
  const e = normalizeShortAnswer(expected);
  const g = normalizeShortAnswer(given);
  if (e === g) return true;
  const en = Number(e);
  const gn = Number(g);
  if (!Number.isNaN(en) && !Number.isNaN(gn)) {
    return Math.abs(en - gn) < 1e-9;
  }
  return false;
}

export interface ScoreResult {
  mcqEarned: number;
  mcqTotal: number;
  tfEarned: number;
  tfTotal: number;
  shortEarned: number;
  shortTotal: number;
  /** null khi chưa có câu tự luận nào được chấm. */
  essayEarned: number | null;
  essayTotal: number;
  rawEarned: number;
  rawTotal: number;
  /** Điểm đã quy về thang của đề (mặc định 10) — chỉ có khi đã chấm xong tự luận. */
  scaledTotal: number | null;
  /** Phần điểm trắc nghiệm đã quy về thang (đóng góp vào tổng), luôn có. */
  autoScaled: number;
  fullyGraded: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Chấm tự động Phần I–III; Phần IV cộng theo essayScores đã chấm.
 * Tổng điểm được quy tuyến tính về thang totalPoints của đề.
 */
export function scoreSubmission(
  parts: ExamParts,
  answers: StudentAnswers,
  essayScores: EssayScores = {},
  totalPoints = 10
): ScoreResult {
  let mcqEarned = 0;
  let mcqTotal = 0;
  for (const q of parts.mcq) {
    mcqTotal += q.points || 0;
    if (answers.mcq && answers.mcq[q.id] === q.answer) {
      mcqEarned += q.points || 0;
    }
  }

  let tfEarned = 0;
  let tfTotal = 0;
  for (const q of parts.tf) {
    const per = q.pointsPerStatement || 0.25;
    const maxPoints = per * q.statements.length;
    tfTotal += maxPoints;
    const given = answers.tf?.[q.id];
    if (given) {
      const correctCount = q.statements.filter(
        (s, i) => given[i] === s.answer
      ).length;
      if (q.statements.length === 4) {
        // Thang điểm theo cài đặt của đề (parts.tfScoring): mặc định
        // thang Bộ GD&ĐT 0,1/0,25/0,5/1; giáo viên có thể chọn đều
        // 0,25đ mỗi ý hoặc tùy chỉnh trong trang soạn đề.
        const fractions = tfScoringFractions(parts.tfScoring);
        tfEarned += fractions[correctCount] * maxPoints;
      } else {
        tfEarned += correctCount * per;
      }
    }
  }

  let shortEarned = 0;
  let shortTotal = 0;
  for (const q of parts.short) {
    shortTotal += q.points || 0;
    const given = answers.short?.[q.id];
    if (typeof given === "string" && shortAnswerCorrect(q.answer, given)) {
      shortEarned += q.points || 0;
    }
  }

  let essayTotal = 0;
  let essayEarnedSum = 0;
  let gradedCount = 0;
  for (const q of parts.essay) {
    essayTotal += q.points || 0;
    const s = essayScores[q.id];
    if (typeof s === "number") {
      essayEarnedSum += s;
      gradedCount += 1;
    }
  }
  const fullyGraded =
    parts.essay.length === 0 || gradedCount === parts.essay.length;
  const essayEarned = parts.essay.length === 0 ? 0 : fullyGraded ? essayEarnedSum : null;

  const autoEarned = mcqEarned + tfEarned + shortEarned;
  const rawTotal = rawTotalPoints(parts);
  const rawEarned = autoEarned + (essayEarned ?? 0);
  const autoScaled =
    rawTotal > 0 ? round2((autoEarned / rawTotal) * totalPoints) : 0;
  const scaledTotal =
    fullyGraded && rawTotal > 0
      ? round2((rawEarned / rawTotal) * totalPoints)
      : null;

  return {
    mcqEarned,
    mcqTotal,
    tfEarned,
    tfTotal,
    shortEarned,
    shortTotal,
    essayEarned,
    essayTotal,
    rawEarned,
    rawTotal,
    scaledTotal,
    autoScaled,
    fullyGraded,
  };
}
