/**
 * The latest follow-up on a deal.
 *
 * Follow-ups and activities are not linked to a deal, only to a company, so the
 * recorded follow-ups of a deal are those for its company: follow-ups marked Done
 * and activities marked Completed. (Every deal of that company shares them.)
 *
 * A user can also type the last follow-up on the deal itself (`lastFollowUp` and
 * `lastFollowUpDate`). That never changes the recorded history. Whichever of the
 * two is newer is shown; on the same day the typed one wins.
 */
import { format, isValid } from 'date-fns';
import { normName } from './segments';

const toDate = (v) => {
  if (!v) return null;
  // Date-only strings are read as local days, like the date inputs that write them.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T00:00`) : new Date(v);
  return isValid(d) ? d : null;
};
const dayOf = (d) => format(d, 'yyyy-MM-dd');

/** Recorded follow-ups for the deal's company, newest first. */
export function recordedFollowUps(deal, { followUps = [], activities = [], accounts = [] } = {}) {
  const company = normName(deal?.company);
  if (!company) return [];
  const accountIds = new Set(accounts.filter(a => normName(a?.name) === company).map(a => a.id));
  const items = [];

  followUps.forEach((f) => {
    if (f?.status !== 'Done' || normName(f.company) !== company) return;
    const date = toDate(f.due);
    if (!date) return;
    const outcome = String(f.outcome || '').trim();
    items.push({
      date, day: dayOf(date), source: 'Follow-ups',
      text: outcome && outcome !== 'Completed' ? `${f.title} — ${outcome}` : f.title,
    });
  });

  activities.forEach((a) => {
    if (a?.status !== 'Completed') return;
    const linked = a.companyId && accountIds.size ? accountIds.has(a.companyId) : normName(a.company) === company;
    if (!linked) return;
    const date = toDate(a.dateTime);
    if (!date) return;
    items.push({ date, day: dayOf(date), source: 'Activities', text: [a.type, a.title].filter(Boolean).join(': ') });
  });

  return items.sort((x, y) => y.date - x.date);
}

/** What the deal shows as its last follow-up, or null when there is none. */
export function latestFollowUp(deal, recorded) {
  const latest = recorded?.[0] || null;
  const typedDay = toDate(deal?.lastFollowUpDate) ? deal.lastFollowUpDate : '';
  const typedText = String(deal?.lastFollowUp || '').trim();
  const typed = typedDay || typedText ? { day: typedDay, text: typedText, source: 'Entered on the deal' } : null;
  if (!latest) return typed;
  if (!typed) return latest;
  if (!typed.day) return latest; // a typed note without a date can't be placed in time
  return typed.day >= latest.day ? typed : latest;
}
