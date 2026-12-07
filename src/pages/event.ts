// ホーム（下のメニューの4つ目。中の名前は event のまま）。
// ウィジェットを並べる：ログインボーナス・今日のやること・今日の勉強・今日のクエスト・シーズン・今週の目標・お知らせ。
// 「編集」で並べ替えと、出す・出さないを決める（settings.homeOrder・homeHidden）。
// シーズンの箱を押すと、報酬・貢献度ランキング・期間限定ガチャ・シーズンの説明が開く。今週の箱を押すと、今週の目標と日曜ボーナスが開く。

import { FES_OPEN, bindFesLateReward, fesLateRewardHtml, hasFesPage, mountFes, refreshFes } from './fes';
import { api } from '../cloud/api';
import { JOIN_MS, cachedTotal, claimTiers, liveSeasons, loadTotal, mySeasonMs, tiers, type TierState } from '../events';
import { TOP_RANK, daysLeftIn, md, type Season } from '../seasons';
import { emblemSvg, introUnseen, playSeasonIntro } from './season-intro';
import { dateKey } from '../cloud/model';
import { GUMI_CHANGE, STUDY_BLOCK, balance, STUDY_BONUS, fmtGumi, nextStudyBonusIn } from '../gumi';
import { NEWS, isNewNews, markNewsSeen } from '../news';
import { SUNDAY_BONUS, claimQuest, claimSunday, dailyAllClear, dailyQuests, sundayBonus, weekInfo, weeklyQuests, type Quest } from '../quests';
import { getSessions, saveSettings, settings } from '../store';
import { summarize } from '../summary';
import { PLANS_CHANGE, dayPlans, leftovers, todayKey } from '../planbook';
import { bindPlanRows, planRow } from './calendar';
import { openCalendarAt } from './stats';
import { SHOW_VIEW } from './group';
import { HANDLE, bindDrag } from '../ui/drag';
import { html } from '../ui/dom';
import type { RankEntry } from '../cloud/events';
import { tagById, tagHtml, tagsHtml } from '../tags';
import { setTag } from './style';
import { avatar } from './group/ui';
import { bindLoginCard, loginCardHtml } from './login-card';
import { bindLimitedEntries, limitedEntry } from './limited';
import { openShop } from './store';
import { claimGifts, openGifts } from '../gifts';
import { jarSvg } from './styleparts';
import { HOUR, fmtHM, fmtTimeOfDay } from '../time';
import { esc } from '../ui/dom';
import { toast } from '../ui/toast';

/** ホームのウィジェット（並びのはじめ） */
const WIDGETS = [
  { id: 'login', name: 'ログインボーナス' },
  { id: 'todo', name: '今日のやること' },
  { id: 'stats', name: '今日の勉強' },
  { id: 'quest', name: '今日のクエスト' },
  { id: 'season', name: 'シーズン（みんなのイベント）' },
  { id: 'week', name: '今週の目標' },
  { id: 'gacha', name: 'ガチャ' },
  { id: 'news', name: 'お知らせ' },
] as const;
type WidgetId = (typeof WIDGETS)[number]['id'];

/** 今の並び（知らないものは捨て、足りないものは後ろに） */
function widgetOrder(): WidgetId[] {
  const known = new Set<string>(WIDGETS.map((w) => w.id));
  const saved = settings.homeOrder.filter((id): id is WidgetId => known.has(id));
  // アンケート（poll）は 2026-12-01 にやめた（ユーザーの指示）。前の並びに残っていても、上で捨てる
  return [...new Set([...saved, ...WIDGETS.map((w) => w.id)])];
}

/** 並べ替え中 */
let editing = false;
/** シーズンと今週の箱を開いているか */
const boxOpen = { season: false, week: false, daily: false };
/** ホームの横のページ（0 ホーム・1 シーズン・2 クエスト。2026-12-01、ユーザーの希望で横スワイプ） */
let homePage = 0;
/** フェスの帯・お知らせから開いた */
let fromFes = false;
/** 横のページ（フェスがあるあいだは、いちばん左にフェス） */
const homePages = (): string[] => (hasFesPage() ? ['フェス', 'ホーム', 'シーズン', 'クエスト'] : ['ホーム', 'シーズン', 'クエスト']);
const isSeasonPage = (i: number): boolean => homePages()[i] === 'シーズン';

