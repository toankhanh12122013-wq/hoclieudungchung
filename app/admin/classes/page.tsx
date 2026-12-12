import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import ClassesManager from "@/components/ClassesManager";

export const dynamic = "force-dynamic";

export default async function ClassesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <ClassesManager />;
}
