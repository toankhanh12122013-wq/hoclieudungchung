import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import mammoth from "mammoth";
import { classes } from "@/lib/db/schema";
import {
  errorResponse,
  isErrorResponse,
  requireDb,
  requireTeacher,
} from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/**
 * Tách text thô thành danh sách tên học sinh.
 * Mỗi dòng là một học sinh; chấp nhận dạng "Nguyễn Văn A - 12A1",
 * "Nguyễn Văn A, 12A1" hoặc chỉ "Nguyễn Văn A".
 */
function parseStudentNames(text: string): string[] {
  const names: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line) continue;
    // Bỏ số thứ tự đầu dòng: "1. Nguyễn Văn A" / "1) Nguyễn Văn A"
    line = line.replace(/^\d+\s*[.)]\s*/, "");
    // Tách phần tên khỏi lớp ở cuối: " - 12A1" hoặc ", 12A1" hoặc tab.
    const m = line.match(/^(.*?)\s*[-,;\t]\s*\S*\d+\S*\s*$/);
    if (m && m[1].trim().length >= 2) line = m[1].trim();
    // Bỏ các dòng tiêu đề thường gặp.
    if (/^(danh sách|họ và tên|họ tên|stt|tên học sinh|lớp)\b/i.test(line)) continue;
    // Chỉ giữ dòng trông giống tên người (chữ cái, khoảng trắng, dấu).
    if (!/^[\p{L}\s.'-]+$/u.test(line)) continue;
    if (line.length < 2 || line.length > 128) continue;
    names.push(line);
  }
  return names;
}

/**
 * POST multipart (field "file" = .docx) — dùng mammoth lấy text,
 * tách thành danh sách tên, trả { names } để client xem trước.
 * Việc tạo học sinh thật do client gọi POST /api/classes/[id]/students (bulk).
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireTeacher();
  if (isErrorResponse(session)) return session;
  const db = requireDb();
  if (isErrorResponse(db)) return db;
  const classId = Number((await params).id);
  if (!Number.isInteger(classId)) return errorResponse("Mã lớp không hợp lệ.", 400);
  try {
    const own = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.teacherId, session.id)))
      .limit(1);
    if (own.length === 0) {
      return errorResponse("Không tìm thấy lớp hoặc không phải lớp của bạn.", 404);
    }
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) {
      return errorResponse("Vui lòng chọn file .docx.", 400);
    }
    if (!/\.docx$/i.test(file.name)) {
      return errorResponse("Chỉ hỗ trợ file Word .docx.", 400);
    }
    if (file.size > 10 * 1024 * 1024) {
      return errorResponse("File quá lớn (tối đa 10MB).", 400);
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await mammoth.extractRawText({ buffer });
    const names = parseStudentNames(result.value ?? "");
    if (names.length === 0) {
      return errorResponse(
        "Không tách được tên học sinh nào từ file. Hãy kiểm tra lại: mỗi học sinh một dòng.",
        400
      );
    }
    return NextResponse.json({ names, count: names.length });
  } catch (e) {
    return errorResponse(
      e instanceof Error ? e.message : "Không đọc được file Word.",
      500
    );
  }
}
