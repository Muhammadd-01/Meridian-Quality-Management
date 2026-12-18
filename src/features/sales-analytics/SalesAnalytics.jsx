import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import {
  TrendingUp, Eye, ShieldAlert, Flame, Plus, ExternalLink,
} from 'lucide-react';
import { addMonths, differenceInCalendarDays, format, startOfMonth, subMonths } from 'date-fns';
import PageHeroIcon from '../../components/ui/PageHeroIcon';
import Modal from '../../components/ui/Modal';
import SearchInput from '../../components/ui/SearchInput';
import FilterDropdown from '../../components/ui/FilterDropdown';
import ExportButton from '../../components/ui/ExportButton';
import DataTable from '../../components/tables/DataTable';
import AnimatedCounter from '../../components/ui/AnimatedCounter';
import { useToast } from '../../components/ui/Toast';
import useCollection from '../../hooks/useCollection';
import useSearch from '../../hooks/useSearch';
import usePagination from '../../hooks/usePagination';
import useSort from '../../hooks/useSort';
import { DEAL_STAGES } from '../../data/entities';
import { poTotals } from '../../data/operationsData';
import { normalizeQuote } from '../../lib/quotes';
import { formatCurrency, formatDate } from '../../utils/format';
import { exportToCSV } from '../../utils/csv';
import { CHART, TOOLTIP_STYLE } from '../../lib/chartColors';
import {
  PERIODS, OPEN_STAGES, periodRange, toDay, leadDate, dealDate, closeDate, isWon, isLost, isOpen, dealValue,
} from '../dashboard/crmMetrics';

/*
 * Sales Analytics overview, calculated from the records in this CRM: the
 * Deals, Leads, Quotations and Purchase Orders the signed-in user can see.
 */

const STALE_DAYS = 14;
const QUALIFIED = ['Qualified', 'Proposal', 'Won'];
const LATE_STAGES = ['Proposal', 'Negotiation', 'Closed Won'];

const pct = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0);
const prob = (d) => {
  const p = Number(d.probability);
  return Number.isFinite(p) ? Math.min(100, Math.max(0, p)) : 0;
};
const ownerOf = (d) => (d.owner || '').trim() || 'Unassigned';
const initials = (name) => name.split(' ').filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase();

function Card({ title, badge, children, className = '' }) {
  return (
    <div className={`card p-5 ${className}`}>
      <div className="flex items-center justify-between mb-4 gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">{title}</h3>
        {badge}
      </div>
      {children}
    </div>
  );
}

const Empty = ({ children }) => <p className="text-xs text-gray-400 text-center py-6">{children}</p>;

