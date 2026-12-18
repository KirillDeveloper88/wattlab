// ─── Вся спортивная математика: NP, IF, TSS, зоны Коггана, MMP, W'bal, PMC ───
import type { Activity, Athlete, Analysis, Uniform, ZoneStat, PmcPoint, WeekAgg, Streams } from '../types';
import { dayStart, DAY, mondayOf, fmtDate, arrMaxOf } from './format';

const nanArr = (n: number) => Array(n).fill(NaN);

function resample(t: number[], v: number[], n: number, maxGap: number): number[] {
  const out = nanArr(n);
  if (!t.length || v.every(x => !isFinite(x))) return out;
  let j = 0;
  for (let i = 0; i < n; i++) {
    while (j < t.length - 1 && t[j + 1] <= i) j++;
    const t0 = t[j], t1 = t[Math.min(j + 1, t.length - 1)];
    const v0 = v[j], v1 = v[Math.min(j + 1, t.length - 1)];
    if (Math.abs(t0 - i) < 0.51 && isFinite(v0)) out[i] = v0;
    else if (i > t0 && i < t1 && t1 - t0 <= maxGap && isFinite(v0) && isFinite(v1))
      out[i] = v0 + (v1 - v0) * ((i - t0) / (t1 - t0));
  }
  return out;
}

// Потолок на длину массивов 1-секундного ресэмплинга. 12 часов не хватало
// бреветам и ультра: NP/кДж/зоны считались по обрезанному куску, а timer — по всему.
// 48 часов покрывает любые реальные тренировки и при этом ограничивает память на
// случай повреждённого файла с огромной длительностью.
export const MAX_UNIFORM_SEC = 48 * 3600;

const uniCache = new WeakMap<Streams, Uniform>();
export function getUniform(s: Streams): Uniform {
  const hit = uniCache.get(s);
  if (hit) return hit;
  const n = s.t.length ? Math.min(MAX_UNIFORM_SEC, Math.ceil(s.t[s.t.length - 1]) + 1) : 0;
  const u: Uniform = {
    n,
    power: resample(s.t, s.power, n, 15), hr: resample(s.t, s.hr, n, 30),
    cadence: resample(s.t, s.cadence, n, 15), speed: resample(s.t, s.speed, n, 15),
    alt: resample(s.t, s.alt, n, 30), dist: resample(s.t, s.dist, n, 30),
    has: {
      power: s.power.some(isFinite), hr: s.hr.some(isFinite), cadence: s.cadence.some(isFinite),
      speed: s.speed.some(isFinite), alt: s.alt.some(isFinite),
    },
  };
  uniCache.set(s, u);
  return u;
}

// скользящее среднее с сохранением NaN-разрывов
function rolling(v: number[], w: number): number[] {
  const n = v.length, out = nanArr(n);
  if (w <= 1) return v.slice();
  let sum = 0, cnt = 0;
  for (let i = 0; i < n; i++) {
    const x = v[i];
    if (isFinite(x)) { sum += x; cnt++; }
    if (i >= w) { const y = v[i - w]; if (isFinite(y)) { sum -= y; cnt--; } }
    if (i >= w - 1 && cnt === w) out[i] = sum / w;
  }
  return out;
}
const validOf = (v: number[]) => v.filter(isFinite);
const mean = (v: number[]) => { const a = validOf(v); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };
const maxOf = (v: number[]) => arrMaxOf(validOf(v));
const meanPos = (v: number[]) => { const a = v.filter(x => isFinite(x) && x > 0.2); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };

export const ZONE_META = [
  { name: 'Восстановление', color: 'var(--z1)' }, { name: 'Выносливость', color: 'var(--z2)' },
  { name: 'Темпо', color: 'var(--z3)' }, { name: 'Порог', color: 'var(--z4)' },
  { name: 'VO2max', color: 'var(--z5)' }, { name: 'Анаэробная', color: 'var(--z6)' },
  { name: 'Нервно-мышечная', color: 'var(--z7)' },
];
export const zoneBounds = (ftp: number) => [0, 0.55, 0.75, 0.90, 1.05, 1.20, 1.50, Infinity].map(f => f * ftp);
const HR_META = [
  { name: 'Лёгкая', color: 'var(--z2)' }, { name: 'Аэробная', color: 'var(--z3)' },
  { name: 'Темпо', color: 'var(--z4)' }, { name: 'Порог', color: 'var(--z5)' }, { name: 'Максимальная', color: 'var(--z6)' },
];

function zoneStats(v: number[], bounds: number[], meta: { name: string; color: string }[], dispBounds: number[]): ZoneStat[] {
  const counts = Array(meta.length).fill(0);
  let total = 0;
  for (const p of v) {
    if (!isFinite(p)) continue;
    total++;
    let z = 0;
    while (z < bounds.length - 2 && p >= bounds[z + 1]) z++;
    counts[z]++;
  }
  return meta.map((m, i) => ({
    zone: i + 1, name: m.name, color: m.color,
    from: Math.round(dispBounds[i]), to: isFinite(dispBounds[i + 1]) ? Math.round(dispBounds[i + 1]) : null,
    seconds: counts[i], pct: total ? (counts[i] / total) * 100 : 0,
  }));
}

