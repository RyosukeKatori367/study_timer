import { describe, expect, it } from 'vitest';
import { monthBars, sessionsIn, shiftMonth, yearBars } from './periods';
import { studyByDay } from './plans';
import type { Session } from './engine';

const H = 3600000;
const s = (d: string, h: number, ms: number, material?: string): Session => {
  const [y, m, day] = d.split('-').map(Number);
  const start = new Date(y, m - 1, day, h).getTime();
  return { id: `${d}-${h}`, mode: 'stopwatch', start, end: start + ms, studyMs: ms, laps: [], firstLap: 1, ...(material ? { material } : {}) };
};

const list = [s('2026-11-03', 9, 2 * H, 'm1'), s('2026-11-03', 20, H), s('2026-11-29', 10, H, 'm1'), s('2026-12-01', 1, H, 'm2'), s('2025-11-03', 9, H)];

describe('月・年の集計', () => {
  it('月は日ごと（その月の日数ぶん）', () => {
    const bars = monthBars(studyByDay(list), 2026, 10);
    expect(bars).toHaveLength(30);
    expect(bars[2].ms).toBe(3 * H);
    expect(bars[2].mats).toEqual(expect.arrayContaining([['m1', 2 * H], ['', H]]));
    expect(bars[28].ms).toBe(H);
    expect(bars.reduce((a, b) => a + b.ms, 0)).toBe(4 * H);
  });
  it('1日の区切りが4時なら、深夜1時はその前の日', () => {
    const bars = monthBars(studyByDay(list, 4 * 60), 2026, 10);
    expect(bars[29].ms).toBe(H); // 12/1 の 1時 → 11/30
  });
  it('年は月ごと（ほかの年は入れない）', () => {
    const bars = yearBars(studyByDay(list), 2026);
    expect(bars).toHaveLength(12);
    expect(bars[10].ms).toBe(4 * H);
    expect(bars[11].ms).toBe(H);
    expect(bars[0].ms).toBe(0);
  });
  it('期間の記録と、何か月前', () => {
    expect(sessionsIn(list, '2026-11')).toHaveLength(3);
    expect(sessionsIn(list, '2026')).toHaveLength(4);
    expect(shiftMonth(new Date(2026, 0, 15), 1)).toEqual({ y: 2025, m: 11 });
  });
});
