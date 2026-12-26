import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Users, Plus, Pencil, Trash2, Eye, Layers, TrendingUp, CheckCircle, Tag } from 'lucide-react';
import PageHeader from '../../../components/ui/PageHeader';
import StatCard from '../../../components/ui/StatCard';
import SearchInput from '../../../components/ui/SearchInput';
import FilterDropdown from '../../../components/ui/FilterDropdown';
import StatusBadge from '../../../components/ui/StatusBadge';
import ProgressBar from '../../../components/ui/ProgressBar';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import { useToast } from '../../../components/ui/Toast';
import useCollection from '../../../hooks/useCollection';
import DataTransferActions from '../../../components/data-transfer/DataTransferActions';
import useQuickAction from '../../../hooks/useQuickAction';
import useSearch from '../../../hooks/useSearch';
import usePagination from '../../../hooks/usePagination';
import Pagination from '../../../components/ui/Pagination';
import { formatCurrency, formatNumber, formatDate, generateId } from '../../../utils/format';
import { ENTITIES } from '../../../data/entities';
import {
  DEAL_RULES, RULE_KEYS, buildAccountDirectory, describeRules, hasRules, segmentStats,
} from '../../../lib/segments';
import WinLossAnalytics from './WinLossAnalytics';

const SEARCH_FIELDS = ['name', 'description', 'criteria', 'rulesText'];
const NUMBER_RULES = ['ruleMinValue', 'ruleMaxValue'];
const fieldOptions = (key) => ENTITIES.segments.fields.find(f => f.key === key).options;

const emptyForm = {
  name: '', description: '', status: 'Active', tags: '', accountIds: [],
  ...Object.fromEntries(RULE_KEYS.map(k => [k, ''])),
};

