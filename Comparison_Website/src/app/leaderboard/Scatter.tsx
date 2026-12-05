"use client";
import { useState } from "react";
import { fmtTime, fmtUsd } from "@/lib/format";
import { ModelLogo } from "./ModelLogo";
import { MODEL_LOGOS } from "@/lib/config";

export interface ScatterPoint {
  key: string;
  model: string;
  skill: string;
  modelLabel: string;
  skillLabel: string;
  x: number;          // cost (USD) or build time (seconds) per site
  y: number;          // Bradley-Terry rating
  ciLo?: number;
  ciHi?: number;
  comparisons: number;
}

const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const W = 760, H = 440, M = { l: 56, r: 28, t: 20, b: 52 };

const signed = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`;

/** One marker shape per skill: a second channel besides model color (never color alone). */
function Marker({ shape, x, y, fill, size = 7 }: { shape: number; x: number; y: number; fill: string; size?: number }) {
  const common = { fill, stroke: "var(--surface)", strokeWidth: 2 };
  switch (shape % 4) {
    case 0: return <circle cx={x} cy={y} r={size} {...common} />;
    case 1: return <rect x={x - size} y={y - size} width={size * 2} height={size * 2} rx={2} {...common} />;
    case 2: return <path d={`M${x},${y - size * 1.2} L${x + size * 1.1},${y + size * 0.8} L${x - size * 1.1},${y + size * 0.8}Z`} {...common} />;
    default: return <path d={`M${x},${y - size * 1.2} L${x + size * 1.2},${y} L${x},${y + size * 1.2} L${x - size * 1.2},${y}Z`} {...common} />;
  }
}

function logTicks(lo: number, hi: number, kind: "cost" | "time") {
  if (kind === "time") {
    // Round human durations: 10s, 30s, 1m, 2m, 5m, 10m, 20m, 30m, 1h, 2h...
    const nice = [5, 10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 14400];
    const inRange = nice.filter((v) => v >= lo && v <= hi);
    return inRange.length >= 3 ? inRange : nice.filter((v) => v >= lo / 2 && v <= hi * 2);
  }
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)) - 1; e <= Math.ceil(Math.log10(hi)) + 1; e++)
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** e;
      if (v >= lo && v <= hi) out.push(v);
    }
  return out;
}

/** Points no other combo beats on BOTH axes (cheaper/faster AND at least as good). */
function pareto(points: ScatterPoint[]) {
  const sorted = [...points].sort((a, b) => a.x - b.x || b.y - a.y);
  const front: ScatterPoint[] = [];
  let best = -Infinity;
  for (const p of sorted) if (p.y > best) { front.push(p); best = p.y; }
  return front;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export default function Scatter({
  points, models, skills, kind,
}: { points: ScatterPoint[]; models: string[]; skills: string[]; kind: "cost" | "time" }) {
  const [hover, setHover] = useState<string | null>(null);
  const fmtX = kind === "cost" ? fmtUsd : fmtTime;
  const xName = kind === "cost" ? "Average cost per site (log scale)" : "Average generation time per site (log scale)";
  const zone = kind === "cost" ? "Low cost, high rating" : "Fast generation, high rating";

  if (points.length < 2)
    return <p className="text-sm text-muted">Needs receipts with {kind === "cost" ? "cost_usd" : "build_seconds"} and ratings for at least two combos.</p>;

  const xs = points.map((p) => p.x);
  const ys = points.flatMap((p) => [p.y, p.ciLo ?? p.y, p.ciHi ?? p.y]);
  let x0 = Math.min(...xs) / 1.4, x1 = Math.max(...xs) * 1.4;
  if (x1 / x0 < 4) { const c = Math.sqrt(x0 * x1); x0 = c / 2; x1 = c * 2; }
  const yPad = Math.max(20, (Math.max(...ys) - Math.min(...ys)) * 0.08);
  const y0 = Math.min(...ys) - yPad, y1 = Math.max(...ys) + yPad;
  const sx = (v: number) => M.l + ((Math.log(v) - Math.log(x0)) / (Math.log(x1) - Math.log(x0))) * (W - M.l - M.r);
  const sy = (v: number) => H - M.b - ((v - y0) / (y1 - y0)) * (H - M.t - M.b);
  const yStep = [10, 20, 25, 50, 100, 200].find((s) => (y1 - y0) / s <= 7) ?? 500;
  const yTicks: number[] = [];
  for (let t = Math.ceil(y0 / yStep) * yStep; t <= y1; t += yStep) yTicks.push(t);

  const front = pareto(points);
  const onFront = new Set(front.map((p) => p.key));
  const mx = median(xs), my = median(points.map((p) => p.y));
  const color = (m: string) => SERIES[Math.max(0, models.indexOf(m)) % SERIES.length];
  const shape = (s: string) => Math.max(0, skills.indexOf(s));
  const hovered = points.find((p) => p.key === hover);

  // Best-value combos are drawn as logo badges (radius R); the rest as small skill-shaped dots.
  const R = 15;
  const radiusOf = (p: ScatterPoint) => (onFront.has(p.key) ? R + 2 : 9);

  // Place a label pill for each badge without overlapping other labels or markers:
  // try above, right, left, below (with small nudges); skip it if nothing fits (hover still shows it).
  type Box = { x0: number; x1: number; y0: number; y1: number };
  const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const markerBoxes: Box[] = points.map((p) => {
    const r = radiusOf(p);
    return { x0: sx(p.x) - r, x1: sx(p.x) + r, y0: sy(p.y) - r, y1: sy(p.y) + r };
  });
  const PILL_H = 20;
  // Reserve the quadrant heading so labels never cover it.
  const placed: Box[] = [{ x0: M.l, x1: M.l + 16 + zone.length * 7.6, y0: M.t, y1: M.t + 26 }];
  const labelBox = new Map<string, Box>();
  for (const p of [...front].sort((a, b) => b.y - a.y)) {
    const w = `${p.modelLabel} · ${p.skillLabel}`.length * 6.4 + 14;
    const cx = sx(p.x), cy = sy(p.y), gap = R + 6;
    const candidates: Box[] = [];
    for (const n of [0, 12, -12, 24, -24]) {
      candidates.push(
        { x0: cx - w / 2 + n, x1: cx + w / 2 + n, y0: cy - gap - PILL_H, y1: cy - gap },          // above
        { x0: cx + gap, x1: cx + gap + w, y0: cy - PILL_H / 2 + n, y1: cy + PILL_H / 2 + n },    // right
        { x0: cx - gap - w, x1: cx - gap, y0: cy - PILL_H / 2 + n, y1: cy + PILL_H / 2 + n },    // left
        { x0: cx - w / 2 + n, x1: cx + w / 2 + n, y0: cy + gap, y1: cy + gap + PILL_H },          // below
      );
    }
    const fit = candidates.find((box) =>
      box.x0 >= M.l + 2 && box.x1 <= W - 4 && box.y0 >= M.t && box.y1 <= H - M.b &&
      !placed.some((b) => hit(b, box)) && !markerBoxes.some((b, i) => points[i].key !== p.key && hit(b, box)));
    if (fit) { placed.push(fit); labelBox.set(p.key, fit); }
  }
  // Draw order: plain dots, then logo badges on top, then the hovered point last.
  const layer = (p: ScatterPoint) => (p.key === hover ? 2 : onFront.has(p.key) ? 1 : 0);
  const ordered = [...points].sort((a, b) => layer(a) - layer(b));

  return (
    <div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2 mb-3">
        {models.map((m) => {
          const p = points.find((q) => q.model === m);
          return (
            <span key={m} className="flex items-center gap-2">
              <span className="inline-block w-3 h-3 rounded-full" style={{ background: color(m) }} />
              <ModelLogo model={m} size={16} />{p?.modelLabel ?? m}
            </span>
          );
        })}
        <span className="text-muted">|</span>
        {skills.map((s) => {
          const p = points.find((q) => q.skill === s);
          return (
            <span key={s} className="flex items-center gap-1.5">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><Marker shape={shape(s)} x={8} y={8} fill="var(--muted)" size={5} /></svg>
              {p?.skillLabel ?? s}
            </span>
          );
        })}
        <span className="flex items-center gap-2"><svg width="22" height="8" aria-hidden><line x1="0" y1="4" x2="22" y2="4" stroke="var(--ink-2)" strokeWidth="2" strokeDasharray="2 4" strokeLinecap="round" /></svg>Best-value line (logos = combos on it)</span>
      </div>

      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img"
          aria-label={`Rating versus ${kind === "cost" ? "cost" : "generation time"} for each model and skill combination`}>
          {/* attractive quadrant: left of median x, above median y */}
          <rect x={M.l} y={M.t} width={sx(mx) - M.l} height={sy(my) - M.t} fill="var(--series-3)" opacity={0.08} />
          <text x={M.l + 10} y={M.t + 18} fontSize="13" fill="var(--ink-2)" fontWeight={600}>{zone}</text>
          <line x1={sx(mx)} x2={sx(mx)} y1={M.t} y2={H - M.b} stroke="var(--axis)" strokeDasharray="3 4" />
          <line x1={M.l} x2={W - M.r} y1={sy(my)} y2={sy(my)} stroke="var(--axis)" strokeDasharray="3 4" />

          {yTicks.map((t) => (
            <g key={t}>
              <line x1={M.l} x2={W - M.r} y1={sy(t)} y2={sy(t)} stroke="var(--grid)" />
              <text x={M.l - 8} y={sy(t) + 4} fontSize="11" textAnchor="end" fill="var(--muted)" className="tnum">{signed(t)}</text>
            </g>
          ))}
          {logTicks(x0, x1, kind).filter((t) => t >= x0 && t <= x1).map((t) => (
            <text key={t} x={sx(t)} y={H - M.b + 18} fontSize="11" textAnchor="middle" fill="var(--muted)" className="tnum">{fmtX(t)}</text>
          ))}
          <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} stroke="var(--axis)" />
          <text x={(M.l + W - M.r) / 2} y={H - 8} fontSize="12" textAnchor="middle" fill="var(--ink-2)">{xName} →</text>
          <text transform={`translate(14 ${(M.t + H - M.b) / 2}) rotate(-90)`} fontSize="12" textAnchor="middle" fill="var(--ink-2)">Rating (better →)</text>

          <polyline points={front.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")} fill="none"
            stroke="var(--ink-2)" strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" />

          {ordered.map((p) => {
            const cx = sx(p.x), cy = sy(p.y);
            const active = hover === p.key;
            const box = labelBox.get(p.key);
            const badge = onFront.has(p.key);
            const r = badge ? (active ? R + 2 : R) : 0;
            const logo = MODEL_LOGOS[p.model]?.src;
            return (
              <g key={p.key} tabIndex={0} role="button" aria-label={`${p.modelLabel} with ${p.skillLabel}: rating ${signed(p.y)}, ${fmtX(p.x)}`}
                onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(p.key)} onBlur={() => setHover(null)} style={{ cursor: "default", outline: "none" }}>
                <circle cx={cx} cy={cy} r={Math.max(16, r + 2)} fill="transparent" />
                {active && p.ciLo !== undefined && p.ciHi !== undefined && (
                  <line x1={cx} x2={cx} y1={sy(p.ciLo)} y2={sy(p.ciHi)} stroke="var(--ink)" strokeWidth={1.5} />
                )}
                {badge ? (
                  <>
                    {/* logo badge: white disc, ring in the model's color (matches the legend) */}
                    <circle cx={cx} cy={cy} r={r + 2} fill="var(--surface)" />
                    <circle cx={cx} cy={cy} r={r} fill="#ffffff" stroke={color(p.model)} strokeWidth={3} />
                    {logo && <image href={logo} x={cx - r * 0.6} y={cy - r * 0.6} width={r * 1.2} height={r * 1.2} preserveAspectRatio="xMidYMid meet" />}
                  </>
                ) : (
                  <Marker shape={shape(p.skill)} x={cx} y={cy} fill={color(p.model)} size={active ? 9 : 7} />
                )}
                {box && !active && (
                  <g pointerEvents="none">
                    <rect x={box.x0} y={box.y0} width={box.x1 - box.x0} height={box.y1 - box.y0} rx={5}
                      fill="var(--surface)" stroke="var(--border)" />
                    <text x={(box.x0 + box.x1) / 2} y={box.y0 + 14} fontSize="12" textAnchor="middle" fill="var(--ink)">
                      {p.modelLabel} · {p.skillLabel}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="absolute pointer-events-none z-10 rounded-md px-3 py-2 text-xs leading-relaxed shadow-lg tnum"
            style={{
              background: "var(--ink)", color: "var(--page)",
              left: `${(sx(hovered.x) / W) * 100}%`, top: `${(sy(hovered.y) / H) * 100}%`,
              transform: `translate(${sx(hovered.x) > W / 2 ? "calc(-100% - 14px)" : "14px"}, -50%)`,
            }}>
            <div className="font-semibold">{hovered.modelLabel} + {hovered.skillLabel}</div>
            <div>Rating {signed(hovered.y)}{hovered.ciLo !== undefined && ` (95% CI ${signed(hovered.ciLo)} to ${signed(hovered.ciHi!)})`}</div>
            <div>{kind === "cost" ? "Avg cost" : "Avg time"} {fmtX(hovered.x)} per site</div>
            <div>{hovered.comparisons} comparisons{onFront.has(hovered.key) ? " · on best-value line" : ""}</div>
          </div>
        )}
      </div>
    </div>
  );
}
