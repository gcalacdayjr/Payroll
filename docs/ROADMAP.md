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

## Decisions (these override the blueprint)
### De minimis ceilings: RR 29-2025, effective 2026-01-06
| Benefit | Tax-exempt ceiling |
|---|---|
| Monetized unused vacation leave (private) | 12 days a year |
| Medical cash allowance to dependents | 2,000 a semester (333 a month) |
| Rice subsidy | 2,500 a month, or one 50 kg sack worth up to 2,500 |
| Uniform and clothing | 8,000 a year |
| Actual medical assistance | 12,000 a year |
| Laundry | 400 a month |
| Employee achievement awards | 12,000 a year |
| Christmas and anniversary gifts | 6,000 a year |
| Meal allowance, overtime or night shift | 30% of the regional basic minimum wage |
| CBA and productivity incentives | 12,000 a year combined |

Source: BIR digest of RR 29-2025 and published summaries. Store as effective-dated rows. Excess goes to the 90,000 "13th month and other benefits" cap.

### Form 2316
- Only the payroll master, or a user given that authority, generates the file and uploads the signed PDF.
- Employees can only download their own uploaded, signed PDF after release.
- The server enforces both rules. Signed PDFs must fit free storage (D1 rows are limited to 2 MB).

Other rates and multipliers are unverified. Check official sources before Phase 4.
