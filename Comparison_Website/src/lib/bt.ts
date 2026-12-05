/**
 * Bradley-Terry ranking, following the Design Arena methodology
 * (https://www.designarena.ai/about):
 *
 *  - Iterative (MM / Zermelo) algorithm: for each item i,
 *        strength_i ← wins_i / Σ_j [ n_ij / (strength_i + strength_j) ]
 *  - Strengths are normalized every iteration to prevent numerical drift.
 *  - Converges when no strength moves more than 0.0001, or after 200 iterations.
 *  - Rating = 400 × log10(strength).
 *  - Every vote is weighted equally; no filtering or editorial adjustment.
 *
 * Forced choice: every vote is a win for A or for B (no ties).
 */

export const BT_TOLERANCE = 1e-4;
export const BT_MAX_ITER = 200;
/** Items with fewer comparisons than this are left out of the main bar chart. */
export const MIN_COMPARISONS_FOR_CHART = 50;

export type Winner = "a" | "b";

/** One pairwise comparison between two items (by key). */
export interface Comparison {
  a: string;
  b: string;
  winner: Winner;
}

export interface BTItem {
  key: string;
  strength: number;
  /** 400 × log10(strength); null when the item has no wins (strength → 0). */
  rating: number | null;
  wins: number;
  comparisons: number;
  /** wins / comparisons. */
  winRate: number | null;
}

export interface BTResult {
  items: BTItem[];
  iterations: number;
  converged: boolean;
}

export function bradleyTerry(keys: string[], comparisons: Comparison[]): BTResult {
  const idx = new Map(keys.map((k, i) => [k, i]));
  const n = keys.length;
  const wins = new Float64Array(n);
  const games = new Float64Array(n);
  // pairCount[i][j] = number of comparisons between i and j
  const pairCount: Float64Array[] = Array.from({ length: n }, () => new Float64Array(n));

  for (const c of comparisons) {
    const i = idx.get(c.a);
    const j = idx.get(c.b);
    if (i === undefined || j === undefined || i === j) continue;
    if (c.winner !== "a" && c.winner !== "b") continue; // forced choice: anything else is ignored
    pairCount[i][j] += 1;
    pairCount[j][i] += 1;
    games[i] += 1;
    games[j] += 1;
    if (c.winner === "a") wins[i] += 1;
    else wins[j] += 1;
  }

  let p = new Float64Array(n).fill(1);
  let iterations = 0;
  let converged = false;

  for (let iter = 0; iter < BT_MAX_ITER; iter++) {
    iterations = iter + 1;
    const next = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let denom = 0;
      for (let j = 0; j < n; j++) {
        if (i !== j && pairCount[i][j] > 0) denom += pairCount[i][j] / (p[i] + p[j]);
      }
      // An item with no comparisons keeps its current strength.
      next[i] = denom > 0 ? wins[i] / denom : p[i];
    }
    // Normalize so the mean strength is 1.
    let sum = 0;
    for (let i = 0; i < n; i++) sum += next[i];
    const scale = sum > 0 ? n / sum : 1;
    let maxDiff = 0;
    for (let i = 0; i < n; i++) {
      next[i] *= scale;
      maxDiff = Math.max(maxDiff, Math.abs(next[i] - p[i]));
    }
    p = next;
    if (maxDiff < BT_TOLERANCE) {
      converged = true;
      break;
    }
  }

  const items: BTItem[] = keys.map((key, i) => ({
    key,
    strength: p[i],
    rating: p[i] > 0 ? 400 * Math.log10(p[i]) : null,
    wins: wins[i],
    comparisons: games[i],
    winRate: games[i] > 0 ? wins[i] / games[i] : null,
  }));
  return { items, iterations, converged };
}

/**
 * Bootstrap confidence intervals: resample the votes with replacement and refit.
 * This is our addition on top of the Design Arena method (it does not change the
 * point estimates); it shows how certain each rating is.
 */
export function bootstrapRatings(
  keys: string[],
  comparisons: Comparison[],
  rounds = 200,
  seed = 42,
  onRound?: (items: BTItem[]) => void,
): Map<string, { lo: number; hi: number }> {
  const rand = mulberry32(seed);
  const samples = new Map<string, number[]>(keys.map((k) => [k, []]));
  const m = comparisons.length;
  if (m === 0) return new Map();
  for (let r = 0; r < rounds; r++) {
    const resampled: Comparison[] = new Array(m);
    for (let t = 0; t < m; t++) resampled[t] = comparisons[Math.floor(rand() * m)];
    const fit = bradleyTerry(keys, resampled).items;
    for (const it of fit) {
      if (it.rating !== null) samples.get(it.key)!.push(it.rating);
    }
    onRound?.(fit);
  }
  const out = new Map<string, { lo: number; hi: number }>();
  for (const [k, xs] of samples) {
    if (xs.length < rounds * 0.5) continue; // too many zero-win resamples to be meaningful
    xs.sort((x, y) => x - y);
    out.set(k, { lo: quantile(xs, 0.025), hi: quantile(xs, 0.975) });
  }
  return out;
}

export function quantile(sorted: number[], q: number) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Two-way decomposition of the 16 condition ratings (model × skill grid):
 * how much of the spread in ratings is explained by which model was used, by
 * which skill was used, and by their interaction. Needs a complete grid.
 */
export function varianceShares(
  grid: (number | null)[][], // grid[modelIndex][skillIndex]
): { model: number; skill: number; interaction: number } | null {
  const M = grid.length;
  const S = M ? grid[0].length : 0;
  if (M < 2 || S < 2 || grid.some((row) => row.some((v) => v === null))) return null;
  const g = grid as number[][];
  const grand = g.flat().reduce((s, v) => s + v, 0) / (M * S);
  const rowMean = g.map((row) => row.reduce((s, v) => s + v, 0) / S);
  const colMean = Array.from({ length: S }, (_, s) => g.reduce((acc, row) => acc + row[s], 0) / M);
  let ssModel = 0, ssSkill = 0, ssInt = 0;
  for (let m = 0; m < M; m++) ssModel += S * (rowMean[m] - grand) ** 2;
  for (let s = 0; s < S; s++) ssSkill += M * (colMean[s] - grand) ** 2;
  for (let m = 0; m < M; m++)
    for (let s = 0; s < S; s++) ssInt += (g[m][s] - rowMean[m] - colMean[s] + grand) ** 2;
  const total = ssModel + ssSkill + ssInt;
  if (total === 0) return { model: 0, skill: 0, interaction: 0 };
  return { model: ssModel / total, skill: ssSkill / total, interaction: ssInt / total };
}
