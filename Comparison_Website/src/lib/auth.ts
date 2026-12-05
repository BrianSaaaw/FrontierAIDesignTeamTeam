import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "arena_session";

function sign(name: string) {
  const secret = process.env.ARENA_SECRET;
  if (!secret) throw new Error("Missing ARENA_SECRET");
  return crypto.createHmac("sha256", secret).update(name).digest("base64url");
}

export function makeSessionToken(name: string) {
  return `${Buffer.from(name).toString("base64url")}.${sign(name)}`;
}

export function checkPasscode(passcode: string) {
  // Tolerate how the value was pasted into Vercel/.env: surrounding whitespace or quotes.
  const expected = (process.env.ARENA_PASSCODE ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
  const a = Buffer.from(passcode);
  const b = Buffer.from(expected);
  return expected.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Returns the signed-in voter's name, or null. */
export async function getVoter(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const name = Buffer.from(encoded, "base64url").toString();
  const expected = Buffer.from(sign(name));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? name : null;
}
