import React, { useState, useMemo } from 'react';
import {
  Target, Plus, Pencil, Trash2, Eye, Download, CheckCircle2,
  DollarSign, TrendingUp, Mail, Phone, Building2, User,
  ArrowRight, ShieldCheck, Filter, Search, Award, GitBranch, AlertTriangle
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import PageHeader from '../../../components/ui/PageHeader';
import StatCard from '../../../components/ui/StatCard';
import SearchInput from '../../../components/ui/SearchInput';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import StatusBadge from '../../../components/ui/StatusBadge';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import Pagination from '../../../components/ui/Pagination';
import { useToast } from '../../../components/ui/Toast';
import { useAuth } from '../../../lib/auth';
import WhatsAppSendButton from '../../../components/whatsapp/WhatsAppSendButton';
import EmailSendButton from '../../../components/email/EmailSendButton';
import { leadMessage } from '../../../lib/shareMessages';
import DataTransferActions from '../../../components/data-transfer/DataTransferActions';
import useQuickAction from '../../../hooks/useQuickAction';
import useSearch from '../../../hooks/useSearch';
import usePagination from '../../../hooks/usePagination';
import useCollection from '../../../hooks/useCollection';
import InfoTip from '../../../components/ui/InfoTip';
import { scoreLead, findDuplicateLeads, LEAD_SCORING_RULES } from '../../../utils/leadScoring';
import { leadSources, leadStatuses } from '../../../data/leads';
import { formatCurrency, formatDate, generateId, formatNumber } from '../../../utils/format';
import DealFormModal, { emptyDealForm, dealFromForm, SuggestInput, useOwnerOptions } from '../deals/DealFormModal';

const emptyForm = {
  contactName: '', company: '', email: '', phone: '', source: 'Website', status: 'New',
  assignedTo: '', dealValue: '', lastContact: '', notes: '',
  leadOwner: '', salutation: '', firstName: '', lastName: '', title: '', fax: '', mobile: '',
  website: '', industry: '', employees: '', annualRevenue: '', rating: '', emailOptOut: false,
  secondaryEmail: '', street: '', city: '', state: '', zipCode: '', country: '', description: '',
};

const LEAD_SALUTATIONS = ['', 'Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Prof.'];
const LEAD_INDUSTRIES = [
  '', 'ASP (Application Service Provider)', 'Data/Telecom OEM', 'ERP (Enterprise Resource Planning)',
  'Government/Military', 'Large Enterprise', 'ManagementISV', 'MSP (Management Service Provider)',
  'Network Equipment Enterprise', 'Non-management ISV', 'Optical Networking', 'Service Provider',
  'Small/Medium Enterprise', 'Storage Equipment', 'Storage Service Provider', 'Systems Integrator',
  'Wireless Industry',
];
const LEAD_RATINGS = ['', 'Acquired', 'Active', 'Market Failed', 'Project Cancelled', 'Shut Down'];

/** Older leads only have contactName: split it so the edit form shows first and last name. */
const splitContactName = (name = '') => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: '', lastName: parts[0] || '' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
};

