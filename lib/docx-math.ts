// Đọc file Word (.docx) thành text, giữ công thức Toán dạng LaTeX $...$.
//
// Vì sao cần file này: mammoth.extractRawText bỏ mất toàn bộ công thức
// MathType (đối tượng OLE Equation.DSMT4) — mà đề Toán của giáo viên
// gần như luôn soạn bằng MathType, nên text trích ra mất hết công thức.
//
// Cách đọc: mở gói .docx (zip) bằng jszip, duyệt word/document.xml theo
// đúng thứ tự tài liệu:
// - đoạn văn / run chữ / tab / xuống dòng -> text thường;
// - công thức OMML (m:oMath, chèn bằng Equation của Word) -> LaTeX;
// - đối tượng OLE MathType -> theo quan hệ trong document.xml.rels tới
//   word/embeddings/oleObject*.bin, mở compound file (CFB), lấy stream
//   "Equation Native", bỏ header 28 byte rồi chuyển MTEF -> LaTeX
//   (xem lib/mtef.ts).
// Không cần Gemini key. Công thức nào hỏng thì bỏ qua công thức đó,
// không làm hỏng cả file (lib/files.ts còn lớp dự phòng mammoth).

import JSZip from "jszip";
import { latexChar, latexText, mtefToLatex } from "./mtef";

export interface DocxMathStats {
  /** Số đối tượng OLE MathType gặp trong tài liệu. */
  oleFound: number;
  /** Số công thức MathType chuyển LaTeX thành công. */
  oleOk: number;
  /** Lý do thất bại (gộp theo thông điệp lỗi). */
  oleFailures: Record<string, number>;
  /** Số công thức OMML (Equation của Word) đã chuyển. */
  ommlOk: number;
  /** Số ảnh công thức MathType dạng WMF/EMF (dán như hình) gặp trong tài liệu. */
  pictureMathFound: number;
  /** Số ảnh công thức MathType chuyển LaTeX thành công (qua comment AppsMFCC). */
  pictureMathOk: number;
}

export interface DocxMathResult {
  text: string;
  stats: DocxMathStats;
}

// ---------------------------------------------------------------------------
// CFB (Compound File Binary) — đọc stream trong file .bin của OLE.
// Chỉ đọc: FAT, miniFAT, thư mục; đủ để lấy stream "Equation Native".
// ---------------------------------------------------------------------------

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE_SECTOR = 0xffffffff;

