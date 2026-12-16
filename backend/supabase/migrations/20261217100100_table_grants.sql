-- =====================================================================
-- BoticX Labs Office CRM — 7: Table privileges for the API roles
-- Newer Supabase projects do not grant table access to `authenticated` by default.
-- Grant it explicitly; Row Level Security (enabled on every table) still decides
-- which rows each person can see or change. The logged-out `anon` role gets nothing.
-- =====================================================================
grant usage on schema public to authenticated, service_role;

do $$
declare r record;
begin
  for r in select c.relname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'v')
  loop
    if r.relkind = 'r' then
      execute format('grant select, insert, update, delete on public.%I to authenticated', r.relname);
    else
      execute format('grant select on public.%I to authenticated', r.relname);
    end if;
    execute format('grant all on public.%I to service_role', r.relname);
    execute format('revoke all on public.%I from anon', r.relname);
  end loop;
end $$;

grant usage, select on all sequences in schema public to authenticated, service_role;

-- Tables added by later updates get the same access automatically
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
