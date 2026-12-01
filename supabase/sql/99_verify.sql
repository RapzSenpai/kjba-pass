-- Read-only checks. Run after 01..20. Every row should say PASS.
-- The only allowed non-PASS row is SKIP for team_stats_sums while no active admin
-- exists: create the admin, then re-run. A NOTICE about no active non-admin staff is
-- also a skip, not a pass.
-- (No table writes, no SET ROLE: an error would abort the whole script in the SQL Editor.)

select 'rls_enabled' as check_name,
  case when (
    select count(*) from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('settings', 'staff', 'guests', 'claims', 'winners', 'activity_logs', 'teams')
      and c.relrowsecurity
  ) = 7 then 'PASS' else 'FAIL' end as result,
  'Row level security is enabled on all seven tables' as detail

union all

select 'anon_no_table_select',
  case when not exists (
    select 1 from (values
      ('settings'), ('staff'), ('guests'), ('claims'), ('winners'), ('activity_logs'), ('teams')
    ) t(name)
    where has_table_privilege('anon', format('public.%I', t.name), 'select')
  ) then 'PASS' else 'FAIL' end,
  'anon has no select grant on any table'

union all

select 'token_hidden',
  case when not has_column_privilege('authenticated', 'public.guests', 'token', 'select')
        and not has_column_privilege('authenticated', 'public.guests', 'backup_code', 'select')
  then 'PASS' else 'FAIL' end,
  'authenticated cannot select token or backup_code'

union all

select 'settings_single_row',
  case when (select count(*) from public.settings) = 1 then 'PASS' else 'FAIL' end,
  'settings has exactly one row'

union all

select 'activity_logs_append_only',
  case when exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.activity_logs'::regclass
      and t.tgname = 'activity_logs_no_update_delete'
      and not t.tgisinternal
  ) then 'PASS' else 'FAIL' end,
  'update/delete on activity_logs raised by trigger'

union all

select 'public_settings_readable',
  case when has_function_privilege('anon', 'public.get_public_settings()', 'execute')
  then 'PASS' else 'FAIL' end,
  'anon can execute get_public_settings'

union all

select 'staff_active_not_updatable_by_authenticated',
  case when not has_column_privilege('authenticated', 'public.staff', 'active', 'update')
  then 'PASS' else 'FAIL' end,
  'authenticated cannot update staff.active directly'

union all

select 'get_teams_public',
  case when has_function_privilege('anon', 'public.get_teams()', 'execute')
        and jsonb_array_length(public.get_teams()) = (select count(*) from public.teams where active)
  then 'PASS' else 'FAIL' end,
  'anon can execute get_teams and it returns every active team'

union all

select 'register_guest_signatures',
  case when to_regprocedure('public.register_guest_internal(text, uuid, uuid)') is not null
        and to_regprocedure('public.register_guest_internal(text, uuid)') is null
        and to_regprocedure('public.register_guest_internal(text)') is null
  then 'PASS' else 'FAIL' end,
  'new (text, uuid, uuid) exists; old 2-arg and 1-arg versions are gone'

union all

select 'register_guest_internal_service_only',
  case when has_function_privilege('anon', 'public.register_guest_internal(text, uuid, uuid)', 'execute')
        or has_function_privilege('authenticated', 'public.register_guest_internal(text, uuid, uuid)', 'execute')
        or not has_function_privilege('service_role', 'public.register_guest_internal(text, uuid, uuid)', 'execute')
  then 'FAIL' else 'PASS' end,
  'anon and authenticated cannot execute; service_role can'

union all

select 'guests_request_id_index',
  case when exists (
    select 1
    from pg_index i
    where i.indexrelid = to_regclass('public.guests_request_id_idx')
      and i.indrelid = to_regclass('public.guests')
      and i.indisunique
      and i.indisvalid
      and i.indnkeyatts = 1
      and pg_get_indexdef(i.indexrelid, 1, true) = 'request_id'
      and i.indpred is not null
      -- Exact predicate: parentheses, case, and whitespace normalized; any extra
      -- condition makes this string differ and the check fail.
      and regexp_replace(lower(pg_get_expr(i.indpred, i.indrelid)), '[()[:space:]]', '', 'g') = 'request_idisnotnull'
  ) then 'PASS' else 'FAIL' end,
  'guests.request_id has a valid unique partial index on (request_id) where request_id is not null'

union all

