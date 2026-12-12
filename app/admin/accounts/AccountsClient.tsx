"use client";

import { useState } from "react";

/** Tài khoản giáo viên trả về từ API (không chứa passwordHash). */
export interface PublicTeacher {
  id: number;
  username: string;
  name: string;
  role: string;
  isActive: boolean;
  isPro: boolean;
  trialUsesLeft: number;
  createdAt: string;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

async function callApi(
  url: string,
  method: string,
  body?: unknown
): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  return { ok: res.ok, data };
}

/**
 * Quản lý tài khoản: tạo mới, đổi mật khẩu, đổi quyền, bật/tắt, xóa.
 * Mọi thao tác gọi API /api/admin/accounts.
 */
export default function AccountsClient({
  initialTeachers,
  currentUserId,
}: {
  initialTeachers: PublicTeacher[];
  currentUserId: number;
}) {
  const [list, setList] = useState<PublicTeacher[]>(initialTeachers);
  const [message, setMessage] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Form tạo tài khoản mới
  const [newUsername, setNewUsername] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"teacher" | "admin">("teacher");
  const [creating, setCreating] = useState(false);

  // Đổi mật khẩu theo từng tài khoản
  const [pwTargetId, setPwTargetId] = useState<number | null>(null);
  const [pwValue, setPwValue] = useState("");

  function showError(data: Record<string, unknown>, fallback: string) {
    setMessage({
      kind: "error",
      text: typeof data.error === "string" ? data.error : fallback,
    });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (newUsername.trim().length < 3) {
      setMessage({
        kind: "error",
        text: "Tên đăng nhập phải có ít nhất 3 ký tự.",
      });
      return;
    }
    if (!newName.trim()) {
      setMessage({ kind: "error", text: "Vui lòng nhập họ tên hiển thị." });
      return;
    }
    if (newPassword.length < 6) {
      setMessage({
        kind: "error",
        text: "Mật khẩu phải có ít nhất 6 ký tự.",
      });
      return;
    }
    setCreating(true);
    const { ok, data } = await callApi("/api/admin/accounts", "POST", {
      username: newUsername.trim(),
      name: newName.trim(),
      password: newPassword,
      role: newRole,
    });
    setCreating(false);
    if (!ok || typeof data.teacher !== "object" || data.teacher === null) {
      showError(data, "Không tạo được tài khoản.");
      return;
    }
    setList((prev) => [...prev, data.teacher as PublicTeacher]);
    setNewUsername("");
    setNewName("");
    setNewPassword("");
    setNewRole("teacher");
    setMessage({ kind: "ok", text: "Đã tạo tài khoản mới." });
  }

  async function handlePatch(
    id: number,
    patch: {
      isActive?: boolean;
      role?: string;
      password?: string;
      isPro?: boolean;
      addTrialUses?: number;
    },
    okText: string
  ) {
    setMessage(null);
    setBusyId(id);
    const { ok, data } = await callApi(`/api/admin/accounts/${id}`, "PATCH", patch);
    setBusyId(null);
    if (!ok || typeof data.teacher !== "object" || data.teacher === null) {
      showError(data, "Không cập nhật được tài khoản.");
      return;
    }
    const updated = data.teacher as PublicTeacher;
    setList((prev) => prev.map((t) => (t.id === id ? updated : t)));
    setMessage({ kind: "ok", text: okText });
  }

  async function handleDelete(t: PublicTeacher) {
    if (
      !window.confirm(
        `Xóa tài khoản "${t.username}" (${t.name})? Các lớp, đề thi và phòng thi của tài khoản này cũng sẽ bị xóa theo.`
      )
    ) {
      return;
    }
    setMessage(null);
    setBusyId(t.id);
    const { ok, data } = await callApi(`/api/admin/accounts/${t.id}`, "DELETE");
    setBusyId(null);
    if (!ok) {
      showError(data, "Không xóa được tài khoản.");
      return;
    }
    setList((prev) => prev.filter((x) => x.id !== t.id));
    setMessage({ kind: "ok", text: `Đã xóa tài khoản "${t.username}".` });
  }

  async function handleSavePassword(id: number) {
    if (pwValue.length < 6) {
      setMessage({
        kind: "error",
        text: "Mật khẩu mới phải có ít nhất 6 ký tự.",
      });
      return;
    }
    await handlePatch(id, { password: pwValue }, "Đã đổi mật khẩu.");
    setPwTargetId(null);
    setPwValue("");
  }

  return (
    <div>
      {message && (
        <div
          className={`alert ${message.kind === "ok" ? "alert-ok" : "alert-error"}`}
        >
          {message.text}
        </div>
      )}

      <div className="card">
        <h2>Tạo tài khoản mới</h2>
        <form onSubmit={handleCreate}>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="new-username">
                Tên đăng nhập
              </label>
              <input
                id="new-username"
                className="input"
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                disabled={creating}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="new-name">
                Họ tên hiển thị
              </label>
              <input
                id="new-name"
                className="input"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={creating}
                required
              />
            </div>
          </div>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="new-password">
                Mật khẩu
              </label>
              <input
                id="new-password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={creating}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="new-role">
                Quyền
              </label>
              <select
                id="new-role"
                className="select"
                value={newRole}
                onChange={(e) =>
                  setNewRole(e.target.value === "admin" ? "admin" : "teacher")
                }
                disabled={creating}
              >
                <option value="teacher">Giáo viên</option>
                <option value="admin">Quản trị viên</option>
              </select>
            </div>
          </div>
          <p style={{ marginTop: "1rem" }}>
            <button className="btn btn-primary" type="submit" disabled={creating}>
              {creating ? "Đang tạo…" : "Tạo tài khoản"}
            </button>
          </p>
        </form>
      </div>

      <div className="card">
        <h2>Danh sách tài khoản ({list.length})</h2>
        {list.length === 0 ? (
          <p className="muted">Chưa có tài khoản nào.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Tên đăng nhập</th>
                <th>Họ tên</th>
                <th>Quyền</th>
                <th>Dùng thử AI</th>
                <th>Trạng thái</th>
                <th>Ngày tạo</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => {
                const isSelf = t.id === currentUserId;
                const busy = busyId === t.id;
                return (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.username}</strong>
                      {isSelf && (
                        <span className="badge badge-blue" style={{ marginLeft: 6 }}>
                          Bạn
                        </span>
                      )}
                    </td>
                    <td>{t.name}</td>
                    <td>
                      <select
                        className="select"
                        style={{ width: "auto" }}
                        value={t.role}
                        disabled={busy || isSelf}
                        title={
                          isSelf
                            ? "Không thể đổi quyền của chính mình"
                            : "Đổi quyền"
                        }
                        onChange={(e) =>
                          handlePatch(
                            t.id,
                            { role: e.target.value },
                            `Đã đổi quyền của "${t.username}".`
                          )
                        }
                      >
                        <option value="teacher">Giáo viên</option>
                        <option value="admin">Quản trị viên</option>
                      </select>
                    </td>
                    <td>
                      {t.role === "admin" || t.isPro ? (
                        <span className="badge badge-green">
                          Đã kích hoạt — không giới hạn
                        </span>
                      ) : (
                        <span
                          className={`badge ${t.trialUsesLeft > 0 ? "badge-blue" : "badge-gray"}`}
                        >
                          Dùng thử: còn {t.trialUsesLeft}/5 lượt
                        </span>
                      )}
                    </td>
                    <td>
                      {t.isActive ? (
                        <span className="badge badge-green">Đang hoạt động</span>
                      ) : (
                        <span className="badge badge-gray">Đã khóa</span>
                      )}
                    </td>
                    <td>{formatDate(t.createdAt)}</td>
                    <td>
                      <div
                        style={{
                          display: "flex",
                          gap: "0.4rem",
                          flexWrap: "wrap",
                        }}
                      >
                        {t.role !== "admin" && (
                          <>
                            <button
                              className={`btn btn-sm ${t.isPro ? "" : "btn-success"}`}
                              type="button"
                              disabled={busy}
                              title={
                                t.isPro
                                  ? "Bỏ kích hoạt, quay lại dùng thử theo lượt còn lại"
                                  : "Kích hoạt dùng AI không giới hạn"
                              }
                              onClick={() =>
                                handlePatch(
                                  t.id,
                                  { isPro: !t.isPro },
                                  t.isPro
                                    ? `Đã bỏ kích hoạt tài khoản "${t.username}".`
                                    : `Đã kích hoạt không giới hạn cho "${t.username}".`
                                )
                              }
                            >
                              {t.isPro ? "Bỏ kích hoạt" : "Kích hoạt"}
                            </button>
                            {!t.isPro && (
                              <button
                                className="btn btn-sm"
                                type="button"
                                disabled={busy}
                                title="Cộng thêm 5 lượt dùng thử AI"
                                onClick={() =>
                                  handlePatch(
                                    t.id,
                                    { addTrialUses: 5 },
                                    `Đã cộng 5 lượt dùng thử cho "${t.username}".`
                                  )
                                }
                              >
                                Cộng 5 lượt
                              </button>
                            )}
                          </>
                        )}
                        <button
                          className="btn btn-sm"
                          type="button"
                          disabled={busy || isSelf}
                          title={
                            isSelf
                              ? "Không thể khóa chính tài khoản của mình"
                              : t.isActive
                                ? "Khóa tài khoản"
                                : "Mở khóa tài khoản"
                          }
                          onClick={() =>
                            handlePatch(
                              t.id,
                              { isActive: !t.isActive },
                              t.isActive
                                ? `Đã khóa tài khoản "${t.username}".`
                                : `Đã mở khóa tài khoản "${t.username}".`
                            )
                          }
                        >
                          {t.isActive ? "Khóa" : "Mở khóa"}
                        </button>
                        {pwTargetId === t.id ? (
                          <>
                            <input
                              className="input"
                              style={{ width: 140 }}
                              type="password"
                              autoComplete="new-password"
                              placeholder="Mật khẩu mới"
                              value={pwValue}
                              onChange={(e) => setPwValue(e.target.value)}
                              disabled={busy}
                            />
                            <button
                              className="btn btn-sm btn-success"
                              type="button"
                              disabled={busy}
                              onClick={() => handleSavePassword(t.id)}
                            >
                              Lưu
                            </button>
                            <button
                              className="btn btn-sm"
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setPwTargetId(null);
                                setPwValue("");
                              }}
                            >
                              Hủy
                            </button>
                          </>
                        ) : (
                          <button
                            className="btn btn-sm"
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setPwTargetId(t.id);
                              setPwValue("");
                              setMessage(null);
                            }}
                          >
                            Đổi mật khẩu
                          </button>
                        )}
                        <button
                          className="btn btn-sm btn-danger"
                          type="button"
                          disabled={busy || isSelf}
                          title={
                            isSelf
                              ? "Không thể xóa chính tài khoản của mình"
                              : "Xóa tài khoản"
                          }
                          onClick={() => handleDelete(t)}
                        >
                          Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="muted" style={{ marginTop: "0.75rem" }}>
          Không thể xóa hoặc khóa chính tài khoản của mình, và không thể xóa
          hay hạ quyền quản trị viên cuối cùng.
        </p>
      </div>
    </div>
  );
}
