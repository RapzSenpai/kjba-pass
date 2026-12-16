# Applied SQL

Tick a row after you run that file in the Supabase SQL Editor.

| File | Applied | Date | Notes |
|---|---|---|---|
| `sql/01_extensions.sql` | yes | 2026-11-27 | |
| `sql/02_tables.sql` | yes | 2026-11-27 | |
| `sql/03_helpers.sql` | yes | 2026-11-27 | |
| `sql/04_views.sql` | yes | 2026-11-27 | |
| `sql/05_rls.sql` | yes | 2026-11-27 | |
| `sql/06_functions_public.sql` | yes | 2026-11-27 | |
| `sql/07_functions_staff.sql` | yes | 2026-11-27 | |
| `sql/08_functions_admin.sql` | yes | 2026-11-27 | |
| `sql/09_grants.sql` | yes | 2026-11-27 | |
| `sql/10_seed.sql` | yes | 2026-11-27 | |
| `sql/11_staff_management.sql` | yes | 2026-11-27 | Run after 10_seed.sql |
| `sql/12_teams.sql` | yes | 2026-11-27 | Run after 11_staff_management.sql |
| `sql/13_audit_fixes.sql` | yes | 2026-11-27 | Run after 12_teams.sql |
| `sql/14_event_name.sql` | yes | 2026-11-27 | Run after 13_audit_fixes.sql |
| `sql/15_guest_numbers_and_team.sql` | yes | 2026-11-27 | Run after 14_event_name.sql |
| `sql/16_raffle_pool_guest_numbers.sql` | yes | 2026-11-27 | Run after 15_guest_numbers_and_team.sql |
| `sql/17_dashboard_team_stats.sql` | no | | Run after 16_raffle_pool_guest_numbers.sql |
| `sql/18_activity_log_indexes.sql` | no | | Run after 17_dashboard_team_stats.sql |
| `sql/19_rename_guest.sql` | no | | Run after 18_activity_log_indexes.sql |
| `sql/20_admin_register_guest.sql` | no | | Run after 19_rename_guest.sql |
| `sql/21_lock_pool_and_public_stations.sql` | no | | Run after 20_admin_register_guest.sql |
| `sql/22_prevent_guest_no_burn.sql` | no | | Run after 21_lock_pool_and_public_stations.sql |
| `sql/99_verify.sql` | no | | Read-only checks; run after 01..22 |
| `templates/create_admin.sql` | no | | Not part of the run order |
| `templates/add_staff.sql` | no | | Not part of the run order |
| `templates/dummy_guests.sql` | no | | Load test script, not part of run order |
