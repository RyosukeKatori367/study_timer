// ランクの流れ（src/rank.ts の計算を、Firebase と端末の記録につなぐ）。
// 1. 結果が出たラダー（終わって3時間たったもの）を古い順に決める：自分の文書と、同じランクの人全員を読んで、上がる・残る・下がる
//    ほかの端末で決めても同じ結果になる（読むのは書けなくなったあとなので、みんな同じものを読む）
// 2. 報酬のアイコン（台帳 R:<シーズン>:<ランク>）
// 3. 今のラダー（と、送れる時間の残っている前のラダー）の自分の時間を送る。ランクが決まっていないラダー（前の結果待ち）は待つ
// 決めた結果は端末に覚える（studytimer:rank:<uid>:<シーズン>）。新しい端末では、シーズンのはじめから読み直して同じ結果になる

import { api } from './cloud/api';
import { USER_CHANGE } from './cloud/account';
import type { RankDoc } from './cloud/rank';
import { addEntries, hasEntry } from './gumi';
import {
  EPHEMERAL,
  RANKS,
  SETTLE_MS,
  firstLadder,
  isPreseason,
  judge,
  ladderMs,
  ladders,
  rankSeasons,
  rewardKey,
  seasonRewards,
  statusAt,
  tierOf,
  nextTier,
  type Judged,
  type Ladder,
  type SeasonRecs,
} from './rank';
import { seasonsClosed, type Season } from './seasons';
import { getSessions, onStoreChange, settings } from './store';

export const RANK_CHANGE = 'rank:change';
/** 新しくもらった報酬のアイコン（detail はランクの id の一覧） */
export const RANK_REWARD = 'rank:reward';

interface Saved {
  recs: SeasonRecs;
  /** ラダーごとに最後に送ったもの */
  sent?: Record<number, string>;
  /** 参加のしるしを作ったラダー */
  joined?: number[];
}

export interface RankResult {
  lid: string;
  season: string;
  k: number;
  /** そのラダーでのランク・Ephemeral だったか */
  t: number;
  e: boolean;
  j: Judged;
  /** 同じランクの人（時間の長い順） */
  list: RankDoc[];
  at: number;
}

const key = (uid: string, s: string) => `studytimer:rank:${uid}:${s}`;
const RES = (uid: string) => `studytimer:rankres:${uid}`;
const SEEN = (uid: string) => `studytimer:rankseen:${uid}`;

function load(uid: string, s: Season): Saved {
  try {
    const x = JSON.parse(localStorage.getItem(key(uid, s.id)) ?? 'null') as Saved | null;
    if (x && typeof x.recs === 'object') return x;
  } catch {
    /* 読めなければはじめから */
  }
  return { recs: {} };
}

function save(uid: string, s: Season, x: Saved): void {
  try {
    localStorage.setItem(key(uid, s.id), JSON.stringify(x));
  } catch {
    /* 覚えられなくても、次にまた読み直すだけ */
  }
}

/** いちばん新しい結果（その端末で決めたもの） */
export function lastResult(): RankResult | null {
  const uid = api.user()?.uid;
  if (!uid) return null;
  try {
    return JSON.parse(localStorage.getItem(RES(uid)) ?? 'null') as RankResult | null;
  } catch {
    return null;
  }
}

/** まだ見ていない結果があるか（ランクのタブの赤い点・結果発表） */
export function unseenResult(): RankResult | null {
  const r = lastResult();
  const uid = api.user()?.uid;
  if (!r || !uid) return null;
  return localStorage.getItem(SEEN(uid)) === r.lid ? null : r;
}

export function markResultSeen(): void {
  const r = lastResult();
  const uid = api.user()?.uid;
  if (!r || !uid) return;
  try {
    localStorage.setItem(SEEN(uid), r.lid);
  } catch {
    /* 次にまた出るだけ */
  }
}

export interface RankNow {
  season: Season;
  ladder: Ladder;
  /** 今のランク（前の結果待ちなら null） */
  status: { t: number; e: boolean } | null;
  /** 自分のこのラダーの時間（1日10時間まで） */
  ms: number;
  recs: SeasonRecs;
  /** 最後のラダーが終わった（12/31。status は最終ランク、結果がまだなら最後のラダーのランク）。out：結果が出た */
  over?: { out: boolean };
}

/** 今のラダーと自分の様子（ログインしていなくても、時間とラダーは出せる） */
export function rankNow(now = Date.now()): RankNow | null {
  const ss = rankSeasons(now);
  for (const s of ss.slice().reverse()) {
    const l = ladders(s).find((x) => x.start <= now && now < x.end);
    if (!l) continue;
    const uid = api.user()?.uid;
    const recs = uid ? load(uid, s).recs : {};
    return { season: s, ladder: l, status: uid ? statusAt(s, recs, l.k) : { t: 0, e: false }, ms: ladderMs(l, getSessions()), recs };
  }
  // 最後のシーズンが終わったあと（タブが消えるまで）は、最終ランクを出す
  const s = ss.at(-1);
  const l = s && ladders(s).at(-1);
  if (!s || !l || now < l.end) return null;
  const uid = api.user()?.uid;
  const recs = uid ? load(uid, s).recs : {};
  const r = recs[l.k];
  const status = !uid ? { t: 0, e: false } : r?.o ? { t: nextTier(r.t, r.o), e: !!r.ne } : statusAt(s, recs, l.k);
  return { season: s, ladder: l, status, ms: ladderMs(l, getSessions()), recs, over: { out: !!r?.o } };
}

