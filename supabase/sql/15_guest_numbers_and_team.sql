-- Guest numbers and the Utility Personnel team --------------------------------
-- Numbers are assigned once, at registration, and never reused. Existing
-- guests are numbered in registration order (created_at, then id as tiebreak).

alter table public.guests add column if not exists guest_no int;

-- Backfill only missing numbers. v_max keeps a re-run (or a partial state) from
-- colliding with numbers that already exist.
do $$
declare
  v_max int;
begin
  select coalesce(max(guest_no), 0) into v_max from public.guests;

  with ordered as (
    select id, row_number() over (order by created_at, id) as rn
    from public.guests
    where guest_no is null
  )
  update public.guests g
  set guest_no = (v_max + ordered.rn)::int
  from ordered
  where g.id = ordered.id;
end;
$$;

create sequence if not exists public.guest_no_seq;

alter table public.guests
  alter column guest_no set default nextval('public.guest_no_seq');

-- If the table is empty, is_called = false makes the first number 1.
select setval(
  'public.guest_no_seq',
  coalesce((select max(guest_no) from public.guests), 1),
  (select max(guest_no) is not null from public.guests)
);

alter table public.guests alter column guest_no set not null;

create unique index if not exists guests_guest_no_idx on public.guests (guest_no);

-- guest_overview is security_invoker, so the new column needs a column grant.
grant select (guest_no) on public.guests to authenticated;

-- Only the security definer registration function inserts guests.
revoke all on sequence public.guest_no_seq from public, anon, authenticated;

-- Admin guest list: new columns are added at the END (required by create or replace view).

create or replace view public.guest_overview with (security_invoker = true) as
select
  g.id,
  g.name,
  g.created_at,
  g.checked_in_at,
  g.checked_in_method,
  g.voided,
  g.void_reason,
  exists (select 1 from public.claims c where c.guest_id = g.id and c.station = 'cocktail') as cocktail_claimed,
  exists (select 1 from public.claims c where c.guest_id = g.id and c.station = 'bundle') as bundle_claimed,
  g.team_id,
  t.name as team,
  t.site as site,
  g.guest_no
from public.guests g
left join public.teams t on t.id = g.team_id;

-- Toledo team shown in the registration dropdown.
insert into public.teams (name, site, sort_order) values
  ('UTILITY PERSONNEL', 'Toledo', 22)
on conflict (name) do nothing;
