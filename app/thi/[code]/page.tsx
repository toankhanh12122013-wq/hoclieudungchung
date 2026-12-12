import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { classes, exams, rooms } from "@/lib/db/schema";
import StudentExam from "@/components/StudentExam";
import { fmtDateTimeVN, maxAttemptsLabel, windowState } from "@/lib/exam-window";

export const dynamic = "force-dynamic";

function fmtDate(d: Date | null): string {
  return fmtDateTimeVN(d);
}

/** Trang vào phòng thi: /thi/[code] */
export default async function ThiPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  if (!isDbConfigured()) {
    return (
      <div className="card">
        <h1>Kho Đề Thầy Tâm</h1>
        <p className="alert alert-error">
          Chưa cấu hình cơ sở dữ liệu (DATABASE_URL). Vui lòng liên hệ giáo viên.
        </p>
      </div>
    );
  }

  let db;
  try {
    db = getDb();
  } catch {
    return (
      <div className="card">
        <h1>Kho Đề Thầy Tâm</h1>
        <p className="alert alert-error">
          Chưa cấu hình cơ sở dữ liệu (DATABASE_URL). Vui lòng liên hệ giáo viên.
        </p>
      </div>
    );
  }

  const roomRows = await db
    .select()
    .from(rooms)
    .where(eq(rooms.code, code))
    .limit(1);
  const room = roomRows[0];
  if (!room) {
    return (
      <div className="card">
        <h1>Kho Đề Thầy Tâm</h1>
        <p className="alert alert-error">Không tìm thấy phòng thi.</p>
        <p className="muted">
          Phòng thi có thể đã bị xóa. Em vào trang nhập mã PIN vào lớp để
          hệ thống tự tìm phòng thi của lớp mình nhé.
        </p>
        <Link className="btn btn-primary" href="/thi">
          Nhập mã PIN vào lớp
        </Link>
      </div>
    );
  }

  const examRows = await db
    .select()
    .from(exams)
    .where(eq(exams.id, room.examId))
    .limit(1);
  const exam = examRows[0];
  if (!exam || exam.status !== "published") {
    return (
      <div className="card">
        <h1>{room.name}</h1>
        <p className="alert alert-error">Đề thi chưa được phát hành.</p>
      </div>
    );
  }

  const classRows = await db
    .select()
    .from(classes)
    .where(eq(classes.id, room.classId))
    .limit(1);
  const roomClass = classRows[0];

  const state = windowState(room.openAt, room.closeAt, new Date());

  return (
    <div>
      <div className="card">
        <h1>{room.name}</h1>
        <p>
          Đề: <strong>{exam.title}</strong> — {exam.subject} lớp {exam.grade}
        </p>
        <p className="muted">
          Thời hạn làm bài: {room.durationMinutes} phút · Số lần làm tối đa:{" "}
          {maxAttemptsLabel(room.maxAttempts)} · Mở từ: {fmtDate(room.openAt)}{" "}
          · Đóng lúc: {fmtDate(room.closeAt)}
        </p>
        {state === "not-open" && (
          <p className="alert alert-warn">
            Chưa đến giờ mở. Phòng thi mở lúc{" "}
            <strong>{fmtDate(room.openAt)}</strong>. Em nhập họ tên để xem
            thông tin lượt làm, đến giờ mở mới bắt đầu được.
          </p>
        )}
        {state === "closed" && (
          <p className="alert alert-error">
            Phòng thi đã đóng lúc <strong>{fmtDate(room.closeAt)}</strong>.
            Không thể bắt đầu lượt mới; lượt đang làm dở sẽ tự nộp.
          </p>
        )}
      </div>
      <StudentExam code={code} defaultClassName={roomClass?.name ?? ""} />
    </div>
  );
}
