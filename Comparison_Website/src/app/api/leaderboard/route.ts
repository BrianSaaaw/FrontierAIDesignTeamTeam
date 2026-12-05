import { NextResponse } from "next/server";
import { getVoter } from "@/lib/auth";
import { computeLeaderboard } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";

/**
 * GET /api/leaderboard?minMs=3000 → full leaderboard JSON (for the write-up / notebooks).
 * Public, like the leaderboard page. Voter names (per-person counts, ?voter= filter)
 * are only available to signed-in teammates.
 */
export async function GET(req: Request) {
  const signedIn = !!(await getVoter());
  const sp = new URL(req.url).searchParams;
  const lb = await computeLeaderboard({
    minMs: Number(sp.get("minMs")) || 0,
    voter: signedIn ? sp.get("voter") || undefined : undefined,
  });
  if (!signedIn) lb.coverage.perVoter = [];
  return NextResponse.json(lb);
}
