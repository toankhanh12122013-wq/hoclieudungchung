// Vẽ hình TikZ trong kết quả đề thi — các hàm thuần (không dùng DOM),
// để test được bằng Node.
//
// Bối cảnh: AI sinh đề kèm mã TikZ trong khối ```tikz ... ``` chèn ngay
// trong nội dung câu hỏi. App phải hiển thị hình thật, không để câu hỏi
// nhắc "như hình bên dưới" mà không có hình.
//
// Hai tầng render (xem components/TikzFigure.tsx):
//  1. Đồ thị hàm số (trường hợp phổ biến nhất ở Toán 12): vẽ trực tiếp
//     thành SVG bằng hàm tikzPlotToSvg() dưới đây — offline, tức thì,
//     không cần mạng, không cần dịch vụ ngoài.
//  2. Hình TikZ khác (bảng biến thiên, hình học...): dùng TikZJax qua
//     iframe (buildTikzJaxSrcDoc) — render bằng TeX thật trong trình duyệt.
//     Nếu tải TikZJax thất bại thì hiển thị mã TikZ dạng text, không bao
//     giờ để trống hay crash.

export interface TikzSegment {
  kind: "text" | "tikz" | "image";
  value: string;
}

const FENCE_RE = /```[ \t]*tikz[ \t]*\n?([\s\S]*?)```/gi;
/** Ảnh gốc nhúng trong nội dung câu hỏi dạng markdown ![hình](data:image/png;base64,...)
 *  hoặc ![hình](https://...) — dùng hình cắt từ đề gốc thay cho vẽ lại TikZ. */
const IMAGE_RE =
  /!\[[^\]]*\]\((data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+|https?:\/\/[^\s)]+)\)/g;
const ENV_RE = /\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/g;

/**
 * Tách văn bản thành đoạn chữ thường và khối mã TikZ.
 * Nhận cả khối có hàng rào ```tikz ... ``` lẫn môi trường
 * \begin{tikzpicture}...\end{tikzpicture} viết trần.
 * Không tìm thấy khối nào thì trả về một đoạn text duy nhất.
 */
export function splitTikzSegments(text: string): TikzSegment[] {
  const out: TikzSegment[] = [];
  let last = 0;
  FENCE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FENCE_RE.exec(text)) !== null) {
    if (m.index > last) {
      pushBareEnvSegments(out, text.slice(last, m.index));
    }
    out.push({ kind: "tikz", value: m[1].trim() });
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    pushBareEnvSegments(out, text.slice(last));
  }
  return out.length > 0 ? out : [{ kind: "text", value: text }];
}

/** Tách tiếp môi trường tikzpicture viết trần + ảnh markdown trong đoạn chữ. */
function pushBareEnvSegments(out: TikzSegment[], chunk: string): void {
  IMAGE_RE.lastIndex = 0;
  let imgLast = 0;
  let im: RegExpExecArray | null;
  let sawImage = false;
  while ((im = IMAGE_RE.exec(chunk)) !== null) {
    sawImage = true;
    if (im.index > imgLast) pushBareEnvOnly(out, chunk.slice(imgLast, im.index));
    out.push({ kind: "image", value: im[1] });
    imgLast = im.index + im[0].length;
  }
  if (sawImage) {
    if (imgLast < chunk.length) pushBareEnvOnly(out, chunk.slice(imgLast));
    return;
  }
  pushBareEnvOnly(out, chunk);
}

function pushBareEnvOnly(out: TikzSegment[], chunk: string): void {
  if (!chunk) return;
  // AI đôi khi bọc cả môi trường trong $...$ / $$...$$ — gỡ dấu $ bao
  // ngoài để khối TikZ không bị đưa vào KaTeX (hiện mã thô).
  chunk = chunk.replace(
    /\$\$?\s*(\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\})\s*\$\$?/g,
    "$1"
  );
  ENV_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = ENV_RE.exec(chunk)) !== null) {
    if (m.index > last) {
      out.push({ kind: "text", value: chunk.slice(last, m.index) });
    }
    out.push({ kind: "tikz", value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < chunk.length) {
    out.push({ kind: "text", value: chunk.slice(last) });
  }
}

/** Bỏ comment % (không tính \% đã escape) trong mã TikZ. */
function stripComments(code: string): string {
  return code
    .split("\n")
    .map((line) => {
      let cut = -1;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === "%" && (i === 0 || line[i - 1] !== "\\")) {
          cut = i;
          break;
        }
      }
      return cut >= 0 ? line.slice(0, cut) : line;
    })
    .join("\n");
}

/** Bỏ wrapper \begin{tikzpicture}[...] ... \end{tikzpicture} nếu có. */
function stripTikzWrapper(code: string): string {
  return code
    .replace(/\\begin\{tikzpicture\}(?:\[[^\]]*\])?/g, "")
    .replace(/\\end\{tikzpicture\}/g, "");
}

function skipWs(s: string, i: number): number {
  while (i < s.length && /\s/.test(s[i])) i++;
  return i;
}

/** Đọc {...} cân bằng tại s[i] === '{'. Trả về nội dung + vị trí sau '}'. */
function readBraced(
  s: string,
  i: number
): { content: string; next: number } | null {
  if (s[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}") {
      depth--;
      if (depth === 0) {
        return { content: s.slice(i + 1, j), next: j + 1 };
      }
    }
  }
  return null;
}

/** Đọc [...] cân bằng tại s[i] === '['. */
function readBracketed(
  s: string,
  i: number
): { content: string; next: number } | null {
  if (s[i] !== "[") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "[") depth++;
    else if (s[j] === "]") {
      depth--;
      if (depth === 0) {
        return { content: s.slice(i + 1, j), next: j + 1 };
      }
    }
  }
  return null;
}

/** Đọc cặp tọa độ (...) tại s[i] === '(', tách ở dấu phẩy ngoài cùng. */
function readParenPair(
  s: string,
  i: number
): { first: string; second: string; next: number } | null {
  if (s[i] !== "(") return null;
  let dp = 0;
  let db = 0;
  let comma = -1;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "{") db++;
    else if (c === "}") db--;
    else if (c === "(") dp++;
    else if (c === ")") {
      dp--;
      if (dp === 0) {
        if (comma === -1) return null;
        return {
          first: s.slice(i + 1, comma),
          second: s.slice(comma + 1, j),
          next: j + 1,
        };
      }
    } else if (c === "," && dp === 1 && db === 0 && comma === -1) {
      comma = j;
    }
  }
  return null;
}

/** Bỏ một lớp ngoặc { } ngoài cùng nếu nó bao trọn chuỗi. */
function stripOuterBraces(s: string): string {
  const t = s.trim();
  if (!t.startsWith("{")) return t;
  const r = readBraced(t, 0);
  if (r && r.next === t.length) return stripOuterBraces(r.content);
  return t;
}

function parseDomain(
  opts: string
): [number, number] | null {
  const m = /domain\s*=\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)/.exec(opts);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? [a, b] : null;
}

