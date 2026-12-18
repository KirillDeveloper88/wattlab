import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { TimeSeriesChart, PowerCurve, ZoneBars, SeriesChip } from '../components/charts';
import { Stat, I, Dropzone, Empty } from '../components/ui';
import { analyze } from '../lib/metrics';
import { fmtDur, fmtDateFull, f0, f1, f2, download, sportLabel } from '../lib/format';
import type { SeriesKey } from '../types';

export default function ActivityView() {
  const { state, analyses, athlete, actions } = useApp();
  const a = state.activities.find(x => x.id === state.selectedId);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const [series, setSeries] = useState<Set<SeriesKey>>(new Set(['power', 'hr']));
  const [smooth, setSmooth] = useState(5);
  const [zonesOn, setZonesOn] = useState(true);
  const [metaQ, setMetaQ] = useState('');
  useEffect(() => { setSel(null); setMetaQ(''); }, [a?.id]);

  const full = a ? analyses.get(a.id) : undefined;
  const an = useMemo(() => (a && sel ? analyze(a, athlete, sel) : full), [a, sel, athlete, full]);

  if (!a || !an || !full) {
    const lastA = state.activities[0];
    return (
      <div className="stack">
        <Empty icon="pulse" title="Выберите тренировку" sub="Откройте активность из списка на дашборде или загрузите новый файл">
          {lastA && <button className="btn btn-primary" onClick={() => actions.open(lastA.id)}><I n="pulse" s={15} />Открыть последнюю</button>}
        </Empty>
        <Dropzone compact />
      </div>
    );
  }

  const toggleSeries = (k: SeriesKey) => setSeries(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const exportCsv = () => {
    const s = a.streams;
    const rows = ['seconds,power_w,heart_rate_bpm,cadence_rpm,speed_kmh,distance_m,altitude_m'];
    for (let i = 0; i < s.t.length; i++) {
      const cell = (v: number, k = 1) => isFinite(v) ? String(Math.round(v * k) / k) : '';
      rows.push([cell(s.t[i]), cell(s.power[i]), cell(s.hr[i]), cell(s.cadence[i]), cell(s.speed[i] * 3.6, 100), cell(s.dist[i]), cell(s.alt[i], 10)].join(','));
    }
    download(`${a.name.replace(/\s+/g, '_')}_streams.csv`, rows.join('\n'), 'text/csv;charset=utf-8');
    actions.toast('CSV с потоками выгружен', 'ok');
  };
  const exportJson = () => {
    const { u, wbal, ...metrics } = full;
    void u; void wbal;
    download(`${a.name.replace(/\s+/g, '_')}_analysis.json`, JSON.stringify({
      activity: { name: a.name, start: new Date(a.start).toISOString(), source: a.source, sport: a.sport, device: a.device },
      athlete, metrics, laps: a.laps, fileMetrics: a.meta,
    }, null, 2), 'application/json');
    actions.toast('JSON-анализ выгружен', 'ok');
  };
  // FTP из файла имеет смысл только для велотренировки и в разумном диапазоне:
  // в беговых/плавательных FIT в threshold_power может лежать что угодно.
  const ftpHint = a.fileFtp != null
    && a.sport === 'cycling'
    && a.fileFtp >= 100 && a.fileFtp <= 500
    && Math.round(a.fileFtp) !== Math.round(athlete.ftp) ? a.fileFtp : null;
  const tssTone = an.tss == null ? 'acc' : an.tss < 150 ? 'ok' : an.tss < 300 ? 'warn' : 'bad';
  const metaGroups = useMemo(() => {
    const fl = metaQ.trim().toLowerCase();
    const rows = a.meta.filter(m => !fl || m.label.toLowerCase().includes(fl) || m.value.toLowerCase().includes(fl) || m.group.toLowerCase().includes(fl));
    const g = new Map<string, typeof rows>();
    for (const r of rows) { if (!g.has(r.group)) g.set(r.group, []); g.get(r.group)!.push(r); }
    return [...g.entries()];
  }, [a.meta, metaQ]);

  const seriesDefs: { k: SeriesKey; label: string; color: string; avail: boolean }[] = [
    { k: 'power', label: 'Мощность', color: 'var(--c-power)', avail: full.hasPower },
    { k: 'hr', label: 'ЧСС', color: 'var(--c-hr)', avail: full.u.has.hr },
    { k: 'cadence', label: 'Каденс', color: 'var(--c-cad)', avail: full.u.has.cadence },
    { k: 'speed', label: 'Скорость', color: 'var(--c-speed)', avail: full.u.has.speed },
    { k: 'alt', label: 'Высота', color: 'var(--c-alt)', avail: full.u.has.alt },
    { k: 'wbal', label: "W'bal", color: 'var(--c-wbal)', avail: full.hasPower },
  ];

  return (
    <>
      <div className="act-header card rise" style={{ '--i': 0 } as React.CSSProperties}>
        <button className="btn-icon btn-back" onClick={() => actions.nav('dashboard')} title="Назад"><I n="back" s={17} /></button>
        <div className="act-title-wrap">
          <input className="act-title" value={a.name} onChange={e => actions.rename(a.id, e.target.value)} aria-label="Название тренировки" />
          <div className="act-chips">
            <span className="chip"><I n="calendar" s={12} />{fmtDateFull(a.start)}</span>
            <span className="chip chip-blue"><I n="bike" s={12} />{sportLabel(a.sport, a.subSport)}</span>
            {a.device && <span className="chip">{a.device}</span>}
            <span className={`src-badge src-${a.source}`}>{a.source.toUpperCase()}</span>
            {an.tssSource === 'hr' && <span className="chip chip-warn">TSS по ЧСС (оценка)</span>}
            {an.tssSource === 'file' && <span className="chip">TSS из файла</span>}
            {ftpHint != null && (
              <button className="hint-chip" onClick={() => { actions.setAthlete({ ftp: Math.round(ftpHint) }); actions.toast(`FTP обновлён: ${Math.round(ftpHint)} Вт — всё пересчитано`, 'ok'); }}>
                <I n="zap" s={12} />FTP в файле: {f0(ftpHint)} Вт · применить
              </button>
            )}
          </div>
        </div>
        <div className="act-actions">
          <button className="btn btn-ghost btn-sm" onClick={exportCsv}><I n="download" s={14} />CSV</button>
          <button className="btn btn-ghost btn-sm" onClick={exportJson}><I n="download" s={14} />JSON</button>
          <button className="btn btn-danger btn-sm" onClick={() => actions.remove([a.id])}><I n="trash" s={14} />Удалить</button>
        </div>
      </div>

      {sel && (
        <div className="sel-chip rise">
          <I n="target" s={14} />
          <span className="mono">Участок {fmtDur(sel[0])}–{fmtDur(sel[1])} · {fmtDur(sel[1] - sel[0])} · метрики ниже пересчитаны</span>
          <button className="btn-icon" onClick={() => setSel(null)} title="Сбросить выделение"><I n="x" s={13} /></button>
        </div>
      )}

      <div className="grid-hero">
        <Stat big i={1} label="TSS" icon="pulse" tone={tssTone} num={an.tss} fmt={f0} sub={an.tssSource === 'power' ? 'по мощности' : an.tssSource === 'hr' ? 'hrTSS · оценка' : an.tssSource === 'file' ? 'из файла' : undefined} />
        <Stat big i={2} label="Normalized Power" icon="zap" tone="acc" num={an.np} fmt={f0} unit="Вт" sub={an.avgPower != null ? `средняя ${f0(an.avgPower)} Вт` : undefined} />
        <Stat big i={3} label="Intensity Factor" icon="percent" tone="blue" num={an.if_} fmt={v => v.toFixed(2)} sub={`FTP ${athlete.ftp} Вт`} />
        <Stat big i={4} label="Длительность" icon="clock" tone="cad" num={an.timer} fmt={fmtDur} sub={an.elapsed !== an.timer ? `общее ${fmtDur(an.elapsed)}` : 'время работы'} />
        <Stat big i={5} label="Дистанция" icon="route" tone="speed" num={an.distance ? an.distance / 1000 : null} fmt={f1} unit="км" sub={an.avgSpeed != null ? `средняя ${f1(an.avgSpeed)} км/ч` : undefined} />
        <Stat big i={6} label="Работа" icon="flame" tone="warn" num={an.workKj} fmt={f0} unit="кДж" sub={an.calories != null ? `≈ ${f0(an.calories)} ккал` : undefined} />
      </div>

      <div className="card rise" style={{ '--i': 7 } as React.CSSProperties}>
        <div className="card-head chart-head">
          <div><div className="card-title">Потоки данных</div><div className="card-sub">Наведите для значений · выделите диапазон для анализа участка</div></div>
          <div className="chart-tools">
            {seriesDefs.filter(d => d.avail).map(d => (
              <SeriesChip key={d.k} k={d.k} label={d.label} color={d.color} on={series.has(d.k)} onClick={() => toggleSeries(d.k)} />
            ))}
            <select className="input select select-sm" value={smooth} onChange={e => setSmooth(+e.target.value)} title="Сглаживание мощности">
              <option value={1}>1с · сырые</option><option value={5}>5с</option><option value={30}>30с</option>
            </select>
            <button className={`chip-btn ${zonesOn ? 'on' : ''}`} onClick={() => setZonesOn(v => !v)}>Зоны</button>
          </div>
        </div>
        <div className="h-340">
          <TimeSeriesChart an={an} athlete={athlete} series={series} smooth={smooth} zonesOn={zonesOn} sel={sel} onSel={setSel} laps={sel ? [] : a.laps} />
        </div>
      </div>

      <div className="grid-stats">
        <Stat i={8} label="Ср. мощность" icon="zap" tone="acc" num={an.avgPower} fmt={f0} unit="Вт" />
        <Stat i={9} label="Макс. мощность" icon="zap" tone="acc" num={an.maxPower} fmt={f0} unit="Вт" sub={full.bests[0] ? `5с: ${f0(full.bests[0].w)} Вт` : undefined} />
        <Stat i={10} label="NP · Вт/кг" icon="weight" tone="speed" num={an.np != null ? an.np / athlete.weight : null} fmt={f2} unit="Вт/кг" />
        <Stat i={11} label="Ср. ЧСС" icon="heart" tone="hr" num={an.avgHr} fmt={f0} unit="уд/мин" />
        <Stat i={12} label="Макс. ЧСС" icon="heart" tone="hr" num={an.maxHr} fmt={f0} unit="уд/мин" />
        <Stat i={13} label="Ср. каденс" icon="rotate" tone="cad" num={an.avgCadence} fmt={f0} unit="об/мин" />
        <Stat i={14} label="Макс. скорость" icon="wind" tone="speed" num={an.maxSpeed} fmt={f1} unit="км/ч" />
        <Stat i={15} label="Набор высоты" icon="mountain" tone="alt" num={an.ascent || null} fmt={f0} unit="м" sub={an.descent ? `спуск ${f0(an.descent)} м` : undefined} />
        <Stat i={16} label="Variability Index" icon="waves" tone="blue" num={an.vi} fmt={f2} sub="NP / ср. мощность" />
        <Stat i={17} label="Efficiency Factor" icon="trend" tone="ok" num={an.ef} fmt={f2} sub="NP / ср. ЧСС" />
        <Stat i={18} label="Декаплинг Pw:HR" icon="trendDown" tone={an.decoupling != null && an.decoupling > 5 ? 'warn' : 'ok'} num={an.decoupling} fmt={f1} unit="%" sub="< 5% — аэробная база" />
        <Stat i={19} label="W'bal минимум" icon="battery" tone="pink" num={an.wbalMin != null ? an.wbalMin / 1000 : null} fmt={f1} unit="кДж" sub={`запас W' ${athlete.wPrime} кДж`} />
        <Stat i={20} label="eFTP · 95% от 20м" icon="target" tone="blue" num={full.eftp} fmt={f0} unit="Вт" sub={full.bests.find(b => b.t === 1200) ? `20м: ${f0(full.bests.find(b => b.t === 1200)!.w)} Вт` : 'нужно ≥ 20 мин'} />
        <Stat i={21} label="eFTP · CP-модель" icon="target" tone="blue" num={full.eftpCp} fmt={f0} unit="Вт" sub="по 3м и 12м" />
      </div>

      <div className="grid-2">
        <div className="card rise" style={{ '--i': 22 } as React.CSSProperties}>
          <div className="card-head"><div><div className="card-title">Зоны Коггана · мощность</div><div className="card-sub">{sel ? 'по выделенному участку' : 'за всю тренировку'} · FTP {athlete.ftp} Вт</div></div></div>
          <ZoneBars zones={an.zones} emptyText="В файле нет данных мощности" />
        </div>
        <div className="stack">
          <div className="card rise" style={{ '--i': 23 } as React.CSSProperties}>
            <div className="card-head"><div><div className="card-title">Кривая мощности</div><div className="card-sub">Максимальная средняя за период · MMP</div></div></div>
            <div className="h-240"><PowerCurve an={full} athlete={athlete} /></div>
          </div>
          <div className="card rise" style={{ '--i': 24 } as React.CSSProperties}>
            <div className="card-head"><div><div className="card-title">Зоны ЧСС</div><div className="card-sub">% от LTHR {athlete.lthr} уд/мин</div></div></div>
            <ZoneBars zones={an.hrZones.map(z => ({ ...z, from: z.from, to: z.to }))} unit="уд/мин" emptyText="Нет данных ЧСС" />
          </div>
        </div>
      </div>

      {a.laps.length > 0 && (
        <div className="card rise" style={{ '--i': 25 } as React.CSSProperties}>
          <div className="card-head"><div><div className="card-title">Круги</div><div className="card-sub">{a.laps.length} сегментов из файла</div></div></div>
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>№</th><th>Старт</th><th>Время</th><th>Дистанция</th><th>Ср. мощность</th><th>Макс.</th><th>Ср. ЧСС</th><th>Каденс</th></tr></thead>
              <tbody>
                {a.laps.map((l, i) => (
                  <tr key={i}>
                    <td className="mono">{i + 1}</td>
                    <td className="mono">{fmtDur(l.start)}</td>
                    <td className="mono">{fmtDur(l.duration)}</td>
                    <td className="mono">{l.distance ? `${f2(l.distance / 1000)} км` : '—'}</td>
                    <td className="mono">
                      {f0(l.avgPower)}
                      {l.avgPower != null && <span className="tss-bar lap-bar"><span className="tss-fill fill-acc" style={{ width: `${Math.min(100, l.avgPower / (athlete.ftp * 1.5) * 100)}%` }} /></span>}
                    </td>
                    <td className="mono">{f0(l.maxPower)}</td>
                    <td className="mono">{f0(l.avgHr)}</td>
                    <td className="mono">{f0(l.avgCadence)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card rise" style={{ '--i': 26 } as React.CSSProperties}>
        <div className="card-head">
          <div><div className="card-title">Все метрики файла</div><div className="card-sub">{a.meta.length} полей · декодировано из {a.source.toUpperCase()}</div></div>
          <div className="search"><I n="search" s={14} /><input className="input" placeholder="Фильтр полей…" value={metaQ} onChange={e => setMetaQ(e.target.value)} /></div>
        </div>
        {metaGroups.map(([group, rows]) => (
          <div className="meta-group" key={group}>
            <div className="meta-group-title">{group}<span className="mono">{rows.length}</span></div>
            <div className="meta-grid">
              {rows.map((m, i) => (
                <div className="meta-row" key={i}>
                  <span className="meta-label mono">{m.label}</span>
                  <span className="meta-value mono">{m.value}{m.unit ? <span className="meta-unit"> {m.unit}</span> : null}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
        {!metaGroups.length && <div className="chart-empty">Поля не найдены</div>}
      </div>
    </>
  );
}