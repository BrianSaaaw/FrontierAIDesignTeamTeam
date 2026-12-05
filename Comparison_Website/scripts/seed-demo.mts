/**
 * Demo data so the whole arena can be tested before the real sites exist.
 *   npm run demo                 → 10 demo prompts × 3 models × 4 skill conditions = 120 placeholder sites
 *   npm run demo -- --votes 3000 → also simulate 3000 votes from a known "true" ranking and
 *                                  check the Bradley-Terry fit recovers it
 *   npm run demo -- --reset      → delete ONLY the demo prompts/sites/votes (ids start with "demo-")
 */
import { supabase, uploadFile, mapLimit, BUCKET } from "./_shared.mts";
import { MODELS, SKILLS, PROMPT_COUNT, conditionKey } from "../src/lib/config";
import { bradleyTerry, type Comparison, type Winner } from "../src/lib/bt";

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] ?? "" : undefined; };

const models = Object.keys(MODELS);
const skills = Object.keys(SKILLS);
const prompts = Array.from({ length: PROMPT_COUNT }, (_, i) => `demo-${String(i + 1).padStart(2, "0")}`);
// Hidden "truth" for the simulation: the model matters a lot, the skill a little.
// Order follows MODELS in config: GPT 6.1 Sol, Claude Opus 5.5, Inkling 2 Small.
const MODEL_TRUTH = [30, 140, -170];
const MODEL_COST = [0.45, 1.0, 0.15];   // demo-only $ per site (Inkling runs on Modal credits)
const MODEL_TIME = [170, 240, 330];     // demo-only seconds per site
const SKILL_TRUTH = [-50, 40, 15, -5];
const truth = (m: number, s: number) => MODEL_TRUTH[m % MODEL_TRUTH.length] + SKILL_TRUTH[s % 4];

if (args.includes("--reset")) {
  const { data: gens } = await supabase.from("generations").select("id,path").like("prompt_id", "demo-%");
  const ids = (gens ?? []).map((g) => g.id);
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    await supabase.from("votes").delete().in("gen_a", chunk);
    await supabase.from("votes").delete().in("gen_b", chunk);
  }
  const paths = (gens ?? []).map((g) => `${g.path}/index.html`);
  for (let i = 0; i < paths.length; i += 100) await supabase.storage.from(BUCKET).remove(paths.slice(i, i + 100));
  await supabase.from("generations").delete().like("prompt_id", "demo-%");
  await supabase.from("prompts").delete().like("id", "demo-%");
  console.log(`Removed ${ids.length} demo sites and their votes.`);
  process.exit(0);
}

