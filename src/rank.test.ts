import { describe, expect, it } from 'vitest';
import { seasonAt } from './seasons';
import {
  DAY_CAP,
  RANKS,
  downCount,
  firstLadder,
  judge,
  jstAt,
  ladderAt,
  ladderMs,
  ladders,
  nextTier,
  rankDay,
  seasonRewards,
  statusAt,
  upCount,
  type SeasonRecs,
} from './rank';
import { HOUR } from './time';

const c1s1 = seasonAt('2026-12-15')!;
const c1s2 = seasonAt('2026-12-22')!;
/** 40日のシーズン（2026-12-24 に9日に縮める前の C1S2。長いシーズンの計算を確かめる） */
const long = { ...c1s2, days: 40, end: '2027-01-30' };

describe('ラダーの区切り', () => {
  it('日本時間の朝4時で区切る', () => {
    expect(rankDay(jstAt('2026-12-16', 3) + 59 * 60000)).toBe('2026-12-15');
    expect(rankDay(jstAt('2026-12-16', 4))).toBe('2026-12-16');
  });

  it('C1S1（24日）は3日ずつ8回。12/13 4:00 からのラダーから数える', () => {
    const ls = ladders(c1s1);
    expect(ls).toHaveLength(8);
    expect(firstLadder(c1s1)).toBe(5);
    expect(ls[5].start).toBe(jstAt('2026-12-13', 4));
    expect(ls[5].end).toBe(jstAt('2026-12-16', 4));
    expect(ls[7].end).toBe(jstAt('2026-12-22', 4));
    expect(ls[5].id).toBe(`c1s1-5-${jstAt('2026-12-16', 4) / 1000}`);
    expect(ls[5].id).toMatch(/^c[0-9]+s[0-9]+-[0-9]{1,2}-[0-9]{10}$/);
  });

  it('C1S2（12/30 まで）は3回。もう始まっていたラダーの名前と区切りは変わらない', () => {
    const ls = ladders(c1s2);
    expect(ls).toHaveLength(3);
    expect(ls[2].end).toBe(jstAt('2026-12-31', 4));
    expect(ls.map((l) => l.id)).toEqual(ladders(long).slice(0, 3).map((l) => l.id));
  });

  it('40日のシーズンは13回、最後だけ4日', () => {
    const ls = ladders(long);
    expect(ls).toHaveLength(13);
    expect(ls[0].start).toBe(jstAt('2026-12-22', 4));
    expect(ls[12].end - ls[12].start).toBe(4 * 24 * HOUR);
    expect(ls[12].end).toBe(jstAt('2027-01-31', 4));
  });

  it('その時刻のラダー', () => {
    expect(ladderAt(jstAt('2026-12-15', 18))?.id).toBe(ladders(c1s1)[5].id);
    // 12/22 の 3:59 はまだ C1S1 の最後のラダー
    expect(ladderAt(jstAt('2026-12-22', 3) + 59 * 60000)?.season.id).toBe('c1s1');
    expect(ladderAt(jstAt('2026-12-22', 4))?.season.id).toBe('c1s2');
  });
});

describe('ラダーで比べる時間', () => {
  const l = ladders(c1s1)[5];
  it('1日10時間まで・ラダーの外は数えない', () => {
    const at = (day: string, h: number) => jstAt(day, h);
    const ms = ladderMs(l, [
      { start: at('2026-12-13', 8), studyMs: 7 * HOUR },
      { start: at('2026-12-13', 20), studyMs: 6 * HOUR }, // 同じ日で13時間 → 10時間
      { start: at('2026-12-14', 2), studyMs: 1 * HOUR }, // 夜中の2時は前の日（12/13）
      { start: at('2026-12-14', 10), studyMs: 2 * HOUR },
      { start: at('2026-12-13', 3), studyMs: 5 * HOUR }, // ラダーの前
      { start: at('2026-12-16', 5), studyMs: 5 * HOUR }, // ラダーのあと
    ]);
    expect(ms).toBe(DAY_CAP + 2 * HOUR);
  });
});

