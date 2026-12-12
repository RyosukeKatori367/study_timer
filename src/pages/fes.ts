// フェスのページ（ホームの横のページのいちばん左。開催中は下のメニューのホームが「フェス」になる）と、
// いちばん上を流れる帯（「フェス開催中！」）。中身の計算は src/fes.ts、Firestore は src/cloud/fes.ts。

import { api } from '../cloud/api';
import { dateKey } from '../cloud/model';
import {
  CATEGORIES,
  FES_DAY_GOAL,
  FES_JOIN_REWARD,
  FES_WIN_REWARD,
  canJoin,
  cellKey,
  claimFesRewards,
  closedLandDays,
  dayWeight,
  fromFinal,
  isBoostNow,
  landDays,
  snapId,
  toFinal,
  weightedMs,
  FESTS,
  type FesFinal,
  fesNow,
  fesPhase,
  fesRewards,
  fesSettled,
  inkLeft,
  markJoined,
  myFesStats,
  myTeam,
  readFesCache,
  scoreFes,
  teamOf,
  writeFesCache,
  type Fes,
  type FesMember,
  type FesScore,
} from '../fes';
import { fmtGumi } from '../gumi';
import { settings } from '../store';
import { shownTags, tagById, tagHtml } from '../tags';
import { HOUR, fmtHM } from '../time';
import { esc } from '../ui/dom';
import { pickList } from '../ui/sheet';
import { toast } from '../ui/toast';
import { playFesIntro } from './fes-intro';
import { avatar } from './group/ui';
import * as sfx from '../sfx';
import { setTag } from './style';

export const FES_CHANGE = 'fes:change';
/** 帯を押したとき：ホームのフェスのページを開く */
export const FES_OPEN = 'fes:open';

// ---- 読んだもの（ページを描き直しても残す） ----

let members: FesMember[] | null = null;
let membersAt = 0;
let loadingMembers = false;
let board: Record<string, string> = {};
let unwatch: (() => void) | null = null;
let watching: string | null = null;
/** まだ送っていない塗ったマス */
let pending: Record<string, string> = {};
let flushTimer = 0;
/** 自分の塗った数（送ったものと、この端末で数えたものの大きいほう） */
let used = 0;
let usedLoaded = false;
/** 盤面を一度でも読んだか（読む前の空の盤面をとっておかないように） */
let boardLoaded = false;
/** とっておいた毎日の盤面（日付 → 盤面） */
let snaps: Record<string, Record<string, string>> = {};
let snapsLoaded = false;
/** 確定した結果（終わって24時間たってから） */
let final: FesFinal | null = readFinal();

// ---- 確定した結果をこの端末でも覚えておく（結果発表の演出・あとから報酬を受け取るとき） ----

const FINAL = 'studytimer:fesFinal';
function readFinal(id = fesNow()?.id ?? FESTS[FESTS.length - 1]?.id): FesFinal | null {
  try {
    const x = JSON.parse(localStorage.getItem('studytimer:fesFinal') ?? 'null') as { id: string; final: FesFinal } | null;
    return x && x.id === id ? x.final : null;
  } catch {
    return null;
  }
}
/** 確定した結果（覚えていれば） */
export const cachedFinal = (f: Fes): FesFinal | null => readFinal(f.id);
function keepFinal(f: Fes, x: FesFinal): void {
  final = x;
  try {
    localStorage.setItem(FINAL, JSON.stringify({ id: f.id, final: x }));
  } catch {
    /* 覚えられなくてもよい */
  }
  writeFesCache(f, fromFinal(f, x));
}
let host: HTMLElement | null = null;
let openLoginFn: () => void = () => undefined;

const today = (): string => dateKey(Date.now(), settings.dayBoundaryMin);
const changed = () => document.dispatchEvent(new CustomEvent(FES_CHANGE));

const md = (t: number): string => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const hoursText = (ms: number): string => (ms >= HOUR ? `${(ms / HOUR).toFixed(1)}時間` : fmtHM(ms));

/** 自分の分を入れた一覧（送る前でも、自分の勉強はすぐ反映する） */
function withMe(f: Fes, list: FesMember[]): FesMember[] {
  const uid = api.user()?.uid;
  const team = myTeam(f);
  if (!uid || !team) return list;
  const { ms, days } = myFesStats(f);
  const mine: FesMember = { uid, team: team.id, ms, days, used, ...(list.find((m) => m.uid === uid) ?? {}) };
  mine.ms = ms;
  mine.days = days;
  mine.used = Math.max(mine.used, used);
  return [...list.filter((m) => m.uid !== uid), mine];
}

function score(f: Fes): FesScore | null {
  // 確定したら、全員同じ（result/final）
  if (final && fesSettled(f)) return fromFinal(f, final);
  if (!members) return null;
  const s = scoreFes(f, withMe(f, members), { ...board, ...pending }, today(), snaps);
  writeFesCache(f, s);
  return s;
}

