import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import ExamEditor from "@/components/ExamEditor";

export const dynamic = "force-dynamic";

export default async function CreateExamPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <div>
      <h1>Tạo đề thi mới</h1>
      <ExamEditor mode="create" />
    </div>
  );
}
