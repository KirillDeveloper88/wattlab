// ─── Парсер бинарного протокола Garmin FIT. Без внешних зависимостей. ───
import type { Activity, MetaField, Streams, LapInfo } from '../types';
import { fmtDateFull, fmtDur, f1, f2, uid, sportLabel } from './format';

const EPOCH = 631065600000; // FIT epoch (1989-12-31 UTC) в Unix ms
const SEMI = 180 / 2 ** 31;

type Kind = 'u' | 's' | 'f' | 'str' | 'byte';
// base type → [размер, invalid-raw, kind]
const BASE: Record<number, [number, number | bigint, Kind]> = {
  0x00: [1, 0xff, 'u'], 0x01: [1, 0x7f, 's'], 0x02: [1, 0xff, 'u'],
  0x83: [2, 0x7fff, 's'], 0x84: [2, 0xffff, 'u'],
  0x85: [4, 0x7fffffff, 's'], 0x86: [4, 0xffffffff, 'u'],
  0x07: [1, 0xff, 'str'], 0x88: [4, 0xffffffff, 'f'], 0x89: [8, 0xffffffffffffffffn, 'f'],
  0x0a: [1, 0, 'u'], 0x8b: [2, 0, 'u'], 0x8c: [4, 0, 'u'], 0x0d: [1, 0xff, 'byte'],
  0x8e: [8, 0x7fffffffffffffffn, 's'], 0x8f: [8, 0xffffffffffffffffn, 'u'], 0x90: [8, 0n, 'u'],
};

