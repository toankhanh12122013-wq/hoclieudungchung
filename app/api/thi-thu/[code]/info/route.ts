// POST /api/thi-thu/[code]/info { studentName, className }
// Xem thông tin lượt làm TRƯỚC khi bắt đầu: thời hạn, khung giờ mở/đóng,
// số lượt đã dùng/tối đa, có lượt đang làm dở không. KHÔNG ghi lượt mới,
// KHÔNG tính giờ — đồng hồ chỉ chạy khi học sinh bấm "Bắt đầu" (route start).
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { mockAttempts, mockExams } from "@/lib/db/schema";
import { studentKey } from "@/lib/mock";
import { buildAttemptInfo } from "@/lib/exam-window";

export const dynamic = "force-dynamic";

function err(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isDbConfigured()) return err("Hệ thống chưa cấu hình cơ sở dữ liệu.", 503);
  const { code } = await params;
  const body = await req.json().catch(() => ({}));
  const studentName =
    typeof body?.studentName === "string" ? body.studentName.trim() : "";
  const className =
    typeof body?.className === "string" ? body.className.trim() : "";
  if (!studentName) return err("Vui lòng nhập họ tên.", 400);
  if (!className) return err("Vui lòng nhập lớp.", 400);

  const db = getDb();
  let mock;
  try {
    const rows = await db
      .select()
      .from(mockExams)
      .where(eq(mockExams.code, code.toUpperCase()))
      .limit(1);
    mock = rows[0];
  } catch {
    return err(
      "Chưa dùng được thi thử. Giáo viên cần chạy file chay-trong-neon.sql trong Neon trước.",
      503
    );
  }
  if (!mock || !mock.isPublished)
    return err("Không tìm thấy đề thi thử hoặc đề chưa được mở.", 404);

  const key = studentKey(studentName, className);
  const all = await db
    .select()
    .from(mockAttempts)
    .where(eq(mockAttempts.mockExamId, mock.id));
  const mine = all
    .filter((a) => studentKey(a.studentName, a.className) === key)
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const submittedCount = mine.filter((a) => a.submittedAt).length;
  const inProgress = mine.find((a) => !a.submittedAt);

  const info = buildAttemptInfo({
    title: mock.title,
    durationMinutes: mock.durationMinutes,
    maxAttempts: mock.maxAttempts,
    openAt: mock.openAt,
    closeAt: mock.closeAt,
    attemptsUsed: submittedCount,
    inProgress: inProgress
      ? {
          attemptNumber: mine.indexOf(inProgress) + 1,
          startedAt: inProgress.startedAt,
        }
      : null,
    now: new Date(),
  });
  return NextResponse.json({ info });
}
