# Cloudflare Payroll (vanilla JS, Cloudflare Worker + D1)

Before every task, read this file, then the "Working Agreement" at the top of README.md.
Read other README sections only when needed.

## Repo map
| Path | Purpose |
|---|---|
| `src/worker.js` | API: GET and PUT `/api/employees`, `/api/attendance` |
| `src/schema.js` | D1 tables and changes, applied automatically |
| `src/files.js`, `public/files.js` | Photos, documents, mail rotation |
| `public/gas/` | Apps Script code shown in the in-app setup guide |
| `src/payrun.js`, `public/payrun.js` | Pay runs; `paid_days` prevents paying a day twice |
| `src/company.js` | Company setup, audit log, edit permissions |
| `src/auth.js` | Accounts, sessions, roles |
| `public/menu.js` | Full-screen app drawer and back navigation (add new functions to TILES) |
| `public/toast.js`, `public/forms.js` | Toasts; form labels, validation and inline errors |
| `public/time.js` | Holidays and time computation |
| `src/review.js`, `public/approvals.js` | Approval of overtime and corrections |
| `src/leave.js`, `public/leave.js` | Leave |
| `src/compute.js` | Rates and payslip computation |
| `src/payslips.js`, `public/payslips.js` | Payslips |
| `src/items.js`, `public/items.js` | Loans and allowances |
| `src/thirteenth.js`, `public/thirteenth.js` | 13th month |
| `src/reports.js`, `public/reports.js` | CSV exports, Form 2316 upload |
| `src/finalpay.js` | Final pay worksheet |
| `src/workflow.js`, `public/home.js` | Payroll checklist (home screen) |
| `public/account.js` | Sign-in, accounts screen, employee view, install |
| `public/app.js` | Screens, offline storage, sync, auto-update |
| `public/sw.js` | Offline cache (list new public files here) |
| `public/version.js` | Version number |
| `public/index.html`, `src/styles.css` | Layout and Tailwind styles; `public/style.css` is generated |
| `public/manifest.webmanifest` | Installable app settings |
| `test/` | Tests, run with `npm test` |
| `wrangler.jsonc` | Cloudflare and D1 settings |
| `README.md` | Working Agreement, features, gaps, setup |
| `docs/ROADMAP.md` | Phased plan from the HR/payroll blueprint |
