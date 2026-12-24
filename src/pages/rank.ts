// ランクのタブ（2026-12-15、ユーザーの指示で下のメニューのストアと入れ替え。ストアは ≡ のメニューから）。
// 2026-12-15 夕方（ユーザーの指摘「UI みづらい、もっと項目に分けて図とかグラフとか使って」）：
//   上に今のランク（小さめ）、その下を「ラダー｜結果｜報酬｜しくみ」の4つに分けた。文章をなるべく図にする
//   - ラダー：残り時間の帯（3日と今の位置・結果の時刻）、自分の時間のゲージ（残留・昇格の線）、日ごとの棒（10時間の線）、
//     参加者の分け方（上位30%▲・下位30%▼のマス）
//   - 結果：ランクの変化・順位、全員の棒、全員の表（昇格ライン・降格ラインの区切り）
//   - 報酬：アイコンと、もらうまでの点（●●○）、もらい方の図
//   - しくみ：ランクのはしご（残留ラインの棒グラフ）、1回のラダーの流れ、昇格・残留・降格の分け方
// 結果が出て、はじめてこのタブを開いたときに結果発表（全画面）。計算は src/rank.ts、流れは src/rankflow.ts

import { api } from '../cloud/api';
import { hasEntry } from '../gumi';
import {
  DAY_CAP,
  DOWN_RATE,
  EPHEMERAL,
  EPH_MIN,
  EPH_REWARD_LADDERS,
  RANKS,
  REWARD_LADDERS,
  SETTLE_MS,
  TOP_TIER,
  UP_RATE,
  downCount,
  upHasLine,
  isPreseason,
  judge,
  ladderDays,
  ladderNo,
  ladderTotal,
  ladders,
  firstLadder,
  statusAt,
  leftText,
  nextTier,
  rankIdOf,
  rankName,
  rewardKey,
  seasonRewards,
  upCount,
  type Outcome,
} from '../rank';
import { rankIcon } from '../rank-icons';
import { RANK_CHANGE, RANK_REWARD, lastResult, markResultSeen, rankNow, seasonRecs, syncRank, unseenResult, type RankNow, type RankResult } from '../rankflow';
import { md } from '../seasons';
import * as sfx from '../sfx';
import { getSessions } from '../store';
import { tagsHtml } from '../tags';
import { HOUR, fmtHM } from '../time';
import { esc, html } from '../ui/dom';
import { toast } from '../ui/toast';
import { avatar } from './group/ui';
import type { RankEntrant } from '../cloud/rank';
import { openRankGuide, rankGuideSeen } from './rank-guide';

export const RANK_SHOW = 'rank:show';

type Tab = 'ladder' | 'result' | 'reward' | 'how';
const TABS: [Tab, string][] = [
  ['ladder', 'ラダー'],
  ['result', '結果'],
  ['reward', '報酬'],
  ['how', 'しくみ'],
];
let tab: Tab = 'ladder';

const entrants = new Map<string, { list: RankEntrant[] | null; at: number }>();

const clock = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const hShort = (ms: number): string => `${Math.round((ms / HOUR) * 10) / 10}h`;
const rankDayOf = (ts: number): string => new Date(ts + 5 * HOUR).toISOString().slice(0, 10);
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const dow = (day: string): string => WEEK[new Date(`${day}T12:00:00`).getDay()];
const pct = (v: number, max: number): number => Math.max(0, Math.min(100, (v / Math.max(1, max)) * 100));

const OUTCOME: Record<Outcome, string> = { up: '昇格', stay: '残留', down: '降格', absent: '不参加' };

// ---- 上：今のランク ----

/** 今のランク（id）。背景の色にも使う */
function currentId(rn: RankNow | null): string {
  if (!rn) return 'bronze';
  const prev = rn.recs[rn.ladder.k - 1];
  return rankIdOf(rn.status?.t ?? prev?.t ?? 0, rn.status?.e ?? false);
}

