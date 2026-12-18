import { describe, expect, it } from 'vitest';
import { csvToActivity, makeSampleCsv } from '../src/lib/csv';
import { analyze } from '../src/lib/metrics';
import { ATHLETE } from './helpers/fitFixture';

const colMap = (a: ReturnType<typeof csvToActivity>) =>
  Object.fromEntries(a.meta.filter(m => m.group === 'Колонки CSV').map(m => [m.label, m.value]));

describe('csvToActivity: автоопределение формата', () => {
  it('определяет разделители , ; и TAB', () => {
    const body = (d: string) => [`secs${d}power${d}hr`, `0${d}200${d}120`, `1${d}210${d}121`].join('\n');

    for (const d of [',', ';', '\t']) {
      const a = csvToActivity(body(d), `x.csv`, Date.now());
      expect(a.streams.power).toEqual([200, 210]);
      expect(a.streams.hr).toEqual([120, 121]);
    }
  });

  it('понимает запятую как десятичный разделитель при ";"', () => {
    const a = csvToActivity(['time;power;speed_kmh', '0;200;8,5', '1;210;8,6'].join('\n'), 'x.csv', Date.now());

    expect(a.streams.power).toEqual([200, 210]);
    expect(a.streams.speed[0]).toBeCloseTo(8.5 / 3.6, 5);
  });

  it('сохраняет мета-строки перед заголовком', () => {
    const csv = ['Date,2026-12-19', 'FTP,270', 'secs,power', '0,200', '1,210'].join('\n');
    const a = csvToActivity(csv, 'x.csv', Date.now());

    expect(a.streams.power).toEqual([200, 210]);
    expect(a.meta.some(m => m.group === 'Заголовок файла' && m.label === 'Date' && m.value === '2026-12-19')).toBe(true);
    expect(a.meta.some(m => m.group === 'Заголовок файла' && m.label === 'FTP' && m.value === '270')).toBe(true);
  });

  // Известное ограничение: строка из двух текстовых ячеек до шапки принимается
  // за заголовок. Фиксируем текущее поведение, чтобы изменение было заметно.
  it('две текстовые ячейки до шапки принимаются за заголовок (ограничение)', () => {
    const a = csvToActivity(['Athlete,Тест', 'secs,power', '0,200', '1,210'].join('\n'), 'x.csv', Date.now());

    expect(a.streams.power.every(v => isNaN(v))).toBe(true);
  });

  it('кавычки и удвоенные кавычки внутри ячейки', () => {
    const a = csvToActivity(['name,secs,power', '"a,b",0,200', '"say ""hi""",1,210'].join('\n'), 'x.csv', Date.now());

    expect(a.streams.power).toEqual([200, 210]);
  });

  it('время: секунды, hh:mm:ss и mm:ss', () => {
    const secs = csvToActivity(['secs,power', '0,200', '30,210'].join('\n'), 'x.csv', Date.now());
    const hms = csvToActivity(['time,power', '0:00:00,200', '0:00:30,210'].join('\n'), 'x.csv', Date.now());
    const ms = csvToActivity(['time,power', '00:00,200', '00:30,210'].join('\n'), 'x.csv', Date.now());

    expect(secs.streams.t).toEqual([0, 30]);
    expect(hms.streams.t).toEqual([0, 30]);
    expect(ms.streams.t).toEqual([0, 30]);
  });

  it('абсолютные timestamp → секунды от старта и реальная дата', () => {
    const a = csvToActivity(['timestamp,power', '2026-12-19T10:00:00Z,200', '2026-12-19T10:00:30Z,210'].join('\n'), 'x.csv', Date.now());

    expect(a.streams.t).toEqual([0, 30]);
    expect(a.start).toBe(Date.parse('2026-12-19T10:00:00Z'));
  });

  it('строит круги по колонке lap', () => {
    const rows = ['secs,power,lap'];
    for (let i = 0; i < 60; i++) rows.push(`${i},${i < 30 ? 200 : 300},${i < 30 ? 1 : 2}`);
    const a = csvToActivity(rows.join('\n'), 'x.csv', Date.now());

    expect(a.laps).toHaveLength(2);
    expect(a.laps[0].avgPower).toBeCloseTo(200, 5);
    expect(a.laps[1].avgPower).toBeCloseTo(300, 5);
  });
});

