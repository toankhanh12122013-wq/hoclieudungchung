import * as XLSX from "xlsx";

/** Một dòng trong bảng điểm xuất Excel. Điểm null = chưa có / chưa chấm. */
export interface ResultsRow {
  stt: number;
  studentName: string;
  className: string;
  roomName: string;
  /** Điểm trắc nghiệm đã quy về thang điểm của đề (Phần I–III). */
  autoScore: number | null;
  /** Điểm tự luận đã quy về thang điểm của đề (Phần IV), null nếu chưa chấm. */
  essayScore: number | null;
  /** Tổng điểm đã quy về thang điểm của đề, null nếu chưa chấm xong. */
  totalScore: number | null;
  /** Lượt làm thứ mấy của học sinh trong phòng (1, 2, ...). */
  attemptNo?: number;
  /** Thời gian làm thực tế (giây), null với bài nộp kiểu cũ. */
  durationSeconds?: number | null;
  /** Thời gian nộp, đã format chuỗi hiển thị (vd "02/12/2026 08:30"). */
  submittedAt: string;
}

function fmtScore(v: number | null): string | number {
  return v === null || v === undefined ? "" : Math.round(v * 100) / 100;
}

/**
 * Tạo workbook .xlsx với một sheet "Bảng điểm" gồm các cột:
 * STT, Họ tên, Lớp, Phòng thi, Lượt làm, Điểm trắc nghiệm, Điểm tự luận,
 * Tổng điểm, Thời gian làm (giây), Thời gian nộp.
 * Trả về Buffer để route API trả file đính kèm.
 */
export function buildResultsWorkbook(rows: ResultsRow[]): Buffer {
  const header = [
    "STT",
    "Họ tên",
    "Lớp",
    "Phòng thi",
    "Lượt làm",
    "Điểm trắc nghiệm",
    "Điểm tự luận",
    "Tổng điểm",
    "Thời gian làm (giây)",
    "Thời gian nộp",
  ];
  const data: (string | number)[][] = rows.map((r) => [
    r.stt,
    r.studentName,
    r.className,
    r.roomName,
    r.attemptNo ?? 1,
    fmtScore(r.autoScore),
    fmtScore(r.essayScore),
    fmtScore(r.totalScore),
    r.durationSeconds ?? "",
    r.submittedAt,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...data]);
  // Độ rộng cột vừa đọc.
  ws["!cols"] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 12 },
    { wch: 28 },
    { wch: 10 },
    { wch: 17 },
    { wch: 14 },
    { wch: 12 },
    { wch: 19 },
    { wch: 20 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Bảng điểm");
  const out = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as unknown as ArrayLike<number>);
}