function readCfbStream(buf: Buffer, streamName: string): Buffer {
  if (buf.length < 512 || CFB_SIGNATURE.some((b, i) => buf[i] !== b)) {
    throw new Error("CFB: không phải compound file");
  }
  const u16 = (off: number) => buf.readUInt16LE(off);
  const u32 = (off: number) => buf.readUInt32LE(off);
  const sectorSize = 1 << u16(30);
  const miniSectorSize = 1 << u16(32);
  const firstDirSector = u32(48);
  const miniCutoff = u32(56);
  const firstMiniFatSector = u32(60);
  const numMiniFatSectors = u32(64);
  const firstDifatSector = u32(68);

  const sector = (id: number): Buffer => {
    const start = (id + 1) * sectorSize;
    if (id >= END_OF_CHAIN || start >= buf.length) {
      throw new Error("CFB: sector ngoài phạm vi");
    }
    return buf.subarray(start, Math.min(buf.length, start + sectorSize));
  };

  // DIFAT: 109 mục trong header + chuỗi sector DIFAT mở rộng.
  const fatSectorIds: number[] = [];
  for (let i = 0; i < 109; i++) {
    const id = u32(76 + i * 4);
    if (id !== FREE_SECTOR) fatSectorIds.push(id);
  }
  let difatId = firstDifatSector;
  let guard = 0;
  while (difatId < END_OF_CHAIN && guard++ < 10000) {
    const sec = sector(difatId);
    const per = sectorSize / 4 - 1;
    for (let i = 0; i < per; i++) {
      const id = sec.readUInt32LE(i * 4);
      if (id !== FREE_SECTOR) fatSectorIds.push(id);
    }
    difatId = sec.readUInt32LE(per * 4);
  }

  const fat: number[] = [];
  for (const id of fatSectorIds) {
    const sec = sector(id);
    for (let i = 0; i + 4 <= sec.length; i += 4) {
      fat.push(sec.readUInt32LE(i));
    }
  }

  const readChain = (startId: number): Buffer => {
    const parts: Buffer[] = [];
    let id = startId;
    let steps = 0;
    while (id < END_OF_CHAIN) {
      if (++steps > fat.length + 1) throw new Error("CFB: chuỗi sector vòng lặp");
      parts.push(sector(id));
      id = fat[id] ?? END_OF_CHAIN;
    }
    return Buffer.concat(parts);
  };

  // Thư mục: mỗi mục 128 byte.
  interface DirEntry {
    name: string;
    type: number;
    startSector: number;
    size: number;
  }
  const dirData = readChain(firstDirSector);
  const entries: DirEntry[] = [];
  for (let off = 0; off + 128 <= dirData.length; off += 128) {
    const nameLen = dirData.readUInt16LE(off + 64);
    if (nameLen < 2) continue;
    const name = dirData
      .subarray(off, off + nameLen - 2)
      .toString("utf16le");
    entries.push({
      name,
      type: dirData[off + 66],
      startSector: dirData.readUInt32LE(off + 116),
      size: Number(dirData.readBigUInt64LE(off + 120)),
    });
  }

  const target = entries.find(
    (e) => e.type === 2 && e.name.trim().toLowerCase() === streamName.toLowerCase()
  );
  if (!target) throw new Error(`CFB: không có stream "${streamName}"`);

  if (target.size >= miniCutoff) {
    return readChain(target.startSector).subarray(0, target.size);
  }

  // Stream nhỏ nằm trong mini stream của root entry, qua miniFAT.
  const root = entries.find((e) => e.type === 5);
  if (!root) throw new Error("CFB: thiếu root entry");
  const miniStream = readChain(root.startSector).subarray(0, root.size);
  const miniFat: number[] = [];
  if (numMiniFatSectors > 0 && firstMiniFatSector < END_OF_CHAIN) {
    const mfData = readChain(firstMiniFatSector);
    for (let i = 0; i + 4 <= mfData.length; i += 4) {
      miniFat.push(mfData.readUInt32LE(i));
    }
  }
  const parts: Buffer[] = [];
  let id = target.startSector;
  let steps = 0;
  while (id < END_OF_CHAIN) {
    if (++steps > miniFat.length + 1) {
      throw new Error("CFB: chuỗi mini sector vòng lặp");
    }
    const start = id * miniSectorSize;
    parts.push(
      miniStream.subarray(start, Math.min(miniStream.length, start + miniSectorSize))
    );
    id = miniFat[id] ?? END_OF_CHAIN;
  }
  return Buffer.concat(parts).subarray(0, target.size);
}

