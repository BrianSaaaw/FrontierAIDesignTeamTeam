import { NextResponse } from "next/server";
import { getVoter } from "@/lib/auth";
import { pickPair } from "@/lib/pairing";

export const dynamic = "force-dynamic";

/** GET /api/pair?exclude=key1,key2 → next blind matchup, {done:true}, or {busy:true} (teammates hold the rest). */
export async function GET(req: Request) {
  const voter = await getVoter();
  if (!voter) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const exclude = new Set((new URL(req.url).searchParams.get("exclude") ?? "").split(",").filter(Boolean));
  const result = await pickPair(voter, exclude);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
