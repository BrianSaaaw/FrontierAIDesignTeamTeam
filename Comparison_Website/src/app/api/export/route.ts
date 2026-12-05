import { getVoter } from "@/lib/auth";
import { getGenerations, getVotes } from "@/lib/data";

export const dynamic = "force-dynamic";

const csv = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** GET /api/export?type=votes|generations → CSV with model/skill joined in, ready for pandas/R. */
export async function GET(req: Request) {
  if (!(await getVoter())) return new Response("Not signed in", { status: 401 });
  const type = new URL(req.url).searchParams.get("type") ?? "votes";
  const gens = await getGenerations();
  let rows: Record<string, unknown>[];
  if (type === "generations") {
    rows = gens.map((g) => { const { path, ...rest } = g; void path; return rest; });
  } else {
    const byId = new Map(gens.map((g) => [g.id, g]));
    rows = (await getVotes()).map((v) => {
      const A = byId.get(v.gen_a);
      const B = byId.get(v.gen_b);
      return {
        created_at: v.created_at, voter: v.voter, prompt_id: v.prompt_id, winner: v.winner,
        a_model: A?.model, a_skill: A?.skill, b_model: B?.model, b_skill: B?.skill,
        ms_to_decide: v.ms_to_decide, viewport: v.viewport, gen_a: v.gen_a, gen_b: v.gen_b,
      };
    });
  }
  const header = rows.length ? Object.keys(rows[0]) : [];
  const body = [header.join(","), ...rows.map((r) => header.map((h) => csv(r[h])).join(","))].join("\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${type}.csv"`,
    },
  });
}
