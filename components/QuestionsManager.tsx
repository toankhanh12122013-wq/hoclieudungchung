"use client";

import { memo, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MathText } from "./Katex";
import ExamExportBar from "./ExamExportBar";
import {
  BANK_TYPES,
  CHAPTERS,
  CHAPTERS_BY_GRADE,
  GRADES,
  gradeOfChapter,
  DEFAULT_LEVEL_MATRIX,
  LEVELS,
  MATRIX_LEVELS,
  levelMatrixTotals,
  type BankContent,
  type BankQuestionType,
  type LevelMatrix,
  type MatrixLevel,
} from "@/lib/question-bank";
import type { McqQuestion, ShortQuestion, TfQuestion } from "@/lib/exam-types";

interface BankItem {
  id: number;
  type: BankQuestionType;
  content: BankContent;
  grade?: string;
  chapter: string;
  level: string;
  sourceTitle: string;
  shared: boolean;
  isMine: boolean;
  ownerName: string;
}

interface Stats {
  total: number;
  mine: number;
  mineShared?: number;
  mcq: number;
  tf: number;
  short: number;
  unclassified: number;
  grade10?: number;
  grade11?: number;
  grade12?: number;
  byTypeLevel?: Record<string, Record<string, number>>;
}

const PART_LABEL: Record<BankQuestionType, string> = {
  mcq: "Phần I. Trắc nghiệm",
  tf: "Phần II. Đúng/Sai",
  short: "Phần III. Trả lời ngắn",
};

/** Mẫu ma trận chọn sẵn: bấm một mẫu là điền tên đề + khối + số câu + thời gian.
 * Thầy vẫn sửa tay mọi ô sau đó (chuyển thành "Tự nhập"). */
const MATRIX_PRESETS: {
  id: string; label: string; title: string; grade: string; duration: number;
  matrix: LevelMatrix;
}[] = [
  { id: "tn12", label: "Thi thử tốt nghiệp Toán 12 (12 + 4 + 6)", title: "Đề thi thử tốt nghiệp Toán 12 (tạo theo ma trận)", grade: "12", duration: 90,
    matrix: { mcq: { "Nhận biết": 5, "Thông hiểu": 4, "Vận dụng": 2, "Vận dụng cao": 1 }, tf: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 1, "Vận dụng cao": 1 }, short: { "Nhận biết": 1, "Thông hiểu": 2, "Vận dụng": 2, "Vận dụng cao": 1 } } },
  { id: "ck12", label: "Cuối kì Toán 12 (12 + 4 + 6)", title: "Đề cuối kì Toán 12 (tạo theo ma trận)", grade: "12", duration: 90,
    matrix: { mcq: { "Nhận biết": 5, "Thông hiểu": 4, "Vận dụng": 2, "Vận dụng cao": 1 }, tf: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 1, "Vận dụng cao": 1 }, short: { "Nhận biết": 1, "Thông hiểu": 2, "Vận dụng": 2, "Vận dụng cao": 1 } } },
  { id: "gk12", label: "Giữa kì Toán 12 (12 + 2 + 4)", title: "Đề giữa kì Toán 12 (tạo theo ma trận)", grade: "12", duration: 60,
    matrix: { mcq: { "Nhận biết": 5, "Thông hiểu": 4, "Vận dụng": 2, "Vận dụng cao": 1 }, tf: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 0, "Vận dụng cao": 0 }, short: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 1, "Vận dụng cao": 1 } } },
  { id: "ck11", label: "Cuối kì Toán 11 (12 + 2 + 4)", title: "Đề cuối kì Toán 11 (tạo theo ma trận)", grade: "11", duration: 60,
    matrix: { mcq: { "Nhận biết": 5, "Thông hiểu": 4, "Vận dụng": 2, "Vận dụng cao": 1 }, tf: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 0, "Vận dụng cao": 0 }, short: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 1, "Vận dụng cao": 1 } } },
  { id: "gk11", label: "Giữa kì Toán 11 (12 + 2 + 4)", title: "Đề giữa kì Toán 11 (tạo theo ma trận)", grade: "11", duration: 60,
    matrix: { mcq: { "Nhận biết": 5, "Thông hiểu": 4, "Vận dụng": 2, "Vận dụng cao": 1 }, tf: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 0, "Vận dụng cao": 0 }, short: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 1, "Vận dụng cao": 1 } } },
  { id: "ck10", label: "Cuối kì Toán 10 (12 + 2 + 4)", title: "Đề cuối kì Toán 10 (tạo theo ma trận)", grade: "10", duration: 60,
    matrix: { mcq: { "Nhận biết": 5, "Thông hiểu": 4, "Vận dụng": 2, "Vận dụng cao": 1 }, tf: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 0, "Vận dụng cao": 0 }, short: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 1, "Vận dụng cao": 1 } } },
  { id: "gk10", label: "Giữa kì Toán 10 (12 + 2 + 4)", title: "Đề giữa kì Toán 10 (tạo theo ma trận)", grade: "10", duration: 60,
    matrix: { mcq: { "Nhận biết": 5, "Thông hiểu": 4, "Vận dụng": 2, "Vận dụng cao": 1 }, tf: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 0, "Vận dụng cao": 0 }, short: { "Nhận biết": 1, "Thông hiểu": 1, "Vận dụng": 1, "Vận dụng cao": 1 } } },
];

