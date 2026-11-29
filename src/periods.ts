// 統計の「月」「年」の表示に使う集計（画面から切り離してテストする）。
// 日の区切りは記録を始めた時刻で決める（カレンダーと同じ。src/plans.ts の studyByDay）。

import type { Session } from './engine';
import { studyDayKey, type DayMaterialMs } from './plans';

export interface PeriodBar {
  /** 日なら '2026-11-29'、月なら '2026-11' */
  key: string;
  /** 下に出す数字（日にち・月） */
  n: number;
  ms: number;
  /** 教材ごと [教材の id（教材なしは ''）, ms] */
  mats: [string, number][];
}

const pad = (n: number): string => String(n).padStart(2, '0');
export const monthKey = (y: number, m: number): string => `${y}-${pad(m + 1)}`;

/** その月の日ごと（m は 0〜11） */
export function monthBars(by: DayMaterialMs, y: number, m: number): PeriodBar[] {
  const days = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: days }, (_, i) => {
    const key = `${monthKey(y, m)}-${pad(i + 1)}`;
    const mats = [...(by.get(key)?.entries() ?? [])];
    return { key, n: i + 1, ms: mats.reduce((a, [, ms]) => a + ms, 0), mats };
  });
}

/** その年の月ごと */
export function yearBars(by: DayMaterialMs, y: number): PeriodBar[] {
  const out: PeriodBar[] = Array.from({ length: 12 }, (_, m) => ({ key: monthKey(y, m), n: m + 1, ms: 0, mats: [] }));
  const acc = out.map(() => new Map<string, number>());
  for (const [key, mats] of by) {
    if (!key.startsWith(`${y}-`)) continue;
    const m = Number(key.slice(5, 7)) - 1;
    for (const [id, ms] of mats) {
      acc[m].set(id, (acc[m].get(id) ?? 0) + ms);
      out[m].ms += ms;
    }
  }
  out.forEach((b, i) => (b.mats = [...acc[i].entries()]));
  return out;
}

/** 日の key が prefix（'2026-11' や '2026'）で始まる記録 */
export function sessionsIn(sessions: readonly Session[], prefix: string, boundaryMin = 0): Session[] {
  return sessions.filter((s) => studyDayKey(s.start, boundaryMin).startsWith(prefix));
}

/** 何か月前・何年前の年と月（offset 0 が今） */
export function shiftMonth(now: Date, offset: number): { y: number; m: number } {
  const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  return { y: d.getFullYear(), m: d.getMonth() };
}