function heroHtml(rn: RankNow | null): string {
  if (!rn) return `<div class="rq-hero"><div class="rq-tiername">ランクは終了しました</div></div>`;
  const { season: s, ladder: l, status } = rn;
  const prev = rn.recs[l.k - 1];
  const t = status?.t ?? prev?.t ?? 0;
  const e = status?.e ?? false;
  const id = rankIdOf(t, e);
  return `
    <div class="rq-hero">
      <div class="rq-big">${rankIcon(id, { season: s.id, px: 112 })}</div>
      <div class="rq-tiername">${esc(rankName(t, e))}</div>
      <div class="rq-ribbon"><span>${esc(s.short)}${isPreseason(s) ? '・プレシーズン' : ''}</span><b>${rn.over ? (rn.over.out ? '最終ランク' : '最後の結果を集計中') : e ? 'Astral の1位' : `ラダー ${ladderNo(s.id, l.k)} / ${ladderTotal(s)}`}</b></div>
    </div>`;
}

// ---- ラダー ----

/** 残り時間の帯：3日のマスと今の位置、終わり・結果の時刻 */
function timelineHtml(rn: RankNow): string {
  const { ladder: l } = rn;
  const now = Date.now();
  const days = ladderDays(l, []);
  const p = pct(now - l.start, l.end - l.start);
  return `
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>残り</span><b class="rq-left">${leftText(l.end - now)}</b></div>
      <div class="rq-tl">
        <div class="rq-tl-bar">
          <i class="rq-tl-fill" style="width:${p}%"></i>
          ${days.map((_, i) => (i ? `<i class="rq-tl-tick" style="left:${(i / days.length) * 100}%"></i>` : '')).join('')}
          <i class="rq-tl-now" style="left:${p}%"><em>今</em></i>
        </div>
        <div class="rq-tl-days">
          ${days.map((d, i) => `<span class="${now >= l.start + (i + 1) * 86400000 ? 'done' : now >= l.start + i * 86400000 ? 'cur' : ''}"><b>${md(d.day)}</b><small>${dow(d.day)}</small></span>`).join('')}
        </div>
        <div class="rq-tl-ends">
          <span>${md(rankDayOf(l.start))} 4:00 スタート</span>
          <span class="rq-tl-res">結果 ${clock(l.end + SETTLE_MS)}</span>
        </div>
      </div>
    </section>`;
}

/** 自分の時間のゲージ：今の時間と、残留ライン・昇格ラインの線 */
function gaugeHtml(rn: RankNow): string {
  const { status, ms } = rn;
  const t = status!.t;
  const keep = RANKS[t].keep;
  const next = RANKS[t + 1];
  const goal = next ? next.keep : keep;
  const max = Math.max((upHasLine(t) ? goal : keep) * 1.25, ms * 1.08, 3 * HOUR);
  const line = upHasLine(t);
  const marks = [
    ...(t > 0 ? [{ v: keep, label: '残留', cls: 'keep' }] : []),
    ...(next && line ? [{ v: next.keep, label: '昇格', cls: 'up' }] : []),
  ];
  const top = `上位${Math.round(UP_RATE * 100)}%`;
  const state = !next
    ? ms >= keep
      ? { cls: 'up', text: '残留ライン達成。Astral の1位なら Ephemeral' }
      : { cls: 'down', text: `残留ラインまで あと${fmtHM(keep - ms)}` }
    : line
      ? ms >= next.keep
        ? { cls: 'up', text: `昇格ライン達成。あとは${top}に入れば${next.name}へ` }
        : { cls: t > 0 && ms < keep ? 'down' : 'mid', text: `昇格ラインまで あと${fmtHM(next.keep - ms)}` }
      : ms >= keep
        ? { cls: 'up', text: `残留ライン達成。あとは順位だけ：${top}なら${next.name}へ` }
        : { cls: 'down', text: `残留ラインまで あと${fmtHM(keep - ms)}（届かないと、順位が上でも降格）` };
  const warn = next && line && t > 0 && ms < keep ? `<div class="rq-gauge-warn">残留ラインまで あと${fmtHM(keep - ms)}（届かないと降格）</div>` : '';
  return `
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>このラダーの自分</span><span class="head-note">1日${DAY_CAP / HOUR}時間まで</span></div>
      <div class="rq-ms">${fmtHM(ms)}</div>
      <div class="rq-gauge">
        <i class="rq-gauge-fill rq-st-${state.cls}" style="width:${pct(ms, max)}%"></i>
        ${marks.map((m) => `<span class="rq-mark rq-mark-${m.cls}${ms >= m.v ? ' ok' : ''}" style="left:${pct(m.v, max)}%"><b>${m.label}</b><small>${hShort(m.v)}</small></span>`).join('')}
      </div>
      <div class="rq-state rq-st-${state.cls}">${esc(state.text)}</div>
      ${warn}
    </section>`;
}

