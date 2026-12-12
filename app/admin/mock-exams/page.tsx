import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import MockExamsManager from "@/components/MockExamsManager";

export const dynamic = "force-dynamic";

export default async function MockExamsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <MockExamsManager />;
}
