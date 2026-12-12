// Dựng ExamParts từ danh sách câu đã bốc trong ngân hàng (bản xem trước
// ma trận chưa lưu thành đề) để xuất Word / in PDF ngay trong trang
// Ngân hàng câu hỏi. Id câu xác định (bank-<id>) + seed theo danh sách
// câu nên xuất Word và in PDF cùng một bản xem trước ra cùng mã trộn.
import { eq, or } from "drizzle-orm";
import { getDb } from "./db";
import { questions } from "./db/schema";
import {
  buildPartsFromPicked,
  type BankQuestionType,
  type MatrixPoolItem,
} from "./question-bank";
import type { ExamParts } from "./exam-types";

export async function loadPreviewParts(
  teacherId: number,
  pickedIds: number[]
): Promise<{ parts: ExamParts; seed: string } | null> {
  const ids = pickedIds.filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length || ids.length > 200) return null;
  const db = getDb();
  const rows = await db
    .select()
    .from(questions)
    .where(or(eq(questions.teacherId, teacherId), eq(questions.shared, true)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const picked: MatrixPoolItem[] = [];
  for (const id of ids) {
    const r = byId.get(id);
    if (!r) return null;
    picked.push({
      id: r.id,
      type: r.type as BankQuestionType,
      chapter: r.chapter,
      level: r.level,
      content: r.content,
    });
  }
  return {
    parts: buildPartsFromPicked(picked, true),
    seed: `preview-${ids.join("-")}`,
  };
}
