"use client";
// Cây Hạnh Phúc (giáo viên): chọn lớp, điểm tự lấy từ phòng thi + thi thử,
// phân nhóm DBSCAN, danh sách nguy cơ, nhập bổ sung điểm CSV nếu cần.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildTree, currentMonth, DEFAULT_WEIGHTS, GROUP_COLORS, NEG_CRIT, normalizeName,
  hasCertificate, POS_CRIT, STAGES, type ClusterWeights, type GroupName, type StudentScores,
} from "@/lib/cay-hanh-phuc";
import { Scatter, TreeVisual } from "@/components/CayHanhPhucTree";
import { CertificateView, printCertificate, type CertificateData } from "@/components/CayHanhPhucCertificate";

interface Promotion { id: number; studentId: number; month: string; fromStage: number; toStage: number; points: number; eligible: boolean; createdAt: string }

interface Cls { id: number; name: string }
const GROUPS: GroupName[] = ["Mũi nhọn", "An toàn", "Nguy cơ", "Ngoại lệ", "Chưa có điểm"];
/** Cột bảng chấm nhanh: ĐỦ 18 tiêu chí tích cực + 11 cần cải thiện,
 *  bảng kéo ngang, cột STT + họ tên cố định bên trái. */
const GRID_CRIT = [
  ...POS_CRIT.map((c) => ({ ...c, type: "pos" as const })),
  ...NEG_CRIT.map((c) => ({ ...c, type: "neg" as const })),
];

