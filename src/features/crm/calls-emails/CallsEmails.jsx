import React, { useState, useMemo } from 'react';
import {
  PhoneCall, Mail, Phone, Send, Plus, Trash2, Eye, Download,
  Clock, ArrowDownLeft, ArrowUpRight, Search, Filter, MessageSquare,
  Building2, User, CheckCircle2, AlertCircle, FileText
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
import useSearch from '../../../hooks/useSearch';
import usePagination from '../../../hooks/usePagination';
import { generateId } from '../../../utils/format';
import { useAuth } from '../../../lib/auth';
import { ComposeDialog } from '../../../components/email/EmailSendButton';

/**
 * Emails: every email sent from the CRM (from any page's envelope button or
 * Compose here) and emails logged by hand. Calls are logged in the Call Center.
 * Older call records stay saved; they are not shown on this page.
 */
export default function CallsEmails() {
  const { user } = useAuth();
  const [comms, setComms] = useCollection('communications');
  const emails = useMemo(() => comms.filter(c => c.type === 'Email'), [comms]);
  // Import and export only touch emails; any other records are kept as they are.
  const setEmails = (next) => setComms(prev => {
    const list = typeof next === 'function' ? next(prev.filter(c => c.type === 'Email')) : next;
    return [...prev.filter(c => c.type !== 'Email'), ...list.map(c => ({ ...c, type: 'Email' }))];
  });
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'crm' (sent from the CRM) | 'logged'
  const [directionFilter, setDirectionFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeEmailModal, setComposeEmailModal] = useState(false);
  const [viewItem, setViewItem] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const addToast = useToast();

  // Search
  const { query, setQuery, filtered: searchFiltered } = useSearch(emails, ['contact', 'company', 'subject', 'notes', 'owner', 'to']);

  // Filters + Tab
  const filteredComms = useMemo(() => {
    return searchFiltered.filter(c => {
      const matchTab =
        activeTab === 'all' ||
        (activeTab === 'crm' && c.sentFromCrm) ||
        (activeTab === 'logged' && !c.sentFromCrm);
      const matchDir = directionFilter === 'All' || c.direction === directionFilter;
      const matchStatus = statusFilter === 'All' || String(c.status || '').toLowerCase() === statusFilter.toLowerCase();
      return matchTab && matchDir && matchStatus;
    });
  }, [searchFiltered, activeTab, directionFilter, statusFilter]);

  // Pagination
  const pagination = usePagination(filteredComms, 7);

  // Email form state
  const [emailData, setEmailData] = useState({
    contact: '',
    company: '',
    direction: 'Outbound',
    owner: '',
    status: 'Delivered',
    subject: '',
    notes: '',
  });

  const handleSendEmail = (e) => {
    e.preventDefault();
    const newEmail = {
      id: `comm-${generateId()}`,
      type: 'Email',
      ...emailData,
      owner: emailData.owner || user?.fullName || '',
      duration: 'N/A',
      dateTime: new Date().toLocaleString('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
    };
    setComms(prev => [newEmail, ...prev]);
    addToast('Email logged. It was only recorded here, not sent. Use Compose Email to send one.', 'info', 5000);
    setComposeEmailModal(false);
  };

  const handleDelete = () => {
    if (!deleteConfirm) return;
    setComms(prev => prev.filter(c => c.id !== deleteConfirm.id));
    addToast('Email record removed.', 'success');
    setDeleteConfirm(null);
  };

  // KPIs
  const sentFromCrm = emails.filter(c => c.sentFromCrm).length;
  const loggedCount = emails.length - sentFromCrm;
  const outboundCount = emails.filter(c => c.direction === 'Outbound').length;
  const inboundCount = emails.filter(c => c.direction === 'Inbound').length;

  return (
    <div>
      <PageHeader
        title="Emails"
        subtitle="Every email sent from the CRM is kept here, with emails you log by hand. Calls are logged in the Call Center."
        breadcrumbs={[
          { label: 'CRM', href: '/crm' },
          { label: 'Emails' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <DataTransferActions entityType="communications" records={emails} setRecords={setEmails} filtered={filteredComms} />
            <button onClick={() => setComposeEmailModal(true)} className="btn-outline">
              <Plus size={15} /> Log Email
            </button>
            <button onClick={() => setComposeOpen(true)} className="btn-primary">
              <Send size={15} /> Compose Email
            </button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Total Emails"
          value={emails.length}
          subtitle="Sent and logged"
          icon={MessageSquare}
          iconColor="bg-primary-100 text-brand"
        />
        <StatCard
          title="Sent from the CRM"
          value={sentFromCrm}
          subtitle="From your connected mailbox"
          icon={Send}
          iconColor="primrose"
        />
        <StatCard
          title="Logged by hand"
          value={loggedCount}
          subtitle="Recorded, not sent from here"
          icon={Mail}
          iconColor="bg-accent/10 text-accent"
        />
        <StatCard
          title="Touchpoint Flow"
          value={`${outboundCount} Out / ${inboundCount} In`}
          subtitle="Outbound vs Inbound ratio"
          icon={ArrowUpRight}
          iconColor="bg-success/10 text-success"
        />
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-gray-200 mb-6">
        <button
          onClick={() => setActiveTab('all')}
          className={`pb-3 px-3 text-sm font-semibold transition-colors border-b-2 ${
            activeTab === 'all'
              ? 'border-primary-400 text-brand-strong'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          All Emails ({emails.length})
        </button>
        <button
          onClick={() => setActiveTab('crm')}
          className={`pb-3 px-3 text-sm font-semibold transition-colors border-b-2 flex items-center gap-1.5 ${
            activeTab === 'crm'
              ? 'border-primary-400 text-brand-strong'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Send size={14} /> Sent from the CRM ({sentFromCrm})
        </button>
        <button
          onClick={() => setActiveTab('logged')}
          className={`pb-3 px-3 text-sm font-semibold transition-colors border-b-2 flex items-center gap-1.5 ${
            activeTab === 'logged'
              ? 'border-primary-400 text-brand-strong'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Mail size={14} /> Logged by hand ({loggedCount})
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="card p-4 mb-6">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="w-full sm:w-80">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search contact, company, subject..."
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <FilterDropdown
              value={directionFilter}
              onChange={setDirectionFilter}
              options={[
                { value: 'All', label: 'All Directions' },
                { value: 'Outbound', label: 'Outbound' },
                { value: 'Inbound', label: 'Inbound' },
              ]}
            />
            <FilterDropdown
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'All', label: 'All Statuses' },
                { value: 'Sent', label: 'Sent' },
                { value: 'Delivered', label: 'Delivered' },
                { value: 'Read', label: 'Read' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Communications Table */}
      <div className="card mb-6 overflow-hidden">
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Channel & Type</th>
                <th>Recipient / Account</th>
                <th>Subject & Notes Excerpt</th>
                <th>Status</th>
                <th>Sent / logged by</th>
                <th>Timestamp</th>
                <th className="w-20">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagination.paginatedData.map(c => {
                const isCall = c.type === 'Call';
                const isOutbound = c.direction === 'Outbound';

                return (
                  <tr key={c.id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                          isCall ? 'bg-info-50 text-info-700' : 'bg-accent-50 text-accent-700'
                        }`}>
                          {isCall ? <Phone size={15} /> : <Mail size={15} />}
                        </div>
                        <div>
                          <div className="flex items-center gap-1 font-semibold text-gray-800 text-xs">
                            {isOutbound ? (
                              <ArrowUpRight size={13} className="text-accent-600" />
                            ) : (
                              <ArrowDownLeft size={13} className="text-brand" />
                            )}
                            {c.direction}
                          </div>
                          <span className="text-2xs text-gray-400">{c.type}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <p className="font-semibold text-xs text-gray-900">{c.contact}</p>
                      <p className="text-2xs text-gray-500">{c.company}</p>
                    </td>
                    <td className="max-w-xs">
                      <p className="font-medium text-xs text-gray-900 truncate">{c.subject}</p>
                      <p className="text-2xs text-gray-500 line-clamp-1">{c.notes}</p>
                    </td>
                    <td>
                      {isCall ? (
                        <span className="inline-flex items-center gap-1 text-xs text-gray-700 font-medium">
                          <Clock size={12} className="text-gray-400" />
                          {c.duration}
                        </span>
                      ) : (
                        <StatusBadge status={c.status} />
                      )}
                    </td>
                    <td><span className="text-xs text-gray-700">{c.owner}</span></td>
                    <td><span className="text-2xs text-gray-500">{c.dateTime}</span></td>
                    <td>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setViewItem(c)}
                          className="p-1.5 text-gray-500 hover:text-brand rounded-lg hover:bg-gray-100"
                          title="View Details"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          onClick={() => setDeleteConfirm(c)}
                          className="p-1.5 text-gray-500 hover:text-danger rounded-lg hover:bg-gray-100"
                          title="Delete"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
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

      {composeOpen && <ComposeDialog title="Email" onClose={() => setComposeOpen(false)} />}

      {/* Log Email Modal */}
      <Modal
        isOpen={composeEmailModal}
        onClose={() => setComposeEmailModal(false)}
        title="Log Advisory Email"
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setComposeEmailModal(false)}>Cancel</button>
            <button type="submit" form="callsEmails-sendEmail-form" className="btn-primary">
              <Send size={15} /> Save to History
            </button>
          </>
        }
      >
        <form id="callsEmails-sendEmail-form" onSubmit={handleSendEmail} className="space-y-4">
          <p className="text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-lg p-2.5" role="note">
            This records an email in the communication history. Meridian has no email service configured, so nothing is delivered.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="callsEmails-field-8" className="form-label">Recipient Contact *</label>
              <input id="callsEmails-field-8"
                type="text"
                required
                className="form-input"
                value={emailData.contact}
                onChange={(e) => setEmailData({ ...emailData, contact: e.target.value })}
                placeholder="Amelia Hart"
              />
            </div>
            <div>
              <label htmlFor="callsEmails-field-9" className="form-label">Client Company *</label>
              <input id="callsEmails-field-9"
                type="text"
                required
                className="form-input"
                value={emailData.company}
                onChange={(e) => setEmailData({ ...emailData, company: e.target.value })}
                placeholder="Cascade Retail Grp"
              />
            </div>
          </div>

          <div>
            <label htmlFor="callsEmails-field-10" className="form-label">Email Subject *</label>
            <input id="callsEmails-field-10"
              type="text"
              required
              className="form-input"
              value={emailData.subject}
              onChange={(e) => setEmailData({ ...emailData, subject: e.target.value })}
              placeholder="e.g. ISO 9001:2015 Audit Preparation Documents"
            />
          </div>

          <div>
            <label htmlFor="callsEmails-field-11" className="form-label">Message Body *</label>
            <textarea id="callsEmails-field-11"
              rows={6}
              required
              className="form-input font-sans text-sm"
              value={emailData.notes}
              onChange={(e) => setEmailData({ ...emailData, notes: e.target.value })}
              placeholder="Dear Client,\n\nPlease find attached the audit verification checklist..."
            />
          </div>
        </form>
      </Modal>

      {/* View Item Modal */}
      {viewItem && (
        <Modal
          isOpen={!!viewItem}
          onClose={() => setViewItem(null)}
          title={`${viewItem.type}: ${viewItem.subject}`}
          size="md"
          footer={
            <button className="btn-secondary" onClick={() => setViewItem(null)}>Close</button>
          }
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <span className="text-2xs text-gray-400 uppercase tracking-wide block">Contact</span>
                <span className="text-sm font-bold text-gray-900">{viewItem.contact}</span>
                <span className="text-xs text-gray-500 block">{viewItem.company}</span>
              </div>
              <div className="text-right">
                <span className="text-2xs text-gray-400 uppercase tracking-wide block">Status</span>
                <StatusBadge status={viewItem.status} />
              </div>
            </div>

            {(viewItem.to || viewItem.from) && (
              <div className="text-xs text-gray-600 space-y-0.5">
                {viewItem.from && <p><span className="text-gray-400">From:</span> {viewItem.from}</p>}
                {viewItem.to && <p><span className="text-gray-400">To:</span> {viewItem.to}</p>}
                {viewItem.cc && <p><span className="text-gray-400">Cc:</span> {viewItem.cc}</p>}
                {viewItem.sentFromCrm && <p className="text-success-700 font-semibold">Sent from the CRM</p>}
              </div>
            )}

            <div className="bg-gray-50 p-4 rounded-xl border border-gray-100">
              <span className="text-xs font-semibold text-gray-700 block mb-1">{viewItem.sentFromCrm ? 'Message:' : 'Content & Notes:'}</span>
              <p className="text-xs text-gray-600 whitespace-pre-line leading-relaxed">{viewItem.notes}</p>
            </div>

            <div className="flex items-center justify-between text-2xs text-gray-400">
              <span>Recorded by: <strong className="text-gray-700">{viewItem.owner}</strong></span>
              <span>{viewItem.dateTime}</span>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={handleDelete}
        title="Remove Email Record"
        message={`Delete this email record with ${deleteConfirm?.contact}? Only the record here is removed; a sent email stays sent.`}
      />
    </div>
  );
}
