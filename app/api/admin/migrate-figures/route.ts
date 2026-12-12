import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { exams, questions } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import {
  convertFiguresToBlob,
  figureStorageConfigured,
} from "@/lib/figure-blob";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST — chuyển hình nhúng base64 trong đề + ngân hàng câu hỏi cũ
 * thành file ảnh trên Cloudflare R2 (dự phòng Vercel Blob), mỗi lần một lô nhỏ. Trang quản trị
 * gọi lặp lại tới khi remaining = 0.
 */
export async function POST() {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  if (session.role !== "admin")
    return errorResponse("Chỉ quản trị viên chuyển hình được.", 403);
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  if (!figureStorageConfigured())
    return errorResponse(
      "Chưa cấu hình kho hình R2 (5 biến R2_* trên Vercel) hoặc Blob dự phòng, rồi Redeploy.",
      503
    );
  let converted = 0;
  let failed = 0;
  let examsDone = 0;
  let questionsDone = 0;
  const examRows = await db
    .select({ id: exams.id, parts: exams.parts })
    .from(exams)
    .where(sql`${exams.parts}::text LIKE '%data:image%'`)
    .limit(15);
  for (const row of examRows) {
    const r = await convertFiguresToBlob(row.parts);
    converted += r.converted;
    failed += r.failed;
    if (r.converted > 0) {
      await db
        .update(exams)
        .set({ parts: r.value, updatedAt: new Date() })
        .where(eq(exams.id, row.id));
      examsDone++;
    }
  }
  const qRows = await db
    .select({ id: questions.id, content: questions.content })
    .from(questions)
    .where(sql`${questions.content}::text LIKE '%data:image%'`)
    .limit(100);
  for (const row of qRows) {
    const r = await convertFiguresToBlob(row.content);
    converted += r.converted;
    failed += r.failed;
    if (r.converted > 0) {
      await db
        .update(questions)
        .set({ content: r.value as never })
        .where(eq(questions.id, row.id));
      questionsDone++;
    }
  }
  const remainRows = (await db.execute(sql`
    SELECT
      (SELECT count(*) FROM exams WHERE parts::text LIKE '%data:image%')
      + (SELECT count(*) FROM questions WHERE content::text LIKE '%data:image%')
      AS n
  `)) as unknown as { rows?: { n: string | number }[] } | { n: string | number }[];
  const list = Array.isArray(remainRows) ? remainRows : remainRows.rows ?? [];
  const remaining = Number(list[0]?.n ?? 0);
  return NextResponse.json({
    ok: true,
    converted,
    failed,
    examsDone,
    questionsDone,
    remaining,
    message:
      remaining === 0
        ? "Đã chuyển hết hình thành file ảnh trên Blob."
        : `Đã chuyển ${converted} hình, còn ${remaining} đề/câu chứa hình nhúng, bấm tiếp để chuyển lô sau.`,
  });
}
