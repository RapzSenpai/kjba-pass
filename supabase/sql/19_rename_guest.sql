-- Admin rename for typo and squatted-name recovery.
-- Run after 18_activity_log_indexes.sql. Safe to re-run.
--
-- The guest keeps their guest_no, token, backup code, team, check-in, claims and
-- wins. Only the display name and its normalized key change, which frees the old
-- name for the real guest.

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

  -- Collapse whitespace first, then trim: btrim() alone only strips spaces, so a
  -- tab-prefixed short name ("\tAl") would otherwise survive as " Al".
  v_name := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_norm := public.normalize_name(v_name);

  if char_length(v_name) < 3
     or char_length(v_name) > 80
     or v_name !~ '^[A-Za-zÀ-ÖØ-öø-ÿ .''-]+$'
     or v_name !~ '[A-Za-zÀ-ÖØ-öø-ÿ]' then
    return jsonb_build_object('ok', false, 'code', 'invalid_name',
      'message', 'Enter the full name (3-80 letters, spaces, . - '' allowed).');
  end if;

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
