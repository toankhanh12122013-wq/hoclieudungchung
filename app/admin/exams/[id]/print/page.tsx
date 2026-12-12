// Trang in đề A4 / lưu PDF: /admin/exams/[id]/print?answers=0|1&solutions=1&codes=2|4|6|8&seed=
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { exams } from "@/lib/db/schema";
import { canViewExam } from "@/lib/sharing";
import {
  makeExamVariants,
  normalizeVariantCount,
} from "@/lib/exam-variants";
import ExamPrint from "@/components/ExamPrint";

export const dynamic = "force-dynamic";

export default async function ExamPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const id = Number((await params).id);
  const sp = await searchParams;
  const db = getDb();
  const [exam] = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
  if (!exam || !canViewExam(exam, session.id))
    return <p className="alert alert-error">Không tìm thấy đề.</p>;
  const codes = normalizeVariantCount(sp.codes);
  const seed = typeof sp.seed === "string" && sp.seed ? sp.seed : `exam-${exam.id}`;
  const variants =
    codes > 1
      ? makeExamVariants(exam.parts, codes, seed)
      : [{ code: "101", parts: exam.parts }];
  return (
    <ExamPrint
      title={exam.title}
      subject={exam.subject}
      grade={exam.grade}
      durationMinutes={exam.durationMinutes}
      variants={variants}
      answers={sp.answers !== "0"}
      solutions={sp.solutions === "1"}
    />
  );
}
