# KJBA Pass database

Everything runs by hand in the Supabase dashboard: **SQL Editor > paste the file > Run**. Do not use the Supabase CLI or migrations.

## Apply order

Run these once, in order:

| File | What it does |
|---|---|
| `sql/01_extensions.sql` | Enable `pgcrypto` in the `extensions` schema |
| `sql/02_tables.sql` | Core tables, indexes, append-only trigger on `activity_logs` |
| `sql/03_helpers.sql` | Role checks, name normalization, token and backup code, logging, guest resolve |
| `sql/04_views.sql` | `raffle_pool` and `guest_overview` |
| `sql/05_rls.sql` | Enable RLS and admin/staff policies |
| `sql/06_functions_public.sql` | Public settings, internal registration, guest pass |
| `sql/07_functions_staff.sql` | Check-in, station claim, guest search |
| `sql/08_functions_admin.sql` | Void, undo, raffle, dashboard, admin log |
| `sql/09_grants.sql` | Revoke defaults, grant only the intended execute and column access |
| `sql/10_seed.sql` | Insert the single settings row |
| `sql/11_staff_management.sql` | Revoke direct `update (active)` on staff |
| `sql/12_teams.sql` | Teams, sites, registration team requirement, per-team stats |
| `sql/13_audit_fixes.sql` | Idempotent registration, atomic winner, name/letter check, dashboard snapshot, audit gaps |
| `sql/14_event_name.sql` | Rename the event to "Safelinx Christmas Party" |
| `sql/15_guest_numbers_and_team.sql` | Guest numbers for admin lists and the Utility Personnel team |
| `sql/16_raffle_pool_guest_numbers.sql` | Add guest numbers to the raffle pool copy list |
| `sql/17_dashboard_team_stats.sql` | Exclude wins of voided guests; hide retired teams with no guests |
| `sql/18_activity_log_indexes.sql` | Index the activity-log filters and actor search |
| `sql/19_rename_guest.sql` | Admin rename RPC that keeps guest numbers and frees the old name |
| `sql/20_admin_register_guest.sql` | Admin-only registration for guests without a phone; ignores the public registration window |
| `sql/99_verify.sql` | Read-only checks after the files above; every row must say PASS (the only allowed SKIP is `team_stats_sums` until an active admin exists) |

Tick each row in `APPLIED.md` after running it.

**Before `13_audit_fixes.sql`:** run the read-only duplicate-active-winner check in its header. It must return zero rows. If it returns a row, the unique index fails and the whole file rolls back; resolve the duplicate manually first. The check never voids or deletes anything.

`13_audit_fixes.sql` changes the registration and dashboard contracts. Apply it, redeploy `register-guest` and `manage-staff`, then deploy the frontend. Reversing that order breaks registration and the dashboard.

**Before deploying the guest-number frontend:** run `15_guest_numbers_and_team.sql` and `16_raffle_pool_guest_numbers.sql`. The admin guest list, export and raffle copy list select `guest_no`; without them those pages fail.

**Before deploying this audit-fix frontend:** run `17_dashboard_team_stats.sql` and `19_rename_guest.sql`. The dashboard counts and the Rename Guest action depend on them. `18_activity_log_indexes.sql` is performance-only and can be run at the same time.

**Before deploying the manual-registration UI:** run `20_admin_register_guest.sql`. The **Register guest** button on `/admin/guests` calls it. No Edge Function change is needed.

**Optional:** redeploy `manage-staff` to surface its new "audit log could not be written" warning. The frontend works with the old function; the field is optional.

When a new function is added later, run its `grant execute` line in a new numbered SQL file. Never edit a file that has already been applied.

## Known limits

- Guest numbers are unique and never reused, but gaps are normal: a failed insert or duplicate-name retry can consume a number. Gaps are accepted (owner decision, 1 Dec 2026); gapless numbering is not a requirement.
- Do not re-run `15_guest_numbers_and_team.sql` once guests exist. Its `setval` can lower `guest_no_seq` below numbers already assigned, so the next registration either collides with the existing row (unique index failure) or, if that guest was deleted, silently reuses their number. Reapplying that file is not a supported recovery path.
- Manual registration still enforces unique names. If the guest already registered online, search the guest list and use Rename for a misspelling instead of creating a duplicate. No pass is shown for this guest, so staff must use Find Guest by name.
- Guest export and the raffle copy list page through Supabase's Max Rows setting. Before an export, close public registration and make sure nobody uses **Register guest**; then compare the CSV row count (minus the header) with the guest-list total on `/admin/guests` under the same filters (unfiltered for **Export all**). The dashboard's Registered tile counts only active, non-voided guests and ignores filters.
- Guest export is not a single database snapshot: it reads batches by id cursor, so a guest registered during the export can be missed. Run it only after registration closes. The row-count comparison is a partial safeguard: a registration and a void between reads can leave the total unchanged while a row is missed. A server-side single-snapshot export is deliberately deferred; build it before relying on exports while registration is open or above the project's Max Rows limit.
- Raffle eligibility is checked when names are copied, and the list is read in pages by `guest_no`. Above the project's Max Rows limit (1000) that is not a single snapshot, so a win, void or check-in between pages can make the copied list inconsistent; the pool is one request at event size. A server-side single-snapshot raffle export is deliberately deferred. Re-copy after every win or void so the wheel matches the pool.
- There is no offline scan queue. The backup code is a fallback for a QR that will not scan, not for a lost connection: restore the network before using it.

## Tables

| Table | Purpose |
|---|---|
| `settings` | Single row: event info, registration and check-in windows, station switches |
| `staff` | Staff and admin accounts, role and station, active flag |
| `guests` | Registered guests, token, backup code, team, check-in, void |
| `teams` | Team names and their site (Toledo or Talisay) |
| `claims` | One row per guest per station (cocktail, bundle) |
| `winners` | Raffle winners log |
| `activity_logs` | Append-only audit trail |

