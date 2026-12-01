-- Activity-log filter indexes. Run after 17_dashboard_team_stats.sql.
-- Safe to re-run.

create extension if not exists pg_trgm with schema extensions;

-- Resolve gin_trgm_ops whether pg_trgm lives in extensions or public.
set search_path = public, extensions;

create index if not exists activity_logs_action_created_idx
  on public.activity_logs (action, created_at desc);
create index if not exists activity_logs_result_created_idx
  on public.activity_logs (result, created_at desc);
create index if not exists activity_logs_station_created_idx
  on public.activity_logs (station, created_at desc);

-- Actor search uses ILIKE '%name%'; a trigram index keeps it off a seq scan.
create index if not exists activity_logs_actor_trgm_idx
  on public.activity_logs using gin (actor_name gin_trgm_ops);
