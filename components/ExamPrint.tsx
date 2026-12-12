"use client";

// Trang in đề A4: mỗi mã đề một phần riêng, đầu đề có Trường/Lớp/Họ tên/
// SBD/Mã đề, cuối là bảng đáp án từng mã (khi answers). Thầy bấm
// "In / Lưu PDF" rồi chọn máy in hoặc "Lưu dưới dạng PDF" của trình duyệt.
import { MathText } from "./Katex";
import {
  formatVnNumber,
  stripOptionLabel,
  stripQuestionPrefix,
  stripStatementLabel,
  tfScoringLabel,
  type ExamParts,
} from "@/lib/exam-types";
import { answerKeyRows, type ExamVariant } from "@/lib/exam-variants";

export interface ExamPrintProps {
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  variants: ExamVariant[];
  /** Hiện bảng đáp án ở cuối. */
  answers: boolean;
  /** Kèm lời giải chi tiết sau bảng đáp án. */
  solutions: boolean;
}

function totalPoints(parts: ExamParts): number {
  let t = 0;
  for (const q of parts.mcq) t += q.points || 0;
  for (const q of parts.tf)
    t += (q.pointsPerStatement || 0.25) * q.statements.length;
  for (const q of parts.short) t += q.points || 0;
  for (const q of parts.essay) t += q.points || 0;
  return Math.round(t * 100) / 100;
}

function VariantPaper({
  title,
  subject,
  grade,
  durationMinutes,
  variant,
  showCode,
}: Omit<ExamPrintProps, "variants" | "answers" | "solutions"> & {
  variant: ExamVariant;
  showCode: boolean;
}) {
  const parts = variant.parts;
  let n = 0;
  return (
    <section className="print-paper">
      <div className="print-head">
        <div className="print-exam-title">ĐỀ KIỂM TRA</div>
        <div className="print-title">
          <MathText text={title} />
        </div>
        <div>
          Môn: {subject} — Khối: {grade} — Thời gian: {durationMinutes} phút
          (không kể thời gian phát đề)
          {showCode ? (
            <>
              {" "}
              — <strong>Mã đề: {variant.code}</strong>
            </>
          ) : null}
        </div>
        <div className="print-italic">
          Tổng điểm: {formatVnNumber(totalPoints(parts))} điểm
        </div>
      </div>
      <div className="print-student">
        <div>
          Trường: ....................................................&nbsp;&nbsp;Lớp:
          ....................
          {showCode ? (
            <>
              &nbsp;&nbsp;Mã đề: <strong>{variant.code}</strong>
            </>
          ) : null}
        </div>
        <div>
          Họ và tên: ....................................................&nbsp;&nbsp;Số
          báo danh: ....................
        </div>
      </div>

      {parts.mcq.length > 0 && (
        <>
          <h2 className="print-part">Phần I. Trắc nghiệm nhiều lựa chọn</h2>
          {parts.mcq.map((q) => (
            <div key={q.id} className="print-q">
              <p>
                <strong>Câu {++n}.</strong>{" "}
                <MathText text={stripQuestionPrefix(q.question)} /> (
                {formatVnNumber(q.points ?? 0)} điểm)
              </p>
              {q.options.map((op, i) => (
                <p key={i} className="print-opt">
                  {"ABCD"[i]}. <MathText text={stripOptionLabel(op)} />
                </p>
              ))}
            </div>
          ))}
        </>
      )}
      {parts.tf.length > 0 && (
        <>
          <h2 className="print-part">
            Phần II. Trắc nghiệm đúng/sai ({tfScoringLabel(parts.tfScoring)})
          </h2>
          {parts.tf.map((q) => (
            <div key={q.id} className="print-q">
              <p>
                <strong>Câu {++n}.</strong>{" "}
                <MathText text={stripQuestionPrefix(q.question)} /> (
                {formatVnNumber(
                  (q.pointsPerStatement || 0.25) * q.statements.length
                )}{" "}
                điểm)
              </p>
              {q.statements.map((s, i) => (
                <p key={i} className="print-opt">
                  {"abcd"[i]}) <MathText text={stripStatementLabel(s.text)} />
                </p>
              ))}
            </div>
          ))}
        </>
      )}
      {parts.short.length > 0 && (
        <>
          <h2 className="print-part">Phần III. Trả lời ngắn</h2>
          {parts.short.map((q) => (
            <div key={q.id} className="print-q">
              <p>
                <strong>Câu {++n}.</strong>{" "}
                <MathText text={stripQuestionPrefix(q.question)} /> (
                {formatVnNumber(q.points ?? 0)} điểm)
              </p>
              <p className="print-opt">
                Đáp số: ........................................................
              </p>
            </div>
          ))}
        </>
      )}
      {parts.essay.length > 0 && (
        <>
          <h2 className="print-part">Phần IV. Tự luận</h2>
          {parts.essay.map((q) => (
            <div key={q.id} className="print-q">
              <p>
                <strong>Câu {++n}.</strong>{" "}
                <MathText text={stripQuestionPrefix(q.question)} /> (
                {formatVnNumber(q.points ?? 0)} điểm)
              </p>
              <div className="print-lines" />
            </div>
          ))}
        </>
      )}
      <p className="print-end">----- HẾT -----</p>
    </section>
  );
}

