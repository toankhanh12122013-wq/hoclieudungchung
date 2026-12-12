"use client";

import { useState } from "react";

/** Ô cấu hình Gemini API Key cá nhân trên trang chủ (gọi /api/teacher/gemini-key). */
export default function GeminiKeyForm({ initialHasKey }: { initialHasKey: boolean }) {
  const [hasKey, setHasKey] = useState(initialHasKey);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [isError, setIsError] = useState(false);

  async function save() {
    if (!key.trim()) {
      setIsError(true);
      setMsg("Vui lòng nhập Gemini API Key.");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/teacher/gemini-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: key.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIsError(true);
        setMsg(data?.error || "Không lưu được API Key.");
        return;
      }
      setHasKey(true);
      setKey("");
      setIsError(false);
      setMsg("Đã lưu Gemini API Key của bạn.");
    } catch {
      setIsError(true);
      setMsg("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm("Xóa Gemini API Key của bạn? Các tính năng AI sẽ dùng key mặc định của hệ thống (nếu có).")) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/teacher/gemini-key", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIsError(true);
        setMsg(data?.error || "Không xóa được API Key.");
        return;
      }
      setHasKey(false);
      setIsError(false);
      setMsg("Đã xóa Gemini API Key.");
    } catch {
      setIsError(true);
      setMsg("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p>
        Trạng thái:{" "}
        {hasKey ? (
          <span className="badge badge-green">Đã có key</span>
        ) : (
          <span className="badge badge-yellow">Chưa có key</span>
        )}
      </p>
      <p className="muted" style={{ fontSize: "0.9rem" }}>
        Key dùng cho AI bóc tách đề thi, sinh đề và chấm tự luận. Lấy key miễn
        phí tại{" "}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
          Google AI Studio
        </a>
        . Key chỉ lưu theo tài khoản của bạn.
      </p>
      <div className="form-row">
        <input
          className="input"
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Dán Gemini API Key vào đây"
          autoComplete="off"
        />
        <button
          className="btn btn-primary"
          onClick={save}
          disabled={busy}
          style={{ flex: "0 0 auto" }}
        >
          {busy ? "Đang lưu..." : "Lưu key"}
        </button>
        {hasKey && (
          <button className="btn btn-danger" onClick={remove} disabled={busy} style={{ flex: "0 0 auto" }}>
            Xóa key
          </button>
        )}
      </div>
      {msg && (
        <div className={`alert ${isError ? "alert-error" : "alert-ok"}`}>{msg}</div>
      )}
    </div>
  );
}