/** 締まった日の盤面をとっておく（まだだれもとっていない日だけ。塗る前・開いたときに） */
async function ensureSnaps(f: Fes): Promise<void> {
  if (!boardLoaded || !snapsLoaded || !api.user()) return;
  const missing = closedLandDays(f).filter((d) => !snaps[d]);
  if (!missing.length) return;
  const t = { ...board };
  for (const d of missing) await api.saveFesSnapshot(f.id, snapId(d), t).catch((e: unknown) => console.warn('盤面をとっておけませんでした', e));
  snaps = await api.fesSnapshots(f.id).catch(() => snaps);
}

/** 確定した結果を読む。まだだれも書いていなければ、集計して書く（そろっているときだけ） */
async function ensureFinal(f: Fes): Promise<void> {
  if (!fesSettled(f) || final || !api.user()) return;
  const x = await api.getFesFinal(f.id).catch(() => null);
  if (x) return keepFinal(f, x);
  if (!members || !boardLoaded || !snapsLoaded) return;
  await ensureSnaps(f);
  // 送られてきた記録だけで（この端末の分も、もう送ってある）。全部の日が締まった形で
  const s = scoreFes(f, members, board, '9999-12-31', snaps);
  try {
    keepFinal(f, await api.saveFesFinal(f.id, toFinal(s)));
  } catch (e) {
    console.warn('結果を書けませんでした', e);
  }
}

/** 起動したとき：終わったフェスの確定した結果を読む（結果発表の演出・報酬のため）。なければ集計して書く */
export async function loadFesFinal(): Promise<void> {
  const f = [...FESTS].reverse().find((x) => fesSettled(x) && Date.now() < claimUntil(x));
  if (!f || !api.user() || readFinal(f.id)) return;
  const x = await api.getFesFinal(f.id).catch(() => null);
  if (x) {
    keepFinal(f, x);
    changed();
    return;
  }
  // まだだれも書いていない：読んで集計する
  try {
    members = await api.fesMembers(f.id);
    snaps = await api.fesSnapshots(f.id);
    snapsLoaded = true;
    await new Promise<void>((done) => {
      let stop: (() => void) | null = null;
      void api.watchBoard(f.id, (t) => {
        board = t;
        boardLoaded = true;
        stop?.();
        done();
      }).then((s) => {
        stop = s;
        if (boardLoaded) s();
      });
    });
    await ensureFinal(f);
    changed();
  } catch (e) {
    console.warn('フェスの結果を読めませんでした', e);
  }
}

/** 報酬を受け取れるのは、終わってから60日（フェスのページが消えたあとも、ホームから） */
export const claimUntil = (f: Fes): number => f.end + 60 * 24 * HOUR;

async function loadMembers(f: Fes, force = false): Promise<void> {
  if (!api.user() || loadingMembers) return;
  if (!force && members && Date.now() - membersAt < 2 * 60 * 1000) return;
  loadingMembers = true;
  try {
    await api.publishFes().catch(() => false);
    members = await api.fesMembers(f.id);
    membersAt = Date.now();
    if (landDays(f).length) {
      snaps = await api.fesSnapshots(f.id).catch(() => snaps);
      snapsLoaded = true;
      await ensureSnaps(f);
    }
    await ensureFinal(f);
    // ほかの端末で参加していたら、この端末でも参加したことにする
    const uid = api.user()?.uid;
    const me = members.find((m) => m.uid === uid);
    if (me && !myTeam(f) && teamOf(f, me.team)) markJoined(f, me.team);
    if (me) used = Math.max(used, me.used);
    usedLoaded = true;
  } catch (e) {
    console.warn('フェスを読めませんでした', e);
  } finally {
    loadingMembers = false;
    changed();
  }
}

async function watch(f: Fes): Promise<void> {
  if (watching === f.id || !api.user()) return;
  watching = f.id;
  try {
    unwatch = await api.watchBoard(f.id, (t) => {
      const first = !boardLoaded;
      board = t;
      boardLoaded = true;
      // はじめて読めたら、締まった日の盤面をとっておく・結果を書く
      if (first) void ensureSnaps(f).then(() => ensureFinal(f)).then(changed);
      boardOnly = true;
      changed();
      boardOnly = false;
    });
  } catch (e) {
    watching = null;
    console.warn('盤面を読めませんでした', e);
  }
}

/** アプリを閉じたら盤面を見張るのをやめる（開いたらまた） */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    unwatch?.();
    unwatch = null;
    watching = null;
  } else if (host?.isConnected) {
    const f = fesNow();
    if (f) {
      void watch(f);
      void loadMembers(f);
    }
  }
});

// ---- 塗る ----

function canPaint(f: Fes): boolean {
  return fesPhase(f) === 'live' && !!myTeam(f) && !!api.user() && usedLoaded;
}

