// Cây Hạnh Phúc: giai đoạn cây + phân nhóm DBSCAN theo điểm thi thật.
// Logic lấy từ file gốc cay-hanh-phuc của thầy: 6 giai đoạn
// Hạt mầm -> Trái; DBSCAN gom học sinh điểm gần nhau, cụm tâm cao nhất
// "Mũi nhọn", thấp nhất "Nguy cơ", giữa "An toàn", nhiễu "Ngoại lệ".

export const STAGES = [
  { min: 0, name: "Hạt mầm", icon: "🌱", color: "#a16207" },
  { min: 10, name: "Mầm xanh", icon: "🌿", color: "#65a30d" },
  { min: 15, name: "Chồi non", icon: "🌲", color: "#16a34a" },
  { min: 20, name: "Lá", icon: "🍃", color: "#059669" },
  { min: 25, name: "Hoa", icon: "🌸", color: "#db2777" },
  { min: 30, name: "Trái", icon: "🍎", color: "#dc2626" },
] as const;

export function stageIdxOf(points: number): number {
  const p = Math.max(0, points);
  let idx = 0;
  for (let i = 0; i < STAGES.length; i++) if (p >= STAGES[i].min) idx = i;
  return idx;
}

/** Chứng nhận chỉ cấp khi đạt giai đoạn Trái (30 điểm) và đủ điều kiện
 *  thăng hạng; các mốc dưới Trái chỉ thông báo chúc mừng. */
export const CERTIFICATE_STAGE_IDX = STAGES.length - 1;
export function hasCertificate(p: { toStage: number; points: number; eligible: boolean }): boolean {
  return p.eligible && p.points >= STAGES[CERTIFICATE_STAGE_IDX].min && p.toStage >= CERTIFICATE_STAGE_IDX;
}

/** Điểm cây: điểm trung bình (thang 10) x 3 -> thang 0..30 của 6 giai đoạn. */
export function treePoints(avg: number | null): number {
  if (avg === null || !Number.isFinite(avg)) return 0;
  return Math.round(Math.max(0, Math.min(10, avg)) * 3 * 10) / 10;
}

export type GroupName = "Mũi nhọn" | "An toàn" | "Nguy cơ" | "Ngoại lệ" | "Chưa có điểm";
export const GROUP_COLORS: Record<GroupName, string> = {
  "Mũi nhọn": "#16a34a",
  "An toàn": "#2563eb",
  "Nguy cơ": "#dc2626",
  "Ngoại lệ": "#d97706",
  "Chưa có điểm": "#9ca3af",
};

export interface DbscanPoint { x: number; y: number }

/** Tiêu chí NGUYÊN VĂN từ file Cây Hạnh Phúc gốc của thầy (POS_CRIT/NEG_CRIT):
 *  giáo viên bấm một tiêu chí là cộng/trừ điểm ngay, ghi lịch sử theo ngày.
 *  Điểm tháng >= 30, vi phạm cần cải thiện <= 1 lần và không vi phạm
 *  "Không trung thực trong thi" thì đủ điều kiện thăng hạng. */
