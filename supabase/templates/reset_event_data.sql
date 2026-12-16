-- ============================================================================
-- KJBA Pass - pre-handover data reset (OWNER ONLY)
-- ============================================================================
-- Clears all guests, claims, winners, and activity logs, resets guest numbers
-- to 1, and returns the event switches to a clean pre-event state.
-- Keeps staff, teams, and the event name/date/venue.
--
-- This is destructive and is NOT part of the SQL run order.
-- Never run it after real guest data exists.
--
-- 1. Run the PREVIEW section alone and confirm the counts are test data.
-- 2. Export the four tables as CSV or take a Supabase backup.
-- 3. Run the RESET section during downtime. Change COMMIT to ROLLBACK for a
--    dry run; the sequence restart rolls back too.
-- 4. Run the VERIFY section, then sql/99_verify.sql.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. PREVIEW (read-only)
-- ----------------------------------------------------------------------------
select 'guests'        as item, count(*) as row_count from public.guests
union all select 'claims',        count(*) from public.claims
union all select 'winners',       count(*) from public.winners
union all select 'activity_logs', count(*) from public.activity_logs
union all select 'staff',         count(*) from public.staff
union all select 'teams',         count(*) from public.teams;

-- Optional: inspect a few rows before deleting.
-- select guest_no, name, created_at
-- from public.guests
-- order by created_at desc
-- limit 10;

-- STOP: confirm the preview before running the RESET section below.


-- ----------------------------------------------------------------------------
-- 2. RESET (transaction)
-- ----------------------------------------------------------------------------
begin;

-- All referencing tables must be in the same TRUNCATE. No CASCADE: if a new
-- foreign key is added later, this fails loudly instead of wiping it too.
-- TRUNCATE does not fire the row-level DELETE trigger on activity_logs, so the
-- append-only trigger stays installed for the app.
truncate table
  public.winners,
  public.claims,
  public.guests,
  public.activity_logs
restart identity;

-- ALTER SEQUENCE is transactional, unlike setval, so a rollback is safe.
alter sequence public.guest_no_seq restart with 1;

-- Clean pre-event switches. Event name/date/venue are left alone.
update public.settings
set registration_open      = false,
    registration_closes_at = null,
    checkin_open           = false,
    checkin_closes_at      = null,
    cocktail_enabled       = true,
    bundle_enabled         = true,
    raffle_locked          = false,
    raffle_locked_at       = null,
    updated_at             = now()
where id = 1;

-- Cosmetic: clear test "last active" timestamps. Staff rows are kept.
-- Remove this statement if you want to keep the timestamps.
update public.staff
set last_active_at = null;

commit;


-- ----------------------------------------------------------------------------
-- 3. VERIFY
-- If you dry-ran with ROLLBACK, these counts are unchanged.
-- ----------------------------------------------------------------------------
select 'guests'        as item, count(*) as row_count from public.guests
union all select 'claims',        count(*) from public.claims
union all select 'winners',       count(*) from public.winners
union all select 'activity_logs', count(*) from public.activity_logs
union all select 'staff',         count(*) from public.staff
union all select 'teams',         count(*) from public.teams;

-- last_value = 1 and is_called = false means the next guest is #01.
select last_value, is_called from public.guest_no_seq;

select registration_open, checkin_open, raffle_locked, raffle_locked_at,
       cocktail_enabled, bundle_enabled,
       registration_closes_at, checkin_closes_at
from public.settings
where id = 1;
