// ランクのタブ（2026-12-15、ユーザーの指示で下のメニューのストアと入れ替え。ストアは ≡ のメニューから）。
// 上から：今のランク（大きいアイコン・ラダーの残り）→ このラダーの自分（時間・ライン・人数）→ 前のラダーの結果 → シーズンの報酬 → しくみ
// 結果が出て、はじめてこのタブを開いたときに結果発表（全画面）。計算は src/rank.ts、流れは src/rankflow.ts

import { api } from '../cloud/api';
import { hasEntry } from '../gumi';
import {
  DAY_CAP,
  EPHEMERAL,
  EPH_MIN,
  EPH_REWARD_LADDERS,
  RANKS,
  REWARD_LADDERS,
  SETTLE_MS,
  TOP_TIER,
  UP_RATE,
  isPreseason,
  judge,
  ladderNo,
  ladderTotal,
  ladders,
  leftText,
  nextTier,
  rankIdOf,
  rankName,
  rewardKey,
  seasonRewards,
  type Outcome,
} from '../rank';
import { rankIcon } from '../rank-icons';
import { RANK_CHANGE, RANK_REWARD, lastResult, markResultSeen, rankNow, seasonRecs, syncRank, unseenResult, type RankResult } from '../rankflow';
import { md } from '../seasons';
import * as sfx from '../sfx';
import { tagsHtml } from '../tags';
import { HOUR, fmtHM } from '../time';
import { esc, html } from '../ui/dom';
import { toast } from '../ui/toast';
import { avatar } from './group/ui';

export const RANK_SHOW = 'rank:show';

const counts = new Map<string, { n: number; at: number }>();

const clock = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const hours = (ms: number): string => `${Math.round((ms / HOUR) * 10) / 10}時間`;

const OUTCOME: Record<Outcome, string> = { up: '昇格', stay: '残留', down: '降格', absent: '不参加' };

function lineRow(label: string, need: number, ms: number, note = ''): string {
  const ok = ms >= need;
  return `<div class="rq-line${ok ? ' ok' : ''}"><span>${label}<b>${hours(need)}</b>${note ? `<small>${note}</small>` : ''}</span><span class="rq-line-v">${ok ? '✓ 達成' : `あと${fmtHM(need - ms)}`}</span></div>`;
}

function heroHtml(): string {
  const rn = rankNow();
  if (!rn) return `<section class="sns-card rq-hero"><div class="rq-season">次のシーズンをお楽しみに</div></section>`;
  const { season: s, ladder: l, status } = rn;
  const prev = rn.recs[l.k - 1];
  const t = status?.t ?? prev?.t ?? 0;
  const e = status?.e ?? false;
  const id = rankIdOf(t, e);
  return `
    <section class="sns-card rq-hero rq-c-${id}">
      <div class="rq-season">${esc(s.name)}${isPreseason(s) ? '<span class="rq-pre">プレシーズン</span>' : ''}</div>
      <div class="rq-big">${rankIcon(id, { season: s.id, px: 136 })}</div>
      <div class="rq-tiername">${esc(rankName(t, e))}</div>
      ${e ? '<div class="rq-eph-note">Astral の1位。世界で1人だけ</div>' : ''}
      <div class="rq-sub">ラダー ${ladderNo(s.id, l.k)}/${ladderTotal(s)}・残り ${leftText(l.end - Date.now())}<small>${md(rankDayOf(l.start))}〜${md(rankDayOf(l.end - 1))}</small></div>
    </section>`;
}

const rankDayOf = (ts: number): string => new Date(ts + 5 * HOUR).toISOString().slice(0, 10);

