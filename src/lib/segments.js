/**
 * Customer segments, worked out from real accounts and their deals.
 *
 * A segment stores rules (flat `rule…` fields, so import/export and the audit
 * log handle them like any other field) and hand-picked accounts (`accountIds`).
 * Its accounts and figures are never stored: they are calculated here from the
 * live Accounts and Deals records.
 *
 * Deals store their account by name, so the two are matched by name. A company
 * that appears only on deals is included too, under the id `deal:<name>`; once
 * an account with that name is added, the account takes its place.
 */
export const normName = (s) => String(s ?? '').trim().toLowerCase();
const num = (v) => {
  const n = Number(v);
  return v === '' || v === null || v === undefined || !Number.isFinite(n) ? null : n;
};

export const DEAL_RULES = ['Has any deal', 'Has open deals', 'Has won deals', 'No deals'];
export const RULE_KEYS = ['ruleRelationship', 'ruleCategory', 'ruleIndustry', 'ruleCountry', 'ruleDeals', 'ruleMinValue', 'ruleMaxValue'];

const dealKey = (name) => `deal:${normName(name)}`;

/** Every account, plus companies named only on deals, each with its deal totals. */
export function buildAccountDirectory(accounts, deals) {
  const byName = new Map();
  const entry = (id, account, name) => ({
    id, account, name: String(name).trim(), deals: [], openDeals: 0, wonDeals: 0, open: 0, won: 0, value: 0,
  });
  const directory = [];
  (accounts || []).forEach((a) => {
    const key = normName(a?.name);
    if (!key) return;
    const e = entry(a.id, a, a.name);
    directory.push(e);
    // Two accounts with one name: its deals count once, on the first.
    if (!byName.has(key)) byName.set(key, e);
  });
  (deals || []).forEach((d) => {
    const key = normName(d?.company);
    if (!key) return;
    let e = byName.get(key);
    if (!e) {
      e = entry(dealKey(d.company), null, d.company);
      byName.set(key, e);
      directory.push(e);
    }
    const value = num(d.value) ?? 0;
    e.deals.push(d);
    if (d.stage === 'Closed Won') {
      e.wonDeals += 1;
      e.won += value;
    } else if (d.stage !== 'Closed Lost') {
      e.openDeals += 1;
      e.open += value;
    }
    e.value = e.won + e.open; // lost deals never count
  });
  return directory.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

export function hasRules(segment) {
  return RULE_KEYS.some((k) => String(segment?.[k] ?? '').trim() !== '');
}

/** True when the account meets every rule that is set (false when none is). */
export function matchesRules(segment, entry) {
  if (!hasRules(segment)) return false;
  const text = (rule, value) => !normName(rule) || normName(rule) === normName(value);
  const a = entry.account || {};
  if (!text(segment.ruleRelationship, a.relationship)) return false;
  if (!text(segment.ruleCategory, a.category)) return false;
  if (!text(segment.ruleIndustry, a.industry)) return false;
  if (!text(segment.ruleCountry, a.country)) return false;
  if (segment.ruleDeals === 'Has any deal' && !entry.deals.length) return false;
  if (segment.ruleDeals === 'Has open deals' && !entry.openDeals) return false;
  if (segment.ruleDeals === 'Has won deals' && !entry.wonDeals) return false;
  if (segment.ruleDeals === 'No deals' && entry.deals.length) return false;
  const min = num(segment.ruleMinValue);
  const max = num(segment.ruleMaxValue);
  return (min === null || entry.value >= min) && (max === null || entry.value <= max);
}

/** Accounts in the segment: those meeting its rules plus those picked by hand. */
export function segmentMembers(segment, directory) {
  const picked = new Set(Array.isArray(segment?.accountIds) ? segment.accountIds : []);
  return directory
    .map((e) => ({ ...e, picked: picked.has(e.id) || picked.has(dealKey(e.name)) }))
    .filter((e) => e.picked || matchesRules(segment, e));
}

export function segmentStats(segment, directory) {
  const members = segmentMembers(segment, directory);
  const sum = (key) => members.reduce((total, m) => total + m[key], 0);
  const value = sum('value');
  return {
    members,
    count: members.length,
    share: directory.length ? Math.round((members.length / directory.length) * 1000) / 10 : 0,
    open: sum('open'),
    won: sum('won'),
    value,
    average: members.length ? Math.round(value / members.length) : 0,
  };
}

/** The rules as one readable line, or '' when there are none. */
export function describeRules(segment) {
  const min = num(segment?.ruleMinValue);
  const max = num(segment?.ruleMaxValue);
  const sar = (n) => `SAR ${n.toLocaleString('en-US')}`;
  let range = '';
  if (min !== null && max !== null) range = `Deal value ${sar(min)} – ${sar(max)}`;
  else if (min !== null) range = `Deal value from ${sar(min)}`;
  else if (max !== null) range = `Deal value up to ${sar(max)}`;
  return [
    segment?.ruleRelationship, segment?.ruleCategory, segment?.ruleIndustry, segment?.ruleCountry, segment?.ruleDeals, range,
  ].filter(Boolean).join(' · ');
}
