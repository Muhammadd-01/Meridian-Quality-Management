import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Handshake } from 'lucide-react';
import useCollection from '../../../hooks/useCollection';
import { formatCurrency, formatDate } from '../../../utils/format';
import { OpenDocumentButton } from '../deals/DealDocuments';

/**
 * Purchase orders received from clients, as added on won deals (Deals → Edit Deal →
 * Purchase Order). Read straight from the deals, so a change on the deal shows here at
 * once. They are kept apart from the supplier orders above: they are not counted in
 * that table, its totals or its approval steps. Edit them on the deal.
 */
export default function ClientPurchaseOrders() {
  const [deals] = useCollection('deals');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return deals
      .filter(d => String(d.poNumber || '').trim() || d.poFile?.path)
      .filter(d => !q || `${d.poNumber} ${d.company} ${d.name} ${d.contact}`.toLowerCase().includes(q))
      .sort((a, b) => String(b.closedAt || b.expectedClose || '').localeCompare(String(a.closedAt || a.expectedClose || '')));
  }, [deals, query]);

  const total = rows.reduce((s, d) => s + (Number(d.value) || 0), 0);

  return (
    <section className="card overflow-hidden mt-6" aria-labelledby="client-po-heading">
      <div className="p-4 border-b border-[color:var(--border-subtle)] flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="client-po-heading" className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
            <Handshake size={17} className="text-brand" aria-hidden="true" /> Client POs from won deals
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            POs your clients sent for won deals. Add or change them on the deal: Deals → Edit Deal → Purchase Order.
            {rows.length > 0 && ` ${rows.length} PO${rows.length === 1 ? '' : 's'} · ${formatCurrency(total)} in deal value.`}
          </p>
        </div>
        <div className="relative w-full max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" aria-hidden="true" />
          <input type="search" className="form-input !pl-9" placeholder="Search PO number, client or deal…" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search client POs" />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px] min-w-[760px]">
          <thead className="bg-gray-50 text-left text-xs text-gray-600">
            <tr>
              <th className="px-5 py-3 font-bold">PO number</th>
              <th className="px-3 py-3 font-bold">Client</th>
              <th className="px-3 py-3 font-bold">Deal</th>
              <th className="px-3 py-3 font-bold">Won</th>
              <th className="px-3 py-3 font-bold text-right">Deal value</th>
              <th className="px-5 py-3 font-bold text-right">PO document</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="py-12 text-center text-gray-500">
                  {query ? 'No client POs match.' : 'No client POs yet. They appear here when a PO is added to a won deal.'}
                </td>
              </tr>
            )}
            {rows.map(d => (
              <tr key={d.id} className="border-t border-[color:var(--border-subtle)] hover:bg-gray-50 transition-colors">
                <td className="px-5 py-3.5 font-bold text-gray-900">{String(d.poNumber || '').trim() || <span className="font-normal text-gray-500">No number yet</span>}</td>
                <td className="px-3 py-3.5">
                  <p className="font-semibold text-gray-900">{d.company}</p>
                  {d.contact && <p className="text-[11px] text-gray-500">{d.contact}</p>}
                </td>
                <td className="px-3 py-3.5">
                  <Link to={`/sales-analytics/deals?q=${encodeURIComponent(d.name || '')}`} className="text-brand hover:underline">{d.name}</Link>
                  {d.stage !== 'Closed Won' && <p className="text-[11px] text-gray-500">Now {d.stage}</p>}
                </td>
                <td className="px-3 py-3.5 text-gray-700 whitespace-nowrap">{d.closedAt ? formatDate(d.closedAt) : '—'}</td>
                <td className="px-3 py-3.5 text-right font-bold text-gray-900 whitespace-nowrap tabular-nums">{formatCurrency(Number(d.value) || 0)}</td>
                <td className="px-5 py-3.5 text-right">
                  {d.poFile?.path
                    ? <OpenDocumentButton dealId={d.id} kind="po" file={d.poFile} />
                    : <span className="text-gray-400">None</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