// Профиль полей: num → [имя, scale, offset, единица]
type P = Record<number, [string, number?, number?, string?]>;
const REC: P = {
  253: ['timestamp'], 0: ['position_lat', 0, 0, '°'], 1: ['position_long', 0, 0, '°'],
  2: ['altitude', 5, -500, 'м'], 3: ['heart_rate', 0, 0, 'уд/мин'], 4: ['cadence', 0, 0, 'об/мин'],
  5: ['distance', 100, 0, 'м'], 6: ['speed', 1000, 0, 'м/с'], 7: ['power', 0, 0, 'Вт'],
  9: ['grade', 100, 0, '%'], 10: ['resistance'], 12: ['cycle_length', 100, 0, 'м'],
  13: ['temperature', 0, 0, '°C'], 19: ['total_cycles'], 29: ['accumulated_power', 0, 0, 'Вт'],
  30: ['left_right_balance'], 31: ['gps_accuracy', 0, 0, 'м'], 32: ['vertical_speed', 1000, 0, 'м/с'],
  33: ['calories', 0, 0, 'ккал'], 39: ['vertical_oscillation', 10, 0, 'мм'],
  40: ['stance_time_percent', 100, 0, '%'], 41: ['stance_time', 10, 0, 'мс'],
  43: ['left_torque_effectiveness', 2, 0, '%'], 44: ['right_torque_effectiveness', 2, 0, '%'],
  45: ['left_pedal_smoothness', 2, 0, '%'], 46: ['right_pedal_smoothness', 2, 0, '%'],
  47: ['combined_pedal_smoothness', 2, 0, '%'], 52: ['cadence256', 256, 0, 'об/мин'],
  53: ['fractional_cadence', 128, 0, 'об/мин'], 73: ['enhanced_speed', 1000, 0, 'м/с'],
  78: ['enhanced_altitude', 5, -500, 'м'], 81: ['battery_soc', 2, 0, '%'],
  83: ['vertical_ratio', 100, 0, '%'], 84: ['stance_time_balance', 100, 0, '%'], 85: ['step_length', 10, 0, 'мм'],
};
const SES: P = {
  253: ['timestamp'], 254: ['message_index'], 0: ['event'], 1: ['event_type'],
  2: ['start_time'], 5: ['sport'], 6: ['sub_sport'],
  7: ['total_elapsed_time', 1000, 0, 'с'], 8: ['total_timer_time', 1000, 0, 'с'],
  9: ['total_distance', 100, 0, 'м'], 10: ['total_cycles'], 11: ['total_calories', 0, 0, 'ккал'],
  13: ['total_fat_calories', 0, 0, 'ккал'], 14: ['avg_speed', 1000, 0, 'м/с'], 15: ['max_speed', 1000, 0, 'м/с'],
  16: ['avg_heart_rate', 0, 0, 'уд/мин'], 17: ['max_heart_rate', 0, 0, 'уд/мин'],
  18: ['avg_cadence', 0, 0, 'об/мин'], 19: ['max_cadence', 0, 0, 'об/мин'],
  20: ['avg_power', 0, 0, 'Вт'], 21: ['max_power', 0, 0, 'Вт'],
  22: ['total_ascent', 0, 0, 'м'], 23: ['total_descent', 0, 0, 'м'], 24: ['threshold_power', 0, 0, 'Вт'],
  25: ['event_group'], 26: ['first_lap_index'], 27: ['num_laps'],
  34: ['normalized_power', 0, 0, 'Вт'], 35: ['training_stress_score', 10, 0, 'TSS'], 36: ['intensity_factor', 1000],
  37: ['left_right_balance'], 39: ['avg_stroke_distance', 100, 0, 'м'], 41: ['pool_length', 100, 0, 'м'],
  43: ['total_work', 0, 0, 'Дж'], 44: ['avg_altitude', 5, -500, 'м'], 45: ['max_altitude', 5, -500, 'м'],
  46: ['gps_accuracy', 0, 0, 'м'], 47: ['avg_grade', 100, 0, '%'],
  52: ['avg_temperature', 0, 0, '°C'], 53: ['max_temperature', 0, 0, '°C'],
  54: ['total_moving_time', 1000, 0, 'с'], 59: ['min_heart_rate', 0, 0, 'уд/мин'],
  60: ['time_in_hr_zone', 1000, 0, 'с'], 61: ['time_in_speed_zone', 1000, 0, 'с'],
  62: ['time_in_cadence_zone', 1000, 0, 'с'], 63: ['time_in_power_zone', 1000, 0, 'с'],
  65: ['min_altitude', 5, -500, 'м'], 66: ['min_power', 0, 0, 'Вт'],
  70: ['avg_vertical_oscillation', 10, 0, 'мм'], 71: ['avg_stance_time_percent', 100, 0, '%'],
  72: ['avg_stance_time', 10, 0, 'мс'],
  83: ['avg_left_torque_effectiveness', 2, 0, '%'], 84: ['avg_right_torque_effectiveness', 2, 0, '%'],
  85: ['avg_left_pedal_smoothness', 2, 0, '%'], 86: ['avg_right_pedal_smoothness', 2, 0, '%'],
  87: ['avg_combined_pedal_smoothness', 2, 0, '%'], 89: ['time_standing', 1000, 0, 'с'], 90: ['stand_count'],
  110: ['total_training_effect', 10], 124: ['enhanced_avg_speed', 1000, 0, 'м/с'],
  125: ['enhanced_max_speed', 1000, 0, 'м/с'], 126: ['enhanced_avg_altitude', 5, -500, 'м'],
  137: ['total_anaerobic_training_effect', 10],
};
const LAP: P = {
  253: ['timestamp'], 254: ['message_index'], 0: ['event'], 1: ['event_type'], 2: ['start_time'],
  7: ['total_elapsed_time', 1000, 0, 'с'], 8: ['total_timer_time', 1000, 0, 'с'],
  9: ['total_distance', 100, 0, 'м'], 10: ['total_cycles'], 11: ['total_calories', 0, 0, 'ккал'],
  12: ['total_fat_calories', 0, 0, 'ккал'], 13: ['avg_speed', 1000, 0, 'м/с'], 14: ['max_speed', 1000, 0, 'м/с'],
  15: ['avg_heart_rate', 0, 0, 'уд/мин'], 16: ['max_heart_rate', 0, 0, 'уд/мин'],
  17: ['avg_cadence', 0, 0, 'об/мин'], 18: ['max_cadence', 0, 0, 'об/мин'],
  19: ['avg_power', 0, 0, 'Вт'], 20: ['max_power', 0, 0, 'Вт'],
  21: ['total_ascent', 0, 0, 'м'], 22: ['total_descent', 0, 0, 'м'],
  23: ['intensity'], 24: ['lap_trigger'], 25: ['sport'], 26: ['event_group'],
  28: ['normalized_power', 0, 0, 'Вт'], 29: ['left_right_balance'], 33: ['sub_sport'],
  35: ['total_work', 0, 0, 'Дж'], 36: ['avg_altitude', 5, -500, 'м'], 37: ['max_altitude', 5, -500, 'м'],
  39: ['avg_grade', 100, 0, '%'], 44: ['avg_temperature', 0, 0, '°C'], 45: ['max_temperature', 0, 0, '°C'],
  46: ['total_moving_time', 1000, 0, 'с'], 51: ['time_in_hr_zone', 1000, 0, 'с'],
  54: ['time_in_power_zone', 1000, 0, 'с'], 57: ['min_heart_rate', 0, 0, 'уд/мин'], 58: ['wkt_step_index'],
  110: ['enhanced_avg_speed', 1000, 0, 'м/с'], 111: ['enhanced_max_speed', 1000, 0, 'м/с'],
  112: ['enhanced_avg_altitude', 5, -500, 'м'],
};
const PROFILES: Record<number, P> = {
  20: REC, 18: SES, 19: LAP,
  0: { 0: ['type'], 1: ['manufacturer'], 2: ['product'], 3: ['serial_number'], 4: ['time_created'], 5: ['number'], 8: ['product_name'] },
  34: { 253: ['timestamp'], 0: ['total_timer_time', 1000, 0, 'с'], 1: ['num_sessions'], 2: ['type'], 3: ['event'], 4: ['event_type'], 5: ['local_timestamp'], 6: ['event_group'] },
  21: { 253: ['timestamp'], 0: ['event'], 1: ['event_type'], 2: ['data16'], 3: ['data'], 4: ['event_group'] },
  23: { 253: ['timestamp'], 0: ['device_index'], 1: ['device_type'], 2: ['manufacturer'], 3: ['serial_number'], 4: ['product'], 5: ['software_version', 100], 6: ['hardware_version'], 7: ['battery_voltage', 256, 0, 'В'], 8: ['battery_status'], 10: ['battery_level', 0, 0, '%'], 25: ['source_type'], 27: ['product_name'] },
  49: { 0: ['software_version', 100], 1: ['hardware_version'] },
  12: { 0: ['sport'], 1: ['sub_sport'], 3: ['name'] },
  8: { 254: ['message_index'], 1: ['high_value', 0, 0, 'уд/мин'], 2: ['name'] },
  9: { 254: ['message_index'], 1: ['high_value', 0, 0, 'Вт'], 2: ['name'] },
  216: { 254: ['message_index'], 0: ['reference_mesg'], 1: ['reference_index'], 2: ['time_in_hr_zone', 1000, 0, 'с'], 3: ['time_in_speed_zone', 1000, 0, 'с'], 4: ['time_in_cadence_zone', 1000, 0, 'с'], 5: ['time_in_power_zone', 1000, 0, 'с'], 6: ['hr_zone_high_boundaries', 0, 0, 'уд/мин'], 9: ['power_zone_high_boundaries', 0, 0, 'Вт'] },
  206: { 0: ['developer_data_index'], 1: ['field_definition_number'], 2: ['fit_base_type_id'], 3: ['field_name'], 6: ['units'], 8: ['native_mesg_num'], 9: ['native_field_num'] },
  207: { 0: ['developer_id'], 1: ['application_id'], 3: ['application_version'] },
};
const SPORT: Record<number, string> = { 0: 'generic', 1: 'running', 2: 'cycling', 3: 'transition', 4: 'fitness_equipment', 5: 'swimming', 11: 'walking', 15: 'rowing', 17: 'hiking', 26: 'training' };
const SUB: Record<number, string> = { 0: 'generic', 1: 'treadmill', 2: 'street', 3: 'trail', 4: 'track', 5: 'spin', 6: 'indoor_cycling', 7: 'road', 8: 'mountain', 11: 'cyclocross', 13: 'track_cycling', 16: 'stationary_cycling', 58: 'virtual' };
const MANUF: Record<number, string> = { 1: 'Garmin', 13: 'Polar', 23: 'Suunto', 32: 'Wahoo Fitness', 89: 'Tacx', 255: 'Development', 263: 'Zwift' };
const FILETYPE: Record<number, string> = { 1: 'device', 2: 'settings', 3: 'sport', 4: 'activity', 5: 'workout', 6: 'course', 9: 'weight', 10: 'totals', 11: 'goals', 14: 'blood_pressure', 15: 'monitoring_a', 20: 'activity_summary', 28: 'monitoring_daily', 32: 'monitoring_b' };
const EVENT: Record<number, string> = { 0: 'timer', 3: 'workout', 4: 'workout_step', 5: 'power_down', 6: 'power_up', 7: 'off_course', 8: 'session', 9: 'lap', 10: 'course_point', 11: 'battery', 12: 'virtual_partner_pace', 13: 'hr_high_alert', 14: 'hr_low_alert', 15: 'speed_high_alert', 16: 'speed_low_alert', 17: 'cad_high_alert', 18: 'cad_low_alert', 19: 'power_high_alert', 20: 'power_low_alert', 21: 'recovery_hr', 23: 'fitness_equipment', 27: 'calorie_duration_alert', 36: 'front_gear_change', 37: 'rear_gear_change', 42: 'rider_position_change', 43: 'elev_high_alert', 44: 'elev_low_alert', 45: 'comm_timeout' };
const EVTYPE: Record<number, string> = { 0: 'start', 1: 'stop', 2: 'consecutive_depreciated', 3: 'marker', 4: 'stop_all', 5: 'begin_depreciated', 6: 'end_depreciated', 7: 'end_all', 8: 'stop_disable', 9: 'stop_disable_all' };

