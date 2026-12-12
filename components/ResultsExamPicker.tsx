"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import SearchableSelect from "./SearchableSelect";

export default function ResultsExamPicker({
  exams,
  selectedExamId,
}: {
  exams: { id: number; title: string; subject: string; grade: string }[];
  selectedExamId: string;
}) {
  const router = useRouter();
  const [examId, setExamId] = useState(selectedExamId);

  function go(id: string) {
    setExamId(id);
    router.push(id ? `/admin/results?examId=${id}` : "/admin/results");
  }

  return (
    <div>
      <label className="label">Chọn đề thi để xem kết quả</label>
      <div className="form-row">
        <SearchableSelect
          value={examId}
          onChange={go}
          emptyLabel="— Chọn đề thi —"
          placeholder="🔍 Gõ tên đề để tìm nhanh (không dấu cũng được)..."
          options={exams.map((e) => ({
            value: String(e.id),
            label: e.title,
            hint: `${e.subject} lớp ${e.grade}`,
          }))}
        />
        <button
          className="btn btn-primary"
          type="button"
          onClick={() => go(examId)}
        >
          Xem kết quả
        </button>
      </div>
      <p className="muted" style={{ marginTop: "0.4rem" }}>
        Gõ vài chữ trong tên đề, danh sách lọc ngay; bấm chọn hoặc nhấn Enter để xem kết quả.
      </p>
    </div>
  );
}