/** 日ごとの棒：数える分（10時間まで）と、はみ出した分 */
function daysHtml(rn: RankNow): string {
  const days = ladderDays(rn.ladder, getSessions());
  const today = rankDayOf(Date.now());
  const max = Math.max(DAY_CAP, ...days.map((d) => d.raw));
  const capY = pct(DAY_CAP, max);
  return `
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>日ごと</span><span class="head-note">点線＝1日${DAY_CAP / HOUR}時間（ここまで数える）</span></div>
      <div class="rq-days" style="--cap:${capY}%">
        ${days
          .map(
            (d) => `
          <div class="rq-day${d.day === today ? ' today' : ''}${d.day > today ? ' future' : ''}">
            <div class="rq-day-bar">
              <i class="rq-cap"></i>
              ${d.raw > d.ms ? `<i class="rq-day-over" style="height:${pct(d.raw, max)}%"></i>` : ''}
              <i class="rq-day-fill" style="height:${pct(d.ms, max)}%"></i>
            </div>
            <b>${d.ms ? fmtHM(d.ms) : '—'}</b>
            <small>${md(d.day)}（${dow(d.day)}）</small>
          </div>`,
          )
          .join('')}
      </div>
    </section>`;
}

/** 参加者の分け方：上位30%▲・下位30%▼のマス（自分の順位は結果まで秘密） */
function bracketHtml(rn: RankNow): string {
  const { ladder: l, status } = rn;
  const t = status!.t;
  const key = `${l.id}|${t}`;
  const c = entrants.get(key);
  if (!c || Date.now() - c.at > 60_000) {
    entrants.set(key, { list: c?.list ?? null, at: Date.now() });
    void api
      .rankEntrants(l.id, RANKS[t].id)
      .then((list) => {
        entrants.set(key, { list, at: Date.now() });
        repaint();
      })
      .catch(() => undefined);
  }
  const people = entrants.get(key)?.list ?? null;
  if (!people) return `<section class="sns-card rq-card"><div class="rq-card-head"><span>${esc(RANKS[t].name)}の参加者</span></div><p class="rq-note">読み込んでいます…</p></section>`;
  const n = people.length;
  const up = t < TOP_TIER ? upCount(n) : 0;
  const down = t > 0 ? downCount(n) : 0;
  const eph = t === TOP_TIER && n >= EPH_MIN;
  const cells = Array.from({ length: Math.min(n, 40) }, (_, i) => {
    const cls = eph && i === 0 ? 'eph' : i < up ? 'up' : i >= n - down ? 'down' : 'mid';
    return `<i class="rq-cell rq-cell-${cls}"></i>`;
  }).join('');
  return `
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>${esc(RANKS[t].name)}の参加者</span><b class="rq-left">${n}人</b></div>
      ${n ? `<div class="rq-cells">${cells}</div>` : '<p class="rq-note">まだだれもいません。勉強して記録すると、自動で参加します</p>'}
      ${
        n
          ? `<div class="rq-legend">
        ${up ? `<span><i class="rq-cell rq-cell-up"></i>上位${up}人 昇格</span>` : ''}
        ${eph ? `<span><i class="rq-cell rq-cell-eph"></i>1位 Ephemeral</span>` : ''}
        <span><i class="rq-cell rq-cell-mid"></i>残留</span>
        ${down ? `<span><i class="rq-cell rq-cell-down"></i>下位${down}人 降格</span>` : ''}
      </div>`
          : ''
      }
      ${n ? `<div class="rq-roster">${peopleHtml(people)}</div>` : ''}
      <p class="rq-note">🔒 ほかの人の時間と自分の順位は、結果が出るまでわかりません（並びは名前の順）</p>
    </section>`;
}