function typeLabel(t: string) {
  return BANK_TYPES.find((x) => x.value === t)?.label || t;
}

const QuestionPreview = memo(function QuestionPreview({ item, showAnswers = true, showExplanation = true }: { item: BankItem; showAnswers?: boolean; showExplanation?: boolean }) {
  const c = item.content;
  return (
    <div>
      <MathText text={c.question || ""} />
      {item.type === "mcq" && (
        <div style={{ marginTop: "0.4rem" }}>
          {((c as McqQuestion).options || []).map((op, i) => (
            <div
              key={i}
              style={{
                fontWeight: showAnswers && i === (c as McqQuestion).answer ? 700 : 400,
                color: showAnswers && i === (c as McqQuestion).answer ? "#166534" : undefined,
              }}
            >
              {"ABCD"[i]}. <MathText text={op} />
              {showAnswers && i === (c as McqQuestion).answer ? " ✓" : ""}
            </div>
          ))}
        </div>
      )}
      {item.type === "tf" && (
        <div style={{ marginTop: "0.4rem" }}>
          {((c as TfQuestion).statements || []).map((s, i) => (
            <div key={i}>
              {"abcd"[i]}) <MathText text={s.text} />
              {showAnswers && <> — <strong>{s.answer ? "Đúng" : "Sai"}</strong></>}
            </div>
          ))}
        </div>
      )}
      {item.type === "short" && showAnswers && (
        <div style={{ marginTop: "0.4rem" }}>
          Đáp số: <strong>{(c as ShortQuestion).answer}</strong>
        </div>
      )}
      {showExplanation && c.explanation && (
        <details style={{ marginTop: "0.4rem" }}>
          <summary className="muted">Lời giải</summary>
          <MathText text={c.explanation} />
        </details>
      )}
    </div>
  );
});

