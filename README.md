# Payroll
Philippine Payroll web app.

## Working Agreement
1. Before every task, read `CLAUDE.md` (the repo map), then this section. Read other sections only when needed.
2. Commit and push finished work straight to `main` after `npm test` passes (no zip), with this README updated in the same commit.
3. When a new standing rule is agreed, add it here.
4. Free plans only.
5. Raise the number in `public/version.js` for every release that changes the app.
6. Never commit real employee data or secrets.
7. Database changes are appended to `src/schema.js`. No manual D1 console steps.
8. Style with Tailwind in `src/styles.css`, then run `npm run css` and commit `public/style.css`.
9. Use the latest tax issuance, checked against official sources, over the blueprint.
10. Form 2316: the payroll master or an authorized user generates and uploads; employees only download their signed PDF.
11. Inputs: floating labels, validate on blur, typing clears the error, error summary on top, numeric keypads for numeric fields. Blocking errors stay inline beside the field, never in a toast.
12. Toasts: 4 s plus 10 s per 10 words; pause on hover and when the tab is hidden; bottom on phones, bottom right on landscape and desktop; at most 3, newest in front; duplicates add a count; announced politely with sound and short vibration; Undo/Redo where possible.

**Version:** 0.29.1

## Constraints
- GitHub repository, Cloudflare hosting, Cloudflare D1 database
- Free plans only, no paid add-ons
- Works offline and syncs when the connection is stable
- Every deployment has a version number; connected apps update themselves

## Architecture (proposed)
| Part | Choice |
|---|---|
| Front end | Installable web app (PWA) on Cloudflare Workers static assets |
| API | Cloudflare Worker (the only thing that talks to D1) |
| Database | D1 |
| Offline | Service worker for app files; IndexedDB for data and an upload queue |
| Deploy | Push to `main`, then Cloudflare builds and deploys |

## Free plan limits (checked 2026-12-25)
| Limit | Amount |
|---|---|
| Worker requests | 100,000 per day (static files are free) |
| CPU time per request | 10 ms |
| D1 rows read / written | 5 million / 100,000 per day |
| D1 size | 500 MB per database, 5 GB total |
| D1 queries per request | 50 |
| D1 point-in-time recovery | 7 days |

Daily limits reset at 00:00 UTC (8:00 AM Philippine time).

## Features
| # | Feature | Status |
|---|---|---|
| 1 | Login and user roles | Built: admin, HR, payroll master, approver (view only until approvals exist), manager, timekeeper, employee. 30-day sessions; 5 wrong passwords lock for 15 minutes. Sign-in uses username and password. `ACCESS_KEY` is asked only at `/#setup`, to create or recover an admin |
| 2 | Employee records, pay rates and 201 file | Built; 201 screen untested. Documents are a checklist, no file uploads |
| 3 | Attendance, leave, overtime, holidays | Daily sheet built, UI untested; no holidays or leave balances. Server sends the last 62 days |
| 4 | Payroll run: gross pay, deductions, net pay | Planned |
| 5 | SSS, PhilHealth, Pag-IBIG, withholding tax | Planned |
| 6 | 13th month pay | Planned |
| 7 | Payslips and reports | Planned |
| 8 | Offline use and sync | Built, untested |
| 9 | Versioning and auto-update | Built, untested |
| 10 | Audit log and backup export | Planned |

## Design rules
- Store money as whole centavos, never decimals.
- Keep government rates in database tables with effective dates, not in code.
- A finalized payroll is locked. Corrections are new adjustment entries.
- Each offline record gets a unique ID, so a repeated upload creates no duplicate.
- If two devices edit the same record, flag it for review. Do not overwrite silently.
- Finalizing payroll requires a connection.

## Versioning and updates
- Each release raises the version and writes it to `public/version.js`.
- The app checks it on opening and on reconnecting.
- A new version installs after unsaved work is stored. The upload queue is kept.
- The server must accept uploads queued by the previous version.
- Database changes are entries in `src/schema.js`, applied by the Worker.

## Interface style
Mobile-app look: blue accent, top bar with logo and avatar, bottom icon tabs with a Menu button that opens a full-screen drawer of tiles, round + button, Profile page with red Log out.

## Roadmap
Phases and blueprint conflicts: `docs/ROADMAP.md`. Payroll rates go in effective-dated tables.

## Companies
Several companies share one database; every row has `company_id` and every query must filter by it. Create a company and its admin at `/#setup`. Usernames are unique across companies.

## Google Apps Script
Each company admin adds web app links under Company. The Worker calls them; secrets stay on the server.
- File storage (`public/gas/storage.gs`): photos and documents up to 1.5 MB, private in that account's Drive, online only. The first storage script by name takes new uploads. Keep old accounts, or their files become unreachable.
- Email (`public/gas/mailer.gs`): Each script is tagged free (100 a day) or Workspace (1,500 a day); the app counts sends per company. An in-app guide under Company has copy buttons. `mail1`, `mail2`, ... are tried in name order.

Setup for each script: at script.google.com create a project, paste the file, add the script property `SECRET`, deploy as Web app (Execute as Me, access Anyone), then save the link and secret in Payroll.

