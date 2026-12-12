// Tải điểm thật của một lớp cho Cây Hạnh Phúc: bài nộp phòng thi
// (submissions theo classId) + thi thử (mockAttempts khớp tên lớp + tên
// học sinh trong danh sách). Điểm quy về thang 10 theo totalPoints của đề.
import { asc, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "./db";
import { cayEvents, cayGroupNotes, cayStageHistory, caySettings, cayStudentNotes, exams, mockAttempts, mockExams, rooms, students, submissions } from "./db/schema";
import { DEFAULT_WEIGHTS, normalizeName, type ClusterWeights, type StudentScores, type CriterionEvent } from "./cay-hanh-phuc";

export async function loadClassScores(
  db: Db,
  cls: { id: number; name: string; teacherId: number }
): Promise<StudentScores[]> {
  const roster = await db.select().from(students)
    .where(eq(students.classId, cls.id)).orderBy(asc(students.id));
  const byId = new Map<number, { at: number; score: number }[]>();
  const byName = new Map<string, number>();
  roster.forEach((s) => { byId.set(s.id, []); byName.set(normalizeName(s.name), s.id); });
  const push = (studentId: number | undefined, at: Date | null, raw: string | null, total: string | null) => {
    if (!studentId || raw === null) return;
    const t = Number(total ?? 10) || 10;
    const score = Math.max(0, Math.min(10, (Number(raw) / t) * 10));
    if (!Number.isFinite(score)) return;
    byId.get(studentId)?.push({ at: at ? at.getTime() : 0, score: Math.round(score * 100) / 100 });
  };

  // Phòng thi: submissions gắn classId, khớp tên chuẩn trong danh sách
  // (tên trùng có kèm "(STT n)" khi nộp).
  const subs = await db.select({roomId:submissions.roomId,studentName:submissions.studentName,submittedAt:submissions.submittedAt,totalScore:submissions.totalScore}).from(submissions)
    .where(eq(submissions.classId, cls.id));
  const roomIds = [...new Set(subs.map((s) => s.roomId))];
  const roomRows = roomIds.length
    ? await db.select().from(rooms).where(inArray(rooms.id, roomIds)) : [];
  const examIds = [...new Set(roomRows.map((r) => r.examId))];
  const examRows = examIds.length
    ? await db.select({id:exams.id,totalPoints:exams.totalPoints}).from(exams).where(inArray(exams.id, examIds)) : [];
  const examById = new Map(examRows.map((e) => [e.id, e]));
  const roomById = new Map(roomRows.map((r) => [r.id, r]));
  for (const s of subs) {
    if (!s.submittedAt || s.totalScore === null) continue;
    const m = s.studentName.match(/^(.*?)\s*\(STT (\d+)\)\s*$/);
    const sid = m
      ? roster[Number(m[2]) - 1]?.id
      : byName.get(normalizeName(s.studentName));
    const exam = examById.get(roomById.get(s.roomId)?.examId ?? -1);
    push(sid, s.submittedAt, s.totalScore, exam?.totalPoints ?? "10");
  }

  // Thi thử của giáo viên chủ lớp, khớp tên lớp + tên học sinh.
  const mocks = await db.select().from(mockExams)
    .where(eq(mockExams.teacherId, cls.teacherId));
  if (mocks.length) {
    const mockExamIds = [...new Set(mocks.map((m) => m.examId))];
    const mExams = await db.select({id:exams.id,totalPoints:exams.totalPoints}).from(exams).where(inArray(exams.id, mockExamIds));
    const mExamById = new Map(mExams.map((e) => [e.id, e]));
    const mockById = new Map(mocks.map((m) => [m.id, m]));
    const attempts = await db.select({mockExamId:mockAttempts.mockExamId,studentName:mockAttempts.studentName,className:mockAttempts.className,submittedAt:mockAttempts.submittedAt,totalScore:mockAttempts.totalScore}).from(mockAttempts)
      .where(inArray(mockAttempts.mockExamId, mocks.map((m) => m.id)));
    for (const a of attempts) {
      if (!a.submittedAt || a.totalScore === null) continue;
      if (normalizeName(a.className) !== normalizeName(cls.name)) continue;
      const exam = mExamById.get(mockById.get(a.mockExamId)?.examId ?? -1);
      push(byName.get(normalizeName(a.studentName)), a.submittedAt, a.totalScore, exam?.totalPoints ?? "10");
    }
  }

  return roster.map((s, i) => {
    const hist = (byId.get(s.id) ?? []).sort((a, b) => a.at - b.at);
    return {
      id: s.id, name: s.name, stt: i + 1,
      scores: hist.map((v) => v.score),
      scoreHistory: hist.map((v) => ({
        at: v.at ? new Date(v.at).toISOString() : "", score: v.score,
      })),
    };
  });
}

export interface CayExtras {
  ready: boolean;
  eventsByStudent: Map<number, CriterionEvent[]>;
  noteByStudent: Map<number, string>;
  groupNotes: Record<string, string>;
  promotions: { id: number; studentId: number; month: string; fromStage: number; toStage: number; points: number; eligible: boolean; createdAt: string }[];
  settings: { weights: ClusterWeights; eps: number; minPts: number };
}

export async function loadCayExtras(db: Db, classId: number): Promise<CayExtras> {
  const fallback: CayExtras = {
    ready: false, eventsByStudent: new Map(), noteByStudent: new Map(), groupNotes: {}, promotions: [],
    settings: { weights: DEFAULT_WEIGHTS, eps: 0.8, minPts: 3 },
  };
  try {
    const events = await db.select().from(cayEvents)
      .where(eq(cayEvents.classId, classId)).orderBy(asc(cayEvents.id));
    const sNotes = await db.select().from(cayStudentNotes)
      .where(eq(cayStudentNotes.classId, classId));
    const notes = await db.select().from(cayGroupNotes)
      .where(eq(cayGroupNotes.classId, classId));
    const promos = await db.select().from(cayStageHistory)
      .where(eq(cayStageHistory.classId, classId)).orderBy(desc(cayStageHistory.id));
    const [setting] = await db.select().from(caySettings)
      .where(eq(caySettings.classId, classId));
    const eventsByStudent = new Map<number, CriterionEvent[]>();
    for (const e of events) {
      const list = eventsByStudent.get(e.studentId) ?? [];
      list.push({
        id: e.id, date: e.eventDate,
        type: e.type === "neg" ? "neg" : "pos",
        critId: e.critId, name: e.name, points: e.points,
      });
      eventsByStudent.set(e.studentId, list);
    }
    return {
      ready: true, eventsByStudent,
      noteByStudent: new Map(sNotes.map((n) => [n.studentId, n.note])),
      groupNotes: Object.fromEntries(notes.map((n) => [n.groupName, n.note])),
      promotions: promos.map((x) => ({
        id: x.id, studentId: x.studentId, month: x.month, fromStage: x.fromStage,
        toStage: x.toStage, points: x.points, eligible: x.eligible,
        createdAt: x.createdAt.toISOString(),
      })),
      settings: setting ? {
        weights: { score: Number(setting.scoreWeight), criteria: Number(setting.criteriaWeight) },
        eps: Number(setting.eps), minPts: setting.minPts,
      } : fallback.settings,
    };
  } catch {
    return fallback;
  }
}

export function mergeCriteria(students: StudentScores[], extras: CayExtras): StudentScores[] {
  return students.map((s) => ({
    ...s,
    events: extras.eventsByStudent.get(s.id) ?? [],
    note: extras.noteByStudent.get(s.id) ?? "",
  }));
}
