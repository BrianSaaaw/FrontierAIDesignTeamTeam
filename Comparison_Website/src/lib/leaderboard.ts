import "server-only";
import {
  bradleyTerry,
  bootstrapRatings,
  quantile,
  varianceShares,
  MIN_COMPARISONS_FOR_CHART,
  type BTItem,
  type Comparison,
} from "./bt";
import { MODELS, SKILLS, VOTES_PER_PAIR, conditionKey, orderBy } from "./config";
import { getGenerations, getVotes, type Generation } from "./data";

export interface RatedRow extends BTItem {
  ci: { lo: number; hi: number } | null;
  inChart: boolean; // ≥ MIN_COMPARISONS_FOR_CHART
}

export interface ConditionRow extends RatedRow {
  model: string;
  skill: string;
  sites: number;
  failed: number;
  avgCostUsd: number | null;
  avgBuildSeconds: number | null;
}

export interface Leaderboard {
  computedAt: string;
  totals: {
    votes: number; voters: number; sites: number; failed: number;
    spendUsd: number | null;        // sum of every receipt's cost (incl. failed generations)
    buildSeconds: number | null;    // sum of every receipt's build time
  };
  /** Average cost & build time per site, grouped by model and by skill (from receipts). */
  spend: {
    byModel: { key: string; avgCostUsd: number | null; avgBuildSeconds: number | null; sites: number }[];
    bySkill: { key: string; avgCostUsd: number | null; avgBuildSeconds: number | null; sites: number }[];
  };
  coverage: {
    totalPairs: number;      // every same-prompt pair of working sites
    coveredPairs: number;    // pairs with at least one vote
    fullPairs: number;       // pairs judged by VOTES_PER_PAIR different graders (done)
    votesNeeded: number;     // totalPairs × VOTES_PER_PAIR
    votesTowardTarget: number; // votes that count toward that target (max VOTES_PER_PAIR per pair)
    completedPasses: number; // how many times EVERY pair has been judged
    /** Of pairs with 2 votes: how often both graders picked the same site (inter-rater agreement). */
    agreement: { pairs: number; agreed: number; rate: number | null };
    perVoter: { voter: string; votes: number }[];
  };
  models: string[];
  skills: string[];
  conditions: ConditionRow[]; // sorted by rating, best first
  byModel: RatedRow[];        // model ratings from votes between DIFFERENT models
  bySkill: RatedRow[];        // skill ratings from votes between DIFFERENT skills
  shares: {
    model: number; skill: number; interaction: number;
    ci: { model: [number, number]; skill: [number, number]; interaction: [number, number] } | null;
  } | null;
  iterations: number;
  converged: boolean;
}

export interface LeaderboardOptions {
  /** Drop votes decided faster than this many ms (default 0 = keep every vote, per Design Arena). */
  minMs?: number;
  voter?: string;
  bootstrapRounds?: number;
}

function coverageOf(gens: Generation[], votes: { gen_a: string; gen_b: string; voter: string; winner: string; created_at: string }[]) {
  const key = (x: string, y: string) => (x < y ? `${x}:${y}` : `${y}:${x}`);
  // Votes per pair, oldest first, so "the 2 graders" are the first two votes.
  const byPair = new Map<string, typeof votes>();
  for (const v of [...votes].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const k = key(v.gen_a, v.gen_b);
    byPair.set(k, [...(byPair.get(k) ?? []), v]);
  }
  const byPrompt = new Map<string, string[]>();
  for (const g of gens) if (g.status === "ok") byPrompt.set(g.prompt_id, [...(byPrompt.get(g.prompt_id) ?? []), g.id]);
  let totalPairs = 0, coveredPairs = 0, fullPairs = 0, votesTowardTarget = 0, completedPasses = Infinity;
  let agreePairs = 0, agreed = 0;
  const winnerOf = (v: (typeof votes)[number]) => (v.winner === "a" ? v.gen_a : v.winner === "b" ? v.gen_b : null);
  for (const ids of byPrompt.values())
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const list = byPair.get(key(ids[i], ids[j])) ?? [];
        const c = list.length;
        totalPairs++;
        if (c > 0) coveredPairs++;
        if (c >= VOTES_PER_PAIR) fullPairs++;
        votesTowardTarget += Math.min(c, VOTES_PER_PAIR);
        completedPasses = Math.min(completedPasses, c);
        if (c >= 2) {
          const [w1, w2] = [winnerOf(list[0]), winnerOf(list[1])];
          if (w1 && w2) { agreePairs++; if (w1 === w2) agreed++; }
        }
      }
  const perVoter = new Map<string, number>();
  for (const v of votes) perVoter.set(v.voter, (perVoter.get(v.voter) ?? 0) + 1);
  return {
    totalPairs,
    coveredPairs,
    fullPairs,
    votesNeeded: totalPairs * VOTES_PER_PAIR,
    votesTowardTarget,
    agreement: { pairs: agreePairs, agreed, rate: agreePairs ? agreed / agreePairs : null },
    completedPasses: totalPairs ? completedPasses : 0,
    perVoter: [...perVoter].map(([voter, n]) => ({ voter, votes: n })).sort((a, b) => b.votes - a.votes),
  };
}