select 'guests_guest_no',
  case when not exists (select 1 from public.guests where guest_no is null)
        and exists (
          select 1
          from pg_index i
          where i.indexrelid = to_regclass('public.guests_guest_no_idx')
            and i.indrelid = to_regclass('public.guests')
            and i.indisunique
            and i.indisvalid
            and i.indnkeyatts = 1
            and pg_get_indexdef(i.indexrelid, 1, true) = 'guest_no'
            -- A partial index would not make guest_no unique across the table.
            and i.indpred is null
        )
        -- The column itself must enforce a number and take it from the sequence.
        and exists (
          select 1
          from pg_attribute a
          join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
          where a.attrelid = to_regclass('public.guests')
            and a.attname = 'guest_no'
            and a.attnotnull
            and not a.attisdropped
            and position('guest_no_seq' in pg_get_expr(d.adbin, d.adrelid)) > 0
        )
  then 'PASS' else 'FAIL' end,
  'guest_no is NOT NULL, defaults from public.guest_no_seq, and the unique index is valid'

union all

select 'raffle_pool_guest_no',
  case when exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'raffle_pool'
      and column_name = 'guest_no'
  ) then 'PASS' else 'FAIL' end,
  'raffle_pool exposes guest_no for the numbered copy list'

union all

select 'winners_one_active_index',
  case when exists (
    select 1
    from pg_index i
    where i.indexrelid = to_regclass('public.winners_one_active_idx')
      and i.indrelid = to_regclass('public.winners')
      and i.indisunique
      and i.indisvalid
      and i.indnkeyatts = 1
      and pg_get_indexdef(i.indexrelid, 1, true) = 'guest_id'
      and i.indpred is not null
      -- Exact predicate: parentheses, case, and whitespace normalized; any extra
      -- condition makes this string differ and the check fail.
      and regexp_replace(lower(pg_get_expr(i.indpred, i.indrelid)), '[()[:space:]]', '', 'g') = 'notvoided'
  ) then 'PASS' else 'FAIL' end,
  'winners has a valid unique partial index on (guest_id) where not voided'

union all

select 'anon_no_view_select',
  case when not has_table_privilege('anon', 'public.raffle_pool', 'select')
        and not has_table_privilege('anon', 'public.guest_overview', 'select')
  then 'PASS' else 'FAIL' end,
  'anon has no select grant on raffle_pool or guest_overview'

union all

select 'internal_helpers_not_executable',
  case when not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('write_log', 'resolve_guest', 'generate_token',
                        'generate_backup_code', 'normalize_name')
      and (has_function_privilege('anon', p.oid, 'execute')
           or has_function_privilege('authenticated', p.oid, 'execute'))
  ) then 'PASS' else 'FAIL' end,
  'anon and authenticated cannot execute write_log, resolve_guest, generate_token, generate_backup_code, normalize_name'

union all

select 'audit_rpc_grants',
  case when has_function_privilege('authenticated', 'public.log_admin_action(text, jsonb)', 'execute')
        and not has_function_privilege('anon', 'public.log_admin_action(text, jsonb)', 'execute')
        and not has_function_privilege('anon', 'public.write_log(text, uuid, text, text, text, text, jsonb)', 'execute')
        and not has_function_privilege('authenticated', 'public.write_log(text, uuid, text, text, text, text, jsonb)', 'execute')
  then 'PASS' else 'FAIL' end,
  'log_admin_action: authenticated only; write_log: nobody'

union all

select 'dashboard_snapshot_permissions',
  case when has_function_privilege('authenticated', 'public.dashboard_snapshot()', 'execute')
        and not has_function_privilege('anon', 'public.dashboard_snapshot()', 'execute')
  then 'PASS' else 'FAIL' end,
  'dashboard_snapshot: authenticated only'

union all

select 'dashboard_snapshot_admin_only_static',
  case when not has_function_privilege('anon', 'public.dashboard_snapshot()', 'execute')
        and position('is_admin' in pg_get_functiondef('public.dashboard_snapshot()'::regprocedure)) > 0
  then 'PASS' else 'FAIL' end,
  'anon cannot execute dashboard_snapshot; function checks is_admin'

union all

select 'team_stats_admin_only_static',
  case when not has_function_privilege('anon', 'public.team_stats()', 'execute')
        and position('is_admin' in pg_get_functiondef('public.team_stats()'::regprocedure)) > 0
  then 'PASS' else 'FAIL' end,
  'anon cannot execute team_stats; function checks is_admin'

union all

select 'dashboard_stats_winners_exclude_voided',
  case when position('not gg.voided' in pg_get_functiondef('public.dashboard_stats()'::regprocedure)) > 0
  then 'PASS' else 'FAIL' end,
  'dashboard_stats counts only active wins of non-voided guests'

union all

