// GET /api/exams/[id]/export-word — xuất đề ra .docx.
// Tham số:
//   answers=0   chỉ đề học sinh (không đáp án); mặc định answers=1 kèm đáp án.
//   solutions=1 trang đáp án kèm lời giải từng câu.
//   codes=2|4|6|8  trộn thành nhiều mã đề 101, 102... trong một file,
//               cuối file bảng đáp án từng mã (answers=0 thì bỏ bảng đáp án).
//   seed=...    đổi bộ mã trộn (mặc định cố định theo đề để Word/PDF khớp nhau).
//   format=mathtype  công thức MathType OLE (nhấp đúp sửa bằng MathType),
//               công thức ngoài khả năng tự về Equation. Mặc định Equation.
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "../../../../../lib/auth";
import { getDb } from "../../../../../lib/db";
import { exams } from "../../../../../lib/db/schema";
import { buildExamDocx, buildMultiExamDocx } from "../../../../../lib/word-export";
import { canViewExam } from "../../../../../lib/sharing";
import { contentDisposition } from "../../../../../lib/download-filename";
import {
  makeExamVariants,
  normalizeVariantCount,
} from "../../../../../lib/exam-variants";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "Mã đề không hợp lệ." }, { status: 400 });
  const db = getDb();
  const [exam] = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
  // Chủ sở hữu hoặc đề đã chia sẻ cho giáo viên đều xuất Word được.
  if (!exam || !canViewExam(exam, session.id)) return NextResponse.json({ error: "Không tìm thấy đề." }, { status: 404 });

  const sp = new URL(req.url).searchParams;
  const answers = sp.get("answers") !== "0";
  const solutions = sp.get("solutions") === "1";
  const codes = normalizeVariantCount(sp.get("codes"));
  const seed = sp.get("seed") || `exam-${exam.id}`;
  const mathType = sp.get("format") === "mathtype";
  const base = {
    title: exam.title,
    subject: exam.subject,
    grade: exam.grade,
    durationMinutes: exam.durationMinutes,
  };

  let buf: Buffer;
  let suffix = "";
  if (codes > 1) {
    const variants = makeExamVariants(exam.parts, codes, seed);
    buf = await buildMultiExamDocx(
      variants.map((v) => ({ ...base, code: v.code, parts: v.parts })),
      { includeAnswerKeys: answers, includeExplanations: solutions, mathType }
    );
    suffix = `-tron-${codes}-ma`;
  } else {
    buf = await buildExamDocx({
      ...base,
      parts: exam.parts,
      includeSolutions: answers,
      includeExplanations: solutions,
      mathType,
    });
    suffix = answers ? (solutions ? "-dap-an-loi-giai" : "-dap-an") : "-de";
  }
  const fileName =
    (exam.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "-") || "de-thi") +
    suffix + (mathType ? "-mathtype" : "-equation");
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": contentDisposition(`${fileName}.docx`),
    },
  });
}
