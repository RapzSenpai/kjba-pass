# KJBA Pass — Final Audit

**Date:** 27 Nov 2026
**Target:** Safelinx Christmas Party, 19 Dec 2026, ~300+ guests
**Mode:** Read-only audit. No application code, SQL, config, or data was changed. The only artifacts produced were the gitignored `dist/` folder (from `npm run build`) and this report file.

**Method:** full source read-through (frontend, SQL, RLS, Edge Functions, docs) plus `tsc --noEmit`, `oxlint`, `npm run build`, and bundle inspection.

**Hard limit:** no `supabase` CLI, `psql`, `docker`, or `deno` on this machine, and no database credentials (env files are off-limits), so **no SQL, RPC, RLS or Edge Function was executed**. Everything DB-side below is static review of the SQL text. There is also **no test suite in this repo** (0 test files, no `test` script).

**Status note (30 Nov 2026):** everything below records the 27 Nov 2026 audit and is left as written. Findings since addressed in code: **G-3** (export pages until an empty batch and compares the fetched rows against the query count), **G-5** (the search field now follows the URL, including Back and dashboard links), **G-6** (migration `19_rename_guest.sql` adds an admin rename RPC that frees a squatted name, and `20_admin_register_guest.sql` adds manual help-desk registration; 17–20 are written but **not yet applied**; SE-1's number-consumption and name-squatting exposure remains), **R-1** (the raffle pool and winners now page with keyset pagination), **R-3** (the copy toast reports the freshly fetched count), **S-3** (the create/reset credential panel now shows an inline warning when the audit row failed — the write itself is still best-effort), **SC-2** (voided guests' action button is disabled), **ST-1** (settings save sends the loaded `updated_at` and reports a conflict instead of overwriting). Deployment state in §11 has moved: `supabase/APPLIED.md` now records `01`–`16` applied, with `17`–`20` and `99` pending.

---

## Summary

| Status | Count | Meaning |
|---|---:|---|
| **PASS** | 28 | Verified by code/build inspection |
| **WARNING** | 35 | Works, but a real risk or limitation |
| **FAIL** | 0 | No confirmed break found in the code I could inspect |
| **NOT VERIFIED** | 11 | Needs a live database, staging project, or real devices |

The design is genuinely solid: every concurrency invariant (double check-in, double claim, duplicate winner, duplicate guest number) is enforced **in Postgres**, not in React. The risk is not the code — it's that very little of it has been *run*, and the applied-migration state is unknown.

---

## 1. Dashboard

**PASS — statistics and progress bars are internally consistent.**
`dashboard_stats()` partitions the guest table exactly: `eligible` (checked in, not voided) + `not_checked_in` (not checked in, not voided) + `voided` = `registered`. Claim counts exclude voided guests, and `team_stats()` uses the same definitions, so per-team rows sum to the overall numbers — `99_verify.sql` (`team_stats_sums`) asserts this. Progress percentages clamp at 100 and `max` is guarded against 0 (`dashboard-page.tsx`, `ProgressBar`).

**PASS — one request per poll, visible-only.** `dashboard_snapshot()` returns stats + teams + 30 recent logs in a single RPC; `refetchInterval` returns `false` when the tab is hidden.

**WARNING D-1 — dead cache invalidation.** Guests/raffle pages call `invalidateQueries({ queryKey: ['dashboard_stats'] })`, but the dashboard's key is `['dashboard_snapshot']`. Harmless only because of the 5 s poll; it will mislead anyone who later removes polling. *Fix:* rename the key or invalidate the real one.

**WARNING D-2 — "Live · updates every 5s" is always shown**, including when the snapshot query is failing or polling is paused (hidden tab). *Fix:* derive the label from `snapshot.isError`/`isFetching`.

**WARNING D-3 — `winners` counts active wins of guests who were later voided.** `dashboard_stats()` counts `winners where not voided` with no join to `guests.voided`. Rare, but the "Winners" tile can exceed the number of winners still in the pool.

**NOT VERIFIED:** displayed numbers vs actual rows; behaviour with multiple admins polling; statement-timeout headroom.

## 2. Teams and team statistics

