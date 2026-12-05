/**
 * Load the 10 prompts into the arena.
 *   npm run ingest:prompts -- prompts/ui-bench-10.csv
 *
 * Accepts either:
 *  - the UI-Bench export (columns ID,Category,Title,Type,Sector,Goal,Scenario,Vibe,Constraints).
 *    Each row is combined into one full prompt. IDs become p04, p05, ... (the original UI-Bench ID,
 *    zero-padded) and are the folder names Valkyrie must use: generated/p04/<model>/<skill>/.
 *    Also writes prompts/generation-prompts.json with the exact text to send to every model.
 *  - a simple CSV with columns id,text[,category]
 *  - a .txt file with one prompt per line (ids become p01, p02, ...).
 */
import fs from "node:fs";
import path from "node:path";
import { supabase, parseCsv } from "./_shared.mts";

const pid = (raw: string, n: number) => {
  const v = raw.trim();
  if (!v) return `p${String(n + 1).padStart(2, "0")}`;
  return /^\d+$/.test(v) ? `p${v.padStart(2, "0")}` : v;
};

const file = process.argv[2];
if (!file) { console.error("Usage: npm run ingest:prompts -- prompts/ui-bench-10.csv"); process.exit(1); }
const src = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
let prompts: { id: string; text: string; category: string | null }[];
let generation: { prompt_id: string; title: string; prompt: string }[] | null = null;

if (file.endsWith(".csv")) {
  const [header, ...rows] = parseCsv(src);
  const h = header.map((x) => x.trim().toLowerCase());
  const col = (name: string) => h.indexOf(name);
  const get = (r: string[], name: string) => (col(name) >= 0 ? (r[col(name)] ?? "").trim() : "");

  if (col("scenario") >= 0 && col("title") >= 0) {
    // UI-Bench format → one complete prompt per row, title first so the voting header reads well.
    generation = rows.map((r, n) => {
      const title = get(r, "title");
      const type = get(r, "type");
      const meta = [get(r, "sector") && `Sector: ${get(r, "sector")}.`, get(r, "goal") && `Primary goal: ${get(r, "goal")}.`]
        .filter(Boolean).join(" ");
      const prompt = [
        `${title}${type ? ` (${type})` : ""}`,
        meta,
        get(r, "scenario"),
        get(r, "vibe") && `Vibe: ${get(r, "vibe")}`,
        get(r, "constraints") && `Constraints: ${get(r, "constraints")}`,
      ].filter(Boolean).join("\n\n");
      return { prompt_id: pid(get(r, "id"), n), title, prompt };
    });
    prompts = generation.map((g, n) => ({ id: g.prompt_id, text: g.prompt, category: get(rows[n], "category") || null }));
  } else {
    const iText = h.findIndex((x) => x === "text" || x === "prompt");
    if (iText < 0) { console.error(`CSV needs a "text"/"prompt" column, or UI-Bench columns. Found: ${header.join(", ")}`); process.exit(1); }
    prompts = rows.map((r, n) => ({
      id: pid(get(r, "id"), n),
      text: r[iText].trim(),
      category: get(r, "category") || null,
    }));
  }
} else {
  prompts = src.split("\n").map((l) => l.trim()).filter(Boolean)
    .map((text, n) => ({ id: pid("", n), text, category: null }));
}

const dupes = prompts.map((p) => p.id).filter((id, i, a) => a.indexOf(id) !== i);
if (dupes.length) { console.error(`Duplicate prompt ids: ${[...new Set(dupes)].join(", ")}`); process.exit(1); }

const { error } = await supabase.from("prompts").upsert(prompts);
if (error) { console.error(error.message); process.exit(1); }
console.log(`Upserted ${prompts.length} prompts: ${prompts.map((p) => p.id).join(", ")}`);

if (generation) {
  const out = path.join(path.dirname(file), "generation-prompts.json");
  fs.writeFileSync(out, JSON.stringify(generation, null, 2) + "\n");
  console.log(`Wrote ${out}: give this to whoever runs Valkyrie (exact prompt text + folder id per prompt).`);
}
