# WattLab

Локальный анализатор велотренировок: импорт FIT/CSV, метрики уровня TrainingPeaks, полная обработка в браузере.

**▶ Открыть: https://kirilldeveloper88.github.io/wattlab/**

![stack](https://img.shields.io/badge/React-18-61dafb) ![ts](https://img.shields.io/badge/TypeScript-strict-3178c6) ![vite](https://img.shields.io/badge/Vite-5-646cff) ![tests](https://img.shields.io/badge/tests-80%20passed-3ddc97)

## Возможности

- **Бинарный FIT-парсер с нуля** — без внешних зависимостей: записи, сессии, круги, события, device_info, developer-поля, compressed timestamps, big/little endian
- **Умный CSV-парсер** — автоопределение разделителя (`, ; \t`), алиасы колонок, единицы измерения, форматы времени (секунды, `hh:mm:ss`, ISO, unix)
- **Метрики** — NP, IF, TSS, hrTSS, VI, EF, декаплинг Pw:HR, W′bal (дифференциальная модель Skiba), MMP, eFTP (95% от 20 мин и CP-модель), набор/сброс высоты
- **Зоны Коггана** — 7 зон мощности и 5 зон ЧСС с настраиваемыми границами
- **PMC** — CTL/ATL/TSB с корректной обработкой переходов на летнее время
- **Персист импорта** — IndexedDB, данные не покидают браузер
- **Экспорт** — потоки в CSV, анализ в JSON, история в JSON

## Быстрый старт

```bash
npm install
npm run dev        # http://localhost:5173
```

## Скрипты

| команда | что делает |
|---|---|
| `npm run dev` | dev-сервер Vite |
| `npm run build` | проверка типов + production-сборка |
| `npm run preview` | предпросмотр собранной версии |
| `npm test` | тесты (Vitest) |
| `npm run test:watch` | тесты в watch-режиме |
| `npm run test:tz` | тесты в трёх часовых поясах (Berlin, New York, UTC) |
| `npm run check` | типы + тесты — быстрая проверка перед коммитом |

## Структура

```
src/
  lib/
    fit.ts       # парсер бинарного протокола Garmin FIT
    csv.ts       # CSV с автоопределением формата и единиц
    metrics.ts   # NP/IF/TSS, зоны, W'bal, MMP, PMC
    demo.ts      # детерминированный генератор демо-истории
    storage.ts   # IndexedDB для импортированных тренировок
    format.ts    # форматирование чисел, дат, длительностей
  components/
    charts.tsx   # SVG-графики без библиотек (потоки, PMC, кривая мощности)
    ui.tsx       # карточки, иконки, тосты, dropzone
  views/         # Dashboard, Activity, Import, Settings
  state/store.tsx # useReducer + контекст
tests/
  fixtures/      # реальные FIT-файлы (Garmin Edge 810/500, trainer, fenix2)
```

## Как считаются метрики

| метрика | формула |
|---|---|
| NP | `⁴√(mean(rolling30s(power)⁴))` |
| IF | `NP / FTP` |
| TSS | `sec × NP × IF / (FTP × 3600) × 100` |
| hrTSS | экспоненциальный TRIMP, нормированный на час при LTHR |
| CTL / ATL | экспоненциальное среднее TSS, τ = 42 / 7 дней |
| TSB | `CTL − ATL` |
| W′bal | `τ = 546·e^(−0.01·(CP−P)) + 316`, расход при `P > CP` |
| eFTP | `95%` лучших 20 мин; CP-модель по лучшим 3 и 12 мин |

## Тесты

80 тестов, включая регрессии на реальные баги, найденные при разработке:

- FIT-поля читались как байты из-за маски `& 0x1f` → 0 записей из любого файла
- PMC и недельная группировка обнулялись в часовых поясах с DST
- `Math.max(...arr)` переполнял стек на тренировках длиннее 12 ч
- CSV-алиас `'t'` превращал колонку `temperature` в колонку времени
- генератор примера CSV использовал запятую как десятичный разделитель при разделителе `,`

Тесты гоняются и в CI-режиме по трём часовым поясам: `npm run test:tz`.

## Лицензия

MIT
