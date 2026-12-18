import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Фикстуры — настоящие файлы устройств (Garmin Edge 810/500, indoor trainer, fenix2).
// Читаем через node:fs, чтобы тесты шли и в node-окружении без jsdom.
export function loadFit(name: string): ArrayBuffer {
  const buf = readFileSync(resolve(process.cwd(), 'tests/fixtures', name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

export const ATHLETE = {
  name: 'Тест', weight: 76, ftp: 270, wPrime: 20,
  maxHr: 186, lthr: 170, restHr: 50,
};
