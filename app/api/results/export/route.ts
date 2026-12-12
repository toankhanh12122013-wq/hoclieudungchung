import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms, submissions } from "@/lib/db/schema";
import { scoreSubmission } from "@/lib/scoring";
import { buildResultsWorkbook, type ResultsRow } from "@/lib/excel";
import { contentDisposition } from "@/lib/download-filename";

export const dynamic = "force-dynamic";

/**
 * GET /api/results/export?examId=
 * Xuất file .xlsx bảng điểm của một đề thi (tất cả các phòng của đề).
 * Cột: STT, Họ tên, Lớp, Phòng thi, Điểm trắc nghiệm, Điểm tự luận,
 * Tổng điểm, Thời gian nộp.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }
  if (!isDbConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_URL chưa được cấu hình." },
      { status: 503 }
    );
  }

  const examIdParam = req.nextUrl.searchParams.get("examId");
  const examId = examIdParam ? Number(examIdParam) : NaN;
  if (!Number.isInteger(examId)) {
    return NextResponse.json(
      { error: "Thiếu tham số examId." },
      { status: 400 }
    );
  }

  let db;
  try {
    db = getDb();
  } catch {
    return NextResponse.json(
      { error: "DATABASE_URL chưa được cấu hình." },
      { status: 503 }
    );
  }

  const examRows = await db
    .select()
    .from(exams)
    .where(eq(exams.id, examId))
    .limit(1);
  const exam = examRows[0];
  if (!exam || exam.teacherId !== session.id) {
    return NextResponse.json(
      { error: "Không tìm thấy đề thi." },
      { status: 404 }
    );
  }

  const examRooms = await db
    .select()
    .from(rooms)
    .where(eq(rooms.examId, examId));
  const roomIds = examRooms.map((r) => r.id);
  const roomMap = new Map(examRooms.map((r) => [r.id, r.name]));

  const myClasses = await db
    .select()
    .from(classes)
    .where(eq(classes.teacherId, session.id));
  const classMap = new Map(myClasses.map((c) => [c.id, c.name]));

  const allRows =
    roomIds.length === 0
      ? []
      : await db
          .select()
          .from(submissions)
          .where(inArray(submissions.roomId, roomIds));
  // Chỉ xuất bài ĐÃ NỘP; lượt đang làm dở (submittedAt null) bỏ qua.
  const rows = allRows.filter(
    (s): s is typeof s & { submittedAt: Date } => s.submittedAt !== null
  );

  rows.sort(
    (a, b) =>
      new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()
  );

  const totalPoints = Number(exam.totalPoints) || 10;
  const resultRows: ResultsRow[] = rows.map((s, i) => {
    const score = scoreSubmission(exam.parts, s.answers, s.essayScores, totalPoints);
    const essayScore =
      score.essayEarned !== null && score.rawTotal > 0
        ? Math.round(((score.essayEarned / score.rawTotal) * totalPoints) * 100) / 100
        : null;
    return {
      stt: i + 1,
      studentName: s.studentName,
      className: classMap.get(s.classId) ?? "",
      roomName: roomMap.get(s.roomId) ?? "",
      autoScore: score.autoScaled,
      essayScore,
      totalScore: score.scaledTotal,
      attemptNo: s.attemptNo,
      durationSeconds: s.durationSeconds,
      submittedAt: new Date(s.submittedAt).toLocaleString("vi-VN", {
        timeZone: "Asia/Saigon",
      }),
    };
  });

  const buf = buildResultsWorkbook(resultRows);
  const body = new Uint8Array(buf);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": contentDisposition(`bang-diem-${examId}.xlsx`),
    },
  });
}