**PASS — real data, no hardcoding.** `team_stats()` groups `guests` by `team_id` from `teams`, adds an `Unassigned` bucket with `having count(g.id) > 0`, and orders by site then `sort_order`. Adding a team to `teams` (or via a future admin screen) flows through automatically — nothing in the frontend hardcodes the 24 team names.

**PASS — dashboard degradation is graceful.** Empty teams are collapsed behind a "N teams have no registrations yet" toggle; the guests page disables site filtering/export and shows a retry if `team_stats` fails.

**WARNING T-1 — inactive teams still appear.** `team_stats()` does not filter `t.active`, so a retired team keeps showing a row. *Fix:* `where t.active or count(g.id) > 0`.

**WARNING T-2 — dropdown counts can look wrong.** Team options show `registered` (all guests, including voided) while the list honours status/claim filters. Cosmetically confusing during the event.

**NOT VERIFIED:** refresh behaviour under real registrations. Dashboard refreshes every 5 s; the guests list only refetches on window focus or after an action — an admin watching the list will not see staff check-ins appear live.

## 3. Guest management

**PASS — table, pagination, filtering.** 50/page with `count: 'exact'`, filters carried in the URL (shareable, back-button safe), page auto-clamped when totals shrink, `placeholderData` avoids flicker.

**PASS — guest numbers are structurally unique.** `guests.guest_no` gets `unique` index `guests_guest_no_idx`, defaulted from `public.guest_no_seq`; existing rows are backfilled in `created_at, id` order. Voiding never clears or reassigns a number.

**WARNING G-1 — numbers will have gaps, by design.** `guest_no` defaults to `nextval('public.guest_no_seq')` at insert time, so a failed insert or duplicate-name retry consumes a number (e.g. the retry loop in `register_guest_internal`, or the `request_id` race path) and numbering is not contiguous: `…12, 13, 15…`. Numbers are unique and never reused: the sequence is never reset and the number is never recomputed from `max(guest_no)`, so deleting or voiding the highest-numbered guest cannot free or reuse its number. Gaps are the accepted trade-off and are documented in `supabase/README.md`. The requirement is uniqueness and never-reuse, **not contiguity**, so a gap is not an audit failure and a gapless run is not a pass criterion. **Owner decision (1 Dec 2026): gaps are accepted and contiguity is not required.** One caveat: re-running `15_guest_numbers_and_team.sql` once guests exist can lower the sequence, so the next registration either collides with an existing number or silently reuses a deleted guest's number; that reapplication is unsupported and documented in `supabase/README.md`. Do not replace the sequence with `max(guest_no) + 1`; that reintroduces reuse.

**WARNING G-2 — the page now hard-depends on migration 15.** `GUEST_COLUMNS` selects `guest_no` from `guest_overview`; without `15_guest_numbers_and_team.sql` PostgREST returns a 400 and guest management + export are completely dead. `README.md` warns about `13`'s contract changes but not this one.

**RESOLVED G-3 — export no longer truncates silently.** `collectGuests` pages by `id` cursor in batches of `EXPORT_PAGE_SIZE` (1000) and stops only on an **empty** page, so a project **Max Rows** setting below 1000 no longer ends the loop early. It then re-reads `count` with the same filters and aborts the download with an error if fewer rows were fetched than expected. The count is a partial check only: a row entering and another leaving the filtered set between reads can keep the total equal while a row is missed (see G-4).

**WARNING G-4 — mid-export changes.** The export is not a single database snapshot: it reads batches by `id` cursor, so a guest created during the export can land "before" the cursor and be missed. The same applies to any change that alters membership of the filtered set while the export runs — check-ins and undo-check-in, voids and restores, cocktail/Bundle claims when those filters are active, team reassignment, and renames that change a `q` match. Practical rule: either export from a period when nothing can change (turn off **Registration Open**, and pause check-in, void/restore, claims, renames and team changes), or accept that the CSV may mix rows from different moments. Then compare the CSV row count (minus the header) with the guest-list total on `/admin/guests` using the **same filters** — the unfiltered total for **Export all (CSV)**. Do not compare against the dashboard's Registered tile, which excludes voided guests and ignores filters. A matching count shows the export was not truncated at its boundaries; it does not prove the rows are the correct guests, because a row entering and another leaving between reads can keep the total equal.