const TS_NAMES = new Set(['timestamp', 'start_time', 'time_created', 'local_timestamp']);

export interface FitMsg { _msg: string; _units?: Record<string, string>; _dev?: { name: string; value: string; units?: string }[]; [k: string]: any; }
export interface FitData {
  fileId: FitMsg | null; sessions: FitMsg[]; laps: FitMsg[]; records: FitMsg[];
  events: FitMsg[]; devices: FitMsg[]; activity: FitMsg | null;
  hrZones: FitMsg[]; powerZones: FitMsg[]; sport: FitMsg[]; other: FitMsg[];
}

interface FieldDef { num: number; size: number; type: number; }
interface Def { global: number; le: boolean; fields: FieldDef[]; dev: { num: number; size: number; idx: number }[]; size: number; }

function rawAt(dv: DataView, p: number, size: number, le: boolean): number | bigint {
  switch (size) {
    case 1: return dv.getUint8(p);
    case 2: return dv.getUint16(p, le);
    case 4: return dv.getUint32(p, le);
    case 8: return dv.getBigUint64(p, le);
  }
  return 0;
}
function readField(dv: DataView, u8: Uint8Array, p: number, f: FieldDef, le: boolean): any {
  const bt = BASE[f.type] ?? BASE[f.type & 0x1f] ?? BASE[0x0d];
  const [size, inv, kind] = bt;
  if (kind === 'str') {
    let s = '';
    for (let i = 0; i < f.size; i++) { const c = u8[p + i]; if (!c) break; s += String.fromCharCode(c); }
    return s || null;
  }
  const count = Math.max(1, Math.floor(f.size / size));
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const q = p + i * size;
    if (kind === 'byte') { out.push(dv.getUint8(q)); continue; }
    const raw = rawAt(dv, q, size, le);
    if (raw === inv) continue;
    if (kind === 'f') out.push(size === 4 ? dv.getFloat32(q, le) : dv.getFloat64(q, le));
    else if (typeof raw === 'bigint') out.push(Number(raw));
    else if (kind === 's') { const bits = size * 8; out.push(raw >= 2 ** (bits - 1) ? raw - 2 ** bits : raw); }
    else out.push(raw);
  }
  if (!out.length) return null;
  return count === 1 ? out[0] : out;
}

