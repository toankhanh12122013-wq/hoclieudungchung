import MockExamStudent from "@/components/MockExamStudent";

export const dynamic = "force-dynamic";

export default async function MockExamPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <MockExamStudent code={code.toUpperCase()} />;
}
