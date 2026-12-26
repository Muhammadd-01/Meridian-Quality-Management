import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import useCollection from '../../../hooks/useCollection';
import { useAuth } from '../../../lib/auth';
import SegmentSelect from './SegmentSelect';
import { api } from '../../../lib/api';

export const DEAL_FORM_STAGES = ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost'];

export const emptyDealForm = {
  name: '', company: '', contact: '', owner: '', value: '', stage: 'Qualified', probability: 50,
  expectedClose: '', status: 'Active', tags: '', notes: '',
  type: '', nextStep: '', forecastCategory: 'Pipeline', expectedRevenue: '', segmentId: '',
};

export const DEAL_TYPES = ['', 'Aramco Audit', 'Consultancy', 'Training', 'Certification', 'Qiddiya Audit', 'NEOM Audit', 'Inspection', 'Outsourcing'];
export const DEAL_FORECAST_CATEGORIES = ['Pipeline', 'Best Case', 'Committed'];

/** Form values (all text) -> the fields stored on a deal. A Closed Won deal is always 100% likely. */
export const dealFromForm = (form) => ({
  ...form,
  value: Number(form.value),
  probability: form.stage === 'Closed Won' ? 100 : Number(form.probability),
  tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
});

/**
 * Text box with an in-app list of existing values under it. Picking one fills the box;
 * typing a new value still works. The list is drawn above the modal so it is never cut off.
 */
