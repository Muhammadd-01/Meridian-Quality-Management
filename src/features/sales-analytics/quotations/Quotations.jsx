import React, { useState, useMemo } from 'react';
import {
  FileSpreadsheet, Plus, Trash2, Eye, CheckCircle2, Printer, DollarSign, Clock, X,
} from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import StatCard from '../../../components/ui/StatCard';
import SearchInput from '../../../components/ui/SearchInput';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import StatusBadge from '../../../components/ui/StatusBadge';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import Pagination from '../../../components/ui/Pagination';
import { useToast } from '../../../components/ui/Toast';
import useCollection from '../../../hooks/useCollection';
import DataTransferActions from '../../../components/data-transfer/DataTransferActions';
import useQuickAction from '../../../hooks/useQuickAction';
import useSearch from '../../../hooks/useSearch';
import usePagination from '../../../hooks/usePagination';
import { printQuotation, quotationAmounts } from '../../../utils/quotationPrint';
import { formatCurrency, formatDate, generateId } from '../../../utils/format';
import { useSettings } from '../../../lib/settings';
import { Row, useLookupNames } from '../../../components/ui/FormRow';
import { SuggestInput, SelectDropdown } from '../deals/DealFormModal';
import {
  QUOTE_STAGES, CARRIERS, normalizeQuote, itemAmounts, quoteTotals, statusForStage, stageForStatus,
} from '../../../lib/quotes';

