// 左上のメニューのボタン（≡）。時計・統計・ホーム・ランクのタブに出す（2026-12-15 まではストアにも）。
// 2026-12-07：自分のアイコンとランキングのボタンをやめて、ハンバーガーメニューにまとめた（ユーザーの指示。中身は menu.ts）。
// タブの中身は描き直されることがあるので、消えたら付け直す。

import { api } from '../cloud/api';
import { openMenu, type MenuHooks } from './menu';

let dot = false;
let asked = false;

const BARS =
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';

const views: HTMLElement[] = [];

function fill(btn: HTMLElement): void {
  const inner = `${BARS}${dot ? '<span class="nav-dot" aria-hidden="true"></span>' : ''}`;
  if (btn.dataset.html !== inner) {
    btn.innerHTML = inner;
    btn.dataset.html = inner;
  }
  btn.setAttribute('aria-label', `メニュー${dot ? '・新しいお知らせ・受け取れる実績があります' : ''}`);
}

function ensure(view: HTMLElement): void {
  let btn = view.querySelector<HTMLButtonElement>(':scope > .menu-btn');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-btn';
    btn.setAttribute('aria-haspopup', 'dialog');
    view.prepend(btn);
  }
  fill(btn);
}

/** メニューのボタンを出すタブ（view）と、メニューの行を押したときに開くもの */
export function initMeButtons(list: HTMLElement[], hooks: MenuHooks): void {
  // メニューの上に名前とアイコンを出すので、ログインしていればプロフィールを先に読んでおく
  if (api.user() && !api.cachedProfile() && !asked) {
    asked = true;
    void api.getProfile().catch(() => undefined);
  }
  for (const v of list) {
    views.push(v);
    ensure(v);
    new MutationObserver(() => {
      if (!v.querySelector(':scope > .menu-btn')) ensure(v);
    }).observe(v, { childList: true });
  }
  document.addEventListener('click', (e) => {
    if ((e.target as Element | null)?.closest?.('.menu-btn')) openMenu(hooks);
  });
}

/** 赤い点（受け取れる実績・新しいお知らせ）を出し直す */
export function refreshMeButtons(badge = dot): void {
  dot = badge;
  views.forEach(ensure);
}

/** ログインし直したら、プロフィールを読み直す */
export function resetMeProfile(): void {
  asked = false;
  if (api.user()) {
    asked = true;
    void api.getProfile().catch(() => undefined);
  }
  refreshMeButtons();
}
