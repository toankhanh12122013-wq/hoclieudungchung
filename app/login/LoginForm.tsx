"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Form đăng nhập — submit bằng fetch tới /api/auth/login. */
export default function LoginForm({
  initialError,
}: {
  initialError?: string | null;
}) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError("Vui lòng nhập tên đăng nhập và mật khẩu.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "Đăng nhập thất bại, vui lòng thử lại."
        );
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Không kết nối được tới máy chủ, vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      {error && <div className="alert alert-error">{error}</div>}
      <label className="label" htmlFor="username">
        Tên đăng nhập
      </label>
      <input
        id="username"
        className="input"
        type="text"
        autoComplete="username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        disabled={loading}
        required
      />
      <label className="label" htmlFor="password">
        Mật khẩu
      </label>
      <input
        id="password"
        className="input"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={loading}
        required
      />
      <p style={{ marginTop: "1rem" }}>
        <button
          className="btn btn-primary"
          type="submit"
          disabled={loading}
          style={{ width: "100%" }}
        >
          {loading ? "Đang đăng nhập…" : "Đăng nhập khu vực Giáo viên"}
        </button>
      </p>
    </form>
  );
}