function parseAxisOptions(
  body: string
): { xmin?: number; xmax?: number; ymin?: number; ymax?: number; domain?: [number, number] } {
  const out: {
    xmin?: number;
    xmax?: number;
    ymin?: number;
    ymax?: number;
    domain?: [number, number];
  } = {};
  const m = /\\begin\{axis\}\s*\[/.exec(body);
  if (!m) return out;
  const r = readBracketed(body, m.index + m[0].length - 1);
  if (!r) return out;
  const opts = r.content;
  for (const key of ["xmin", "xmax", "ymin", "ymax"] as const) {
    const km = new RegExp(key + "\\s*=\\s*(-?[\\d.]+)").exec(opts);
    if (km) {
      const v = Number(km[1]);
      if (Number.isFinite(v)) out[key] = v;
    }
  }
  const d = parseDomain(opts);
  if (d) out.domain = d;
  return out;
}

interface RawPlot {
  expr: string;
  domain: [number, number] | null;
}

/** Tìm các lệnh vẽ đồ thị: \draw ... plot (\x, {expr}) và \addplot {expr}. */
function extractPlots(body: string): RawPlot[] {
  const out: RawPlot[] = [];
  const cmdRe = /\\(draw|addplot)\b/g;
  let m: RegExpExecArray | null;
  while ((m = cmdRe.exec(body)) !== null) {
    let i = skipWs(body, m.index + m[0].length);
    let opts = "";
    if (body[i] === "[") {
      const r = readBracketed(body, i);
      if (!r) continue;
      opts = r.content;
      i = skipWs(body, r.next);
    }
    if (m[1] === "addplot") {
      if (body[i] !== "{") continue;
      const r = readBraced(body, i);
      if (!r) continue;
      const domain =
        parseDomain(opts) ??
        parseAxisOptions(body).domain ??
        (() => {
          const ax = parseAxisOptions(body);
          return ax.xmin !== undefined && ax.xmax !== undefined
            ? ([ax.xmin, ax.xmax] as [number, number])
            : null;
        })();
      out.push({ expr: r.content, domain });
      continue;
    }
    // \draw ... plot ...
    if (body.slice(i, i + 4) !== "plot") continue;
    i = skipWs(body, i + 4);
    if (body[i] === "[") {
      const r = readBracketed(body, i);
      if (!r) continue;
      opts += " " + r.content;
      i = skipWs(body, r.next);
    }
    if (body[i] !== "(") continue;
    const pair = readParenPair(body, i);
    if (!pair) continue;
    const first = pair.first.trim();
    // Chỉ vẽ đồ thị hàm y = f(x): tọa độ đầu phải là \x (hoặc x).
    // Các plot tham số (sin, cos) hay điểm rời không thuộc dạng này.
    if (first !== "\\x" && first !== "x") continue;
    const domain =
      parseDomain(opts) ??
      parseAxisOptions(body).domain ??
      null;
    out.push({ expr: stripOuterBraces(pair.second), domain });
  }
  return out;
}

/** Thay \frac{A}{B} đầu tiên tìm được bằng ((A)/(B)). */
function replaceOneFrac(s: string): string | null {
  const idx = s.indexOf("\\frac");
  if (idx === -1) return s;
  let i = skipWs(s, idx + 5);
  const a = readBraced(s, i);
  if (!a) return null;
  i = skipWs(s, a.next);
  const b = readBraced(s, i);
  if (!b) return null;
  return s.slice(0, idx) + "((" + a.content + ")/(" + b.content + "))" + s.slice(b.next);
}

/** Thay \sqrt[n]{A} hoặc \sqrt{A} đầu tiên tìm được. */
function replaceOneSqrt(s: string): string | null {
  const idx = s.indexOf("\\sqrt");
  if (idx === -1) return s;
  let i = skipWs(s, idx + 5);
  let root: string | null = null;
  if (s[i] === "[") {
    const r = readBracketed(s, i);
    if (!r) return null;
    root = r.content;
    i = skipWs(s, r.next);
  }
  const a = readBraced(s, i);
  if (!a) return null;
  const repl = root
    ? "Math.pow((" + a.content + "),1/(" + root + "))"
    : "Math.sqrt((" + a.content + "))";
  return s.slice(0, idx) + repl + s.slice(a.next);
}

type Tok = { t: "num" | "id" | "op" | "lp" | "rp" | "comma"; v: string };

const ALLOWED_IDS = new Set([
  "x",
  "Math.sin",
  "Math.cos",
  "Math.tan",
  "Math.arcsin",
  "Math.arccos",
  "Math.arctan",
  "Math.log",
  "Math.log10",
  "Math.exp",
  "Math.sqrt",
  "Math.pow",
  "Math.abs",
  "Math.PI",
  "Math.E",
]);

const FN_IDS = new Set([
  "Math.sin",
  "Math.cos",
  "Math.tan",
  "Math.arcsin",
  "Math.arccos",
  "Math.arctan",
  "Math.log",
  "Math.log10",
  "Math.exp",
  "Math.sqrt",
  "Math.pow",
  "Math.abs",
]);

function tokenize(s: string): Tok[] | null {
  const toks: Tok[] = [];
  const re = /\s*(\d+\.?\d*|\.\d+|[A-Za-z_][A-Za-z0-9_.]*|\*\*|[+\-*/(),])/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m || m.index !== i) {
      // Khoảng trắng thừa ở cuối hoặc ký tự lạ -> thất bại.
      if (/^\s+$/.test(s.slice(i))) break;
      return null;
    }
    const v = m[1];
    if (/^\d/.test(v) || v.startsWith(".")) toks.push({ t: "num", v });
    else if (/^[A-Za-z_]/.test(v)) toks.push({ t: "id", v });
    else if (v === "(") toks.push({ t: "lp", v });
    else if (v === ")") toks.push({ t: "rp", v });
    else if (v === ",") toks.push({ t: "comma", v });
    else toks.push({ t: "op", v });
    i = re.lastIndex;
  }
  return toks;
}

/**
 * Chuyển biểu thức TikZ (vd \x^3 - 3*\x + 1, \frac{1}{x-1}, \sqrt{x+2})
 * thành biểu thức JavaScript an toàn, hoặc null nếu không chuyển được.
 * Chỉ cho phép số, x, toán tử và hàm Math.* trong danh sách cho phép.
 * (Export để test trực tiếp; TikzFigure chỉ dùng qua parseTikzPlot.)
 */
export function tikzExprToJs(raw: string): string | null {
  return convertExpr(raw);
}

function convertExpr(raw: string): string | null {
  let s = stripOuterBraces(raw.trim());
  // Hàm trần kiểu TikZ (pgf chấp nhận sqrt(x), abs(x) không cần gạch
  // chéo). Chuyển TRƯỚC vòng \frac/\sqrt — và chặn đứng trước bằng
  // (?<![\w.\\]) để không chạm vào Math.sqrt( đã tạo ra ở vòng sau
  // (lỗi cũ: Math.sqrt( bị biến thành Math.Math.sqrt().
  s = s.replace(/(?<![\w.\\])abs\s*\(/g, "Math.abs(");
  s = s.replace(/(?<![\w.\\])sqrt\s*\(/g, "Math.sqrt(");
  for (let iter = 0; iter < 12; iter++) {
    const fi = s.indexOf("\\frac");
    const si = s.indexOf("\\sqrt");
    if (fi === -1 && si === -1) break;
    let next: string | null;
    if (fi !== -1 && (si === -1 || fi < si)) next = replaceOneFrac(s);
    else next = replaceOneSqrt(s);
    if (next === null) return null;
    s = next;
  }
  if (s.includes("\\frac") || s.includes("\\sqrt")) return null;

  s = s.replace(/\\ln\b/g, "Math.log");
  s = s.replace(/\\log\b/g, "Math.log10");
  s = s.replace(/\\(arcsin|arccos|arctan|sin|cos|tan|exp)\b/g, "Math.$1");
  s = s.replace(/\\pi\b/g, "(Math.PI)");
  s = s.replace(/\\left\s*\(/g, "(").replace(/\\right\s*\)/g, ")");
  s = s.replace(/\\left\s*\|/g, "(").replace(/\\right\s*\|/g, ")");
  s = s.replace(/\\cdot/g, "*").replace(/\\div/g, "/");
  s = s.replace(/\\x\b/g, "x");
  s = s.replace(/\be\b/g, "(Math.E)");
  s = s.replace(/\^/g, "**");
  s = s.replace(/\{/g, "(").replace(/\}/g, ")");
  s = s.replace(/\\[,;!]/g, "");
  s = s.replace(/\\%/g, "%");
  // Lệnh lạ còn sót (vd \unknowncmd) -> không chuyển được.
  if (/\\[a-zA-Z]/.test(s)) return null;

  const toks = tokenize(s);
  if (!toks || toks.length === 0) return null;
  for (const tk of toks) {
    if (tk.t === "id" && !ALLOWED_IDS.has(tk.v)) return null;
  }
  // Chèn nhân ẩn: 2x -> 2*x, (x+1)(x-1) -> (x+1)*(x-1), 3\sin(x) -> 3*Math.sin(x).
  // Không chèn sau tên hàm (Math.sin( không thành Math.sin*( ).
  const parts: string[] = [];
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k];
    if (k > 0) {
      const prev = toks[k - 1];
      const needStar =
        (prev.t === "num" || prev.t === "rp" || prev.t === "id") &&
        (tk.t === "num" || tk.t === "id" || tk.t === "lp") &&
        !(prev.t === "id" && FN_IDS.has(prev.v) && tk.t === "lp");
      if (needStar) parts.push("*");
    }
    parts.push(tk.v);
  }
  return parts.join("");
}

