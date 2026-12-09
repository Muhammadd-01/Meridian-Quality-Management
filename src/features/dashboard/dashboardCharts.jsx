/**
 * Animated chart pieces for the CRM dashboard. Plain SVG/HTML (no chart
 * library) so every mark can animate on its own: bars grow from the baseline
 * in a stagger when the chart scrolls into view, glide to new heights when the
 * period changes, a sheen sweeps across them, and the hovered mark lifts while
 * the others dim. Colours are the palette's CSS variables (see the
 * "CRM dashboard" section of styles/index.css), so light and dark mode follow
 * the theme. Motion is switched off by the app's reduce-motion setting.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { TrendingUp, TrendingDown, Minus, ArrowUpRight } from 'lucide-react';
import InfoTip from '../../components/ui/InfoTip';

// ---- Hooks -------------------------------------------------------------------

const prefersReducedMotion = () =>
  (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  || (typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion'));

/** True once the element has scrolled into view (stays true). */
export function useInView(options = { threshold: 0.2 }) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === 'undefined' || prefersReducedMotion()) {
      setInView(true);
      return undefined;
    }
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        // Next frame: the zero state is painted first so the growth is visible.
        requestAnimationFrame(() => setInView(true));
        io.disconnect();
      }
    }, options);
    io.observe(el);
    return () => io.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return [ref, inView];
}

/** Animates a number from its previous value to `value` (ease-out quart). */
export function useCountUp(value, { duration = 1100, start = true } = {}) {
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    if (!start) return undefined;
    const target = Number.isFinite(value) ? value : 0;
    if (prefersReducedMotion()) {
      fromRef.current = target;
      setDisplay(target);
      return undefined;
    }
    const from = fromRef.current;
    let frame = 0;
    let t0 = null;
    const step = (ts) => {
      if (t0 === null) t0 = ts;
      const p = Math.min(1, (ts - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      const v = from + (target - from) * eased;
      fromRef.current = v;
      setDisplay(v);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, duration, start]);
  return display;
}

export function CountUp({ value, format = (v) => Math.round(v).toLocaleString('en-US'), start = true, duration }) {
  const v = useCountUp(value, { start, duration });
  return <>{format(v)}</>;
}

// ---- Helpers -----------------------------------------------------------------

/** A "nice" axis maximum and 4 evenly spaced ticks. */
export function niceScale(max, count = 4) {
  if (!max || max <= 0) return { max: 1, ticks: [0, 1] };
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || raw;
  const top = step * Math.ceil(max / step);
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return { max: top, ticks };
}

const pct = (v) => `${Math.max(0, Math.min(100, v))}%`;

/** Hover tooltip that follows the pointer inside a `relative` chart box. */
function useTooltip() {
  const boxRef = useRef(null);
  const [tip, setTip] = useState(null); // { x, y, content, flip }
  const move = (e, content) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    setTip({ x, y, content, flip: x > box.width * 0.62 });
  };
  const show = (el, content) => {
    // Keyboard focus: anchor to the mark's centre.
    const box = boxRef.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!box) return;
    const x = r.left + r.width / 2 - box.left;
    setTip({ x, y: r.top - box.top + 8, content, flip: x > box.width * 0.62 });
  };
  const hide = () => setTip(null);
  const node = tip && (
    <div
      className={`dash-tooltip${tip.flip ? ' is-flipped' : ''}`}
      style={{ left: tip.x, top: tip.y }}
      role="status"
    >
      <div className="dash-tooltip-card">{tip.content}</div>
    </div>
  );
  return { boxRef, move, show, hide, node, active: !!tip };
}

const TipRow = ({ color, label, value }) => (
  <div className="flex items-center gap-2 text-xs">
    {color && <span className="dash-swatch" style={{ background: color }} aria-hidden="true" />}
    <span className="text-gray-500">{label}</span>
    <span className="ml-auto pl-3 font-semibold text-gray-900 tabular-nums">{value}</span>
  </div>
);

// ---- Delta chip --------------------------------------------------------------

