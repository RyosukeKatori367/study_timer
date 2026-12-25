// 新デザインの画面に出す、教材・時間のまとめ（中身はいまのアプリの記録と設定から）

import { materialColor } from '../colors';
import { activeMaterials, getSessions, materialById, materialGenres, materialName, settings } from '../store';
import { studyDayStart, studyWeekStart, summarize } from '../summary';
import { DAY, HOUR, MIN, SEC, dayStart, fmtHM, fmtRemain, pad2 } from '../time';

export const MODES = ['タイマー', 'ストップウォッチ', 'ポモドーロ', '手入力'];

export interface Mat {
  id: string | null;
  name: string;
  c: string;
  genre: string;
  img?: string;
}
export const matOf = (id: string | null | undefined): Mat => {
  const m = materialById(id);
  return { id: id ?? null, name: materialName(id), c: materialColor(id), genre: m?.genre ?? '', img: m?.img };
};
/** 今使っている教材（並び順）と、そのジャンル（なければ「その他」にまとめる） */
export const mats = (): Mat[] => activeMaterials().map((m) => matOf(m.id));
/** ピン留めした教材 */
export const pinned = (): Mat[] =>
  activeMaterials()
    .filter((m) => m.pinned)
    .map((m) => matOf(m.id));
export const OTHER = 'その他';
export function genres(): string[] {
  const g = materialGenres();
  return g.length && activeMaterials().some((m) => !m.genre) ? [...g, OTHER] : g;
}
export const inGenre = (g: string): Mat[] => mats().filter((m) => (m.genre || OTHER) === g);

const opt = () => ({ boundaryMin: settings.dayBoundaryMin, weekStartsOn: settings.weekStartsOn });
/** 今週の、教材ごとの時間 */
export function weekByMat(now = Date.now()): Map<string, number> {
  const from = studyWeekStart(now, opt());
  const m = new Map<string, number>();
  const ss = getSessions();
  for (let i = ss.length - 1; i >= 0; i--) {
    const s = ss[i];
    if (s.start >= from && s.material) m.set(s.material, (m.get(s.material) ?? 0) + s.studyMs);
  }
  return m;
}

export interface Head {
  today: number;
  week: number;
  diff: number;
  days: number[];
}
/** 統計の上の3枚：今日・今週（先週の同じところまでとの差）・この2週間 */
export function head(now = Date.now()): Head {
  const ss = getSessions();
  const w = summarize(ss, now, opt());
  const day0 = studyDayStart(now, settings.dayBoundaryMin);
  const lastFrom = studyWeekStart(w.weekStart - HOUR, opt());
  const until = lastFrom + (now - w.weekStart);
  let last = 0;
  const days = Array<number>(14).fill(0);
  for (const s of ss) {
    if (s.start >= lastFrom && s.start < until) last += s.studyMs;
    const k = 13 - Math.round((day0 - studyDayStart(s.start, settings.dayBoundaryMin)) / (24 * HOUR));
    if (k >= 0 && k < 14) days[k] += s.studyMs;
  }
  return { today: w.todayMs, week: w.weekMs, diff: w.weekMs - last, days };
}

/** 「5時間20分」の単位だけ小さく */
export const bigHm = (ms: number): string => fmtHM(ms).replace(/(時間|分)/g, '<small>$1</small>');
/** 目盛りの文字：25分・1時間・1時間30分。半端な秒があるときは 1:30 */
export function fmtMin(min: number): string {
  const ms = Math.round(min * 60) * SEC;
  if (ms % MIN) return fmtRemain(ms);
  const h = Math.floor(ms / HOUR);
  const m = Math.round((ms % HOUR) / MIN);
  return h ? `${h}時間${m ? `${m}分` : ''}` : `${m}分`;
}
/** 0時からの分 → 14:05 */
export function clk(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${pad2(m % 60)}`;
}
export const clockOf = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getHours()}:${pad2(d.getMinutes())}`;
};
/** 何時まで。半日より先は、いつの時刻か分かるように日付も（「明日 6:30 まで」「12/27 6:30 まで」） */
export function untilText(ms: number, now: number): string {
  const at = now + ms;
  const days = ms < 12 * HOUR ? 0 : Math.round((dayStart(at) - dayStart(now)) / DAY);
  const d = new Date(at);
  return `${days > 1 ? `${d.getMonth() + 1}/${d.getDate()} ` : days ? '明日 ' : ''}${clockOf(at)} まで`;
}
