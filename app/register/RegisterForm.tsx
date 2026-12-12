"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Form đăng ký tài khoản giáo viên — POST tới /api/auth/register. */
export default function RegisterForm({ isFirst = false }: { isFirst?: boolean }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (username.trim().length < 3) {
      setError("Tên đăng nhập phải có ít nhất 3 ký tự.");
      return;
    }
    if (!name.trim()) {
      setError("Vui lòng nhập họ tên hiển thị.");
      return;
    }
    if (password.length < 6) {
      setError("Mật khẩu phải có ít nhất 6 ký tự.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Mật khẩu nhập lại không khớp.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          name: name.trim(),
          password,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "Không tạo được tài khoản, vui lòng thử lại."
        );
        return;
      }
      router.push("/login?registered=1");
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
      <label className="label" htmlFor="name">
        Họ tên hiển thị
      </label>
      <input
        id="name"
        className="input"
        type="text"
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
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
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={loading}
        required
      />
      <label className="label" htmlFor="confirmPassword">
        Nhập lại mật khẩu
      </label>
      <input
        id="confirmPassword"
        className="input"
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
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
          {loading ? "Đang tạo tài khoản…" : isFirst ? "Tạo tài khoản quản trị" : "Đăng ký dùng thử 5 lượt miễn phí"}
        </button>
      </p>
    </form>
  );
}
