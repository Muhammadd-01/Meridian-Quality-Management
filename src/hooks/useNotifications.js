import { useMemo, useCallback, useEffect, useState } from 'react';
import { differenceInCalendarDays, parseISO, isValid } from 'date-fns';
import useLocalStorage from './useLocalStorage';
import useCollection from './useCollection';
import { AUDIT_LOG_KEY, NOTIFICATION_STATE_KEY, ACTION_LABELS } from '../lib/auditLog';
import { useSettings } from '../lib/settings';
import { isPathVisible, visibleTarget } from '../app/features';
import { useAuth } from '../lib/auth';
import { ENTITIES } from '../data/entities';
import { loadRemoteCollection } from '../lib/remoteCollections';
import { callReminderAt } from '../lib/calls';
import { taskReminderAt } from '../lib/tasks';

/** How often time-based alerts are re-checked and assigned work is re-fetched. */
const REFRESH_MS = 60_000;
const sameName = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

const toDate = (s) => {
  if (!s) return null;
  const d = parseISO(String(s).slice(0, 10));
  return isValid(d) ? d : null;
};

/**
 * Notifications are derived, never invented:
 *  - record changes come from the audit log (real edits made in this browser);
 *  - deadline alerts come from task due dates and quotation expiry dates;
 *  - assignment alerts come from tasks, daily tasks and follow-ups that
 *    someone else assigned to the signed-in user;
 *  - reminder alerts come from the user's due reminders and scheduled-call
 *    reminders.
 */
