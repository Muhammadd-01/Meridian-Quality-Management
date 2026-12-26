import React, { useState, useMemo } from 'react';
import {
  DollarSign, Plus, Pencil, Trash2, Eye, Download, CheckCircle2,
  TrendingUp, Award, Clock, ArrowRight, Building2, User,
  Filter, Search, Layers, ChevronRight, XCircle
} from 'lucide-react';

const LOST_REASONS = ['Price / budget', 'Chose a competitor', 'No decision / stalled', 'Timing', 'Scope mismatch', 'Other'];
import PageHeader from '../../../components/ui/PageHeader';
import StatCard from '../../../components/ui/StatCard';
import SearchInput from '../../../components/ui/SearchInput';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import StatusBadge from '../../../components/ui/StatusBadge';
import ProgressBar from '../../../components/ui/ProgressBar';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import { useToast } from '../../../components/ui/Toast';
import { useAuth } from '../../../lib/auth';
import WhatsAppSendButton from '../../../components/whatsapp/WhatsAppSendButton';
import EmailSendButton from '../../../components/email/EmailSendButton';
import { dealMessage } from '../../../lib/shareMessages';
import useCollection from '../../../hooks/useCollection';
import DataTransferActions from '../../../components/data-transfer/DataTransferActions';
import useQuickAction from '../../../hooks/useQuickAction';
import useSearch from '../../../hooks/useSearch';
import { formatCurrency, formatDate, generateId } from '../../../utils/format';
import DealFormModal, { DEAL_FORM_STAGES as stages, emptyDealForm, dealFromForm } from './DealFormModal';
import DealDocumentSections, { OpenDocumentButton, quoteLabel } from './DealDocuments';
import { DOC_KINDS, uploadDealDocument, deleteDealDocument } from '../../../lib/dealDocuments';
import { whenSaved } from '../../../lib/pendingSaves';
import { normalizeQuote } from '../../../lib/quotes';
import { latestFollowUp, recordedFollowUps } from '../../../lib/dealFollowUps';

// Deal fields added for documents, the linked quotation and the purchase order.
const emptyForm = {
  ...emptyDealForm, quotationId: '', poStatus: '', poNumber: '', proposalFile: null, quotationFile: null, poFile: null,
};

// Board columns from the reference. Saved stages are unchanged; each maps to one column.
const BOARD_COLUMNS = [
  { key: 'inProcess', label: 'In Process', probability: 90, tone: 'border-info bg-info/10', badge: 'badge-info' },
  { key: 'awarded', label: 'Awarded', probability: 100, tone: 'border-success bg-success/10', badge: 'badge-success' },
  { key: 'lost', label: 'Closed Lost', probability: 0, tone: 'border-danger bg-danger/10', badge: 'badge-danger' },
  { key: 'lostCompetition', label: 'Closed Lost to Competition', probability: 0, tone: 'border-danger bg-danger/10', badge: 'badge-danger' },
];

const boardColumnOf = (d) => {
  if (d.stage === 'Closed Won') return 'awarded';
  if (d.stage === 'Closed Lost') return d.lostReason === 'Chose a competitor' ? 'lostCompetition' : 'lost';
  return 'inProcess';
};

