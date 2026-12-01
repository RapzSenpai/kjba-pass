# KJBA Pass — Event-Day Runbook

This runbook covers operational instructions for staff and administrators at the event (**Safelinx Christmas Party**, Dec 19, 2026, Toledo Megadome Sports Center, Timezone: `Asia/Manila`).

---

## 1. One Day Before

- [ ] **Verify Supabase Status**: Open the Supabase dashboard to verify the free-tier project is active and not paused.
- [ ] **Create and Test Staff Accounts** (do this the day before, not on event day):
  - Open `/admin/staff` as admin.
  - Use the **Add staff** button to create each staff account (full name, email, station, generated password).
  - Copy the credentials from the one-time panel immediately — the password is shown only once.
  - Assign the correct station (`entrance`, `cocktail`, or `bundle`) at creation time.
- [ ] **Prepare Staff Phones**:
  - Open `/login` on each staff phone.
  - Sign in with the credentials created above.
  - Verify the assigned station badge appears (`Check-in`, `Cocktail`, or `Bundle of Joy`).
  - Keep browser logged in and prevent screen timeout.
- [ ] **Test Cameras**:
  - Open `/scan` on each phone and allow camera permissions.
  - Test test-scans under ambient lighting.
  - Ensure all phones are 100% charged and spare power banks are packed.
- [ ] **Confirm Team List**: Confirm the final team list and spellings with the client before opening registration.
- [ ] **Configure Event Settings**:
  - Open `/admin/settings` as admin.
  - Set `registration_open` and `checkin_open` windows.
  - Confirm event timezone displays `Asia/Manila`.
- [ ] **Signage & Materials**:
  - Print registration QR posters with:
    - Event name
    - "Scan to register"
    - "Take a screenshot of your pass"
    - "Must be present to win"
  - Place "Help Desk" signage at the entrance.

---

## 2. During the Event

### Entrance (Check-in)
- 2–3 staff phones stationed on **Check-in** (`/scan`).
- Direct guests to scan the printed poster QR to register if they haven't already.
- Scan guest's pass QR (or type 6-character backup code) on entry.
- Valid scan gives green confirmation and marks guest as checked in.
- Duplicate scan shows red "Already checked in" with timestamp.

### Help Desk
- 1 staff/admin phone on `/scan` using the **Find Guest** tab.
- **Find Guest** is available on every station phone, but each account can only perform its own station's action:
  - **Entrance** account: search the guest by name and check them in.
  - **Cocktail** account: search the guest by name and claim the cocktail.
  - **Bundle of Joy** account: search the guest by name and claim the bundle.
  - **Admin** account: use the station selector on `/scan` to perform any of the three actions.
- If guest lost their QR or phone died:
  - Search guest by name (minimum 3 characters), confirm identity, then perform your station's action. All manual actions are recorded in activity logs.
  - A cocktail or bundle phone cannot check a guest in — send the guest to an entrance phone.
- If the guest has no phone at all (or never registered):
  - Open `/admin/guests` on the admin phone or laptop.
  - Click **Register guest**, enter the full name, select their team, and submit.
  - The toast shows the assigned guest number. No pass is shown; use **Find Guest** by name for check-in and booth claims.
  - If the name already exists, do not create a duplicate: search the guest list and use **Rename** if the name is misspelled.
- If a name is misspelled or someone pre-registered another person's name:
  - Open `/admin/guests` and find the record.
  - Use the row actions menu → **Rename**.
  - Enter the corrected name and a reason. The guest keeps their guest number, pass, and claims; the old name is freed for the real guest.

### Booths (Cocktail & Bundle of Joy)
- Stationed staff scan guest QR to claim.
- Reject guests with amber card if not checked in at entrance first.
- Exactly 1 claim per station per guest. Repeat scans show red "Already claimed".

### Admin & Raffle Draw
- Keep `/admin` dashboard open on laptop or tablet to monitor live turnout counts.
- Before each raffle spin:
  1. Open `/admin/raffle`.
  2. Click **Copy raffle names**. This copies only checked-in, non-voided, non-winning guests as `01 Name`, one per line.
  3. Paste the numbered list into the external spin-the-wheel tool.
  4. Check that the pool count on screen matches the number of names you just pasted. If they differ, copy the names again before spinning.
  5. Spin the wheel to determine the winner.
  6. Click **Add winner**, pick the numbered guest from the dropdown, enter the prize, then click **Add winner**.
  7. Re-copy the names after every win or void before the next spin.
- **Absent Winner Handling**:
  - If winner is not present to claim within the announced time window:
  - Locate winner in the winners table and click **Void**.
  - Choose reason "Absent" and do **NOT** return to pool ("Must be present to win" rule).
  - Re-copy fresh eligible pool and spin again.

---

## 3. After Check-in Cutoff

- When entrance closes:
  - Toggle off **Check-in Open** in `/admin/settings` (or rely on automated cutoff time).
  - Optionally click **Lock Raffle Pool** in `/admin/raffle` to freeze eligibility.

---

## 4. After the Event

- [ ] Close registration first:
  - In `/admin/settings`, turn off **Registration Open** and **Check-in Open**.
  - While an export below is running, nobody may use **Register guest** on `/admin/guests`; a guest added mid-export can be missed by that export.
- [ ] Export all guest records (only after registration is closed):
  - Go to `/admin/guests`.
  - Click **Export all (CSV)** for everyone. With a filter active, the export button changes to **Export this team (CSV)** for a team, **Export this site (CSV)** for a site, or **Export filtered (CSV)** for a name search or the status/claim filters.
  - The CSV includes the guest number, check-in status, claim flags, and timestamps.
  - Compare the row count (minus the header) with the guest-list total on `/admin/guests` under the same filters (“Showing X to Y of N guests”). For **Export all (CSV)** use the unfiltered total. Do not compare against the dashboard's Registered tile — it counts only active, non-voided guests and ignores the filters.
  - Export after registration is closed. The export reads the guest list in batches, so a guest registered while an export is running can be missed.
  - Guest numbers may have gaps; that is normal and does not mean a guest is missing.
  - Store a backup copy securely.
