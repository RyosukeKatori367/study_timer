// フェス（2026-12-01、ユーザーの案）：2つの陣営に分かれて、3部門で競う。勝った部門が多い陣営が優勝。
//   1. 勉強時間（人数補正）：陣営の1人あたりの勉強時間
//   2. 陣取り：勉強した時間ぶん盤面を塗れる。最後に多く塗っていた陣営の勝ち（人数の少ない陣営ほど1時間で多く塗れる）
//   3. 2時間達成率：フェスの日ごとに「その日2時間以上勉強した人の割合」の平均
// 陣営は参加するときに自分で選ぶ（あとから変えられない）。参加は joinUntil まで。勉強時間はフェスの初日から数えるので、遅れて参加しても損はしない。
// 手入力の記録は数えない（あとから入れられるので）。
// データは fes/{id}/users/{uid}（陣営・合計・日ごと・塗った数）と fes/{id}/board/map（盤面）。src/cloud/fes.ts

import { dateKey } from './cloud/model';
import { addEntries, hasEntry } from './gumi';
import { getSessions, settings } from './store';
import { HOUR } from './time';

export interface FesTeam {
  id: string;
  name: string;
  /** ひとこと */
  motto: string;
  /** 色（明るい・暗い） */
  color: string;
  dark: string;
  /** 参加するともらえるタグ（src/tags.ts） */
  tag: string;
}

export interface Fes {
  id: string;
  name: string;
  /** お知らせを出し始める（参加の受付も） */
  announce: number;
  /** 始まり・終わり（終わりは含まない） */
  start: number;
  end: number;
  /** 参加の締め切り（含まない） */
  joinUntil: number;
  /** 結果を出しておく（上の帯・フェスタブ）のはここまで */
  showUntil: number;
  /** 数える日（その人の1日の区切りでの日付） */
  firstDay: string;
  lastDay: string;
  teams: [FesTeam, FesTeam];
  /** 盤面の大きさ */
  cols: number;
  rows: number;
}

/** 日本時間の y年m月d日 h時（m は 1〜12） */
const jst = (y: number, m: number, d: number, h = 0): number => Date.UTC(y, m - 1, d, h - 9);

export const FESTS: Fes[] = [
  {
    id: 'kimatsu2612',
    name: '期末フェス',
    announce: jst(2026, 12, 1, 20),
    start: jst(2026, 12, 2),
    end: jst(2026, 12, 16),
    joinUntil: jst(2026, 12, 5),
    showUntil: jst(2026, 12, 23),
    firstDay: '2026-12-02',
    lastDay: '2026-12-15',
    teams: [
      { id: 'kotsu', name: 'コツコツ派', motto: '毎日の積み重ねが最強', color: '#36c9a5', dark: '#0f4a3c', tag: 'fes-kotsu' },
      { id: 'oikomi', name: '追い込み派', motto: '最後の追い込みで逆転', color: '#ff7a3d', dark: '#5a2410', tag: 'fes-oikomi' },
    ],
    cols: 12,
    rows: 16,
  },
];

/** 2時間達成率の「2時間」 */
export const FES_DAY_GOAL = 2 * HOUR;
/** 陣取り：1時間で塗れるマス（人数の補正の前） */
export const INK_PER_HOUR = 4;
/** 参加賞（フェス中に1時間以上勉強した人）と、優勝した陣営の人へ */
export const FES_JOIN_REWARD = 300;
export const FES_WIN_REWARD = 1000;
/** 優勝の報酬を受け取れるのは、終わってから（最後の日の記録が送られるのを待つ）。それまでは「速報」 */
export const FES_SETTLE_MS = 24 * HOUR;

export type FesPhase = 'entry' | 'live' | 'result';

/** 今出すフェス（お知らせ〜結果を出しておくあいだ） */
export const fesNow = (now = Date.now()): Fes | null => FESTS.find((f) => now >= f.announce && now < f.showUntil) ?? null;

export const fesPhase = (f: Fes, now = Date.now()): FesPhase => (now < f.start ? 'entry' : now < f.end ? 'live' : 'result');

export const canJoin = (f: Fes, now = Date.now()): boolean => now >= f.announce && now < f.joinUntil;

