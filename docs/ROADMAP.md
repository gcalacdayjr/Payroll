# Roadmap (from the HR and Payroll System Blueprint, reviewed 2026-12-25)

One phase at a time. Each ends with tests and a README update.

| Phase | Scope | Status |
|---|---|---|
| 0 | 201 basics, daily attendance, accounts (admin, HR, employee), offline, install | Built |
| 1 | Company setup (departments, cost centers, pay groups, cut-offs), pay history, bank details, audit log, more roles (manager, timekeeper, payroll, approver) | Next |
| 2 | Shifts, holiday calendar, time in/out, lates, undertime, night differential, manual corrections with maker-checker | Planned |
| 3 | Leave (PTO, custom types, accrual), leave and overtime filing and approval | Planned |
| 4 | Payroll engine: earnings, deductions, loans and advances, SSS, PhilHealth, Pag-IBIG, withholding tax, draft, approval, lock, payslips, register | Planned |
| 5 | 13th month, retro pay, final pay, annualization, Form 2316 (payroll master uploads signed copy), bank files, government reports, GL export | Planned |

## Needs a decision
- One company, or several companies (multi-tenant)? Affects every table, so decide before Phase 1.

## Limits on free plans (to confirm when reached)
- Biometric terminals need a device or bridge that can send logs to the API. Web clock-in comes first.
- Scanned documents and signed 2316 PDFs need file storage; D1 rows are limited to 2 MB.
- Bank file formats need each bank's specification.

## Conflicts in the blueprint
- De minimis: the Section 11 table (rice 2,000, laundry 300, uniform 6,000) is outdated. Secondary sources report RR 29-2025 (effective 2026-01-06): rice 2,500/month, laundry 400/month, uniform 8,000/year, medical 12,000/year, gifts 6,000/year. Verify against the BIR text before coding.
- Form 2316: one part lets employees generate it, another forbids this. Use the stricter rule (download only).
- All other rates and multipliers are unverified. Check official sources before Phase 4.