**WARNING G-5 — search box is uncontrolled** (`defaultValue={query}`), so navigating from a dashboard team link (or using Back) changes the filter without updating the text field. *Fix:* key the input on `query`.

**WARNING G-6 — a name is locked forever, even after voiding.** `name_normalized` is `unique` on the table, `restore/void` never clear it, and there is no rename RPC or `update` grant on `guests.name`. One typo, one practical joke, or one person pre-registering a colleague permanently blocks the real guest, whose only remedy is SQL in the dashboard. This is the most likely *human* failure on event day. *Fix:* add an admin `rename_guest` RPC (and/or make the unique index apply to non-voided rows only).

**NOT VERIFIED:** exported row count and contents against the database; export above 1000 rows; `URL.revokeObjectURL` immediately after `click()` on iOS Safari (may cancel the download on some versions).

## 4. Staff management

**PASS — creation path is sound.** `manage-staff` verifies the caller's JWT with the service role, requires an active admin row, hard-codes `role: 'staff'` (never from the request), validates name/email/station/password (10–72), and deletes the orphan Auth user if the staff insert fails. Credentials are shown once.

**PASS — least privilege holds.** Admins can update only `full_name, station` (and `active` via the Edge Function; `11_staff_management.sql` revokes direct `update (active)`). `role` is not updatable at all. Staff can read only their own row (`staff_self_select`) and cannot execute any admin RPC.

**PASS — deactivation is enforced server-side.** `is_active_staff()`, `is_admin()`, and `can_act_at()` all re-read `staff.active` on every call, so a banned-but-still-logged-in device loses access immediately, not at token expiry.

**WARNING S-1 — accepted risk still open.** Two admin tabs toggling the same staff member can desynchronise `staff.active` and the Auth ban (documented as accepted in `docs/audit/report.md`). I confirmed nothing has changed there.

**WARNING S-2 — `ALLOWED_ORIGIN` is a single point of failure.** Both Edge Functions 403 any request whose `Origin` is not in that comma-separated list. A new Vercel preview domain, a `www.` variant, or an unlisted phone URL makes every staff action fail, and the frontend maps `forbidden` to the generic "Something went wrong."

**WARNING S-3 — staff actions can lose their audit row silently.** `manage-staff` only `console.error`s a failed `activity_logs` insert (F-09, still partial).

**WARNING S-4 — closing the Add-staff dialog after creation (ESC, backdrop) loses the password** with no second chance except a reset.

**NOT VERIFIED:** create / reset / deactivate end-to-end; behaviour when an Auth user already exists without a staff row (the UI tells the admin to clean up manually in Supabase); whether existing staff are untouched by a new creation.

## 5. Raffle management

**PASS — pool definition is correct.** `raffle_pool` = checked in AND not voided AND no active winner, *except* winners voided with `return_to_pool = true`, who correctly re-enter.

**PASS — numbering, copying and downloading are identical.** Both actions call the same `fetchPool()` and the same `numberedNames()` (`raffle-page.tsx`), which sorts by `guest_no` ascending and formats `NN Name`, one per line (`\n` for clipboard, `\r\n` for the file). Same entries, same quantity, same order — provided the eligible pool did not change between the two fetches: each action calls `fetchPool()` independently, so a copy followed later by a download is not a shared snapshot (see the raffle snapshot limit in `supabase/README.md`). Numbers are the guest numbers, not row positions.

**PASS — no duplicate winners.** `winners_one_active_idx` (partial unique on `guest_id where not voided`) plus `select … for update` on the guest plus `on conflict … do nothing` makes a second active win impossible, even from two admin tabs. Voiding with "return to pool" unchecked keeps an absent winner out of the pool.

**PASS — pool lock** blocks check-in for everyone (including admins, by design), is logged, and is surfaced on the raffle page.

**WARNING R-1 — the pool is fetched unbounded.** `raffle_pool` and `winners` have no `.range()`; above the project's Max Rows (1000 default) the copy/download list silently truncates — the single most important list in the raffle. Fine at 300, dangerous if the event grows. *Fix:* page through, or assert `poolCount === entries.length` before copying.

**WARNING R-2 — the Add-winner picker shows names only**, not the new guest numbers. Among ~300 entries, the operator cannot use the numbering you just added, and must match by eye against the wheel result.