const distinct = (accounts, key) =>
  [...new Set(accounts.map(a => String(a[key] ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));

/** Exports carry the live figures next to the stored fields. */
const EXPORT_FIELDS = [
  ...ENTITIES.segments.fields,
  { key: 'customerCount', label: 'Customers', accessor: s => s.stats.count },
  { key: 'shareOfBase', label: 'Share of Base (%)', accessor: s => s.stats.share },
  { key: 'openValue', label: 'Open Deals (SAR)', accessor: s => s.stats.open },
  { key: 'wonValue', label: 'Won Deals (SAR)', accessor: s => s.stats.won },
  { key: 'avgValue', label: 'Avg Value (SAR)', accessor: s => s.stats.average },
  { key: 'accounts', label: 'Accounts', accessor: s => s.stats.members.map(m => m.name) },
];

export default function CustomerSegments() {
  const [segments, setSegments] = useCollection('segments');
  const [accounts] = useCollection('companies');
  const [deals] = useCollection('deals');
  const [modalOpen, setModalOpen] = useState(false);
  const [editSegment, setEditSegment] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [viewId, setViewId] = useState(null);
  const [accountQuery, setAccountQuery] = useState('');
  const [formError, setFormError] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const addToast = useToast();

  // Accounts and figures are calculated from the live Accounts and Deals records.
  const directory = useMemo(() => buildAccountDirectory(accounts, deals), [accounts, deals]);
  const liveSegments = useMemo(
    () => segments.map(s => ({ ...s, rulesText: describeRules(s), stats: segmentStats(s, directory) })),
    [segments, directory]
  );
  const viewSegment = viewId ? liveSegments.find(s => s.id === viewId) : null;

  // Search
  const { query, setQuery, filtered: searchFiltered } = useSearch(liveSegments, SEARCH_FIELDS);

  // Status Filter
  const filteredSegments = useMemo(() => {
    if (statusFilter === 'All') return searchFiltered;
    return searchFiltered.filter(s => String(s.status || '').toLowerCase() === statusFilter.toLowerCase());
  }, [searchFiltered, statusFilter]);

  // Pagination
  const pagination = usePagination(filteredSegments, 6);

  // Form state
  const [formData, setFormData] = useState(emptyForm);
  const setField = (key, value) => setFormData(prev => ({ ...prev, [key]: value }));
  const preview = useMemo(() => segmentStats(formData, directory), [formData, directory]);
  const pickList = useMemo(() => {
    const q = accountQuery.trim().toLowerCase();
    return q ? directory.filter(e => e.name.toLowerCase().includes(q)) : directory;
  }, [directory, accountQuery]);
  const previewById = useMemo(() => new Map(preview.members.map(m => [m.id, m])), [preview]);

  const openForm = (seg) => {
    setEditSegment(seg);
    setFormData(seg
      ? {
          ...emptyForm,
          ...Object.fromEntries(RULE_KEYS.map(k => [k, seg[k] ?? ''])),
          name: seg.name,
          description: seg.description || '',
          status: seg.status || 'Active',
          tags: Array.isArray(seg.tags) ? seg.tags.join(', ') : seg.tags || '',
          accountIds: Array.isArray(seg.accountIds) ? seg.accountIds : [],
        }
      : emptyForm);
    setAccountQuery('');
    setFormError('');
    setModalOpen(true);
  };
  const handleOpenAdd = () => openForm(null);

  // Quick Create menu / command palette open this form via ?action=new
  useQuickAction('new', handleOpenAdd);

  const togglePicked = (entry) => {
    const member = previewById.get(entry.id);
    setFormData(prev => ({
      ...prev,
      accountIds: member?.picked
        // Also drops the id the company had before it got its own account record.
        ? prev.accountIds.filter(id => id !== entry.id && id !== `deal:${entry.name.toLowerCase()}`)
        : [...prev.accountIds, entry.id],
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const { ruleMinValue: min, ruleMaxValue: max } = formData;
    if (min !== '' && max !== '' && Number(min) > Number(max)) {
      setFormError('The minimum deal value cannot be more than the maximum.');
      return;
    }
    if (!hasRules(formData) && !formData.accountIds.length) {
      setFormError('Set at least one rule or tick at least one account.');
      return;
    }
    const data = {
      ...formData,
      ...Object.fromEntries(NUMBER_RULES.map(k => [k, formData[k] === '' ? '' : Number(formData[k])])),
      tags: formData.tags.split(',').map(t => t.trim()).filter(Boolean),
      updatedAt: new Date().toISOString().split('T')[0],
    };

    if (editSegment) {
      setSegments(prev => prev.map(s => (s.id === editSegment.id ? { ...s, ...data } : s)));
      addToast('Customer segment updated successfully!', 'success');
    } else {
      setSegments(prev => [{ id: `seg-${generateId()}`, ...data }, ...prev]);
      addToast('New customer segment created successfully!', 'success');
    }
    setModalOpen(false);
  };

  // Imports hand back the calculated fields too; they are never stored.
  const importSegments = (next) => setSegments(next.map(({ stats, rulesText, ...s }) => s));

  const handleDelete = () => {
    if (!deleteConfirm) return;
    setSegments(prev => prev.filter(s => s.id !== deleteConfirm.id));
    addToast(`Segment "${deleteConfirm.name}" deleted.`, 'success');
    setDeleteConfirm(null);
  };

  // KPIs: an account in several segments counts once.
  const classified = new Map(liveSegments.flatMap(s => s.stats.members.map(m => [m.id, m])));
  const classifiedValue = [...classified.values()].reduce((sum, m) => sum + m.value, 0);
  const avgAccountValue = classified.size ? Math.round(classifiedValue / classified.size) : 0;
  const largest = [...liveSegments].sort((a, b) => b.stats.count - a.stats.count)[0];

  return (
    <div>
      <PageHeader
        title="Customer Segments"
        subtitle="Classify and monitor quality management client cohorts by contract tier and compliance scope."
        breadcrumbs={[
          { label: 'CRM', href: '/crm' },
          { label: 'Customer Segments' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <DataTransferActions entityType="segments" records={liveSegments} setRecords={importSegments} filtered={filteredSegments} exportFields={EXPORT_FIELDS} />
            <button onClick={handleOpenAdd} className="btn-primary">
              <Plus size={16} /> Add Segment
            </button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Active Segments"
          value={segments.filter(s => s.status === 'Active').length}
          subtitle={`${segments.length} in total`}
          icon={Layers}
          iconColor="bg-primary-100 text-brand"
        />
        <StatCard
          title="Classified Accounts"
          value={formatNumber(classified.size)}
          subtitle={`of ${formatNumber(directory.length)} accounts`}
          icon={Users}
          iconColor="primrose"
        />
        <StatCard
          title="Largest Segment"
          value={largest?.stats.count ? `${largest.stats.share}%` : 'N/A'}
          subtitle={largest?.stats.count ? largest.name : 'No accounts matched'}
          icon={TrendingUp}
          iconColor="bg-accent/10 text-accent"
        />
        <StatCard
          title="Avg Account Value"
          value={formatCurrency(avgAccountValue)}
          subtitle="Won and open deals"
          icon={CheckCircle}
          iconColor="bg-success/10 text-success"
        />
      </div>

      {/* Filter and Search Bar */}
      <div className="card p-4 mb-6">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="w-full sm:w-80">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search segments by name, criteria..."
            />
          </div>
          <div className="flex items-center gap-3">
            <FilterDropdown
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'All', label: 'All Statuses' },
                { value: 'Active', label: 'Active' },
                { value: 'Inactive', label: 'Inactive' },
                { value: 'Draft', label: 'Draft' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Segment Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mb-6">
        {pagination.paginatedData.map(segment => (
          <div
            key={segment.id}
            className="card hover:shadow-card-hover transition-all duration-200 flex flex-col justify-between border-t-4 border-t-primary"
          >
            <div className="p-5">
              <div className="flex items-start justify-between gap-2 mb-3">
                <span className="badge-primary text-2xs uppercase tracking-wider font-semibold">
                  {segment.rulesText || (segment.accountIds?.length ? 'Hand-picked accounts' : 'No rules set')}
                </span>
                <StatusBadge status={segment.status} />
              </div>

              <h3 className="text-base font-bold text-gray-900 group-hover:text-brand transition-colors">
                {segment.name}
              </h3>
              <p className="text-xs text-gray-500 mt-1.5 line-clamp-2 leading-relaxed">
                {segment.description}
              </p>
              {!segment.rulesText && !segment.accountIds?.length && (
                <p className="text-xs text-gray-500 mt-1.5">
                  {segment.criteria ? `Earlier criteria: “${segment.criteria}”. ` : ''}Edit this segment to set rules or pick accounts.
                </p>
              )}

              {/* Progress bar of Base Share */}
              <div className="mt-4 pt-3 border-t border-gray-100">
                <div className="flex justify-between items-center text-xs mb-1.5">
                  <span className="text-gray-500 font-medium">Share of all accounts</span>
                  <span className="font-semibold text-gray-800">{segment.stats.share}%</span>
                </div>
                <ProgressBar value={segment.stats.share} size="sm" color="bg-primary" showLabel={false} />
              </div>

              {/* Metrics */}
              <div className="grid grid-cols-3 gap-2 mt-4 bg-gray-50/70 p-3 rounded-lg border border-gray-100">
                <div>
                  <span className="text-[11px] text-gray-400 uppercase tracking-wide block">Accounts</span>
                  <span className="text-sm font-bold text-gray-800">{segment.stats.count}</span>
                </div>
                {[['Open deals', segment.stats.open], ['Won', segment.stats.won]].map(([label, amount]) => (
                  <div key={label} className="min-w-0">
                    <span className="text-[11px] text-gray-400 uppercase tracking-wide block">{label}</span>
                    <span className="text-sm font-bold text-brand truncate block" title={formatCurrency(amount)}>{formatCurrency(amount)}</span>
                  </div>
                ))}
              </div>
              {segment.stats.deals.length > 0 && (
                <p className="text-xs text-gray-600 mt-2">
                  <span className="font-semibold text-gray-800">{segment.stats.deals.length}</span> deal{segment.stats.deals.length === 1 ? '' : 's'} given this segment
                </p>
              )}

              {/* Tags */}
              {segment.tags && segment.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-3.5">
                  {segment.tags.map((tag, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-gray-100 text-gray-600">
                      <Tag size={10} className="text-gray-400" />
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/30 flex items-center justify-between">
              <span className="text-2xs text-gray-400">
                Updated {formatDate(segment.updatedAt)}
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setViewId(segment.id)}
                  className="p-1.5 text-gray-500 hover:text-brand hover:bg-gray-100 rounded-lg transition-colors"
                  title="View Segment Accounts"
                >
                  <Eye size={15} />
                </button>
                <button
                  onClick={() => openForm(segment)}
                  className="p-1.5 text-gray-500 hover:text-info hover:bg-gray-100 rounded-lg transition-colors"
                  title="Edit Segment"
                >
                  <Pencil size={15} />
                </button>
                <button
                  onClick={() => setDeleteConfirm(segment)}
                  className="p-1.5 text-gray-500 hover:text-danger hover:bg-gray-100 rounded-lg transition-colors"
                  title="Delete Segment"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          </div>
        ))}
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

      {/* Deals won and lost by industry and by segment */}
      <WinLossAnalytics directory={directory} segments={liveSegments} />

      {/* Create / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editSegment ? 'Edit Customer Segment' : 'Create Customer Segment'}
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" form="customerSegments-submit-form" className="btn-primary">
              {editSegment ? 'Save Changes' : 'Create Segment'}
            </button>
          </>
        }
      >
        <form id="customerSegments-submit-form" onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="customerSegments-field-1" className="form-label">Segment Name *</label>
            <input id="customerSegments-field-1"
              type="text"
              required
              className="form-input"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. Enterprise Life Sciences"
            />
          </div>

          <div>
            <label htmlFor="customerSegments-field-2" className="form-label">Description</label>
            <textarea id="customerSegments-field-2"
              rows={2}
              className="form-input"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="What these accounts have in common..."
            />
          </div>

          <fieldset className="border border-gray-200 rounded-xl p-4">
            <legend className="px-1 text-sm font-semibold text-gray-800">Rules</legend>
            <p className="text-xs text-gray-500 mb-3">
              Accounts that meet every rule you set join automatically. Deal value is won plus open deals.
            </p>
            {editSegment?.criteria && !hasRules(editSegment) && (
              <p className="text-xs text-gray-600 mb-3">Earlier criteria: “{editSegment.criteria}”</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                ['ruleRelationship', 'Relationship', fieldOptions('ruleRelationship')],
                ['ruleCategory', 'Category', fieldOptions('ruleCategory')],
                ['ruleIndustry', 'Industry', distinct(accounts, 'industry')],
                ['ruleCountry', 'Country', distinct(accounts, 'country')],
                ['ruleDeals', 'Deals', DEAL_RULES],
              ].map(([key, label, options]) => (
                <div key={key}>
                  <label htmlFor={`segment-${key}`} className="form-label">{label}</label>
                  <select id={`segment-${key}`} className="form-select" value={formData[key]} onChange={(e) => setField(key, e.target.value)}>
                    <option value="">Any</option>
                    {/* Keep a saved value selectable even if no account has it any more. */}
                    {[...new Set([...options, formData[key]].filter(Boolean))].map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
              ))}
              <div className="grid grid-cols-2 gap-3">
                {[['ruleMinValue', 'Min value (SAR)'], ['ruleMaxValue', 'Max value (SAR)']].map(([key, label]) => (
                  <div key={key}>
                    <label htmlFor={`segment-${key}`} className="form-label">{label}</label>
                    <input id={`segment-${key}`} type="number" min="0" step="any" className="form-input" placeholder="Any" value={formData[key]} onChange={(e) => setField(key, e.target.value)} />
                  </div>
                ))}
              </div>
            </div>
          </fieldset>

          <fieldset className="border border-gray-200 rounded-xl p-4">
            <legend className="px-1 text-sm font-semibold text-gray-800">Accounts</legend>
            <p className="text-sm text-gray-700 mb-3" aria-live="polite">
              <strong>{preview.count}</strong> of {directory.length} accounts in this segment · {formatCurrency(preview.value)} in deals
            </p>
            <input
              type="search"
              className="form-input mb-2"
              placeholder="Find an account to add by hand..."
              aria-label="Find an account"
              value={accountQuery}
              onChange={(e) => setAccountQuery(e.target.value)}
            />
            <div className="max-h-52 overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-lg">
              {pickList.slice(0, 50).map(entry => {
                const member = previewById.get(entry.id);
                const byRule = !!member && !member.picked;
                return (
                  <label key={entry.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <input type="checkbox" checked={!!member} disabled={byRule} onChange={() => togglePicked(entry)} />
                    <span className="flex-1 min-w-0 truncate text-gray-800">{entry.name}</span>
                    <span className="text-xs text-gray-500 shrink-0">
                      {byRule ? 'Matches rules · ' : ''}{formatCurrency(entry.value)}
                    </span>
                  </label>
                );
              })}
              {!pickList.length && <p className="p-3 text-xs text-gray-500">No accounts found.</p>}
            </div>
            {pickList.length > 50 && <p className="text-xs text-gray-500 mt-2">Showing 50 of {pickList.length}. Search to find others.</p>}
          </fieldset>

          <div>
            <label htmlFor="customerSegments-field-4" className="form-label">Status</label>
            <select id="customerSegments-field-4" className="form-select" value={formData.status} onChange={(e) => setField('status', e.target.value)}>
              {fieldOptions('status').map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>

          <div>
            <label htmlFor="customerSegments-field-8" className="form-label">Tags (comma separated)</label>
            <input id="customerSegments-field-8"
              type="text"
              className="form-input"
              value={formData.tags}
              onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
              placeholder="e.g. Tier-1, Audit-Ready, GMP"
            />
          </div>
          {formError && <p role="alert" className="text-sm text-danger">{formError}</p>}
        </form>
      </Modal>

      {/* View Segment Accounts Modal */}
      {viewSegment && (
        <Modal
          isOpen
          onClose={() => setViewId(null)}
          title={viewSegment.name}
          size="lg"
          footer={
            <button className="btn-secondary" onClick={() => setViewId(null)}>Close</button>
          }
        >
          <div className="space-y-4">
            <div className="bg-primary-50 p-4 rounded-xl border border-primary-300/70 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-brand-strong font-medium">Rules</p>
                <p className="text-sm font-semibold text-gray-800">{viewSegment.rulesText || 'None (hand-picked accounts only)'}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs text-gray-500">Accounts</p>
                <p className="text-lg font-bold text-gray-900">{viewSegment.stats.count}</p>
              </div>
            </div>

            {viewSegment.stats.count ? (
              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                {viewSegment.stats.members.map(m => (
                  <div key={m.id} className="p-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      {m.account
                        ? <Link to={`/crm/accounts?q=${encodeURIComponent(m.name)}`} className="text-sm font-semibold text-gray-900 hover:text-brand">{m.name}</Link>
                        : <span className="text-sm font-semibold text-gray-900">{m.name}</span>}
                      <p className="text-xs text-gray-500">
                        {(m.account
                          ? [m.account.industry, m.account.relationship]
                          : ['On deals only, no account record yet']
                        ).concat(m.picked ? 'Added by hand' : [], m.viaDeal ? 'From a deal in this segment' : []).filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold text-brand">{formatCurrency(m.value)}</p>
                      {m.deals.length
                        ? <Link to={`/sales-analytics/deals?q=${encodeURIComponent(m.name)}`} className="text-xs text-gray-500 underline hover:text-brand">{m.openDeals} open, {m.wonDeals} won</Link>
                        : <p className="text-xs text-gray-500">No deals</p>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-500">No accounts match this segment yet.</p>
            )}

            <div>
              <h3 className="text-sm font-bold text-gray-900 mb-2">Deals in this segment ({viewSegment.stats.deals.length})</h3>
              {viewSegment.stats.deals.length ? (
                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                  {viewSegment.stats.deals.map(d => (
                    <div key={d.id} className="p-3.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <Link to={`/sales-analytics/deals?q=${encodeURIComponent(d.name || '')}`} className="text-sm font-semibold text-gray-900 hover:text-brand">{d.name}</Link>
                        <p className="text-xs text-gray-500">{[d.company, d.stage].filter(Boolean).join(' · ')}</p>
                      </div>
                      <p className="text-sm font-semibold text-brand shrink-0">{formatCurrency(Number(d.value) || 0)}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500">No deals given this segment yet. Choose it on a deal: Deals or Pipeline → Edit → Segment.</p>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={handleDelete}
        title="Delete Customer Segment"
        message={`Are you sure you want to delete segment "${deleteConfirm?.name}"? The accounts and their deals are kept.`}
      />
    </div>
  );
}
