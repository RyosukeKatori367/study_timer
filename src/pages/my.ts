// マイページ（左上の自分のアイコンから開く）。プロフィール・グミと、実績・設定への入り口。
// 実績・グミの履歴・プロフィールはこの中で重ねて開く（戻るで戻る）。設定は別のページ。
// ショップとスタイルは、2026-11-29 にストアのタブ（ストア・ロッカー）へ移した。

import { myNameStyle } from '../namestyle';
import { achName, achievements, claimAchievements, claimableAchievements, currentStreak, type Ach } from '../achievements';
import { api } from '../cloud/api';
import {
  GUMI_CHANGE,
  balance,
  fmtGumi,
  history,
  totalStudyMs,
} from '../gumi';
import { questName } from '../quests';
import { currentPattern, currentTheme, itemById } from '../styles';
import { bannerHtml, paintBanners } from './banner';
import { achTag, tagHtml, tagsHtml } from '../tags';
import { HOUR, MIN } from '../time';
import { $, esc, html } from '../ui/dom';
import { toast } from '../ui/toast';
import { profileScreen } from './group/account';
import { avatar, createNav, type Nav, type Screen } from './group/ui';
import { isNew } from '../design';
import { setTag } from './style';
import { coinHtml } from './styleparts';

export interface MyPageHooks {
  /** ログイン・登録の画面を開く（グループタブで） */
  openLogin: () => void;
  /** 設定のページを開く */
  openView: (name: 'settings') => void;
  /** マイページを閉じて、開く前のタブに戻る */
  close: () => void;
}

let nav: Nav | null = null;

/** GUMI_CHANGE のたびに描き直す画面（離れたら止める） */
function live(el: HTMLElement, paint: () => void): Screen {
  paint();
  const on = () => {
    if (el.isConnected) paint();
  };
  // グミが変わったときと、ほかのタブからマイページに戻ってきたとき
  document.addEventListener(GUMI_CHANGE, on);
  document.addEventListener('my:show', on);
  return {
    el,
    dispose: () => {
      document.removeEventListener(GUMI_CHANGE, on);
      document.removeEventListener('my:show', on);
    },
  };
}

/** プロフィールをまだ読んでいなければ、1回だけ読む */
let profileAsked = false;

/** 戻る（描き直しても効くように、ページ全体で受ける。initMyPage を見る） */
const back = '<button type="button" class="view-back" data-back aria-label="戻る">‹</button>';

// ---- いちばん上 ----

/** 新デザインでは、いちばん上は src/neo/pages.tsx が出す。戻ってきたことだけ知らせる */
export const MY_HOME = 'my:home';
export const myAtTop = (): boolean => !nav || nav.depth() <= 1;

