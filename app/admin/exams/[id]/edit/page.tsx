import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { exams } from "@/lib/db/schema";
import { emptyParts, type ExamParts } from "@/lib/exam-types";
import ExamEditor from "@/components/ExamEditor";

export const dynamic = "force-dynamic";

export default async function EditExamPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  if (!isDbConfigured()) {
    return (
      <div className="alert alert-error">
        Chưa cấu hình DATABASE_URL nên không tải được đề thi.
      </div>
    );
  }
  const db = getDb();
  const rows = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, id), eq(exams.teacherId, session.id)))
    .limit(1);
  const e = rows[0];
  if (!e) notFound();
  const parts = (e.parts ?? emptyParts()) as ExamParts;
  return (
    <div>
      <h1>Sửa đề thi</h1>
      <ExamEditor
        mode="edit"
        initial={{
          id: e.id,
          title: e.title,
          subject: e.subject,
          grade: e.grade,
          durationMinutes: e.durationMinutes,
          totalPoints: Number(e.totalPoints),
          status: e.status === "published" ? "published" : "draft",
          parts,
        }}
      />
    </div>
  );
}
