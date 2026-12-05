-- Split coverage for multiple simultaneous voters.
-- When the arena hands a pair to a voter it "leases" it, so no one else is shown that
-- pair until they vote or the lease expires. Claiming is atomic, so two voters
-- requesting at the same instant can never both get the same pair.

create table if not exists pair_leases (
  pair_key    text primary key,          -- '<smaller gen id>:<larger gen id>'
  voter       text not null,
  expires_at  timestamptz not null
);
alter table pair_leases enable row level security;

-- Returns true if p_voter now holds the lease (it was free, expired, or already theirs).
create or replace function claim_pair(p_key text, p_voter text, p_ttl_seconds int)
returns boolean
language sql
as $$
  with claimed as (
    insert into pair_leases as l (pair_key, voter, expires_at)
    values (p_key, p_voter, now() + make_interval(secs => p_ttl_seconds))
    on conflict (pair_key) do update
      set voter = excluded.voter, expires_at = excluded.expires_at
      where l.expires_at < now() or l.voter = excluded.voter
    returning 1
  )
  select exists (select 1 from claimed);
$$;

grant select, insert, update, delete on public.pair_leases to service_role;
grant execute on function claim_pair(text, text, int) to service_role;
revoke execute on function claim_pair(text, text, int) from public, anon, authenticated;