/** 参加している人の一覧（時間は出さない。名前の順、名前を出していない人は最後に「ひみつの参加者」） */
function peopleHtml(list: RankEntrant[]): string {
  const uid = api.user()?.uid;
  const named = list.filter((x) => x.name).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'ja'));
  const anon = list.filter((x) => !x.name);
  return [...named, ...anon]
    .map(
      (x) => `
      <div class="rq-person${x.uid === uid ? ' me' : ''}">
        ${x.name && x.icon ? avatar(x.icon, 30) : '<span class="av anon" style="--s:30px" aria-hidden="true"><span>？</span></span>'}
        <span class="rk-name">${x.name ? esc(x.name) : x.uid === uid ? 'あなた' : 'ひみつの参加者'}${x.tag ? tagsHtml(x.uid, x.tag) : ''}${x.uid === uid && x.name ? '<small>あなた</small>' : ''}</span>
      </div>`,
    )
    .join('');
}

/** シーズン全体のカレンダー（2026-12-15、ユーザーの希望「簡素でよいので」。同じ日の夜に「結果」のタブへ移した）：ラダーを日付の順に並べて、
 *  終わったものはそのときのランクと結果、今のものは印、これからのものは日付だけ */
function seasonCalHtml(rn: RankNow): string {
  const s = rn.season;
  const now = Date.now();
  const ls = ladders(s).filter((l) => l.k >= firstLadder(s));
  const cells = ls
    .map((l) => {
      const rec = rn.recs[l.k];
      const cur = l.start <= now && now < l.end;
      const done = now >= l.end;
      const days = Math.round((l.end - l.start) / 86400000);
      const range = `${md(rankDayOf(l.start))}〜${md(rankDayOf(l.end - 1))}`;
      const st = statusAt(s, rn.recs, l.k);
      const icon = (done || cur) && st ? rankIcon(rankIdOf(st.t, st.e), { season: s.id, px: 26 }) : '<span class="rq-cal-dot"></span>';
      const mark = rec?.o ? { up: '▲', stay: '＝', down: '▼', absent: '💤' }[rec.o] : done ? '…' : '';
      return `<div class="rq-cal-cell${cur ? ' cur' : ''}${done ? ' done' : ''}${rec?.o ? ` rqr-${rec.ne ? 'eph' : rec.o}` : ''}">
        <small>${ladderNo(s.id, l.k)}</small>${icon}<b>${range}</b>${days !== 3 ? `<em>${days}日</em>` : ''}<span class="rq-cal-mark">${cur ? '今' : mark}</span>
      </div>`;
    })
    .join('');
  return `
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>シーズンのカレンダー</span><span class="head-note">${esc(s.short)}：${md(s.start)}〜${md(s.end)}</span></div>
      <div class="rq-cal">${cells}</div>
      <p class="rq-note">▲ 昇格・＝ 残留・▼ 降格・💤 不参加・… 集計中。これが最後のシーズンです。ランクのタブは 12/31 で閉じます</p>
    </section>`;
}

function ladderTab(rn: RankNow | null): string {
  if (!rn) return '';
  if (rn.over) {
    return `<section class="sns-card rq-card rq-wait"><div class="rq-wait-icon">🏁</div><b>ラダーは全部終わりました</b><span>${
      rn.over.out ? '最後の結果は「結果」から見られます' : `最後の結果は ${clock(rn.ladder.end + SETTLE_MS)}ごろに出ます`
    }。ランクのタブは 12/31 で閉じます</span></section>`;
  }
  if (!api.user()) {
    return `${timelineHtml(rn)}<section class="sns-card rq-card"><p class="sns-lead">ログインすると、ランクに参加できます</p><button type="button" class="btn primary" data-rq-login>ログイン・新しく登録</button></section>`;
  }
  if (!rn.status) {
    const prev = ladders(rn.season)[rn.ladder.k - 1] ?? null;
    const at = prev ? prev.end + SETTLE_MS : Date.now();
    return `${timelineHtml(rn)}
      <section class="sns-card rq-card rq-wait">
        <div class="rq-wait-icon">⏳</div>
        <b>前のラダーを集計中</b>
        <span>${clock(at)}ごろに結果が出たら、このラダーのランクが決まります</span>
        <small>今の勉強時間：${fmtHM(rn.ms)}（そのまま数えます）</small>
      </section>
      ${daysHtml(rn)}`;
  }
  return `${timelineHtml(rn)}${gaugeHtml(rn)}${daysHtml(rn)}${bracketHtml(rn)}`;
}

