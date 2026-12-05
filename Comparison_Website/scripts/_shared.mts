import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

config({ path: ".env.local" });
config();

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local first.");
  process.exit(1);
}
export const supabase = createClient(url, key, { auth: { persistSession: false } });
export const BUCKET = "sites";

const TYPES: Record<string, string> = {
  html: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", avif: "image/avif", ico: "image/x-icon", woff: "font/woff", woff2: "font/woff2",
  ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", txt: "text/plain",
};
export const contentType = (f: string) => TYPES[f.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";

export function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".") || e.name === "node_modules") return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(p) : [p];
  });
}

export async function uploadFile(storagePath: string, body: Buffer | string, type = contentType(storagePath)) {
  const { error } = await supabase.storage.from(BUCKET).upload(storagePath, body, { contentType: type, upsert: true });
  if (error) throw new Error(`upload ${storagePath}: ${error.message}`);
}

/** Storage-safe slug for path segments (model/skill ids). */
export const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-");

export async function mapLimit<T>(items: T[], limit: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}
