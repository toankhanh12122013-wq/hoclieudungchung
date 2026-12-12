"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { MathText } from "./Katex";
import {
  emptyParts,
  GRADES,
  newId,
  normalizeTfScoring,
  PART_TITLES,
  rawTotalPoints,
  SUBJECTS,
  TF_FRACTIONS_BO,
  tfScoringLabel,
  type EssayQuestion,
  type ExamParts,
  type McqQuestion,
  type ShortQuestion,
  type TfQuestion,
  type TfScoring,
  type TfScoringMode,
} from "@/lib/exam-types";

export interface ExamEditorInitial {
  id?: number;
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  totalPoints: number;
  status: "draft" | "published";
  parts: ExamParts;
}

const MCQ_POINTS = 0.25;
const TF_POINTS = 0.25;
const SHORT_POINTS = 0.5;
const ESSAY_POINTS = 1;

const ACCEPTED_FILES = ".pdf,.docx,.jpg,.jpeg,.png,.webp,.bmp";
const MAX_FILE_MB = 100;

const DIFFICULTIES = ["Dễ", "Trung bình", "Khó", "Hỗn hợp"] as const;
const DURATIONS = [45, 60, 90, 120];

/** Chuẩn hoá parts trả về từ AI (thiếu id / thiếu trường thì bù mặc định). */
function normalizeAiParts(input: unknown): ExamParts {
  const p = (input ?? {}) as Partial<ExamParts>;
  const mcq: McqQuestion[] = (Array.isArray(p.mcq) ? p.mcq : [])
    .filter((q) => q && typeof q.question === "string")
    .map((q) => ({
      id: typeof q.id === "string" && q.id ? q.id : newId(),
      question: q.question as string,
      options: (Array.isArray(q.options) ? q.options : []).slice(0, 4).map((o) =>
        typeof o === "string" ? o : String(o ?? "")
      ) as [string, string, string, string],
      answer:
        typeof q.answer === "number" && q.answer >= 0 && q.answer <= 3
          ? q.answer
          : 0,
      points:
        typeof q.points === "number" && q.points > 0 ? q.points : MCQ_POINTS,
    }))
    .map((q) => ({
      ...q,
      options: [
        q.options[0] ?? "",
        q.options[1] ?? "",
        q.options[2] ?? "",
        q.options[3] ?? "",
      ] as [string, string, string, string],
    }));
  const tf: TfQuestion[] = (Array.isArray(p.tf) ? p.tf : [])
    .filter((q) => q && typeof q.question === "string")
    .map((q) => ({
      id: typeof q.id === "string" && q.id ? q.id : newId(),
      question: q.question as string,
      statements: (Array.isArray(q.statements) ? q.statements : [])
        .slice(0, 4)
        .map((s) => ({
          text: typeof s?.text === "string" ? s.text : String(s ?? ""),
          answer: Boolean(s?.answer),
        })),
      pointsPerStatement:
        typeof q.pointsPerStatement === "number" && q.pointsPerStatement > 0
          ? q.pointsPerStatement
          : TF_POINTS,
    }))
    .map((q) => ({
      ...q,
      statements: [0, 1, 2, 3].map(
        (i) => q.statements[i] ?? { text: "", answer: false }
      ),
    }));
  const short: ShortQuestion[] = (Array.isArray(p.short) ? p.short : [])
    .filter((q) => q && typeof q.question === "string")
    .map((q) => ({
      id: typeof q.id === "string" && q.id ? q.id : newId(),
      question: q.question as string,
      answer: typeof q.answer === "string" ? q.answer : String(q.answer ?? ""),
      points:
        typeof q.points === "number" && q.points > 0 ? q.points : SHORT_POINTS,
    }));
  const essay: EssayQuestion[] = (Array.isArray(p.essay) ? p.essay : [])
    .filter((q) => q && typeof q.question === "string")
    .map((q) => ({
      id: typeof q.id === "string" && q.id ? q.id : newId(),
      question: q.question as string,
      rubric: typeof q.rubric === "string" ? q.rubric : undefined,
      points:
        typeof q.points === "number" && q.points > 0 ? q.points : ESSAY_POINTS,
    }));
  const tfScoring = normalizeTfScoring(p.tfScoring);
  return { mcq, tf, short, essay, ...(tfScoring ? { tfScoring } : {}) };
}

