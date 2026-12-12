// Thống kê nội dung học sinh sai nhiều: tổng hợp tỉ lệ sai theo chương,
// mức độ, dạng câu và từng câu từ bài nộp thật. Hàm thuần để kiểm thử.
import type { ExamParts, StudentAnswers } from "./exam-types";
import { autoTagChapter, autoTagLevel, chapterHasEvidence, contentHash, type BankQuestionType } from "./question-bank";
import { shortAnswerCorrect } from "./scoring";

export interface AttemptData { parts: ExamParts; answers: StudentAnswers; className?: string; examTitle?: string; studentName?: string; score10?: number | null; tabExits?: number; }
export interface TagMap { [hash: string]: { chapter: string; level: string } }
export interface Bucket { name: string; total: number; wrong: number; blank: number; wrongRate: number }
export interface QuestionStat { examTitle: string; part: string; num: number; chapter: string; level: string; text: string; total: number; wrong: number; blank: number; wrongRate: number }

function bucket(map: Map<string, Bucket>, name: string, wrong: boolean, blank: boolean) {
  const b = map.get(name) ?? { name, total: 0, wrong: 0, blank: 0, wrongRate: 0 };
  b.total++; if (wrong) b.wrong++; if (blank) b.blank++;
  b.wrongRate = b.total ? Math.round((b.wrong / b.total) * 1000) / 10 : 0;
  map.set(name, b);
}
const sorted = (m: Map<string, Bucket>) => [...m.values()].sort((a, b) => b.wrongRate - a.wrongRate || b.wrong - a.wrong);


/**
 * Chọn nhãn chương/mức độ: ưu tiên nhãn ngân hàng câu hỏi (thầy có thể đã
 * tự sửa), nhưng nhãn chương cũ không còn bằng chứng trong nội dung câu
 * (luật đoán lỏng trước đây, vd "số hạng" nhị thức -> Dãy số) thì bỏ,
 * gắn lại bằng luật chặt; không đủ bằng chứng -> Chưa phân loại.
 * text phải là toàn văn câu (kèm phương án/ý) để đủ bằng chứng.
 */
function resolveTag(tags: TagMap, type: BankQuestionType, content: never, text: string) {
  const bank = tags[contentHash(type, content)];
  const strict = autoTagChapter(text);
  if (bank && bank.chapter && bank.chapter !== "Chưa phân loại") {
    if (chapterHasEvidence(bank.chapter, text)) return { chapter: bank.chapter, level: bank.level || autoTagLevel(text, type) };
    return { chapter: strict, level: bank.level || autoTagLevel(text, type) };
  }
  return { chapter: strict, level: bank?.level && bank.level !== "Chưa phân loại" ? bank.level : autoTagLevel(text, type) };
}

export function aggregateAnalytics(attempts: AttemptData[], tags: TagMap = {}) {
  const byChapter = new Map<string, Bucket>(), byLevel = new Map<string, Bucket>(), byType = new Map<string, Bucket>();
  const qMap = new Map<string, QuestionStat>();
  let totalAnswers = 0, totalWrong = 0;
  const add = (type: BankQuestionType, typeLabel: string, content: never, text: string, wrong: boolean, blank: boolean, examTitle: string, num: number, display?: string) => {
    const tag = resolveTag(tags, type, content, text);
    bucket(byChapter, tag.chapter, wrong, blank); bucket(byLevel, tag.level, wrong, blank); bucket(byType, typeLabel, wrong, blank);
    totalAnswers++; if (wrong) totalWrong++;
    const key = `${examTitle}|${typeLabel}|${num}|${text.slice(0, 80)}`;
    const q = qMap.get(key) ?? { examTitle, part: typeLabel, num, chapter: tag.chapter, level: tag.level, text: (display ?? text).slice(0, 220), total: 0, wrong: 0, blank: 0, wrongRate: 0 };
    q.total++; if (wrong) q.wrong++; if (blank) q.blank++; q.wrongRate = Math.round((q.wrong / q.total) * 1000) / 10;
    qMap.set(key, q);
  };
  for (const a of attempts) {
    const title = a.examTitle ?? "";
    a.parts.mcq.forEach((q, i) => { const g = a.answers.mcq?.[q.id]; add("mcq", "Trắc nghiệm", q as never, `${q.question} ${(q.options ?? []).join(" ")}`, g !== q.answer, g === undefined, title, i + 1, q.question); });
    a.parts.tf.forEach((q, i) => { const g = a.answers.tf?.[q.id] ?? []; q.statements.forEach((s, j) => add("tf", "Đúng/Sai", q as never, `${q.question} ${q.statements.map(x => x.text).join(" ")}`, g[j] !== s.answer, g[j] == null, title, i + 1, `${q.question} ${s.text}`)); });
    a.parts.short.forEach((q, i) => { const g = a.answers.short?.[q.id] ?? ""; add("short", "Trả lời ngắn", q as never, q.question, !shortAnswerCorrect(q.answer, g), !g.trim(), title, i + 1); });
  }
  const chapters = sorted(byChapter), levels = sorted(byLevel), types = sorted(byType);
  const questions = [...qMap.values()].sort((x, y) => y.wrongRate - x.wrongRate || y.wrong - x.wrong).slice(0, 30);
  const weak = chapters.filter(c => c.name !== "Chưa phân loại" && c.total >= 5 && c.wrongRate >= 40);
  const recommendations = weak.slice(0, 5).map(c => `Ôn lại ${c.name}: học sinh sai ${c.wrongRate}% (${c.wrong}/${c.total} lượt trả lời) — nên chữa bài tập mẫu và giao luyện tập chương này.`);
  if (!recommendations.length && chapters.length) recommendations.push("Chưa có chương nào sai từ 40% trở lên; tiếp tục theo dõi sau các đợt kiểm tra tiếp theo.");
  const srcMap = new Map<string, number>();
  for (const a of attempts) srcMap.set(a.examTitle ?? "(không tên)", (srcMap.get(a.examTitle ?? "(không tên)") ?? 0) + 1);
  const sourceExams = [...srcMap.entries()].map(([title, n]) => ({ title, attempts: n })).sort((x, y) => y.attempts - x.attempts);
  return { sourceExams, attempts: attempts.length, totalAnswers, totalWrong, overallWrongRate: totalAnswers ? Math.round(totalWrong / totalAnswers * 1000) / 10 : 0, chapters, levels, types, questions, recommendations };
}

