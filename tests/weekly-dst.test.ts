// Отдельный файл: здесь принудительно включаем часовой пояс с переходом на летнее
// время и «сдвигаем» сегодня на апрель, чтобы окно 8 недель пересекало DST.
process.env.TZ = 'Europe/Berlin';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { weekly } from '../src/lib/metrics';
import { DAY, mondayOf } from '../src/lib/format';

describe('weekly в часовом поясе с DST', () => {
  beforeAll(() => {
    vi.useFakeTimers();
    // 8 апреля 2026: восемь недель назад — начало февраля, переход на летнее
    // время (29 марта) попадает внутрь окна.
    vi.setSystemTime(new Date(2026, 3, 8, 12, 0, 0));
  });
  afterAll(() => vi.useRealTimers());

  it('часовой пояс действительно со сдвигом DST', () => {
    expect(new Date(2026, 0, 15, 12).getTimezoneOffset()).toBe(-60);
    expect(new Date(2026, 6, 15, 12).getTimezoneOffset()).toBe(-120);
  });

  it('все бакеты начинаются в понедельник 00:00', () => {
    const weeks = weekly([]);

    expect(weeks).toHaveLength(8);
    for (const w of weeks) {
      expect(new Date(w.monday).getDay()).toBe(1);
      expect(new Date(w.monday).getHours()).toBe(0);
      expect(mondayOf(w.monday)).toBe(w.monday);
    }
  });

  // Регресс: monday = cur - i*7*DAY даёт «воскресенье 23:00» для недель до
  // перехода на летнее время, и mondayOf(start) === monday не совпадает.
  it('тренировка до перехода на летнее время попадает в свою неделю', () => {
    const act = new Date(2026, 2, 16, 18, 0, 0).getTime(); // пн 16 марта, до DST
    const weeks = weekly([{ start: act, tss: 100, sec: 3600 }]);
    const hit = weeks.find(w => w.monday === mondayOf(act));

    expect(hit).toBeDefined();
    expect(hit!.tss).toBe(100);
    expect(hit!.count).toBe(1);
    expect(weeks.reduce((s, w) => s + w.tss, 0)).toBe(100);
  });

  it('тренировка после перехода тоже попадает в свою неделю', () => {
    const act = new Date(2026, 3, 6, 9, 0, 0).getTime(); // пн 6 апреля, после DST
    const weeks = weekly([{ start: act, tss: 70, sec: 1800 }]);

    expect(weeks.reduce((s, w) => s + w.tss, 0)).toBe(70);
  });

  it('несколько тренировок по обе стороны DST группируются по неделям', () => {
    const before = new Date(2026, 2, 16, 18).getTime();
    const after = new Date(2026, 3, 6, 18).getTime();
    const weeks = weekly([
      { start: before, tss: 40, sec: 1800 },
      { start: before + 2 * DAY, tss: 60, sec: 1800 },
      { start: after, tss: 90, sec: 3600 },
    ]);

    expect(weeks.reduce((s, w) => s + w.tss, 0)).toBe(190);
    expect(weeks.reduce((s, w) => s + w.count, 0)).toBe(3);
  });
});
