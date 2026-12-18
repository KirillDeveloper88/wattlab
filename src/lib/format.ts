export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// Math.max(...arr) падает с «Maximum call stack size exceeded» на длинных
// массивах (браузерный лимит ~65k аргументов), а потоки за 48 ч — это 172 800
// точек. Поэтому для потоков используем цикл.
export const arrMax = (v: number[]): number => { let m = -Infinity; for (const x of v) if (x > m) m = x; return m; };
export const arrMin = (v: number[]): number => { let m = Infinity; for (const x of v) if (x < m) m = x; return m; };
export const arrMaxOf = (v: number[]): number | null => { const m = arrMax(v); return isFinite(m) ? m : null; };
export const arrMinOf = (v: number[]): number | null => { const m = arrMin(v); return isFinite(m) ? m : null; };

export const fmtDur = (s: number | null | undefined): string => {
  if (s == null || !isFinite(s)) return '—';
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};
export const fmtDurShort = (s: number): string =>
  s >= 3600 ? `${Math.round(s / 360) / 10}ч` : s >= 60 ? `${Math.round(s / 60)}м` : `${Math.round(s)}с`;

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
export const fmtDate = (ms: number) => { const d = new Date(ms); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const fmtTime = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const fmtDateFull = (ms: number) => `${fmtDate(ms)} ${new Date(ms).getFullYear()}, ${fmtTime(ms)}`;

export const f0 = (v: number | null | undefined) => v == null || !isFinite(v) ? '—' : String(Math.round(v));
export const f1 = (v: number | null | undefined) => v == null || !isFinite(v) ? '—' : (Math.round(v * 10) / 10).toLocaleString('ru-RU');
export const f2 = (v: number | null | undefined) => v == null || !isFinite(v) ? '—' : (Math.round(v * 100) / 100).toLocaleString('ru-RU');
export const sign1 = (v: number) => `${v > 0 ? '+' : ''}${f1(v)}`;

export const dayStart = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const DAY = 86400000;
export const mondayOf = (ms: number) => dayStart(ms) - ((new Date(ms).getDay() + 6) % 7) * DAY;

export const uid = () =>
  (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

export function download(name: string, data: string | Blob, mime = 'text/plain;charset=utf-8') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const sportLabel = (s?: string, sub?: string): string => {
  const subs: Record<string, string> = {
    indoor_cycling: 'Станок', virtual: 'Виртуальная', road: 'Шоссе', mountain: 'МТБ',
    track_cycling: 'Трек', spin: 'Спиннинг', treadmill: 'Дорожка', street: 'Улица', trail: 'Трейл',
  };
  if (sub && subs[sub]) return subs[sub];
  const m: Record<string, string> = {
    cycling: 'Велосипед', running: 'Бег', swimming: 'Плавание', walking: 'Ходьба',
    rowing: 'Гребля', hiking: 'Хайкинг', generic: 'Тренировка', training: 'Тренировка',
    fitness_equipment: 'Тренажёр',
  };
  return (s && m[s]) || s || 'Тренировка';
};