import { describe, expect, it } from 'vitest';
import { generateDemo } from '../src/lib/demo';
import { analyze } from '../src/lib/metrics';
import { ATHLETE } from './helpers/fitFixture';

describe('generateDemo', () => {
  it('детерминирован: одинаковый FTP → одинаковые данные', () => {
    const a = generateDemo(ATHLETE);
    const b = generateDemo(ATHLETE);

    expect(a.map(x => x.id)).toEqual(b.map(x => x.id));
    expect(a[0].streams.power).toEqual(b[0].streams.power);
  });

  it('создаёт историю на 9 недель, отсортированную по убыванию даты', () => {
    const acts = generateDemo(ATHLETE);

    expect(acts.length).toBeGreaterThan(20);
    for (let i = 1; i < acts.length; i++) expect(acts[i].start).toBeLessThan(acts[i - 1].start);
    const span = (acts[0].start - acts[acts.length - 1].start) / 86400000;
    expect(span).toBeGreaterThan(40);
    expect(span).toBeLessThan(70);
  });

  it('не генерирует тренировки в будущем', () => {
    const acts = generateDemo(ATHLETE);

    for (const a of acts) expect(a.start).toBeLessThan(Date.now() + 3600000);
  });

  it('масштабируется под FTP спортсмена', () => {
    const weak = generateDemo({ ...ATHLETE, ftp: 200 });
    const strong = generateDemo({ ...ATHLETE, ftp: 350 });
    const avg = (list: typeof weak) => list.reduce((s, a) => s + analyze(a, ATHLETE).np!, 0) / list.length;

    expect(avg(strong)).toBeGreaterThan(avg(weak));
  });

  it('каждая тренировка проходит analyze без NaN', () => {
    for (const a of generateDemo(ATHLETE)) {
      const an = analyze(a, ATHLETE);
      expect(Number.isFinite(an.timer)).toBe(true);
      expect(an.timer).toBeGreaterThan(0);
      expect(an.zones.reduce((s, z) => s + z.pct, 0)).toBeCloseTo(100, 4);
      expect(an.ascent).toBeGreaterThanOrEqual(0);
    }
  });

  it('все id уникальны', () => {
    const ids = generateDemo(ATHLETE).map(a => a.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});
