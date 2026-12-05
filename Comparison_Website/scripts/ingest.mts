/**
 * Upload generated sites + receipts into the arena.
 *   npm run ingest -- ./generated
 *
 * Expected layout (agree on this with whoever runs Valkyrie):
 *   generated/{prompt_id}/{model}/{skill}/index.html      ← static site (or a dist/ folder with index.html)
 *   generated/{prompt_id}/{model}/{skill}/receipt.json    ← {cost_usd, tokens_in, tokens_out, build_seconds, ...}
 *
 * A folder with a receipt but no index.html is recorded as status='failed' (kept out of voting,
 * but counted on the leaderboard). Safe to re-run: rows upsert on (prompt_id, model, skill).
 */
import fs from "node:fs";
import path from "node:path";
import { supabase, listFiles, uploadFile, slug, mapLimit } from "./_shared.mts";

const root = process.argv[2] ?? "./generated";
if (!fs.existsSync(root)) { console.error(`No such folder: ${root}`); process.exit(1); }

const dirs = (p: string) => fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
const num = (...xs: unknown[]) => { for (const x of xs) if (x !== undefined && x !== null && x !== "" && !isNaN(Number(x))) return Number(x); return null; };

const { data: promptRows } = await supabase.from("prompts").select("id");
const known = new Set((promptRows ?? []).map((p) => p.id));

const jobs: { prompt: string; model: string; skill: string; dir: string }[] = [];
for (const prompt of dirs(root))
  for (const model of dirs(path.join(root, prompt)))
    for (const skill of dirs(path.join(root, prompt, model)))
      jobs.push({ prompt, model, skill, dir: path.join(root, prompt, model, skill) });

const missing = [...new Set(jobs.map((j) => j.prompt))].filter((p) => !known.has(p));
if (missing.length) { console.error(`Unknown prompt ids (run ingest:prompts first): ${missing.join(", ")}`); process.exit(1); }

let ok = 0, failed = 0;
await mapLimit(jobs, 4, async (j) => {
  const receiptPath = path.join(j.dir, "receipt.json");
  const receipt = fs.existsSync(receiptPath) ? JSON.parse(fs.readFileSync(receiptPath, "utf8")) : {};
  const siteDir = fs.existsSync(path.join(j.dir, "index.html")) ? j.dir
    : fs.existsSync(path.join(j.dir, "dist", "index.html")) ? path.join(j.dir, "dist")
    : fs.existsSync(path.join(j.dir, "out", "index.html")) ? path.join(j.dir, "out") : null;
  const storagePrefix = `${slug(j.prompt)}/${slug(j.model)}/${slug(j.skill)}`;

  if (siteDir) {
    const files = listFiles(siteDir).filter((f) => path.basename(f) !== "receipt.json");
    for (const f of files) await uploadFile(`${storagePrefix}/${path.relative(siteDir, f).split(path.sep).join("/")}`, fs.readFileSync(f));
  }
  const { error } = await supabase.from("generations").upsert({
    prompt_id: j.prompt,
    model: j.model,
    skill: j.skill,
    path: storagePrefix,
    status: siteDir ? "ok" : "failed",
    cost_usd: num(receipt.cost_usd, receipt.cost),
    tokens_in: num(receipt.tokens_in, receipt.input_tokens, receipt.usage?.input_tokens),
    tokens_out: num(receipt.tokens_out, receipt.output_tokens, receipt.usage?.output_tokens),
    build_seconds: num(receipt.build_seconds, receipt.duration_seconds, receipt.time_seconds,
      receipt.duration_ms !== undefined ? Number(receipt.duration_ms) / 1000 : undefined),
    receipt,
  }, { onConflict: "prompt_id,model,skill" });
  if (error) throw new Error(`${storagePrefix}: ${error.message}`);
  if (siteDir) ok++; else failed++;
  process.stdout.write(`\r${ok + failed}/${jobs.length}  ${storagePrefix}${" ".repeat(20)}`);
});
console.log(`\nDone: ${ok} sites uploaded, ${failed} marked failed (no index.html).`);