Views: `raffle_pool` (eligible names for the wheel), `guest_overview` (admin guest list with claim flags, team, site, no secrets).

Functions: `get_teams()` feeds the registration dropdown; `team_stats()` feeds the dashboard's per-team counts. Both are granted explicitly in `12_teams.sql`. `admin_register_guest()` backs the **Register guest** dialog on `/admin/guests`; it is admin-only, granted in `20_admin_register_guest.sql`, and writes a `register` log with method `manual`.

## Auth setup

1. Authentication settings: turn **off** public sign-ups. There is no guest login.
2. Create the admin user in **Authentication > Users > Add user** and auto-confirm it.
3. Copy that user's UUID into `templates/create_admin.sql`, replace the placeholder values, and run it once.
4. Create each staff user the same way and run `templates/add_staff.sql` with their UUID, name, and station (`entrance`, `cocktail`, or `bundle`).
5. `templates/dummy_guests.sql` inserts 400 test guests for load verification, with cleanup statements included. Run it only on a staging project: deleted dummy rows still consume guest numbers.

The templates are **not** part of the run order. They are run once per person or as needed for testing.

## Pre-handover reset (owner only)

`templates/reset_event_data.sql` clears all guests, claims, winners, and activity logs; resets guest numbers to 1; and returns the event switches to a clean pre-event state. It keeps staff, teams, and the event name/date/venue.

1. Select and run only the read-only preview at the top; confirm the counts are test data.
2. Export the four tables as CSV or take a Supabase backup.
3. Select and run the reset during downtime, then the verification queries.
4. Run `sql/99_verify.sql`; every row must still say PASS.

This is destructive and is **not** part of the run order. Never run it after real guest data exists. `activity_logs` is normally append-only; the script uses `TRUNCATE` as the documented owner-only exception, and the trigger stays installed. The next guest after a reset is `#01`.

## Acceptance checks

- `sql/99_verify.sql` returns PASS on every row.
- `select public.get_public_settings();` returns the event data.
- `set local role anon; select * from public.guests;` fails (roll back afterwards).
- `select token from public.guests;` as `authenticated` fails.

## Edge Functions

### `register-guest`

Paste `supabase/functions/register-guest/index.ts` into the Supabase dashboard **Edge Functions** editor, name it exactly `register-guest`. Keep JWT verification **on**. The client calls it with `supabase.functions.invoke`.

Secrets to set in the dashboard:

- `TURNSTILE_SECRET_KEY`
- `ALLOWED_ORIGIN` (the Vercel domain, no trailing slash; comma-separated for local dev, e.g. `https://your-app.vercel.app,http://localhost:5173`)

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically. Never put the service role key in frontend code or in a file committed to git.

Written in Phase 3.

### `manage-staff`

Paste `supabase/functions/manage-staff/index.ts` into the Supabase dashboard **Edge Functions** editor, name it exactly `manage-staff`. Keep JWT verification **on**.

**No new secrets needed.** It reuses `ALLOWED_ORIGIN` already set above. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically.

Supports three actions (POST body `{ action, ...fields }`):
- `create` — creates Auth user + staff row; on staff insert failure, deletes the orphan Auth user.
- `reset_password` — updates password for a `role = 'staff'` target only.
- `set_active` — toggles `staff.active` and bans/unbans the Auth user.

Admin rows and the caller's own row are protected. All actions are written to `activity_logs` directly (not via `write_log()`). If that insert fails, the response includes `audit_logged: false` and the admin UI shows a warning; the account change still succeeds. Redeploy this function to get that signal.

The first admin account is still created via `templates/create_admin.sql`. See **Auth setup** above.

Written in Phase 8.

## SQL run order (including Phase 8)

| File | What it does |
|---|---|
| `sql/01_extensions.sql` | Enable `pgcrypto` |
| `sql/02_tables.sql` | Tables, indexes, append-only trigger |
| `sql/03_helpers.sql` | Role checks, token, logging helpers |
| `sql/04_views.sql` | `raffle_pool` and `guest_overview` |
| `sql/05_rls.sql` | RLS policies |
| `sql/06_functions_public.sql` | Public settings, registration, guest pass |
| `sql/07_functions_staff.sql` | Check-in, station claim, search |
| `sql/08_functions_admin.sql` | Void, undo, raffle, dashboard |
| `sql/09_grants.sql` | Revoke defaults, grant column/execute access |
| `sql/10_seed.sql` | Insert settings row |
| `sql/11_staff_management.sql` | Revoke direct `update (active)` on staff |
| `sql/12_teams.sql` | Teams, sites, registration team requirement, per-team stats |
| `sql/13_audit_fixes.sql` | Idempotent registration, atomic winner, name/letter check, dashboard snapshot, audit gaps |
| `sql/14_event_name.sql` | Rename the event to "Safelinx Christmas Party" |
| `sql/15_guest_numbers_and_team.sql` | Guest numbers for admin lists and the Utility Personnel team |
| `sql/16_raffle_pool_guest_numbers.sql` | Add guest numbers to the raffle pool copy list |
| `sql/17_dashboard_team_stats.sql` | Exclude wins of voided guests; hide retired teams with no guests |
| `sql/18_activity_log_indexes.sql` | Index the activity-log filters and actor search |
| `sql/19_rename_guest.sql` | Admin rename RPC that keeps guest numbers and frees the old name |
| `sql/20_admin_register_guest.sql` | Admin-only registration for guests without a phone; ignores the public registration window |
| `sql/99_verify.sql` | Read-only PASS/FAIL checks |
