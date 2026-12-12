// Xuất công thức dạng đối tượng MathType thật (OLE Equation.DSMT4)
// cho file Word — đã gắn vào luồng xuất đề (lib/word-export.ts),
// chờ giáo viên xác nhận file thử trong Word thật trước khi triển khai.
//
// Cấu trúc sao chép từ file thật của giáo viên (MathType 7):
// - word/embeddings/oleObjectN.bin: CFB chứa 4 stream \x01Ole,
//   \x01CompObj, \x03ObjInfo, "Equation Native" (header 28 byte
//   EQNOLEFILEHDR + body MTEF v5). Root Entry CLSID
//   {0002CE03-0000-0000-C000-000000000046}.
// - word/media/imageN.wmf: ảnh xem trước (Placeable WMF) — Word hiện
//   ảnh này; nhấp đúp mở MathType sửa công thức từ MTEF.
// - document.xml: <w:object><v:shape><v:imagedata/></v:shape>
//   <o:OLEObject ProgID="Equation.DSMT4"/></w:object>.
//
// Phạm vi MTEF writer (tập con): ký tự/số/toán tử, biến nghiêng,
// phân số, căn, mũ/chỉ số, chữ Hy Lạp, \overrightarrow, ngoặc
// \left(...\right), tên hàm. Ngoài tập con -> ném lỗi để phía gọi
// quay về Equation (OMML) như cũ, không bao giờ xuất OLE hỏng.

export type MtStyle =
  | "text" | "function" | "variable" | "lcGreek" | "ucGreek"
  | "symbol" | "vector" | "number";

const STYLE_CODE: Record<MtStyle, number> = {
  text: 1, function: 2, variable: 3, lcGreek: 4, ucGreek: 5,
  symbol: 6, vector: 7, number: 8,
};

export type MtNode =
  | { kind: "char"; style: MtStyle; code: number; enc8?: number }
  | { kind: "seq"; items: MtNode[] }
  | { kind: "frac"; num: MtNode[]; den: MtNode[] }
  | { kind: "sqrt"; radicand: MtNode[]; index?: MtNode[] }
  | { kind: "sup"; sup: MtNode[] }
  | { kind: "sub"; sub: MtNode[] }
  | { kind: "subsup"; sub: MtNode[]; sup: MtNode[] }
  | { kind: "vector"; main: MtNode[] }
  | { kind: "overline"; main: MtNode[] }
  | { kind: "fence"; sel: number; left: string; right: string; main: MtNode[] };

const GREEK: Record<string, [number, MtStyle]> = {
  alpha: [0x03b1, "lcGreek"], beta: [0x03b2, "lcGreek"],
  gamma: [0x03b3, "lcGreek"], delta: [0x03b4, "lcGreek"],
  epsilon: [0x03b5, "lcGreek"], varepsilon: [0x03f5, "lcGreek"],
  theta: [0x03b8, "lcGreek"], lambda: [0x03bb, "lcGreek"],
  mu: [0x03bc, "lcGreek"], nu: [0x03bd, "lcGreek"],
  xi: [0x03be, "lcGreek"], pi: [0x03c0, "lcGreek"],
  rho: [0x03c1, "lcGreek"], sigma: [0x03c3, "lcGreek"],
  tau: [0x03c4, "lcGreek"], phi: [0x03c6, "lcGreek"],
  varphi: [0x03d5, "lcGreek"], omega: [0x03c9, "lcGreek"],
  Gamma: [0x0393, "ucGreek"], Delta: [0x0394, "ucGreek"],
  Theta: [0x0398, "ucGreek"], Lambda: [0x039b, "ucGreek"],
  Xi: [0x039e, "ucGreek"], Pi: [0x03a0, "ucGreek"],
  Sigma: [0x03a3, "ucGreek"], Phi: [0x03a6, "ucGreek"],
  Omega: [0x03a9, "ucGreek"],
};

const SYMBOLS: Record<string, number> = {
  le: 0x2264, leq: 0x2264, ge: 0x2265, geq: 0x2265, ne: 0x2260,
  neq: 0x2260, approx: 0x2248, pm: 0x00b1, mp: 0x2213,
  times: 0x00d7, cdot: 0x00b7, div: 0x00f7, infty: 0x221e,
  to: 0x2192, rightarrow: 0x2192, leftarrow: 0x2190,
  Rightarrow: 0x21d2, Leftrightarrow: 0x21d4,
  in: 0x2208, notin: 0x2209, subset: 0x2282, supset: 0x2283,
  cup: 0x222a, cap: 0x2229, emptyset: 0x2205,
  setminus: 0x2216, mid: 0x2223,
  perp: 0x22a5, parallel: 0x2225, angle: 0x2220,
  triangle: 0x25b3, circ: 0x2218, prime: 0x2032,
  forall: 0x2200, exists: 0x2203, partial: 0x2202, nabla: 0x2207,
  sum: 0x2211, prod: 0x220f, int: 0x222b,
};

const FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos",
  "arctan", "sinh", "cosh", "tanh", "log", "ln", "lim", "max",
  "min", "exp", "det", "gcd", "deg",
]);

function charNode(ch: string): MtNode {
  if (/[0-9]/.test(ch)) return { kind: "char", style: "number", code: ch.charCodeAt(0) };
  if (/[a-zA-Z]/.test(ch)) return { kind: "char", style: "variable", code: ch.charCodeAt(0) };
  switch (ch) {
    case "-": return { kind: "char", style: "symbol", code: 0x2212, enc8: 0x2d };
    case "+": return { kind: "char", style: "symbol", code: 0x2b, enc8: 0x2b };
    case "=": return { kind: "char", style: "symbol", code: 0x3d, enc8: 0x3d };
    case "<": return { kind: "char", style: "symbol", code: 0x3c, enc8: 0x3c };
    case ">": return { kind: "char", style: "symbol", code: 0x3e, enc8: 0x3e };
    case "(": case ")": case "[": case "]": case "{": case "}":
      return { kind: "char", style: "symbol", code: ch.charCodeAt(0) };
    case "%": case "$": case "&": case "#": case "_":
      return { kind: "char", style: "text", code: ch.charCodeAt(0) };
    case ",": case ";": case ".":
      return { kind: "char", style: "function", code: ch.charCodeAt(0) };
    case "/": return { kind: "char", style: "symbol", code: 0x2f, enc8: 0x2f };
    case "|": return { kind: "char", style: "symbol", code: 0x7c, enc8: 0x7c };
    case "'": return { kind: "char", style: "text", code: 0x2032 };
    case "!": return { kind: "char", style: "text", code: 0x21 };
    case "*": return { kind: "char", style: "symbol", code: 0x2217 };
    case ":": return { kind: "char", style: "function", code: 0x3a };
    default:
      throw new Error(`MathType writer: ký tự chưa hỗ trợ "${ch}"`);
  }
}

