// Hình đề: chuyển ảnh nhúng data URI (base64) trong nội dung câu hỏi
// thành file ảnh thật trên Vercel Blob, nội dung chỉ giữ URL.
// Lý do: base64 trong Neon làm mỗi lần tải đề/ngân hàng phải chuyển
// hàng MB qua Neon, hết hạn mức network transfer 5 GB/tháng của gói
// miễn phí. Ảnh trên Blob tải thẳng từ CDN, Neon chỉ trả chữ + URL.
import { createHash } from "crypto";
import { put } from "@vercel/blob";
import { blobConfigured } from "./material-upload";

const DATA_URI_RE =
  /!\[([^\]]*)\]\((data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+)\)/g;

export interface FigureConvertResult<T> {
  value: T;
  converted: number;
  failed: number;
  bytesBefore: number;
  bytesAfter: number;
}

async function uploadFigure(dataUri: string): Promise<string | null> {
  const m = /^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUri);
  if (!m) return null;
  const raw = Buffer.from(m[2], "base64");
  // Nén + thu nhỏ: hình đề hiển thị tối đa ~560px, giữ 1200px cho nét
  // khi in/xuất Word. WebP nhẹ hơn PNG nhiều với hình quét/cắt.
  let body: Buffer = raw;
  let ext = m[1] === "jpeg" ? "jpg" : m[1];
  let contentType = `image/${m[1]}`;
  try {
    const { default: sharp } = await import("sharp");
    const img = sharp(raw, { animated: false }).rotate();
    const meta = await img.metadata();
    const pipeline =
      meta.width && meta.width > 1200
        ? img.resize({ width: 1200, withoutEnlargement: true })
        : img;
    const webp = await pipeline.webp({ quality: 82 }).toBuffer();
    if (webp.length < raw.length) {
      body = webp;
      ext = "webp";
      contentType = "image/webp";
    }
  } catch {
    // sharp lỗi (ảnh lạ) thì tải nguyên bản.
  }
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 32);
  const blob = await put(`hinh-de/${hash}.${ext}`, body, {
    access: "public",
    contentType,
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 31536000,
  });
  return blob.url;
}

/**
 * Quét sâu mọi chuỗi trong object (parts đề, content câu hỏi), thay
 * ![hình](data:image/...;base64,...) bằng ![hình](https://...blob...).
 * Ảnh giống nhau chỉ tải một lần. Blob chưa cấu hình / tải lỗi thì giữ
 * nguyên data URI (đề vẫn dùng được) và đếm vào failed.
 */
export async function convertFiguresToBlob<T>(
  input: T
): Promise<FigureConvertResult<T>> {
  const stats = { converted: 0, failed: 0, bytesBefore: 0, bytesAfter: 0 };
  if (!blobConfigured()) {
    const text = JSON.stringify(input) ?? "";
    const n = (text.match(/data:image\//g) || []).length;
    return { value: input, converted: 0, failed: n, bytesBefore: 0, bytesAfter: 0 };
  }
  const cache = new Map<string, string | null>();
  async function convertString(s: string): Promise<string> {
    if (!s.includes("data:image/")) return s;
    const matches = [...s.matchAll(DATA_URI_RE)];
    let out = s;
    for (const match of matches) {
      const dataUri = match[2];
      if (!cache.has(dataUri)) {
        try {
          cache.set(dataUri, await uploadFigure(dataUri));
        } catch {
          cache.set(dataUri, null);
        }
      }
      const url = cache.get(dataUri);
      if (url) {
        out = out.split(match[0]).join(`![${match[1] || "hình"}](${url})`);
        stats.converted++;
        stats.bytesBefore += dataUri.length;
        stats.bytesAfter += url.length;
      } else {
        stats.failed++;
      }
    }
    return out;
  }
  async function walk(v: unknown): Promise<unknown> {
    if (typeof v === "string") return convertString(v);
    if (Array.isArray(v)) {
      const arr: unknown[] = [];
      for (const item of v) arr.push(await walk(item));
      return arr;
    }
    if (v && typeof v === "object") {
      const obj: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        obj[k] = await walk(val);
      }
      return obj;
    }
    return v;
  }
  const value = (await walk(input)) as T;
  return { value, ...stats };
}

export function countDataUriFigures(input: unknown): number {
  const text = typeof input === "string" ? input : JSON.stringify(input) ?? "";
  return (text.match(/data:image\//g) || []).length;
}