export interface Criterion { id: number; name: string; points: number }
export const POS_CRIT: Criterion[] = [
  { id: 1, name: "Có tham gia tiết học", points: 2 },
  { id: 2, name: "Làm đầy đủ bài tập về nhà", points: 2 },
  { id: 3, name: "Tham gia xây dựng bài", points: 2 },
  { id: 4, name: "Biết cách sử dụng máy tính", points: 2 },
  { id: 5, name: "Giúp bạn trong học tập", points: 5 },
  { id: 6, name: "Hoàn thành nhiệm vụ", points: 2 },
  { id: 7, name: "Lên bảng làm bài đúng", points: 2 },
  { id: 8, name: "Có tính vượt khó, chăm chỉ", points: 2 },
  { id: 9, name: "Điểm tối đa 1 phần trong đề thi", points: 2 },
  { id: 10, name: "Nhận xét đúng bài làm của bạn", points: 2 },
  { id: 11, name: "Tham gia trò chơi tích cực", points: 1 },
  { id: 12, name: "Điểm thi thử lần sau cao hơn lần trước", points: 2 },
  { id: 13, name: "Có tham gia thi online", points: 1 },
  { id: 14, name: "2 ≤ Thi thử < 3.5", points: 1 },
  { id: 15, name: "3.5 ≤ Thi thử < 5", points: 2 },
  { id: 16, name: "5 ≤ Thi thử < 6.5", points: 5 },
  { id: 17, name: "Thi thử ≥ 6.5", points: 10 },
  { id: 18, name: "Giúp được bạn tiến bộ có minh chứng", points: 5 },
];
export const NEG_CRIT: Criterion[] = [
  { id: 1, name: "Vắng không phép", points: -1 },
  { id: 2, name: "Không làm bài tập về nhà", points: -1 },
  { id: 3, name: "Làm việc riêng", points: -1 },
  { id: 4, name: "Không đem máy tính", points: -1 },
  { id: 5, name: "Không trung thực trong thi", points: -5 },
  { id: 6, name: "Ngủ trong giờ học", points: -1 },
  { id: 7, name: "Nói chuyện riêng", points: -1 },
  { id: 8, name: "Chơi game trong giờ học", points: -2 },
  { id: 9, name: "Không tham gia thi online", points: -1 },
  { id: 10, name: "Đi học muộn", points: -1 },
  { id: 11, name: "Không tô, tô thiếu hoặc tô sai phiếu TLTN", points: -10 },
];
export interface CriterionEvent {
  id?: number; date: string; type: "pos" | "neg"; critId: number;
  name: string; points: number;
}
export interface MonthStats { points: number; viol: number; dishonesty: boolean; eligible: boolean }
export function monthStats(events: CriterionEvent[], month: string): MonthStats {
  let points = 0, viol = 0, dishonesty = false;
  for (const h of events) {
    if (h.date.slice(0, 7) !== month) continue;
    points += h.points;
    if (h.type === "neg") {
      viol++;
      if (h.name === "Không trung thực trong thi" || h.name === "Sử dụng tài liệu trong kiểm tra") dishonesty = true;
    }
  }
  return { points, viol, dishonesty, eligible: points >= 30 && viol <= 1 && !dishonesty };
}
export const currentMonth = () => new Date().toISOString().slice(0, 7);

/** Tự động chấm tiêu chí từ điểm thi thật trong tháng (idempotent):
 *  - Có tham gia thi online (+1) nếu có bài nộp trong tháng;
 *    Không tham gia thi online (−1) nếu lớp có bài thi trong tháng mà em không nộp.
 *  - Mốc điểm thi thử theo điểm CAO NHẤT trong tháng (chỉ một mốc 14–17).
 *  - Điểm lần sau cao hơn lần trước (+2) nếu bài mới nhất trong tháng
 *    cao hơn bài liền trước (trong tháng hoặc trước đó).
 *  Mỗi tiêu chí tự động chỉ tính MỘT lần trong tháng: nếu tháng đó đã có
 *  sự kiện cùng loại + cùng mã tiêu chí (tự động hay thầy chấm tay) thì bỏ qua,
 *  bấm nút tự động nhiều lần không cộng trùng. Riêng mốc điểm: đã có bất kỳ
 *  mốc 14–17 nào trong tháng thì không cộng mốc nữa. */
