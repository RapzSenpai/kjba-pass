# Raffle Spin-the-Wheel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Replace the external raffle wheel workflow with a full-screen, fisheye-animated Spin the Wheel page integrated with `raffle_pool` and `record_winner` inside Raffle Management.

**Architecture:** Extract the paginated `raffle_pool` query into a shared helper (`src/features/admin/raffle/raffle-queries.ts`), build a dedicated `<canvas>` fisheye wheel component (`src/features/admin/raffle/wheel-canvas.tsx`), and mount the full-screen stage page (`src/features/admin/raffle/raffle-wheel-page.tsx`) on an admin-only route (`/admin/raffle/wheel`) outside `AdminLayout`. Update `RafflePage` (`src/features/admin/raffle/raffle-page.tsx`) so **Spin the Wheel** is the primary CTA while retaining a secondary **Manual winner** dialog.

**Tech Stack:** React 19, TypeScript, React Router, TanStack Query, Supabase RPC (`record_winner`), HTML5 Canvas 2D (`requestAnimationFrame`, `devicePixelRatio`), Tailwind CSS v4 + `tw-animate-css`, Lucide icons, Sonner toasts.

## Global Constraints
- No new npm dependencies (`package.json` stays unchanged).
- `npm run lint` (`oxlint`) and `npm run build` (`tsc -b && vite build`) must pass with zero errors.
- Light mode only, semantic CSS tokens (`src/index.css`), no raw palette overrides in app chrome (wheel slice colors use a dedicated high-contrast palette for canvas readability).
- Do not push to git; verify locally via `npm run dev`.
- **Fairness:** winner selection is cryptographically random (unbiased rejection sampling) and happens *before* the spin animation starts. Visual randomness (final pointer jitter, confetti, particle motion) is cosmetic only, never feeds back into the winner index, and never re-derives the winner from where the pointer visually ends up.
- **Visual randomness separation:** `crypto`-based sampling picks the winner; `Math.random()` is allowed only inside draw/animation/confetti code. Jitter must stay within the winning slice (|jitter| <= 0.35 of a slice) so the stopped pointer still points at the selected winner.
- **Preserve existing raffle functionality:** copying/downloading names, pool lock, post-lock list, winners log, voiding, and the manual Add winner dialog stay intact. No unrelated pages or global styles change.

## Review Focus
- **Accidental double-spin:** Clicking the canvas, clicking Spin, or pressing `Space` while spinning or while the winner overlay or confirmation dialog is open must be a no-op. Pressing `Space` while focus is on an input, textarea, select, button, link, or other interactive control must not trigger a spin (it belongs to that control).
- **Accidental winner logging:** Clicking **Remove name** must open a confirmation step (showing guest name + editable prize, 1–120 chars) before calling `record_winner`.
- **Pool eligibility & sync:** Only guests in `raffle_pool` (checked in, not voided, not yet won, respecting `raffle_locked_at`) appear on the wheel; automatic 5s refreshes must keep the operator's shuffle order (only append newcomers / drop removed guests); `Keep name` leaves them on the wheel without touching the DB.
- **Fairness:** winner index comes from `crypto.getRandomValues` with rejection sampling; the spin animation targets that fixed slice; `Math.random()` only drives cosmetic jitter/confetti; the winner is the selected entry captured at spin start, not whatever index the pointer happens to land near after a resize/refresh.
- **Projector & responsive scaling:** Canvas must resize cleanly via `ResizeObserver` + `devicePixelRatio`, keeping pointer, center hub, and text legible on 16:9 projectors, laptops, and narrow viewports.
- **Empty / 1-guest edge cases:** 0 guests shows an empty-state message with a link back to Raffle Management; 1 guest cannot spin (enforce `n < 2` guard in canvas click, Spin button, and Space handler with clear helper text/tooltip).

---

### Task 1: Extract Shared Raffle Pool Query Helper

**Files:**
- Create: `src/features/admin/raffle/raffle-queries.ts`
- Modify: `src/features/admin/raffle/raffle-page.tsx`

