import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { PmcChart, ZoneBars, WeekBars, Sparkline } from '../components/charts';
import { Empty, I } from '../components/ui';
import { weekly } from '../lib/metrics';
import { fmtDur, fmtDate, fmtTime, f0, f1, sign1, dayStart, DAY, sportLabel } from '../lib/format';
import type { Activity, Analysis } from '../types';

const tsbStatus = (tsb: number) =>
  tsb >= 8 ? { label: 'Свежий', cls: 'ok' } :
  tsb >= -8 ? { label: 'Баланс', cls: 'info' } :
  tsb >= -25 ? { label: 'Нагрузка', cls: 'warn' } : { label: 'Перегруз', cls: 'bad' };

const tssTone = (tss: number | null) => tss == null ? '' : tss < 150 ? 'ok' : tss < 300 ? 'warn' : 'bad';

export default function Dashboard() {
  const { state, analyses, pmc, actions, athlete } = useApp();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'date' | 'tss' | 'np' | 'dur'>('date');
  const [filter, setFilter] = useState<'all' | 'demo' | 'fit' | 'csv'>('all');
  const [checked, setChecked] = useState<Set<string>>(new Set());

  // Выделение не должно переживать смену фильтра/поиска: иначе «Удалить»
  // заденет тренировки, которых пользователь уже не видит.
  useEffect(() => { setChecked(new Set()); }, [filter, q]);

  const items = useMemo(() => state.activities.map(a => ({ a, an: analyses.get(a.id)! })).filter(x => x.an), [state.activities, analyses]);
  const last = pmc[pmc.length - 1];
  const prev = pmc[Math.max(0, pmc.length - 8)];
  const weekStart = dayStart(Date.now()) - 6 * DAY;
  const weekItems = items.filter(x => x.a.start >= weekStart);
  const weekTss = weekItems.reduce((s, x) => s + (x.an.tss ?? 0), 0);
  const weekSec = weekItems.reduce((s, x) => s + x.an.timer, 0);
  const weekZones = useMemo(() => {
    const zs = weekItems.filter(x => x.an.hasPower);
    if (!zs.length) return null;
    const totals = zs[0].an.zones.map((z, i) => ({ ...z, seconds: zs.reduce((s, x) => s + x.an.zones[i].seconds, 0) }));
    const total = totals.reduce((s, z) => s + z.seconds, 0);
    return totals.map(z => ({ ...z, pct: total ? z.seconds / total * 100 : 0 }));
  }, [weekItems]);
  const weeks = useMemo(() => weekly(items.map(x => ({ start: x.a.start, tss: x.an.tss ?? 0, sec: x.an.timer }))), [items]);
  const dailyTss = pmc.slice(-14).map(p => p.tss);

  const filtered = useMemo(() => {
    let r = items;
    if (filter !== 'all') r = r.filter(x => x.a.source === filter);
    if (q.trim()) { const s = q.trim().toLowerCase(); r = r.filter(x => x.a.name.toLowerCase().includes(s) || (x.a.device ?? '').toLowerCase().includes(s)); }
    const by = { date: (x: { a: Activity }) => x.a.start, tss: (x: { an: Analysis }) => x.an.tss ?? -1, np: (x: { an: Analysis }) => x.an.np ?? -1, dur: (x: { an: Analysis }) => x.an.timer }[sort];
    return [...r].sort((a, b) => (by(b) as number) - (by(a) as number));
  }, [items, q, sort, filter]);

  const allChecked = filtered.length > 0 && filtered.every(x => checked.has(x.a.id));
  const toggleAll = () => setChecked(allChecked ? new Set() : new Set(filtered.map(x => x.a.id)));
  const toggle = (id: string) => setChecked(c => { const n = new Set(c); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const st = tsbStatus(last.tsb);

  if (!items.length) return (
    <Empty icon="pulse" title="Пока нет тренировок" sub="Импортируйте FIT/CSV или включите демо-историю в настройках">
      <button className="btn btn-primary" onClick={() => actions.nav('import')}><I n="upload" s={15} />Импортировать файлы</button>
    </Empty>
  );

  return (
    <>
      <div className="grid-kpi">
        <div className="card kpi rise" style={{ '--i': 0 } as React.CSSProperties}>
          <div className="kpi-head"><span className="stat-ico tone-blue"><I n="trend" s={16} /></span>CTL · Фитнес</div>
          <div className="kpi-val mono">{f1(last.ctl)}</div>
          <div className="kpi-foot"><span className={`delta ${last.ctl - prev.ctl >= 0 ? 'up' : 'down'}`}>{sign1(last.ctl - prev.ctl)} за 7д</span><Sparkline values={pmc.slice(-30).map(p => p.ctl)} color="var(--c-ctl)" /></div>
        </div>
        <div className="card kpi rise" style={{ '--i': 1 } as React.CSSProperties}>
          <div className="kpi-head"><span className="stat-ico tone-pink"><I n="flame" s={16} /></span>ATL · Усталость</div>
          <div className="kpi-val mono">{f1(last.atl)}</div>
          <div className="kpi-foot"><span className={`delta ${last.atl - prev.atl >= 0 ? 'down' : 'up'}`}>{sign1(last.atl - prev.atl)} за 7д</span><Sparkline values={pmc.slice(-30).map(p => p.atl)} color="var(--c-atl)" /></div>
        </div>
        <div className="card kpi rise" style={{ '--i': 2 } as React.CSSProperties}>
          <div className="kpi-head"><span className={`stat-ico tone-${st.cls === 'info' ? 'blue' : st.cls === 'ok' ? 'ok' : st.cls === 'warn' ? 'warn' : 'bad'}`}><I n="gauge" s={16} /></span>TSB · Форма</div>
          <div className="kpi-val mono">{sign1(last.tsb)}</div>
          <div className="kpi-foot"><span className={`chip chip-${st.cls}`}>{st.label}</span><Sparkline values={pmc.slice(-30).map(p => p.tsb)} color={last.tsb >= 0 ? 'var(--c-tsbP)' : 'var(--c-tsbN)'} /></div>
        </div>
        <div className="card kpi rise" style={{ '--i': 3 } as React.CSSProperties}>
          <div className="kpi-head"><span className="stat-ico tone-acc"><I n="zap" s={16} /></span>Неделя · TSS</div>
          <div className="kpi-val mono">{f0(weekTss)}</div>
          <div className="kpi-foot"><span className="kpi-sub mono">{fmtDur(weekSec)} · {weekItems.length} трен.</span><Sparkline values={dailyTss} color="var(--c-power)" /></div>
        </div>
      </div>

      <div className="card rise" style={{ '--i': 4 } as React.CSSProperties}>
        <div className="card-head">
          <div><div className="card-title">Performance Management</div><div className="card-sub">Хроническая и острая нагрузка · как в TrainingPeaks</div></div>
        </div>
        <div className="h-300"><PmcChart pmc={pmc} /></div>
      </div>

      <div className="grid-2">
        <div className="card rise" style={{ '--i': 5 } as React.CSSProperties}>
          <div className="card-head"><div><div className="card-title">Зоны Коггана · 7 дней</div><div className="card-sub">Время по мощности · FTP {athlete.ftp} Вт</div></div></div>
          {weekZones ? <ZoneBars zones={weekZones} /> : <div className="chart-empty">На этой неделе нет данных мощности</div>}
        </div>
        <div className="card rise" style={{ '--i': 6 } as React.CSSProperties}>
          <div className="card-head"><div><div className="card-title">Недельная нагрузка</div><div className="card-sub">TSS и часы за 8 недель</div></div></div>
          <WeekBars weeks={weeks} />
        </div>
      </div>

      <div className="card rise" style={{ '--i': 7 } as React.CSSProperties}>
        <div className="card-head list-head">
          <div><div className="card-title">Активности</div><div className="card-sub">{items.length} тренировок в истории</div></div>
          <div className="list-tools">
            <div className="search"><I n="search" s={14} /><input className="input" placeholder="Поиск…" value={q} onChange={e => setQ(e.target.value)} /></div>
            <div className="chips-row">
              {(['all', 'demo', 'fit', 'csv'] as const).map(f => (
                <button key={f} className={`chip-btn ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
                  {f === 'all' ? 'Все' : f.toUpperCase()}
                </button>
              ))}
            </div>
            <select className="input select" value={sort} onChange={e => setSort(e.target.value as typeof sort)}>
              <option value="date">Сначала новые</option><option value="tss">По TSS</option>
              <option value="np">По NP</option><option value="dur">По длительности</option>
            </select>
          </div>
        </div>
        {checked.size > 0 && (
          <div className="bulkbar">
            <span className="mono">Выбрано: {checked.size}</span>
            <button className="btn btn-danger btn-sm" onClick={() => { actions.remove([...checked]); setChecked(new Set()); }}><I n="trash" s={13} />Удалить</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setChecked(new Set())}>Отмена</button>
          </div>
        )}
        <div className="table-wrap">
          <div className="act-table">
            <div className="act-row act-head">
              <span className="cell-check"><input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Выбрать все" /></span>
              <span>Дата</span><span>Тренировка</span><span className="num">Время</span><span className="num col-dist">Дист.</span>
              <span className="num">NP</span><span className="num col-if">IF</span><span className="num">TSS</span><span className="num col-hr">Ср. ЧСС</span><span />
            </div>
            {filtered.map(({ a, an }) => (
              <div className="act-row act-item" key={a.id} onClick={() => actions.open(a.id)}>
                <span className="cell-check" onClick={e => e.stopPropagation()}>
                  <input type="checkbox" checked={checked.has(a.id)} onChange={() => toggle(a.id)} aria-label={`Выбрать ${a.name}`} />
                </span>
                <span className="cell-date mono">{fmtDate(a.start)}<span className="cell-time">{fmtTime(a.start)}</span></span>
                <span className="cell-name">
                  <span className="act-name">{a.name}</span>
                  <span className="act-badges">
                    <span className={`src-badge src-${a.source}`}>{a.source.toUpperCase()}</span>
                    <span className="act-sport">{sportLabel(a.sport, a.subSport)}</span>
                  </span>
                </span>
                <span className="num mono">{fmtDur(an.timer)}</span>
                <span className="num mono col-dist">{an.distance ? `${f1(an.distance / 1000)} км` : '—'}</span>
                <span className="num mono">{f0(an.np)}</span>
                <span className="num mono col-if">{an.if_ != null ? an.if_.toFixed(2) : '—'}</span>
                <span className="num mono">
                  <span className={`tss-num tone-text-${tssTone(an.tss)}`}>{f0(an.tss)}</span>
                  <span className="tss-bar"><span style={{ width: `${Math.min(100, (an.tss ?? 0) / 3)}%` }} className={`tss-fill fill-${tssTone(an.tss)}`} /></span>
                </span>
                <span className="num mono col-hr">{f0(an.avgHr)}</span>
                <span className="row-actions" onClick={e => e.stopPropagation()}>
                  <button className="btn-icon" title="Удалить" onClick={() => actions.remove([a.id])}><I n="trash" s={14} /></button>
                </span>
              </div>
            ))}
            {!filtered.length && <div className="chart-empty">Ничего не найдено — измените поиск или фильтр</div>}
          </div>
        </div>
      </div>
    </>
  );
}