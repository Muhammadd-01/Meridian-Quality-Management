/**
 * CRM dashboard metrics. Pure functions over the four server-backed
 * collections (leads, deals, contacts, accounts) so every figure on the
 * dashboard is calculated from the records people actually enter.
 *
 * Dates: records carry `createdAt` from the server. When it is missing (an
 * optimistic record not yet reloaded) the record's own business date is used:
 * lastContact for leads, expectedClose for deals.
 */
import {
  addDays, addMonths, addWeeks, differenceInCalendarDays, format, isValid, parseISO,
  startOfMonth, startOfWeek, subDays,
} from 'date-fns';
import { leadSources, leadStatuses } from '../../data/leads';
import { DEAL_STAGES } from '../../data/entities';

export const PERIODS = [
  { id: '30', label: '30 days', days: 30 },
  { id: '90', label: '90 days', days: 90 },
  { id: '180', label: '6 months', days: 180 },
  { id: '365', label: '12 months', days: 365 },
  { id: 'all', label: 'All time', days: null },
];

export const OPEN_STAGES = DEAL_STAGES.filter(s => !s.startsWith('Closed'));

export const toDay = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : parseISO(String(v).slice(0, 10));
  return isValid(d) ? d : null;
};

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export const leadDate = (l) => toDay(l.createdAt) || toDay(l.lastContact);
export const dealDate = (d) => toDay(d.createdAt) || toDay(d.expectedClose);
export const closeDate = (d) => toDay(d.closedAt) || toDay(d.updatedAt) || toDay(d.expectedClose);
export const isWon = (d) => d.stage === 'Closed Won' || d.status === 'Won';
export const isLost = (d) => d.stage === 'Closed Lost' || d.status === 'Lost';
export const isOpen = (d) => !isWon(d) && !isLost(d);
export const dealValue = (d) => num(d.value);

const sum = (list, fn) => list.reduce((s, x) => s + fn(x), 0);
const within = (date, from, to) => !!date && (!from || date >= from) && date <= to;

/** Current and previous window for a period id. `from` is null for "all time". */
export function periodRange(periodId, today = new Date(new Date().toDateString())) {
  const days = PERIODS.find(p => p.id === periodId)?.days ?? null;
  if (!days) return { days: null, from: null, to: today, prevFrom: null, prevTo: null };
  const from = subDays(today, days - 1);
  const prevTo = subDays(from, 1);
  return { days, from, to: today, prevFrom: subDays(prevTo, days - 1), prevTo };
}

