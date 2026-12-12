import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { exams, mockExams } from "@/lib/db/schema";
import { mockWindowState } from "@/lib/mock";
import {
  fmtDateTimeVN,
  maxAttemptsLabel,
  type WindowState,
} from "@/lib/exam-window";

export const dynamic = "force-dynamic";

function fmtTime(d: Date | null): string {
  return fmtDateTimeVN(d);
}

interface OpenMock {
  id: number;
  title: string;
  code: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  maxAttempts: number;
  openAt: Date | null;
  closeAt: Date | null;
  state: WindowState;
}

async function getOpenMocks(): Promise<OpenMock[]> {
  if (!isDbConfigured()) return [];
  try {
    const db = getDb();
    const now = new Date();
    const rows = await db
      .select({ mock: mockExams, subject: exams.subject, grade: exams.grade })
      .from(mockExams)
      .leftJoin(exams, eq(exams.id, mockExams.examId))
      .where(eq(mockExams.isPublished, true))
      .orderBy(desc(mockExams.createdAt));
    // Hiện đề đang mở và sắp mở (chưa đến giờ mở vẫn xem được thông tin);
    // đề đã đóng thì ẩn.
    return rows
      .filter((r) => mockWindowState(r.mock.openAt, r.mock.closeAt, now) !== "closed")
      .map(({ mock: m, subject, grade }) => ({
        id: m.id,
        title: m.title,
        code: m.code,
        subject: subject ?? "—",
        grade: grade ?? "",
        durationMinutes: m.durationMinutes,
        maxAttempts: m.maxAttempts,
        openAt: m.openAt,
        closeAt: m.closeAt,
        state: mockWindowState(m.openAt, m.closeAt, now),
      }));
  } catch {
    // Bảng mock_exams chưa được tạo (chưa chạy SQL nâng cấp).
    return [];
  }
}

export default async function ThiThuPage() {
  const mocks = await getOpenMocks();
  return (
    <div>
      <h1>Đề thi thử</h1>
      <p className="muted">
        Chọn đề, nhập họ tên và lớp để xem thông tin lượt làm rồi bắt đầu.
        Đồng hồ chỉ chạy khi em bấm “Bắt đầu”. Nộp xong xem điểm ngay.
      </p>
      <section className="card">
        {mocks.length === 0 ? (
          <p className="muted">Hiện chưa có đề thi thử nào đang mở hoặc sắp mở.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Đề thi thử</th>
                <th>Môn</th>
                <th>Thời gian</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {mocks.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.title}</strong>
                    <br />
                    <span className="muted" style={{ fontSize: "0.85rem" }}>
                      Mã: {m.code} — thời hạn {m.durationMinutes} phút · tối
                      đa {maxAttemptsLabel(m.maxAttempts)}
                      {m.state === "not-open" ? " · Chưa đến giờ mở" : ""}
                    </span>
                  </td>
                  <td>
                    {m.subject}
                    {m.grade ? ` — Khối ${m.grade}` : ""}
                  </td>
                  <td>
                    Mở từ: {fmtTime(m.openAt)}
                    <br />
                    Đóng lúc: {fmtTime(m.closeAt)}
                  </td>
                  <td>
                    <Link
                      href={`/thi-thu/${m.code}`}
                      className="btn btn-sm btn-primary"
                    >
                      {m.state === "not-open" ? "Xem thông tin" : "Vào thi thử"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
