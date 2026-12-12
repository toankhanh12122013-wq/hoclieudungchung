import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { exams, teachers } from "@/lib/db/schema";
import { canViewExam } from "@/lib/sharing";
import type { Db } from "@/lib/db";
import { emptyParts, normalizeTfScoring, type ExamParts } from "@/lib/exam-types";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import { convertFiguresToBlob } from "@/lib/figure-blob";
import { trackPayload } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function ownExam(db: Db, teacherId: number, id: number) {
  const rows = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, id), eq(exams.teacherId, teacherId)))
    .limit(1);
  return rows[0] ?? null;
}

function normalizeParts(input: unknown): ExamParts {
  const p = (input ?? {}) as Partial<ExamParts>;
  const tfScoring = normalizeTfScoring(p.tfScoring);
  return {
    mcq: Array.isArray(p.mcq) ? p.mcq : [],
    tf: Array.isArray(p.tf) ? p.tf : [],
    short: Array.isArray(p.short) ? p.short : [],
    essay: Array.isArray(p.essay) ? p.essay : [],
    ...(tfScoring ? { tfScoring } : {}),
  };
}

function toJson(
  e: typeof exams.$inferSelect,
  extra: { isMine?: boolean; ownerName?: string } = {}
) {
  const parts = (e.parts ?? emptyParts()) as ExamParts;
  return {
    id: e.id,
    title: e.title,
    subject: e.subject,
    grade: e.grade,
    durationMinutes: e.durationMinutes,
    totalPoints: Number(e.totalPoints),
    status: e.status,
    shared: e.shared,
    isMine: extra.isMine ?? true,
    ownerName: extra.ownerName ?? "Giáo viên",
    questionCount:
      parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length,
    parts,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

type Ctx = { params: Promise<{ id: string }> };

function parseId(params: Ctx["params"]) {
  return params.then((p) => Number(p.id));
}

/** GET — chi tiết 1 đề: đề của mình, hoặc đề đồng nghiệp đã chia sẻ (chỉ xem). */
export async function GET(_req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = await parseId(params);
  if (!Number.isInteger(id)) return errorResponse("Mã đề không hợp lệ.", 400);
  try {
    const rows = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
    const e = rows[0];
    if (!e || !canViewExam(e, session.id))
      return errorResponse("Không tìm thấy đề thi hoặc đề chưa được chia sẻ.", 404);
    const ownerRows = await db
      .select({ name: teachers.name })
      .from(teachers)
      .where(eq(teachers.id, e.teacherId))
      .limit(1);
    const payload = {
      exam: toJson(e, {
        isMine: e.teacherId === session.id,
        ownerName: ownerRows[0]?.name ?? "Giáo viên",
      }),
    };
    void trackPayload(db, JSON.stringify(payload).length);
    return NextResponse.json(payload);
  } catch (err) {
    return errorResponse(
      err instanceof Error ? err.message : "Không tải được đề thi.",
      500
    );
  }
}

/** PATCH — sửa đề (title/subject/grade/durationMinutes/totalPoints/status/parts). */
export async function PATCH(req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = await parseId(params);
  if (!Number.isInteger(id)) return errorResponse("Mã đề không hợp lệ.", 400);
  try {
    const e = await ownExam(db, session.id, id);
    if (!e) return errorResponse("Không tìm thấy đề thi hoặc không phải đề của bạn.", 404);
    const body = await req.json().catch(() => ({}));
    const patch: Partial<typeof exams.$inferInsert> = { updatedAt: new Date() };
    if (typeof body?.title === "string" && body.title.trim()) {
      patch.title = body.title.trim();
    }
    if (typeof body?.subject === "string" && body.subject.trim()) {
      patch.subject = body.subject.trim();
    }
    if (typeof body?.grade === "string" && body.grade.trim()) {
      patch.grade = body.grade.trim();
    }
    const durationMinutes = Number(body?.durationMinutes);
    if (Number.isFinite(durationMinutes) && durationMinutes > 0) {
      patch.durationMinutes = Math.round(durationMinutes);
    }
    const totalPoints = Number(body?.totalPoints);
    if (Number.isFinite(totalPoints) && totalPoints > 0) {
      patch.totalPoints = String(totalPoints);
    }
    if (body?.status === "draft" || body?.status === "published") {
      patch.status = body.status;
    }
    if (typeof body?.shared === "boolean") {
      patch.shared = body.shared;
    }
    if (body?.parts !== undefined) {
      patch.parts = (await convertFiguresToBlob(normalizeParts(body.parts))).value;
    }
    const updated = await db
      .update(exams)
      .set(patch)
      .where(eq(exams.id, id))
      .returning();
    return NextResponse.json({ exam: toJson(updated[0]) });
  } catch (err) {
    return errorResponse(
      err instanceof Error ? err.message : "Không lưu được đề thi.",
      500
    );
  }
}

/** DELETE — xóa đề (chỉ đề của mình). */
export async function DELETE(_req: Request, { params }: Ctx) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = await parseId(params);
  if (!Number.isInteger(id)) return errorResponse("Mã đề không hợp lệ.", 400);
  try {
    const e = await ownExam(db, session.id, id);
    if (!e) return errorResponse("Không tìm thấy đề thi hoặc không phải đề của bạn.", 404);
    await db.delete(exams).where(eq(exams.id, id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(
      err instanceof Error ? err.message : "Không xóa được đề thi.",
      500
    );
  }
}