function makeFn(js: string): ((x: number) => number) | null {
  try {
    const f = new Function("x", '"use strict"; return (' + js + ");") as (
      x: number
    ) => number;
    for (const t of [0, 0.5, 1, -1, 2]) {
      const v = f(t);
      if (typeof v !== "number") return null;
    }
    return f;
  } catch {
    return null;
  }
}

export interface TikzPlotPoint {
  x: number;
  y: number;
  label?: string;
  pos?: "above" | "below" | "left" | "right";
}

export interface TikzPlotSpec {
  plots: { fn: (x: number) => number; domain: [number, number] }[];
  view: { xmin: number; xmax: number; ymin: number; ymax: number };
  points: TikzPlotPoint[];
}

function cleanLabel(raw: string): string {
  let s = raw.replace(/\$/g, "").trim();
  s = s.replace(/\\left\s*\(/g, "(").replace(/\\right\s*\)/g, ")");
  s = s.replace(/\\text\{([^}]*)\}/g, "$1");
  s = s.replace(/\\[a-zA-Z]+/g, "");
  return s.trim();
}

function posFromOpts(opts: string | undefined): TikzPlotPoint["pos"] {
  if (!opts) return undefined;
  if (/\babove\b/.test(opts)) return "above";
  if (/\bbelow\b/.test(opts)) return "below";
  if (/\bleft\b/.test(opts)) return "left";
  if (/\bright\b/.test(opts)) return "right";
  return undefined;
}

/** Lấy các điểm đánh dấu: \fill (x,y) circle ... node[..]{label}, \node at (x,y){label}. */
function extractPoints(body: string): TikzPlotPoint[] {
  const out: TikzPlotPoint[] = [];
  const seen = new Set<string>();
  const num = "(-?[\\d.]+)";
  const coord = "\\(\\s*" + num + "\\s*[,;]\\s*" + num + "\\s*\\)";
  const push = (x: number, y: number, label?: string, pos?: TikzPlotPoint["pos"]) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const key = x + "," + y + "," + (label ?? "");
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x, y, label, pos });
  };
  let m: RegExpExecArray | null;
  // Phần "node[..]{nhãn}" sau lệnh vẽ: tùy chọn [..] có thể vắng.
  const NODE_PART = "node\\s*(?:\\[([^\\]]*)\\])?\\s*\\{([^}]*)\\}";
  // Lưu ý: nhóm node(...) là TÙY CHỌN nên không được đặt sau một
  // lượng từ * (lazy hay tham lam đều khiến regex bỏ qua luôn phần
  // nhãn). Dùng lựa chọn: thử khớp có-nhãn trước, không có thì thôi.
  const fillRe = new RegExp(
    "\\\\fill(?:draw)?\\s*(?:\\[[^\\]]*\\])?\\s*" +
      coord +
      "\\s*circle(?:[^;]*?" +
      NODE_PART +
      "|[^;]*)",
    "g"
  );
  while ((m = fillRe.exec(body)) !== null) {
    push(Number(m[1]), Number(m[2]), m[4] ? cleanLabel(m[4]) : undefined, posFromOpts(m[3]));
  }
  const nodeRe = new RegExp(
    "\\\\node\\s*(?:\\[([^\\]]*)\\])?\\s*at\\s*" + coord + "\\s*\\{([^}]*)\\}",
    "g"
  );
  while ((m = nodeRe.exec(body)) !== null) {
    push(Number(m[2]), Number(m[3]), m[4] ? cleanLabel(m[4]) : undefined, posFromOpts(m[1]));
  }
  const drawNodeRe = new RegExp(
    "\\\\draw\\s*(?:\\[[^\\]]*\\])?\\s*" + coord + "\\s*" + NODE_PART,
    "g"
  );
  while ((m = drawNodeRe.exec(body)) !== null) {
    push(Number(m[1]), Number(m[2]), m[4] ? cleanLabel(m[4]) : undefined, posFromOpts(m[3]));
  }
  return out;
}

/**
 * Phân tích mã TikZ thành đặc tả đồ thị hàm số, hoặc null nếu mã không
 * phải đồ thị hàm y = f(x) vẽ bằng plot/addplot (vd bảng biến thiên,
 * hình học, mã lỗi). Null nghĩa là tầng TikZJax/code-text sẽ xử lý.
 */
export function parseTikzPlot(code: string): TikzPlotSpec | null {
  const body = stripTikzWrapper(stripComments(code));
  const rawPlots = extractPlots(body);
  if (rawPlots.length === 0) return null;

  const plots: TikzPlotSpec["plots"] = [];
  for (const p of rawPlots) {
    const js = convertExpr(p.expr);
    if (js === null) return null;
    const fn = makeFn(js);
    if (!fn) return null;
    plots.push({ fn, domain: p.domain ?? [-5, 5] });
  }

  const ax = parseAxisOptions(body);
  let xmin = ax.xmin;
  let xmax = ax.xmax;
  let ymin = ax.ymin;
  let ymax = ax.ymax;

  if (xmin === undefined || xmax === undefined) {
    const mx = /\\draw\[[^\]]*(?:->|<->|<-)[^\]]*\]\s*\(\s*(-?[\d.]+)\s*,\s*0\s*\)\s*--\s*\(\s*(-?[\d.]+)\s*,\s*0\s*\)/.exec(body);
    if (mx) {
      xmin = xmin ?? Number(mx[1]);
      xmax = xmax ?? Number(mx[2]);
    }
  }
  if (ymin === undefined || ymax === undefined) {
    const my = /\\draw\[[^\]]*(?:->|<->|<-)[^\]]*\]\s*\(\s*0\s*,\s*(-?[\d.]+)\s*\)\s*--\s*\(\s*0\s*,\s*(-?[\d.]+)\s*\)/.exec(body);
    if (my) {
      ymin = ymin ?? Number(my[1]);
      ymax = ymax ?? Number(my[2]);
    }
  }
  if (xmin === undefined || xmax === undefined) {
    xmin = Math.min(...plots.map((p) => p.domain[0]));
    xmax = Math.max(...plots.map((p) => p.domain[1]));
  }
  if (!(xmax > xmin)) return null;

  if (ymin === undefined || ymax === undefined) {
    const ys: number[] = [];
    for (const p of plots) {
      for (let k = 0; k <= 200; k++) {
        const x = p.domain[0] + ((p.domain[1] - p.domain[0]) * k) / 200;
        const y = p.fn(x);
        if (Number.isFinite(y)) ys.push(y);
      }
    }
    if (ys.length === 0) return null;
    ys.sort((a, b) => a - b);
    const lo = ys[Math.floor(ys.length * 0.02)];
    const hi = ys[Math.max(0, Math.ceil(ys.length * 0.98) - 1)];
    const pad = (hi - lo) * 0.15 || 1;
    if (ymin === undefined) ymin = lo - pad;
    if (ymax === undefined) ymax = hi + pad;
  }
  if (!(ymax > ymin)) return null;

  return {
    plots,
    view: { xmin, xmax, ymin, ymax },
    points: extractPoints(body),
  };
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Họ font cho mọi nhãn chữ trong SVG hình vẽ. Trên Vercel không có
 *  font hệ thống nên nhãn thành ô vuông khi xuất PNG — lib/figure-font.ts
 *  đăng ký bản subset DejaVu Sans này với fontconfig trước khi sharp
 *  render; trên web, trình duyệt tự có font dự phòng. */
export const FIGURE_FONT_FAMILY = "DejaVu Sans, Arial, sans-serif";

