// ランキング（2026-12-02、ユーザーの希望「左上のプロフィールボタンの右にランキングボタン。月間・週間・シーズンを見られる」）。
// ログインしている全員の勉強時間の順位。データは events/{id}/users（シーズン：c1s1、週間：w20261130、月間：m202612）。
// 送るのは src/cloud/events.ts の publishEvent（設定「ランキングに名前を出す」がオフなら「ひみつの参加者」）。

import { api } from '../cloud/api';
import type { RankEntry } from '../cloud/events';
import { dateKey } from '../cloud/model';
import { addDayKey, boardRange, md, monthBoardId, seasonAt, weekBoardId } from '../seasons';
import { saveSettings, settings } from '../store';
import { tagsHtml } from '../tags';
import { fmtHM } from '../time';
import { esc, html } from '../ui/dom';
import { avatar } from './group/ui';

// 2026-12-15：シーズンのランキングはやめた（ユーザーの指示。シーズンはランクで競う）
type Kind = 'week' | 'month' | 'season';
const KINDS: [Kind, string][] = [
  ['week', '週間'],
  ['month', '月間'],
];

let kind: Kind = 'week';
/** 0 = 今、1 = ひとつ前 */
let back = 0;
const cache = new Map<string, { at: number; data: Awaited<ReturnType<typeof api.eventRanking>> | null }>();

function boardOf(k: Kind, b: number): { id: string; label: string } | null {
  const today = dateKey(Date.now(), settings.dayBoundaryMin);
  if (k === 'week') {
    const id = weekBoardId(addDayKey(today, -7 * b));
    return { id, label: `${b ? '先週' : '今週'}（${boardRange(id)}）` };
  }
  if (k === 'month') {
    let d = today;
    for (let i = 0; i < b; i++) d = addDayKey(`${d.slice(0, 8)}01`, -1);
    const id = monthBoardId(d);
    return { id, label: `${b ? '先月' : '今月'}（${boardRange(id)}）` };
  }
  const s = seasonAt(today);
  if (!s) return null;
  return { id: s.id, label: `${s.name}（${md(s.start)}〜${md(s.end)}）` };
}

const row = (rank: number, e: RankEntry | null, ms: number, mine: boolean): string => {
  const tags = e?.tag ? tagsHtml(e.uid, e.tag) : '';
  return `
    <div class="rk-row${mine ? ' me' : ''}">
      <span class="rk-no${rank <= 3 ? ` top${rank}` : ''}">${rank}</span>
      ${e?.name && e.icon ? avatar(e.icon, 30) : '<span class="av anon" style="--s:30px" aria-hidden="true"><span>？</span></span>'}
      <span class="rk-name">${e?.name ? esc(e.name) : mine ? 'あなた' : 'ひみつの参加者'}${tags}${mine && e?.name ? '<small>あなた</small>' : ''}</span>
      <span class="rk-ms">${esc(fmtHM(ms))}</span>
    </div>`;
};

export function openRanking(): void {
  document.getElementById('ranking-page')?.remove();
  const root = html(`
    <div id="ranking-page" class="fullpage" role="dialog" aria-modal="true" aria-label="ランキング">
      <div class="sns">
        <div class="sns-head">
          <button type="button" class="sns-back" data-close aria-label="閉じる">‹</button>
          <div class="sns-head-title">ランキング</div>
          <span class="sns-head-side"></span>
        </div>
        <div class="rkp-body"></div>
      </div>
    </div>`);
  document.getElementById('app')!.append(root);
  const body = root.querySelector<HTMLElement>('.rkp-body')!;
  let sent = false;

  const load = (id: string, force = false) => {
    const c = cache.get(id);
    if (c && !force && (c.data === null || Date.now() - c.at < 60_000)) return;
    cache.set(id, { at: Date.now(), data: c?.data ?? null });
    // 先に自分の分を送ってから読む（1回だけ）
    const pre = sent ? Promise.resolve(false) : api.publishEvent().catch(() => false);
    sent = true;
    void pre
      .then(() => api.eventRanking(id, 50))
      .then((data) => {
        cache.set(id, { at: Date.now(), data });
        if (root.isConnected) render();
      })
      .catch((e) => {
        console.warn('ランキングを読めませんでした', e);
        cache.set(id, { at: Date.now(), data: { top: [], me: null } });
        if (root.isConnected) render();
      });
  };

  const render = () => {
    const b = boardOf(kind, back);
    const uid = api.user()?.uid;
    let list = '';
    if (!api.user()) list = '<p class="sns-lead">ログインすると、ランキングを見られます</p>';
    else if (!b) list = '<p class="sns-lead">今はシーズンの期間ではありません</p>';
    else {
      load(b.id);
      const d = cache.get(b.id)?.data;
      list = !d
        ? '<p class="sns-lead">読み込んでいます…</p>'
        : d.top.length === 0
          ? '<p class="sns-lead">まだだれもいません</p>'
          : d.top.map((e, i) => row(i + 1, e, e.ms, e.uid === uid)).join('') +
            (d.me && d.me.rank > d.top.length ? `<div class="rk-gap">…</div>${row(d.me.rank, null, d.me.ms, true)}` : '');
    }
    body.innerHTML = `
      <div class="sns-seg rkp-seg" role="group" aria-label="期間">
        ${KINDS.map(([k, n]) => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${n}</button>`).join('')}
      </div>
      <div class="rkp-period">
        ${kind === 'season' ? '<span></span>' : `<button type="button" class="rkp-nav" data-back="1" ${back === 1 ? 'disabled' : ''} aria-label="ひとつ前">‹</button>`}
        <b>${esc(b?.label ?? '')}</b>
        ${kind === 'season' ? '<span></span>' : `<button type="button" class="rkp-nav" data-back="0" ${back === 0 ? 'disabled' : ''} aria-label="今">›</button>`}
      </div>
      <div class="sns-card rk-list rkp-list">${list}</div>
      <div class="sns-card rkp-opt">
        <button type="button" class="row rk-opt" role="switch" aria-checked="${settings.eventName}" data-rkname>
          <span class="row-label">ランキングに名前を出す<small class="rk-sub">出さないと「ひみつの参加者」と出ます</small></span>
          <span class="switch" aria-hidden="true"></span>
        </button>
      </div>
      <p class="settings-foot">ログインしている全員の勉強時間の順位です（週は月曜から、手入力の記録も入ります）</p>`;
    body.querySelector<HTMLElement>('[data-rkname]')!.onclick = () => {
      saveSettings({ eventName: !settings.eventName });
      render();
      // 送り直してから読み直す
      void api
        .publishEvent()
        .catch(() => false)
        .then(() => {
          cache.clear();
          if (root.isConnected) render();
        });
    };
    body.querySelectorAll<HTMLElement>('[data-kind]').forEach((x) => {
      x.onclick = () => {
        kind = x.dataset.kind as Kind;
        back = 0;
        render();
      };
    });
    body.querySelectorAll<HTMLElement>('[data-back]').forEach((x) => {
      x.onclick = () => {
        back = Number(x.dataset.back);
        render();
      };
    });
  };
  render();
  root.querySelector<HTMLElement>('[data-close]')!.onclick = () => root.remove();
}
