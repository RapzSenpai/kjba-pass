-- Raffle pool with guest numbers for the numbered copy list --------------------
-- Existing columns stay in place; guest_no is appended at the end.

create or replace view public.raffle_pool with (security_invoker = true) as
select g.id, g.name, g.guest_no
from public.guests g
where g.checked_in_at is not null
  and not g.voided
  and not exists (
    select 1 from public.winners w
    where w.guest_id = g.id
      and not (w.voided and w.return_to_pool)
  )
order by g.name;
