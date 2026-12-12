import { NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { exams } from "@/lib/db/schema";
import { normalizeExamParts } from "@/lib/gemini";
import { convertFiguresToBlob } from "@/lib/figure-blob";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST — nhập 1 đề từ file JSON (client đọc file rồi gửi nội dung JSON;
 * file chứa mảng nhiều đề thì client gửi lần lượt từng đề).
 * Chấp nhận { title, subject, grade, durationMinutes, totalPoints, parts }
 * hoặc trực tiếp { mcq, tf, short, essay }. Đề mới thuộc về giáo viên
 * đang đăng nhập, ở trạng thái bản nháp để thầy kiểm tra trước khi dùng.
 * Nếu giáo viên đã có đề trùng tên (không phân biệt hoa/thường) thì trả
 * 409 { code: "DUPLICATE_TITLE" } để client bỏ qua, tránh nhân đôi khi
 * nhập lại file tổng hợp.
 */
export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return errorResponse(
        "File JSON không hợp lệ (mỗi lần gửi chỉ 1 đề; file nhiều đề do trang Kho đề thi tự tách).",
        400
      );
    }
    const convertedParts = await convertFiguresToBlob(normalizeExamParts(body));
    const parts = convertedParts.value;
    const questionCount =
      parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length;
    if (questionCount === 0) {
      return errorResponse(
        "File JSON không có câu hỏi nào (cần các mục mcq/tf/short/essay trong parts).",
        400
      );
    }
    const title =
      typeof body.title === "string" && body.title.trim()
        ? body.title.trim()
        : "Đề nhập từ file JSON";
    const existing = await db
      .select({ id: exams.id })
      .from(exams)
      .where(
        and(
          eq(exams.teacherId, session.id),
          sql`lower(trim(${exams.title})) = ${title.toLowerCase()}`
        )
      )
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json(
        {
          error: `Đề "${title}" đã có trong kho của thầy nên được bỏ qua (tránh trùng).`,
          code: "DUPLICATE_TITLE",
        },
        { status: 409 }
      );
    }
    const subject =
      typeof body.subject === "string" && body.subject.trim()
        ? body.subject.trim()
        : "Toán";
    const grade =
      typeof body.grade === "string" && body.grade.trim()
        ? body.grade.trim()
        : "12";
    const durationMinutes = Number(body.durationMinutes);
    const totalPoints = Number(body.totalPoints);
    const inserted = await db
      .insert(exams)
      .values({
        teacherId: session.id,
        title,
        subject,
        grade,
        durationMinutes:
          Number.isFinite(durationMinutes) && durationMinutes > 0
            ? Math.round(durationMinutes)
            : 45,
        totalPoints:
          Number.isFinite(totalPoints) && totalPoints > 0
            ? String(totalPoints)
            : "10",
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
          questionCount,
          partCounts: {
            mcq: parts.mcq.length,
            tf: parts.tf.length,
            short: parts.short.length,
            essay: parts.essay.length,
          },
        },
      },
      { status: 201 }
    );
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không nhập được đề từ file JSON.",
      500
    );
  }
}