/** Phân tích LaTeX (tập con) thành cây MtNode. Ném lỗi nếu ngoài tập con. */
export function parseLatexSubset(latex: string): MtNode[] {
  let i = 0;
  const s = latex;
  const peek = () => s[i];
  const skipWs = () => { while (i < s.length && /\s/.test(s[i])) i++; };

  function parseGroup(): MtNode[] {
    skipWs();
    if (peek() === "{") {
      i++;
      const items = parseSeq("}");
      if (peek() !== "}") throw new Error("MathType writer: thiếu }");
      i++;
      return items;
    }
    // Một token đơn: ký tự hoặc lệnh.
    const atom = parseAtom();
    return atom ? [atom] : [];
  }

  function parseAtom(): MtNode | null {
    skipWs();
    if (i >= s.length) return null;
    const ch = s[i];
    if (ch === "{") {
      const items = parseGroup();
      return { kind: "seq", items };
    }
    if (ch === "\\") {
      i++;
      if (peek() === "," || peek() === ";" || peek() === ":" || peek() === " ") {
        i++;
        return { kind: "char", style: "text", code: 0xef02 };
      }
      if (peek() === "!") { i++; return null; }
      // Lệnh một ký tự: \{ \} \% \$ \& \# \_ (tập hợp, phần trăm...).
      if ("{}%$&#_".includes(peek() ?? "")) {
        const c = s[i++];
        return charNode(c);
      }
      const m = /^[a-zA-Z]+/.exec(s.slice(i));
      if (!m) throw new Error("MathType writer: lệnh LaTeX không rõ");
      const cmd = m[0];
      i += cmd.length;
      switch (cmd) {
        case "frac": case "dfrac": case "tfrac": {
          const num = parseGroup();
          const den = parseGroup();
          return { kind: "frac", num, den };
        }
        case "sqrt": {
          skipWs();
          let index: MtNode[] | undefined;
          if (peek() === "[") {
            i++;
            index = parseSeq("]");
            if (peek() !== "]") throw new Error("MathType writer: thiếu ]");
            i++;
          }
          return { kind: "sqrt", radicand: parseGroup(), index };
        }
        case "overrightarrow": case "vec":
          return { kind: "vector", main: parseGroup() };
        case "overline":
          return { kind: "overline", main: parseGroup() };
        case "left": {
          skipWs();
          // Ngoặc nhọn viết \{ \} trong LaTeX.
          let open = s[i++];
          if (open === "\\" && (peek() === "{" || peek() === "}")) open = s[i++];
          const main = parseSeq("\\right");
          // parseSeq dừng trước \right
          if (!s.startsWith("\\right", i)) throw new Error("MathType writer: thiếu \\right");
          i += "\\right".length;
          skipWs();
          let close = s[i++];
          if (close === "\\" && (peek() === "{" || peek() === "}")) close = s[i++];
          const selMap: Record<string, number> = { "(": 1, "[": 3, "{": 2, "|": 4 };
          const sel = selMap[open];
          if (sel === undefined) throw new Error(`MathType writer: ngoặc \\left${open} chưa hỗ trợ`);
          return { kind: "fence", sel, left: open, right: close, main };
        }
        case "text": case "mathrm": case "operatorname": {
          const items = parseGroup();
          const restyle = (n: MtNode): MtNode =>
            n.kind === "char" ? { ...n, style: "text" as MtStyle } : n;
          return { kind: "seq", items: items.map(restyle) };
        }
        case "mathbb": {
          const items = parseGroup();
          const first = items[0];
          if (first?.kind === "char") {
            const bb: Record<number, number> = {
              0x52: 0x211d, 0x4e: 0x2115, 0x5a: 0x2124, 0x51: 0x211a, 0x43: 0x2102,
            };
            const code = bb[first.code];
            if (code) return { kind: "char", style: "symbol", code };
          }
          throw new Error("MathType writer: \\mathbb chưa hỗ trợ chữ này");
        }
        case "displaystyle":
          return null;
        default:
          if (GREEK[cmd]) {
            const [code, style] = GREEK[cmd];
            return { kind: "char", style, code };
          }
          if (SYMBOLS[cmd] !== undefined) {
            return { kind: "char", style: "symbol", code: SYMBOLS[cmd] };
          }
          if (FUNCTIONS.has(cmd)) {
            return {
              kind: "seq",
              items: [...cmd].map((c) => ({
                kind: "char" as const, style: "function" as MtStyle,
                code: c.charCodeAt(0),
              })),
            };
          }
          throw new Error(`MathType writer: lệnh \\${cmd} chưa hỗ trợ`);
      }
    }
    i++;
    return charNode(ch);
  }

  function parseSeq(stop: string): MtNode[] {
    const out: MtNode[] = [];
    for (;;) {
      skipWs();
      if (i >= s.length) break;
      if (stop === "}" && peek() === "}") break;
      if (stop === "]" && peek() === "]") break;
      if (stop === "\\right" && s.startsWith("\\right", i)) break;
      if (peek() === "^" || peek() === "_") {
        // Mũ/chỉ số gắn sau phần tử trước (template đứng sau cơ số).
        let sup: MtNode[] | undefined;
        let sub: MtNode[] | undefined;
        for (let k = 0; k < 2; k++) {
          skipWs();
          if (peek() === "^") { i++; sup = parseGroup(); }
          else if (peek() === "_") { i++; sub = parseGroup(); }
          else break;
        }
        if (sup && sub) out.push({ kind: "subsup", sub, sup });
        else if (sup) out.push({ kind: "sup", sup });
        else if (sub) out.push({ kind: "sub", sub });
        continue;
      }
      const atom = parseAtom();
      if (atom) out.push(atom);
    }
    return out;
  }

  const items = parseSeq("");
  skipWs();
  if (i < s.length) throw new Error("MathType writer: còn ký tự chưa đọc hết");
  if (items.length === 0) throw new Error("MathType writer: công thức rỗng");
  return items;
}

