// In / lưu PDF ngay từ bản xem trước ma trận trong Ngân hàng câu hỏi,
// chưa cần lưu thành đề:
// /admin/questions/print?ids=1,2,3&title=...&duration=90&answers=0|1&solutions=1&codes=2|4|6|8&seed=
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { loadPreviewParts } from "@/lib/preview-exam";
import {
  makeExamVariants,
  normalizeVariantCount,
} from "@/lib/exam-variants";
import ExamPrint from "@/components/ExamPrint";

export const dynamic = "force-dynamic";

export default async function QuestionsPrintPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const sp = await searchParams;
  const ids = String(sp.ids ?? "")
    .split(",")
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n > 0);
  const loaded = await loadPreviewParts(session.id, ids);
  if (!loaded)
    return (
      <p className="alert alert-error">
        Chưa có câu xem trước để in. Thầy quay lại Ngân hàng câu hỏi, bấm
        “Bốc thử xem trước” rồi bấm In/PDF nhé.
      </p>
    );
  const codes = normalizeVariantCount(sp.codes);
  const seed = typeof sp.seed === "string" && sp.seed ? sp.seed : loaded.seed;
  const variants =
    codes > 1
      ? makeExamVariants(loaded.parts, codes, seed)
      : [{ code: "101", parts: loaded.parts }];
  const duration = Number(sp.duration);
  return (
    <ExamPrint
      title={
        typeof sp.title === "string" && sp.title.trim()
          ? sp.title.trim()
          : "Đề tạo theo ma trận từ ngân hàng câu hỏi"
      }
      subject="Toán"
      grade="12"
      durationMinutes={
        Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 90
      }
      variants={variants}
      answers={sp.answers !== "0"}
      solutions={sp.solutions === "1"}
    />
  );
}
