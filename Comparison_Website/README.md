# Design Battle: model × skill

Blind pairwise voting on AI-generated websites, ranked with the
[Design Arena](https://www.designarena.ai/about) Bradley-Terry method.
Stack: **Next.js on Vercel + Supabase** (Postgres + Storage).

**Research question:** does the *skill* (taste / emil / vercel / none) or the *model* matter more for design taste?

## How it works

```
Valkyrie output ──npm run ingest──▶ Supabase Storage (private 'sites' bucket)
                                    Supabase Postgres (prompts, generations + receipts)
Voter ──▶ /            blind A/B of two sites from the SAME prompt → votes table
      ──▶ /leaderboard Bradley-Terry ratings, computed live from all votes
```

- **Pairing:** both sites always come from the same prompt. The next pair is the one with the fewest
  votes so far that this voter hasn't judged yet, so coverage stays even across all 660 possible pairs (10 prompts × 66 pairs each).
  Left/right placement is random. Voting is **fully blind**: model/skill are never shown or sent to the
  voter's browser, before or after the vote, and site URLs are opaque ids (`/s/<generation id>/…`).
  The leaderboard and exports still have everything for analysis.
- **Sites** load through `/s/...`, sandboxed in an iframe (scripts run, but can't touch the arena), and
  render at a standard desktop width (1440px), scaled to fit. The next pair preloads in the background.
- **Ratings** (`src/lib/bt.ts`) follow Design Arena exactly: the iterative update
  strength ← wins ÷ Σ n/(sᵢ+sⱼ), normalized every iteration, stopping at a change below 0.0001 or after
  200 iterations, Rating = 400·log₁₀(strength), every vote weighted equally, and combos with fewer than 50
  comparisons left out of the main chart.
- **Forced choice:** voters must pick A or B; there is no tie or "both bad" option. This is enforced in
  the UI, the vote API, and the database.
- **Additions for our question** (they don't change the method above):
  - the same Bradley-Terry fit at the model level (only votes between different models) and at the
    skill level (only votes between different skills),
  - a two-way variance split of the 12 combo ratings into model / skill / interaction, which gives the
    headline number,
  - 95% bootstrap confidence intervals (200 resamples).
- **No cron job:** ratings for 12 combos take milliseconds to compute, so the leaderboard computes them each time it loads.

## Setup (≈10 min)

1. Create a Supabase project. In **SQL Editor**, run the files in `supabase/migrations/` in order (`0001` → `0004`).
2. `cp .env.example .env.local` and fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   (Project Settings → API), a team `ARENA_PASSCODE`, and `ARENA_SECRET` (`openssl rand -hex 32`).
3. `npm install`, then `npm run dev` → http://localhost:3000
4. Optional dry run before the real sites exist:
   `npm run demo -- --votes 3000` (120 placeholder sites + simulated votes), and later
   `npm run demo -- --reset` (removes only the `demo-*` data).

## Loading the real data

```bash
npm run demo -- --reset                   # 0. remove the demo data
npm run ingest:prompts -- prompts/ui-bench-10.csv   # 1. the 10 study prompts (ids p04…p29); also writes prompts/generation-prompts.json
npm run ingest -- ./generated --check     # 2. dry run: lists missing folders/receipts, unbuilt apps, model-name leaks
npm run ingest -- ./generated             # 3. upload every site + receipt; safe to re-run
```
Then in Supabase SQL Editor run `truncate votes, pair_leases;` to drop practice votes before real voting.

`receipt.json` fields (only `cost_usd` and `build_seconds` are required for the cost/speed analysis):

| field | meaning |
|---|---|
| `cost_usd` | total API cost in US dollars for this one site (all requests Pi made), e.g. `0.84` |
| `build_seconds` | wall-clock seconds from job start to finished site, e.g. `372` |
| `tokens_in`, `tokens_out` | optional, total input/output tokens |

Also accepted: `cost`, `duration_seconds`, `time_seconds`, `duration_ms`, `input_tokens`/`output_tokens`.
Any extra fields are kept verbatim in `generations.receipt`.

**Contract with the generation side (Valkyrie):**

```
generated/{prompt_id}/{model}/{skill}/index.html     static HTML/CSS/JS (or dist/ or out/ with index.html)
generated/{prompt_id}/{model}/{skill}/receipt.json   {"cost_usd": 0.84, "tokens_in": 21000,
                                                      "tokens_out": 9000, "build_seconds": 372}
```

- `model` / `skill` folder names become the stored ids. Add display names and the fixed color order in
  `src/lib/config.ts`.
- Sites must be **pre-built static files**. If Pi produces a React/Vite project, run its build first.
- A folder without `index.html` is recorded as a **failed** generation: kept out of voting, but shown on the leaderboard.

## Clearing data

Run in Supabase → SQL Editor:
```sql
truncate votes, pair_leases;                                -- all votes (keeps prompts + sites)
truncate votes, pair_leases, generations, prompts cascade;  -- everything
```
After clearing everything, also empty the files: Storage → `sites` bucket → ⋯ → Empty bucket.
`npm run demo -- --reset` removes only the demo data.

## Deploy to Vercel

Import the repo in Vercel, set **Root Directory** = `Comparison_Website`, and add the four env vars. Then share the URL and passcode with the team.

## Data for the write-up

The leaderboard (`/leaderboard`) and its JSON are **public**; voting needs the team passcode.
Signed-in teammates also get `votes.csv` (every vote with model/skill joined in),
`generations.csv` (cost, tokens, time), and `/api/leaderboard` (full JSON, `?minMs=3000` drops rushed votes).

## Tests

`npm run test:bt` checks offline that the Bradley-Terry fit recovers known strengths.
