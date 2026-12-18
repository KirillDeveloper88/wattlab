// ─── Умный CSV-парсер: авто-разделитель, алиасы колонок, единицы, время ───
import type { Activity, MetaField, Streams, LapInfo } from '../types';
import { uid, f1, f2, arrMaxOf, arrMinOf } from './format';

function splitLine(line: string, delim: string): string[] {
  const out: string[] = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === delim && !q) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-zа-я0-9]/g, '');
// Алиас совпадает целиком, либо является префиксом заголовка только если он достаточно
// длинный: иначе однобуквенные 't' и короткие 'hr'/'km' ловят temperature, hrv, kmh и т.п.
const aliasHit = (n: string, a: string) => n === a || (a.length >= 4 && n.startsWith(a));
const ALIASES: Record<string, string[]> = {
  time: ['time', 'secs', 'seconds', 'second', 'elapsed', 'elapsedtime', 'timeoffset', 'offset', 'duration', 'timestamp', 'datetime', 'date', 't', 'время', 'сек'],
  power: ['power', 'watts', 'watt', 'powerw', 'powerwatts', 'poweroriginal', 'pwr', 'мощность', 'ватт'],
  hr: ['hr', 'heartrate', 'heart', 'bpm', 'heartratebpm', 'heartrateoriginal', 'pulse', 'чсс', 'пульс'],
  cadence: ['cadence', 'cad', 'rpm', 'cadencerpm', 'cadenceoriginal', 'каденс'],
  speed: ['speed', 'kph', 'kmh', 'speedkmh', 'speedkph', 'speedoriginal', 'velocity', 'speedms', 'mps', 'speedmph', 'скорость'],
  dist: ['distance', 'dist', 'distanceoriginal', 'km', 'meters', 'distancem', 'distancekm', 'дистанция'],
  alt: ['alt', 'altitude', 'elevation', 'altitudem', 'altitudeoriginal', 'elev', 'высота'],
  temp: ['temp', 'temperature', 'tempc', 'температура'],
  lat: ['lat', 'latitude', 'positionlat'], lon: ['lon', 'lng', 'longitude', 'positionlong'],
  lap: ['lap', 'lapnumber', 'interval', 'круг'],
};
function parseNum(s: string, commaDecimal: boolean): number {
  if (!s) return NaN;
  const v = parseFloat(commaDecimal ? s.replace(',', '.') : s);
  return isFinite(v) ? v : NaN;
}
function parseTimeCell(s: string): number {
  const n = Number(s.replace(',', '.'));
  if (isFinite(n) && s.trim() !== '') return n;
  const hm = s.match(/^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (hm) return +hm[1] * 3600 + +hm[2] * 60 + parseFloat(hm[3]);
  const ms = s.match(/^(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (ms) return +ms[1] * 60 + parseFloat(ms[2]);
  const d = Date.parse(s);
  if (!isNaN(d)) return d / 1000;
  return NaN;
}
const median = (a: number[]) => { const v = a.filter(x => isFinite(x)).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : NaN; };

export function csvToActivity(text: string, fileName: string, lastModified: number): Activity {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim() !== '');
  if (lines.length < 3) throw new Error('В CSV слишком мало строк');
  const delim = [',', ';', '\t'].map(d => ({ d, n: splitLine(lines[0], d).length })).sort((a, b) => b.n - a.n)[0].d;
  const commaDecimal = delim === ';';
  let hIdx = -1;
  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const cells = splitLine(lines[i], delim);
    const nonNum = cells.filter(c => c !== '' && isNaN(parseNum(c, commaDecimal)) && isNaN(Date.parse(c)) && !/^\d+:\d/.test(c)).length;
    if (cells.length >= 2 && nonNum >= Math.max(2, Math.floor(cells.length / 2))) { hIdx = i; break; }
  }
  if (hIdx < 0) throw new Error('Не найден заголовок CSV с названиями колонок');
  const header = splitLine(lines[hIdx], delim);
  const rows = lines.slice(hIdx + 1).map(l => splitLine(l, delim)).filter(r => r.length >= 2);
  if (!rows.length) throw new Error('После заголовка нет данных');

  const colOf: Record<string, number> = {};
  const used = new Set<number>();
  header.forEach((h, i) => {
    const n = norm(h);
    for (const key of Object.keys(ALIASES)) {
      if (colOf[key] == null && ALIASES[key].some(a => aliasHit(n, a))) { colOf[key] = i; used.add(i); break; }
    }
  });
  const cols = rows[0].length;
  const colVals: number[][] = Array.from({ length: cols }, () => []);
  const timeRaw: string[] = [];
  for (const r of rows) {
    for (let i = 0; i < cols; i++) colVals[i].push(parseNum(r[i] ?? '', commaDecimal));
    if (colOf.time != null) timeRaw.push(r[colOf.time] ?? '');
  }
  // время → секунды от старта
  let t: number[] = [];
  let absStart: number | null = null;
  if (colOf.time != null) {
    const first = timeRaw[0];
    const isAbs = /date|timestamp/i.test(header[colOf.time]) || isNaN(Number(first.replace(',', '.'))) && Date.parse(first) > 1e8 || Number(first) > 1e9;
    t = timeRaw.map(parseTimeCell);
    if (t.some(v => !isFinite(v))) throw new Error('Не удалось разобрать колонку времени');
    if (isAbs) {
      const asMs = t[0] > 1e12 ? t[0] : t[0] * 1000;
      absStart = asMs;
      t = t.map(v => (v > 1e12 ? v : v * 1000) - asMs).map(v => v / 1000);
    } else t = t.map(v => v - t[0]);
  } else t = rows.map((_, i) => i);
  const n = t.length;
  const dts = t.slice(1).map((v, i) => v - t[i]).filter(v => v > 0);
  const rate = median(dts) || 1;

  const get = (key: string): number[] => colOf[key] != null ? colVals[colOf[key]] : Array(n).fill(NaN);

  // ─── Единицы скорости ───
  // Раньше «median > 20 → км/ч» превращало подъём 12–15 км/ч в 48 км/ч (читался
  // как м/с). Теперь: явная единица в заголовке → доверяем; иначе по умолчанию
  // км/ч (так в подавляющем большинстве выгрузок), а м/с — только если значения
  // физически невозможны для км/ч.
  let speed = get('speed');
  let speedUnit: 'kmh' | 'mph' | 'ms' | 'assumed-kmh' | null = null;
  if (colOf.speed != null) {
    const h = norm(header[colOf.speed]);
    const med = median(speed);
    const declared =
      h.includes('mph') ? 'mph'
      : h.includes('kph') || h.includes('kmh') || h.includes('kmperhour') ? 'kmh'
      : h.includes('mps') || h.endsWith('ms') || h.includes('meterspersecond') ? 'ms'
      : null;
    if (declared === 'mph') { speed = speed.map(v => v * 0.44704); speedUnit = 'mph'; }
    else if (declared === 'kmh') { speed = speed.map(v => v / 3.6); speedUnit = 'kmh'; }
    else if (declared === 'ms') { speedUnit = 'ms'; }
    else if (med > 0) {
      // Внутри скорость хранится в м/с, поэтому «это км/ч» означает деление на 3.6.
      // Без единиц в заголовке по умолчанию считаем км/ч (так в подавляющем
      // большинстве выгрузок) и оставляем м/с только если значения невозможны
      // для км/ч: 90 км/ч — предел реального спуска, выше — уже м/с.
      const maxVal = arrMaxOf(speed) ?? 0;
      if (maxVal > 90) speedUnit = 'ms';
      else { speed = speed.map(v => v / 3.6); speedUnit = 'assumed-kmh'; }
    }
  }

  // ─── Единицы дистанции ───
  let dist = get('dist');
  let toMeters = 1;
  let distUnit: 'km' | 'm' | 'assumed' | null = null;
  if (colOf.dist != null) {
    const h = norm(header[colOf.dist]);
    const vals = dist.filter(isFinite);
    const mx = arrMaxOf(vals) ?? NaN;
    const declaredKm = h.includes('km') && !h.includes('kmh');
    const declaredM = !declaredKm && (h.includes('meters') || h.endsWith('m') || h.includes('metres'));

    if (declaredKm) { toMeters = 1000; distUnit = 'km'; }
    else if (declaredM) distUnit = 'm';
    else if (isFinite(mx) && mx > 0) {
      // Единицы нет — сверяем порядок с интегралом скорости: путь по спидометру
      // за то же время самый надёжный ориентир. Раньше условие «mx < 500 → км»
      // превращало короткую поездку 9 м в 9 км.
      const span = t.length > 1 ? t[t.length - 1] - t[0] : 0;
      let expected = 0;
      let speedSeen = 0;
      for (let i = 1; i < n; i++) {
        if (!isFinite(speed[i])) continue;
        speedSeen++;
        expected += speed[i] * (t[i] - t[i - 1]);
      }
      if (speedSeen >= Math.max(2, n * 0.5) && expected > 0) {
        const asM = Math.abs(mx - expected) / expected;
        const asKm = Math.abs(mx * 1000 - expected) / expected;
        toMeters = asKm < asM ? 1000 : 1;
        distUnit = 'assumed';
      } else if (span > 0) {
        // Скорости нет — проверяем физическую возможность: 40 м/с (144 км/ч)
        // это предел даже для спуска, значит «метры» дали бы невозможную скорость.
        const implied = mx / span; // единиц в секунду
        if (implied > 40) { toMeters = 1000; distUnit = 'assumed'; }
        else if (span > 300 && mx < 500) { toMeters = 1000; distUnit = 'assumed'; }
        else distUnit = 'm';
      } else {
        distUnit = 'm';
      }
    }
    if (toMeters !== 1) dist = dist.map(v => v * toMeters);
    const inc = dist.filter(isFinite);
    const nonDecreasing = inc.every((v, i) => i === 0 || v >= inc[i - 1] - 1e-6);
    if (!nonDecreasing) { let acc = 0; dist = dist.map(v => acc += isFinite(v) ? v : 0); }
  }
  const s: Streams = {
    t, power: get('power'), hr: get('hr'), cadence: get('cadence'), speed, dist, alt: get('alt'), temp: get('temp'),
  };
  if (s.dist.every(v => isNaN(v)) && s.speed.some(isFinite)) {
    let acc = 0;
    for (let i = 0; i < n; i++) { if (i) acc += (isNaN(s.speed[i]) ? 0 : s.speed[i]) * (t[i] - t[i - 1]); s.dist[i] = acc; }
  }
  // круги
  const laps: LapInfo[] = [];
  if (colOf.lap != null) {
    const lv = colVals[colOf.lap];
    let startI = 0;
    const pushLap = (i0: number, i1: number) => {
      if (i1 - i0 < 2) return;
      const mean = (a: number[], pos = false) => { const v = a.slice(i0, i1).filter(x => isFinite(x) && (!pos || x > 0)); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
      const max = (a: number[]) => arrMaxOf(a.slice(i0, i1).filter(isFinite));
      laps.push({
        start: t[i0], duration: t[i1 - 1] - t[i0] + rate,
        distance: (isFinite(s.dist[i1 - 1]) && isFinite(s.dist[i0])) ? s.dist[i1 - 1] - s.dist[i0] : 0,
        avgPower: mean(s.power), maxPower: max(s.power), avgHr: mean(s.hr), maxHr: max(s.hr), avgCadence: mean(s.cadence, true),
      });
    };
    for (let i = 1; i < n; i++) if (lv[i] !== lv[startI]) { pushLap(startI, i); startI = i; }
    pushLap(startI, n);
  }
  const meta: MetaField[] = [
    { group: 'CSV', label: 'Разделитель', value: delim === '\t' ? 'TAB' : delim },
    { group: 'CSV', label: 'Строк данных', value: String(n) },
    { group: 'CSV', label: 'Шаг записи', value: `${f2(rate)} с` },
  ];
  // Показываем принятые допущения по единицам: пользователь должен видеть,
  // что скорость/дистанция были угаданы по порядку величины, а не прочитаны.
  const unitLabels: Record<string, string> = {
    kmh: 'км/ч (из заголовка)', mph: 'миль/ч → м/с', ms: 'м/с',
    'assumed-kmh': 'км/ч (предположение по диапазону)',
  };
  if (speedUnit) meta.push({ group: 'Единицы', label: 'Скорость', value: unitLabels[speedUnit] ?? speedUnit });
  if (distUnit) meta.push({
    group: 'Единицы', label: 'Дистанция',
    value: distUnit === 'assumed' ? (toMeters === 1000 ? 'км → м (сверено со скоростью)' : 'м (сверено со скоростью)') : distUnit === 'km' ? 'км → м' : 'м',
  });
  header.forEach((h, i) => {
    const key = Object.keys(colOf).find(k => colOf[k] === i);
    meta.push({ group: 'Колонки CSV', label: h, value: key ? `→ ${key}` : 'не распознана' });
    if (!used.has(i)) {
      const v = colVals[i].filter(isFinite);
      if (v.length > n * 0.5) meta.push({ group: 'Колонки CSV', label: `${h} · мин / сред / макс`, value: `${f1(arrMinOf(v) ?? NaN)} / ${f1(v.reduce((a, b) => a + b, 0) / v.length)} / ${f1(arrMaxOf(v) ?? NaN)}` });
    }
  });
  for (let i = 0; i < hIdx; i++) {
    const c = splitLine(lines[i], delim);
    if (c.length >= 2 && c[0]) meta.push({ group: 'Заголовок файла', label: c[0], value: c.slice(1).join(' ') });
  }
  const elapsed = t[n - 1] + rate;
  return {
    id: uid(), name: fileName.replace(/\.csv$/i, '').replace(/[_-]+/g, ' '),
    source: 'csv', sport: 'cycling',
    start: absStart ?? (lastModified ? lastModified - elapsed * 1000 : Date.now() - elapsed * 1000),
    streams: s, laps, meta, hintDur: elapsed,
    hintDist: isFinite(s.dist[n - 1]) ? s.dist[n - 1] : 0,
  };
}

export function makeSampleCsv(): string {
  const rows = ['secs,watts,heart_rate,cadence,speed_kmh,distance_km,altitude_m'];
  let hr = 95, dist = 0, alt = 120;
  for (let i = 0; i < 1500; i++) {
    let p = 140;
    if (i >= 300 && i < 1380) { const k = Math.floor((i - 300) / 360); const ph = (i - 300) % 360; p = ph < 240 ? 285 + k * 5 : 110; }
    if (i >= 1380) p = 100;
    p = Math.round(p + Math.sin(i / 7) * 8 + (Math.random() - 0.5) * 10);
    hr += (Math.min(184, 60 + p * 0.42) - hr) / 40;
    const v = Math.max(0, Math.cbrt(p / 0.22)) / 3.6 * 3.6;
    dist += v / 3600 * 3.6; alt += Math.sin(i / 200) * 0.05;
    rows.push(`${i},${p},${Math.round(hr)},${p > 20 ? 88 : 0},${(v * 3.6).toFixed(1)},${dist.toFixed(2)},${alt.toFixed(1)}`);
  }
  return rows.join('\n');
}