// ---------------------------------------------------------------------------
// Ghi MTEF v5
// ---------------------------------------------------------------------------

// Phần mở đầu MTEF mặc định của MathType 7 (header + encoding + font
// defs Times New Roman/Symbol/Courier New/MT Extra + eqn prefs), sao
// chép dạng hằng số cấu trúc từ file thật của giáo viên.
const MTEF_PREAMBLE_HEX =
  "050100070444534d543700011357696e416c6c4261736963436f6465506167657300" +
  "110554696d6573204e657720526f6d616e00110353796d626f6c001105436f757269" +
  "6572204e65770011044d5420457874726100120008212f458f442f4150f4100f475" +
  "f4150f21f1e4150f4150f4100f445f425f48f425f4100f4100f435f4100f48f45f4" +
  "2a5f48f48f4100f4100f40f48f417f48f4100f412a5f445f45f45f45f45f410f0c" +
  "0100010001020202020002000101010003000100040000";

class ByteWriter {
  bytes: number[] = [];
  u8(v: number) { this.bytes.push(v & 0xff); }
  u16(v: number) { this.bytes.push(v & 0xff, (v >> 8) & 0xff); }
  raw(b: Buffer) { for (const x of b) this.bytes.push(x); }
  buffer() { return Buffer.from(this.bytes); }
}

function writeChar(w: ByteWriter, node: Extract<MtNode, { kind: "char" }>) {
  // Ngoặc dùng typeface 128+22 như MathType; còn lại 128+style.
  const isFence = "()[]{}".includes(String.fromCodePoint(node.code));
  const typeface = isFence ? 128 + 22 : 128 + STYLE_CODE[node.style];
  const options = node.enc8 !== undefined ? 0x04 : 0x00;
  w.u8(2); // CHAR
  w.u8(options);
  w.u8(typeface);
  w.u16(node.code);
  if (node.enc8 !== undefined) w.u8(node.enc8);
}

function writeLine(w: ByteWriter, items: MtNode[]) {
  w.u8(1); w.u8(0); // LINE
  for (const n of items) writeNode(w, n);
  w.u8(0); // END
}

function writeNullLine(w: ByteWriter) {
  w.u8(1); w.u8(1); // LINE null (slot trống)
}

function writeTemplate(
  w: ByteWriter, selector: number, variation: number,
  slots: (MtNode[] | null)[], extra?: (w: ByteWriter) => void
) {
  w.u8(3); w.u8(0); // TMPL
  w.u8(selector);
  if (variation > 0x7f) {
    w.u8((variation & 0x7f) | 0x80);
    w.u8((variation >> 8) & 0xff);
  } else {
    w.u8(variation);
  }
  w.u8(0); // template options
  for (const slot of slots) {
    if (slot === null) writeNullLine(w);
    else writeLine(w, slot);
  }
  if (extra) extra(w);
  w.u8(0); // END template
}

function writeNode(w: ByteWriter, node: MtNode) {
  switch (node.kind) {
    case "char":
      writeChar(w, node);
      break;
    case "seq":
      for (const n of node.items) writeNode(w, n);
      break;
    case "frac":
      writeTemplate(w, 11, 0, [node.num, node.den]);
      break;
    case "sqrt":
      // [radicand] SUB [index|null] END, rồi FULL khôi phục cỡ chữ.
      w.u8(3); w.u8(0); w.u8(10); w.u8(0); w.u8(0);
      writeLine(w, node.radicand);
      w.u8(11); // SUB
      if (node.index) writeLine(w, node.index);
      else writeNullLine(w);
      w.u8(0); // END template
      w.u8(10); // FULL
      break;
    case "sup":
      w.u8(3); w.u8(0); w.u8(28); w.u8(0); w.u8(0);
      w.u8(11); // SUB
      writeNullLine(w);
      writeLine(w, node.sup);
      w.u8(0);
      break;
    case "sub":
      w.u8(3); w.u8(0); w.u8(27); w.u8(0); w.u8(0);
      w.u8(11);
      writeLine(w, node.sub);
      writeNullLine(w);
      w.u8(0);
      break;
    case "subsup":
      w.u8(3); w.u8(0); w.u8(29); w.u8(0); w.u8(0);
      w.u8(11);
      writeLine(w, node.sub);
      writeLine(w, node.sup);
      w.u8(0);
      break;
    case "vector":
      // Template vector (sel 31, variation 2 = mũi tên phải) + ký tự
      // mũi tên kết hợp U+20D7 typeface 128+22 như file thật.
      writeTemplate(w, 31, 2, [node.main], (ww) => {
        ww.u8(2); ww.u8(0); ww.u8(128 + 22); ww.u16(0x20d7);
      });
      break;
    case "overline":
      writeTemplate(w, 13, 0, [node.main]);
      break;
    case "fence":
      writeTemplate(w, node.sel, 3, [node.main], (ww) => {
        writeChar(ww, { kind: "char", style: "symbol", code: node.left.charCodeAt(0) });
        writeChar(ww, { kind: "char", style: "symbol", code: node.right.charCodeAt(0) });
      });
      break;
  }
}

/** Body MTEF v5 hoàn chỉnh cho một công thức. */
export function buildMtef(items: MtNode[]): Buffer {
  const w = new ByteWriter();
  w.raw(Buffer.from(MTEF_PREAMBLE_HEX, "hex"));
  w.u8(10); // FULL
  writeLine(w, items);
  w.u8(0); // END gốc
  return w.buffer();
}

// ---------------------------------------------------------------------------
// Ghi CFB (OLE container) chứa các stream của MathType
// ---------------------------------------------------------------------------

const OLE_STREAM = Buffer.from(
  "0100000208000000000000000000000000000000", "hex"
);
const COMPOBJ_STREAM = Buffer.from(
  "0100feff030a0000ffffffff03ce020000000000c00000000000004616000000" +
  "4d6174685479706520372e30204571756174696f6e000c0000004d617468547970" +
  "65204546000f0000004571756174696f6e2e44534d543400f439b2710000000000" +
  "000000000000", "hex"
);
const OBJINFO_STREAM = Buffer.from("000003000100", "hex");
const ROOT_CLSID = Buffer.from("03ce020000000000c000000000000046", "hex");

