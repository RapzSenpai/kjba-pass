# Admin Manual Guest Registration Implementation Plan

> **For agentic workers:** Execute inline in the current workspace. Do not commit or push (user instruction). Skills: executing-plans, verification-before-completion.

**Goal:** Let an admin register a phone-less guest by name and team so staff can check them in and serve booth claims through Find Guest.

**Architecture:** One admin-only Postgres RPC (`admin_register_guest`) mirrors public registration validation but ignores the public registration window, inserts a normal guest row (token/backup code still generated for schema compatibility), and logs the action as `register` / `manual`. The admin Guest Management page gains a Register guest dialog using `get_teams()`.

**Tech Stack:** PostgreSQL/Supabase SQL, React 19, TypeScript, TanStack Query, existing native `<dialog>` pattern.

**Spec:** Approved design in conversation (2026-11-30).

## Global Constraints
- Admin-side only; no QR/pass/backup-code display.
- Team is required; no scanner, QR, public-registration, or Edge Function changes.
- Do not run Supabase migrations, commit, or push.
- Preserve existing uncommitted work.
- Migration order: 17 -> 18 -> 19 -> 20 -> 99.
- Verify with `npx tsc -b --pretty false`, `npm run lint`, `npm run build`, `git diff --check`.

## Review Focus
- Duplicate names: the unique name constraint must produce a clear, actionable error, never a second guest.
- Closed public registration: the admin RPC must still work.
- Unauthorized callers: anon and non-admin authenticated users must not execute it.
- Guest-number assignment: the response must show the real assigned number.
- Stale admin lists: guest, team, dashboard, and search caches must refresh after registration.

---

### Task 1: Admin registration RPC

**Files:**
- Create: `supabase/sql/20_admin_register_guest.sql`

**Interfaces:**
- Produces: `public.admin_register_guest(p_name text, p_team_id uuid) returns jsonb`, result `{ ok: true, name, guest_no, team, site }` or `{ ok: false, code, message }`.

- [x] Write the migration with admin check, name/team validation, generated token/backup code, next `guest_no`, `write_log('register', ..., 'manual', ...)`, and authenticated-only grant.
- [x] Static self-check: confirm `is_admin`, `write_log`, `manual`, and no `registration_open` in the function body.

### Task 2: Register guest dialog

**Files:**
- Modify: `src/features/admin/guests/guests-page.tsx`
- Modify: `src/types/db.ts`

**Interfaces:**
- Consumes: `get_teams()` -> `Team[]`; `admin_register_guest` above.
- Produces: toolbar **Register guest** button and `RegisterGuestDialog`.

- [x] Add `RegisterGuestResult` to `src/types/db.ts`.
- [x] Add the dialog: full name, grouped active-team select, pending/error states, no pass shown.
- [x] On success close, toast `Registered #NN Name`, invalidate `guest_overview`, `team_stats`, `dashboard_snapshot`, `search_guests`.
- [x] Gate the submit on name length and team selection.

### Task 3: Documentation and verification

**Files:**
- Modify: `supabase/APPLIED.md`, `supabase/README.md`, `docs/EVENT_DAY.md`, `supabase/sql/99_verify.sql`, `README.md`

- [x] Add row 20 and update the 99 note.
- [x] Add 20 to both database run-order tables and the pre-deploy note.
- [x] Add the no-phone help-desk steps.
- [x] Update the root migration range and the 99 header.
- [x] Add the admin-only/skips-window static check to 99.
- [x] Run TypeScript, lint, build, and `git diff --check`.

## Verification
- `npx tsc -b --pretty false` -> exit 0
- `npm run lint` -> exit 0 (3 pre-existing warnings, 0 errors)
- `npm run build` -> exit 0
- `git diff --check` -> clean
- SQL was not executed locally (no Postgres/Supabase access); `99_verify.sql` contains the static permission/window check.
- Fresh-context review: no Critical issues. One Important fix applied (99 now asserts `write_log`, `manual`, and SECURITY DEFINER). Minor hardening applied: trim-after-collapse, removed the misleading outer exception handler, clearer inactive-team error, admin error mapping, and a dialog-specific active-team cache.