export default function Deals() {
  const [deals, setDeals] = useCollection('deals');
  const [contactList] = useCollection('contacts');
  const [quotations] = useCollection('quotations');
  const [followUps] = useCollection('followUps');
  const [activities] = useCollection('activities');
  const [accounts] = useCollection('companies');
  const [saving, setSaving] = useState(false);
  // Files chosen or removed in the form, per kind: { file?, remove?, status?, error? }
  const [docChanges, setDocChanges] = useState({});
  const contactOf = (d) => {
    const n = (v) => String(v || '').trim().toLowerCase();
    return contactList.find(c => n(c.name) === n(d.contact) && (!d.company || n(c.company) === n(d.company)))
      || contactList.find(c => n(c.name) === n(d.contact));
  };
  const contactPhone = (d) => {
    const n = (v) => String(v || '').trim().toLowerCase();
    return contactList.find(c => n(c.name) === n(d.contact) && (!d.company || n(c.company) === n(d.company)))?.phone
      || contactList.find(c => n(c.name) === n(d.contact))?.phone || '';
  };
  const [stageFilter, setStageFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editDeal, setEditDeal] = useState(null);
  const [viewDeal, setViewDeal] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [outcomeDeal, setOutcomeDeal] = useState(null); // { deal, outcome: 'won' | 'lost' }
  const [lostReason, setLostReason] = useState(LOST_REASONS[0]);
  const [lostNote, setLostNote] = useState('');
  const addToast = useToast();
  const { user, can } = useAuth();
  const canDelete = can('records.delete');

  // Search
  const { query, setQuery, filtered: searchFiltered } = useSearch(deals, ['name', 'company', 'contact', 'owner', 'notes']);

  // Filters
  const filteredDeals = useMemo(() => {
    if (stageFilter === 'All') return searchFiltered;
    return searchFiltered.filter(d => d.stage === stageFilter);
  }, [searchFiltered, stageFilter]);

  // Form State
  const [formData, setFormData] = useState(emptyForm);

  // A new deal starts blank, owned by whoever is adding it.
  const handleOpenAdd = () => {
    setEditDeal(null);
    setFormData({ ...emptyForm, owner: user?.fullName || '' });
    setDocChanges({});
    setModalOpen(true);
  };

  // Quick Create menu / command palette open this form via ?action=new
  useQuickAction('new', handleOpenAdd);

  const handleOpenEdit = (deal) => {
    setEditDeal(deal);
    setFormData({
      ...emptyForm,
      ...deal,
      expectedClose: deal.expectedClose || '',
      tags: Array.isArray(deal.tags) ? deal.tags.join(', ') : deal.tags || '',
      // A won deal saved before the 100% rule shows (and saves) 100.
      ...(deal.stage === 'Closed Won' ? { probability: 100 } : {}),
    });
    setDocChanges({});
    setModalOpen(true);
  };

  const closeForm = () => { if (!saving) setModalOpen(false); };

  /**
   * Saves the deal, then uploads any files chosen in the form (a file needs a saved
   * deal), stores what the API returns on the deal, and finally deletes files the
   * deal no longer uses. A failed upload leaves the rest of the deal saved.
   */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const dealId = editDeal ? editDeal.id : `deal-${generateId()}`;
    const record = { ...dealFromForm(formData), id: dealId, poNumber: String(formData.poNumber || '').trim() };
    const unused = []; // paths of files the deal stops using
    Object.entries(DOC_KINDS).forEach(([kind, { field }]) => {
      const change = docChanges[kind];
      if (change?.remove && !change.file) {
        if (record[field]?.path) unused.push(record[field].path);
        record[field] = null;
      }
    });
    const uploads = Object.entries(docChanges).filter(([, c]) => c?.file && c.status !== 'done');

    setSaving(true);
    setDeals(prev => (editDeal ? prev.map(d => (d.id === dealId ? record : d)) : [record, ...prev]));
    if (!(await whenSaved())) {
      setSaving(false);
      addToast('The deal could not be saved, so no files were uploaded. Please try again.', 'error');
      return;
    }

    const patch = {};
    const failed = [];
    for (const [kind, change] of uploads) { // one at a time, each with its own status
      const { field, label } = DOC_KINDS[kind];
      setDocChanges(prev => ({ ...prev, [kind]: { ...change, status: 'uploading' } }));
      try {
        patch[field] = await uploadDealDocument(dealId, kind, change.file); // eslint-disable-line no-await-in-loop
        if (record[field]?.path) unused.push(record[field].path);
        setDocChanges(prev => ({ ...prev, [kind]: { ...change, status: 'done' } }));
      } catch (err) {
        failed.push(`${label}: ${err?.message || 'upload failed'}`);
        setDocChanges(prev => ({ ...prev, [kind]: { ...change, status: 'error', error: err?.message } }));
      }
    }
    if (Object.keys(patch).length) {
      setDeals(prev => prev.map(d => (d.id === dealId ? { ...d, ...patch } : d)));
      await whenSaved();
    }
    unused.forEach(path => deleteDealDocument(dealId, path).catch(() => {})); // tidy-up only

    setSaving(false);
    if (failed.length) {
      // Stay on the form (now editing the saved deal) so the user can retry the upload.
      setEditDeal({ ...record, ...patch });
      setFormData(f => ({ ...f, ...patch }));
      addToast({ title: 'Deal saved, but a file was not uploaded', message: failed.join(' · ') }, 'error');
      return;
    }
    addToast(editDeal ? 'Deal record updated!' : 'Deal successfully created!', 'success');
    setModalOpen(false);
  };

  // Record a won/lost outcome. Lost deals keep a reason for win/loss analysis.
  const handleRecordOutcome = (e) => {
    e?.preventDefault?.();
    if (!outcomeDeal) return;
    const { deal, outcome } = outcomeDeal;
    const closedAt = new Date().toISOString().slice(0, 10);
    setDeals(prev => prev.map(d => (d.id === deal.id
      ? outcome === 'won'
        ? { ...d, stage: 'Closed Won', status: 'Won', probability: 100, closedAt, lostReason: undefined, lostNote: undefined }
        : { ...d, stage: 'Closed Lost', status: 'Lost', probability: 0, closedAt, lostReason, lostNote: lostNote.trim() }
      : d)));
    addToast(outcome === 'won' ? `"${deal.name}" marked as won.` : `"${deal.name}" marked as lost (${lostReason}).`, 'success');
    setOutcomeDeal(null);
  };

  const handleAdvanceStage = (deal) => {
    const curIdx = stages.indexOf(deal.stage);
    if (curIdx < stages.length - 2) {
      const nextStage = stages[curIdx + 1];
      const nextProb = nextStage === 'Closed Won' ? 100 : Math.min(95, deal.probability + 20);
      setDeals(prev =>
        prev.map(d =>
          d.id === deal.id
            ? { ...d, stage: nextStage, probability: nextProb, status: nextStage === 'Closed Won' ? 'Won' : 'Active' }
            : d
        )
      );
      addToast(`Deal advanced to ${nextStage}!`, 'success');
    }
  };

  const handleDelete = () => {
    if (!deleteConfirm) return;
    setDeals(prev => prev.filter(d => d.id !== deleteConfirm.id));
    addToast('Deal deleted.', 'success');
    setDeleteConfirm(null);
  };

  // KPIs
  const totalValue = deals.reduce((sum, d) => sum + (d.value || 0), 0);
  const weightedPipeline = deals.reduce((sum, d) => sum + ((d.value || 0) * (d.probability || 0) / 100), 0);
  const wonRevenue = deals.filter(d => d.stage === 'Closed Won').reduce((sum, d) => sum + (d.value || 0), 0);
  const avgProb = deals.length ? Math.round(deals.reduce((acc, d) => acc + (d.probability || 0), 0) / deals.length) : 0;

  return (
    <div>
      <PageHeader
        title="Deals"
        subtitle="Manage deal stages, contract probability, weighted sales forecast, and account pipeline."
        breadcrumbs={[
          { label: 'Sales Analytics', href: '/sales-analytics' },
          { label: 'Deals' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <DataTransferActions entityType="deals" records={deals} setRecords={setDeals} filtered={filteredDeals} />
            <button onClick={handleOpenAdd} className="btn-primary">
              <Plus size={16} /> Add Deal
            </button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Total Deals Pipeline"
          value={formatCurrency(totalValue)}
          subtitle={`${deals.length} active opportunities`}
          icon={DollarSign}
          iconColor="bg-primary-100 text-brand"
        />
        <StatCard
          title="Weighted Forecast"
          value={formatCurrency(Math.round(weightedPipeline))}
          subtitle="Probability weighted"
          icon={TrendingUp}
          iconColor="bg-info/10 text-info"
        />
        <StatCard
          title="Closed Won Revenue"
          value={formatCurrency(wonRevenue)}
          subtitle="Secured contracts"
          icon={CheckCircle2}
          iconColor="bg-success/10 text-success"
        />
        <StatCard
          title="Avg Win Probability"
          value={`${avgProb}%`}
          subtitle="Portfolio confidence"
          icon={Award}
          iconColor="bg-accent/10 text-accent"
        />
      </div>

      {/* Filters and Search */}
      <div className="card p-4 mb-6">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="w-full sm:w-80">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search deal, company, owner..."
            />
          </div>
          <div className="flex items-center gap-3">
            <FilterDropdown
              value={stageFilter}
              onChange={setStageFilter}
              options={[
                { value: 'All', label: 'All Stages' },
                ...stages.map(s => ({ value: s, label: s }))
              ]}
            />
          </div>
        </div>
      </div>

      {/* Deals Board: one column per stage, like the reference */}
      <div className="overflow-x-auto pb-2 mb-6">
        <div className="flex gap-4 min-w-max">
          {BOARD_COLUMNS.map(col => {
            const colDeals = filteredDeals.filter(d => boardColumnOf(d) === col.key);
            const colTotal = colDeals.reduce((sum, d) => sum + (Number(d.value) || 0), 0);
            return (
              <section key={col.key} className="w-72 shrink-0 flex flex-col" aria-label={`${col.label} deals`}>
                <div className={`rounded-xl border-t-4 ${col.tone} px-3 py-2.5 mb-3`}>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-gray-800">{col.label}</span>
                    <span className={`${col.badge} text-2xs`}>{colDeals.length}</span>
                    <span className="text-gray-400">•</span>
                    <span className="text-gray-600">{col.probability}%</span>
                  </div>
                  <p className="text-sm font-bold text-gray-900 mt-0.5">{formatCurrency(colTotal)}</p>
                </div>

                <div className="flex-1 space-y-3 max-h-[36rem] overflow-y-auto pr-1">
                  {colDeals.length === 0 ? (
                    <div className="card p-6 text-center text-xs text-gray-500">No deals found.</div>
                  ) : colDeals.map(d => {
                    const closed = d.stage === 'Closed Won' || d.stage === 'Closed Lost';
                    const overdue = !closed && d.expectedClose && d.expectedClose < new Date().toISOString().slice(0, 10);
                    return (
                      <article key={d.id} className="card p-3 text-xs space-y-0.5">
                        <button
                          type="button"
                          onClick={() => setViewDeal(d)}
                          className="font-semibold text-gray-900 text-left hover:text-brand"
                        >
                          {d.name}
                        </button>
                        {d.owner && <p className="text-gray-700">{d.owner}</p>}
                        {d.company && <p className="text-gray-700">{d.company}</p>}
                        {d.contact && <p className="text-gray-700">{d.contact}</p>}
                        <p className="font-bold text-brand">{formatCurrency(d.value)}</p>
                        {d.expectedClose && (
                          <p className={overdue ? 'text-danger-600 font-medium' : 'text-gray-500'}>{formatDate(d.expectedClose)}</p>
                        )}

                        <div className="flex items-center gap-1 pt-2 mt-1.5 border-t border-gray-100">
                          {!closed && (
                            <>
                              <button
                                onClick={() => handleAdvanceStage(d)}
                                className="p-1 text-brand hover:bg-primary-100 rounded"
                                title="Advance Stage"
                                aria-label={`Advance ${d.name} to the next stage`}
                              >
                                <ChevronRight size={15} />
                              </button>
                              <button
                                onClick={() => setOutcomeDeal({ deal: d, outcome: 'won' })}
                                className="p-1 text-success hover:bg-success/10 rounded"
                                title="Mark Won"
                                aria-label={`Mark ${d.name} as won`}
                              >
                                <CheckCircle2 size={14} />
                              </button>
                              <button
                                onClick={() => { setLostReason(LOST_REASONS[0]); setLostNote(''); setOutcomeDeal({ deal: d, outcome: 'lost' }); }}
                                className="p-1 text-gray-400 hover:text-danger hover:bg-danger/10 rounded"
                                title="Mark Lost"
                                aria-label={`Mark ${d.name} as lost`}
                              >
                                <XCircle size={14} />
                              </button>
                            </>
                          )}
                          <WhatsAppSendButton title={`Deal: ${d.name}`} phone={contactPhone(d)} message={() => dealMessage(d)} />
                          <EmailSendButton title={`Deal: ${d.name}`} company={d.company} to={contactOf(d)?.email} name={d.contact} subject={d.name} details={() => dealMessage(d)} />
                          <button
                            onClick={() => setViewDeal(d)}
                            className="p-1 text-gray-400 hover:text-brand rounded"
                            title="View Details"
                            aria-label={`View ${d.name}`}
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(d)}
                            className="p-1 text-gray-400 hover:text-info rounded"
                            title="Edit Deal"
                            aria-label={`Edit ${d.name}`}
                          >
                            <Pencil size={14} />
                          </button>
                          {canDelete && (
                            <button
                              onClick={() => setDeleteConfirm(d)}
                              className="p-1 text-gray-400 hover:text-danger rounded"
                              title="Delete Deal"
                              aria-label={`Delete ${d.name}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* Add / Edit Modal */}
      <DealFormModal
        isOpen={modalOpen}
        onClose={closeForm}
        onSubmit={handleSubmit}
        title={editDeal ? 'Edit Deal' : 'Create Sales Deal'}
        submitLabel={editDeal ? 'Save Changes' : 'Create Deal'}
        form={formData}
        setForm={setFormData}
        saving={saving}
      >
        <DealDocumentSections
          form={formData}
          setForm={setFormData}
          dealId={editDeal?.id}
          changes={docChanges}
          setChanges={setDocChanges}
          disabled={saving}
        />
      </DealFormModal>

      {/* View Deal Modal */}
      {viewDeal && (
        <Modal
          isOpen={!!viewDeal}
          onClose={() => setViewDeal(null)}
          title={viewDeal.name}
          size="md"
          footer={
            <button className="btn-secondary" onClick={() => setViewDeal(null)}>Close</button>
          }
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <span className="text-2xs text-gray-400 uppercase tracking-wide block">Organization</span>
                <span className="text-sm font-bold text-gray-900">{viewDeal.company}</span>
                <span className="text-xs text-gray-500 block">Contact: {viewDeal.contact || '—'}</span>
              </div>
              <StatusBadge status={viewDeal.stage} />
            </div>

            <div className="grid grid-cols-2 gap-3 bg-gray-50 p-3 rounded-xl border border-gray-100 text-xs">
              <div>
                <span className="text-gray-400 block">Contract Value</span>
                <span className="font-bold text-brand text-sm">{formatCurrency(viewDeal.value)}</span>
              </div>
              <div>
                <span className="text-gray-400 block">Close Probability</span>
                <span className="font-bold text-gray-800 text-sm">{viewDeal.probability}%</span>
              </div>
              <div>
                <span className="text-gray-400 block">Target Close</span>
                <span className="font-medium text-gray-700">{viewDeal.expectedClose ? formatDate(viewDeal.expectedClose) : '—'}</span>
              </div>
              <div>
                <span className="text-gray-400 block">Account Owner</span>
                <span className="font-medium text-gray-700">{viewDeal.owner || '—'}</span>
              </div>
            </div>

            <DealExtras deal={viewDeal} quotations={quotations} followUpData={{ followUps, activities, accounts }} />

            <div className="text-xs">
              {viewDeal.stage === 'Closed Lost' && viewDeal.lostReason && (
                <p className="mb-2 p-2.5 rounded-lg bg-danger-50 text-danger-600">
                  <strong>Lost reason:</strong> {viewDeal.lostReason}{viewDeal.lostNote ? ` — ${viewDeal.lostNote}` : ''}
                </p>
              )}
              <span className="text-gray-400 block mb-1">Scope & Key Notes:</span>
              <p className="text-gray-700 bg-gray-50 p-2.5 rounded-lg border border-gray-100">{viewDeal.notes || 'No notes logged.'}</p>
            </div>
          </div>
        </Modal>
      )}

      {/* Won / Lost outcome */}
      <Modal
        isOpen={!!outcomeDeal}
        onClose={() => setOutcomeDeal(null)}
        title={outcomeDeal?.outcome === 'won' ? 'Mark deal as won' : 'Mark deal as lost'}
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setOutcomeDeal(null)}>Cancel</button>
            <button type="submit" form="deal-outcome-form" className={outcomeDeal?.outcome === 'won' ? 'btn-primary' : 'btn-danger'}>
              {outcomeDeal?.outcome === 'won' ? 'Mark Won' : 'Mark Lost'}
            </button>
          </>
        }
      >
        <form id="deal-outcome-form" onSubmit={handleRecordOutcome} className="space-y-3">
          <p className="text-sm text-gray-600">
            <strong>{outcomeDeal?.deal.name}</strong> · {formatCurrency(outcomeDeal?.deal.value || 0)}
          </p>
          {outcomeDeal?.outcome === 'lost' && (
            <>
              <div>
                <label htmlFor="lost-reason" className="form-label">Lost reason *</label>
                <select id="lost-reason" className="form-select" value={lostReason} onChange={(e) => setLostReason(e.target.value)} required>
                  {LOST_REASONS.map(r => <option key={r}>{r}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="lost-note" className="form-label">Details</label>
                <textarea id="lost-note" rows={3} className="form-input" value={lostNote} onChange={(e) => setLostNote(e.target.value)} placeholder="What happened? (optional)" />
              </div>
            </>
          )}
          {outcomeDeal?.outcome === 'won' && (
            <p className="text-xs text-gray-500">The deal moves to Closed Won with 100% probability and counts toward won revenue.</p>
          )}
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={handleDelete}
        title="Delete Deal"
        message={`Are you sure you want to remove deal "${deleteConfirm?.name}"?`}
      />
    </div>
  );
}

/** Deal details: last follow-up, documents, the linked quotation and the purchase order. */
function DealExtras({ deal, quotations, followUpData }) {
  const last = latestFollowUp(deal, recordedFollowUps(deal, followUpData));
  const quote = deal.quotationId ? quotations.map(normalizeQuote).find(q => q.id === deal.quotationId) : null;
  const won = deal.stage === 'Closed Won';
  const row = (label, value, action = null) => (
    <div className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <span className="text-gray-400 block">{label}</span>
        <span className="text-gray-800 font-medium break-words">{value}</span>
      </div>
      {action}
    </div>
  );
  const file = (kind, label) => {
    const f = deal[DOC_KINDS[kind].field];
    return row(label, f?.path ? f.name : '—', <OpenDocumentButton dealId={deal.id} kind={kind} file={f} />);
  };

  return (
    <div className="text-xs divide-y divide-gray-100 border border-gray-100 rounded-xl px-3">
      {row('Last follow-up', last
        ? `${last.day ? formatDate(last.day) : 'No date'}${last.text ? ` · ${last.text}` : ''} (${last.source})`
        : 'None recorded')}
      {file('proposal', 'Proposal')}
      {row('Quotation', deal.quotationId ? (quote ? quoteLabel(quote) : 'Selected quotation is not available to you') : '—')}
      {file('quotation', 'External quotation')}
      {(won || deal.poStatus || deal.poNumber || deal.poFile?.path) && (
        <>
          {row('Purchase order', deal.poStatus || 'Not set')}
          {row('PO code number', deal.poNumber || (won ? 'Not added yet' : '—'))}
          {/* A PO file saved before uploads were replaced by the status stays openable. */}
          {deal.poFile?.path && file('po', 'PO document')}
        </>
      )}
    </div>
  );
}
