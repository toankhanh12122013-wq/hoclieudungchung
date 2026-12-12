// POST /api/cay-hanh-phuc/student { pin } -> danh sách lớp để chọn tên
// POST /api/cay-hanh-phuc/student { pin, studentId } -> cây của lớp,
//   vị trí của chính em nổi bật; bạn khác chỉ hiện tên + giai đoạn + nhóm,
//   KHÔNG hiện điểm chi tiết. Dùng chung mã PIN vào lớp, không PIN riêng.
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb, isDbConfigured } from "@/lib/db";
import {
  PIN_COOKIE, PIN_TICKET_HOURS, createPinTicket, isValidPin, pinRateLimiter,
} from "@/lib/class-pin";
import { findClassByPin, loadRoster } from "@/lib/room-access";
import { loadCayExtras, loadClassScores, mergeCriteria } from "@/lib/cay-hanh-phuc-data";
import { buildTree, currentMonth, STAGES } from "@/lib/cay-hanh-phuc";

export const dynamic = "force-dynamic";

const err = (m: string, s: number) => NextResponse.json({ error: m }, { status: s });

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) return err("Chưa cấu hình cơ sở dữ liệu. Em báo giáo viên nhé.", 503);
  const body = await req.json().catch(() => ({}));
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  if (!isValidPin(pin)) return err("Em nhập mã PIN vào lớp gồm 4 đến 6 chữ số nhé.", 400);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const key = `${ip}:cay-hanh-phuc`;
  const locked = pinRateLimiter.lockedSeconds(key);
  if (locked > 0) return err(`Em đã nhập sai mã PIN nhiều lần. Hãy chờ ${locked} giây rồi thử lại.`, 429);

  const db = getDb();
  let cls;
  try { cls = await findClassByPin(db, pin); } catch {
    return err("Chưa dùng được mã PIN. Em báo giáo viên kiểm tra lại nhé.", 503);
  }
  if (!cls || !cls.pinHash) {
    const lock = pinRateLimiter.recordFail(key);
    return err(lock > 0
      ? `Mã PIN chưa đúng. Em chờ ${lock} giây rồi thử lại.`
      : "Mã PIN chưa đúng. Em kiểm tra lại mã PIN vào lớp của mình nhé.", 401);
  }
  pinRateLimiter.recordSuccess(key);
  const store = await cookies();
  store.set(PIN_COOKIE, createPinTicket(cls.id, cls.pinHash), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: PIN_TICKET_HOURS * 3600,
  });

  const roster = await loadRoster(db, cls.id);
  const studentId = Number(body?.studentId ?? 0);
  if (!studentId) {
    return NextResponse.json({ className: cls.name, roster, rosterEmpty: roster.length === 0 });
  }
  if (!roster.some((r) => r.id === studentId)) {
    return err("Tên em chọn không thuộc lớp này. Em chọn lại tên của mình nhé.", 400);
  }
  const extras = await loadCayExtras(db, cls.id);
  const tree = buildTree(
    mergeCriteria(await loadClassScores(db, cls), extras),
    extras.settings.eps, extras.settings.minPts, extras.settings.weights);
  const me = tree.find((s) => s.id === studentId)!;
  return NextResponse.json({
    className: cls.name,
    me: {
      id: me.id, name: me.name, avg: me.avg, latest: me.latest,
      attempts: me.attempts, points: me.points,
      stage: STAGES[me.stageIdx].name, stageIcon: STAGES[me.stageIdx].icon,
      group: me.group, x: me.x, y: me.y,
      monthPoints: me.monthPoints, viol: me.viol, eligible: me.eligible, stt: me.stt,
      promotion: extras.promotions.find((x) => x.studentId === studentId) ?? null,
      month: currentMonth(), dishonesty: me.dishonesty,
      // Chi tiết tiêu chí tháng này của CHÍNH em (không của bạn khác)
      events: me.events.filter((e) => e.date.slice(0, 7) === currentMonth())
        .map((e) => ({ date: e.date, type: e.type, name: e.name, points: e.points })),
    },
    // Riêng tư: bạn cùng lớp hoàn toàn ẩn danh — không tên, không điểm,
    // chỉ lá theo giai đoạn/nhóm và chấm ẩn danh trên biểu đồ.
    classmates: tree.map((s, i) => ({
      id: i, stageIdx: s.stageIdx, group: s.group,
      x: s.x, y: s.y, isMe: s.id === studentId,
    })),
    stageCounts: STAGES.map((_, i) => tree.filter((s) => s.stageIdx === i).length),
  });
}
