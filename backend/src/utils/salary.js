import { round2 } from './validation.js';

export const daysInMonth = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** The salary that applied in `month`: the newest rate starting in or before it. */
export function rateForMonth(rates, month) {
  return (
    [...(rates || [])]
      .filter((r) => r.from <= month)
      .sort((a, b) => b.from.localeCompare(a.from))[0] || null
  );
}

/**
 * One month's salary for one person.
 * Monthly: the full amount, less a day's pay per absent day (half for a half day).
 *   Only days the owner marked absent are cut; a day without a login may be a weekly off.
 * Daily: the rate for every day worked, half for a half day.
 *   A day counts as worked when the owner marked it, or when the person signed in or billed.
 */
export function salaryFor({ month, rate, marks = {}, activeDays = [], entries = [] }) {
  const days = { ...Object.fromEntries(activeDays.map((d) => [d, 'present'])), ...marks };
  const count = (status) => Object.values(days).filter((s) => s === status).length;
  const present = count('present');
  const half = count('half');
  const absent = count('absent');

  const amount = Number(rate?.amount || 0);
  const isDaily = rate?.type === 'daily';
  const perDay = isDaily ? amount : amount / daysInMonth(month);
  const base = round2(isDaily ? perDay * (present + half / 2) : amount);
  const absentCut = isDaily ? 0 : round2(Math.min(base, perDay * (absent + half / 2)));

  const sum = (type) =>
    round2(entries.filter((e) => e.type === type).reduce((s, e) => s + Number(e.amount || 0), 0));
  const bonus = sum('bonus');
  const deduction = sum('deduction');
  const advance = sum('advance');
  const paid = sum('payment');
  const net = round2(base - absentCut + bonus - deduction);

  return {
    present, half, absent, days,
    perDay: round2(perDay), base, absentCut, bonus, deduction, net, advance, paid,
    due: round2(net - advance - paid),
  };
}
