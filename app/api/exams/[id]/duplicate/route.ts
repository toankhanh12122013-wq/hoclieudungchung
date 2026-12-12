import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { exams } from "@/lib/db/schema";
import { canViewExam, copyExamTitle, deepCopyParts } from "@/lib/sharing";
import { emptyParts, type ExamParts } from "@/lib/exam-types";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/** POST — nhân bản / sao chép đề về kho của mình: đề của mình hoặc đề
 *  đồng nghiệp đã chia sẻ. Bản sao thuộc về người sao chép, shared=false,
 *  trạng thái draft, tiêu đề thêm " (bản sao)". */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Mã đề không hợp lệ.", 400);
  try {
    const rows = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
    const src = rows[0];
    if (!src || !canViewExam(src, session.id)) {
      return errorResponse("Không tìm thấy đề thi hoặc đề chưa được chia sẻ.", 404);
    }
    const parts = deepCopyParts((src.parts ?? emptyParts()) as ExamParts);
    const inserted = await db
      .insert(exams)
      .values({
        teacherId: session.id,
        title: copyExamTitle(src.title),
        subject: src.subject,
        grade: src.grade,
        durationMinutes: src.durationMinutes,
        totalPoints: src.totalPoints,
        status: "draft",
        shared: false,
        parts,
      })
      .returning();
    const e = inserted[0];
    return NextResponse.json(
      {
        exam: {
          id: e.id,
          title: e.title,
          subject: e.subject,
          grade: e.grade,
          durationMinutes: e.durationMinutes,
          totalPoints: Number(e.totalPoints),
          status: e.status,
          shared: e.shared,
          isMine: true,
          questionCount:
            parts.mcq.length +
            parts.tf.length +
            parts.short.length +
            parts.essay.length,
          parts,
          createdAt: e.createdAt,
          updatedAt: e.updatedAt,
        },
      },
      { status: 201 }
    );
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không nhân bản được đề thi.",
      500
    );
  }
}