export function parseFit(buf: ArrayBuffer): FitData {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  if (buf.byteLength < 14) throw new Error('Файл слишком мал для FIT');
  const hSize = u8[0];
  const sig = String.fromCharCode(u8[8], u8[9], u8[10], u8[11]);
  if (sig !== '.FIT') throw new Error('Это не FIT-файл (нет сигнатуры .FIT)');
  const dataSize = dv.getUint32(4, true);
  const end = Math.min(hSize + dataSize, buf.byteLength - 2);
  const defs: (Def | null)[] = Array(16).fill(null);
  const devMeta: Record<string, { name: string; units?: string; type: number }> = {};
  const data: FitData = { fileId: null, sessions: [], laps: [], records: [], events: [], devices: [], activity: null, hrZones: [], powerZones: [], sport: [], other: [] };
  let pos = hSize, lastTs = 0;

  const transform = (global: number, raw: Record<number, any>, devVals: { name: string; value: string; units?: string }[]): FitMsg => {
    const prof = PROFILES[global];
    const msg: FitMsg = { _msg: prof ? `msg_${global}` : `msg_${global}`, _units: {} };
    if (devVals.length) msg._dev = devVals;
    for (const k of Object.keys(raw)) {
      const num = +k; let v = raw[num];
      if (v == null) continue;
      const p = prof?.[num];
      const name = p?.[0] ?? `field_${num}`;
      const scale = p?.[1] || 0, off = p?.[2] || 0;
      const sc = (x: number) => (scale ? x / scale : x) + off;
      if (typeof v === 'number') v = sc(v);
      else if (Array.isArray(v) && typeof v[0] === 'number') v = v.map(sc);
      if (typeof v === 'number') {
        if (TS_NAMES.has(name)) v = EPOCH + v * 1000;
        else if (name.includes('lat') || name.includes('long')) v = Math.round(v * SEMI * 1e6) / 1e6;
        else if (name === 'sport') v = SPORT[v] ?? v;
        else if (name === 'sub_sport') v = SUB[v] ?? v;
        else if (name === 'manufacturer') v = MANUF[v] ?? `ID ${v}`;
        else if (name === 'type' && global === 0) v = FILETYPE[v] ?? v;
        else if (global === 21 && name === 'event') v = EVENT[v] ?? v;
        else if (global === 21 && name === 'event_type') v = EVTYPE[v] ?? v;
        else v = Math.round(v * 1000) / 1000;
      }
      msg[name] = v;
      if (p?.[3]) msg._units![name] = p[3];
    }
    return msg;
  };

  const readData = (def: Def, p: number, forcedTs: number | null) => {
    const raw: Record<number, any> = {};
    let q = p;
    for (const f of def.fields) { raw[f.num] = readField(dv, u8, q, f, def.le); q += f.size; }
    const devVals: { name: string; value: string; units?: string }[] = [];
    for (const d of def.dev) {
      const meta = devMeta[`${d.idx}:${d.num}`];
      const bt = BASE[meta?.type ?? 0x02] ?? BASE[0x02];
      const v = readField(dv, u8, q, { num: d.num, size: d.size, type: meta?.type ?? 0x02 }, def.le);
      q += d.size;
      if (meta && v != null) devVals.push({ name: meta.name, value: Array.isArray(v) ? v.join(', ') : String(Math.round(v * 100) / 100), units: meta.units });
      void bt;
    }
    if (forcedTs != null) raw[253] = forcedTs;
    if (typeof raw[253] === 'number') lastTs = raw[253];
    return transform(def.global, raw, devVals);
  };

  const handle = (m: FitMsg, global: number) => {
    switch (global) {
      case 0: if (!data.fileId) data.fileId = m; break;
      case 18: data.sessions.push(m); break;
      case 19: data.laps.push(m); break;
      case 20: if (typeof m.timestamp === 'number') data.records.push(m); break;
      case 21: data.events.push(m); break;
      case 23: data.devices.push(m); break;
      case 34: data.activity = m; break;
      case 8: data.hrZones.push(m); break;
      case 9: data.powerZones.push(m); break;
      case 12: data.sport.push(m); break;
      case 206: {
        const idx = m.developer_data_index, num = m.field_definition_number;
        if (typeof idx === 'number' && typeof num === 'number' && m.field_name)
          devMeta[`${idx}:${num}`] = { name: String(m.field_name), units: m.units ? String(m.units) : undefined, type: m.fit_base_type_id ?? 0x02 };
        break;
      }
      default: data.other.push(m);
    }
  };

  while (pos < end) {
    const h = u8[pos++];
    if (h & 0x80) { // compressed timestamp
      const local = (h >> 5) & 3, off = h & 0x1f;
      const ts = (lastTs & ~0x1f) + off + (off < (lastTs & 0x1f) ? 0x20 : 0);
      const def = defs[local];
      if (!def) throw new Error('Повреждённый FIT: данные без определения (compressed)');
      handle(readData(def, pos, ts), def.global); pos += def.size;
    } else {
      const local = h & 0x0f;
      if (h & 0x40) { // definition
        pos++; // reserved
        const arch = u8[pos++]; const le = arch === 0;
        const global = dv.getUint16(pos, le); pos += 2;
        const n = u8[pos++];
        const fields: FieldDef[] = []; let size = 0;
        for (let i = 0; i < n; i++) { const num = u8[pos++], sz = u8[pos++], type = u8[pos++]; fields.push({ num, size: sz, type }); size += sz; }
        const dev: Def['dev'] = [];
        if (h & 0x20) { const nd = u8[pos++]; for (let i = 0; i < nd; i++) { const num = u8[pos++], sz = u8[pos++], idx = u8[pos++]; dev.push({ num, size: sz, idx }); size += sz; } }
        defs[local] = { global, le, fields, dev, size };
      } else {
        const def = defs[local];
        if (!def) throw new Error('Повреждённый FIT: данные без определения');
        handle(readData(def, pos, null), def.global); pos += def.size;
      }
    }
  }
  data.records.sort((a, b) => a.timestamp - b.timestamp);
  return data;
}