// ---- 結果 ----

function resultTab(rn: RankNow | null): string {
  const r = lastResult();
  if (!r || !api.user()) {
    const l = rn?.ladder;
    return `<section class="sns-card rq-card rq-wait"><div class="rq-wait-icon">🏁</div><b>まだ結果はありません</b><span>${l ? `このラダーの結果は ${clock(l.end + SETTLE_MS)}ごろ` : ''}</span></section>${rn ? seasonCalHtml(rn) : ''}`;
  }
  const to = nextTier(r.t, r.j.outcome);
  const kind = r.j.eph ? 'eph' : r.j.outcome;
  const fromId = rankIdOf(r.t, r.e);
  const toId = rankIdOf(to, r.j.eph);
  const uid = api.user()?.uid;
  const oc = r.list.map((x) => judge(r.t, x.uid, r.list).outcome);
  // 表：昇格ライン・降格ラインで区切る
  let prevMs = Infinity;
  let place = 0;
  let rows = '';
  let shownDown = false;
  r.list.forEach((x, i) => {
    if (x.ms < prevMs) place = i + 1;
    prevMs = x.ms;
    const o = oc[i];
    if (i > 0 && oc[i - 1] === 'up' && o !== 'up') rows += '<div class="rq-divider up"><span>▲ ここまで昇格</span></div>';
    if (o === 'down' && !shownDown) {
      rows += '<div class="rq-divider down"><span>▼ ここから降格</span></div>';
      shownDown = true;
    }
    const mine = x.uid === uid;
    rows += `
      <div class="rk-row rqr-${o}${mine ? ' me' : ''}">
        <span class="rk-no">${place}</span>
        ${x.name && x.icon ? avatar(x.icon, 28) : '<span class="av anon" style="--s:28px" aria-hidden="true"><span>？</span></span>'}
        <span class="rk-name">${x.name ? esc(x.name) : mine ? 'あなた' : 'ひみつの参加者'}${x.tag ? tagsHtml(x.uid, x.tag) : ''}${mine && x.name ? '<small>あなた</small>' : ''}</span>
        <span class="rk-ms">${esc(fmtHM(x.ms))}</span>
      </div>`;
  });
  const max = Math.max(1, ...r.list.map((x) => x.ms));
  const mine = r.list.find((x) => x.uid === uid);
  return `
    <section class="sns-card rq-card rq-res-sum rqr-${kind}">
      <div class="rq-card-head"><span>ラダー ${ladderNo(r.season, r.k)} の結果</span><button type="button" class="rq-replay" data-rq-replay>結果発表 ›</button></div>
      <div class="rq-change">
        <div>${rankIcon(fromId, { season: r.season, px: 64 })}<small>${esc(rankName(r.t, r.e))}</small></div>
        <span class="rq-arrow">${kind === 'up' || kind === 'eph' ? '▲' : kind === 'stay' ? '＝' : '▼'}</span>
        <div>${rankIcon(toId, { season: r.season, px: 64 })}<small>${esc(rankName(to, r.j.eph))}</small></div>
      </div>
      <div class="rq-res-stats">
        <div><b>${r.j.place || '—'}</b><small>位 / ${r.j.n}人</small></div>
        <div><b>${mine ? hShort(mine.ms) : '0h'}</b><small>勉強時間</small></div>
        <div><b class="rq-oc">${r.j.eph ? 'Ephemeral' : OUTCOME[r.j.outcome]}</b><small>結果</small></div>
      </div>
      ${
        r.list.length
          ? `<div class="rq-res-bars" aria-hidden="true">${r.list
              .slice(0, 16)
              .map((x, i) => `<i class="rqr-${oc[i]}${x.uid === uid ? ' me' : ''}" style="height:${Math.max(4, pct(x.ms, max))}%"></i>`)
              .join('')}</div><div class="rq-res-bars-note">順位ごとの勉強時間（白い枠があなた）</div>`
          : ''
      }
    </section>
    ${rn ? seasonCalHtml(rn) : ''}
    ${r.list.length ? `<section class="sns-card rq-card"><div class="rq-card-head"><span>${esc(rankName(r.t, r.e))}の全員</span><span class="head-note">${r.list.length}人</span></div><div class="rq-list">${rows}</div></section>` : ''}`;
}