export interface DatedScore { at: string; score: number }
export interface AutoItem { type: "pos" | "neg"; critId: number }
export function autoCriteriaForStudent(
  history: DatedScore[], month: string, classHadExamInMonth: boolean
): AutoItem[] {
  const sorted = [...history].sort((a, b) => a.at.localeCompare(b.at));
  const inMonth = sorted.filter((s) => s.at.slice(0, 7) === month);
  const out: AutoItem[] = [];
  if (inMonth.length) {
    out.push({ type: "pos", critId: 13 });
    const best = Math.max(...inMonth.map((s) => s.score));
    if (best >= 6.5) out.push({ type: "pos", critId: 17 });
    else if (best >= 5) out.push({ type: "pos", critId: 16 });
    else if (best >= 3.5) out.push({ type: "pos", critId: 15 });
    else if (best >= 2) out.push({ type: "pos", critId: 14 });
    const latest = inMonth[inMonth.length - 1];
    const prev = sorted.filter((s) => s.at < latest.at).pop();
    if (prev && latest.score > prev.score) out.push({ type: "pos", critId: 12 });
  } else if (classHadExamInMonth) {
    out.push({ type: "neg", critId: 9 });
  }
  return out;
}
export function planAutoCriteria(
  history: DatedScore[], events: CriterionEvent[], month: string, classHadExamInMonth: boolean
): AutoItem[] {
  const done = new Set(events.filter((e) => e.date.slice(0, 7) === month)
    .map((e) => `${e.type}:${e.critId}`));
  const bandDone = [14, 15, 16, 17].some((id) => done.has(`pos:${id}`));
  return autoCriteriaForStudent(history, month, classHadExamInMonth)
    .filter((it) => !done.has(`${it.type}:${it.critId}`))
    .filter((it) => !(bandDone && it.type === "pos" && it.critId >= 14 && it.critId <= 17));
}
/** Trọng số phân cụm: điểm thi và điểm tiêu chí tháng (quy thang 10). */
export interface ClusterWeights { score: number; criteria: number }
export const DEFAULT_WEIGHTS: ClusterWeights = { score: 1, criteria: 0.6 };

export interface DbscanResult {
  labels: number[];
  types: ("core" | "border" | "noise")[];
  nClusters: number;
}

/** DBSCAN nguyên logic file gốc (eps = bán kính, minPts gồm chính điểm). */
export function runDBSCAN(
  pts: (DbscanPoint | number[])[], eps: number, minPts: number
): DbscanResult {
  const vec = pts.map((p) => (Array.isArray(p) ? p : [p.x, p.y]));
  const n = vec.length;
  const neigh: number[][] = vec.map((p) => {
    const r: number[] = [];
    vec.forEach((q, j) => {
      let d2 = 0;
      for (let k = 0; k < p.length; k++) { const d = p[k] - (q[k] ?? p[k]); d2 += d * d; }
      if (Math.sqrt(d2) <= eps) r.push(j);
    });
    return r;
  });
  const labels: (number | undefined)[] = new Array(n);
  let cid = 0;
  for (let i = 0; i < n; i++) {
    if (labels[i] !== undefined) continue;
    if (neigh[i].length < minPts) { labels[i] = -1; continue; }
    labels[i] = cid;
    const seeds = neigh[i].slice();
    let k = 0;
    while (k < seeds.length) {
      const m = seeds[k++];
      if (labels[m] === -1) labels[m] = cid;
      if (labels[m] !== undefined) continue;
      labels[m] = cid;
      if (neigh[m].length >= minPts) {
        for (const x of neigh[m]) if (!seeds.includes(x)) seeds.push(x);
      }
    }
    cid++;
  }
  const types = labels.map((l, i) =>
    l === undefined || l === -1 ? "noise" as const : neigh[i].length >= minPts ? "core" as const : "border" as const
  );
  return { labels: labels.map((l) => l ?? -1), types, nClusters: cid };
}

/** Tên nhóm theo tâm cụm: cao nhất Mũi nhọn, thấp nhất Nguy cơ, giữa An toàn. */
export function clusterGroups(
  pts: DbscanPoint[], labels: number[], nClusters: number, values?: (number | null)[]
): Record<number, GroupName> {
  const cents: { c: number; v: number }[] = [];
  for (let c = 0; c < nClusters; c++) {
    let sx = 0, sy = 0, cnt = 0;
    pts.forEach((p, i) => {
      if (labels[i] === c) { sx += values?.[i] ?? p.x; sy += values?.[i] ?? p.y; cnt++; }
    });
    if (cnt) cents.push({ c, v: (sx + sy) / cnt });
  }
  cents.sort((a, b) => b.v - a.v);
  const map: Record<number, GroupName> = {};
  cents.forEach((e, rank) => {
    if (nClusters <= 1) map[e.c] = "An toàn";
    else if (rank === 0) map[e.c] = "Mũi nhọn";
    else if (rank === cents.length - 1) map[e.c] = "Nguy cơ";
    else map[e.c] = "An toàn";
  });
  return map;
}

export interface StudentScores {
  id: number;
  name: string;
  stt: number;
  scores: number[]; // theo thời gian, thang 10
  scoreHistory?: DatedScore[]; // điểm kèm ngày nộp (cho chấm tự động)
  events?: CriterionEvent[];
  note?: string;
}

