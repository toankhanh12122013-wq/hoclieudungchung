import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms, submissions } from "@/lib/db/schema";
import { scoreSubmission } from "@/lib/scoring";
import type { EssayScores } from "@/lib/exam-types";

export const dynamic = "force-dynamic";

function dbError() {
  return NextResponse.json(
    { error: "DATABASE_URL chưa được cấu hình." },
    { status: 503 }
  );
}

async function loadOwnedSubmission(sessionId: number, submissionId: number) {
  const db = getDb();
  const subRows = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  const sub = subRows[0];
  if (!sub) return null;
  const roomRows = await db
    .select()
    .from(rooms)
    .where(eq(rooms.id, sub.roomId))
    .limit(1);
  const room = roomRows[0];
  if (!room) return null;
  const examRows = await db
    .select()
    .from(exams)
    .where(eq(exams.id, room.examId))
    .limit(1);
  const exam = examRows[0];
  if (!exam || exam.teacherId !== sessionId) return null;
  const classRows = await db
    .select()
    .from(classes)
    .where(eq(classes.id, sub.classId))
    .limit(1);
  return { db, sub, room, exam, className: classRows[0]?.name ?? "" };
}

/**
 * GET /api/results/[id] — chi tiết một bài nộp (kèm đề + đáp án).
 * Chỉ bài nộp thuộc đề của teacher đang đăng nhập.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }
  if (!isDbConfigured()) return dbError();
  const { id } = await params;
  const submissionId = Number(id);
  if (!Number.isInteger(submissionId)) {
    return NextResponse.json({ error: "Id không hợp lệ." }, { status: 400 });
  }

  let loaded;
  try {
    loaded = await loadOwnedSubmission(session.id, submissionId);
  } catch {
    return dbError();
  }
  if (!loaded) {
    return NextResponse.json(
      { error: "Không tìm thấy bài nộp." },
      { status: 404 }
    );
  }
  const { sub, room, exam, className } = loaded;
  if (!sub.submittedAt) {
    return NextResponse.json(
      { error: "Học sinh đang làm bài, chưa nộp nên chưa có kết quả." },
      { status: 409 }
    );
  }
  const totalPoints = Number(exam.totalPoints) || 10;
  const score = scoreSubmission(exam.parts, sub.answers, sub.essayScores, totalPoints);

  return NextResponse.json({
    submission: {
      id: sub.id,
      studentName: sub.studentName,
      className,
      roomId: room.id,
      roomName: room.name,
      examId: exam.id,
      examTitle: exam.title,
      answers: sub.answers,
      essayScores: sub.essayScores,
      autoScore: score.autoScaled,
      totalScore: score.scaledTotal,
      attemptNo: sub.attemptNo,
      startedAt: sub.startedAt,
      durationSeconds: sub.durationSeconds,
      submittedAt: sub.submittedAt,
    },
    exam: {
      id: exam.id,
      title: exam.title,
      subject: exam.subject,
      grade: exam.grade,
      totalPoints,
      parts: exam.parts,
    },
    score,
  });
}

/**
 * PATCH /api/results/[id]  { essayScores }
 * Lưu điểm tự luận (chấm tay hoặc điểm AI đã duyệt), tính lại totalScore
 * bằng scoreSubmission() rồi lưu. totalScore = null khi còn câu chưa chấm.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }
  if (!isDbConfigured()) return dbError();
  const { id } = await params;
  const submissionId = Number(id);
  if (!Number.isInteger(submissionId)) {
    return NextResponse.json({ error: "Id không hợp lệ." }, { status: 400 });
  }

  let body: { essayScores?: EssayScores };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body JSON không hợp lệ." }, { status: 400 });
  }
  const essayScores: EssayScores = body.essayScores ?? {};

  let loaded;
  try {
    loaded = await loadOwnedSubmission(session.id, submissionId);
  } catch {
    return dbError();
  }
  if (!loaded) {
    return NextResponse.json(
      { error: "Không tìm thấy bài nộp." },
      { status: 404 }
    );
  }
  const { db, sub, exam } = loaded;
  if (!sub.submittedAt) {
    return NextResponse.json(
      { error: "Học sinh đang làm bài, chưa nộp nên chưa chấm được." },
      { status: 409 }
    );
  }

  // Kiểm tra điểm từng câu: số, >= 0, không vượt điểm tối đa của câu.
  const maxById = new Map(exam.parts.essay.map((q) => [q.id, q.points || 0]));
  const clean: EssayScores = {};
  for (const [qid, v] of Object.entries(essayScores)) {
    if (typeof v !== "number" || Number.isNaN(v)) {
      return NextResponse.json(
        { error: `Điểm câu tự luận không hợp lệ.` },
        { status: 400 }
      );
    }
    const max = maxById.get(qid);
    if (max === undefined) {
      return NextResponse.json(
        { error: `Không tìm thấy câu tự luận ${qid}.` },
        { status: 400 }
      );
    }
    if (v < 0 || v > max) {
      return NextResponse.json(
        { error: `Điểm phải từ 0 đến ${max}.` },
        { status: 400 }
      );
    }
    clean[qid] = Math.round(v * 100) / 100;
  }

  const totalPoints = Number(exam.totalPoints) || 10;
  const score = scoreSubmission(exam.parts, sub.answers, clean, totalPoints);

  await db
    .update(submissions)
    .set({
      essayScores: clean,
      totalScore: score.scaledTotal !== null ? String(score.scaledTotal) : null,
    })
    .where(eq(submissions.id, submissionId));

  return NextResponse.json({
    essayScores: clean,
    autoScore: score.autoScaled,
    totalScore: score.scaledTotal,
    fullyGraded: score.fullyGraded,
  });
}