describe('csvToActivity: алиасы колонок', () => {
  // Регресс: однобуквенный алиас 't' + startsWith() превращали temperature во время.
  it('temperature не становится колонкой времени', () => {
    const a = csvToActivity(['temperature,torque,power,heart_rate', '32,50,200,120', '33,52,205,122', '34,54,210,124'].join('\n'), 'x.csv', Date.now());
    const m = colMap(a);

    expect(m['temperature']).toBe('→ temp');
    expect(m['torque']).toBe('не распознана');
    expect(m['power']).toBe('→ power');
    expect(m['heart_rate']).toBe('→ hr');
    // время синтетическое, а не 32 °C
    expect(a.streams.t).toEqual([0, 1, 2]);
  });

  it('hrv не путается с ЧСС', () => {
    const a = csvToActivity(['secs,power,hrv', '0,200,55', '1,210,56'].join('\n'), 'x.csv', Date.now());

    expect(colMap(a)['hrv']).toBe('не распознана');
    expect(a.streams.hr.every(v => isNaN(v))).toBe(true);
  });

  it('распознаёт составные заголовки', () => {
    const m = colMap(csvToActivity(
      ['time (sec),power_w,heart_rate_bpm,cadence_rpm,speed_kmh,distance_km,altitude_m', '0,200,120,90,30,0,100', '1,210,121,90,30,0.008,100'].join('\n'),
      'x.csv', Date.now(),
    ));

    expect(m['time (sec)']).toBe('→ time');
    expect(m['power_w']).toBe('→ power');
    expect(m['heart_rate_bpm']).toBe('→ hr');
    expect(m['cadence_rpm']).toBe('→ cadence');
    expect(m['speed_kmh']).toBe('→ speed');
    expect(m['distance_km']).toBe('→ dist');
    expect(m['altitude_m']).toBe('→ alt');
  });

  it('timestamp остаётся временем', () => {
    const m = colMap(csvToActivity(['timestamp,power', '2026-12-19T10:00:00Z,200', '2026-12-19T10:00:01Z,210'].join('\n'), 'x.csv', Date.now()));

    expect(m['timestamp']).toBe('→ time');
  });
});

describe('csvToActivity: единицы', () => {
  it('speed_kmh → м/с, speed_mph → м/с', () => {
    const kmh = csvToActivity(['secs,speed_kmh', '0,36', '1,36'].join('\n'), 'x.csv', Date.now());
    const mph = csvToActivity(['secs,speed_mph', '0,10', '1,10'].join('\n'), 'x.csv', Date.now());

    expect(kmh.streams.speed[0]).toBeCloseTo(10, 5);
    expect(mph.streams.speed[0]).toBeCloseTo(4.4704, 4);
  });

  // Регресс: правило «median > 20 → км/ч» читало подъём 12–15 км/ч как м/с
  // и показывало 48 км/ч вместо 13.
  it('скорость без единицы в заголовке трактуется как км/ч', () => {
    const climb = csvToActivity(['secs,power,speed', '0,200,12', '1,200,13', '2,200,14', '3,200,15'].join('\n'), 'x.csv', Date.now());
    const flat = csvToActivity(['secs,power,speed', '0,200,30', '1,200,30', '2,200,30'].join('\n'), 'x.csv', Date.now());

    expect(climb.streams.speed[0]).toBeCloseTo(12 / 3.6, 5); // 12 км/ч, не 43
    expect(flat.streams.speed[0]).toBeCloseTo(30 / 3.6, 5);  // 30 км/ч, не 108
  });

  it('скорость без единиц выше 90 трактуется как м/с', () => {
    // 120 «единиц» не может быть км/ч на велосипеде, но 120 м/с = 432 км/ч тоже
    // невозможно; таких данных в реальности нет, проверяем только устойчивость.
    const a = csvToActivity(['secs,speed', '0,120', '1,120'].join('\n'), 'x.csv', Date.now());

    expect(Number.isFinite(a.streams.speed[0])).toBe(true);
    expect(a.meta.some(m => m.group === 'Единицы' && m.label === 'Скорость')).toBe(true);
  });

  it('записывает принятые допущения по единицам в метаданные', () => {
    const explicit = csvToActivity(['secs,speed_kmh', '0,30', '1,30'].join('\n'), 'x.csv', Date.now());
    const assumed = csvToActivity(['secs,speed', '0,30', '1,30'].join('\n'), 'x.csv', Date.now());

    expect(explicit.meta.find(m => m.label === 'Скорость')?.value).toBe('км/ч (из заголовка)');
    expect(assumed.meta.find(m => m.label === 'Скорость')?.value).toMatch(/предположение/);
  });

  it('distance_km → метры', () => {
    const a = csvToActivity(['secs,distance_km', '0,0', '1,1.5'].join('\n'), 'x.csv', Date.now());

    expect(a.streams.dist[1]).toBeCloseTo(1500, 5);
  });

  // Регресс: условие «mx < 500 → это км» превращало поездку 9 м в 9 км.
  it('короткая дистанция без единиц остаётся в метрах', () => {
    const a = csvToActivity(['secs,power,distance', '0,200,0', '1,200,3', '2,200,6', '3,200,9'].join('\n'), 'x.csv', Date.now());

    expect(a.streams.dist[3]).toBe(9);
    expect(a.hintDist).toBe(9);
  });

  it('дистанция без единиц сверяется со скоростью', () => {
    // 30 км/ч за 1800 с = 15000 м; колонка 15 → значит это километры
    const a = csvToActivity(['secs,speed_kmh,distance', '0,30,0', '900,30,7.5', '1800,30,15'].join('\n'), 'x.csv', Date.now());

    expect(a.streams.dist[2]).toBeCloseTo(15000, 0);
    expect(a.meta.find(m => m.label === 'Дистанция')?.value).toMatch(/сверено/);
  });

  it('восстанавливает монотонную дистанцию из кумулятивной', () => {
    const a = csvToActivity(['secs,distance_m', '0,0', '1,8', '2,16'].join('\n'), 'x.csv', Date.now());

    expect(a.streams.dist).toEqual([0, 8, 16]);
  });
});