function AnswerKey({
  variants,
  solutions,
}: {
  variants: ExamVariant[];
  solutions: boolean;
}) {
  return (
    <section className="print-paper">
      <div className="print-head">
        <div className="print-exam-title">BẢNG ĐÁP ÁN</div>
      </div>
      {variants.map((v) => (
        <div key={v.code} className="print-key">
          <h2 className="print-part">Mã đề {v.code}</h2>
          {answerKeyRows(v.parts).map((row) => (
            <p key={row.part}>
              <strong>{row.part}:</strong>{" "}
              {row.items.map((item, i) => `${i + 1}.${item}`).join("    ")}
            </p>
          ))}
          {solutions && (
            <div>
              <p>
                <strong>
                  <em>Đáp án và lời giải chi tiết mã {v.code}:</em>
                </strong>
              </p>
              {[...v.parts.mcq, ...v.parts.tf, ...v.parts.short].map(
                (q, i) =>
                  q.explanation ? (
                    <p key={q.id}>
                      <strong>Câu {i + 1}.</strong>{" "}
                      <MathText text={q.explanation} />
                    </p>
                  ) : null
              )}
              {v.parts.essay.map((q, i) =>
                q.rubric || q.explanation ? (
                  <p key={q.id}>
                    <strong>Tự luận {i + 1}.</strong>{" "}
                    <MathText text={q.explanation || q.rubric || ""} />
                  </p>
                ) : null
              )}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

export default function ExamPrint(props: ExamPrintProps) {
  const showCode = props.variants.length > 1;
  return (
    <div className="print-wrap">
      <div className="print-toolbar no-print">
        <button
          className="btn btn-primary"
          onClick={() => window.print()}
        >
          🖨 In / Lưu PDF
        </button>
        <span className="muted">
          Bấm nút rồi chọn máy in, hoặc chọn “Lưu dưới dạng PDF” để lấy file
          PDF.{" "}
          {showCode
            ? `${props.variants.length} mã đề (${props.variants
                .map((v) => v.code)
                .join(", ")}), mỗi mã bắt đầu ở trang mới.`
            : ""}
          {props.answers ? " Bảng đáp án ở cuối." : " Bản đề học sinh, không có đáp án."}
        </span>
      </div>
      {props.variants.map((v) => (
        <VariantPaper
          key={v.code}
          title={props.title}
          subject={props.subject}
          grade={props.grade}
          durationMinutes={props.durationMinutes}
          variant={v}
          showCode={showCode}
        />
      ))}
      {props.answers && (
        <AnswerKey variants={props.variants} solutions={props.solutions} />
      )}
    </div>
  );
}
