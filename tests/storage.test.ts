import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearAll, deleteActivities, isAvailable, loadActivities, saveActivity } from '../src/lib/storage';
import { generateDemo } from '../src/lib/demo';
import type { Activity } from '../src/types';
import { ATHLETE } from './helpers/fitFixture';

const demo = () => generateDemo(ATHLETE);

const asImported = (a: Activity): Activity => ({ ...a, id: `fit-${a.id}`, source: 'fit' });

describe('storage: IndexedDB', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('хранилище доступно', async () => {
    expect(await isAvailable()).toBe(true);
  });

  it('сохраняет и читает тренировку целиком', async () => {
    const a = asImported(demo()[0]);
    await saveActivity(a);
    const loaded = await loadActivities();

    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(a.id);
    expect(loaded[0].streams.power).toEqual(a.streams.power);
    expect(loaded[0].name).toBe(a.name);
  });

  it('потоки не теряют длину и точность', async () => {
    const a = asImported(demo()[0]);
    await saveActivity(a);
    const [loaded] = await loadActivities();

    expect(loaded.streams.t.length).toBe(a.streams.t.length);
    expect(loaded.streams.t[1234]).toBe(a.streams.t[1234]);
    expect(loaded.streams.alt[500]).toBe(a.streams.alt[500]);
  });

  it('возвращает тренировки от новых к старым', async () => {
    const acts = demo().slice(0, 3).map(asImported);
    for (const a of acts) await saveActivity(a);
    const loaded = await loadActivities();

    for (let i = 1; i < loaded.length; i++) expect(loaded[i].start).toBeLessThanOrEqual(loaded[i - 1].start);
  });

  it('перезапись по id не создаёт дубль', async () => {
    const a = asImported(demo()[0]);
    await saveActivity(a);
    await saveActivity({ ...a, name: 'Переименована' });
    const loaded = await loadActivities();

    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Переименована');
  });

  it('удаляет по списку id', async () => {
    const acts = demo().slice(0, 3).map(asImported);
    for (const a of acts) await saveActivity(a);
    await deleteActivities([acts[0].id, acts[1].id]);
    const loaded = await loadActivities();

    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(acts[2].id);
  });

  it('пустой список id — no-op', async () => {
    await saveActivity(asImported(demo()[0]));
    await deleteActivities([]);

    expect(await loadActivities()).toHaveLength(1);
  });

  it('clearAll очищает всё', async () => {
    for (const a of demo().slice(0, 3)) await saveActivity(asImported(a));
    await clearAll();

    expect(await loadActivities()).toEqual([]);
  });

  it('пропускает повреждённые записи, а не падает', async () => {
    // имитируем запись, оставшуюся от старой версии схемы
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('wattlab', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction('activities', 'readwrite');
      t.objectStore('activities').put({ id: 'broken', savedAt: 1, data: { name: 'нет потоков' } });
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
    await saveActivity(asImported(demo()[0]));

    const loaded = await loadActivities();
    expect(loaded).toHaveLength(1);
    db.close();
  });
});
