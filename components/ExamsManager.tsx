"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
// KaTeX/TikZ chỉ tải khi thầy bấm Xem một đề, danh sách đề mở nhẹ hơn.
const MathText = dynamic(
  () => import("./Katex").then((m) => m.MathText),
  { ssr: false, loading: () => <span>...</span> }
);
import { GRADES, PART_TITLES, SUBJECTS, tfScoringLabel, type ExamParts } from "@/lib/exam-types";
import ExamExportBar from "./ExamExportBar";

interface ExamItem {
  id: number;
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  totalPoints: number;
  status: string;
  shared?: boolean;
  isMine?: boolean;
  ownerName?: string;
  questionCount: number;
  partCounts?: { mcq: number; tf: number; short: number; essay: number };
  parts?: ExamParts;
  createdAt: string;
  updatedAt: string;
}

export default function ExamsManager() {
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [q, setQ] = useState("");
  const [subject, setSubject] = useState("");
  const [grade, setGrade] = useState("");
  const [status, setStatus] = useState("");
  const [viewing, setViewing] = useState<(ExamItem & { parts: ExamParts }) | null>(null);
  const [viewLoadingId, setViewLoadingId] = useState<number | null>(null);

  async function viewExam(e: ExamItem) {
    if (e.parts) { setViewing(e as ExamItem & { parts: ExamParts }); return; }
    setViewLoadingId(e.id); setError("");
    try {
      const res = await fetch(`/api/exams/${e.id}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.exam) { setError(data?.error || "Không tải được nội dung đề."); return; }
      setViewing(data.exam);
    } catch { setError("Không kết nối được máy chủ."); }
    finally { setViewLoadingId(null); }
  }
  const [tab, setTab] = useState<"mine" | "shared">("mine");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState("");
  const importInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const sp = new URLSearchParams();
      if (tab === "shared") sp.set("scope", "shared");
      if (q.trim()) sp.set("q", q.trim());
      if (subject) sp.set("subject", subject);
      if (grade) sp.set("grade", grade);
      if (status) sp.set("status", status);
      const res = await fetch(`/api/exams?${sp.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tải được kho đề thi.");
        return;
      }
      setExams(data.exams ?? []);
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setLoading(false);
    }
  }, [q, subject, grade, status, tab]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get("exam"));
    if (id) viewExam({ id } as ExamItem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function callApi(
    id: number,
    fn: () => Promise<Response>,
    okMsg: string
  ) {
    setBusyId(id);
    setError("");
    try {
      const res = await fn();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Thao tác thất bại.");
        return;
      }
      setNotice(okMsg);
      await load();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusyId(null);
    }
  }

  async function importJsonFiles(files: FileList | null) {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    setImporting(true);
    setImportProgress("Đang đọc file...");
    setError("");
    setNotice("");
    const okTitles: string[] = [];
    const skippedTitles: string[] = [];
    const failures: string[] = [];
    // Chuẩn hóa tên đề để so trùng: bỏ khoảng trắng thừa, không phân biệt hoa/thường.
    const normTitle = (t: string) =>
      t.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
    // Tên đề đã có trong kho của mình (danh sách đang tải, nếu đang ở tab
    // "Đề của tôi") + tên các đề nhập thành công trong lượt này. Máy chủ
    // cũng kiểm tra trùng theo tài khoản nên danh sách đang lọc dở cũng
    // không gây nhân đôi (máy chủ trả 409 -> tính là bỏ qua).
    const knownTitles = new Set<string>(
      tab === "mine" ? exams.map((e) => normTitle(e.title)) : []
    );
    try {
      // Đọc và phân tích tất cả file trước để biết tổng số đề (hiển thị
      // tiến trình x/y). Mỗi file có thể chứa 1 đề (object) hoặc nhiều đề
      // (mảng JSON) — file tổng hợp nhiều đề nhập được trong một lần chọn.
      const queue: { exam: unknown; fileName: string }[] = [];
      for (const file of list) {
        let data: unknown;
        try {
          data = JSON.parse(await file.text());
        } catch {
          failures.push(`${file.name}: không phải JSON hợp lệ`);
          continue;
        }
        if (Array.isArray(data)) {
          if (data.length === 0) {
            failures.push(`${file.name}: mảng JSON rỗng, không có đề nào`);
            continue;
          }
          for (const exam of data) queue.push({ exam, fileName: file.name });
        } else if (data && typeof data === "object") {
          queue.push({ exam: data, fileName: file.name });
        } else {
          failures.push(`${file.name}: JSON phải là 1 đề hoặc mảng các đề`);
        }
      }
      const total = queue.length;
      for (let i = 0; i < total; i++) {
        const { exam, fileName } = queue[i];
        setImportProgress(`Đang nhập ${i + 1}/${total}...`);
        const rawTitle =
          exam && typeof exam === "object"
            ? (exam as { title?: unknown }).title
            : undefined;
        const title =
          typeof rawTitle === "string" && rawTitle.trim()
            ? rawTitle.trim()
            : "Đề nhập từ file JSON";
        if (knownTitles.has(normTitle(title))) {
          skippedTitles.push(title);
          continue;
        }
        try {
          const res = await fetch("/api/exams/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(exam),
          });
          const out = await res.json().catch(() => ({}));
          if (res.status === 409 || out?.code === "DUPLICATE_TITLE") {
            knownTitles.add(normTitle(title));
            skippedTitles.push(title);
            continue;
          }
          if (!res.ok) {
            failures.push(`"${title}" (${fileName}): ${out?.error || "không nhập được"}`);
            continue;
          }
          knownTitles.add(normTitle(out?.exam?.title ?? title));
          const c = out?.exam?.partCounts;
          okTitles.push(
            `"${out?.exam?.title ?? title}"` +
              (c ? ` (TN ${c.mcq} · Đ/S ${c.tf} · Ngắn ${c.short} · Tự luận ${c.essay})` : "")
          );
        } catch {
          failures.push(`"${title}" (${fileName}): không kết nối được máy chủ`);
        }
      }
      const firstFew = (arr: string[], n: number) =>
        arr.slice(0, n).join("; ") +
        (arr.length > n ? `; và ${arr.length - n} mục nữa` : "");
      const summary: string[] = [];
      if (okTitles.length > 0) {
        summary.push(
          `Đã nhập ${okTitles.length} đề vào kho (bản nháp)` +
            (okTitles.length <= 5 ? `: ${okTitles.join("; ")}` : "") +
            `. Thầy bấm Xem/Sửa kiểm tra đáp án trước khi xuất bản.`
        );
      }
      if (skippedTitles.length > 0) {
        summary.push(
          `Bỏ qua ${skippedTitles.length} đề trùng tên đã có trong kho: ${firstFew(
            skippedTitles.map((t) => `"${t}"`),
            5
          )}.`
        );
      }
      if (summary.length > 0) setNotice(summary.join(" "));
      if (failures.length > 0) {
        setError(
          `Chưa nhập được ${failures.length} mục: ${firstFew(failures, 5)}.`
        );
      }
      if (okTitles.length > 0) {
        setTab("mine");
        await load();
      }
    } finally {
      setImporting(false);
      setImportProgress("");
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  async function duplicateExam(e: ExamItem) {
    await callApi(
      e.id,
      () => fetch(`/api/exams/${e.id}/duplicate`, { method: "POST" }),
      `Đã nhân bản đề "${e.title}".`
    );
  }

  async function similarExam(e: ExamItem) {
    if (!confirm(`Sinh đề tương tự từ đề "${e.title}" bằng AI? Đề mới sẽ ở dạng bản nháp.`)) return;
    await callApi(
      e.id,
      () => fetch(`/api/ai/similar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ examId: e.id }) }),
      `Đã sinh đề tương tự từ "${e.title}".`
    );
  }

  async function toggleShared(e: ExamItem) {
    const next = !e.shared;
    await callApi(
      e.id,
      () =>
        fetch(`/api/exams/${e.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ shared: next }),
        }),
      next
        ? `Đã chia sẻ đề "${e.title}" cho giáo viên. Đồng nghiệp xem và sao chép được.`
        : `Đã ngừng chia sẻ đề "${e.title}".`
    );
  }

  async function copySharedExam(e: ExamItem) {
    await callApi(
      e.id,
      () => fetch(`/api/exams/${e.id}/duplicate`, { method: "POST" }),
      `Đã sao chép đề "${e.title}" về kho của thầy (bản sao, sửa tự do).`
    );
  }

  async function togglePublish(e: ExamItem) {
    const next = e.status === "published" ? "draft" : "published";
    await callApi(
      e.id,
      () =>
        fetch(`/api/exams/${e.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: next }),
        }),
      next === "published"
        ? `Đã xuất bản đề "${e.title}".`
        : `Đã chuyển đề "${e.title}" về bản nháp.`
    );
  }

  async function extractToBank(e: ExamItem) {
    setBusyId(e.id);
    setError("");
    try {
      const res = await fetch("/api/questions/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examId: e.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tách được câu vào ngân hàng.");
        return;
      }
      setNotice(
        `${data.message || "Đã tách câu vào ngân hàng."} Mở mục Ngân hàng câu hỏi để xem và tạo đề theo ma trận.`
      );
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusyId(null);
    }
  }

  async function extractAllToBank() {
    if (
      !confirm(
        "Tách toàn bộ câu hỏi từ mọi đề của thầy vào ngân hàng câu hỏi? Câu trùng tự bỏ qua."
      )
    )
      return;
    setImporting(true);
    setImportProgress("Đang tách câu vào ngân hàng...");
    setError("");
    try {
      const res = await fetch("/api/questions/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tách được câu vào ngân hàng.");
        return;
      }
      setNotice(
        `${data.message || "Đã tách câu vào ngân hàng."} Mở mục Ngân hàng câu hỏi để xem và tạo đề theo ma trận.`
      );
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setImporting(false);
      setImportProgress("");
    }
  }

  async function deleteExam(e: ExamItem) {
    if (!confirm(`Xóa đề thi "${e.title}"? Thao tác này không thể hoàn tác.`)) return;
    await callApi(
      e.id,
      () => fetch(`/api/exams/${e.id}`, { method: "DELETE" }),
      `Đã xóa đề "${e.title}".`
    );
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
        <h1>Kho đề thi</h1>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            multiple
            style={{ display: "none" }}
            onChange={(e) => importJsonFiles(e.target.files)}
          />
          <button
            className="btn"
            disabled={importing}
            onClick={() => importInputRef.current?.click()}
          >
            {importing ? importProgress || "Đang nhập đề..." : "Nhập đề từ file JSON"}
          </button>
          <button className="btn" disabled={importing} onClick={extractAllToBank}>
            Tách tất cả đề của tôi vào ngân hàng
          </button>
          <Link href="/admin/questions" className="btn">
            Ngân hàng câu hỏi
          </Link>
          <Link href="/admin/exams/create" className="btn btn-primary">
            + Tạo đề thi mới
          </Link>
        </div>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-ok">{notice}</div>}
      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
        <button
          className={`btn ${tab === "mine" ? "btn-primary" : ""}`}
          onClick={() => setTab("mine")}
        >
          Đề của tôi
        </button>
        <button
          className={`btn ${tab === "shared" ? "btn-primary" : ""}`}
          onClick={() => setTab("shared")}
        >
          Đề dùng chung
        </button>
      </div>
      {tab === "shared" && (
        <p className="muted">
          Đề đồng nghiệp đã chia sẻ. Thầy xem, xuất Word hoặc sao chép về kho
          của mình để sửa và dùng; đề gốc của đồng nghiệp không sửa/xóa được.
        </p>
      )}

      <div className="card">
        <div className="form-row">
          <div style={{ position: "relative", flex: 2 }}>
            <input
              className="input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="🔍 Gõ tên đề để tìm nhanh (không dấu cũng được, VD: lang giang)..."
            />
            {q && (
              <button className="btn btn-sm" onClick={() => setQ("")}
                style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)" }}>
                ✕ Xóa tìm
              </button>
            )}
          </div>
          <select className="select" value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">Tất cả môn</option>
            {SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select className="select" value={grade} onChange={(e) => setGrade(e.target.value)}>
            <option value="">Tất cả khối</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                Khối {g}
              </option>
            ))}
          </select>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Tất cả trạng thái</option>
            <option value="draft">Bản nháp</option>
            <option value="published">Đã xuất bản</option>
          </select>
        </div>
      </div>

      {q.trim() && !loading && (
        <p className="muted">Tìm thấy <strong>{exams.length}</strong> đề khớp “{q.trim()}”.</p>
      )}
      {loading ? (
        <p className="muted">Đang tải...</p>
      ) : exams.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2rem" }}>
          <p style={{ fontSize: "1.1rem" }}>
            {tab === "shared" ? "Chưa có đề dùng chung nào" : "Chưa có đề thi nào"}
          </p>
          <p className="muted">
            {tab === "shared"
              ? "Khi đồng nghiệp bấm “Chia sẻ cho giáo viên” ở đề của họ, đề sẽ hiện ở đây."
              : "Hãy tạo đề thi đầu tiên bằng AI hoặc soạn thủ công."}
          </p>
          <Link href="/admin/exams/create" className="btn btn-primary">
            Tạo đề thi mới
          </Link>
        </div>
      ) : (
        <div className="card" style={{ padding: "0.25rem 1.25rem" }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Đề thi</th>
                <th>Môn</th>
                <th>Khối</th>
                <th>Thời gian</th>
                <th>Số câu</th>
                {tab === "shared" ? <th>Giáo viên chia sẻ</th> : <th>Trạng thái</th>}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {exams.map((e) => (
                <tr key={e.id}>
                  <td>
                    <strong>{e.title}</strong>
                    <br />
                    <span className="muted" style={{ fontSize: "0.85rem" }}>
                      Thang {e.totalPoints} điểm
                      {e.partCounts
                        ? ` · TN ${e.partCounts.mcq} · Đ/S ${e.partCounts.tf} · Ngắn ${e.partCounts.short} · Tự luận ${e.partCounts.essay}`
                        : ""}
                    </span>
                    {tab === "mine" && e.shared && (
                      <>
                        {" "}
                        <span className="badge badge-green">Đã chia sẻ</span>
                      </>
                    )}
                  </td>
                  <td>{e.subject}</td>
                  <td>{e.grade}</td>
                  <td>{e.durationMinutes} phút</td>
                  <td>{e.questionCount}</td>
                  <td>
                    {tab === "shared" ? (
                      (e.ownerName ?? "Giáo viên")
                    ) : e.status === "published" ? (
                      <span className="badge badge-green">Đã xuất bản</span>
                    ) : (
                      <span className="badge badge-gray">Bản nháp</span>
                    )}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn btn-sm" disabled={viewLoadingId === e.id} onClick={() => viewExam(e)}>
                      {viewLoadingId === e.id ? "Đang tải..." : "Xem"}
                    </button>{" "}
                    <button
                      className="btn btn-sm"
                      disabled={busyId === e.id}
                      onClick={() => extractToBank(e)}
                    >
                      Tách câu vào ngân hàng
                    </button>{" "}
                    {tab === "shared" ? (
                      <>
                        <button
                          className="btn btn-sm btn-primary"
                          disabled={busyId === e.id}
                          onClick={() => copySharedExam(e)}
                        >
                          Sao chép về kho của tôi
                        </button>{" "}
                        <a className="btn btn-sm" href={`/api/exams/${e.id}/export-word?answers=0`}>
                          Word (đề)
                        </a>{" "}
                        <a className="btn btn-sm" href={`/admin/exams/${e.id}/print?answers=0`} target="_blank" rel="noreferrer">
                          In/PDF
                        </a>
                      </>
                    ) : (
                      <>
                    <Link href={`/admin/exams/${e.id}/edit`} className="btn btn-sm">
                      Sửa
                    </Link>{" "}
                    <button
                      className="btn btn-sm"
                      disabled={busyId === e.id}
                      onClick={() => duplicateExam(e)}
                    >
                      Nhân bản
                    </button>{" "}
                    <button
                      className="btn btn-sm"
                      disabled={busyId === e.id}
                      onClick={() => similarExam(e)}
                    >
                      Đề tương tự AI
                    </button>{" "}
                    <a className="btn btn-sm" href={`/api/exams/${e.id}/export-word?answers=0`}>
                      Word (đề)
                    </a>{" "}
                    <a className="btn btn-sm" href={`/admin/exams/${e.id}/print?answers=0`} target="_blank" rel="noreferrer">
                      In/PDF
                    </a>{" "}
                    <button
                      className="btn btn-sm"
                      disabled={busyId === e.id}
                      onClick={() => togglePublish(e)}
                    >
                      {e.status === "published" ? "Hủy xuất bản" : "Xuất bản"}
                    </button>{" "}
                    <button
                      className="btn btn-sm"
                      disabled={busyId === e.id}
                      onClick={() => toggleShared(e)}
                    >
                      {e.shared ? "Ngừng chia sẻ" : "Chia sẻ cho giáo viên"}
                    </button>{" "}
                    <button
                      className="btn btn-sm btn-danger"
                      disabled={busyId === e.id}
                      onClick={() => deleteExam(e)}
                    >
                      Xóa
                    </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {viewing && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            padding: "2rem 1rem",
            overflowY: "auto",
            zIndex: 100,
          }}
          onClick={() => setViewing(null)}
        >
          <div
            className="card"
            style={{ maxWidth: "800px", width: "100%", margin: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
              <h2 style={{ margin: 0 }}>{viewing.title}</h2>
              <button className="btn btn-sm" onClick={() => setViewing(null)}>
                Đóng
              </button>
            </div>
            <p className="muted">
              Môn {viewing.subject} — Khối {viewing.grade} — {viewing.durationMinutes} phút —
              Thang {viewing.totalPoints} điểm — {viewing.questionCount} câu
              {viewing.isMine === false && viewing.ownerName
                ? ` — Đề của ${viewing.ownerName} (chỉ xem)`
                : ""}
            </p>
            <ExamExportBar examId={viewing.id} />
            {viewing.parts.mcq.length > 0 && (
              <section>
                <h3>{PART_TITLES[0]}</h3>
                {viewing.parts.mcq.map((qq, i) => (
                  <div key={qq.id} className="q-block">
                    <p>
                      <strong>Câu {i + 1}.</strong> <MathText text={qq.question} />{" "}
                      <span className="muted">({qq.points}đ)</span>
                    </p>
                    {qq.options.map((o, oi) => (
                      <p key={oi} style={{ marginLeft: "1rem" }}>
                        {String.fromCharCode(65 + oi)}. <MathText text={o} />
                        {oi === qq.answer && (
                          <span className="badge badge-green" style={{ marginLeft: "0.5rem" }}>
                            Đáp án đúng
                          </span>
                        )}
                      </p>
                    ))}
                  </div>
                ))}
              </section>
            )}
            {viewing.parts.tf.length > 0 && (
              <section>
                <h3>{PART_TITLES[1]}</h3>
                <p className="muted">Cách chấm: {tfScoringLabel(viewing.parts.tfScoring)}</p>
                {viewing.parts.tf.map((qq, i) => (
                  <div key={qq.id} className="q-block">
                    <p>
                      <strong>Câu {i + 1}.</strong> <MathText text={qq.question} />{" "}
                      <span className="muted">({qq.pointsPerStatement}đ/ý)</span>
                    </p>
                    {qq.statements.map((s, si) => (
                      <p key={si} style={{ marginLeft: "1rem" }}>
                        {String.fromCharCode(97 + si)}) <MathText text={s.text} /> —{" "}
                        <strong>{s.answer ? "Đúng" : "Sai"}</strong>
                      </p>
                    ))}
                  </div>
                ))}
              </section>
            )}
            {viewing.parts.short.length > 0 && (
              <section>
                <h3>{PART_TITLES[2]}</h3>
                {viewing.parts.short.map((qq, i) => (
                  <div key={qq.id} className="q-block">
                    <p>
                      <strong>Câu {i + 1}.</strong> <MathText text={qq.question} />{" "}
                      <span className="muted">({qq.points}đ)</span>
                    </p>
                    <p className="muted" style={{ marginLeft: "1rem" }}>
                      Đáp số: {qq.answer}
                    </p>
                  </div>
                ))}
              </section>
            )}
            {viewing.parts.essay.length > 0 && (
              <section>
                <h3>{PART_TITLES[3]}</h3>
                {viewing.parts.essay.map((qq, i) => (
                  <div key={qq.id} className="q-block">
                    <p>
                      <strong>Câu {i + 1}.</strong> <MathText text={qq.question} />{" "}
                      <span className="muted">({qq.points}đ)</span>
                    </p>
                    {qq.rubric && (
                      <p className="muted" style={{ marginLeft: "1rem" }}>
                        Rubric: {qq.rubric}
                      </p>
                    )}
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