**WARNING R-3 — the on-screen pool count is up to 5 s stale** relative to the freshly fetched copy, so the toast can say a different number than the tile.

**NOT VERIFIED:** an actual draw → void → redraw cycle (correctly out of scope for production; needs a throwaway project).

## 6. Settings

**PASS — correct storage and permissions.** Single row (`check (id = 1)`), admin-only `select`/`update` via RLS, all writes logged via `log_admin_action`. `get_public_settings()` recomputes `registration_open` against the cutoff so a stale flag cannot reopen registration.

**PASS — timezone handling.** `toManilaInput`/`fromManilaInput` convert to/from `+08:00` (no DST in PH), `event_date` is anchored to Manila midnight before formatting, and past cutoffs are flagged inline.

**PASS — settings are enforced where they matter.** `cocktail_enabled`/`bundle_enabled` are checked inside `claim_station`, `checkin_open`/`checkin_closes_at` inside `check_in_guest`, `raffle_locked` in check-in.

**WARNING ST-1 — last write wins.** No optimistic concurrency and no `updated_at` trigger (the client sets it). Two admins editing at once silently overwrite each other, and any dashboard/SQL edit leaves a stale "Last saved".

**WARNING ST-2 — up to 60 s of stale public settings.** Guests with the registration page already open keep a 60 s `staleTime` on `get_public_settings`; after you flip "Registration open" they can still see "closed" until refocus/reload.

**NOT VERIFIED:** persistence across logout/login in a real browser (it is one row in a table — statically it persists).

## 7. Activity logs

**PASS — append-only and admin-only.** A `before update or delete` trigger raises on `activity_logs`; `authenticated` has only `select`, gated by an admin-only RLS policy; `anon` has nothing.

**PASS — content and coverage.** Every successful mutation attempts to write actor id, actor name/role, action, guest, station, method, result and a `details` JSONB, with a server timestamp; the write is best-effort and can fail (see L-1), so the trail is not guaranteed complete. Rejections are logged too (`not_found`, `voided`, `checkin_closed`, `pool_locked`, `station_disabled`, `already`), which is exactly what you want when a guest disputes a rejection.

**WARNING L-1 — logging is not durable.** Mutations commit before the log write; failures are silent for guest export and console-only in `manage-staff`. The trail can have holes with no admin signal (F-09, still partial).

**WARNING L-2 — the log page will get slower.** `count: 'exact'` on every page, plus filters on `action`, `result`, `station`, `actor_name` which have no indexes; only `created_at` is indexed. Fine at thousands of rows, a seq scan at 100k, and the table never shrinks by design. *Fix:* index the filtered columns, or drop the exact count for "Load more".

**WARNING L-3 — the actor filter is not escaped**, so typing `%` matches everyone.

**NOT VERIFIED:** volume behaviour; whether the log truly records the right actor for Edge-Function actions (the function writes `actor_id` itself, which looks correct).

## 8. Scan / Staff page

**PASS — scanner lifecycle.** `qr-scanner` is created once per mount, destroyed on unmount, torch availability detected with a `catch`, and permission failure shows "Camera could not start. Use Enter Code or Find Guest instead." QR payloads are reduced to the last path segment, so a full `/g/<token>` URL also scans.

**PASS — duplicate protection.** 3 s same-value dedupe plus a 2.5 s pause after each action, and the previous result is cleared before every RPC (F-10 fix confirmed in code).

**PASS — the four hard cases are handled by the database.** `already_checked_in` (conditional UPDATE), `already_claimed` (`unique (guest_id, station)`), `voided`, `not_checked_in` — each returns a distinct code and the UI renders green/amber/red from it. Two phones scanning the same QR at the same instant produce exactly one success; the loser gets "Already checked in" with the original timestamp. This is the strongest part of the system.

**PASS — authorisation is not UI-only.** `can_act_at(station)` rejects a cocktail staff calling `check_in_guest` or a bundle staff calling `claim_station` even from devtools; only admins may pick a station.

**WARNING SC-1 — all RPC failures look identical.** Expired session, 401/403, wrong station and a dead network all produce "Connection problem. Check the network and try again." At the door, that sends staff to debug the wrong thing.