export default function SalesAnalytics() {
  const navigate = useNavigate();
  const addToast = useToast();
  const [deals] = useCollection('deals');
  const [leads] = useCollection('leads');
  const [quotations] = useCollection('quotations');
  const [purchaseOrders] = useCollection('purchaseOrders');

  const [period, setPeriod] = useState('all');
  const [stageFilter, setStageFilter] = useState('All');
  const [ownerFilter, setOwnerFilter] = useState('All');
  const [viewDeal, setViewDeal] = useState(null);

  const range = periodRange(period);
  const today = range.to;
  const inRange = (date) => !!date && (!range.from || date >= range.from) && date <= today;
  const periodLabel = PERIODS.find(p => p.id === period)?.label || 'All time';

  const m = useMemo(() => {
    const won = deals.filter(d => isWon(d) && inRange(closeDate(d)));
    const lost = deals.filter(d => isLost(d) && inRange(closeDate(d)));
    const open = deals.filter(isOpen);
    const wonRevenue = won.reduce((s, d) => s + dealValue(d), 0);
    const lostValue = lost.reduce((s, d) => s + dealValue(d), 0);
    const pipeline = open.reduce((s, d) => s + dealValue(d), 0);
    const weighted = open.reduce((s, d) => s + (dealValue(d) * prob(d)) / 100, 0);

    // Days from creating a deal to winning it.
    const cycles = won
      .map(d => {
        const a = toDay(d.createdAt);
        const b = closeDate(d);
        return a && b ? Math.max(0, differenceInCalendarDays(b, a)) : null;
      })
      .filter(v => v !== null);
    const avgCycle = cycles.length ? cycles.reduce((s, v) => s + v, 0) / cycles.length : null;

    // Funnel: leads and deals that started in the period.
    const periodLeads = leads.filter(l => inRange(leadDate(l)));
    const periodDeals = deals.filter(d => inRange(dealDate(d)));
    const funnel = [
      { name: 'Leads', count: periodLeads.length },
      { name: 'Qualified leads', count: periodLeads.filter(l => QUALIFIED.includes(l.status)).length },
      { name: 'Deals created', count: periodDeals.length },
      { name: 'Proposal or later', count: periodDeals.filter(d => LATE_STAGES.includes(d.stage) || isWon(d)).length },
      { name: 'Closed Won', count: periodDeals.filter(isWon).length },
    ];

    const byStage = OPEN_STAGES.map(stage => {
      const list = open.filter(d => (d.stage || 'Lead') === stage);
      return { stage, count: list.length, value: list.reduce((s, d) => s + dealValue(d), 0) };
    });

    // Expected closes in the next three months (open deals).
    const forecast = [0, 1, 2].map(i => {
      const start = startOfMonth(addMonths(today, i));
      const end = startOfMonth(addMonths(today, i + 1));
      const list = open.filter(d => {
        const c = toDay(d.expectedClose);
        return c && c >= start && c < end;
      });
      return {
        month: format(start, 'MMMM'),
        count: list.length,
        value: list.reduce((s, d) => s + dealValue(d), 0),
        weighted: list.reduce((s, d) => s + (dealValue(d) * prob(d)) / 100, 0),
      };
    });
    const overdue = open.filter(d => {
      const c = toDay(d.expectedClose);
      return c && c < today;
    });

    // Won revenue for each of the last six months.
    const monthly = Array.from({ length: 6 }, (_, i) => {
      const start = startOfMonth(subMonths(today, 5 - i));
      const end = startOfMonth(addMonths(start, 1));
      const list = deals.filter(d => {
        const c = closeDate(d);
        return isWon(d) && c && c >= start && c < end;
      });
      return { month: format(start, 'MMM'), revenue: list.reduce((s, d) => s + dealValue(d), 0), deals: list.length };
    });

    const leaders = Object.values(won.reduce((acc, d) => {
      const name = ownerOf(d);
      acc[name] ||= { name, revenue: 0, deals: 0 };
      acc[name].revenue += dealValue(d);
      acc[name].deals += 1;
      return acc;
    }, {})).sort((a, b) => b.revenue - a.revenue).slice(0, 5);

    const atRisk = open
      .map(d => {
        const reasons = [];
        if (d.status === 'At Risk') reasons.push('Marked at risk');
        const c = toDay(d.expectedClose);
        if (c && c < today) reasons.push(`Close date passed ${differenceInCalendarDays(today, c)}d ago`);
        const touched = toDay(d.updatedAt) || toDay(d.createdAt);
        if (touched && differenceInCalendarDays(today, touched) >= STALE_DAYS) reasons.push(`No update in ${differenceInCalendarDays(today, touched)} days`);
        return { deal: d, reasons, high: reasons.length > 1 || d.status === 'At Risk' };
      })
      .filter(r => r.reasons.length)
      .sort((a, b) => dealValue(b.deal) - dealValue(a.deal));

    const hot = [...open]
      .sort((a, b) => (dealValue(b) * prob(b)) - (dealValue(a) * prob(a)))
      .slice(0, 5);

    const quotes = quotations.map(normalizeQuote);
    const periodQuotes = quotes.filter(q => inRange(toDay(q.createdAt) || toDay(q.issueDate)));
    const openQuotes = quotes.filter(q => !String(q.stage || '').startsWith('Closed'));
    const quoteValue = (list) => list.reduce((s, q) => s + (Number(q.grandTotal) || 0), 0);

    const periodPOs = purchaseOrders.filter(p => inRange(toDay(p.orderDate) || toDay(p.createdAt)) && p.status !== 'Cancelled');
    const poSpend = periodPOs.reduce((s, p) => s + (Array.isArray(p.items) ? poTotals(p).total : 0), 0);

    return {
      won, lost, open, wonRevenue, lostValue, pipeline, weighted, avgCycle, funnel, byStage, forecast, overdue,
      monthly, leaders, atRisk, hot,
      winRate: pct(won.length, won.length + lost.length),
      avgWin: won.length ? wonRevenue / won.length : 0,
      avgLoss: lost.length ? lostValue / lost.length : 0,
      quotesCount: periodQuotes.length,
      quotesValue: quoteValue(periodQuotes),
      openQuotesCount: openQuotes.length,
      openQuotesValue: quoteValue(openQuotes),
      poCount: periodPOs.length,
      poSpend,
    };
  }, [deals, leads, quotations, purchaseOrders, period]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Deals table ──────────────────────────────────────────────────────
  const owners = useMemo(() => [...new Set(deals.map(ownerOf))].sort(), [deals]);
  const tableDeals = useMemo(() => deals
    .filter(d => stageFilter === 'All' || (d.stage || 'Lead') === stageFilter)
    .filter(d => ownerFilter === 'All' || ownerOf(d) === ownerFilter)
    .map(d => ({ ...d, updated: d.updatedAt || d.createdAt || '' })), [deals, stageFilter, ownerFilter]);
  const { query, setQuery, filtered } = useSearch(tableDeals, ['name', 'company', 'contact', 'owner', 'stage']);
  const { sorted, sortKey, sortDir, toggleSort } = useSort(filtered, 'updated', 'desc');
  const pagination = usePagination(sorted, 8);

  const handleExport = () => {
    if (!sorted.length) { addToast('There are no deals to export.', 'info'); return; }
    exportToCSV(sorted, 'sales-analytics-deals', [
      { key: 'name', label: 'Deal' },
      { key: 'company', label: 'Company' },
      { key: 'contact', label: 'Contact' },
      { key: 'owner', label: 'Owner' },
      { key: 'value', label: 'Value (SAR)' },
      { key: 'stage', label: 'Stage' },
      { key: 'probability', label: 'Probability (%)' },
      { key: 'expectedClose', label: 'Expected Close' },
      { key: 'status', label: 'Status' },
    ]);
    addToast('Deals exported.', 'success');
  };

  const columns = [
    {
      key: 'name',
      label: 'Deal',
      sortable: true,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-gray-800">{row.name || '—'}</p>
          <p className="text-[10px] text-gray-400">{row.company}</p>
        </div>
      ),
    },
    { key: 'owner', label: 'Owner', sortable: true, render: (row) => <span className="text-xs text-gray-600">{ownerOf(row)}</span> },
    { key: 'value', label: 'Value', sortable: true, render: (row) => <span className="text-xs font-bold text-gray-800">{formatCurrency(dealValue(row))}</span> },
    { key: 'stage', label: 'Stage', sortable: true, render: (row) => <span className="text-xs text-gray-700">{row.stage || 'Lead'}</span> },
    { key: 'expectedClose', label: 'Expected Close', sortable: true, render: (row) => <span className="text-xs text-gray-500">{row.expectedClose ? formatDate(row.expectedClose) : '—'}</span> },
    { key: 'updated', label: 'Last Update', sortable: true, render: (row) => <span className="text-xs text-gray-500">{row.updated ? formatDate(row.updated) : '—'}</span> },
  ];

  const maxFunnel = Math.max(1, ...m.funnel.map(f => f.count));
  const maxStage = Math.max(1, ...m.byStage.map(s => s.value));
  const funnelColors = ['bg-teal-800 text-primrose', 'bg-teal-600 text-white', 'bg-primary-400 text-primary-ink', 'bg-accent text-primary-ink', 'bg-success text-white'];

  return (
    <div className="space-y-4">
      {/* ============ Header ============ */}
      <div className="page-hero is-brand mb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3" data-no-reveal>
        <PageHeroIcon icon={TrendingUp} />
        <span className="hero-rings hidden md:block" aria-hidden="true" />
        <div>
          <p className="hero-eyebrow mb-1.5">Meridian / Sales Analytics</p>
          <h1 className="font-display text-[24px] leading-tight font-extrabold tracking-tight text-white">Revenue Intelligence</h1>
          <span className="page-heading-accent" aria-hidden="true" />
          <p className="text-xs text-white/70 mt-2">Revenue, pipeline and win rate from your deals, quotations and purchase orders</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <FilterDropdown
            value={period}
            onChange={setPeriod}
            options={PERIODS.map(p => ({ value: p.id, label: p.label }))}
          />
          <ExportButton onClick={handleExport} label="Report" />
          <button type="button" className="btn-primary btn-sm" onClick={() => navigate('/sales-analytics/deals?action=new')}><Plus size={14} /> New Deal</button>
        </div>
      </div>

      {/* ============ Headline figures ============ */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-3">
          <p className="text-[10px] uppercase font-semibold text-gray-400">Closed-Won Revenue</p>
          <p className="text-lg font-bold text-gray-800 mt-0.5"><AnimatedCounter value={m.wonRevenue} formatter={(v) => formatCurrency(v)} /></p>
          <p className="text-[10px] text-gray-400 mt-0.5">{m.won.length} deal{m.won.length === 1 ? '' : 's'} won · {periodLabel}</p>
        </div>
        <div className="card p-3">
          <p className="text-[10px] uppercase font-semibold text-gray-400">Win Rate</p>
          <p className="text-lg font-bold text-brand mt-0.5"><AnimatedCounter value={Math.round(m.winRate)} suffix="%" /></p>
          <p className="text-[10px] text-gray-400 mt-0.5">{m.won.length} won · {m.lost.length} lost</p>
        </div>
        <div className="card p-3">
          <p className="text-[10px] uppercase font-semibold text-gray-400">Open Pipeline</p>
          <p className="text-lg font-bold text-gray-800 mt-0.5"><AnimatedCounter value={m.pipeline} formatter={(v) => formatCurrency(v)} /></p>
          <p className="text-[10px] text-gray-400 mt-0.5">{m.open.length} open deal{m.open.length === 1 ? '' : 's'}</p>
        </div>
        <div className="card p-3">
          <p className="text-[10px] uppercase font-semibold text-gray-400">Avg Won Deal</p>
          <p className="text-lg font-bold text-gray-800 mt-0.5"><AnimatedCounter value={m.avgWin} formatter={(v) => formatCurrency(v)} /></p>
          <p className="text-[10px] text-gray-400 mt-0.5">{periodLabel}</p>
        </div>
      </div>

      {/* ============ KPI strip ============ */}
      <div className="card p-4">
        <div className="grid grid-cols-1 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-gray-100 gap-y-3 md:gap-y-0">
          <div className="px-3">
            <span className="text-[10px] uppercase font-semibold text-gray-400">Weighted Pipeline</span>
            <p className="text-xl font-bold text-gray-800 mt-1"><AnimatedCounter value={m.weighted} formatter={(v) => formatCurrency(v)} /></p>
            <p className="text-[10px] text-gray-400 mt-2">Open value × probability</p>
          </div>
          <div className="px-3">
            <span className="text-[10px] uppercase font-semibold text-gray-400">Avg Deal Cycle</span>
            <p className="text-xl font-bold text-gray-800 mt-1">
              {m.avgCycle === null ? '—' : <AnimatedCounter value={m.avgCycle} decimals={1} suffix=" days" />}
            </p>
            <p className="text-[10px] text-gray-400 mt-2">From created to won</p>
          </div>
          <div className="px-3">
            <span className="text-[10px] uppercase font-semibold text-gray-400">Quotations</span>
            <p className="text-xl font-bold text-gray-800 mt-1"><AnimatedCounter value={m.quotesValue} formatter={(v) => formatCurrency(v)} /></p>
            <p className="text-[10px] text-gray-400 mt-2">{m.quotesCount} created · {m.openQuotesCount} open ({formatCurrency(m.openQuotesValue)})</p>
          </div>
          <div className="px-3">
            <span className="text-[10px] uppercase font-semibold text-gray-400">Purchase Orders</span>
            <p className="text-xl font-bold text-gray-800 mt-1"><AnimatedCounter value={m.poSpend} formatter={(v) => formatCurrency(v)} /></p>
            <p className="text-[10px] text-gray-400 mt-2">{m.poCount} order{m.poCount === 1 ? '' : 's'} · {periodLabel}</p>
          </div>
        </div>
      </div>

      {/* ============ Funnel & forecast ============ */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-[15px] font-bold text-gray-800">Sales Funnel — Lead to Close</h2>
              <p className="text-[11px] text-gray-400">Leads and deals created · {periodLabel}</p>
            </div>
            <span className="badge-primary text-[10px]">{m.funnel[0].count} leads in</span>
          </div>
          <div className="space-y-3">
            {m.funnel.map((stage, i) => {
              const prev = i > 0 ? m.funnel[i - 1].count : null;
              return (
                <div key={stage.name}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-semibold text-gray-700">{stage.name}</span>
                    <span className="font-bold text-gray-900">{stage.count}</span>
                  </div>
                  <div className="h-7 rounded-lg bg-gray-100 overflow-hidden">
                    {stage.count > 0 && (
                    <div
                      className={`h-full ${funnelColors[i]} rounded-lg flex items-center justify-end pr-3 text-xs font-bold transition-all`}
                      style={{ width: `${Math.max(stage.count ? 6 : 0, pct(stage.count, maxFunnel))}%` }}
                    >
                      {stage.count}
                    </div>
                    )}
                  </div>
                  {prev !== null && prev > 0 && i !== 2 && (
                    <p className="text-[9px] text-gray-400 font-medium mt-0.5 text-right">{Math.round(pct(stage.count, prev))}% of previous step</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <Card title="Expected Closes" badge={m.overdue.length > 0 && <span className="badge-danger text-[9px]">{m.overdue.length} overdue</span>}>
          <div className="space-y-2 text-xs">
            {m.forecast.map(f => (
              <div key={f.month} className="py-1.5 border-b border-gray-100">
                <div className="flex justify-between">
                  <span className="text-gray-500">{f.month} · {f.count} deal{f.count === 1 ? '' : 's'}</span>
                  <span className="font-bold text-gray-800">{formatCurrency(f.value)}</span>
                </div>
                <p className="text-[10px] text-gray-400 text-right">Weighted {formatCurrency(f.weighted)}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 p-3 rounded-xl bg-primary-50/60 border border-primary-300/70 text-xs text-brand-strong">
            Based on each open deal’s expected close date and probability.
          </p>
        </Card>
      </div>

      {/* ============ Won revenue by month & pipeline by stage ============ */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Won Revenue — Last 6 Months" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={m.monthly} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} width={70} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}K` : v)} />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => formatCurrency(v)} />
              <Bar dataKey="revenue" name="Won revenue" fill={CHART.teal} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card title="Open Pipeline by Stage">
          {m.open.length === 0 ? <Empty>No open deals.</Empty> : (
            <div className="space-y-3">
              {m.byStage.map(s => (
                <div key={s.stage}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-gray-600">{s.stage} · {s.count}</span>
                    <span className="font-bold text-gray-800">{formatCurrency(s.value)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-primary-300 to-primary-500 rounded-full" style={{ width: `${pct(s.value, maxStage)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* ============ Leaderboard & at-risk deals ============ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Sales Leaderboard" badge={<span className="badge-primary text-[9px]">Won · {periodLabel}</span>}>
          {m.leaders.length === 0 ? <Empty>No won deals in this period.</Empty> : (
            <div className="space-y-2">
              {m.leaders.map((r, i) => (
                <div key={r.name} className={`flex items-center justify-between p-2.5 rounded-lg text-xs ${i === 0 ? 'bg-primary-50' : 'bg-gray-50'}`}>
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 text-center font-bold text-gray-400">{i === 0 ? '👑' : i + 1}</span>
                    <span className="w-8 h-8 rounded-full bg-primrose-fill grid place-items-center font-bold text-[11px] shrink-0">{initials(r.name)}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-gray-800 truncate">{r.name}</span>
                      <span className="block text-[10px] text-gray-400">{r.deals} deal{r.deals === 1 ? '' : 's'} won</span>
                    </span>
                  </span>
                  <span className="font-bold text-gray-800">{formatCurrency(r.revenue)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="At-Risk Deals" badge={m.atRisk.length > 0 && <span className="badge-danger text-[9px]">{m.atRisk.length} flagged</span>}>
          {m.atRisk.length === 0 ? <Empty>No open deal is at risk.</Empty> : (
            <div className="space-y-2.5">
              {m.atRisk.slice(0, 5).map(({ deal, reasons, high }) => (
                <button
                  key={deal.id}
                  type="button"
                  onClick={() => setViewDeal(deal)}
                  className="w-full flex items-center justify-between p-2.5 rounded-xl bg-gray-50 hover:bg-gray-100/70 transition-colors text-left"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold text-gray-800 truncate">{deal.name || deal.company}</p>
                      <span className="text-xs font-bold text-gray-900 shrink-0">{formatCurrency(dealValue(deal))}</span>
                    </div>
                    <p className="text-[10px] text-gray-400 mt-0.5 truncate">{[...reasons, deal.stage].filter(Boolean).join(' · ')}</p>
                  </div>
                  <span className={`${high ? 'badge-danger' : 'badge-warning'} text-[9px] shrink-0 ml-2`}>{high ? 'High' : 'Medium'}</span>
                </button>
              ))}
            </div>
          )}
          <p className="mt-3 text-[10px] text-gray-400 flex items-center gap-1.5">
            <ShieldAlert size={12} /> Flagged when marked at risk, past its close date, or not updated for {STALE_DAYS} days.
          </p>
        </Card>
      </div>

      {/* ============ Hot opportunities & win/loss ============ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Hot Opportunities" badge={<span className="badge-warning text-[9px]"><Flame size={10} className="inline -mt-0.5" /> Value × probability</span>}>
          {m.hot.length === 0 ? <Empty>No open deals.</Empty> : (
            <div className="space-y-2">
              {m.hot.map(d => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setViewDeal(d)}
                  className="w-full flex items-center justify-between p-2 rounded-lg bg-gray-50 hover:bg-gray-100 transition-colors text-left"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-800 truncate">{d.name || d.company}</p>
                    <p className="text-[10px] text-gray-400">{d.stage || 'Lead'} · {prob(d)}% likely</p>
                  </div>
                  <span className="text-xs font-bold text-brand">{formatCurrency(dealValue(d))}</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card title="Win / Loss Report" badge={<span className="badge-info text-[9px]">{m.won.length + m.lost.length} closed · {periodLabel}</span>}>
          <div className="grid grid-cols-4 gap-2 text-center py-2 mb-3 bg-gray-50 rounded-xl">
            <div><p className="text-[10px] text-gray-400">Win Rate</p><p className="text-base font-bold text-success">{Math.round(m.winRate)}%</p></div>
            <div><p className="text-[10px] text-gray-400">Won</p><p className="text-base font-bold text-gray-800">{m.won.length}</p></div>
            <div><p className="text-[10px] text-gray-400">Avg Win</p><p className="text-sm font-bold text-brand">{formatCurrency(m.avgWin)}</p></div>
            <div><p className="text-[10px] text-gray-400">Avg Loss</p><p className="text-sm font-bold text-danger">{formatCurrency(m.avgLoss)}</p></div>
          </div>
          <div className="space-y-2 text-xs">
            <div>
              <div className="flex justify-between mb-0.5">
                <span className="text-gray-600">Value won</span>
                <span className="font-semibold text-success">{formatCurrency(m.wonRevenue)}</span>
              </div>
              <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden"><div className="h-full bg-success rounded-full" style={{ width: `${pct(m.wonRevenue, m.wonRevenue + m.lostValue)}%` }} /></div>
            </div>
            <div>
              <div className="flex justify-between mb-0.5">
                <span className="text-gray-600">Value lost</span>
                <span className="font-semibold text-danger">{formatCurrency(m.lostValue)}</span>
              </div>
              <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden"><div className="h-full bg-danger rounded-full" style={{ width: `${pct(m.lostValue, m.wonRevenue + m.lostValue)}%` }} /></div>
            </div>
          </div>
        </Card>
      </div>

      {/* ============ Deals table ============ */}
      <div className="card p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-[15px] font-bold text-gray-800">Recent Deals</h2>
            <p className="text-[11px] text-gray-400">Most recently updated first</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <SearchInput value={query} onChange={setQuery} placeholder="Search deals..." className="w-full sm:w-56" />
            <FilterDropdown
              value={stageFilter}
              onChange={setStageFilter}
              options={[{ value: 'All', label: 'All Stages' }, ...DEAL_STAGES.map(s => ({ value: s, label: s }))]}
            />
            <FilterDropdown
              value={ownerFilter}
              onChange={setOwnerFilter}
              options={[{ value: 'All', label: 'All Owners' }, ...owners.map(o => ({ value: o, label: o }))]}
            />
            <ExportButton onClick={handleExport} />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={pagination.paginatedData}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={toggleSort}
          pagination={pagination}
          emptyTitle="No deals found"
          emptyDescription={deals.length ? 'Try adjusting your filters.' : 'Deals you create will show here.'}
          actions={(row) => (
            <button type="button" onClick={() => setViewDeal(row)} className="p-1.5 rounded-lg text-gray-400 hover:text-info hover:bg-info/10" aria-label={`View ${row.name || 'deal'}`}>
              <Eye size={14} />
            </button>
          )}
        />
      </div>

      {/* ============ Deal details ============ */}
      <Modal
        isOpen={!!viewDeal}
        onClose={() => setViewDeal(null)}
        title="Deal Details"
        size="md"
        footer={viewDeal && (
          <>
            <button type="button" className="btn-secondary" onClick={() => setViewDeal(null)}>Close</button>
            <button type="button" className="btn-primary" onClick={() => navigate(`/sales-analytics/deals?q=${encodeURIComponent(viewDeal.name || '')}`)}>
              <ExternalLink size={14} /> Open in Deals
            </button>
          </>
        )}
      >
        {viewDeal && (
          <div className="space-y-4">
            <div>
              <h3 className="text-lg font-semibold text-gray-800">{viewDeal.name || '—'}</h3>
              <p className="text-sm text-gray-500">{viewDeal.company}</p>
            </div>
            <hr className="border-gray-100" />
            <div className="grid grid-cols-2 gap-4">
              <div><p className="text-xs text-gray-400">Owner</p><p className="text-sm font-medium text-gray-700">{ownerOf(viewDeal)}</p></div>
              <div><p className="text-xs text-gray-400">Contact</p><p className="text-sm font-medium text-gray-700">{viewDeal.contact || '—'}</p></div>
              <div><p className="text-xs text-gray-400">Value</p><p className="text-sm font-semibold text-gray-800">{formatCurrency(dealValue(viewDeal))}</p></div>
              <div><p className="text-xs text-gray-400">Stage</p><p className="text-sm font-medium text-gray-700">{viewDeal.stage || 'Lead'} · {prob(viewDeal)}%</p></div>
              <div><p className="text-xs text-gray-400">Expected Close</p><p className="text-sm font-medium text-gray-700">{viewDeal.expectedClose ? formatDate(viewDeal.expectedClose) : '—'}</p></div>
              <div><p className="text-xs text-gray-400">Status</p><p className="text-sm font-medium text-gray-700">{viewDeal.status || '—'}</p></div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