// ---- 報酬 ----

function rewardTab(rn: RankNow | null): string {
  if (!rn) return '';
  const s = rn.season;
  const pre = isPreseason(s);
  const r = seasonRewards(s, seasonRecs(s), false);
  const ids = [...RANKS.map((x) => x.id), EPHEMERAL.id];
  const cells = ids
    .map((id, i) => {
      const own = !pre && hasEntry(rewardKey(s.id, id));
      const isEph = id === EPHEMERAL.id;
      const need = isEph ? EPH_REWARD_LADDERS : REWARD_LADDERS;
      const have = Math.min(isEph ? r.ephCount : r.counts[i], need);
      const dots = Array.from({ length: need }, (_, k) => `<i${k < have || own ? ' class="on"' : ''}></i>`).join('');
      return `<div class="rq-rew${own ? ' own' : ''}">${rankIcon(id, { season: s.id, px: 56 })}<b>${esc(isEph ? EPHEMERAL.name : RANKS[i].name)}</b><span class="rq-dots${isEph ? ' many' : ''}">${dots}</span></div>`;
    })
    .join('');
  return `
    ${pre ? `<section class="sns-card rq-card rq-wait"><div class="rq-wait-icon">🧪</div><b>今はプレシーズン（報酬なし）</b><span>12/22 からの本番（C1S2）で、アイコンがもらえます</span></section>` : ''}
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>${esc(s.short)} のアイコン</span><span class="head-note">● ＝そのランク以上で参加した回数</span></div>
      <div class="rq-rew-grid">${cells}</div>
    </section>
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>もらい方</span></div>
      <div class="rq-or">
        <div class="rq-or-box"><b>${REWARD_LADDERS}回</b><span>そのランク以上で<br>ラダーに参加</span></div>
        <span class="rq-or-mid">または</span>
        <div class="rq-or-box"><b>🏁</b><span>シーズン終了時に<br>そのランク以上</span></div>
      </div>
      <div class="rq-or eph">
        <div class="rq-or-box"><b>${EPH_REWARD_LADDERS}回</b><span>Ephemeral に<br>なった（合計）</span></div>
        <span class="rq-or-mid">または</span>
        <div class="rq-or-box"><b>🏁</b><span>シーズン終了時に<br>Ephemeral</span></div>
      </div>
      <p class="rq-note">上のランクのアイコンをもらうと、下のランクのぶんももらえます。シーズンごとに模様が少しずつ変わります</p>
    </section>`;
}

// ---- しくみ ----

