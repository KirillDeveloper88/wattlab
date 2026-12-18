// ─── Детерминированный генератор демо-истории (9 недель тренировок) ───
import type { Activity, Athlete, Streams, LapInfo, MetaField } from '../types';
import { dayStart, DAY, mondayOf, fmtDur } from './format';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
interface Block { dur: number; f: number; label?: string; sprint?: boolean; }

function plan(kind: string, rnd: () => number, vol: number): Block[] {
  const B: Block[] = [];
  const wu = (m: number) => B.push({ dur: m * 60, f: 0.55, label: 'Разминка' });
  const cd = (m: number) => B.push({ dur: m * 60, f: 0.42, label: 'Заминка' });
  switch (kind) {
    case 'vo2':
      wu(12);
      for (let i = 0; i < 5; i++) { B.push({ dur: 240, f: 1.13 + rnd() * 0.05, label: `Интервал ${i + 1}` }); B.push({ dur: 240, f: 0.45, label: 'Отдых' }); }
      cd(8); break;
    case 'sweetspot':
      wu(10);
      for (let i = 0; i < 3; i++) { B.push({ dur: 900, f: 0.88 + rnd() * 0.05, label: `Sweet Spot ${i + 1}` }); B.push({ dur: 300, f: 0.5, label: 'Отдых' }); }
      cd(6); break;
    case 'tempo':
      wu(10);
      for (let i = 0; i < 2; i++) { B.push({ dur: 1200, f: 0.78 + rnd() * 0.06, label: `Темпо ${i + 1}` }); B.push({ dur: 300, f: 0.5, label: 'Отдых' }); }
      cd(8); break;
    case 'sprints':
      wu(15);
      for (let i = 0; i < 8; i++) { B.push({ dur: 15, f: 4.6 + rnd() * 1.2, label: `Спринт ${i + 1}`, sprint: true }); B.push({ dur: 285, f: 0.45, label: 'Отдых' }); }
      cd(10); break;
    case 'endurance': {
      wu(15);
      B.push({ dur: Math.round((110 + rnd() * 50) * 60 * vol), f: 0.63 + rnd() * 0.07, label: 'Z2 длительная' });
      cd(10); break;
    }
    case 'recovery':
      B.push({ dur: Math.round(45 * 60 * vol), f: 0.44 + rnd() * 0.06, label: 'Восстановление' }); break;
    case 'test':
      wu(15);
      for (let i = 0; i < 3; i++) { B.push({ dur: 60, f: 0.95 + i * 0.1, label: 'Активация' }); B.push({ dur: 120, f: 0.45, label: 'Отдых' }); }
      B.push({ dur: 300, f: 0.45, label: 'Отдых' });
      B.push({ dur: 1200, f: 1.045, label: 'Тест 20 минут' });
      cd(10); break;
  }
  return B;
}

const NAMES: Record<string, string> = {
  vo2: 'VO2max · 5×4′', sweetspot: 'Sweet Spot · 3×15′', tempo: 'Темпо · 2×20′',
  sprints: 'Спринты · 8×15″', endurance: 'Длительная Z2', recovery: 'Восстановительная', test: 'Тест FTP · 20′',
};

function speedFor(p: number, grade: number, weight: number, vPrev: number): number {
  if (p < 5) return Math.max(0, vPrev - 0.12);
  const m = weight + 9, crr = 0.005, cda = 0.32, rho = 1.2, g = 9.81;
  let lo = 0, hi = 25;
  const pw = p * 0.97;
  for (let i = 0; i < 18; i++) {
    const v = (lo + hi) / 2;
    const need = (crr * m * g + 0.5 * rho * cda * v * v + m * g * grade) * v;
    if (need < pw) lo = v; else hi = v;
  }
  return (lo + hi) / 2;
}