// ─── Нормализация FIT → Activity ───
const emptyStreams = (): Streams => ({ t: [], power: [], hr: [], cadence: [], speed: [], dist: [], alt: [], temp: [] });

function metaFromMsg(group: string, m: FitMsg | null): MetaField[] {
  if (!m) return [];
  const out: MetaField[] = [];
  for (const k of Object.keys(m)) {
    if (k.startsWith('_')) continue;
    let v = m[k]; const unit = m._units?.[k];
    if (v == null) continue;
    let val: string;
    if (TS_NAMES.has(k) && typeof v === 'number') val = fmtDateFull(v);
    else if (Array.isArray(v)) val = unit === 'с' ? v.map((x: number) => fmtDur(x)).join(' / ') : v.join(', ');
    else if (typeof v === 'number') {
      if (unit === 'м/с') { val = f1(v * 3.6); out.push({ group, label: k, value: val, unit: 'км/ч' }); continue; }
      if (unit === 'с' && v > 60) { val = fmtDur(v); out.push({ group, label: k, value: val }); continue; }
      if (unit === 'м' && v >= 1000 && (k.includes('distance'))) { val = f2(v / 1000); out.push({ group, label: k, value: val, unit: 'км' }); continue; }
      val = String(Math.round(v * 100) / 100);
    } else val = String(v);
    out.push({ group, label: k, value: val, unit });
  }
  for (const d of m._dev ?? []) out.push({ group: 'Dev-поля', label: d.name, value: d.value, unit: d.units });
  return out;
}