function howTab(rn: RankNow | null): string {
  const sid = rn?.season.id;
  const maxKeep = RANKS[TOP_TIER].keep;
  const ladderRows = [
    `<div class="rq-rung rq-c-ephemeral">${rankIcon(EPHEMERAL.id, { season: sid, px: 40 })}<b>${EPHEMERAL.name}</b><span class="rq-rung-note">Astral の1位（${EPH_MIN}人以上のとき）</span></div>`,
    ...RANKS.map(
      (r) => `
      <div class="rq-rung rq-c-${r.id}">${rankIcon(r.id, { px: 40 })}<b>${esc(r.name)}</b>
        ${r.keep ? `<span class="rq-rung-bar"><i style="width:${pct(r.keep, maxKeep)}%"></i><small>${hShort(r.keep)}</small></span>` : '<span class="rq-rung-note">はじめのランク</span>'}
      </div>`,
    ).reverse(),
  ].join('');
  return `
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>ランクのはしご</span><span class="head-note">棒＝残留ライン（3日で）</span></div>
      <div class="rq-rungs">${ladderRows}</div>
    </section>
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>1回のラダー</span></div>
      <div class="rq-flow">
        <div><b>📚</b><span>3日間<br>勉強する</span></div>
        <i>›</i>
        <div><b>⚖️</b><span>同じランクの<br>人と比べる</span></div>
        <i>›</i>
        <div><b>🏁</b><span>3時間後に<br>結果発表</span></div>
      </div>
      <div class="rq-chips">
        <span>朝4時で区切り</span><span>1日${DAY_CAP / HOUR}時間まで</span><span>手入力も入る</span><span>終わるまで時間は秘密</span>
      </div>
    </section>
    <section class="sns-card rq-card">
      <div class="rq-card-head"><span>昇格・残留・降格</span></div>
      <div class="rq-split-bar"><i class="up" style="flex:${UP_RATE}">上位${Math.round(UP_RATE * 100)}%</i><i class="mid" style="flex:${1 - UP_RATE - DOWN_RATE}">残留</i><i class="down" style="flex:${DOWN_RATE}">下位${Math.round(DOWN_RATE * 100)}%</i></div>
      <div class="rq-split-rows">
        <div class="up"><b>▲ 昇格</b><span>上位${Math.round(UP_RATE * 100)}%（シルバー・ゴールドへは上のランクの残留ラインも。プラチナから上は順位だけ）</span></div>
        <div class="mid"><b>＝ 残留</b><span>それ以外</span></div>
        <div class="down"><b>▼ 降格</b><span>下位${Math.round(DOWN_RATE * 100)}%、または残留ライン未満</span></div>
        <div class="absent"><b>💤 不参加</b><span>3日で1回も記録なし → 1つ下がる</span></div>
      </div>
    </section>`;
}

// ---- 全体 ----
// 2026-12-15 夕方（ユーザーの希望）：ランクだけ背景を空の景色に（VALORANT のロビーのような雰囲気。絵はユーザーが持ってきたオリジナル）、
// カードは景色が透ける暗いガラス。4つの項目は左右にスワイプ（store と同じ scroll-snap）、上のバーは下線のタブ（下線が指について動く）

let view: HTMLElement | null = null;
let pager: HTMLElement | null = null;
let shownId = '';

/** 背景の絵（2026-12-15、ユーザーが持ってきたオリジナルの背景。public/rank-bg/lobby.webp）。
 *  縦の画面では横の真ん中（浮かぶ城と光る門）を見せる。下は文字が読めるように暗く。光の粒が昇る */