export default function CayHanhPhucManager() {
  const [classes, setClasses] = useState<Cls[]>([]);
  const [classId, setClassId] = useState(0);
  const [students, setStudents] = useState<StudentScores[]>([]);
  const [extra, setExtra] = useState<Record<number, number[]>>({});
  const [eps, setEps] = useState(0.8);
  const [minPts, setMinPts] = useState(3);
  const [weights, setWeights] = useState<ClusterWeights>(DEFAULT_WEIGHTS);
  const [month, setMonth] = useState(currentMonth());
  const [selectedId, setSelectedId] = useState(0);
  const [groupNotes, setGroupNotes] = useState<Record<string, string>>({});
  const [criteriaReady, setCriteriaReady] = useState(true);
  const [saving, setSaving] = useState(false);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [celebration, setCelebration] = useState<(Promotion & { name: string; stt: number }) | null>(null);
  const [cert, setCert] = useState<CertificateData | null>(null);
  const [className, setClassName] = useState("");
  const [fastMode, setFastMode] = useState<"class" | "grid" | "auto">("class");
  const [bulkCrit, setBulkCrit] = useState("pos:1");
  const [bulkChecked, setBulkChecked] = useState<Set<number>>(new Set());
  const [bulkSearch, setBulkSearch] = useState("");
  const [gridChecked, setGridChecked] = useState<Set<string>>(new Set());
  const [gridSearch, setGridSearch] = useState("");
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const [csv, setCsv] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/cay-hanh-phuc").then((r) => r.json()).then((j) => {
      setClasses(j.classes ?? []);
      if (j.classes?.length) setClassId(j.classes[0].id);
    }).catch(() => setError("Không tải được danh sách lớp."));
  }, []);

  const load = useCallback(async (id: number) => {
    if (!id) return;
    setLoading(true); setError("");
    try {
      const res = await fetch(`/api/cay-hanh-phuc?classId=${id}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Không tải được dữ liệu.");
      setStudents(j.students ?? []);
      setExtra({});
      setCriteriaReady(j.criteriaReady !== false);
      setPromotions(j.promotions ?? []);
      setClassName(j.className ?? "");
      setGroupNotes(j.groupNotes ?? {});
      if (j.settings) {
        setEps(j.settings.eps ?? 0.8); setMinPts(j.settings.minPts ?? 3);
        setWeights(j.settings.weights ?? DEFAULT_WEIGHTS);
      }
      if (j.students?.length) setSelectedId((prev) =>
        j.students.some((x: StudentScores) => x.id === prev) ? prev : j.students[0].id);
    } catch (e) { setError(e instanceof Error ? e.message : "Lỗi tải dữ liệu."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(classId); }, [classId, load]);

  const tree = useMemo(
    () => buildTree(
      students.map((s) => ({ ...s, scores: [...s.scores, ...(extra[s.id] ?? [])] })),
      eps, minPts, weights, month),
    [students, extra, eps, minPts, weights, month]
  );
  const selected = tree.find((s) => s.id === selectedId) ?? tree[0];

  async function post(body: object) {
    const res = await fetch("/api/cay-hanh-phuc", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j?.error ?? "Không lưu được.");
    return j;
  }
  async function applyCrit(type: "pos" | "neg", critId: number) {
    if (!selected) return;
    setSaving(true); setError("");
    try {
      const j = await post({ action: "apply", classId, studentId: selected.id, type, critId });
      setStudents((prev) => prev.map((s) => s.id === selected.id
        ? { ...s, events: [...(s.events ?? []), j.event] } : s));
      setMonth(currentMonth());
      setMsg(`${selected.name}: ${j.message}`);
      if (j.promotion) {
        setPromotions((prev) => [j.promotion, ...prev]);
        setCelebration({ ...j.promotion, name: selected.name, stt: selected.stt });
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Lỗi chấm tiêu chí."); }
    finally { setSaving(false); }
  }
  async function applyBulk(items: { studentId: number; type: string; critId: number }[]) {
    if (!items.length) { setError("Thầy chọn ít nhất một học sinh/ô để chấm nhé."); return; }
    setSaving(true); setError("");
    try {
      const j = await post({ action: "bulk", classId, month, items });
      const byStudent = new Map<number, unknown[]>();
      for (const e of j.events ?? []) {
        const list = byStudent.get(e.studentId) ?? [];
        list.push(e); byStudent.set(e.studentId, list);
      }
      setStudents((prev) => prev.map((s) => byStudent.has(s.id)
        ? { ...s, events: [...(s.events ?? []), ...(byStudent.get(s.id) as never[])] } : s));
      if (j.promotions?.length) {
        setPromotions((prev) => [...j.promotions, ...prev]);
        const p = j.promotions[0];
        const st = tree.find((t) => t.id === p.studentId);
        if (st) setCelebration({ ...p, name: st.name, stt: st.stt });
      }
      setMsg(j.message + (j.promotions?.length ? ` Có ${j.promotions.length} lượt lên giai đoạn/thăng hạng.` : ""));
      setBulkChecked(new Set()); setGridChecked(new Set());
    } catch (e) { setError(e instanceof Error ? e.message : "Lỗi chấm hàng loạt."); }
    finally { setSaving(false); }
  }
  async function applyAuto() {
    setSaving(true); setError("");
    try {
      const j = await post({ action: "auto", classId, month });
      if (j.applied) await load(classId);
      if (j.promotions?.length) {
        const p = j.promotions[0];
        const st = tree.find((t) => t.id === p.studentId);
        if (st) setCelebration({ ...p, name: st.name, stt: st.stt });
      }
      setMsg(j.message + (j.promotions?.length ? ` Có ${j.promotions.length} lượt lên giai đoạn/thăng hạng.` : ""));
    } catch (e) { setError(e instanceof Error ? e.message : "Lỗi chấm tự động."); }
    finally { setSaving(false); }
  }
  async function undoCrit() {
    if (!selected) return;
    setSaving(true); setError("");
    try {
      const j = await post({ action: "undo", classId, studentId: selected.id });
      setStudents((prev) => prev.map((s) => s.id === selected.id
        ? { ...s, events: (s.events ?? []).slice(0, -1) } : s));
      setMsg(`${selected.name}: ${j.message}`);
    } catch (e) { setError(e instanceof Error ? e.message : "Lỗi hoàn tác."); }
    finally { setSaving(false); }
  }
  async function saveNotesSettings() {
    setSaving(true); setError("");
    try {
      const j = await post({
        action: "save", classId, groupNotes,
        studentNotes: Object.fromEntries(students.map((s) => [s.id, s.note ?? ""])),
        settings: { weights, eps, minPts },
      });
      setMsg(j.message);
    } catch (e) { setError(e instanceof Error ? e.message : "Lỗi lưu ghi chú."); }
    finally { setSaving(false); }
  }
  const stageCounts = STAGES.map((_, i) => tree.filter((s) => s.stageIdx === i).length);
  const withScores = tree.filter((s) => s.attempts > 0).length;
  const atRisk = tree.filter((s) => s.group === "Nguy cơ" || (s.avg !== null && s.avg < 5))
    .sort((a, b) => (a.avg ?? 99) - (b.avg ?? 99));

  function applyCsv() {
    const add: Record<number, number[]> = { ...extra };
    let ok = 0, skip = 0;
    for (const line of csv.split(/\r?\n/)) {
      const parts = line.split(/[,;\t]/).map((v) => v.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      const score = Number(parts[parts.length - 1].replace(",", "."));
      const name = normalizeName(parts.slice(0, -1).join(" "));
      const st = students.find((s) => normalizeName(s.name) === name);
      if (!st || !Number.isFinite(score) || score < 0 || score > 10) { skip++; continue; }
      add[st.id] = [...(add[st.id] ?? []), score];
      ok++;
    }
    setExtra(add);
    setMsg(`Đã bổ sung ${ok} điểm từ CSV${skip ? `, bỏ qua ${skip} dòng không khớp tên/điểm` : ""}. Điểm bổ sung chỉ tính trong lần xem này, không lưu vào trang.`);
  }

  return (
    <div>
      <h1>🌳 Cây Hạnh Phúc</h1>
      <p className="muted">
        Điểm thi tự lấy từ <strong>phòng thi</strong> và <strong>thi thử</strong> của lớp, quy về thang 10,
        đưa vào phân cụm DBSCAN cùng <strong>điểm tiêu chí tháng</strong> thầy chấm theo đúng bảng tiêu chí
        gốc Cây Hạnh Phúc (18 tiêu chí tích cực, 11 tiêu chí cần cải thiện). Giai đoạn cây theo điểm tháng
        (Hạt mầm → Trái ở 30 điểm); đạt từ 30 điểm, vi phạm cần cải thiện không quá 1 lần và không vi phạm
        “Không trung thực trong thi” thì đủ điều kiện <strong>thăng hạng</strong>.
        Các mốc dưới Trái chỉ <strong>chúc mừng</strong>; <strong>chứng nhận chỉ cấp khi đạt Trái (30 điểm)</strong>.
        Học sinh xem cây bằng mã PIN lớp tại <a href="/cay-hanh-phuc">/cay-hanh-phuc</a> — các em chỉ thấy
        lá của mình và cây lớp ẩn danh, không thấy tên/điểm của bạn.
      </p>
      {error && <p className="alert alert-error">{error}</p>}
      {msg && <p className="alert alert-ok">{msg}</p>}
      {!criteriaReady && (
        <p className="alert alert-warn">
          Chưa có bảng tiêu chí trong Neon nên chưa chấm/lưu tiêu chí được (cây vẫn chạy theo điểm thi).
          Thầy chạy file <code>chay-trong-neon-cay-hanh-phuc.sql</code> trong Neon SQL Editor trước nhé.
        </p>
      )}
      <div className="card" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "end" }}>
        <label>Lớp
          <select className="input" value={classId} onChange={(e) => setClassId(Number(e.target.value))}>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>ε = {eps.toFixed(1)}
          <input type="range" min={0.1} max={2} step={0.1} value={eps} onChange={(e) => setEps(Number(e.target.value))} />
        </label>
        <label>minPts = {minPts}
          <input type="range" min={2} max={15} step={1} value={minPts} onChange={(e) => setMinPts(Number(e.target.value))} />
        </label>
        <label>Tháng chấm tiêu chí
          <input className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value || currentMonth())} />
        </label>
        <label>Trọng số điểm thi = {weights.score.toFixed(1)}
          <input type="range" min={0} max={2} step={0.1} value={weights.score}
            onChange={(e) => setWeights({ ...weights, score: Number(e.target.value) })} />
        </label>
        <label>Trọng số tiêu chí = {weights.criteria.toFixed(1)}
          <input type="range" min={0} max={2} step={0.1} value={weights.criteria}
            onChange={(e) => setWeights({ ...weights, criteria: Number(e.target.value) })} />
        </label>
        <button className="btn btn-primary" onClick={() => void saveNotesSettings()} disabled={saving}>
          💾 Lưu ghi chú + trọng số
        </button>
        <button className="btn" onClick={() => void load(classId)} disabled={loading}>
          {loading ? "Đang tải…" : "↻ Tải lại điểm"}
        </button>
      </div>

      {!loading && tree.length > 0 && withScores === 0 && (
        <p className="alert alert-warn">
          Lớp này chưa có điểm nào trong phòng thi/thi thử nên cây chưa mọc được.
          Thầy giao một đề cho lớp (Lớp &amp; Phòng thi → Giao đề) hoặc mở thi thử,
          học sinh nộp bài xong quay lại đây cây tự cập nhật. Muốn xem thử ngay,
          dán điểm CSV ở khung dưới cùng.
        </p>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: "1rem" }}>
        <div className="card">
          <h2>Cây của lớp ({withScores}/{tree.length} em đã có điểm)</h2>
          <TreeVisual stageCounts={stageCounts} total={tree.length} />
        </div>
        <div className="card">
          <h2>Phân nhóm DBSCAN</h2>
          <Scatter points={tree.map((s) => ({
            id: s.id, x: s.x, y: s.y, group: s.group,
            label: `${s.name} — ${s.group}, TB ${s.avg ?? "—"}`,
          }))} />
        </div>
      </div>

      {atRisk.length > 0 && (
        <div className="card" style={{ borderColor: "#fecaca" }}>
          <h2>⚠️ Cần quan tâm ({atRisk.length} em nhóm Nguy cơ hoặc TB dưới 5)</h2>
          <p>{atRisk.map((s) => `${s.name} (TB ${s.avg})`).join(" · ")}</p>
          <p className="muted">Gợi ý: bốc đề ôn theo ma trận trong Ngân hàng câu hỏi, giao phòng thi riêng cho nhóm này, thi xong cây tự xếp lại nhóm.</p>
        </div>
      )}

      {celebration && (
        <div className="card" style={{ textAlign: "center", borderColor: "#facc15", background: "#fefce8" }}>
          <div style={{ fontSize: 40 }}>🎉</div>
          <h2>{hasCertificate(celebration)
            ? "THÔNG BÁO THĂNG HẠNG CÂY HẠNH PHÚC!"
            : "CHÚC MỪNG LÊN GIAI ĐOẠN MỚI!"}</h2>
          <p>Chúc mừng <strong>{celebration.name}</strong> — lớp {className} · điểm tích lũy{" "}
            <strong>{celebration.points} điểm</strong></p>
          <p style={{ fontSize: 20 }}>
            {STAGES[celebration.fromStage].icon} {STAGES[celebration.fromStage].name}
            {" ➜ "}
            {STAGES[celebration.toStage].icon} <strong>{STAGES[celebration.toStage].name}</strong>
          </p>
          {hasCertificate(celebration) ? (
            <p>✅ Đạt Trái từ 30 điểm trong tháng, vi phạm cần cải thiện không quá 1 lần và không vi phạm
              “Không trung thực trong thi” — đủ điều kiện nhận chứng nhận <strong>THĂNG HẠNG</strong> và phần quà khích lệ.</p>
          ) : (
            <p>🎉 Chúc mừng em đã lên giai đoạn mới! Chứng nhận chỉ cấp khi đạt <strong>Trái (30 điểm)</strong> —
              em cố gắng thêm nhé.</p>
          )}
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            {hasCertificate(celebration) && (
              <button className="btn btn-primary" onClick={() => setCert({
                name: celebration.name, className, stt: celebration.stt,
                points: celebration.points, month: celebration.month, stageIdx: celebration.toStage,
              })}>🏆 Xem chứng nhận</button>
            )}
            <button className="btn" onClick={() => setCelebration(null)}>Đóng</button>
          </div>
        </div>
      )}

      {promotions.filter((x) => x.month === month).length > 0 && (
        <div className="card" style={{ borderColor: "#facc15" }}>
          <h2>🎉 Mới lên giai đoạn trong {month} ({promotions.filter((x) => x.month === month).length} lượt:
            {" "}{promotions.filter((x) => x.month === month && !hasCertificate(x)).length} chúc mừng,
            {" "}{promotions.filter((x) => x.month === month && hasCertificate(x)).length} chứng nhận Trái)</h2>
          <ul>
            {promotions.filter((x) => x.month === month).map((x) => {
              const st = tree.find((t) => t.id === x.studentId);
              if (!st) return null;
              return (
                <li key={x.id}>
                  {STAGES[x.fromStage].icon} {STAGES[x.fromStage].name} ➜ {STAGES[x.toStage].icon}{" "}
                  <strong>{st.name}</strong> · {x.points} điểm
                  {hasCertificate(x) ? " · 🏆 chứng nhận Trái" : " · 🎉 chúc mừng"}{" "}
                  {hasCertificate(x) && (
                    <button type="button" className="btn btn-small" onClick={() => setCert({
                      name: st.name, className, stt: st.stt, points: x.points,
                      month: x.month, stageIdx: x.toStage,
                    })}>Chứng nhận</button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {cert && (
        <div className="card">
          <CertificateView data={cert} />
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 12 }}>
            <button className="btn btn-primary" onClick={() => printCertificate(cert)}>🖨️ In chứng nhận</button>
            <button className="btn" onClick={() => setCert(null)}>Đóng</button>
          </div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: "1rem" }}>
        {GROUPS.map((g) => {
          const list = tree.filter((s) => s.group === g).sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
          return (
            <div key={g} className="card">
              <h3 style={{ color: GROUP_COLORS[g] }}>{g} ({list.length})</h3>
              {list.length === 0 ? <p className="muted">—</p> : (
                <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
                  {list.map((s) => (
                    <li key={s.id}>
                      <button type="button" className="btn btn-small" style={{ padding: "0 4px" }}
                        onClick={() => setSelectedId(s.id)}>{STAGES[s.stageIdx].icon} {s.name}</button>
                      <span className="muted"> · {s.monthPoints}đ tháng{s.avg !== null ? ` · TB thi ${s.avg}` : ""}{s.eligible ? " · 🏆 thăng hạng" : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
              <textarea className="input" rows={2} style={{ width: "100%", marginTop: 8 }}
                placeholder={`Ghi chú của giáo viên cho nhóm ${g}…`}
                value={groupNotes[g] ?? ""}
                onChange={(e) => setGroupNotes({ ...groupNotes, [g]: e.target.value })} />
            </div>
          );
        })}
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <h2>Bảng tổng hợp lớp</h2>
        <table className="tbl">
          <thead><tr><th>STT</th><th>Họ và tên</th><th>Giai đoạn</th><th>Điểm tháng</th><th>Vi phạm</th><th>Thăng hạng</th><th>Nhóm DBSCAN</th><th>TB thi</th><th>Tổng hợp</th><th>Bài gần nhất</th><th>Số bài</th></tr></thead>
          <tbody>
            {tree.map((s) => (
              <tr key={s.id}>
                <td>{s.stt}</td><td>{s.name}</td>
                <td>{STAGES[s.stageIdx].icon} {STAGES[s.stageIdx].name}</td>
                <td>{s.monthPoints}</td><td>{s.viol}{s.dishonesty ? " ⚠️" : ""}</td>
                <td>{s.eligible ? "🏆 Đủ" : "—"}</td>
                <td><span className="badge" style={{ background: GROUP_COLORS[s.group], color: "#fff" }}>{s.group}</span></td>
                <td>{s.avg ?? "—"}</td><td>{s.composite ?? "—"}</td><td>{s.latest ?? "—"}</td><td>{s.attempts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ borderColor: "#86efac" }}>
        <h2>⚡ Chấm nhanh cả lớp — khỏi chấm từng em</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <button type="button" className={`btn${fastMode === "class" ? " btn-primary" : ""}`}
            onClick={() => setFastMode("class")}>1. Chấm cả lớp theo 1 tiêu chí</button>
          <button type="button" className={`btn${fastMode === "grid" ? " btn-primary" : ""}`}
            onClick={() => setFastMode("grid")}>2. Bảng chấm nhanh</button>
          <button type="button" className={`btn${fastMode === "auto" ? " btn-primary" : ""}`}
            onClick={() => setFastMode("auto")}>3. Tự động từ điểm thi</button>
        </div>
        {fastMode === "class" && (
          <div>
            <p className="muted">Chọn một tiêu chí, tích các em đạt (hoặc vi phạm), bấm chấm một lần cho tất cả.</p>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "end" }}>
              <label>Tiêu chí
                <select className="input" value={bulkCrit} onChange={(e) => setBulkCrit(e.target.value)}>
                  <optgroup label="🌿 Tích cực">
                    {POS_CRIT.map((c) => <option key={c.id} value={`pos:${c.id}`}>{c.id}. {c.name} (+{c.points})</option>)}
                  </optgroup>
                  <optgroup label="🍂 Cần cải thiện">
                    {NEG_CRIT.map((c) => <option key={c.id} value={`neg:${c.id}`}>{c.id}. {c.name} ({c.points})</option>)}
                  </optgroup>
                </select>
              </label>
              <label>Tìm học sinh
                <input className="input" value={bulkSearch} placeholder="Gõ tên…"
                  onChange={(e) => setBulkSearch(e.target.value)} />
              </label>
              <button type="button" className="btn"
                onClick={() => setBulkChecked(new Set(tree.map((s) => s.id)))}>Chọn tất cả</button>
              <button type="button" className="btn"
                onClick={() => setBulkChecked(new Set())}>Bỏ chọn hết</button>
              <button type="button" className="btn btn-primary" disabled={saving || !bulkChecked.size}
                onClick={() => {
                  const [type, critId] = bulkCrit.split(":");
                  void applyBulk([...bulkChecked].map((studentId) =>
                    ({ studentId, type, critId: Number(critId) })));
                }}>
                ✅ Chấm cho {bulkChecked.size} em đã chọn
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 6, marginTop: 12 }}>
              {tree.filter((s) => normalizeName(s.name).includes(normalizeName(bulkSearch))).map((s) => (
                <label key={s.id} style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
                  <input type="checkbox" checked={bulkChecked.has(s.id)}
                    onChange={(e) => setBulkChecked((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(s.id); else next.delete(s.id);
                      return next;
                    })} />
                  <span>{s.stt}. {s.name} <span className="muted">({s.monthPoints}đ)</span></span>
                </label>
              ))}
            </div>
          </div>
        )}
        {fastMode === "grid" && (() => {
          const rows = tree.filter((st) =>
            normalizeName(st.name).includes(normalizeName(gridSearch)));
          const stickyStt: React.CSSProperties = {
            position: "sticky", left: 0, zIndex: 3, width: 44, minWidth: 44,
            background: "#f8fafc", textAlign: "center",
          };
          const stickyName: React.CSSProperties = {
            position: "sticky", left: 44, zIndex: 3, width: 175, minWidth: 175,
            background: "#f8fafc", boxShadow: "2px 0 4px rgba(15,23,42,.08)",
          };
          return (
          <div>
            <p className="muted">
              Bảng đủ <strong>18 tiêu chí tích cực + 11 tiêu chí cần cải thiện</strong> —
              <strong> kéo thanh ngang ở dưới bảng qua phải</strong> để xem hết.
              Cột STT và họ tên đứng yên bên trái.
              <strong> Bấm vào tiêu đề cột để tích/bỏ tích cả cột</strong>, xong bấm lưu tất cả một lần.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end", marginBottom: 10 }}>
              <label>Tìm học sinh
                <input className="input" value={gridSearch} placeholder="Gõ tên…"
                  onChange={(e) => setGridSearch(e.target.value)} />
              </label>
              <button type="button" className="btn"
                onClick={() => gridScrollRef.current?.scrollTo({ left: 0, behavior: "smooth" })}>
                🌿 Về tiêu chí tích cực
              </button>
              <button type="button" className="btn"
                onClick={() => gridScrollRef.current?.scrollTo({
                  left: gridScrollRef.current.scrollWidth, behavior: "smooth" })}>
                🍂 Tới tiêu chí cần cải thiện →
              </button>
              <span className="muted">{rows.length}/{tree.length} em · {GRID_CRIT.length} cột tiêu chí</span>
            </div>
            <div ref={gridScrollRef}
              style={{ overflow: "auto", maxHeight: "72vh", border: "1px solid var(--line)", borderRadius: 12 }}>
            <table className="tbl" style={{ width: "max-content", minWidth: "100%" }}>
              <thead>
                <tr>
                  <th rowSpan={2} style={{ ...stickyStt, top: 0, zIndex: 5 }}>STT</th>
                  <th rowSpan={2} style={{ ...stickyName, top: 0, zIndex: 5 }}>Họ và tên</th>
                  <th colSpan={POS_CRIT.length}
                    style={{ position: "sticky", top: 0, zIndex: 4, textAlign: "center",
                      background: "#dcfce7", color: "#166534" }}>
                    🌿 Tiêu chí tích cực ({POS_CRIT.length})
                  </th>
                  <th colSpan={NEG_CRIT.length}
                    style={{ position: "sticky", top: 0, zIndex: 4, textAlign: "center",
                      background: "#fee2e2", color: "#991b1b" }}>
                    🍂 Tiêu chí cần cải thiện ({NEG_CRIT.length})
                  </th>
                </tr>
                <tr>
                {GRID_CRIT.map((c) => {
                  const colKeys = rows.map((st) => `${st.id}:${c.type}:${c.id}`);
                  const checkedCount = colKeys.filter((k) => gridChecked.has(k)).length;
                  const allChecked = rows.length > 0 && checkedCount === rows.length;
                  return (
                    <th key={`${c.type}:${c.id}`}
                      title={`${c.name} — bấm để ${allChecked ? "bỏ tích" : "tích"} cả cột`}
                      style={{ position: "sticky", top: 37, zIndex: 4, width: 104, minWidth: 104,
                        maxWidth: 104, padding: 4,
                        background: c.type === "pos" ? "#f0fdf4" : "#fef2f2" }}>
                      <button type="button"
                        aria-pressed={allChecked}
                        aria-label={`${allChecked ? "Bỏ tích" : "Tích"} cả cột ${c.name} (${checkedCount}/${rows.length} em)`}
                        onClick={() => setGridChecked((prev) => {
                          const next = new Set(prev);
                          if (allChecked) colKeys.forEach((k) => next.delete(k));
                          else colKeys.forEach((k) => next.add(k));
                          return next;
                        })}
                        style={{
                          width: "100%", cursor: "pointer", font: "inherit",
                          fontSize: "0.72rem", lineHeight: 1.25, fontWeight: 700,
                          color: "inherit", textTransform: "none", letterSpacing: "normal",
                          whiteSpace: "normal", wordBreak: "break-word",
                          background: allChecked ? "#bbf7d0" : checkedCount > 0 ? "#fef9c3" : "transparent",
                          border: `1px dashed ${allChecked ? "#16a34a" : "#94a3b8"}`,
                          borderRadius: 8, padding: "6px 4px",
                        }}>
                        {allChecked ? "☑" : checkedCount > 0 ? "▣" : "☐"} {c.id}. {c.name}
                        <br /><span style={{ color: c.points > 0 ? "#16a34a" : "#dc2626" }}>
                          {c.points > 0 ? "+" : ""}{c.points} điểm</span>
                        <br /><span className="muted" style={{ fontWeight: 400 }}>
                          {checkedCount}/{rows.length} em · bấm cả cột</span>
                      </button>
                    </th>
                  );
                })}
              </tr></thead>
              <tbody>
                {rows.map((st) => (
                  <tr key={st.id}>
                    <td style={{ ...stickyStt, background: "#fff" }}>{st.stt}</td>
                    <td style={{ ...stickyName, background: "#fff" }}>{st.name}</td>
                    {GRID_CRIT.map((c) => {
                      const key = `${st.id}:${c.type}:${c.id}`;
                      const on = gridChecked.has(key);
                      return (
                        <td key={key} title={`${st.name} — ${c.name}`}
                          style={{ textAlign: "center", width: 104, minWidth: 104,
                            background: on ? (c.type === "pos" ? "#dcfce7" : "#fee2e2") : undefined }}>
                          <input type="checkbox" checked={on}
                            aria-label={`${st.name}: ${c.name}`}
                            style={{ width: 20, height: 20, cursor: "pointer" }}
                            onChange={(e) => setGridChecked((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(key); else next.delete(key);
                              return next;
                            })} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={GRID_CRIT.length + 2} style={{ textAlign: "center" }}>
                    Không có học sinh nào khớp “{gridSearch}”.
                  </td></tr>
                )}
              </tbody>
            </table>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-primary" disabled={saving || !gridChecked.size}
                onClick={() => void applyBulk([...gridChecked].map((key) => {
                  const [studentId, type, critId] = key.split(":");
                  return { studentId: Number(studentId), type, critId: Number(critId) };
                }))}>
                💾 Lưu tất cả ({gridChecked.size} ô đã tích)
              </button>
              <button type="button" className="btn" onClick={() => setGridChecked(new Set())}>Bỏ tích hết</button>
            </div>
          </div>
          );
        })()}
        {fastMode === "auto" && (
          <div>
            <p className="muted">
              Trang tự chấm từ điểm thi thật tháng <strong>{month}</strong>: Có tham gia thi online +1
              (không nộp khi lớp có thi: −1), mốc điểm thi thử theo điểm cao nhất trong tháng
              (2–3,5: +1 · 3,5–5: +2 · 5–6,5: +5 · từ 6,5: +10), điểm lần sau cao hơn lần trước +2.
              Mỗi tiêu chí chỉ tính một lần trong tháng — bấm lại không cộng trùng.
            </p>
            <button type="button" className="btn btn-primary" disabled={saving}
              onClick={() => void applyAuto()}>
              🤖 Tự chấm tiêu chí từ điểm thi tháng {month}
            </button>
          </div>
        )}
      </div>

      {selected && (
        <div className="card">
          <h2>📋 Chấm tiêu chí Cây Hạnh Phúc (bảng gốc)</h2>
          <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "end" }}>
            <label>Học sinh
              <select className="input" value={selected.id} onChange={(e) => setSelectedId(Number(e.target.value))}>
                {tree.map((s) => <option key={s.id} value={s.id}>{s.stt}. {s.name}</option>)}
              </select>
            </label>
            <p style={{ margin: 0 }}>
              {STAGES[selected.stageIdx].icon} <strong>{selected.name}</strong> · điểm tháng {month}:{" "}
              <strong>{selected.monthPoints} điểm</strong> · vi phạm cần cải thiện {selected.viol} lần
              {selected.dishonesty && <strong style={{ color: "#dc2626" }}> · ⚠️ đã vi phạm “Không trung thực trong thi” — không xét thi đua</strong>}
              {selected.eligible && <strong> · 🏆 Đủ điều kiện THĂNG HẠNG</strong>}
            </p>
            <button className="btn" onClick={() => void undoCrit()} disabled={saving || !(selected.events?.length)}>
              ↩️ Hoàn tác lần chấm gần nhất
            </button>
          </div>
          <p className="muted">Bấm vào một tiêu chí là điểm được cộng/trừ ngay và ghi vào lịch sử hôm nay, đúng như file gốc.</p>
          <h3 style={{ color: "#16a34a" }}>🌿 Tiêu chí Tích cực — bấm để cộng điểm</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 8 }}>
            {POS_CRIT.map((c) => (
              <button key={c.id} type="button" className="btn" disabled={saving}
                style={{ textAlign: "left", justifyContent: "space-between" }}
                onClick={() => void applyCrit("pos", c.id)}>
                <span>{c.id}. {c.name}</span><strong style={{ color: "#16a34a" }}>+{c.points}</strong>
              </button>
            ))}
          </div>
          <h3 style={{ color: "#dc2626", marginTop: 16 }}>🍂 Tiêu chí Cần cải thiện — bấm để trừ điểm</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 8 }}>
            {NEG_CRIT.map((c) => (
              <button key={c.id} type="button" className="btn" disabled={saving}
                style={{ textAlign: "left", justifyContent: "space-between", borderColor: c.id === 5 ? "#dc2626" : undefined }}
                onClick={() => void applyCrit("neg", c.id)}>
                <span>{c.id}. {c.name}{c.id === 5 ? " ⚠️" : ""}</span><strong style={{ color: "#dc2626" }}>{c.points}</strong>
              </button>
            ))}
          </div>
          <label style={{ display: "block", marginTop: 14 }}>Ghi chú riêng của giáo viên về {selected.name} (học sinh không thấy)
            <textarea className="input" rows={2} style={{ width: "100%" }}
              value={students.find((s) => s.id === selected.id)?.note ?? ""}
              onChange={(e) => setStudents((prev) => prev.map((s) =>
                s.id === selected.id ? { ...s, note: e.target.value } : s))} />
          </label>
          <button className="btn btn-primary" onClick={() => void saveNotesSettings()} disabled={saving}>
            💾 Lưu ghi chú + trọng số
          </button>
          <h3 style={{ marginTop: 18 }}>📜 Lịch sử chấm của {selected.name}</h3>
          {(selected.events?.length ?? 0) === 0
            ? <p className="muted">Chưa có lần chấm nào.</p>
            : <ul>{[...(selected.events ?? [])].reverse().slice(0, 40).map((h, i) => (
                <li key={h.id ?? i}>{h.date} — {h.name}{" "}
                  <strong style={{ color: h.points >= 0 ? "#16a34a" : "#dc2626" }}>
                    {h.points > 0 ? "+" : ""}{h.points}
                  </strong>
                </li>))}</ul>}
        </div>
      )}

      <div className="card">
        <h2>Bổ sung điểm bằng CSV (tùy chọn)</h2>
        <p className="muted">Mỗi dòng: <code>Họ và tên, điểm</code> (thang 10), ví dụ <code>Nguyễn Văn A, 7.5</code>. Chỉ cộng vào lần xem này để thầy thử phân nhóm, không lưu.</p>
        <textarea className="input" rows={4} value={csv} onChange={(e) => setCsv(e.target.value)}
          placeholder={"Nguyễn Văn A, 7.5\nTrần Thị B, 4"} style={{ width: "100%" }} />
        <button className="btn btn-primary" onClick={applyCsv} disabled={!csv.trim()}>Cộng điểm CSV vào cây</button>
      </div>
    </div>
  );
}
