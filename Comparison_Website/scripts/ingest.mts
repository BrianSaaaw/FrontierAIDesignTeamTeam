/**
 * Upload generated sites + receipts into the arena.
 *   npm run ingest -- <folder> --check   ← dry run: reports problems, uploads nothing
 *   npm run ingest -- <folder>           ← upload (safe to re-run; rows upsert on prompt+model+skill)
 *
 * Two input formats are detected automatically:
 *
 * 1) Valkyrie benchmark snapshot (has benchmark-results.csv at the top):
 *      benchmark-results.csv   one row per run: source_id, model, skill, status, error, cost_usd, build_seconds, html_path, receipt_path…
 *      sites/…/index.html      single-file sites
 *    - prompt id = "p" + UI-Bench source_id (e.g. 4 → p04), matching prompts/ui-bench-10.csv
 *    - model     = last path segment, slugified ("openai/gpt-6.1-sol" → gpt-6-1-sol)
 *    - skill     = mapped via SKILL_ALIASES ("emil-design-engineering" → emil, "web-design-guidelines" → vercel)
 *    - status ok                              → uploaded, votable
 *    - failed because the MODEL produced no/invalid site → recorded as a failed generation (cost counts, no voting)
 *    - failed for infrastructure reasons (provider/auth errors) or still running → skipped; needs a rerun
 *    - models not in the study (config.ts MODELS) → skipped
 *
 * 2) Simple folder layout:
 *      <folder>/{prompt_id}/{model}/{skill}/index.html + receipt.json
 *    A folder with a receipt but no index.html is recorded as a failed generation.
 */
import fs from "node:fs";
import path from "node:path";
import { supabase, listFiles, uploadFile, slug, mapLimit, readCsvObjects } from "./_shared.mts";
import { EXPECTED_SITES, MODELS, PROMPT_COUNT, SKILLS, normalizeModel, normalizeSkill } from "../src/lib/config";

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--")) ?? "./generated";
const checkOnly = args.includes("--check");
if (!fs.existsSync(root)) { console.error(`No such folder: ${root}`); process.exit(1); }

type Receipt = Record<string, unknown> & { usage?: { input_tokens?: unknown; output_tokens?: unknown } };
const num = (...xs: unknown[]) => { for (const x of xs) if (x !== undefined && x !== null && x !== "" && !isNaN(Number(x))) return Number(x); return null; };
const costOf = (r: Receipt) => num(r.cost_usd, r.cost, r.estimated_cost_usd);
const timeOf = (r: Receipt) => num(r.build_seconds, r.duration_seconds, r.time_seconds,
  r.duration_ms !== undefined ? Number(r.duration_ms) / 1000 : undefined);
const readJson = (p: string): Receipt | null | "invalid" => {
  if (!p || !fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return "invalid"; }
};

/** One site to ingest (or one condition to record as failed). */
interface Entry {
  prompt: string; model: string; skill: string;
  siteDir: string | null;           // folder holding index.html; null = failed generation
  receipt: Receipt | null | "invalid";
  where: string;                    // human-readable source location
}
const entries: Entry[] = [];
const skipped: string[] = [];        // not ingested (infra failure, still running, not in study)
const studyModels = new Set(Object.keys(MODELS));
const studySkills = new Set(Object.keys(SKILLS));

const snapshotCsv = path.join(root, "benchmark-results.csv");
const isSnapshot = fs.existsSync(snapshotCsv);

