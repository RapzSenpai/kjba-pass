-- Lock raffle pool without blocking check-ins + expose station flags publicly
-- Run after 20_admin_register_guest.sql. Safe to re-run.

-- 1. Track when the raffle pool was first locked.
-- Preserved across unlock/re-lock so the original frozen list is never lost
-- and post-cutoff guests are never unintentionally pulled into the pool.
alter table public.settings
  add column if not exists raffle_locked_at timestamptz;

update public.settings
set raffle_locked_at = coalesce(raffle_locked_at, updated_at, now())
where id = 1 and raffle_locked and raffle_locked_at is null;

-- 2. Admin RPC to lock or unlock the raffle pool using server time.
create or replace function public.set_raffle_lock(
  p_locked boolean,
  p_reset_cutoff boolean default false
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_locked boolean := coalesce(p_locked, false);
  v_locked_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  -- Wait for any in-flight check_in_guest (FOR SHARE) transactions to commit
  -- before sampling clock_timestamp() for the cutoff.
  perform 1 from public.settings where id = 1 for update;

  update public.settings
  set
    raffle_locked = v_locked,
    raffle_locked_at = case
      when v_locked then coalesce(raffle_locked_at, clock_timestamp())
      when coalesce(p_reset_cutoff, false) then null
      else raffle_locked_at
    end,
    updated_at = now()
  where id = 1
  returning raffle_locked_at into v_locked_at;

  perform public.write_log(
    'update_settings',
    null,
    null,
    null,
    'manual',
    'success',
    jsonb_build_object(
      'raffle_locked', v_locked,
      'raffle_locked_at', v_locked_at,
      'reset_cutoff', coalesce(p_reset_cutoff, false)
    )
  );

  return jsonb_build_object(
    'ok', true,
    'raffle_locked', v_locked,
    'raffle_locked_at', v_locked_at
  );
end;
$$;

revoke all on function public.set_raffle_lock(boolean, boolean) from public, anon, authenticated;
grant execute on function public.set_raffle_lock(boolean, boolean) to authenticated;

-- 3. Allow check-in even when the raffle pool is locked.
create or replace function public.check_in_guest(p_identifier text, p_method text default 'scan')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.settings;
  g public.guests;
  v_id uuid;
  v_rows int;
  v_now timestamptz;
  v_method text := case when p_method in ('scan', 'code', 'manual') then p_method else 'scan' end;
begin
  if not public.can_act_at('entrance') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  -- Shared lock lets concurrent check-ins run in parallel while synchronizing
  -- with set_raffle_lock's FOR UPDATE lock.
  select * into s from public.settings where id = 1 for share;
  v_id := public.resolve_guest(p_identifier);

  if v_id is null then
    perform public.write_log('check_in', null, null, 'entrance', v_method, 'rejected',
      jsonb_build_object('reason', 'not_found'));
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Guest not found.');
  end if;

  select * into g from public.guests where id = v_id;

  if g.voided then
    perform public.write_log('check_in', g.id, g.name, 'entrance', v_method, 'rejected',
      jsonb_build_object('reason', 'voided'));
    return jsonb_build_object('ok', false, 'code', 'voided', 'message', 'This guest is voided.', 'guest_name', g.name);
  end if;

  if not public.is_admin()
     and not (s.checkin_open and (s.checkin_closes_at is null or now() < s.checkin_closes_at)) then
    perform public.write_log('check_in', g.id, g.name, 'entrance', v_method, 'rejected',
      jsonb_build_object('reason', 'checkin_closed'));
    return jsonb_build_object('ok', false, 'code', 'checkin_closed', 'message', 'Check-in is closed.', 'guest_name', g.name);
  end if;

  v_now := clock_timestamp();

  update public.guests
  set checked_in_at = v_now, checked_in_by = auth.uid(), checked_in_method = v_method
  where id = v_id and checked_in_at is null and not voided;
  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    select * into g from public.guests where id = v_id;
    perform public.write_log('check_in', g.id, g.name, 'entrance', v_method, 'already', '{}'::jsonb);
    return jsonb_build_object('ok', false, 'code', 'already_checked_in', 'message', 'Already checked in.',
      'guest_name', g.name, 'at', g.checked_in_at);
  end if;

  perform public.write_log('check_in', g.id, g.name, 'entrance', v_method, 'success', '{}'::jsonb);
  return jsonb_build_object('ok', true, 'code', 'checked_in', 'message', 'Checked in.',
    'guest_name', g.name, 'at', v_now);
end;
$$;

-- 4. Official raffle pool: freeze at raffle_locked_at once set.
create or replace view public.raffle_pool with (security_invoker = true) as
select g.id, g.name, g.guest_no
from public.guests g
cross join public.settings s
where s.id = 1
  and g.checked_in_at is not null
  and not g.voided
  and (s.raffle_locked_at is null or g.checked_in_at <= s.raffle_locked_at)
  and not exists (
    select 1 from public.winners w
    where w.guest_id = g.id
      and not (w.voided and w.return_to_pool)
  )
order by g.name;

-- 5. Post-lock checked-in guests (excluded from the official raffle pool).
create or replace view public.raffle_late_pool with (security_invoker = true) as
select g.id, g.name, g.guest_no, g.created_at, g.checked_in_at
from public.guests g
cross join public.settings s
where s.id = 1
  and s.raffle_locked_at is not null
  and g.checked_in_at is not null
  and g.checked_in_at > s.raffle_locked_at
  and not g.voided
  and not exists (
    select 1 from public.winners w
    where w.guest_id = g.id
      and not (w.voided and w.return_to_pool)
  )
order by g.guest_no;

grant select on public.raffle_late_pool to authenticated;

-- 6. Expose station enabled flags in get_public_settings() for pass, scanner, and staff UIs.
create or replace function public.get_public_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event_name', event_name,
    'event_date', event_date,
    'venue', venue,
    'timezone', timezone,
    'notice_text', notice_text,
    'registration_open',
      registration_open and (registration_closes_at is null or now() < registration_closes_at),
    'registration_closes_at', registration_closes_at,
    'cocktail_enabled', cocktail_enabled,
    'bundle_enabled', bundle_enabled
  )
  from public.settings where id = 1;
$$;
