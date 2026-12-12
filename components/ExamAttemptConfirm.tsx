"use client";

// Màn hình xác nhận TRƯỚC khi bắt đầu làm bài (dùng chung Phòng thi +
// Thi thử): hiện thời hạn làm bài, khung giờ mở/đóng, số lần đã làm/tối đa.
// Đồng hồ CHƯA chạy ở màn hình này — chỉ chạy khi học sinh bấm "Bắt đầu".
import {
  fmtDateTimeVN,
  fmtDurationSeconds,
  maxAttemptsLabel,
  type AttemptInfo,
} from "@/lib/exam-window";

export default function ExamAttemptConfirm({
  info,
  studentName,
  className,
  starting,
  error,
  onStart,
  onBack,
}: {
  info: AttemptInfo;
  studentName: string;
  className: string;
  starting: boolean;
  error: string;
  onStart: () => void;
  onBack: () => void;
}) {
  const startLabel = info.hasInProgress
    ? `Làm tiếp lượt ${info.inProgressAttemptNumber ?? ""}`.trim()
    : "Bắt đầu làm bài";
  return (
    <div className="card">
      <h2>{info.title}</h2>
      <p>
        Học sinh: <strong>{studentName}</strong>
        {className ? (
          <>
            {" "}
            — Lớp <strong>{className}</strong>
          </>
        ) : null}
      </p>
      <ul style={{ lineHeight: 1.9, paddingLeft: "1.2rem" }}>
        <li>
          Thời hạn làm bài: <strong>{info.durationMinutes} phút</strong> (đồng
          hồ chỉ chạy khi em bấm “Bắt đầu làm bài”)
        </li>
        <li>
          Mở từ:{" "}
          <strong>{info.openAt ? fmtDateTimeVN(info.openAt) : "mở ngay"}</strong>
          {" · "}Đóng lúc:{" "}
          <strong>
            {info.closeAt ? fmtDateTimeVN(info.closeAt) : "không giới hạn"}
          </strong>
        </li>
        <li>
          Số lần làm: đã làm <strong>{info.attemptsUsed}</strong> lượt · tối đa{" "}
          <strong>{maxAttemptsLabel(info.maxAttempts)}</strong>
        </li>
      </ul>

      {info.windowState === "not-open" && (
        <p className="alert alert-warn">
          Chưa đến giờ mở. Đề mở lúc <strong>{fmtDateTimeVN(info.openAt)}</strong>
          . Em hãy quay lại đúng giờ nhé.
        </p>
      )}
      {info.windowState === "closed" && !info.hasInProgress && (
        <p className="alert alert-error">
          Đã đóng lúc <strong>{fmtDateTimeVN(info.closeAt)}</strong>. Không thể
          bắt đầu lượt mới nữa.
        </p>
      )}
      {info.hasInProgress && (
        <p className="alert alert-info">
          Em đang làm dở <strong>lượt {info.inProgressAttemptNumber}</strong>.
          Bấm “{startLabel}” để vào lại đúng lượt đó — đồng hồ vẫn tính từ lúc
          em bắt đầu lượt này
          {info.inProgressDeadline
            ? `, hạn nộp ${fmtDateTimeVN(info.inProgressDeadline)}`
            : ""}
          .
        </p>
      )}
      {!info.hasInProgress &&
        info.windowState === "open" &&
        !info.canStart && (
          <p className="alert alert-error">
            {info.cannotStartReason ?? "Em không thể bắt đầu lượt mới."}
          </p>
        )}
      {info.warningShortWindow && (
        <p className="alert alert-warn">
          Chú ý: chỉ còn{" "}
          <strong>{fmtDurationSeconds(info.windowRemainingSeconds)}</strong>{" "}
          nữa là đóng (lúc {fmtDateTimeVN(info.closeAt)}), ngắn hơn thời hạn{" "}
          {info.durationMinutes} phút. Nếu bắt đầu ngay, bài sẽ tự nộp lúc đóng
          và em chỉ có {fmtDurationSeconds(info.windowRemainingSeconds)} để
          làm.
        </p>
      )}
      {error && <p className="alert alert-error">{error}</p>}

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "1rem" }}>
        <button
          className="btn btn-primary"
          onClick={onStart}
          disabled={starting || !info.canStart}
        >
          {starting ? "Đang lấy đề…" : startLabel}
        </button>
        <button className="btn" onClick={onBack} disabled={starting}>
          Quay lại sửa họ tên
        </button>
      </div>
    </div>
  );
}