/** 結果が決まったか（報酬を受け取れる） */
export const fesSettled = (f: Fes, now = Date.now()): boolean => now >= f.end + FES_SETTLE_MS;

export const teamOf = (f: Fes, id: string | undefined): FesTeam | undefined => f.teams.find((t) => t.id === id);

/** 参加したしるし（台帳 f:<フェス>:<陣営>、0グミ）。陣営のタグもこれで持っていることになる */
export const joinKey = (f: Fes, team: string): string => `f:${f.id}:${team}`;

/** 自分の陣営（参加していなければ undefined） */
export const myTeam = (f: Fes): FesTeam | undefined => f.teams.find((t) => hasEntry(joinKey(f, t.id)));

export function markJoined(f: Fes, team: string): void {
  if (!myTeam(f)) addEntries({ [joinKey(f, team)]: 0 });
}

/** フェスの日（firstDay〜lastDay） */
export function fesDays(f: Fes): string[] {
  const out: string[] = [];
  const [y, m, d] = f.firstDay.split('-').map(Number);
  for (let i = 0; i < 60; i++) {
    const t = new Date(y, m - 1, d + i);
    const k = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    if (k > f.lastDay) break;
    out.push(k);
  }
  return out;
}

/** 今日までのフェスの日（始まる前は空、終わったら全部） */
export const daysSoFar = (f: Fes, today: string): string[] => fesDays(f).filter((d) => d <= today);

/** この端末の記録の、フェス中の合計と日ごと（手入力は数えない） */
export function myFesStats(f: Fes): { ms: number; days: Record<string, number> } {
  const days: Record<string, number> = {};
  let ms = 0;
  for (const x of getSessions()) {
    if (x.mode === 'manual' || x.studyMs <= 0) continue;
    const d = dateKey(x.start, settings.dayBoundaryMin);
    if (d < f.firstDay || d > f.lastDay) continue;
    days[d] = (days[d] ?? 0) + x.studyMs;
    ms += x.studyMs;
  }
  return { ms, days };
}

// ---- 集計（純粋な関数。テストあり） ----

export interface FesMember {
  uid: string;
  team: string;
  ms: number;
  days: Record<string, number>;
  /** 塗ったマスの数 */
  used: number;
  name?: string;
  icon?: { c: string; h: number; img?: string };
  tag?: string;
}

export interface TeamScore {
  id: string;
  people: number;
  /** 合計と1人あたり（部門1） */
  total: number;
  perHead: number;
  /** 塗っているマス（部門2） */
  tiles: number;
  /** 2時間達成率 0〜1（部門3） */
  rate: number;
  /** 今日2時間を達成した人 */
  todayDone: number;
  /** 1時間で塗れるマス */
  ink: number;
}

export type FesCategory = 'time' | 'land' | 'rate';
export const CATEGORIES: { id: FesCategory; name: string }[] = [
  { id: 'time', name: '勉強時間（人数補正）' },
  { id: 'land', name: '陣取り' },
  { id: 'rate', name: '2時間達成率' },
];

export interface FesScore {
  teams: TeamScore[];
  /** 部門ごとの勝ち（引き分けは null） */
  wins: Record<FesCategory, string | null>;
  /** 勝った部門の数 */
  count: Record<string, number>;
  /** 優勝（部門の数が同じなら1人あたりの勉強時間、それも同じなら null） */
  winner: string | null;
}

/** 1時間で塗れるマス：人数が平均より少ない陣営ほど多く（0.5〜3倍） */
export function inkRate(f: Fes, members: readonly FesMember[], team: string): number {
  const all = members.length;
  const mine = members.filter((m) => m.team === team).length;
  if (all === 0 || mine === 0) return INK_PER_HOUR;
  const k = Math.min(3, Math.max(0.5, all / f.teams.length / mine));
  return INK_PER_HOUR * k;
}

/** 塗れる残り（勉強した時間から） */
export function inkLeft(f: Fes, members: readonly FesMember[], team: string, ms: number, used: number): number {
  return Math.max(0, Math.floor((ms / HOUR) * inkRate(f, members, team)) - used);
}