function niceStep(range: number): number {
  const raw = range / 8;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * pow;
}

function fmtNum(v: number): string {
  const r = Math.round(v * 100) / 100;
  // Dấu trừ dài (U+2212) cho đẹp; DejaVu Sans/Arial đều có glyph này.
  return Object.is(r, -0) ? "0" : String(r).replace("-", "−");
}

/**
 * Vẽ đồ thị hàm số từ mã TikZ thành chuỗi SVG, hoặc null nếu mã không
 * phải đồ thị hàm số vẽ được (khi đó caller dùng TikZJax hoặc hiện mã).
 */
export function tikzPlotToSvg(code: string): string | null {
  const spec = parseTikzPlot(code);
  if (!spec) return null;
  const { view } = spec;
  const W = 600;
  const H = 380;
  const ML = 48;
  const MR = 18;
  const MT = 18;
  const MB = 38;
  const pw = W - ML - MR;
  const ph = H - MT - MB;
  const X = (x: number) => ML + ((x - view.xmin) / (view.xmax - view.xmin)) * pw;
  const Y = (y: number) => MT + ((view.ymax - y) / (view.ymax - view.ymin)) * ph;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="600" height="380" role="img" aria-label="Đồ thị hàm số">`
  );
  parts.push(`<defs><clipPath id="plotclip"><rect x="${ML}" y="${MT}" width="${pw}" height="${ph}"/></clipPath>`);
  parts.push(`<marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#111827"/></marker></defs>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);

  // Phong cách sách giáo khoa: KHÔNG kẻ lưới; chỉ vạch chia nhỏ trên
  // hai trục + nhãn số. Vạch/nhãn đặt theo trục thật (nếu trục nằm
  // trong khung) thay vì mép khung hình.
  const stepX = niceStep(view.xmax - view.xmin);
  const stepY = niceStep(view.ymax - view.ymin);
  const axisY = Math.min(Math.max(Y(0), MT), MT + ph);
  const axisX = Math.min(Math.max(X(0), ML), ML + pw);
  for (let gx = Math.ceil(view.xmin / stepX) * stepX; gx <= view.xmax + 1e-9; gx += stepX) {
    const px = X(gx);
    if (Math.abs(gx) > 1e-9) {
      parts.push(`<line x1="${px.toFixed(1)}" y1="${(axisY - 4).toFixed(1)}" x2="${px.toFixed(1)}" y2="${(axisY + 4).toFixed(1)}" stroke="#111827" stroke-width="1.2"/>`);
    }
    if (Math.abs(gx) > 1e-9) {
      parts.push(`<text x="${px.toFixed(1)}" y="${(axisY + 19).toFixed(1)}" font-family="${FIGURE_FONT_FAMILY}" font-size="13" fill="#111827" text-anchor="middle">${fmtNum(gx)}</text>`);
    }
  }
  for (let gy = Math.ceil(view.ymin / stepY) * stepY; gy <= view.ymax + 1e-9; gy += stepY) {
    const py = Y(gy);
    if (Math.abs(gy) > 1e-9) {
      parts.push(`<line x1="${(axisX - 4).toFixed(1)}" y1="${py.toFixed(1)}" x2="${(axisX + 4).toFixed(1)}" y2="${py.toFixed(1)}" stroke="#111827" stroke-width="1.2"/>`);
      parts.push(`<text x="${(axisX - 8).toFixed(1)}" y="${(py + 4).toFixed(1)}" font-family="${FIGURE_FONT_FAMILY}" font-size="13" fill="#111827" text-anchor="end">${fmtNum(gy)}</text>`);
    }
  }

  // Trục tọa độ đen, đầu mũi tên (chỉ vẽ phần trong khung hình).
  parts.push(`<line x1="${ML}" y1="${axisY.toFixed(1)}" x2="${ML + pw}" y2="${axisY.toFixed(1)}" stroke="#111827" stroke-width="1.6" marker-end="url(#arr)"/>`);
  parts.push(`<line x1="${axisX.toFixed(1)}" y1="${MT + ph}" x2="${axisX.toFixed(1)}" y2="${MT}" stroke="#111827" stroke-width="1.6" marker-end="url(#arr)"/>`);
  parts.push(`<text x="${ML + pw - 16}" y="${(axisY - 9).toFixed(1)}" font-family="${FIGURE_FONT_FAMILY}" font-size="16" font-style="italic" fill="#111827" text-anchor="end">x</text>`);
  parts.push(`<text x="${(axisX + 9).toFixed(1)}" y="${MT + 13}" font-family="${FIGURE_FONT_FAMILY}" font-size="16" font-style="italic" fill="#111827">y</text>`);
  parts.push(`<text x="${(axisX - 8).toFixed(1)}" y="${(axisY + 19).toFixed(1)}" font-family="${FIGURE_FONT_FAMILY}" font-size="13" fill="#111827" text-anchor="end">O</text>`);

  // Đường cong: lấy mẫu dày; ngắt đường khi gặp điểm gián đoạn
  // (không hữu hạn hoặc nhảy vọt — tiệm cận đứng của hàm phân thức).
  spec.plots.forEach((p, pi) => {
    // Đường cong đen nét liền như sách giáo khoa (kể cả hàm phân thức
    // vẽ thành hai nhánh hai lệnh plot — vẫn cùng một đồ thị).
    const color = "#111827";
    const dash = "";
    let d = "";
    let pen = false;
    let prevPy = 0;
    const N = 260;
    for (let k = 0; k <= N; k++) {
      const x = p.domain[0] + ((p.domain[1] - p.domain[0]) * k) / N;
      const y = p.fn(x);
      if (!Number.isFinite(y)) {
        pen = false;
        continue;
      }
      const px = X(x);
      const py = Y(y);
      if (pen && Math.abs(py - prevPy) > 0.45 * ph) {
        pen = false;
      }
      if (!pen) {
        d += `M${px.toFixed(1)},${py.toFixed(1)}`;
        pen = true;
      } else {
        d += ` L${px.toFixed(1)},${py.toFixed(1)}`;
      }
      prevPy = py;
    }
    if (d) {
      parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"${dash} clip-path="url(#plotclip)"/>`);
    }
  });

  // Điểm đánh dấu + nhãn.
  for (const pt of spec.points) {
    if (
      pt.x < view.xmin - 0.02 * (view.xmax - view.xmin) ||
      pt.x > view.xmax + 0.02 * (view.xmax - view.xmin) ||
      pt.y < view.ymin - 0.02 * (view.ymax - view.ymin) ||
      pt.y > view.ymax + 0.02 * (view.ymax - view.ymin)
    ) {
      continue;
    }
    const px = X(pt.x);
    const py = Y(pt.y);
    parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="#111827" stroke="#ffffff" stroke-width="1.2"/>`);
    if (pt.label) {
      const label = escapeXml(pt.label);
      let lx = px;
      let ly = py;
      let anchor = "middle";
      if (pt.pos === "above") ly = py - 10;
      else if (pt.pos === "below") ly = py + 20;
      else if (pt.pos === "left") {
        lx = px - 9;
        anchor = "end";
        ly = py + 4;
      } else if (pt.pos === "right") {
        lx = px + 9;
        anchor = "start";
        ly = py + 4;
      } else {
        ly = py - 10;
      }
      parts.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-family="${FIGURE_FONT_FAMILY}" font-size="14" fill="#1f2937" text-anchor="${anchor}">${label}</text>`);
    }
  }

  parts.push("</svg>");
  return parts.join("");
}

/**
 * Tạo tài liệu HTML cho iframe render TikZ bằng TikZJax (TeX thật chạy
 * bằng WebAssembly trong trình duyệt). Trả về null nếu mã chứa chuỗi
 * `</script` (không nhúng an toàn được) — khi đó caller hiện mã text.
 *
 * TikZJax chỉ xử lý các thẻ <script type="text/tikz"> có mặt lúc trang
 * tải (window.onload, không có MutationObserver), nên mỗi hình dùng một
 * iframe riêng với tài liệu tĩnh của nó. Iframe tự báo chiều cao thật
 * của SVG về component cha bằng postMessage, quá 25 giây không xong
 * thì báo failed để cha hiện mã TikZ dạng text.
 */
