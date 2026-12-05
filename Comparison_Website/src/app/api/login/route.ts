import { NextResponse } from "next/server";
import { checkPasscode, makeSessionToken, SESSION_COOKIE } from "@/lib/auth";

export async function POST(req: Request) {
  const { name, passcode } = (await req.json().catch(() => ({}))) as { name?: string; passcode?: string };
  const clean = (name ?? "").trim().slice(0, 40);
  if (!clean) return NextResponse.json({ error: "Enter your name" }, { status: 400 });
  if (!checkPasscode(passcode ?? "")) return NextResponse.json({ error: "Wrong passcode" }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, makeSessionToken(clean), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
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
