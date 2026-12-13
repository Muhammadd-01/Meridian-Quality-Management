/**
 * CRM Dashboard — the focused-CRM home page. Every figure is calculated from
 * the Leads, Deals, Contacts and Accounts records (see crmMetrics.js); nothing
 * is illustrative. The full multi-module dashboard (Dashboard.jsx) is kept for
 * when FOCUSED_CRM is switched off.
 */
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet, Trophy, Target, Gauge as GaugeIcon, RefreshCw, ArrowRight, CalendarClock,
  AlertTriangle, Users, Landmark, Contact as ContactIcon, Sparkles, Plus, Clock, Flame,
} from 'lucide-react';
import { format } from 'date-fns';
import PageHeader from '../../components/ui/PageHeader';
import { useToast } from '../../components/ui/Toast';
import useCollection from '../../hooks/useCollection';
import { useAuth } from '../../lib/auth';
import { ENTITIES } from '../../data/entities';
import { loadRemoteCollection } from '../../lib/remoteCollections';
import { formatCurrency } from '../../utils/format';
import { PERIODS, computeDashboard, compactMoney, dealValue } from './crmMetrics';
import {
  KpiTile, TrendColumns, StageColumns, Funnel, Donut, RankBars, Gauge, Panel, CountUp, DeltaChip,
} from './dashboardCharts';

// Categorical colours follow the entity, never its rank (fixed per name).
const SOURCE_COLORS = {
  Website: 'var(--dash-1)', Referral: 'var(--dash-2)', LinkedIn: 'var(--dash-3)', Facebook: 'var(--dash-4)',
  Conference: 'var(--dash-5)', 'Cold Call': 'var(--dash-6)', Other: 'var(--dash-other)',
};
const RELATIONSHIP_COLORS = { Customer: 'var(--dash-1)', Prospect: 'var(--dash-2)', Partner: 'var(--dash-3)', Supplier: 'var(--dash-4)' };
const REMOTE = ['leads', 'deals', 'contacts', 'companies'];