/** Stream "Equation Native": header 28 byte + body MTEF. */
export function buildEquationNative(items: MtNode[]): Buffer {
  const mtef = buildMtef(items);
  const hdr = Buffer.alloc(28);
  hdr.writeUInt32LE(28, 0); // cbHdr
  hdr.writeUInt16LE(2, 4); // version
  hdr.writeUInt16LE(0xc2c7, 6); // cf (như file thật)
  hdr.writeUInt32LE(mtef.length, 8); // cbObject
  // 16 byte reserved: giữ hằng số như file thật.
  Buffer.from("4b874b0058dd87020c00a304f1c09692", "hex").copy(hdr, 12);
  return Buffer.concat([hdr, mtef]);
}

interface CfbEntry {
  name: string;
  type: number; // 5 root, 2 stream
  color: number;
  left: number;
  right: number;
  child: number;
  clsid?: Buffer;
  start: number;
  size: number;
}

const ENDOFCHAIN = 0xfffffffe;
const FATSECT = 0xfffffffd;
const FREESECT = 0xffffffff;
const NOSTREAM = 0xffffffff;

/** Đóng gói 4 stream MathType thành file CFB (.bin OLE object). */
export function buildOleObjectBin(items: MtNode[]): Buffer {
  const streams: { name: string; data: Buffer }[] = [
    { name: "\x01Ole", data: OLE_STREAM },
    { name: "\x01CompObj", data: COMPOBJ_STREAM },
    { name: "\x03ObjInfo", data: OBJINFO_STREAM },
    { name: "Equation Native", data: buildEquationNative(items) },
  ];
  const MINI = 64;
  const SECTOR = 512;
  // Mini stream: mỗi stream đệm tròn 64 byte.
  const miniStarts: number[] = [];
  const miniParts: Buffer[] = [];
  const miniFat: number[] = [];
  let miniCursor = 0;
  for (const st of streams) {
    if (st.data.length >= 4096) {
      throw new Error("MathType writer: công thức quá lớn cho mini stream");
    }
    miniStarts.push(miniCursor);
    const count = Math.max(1, Math.ceil(st.data.length / MINI));
    const padded = Buffer.alloc(count * MINI);
    st.data.copy(padded);
    miniParts.push(padded);
    for (let k = 0; k < count; k++) {
      miniFat.push(k === count - 1 ? ENDOFCHAIN : miniCursor + k + 1);
    }
    miniCursor += count;
  }
  const miniStream = Buffer.concat(miniParts);
  const miniStreamSectors = Math.ceil(miniStream.length / SECTOR);
  const dirSectors = 2; // 5 entry * 128 byte > 1 sector
  const miniFatSectors = Math.max(1, Math.ceil((miniFat.length * 4) / SECTOR));
  const fatSectors = 1;
  const totalSectors = fatSectors + dirSectors + miniFatSectors + miniStreamSectors;
  if (totalSectors > SECTOR / 4) {
    throw new Error("MathType writer: OLE quá lớn cho 1 sector FAT");
  }
  // Bố cục sector: [FAT][DIR...][MINIFAT...][MINISTREAM...]
  const fatSector = 0;
  const dirSector = fatSectors;
  const miniFatSector = dirSector + dirSectors;
  const miniStreamSector = miniFatSector + miniFatSectors;

  const entries: CfbEntry[] = [
    {
      name: "Root Entry", type: 5, color: 0,
      left: NOSTREAM, right: NOSTREAM, child: 2,
      clsid: ROOT_CLSID, start: miniStreamSector, size: miniStream.length,
    },
    {
      name: "\x01Ole", type: 2, color: 1,
      left: NOSTREAM, right: NOSTREAM, child: NOSTREAM,
      start: miniStarts[0], size: streams[0].data.length,
    },
    {
      name: "\x01CompObj", type: 2, color: 1,
      left: 1, right: 3, child: NOSTREAM,
      start: miniStarts[1], size: streams[1].data.length,
    },
    {
      name: "\x03ObjInfo", type: 2, color: 1,
      left: NOSTREAM, right: 4, child: NOSTREAM,
      start: miniStarts[2], size: streams[2].data.length,
    },
    {
      name: "Equation Native", type: 2, color: 0,
      left: NOSTREAM, right: NOSTREAM, child: NOSTREAM,
      start: miniStarts[3], size: streams[3].data.length,
    },
  ];

  const out = Buffer.alloc(512 + totalSectors * SECTOR);
  // Header CFB v3.
  Buffer.from("d0cf11e0a1b11ae1", "hex").copy(out, 0);
  out.writeUInt16LE(0x003e, 24); // minor
  out.writeUInt16LE(3, 26); // dll version (sector 512)
  out.writeUInt16LE(0xfffe, 28); // byte order
  out.writeUInt16LE(9, 30); // sector shift
  out.writeUInt16LE(6, 32); // mini sector shift
  out.writeUInt32LE(0, 40); // num dir sectors (v3 = 0)
  out.writeUInt32LE(fatSectors, 44);
  out.writeUInt32LE(dirSector, 48);
  out.writeUInt32LE(0, 52); // transaction
  out.writeUInt32LE(4096, 56); // mini cutoff
  out.writeUInt32LE(miniFatSector, 60);
  out.writeUInt32LE(miniFatSectors, 64);
  out.writeUInt32LE(ENDOFCHAIN, 68); // first DIFAT
  out.writeUInt32LE(0, 72); // num DIFAT
  for (let k = 0; k < 109; k++) {
    out.writeUInt32LE(k === 0 ? fatSector : FREESECT, 76 + k * 4);
  }
  const sectorOff = (n: number) => 512 + n * SECTOR;
  // FAT
  const fat = new Array<number>(SECTOR / 4).fill(FREESECT);
  fat[fatSector] = FATSECT;
  for (let k = 0; k < dirSectors; k++) {
    fat[dirSector + k] = k === dirSectors - 1 ? ENDOFCHAIN : dirSector + k + 1;
  }
  for (let k = 0; k < miniFatSectors; k++) {
    fat[miniFatSector + k] =
      k === miniFatSectors - 1 ? ENDOFCHAIN : miniFatSector + k + 1;
  }
  for (let k = 0; k < miniStreamSectors; k++) {
    fat[miniStreamSector + k] =
      k === miniStreamSectors - 1 ? ENDOFCHAIN : miniStreamSector + k + 1;
  }
  fat.forEach((v, k) => out.writeUInt32LE(v, sectorOff(fatSector) + k * 4));
  // Directory
  entries.forEach((e, idx) => {
    const off = sectorOff(dirSector) + idx * 128;
    const nameBuf = Buffer.from(e.name, "utf16le");
    nameBuf.copy(out, off);
    out.writeUInt16LE(nameBuf.length + 2, off + 64);
    out[off + 66] = e.type;
    out[off + 67] = e.color;
    out.writeUInt32LE(e.left, off + 68);
    out.writeUInt32LE(e.right, off + 72);
    out.writeUInt32LE(e.child, off + 76);
    if (e.clsid) e.clsid.copy(out, off + 80);
    out.writeUInt32LE(e.start, off + 116);
    out.writeBigUInt64LE(BigInt(e.size), off + 120);
  });
  // MiniFAT
  for (let k = 0; k < miniFatSectors * (SECTOR / 4); k++) {
    out.writeUInt32LE(
      k < miniFat.length ? miniFat[k] : FREESECT,
      sectorOff(miniFatSector) + k * 4
    );
  }
  // Mini stream
  miniStream.copy(out, sectorOff(miniStreamSector));
  return out;
}