function homeScreen(n: Nav, hooks: MyPageHooks): Screen {
  if (isNew()) queueMicrotask(() => document.dispatchEvent(new CustomEvent(MY_HOME)));
  const el = html('<div class="sns my"></div>');
  const paint = () => {
    const u = api.user();
    const p = u ? api.cachedProfile() : null;
    if (u && !p && !profileAsked) {
      profileAsked = true;
      void api
        .getProfile()
        .then(() => el.isConnected && paint())
        .catch(() => undefined);
    }
    const tags = u ? tagsHtml(u.uid, p?.tag) : '';
    const total = totalStudyMs();
    const streak = currentStreak();
    const ach = achievements();
    const ready = claimableAchievements(ach).length;
    el.innerHTML = `
      <button type="button" class="view-back" data-myclose aria-label="閉じる">‹</button>
      <h1>マイページ</h1>
      <button type="button" class="sns-card my-prof has-tb" data-profile>
        ${bannerHtml({ t: currentTheme().id, p: currentPattern().id, ...myNameStyle() })}
        ${p ? avatar(p.icon, 56) : '<span class="av guest" style="--s:56px" aria-hidden="true"><span>？</span></span>'}
        <span class="my-prof-main">
          <span class="my-prof-name">${esc(p?.name ?? (u ? 'プロフィールを作る' : 'ゲスト'))}${tags}</span>
          <span class="my-prof-sub">累計 ${Math.floor(total / HOUR).toLocaleString('ja-JP')}時間${Math.floor((total % HOUR) / MIN)}分・連続 ${streak}日</span>
          ${u ? '' : '<span class="my-prof-sub">ログインすると、グループやみんなのイベントに参加できます</span>'}
        </span>
        <span class="chevron" aria-hidden="true">›</span>
      </button>
      <div class="my-coin">${coinHtml(balance())}<button type="button" class="link" data-history>グミの履歴 ›</button></div>
      <div class="my-grid">
        <button type="button" class="my-tile" data-open="ach">
          <span class="my-tile-icon">${'<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="5.5"/><path d="M8.5 13.5 7 21l5-2.5 5 2.5-1.5-7.5"/></svg>'}</span>
          <b>実績</b><span>達成 ${ach.filter((a) => a.done).length}/${ach.length}</span>
          ${ready ? `<span class="my-badge">${ready}</span>` : ''}
        </button>
        <button type="button" class="my-tile" data-open="settings">
          <span class="my-tile-icon">${'<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>'}</span>
          <b>設定</b><span>アカウント・計測・データ</span>
        </button>
      </div>`;
    paintBanners(el);
    $('[data-profile]', el).onclick = () => (api.user() ? n.push((m) => profileScreen(m)) : hooks.openLogin());
    $('[data-history]', el).onclick = () => n.push(historyScreen);
    $('[data-myclose]', el).onclick = hooks.close;
    el.querySelectorAll<HTMLElement>('[data-open]').forEach((b) => {
      b.onclick = () => {
        const to = b.dataset.open!;
        if (to === 'ach') n.push(achScreen);
        else hooks.openView('settings');
      };
    });
  };
  return live(el, paint);
}

// ---- 実績 ----

/** 報酬にタグがある実績は、そのタグを見せる（ひみつの実績は達成まで隠す） */
function tagLine(a: Ach, hidden: boolean): string {
  const t = achTag(a.id);
  if (!t) return '';
  return `<span class="ach-tag">報酬のタグ ${hidden ? '<span class="tag">？？？</span>' : tagHtml(t)}</span>`;
}

/** 受け取ったときのお知らせ（タグももらったら「付ける」ボタン） */
function claimedToast(list: Ach[], gumi: number): void {
  const tags = list.map((a) => achTag(a.id)).filter((t) => t !== undefined);
  if (tags.length === 0) return void toast(`+${fmtGumi(gumi)}グミ`);
  const t = tags[0];
  toast(`+${fmtGumi(gumi)}グミ・「${t.name}」${tags.length > 1 ? `ほか${tags.length - 1}つの` : 'の'}タグ`, {
    label: '付ける',
    run: () => void setTag(t.id),
  });
}

function achRow(a: Ach): string {
  const hidden = a.hidden && !a.done;
  const prog = a.unit === 'h' ? `${Math.floor(Math.min(a.now, a.target) / HOUR)} / ${a.target / HOUR}時間` : `${Math.min(a.now, a.target)} / ${a.target}`;
  const right = a.claimed
    ? '<span class="q-got">受け取り済み</span>'
    : a.done
      ? `<button type="button" class="q-claim" data-ach="${esc(a.key)}" data-hold data-sfx="none">+${a.reward} 受け取る</button>`
      : `<span class="q-reward">+${a.reward}</span>`;
  return `
    <div class="q-row ach${a.claimed ? ' claimed' : a.done ? ' done' : ''}">
      <span class="medal" aria-hidden="true">${a.done ? '★' : ''}</span>
      <span class="q-main">
        <span class="q-title">${hidden ? '？？？' : esc(a.title)}</span>
        <span class="q-desc">${hidden ? 'ひみつの実績' : esc(a.desc)}</span>
        ${tagLine(a, !!hidden)}
        ${a.done || hidden ? '' : `<span class="q-bar"><i style="width:${Math.min(100, (a.now / a.target) * 100)}%"></i></span><span class="q-prog">${prog}</span>`}
      </span>
      ${right}
    </div>`;
}

