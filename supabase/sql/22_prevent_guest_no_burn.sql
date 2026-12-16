-- Prevent guest_no_seq burn on duplicate-name registration attempts
-- Run after 21_lock_pool_and_public_stations.sql. Safe to re-run.

create or replace function public.register_guest_internal(
  p_name text,
  p_team_id uuid,
  p_request_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  s public.settings;
  t public.teams;
  g public.guests;
  v_name text;
  v_norm text;
  v_token text;
  v_code text;
  v_id uuid;
  v_no int;
  v_tries int := 0;
begin
  v_name := btrim(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  v_norm := public.normalize_name(v_name);

  -- Replay: same request id and name returns the pass created by the first attempt.
  -- Checked before registration_open so a retry still works after the cutoff.
  if p_request_id is not null then
    select * into g from public.guests
    where request_id = p_request_id and name_normalized = v_norm;

    if found then
      select * into t from public.teams where id = g.team_id;
      return jsonb_build_object('ok', true, 'name', g.name, 'token', g.token,
        'backup_code', g.backup_code, 'team', t.name, 'site', t.site, 'replay', true);
    end if;
  end if;

  -- Serialize same-name attempts and re-check replay before cutoff/team checks.
  perform pg_advisory_xact_lock(hashtext(v_norm));

  if p_request_id is not null then
    select * into g from public.guests
    where request_id = p_request_id and name_normalized = v_norm;

    if found then
      select * into t from public.teams where id = g.team_id;
      return jsonb_build_object('ok', true, 'name', g.name, 'token', g.token,
        'backup_code', g.backup_code, 'team', t.name, 'site', t.site, 'replay', true);
    end if;
  end if;

  select * into s from public.settings where id = 1;

  if not (s.registration_open and (s.registration_closes_at is null or now() < s.registration_closes_at)) then
    return jsonb_build_object('ok', false, 'code', 'registration_closed', 'message', 'Registration is closed.');
  end if;

  if char_length(v_name) < 3
     or char_length(v_name) > 80
     or v_name !~ '^[A-Za-zÀ-ÖØ-öø-ÿ .''-]+$'
     or v_name !~ '[A-Za-zÀ-ÖØ-öø-ÿ]' then
    return jsonb_build_object('ok', false, 'code', 'invalid_name',
      'message', 'Enter your full name (3-80 letters, spaces, . - '' allowed).');
  end if;

  select * into t from public.teams where id = p_team_id and active;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_team', 'message', 'Select your team.');
  end if;

  if exists (select 1 from public.guests where name_normalized = v_norm) then
    return jsonb_build_object('ok', false, 'code', 'name_exists',
      'message', 'This name is already registered. Lost your QR? Go to the help desk.');
  end if;

  v_no := nextval('public.guest_no_seq')::int;

  loop
    v_token := public.generate_token();
    v_code := public.generate_backup_code();
    begin
      insert into public.guests (name, name_normalized, token, backup_code, team_id, request_id, guest_no)
      values (v_name, v_norm, v_token, v_code, t.id, p_request_id, v_no)
      returning id into v_id;
      exit;
    exception when unique_violation then
      if p_request_id is not null then
        select * into g from public.guests
        where request_id = p_request_id and name_normalized = v_norm;
        if found then
          select * into t from public.teams where id = g.team_id;
          return jsonb_build_object('ok', true, 'name', g.name, 'token', g.token,
            'backup_code', g.backup_code, 'team', t.name, 'site', t.site, 'replay', true);
        end if;
      end if;

      if exists (select 1 from public.guests where name_normalized = v_norm) then
        return jsonb_build_object('ok', false, 'code', 'name_exists',
          'message', 'This name is already registered. Lost your QR? Go to the help desk.');
      end if;
      v_tries := v_tries + 1;
      if v_tries > 5 then
        raise;
      end if;
    end;
  end loop;

  perform public.write_log('register', v_id, v_name, null, null, 'success',
    jsonb_build_object('team', t.name, 'site', t.site));

  return jsonb_build_object('ok', true, 'name', v_name, 'token', v_token,
    'backup_code', v_code, 'team', t.name, 'site', t.site);
end;
$$;

revoke all on function public.register_guest_internal(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.register_guest_internal(text, uuid, uuid) to service_role;

create or replace function public.admin_register_guest(p_name text, p_team_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  t public.teams;
  v_name text;
  v_norm text;
  v_token text;
  v_code text;
  v_id uuid;
  v_no int;
  v_tries int := 0;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  v_name := btrim(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'));

  if char_length(v_name) < 3
     or char_length(v_name) > 80
     or v_name !~ '^[A-Za-zÀ-ÖØ-öø-ÿ .''-]+$'
     or v_name !~ '[A-Za-zÀ-ÖØ-öø-ÿ]' then
    return jsonb_build_object('ok', false, 'code', 'invalid_name',
      'message', 'Enter the guest''s full name (3-80 letters, spaces, . - '' allowed).');
  end if;

  select * into t from public.teams where id = p_team_id and active;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_team',
      'message', 'That team is no longer active. Select another team.');
  end if;

  v_norm := public.normalize_name(v_name);

  -- Serialize same-name attempts and check before consuming guest_no_seq.
  perform pg_advisory_xact_lock(hashtext(v_norm));

  if exists (select 1 from public.guests where name_normalized = v_norm) then
    return jsonb_build_object('ok', false, 'code', 'name_exists',
      'message', 'That name is already registered. Search the guest list; use Rename if it is misspelled.');
  end if;

  v_no := nextval('public.guest_no_seq')::int;

  loop
    v_token := public.generate_token();
    v_code := public.generate_backup_code();
    begin
      insert into public.guests (name, name_normalized, token, backup_code, team_id, guest_no)
      values (v_name, v_norm, v_token, v_code, t.id, v_no)
      returning id into v_id;
      exit;
    exception when unique_violation then
      if exists (select 1 from public.guests where name_normalized = v_norm) then
        return jsonb_build_object('ok', false, 'code', 'name_exists',
          'message', 'That name is already registered. Search the guest list; use Rename if it is misspelled.');
      end if;
      v_tries := v_tries + 1;
      if v_tries > 5 then
        raise;
      end if;
    end;
  end loop;

  perform public.write_log('register', v_id, v_name, null, 'manual', 'success',
    jsonb_build_object('team', t.name, 'site', t.site));

  return jsonb_build_object('ok', true, 'name', v_name, 'guest_no', v_no,
    'team', t.name, 'site', t.site);
end;
$$;

revoke all on function public.admin_register_guest(text, uuid) from public, anon, authenticated;
grant execute on function public.admin_register_guest(text, uuid) to authenticated;

-- Serialize rename_guest with the same normalized-name advisory lock used by registration.
create or replace function public.rename_guest(p_guest_id uuid, p_name text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  g public.guests;
  v_name text;
  v_norm text;
  v_old text;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then raise exception 'not_authorized' using errcode = '42501'; end if;
  if v_reason = '' then
    return jsonb_build_object('ok', false, 'code', 'reason_required', 'message', 'Reason is required.');
  end if;

  v_name := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_norm := public.normalize_name(v_name);

  if char_length(v_name) < 3
     or char_length(v_name) > 80
     or v_name !~ '^[A-Za-zÀ-ÖØ-öø-ÿ .''-]+$'
     or v_name !~ '[A-Za-zÀ-ÖØ-öø-ÿ]' then
    return jsonb_build_object('ok', false, 'code', 'invalid_name',
      'message', 'Enter the full name (3-80 letters, spaces, . - '' allowed).');
  end if;

  perform pg_advisory_xact_lock(hashtext(v_norm));

  select * into g from public.guests where id = p_guest_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Guest not found.');
  end if;

  if g.name = v_name then
    return jsonb_build_object('ok', false, 'code', 'same_name', 'message', 'The name is unchanged.');
  end if;

  if exists (
    select 1 from public.guests
    where name_normalized = v_norm and id <> g.id
  ) then
    return jsonb_build_object('ok', false, 'code', 'name_exists',
      'message', 'Another guest already has that name. Rename or void that guest first.');
  end if;

  v_old := g.name;

  update public.guests
  set name = v_name, name_normalized = v_norm
  where id = g.id;

  perform public.write_log('rename_guest', g.id, v_name, null, 'manual', 'success',
    jsonb_build_object('old_name', v_old, 'new_name', v_name, 'reason', v_reason));

  return jsonb_build_object('ok', true);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'name_exists',
      'message', 'Another guest already has that name. Rename or void that guest first.');
end;
$$;

revoke all on function public.rename_guest(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rename_guest(uuid, text, text) to authenticated;
