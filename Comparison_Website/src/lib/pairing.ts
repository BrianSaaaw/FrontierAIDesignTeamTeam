import "server-only";
import { getGenerations, getVotes, siteUrl, type Generation } from "./data";
import { db } from "./supabase";
import { VOTES_PER_PAIR } from "./config";

export const pairKey = (x: string, y: string) => (x < y ? `${x}:${y}` : `${y}:${x}`);

/** How long a handed-out pair stays reserved for one voter if they don't vote on it. */
export const LEASE_SECONDS = 15 * 60;

export interface PairPayload {
  key: string;
  prompt: { id: string; text: string };
  a: { id: string; url: string };
  b: { id: string; url: string };
}

export type PickResult = PairPayload | { done: true } | { busy: true };

/**
 * Picks the next matchup so several people voting at once split the work:
 *  - both sites come from the SAME prompt (so prompt difficulty cancels out),
 *  - skip pairs this voter already judged, and pairs currently reserved by a teammate,
 *  - take a pair with the fewest votes so far: every pair gets its 1st vote before
 *    any pair gets a 2nd,
 *  - stop at VOTES_PER_PAIR (2): each pair is judged by exactly 2 different graders,
 *    because a grader never sees the same pair twice and a pair on screen is reserved,
 *  - reserve it for this voter atomically (claim_pair in the DB), so two people asking
 *    at the same instant never get the same pair,
 *  - random tie-break and random left/right placement.
 * Model and skill are never sent to the browser until after the vote.
 */
export async function pickPair(voter: string, exclude: Set<string>): Promise<PickResult> {
  const [gens, votes, leases] = await Promise.all([getGenerations(), getVotes(), getActiveLeases()]);
  const ok = gens.filter((g) => g.status === "ok");

  const counts = new Map<string, number>();
  const seenByVoter = new Set<string>();
  for (const v of votes) {
    const k = pairKey(v.gen_a, v.gen_b);
    counts.set(k, (counts.get(k) ?? 0) + 1);
    if (v.voter === voter) seenByVoter.add(k);
  }
  const heldByOthers = new Set(leases.filter((l) => l.voter !== voter).map((l) => l.pair_key));

  const byPrompt = new Map<string, Generation[]>();
  for (const g of ok) byPrompt.set(g.prompt_id, [...(byPrompt.get(g.prompt_id) ?? []), g]);

  const candidates: { a: Generation; b: Generation; key: string; count: number; r: number }[] = [];
  let blockedByTeammates = 0;
  for (const list of byPrompt.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const key = pairKey(list[i].id, list[j].id);
        if (exclude.has(key) || seenByVoter.has(key)) continue;
        // Retired: already judged by the target number of different graders.
        if ((counts.get(key) ?? 0) >= VOTES_PER_PAIR) continue;
        if (heldByOthers.has(key)) { blockedByTeammates++; continue; }
        candidates.push({ a: list[i], b: list[j], key, count: counts.get(key) ?? 0, r: Math.random() });
      }
    }
  }
  if (candidates.length === 0) return blockedByTeammates > 0 ? { busy: true } : { done: true };

  // Fewest votes first, random order within the same count.
  candidates.sort((x, y) => x.count - y.count || x.r - y.r);

  // Try to reserve; if a teammate grabbed it a split-second earlier, move to the next one.
  for (const c of candidates.slice(0, 25)) {
    const { data: claimed, error } = await db().rpc("claim_pair", {
      p_key: c.key, p_voter: voter, p_ttl_seconds: LEASE_SECONDS,
    });
    if (error) throw new Error(`claim_pair: ${error.message}`);
    if (!claimed) continue;

    let [a, b] = [c.a, c.b];
    if (Math.random() < 0.5) [a, b] = [b, a];
    const { data: prompt } = await db().from("prompts").select("id,text").eq("id", a.prompt_id).single();
    return {
      key: c.key,
      prompt: prompt ?? { id: a.prompt_id, text: "" },
      a: { id: a.id, url: siteUrl(a) },
      b: { id: b.id, url: siteUrl(b) },
    };
  }
  return { busy: true };
}

async function getActiveLeases(): Promise<{ pair_key: string; voter: string }[]> {
  const { data, error } = await db()
    .from("pair_leases")
    .select("pair_key,voter")
    .gt("expires_at", new Date().toISOString());
  if (error) throw new Error(`pair_leases: ${error.message}`);
  return data ?? [];
}

/** Free the reservation once the pair has been voted on. */
export async function releasePair(key: string) {
  await db().from("pair_leases").delete().eq("pair_key", key);
}