export function fitToActivity(data: FitData, fileName: string): Activity {
  const recs = data.records;
  const ses = data.sessions.find(s => s.sport === 'cycling') ?? data.sessions[0] ?? null;
  const t0 = recs.length ? recs[0].timestamp : (ses?.start_time ?? Date.now());
  const s = emptyStreams();
  const sport = String(ses?.sport ?? 'cycling');
  const runFactor = sport === 'running' ? 2 : 1;
  let distAcc = 0, prevT = 0;
  for (const r of recs) {
    const t = (r.timestamp - t0) / 1000;
    const spd = (r.enhanced_speed ?? r.speed ?? NaN) as number;
    if (!isNaN(spd)) distAcc += spd * Math.max(0, t - prevT);
    prevT = t;
    s.t.push(t);
    s.power.push(r.power ?? NaN);
    s.hr.push(r.heart_rate ?? NaN);
    s.cadence.push(r.cadence != null ? (r.cadence + (r.fractional_cadence ?? 0)) * runFactor : NaN);
    s.speed.push(spd);
    s.dist.push(r.distance ?? NaN);
    s.alt.push(r.enhanced_altitude ?? r.altitude ?? NaN);
    s.temp.push(r.temperature ?? NaN);
  }
  if (s.dist.every(v => isNaN(v)) && s.t.length) {
    let acc = 0;
    for (let i = 0; i < s.t.length; i++) { if (i) acc += (isNaN(s.speed[i]) ? 0 : s.speed[i]) * (s.t[i] - s.t[i - 1]); s.dist[i] = acc; }
  }
  const laps: LapInfo[] = data.laps
    .filter(l => typeof l.start_time === 'number' && (l.total_timer_time ?? 0) > 0)
    .map(l => ({
      start: (l.start_time - t0) / 1000, duration: l.total_timer_time ?? 0, distance: l.total_distance ?? 0,
      avgPower: l.avg_power ?? null, maxPower: l.max_power ?? null,
      avgHr: l.avg_heart_rate ?? null, maxHr: l.max_heart_rate ?? null, avgCadence: l.avg_cadence ?? null,
    }))
    .sort((a, b) => a.start - b.start);
  const dev = data.devices.find(d => d.manufacturer) ?? data.devices[0] ?? null;
  const device = dev ? [dev.manufacturer, dev.product_name].filter(Boolean).join(' ') || undefined : undefined;
  const meta: MetaField[] = [
    ...metaFromMsg('Сессия', ses),
    ...metaFromMsg('Файл', data.fileId),
    ...metaFromMsg('Активность', data.activity),
    ...metaFromMsg('Устройство', dev),
    ...metaFromMsg('Спорт', data.sport[0] ?? null),
  ];
  if (data.powerZones.length) meta.push({ group: 'Зоны (файл)', label: 'power_zones', value: data.powerZones.map(z => z.high_value).join(' / '), unit: 'Вт' });
  if (data.hrZones.length) meta.push({ group: 'Зоны (файл)', label: 'hr_zones', value: data.hrZones.map(z => z.high_value).join(' / '), unit: 'уд/мин' });
  for (const o of data.other.slice(0, 6)) meta.push(...metaFromMsg('Прочее', o));
  meta.push({ group: 'Импорт', label: 'Записей (records)', value: String(recs.length) });
  meta.push({ group: 'Импорт', label: 'Кругов (laps)', value: String(data.laps.length) });
  meta.push({ group: 'Импорт', label: 'Событий (events)', value: String(data.events.length) });
  return {
    id: uid(), name: fileName.replace(/\.fit$/i, '').replace(/[_-]+/g, ' '),
    source: 'fit', sport, subSport: ses?.sub_sport ? String(ses.sub_sport) : undefined,
    start: ses?.start_time ?? t0, device, streams: s, laps, meta,
    fitTss: ses?.training_stress_score ?? null, fitNp: ses?.normalized_power ?? null, fitIf: ses?.intensity_factor ?? null,
    fileCalories: ses?.total_calories ?? null, fileFtp: ses?.threshold_power ?? null,
    hintDur: ses?.total_timer_time ?? 0, hintDist: ses?.total_distance ?? 0,
  };
}

export const fitSportLabel = sportLabel;