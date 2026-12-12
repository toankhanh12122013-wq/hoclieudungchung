// Tên file tải xuống: header Content-Disposition chỉ chứa byte Latin-1,
// tên tiếng Việt (vd "Đề...") làm Node ném lỗi ByteString > 255.
// Chuẩn RFC 5987: filename="ten-khong-dau.docx" cho trình duyệt cũ +
// filename*=UTF-8''<percent-encoded> giữ nguyên dấu tiếng Việt.

/** Bỏ dấu tiếng Việt, giữ [A-Za-z0-9._-], khoảng trắng thành "-". */
export function asciiFileName(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // dấu thanh, mũ, móc...
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  return ascii || "file";
}

/** Giá trị header Content-Disposition an toàn cho mọi tên file. */
export function contentDisposition(fileName: string): string {
  const clean = fileName.replace(/["\r\n]/g, "").trim() || "file";
  const ascii = asciiFileName(clean);
  // encodeURIComponent không mã hoá ' ( ) * — RFC 5987 attr-char không gồm
  // các ký tự đó, mã hoá thêm cho chắc.
  const encoded = encodeURIComponent(clean).replace(
    /['()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Đọc tên file từ Content-Disposition (ưu tiên bản UTF-8 có dấu). */
export function fileNameFromContentDisposition(
  header: string,
  fallback = "file"
): string {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (star) {
    try {
      return decodeURIComponent(star.trim());
    } catch {
      /* rơi xuống filename thường */
    }
  }
  return /filename="([^"]+)"/.exec(header)?.[1] || fallback;
}
