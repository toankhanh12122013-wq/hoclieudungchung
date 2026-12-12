import { NextResponse } from "next/server";
import { and, count, desc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { questions, teachers } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";
// Thống kê/chuyên đề ngân hàng ít đổi: nhớ đệm 30 giây theo giáo viên+scope,
// mỗi lần lọc/phân trang chỉ còn 2 truy vấn (danh sách + tổng số).
const statsCache = new Map<string, { at: number; statRows: unknown[]; chapterRows: unknown[]; levelRows: unknown[] }>();

/**
 * GET — ngân hàng câu hỏi thấy được: câu của mình + câu đồng nghiệp chia sẻ.
 * Lọc trên máy chủ + phân trang (mặc định 30 câu/trang) cho nhẹ:
 * ?type=mcq|tf|short &chapter= &level= &q= &scope=mine|shared|all
 * &page=1 &pageSize=30 (tối đa 100)
 */
export async function GET(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type") || "";
  const chapter = sp.get("chapter") || "";
  const grade = sp.get("grade") || "";
  const level = sp.get("level") || "";
  const q = (sp.get("q") || "").trim();
  const scope = sp.get("scope") || "all";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize")) || 30));
  try {
    const visible =
      scope === "mine"
        ? eq(questions.teacherId, session.id)
        : scope === "shared"
          ? and(eq(questions.shared, true), ne(questions.teacherId, session.id))
          : or(
              eq(questions.teacherId, session.id),
              eq(questions.shared, true)
            );
    const conds = [visible];
    if (type) conds.push(eq(questions.type, type));
    if (chapter) conds.push(eq(questions.chapter, chapter));
    if (grade) conds.push(eq(questions.grade, grade));
    if (level) conds.push(eq(questions.level, level));
    if (q) {
      conds.push(
        or(
          ilike(questions.sourceTitle, `%${q}%`),
          ilike(questions.chapter, `%${q}%`),
          sql`${questions.content}::text ILIKE ${`%${q}%`}`
        )!
      );
    }
    const where = and(...conds);
    const cacheKey = `${session.id}|${scope}`;
    const cachedStats = statsCache.get(cacheKey);
    const freshStats = cachedStats && Date.now() - cachedStats.at < 30_000 ? cachedStats : null;
    const [rows, totalRows, statRows, chapterRows, levelRows] = await Promise.all([
      db
        .select({
          id: questions.id,
          teacherId: questions.teacherId,
          type: questions.type,
          content: questions.content,
          grade: questions.grade,
          chapter: questions.chapter,
          level: questions.level,
          sourceTitle: questions.sourceTitle,
          shared: questions.shared,
          createdAt: questions.createdAt,
          ownerName: teachers.name,
        })
        .from(questions)
        .leftJoin(teachers, eq(teachers.id, questions.teacherId))
        .where(where)
        .orderBy(desc(questions.createdAt), desc(questions.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.select({ n: count() }).from(questions).where(where),
      // Thống kê toàn bộ phần thấy được (không theo bộ lọc), đếm bằng SQL.
      freshStats ? Promise.resolve(freshStats.statRows as never[]) : db
        .select({
          total: count(),
          mine: sql<number>`count(*) filter (where ${questions.teacherId} = ${session.id})::int`,
          mineShared: sql<number>`count(*) filter (where ${questions.teacherId} = ${session.id} and ${questions.shared} = true)::int`,
          mcq: sql<number>`count(*) filter (where ${questions.type} = 'mcq')::int`,
          tf: sql<number>`count(*) filter (where ${questions.type} = 'tf')::int`,
          short: sql<number>`count(*) filter (where ${questions.type} = 'short')::int`,
          unclassified: sql<number>`count(*) filter (where ${questions.chapter} = 'Chưa phân loại' or ${questions.level} = 'Chưa phân loại')::int`,
          grade10: sql<number>`count(*) filter (where ${questions.grade} = '10')::int`,
          grade11: sql<number>`count(*) filter (where ${questions.grade} = '11')::int`,
          grade12: sql<number>`count(*) filter (where ${questions.grade} = '12')::int`,
        })
        .from(questions)
        // Thống kê luôn tính trên của mình + dùng chung, không theo scope lọc,
        // để số câu của mình / đã chia sẻ không nhảy về 0 khi lọc "chỉ dùng chung".
        .where(
          or(eq(questions.teacherId, session.id), eq(questions.shared, true))
        ),
      freshStats ? Promise.resolve(freshStats.chapterRows as never[]) : db
        .selectDistinct({ chapter: questions.chapter })
        .from(questions)
        .where(visible),
      // Số câu sẵn có dạng × mức độ để đặt ma trận (của mình + dùng chung).
      freshStats ? Promise.resolve(freshStats.levelRows as never[]) : db
        .select({
          type: questions.type,
          level: questions.level,
          n: count(),
        })
        .from(questions)
        .where(
          or(eq(questions.teacherId, session.id), eq(questions.shared, true))
        )
        .groupBy(questions.type, questions.level),
    ]);
    if (!freshStats) statsCache.set(cacheKey, { at: Date.now(), statRows, chapterRows, levelRows });
    const byTypeLevel: Record<string, Record<string, number>> = {};
    for (const r of levelRows) {
      byTypeLevel[r.type] = byTypeLevel[r.type] || {};
      byTypeLevel[r.type][r.level] = r.n;
    }
    const total = totalRows[0]?.n ?? 0;
    return NextResponse.json({
      stats: {
        ...(statRows[0] ?? {
          total: 0, mine: 0, mineShared: 0, mcq: 0, tf: 0, short: 0, unclassified: 0,
        }),
        byTypeLevel,
      },
      chapters: chapterRows.map((r) => r.chapter).sort(),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      questions: rows.map((r) => ({
        id: r.id,
        type: r.type,
        content: r.content,
        grade: r.grade,
        chapter: r.chapter,
        level: r.level,
        sourceTitle: r.sourceTitle,
        shared: r.shared,
        isMine: r.teacherId === session.id,
        ownerName: r.ownerName ?? "Giáo viên",
        createdAt: r.createdAt,
      })),
    });
  } catch (e) {
    return errorResponse(
      e instanceof Error
        ? `${e.message} (nếu chưa chạy SQL ngân hàng câu hỏi trong Neon, hãy chạy file chay-trong-neon-ngan-hang-cau-hoi.sql trước)`
        : "Không tải được ngân hàng câu hỏi.",
      500
    );
  }
}