// ---------------------------------------------------------------------------
// Bố cục công thức cho ảnh xem trước (WMF/PNG): hộp đo bằng pt.
// ---------------------------------------------------------------------------

export interface DrawOpText {
  type: "text";
  x: number; y: number; // y = đường nền (baseline), gốc trên-trái
  text: string;
  fontPt: number;
  italic: boolean;
  font: "Times New Roman" | "Symbol";
}
export interface DrawOpLine {
  type: "line";
  x1: number; y1: number; x2: number; y2: number;
  widthPt: number;
}
export type DrawOp = DrawOpText | DrawOpLine;

export interface FormulaLayout {
  widthPt: number;
  heightPt: number;
  /** Khoảng từ mép trên tới đường nền chính. */
  ascentPt: number;
  ops: DrawOp[];
}

interface Box {
  w: number;
  asc: number; // trên đường nền
  desc: number; // dưới đường nền
  ops: DrawOp[]; // tọa độ tương đối: x từ mép trái, y từ đường nền (dương xuống)
}

// Độ rộng ký tự Times New Roman (phần của em) cho các ký tự hay gặp.
const CHAR_W: Record<string, number> = {
  " ": 0.25, "!": 0.333, "(": 0.333, ")": 0.333, "[": 0.333, "]": 0.333,
  "{": 0.394, "}": 0.394, ",": 0.25, ".": 0.25, ":": 0.278, ";": 0.278,
  "%": 0.889, "\\": 0.278,
  "/": 0.278, "|": 0.26, "'": 0.18, "-": 0.564, "+": 0.564, "=": 0.564,
  "<": 0.564, ">": 0.564, "0": 0.5, "1": 0.5, "2": 0.5, "3": 0.5,
  "4": 0.5, "5": 0.5, "6": 0.5, "7": 0.5, "8": 0.5, "9": 0.5,
  A: 0.722, B: 0.667, C: 0.722, D: 0.722, E: 0.611, F: 0.556,
  G: 0.722, H: 0.722, I: 0.333, J: 0.389, K: 0.722, L: 0.611,
  M: 0.889, N: 0.722, O: 0.722, P: 0.556, Q: 0.722, R: 0.667,
  S: 0.556, T: 0.611, U: 0.722, V: 0.722, W: 0.944, X: 0.722,
  Y: 0.722, Z: 0.611, a: 0.444, b: 0.5, c: 0.444, d: 0.5, e: 0.444,
  f: 0.333, g: 0.5, h: 0.5, i: 0.278, j: 0.278, k: 0.5, l: 0.278,
  m: 0.778, n: 0.5, o: 0.5, p: 0.5, q: 0.5, r: 0.333, s: 0.389,
  t: 0.278, u: 0.5, v: 0.5, w: 0.722, x: 0.5, y: 0.5, z: 0.444,
};

// Ký tự hiển thị trong ảnh xem trước: [chuỗi, font, độ rộng em]
function previewChar(
  node: Extract<MtNode, { kind: "char" }>
): { text: string; font: "Times New Roman" | "Symbol"; wEm: number; italic: boolean } {
  const code = node.code;
  const italic = node.style === "variable" || node.style === "lcGreek";
  const symbolMap: Record<number, [string, number]> = {
    0x2264: ["\xa3", 0.564], 0x2265: ["\xb3", 0.564], 0x2260: ["\xb9", 0.564],
    0x2248: ["\xbb", 0.564], 0x00b1: ["\xb1", 0.564], 0x2213: ["\x6d", 0.564],
    0x00d7: ["\xb4", 0.564], 0x00b7: ["\xb7", 0.25], 0x00f7: ["\xb8", 0.564],
    0x221e: ["\xa5", 0.889], 0x2192: ["\xae", 0.889], 0x2190: ["\xac", 0.889],
    0x21d2: ["\xde", 0.889], 0x21d4: ["\xdb", 0.889], 0x2208: ["\xce", 0.564],
    0x2209: ["\xcf", 0.564], 0x2282: ["\xcc", 0.564], 0x2283: ["\xc9", 0.564],
    0x222a: ["\xc8", 0.722], 0x2229: ["\xc7", 0.722], 0x2205: ["\xc6", 0.722],
    0x22a5: ["\x5e", 0.564], 0x2225: ["\x7c", 0.564], 0x2220: ["\xd0", 0.564],
    0x25b3: ["\x02", 0.722], 0x2211: ["\xe5", 0.889], 0x220f: ["\xd5", 0.889],
    0x222b: ["\xf2", 0.444], 0x2200: ["\x22", 0.722], 0x2203: ["\x24", 0.564],
    0x2202: ["\xb6", 0.564], 0x2218: ["\xb0", 0.4], 0x2217: ["\x2a", 0.564],
    0x211d: ["\xc2", 0.722],
  };
  if (symbolMap[code]) {
    const [text, wEm] = symbolMap[code];
    return { text, font: "Symbol", wEm, italic: false };
  }
  // Hy Lạp qua font Symbol (a=α, b=β, ...).
  const greekSymbol: Record<number, string> = {
    0x03b1: "a", 0x03b2: "b", 0x03b3: "g", 0x03b4: "d", 0x03b5: "e",
    0x03b8: "q", 0x03bb: "l", 0x03bc: "m", 0x03bd: "n", 0x03be: "x",
    0x03c0: "p", 0x03c1: "r", 0x03c3: "s", 0x03c4: "t", 0x03c6: "f",
    0x03c9: "w", 0x0393: "G", 0x0394: "D", 0x0398: "Q", 0x039b: "L",
    0x039e: "X", 0x03a0: "P", 0x03a3: "S", 0x03a6: "F", 0x03a9: "W",
  };
  if (greekSymbol[code]) {
    return { text: greekSymbol[code], font: "Symbol", wEm: 0.55, italic: false };
  }
  const mathbb: Record<number, string> = {
    0x2115: "N", 0x2124: "Z", 0x211a: "Q", 0x2102: "C",
  };
  if (mathbb[code]) {
    return { text: mathbb[code], font: "Times New Roman", wEm: 0.722, italic: false };
  }
  if (code === 0x2216) return { text: "\\", font: "Times New Roman", wEm: 0.278, italic: false };
  if (code === 0x2223) return { text: "|", font: "Times New Roman", wEm: 0.26, italic: false };
  if (code === 0x2212) return { text: "-", font: "Times New Roman", wEm: 0.564, italic: false };
  if (code === 0x2032) return { text: "'", font: "Times New Roman", wEm: 0.18, italic: false };
  if (code === 0xef02) return { text: " ", font: "Times New Roman", wEm: 0.25, italic: false };
  const ch = String.fromCodePoint(code);
  return {
    text: ch, font: "Times New Roman",
    wEm: CHAR_W[ch] ?? 0.5, italic,
  };
}