function synth(kind: string, ath: Athlete, seed: number, vol: number, indoor: boolean): { s: Streams; laps: LapInfo[]; kj: number } {
  const rnd = mulberry32(seed);
  const blocks = plan(kind, rnd, vol);
  const s: Streams = { t: [], power: [], hr: [], cadence: [], speed: [], dist: [], alt: [], temp: [] };
  const laps: LapInfo[] = [];
  let e = 0, hr = ath.restHr + 18, v = 0, dist = 0, alt = indoor ? 84 : 110 + rnd() * 90, t = 0, kj = 0;
  const baseAlt = alt;
  for (const b of blocks) {
    const i0 = s.t.length;
    let lp = 0, lpN = 0, lhr = 0, lhrN = 0, lmax = 0, lhmax = 0, lc = 0, lcN = 0;
    const d0 = dist;
    for (let k = 0; k < b.dur; k++, t++) {
      e = e * 0.92 + (rnd() - 0.5) * 0.07;
      let f = b.f * (1 + e);
      if (kind === 'endurance' && !b.label?.includes('Разминка') && !b.label?.includes('Заминка')) {
        f += 0.05 * Math.sin(t / 480) + (rnd() < 0.002 ? 0.45 : 0);
      }
      if (kind === 'test' && b.label?.includes('Тест') && k > 1000) f *= 0.975;
      let p = Math.max(0, Math.round(f * ath.ftp));
      if (!indoor && !b.sprint && p > 30 && rnd() < 0.003) p = 0;
      const grade = indoor ? 0 : 0.012 * Math.sin(t / 700 + seed) + 0.008 * Math.sin(t / 230);
      v = speedFor(p, grade, ath.weight, v);
      dist += v; kj += p / 1000;
      if (!indoor) alt += v * grade; else alt = baseAlt;
      const ratio = Math.min(0.97, 0.30 + 0.58 * Math.pow(p / ath.ftp, 1.35));
      const drift = Math.min(8, (t / 3600) * 4);
      const target = ath.restHr + (ath.maxHr - ath.restHr) * ratio + drift;
      hr += (target - hr) * (1 - Math.exp(-1 / 45));
      const hrV = Math.round(hr + (rnd() - 0.5) * 2);
      const cad = p > 20 ? Math.round(b.sprint ? 105 + rnd() * 12 : 84 + rnd() * 10) : 0;
      s.t.push(t); s.power.push(p); s.hr.push(hrV); s.cadence.push(cad);
      s.speed.push(Math.round(v * 100) / 100); s.dist.push(Math.round(dist)); s.alt.push(Math.round(alt * 10) / 10);
      s.temp.push(indoor ? 21 : Math.round(17 + 3 * Math.sin(t / 3000)));
      lp += p; lpN++; lmax = Math.max(lmax, p);
      if (hrV > 0) { lhr += hrV; lhrN++; lhmax = Math.max(lhmax, hrV); }
      if (cad > 0) { lc += cad; lcN++; }
    }
    laps.push({
      start: i0, duration: b.dur, distance: dist - d0,
      avgPower: lpN ? lp / lpN : null, maxPower: lmax || null,
      avgHr: lhrN ? lhr / lhrN : null, maxHr: lhmax || null, avgCadence: lcN ? lc / lcN : null,
    });
  }
  return { s, laps, kj };
}

export function generateDemo(ath: Athlete): Activity[] {
  const now = Date.now();
  const anchor = dayStart(now);
  const curMon = mondayOf(anchor);
  const out: Activity[] = [];
  const rndGlobal = mulberry32(20261219);
  for (let w = 8; w >= 0; w--) {
    const monday = curMon - w * 7 * DAY;
    const recoveryWeek = w % 4 === 3;
    const vol = (0.78 + (8 - w) * 0.05) * (recoveryWeek ? 0.62 : 1);
    const days: { dow: number; kind: string; hour: number; indoor: boolean }[] = [
      { dow: 1, kind: w % 2 === 0 ? 'vo2' : 'sweetspot', hour: 7, indoor: true },
      { dow: 3, kind: w % 2 === 0 ? 'tempo' : 'sprints', hour: 18, indoor: w % 2 === 0 },
      { dow: 5, kind: w === 5 ? 'test' : 'endurance', hour: 9, indoor: w === 5 },
      { dow: 6, kind: 'recovery', hour: 10, indoor: false },
    ];
    for (const d of days) {
      if (recoveryWeek && d.dow === 3) continue;
      if (rndGlobal() < 0.08 && d.kind !== 'test') continue;
      const start = monday + d.dow * DAY + d.hour * 3600000 + Math.floor(rndGlobal() * 40) * 60000;
      if (start > now - 1800000) continue;
      const seed = 7000 + w * 10 + d.dow;
      const { s, laps, kj } = synth(d.kind, ath, seed, vol, d.indoor);
      const device = d.indoor ? 'Wahoo KICKR' : 'Garmin Edge 840';
      const meta: MetaField[] = [
        { group: 'Сессия', label: 'sport', value: 'cycling' },
        { group: 'Сессия', label: 'sub_sport', value: d.indoor ? 'indoor_cycling' : 'road' },
        { group: 'Сессия', label: 'threshold_power', value: String(ath.ftp), unit: 'Вт' },
        { group: 'Сессия', label: 'total_calories', value: String(Math.round(kj * 1.05)), unit: 'ккал' },
        { group: 'Сессия', label: 'total_work', value: String(Math.round(kj)), unit: 'кДж' },
        { group: 'Устройство', label: 'manufacturer', value: device },
        { group: 'Демо', label: 'Тип тренировки', value: NAMES[d.kind] ?? d.kind },
        { group: 'Демо', label: 'Происхождение', value: 'Сгенерированные демо-данные' },
      ];
      out.push({
        id: `demo-${w}-${d.dow}`, name: NAMES[d.kind] ?? d.kind, source: 'demo',
        sport: 'cycling', subSport: d.indoor ? 'indoor_cycling' : 'road',
        start, device, streams: s, laps, meta, kind: d.kind,
        fileCalories: Math.round(kj * 1.05), fileFtp: ath.ftp,
        hintDur: s.t.length, hintDist: s.dist[s.dist.length - 1] ?? 0,
      });
    }
  }
  return out.sort((a, b) => b.start - a.start);
}

export const demoDurLabel = fmtDur;