function demoHtml(p: string, m: number, s: number) {
  const q = (truth(m, s) + 250) / 500; // 0..1 "quality"
  const hue = (m * 90 + s * 22) % 360;
  const radius = Math.round(q * 20);
  const font = q > 0.6 ? "system-ui, sans-serif" : q > 0.35 ? "Georgia, serif" : "'Comic Sans MS', cursive";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${p}</title><style>
body{margin:0;font-family:${font};background:hsl(${hue} 30% ${96 - (1 - q) * 30}%);color:#111}
header{padding:${Math.round(16 + q * 48)}px 6vw;display:flex;justify-content:space-between;align-items:center}
.hero{padding:8vh 6vw}.hero h1{font-size:clamp(32px,${4 + q * 3}vw,96px);letter-spacing:${q > 0.5 ? "-0.03em" : "0.05em"};margin:0 0 16px;max-width:14ch}
.btn{display:inline-block;padding:12px 22px;border-radius:${radius}px;background:hsl(${hue} 70% 40%);color:#fff;text-decoration:none}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:${Math.round(8 + q * 24)}px;padding:0 6vw 10vh}
.card{background:#fff;border-radius:${radius}px;padding:24px;box-shadow:0 ${Math.round(q * 12)}px ${Math.round(q * 30)}px rgba(0,0,0,.08)}
</style></head><body><header><strong>${p.toUpperCase()}</strong><nav>Product · Pricing · About</nav></header>
<section class="hero"><h1>Demo site, quality ${(q * 100).toFixed(0)}</h1><p>Placeholder for ${p}: model #${m + 1}, skill #${s + 1}.</p><a class="btn" href="#">Get started</a></section>
<section class="grid">${[1, 2, 3].map((i) => `<div class="card"><h3>Feature ${i}</h3><p>Generated placeholder content.</p></div>`).join("")}</section>
<script>document.querySelector('.btn').onclick=e=>{e.preventDefault();e.target.textContent='Clicked ✓'}</script></body></html>`;
}

await supabase.from("prompts").upsert(prompts.map((id, i) => ({ id, text: `Demo prompt ${i + 1}: a landing page for a fictional product`, category: "demo" })));

const jobs = prompts.flatMap((p) => models.flatMap((_, m) => skills.map((_, s) => ({ p, m, s }))));
let n = 0;
await mapLimit(jobs, 8, async ({ p, m, s }) => {
  const prefix = `${p}/${models[m]}/${skills[s]}`;
  await uploadFile(`${prefix}/index.html`, demoHtml(p, m, s));
  const { error } = await supabase.from("generations").upsert({
    prompt_id: p, model: models[m], skill: skills[s], path: prefix, status: "ok",
    cost_usd: +((MODEL_COST[m % 3] * (0.85 + Math.random() * 0.3)) * [1, 1.15, 1.1, 1.3][s % 4]).toFixed(3),
    tokens_in: 20000 + Math.round(Math.random() * 5000), tokens_out: 8000 + Math.round(Math.random() * 4000),
    build_seconds: Math.round((MODEL_TIME[m % 3] * (0.8 + Math.random() * 0.4)) * [1, 1.2, 1.15, 1.4][s % 4]),
    receipt: { demo: true },
  }, { onConflict: "prompt_id,model,skill" });
  if (error) throw new Error(error.message);
  process.stdout.write(`\rUploaded ${++n}/${jobs.length} demo sites`);
});
console.log();

const nVotes = Number(flag("--votes") ?? 0);
if (nVotes > 0) {
  const { data: gens } = await supabase.from("generations").select("id,prompt_id,model,skill").like("prompt_id", "demo-%");
  const byPrompt = new Map<string, typeof gens>();
  for (const g of gens!) byPrompt.set(g.prompt_id, [...(byPrompt.get(g.prompt_id) ?? []), g]);
  const lists = [...byPrompt.values()];
  const rows = [];
  const comps: Comparison[] = [];
  for (let i = 0; i < nVotes; i++) {
    const list = lists[i % lists.length]!;
    const [a, b] = [...list].sort(() => Math.random() - 0.5);
    const ta = truth(models.indexOf(a.model), skills.indexOf(a.skill));
    const tb = truth(models.indexOf(b.model), skills.indexOf(b.skill));
    const pA = 1 / (1 + 10 ** ((tb - ta) / 400));
    const winner: Winner = Math.random() < pA ? "a" : "b"; // forced choice
    rows.push({ prompt_id: a.prompt_id, gen_a: a.id, gen_b: b.id, winner, voter: "sim-bot", ms_to_decide: 4000 + Math.round(Math.random() * 20000), viewport: "desktop" });
    comps.push({ a: conditionKey(a.model, a.skill), b: conditionKey(b.model, b.skill), winner });
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("votes").insert(rows.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
  const keys = models.flatMap((m) => skills.map((s) => conditionKey(m, s)));
  const fit = bradleyTerry(keys, comps);
  const meanTruth = keys.reduce((acc, _, i) => acc + truth(Math.floor(i / 4), i % 4), 0) / keys.length;
  console.log(`Inserted ${nVotes} simulated votes. BT recovery check (${fit.iterations} iterations):`);
  // Both columns centered on 0 so they're directly comparable (only rating differences are meaningful).
  const meanFit = fit.items.reduce((acc, it) => acc + (it.rating ?? 0), 0) / fit.items.length;
  console.table(fit.items.map((it, i) => ({
    combo: it.key, true: Math.round(truth(Math.floor(i / 4), i % 4) - meanTruth), fitted: Math.round((it.rating ?? NaN) - meanFit),
  })));
}
console.log("Done. Remove all demo data later with: npm run demo -- --reset");
