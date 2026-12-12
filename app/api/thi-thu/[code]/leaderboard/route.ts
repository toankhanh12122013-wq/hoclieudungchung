// GET /api/thi-thu/[code]/leaderboard — bảng xếp hạng công khai (nếu giáo viên bật).
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { mockAttempts, mockExams } from "@/lib/db/schema";
import { buildLeaderboard, studentKey } from "@/lib/mock";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isDbConfigured())
    return NextResponse.json({ error: "Hệ thống chưa cấu hình cơ sở dữ liệu." }, { status: 503 });
  const { code } = await params;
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
    return NextResponse.json({ error: "Chưa dùng được thi thử." }, { status: 503 });
  }
  if (!mock || !mock.isPublished)
    return NextResponse.json({ error: "Không tìm thấy đề thi thử." }, { status: 404 });
  if (!mock.showLeaderboard)
    return NextResponse.json({ title: mock.title, leaderboard: null });
  const all = await db
    .select()
    .from(mockAttempts)
    .where(eq(mockAttempts.mockExamId, mock.id));
  const leaderboard = buildLeaderboard(
    all
      .filter((a) => a.submittedAt)
      .map((a) => ({
        key: studentKey(a.studentName, a.className),
        studentName: a.studentName,
        className: a.className,
        score: Number(a.totalScore ?? a.autoScore ?? 0),
        durationSeconds: a.durationSeconds,
        submittedAt: (a.submittedAt as Date).toISOString(),
      }))
  );
  return NextResponse.json({ title: mock.title, leaderboard });
}
