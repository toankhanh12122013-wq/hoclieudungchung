// Hằng số dùng chung cho hai đường tải học liệu lên Vercel Blob:
// tải thẳng từ trình duyệt (presigned URL) và tải dự phòng qua máy chủ.
export const MATERIAL_ALLOWED_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "text/plain",
  "application/zip",
];

export const BLOB_NOT_CONFIGURED_MESSAGE =
  "Chưa cấu hình kho lưu trữ file. Thầy vào Vercel → Storage, tạo kho Blob rồi kết nối (Connect) kho với project hoclieudungchung, sau đó Redeploy. Kho kết nối kiểu OIDC (có BLOB_STORE_ID) hoặc có BLOB_READ_WRITE_TOKEN đều dùng được.";

// Kho Blob coi như đã cấu hình khi có một trong hai cách xác thực:
// - OIDC: kho được kết nối với project, Vercel cấp BLOB_STORE_ID và
//   token OIDC ngắn hạn cho mỗi request (không có read-write token).
// - Token tĩnh BLOB_READ_WRITE_TOKEN (cách cũ).
export type BlobAuthMode = "oidc" | "token" | "none";

export function blobAuthMode(): BlobAuthMode {
  if (process.env.BLOB_STORE_ID) return "oidc";
  if (process.env.BLOB_READ_WRITE_TOKEN) return "token";
  return "none";
}

export function blobConfigured(): boolean {
  return blobAuthMode() !== "none";
}

// Đường dự phòng qua máy chủ bị giới hạn bởi trần request 4,5 MB của Vercel.
export const SERVER_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

export const MATERIAL_MAX_BYTES = 50 * 1024 * 1024;

// Loại file theo đuôi mở rộng: trình duyệt đôi khi báo MIME rỗng hoặc
// application/octet-stream (nhất là file tải từ Zalo/Drive), khi đó
// allowedContentTypes của presigned URL sẽ chặn oan. Suy ra từ đuôi file.
export const MATERIAL_EXT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  txt: "text/plain",
  zip: "application/zip",
};

export function materialContentType(
  fileName: string,
  browserType: string
): string | null {
  if (browserType && MATERIAL_ALLOWED_TYPES.includes(browserType)) {
    return browserType;
  }
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MATERIAL_EXT_TYPES[ext] ?? null;
}

// Đường dẫn trên kho Blob: bỏ dấu tiếng Việt, khoảng trắng và ký tự đặc
// biệt. Tên file gốc ("TÀI LIỆU HỌC KỲ 2.pdf") đưa thẳng vào pathname của
// presigned URL dễ lệch chữ ký/phạm vi token phía máy chủ Blob (chuẩn hoá
// Unicode NFC/NFD, mã hoá URL) làm tải thẳng thất bại. Tên hiển thị trong
// kho vẫn giữ nguyên tên gốc, chỉ đường dẫn lưu trữ là không dấu.
// Thêm hậu tố ngẫu nhiên để không trùng file cũ, thay cho addRandomSuffix
// (tránh lệch pathname giữa token đã ký và tên file cuối cùng).
export function sanitizeMaterialPathname(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  const rawExt = dot > 0 ? fileName.slice(dot + 1) : "";
  const ext = /^[a-zA-Z0-9]{1,10}$/.test(rawExt)
    ? `.${rawExt.toLowerCase()}`
    : "";
  const base = (dot > 0 ? fileName.slice(0, dot) : fileName)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  const unique = `${Date.now().toString(36)}${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  return `hoc-lieu/${base || "tai-lieu"}-${unique}${ext}`;
}
