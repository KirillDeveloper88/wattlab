import React, { createContext, useContext, useReducer, useEffect, useMemo, useDeferredValue, useRef } from 'react';
import type { Activity, Athlete, Settings, Theme, View, Toast, ImportItem, Analysis, PmcPoint } from '../types';
import { generateDemo } from '../lib/demo';
import { analyze, buildPmc } from '../lib/metrics';
import { parseFit, fitToActivity } from '../lib/fit';
import { csvToActivity } from '../lib/csv';
import { saveActivity, deleteActivities, loadActivities, clearAll, isAvailable } from '../lib/storage';
import { uid } from '../lib/format';

const DEFAULT_ATHLETE: Athlete = { name: 'Кирилл', weight: 76, ftp: 270, wPrime: 20, maxHr: 186, lthr: 170, restHr: 50 };
const LS_KEY = 'wattlab:settings';

interface State {
  view: View; selectedId: string | null;
  activities: Activity[]; settings: Settings;
  toasts: Toast[]; imports: ImportItem[];
  hydrated: boolean; persisted: boolean;
}
type Action =
  | { type: 'NAV'; view: View } | { type: 'OPEN'; id: string }
  | { type: 'ADD'; items: Activity[] } | { type: 'REMOVE'; ids: string[] }
  | { type: 'RESTORE'; items: Activity[] } | { type: 'RENAME'; id: string; name: string }
  | { type: 'ATHLETE'; patch: Partial<Athlete> } | { type: 'THEME'; theme: Theme }
  | { type: 'IMPORT_ADD'; item: ImportItem } | { type: 'IMPORT_UPD'; id: string; patch: Partial<ImportItem> }
  | { type: 'TOAST'; toast: Toast } | { type: 'TOAST_OFF'; id: string }
  | { type: 'RESET_DEMO'; items: Activity[] } | { type: 'CLEAR_IMPORTED' }
  | { type: 'HYDRATE'; items: Activity[]; persisted: boolean };

const sortAct = (a: Activity[]) => [...a].sort((x, y) => y.start - x.start);

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'NAV': return { ...s, view: a.view };
    case 'OPEN': return { ...s, view: 'activity', selectedId: a.id };
    case 'ADD': return { ...s, activities: sortAct([...s.activities, ...a.items]) };
    case 'REMOVE': {
      const activities = s.activities.filter(x => !a.ids.includes(x.id));
      const gone = s.selectedId && a.ids.includes(s.selectedId);
      return { ...s, activities, view: gone ? 'dashboard' : s.view, selectedId: gone ? null : s.selectedId };
    }
    case 'RESTORE': return { ...s, activities: sortAct([...s.activities, ...a.items]) };
    case 'RENAME': return { ...s, activities: s.activities.map(x => x.id === a.id ? { ...x, name: a.name } : x) };
    case 'ATHLETE': return { ...s, settings: { ...s.settings, athlete: { ...s.settings.athlete, ...a.patch } } };
    case 'THEME': return { ...s, settings: { ...s.settings, theme: a.theme } };
    case 'IMPORT_ADD': return { ...s, imports: [...s.imports, a.item].slice(-24) };
    case 'IMPORT_UPD': return { ...s, imports: s.imports.map(i => i.id === a.id ? { ...i, ...a.patch } : i) };
    case 'TOAST': return { ...s, toasts: [...s.toasts, a.toast].slice(-4) };
    case 'TOAST_OFF': return { ...s, toasts: s.toasts.filter(t => t.id !== a.id) };
    case 'RESET_DEMO': return { ...s, activities: sortAct([...s.activities.filter(x => x.source !== 'demo'), ...a.items]) };
    case 'CLEAR_IMPORTED': {
      const gone = s.selectedId && s.activities.find(x => x.id === s.selectedId)?.source !== 'demo';
      return { ...s, activities: s.activities.filter(x => x.source === 'demo'), view: gone ? 'dashboard' : s.view, selectedId: gone ? null : s.selectedId };
    }
    // Импортированные тренировки подгружаются из IndexedDB после первого рендера.
    // Демо-история уже сгенерирована синхронно, поэтому просто добавляем импорт.
    case 'HYDRATE': {
      if (!a.items.length) return { ...s, hydrated: true, persisted: a.persisted };
      const demoIds = new Set(s.activities.filter(x => x.source === 'demo').map(x => x.id));
      const extra = a.items.filter(x => !demoIds.has(x.id));
      return { ...s, hydrated: true, persisted: a.persisted, activities: sortAct([...s.activities, ...extra]) };
    }
  }
}

function init(): State {
  let settings: Settings = { athlete: DEFAULT_ATHLETE, theme: 'dark' };
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) { const p = JSON.parse(raw); settings = { athlete: { ...DEFAULT_ATHLETE, ...(p.athlete ?? {}) }, theme: p.theme ?? 'dark' }; }
  } catch { /* ignore */ }
  return { view: 'dashboard', selectedId: null, activities: generateDemo(settings.athlete), settings, toasts: [], imports: [], hydrated: false, persisted: true };
}

