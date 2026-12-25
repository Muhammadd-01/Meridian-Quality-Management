import React, { useId, useMemo, useRef, useState } from 'react';
import { FileText, Upload, X, RefreshCw, ExternalLink, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import useCollection from '../../../hooks/useCollection';
import { useToast } from '../../../components/ui/Toast';
import { normalizeQuote } from '../../../lib/quotes';
import { DOC_ACCEPT, DOC_KINDS, checkDocument, fileSize, openDealDocument } from '../../../lib/dealDocuments';
import { formatCurrency, formatDate } from '../../../utils/format';
import { PO_STATUSES } from '../../../data/operationsData';

/** "QT-2026-1234 · Acme · SAR 12,000" for a quotation. */
export const quoteLabel = (q) => [q.quoteNumber || q.subject, q.accountName, formatCurrency(Number(q.grandTotal) || 0)].filter(Boolean).join(' · ');

/** Open button for a document saved on a deal. */
export function OpenDocumentButton({ dealId, kind, file, className = 'btn-secondary btn-sm' }) {
  const addToast = useToast();
  const [opening, setOpening] = useState(false);
  if (!file?.path) return null;
  const open = async () => {
    setOpening(true);
    try {
      await openDealDocument(dealId, kind);
    } catch (err) {
      addToast(err?.message || 'The document could not be opened.', 'error');
    } finally {
      setOpening(false);
    }
  };
  return (
    <button type="button" className={className} onClick={open} disabled={opening} aria-label={`Open ${file.name}`}>
      {opening ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <ExternalLink size={13} aria-hidden="true" />} Open
    </button>
  );
}

/**
 * One document on the deal form: the saved file (open / replace / remove) or a file
 * chosen to upload when the deal is saved, with its upload status.
 *
 * change: { file?: File, remove?: boolean, status?: 'uploading' | 'done' | 'error', error?: string }
 */
export function AttachmentField({ kind, label, dealId, saved, change = {}, onChange, disabled }) {
  const inputId = useId();
  const input = useRef(null);
  const [error, setError] = useState('');
  const pending = change.file;
  const current = !pending && !change.remove ? saved : null;

  const pick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = checkDocument(file);
    setError(problem);
    if (!problem) onChange({ file });
  };

  return (
    <div>
      <span className="form-label" id={`${inputId}-label`}>{label}</span>
      <input ref={input} id={inputId} type="file" accept={DOC_ACCEPT} className="sr-only" onChange={pick} disabled={disabled} aria-labelledby={`${inputId}-label`} />
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-2 min-h-[2.75rem]">
        {pending ? (
          <>
            <FileText size={16} className="text-brand shrink-0" aria-hidden="true" />
            <span className="text-sm text-gray-800 truncate flex-1 min-w-0" title={pending.name}>{pending.name}</span>
            <span className="text-2xs text-gray-500 shrink-0">{fileSize(pending.size)}</span>
            {change.status === 'uploading' && <span className="text-2xs text-gray-600 flex items-center gap-1" role="status"><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Uploading…</span>}
            {change.status === 'done' && <span className="text-2xs text-success-600 flex items-center gap-1" role="status"><CheckCircle2 size={12} aria-hidden="true" /> Uploaded</span>}
            {change.status === 'error' && <span className="text-2xs text-danger-600 flex items-center gap-1" role="alert"><AlertCircle size={12} aria-hidden="true" /> {change.error || 'Upload failed'}</span>}
            {!change.status && <span className="text-2xs text-gray-500">Uploads when you save</span>}
            {!disabled && change.status !== 'uploading' && (
              <button type="button" className="p-1 text-gray-400 hover:text-danger rounded" onClick={() => { setError(''); onChange({}); }} aria-label={`Don't upload ${pending.name}`}>
                <X size={14} />
              </button>
            )}
          </>
        ) : current?.path ? (
          <>
            <FileText size={16} className="text-brand shrink-0" aria-hidden="true" />
            <span className="text-sm text-gray-800 truncate flex-1 min-w-0" title={current.name}>{current.name}</span>
            <span className="text-2xs text-gray-500 shrink-0">{fileSize(current.size)}{current.uploadedAt ? ` · ${formatDate(current.uploadedAt)}` : ''}</span>
            <OpenDocumentButton dealId={dealId} kind={kind} file={current} />
            {!disabled && (
              <>
                <button type="button" className="btn-secondary btn-sm" onClick={() => input.current?.click()}><RefreshCw size={13} aria-hidden="true" /> Replace</button>
                <button type="button" className="p-1 text-gray-400 hover:text-danger rounded" onClick={() => onChange({ remove: true })} aria-label={`Remove ${current.name}`}>
                  <X size={14} />
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <span className="text-sm text-gray-500 flex-1">{change.remove ? 'Will be removed when you save.' : 'No file attached.'}</span>
            {change.remove && !disabled && (
              <button type="button" className="btn-secondary btn-sm" onClick={() => onChange({})}>Undo</button>
            )}
            {!disabled && (
              <button type="button" className="btn-secondary btn-sm" onClick={() => input.current?.click()}><Upload size={13} aria-hidden="true" /> Choose file</button>
            )}
          </>
        )}
      </div>
      {error ? <p className="text-2xs text-danger-600 mt-1" role="alert">{error}</p>
        : <p className="text-2xs text-gray-500 mt-1">PDF, DOC or DOCX, up to 4 MB.</p>}
    </div>
  );
}

/**
 * The deal form's Proposal, Quotation and Purchase Order (status and number) sections.
 * `changes` holds the files chosen or removed; they are uploaded when the deal is saved.
 */
export default function DealDocumentSections({ form, setForm, dealId, changes, setChanges, disabled }) {
  const [rawQuotes] = useCollection('quotations');
  const quotes = useMemo(
    () => rawQuotes.map(normalizeQuote).sort((a, b) => String(b.issueDate || '').localeCompare(String(a.issueDate || ''))),
    [rawQuotes]
  );
  const selectedQuote = quotes.find(q => q.id === form.quotationId);
  const field = (kind) => ({
    kind,
    dealId,
    saved: form[DOC_KINDS[kind].field],
    change: changes[kind],
    onChange: (next) => setChanges(prev => ({ ...prev, [kind]: next })),
    disabled,
  });

  return (
    <>
      <h4 className="font-semibold text-gray-800 text-xs">Proposal</h4>
      <AttachmentField label="Proposal Attachment" {...field('proposal')} />

      <h4 className="font-semibold text-gray-800 text-xs">Quotation</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="deals-field-quotation" className="form-label">Existing quotation</label>
          <select id="deals-field-quotation"
            className="form-select"
            value={form.quotationId || ''}
            disabled={disabled}
            onChange={(e) => setForm({ ...form, quotationId: e.target.value })}
          >
            <option value="">No quotation selected</option>
            {/* A saved quotation the user can no longer see stays selected until changed. */}
            {form.quotationId && !selectedQuote && <option value={form.quotationId}>Quotation not available to you</option>}
            {quotes.map(q => <option key={q.id} value={q.id}>{quoteLabel(q)}</option>)}
          </select>
          {selectedQuote
            ? <p className="text-2xs text-gray-500 mt-1">{selectedQuote.subject}{selectedQuote.stage ? ` · ${selectedQuote.stage}` : ''}</p>
            : <p className="text-2xs text-gray-500 mt-1">{quotes.length ? 'From the Quotations page.' : 'No quotations yet. Create one on the Quotations page.'}</p>}
        </div>
        <AttachmentField label="Or upload an external quotation" {...field('quotation')} />
      </div>

      <h4 className="font-semibold text-gray-800 text-xs">Purchase Order</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="deals-field-poStatus" className="form-label">Purchase order</label>
          <select id="deals-field-poStatus"
            className="form-select"
            value={form.poStatus || ''}
            disabled={disabled}
            onChange={(e) => setForm({ ...form, poStatus: e.target.value })}
          >
            <option value="">No purchase order</option>
            {PO_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <p className="text-2xs text-gray-500 mt-1">The deal shows under this status on the Purchase Orders page.</p>
        </div>
        <div>
          <label htmlFor="deals-field-poNumber" className="form-label">PO Code Number</label>
          <input id="deals-field-poNumber"
            type="text"
            maxLength={100}
            className="form-input"
            value={form.poNumber || ''}
            disabled={disabled}
            onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
            placeholder="e.g. PO-2026-0458"
          />
        </div>
      </div>
    </>
  );
}
