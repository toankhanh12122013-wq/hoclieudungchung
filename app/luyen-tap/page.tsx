import PracticeExam from "@/components/PracticeExam";
export const dynamic = "force-dynamic";
export default async function PracticePage({ searchParams }: { searchParams: Promise<{ examId?: string }> }) {
  const examId = Number((await searchParams).examId) || 0;
  return <div style={{ maxWidth: "860px", margin: "0 auto" }}><PracticeExam examId={examId} /></div>;
}
