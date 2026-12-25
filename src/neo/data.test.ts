import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clk, fmtMin, head, untilText } from './data';
import { addSession, clearSessions, settings } from '../store';
import type { Session } from '../engine';
import { HOUR, MIN } from '../time';

const rec = (id: string, start: number, ms: number): Session => ({
  id,
  mode: 'stopwatch',
  start,
  end: start + ms,
  studyMs: ms,
  laps: [],
  firstLap: 1,
});

describe('新デザインの数字', () => {
  beforeEach(() => clearSessions());

  it('目盛りの文字：分・時間・半端な秒', () => {
    expect(fmtMin(25)).toBe('25分');
    expect(fmtMin(60)).toBe('1時間');
    expect(fmtMin(90)).toBe('1時間30分');
    expect(fmtMin(1.5)).toBe('1:30');
    expect(fmtMin(4 / 60)).toBe('0:04');
  });

  it('時刻は日をまたいでも 0:00〜23:59', () => {
    expect(clk(0)).toBe('0:00');
    expect(clk(-30)).toBe('23:30');
    expect(clk(24 * 60 + 5)).toBe('0:05');
  });

  it('何時まで：半日より先は日付も', () => {
    const now = new Date(2026, 11, 25, 23, 30).getTime();
    expect(untilText(25 * MIN, now)).toBe('23:55 まで');
    expect(untilText(3 * HOUR, now)).toBe('2:30 まで');
    expect(untilText(13 * HOUR, now)).toBe('明日 12:30 まで');
    expect(untilText(30 * HOUR, now)).toBe('12/27 5:30 まで');
    expect(untilText(12 * HOUR, new Date(2026, 11, 25, 8, 0).getTime())).toBe('20:00 まで');
    expect(untilText(200 * HOUR, now)).toBe('1/3 7:30 まで');
  });

  it('統計の上の3枚：今日・今週・先週の同じところまでとの差', () => {
    settings.dayBoundaryMin = 0;
    settings.weekStartsOn = 1;
    const now = new Date(2026, 11, 23, 12, 0).getTime(); // 水曜の昼
    vi.setSystemTime(now);
    addSession(rec('a', now - 2 * HOUR, 50 * MIN)); // 今日
    addSession(rec('b', new Date(2026, 11, 21, 20, 0).getTime(), HOUR)); // 月曜
    addSession(rec('c', new Date(2026, 11, 14, 20, 0).getTime(), 30 * MIN)); // 先週の月曜
    addSession(rec('d', new Date(2026, 11, 18, 20, 0).getTime(), 5 * HOUR)); // 先週の金曜（まだ比べない）
    const h = head(now);
    expect(h.today).toBe(50 * MIN);
    expect(h.week).toBe(110 * MIN);
    expect(h.diff).toBe(80 * MIN);
    expect(h.days).toHaveLength(14);
    expect(h.days[13]).toBe(50 * MIN);
    expect(h.days[11]).toBe(HOUR);
    vi.useRealTimers();
  });
});