const nums = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null).map(Number);
function sumOf(xs: (number | null)[]) {
  const v = nums(xs);
  return v.length ? v.reduce((s, x) => s + x, 0) : null;
}
function spendFor(key: string, list: Generation[]) {
  return {
    key,
    avgCostUsd: mean(nums(list.map((g) => g.cost_usd))),
    avgBuildSeconds: mean(nums(list.map((g) => g.build_seconds))),
    sites: list.length,
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

export async function computeLeaderboard(opts: LeaderboardOptions = {}): Promise<Leaderboard> {
  const [gens, allVotes] = await Promise.all([getGenerations(), getVotes()]);
  const votes = allVotes.filter(
    (v) => (!opts.minMs || (v.ms_to_decide ?? 0) >= opts.minMs) && (!opts.voter || v.voter === opts.voter),
  );
  const rounds = opts.bootstrapRounds ?? 200;
  const genById = new Map(gens.map((g) => [g.id, g]));
  const models = orderBy(gens.map((g) => g.model), MODELS);
  const skills = orderBy(gens.map((g) => g.skill), SKILLS);

  // Translate each vote into comparisons at three levels.
  const condComps: Comparison[] = [];
  const modelComps: Comparison[] = [];
  const skillComps: Comparison[] = [];
  for (const v of votes) {
    const A = genById.get(v.gen_a);
    const B = genById.get(v.gen_b);
    if (!A || !B) continue;
    condComps.push({ a: conditionKey(A.model, A.skill), b: conditionKey(B.model, B.skill), winner: v.winner });
    if (A.model !== B.model) modelComps.push({ a: A.model, b: B.model, winner: v.winner });
    if (A.skill !== B.skill) skillComps.push({ a: A.skill, b: B.skill, winner: v.winner });
  }

  // Condition level (the 12 model × skill combos) + bootstrap for variance shares.
  const condKeys = models.flatMap((m) => skills.map((s) => conditionKey(m, s)));
  const condFit = bradleyTerry(condKeys, condComps);
  const shareSamples: { model: number[]; skill: number[]; interaction: number[] } = { model: [], skill: [], interaction: [] };
  const gridOf = (items: BTItem[]) => {
    const r = new Map(items.map((it) => [it.key, it.rating]));
    return models.map((m) => skills.map((s) => r.get(conditionKey(m, s)) ?? null));
  };
  const condCI = bootstrapRatings(condKeys, condComps, rounds, 42, (items) => {
    const sh = varianceShares(gridOf(items));
    if (sh) {
      shareSamples.model.push(sh.model);
      shareSamples.skill.push(sh.skill);
      shareSamples.interaction.push(sh.interaction);
    }
  });

  const gensByCond = new Map<string, Generation[]>();
  for (const g of gens) {
    const k = conditionKey(g.model, g.skill);
    gensByCond.set(k, [...(gensByCond.get(k) ?? []), g]);
  }

  const conditions: ConditionRow[] = condFit.items.map((it) => {
    const [model, skill] = it.key.split("|");
    const list = gensByCond.get(it.key) ?? [];
    const okList = list.filter((g) => g.status === "ok");
    return {
      ...it,
      model,
      skill,
      ci: condCI.get(it.key) ?? null,
      inChart: it.comparisons >= MIN_COMPARISONS_FOR_CHART,
      sites: okList.length,
      failed: list.length - okList.length,
      avgCostUsd: mean(list.map((g) => g.cost_usd).filter((x): x is number => x !== null).map(Number)),
      avgBuildSeconds: mean(list.map((g) => g.build_seconds).filter((x): x is number => x !== null).map(Number)),
    };
  });
  conditions.sort((x, y) => (y.rating ?? -Infinity) - (x.rating ?? -Infinity));

  const rate = (keys: string[], comps: Comparison[]): RatedRow[] => {
    const ci = bootstrapRatings(keys, comps, rounds, 7);
    return bradleyTerry(keys, comps).items.map((it) => ({
      ...it,
      ci: ci.get(it.key) ?? null,
      inChart: it.comparisons >= MIN_COMPARISONS_FOR_CHART,
    }));
  };

  const pointShares = varianceShares(gridOf(condFit.items));
  const q = (xs: number[]): [number, number] => {
    const s = [...xs].sort((a, b) => a - b);
    return [quantile(s, 0.025), quantile(s, 0.975)];
  };

  return {
    computedAt: new Date().toISOString(),
    totals: {
      votes: votes.length,
      voters: new Set(votes.map((v) => v.voter)).size,
      sites: gens.filter((g) => g.status === "ok").length,
      failed: gens.filter((g) => g.status === "failed").length,
      spendUsd: sumOf(gens.map((g) => g.cost_usd)),
      buildSeconds: sumOf(gens.map((g) => g.build_seconds)),
    },
    spend: {
      byModel: models.map((m) => spendFor(m, gens.filter((g) => g.model === m))),
      bySkill: skills.map((s) => spendFor(s, gens.filter((g) => g.skill === s))),
    },
    coverage: coverageOf(gens, allVotes),
    models,
    skills,
    conditions,
    byModel: rate(models, modelComps),
    bySkill: rate(skills, skillComps),
    shares: pointShares && {
      ...pointShares,
      ci:
        shareSamples.model.length >= rounds * 0.5
          ? { model: q(shareSamples.model), skill: q(shareSamples.skill), interaction: q(shareSamples.interaction) }
          : null,
    },
    iterations: condFit.iterations,
    converged: condFit.converged,
  };
}
