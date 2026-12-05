"use client";
import { useState } from "react";

export default function Login() {
  const [name, setName] = useState("");
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, passcode }),
    });
    if (res.ok) location.reload();
    else {
      setError((await res.json().catch(() => ({}))).error ?? "Sign-in failed");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh grid place-items-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl border border-line bg-surface p-6 space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Design Arena</h1>
          <p className="text-sm text-ink-2 mt-1">
            You&apos;ll see two websites built from the same prompt. Pick the one you would be more likely to
            deliver to a client. You won&apos;t see
            which model or skill made each site until after you vote.
          </p>
        </div>
        <label className="block text-sm">
          <span className="text-ink-2">Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name"
            className="mt-1 w-full rounded-md border border-line bg-page px-3 py-2 outline-none focus:border-accent" />
        </label>
        <label className="block text-sm">
          <span className="text-ink-2">Team passcode</span>
          <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)}
            className="mt-1 w-full rounded-md border border-line bg-page px-3 py-2 outline-none focus:border-accent" />
        </label>
        {error && <p className="text-sm" role="alert">⚠ {error}</p>}
        <button disabled={busy} className="w-full rounded-md bg-accent text-white py-2 font-medium disabled:opacity-60">
          {busy ? "Signing in…" : "Start voting"}
        </button>
      </form>
    </main>
  );
}