// Cards with .dash-spot get a soft light that follows the pointer (CSS reads --mx/--my).
const trackSpotlight = (e) => {
  const el = e.target.closest?.('.dash-spot');
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`);
  el.style.setProperty('--my', `${e.clientY - r.top}px`);
};

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const ViewLink = ({ to, children }) => (
  <Link to={to} className="dash-link">
    {children} <ArrowRight size={12} aria-hidden="true" />
  </Link>
);

function PeriodSwitch({ value, onChange }) {
  const index = Math.max(0, PERIODS.findIndex(p => p.id === value));
  return (
    <div className="dash-period" role="radiogroup" aria-label="Reporting period" style={{ '--n': PERIODS.length, '--i': index }}>
      <span className="dash-period-thumb" aria-hidden="true" />
      {PERIODS.map(p => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={p.id === value}
          className={`dash-period-btn${p.id === value ? ' is-active' : ''}`}
          onClick={() => onChange(p.id)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

function Empty({ icon: Icon = Sparkles, title, children }) {
  return (
    <div className="dash-empty">
      <span className="dash-empty-icon"><Icon size={20} aria-hidden="true" /></span>
      <p className="text-sm font-semibold text-gray-700">{title}</p>
      {children && <p className="text-xs text-gray-400 mt-1 max-w-xs mx-auto">{children}</p>}
    </div>
  );
}

export default function CrmDashboard() {
  const addToast = useToast();
  const { user } = useAuth();
  const [period, setPeriod] = useState('90');
  const [refreshing, setRefreshing] = useState(false);

  const [leads] = useCollection('leads');
  const [deals] = useCollection('deals');
  const [contacts] = useCollection('contacts');
  const [accounts] = useCollection('companies');

  const m = useMemo(
    () => computeDashboard({ leads, deals, contacts, accounts }, period),
    [leads, deals, contacts, accounts, period],
  );
  const { kpis } = m;
  const periodLabel = m.range.from
    ? `${format(m.range.from, 'MMM d')} – ${format(m.range.to, 'MMM d, yyyy')}`
    : 'All records';
  const priorLabel = m.range.prevFrom ? `vs ${format(m.range.prevFrom, 'MMM d')} – ${format(m.range.prevTo, 'MMM d')}` : undefined;
  const firstName = String(user?.fullName || user?.email || '').split(/[\s@]/)[0];
  const isEmpty = !leads.length && !deals.length && !contacts.length && !accounts.length;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all(REMOTE.map(type => loadRemoteCollection(ENTITIES[type], { force: true })));
      addToast('Dashboard refreshed from the server.', 'info');
    } finally {
      setRefreshing(false);
    }
  };

  // Analyst highlights: short, actionable read-outs of the numbers below.
  const highlights = useMemo(() => {
    const out = [];
    if (m.overdue.length) out.push({ tone: 'bad', icon: AlertTriangle, text: `${m.overdue.length} open deal${m.overdue.length === 1 ? ' is' : 's are'} past the expected close date (${compactMoney(m.overdue.reduce((s, d) => s + dealValue(d), 0))})`, to: '/sales-analytics/deals' });
    if (m.staleLeads) out.push({ tone: 'warn', icon: Clock, text: `${m.staleLeads} open lead${m.staleLeads === 1 ? ' has' : 's have'} not been contacted in over 14 days`, to: '/sales-analytics/leads' });
    const topSource = [...m.sources].sort((a, b) => b.value - a.value)[0];
    if (topSource) out.push({ tone: 'good', icon: Flame, text: `${topSource.name} is the top lead source (${topSource.value} lead${topSource.value === 1 ? '' : 's'})`, to: '/sales-analytics/leads' });
    const hot = m.stages.slice().reverse().find(s => s.count && s.stage !== 'Lead');
    if (hot) out.push({ tone: 'info', icon: Target, text: `${hot.count} deal${hot.count === 1 ? '' : 's'} in ${hot.stage} worth ${compactMoney(hot.value)}`, to: '/sales-analytics/deals' });
    return out.slice(0, 4);
  }, [m]);

  const sourceData = m.sources.map(s => ({ ...s, color: SOURCE_COLORS[s.name] || 'var(--dash-other)' }));
  const relData = m.relationships.map(r => ({ ...r, color: RELATIONSHIP_COLORS[r.name] }));
  const unitWord = m.unit === 'week' ? 'weekly' : 'monthly';

  return (
    <div className="dash" onPointerMove={trackSpotlight}>
      <PageHeader
        title="Dashboard"
        subtitle={`${greeting()}${firstName ? `, ${firstName}` : ''}. Here is how your pipeline is moving · ${periodLabel}`}
        actions={
          <div className="flex items-center gap-2 sm:!flex-nowrap">
            <PeriodSwitch value={period} onChange={setPeriod} />
            <button type="button" className="dash-refresh" onClick={refresh} disabled={refreshing} aria-label="Refresh data" title="Refresh data">
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </div>
        }
      />

      {isEmpty && (
        <section className="card dash-welcome mb-6">
          <div>
            <p className="text-sm font-semibold text-gray-800">Your dashboard fills in as you work</p>
            <p className="text-xs text-gray-500 mt-1">Add leads and deals and every chart below updates instantly — pipeline, win rate, sources and owners.</p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Link to="/sales-analytics/leads?action=new" className="btn-primary btn-sm"><Plus size={14} aria-hidden="true" /> Create lead</Link>
            <Link to="/sales-analytics/deals?action=new" className="btn-outline btn-sm"><Plus size={14} aria-hidden="true" /> Create deal</Link>
          </div>
        </section>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <KpiTile
          index={0}
          label="Open Pipeline"
          value={kpis.openValue}
          format={compactMoney}
          icon={Wallet}
          tone="teal"
          sub={`${kpis.openCount} open · ${compactMoney(kpis.weighted)} weighted`}
          spark={m.spark.pipeline}
          info="Σ value of deals not Closed Won or Closed Lost. Weighted = Σ value × probability. Bars: value of deals created per period."
          to="/sales-analytics/deals"
        />
        <KpiTile
          index={1}
          label="Won Revenue"
          value={kpis.wonValue}
          format={compactMoney}
          icon={Trophy}
          tone="orange"
          delta={kpis.wonValueDelta}
          deltaLabel={m.range.from ? 'no prior baseline' : `${kpis.wonCount} deals won`}
          sub={m.range.from ? priorLabel : undefined}
          spark={m.spark.won}
          info="Σ value of deals marked Closed Won with a close date in the selected period."
          to="/sales-analytics/deals"
        />
        <KpiTile
          index={2}
          label="New Leads"
          value={kpis.newLeads}
          icon={Target}
          tone="primrose"
          delta={kpis.newLeadsDelta}
          deltaLabel={m.range.from ? 'no prior baseline' : undefined}
          sub={kpis.leadConversion !== null ? `${kpis.leadConversion.toFixed(1)}% converted to won` : undefined}
          spark={m.spark.leads}
          info="Leads created in the selected period (last-contact date when no creation date is stored). Converted = status Won."
          to="/sales-analytics/leads"
        />
        <KpiTile
          index={3}
          label="Avg. Won Deal"
          value={kpis.avgWon}
          format={compactMoney}
          icon={GaugeIcon}
          tone="rust"
          delta={kpis.avgWonDelta}
          deltaLabel={kpis.wonCount ? undefined : 'no won deals yet'}
          sub={kpis.wonCount ? `across ${kpis.wonCount} won deal${kpis.wonCount === 1 ? '' : 's'}` : undefined}
          spark={m.spark.avg}
          info="Won revenue ÷ number of deals won in the selected period."
        />
      </div>

      {/* Highlights */}
      {highlights.length > 0 && (
        <div className="dash-highlights mb-6" data-no-reveal>
          {highlights.map((h, i) => (
            <Link key={h.text} to={h.to} className={`dash-highlight dash-spot is-${h.tone}`} style={{ '--d': `${i * 80}ms` }}>
              <span className="dash-highlight-icon"><h.icon size={15} aria-hidden="true" /></span>
              <span className="text-[13px] text-gray-700">{h.text}</span>
              <ArrowRight size={14} className="dash-highlight-arrow" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}

      {/* Trend + win rate */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-6">
        <Panel
          className="xl:col-span-2"
          title="Deal Flow"
          subtitle={`Value of new deals vs. deals won · ${unitWord}, last 12 ${m.unit}s`}
          info="New = deals by creation date. Won = Closed Won deals by close date."
          action={<ViewLink to="/sales-analytics/deals">Deals</ViewLink>}
        >
          <TrendColumns
            data={m.trend}
            series={[
              { key: 'created', label: 'New deal value', color: 'var(--dash-seq-4)', countKey: 'createdCount' },
              { key: 'won', label: 'Won value', color: 'var(--dash-2)', countKey: 'wonCount' },
            ]}
            format={compactMoney}
            emptyText="No deals created or won in the last 12 periods."
          />
        </Panel>

        <Panel
          title="Win Rate"
          subtitle={m.range.from ? `Deals closed · ${periodLabel}` : 'All closed deals'}
          info="Won ÷ (Won + Lost) for deals closed in the period. Open deals are excluded."
        >
          <div className="flex flex-col items-center">
            <Gauge value={kpis.winRate} />
            <div className="flex items-center gap-2 mt-1 mb-4">
              <DeltaChip value={kpis.winRateDelta} points label={priorLabel ? 'no prior closes to compare' : undefined} />
            </div>
            <div className="grid grid-cols-2 gap-3 w-full">
              <div className="dash-mini is-good">
                <p className="text-2xs uppercase tracking-wider text-gray-400">Won</p>
                <p className="font-display text-xl font-extrabold text-gray-900 tabular-nums"><CountUp value={kpis.wonDecided} /></p>
              </div>
              <div className="dash-mini is-bad">
                <p className="text-2xs uppercase tracking-wider text-gray-400">Lost</p>
                <p className="font-display text-xl font-extrabold text-gray-900 tabular-nums"><CountUp value={kpis.lostDecided} /></p>
              </div>
            </div>
            {m.lostReasons.length > 0 && (
              <div className="w-full mt-5">
                <p className="text-xs font-semibold text-gray-600 mb-2">Why deals were lost</p>
                <RankBars rows={m.lostReasons.slice(0, 4)} color="var(--dash-4)" />
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Pipeline + funnel */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4 mb-6">
        <Panel
          className="xl:col-span-3"
          title="Pipeline by Stage"
          subtitle={`${kpis.openCount} open deals · ${compactMoney(kpis.openValue)} total, ${compactMoney(kpis.weighted)} weighted`}
          info="Full bar = deal value in the stage. Darker inner bar = probability-weighted value."
          action={<ViewLink to="/sales-analytics/deals">Open deals</ViewLink>}
        >
          {kpis.openCount ? (
            <StageColumns stages={m.stages} format={compactMoney} />
          ) : (
            <Empty icon={Wallet} title="No open deals">Create a deal to see how value moves through Lead, Qualified, Proposal and Negotiation.</Empty>
          )}
        </Panel>

        <Panel
          className="xl:col-span-2"
          title="Lead Funnel"
          subtitle={m.range.from ? `Leads from ${periodLabel}` : 'All leads'}
          info="Leads that reached at least each status. Lost leads count only in “All leads”."
          action={<ViewLink to="/sales-analytics/leads">Leads</ViewLink>}
        >
          {m.funnel[0]?.count ? (
            <Funnel steps={m.funnel} />
          ) : (
            <Empty icon={Target} title="No leads in this period">Pick a longer period or add leads.</Empty>
          )}
        </Panel>
      </div>

      {/* Sources, owners, accounts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
        <Panel title="Lead Sources" subtitle="Where leads come from" info="Leads in the selected period by acquisition channel.">
          {sourceData.length ? (
            <Donut data={sourceData} centerLabel="Leads" />
          ) : (
            <Empty icon={Users} title="No lead sources yet" />
          )}
        </Panel>

        <Panel
          title="Top Owners"
          subtitle="Won revenue in period, then open pipeline"
          info="Deal owners ranked by Closed Won value in the period; ties broken by open pipeline value."
        >
          {m.leaderboard.length ? (
            <RankBars
              showRank
              rows={m.leaderboard.map(o => ({
                name: o.name,
                value: o.won || o.open,
                sub: o.won ? `${o.wonCount} won` : `${o.openCount} open`,
                color: o.won ? 'var(--dash-seq-4)' : 'var(--dash-seq-2)',
              }))}
              format={compactMoney}
            />
          ) : (
            <Empty icon={Trophy} title="No deal owners yet">Assign an owner on each deal to see the leaderboard.</Empty>
          )}
        </Panel>

        <Panel
          className="lg:col-span-2 xl:col-span-1"
          title="Accounts"
          subtitle={`${m.totals.accounts} accounts · ${m.totals.contacts} contacts`}
          action={<ViewLink to="/crm/accounts">Accounts</ViewLink>}
        >
          <div className="grid grid-cols-3 gap-2 mb-5">
            {[
              { label: 'Customers', value: m.totals.customers, icon: Landmark },
              { label: 'Contacts', value: m.totals.activeContacts, icon: ContactIcon },
              { label: 'Leads', value: m.totals.leads, icon: Target },
            ].map((s) => (
              <div key={s.label} className="dash-mini text-center">
                <s.icon size={15} className="mx-auto text-brand mb-1" aria-hidden="true" />
                <p className="font-display text-lg font-extrabold text-gray-900 tabular-nums leading-none"><CountUp value={s.value} /></p>
                <p className="text-2xs text-gray-400 mt-1">{s.label}</p>
              </div>
            ))}
          </div>
          {relData.length ? (
            <>
              <p className="text-xs font-semibold text-gray-600 mb-2">By relationship</p>
              <div className="dash-stack mb-2" role="img" aria-label={relData.map(r => `${r.name} ${r.value}`).join(', ')}>
                {relData.map((r, i) => (
                  <span key={r.name} className="dash-stack-seg" style={{ flexGrow: r.value, background: r.color, '--d': `${i * 120}ms` }} title={`${r.name}: ${r.value}`} />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mb-5">
                {relData.map(r => (
                  <span key={r.name} className="flex items-center gap-1.5 text-xs text-gray-500">
                    <span className="dash-swatch" style={{ background: r.color }} aria-hidden="true" />{r.name} <strong className="text-gray-800 tabular-nums">{r.value}</strong>
                  </span>
                ))}
              </div>
              {m.industries.length > 0 && (
                <>
                  <p className="text-xs font-semibold text-gray-600 mb-2">Top industries</p>
                  <RankBars rows={m.industries} color="var(--dash-seq-3)" />
                </>
              )}
            </>
          ) : (
            <Empty icon={Landmark} title="No accounts yet" />
          )}
        </Panel>
      </div>

      {/* Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel
          title="Closing Soon"
          subtitle="Open deals expected to close in the next 45 days"
          action={<ViewLink to="/sales-analytics/deals">All deals</ViewLink>}
          bodyClassName="!p-3"
        >
          {m.closingSoon.length ? (
            <ul className="space-y-1">
              {m.closingSoon.map((d, i) => (
                <li key={d.id || d.name} className="dash-row" style={{ '--d': `${i * 70}ms` }}>
                  <Link to={`/sales-analytics/deals?q=${encodeURIComponent(d.name || '')}`} className="dash-row-link">
                    <span className={`dash-row-date${d.daysLeft <= 7 ? ' is-urgent' : ''}`}>
                      <CalendarClock size={15} aria-hidden="true" />
                      <span className="text-2xs font-semibold">{d.daysLeft === 0 ? 'Today' : `${d.daysLeft}d`}</span>
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-gray-800 truncate">{d.name}</span>
                      <span className="block text-xs text-gray-400 truncate">{[d.company, d.stage, d.owner].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="text-right shrink-0 w-28">
                      <span className="block text-sm font-semibold text-gray-900 tabular-nums">{formatCurrency(dealValue(d))}</span>
                      <span className="dash-prob" aria-label={`${Number(d.probability) || 0}% probability`}>
                        <span style={{ width: `${Math.min(100, Number(d.probability) || 0)}%` }} />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={CalendarClock} title="Nothing closing in the next 45 days">Set an expected close date on open deals to track them here.</Empty>
          )}
        </Panel>

        <Panel
          title="Needs Attention"
          subtitle="Open deals past their expected close date"
          action={<ViewLink to="/sales-analytics/deals">Review</ViewLink>}
          bodyClassName="!p-3"
        >
          {m.overdue.length ? (
            <ul className="space-y-1">
              {m.overdue.slice(0, 5).map((d, i) => (
                <li key={d.id || d.name} className="dash-row" style={{ '--d': `${i * 70}ms` }}>
                  <Link to={`/sales-analytics/deals?q=${encodeURIComponent(d.name || '')}`} className="dash-row-link">
                    <span className="dash-row-date is-overdue">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span className="text-2xs font-semibold">{Math.abs(d.daysLeft)}d</span>
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-gray-800 truncate">{d.name}</span>
                      <span className="block text-xs text-gray-400 truncate">{[d.company, d.stage, d.owner].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="text-sm font-semibold text-gray-900 tabular-nums shrink-0">{formatCurrency(dealValue(d))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={Sparkles} title="All caught up">No open deal is past its expected close date.</Empty>
          )}
        </Panel>
      </div>
    </div>
  );
}