const MMP_DURS = [1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 2700, 3600];

const cache = new WeakMap<Activity, { ath: Athlete; an: Analysis }>();

export function analyze(a: Activity, ath: Athlete, range?: [number, number]): Analysis {
  if (!range) {
    const hit = cache.get(a);
    if (hit && hit.ath === ath) return hit.an;
  }
  const full = getUniform(a.streams);
  let u: Uniform = full;
  if (range) {
    const [i0, i1] = [Math.max(0, Math.floor(range[0])), Math.min(full.n - 1, Math.ceil(range[1]))];
    const sl = (v: number[]) => v.slice(i0, i1 + 1);
    u = { n: i1 - i0 + 1, power: sl(full.power), hr: sl(full.hr), cadence: sl(full.cadence), speed: sl(full.speed), alt: sl(full.alt), dist: sl(full.dist), has: full.has };
  }
  const n = u.n;
  const hasPower = full.has.power && validOf(u.power).length > 0;
  const hasHr = full.has.hr && validOf(u.hr).length > 0;

  // базовые
  let timer = range ? n : 0;
  if (!range) for (let i = 1; i < a.streams.t.length; i++) { const dt = a.streams.t[i] - a.streams.t[i - 1]; if (dt > 0 && dt <= 10) timer += dt; }
  if (!timer) timer = a.hintDur ?? n;
  // Если файл длиннее потолка ресэмплинга, не считаем TSS по времени, которое
  // не покрыто массивами: иначе NP/кДж считаются по 48 ч, а TSS — по всем 100 ч.
  if (!range && n >= MAX_UNIFORM_SEC) timer = Math.min(timer, n);
  const elapsed = n || (a.hintDur ?? 0);
  const dv = validOf(u.dist);
  let distance = dv.length ? dv[dv.length - 1] - dv[0] : 0;
  if (!dv.length && full.has.speed) distance = u.speed.reduce((s, v) => s + (isFinite(v) ? v : 0), 0);
  if (!range && !distance && a.hintDist) distance = a.hintDist;

  let ascent = 0, descent = 0;
  if (full.has.alt) {
    const av = validOf(u.alt);
    if (av.length) {
      let ref = av[0];
      for (const x of av) { if (x - ref >= 2) { ascent += x - ref; ref = x; } else if (ref - x >= 2) { descent += ref - x; ref = x; } }
    }
  }

  const avgPower = hasPower ? mean(u.power) : null;
  const maxPower = hasPower ? maxOf(u.power) : null;
  const r30 = rolling(u.power, 30);
  const r30v = validOf(r30);
  const np = hasPower ? (r30v.length ? Math.pow(r30v.reduce((s, x) => s + x ** 4, 0) / r30v.length, 0.25) : avgPower) : null;
  const workKj = hasPower ? validOf(u.power).reduce((s, x) => s + x, 0) / 1000 : null;
  const if_ = np != null ? np / ath.ftp : null;
  let tss: number | null = null; let tssSource: Analysis['tssSource'] = null;
  if (np != null && if_ != null && timer > 0) { tss = (timer * np * if_) / (ath.ftp * 3600) * 100; tssSource = 'power'; }
  else if (!range && a.fitTss != null) { tss = a.fitTss; tssSource = 'file'; }
  else if (hasHr && ath.maxHr > ath.restHr && ath.lthr > ath.restHr) {
    // hrTSS через экспоненциальный TRIMP, нормированный на час при LTHR
    const rOf = (hr: number) => Math.min(1, Math.max(0, (hr - ath.restHr) / (ath.maxHr - ath.restHr)));
    const rate = (r: number) => r * 0.64 * Math.exp(1.92 * r);
    let trimp = 0;
    for (const hr of u.hr) if (isFinite(hr)) trimp += rate(rOf(hr)) / 60;
    const ref = rate(rOf(ath.lthr)) * 60;
    if (ref > 0) { tss = (trimp / ref) * 100; tssSource = 'hr'; }
  }
  const calories = (!range && a.fileCalories != null) ? a.fileCalories : (workKj != null ? Math.round(workKj * 1.05) : null);

  const avgHr = hasHr ? mean(u.hr) : null;
  const maxHr = hasHr ? maxOf(u.hr) : null;
  const avgCadence = full.has.cadence ? meanPos(u.cadence) : null;
  const maxCadence = full.has.cadence ? maxOf(u.cadence) : null;
  const avgSpeed = full.has.speed ? (meanPos(u.speed) ?? 0) * 3.6 : null;
  const maxSpeed = full.has.speed ? (maxOf(u.speed) ?? 0) * 3.6 : null;
  const vi = np != null && avgPower ? np / avgPower : null;
  const ef = np != null && avgHr ? np / avgHr : null;

  let decoupling: number | null = null;
  if (hasPower && hasHr && n >= 1200) {
    const half = Math.floor(n / 2);
    const efOf = (p: number[], h: number[]) => {
      const rv = validOf(rolling(p, 30));
      const npH = rv.length ? Math.pow(rv.reduce((s, x) => s + x ** 4, 0) / rv.length, 0.25) : mean(p);
      const hrH = mean(h);
      return npH != null && hrH ? npH / hrH : null;
    };
    const e1 = efOf(u.power.slice(0, half), u.hr.slice(0, half));
    const e2 = efOf(u.power.slice(half), u.hr.slice(half));
    if (e1 && e2) decoupling = ((e1 - e2) / e1) * 100;
  }

  // W'bal (модель Skiba, дифференциальная)
  const W = ath.wPrime * 1000, cp = ath.ftp;
  const wbal: number[] = nanArr(n);
  let wb = W, wbalMin: number | null = null;
  if (hasPower) {
    for (let i = 0; i < n; i++) {
      const p = isFinite(u.power[i]) ? u.power[i] : 0;
      if (p > cp) wb -= p - cp;
      else { const tau = 546 * Math.exp(-0.01 * (cp - p)) + 316; wb += (W - wb) * (1 - Math.exp(-1 / tau)); }
      wb = Math.min(W, Math.max(0, wb));
      wbal[i] = wb;
      if (wbalMin == null || wb < wbalMin) wbalMin = wb;
    }
  }

  // кривая максимальной средней мощности
  const mmp: { t: number; w: number }[] = [];
  if (hasPower) {
    for (const d of MMP_DURS) {
      if (d > n) break;
      const rv = rolling(u.power, d);
      const mx = maxOf(rv);
      if (mx != null) mmp.push({ t: d, w: mx });
    }
    if (n > 1 && avgPower != null && !mmp.some(m => m.t === n)) mmp.push({ t: n, w: avgPower });
    mmp.sort((x, y) => x.t - y.t);
  }
  const bests = [5, 60, 300, 1200].map(t => mmp.find(m => m.t === t)).filter(Boolean) as { t: number; w: number }[];
  const b20 = mmp.find(m => m.t === 1200);
  const eftp = b20 ? b20.w * 0.95 : null;
  let eftpCp: number | null = null;
  const b3 = mmp.find(m => m.t === 180), b12 = mmp.find(m => m.t === 720);
  if (b3 && b12 && b3.w > b12.w) {
    const wPrimeJ = (b3.w - b12.w) * (180 * 720) / (720 - 180);
    const cpEst = b3.w - wPrimeJ / 180;
    if (cpEst > 80 && cpEst < 600 && wPrimeJ > 4000 && wPrimeJ < 45000) eftpCp = cpEst;
  }

  const zb = zoneBounds(ath.ftp);
  const zones = zoneStats(hasPower ? u.power : [], zb, ZONE_META, zb);
  const hb = [0, 0.81, 0.90, 0.95, 1.00, Infinity].map(f => f * ath.lthr);
  const hrZones = zoneStats(hasHr ? u.hr : [], hb, HR_META, hb);

  const an: Analysis = {
    hasPower, hasHr, elapsed, timer, distance, ascent, descent,
    avgPower, maxPower, np, workKj, calories, if_, tss, tssSource,
    avgHr, maxHr, avgCadence, maxCadence, avgSpeed, maxSpeed,
    vi, ef, decoupling, wbalMin, eftp, eftpCp, zones, hrZones, mmp, bests, u, wbal,
  };
  if (!range) cache.set(a, { ath, an });
  return an;
}