/** そのシーズンの記録（ランクのタブの報酬の進み具合） */
export function seasonRecs(s: Season): SeasonRecs {
  const uid = api.user()?.uid;
  return uid ? load(uid, s).recs : {};
}

let running: Promise<void> | null = null;
let lastRun = 0;

/** 結果を決めて、報酬を受け取り、今の時間を送る（何回呼んでもよい。force でなければ1分に1回まで） */
export function syncRank(force = false): Promise<void> {
  if (seasonsClosed()) return Promise.resolve(); // 2027-01-01〜：タブがないので、読み書きもしない
  if (running) return running;
  if (!force && Date.now() - lastRun < 60_000) return Promise.resolve();
  lastRun = Date.now();
  running = run()
    .catch((e) => console.warn('ランクを更新できませんでした', e))
    .finally(() => {
      running = null;
    });
  return running;
}

async function run(): Promise<void> {
  const uid = api.user()?.uid;
  if (!uid) return;
  const now = Date.now();
  let changed = false;
  for (const s of rankSeasons(now)) {
    const st = load(uid, s);
    const ls = ladders(s);
    // 1. 結果が出たラダーを古い順に決める
    for (const l of ls) {
      if (l.k < firstLadder(s)) continue;
      if (now < l.end + SETTLE_MS) break;
      if (st.recs[l.k]?.o) continue;
      const status = statusAt(s, st.recs, l.k);
      if (!status) break;
      const doc = await api.rankDoc(l.id);
      // ほかの人が見たのは文書に書いたランク
      const t = doc ? tierOf(doc.tier) : status.t;
      const e = doc ? !!doc.eph : status.e;
      let list: RankDoc[] = [];
      let j: Judged;
      if (doc && doc.ms > 0) {
        list = await api.rankBracket(l.id, RANKS[t].id);
        if (!list.some((x) => x.uid === uid)) list.push(doc);
        j = judge(t, uid, list);
      } else j = judge(t, uid, []);
      st.recs[l.k] = { t, ...(e ? { e } : {}), o: j.outcome, ms: doc?.ms ?? 0, place: j.place, n: j.n, ...(j.eph ? { ne: true } : {}) };
      const next = ls[l.k + 1];
      if (next && !st.recs[next.k]) st.recs[next.k] = { t: nextTier(t, j.outcome), ...(j.eph ? { e: true } : {}) };
      save(uid, s, st);
      changed = true;
      const res: RankResult = { lid: l.id, season: s.id, k: l.k, t, e, j, list: list.filter((x) => x.ms > 0).sort((a, b) => b.ms - a.ms), at: now };
      try {
        localStorage.setItem(RES(uid), JSON.stringify(res));
      } catch {
        /* 結果の表だけ出せない */
      }
    }
    // 2. 報酬のアイコン
    if (!isPreseason(s)) {
      const last = ls[ls.length - 1];
      const ended = now >= last.end + SETTLE_MS && !!st.recs[last.k]?.o;
      const r = seasonRewards(s, st.recs, ended);
      const ids = [...r.tiers.map((i) => RANKS[i].id), ...(r.ephemeral ? [EPHEMERAL.id] : [])];
      const fresh = ids.filter((id) => !hasEntry(rewardKey(s.id, id)));
      if (fresh.length) {
        addEntries(Object.fromEntries(fresh.map((id) => [rewardKey(s.id, id), 0])));
        document.dispatchEvent(new CustomEvent(RANK_REWARD, { detail: fresh }));
      }
    }
    // 3. 自分の時間を送る（今のラダーと、送れる時間の残っている前のラダー）
    const p = api.cachedProfile();
    for (const l of ls) {
      if (l.k < firstLadder(s) || now < l.start || now >= l.end + SETTLE_MS) continue;
      const status = statusAt(s, st.recs, l.k);
      if (!status) continue;
      const ms = ladderMs(l, getSessions());
      if (ms <= 0) continue;
      const sig = JSON.stringify([status.t, status.e, ms, settings.eventName, p?.name ?? '', p?.icon ?? null, p?.tag ?? '']);
      if (st.sent?.[l.k] === sig) continue;
      const first = !st.joined?.includes(l.k);
      const send = (t: number) => api.publishRank(l.id, { tier: RANKS[t].id, eph: status.e, ms }, first);
      try {
        await send(status.t);
      } catch (err) {
        // ほかの端末が先に別のランクで書いていた（ランクはあとから変えられない）→ そちらに合わせる
        if ((err as { code?: string }).code !== 'permission-denied') throw err;
        const doc = await api.rankDoc(l.id);
        if (!doc || tierOf(doc.tier) === status.t) throw err;
        st.recs[l.k] = { t: tierOf(doc.tier), ...(doc.eph ? { e: true } : {}) };
        await send(tierOf(doc.tier));
      }
      st.sent = { ...st.sent, [l.k]: sig };
      if (first) st.joined = [...(st.joined ?? []), l.k];
      save(uid, s, st);
      changed = true;
    }
  }
  if (changed) document.dispatchEvent(new CustomEvent(RANK_CHANGE));
}

/** 起動したときに呼ぶ（ログイン・記録が増えた・アプリに戻った・ラダーの区切りで、自動で更新する） */
export function initRankFlow(): void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const soon = (force = false) => {
    clearTimeout(t);
    t = setTimeout(() => void syncRank(force), 1500);
  };
  document.addEventListener(USER_CHANGE, () => soon(true));
  onStoreChange((c) => {
    if (c.kind !== 'state') soon(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') soon();
  });
  // 結果が出る時刻をまたいだとき（開いたままでも）
  setInterval(() => void syncRank(), 5 * 60_000);
  soon(true);
}
