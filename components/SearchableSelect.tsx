"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { matchesSearch } from "@/lib/search-text";

export interface SearchOption {
  value: string;
  label: string;
  hint?: string;
}

/**
 * Ô chọn có gõ tìm kiếm (không dấu tiếng Việt): gõ vài chữ, danh sách lọc ngay,
 * bấm chọn hoặc Enter chọn kết quả đầu, Esc đóng. Thay cho <select> dài.
 */
export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Gõ để tìm...",
  emptyLabel,
  style,
}: {
  options: SearchOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Nhãn lựa chọn rỗng (value=""), ví dụ "Tất cả đề". Bỏ trống nếu bắt buộc chọn. */
  emptyLabel?: string;
  style?: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value) ?? null;
  const filtered = useMemo(
    () => options.filter((o) => matchesSearch(`${o.label} ${o.hint ?? ""}`, query)),
    [options, query]
  );
  const rows: SearchOption[] = [
    ...(emptyLabel !== undefined && matchesSearch(emptyLabel, query)
      ? [{ value: "", label: emptyLabel }]
      : []),
    ...filtered,
  ];

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={wrapRef} style={{ position: "relative", minWidth: 260, flex: 1, ...style }}>
      <input
        className="input"
        value={open ? query : selected ? selected.label : emptyLabel ?? ""}
        placeholder={placeholder}
        onFocus={() => { setOpen(true); setQuery(""); setHighlight(0); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setHighlight(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHighlight((h) => Math.min(h + 1, rows.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); const r = rows[highlight] ?? rows[0]; if (r) pick(r.value); }
          else if (e.key === "Escape") { setOpen(false); setQuery(""); }
        }}
      />
      {open && (
        <div
          style={{
            position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 60,
            background: "#fff", border: "1.5px solid #cbd5e1", borderRadius: 12,
            boxShadow: "0 16px 40px -12px rgba(15,23,42,0.35)",
            maxHeight: 320, overflowY: "auto", padding: 4,
          }}
        >
          <div className="muted" style={{ fontSize: "0.8rem", padding: "0.3rem 0.6rem" }}>
            {rows.length} kết quả — gõ không dấu cũng tìm được
          </div>
          {rows.length === 0 && (
            <div style={{ padding: "0.6rem" }}>Không tìm thấy đề nào khớp “{query}”.</div>
          )}
          {rows.map((o, i) => (
            <button
              key={o.value || "__empty"}
              type="button"
              onMouseEnter={() => setHighlight(i)}
              onClick={() => pick(o.value)}
              style={{
                display: "block", width: "100%", textAlign: "left", border: "none",
                background: i === highlight ? "#eef2ff" : o.value === value ? "#f0fdf4" : "transparent",
                borderRadius: 8, padding: "0.5rem 0.6rem", cursor: "pointer",
                fontFamily: "inherit", fontSize: "0.94rem",
              }}
            >
              {o.value === value ? "✓ " : ""}{o.label}
              {o.hint && <span className="muted"> — {o.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
