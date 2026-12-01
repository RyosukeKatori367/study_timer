import { describe, expect, it } from 'vitest';
import { FESTS, fesDays, fesPhase, inkLeft, inkRate, scoreFes, type FesMember } from './fes';

const f = FESTS[0];
const H = 3600000;
const m = (uid: string, team: string, days: Record<string, number>): FesMember => ({
  uid,
  team,
  ms: Object.values(days).reduce((a, b) => a + b, 0) * H,
  days: Object.fromEntries(Object.entries(days).map(([d, h]) => [d, h * H])),
  used: 0,
});

describe('フェス', () => {
  it('期末フェスは 12/2〜12/15 の14日、参加は12/4まで', () => {
    expect(fesDays(f)).toHaveLength(14);
    expect(fesDays(f)[0]).toBe('2026-12-02');
    expect(fesDays(f)[13]).toBe('2026-12-15');
    expect(fesPhase(f, f.start - 1)).toBe('entry');
    expect(fesPhase(f, f.start)).toBe('live');
    expect(fesPhase(f, f.end)).toBe('result');
  });

  it('3部門：1人あたりの時間・塗ったマス・2時間達成率。勝った部門が多いほうが優勝', () => {
    const list = [
      m('a1', 'kotsu', { '2026-12-02': 2, '2026-12-03': 2 }),
      m('a2', 'kotsu', { '2026-12-02': 2, '2026-12-03': 1 }),
      m('b1', 'oikomi', { '2026-12-02': 0.5, '2026-12-03': 9 }),
    ];
    const board = { c0: 'oikomi', c1: 'oikomi', c2: 'kotsu' };
    const s = scoreFes(f, list, board, '2026-12-03');
    const [a, b] = s.teams;
    expect(a.perHead).toBe(3.5 * H);
    expect(b.perHead).toBe(9.5 * H);
    expect(a.rate).toBeCloseTo(3 / 4);
    expect(b.rate).toBeCloseTo(1 / 2);
    expect(a.todayDone).toBe(1);
    expect(s.wins).toEqual({ time: 'oikomi', land: 'oikomi', rate: 'kotsu' });
    expect(s.winner).toBe('oikomi');
  });

  it('同点の部門は引き分け、部門の数が同じなら1人あたりの時間で決める', () => {
    const list = [m('a1', 'kotsu', { '2026-12-02': 3 }), m('b1', 'oikomi', { '2026-12-02': 1 })];
    const s = scoreFes(f, list, { c0: 'kotsu', c1: 'oikomi' }, '2026-12-02');
    expect(s.wins.land).toBeNull();
    expect(s.wins.time).toBe('kotsu');
    expect(s.wins.rate).toBe('kotsu');
    expect(s.winner).toBe('kotsu');
    const even = scoreFes(f, [m('a1', 'kotsu', { '2026-12-02': 3 }), m('b1', 'oikomi', { '2026-12-02': 3 })], {}, '2026-12-02');
    expect(even.winner).toBeNull();
  });

  it('陣取り：人数の少ない陣営ほど1時間で多く塗れる（0.5〜3倍）', () => {
    const list = [m('a1', 'kotsu', {}), m('a2', 'kotsu', {}), m('a3', 'kotsu', {}), m('b1', 'oikomi', {})];
    expect(inkRate(f, list, 'kotsu')).toBeCloseTo(4 * (2 / 3));
    expect(inkRate(f, list, 'oikomi')).toBeCloseTo(8);
    expect(inkLeft(f, list, 'oikomi', 1.5 * H, 5)).toBe(7);
    expect(inkLeft(f, list, 'oikomi', 0, 5)).toBe(0);
  });
});
