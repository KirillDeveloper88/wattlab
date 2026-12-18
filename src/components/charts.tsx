import React, { useMemo, useState, useRef } from 'react';
import type { Analysis, Athlete, PmcPoint, SeriesKey, WeekAgg, ZoneStat, LapInfo } from '../types';
import { useSize } from '../hooks';
import { fmtDur, fmtDurShort, fmtDate, f0, f1, clamp, arrMaxOf, arrMinOf } from '../lib/format';
import { zoneBounds } from '../lib/metrics';
import { I } from './ui';

const M = { l: 48, r: 14, t: 14, b: 26 };

function niceTicks(min: number, max: number, n = 5): number[] {
  const span = max - min;
  if (span <= 0 || !isFinite(span)) return [min];
  let step = 10 ** Math.floor(Math.log10(span / n));
  const err = span / n / step;
  step *= err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}
const linePath = (pts: [number, number][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
const areaPath = (pts: [number, number][], y0: number) =>
  pts.length ? `${linePath(pts)}L${pts[pts.length - 1][0].toFixed(1)},${y0.toFixed(1)}L${pts[0][0].toFixed(1)},${y0.toFixed(1)}Z` : '';

function decimate(v: number[], W: number, spikes: boolean): [number, number][] {
  const n = v.length, buckets = Math.max(60, Math.floor(W / 2)), per = n / buckets;
  const pts: [number, number][] = [];
  for (let b = 0; b < buckets; b++) {
    const i0 = Math.floor(b * per), i1 = Math.min(n, Math.floor((b + 1) * per));
    if (i1 <= i0) continue;
    let mn = Infinity, mx = -Infinity, sum = 0, c = 0, iMn = i0, iMx = i0;
    for (let i = i0; i < i1; i++) {
      const x = v[i];
      if (!isFinite(x)) continue;
      c++; sum += x;
      if (x < mn) { mn = x; iMn = i; }
      if (x > mx) { mx = x; iMx = i; }
    }
    if (!c) continue;
    if (spikes && mx - mn > 1e-9) {
      if (iMn <= iMx) pts.push([iMn, mn], [iMx, mx]);
      else pts.push([iMx, mx], [iMn, mn]);
    } else pts.push([(i0 + i1 - 1) / 2, sum / c]);
  }
  return pts;
}
function rollingView(v: number[], w: number): number[] {
  if (w <= 1) return v;
  const n = v.length, out = Array(n).fill(NaN);
  let sum = 0, cnt = 0;
  for (let i = 0; i < n; i++) {
    if (isFinite(v[i])) { sum += v[i]; cnt++; }
    if (i >= w && isFinite(v[i - w])) { sum -= v[i - w]; cnt--; }
    if (i >= w - 1 && cnt === w) out[i] = sum / w;
  }
  return out;
}

interface TipRow { color: string; label: string; value: string; }
function Tip({ x, y, w, title, rows }: { x: number; y: number; w: number; title: string; rows: TipRow[] }) {
  const left = clamp(x + 14, 4, Math.max(4, w - 178));
  return (
    <div className="chart-tip" style={{ left, top: 10 }}>
      <div className="tip-title">{title}</div>
      {rows.map((r, i) => (
        <div className="tip-row" key={i}>
          <span className="tip-dot" style={{ background: r.color }} />
          <span className="tip-label">{r.label}</span>
          <span className="tip-val">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Главный график потоков с кроссхэйром и выделением диапазона ───
export function TimeSeriesChart({ an, athlete, series, smooth, zonesOn, sel, onSel, laps }: {
  an: Analysis; athlete: Athlete; series: Set<SeriesKey>; smooth: number; zonesOn: boolean;
  sel: [number, number] | null; onSel: (r: [number, number] | null) => void; laps: LapInfo[];
}) {
  const [ref, { w, h }] = useSize();
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const downRef = useRef<number | null>(null);
  const u = an.u, n = u.n;
  const pw = Math.max(10, w - M.l - M.r), ph = Math.max(10, h - M.t - M.b);

  const defs = useMemo(() => {
    const maxP = Math.max(an.maxPower ?? 0, athlete.ftp * 1.55, 100);
    const hrV = u.hr.filter(isFinite);
    const cadV = u.cadence.filter(isFinite);
    const spdV = u.speed.filter(isFinite).map(v => v * 3.6);
    const altV = u.alt.filter(isFinite);
    const all: { key: SeriesKey; label: string; unit: string; color: string; vals: number[]; dom: [number, number]; fmt: (v: number) => string; area?: boolean }[] = [
      { key: 'power', label: 'Мощность', unit: 'Вт', color: 'var(--c-power)', vals: rollingView(u.power, smooth), dom: [0, maxP * 1.08], fmt: v => `${Math.round(v)} Вт`, area: true },
      { key: 'hr', label: 'ЧСС', unit: 'уд/мин', color: 'var(--c-hr)', vals: u.hr, dom: [Math.max(30, (arrMinOf(hrV) ?? 60) - 8), (arrMaxOf(hrV) ?? 180) + 6], fmt: v => `${Math.round(v)} уд/мин` },
      { key: 'cadence', label: 'Каденс', unit: 'об/мин', color: 'var(--c-cad)', vals: u.cadence, dom: [0, (arrMaxOf(cadV) ?? 110) + 12], fmt: v => `${Math.round(v)} об/мин` },
      { key: 'speed', label: 'Скорость', unit: 'км/ч', color: 'var(--c-speed)', vals: u.speed.map(v => v * 3.6), dom: [0, (arrMaxOf(spdV) ?? 40) + 5], fmt: v => `${f1(v)} км/ч` },
      { key: 'alt', label: 'Высота', unit: 'м', color: 'var(--c-alt)', vals: u.alt, dom: altV.length ? [(arrMinOf(altV) ?? 0) - 8, (arrMaxOf(altV) ?? 100) + 8] : [0, 100], fmt: v => `${Math.round(v)} м`, area: true },
      { key: 'wbal', label: "W'bal", unit: 'кДж', color: 'var(--c-wbal)', vals: an.wbal.map(v => v / 1000), dom: [0, athlete.wPrime * 1.05], fmt: v => `${f1(v)} кДж` },
    ];
    return all.filter(d => series.has(d.key));
  }, [u, an.wbal, series, smooth, athlete, an.maxPower]);

  const xs = (i: number) => M.l + (n > 1 ? (i / (n - 1)) * pw : 0);
  const xInv = (px: number) => clamp(Math.round(((px - M.l) / pw) * (n - 1)), 0, n - 1);
  const ysOf = (dom: [number, number]) => (v: number) => M.t + ph - ((v - dom[0]) / (dom[1] - dom[0] || 1)) * ph;

  const paths = useMemo(() => defs.map(d => {
    const ys = ysOf(d.dom);
    const pts = decimate(d.vals, pw, d.key === 'power' && smooth === 1).map(([i, v]) => [xs(i), ys(v)] as [number, number]);
    return { d, line: linePath(pts), area: d.area ? areaPath(pts, M.t + ph) : '' };
  }), [defs, pw, ph, n, smooth]);

  if (n < 2) return <div ref={ref} className="chart-wrap"><div className="chart-empty">Нет данных потоков</div></div>;
  if (!defs.length) return <div ref={ref} className="chart-wrap"><div className="chart-empty">Включите хотя бы один поток</div></div>;

  const primary = defs[0];
  const yTicks = niceTicks(primary.dom[0], primary.dom[1], 5);
  const tStep = [60, 120, 300, 600, 900, 1200, 1800, 3600].find(s => n / s <= 7) ?? 3600;
  const xTicks: number[] = [];
  for (let t = 0; t <= n - 1; t += tStep) xTicks.push(t);

  const idxFromEvent = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return xInv(e.clientX - r.left);
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const i = idxFromEvent(e);
    setHover(i);
    if (downRef.current != null) setDrag([downRef.current, i]);
  };
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const i = idxFromEvent(e);
    downRef.current = i;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onUp = () => {
    if (drag && Math.abs(drag[1] - drag[0]) >= 5) onSel([Math.min(...drag), Math.max(...drag)]);
    downRef.current = null;
    setDrag(null);
  };
  const activeRange = drag ? [Math.min(...drag), Math.max(...drag)] as [number, number] : sel;
  const zb = zoneBounds(athlete.ftp);
  const ysP = ysOf(defs.find(d => d.key === 'power')?.dom ?? [0, athlete.ftp * 1.6]);
  const hoverVals: TipRow[] = hover != null ? defs.map(d => ({
    color: d.color, label: d.label,
    value: isFinite(d.vals[hover]) ? d.fmt(d.vals[hover]) : '—',
  })) : [];

  return (
    <div ref={ref} className="chart-wrap">
      {w > 40 && (
        <svg width={w} height={h} className="ts-svg"
          onPointerMove={onMove} onPointerLeave={() => { setHover(null); }}
          onPointerDown={onDown} onPointerUp={onUp} onDoubleClick={() => onSel(null)}>
          <defs>
            {paths.map(({ d }) => (
              <linearGradient key={d.key} id={`g-${d.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: d.color, stopOpacity: 0.32 }} />
                <stop offset="1" style={{ stopColor: d.color, stopOpacity: 0.02 }} />
              </linearGradient>
            ))}
          </defs>
          {zonesOn && series.has('power') && zb.slice(0, 7).map((lo, zi) => {
            const hi = Math.min(zb[zi + 1], primary.key === 'power' ? primary.dom[1] : zb[zi + 1]);
            const y1 = ysP(hi), y0 = ysP(Math.min(lo, hi));
            if (!(y0 > y1) || y1 > M.t + ph) return null;
            const top = Math.max(M.t, y1), hh = Math.min(M.t + ph, y0) - top;
            if (hh < 2) return null;
            return (
              <g key={zi}>
                <rect x={M.l} y={top} width={pw} height={hh} fill={`var(--z${zi + 1})`} opacity="0.07" />
                {hh > 13 && <text x={M.l + pw - 5} y={top + 11} textAnchor="end" fontSize="9" fill={`var(--z${zi + 1})`} opacity="0.9" className="mono">Z{zi + 1}</text>}
              </g>
            );
          })}
          {yTicks.map(t => {
            const y = ysOf(primary.dom)(t);
            return (
              <g key={t}>
                <line x1={M.l} x2={M.l + pw} y1={y} y2={y} stroke="var(--line)" opacity="0.55" />
                <text x={M.l - 7} y={y + 3} textAnchor="end" fontSize="10" fill="var(--tx2)" className="mono">{f0(t)}</text>
              </g>
            );
          })}
          {xTicks.map(t => (
            <text key={t} x={xs(t)} y={h - 8} textAnchor="middle" fontSize="10" fill="var(--tx2)" className="mono">{fmtDur(t)}</text>
          ))}
          <text x={M.l - 34} y={M.t - 3} fontSize="9" fill="var(--tx2)" className="mono">{primary.unit}</text>
          {paths.map(({ d, area }, i) => area ? <path key={`a${d.key}`} d={area} fill={`url(#g-${d.key})`} className="chart-area" style={{ animationDelay: `${i * 90}ms` }} /> : null)}
          {laps.length > 1 && laps.length <= 60 && laps.slice(1).map((l, i) => l.start < n && (
            <line key={i} x1={xs(l.start)} x2={xs(l.start)} y1={M.t} y2={M.t + ph} stroke="var(--line2)" strokeDasharray="3 5" opacity="0.8" />
          ))}
          {paths.map(({ d, line }, i) => (
            <path key={`${d.key}-${smooth}-${n}`} d={line} fill="none" stroke={d.color} strokeWidth={d.key === 'power' ? 1.8 : 1.5}
              className="chart-line draw" pathLength={1} strokeDasharray="1" style={{ animationDelay: `${i * 110}ms` }} />
          ))}
          {activeRange && (
            <g>
              <rect x={xs(activeRange[0])} y={M.t} width={Math.max(1, xs(activeRange[1]) - xs(activeRange[0]))} height={ph}
                fill="var(--sel)" stroke="var(--acc)" strokeOpacity="0.6" strokeDasharray="4 3" />
            </g>
          )}
          {hover != null && !drag && (
            <g>
              <line x1={xs(hover)} x2={xs(hover)} y1={M.t} y2={M.t + ph} stroke="var(--tx1)" opacity="0.5" />
              {defs.map(d => isFinite(d.vals[hover]) && (
                <circle key={d.key} cx={xs(hover)} cy={ysOf(d.dom)(d.vals[hover])} r="3.4" fill={d.color} stroke="var(--bg2)" strokeWidth="1.5" />
              ))}
            </g>
          )}
        </svg>
      )}
      {hover != null && !drag && <Tip x={xs(hover)} y={0} w={w} title={fmtDur(hover)} rows={hoverVals} />}
      <div className="chart-hint mono">выделите участок мышью — метрики пересчитаются · двойной клик — сброс</div>
    </div>
  );
}

// ─── Зоны ───
export function ZoneBars({ zones, emptyText, unit = 'Вт' }: { zones: ZoneStat[]; emptyText?: string; unit?: string }) {
  const total = zones.reduce((s, z) => s + z.seconds, 0);
  if (!total) return <div className="chart-empty">{emptyText ?? 'Нет данных'}</div>;
  return (
    <div className="zones">
      <div className="zone-ribbon">
        {zones.filter(z => z.pct > 0.4).map(z => (
          <div key={z.zone} className="zone-seg" style={{ width: `${z.pct}%`, background: z.color }} title={`Z${z.zone} · ${fmtDur(z.seconds)}`} />
        ))}
      </div>
      {zones.map((z, i) => (
        <div className="zone-row" key={z.zone} style={{ '--i': i } as React.CSSProperties}>
          <span className="zone-badge mono" style={{ color: z.color, borderColor: z.color }}>Z{z.zone}</span>
          <span className="zone-name">{z.name}<span className="zone-range mono">{z.to != null ? `${z.from}–${z.to}` : `${z.from}+`} {unit}</span></span>
          <span className="zone-bar"><span className="zone-fill" style={{ width: `${z.pct}%`, background: z.color }} /></span>
          <span className="zone-time mono">{fmtDur(z.seconds)}</span>
          <span className="zone-pct mono">{f1(z.pct)}%</span>
        </div>
      ))}
      <div className="zone-total mono">Всего: {fmtDur(total)}</div>
    </div>
  );
}

// ─── Кривая мощности ───
export function PowerCurve({ an, athlete }: { an: Analysis; athlete: Athlete }) {
  const [ref, { w, h }] = useSize();
  const [perKg, setPerKg] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const mmp = an.mmp;
  const pw = Math.max(10, w - M.l - M.r), ph = Math.max(10, h - M.t - M.b);
  if (!an.hasPower || mmp.length < 2) return <div ref={ref} className="chart-wrap"><div className="chart-empty">Нет данных мощности</div></div>;
  const div = perKg ? athlete.weight : 1;
  const vals = mmp.map(m => m.w / div);
  const maxT = mmp[mmp.length - 1].t;
  const yMin = (arrMinOf(vals) ?? 0) * 0.9, yMax = Math.max(arrMaxOf(vals) ?? 0, athlete.ftp / div) * 1.06;
  const xs = (t: number) => M.l + (Math.log(Math.max(1, t)) / Math.log(maxT)) * pw;
  const ys = (v: number) => M.t + ph - ((v - yMin) / (yMax - yMin || 1)) * ph;
  const pts = mmp.map((m, i) => [xs(m.t), ys(vals[i])] as [number, number]);
  const xTicks = [1, 5, 15, 30, 60, 300, 600, 1200, 1800, 3600].filter(t => t <= maxT);
  const yTicks = niceTicks(yMin, yMax, 4);
  const bests = an.bests;
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    let bi = 0, bd = Infinity;
    pts.forEach((p, i) => { const d = Math.abs(p[0] - px); if (d < bd) { bd = d; bi = i; } });
    setHover(bi);
  };
  return (
    <div ref={ref} className="chart-wrap">
      <button className={`unit-toggle mono ${perKg ? 'on' : ''}`} onClick={() => setPerKg(v => !v)}>{perKg ? 'Вт/кг' : 'Вт'}</button>
      {w > 40 && (
        <svg width={w} height={h} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <defs>
            <linearGradient id="g-mmp" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--c-power)', stopOpacity: 0.3 }} />
              <stop offset="1" style={{ stopColor: 'var(--c-power)', stopOpacity: 0.02 }} />
            </linearGradient>
          </defs>
          {yTicks.map(t => (
            <g key={t}>
              <line x1={M.l} x2={M.l + pw} y1={ys(t)} y2={ys(t)} stroke="var(--line)" opacity="0.55" />
              <text x={M.l - 7} y={ys(t) + 3} textAnchor="end" fontSize="10" fill="var(--tx2)" className="mono">{f1(t)}</text>
            </g>
          ))}
          {xTicks.map(t => <text key={t} x={xs(t)} y={h - 8} textAnchor="middle" fontSize="10" fill="var(--tx2)" className="mono">{fmtDurShort(t)}</text>)}
          <path d={areaPath(pts, M.t + ph)} fill="url(#g-mmp)" className="chart-area" />
          <line x1={M.l} x2={M.l + pw} y1={ys(athlete.ftp / div)} y2={ys(athlete.ftp / div)} stroke="var(--tx2)" strokeDasharray="5 4" />
          <text x={M.l + pw - 4} y={ys(athlete.ftp / div) - 4} textAnchor="end" fontSize="9" fill="var(--tx2)" className="mono">FTP {f0(athlete.ftp / div)}</text>
          <path d={linePath(pts)} fill="none" stroke="var(--c-power)" strokeWidth="2" className="chart-line draw" pathLength={1} strokeDasharray="1" />
          {bests.map(b => (
            <g key={b.t}>
              <circle cx={xs(b.t)} cy={ys(b.w / div)} r="3.5" fill="var(--c-power)" stroke="var(--bg2)" strokeWidth="1.5" />
              <text x={xs(b.t)} y={ys(b.w / div) - 9} textAnchor="middle" fontSize="9.5" fill="var(--tx1)" className="mono">{fmtDurShort(b.t)} · {f0(b.w / div)}</text>
            </g>
          ))}
          {hover != null && <circle cx={pts[hover][0]} cy={pts[hover][1]} r="4.5" fill="none" stroke="var(--tx0)" strokeWidth="1.5" />}
        </svg>
      )}
      {hover != null && (
        <Tip x={pts[hover][0]} y={0} w={w} title={fmtDur(mmp[hover].t)} rows={[
          { color: 'var(--c-power)', label: 'Макс. средняя', value: `${f0(mmp[hover].w)} Вт` },
          { color: 'var(--c-speed)', label: 'Отн. мощность', value: `${f1(mmp[hover].w / athlete.weight)} Вт/кг` },
        ]} />
      )}
    </div>
  );
}

// ─── PMC: CTL / ATL / TSB + дневной TSS ───
export function PmcChart({ pmc }: { pmc: PmcPoint[] }) {
  const [ref, { w, h }] = useSize();
  const [on, setOn] = useState({ ctl: true, atl: true, tsb: true, tss: true });
  const [hover, setHover] = useState<number | null>(null);
  const pw = Math.max(10, w - M.l - M.r - 30), ph = Math.max(10, h - M.t - M.b);
  const n = pmc.length;
  if (n < 2) return <div ref={ref} className="chart-wrap"><div className="chart-empty">Нет истории</div></div>;
  const leftMax = Math.max(20, ...pmc.map(p => Math.max(p.ctl, p.atl))) * 1.15;
  const tsbMax = Math.max(12, ...pmc.map(p => Math.abs(p.tsb))) * 1.25;
  const tssMax = Math.max(120, ...pmc.map(p => p.tss));
  const xs = (i: number) => M.l + (i / (n - 1)) * pw;
  const ysL = (v: number) => M.t + ph - (v / leftMax) * ph;
  const ysR = (v: number) => M.t + ph / 2 - (v / tsbMax) * (ph / 2);
  const ctlPts = pmc.map((p, i) => [xs(i), ysL(p.ctl)] as [number, number]);
  const atlPts = pmc.map((p, i) => [xs(i), ysL(p.atl)] as [number, number]);
  const tsbPos = pmc.map((p, i) => [xs(i), ysR(Math.max(0, p.tsb))] as [number, number]);
  const tsbNeg = pmc.map((p, i) => [xs(i), ysR(Math.min(0, p.tsb))] as [number, number]);
  const y0 = ysR(0);
  const barW = Math.max(1.5, (pw / n) * 0.55);
  const xTicks = niceTicks(0, n - 1, 6).map(Math.round);
  const legend: { k: keyof typeof on; label: string; color: string }[] = [
    { k: 'ctl', label: 'CTL · фитнес', color: 'var(--c-ctl)' },
    { k: 'atl', label: 'ATL · усталость', color: 'var(--c-atl)' },
    { k: 'tsb', label: 'TSB · форма', color: 'var(--c-tsbP)' },
    { k: 'tss', label: 'TSS дня', color: 'var(--c-power)' },
  ];
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(clamp(Math.round(((e.clientX - r.left - M.l) / pw) * (n - 1)), 0, n - 1));
  };
  return (
    <div className="pmc">
      <div className="pmc-legend">
        {legend.map(l => (
          <button key={l.k} className={`legend-chip ${on[l.k] ? '' : 'off'}`} onClick={() => setOn(o => ({ ...o, [l.k]: !o[l.k] }))}>
            <span className="tip-dot" style={{ background: l.color }} />{l.label}
          </button>
        ))}
        <span className="pmc-note mono">τ CTL 42д · ATL 7д</span>
      </div>
      <div ref={ref} className="chart-wrap">
        {w > 40 && (
          <svg width={w} height={h} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
            {niceTicks(0, leftMax, 4).map(t => (
              <g key={t}>
                <line x1={M.l} x2={M.l + pw} y1={ysL(t)} y2={ysL(t)} stroke="var(--line)" opacity="0.5" />
                <text x={M.l - 7} y={ysL(t) + 3} textAnchor="end" fontSize="10" fill="var(--tx2)" className="mono">{f0(t)}</text>
              </g>
            ))}
            {[-tsbMax / 1.25, 0, tsbMax / 1.25].map((t, i) => (
              <text key={i} x={M.l + pw + 8} y={ysR(t) + 3} fontSize="9" fill={t > 0 ? 'var(--c-tsbP)' : t < 0 ? 'var(--c-tsbN)' : 'var(--tx2)'} className="mono">{f0(t)}</text>
            ))}
            {xTicks.map(i => i < n && <text key={i} x={xs(i)} y={h - 8} textAnchor="middle" fontSize="10" fill="var(--tx2)" className="mono">{fmtDate(pmc[i].day)}</text>)}
            {on.tss && pmc.map((p, i) => p.tss > 0 && (
              <rect key={i} x={xs(i) - barW / 2} y={M.t + ph - (p.tss / tssMax) * ph * 0.24}
                width={barW} height={(p.tss / tssMax) * ph * 0.24} rx="1"
                fill="var(--c-power)" opacity={hover === i ? 0.95 : 0.45} className="pmc-bar" />
            ))}
            {on.tsb && <path d={areaPath(tsbPos, y0)} fill="var(--c-tsbP)" opacity="0.16" className="chart-area" />}
            {on.tsb && <path d={areaPath(tsbNeg, y0)} fill="var(--c-tsbN)" opacity="0.16" className="chart-area" />}
            {on.tsb && <line x1={M.l} x2={M.l + pw} y1={y0} y2={y0} stroke="var(--line2)" strokeDasharray="2 4" />}
            {on.ctl && <path d={areaPath(ctlPts, M.t + ph)} fill="var(--c-ctl)" opacity="0.08" className="chart-area" />}
            {on.ctl && <path d={linePath(ctlPts)} fill="none" stroke="var(--c-ctl)" strokeWidth="2.4" className="chart-line draw" pathLength={1} strokeDasharray="1" />}
            {on.atl && <path d={linePath(atlPts)} fill="none" stroke="var(--c-atl)" strokeWidth="1.8" className="chart-line draw" pathLength={1} strokeDasharray="1" style={{ animationDelay: '150ms' }} />}
            <line x1={xs(n - 1)} x2={xs(n - 1)} y1={M.t} y2={M.t + ph} stroke="var(--acc)" strokeDasharray="3 4" opacity="0.7" />
            {hover != null && (
              <g>
                <line x1={xs(hover)} x2={xs(hover)} y1={M.t} y2={M.t + ph} stroke="var(--tx1)" opacity="0.5" />
                {on.ctl && <circle cx={xs(hover)} cy={ysL(pmc[hover].ctl)} r="3.4" fill="var(--c-ctl)" stroke="var(--bg2)" strokeWidth="1.5" />}
                {on.atl && <circle cx={xs(hover)} cy={ysL(pmc[hover].atl)} r="3.4" fill="var(--c-atl)" stroke="var(--bg2)" strokeWidth="1.5" />}
              </g>
            )}
          </svg>
        )}
        {hover != null && (
          <Tip x={xs(hover)} y={0} w={w} title={fmtDate(pmc[hover].day)} rows={[
            { color: 'var(--c-power)', label: 'TSS', value: f0(pmc[hover].tss) },
            { color: 'var(--c-ctl)', label: 'CTL', value: f1(pmc[hover].ctl) },
            { color: 'var(--c-atl)', label: 'ATL', value: f1(pmc[hover].atl) },
            { color: pmc[hover].tsb >= 0 ? 'var(--c-tsbP)' : 'var(--c-tsbN)', label: 'TSB', value: f1(pmc[hover].tsb) },
          ]} />
        )}
      </div>
    </div>
  );
}

// ─── Спарклайн и недельные столбцы ───
export function Sparkline({ values, color, w = 110, h = 32 }: { values: number[]; color: string; w?: number; h?: number }) {
  if (values.length < 2) return null;
  const mn = arrMinOf(values) ?? 0, mx = arrMaxOf(values) ?? 1;
  const pts = values.map((v, i) => [2 + (i / (values.length - 1)) * (w - 4), h - 3 - ((v - mn) / (mx - mn || 1)) * (h - 8)] as [number, number]);
  return (
    <svg width={w} height={h} className="spark">
      <path d={areaPath(pts, h - 1)} fill={color} opacity="0.12" />
      <path d={linePath(pts)} fill="none" stroke={color} strokeWidth="1.6" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.4" fill={color} />
    </svg>
  );
}

export function WeekBars({ weeks }: { weeks: WeekAgg[] }) {
  const mx = Math.max(1, ...weeks.map(w => w.tss));
  return (
    <div className="week-bars">
      {weeks.map((wk, i) => (
        <div className={`week-col ${i === weeks.length - 1 ? 'cur' : ''}`} key={wk.monday}>
          <div className="week-val mono">{f0(wk.tss)}</div>
          <div className="week-track">
            <div className="week-bar" style={{ height: `${Math.max(3, (wk.tss / mx) * 100)}%`, animationDelay: `${i * 60}ms` }} />
          </div>
          <div className="week-label mono">{wk.label}</div>
          <div className="week-sub mono">{Math.round(wk.sec / 360) / 10}ч</div>
        </div>
      ))}
    </div>
  );
}

export function SeriesChip({ k, label, color, on, onClick }: { k: string; label: string; color: string; on: boolean; onClick: () => void }) {
  return (
    <button className={`series-chip ${on ? '' : 'off'}`} onClick={onClick} data-k={k}>
      <span className="tip-dot" style={{ background: color }} />{label}
    </button>
  );
}

export const chartIcons = I;