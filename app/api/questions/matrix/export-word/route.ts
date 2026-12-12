// POST /api/questions/matrix/export-word — xuất Word ngay từ bản xem
// trước ma trận trong Ngân hàng câu hỏi, chưa cần lưu thành đề.
// Body: { pickedIds, title, durationMinutes, answers, solutions, codes, seed,
//         format: "equation" (mặc định) | "mathtype" }
import { NextResponse } from "next/server";
import {
  errorResponse,
  isErrorResponse,
  requireTeacher,
} from "@/lib/api-helpers";
import { loadPreviewParts } from "@/lib/preview-exam";
import { contentDisposition } from "@/lib/download-filename";
import { buildExamDocx, buildMultiExamDocx } from "@/lib/word-export";
import {
  makeExamVariants,
  normalizeVariantCount,
} from "@/lib/exam-variants";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  try {
    const body = await req.json().catch(() => ({}));
    const pickedIds = Array.isArray(body?.pickedIds)
      ? body.pickedIds.map((n: unknown) => Number(n))
      : [];
    const loaded = await loadPreviewParts(session.id, pickedIds);
    if (!loaded)
      return errorResponse(
        "Chưa có câu xem trước để xuất. Thầy bấm \"Bốc thử xem trước\" trước nhé.",
        400
      );
    const title =
      typeof body?.title === "string" && body.title.trim()
        ? body.title.trim().slice(0, 256)
        : "Đề tạo theo ma trận từ ngân hàng câu hỏi";
    const duration = Number(body?.durationMinutes);
    const base = {
      title,
      subject: "Toán",
      grade: "12",
      durationMinutes:
        Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 90,
    };
    const mathType = body?.format === "mathtype";
    const answers = body?.answers !== false;
    const solutions = body?.solutions === true;
    const codes = normalizeVariantCount(body?.codes);
    const seed =
      typeof body?.seed === "string" && body.seed ? body.seed : loaded.seed;

    let buf: Buffer;
    let suffix = "";
    if (codes > 1) {
      const variants = makeExamVariants(loaded.parts, codes, seed);
      buf = await buildMultiExamDocx(
        variants.map((v) => ({ ...base, code: v.code, parts: v.parts })),
        { includeAnswerKeys: answers, includeExplanations: solutions, mathType }
      );
      suffix = `-tron-${codes}-ma`;
    } else {
      buf = await buildExamDocx({
        ...base,
        parts: loaded.parts,
        includeSolutions: answers,
        includeExplanations: solutions,
        mathType,
      });
      suffix = answers
        ? solutions
          ? "-dap-an-loi-giai"
          : "-dap-an"
        : "-de";
    suffix += mathType ? "-mathtype" : "-equation";
    }
    const fileName =
      (title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "-") ||
        "de-thi") + suffix;
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": contentDisposition(`${fileName}.docx`),
      },
    });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không xuất được file Word.",
      500
    );
  }
}
