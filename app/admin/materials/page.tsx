import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import MaterialsManager from "@/components/MaterialsManager";

export const dynamic = "force-dynamic";

export default async function MaterialsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <MaterialsManager />;
}
