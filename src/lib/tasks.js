import { addDays, addMonths, addWeeks, addYears, format, parseISO } from 'date-fns';

export const TASK_STATUSES = ['Not Started', 'Deferred', 'In Progress', 'Completed', 'Waiting for input'];
export const TASK_PRIORITIES = ['Highest', 'High', 'Normal', 'Low', 'Lowest'];
export const TASK_REPEATS = ['Daily', 'Weekly', 'Monthly', 'Yearly'];

// Tasks saved before the current status / priority lists are shown with the nearest current value.
const OLD_STATUS = { 'To Do': 'Not Started', Backlog: 'Not Started', Review: 'Waiting for input' };
const OLD_PRIORITY = { Critical: 'Highest', Medium: 'Normal' };

export function normalizeTask(t) {
  return {
    ...t,
    status: TASK_STATUSES.includes(t.status) ? t.status : (OLD_STATUS[t.status] || 'Not Started'),
    priority: TASK_PRIORITIES.includes(t.priority) ? t.priority : (OLD_PRIORITY[t.priority] || 'Normal'),
  };
}

/** When the task's reminder should fire, or null. Only open tasks with a reminder set. */
export function taskReminderAt(t) {
  if (!t?.reminderAt || t.status === 'Completed') return null;
  const at = new Date(t.reminderAt);
  return Number.isNaN(at.getTime()) ? null : at;
}

const STEP = { Daily: addDays, Weekly: addWeeks, Monthly: addMonths, Yearly: addYears };

/** The next copy of a repeating task once it is completed, or null. */
export function nextRepeat(t, newId) {
  const step = STEP[t.repeat];
  if (!step || !t.dueDate) return null;
  const due = format(step(parseISO(t.dueDate), 1), 'yyyy-MM-dd');
  let reminderAt = '';
  if (t.reminderAt) reminderAt = step(new Date(t.reminderAt), 1).toISOString();
  const { createdBy, createdAt, updatedAt, ...rest } = t; // eslint-disable-line no-unused-vars
  return {
    ...rest, id: newId, status: 'Not Started', dueDate: due, reminderAt, progress: 0, loggedHours: 0,
    subtasks: (t.subtasks || []).map(s => ({ ...s, done: false })), comments: [],
  };
}
