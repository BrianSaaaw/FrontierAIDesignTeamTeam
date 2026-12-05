import { NextResponse } from "next/server";
import { getVoter } from "@/lib/auth";
import { computeLeaderboard } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";

/** GET /api/leaderboard?minMs=3000&voter=Clement → full leaderboard JSON (for the write-up / notebooks). */
export async function GET(req: Request) {
  if (!(await getVoter())) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const lb = await computeLeaderboard({
    minMs: Number(sp.get("minMs")) || 0,
    voter: sp.get("voter") || undefined,
  });
  return NextResponse.json(lb);
}