function layoutSeq(items: MtNode[], fontPt: number): Box {
  const boxes = items.map((n) => layoutNode(n, fontPt));
  const w = boxes.reduce((a, b) => a + b.w, 0);
  const asc = Math.max(fontPt * 0.72, ...boxes.map((b) => b.asc));
  const desc = Math.max(fontPt * 0.22, ...boxes.map((b) => b.desc));
  const ops: DrawOp[] = [];
  let x = 0;
  for (const b of boxes) {
    for (const op of b.ops) {
      if (op.type === "text") ops.push({ ...op, x: op.x + x });
      else ops.push({ ...op, x1: op.x1 + x, x2: op.x2 + x });
    }
    x += b.w;
  }
  return { w, asc, desc, ops };
}

function shiftBox(b: Box, dx: number, dy: number): Box {
  return {
    ...b,
    ops: b.ops.map((op) =>
      op.type === "text"
        ? { ...op, x: op.x + dx, y: op.y + dy }
        : { ...op, x1: op.x1 + dx, x2: op.x2 + dx, y1: op.y1 + dy, y2: op.y2 + dy }
    ),
  };
}

function layoutNode(node: MtNode, fontPt: number): Box {
  switch (node.kind) {
    case "char": {
      const p = previewChar(node);
      const w = p.wEm * fontPt;
      // Khoảng đệm quanh toán tử quan hệ/cộng trừ như MathType.
      const isOp = node.style === "symbol" && [0x3d, 0x2b, 0x2212, 0x3c, 0x3e, 0x2264, 0x2265, 0x2260].includes(node.code);
      const pad = isOp ? fontPt * 0.22 : 0;
      return {
        w: w + pad * 2,
        asc: fontPt * 0.72,
        desc: fontPt * 0.22,
        ops: [{
          type: "text", x: pad, y: 0, text: p.text,
          fontPt, italic: p.italic, font: p.font,
        }],
      };
    }
    case "seq":
      return layoutSeq(node.items, fontPt);
    case "frac": {
      const sub = fontPt * 0.74;
      const num = layoutSeq(node.num, sub);
      const den = layoutSeq(node.den, sub);
      const w = Math.max(num.w, den.w) + fontPt * 0.36;
      const axis = fontPt * 0.26; // gạch phân số trên đường nền
      const gap = fontPt * 0.14;
      const numBox = shiftBox(num, (w - num.w) / 2, -(axis + gap + num.desc));
      const denBox = shiftBox(den, (w - den.w) / 2, -axis + gap + den.asc);
      return {
        w,
        asc: axis + gap + num.desc + num.asc,
        desc: -axis + gap + den.asc + den.desc,
        ops: [
          ...numBox.ops, ...denBox.ops,
          { type: "line", x1: fontPt * 0.06, y1: -axis, x2: w - fontPt * 0.06, y2: -axis, widthPt: Math.max(0.6, fontPt * 0.055) },
        ],
      };
    }
    case "sqrt": {
      const inner = layoutSeq(node.radicand, fontPt);
      const signW = fontPt * 0.62;
      const top = -(inner.asc + fontPt * 0.16);
      const bottom = inner.desc;
      const innerBox = shiftBox(inner, signW, 0);
      const ops: DrawOp[] = [...innerBox.ops];
      // Dấu căn: nét gãy + gạch trên đầu biểu thức.
      const lw = Math.max(0.7, fontPt * 0.06);
      const pts: [number, number][] = [
        [0, -fontPt * 0.18],
        [signW * 0.32, -fontPt * 0.18],
        [signW * 0.55, bottom],
        [signW * 0.92, top],
        [signW + inner.w + fontPt * 0.1, top],
      ];
      for (let k = 0; k + 1 < pts.length; k++) {
        ops.push({
          type: "line",
          x1: pts[k][0], y1: pts[k][1], x2: pts[k + 1][0], y2: pts[k + 1][1],
          widthPt: lw,
        });
      }
      let indexBox: Box | null = null;
      if (node.index) {
        indexBox = layoutSeq(node.index, fontPt * 0.62);
        const ib = shiftBox(indexBox, signW * 0.05, top + fontPt * 0.34);
        ops.push(...ib.ops);
      }
      return {
        w: signW + inner.w + fontPt * 0.14,
        asc: inner.asc + fontPt * 0.22,
        desc: inner.desc,
        ops,
      };
    }
    case "sup": {
      const b = layoutSeq(node.sup, fontPt * 0.7);
      const shifted = shiftBox(b, 0, -fontPt * 0.52);
      return { w: b.w, asc: fontPt * 0.52 + b.asc, desc: fontPt * 0.1, ops: shifted.ops };
    }
    case "sub": {
      const b = layoutSeq(node.sub, fontPt * 0.7);
      const shifted = shiftBox(b, 0, fontPt * 0.2);
      return { w: b.w, asc: fontPt * 0.5, desc: fontPt * 0.2 + b.desc, ops: shifted.ops };
    }
    case "subsup": {
      const sup = layoutNode({ kind: "sup", sup: node.sup }, fontPt);
      const sub = layoutNode({ kind: "sub", sub: node.sub }, fontPt);
      return {
        w: Math.max(sup.w, sub.w),
        asc: sup.asc, desc: sub.desc,
        ops: [...sup.ops, ...sub.ops],
      };
    }
    case "vector": {
      const inner = layoutSeq(node.main, fontPt);
      const y = -(inner.asc + fontPt * 0.2);
      const lw = Math.max(0.6, fontPt * 0.05);
      const head = fontPt * 0.22;
      return {
        w: inner.w,
        asc: inner.asc + fontPt * 0.34,
        desc: inner.desc,
        ops: [
          ...inner.ops,
          { type: "line", x1: 0, y1: y, x2: inner.w, y2: y, widthPt: lw },
          { type: "line", x1: inner.w, y1: y, x2: inner.w - head, y2: y - head * 0.55, widthPt: lw },
          { type: "line", x1: inner.w, y1: y, x2: inner.w - head, y2: y + head * 0.55, widthPt: lw },
        ],
      };
    }
    case "overline": {
      const inner = layoutSeq(node.main, fontPt);
      const y = -(inner.asc + fontPt * 0.14);
      return {
        w: inner.w,
        asc: inner.asc + fontPt * 0.24,
        desc: inner.desc,
        ops: [
          ...inner.ops,
          { type: "line", x1: 0, y1: y, x2: inner.w, y2: y, widthPt: Math.max(0.6, fontPt * 0.05) },
        ],
      };
    }
    case "fence": {
      const inner = layoutSeq(node.main, fontPt);
      const fencePt = Math.max(fontPt, (inner.asc + inner.desc) * 1.02);
      const left = layoutNode(charNode(node.left), fencePt);
      const right = layoutNode(charNode(node.right), fencePt);
      const innerBox = shiftBox(inner, left.w, 0);
      const rightBox = shiftBox(right, left.w + inner.w, (inner.asc - inner.desc) / 2 - (right.asc - right.desc) / 2);
      const leftBox = shiftBox(left, 0, (inner.asc - inner.desc) / 2 - (left.asc - left.desc) / 2);
      return {
        w: left.w + inner.w + right.w,
        asc: Math.max(inner.asc, left.asc),
        desc: Math.max(inner.desc, left.desc),
        ops: [...leftBox.ops, ...innerBox.ops, ...rightBox.ops],
      };
    }
  }
}

