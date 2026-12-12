import { NextResponse } from "next/server";
import { and, count, eq, ne } from "drizzle-orm";
import { questions } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

const TYPES = ["mcq", "tf", "short"];

/**
 * POST — chia sẻ / bỏ chia sẻ hàng loạt câu của chính mình cho giáo viên.
 * Body: { shared: boolean, type?, chapter?, level? }
 * Không kèm bộ lọc = áp cho tất cả câu của mình. Chỉ chủ sở hữu,
 * không bao giờ đụng câu của đồng nghiệp.
 */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body?.shared !== "boolean")
      return errorResponse("Thiếu trạng thái chia sẻ.", 400);
    const shared: boolean = body.shared;
    const type = typeof body.type === "string" ? body.type.trim() : "";
    const chapter =
      typeof body.chapter === "string" ? body.chapter.trim().slice(0, 128) : "";
    const grade = ["10", "11", "12"].includes(String(body?.grade)) ? String(body.grade) : "";
    const level =
      typeof body.level === "string" ? body.level.trim().slice(0, 32) : "";
    if (type && !TYPES.includes(type))
      return errorResponse("Dạng câu không hợp lệ.", 400);

    const conds = [
      eq(questions.teacherId, session.id),
      // Chỉ cập nhật câu chưa ở trạng thái đích để đếm đúng số câu thay đổi.
      ne(questions.shared, shared),
    ];
    if (type) conds.push(eq(questions.type, type));
    if (chapter) conds.push(eq(questions.chapter, chapter));
    if (grade) conds.push(eq(questions.grade, grade));
    if (level) conds.push(eq(questions.level, level));

    const updated = await db
      .update(questions)
      .set({ shared })
      .where(and(...conds))
      .returning({ id: questions.id });

    const [mineRows, sharedRows] = await Promise.all([
      db
        .select({ n: count() })
        .from(questions)
        .where(eq(questions.teacherId, session.id)),
      db
        .select({ n: count() })
        .from(questions)
        .where(
          and(eq(questions.teacherId, session.id), eq(questions.shared, true))
        ),
    ]);
    const mine = mineRows[0]?.n ?? 0;
    const mineShared = sharedRows[0]?.n ?? 0;
    const filtered = Boolean(type || chapter || level || grade);
    const message = shared
      ? updated.length > 0
        ? `Đã chia sẻ thêm ${updated.length} câu${filtered ? " theo bộ lọc" : ""}. Hiện ${mineShared}/${mine} câu của thầy đang được chia sẻ cho giáo viên.`
        : `Không có câu mới nào cần chia sẻ. Hiện ${mineShared}/${mine} câu của thầy đang được chia sẻ cho giáo viên.`
      : updated.length > 0
        ? `Đã bỏ chia sẻ ${updated.length} câu${filtered ? " theo bộ lọc" : ""}. Hiện còn ${mineShared}/${mine} câu của thầy đang được chia sẻ.`
        : `Không có câu nào đang chia sẻ${filtered ? " theo bộ lọc" : ""} để bỏ. Hiện ${mineShared}/${mine} câu của thầy đang được chia sẻ.`;
    return NextResponse.json({
      ok: true,
      updated: updated.length,
      mine,
      mineShared,
      message,
    });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không chia sẻ hàng loạt được.",
      500
    );
  }
}
