// GET /api/feedback — lớp + danh sách học sinh + nhận xét đã gửi của giáo viên.
// POST /api/feedback { classId, studentId? (thiếu = cả lớp), submissionId?, message, weakChapters? }
import { NextRequest, NextResponse } from "next/server";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms, students, submissions, teacherFeedback, teacherFeedbackReads } from "@/lib/db/schema";
import { examChapters, wrongReview } from "@/lib/feedback";

export const dynamic = "force-dynamic";
const err = (m: string, s: number) => NextResponse.json({ error: m }, { status: s });
const SQL_HINT = "Chưa dùng được phản hồi. Thầy chạy file chay-trong-neon-phan-hoi.sql trong Neon trước nhé.";

export async function GET() {
  const session = await getSession();
  if (!session) return err("Chưa đăng nhập.", 401);
  if (!isDbConfigured()) return err("Chưa cấu hình cơ sở dữ liệu.", 503);
  const db = getDb();
  const myClasses = await db.select().from(classes).where(eq(classes.teacherId, session.id)).orderBy(asc(classes.name));
  const roster = myClasses.length
    ? await db.select().from(students).where(inArray(students.classId, myClasses.map((c) => c.id))).orderBy(asc(students.id))
    : [];
  let items: (typeof teacherFeedback.$inferSelect & { readCount: number })[] = [];
  try {
    const rows = await db.select().from(teacherFeedback)
      .where(eq(teacherFeedback.teacherId, session.id)).orderBy(desc(teacherFeedback.createdAt)).limit(200);
    const reads = rows.length
      ? await db.select().from(teacherFeedbackReads).where(inArray(teacherFeedbackReads.feedbackId, rows.map((r) => r.id)))
      : [];
    items = rows.map((r) => ({ ...r, readCount: reads.filter((x) => x.feedbackId === r.id).length }));
  } catch { return err(SQL_HINT, 503); }
  const myExams = await db.select().from(exams).where(eq(exams.teacherId, session.id)).orderBy(desc(exams.createdAt));
  return NextResponse.json({
    exams: myExams.map((e) => ({ id: e.id, title: e.title, status: e.status, chapters: examChapters(e.parts) })),
    classes: myClasses.map((c) => ({ id: c.id, name: c.name })),
    roster: roster.map((s) => ({ id: s.id, classId: s.classId, name: s.name })),
    items,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return err("Chưa đăng nhập.", 401);
  if (!isDbConfigured()) return err("Chưa cấu hình cơ sở dữ liệu.", 503);
  const body = await req.json().catch(() => ({}));
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) return err("Thầy viết nội dung nhận xét trước nhé.", 400);
  if (message.length > 4000) return err("Nhận xét dài tối đa 4000 ký tự.", 400);
  const db = getDb();
  let classId = Number(body?.classId) || 0;
  let studentId = Number(body?.studentId) || null;
  let studentName = "", examTitle = "", weak = typeof body?.weakChapters === "string" ? body.weakChapters.trim() : "";
  const submissionId = Number(body?.submissionId) || null;

  if (submissionId) {
    const sub = (await db.select().from(submissions).where(eq(submissions.id, submissionId)).limit(1))[0];
    if (!sub) return err("Không tìm thấy bài nộp.", 404);
    const room = (await db.select().from(rooms).where(eq(rooms.id, sub.roomId)).limit(1))[0];
    const exam = room ? (await db.select().from(exams).where(eq(exams.id, room.examId)).limit(1))[0] : null;
    if (!exam || exam.teacherId !== session.id) return err("Bài nộp không thuộc đề của thầy.", 403);
    classId = sub.classId; examTitle = exam.title; studentName = sub.studentName;
    if (!weak) {
      const chapters = [...new Set(wrongReview(exam.parts, sub.answers).map((w) => w.chapter).filter((c) => c && c !== "Chưa phân loại"))];
      weak = chapters.slice(0, 3).join("; ");
    }
    if (!studentId) {
      const roster = await db.select().from(students).where(eq(students.classId, classId));
      studentId = roster.find((s) => s.name === studentName || studentName.startsWith(`${s.name} (STT`))?.id ?? null;
    }
  }
  const cls = (await db.select().from(classes).where(eq(classes.id, classId)).limit(1))[0];
  if (!cls || cls.teacherId !== session.id) return err("Không tìm thấy lớp của thầy.", 404);
  if (studentId) {
    const st = (await db.select().from(students).where(eq(students.id, studentId)).limit(1))[0];
    if (!st || st.classId !== classId) return err("Học sinh không thuộc lớp này.", 400);
    studentName = st.name;
  }
  const recommendedExamId = Number(body?.recommendedExamId) || null;
  if (recommendedExamId) {
    const ex = (await db.select().from(exams).where(eq(exams.id, recommendedExamId)).limit(1))[0];
    if (!ex || ex.teacherId !== session.id) return err("Đề luyện tập đính kèm không thuộc kho đề của thầy.", 400);
  }
  try {
    const [row] = await db.insert(teacherFeedback).values({
      recommendedExamId,
      teacherId: session.id, classId, studentId, studentName,
      submissionId, examTitle, weakChapters: weak, message,
    }).returning();
    return NextResponse.json({ item: { ...row, readCount: 0 } }, { status: 201 });
  } catch { return err(SQL_HINT, 503); }
}
