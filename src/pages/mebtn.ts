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

const TROPHY =
  '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3"/><path d="M12 13v4M8.5 20h7M10 17h4v3h-4z"/></svg>';

function ensure(view: HTMLElement): void {
  let btn = view.querySelector<HTMLButtonElement>(':scope > .me-btn');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'me-btn';
    view.prepend(btn);
  }
  fill(btn);
  // 右どなりにランキング（2026-12-02、ユーザーの希望）
  if (!view.querySelector(':scope > .rank-btn')) {
    const r = document.createElement('button');
    r.type = 'button';
    r.className = 'rank-btn';
    r.setAttribute('aria-label', 'ランキング');
    r.innerHTML = TROPHY;
    btn.after(r);
  }
}

/** 自分のアイコンを出すタブ（view）と、押したときに開くもの */
export function initMeButtons(list: HTMLElement[], open: () => void): void {
  inner = currentHtml();
  for (const v of list) {
    views.push(v);
    ensure(v);
    // 中身を描き直してボタンが消えたら、付け直す
    new MutationObserver(() => {
      if (!v.querySelector(':scope > .me-btn') || !v.querySelector(':scope > .rank-btn')) ensure(v);
    }).observe(v, { childList: true });
  }
  document.addEventListener('click', (e) => {
    const t = e.target as Element | null;
    if (t?.closest?.('.me-btn')) open();
    else if (t?.closest?.('.rank-btn')) void import('./ranking').then((m) => m.openRanking());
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
