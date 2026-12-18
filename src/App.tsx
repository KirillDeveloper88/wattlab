import React, { useEffect, useRef, useState } from 'react';
import { AppProvider, useApp } from './state/store';
import { I, Toasts } from './components/ui';
import Dashboard from './views/Dashboard';
import ActivityView from './views/Activity';
import ImportView from './views/Import';
import SettingsView from './views/Settings';
import type { View } from './types';
import { fmtDate } from './lib/format';

const NAV: { v: View; label: string; icon: string }[] = [
  { v: 'dashboard', label: 'Дашборд', icon: 'grid' },
  { v: 'activity', label: 'Активность', icon: 'pulse' },
  { v: 'import', label: 'Импорт', icon: 'upload' },
  { v: 'settings', label: 'Настройки', icon: 'sliders' },
];
const TITLES: Record<View, { t: string; s: string }> = {
  dashboard: { t: 'Обзор формы', s: 'PMC · зоны · история тренировок' },
  activity: { t: 'Анализ активности', s: 'потоки · зоны Коггана · все метрики файла' },
  import: { t: 'Импорт данных', s: 'FIT и CSV · drag-and-drop' },
  settings: { t: 'Настройки', s: 'спортсмен · зоны · тема' },
};

function Shell() {
  const { state, actions, athlete } = useApp();
  const [dragging, setDragging] = useState(false);
  const counter = useRef(0);

  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); counter.current++; setDragging(true); };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; counter.current = Math.max(0, counter.current - 1); if (!counter.current) setDragging(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      counter.current = 0; setDragging(false);
      if (e.dataTransfer?.files.length) actions.importFiles(Array.from(e.dataTransfer.files));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [actions]);

  const dark = document.documentElement.dataset.theme === 'dark';
  const title = TITLES[state.view];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-logo">
            <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
              <rect x="1" y="1" width="24" height="24" rx="7" fill="url(#lg)" />
              <path d="M14.5 4.5 7 14h5l-1.5 7.5L18 12h-5l1.5-7.5z" fill="var(--logo-ink)" />
              <defs><linearGradient id="lg" x1="0" y1="0" x2="26" y2="26"><stop stopColor="var(--acc-bright)" /><stop offset="1" stopColor="var(--acc2)" /></linearGradient></defs>
            </svg>
          </span>
          <span className="brand-text"><span className="brand-name">WattLab</span><span className="brand-sub">power analytics</span></span>
        </div>
        <nav className="nav">
          {NAV.map(n => (
            <button key={n.v} className={`nav-item ${state.view === n.v ? 'active' : ''}`} onClick={() => actions.nav(n.v)}>
              <span className="nav-ico"><I n={n.icon} s={17} /></span>
              <span className="nav-label">{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="athlete-chip">
            <span className="avatar">{(athlete.name || 'А')[0].toUpperCase()}</span>
            <span className="athlete-info">
              <span className="athlete-name">{athlete.name}</span>
              <span className="athlete-meta mono">FTP {athlete.ftp} Вт · {athlete.weight} кг</span>
            </span>
          </div>
          <div className="side-note mono">v1.0 · локальная обработка</div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-titles">
            <div className="topbar-title">{title.t}</div>
            <div className="topbar-sub">{title.s} · сегодня {fmtDate(Date.now())}</div>
          </div>
          <div className="topbar-actions">
            <button className="btn-icon theme-btn" title={dark ? 'Светлая тема' : 'Тёмная тема'} onClick={() => actions.setTheme(dark ? 'light' : 'dark')}>
              <I n={dark ? 'sun' : 'moon'} s={17} />
            </button>
            <button className="btn btn-primary" onClick={() => actions.nav('import')}><I n="upload" s={15} />Импорт файлов</button>
          </div>
        </header>
        <main className="content">
          <div className="view" key={state.view}>
            {state.view === 'dashboard' && <Dashboard />}
            {state.view === 'activity' && <ActivityView />}
            {state.view === 'import' && <ImportView />}
            {state.view === 'settings' && <SettingsView />}
          </div>
        </main>
      </div>

      <Toasts />
      {dragging && (
        <div className="overlay-drop">
          <div className="overlay-box">
            <span className="dz-ico big"><I n="upload" s={44} /></span>
            <div className="dz-title">Отпустите — разберём и посчитаем</div>
            <div className="dz-sub">.FIT · .CSV · несколько файлов сразу</div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}