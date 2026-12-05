import { db, SITES_BUCKET } from "@/lib/supabase";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
  mp4: "video/mp4", webm: "video/webm", txt: "text/plain; charset=utf-8",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// generation id → storage folder. Cached per server instance; folders never change.
const folderCache = new Map<string, string>();
async function folderFor(id: string): Promise<string | null> {
  if (folderCache.has(id)) return folderCache.get(id)!;
  const { data } = await db().from("generations").select("path").eq("id", id).maybeSingle();
  if (!data) return null;
  folderCache.set(id, data.path);
  return data.path;
}

/**
 * Serves a generated site's files from the private Supabase bucket.
 * URLs are /s/<generation id>/<file>: the id is random, so the address
 * never reveals which model or skill made the site (voting stays blind).
 * Supabase serves .html as text/plain, so we proxy it with the right type.
 * Every HTML response carries a CSP sandbox (scripts allowed, no same-origin),
 * so AI-written JS can't read arena cookies or call /api/vote, even when opened directly.
 * Responses are cached on Vercel's CDN, so repeat loads are instant.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (!path?.length || path.some((seg) => seg === ".." || seg === "." || seg.includes("\\")))
    return new Response("Bad path", { status: 400 });

  const [id, ...rest] = path.map(decodeURIComponent);
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const folder = await folderFor(id);
  if (!folder) return new Response("Not found", { status: 404 });

  let file = [folder, ...rest].join("/");
  if (!/\.[a-z0-9]+$/i.test(file)) file = `${file.replace(/\/$/, "")}/index.html`;

  const { data, error } = await db().storage.from(SITES_BUCKET).download(file);
  if (error || !data) return new Response("Not found", { status: 404 });

  const ext = file.split(".").pop()!.toLowerCase();
  const type = TYPES[ext] ?? "application/octet-stream";
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Cache-Control": "public, max-age=3600, s-maxage=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  if (type.startsWith("text/html") || ext === "svg")
    headers["Content-Security-Policy"] = "sandbox allow-scripts allow-forms allow-popups";
  return new Response(data, { headers });
}
