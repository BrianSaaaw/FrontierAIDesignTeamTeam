import Link from "next/link";
import { getVoter } from "@/lib/auth";
import { computeLeaderboard, type RatedRow } from "@/lib/leaderboard";
import { MIN_COMPARISONS_FOR_CHART, BT_MAX_ITER, BT_TOLERANCE } from "@/lib/bt";
import { conditionKey, GRADERS, VOTES_PER_PAIR, modelLabel, skillLabel } from "@/lib/config";
import Scatter, { type ScatterPoint } from "./Scatter";
import { ModelName } from "./ModelLogo";
import { fmtTime, fmtUsd } from "@/lib/format";

export const dynamic = "force-dynamic";

const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const fmt = (x: number | null | undefined, d = 0) => (x === null || x === undefined ? "–" : x.toFixed(d));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const signed = (x: number | null) => (x === null ? "–" : `${x > 0 ? "+" : ""}${x.toFixed(0)}`);

/** Linear scale over rating values, always including 0 (the average). */
function makeScale(rows: RatedRow[]) {
  const vals = rows.flatMap((r) => [r.rating, r.ci?.lo, r.ci?.hi]).filter((v): v is number => v != null);
  let lo = Math.min(0, ...vals);
  let hi = Math.max(0, ...vals);
  if (hi - lo < 50) { lo -= 25; hi += 25; }
  const pad = (hi - lo) * 0.05;
  lo -= pad; hi += pad;
  const step = niceStep((hi - lo) / 5);
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
  return { x: (v: number) => ((v - lo) / (hi - lo)) * 100, ticks };
}
function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
}

function Axis({ scale }: { scale: ReturnType<typeof makeScale> }) {
  return (
    <div className="relative h-5 mt-1 text-[11px] text-muted tnum">
      {scale.ticks.map((t) => (
        <span key={t} className="absolute -translate-x-1/2" style={{ left: `${scale.x(t)}%` }}>{signed(t)}</span>
      ))}
    </div>
  );
}
function Grid({ scale }: { scale: ReturnType<typeof makeScale> }) {
  return (
    <>
      {scale.ticks.map((t) => (
        <div key={t} className="absolute top-0 bottom-0 w-px"
          style={{ left: `${scale.x(t)}%`, background: t === 0 ? "var(--axis)" : "var(--grid)" }} />
      ))}
    </>
  );
}

/** Horizontal bar from 0 to the rating, with a 95% CI whisker. */
function RatingBar({ row, scale, color, tip }: { row: RatedRow; scale: ReturnType<typeof makeScale>; color: string; tip: string }) {
  const v = row.rating ?? 0;
  const left = Math.min(scale.x(0), scale.x(v));
  const width = Math.abs(scale.x(v) - scale.x(0));
  return (
    <div className="relative h-6 tip" data-tip={tip} tabIndex={0}>
      <Grid scale={scale} />
      <div className="absolute top-1 bottom-1"
        style={{ left: `${left}%`, width: `${width}%`, background: color, borderRadius: v >= 0 ? "0 4px 4px 0" : "4px 0 0 4px" }} />
      {row.ci && (
        <div className="absolute top-1/2 h-px bg-ink" style={{ left: `${scale.x(row.ci.lo)}%`, width: `${scale.x(row.ci.hi) - scale.x(row.ci.lo)}%` }}>
          <div className="absolute -top-1 left-0 h-2 w-px bg-ink" />
          <div className="absolute -top-1 right-0 h-2 w-px bg-ink" />
        </div>
      )}
    </div>
  );
}

function ratingTip(label: string, r: RatedRow, extra = "") {
  return [
    label,
    `Rating ${signed(r.rating)}${r.ci ? `  (95% CI ${signed(r.ci.lo)} to ${signed(r.ci.hi)})` : ""}`,
    `Win rate ${r.winRate === null ? "–" : pct(r.winRate)} · ${r.comparisons} comparisons`,
    extra,
  ].filter(Boolean).join("\n");
}

