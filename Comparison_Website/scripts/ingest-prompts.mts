/**
 * Load the 20 prompts.
 *   npm run ingest:prompts -- prompts.csv
 * CSV columns: id,text[,category]   (export the .numbers file as CSV)
 * Or a .txt file with one prompt per line (ids become p01, p02, ...).
 */
import fs from "node:fs";
import { supabase } from "./_shared.mts";

function parseCsv(src: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const file = process.argv[2];
if (!file) { console.error("Usage: npm run ingest:prompts -- prompts.csv"); process.exit(1); }
const src = fs.readFileSync(file, "utf8");
let prompts: { id: string; text: string; category: string | null }[];
if (file.endsWith(".csv")) {
  const [header, ...rows] = parseCsv(src);
  const h = header.map((x) => x.trim().toLowerCase());
  const iId = h.indexOf("id"), iText = h.findIndex((x) => x === "text" || x === "prompt"), iCat = h.indexOf("category");
  if (iText < 0) { console.error(`CSV needs a "text" (or "prompt") column. Found: ${header.join(", ")}`); process.exit(1); }
  prompts = rows.map((r, n) => ({
    id: (iId >= 0 && r[iId]?.trim()) || `p${String(n + 1).padStart(2, "0")}`,
    text: r[iText].trim(),
    category: iCat >= 0 ? r[iCat]?.trim() || null : null,
  }));
} else {
  prompts = src.split("\n").map((l) => l.trim()).filter(Boolean)
    .map((text, n) => ({ id: `p${String(n + 1).padStart(2, "0")}`, text, category: null }));
}
const { error } = await supabase.from("prompts").upsert(prompts);
if (error) { console.error(error.message); process.exit(1); }
console.log(`Upserted ${prompts.length} prompts: ${prompts.map((p) => p.id).join(", ")}`);