**Interfaces:**
- Produces: `POOL_PAGE_SIZE = 1000`, `RAFFLE_POOL_QUERY_KEY = ['raffle_pool'] as const`, `fetchRafflePool(): Promise<RafflePoolEntry[]>`.

- [x] **Step 1: Create `src/features/admin/raffle/raffle-queries.ts`**
  Export `POOL_PAGE_SIZE = 1000`, `RAFFLE_POOL_QUERY_KEY = ['raffle_pool'] as const`, and `fetchRafflePool(): Promise<RafflePoolEntry[]>` using the existing cursor-paginated `guest_no` loop from `raffle-page.tsx` (same query/order/limit/error behavior).
- [x] **Step 2: Update `raffle-page.tsx` to use the shared helper**
  Remove the inline `fetchPool` implementation and local `POOL_PAGE_SIZE`; import `fetchRafflePool`, `RAFFLE_POOL_QUERY_KEY`, and `POOL_PAGE_SIZE` (still used by `fetchLatePool`). Replace the pool `useQuery` `queryKey`/`queryFn`, both direct `fetchPool()` call sites inside `copyNames` and `downloadNames`, and `['raffle_pool']` cache set/invalidation keys with the shared constant/helper. Leave `fetchLatePool`, lock handling, copy/download actions, winner logging/voiding, and dialogs otherwise unchanged.
- [x] **Step 3: Verify build & lint**
  Run: `npm run lint` and `npm run build`
  Expected: PASS with 0 errors.

---

### Task 2: Build Fisheye Wheel Canvas Component

**Files:**
- Create: `src/features/admin/raffle/wheel-canvas.tsx`
- Create: `src/features/admin/raffle/raffle-random.ts` (shared fairness helper; keeps fast-refresh lint warning out of the component file)

**Interfaces:**
- Props: `entries: RafflePoolEntry[]`, `locked: boolean`, `onSpinStart(): void`, `onWinner(entry: RafflePoolEntry): void`.
- Ref handle: `WheelCanvasHandle = { spin(): void }`.
- Export from `raffle-random.ts`: `unbiasedRandomIndex(maxExclusive: number): number` (also used by the page for Fisher-Yates shuffle).

- [x] **Step 1: Implement responsive `<canvas>` with `ResizeObserver` + `devicePixelRatio`**
  Size the canvas backing store to `Math.round(width * dpr)` × `Math.round(height * dpr)`, scale with `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`, and redraw on resize/DPR changes. Keep the full wheel + pointer inside the viewport: radius `R = Math.max(10, Math.min(H * 0.46, W * 0.5 - 56))` (pointer tip at `cx + R + 40` stays on-screen). Redraw cleanly when `entries` change; cancel `requestAnimationFrame` and pending timers on unmount.
- [x] **Step 2: Implement fisheye `ang(d)` slice mapping with dynamic deceleration zoom and fair selection**
  - Port the non-linear `ang(d)` formula from `wheel.html` (`even`, `low = even * 0.4`, `B = PI - low * h`, `K = B / (step - low)`, with wrap-around for `|d| > h`). Use the linear fallback when `step <= low` (instead of `even >= step`): the fisheye formula converges exactly to linear at `step === low`, so the fallback switch stays continuous while `step` animates for small pools.
  - Animate `step` dynamically during a spin: `0.12` at high speed ramping smoothly to `0.24` as ease-out progress `p → 1` (e.g. smoothstep `p*p*(3-2*p)`), so slices near the pointer visibly expand and spotlight the winning name while slowing down.
  - Winner selection: `unbiasedRandomIndex(n)` using `crypto.getRandomValues(new Uint32Array(1))[0]` with rejection sampling (`limit = Math.floor(0x100000000 / n) * n`; retry while `value >= limit`; return `value % n`). Select the winner once, before the animation starts, and capture the current `entries` as a spin snapshot.
  - Compute the destination angle from that fixed winner slice: `dist = ((winner + 0.5 - from) % n + n) % n`, add full turns until `dist >= Math.min(250, n * 2)` (keeps tiny pools from spinning an absurd number of turns while large pools still get ~1–2+ turns), then ease with `1 - Math.pow(1 - p, 4)` over 9s.
  - Cosmetic randomness only: add final pointer jitter `(Math.random() - 0.5) * 0.7` (bounded inside the winning slice) — this only changes where inside the winning slice the pointer rests. Never inspect the pointer/slice to decide the winner.
  - Keep the spin locked for a ~700ms suspense pause after landing, then call `onWinner(snapshot[winner])` (pass the snapshotted entry, not an index into possibly-refreshed props) and clear spinning state.
