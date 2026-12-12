// Quy tắc chia sẻ giữa giáo viên (học liệu + đề thi).
// Hàm thuần, không phụ thuộc DB — dùng chung cho API routes và kiểm thử.
//
// Học liệu có 3 mức hiển thị:
// - "private": chỉ chủ sở hữu thấy.
// - "shared":  mọi giáo viên đã đăng nhập thấy và tải được; học sinh không thấy.
// - "public":  học sinh xem/tải ở /hoc-lieu không cần đăng nhập (giáo viên cũng thấy).
// Đề thi: cột boolean `shared` — giáo viên khác xem, xuất Word và sao chép
// về kho của mình được; sửa/xóa/giao phòng/mở thi thử chỉ chủ sở hữu.

export type MaterialVisibility = "private" | "shared" | "public";

export const MATERIAL_VISIBILITIES: MaterialVisibility[] = [
  "private",
  "shared",
  "public",
];

/** Chuẩn hoá giá trị visibility từ client; giá trị lạ -> "private" (an toàn nhất). */
export function normalizeVisibility(v: unknown): MaterialVisibility {
  return v === "shared" || v === "public" || v === "private" ? v : "private";
}

export function visibilityLabel(v: string): string {
  if (v === "public") return "Công khai";
  if (v === "shared") return "Chia sẻ giáo viên";
  return "Riêng tư";
}

interface MaterialLike {
  teacherId: number;
  visibility: string;
}

/** Giáo viên (đã đăng nhập) có được xem/tải học liệu này không? */
export function canViewMaterial(m: MaterialLike, teacherId: number): boolean {
  return (
    m.teacherId === teacherId ||
    m.visibility === "shared" ||
    m.visibility === "public"
  );
}

/** Chỉ chủ sở hữu mới sửa/xóa được — quản trị viên cũng không có quyền này. */
export function canEditMaterial(m: MaterialLike, teacherId: number): boolean {
  return m.teacherId === teacherId;
}

/** Học liệu hiện ở trang công khai /hoc-lieu (học sinh, không đăng nhập)? */
export function isPublicMaterial(m: MaterialLike): boolean {
  return m.visibility === "public";
}

interface ExamLike {
  teacherId: number;
  shared: boolean;
}

/** Giáo viên có được xem / xuất Word / sao chép đề này không? */
export function canViewExam(e: ExamLike, teacherId: number): boolean {
  return e.teacherId === teacherId || e.shared === true;
}

/** Chỉ chủ sở hữu mới sửa/xóa/bật-tắt chia sẻ/giao phòng/mở thi thử được. */
export function canEditExam(e: ExamLike, teacherId: number): boolean {
  return e.teacherId === teacherId;
}

/** Tiêu đề bản sao khi sao chép đề (của mình hoặc đề dùng chung). */
export function copyExamTitle(title: string): string {
  const suffix = " (bản sao)";
  const base = title.trim();
  // Tránh vượt quá varchar(256) của cột title.
  return (base + suffix).slice(0, 256);
}

/** Sao chép sâu cấu trúc đề để bản sao không dùng chung tham chiếu với bản gốc. */
export function deepCopyParts<T>(parts: T): T {
  return JSON.parse(JSON.stringify(parts ?? null)) as T;
}