describe('makeSampleCsv', () => {
  // Регресс: f1/f2 форматировали по ru-RU (запятая) при разделителе ',' — колонки разъезжались.
  it('каждая строка содержит ровно 7 колонок', () => {
    const rows = makeSampleCsv().split('\n');

    expect(rows[0]).toBe('secs,watts,heart_rate,cadence,speed_kmh,distance_km,altitude_m');
    for (const r of rows) expect(r.split(',')).toHaveLength(7);
  });

  it('не содержит запятых как десятичного разделителя', () => {
    const rows = makeSampleCsv().split('\n').slice(1);

    for (const r of rows) {
      const speed = r.split(',')[4];
      expect(speed).toMatch(/^\d+(\.\d+)?$/);
    }
  });

  it('после ре-импорта даёт правдоподобную тренировку', () => {
    const a = csvToActivity(makeSampleCsv(), 'sample.csv', Date.now());
    const an = analyze(a, ATHLETE);

    expect(a.streams.t).toHaveLength(1500);
    expect(an.avgSpeed!).toBeGreaterThan(25);
    expect(an.avgSpeed!).toBeLessThan(45);
    expect(an.distance / 1000).toBeGreaterThan(10);
    expect(an.distance / 1000).toBeLessThan(30);
  });

  it('дистанция из колонки ≈ интеграл скорости', () => {
    const a = csvToActivity(makeSampleCsv(), 'sample.csv', Date.now());
    const an = analyze(a, ATHLETE);
    const col = a.streams.dist[a.streams.dist.length - 1];

    expect(Math.abs(an.distance - col) / col).toBeLessThan(0.15);
  });
});

describe('csvToActivity: ошибки', () => {
  it('слишком мало строк', () => {
    expect(() => csvToActivity('secs,power\n0,200', 'x.csv', Date.now())).toThrow(/мало строк/);
  });

  it('нет заголовка', () => {
    expect(() => csvToActivity(['1,2,3', '4,5,6', '7,8,9'].join('\n'), 'x.csv', Date.now())).toThrow(/заголов/i);
  });

  it('нечитаемая колонка времени', () => {
    expect(() => csvToActivity(['time,power', 'abc,200', 'def,210'].join('\n'), 'x.csv', Date.now())).toThrow(/времени/);
  });
});
