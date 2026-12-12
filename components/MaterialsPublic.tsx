"use client";

// Trang học liệu công khai cho học sinh: tìm kiếm + lọc khối/chủ đề.
import { useMemo, useState } from "react";
import { GRADES } from "@/lib/exam-types";

export interface PublicMaterial {
  id: number;
  title: string;
  description: string;
  grade: string;
  topic: string;
  fileName: string;
  fileSize: number;
  blobUrl: string;
  teacherName: string;
  createdAt: string;
}

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export default function MaterialsPublic({
  items,
}: {
  items: PublicMaterial[];
}) {
  const [q, setQ] = useState("");
  const [grade, setGrade] = useState("");
  const [topic, setTopic] = useState("");
  const topics = useMemo(
    () => [...new Set(items.map((i) => i.topic).filter(Boolean))].sort(),
    [items]
  );
  const shown = items.filter(
    (i) =>
      (!q ||
        (i.title + " " + i.description + " " + i.topic)
          .toLowerCase()
          .includes(q.toLowerCase())) &&
      (!grade || i.grade === grade) &&
      (!topic || i.topic === topic)
  );

  return (
    <div>
      <h1>Kho học liệu</h1>
      <p className="muted">
        Tài liệu học tập giáo viên chia sẻ. Bấm “Mở / Tải file” để xem hoặc tải
        về máy.
      </p>
      <section className="card">
        <div className="form-row">
          <input
            className="input"
            placeholder="Tìm học liệu…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select
            className="select"
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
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
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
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
                <th>Giáo viên</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.title}</strong>
                    {m.description && (
                      <>
                        <br />
                        <span className="muted">{m.description}</span>
                      </>
                    )}
                    <br />
                    <span className="muted" style={{ fontSize: "0.85rem" }}>
                      {m.fileName} · {fmtSize(m.fileSize)}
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
                  <td>{m.teacherName}</td>
                  <td>
                    <a
                      className="btn btn-sm btn-primary"
                      href={m.blobUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Mở / Tải file
                    </a>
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