export function DeltaChip({ value, suffix = '%', points = false, positiveIsGood = true, label }) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return label ? <span className="text-xs text-gray-400">{label}</span> : null;
  }
  const flat = Math.abs(value) < 0.05;
  const up = value > 0;
  const good = flat ? null : up === positiveIsGood;
  const Icon = flat ? Minus : up ? TrendingUp : TrendingDown;
  return (
    <span className={`dash-delta ${good === null ? 'is-flat' : good ? 'is-good' : 'is-bad'}`}>
      <Icon size={12} aria-hidden="true" />
      <span className="sr-only">{flat ? 'No change' : up ? 'Up' : 'Down'} </span>
      {up && !flat ? '+' : ''}{value.toFixed(1)}{points ? ' pts' : suffix}
    </span>
  );
}

// ---- KPI tile with spark bars -------------------------------------------------

export function KpiTile({ label, value, format, icon: Icon, tone = 'teal', delta, deltaPoints, deltaLabel, sub, spark = [], info, to, index = 0 }) {
  const [ref, inView] = useInView({ threshold: 0.3 });
  const max = Math.max(...spark, 0);
  const body = (
    <>
      <span className="dash-kpi-glow" aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-gray-500 flex items-center gap-1">
          {label}
          {info && <InfoTip text={info} />}
        </p>
        {Icon && (
          <span className={`dash-kpi-icon tone-${tone}`} aria-hidden="true">
            <Icon size={18} />
          </span>
        )}
      </div>
      <p className="dash-kpi-value font-display tabular-nums">
        <CountUp value={value} format={format} start={inView} />
      </p>
      <div className="flex items-center gap-2 flex-wrap min-h-[22px]">
        <DeltaChip value={delta} points={deltaPoints} label={deltaLabel} />
        {sub && <span className="text-xs text-gray-400 truncate">{sub}</span>}
      </div>
      <div className="dash-spark" aria-hidden="true">
        {spark.map((v, i) => (
          <span
            key={i}
            className={`dash-spark-bar tone-${tone}${i === spark.length - 1 ? ' is-last' : ''}`}
            style={{
              height: inView ? `${max ? Math.max(6, (v / max) * 100) : 6}%` : '0%',
              '--delay': `${index * 90 + i * 35}ms`,
            }}
          />
        ))}
      </div>
      {to && <ArrowUpRight size={15} className="dash-kpi-arrow" aria-hidden="true" />}
    </>
  );
  const cls = `card dash-kpi dash-spot tone-${tone}${inView ? ' is-in' : ''}`;
  return to
    ? <Link ref={ref} to={to} className={cls} style={{ '--i': index }} aria-label={`${label}: open records`}>{body}</Link>
    : <div ref={ref} className={cls} style={{ '--i': index }}>{body}</div>;
}

// ---- Grouped column chart (trend) ----------------------------------------------

/**
 * Columns per time bucket, one per series, sharing one y axis.
 * data: [{ key, label, long, [series.key]: number }]
 * series: [{ key, label, color, countKey? }]
 */