function aiErrorMessage(res: Response, fallback: string): string {
  if (res.status === 503)
    return "Chưa có Gemini API Key. Hãy nhập key của bạn ở trang chủ (mục Cấu hình Gemini) rồi thử lại.";
  if (res.status === 502)
    return "AI tạm thời không phản hồi (lỗi 502). Vui lòng thử lại sau ít phút.";
  if (res.status === 429)
    return "AI đang quá tải (giới hạn free tier). Vui lòng chờ ít phút rồi thử lại.";
  return fallback;
}

/** Ô nhập LaTeX + xem trước KaTeX, chèn $...$ vào nội dung câu hỏi. */
function FormulaBox({ onInsert }: { onInsert: (latex: string) => void }) {
  const [latex, setLatex] = useState("");
  return (
    <div
      style={{
        background: "#f9fafb",
        border: "1px solid #e5e7eb",
        borderRadius: "0.5rem",
        padding: "0.5rem 0.75rem",
        margin: "0.5rem 0",
      }}
    >
      <label className="label" style={{ marginTop: 0 }}>
        Chèn công thức toán (LaTeX)
      </label>
      <div className="form-row">
        <input
          className="input"
          value={latex}
          onChange={(e) => setLatex(e.target.value)}
          placeholder="Ví dụ: x^2 + 2x + 1 = 0"
        />
        <button
          type="button"
          className="btn btn-sm"
          disabled={!latex.trim()}
          onClick={() => {
            onInsert(latex.trim());
            setLatex("");
          }}
        >
          Chèn vào câu hỏi
        </button>
      </div>
      {latex.trim() && (
        <p className="muted" style={{ marginTop: "0.35rem" }}>
          Xem trước: <MathText text={`$${latex.trim()}$`} />
        </p>
      )}
    </div>
  );
}

