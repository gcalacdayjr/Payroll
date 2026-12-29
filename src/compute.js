// Payroll computation. Money is in centavos.
// RATES apply to pay dates from `from`; append a new entry when an agency changes them.
export const RATES = [{
  from: '2025-01-01',
  sss: { min: 500000, max: 3500000, step: 50000, ee: 0.05, er: 0.10, ecLow: 1000, ecHigh: 3000, ecAt: 1500000 },
  philhealth: { floor: 1000000, ceiling: 10000000, share: 0.025 },
  pagibig: { cap: 1000000, low: 150000, eeLow: 0.01, ee: 0.02, er: 0.02 },
  // BIR withholding tables (RR 11-2018 Annex E, from 2023): [over, fixed tax, rate on the excess], in pesos.
  tax: {
    day: [[685, 0, .15], [1096, 61.65, .2], [2192, 280.85, .25], [5479, 1102.6, .3], [21918, 6034.3, .35]],
    week: [[4808, 0, .15], [7692, 432.6, .2], [15385, 1971.2, .25], [38462, 7740.45, .3], [153846, 42355.65, .35]],
    semi: [[10417, 0, .15], [16667, 937.5, .2], [33333, 4270.7, .25], [83333, 16770.7, .3], [333333, 91770.7, .35]],
    month: [[20833, 0, .15], [33333, 1875, .2], [66667, 8541.8, .25], [166667, 33541.8, .3], [666667, 183541.8, .35]]
  }
}];
// Annual income tax (TRAIN, from 2023). Amount in centavos.
export function annualTax(taxable, rates = RATES[0]) {
  const table = [[250000, 0, .15], [400000, 22500, .2], [800000, 102500, .25], [2000000, 402500, .3], [8000000, 2202500, .35]];
  const row = table.findLast(r => taxable > r[0] * 100);
  return row ? Math.round(row[1] * 100 + (taxable - row[0] * 100) * row[2]) : 0;
}
export const frequency = scheme => scheme === 'day' ? 'day' : scheme === 'week' ? 'week' : scheme.includes(',') ? 'semi' : 'month';
const weekday = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();

// Monthly-paid staff work Monday to Friday. Others have one rest day, set in the 201 file.
export const isRest = (date, type, restDay) => type === 'monthly' ? ['saturday', 'sunday'].includes(weekday(date)) : weekday(date) === restDay;
export const workDaysPerYear = (type, profile) => +profile.work_days_per_year || (type === 'monthly' ? 261 : 313);

export function withholding(taxable, freq, rates = RATES[0]) {
  const row = rates.tax[freq].findLast(r => taxable > r[0] * 100);
  return row ? Math.round(row[1] * 100 + (taxable - row[0] * 100) * row[2]) : 0;
}
// Monthly contributions for a monthly basic salary.
export function contributions(monthly, rates = RATES[0]) {
  const { sss, philhealth: ph, pagibig: hd } = rates;
  const msc = Math.min(sss.max, Math.max(sss.min, Math.floor((monthly + sss.step / 2) / sss.step) * sss.step));
  const base = Math.min(ph.ceiling, Math.max(ph.floor, monthly)), fund = Math.min(hd.cap, monthly);
  return {
    sss: [msc * sss.ee, msc * sss.er + (msc < sss.ecAt ? sss.ecLow : sss.ecHigh)],
    philhealth: [base * ph.share, base * ph.share],
    pagibig: [fund * (fund <= hd.low ? hd.eeLow : hd.ee), fund * hd.er]
  };
}

// days: dates being paid. records: attendance by date. holiday(date): 'regular', 'special' or ''.
// share: days paid / days in the period (used for monthly salaries).
export function payslip({ employee, profile, days, records, paidLeave, holiday, freq, share, rates = RATES[0] }) {
  const rate = employee.rate_centavos, type = employee.pay_type;
  const factor = workDaysPerYear(type, profile);
  const count = { workdays: 0, absent: 0, unrecorded: 0 };
  const daily = type === 'daily' ? rate : type === 'hourly' ? rate * 8 : rate * 12 / factor;
  const hourly = daily / 8, monthly = type === 'monthly' ? rate : daily * factor / 12;
  const periods = { semi: 2, month: 1, week: 52 / 12, day: factor / 12 }[freq];
  const add = { basic: 0, overtime: 0, premium: 0, night: 0, absences: 0, lateness: 0 };
  if (type === 'monthly') add.basic = (freq === 'day' ? daily * days.length : monthly / periods * share);
  for (const d of days) {
    const r = records.get(d), special = holiday(d) === 'special', regular = holiday(d) === 'regular';
    const rest = isRest(d, type, profile.rest_day), worked = r?.status === 'present';
    const onLeave = r?.status === 'leave' && paidLeave.has(d);
    if (type === 'monthly') {
      // Only Monday to Friday can be absent; holidays are not deducted.
      if (!rest && !regular && !special) {
        count.workdays++;
        if (r?.status === 'absent' || (r?.status === 'leave' && !paidLeave.has(d))) { add.absences += daily; count.absent++; }
        else if (!r) count.unrecorded++;
      }
    } else if (worked || onLeave || (regular && !rest)) add.basic += daily;
    if (!worked) continue;
    // Extra pay on top of basic for work on rest days and holidays.
    const extra = regular ? (rest ? 1.6 : 1) : special ? (rest ? 0.5 : 0.3) : rest ? 0.3 : 0;
    add.premium += daily * (type === 'monthly' && rest && !regular ? 1 + extra : extra);
    const otRate = regular ? (rest ? 3.38 : 2.6) : special ? (rest ? 1.95 : 1.69) : rest ? 1.69 : 1.25;
    add.overtime += hourly * otRate * (r.ot_minutes || 0) / 60;
    add.night += hourly * (1 + extra) * 0.1 * (r.night_minutes || 0) / 60;
    add.lateness += hourly * ((r.late_minutes || 0) + (r.undertime_minutes || 0)) / 60;
  }
  // Absent the whole period means no basic pay; absences never exceed it.
  if (type === 'monthly') add.absences = count.workdays && count.absent === count.workdays ? add.basic : Math.min(add.absences, add.basic);
  for (const k in add) add[k] = Math.round(add[k]);
  const gross = add.basic + add.overtime + add.premium + add.night - add.absences - add.lateness;
  // The month's contributions are spread over its pay periods, only where there is pay.
  const month = contributions(monthly, rates);
  const portion = gross <= 0 ? 0 : freq === 'day' ? days.length / (factor / 12) : share / periods;
  const part = i => Object.fromEntries(Object.entries(month).map(([k, v]) => [k, Math.round(v[i] * portion)]));
  const employeeShare = part(0), employerShare = part(1);
  const taxable = Math.max(0, gross - Object.values(employeeShare).reduce((a, b) => a + b, 0));
  const tax = profile.minimum_wage_earner ? 0 : withholding(taxable, freq, rates);
  const deductions = { ...employeeShare, tax };
  return { ...add, ...count, gross, deductions, employer: employerShare, taxable,
    net: gross - Object.values(deductions).reduce((a, b) => a + b, 0) };
}