select 'team_stats_active_filter',
  case when position('t.active' in pg_get_functiondef('public.team_stats()'::regprocedure)) > 0
  then 'PASS' else 'FAIL' end,
  'team_stats hides inactive teams that have no guests'

union all

select 'activity_log_indexes',
  case when (
    select count(*) from pg_index i
    where i.indexrelid in (
      to_regclass('public.activity_logs_action_created_idx'),
      to_regclass('public.activity_logs_result_created_idx'),
      to_regclass('public.activity_logs_station_created_idx'),
      to_regclass('public.activity_logs_actor_trgm_idx')
    )
    and i.indisvalid
  ) = 4 then 'PASS' else 'FAIL' end,
  'activity log action, result, station and actor indexes exist and are valid'

union all

select 'rename_guest_admin_only',
  case when exists (
    select 1
    from pg_proc p
    where p.oid = to_regprocedure('public.rename_guest(uuid, text, text)')
      and has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute')
      and position('is_admin' in pg_get_functiondef(p.oid)) > 0
  ) then 'PASS' else 'FAIL' end,
  'rename_guest exists, checks is_admin, and only authenticated can execute it'

union all

select 'rename_guest_keeps_guest_no_static',
  case when exists (
    select 1
    from pg_proc p
    where p.oid = to_regprocedure('public.rename_guest(uuid, text, text)')
      and position('guest_no' in pg_get_functiondef(p.oid)) = 0
  ) then 'PASS' else 'FAIL' end,
  'rename_guest exists and does not touch guest_no'

union all

select 'admin_register_guest_admin_only',
  case when exists (
    select 1
    from pg_proc p
    where p.oid = to_regprocedure('public.admin_register_guest(text, uuid)')
      and has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute')
      and position('is_admin' in pg_get_functiondef(p.oid)) > 0
      and position('registration_open' in pg_get_functiondef(p.oid)) = 0
      and position('write_log' in pg_get_functiondef(p.oid)) > 0
      and position('manual' in pg_get_functiondef(p.oid)) > 0
      and p.prosecdef
  ) then 'PASS' else 'FAIL' end,
  'admin_register_guest exists, checks is_admin, skips the registration window, logs a manual register, is security definer, and only authenticated can execute it';

-- Admin-only RPC totals. Impersonate the first active admin through JWT claims
-- because is_admin() reads auth.uid().
with admin_claims as materialized (
  select
    set_config('request.jwt.claim.sub', s.user_id::text, true) as sub,
    set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', s.user_id, 'role', 'authenticated')::text,
      true
    ) as claims
  from public.staff s
  where s.role = 'admin' and s.active
  order by s.created_at
  limit 1
),
admin_stats as materialized (
  select public.dashboard_stats() as d, public.team_stats() as t
  from admin_claims
)
select 'team_stats_sums' as check_name,
  case
    when a.d is null then 'SKIP'
    when (select coalesce(sum((elem.value->>'registered')::int), 0) from jsonb_array_elements(a.t) as elem(value))
           = (a.d->>'registered')::int
      and (select coalesce(sum((elem.value->>'eligible')::int), 0) from jsonb_array_elements(a.t) as elem(value))
           = (a.d->>'eligible')::int
      and (select coalesce(sum((elem.value->>'cocktail_claimed')::int), 0) from jsonb_array_elements(a.t) as elem(value))
           = (a.d->>'cocktail_claimed')::int
      and (select coalesce(sum((elem.value->>'bundle_claimed')::int), 0) from jsonb_array_elements(a.t) as elem(value))
           = (a.d->>'bundle_claimed')::int
    then 'PASS' else 'FAIL' end as result,
  'team_stats totals equal dashboard_stats' as detail
from (values (1)) v(n)
left join admin_stats a on true;

-- Behavioral check: a non-admin staff JWT must not call team_stats().
do $$
declare
  v_staff uuid;
  v_result text := 'PASS';
begin
  select user_id into v_staff
  from public.staff
  where role = 'staff' and active
  order by created_at
  limit 1;

  if v_staff is null then
    raise notice 'team_stats_non_admin: SKIP (no active non-admin staff)';
    return;
  end if;

  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_staff, 'role', 'authenticated')::text,
    true
  );

  begin
    perform public.team_stats();
    v_result := 'FAIL (non-admin call succeeded)';
  exception
    when insufficient_privilege then
      null;
    when others then
      v_result := 'FAIL (' || sqlerrm || ')';
  end;

  raise notice 'team_stats_non_admin: %', v_result;
end $$;

-- Acceptance checks from the plan, run manually:
--   select public.get_public_settings();
--   set local role anon; select * from public.guests;  -- should error, then rollback
