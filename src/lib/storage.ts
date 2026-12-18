// ─── Хранение импортированных тренировок в IndexedDB ───
//
// localStorage не подходит: у тренировки десятки тысяч точек, лимит ~5 МБ и
// запись синхронная. IndexedDB держит мегабайты и пишет асинхронно.
//
// Храним только импортированные (fit/csv) тренировки. Демо-история не хранится:
// она детерминированно пересоздаётся из профиля спортсмена, так что после смены
// FTP демо-данные автоматически становятся актуальными.

import type { Activity } from '../types';

const DB_NAME = 'wattlab';
const DB_VERSION = 1;
const STORE = 'activities';

export interface StoredActivity {
  id: string;
  savedAt: number;
  data: Activity;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB недоступен')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB заблокирован другой вкладкой'));
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Ошибка IndexedDB'));
    t.onabort = () => reject(t.error ?? new Error('Транзакция IndexedDB прервана'));
  }));
}

export async function loadActivities(): Promise<Activity[]> {
  const rows = await tx<StoredActivity[]>('readonly', s => s.getAll() as IDBRequest<StoredActivity[]>);
  return rows
    .filter(r => r && r.data && r.data.streams && Array.isArray(r.data.streams.t))
    .sort((a, b) => b.data.start - a.data.start)
    .map(r => r.data);
}

export async function saveActivity(a: Activity): Promise<void> {
  await tx('readwrite', s => s.put({ id: a.id, savedAt: Date.now(), data: a } as StoredActivity));
}

export async function deleteActivities(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const store = t.objectStore(STORE);
    for (const id of ids) store.delete(id);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error ?? new Error('Ошибка удаления из IndexedDB'));
  });
}

export async function clearAll(): Promise<void> {
  await tx('readwrite', s => s.clear() as IDBRequest<undefined>);
}

// Проверка доступности: приватный режим Safari и часть корпоративных политик
// отдают IndexedDB, который падает при открытии.
export async function isAvailable(): Promise<boolean> {
  try {
    await openDb();
    return true;
  } catch {
    return false;
  }
}