export function buildTikzJaxSrcDoc(code: string, figureId: string): string | null {
  if (/<\/script/i.test(code)) return null;
  const safeId = figureId.replace(/[^a-zA-Z0-9]/g, "");
  // TikZJax chỉ bọc mã trong \begin{document}, KHÔNG tự thêm môi trường
  // tikzpicture — mã trần kiểu "\draw ..." (AI hay trả vậy trong khối
  // ```tikz) sẽ lỗi TeX và không ra hình. Tự bọc nếu thiếu môi trường.
  let tikzCode = code.trim();
  if (!/\\begin\{tikzpicture\}/.test(tikzCode)) {
    tikzCode = `\\begin{tikzpicture}\n${tikzCode}\n\\end{tikzpicture}`;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<link rel="stylesheet" type="text/css" href="https://tikzjax.com/v1/fonts.css">` +
    `<style>body{margin:0;padding:8px;font-family:sans-serif}svg{max-width:100%;height:auto;display:block;margin:0 auto}.loading{color:#6b7280;font-size:14px;text-align:center;padding:24px 0}</style>` +
    `</head><body>` +
    `<div id="loading" class="loading">Đang vẽ hình…</div>` +
    `<script type="text/tikz">\n${tikzCode}\n</script>` +
    `<script src="https://tikzjax.com/v1/tikzjax.js"></script>` +
    `<script>(function(){var id="${safeId}";var start=Date.now();` +
    `function done(){var svg=document.querySelector('svg');if(!svg)return false;` +
    `var l=document.getElementById('loading');if(l)l.remove();` +
    `var h=Math.ceil(svg.getBoundingClientRect().height)+16;` +
    `parent.postMessage({type:'tikzjax',id:id,status:'done',height:h},'*');return true;}` +
    `var t=setInterval(function(){if(done()){clearInterval(t);return;}` +
    `if(Date.now()-start>25000){clearInterval(t);parent.postMessage({type:'tikzjax',id:id,status:'failed'},'*');}},500);})();</script>` +
    `</body></html>`;
}

// ---------------------------------------------------------------------------
// Tầng vẽ đơn giản (offline): bảng biến thiên / bảng xét dấu và hình học
// cơ bản viết bằng \draw rectangle, \draw --, \draw[->], \node at,
// \fill circle. Vẽ trực tiếp thành SVG — không cần TikZJax (tải ~11 MB
// lần đầu, có thể bị mạng trường chặn). Mã có lệnh ngoài tập này thì
// trả null để tầng TikZJax xử lý tiếp.
// ---------------------------------------------------------------------------

type NodePos =
  | "above" | "below" | "left" | "right"
  | "above left" | "above right" | "below left" | "below right";

interface SimpleNode {
  x: number;
  y: number;
  text: string;
  pos?: NodePos;
}
interface SimpleLine {
  pts: [number, number][];
  arrowStart: boolean;
  arrowEnd: boolean;
  thick: boolean;
  dashed: boolean;
  fill: boolean;
  smooth?: boolean;
}
interface SimpleRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thick: boolean;
}
interface SimpleCircle {
  x: number;
  y: number;
  r: number;
  fill: boolean;
  dashed: boolean;
  thick: boolean;
}
interface SimpleEllipse {
  x: number;
  y: number;
  rx: number;
  ry: number;
  fill: boolean;
  dashed: boolean;
  thick: boolean;
}
interface SimpleFigure {
  nodes: SimpleNode[];
  lines: SimpleLine[];
  rects: SimpleRect[];
  circles: SimpleCircle[];
  ellipses: SimpleEllipse[];
}

/** Vị trí nhãn node, kể cả chéo (above left, below right...) — hình học
 *  không gian (hình hộp, lăng trụ) dùng rất nhiều. */
function nodePosFromOpts(opts: string | undefined): NodePos | undefined {
  if (!opts) return undefined;
  const above = /\babove\b/.test(opts);
  const below = /\bbelow\b/.test(opts);
  const left = /\bleft\b/.test(opts);
  const right = /\bright\b/.test(opts);
  if (above && left) return "above left";
  if (above && right) return "above right";
  if (below && left) return "below left";
  if (below && right) return "below right";
  if (above) return "above";
  if (below) return "below";
  if (left) return "left";
  if (right) return "right";
  return undefined;
}
const COORD_RE = /\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)/g;

/** Chuyển nhãn node TikZ ($...$ đơn giản) thành chữ Unicode hiển thị được.
 *  Trả null nếu nhãn chứa công thức phức tạp (\frac, \sqrt, vectơ...). */
function nodeTextToPlain(raw: string): string | null {
  let s = raw.trim();
  if (/\\(frac|dfrac|sqrt|sum|int|lim|begin|end)\b/.test(s)) {
    return null;
  }
  s = s.replace(/\$/g, "");
  // Vectơ: \vec{F} -> F⃗ (mũi tên tổ hợp), \overrightarrow{AB} -> AB⃗.
  s = s.replace(/\\(?:vec|overrightarrow)\s*\{([^{}]*)\}/g, "$1\u20D7");
  s = s.replace(/\\vec\s*([a-zA-Z])/g, "$1\u20D7");
  const greek: Record<string, string> = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε",
    theta: "θ", lambda: "λ", mu: "μ", pi: "π", sigma: "σ", phi: "φ",
    omega: "ω", infty: "∞", pm: "±", mp: "∓", leq: "≤", geq: "≥",
    neq: "≠", approx: "≈", cdot: "·", times: "×", div: "÷",
    rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", in: "∈",
    nearrow: "↗", searrow: "↘", nwarrow: "↖", swarrow: "↙",
    uparrow: "↑", downarrow: "↓", to: "→", sim: "~", ge: "≥", le: "≤",
    ne: "≠", cdotp: "·", ell: "ℓ", Re: "ℜ", Im: "ℑ",
    subset: "⊂", cup: "∪", cap: "∩", emptyset: "∅", perp: "⊥",
    parallel: "∥", angle: "∠", triangle: "△", degree: "°",
  };
  s = s.replace(/\\([a-zA-Z]+)/g, (m, name: string) =>
    name in greek ? greek[name] : m
  );
  if (/\\[a-zA-Z]/.test(s)) return null;
  // Mũ/chỉ số đơn giản: x^2 -> x², x_1 -> x₁, x^{10} -> x¹⁰.
  const sup: Record<string, string> = {
    "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
    "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
    "+": "⁺", "-": "⁻", n: "ⁿ", x: "ˣ",
  };
  const sub: Record<string, string> = {
    "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
    "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
    "+": "₊", "-": "₋",
  };
  let ok = true;
  s = s.replace(/\^\{([^}]*)\}|\^(.)/g, (_m, braced: string, single: string) => {
    const body = braced ?? single ?? "";
    const mapped = [...body].map((c) => sup[c]).join("");
    if (mapped.length !== body.length) ok = false;
    return mapped;
  });
  s = s.replace(/_\{([^}]*)\}|_(.)/g, (_m, braced: string, single: string) => {
    const body = braced ?? single ?? "";
    const mapped = [...body].map((c) => sub[c]).join("");
    if (mapped.length !== body.length) ok = false;
    return mapped;
  });
  if (!ok) return null;
  s = s.replace(/\{|\}/g, "").replace(/\s+/g, " ").trim();
  return s;
}

/** Tách thân TikZ thành các lệnh kết thúc bằng ';' ở độ sâu ngoặc 0. */
function splitStatements(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of body) {
    if (ch === "{") depth++;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    if (ch === ";" && depth === 0) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function parseCoords(s: string): [number, number][] {
  const pts: [number, number][] = [];
  COORD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = COORD_RE.exec(s)) !== null) {
    pts.push([Number(m[1]), Number(m[2])]);
  }
  return pts;
}