if (isSnapshot) {
  // Errors where the model itself failed to produce a usable site (counts as a failed generation).
  const MODEL_FAULT = /did not write|nonempty index\.html|nonembedded resource|empty|invalid html|no html/i;
  for (const r of readCsvObjects(fs.readFileSync(snapshotCsv, "utf8"))) {
    const prompt = /^\d+$/.test(r.source_id) ? `p${r.source_id.padStart(2, "0")}` : r.prompt_id;
    const model = normalizeModel(r.model);
    const skill = normalizeSkill(r.skill);
    const where = `${prompt}/${model}/${skill}`;
    if (!studyModels.has(model)) { skipped.push(`${where}: model not in the study`); continue; }
    if (!studySkills.has(skill)) { skipped.push(`${where}: unknown skill "${r.skill}"`); continue; }
    const receipt = readJson(r.receipt_path ? path.join(root, r.receipt_path) : "") ?? (r as unknown as Receipt);
    if (r.status === "ok") {
      const html = r.html_path ? path.join(root, r.html_path) : "";
      if (!html || !fs.existsSync(html)) { skipped.push(`${where}: status ok but ${r.html_path || "html_path"} is missing`); continue; }
      entries.push({ prompt, model, skill, siteDir: path.dirname(html), receipt, where });
    } else if (r.status === "failed" && MODEL_FAULT.test(r.error)) {
      entries.push({ prompt, model, skill, siteDir: null, receipt, where });
    } else {
      skipped.push(`${where}: ${r.status || "unknown status"}${r.error ? ` (${r.error})` : ""}, needs a rerun`);
    }
  }
} else {
  const dirs = (p: string) => fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
  const siteDirOf = (dir: string) =>
    ["", "dist", "out", "build"].map((d) => path.join(dir, d)).find((d) => fs.existsSync(path.join(d, "index.html"))) ?? null;
  for (const prompt of dirs(root))
    for (const modelDir of dirs(path.join(root, prompt)))
      for (const skillDir of dirs(path.join(root, prompt, modelDir))) {
        const dir = path.join(root, prompt, modelDir, skillDir);
        const model = normalizeModel(modelDir), skill = normalizeSkill(skillDir);
        const where = `${prompt}/${model}/${skill}`;
        if (!studyModels.has(model)) { skipped.push(`${where}: model not in the study`); continue; }
        const siteDir = siteDirOf(dir);
        if (!siteDir && fs.existsSync(path.join(dir, "package.json"))) {
          skipped.push(`${where}: unbuilt app (package.json but no index.html). Build it and include dist/`);
          continue;
        }
        entries.push({ prompt, model, skill, siteDir, receipt: readJson(path.join(dir, "receipt.json")), where });
      }
}

/** Files that make up a site: everything next to index.html except logs and receipts. */
const siteFiles = (dir: string) =>
  listFiles(dir).filter((f) => !/(^|\/)(receipt\.json|events\.jsonl|.*\.jsonl|\.DS_Store)$/.test(f));

