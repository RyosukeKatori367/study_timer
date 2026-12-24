// ランク（2026-12-15、ユーザーの案。バロ・エペのようなランク）。ここは計算だけ（Firebase は src/cloud/rank.ts、流れは src/rankflow.ts）。
// - シーズンを3日ずつの「ラダー」に分ける（日本時間の朝4時で区切る。最後のラダーだけ余りの日を足して長い）
// - シーズンのはじめは全員ブロンズ。ラダーでは同じランクの人どうしで、その3日の勉強時間を比べる
// - 上位30%（切り上げ）なら1つ上がる。シルバー・ゴールドへ上がるときだけ、上のランクの残留ライン以上も要る。
//   プラチナから上は順位だけ（2026-12-15 夕方、ユーザー「ゴールドとかまでならいいけど指定時間で昇格はおもんなくね」）。
//   ただし今のランクの残留ラインに届いていなければ上がれない（下がる）
//   下位30%（切り捨て。少ない人数で全員が落ちないように）か、今のランクの残留ラインに届かなければ1つ下がる
// - ラダーの3日に1回も記録していない人はラダーに入らず、1つ下がる（ブロンズはそのまま）
// - Astral の1位（Astral のラダーが3人以上のとき）は、次のラダーのあいだ Ephemeral（世界で1人。続けて1位なら続投）
// - 1日に数えるのは10時間まで。手入力の記録も数える（どちらもユーザーの指定）
// - ラダーが終わるまで、同じランクのほかの人の勉強時間は見えない（ユーザーの指定。ルールで読めないようにしている）
// - 報酬は、そのランクのアイコン（シーズンごとに少し模様が変わる）。シーズン終了時にそのランク以上、
//   または、そのランク以上で3回ラダーに参加したらもらえる。Ephemeral は合計7回か、シーズン終了時に Ephemeral
// - 2026-12-24（ユーザーの指示）：ランクは C1S2（12/30 まで）で終わり。12/31 に最後の結果、2027-01-01 にタブが消える（src/seasons.ts）
// - C1S1 の残り（12/13〜12/21）はプレシーズン（報酬なし・試運転）。本番は C1S2 から

import { addDayKey, seasonAt, seasonsUntil, type Season } from './seasons';
import { HOUR } from './time';

export interface RankDef {
  id: string;
  name: string;
  /** 残留ライン（ラダーの3日でこれだけ勉強しないと下がる） */
  keep: number;
}

export const RANKS: readonly RankDef[] = [
  { id: 'bronze', name: 'ブロンズ', keep: 0 },
  { id: 'silver', name: 'シルバー', keep: 3 * HOUR },
  { id: 'gold', name: 'ゴールド', keep: 6 * HOUR },
  { id: 'platinum', name: 'プラチナ', keep: 9 * HOUR },
  { id: 'diamond', name: 'ダイヤ', keep: 12 * HOUR },
  { id: 'astral', name: 'Astral', keep: 15 * HOUR },
];
export const TOP_TIER = RANKS.length - 1;
/** ここ（ゴールド）までは、上がるときに上のランクの残留ラインも要る。その先は順位だけ */
export const UP_LINE_UNTIL = 2;
/** tier から上がるのに要る時間（上のランクの残留ラインか、今のランクの残留ライン） */
export const upNeed = (tier: number): number => (tier + 1 <= UP_LINE_UNTIL ? RANKS[tier + 1].keep : RANKS[tier].keep);
/** 上がるのに時間の条件がある（今のランクの残留ラインとは別に） */
export const upHasLine = (tier: number): boolean => tier + 1 <= UP_LINE_UNTIL;
export const EPHEMERAL = { id: 'ephemeral', name: 'Ephemeral' } as const;

export const LADDER_DAYS = 3;
/** 日本時間の朝4時で区切る（夜中の勉強が前の日に入るように） */
export const LADDER_HOUR = 4;
/** ラダーが終わってから記録を送れる時間。結果はそのあとに出る（ルールの rankOpen と同じ） */
export const SETTLE_MS = 3 * HOUR;
/** 1日に数える上限 */
export const DAY_CAP = 10 * HOUR;
export const UP_RATE = 0.3;
export const DOWN_RATE = 0.3;
/** Ephemeral を出すのは、Astral のラダーがこの人数以上のとき */
export const EPH_MIN = 3;
/** この回数、そのランク以上でラダーに参加したら、そのランクのアイコンがもらえる */
export const REWARD_LADDERS = 3;
/** Ephemeral のアイコンは、合計この回数 Ephemeral になったら（半シーズン） */
export const EPH_REWARD_LADDERS = 7;
/** 報酬のないシーズン（試運転） */
export const PRESEASONS = ['c1s1'];
/** そのシーズンのどのラダーから数えるか（C1S1 は 12/13 からのラダー。始めた日より前のぶん） */
const FIRST_LADDER: Record<string, number> = { c1s1: 5 };