function achScreen(): Screen {
  const el = html('<div class="sns"></div>');
  const paint = () => {
    const list = achievements();
    const ready = claimableAchievements(list);
    const got = list.filter((a) => a.claimed).reduce((t, a) => t + a.reward, 0);
    const groups = [...new Set(list.map((a) => a.group))];
    el.innerHTML = `
      ${back}
      <h1>実績</h1>
      <div class="ach-sum"><span>達成 <b>${list.filter((a) => a.done).length}</b> / ${list.length}</span><span>もらったグミ ${fmtGumi(got)}</span></div>
      ${
        ready.length
          ? `<button type="button" class="btn primary" data-all data-hold data-sfx="none">まとめて受け取る（+${fmtGumi(ready.reduce((t, a) => t + a.reward, 0))}）</button>`
          : ''
      }
      ${groups
        .map(
          (g) => `
        <section class="sns-card ev-card">
          <div class="ev-card-head"><span>${esc(g)}</span></div>
          ${list
            .filter((a) => a.group === g)
            .map(achRow)
            .join('')}
        </section>`,
        )
        .join('')}`;
    el.querySelector<HTMLElement>('[data-all]')?.addEventListener('click', () => {
      const list = claimableAchievements();
      const n = claimAchievements(list);
      if (n) claimedToast(list, n);
    });
    el.querySelectorAll<HTMLElement>('[data-ach]').forEach((b) => {
      b.onclick = () => {
        const a = achievements().find((x) => x.key === b.dataset.ach);
        if (a && claimAchievements([a])) claimedToast([a], a.reward);
      };
    });
  };
  return live(el, paint);
}

// ---- グミの履歴 ----

const names = (key: string): string | undefined => {
  if (key.startsWith('a:')) return achName(key);
  if (key.startsWith('x:')) return itemById(key.slice(2))?.name;
  return questName(key);
};

function historyScreen(): Screen {
  const el = html('<div class="sns"></div>');
  const list = history(names);
  el.innerHTML = `
    ${back}
    <h1>グミの履歴</h1>
    <div class="shop-coin">${coinHtml(balance())}</div>
    ${
      list.length
        ? `<section class="sns-card hist">${list
            .slice(0, 300)
            .map(
              (h) => `
          <div class="hist-row">
            <span class="hist-label">${esc(h.label)}${h.date ? `<small>${esc(h.date)}</small>` : ''}</span>
            <b class="${h.amount < 0 ? 'minus' : 'plus'}">${h.amount < 0 ? '−' : '+'}${fmtGumi(Math.abs(h.amount))}</b>
          </div>`,
            )
            .join('')}</section>`
        : '<p class="sns-lead">まだありません。ログインボーナスを受け取ってみましょう</p>'
    }`;
  return { el };
}

/** 左上のメニューから実績を開いたときは、戻るでマイページではなく元のタブへ */
let achDirect = false;

export function initMyPage(view: HTMLElement, hooks: MyPageHooks): void {
  nav = createNav(view, () => (n) => homeScreen(n, hooks));
  view.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('[data-back]')) return;
    if (achDirect) {
      achDirect = false;
      hooks.close();
      return;
    }
    nav?.back();
  });
  nav.home();
}

/** マイページのいちばん上に戻す（下のメニューで、マイページを開いているときにもう一度押したとき） */
export const myHome = (): void => {
  achDirect = false;
  nav?.home();
};

/** 実績を開く（左上のメニューから。戻ると元のタブ） */
export function myAch(): void {
  nav?.home();
  nav?.push(achScreen);
  achDirect = true;
}

// ---- 新デザイン（src/neo）のマイページから開く画面 ----

/** この画面だけを重ねて出す（戻ると新デザインのマイページへ） */
function openOnly(fn: Parameters<Nav['push']>[0]): void {
  achDirect = false;
  document.dispatchEvent(new CustomEvent('view:show', { detail: 'my' }));
  nav?.only(fn);
}
export const myProfile = (): void => openOnly((n) => profileScreen(n));
export const myHistory = (): void => openOnly(historyScreen);