**WARNING SC-2 — voided guests appear in search with an enabled action**, guaranteeing a pointless rejection round trip. Disable the button when `guest.voided`.

**WARNING SC-3 — no offline buffer, including the backup-code fallback.** Every scan and every manually typed backup code is a live RPC (`check_in_guest` / `claim_station`); the backup code covers a lost or unreadable QR, not a lost connection. A venue Wi-Fi dropout stops the queue. That is an acceptable design, but it needs an operational answer (2–3 entrance tills on separate connections, plus a written plan for a full outage).

**NOT VERIFIED:** real iOS/Android camera behaviour, permission-denied flow, torch, and genuine multi-device simultaneous scanning.

## 9. Performance and concurrent users

**PASS (static) — no per-row fetch loops.** Guests: 1 request per page (+1 `team_stats` per 60 s). Dashboard: 1 RPC per 5 s. Raffle: 3 queries per 5 s. Scanner: 1 RPC per scan. No `.map()`-RPC patterns anywhere.

**PASS (static) — concurrency is enforced atomically** (see §8), not by UI debouncing.

**WARNING P-1 — the dashboard poll is the heaviest recurring query.** Each cycle does 4 filtered counts over `guests`, two claim counts with a join, a `group by` over guests with two correlated `exists`, and 30 log rows. Trivial at 300–1000 rows by estimate (an unmeasured guess — no database or load test ran), but it multiplies by every open admin tab for 6 hours.

**WARNING P-2 — the raffle page runs three pollers** (pool, winners, settings), and the pool fetch is unbounded.

**NOT VERIFIED — and this is the honest answer to the main question.** Nothing was load-tested. What depends on infrastructure, not code:

- Supabase **Free-tier compute + connection pool**: 30–40 simultaneously active devices is plausible but unmeasured; the pooler, not the SQL, is the likely bottleneck.
- **Max Rows = 1000** (default) — only caps the batch size of the paged reads (guest export, raffle pool and winners); those loops continue until an empty page, so a lowered value costs extra round trips rather than truncating the list (§G-3, §R-1).
- **Statement timeouts** (3 s anon / 8 s authenticated by default) — fine for these queries, unverified.
- **Auth rate limits** (~150 password sign-ins per 5 min per IP): 30 staff logging in from one venue NAT is fine; a mass re-login after a Wi-Fi drop is the risk.
- **Free projects pause on inactivity** — the runbook already warns about this.

## 10. Security and reliability

**PASS — the grant model is tight.** `anon` has no table or view grants; it can execute only `get_public_settings()`, `get_pass(text)` and `get_teams()`. `authenticated` cannot read `guests.token` or `backup_code` (column-level grants), cannot execute `write_log`, `resolve_guest`, `generate_token`, `generate_backup_code`, `normalize_name`, and cannot execute `register_guest_internal` (service role only). Every admin RPC re-checks `is_admin()`; every staff RPC re-checks `is_active_staff()`/`can_act_at()`.

**PASS — no secret leakage.** Service-role key appears only in docs and Edge Function code. I inspected the built chunks: the bundle contains the Supabase URL, a `sb_publishable_…` key and the Turnstile site key — no `service_role`, no JWT literals. `.env`/`.env.local` are untracked; `dist/` is ignored.

**PASS — `search_path` hijacking is mitigated.** All `security definer` bodies schema-qualify `public.*` despite `set search_path = public`, so a temp-table shadow attack has nothing to bind to.

**PASS — build and static checks are green today:** `npm run build` ✅ (671 ms, no chunk warnings now), `tsc -p tsconfig.app.json --noEmit` ✅ (no output), `oxlint` ✅ 0 errors / 3 warnings (react-hooks `setState` in effect, `watch()`, `button.tsx` fast-refresh).

**WARNING SE-1 — registration is Turnstile-only.** No per-IP limit; a scripted registration run consumes guest numbers and squats names (compounds G-6).

**WARNING SE-2 — no CSP** in `vercel.json` (it sets nosniff, frame-deny, referrer and `camera=(self)` only). Low risk, cheap win.

**WARNING SE-3 — `templates/create_admin.sql` and `add_staff.sql` contain real Auth user UUIDs**, and this repository is public. Not exploitable — they are identifiers, not credentials — but they are production data in a public repo.