/** Bố cục hoàn chỉnh (tọa độ từ mép trên-trái) cho ảnh xem trước. */
export function layoutFormula(items: MtNode[], fontPt = 12): FormulaLayout {
  const box = layoutSeq(items, fontPt);
  const padX = fontPt * 0.12;
  const padY = fontPt * 0.1;
  const ops = box.ops.map((op) =>
    op.type === "text"
      ? { ...op, x: op.x + padX, y: op.y + box.asc + padY }
      : {
          ...op,
          x1: op.x1 + padX, x2: op.x2 + padX,
          y1: op.y1 + box.asc + padY, y2: op.y2 + box.asc + padY,
        }
  );
  return {
    widthPt: box.w + padX * 2,
    heightPt: box.asc + box.desc + padY * 2,
    ascentPt: box.asc + padY,
    ops,
  };
}

// ---------------------------------------------------------------------------
// Ảnh xem trước WMF (Placeable) + SVG (để render PNG thử nghiệm)
// ---------------------------------------------------------------------------

const WMF_UNITS_PER_PT = 100;

function wmfRecord(func: number, payload: Buffer): Buffer {
  const words = 3 + Math.ceil(payload.length / 2);
  const rec = Buffer.alloc(words * 2);
  rec.writeUInt32LE(words, 0);
  rec.writeUInt16LE(func, 4);
  payload.copy(rec, 6);
  return rec;
}

function i16buf(...vals: number[]): Buffer {
  const b = Buffer.alloc(vals.length * 2);
  vals.forEach((v, k) => b.writeInt16LE(Math.round(v), k * 2));
  return b;
}