const SCENE = `
  <div class="rq-photo" style="background-image:url('${import.meta.env.BASE_URL}rank-bg/lobby.webp')"></div>
  <div class="rq-shade"></div>
  <div class="rq-motes">${Array.from({ length: 14 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(i * 0.9) % 7}s;--s:${6 + (i % 5) * 1.4}s"></i>`).join('')}</div>`;

const pageIndex = (t: Tab) => TABS.findIndex(([k]) => k === t);
const pageOf = (t: Tab) => pager?.querySelector<HTMLElement>(`[data-rq-page="${t}"]`) ?? null;

let heroH = 0;
let shift = 0;
/** 今のページのスクロールに合わせて、上の部分を上に流す（アイコンと名前の高さまで） */
function collapse(): void {
  const pg = pageOf(tab);
  if (!view || !pg) return;
  const v = Math.max(0, Math.min(heroH, pg.scrollTop));
  if (v === shift) return;
  shift = v;
  view.style.setProperty('--rq-shift', `${v}px`);
  view.style.setProperty('--rq-fade', String(heroH ? 1 - v / heroH : 1));
}

function goTab(t: Tab, smooth = true): void {
  tab = t;
  if (!pager) return;
  pager.scrollTo({ left: pager.clientWidth * pageIndex(t), behavior: smooth ? 'smooth' : 'instant' });
  markTabs();
}

function markTabs(): void {
  view?.querySelectorAll<HTMLElement>('[data-rq-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.rqTab === tab)));
}

/** 下線を、ページの位置（0〜3、途中の値も）に合わせて動かす */
function moveInd(): void {
  if (!pager || !view) return;
  const x = pager.scrollLeft / Math.max(1, pager.clientWidth);
  view.querySelector<HTMLElement>('.rq-ind')!.style.transform = `translateX(${x * 100}%)`;
}

function repaint(): void {
  if (!view?.classList.contains('active') || !pager) return;
  const rn = rankNow();
  const id = currentId(rn);
  if (id !== shownId) {
    view.classList.remove(...[...view.classList].filter((c) => c.startsWith('rq-c-')));
    view.classList.add(`rq-c-${id}`);
    shownId = id;
  }
  view.querySelector<HTMLElement>('.rq-hero-slot')!.innerHTML = heroHtml(rn);
  const dot = !!unseenResult();
  view.querySelector<HTMLElement>('[data-rq-tab="result"] .box-dot')?.toggleAttribute('hidden', !dot);
  const bodies: Record<Tab, () => string> = { ladder: () => ladderTab(rn), result: () => resultTab(rn), reward: () => rewardTab(rn), how: () => howTab(rn) };
  pager.querySelectorAll<HTMLElement>('[data-rq-page]').forEach((pg) => {
    const y = pg.scrollTop;
    pg.innerHTML = bodies[pg.dataset.rqPage as Tab]();
    pg.scrollTop = y;
  });
}

export function initRankPage(el: HTMLElement, openLogin: () => void): void {
  view = el;
  el.innerHTML = `
    <div class="rq-bg" aria-hidden="true">${SCENE}</div>
    <button type="button" class="rq-help" data-rq-help aria-label="ランクの使い方">?</button>
    <div class="rq-headwrap">
      <div class="rq-hero-slot"></div>
      <div class="rq-tabs" role="tablist" aria-label="ランクの項目">
        ${TABS.map(([k, n]) => `<button type="button" role="tab" data-rq-tab="${k}" aria-selected="${k === tab}">${n}${k === 'result' ? '<i class="box-dot" hidden aria-hidden="true"></i>' : ''}</button>`).join('')}
        <i class="rq-ind" aria-hidden="true"></i>
      </div>
    </div>
    <div class="rq-pager">
      ${TABS.map(([k, n]) => `<section class="rq-page" data-rq-page="${k}" aria-label="${n}"></section>`).join('')}
    </div>`;
  pager = el.querySelector<HTMLElement>('.rq-pager')!;
  // 下にスクロールしたら、上の部分（アイコン・名前）が上に流れて、タブだけ上に残る（2026-12-15、ユーザーの希望）
  const slot = el.querySelector<HTMLElement>('.rq-hero-slot')!;
  const head = el.querySelector<HTMLElement>('.rq-headwrap')!;
  const measure = () => {
    heroH = slot.offsetHeight;
    el.style.setProperty('--rq-head', `${head.offsetHeight}px`);
    collapse();
  };
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(head);
  pager.addEventListener('scroll', collapse, { passive: true, capture: true });
  pager.addEventListener(
    'scroll',
    () => {
      moveInd();
      const i = Math.round(pager!.scrollLeft / Math.max(1, pager!.clientWidth));
      const t = TABS[i]?.[0];
      if (t && t !== tab) {
        // 次のページも、上の部分が同じだけ流れた位置から（がくっと動かないように）
        const pg = pageOf(t);
        if (pg && pg.scrollTop < shift) pg.scrollTop = shift;
        tab = t;
        markTabs();
        collapse();
      }
    },
    { passive: true },
  );
  el.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-rq-login]')) openLogin();
    if (t.closest('[data-rq-help]')) openRankGuide();
    const tb = t.closest<HTMLElement>('[data-rq-tab]');
    if (tb) goTab(tb.dataset.rqTab as Tab);
    if (t.closest('[data-rq-replay]')) {
      const r = lastResult();
      if (r) playRankReveal(r);
    }
  });
  const reveal = () => {
    const r = unseenResult();
    if (r && el.classList.contains('active') && !document.querySelector('.rank-guide')) {
      markResultSeen();
      goTab('result', false);
      playRankReveal(r);
      document.dispatchEvent(new CustomEvent(RANK_CHANGE));
    }
  };
  const onShow = () => {
    repaint();
    goTab(tab, false);
    moveInd();
    measure();
    // はじめて開いたときは使い方のスライド（結果発表は閉じたあと）
    if (!rankGuideSeen()) openRankGuide(() => setTimeout(reveal, 300));
    void syncRank(true).then(() => {
      repaint();
      reveal();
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
  window.addEventListener('resize', () => {
    if (el.classList.contains('active')) goTab(tab, false);
  });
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
    repaint();
  });
}