const winOf = (a: TeamScore, b: TeamScore, v: (t: TeamScore) => number): string | null => {
  const x = v(a);
  const y = v(b);
  if (Math.abs(x - y) < 1e-9) return null;
  return x > y ? a.id : b.id;
};

export function scoreFes(f: Fes, members: readonly FesMember[], board: Record<string, string>, today: string): FesScore {
  const days = daysSoFar(f, today);
  const lastDay = days[days.length - 1];
  const teams = f.teams.map((t): TeamScore => {
    const ms = members.filter((m) => m.team === t.id);
    const total = ms.reduce((s, m) => s + m.ms, 0);
    let done = 0;
    for (const d of days) for (const m of ms) if ((m.days[d] ?? 0) >= FES_DAY_GOAL) done++;
    return {
      id: t.id,
      people: ms.length,
      total,
      perHead: ms.length ? total / ms.length : 0,
      tiles: Object.values(board).filter((v) => v === t.id).length,
      rate: ms.length && days.length ? done / (ms.length * days.length) : 0,
      todayDone: lastDay ? ms.filter((m) => (m.days[lastDay] ?? 0) >= FES_DAY_GOAL).length : 0,
      ink: inkRate(f, members, t.id),
    };
  });
  const [a, b] = teams;
  const wins: Record<FesCategory, string | null> = {
    time: winOf(a, b, (t) => t.perHead),
    land: winOf(a, b, (t) => t.tiles),
    rate: winOf(a, b, (t) => t.rate),
  };
  const count = Object.fromEntries(f.teams.map((t) => [t.id, Object.values(wins).filter((w) => w === t.id).length]));
  const winner = count[a.id] !== count[b.id] ? (count[a.id] > count[b.id] ? a.id : b.id) : winOf(a, b, (t) => t.perHead);
  return { teams, wins, count, winner };
}

// ---- 報酬 ----

export const joinRewardKey = (f: Fes): string => `F:${f.id}:join`;
export const winRewardKey = (f: Fes): string => `F:${f.id}:win`;

/** 受け取れる報酬（結果が決まってから）。参加賞はフェス中に1時間以上勉強した人 */
export function fesRewards(f: Fes, winner: string | null, now = Date.now()): { key: string; amount: number; label: string }[] {
  const team = myTeam(f);
  if (!team || !fesSettled(f, now)) return [];
  const out: { key: string; amount: number; label: string }[] = [];
  if (!hasEntry(joinRewardKey(f)) && myFesStats(f).ms >= HOUR) out.push({ key: joinRewardKey(f), amount: FES_JOIN_REWARD, label: '参加賞' });
  if (!hasEntry(winRewardKey(f)) && winner === team.id) out.push({ key: winRewardKey(f), amount: FES_WIN_REWARD, label: '優勝' });
  return out;
}

/** 受け取れる報酬があるか（下のメニューの点。最後に読んだ結果で） */
export function fesClaimable(now = Date.now()): boolean {
  const f = fesNow(now);
  return !!f && fesRewards(f, readFesCache(f)?.winner ?? null, now).length > 0;
}

export function claimFesRewards(list: { key: string; amount: number }[]): number {
  if (!list.length) return 0;
  addEntries(Object.fromEntries(list.map((x) => [x.key, x.amount])));
  return list.reduce((s, x) => s + x.amount, 0);
}

// ---- 最後に読んだ集計（上の帯に出す。オフラインでも） ----

const CACHE = 'studytimer:fes';

export interface FesCache {
  id: string;
  at: number;
  count: Record<string, number>;
  winner: string | null;
}

export function readFesCache(f: Fes): FesCache | null {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as FesCache | null;
    return c?.id === f.id ? c : null;
  } catch {
    return null;
  }
}

export function writeFesCache(f: Fes, s: FesScore): void {
  try {
    localStorage.setItem(CACHE, JSON.stringify({ id: f.id, at: Date.now(), count: s.count, winner: s.winner }));
  } catch {
    /* 覚えられなくてもよい */
  }
}

/** 盤面のマスの名前（Firestore の項目名。数字で始まらないように） */
export const cellKey = (i: number): string => `c${i}`;
