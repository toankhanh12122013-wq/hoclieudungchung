import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getTrialState } from "@/lib/trial";

export const dynamic = "force-dynamic";

/** GET /api/auth/me — trả session hiện tại, hoặc 401 khi chưa đăng nhập. */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Chưa đăng nhập." },
      { status: 401 }
    );
  }
  const trial = await getTrialState(session.id);
  return NextResponse.json({
    ok: true,
    teacher: {
      ...session,
      isPro: trial?.isPro ?? session.role === "admin",
      trialUsesLeft: trial?.trialUsesLeft ?? null,
    },
  });
}
