"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ScaledFrame from "./ScaledFrame";

interface Pair {
  key: string;
  prompt: { id: string; text: string };
  a: { id: string; url: string };
  b: { id: string; url: string };
}
type Winner = "a" | "b"; // forced choice

/** Every site is judged at a standard desktop width (1440px), scaled to fit its pane. */
const DESKTOP_WIDTH = 1440;

async function fetchPair(exclude: string[]): Promise<Pair | null> {
  const res = await fetch(`/api/pair?exclude=${encodeURIComponent(exclude.join(","))}`, { cache: "no-store" });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not load a matchup");
  const data = await res.json();
  if (data.busy) throw new Error("Your teammates are judging the last remaining pairs right now. Try again in a few minutes.");
  return data.done ? null : data;
}

export default function Arena({ voter }: { voter: string }) {
  const [current, setCurrent] = useState<Pair | null>(null);
  const [next, setNext] = useState<Pair | null>(null);
  const [done, setDone] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, true>>({});
  const [expanded, setExpanded] = useState<"a" | "b" | null>(null);
  const [showBrief, setShowBrief] = useState(false); // stays open across matchups once a voter opens it
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const shownAt = useRef<number | null>(null);
  const recent = useRef<string[]>([]);

  const ready = !!current && loaded[`${current.key}:a`] && loaded[`${current.key}:b`];

  // Start the decision timer only once both sites have actually loaded.
  useEffect(() => {
    if (ready && shownAt.current === null) shownAt.current = performance.now();
  }, [ready]);

  const prefetchNext = useCallback(async (exclude: string[]) => {
    try {
      setNext(await fetchPair(exclude));
    } catch {
      setNext(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const first = await fetchPair([]);
        if (!first) return setDone(true);
        setCurrent(first);
        prefetchNext([first.key]);
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [prefetchNext]);

  const advance = useCallback(async () => {
    setExpanded(null);
    shownAt.current = null;
    const exclude = recent.current.slice(-20);
    let upcoming = next;
    if (!upcoming || exclude.includes(upcoming.key)) {
      try {
        upcoming = await fetchPair(exclude);
      } catch (e) {
        setCurrent(null);
        setError((e as Error).message);
        return;
      }
    }
    if (!upcoming) {
      setCurrent(null);
      setDone(true);
      return;
    }
    setCurrent(upcoming);
    setNext(null);
    prefetchNext([...exclude, upcoming.key]);
  }, [next, prefetchNext]);

  const vote = useCallback(
    async (winner: Winner) => {
      if (!current || !ready || submitting) return;
      setSubmitting(true);
      setError("");
      try {
        const res = await fetch("/api/vote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            a: current.a.id,
            b: current.b.id,
            winner,
            msToDecide: shownAt.current === null ? null : performance.now() - shownAt.current,
            viewport: "desktop",
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Vote failed");
        recent.current.push(current.key);
        setCount((c) => c + 1);
        // Fully blind: no reveal of model/skill, go straight to the next matchup.
        await advance();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setSubmitting(false);
      }
    },
    [current, ready, submitting, advance],
  );

  // Keyboard: A / ← left, B / → right, Esc close. Forced choice, fully blind.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return; // held keys never cast extra votes
      const k = e.key.toLowerCase();
      if (expanded && k === "escape") return setExpanded(null);
      if (k === "a" || k === "arrowleft") vote("a");
      else if (k === "b" || k === "arrowright") vote("b");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [vote, expanded]);

  const markLoaded = (key: string) => setLoaded((l) => (l[key] ? l : { ...l, [key]: true }));
  // Mount the current pair and the prefetched next pair; the next one stays hidden
  // but loads in the background, so it appears instantly. Keys keep iframes alive across swaps.
  const mounted = [current, next].filter((p): p is Pair => !!p && (p === current || p.key !== current?.key));

  const signOut = async () => {
    await fetch("/api/login", { method: "DELETE" });
    location.reload();
  };

  return (
    <main className="h-dvh flex flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 border-b border-line bg-surface">
        <span className="font-semibold">Design Battle</span>
        <p className="flex-1 min-w-0 text-sm text-ink-2 truncate">
          {current ? <>Prompt: <span className="text-ink">{current.prompt.text.split("\n")[0] || current.prompt.id}</span></> : " "}
        </p>
        {current && (
          <button onClick={() => setShowBrief((v) => !v)} aria-expanded={showBrief}
            className="text-sm rounded-md border border-line px-2 py-0.5 text-ink-2 hover:bg-page">
            {showBrief ? "Hide brief" : "Brief"}
          </button>
        )}
        <span className="text-sm text-ink-2 tnum">{count} votes this session</span>
        <Link href="/leaderboard" className="text-sm text-accent hover:underline">Leaderboard</Link>
        <button onClick={signOut} className="text-sm text-muted hover:text-ink" title={`Signed in as ${voter}`}>
          Sign out
        </button>
      </header>
      {showBrief && current && (
        <div className="border-b border-line bg-surface px-4 py-3 max-h-[40vh] overflow-y-auto">
          <p className="text-sm text-ink whitespace-pre-line max-w-4xl leading-relaxed">{current.prompt.text}</p>
        </div>
      )}

      <section className="relative flex-1 min-h-0">
        {done && (
          <div className="absolute inset-0 grid place-items-center text-center px-4">
            <div>
              <p className="text-lg font-medium">You&apos;ve judged every available matchup. Thank you!</p>
              <Link href="/leaderboard" className="text-accent hover:underline">See the leaderboard →</Link>
            </div>
          </div>
        )}
        {!done && !current && !error && <div className="absolute inset-0 grid place-items-center text-muted">Loading matchup…</div>}

        {mounted.map((p) => {
          const hidden = p !== current;
          return (
            <div key={p.key} className={`absolute inset-0 grid grid-cols-1 md:grid-cols-2 gap-3 p-3 ${hidden ? "invisible" : ""}`} aria-hidden={hidden}>
              {(["a", "b"] as const).map((side) => {
                return (
                  <div key={side}
                    className={`relative rounded-lg border bg-surface overflow-hidden min-h-[40vh] border-line`}>
                    <ScaledFrame src={p[side].url} deviceWidth={DESKTOP_WIDTH} title={`Site ${side.toUpperCase()}`}
                      onLoad={() => markLoaded(`${p.key}:${side}`)} />
                    {!loaded[`${p.key}:${side}`] && (
                      <div className="absolute inset-0 grid place-items-center text-muted text-sm bg-surface">Loading…</div>
                    )}
                    <div className="absolute top-2 left-2 flex gap-2">
                      <span className="rounded bg-ink text-page text-xs font-semibold px-2 py-1">{side.toUpperCase()}</span>
                    </div>
                    {!hidden && (
                      <button onClick={() => setExpanded(side)}
                        className="absolute top-2 right-2 rounded bg-ink/80 text-page text-xs px-2 py-1 hover:bg-ink">
                        Expand
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        {expanded && current && (
          <div className="fixed inset-0 z-30 bg-page flex flex-col">
            <div className="flex items-center justify-between px-4 py-2 border-b border-line bg-surface">
              <span className="font-medium">Site {expanded.toUpperCase()}</span>
              <div className="flex gap-3 text-sm">
                <button onClick={() => setExpanded(expanded === "a" ? "b" : "a")} className="text-accent">
                  Switch to {expanded === "a" ? "B" : "A"}
                </button>
                <button onClick={() => setExpanded(null)} className="text-ink-2">Close (Esc)</button>
              </div>
            </div>
            <div className="relative flex-1">
              <ScaledFrame key={expanded} src={current[expanded].url} deviceWidth={DESKTOP_WIDTH} title={`Site ${expanded}`} />
            </div>
          </div>
        )}
      </section>

      <footer className="border-t border-line bg-surface px-4 py-3">
        {error && <p className="text-sm text-center mb-2" role="alert">⚠ {error}</p>}
        {(
          <>
          <p className="text-center font-medium mb-2">Which project would you be more likely to deliver to a client?</p>
          <div className="grid grid-cols-2 gap-3 max-w-xl mx-auto">
            {([
              ["a", "A", "A / ←"],
              ["b", "B", "B / →"],
            ] as const).map(([w, label, key]) => (
              <button key={w} onClick={() => vote(w)} disabled={!ready || submitting}
                className="rounded-md border border-accent text-accent hover:bg-accent hover:text-white px-3 py-2 font-medium disabled:opacity-40">
                {label} <span className="text-xs opacity-60">({key})</span>
              </button>
            ))}
          </div>
          </>
        )}
      </footer>
    </main>
  );
}