/** % change, or null when there is no baseline to compare against. */
export function delta(current, previous) {
  if (previous === null || previous === undefined || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/**
 * Time buckets for trend charts: 12 weeks for short periods, otherwise 12
 * months, always ending with the bucket that contains today.
 */
export function buckets(periodId, today = new Date()) {
  const weekly = periodId === '30' || periodId === '90';
  const count = 12;
  const out = [];
  if (weekly) {
    const last = startOfWeek(today, { weekStartsOn: 1 });
    for (let i = count - 1; i >= 0; i -= 1) {
      const start = addWeeks(last, -i);
      out.push({ key: format(start, 'yyyy-ww'), start, end: addDays(addWeeks(start, 1), -1), label: format(start, 'MMM d'), long: `Week of ${format(start, 'MMM d, yyyy')}` });
    }
  } else {
    const last = startOfMonth(today);
    for (let i = count - 1; i >= 0; i -= 1) {
      const start = addMonths(last, -i);
      out.push({ key: format(start, 'yyyy-MM'), start, end: addDays(addMonths(start, 1), -1), label: format(start, 'MMM'), long: format(start, 'MMMM yyyy') });
    }
  }
  return { unit: weekly ? 'week' : 'month', list: out };
}

const bucketOf = (list, date) => (date ? list.findIndex(b => date >= b.start && date <= b.end) : -1);

export function computeDashboard({ leads = [], deals = [], contacts = [], accounts = [] }, periodId) {
  const range = periodRange(periodId);
  const { from, to, prevFrom, prevTo } = range;
  const inCur = (d) => within(d, from, to);
  const inPrev = (d) => !!prevFrom && within(d, prevFrom, prevTo);

  // ---- Deals -----------------------------------------------------------------
  const open = deals.filter(isOpen);
  const won = deals.filter(isWon);
  const lost = deals.filter(isLost);
  const openValue = sum(open, dealValue);
  const weighted = sum(open, d => dealValue(d) * Math.min(100, Math.max(0, num(d.probability))) / 100);

  const wonCur = won.filter(d => inCur(closeDate(d)));
  const wonPrev = won.filter(d => inPrev(closeDate(d)));
  const lostCur = lost.filter(d => inCur(closeDate(d)));
  const lostPrev = lost.filter(d => inPrev(closeDate(d)));
  const wonValue = sum(wonCur, dealValue);
  const wonValuePrev = sum(wonPrev, dealValue);
  const decided = wonCur.length + lostCur.length;
  const winRate = decided ? (wonCur.length / decided) * 100 : null;
  const decidedPrev = wonPrev.length + lostPrev.length;
  const winRatePrev = decidedPrev ? (wonPrev.length / decidedPrev) * 100 : null;
  const avgWon = wonCur.length ? wonValue / wonCur.length : 0;
  const avgWonPrev = wonPrev.length ? wonValuePrev / wonPrev.length : null;

  const newDeals = deals.filter(d => inCur(dealDate(d)));
  const newDealsPrev = deals.filter(d => inPrev(dealDate(d)));

  // ---- Leads -----------------------------------------------------------------
  const leadsCur = leads.filter(l => inCur(leadDate(l)));
  const leadsPrev = leads.filter(l => inPrev(leadDate(l)));
  const leadPool = from ? leadsCur : leads;

  // Funnel: leads that reached at least each stage (Lost leads count only as "all leads").
  const stageIdx = (s) => leadStatuses.indexOf(s);
  const funnelSteps = leadStatuses.filter(s => s !== 'Lost');
  const funnel = funnelSteps.map((status, i) => ({
    status,
    label: i === 0 ? 'All leads' : status,
    count: i === 0 ? leadPool.length : leadPool.filter(l => l.status !== 'Lost' && stageIdx(l.status) >= i).length,
  }));
  const leadsWon = leadPool.filter(l => l.status === 'Won').length;
  const leadConversion = leadPool.length ? (leadsWon / leadPool.length) * 100 : null;

  const sourceCounts = new Map();
  leadPool.forEach(l => {
    const src = leadSources.includes(l.source) ? l.source : 'Other';
    sourceCounts.set(src, (sourceCounts.get(src) || 0) + 1);
  });
  // Fixed order so a source keeps its colour whatever the period.
  const sources = leadSources
    .map(name => ({ name, value: sourceCounts.get(name) || 0, value2: sum(leadPool.filter(l => (leadSources.includes(l.source) ? l.source : 'Other') === name), l => num(l.dealValue)) }))
    .filter(s => s.value > 0);

  // ---- Pipeline by stage -----------------------------------------------------
  const stages = OPEN_STAGES.map(stage => {
    const list = open.filter(d => (d.stage || 'Lead') === stage);
    return {
      stage,
      count: list.length,
      value: sum(list, dealValue),
      weighted: sum(list, d => dealValue(d) * num(d.probability) / 100),
    };
  });

  // ---- Trend -----------------------------------------------------------------
  const { unit, list: bucketList } = buckets(periodId);
  const trend = bucketList.map(b => ({ ...b, created: 0, won: 0, leads: 0, createdCount: 0, wonCount: 0 }));
  deals.forEach(d => {
    const i = bucketOf(bucketList, dealDate(d));
    if (i >= 0) { trend[i].created += dealValue(d); trend[i].createdCount += 1; }
    if (isWon(d)) {
      const j = bucketOf(bucketList, closeDate(d));
      if (j >= 0) { trend[j].won += dealValue(d); trend[j].wonCount += 1; }
    }
  });
  leads.forEach(l => {
    const i = bucketOf(bucketList, leadDate(l));
    if (i >= 0) trend[i].leads += 1;
  });

  // ---- Owners leaderboard ----------------------------------------------------
  const owners = new Map();
  const ownerRow = (name) => {
    const key = String(name || '').trim() || 'Unassigned';
    if (!owners.has(key)) owners.set(key, { name: key, won: 0, wonCount: 0, open: 0, openCount: 0 });
    return owners.get(key);
  };
  wonCur.forEach(d => { const r = ownerRow(d.owner); r.won += dealValue(d); r.wonCount += 1; });
  open.forEach(d => { const r = ownerRow(d.owner); r.open += dealValue(d); r.openCount += 1; });
  const leaderboard = [...owners.values()]
    .sort((a, b) => (b.won - a.won) || (b.open - a.open))
    .slice(0, 6);

  // ---- Lost reasons ----------------------------------------------------------
  const reasons = new Map();
  (from ? lostCur : lost).forEach(d => {
    const r = d.lostReason || 'Not recorded';
    reasons.set(r, (reasons.get(r) || 0) + 1);
  });
  const lostReasons = [...reasons].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

  // ---- Accounts --------------------------------------------------------------
  const relOrder = ['Customer', 'Prospect', 'Partner', 'Supplier'];
  const relationships = relOrder
    .map(name => ({ name, value: accounts.filter(a => (a.relationship || 'Prospect') === name).length }))
    .filter(r => r.value > 0);
  const industryMap = new Map();
  accounts.forEach(a => {
    const k = String(a.industry || '').trim() || 'Unspecified';
    industryMap.set(k, (industryMap.get(k) || 0) + 1);
  });
  const industries = [...industryMap].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 5);
  const customers = accounts.filter(a => a.relationship === 'Customer').length;
  const activeContacts = contacts.filter(c => (c.status || 'Active') === 'Active').length;

  // ---- Lists -----------------------------------------------------------------
  const today = to;
  const closingSoon = open
    .map(d => ({ ...d, daysLeft: toDay(d.expectedClose) ? differenceInCalendarDays(toDay(d.expectedClose), today) : null }))
    .filter(d => d.daysLeft !== null && d.daysLeft >= 0 && d.daysLeft <= 45)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 5);
  const overdue = open
    .map(d => ({ ...d, daysLeft: toDay(d.expectedClose) ? differenceInCalendarDays(toDay(d.expectedClose), today) : null }))
    .filter(d => d.daysLeft !== null && d.daysLeft < 0)
    .sort((a, b) => dealValue(b) - dealValue(a));
  const staleLeads = leads
    .filter(l => !['Won', 'Lost'].includes(l.status) && toDay(l.lastContact) && differenceInCalendarDays(today, toDay(l.lastContact)) > 14)
    .length;

  // Sparklines: the trend series per KPI.
  const spark = {
    pipeline: trend.map(t => t.created),
    won: trend.map(t => t.won),
    leads: trend.map(t => t.leads),
    avg: trend.map(t => (t.wonCount ? t.won / t.wonCount : 0)),
  };

  return {
    range,
    unit,
    totals: { leads: leads.length, deals: deals.length, contacts: contacts.length, accounts: accounts.length, customers, activeContacts },
    kpis: {
      openValue, weighted, openCount: open.length,
      wonValue, wonValueDelta: delta(wonValue, wonValuePrev), wonCount: wonCur.length,
      winRate, winRateDelta: winRate !== null && winRatePrev !== null ? winRate - winRatePrev : null,
      wonDecided: wonCur.length, lostDecided: lostCur.length,
      newLeads: from ? leadsCur.length : leads.length, newLeadsDelta: delta(leadsCur.length, leadsPrev.length),
      newDeals: from ? newDeals.length : deals.length, newDealsDelta: delta(newDeals.length, newDealsPrev.length),
      avgWon, avgWonDelta: avgWonPrev ? delta(avgWon, avgWonPrev) : null,
      leadConversion,
    },
    spark,
    trend,
    stages,
    funnel,
    sources,
    leaderboard,
    lostReasons,
    relationships,
    industries,
    closingSoon,
    overdue,
    staleLeads,
  };
}

/** Compact SAR for axes and labels: SAR 1.2M, SAR 850K. */
export function compactMoney(v) {
  const n = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (n >= 1e9) return `${sign}SAR ${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
  if (n >= 1e6) return `${sign}SAR ${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e3) return `${sign}SAR ${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '')}K`;
  return `${sign}SAR ${Math.round(n).toLocaleString('en-US')}`;
}
