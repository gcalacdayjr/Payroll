// Holidays, shifts and time computation. No DOM access at load, so tests can run it.
// Proclamation No. 1427 (2027). Eid'l Fitr and Eid'l Adha are proclaimed later: add them under Company Setup.
const HOLIDAYS = Object.fromEntries([
  ...[['01-01', "New Year's Day"], ['03-25', 'Maundy Thursday'], ['03-26', 'Good Friday'], ['04-09', 'Araw ng Kagitingan'],
    ['05-01', 'Labor Day'], ['06-12', 'Independence Day'], ['08-30', 'National Heroes Day'], ['11-30', 'Bonifacio Day'],
    ['12-25', 'Christmas Day'], ['12-30', 'Rizal Day']].map(([d, n]) => [`2027-${d}`, `Regular holiday: ${n}`]),
  ...[['02-06', 'Chinese New Year'], ['03-27', 'Black Saturday'], ['08-21', 'Ninoy Aquino Day'], ['11-01', "All Saints' Day"],
    ['11-02', "All Souls' Day"], ['12-08', 'Immaculate Conception'], ['12-24', 'Christmas Eve'], ['12-31', 'Last Day of the Year']]
    .map(([d, n]) => [`2027-${d}`, `Special non-working day: ${n}`])
]);
globalThis.HOLIDAYS = HOLIDAYS; // the Worker imports this file too
const minutes = t => +t.slice(0, 2) * 60 + +t.slice(3);
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
// shift: { start: '08:00', end: '17:00', rest: 60 }. A time out at or before time in means the next day.
function computeTimes(timeIn, timeOut, shift, restDay) {
  const result = { late_minutes: 0, undertime_minutes: 0, ot_minutes: 0, night_minutes: 0 };
  if (!timeIn) return result;
  let from = minutes(timeIn), to = timeOut ? minutes(timeOut) : null;
  const start = shift && minutes(shift.start);
  let end = shift && minutes(shift.end);
  if (shift && end <= start) end += 1440;
  if (shift && from < start - 720) from += 1440;
  if (to !== null) while (to <= from) to += 1440;
  // Night work is 10 p.m. to 6 a.m.; the unpaid break is not subtracted from it.
  if (to !== null) result.night_minutes = [-120, 1320, 2760].reduce((n, s) => n + overlap(from, to, s, s + 480), 0);
  if (restDay) {
    if (to !== null) result.ot_minutes = Math.max(0, to - from - (shift?.rest ?? 60) - 480);
  } else if (shift) {
    result.late_minutes = Math.min(1440, Math.max(0, from - start));
    if (to !== null) {
      result.undertime_minutes = Math.min(1440, Math.max(0, end - to));
      result.ot_minutes = Math.min(1440, Math.max(0, to - end));
    }
  }
  return result;
}