function meHtml(): string {
  const rn = rankNow();
  if (!rn) return '';
  if (!api.user()) {
    return `<section class="sns-card rq-me"><p class="sns-lead">ログインすると、ランクに参加できます。勉強時間で同じランクの人と競って、上のランクをめざします</p><button type="button" class="btn primary" data-rq-login>ログイン・新しく登録</button></section>`;
  }
  const { ladder: l, status, ms, season: s } = rn;
  if (!status) {
    const prev = ladders(s)[l.k - 1] ?? null;
    const at = prev ? prev.end + SETTLE_MS : Date.now();
    return `<section class="sns-card rq-me"><div class="ev-card-head"><span>このラダーの自分</span><span class="head-note">1日${DAY_CAP / HOUR}時間まで</span></div>
      <div class="rq-me-ms">${fmtHM(ms)}</div>
      <p class="rq-note">前のラダーの結果を集計しています。${clock(at)}ごろに結果が出たら、このラダーのランクが決まります（勉強した時間はそのまま数えます）</p></section>`;
  }
  const { t, e } = status;
  const keep = RANKS[t].keep;
  const next = RANKS[t + 1];
  const key = `${l.id}|${t}`;
  const c = counts.get(key);
  if (!c || Date.now() - c.at > 60_000) {
    counts.set(key, { n: c?.n ?? -1, at: Date.now() });
    void api
      .rankCount(l.id, RANKS[t].id)
      .then((n) => {
        counts.set(key, { n, at: Date.now() });
        repaint();
      })
      .catch(() => undefined);
  }
  const n = counts.get(key)?.n ?? -1;
  return `
    <section class="sns-card rq-me">
      <div class="ev-card-head"><span>このラダーの自分</span><span class="head-note">1日${DAY_CAP / HOUR}時間まで・手入力も入ります</span></div>
      <div class="rq-me-ms">${fmtHM(ms)}</div>
      <div class="rq-lines">
        ${next ? lineRow(`${next.name}への昇格`, next.keep, ms, `上位${Math.round(UP_RATE * 100)}%に入ったとき`) : ''}
        ${t > 0 ? lineRow('残留ライン', keep, ms) : ''}
        ${t === TOP_TIER ? `<div class="rq-line eph"><span>Astral の1位は <b>Ephemeral</b><small>Astral に${EPH_MIN}人以上いるとき</small></span>${e ? '<span class="rq-line-v">今 Ephemeral</span>' : ''}</div>` : ''}
      </div>
      <div class="rq-people">このランクで参加している人<b>${n >= 0 ? `${n}人` : '…'}</b></div>
      <p class="rq-note">ほかの人の時間は、ラダーが終わって結果が出るまで見えません（${clock(l.end + SETTLE_MS)}ごろに発表）。勉強して記録すると自動で参加します</p>
    </section>`;
}

function resultRows(r: RankResult): string {
  const uid = api.user()?.uid;
  let prevMs = Infinity;
  let place = 0;
  return r.list
    .map((x, i) => {
      if (x.ms < prevMs) place = i + 1;
      prevMs = x.ms;
      const o = judge(r.t, x.uid, r.list).outcome;
      const mine = x.uid === uid;
      return `
        <div class="rk-row rqr-${o}${mine ? ' me' : ''}">
          <span class="rk-no">${place}</span>
          ${x.name && x.icon ? avatar(x.icon, 28) : '<span class="av anon" style="--s:28px" aria-hidden="true"><span>？</span></span>'}
          <span class="rk-name">${x.name ? esc(x.name) : mine ? 'あなた' : 'ひみつの参加者'}${x.tag ? tagsHtml(x.uid, x.tag) : ''}${mine && x.name ? '<small>あなた</small>' : ''}</span>
          <span class="rk-ms">${esc(fmtHM(x.ms))}</span>
          <span class="rqr-mark" aria-label="${OUTCOME[o]}">${o === 'up' ? '▲' : o === 'down' ? '▼' : ''}</span>
        </div>`;
    })
    .join('');
}

