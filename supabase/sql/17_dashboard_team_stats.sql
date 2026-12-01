-- Dashboard winner count and retired-team filtering.
-- Run after 16_raffle_pool_guest_numbers.sql. Safe to re-run.

-- Winners tile: exclude active wins whose guest was later voided.
create or replace function public.dashboard_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_authorized' using errcode = '42501'; end if;

  return (
    select jsonb_build_object(
      'registered', count(*),
      'eligible', count(*) filter (where g.checked_in_at is not null and not g.voided),
      'not_checked_in', count(*) filter (where g.checked_in_at is null and not g.voided),
      'voided', count(*) filter (where g.voided),
      'cocktail_claimed', (
        select count(*) from public.claims c join public.guests gg on gg.id = c.guest_id
        where c.station = 'cocktail' and not gg.voided
      ),
      'bundle_claimed', (
        select count(*) from public.claims c join public.guests gg on gg.id = c.guest_id
        where c.station = 'bundle' and not gg.voided
      ),
      'winners', (
        select count(*) from public.winners w join public.guests gg on gg.id = w.guest_id
        where not w.voided and not gg.voided
      )
    )
    from public.guests g
  );
end;
$$;

-- Retired teams stay visible only while they still have registered guests.
create or replace function public.team_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(r) order by r.site_order, r.sort_order)
    from (
      select
        t.id,
        t.name,
        t.site,
        case when t.site = 'Toledo' then 1 else 2 end as site_order,
        t.sort_order,
        count(g.id) as registered,
        count(g.id) filter (where g.checked_in_at is not null and not g.voided) as eligible,
        count(g.id) filter (where not g.voided and exists (
          select 1 from public.claims c where c.guest_id = g.id and c.station = 'cocktail')) as cocktail_claimed,
        count(g.id) filter (where not g.voided and exists (
          select 1 from public.claims c where c.guest_id = g.id and c.station = 'bundle')) as bundle_claimed
      from public.teams t
      left join public.guests g on g.team_id = t.id
      group by t.id
      having bool_or(t.active) or count(g.id) > 0

      union all

      select
        null::uuid,
        'Unassigned'::text,
        'Unassigned'::text,
        3,
        999,
        count(g.id),
        count(g.id) filter (where g.checked_in_at is not null and not g.voided),
        count(g.id) filter (where not g.voided and exists (
          select 1 from public.claims c where c.guest_id = g.id and c.station = 'cocktail')),
        count(g.id) filter (where not g.voided and exists (
          select 1 from public.claims c where c.guest_id = g.id and c.station = 'bundle'))
      from public.guests g
      where g.team_id is null
      having count(g.id) > 0
    ) r
  ), '[]'::jsonb);
end;
$$;

grant execute on function public.dashboard_stats() to authenticated;
grant execute on function public.team_stats() to authenticated;