export default function useNotifications() {
  const [log] = useLocalStorage(AUDIT_LOG_KEY, []);
  const [state, setState] = useLocalStorage(NOTIFICATION_STATE_KEY, { readIds: [] });
  const [tasks] = useCollection('tasks');
  const [quotations] = useCollection('quotations');
  const [reminders] = useCollection('reminders');
  const [dailyTasks] = useCollection('dailyTasks');
  const [followUps] = useCollection('followUps');
  const [callLog] = useCollection('callLog');
  const [settings] = useSettings();
  const { user } = useAuth();
  const myId = user?.id;
  const prefs = settings.notifications;
  const [now, setNow] = useState(() => new Date());

  // Keep alerts current while the app stays open: re-check due times and pull
  // in work that teammates assigned since the last load.
  useEffect(() => {
    const t = setInterval(() => {
      setNow(new Date());
      ['tasks', 'dailyTasks', 'followUps', 'reminders', 'callLog'].forEach(k => {
        if (ENTITIES[k]?.remote) loadRemoteCollection(ENTITIES[k]);
      });
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, []);

  const items = useMemo(() => {
    const today = now;
    const list = [];
    const me = settings.profile.name;

    // Work someone else assigned to me (new id per assignee, so a re-assignment notifies again).
    const assigned = (records, nameField, path, label, titleOf, detailOf, visiblePath = path) => {
      if (!isPathVisible(visiblePath)) return;
      records.forEach(r => {
        if (!sameName(r[nameField], me) || !r.createdBy || r.createdBy === myId) return;
        const title = titleOf(r);
        list.push({
          id: `assigned:${path}:${r.id}:${String(r[nameField]).trim().toLowerCase()}`,
          kind: 'info',
          title: `${label} assigned to you: ${title}`,
          detail: detailOf(r),
          at: r.createdAt || r.updatedAt || today.toISOString(),
          to: `${path}?q=${encodeURIComponent(title)}`,
        });
      });
    };
    assigned(tasks.filter(t => t.status !== 'Completed'), 'assignedTo', '/projects/tasks', 'Task', t => t.title,
      t => [t.project, t.dueDate ? `Due ${t.dueDate}` : ''].filter(Boolean).join(' · '));
    assigned(dailyTasks.filter(t => t.status !== 'Done'), 'assignee', '/team/daily-tasks', 'Daily task', t => t.title,
      t => [t.department, t.date, t.dueTime ? `by ${t.dueTime}` : ''].filter(Boolean).join(' · '));
    assigned(followUps.filter(f => f.status !== 'Done'), 'owner', '/team/follow-ups', 'Follow-up', f => f.title,
      f => [f.contact, f.company, f.due ? `Due ${String(f.due).slice(0, 10)}` : ''].filter(Boolean).join(' · '));

    // Reminders for scheduled calls (Call Center).
    if (isPathVisible('/crm/call-center')) {
      callLog.forEach(c => {
        const remindAt = callReminderAt(c);
        if (!remindAt || remindAt > today || (c.owner && !sameName(c.owner, me))) return;
        const start = new Date(c.startAt);
        list.push({
          id: `call-reminder:${c.id}:${c.startAt}:${c.reminder}`,
          kind: 'warning',
          title: `Call reminder: ${c.subject || 'Scheduled call'}`,
          detail: `${start <= today ? 'Was due' : 'Starts'} ${start.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${c.callFor ? ` · ${c.callFor}` : ''}`,
          at: remindAt.toISOString(),
          to: `/crm/call-center`,
        });
      });
    }

    // Task reminders: the task owner is alerted from the reminder time set on the task.
    if (isPathVisible('/projects/tasks')) {
      tasks.forEach(t => {
        const remindAt = taskReminderAt(t);
        if (!remindAt || remindAt > today || (t.assignedTo && !sameName(t.assignedTo, me))) return;
        list.push({
          id: `task-reminder:${t.id}:${t.reminderAt}`,
          kind: 'warning',
          title: `Task reminder: ${t.title}`,
          detail: [t.dueDate && `Due ${t.dueDate}`, t.name, t.relatedTo].filter(Boolean).join(' · '),
          at: remindAt.toISOString(),
          to: `/projects/tasks?q=${encodeURIComponent(t.title)}`,
        });
      });
    }

    // Alerts for hidden features (tasks, quotations, reminders) are not raised.
    if (prefs.deadlines && isPathVisible('/projects/tasks')) {
      tasks.forEach(t => {
        const due = toDate(t.dueDate);
        if (!due || t.status === 'Completed') return;
        const days = differenceInCalendarDays(due, today);
        if (days < 0) {
          list.push({ id: `task-overdue:${t.id}:${t.dueDate}`, kind: 'danger', title: `Task overdue: ${t.title}`, detail: `${Math.abs(days)} day(s) past due · ${t.assignedTo || 'Unassigned'}`, at: due.toISOString(), to: `/projects/tasks?q=${encodeURIComponent(t.title)}` });
        } else if (days <= 3) {
          list.push({ id: `task-due:${t.id}:${t.dueDate}`, kind: 'warning', title: `Task due ${days === 0 ? 'today' : `in ${days} day(s)`}: ${t.title}`, detail: t.relatedTo || t.project, at: today.toISOString(), to: `/projects/tasks?q=${encodeURIComponent(t.title)}` });
        }
      });
    }

    if (prefs.quotationExpiry && isPathVisible('/sales-analytics/quotations')) {
      quotations.forEach(q => {
        const exp = toDate(q.expiryDate);
        if (!exp || q.status !== 'Sent') return;
        const days = differenceInCalendarDays(exp, today);
        if (days <= 7) {
          list.push({ id: `quote-exp:${q.id}:${q.expiryDate}`, kind: days < 0 ? 'danger' : 'warning', title: days < 0 ? `Quotation expired: ${q.quoteNumber}` : `Quotation expires in ${days} day(s): ${q.quoteNumber}`, detail: q.customer, at: exp.toISOString(), to: `/sales-analytics/quotations?q=${encodeURIComponent(q.quoteNumber)}` });
        }
      });
    }

    if (prefs.deadlines && isPathVisible('/team/reminders')) {
      reminders.forEach(r => {
        if (r.done || !sameName(r.assignee, me) || new Date(r.remindAt) > today) return;
        const items = Array.isArray(r.checklist) ? r.checklist : [];
        const checklist = items.length ? `Checklist ${items.filter(i => i.done).length}/${items.length}` : '';
        list.push({ id: `reminder:${r.id}:${r.remindAt}`, kind: 'warning', title: `Reminder: ${r.title}`, detail: [r.note, checklist].filter(Boolean).join(' · ') || 'Due now', at: r.remindAt, to: '/team/reminders' });
      });
    }

    if (prefs.recordChanges) {
      // Changes to records of hidden features are left out; links follow redirects (Companies -> Accounts).
      (Array.isArray(log) ? log : []).filter(e => !e.path || visibleTarget(e.path)).slice(0, 30).forEach(e => {
        const target = e.path ? (e.recordName ? `${e.path}?q=${encodeURIComponent(e.recordName)}` : e.path) : '/audit-log';
        list.push({
          id: e.id,
          kind: e.action === 'deleted' ? 'danger' : e.action === 'created' || e.action === 'imported' ? 'success' : 'info',
          title: `${ACTION_LABELS[e.action] || e.action} ${e.entityLabel?.toLowerCase() || 'record'}${e.recordName ? `: ${e.recordName}` : ''}`,
          detail: [e.details, e.actor].filter(Boolean).join(' · '),
          at: e.at,
          to: visibleTarget(target) || undefined,
        });
      });
    }

    return list.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }, [log, tasks, quotations, reminders, dailyTasks, followUps, callLog, myId, now, settings.profile.name, prefs.deadlines, prefs.quotationExpiry, prefs.recordChanges]);

  const readIds = useMemo(() => new Set(state?.readIds || []), [state]);
  const withRead = useMemo(() => items.map(i => ({ ...i, read: readIds.has(i.id) })), [items, readIds]);
  const unreadCount = withRead.filter(i => !i.read).length;

  const markRead = useCallback((id) => {
    setState(prev => ({ readIds: Array.from(new Set([...(prev?.readIds || []), id])).slice(-1000) }));
  }, [setState]);

  const markAllRead = useCallback(() => {
    setState(prev => ({ readIds: Array.from(new Set([...(prev?.readIds || []), ...items.map(i => i.id)])).slice(-1000) }));
  }, [setState, items]);

  return { items: withRead, unreadCount, markRead, markAllRead };
}
