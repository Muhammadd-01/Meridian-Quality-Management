import React, { useMemo } from 'react';
import useCollection from '../../hooks/useCollection';
import { useSettings } from '../../lib/settings';
import { useUserNames } from '../../features/sales-analytics/deals/DealFormModal';

/** One form line: label on the left, control on the right (stacks on small screens). */
export function Row({ label, htmlFor, required, labelWidth = 150, children }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[var(--row-label)_minmax(0,1fr)] sm:items-center gap-1.5 sm:gap-4" style={{ '--row-label': `${labelWidth}px` }}>
      <label htmlFor={htmlFor} className="text-sm text-gray-600 sm:text-right">{label}{required && <span className="text-danger"> *</span>}</label>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** On/off switch. */
export function Toggle({ id, checked, onChange, label }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${checked ? 'bg-brand' : 'bg-gray-300'}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
    </button>
  );
}

const uniq = (list) => [...new Set(list.map(v => (v || '').trim()).filter(Boolean))].sort();

/** Names for the lookup fields: contacts, leads, accounts, deals and users. */
export function useLookupNames() {
  const [{ profile }] = useSettings();
  const [contacts] = useCollection('contacts');
  const [leads] = useCollection('leads');
  const [accounts] = useCollection('companies');
  const [deals] = useCollection('deals');
  const userNames = useUserNames();
  return useMemo(() => ({
    contacts: uniq(contacts.map(c => c.name)),
    leads: uniq(leads.map(l => l.contactName)),
    accounts: uniq(accounts.map(a => a.name)),
    deals: uniq(deals.map(d => d.name)),
    users: uniq([profile.name, ...userNames]),
  }), [contacts, leads, accounts, deals, userNames, profile.name]);
}