export function buildPmc(items: { start: number; tss: number }[], minDays = 70): PmcPoint[] {
  const today = dayStart(Date.now());
  const first = items.length ? Math.min(...items.map(i => dayStart(i.start))) : today - (minDays - 1) * DAY;
  const startDay = dayStart(Math.min(first, today - (minDays - 1) * DAY));
  const byDay = new Map<number, number>();
  for (const i of items) { const d = dayStart(i.start); byDay.set(d, (byDay.get(d) ?? 0) + i.tss); }
  const out: PmcPoint[] = [];
  let ctl = 0, atl = 0;
  const d = new Date(startDay);
  while (d.getTime() <= today) {
    const day = d.getTime();
    const tss = byDay.get(day) ?? 0;
    ctl += (tss - ctl) / 42;
    atl += (tss - atl) / 7;
    out.push({ day, tss, ctl, atl, tsb: ctl - atl });
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export function weekly(items: { start: number; tss: number; sec: number }[], weeks = 8): WeekAgg[] {
  const cur = mondayOf(Date.now());
  const out: WeekAgg[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const monday = mondayOf(cur - i * 7 * DAY);
    const inW = items.filter(x => mondayOf(x.start) === monday);
    out.push({
      label: fmtDate(monday), monday,
      tss: inW.reduce((s, x) => s + x.tss, 0),
      sec: inW.reduce((s, x) => s + x.sec, 0),
      count: inW.length,
    });
  }
  return out;
}