export default function QuestionsManager() {
  const [items, setItems] = useState<BankItem[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [type, setType] = useState("");
  const [grade, setGrade] = useState("");
  const [chapter, setChapter] = useState(() => typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("chapter") ?? "" : "");
  const [level, setLevel] = useState("");
  const [scope, setScope] = useState("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [chapters, setChapters] = useState<string[]>([]);

  // Ma trận
  const [title, setTitle] = useState("Đề cuối kì Toán 12 (tạo theo ma trận)");
  const [levelMatrix, setLevelMatrix] = useState<LevelMatrix>(() =>
    JSON.parse(JSON.stringify(DEFAULT_LEVEL_MATRIX))
  );
  // Số câu sẵn có dạng × mức độ (theo lọc chương của ma trận).
  const [available, setAvailable] = useState<Record<string, Record<string, number>> | null>(null);
  const [duration, setDuration] = useState(90);
  const [matrixChapters, setMatrixChapters] = useState<string[]>(() => { const c = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("chapter") : null; return c ? [c] : []; });
  const [matrixGrade, setMatrixGrade] = useState("");
  const [preset, setPreset] = useState("custom");
  function applyPreset(id: string) {
    setPreset(id);
    const pr = MATRIX_PRESETS.find((x) => x.id === id);
    if (!pr) return; // "Tự nhập": giữ nguyên số đang có, thầy đánh tay
    setTitle(pr.title);
    setDuration(pr.duration);
    setLevelMatrix(JSON.parse(JSON.stringify(pr.matrix)));
    setMatrixGrade(pr.grade);
    setMatrixChapters([]);
  }
  const [preview, setPreview] = useState<BankItem[]>([]);
  const [warning, setWarning] = useState("");
  const [showAnswers, setShowAnswers] = useState(true);
  const [showExplanation, setShowExplanation] = useState(false);
  const [createdExam, setCreatedExam] = useState<{ id: number; title: string } | null>(null);

  useEffect(() => { setPage(1); }, [type, grade, chapter, level, scope, q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const sp = new URLSearchParams();
      if (type) sp.set("type", type);
      if (grade) sp.set("grade", grade);
      if (chapter) sp.set("chapter", chapter);
      if (level) sp.set("level", level);
      if (scope) sp.set("scope", scope);
      if (q.trim()) sp.set("q", q.trim());
      sp.set("page", String(page));
      sp.set("pageSize", "30");
      const res = await fetch(`/api/questions?${sp.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tải được ngân hàng câu hỏi.");
        return;
      }
      setItems(data.questions ?? []);
      setStats(data.stats ?? null);
      setTotal(data.total ?? (data.questions ?? []).length);
      setTotalPages(data.totalPages ?? 1);
      if (Array.isArray(data.chapters)) setChapters(data.chapters);
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setLoading(false);
    }
  }, [type, grade, chapter, level, scope, q, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  // Cập nhật số câu sẵn có từng ô ma trận khi đổi lọc chương.
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/questions/matrix", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ availableOnly: true, chapters: matrixChapters, grade: matrixGrade }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.available) setAvailable(data.available);
      } catch {
        /* giữ số cũ, bốc thử vẫn báo thiếu chính xác */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [matrixChapters, matrixGrade]);

  async function extractAll() {
    if (
      !confirm(
        "Tách toàn bộ câu hỏi từ mọi đề của thầy vào ngân hàng? Câu trùng tự bỏ qua."
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/questions/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tách được câu.");
        return;
      }
      setNotice(data.message || "Đã tách câu vào ngân hàng.");
      await load();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  async function shareAll(shared: boolean, filtered: boolean) {
    const mine = stats?.mine ?? 0;
    const mineShared = stats?.mineShared ?? 0;
    const filterDesc = [
      type ? typeLabel(type) : "",
      grade ? `Khối ${grade}` : "",
      chapter,
      level,
    ]
      .filter(Boolean)
      .join(" · ");
    const msg = filtered
      ? shared
        ? `Chia sẻ cho giáo viên mọi câu của thầy khớp bộ lọc (${filterDesc})? Đồng nghiệp sẽ xem và bốc các câu này vào đề của họ được.`
        : `Bỏ chia sẻ mọi câu của thầy khớp bộ lọc (${filterDesc})? Đồng nghiệp sẽ không còn thấy các câu này.`
      : shared
        ? `Chia sẻ tất cả ${mine} câu của thầy cho giáo viên? Hiện đã chia sẻ ${mineShared}/${mine} câu. Đồng nghiệp sẽ xem và bốc mọi câu này vào đề của họ được.`
        : `Bỏ chia sẻ tất cả câu của thầy? Hiện đang chia sẻ ${mineShared}/${mine} câu. Đồng nghiệp sẽ không còn thấy các câu này.`;
    if (!confirm(msg)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/questions/share-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          filtered ? { shared, type, grade, chapter, level } : { shared }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không chia sẻ hàng loạt được.");
        return;
      }
      setNotice(data.message || "Đã cập nhật chia sẻ.");
      await load();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  async function patchItem(id: number, patch: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/questions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không sửa được câu hỏi.");
        return;
      }
      await load();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem(item: BankItem) {
    if (!confirm("Xóa câu này khỏi ngân hàng?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/questions/${item.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không xóa được câu hỏi.");
        return;
      }
      setNotice("Đã xóa câu khỏi ngân hàng.");
      await load();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  function toggle(list: string[], value: string, set: (v: string[]) => void) {
    set(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  }

  async function matrix(previewOnly: boolean) {
    setBusy(true);
    setError("");
    setWarning("");
    try {
      const res = await fetch("/api/questions/matrix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          matrix: levelMatrix,
          counts: levelMatrixTotals(levelMatrix).byType,
          chapters: matrixChapters,
          grade: matrixGrade,
          durationMinutes: duration,
          preview: previewOnly,
          pickedIds: !previewOnly && preview.length ? preview.map((x) => x.id) : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tạo được đề theo ma trận.");
        return;
      }
      if (previewOnly) {
        if (data.available) setAvailable(data.available);
        setPreview(data.picked ?? []);
        setWarning(data.warning || "");
        setNotice(
          data.warning
            ? "Bốc thử xong nhưng chưa đủ câu, xem cảnh báo bên dưới."
            : `Bốc thử đủ ${data.pickedCount} câu. Thầy xem trước rồi bấm "Tạo đề và lưu vào Kho đề thi".`
        );
      } else {
        setCreatedExam(data.examId ? { id: data.examId, title: data.title || title } : null);
        setNotice(data.message || "Đã tạo đề theo ma trận.");
      }
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  async function replacePreview(item: BankItem) {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/questions/matrix", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapters: matrixChapters, grade: matrixGrade,
          replace: { type: item.type, level: item.level, excludeIds: preview.map((x) => x.id) } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.item) { setError(data?.error || "Không đổi được câu."); return; }
      setPreview(preview.map((x) => (x.id === item.id ? { ...x, ...data.item } : x)));
    } catch { setError("Không kết nối được máy chủ."); }
    finally { setBusy(false); }
  }
  const chapterOptions = Array.from(new Set([...CHAPTERS, ...chapters]));
  const extraChapters = chapters.filter((c) => !(CHAPTERS as readonly string[]).includes(c));
  const visibleGrades = grade ? GRADES.filter((g) => g === grade) : GRADES;

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.5rem",
        }}
      >
        <h1>Ngân hàng câu hỏi</h1>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button className="btn" disabled={busy} onClick={extractAll}>
            Tách tất cả đề của tôi vào ngân hàng
          </button>
          <Link href="/admin/exams" className="btn">
            Kho đề thi
          </Link>
        </div>
      </div>
      <p className="muted">
        Mỗi câu đứng riêng, gắn nhãn khối 10/11/12, chuyên đề và mức độ. Chọn khối trước rồi chọn chuyên đề của khối đó. Tách câu từ các đề
        trong kho, kiểm tra nhãn, rồi bốc câu theo ma trận ghép thành đề mới.
        Câu trùng nội dung tự bỏ qua.
      </p>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-ok">{notice}</div>}

      {stats && (
        <div className="stat-grid">
          <div className="stat-card">
            <div className="num">{stats.total}</div>
            <div className="lbl">Câu thấy được ({stats.mine} của thầy)</div>
          </div>
          <div className="stat-card">
            <div className="num">{stats.mcq}</div>
            <div className="lbl">Trắc nghiệm</div>
          </div>
          <div className="stat-card">
            <div className="num">{stats.tf}</div>
            <div className="lbl">Đúng/Sai</div>
          </div>
          <div className="stat-card">
            <div className="num">{stats.short}</div>
            <div className="lbl">Trả lời ngắn</div>
          </div>
          <div className="stat-card">
            <div className="num">{stats.grade10 ?? 0} · {stats.grade11 ?? 0} · {stats.grade12 ?? 0}</div>
            <div className="lbl">Câu khối 10 · 11 · 12</div>
          </div>
          <div className="stat-card">
            <div className="num">{stats.unclassified}</div>
            <div className="lbl">Chưa phân loại đủ nhãn</div>
          </div>
        </div>
      )}

      <div className="card">
        <h2>Chia sẻ ngân hàng cho giáo viên</h2>
        <p className="muted">
          Hiện đã chia sẻ {stats?.mineShared ?? 0}/{stats?.mine ?? 0} câu của
          thầy. Đồng nghiệp xem và bốc câu đã chia sẻ vào đề của họ được;
          sửa/xóa vẫn chỉ thầy. Chia sẻ từng câu ở nút dưới mỗi câu, hoặc chia
          sẻ đồng loạt tại đây.
        </p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            className="btn btn-primary"
            disabled={busy || !stats?.mine}
            onClick={() => shareAll(true, false)}
          >
            Chia sẻ tất cả câu của tôi cho giáo viên ({stats?.mine ?? 0} câu)
          </button>
          <button
            className="btn"
            disabled={busy || !stats?.mineShared}
            onClick={() => shareAll(false, false)}
          >
            Bỏ chia sẻ tất cả
          </button>
          {(type || grade || chapter || level) && (
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => shareAll(true, true)}
              >
                Chia sẻ câu khớp bộ lọc bên dưới
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => shareAll(false, true)}
              >
                Bỏ chia sẻ câu khớp bộ lọc
              </button>
            </>
          )}
        </div>
        {(type || grade || chapter || level) && (
          <p className="muted" style={{ marginTop: "0.5rem" }}>
            Bộ lọc đang chọn: {[type ? typeLabel(type) : "", grade ? `Khối ${grade}` : "", chapter, level]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </div>

      <div className="card">
        <h2>Tạo đề theo ma trận</h2>
        <p className="muted" style={{ marginBottom: "0.25rem" }}>
          Hai cách: <strong>chọn mẫu có sẵn</strong> (điền luôn tên đề, khối, số câu, thời gian)
          hoặc <strong>tự nhập</strong> — đánh tên đề và số câu từng ô ở dưới.
        </p>
        <div className="form-row">
          <label>
            Mẫu ma trận
            <select className="select" value={preset} onChange={(e) => applyPreset(e.target.value)}>
              <option value="custom">Tự nhập (đánh tay)</option>
              {MATRIX_PRESETS.map((pr) => (
                <option key={pr.id} value={pr.id}>{pr.label}</option>
              ))}
            </select>
          </label>
          <label>
            Khối lớp bốc câu
            <select className="select" value={matrixGrade} onChange={(e) => { setMatrixGrade(e.target.value); setMatrixChapters([]); setPreset("custom"); }}>
              <option value="">Tất cả khối 10 · 11 · 12</option>
              {GRADES.map((g) => <option key={g} value={g}>Khối {g}</option>)}
            </select>
          </label>
        </div>
        <div className="form-row">
          <input
            className="input"
            value={title}
            onChange={(e) => { setTitle(e.target.value); setPreset("custom"); }}
            placeholder="Tên đề mới"
          />
          <input
            className="input"
            type="number"
            min={5}
            value={duration}
            onChange={(e) => { setDuration(Number(e.target.value) || 90); setPreset("custom"); }}
            placeholder="Thời gian (phút)"
          />
        </div>
        <p className="muted" style={{ marginBottom: "0.25rem" }}>
          Ma trận mức độ — nhập số câu Nhận biết / Thông hiểu / Vận dụng /
          Vận dụng cao cho từng phần. Dưới mỗi ô là số câu ngân hàng đang có
          (theo lọc chương bên dưới); ô đỏ là cần nhiều hơn số đang có.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Phần</th>
                {MATRIX_LEVELS.map((l) => (
                  <th key={l}>{l}</th>
                ))}
                <th>Tổng phần</th>
              </tr>
            </thead>
            <tbody>
              {BANK_TYPES.map((t) => (
                <tr key={t.value}>
                  <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{PART_LABEL[t.value]}</td>
                  {MATRIX_LEVELS.map((l: MatrixLevel) => {
                    const have =
                      available?.[t.value]?.[l] ??
                      stats?.byTypeLevel?.[t.value]?.[l];
                    const need = levelMatrix[t.value][l];
                    const short = have != null && need > have;
                    return (
                      <td key={l} style={{ textAlign: "center" }}>
                        <input
                          className="input"
                          type="number"
                          min={0}
                          max={50}
                          aria-label={`${PART_LABEL[t.value]} mức ${l}`}
                          style={{
                            width: "4.5rem",
                            textAlign: "center",
                            borderColor: short ? "#dc2626" : undefined,
                            color: short ? "#dc2626" : undefined,
                            fontWeight: short ? 700 : undefined,
                          }}
                          value={need}
                          onChange={(e) => {
                            setPreset("custom");
                            setLevelMatrix({
                              ...levelMatrix,
                              [t.value]: {
                                ...levelMatrix[t.value],
                                [l]: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                              },
                            });
                          }}
                        />
                        <div
                          className="muted"
                          style={{ fontSize: "0.8rem", color: short ? "#dc2626" : undefined }}
                        >
                          {have != null ? `có ${have}` : ""}
                        </div>
                      </td>
                    );
                  })}
                  <td style={{ textAlign: "center", fontWeight: 700 }}>
                    {levelMatrixTotals(levelMatrix).byType[t.value]}
                  </td>
                </tr>
              ))}
              <tr>
                <td style={{ fontWeight: 700 }}>Tổng mức độ</td>
                {MATRIX_LEVELS.map((l) => (
                  <td key={l} style={{ textAlign: "center", fontWeight: 700 }}>
                    {levelMatrixTotals(levelMatrix).byLevel[l]}
                  </td>
                ))}
                <td style={{ textAlign: "center", fontWeight: 700 }}>
                  {levelMatrixTotals(levelMatrix).total} câu
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginBottom: "0.25rem" }}>
          Lọc chuyên đề theo khối{matrixGrade ? ` ${matrixGrade}` : " 10 · 11 · 12"} (không chọn = tất cả chuyên đề của khối):
        </p>
        {(matrixGrade ? GRADES.filter((g) => g === matrixGrade) : GRADES).map((g) => (
          <div key={g} style={{ marginBottom: "0.4rem" }}>
            <strong>Khối {g}:</strong>{" "}
            <span style={{ display: "inline-flex", gap: "0.75rem", flexWrap: "wrap" }}>
              {CHAPTERS_BY_GRADE[g].map((c) => (
                <label key={c} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={matrixChapters.includes(c)}
                    onChange={() => toggle(matrixChapters, c, setMatrixChapters)}
                  />
                  {c}
                </label>
              ))}
            </span>
          </div>
        ))}
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem", flexWrap: "wrap" }}>
          <button className="btn" disabled={busy} onClick={() => matrix(true)}>
            Bốc thử xem trước
          </button>
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() => matrix(false)}
          >
            Tạo đề và lưu vào Kho đề thi
          </button>
        </div>
        <ExamExportBar
          preview={{
            pickedIds: preview.map((x) => x.id),
            title,
            durationMinutes: duration,
          }}
        />
        {warning && (
          <div className="alert alert-error" style={{ marginTop: "0.75rem" }}>
            {warning}
          </div>
        )}
        {createdExam && (
          <div className="alert alert-ok" style={{ marginTop: "0.75rem" }}>
            Đã tạo đề nháp “{createdExam.title}”.{" "}
            <Link className="btn btn-sm btn-primary" href={`/admin/exams?exam=${createdExam.id}`}>Xem đề vừa tạo</Link>{" "}
            <Link className="btn btn-sm" href="/admin/exams">Vào Kho đề thi</Link>
            <ExamExportBar examId={createdExam.id} />
          </div>
        )}
        {preview.length > 0 && (
          <div style={{ marginTop: "1rem" }}>
            <h3>Xem trước đề: {preview.length} câu đã bốc (đúng các câu này sẽ được lưu)</h3>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
              <label className="checkbox-row"><input type="checkbox" checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} /> Hiện đáp án</label>
              <label className="checkbox-row"><input type="checkbox" checked={showExplanation} onChange={(e) => setShowExplanation(e.target.checked)} /> Hiện lời giải</label>
            </div>
            {BANK_TYPES.map((t, partIdx) => {
              const partItems = preview.filter((x) => x.type === t.value);
              if (!partItems.length) return null;
              return (
                <div key={t.value}>
                  <h4>Phần {["I", "II", "III"][partIdx]}. {t.label} ({partItems.length} câu)</h4>
                  {partItems.map((item, idx) => (
                    <div key={item.id} style={{ borderTop: "1px solid #e5e7eb", padding: "0.75rem 0" }}>
                      {(item.grade || gradeOfChapter(item.chapter)) && <span className="badge badge-blue">Khối {item.grade || gradeOfChapter(item.chapter)}</span>}{" "}
                      <span className="badge badge-gray">{item.chapter}</span>{" "}
                      <span className="badge badge-yellow">{item.level}</span>
                      <div style={{ marginTop: "0.4rem" }}>
                        <strong>Câu {idx + 1}.</strong>{" "}
                        <QuestionPreview item={item} showAnswers={showAnswers} showExplanation={showExplanation} />
                      </div>
                      <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.4rem" }}>
                        <button className="btn btn-sm" disabled={busy} onClick={() => replacePreview(item)}>Đổi câu khác</button>
                        <button className="btn btn-sm" disabled={busy} onClick={() => setPreview(preview.filter((x) => x.id !== item.id))}>Bỏ câu này</button>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card">
        <div className="form-row">
          <input
            className="input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm trong nội dung câu, nguồn đề..."
          />
          <select className="select" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Tất cả dạng câu</option>
            {BANK_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={grade}
            onChange={(e) => { setGrade(e.target.value); setChapter(""); }}
          >
            <option value="">Tất cả khối</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>Khối {g}</option>
            ))}
          </select>
          <select
            className="select"
            value={chapter}
            onChange={(e) => setChapter(e.target.value)}
          >
            <option value="">{grade ? `Tất cả chuyên đề khối ${grade}` : "Tất cả chuyên đề"}</option>
            {visibleGrades.map((g) => (
              <optgroup key={g} label={`Khối ${g}`}>
                {CHAPTERS_BY_GRADE[g].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </optgroup>
            ))}
            {!grade && (
              <optgroup label="Khác">
                {["Chưa phân loại", ...extraChapters].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </optgroup>
            )}
          </select>
          <select className="select" value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">Tất cả mức độ</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <select className="select" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">Của tôi + dùng chung</option>
            <option value="mine">Chỉ của tôi</option>
            <option value="shared">Chỉ dùng chung</option>
          </select>
        </div>
      </div>

      {total > 0 && (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", margin: "0.75rem 0", flexWrap: "wrap" }}>
          <button className="btn btn-sm" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>← Trang trước</button>
          <span className="muted">Trang {page}/{totalPages} · {total} câu khớp lọc (30 câu/trang)</span>
          <button className="btn btn-sm" disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)}>Trang sau →</button>
        </div>
      )}
      {loading ? (
        <p className="muted">Đang tải...</p>
      ) : items.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2rem" }}>
          <p style={{ fontSize: "1.1rem" }}>Ngân hàng chưa có câu nào khớp lọc</p>
          <p className="muted">
            Bấm “Tách tất cả đề của tôi vào ngân hàng” ở trên, hoặc vào Kho đề
            thi bấm “Tách câu vào ngân hàng” ở từng đề.
          </p>
        </div>
      ) : (
        items.map((item) => (
          <div className="card" key={item.id}>
            <div
              style={{
                display: "flex",
                gap: "0.5rem",
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <span className="badge badge-blue">{typeLabel(item.type)}</span>
              {(item.grade || gradeOfChapter(item.chapter)) && <span className="badge badge-blue">Khối {item.grade || gradeOfChapter(item.chapter)}</span>}
              <span className="badge badge-gray">{item.chapter}</span>
              <span className="badge badge-yellow">{item.level}</span>
              {item.shared && <span className="badge badge-green">Đã chia sẻ</span>}
              <span className="muted" style={{ fontSize: "0.85rem" }}>
                Nguồn: {item.sourceTitle || "—"}
                {!item.isMine ? ` · ${item.ownerName}` : ""}
              </span>
            </div>
            <div style={{ marginTop: "0.6rem" }}>
              <QuestionPreview item={item} />
            </div>
            {item.isMine && (
              <div
                className="form-row"
                style={{ marginTop: "0.75rem", alignItems: "end" }}
              >
                <label>
                  Chuyên đề (khối đi theo)
                  <select
                    className="select"
                    value={item.chapter}
                    disabled={busy}
                    onChange={(e) => patchItem(item.id, { chapter: e.target.value })}
                  >
                    {GRADES.map((g) => (
                      <optgroup key={g} label={`Khối ${g}`}>
                        {CHAPTERS_BY_GRADE[g].map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </optgroup>
                    ))}
                    <optgroup label="Khác">
                      {chapterOptions.filter((c) => !gradeOfChapter(c)).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                <label>
                  Mức độ
                  <select
                    className="select"
                    value={item.level}
                    disabled={busy}
                    onChange={(e) => patchItem(item.id, { level: e.target.value })}
                  >
                    {LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => patchItem(item.id, { shared: !item.shared })}
                >
                  {item.shared ? "Ngừng chia sẻ" : "Chia sẻ cho giáo viên"}
                </button>
                <button
                  className="btn btn-sm btn-danger"
                  disabled={busy}
                  onClick={() => deleteItem(item)}
                >
                  Xóa
                </button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