// ---------------------------------------------------------------------------
// XML tối giản: đủ để duyệt document.xml (giữ nguyên tiền tố namespace).
// ---------------------------------------------------------------------------

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: (XmlNode | string)[];
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) =>
      String.fromCodePoint(parseInt(h, 16))
    )
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseXml(xml: string): XmlNode {
  const root: XmlNode = { tag: "#root", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  let i = 0;
  const pushText = (raw: string) => {
    if (raw) stack[stack.length - 1].children.push(decodeEntities(raw));
  };
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) {
      pushText(xml.slice(i));
      break;
    }
    pushText(xml.slice(i, lt));
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt);
      i = end < 0 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt);
      const text = end < 0 ? xml.slice(lt + 9) : xml.slice(lt + 9, end);
      stack[stack.length - 1].children.push(text);
      i = end < 0 ? xml.length : end + 3;
      continue;
    }
    const gt = xml.indexOf(">", lt);
    if (gt < 0) break;
    const inside = xml.slice(lt + 1, gt);
    i = gt + 1;
    if (inside.startsWith("?") || inside.startsWith("!")) continue;
    if (inside.startsWith("/")) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const selfClosing = inside.endsWith("/");
    const body = selfClosing ? inside.slice(0, -1) : inside;
    const spaceAt = body.search(/\s/);
    const tag = spaceAt < 0 ? body : body.slice(0, spaceAt);
    const attrs: Record<string, string> = {};
    if (spaceAt >= 0) {
      const attrRe = /([\w:.-]+)\s*=\s*"([^"]*)"|([\w:.-]+)\s*=\s*'([^']*)'/g;
      let m: RegExpExecArray | null;
      while ((m = attrRe.exec(body.slice(spaceAt))) !== null) {
        attrs[m[1] ?? m[3]] = decodeEntities(m[2] ?? m[4] ?? "");
      }
    }
    const node: XmlNode = { tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

function childElements(node: XmlNode, tag?: string): XmlNode[] {
  const els = node.children.filter(
    (c): c is XmlNode => typeof c !== "string"
  );
  return tag ? els.filter((e) => e.tag === tag) : els;
}

function firstChild(node: XmlNode, tag: string): XmlNode | undefined {
  return childElements(node, tag)[0];
}

function textOf(node: XmlNode): string {
  let out = "";
  for (const c of node.children) {
    out += typeof c === "string" ? c : textOf(c);
  }
  return out;
}

/** Giá trị thuộc tính m:val / w:val của phần tử con thuộc tính OMML. */
function propVal(node: XmlNode | undefined, tag: string): string | undefined {
  if (!node) return undefined;
  const el = firstChild(node, tag);
  return el?.attrs["m:val"] ?? el?.attrs["w:val"];
}

// ---------------------------------------------------------------------------
// OMML (m:oMath) -> LaTeX
// ---------------------------------------------------------------------------

const OMML_ACCENT: Record<string, string> = {
  "\u0300": "\\grave",
  "\u0301": "\\acute",
  "\u0302": "\\hat",
  "\u0303": "\\tilde",
  "\u0304": "\\bar",
  "\u0306": "\\breve",
  "\u0307": "\\dot",
  "\u0308": "\\ddot",
  "\u030a": "\\mathring",
  "\u030c": "\\check",
  "\u20d7": "\\vec",
  "\u20d6": "\\overleftarrow",
  "\u20d7 ": "\\vec",
  "→": "\\vec",
  "^": "\\hat",
  "~": "\\tilde",
  "¯": "\\bar",
};

function ommlChildren(node: XmlNode): string {
  return childElements(node)
    .filter((c) => !c.tag.endsWith("Pr"))
    .map(ommlNode)
    .join("");
}

function ommlSlot(node: XmlNode, tag: string): string {
  const el = firstChild(node, tag);
  return el ? ommlChildren(el).trim() : "";
}

function ommlNode(node: XmlNode): string {
  switch (node.tag) {
    case "m:oMath":
    case "m:oMathPara":
      return ommlChildren(node);
    case "m:r": {
      const t = childElements(node, "m:t")
        .map(textOf)
        .join("");
      const sty = propVal(firstChild(node, "m:rPr"), "m:sty");
      const converted = latexText(t);
      // Chữ đứng (plain) như tên điểm/hàm: giữ \mathrm cho rõ.
      if (sty === "p" && /^[A-Za-z]+$/.test(t) && t.length > 1) {
        return `\\mathrm{${t}}`;
      }
      return converted;
    }
    case "m:f": {
      const num = ommlSlot(node, "m:num");
      const den = ommlSlot(node, "m:den");
      const type = propVal(firstChild(node, "m:fPr"), "m:type");
      if (type === "noBar") return `\\binom{${num}}{${den}}`;
      if (type === "skw" || type === "lin") return `{${num}}/{${den}}`;
      return `\\frac{${num}}{${den}}`;
    }
    case "m:rad": {
      const deg = ommlSlot(node, "m:deg");
      const e = ommlSlot(node, "m:e");
      const degHide = propVal(firstChild(node, "m:radPr"), "m:degHide");
      return deg && degHide !== "1" && degHide !== "true"
        ? `\\sqrt[${deg}]{${e}}`
        : `\\sqrt{${e}}`;
    }
    case "m:sSup":
      return `${ommlSlot(node, "m:e")}^{${ommlSlot(node, "m:sup")}}`;
    case "m:sSub":
      return `${ommlSlot(node, "m:e")}_{${ommlSlot(node, "m:sub")}}`;
    case "m:sSubSup":
      return `${ommlSlot(node, "m:e")}_{${ommlSlot(node, "m:sub")}}^{${ommlSlot(node, "m:sup")}}`;
    case "m:sPre":
      return `{}_{${ommlSlot(node, "m:sub")}}^{${ommlSlot(node, "m:sup")}}${ommlSlot(node, "m:e")}`;
    case "m:nary": {
      const pr = firstChild(node, "m:naryPr");
      const chr = propVal(pr, "m:chr") ?? "∫";
      const op = latexChar(chr.codePointAt(0) ?? 0x222b).trim();
      const sub = ommlSlot(node, "m:sub");
      const sup = ommlSlot(node, "m:sup");
      const e = ommlSlot(node, "m:e");
      const limLoc = propVal(pr, "m:limLoc");
      const limits = limLoc === "undOvr" ? "\\limits" : "";
      return `${op}${limits}${sub ? `_{${sub}}` : ""}${sup ? `^{${sup}}` : ""} ${e}`;
    }
    case "m:d": {
      const pr = firstChild(node, "m:dPr");
      const beg = propVal(pr, "m:begChr") ?? "(";
      const end = propVal(pr, "m:endChr") ?? ")";
      const sep = propVal(pr, "m:sepChr") ?? "|";
      const parts = childElements(node, "m:e").map((e) =>
        ommlChildren(e).trim()
      );
      const fence = (c: string) =>
        c === "{" ? "\\{" : c === "}" ? "\\}" : c === "" ? "." : latexChar(c.codePointAt(0) ?? 0).trim() || ".";
      return `\\left${fence(beg)} ${parts.join(` ${sep} `)} \\right${fence(end)}`;
    }
    case "m:func": {
      const name = ommlSlot(node, "m:fName");
      const e = ommlSlot(node, "m:e");
      const plain = name.replace(/\\mathrm\{([^}]*)\}/g, "$1").trim();
      const known = [
        "sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh",
        "log", "ln", "lim", "max", "min", "exp", "det", "gcd", "deg",
        "arcsin", "arccos", "arctan",
      ];
      if (known.includes(plain)) return `\\${plain} ${e}`;
      return `${name} ${e}`;
    }
    case "m:limLow": {
      const e = ommlSlot(node, "m:e");
      const lim = ommlSlot(node, "m:lim");
      const plain = e.replace(/\\mathrm\{([^}]*)\}/g, "$1").trim();
      if (/^lim$/i.test(plain)) return `\\lim_{${lim}} `;
      return `\\underset{${lim}}{${e}}`;
    }
    case "m:limUpp": {
      const e = ommlSlot(node, "m:e");
      const lim = ommlSlot(node, "m:lim");
      return `\\overset{${lim}}{${e}}`;
    }
    case "m:acc": {
      const chr = propVal(firstChild(node, "m:accPr"), "m:chr") ?? "\u0302";
      const cmd = OMML_ACCENT[chr] ?? "\\hat";
      return `${cmd}{${ommlSlot(node, "m:e")}}`;
    }
    case "m:bar": {
      const pos = propVal(firstChild(node, "m:barPr"), "m:pos");
      return pos === "bot"
        ? `\\underline{${ommlSlot(node, "m:e")}}`
        : `\\overline{${ommlSlot(node, "m:e")}}`;
    }
    case "m:groupChr": {
      const pr = firstChild(node, "m:groupChrPr");
      const pos = propVal(pr, "m:pos");
      const chr = propVal(pr, "m:chr") ?? "⏟";
      const e = ommlSlot(node, "m:e");
      if (chr.includes("⏞") || pos === "top") return `\\overbrace{${e}}`;
      return `\\underbrace{${e}}`;
    }
    case "m:m": {
      const rows = childElements(node, "m:mr").map((mr) =>
        childElements(mr, "m:e")
          .map((e) => ommlChildren(e).trim())
          .join(" & ")
      );
      const cols = Math.max(
        1,
        ...childElements(node, "m:mr").map((mr) => childElements(mr, "m:e").length)
      );
      return `\\begin{array}{${"c".repeat(cols)}} ${rows.join(" \\\\ ")} \\end{array}`;
    }
    case "m:eqArr": {
      const rows = childElements(node, "m:e").map((e) =>
        ommlChildren(e).trim()
      );
      return `\\begin{array}{l} ${rows.join(" \\\\ ")} \\end{array}`;
    }
    case "m:borderBox":
      return `\\boxed{${ommlSlot(node, "m:e")}}`;
    case "m:phant":
    case "m:box":
    case "m:e":
    case "m:num":
    case "m:den":
    case "m:deg":
    case "m:sub":
    case "m:sup":
    case "m:lim":
    case "m:fName":
      return ommlChildren(node);
    default:
      if (node.tag.endsWith("Pr")) return "";
      return ommlChildren(node);
  }
}