function resultHtml(): string {
  const r = lastResult();
  if (!r || !api.user()) return '';
  const to = nextTier(r.t, r.j.outcome);
  const word = r.j.eph ? 'Ephemeral に' : r.j.outcome === 'up' ? `${RANKS[to].name}に昇格` : r.j.outcome === 'down' ? `${RANKS[to].name}に降格` : r.j.outcome === 'absent' ? (to === r.t ? '参加しませんでした' : `参加しなかったので${RANKS[to].name}に`) : `${RANKS[r.t].name}に残留`;
  return `
    <section class="sns-card rq-res">
      <div class="ev-card-head"><span>ラダー ${ladderNo(r.season, r.k)} の結果<small>${esc(rankName(r.t, r.e))}</small></span><button type="button" class="rq-replay" data-rq-replay>結果発表 ›</button></div>
      <div class="rq-res-me rqr-${r.j.eph ? 'eph' : r.j.outcome}">${r.j.place ? `<b>${r.j.place}位</b> / ${r.j.n}人・` : ''}${esc(word)}</div>
      ${r.list.length ? `<div class="rq-list">${resultRows(r)}</div><p class="rq-note">▲ 昇格・▼ 降格。上がれるのは上位${r.j.up}人（上のランクの残留ライン以上）、下がるのは下位${r.j.down}人と残留ラインに届かなかった人</p>` : ''}
    </section>`;
}

function rewardsHtml(): string {
  const rn = rankNow();
  if (!rn) return '';
  const s = rn.season;
  const pre = isPreseason(s);
  const r = seasonRewards(s, seasonRecs(s), false);
  const ids = [...RANKS.map((x) => x.id), EPHEMERAL.id];
  const cells = ids
    .map((id, i) => {
      const own = !pre && hasEntry(rewardKey(s.id, id));
      const isEph = id === EPHEMERAL.id;
      const have = isEph ? r.ephCount : r.counts[i];
      const need = isEph ? EPH_REWARD_LADDERS : REWARD_LADDERS;
      return `<div class="rq-rew${own ? ' own' : ''}">${rankIcon(id, { season: s.id, px: 52 })}<b>${esc(isEph ? EPHEMERAL.name : RANKS[i].name)}</b><small>${own ? '手に入れた' : pre ? '—' : `${Math.min(have, need)}/${need}回`}</small></div>`;
    })
    .join('');
  return `
    <section class="sns-card rq-rews">
      <div class="ev-card-head"><span>シーズンの報酬</span><span class="head-note">${pre ? 'プレシーズンは報酬なし' : `${esc(s.short)} のアイコン`}</span></div>
      <div class="rq-rew-grid">${cells}</div>
      <p class="rq-note">シーズンが終わったときにそのランク以上か、そのランク以上で${REWARD_LADDERS}回ラダーに参加すると、そのランクのアイコンがもらえます（シーズンごとに少しずつ模様が変わります）。Ephemeral は合計${EPH_REWARD_LADDERS}回か、シーズンが終わったときに Ephemeral</p>
    </section>`;
}

function rulesHtml(): string {
  const s = rankNow()?.season;
  return `
    <section class="sns-card rq-rules">
      <div class="ev-card-head"><span>ランクのしくみ</span></div>
      <div class="rq-tiers">
        <div class="rq-tier rq-c-ephemeral">${rankIcon(EPHEMERAL.id, { season: s?.id, px: 40 })}<b>${EPHEMERAL.name}</b><small>Astral の1位だけ</small></div>
        ${RANKS.map((r) => `<div class="rq-tier rq-c-${r.id}">${rankIcon(r.id, { px: 40 })}<b>${esc(r.name)}</b><small>${r.keep ? `残留 ${hours(r.keep)}` : 'はじめのランク'}</small></div>`)
          .reverse()
          .join('')}
      </div>
      <ul class="rq-how">
        <li>シーズンを3日ずつの「ラダー」に分けます（朝4時で区切り）。シーズンのはじめは全員ブロンズ</li>
        <li>同じランクの人どうしで、ラダーの3日の勉強時間を比べます（1日${DAY_CAP / HOUR}時間まで・手入力も入ります）</li>
        <li>上位30%で、上のランクの残留ライン以上なら昇格。下位30%か、残留ラインに届かなければ降格</li>
        <li>ラダーのあいだに1回も記録しなかったら、1つ下がります</li>
        <li>結果はラダーが終わって3時間後（朝7時ごろ）。それまでほかの人の時間は見えません</li>
      </ul>
    </section>`;
}

