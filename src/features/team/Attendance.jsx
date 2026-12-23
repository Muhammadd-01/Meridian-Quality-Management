import React, { useEffect, useMemo, useState } from 'react';
import { format, subDays, isSunday, parseISO } from 'date-fns';
import {
  LogIn, LogOut, Coffee, Play, Users, Clock, AlarmClock, Plane, Building2, Home, MapPin, TimerReset, Sparkles,
  CalendarClock, Pencil, Trash2,
} from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import { useToast } from '../../components/ui/Toast';
import useCollection from '../../hooks/useCollection';
import { generateId } from '../../utils/format';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { SuggestInput, useUserNames } from '../sales-analytics/deals/DealFormModal';
import {
  MemberAvatar, ProgressRing, Pill, DeptChip, MiniStat, useTeamMembers, useNow,
} from './teamUi';

// Used for anyone a Manager, CEO or Admin has not set working hours for yet.
const LATE_AFTER = '09:15';
const TARGET_MIN = 8 * 60;
const SETS_HOURS = ['Admin', 'CEO', 'Manager'];
// Department shown for CRM users who are not on the Team page.
const NO_DEPARTMENT = 'No department';
// Names are compared without regard to capitals or extra spaces.
const nameKey = (name) => (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
const sameName = (a, b) => nameKey(a) === nameKey(b);

/**
 * A person's check-in for one day. A saved check-in carries the user id of whoever
 * made it, so it is matched by that id (a check-in typed under someone else's name
 * never counts as theirs); one not saved yet has no id and is matched by name.
 * `idOf(name)` gives a user's id, or null when they have no account.
 */
export function recordFor(records, name, dateKey, idOf) {
  const id = idOf(name);
  return records.find(r => r.date === dateKey
    && (r.createdBy ? !!id && r.createdBy === id : sameName(r.member, name)));
}

/**
 * CRM users this user may list (Admin, CEO, Manager; nobody for other roles), and
 * name → user id for them plus the signed-in user.
 */
function useCrmUsers() {
  const { user, can } = useAuth();
  const [users, setUsers] = useState([]);
  const canList = can('users.view');
  useEffect(() => {
    if (!canList) return undefined;
    let live = true;
    api.get('/users')
      .then(list => { if (live && Array.isArray(list)) setUsers(list); })
      .catch(() => {});
    return () => { live = false; };
  }, [canList]);
  return useMemo(() => {
    const ids = new Map();
    // Active accounts first, so a deactivated namesake never takes their place.
    [...users].sort((a, b) => Number(b.isActive !== false) - Number(a.isActive !== false)).forEach(u => {
      const key = nameKey(u.fullName);
      if (key && u.id && !ids.has(key)) ids.set(key, u.id);
    });
    if (user?.id && user?.fullName) ids.set(nameKey(user.fullName), user.id);
    return { users, idOf: (name) => ids.get(nameKey(name)) || null };
  }, [users, user?.id, user?.fullName]);
}
const MODES = [
  { id: 'Office', icon: Building2 },
  { id: 'Remote', icon: Home },
  { id: 'Client site', icon: MapPin },
];

const toMin = (t) => { if (!t) return 0; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hhmm = (d) => format(d, 'HH:mm');
const fmtDur = (min) => `${Math.floor(min / 60)}h ${String(Math.max(0, Math.round(min % 60))).padStart(2, '0')}m`;
const to12 = (t) => (t ? format(parseISO(`2000-01-01T${t}`), 'h:mm a') : '—');

/** Length of a working day from its check-in and check-out times (allows overnight shifts). */
const shiftMinutes = (shift) => {
  if (!shift?.checkIn || !shift?.checkOut) return TARGET_MIN;
  const d = toMin(shift.checkOut) - toMin(shift.checkIn);
  return d > 0 ? d : d + 24 * 60;
};

/** Minutes worked for a record (live when still checked in), minus breaks. */
function workedMinutes(rec, now) {
  if (!rec?.checkIn) return 0;
  const end = rec.checkOut ? toMin(rec.checkOut) : now.getHours() * 60 + now.getMinutes();
  const breaks = (rec.breaks || []).reduce((s, b) => s + ((b.end ? toMin(b.end) : now.getHours() * 60 + now.getMinutes()) - toMin(b.start)), 0);
  return Math.max(0, end - toMin(rec.checkIn) - breaks);
}

export default function Attendance() {
  const addToast = useToast();
  const now = useNow(1000);
  const { members: teamMembers, me, departmentOf } = useTeamMembers();
  const { users: crmUsers, idOf } = useCrmUsers();
  // Everyone on the Team page plus every active CRM user (once each), so people
  // added on the Users page appear here without being added to the Team page too.
  const members = useMemo(() => {
    const list = [...teamMembers];
    const seen = new Set(list.map(m => nameKey(m.name)));
    crmUsers.filter(u => u.isActive !== false).forEach(u => {
      const key = nameKey(u.fullName);
      if (!key || seen.has(key)) return;
      seen.add(key);
      list.push({ name: u.fullName.trim(), department: NO_DEPARTMENT, role: u.jobTitle || u.appRole });
    });
    return list;
  }, [teamMembers, crmUsers]);
  const [records, setRecords] = useCollection('attendance');
  const [leaves] = useCollection('leaveRequests');
  const [mode, setMode] = useState('Office');
  const [dept, setDept] = useState('all');
  const { role, user } = useAuth();
  const canSetHours = SETS_HOURS.includes(role);
  const userNames = useUserNames();
  const [schedules, setSchedules] = useCollection('workSchedules');
  const [hoursForm, setHoursForm] = useState({ member: '', checkIn: '09:00', checkOut: '17:00' });
  const [removeHours, setRemoveHours] = useState(null);

  /** The working hours set for a user (the most recently changed, if more than one). */
  const shiftFor = (name) => schedules
    .filter(sc => sameName(sc.member, name))
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))[0] || null;
  const lateAfter = (name) => shiftFor(name)?.checkIn || LATE_AFTER;
  const isLate = (rec, name) => !!rec?.checkIn && rec.checkIn > lateAfter(name);
  const leftEarly = (rec, name) => {
    const sh = shiftFor(name);
    return !!(sh?.checkOut && rec?.checkOut && rec.checkOut < sh.checkOut && toMin(sh.checkOut) > toMin(sh.checkIn));
  };

  const todayKey = format(now, 'yyyy-MM-dd');
  const mine = records.find(r => r.date === todayKey
    && (r.createdBy ? r.createdBy === user?.id : sameName(r.member, me)));
  const onBreak = !!mine?.breaks?.some(b => !b.end);
  const worked = workedMinutes(mine, now);
  const myShift = shiftFor(me);
  const myTarget = shiftMinutes(myShift);

  const onLeaveToday = useMemo(() => new Set(
    leaves.filter(l => l.status === 'Approved' && l.type !== 'Work from home' && l.from <= todayKey && l.to >= todayKey).map(l => nameKey(l.member)),
  ), [leaves, todayKey]);

  const updateMine = (fn) => setRecords(prev => prev.map(r => (r.id === mine.id ? fn(r) : r)));

  const checkIn = () => {
    const t = hhmm(new Date());
    const start = lateAfter(me);
    setRecords(prev => [...prev, { id: `att-${generateId()}`, member: me, date: todayKey, checkIn: t, checkOut: '', mode, breaks: [] }]);
    addToast(t > start ? `Checked in at ${to12(t)} — after your ${to12(start)} start.` : `Checked in at ${to12(t)}. Have a productive day!`, t > start ? 'warning' : 'success');
  };
  const checkOut = () => {
    const t = hhmm(new Date());
    updateMine(r => ({ ...r, checkOut: t, breaks: (r.breaks || []).map(b => (b.end ? b : { ...b, end: t })) }));
    const early = leftEarly({ checkOut: t }, me);
    addToast(`Checked out at ${to12(t)} · ${fmtDur(worked)} worked today${early ? ` — before your ${to12(myShift.checkOut)} finish` : ''}.`, early ? 'warning' : 'success');
  };
  const toggleBreak = () => {
    const t = hhmm(new Date());
    updateMine(r => ({
      ...r,
      breaks: onBreak ? r.breaks.map(b => (b.end ? b : { ...b, end: t })) : [...(r.breaks || []), { start: t, end: '' }],
    }));
    addToast(onBreak ? 'Welcome back — break ended.' : 'Break started. Enjoy your chai ☕', 'info');
  };
  const undoCheckOut = () => {
    updateMine(r => ({ ...r, checkOut: '' }));
    addToast('Check-out undone — you are working again.', 'info');
  };

  // ── Today's roster ──
  const roster = members.map(m => {
    const rec = recordFor(records, m.name, todayKey, idOf);
    let state = 'absent';
    if (onLeaveToday.has(nameKey(m.name))) state = 'leave';
    if (rec) state = rec.checkOut ? 'out' : 'in';
    return { ...m, rec, state, shift: shiftFor(m.name), late: isLate(rec, m.name), early: leftEarly(rec, m.name), minutes: workedMinutes(rec, now) };
  });
  const present = roster.filter(r => r.rec).length;
  const late = roster.filter(r => r.late).length;
  const onLeave = roster.filter(r => r.state === 'leave').length;
  const missing = roster.filter(r => r.state === 'absent').length;

  // ── Last 7 working days ──
  const days = [];
  for (let i = 0; days.length < 7 && i < 14; i++) {
    const d = subDays(now, i);
    if (i === 0 || !isSunday(d)) days.unshift(d);
  }
  const weekRecords = records.filter(r => r.date >= format(days[0], 'yyyy-MM-dd'));
  const weekHours = weekRecords.filter(r => r.checkOut).map(r => workedMinutes(r, now));
  const avgHours = weekHours.length ? weekHours.reduce((a, b) => a + b, 0) / weekHours.length : 0;

  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const filteredRoster = roster.filter(r => dept === 'all' || r.department === dept);
  const departments = [...new Set(members.map(m => m.department))];

  // ── Working hours (set by Admin, CEO or Manager) ──
  const hourUsers = [...new Set([...userNames, ...members.map(m => m.name)].map(n => (n || '').trim()).filter(Boolean))].sort();
  const setByMe = schedules.filter(sc => !sc.createdBy || sc.createdBy === user?.id)
    .sort((a, b) => (a.member || '').localeCompare(b.member || ''));
  const saveHours = (e) => {
    e.preventDefault();
    const member = hoursForm.member.trim();
    if (!member || !hoursForm.checkIn || !hoursForm.checkOut) return;
    if (hoursForm.checkIn === hoursForm.checkOut) { addToast('Check-in and check-out times must be different.', 'error'); return; }
    const existing = setByMe.find(sc => sameName(sc.member, member));
    const fields = { member, checkIn: hoursForm.checkIn, checkOut: hoursForm.checkOut, setBy: me };
    if (existing) setSchedules(prev => prev.map(sc => (sc.id === existing.id ? { ...sc, ...fields } : sc)));
    else setSchedules(prev => [...prev, { id: `ws-${generateId()}`, ...fields }]);
    addToast(`${member}: ${to12(fields.checkIn)} – ${to12(fields.checkOut)} saved.`, 'success');
    setHoursForm({ member: '', checkIn: hoursForm.checkIn, checkOut: hoursForm.checkOut });
  };
  const confirmRemoveHours = () => {
    setSchedules(prev => prev.filter(sc => sc.id !== removeHours.id));
    addToast(`Working hours removed for ${removeHours.member}.`, 'success');
    setRemoveHours(null);
  };

  const STATE = {
    in: { label: 'Working', tone: 'success' },
    out: { label: 'Checked out', tone: 'neutral' },
    leave: { label: 'On leave', tone: 'primary' },
    absent: { label: 'Not checked in', tone: 'danger' },
  };

  return (
    <div>
      <PageHeader title="Check-in & Check-out" subtitle="Live attendance for the whole team — check in, take breaks and see who is working right now." />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-6 mb-6">
        {/* Punch card */}
        <section className="relative overflow-hidden rounded-3xl p-6 sm:p-8 text-white shadow-lg" style={{ background: 'var(--gradient-hero)' }}>
          <span className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-primrose/10 blur-2xl" aria-hidden="true" />
          <span className="absolute right-10 bottom-[-70px] w-56 h-56 rounded-full border-[18px] border-white/5" aria-hidden="true" />
          <div className="relative flex flex-col sm:flex-row sm:items-center gap-6">
            <div className="flex-1 min-w-0">
              <p className="text-primrose/90 text-sm font-semibold flex items-center gap-1.5"><Sparkles size={15} /> {greeting}, {me.split(' ')[0]}</p>
              <p className="font-display text-5xl sm:text-6xl font-extrabold tracking-tight mt-2 tabular-nums" aria-live="off">
                {format(now, 'hh:mm')}<span className="text-primrose">:{format(now, 'ss')}</span>
                <span className="text-xl font-bold text-white/60 ml-2">{format(now, 'a')}</span>
              </p>
              <p className="text-white/70 text-sm mt-1">{format(now, 'EEEE, d MMMM yyyy')}</p>
              <p className="text-white/80 text-sm mt-1 flex items-center gap-1.5">
                <CalendarClock size={14} className="text-primrose" aria-hidden="true" />
                {myShift
                  ? <>Your working hours: <b>{to12(myShift.checkIn)} – {to12(myShift.checkOut)}</b>{myShift.setBy && <span className="text-white/60">· set by {myShift.setBy}</span>}</>
                  : <span className="text-white/60">No working hours set for you yet.</span>}
              </p>

              <div className="mt-5 text-sm">
                {!mine && <p className="text-white/80">You haven’t checked in yet today.</p>}
                {mine && !mine.checkOut && (
                  <p className="text-white/90">
                    <span className={`inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle ${onBreak ? 'bg-accent' : 'bg-success-400 animate-pulse'}`} />
                    {onBreak ? 'On a break' : 'Working'} · checked in at <b>{to12(mine.checkIn)}</b> · {mine.mode}
                  </p>
                )}
                {mine?.checkOut && (
                  <p className="text-white/90">Day complete · {to12(mine.checkIn)} → {to12(mine.checkOut)}</p>
                )}
              </div>

              {!mine && (
                <div className="flex flex-wrap gap-2 mt-4" role="radiogroup" aria-label="Work location">
                  {MODES.map(m => (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={mode === m.id}
                      onClick={() => setMode(m.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${mode === m.id ? 'bg-primrose text-primary-ink' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}
                    >
                      <m.icon size={13} /> {m.id}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-3 mt-5">
                {!mine && (
                  <button type="button" onClick={checkIn} className="btn-primary !px-6 !py-3 !text-base !rounded-xl animate-pulse-glow">
                    <LogIn size={18} /> Check In
                  </button>
                )}
                {mine && !mine.checkOut && (
                  <>
                    <button type="button" onClick={checkOut} className="btn !px-6 !py-3 !text-base !rounded-xl bg-white text-teal-900 hover:bg-primrose">
                      <LogOut size={18} /> Check Out
                    </button>
                    <button type="button" onClick={toggleBreak} className="btn !px-5 !py-3 !rounded-xl bg-white/10 text-white hover:bg-white/20 border border-white/20">
                      {onBreak ? <><Play size={16} /> End break</> : <><Coffee size={16} /> Take a break</>}
                    </button>
                  </>
                )}
                {mine?.checkOut && (
                  <button type="button" onClick={undoCheckOut} className="btn !py-2.5 !rounded-xl bg-white/10 text-white hover:bg-white/20 border border-white/20">
                    <TimerReset size={16} /> Undo check-out
                  </button>
                )}
              </div>
            </div>

            <div className="flex sm:flex-col items-center gap-4 sm:gap-2">
              <ProgressRing value={(worked / myTarget) * 100} size={150} stroke={12} color="#F2E6A2" track="rgb(255 255 255 / 0.12)">
                <span>
                  <span className="block text-2xl font-extrabold tabular-nums">{fmtDur(worked)}</span>
                  <span className="block text-[11px] uppercase tracking-wider text-white/60">of {fmtDur(myTarget).replace(' 00m', '')} target</span>
                </span>
              </ProgressRing>
              {mine?.breaks?.length > 0 && <p className="text-xs text-white/60">{mine.breaks.length} break{mine.breaks.length > 1 ? 's' : ''} today</p>}
            </div>
          </div>
        </section>

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-4 content-start">
          <MiniStat icon={Users} label="Present today" value={`${present}/${members.length}`} hint={`${Math.round((present / members.length) * 100)}% attendance`} tone="teal" />
          <MiniStat icon={AlarmClock} label="Late arrivals" value={late} hint="After their check-in time" tone="orange" />
          <MiniStat icon={Plane} label="On leave" value={onLeave} hint="Approved leave today" tone="primrose" />
          <MiniStat icon={Clock} label="Avg. day this week" value={fmtDur(avgHours)} hint={`${missing} not checked in yet`} tone="bright" />
          <div className="col-span-2 card p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-3">Who’s working right now</p>
            <div className="flex flex-wrap gap-2">
              {roster.filter(r => r.state === 'in').map(r => (
                <span key={r.name} className="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-success-50 ring-1 ring-success/20">
                  <MemberAvatar name={r.name} size="xs" />
                  <span className="text-xs font-semibold text-gray-800">{r.name.split(' ').slice(0, 2).join(' ')}</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-success-400 animate-pulse" />
                </span>
              ))}
              {roster.every(r => r.state !== 'in') && <p className="text-sm text-gray-500">Nobody is checked in right now.</p>}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-6">
        {/* Roster */}
        <section className="card overflow-hidden">
          <div className="card-header gap-3 flex-wrap">
            <div>
              <h2 className="text-[15px] font-bold text-gray-900">Today’s roster</h2>
              <p className="text-xs text-gray-500">{format(now, 'EEEE, d MMM')} · updates live</p>
            </div>
            <select className="form-select !w-auto text-sm" value={dept} onChange={e => setDept(e.target.value)} aria-label="Filter by department">
              <option value="all">All departments</option>
              {departments.map(d => <option key={d}>{d}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] min-w-[640px]">
              <thead className="bg-gray-50 text-left text-xs text-gray-600">
                <tr>
                  <th className="px-5 py-3 font-bold">Member</th>
                  <th className="px-3 py-3 font-bold">Working hours</th>
                  <th className="px-3 py-3 font-bold">Check-in</th>
                  <th className="px-3 py-3 font-bold">Check-out</th>
                  <th className="px-3 py-3 font-bold">Worked</th>
                  <th className="px-3 py-3 font-bold">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredRoster.map(r => (
                  <tr key={r.name} className={`border-t border-[color:var(--border-subtle)] ${r.name === me ? 'bg-primary-50/60' : 'hover:bg-gray-50'}`}>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <MemberAvatar name={r.name} size="sm" status={r.state === 'in' ? 'bg-success-400' : r.state === 'leave' ? 'bg-primrose-500' : undefined} />
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 whitespace-nowrap">{r.name}{r.name === me && <span className="text-brand"> (you)</span>}</p>
                          <DeptChip dept={r.department || departmentOf(r.name) || 'Management'} className="mt-0.5 !text-[10.5px]" />
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-600">
                      {r.shift ? `${to12(r.shift.checkIn)} – ${to12(r.shift.checkOut)}` : <span className="text-gray-400">Not set</span>}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {r.rec ? <span className={r.late ? 'text-accent-700 font-semibold' : 'text-gray-700'}>{to12(r.rec.checkIn)}</span> : <span className="text-gray-400">—</span>}
                      {r.late && <Pill tone="warning" className="ml-2">Late</Pill>}
                      {r.rec?.mode && r.rec.mode !== 'Office' && <span className="block text-[11px] text-gray-500">{r.rec.mode}</span>}
                    </td>
                    <td className="px-3 py-3 text-gray-700 whitespace-nowrap">
                      {r.rec?.checkOut ? <span className={r.early ? 'text-accent-700 font-semibold' : ''}>{to12(r.rec.checkOut)}</span> : <span className="text-gray-400">—</span>}
                      {r.early && <Pill tone="warning" className="ml-2">Left early</Pill>}
                    </td>
                    <td className="px-3 py-3 w-40">
                      {r.rec ? (
                        <div>
                          <p className="font-semibold text-gray-800 tabular-nums">{fmtDur(r.minutes)}</p>
                          <div className="h-1.5 rounded-full bg-gray-100 mt-1 overflow-hidden">
                            <div className={`h-full rounded-full ${r.minutes >= shiftMinutes(r.shift) ? 'bg-success-500' : 'bg-teal-500'}`} style={{ width: `${Math.min(100, (r.minutes / shiftMinutes(r.shift)) * 100)}%` }} />
                          </div>
                        </div>
                      ) : <span className="text-gray-400">—</span>}
                    </td>
                    <td className="px-3 py-3"><Pill tone={STATE[r.state].tone} dot>{STATE[r.state].label}</Pill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Weekly heat map */}
        <section className="card p-5">
          <h2 className="text-[15px] font-bold text-gray-900">Last 7 working days</h2>
          <p className="text-xs text-gray-500 mb-4">Hover a square for times and hours.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px]">
              <thead>
                <tr>
                  <th />
                  {days.map(d => (
                    <th key={d.toISOString()} className={`text-[10.5px] font-bold pb-2 ${format(d, 'yyyy-MM-dd') === todayKey ? 'text-brand' : 'text-gray-500'}`}>
                      {format(d, 'EEE')}<span className="block font-medium">{format(d, 'd')}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {members.map(m => (
                  <tr key={m.name}>
                    <td className="pr-3 py-1"><span className="flex items-center gap-2"><MemberAvatar name={m.name} size="xs" /><span className="text-xs font-medium text-gray-700 truncate max-w-[110px]">{m.name.split(' ').slice(0, 2).join(' ')}</span></span></td>
                    {days.map(d => {
                      const key = format(d, 'yyyy-MM-dd');
                      const rec = recordFor(records, m.name, key, idOf);
                      const lv = leaves.some(l => sameName(l.member, m.name) && l.status === 'Approved' && l.from <= key && l.to >= key);
                      const live = rec && !rec.checkOut && key === todayKey;
                      const cls = rec ? (live ? 'bg-teal-500 animate-pulse' : isLate(rec, m.name) ? 'bg-accent' : 'bg-teal-800') : lv ? 'bg-primrose' : 'bg-gray-100';
                      const tip = rec ? `${to12(rec.checkIn)} → ${rec.checkOut ? to12(rec.checkOut) : 'now'} · ${fmtDur(workedMinutes(rec, now))}` : lv ? 'On leave' : 'No record';
                      return (
                        <td key={key} className="p-1 text-center">
                          <span title={`${m.name} · ${format(d, 'EEE d MMM')}: ${tip}`} className={`block mx-auto w-7 h-7 rounded-md ${cls} transition-transform hover:scale-110`} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-4 mt-4 text-[11.5px] text-gray-600">
            {[['bg-teal-800', 'On time'], ['bg-accent', 'Late'], ['bg-teal-500', 'Working now'], ['bg-primrose', 'Leave'], ['bg-gray-100', 'Absent']].map(([c, l]) => (
              <span key={l} className="flex items-center gap-1.5"><span className={`w-3 h-3 rounded ${c}`} />{l}</span>
            ))}
          </div>
        </section>
      </div>

      {canSetHours && (
        <section className="card mt-6" aria-labelledby="working-hours-heading">
          <div className="card-header gap-3 flex-wrap">
            <div>
              <h2 id="working-hours-heading" className="text-[15px] font-bold text-gray-900 flex items-center gap-2"><CalendarClock size={16} className="text-brand" aria-hidden="true" /> Working hours</h2>
              <p className="text-xs text-gray-500">Set each user’s check-in and check-out time. Late arrivals and early check-outs are measured against these.</p>
            </div>
          </div>
          <form onSubmit={saveHours} className="px-5 pt-4 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_150px_150px_auto] gap-3 items-end">
            <div>
              <label htmlFor="hours-member" className="form-label">User</label>
              <SuggestInput id="hours-member" required value={hoursForm.member} onChange={v => setHoursForm(f => ({ ...f, member: v }))} options={hourUsers} placeholder="Choose a user" />
            </div>
            <div>
              <label htmlFor="hours-in" className="form-label">Check-in time</label>
              <input id="hours-in" type="time" required className="form-input" value={hoursForm.checkIn} onChange={e => setHoursForm(f => ({ ...f, checkIn: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="hours-out" className="form-label">Check-out time</label>
              <input id="hours-out" type="time" required className="form-input" value={hoursForm.checkOut} onChange={e => setHoursForm(f => ({ ...f, checkOut: e.target.value }))} />
            </div>
            <button type="submit" className="btn-primary">Save hours</button>
          </form>
          <div className="overflow-x-auto mt-4">
            <table className="w-full text-[13px] min-w-[520px]">
              <thead className="bg-gray-50 text-left text-xs text-gray-600">
                <tr>
                  <th className="px-5 py-3 font-bold">User</th>
                  <th className="px-3 py-3 font-bold">Check-in</th>
                  <th className="px-3 py-3 font-bold">Check-out</th>
                  <th className="px-3 py-3 font-bold">Day length</th>
                  <th className="px-3 py-3 font-bold w-24">Actions</th>
                </tr>
              </thead>
              <tbody>
                {setByMe.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-6 text-center text-gray-500">No working hours set yet.</td></tr>
                )}
                {setByMe.map(sc => (
                  <tr key={sc.id} className="border-t border-[color:var(--border-subtle)]">
                    <td className="px-5 py-3"><span className="flex items-center gap-2"><MemberAvatar name={sc.member} size="xs" /><span className="font-semibold text-gray-900">{sc.member}</span></span></td>
                    <td className="px-3 py-3 text-gray-700">{to12(sc.checkIn)}</td>
                    <td className="px-3 py-3 text-gray-700">{to12(sc.checkOut)}</td>
                    <td className="px-3 py-3 text-gray-700">{fmtDur(shiftMinutes(sc))}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1">
                        <button type="button" className="p-1.5 text-gray-500 hover:text-info rounded-lg hover:bg-gray-100" aria-label={`Edit working hours for ${sc.member}`} title="Edit" onClick={() => setHoursForm({ member: sc.member, checkIn: sc.checkIn, checkOut: sc.checkOut })}><Pencil size={14} /></button>
                        <button type="button" className="p-1.5 text-gray-500 hover:text-danger rounded-lg hover:bg-gray-100" aria-label={`Remove working hours for ${sc.member}`} title="Remove" onClick={() => setRemoveHours(sc)}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ConfirmDialog
        isOpen={!!removeHours}
        onClose={() => setRemoveHours(null)}
        onConfirm={confirmRemoveHours}
        title="Remove working hours"
        message={`Remove the working hours for ${removeHours?.member}? Their check-ins will be measured against the default 9:15 AM start.`}
        confirmLabel="Remove"
      />
    </div>
  );
}