export default function Leads() {
  const [leads, setLeads] = useCollection('leads');
  const [statusFilter, setStatusFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editLead, setEditLead] = useState(null);
  const [viewLead, setViewLead] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [convertTarget, setConvertTarget] = useState(null);
  const [dealForm, setDealForm] = useState(emptyDealForm);
  const [duplicateMatches, setDuplicateMatches] = useState([]);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [deals, setDeals] = useCollection('deals');
  const addToast = useToast();
  const { user, can } = useAuth();
  const canDelete = can('records.delete');
  const ownerNames = useOwnerOptions();

  const gradeStyles = { Hot: 'badge-danger', Warm: 'badge-warning', Cold: 'badge-info' };
  const scoringHelp = `Rule-based score (0-100). ${LEAD_SCORING_RULES.map(r => `${r.factor}: ${r.points}`).join('. ')}. Hot >= 70, Warm >= 45.`;

  // Search
  const { query, setQuery, filtered: searchFiltered } = useSearch(leads, ['contactName', 'company', 'email', 'phone', 'notes', 'assignedTo']);

  // Filters
  const filteredLeads = useMemo(() => {
    return searchFiltered.filter(l => {
      const matchStatus = statusFilter === 'All' || l.status.toLowerCase() === statusFilter.toLowerCase();
      const matchSource = sourceFilter === 'All' || l.source.toLowerCase() === sourceFilter.toLowerCase();
      return matchStatus && matchSource;
    });
  }, [searchFiltered, statusFilter, sourceFilter]);

  // Pagination
  const pagination = usePagination(filteredLeads, 8);

  // Form State
  const [formData, setFormData] = useState(emptyForm);

  // A new lead starts blank, owned by whoever is adding it and last contacted today.
  const handleOpenAdd = () => {
    setEditLead(null);
    setFormData({ ...emptyForm, leadOwner: user?.fullName || '', assignedTo: user?.fullName || '', lastContact: format(new Date(), 'yyyy-MM-dd') });
    setDuplicateMatches([]);
    setAllowDuplicate(false);
    setModalOpen(true);
  };

  // Quick Create menu / command palette open this form via ?action=new
  useQuickAction('new', handleOpenAdd);

  const handleOpenEdit = (l) => {
    setEditLead(l);
    const names = l.firstName || l.lastName
      ? { firstName: l.firstName || '', lastName: l.lastName || '' }
      : splitContactName(l.contactName);
    setFormData({ ...emptyForm, ...l, ...names, lastContact: l.lastContact || '' });
    setDuplicateMatches([]);
    setAllowDuplicate(false);
    setModalOpen(true);
  };

  const setField = (key, value) => setFormData(prev => ({ ...prev, [key]: value }));

  const leadInput = (key, label, { type = 'text', ...rest } = {}) => (
    <div>
      <label htmlFor={`leads-field-${key}`} className="form-label">{label}</label>
      <input id={`leads-field-${key}`}
        type={type}
        className="form-input"
        value={formData[key] ?? ''}
        onChange={(e) => setField(key, e.target.value)}
        {...rest}
      />
    </div>
  );

  const leadSelect = (key, label, options) => (
    <div>
      <label htmlFor={`leads-field-${key}`} className="form-label">{label}</label>
      <select id={`leads-field-${key}`}
        className="form-select"
        value={formData[key] ?? ''}
        onChange={(e) => setField(key, e.target.value)}
      >
        {options.map(o => <option key={o} value={o}>{o || '-None-'}</option>)}
      </select>
    </div>
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    // The rest of the CRM (list, search, scoring, deals) reads contactName, so keep it in step.
    const contactName = [formData.firstName, formData.lastName].map(v => (v || '').trim()).filter(Boolean).join(' ');
    const record = { ...formData, contactName };
    // Duplicate detection: same email, or same contact name at the same company.
    const dups = findDuplicateLeads(record, leads, editLead?.id);
    if (dups.length && !allowDuplicate) {
      setDuplicateMatches(dups);
      return;
    }
    if (editLead) {
      setLeads(prev =>
        prev.map(l =>
          l.id === editLead.id
            ? { ...record, dealValue: Number(formData.dealValue) }
            : l
        )
      );
      addToast('Lead details updated!', 'success');
    } else {
      const newLead = {
        id: `lead-${generateId()}`,
        ...record,
        dealValue: Number(formData.dealValue),
      };
      setLeads(prev => [newLead, ...prev]);
      addToast('New lead added to sales pipeline!', 'success');
    }
    setModalOpen(false);
  };

  const handleConvertToWon = (lead) => {
    setLeads(prev =>
      prev.map(l => l.id === lead.id ? { ...l, status: 'Won' } : l)
    );
    addToast(`Lead "${lead.contactName}" successfully marked as WON! 🎉`, 'success');
  };

  // Lead -> deal conversion: opens the same form as "Add Deal", filled in with what the
  // lead already tells us. Nothing is saved until the form is submitted.
  const handleOpenConvert = (lead) => {
    setDealForm({
      ...emptyDealForm,
      name: [lead.company, lead.contactName].filter(Boolean).join(' — '),
      company: lead.company || '',
      contact: lead.contactName || '',
      owner: lead.assignedTo || user?.fullName || '',
      value: Number(lead.dealValue) || '',
      tags: ['From lead', lead.source].filter(Boolean).join(', '),
      notes: lead.notes || '',
    });
    setConvertTarget(lead);
  };

  // Creates the deal in the shared Deals/Pipeline collection and links it back to the
  // lead so it cannot be converted twice.
  const handleConvertToDeal = (e) => {
    e.preventDefault();
    const lead = convertTarget;
    if (!lead) return;
    const deal = { id: `deal-${generateId()}`, ...dealFromForm(dealForm), sourceLeadId: lead.id };
    setDeals(prev => [deal, ...prev]);
    setLeads(prev => prev.map(l => (l.id === lead.id
      ? { ...l, status: ['New', 'Contacted'].includes(l.status) ? 'Qualified' : l.status, convertedDealId: deal.id }
      : l)));
    setConvertTarget(null);
    addToast(`Deal "${deal.name}" created. Find it in Deals.`, 'success', 4000);
  };

  const handleDelete = () => {
    if (!deleteConfirm) return;
    setLeads(prev => prev.filter(l => l.id !== deleteConfirm.id));
    addToast('Lead removed.', 'success');
    setDeleteConfirm(null);
  };

  // KPIs
  const totalValue = leads.reduce((sum, l) => sum + (l.dealValue || 0), 0);
  const wonCount = leads.filter(l => l.status === 'Won').length;
  const qualifiedCount = leads.filter(l => l.status === 'Qualified' || l.status === 'Proposal').length;
  const winRate = leads.length ? Math.round((wonCount / leads.length) * 100) : 0;

  return (
    <div>
      <PageHeader
        title="Leads"
        subtitle="Manage prospective clients, audit inquiries, and sales qualification opportunities."
        breadcrumbs={[
          { label: 'Sales Analytics', href: '/sales-analytics' },
          { label: 'Leads' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <DataTransferActions entityType="leads" records={leads} setRecords={setLeads} filtered={filteredLeads} />
            <button onClick={handleOpenAdd} className="btn-primary">
              <Plus size={16} /> Add Lead
            </button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Total Inquiries"
          value={leads.length}
          subtitle="All incoming prospects"
          icon={Target}
          iconColor="bg-primary-100 text-brand"
        />
        <StatCard
          title="Pipeline Volume"
          value={formatCurrency(totalValue)}
          subtitle="Unweighted total"
          icon={DollarSign}
          iconColor="bg-success/10 text-success"
        />
        <StatCard
          title="Qualified / Proposal"
          value={qualifiedCount}
          subtitle="High probability deals"
          icon={TrendingUp}
          iconColor="bg-info/10 text-info"
        />
        <StatCard
          title="Conversion Win Rate"
          value={`${winRate}%`}
          subtitle={`${wonCount} won to date`}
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
              placeholder="Search contact, company, email..."
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <FilterDropdown
              value={sourceFilter}
              onChange={setSourceFilter}
              options={[
                { value: 'All', label: 'All Sources' },
                ...leadSources.map(s => ({ value: s, label: s }))
              ]}
            />
            <FilterDropdown
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'All', label: 'All Statuses' },
                ...leadStatuses.map(s => ({ value: s, label: s }))
              ]}
            />
          </div>
        </div>
      </div>

      {/* Leads Table */}
      <div className="card mb-6 overflow-hidden">
        <div className="table-container">
          {/* Headers may wrap so the 9 columns fit laptop widths without a horizontal scrollbar. */}
          <table className="data-table [&_th]:whitespace-normal [&_th]:align-bottom [&_th]:px-3 [&_td]:px-3">
            <thead>
              <tr>
                <th>Lead Name</th>
                <th>Company</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Lead Source</th>
                <th className="w-28">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagination.paginatedData.map(l => (
                <tr key={l.id}>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-primary-100 text-brand font-bold text-xs flex items-center justify-center shrink-0">
                        {l.contactName.split(' ').map(w => w[0]).join('').slice(0, 2)}
                      </div>
                      <div className="min-w-0 max-w-[10rem]">
                        <p className="font-semibold text-xs text-gray-900 truncate" title={l.contactName}>{l.contactName}</p>
                      </div>
                    </div>
                  </td>
                  <td><p className="text-xs text-gray-700 truncate max-w-[12rem]" title={l.company}>{l.company}</p></td>
                  <td><p className="text-xs text-gray-700 truncate max-w-[12rem]" title={l.email}>{l.email}</p></td>
                  <td><p className="text-xs text-gray-700">{l.phone}</p></td>
                  <td>
                    <span className="badge-secondary text-2xs font-medium">{l.source}</span>
                  </td>
                  <td>
                    <div className="flex items-center gap-0.5">
                      {l.convertedDealId ? (
                        <Link
                          to={`/sales-analytics/deals?q=${encodeURIComponent(deals.find(d => d.id === l.convertedDealId)?.name || l.company)}`}
                          className="p-1 text-brand hover:bg-primary-100 rounded"
                          title="View converted deal"
                          aria-label={`View deal converted from ${l.contactName}`}
                        >
                          <GitBranch size={14} />
                        </Link>
                      ) : l.status !== 'Lost' && (
                        <button
                          onClick={() => handleOpenConvert(l)}
                          className="p-1 text-gray-400 hover:text-brand hover:bg-primary-100 rounded"
                          title="Convert to deal"
                          aria-label={`Convert ${l.contactName} to a deal`}
                        >
                          <GitBranch size={14} />
                        </button>
                      )}
                      {l.status !== 'Won' && (
                        <button
                          onClick={() => handleConvertToWon(l)}
                          className="p-1 text-success hover:bg-success/10 rounded"
                          title="Convert to Won"
                          aria-label={`Mark ${l.contactName} as won`}
                        >
                          <CheckCircle2 size={15} />
                        </button>
                      )}
                      <WhatsAppSendButton title={`Lead: ${l.contactName}`} phone={l.phone} message={() => leadMessage(l)} />
                      <EmailSendButton title={`Lead: ${l.contactName}`} company={l.company} to={l.email} name={l.contactName} subject={`Following up: ${l.company || 'your enquiry'}`} details={() => leadMessage(l)} />
                      <button
                        onClick={() => setViewLead(l)}
                        className="p-1 text-gray-400 hover:text-brand rounded"
                        title="View Details"
                        aria-label={`View ${l.contactName}`}
                      >
                        <Eye size={14} />
                      </button>
                      <button
                        onClick={() => handleOpenEdit(l)}
                        className="p-1 text-gray-400 hover:text-info rounded"
                        title="Edit Lead"
                        aria-label={`Edit ${l.contactName}`}
                      >
                        <Pencil size={14} />
                      </button>
                      {canDelete && (
                        <button
                          onClick={() => setDeleteConfirm(l)}
                          className="p-1 text-gray-400 hover:text-danger rounded"
                          title="Delete Lead"
                          aria-label={`Delete ${l.contactName}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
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
        pageSize={pagination.pageSize}
        onPageSizeChange={pagination.setPageSize}
      />

      {/* Add / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editLead ? 'Edit Lead Details' : 'Capture New Lead'}
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" form="leads-submit-form" className="btn-primary">
              {editLead ? 'Save Changes' : 'Create Lead'}
            </button>
          </>
        }
      >
        <form id="leads-submit-form" onSubmit={handleSubmit} className="space-y-4">
          {duplicateMatches.length > 0 && (
            <div role="alert" className="p-3 rounded-lg border border-accent-200 bg-accent-50 text-xs text-secondary-700 space-y-2">
              <p className="flex items-center gap-1.5 font-semibold text-accent-600">
                <AlertTriangle size={14} aria-hidden="true" /> Possible duplicate — {duplicateMatches.length} existing lead(s) match
              </p>
              <ul className="list-disc pl-5">
                {duplicateMatches.map(d => <li key={d.id}>{d.contactName} · {d.company} · {d.email} ({d.status})</li>)}
              </ul>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={allowDuplicate} onChange={(e) => setAllowDuplicate(e.target.checked)} />
                This is a different lead — save anyway
              </label>
            </div>
          )}
          <h4 className="font-semibold text-gray-800 text-xs">Lead Information</h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="leads-field-leadOwner" className="form-label">Lead Owner</label>
              <SuggestInput id="leads-field-leadOwner"
                value={formData.leadOwner ?? ''}
                onChange={(v) => setField('leadOwner', v)}
                options={ownerNames}
              />
            </div>
            <div>
              <label htmlFor="leads-field-firstName" className="form-label">First Name</label>
              <div className="flex gap-2">
                <select
                  aria-label="Salutation"
                  className="form-select w-24 shrink-0"
                  value={formData.salutation}
                  onChange={(e) => setField('salutation', e.target.value)}
                >
                  {LEAD_SALUTATIONS.map(s => <option key={s} value={s}>{s || '-None-'}</option>)}
                </select>
                <input id="leads-field-firstName"
                  type="text"
                  className="form-input"
                  value={formData.firstName}
                  onChange={(e) => setField('firstName', e.target.value)}
                />
              </div>
            </div>
            {leadInput('lastName', 'Last Name *', { required: true })}
            {leadInput('title', 'Title')}
            {leadInput('company', 'Company *', { required: true, placeholder: 'e.g. Textile Corp Pakistan' })}
            {leadInput('email', 'Email *', { type: 'email', required: true })}
            {leadInput('phone', 'Phone')}
            {leadInput('fax', 'Fax')}
            {leadInput('mobile', 'Mobile')}
            {leadInput('website', 'Website', { placeholder: 'https://' })}
            {leadSelect('source', 'Lead Source', leadSources)}
            {leadSelect('status', 'Lead Status', leadStatuses)}
            {leadSelect('industry', 'Industry', LEAD_INDUSTRIES)}
            {leadInput('employees', 'No. of Employees', { type: 'number', min: '0' })}
            {leadInput('annualRevenue', 'Annual Revenue (SAR)', { type: 'number', min: '0' })}
            {leadSelect('rating', 'Rating', LEAD_RATINGS)}
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs text-gray-700">
                <input
                  type="checkbox"
                  checked={!!formData.emailOptOut}
                  onChange={(e) => setField('emailOptOut', e.target.checked)}
                />
                Email Opt Out
              </label>
            </div>
            {leadInput('secondaryEmail', 'Secondary Email', { type: 'email' })}
            {leadInput('dealValue', 'Value (SAR)', { type: 'number', min: '0' })}
            {leadInput('assignedTo', 'Assigned Consultant')}
            {leadInput('lastContact', 'Last Contact', { type: 'date' })}
          </div>

          <h4 className="font-semibold text-gray-800 text-xs">Address Information</h4>
          <div className="grid grid-cols-2 gap-3">
            {leadInput('street', 'Street')}
            {leadInput('city', 'City')}
            {leadInput('state', 'State')}
            {leadInput('zipCode', 'Zip Code')}
            {leadInput('country', 'Country')}
          </div>

          <h4 className="font-semibold text-gray-800 text-xs">Description Information</h4>
          <div>
            <label htmlFor="leads-field-description" className="form-label">Description</label>
            <textarea id="leads-field-description"
              rows={2}
              className="form-input"
              value={formData.description}
              onChange={(e) => setField('description', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="leads-field-10" className="form-label">Discovery Notes</label>
            <textarea id="leads-field-10"
              rows={2}
              className="form-input"
              value={formData.notes}
              onChange={(e) => setField('notes', e.target.value)}
              placeholder="Client requirements, standard focus..."
            />
          </div>
        </form>
      </Modal>

      {/* View Lead Modal */}
      {viewLead && (
        <Modal
          isOpen={!!viewLead}
          onClose={() => setViewLead(null)}
          title={`Lead: ${viewLead.contactName}`}
          size="md"
          footer={
            <button className="btn-secondary" onClick={() => setViewLead(null)}>Close</button>
          }
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <h3 className="text-base font-bold text-gray-900">{viewLead.contactName}</h3>
                <p className="text-xs text-gray-500">{viewLead.company}</p>
              </div>
              <StatusBadge status={viewLead.status} />
            </div>

            <div className="grid grid-cols-2 gap-3 bg-gray-50 p-3 rounded-xl border border-gray-100 text-xs">
              <div>
                <span className="text-gray-400 block">Email</span>
                <span className="font-semibold text-gray-800 break-all">{viewLead.email}</span>
              </div>
              <div>
                <span className="text-gray-400 block">Phone</span>
                <span className="font-semibold text-gray-800">{viewLead.phone || '—'}</span>
              </div>
              <div>
                <span className="text-gray-400 block">Source</span>
                <span className="font-semibold text-gray-800">{viewLead.source}</span>
              </div>
              <div>
                <span className="text-gray-400 block">Assigned Owner</span>
                <span className="font-semibold text-gray-800">{viewLead.assignedTo || '—'}</span>
              </div>
            </div>

            <div className="p-3 bg-primary-50 rounded-xl border border-primary-300/70 flex justify-between items-center">
              <div>
                <span className="text-2xs text-gray-500 uppercase tracking-wide block">Opportunity Value</span>
                <span className="text-base font-bold text-brand">{formatCurrency(viewLead.dealValue)}</span>
              </div>
              <span className="text-2xs text-gray-400">Last contact: {formatDate(viewLead.lastContact)}</span>
            </div>

            {(() => {
              const { score, grade, breakdown } = scoreLead(viewLead);
              return (
                <div className="text-xs border border-gray-100 rounded-xl p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-gray-400">Lead score</span>
                    <span className="flex items-center gap-1.5"><strong className="text-gray-800 text-sm">{score}/100</strong><span className={gradeStyles[grade]}>{grade}</span></span>
                  </div>
                  <ul className="space-y-1">
                    {breakdown.map(b => (
                      <li key={b.factor} className="flex justify-between text-gray-600"><span>{b.factor} <span className="text-gray-400">({b.detail})</span></span><span className="font-semibold">+{b.points}</span></li>
                    ))}
                  </ul>
                </div>
              );
            })()}

            <div className="text-xs">
              <span className="text-gray-400 block mb-1">Discovery Notes:</span>
              <p className="text-gray-700 bg-gray-50 p-2.5 rounded-lg border border-gray-100">{viewLead.notes || 'No notes logged.'}</p>
            </div>
          </div>
        </Modal>
      )}

      {/* Convert to Deal */}
      <DealFormModal
        isOpen={!!convertTarget}
        onClose={() => setConvertTarget(null)}
        onSubmit={handleConvertToDeal}
        title="Convert Lead to Deal"
        submitLabel="Create Deal"
        form={dealForm}
        setForm={setDealForm}
        intro={
          <p className="flex items-start gap-2 p-3 rounded-xl border border-primary-300/70 bg-primary-50 text-xs text-gray-700">
            <GitBranch size={14} className="text-brand shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Filled in from the lead <strong>{convertTarget?.contactName}</strong>. Check the details and change anything you need.
              The lead stays in your list, linked to this deal.
            </span>
          </p>
        }
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={handleDelete}
        title="Delete Lead"
        message={`Are you sure you want to remove lead "${deleteConfirm?.contactName}"?`}
      />
    </div>
  );
}
