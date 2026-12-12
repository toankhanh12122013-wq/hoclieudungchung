"use client";

// Quản lý kho học liệu của giáo viên: tải file thẳng lên Vercel Blob từ
// trình duyệt (không qua server nên file lớn không bị chặn 4,5 MB).
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GRADES } from "@/lib/exam-types";
import {
  materialContentType,
  sanitizeMaterialPathname,
} from "@/lib/material-upload";

interface Material {
  id: number;
  title: string;
  description: string;
  grade: string;
  topic: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  blobUrl: string;
  visibility: string;
  ownerName?: string;
  isMine?: boolean;
  createdAt: string;
}

const VISIBILITY_LABELS: Record<string, string> = {
  private: "Riêng tư",
  shared: "Chia sẻ giáo viên",
  public: "Công khai",
};

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export default function MaterialsManager() {
  const [items, setItems] = useState<Material[]>([]);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [topicFilter, setTopicFilter] = useState("");

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [grade, setGrade] = useState("12");
  const [topic, setTopic] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [tab, setTab] = useState<"mine" | "shared">("mine");

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        tab === "shared" ? "/api/materials?scope=shared" : "/api/materials"
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Không tải được kho học liệu.");
      setItems(json.materials ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được kho học liệu.");
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const topics = useMemo(
    () => [...new Set(items.map((i) => i.topic).filter(Boolean))].sort(),
    [items]
  );
  const shown = items.filter(
    (i) =>
      (!q ||
        (i.title + " " + i.description + " " + i.fileName)
          .toLowerCase()
          .includes(q.toLowerCase())) &&
      (!gradeFilter || i.grade === gradeFilter) &&
      (!topicFilter || i.topic === topicFilter)
  );

  // Đường dự phòng: gửi file qua máy chủ (tối đa 4 MB) khi tải thẳng
  // từ trình duyệt thất bại.
  async function uploadViaServer(f: File): Promise<{ url: string }> {
    const form = new FormData();
    form.append("file", f);
    const res = await fetch("/api/materials/upload-server", {
      method: "POST",
      body: form,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.url) {
      throw new Error(json.error ?? "Tải file qua máy chủ thất bại.");
    }
    return { url: json.url as string };
  }

  // Hỏi máy chủ nguyên nhân thật khi tải thẳng lỗi, vì thư viện Blob
  // phía trình duyệt chỉ báo câu chung chung "Failed to retrieve…".
  async function diagnoseUploadError(): Promise<string> {
    try {
      const res = await fetch("/api/materials/upload");
      const json = await res.json().catch(() => ({}));
      if (json.error) return json.error as string;
    } catch {
      // Bỏ qua lỗi chẩn đoán, dùng thông báo mặc định bên dưới.
    }
    return "Tải thẳng từ trình duyệt thất bại. Thầy kiểm tra kho Blob trên Vercel đã kết nối với project hoclieudungchung và đã Redeploy bản mới nhất chưa, rồi thử lại.";
  }

  // SDK nuốt mất nội dung lỗi của máy chủ khi xin presigned URL
  // ("Failed to retrieve the presigned URL"). Gửi lại đúng yêu cầu đó
  // một lần để lấy thông báo lỗi thật của máy chủ mà hiện cho thầy.
  async function fetchPresignServerError(
    pathname: string,
    multipart: boolean
  ): Promise<string> {
    try {
      const res = await fetch("/api/materials/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "blob.generate-presigned-url",
          payload: { pathname, clientPayload: null, multipart },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok && json.error) return String(json.error);
      if (!res.ok) return `Máy chủ trả lỗi ${res.status} khi cấp quyền tải.`;
      return "";
    } catch {
      return "";
    }
  }

  async function handleUpload() {
    setError("");
    setOk("");
    setStatus("");
    if (!file) {
      setError("Thầy chọn file trước nhé (Word, PDF, Excel, PowerPoint, ảnh…).");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError("File lớn hơn 50 MB. Thầy nén hoặc chia nhỏ file giúp em.");
      return;
    }
    const contentType = materialContentType(file.name, file.type);
    if (!contentType) {
      setError(
        "Định dạng file chưa được hỗ trợ. Thầy dùng Word, PDF, Excel, PowerPoint, ảnh, txt hoặc zip nhé."
      );
      return;
    }
    setBusy(true);
    try {
      let blob: { url: string };
      // Đường dẫn lưu trữ không dấu + hậu tố duy nhất; tên hiển thị trong
      // kho vẫn là tên gốc của thầy.
      const pathname = sanitizeMaterialPathname(file.name);
      // File rất lớn đi multipart (chia phần, thử lại từng phần) qua
      // presigned POST /mpu; file thường tải một lượt cho đơn giản.
      const multipart = file.size > 20 * 1024 * 1024;
      try {
        setStatus("Đang tải file thẳng lên kho…");
        // Presigned URL: dùng được với kho Blob kết nối OIDC (không cần
        // read-write token) nên file lớn cũng tải thẳng được.
        const { uploadPresigned } = await import("@vercel/blob/client");
        blob = await uploadPresigned(pathname, file, {
          access: "public",
          handleUploadUrl: "/api/materials/upload",
          contentType,
          multipart,
          onUploadProgress: ({ percentage }) =>
            setStatus(
              `Đang tải file thẳng lên kho… ${Math.round(percentage)}%`
            ),
        });
      } catch (clientError) {
        // Hiện lỗi thật: thông báo của SDK/máy chủ Blob, kèm lỗi cấp
        // quyền từ máy chủ của mình nếu SDK chỉ báo câu chung chung.
        const sdkMessage =
          clientError instanceof Error ? clientError.message : "";
        let detail = sdkMessage;
        if (/Failed to retrieve the presigned URL/i.test(sdkMessage)) {
          const serverError = await fetchPresignServerError(
            pathname,
            multipart
          );
          if (serverError) detail = serverError;
        }
        if (file.size > 4 * 1024 * 1024) {
          const reason = await diagnoseUploadError();
          throw new Error(
            `Tải thẳng file lớn thất bại${detail ? `: ${detail}` : ""}. ${reason} File này lớn hơn 4 MB nên không đi qua đường tải dự phòng được. Thầy chụp màn hình dòng lỗi này gửi em để sửa đúng chỗ nhé.`
          );
        }
        setStatus(
          "Tải thẳng chưa được, đang thử lại qua đường dự phòng của máy chủ…"
        );
        try {
          blob = await uploadViaServer(file);
        } catch (serverError) {
          const reason = await diagnoseUploadError();
          const detail =
            serverError instanceof Error ? serverError.message : "";
          throw new Error(detail && detail !== reason ? `${reason} (${detail})` : reason);
        }
      }
      setStatus("Đã tải file, đang lưu vào kho học liệu…");
      const res = await fetch("/api/materials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || file.name.replace(/\.[^.]+$/, ""),
          description,
          grade,
          topic,
          visibility,
          blobUrl: blob.url,
          fileName: file.name,
          fileType: contentType,
          fileSize: file.size,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Không lưu được học liệu.");
      setOk("Đã thêm học liệu vào kho.");
      setFile(null);
      setTitle("");
      setDescription("");
      await load();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Tải file thất bại. Thầy kiểm tra đã tạo kho Blob trên Vercel chưa."
      );
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  async function patch(id: number, body: Record<string, unknown>) {
    const res = await fetch(`/api/materials/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? "Không sửa được học liệu.");
      return;
    }
    await load();
  }

  async function remove(m: Material) {
    if (!window.confirm(`Xóa học liệu "${m.title}"? File trên kho cũng bị xóa.`))
      return;
    const res = await fetch(`/api/materials/${m.id}`, { method: "DELETE" });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? "Không xóa được học liệu.");
      return;
    }
    await load();
  }

  return (
    <div>
      <h1>Kho học liệu</h1>
      <p className="muted">
        Tải tài liệu Word, PDF, Excel, PowerPoint, ảnh lên kho.{" "}
        <strong>Công khai</strong>: học sinh xem và tải ở trang{" "}
        <Link href="/hoc-lieu">/hoc-lieu</Link> không cần đăng nhập.{" "}
        <strong>Chia sẻ giáo viên</strong>: đồng nghiệp đã đăng nhập thấy và
        tải được, học sinh không thấy. <strong>Riêng tư</strong>: chỉ mình
        thầy thấy.
      </p>
      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
        <button
          className={`btn ${tab === "mine" ? "btn-primary" : ""}`}
          onClick={() => setTab("mine")}
        >
          Học liệu của tôi
        </button>
        <button
          className={`btn ${tab === "shared" ? "btn-primary" : ""}`}
          onClick={() => setTab("shared")}
        >
          Học liệu dùng chung
        </button>
      </div>
      {error && <p className="alert alert-error">{error}</p>}
      {ok && <p className="alert alert-ok">{ok}</p>}
      {status && <p className="alert alert-info">{status}</p>}

      {tab === "mine" && (
      <section className="card">
        <h2>Thêm học liệu</h2>
        <label className="label">File (tối đa 50 MB)</label>
        <input
          className="input"
          type="file"
          accept=".doc,.docx,.pdf,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.gif,.webp,.txt,.zip"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <label className="label">Tên học liệu (để trống sẽ lấy tên file)</label>
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="VD: Chuyên đề hàm số — bài tập tự luyện"
        />
        <label className="label">Mô tả ngắn</label>
        <input
          className="input"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="form-row">
          <div>
            <label className="label">Khối</label>
            <select
              className="select"
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
            >
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  {g === "Khác" ? "Khác" : `Khối ${g}`}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Chương / chủ đề</label>
            <input
              className="input"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="VD: Chương 1 — Hàm số"
            />
          </div>
          <div>
            <label className="label">Hiển thị</label>
            <select
              className="select"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
            >
              <option value="private">Riêng tư (chỉ mình tôi)</option>
              <option value="shared">Chia sẻ giáo viên (đồng nghiệp tải được)</option>
              <option value="public">Công khai cho học sinh</option>
            </select>
          </div>
        </div>
        <div style={{ marginTop: "1rem" }}>
          <button
            className="btn btn-primary"
            onClick={() => void handleUpload()}
            disabled={busy}
          >
            {busy ? "Đang tải lên…" : "Tải lên kho học liệu"}
          </button>
        </div>
      </section>
      )}

      <section className="card">
        <h2>
          {tab === "mine"
            ? `Học liệu của thầy (${items.length})`
            : `Học liệu dùng chung (${items.length})`}
        </h2>
        {tab === "shared" && (
          <p className="muted">
            Học liệu đồng nghiệp đã chia sẻ và học liệu công khai. Thầy tải về
            dùng được; sửa/xóa chỉ chủ sở hữu mới làm được.
          </p>
        )}
        <div className="form-row">
          <input
            className="input"
            placeholder="Tìm theo tên…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select
            className="select"
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
          >
            <option value="">Mọi khối</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {g === "Khác" ? "Khác" : `Khối ${g}`}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value)}
          >
            <option value="">Mọi chủ đề</option>
            {topics.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        {shown.length === 0 ? (
          <p className="muted">Chưa có học liệu nào khớp.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Học liệu</th>
                <th>Khối / Chủ đề</th>
                {tab === "shared" && <th>Giáo viên chia sẻ</th>}
                <th>Hiển thị</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.title}</strong>
                    <br />
                    <span className="muted" style={{ fontSize: "0.85rem" }}>
                      {m.fileName} · {fmtSize(m.fileSize)}
                      {m.description ? ` · ${m.description}` : ""}
                    </span>
                  </td>
                  <td>
                    Khối {m.grade}
                    {m.topic ? (
                      <>
                        <br />
                        <span className="muted">{m.topic}</span>
                      </>
                    ) : null}
                  </td>
                  {tab === "shared" && (
                    <td>{m.isMine ? "Của thầy" : (m.ownerName ?? "Giáo viên")}</td>
                  )}
                  <td>
                    <span
                      className={`badge ${m.visibility === "public" ? "badge-green" : "badge-gray"}`}
                    >
                      {VISIBILITY_LABELS[m.visibility] ?? m.visibility}
                    </span>
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <a
                      className="btn btn-sm"
                      href={m.blobUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Mở file
                    </a>{" "}
                    {tab === "mine" && (
                      <>
                        <select
                          className="select"
                          style={{ width: "auto", display: "inline-block" }}
                          value={m.visibility}
                          onChange={(e) =>
                            void patch(m.id, { visibility: e.target.value })
                          }
                          aria-label="Mức hiển thị"
                        >
                          <option value="private">Riêng tư</option>
                          <option value="shared">Chia sẻ giáo viên</option>
                          <option value="public">Công khai</option>
                        </select>{" "}
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() => void remove(m)}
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
        )}
      </section>
    </div>
  );
}