const DAY = 24 * HOUR;

/** 日本時間の day の h 時 */
export const jstAt = (day: string, h: number): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), h - 9);

/** ランクで数える日（日本時間の朝4時で区切る） */
export const rankDay = (ts: number): string => new Date(ts + (9 - LADDER_HOUR) * HOUR).toISOString().slice(0, 10);

export interface Ladder {
  season: Season;
  /** シーズンの中で何番目か（0 から） */
  k: number;
  /** シーズンのラダーの数 */
  count: number;
  start: number;
  /** 終わり（含まない） */
  end: number;
  /** 'c1s2-0-1798434000'（Firebase の文書の名前。終わりの時刻の秒を入れて、ルールで「終わったか」を見る） */
  id: string;
}

export function ladders(s: Season): Ladder[] {
  const count = Math.max(1, Math.floor(s.days / LADDER_DAYS));
  const base = jstAt(s.start, LADDER_HOUR);
  const last = jstAt(addDayKey(s.start, s.days), LADDER_HOUR);
  return Array.from({ length: count }, (_, k) => {
    const start = base + k * LADDER_DAYS * DAY;
    const end = k === count - 1 ? last : start + LADDER_DAYS * DAY;
    return { season: s, k, count, start, end, id: `${s.id}-${k}-${Math.round(end / 1000)}` };
  });
}

export const firstLadder = (s: Season): number => FIRST_LADDER[s.id] ?? 0;
/** 表示する番号（数えはじめのラダーが 1。プレシーズンは 12/13 からのラダーが 1） */
export const ladderNo = (season: string, k: number): number => k - (FIRST_LADDER[season] ?? 0) + 1;
/** 表示するラダーの数 */
export const ladderTotal = (s: Season): number => ladders(s).length - firstLadder(s);
export const isPreseason = (s: Season): boolean => PRESEASONS.includes(s.id);

/** その時刻のラダー（シーズンの外なら null） */
export function ladderAt(ts: number): Ladder | null {
  const s = seasonAt(rankDay(ts));
  if (!s) return null;
  return ladders(s).find((l) => l.start <= ts && ts < l.end) ?? null;
}

/** その時刻のシーズンと、ひとつ前（結果を出し終えていないかもしれない） */
export function rankSeasons(ts: number): Season[] {
  const list = seasonsUntil(rankDay(ts));
  return list.slice(-2);
}

/** ラダーで比べる勉強時間（記録を始めた時刻で数える。1日10時間まで） */
export function ladderMs(l: Pick<Ladder, 'start' | 'end'>, sessions: readonly { start: number; studyMs: number }[]): number {
  const byDay = new Map<string, number>();
  for (const x of sessions) {
    if (x.start < l.start || x.start >= l.end || !(x.studyMs > 0)) continue;
    const d = rankDay(x.start);
    byDay.set(d, (byDay.get(d) ?? 0) + x.studyMs);
  }
  let ms = 0;
  for (const v of byDay.values()) ms += Math.min(DAY_CAP, v);
  return Math.round(ms);
}

/** ラダーの日ごとの時間（raw＝記録の合計、ms＝数える分。1日10時間まで） */
export function ladderDays(l: Pick<Ladder, 'start' | 'end'>, sessions: readonly { start: number; studyMs: number }[]): { day: string; raw: number; ms: number }[] {
  const n = Math.round((l.end - l.start) / DAY);
  const days = Array.from({ length: n }, (_, i) => rankDay(l.start + i * DAY + HOUR));
  const raw = new Map(days.map((d) => [d, 0]));
  for (const x of sessions) {
    if (x.start < l.start || x.start >= l.end || !(x.studyMs > 0)) continue;
    const d = rankDay(x.start);
    if (raw.has(d)) raw.set(d, raw.get(d)! + x.studyMs);
  }
  return days.map((day) => ({ day, raw: raw.get(day)!, ms: Math.min(DAY_CAP, raw.get(day)!) }));
}

export type Outcome = 'up' | 'stay' | 'down' | 'absent';

export interface Entry {
  uid: string;
  ms: number;
}

export interface Judged {
  outcome: Outcome;
  /** 次のラダーで Ephemeral */
  eph: boolean;
  /** 順位（1 から。同じ時間の人は同じ順位）。参加していなければ 0 */
  place: number;
  /** そのラダーの人数（勉強した人だけ） */
  n: number;
  /** 上がれる人数・下がる人数 */
  up: number;
  down: number;
}

export const upCount = (n: number): number => Math.ceil(n * UP_RATE - 1e-9);
export const downCount = (n: number): number => Math.floor(n * DOWN_RATE + 1e-9);