const todayKey = () => new Date().toISOString().slice(0, 10);
// "Expired" is derived: a sent quotation whose validity date has passed.
const displayStatus = (q) => (q.status === 'Sent' && q.expiryDate && q.expiryDate < todayKey() ? 'Expired' : q.status);
const NEXT_STATUSES = { Draft: ['Sent'], Sent: ['Accepted', 'Declined'], Accepted: [], Declined: ['Draft'] };
const sar = (n) => `SAR ${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const SEARCH_KEYS = ['subject', 'quoteNumber', 'accountName', 'contactName', 'dealName', 'owner', 'stage'];
const ADDRESS_PARTS = [['street', 'Street'], ['city', 'City'], ['state', 'State'], ['code', 'Code'], ['country', 'Country']];
const blankAddress = () => ({ street: '', city: '', state: '', code: '', country: '' });
const blankItem = () => ({ id: generateId(), productName: '', description: '', quantity: '1', listPrice: '', discount: '', tax: '' });

const blankQuote = (owner) => ({
  owner, subject: '', stage: 'Draft', team: '', carrier: 'FedEX',
  dealName: '', validUntil: '', contactName: '', accountName: '',
  billing: blankAddress(), shipping: blankAddress(),
  items: [blankItem()], adjustment: '', terms: '', description: '',
});

function QuoteFormModal({ form, setForm, onClose, onSave, names }) {
  if (!form) return null;
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }));
  const setAddr = (which, part) => (e) => setForm(f => ({ ...f, [which]: { ...f[which], [part]: e.target.value } }));
  const setItem = (idx, k) => (e) => setForm(f => ({ ...f, items: f.items.map((it, i) => (i === idx ? { ...it, [k]: e.target.value } : it)) }));
  const totals = quoteTotals(form.items, form.adjustment);
  const num = (n) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Create Quote"
      size="xl"
      footer={(
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" form="quote-form" name="saveNew" value="1" className="btn-outline">Save and New</button>
          <button type="submit" form="quote-form" className="btn-primary">Save</button>
        </div>
      )}
    >
      <form
        id="quote-form"
        onSubmit={(e) => { e.preventDefault(); onSave(form, e.nativeEvent?.submitter?.name === 'saveNew'); }}
        className="space-y-6"
      >
        <section>
          <h3 className="text-sm font-bold text-gray-900 mb-3">Quote Information</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-3">
            <Row label="Quote Owner" htmlFor="quote-owner" labelWidth={110}>
              <SuggestInput id="quote-owner" value={form.owner} onChange={set('owner')} options={names.users} placeholder="Choose a user" />
            </Row>
            <Row label="Deal Name" htmlFor="quote-deal" labelWidth={110}>
              <SuggestInput id="quote-deal" value={form.dealName} onChange={set('dealName')} options={names.deals} placeholder="Search deals" />
            </Row>
            <Row label="Subject" htmlFor="quote-subject" required labelWidth={110}>
              <input id="quote-subject" className="form-input" required value={form.subject} onChange={e => set('subject')(e.target.value)} />
            </Row>
            <Row label="Valid Until" htmlFor="quote-valid" labelWidth={110}>
              <input id="quote-valid" type="date" className="form-input" value={form.validUntil} onChange={e => set('validUntil')(e.target.value)} />
            </Row>
            <Row label="Quote Stage" htmlFor="quote-stage" labelWidth={110}>
              <SelectDropdown id="quote-stage" value={form.stage} onChange={v => set('stage')(v || 'Draft')} options={QUOTE_STAGES} />
            </Row>
            <Row label="Contact Name" htmlFor="quote-contact" labelWidth={110}>
              <SuggestInput id="quote-contact" value={form.contactName} onChange={set('contactName')} options={names.contacts} placeholder="Search contacts" />
            </Row>
            <Row label="Team" htmlFor="quote-team" labelWidth={110}>
              <input id="quote-team" className="form-input" value={form.team} onChange={e => set('team')(e.target.value)} />
            </Row>
            <Row label="Account Name" htmlFor="quote-account" required labelWidth={110}>
              <SuggestInput id="quote-account" required value={form.accountName} onChange={set('accountName')} options={names.accounts} placeholder="Search accounts" />
            </Row>
            <Row label="Carrier" htmlFor="quote-carrier" labelWidth={110}>
              <SelectDropdown id="quote-carrier" value={form.carrier} onChange={set('carrier')} options={CARRIERS} />
            </Row>
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-gray-900">Address Information</h3>
            <button type="button" className="btn-outline btn-sm" onClick={() => setForm(f => ({ ...f, shipping: { ...f.billing } }))}>Copy Address</button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-3">
            {ADDRESS_PARTS.map(([part, label]) => (
              <React.Fragment key={part}>
                <Row label={`Billing ${label}`} htmlFor={`quote-billing-${part}`} labelWidth={110}>
                  <input id={`quote-billing-${part}`} className="form-input" value={form.billing[part]} onChange={setAddr('billing', part)} />
                </Row>
                <Row label={`Shipping ${label}`} htmlFor={`quote-shipping-${part}`} labelWidth={110}>
                  <input id={`quote-shipping-${part}`} className="form-input" value={form.shipping[part]} onChange={setAddr('shipping', part)} />
                </Row>
              </React.Fragment>
            ))}
          </div>
        </section>

        <section>
          <h3 className="text-sm font-bold text-gray-900 mb-3">Quoted Items <span className="text-danger">*</span></h3>
          <div className="overflow-x-auto rounded-lg ring-1 ring-gray-200">
            <table className="w-full text-xs min-w-[820px]">
              <thead className="bg-gray-50 text-gray-700">
                <tr>
                  <th className="p-2 w-12 text-center font-bold">S.NO</th>
                  <th className="p-2 text-left font-bold">Product Name <span className="text-danger">*</span></th>
                  <th className="p-2 w-20 text-left font-bold">Quantity</th>
                  <th className="p-2 w-28 text-left font-bold">List Price (SAR)</th>
                  <th className="p-2 w-28 text-left font-bold">Amount (SAR)</th>
                  <th className="p-2 w-24 text-left font-bold">Discount (SAR)</th>
                  <th className="p-2 w-24 text-left font-bold">Tax (SAR)</th>
                  <th className="p-2 w-28 text-left font-bold">Total (SAR)</th>
                  <th className="p-2 w-8" />
                </tr>
              </thead>
              <tbody>
                {form.items.map((it, idx) => {
                  const a = itemAmounts(it);
                  return (
                    <tr key={it.id} className="border-t border-gray-100 align-top">
                      <td className="p-2 text-center text-gray-600 pt-4">{idx + 1}</td>
                      <td className="p-2 space-y-1.5">
                        <input aria-label={`Product name, row ${idx + 1}`} required className="form-input text-xs" value={it.productName} onChange={setItem(idx, 'productName')} />
                        <textarea aria-label={`Description, row ${idx + 1}`} rows={2} placeholder="Description" className="form-input text-xs" value={it.description} onChange={setItem(idx, 'description')} />
                      </td>
                      <td className="p-2"><input aria-label={`Quantity, row ${idx + 1}`} type="number" min="0" step="any" className="form-input text-xs" value={it.quantity} onChange={setItem(idx, 'quantity')} /></td>
                      <td className="p-2"><input aria-label={`List price, row ${idx + 1}`} type="number" min="0" step="any" className="form-input text-xs" value={it.listPrice} onChange={setItem(idx, 'listPrice')} /></td>
                      <td className="p-2"><input aria-label={`Amount, row ${idx + 1}`} readOnly className="form-input text-xs !bg-gray-50" value={num(a.amount)} /></td>
                      <td className="p-2"><input aria-label={`Discount, row ${idx + 1}`} type="number" min="0" step="any" className="form-input text-xs" value={it.discount} onChange={setItem(idx, 'discount')} /></td>
                      <td className="p-2"><input aria-label={`Tax, row ${idx + 1}`} type="number" min="0" step="any" className="form-input text-xs" value={it.tax} onChange={setItem(idx, 'tax')} /></td>
                      <td className="p-2"><input aria-label={`Total, row ${idx + 1}`} readOnly className="form-input text-xs !bg-gray-50" value={num(a.total)} /></td>
                      <td className="p-2 pt-3.5">
                        {form.items.length > 1 && (
                          <button type="button" aria-label={`Remove row ${idx + 1}`} className="text-gray-400 hover:text-danger" onClick={() => setForm(f => ({ ...f, items: f.items.filter((_, i) => i !== idx) }))}><X size={14} /></button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mt-3">
            <button type="button" className="btn-outline btn-sm self-start" onClick={() => setForm(f => ({ ...f, items: [...f.items, blankItem()] }))}>Add row</button>
            <dl className="w-full sm:w-80 rounded-lg ring-1 ring-gray-200 divide-y divide-gray-100 text-sm">
              {[['Sub Total', totals.subTotal], ['Discount', totals.discount], ['Tax', totals.tax]].map(([label, v]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-3 py-2">
                  <dt className="text-gray-600">{label} <span className="text-gray-400 text-xs">(SAR)</span></dt>
                  <dd className="w-36"><input readOnly aria-label={label} className="form-input text-right text-xs !bg-gray-50" value={num(v)} /></dd>
                </div>
              ))}
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt><label htmlFor="quote-adjustment" className="text-gray-600">Adjustment <span className="text-gray-400 text-xs">(SAR)</span></label></dt>
                <dd className="w-36"><input id="quote-adjustment" type="number" step="any" className="form-input text-right text-xs" value={form.adjustment} onChange={e => set('adjustment')(e.target.value)} /></dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-gray-900 font-semibold">Grand Total <span className="text-gray-400 text-xs">(SAR)</span></dt>
                <dd className="w-36"><input readOnly aria-label="Grand Total" className="form-input text-right text-xs font-bold !bg-gray-50" value={num(totals.grandTotal)} /></dd>
              </div>
            </dl>
          </div>
        </section>

        <section>
          <h3 className="text-sm font-bold text-gray-900 mb-3">Terms and Conditions</h3>
          <Row label="Terms and Conditions" htmlFor="quote-terms">
            <textarea id="quote-terms" rows={2} className="form-input" value={form.terms} onChange={e => set('terms')(e.target.value)} />
          </Row>
        </section>
        <section>
          <h3 className="text-sm font-bold text-gray-900 mb-3">Description Information</h3>
          <Row label="Description" htmlFor="quote-description">
            <textarea id="quote-description" rows={2} className="form-input" value={form.description} onChange={e => set('description')(e.target.value)} />
          </Row>
        </section>
      </form>
    </Modal>
  );
}

export default function Quotations() {
  const [rawQuotations, setQuotations] = useCollection('quotations');
  const [{ profile }] = useSettings();
  const names = useLookupNames();
  const [stageFilter, setStageFilter] = useState('All');
  const [form, setForm] = useState(null);
  const [viewQuote, setViewQuote] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const addToast = useToast();

  const quotations = useMemo(() => rawQuotations.map(normalizeQuote), [rawQuotations]);

  // Search
  const { query, setQuery, filtered: searchFiltered } = useSearch(quotations, SEARCH_KEYS);

  // Filters
  const filteredQuotations = useMemo(
    () => (stageFilter === 'All' ? searchFiltered : searchFiltered.filter(q => q.stage === stageFilter)),
    [searchFiltered, stageFilter]
  );

  // Pagination
  const pagination = usePagination(filteredQuotations, 8);

  const handleOpenAdd = () => setForm(blankQuote(profile.name));

  // Quick Create menu / command palette open this form via ?action=new
  useQuickAction('new', handleOpenAdd);

  const handleSave = (f, andNew) => {
    const items = f.items.map(it => {
      const a = itemAmounts(it);
      return {
        id: it.id, productName: it.productName.trim(), description: it.description.trim(),
        quantity: Number(it.quantity) || 0, listPrice: Number(it.listPrice) || 0, amount: a.amount,
        discount: a.discount, tax: a.tax, total: a.total,
      };
    });
    const t = quoteTotals(items, f.adjustment);
    const quote = {
      id: `quote-${generateId()}`,
      quoteNumber: `QT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      owner: f.owner.trim(), subject: f.subject.trim(), stage: f.stage, team: f.team.trim(), carrier: f.carrier,
      dealName: f.dealName.trim(), validUntil: f.validUntil, contactName: f.contactName.trim(), accountName: f.accountName.trim(),
      billing: f.billing, shipping: f.shipping, items, adjustment: t.adjustment,
      subTotal: t.subTotal, discountTotal: t.discount, taxTotal: t.tax, grandTotal: t.grandTotal,
      terms: f.terms.trim(), description: f.description.trim(),
      // Kept for the dashboard, calendar, account pages, search and print, which read these names.
      customer: f.accountName.trim(), relatedDeal: f.dealName.trim(), preparedBy: f.owner.trim(),
      issueDate: todayKey(), expiryDate: f.validUntil, status: statusForStage(f.stage),
      subtotal: t.subTotal, discountPercent: 0, taxPercent: 0, total: t.grandTotal, notes: f.terms.trim(),
      lineItems: items.map(i => ({ id: i.id, description: i.productName, quantity: i.quantity, unitPrice: i.listPrice, total: i.total })),
    };
    setQuotations(prev => [quote, ...prev]);
    addToast(`Quote "${quote.subject}" created.`, 'success');
    setForm(andNew ? blankQuote(profile.name) : null);
  };

  // Status workflow with history (Draft → Sent → Accepted / Declined); the quote stage follows it.
  const handleChangeStatus = (quote, status) => {
    const entry = { status, at: new Date().toISOString() };
    const stage = stageForStatus(status);
    setQuotations(prev => prev.map(q => (q.id === quote.id
      ? { ...q, status, stage, history: [...(q.history || []), entry] }
      : q)));
    setViewQuote(v => (v && v.id === quote.id ? { ...v, status, stage, history: [...(v.history || []), entry] } : v));
    addToast(`${quote.subject} moved to ${stage}.`, 'success');
  };

  const handlePrint = (quote) => {
    if (!printQuotation(quote)) addToast('The print window was blocked. Allow pop-ups to print or save as PDF.', 'error', 5000);
  };

  const handleDelete = () => {
    if (!deleteConfirm) return;
    setQuotations(prev => prev.filter(q => q.id !== deleteConfirm.id));
    addToast(`Quote "${deleteConfirm.subject}" removed.`, 'success');
    setDeleteConfirm(null);
  };

  // KPIs
  const totalValue = quotations.reduce((sum, q) => sum + (Number(q.grandTotal) || 0), 0);
  const won = quotations.filter(q => q.stage === 'Closed Won');
  const wonValue = won.reduce((sum, q) => sum + (Number(q.grandTotal) || 0), 0);
  const openCount = quotations.filter(q => !['Closed Won', 'Closed Lost'].includes(q.stage)).length;
  const viewAmounts = viewQuote ? quotationAmounts(viewQuote) : null;

  return (
    <div>
      <PageHeader
        title="Quotations"
        subtitle="Manage commercial consulting fee estimates, audit quotations, and line-item scopes of work."
        breadcrumbs={[
          { label: 'Website Analytics', href: '/sales-analytics' },
          { label: 'Quotations' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <DataTransferActions entityType="quotations" records={rawQuotations} setRecords={setQuotations} filtered={filteredQuotations} />
            <button onClick={handleOpenAdd} className="btn-primary">
              <Plus size={16} /> Create Quote
            </button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard title="Total Quotes" value={quotations.length} subtitle="All quotes" icon={FileSpreadsheet} iconColor="bg-primary-100 text-brand" />
        <StatCard title="Closed Won" value={won.length} subtitle={`Worth ${formatCurrency(wonValue)}`} icon={CheckCircle2} iconColor="bg-success/10 text-success" />
        <StatCard title="Open Quotes" value={openCount} subtitle="Not yet won or lost" icon={Clock} iconColor="bg-warning/10 text-warning" />
        <StatCard title="Total Quote Value" value={formatCurrency(totalValue)} subtitle="Sum of grand totals" icon={DollarSign} iconColor="bg-accent/10 text-accent" />
      </div>

      {/* Filters and Search */}
      <div className="card p-4 mb-6">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="w-full sm:w-80">
            <SearchInput value={query} onChange={setQuery} placeholder="Search subject, account, contact, owner..." />
          </div>
          <FilterDropdown
            value={stageFilter}
            onChange={setStageFilter}
            options={[{ value: 'All', label: 'All Quote Stages' }, ...QUOTE_STAGES.map(st => ({ value: st, label: st }))]}
          />
        </div>
      </div>

      {/* Quotations Table */}
      <div className="card mb-6 overflow-hidden">
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Quote Stage</th>
                <th className="text-right">Grand Total</th>
                <th>Deal Name</th>
                <th>Contact Name</th>
                <th>Account Name</th>
                <th>Quote Owner</th>
                <th className="w-20">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagination.paginatedData.length === 0 && (
                <tr><td colSpan={8} className="text-center text-sm text-gray-500 py-10">No quotes found.</td></tr>
              )}
              {pagination.paginatedData.map(q => (
                <tr key={q.id}>
                  <td>
                    <button type="button" onClick={() => setViewQuote(q)} className="font-semibold text-xs text-gray-900 hover:text-brand text-left">{q.subject}</button>
                  </td>
                  <td><span className="text-xs text-gray-700">{q.stage}</span></td>
                  <td className="text-right"><span className="text-xs text-gray-900 tabular-nums">{sar(q.grandTotal)}</span></td>
                  <td><span className="text-xs text-gray-700">{q.dealName}</span></td>
                  <td><span className="text-xs text-gray-700">{q.contactName}</span></td>
                  <td><span className="text-xs text-gray-700">{q.accountName}</span></td>
                  <td><span className="text-xs text-gray-700">{q.owner}</span></td>
                  <td>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setViewQuote(q)} className="p-1 text-gray-400 hover:text-brand rounded" title="View quote" aria-label={`View ${q.subject}`}>
                        <Eye size={14} />
                      </button>
                      <button onClick={() => setDeleteConfirm(q)} className="p-1 text-gray-400 hover:text-danger rounded" title="Delete quote" aria-label={`Delete ${q.subject}`}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination */}
      <Pagination
        currentPage={pagination.currentPage}
        totalPages={pagination.totalPages}
        onPageChange={pagination.goToPage}
        totalItems={pagination.totalItems}
        startIndex={pagination.startIndex}
        endIndex={pagination.endIndex}
      />

      <QuoteFormModal form={form} setForm={setForm} onClose={() => setForm(null)} onSave={handleSave} names={names} />

      {/* View Printable Quotation Modal */}
      {viewQuote && (
        <Modal
          isOpen={!!viewQuote}
          onClose={() => setViewQuote(null)}
          title={`Quote: ${viewQuote.subject}`}
          size="lg"
          footer={
            <div className="flex flex-wrap justify-between w-full items-center gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {(NEXT_STATUSES[viewQuote.status] || []).map(st => (
                  <button
                    key={st}
                    type="button"
                    className={st === 'Declined' ? 'btn-outline btn-sm text-danger' : 'btn-outline btn-sm'}
                    onClick={() => handleChangeStatus(viewQuote, st)}
                  >
                    {`Mark ${stageForStatus(st)}`}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className="btn-outline btn-sm" onClick={() => handlePrint(viewQuote)}>
                  <Printer size={14} aria-hidden="true" /> Print / PDF
                </button>
                <button className="btn-secondary" onClick={() => setViewQuote(null)}>Close</button>
              </div>
            </div>
          }
        >
          <div className="p-4 space-y-6 bg-white border border-gray-100 rounded-xl">
            {/* Header info */}
            <div className="flex justify-between items-start pb-4 border-b border-gray-200">
              <div>
                <h3 className="text-lg font-black text-gray-900 tracking-tight">Meridian Quality Management</h3>
                <p className="text-xs text-gray-500">ISO 9001 / Six Sigma / GMP Advisory Services</p>
                <p className="text-xs text-gray-500">Karachi, Islamabad, Lahore</p>
              </div>
              <div className="text-right">
                <span className="font-mono text-base font-bold text-brand block">{viewQuote.quoteNumber}</span>
                <span className="mt-1 inline-block"><StatusBadge status={viewQuote.stage} /></span>
                {displayStatus(viewQuote) === 'Expired' && <span className="block text-2xs text-danger-600 mt-1">Expired</span>}
              </div>
            </div>

            {/* Billed To / Details */}
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-gray-400 block font-semibold uppercase">Proposal For:</span>
                <p className="font-bold text-gray-800 text-sm mt-0.5">{viewQuote.accountName}</p>
                {viewQuote.contactName && <p className="text-gray-500">Attn: {viewQuote.contactName}</p>}
                {viewQuote.dealName && <p className="text-gray-500">Deal: {viewQuote.dealName}</p>}
                {viewQuote.billing?.city && <p className="text-gray-500">{[viewQuote.billing.street, viewQuote.billing.city, viewQuote.billing.country].filter(Boolean).join(', ')}</p>}
              </div>
              <div className="text-right">
                <p><span className="text-gray-400">Issue Date:</span> <strong className="text-gray-800">{formatDate(viewQuote.issueDate)}</strong></p>
                <p><span className="text-gray-400">Valid Until:</span> <strong className="text-gray-800">{viewQuote.expiryDate ? formatDate(viewQuote.expiryDate) : '—'}</strong></p>
                <p><span className="text-gray-400">Quote Owner:</span> <strong className="text-gray-800">{viewQuote.owner}</strong></p>
                {viewQuote.carrier && <p><span className="text-gray-400">Carrier:</span> <strong className="text-gray-800">{viewQuote.carrier}</strong></p>}
              </div>
            </div>

            {/* Line Items Table */}
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-semibold">
                  <tr>
                    <th className="p-2.5 text-left">Product</th>
                    <th className="p-2.5 text-center w-14">Qty</th>
                    <th className="p-2.5 text-right w-24">List Price</th>
                    <th className="p-2.5 text-right w-20">Discount</th>
                    <th className="p-2.5 text-right w-20">Tax</th>
                    <th className="p-2.5 text-right w-24">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {Array.isArray(viewQuote.items)
                    ? viewQuote.items.map((item, idx) => {
                      const a = itemAmounts(item);
                      return (
                        <tr key={idx}>
                          <td className="p-2.5 font-medium text-gray-800">{item.productName}{item.description && <span className="block text-gray-500 font-normal">{item.description}</span>}</td>
                          <td className="p-2.5 text-center text-gray-600">{item.quantity}</td>
                          <td className="p-2.5 text-right text-gray-600">{formatCurrency(Number(item.listPrice))}</td>
                          <td className="p-2.5 text-right text-gray-600">{formatCurrency(a.discount)}</td>
                          <td className="p-2.5 text-right text-gray-600">{formatCurrency(a.tax)}</td>
                          <td className="p-2.5 text-right font-semibold text-gray-900">{formatCurrency(a.total)}</td>
                        </tr>
                      );
                    })
                    : (viewQuote.lineItems || []).map((item, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 font-medium text-gray-800">{item.description}</td>
                        <td className="p-2.5 text-center text-gray-600">{item.quantity}</td>
                        <td className="p-2.5 text-right text-gray-600">{formatCurrency(Number(item.unitPrice))}</td>
                        <td className="p-2.5 text-right text-gray-400">—</td>
                        <td className="p-2.5 text-right text-gray-400">—</td>
                        <td className="p-2.5 text-right font-semibold text-gray-900">{formatCurrency(item.total)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            {/* Totals */}
            <div className="flex justify-end text-xs">
              <div className="w-64 space-y-1.5">
                <div className="flex justify-between text-gray-600">
                  <span>Sub Total:</span>
                  <span className="font-semibold">{formatCurrency(viewAmounts.subtotal)}</span>
                </div>
                {viewAmounts.discount > 0 && (
                  <div className="flex justify-between text-success-600 font-medium">
                    <span>Discount{Array.isArray(viewQuote.items) ? '' : ` (${viewQuote.discountPercent}%)`}:</span>
                    <span>- {formatCurrency(viewAmounts.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-gray-600">
                  <span>Tax{Array.isArray(viewQuote.items) ? '' : ` (${viewQuote.taxPercent}% of discounted amount)`}:</span>
                  <span>{formatCurrency(viewAmounts.tax)}</span>
                </div>
                {!!viewAmounts.adjustment && (
                  <div className="flex justify-between text-gray-600">
                    <span>Adjustment:</span>
                    <span>{formatCurrency(viewAmounts.adjustment)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-gray-900 pt-2 border-t border-gray-200">
                  <span>Grand Total:</span>
                  <span className="text-brand text-base font-black">{formatCurrency(Number(viewQuote.grandTotal))}</span>
                </div>
              </div>
            </div>

            {/* Status history */}
            {viewQuote.history?.length > 0 && (
              <div className="text-2xs text-gray-500">
                <strong className="block text-gray-700 mb-1">Stage history</strong>
                <ul className="space-y-0.5">
                  {viewQuote.history.map((h, i) => (
                    <li key={i}>{new Date(h.at).toLocaleString()} — {stageForStatus(h.status)}</li>
                  ))}
                </ul>
              </div>
            )}
            {displayStatus(viewQuote) === 'Expired' && (
              <p className="text-2xs text-danger-600 bg-danger-50 rounded-lg p-2">This quotation passed its validity date on {formatDate(viewQuote.expiryDate)}.</p>
            )}

            {/* Terms */}
            <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 text-2xs text-gray-500">
              <strong className="block text-gray-700 mb-0.5">Terms and Conditions:</strong>
              {viewQuote.terms || viewQuote.notes || 'All audits are conducted according to ISO / IAF 17021 regulations.'}
            </div>
            {viewQuote.description && (
              <p className="text-xs text-gray-600"><strong className="text-gray-700">Description:</strong> {viewQuote.description}</p>
            )}
          </div>
        </Modal>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={handleDelete}
        title="Delete Quotation"
        message={`Are you sure you want to remove quote "${deleteConfirm?.subject}"?`}
      />
    </div>
  );
}
