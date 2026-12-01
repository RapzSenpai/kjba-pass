I want you to perform a comprehensive audit of the entire application. Please inspect the frontend, backend, Supabase database, SQL functions, RLS policies, and relevant integrations.

My goal is to make sure the system is reliable, accurate, and ready for actual event-day use, especially when hundreds of users and staff members are using it.

Please don't just review the code and assume everything works. Verify the actual logic, identify possible problems, and run tests wherever possible.

Here are the areas I want you to audit:

1. Dashboard

Check whether all dashboard statistics and progress bars calculate correctly.
Verify that progress bars update when new guests register, check in, or when other relevant changes happen.
Check whether the dashboard can handle hundreds of registered guests and multiple users accessing it simultaneously.
Check for slow queries, unnecessary repeated requests, or performance issues.
Verify that the displayed numbers match the actual database records.

2. Teams and Dashboard Statistics

Verify that each team's guest count displays the correct numbers.
Check whether team statistics update in real time or refresh properly when registrations and check-ins happen.
Make sure the numbers are based on actual database records, not hardcoded values.
Test whether adding new teams affects the dashboard statistics correctly.

3. Guest Management

Audit the guest table, pagination, filtering, and guest number assignments.
Verify that every guest has a unique guest number, with no duplicate or missing numbers.
Check whether simultaneous registrations could accidentally generate duplicate guest numbers.
Verify that voiding guests does not cause existing numbers to be reused.
Test the Export All functionality.
Make sure the exported Excel/CSV file contains the exact expected number of guest records, including their registered information, team, and site.
Check that no records are accidentally omitted because of pagination, filtering, or query limits.
Verify that the exported information matches the actual database records.

4. Staff Management

Test the staff account creation process.
Verify that staff accounts are created successfully and assigned the correct roles and permissions.
Check whether assigning stations works correctly.
Verify that staff members can only access the features and stations they're authorized to use.
Check for possible duplicate accounts, failed account creation, or incorrect station assignments.
Verify that existing staff accounts are not affected by changes.

5. Raffle Management

Verify that the raffle pool contains only eligible guests: checked-in, not voided, and not already winners.
Check that guest numbers are correctly included in both Copy Raffle Names and Download Names.
Verify that names are sorted by guest number.
Make sure every guest appears on a separate line, with their number before their name.
Check that copying and downloading produce the same entries and quantities.
Test winner selection and winner voiding to make sure there are no duplicate winners or incorrect raffle entries.

6. Settings

Audit all settings and verify that saving, updating, and loading settings work correctly.
Check whether changes persist after refreshing or logging out and back in.
Verify that settings are properly stored and that unauthorized users cannot modify them.

7. Activity Logs

Verify that important actions are recorded correctly.
Check whether logs capture the correct user, action, timestamp, and relevant details.
Test whether logs update when important activities happen.
Verify that logs cannot be modified or accessed by unauthorized users.
Check whether the activity log can handle a large number of records without becoming slow.

8. Scan / Staff Page

Audit the camera initialization and permission handling.
Verify that the QR scanner can detect and process valid guest QR codes.
Check how it handles invalid, duplicate, voided, and already checked-in guests.
Test the manual search functionality using guest names and registration codes.
Verify that search results are accurate and that checking in a guest updates the database correctly.
Check camera behavior on mobile devices, especially when permissions are denied or the camera is unavailable.
Verify that multiple staff members scanning simultaneously will not cause duplicate or inconsistent check-ins.

9. Performance and Concurrent Users This is particularly important because the system will be used during an actual event.

Please assess how the application behaves when:

Hundreds of guests are registered.
Multiple staff members are scanning simultaneously.
Multiple administrators are accessing the dashboard.
Several users are checking in guests at the same time.
Multiple registrations or database updates happen simultaneously.

Check for database bottlenecks, race conditions, slow queries, Supabase limits, and other potential performance issues.

Do not simply assume the system can handle hundreds of users. Identify what can be verified through code, what requires actual load testing, and what depends on our Supabase plan and infrastructure.

10. Overall Security and Reliability

Review Supabase RLS policies and database permissions.
Check whether staff and administrators can only access authorized information.
Check for exposed sensitive information or insecure database operations.
Verify that important database operations are handled safely.
Check for errors that could cause data loss, incorrect guest counts, or inconsistent records.

Important instructions:

Do not modify or rewrite anything yet. This is an audit first.
Do not commit or push anything.
Do not run destructive SQL commands or modify production data.
Do not create fake production registrations, staff accounts, check-ins, or raffle winners.
Use existing test infrastructure or a separate test environment for testing.
If something cannot be verified without accessing Supabase or the production environment, clearly tell me instead of assuming it works.
If you discover problems, explain the severity, the affected feature, and the recommended fix.

Final report:

After the audit, provide a detailed report organized into these categories:

PASS — Verified and working.
WARNING — Works, but has potential risks or limitations.
FAIL — Confirmed bug or broken functionality.
NOT VERIFIED — Cannot be confirmed without additional testing or access.

For every issue found, include:

The affected feature.
What the problem is.
Why it matters.
The relevant file, function, or SQL involved.
Your recommended solution.

At the end, give me your honest assessment:

Is this system ready for actual event-day operations with hundreds of guests and multiple staff members?

I want an honest technical audit, not just reassurance. Please prioritize data accuracy, security, reliability, and performance.