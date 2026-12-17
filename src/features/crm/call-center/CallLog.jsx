import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addMinutes, format, isToday, startOfHour } from 'date-fns';
import {
  PhoneCall, PhoneIncoming, PhoneOutgoing, PhoneMissed, CalendarClock, Timer, ChevronDown, Pencil, Trash2, Search, Lock,
  CalendarPlus, ClipboardList, CheckCircle2,
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import { useToast } from '../../../components/ui/Toast';
import useCollection from '../../../hooks/useCollection';
import { useSettings } from '../../../lib/settings';
import { generateId } from '../../../utils/format';
import { CALL_REMINDERS } from '../../../lib/calls';
import { SuggestInput, SelectDropdown, useUserNames } from '../../sales-analytics/deals/DealFormModal';
import { Pill, MiniStat } from '../../team/teamUi';

export const CALL_PURPOSES = ['', 'Prospecting', 'Administrative', 'Negotiation', 'Demo', 'Project', 'Desk'];
export const CALL_RESULTS = ['', 'Interested', 'Not interested', 'No response/Busy', 'Requested more info', 'Requested call back', 'Invalid number'];
const CALL_TYPES = ['Outbound', 'Inbound', 'Missed'];
const TYPE_ICON = { Outbound: PhoneOutgoing, Inbound: PhoneIncoming, Missed: PhoneMissed };
const TYPE_CLS = { Outbound: 'text-brand bg-primary-100', Inbound: 'text-success-600 bg-success-50', Missed: 'text-danger-600 bg-danger-50' };
const STATUS_TONE = { Scheduled: 'info', Completed: 'success', Missed: 'danger' };
const OLD_DIRECTION = { Outgoing: 'Outbound', Incoming: 'Inbound', Missed: 'Missed' };

/** Calls saved by the earlier softphone (name, number, direction, at, seconds…) shown in the current shape. */
export function normalizeCall(r) {
  if (r.callType) return r;
  const callType = OLD_DIRECTION[r.direction] || 'Outbound';
  const who = r.name || r.number || 'Unknown';
  return {
    ...r,
    kind: 'Logged',
    callType,
    status: callType === 'Missed' ? 'Missed' : 'Completed',
    startAt: r.at,
    durationSeconds: r.seconds || 0,
    owner: r.agent || '',
    callForType: 'Contact',
    callFor: r.name || r.number || '',
    subject: callType === 'Inbound' ? `Incoming call from ${who}` : callType === 'Missed' ? `Missed call from ${who}` : `Outgoing call to ${who}`,
    result: r.disposition || '',
    description: r.notes || '',
  };
}

const duration = (sec) => {
  const s = Number(sec) || 0;
  return s ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} sec` : '—';
};

const autoSubject = (f) => {
  const who = f.callFor.trim() || 'Unknown';
  if (f.kind === 'Scheduled') return `Call scheduled with ${who}`;
  if (f.callType === 'Inbound') return `Incoming call from ${who}`;
  if (f.callType === 'Missed') return `Missed call from ${who}`;
  return `Outgoing call to ${who}`;
};

const blankForm = (kind, owner) => {
  const start = kind === 'Scheduled' ? addMinutes(startOfHour(new Date()), 60) : new Date();
  return {
    kind, callForType: 'Contact', callFor: '', relatedToType: 'Account', relatedTo: '', callType: 'Outbound',
    date: format(start, 'yyyy-MM-dd'), time: format(start, 'HH:mm'), minutes: '0', seconds: '0', owner,
    subject: '', subjectEdited: false, reminder: 'None', purpose: '', agenda: '', voiceRecording: '', result: '', description: '',
  };
};

const formFromCall = (c, kind) => {
  const start = c.startAt ? new Date(c.startAt) : new Date();
  const sec = Number(c.durationSeconds) || 0;
  return {
    kind,
    callForType: c.callForType || 'Contact', callFor: c.callFor || '', relatedToType: c.relatedToType || 'Account', relatedTo: c.relatedTo || '',
    callType: kind === 'Scheduled' ? 'Outbound' : (c.callType || 'Outbound'),
    date: format(start, 'yyyy-MM-dd'), time: format(start, 'HH:mm'), minutes: String(Math.floor(sec / 60)), seconds: String(sec % 60),
    owner: c.owner || '', subject: c.subject || '', subjectEdited: kind === c.kind && !!c.subject, reminder: c.reminder || 'None',
    purpose: c.purpose || '', agenda: c.agenda || '', voiceRecording: c.voiceRecording || '', result: c.result || '', description: c.description || '',
  };
};

function Row({ label, htmlFor, required, children }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-center gap-1.5 sm:gap-4">
      <label htmlFor={htmlFor} className="text-sm text-gray-600 sm:text-right">{label}{required && <span className="text-danger"> *</span>}</label>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Locked({ id, value }) {
  return (
    <div className="relative">
      <input id={id} className="form-input !bg-gray-50 !text-gray-600 pr-9" value={value} readOnly aria-readonly="true" />
      <Lock size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
    </div>
  );
}

function CallFormModal({ form, setForm, onClose, onSave, names }) {
  if (!form) return null;
  const scheduled = form.kind === 'Scheduled';
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }));
  const subject = form.subjectEdited ? form.subject : autoSubject(form);
  const callForOptions = form.callForType === 'Lead' ? names.leads : names.contacts;
  const relatedOptions = form.relatedToType === 'Deal' ? names.deals : names.accounts;
  const statusLabel = form.callType === 'Inbound' ? 'Incoming Call Status' : 'Outgoing Call Status';

  const submit = (e) => {
    e.preventDefault();
    onSave({ ...form, subject });
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={scheduled ? 'Schedule a Call' : 'Log a Call'}
      size="lg"
      footer={(
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" form="call-form" className="btn-primary">Save</button>
        </div>
      )}
    >
      <form id="call-form" onSubmit={submit} className="space-y-4">
        <h3 className="text-sm font-bold text-gray-900">Call Information</h3>
        <Row label="Call For" htmlFor="call-for">
          <div className="flex gap-2">
            <div className="w-32 shrink-0"><SelectDropdown id="call-for-type" value={form.callForType} onChange={v => setForm(f => ({ ...f, callForType: v || 'Contact', callFor: '' }))} options={['Contact', 'Lead']} /></div>
            <div className="flex-1 min-w-0"><SuggestInput id="call-for" value={form.callFor} onChange={set('callFor')} options={callForOptions} placeholder={`Search ${form.callForType.toLowerCase()}s`} /></div>
          </div>
        </Row>
        <Row label="Related To" htmlFor="call-related">
          <div className="flex gap-2">
            <div className="w-32 shrink-0"><SelectDropdown id="call-related-type" value={form.relatedToType} onChange={v => setForm(f => ({ ...f, relatedToType: v || 'Account', relatedTo: '' }))} options={['Account', 'Deal']} /></div>
            <div className="flex-1 min-w-0"><SuggestInput id="call-related" value={form.relatedTo} onChange={set('relatedTo')} options={relatedOptions} placeholder={`Search ${form.relatedToType.toLowerCase()}s`} /></div>
          </div>
        </Row>
        <Row label="Call Type" htmlFor="call-type" required>
          {scheduled
            ? <Locked id="call-type" value="Outbound" />
            : <SelectDropdown id="call-type" value={form.callType} onChange={v => set('callType')(v || 'Outbound')} options={CALL_TYPES} />}
        </Row>
        {form.callType !== 'Missed' && (
          <Row label={statusLabel} htmlFor="call-status">
            <Locked id="call-status" value={scheduled ? 'Scheduled' : 'Completed'} />
          </Row>
        )}
        <Row label="Call Start Time" htmlFor="call-date" required>
          <div className="flex gap-2">
            <input id="call-date" type="date" required className="form-input flex-1 min-w-0" value={form.date} onChange={e => set('date')(e.target.value)} />
            <input type="time" required className="form-input w-36" value={form.time} onChange={e => set('time')(e.target.value)} aria-label="Call start time" />
          </div>
        </Row>
        {!scheduled && (
          <Row label="Call Duration" htmlFor="call-minutes" required>
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <input id="call-minutes" type="number" min="0" required className="form-input w-24" value={form.minutes} onChange={e => set('minutes')(e.target.value)} />
              minutes
              <input type="number" min="0" max="59" required className="form-input w-24" value={form.seconds} onChange={e => set('seconds')(e.target.value)} aria-label="Call duration seconds" />
              seconds
            </div>
          </Row>
        )}
        <Row label="Call Owner" htmlFor="call-owner">
          <SuggestInput id="call-owner" value={form.owner} onChange={set('owner')} options={names.users} placeholder="Choose a user" />
        </Row>
        <Row label="Subject" htmlFor="call-subject">
          <input id="call-subject" className="form-input" value={subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value, subjectEdited: true }))} />
        </Row>
        {scheduled ? (
          <Row label="Reminder" htmlFor="call-reminder">
            <SelectDropdown id="call-reminder" value={form.reminder} onChange={v => set('reminder')(v || 'None')} options={Object.keys(CALL_REMINDERS)} />
          </Row>
        ) : (
          <Row label="Voice Recording" htmlFor="call-recording">
            <input id="call-recording" className="form-input" value={form.voiceRecording} onChange={e => set('voiceRecording')(e.target.value)} placeholder="Link to the recording (optional)" />
          </Row>
        )}

        <h3 className="text-sm font-bold text-gray-900 pt-2">Purpose Of {form.callType === 'Inbound' ? 'Incoming' : 'Outgoing'} Call</h3>
        <Row label="Call Purpose" htmlFor="call-purpose">
          <SelectDropdown id="call-purpose" value={form.purpose} onChange={set('purpose')} options={CALL_PURPOSES} />
        </Row>
        <Row label="Call Agenda" htmlFor="call-agenda">
          <input id="call-agenda" className="form-input" value={form.agenda} onChange={e => set('agenda')(e.target.value)} />
        </Row>

        {!scheduled && (
          <>
            <h3 className="text-sm font-bold text-gray-900 pt-2">Outcome Of {form.callType === 'Inbound' ? 'Incoming' : 'Outgoing'} Call</h3>
            <Row label="Call Result" htmlFor="call-result">
              <SelectDropdown id="call-result" value={form.result} onChange={set('result')} options={CALL_RESULTS} />
            </Row>
            <Row label="Description" htmlFor="call-description">
              <textarea id="call-description" rows={3} className="form-input" value={form.description} onChange={e => set('description')(e.target.value)} />
            </Row>
          </>
        )}
      </form>
    </Modal>
  );
}

/** "Create Call" split button: the main part schedules a call, the arrow offers Schedule / Log. */
function CreateCallButton({ onPick }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const wrap = useRef(null);
  const panel = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const r = wrap.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, right: window.innerWidth - r.right });
    const onDown = (e) => { if (!wrap.current?.contains(e.target) && !panel.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const close = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  const pick = (kind) => { setOpen(false); onPick(kind); };

  return (
    <div ref={wrap} className="inline-flex !flex-nowrap !gap-0">
      <button type="button" className="btn-primary !rounded-r-none" onClick={() => pick('Scheduled')}><PhoneCall size={16} /> Create Call</button>
      <button type="button" className="btn-primary !rounded-l-none !px-2.5 border-l border-black/10" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="More ways to create a call">
        <ChevronDown size={16} />
      </button>
      {open && pos && createPortal(
        <div ref={panel} className="menu-panel fixed z-[80] w-48 p-1.5" style={{ top: pos.top, right: pos.right }} role="menu">
          <button type="button" role="menuitem" className="menu-item" onClick={() => pick('Scheduled')}><CalendarPlus size={14} /> Schedule a Call</button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => pick('Logged')}><ClipboardList size={14} /> Log a Call</button>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Call Center without the dialer: schedule calls and log calls made outside the CRM. */
export default function CallLog() {
  const addToast = useToast();
  const [{ profile }] = useSettings();
  const [log, setLog] = useCollection('callLog');
  const [contacts] = useCollection('contacts');
  const [leads] = useCollection('leads');
  const [accounts] = useCollection('companies');
  const [deals] = useCollection('deals');
  const userNames = useUserNames();
  const [form, setForm] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');

  const uniq = (list) => [...new Set(list.map(v => (v || '').trim()).filter(Boolean))].sort();
  const names = useMemo(() => ({
    contacts: uniq(contacts.map(c => c.name)),
    leads: uniq(leads.map(l => l.contactName)),
    accounts: uniq(accounts.map(a => a.name)),
    deals: uniq(deals.map(d => d.name)),
    users: uniq([profile.name, ...userNames]),
  }), [contacts, leads, accounts, deals, userNames, profile.name]);

  const calls = useMemo(() => log.map(normalizeCall).sort((a, b) => String(b.startAt).localeCompare(String(a.startAt))), [log]);

  const open = (kind, call = null, asKind = kind) => {
    setEditing(call);
    setForm(call ? formFromCall(call, asKind) : blankForm(kind, profile.name));
  };
  const close = () => { setForm(null); setEditing(null); };

  const save = (f) => {
    const scheduled = f.kind === 'Scheduled';
    const start = new Date(`${f.date}T${f.time || '00:00'}`);
    if (Number.isNaN(start.getTime())) { addToast('Enter a valid call start time.', 'error'); return; }
    const record = {
      ...(editing || {}),
      id: editing?.id || `call-${generateId()}`,
      kind: f.kind,
      callForType: f.callForType,
      callFor: f.callFor.trim(),
      relatedToType: f.relatedToType,
      relatedTo: f.relatedTo.trim(),
      callType: scheduled ? 'Outbound' : f.callType,
      status: scheduled ? 'Scheduled' : f.callType === 'Missed' ? 'Missed' : 'Completed',
      startAt: start.toISOString(),
      durationSeconds: scheduled ? 0 : Math.max(0, (parseInt(f.minutes, 10) || 0) * 60 + Math.min(59, parseInt(f.seconds, 10) || 0)),
      owner: f.owner.trim() || profile.name,
      subject: f.subject.trim() || autoSubject(f),
      reminder: scheduled ? f.reminder : 'None',
      purpose: f.purpose,
      agenda: f.agenda.trim(),
      voiceRecording: scheduled ? '' : f.voiceRecording.trim(),
      result: scheduled ? '' : f.result,
      description: scheduled ? '' : f.description.trim(),
    };
    setLog(prev => (editing ? prev.map(c => (c.id === editing.id ? record : c)) : [record, ...prev]));
    addToast(editing ? 'Call updated.' : scheduled ? 'Call scheduled.' : 'Call logged.', 'success');
    close();
  };

  const remove = () => {
    setLog(prev => prev.filter(c => c.id !== deleting.id));
    addToast('Call deleted.', 'success');
    setDeleting(null);
  };

  const todays = calls.filter(c => c.status !== 'Scheduled' && c.startAt && isToday(new Date(c.startAt)));
  const talk = todays.reduce((s, c) => s + (Number(c.durationSeconds) || 0), 0);
  const upcoming = calls.filter(c => c.status === 'Scheduled' && new Date(c.startAt) >= new Date()).length;
  const missed = todays.filter(c => c.callType === 'Missed').length;

  const q = query.trim().toLowerCase();
  const shown = calls.filter(c => (typeFilter === 'All' || (typeFilter === 'Scheduled' ? c.status === 'Scheduled' : c.callType === typeFilter && c.status !== 'Scheduled'))
    && (!q || `${c.subject} ${c.callFor} ${c.relatedTo} ${c.owner}`.toLowerCase().includes(q)));

  return (
    <div>
      <PageHeader
        title="Call Center"
        subtitle="Schedule calls and log the calls you make or receive — with purpose, outcome and notes, linked to your contacts, leads, accounts and deals."
        actions={<CreateCallButton onPick={(kind) => open(kind)} />}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MiniStat icon={PhoneCall} label="Calls today" value={todays.length} hint="Logged today" tone="teal" />
        <MiniStat icon={Timer} label="Talk time" value={duration(talk)} hint="On calls today" tone="bright" />
        <MiniStat icon={CalendarClock} label="Scheduled" value={upcoming} hint="Upcoming calls" tone="primrose" />
        <MiniStat icon={PhoneMissed} label="Missed" value={missed} hint="Call them back" tone="red" />
      </div>

      <section className="card overflow-hidden">
        <div className="card-header flex-wrap gap-3">
          <div className="relative w-full sm:w-72">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input type="search" className="form-input !pl-9" placeholder="Search subject, contact, owner…" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search calls" />
          </div>
          <div className="w-44">
            <SelectDropdown id="call-type-filter" value={typeFilter} onChange={v => setTypeFilter(v || 'All')} options={['All', 'Scheduled', ...CALL_TYPES]} />
          </div>
        </div>
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Call Type</th>
                <th>Call Start Time</th>
                <th>Call Duration</th>
                <th>Related To</th>
                <th>Contact Name</th>
                <th>Call Owner</th>
                <th>Status</th>
                <th className="w-28">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={9} className="py-12 text-center text-sm text-gray-500">{calls.length ? 'No calls match your search.' : 'No calls yet. Use Create Call to schedule or log one.'}</td></tr>
              )}
              {shown.map(c => {
                const Icon = TYPE_ICON[c.callType] || PhoneOutgoing;
                return (
                  <tr key={c.id}>
                    <td className="max-w-xs"><button type="button" className="text-left text-xs font-semibold text-brand hover:underline" onClick={() => open(c.kind || 'Logged', c)}>{c.subject}</button></td>
                    <td>
                      <span className="inline-flex items-center gap-2 text-xs text-gray-700">
                        <span className={`w-6 h-6 rounded-full grid place-items-center ${TYPE_CLS[c.callType] || TYPE_CLS.Outbound}`}><Icon size={12} /></span>{c.callType}
                      </span>
                    </td>
                    <td><span className="text-xs text-gray-600 whitespace-nowrap">{c.startAt ? format(new Date(c.startAt), 'dd/MM/yyyy hh:mm a') : '—'}</span></td>
                    <td><span className="text-xs text-gray-600 whitespace-nowrap">{c.status === 'Scheduled' ? '—' : duration(c.durationSeconds)}</span></td>
                    <td><span className="text-xs text-gray-700">{c.relatedTo || '—'}</span></td>
                    <td><span className="text-xs text-gray-700">{c.callFor || '—'}</span></td>
                    <td><span className="text-xs text-gray-700">{c.owner || '—'}</span></td>
                    <td><Pill tone={STATUS_TONE[c.status] || 'neutral'}>{c.status}</Pill></td>
                    <td>
                      <div className="flex items-center gap-1">
                        {c.status === 'Scheduled' && (
                          <button type="button" onClick={() => open('Logged', c, 'Logged')} className="p-1 text-gray-400 hover:text-success-600 rounded" title="Log this call as completed" aria-label={`Log ${c.subject} as completed`}><CheckCircle2 size={14} /></button>
                        )}
                        <button type="button" onClick={() => open(c.kind || 'Logged', c)} className="p-1 text-gray-400 hover:text-brand rounded" title="Edit call" aria-label={`Edit ${c.subject}`}><Pencil size={14} /></button>
                        <button type="button" onClick={() => setDeleting(c)} className="p-1 text-gray-400 hover:text-danger rounded" title="Delete call" aria-label={`Delete ${c.subject}`}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="px-5 py-3 text-xs text-gray-500 border-t border-[color:var(--border-subtle)]">Total Records {shown.length}</p>
      </section>

      <CallFormModal form={form} setForm={setForm} onClose={close} onSave={save} names={names} />
      <ConfirmDialog
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title="Delete Call"
        message={`Delete "${deleting?.subject || ''}"? This cannot be undone.`}
      />
    </div>
  );
}