function inkNow(f: Fes): number {
  const team = myTeam(f);
  if (!team || !members) return 0;
  // ラストスパートの日は2倍
  return inkLeft(f, withMe(f, members), team.id, weightedMs(f, myFesStats(f).days), used);
}

function flush(f: Fes): void {
  clearTimeout(flushTimer);
  const tiles = pending;
  if (!Object.keys(tiles).length) return;
  pending = {};
  const sentUsed = used;
  // 日がかわってから最初に塗るなら、その前に前の日の盤面をとっておく
  ensureSnaps(f)
    .catch(() => undefined)
    .then(() => api.paintFes(f.id, tiles, sentUsed))
    .then(() => {
      Object.assign(board, tiles);
      boardOnly = true;
      changed();
      boardOnly = false;
    })
    .catch((e) => {
      console.warn(e);
      // 塗れなかった分は戻す
      used -= Object.keys(tiles).length;
      toast((e as { code?: string }).code === 'permission-denied' ? 'ルールの更新が必要です（塗れませんでした）' : '塗れませんでした。通信を確かめてください');
      changed();
    });
}

function paintCell(f: Fes, i: number, el?: HTMLElement): boolean {
  const team = myTeam(f);
  if (!team) return false;
  const k = cellKey(i);
  if ((pending[k] ?? board[k]) === team.id) return false;
  if (inkNow(f) <= 0) return false;
  pending[k] = team.id;
  used++;
  if (el) el.dataset.t = team.id;
  clearTimeout(flushTimer);
  if (Object.keys(pending).length >= 40) flush(f);
  else flushTimer = window.setTimeout(() => flush(f), 700);
  return true;
}

// ---- 描く ----

function heroHtml(f: Fes, s: FesScore | null): string {
  const [a, b] = f.teams;
  const ph = fesPhase(f);
  const now = Date.now();
  const left = (t: number) => Math.max(1, Math.ceil((t - now) / (24 * HOUR)));
  const status =
    ph === 'entry'
      ? `${md(f.start)} 0:00 スタート（あと${left(f.start)}日）`
      : ph === 'live'
        ? `開催中・あと${left(f.end)}日（${md(f.end - 1)}まで）`
        : fesSettled(f)
          ? '結果発表'
          : '結果速報（あすの0:00に確定）';
  const sc =
    s && ph !== 'entry'
      ? `<div class="fes-score"><b style="color:${a.color}">${s.count[a.id]}</b><span>部門</span><b style="color:${b.color}">${s.count[b.id]}</b></div>`
      : '';
  const win = ph === 'result' && s ? teamOf(f, s.winner ?? undefined) : undefined;
  return `
    <section class="fes-hero" role="button" tabindex="0" aria-label="${esc(f.name)}の演出をもう一度見る" style="--a:${a.color};--b:${b.color};--ad:${a.dark};--bd:${b.dark}">
      <div class="fes-kicker">FESTIVAL</div>
      <h1 class="fes-title">${esc(f.name)}</h1>
      <div class="fes-vs">
        <span class="fes-tn" style="color:${a.color}">${esc(a.name)}</span>
        <span class="fes-vsx">VS</span>
        <span class="fes-tn" style="color:${b.color}">${esc(b.name)}</span>
      </div>
      ${sc}
      ${isBoostNow(f) ? '<div class="fes-boost">🔥 ラストスパート！ 今日は得点2倍</div>' : ''}
      ${win ? `<div class="fes-winner" style="--w:${win.color}">🏆 ${esc(win.name)}の優勝！</div>` : ph === 'result' && s ? '<div class="fes-winner">引き分け</div>' : ''}
      <div class="fes-status">${status}</div>
      ${members ? `<div class="fes-people">参加 <b>${withMe(f, members).length}人</b>（${f.teams.map((t) => `<span style="color:${t.color}">${esc(t.name)} ${withMe(f, members!).filter((m) => m.team === t.id).length}人</span>`).join('・')}）</div>` : ''}
      <div class="fes-period">${md(f.start)}〜${md(f.end - 1)}・参加は${md(f.joinUntil - 1)}まで</div>
    </section>`;
}

