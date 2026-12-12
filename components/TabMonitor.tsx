"use client";
import { useEffect, useRef, useState } from "react";

/** Ghi nhận thoát tab/màn hình khi làm bài. Điện thoại: visibilitychange
 *  bắt được chuyển ứng dụng/khóa màn hình; không chặn tuyệt đối được. */
export default function TabMonitor({ kind, id }: { kind: "room" | "mock"; id: number }) {
  const [count, setCount] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    const report = (k: string) => {
      const now = Date.now();
      if (now - last.current < 3000) return; // gộp blur+hidden cùng lúc
      last.current = now;
      fetch("/api/tab-exit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id, exitKind: k }), keepalive: true })
        .then(r => r.json()).then(j => { if (typeof j.count === "number") setCount(j.count); }).catch(() => setCount(c => c + 1));
    };
    const onVis = () => { if (document.visibilityState === "hidden") report("hidden"); };
    const onBlur = () => report("blur");
    const onFs = () => { if (!document.fullscreenElement) report("fullscreen-exit"); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    document.addEventListener("fullscreenchange", onFs);
    return () => { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("blur", onBlur); document.removeEventListener("fullscreenchange", onFs); };
  }, [kind, id]);
  if (!count) return null;
  return <div className="alert alert-error" role="alert">⚠️ Đã ghi nhận thoát màn hình lần {count}. Giáo viên sẽ thấy số lần thoát trong kết quả{count > 3 ? " — đã vượt 3 lần, bài làm bị gắn cờ" : ""}. Hãy ở lại trang làm bài.</div>;
}