function Card({ title, sub, children }: { title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <h2 className="font-semibold">{title}</h2>
      {sub && <p className="text-sm text-ink-2 mt-1">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  // Public page: anyone can view results. Only signed-in teammates see voter names and exports.
  const signedIn = !!(await getVoter());
  const sp = await searchParams;
  const minMs = Number(sp.minMs) || 0;
  const lb = await computeLeaderboard({ minMs });
  const modelColor = (m: string) => SERIES[lb.models.indexOf(m) % SERIES.length];

  const charted = lb.conditions.filter((c) => c.inChart && c.rating !== null);
  const condScale = makeScale(charted);
  // Model and skill ratings share ONE scale, so their spreads can be compared by eye.
  const factorRows = [...lb.byModel, ...lb.bySkill].filter((r) => r.rating !== null);
  const factorScale = makeScale(factorRows);
  const spread = (rows: RatedRow[]) => {
    const r = rows.map((x) => x.rating).filter((v): v is number => v !== null);
    return r.length > 1 ? Math.max(...r) - Math.min(...r) : null;
  };

  const ratingOf = new Map(lb.conditions.map((c) => [conditionKey(c.model, c.skill), c]));
  const maxAbs = Math.max(1, ...lb.conditions.map((c) => Math.abs(c.rating ?? 0)));

  return (
    <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <header className="flex flex-wrap items-end gap-4 justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Leaderboard</h1>
          <p className="text-sm text-ink-2 mt-1 tnum">
            {lb.totals.votes.toLocaleString()} votes from {lb.totals.voters} voters · {lb.totals.sites} sites
            {lb.totals.failed > 0 && ` (${lb.totals.failed} failed to generate)`} · forced choice (A or B)
            {lb.totals.spendUsd !== null && <> · total spend {fmtUsd(lb.totals.spendUsd)}</>}
            {lb.totals.buildSeconds !== null && <> · total generation time {fmtTime(lb.totals.buildSeconds)}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <form className="flex items-center gap-2">
            <label htmlFor="minMs" className="text-ink-2">Ignore votes faster than</label>
            <select id="minMs" name="minMs" defaultValue={String(minMs)}
              className="rounded-md border border-line bg-page px-2 py-1">
              {[0, 2000, 5000, 10000].map((ms) => (
                <option key={ms} value={ms}>{ms === 0 ? "— (all votes)" : `${ms / 1000}s`}</option>
              ))}
            </select>
            <button className="rounded-md border border-line px-2 py-1 hover:bg-page">Apply</button>
          </form>
          {signedIn && <a href="/api/export?type=votes" className="text-accent hover:underline">votes.csv</a>}
          {signedIn && <a href="/api/export?type=generations" className="text-accent hover:underline">generations.csv</a>}
          <a href="/api/leaderboard" className="text-accent hover:underline">JSON</a>
          <Link href="/" className="text-accent hover:underline">{signedIn ? "← Vote" : "Team sign-in"}</Link>
        </div>
      </header>

      {/* 0. Voting progress for the team */}
      <Card title="Voting coverage"
        sub={<>Every same-prompt pair is judged by exactly {VOTES_PER_PAIR} different graders, then retired. Every pair gets its first vote before any gets a second, and a pair on screen is reserved, so two graders are never on the same pair at once.</>}>
        {(() => {
          const cv = lb.coverage;
          const frac = cv.votesNeeded ? cv.votesTowardTarget / cv.votesNeeded : 0;
          const perGrader = Math.ceil(cv.votesNeeded / GRADERS);
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
                <span className="text-2xl font-semibold">{pct(frac)}</span>
                <span className="text-ink-2 tnum">
                  {cv.votesTowardTarget.toLocaleString()} of {cv.votesNeeded.toLocaleString()} votes
                  ({cv.totalPairs.toLocaleString()} pairs × {VOTES_PER_PAIR} graders)
                  · {cv.fullPairs.toLocaleString()} pairs done · {cv.coveredPairs.toLocaleString()} have at least one vote
                </span>
              </div>
              <div className="h-3 rounded-full overflow-hidden" style={{ background: "var(--grid)" }}
                role="meter" aria-valuemin={0} aria-valuemax={cv.votesNeeded} aria-valuenow={cv.votesTowardTarget} aria-label="Votes toward target">
                <div className="h-full rounded-full" style={{ width: `${frac * 100}%`, background: "var(--accent)" }} />
              </div>
              <p className="text-sm text-ink-2 tnum">
                {GRADERS} graders: about <span className="text-ink font-medium">{perGrader.toLocaleString()} votes each</span> finishes the study.
                {cv.agreement.rate !== null && (
                  <> Grader agreement: <span className="text-ink font-medium">{pct(cv.agreement.rate)}</span> of {cv.agreement.pairs.toLocaleString()} double-judged pairs got the same pick from both graders (50% would be chance).</>
                )}
              </p>
              {signedIn && cv.perVoter.length > 0 && (
                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2 tnum">
                  {cv.perVoter.map((p) => (
                    <li key={p.voter}>
                      <span className="text-ink">{p.voter}</span> {p.votes.toLocaleString()} / {perGrader.toLocaleString()}
                      {p.votes >= perGrader && " ✓"}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })()}
      </Card>

      {/* 1. Headline: what explains the spread in design ratings? */}
      <Card title="What drives design taste: the model or the skill?"
        sub="Share of the variation in the 12 combo ratings explained by which model was used, which skill was used, or how the two interact. 95% bootstrap intervals in the hover.">
        {lb.shares ? (
          <>
            <div className="flex h-10 gap-[2px] rounded-md overflow-hidden">
              {([["model", "Model", SERIES[0]], ["skill", "Skill", SERIES[1]], ["interaction", "Model × skill interaction", "var(--muted)"]] as const).map(
                ([k, label, color]) => {
                  const v = lb.shares![k];
                  const ci = lb.shares!.ci?.[k];
                  return (
                    <div key={k} className="tip relative flex items-center px-2 text-white text-sm font-medium" tabIndex={0}
                      style={{ width: `${Math.max(v * 100, 0.5)}%`, background: color }}
                      data-tip={`${label}: ${pct(v)}${ci ? `\n95% CI ${pct(ci[0])}–${pct(ci[1])}` : ""}`}>
                      {v >= 0.1 && <span className="truncate">{label} {pct(v)}</span>}
                    </div>
                  );
                },
              )}
            </div>
            <ul className="flex flex-wrap gap-4 mt-3 text-sm text-ink-2">
              {([["model", "Model", SERIES[0]], ["skill", "Skill", SERIES[1]], ["interaction", "Interaction", "var(--muted)"]] as const).map(([k, label, color]) => (
                <li key={k} className="flex items-center gap-2">
                  <span className="inline-block w-3 h-3 rounded-sm" style={{ background: color }} />
                  {label} <span className="text-ink tnum">{pct(lb.shares![k])}</span>
                  {lb.shares!.ci && <span className="text-muted tnum">({pct(lb.shares!.ci[k][0])}–{pct(lb.shares!.ci[k][1])})</span>}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-muted">Needs at least one win for every model × skill combo before this can be computed.</p>
        )}
      </Card>

      {/* 2. Model ratings vs skill ratings on the same scale */}
      <div className="grid md:grid-cols-2 gap-6">
        {([
          ["Models", lb.byModel, modelLabel, "Ratings from votes between sites made by different models (skills pooled)."],
          ["Skills", lb.bySkill, skillLabel, "Ratings from votes between sites made with different skills (models pooled)."],
        ] as const).map(([title, rows, label, sub]) => (
          <Card key={title} title={`${title}: spread ${fmt(spread(rows))} rating points`} sub={sub}>
            <div className="grid grid-cols-[minmax(0,11.5rem)_1fr] gap-x-3 gap-y-1 items-center">
              {[...rows].sort((a, b) => (b.rating ?? -1e9) - (a.rating ?? -1e9)).map((r) => (
                <div key={r.key} className="contents">
                  {title === "Models"
                    ? <ModelName model={r.key} className="text-sm" />
                    : <span className="text-sm truncate">{label(r.key)}</span>}
                  <RatingBar row={r} scale={factorScale} color="var(--accent)" tip={ratingTip(label(r.key), r)} />
                </div>
              ))}
              <span />
              <Axis scale={factorScale} />
            </div>
          </Card>
        ))}
      </div>

      {/* 3. All 12 combos, colored by model */}
      <Card title="Model × skill combos"
        sub={<>Bradley-Terry rating (0 = average). Bars are colored by model, so if the colors cluster, the model matters more than the skill. Combos with fewer than {MIN_COMPARISONS_FOR_CHART} comparisons are hidden ({lb.conditions.length - charted.length} hidden).</>}>
        <ul className="flex flex-wrap gap-4 mb-4 text-sm text-ink-2">
          {lb.models.map((m) => (
            <li key={m} className="flex items-center gap-2">
              <span className="inline-block w-3 h-3 rounded-sm" style={{ background: modelColor(m) }} /><ModelName model={m} size={16} />
            </li>
          ))}
        </ul>
        {charted.length === 0 ? (
          <p className="text-sm text-muted">No combo has {MIN_COMPARISONS_FOR_CHART} comparisons yet. Keep voting!</p>
        ) : (
          <div className="grid grid-cols-[minmax(0,14rem)_1fr_3.5rem] gap-x-3 gap-y-1 items-center">
            {charted.map((c) => (
              <div key={c.key} className="contents">
                <span className="text-sm flex items-center gap-1 min-w-0">
                  <ModelName model={c.model} size={16} /><span className="shrink-0 text-ink-2">· {skillLabel(c.skill)}</span>
                </span>
                <RatingBar row={c} scale={condScale} color={modelColor(c.model)}
                  tip={ratingTip(`${modelLabel(c.model)} + ${skillLabel(c.skill)}`, c,
                    `Avg cost $${fmt(c.avgCostUsd, 2)} · avg build ${fmt(c.avgBuildSeconds)}s`)} />
                <span className="text-sm text-ink-2 tnum text-right">{signed(c.rating)}</span>
              </div>
            ))}
            <span />
            <Axis scale={condScale} />
            <span />
          </div>
        )}
      </Card>

      {/* 4. Cost & speed vs quality (our own receipts + our own ratings) */}
      {(() => {
        const toPoint = (c: (typeof lb.conditions)[number], x: number | null): ScatterPoint | null =>
          c.rating === null || x === null || !(x > 0) ? null : {
            key: c.key, model: c.model, skill: c.skill, modelLabel: modelLabel(c.model), skillLabel: skillLabel(c.skill),
            x, y: c.rating, ciLo: c.ci?.lo, ciHi: c.ci?.hi, comparisons: c.comparisons,
          };
        const costPts = lb.conditions.map((c) => toPoint(c, c.avgCostUsd)).filter((p): p is ScatterPoint => !!p);
        const timePts = lb.conditions.map((c) => toPoint(c, c.avgBuildSeconds)).filter((p): p is ScatterPoint => !!p);
        return (
          <>
            <Card title="Design rating vs. cost"
              sub="Each point is one model + skill combo: rating from our votes, cost averaged from our generation receipts. The dotted line connects the best-value combos (nothing else is both cheaper and better). Dashed lines are the medians.">
              <Scatter points={costPts} models={lb.models} skills={lb.skills} kind="cost" />
            </Card>
            <Card title="Design rating vs. generation speed"
              sub="Same combos, with build time averaged from our receipts. The dotted line connects the combos that nothing else beats on both speed and rating.">
              <Scatter points={timePts} models={lb.models} skills={lb.skills} kind="time" />
            </Card>
          </>
        );
      })()}

      {/* 5. What does a skill cost, and what does it buy? */}
      <Card title="What each skill costs, and what it buys"
        sub="Average per site across all models, compared with using no skill. The rating change comes from votes between sites with different skills.">
        {(() => {
          const base = lb.spend.bySkill.find((s) => s.key === "none");
          const baseRating = lb.bySkill.find((s) => s.key === "none")?.rating ?? null;
          const delta = (v: number | null, b: number | null | undefined, f: (x: number) => string) => {
            if (v === null || b === null || b === undefined) return "–";
            const sign = v - b >= 0 ? "+" : "-";
            const rel = b > 0 ? ` (${sign}${Math.round((Math.abs(v - b) / b) * 100)}%)` : "";
            return `${sign}${f(Math.abs(v - b))}${rel}`;
          };
          return (
            <div className="overflow-x-auto">
              <table className="w-full text-sm tnum">
                <thead className="text-left text-ink-2 border-b border-line">
                  <tr>{["Skill", "Avg cost / site", "vs. no skill", "Avg time / site", "vs. no skill", "Rating", "vs. no skill"].map((h, i) => (
                    <th key={i} className="py-2 pr-4 font-medium whitespace-nowrap">{h}</th>))}</tr>
                </thead>
                <tbody>
                  {lb.spend.bySkill.map((s) => {
                    const r = lb.bySkill.find((x) => x.key === s.key)?.rating ?? null;
                    const isBase = s.key === "none";
                    return (
                      <tr key={s.key} className="border-b border-line">
                        <td className="py-2 pr-4">{skillLabel(s.key)}</td>
                        <td className="py-2 pr-4">{s.avgCostUsd === null ? "–" : fmtUsd(s.avgCostUsd)}</td>
                        <td className="py-2 pr-4 text-ink-2">{isBase ? "baseline" : delta(s.avgCostUsd, base?.avgCostUsd, fmtUsd)}</td>
                        <td className="py-2 pr-4">{s.avgBuildSeconds === null ? "–" : fmtTime(s.avgBuildSeconds)}</td>
                        <td className="py-2 pr-4 text-ink-2">{isBase ? "baseline" : delta(s.avgBuildSeconds, base?.avgBuildSeconds, fmtTime)}</td>
                        <td className="py-2 pr-4 font-medium">{signed(r)}</td>
                        <td className="py-2 pr-4 text-ink-2">{isBase ? "baseline" : r === null || baseRating === null ? "–" : `${signed(r - baseRating)} pts`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <h3 className="font-medium mt-6 mb-2">By model</h3>
              <table className="w-full text-sm tnum">
                <thead className="text-left text-ink-2 border-b border-line">
                  <tr>{["Model", "Avg cost / site", "Avg time / site", "Rating", "Sites"].map((h) => (
                    <th key={h} className="py-2 pr-4 font-medium whitespace-nowrap">{h}</th>))}</tr>
                </thead>
                <tbody>
                  {lb.spend.byModel.map((m) => (
                    <tr key={m.key} className="border-b border-line">
                      <td className="py-2 pr-4 whitespace-nowrap"><ModelName model={m.key} /></td>
                      <td className="py-2 pr-4">{m.avgCostUsd === null ? "–" : fmtUsd(m.avgCostUsd)}</td>
                      <td className="py-2 pr-4">{m.avgBuildSeconds === null ? "–" : fmtTime(m.avgBuildSeconds)}</td>
                      <td className="py-2 pr-4 font-medium">{signed(lb.byModel.find((x) => x.key === m.key)?.rating ?? null)}</td>
                      <td className="py-2 pr-4">{m.sites}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })()}
      </Card>

      {/* 6. Heatmap */}
      <Card title="Heatmap: model (rows) × skill (columns)"
        sub="Blue is above average, red is below. Read across a row to see what each skill adds to that model. Read down a column to see whether a skill helps every model the same amount.">
        <div className="overflow-x-auto">
          <table className="border-separate border-spacing-[2px] text-sm">
            <thead>
              <tr>
                <th />
                {lb.skills.map((s) => <th key={s} className="px-2 py-1 font-medium text-ink-2">{skillLabel(s)}</th>)}
              </tr>
            </thead>
            <tbody>
              {lb.models.map((m) => (
                <tr key={m}>
                  <th className="px-2 py-1 text-left font-medium text-ink-2 whitespace-nowrap"><ModelName model={m} /></th>
                  {lb.skills.map((s) => {
                    const c = ratingOf.get(conditionKey(m, s));
                    const v = c?.rating ?? null;
                    const t = v === null ? 0 : Math.min(1, Math.abs(v) / maxAbs);
                    const pole = v !== null && v < 0 ? "var(--div-neg)" : "var(--div-pos)";
                    return (
                      <td key={s} tabIndex={0}
                        className="tip w-24 h-14 text-center rounded-md tnum font-medium"
                        style={{
                          background: v === null ? "transparent" : `color-mix(in oklab, ${pole} ${Math.round(t * 100)}%, var(--div-mid))`,
                          color: t > 0.75 ? "#ffffff" : "var(--ink)",
                          outline: v === null ? "1px dashed var(--axis)" : undefined,
                        }}
                        data-tip={c ? ratingTip(`${modelLabel(m)} + ${skillLabel(s)}`, c) : "No data"}>
                        {signed(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 7. Full table: also the accessible view of every chart above */}
      <Card title="All combos" sub="Cost and build time come from each generation's receipt.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm tnum">
            <thead className="text-left text-ink-2 border-b border-line">
              <tr>
                {["#", "Model", "Skill", "Rating", "95% CI", "Win rate", "Comparisons", "Sites", "Avg cost", "Avg build"].map((h) => (
                  <th key={h} className="py-2 pr-4 font-medium whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lb.conditions.map((c, i) => (
                <tr key={c.key} className="border-b border-line">
                  <td className="py-2 pr-4 text-muted">{i + 1}</td>
                  <td className="py-2 pr-4 whitespace-nowrap"><ModelName model={c.model} /></td>
                  <td className="py-2 pr-4">{skillLabel(c.skill)}</td>
                  <td className="py-2 pr-4 font-medium">{signed(c.rating)}</td>
                  <td className="py-2 pr-4 text-ink-2 whitespace-nowrap">{c.ci ? `${signed(c.ci.lo)} to ${signed(c.ci.hi)}` : "–"}</td>
                  <td className="py-2 pr-4">{c.winRate === null ? "–" : pct(c.winRate)}</td>
                  <td className="py-2 pr-4">{c.comparisons}{!c.inChart && <span className="text-muted"> (below {MIN_COMPARISONS_FOR_CHART})</span>}</td>
                  <td className="py-2 pr-4">{c.sites}{c.failed > 0 && <span className="text-muted"> +{c.failed} failed</span>}</td>
                  <td className="py-2 pr-4">{c.avgCostUsd === null ? "–" : fmtUsd(c.avgCostUsd)}</td>
                  <td className="py-2 pr-4">{c.avgBuildSeconds === null ? "–" : fmtTime(c.avgBuildSeconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <footer className="text-xs text-muted pb-8 leading-relaxed">
        Method (follows Design Arena): Bradley-Terry fit with the iterative algorithm, strength ← wins ÷ Σ comparisons/(sᵢ+sⱼ),
        normalized every iteration, stopping at a change below {BT_TOLERANCE} or after {BT_MAX_ITER} iterations
        (this fit: {lb.iterations} iterations, {lb.converged ? "converged" : "hit the iteration cap"}). Rating = 400 × log₁₀(strength).
        Every vote counts equally. Votes are forced-choice: each one is a win for A or for B, with no ties. Additions for this study:
        model-level and skill-level ratings, 95% bootstrap intervals (200 resamples), and a two-way variance split.
        Computed {new Date(lb.computedAt).toLocaleString()}.
      </footer>
    </main>
  );
}
