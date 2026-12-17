import { addMinutes } from 'date-fns';

/** Scheduled-call reminder options: label -> minutes before the call start. */
export const CALL_REMINDERS = {
  None: null,
  'At time of call': 0,
  '5 minutes before': 5,
  '10 minutes before': 10,
  '15 minutes before': 15,
  '30 minutes before': 30,
  '1 hour before': 60,
  '1 day before': 1440,
};

/** When a scheduled call's reminder is due (null when it has none). */
export function callReminderAt(call) {
  const minutes = CALL_REMINDERS[call.reminder];
  if (minutes == null || call.status !== 'Scheduled' || !call.startAt) return null;
  return addMinutes(new Date(call.startAt), -minutes);
}
