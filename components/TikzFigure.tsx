"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  buildTikzJaxSrcDoc,
  tikzPlotToSvg,
  tikzSimpleToSvg,
} from "@/lib/tikz-plot";

/**
 * Hiển thị một khối mã TikZ thành hình vẽ thật trong trang kết quả.
 *
 * Tầng 1 — đồ thị hàm số: vẽ SVG trực tiếp bằng tikzPlotToSvg()
 * (offline, tức thì, không cần mạng).
 * Tầng 1b — bảng biến thiên / hình học cơ bản (rectangle, đường thẳng,
 * mũi tên, node): vẽ SVG trực tiếp bằng tikzSimpleToSvg() (offline).
 * Tầng 2 — hình TikZ còn lại: render bằng
 * TikZJax trong iframe riêng (TeX thật chạy bằng WebAssembly). Iframe
 * tự báo chiều cao về sau khi vẽ xong; quá 30 giây không xong thì coi
 * như thất bại.
 * Tầng 3 — dự phòng: hiển thị mã TikZ dạng text để giáo viên vẫn đọc
 * được. Không bao giờ để khoảng trống, không bao giờ crash cả đề.
 */
export function TikzFigure({ code }: { code: string }) {
  const figId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const plotSvg = useMemo(
    () => tikzPlotToSvg(code) ?? tikzSimpleToSvg(code),
    [code]
  );
  const [jaxState, setJaxState] = useState<"loading" | "done" | "failed">(
    "loading"
  );
  const [jaxHeight, setJaxHeight] = useState(340);

  const srcDoc = useMemo(() => {
    if (plotSvg) return null;
    return buildTikzJaxSrcDoc(code, figId);
  }, [plotSvg, code, figId]);

  useEffect(() => {
    if (plotSvg || !srcDoc) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as {
        type?: unknown;
        id?: unknown;
        status?: unknown;
        height?: unknown;
      } | null;
      if (!d || d.type !== "tikzjax" || d.id !== figId) return;
      if (d.status === "done") {
        if (typeof d.height === "number") {
          setJaxHeight(Math.min(800, Math.max(120, d.height)));
        }
        setJaxState("done");
      } else if (d.status === "failed") {
        setJaxState("failed");
      }
    };
    window.addEventListener("message", onMsg);
    const t = setTimeout(
      () => setJaxState((s) => (s === "loading" ? "failed" : s)),
      30000
    );
    return () => {
      window.removeEventListener("message", onMsg);
      clearTimeout(t);
    };
  }, [plotSvg, srcDoc, figId]);

  // Tầng 1: đồ thị hàm số vẽ thành SVG ngay tại chỗ.
  if (plotSvg) {
    return (
      <div className="tikz-figure">
        <div dangerouslySetInnerHTML={{ __html: plotSvg }} />
        <details>
          <summary>Xem mã TikZ</summary>
          <pre className="code">{code}</pre>
        </details>
      </div>
    );
  }

  // Tầng 3: không nhúng được iframe (mã chứa </script>) hoặc TikZJax
  // thất bại / quá thời gian — hiện mã để giáo viên vẫn đọc được.
  if (jaxState === "failed" || !srcDoc) {
    return (
      <div className="tikz-figure">
        <p className="muted" style={{ fontSize: "0.85rem" }}>
          Không vẽ được hình tự động — mã TikZ:
        </p>
        <pre className="code">{code}</pre>
      </div>
    );
  }

  // Tầng 2: TikZJax trong iframe riêng (sandbox chỉ cho chạy script,
  // không cho chạm tới trang chính).
  return (
    <div className="tikz-figure">
      <iframe
        title="Hình vẽ TikZ"
        srcDoc={srcDoc}
        sandbox="allow-scripts"
        style={{ width: "100%", height: jaxHeight, border: 0, display: "block" }}
      />
      {jaxState === "loading" && (
        <p className="muted" style={{ fontSize: "0.85rem", margin: "0.25rem 0 0" }}>
          Đang vẽ hình… (lần đầu cần mạng để tải bộ vẽ TikZ)
        </p>
      )}
    </div>
  );
}
