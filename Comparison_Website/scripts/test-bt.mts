/** Offline sanity check of the Bradley-Terry implementation (no database needed): npm run test:bt */
import { bradleyTerry, varianceShares, type Comparison } from "../src/lib/bt";

const truth: Record<string, number> = { A: 200, B: 100, C: 0, D: -300 };
const keys = Object.keys(truth);
const comps: Comparison[] = [];
let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < 20000; i++) {
  const a = keys[Math.floor(rand() * 4)];
  let b = keys[Math.floor(rand() * 4)];
  if (a === b) b = keys[(keys.indexOf(a) + 1) % 4];
  const pA = 1 / (1 + 10 ** ((truth[b] - truth[a]) / 400));
  comps.push({ a, b, winner: rand() < pA ? "a" : "b" });
}
const fit = bradleyTerry(keys, comps);
const fitted = Object.fromEntries(fit.items.map((it) => [it.key, it.rating!]));
const gapsOk = [["A", "B", 100], ["B", "C", 100], ["C", "D", 300]].every(
  ([x, y, gap]) => Math.abs(fitted[x as string] - fitted[y as string] - (gap as number)) < 25,
);
console.log({ iterations: fit.iterations, converged: fit.converged, fitted });
console.log(gapsOk ? "PASS: rating gaps recovered within 25 points" : "FAIL: rating gaps off");

const shares = varianceShares([[100, 120], [-100, -80]]);
console.log("variance shares (model-dominated grid):", shares);
if (!gapsOk || !fit.converged || !shares || shares.model < 0.9) process.exit(1);
