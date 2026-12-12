"use client";

import katex from "katex";
import { memo, useMemo } from "react";
import { splitTikzSegments } from "@/lib/tikz-plot";
import { TikzFigure } from "./TikzFigure";

export const Katex = memo(function Katex({
  math,
  block = false,
}: {
  math: string;
  block?: boolean;
}) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(math, {
        displayMode: block,
        throwOnError: false,
      });
    } catch {
      return math;
    }
  }, [math, block]);
  if (block) {
    return <div dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
});

/**
 * Render văn bản có công thức $...$ / $$...$$ lẫn trong chữ và khối mã
 * ```tikz ... ``` (hiển thị thành hình vẽ thật qua TikzFigure).
 * Khối TikZ được tách TRƯỚC khi tách công thức $...$, vì mã TikZ có thể
 * chứa $...$ trong nhãn điểm (vd $(-1;3)$) — không được đưa vào KaTeX.
 */
export const MathText = memo(function MathText({ text }: { text: string }) {
  const parts = useMemo(() => {
    const out: {
      key: number;
      kind: "text" | "math" | "block" | "tikz" | "image";
      value: string;
    }[] = [];
    let i = 0;
    for (const seg of splitTikzSegments(text)) {
      if (seg.kind === "tikz" || seg.kind === "image") {
        out.push({ key: i++, kind: seg.kind, value: seg.value });
        continue;
      }
      const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(seg.value)) !== null) {
        if (m.index > last) {
          out.push({ key: i++, kind: "text", value: seg.value.slice(last, m.index) });
        }
        if (m[1] !== undefined) {
          out.push({ key: i++, kind: "block", value: m[1] });
        } else {
          out.push({ key: i++, kind: "math", value: m[2] });
        }
        last = m.index + m[0].length;
      }
      if (last < seg.value.length) {
        out.push({ key: i++, kind: "text", value: seg.value.slice(last) });
      }
    }
    return out;
  }, [text]);
  return (
    <>
      {parts.map((p) =>
        p.kind === "tikz" ? (
          <TikzFigure key={p.key} code={p.value} />
        ) : p.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={p.key}
            src={p.value}
            alt="Hình vẽ"
            loading="lazy"
            decoding="async"
            style={{
              display: "block",
              margin: "10px auto",
              maxWidth: "min(560px, 100%)",
              height: "auto",
              background: "#fff",
              borderRadius: 8,
            }}
          />
        ) : p.kind === "text" ? (
          <span key={p.key}>{p.value}</span>
        ) : (
          <Katex key={p.key} math={p.value} block={p.kind === "block"} />
        )
      )}
    </>
  );
});
