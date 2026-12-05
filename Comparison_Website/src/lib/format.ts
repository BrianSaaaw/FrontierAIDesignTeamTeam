/** Shared number formatting (used by both server pages and client charts). */
export const fmtUsd = (v: number) =>
  v >= 0.1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(3)}` : `$${v.toPrecision(2)}`;
const trim = (x: string) => x.replace(/\.0$/, "");
export const fmtTime = (s: number) =>
  s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${trim((s / 60).toFixed(s < 600 ? 1 : 0))}m` : `${trim((s / 3600).toFixed(1))}h`;