function joinHtml(f: Fes): string {
  const team = myTeam(f);
  const uid = api.user()?.uid;
  if (team) {
    const def = tagById(team.tag);
    const wearing = uid ? shownTags(uid, api.cachedProfile()?.tag).some((t) => t.id === team.tag) : false;
    return `
      <section class="fes-me" style="--c:${team.color};--d:${team.dark}">
        <div><small>あなたの陣営</small><b>${esc(team.name)}</b></div>
        ${def && !wearing ? `<button type="button" class="btn small" data-fes-tag>${tagHtml(def)} を付ける</button>` : def ? tagHtml(def) : ''}
      </section>`;
  }
  if (!canJoin(f)) return '<p class="sns-lead fes-closed">参加の受付は終わりました。観戦はできます</p>';
  if (!uid) {
    return `
      <section class="sns-card fes-join">
        <p class="sns-lead">ログインすると参加できます（${md(f.joinUntil - 1)}まで）</p>
        <button type="button" class="btn primary" data-fes-login>ログイン・新しく登録</button>
      </section>`;
  }
  const count = (id: string) => (members ? members.filter((m) => m.team === id).length : null);
  return `
    <section class="fes-join">
      <h2 class="group-head">陣営を選んで参加（${md(f.joinUntil - 1)}まで・あとから変えられません）</h2>
      <div class="fes-teams">
        ${f.teams
          .map((t) => {
            const n = count(t.id);
            return `<button type="button" class="fes-team" data-fes-join="${t.id}" style="--c:${t.color};--d:${t.dark}">
              <b>${esc(t.name)}</b><small>${esc(t.motto)}</small><span>${n === null ? '…' : `${n}人`}</span>
            </button>`;
          })
          .join('')}
      </div>
    </section>`;
}

function barRow(f: Fes, id: string, value: string, ratio: number, sub: string, lead: boolean): string {
  const t = teamOf(f, id)!;
  return `
    <div class="fes-row${lead ? ' lead' : ''}" style="--c:${t.color};--d:${t.dark}">
      <div class="fes-row-top"><span>${esc(t.name)}${lead ? ' <i>リード</i>' : ''}</span><b>${value}</b></div>
      <div class="fes-bar"><span style="width:${Math.max(2, Math.min(100, ratio * 100))}%"></span></div>
      <small>${sub}</small>
    </div>`;
}

function catHead(f: Fes, s: FesScore, cat: (typeof CATEGORIES)[number], n: number): string {
  const w = teamOf(f, s.wins[cat.id] ?? undefined);
  const ph = fesPhase(f);
  const chip = ph === 'entry' ? '' : w ? `<span class="fes-chip" style="--c:${w.color}">${esc(w.name)}${ph === 'result' ? ' の勝ち' : ''}</span>` : '<span class="fes-chip">同点</span>';
  return `<div class="fes-cat-head"><span class="fes-cat-no">${n}</span><b>${esc(cat.name)}</b>${chip}</div>`;
}

function boardHtml(f: Fes): string {
  const cells: string[] = [];
  const all = { ...board, ...pending };
  for (let i = 0; i < f.cols * f.rows; i++) {
    const t = all[cellKey(i)];
    cells.push(`<i data-i="${i}"${t ? ` data-t="${t}"` : ''}></i>`);
  }
  const [a, b] = f.teams;
  return `<div class="fes-board${canPaint(f) ? ' paintable' : ''}" style="--cols:${f.cols};--a:${a.color};--b:${b.color}" data-a="${a.id}" data-b="${b.id}">${cells.join('')}</div>`;
}

const mdOf = (d: string): string => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** ラストスパートの説明（勉強時間） */
function boostNote(f: Fes): string {
  const b = f.boostDays ?? [];
  return b.length ? `。${b.map(mdOf).join('・')} はラストスパートで2倍` : '';
}

/** 陣取りの数え方（2026-12-07〜） */
function landNote(f: Fes): string {
  const days = landDays(f);
  const b = (f.boostDays ?? []).filter((d) => days.includes(d));
  return `毎日0:00の盤面のマスの数を足していきます（${mdOf(days[0])}〜${mdOf(days[days.length - 1])}。今日の分は今の盤面）。最後に塗るだけでは勝てません${
    b.length ? `。${b.map(mdOf).join('・')} の盤面は${dayWeight(f, b[0])}倍` : ''
  }`;
}