interface Actions {
  nav(v: View): void; open(id: string): void;
  rename(id: string, name: string): void; remove(ids: string[]): void;
  importFiles(files: File[]): Promise<void>;
  setAthlete(p: Partial<Athlete>): void; setTheme(t: Theme): void;
  resetDemo(): void; clearImported(): void;
  toast(msg: string, kind?: Toast['kind']): void; dismissToast(id: string): void;
}
interface Ctx { state: State; analyses: Map<string, Analysis>; pmc: PmcPoint[]; athlete: Athlete; actions: Actions; }
const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, init);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state.settings)); } catch { /* ignore */ }
  }, [state.settings]);

  // Гидратация импортированных тренировок из IndexedDB. Демо уже в состоянии,
  // поэтому восстанавливаем только fit/csv. Если IndexedDB недоступен (приватный
  // режим Safari), приложение продолжает работать без персиста.
  useEffect(() => {
    let alive = true;
    (async () => {
      const available = await isAvailable();
      if (!available) {
        if (alive) dispatch({ type: 'HYDRATE', items: [], persisted: false });
        return;
      }
      try {
        const items = await loadActivities();
        if (alive) dispatch({ type: 'HYDRATE', items, persisted: true });
      } catch {
        if (alive) dispatch({ type: 'HYDRATE', items: [], persisted: false });
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const t = stateRef.current.settings.theme;
      document.documentElement.dataset.theme = t === 'system' ? (mq.matches ? 'dark' : 'light') : t;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [state.settings.theme]);

  const athlete = useDeferredValue(state.settings.athlete);
  const analyses = useMemo(() => {
    const m = new Map<string, Analysis>();
    for (const a of state.activities) m.set(a.id, analyze(a, athlete));
    return m;
  }, [state.activities, athlete]);
  const pmc = useMemo(() => buildPmc(
    state.activities.map(a => ({ start: a.start, tss: analyses.get(a.id)?.tss ?? 0 }))
  ), [state.activities, analyses]);

  const actions = useMemo<Actions>(() => {
    const toast = (msg: string, kind: Toast['kind'] = 'info') =>
      dispatch({ type: 'TOAST', toast: { id: uid(), msg, kind } });
    return {
      nav: view => dispatch({ type: 'NAV', view }),
      open: id => dispatch({ type: 'OPEN', id }),
      rename: (id, name) => dispatch({ type: 'RENAME', id, name }),
      toast,
      dismissToast: id => dispatch({ type: 'TOAST_OFF', id }),
      remove: ids => {
        const removed = stateRef.current.activities.filter(a => ids.includes(a.id));
        if (!removed.length) return;
        dispatch({ type: 'REMOVE', ids });
        // Демо-тренировки в IndexedDB не лежат, поэтому чистим только импорт.
        const persistedIds = removed.filter(a => a.source !== 'demo').map(a => a.id);
        if (persistedIds.length) void deleteActivities(persistedIds).catch(() => { /* не критично */ });
        dispatch({
          type: 'TOAST', toast: {
            id: uid(), kind: 'info',
            msg: removed.length === 1 ? `Удалено: «${removed[0].name}»` : `Удалено тренировок: ${removed.length}`,
            action: {
              label: 'Отменить', run: () => {
                dispatch({ type: 'RESTORE', items: removed });
                for (const a of removed) if (a.source !== 'demo') void saveActivity(a).catch(() => {});
              },
            },
          },
        });
      },
      setAthlete: patch => dispatch({ type: 'ATHLETE', patch }),
      setTheme: theme => dispatch({ type: 'THEME', theme }),
      resetDemo: () => {
        dispatch({ type: 'RESET_DEMO', items: generateDemo(stateRef.current.settings.athlete) });
        toast('Демо-история пересоздана под текущий FTP', 'ok');
      },
      clearImported: () => {
        dispatch({ type: 'CLEAR_IMPORTED' });
        void clearAll().catch(() => { /* не критично */ });
        toast('Импортированные файлы удалены', 'info');
      },
      importFiles: async files => {
        let lastOk: string | null = null;
        for (const f of files) {
          const id = uid();
          const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
          dispatch({ type: 'IMPORT_ADD', item: { id, name: f.name, size: f.size, status: 'pending' } });
          if (!['fit', 'csv'].includes(ext)) {
            dispatch({ type: 'IMPORT_UPD', id, patch: { status: 'error', error: 'Поддерживаются только .fit и .csv' } });
            toast(`«${f.name}»: формат не поддерживается`, 'err'); continue;
          }
          if (f.size > 30 * 1024 * 1024) {
            dispatch({ type: 'IMPORT_UPD', id, patch: { status: 'error', error: 'Файл больше 30 МБ' } });
            toast(`«${f.name}»: файл слишком большой`, 'err'); continue;
          }
          await new Promise(r => setTimeout(r, 30));
          try {
            const act = ext === 'fit'
              ? fitToActivity(parseFit(await f.arrayBuffer()), f.name)
              : csvToActivity(await f.text(), f.name, f.lastModified);
            if (!act.streams.t.length && !act.hintDur) throw new Error('В файле не найдено записей тренировки');
            dispatch({ type: 'ADD', items: [act] });
            // Пишем в IndexedDB до тоста: если хранилище недоступно или переполнено,
            // пользователь должен узнать, что тренировка не сохранится после перезагрузки.
            let stored = stateRef.current.persisted;
            if (stored) {
              try { await saveActivity(act); }
              catch { stored = false; }
            }
            dispatch({ type: 'IMPORT_UPD', id, patch: { status: 'ok', activityId: act.id, points: act.streams.t.length } });
            toast(`«${f.name}» — ${act.streams.t.length.toLocaleString('ru-RU')} записей`, 'ok');
            if (!stored) toast('Хранилище недоступно — тренировка не сохранится после перезагрузки', 'err');
            lastOk = act.id;
          } catch (e) {
            const msg = e instanceof Error ? e.message : 'Ошибка разбора файла';
            dispatch({ type: 'IMPORT_UPD', id, patch: { status: 'error', error: msg } });
            toast(`«${f.name}»: ${msg}`, 'err');
          }
        }
        if (lastOk) dispatch({ type: 'OPEN', id: lastOk });
      },
    };
  }, []);

  const value = useMemo<Ctx>(() => ({ state, analyses, pmc, athlete, actions }), [state, analyses, pmc, athlete, actions]);
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}