/**
 * Phân tích mã TikZ thuộc tập lệnh đơn giản (bảng biến thiên, hình học
 * cơ bản kể cả hình không gian kiểu hình hộp/lăng trụ: \coordinate đặt
 * tên điểm, \draw nối điểm theo tên, cạnh khuất dashed, nhãn đỉnh).
 * Trả null nếu mã chứa lệnh ngoài tập này (plot, axis, arc, foreach...)
 * — khi đó tầng TikZJax sẽ xử lý.
 */
export function parseSimpleTikz(code: string): SimpleFigure | null {
  const body = stripTikzWrapper(stripComments(code));
  if (/\\(begin|addplot|foreach|clip|shade|pattern)\b/.test(body)) {
    return null;
  }
  const fig: SimpleFigure = {
    nodes: [], lines: [], rects: [], circles: [], ellipses: [],
  };
  const coords = new Map<string, [number, number]>();

  // Một điểm trong lệnh vẽ: (x,y) | (Tên) | ++(dx,dy) | +(dx,dy).
  // Trả điểm tuyệt đối + vị trí đọc tiếp, hoặc null nếu không hiểu.
  const readPoint = (
    s: string,
    i: number,
    prev: [number, number] | null
  ): { pt: [number, number]; next: number } | null => {
    let rel = false;
    if (s.startsWith("++", i)) { rel = true; i += 2; }
    else if (s[i] === "+") { rel = true; i += 1; }
    if (s[i] !== "(") return null;
    const close = s.indexOf(")", i);
    if (close === -1) return null;
    const inner = s.slice(i + 1, close).trim();
    const numM = /^(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)$/.exec(inner);
    if (numM) {
      const dx = Number(numM[1]);
      const dy = Number(numM[2]);
      if (rel) {
        if (!prev) return null;
        return { pt: [prev[0] + dx, prev[1] + dy], next: close + 1 };
      }
      return { pt: [dx, dy], next: close + 1 };
    }
    if (!rel && coords.has(inner)) {
      return { pt: coords.get(inner)!, next: close + 1 };
    }
    return null;
  };

  for (const rawStmt of splitStatements(body)) {
    const stmt = rawStmt.trim();
    if (!stmt) continue;

    // \coordinate[opts] (Tên) at (x,y) | at (TênKhác) | at ($(A)+(dx,dy)$)
    let m = /^\\coordinate\s*(?:\[[^\]]*\])?\s*\(([^)]+)\)\s*at\s*([\s\S]*)$/.exec(stmt);
    if (m) {
      const name = m[1].trim();
      const at = m[2].trim();
      const calcM = /^\(\s*\$\s*\(\s*([^)]+?)\s*\)\s*\+\s*\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)\s*\$\s*\)$/.exec(at);
      if (calcM && coords.has(calcM[1].trim())) {
        const base = coords.get(calcM[1].trim())!;
        coords.set(name, [base[0] + Number(calcM[2]), base[1] + Number(calcM[3])]);
        continue;
      }
      const rp = readPoint(at, 0, null);
      if (!rp || at.slice(rp.next).trim()) return null;
      coords.set(name, rp.pt);
      continue;
    }

    // \node[opts] (tên) at (x,y)|(Tên) {nhãn} | \node[opts] at ... {nhãn}
    // | \node[opts] (TênĐãĐặt) {nhãn}
    m = /^\\node\s*(?:\[([^\]]*)\])?\s*(?:\(([^)]+)\)\s*)?(?:at\s*(\([\s\S]*?\))\s*)?(?:\[([^\]]*)\])?\s*\{([\s\S]*)\}$/.exec(stmt);
    if (m) {
      const text = nodeTextToPlain(m[5]);
      if (text === null) return null;
      let pt: [number, number] | null = null;
      if (m[3]) {
        const rp = readPoint(m[3].trim(), 0, null);
        if (!rp) return null;
        pt = rp.pt;
      } else if (m[2] && coords.has(m[2].trim())) {
        pt = coords.get(m[2].trim())!;
      }
      if (!pt) return null;
      if (m[2]) coords.set(m[2].trim(), pt);
      fig.nodes.push({
        x: pt[0], y: pt[1], text,
        pos: nodePosFromOpts(m[1] ?? m[4]),
      });
      continue;
    }

    // \draw / \fill / \filldraw / \path[draw...]
    m = /^\\(draw|fill|filldraw|path)\s*(?:\[([^\]]*)\])?\s*([\s\S]*)$/.exec(stmt);
    if (!m) return null;
    const cmd = m[1];
    const opts = m[2] ?? "";
    let rest = m[3].trim();
    const thick = /\bthick\b/.test(opts);
    const dashed = /\bdashed\b|\bdotted\b/.test(opts);
    const arrowEnd = /->|<->/.test(opts);
    const arrowStart = /<-|<->/.test(opts);
    const wantFill = cmd === "fill" || cmd === "filldraw" || /\bfill\b/.test(opts);

    // Nhãn node gắn cuối lệnh (vd cạnh có nhãn độ dài): tách ra trước,
    // đặt ở điểm giữa đường sau khi đọc xong các điểm.
    let tailLabel: { text: string; pos?: NodePos } | null = null;
    const tailNodeM = /\bnode\s*(?:\[([^\]]*)\])?\s*\{([\s\S]*)\}\s*$/.exec(rest);
    if (tailNodeM && !/circle|ellipse|rectangle/.test(rest)) {
      const text = nodeTextToPlain(tailNodeM[2]);
      if (text === null) return null;
      tailLabel = { text, pos: nodePosFromOpts(tailNodeM[1]) };
      rest = rest.slice(0, tailNodeM.index).trim();
    }

    // Đồ thị qua các điểm: plot coordinates {(x1,y1) (x2,y2) ...}
    // (có thể đứng sau điểm bắt đầu). Vẽ đường cong trơn qua các điểm.
    const plotCoordM = /\bplot\s+coordinates\s*\{([\s\S]*)\}\s*$/.exec(rest);
    if (plotCoordM) {
      const pts = parseCoords(plotCoordM[1]);
      if (pts.length < 2) return null;
      fig.lines.push({
        pts, arrowStart, arrowEnd, thick, dashed,
        fill: false, smooth: true,
      });
      continue;
    }
    if (/\bplot\b/.test(rest)) return null;

    // Cung tròn/elip: điểm arc (gócĐầu:gócCuối:bánKính)
    // hoặc arc (gócĐầu:gócCuối:rx and ry). Điểm đầu là điểm trên cung
    // tại góc đầu; tâm suy ra từ đó. Lấy mẫu thành đường gấp khúc mịn.
    const arcM = /\barc\s*\(\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)(?:pt|mm|cm)?(?:\s+and\s+(-?[\d.]+)(?:pt|mm|cm)?)?\s*\)/.exec(rest);
    if (arcM) {
      const start = readPoint(rest, 0, null);
      if (!start) return null;
      const a1 = (Number(arcM[1]) * Math.PI) / 180;
      const a2 = (Number(arcM[2]) * Math.PI) / 180;
      const rx = Number(arcM[3]);
      const ry = arcM[4] !== undefined ? Number(arcM[4]) : rx;
      if (!(rx > 0) || !(ry > 0)) return null;
      const cx = start.pt[0] - rx * Math.cos(a1);
      const cy = start.pt[1] - ry * Math.sin(a1);
      const steps = Math.max(12, Math.ceil(Math.abs(a2 - a1) / (Math.PI / 36)));
      const pts: [number, number][] = [];
      for (let k = 0; k <= steps; k++) {
        const a = a1 + ((a2 - a1) * k) / steps;
        pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
      }
      fig.lines.push({
        pts, arrowStart, arrowEnd, thick, dashed, fill: false,
      });
      continue;
    }

    // Hình chữ nhật: điểm rectangle điểm.
    const rectIdx = rest.indexOf("rectangle");
    if (rectIdx > 0 && cmd !== "fill") {
      const a = readPoint(rest, 0, null);
      if (!a) return null;
      const after = rest.slice(rectIdx + "rectangle".length).trim();
      const b = readPoint(after, 0, null);
      if (!b || after.slice(b.next).trim()) return null;
      fig.rects.push({
        x1: a.pt[0], y1: a.pt[1], x2: b.pt[0], y2: b.pt[1], thick,
      });
      continue;
    }

    // Đường tròn / elip: điểm circle (...) | điểm ellipse (a and b).
    const circM = /\b(circle|ellipse)\b/.exec(rest);
    if (circM) {
      const center = readPoint(rest, 0, null);
      if (!center) return null;
      const after = rest.slice(circM.index + circM[1].length).trim();
      if (circM[1] === "circle") {
        const rm = /^(?:\(\s*(-?[\d.]+)(pt|mm|cm)?\s*\)|\[\s*radius\s*=\s*(-?[\d.]+)(pt|mm|cm)?\s*\])/.exec(after);
        if (!rm) return null;
        let r = Number(rm[1] ?? rm[3] ?? 0.08);
        if (rm[2] === "pt" || rm[4] === "pt") r = r / 28;
        if (!(r > 0)) r = 0.08;
        fig.circles.push({
          x: center.pt[0], y: center.pt[1], r,
          fill: wantFill, dashed, thick,
        });
      } else {
        const em = /^(?:\(\s*(-?[\d.]+)(?:pt|mm|cm)?\s+and\s+(-?[\d.]+)(?:pt|mm|cm)?\s*\)|\[\s*x radius\s*=\s*(-?[\d.]+)(?:pt|mm|cm)?\s*,\s*y radius\s*=\s*(-?[\d.]+)(?:pt|mm|cm)?\s*\])/.exec(after);
        if (!em) return null;
        const rx = Number(em[1] ?? em[3]);
        const ry = Number(em[2] ?? em[4]);
        if (!(rx > 0) || !(ry > 0)) return null;
        fig.ellipses.push({
          x: center.pt[0], y: center.pt[1], rx, ry,
          fill: wantFill, dashed, thick,
        });
      }
      continue;
    }

    // Đường gấp khúc: điểm -- điểm [-- điểm ...] [cycle]
    // (kể cả điểm theo tên \coordinate và điểm tương đối ++(dx,dy)
    // cho dấu góc vuông). Một điểm đơn độc kèm circle đã xử lý ở trên.
    const pts: [number, number][] = [];
    let i = 0;
    let prev: [number, number] | null = null;
    let closed = false;
    for (;;) {
      i = skipWs(rest, i);
      if (rest.startsWith("cycle", i)) {
        closed = true;
        i += "cycle".length;
        break;
      }
      const rp = readPoint(rest, i, prev);
      if (!rp) return null;
      pts.push(rp.pt);
      prev = rp.pt;
      i = skipWs(rest, rp.next);
      if (rest.startsWith("--", i)) {
        i += 2;
        continue;
      }
      break;
    }
    if (rest.slice(i).trim()) return null;
    if (pts.length < 2) return null;
    if (closed) pts.push(pts[0]);
    fig.lines.push({
      pts, arrowStart, arrowEnd, thick, dashed,
      fill: wantFill && closed,
    });
    if (tailLabel && tailLabel.text) {
      if (arrowEnd && pts.length === 2) {
        // Nhãn trục tọa độ: đặt ở đầu mũi tên, không đặt giữa trục.
        const end = pts[pts.length - 1];
        fig.nodes.push({
          x: end[0], y: end[1],
          text: tailLabel.text, pos: tailLabel.pos ?? "above",
        });
      } else {
        const mid = pts[Math.floor(pts.length / 2)];
        const a = pts[Math.max(0, Math.floor(pts.length / 2) - (pts.length % 2 === 0 ? 1 : 0))];
        fig.nodes.push({
          x: (a[0] + mid[0]) / 2, y: (a[1] + mid[1]) / 2,
          text: tailLabel.text, pos: tailLabel.pos ?? "above",
        });
      }
    }
  }
  const total =
    fig.nodes.length + fig.lines.length + fig.rects.length +
    fig.circles.length + fig.ellipses.length;
  return total > 0 ? fig : null;
}

