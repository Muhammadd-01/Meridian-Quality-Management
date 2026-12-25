import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { Trophy, XCircle, Percent, DollarSign } from 'lucide-react';
import ChartCard from '../../../components/ui/ChartCard';
import StatCard from '../../../components/ui/StatCard';
import DateRangeFilter from '../../../components/ui/DateRangeFilter';
import { CHART, TOOLTIP_STYLE } from '../../../lib/chartColors';
import { formatCurrency, formatNumber } from '../../../utils/format';
import { classifyDeals, dealDate, normName, winLossBy, UNCLASSIFIED, UNSEGMENTED } from '../../../lib/segments';

const pct = (v) => (v === null ? '—' : `${v}%`);
const MAX_BARS = 10;

/** Table of totals per industry or per segment. */
function WinLossTable({ caption, groupLabel, rows }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-left text-2xs uppercase tracking-wide text-gray-500 border-b border-gray-200">
            <th scope="col" className="py-2 pr-3 font-semibold">{groupLabel}</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Deals</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Won</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Lost</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Win rate</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Loss rate</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Deal value</th>
            <th scope="col" className="py-2 pl-2 font-semibold text-right">Won revenue</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map(r => (
            <tr key={r.label}>
              <th scope="row" className={`py-2 pr-3 font-medium text-left ${r.label === UNCLASSIFIED || r.label === UNSEGMENTED ? 'text-gray-500 italic' : 'text-gray-800'}`}>{r.label}</th>
              <td className="py-2 px-2 text-right text-gray-700">{r.total}</td>
              <td className="py-2 px-2 text-right text-success-600 font-semibold">{r.won}</td>
              <td className="py-2 px-2 text-right text-danger-600 font-semibold">{r.lost}</td>
              <td className="py-2 px-2 text-right text-gray-800">{pct(r.winRate)}</td>
              <td className="py-2 px-2 text-right text-gray-800">{pct(r.lossRate)}</td>
              <td className="py-2 px-2 text-right text-gray-700 whitespace-nowrap">{formatCurrency(r.totalValue)}</td>
              <td className="py-2 pl-2 text-right text-brand font-semibold whitespace-nowrap">{formatCurrency(r.wonValue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Won vs lost deals per group, as horizontal bars. */
function WonLostChart({ rows }) {
  const data = rows.slice(0, MAX_BARS);
  return (
    <ResponsiveContainer width="100%" height={Math.max(180, data.length * 38 + 60)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} stroke={CHART.axis} />
        <YAxis type="category" dataKey="label" tick={{ fontSize: 10 }} width={120} stroke={CHART.axis} />
        <Tooltip contentStyle={TOOLTIP_STYLE} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="won" name="Closed Won" fill={CHART.success} radius={[0, 4, 4, 0]} />
        <Bar dataKey="lost" name="Closed Lost" fill={CHART.danger} radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Win rate per group (only groups with at least one closed deal). */
function WinRateChart({ rows }) {
  const data = rows.filter(r => r.winRate !== null).sort((a, b) => b.winRate - a.winRate).slice(0, MAX_BARS);
  if (!data.length) return <p className="text-sm text-gray-500 py-8 text-center">No won or lost deals yet, so there is no win rate to show.</p>;
  return (
    <ResponsiveContainer width="100%" height={Math.max(180, data.length * 32 + 50)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
        <XAxis type="number" domain={[0, 100]} tickFormatter={v => `${v}%`} tick={{ fontSize: 10 }} stroke={CHART.axis} />
        <YAxis type="category" dataKey="label" tick={{ fontSize: 10 }} width={120} stroke={CHART.axis} />
        <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v, _n, p) => [`${v}% (${p.payload.won} of ${p.payload.closed} closed)`, 'Win rate']} />
        <Bar dataKey="winRate" name="Win rate" fill={CHART.main} radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/**
 * Which industries and segments win and lose the most deals. Uses the deals the
 * signed-in user can see, each linked to its account (by account name, as the rest
 * of the CRM does) for the industry, and to the segments that account is in.
 */
export default function WinLossAnalytics({ directory, segments }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [industry, setIndustry] = useState('all');
  const [segmentId, setSegmentId] = useState('all');

  const allRows = useMemo(() => classifyDeals(directory, segments), [directory, segments]);
  const industries = useMemo(() => winLossBy(allRows, r => [r.industry]).map(g => g.label).sort((a, b) => a.localeCompare(b)), [allRows]);

  const rows = useMemo(() => allRows.filter(r => {
    const day = dealDate(r.deal);
    if (from && (!day || day < from)) return false;
    if (to && (!day || day > to)) return false;
    if (industry !== 'all' && normName(r.industry) !== normName(industry)) return false;
    if (segmentId === 'none' && r.segments.length) return false;
    if (segmentId !== 'all' && segmentId !== 'none' && !r.segments.some(s => s.id === segmentId)) return false;
    return true;
  }), [allRows, from, to, industry, segmentId]);

  const byIndustry = useMemo(() => winLossBy(rows, r => [r.industry]), [rows]);
  const bySegment = useMemo(() => winLossBy(rows, r => (r.segments.length ? r.segments.map(s => s.name) : [UNSEGMENTED])), [rows]);
  const [total] = winLossBy(rows, () => ['All']);
  const filtered = from || to || industry !== 'all' || segmentId !== 'all';
  const reset = () => { setFrom(''); setTo(''); setIndustry('all'); setSegmentId('all'); };

  return (
    <section aria-labelledby="winloss-heading" className="relative mt-8 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h2 id="winloss-heading" className="text-base font-bold text-gray-900">Win / loss by industry and segment</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            From the deals you can see. Win rate = won ÷ (won + lost); open deals are not counted in it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DateRangeFilter startDate={from} endDate={to} onStartChange={setFrom} onEndChange={setTo} />
          <label htmlFor="winloss-industry" className="sr-only">Industry</label>
          <select id="winloss-industry" className="form-select !w-auto text-sm" value={industry} onChange={e => setIndustry(e.target.value)}>
            <option value="all">All industries</option>
            {industries.map(i => <option key={i} value={i}>{i}</option>)}
          </select>
          <label htmlFor="winloss-segment" className="sr-only">Segment</label>
          <select id="winloss-segment" className="form-select !w-auto text-sm" value={segmentId} onChange={e => setSegmentId(e.target.value)}>
            <option value="all">All segments</option>
            {segments.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="none">{UNSEGMENTED}</option>
          </select>
          {filtered && <button type="button" className="btn-secondary btn-sm" onClick={reset}>Clear</button>}
        </div>
      </div>
      <p className="text-2xs text-gray-500 -mt-3">
        Dates use the day a deal was won or lost, or its closing date if it has none. A deal whose account is in two segments counts in both.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Closed Won" value={formatNumber(total?.won || 0)} subtitle={`of ${total?.total || 0} deals`} icon={Trophy} iconColor="bg-success/10 text-success" />
        <StatCard title="Closed Lost" value={formatNumber(total?.lost || 0)} subtitle={`${total?.open || 0} still open`} icon={XCircle} iconColor="bg-danger/10 text-danger" />
        <StatCard title="Win Rate" value={pct(total?.winRate ?? null)} subtitle={total?.closed ? `Loss rate ${pct(total.lossRate)}` : 'No closed deals'} icon={Percent} iconColor="bg-primary-100 text-brand" />
        <StatCard title="Won Revenue" value={formatCurrency(total?.wonValue || 0)} subtitle={`${formatCurrency(total?.totalValue || 0)} in all deals`} icon={DollarSign} iconColor="bg-accent/10 text-accent" />
      </div>

      {!rows.length ? (
        <div className="card p-8 text-center text-sm text-gray-500">
          {allRows.length ? 'No deals match these filters.' : 'No deals yet. Won and lost deals will show here by industry and segment.'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <ChartCard title="Won vs lost by industry" subtitle={byIndustry.length > MAX_BARS ? `Top ${MAX_BARS} of ${byIndustry.length} industries` : 'Number of deals'}>
              <WonLostChart rows={byIndustry} />
            </ChartCard>
            <ChartCard title="Win rate by industry" subtitle="Industries with at least one closed deal">
              <WinRateChart rows={byIndustry} />
            </ChartCard>
            <ChartCard title="Won vs lost by segment" subtitle={bySegment.length > MAX_BARS ? `Top ${MAX_BARS} of ${bySegment.length} segments` : 'Number of deals'}>
              <WonLostChart rows={bySegment} />
            </ChartCard>
            <ChartCard title="Win rate by segment" subtitle="Segments with at least one closed deal">
              <WinRateChart rows={bySegment} />
            </ChartCard>
          </div>

          <ChartCard title="Industry performance" subtitle="All figures for the filters above">
            <WinLossTable caption="Deals won and lost by industry" groupLabel="Industry" rows={byIndustry} />
          </ChartCard>
          <ChartCard title="Segment performance" subtitle="All figures for the filters above">
            <WinLossTable caption="Deals won and lost by segment" groupLabel="Segment" rows={bySegment} />
          </ChartCard>
        </>
      )}
    </section>
  );
}
