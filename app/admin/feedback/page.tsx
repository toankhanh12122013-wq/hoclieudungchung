import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import FeedbackManager from "@/components/FeedbackManager";
export const dynamic = "force-dynamic";
export default async function FeedbackPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <div><h1>💬 Phản hồi học sinh</h1><FeedbackManager /></div>;
}
