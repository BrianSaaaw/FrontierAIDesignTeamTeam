-- Newer Supabase projects don't auto-grant table access. Give it ONLY to the server-side
-- service role; the public anon/authenticated roles get nothing, so the browser can't touch the data.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.prompts, public.generations, public.votes to service_role;
grant usage, select on all sequences in schema public to service_role;
