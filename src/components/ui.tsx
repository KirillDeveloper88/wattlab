import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../state/store';
import { useCountUp } from '../hooks';
import type { Toast } from '../types';

// ─── Иконки ───
const P = (d: string, i = 0) => <path key={i} d={d} />;
const ICONS: Record<string, React.ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  pulse: P('M22 12h-4l-3 8L9 4l-3 8H2'),
  upload: <>{P('M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 0)}{P('m17 8-5-5-5 5', 1)}{P('M12 3v12', 2)}</>,
  sliders: <>{P('M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3', 0)}{P('M1 14h6M9 8h6M17 16h6', 1)}</>,
  sun: <><circle cx="12" cy="12" r="4" />{P('M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4', 1)}</>,
  moon: P('M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'),
  zap: P('M13 2 3 14h7l-1 8 11-13h-7l1-7z'),
  bike: <><circle cx="5.5" cy="17.5" r="3.5" /><circle cx="18.5" cy="17.5" r="3.5" /><circle cx="15" cy="5" r="1" />{P('M12 17.5V14l-3-3 4-3 2 3h2', 3)}</>,
  clock: <><circle cx="12" cy="12" r="9" />{P('M12 7v5l3 2', 1)}</>,
  flame: P('M12 2s5 4.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4.5 3-6 0 2 1 3 2 3.5C12 7 12 4.5 12 2z'),
  heart: P('M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z'),
  gauge: <>{P('M3.5 15.5a9 9 0 1 1 17 0', 0)}{P('m12 13 4-4', 1)}<circle cx="12" cy="14" r="1.5" /></>,
  mountain: P('m8 3 4 8 5-5 5 15H2L8 3z'),
  route: <><circle cx="6" cy="19" r="2" /><circle cx="18" cy="5" r="2" />{P('M8 19h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16', 2)}</>,
  wind: P('M9.6 4.6A2 2 0 1 1 11 8H2m10.6 11.4A2 2 0 1 0 14 16H2m15.7-8.7A2.5 2.5 0 1 1 19.5 12H2'),
  rotate: P('M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6'),
  battery: <><rect x="2" y="7" width="16" height="10" rx="2" />{P('M22 11v2M6 11v2M10 11v2', 1)}</>,
  trend: <>{P('M22 7l-8.5 8.5-5-5L2 17', 0)}{P('M16 7h6v6', 1)}</>,
  trendDown: <>{P('M22 17l-8.5-8.5-5 5L2 7', 0)}{P('M16 17h6v-6', 1)}</>,
  percent: <>{P('M19 5 5 19', 0)}<circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" /></>,
  trash: <>{P('M3 6h18', 0)}{P('M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2', 1)}{P('M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 2)}{P('M10 11v6M14 11v6', 3)}</>,
  download: <>{P('M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 0)}{P('m7 10 5 5 5-5', 1)}{P('M12 15V3', 2)}</>,
  back: P('M19 12H5m7 7-7-7 7-7'),
  x: P('M18 6 6 18M6 6l12 12'),
  check: P('M20 6 9 17l-5-5'),
  undo: <>{P('M3 7v6h6', 0)}{P('M21 17a9 9 0 0 0-15-6.7L3 13', 1)}</>,
  search: <><circle cx="11" cy="11" r="7" />{P('m21 21-4.3-4.3', 1)}</>,
  file: <>{P('M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 0)}{P('M14 2v6h6', 1)}</>,
  alert: <>{P('M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 0)}{P('M12 9v4M12 17h.01', 1)}</>,
  info: <><circle cx="12" cy="12" r="9" />{P('M12 16v-4M12 8h.01', 1)}</>,
  calendar: <><rect x="3" y="4" width="18" height="17" rx="2" />{P('M16 2v4M8 2v4M3 10h18', 1)}</>,
  weight: <>{P('M9 6a3 3 0 1 1 6 0', 0)}{P('M6.5 6h11l2 13a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z', 1)}</>,
  waves: P('M2 8c1.5-2 3-2 4.5 0s3 2 4.5 0 3-2 4.5 0 3 2 4.5 0M2 16c1.5-2 3-2 4.5 0s3 2 4.5 0 3-2 4.5 0 3 2 4.5 0'),
  plus: P('M12 5v14M5 12h14'),
};
export function I({ n, s = 18, className }: { n: string; s?: number; className?: string }) {
  return (
    <svg className={className} width={s} height={s} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[n] ?? ICONS.info}
    </svg>
  );
}

// ─── Карточка метрики с count-up ───
export function Stat({ label, num, fmt, unit, sub, icon, tone, i = 0, big }: {
  label: string; num: number | null | undefined; fmt: (v: number) => string;
  unit?: string; sub?: string; icon: string; tone?: string; i?: number; big?: boolean;
}) {
  const animated = useCountUp(num ?? 0);
  const empty = num == null || !isFinite(num);
  return (
    <div className={`stat rise ${big ? 'stat-big' : ''}`} style={{ '--i': i } as React.CSSProperties}>
      <div className="stat-top">
        <span className={`stat-ico ${tone ? `tone-${tone}` : ''}`}><I n={icon} s={big ? 18 : 15} /></span>
        <span className="stat-label">{label}</span>
      </div>
      <div className="stat-value">
        {empty ? '—' : fmt(animated)}
        {!empty && unit && <span className="stat-unit">{unit}</span>}
      </div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

// ─── Тосты ───
function ToastItem({ t }: { t: Toast }) {
  const { actions } = useApp();
  useEffect(() => {
    const ms = t.action ? 6500 : 3800;
    const id = setTimeout(() => actions.dismissToast(t.id), ms);
    return () => clearTimeout(id);
  }, [t.id]);
  return (
    <div className={`toast toast-${t.kind}`}>
      <span className="toast-ico"><I n={t.kind === 'ok' ? 'check' : t.kind === 'err' ? 'alert' : 'info'} s={16} /></span>
      <span className="toast-msg">{t.msg}</span>
      {t.action && <button className="toast-action" onClick={() => { t.action!.run(); actions.dismissToast(t.id); }}>
        <I n="undo" s={13} />{t.action.label}
      </button>}
      <button className="toast-x" onClick={() => actions.dismissToast(t.id)} aria-label="Закрыть"><I n="x" s={13} /></button>
    </div>
  );
}
export function Toasts() {
  const { state } = useApp();
  return <div className="toasts">{state.toasts.map(t => <ToastItem key={t.id} t={t} />)}</div>;
}

// ─── Dropzone ───
export function Dropzone({ compact }: { compact?: boolean }) {
  const { actions } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  return (
    <div
      className={`dropzone rise ${drag ? 'dz-drag' : ''} ${compact ? 'dz-compact' : ''}`}
      role="button" tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') input.current?.click(); }}
      onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); e.stopPropagation(); setDrag(false); actions.importFiles(Array.from(e.dataTransfer.files)); }}
    >
      <input ref={input} type="file" accept=".fit,.csv" multiple hidden
        onChange={e => { if (e.target.files?.length) actions.importFiles(Array.from(e.target.files)); e.target.value = ''; }} />
      <div className="dz-ico"><I n="upload" s={compact ? 26 : 38} /></div>
      <div className="dz-title">{drag ? 'Отпускайте файлы!' : 'Перетащите FIT или CSV сюда'}</div>
      <div className="dz-sub">или нажмите, чтобы выбрать · несколько файлов · до 30 МБ · всё считается локально</div>
      <div className="dz-chips"><span className="chip chip-acc">.FIT</span><span className="chip chip-blue">.CSV</span></div>
    </div>
  );
}

// ─── Пустое состояние ───
export function Empty({ icon, title, sub, children }: { icon: string; title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="empty rise">
      <span className="empty-ico"><I n={icon} s={30} /></span>
      <div className="empty-title">{title}</div>
      {sub && <div className="empty-sub">{sub}</div>}
      {children}
    </div>
  );
}

// ─── Слайдер настройки ───
export function SliderRow({ label, icon, value, min, max, step = 1, unit, onChange, hint }: {
  label: string; icon: string; value: number; min: number; max: number; step?: number;
  unit: string; onChange: (v: number) => void; hint?: string;
}) {
  return (
    <div className="slider-row">
      <div className="slider-head">
        <span className="slider-label"><I n={icon} s={15} />{label}</span>
        <span className="slider-val">
          <input className="input input-num" type="number" value={value} min={min} max={max} step={step}
            onChange={e => { const v = parseFloat(e.target.value); if (isFinite(v)) onChange(Math.min(max, Math.max(min, v))); }} />
          <span className="slider-unit">{unit}</span>
        </span>
      </div>
      <input className="range" type="range" value={value} min={min} max={max} step={step}
        onChange={e => onChange(parseFloat(e.target.value))}
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} />
      {hint && <div className="slider-hint">{hint}</div>}
    </div>
  );
}

export function Seg<T extends string>({ options, value, onChange }: {
  options: { v: T; label: string; icon?: string }[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div className="seg">
      {options.map(o => (
        <button key={o.v} className={`seg-btn ${value === o.v ? 'on' : ''}`} onClick={() => onChange(o.v)}>
          {o.icon && <I n={o.icon} s={14} />}{o.label}
        </button>
      ))}
    </div>
  );
}