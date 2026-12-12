import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import ExamsManager from "@/components/ExamsManager";

export const dynamic = "force-dynamic";

export default async function ExamsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <ExamsManager />;
}
