# Design Arena: model × skill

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
  votes so far that this voter hasn't judged yet, so coverage stays even across all 2,400 possible pairs.
  Left/right placement is random, and model/skill are revealed only *after* each vote.
- **Sites** load through `/s/...`, sandboxed in an iframe (scripts run, but can't touch the arena), and
  render at 1440px (desktop) or 390px (mobile), scaled to fit. The next pair preloads in the background.
- **Ratings** (`src/lib/bt.ts`) follow Design Arena exactly: the iterative update
  strength ← wins ÷ Σ n/(sᵢ+sⱼ), normalized every iteration, stopping at a change below 0.0001 or after
  200 iterations, Rating = 400·log₁₀(strength), every vote weighted equally, and combos with fewer than 50
  comparisons left out of the main chart.
- **Forced choice:** voters must pick A or B; there is no tie or "both bad" option. This is enforced in
  the UI, the vote API, and the database.
- **Additions for our question** (they don't change the method above):
  - the same Bradley-Terry fit at the model level (only votes between different models) and at the
    skill level (only votes between different skills),
  - a two-way variance split of the 16 combo ratings into model / skill / interaction, which gives the
    headline number,
  - 95% bootstrap confidence intervals (200 resamples).
- **No cron job:** ratings for 16 combos take milliseconds to compute, so the leaderboard computes them each time it loads.

## Setup (≈10 min)

1. Create a Supabase project. In **SQL Editor**, run the files in `supabase/migrations/` in order (`0001` → `0004`).
2. `cp .env.example .env.local` and fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   (Project Settings → API), a team `ARENA_PASSCODE`, and `ARENA_SECRET` (`openssl rand -hex 32`).
3. `npm install`, then `npm run dev` → http://localhost:3000
4. Optional dry run before the real sites exist:
   `npm run demo -- --votes 3000` (320 placeholder sites + simulated votes), and later
   `npm run demo -- --reset` (removes only the `demo-*` data).

## Loading the real data

```bash
npm run ingest:prompts -- prompts.csv   # columns: id,text[,category]  (export the .numbers file to CSV)
npm run ingest -- ./generated           # uploads every site + receipt; safe to re-run
```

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

## Deploy to Vercel

Import the repo in Vercel, set **Root Directory** = `Comparison_Website`, and add the four env vars. Then share the URL and passcode with the team.

## Data for the write-up

On the leaderboard page (sign-in required): `votes.csv` (every vote with model/skill joined in),
`generations.csv` (cost, tokens, time), and `/api/leaderboard` (full JSON, `?minMs=3000` drops rushed votes).

## Tests

`npm run test:bt` checks offline that the Bradley-Terry fit recovers known strengths.