export default function ExamEditor({
  initial,
  mode,
}: {
  initial?: ExamEditorInitial | null;
  mode: "create" | "edit";
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [subject, setSubject] = useState(initial?.subject ?? "Toán");
  const [grade, setGrade] = useState(initial?.grade ?? "12");
  const [durationMinutes, setDurationMinutes] = useState(
    initial?.durationMinutes ?? 45
  );
  const [totalPoints, setTotalPoints] = useState(initial?.totalPoints ?? 10);
  const [parts, setParts] = useState<ExamParts>(
    initial?.parts ?? emptyParts()
  );
  const [tab, setTab] = useState<"manual" | "upload" | "generate">("manual");
  // Cách chấm Đúng/Sai của đề này (lưu trong parts.tfScoring).
  const tfScoring: TfScoring = normalizeTfScoring(parts.tfScoring) ?? {
    mode: "bo",
  };
  const [customFractions, setCustomFractions] = useState<string[]>(() =>
    (normalizeTfScoring(initial?.parts?.tfScoring)?.fractions ??
      TF_FRACTIONS_BO).map((v) => String(v).replace(".", ","))
  );
  function setTfScoringMode(mode: TfScoringMode) {
    setParts((p) => ({
      ...p,
      tfScoring:
        mode === "tuy-chinh"
          ? {
              mode,
              fractions: customFractions.map((v) =>
                Number(v.replace(",", "."))
              ) as [number, number, number, number],
            }
          : { mode },
    }));
  }
  function setCustomFraction(index: number, value: string) {
    const next = customFractions.map((v, i) => (i === index ? value : v));
    setCustomFractions(next);
    setParts((p) => ({
      ...p,
      tfScoring: {
        mode: "tuy-chinh",
        fractions: next.map((v) => Number(v.replace(",", "."))) as [
          number,
          number,
          number,
          number,
        ],
      },
    }));
  }
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // --- Tab tải file + AI bóc tách ---
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractSeconds, setExtractSeconds] = useState(0);
  const extractAbortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!extracting) return;
    setExtractSeconds(0);
    const t = setInterval(() => setExtractSeconds((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [extracting]);
  const [aiError, setAiError] = useState("");
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [keySaving, setKeySaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- Tab sinh đề theo mô tả / ma trận ---
  const [genDesc, setGenDesc] = useState("");
  const [genSubject, setGenSubject] = useState("Toán");
  const [genGrade, setGenGrade] = useState("12");
  const [genDifficulty, setGenDifficulty] = useState<string>("Trung bình");
  const [genDuration, setGenDuration] = useState(45);
  const [genMcq, setGenMcq] = useState(12);
  const [genTf, setGenTf] = useState(4);
  const [generating, setGenerating] = useState(false);

  const questionCount =
    parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length;
  const rawTotal = rawTotalPoints(parts);

  function updateMcq(id: string, patch: Partial<McqQuestion>) {
    setParts((p) => ({
      ...p,
      mcq: p.mcq.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    }));
  }
  function updateTf(id: string, patch: Partial<TfQuestion>) {
    setParts((p) => ({
      ...p,
      tf: p.tf.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    }));
  }
  function updateShort(id: string, patch: Partial<ShortQuestion>) {
    setParts((p) => ({
      ...p,
      short: p.short.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    }));
  }
  function updateEssay(id: string, patch: Partial<EssayQuestion>) {
    setParts((p) => ({
      ...p,
      essay: p.essay.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    }));
  }
  function removeQuestion(kind: "mcq" | "tf" | "short" | "essay", id: string) {
    setParts((p) => ({ ...p, [kind]: p[kind].filter((q) => q.id !== id) }));
  }

  function addMcq() {
    setParts((p) => ({
      ...p,
      mcq: [
        ...p.mcq,
        {
          id: newId(),
          question: "",
          options: ["", "", "", ""] as [string, string, string, string],
          answer: 0,
          points: MCQ_POINTS,
        },
      ],
    }));
  }
  function addTf() {
    setParts((p) => ({
      ...p,
      tf: [
        ...p.tf,
        {
          id: newId(),
          question: "",
          statements: [
            { text: "", answer: true },
            { text: "", answer: false },
            { text: "", answer: true },
            { text: "", answer: false },
          ],
          pointsPerStatement: TF_POINTS,
        },
      ],
    }));
  }
  function addShort() {
    setParts((p) => ({
      ...p,
      short: [...p.short, { id: newId(), question: "", answer: "", points: SHORT_POINTS }],
    }));
  }
  function addEssay() {
    setParts((p) => ({
      ...p,
      essay: [...p.essay, { id: newId(), question: "", rubric: "", points: ESSAY_POINTS }],
    }));
  }

  function pickFile(f: File | undefined | null) {
    if (!f) return;
    if (f.size > MAX_FILE_MB * 1024 * 1024) {
      setAiError(`File quá lớn (tối đa ${MAX_FILE_MB}MB).`);
      return;
    }
    setFile(f);
    setAiError("");
  }

  async function handleExtract() {
    if (!file) {
      setAiError("Vui lòng chọn file đề thi trước.");
      return;
    }
    setExtracting(true);
    setAiError("");
    setNotice("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const controller = new AbortController();
      extractAbortRef.current = controller;
      const res = await fetch("/api/ai/extract", {
        method: "POST",
        body: fd,
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 503) setShowKeyBox(true);
        setAiError(
          data?.error || aiErrorMessage(res, "AI bóc tách đề thi thất bại.")
        );
        return;
      }
      const newParts = normalizeAiParts(data?.parts);
      setParts((prev) => ({
        ...newParts,
        tfScoring: newParts.tfScoring ?? prev.tfScoring,
      }));
      if (typeof data?.title === "string" && data.title.trim()) setTitle(data.title.trim());
      if (typeof data?.subject === "string" && data.subject.trim()) setSubject(data.subject.trim());
      if (typeof data?.grade === "string" && data.grade.trim()) setGrade(data.grade.trim());
      const n =
        newParts.mcq.length + newParts.tf.length + newParts.short.length + newParts.essay.length;
      if (n === 0) {
        setAiError(
          "AI chưa bóc tách được câu hỏi nào. Thầy thử lại sau ít phút, hoặc dùng file Word gốc."
        );
        return;
      }
      setNotice(
        `AI đã bóc tách được ${n} câu hỏi. Vui lòng kiểm tra lại từng câu trước khi lưu.`
      );
      setTab("manual");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setAiError("Đã hủy bóc tách. Thầy bấm lại khi sẵn sàng.");
      } else {
        setAiError("Không kết nối được máy chủ. Vui lòng thử lại.");
      }
    } finally {
      extractAbortRef.current = null;
      setExtracting(false);
    }
  }

  async function handleGenerate() {
    if (!genDesc.trim()) {
      setAiError("Vui lòng nhập mô tả / ma trận đề thi.");
      return;
    }
    setGenerating(true);
    setAiError("");
    setNotice("");
    try {
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: genDesc.trim(),
          subject: genSubject,
          grade: genGrade,
          difficulty: genDifficulty,
          durationMinutes: genDuration,
          mcqCount: genMcq,
          tfCount: genTf,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 503) setShowKeyBox(true);
        setAiError(
          data?.error || aiErrorMessage(res, "AI sinh đề thất bại.")
        );
        return;
      }
      const newParts = normalizeAiParts(data?.parts);
      setParts((prev) => ({
        ...newParts,
        tfScoring: newParts.tfScoring ?? prev.tfScoring,
      }));
      if (typeof data?.title === "string" && data.title.trim()) setTitle(data.title.trim());
      setSubject(genSubject);
      setGrade(genGrade);
      setDurationMinutes(genDuration);
      const n =
        newParts.mcq.length + newParts.tf.length + newParts.short.length + newParts.essay.length;
      if (n === 0) {
        setAiError(
          "AI chưa bóc tách được câu hỏi nào. Thầy thử lại sau ít phút, hoặc dùng file Word gốc."
        );
        return;
      }
      setNotice(
        `AI đã sinh ${n} câu hỏi theo mô tả. Vui lòng kiểm tra lại từng câu trước khi lưu.`
      );
      setTab("manual");
    } catch {
      setAiError("Không kết nối được máy chủ. Vui lòng thử lại.");
    } finally {
      setGenerating(false);
    }
  }

  async function saveKey() {
    if (!keyInput.trim()) return;
    setKeySaving(true);
    try {
      const res = await fetch("/api/teacher/gemini-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: keyInput.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAiError(data?.error || "Không lưu được API Key.");
        return;
      }
      setShowKeyBox(false);
      setKeyInput("");
      setAiError("");
      setNotice("Đã lưu Gemini API Key. Bạn có thể thử lại thao tác AI.");
    } catch {
      setAiError("Không kết nối được máy chủ.");
    } finally {
      setKeySaving(false);
    }
  }

  async function handleSave(publish: boolean) {
    if (!title.trim()) {
      setError("Vui lòng nhập tên đề thi.");
      return;
    }
    if (
      tfScoring.mode === "tuy-chinh" &&
      !normalizeTfScoring(parts.tfScoring)
    ) {
      setError(
        "Thang điểm tùy chỉnh chưa hợp lệ: nhập 4 số từ 0 đến 1, tăng dần theo số ý đúng (ví dụ 0,1 — 0,25 — 0,5 — 1)."
      );
      return;
    }
    if (questionCount === 0) {
      setError("Đề thi chưa có câu hỏi nào. Hãy thêm ít nhất 1 câu hỏi.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = {
        title: title.trim(),
        subject,
        grade,
        durationMinutes,
        totalPoints,
        status: publish ? "published" : initial?.status ?? "draft",
        parts,
      };
      const url = mode === "edit" && initial?.id ? `/api/exams/${initial.id}` : "/api/exams";
      const res = await fetch(url, {
        method: mode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không lưu được đề thi.");
        return;
      }
      router.push("/admin/exams");
      router.refresh();
    } catch {
      setError("Không kết nối được máy chủ. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  }

  if (preview) {
    return (
      <div>
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Xem trước như đề thi</h2>
            <button className="btn" onClick={() => setPreview(false)}>
              ← Quay lại soạn đề
            </button>
          </div>
          <p className="muted">
            Đây là cách học sinh sẽ thấy đề thi (chế độ xem trước, không nộp bài được).
          </p>
        </div>
        <div className="card">
          <h1 style={{ textAlign: "center" }}>{title || "(Chưa đặt tên đề)"}</h1>
          <p style={{ textAlign: "center" }} className="muted">
            Môn {subject} — Khối {grade} — Thời gian: {durationMinutes} phút —
            Thang điểm {totalPoints}
          </p>
          {parts.tf.length > 0 && (
            <p style={{ textAlign: "center" }} className="muted">
              Cách chấm Đúng/Sai: {tfScoringLabel(parts.tfScoring)}
            </p>
          )}
          {parts.mcq.length > 0 && (
            <section>
              <h2>{PART_TITLES[0]}</h2>
              {parts.mcq.map((q, i) => (
                <div key={q.id} className="q-block">
                  <p>
                    <strong>Câu {i + 1}.</strong> <MathText text={q.question || "(chưa có nội dung)"} />{" "}
                    <span className="muted">({q.points}đ)</span>
                  </p>
                  {q.options.map((o, oi) => (
                    <p key={oi} style={{ marginLeft: "1rem" }}>
                      {String.fromCharCode(65 + oi)}. <MathText text={o} />
                    </p>
                  ))}
                </div>
              ))}
            </section>
          )}
          {parts.tf.length > 0 && (
            <section>
              <h2>{PART_TITLES[1]}</h2>
              {parts.tf.map((q, i) => (
                <div key={q.id} className="q-block">
                  <p>
                    <strong>Câu {i + 1}.</strong> <MathText text={q.question || "(chưa có nội dung)"} />{" "}
                    <span className="muted">({tfScoringLabel(parts.tfScoring)})</span>
                  </p>
                  {q.statements.map((s, si) => (
                    <p key={si} style={{ marginLeft: "1rem" }}>
                      {String.fromCharCode(97 + si)}) <MathText text={s.text} />
                    </p>
                  ))}
                </div>
              ))}
            </section>
          )}
          {parts.short.length > 0 && (
            <section>
              <h2>{PART_TITLES[2]}</h2>
              {parts.short.map((q, i) => (
                <div key={q.id} className="q-block">
                  <p>
                    <strong>Câu {i + 1}.</strong> <MathText text={q.question || "(chưa có nội dung)"} />{" "}
                    <span className="muted">({q.points}đ)</span>
                  </p>
                  <input className="input" placeholder="Nhập đáp số..." disabled />
                </div>
              ))}
            </section>
          )}
          {parts.essay.length > 0 && (
            <section>
              <h2>{PART_TITLES[3]}</h2>
              {parts.essay.map((q, i) => (
                <div key={q.id} className="q-block">
                  <p>
                    <strong>Câu {i + 1}.</strong> <MathText text={q.question || "(chưa có nội dung)"} />{" "}
                    <span className="muted">({q.points}đ)</span>
                  </p>
                  <textarea className="textarea" placeholder="Viết bài làm..." disabled />
                </div>
              ))}
            </section>
          )}
          {questionCount === 0 && (
            <p className="muted">Đề thi chưa có câu hỏi nào.</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="tabs">
        <button className={`tab ${tab === "manual" ? "active" : ""}`} onClick={() => setTab("manual")}>
          Soạn đề thủ công
        </button>
        <button className={`tab ${tab === "upload" ? "active" : ""}`} onClick={() => setTab("upload")}>
          Tải file đề có sẵn
        </button>
        <button className={`tab ${tab === "generate" ? "active" : ""}`} onClick={() => setTab("generate")}>
          Sinh đề theo Mô tả / Ma trận
        </button>
      </div>

      {notice && <div className="alert alert-ok">{notice}</div>}
      {aiError && <div className="alert alert-error">{aiError}</div>}

      {showKeyBox && (
        <div className="card" style={{ borderColor: "#f59e0b" }}>
          <h3 style={{ marginTop: 0 }}>Chưa có Gemini API Key</h3>
          <p className="muted">
            Tính năng AI cần key riêng của bạn (miễn phí tại{" "}
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
              Google AI Studio
            </a>
            ). Key chỉ lưu theo tài khoản của bạn.
          </p>
          <div className="form-row">
            <input
              className="input"
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="Dán Gemini API Key vào đây"
            />
            <button className="btn btn-primary" onClick={saveKey} disabled={keySaving || !keyInput.trim()}>
              {keySaving ? "Đang lưu..." : "Lưu key"}
            </button>
          </div>
          <p className="muted" style={{ marginTop: "0.5rem" }}>
            Bạn cũng có thể nhập key ở <Link href="/">trang chủ</Link> (mục Cấu hình Gemini).
          </p>
        </div>
      )}

      {tab === "upload" && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Tải file đề có sẵn — AI bóc tách</h3>
          <p className="muted">
            Hỗ trợ PDF, Word (.docx) và ảnh (.jpg, .jpeg, .png, .webp, .bmp), tối đa {MAX_FILE_MB}MB.
            AI sẽ bóc tách câu hỏi rồi điền vào form để bạn kiểm tra trước khi lưu.
          </p>
          <div
            className="dropzone"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pickFile(e.dataTransfer.files?.[0]);
            }}
            style={dragOver ? { borderColor: "#2563eb", background: "#eff6ff" } : undefined}
          >
            {file ? (
              <>
                <strong>{file.name}</strong>
                <br />
                {(file.size / 1024 / 1024).toFixed(2)} MB — bấm để chọn file khác
              </>
            ) : (
              <>Kéo-thả file đề thi vào đây, hoặc bấm để chọn file</>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_FILES}
            style={{ display: "none" }}
            onChange={(e) => pickFile(e.target.files?.[0])}
          />
          <div style={{ marginTop: "0.75rem" }}>
            <button className="btn btn-primary" onClick={handleExtract} disabled={extracting || !file}>
              {extracting
                ? `AI đang bóc tách... ${extractSeconds} giây`
                : "AI bóc tách đề thi"}
            </button>
            {extracting && (
              <>
                <button
                  className="btn"
                  style={{ marginLeft: "0.5rem" }}
                  onClick={() => extractAbortRef.current?.abort()}
                >
                  Hủy
                </button>
                <p style={{ marginTop: "0.5rem", color: "#555" }}>
                  {extractSeconds < 20
                    ? "Đang đọc file và gửi cho AI sắp xếp câu hỏi..."
                    : extractSeconds < 60
                      ? "AI đang sắp xếp câu hỏi, đáp án và lời giải ngắn. Đề dài thường mất 30-60 giây."
                      : "Hơi lâu — có thể Gemini đang quá tải, app đang tự thử model dự phòng. Thầy chờ thêm hoặc bấm Hủy rồi thử lại."}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {tab === "generate" && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Sinh đề theo Mô tả / Ma trận</h3>
          <label className="label">Mô tả / Ma trận đề thi</label>
          <textarea
            className="textarea"
            value={genDesc}
            onChange={(e) => setGenDesc(e.target.value)}
            placeholder="Ví dụ: Đề kiểm tra 45 phút chương Hàm số, gồm câu hỏi về đạo hàm, cực trị, GTLN-GTNN; mức độ nhận biết 40%, thông hiểu 40%, vận dụng 20%..."
          />
          <div className="form-row">
            <div>
              <label className="label">Môn học</label>
              <select className="select" value={genSubject} onChange={(e) => setGenSubject(e.target.value)}>
                {SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Khối</label>
              <select className="select" value={genGrade} onChange={(e) => setGenGrade(e.target.value)}>
                {GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Độ khó</label>
              <select className="select" value={genDifficulty} onChange={(e) => setGenDifficulty(e.target.value)}>
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Thời gian (phút)</label>
              <select className="select" value={genDuration} onChange={(e) => setGenDuration(Number(e.target.value))}>
                {DURATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d} phút
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-row">
            <div>
              <label className="label">Số câu trắc nghiệm</label>
              <input
                className="input"
                type="number"
                min={0}
                max={50}
                value={genMcq}
                onChange={(e) => setGenMcq(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
            <div>
              <label className="label">Số câu Đúng/Sai</label>
              <input
                className="input"
                type="number"
                min={0}
                max={20}
                value={genTf}
                onChange={(e) => setGenTf(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>
          <div style={{ marginTop: "0.75rem" }}>
            <button className="btn btn-primary" onClick={handleGenerate} disabled={generating}>
              {generating ? "AI đang sinh đề..." : "Sinh đề bằng AI"}
            </button>
          </div>
        </div>
      )}

      {/* ---- Form chung ---- */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Thông tin đề thi</h3>
        <label className="label">Tên đề thi</label>
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ví dụ: Kiểm tra 45 phút — Chương 1: Hàm số"
        />
        <div className="form-row">
          <div>
            <label className="label">Môn học</label>
            <select className="select" value={subject} onChange={(e) => setSubject(e.target.value)}>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Khối</label>
            <select className="select" value={grade} onChange={(e) => setGrade(e.target.value)}>
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Thời gian làm bài (phút)</label>
            <input
              className="input"
              type="number"
              min={5}
              max={300}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value) || 45)}
            />
          </div>
          <div>
            <label className="label">Tổng điểm (thang 10)</label>
            <input
              className="input"
              type="number"
              min={1}
              max={10}
              step={0.5}
              value={totalPoints}
              onChange={(e) => setTotalPoints(Number(e.target.value) || 10)}
            />
          </div>
        </div>
        <div style={{ marginTop: "0.75rem" }}>
          <label className="label">Cách chấm Đúng/Sai (Phần II)</label>
          <select
            className="select"
            value={tfScoring.mode}
            onChange={(e) => setTfScoringMode(e.target.value as TfScoringMode)}
          >
            <option value="bo">
              Thang Bộ GD&ĐT (đúng 1/2/3/4 ý = 0,1/0,25/0,5/1 điểm)
            </option>
            <option value="deu">
              Đều 0,25đ mỗi ý (đúng 1/2/3/4 ý = 0,25/0,5/0,75/1 điểm)
            </option>
            <option value="tuy-chinh">Tùy chỉnh thang điểm…</option>
          </select>
          {tfScoring.mode === "tuy-chinh" && (
            <div className="form-row" style={{ marginTop: "0.5rem" }}>
              {[1, 2, 3, 4].map((n) => (
                <div key={n}>
                  <label className="label">Đúng {n} ý (điểm)</label>
                  <input
                    className="input"
                    inputMode="decimal"
                    value={customFractions[n - 1]}
                    onChange={(e) => setCustomFraction(n - 1, e.target.value)}
                    placeholder={String(TF_FRACTIONS_BO[n - 1]).replace(".", ",")}
                  />
                </div>
              ))}
            </div>
          )}
          <p className="muted" style={{ marginTop: "0.35rem" }}>
            Áp dụng cho câu Đúng/Sai 4 ý (câu 1 điểm) của riêng đề này khi
            chấm phòng thi, thi thử và xuất Word. Đang chọn:{" "}
            {tfScoringLabel(parts.tfScoring)}.
          </p>
        </div>
        <p className="muted" style={{ marginTop: "0.5rem" }}>
          Hiện có {questionCount} câu hỏi — tổng điểm thô {rawTotal} điểm (sẽ quy về thang {totalPoints} khi chấm).
        </p>
        <button className="btn" onClick={() => setPreview(true)}>
          Xem trước như đề thi
        </button>
      </div>

      {/* ---- Phần I: Trắc nghiệm ---- */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>{PART_TITLES[0]}</h3>
        {parts.mcq.map((q, i) => (
          <div key={q.id} className="q-block">
            <div className="q-head">
              <strong>Câu {i + 1}</strong>
              <span>
                <label style={{ fontSize: "0.85rem", marginRight: "0.4rem" }}>Điểm</label>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  value={q.points}
                  onChange={(e) => updateMcq(q.id, { points: Number(e.target.value) || 0 })}
                  style={{ width: "5rem" }}
                  className="input"
                />
                <button className="btn btn-sm btn-danger" style={{ marginLeft: "0.5rem" }} onClick={() => removeQuestion("mcq", q.id)}>
                  Xóa
                </button>
              </span>
            </div>
            <label className="label">Nội dung câu hỏi (gõ $...$ để viết công thức)</label>
            <textarea
              className="textarea"
              value={q.question}
              onChange={(e) => updateMcq(q.id, { question: e.target.value })}
              placeholder="Nhập nội dung câu hỏi..."
            />
            <FormulaBox
              onInsert={(latex) =>
                updateMcq(q.id, { question: `${q.question} $${latex}$` })
              }
            />
            {q.options.map((opt, oi) => (
              <div key={oi} className="opt-row">
                <input
                  type="radio"
                  name={`mcq-answer-${q.id}`}
                  checked={q.answer === oi}
                  onChange={() => updateMcq(q.id, { answer: oi })}
                  title="Chọn làm đáp án đúng"
                />
                <span style={{ width: "1.2rem", fontWeight: 600 }}>
                  {String.fromCharCode(65 + oi)}.
                </span>
                <input
                  className="input"
                  value={opt}
                  onChange={(e) => {
                    const options = [...q.options] as [string, string, string, string];
                    options[oi] = e.target.value;
                    updateMcq(q.id, { options });
                  }}
                  placeholder={`Đáp án ${String.fromCharCode(65 + oi)}`}
                />
              </div>
            ))}
            <p className="muted" style={{ fontSize: "0.85rem" }}>
              Tích vào ô tròn trước đáp án đúng.
            </p>
          </div>
        ))}
        <button className="btn" onClick={addMcq}>
          + Thêm câu hỏi trắc nghiệm
        </button>
      </div>

      {/* ---- Phần II: Đúng/Sai ---- */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>{PART_TITLES[1]}</h3>
        {parts.tf.map((q, i) => (
          <div key={q.id} className="q-block">
            <div className="q-head">
              <strong>Câu {i + 1}</strong>
              <span>
                <label style={{ fontSize: "0.85rem", marginRight: "0.4rem" }}>Điểm/ý</label>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  value={q.pointsPerStatement}
                  onChange={(e) => updateTf(q.id, { pointsPerStatement: Number(e.target.value) || 0 })}
                  style={{ width: "5rem" }}
                  className="input"
                />
                <button className="btn btn-sm btn-danger" style={{ marginLeft: "0.5rem" }} onClick={() => removeQuestion("tf", q.id)}>
                  Xóa
                </button>
              </span>
            </div>
            <label className="label">Nội dung câu hỏi</label>
            <textarea
              className="textarea"
              value={q.question}
              onChange={(e) => updateTf(q.id, { question: e.target.value })}
              placeholder="Nhập nội dung câu hỏi..."
            />
            <FormulaBox
              onInsert={(latex) =>
                updateTf(q.id, { question: `${q.question} $${latex}$` })
              }
            />
            {q.statements.map((s, si) => (
              <div key={si} className="opt-row">
                <span style={{ width: "1.2rem", fontWeight: 600 }}>
                  {String.fromCharCode(97 + si)})
                </span>
                <input
                  className="input"
                  value={s.text}
                  onChange={(e) => {
                    const statements = q.statements.map((st, j) =>
                      j === si ? { ...st, text: e.target.value } : st
                    );
                    updateTf(q.id, { statements });
                  }}
                  placeholder={`Ý ${String.fromCharCode(97 + si)}`}
                />
                <select
                  className="select"
                  style={{ width: "8rem" }}
                  value={s.answer ? "true" : "false"}
                  onChange={(e) => {
                    const statements = q.statements.map((st, j) =>
                      j === si ? { ...st, answer: e.target.value === "true" } : st
                    );
                    updateTf(q.id, { statements });
                  }}
                >
                  <option value="true">Đúng</option>
                  <option value="false">Sai</option>
                </select>
              </div>
            ))}
          </div>
        ))}
        <button className="btn" onClick={addTf}>
          + Thêm câu hỏi Đúng/Sai
        </button>
      </div>

      {/* ---- Phần III: Trả lời ngắn ---- */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>{PART_TITLES[2]}</h3>
        {parts.short.map((q, i) => (
          <div key={q.id} className="q-block">
            <div className="q-head">
              <strong>Câu {i + 1}</strong>
              <span>
                <label style={{ fontSize: "0.85rem", marginRight: "0.4rem" }}>Điểm</label>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  value={q.points}
                  onChange={(e) => updateShort(q.id, { points: Number(e.target.value) || 0 })}
                  style={{ width: "5rem" }}
                  className="input"
                />
                <button className="btn btn-sm btn-danger" style={{ marginLeft: "0.5rem" }} onClick={() => removeQuestion("short", q.id)}>
                  Xóa
                </button>
              </span>
            </div>
            <label className="label">Nội dung câu hỏi</label>
            <textarea
              className="textarea"
              value={q.question}
              onChange={(e) => updateShort(q.id, { question: e.target.value })}
              placeholder="Nhập nội dung câu hỏi..."
            />
            <FormulaBox
              onInsert={(latex) =>
                updateShort(q.id, { question: `${q.question} $${latex}$` })
              }
            />
            <label className="label">Đáp số đúng</label>
            <input
              className="input"
              value={q.answer}
              onChange={(e) => updateShort(q.id, { answer: e.target.value })}
              placeholder="Ví dụ: 12 hoặc 3,5"
            />
          </div>
        ))}
        <button className="btn" onClick={addShort}>
          + Thêm câu hỏi trả lời ngắn
        </button>
      </div>

      {/* ---- Phần IV: Tự luận ---- */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>{PART_TITLES[3]}</h3>
        {parts.essay.map((q, i) => (
          <div key={q.id} className="q-block">
            <div className="q-head">
              <strong>Câu {i + 1}</strong>
              <span>
                <label style={{ fontSize: "0.85rem", marginRight: "0.4rem" }}>Điểm</label>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  value={q.points}
                  onChange={(e) => updateEssay(q.id, { points: Number(e.target.value) || 0 })}
                  style={{ width: "5rem" }}
                  className="input"
                />
                <button className="btn btn-sm btn-danger" style={{ marginLeft: "0.5rem" }} onClick={() => removeQuestion("essay", q.id)}>
                  Xóa
                </button>
              </span>
            </div>
            <label className="label">Nội dung câu hỏi</label>
            <textarea
              className="textarea"
              value={q.question}
              onChange={(e) => updateEssay(q.id, { question: e.target.value })}
              placeholder="Nhập nội dung câu hỏi tự luận..."
            />
            <FormulaBox
              onInsert={(latex) =>
                updateEssay(q.id, { question: `${q.question} $${latex}$` })
              }
            />
            <label className="label">Hướng dẫn chấm / Rubric (cho AI và giáo viên)</label>
            <textarea
              className="textarea"
              value={q.rubric ?? ""}
              onChange={(e) => updateEssay(q.id, { rubric: e.target.value })}
              placeholder="Ví dụ: Nêu đúng định nghĩa được 0,5đ; tính đúng đạo hàm được 0,5đ..."
            />
          </div>
        ))}
        <button className="btn" onClick={addEssay}>
          + Thêm câu hỏi tự luận
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <button className="btn btn-primary" onClick={() => handleSave(false)} disabled={saving}>
          {saving ? "Đang lưu..." : mode === "edit" ? "Lưu thay đổi" : "Lưu đề thi"}
        </button>
        {mode === "create" && (
          <button className="btn btn-success" onClick={() => handleSave(true)} disabled={saving}>
            Lưu &amp; Xuất bản
          </button>
        )}
        <button
          className="btn"
          onClick={() => router.push("/admin/exams")}
          disabled={saving}
        >
          Hủy
        </button>
      </div>
    </div>
  );
}
