import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine, Cell } from 'recharts';
import { ChevronLeft, ChevronRight, DollarSign, Trophy, Users, Gauge, Plus, Pencil, Trash2, AlertTriangle } from 'lucide-react';
import PageHeader from '../../components/ui/PageHeader';
import Modal from '../../components/ui/Modal';
import ChartCard from '../../components/ui/ChartCard';
import StatCard from '../../components/ui/StatCard';
import ExportButton from '../../components/ui/ExportButton';
import { useToast } from '../../components/ui/Toast';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { CHART, TOOLTIP_STYLE } from '../../lib/chartColors';
import { exportRecords } from '../../utils/dataTransfer';
import { formatCurrency, formatNumber, generateId } from '../../utils/format';
import { MemberAvatar } from './teamUi';
import {
  METRICS, PERIOD_TYPES, buildRows, checkTargetForm, elapsedShare, monthKey, paceStatus, periodRange, shiftPeriod, targetValues,
} from '../../lib/employeeTargets';

const MANAGERS = ['Admin', 'CEO', 'Manager'];
const pctText = (v) => (v === null || v === undefined ? '—' : `${v}%`);
const metricOf = (key) => METRICS.find(m => m.key === key);
const fmtValue = (metric, v) => (v === null || v === undefined ? '—' : metric.money ? formatCurrency(v) : formatNumber(v));

const STATUS_STYLE = {
  Met: 'bg-success-50 text-success-700',
  'On track': 'bg-info-50 text-info-700',
  Behind: 'bg-warning-50 text-warning-700',
  'At risk': 'bg-danger-50 text-danger-700',
};

function StatusPill({ status }) {
  if (!status) return <span className="text-2xs text-gray-400">No target</span>;
  return <span className={`inline-flex px-2 py-0.5 rounded-full text-2xs font-semibold ${STATUS_STYLE[status]}`}>{status}</span>;
}

/** Achieved against target for one metric, as a bar and figures. */
function MetricCell({ metric, row }) {
  const target = row.target[metric.key];
  const achieved = row.achieved[metric.key];
  const pct = row.pct[metric.key];
  return (
    <td className="py-2.5 px-2 align-top min-w-[8.5rem]">
      <div className="text-xs text-gray-800 font-semibold whitespace-nowrap">{fmtValue(metric, achieved)}</div>
      <div className="text-2xs text-gray-500 whitespace-nowrap">of {fmtValue(metric, target)} · {pctText(pct)}</div>
      {pct !== null && (
        <div className="mt-1 h-1.5 rounded-full bg-gray-100 overflow-hidden" aria-hidden="true">
          <div className={`h-full rounded-full ${pct >= 100 ? 'bg-success' : 'bg-brand'}`} style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      )}
    </td>
  );
}