function catsHtml(f: Fes, s: FesScore): string {
  const [ta, tb] = s.teams;
  const ph = fesPhase(f);
  const team = myTeam(f);
  const max = (v: (t: (typeof s.teams)[number]) => number) => Math.max(1e-9, v(ta), v(tb));
  // 部門1
  const time = `
    <section class="sns-card fes-cat">
      ${catHead(f, s, CATEGORIES[0], 1)}
      ${[ta, tb].map((t) => barRow(f, t.id, `1人 ${hoursText(t.perHead)}`, t.perHead / max((x) => x.perHead), `合計 ${hoursText(t.total)}・${t.people}人`, s.wins.time === t.id && ph !== 'entry')).join('')}
      <p class="fes-note">陣営の1人あたりの勉強時間で比べます（人数が違っても公平）${boostNote(f)}</p>
    </section>`;
  // 部門2
  const cellsAll = f.cols * f.rows;
  const ink = team ? inkNow(f) : 0;
  const myInk = team ? s.teams.find((x) => x.id === team.id)?.ink ?? 0 : 0;
  const land = `
    <section class="sns-card fes-cat">
      ${catHead(f, s, CATEGORIES[1], 2)}
      <div class="fes-split">
        <span style="flex:${ta.tiles};background:${f.teams[0].color}"></span>
        <span style="flex:${Math.max(0, cellsAll - ta.tiles - tb.tiles)}" class="empty"></span>
        <span style="flex:${tb.tiles};background:${f.teams[1].color}"></span>
      </div>
      <div class="fes-split-n"><b style="color:${f.teams[0].color}">${ta.tiles}マス</b><b style="color:${f.teams[1].color}">${tb.tiles}マス</b></div>
      ${
        landDays(f).length
          ? `<div class="fes-land-pts"><span>陣取りの点</span><b style="color:${f.teams[0].color}">${ta.land}</b><i>-</i><b style="color:${f.teams[1].color}">${tb.land}</b></div>`
          : ''
      }
      ${boardHtml(f)}
      ${landDays(f).length ? `<p class="fes-note">${landNote(f)}</p>` : ''}
      ${
        team && ph === 'live'
          ? `<div class="fes-ink" style="--c:${team.color}"><b>塗れる ${ink}マス</b><small>1時間勉強すると ${(myInk * (isBoostNow(f) ? 2 : 1)).toFixed(1)}マス（人数の少ない陣営ほど多く塗れる${isBoostNow(f) ? '・今日は2倍' : ''}）。マスを押すか、なぞって塗る</small></div>`
          : ph === 'entry'
            ? `<p class="fes-note">${md(f.start)} から、勉強した時間ぶん塗れます。ほかの陣営のマスも塗り返せます</p>`
            : ph === 'live'
              ? '<p class="fes-note">参加すると、勉強した時間ぶん塗れます</p>'
              : ''
      }
    </section>`;
  // 部門3
  const rate = `
    <section class="sns-card fes-cat">
      ${catHead(f, s, CATEGORIES[2], 3)}
      ${[ta, tb].map((t) => barRow(f, t.id, `${Math.round(t.rate * 100)}%`, t.rate, ph === 'live' ? `今日2時間 ${t.todayDone}/${t.people}人` : `${t.people}人`, s.wins.rate === t.id && ph !== 'entry')).join('')}
      <p class="fes-note">毎日「その日2時間以上勉強した人の割合」の平均（今日の分も入っています）</p>
    </section>`;
  return time + land + rate;
}

function mineHtml(f: Fes): string {
  const team = myTeam(f);
  if (!team || fesPhase(f) === 'entry') return '';
  const { ms, days } = myFesStats(f);
  const t = days[today()] ?? 0;
  if (fesPhase(f) === 'result') {
    return `<section class="sns-card fes-mine" style="--c:${team.color}"><div><small>フェス中のあなた</small><b>${hoursText(ms)}</b></div><div><small>2時間を達成した日</small><b>${Object.values(days).filter((v) => v >= FES_DAY_GOAL).length}日</b></div></section>`;
  }
  return `
    <section class="sns-card fes-mine" style="--c:${team.color}">
      <div><small>フェス中のあなた</small><b>${hoursText(ms)}</b></div>
      <div><small>今日</small><b>${fmtHM(t)} <span>/ 2時間</span></b><div class="fes-bar"><span style="width:${Math.min(100, (t / FES_DAY_GOAL) * 100)}%"></span></div></div>
    </section>`;
}

/**
 * 陣営のメンバー。2026-12-10（ユーザーの指示）から、全員の勉強時間を順位つきで出す（前は上から3人だけ）。
 * 長くならないように、上から5人のあとは「ほか N人」を押すと開く
 */
const ROSTER_TOP = 5;
function rosterHtml(f: Fes): string {
  if (!members?.length) return '';
  const list = withMe(f, members);
  const uid = api.user()?.uid;
  const face = (m: FesMember) => (m.icon ? avatar(m.icon, 24) : '<span class="av guest" style="--s:24px" aria-hidden="true"><span>？</span></span>');
  const name = (m: FesMember) => `${esc(m.name ?? 'ひみつの参加者')}${m.uid === uid ? '<small>あなた</small>' : ''}`;
  const row = (m: FesMember, i: number) => `<div class="fes-roster-row${m.uid === uid ? ' me' : ''}">
                  <span class="fes-rank">${i + 1}</span>
                  ${face(m)}
                  <span class="fes-roster-name">${name(m)}</span>
                  <b>${hoursText(m.ms)}</b>
                </div>`;
  return `
    <h2 class="group-head">陣営のメンバー（参加 ${list.length}人）</h2>
    <div class="fes-roster">
      ${f.teams
        .map((t) => {
          const all = list.filter((m) => m.team === t.id).sort((x, y) => y.ms - x.ms);
          const top = all.slice(0, ROSTER_TOP);
          const rest = all.slice(ROSTER_TOP);
          // 自分が「ほか」に入っていたら、はじめから開いておく
          const meInRest = rest.some((m) => m.uid === uid);
          return `<section class="sns-card" style="--c:${t.color}">
            <div class="fes-roster-head">${esc(t.name)}<span>${all.length}人・合計 ${hoursText(all.reduce((n, m) => n + m.ms, 0))}</span></div>
            ${
              all.length
                ? top.map(row).join('') +
                  (rest.length
                    ? `<details class="fes-roster-more"${meInRest ? ' open' : ''}><summary>ほか ${rest.length}人を見る</summary>${rest
                        .map((m, i) => row(m, i + ROSTER_TOP))
                        .join('')}</details>`
                    : '')
                : '<p class="fes-note">まだいません</p>'
            }
          </section>`;
        })
        .join('')}
    </div>
    <p class="fes-note">フェス中の勉強時間の順です（数分ごとに新しくなります）</p>`;
}