export interface StudentStat { name: string; className: string; attempts: number; avgScore: number | null; tabExits: number; chapters: Bucket[]; levels: Bucket[]; weakChapters: Bucket[]; weakLevel: Bucket | null; group?: string }
export interface TutorPair { student: string; className: string; chapter: string; wrongRate: number; tutor: string; tutorCorrectRate: number; tutorGroup?: string; reason: string }
export function aggregateStudents(attempts: AttemptData[], tags: TagMap = {}, groups: Record<string,string> = {}): { students: StudentStat[]; pairs: TutorPair[] } {
  const map = new Map<string, { name:string; className:string; attempts:number; scores:number[]; tabExits:number; chapters:Map<string,Bucket>; levels:Map<string,Bucket> }>();
  for (const a of attempts) {
    if (!a.studentName) continue;
    const key = `${a.className ?? ""}|${a.studentName}`;
    const st = map.get(key) ?? { name:a.studentName, className:a.className ?? "", attempts:0, scores:[], tabExits:0, chapters:new Map<string,Bucket>(), levels:new Map<string,Bucket>() };
    st.attempts++; if (a.score10 != null && Number.isFinite(a.score10)) st.scores.push(a.score10); st.tabExits += a.tabExits ?? 0;
    const add=(type:BankQuestionType,content:never,text:string,wrong:boolean,blank:boolean)=>{ const tag=resolveTag(tags,type,content,text); bucket(st.chapters,tag.chapter,wrong,blank); bucket(st.levels,tag.level,wrong,blank); };
    a.parts.mcq.forEach(q=>{const g=a.answers.mcq?.[q.id]; add("mcq",q as never,`${q.question} ${(q.options ?? []).join(" ")}`,g!==q.answer,g===undefined);});
    a.parts.tf.forEach(q=>{const g=a.answers.tf?.[q.id] ?? []; q.statements.forEach((x,j)=>add("tf",q as never,`${q.question} ${q.statements.map(y=>y.text).join(" ")}`,g[j]!==x.answer,g[j]==null));});
    a.parts.short.forEach(q=>{const g=a.answers.short?.[q.id] ?? ""; add("short",q as never,q.question,!shortAnswerCorrect(q.answer,g),!g.trim());});
    map.set(key,st);
  }
  const students: StudentStat[] = [...map.values()].map(st=>{
    const chapters=sorted(st.chapters), levels=sorted(st.levels);
    return { name:st.name, className:st.className, attempts:st.attempts,
      avgScore: st.scores.length?Math.round(st.scores.reduce((x,y)=>x+y,0)/st.scores.length*100)/100:null,
      tabExits:st.tabExits, chapters, levels,
      weakChapters: chapters.filter(c=>c.name!=="Chưa phân loại"&&c.total>=3&&c.wrongRate>=40).slice(0,3),
      weakLevel: levels.find(l=>l.total>=3&&l.wrongRate>=40) ?? null,
      group: groups[`${st.className}|${st.name}`] };
  }).sort((a,b)=>(a.avgScore??99)-(b.avgScore??99)||b.tabExits-a.tabExits);
  const load=new Map<string,number>(); const pairs:TutorPair[]=[];
  for (const st of students) for (const weak of st.weakChapters.slice(0,2)) {
    const cands=students.filter(t=>t!==st&&t.className===st.className&&(load.get(t.name)??0)<2)
      .map(t=>{const c=t.chapters.find(x=>x.name===weak.name); return {t,c,correct:c?Math.round((100-c.wrongRate)*10)/10:0};})
      .filter(x=>x.c&&x.c.total>=3&&x.correct>=70&&(x.t.avgScore??0)>(st.avgScore??0))
      .sort((a,b)=>((b.t.group==="Mũi nhọn"?2:b.t.group==="An toàn"?1:0)-(a.t.group==="Mũi nhọn"?2:a.t.group==="An toàn"?1:0))||b.correct-a.correct||(b.t.avgScore??0)-(a.t.avgScore??0));
    const best=cands[0]; if(!best) continue;
    load.set(best.t.name,(load.get(best.t.name)??0)+1);
    pairs.push({student:st.name,className:st.className,chapter:weak.name,wrongRate:weak.wrongRate,tutor:best.t.name,tutorCorrectRate:best.correct,tutorGroup:best.t.group,
      reason:`${st.name} sai ${weak.wrongRate}% chương ${weak.name}; ${best.t.name} đúng ${best.correct}% chương này${best.t.group?` (nhóm ${best.t.group})`:""}.`});
  }
  return { students, pairs };
}
