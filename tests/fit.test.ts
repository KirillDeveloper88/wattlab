import { describe, expect, it } from 'vitest';
import { parseFit, fitToActivity } from '../src/lib/fit';
import { analyze } from '../src/lib/metrics';
import { ATHLETE, loadFit } from './helpers/fitFixture';

describe('parseFit: бинарный разбор', () => {
  it('читает записи из реального файла Edge 810', () => {
    const data = parseFit(loadFit('edge810-power.fit'));

    expect(data.records.length).toBe(4700);
    expect(data.sessions).toHaveLength(1);
    expect(data.laps.length).toBeGreaterThan(0);
  });

  // Регресс: типы полей FIT — это полный байт (0x86 = uint32). Маска & 0x1f давала
  // 0x06, которого нет в BASE, и все поля читались как байты → 0 записей.
  it('декодирует timestamp/power/heart_rate, а не только сырые байты', () => {
    const recs = parseFit(loadFit('edge810-power.fit')).records;
    const withPower = recs.filter(r => typeof r.power === 'number');

    expect(withPower.length).toBeGreaterThan(1000);
    expect(typeof recs[0].timestamp).toBe('number');
    expect(recs[0].timestamp).toBeGreaterThan(Date.UTC(2013, 0, 1));
    expect(recs.some(r => typeof r.heart_rate === 'number')).toBe(true);
  });

  it('применяет scale/offset из профиля (altitude, speed)', () => {
    const recs = parseFit(loadFit('edge810-power.fit')).records;
    const alt = recs.map(r => r.altitude).filter((v): v is number => typeof v === 'number');
    const spd = recs.map(r => r.speed).filter((v): v is number => typeof v === 'number');

    // высота в метрах: 0..3000, а не сырые uint16 (0..65535)
    expect(Math.max(...alt)).toBeLessThan(3000);
    // скорость в м/с: 0..30, а не сырые значения со scale 1000
    expect(Math.max(...spd)).toBeLessThan(30);
  });

  it('разбирает compressed timestamps', () => {
    const data = parseFit(loadFit('compressed-timestamps.fit'));

    expect(data.records.length).toBe(755);
    expect(data.records.every(r => typeof r.timestamp === 'number')).toBe(true);
  });

  it('поддерживает файл без мощности (только ЧСС)', () => {
    const data = parseFit(loadFit('edge500-hronly.fit'));

    expect(data.records.length).toBe(10686);
    expect(data.records.some(r => typeof r.power === 'number')).toBe(false);
  });
});

describe('fitToActivity: нормализация', () => {
  it('собирает потоки и метрики велосипедной тренировки', () => {
    const a = fitToActivity(parseFit(loadFit('edge810-power.fit')), 'edge810-power.fit');

    expect(a.source).toBe('fit');
    expect(a.sport).toBe('cycling');
    expect(a.streams.t).toHaveLength(4700);
    expect(a.streams.power.filter(Number.isFinite).length).toBeGreaterThan(1000);
    expect(a.laps.length).toBe(8);
    expect(a.meta.length).toBeGreaterThan(50);
    expect(a.start).toBeGreaterThan(0);
  });

  it('не оставляет NaN/undefined в метаполях', () => {
    const a = fitToActivity(parseFit(loadFit('edge810-power.fit')), 'edge810-power.fit');
    const bad = a.meta.filter(m => /NaN|undefined|Infinity|null/.test(m.value));

    expect(bad).toEqual([]);
  });

  it('распознаёт бег и не подставляет велосипедный FTP', () => {
    const a = fitToActivity(parseFit(loadFit('fenix-running.fit')), 'fenix-running.fit');

    expect(a.sport).toBe('running');
    // threshold_power=38 из бегового файла ниже диапазона 100–500 Вт
    expect(a.fileFtp).toBeLessThan(100);
  });

  it('берёт дистанцию из сессии, если в записях её нет', () => {
    const a = fitToActivity(parseFit(loadFit('compressed-timestamps.fit')), 'compressed-timestamps.fit');
    const an = analyze(a, ATHLETE);

    expect(a.streams.speed.filter(Number.isFinite)).toHaveLength(0);
    expect(an.distance / 1000).toBeCloseTo(10.25, 1);
  });
});

describe('интеграция FIT → analyze', () => {
  it('считает корректные NP/IF/TSS для файла с мощностью', () => {
    const a = fitToActivity(parseFit(loadFit('edge810-power.fit')), 'edge810-power.fit');
    const an = analyze(a, ATHLETE);

    expect(an.hasPower).toBe(true);
    expect(an.np).toBeGreaterThan(250);
    expect(an.np).toBeLessThan(350);
    expect(an.if_).toBeCloseTo(an.np! / ATHLETE.ftp, 1);
    expect(an.tss).toBeGreaterThan(100);
    expect(an.tssSource).toBe('power');
    expect(an.distance / 1000).toBeCloseTo(41.3, 0);
  });

  it('переключается на hrTSS без мощности', () => {
    const a = fitToActivity(parseFit(loadFit('edge500-hronly.fit')), 'edge500-hronly.fit');
    const an = analyze(a, ATHLETE);

    expect(an.hasPower).toBe(false);
    expect(an.np).toBeNull();
    expect(an.tssSource).toBe('hr');
    expect(an.tss).toBeGreaterThan(0);
  });

  it('сумма зон мощности = 100%', () => {
    const a = fitToActivity(parseFit(loadFit('edge810-power.fit')), 'edge810-power.fit');
    const an = analyze(a, ATHLETE);
    const sum = an.zones.reduce((s, z) => s + z.pct, 0);

    expect(sum).toBeCloseTo(100, 5);
  });
});