/** そのラダーの結果（list は同じランクで勉強した人全員。自分を含む） */
export function judge(tier: number, me: string, list: readonly Entry[]): Judged {
  const people = list.filter((x) => x.ms > 0);
  const n = people.length;
  const up = upCount(n);
  const down = downCount(n);
  const mine = people.find((x) => x.uid === me);
  if (!mine) return { outcome: 'absent', eph: false, place: 0, n, up, down };
  const higher = people.filter((x) => x.ms > mine.ms).length;
  const place = higher + 1;
  const goesUp = tier < TOP_TIER && higher < up && mine.ms >= upNeed(tier);
  const goesDown = !goesUp && tier > 0 && (mine.ms < RANKS[tier].keep || higher >= n - down);
  // Astral の1位（同じ時間なら uid の小さいほう）。残留ラインに届かずに下がるときはなれない
  let eph = false;
  if (tier === TOP_TIER && !goesDown && n >= EPH_MIN && higher === 0) {
    const tops = people.filter((x) => x.ms === mine.ms).map((x) => x.uid).sort();
    eph = tops[0] === me;
  }
  return { outcome: goesUp ? 'up' : goesDown ? 'down' : 'stay', eph, place, n, up, down };
}

export function nextTier(tier: number, o: Outcome): number {
  if (o === 'up') return Math.min(TOP_TIER, tier + 1);
  if (o === 'down' || o === 'absent') return Math.max(0, tier - 1);
  return tier;
}

// ---- シーズンの記録（端末に覚える。src/rankflow.ts） ----

export interface LadderRec {
  /** そのラダーでのランク（RANKS の番号） */
  t: number;
  /** そのラダーのあいだ Ephemeral だった */
  e?: boolean;
  /** 結果（出たら） */
  o?: Outcome;
  ms?: number;
  place?: number;
  n?: number;
  /** 結果で Ephemeral になった（次のラダーで） */
  ne?: boolean;
}

export type SeasonRecs = Record<number, LadderRec>;

/** ラダー k のランク（まだ決まっていなければ null）。決まっていないのは、ひとつ前の結果がまだ出ていないとき。
 *  覚えているもの（前の結果で決めた・文書に書いてあった）があればそれ */
export function statusAt(s: Season, recs: SeasonRecs, k: number): { t: number; e: boolean } | null {
  const r = recs[k];
  if (r) return { t: r.t, e: !!r.e };
  if (k <= firstLadder(s)) return { t: 0, e: false };
  const prev = recs[k - 1];
  if (!prev?.o) return null;
  return { t: nextTier(prev.t, prev.o), e: !!prev.ne };
}

export interface SeasonRewards {
  /** もらえるランク（RANKS の番号） */
  tiers: number[];
  ephemeral: boolean;
  /** ランクごとの、そのランク以上で参加した回数 */
  counts: number[];
  ephCount: number;
}

/** 報酬（ended：シーズンの最後のラダーの結果が出た） */
export function seasonRewards(s: Season, recs: SeasonRecs, ended: boolean): SeasonRewards {
  const ls = ladders(s);
  const done = ls.map((l) => recs[l.k]).filter((r): r is LadderRec => !!r?.o);
  const played = done.filter((r) => r.o !== 'absent');
  const counts = RANKS.map((_, i) => played.filter((r) => r.t >= i).length);
  const ephCount = done.filter((r) => r.ne).length;
  const last = recs[ls[ls.length - 1].k];
  const finalTier = ended && last?.o ? nextTier(last.t, last.o) : -1;
  const tiers: number[] = [];
  if (played.length > 0) for (let i = 0; i < RANKS.length; i++) if (counts[i] >= REWARD_LADDERS || finalTier >= i) tiers.push(i);
  const ephemeral = played.length > 0 && (ephCount >= EPH_REWARD_LADDERS || (ended && !!last?.ne));
  return { tiers, ephemeral, counts, ephCount };
}

/** 報酬のアイコンの台帳のキー（R:c1s2:gold） */
export const rewardKey = (season: string, rank: string): string => `R:${season}:${rank}`;

export const rankName = (t: number, eph = false): string => (eph ? EPHEMERAL.name : RANKS[t]?.name ?? '');
export const rankIdOf = (t: number, eph = false): string => (eph ? EPHEMERAL.id : RANKS[t]?.id ?? 'bronze');
export const tierOf = (id: string): number => Math.max(0, RANKS.findIndex((r) => r.id === id));

/** 残り時間の表示（'1日3時間'・'2時間15分'・'8分'） */
export function leftText(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d > 0) return `${d}日${h ? `${h}時間` : ''}`;
  if (h > 0) return `${h}時間${mm ? `${mm}分` : ''}`;
  return `${mm}分`;
}
