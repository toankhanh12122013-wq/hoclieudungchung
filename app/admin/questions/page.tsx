import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import QuestionsManager from "@/components/QuestionsManager";

export const dynamic = "force-dynamic";

export default async function QuestionsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <QuestionsManager />;
}