// ---------------------------------------------------------------------------
// Duyệt document.xml
// ---------------------------------------------------------------------------

interface WalkContext {
  rels: Map<string, string>;
  zip: JSZip;
  stats: DocxMathStats;
  oleCache: Map<string, string | Error>;
  /**
   * Ngăn xếp trạng thái field (w:fldChar): true = đang ở phần lệnh
   * (giữa begin và separate) — phần này không hiển thị, phải bỏ qua.
   * MathType chèn công thức qua field QUOTE: OMML nằm ở phần lệnh,
   * đối tượng OLE hiển thị nằm ở phần kết quả; lấy cả hai sẽ trùng.
   */
  fieldStack: boolean[];
  /** Độ sâu trong w:object (để không đọc trùng ảnh xem trước của OLE). */
  objectDepth: number;
  /** Đánh số tự động của đoạn văn (numbering.xml). */
  numbering: NumberingState;
}

interface NumberingLevel {
  start: number;
  format: string;
  text: string;
}

interface NumberingState {
  /** numId -> các cấp của abstractNum tương ứng. */
  levelsByNumId: Map<string, Map<number, NumberingLevel>>;
  /** numId -> bộ đếm hiện tại theo cấp. */
  counters: Map<string, (number | undefined)[]>;
  /** styleId -> numPr kế thừa từ style (nếu có). */
  styleNumPr: Map<string, { numId: string; ilvl: number }>;
}

