import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, mockAttempts, mockExams, questions, rooms, submissions } from "@/lib/db/schema";
import { aggregateAnalytics, aggregateStudents, type AttemptData, type TagMap } from "@/lib/analytics";
import { loadClassScores, loadCayExtras, mergeCriteria } from "@/lib/cay-hanh-phuc-data";
import { buildTree } from "@/lib/cay-hanh-phuc";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const session = await getSession(); if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!isDbConfigured()) return NextResponse.json({ error: "Chưa cấu hình cơ sở dữ liệu." }, { status: 503 });
  const classId = Number(req.nextUrl.searchParams.get("classId")) || null;
  const examId = Number(req.nextUrl.searchParams.get("examId")) || null;
  const db = getDb();
  const myExams = await db.select({id:exams.id,title:exams.title,totalPoints:exams.totalPoints,parts:exams.parts}).from(exams).where(eq(exams.teacherId, session.id));
  const examMap = new Map(myExams.map(e => [e.id, e]));
  const myClasses = await db.select().from(classes).where(eq(classes.teacherId, session.id));
  const attempts: AttemptData[] = []; const tabFlags: { studentName: string; className: string; examTitle: string; count: number }[] = [];
  const myRooms = (myExams.length ? await db.select().from(rooms).where(inArray(rooms.examId, myExams.map(e=>e.id))) : []).filter(r => examMap.has(r.examId) && (!examId || r.examId === examId) && (!classId || r.classId === classId));
  if (myRooms.length) {
    const roomMap = new Map(myRooms.map(r => [r.id, r]));
    const subs = await db.select({studentName:submissions.studentName,classId:submissions.classId,roomId:submissions.roomId,answers:submissions.answers,totalScore:submissions.totalScore,tabExitCount:submissions.tabExitCount,submittedAt:submissions.submittedAt}).from(submissions).where(inArray(submissions.roomId, myRooms.map(r => r.id)));
    for (const s of subs) { if (!s.submittedAt) continue; const room = roomMap.get(s.roomId)!; const exam = examMap.get(room.examId)!;
      attempts.push({ parts: exam.parts, answers: s.answers, examTitle: exam.title, studentName: s.studentName, className: myClasses.find(c => c.id === s.classId)?.name ?? "", score10: s.totalScore==null?null:Number(s.totalScore)/(Number(exam.totalPoints)||10)*10, tabExits: s.tabExitCount ?? 0 });
      if ((s.tabExitCount ?? 0) > 0) tabFlags.push({ studentName: s.studentName, className: myClasses.find(c => c.id === s.classId)?.name ?? "", examTitle: exam.title, count: s.tabExitCount }); }
  }
  const myMocks = (await db.select().from(mockExams).where(eq(mockExams.teacherId, session.id))).filter(m => !examId || m.examId === examId);
  if (myMocks.length) {
    const mockMap = new Map(myMocks.map(m => [m.id, m]));
    const rows = await db.select({mockExamId:mockAttempts.mockExamId,studentName:mockAttempts.studentName,className:mockAttempts.className,answers:mockAttempts.answers,totalScore:mockAttempts.totalScore,tabExitCount:mockAttempts.tabExitCount,submittedAt:mockAttempts.submittedAt}).from(mockAttempts).where(inArray(mockAttempts.mockExamId, myMocks.map(m => m.id)));
    for (const a of rows) { if (!a.submittedAt) continue; if (classId && a.className !== myClasses.find(c=>c.id===classId)?.name) continue; const exam = examMap.get(mockMap.get(a.mockExamId)!.examId); if (!exam) continue;
      attempts.push({ parts: exam.parts, answers: a.answers, examTitle: exam.title, studentName: a.studentName, className: a.className, score10: a.totalScore==null?null:Number(a.totalScore)/(Number(exam.totalPoints)||10)*10, tabExits: a.tabExitCount ?? 0 });
      if ((a.tabExitCount ?? 0) > 0) tabFlags.push({ studentName: a.studentName, className: a.className, examTitle: exam.title, count: a.tabExitCount }); }
  }
  const bank = await db.select({contentHash:questions.contentHash,chapter:questions.chapter,level:questions.level}).from(questions).where(eq(questions.teacherId, session.id));
  const tags: TagMap = {}; for (const q of bank) tags[q.contentHash] = { chapter: q.chapter, level: q.level };
  const groups: Record<string,string> = {};
  try { await Promise.all(myClasses.filter(c=>!classId||c.id===classId).map(async (cls) => {
    const scores = mergeCriteria(await loadClassScores(db, cls), await loadCayExtras(db, cls.id));
    for (const st of buildTree(scores)) if (st.group) groups[`${cls.name}|${st.name}`]=st.group;
  })); } catch { /* Cây Hạnh Phúc chưa sẵn sàng: ghép cặp theo điểm chương */ }
  return NextResponse.json({ ...aggregateAnalytics(attempts, tags), ...aggregateStudents(attempts, tags, groups), classes: myClasses.map(c => ({ id: c.id, name: c.name })), exams: myExams.map(e => ({ id: e.id, title: e.title })), tabFlags: tabFlags.sort((a, b) => b.count - a.count).slice(0, 50) });
}