export interface TreeStudent extends StudentScores {
  avg: number | null;
  latest: number | null;
  attempts: number;
  x: number | null; // TB nửa đầu lịch sử (điểm xuất phát)
  y: number | null; // TB nửa sau (điểm hiện tại)
  points: number;
  events: CriterionEvent[];
  monthPoints: number;
  viol: number;
  dishonesty: boolean;
  eligible: boolean;
  /** Điểm tiêu chí tháng quy thang 10 (30 điểm tháng = 10). */
  criteriaScore: number | null;
  /** Điểm tổng hợp có trọng số: điểm thi + tiêu chí (thang 10). */
  composite: number | null;
  note: string;
  stageIdx: number;
  group: GroupName;
  type: "core" | "border" | "noise" | null;
}

const avgOf = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const r2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

export function buildTree(
  students: StudentScores[], eps = 0.8, minPts = 3,
  weights: ClusterWeights = DEFAULT_WEIGHTS, month = currentMonth()
): TreeStudent[] {
  const ws = Math.max(0, weights.score), wc = Math.max(0, weights.criteria);
  const base = students.map((s) => {
    const avg = avgOf(s.scores);
    const half = Math.max(1, Math.floor(s.scores.length / 2));
    let x = s.scores.length ? avgOf(s.scores.slice(0, half)) : null;
    let y = s.scores.length ? avgOf(s.scores.slice(half).length ? s.scores.slice(half) : s.scores) : null;
    const events = s.events ?? [];
    const ms = monthStats(events, month);
    const cAvg = events.length ? Math.max(0, Math.min(10, ms.points / 3)) : null;
    const composite = avg !== null && cAvg !== null && ws + wc > 0
      ? (ws * avg + wc * cAvg) / (ws + wc)
      : avg ?? cAvg;
    if (x === null && composite !== null) x = composite;
    if (y === null && composite !== null) y = composite;
    // Giai đoạn theo điểm tháng như file gốc khi đã chấm tiêu chí;
    // chưa chấm thì tạm theo điểm thi trung bình x 3.
    const points = events.length ? ms.points : treePoints(composite);
    return {
      ...s, avg: r2(avg), latest: s.scores.length ? s.scores[s.scores.length - 1] : null,
      attempts: s.scores.length, x: r2(x), y: r2(y), points,
      events, monthPoints: ms.points, viol: ms.viol, dishonesty: ms.dishonesty,
      eligible: ms.eligible, criteriaScore: r2(cAvg),
      composite: r2(composite), note: s.note ?? "",
      stageIdx: stageIdxOf(points),
      group: "Chưa có điểm" as GroupName, type: null as TreeStudent["type"],
    };
  });
  const idx = base.map((s, i) => (s.composite !== null ? i : -1)).filter((i) => i >= 0);
  if (idx.length) {
    // Vector DBSCAN: [điểm xuất phát, điểm hiện tại, điểm tiêu chí tháng quy thang 10],
    // nhân căn trọng số; tiêu chí chưa đánh giá lấy TB tiêu chí/điểm hiện tại
    // làm giá trị trung tính để học sinh chưa được đánh giá không bị phạt.
    const sScore = Math.sqrt(ws), sCrit = Math.sqrt(wc);
    const vecs = idx.map((i) => {
      const s = base[i];
      const neutral = s.criteriaScore ?? s.y ?? s.composite ?? 0;
      return [
        (s.x ?? neutral) * sScore, (s.y ?? neutral) * sScore,
        neutral * sCrit,
      ];
    });
    const pts = idx.map((i) => ({ x: base[i].x!, y: base[i].y! }));
    const res = runDBSCAN(vecs, eps, minPts);
    const groups = clusterGroups(pts, res.labels, res.nClusters, idx.map((i) => base[i].composite));
    idx.forEach((bi, k) => {
      base[bi].type = res.types[k];
      base[bi].group = res.labels[k] === -1 ? "Ngoại lệ" : groups[res.labels[k]];
    });
  }
  return base;
}

export function normalizeName(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d")
    .toLowerCase().replace(/\s+/g, " ").trim();
}
