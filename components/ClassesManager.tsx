"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface ClassItem {
  id: number;
  name: string;
  hasPin: boolean;
  studentCount: number;
}

/** PIN ngẫu nhiên 4 số cho nút tạo nhanh. */
function randomPin(): string {
  return String(1000 + Math.floor(Math.random() * 9000));
}

interface StudentItem {
  id: number;
  name: string;
}

/** Tách text dán/file thành tên học sinh (cùng quy tắc với server). */
function parseNames(text: string): string[] {
  const names: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line) continue;
    line = line.replace(/^\d+\s*[-.)]\s*/, "");
    line = line.replace(/^\d+\s+(?=\p{L})/u, "");
    const m = line.match(/^(.*?)\s*[-,;\t]\s*\S*\d+\S*\s*$/);
    if (m && m[1].trim().length >= 2) line = m[1].trim();
    if (/^(danh sách|họ và tên|họ tên|stt|tên học sinh|lớp)\b/i.test(line)) continue;
    if (!/^[\p{L}\s.'-]+$/u.test(line)) continue;
    if (line.length < 2 || line.length > 128) continue;
    names.push(line);
  }
  return names;
}

export default function ClassesManager() {
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [newName, setNewName] = useState("");
  const [newPin, setNewPin] = useState("");
  const [showNewPin, setShowNewPin] = useState(false);
  const [creating, setCreating] = useState(false);

  // Mã PIN của lớp đang chọn
  const [pinInput, setPinInput] = useState("");
  const [showPinInput, setShowPinInput] = useState(false);
  const [savingPin, setSavingPin] = useState(false);

  const [selected, setSelected] = useState<ClassItem | null>(null);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [newStudent, setNewStudent] = useState("");
  const [addingStudent, setAddingStudent] = useState(false);

  // Nhập danh sách
  const [showImport, setShowImport] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [previewNames, setPreviewNames] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadClasses = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/classes");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tải được danh sách lớp.");
        return;
      }
      setClasses(data.classes ?? []);
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  async function loadStudents(cls: ClassItem) {
    setSelected(cls);
    setStudents([]);
    setStudentsLoading(true);
    setShowImport(false);
    setPreviewNames([]);
    try {
      const res = await fetch(`/api/classes/${cls.id}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tải được học sinh.");
        return;
      }
      setStudents(data.students ?? []);
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setStudentsLoading(false);
    }
  }

  async function createClass(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    if (!/^\d{4,6}$/.test(newPin.trim())) {
      setError(
        "Thầy đặt mã PIN vào lớp gồm 4 đến 6 chữ số. Học sinh chỉ nhập mã PIN này để vào lớp."
      );
      return;
    }
    setCreating(true);
    setError("");
    try {
      const res = await fetch("/api/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          pin: newPin.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không tạo được lớp.");
        return;
      }
      setNewName("");
      const pinNote = ` Mã PIN vào lớp: ${newPin.trim()} — thầy báo mã này cho học sinh, các em chỉ nhập PIN là vào đúng lớp.`;
      setNewPin("");
      setNotice(`Đã tạo lớp "${data.class.name}".${pinNote}`);
      await loadClasses();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setCreating(false);
    }
  }

  async function deleteClass(cls: ClassItem) {
    if (!confirm(`Xóa lớp "${cls.name}" và toàn bộ ${cls.studentCount} học sinh trong lớp?`)) return;
    try {
      const res = await fetch(`/api/classes/${cls.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không xóa được lớp.");
        return;
      }
      if (selected?.id === cls.id) {
        setSelected(null);
        setStudents([]);
      }
      setNotice(`Đã xóa lớp "${cls.name}".`);
      await loadClasses();
    } catch {
      setError("Không kết nối được máy chủ.");
    }
  }

  async function savePin(pin: string) {
    if (!selected) return;
    if (!/^\d{4,6}$/.test(pin)) {
      setError("Mã PIN vào lớp phải gồm 4 đến 6 chữ số.");
      return;
    }
    setSavingPin(true);
    setError("");
    try {
      const res = await fetch(`/api/classes/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không lưu được mã PIN.");
        return;
      }
      const hasPin = Boolean(data.hasPin);
      setSelected({ ...selected, hasPin });
      setClasses((cs) =>
        cs.map((c) => (c.id === selected.id ? { ...c, hasPin } : c))
      );
      setPinInput("");
      setNotice(
        `Đã đặt mã PIN vào lớp "${selected.name}": ${pin}. Thầy báo PIN này cho học sinh của lớp; các em chỉ nhập PIN là vào đúng lớp rồi chọn tên trong danh sách.`
      );
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setSavingPin(false);
    }
  }

  async function addStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !newStudent.trim()) return;
    setAddingStudent(true);
    setError("");
    try {
      const res = await fetch(`/api/classes/${selected.id}/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newStudent.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không thêm được học sinh.");
        return;
      }
      setNewStudent("");
      setStudents((s) => [...s, ...(data.students ?? [])]);
      setClasses((cs) =>
        cs.map((c) =>
          c.id === selected.id ? { ...c, studentCount: c.studentCount + (data.added ?? 1) } : c
        )
      );
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setAddingStudent(false);
    }
  }

  async function deleteStudent(s: StudentItem) {
    if (!selected) return;
    if (!confirm(`Xóa học sinh "${s.name}" khỏi lớp?`)) return;
    try {
      const res = await fetch(
        `/api/classes/${selected.id}/students?studentId=${s.id}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không xóa được học sinh.");
        return;
      }
      setStudents((list) => list.filter((x) => x.id !== s.id));
      setClasses((cs) =>
        cs.map((c) =>
          c.id === selected.id ? { ...c, studentCount: Math.max(0, c.studentCount - 1) } : c
        )
      );
    } catch {
      setError("Không kết nối được máy chủ.");
    }
  }

  // ---- Nhập danh sách từ file / dán ----
  async function handleImportFile(f: File | undefined | null) {
    if (!f || !selected) return;
    setImportBusy(true);
    setError("");
    try {
      const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
      if (ext === "txt" || ext === "csv") {
        const text = await f.text();
        const names = parseNames(text);
        if (names.length === 0) {
          setError("Không tách được tên học sinh nào từ file. Mỗi học sinh một dòng.");
        } else {
          setPreviewNames(names);
        }
      } else if (ext === "xlsx" || ext === "xls") {
        const XLSX = await import("xlsx");
        const buf = await f.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
        const lines: string[] = [];
        for (const row of rows) {
          if (!Array.isArray(row)) continue;
          // Cột đầu tiên là tên; nếu có nhiều cột thì ghép các ô chữ lại thành 1 dòng.
          const cells = row
            .filter((c) => c !== null && c !== undefined && String(c).trim() !== "")
            .map((c) => String(c).trim());
          if (cells.length > 0) lines.push(cells.join(" - "));
        }
        const names = parseNames(lines.join("\n"));
        if (names.length === 0) {
          setError("Không tách được tên học sinh nào từ file Excel.");
        } else {
          setPreviewNames(names);
        }
      } else if (ext === "docx") {
        const fd = new FormData();
        fd.append("file", f);
        const res = await fetch(`/api/classes/${selected.id}/import`, {
          method: "POST",
          body: fd,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.error || "Không đọc được file Word.");
          return;
        }
        setPreviewNames(data.names ?? []);
      } else {
        setError("Định dạng chưa hỗ trợ. Hãy dùng .txt, .csv, .xlsx hoặc .docx.");
      }
    } catch {
      setError("Không đọc được file.");
    } finally {
      setImportBusy(false);
    }
  }

  function previewFromPaste() {
    const names = parseNames(pasteText);
    if (names.length === 0) {
      setError("Không tách được tên học sinh nào. Mỗi học sinh một dòng, dạng \"Nguyễn Văn A - 12A1\" hoặc \"Nguyễn Văn A, 12A1\".");
      return;
    }
    setError("");
    setPreviewNames(names);
  }

  async function confirmImport() {
    if (!selected || previewNames.length === 0) return;
    setImporting(true);
    setError("");
    try {
      const res = await fetch(`/api/classes/${selected.id}/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: previewNames }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Không nhập được danh sách.");
        return;
      }
      setNotice(`Đã thêm ${data.added} học sinh vào lớp "${selected.name}".`);
      setPreviewNames([]);
      setPasteText("");
      setShowImport(false);
      await loadStudents(selected);
      await loadClasses();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div>
      <h1>Lớp &amp; Học sinh</h1>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-ok">{notice}</div>}

      <div className="card">
        <h2>Tạo lớp mới</h2>
        <form onSubmit={createClass}>
          <div className="form-row">
            <div>
              <label className="label">Tên lớp</label>
              <input
                className="input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ví dụ: 12A1"
              />
            </div>
            <div>
              <label className="label">
                Mã PIN vào lớp (bắt buộc — học sinh chỉ nhập mã này)
              </label>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <input
                  className="input"
                  type={showNewPin ? "text" : "password"}
                  value={newPin}
                  onChange={(e) =>
                    setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="4–6 số, mỗi lớp một mã khác nhau"
                  inputMode="numeric"
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="btn"
                  style={{ flex: "0 0 auto" }}
                  onClick={() => setShowNewPin((v) => !v)}
                >
                  {showNewPin ? "Ẩn" : "Hiện"}
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ flex: "0 0 auto" }}
                  onClick={() => {
                    setNewPin(randomPin());
                    setShowNewPin(true);
                  }}
                >
                  Tạo ngẫu nhiên
                </button>
              </div>
              <p className="muted" style={{ marginTop: "0.25rem" }}>
                Mỗi lớp một mã PIN khác nhau. Học sinh nhập PIN là vào đúng
                lớp, không cần mã nào khác. Thầy báo PIN cho học sinh của lớp;
                đổi PIN được ở dưới sau khi tạo lớp.
              </p>
            </div>
          </div>
          <div style={{ marginTop: "0.75rem" }}>
            <button className="btn btn-primary" type="submit" disabled={creating || !newName.trim() || newPin.trim().length < 4}>
              {creating ? "Đang tạo..." : "Tạo lớp"}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <h2>Danh sách lớp</h2>
        {loading ? (
          <p className="muted">Đang tải...</p>
        ) : classes.length === 0 ? (
          <p className="muted">Chưa có lớp nào. Hãy tạo lớp đầu tiên ở trên.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Lớp</th>
                <th>Mã PIN</th>
                <th>Học sinh</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {classes.map((c) => (
                <tr key={c.id} style={selected?.id === c.id ? { background: "#eff6ff" } : undefined}>
                  <td>
                    <button
                      className="btn btn-sm"
                      onClick={() => loadStudents(c)}
                      style={{ border: "none", padding: 0, color: "#2563eb", fontWeight: 700, background: "none", cursor: "pointer" }}
                    >
                      {c.name}
                    </button>
                  </td>
                  <td>{c.hasPin ? "Đã đặt PIN" : "Chưa đặt — cần đặt PIN"}</td>
                  <td>{c.studentCount}</td>
                  <td>
                    <button className="btn btn-sm" onClick={() => loadStudents(c)}>
                      Xem học sinh
                    </button>{" "}
                    <button className="btn btn-sm btn-danger" onClick={() => deleteClass(c)}>
                      Xóa
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <div className="card">
          <h2>
            Học sinh lớp {selected.name}{" "}
            <span className="muted" style={{ fontSize: "0.9rem" }}>
              ({students.length} học sinh)
            </span>
          </h2>
          <div
            style={{
              border: "1px solid #e5e7eb",
              borderRadius: "8px",
              padding: "0.75rem",
              marginBottom: "1rem",
            }}
          >
            <strong>Mã PIN vào lớp (bắt buộc — học sinh chỉ nhập mã này)</strong>
            <p className="muted" style={{ margin: "0.25rem 0 0.5rem" }}>
              {selected.hasPin
                ? "Học sinh nhập mã PIN này là vào đúng lớp, chọn tên trong danh sách rồi vào phòng thi đang mở. Vì lý do bảo mật, trang không hiện lại PIN cũ — thầy nhập PIN mới để đổi, rồi báo lại cho học sinh."
                : "Lớp chưa có mã PIN nên học sinh chưa vào thi được. Thầy đặt PIN 4–6 số (khác PIN của các lớp khác) rồi báo cho học sinh của lớp."}
            </p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <input
                className="input"
                type={showPinInput ? "text" : "password"}
                value={pinInput}
                onChange={(e) =>
                  setPinInput(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="Nhập PIN mới (4–6 số)"
                inputMode="numeric"
                autoComplete="off"
                style={{ maxWidth: "220px" }}
              />
              <button
                type="button"
                className="btn"
                onClick={() => setShowPinInput((v) => !v)}
              >
                {showPinInput ? "Ẩn" : "Hiện"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPinInput(randomPin());
                  setShowPinInput(true);
                }}
              >
                Tạo PIN ngẫu nhiên
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingPin || pinInput.length < 4}
                onClick={() => void savePin(pinInput)}
              >
                {savingPin
                  ? "Đang lưu..."
                  : selected.hasPin
                    ? "Đổi PIN"
                    : "Đặt PIN"}
              </button>
            </div>
          </div>
          <form onSubmit={addStudent}>
            <div className="form-row">
              <input
                className="input"
                value={newStudent}
                onChange={(e) => setNewStudent(e.target.value)}
                placeholder="Nhập tên học sinh, ví dụ: Nguyễn Văn A"
              />
              <button className="btn btn-primary" type="submit" disabled={addingStudent || !newStudent.trim()} style={{ flex: "0 0 auto" }}>
                {addingStudent ? "Đang thêm..." : "Thêm học sinh"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setShowImport((v) => !v);
                  setPreviewNames([]);
                }}
                style={{ flex: "0 0 auto" }}
              >
                Nhập từ Excel/Word
              </button>{" "}
              <button
                type="button"
                className="btn"
                style={{ flex: "0 0 auto" }}
                onClick={async () => {
                  const XLSX = await import("xlsx");
                  const ws = XLSX.utils.aoa_to_sheet([
                    ["STT", "Họ và tên", "Lớp"],
                    [1, "Nguyễn Văn An", selected?.name ?? "12A3"],
                    [2, "Trần Thị Bình", selected?.name ?? "12A3"],
                    [3, "Lê Văn Cường", selected?.name ?? "12A3"],
                  ]);
                  const wb = XLSX.utils.book_new();
                  XLSX.utils.book_append_sheet(wb, ws, "Danh sach lop");
                  XLSX.writeFile(wb, "mau-danh-sach-hoc-sinh.xlsx");
                }}
              >
                Tải file mẫu
              </button>
            </div>
          </form>

          {showImport && (
            <div style={{ marginTop: "1rem", borderTop: "1px solid #e5e7eb", paddingTop: "1rem" }}>
              <h3>Nhập danh sách học sinh</h3>
              <p className="muted">
                Dán danh sách (mỗi học sinh một dòng, dạng &quot;Nguyễn Văn A - 12A1&quot; hoặc
                &quot;Nguyễn Văn A, 12A1&quot;), hoặc chọn file .txt / .csv / .xlsx / .docx.
              </p>
              <textarea
                className="textarea"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={"Nguyễn Văn A - 12A1\nTrần Thị B - 12A1\nLê Văn C, 12A1"}
                rows={6}
              />
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
                <button className="btn" onClick={previewFromPaste} disabled={!pasteText.trim()}>
                  Xem trước từ danh sách đã dán
                </button>
                <button className="btn" onClick={() => fileInputRef.current?.click()} disabled={importBusy}>
                  {importBusy ? "Đang đọc file..." : "Chọn file .txt / .csv / .xlsx / .docx"}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.csv,.xlsx,.xls,.docx"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    handleImportFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>

              {previewNames.length > 0 && (
                <div style={{ marginTop: "1rem" }}>
                  <h3>Xem trước ({previewNames.length} học sinh)</h3>
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Họ và tên</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewNames.map((n, i) => (
                        <tr key={i}>
                          <td>{i + 1}</td>
                          <td>{n}</td>
                          <td>
                            <button
                              className="btn btn-sm btn-danger"
                              onClick={() => setPreviewNames((list) => list.filter((_, j) => j !== i))}
                            >
                              Bỏ
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ marginTop: "0.75rem", display: "flex", gap: "0.5rem" }}>
                    <button className="btn btn-success" onClick={confirmImport} disabled={importing}>
                      {importing ? "Đang tạo..." : `Tạo danh sách (${previewNames.length} học sinh)`}
                    </button>
                    <button className="btn" onClick={() => setPreviewNames([])}>
                      Hủy xem trước
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {studentsLoading ? (
            <p className="muted">Đang tải học sinh...</p>
          ) : students.length === 0 ? (
            <p className="muted">Lớp chưa có học sinh nào.</p>
          ) : (
            <table className="tbl" style={{ marginTop: "1rem" }}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Họ và tên</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, i) => (
                  <tr key={s.id}>
                    <td>{i + 1}</td>
                    <td>{s.name}</td>
                    <td>
                      <button className="btn btn-sm btn-danger" onClick={() => deleteStudent(s)}>
                        Xóa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