/** Target and achieved per person for one metric. */
function TargetVsAchievedChart({ rows, metric }) {
  const data = rows.filter(r => r.target[metric.key] !== null || r.achieved[metric.key] > 0)
    .map(r => ({ name: r.name, Target: r.target[metric.key] ?? 0, Achieved: r.achieved[metric.key] }));
  if (!data.length) return <p className="text-sm text-gray-500 py-10 text-center">No targets or results for this period yet.</p>;
  const tick = (v) => (metric.money ? formatCurrency(v).replace(/\.00$/, '') : v);
  return (
    <ResponsiveContainer width="100%" height={Math.max(200, data.length * 46 + 60)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
        <XAxis type="number" tick={{ fontSize: 10 }} stroke={CHART.axis} tickFormatter={tick} allowDecimals={!!metric.money} />
        <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={120} stroke={CHART.axis} />
        <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v, n) => [fmtValue(metric, v), n]} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="Target" fill={CHART.soft} radius={[0, 4, 4, 0]} />
        <Bar dataKey="Achieved" fill={CHART.main} radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Percentage of target reached per person for one metric, with the 100% line. */
function AttainmentChart({ rows, metric }) {
  const data = rows.filter(r => r.pct[metric.key] !== null)
    .map(r => ({ name: r.name, pct: r.pct[metric.key] }))
    .sort((a, b) => b.pct - a.pct);
  if (!data.length) return <p className="text-sm text-gray-500 py-10 text-center">Set a {metric.short.toLowerCase()} target to see how far each person has got.</p>;
  const max = Math.max(100, ...data.map(d => d.pct));
  return (
    <ResponsiveContainer width="100%" height={Math.max(200, data.length * 36 + 50)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
        <XAxis type="number" domain={[0, Math.ceil(max / 10) * 10]} tickFormatter={v => `${v}%`} tick={{ fontSize: 10 }} stroke={CHART.axis} />
        <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={120} stroke={CHART.axis} />
        <Tooltip contentStyle={TOOLTIP_STYLE} formatter={v => [`${v}%`, 'Of target']} />
        <ReferenceLine x={100} stroke={CHART.success} strokeDasharray="4 3" />
        <Bar dataKey="pct" name="Of target" radius={[0, 4, 4, 0]}>
          {data.map(d => <Cell key={d.name} fill={d.pct >= 100 ? CHART.success : CHART.main} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

const blankForm = (month) => ({ id: null, employeeId: '', month, revenue: '', dealsWon: '', newDeals: '', followUps: '' });

/**
 * Employee Targets: monthly targets per employee, and what each achieved.
 * Admin, CEO and Manager set targets and see everyone; other roles see their own.
 */
export default function EmployeeTargets() {
  const addToast = useToast();
  const { role, user } = useAuth();
  const isManager = MANAGERS.includes(role);
  const [targets, setTargets] = useState([]);
  const [periodType, setPeriodType] = useState('month');
  const [anchor, setAnchor] = useState(() => new Date());
  const [metricKey, setMetricKey] = useState('revenue');
  const [progress, setProgress] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const period = useMemo(() => periodRange(periodType, anchor), [periodType, anchor]);
  const metric = metricOf(metricKey);

  const loadProgress = useCallback(() => {
    let live = true;
    setLoading(true);
    // Targets are loaded here, not at sign-in with the other lists, so the rest
    // of the CRM is unaffected until supabase/employee-targets.sql has been run.
    Promise.all([api.get(`/target-progress?from=${period.from}&to=${period.to}`), api.get('/employee-targets')])
      .then(([rows, saved]) => {
        if (!live) return;
        setProgress(Array.isArray(rows) ? rows : []);
        setTargets(Array.isArray(saved) ? saved : []);
        setLoadError(null);
      })
      .catch((err) => { if (live) { setProgress([]); setLoadError(err); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [period.from, period.to]);
  useEffect(loadProgress, [loadProgress]);

  const rows = useMemo(() => {
    const all = buildRows(progress, targets, period.months);
    // Deactivated people show only when they had a target in the period.
    return all.filter(r => r.isActive || r.hasTarget);
  }, [progress, targets, period.months]);

  const share = elapsedShare(period.from, period.to);
  const withStatus = rows.map(r => ({ ...r, status: paceStatus(r.overall, share) }));

  const totals = useMemo(() => Object.fromEntries(METRICS.map(({ key }) => {
    const achieved = rows.reduce((s, r) => s + r.achieved[key], 0);
    const targeted = rows.filter(r => r.target[key] !== null);
    const target = targeted.length ? targeted.reduce((s, r) => s + r.target[key], 0) : null;
    return [key, { achieved, target, pct: target > 0 ? Math.round((achieved / target) * 100) : null }];
  })), [rows]);
  const metCount = withStatus.filter(r => r.status === 'Met').length;
  const targetedCount = withStatus.filter(r => r.hasTarget).length;
  const withOverall = withStatus.filter(r => r.overall !== null);
  const avgOverall = withOverall.length ? Math.round(withOverall.reduce((s, r) => s + r.overall, 0) / withOverall.length) : null;

  const people = useMemo(() => progress.filter(p => p.isActive !== false).sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '')), [progress]);

  const openForm = (employeeId = '', month = period.months[0]) => {
    const existing = targets.find(t => t.employeeId === employeeId && t.month === month);
    setForm(existing
      ? { id: existing.id, employeeId, month, ...Object.fromEntries(METRICS.map(m => [m.key, existing[m.key] ?? ''])) }
      : { ...blankForm(month), employeeId });
    setFormError('');
  };

  // Choosing another employee or month loads the target already set for it.
  const changeFormKey = (patch) => setForm((f) => {
    const next = { ...f, ...patch };
    const existing = targets.find(t => t.employeeId === next.employeeId && t.month === next.month);
    if (existing) return { ...next, id: existing.id, ...Object.fromEntries(METRICS.map(m => [m.key, existing[m.key] ?? ''])) };
    return f.id ? { ...blankForm(next.month), employeeId: next.employeeId } : { ...next, id: null };
  });

  const save = async (e) => {
    e.preventDefault();
    const problem = checkTargetForm(form);
    if (problem) { setFormError(problem); return; }
    const person = people.find(p => p.userId === form.employeeId);
    const record = {
      id: form.id || `tgt-${generateId()}`,
      employeeId: form.employeeId,
      employeeName: person?.fullName || '',
      month: form.month,
      setBy: user?.fullName || '',
      ...targetValues(form),
    };
    const existing = targets.find(t => t.id === record.id);
    setSaving(true);
    try {
      const saved = existing
        ? await api.put(`/employee-targets/${encodeURIComponent(record.id)}`, record)
        : await api.post('/employee-targets', record);
      setTargets(prev => (existing ? prev.map(t => (t.id === saved.id ? saved : t)) : [saved, ...prev]));
    } catch (err) {
      setFormError(err?.status === 409
        ? 'A target is already set for this employee and month. Close this and edit that one.'
        : (err?.message || err?.title || 'The target was not saved. Try again.'));
      return;
    } finally {
      setSaving(false);
    }
    addToast(`Target saved for ${record.employeeName || 'the employee'}, ${format(new Date(`${record.month}-01T00:00`), 'MMMM yyyy')}.`, 'success');
    setForm(null);
  };

  const remove = async () => {
    if (!form?.id) return;
    setSaving(true);
    try {
      await api.delete(`/employee-targets/${encodeURIComponent(form.id)}`);
      setTargets(prev => prev.filter(t => t.id !== form.id));
    } catch (err) {
      setFormError(err?.message || err?.title || 'The target was not removed. Try again.');
      return;
    } finally {
      setSaving(false);
    }
    addToast('Target removed.', 'success');
    setForm(null);
  };

  const exportCsv = () => {
    try {
      exportRecords({
        records: withStatus,
        format: 'csv',
        filename: `employee_targets_${period.from}_${period.to}`,
        title: `Employee targets · ${period.label}`,
        fields: [
          { key: 'name', label: 'Employee' },
          { key: 'role', label: 'Role' },
          ...METRICS.flatMap(m => [
            { key: `${m.key}T`, label: `${m.label} target`, accessor: r => r.target[m.key] ?? '' },
            { key: `${m.key}A`, label: `${m.label} achieved`, accessor: r => r.achieved[m.key] },
            { key: `${m.key}P`, label: `${m.label} %`, accessor: r => r.pct[m.key] ?? '' },
          ]),
          { key: 'overall', label: 'Overall %', accessor: r => r.overall ?? '' },
          { key: 'status', label: 'Status', accessor: r => r.status || 'No target' },
        ],
      });
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const notSetUp = loadError && (loadError.status === 404 || /employee_target/i.test(`${loadError.title} ${loadError.message}`));

  return (
    // relative: keeps the hidden screen-reader labels inside the scrolling page area
    <div className="relative">
      <PageHeader
        title="Employee Targets"
        subtitle={isManager
          ? 'Set monthly targets for each employee and compare them with what was achieved.'
          : 'Your targets and how far you have got.'}
        actions={(
          <>
            <ExportButton onClick={exportCsv} />
            {isManager && <button type="button" className="btn-primary" onClick={() => openForm()} disabled={!!loadError}><Plus size={16} /> Set Target</button>}
          </>
        )}
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-[color:var(--border-subtle)] p-0.5" role="group" aria-label="Period">
            {PERIOD_TYPES.map(p => (
              <button key={p.id} type="button" aria-pressed={periodType === p.id}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md ${periodType === p.id ? 'bg-primary-50 text-brand' : 'text-gray-600 hover:bg-gray-50'}`}
                onClick={() => setPeriodType(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn-secondary btn-sm" aria-label="Previous period" onClick={() => setAnchor(a => shiftPeriod(periodType, a, -1))}><ChevronLeft size={15} /></button>
          <span className="text-sm font-bold text-gray-900 min-w-[8.5rem] text-center" aria-live="polite" data-testid="targets-period">{period.label}</span>
          <button type="button" className="btn-secondary btn-sm" aria-label="Next period" onClick={() => setAnchor(a => shiftPeriod(periodType, a, 1))}><ChevronRight size={15} /></button>
          {monthKey(anchor) !== monthKey(new Date()) && <button type="button" className="btn-secondary btn-sm" onClick={() => setAnchor(new Date())}>Today</button>}
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="targets-metric" className="text-xs text-gray-600">Charts show</label>
          <select id="targets-metric" className="form-select !w-auto text-sm" value={metricKey} onChange={e => setMetricKey(e.target.value)}>
            {METRICS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
        </div>
      </div>

      {loadError ? (
        <div className="card p-6 flex gap-3 items-start" role="alert">
          <AlertTriangle className="text-warning shrink-0" size={20} />
          <div className="text-sm">
            {notSetUp ? (
              <>
                <p className="font-semibold text-gray-900">Employee Targets is not set up in the database yet.</p>
                <p className="text-gray-600 mt-1">Run <code>supabase/employee-targets.sql</code> in the Supabase SQL Editor, then reload this page.</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-gray-900">The figures could not be loaded.</p>
                <p className="text-gray-600 mt-1">{loadError.message || loadError.title || 'Try again in a moment.'}</p>
                <button type="button" className="btn-secondary btn-sm mt-3" onClick={loadProgress}>Try again</button>
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
            <StatCard title="Revenue won" value={formatCurrency(totals.revenue.achieved)}
              subtitle={totals.revenue.target !== null ? `${pctText(totals.revenue.pct)} of ${formatCurrency(totals.revenue.target)}` : 'No revenue target'}
              icon={DollarSign} iconColor="bg-accent/10 text-accent" />
            <StatCard title="Deals won" value={formatNumber(totals.dealsWon.achieved)}
              subtitle={totals.dealsWon.target !== null ? `${pctText(totals.dealsWon.pct)} of ${formatNumber(totals.dealsWon.target)}` : 'No deals target'}
              icon={Trophy} iconColor="bg-success/10 text-success" />
            <StatCard title="Targets met" value={`${metCount} of ${targetedCount}`}
              subtitle={targetedCount ? 'People with a target this period' : 'No targets set for this period'}
              icon={Users} iconColor="bg-primary-100 text-brand" />
            <StatCard title="Average attainment" value={pctText(avgOverall)}
              subtitle={`${Math.round(share * 100)}% of the period has passed`}
              icon={Gauge} iconColor="bg-info-50 text-info-700" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-5">
            <ChartCard title={`${metric.label}: target vs achieved`} subtitle={metric.help}>
              {loading ? <p className="text-sm text-gray-500 py-10 text-center">Loading…</p> : <TargetVsAchievedChart rows={rows} metric={metric} />}
            </ChartCard>
            <ChartCard title={`${metric.label}: % of target`} subtitle="Green bars have reached their target">
              {loading ? <p className="text-sm text-gray-500 py-10 text-center">Loading…</p> : <AttainmentChart rows={rows} metric={metric} />}
            </ChartCard>
          </div>

          <ChartCard title="Target report" subtitle={`${period.label} · ${format(new Date(`${period.from}T00:00`), 'd MMM')} – ${format(new Date(`${period.to}T00:00`), 'd MMM yyyy')}`}>
            {!loading && !withStatus.length ? (
              <p className="text-sm text-gray-500 py-8 text-center">No one to show for this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="targets-table">
                  <caption className="sr-only">Targets and achieved figures per employee</caption>
                  <thead>
                    <tr className="text-left text-2xs uppercase tracking-wide text-gray-500 border-b border-gray-200">
                      <th scope="col" className="py-2 pr-3 font-semibold">Employee</th>
                      {METRICS.map(m => <th key={m.key} scope="col" className="py-2 px-2 font-semibold" title={m.help}>{m.short}</th>)}
                      <th scope="col" className="py-2 px-2 font-semibold">Overall</th>
                      <th scope="col" className="py-2 px-2 font-semibold">Status</th>
                      {isManager && <th scope="col" className="py-2 pl-2 font-semibold"><span className="sr-only">Actions</span></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {withStatus.map(r => (
                      <tr key={r.userId}>
                        <th scope="row" className="py-2.5 pr-3 text-left font-medium align-top">
                          <span className="flex items-center gap-2">
                            <MemberAvatar name={r.name} size="sm" />
                            <span>
                              <span className="block text-gray-900">{r.name}</span>
                              <span className="block text-2xs text-gray-500">{r.role}{r.isActive ? '' : ' · deactivated'}</span>
                            </span>
                          </span>
                        </th>
                        {METRICS.map(m => <MetricCell key={m.key} metric={m} row={r} />)}
                        <td className="py-2.5 px-2 align-top font-semibold text-gray-900">{pctText(r.overall)}</td>
                        <td className="py-2.5 px-2 align-top"><StatusPill status={r.status} /></td>
                        {isManager && (
                          <td className="py-2.5 pl-2 align-top text-right">
                            {periodType === 'month' && r.isActive && (
                              <button type="button" className="btn-secondary btn-sm" onClick={() => openForm(r.userId)} aria-label={`Set ${r.name}'s target`}>
                                <Pencil size={13} /> {r.hasTarget ? 'Edit' : 'Set'}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-2xs text-gray-500 mt-3">
              Deals count for the person who created them; follow-ups for the person they are assigned to. A won deal is dated by the day it was won, or its closing date if it has none.
              {periodType !== 'month' && ' Quarter and year targets add up the monthly targets.'}
              {' '}Status compares overall attainment with how much of the period has passed.
            </p>
          </ChartCard>
        </>
      )}

      <Modal
        isOpen={!!form}
        onClose={() => !saving && setForm(null)}
        title={form?.id ? 'Edit Target' : 'Set Target'}
        footer={(
          <>
            {form?.id && <button type="button" className="btn-secondary mr-auto text-danger-600" onClick={remove} disabled={saving}><Trash2 size={14} /> Remove</button>}
            <button type="button" className="btn-secondary" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
            <button type="submit" form="target-form" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save Target'}</button>
          </>
        )}
      >
        {form && (
          <form id="target-form" onSubmit={save} className="space-y-4" noValidate>
            {formError && <p className="form-error" role="alert">{formError}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="target-employee" className="form-label">Employee</label>
                <select id="target-employee" className="form-select" value={form.employeeId} onChange={e => changeFormKey({ employeeId: e.target.value })}>
                  <option value="">Choose…</option>
                  {people.map(p => <option key={p.userId} value={p.userId}>{p.fullName}{p.appRole ? ` (${p.appRole})` : ''}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="target-month" className="form-label">Month</label>
                <input id="target-month" type="month" className="form-input" value={form.month} onChange={e => changeFormKey({ month: e.target.value })} />
              </div>
            </div>
            {form.id && <p className="text-2xs text-gray-500 -mt-2">A target is already set for this month; you are editing it.</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {METRICS.map(m => (
                <div key={m.key}>
                  <label htmlFor={`target-${m.key}`} className="form-label">{m.label}{m.money ? ' (SAR)' : ''}</label>
                  <input id={`target-${m.key}`} type="number" min="0" step={m.money ? '0.01' : '1'} inputMode={m.money ? 'decimal' : 'numeric'}
                    className="form-input" value={form[m.key]} placeholder="No target"
                    onChange={e => setForm(f => ({ ...f, [m.key]: e.target.value }))} />
                  <p className="text-2xs text-gray-500 mt-1">{m.help}</p>
                </div>
              ))}
            </div>
            <p className="text-2xs text-gray-500">Leave a box empty for no target on that measure. The employee can see their own targets.</p>
          </form>
        )}
      </Modal>
    </div>
  );
}
