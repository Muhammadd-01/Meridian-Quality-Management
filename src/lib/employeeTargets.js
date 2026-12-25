/**
 * Employee Targets: periods, target totals and attainment.
 *
 * A target record is for one employee and one month (YYYY-MM) and holds up to
 * four numbers: revenue (SAR won), dealsWon, newDeals and followUps. A quarter
 * or year adds up the months in it. A metric with no target in any month of
 * the period has no target (null), which is different from a target of 0.
 *
 * Achieved figures come from the API (/target-progress), which totals the
 * deals, follow-ups and activities of each user in the period.
 */
import { addMonths, endOfMonth, endOfQuarter, endOfYear, format, startOfMonth, startOfQuarter, startOfYear } from 'date-fns';

export const METRICS = [
  { key: 'revenue', label: 'Revenue won', short: 'Revenue', money: true,
    help: 'Value of deals moved to Closed Won in the period.' },
  { key: 'dealsWon', label: 'Deals won', short: 'Deals won',
    help: 'Number of deals moved to Closed Won in the period.' },
  { key: 'newDeals', label: 'New deals', short: 'New deals',
    help: 'Deals created in the period.' },
  { key: 'followUps', label: 'Follow-ups & activities', short: 'Follow-ups',
    help: 'Follow-ups marked Done and activities marked Completed in the period.' },
];

export const PERIOD_TYPES = [
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
];

const ymd = (d) => format(d, 'yyyy-MM-dd');
export const monthKey = (d) => format(d, 'yyyy-MM');

/** First and last day of the period containing `anchor`, its months and a label. */
export function periodRange(type, anchor) {
  const start = type === 'year' ? startOfYear(anchor) : type === 'quarter' ? startOfQuarter(anchor) : startOfMonth(anchor);
  const end = type === 'year' ? endOfYear(anchor) : type === 'quarter' ? endOfQuarter(anchor) : endOfMonth(anchor);
  const months = [];
  for (let m = start; m <= end; m = addMonths(m, 1)) months.push(monthKey(m));
  const label = type === 'year' ? format(start, 'yyyy')
    : type === 'quarter' ? `Q${Math.floor(start.getMonth() / 3) + 1} ${format(start, 'yyyy')}`
      : format(start, 'MMMM yyyy');
  return { from: ymd(start), to: ymd(end), months, label };
}

/** The same kind of period, `step` periods earlier (-1) or later (1). */
export function shiftPeriod(type, anchor, step) {
  return addMonths(anchor, step * (type === 'year' ? 12 : type === 'quarter' ? 3 : 1));
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Target totals for one employee over the given months; null where none was set. */
export function targetTotals(targets, employeeId, months) {
  const inPeriod = targets.filter(t => t?.employeeId === employeeId && months.includes(t.month));
  return Object.fromEntries(METRICS.map(({ key }) => {
    const values = inPeriod.map(t => num(t[key])).filter(v => v !== null);
    return [key, values.length ? values.reduce((s, v) => s + v, 0) : null];
  }));
}

/** Achieved as a whole percentage of target; null with no target, or a target of 0. */
export function attainment(achieved, target) {
  if (target === null || target === undefined || !(target > 0)) return null;
  return Math.round((Number(achieved || 0) / target) * 100);
}

/** On track, behind or off track for a percentage, given how far through the period we are. */
export function paceStatus(pct, elapsedShare) {
  if (pct === null) return null;
  if (pct >= 100) return 'Met';
  const expected = Math.max(0, Math.min(1, elapsedShare)) * 100;
  if (pct >= expected * 0.9) return 'On track';
  if (pct >= expected * 0.6) return 'Behind';
  return 'At risk';
}

/** How much of the period has passed (0 before it starts, 1 after it ends). */
export function elapsedShare(from, to, now = new Date()) {
  const start = new Date(`${from}T00:00`);
  const end = new Date(`${to}T23:59:59`);
  if (now <= start) return 0;
  if (now >= end) return 1;
  return (now - start) / (end - start);
}

/**
 * One row per person: achieved figures, target totals and attainment per metric.
 * `progress` rows are from /target-progress (userId, fullName, revenue, …).
 */
export function buildRows(progress, targets, months) {
  return progress.map((p) => {
    const target = targetTotals(targets, p.userId, months);
    const achieved = Object.fromEntries(METRICS.map(({ key }) => [key, Number(p[key] || 0)]));
    const pct = Object.fromEntries(METRICS.map(({ key }) => [key, attainment(achieved[key], target[key])]));
    const set = METRICS.filter(m => target[m.key] !== null);
    const overall = set.length && set.every(m => pct[m.key] !== null)
      ? Math.round(set.reduce((s, m) => s + pct[m.key], 0) / set.length)
      : null;
    return { userId: p.userId, name: p.fullName || 'Unnamed user', role: p.appRole, isActive: p.isActive !== false, achieved, target, pct, overall, hasTarget: set.length > 0 };
  });
}

/** Checks a target form; returns an error message or null. */
export function checkTargetForm(form) {
  if (!form.employeeId) return 'Choose the employee.';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.month || '')) return 'Choose the month.';
  const values = METRICS.map(m => String(form[m.key] ?? '').trim());
  if (values.every(v => v === '')) return 'Enter at least one target.';
  for (const [i, v] of values.entries()) {
    if (v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return `${METRICS[i].label} must be a number of 0 or more.`;
    if (METRICS[i].key !== 'revenue' && !Number.isInteger(n)) return `${METRICS[i].label} must be a whole number.`;
  }
  return null;
}

/** The numbers of a target form, blank fields left out. */
export function targetValues(form) {
  return Object.fromEntries(METRICS
    .map(m => [m.key, String(form[m.key] ?? '').trim()])
    .filter(([, v]) => v !== '')
    .map(([k, v]) => [k, Number(v)]));
}
