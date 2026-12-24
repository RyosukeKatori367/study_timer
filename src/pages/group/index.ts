// グループタブ。ログインしていなければ説明と登録・ログイン、していればグループ一覧から始まる。

import { api } from '../../cloud/api';
import { USER_CHANGE } from '../../cloud/account';
import { normalizeCode } from '../../cloud/model';
import { initCompose } from './compose';
import { joinScreen, listScreen } from './groups';
import { welcomeScreen } from './account';
import { inboxScreen, installInbox } from './inbox';
import { initAccountSection } from './settings-account';
import { createNav, type Nav, type ScreenFn } from './ui';
import { GROUP_TOP, setGroupTab, timelineScreen } from './timeline';
import { isNew } from '../../design';

export const SHOW_VIEW = 'view:show';

let nav: Nav | null = null;
let started = false;
/** 招待のリンク（?join=コード）から開いたときのコード */
let pendingJoin: string | null = null;

/** 新デザインでは、いちばん下の一覧は src/neo/pages.tsx が出す。戻ってきたことだけ知らせる */
export const GROUP_HOME = 'group:home';
const homeScreen: ScreenFn = async (n) => {
  if (isNew() && api.cachedProfile()?.name) queueMicrotask(() => document.dispatchEvent(new CustomEvent(GROUP_HOME)));
  return listScreen(n);
};
const root = (): ScreenFn => (api.user() ? homeScreen : welcomeScreen);

/** いちばん下の一覧にいるか（中のグループなどを開いていない） */
export const groupAtTop = (): boolean => !nav || nav.depth() <= 1;

/** 新デザインの一覧から、グループのタイムラインを開く */
export function openGroupTimeline(id: string): void {
  ensureStarted();
  nav!.only((n) => timelineScreen(n, id), 'group');
  document.dispatchEvent(new CustomEvent(SHOW_VIEW, { detail: 'group' }));
}

/** グループタブを出す（ほかのタブから、この画面を開くときに使う） */
function openGroup(fn?: ScreenFn): void {
  // 先に重ねてから出す（新デザインは、出した時点の重なりを見て、一覧か中の画面かを決める）
  if (fn) nav?.push(fn);
  document.dispatchEvent(new CustomEvent(SHOW_VIEW, { detail: 'group' }));
}

export function initGroupPage(view: HTMLElement, settingsView: HTMLElement): void {
  nav = createNav(view, root);
  initCompose();
  // 返信の受信箱（右上のボタンと、下のメニューの点）
  installInbox();
  document.addEventListener('inbox:open', () => {
    ensureStarted();
    openGroup(inboxScreen);
  });
  initAccountSection(settingsView, (fn) => {
    ensureStarted();
    openGroup(fn);
  });

  document.addEventListener(USER_CHANGE, () => {
    if (!started) return;
    nav!.home();
    takePendingJoin();
  });
  // タブを開いたときに、はじめて中身を作る（ログインしない人は Firebase を読み込まない）
  document.addEventListener('group:show', ensureStarted);

  // 招待のリンクから開いた
  const params = new URLSearchParams(location.search);
  const code = normalizeCode(params.get('join') ?? '');
  if (code) {
    pendingJoin = code;
    params.delete('join');
    const q = params.toString();
    history.replaceState(null, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`);
    queueMicrotask(() => openGroup());
  }
}

/** ほかのタブから、グループタブのこの画面を開く（ログイン・登録など） */
export function openGroupScreen(fn: ScreenFn): void {
  if (!nav) return void document.dispatchEvent(new CustomEvent(SHOW_VIEW, { detail: 'group' }));
  ensureStarted();
  openGroup(fn);
}

/**
 * グループタブを開いているときに、下のメニューのグループをもう一度押した。
 * グループの中なら、そのグループのタイムラインのいちばん上へ。一覧などなら、いちばん上までスクロール
 */
export function groupRetap(): void {
  if (!nav || !started) return;
  if (nav.topKey() === 'group') return void document.dispatchEvent(new CustomEvent(GROUP_TOP));
  setGroupTab('timeline');
  if (!nav.backTo('group')) nav.scrollTop();
}

function ensureStarted(): void {
  if (started) return;
  started = true;
  nav!.home();
  if (api.user()) void api.startCloud().catch(() => undefined);
  takePendingJoin();
}

function takePendingJoin(): void {
  if (!pendingJoin || !api.user()) return;
  const code = pendingJoin;
  pendingJoin = null;
  nav!.push((n) => joinScreen(n, code));
}
