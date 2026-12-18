import React from 'react';
import { useApp } from '../state/store';
import { Dropzone, I } from '../components/ui';
import { makeSampleCsv } from '../lib/csv';
import { download } from '../lib/format';

export default function ImportView() {
  const { state, actions } = useApp();
  const imports = [...state.imports].reverse();
  return (
    <>
      <Dropzone />
      <div className="steps">
        {[
          { icon: 'upload', t: '1 · Загрузите', s: 'FIT с Garmin, Wahoo, Zwift, Suunto или CSV из любой системы — перетащите прямо в окно' },
          { icon: 'file', t: '2 · Парсинг', s: 'Бинарный FIT декодируется полностью: записи, сессии, круги, устройство, dev-поля' },
          { icon: 'pulse', t: '3 · Анализ', s: 'NP, IF, TSS, зоны Коггана, W′bal, кривая мощности и PMC — мгновенно, локально' },
        ].map((x, i) => (
          <div className="card step rise" key={i} style={{ '--i': i + 1 } as React.CSSProperties}>
            <span className="stat-ico tone-acc"><I n={x.icon} s={17} /></span>
            <div className="step-t">{x.t}</div><div className="step-s">{x.s}</div>
          </div>
        ))}
      </div>

      {imports.length > 0 && (
        <div className="card rise" style={{ '--i': 4 } as React.CSSProperties}>
          <div className="card-head"><div><div className="card-title">Результаты импорта</div><div className="card-sub">файлы этой сессии</div></div></div>
          <div className="import-list">
            {imports.map(im => (
              <div className={`import-row imp-${im.status}`} key={im.id}>
                <span className="imp-ico">
                  {im.status === 'pending' ? <span className="spinner" /> : <I n={im.status === 'ok' ? 'check' : 'alert'} s={16} />}
                </span>
                <span className="imp-name">{im.name}<span className="imp-size mono">{(im.size / 1024).toFixed(0)} КБ</span></span>
                <span className="imp-status mono">
                  {im.status === 'pending' ? 'разбор…' : im.status === 'ok' ? `${im.points?.toLocaleString('ru-RU')} записей` : im.error}
                </span>
                {im.status === 'ok' && im.activityId && (
                  <button className="btn btn-ghost btn-sm" onClick={() => actions.open(im.activityId!)}>Открыть</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid-2">
        <div className="card rise" style={{ '--i': 5 } as React.CSSProperties}>
          <div className="card-head"><div><div className="card-title">Формат FIT</div><div className="card-sub">Garmin / Wahoo / Zwift / Tacx / Suunto</div></div><span className="chip chip-acc">.FIT</span></div>
          <ul className="info-list">
            <li>Полный бинарный разбор: записи 1с, сессии, круги, события, device_info</li>
            <li>Compressed timestamps, big/little endian, developer-поля (Stryd и др.)</li>
            <li>Мощность, ЧСС, каденс, скорость, высота, GPS, температура, педалирование</li>
            <li>TSS/NP/IF и FTP из файла — с предложением применить FTP</li>
          </ul>
        </div>
        <div className="card rise" style={{ '--i': 6 } as React.CSSProperties}>
          <div className="card-head"><div><div className="card-title">Формат CSV</div><div className="card-sub">Golden Cheetah / TrainingPeaks / Zwift / свои выгрузки</div></div><span className="chip chip-blue">.CSV</span></div>
          <ul className="info-list">
            <li>Автоопределение разделителя: запятая, точка с запятой, TAB</li>
            <li>Алиасы колонок: time/secs, power/watts, hr/bpm, cadence/rpm, kph/mph…</li>
            <li>Время: секунды, hh:mm:ss, ISO-даты и unix-timestamp</li>
            <li>Нераспознанные числовые колонки попадают в таблицу метрик</li>
          </ul>
          <div className="card-actions">
            <button className="btn btn-ghost btn-sm" onClick={() => { download('wattlab_sample.csv', makeSampleCsv(), 'text/csv;charset=utf-8'); actions.toast('Пример CSV скачан — попробуйте перетащить его обратно', 'ok'); }}>
              <I n="download" s={14} />Скачать пример CSV
            </button>
            <button className="btn btn-ghost btn-sm" onClick={actions.resetDemo}><I n="rotate" s={14} />Пересоздать демо-историю</button>
          </div>
        </div>
      </div>
      <div className="foot-note rise" style={{ '--i': 7 } as React.CSSProperties}><I n="info" s={14} />Все файлы обрабатываются локально в браузере — ничего не отправляется на сервер.</div>
    </>
  );
}