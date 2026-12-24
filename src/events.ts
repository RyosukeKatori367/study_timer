// みんなのイベント（シーズンごと）。ログインしている全員の、そのシーズンの勉強時間の合計で、段階的に報酬が出る。
// シーズンは src/seasons.ts（今は「チャプター1 シーズン1」、2026-11-28 から40日）。
// 合計は Firebase に置いた「一人ひとりのそのシーズンの合計」を足して出す（cloud/events.ts）。

import { api } from './cloud/api';
import { dateKey } from './cloud/model';
import { addEntries, hasEntry } from './gumi';
import { inSeason, pastSeasons, seasonAt, seasonsClosed, type Season } from './seasons';
import { getSessions, settings } from './store';
import { HOUR } from './time';

/** シーズン中にこれだけ勉強した人が、報酬を受け取れる */
export const JOIN_MS = HOUR;

const today = (now = Date.now()): string => dateKey(now, settings.dayBoundaryMin);

export const currentSeason = (now = Date.now()): Season | null => seasonAt(today(now));

/** 今のシーズンと、終わったシーズン（受け取り忘れ用。新しい順）。
 *  最後のシーズンが終わってからタブが消えるまで（12/31）は、最後のシーズンを cur のまま出す */
export function liveSeasons(now = Date.now()): { cur: Season | null; past: Season[] } {
  const past = pastSeasons(today(now));
  const cur = currentSeason(now) ?? (seasonsClosed(now) ? null : (past[0] ?? null));
  return { cur, past: past.filter((s) => s.id !== cur?.id) };
}

/** この端末の記録の、そのシーズンの合計 */
export function mySeasonMs(s: Season): number {
  let ms = 0;
  for (const x of getSessions()) if (inSeason(s, dateKey(x.start, settings.dayBoundaryMin))) ms += x.studyMs;
  return ms;
}

export const tierKey = (s: Season, h: number): string => `e:${s.id}:${h}`;

export interface TierState {
  h: number;
  reward: number;
  /** もらえるタグ */
  tag?: string;
  /** もう受け取ったグミ（報酬を増やしたときは、差額を受け取れる） */
  paid: number;
  key: string;
  reached: boolean;
  claimed: boolean;
  /** 受け取れる（全員で達成していて、自分も参加していて、まだ受け取っていない） */
  ready: boolean;
}

export function tiers(s: Season, totalMs: number | null, mine = mySeasonMs(s)): TierState[] {
  return s.tiers.map(({ h, reward, tag }) => {
    const key = tierKey(s, h);
    const reached = totalMs !== null && totalMs >= h * HOUR;
    const paid = hasEntry(key) ? (settings.gumi[key] ?? 0) : 0;
    const claimed = hasEntry(key) && paid >= reward;
    return { h, reward, ...(tag ? { tag } : {}), paid, key, reached, claimed, ready: reached && !claimed && mine >= JOIN_MS };
  });
}

/** 受け取れる段階をまとめて受け取る。もらったグミ */
export function claimTiers(list: TierState[]): number {
  const entries: Record<string, number> = {};
  let got = 0;
  for (const t of list) {
    if (!t.ready) continue;
    entries[t.key] = t.reward;
    got += t.reward - t.paid;
  }
  if (Object.keys(entries).length) addEntries(entries);
  return got;
}

// ---- 合計（最後に読んだ値を覚えておく。オフラインでも出せるように） ----

const CACHE = 'studytimer:event';

interface Cached {
  total: number;
  people: number;
  at: number;
}

function readCache(): Record<string, Cached> {
  try {
    return JSON.parse(localStorage.getItem(CACHE) ?? '{}') as Record<string, Cached>;
  } catch {
    return {};
  }
}

export const cachedTotal = (id: string): Cached | null => readCache()[id] ?? null;

/** 全員の合計を読み直す（ログインしていなければ null） */
export async function loadTotal(id: string): Promise<Cached | null> {
  if (!api.user()) return null;
  const r = await api.eventTotal(id);
  const all = readCache();
  all[id] = { ...r, at: Date.now() };
  // 新しい3つだけ残す
  const keep = Object.entries(all)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, 3);
  try {
    localStorage.setItem(CACHE, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    /* 保存できなくてもよい */
  }
  return all[id];
}

/** 受け取れる段階の数（覚えている合計で数える。今のシーズンと終わったシーズン） */
export function claimableTiers(now = Date.now()): number {
  const { cur, past } = liveSeasons(now);
  return [cur, ...past].reduce((n, s) => (s ? n + tiers(s, cachedTotal(s.id)?.total ?? null).filter((t) => t.ready).length : n), 0);
}
