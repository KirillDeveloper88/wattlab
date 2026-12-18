import { describe, expect, it, vi } from 'vitest';
import { analyze, buildPmc, weekly, zoneBounds } from '../src/lib/metrics';
import { dayStart, DAY, mondayOf } from '../src/lib/format';
import type { Activity, Athlete, Streams } from '../src/types';
import { ATHLETE } from './helpers/fitFixture';

const emptyStreams = (): Streams => ({ t: [], power: [], hr: [], cadence: [], speed: [], dist: [], alt: [], temp: [] });

function synth(secs: number, powerAt: (i: number) => number, hr = 140): Activity {
  const s = emptyStreams();
  for (let i = 0; i < secs; i++) {
    s.t.push(i);
    s.power.push(powerAt(i));
    s.hr.push(hr);
    s.cadence.push(90);
    s.speed.push(8);
    s.dist.push(i * 8);
    s.alt.push(100);
    s.temp.push(20);
  }
  return {
    id: `synth-${secs}-${powerAt(0)}`, name: 'synth', source: 'fit', sport: 'cycling',
    start: Date.now(), streams: s, laps: [], meta: [], hintDur: secs,
  };
}

describe('analyze: базовая математика', () => {
  it('на постоянной мощности NP ≈ средняя, IF = P/FTP, TSS по формуле', () => {
    const an = analyze(synth(3600, () => 270), ATHLETE);

    expect(an.avgPower).toBeCloseTo(270, 5);
    expect(an.np).toBeCloseTo(270, 5);
    expect(an.if_).toBeCloseTo(1, 5);
    expect(an.tss).toBeCloseTo(100, 1); // 1 час на FTP = 100 TSS
    expect(an.vi).toBeCloseTo(1, 3);
  });

  it('TSS масштабируется квадратично от интенсивности', () => {
    const easy = analyze(synth(3600, () => 135), ATHLETE);
    const hard = analyze(synth(3600, () => 270), ATHLETE);

    // 0.5 IF → 0.25 TSS
    expect(easy.tss).toBeCloseTo(hard.tss! * 0.25, 0);
  });

  it('NP ≥ средней мощности на интервалах', () => {
    const an = analyze(synth(1200, i => (i % 120 < 60 ? 400 : 100)), ATHLETE);

    expect(an.np!).toBeGreaterThan(an.avgPower!);
    expect(an.vi!).toBeGreaterThan(1.1);
  });

  it('workKj = сумма мощности / 1000', () => {
    const an = analyze(synth(600, () => 200), ATHLETE);

    expect(an.workKj).toBeCloseTo(120, 1); // 200 Вт × 600 с
  });

  it('зоны Коггана покрывают всё время без пересечений', () => {
    // 100 Вт = Z1 (0–55% FTP), 400 Вт = 148% FTP = Z6 (121–150%)
    const an = analyze(synth(600, i => (i < 300 ? 100 : 400)), ATHLETE);
    const total = an.zones.reduce((s, z) => s + z.seconds, 0);

    expect(total).toBe(600);
    expect(an.zones[0].seconds).toBe(300); // Z1
    expect(an.zones[5].seconds).toBe(300); // Z6
    expect(an.zones[6].seconds).toBe(0); // Z7 не задет
  });

  it('мощность выше 150% FTP попадает в Z7', () => {
    const an = analyze(synth(300, () => 600), ATHLETE); // 222% FTP

    expect(an.zones[6].seconds).toBe(300);
  });

  it('W\'bal не уходит в минус и не превышает W\'', () => {
    const an = analyze(synth(600, i => (i < 300 ? 500 : 100)), ATHLETE);
    const W = ATHLETE.wPrime * 1000;

    expect(an.wbalMin).toBeGreaterThanOrEqual(0);
    expect(Math.max(...an.wbal)).toBeLessThanOrEqual(W);
  });

  it('MMP монотонно убывает с длительностью', () => {
    const an = analyze(synth(1800, i => 250 + 100 * Math.sin(i / 60)), ATHLETE);
    for (let i = 1; i < an.mmp.length; i++) {
      expect(an.mmp[i].w).toBeLessThanOrEqual(an.mmp[i - 1].w + 1e-6);
    }
  });

  it('eFTP = 95% лучших 20 минут', () => {
    const an = analyze(synth(1800, () => 300), ATHLETE);
    const b20 = an.mmp.find(m => m.t === 1200);

    expect(b20).toBeDefined();
    expect(an.eftp).toBeCloseTo(b20!.w * 0.95, 3);
  });

  it('range-анализ считает только выбранный участок', () => {
    const a = synth(1200, i => (i < 600 ? 100 : 400));
    const part = analyze(a, ATHLETE, [600, 1199]);

    expect(part.avgPower).toBeCloseTo(400, 0);
    expect(part.zones[5].seconds).toBeGreaterThan(500); // Z6
    expect(part.zones[0].seconds).toBe(0);
    expect(part.timer).toBe(600);
  });
});