/**
 * Vẽ hình TikZ đơn giản (bảng biến thiên, hình học cơ bản, hình hộp...)
 * thành SVG, hoặc null nếu mã ngoài tập lệnh đơn giản (khi đó dùng
 * TikZJax). Nhãn chữ dùng họ font FIGURE_FONT_FAMILY để khi xuất PNG
 * bằng sharp trên máy chủ không font vẫn đọc được (xem figure-font.ts).
 */
export function tikzSimpleToSvg(code: string): string | null {
  const fig = parseSimpleTikz(code);
  if (!fig) return null;

  const xs: number[] = [];
  const ys: number[] = [];
  for (const n of fig.nodes) { xs.push(n.x); ys.push(n.y); }
  for (const l of fig.lines) for (const [x, y] of l.pts) { xs.push(x); ys.push(y); }
  for (const r of fig.rects) { xs.push(r.x1, r.x2); ys.push(r.y1, r.y2); }
  for (const c of fig.circles) { xs.push(c.x - c.r, c.x + c.r); ys.push(c.y - c.r, c.y + c.r); }
  for (const e of fig.ellipses) { xs.push(e.x - e.rx, e.x + e.rx); ys.push(e.y - e.ry, e.y + e.ry); }
  if (xs.length === 0) return null;
  let xmin = Math.min(...xs);
  let xmax = Math.max(...xs);
  let ymin = Math.min(...ys);
  let ymax = Math.max(...ys);
  if (xmax - xmin < 0.5) { xmin -= 0.5; xmax += 0.5; }
  if (ymax - ymin < 0.5) { ymin -= 0.5; ymax += 0.5; }
  const PAD = 0.45;
  xmin -= PAD; xmax += PAD; ymin -= PAD; ymax += PAD;
  const unitW = xmax - xmin;
  const unitH = ymax - ymin;
  // ~56px cho 1 đơn vị TikZ, nhưng không vượt 660px chiều ngang.
  const scale = Math.min(56, 660 / unitW);
  const W = Math.round(unitW * scale);
  const H = Math.round(unitH * scale);
  const X = (x: number) => (x - xmin) * scale;
  const Y = (y: number) => (ymax - y) * scale;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Hình vẽ">`
  );
  parts.push(
    `<defs><marker id="sarr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#1f2937"/></marker></defs>`
  );
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);
  for (const r of fig.rects) {
    const x = X(Math.min(r.x1, r.x2));
    const y = Y(Math.max(r.y1, r.y2));
    const w = Math.abs(r.x2 - r.x1) * scale;
    const h = Math.abs(r.y2 - r.y1) * scale;
    parts.push(
      `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="none" stroke="#1f2937" stroke-width="${r.thick ? 2.2 : 1.4}"/>`
    );
  }
  for (const l of fig.lines) {
    let d: string;
    if (l.smooth && l.pts.length > 2) {
      // Đường cong trơn qua các điểm (Catmull-Rom -> Bezier bậc ba).
      const P = l.pts.map(([x, y]) => [X(x), Y(y)] as [number, number]);
      d = `M${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
      for (let i = 0; i < P.length - 1; i++) {
        const p0 = P[Math.max(0, i - 1)];
        const p1 = P[i];
        const p2 = P[i + 1];
        const p3 = P[Math.min(P.length - 1, i + 2)];
        const c1x = p1[0] + (p2[0] - p0[0]) / 6;
        const c1y = p1[1] + (p2[1] - p0[1]) / 6;
        const c2x = p2[0] - (p3[0] - p1[0]) / 6;
        const c2y = p2[1] - (p3[1] - p1[1]) / 6;
        d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
      }
    } else {
      d = l.pts
        .map(([x, y], i) => `${i === 0 ? "M" : "L"}${X(x).toFixed(1)},${Y(y).toFixed(1)}`)
        .join(" ");
    }
    parts.push(
      `<path d="${d}" fill="${l.fill ? "rgba(37,99,235,0.08)" : "none"}" stroke="#1f2937" stroke-width="${l.thick ? 2.2 : 1.5}" stroke-linejoin="round" stroke-linecap="round"` +
        (l.dashed ? ` stroke-dasharray="6 4"` : "") +
        (l.arrowEnd ? ` marker-end="url(#sarr)"` : "") +
        (l.arrowStart ? ` marker-start="url(#sarr)"` : "") +
        `/>`
    );
  }
  for (const c of fig.circles) {
    parts.push(
      `<circle cx="${X(c.x).toFixed(1)}" cy="${Y(c.y).toFixed(1)}" r="${Math.max(2.5, c.r * scale).toFixed(1)}" ` +
        (c.fill
          ? `fill="#1f2937"/>`
          : `fill="none" stroke="#1f2937" stroke-width="${c.thick ? 2.2 : 1.5}"` +
            (c.dashed ? ` stroke-dasharray="6 4"` : "") + `/>`)
    );
  }
  for (const e of fig.ellipses) {
    parts.push(
      `<ellipse cx="${X(e.x).toFixed(1)}" cy="${Y(e.y).toFixed(1)}" rx="${(e.rx * scale).toFixed(1)}" ry="${(e.ry * scale).toFixed(1)}" ` +
        (e.fill
          ? `fill="rgba(37,99,235,0.08)" stroke="#1f2937" stroke-width="1.5"/>`
          : `fill="none" stroke="#1f2937" stroke-width="${e.thick ? 2.2 : 1.5}"` +
            (e.dashed ? ` stroke-dasharray="6 4"` : "") + `/>`)
    );
  }
  for (const n of fig.nodes) {
    if (!n.text) continue;
    let tx = X(n.x);
    let ty = Y(n.y);
    let anchor = "middle";
    switch (n.pos) {
      case "above": ty -= 13; break;
      case "below": ty += 15; break;
      case "left": tx -= 8; anchor = "end"; break;
      case "right": tx += 8; anchor = "start"; break;
      case "above left": tx -= 7; ty -= 11; anchor = "end"; break;
      case "above right": tx += 7; ty -= 11; anchor = "start"; break;
      case "below left": tx -= 7; ty += 13; anchor = "end"; break;
      case "below right": tx += 7; ty += 13; anchor = "start"; break;
      default: break;
    }
    parts.push(
      `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-family="${FIGURE_FONT_FAMILY}" font-size="17" fill="#111827" text-anchor="${anchor}" dominant-baseline="central">${escapeXml(n.text)}</text>`
    );
  }
  parts.push("</svg>");
  return parts.join("");
}

/**
 * Đọc bảng biến thiên / bảng xét dấu dạng rectangle + node thành lưới
 * ô (dùng cho xuất Word: bảng thật sửa được). Mũi tên \draw[->] trong
 * hàng f(x) thành ký tự ↗ / ↘ ở ô tương ứng. Nội dung ô giữ nguyên
 * dạng gốc (kèm $...$) để phía Word chuyển thành Equation.
 * Trả null nếu mã không phải bảng (không có rectangle / ít node).
 */
export function parseTikzTable(code: string): { rows: string[][] } | null {
  const body = stripTikzWrapper(stripComments(code));
  if (!/rectangle/.test(body) || /\\(plot|addplot|begin)\b/.test(body)) {
    return null;
  }
  interface RawNode { x: number; y: number; text: string }
  const nodes: RawNode[] = [];
  const arrows: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const rowBounds: number[] = [];
  for (const rawStmt of splitStatements(body)) {
    const stmt = rawStmt.trim();
    if (!stmt) continue;
    let m = /^\\node\s*(?:\[[^\]]*\])?\s*(?:\([^)]*\)\s*)?at\s*\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)\s*(?:\[[^\]]*\])?\s*\{([\s\S]*)\}$/.exec(stmt);
    if (m) {
      nodes.push({ x: Number(m[1]), y: Number(m[2]), text: m[3].trim() });
      continue;
    }
    m = /^\\draw\s*(?:\[([^\]]*)\])?\s*\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)\s*--\s*\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)$/.exec(stmt);
    if (m && /->|<->/.test(m[1] ?? "")) {
      arrows.push({
        x1: Number(m[2]), y1: Number(m[3]),
        x2: Number(m[4]), y2: Number(m[5]),
      });
      continue;
    }
    // Lệnh kẻ bảng: ghi lại các đường ngang (mép trên/dưới rectangle,
    // đường kẻ ngang dài) làm ranh giới hàng — hàng f(x) so le cao/thấp
    // vẫn nằm gọn trong một dải. Đường dọc bỏ qua; lệnh lạ khác thì
    // không coi là bảng.
    m = /^\\draw\s*(?:\[[^\]]*\])?\s*\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)\s*rectangle\s*\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)$/.exec(stmt);
    if (m) {
      rowBounds.push(Number(m[2]), Number(m[4]));
      continue;
    }
    m = /^\\draw\s*(?:\[([^\]]*)\])?\s*\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)\s*--\s*\(\s*(-?[\d.]+)\s*[,;]\s*(-?[\d.]+)\s*\)$/.exec(stmt);
    if (m) {
      const [x1, y1, x2, y2] = [Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
      if (Math.abs(y2 - y1) < 0.01 && Math.abs(x2 - x1) >= 2) {
        rowBounds.push(y1);
      }
      continue;
    }
    return null;
  }
  if (nodes.length < 4) return null;

  // Gom hàng theo y (trên xuống), cột theo x (trái sang). Hàng f(x)
  // thường so le cao/thấp nên dung sai gom hàng phải đủ lớn.
  const cluster = (values: number[], tol: number): number[] => {
    const sorted = [...new Set(values)].sort((a, b) => a - b);
    const centers: number[] = [];
    for (const v of sorted) {
      const last = centers[centers.length - 1];
      if (last === undefined || v - last > tol) centers.push(v);
      else centers[centers.length - 1] = (last + v) / 2;
    }
    return centers;
  };
  const colCenters = cluster(nodes.map((n) => n.x), 0.45);
  // Hàng theo dải giữa các đường kẻ ngang (trên xuống); không đủ đường
  // kẻ thì gom theo y với dung sai lớn.
  const bounds = [...new Set(rowBounds.map((y) => Math.round(y * 100) / 100))]
    .sort((a, b) => b - a);
  const bands: { top: number; bottom: number }[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    if (bounds[i] - bounds[i + 1] > 0.05) {
      bands.push({ top: bounds[i], bottom: bounds[i + 1] });
    }
  }
  const rowCenters =
    bands.length >= 2
      ? bands.map((b) => (b.top + b.bottom) / 2)
      : cluster(nodes.map((n) => n.y), 0.6).sort((a, b) => b - a);
  if (colCenters.length < 2 || rowCenters.length < 2) return null;
  const nearest = (centers: number[], v: number) =>
    centers.reduce(
      (best, c, i) => (Math.abs(c - v) < Math.abs(centers[best] - v) ? i : best),
      0
    );
  const rowOf = (y: number): number => {
    if (bands.length >= 2) {
      const idx = bands.findIndex(
        (b) => y <= b.top + 0.01 && y >= b.bottom - 0.01
      );
      if (idx >= 0) return idx;
    }
    return nearest(rowCenters, y);
  };
  const rows: string[][] = rowCenters.map(() =>
    Array.from({ length: colCenters.length }, () => "")
  );
  for (const n of nodes) {
    const r = rowOf(n.y);
    const c = nearest(colCenters, n.x);
    rows[r][c] = rows[r][c] ? `${rows[r][c]} ${n.text}` : n.text;
  }
  for (const a of arrows) {
    const r = rowOf((a.y1 + a.y2) / 2);
    const c = nearest(colCenters, (a.x1 + a.x2) / 2);
    if (!rows[r][c]) {
      rows[r][c] = a.y2 > a.y1 + 0.05 ? "↗" : a.y2 < a.y1 - 0.05 ? "↘" : "→";
    }
  }
  // Bảng thật phải có nhãn hàng ở cột đầu cho đa số hàng.
  const labeled = rows.filter((r) => r[0].trim()).length;
  if (labeled < Math.ceil(rows.length / 2)) return null;
  return { rows };
}
