// 左上のハンバーガーメニュー（2026-12-07、ユーザーの指示。前は自分のアイコンとランキングのボタン）。
// 左から出てきて、ほかのところは暗くなる。暗いところを押すか、左へはらうと閉じる。

import { api } from '../cloud/api';
import { balance } from '../gumi';
import { claimableAchievements } from '../achievements';
import { ui } from '../sfx';
import { avatar } from './group/ui';
import { coinHtml } from './styleparts';
import { esc } from '../ui/dom';
import { NEWS, unseenNews } from '../news';

export interface MenuHooks {
  my: () => void;
  store: () => void;
  ranking: () => void;
  news: () => void;
  ach: () => void;
  materials: () => void;
  runcfg: () => void;
  settings: () => void;
  /** 新デザインに切り替える */
  design: () => void;
}

const ICON = {
  store: '<path d="M5.7 8.8h12.6l-1.1 10.4c-.1 1-.9 1.7-1.9 1.7H8.7c-1 0-1.8-.7-1.9-1.7Z"/><path d="M9 10.6V7.4a3 3 0 0 1 6 0v3.2"/>',
  rank: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3"/><path d="M12 13v4M8.5 20h7M10 17h4v3h-4z"/>',
  news: '<path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1Z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  ach: '<circle cx="12" cy="9" r="5.5"/><path d="M8.5 13.5 7 21l5-2.5 5 2.5-1.5-7.5"/>',
  mat: '<path d="M5 4.5h10.5A3.5 3.5 0 0 1 19 8v11.5H8.5A3.5 3.5 0 0 1 5 16V4.5Z"/><path d="M5 16a3.5 3.5 0 0 1 3.5-3.5H19M9 8h6"/>',
  run: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  design: '<circle cx="12" cy="12" r="4.4"/><path d="M12 2.8 20 7.4v9.2l-8 4.6-8-4.6V7.4Z"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
};
const svg = (d: string) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

let closing: (() => void) | null = null;

/** 開いていたら閉じる（戻るボタンなど） */
export function closeMenu(): void {
  closing?.();
}

export function openMenu(hooks: MenuHooks): void {
  if (closing) return;
  const u = api.user();
  const p = u ? api.cachedProfile() : null;
  const ready = claimableAchievements().length;
  const fresh = unseenNews();
  const items: [keyof MenuHooks, string, string, string][] = [
    // 2026-12-15：下のメニューのストアをランクに入れ替えたので、ストアはここから（ロビーができるまで）
    ['store', 'ストア', ICON.store, '交換所・ロッカー'],
    ['ranking', 'ランキング', ICON.rank, '週間・月間'],
    ['news', 'お知らせ', ICON.news, fresh ? `新しいお知らせ ${fresh}件` : NEWS[0]?.title ?? '運営からのお知らせ'],
    ['ach', '実績', ICON.ach, ready ? `${ready}個 受け取れます` : 'グミとタグがもらえる'],
    ['materials', '教材', ICON.mat, '追加・並べ替え・しまう'],
    ['runcfg', '計測画面', ICON.run, '文字盤・ボタンの並び・start の音'],
    ['settings', '設定', ICON.set, '外観・音・アカウント・データ'],
    ['design', '新デザインを試す', ICON.design, '作っている途中・いつでも戻せます'],
  ];
  const root = document.createElement('div');
  root.id = 'menu';
  root.innerHTML = `
    <div class="mn-scrim" data-close></div>
    <div class="mn-panel" role="dialog" aria-modal="true" aria-label="メニュー">
      <button type="button" class="mn-me" data-go="my" style="--i:0">
        ${p ? avatar(p.icon, 48) : '<span class="av guest" style="--s:48px" aria-hidden="true"><span>？</span></span>'}
        <span class="mn-me-main">
          <b>${esc(p?.name ?? (u ? 'プロフィールを作る' : 'ゲスト'))}</b>
          <span>マイページ ›</span>
        </span>
      </button>
      <div class="mn-coin" style="--i:1">${coinHtml(balance())}</div>
      <div class="mn-list">
        ${items
          .map(
            ([k, name, icon, sub], i) => `
          <button type="button" class="mn-item mn-${k}" data-go="${k}" style="--i:${i + 2}">
            <span class="mn-icon">${svg(icon)}</span>
            <span class="mn-text"><b>${name}</b><small>${esc(sub)}</small></span>
            ${k === 'ach' && ready ? `<span class="mn-badge">${ready}</span>` : ''}${k === 'news' && fresh ? `<span class="mn-badge">${fresh}</span>` : ''}
          </button>`,
          )
          .join('')}
      </div>
    </div>`;
  document.body.append(root);
  const panel = root.querySelector<HTMLElement>('.mn-panel')!;
  const opener = document.activeElement as HTMLElement | null;

  const close = (then?: () => void) => {
    if (!closing) return;
    closing = null;
    root.classList.remove('open');
    panel.style.transform = '';
    document.removeEventListener('keydown', onKey);
    ui('tab');
    // 閉じはじめたら、次の画面を開いてよい（重なって見える方が速く感じる）
    then?.();
    setTimeout(() => root.remove(), 380);
    if (!then) opener?.focus?.();
  };
  closing = () => close();
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);

  root.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-close]')) return close();
    const go = t.closest<HTMLElement>('[data-go]')?.dataset.go as keyof MenuHooks | 'my' | undefined;
    if (go) close(() => hooks[go]());
  });

  // 左へはらって閉じる
  let sx = 0;
  let sy = 0;
  let dx = 0;
  let dragging = false;
  panel.addEventListener('pointerdown', (e) => {
    sx = e.clientX;
    sy = e.clientY;
    dx = 0;
    dragging = false;
  });
  panel.addEventListener('pointermove', (e) => {
    if (e.buttons === 0 && e.pointerType === 'mouse') return;
    const mx = e.clientX - sx;
    if (!dragging && Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(e.clientY - sy)) {
      dragging = true;
      panel.style.transition = 'none';
    }
    if (dragging) {
      dx = Math.min(0, mx);
      panel.style.transform = `translateX(${dx}px)`;
    }
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    panel.style.transition = '';
    if (dx < -60) close();
    else panel.style.transform = '';
  };
  panel.addEventListener('pointerup', end);
  panel.addEventListener('pointercancel', end);

  ui('open');
  // 次のフレームで開く（アニメーションのため）
  void root.offsetWidth;
  requestAnimationFrame(() => {
    root.classList.add('open');
    panel.querySelector<HTMLElement>('.mn-me')?.focus({ preventScroll: true });
  });
}
