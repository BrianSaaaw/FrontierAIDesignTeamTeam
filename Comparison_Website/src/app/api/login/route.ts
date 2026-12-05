import { NextResponse } from "next/server";
import { checkPasscode, makeSessionToken, SESSION_COOKIE } from "@/lib/auth";

/** True when the browser reached us over https (directly, or via Vercel's proxy). */
function isHttps(req: Request) {
  const forwarded = req.headers.get("x-forwarded-proto");
  return (forwarded ? forwarded.split(",")[0].trim() : new URL(req.url).protocol.replace(":", "")) === "https";
}

export async function POST(req: Request) {
  // Misconfigured server (e.g. env vars not added in Vercel): say so instead of "Wrong passcode".
  if (!process.env.ARENA_PASSCODE || !process.env.ARENA_SECRET)
    return NextResponse.json(
      { error: "The server is missing ARENA_PASSCODE or ARENA_SECRET. Add them to .env.local (or Vercel → Settings → Environment Variables) and restart." },
      { status: 500 },
    );

  const { name, passcode } = (await req.json().catch(() => ({}))) as { name?: string; passcode?: string };
  const clean = (name ?? "").trim().slice(0, 40);
  if (!clean) return NextResponse.json({ error: "Enter your name" }, { status: 400 });
  // Trim so a stray space from copy-paste or autofill doesn't fail the check.
  if (!checkPasscode((passcode ?? "").trim())) return NextResponse.json({ error: "Wrong passcode" }, { status: 401 });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, makeSessionToken(clean), {
    httpOnly: true,
    sameSite: "lax",
    // Secure cookies are dropped by browsers on plain http (e.g. `npm start` on localhost),
    // so only mark it secure when the request actually came over https.
    secure: isHttps(req),
    path: "/",
    maxAge: 60 * 60 * 24 * 60,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
