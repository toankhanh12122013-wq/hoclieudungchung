import Link from "next/link";
import { eq, sql } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import GeminiKeyForm from "@/components/GeminiKeyForm";
import PinEntry from "@/components/PinEntry";
import { trialBadgeText, type TrialState } from "@/lib/trial";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getSession();

  // Học sinh chỉ nhập mã PIN vào lớp; không liệt kê phòng/mã công khai.
  const roomsSection = (
    <section className="card">
      <PinEntry />
    </section>
  );

  // ---------- Chưa đăng nhập: landing công khai ----------
  if (!session) {
    return (
      <div>
        <section className="hero">
          <span className="hero-badge">📝 Kho Đề Thầy Tâm</span>
          <h1>Hệ thống Kiểm tra &amp; Chấm tự luận AI</h1>
          <p>
            Số hóa đề thi Toán từ PDF, Ảnh, Word bằng AI; tổ chức phòng thi trực
            tuyến cho học sinh và chấm tự luận tự động — theo đúng cấu trúc 4 phần
            của Bộ GD&amp;ĐT.
          </p>
          <div className="hero-actions">
            <Link href="/login" className="btn btn-primary">
              Đăng nhập giáo viên
            </Link>
            <Link href="/register" className="btn">
              Đăng ký dùng thử 5 lượt AI miễn phí
            </Link>
            <a href="#phong-thi" className="btn">
              Vào lớp của em bằng mã PIN
            </a>
            <Link href="/thi-thu" className="btn">
              Đề thi thử
            </Link>
            <Link href="/hoc-lieu" className="btn">
              Kho học liệu
            </Link>
          </div>
        </section>
        <div id="phong-thi">{roomsSection}</div>
      </div>
    );
  }

  // ---------- Đã đăng nhập: dashboard giáo viên ----------
  let hasKey = false;
  let trial: TrialState | null = null;
  let stats = { classCount: 0, studentCount: 0, examCount: 0, submissionCount: 0 };
  let dbError = "";
  if (!isDbConfigured()) {
    dbError =
      "Chưa cấu hình DATABASE_URL nên chưa tải được dữ liệu. Hãy khai báo biến môi trường DATABASE_URL rồi tải lại trang.";
  } else {
    try {
      const db = getDb();
      // Đếm bằng SQL aggregate, không tải toàn bộ bản ghi về máy chủ.
      const [keyRows, countRows] = await Promise.all([
        db.select({ geminiApiKey: teachers.geminiApiKey, role: teachers.role, isPro: teachers.isPro, trialUsesLeft: teachers.trialUsesLeft }).from(teachers).where(eq(teachers.id, session.id)).limit(1),
        db.execute(sql`SELECT
          (SELECT count(*)::int FROM classes WHERE teacher_id=${session.id}) AS classes,
          (SELECT count(*)::int FROM students s JOIN classes c ON c.id=s.class_id WHERE c.teacher_id=${session.id}) AS students,
          (SELECT count(*)::int FROM exams WHERE teacher_id=${session.id}) AS exams,
          (SELECT count(*)::int FROM submissions sb JOIN rooms r ON r.id=sb.room_id JOIN exams e ON e.id=r.exam_id WHERE e.teacher_id=${session.id} AND sb.submitted_at IS NOT NULL) AS submissions`),
      ]);
      const cnt = (Array.isArray(countRows) ? countRows[0] : (countRows as { rows?: Record<string, unknown>[] }).rows?.[0]) ?? {};
      hasKey = Boolean(keyRows[0]?.geminiApiKey);
      if (keyRows[0]) {
        trial = {
          role: keyRows[0].role,
          isPro: keyRows[0].isPro,
          trialUsesLeft: keyRows[0].trialUsesLeft,
        };
      }
      stats = { classCount: Number(cnt.classes ?? 0), studentCount: Number(cnt.students ?? 0), examCount: Number(cnt.exams ?? 0), submissionCount: Number(cnt.submissions ?? 0) };
    } catch (e) {
      dbError =
        e instanceof Error ? e.message : "Không tải được dữ liệu từ database.";
    }
  }

  return (
    <div>
      <div className="dash-head">
        <div>
          <h1>Xin chào, {session.name} 👋</h1>
          <p className="muted">
            Trang quản trị giáo viên — tạo đề bằng AI, giao đề cho lớp và theo dõi kết quả.
          </p>
        </div>
      </div>
      {trial && (
        <p>
          <span
            className={`badge ${trial.isPro || trial.role === "admin" ? "badge-green" : trial.trialUsesLeft > 0 ? "badge-blue" : "badge-gray"}`}
          >
            {trialBadgeText(trial)}
          </span>
          {!trial.isPro && trial.role !== "admin" && trial.trialUsesLeft <= 0 && (
            <span className="muted">
              {" "}
              Hết lượt dùng thử AI — liên hệ quản trị viên để được kích hoạt.
              Các chức năng không dùng AI vẫn dùng bình thường.
            </span>
          )}
        </p>
      )}
      {dbError && <div className="alert alert-error">{dbError}</div>}

      <section className="card">
        <h2>Cấu hình Gemini API Key</h2>
        <GeminiKeyForm initialHasKey={hasKey} />
      </section>

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <Link href="/admin/exams/create" className="btn btn-primary">
          Tạo đề thi từ PDF / Ảnh / Word
        </Link>
        <Link href="/admin/classes" className="btn">
          Quản lý lớp học
        </Link>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <span className="ico">👥</span>
          <div>
          <div className="num">{stats.classCount}</div>
          <div className="lbl">Lớp học</div>
          </div>
        </div>
        <div className="stat-card">
          <span className="ico">🎓</span>
          <div>
          <div className="num">{stats.studentCount}</div>
          <div className="lbl">Học sinh</div>
          </div>
        </div>
        <div className="stat-card">
          <span className="ico">🗂️</span>
          <div>
          <div className="num">{stats.examCount}</div>
          <div className="lbl">Đề thi đã tạo</div>
          </div>
        </div>
        <div className="stat-card">
          <span className="ico">✅</span>
          <div>
          <div className="num">{stats.submissionCount}</div>
          <div className="lbl">Lượt nộp bài</div>
          </div>
        </div>
      </div>

      <div className="func-grid">
        <Link href="/admin/exams/create" className="func-card">
          <span className="ico">🤖</span>
          <div className="t">Tạo đề thi bằng AI</div>
          <div className="d">Bóc tách đề từ PDF/Ảnh/Word hoặc sinh đề theo mô tả, ma trận.</div>
        </Link>
        <Link href="/admin/exams" className="func-card">
          <span className="ico">🗂️</span>
          <div className="t">Kho đề thi</div>
          <div className="d">Xem, sửa, nhân bản và xuất bản các đề thi đã tạo.</div>
        </Link>
        <Link href="/admin/exams/assign" className="func-card">
          <span className="ico">🚪</span>
          <div className="t">Giao đề &amp; Phòng thi</div>
          <div className="d">Chọn đề, chọn lớp, cài đặt thời gian; học sinh vào bằng mã PIN của lớp.</div>
        </Link>
        <Link href="/admin/materials" className="func-card">
          <span className="ico">📂</span>
          <div className="t">Kho học liệu</div>
          <div className="d">Tải tài liệu Word/PDF lên kho, học sinh xem và tải ở trang /hoc-lieu.</div>
        </Link>
        <Link href="/admin/mock-exams" className="func-card">
          <span className="ico">📝</span>
          <div className="t">Đề thi thử</div>
          <div className="d">Mở đề cho học sinh tự luyện tính giờ, chấm tự động, bảng xếp hạng.</div>
        </Link>
        <Link href="/admin/results" className="func-card">
          <span className="ico">✅</span>
          <div className="t">Kết quả &amp; Chấm điểm</div>
          <div className="d">Xem bài nộp, chấm tự luận bằng AI và xuất kết quả.</div>
        </Link>
      </div>

      {roomsSection}
    </div>
  );
}
