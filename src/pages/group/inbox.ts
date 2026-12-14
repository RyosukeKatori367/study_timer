// 返信の受信箱（2026-12-03、ユーザーの希望）。自分の投稿に返信が来たら、グループタブの右上の受信箱と、
// 下のメニューのグループに赤い点。押すと返信の一覧、押すとその投稿の返信の画面へ。データは src/cloud/inbox.ts。

import { api } from '../../cloud/api';
import { USER_CHANGE } from '../../cloud/account';
import type { InboxItem } from '../../cloud/inbox';
import { esc, html } from '../../ui/dom';
import { postTime } from './fmt';
import { markSeen, seenAt } from './groups';
import { postScreen } from './timeline';
import { noteScreen } from './board';
import { avatar, header, type Nav, type Screen } from './ui';

const KEY = 'inbox';
let items: InboxItem[] = [];
let stop: (() => void) | null = null;
let watchingUid: string | null = null;

const INBOX_SVG =
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13.5 6.2 5.6A1.5 1.5 0 0 1 7.6 4.5h8.8a1.5 1.5 0 0 1 1.4 1.1L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18Z"/><path d="M4 13.5h4.5l1.2 2.2h4.6l1.2-2.2H20"/></svg>';

/** まだ見ていない返信の数 */
export const unreadInbox = (): number => {
  const seen = seenAt(KEY);
  return items.filter((x) => x.at > seen && x.from !== api.user()?.uid).length;
};

/** 受信箱のボタン（数のしるしつき） */
export function inboxBtnHtml(): string {
  const n = unreadInbox();
  return `<button type="button" class="inbox-btn" data-inbox aria-label="受信箱${n ? `（新しい返信 ${n}件）` : ''}">${INBOX_SVG}<span class="inbox-n"${n ? '' : ' hidden'}>${n > 9 ? '9+' : n}</span></button>`;
}

/** 数を出し直す（ボタンと下のメニューの点） */
function paint(): void {
  const n = unreadInbox();
  document.querySelectorAll<HTMLElement>('.inbox-n').forEach((b) => {
    b.hidden = n === 0;
    b.textContent = n > 9 ? '9+' : String(n);
  });
  const nav = document.querySelector<HTMLElement>('nav button[data-view="group"]');
  if (!nav) return;
  let dot = nav.querySelector('.nav-dot.inbox');
  if (n && !dot) nav.append((dot = html('<span class="nav-dot inbox" aria-hidden="true"></span>')));
  if (!n) dot?.remove();
}

function restart(): void {
  const uid = api.user()?.uid ?? null;
  if (uid === watchingUid) return;
  stop?.();
  stop = null;
  items = [];
  watchingUid = uid;
  paint();
  if (!uid) return;
  void api
    .watchInbox((list) => {
      items = list;
      paint();
    })
    .then((s) => {
      if (watchingUid === uid) stop = s;
      else s();
    })
    .catch(() => undefined);
}

/** 起動したときに1回呼ぶ（ログインしていれば見張る） */
export function installInbox(): void {
  restart();
  document.addEventListener(USER_CHANGE, restart);
  // どの画面からでも、受信箱のボタンを押したら開く
  document.addEventListener('click', (e) => {
    if ((e.target as Element | null)?.closest?.('[data-inbox]')) document.dispatchEvent(new CustomEvent('inbox:open'));
  });
}

export async function inboxScreen(nav: Nav): Promise<Screen> {
  const el = html(`
    <div class="sns">
      ${header('受信箱', { back: true })}
      <div data-body></div>
    </div>`);
  const body = el.querySelector<HTMLElement>('[data-body]')!;
  const seenBefore = seenAt(KEY);
  const render = () => {
    const list = items.filter((x) => x.from !== api.user()?.uid);
    body.innerHTML = list.length
      ? `<p class="sns-lead">あなたの投稿・スレッドについた返信です</p>
        <div class="sns-card">${list
          .map(
            (x) => `
          <button type="button" class="inbox-row${x.at > seenBefore ? ' new' : ''}" data-open="${esc(x.id)}">
            ${avatar(x.icon, 36)}
            <span class="inbox-main">
              <span class="inbox-top"><b>${esc(x.name)}</b><span class="post-time">${esc(postTime(x.at))}・${esc(x.gname)}${x.k === 'b' ? '・掲示板' : ''}</span></span>
              <span class="inbox-text">${esc(x.text)}</span>
            </span>
          </button>`,
          )
          .join('')}</div>`
      : '<div class="sns-card sns-hero"><div class="sns-hero-title">まだ返信はありません</div><p class="sns-lead">あなたの投稿・スレッドに返信が来ると、ここに出ます</p></div>';
    body.querySelectorAll<HTMLElement>('[data-open]').forEach((b) => {
      b.onclick = () => {
        const x = items.find((y) => y.id === b.dataset.open);
        if (x) nav.push((n) => (x.k === 'b' ? noteScreen(n, x.gid, x.pid) : postScreen(n, x.gid, x.pid)));
      };
    });
  };
  render();
  // 開いたら読んだことにする
  markSeen(KEY);
  paint();
  const onChange = () => {
    render();
    markSeen(KEY);
    paint();
  };
  const t = window.setInterval(onChange, 30_000);
  return { el, dispose: () => window.clearInterval(t) };
}