async function oleToLatex(
  ctx: WalkContext,
  node: XmlNode,
  previewRid?: string
): Promise<string> {
  const progId = node.attrs["ProgID"] ?? "";
  if (!/^Equation\./i.test(progId)) return "";
  ctx.stats.oleFound++;
  // Ảnh xem trước WMF là nội dung thật hiển thị/in trong Word và cũng
  // nhúng MTEF (AppsMFCC). Ưu tiên nó: dữ liệu OLE nhúng đôi khi bị cũ
  // sau khi sao chép công thức (đã gặp đề thật: OLE chứa tích phân trong
  // khi hình hiển thị là mặt phẳng (Oyz)).
  if (previewRid) {
    const fromPreview = await tryPictureMath(ctx, previewRid);
    if (fromPreview) {
      ctx.stats.oleOk++;
      return fromPreview;
    }
  }
  const rid = node.attrs["r:id"];
  const target = rid ? ctx.rels.get(rid) : undefined;
  if (!target) {
    ctx.stats.oleFailures["không tìm thấy quan hệ OLE"] =
      (ctx.stats.oleFailures["không tìm thấy quan hệ OLE"] ?? 0) + 1;
    return "";
  }
  const cached = ctx.oleCache.get(target);
  if (cached instanceof Error) {
    ctx.stats.oleFailures[cached.message] =
      (ctx.stats.oleFailures[cached.message] ?? 0) + 1;
    return "";
  }
  if (typeof cached === "string") {
    ctx.stats.oleOk++;
    return cached;
  }
  try {
    const path = target.startsWith("/")
      ? target.slice(1)
      : `word/${target.replace(/^\.\//, "")}`;
    const file =
      ctx.zip.file(path) ??
      ctx.zip.file(path.replace("word/word/", "word/")) ??
      ctx.zip.file(target);
    if (!file) throw new Error(`thiếu file nhúng ${target}`);
    const bin = await file.async("nodebuffer");
    const stream = readCfbStream(bin, "Equation Native");
    // 28 byte đầu là EQNOLEFILEHDR, phần còn lại là body MTEF.
    if (stream.length <= 28) throw new Error("stream Equation Native quá ngắn");
    const latex = mtefToLatex(stream.subarray(28));
    const wrapped = `$${latex}$`;
    ctx.oleCache.set(target, wrapped);
    ctx.stats.oleOk++;
    return wrapped;
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    ctx.oleCache.set(target, e);
    ctx.stats.oleFailures[e.message] =
      (ctx.stats.oleFailures[e.message] ?? 0) + 1;
    return "";
  }
}

/**
 * Ảnh công thức MathType dán như hình (WMF/EMF): MathType nhúng sẵn dữ
 * liệu MTEF trong comment "AppsMFCC" của metafile, nên vẫn chuyển được
 * sang LaTeX. Hình vẽ thường (đồ thị...) trả dấu "[hình vẽ]".
 */