- [x] **Step 3: Add spin-lock guards & keyboard/click handling**
  - `spin()` is a no-op when already spinning, when `locked` is true, or when `entries.length < 2`. Canvas `onClick` calls the same guarded path. Clicking the canvas while spinning/overlay open does nothing.
  - `locked` prop in a ref so click handlers never use stale state. `onSpinStart` fires synchronously when a spin actually starts.
  - Parent page owns the global `Space` listener; it must ignore: `event.repeat`, modifier combos (Ctrl/Meta/Alt), events whose target is/inside `input, textarea, select, button, a, summary, [contenteditable], [role="button"], [role="textbox"], [role="dialog"]`, any open `<dialog>`, and states that are locked/spinning/under 2 entries. Only when a valid spin starts should it call `event.preventDefault()`.
- [x] **Step 4: Confetti support & winner card (rendered by the overlay in Task 3)**
  After the ~700ms pause the wheel reveals the winner card (Task 3 overlay uses `animate-in fade-in zoom-in-95 duration-500` from `tw-animate-css`) alongside a lightweight canvas confetti burst (Task 3 `ConfettiBurst` overlay). Confetti particle randomness is `Math.random()` and purely visual; it must stop and clean up on unmount.
- [x] **Step 5: Verify build & lint**
  Run: `npm run lint` and `npm run build`
  Expected: PASS with 0 errors.

---

### Task 3: Build Full-Screen Spin the Wheel Page

**Files:**
- Create: `src/features/admin/raffle/raffle-wheel-page.tsx`

- [x] **Step 1: Fetch `raffle_pool` and preserve local wheel order across refreshes**
  - Use `useQuery({ queryKey: RAFFLE_POOL_QUERY_KEY, queryFn: fetchRafflePool, refetchInterval: 5000 })` (same polling cadence as RafflePage).
  - Maintain a local shuffle-order id list (`orderIds: string[] | null`, `null` = pool order) and derive `wheelEntries` during render with a merge (`useMemo`): keep existing order for ids still in the pool (refresh their fields in place), append new ids at the end in pool order, and drop ids no longer in the pool. Keeping this derived avoids a `set-state-in-effect` lint warning and causes no render churn when a 5s poll changes nothing relevant.
  - After `record_winner` succeeds, optimistically remove the winner from the `RAFFLE_POOL_QUERY_KEY` cache and from `orderIds` before invalidating, so the recorded name leaves the wheel immediately without reappearing as a "newcomer" while the refetch is in flight.
  - **Shuffle** uses Fisher-Yates with `unbiasedRandomIndex` from `raffle-random.ts`; never `Math.random()`.
  - Add a subtle **Refresh pool** icon button (calls `pool.refetch()`, disabled while fetching) in the panel header as a manual sync affordance.
- [x] **Step 2: Build the collapsible left control panel & low-opacity toggle**
  - Starts open on first load; toggles via a **Hide panel** control. Auto-hides when a spin starts. When hidden (and not spinning / overlay closed), a small top-left icon button with `opacity-40 hover:opacity-100` reopens it.
  - Panel contents:
    - Header with **Eligible count badge** (`wheelEntries.length`) + Refresh pool button
    - Search input filtering only the displayed list (wheel always spins the full `wheelEntries`)
    - Scrollable list of participants (`01 Name`, `guest_no` zero-padded to 2) with a no-match message
    - Default **Prize** input (`"Raffle prize"`, `maxLength={120}`)
    - Helper text when fewer than 2 entries: at least 2 names are needed to spin
    - Controls: **Shuffle** (disabled while spinning/locked), **Spin (Space)** (disabled when spinning/locked/<2), **Hide panel**
