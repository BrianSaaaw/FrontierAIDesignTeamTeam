-- Design Battle schema. Paste into Supabase → SQL Editor → Run (once).

create table if not exists prompts (
  id        text primary key,            -- e.g. 'p01'
  text      text not null,
  category  text
);

create table if not exists generations (
  id             uuid primary key default gen_random_uuid(),
  prompt_id      text not null references prompts(id) on delete cascade,
  model          text not null,          -- e.g. 'claude-opus-5-5'
  skill          text not null,          -- 'taste' | 'emil' | 'vercel' | 'none'
  path           text not null,          -- storage prefix inside the 'sites' bucket
  status         text not null default 'ok' check (status in ('ok','failed')),
  cost_usd       numeric,
  tokens_in      integer,
  tokens_out     integer,
  build_seconds  numeric,
  receipt        jsonb,                  -- raw receipt from Valkyrie, kept verbatim
  created_at     timestamptz not null default now(),
  unique (prompt_id, model, skill)
);

create table if not exists votes (
  id            bigint generated always as identity primary key,
  prompt_id     text not null references prompts(id),
  gen_a         uuid not null references generations(id),   -- shown on the LEFT
  gen_b         uuid not null references generations(id),   -- shown on the RIGHT
  winner        text not null check (winner in ('a','b')),   -- forced choice
  voter         text not null,
  ms_to_decide  integer,
  viewport      text,                                       -- 'desktop' | 'mobile'
  created_at    timestamptz not null default now()
);
create index if not exists votes_pair_idx on votes (gen_a, gen_b);

-- Lock everything down: the Next.js server talks to Supabase with the service-role key,
-- so the browser never touches the database or storage directly.
alter table prompts     enable row level security;
alter table generations enable row level security;
alter table votes       enable row level security;

-- Private bucket for the generated sites; served through /s/... on the arena domain.
insert into storage.buckets (id, name, public)
values ('sites', 'sites', false)
on conflict (id) do nothing;
