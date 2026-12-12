// Kết quả một đề thi thử cho giáo viên; ?format=csv để tải file Excel/CSV.
import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { mockAttempts, mockExams } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";
import { studentKey } from "@/lib/mock";
import { contentDisposition } from "@/lib/download-filename";

export const dynamic = "force-dynamic";

function csvCell(v: string | number | null): string {
  const s = v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return errorResponse("Đề thi thử không hợp lệ.", 400);
  const rows = await db
    .select()
    .from(mockExams)
    .where(and(eq(mockExams.id, id), eq(mockExams.teacherId, session.id)))
    .limit(1);
  const mock = rows[0];
  if (!mock)
    return errorResponse("Không tìm thấy đề thi thử hoặc không phải của bạn.", 404);
  const attempts = await db
    .select()
    .from(mockAttempts)
    .where(eq(mockAttempts.mockExamId, id))
    .orderBy(desc(mockAttempts.submittedAt));
  const submitted = attempts.filter((a) => a.submittedAt);
  // Lượt thứ mấy của từng học sinh (theo thứ tự bắt đầu, cũ -> mới).
  const attemptNoById = new Map<number, number>();
  const countByStudent = new Map<string, number>();
  for (const a of [...submitted].sort(
    (x, y) => x.startedAt.getTime() - y.startedAt.getTime()
  )) {
    const k = studentKey(a.studentName, a.className);
    const n = (countByStudent.get(k) ?? 0) + 1;
    countByStudent.set(k, n);
    attemptNoById.set(a.id, n);
  }
  const results = submitted.map((a) => ({
    id: a.id,
    studentName: a.studentName,
    className: a.className,
    attemptNumber: attemptNoById.get(a.id) ?? 1,
    autoScore: a.autoScore === null ? null : Number(a.autoScore),
    totalScore: a.totalScore === null ? null : Number(a.totalScore),
    essayPending: a.essayPending,
    durationSeconds: a.durationSeconds,
    submittedAt: a.submittedAt,
  }));
  const format = new URL(req.url).searchParams.get("format");
  if (format === "csv") {
    const header =
      "Họ tên,Lớp,Lượt làm,Điểm trắc nghiệm,Tổng điểm,Thời gian làm (giây),Nộp lúc";
    const lines = results.map((r) =>
      [
        csvCell(r.studentName),
        csvCell(r.className),
        csvCell(r.attemptNumber),
        csvCell(r.autoScore),
        csvCell(r.totalScore),
        csvCell(r.durationSeconds),
        csvCell(
          r.submittedAt
            ? new Date(r.submittedAt).toLocaleString("vi-VN", {
                timeZone: "Asia/Saigon",
              })
            : ""
        ),
      ].join(",")
    );
    return new NextResponse("﻿" + [header, ...lines].join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": contentDisposition(`ket-qua-thi-thu-${mock.code}.csv`),
      },
    });
  }
  return NextResponse.json({ mockExam: mock, results });
}
