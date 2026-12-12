import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import AssignManager from "@/components/AssignManager";

export const dynamic = "force-dynamic";

export default async function AssignPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <AssignManager />;
}
