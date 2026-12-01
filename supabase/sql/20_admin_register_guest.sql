-- Admin manual registration for guests without a phone -----------------------
-- Run after 19_rename_guest.sql. Safe to re-run.
--
-- A phone-less guest is never shown a pass. Staff find them by name under Find Guest and
-- act on the result. This deliberately ignores the public registration window:
-- on event day the public form is closed but the help desk still registers
-- walk-ins. The token and backup code are still generated because the columns
-- are required; they are never shown to the guest.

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

  loop
    v_token := public.generate_token();
    v_code := public.generate_backup_code();
    begin
      insert into public.guests (name, name_normalized, token, backup_code, team_id)
      values (v_name, v_norm, v_token, v_code, t.id)
      returning id, guest_no into v_id, v_no;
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
