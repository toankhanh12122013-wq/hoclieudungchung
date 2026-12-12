import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms, submissions } from "@/lib/db/schema";
import { scoreSubmission } from "@/lib/scoring";

export const dynamic = "force-dynamic";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * GET /api/results?examId=&roomId=
 * Danh sách bài nộp của giáo viên (kèm thống kê). Chỉ dữ liệu của teacher
 * đang đăng nhập.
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
  const roomIdParam = req.nextUrl.searchParams.get("roomId");
  const examId = examIdParam ? Number(examIdParam) : null;
  const roomId = roomIdParam ? Number(roomIdParam) : null;

  let db;
  try {
    db = getDb();
  } catch {
    return NextResponse.json(
      { error: "DATABASE_URL chưa được cấu hình." },
      { status: 503 }
    );
  }

  // Đề của teacher.
  const myExams = await db
    .select()
    .from(exams)
    .where(eq(exams.teacherId, session.id));
  const myExamIds = new Set(myExams.map((e) => e.id));
  const examMap = new Map(myExams.map((e) => [e.id, e]));

  if (examId !== null && !myExamIds.has(examId)) {
    return NextResponse.json(
      { error: "Không tìm thấy đề thi." },
      { status: 404 }
    );
  }

  // Phòng thuộc các đề của teacher (lọc theo examId / roomId nếu có).
  let myRooms = myExams.length ? await db.select().from(rooms).where(inArray(rooms.examId,[...myExamIds])) : [];
  myRooms = myRooms.filter((r) => myExamIds.has(r.examId));
  if (examId !== null) myRooms = myRooms.filter((r) => r.examId === examId);
  if (roomId !== null) {
    myRooms = myRooms.filter((r) => r.id === roomId);
    if (myRooms.length === 0) {
      return NextResponse.json(
        { error: "Không tìm thấy phòng thi." },
        { status: 404 }
      );
    }
  }
  const roomIds = myRooms.map((r) => r.id);
  const roomMap = new Map(myRooms.map((r) => [r.id, r]));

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
  // Chỉ bài ĐÃ NỘP mới là kết quả; lượt đang làm dở (submittedAt null) bỏ qua.
  const rows = allRows.filter(
    (s): s is typeof s & { submittedAt: Date } => s.submittedAt !== null
  );

  const items = rows.map((s) => {
    const room = roomMap.get(s.roomId);
    const exam = room ? examMap.get(room.examId) : undefined;
    const totalPoints = exam ? Number(exam.totalPoints) || 10 : 10;
    let autoScore: number | null = s.autoScore !== null ? Number(s.autoScore) : null;
    let essayScore: number | null = null;
    let totalScore: number | null =
      s.totalScore !== null ? Number(s.totalScore) : null;
    if (exam) {
      const sc = scoreSubmission(exam.parts, s.answers, s.essayScores, totalPoints);
      autoScore = sc.autoScaled;
      essayScore =
        sc.essayEarned !== null && sc.rawTotal > 0
          ? round2((sc.essayEarned / sc.rawTotal) * totalPoints)
          : null;
      totalScore = sc.scaledTotal;
    }
    return {
      id: s.id,
      studentName: s.studentName,
      className: classMap.get(s.classId) ?? "",
      roomId: s.roomId,
      roomName: room?.name ?? "",
      examId: room?.examId ?? null,
      examTitle: exam?.title ?? "",
      autoScore,
      essayScore,
      totalScore,
      attemptNo: s.attemptNo,
      startedAt: s.startedAt,
      durationSeconds: s.durationSeconds,
      submittedAt: s.submittedAt,
    };
  });

  // Sắp xếp: mới nộp nhất lên trước.
  items.sort(
    (a, b) =>
      new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
  );

  const totals = items
    .map((i) => i.totalScore)
    .filter((v): v is number => v !== null);
  const stats = {
    count: items.length,
    gradedCount: totals.length,
    pendingCount: items.length - totals.length,
    average:
      totals.length > 0
        ? round2(totals.reduce((a, b) => a + b, 0) / totals.length)
        : null,
    max: totals.length > 0 ? Math.max(...totals) : null,
    min: totals.length > 0 ? Math.min(...totals) : null,
  };

  return NextResponse.json({ submissions: items, stats });
}