/** Thử chuyển ảnh WMF/EMF MathType thành $LaTeX$; null nếu không phải. */
async function tryPictureMath(
  ctx: WalkContext,
  rid: string | undefined
): Promise<string | null> {
  const target = rid ? ctx.rels.get(rid) : undefined;
  if (!target) return null;
  const cached = ctx.oleCache.get(`pic:${target}`);
  if (typeof cached === "string") return cached;
  if (cached instanceof Error) return null;
  try {
    const path = target.startsWith("/")
      ? target.slice(1)
      : `word/${target.replace(/^\.\//, "")}`;
    const file = ctx.zip.file(path) ?? ctx.zip.file(target);
    if (!file) return null;
    const data = await file.async("nodebuffer");
    const marker = data.indexOf("AppsMFCC");
    if (marker < 0) return null;
    // Sau marker: uint16 phiên bản, uint32 độ dài MTEF, uint32 dự phòng,
    // chuỗi "Design Science, Inc." kết thúc bằng 0, rồi body MTEF.
    const mtefLength = data.readUInt32LE(marker + 10);
    const sigEnd = data.indexOf(0, marker + 18);
    if (sigEnd < 0) throw new Error("WMF MathType: thiếu chữ ký");
    const start = sigEnd + 1;
    const latex = mtefToLatex(data.subarray(start, start + mtefLength));
    const wrapped = `$${latex}$`;
    ctx.oleCache.set(`pic:${target}`, wrapped);
    return wrapped;
  } catch (err) {
    ctx.oleCache.set(
      `pic:${target}`,
      err instanceof Error ? err : new Error(String(err))
    );
    return null;
  }
}

async function pictureToLatex(
  ctx: WalkContext,
  rid: string | undefined
): Promise<string> {
  const latex = await tryPictureMath(ctx, rid);
  if (latex) {
    ctx.stats.pictureMathFound++;
    ctx.stats.pictureMathOk++;
    return latex;
  }
  // Có marker AppsMFCC mà chuyển lỗi thì vẫn tính là ảnh công thức hỏng.
  const target = rid ? ctx.rels.get(rid) : undefined;
  if (target && ctx.oleCache.get(`pic:${target}`) instanceof Error) {
    ctx.stats.pictureMathFound++;
  }
  return "[hình vẽ]";
}

function findDescendant(node: XmlNode, tag: string): XmlNode | undefined {
  for (const c of childElements(node)) {
    if (c.tag === tag) return c;
    const found = findDescendant(c, tag);
    if (found) return found;
  }
  return undefined;
}