export function TrendColumns({ data, series, format, height = 260, emptyText = 'No activity in this range yet.' }) {
  const [ref, inView] = useInView();
  const tip = useTooltip();
  const [hover, setHover] = useState(-1);
  const max = Math.max(0, ...data.flatMap(d => series.map(s => d[s.key] || 0)));
  const scale = niceScale(max);
  const empty = max === 0;

  const tipFor = (d) => (
    <div className="space-y-1 min-w-[170px]">
      <p className="text-xs font-semibold text-gray-800 mb-1">{d.long}</p>
      {series.map(s => (
        <TipRow key={s.key} color={s.color} label={`${s.label}${s.countKey ? ` (${d[s.countKey]})` : ''}`} value={format(d[s.key] || 0)} />
      ))}
    </div>
  );

  return (
    <div ref={ref} className={`dash-chart${inView ? ' is-in' : ''}`}>
      <div className="flex items-center gap-4 mb-3 flex-wrap" aria-hidden="true">
        {series.map(s => (
          <span key={s.key} className="flex items-center gap-1.5 text-xs text-gray-500">
            <span className="dash-swatch" style={{ background: s.color }} /> {s.label}
          </span>
        ))}
      </div>
      <div ref={tip.boxRef} className="relative" style={{ height }} onMouseLeave={() => { setHover(-1); tip.hide(); }}>
        {/* Plot area: grid with y labels, then the column groups (x labels hang below). */}
        <div className="absolute left-16 right-0 top-2 bottom-6" aria-hidden="true">
          {scale.ticks.map(t => (
            <div key={t} className={`dash-gridline${t === 0 ? ' is-base' : ''}`} style={{ bottom: `${(t / scale.max) * 100}%` }}>
              <span className="dash-axis-label">{format(t)}</span>
            </div>
          ))}
        </div>
        <div className="absolute left-16 right-0 top-2 bottom-6 flex items-stretch gap-[2px]">
          {data.map((d, i) => (
            <div
              key={d.key}
              className={`dash-col-group${hover === i ? ' is-hover' : ''}${hover !== -1 && hover !== i ? ' is-dim' : ''}`}
              onMouseMove={(e) => { setHover(i); tip.move(e, tipFor(d)); }}
              onFocus={(e) => { setHover(i); tip.show(e.currentTarget, tipFor(d)); }}
              onBlur={() => { setHover(-1); tip.hide(); }}
              tabIndex={0}
              aria-label={`${d.long}: ${series.map(s => `${s.label} ${format(d[s.key] || 0)}`).join(', ')}`}
            >
              <span className="dash-col-band" aria-hidden="true" />
              <div className="dash-col-bars">
                {series.map((s, si) => (
                  <span
                    key={s.key}
                    className="dash-col"
                    style={{
                      height: inView ? pct(((d[s.key] || 0) / scale.max) * 100) : '0%',
                      background: s.color,
                      '--delay': inView ? `${i * 45 + si * 90}ms` : '0ms',
                    }}
                  />
                ))}
              </div>
              <span className="dash-x-label">{d.label}</span>
            </div>
          ))}
        </div>
        {empty && <p className="dash-empty-overlay">{emptyText}</p>}
        {tip.node}
      </div>
      <table className="sr-only">
        <caption>Trend by period</caption>
        <thead><tr><th>Period</th>{series.map(s => <th key={s.key}>{s.label}</th>)}</tr></thead>
        <tbody>{data.map(d => <tr key={d.key}><td>{d.long}</td>{series.map(s => <td key={s.key}>{format(d[s.key] || 0)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

// ---- Pipeline stage columns ------------------------------------------------------

/** Open pipeline by stage: full bar = value, inner bar = probability-weighted value. */
export function StageColumns({ stages, format, height = 250 }) {
  const [ref, inView] = useInView();
  const tip = useTooltip();
  const [hover, setHover] = useState(-1);
  const max = Math.max(0, ...stages.map(s => s.value));
  const total = stages.reduce((s, x) => s + x.value, 0);

  const tipFor = (s) => (
    <div className="space-y-1 min-w-[180px]">
      <p className="text-xs font-semibold text-gray-800 mb-1">{s.stage}</p>
      <TipRow label="Deals" value={s.count} />
      <TipRow label="Value" value={format(s.value)} />
      <TipRow label="Weighted" value={format(s.weighted)} />
      <TipRow label="Share of pipeline" value={total ? `${((s.value / total) * 100).toFixed(1)}%` : '—'} />
    </div>
  );

  return (
    <div ref={ref} className={`dash-chart${inView ? ' is-in' : ''}`}>
      <div ref={tip.boxRef} className="relative" style={{ height }} onMouseLeave={() => { setHover(-1); tip.hide(); }}>
        <div className="absolute inset-0 flex items-stretch gap-3 sm:gap-5 pt-7 pb-12">
          {stages.map((s, i) => {
            const h = max ? (s.value / max) * 100 : 0;
            return (
              <div
                key={s.stage}
                className={`dash-stage${hover === i ? ' is-hover' : ''}${hover !== -1 && hover !== i ? ' is-dim' : ''}`}
                onMouseMove={(e) => { setHover(i); tip.move(e, tipFor(s)); }}
                onFocus={(e) => { setHover(i); tip.show(e.currentTarget, tipFor(s)); }}
                onBlur={() => { setHover(-1); tip.hide(); }}
                tabIndex={0}
                aria-label={`${s.stage}: ${s.count} deals, ${format(s.value)}`}
              >
                <span className="dash-stage-value tabular-nums" style={{ bottom: inView ? `calc(${pct(Math.max(h, 2))} + 6px)` : '6px', '--delay': `${i * 110}ms` }}>
                  {s.value ? <CountUp value={s.value} format={format} start={inView} duration={1300} /> : '—'}
                </span>
                <span
                  className="dash-stage-bar"
                  style={{ height: inView ? pct(Math.max(h, s.value ? 3 : 1.5)) : '0%', background: `var(--dash-seq-${i + 1})`, '--delay': `${i * 110}ms` }}
                >
                  <span
                    className="dash-stage-weighted"
                    style={{ height: inView && s.value ? pct((s.weighted / s.value) * 100) : '0%', '--delay': `${i * 110 + 420}ms` }}
                  />
                </span>
                <span className="dash-stage-label">
                  <span className="block text-xs font-semibold text-gray-700 truncate">{s.stage}</span>
                  <span className="block text-2xs text-gray-400">{s.count} deal{s.count === 1 ? '' : 's'}</span>
                </span>
              </div>
            );
          })}
        </div>
        {tip.node}
      </div>
      <table className="sr-only">
        <caption>Open pipeline by stage</caption>
        <thead><tr><th>Stage</th><th>Deals</th><th>Value</th><th>Weighted</th></tr></thead>
        <tbody>{stages.map(s => <tr key={s.stage}><td>{s.stage}</td><td>{s.count}</td><td>{format(s.value)}</td><td>{format(s.weighted)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

// ---- Funnel ----------------------------------------------------------------------

export function Funnel({ steps }) {
  const [ref, inView] = useInView();
  const top = steps[0]?.count || 0;
  return (
    <div ref={ref} className={`dash-funnel${inView ? ' is-in' : ''}`}>
      {steps.map((s, i) => {
        const w = top ? (s.count / top) * 100 : 0;
        const prev = i > 0 ? steps[i - 1].count : null;
        const conv = prev ? (s.count / prev) * 100 : null;
        return (
          <div key={s.status} className="dash-funnel-row" style={{ '--d': `${i * 120}ms` }}>
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <span className="text-xs font-semibold text-gray-700">{s.label}</span>
              <span className="text-xs text-gray-500 tabular-nums">
                <span className="font-semibold text-gray-900"><CountUp value={s.count} start={inView} /></span>
                {top ? <span className="ml-1.5 text-gray-400">{((s.count / top) * 100).toFixed(0)}%</span> : null}
              </span>
            </div>
            <div className="dash-funnel-track">
              <span
                className="dash-funnel-bar"
                style={{ width: inView ? pct(Math.max(w, s.count ? 2 : 0)) : '0%', background: `var(--dash-seq-${Math.min(5, i + 1)})`, '--delay': `${i * 120}ms` }}
              />
            </div>
            {conv !== null && (
              <span className="dash-funnel-conv" title={`${conv.toFixed(1)}% of the previous step`}>
                ↳ {conv.toFixed(0)}% moved on
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---- Donut -------------------------------------------------------------------------

/** data: [{ name, value, color }] in a fixed order. */
export function Donut({ data, centerLabel = 'Total', format = (v) => Math.round(v).toLocaleString('en-US'), size = 188, thickness = 22 }) {
  const [ref, inView] = useInView();
  const [hover, setHover] = useState(-1);
  const uid = useId();
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thickness) / 2 - 6;
  const c = 2 * Math.PI * r;
  const gap = data.length > 1 ? 3 : 0; // surface gap between segments (px of arc)

  const segments = useMemo(() => {
    let acc = 0;
    return data.map(d => {
      const len = total ? (d.value / total) * c : 0;
      // Mid-angle of the segment (in the rotated frame) so it can slide outward on hover.
      const mid = ((acc + len / 2) / c) * 2 * Math.PI;
      const seg = { ...d, len: Math.max(0, len - gap), offset: acc, dx: Math.cos(mid) * 5, dy: Math.sin(mid) * 5 };
      acc += len;
      return seg;
    });
  }, [data, total, c, gap]);

  // Keep the last hovered segment while the centre fades back to the total,
  // so the label does not blank out mid-transition.
  const lastRef = useRef(null);
  if (hover >= 0) lastRef.current = data[hover];
  const active = hover >= 0 ? data[hover] : null;
  const shown = active || lastRef.current;

  return (
    <div ref={ref} className={`dash-donut-wrap${inView ? ' is-in' : ''}`}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-labelledby={`${uid}-t`}>
          <title id={`${uid}-t`}>{data.map(d => `${d.name}: ${d.value}`).join(', ')}</title>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--dash-track)" strokeWidth={thickness} />
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            {segments.map((s, i) => (
              <circle
                key={s.name}
                className={`dash-donut-seg${hover === i ? ' is-hover' : ''}${hover !== -1 && hover !== i ? ' is-dim' : ''}`}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={thickness}
                strokeDasharray={`${inView ? s.len : 0} ${c}`}
                strokeDashoffset={-s.offset}
                style={{ '--delay': `${i * 140}ms`, transform: hover === i ? `translate(${s.dx}px, ${s.dy}px)` : 'none' }}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(-1)}
              />
            ))}
          </g>
        </svg>
        {/* Centre: the total counts up once; hovering crossfades to the segment (no recount). */}
        <div className={`dash-donut-center${active ? ' is-active' : ''}`} aria-hidden="true">
          <div className="dash-donut-layer is-total">
            <p className="font-display text-2xl font-extrabold text-gray-900 tabular-nums leading-none">
              <CountUp value={total} start={inView} format={format} />
            </p>
            <p className="text-2xs uppercase tracking-wider text-gray-400 mt-1">{centerLabel}</p>
          </div>
          <div className="dash-donut-layer is-segment">
            {shown && (
              <div key={shown.name} className="dash-donut-swap">
                <p className="font-display text-2xl font-extrabold text-gray-900 tabular-nums leading-none">{format(shown.value)}</p>
                <p className="text-2xs uppercase tracking-wider text-gray-400 mt-1 max-w-[96px] truncate mx-auto">{shown.name}</p>
                {total > 0 && <p className="text-xs font-semibold text-brand mt-0.5">{((shown.value / total) * 100).toFixed(1)}%</p>}
              </div>
            )}
          </div>
        </div>
      </div>
      <ul className="dash-legend">
        {data.map((d, i) => (
          <li
            key={d.name}
            className={`dash-legend-item${hover === i ? ' is-hover' : ''}${hover !== -1 && hover !== i ? ' is-dim' : ''}`}
            style={{ '--d': `${300 + i * 70}ms` }}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(-1)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(-1)}
            tabIndex={0}
          >
            <span className="dash-swatch" style={{ background: d.color }} aria-hidden="true" />
            <span className="text-xs text-gray-600 truncate">{d.name}</span>
            <span className="ml-auto text-xs font-semibold text-gray-900 tabular-nums">{format(d.value)}</span>
            <span className="w-10 text-right text-2xs text-gray-400 tabular-nums">{total ? `${((d.value / total) * 100).toFixed(0)}%` : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- Ranked horizontal bars --------------------------------------------------------

/** rows: [{ name, value, sub?, color? }] sorted by value. */
export function RankBars({ rows, format = (v) => Math.round(v).toLocaleString('en-US'), color = 'var(--dash-1)', showRank = false }) {
  const [ref, inView] = useInView();
  const max = Math.max(0, ...rows.map(r => r.value));
  return (
    <ul ref={ref} className={`dash-rank${inView ? ' is-in' : ''}`}>
      {rows.map((r, i) => (
        <li key={r.name} className="dash-rank-row" style={{ '--d': `${i * 90}ms` }}>
          <div className="flex items-center gap-2 mb-1.5 min-w-0">
            {showRank && <span className={`dash-rank-badge${i === 0 ? ' is-first' : ''}`}>{i + 1}</span>}
            <span className="text-[13px] font-medium text-gray-700 truncate">{r.name}</span>
            {r.sub && <span className="text-2xs text-gray-400 truncate hidden sm:inline">{r.sub}</span>}
            <span className="ml-auto text-xs font-semibold text-gray-900 tabular-nums shrink-0"><CountUp value={r.value} format={format} start={inView} duration={1200} /></span>
          </div>
          <div className="dash-rank-track">
            <span
              className="dash-rank-bar"
              style={{ width: inView ? pct(max ? Math.max(2, (r.value / max) * 100) : 0) : '0%', background: r.color || color, '--delay': `${i * 90}ms` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---- Semicircle gauge -------------------------------------------------------------

export function Gauge({ value, label = 'Win rate', size = 220 }) {
  const [ref, inView] = useInView();
  const has = value !== null && value !== undefined && Number.isFinite(value);
  const v = has ? Math.max(0, Math.min(100, value)) : 0;
  const stroke = 16;
  const r = size / 2 - stroke;
  const half = Math.PI * r;
  const cx = size / 2;
  const cy = size / 2;
  const arc = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const gradId = `dash-gauge-${useId().replace(/:/g, '')}`;
  // Scale ticks inside the arc; each lights up as the arc sweeps past it.
  const ticks = Array.from({ length: 11 }, (_, k) => {
    const t = k * 10;
    const a = Math.PI * (1 - t / 100);
    const major = t % 50 === 0;
    const r1 = r - stroke / 2 - 5;
    const r2 = r1 - (major ? 8 : 5);
    return { t, major, x1: cx + r1 * Math.cos(a), y1: cy - r1 * Math.sin(a), x2: cx + r2 * Math.cos(a), y2: cy - r2 * Math.sin(a) };
  });
  return (
    <div ref={ref} className={`dash-gauge${inView ? ' is-in' : ''}`} style={{ width: size }}>
      <svg width={size} height={size / 2 + stroke} viewBox={`0 0 ${size} ${size / 2 + stroke}`} role="img" aria-label={`${label}: ${has ? `${v.toFixed(1)}%` : 'no closed deals'}`}>
        <defs>
          <linearGradient id={gradId} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="var(--dash-seq-2)" />
            <stop offset="100%" stopColor="var(--dash-seq-5)" />
          </linearGradient>
        </defs>
        {ticks.map(k => (
          <line
            key={k.t}
            x1={k.x1} y1={k.y1} x2={k.x2} y2={k.y2}
            className={`dash-gauge-tick${k.major ? ' is-major' : ''}${inView && has && k.t <= v ? ' is-lit' : ''}`}
            style={{ '--delay': `${150 + (k.t / 100) * 900}ms` }}
          />
        ))}
        <path d={arc} fill="none" stroke="var(--dash-track)" strokeWidth={stroke} strokeLinecap="round" />
        <path
          d={arc}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={half}
          strokeDashoffset={inView ? half * (1 - v / 100) : half}
          className="dash-gauge-arc"
        />
        {has && (
          // The knob rides the arc: rotate a point at the left end around the centre.
          <g className="dash-gauge-needle" style={{ transform: `rotate(${inView ? v * 1.8 : 0}deg)`, transformOrigin: `${cx}px ${cy}px` }}>
            <circle cx={cx - r} cy={cy} r={7} className="dash-gauge-halo" />
            <circle cx={cx - r} cy={cy} r={7} className="dash-gauge-knob" />
          </g>
        )}
      </svg>
      <div className="dash-gauge-center">
        <p className="font-display text-[34px] font-extrabold text-gray-900 tabular-nums leading-none">
          {has ? <CountUp value={v} start={inView} format={(x) => `${x.toFixed(1)}%`} /> : '—'}
        </p>
        <p className="text-2xs uppercase tracking-wider text-gray-400 mt-1">{label}</p>
      </div>
    </div>
  );
}

// ---- Panel ------------------------------------------------------------------------

export function Panel({ title, subtitle, info, action, children, className = '', bodyClassName = '' }) {
  return (
    <section className={`card dash-panel dash-spot ${className}`}>
      <header className="card-header gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-gray-800 flex items-center gap-1">
            {title}
            {info && <InfoTip text={info} />}
          </h2>
          {subtitle && <p className="text-xs text-gray-400 mt-0.5 truncate">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className={`card-body ${bodyClassName}`}>{children}</div>
    </section>
  );
}