**WARNING SE-4 — Turnstile verification checks only `success`**, not `hostname` or `action`.

**NOT VERIFIED:** RLS/grants **as actually applied**; Auth public sign-ups actually disabled; Edge Function JWT verification actually on; `ALLOWED_ORIGIN` contents; whether `guests.checked_in_by` ever holds a staff id for manual check-ins (it stores `auth.uid()`, which is correct by code).

---

## 11. Deployment state — the biggest open risk (NOT VERIFIED / High)

`supabase/APPLIED.md` says **"no" for every single SQL file**, including `01`. Either that is stale bookkeeping or the database does not have the schema — and nothing in the repo can tell me which.

This matters more now than in the previous audit: the current frontend **requires `15` and `16`**. Without them, `/admin/guests` and `/admin/raffle` fail outright (`column guest_no does not exist`), which takes out guest management, export, the raffle pool and the copy list.

Minimum action: run `supabase/sql/99_verify.sql` and require PASS on `guests_guest_no`, `raffle_pool_guest_no`, `register_guest_signatures`, `guests_request_id_index`, `winners_one_active_index`, `team_stats_sums`, plus the anon/token checks. Tick `APPLIED.md` honestly afterwards.

Also:

- **WARNING** — `README.md` warns "apply 13, redeploy functions, then frontend" but says nothing about **15/16 before this frontend**. Reversing that order breaks two admin pages.
- **WARNING** — `dummy_guests.sql` on the *event* project is not cleanly reversible for numbering: the 400 dummy rows consume `guest_no` 1–400 permanently (deleting them does not reset the sequence), so the real event would start at 401. Run it on a staging project.
- **WARNING** — `docs/EVENT_DAY.md` still describes "Copy Eligible Names", "Record winner" with a typed name, and "Export CSV" (F-15, open), and mentions neither guest numbers nor filtered export.
- **Nit** — `99_verify.sql` still says "Run after 01..13", and its `get_teams` check hard-codes exactly 24 teams; adding one team makes the verification script report FAIL.

---

## Honest assessment

**Is it ready for event day with hundreds of guests and multiple staff?**

**Conditionally yes for ~300–500 guests — the data-integrity core is ready; the deployment and operational shell is not yet proven.**

What is safe to stake on after reading every line that matters:

- Double check-ins, double claims, duplicate winners and duplicate guest numbers are **impossible by construction** in Postgres. This is the failure mode that actually ruins events, and it is closed.
- Permissions are correct on paper, with defence in depth (grant → RLS → in-function role check).
- The raffle list is now correctly numbered, sorted, and identical between copy and download.
- Dashboard and team numbers come from one consistent definition of "registered / eligible / claimed".

What cannot be claimed:

- That any of it works. **Nothing was executed against a database.** No RPC, no policy, no migration, no scan, no export was run. Every DB statement above is a reading of the SQL, not a result.
- That it survives 30 phones at once. No load test exists; there is **no automated test suite at all**. The free-tier connection pool, the 1,000-row API cap and the statement timeouts are unmeasured assumptions.
- That the database even has the latest schema — `APPLIED.md` says it does not.

**Before 19 Dec, in this order:**

1. Run `99_verify.sql`; apply whatever is missing (15 and 16 **before** deploying this frontend). Fix `APPLIED.md`.
2. On a staging project: `dummy_guests.sql` (400 guests), then register / check in / claim / export / draw / void, and confirm the exported CSV row count (minus the header) equals the guest-list total on `/admin/guests` under the same filters (unfiltered for **Export all**), not the dashboard's Registered tile.
3. Set and record the project's **Max Rows**; if it is below 1000, fix the export loop before relying on it.
4. Apply `19_rename_guest.sql` (written but still pending in `APPLIED.md`) and verify it with `99_verify.sql`; use the Rename Guest action at the help desk instead of manual SQL.
5. Update `EVENT_DAY.md` to the current labels and the Add-winner flow.
6. Add `ALLOWED_ORIGIN` for every origin you will actually use, and confirm Turnstile + Edge Function JWT verification are on.
7. Do a real two-phone simultaneous-scan test on the actual event hardware.