export function SuggestInput({ id, value, onChange, options, ...rest }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(null);
  const wrap = useRef(null);
  const panel = useRef(null);

  const q = (value || '').trim().toLowerCase();
  const results = options.filter(o => !q || o.toLowerCase().includes(q)).slice(0, 50);

  const place = () => {
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    setPos(below < 260 && r.top > below
      ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4 }
      : { left: r.left, width: r.width, top: r.bottom + 4 });
  };

  useEffect(() => {
    if (!open) return undefined;
    place();
    const onDown = (e) => {
      if (!wrap.current?.contains(e.target) && !panel.current?.contains(e.target)) setOpen(false);
    };
    const onMove = () => place();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open]);

  const pick = (o) => { onChange(o); setOpen(false); };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(i => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && open && results[active]) { e.preventDefault(); pick(results[active]); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };

  return (
    <div ref={wrap} className="relative">
      <input id={id}
        type="text"
        className="form-input pr-9"
        value={value}
        onChange={(e) => { onChange(e.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        {...rest}
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={() => setOpen(o => !o)}
        className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-400"
        aria-label="Show options"
      >
        <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && pos && results.length > 0 && createPortal(
        <div
          ref={panel}
          className="fixed z-[90] rounded-xl border border-gray-200 bg-white shadow-modal overflow-hidden"
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}
        >
          <ul id={`${id}-list`} role="listbox" className="max-h-60 overflow-y-auto py-1">
            {results.map((o, i) => (
              <li key={o} role="option" aria-selected={o === value}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o)}
                  className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-sm transition-colors ${i === active ? 'bg-primary-50' : ''}`}
                >
                  <span className="flex-1 truncate text-gray-800">{o}</span>
                  {o === value && <Check size={13} className="text-brand" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * Pick-only dropdown that looks like the form's other selects but opens an in-app list
 * (drawn above the modal) instead of the browser's own menu.
 */
export function SelectDropdown({ id, value, onChange, options, emptyLabel = '-None-' }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(null);
  const wrap = useRef(null);
  const panel = useRef(null);
  const label = (o) => o || emptyLabel;

  const place = () => {
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    setPos(below < 260 && r.top > below
      ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4 }
      : { left: r.left, width: r.width, top: r.bottom + 4 });
  };

  useEffect(() => {
    if (!open) return undefined;
    place();
    const onDown = (e) => {
      if (!wrap.current?.contains(e.target) && !panel.current?.contains(e.target)) setOpen(false);
    };
    const onMove = () => place();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open]);

  const show = () => { setActive(Math.max(options.indexOf(value), 0)); setOpen(true); };
  const pick = (o) => { onChange(o); setOpen(false); };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) show(); else setActive(i => Math.min(i + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (!open) show(); else setActive(i => Math.max(i - 1, 0)); }
    else if ((e.key === 'Enter' || e.key === ' ') && open) { e.preventDefault(); pick(options[active]); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };

  return (
    <div ref={wrap} className="relative">
      <button id={id}
        type="button"
        className="form-select text-left truncate"
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
      >
        {label(value)}
      </button>

      {open && pos && createPortal(
        <div
          ref={panel}
          className="fixed z-[90] rounded-xl border border-gray-200 bg-white shadow-modal overflow-hidden"
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}
        >
          <ul id={`${id}-list`} role="listbox" className="max-h-60 overflow-y-auto py-1">
            {options.map((o, i) => (
              <li key={o || '__none'} role="option" aria-selected={o === value}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o)}
                  className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-sm transition-colors ${i === active ? 'bg-primary-50' : ''}`}
                >
                  <span className={`flex-1 truncate ${o ? 'text-gray-800' : 'text-gray-500'}`}>{label(o)}</span>
                  {o === value && <Check size={13} className="text-brand" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * Names to offer for a lead or deal owner: CRM users (for roles allowed to list them),
 * the signed-in user, and anyone already set as an owner on a lead or deal.
 */
/** Names of the CRM's active users (just the signed-in user for roles that cannot list users). */
export function useUserNames() {
  const { user, can } = useAuth();
  const [users, setUsers] = useState([]);
  const canListUsers = can('users.view');

  useEffect(() => {
    if (!canListUsers) return undefined;
    let live = true;
    api.get('/users')
      .then(list => { if (live && Array.isArray(list)) setUsers(list.filter(u => u.status !== 'Inactive' && u.isActive !== false)); })
      .catch(() => {});
    return () => { live = false; };
  }, [canListUsers]);

  return [...new Set([user?.fullName, ...users.map(u => u.fullName)]
    .map(v => (v || '').trim()).filter(Boolean))].sort();
}

export function useOwnerOptions() {
  const userNames = useUserNames();
  const [leads] = useCollection('leads');
  const [deals] = useCollection('deals');

  return [...new Set([
    ...userNames,
    ...leads.flatMap(l => [l.leadOwner, l.assignedTo]),
    ...deals.map(d => d.owner),
  ].map(v => (v || '').trim()).filter(Boolean))].sort();
}

/** The one deal form: used to add and edit deals, and to convert a lead into a deal. */
export default function DealFormModal({ isOpen, onClose, onSubmit, title, submitLabel, form, setForm, intro = null, children = null, saving = false }) {
  const [deals] = useCollection('deals');
  const [contacts] = useCollection('contacts');
  const [accounts] = useCollection('companies');
  const ownerNames = useOwnerOptions();
  // Existing names offered as suggestions; typing a new one still works.
  const dealNames = [...new Set(deals.map(d => d.name).filter(Boolean))].sort();
  const accountNames = [...new Set([...accounts.map(a => (a.name || '').trim()), ...deals.map(d => (d.company || '').trim())].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const contactNames = [...new Set([...contacts.map(c => c.name), ...deals.map(d => d.contact)].filter(Boolean))].sort();

  // Amount x probability, filled in as either changes; it can still be typed over.
  const calcRevenue = (value, probability) => (Number(value) && probability !== ''
    ? String(Math.round(Number(value) * Number(probability) / 100))
    : '');
  const setWithRevenue = (key, v) => {
    const next = { ...form, [key]: v };
    setForm({ ...next, expectedRevenue: calcRevenue(next.value, next.probability) });
  };

  // Moving to Closed Won sets 100%; the probability can't be changed while it stays won.
  const won = form.stage === 'Closed Won';
  const setStage = (stage) => {
    const next = { ...form, stage };
    setForm(stage === 'Closed Won' ? { ...next, probability: 100, expectedRevenue: calcRevenue(next.value, 100) } : next);
  };

  const input = (key, label, { type = 'text', onValue, options, ...rest } = {}) => (
    <div>
      <label htmlFor={`deals-field-${key}`} className="form-label">{label}</label>
      {options ? (
        <SuggestInput id={`deals-field-${key}`}
          value={form[key] ?? ''}
          onChange={(v) => setForm({ ...form, [key]: v })}
          options={options}
          {...rest}
        />
      ) : (
        <input id={`deals-field-${key}`}
          type={type}
          className="form-input"
          value={form[key] ?? ''}
          onChange={(e) => (onValue ? onValue(e.target.value) : setForm({ ...form, [key]: e.target.value }))}
          {...rest}
        />
      )}
    </div>
  );

  const dropdown = (key, label, options, onValue) => (
    <div>
      <label htmlFor={`deals-field-${key}`} className="form-label">{label}</label>
      <SelectDropdown id={`deals-field-${key}`}
        value={form[key] ?? ''}
        onChange={(v) => (onValue ? onValue(v) : setForm({ ...form, [key]: v }))}
        options={options}
      />
    </div>
  );

  const select = (key, label, options) => (
    <div>
      <label htmlFor={`deals-field-${key}`} className="form-label">{label}</label>
      <select id={`deals-field-${key}`}
        className="form-select"
        value={form[key] ?? ''}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      >
        {options.map(o => <option key={o} value={o}>{o || '-None-'}</option>)}
      </select>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="deals-submit-form" className="btn-primary" disabled={saving} aria-busy={saving}>
            {saving ? 'Saving…' : submitLabel}
          </button>
        </>
      }
    >
      <form id="deals-submit-form" onSubmit={onSubmit} className="space-y-4">
        {intro}
        <h4 className="font-semibold text-gray-800 text-xs">Deal Information</h4>
        <div className="grid grid-cols-2 gap-3">
          {input('owner', 'Deal Owner', { options: ownerNames })}
          {input('value', 'Amount (SAR)', { type: 'number', min: '0', onValue: v => setWithRevenue('value', v) })}
          {input('name', 'Deal Name *', { required: true, options: dealNames, placeholder: 'e.g. Apex Industrial — ISO 9001 Full Rollout' })}
          {input('expectedClose', 'Closing Date', { type: 'date' })}
          {input('company', 'Account Name *', { required: true, options: accountNames, placeholder: 'Choose an account or type a new one' })}
          {dropdown('stage', 'Stage', DEAL_FORM_STAGES, setStage)}
          {dropdown('type', 'Type', DEAL_TYPES)}
          {input('probability', won ? 'Probability (%) · always 100 when won' : 'Probability (%)', { type: 'number', min: '0', max: '100', readOnly: won, onValue: v => setWithRevenue('probability', v) })}
          {input('nextStep', 'Next Step')}
          {input('expectedRevenue', 'Expected Revenue (SAR)', { type: 'number', min: '0', placeholder: calcRevenue(form.value, form.probability) })}
          {input('contact', 'Contact Name', { options: contactNames })}
          {select('forecastCategory', 'Forecast Category', DEAL_FORECAST_CATEGORIES)}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SegmentSelect value={form.segmentId || ''} onChange={(segmentId) => setForm({ ...form, segmentId })} />
          {input('tags', 'Tags (comma separated)')}
        </div>

        {children}

        <h4 className="font-semibold text-gray-800 text-xs">Description Information</h4>
        <div>
          <label htmlFor="deals-field-notes" className="form-label">Description</label>
          <textarea id="deals-field-notes"
            rows={2}
            className="form-input"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </div>
      </form>
    </Modal>
  );
}
