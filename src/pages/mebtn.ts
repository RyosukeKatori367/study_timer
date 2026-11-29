// 左上の自分のアイコン（押すとマイページ）。時計・統計・ホーム・ストアのタブに出す。
// タブの中身は描き直されることがあるので、消えたら付け直す。

import { api } from '../cloud/api';
import { avatar } from './group/ui';

const GUEST =
  '<span class="av guest" style="--s:34px" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.8"/><path d="M5 20c0-3.9 3.1-6.2 7-6.2s7 2.3 7 6.2"/></svg></span>';

let inner = '';
let dot = false;
let asked = false;

function currentHtml(): string {
  const u = api.user();
  const p = u ? api.cachedProfile() : null;
  // ログインしているのにプロフィールをまだ読んでいなければ、1回だけ読む
  if (u && !p && !asked) {
    asked = true;
    void api
      .getProfile()
      .then(() => refreshMeButtons())
      .catch(() => undefined);
  }
  return `${p ? avatar(p.icon, 34) : GUEST}${dot ? '<span class="nav-dot" aria-hidden="true"></span>' : ''}`;
}

function label(): string {
  const name = api.user() ? api.cachedProfile()?.name : undefined;
  return `マイページ${name ? `（${name}）` : ''}${dot ? '・受け取れるものがあります' : ''}`;
}

function fill(btn: HTMLElement): void {
  if (btn.dataset.html !== inner) {
    btn.innerHTML = inner;
    btn.dataset.html = inner;
  }
  btn.setAttribute('aria-label', label());
}

const views: HTMLElement[] = [];

function ensure(view: HTMLElement): void {
  let btn = view.querySelector<HTMLButtonElement>(':scope > .me-btn');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'me-btn';
    view.prepend(btn);
  }
  fill(btn);
}

/** 自分のアイコンを出すタブ（view）と、押したときに開くもの */
export function initMeButtons(list: HTMLElement[], open: () => void): void {
  inner = currentHtml();
  for (const v of list) {
    views.push(v);
    ensure(v);
    // 中身を描き直してボタンが消えたら、付け直す
    new MutationObserver(() => {
      if (!v.querySelector(':scope > .me-btn')) ensure(v);
    }).observe(v, { childList: true });
  }
  document.addEventListener('click', (e) => {
    if ((e.target as Element | null)?.closest?.('.me-btn')) open();
  });
}

/** アイコン（ログイン・プロフィールが変わったとき）と、赤い点を出し直す */
export function refreshMeButtons(badge = dot): void {
  dot = badge;
  inner = currentHtml();
  views.forEach(ensure);
}

/** ログインし直したら、プロフィールを読み直す */
export function resetMeProfile(): void {
  asked = false;
  refreshMeButtons();
}