- [x] **Step 3: Add top-right stage controls**
  - Subtle **Fullscreen** toggle: check `document.documentElement.requestFullscreen` support, `try/catch` rejections (toast error, no crash), and listen to `fullscreenchange` to update the label/icon (`Maximize2`/`Minimize2`).
  - **Back to Raffle** link to `/admin/raffle`.
- [x] **Step 4: Empty/loading/error states + Winner Reveal Overlay + Remove Confirmation**
  - Loading: unobtrusive centered "Loading raffle pool…". Error with no data: message + **Try again** button. 0 eligible guests: centered empty-state card explaining no eligible guests + link/button back to Raffle Management. 1 guest: wheel still renders but spin is disabled with helper text/tooltip.
  - Winner overlay (fixed, centered, semantic tokens): animated winner card showing `#guest_no` (zero-padded) and `name`, plus `ConfettiBurst` canvas layer (pointer-events-none, `Math.random()` visual-only, ~2s, cleans up timers/rAF on unmount). Overlay is a modal dialog role with accessible label.
  - **Keep name**: closes overlay, leaves guest in `wheelEntries`, no DB write.
  - **Remove name**: opens a confirmation dialog (native `<dialog>`, matching existing dialogs) showing guest name + editable Prize field prefilled from the panel prize (1–120 chars after trim, maxLength 120). Cancel/Escape returns to the overlay (disabled while pending). Confirming calls `supabase.rpc('record_winner', { p_guest_id, p_prize })`; on success: remove guest from local `wheelEntries`, close dialog + overlay, toast success, invalidate `RAFFLE_POOL_QUERY_KEY`, `['winners']`, `['dashboard_snapshot']`. On RPC error / `ok: false`: show the message in the dialog, keep overlay open. Submit shows pending state and prevents double-submit.
  - Guard against `Space` triggering a spin while overlay, dialog, or any input/button is focused. `locked = winner !== null || confirmOpen`.
- [x] **Step 5: Verify build & lint**
  Run: `npm run lint` and `npm run build`
  Expected: PASS with 0 errors.

---

### Task 4: Wire Route & Update Raffle Management Entry Point

**Files:**
- Modify: `src/routes.tsx`
- Modify: `src/features/admin/raffle/raffle-page.tsx`

- [x] **Step 1: Add `/admin/raffle/wheel` route in `src/routes.tsx`**
  Lazy-load `RaffleWheelPage` and add it under `<Route element={<RequireRole allowed={['admin']} />}>` as a sibling **outside** `<Route element={<AdminLayout />}>`, so it renders full-screen with no sidebar or header.
- [x] **Step 2: Update `RafflePage` header in `src/features/admin/raffle/raffle-page.tsx`**
  - Replace the primary **Add winner** button with a primary **Spin the Wheel** button navigating to `/admin/raffle/wheel` (disabled when pool is pending/empty).
  - Keep a secondary outline **Manual winner** button that opens the existing `AddWinnerDialog` exactly as before (disabled when pool is pending/empty).
  - Update the helper subtitle to "Spin the wheel to draw winners from the eligible pool, or record one manually."
  - Leave all other RafflePage sections (raffle pool card, copy/download names, pool lock, post-lock list, winners log/void, dialogs) unchanged.
- [x] **Step 3: Final verification**
  - Run: `npm run lint`, `npm run build`, and `git diff --check` (must pass cleanly).
  - Start `npm run dev` and test:
    1. Raffle Management shows **Spin the Wheel** + secondary **Manual winner**; manual dialog still records winners.
    2. `/admin/raffle/wheel` opens full-screen, auto-loads `raffle_pool`, panel toggles with low-opacity icon, search filters names, Shuffle reorders, Spin animates fisheye zoom and locks re-spin; Space does not spin while typing in search/prize or when a button is focused.
    3. Winner reveal animates smoothly with confetti; **Keep name** keeps guest; **Remove name** prompts confirmation, records winner in DB, and removes guest from wheel; refresh/poll preserves shuffle order of remaining names.