// ───────────────────────── check mode ─────────────────────────
if (checkOnly) {
  const { data: promptRows } = await supabase.from("prompts").select("id");
  const known = new Set((promptRows ?? []).map((p) => p.id));
  const problems: string[] = [];
  const warnings: string[] = [];
  const ok = entries.filter((e) => e.siteDir);
  const failed = entries.filter((e) => !e.siteDir);

  console.log(`Source: ${isSnapshot ? "Valkyrie benchmark snapshot" : "folder layout"} (${root})`);
  console.log(`  ${ok.length} sites ready to upload, ${failed.length} model failures to record, ${skipped.length} skipped`);
  console.log(`  coverage: ${entries.length} of ${EXPECTED_SITES} study conditions (${PROMPT_COUNT} prompts × ${studyModels.size} models × ${studySkills.size} skills)`);

  const unknown = [...new Set(entries.map((e) => e.prompt))].filter((p) => !known.has(p));
  if (unknown.length) problems.push(`Prompt ids not in the database (run ingest:prompts first): ${unknown.join(", ")}`);

  // Per-model progress, so the team sees what still needs to be generated.
  for (const m of studyModels) {
    const n = ok.filter((e) => e.model === m).length;
    console.log(`  ${MODELS[m].padEnd(18)} ${String(n).padStart(3)} / ${PROMPT_COUNT * studySkills.size} sites`);
  }

  const LEAK = /\b(claude|anthropic|openai|chatgpt|gpt[- ]?\d|inkling|thinking machines|deepseek|llama|gemini|generated (by|with) ai|built with ai)\b/i;
  let missingCost = 0, missingTime = 0;
  for (const e of entries) {
    if (e.receipt === null) problems.push(`${e.where}: missing receipt`);
    else if (e.receipt === "invalid") problems.push(`${e.where}: receipt is not valid JSON`);
    else {
      if (costOf(e.receipt) === null) missingCost++;
      if (timeOf(e.receipt) === null) missingTime++;
    }
    if (!e.siteDir) continue;
    for (const f of siteFiles(e.siteDir).filter((f) => /\.(html?|js|css)$/i.test(f))) {
      const text = fs.readFileSync(f, "utf8");
      const visible = /\.html?$/i.test(f) ? text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ") : "";
      const m = visible.match(LEAK) ?? /<meta[^>]+generator[^>]*>/i.exec(text);
      if (m) { warnings.push(`${e.where}: may reveal the model ("${m[0].trim().slice(0, 60)}")`); break; }
    }
    const size = fs.statSync(path.join(e.siteDir, "index.html")).size;
    if (size < 300) warnings.push(`${e.where}: index.html is only ${size} bytes, possibly empty or broken`);
  }
  if (missingCost) warnings.push(`${missingCost} receipts have no cost (cost analysis will skip them).`);
  if (missingTime) warnings.push(`${missingTime} receipts have no build time (speed analysis will skip them).`);

  const show = (label: string, xs: string[]) => xs.length &&
    console.log(`\n${label} (${xs.length}):\n  ` + xs.slice(0, 30).join("\n  ") + (xs.length > 30 ? `\n  …and ${xs.length - 30} more` : ""));
  show("ℹ Skipped, not uploaded", skipped);
  show("✖ Model failures, recorded as failed generations", failed.map((e) => e.where));
  show("⚠ Warnings", warnings);
  if (problems.length) { show("✖ Problems to fix before uploading", problems); process.exit(1); }
  console.log("\n✔ Ready to upload. Run the same command without --check.");
  process.exit(0);
}

// ───────────────────────── upload ─────────────────────────
const { data: promptRows } = await supabase.from("prompts").select("id");
const known = new Set((promptRows ?? []).map((p) => p.id));
const missing = [...new Set(entries.map((e) => e.prompt))].filter((p) => !known.has(p));
if (missing.length) { console.error(`Unknown prompt ids (run ingest:prompts first): ${missing.join(", ")}`); process.exit(1); }

let ok = 0, failed = 0;
await mapLimit(entries, 4, async (e) => {
  const receipt: Receipt = e.receipt && e.receipt !== "invalid" ? e.receipt : {};
  const storagePrefix = `${slug(e.prompt)}/${slug(e.model)}/${slug(e.skill)}`;
  if (e.siteDir) {
    for (const f of siteFiles(e.siteDir))
      await uploadFile(`${storagePrefix}/${path.relative(e.siteDir, f).split(path.sep).join("/")}`, fs.readFileSync(f));
  }
  const { error } = await supabase.from("generations").upsert({
    prompt_id: e.prompt,
    model: e.model,
    skill: e.skill,
    path: storagePrefix,
    status: e.siteDir ? "ok" : "failed",
    cost_usd: costOf(receipt),
    tokens_in: num(receipt.tokens_in, receipt.input_tokens, receipt.usage?.input_tokens),
    tokens_out: num(receipt.tokens_out, receipt.output_tokens, receipt.usage?.output_tokens),
    build_seconds: timeOf(receipt),
    receipt,
  }, { onConflict: "prompt_id,model,skill" });
  if (error) throw new Error(`${storagePrefix}: ${error.message}`);
  if (e.siteDir) ok++; else failed++;
  process.stdout.write(`\r${ok + failed}/${entries.length}  ${storagePrefix}${" ".repeat(20)}`);
});
console.log(`\nDone: ${ok} sites uploaded, ${failed} recorded as failed generations, ${skipped.length} skipped (see --check for details).`);
