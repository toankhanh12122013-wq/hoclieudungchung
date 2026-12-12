// POST /api/feedback/student { pin } -> danh sách lớp chọn tên
// POST { pin, studentId } -> hộp thư của chính em: nhận xét thầy gửi riêng +
//   gửi cả lớp, chương yếu, đề luyện gợi ý, kết quả gần đây kèm câu sai.
// POST { pin, studentId, action:"markRead" } -> đánh dấu đã đọc tất cả.
// Chỉ dữ liệu của chính em; bạn khác không thấy được.
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { desc, eq, inArray } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { exams, mockExams, rooms, submissions, teacherFeedback, teacherFeedbackReads } from "@/lib/db/schema";
import { PIN_COOKIE, PIN_TICKET_HOURS, createPinTicket, isValidPin, pinRateLimiter } from "@/lib/class-pin";
import { canonicalStudentName, findClassByPin, loadRoster } from "@/lib/room-access";
import { examChapters, practiceSuggestion, rankPracticeExams, weakChaptersOf, wrongReview } from "@/lib/feedback";
import { windowState } from "@/lib/exam-window";

export const dynamic = "force-dynamic";
const err = (m: string, s: number) => NextResponse.json({ error: m }, { status: s });

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) return err("Chưa cấu hình cơ sở dữ liệu. Em báo giáo viên nhé.", 503);
  const body = await req.json().catch(() => ({}));
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  if (!isValidPin(pin)) return err("Em nhập mã PIN vào lớp gồm 4 đến 6 chữ số nhé.", 400);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const key = `${ip}:phan-hoi`;
  const locked = pinRateLimiter.lockedSeconds(key);
  if (locked > 0) return err(`Em đã nhập sai mã PIN nhiều lần. Hãy chờ ${locked} giây rồi thử lại.`, 429);
  const db = getDb();
  let cls;
  try { cls = await findClassByPin(db, pin); } catch { return err("Chưa dùng được mã PIN. Em báo giáo viên nhé.", 503); }
  if (!cls || !cls.pinHash) {
    const lock = pinRateLimiter.recordFail(key);
    return err(lock > 0 ? `Mã PIN chưa đúng. Em chờ ${lock} giây rồi thử lại.` : "Mã PIN chưa đúng. Em kiểm tra lại mã PIN vào lớp nhé.", 401);
  }
  pinRateLimiter.recordSuccess(key);
  const store = await cookies();
  store.set(PIN_COOKIE, createPinTicket(cls.id, cls.pinHash), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: PIN_TICKET_HOURS * 3600,
  });
  const roster = await loadRoster(db, cls.id);
  const studentId = Number(body?.studentId ?? 0);
  if (!studentId) return NextResponse.json({ className: cls.name, roster, rosterEmpty: roster.length === 0 });
  const entry = roster.find((r) => r.id === studentId);
  if (!entry) return err("Tên em chọn không thuộc lớp này. Em chọn lại tên của mình nhé.", 400);
  const myName = canonicalStudentName(roster, entry);

  let feedback;
  try {
    feedback = (await db.select().from(teacherFeedback)
      .where(eq(teacherFeedback.classId, cls.id)).orderBy(desc(teacherFeedback.createdAt)))
      .filter((f) => f.studentId === null || f.studentId === studentId);
  } catch {
    return err("Thầy chưa bật tính năng phản hồi. Em báo giáo viên chạy file chay-trong-neon-phan-hoi.sql nhé.", 503);
  }
  if (body?.action === "markRead" && feedback.length) {
    await db.insert(teacherFeedbackReads)
      .values(feedback.map((f) => ({ feedbackId: f.id, studentId })))
      .onConflictDoNothing();
  }
  const reads = feedback.length
    ? await db.select().from(teacherFeedbackReads).where(inArray(teacherFeedbackReads.feedbackId, feedback.map((f) => f.id)))
    : [];
  const readIds = new Set(reads.filter((r) => r.studentId === studentId).map((r) => r.feedbackId));

  // Bài nộp của chính em trong lớp -> chương yếu + kết quả gần đây + câu sai.
  const classRooms = await db.select().from(rooms).where(eq(rooms.classId, cls.id));
  const roomMap = new Map(classRooms.map((r) => [r.id, r]));
  const subs = classRooms.length
    ? (await db.select().from(submissions).where(inArray(submissions.roomId, classRooms.map((r) => r.id))))
        .filter((s) => s.submittedAt && s.studentName === myName)
        .sort((a, b) => (b.submittedAt!.getTime() - a.submittedAt!.getTime()))
    : [];
  const teacherExams = await db.select({id:exams.id,title:exams.title,status:exams.status,totalPoints:exams.totalPoints,parts:exams.parts}).from(exams).where(eq(exams.teacherId, cls.teacherId));
  const examMap = new Map(teacherExams.map((e) => [e.id, e]));
  const attempts = subs.flatMap((s) => {
    const exam = examMap.get(roomMap.get(s.roomId)?.examId ?? 0);
    return exam ? [{ parts: exam.parts, answers: s.answers, studentName: myName, className: cls.name }] : [];
  });
  const weak = weakChaptersOf(attempts);
  const weakNames = [...new Set([
    ...weak.map((w) => w.name),
    ...feedback.flatMap((f) => f.weakChapters.split(";").map((x) => x.trim()).filter(Boolean)),
  ])].slice(0, 4);

  // Đề luyện gợi ý: đề đã phát hành của thầy, khớp chương yếu; kèm đường vào
  // thi thử/phòng thi nếu đang mở, không thì luyện tập ngay trong hộp thư.
  const mocks = await db.select().from(mockExams).where(eq(mockExams.teacherId, cls.teacherId));
  const now = new Date();
  const availability = (examId: number) => {
    const mock = mocks.find((m) => m.examId === examId && m.isPublished && windowState(m.openAt, m.closeAt, now) === "open");
    const room = classRooms.find((r) => r.examId === examId && windowState(r.openAt, r.closeAt, now) === "open");
    return { mockCode: mock?.code ?? null, roomCode: room?.code ?? null };
  };
  const published = teacherExams.filter((e) => e.status === "published")
    .map((e) => ({ examId: e.id, title: e.title, chapters: examChapters(e.parts), total: e.parts.mcq.length + e.parts.tf.length + e.parts.short.length }));
  const suggested = rankPracticeExams(published, weakNames)
    .map((e) => ({ examId: e.examId, title: e.title, matchCount: e.matchCount, reason: e.reason, ...availability(e.examId) }));

  return NextResponse.json({
    className: cls.name, studentName: entry.name,
    unread: feedback.filter((f) => !readIds.has(f.id)).length,
    feedback: feedback.map((f) => ({
      id: f.id, message: f.message, examTitle: f.examTitle, weakChapters: f.weakChapters,
      toClass: f.studentId === null, read: readIds.has(f.id), createdAt: f.createdAt,
      recommended: f.recommendedExamId && examMap.has(f.recommendedExamId)
        ? { examId: f.recommendedExamId, title: examMap.get(f.recommendedExamId)!.title, ...availability(f.recommendedExamId) }
        : null,
    })),
    weakChapters: weak.map((w) => ({ name: w.name, wrongRate: w.wrongRate, wrong: w.wrong, total: w.total, suggestion: practiceSuggestion(w.name) })),
    suggestedExams: suggested,
    recentResults: subs.slice(0, 5).map((s) => {
      const exam = examMap.get(roomMap.get(s.roomId)?.examId ?? 0);
      return {
        id: s.id, examTitle: exam?.title ?? "", submittedAt: s.submittedAt,
        totalScore: s.totalScore === null ? null : Number(s.totalScore),
        totalPoints: exam ? Number(exam.totalPoints) || 10 : 10,
        wrong: exam ? wrongReview(exam.parts, s.answers) : [],
      };
    }),
  });
}