describe('昇格・降格', () => {
  const e = (uid: string, h: number) => ({ uid, ms: h * HOUR });

  it('上がれる人数は切り上げ、下がる人数は切り捨て', () => {
    expect([1, 2, 3, 4, 10, 12].map(upCount)).toEqual([1, 1, 1, 2, 3, 4]);
    expect([1, 2, 3, 4, 10, 12].map(downCount)).toEqual([0, 0, 0, 1, 3, 3]);
  });

  it('上位30%で上がる。シルバー・ゴールドへは上のランクの残留ラインも要る', () => {
    const list = [e('a', 10), e('b', 8), e('c', 5), e('d', 4), e('e', 3), e('f', 2), e('g', 1), e('h', 0.5), e('i', 0.2), e('j', 0.1)];
    // シルバー（1）→ ゴールド：上がれるのは3人、ゴールドの残留ラインは6時間
    expect(judge(1, 'a', list).outcome).toBe('up');
    expect(judge(1, 'b', list).outcome).toBe('up');
    expect(judge(1, 'c', list).outcome).toBe('stay'); // 3位だが6時間に届かない（3時間以上なので残る）
    // ゴールド（2）→ プラチナ：順位だけ。ただしゴールドの残留ライン（6時間）は要る
    expect(judge(2, 'a', list).outcome).toBe('up');
    expect(judge(2, 'b', list).outcome).toBe('up');
    expect(judge(2, 'c', list).outcome).toBe('down'); // 3位だが残留ラインに届かない
    // ブロンズ（0）：シルバーの残留ラインは3時間
    expect(judge(0, 'a', list).outcome).toBe('up');
    expect(judge(0, 'c', list).outcome).toBe('up'); // 3位（上がれるのは3人まで）で3時間以上
    expect(judge(0, 'd', list).outcome).toBe('stay');
  });

  it('下位30%は下がる。ブロンズは下がらない', () => {
    const list = [e('a', 20), e('b', 18), e('c', 16), e('d', 14)];
    expect(judge(1, 'd', list).outcome).toBe('down');
    expect(judge(0, 'd', list).outcome).toBe('stay');
    expect(judge(1, 'c', list).outcome).toBe('stay');
  });

  it('同じ時間の人は同じ順位（上がるほうに甘く、下がるほうにも甘く）', () => {
    const list = [e('a', 10), e('b', 10), e('c', 10), e('d', 10)];
    const r = list.map((x) => judge(1, x.uid, list).outcome);
    expect(r).toEqual(['up', 'up', 'up', 'up']);
  });

  it('ひとりだけのランク：残留ライン以上なら上がり、届かなければ下がる', () => {
    expect(judge(3, 'a', [e('a', 13)]).outcome).toBe('up');
    expect(judge(3, 'a', [e('a', 10)]).outcome).toBe('up');
    expect(judge(3, 'a', [e('a', 5)]).outcome).toBe('down');
    // シルバーへは3時間要る
    expect(judge(0, 'a', [e('a', 2)]).outcome).toBe('stay');
    expect(judge(0, 'a', [e('a', 3)]).outcome).toBe('up');
  });

  it('勉強していなければ参加していない（1つ下がる。ブロンズはそのまま）', () => {
    const r = judge(2, 'z', [e('a', 10)]);
    expect(r.outcome).toBe('absent');
    expect(nextTier(2, 'absent')).toBe(1);
    expect(nextTier(0, 'absent')).toBe(0);
  });

  it('Ephemeral：Astral の1位、3人以上のときだけ。残留ラインに届かなければなれない', () => {
    const astral = [e('a', 25), e('b', 20), e('c', 17)];
    expect(judge(5, 'a', astral)).toMatchObject({ outcome: 'stay', eph: true, place: 1 });
    expect(judge(5, 'b', astral).eph).toBe(false);
    expect(judge(5, 'a', astral.slice(0, 2)).eph).toBe(false);
    expect(judge(5, 'a', [e('a', 14), e('b', 13), e('c', 12)]).eph).toBe(false);
    // 同じ時間なら uid の小さいほう（1人だけ）
    const tie = [e('b', 25), e('a', 25), e('c', 17)];
    expect(judge(5, 'a', tie).eph).toBe(true);
    expect(judge(5, 'b', tie).eph).toBe(false);
  });
});

describe('シーズンの記録と報酬', () => {
  it('前の結果が出ていないラダーのランクはまだ決まらない', () => {
    const recs: SeasonRecs = { 0: { t: 0, o: 'up' }, 1: { t: 1 } };
    expect(statusAt(c1s2, recs, 0)).toEqual({ t: 0, e: false });
    expect(statusAt(c1s2, recs, 1)).toEqual({ t: 1, e: false });
    expect(statusAt(c1s2, recs, 2)).toBeNull();
  });

  it('そのランク以上で3回参加したら、そのランクまでのアイコン', () => {
    const recs: SeasonRecs = {
      0: { t: 0, o: 'up' },
      1: { t: 1, o: 'up' },
      2: { t: 2, o: 'stay' },
      3: { t: 2, o: 'absent' },
      4: { t: 1, o: 'up' },
      5: { t: 2, o: 'stay' },
    };
    const r = seasonRewards(long, recs, false);
    expect(r.counts.slice(0, 4)).toEqual([5, 4, 2, 0]);
    expect(r.tiers).toEqual([0, 1]);
  });

  it('シーズン終了時のランクまでのアイコン。Ephemeral は合計7回か、最後に Ephemeral', () => {
    const recs: SeasonRecs = {};
    for (let k = 0; k < 12; k++) recs[k] = { t: 0, o: 'absent' };
    recs[12] = { t: 4, o: 'up', ne: false };
    const end = seasonRewards(long, recs, true);
    expect(end.tiers).toEqual([0, 1, 2, 3, 4, 5]);
    expect(end.ephemeral).toBe(false);
    recs[12] = { t: 5, o: 'stay', ne: true };
    expect(seasonRewards(long, recs, true).ephemeral).toBe(true);
    expect(seasonRewards(long, recs, false).ephemeral).toBe(false);
    const seven: SeasonRecs = {};
    for (let k = 0; k < 7; k++) seven[k] = { t: 5, o: 'stay', ne: true };
    expect(seasonRewards(long, seven, false).ephemeral).toBe(true);
  });

  it('1回も参加していなければ何もない', () => {
    const recs: SeasonRecs = { 12: { t: 0, o: 'absent' } };
    expect(seasonRewards(long, recs, true)).toMatchObject({ tiers: [], ephemeral: false });
  });

  it('残留ラインは上のランクほど高い', () => {
    for (let i = 1; i < RANKS.length; i++) expect(RANKS[i].keep).toBeGreaterThan(RANKS[i - 1].keep);
  });
});
