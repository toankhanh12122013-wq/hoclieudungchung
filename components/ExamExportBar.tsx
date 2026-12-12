"use client";

// Thanh nút Xuất Word / In-PDF / Trộn mã đề dùng chung:
// - Trong Ngân hàng câu hỏi: truyền `preview` (câu đã bốc xem trước)
//   để xuất/in/trộn ngay, chưa cần lưu thành đề; hoặc `examId` sau khi
//   đã tạo đề.
// - Trong Kho đề thi: truyền `examId` ở chi tiết đề / từng dòng đề.
import { useEffect, useState } from "react";
import { VARIANT_COUNTS } from "@/lib/exam-variants";
import { fileNameFromContentDisposition } from "@/lib/download-filename";

export interface ExamExportBarProps {
  examId?: number;
  preview?: { pickedIds: number[]; title: string; durationMinutes: number };
  /** Gọn một dòng cho danh sách đề; mặc định thanh nổi bật có tiêu đề. */
  compact?: boolean;
}

export default function ExamExportBar({
  examId,
  preview,
  compact = false,
}: ExamExportBarProps) {
  const [codes, setCodes] = useState(4);
  // Định dạng công thức khi xuất Word: Equation (mặc định, máy nào cũng
  // mở được) hoặc MathType (nhấp đúp sửa bằng MathType như đề gốc).
  const [format, setFormat] = useState<"equation" | "mathtype">("equation");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("word-formula-format");
      if (saved === "mathtype" || saved === "equation") setFormat(saved);
    } catch {}
  }, []);
  function changeFormat(v: "equation" | "mathtype") {
    setFormat(v);
    try { localStorage.setItem("word-formula-format", v); } catch {}
  }
  const [seed, setSeed] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const ready = examId != null || (preview && preview.pickedIds.length > 0);

  function wordUrl(answers: boolean, solutions: boolean, withCodes: boolean) {
    const sp = new URLSearchParams({
      answers: answers ? "1" : "0",
      solutions: solutions ? "1" : "0",
    });
    if (withCodes) sp.set("codes", String(codes));
    if (seed) sp.set("seed", seed);
    sp.set("format", format);
    return `/api/exams/${examId}/export-word?${sp.toString()}`;
  }
  function printUrl(answers: boolean, solutions: boolean, withCodes: boolean) {
    const sp = new URLSearchParams({
      answers: answers ? "1" : "0",
      solutions: solutions ? "1" : "0",
    });
    if (withCodes) sp.set("codes", String(codes));
    if (seed) sp.set("seed", seed);
    if (examId != null) return `/admin/exams/${examId}/print?${sp.toString()}`;
    sp.set("ids", preview!.pickedIds.join(","));
    sp.set("title", preview!.title);
    sp.set("duration", String(preview!.durationMinutes));
    return `/admin/questions/print?${sp.toString()}`;
  }

  async function downloadPreviewWord(
    answers: boolean,
    solutions: boolean,
    withCodes: boolean
  ) {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/questions/matrix/export-word", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickedIds: preview.pickedIds,
          title: preview.title,
          durationMinutes: preview.durationMinutes,
          answers,
          solutions,
          codes: withCodes ? codes : 1,
          seed: seed || undefined,
          format,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error || "Không xuất được file Word.");
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const name = fileNameFromContentDisposition(cd, "de-thi.docx");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  const wordBtn = (
    label: string,
    answers: boolean,
    solutions: boolean,
    withCodes: boolean,
    primary = false
  ) =>
    examId != null ? (
      <a
        className={`btn btn-sm${primary ? " btn-primary" : ""}`}
        href={wordUrl(answers, solutions, withCodes)}
      >
        {label}
      </a>
    ) : (
      <button
        className={`btn btn-sm${primary ? " btn-primary" : ""}`}
        disabled={busy || !ready}
        onClick={() => downloadPreviewWord(answers, solutions, withCodes)}
      >
        {label}
      </button>
    );

  const body = (
    <>
      <div
        style={{
          display: "flex",
          gap: "0.5rem",
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <label style={{ fontWeight: 600 }}>
          Công thức Word:{" "}
          <select
            className="select"
            style={{ width: "auto", display: "inline-block" }}
            value={format}
            onChange={(e) => changeFormat(e.target.value as "equation" | "mathtype")}
            aria-label="Định dạng công thức khi xuất Word"
            title="Equation: công thức Word chuẩn, máy nào cũng mở/sửa được. MathType: đối tượng MathType như đề gốc, nhấp đúp sửa bằng MathType; công thức phức tạp ngoài khả năng tự chuyển Equation."
          >
            <option value="equation">Equation</option>
            <option value="mathtype">MathType</option>
          </select>
        </label>
        {wordBtn("⬇ Xuất Word (đề)", false, false, false, true)}
        {wordBtn("⬇ Word + đáp án/lời giải", true, true, false)}
        <a
          className="btn btn-sm"
          href={ready ? printUrl(false, false, false) : undefined}
          target="_blank"
          rel="noreferrer"
          aria-disabled={!ready}
          style={!ready ? { opacity: 0.55, pointerEvents: "none" } : undefined}
        >
          🖨 In / PDF (đề)
        </a>
        <a
          className="btn btn-sm"
          href={ready ? printUrl(true, true, false) : undefined}
          target="_blank"
          rel="noreferrer"
          style={!ready ? { opacity: 0.55, pointerEvents: "none" } : undefined}
        >
          🖨 PDF đáp án/lời giải
        </a>
      </div>
      <div
        style={{
          display: "flex",
          gap: "0.5rem",
          flexWrap: "wrap",
          alignItems: "center",
          marginTop: "0.55rem",
        }}
      >
        <label style={{ fontWeight: 600 }}>
          Trộn đề:{" "}
          <select
            className="select"
            style={{ width: "auto", display: "inline-block" }}
            value={codes}
            onChange={(e) => setCodes(Number(e.target.value))}
            aria-label="Số mã đề trộn"
          >
            {VARIANT_COUNTS.map((c) => (
              <option key={c} value={c}>
                {c} mã đề
              </option>
            ))}
          </select>
        </label>
        {wordBtn(`⬇ Trộn ${codes} mã — Word`, true, false, true)}
        <a
          className="btn btn-sm"
          href={ready ? printUrl(true, false, true) : undefined}
          target="_blank"
          rel="noreferrer"
          style={!ready ? { opacity: 0.55, pointerEvents: "none" } : undefined}
        >
          🖨 Trộn {codes} mã — In/PDF
        </a>
        <button
          className="btn btn-sm"
          disabled={!ready}
          onClick={() =>
            setSeed(`tron-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6)}`)
          }
          title="Đổi bộ mã trộn khác (mặc định bộ mã cố định theo đề để Word và PDF khớp nhau)"
        >
          🔀 Trộn lại bộ mã khác
        </button>
        <span className="muted" style={{ fontSize: "0.86rem" }}>
          Mã 101, 102... đảo câu và phương án, bảng đáp án từng mã ở cuối file.
        </span>
      </div>
      {error && (
        <div className="alert alert-error" style={{ marginTop: "0.6rem" }}>
          {error}
        </div>
      )}
    </>
  );

  if (compact) return <div>{body}</div>;
  return (
    <div
      style={{
        border: "2px solid #c7d2fe",
        background: "#eef2ff",
        borderRadius: "14px",
        padding: "0.9rem 1rem",
        marginTop: "0.9rem",
      }}
    >
      <div style={{ fontWeight: 800, marginBottom: "0.55rem", color: "#312e81" }}>
        📄 Xuất đề &amp; trộn mã đề
        {preview && !examId
          ? " — xuất ngay từ bản xem trước, chưa cần lưu đề"
          : ""}
      </div>
      {body}
      {!ready && (
        <p className="muted" style={{ marginTop: "0.5rem" }}>
          Thầy bấm “Bốc thử xem trước” để có câu, các nút xuất/trộn sẽ dùng
          được ngay tại đây.
        </p>
      )}
    </div>
  );
}
