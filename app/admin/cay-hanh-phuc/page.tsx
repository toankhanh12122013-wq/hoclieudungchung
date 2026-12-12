import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import CayHanhPhucManager from "@/components/CayHanhPhucManager";

export const dynamic = "force-dynamic";

/** Cây Hạnh Phúc của giáo viên: đầy đủ tên, điểm, nhóm từng học sinh. */
export default async function CayHanhPhucPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <CayHanhPhucManager />;
}
