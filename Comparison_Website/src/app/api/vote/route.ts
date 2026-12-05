import { NextResponse } from "next/server";
import { getVoter } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { pairKey, releasePair } from "@/lib/pairing";

// Forced choice: the only valid answers are A or B.
const WINNERS = new Set(["a", "b"]);

/** POST /api/vote {a, b, winner, msToDecide, viewport} → reveals which model+skill made each side. */
export async function POST(req: Request) {
  const voter = await getVoter();
  if (!voter) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    a?: string; b?: string; winner?: string; msToDecide?: number; viewport?: string;
  };
  if (!body.a || !body.b || body.a === body.b || !WINNERS.has(body.winner ?? ""))
    return NextResponse.json({ error: "Bad vote" }, { status: 400 });

  const { data: gens, error } = await db()
    .from("generations")
    .select("id,prompt_id,model,skill,status")
    .in("id", [body.a, body.b]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const A = gens?.find((g) => g.id === body.a);
  const B = gens?.find((g) => g.id === body.b);
  if (!A || !B || A.prompt_id !== B.prompt_id || A.status !== "ok" || B.status !== "ok")
    return NextResponse.json({ error: "Invalid pair" }, { status: 400 });

  const ms = Number.isFinite(body.msToDecide) ? Math.max(0, Math.round(body.msToDecide!)) : null;
  const { error: insErr } = await db().from("votes").insert({
    prompt_id: A.prompt_id,
    gen_a: A.id,
    gen_b: B.id,
    winner: body.winner,
    voter,
    ms_to_decide: ms,
    viewport: body.viewport === "mobile" ? "mobile" : "desktop",
  });
  if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 });
  await releasePair(pairKey(A.id, B.id));

  return NextResponse.json({
    reveal: { a: { model: A.model, skill: A.skill }, b: { model: B.model, skill: B.skill } },
  });
}