function formatCounter(value: number, format: string): string {
  switch (format) {
    case "upperLetter":
    case "lowerLetter": {
      let n = value;
      let s = "";
      while (n > 0) {
        n--;
        s = String.fromCharCode(65 + (n % 26)) + s;
        n = Math.floor(n / 26);
      }
      return format === "lowerLetter" ? s.toLowerCase() : s;
    }
    case "upperRoman":
    case "lowerRoman": {
      const table: [number, string][] = [
        [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
        [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
        [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
      ];
      let n = value;
      let s = "";
      for (const [v, r] of table) {
        while (n >= v) {
          s += r;
          n -= v;
        }
      }
      return format === "lowerRoman" ? s.toLowerCase() : s;
    }
    default:
      return String(value);
  }
}

/** Nhãn đánh số tự động của đoạn văn (vd "Câu 1:") nếu có. */
function paragraphLabel(ctx: WalkContext, p: XmlNode): string {
  const pPr = firstChild(p, "w:pPr");
  if (!pPr) return "";
  let numId: string | undefined;
  let ilvl = 0;
  const numPr = firstChild(pPr, "w:numPr");
  if (numPr) {
    numId = propVal(numPr, "w:numId");
    ilvl = Number(propVal(numPr, "w:ilvl") ?? 0) || 0;
  } else {
    const styleId = propVal(pPr, "w:pStyle");
    const fromStyle = styleId
      ? ctx.numbering.styleNumPr.get(styleId)
      : undefined;
    if (fromStyle) {
      numId = fromStyle.numId;
      ilvl = fromStyle.ilvl;
    }
  }
  if (!numId || numId === "0") return "";
  const levels = ctx.numbering.levelsByNumId.get(numId);
  const level = levels?.get(ilvl);
  if (!levels || !level || level.format === "none") return "";
  if (level.format === "bullet") return "• ";

  let counters = ctx.numbering.counters.get(numId);
  if (!counters) {
    counters = new Array(9).fill(undefined);
    ctx.numbering.counters.set(numId, counters);
  }
  counters[ilvl] = (counters[ilvl] ?? level.start - 1) + 1;
  for (let i = ilvl + 1; i < counters.length; i++) counters[i] = undefined;

  const label = level.text.replace(/%([1-9])/g, (_, d: string) => {
    const lv = Number(d) - 1;
    const lvl = levels.get(lv);
    const value = counters[lv] ?? lvl?.start ?? 1;
    return formatCounter(value, lvl?.format ?? "decimal");
  });
  return label ? `${label} ` : "";
}

async function walkNode(ctx: WalkContext, node: XmlNode): Promise<string> {
  // Theo dõi field: bỏ qua mọi nội dung ở phần lệnh (begin -> separate).
  if (node.tag === "w:fldChar") {
    const type = node.attrs["w:fldCharType"];
    if (type === "begin") ctx.fieldStack.push(true);
    else if (type === "separate") {
      if (ctx.fieldStack.length > 0) {
        ctx.fieldStack[ctx.fieldStack.length - 1] = false;
      }
    } else if (type === "end") {
      ctx.fieldStack.pop();
    }
    return "";
  }
  if (ctx.fieldStack.some(Boolean)) {
    // Vẫn phải duyệt sâu để bắt fldChar separate/end lồng bên trong.
    let out = "";
    for (const c of childElements(node)) out += await walkNode(ctx, c);
    void out;
    return "";
  }
  switch (node.tag) {
    case "w:p": {
      const label = paragraphLabel(ctx, node);
      let out = "";
      for (const c of childElements(node)) out += await walkNode(ctx, c);
      if (label && out.trim()) out = label + out.replace(/^\s+/, "");
      return `${out}\n`;
    }
    case "w:object": {
      const ole = findDescendant(node, "o:OLEObject");
      if (ole && /^Equation\./i.test(ole.attrs["ProgID"] ?? "")) {
        const preview = findDescendant(node, "v:imagedata");
        return oleToLatex(ctx, ole, preview?.attrs["r:id"]);
      }
      ctx.objectDepth++;
      let out = "";
      for (const c of childElements(node)) out += await walkNode(ctx, c);
      ctx.objectDepth--;
      return out;
    }
    case "w:drawing": {
      const blip = findDescendant(node, "a:blip");
      if (!blip) return "";
      return pictureToLatex(
        ctx,
        blip.attrs["r:embed"] ?? blip.attrs["r:link"]
      );
    }
    case "v:imagedata": {
      // Trong w:object đây chỉ là ảnh xem trước của OLE — bỏ qua.
      if (ctx.objectDepth > 0) return "";
      return pictureToLatex(ctx, node.attrs["r:id"]);
    }
    case "w:tr": {
      let out = "";
      for (const c of childElements(node)) out += await walkNode(ctx, c);
      return `${out}\n`;
    }
    case "w:tc": {
      let out = "";
      for (const c of childElements(node)) out += await walkNode(ctx, c);
      return `${out.replace(/\n+$/, "")}\t`;
    }
    case "w:t":
    case "w:delText":
      return textOf(node);
    case "w:tab":
      return "\t";
    case "w:br":
    case "w:cr":
      return "\n";
    case "w:noBreakHyphen":
      return "-";
    case "w:sym": {
      const charAttr = node.attrs["w:char"];
      if (charAttr) {
        const code = parseInt(charAttr, 16);
        if (Number.isFinite(code)) return String.fromCodePoint(code);
      }
      return "";
    }
    case "m:oMath":
    case "m:oMathPara": {
      const latex = ommlNode(node).replace(/\s+/g, " ").trim();
      if (!latex) return "";
      ctx.stats.ommlOk++;
      return `$${latex}$`;
    }
    case "o:OLEObject":
      return oleToLatex(ctx, node);
    case "w:instrText":
    case "w:fldChar":
    case "w:pPr":
    case "w:rPr":
    case "w:tblPr":
    case "w:trPr":
    case "w:tcPr":
    case "w:sectPr":
    case "w:bookmarkStart":
    case "w:bookmarkEnd":
    case "w:proofErr":
      return "";
    case "mc:AlternateContent": {
      // Chỉ lấy nhánh Choice đầu tiên, tránh trùng với Fallback.
      const choice = firstChild(node, "mc:Choice");
      if (!choice) return "";
      let out = "";
      for (const c of childElements(choice)) out += await walkNode(ctx, c);
      return out;
    }
    default: {
      let out = "";
      for (const c of childElements(node)) out += await walkNode(ctx, c);
      return out;
    }
  }
}

/**
 * Đọc .docx thành text kèm công thức LaTeX $...$ (MathType + OMML).
 * Ném Error nếu file không phải .docx hợp lệ — nơi gọi nên dự phòng
 * bằng mammoth để việc tải file không bao giờ bị chặn.
 */
export async function extractDocxWithMath(
  buffer: Buffer
): Promise<DocxMathResult> {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file("word/document.xml");
  if (!docFile) throw new Error("File .docx thiếu word/document.xml");
  const docXml = await docFile.async("string");

  const rels = new Map<string, string>();
  const relsFile = zip.file("word/_rels/document.xml.rels");
  if (relsFile) {
    const relsRoot = parseXml(await relsFile.async("string"));
    const collect = (n: XmlNode) => {
      if (n.tag === "Relationship" && n.attrs["Id"] && n.attrs["Target"]) {
        rels.set(n.attrs["Id"], n.attrs["Target"]);
      }
      for (const c of childElements(n)) collect(c);
    };
    collect(relsRoot);
  }

  // Đánh số tự động (vd "Câu 1:") từ numbering.xml + styles.xml.
  const numbering: NumberingState = {
    levelsByNumId: new Map(),
    counters: new Map(),
    styleNumPr: new Map(),
  };
  const numberingFile = zip.file("word/numbering.xml");
  if (numberingFile) {
    const numRoot = parseXml(await numberingFile.async("string"));
    const abstractLevels = new Map<string, Map<number, NumberingLevel>>();
    const startOverrides = new Map<string, Map<number, number>>();
    const numToAbstract = new Map<string, string>();
    const collectNum = (n: XmlNode) => {
      if (n.tag === "w:abstractNum" && n.attrs["w:abstractNumId"]) {
        const levels = new Map<number, NumberingLevel>();
        for (const lvl of childElements(n, "w:lvl")) {
          const ilvl = Number(lvl.attrs["w:ilvl"] ?? 0) || 0;
          levels.set(ilvl, {
            start: Number(propVal(lvl, "w:start") ?? 1) || 1,
            format: propVal(lvl, "w:numFmt") ?? "decimal",
            text: propVal(lvl, "w:lvlText") ?? "",
          });
        }
        abstractLevels.set(n.attrs["w:abstractNumId"], levels);
      }
      if (n.tag === "w:num" && n.attrs["w:numId"]) {
        const absId = propVal(n, "w:abstractNumId");
        if (absId) numToAbstract.set(n.attrs["w:numId"], absId);
        const overrides = new Map<number, number>();
        for (const ov of childElements(n, "w:lvlOverride")) {
          const ilvl = Number(ov.attrs["w:ilvl"] ?? 0) || 0;
          const start = propVal(ov, "w:startOverride");
          if (start) overrides.set(ilvl, Number(start) || 1);
        }
        if (overrides.size > 0) {
          startOverrides.set(n.attrs["w:numId"], overrides);
        }
      }
      for (const c of childElements(n)) collectNum(c);
    };
    collectNum(numRoot);
    for (const [numId, absId] of numToAbstract) {
      const levels = abstractLevels.get(absId);
      if (!levels) continue;
      const copied = new Map<number, NumberingLevel>();
      for (const [ilvl, lvl] of levels) {
        copied.set(ilvl, {
          ...lvl,
          start: startOverrides.get(numId)?.get(ilvl) ?? lvl.start,
        });
      }
      numbering.levelsByNumId.set(numId, copied);
    }
  }
  const stylesFile = zip.file("word/styles.xml");
  if (stylesFile) {
    const stylesRoot = parseXml(await stylesFile.async("string"));
    const collectStyle = (n: XmlNode) => {
      if (n.tag === "w:style" && n.attrs["w:styleId"]) {
        const numPr = firstChild(firstChild(n, "w:pPr") ?? n, "w:numPr");
        const numId = numPr ? propVal(numPr, "w:numId") : undefined;
        if (numPr && numId) {
          numbering.styleNumPr.set(n.attrs["w:styleId"], {
            numId,
            ilvl: Number(propVal(numPr, "w:ilvl") ?? 0) || 0,
          });
        }
      }
      for (const c of childElements(n)) collectStyle(c);
    };
    collectStyle(stylesRoot);
  }

  const stats: DocxMathStats = {
    oleFound: 0,
    oleOk: 0,
    oleFailures: {},
    ommlOk: 0,
    pictureMathFound: 0,
    pictureMathOk: 0,
  };
  const ctx: WalkContext = {
    rels,
    zip,
    stats,
    oleCache: new Map(),
    fieldStack: [],
    objectDepth: 0,
    numbering,
  };
  const root = parseXml(docXml);
  let text = "";
  for (const c of childElements(root)) text += await walkNode(ctx, c);

  text = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, stats };
}
