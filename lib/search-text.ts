/** Tìm kiếm tiếng Việt không dấu: "lang giang" khớp "Lạng Giang", "de thi" khớp "Đề thi". */
export function normalizeSearchText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Mọi từ trong câu tìm đều phải xuất hiện trong văn bản (không phân biệt dấu/hoa thường). */
export function matchesSearch(text: string, query: string): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  const t = normalizeSearchText(text);
  return q.split(" ").every((word) => t.includes(word));
}