function rewardsHtml(f: Fes, s: FesScore | null): string {
  if (fesPhase(f) !== 'result' || !s || !myTeam(f)) return '';
  const list = fesRewards(f, s.winner);
  if (!fesSettled(f)) return '<p class="sns-lead">報酬は、結果が確定したら受け取れます（終わった次の日の0:00）</p>';
  if (!list.length) return '';
  const sum = list.reduce((t, x) => t + x.amount, 0);
  return `<button type="button" class="btn primary fes-claim" data-fes-claim>報酬を受け取る（+${fmtGumi(sum)}グミ${list.some((x) => x.label === '優勝') ? '・優勝タグ' : ''}）</button>`;
}

function rulesHtml(f: Fes): string {
  return `
    <details class="sns-card fes-rules">
      <summary>ルール</summary>
      <ul>
        <li>${esc(f.teams[0].name)}と${esc(f.teams[1].name)}に分かれて、3つの部門で競います。勝った部門が多い陣営が優勝（同じなら1人あたりの勉強時間）</li>
        <li>陣営は参加するときに自分で選びます（${md(f.joinUntil - 1)}まで、あとから変えられません）。参加すると陣営のタグがもらえます</li>
        <li>勉強時間は ${md(f.start)} から数えます。遅れて参加しても、それまでの勉強も入ります。手入力の記録も入ります</li>
        <li>陣取り：1時間勉強するごとにマスを塗れます。人数の少ない陣営ほど1時間で多く塗れます。ほかの陣営のマスも塗り返せます${
          landDays(f).length ? `。点は、毎日0:00の盤面のマスの数の合計（${mdOf(landDays(f)[0])}から）` : ''
        }</li>${
          f.boostDays?.length
            ? `<li>ラストスパート（${f.boostDays.map(mdOf).join('・')}）：勉強時間・塗れるマス・盤面の点がすべて2倍。最後まで逆転できます</li>`
            : ''
        }
        <li>結果は終わった次の日の0:00に確定し、そのあとは変わりません。報酬は${md(claimUntil(f) - 1)}まで受け取れます</li>
        <li>報酬：フェス中に1時間以上勉強した人に ${fmtGumi(FES_JOIN_REWARD)}グミ。優勝した陣営の人に +${fmtGumi(FES_WIN_REWARD)}グミと「期末フェス優勝」タグ</li>
      </ul>
    </details>`;
}

function render(f: Fes): void {
  if (!host?.isConnected) return;
  const s = score(f);
  const y = host.scrollTop;
  host.innerHTML = `
    <div class="event-body fes">
      ${heroHtml(f, s)}
      ${rewardsHtml(f, s)}
      ${joinHtml(f)}
      ${mineHtml(f)}
      ${
        !api.user()
          ? ''
          : s
            ? catsHtml(f, s)
            : '<p class="sns-lead">読み込んでいます…</p>'
      }
      ${rosterHtml(f)}
      ${rulesHtml(f)}
    </div>`;
  host.scrollTop = y;
  bind(f);
}

/** 盤面だけ塗り直す（ほかの人が塗ったとき。ページ全体は描き直さない） */
function repaintBoard(f: Fes): boolean {
  const el = host?.querySelector<HTMLElement>('.fes-board');
  if (!el || !members) return false;
  const all = { ...board, ...pending };
  el.querySelectorAll<HTMLElement>('i').forEach((c) => {
    const t = all[cellKey(Number(c.dataset.i))];
    if (t) c.dataset.t = t;
    else delete c.dataset.t;
  });
  const s = score(f);
  if (!s) return false;
  const [ta, tb] = s.teams;
  const split = host!.querySelectorAll<HTMLElement>('.fes-split span');
  if (split.length === 3) {
    split[0].style.flex = String(ta.tiles);
    split[1].style.flex = String(Math.max(0, f.cols * f.rows - ta.tiles - tb.tiles));
    split[2].style.flex = String(tb.tiles);
  }
  const n = host!.querySelectorAll<HTMLElement>('.fes-split-n b');
  if (n.length === 2) {
    n[0].textContent = `${ta.tiles}マス`;
    n[1].textContent = `${tb.tiles}マス`;
  }
  const pts = host!.querySelectorAll<HTMLElement>('.fes-land-pts b');
  if (pts.length === 2) {
    pts[0].textContent = String(ta.land);
    pts[1].textContent = String(tb.land);
  }
  const ink = host!.querySelector<HTMLElement>('.fes-ink b');
  if (ink) ink.textContent = `塗れる ${inkNow(f)}マス`;
  return true;
}

