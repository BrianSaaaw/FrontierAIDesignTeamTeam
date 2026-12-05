import "server-only";
import { db } from "./supabase";
import type { Winner } from "./bt";

export interface Generation {
  id: string;
  prompt_id: string;
  model: string;
  skill: string;
  path: string;
  status: "ok" | "failed";
  cost_usd: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  build_seconds: number | null;
}

export interface Vote {
  prompt_id: string;
  gen_a: string;
  gen_b: string;
  winner: Winner;
  voter: string;
  ms_to_decide: number | null;
  viewport: string | null;
  created_at: string;
}

/** Supabase caps a select at 1000 rows; page through everything. */
async function fetchAll<T>(table: string, columns: string): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await db().from(table).select(columns).range(from, from + page - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < page) return out;
  }
}

export const getGenerations = () =>
  fetchAll<Generation>(
    "generations",
    "id,prompt_id,model,skill,path,status,cost_usd,tokens_in,tokens_out,build_seconds",
  );

export const getVotes = () =>
  fetchAll<Vote>("votes", "prompt_id,gen_a,gen_b,winner,voter,ms_to_decide,viewport,created_at");

export const getPrompts = () => fetchAll<{ id: string; text: string; category: string | null }>("prompts", "id,text,category");

/** Opaque URL: only the random generation id, so the address never reveals model or skill. */
export const siteUrl = (g: Pick<Generation, "id">) => `/s/${g.id}/index.html`;
