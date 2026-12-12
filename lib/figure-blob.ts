// BẢN THỬ NGHIỆM (hoclieudungchung-thu-nghiem) — không dùng cho trang thật.
// Hình đề: chuyển ảnh nhúng data URI (base64) thành file ảnh thật.
// Ưu tiên Cloudflare R2 (S3 API, ký SigV4 bằng crypto có sẵn, không thêm
// thư viện): R2 miễn phí 10 GB, tải ra không tính phí truyền, nên Neon
// không còn phải truyền hình. R2 chưa cấu hình hoặc lỗi thì dự phòng
// Vercel Blob. Cả hai đều không có thì giữ nguyên data URI (đề vẫn dùng
// được), nội dung trong Neon chỉ giữ URL khi chuyển thành công.
import { createHash, createHmac } from "crypto";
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

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBaseUrl: string;
}

function r2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET?.trim();
  const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBaseUrl)
    return null;
  return { accountId, accessKeyId, secretAccessKey, bucket, publicBaseUrl };
}

export function r2Configured(): boolean {
  return r2Config() !== null;
}

/** Kho hình đang dùng: R2 trước, Blob dự phòng, none = giữ data URI. */
export function figureStorageMode(): "r2" | "blob" | "none" {
  if (r2Configured()) return "r2";
  if (blobConfigured()) return "blob";
  return "none";
}

export function figureStorageConfigured(): boolean {
  return figureStorageMode() !== "none";
}

function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

/**
 * PUT một object lên R2 qua S3 API (path-style), ký AWS Signature V4.
 * Endpoint: https://<account-id>.r2.cloudflarestorage.com/<bucket>/<key>
 * Region của R2 là "auto". URL công khai lấy từ R2_PUBLIC_BASE_URL
 * (địa chỉ r2.dev của bucket hoặc tên miền riêng đã gắn vào bucket).
 */
async function uploadToR2(
  cfg: R2Config,
  key: string,
  body: Buffer,
  contentType: string
): Promise<string> {
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri =
    "/" +
    [cfg.bucket, ...key.split("/")]
      .map((seg) => encodeURIComponent(seg))
      .join("/");
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const cacheControl = "public, max-age=31536000, immutable";
  const canonicalHeaders =
    `cache-control:${cacheControl}\n` +
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders =
    "cache-control;content-type;host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const kDate = hmac(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, "auto");
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning)
    .update(stringToSign)
    .digest("hex");
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: "PUT",
    headers: {
      Authorization: authorization,
      "Cache-Control": cacheControl,
      "Content-Type": contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    },
    body: new Uint8Array(body),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`R2 PUT ${res.status}: ${detail}`);
  }
  return `${cfg.publicBaseUrl}/${key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/")}`;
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
  const key = `hinh-de/${hash}.${ext}`;

  const cfg = r2Config();
  if (cfg) {
    try {
      return await uploadToR2(cfg, key, body, contentType);
    } catch {
      // R2 lỗi (sai khóa, bucket chưa mở công khai...) thì thử Blob dự
      // phòng; không có Blob thì trả null để giữ nguyên data URI.
      if (!blobConfigured()) return null;
    }
  }
  if (!blobConfigured()) return null;
  const blob = await put(key, body, {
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
 * ![hình](data:image/...;base64,...) bằng ![hình](https://...).
 * Ảnh giống nhau chỉ tải một lần. Chưa cấu hình R2/Blob hoặc tải lỗi
 * thì giữ nguyên data URI (đề vẫn dùng được) và đếm vào failed.
 * (Giữ tên convertFiguresToBlob để các route cũ không phải sửa.)
 */
export async function convertFiguresToBlob<T>(
  input: T
): Promise<FigureConvertResult<T>> {
  const stats = { converted: 0, failed: 0, bytesBefore: 0, bytesAfter: 0 };
  if (!figureStorageConfigured()) {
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