function bind(f: Fes): void {
  const root = host!;
  root.querySelector<HTMLElement>('[data-fes-login]')?.addEventListener('click', () => openLoginFn());
  // 見出しを押すと、はじまりの演出をもう一度
  root.querySelector<HTMLElement>('.fes-hero')?.addEventListener('click', () => playFesIntro(f));
  root.querySelector<HTMLElement>('[data-fes-tag]')?.addEventListener('click', () => {
    const team = myTeam(f);
    if (team) void setTag(team.tag).then(() => render(f));
  });
  root.querySelectorAll<HTMLElement>('[data-fes-join]').forEach((b) => {
    b.onclick = async () => {
      const t = teamOf(f, b.dataset.fesJoin);
      if (!t) return;
      const i = await pickList(`「${t.name}」で参加しますか？`, [{ label: `${t.name}で参加する`, sub: 'あとから陣営は変えられません。陣営のタグがもらえます' }]);
      if (i !== 0) return;
      try {
        await api.joinFes(f.id, t.id);
        markJoined(f, t.id);
        usedLoaded = true;
        sfx.joinFanfare();
        toast(`${t.name}で参加しました！`, { label: 'タグを付ける', run: () => void setTag(t.tag).then(() => render(f)) });
        void loadMembers(f, true);
      } catch (e) {
        console.warn(e);
        toast((e as { code?: string }).code === 'permission-denied' ? 'ルールの更新が必要です（参加できませんでした）' : '参加できませんでした。通信を確かめてください');
      }
      render(f);
    };
  });
  root.querySelector<HTMLElement>('[data-fes-claim]')?.addEventListener('click', () => {
    const s = score(f);
    const got = claimFesRewards(fesRewards(f, s?.winner ?? null));
    if (got) toast(`+${fmtGumi(got)}グミ（${f.name}）`);
    render(f);
  });
  // 盤面：押す・なぞる
  const bd = root.querySelector<HTMLElement>('.fes-board.paintable');
  if (!bd) return;
  let down = false;
  let warned = false;
  let stroke = 0;
  const at = (e: PointerEvent): HTMLElement | null => {
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    return el && el.parentElement === bd && el.dataset.i !== undefined ? el : null;
  };
  const hit = (e: PointerEvent) => {
    const c = at(e);
    if (!c) return;
    const ok = paintCell(f, Number(c.dataset.i), c);
    if (ok) {
      repaintBoard(f);
      sfx.paint(stroke++);
    } else if (inkNow(f) <= 0 && !warned) {
      warned = true;
      sfx.ui('error');
      toast('塗れるマスがありません。勉強すると増えます');
    }
  };
  bd.addEventListener('pointerdown', (e) => {
    down = true;
    warned = false;
    stroke = 0;
    bd.setPointerCapture(e.pointerId);
    hit(e);
  });
  bd.addEventListener('pointermove', (e) => down && hit(e));
  const up = () => {
    down = false;
  };
  bd.addEventListener('pointerup', up);
  bd.addEventListener('pointercancel', up);
}

// 読んだものが変わったら描き直す（盤面だけのときは盤面だけ。なぞっている最中に描き直さない）
let boardOnly = false;
document.addEventListener(FES_CHANGE, () => {
  const f = fesNow();
  applyFesChrome();
  if (!f || !host?.isConnected) return;
  if (boardOnly && repaintBoard(f)) return;
  render(f);
});

/** ホームの横のページに入れる（描き直すたびに呼ぶ） */
export function mountFes(el: HTMLElement, openLogin: () => void): void {
  const f = fesNow();
  if (!f) return;
  host = el;
  openLoginFn = openLogin;
  render(f);
  if (api.user()) {
    void loadMembers(f);
    void watch(f);
  }
}

/** フェスのページを開いたとき（読み直す） */
export function refreshFes(): void {
  const f = fesNow();
  if (f && api.user()) void loadMembers(f, true);
}

// ---- フェスのページが消えたあとの報酬（ホームのいちばん上。終わってから60日まで） ----

function lateFes(): Fes | null {
  if (fesNow()) return null;
  return [...FESTS].reverse().find((x) => fesSettled(x) && Date.now() < claimUntil(x) && !!myTeam(x)) ?? null;
}

export function fesLateRewardHtml(): string {
  const f = lateFes();
  const fin = f ? readFinal(f.id) : null;
  if (!f || !fin) return '';
  const list = fesRewards(f, fin.winner);
  if (!list.length) return '';
  const sum = list.reduce((t, x) => t + x.amount, 0);
  return `
    <section class="sns-card fes-late">
      <div><b>${esc(f.name)}の報酬</b><small>${list.map((x) => x.label).join('・')}・${md(claimUntil(f) - 1)}まで</small></div>
      <button type="button" class="btn primary small" data-fes-late>+${fmtGumi(sum)}グミ</button>
    </section>`;
}