const hours = (ms: number): string => Math.floor(ms / HOUR).toLocaleString('ja-JP');
/** 目標の時間（「1時間」「30分」「1時間30分」。0分は書かない） */
const fmtGoal = (ms: number): string => {
  const m = Math.floor(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ''}` : `${m}分`;
};
const pctOf = (v: number, max: number): number => Math.max(0, Math.min(100, (v / max) * 100));

/** クエスト1行（受け取るボタンつき） */
function questRow(q: { key: string; title: string; reward: number; done: boolean; claimed: boolean; value?: number; target?: number; unit?: 'ms' | 'count' }): string {
  const prog =
    q.value !== undefined && q.target !== undefined
      ? q.unit === 'ms'
        ? `${fmtGoal(Math.min(q.value, q.target))} / ${fmtGoal(q.target)}`
        : `${Math.min(q.value, q.target)} / ${q.target}`
      : '';
  const bar = q.value !== undefined && q.target ? `<span class="q-bar"><i style="width:${pctOf(q.value, q.target)}%"></i></span>` : '';
  const right = q.claimed
    ? '<span class="q-got">受け取り済み</span>'
    : q.done
      ? `<button type="button" class="q-claim" data-claim="${esc(q.key)}">+${q.reward} 受け取る</button>`
      : `<span class="q-reward">+${q.reward}</span>`;
  return `
    <div class="q-row${q.claimed ? ' claimed' : q.done ? ' done' : ''}">
      <span class="q-check" aria-hidden="true">${q.done ? '✓' : ''}</span>
      <span class="q-main">
        <span class="q-title">${esc(q.title)}</span>
        ${bar}${prog ? `<span class="q-prog">${esc(prog)}</span>` : ''}
      </span>
      ${right}
    </div>`;
}

function tierRows(list: TierState[], mine: number): string {
  return list
    .map((t) => {
      const right = t.claimed
        ? '<span class="q-got">受け取り済み</span>'
        : t.ready
          ? `<button type="button" class="q-claim" data-tier="${esc(t.key)}" data-hold data-sfx="none">+${t.reward - t.paid} 受け取る${t.paid ? '<small>（増えた分）</small>' : ''}</button>`
          : t.reached && mine < JOIN_MS
            ? '<span class="q-note">1時間 勉強すると受け取れる</span>'
            : `<span class="q-reward">+${t.reward}</span>`;
      return `
        <div class="q-row${t.claimed ? ' claimed' : t.reached ? ' done' : ''}">
          <span class="q-check" aria-hidden="true">${t.reached ? '✓' : ''}</span>
          <span class="q-main"><span class="q-title">みんなで ${t.h.toLocaleString('ja-JP')}時間</span>${
            t.tag && tagById(t.tag) ? `<span class="q-desc tier-tag">＋タグ ${tagHtml(tagById(t.tag)!)}</span>` : ''
          }</span>
          ${right}
        </div>`;
    })
    .join('');
}

/** 「12/5 18:09」 */
const updatedText = (at: number): string => {
  const d = new Date(at);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 自分の合計を送れなかったとき（2026-12-05、シーズンの合計が増えないという指摘で、理由を見えるように） */
const sendErr = (): string => {
  try {
    const e = JSON.parse(localStorage.getItem('studytimer:evErr') ?? 'null') as { at: number; code: string } | null;
    return e ? `<br>⚠ あなたの分を送れていません（${esc(e.code)}）` : '';
  } catch {
    return '';
  }
};

export function initEventPage(view: HTMLElement, openLogin: () => void): void {
  const loading = new Set<string>();
  /** 合計を読めなかった月 */
  const failed = new Set<string>();

  /** 全員の合計を読み直す（force でなければ、1分以内に読んでいれば読まない） */
  const refreshTotal = (id: string, force = false) => {
    if (!api.user() || loading.has(id)) return;
    const c = cachedTotal(id);
    if (!force && c && Date.now() - c.at < 60_000) return;
    loading.add(id);
    // 返事が来ないまま止まらないように、15秒で諦める（次に開いたときに読み直す）
    void Promise.race([loadTotal(id), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 15_000))])
      .then(() => {
        failed.delete(id);
        if (view.classList.contains('active')) render();
        document.dispatchEvent(new CustomEvent(GUMI_CHANGE)); // 下のメニューのしるしを直す
      })
      .catch((e) => {
        console.warn('イベントの合計を読めませんでした', e);
        failed.add(id);
        if (view.classList.contains('active')) render();
      })
      .finally(() => loading.delete(id));
  };

  const ticks = (s: Season, total: number | null) =>
    s.tiers
      .filter((t) => t.h < s.goalH)
      .map((t) => `<i class="ev-tick${total !== null && total >= t.h * HOUR ? ' on' : ''}" style="left:${(t.h / s.goalH) * 100}%"></i>`)
      .join('');

  /** 貢献度ランキング（シーズンごと。2分以内に読んだものはそのまま使う） */
  const ranks = new Map<string, { at: number; data: Awaited<ReturnType<typeof api.eventRanking>> | null }>();
  const loadRanking = (id: string, force = false) => {
    if (!api.user()) return;
    const c = ranks.get(id);
    if (c && !force && (c.data === null || Date.now() - c.at < 120_000)) return;
    ranks.set(id, { at: Date.now(), data: c?.data ?? null });
    void api
      .eventRanking(id)
      .then((data) => {
        ranks.set(id, { at: Date.now(), data });
        if (view.classList.contains('active')) render();
      })
      .catch((e) => console.warn('ランキングを読めませんでした', e));
  };

  const rankRow = (rank: number, e: RankEntry | null, ms: number, mine: boolean) => {
    const tags = e?.tag ? tagsHtml(e.uid, e.tag) : '';
    return `
      <div class="rk-row${mine ? ' me' : ''}">
        <span class="rk-no${rank <= 3 ? ` top${rank}` : ''}${rank <= TOP_RANK ? ' tr' : ''}">${rank}</span>
        ${e?.name && e.icon ? avatar(e.icon, 30) : '<span class="av anon" style="--s:30px" aria-hidden="true"><span>？</span></span>'}
        <span class="rk-name">${e?.name ? esc(e.name) : 'ひみつの参加者'}${tags}${mine ? '<small>あなた</small>' : ''}</span>
        <span class="rk-ms">${esc(fmtHM(ms))}</span>
      </div>`;
  };

  /** トップランカーの説明（シーズンが終わったときに5位以内） */
  const topRankerNote = (s: Season): string => {
    const t = tagById('topranker');
    return `<div class="rk-top-note">${t ? tagHtml(t) : ''}<span>${md(s.end)}にシーズンが終わったとき、<b>${TOP_RANK}位以内</b>の人は「トップランカー」のタグがもらえます</span></div>`;
  };

  const rankingCard = (s: Season): string => {
    const c = ranks.get(s.id);
    const uid = api.user()?.uid;
    const d = c?.data;
    const body = !d
      ? '<p class="sns-lead">読み込んでいます…</p>'
      : d.top.length === 0
        ? '<p class="sns-lead">まだだれもいません。1時間 勉強して参加しよう</p>'
        : d.top.map((e, i) => rankRow(i + 1, e, e.ms, e.uid === uid)).join('') +
          (d.me && d.me.rank > d.top.length
            ? `<div class="rk-gap">…</div>${rankRow(d.me.rank, null, d.me.ms, true).replace('ひみつの参加者', 'あなた').replace('<small>あなた</small>', '')}`
            : '');
    return `
      <section class="sns-card ev-card">
        <div class="ev-card-head"><span>貢献度ランキング</span><span class="head-note">シーズン中の勉強時間</span></div>
        ${topRankerNote(s)}
        <div class="rk-list">${body}</div>
        <button type="button" class="row rk-opt" role="switch" aria-checked="${settings.eventName}" data-rkname>
          <span class="row-label">ランキングに名前を出す<small class="rk-sub">出さないと「ひみつの参加者」と出ます</small></span>
          <span class="switch" aria-hidden="true"></span>
        </button>
      </section>`;
  };

  /** 今週の目標の箱（日曜ボーナスもここ） */
  const weekBox = (now: number, full = false): string => {
    const wk = weekInfo(now);
    const nextWeek = new Date(wk.next);
    const weekly = weeklyQuests(now);
    const sun = sundayBonus(now);
    const ready = weekly.filter((q) => q.done && !q.claimed).length + (sun.done && !sun.claimed ? 1 : 0);
    const done = weekly.filter((q) => q.done).length;
    const open = full || boxOpen.week;
    const sunRow = sun.today
      ? questRow({
          key: sun.key,
          title: `日曜ボーナス：1時間ごとに${SUNDAY_BONUS}（何回でも）${sun.got ? `・今日${sun.got}回` : ''}`,
          reward: sun.reward,
          done: sun.done,
          claimed: false,
          value: sun.value,
          target: sun.target,
          unit: 'ms',
        })
      : `<div class="q-row later">
           <span class="q-check" aria-hidden="true"></span>
           <span class="q-main"><span class="q-title">日曜ボーナス（${md(sun.day)}）</span><span class="q-prog">日曜日は1時間 勉強するごとに もらえる（何回でも）</span></span>
           <span class="q-reward">+${sun.reward}</span>
         </div>`;
    return `
      <section class="sns-card ev-card ev-box week-box${open ? ' open' : ''}">
        <div class="ev-box-head"${full ? '' : ` role="button" tabindex="0" aria-expanded="${open}" data-box="week"`}>
          <span class="ev-box-title">今週の目標${ready ? '<i class="box-dot" aria-label="受け取れるものがあります"></i>' : ''}</span>
          <span class="head-note">${done}/${weekly.length} 達成${sun.today && !sun.claimed ? '・日曜ボーナス' : ''}</span>
          <span class="sec-chev" aria-hidden="true">›</span>
        </div>
        ${
          open
            ? `<div class="ev-box-body">
                 <div class="box-note">${nextWeek.getMonth() + 1}/${nextWeek.getDate()}（${'日月火水木金土'[nextWeek.getDay()]}）に入れ替わる</div>
                 ${weekly.map(questRow).join('')}
                 ${sunRow}
               </div>`
            : ''
        }
      </section>`;
  };

  /** シーズンの箱（開くと報酬・ランキング・限定ガチャ・説明）と、前のシーズンの受け取り忘れ */
  const seasonWidget = (full = false): string => {
    const now = Date.now();
    const { cur, prev } = liveSeasons(now);
    const signed = !!api.user();
    if (!cur) return '<section class="ev-banner"><div class="ev-title">次のシーズンをお楽しみに</div></section>';
    const c = cachedTotal(cur.id);
    const total = signed ? (c?.total ?? null) : null;
    const mine = mySeasonMs(cur);
    const list = tiers(cur, total, mine);
    const prevList = signed && prev ? tiers(prev, cachedTotal(prev.id)?.total ?? null, mySeasonMs(prev)) : [];
    const today = dateKey(now, settings.dayBoundaryMin);
    const goal = cur.goalH.toLocaleString('ja-JP');
    const open = full || boxOpen.season;
    const ready = list.some((t) => t.ready);
    return `
      <section class="ev-banner ev-box season-box${cur.look ? ` season-${esc(cur.look)}` : ''}${open ? ' open' : ''}">
        <div class="ev-box-head"${full ? '' : ` role="button" tabindex="0" aria-expanded="${open}" data-box="season"`}>
          ${cur.title ? `<span class="ev-emblem">${emblemSvg(96, cur.look)}</span>` : ''}
          <div class="ev-month"><span class="ev-season">${esc(cur.name)}</span><span>${md(cur.start)}〜${md(cur.end)}</span></div>
          ${
            cur.title
              ? `<div class="ev-season-title">${esc(cur.title)}</div><div class="ev-goal">みんなで${goal}時間</div>`
              : `<div class="ev-title">みんなで${goal}時間</div>`
          }
          ${
            signed
              ? `<div class="ev-bar"><i class="ev-fill" style="width:${total === null ? 0 : pctOf(total, cur.goalH * HOUR)}%"></i>${ticks(cur, total)}</div>
                 <div class="ev-nums"><span><b>${total === null ? (failed.has(cur.id) ? '—' : '…') : hours(total)}</b> / ${goal}時間</span><span>あと${daysLeftIn(cur, today)}日</span></div>
                 <div class="ev-sub">${
                   failed.has(cur.id) && !c ? '合計を読み込めませんでした（オフラインかも）・' : c ? `参加 ${c.people}人・` : ''
                 }あなたのシーズン ${fmtHM(mine)}</div>
                 ${c ? `<button type="button" class="ev-updated" data-total-reload>${failed.has(cur.id) ? '⚠ 読み込めませんでした・' : ''}${updatedText(c.at)}に更新・押して読み直す${sendErr()}</button>` : ''}`
              : `<p class="ev-sub">ログインしている人みんなの、シーズン中の勉強時間を合わせます。ログインすると参加できます</p>
                 <button type="button" class="btn primary small" data-login>ログイン・登録</button>`
          }
          ${full ? '' : `<div class="ev-more">${ready ? '<i class="box-dot"></i>' : ''}${open ? 'とじる' : '報酬・ランキング・限定ガチャ'}<span class="sec-chev" aria-hidden="true">›</span></div>`}
        </div>
      </section>
      ${
        open
          ? `<div class="ev-box-body season-body">
               <section class="sns-card ev-card">
                 <div class="ev-card-head"><span>報酬</span><span class="head-note">シーズン中に1時間以上 勉強した人がもらえる</span></div>
                 ${tierRows(list, mine)}
               </section>
               ${signed ? rankingCard(cur) : ''}
               ${limitedEntry()}
               <section class="sns-card ev-card season-about">
                 <div class="ev-card-head"><span>シーズンについて</span></div>
                 <p class="sns-lead">ログインしている人みんなの、${md(cur.start)}〜${md(cur.end)}の勉強時間を合わせて、目標をめざします。報酬は、シーズン中に1時間以上 勉強した人が受け取れます。受け取り忘れは、次のシーズンのあいだなら受け取れます。シーズンが終わったとき、貢献度ランキングで${TOP_RANK}位以内の人には「トップランカー」のタグ（ずっと使えます）</p>
                 <button type="button" class="btn dark small" data-intro>シーズンのはじまりをもう一度見る</button>
               </section>
             </div>`
          : ''
      }
      ${
        prev && prevList.some((t) => t.ready)
          ? `<section class="sns-card ev-card">
               <div class="ev-card-head"><span>${esc(prev.name)}の結果</span><span class="head-note">受け取り忘れ</span></div>
               ${tierRows(prevList, mySeasonMs(prev))}
             </section>`
          : ''
      }`;
  };

  /** 今日のクエストの箱（開くと3つと全部達成、勉強ボーナスの次まで） */
  const questWidget = (full = false): string => {
    const now = Date.now();
    const daily = dailyQuests(now);
    const all = dailyAllClear(now);
    const left = nextStudyBonusIn();
    const open = full || boxOpen.daily;
    const ready = daily.filter((q) => q.done && !q.claimed).length + (all.done && !all.claimed ? 1 : 0);
    const done = daily.filter((q) => q.done).length;
    return `
      <section class="sns-card ev-card ev-box home-quest${open ? ' open' : ''}">
        <div class="ev-box-head"${full ? '' : ` role="button" tabindex="0" aria-expanded="${open}" data-box="daily"`}>
          <span class="ev-box-title">今日のクエスト${ready ? '<i class="box-dot" aria-label="受け取れるものがあります"></i>' : ''}</span>
          <span class="head-note">${done}/${daily.length} 達成${all.claimed ? '・全部クリア' : ''}</span>
          <span class="sec-chev" aria-hidden="true">›</span>
        </div>
        ${
          open
            ? `<div class="ev-box-body">
        <div class="box-note">${fmtTimeOfDay(settings.dayBoundaryMin)}に入れ替わる</div>
        ${daily.map(questRow).join('')}
        ${questRow({ key: all.key, title: '3つ全部 達成する', reward: all.reward, done: all.done, claimed: all.claimed })}
        <div class="q-row bonus-row">
          <span class="q-check" aria-hidden="true"></span>
          <span class="q-main">
            <span class="q-title">勉強ボーナス（累計3時間ごとに自動で ${STUDY_BONUS}）</span>
            <span class="q-bar"><i style="width:${pctOf(STUDY_BLOCK - left, STUDY_BLOCK)}%"></i></span>
            <span class="q-prog">次まで あと ${esc(fmtHM(left))}</span>
          </span>
          <span class="q-reward">+${STUDY_BONUS}</span>
        </div>
               </div>`
            : ''
        }
      </section>`;
  };

  /** 今日のやること（カレンダーの今日の予定と、過ぎた日の残り） */
  const todoWidget = (): string => {
    const today = todayKey();
    const list = dayPlans(today);
    const left = leftovers(today);
    const shown = left.slice(0, 4);
    return `
      <section class="sns-card ev-card home-todo">
        <div class="ev-card-head"><span>今日のやること</span><button type="button" class="head-link" data-open-cal>カレンダー<span class="chevron">›</span></button></div>
        ${list.map((p) => planRow(p, { today })).join('')}
        ${shown.map((p) => planRow(p, { today, showDate: true })).join('')}
        ${left.length > shown.length ? `<button type="button" class="home-more" data-open-cal>ほかに残りが${left.length - shown.length}件</button>` : ''}
        ${list.length + left.length === 0 ? '<p class="cal-empty">今日の予定はありません。カレンダーで予定を立てると、ここに出ます</p>' : ''}
        <div class="home-todo-foot"><button type="button" class="btn dark small" data-plan-add="${today}">＋ 予定を追加</button></div>
      </section>`;
  };

  /** 今日の勉強（今日・今週と、目標の進み具合）。押すと統計へ */
  const statsWidget = (): string => {
    const s = summarize(getSessions(), Date.now(), { boundaryMin: settings.dayBoundaryMin, weekStartsOn: settings.weekStartsOn });
    const goal = settings.dailyGoalMs;
    return `
      <button type="button" class="sns-card ev-card home-stats" data-open-stats>
        <span class="ev-card-head"><span>今日の勉強</span><span class="head-note">統計<span class="chevron">›</span></span></span>
        <span class="home-stats-nums">
          <span><small>今日</small><b>${esc(fmtHM(s.todayMs))}</b></span>
          <span><small>今週</small><b>${esc(fmtHM(s.weekMs))}</b></span>
        </span>
        ${
          goal > 0
            ? `<span class="home-goal${s.todayMs >= goal ? ' done' : ''}"><span class="q-bar"><i style="width:${pctOf(s.todayMs, goal)}%"></i></span><small>${
                s.todayMs >= goal ? '今日の目標 達成' : `目標 ${fmtHM(goal)}まで あと${fmtHM(goal - s.todayMs)}`
              }</small></span>`
            : ''
        }
      </button>`;
  };

  /** 運営からのプレゼント（あるときだけ、いちばん上） */
  const giftHtml = (): string => {
    const gs = openGifts();
    if (!gs.length) return '';
    return `
      <section class="sns-card ev-card home-gift">
        <span class="home-gift-icon" aria-hidden="true">🎁</span>
        <span class="home-gift-text"><small>運営からのプレゼント</small><b>${esc(gs.map((g) => g.title).join('・'))}</b></span>
        <button type="button" class="btn primary small" data-gift>受け取る</button>
      </section>`;
  };

  /** ガチャ（グミガチャと、今引ける期間限定・ピックアップ） */
  const gachaWidget = (): string => `
      <section class="sns-card ev-card home-gacha">
        <div class="ev-card-head"><span>ガチャ</span><span class="head-note">${fmtGumi(balance())}グミ</span></div>
        <button type="button" class="home-gacha-main" data-open-shop>
          <span class="home-gacha-jar" aria-hidden="true">${jarSvg()}</span>
          <span class="lim-entry-text"><b>グミガチャ</b><small>テーマ・模様・タグ・交換所</small></span>
          <span class="chevron" aria-hidden="true">›</span>
        </button>
        <div class="home-gacha-lims">${limitedEntry()}</div>
      </section>`;

  /** お知らせ（いちばん新しいもの） */
  const newsWidget = (): string => {
    const n = NEWS[0];
    if (!n) return '';
    const fresh = NEWS.filter((x) => isNewNews(x.id)).length;
    return `
      <section class="sns-card ev-card home-news">
        <div class="ev-card-head"><span>お知らせ${fresh ? '<i class="box-dot" aria-label="新しいお知らせがあります"></i>' : ''}</span><button type="button" class="head-link" data-open-news>すべて<span class="chevron">›</span></button></div>
        <button type="button" class="home-news-item" data-open-news>
          <span class="news-head">${isNewNews(n.id) ? '<span class="news-new">NEW</span>' : ''}<span class="news-date">${esc(n.date.replaceAll('-', '/'))}</span>${fresh > 1 ? `<span class="news-date">ほか${fresh - 1}件</span>` : ''}</span>
          <span class="news-title">${esc(n.title)}</span>
        </button>
      </section>`;
  };

  const newsHtml = (): string =>
    NEWS.map(
      (n) => `
      <section class="sns-card news-card">
        <div class="news-head">${isNewNews(n.id) ? '<span class="news-new">NEW</span>' : ''}<span class="news-date">${esc(n.date.replaceAll('-', '/'))}</span></div>
        <div class="news-title">${esc(n.title)}</div>
        <ul class="news-items">${n.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      </section>`,
    ).join('');

  /** お知らせの一覧（全画面） */
  const openNews = () => {
    document.getElementById('news-page')?.remove();
    const root = html(`
      <div id="news-page" class="fullpage" role="dialog" aria-modal="true" aria-label="お知らせ">
        <div class="sns">
          <div class="sns-head">
            <button type="button" class="sns-back" data-close aria-label="閉じる">×</button>
            <div class="sns-head-title">お知らせ</div>
            <span class="sns-head-side"></span>
          </div>
          ${newsHtml()}
        </div>
      </div>`);
    document.getElementById('app')!.append(root);
    root.querySelector<HTMLElement>('[data-close]')!.onclick = () => {
      root.remove();
      render();
    };
    markNewsSeen();
    document.dispatchEvent(new CustomEvent(GUMI_CHANGE));
  };

  const widgetHtml = (id: WidgetId): string => {
    switch (id) {
      case 'login':
        // フェスのページが消えたあとでも、受け取っていない報酬はここから
        return fesLateRewardHtml() + loginCardHtml();
      case 'todo':
        return todoWidget();
      case 'stats':
        return statsWidget();
      case 'quest':
        return questWidget();
      case 'season':
        return seasonWidget();
      case 'week':
        return weekBox(Date.now());
      case 'news':
        return newsWidget();
      case 'gacha':
        return gachaWidget();
    }
  };

  /** 編集（並べ替えと、出す・出さない） */
  const editHtml = (): string => {
    const hidden = new Set(settings.homeHidden);
    return `
      <div class="home-head"><h1>ホーム</h1><button type="button" class="home-edit" data-home-done>完了</button></div>
      <p class="sns-lead">≡ をつかんで並べ替え、スイッチで出す・出さないを決めます</p>
      <section class="sns-card home-sort">
        ${widgetOrder()
          .map((id) => {
            const w = WIDGETS.find((x) => x.id === id)!;
            const on = !hidden.has(id);
            return `
              <div class="sort-row home-sort-row" data-id="${id}">
                <button type="button" class="home-sort-main" role="switch" aria-checked="${on}" data-home-toggle="${id}">
                  <span class="switch" aria-hidden="true"></span><span>${esc(w.name)}</span>
                </button>
                <span class="sort-handle" role="button" aria-label="${esc(w.name)}を動かす">${HANDLE}</span>
              </div>`;
          })
          .join('')}
      </section>
      <button type="button" class="btn ghost small" data-home-reset>はじめの並びにもどす</button>`;
  };

  const render = () => {
    // 描き直しても、見ている位置はそのまま（横のページは、それぞれの縦の位置も）
    const y = view.scrollTop;
    const ys = [...view.querySelectorAll<HTMLElement>('.home-pager > .store-page')].map((p) => p.scrollTop);
    renderInner();
    view.scrollTop = y;
    view.querySelectorAll<HTMLElement>('.home-pager > .store-page').forEach((p, i) => (p.scrollTop = ys[i] ?? 0));
  };

  /** シーズン・クエストのページに、受け取れるものがあるか（上の切り替えに点） */
  const seasonReady = (): boolean => {
    const { cur, prev } = liveSeasons();
    if (!api.user()) return false;
    return [cur, prev].some((x) => x && tiers(x, cachedTotal(x.id)?.total ?? null, mySeasonMs(x)).some((t) => t.ready));
  };
  const questReady = (): boolean => {
    const now = Date.now();
    const all = dailyAllClear(now);
    const sun = sundayBonus(now);
    return (
      [...dailyQuests(now), ...weeklyQuests(now)].some((q) => q.done && !q.claimed) || (all.done && !all.claimed) || (sun.done && !sun.claimed)
    );
  };

  const setHomePage = (i: number, smooth = true) => {
    homePage = i;
    const pager = view.querySelector<HTMLElement>('.home-pager');
    pager?.scrollTo({ left: pager.clientWidth * i, behavior: smooth ? 'smooth' : 'instant' });
    view.querySelectorAll<HTMLElement>('[data-hp]').forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
    const { cur } = liveSeasons();
    if (isSeasonPage(i) && cur) {
      loadRanking(cur.id);
      refreshTotal(cur.id);
    }
    if (homePages()[i] === 'フェス') refreshFes();
  };

  const renderInner = () => {
    if (editing) {
      view.classList.remove('home-paged');
      view.innerHTML = editHtml();
      view.querySelector<HTMLElement>('[data-home-done]')!.onclick = () => {
        editing = false;
        render();
        show();
      };
      view.querySelectorAll<HTMLElement>('[data-home-toggle]').forEach((b) => {
        b.onclick = () => {
          const id = b.dataset.homeToggle!;
          const hidden = new Set(settings.homeHidden);
          if (hidden.has(id)) hidden.delete(id);
          else hidden.add(id);
          saveSettings({ homeHidden: [...hidden] });
          render();
        };
      });
      view.querySelectorAll<HTMLElement>('.sort-handle').forEach((h) =>
        bindDrag(h, () => saveSettings({ homeOrder: [...view.querySelectorAll<HTMLElement>('.home-sort-row')].map((r) => r.dataset.id!) })),
      );
      view.querySelector<HTMLElement>('[data-home-reset]')!.onclick = () => {
        saveSettings({ homeOrder: [], homeHidden: [] });
        render();
      };
      return;
    }
    const hidden = new Set(settings.homeHidden);
    const list = widgetOrder().filter((id) => !hidden.has(id));
    view.classList.add('home-paged');
    const pages = homePages();
    const dots = pages.map((n) => (n === 'シーズン' ? seasonReady() : n === 'クエスト' ? questReady() : false));
    if (homePage >= pages.length) homePage = 0;
    view.innerHTML = `
      <div class="store-top">
        <div class="sns-seg small store-seg home-seg" role="group" aria-label="${pages.join('・')}">
          ${pages.map(
            (n, i) =>
              `<button type="button" data-hp="${i}" aria-pressed="${i === homePage}">${n}${dots[i] ? '<i class="box-dot" aria-label="受け取れるものがあります"></i>' : ''}</button>`,
          ).join('')}
        </div>
      </div>
      <div class="store-pager home-pager">
        ${pages[0] === 'フェス' ? '<section class="store-page" aria-label="フェス" data-fes-page></section>' : ''}
        <section class="store-page" aria-label="ホーム">
          <div class="home-head"><h1>ホーム</h1><button type="button" class="home-edit" data-home-edit>編集</button></div>
          <div class="event-body">${giftHtml()}${list.map(widgetHtml).join('')}${
            list.length === 0 ? '<p class="sns-lead">何も出していません。右上の「編集」で選べます</p>' : ''
          }</div>
        </section>
        <section class="store-page" aria-label="シーズン">
          <div class="event-body">${seasonWidget(true)}</div>
        </section>
        <section class="store-page" aria-label="クエスト">
          <div class="event-body">${questWidget(true)}${weekBox(Date.now(), true)}</div>
        </section>
      </div>`;
    const pager = view.querySelector<HTMLElement>('.home-pager')!;
    const fesEl = view.querySelector<HTMLElement>('[data-fes-page]');
    if (fesEl) mountFes(fesEl, openLogin);
    pager.scrollLeft = pager.clientWidth * homePage;
    view.querySelectorAll<HTMLElement>('[data-hp]').forEach((b) => (b.onclick = () => setHomePage(Number(b.dataset.hp))));
    pager.addEventListener(
      'scroll',
      () => {
        // 指でめくったとき：今のページを覚えて、上の切り替えを合わせる（ここでは動かさない）
        const i = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
        if (i === homePage) return;
        homePage = i;
        view.querySelectorAll<HTMLElement>('[data-hp]').forEach((x, j) => x.setAttribute('aria-pressed', String(j === i)));
        const { cur } = liveSeasons();
        if (isSeasonPage(i) && cur) {
          loadRanking(cur.id);
          refreshTotal(cur.id);
        }
        if (pages[i] === 'フェス') refreshFes();
      },
      { passive: true },
    );
    view.querySelector<HTMLElement>('[data-home-edit]')!.onclick = () => {
      editing = true;
      render();
    };
    // シーズンの合計を読み直す（自分の分を送ってから）
    view.querySelectorAll<HTMLElement>('[data-total-reload]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const { cur } = liveSeasons();
        if (!cur) return;
        b.textContent = '読み込んでいます…';
        void api
          .publishEvent()
          .catch(() => false)
          .then(() => refreshTotal(cur.id, true));
      }),
    );
    view.querySelector<HTMLElement>('[data-login]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openLogin();
    });
    bindLoginCard(view);
    bindFesLateReward(view, render);
    bindPlanRows(view);
    view.querySelectorAll<HTMLElement>('[data-open-cal]').forEach((b) => {
      b.onclick = () => {
        openCalendarAt(todayKey());
        document.dispatchEvent(new CustomEvent(SHOW_VIEW, { detail: 'stats' }));
      };
    });
    view.querySelector<HTMLElement>('[data-open-stats]')?.addEventListener('click', () => {
      document.dispatchEvent(new CustomEvent(SHOW_VIEW, { detail: 'stats' }));
    });
    view.querySelectorAll<HTMLElement>('[data-open-news]').forEach((b) => (b.onclick = openNews));
    view.querySelector<HTMLElement>('[data-gift]')?.addEventListener('click', () => {
      const got = claimGifts();
      if (got) toast(`+${fmtGumi(got)}グミ（運営からのプレゼント）`);
      render();
    });
    view.querySelector<HTMLElement>('[data-open-shop]')?.addEventListener('click', () => {
      openShop();
      document.dispatchEvent(new CustomEvent(SHOW_VIEW, { detail: 'store' }));
    });
    view.querySelectorAll<HTMLElement>('[data-box]').forEach((b) => {
      const toggle = () => {
        const k = b.dataset.box as keyof typeof boxOpen;
        boxOpen[k] = !boxOpen[k];
        const { cur } = liveSeasons();
        if (k === 'season' && boxOpen.season && cur) loadRanking(cur.id);
        render();
      };
      b.onclick = toggle;
      b.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      };
    });
    bindLimitedEntries(view);
    view.querySelector<HTMLElement>('[data-rkname]')?.addEventListener('click', () => {
      saveSettings({ eventName: !settings.eventName });
      render();
      // 名前を出す・出さないを送り直してから、ランキングを読み直す
      const { cur } = liveSeasons();
      void api
        .publishEvent()
        .catch(() => false)
        .then(() => cur && loadRanking(cur.id, true));
    });
    view.querySelector<HTMLElement>('[data-intro]')?.addEventListener('click', () => {
      const { cur } = liveSeasons();
      if (cur) playSeasonIntro(cur);
    });
    view.querySelectorAll<HTMLElement>('[data-claim]').forEach((b) => {
      b.onclick = () => {
        const now = Date.now();
        const all = dailyAllClear(now);
        const list: (Quest | typeof all)[] = [...dailyQuests(now), ...weeklyQuests(now), all, sundayBonus(now)];
        if (b.dataset.claim!.startsWith('u:')) {
          const got = claimSunday(now);
          if (got) toast(`+${got}グミ（日曜ボーナス）`);
          render();
          return;
        }
        const q = list.find((x) => x.key === b.dataset.claim);
        if (q && claimQuest(q)) toast(`+${q.reward}グミ`);
        render();
      };
    });
    view.querySelectorAll<HTMLElement>('[data-tier]').forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.tier!;
        const { cur, prev } = liveSeasons();
        const s = [cur, prev].find((x) => x && key.startsWith(`e:${x.id}:`));
        const list = s ? tiers(s, cachedTotal(s.id)?.total ?? null).filter((t) => t.key === key) : [];
        const got = claimTiers(list);
        const tag = list.find((t) => t.tag)?.tag;
        const def = tag ? tagById(tag) : undefined;
        if (def) toast(`+${fmtGumi(got)}グミ・「${def.name}」タグ（みんなのおかげ！）`, { label: '付ける', run: () => void setTag(def.id) });
        else if (got) toast(`+${fmtGumi(got)}グミ（みんなのおかげ！）`);
        render();
      };
    });
  };

  const show = () => {
    render();
    // シーズン中にはじめて開いたときは、シーズンのはじまりの演出
    const { cur } = liveSeasons();
    // フェスのお知らせから来たときは、シーズンの演出を重ねない（次に開いたときに出す）
    if (cur && introUnseen(cur) && !fromFes) playSeasonIntro(cur);
    fromFes = false;
    // ホームでシーズンを隠していても、自分の分は送って合計は読む（シーズンのページや帯で使う。2026-12-05）
    if (api.user()) {
      // 先に自分の分を送ってから、全員の合計を読む（送ったときは読み直す）
      const { cur, prev } = liveSeasons();
      void api
        .publishEvent()
        .catch(() => false)
        .then((sent) => {
          if (cur) refreshTotal(cur.id, sent);
          if (prev) refreshTotal(prev.id, sent);
          if (cur && (boxOpen.season || isSeasonPage(homePage))) loadRanking(cur.id, sent);
        });
    }
  };

  document.addEventListener('event:show', show);
  // 上の帯を押したとき：フェスのページへ
  document.addEventListener(FES_OPEN, () => {
    homePage = 0;
    fromFes = true;
    document.dispatchEvent(new CustomEvent(SHOW_VIEW, { detail: 'event' }));
    setHomePage(0, false);
  });
  // 記録が増えたとき・グミが変わったとき・予定が変わったときに、開いていれば描き直す
  const again = () => {
    if (view.classList.contains('active') && !editing) render();
  };
  document.addEventListener(GUMI_CHANGE, again);
  document.addEventListener(PLANS_CHANGE, again);
  render();
}