## Pay groups and pay runs
A pay group has a schedule: daily, weekly, semi-monthly, monthly or custom start days. Employees join by `pay_group` in their 201 file. A pay run records each paid day in `paid_days` (one row per employee per date), so overlapping periods leave paid days out. Monthly pay type covers calendar days; daily and hourly cover days marked present. Paid attendance up to the run date is locked until the run is voided. Amounts are computed by `src/compute.js`; its `RATES` list (effective-dated, in code) holds SSS, PhilHealth, Pag-IBIG and BIR tables, checked 2026-12-26 against secondary sources.
Assumptions to confirm: monthly staff work Monday to Friday (Saturday and Sunday are rest days); their daily rate = rate x 12 / `work_days_per_year` (261); recorded absences and unpaid leave on weekdays are deducted, unrecorded weekdays are paid; contributions use monthly basic salary and are split over the pay periods; daily staff get unworked regular holidays regardless of prior-day attendance; no loans, allowances or adjustments yet.

## Time and attendance
Shifts and extra holidays are under Company Setup; `shift` and `rest_day` are in the 201 Employment section. Time in/out computes late, undertime, overtime (after shift end; rest day: beyond 8 hours) and night minutes (10 p.m. to 6 a.m.). No grace period. Overtime, and changes to past entries, wait in Menu > Approvals for another admin or approver (own entry only if nobody else can); pay runs stop while any are pending. 2027 holidays follow Proclamation 1427; add Eid dates and any 2026 dates by hand.

## Year end and reports
Menu > 13th Month creates a draft run (basic earned / 12). Menu > Reports exports contributions and tax by month, a bank list per approved run, and annual totals as a worksheet for Form 2316. These are plain CSV files, not agency or bank formats. The official 2316 is filled and signed outside the app, then uploaded as PDF. Tax on 13th month pay above 90,000 and year-end annualization are not computed.

## Payroll cycle
The Payroll home screen follows, per pay group and period: employees, attendance, approvals, adjustments, pay run, approval, release. The menu groups tools in the same order. Put new tools in the matching group in `public/menu.js`.

## Gaps and open questions
- [ ] Official government report, bank file and GL formats: need each agency's or bank's specification
- [ ] Verify SSS, PhilHealth, Pag-IBIG and BIR figures on official sites; accountant to check sample payslips
- [ ] Live testing: screens on phones, D1 changes, Google scripts, sign-in CPU time
- [ ] Data saved on devices is not encrypted (Data Privacy Act): use trusted, locked devices
- [ ] No restore from backup; D1 recovery covers 7 days
- [ ] Final pay is a worksheet only; year-end tax difference is reported, not deducted automatically
- [ ] No monthly leave accrual or carry-over; no retro pay; no biometric devices
- [ ] Very large companies may exceed the Worker CPU limit during a pay run
- [ ] A manager not linked to a department sees all employees

## File map
See `CLAUDE.md`.

## Setup (once)
1. Files are in the GitHub repository (done).
2. In Cloudflare, create a D1 database named `payroll`. Tables are created automatically.
3. Database ID is in `wrangler.jsonc` (done).
4. Under Workers & Pages, import the repository as a Worker named `payroll`.
5. In the Worker settings, add a secret `ACCESS_KEY` (a long random password, 30+ characters).

## Changelog
- 0.0.0: Requirements and plan written
- 0.1.0: Employee records, access key, offline sync, auto-update
- 0.2.0: Daily attendance. Attendance tables
- 0.2.1: The Worker creates and updates D1 tables itself
- 0.3.0: Employee 201 file
- 0.4.0: Modern interface, pop-up employee form
- 0.5.0: Tailwind CSS
- 0.6.0: Accounts and roles, mobile layout, installable on Android and iOS
- 0.7.0: New interface style, Profile page, change password
- 0.7.1: Access key removed from the normal sign-in screen
- 0.8.0: Phase 1: companies, company setup, bank details, more roles, audit log and pay history
- 0.9.0: Google Drive photo and document storage, rotating mail scripts
- 0.10.0: Account types, daily email counts, in-app script setup guide
- 0.11.0: Full-screen app drawer, back navigation, full-screen forms on phones
- 0.12.0: Employees screen is a search with suggestions showing one record at a time
- 0.13.0: Attendance is a summary per cut-off with daily detail per employee; the all-employee sheet is Menu > Daily Entry. Sync every 10 minutes
- 0.13.1: Attendance summary and daily details shown as compact lists
- 0.14.0: Employee details are edited on the Employees screen, in collapsible sections that fill on selection
- 0.15.0: Pay groups and pay runs with no double payment of days
- 0.16.0: Profile-style Employees screen, new form rules and toasts
- 0.16.1: Plain photo, name and details header on Employees (no cover or card)
- 0.17.0: Employee profile with side photo, Overview, Personal, Employment and Activity tabs, info cards and pencil editing
- 0.17.1: Always light mode
- 0.17.2: Smaller search box and compact spacing
- 0.18.0: Holidays, shifts, rest days and time in/out computation
- 0.19.0: Approval of overtime and attendance corrections
- 0.20.0: Leave types, balances, filing and approval
- 0.21.0: Payroll computation with contributions, withholding tax and premiums
- 0.22.0: Payslips: view in the app and email
- 0.23.0: Loans, allowances and deductions
- 0.24.0: Pay runs are drafts until approved; payroll register CSV
- 0.25.0: 13th month pay
- 0.26.0: Contribution, bank and annual summary CSV exports
- 0.27.0: Form 2316: annual worksheet, signed PDF upload and employee download
- 0.28.0: Delete setup items and files, manager department limit, year-end tax, final pay worksheet, backup
- 0.28.1: Bottom bar no longer covers content; Pay group, department, cost center and shift are dropdowns
- 0.29.0: Payroll checklist home screen, menu grouped by payroll cycle, email all payslips
- 0.29.1: Monthly pay on a Monday to Friday week, less absences