/** Placeable WMF vẽ bố cục công thức (chữ Times/Symbol + nét thẳng). */
export function buildPreviewWmf(layout: FormulaLayout): Buffer {
  const U = WMF_UNITS_PER_PT;
  const W = Math.ceil(layout.widthPt * U);
  const H = Math.ceil(layout.heightPt * U);
  const records: Buffer[] = [];
  // SetMapMode MM_ANISOTROPIC (8), SetWindowOrg/Ext.
  records.push(wmfRecord(0x0103, i16buf(8)));
  records.push(wmfRecord(0x020b, i16buf(0, 0))); // SetWindowOrg y,x
  records.push(wmfRecord(0x020c, i16buf(H, W))); // SetWindowExt y,x
  records.push(wmfRecord(0x0102, i16buf(1))); // SetBkMode transparent
  records.push(wmfRecord(0x0209, Buffer.from([0, 0, 0, 0]))); // SetTextColor black
  records.push(wmfRecord(0x012e, i16buf(0x18))); // SetTextAlign TA_BASELINE|TA_LEFT

  let objectIndex = 0;
  const createFont = (fontPt: number, italic: boolean, face: string): number => {
    const logfont = Buffer.alloc(50);
    logfont.writeInt16LE(-Math.round(fontPt * U), 0); // height
    logfont.writeInt16LE(0, 2); // width
    logfont.writeInt16LE(0, 4); // escapement
    logfont.writeInt16LE(0, 6); // orientation
    logfont.writeInt16LE(400, 8); // weight
    logfont[10] = italic ? 1 : 0;
    logfont[13] = face === "Symbol" ? 2 : 0; // charset: SYMBOL_CHARSET=2
    logfont[18 + 0] = 0;
    Buffer.from(face, "latin1").copy(logfont, 18);
    records.push(wmfRecord(0x02fb, logfont)); // CreateFontIndirect
    const idx = objectIndex++;
    records.push(wmfRecord(0x012d, i16buf(idx))); // SelectObject
    return idx;
  };
  const createPen = (widthPt: number): number => {
    const pen = Buffer.alloc(10);
    pen.writeUInt16LE(0, 0); // PS_SOLID
    pen.writeInt16LE(Math.max(1, Math.round(widthPt * U)), 2); // width x
    pen.writeInt16LE(0, 4); // width y
    // color black at 6..9
    records.push(wmfRecord(0x02fa, pen)); // CreatePenIndirect
    const idx = objectIndex++;
    records.push(wmfRecord(0x012d, i16buf(idx)));
    return idx;
  };
  const deleteObject = (idx: number) => {
    records.push(wmfRecord(0x01f0, i16buf(idx)));
  };

  for (const op of layout.ops) {
    if (op.type === "text") {
      const idx = createFont(op.fontPt, op.italic, op.font);
      const textBuf = Buffer.from(op.text, "latin1");
      const payload = Buffer.alloc(8 + textBuf.length + (textBuf.length % 2));
      payload.writeInt16LE(Math.round(op.y * U), 0); // y (baseline)
      payload.writeInt16LE(Math.round(op.x * U), 2); // x
      payload.writeUInt16LE(textBuf.length, 4); // count
      payload.writeUInt16LE(0, 6); // options
      textBuf.copy(payload, 8);
      records.push(wmfRecord(0x0a32, payload)); // ExtTextOut
      deleteObject(idx);
    } else {
      const idx = createPen(op.widthPt);
      records.push(wmfRecord(0x0214, i16buf(op.y1 * U, op.x1 * U))); // MoveTo y,x
      records.push(wmfRecord(0x0213, i16buf(op.y2 * U, op.x2 * U))); // LineTo y,x
      deleteObject(idx);
    }
  }
  records.push(wmfRecord(0x0000, Buffer.alloc(0))); // EOF

  const body = Buffer.concat(records);
  // Header WMF chuẩn (18 byte) sau Placeable header (22 byte).
  const header = Buffer.alloc(18);
  header.writeUInt16LE(1, 0); // type: memory
  header.writeUInt16LE(9, 2); // header size words
  header.writeUInt16LE(0x0300, 4); // version
  header.writeUInt32LE((18 + body.length) / 2, 6); // file size words
  header.writeUInt16LE(Math.max(1, objectIndex), 10); // num objects
  const maxRecord = Math.max(...records.map((r) => r.length / 2));
  header.writeUInt32LE(maxRecord, 12);
  header.writeUInt16LE(0, 16); // params

  const placeable = Buffer.alloc(22);
  placeable.writeUInt32LE(0x9ac6cdd7, 0); // key
  placeable.writeUInt16LE(0, 4); // handle
  placeable.writeInt16LE(0, 6); // left
  placeable.writeInt16LE(0, 8); // top
  placeable.writeInt16LE(W, 10); // right
  placeable.writeInt16LE(H, 12); // bottom
  placeable.writeUInt16LE(U * 72, 14); // units per inch (100/pt * 72)
  placeable.writeUInt32LE(0, 16); // reserved
  let checksum = 0;
  for (let k = 0; k < 10; k++) checksum ^= placeable.readUInt16LE(k * 2);
  placeable.writeUInt16LE(checksum, 20);

  return Buffer.concat([placeable, header, body]);
}

/** SVG tương đương bố cục (để render PNG xem trước thử nghiệm). */
export function buildPreviewSvg(layout: FormulaLayout, scale = 4): string {
  const W = Math.ceil(layout.widthPt * scale);
  const H = Math.ceil(layout.heightPt * scale);
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // Ký tự Symbol (latin1) -> Unicode tương đương cho SVG.
  const symbolToUnicode: Record<string, string> = {
    "\xa3": "≤", "\xb3": "≥", "\xb9": "≠", "\xbb": "≈", "\xb1": "±",
    "\xb4": "×", "\xb7": "·", "\xb8": "÷", "\xa5": "∞", "\xae": "→",
    "\xac": "←", "\xde": "⇒", "\xdb": "⇔", "\xce": "∈", "\xcf": "∉",
    "\xcc": "⊂", "\xc9": "⊃", "\xc8": "∪", "\xc7": "∩", "\xc6": "∅",
    "\x5e": "⊥", "\x7c": "∥", "\xd0": "∠", "\x02": "△", "\xe5": "∑",
    "\xd5": "∏", "\xf2": "∫", "\x22": "∀", "\x24": "∃", "\xb6": "∂",
    "\xb0": "∘", "\xc2": "ℝ",
    a: "α", b: "β", g: "γ", d: "δ", e: "ε", q: "θ", l: "λ", m: "μ",
    n: "ν", x: "ξ", p: "π", r: "ρ", s: "σ", t: "τ", f: "φ", w: "ω",
    G: "Γ", D: "Δ", Q: "Θ", L: "Λ", X: "Ξ", P: "Π", S: "Σ", F: "Φ", W: "Ω",
  };
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.widthPt} ${layout.heightPt}" width="${W}" height="${H}">`,
    `<rect x="0" y="0" width="${layout.widthPt}" height="${layout.heightPt}" fill="#ffffff"/>`,
  ];
  for (const op of layout.ops) {
    if (op.type === "text") {
      const text = op.font === "Symbol"
        ? [...op.text].map((c) => symbolToUnicode[c] ?? c).join("")
        : op.text;
      parts.push(
        `<text x="${op.x.toFixed(2)}" y="${op.y.toFixed(2)}" font-family="Times New Roman, Liberation Serif, serif" font-size="${op.fontPt}"${op.italic ? ' font-style="italic"' : ""} fill="#000000">${esc(text)}</text>`
      );
    } else {
      parts.push(
        `<line x1="${op.x1.toFixed(2)}" y1="${op.y1.toFixed(2)}" x2="${op.x2.toFixed(2)}" y2="${op.y2.toFixed(2)}" stroke="#000000" stroke-width="${op.widthPt}" stroke-linecap="round"/>`
      );
    }
  }
  parts.push("</svg>");
  return parts.join("");
}

/** Một công thức MathType hoàn chỉnh: OLE .bin + bố cục xem trước. */
export function buildMathTypeFormula(latex: string, fontPt = 12): {
  oleBin: Buffer;
  layout: FormulaLayout;
  wmf: Buffer;
} {
  const items = parseLatexSubset(latex);
  const layout = layoutFormula(items, fontPt);
  return {
    oleBin: buildOleObjectBin(items),
    layout,
    wmf: buildPreviewWmf(layout),
  };
}