export function bindFesLateReward(root: HTMLElement, rerender: () => void): void {
  root.querySelector<HTMLElement>('[data-fes-late]')?.addEventListener('click', () => {
    const f = lateFes();
    const fin = f ? readFinal(f.id) : null;
    if (!f || !fin) return;
    const got = claimFesRewards(fesRewards(f, fin.winner));
    if (got) toast(`+${fmtGumi(got)}グミ（${f.name}）`);
    rerender();
  });
}

// ---- いちばん上を流れる帯と、下のメニュー ----

// 下のメニューのアイコン（.ni の中に、線だけ・塗りつぶしの2つ。2026-12-13 から）
const FLAG_SVG =
  '<svg class="ni-line" aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.4 21V4.6" /><path d="M5.6 5.1c2.9-1.6 5.3-.4 7.5.4 2 .8 3.8 1.1 5.9-.2v8.5c-2.3 1.4-4.4 1.1-6.4.3-2.1-.8-4.2-1.9-7-.4" /></svg>' +
  '<svg class="ni-fill" aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M5.2 21.2V4.4" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" /><path d="M6.2 4.7c2.9-1.6 5.3-.3 7.5.5 2 .7 3.7 1 5.6-.3.5-.3 1.1 0 1.1.6v8.2c0 .4-.2.8-.6 1-2.4 1.5-4.5 1.2-6.6.4-2.1-.8-4.1-1.9-7 -.4Z" /></svg>';
let homeSvg: string | null = null;

function tickerText(f: Fes): string {
  const [a, b] = f.teams;
  const vs = `<b style="color:${a.color}">${esc(a.name)}</b> VS <b style="color:${b.color}">${esc(b.name)}</b>`;
  const ph = fesPhase(f);
  const c = readFesCache(f);
  if (ph === 'entry') return `🎉 ${esc(f.name)} 参加受付中！ ${vs} ・ ${md(f.start)} 0:00 スタート ・ 参加は ${md(f.joinUntil - 1)} まで`;
  if (ph === 'live') {
    const sc = c ? ` ・ 部門 <b style="color:${a.color}">${c.count[a.id] ?? 0}</b> - <b style="color:${b.color}">${c.count[b.id] ?? 0}</b>` : '';
    if (isBoostNow(f)) return `🔥 ラストスパート！ 今日は得点2倍 ・ ${esc(f.name)} ${vs}${sc} ・ ${md(f.end - 1)} まで`;
    return `🔥 フェス開催中！ ${esc(f.name)} ${vs}${sc} ・ ${md(f.end - 1)} まで`;
  }
  const w = c ? teamOf(f, c.winner ?? undefined) : undefined;
  return `🏆 ${esc(f.name)} 結果発表！ ${w ? `<b style="color:${w.color}">${esc(w.name)}</b>の優勝` : vs}`;
}

/** 帯と下のメニューを、今のフェスに合わせる（起動したとき・1分ごと） */
export function applyFesChrome(): void {
  const f = fesNow();
  const app = document.getElementById('app')!;
  let bar = document.getElementById('fes-ticker');
  const nav = document.querySelector<HTMLElement>('nav button[data-view="event"]');
  const icon = nav?.querySelector<HTMLElement>('.ni');
  if (icon && homeSvg === null) homeSvg = icon.innerHTML;
  if (!f) {
    bar?.remove();
    if (nav && icon && homeSvg && nav.dataset.fes) {
      icon.innerHTML = homeSvg;
      nav.setAttribute('aria-label', 'ホーム');
      delete nav.dataset.fes;
    }
    return;
  }
  if (!bar) {
    const btn = document.createElement('button');
    btn.type = 'button';
    bar = btn;
    bar.id = 'fes-ticker';
    bar.onclick = () => document.dispatchEvent(new CustomEvent(FES_OPEN));
    app.insertBefore(bar, app.firstChild);
  }
  const [a, b] = f.teams;
  bar.style.setProperty('--a', a.dark);
  bar.style.setProperty('--b', b.dark);
  const text = tickerText(f);
  if (bar.dataset.text !== text) {
    bar.dataset.text = text;
    bar.setAttribute('aria-label', `${f.name}を開く`);
    // 2つ並べて、半分ずつ流す（つなぎ目が見えない）
    bar.innerHTML = `<span class="fes-tk"><span>${text}</span><span aria-hidden="true">${text}</span></span>`;
  }
  if (nav && icon && !nav.dataset.fes) {
    nav.dataset.fes = '1';
    icon.innerHTML = FLAG_SVG;
    nav.setAttribute('aria-label', 'フェス');
  }
}

/** フェスのページを出すか（ホームの横のページのいちばん左） */
export const hasFesPage = (): boolean => fesNow() !== null;