let view: HTMLElement | null = null;

function repaint(): void {
  if (!view?.classList.contains('active')) return;
  const y = view.scrollTop;
  view.innerHTML = `<h1>ランク</h1>${heroHtml()}${meHtml()}${resultHtml()}${rewardsHtml()}${rulesHtml()}`;
  view.scrollTop = y;
}

export function initRankPage(el: HTMLElement, openLogin: () => void): void {
  view = el;
  el.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-rq-login]')) openLogin();
    if (t.closest('[data-rq-replay]')) {
      const r = lastResult();
      if (r) playRankReveal(r);
    }
  });
  const onShow = () => {
    repaint();
    void syncRank(true).then(() => {
      repaint();
      const r = unseenResult();
      if (r && el.classList.contains('active')) {
        markResultSeen();
        playRankReveal(r);
        document.dispatchEvent(new CustomEvent(RANK_CHANGE));
      }
    });
  };
  document.addEventListener(RANK_SHOW, onShow);
  document.addEventListener(RANK_CHANGE, repaint);
  document.addEventListener(RANK_REWARD, (e) => {
    const ids = (e as CustomEvent<string[]>).detail ?? [];
    const best = ids[ids.length - 1];
    if (best) toast(`ランクの報酬：「${best === EPHEMERAL.id ? EPHEMERAL.name : RANKS.find((r) => r.id === best)?.name}」のアイコンを手に入れました`);
    repaint();
  });
  // 残り時間の表示を1分ごとに
  setInterval(repaint, 60_000);
  el.innerHTML = '<h1>ランク</h1>';
}

// ---- 結果発表（全画面） ----
// 流れ（style.css の .rank-reveal と合わせる）：0.2 見出し → 0.8 順位 → 1.4 前のランクのアイコン → 2.4 変わる（光る）→ 2.8 ことば → 3.2 名前 → 3.9 タップで閉じる

export function playRankReveal(r: RankResult): void {
  document.querySelector('.rank-reveal')?.remove();
  const to = nextTier(r.t, r.j.outcome);
  const oldId = rankIdOf(r.t, r.e);
  const newId = rankIdOf(to, r.j.eph);
  const kind = r.j.eph ? 'eph' : r.j.outcome;
  const word = r.j.eph ? 'Ephemeral' : r.j.outcome === 'up' ? '昇格！' : r.j.outcome === 'down' ? '降格' : r.j.outcome === 'absent' ? '不参加' : '残留';
  const sub = r.j.eph ? 'Astral の1位。次のラダーのあいだ、世界で1人だけ' : r.j.outcome === 'absent' ? 'このラダーでは記録がありませんでした' : `${RANKS[to].name}`;
  const root = html(`
    <div class="rank-reveal rr-${kind}" role="dialog" aria-modal="true" aria-label="ラダー ${ladderNo(r.season, r.k)} の結果">
      <div class="rr-title">ラダー ${ladderNo(r.season, r.k)} の結果</div>
      <div class="rr-place">${r.j.place ? `<b>${r.j.place}</b>位<small>/ ${r.j.n}人</small>` : '<small>記録なし</small>'}</div>
      <div class="rr-stage">
        <div class="rr-ring"></div>
        <div class="rr-old">${rankIcon(oldId, { season: r.season, px: 150 })}</div>
        <div class="rr-new">${rankIcon(newId, { season: r.season, px: 150 })}</div>
        <div class="rr-flash"></div>
      </div>
      <div class="rr-word">${esc(word)}</div>
      <div class="rr-name">${esc(sub)}</div>
      <div class="rr-tap">タップで閉じる</div>
    </div>`);
  document.getElementById('app')!.append(root);
  const sc = sfx.rankResult(kind);
  root.addEventListener('click', () => {
    sc?.stop();
    root.classList.add('out');
    setTimeout(() => root.remove(), 280);
  });
}