describe('analyze: граничные случаи', () => {
  it('16-часовая поездка считается целиком, а не обрезается на 12 ч', () => {
    const secs = 16 * 3600;
    const an = analyze(synth(secs, () => 200), ATHLETE);

    // было: n = 43200 (12 ч), работа и TSS считались по обрезанному массиву
    expect(an.u.n).toBe(secs);
    expect(an.workKj).toBeCloseTo((200 * secs) / 1000, 0);
    // timer суммирует дельты между записями, поэтому на 1 с меньше длительности
    expect(an.timer).toBe(secs - 1);
  });

  it('работа и TSS согласованы по одному и тому же времени', () => {
    const secs = 14 * 3600;
    const an = analyze(synth(secs, () => 200), ATHLETE);

    // TSS из формулы должен соответствовать полному времени, а не 12 ч
    const expected = (an.timer * an.np! * an.if_!) / (ATHLETE.ftp * 3600) * 100;
    expect(an.tss).toBeCloseTo(expected, 0);
    expect(an.u.n).toBe(secs);
  });

  it('данные длиннее потолка 48 ч не роняют анализ', () => {
    const secs = 50 * 3600;
    const an = analyze(synth(secs, () => 150), ATHLETE);

    expect(an.u.n).toBe(48 * 3600);
    expect(Number.isFinite(an.tss!)).toBe(true);
    // TSS не должен считаться по времени, не покрытому массивами
    expect(an.timer).toBeLessThanOrEqual(an.u.n);
  });
});

describe('zones', () => {
  it('границы зон соответствуют процентам Коггана', () => {
    const zb = zoneBounds(200);

    expect(zb[1]).toBeCloseTo(110, 5); // 55%
    expect(zb[2]).toBeCloseTo(150, 5); // 75%
    expect(zb[3]).toBeCloseTo(180, 5); // 90%
    expect(zb[4]).toBeCloseTo(210, 5); // 105%
    expect(zb[7]).toBe(Infinity);
  });
});

describe('buildPmc', () => {
  it('CTL/ATL/TSB считаются по экспоненциальным средним', () => {
    const items = Array.from({ length: 42 }, (_, i) => ({ start: Date.now() - (41 - i) * DAY, tss: 100 }));
    const pmc = buildPmc(items);
    const last = pmc[pmc.length - 1];

    // 42 дня по 100 TSS → CTL стремится к 100
    expect(last.ctl).toBeGreaterThan(60);
    expect(last.ctl).toBeLessThan(100);
    expect(last.tsb).toBeCloseTo(last.ctl - last.atl, 10);
  });

  // Регресс: арифметика startDay = today - 69*DAY без нормализации давала
  // «23:00 предыдущего дня» в зонах с DST, и TSS не попадал ни в один бакет.
  it('сохраняет весь TSS истории (в т.ч. в часовом поясе с DST)', () => {
    // Фиксируем «сегодня» так, чтобы окно в 70 дней пересекало переход на летнее время,
    // а все тренировки лежали внутри окна (как реальная история пользователя).
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
    try {
      const now = Date.now();
      const items = [
        { start: now - 3 * DAY, tss: 120 },
        { start: now - 20 * DAY, tss: 80 },
        { start: now - 62 * DAY, tss: 55 },
      ];
      const pmc = buildPmc(items);

      expect(Math.round(pmc.reduce((s, p) => s + p.tss, 0))).toBe(255);
      expect(pmc.length).toBeGreaterThanOrEqual(63);
      expect(new Date(pmc[pmc.length - 1].day).getHours()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('начинается в локальную полночь и даёт 70+ дней', () => {
    const pmc = buildPmc([]);

    expect(pmc.length).toBeGreaterThanOrEqual(70);
    for (const p of pmc) expect(new Date(p.day).getHours()).toBe(0);
    for (const p of pmc) expect(dayStart(p.day)).toBe(p.day);
  });

  it('дни идут подряд без пропусков', () => {
    const pmc = buildPmc([{ start: Date.now() - 10 * DAY, tss: 50 }]);
    for (let i = 1; i < pmc.length; i++) {
      const diff = dayStart(pmc[i].day) - dayStart(pmc[i - 1].day);
      // 23/25 часов на переходе DST — это всё ещё соседний календарный день
      expect(diff).toBeGreaterThan(0);
      expect(new Date(pmc[i].day).getDate()).not.toBe(new Date(pmc[i - 1].day).getDate());
    }
  });
});

describe('weekly', () => {
  it('все бакеты начинаются в понедельник', () => {
    const now = Date.now();
    const items = Array.from({ length: 5 }, (_, i) => ({ start: now - i * 8 * DAY, tss: 100, sec: 3600 }));
    const weeks = weekly(items);

    expect(weeks).toHaveLength(8);
    for (const w of weeks) expect(new Date(w.monday).getDay()).toBe(1);
  });

  // Регресс: monday = cur - i*7*DAY давало воскресенье 23:00 в DST-зонах,
  // и сравнение mondayOf(start) === monday теряло тренировки.
  it('не теряет тренировки при сдвиге DST', () => {
    const monday = mondayOf(Date.now());
    const items = [{ start: monday + 10 * 3600000, tss: 100, sec: 3600 }];
    const weeks = weekly(items);
    const hit = weeks.find(w => w.monday === monday);

    expect(hit).toBeDefined();
    expect(hit!.tss).toBe(100);
    expect(hit!.count).toBe(1);
  });

  it('сумма недель = сумма тренировок за 8 недель', () => {
    const now = Date.now();
    const items = [
      { start: now - 1 * DAY, tss: 70, sec: 3600 },
      { start: now - 9 * DAY, tss: 30, sec: 1800 },
    ];
    const total = weekly(items).reduce((s, w) => s + w.tss, 0);

    expect(total).toBe(100);
  });
});
