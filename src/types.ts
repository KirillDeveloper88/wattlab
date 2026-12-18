export type Theme = 'light' | 'dark' | 'system';
export type View = 'dashboard' | 'activity' | 'import' | 'settings';
export type SeriesKey = 'power' | 'hr' | 'cadence' | 'speed' | 'alt' | 'wbal';

export interface Athlete {
  name: string; weight: number; ftp: number; wPrime: number;
  maxHr: number; lthr: number; restHr: number;
}
export interface Settings { athlete: Athlete; theme: Theme; }

export interface Streams {
  t: number[]; power: number[]; hr: number[]; cadence: number[];
  speed: number[]; dist: number[]; alt: number[]; temp: number[];
}
export interface LapInfo {
  start: number; duration: number; distance: number;
  avgPower: number | null; maxPower: number | null;
  avgHr: number | null; maxHr: number | null; avgCadence: number | null;
}
export interface MetaField { group: string; label: string; value: string; unit?: string; }

export interface Activity {
  id: string; name: string; source: 'fit' | 'csv' | 'demo';
  sport: string; subSport?: string; start: number; device?: string;
  streams: Streams; laps: LapInfo[]; meta: MetaField[];
  fitTss?: number | null; fitNp?: number | null; fitIf?: number | null;
  fileCalories?: number | null; fileFtp?: number | null;
  hintDur?: number; hintDist?: number; kind?: string;
}

export interface Uniform {
  n: number; power: number[]; hr: number[]; cadence: number[];
  speed: number[]; alt: number[]; dist: number[];
  has: { power: boolean; hr: boolean; cadence: boolean; speed: boolean; alt: boolean };
}
export interface ZoneStat {
  zone: number; name: string; from: number; to: number | null;
  seconds: number; pct: number; color: string;
}
export interface Analysis {
  hasPower: boolean; hasHr: boolean;
  elapsed: number; timer: number; distance: number; ascent: number; descent: number;
  avgPower: number | null; maxPower: number | null; np: number | null;
  workKj: number | null; calories: number | null;
  if_: number | null; tss: number | null; tssSource: 'power' | 'file' | 'hr' | null;
  avgHr: number | null; maxHr: number | null;
  avgCadence: number | null; maxCadence: number | null;
  avgSpeed: number | null; maxSpeed: number | null;
  vi: number | null; ef: number | null; decoupling: number | null;
  wbalMin: number | null; eftp: number | null; eftpCp: number | null;
  zones: ZoneStat[]; hrZones: ZoneStat[];
  mmp: { t: number; w: number }[]; bests: { t: number; w: number }[];
  u: Uniform; wbal: number[];
}
export interface PmcPoint { day: number; tss: number; ctl: number; atl: number; tsb: number; }
export interface WeekAgg { label: string; monday: number; tss: number; sec: number; count: number; }

export interface ImportItem {
  id: string; name: string; size: number;
  status: 'pending' | 'ok' | 'error'; error?: string; activityId?: string; points?: number;
}
export interface Toast {
  id: string; msg: string; kind: 'ok' | 'err' | 'info';
  action?: { label: string; run: () => void };
}