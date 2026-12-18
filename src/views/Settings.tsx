import React from 'react';
import { useApp } from '../state/store';
import { SliderRow, Seg, I } from '../components/ui';
import { zoneBounds, ZONE_META } from '../lib/metrics';
import { download, f0 } from '../lib/format';
import type { Theme } from '../types';

export default function SettingsView() {
  const { state, athlete, actions, analyses } = useApp();
  const zb = zoneBounds(athlete.ftp);
  const exportAll = () => {
    const data = state.activities.map(a => {
      const an = analyses.get(a.id);
      return { name: a.name, start: new Date(a.start).toISOString(), source: a.source, tss: an?.tss, np: an?.np, if: an?.if_, duration: an?.timer, distance: an?.distance, zones: an?.zones };
    });
    download('wattlab_history.json', JSON.stringify({ athlete, exported: new Date().toISOString(), activities: data }, null, 2), 'application/json');
    actions.toast('История выгружена в JSON', 'ok');
  };
  return (
    <>
      <div className="grid-2">
        <div className="card rise" style={{ '--i': 0 } as React.CSSProperties}>
          <div className="card-head"><div><div className="card-title">Профиль спортсмена</div><div className="card-sub">изменения мгновенно пересчитывают все метрики, зоны и PMC</div></div></div>
          <div className="slider-row">
            <div className="slider-head">
              <span className="slider-label"><I n="bike" s={15} />Имя</span>
              <input className="input" value={athlete.name} onChange={e => actions.setAthlete({ name: e.target.value })} />
            </div>
          </div>
          <SliderRow label="FTP · пороговая мощность" icon="zap" value={athlete.ftp} min={100} max={450} unit="Вт" onChange={v => actions.setAthlete({ ftp: v })} hint="Основа зон Коггана, IF, TSS и W′bal" />
          <SliderRow label="Вес" icon="weight" value={athlete.weight} min={40} max={120} step={0.5} unit="кг" onChange={v => actions.setAthlete({ weight: v })} hint="Для относительной мощности Вт/кг" />
          <SliderRow label="W′ · анаэробный запас" icon="battery" value={athlete.wPrime} min={8} max={40} step={0.5} unit="кДж" onChange={v => actions.setAthlete({ wPrime: v })} hint="Баланс W′ по дифференциальной модели Skiba" />
          <SliderRow label="Макс. ЧСС" icon="heart" value={athlete.maxHr} min={140} max={220} unit="уд/мин" onChange={v => actions.setAthlete({ maxHr: v })} />
          <SliderRow label="LTHR · пороговая ЧСС" icon="heart" value={athlete.lthr} min={120} max={200} unit="уд/мин" onChange={v => actions.setAthlete({ lthr: v })} hint="Зоны ЧСС и оценка hrTSS без мощности" />
          <SliderRow label="ЧСС покоя" icon="heart" value={athlete.restHr} min={30} max={90} unit="уд/мин" onChange={v => actions.setAthlete({ restHr: v })} />
        </div>
        <div className="stack">
          <div className="card rise" style={{ '--i': 1 } as React.CSSProperties}>
            <div className="card-head"><div><div className="card-title">Зоны Коггана</div><div className="card-sub">живой предпросмотр от FTP {athlete.ftp} Вт</div></div></div>
            <div className="zones-preview">
              {ZONE_META.map((z, i) => (
                <div className="zp-row" key={i}>
                  <span className="zone-badge mono" style={{ color: z.color, borderColor: z.color }}>Z{i + 1}</span>
                  <span className="zp-name">{z.name}</span>
                  <span className="zp-range mono">{isFinite(zb[i + 1]) ? `${Math.round(zb[i])}–${Math.round(zb[i + 1])} Вт` : `${Math.round(zb[i])}+ Вт`}</span>
                  <span className="zp-pct mono">{['<55%', '56–75%', '76–90%', '91–105%', '106–120%', '121–150%', '>150%'][i]}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="card rise" style={{ '--i': 2 } as React.CSSProperties}>
            <div className="card-head"><div><div className="card-title">Тема интерфейса</div><div className="card-sub">сохраняется между сессиями</div></div></div>
            <Seg<Theme> value={state.settings.theme} onChange={actions.setTheme}
              options={[{ v: 'light', label: 'Светлая', icon: 'sun' }, { v: 'dark', label: 'Тёмная', icon: 'moon' }, { v: 'system', label: 'Системная', icon: 'sliders' }]} />
          </div>
          <div className="card rise" style={{ '--i': 3 } as React.CSSProperties}>
            <div className="card-head"><div><div className="card-title">Данные</div><div className="card-sub">{state.activities.length} тренировок в памяти</div></div></div>
            <div className="card-actions">
              <button className="btn btn-ghost btn-sm" onClick={exportAll}><I n="download" s={14} />Экспорт истории JSON</button>
              <button className="btn btn-ghost btn-sm" onClick={actions.resetDemo}><I n="rotate" s={14} />Пересоздать демо</button>
              <button className="btn btn-danger btn-sm" onClick={actions.clearImported}><I n="trash" s={14} />Удалить импорты</button>
            </div>
          </div>
        </div>
      </div>
      <div className="card rise" style={{ '--i': 4 } as React.CSSProperties}>
        <div className="card-head"><div><div className="card-title">Как считаются метрики</div><div className="card-sub">формулы уровня TrainingPeaks / WKO</div></div></div>
        <div className="formulas">
          {[
            ['NP', '⁴√( среднее( скользящая_30с(мощность)⁴ ) ) — нормализованная мощность'],
            ['IF', 'NP / FTP — фактор интенсивности'],
            ['TSS', 'сек × NP × IF / (FTP × 3600) × 100 — стресс тренировки'],
            ['hrTSS', 'экспоненциальный TRIMP, нормированный на 1 час при LTHR (когда нет мощности)'],
            ['CTL', 'экспоненциальное среднее TSS, τ = 42 дня — хроническая нагрузка («фитнес»)'],
            ['ATL', 'экспоненциальное среднее TSS, τ = 7 дней — острая нагрузка («усталость»)'],
            ['TSB', 'CTL − ATL — тренировочный стресс-баланс («форма»)'],
            ['W′bal', 'Skiba differential: расход при P > CP, восстановление τ = 546·e^(−0.01·(CP−P)) + 316'],
            ['VI / EF', 'NP / ср.мощность · NP / ср.ЧСС — вариативность и эффективность'],
            ['Декаплинг', '(EF₁ − EF₂) / EF₁ по половинам тренировки — аэробная decoupling Pw:HR'],
            ['eFTP', '95% от лучших 20 мин · CP-модель по лучшим 3 и 12 мин'],
          ].map(([k, v]) => (
            <div className="frow" key={k}><span className="fkey mono">{k}</span><span className="fval">{v}</span></div>
          ))}
        </div>
      </div>
      <div className="foot-note rise" style={{ '--i': 5 } as React.CSSProperties}><I n="info" s={14} />WattLab v1.0 · FIT-парсер написан с нуля · данные не покидают ваш компьютер</div>
    </>
  );
}