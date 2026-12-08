// お知らせの一覧（全画面）。ホームの「お知らせ」と、左上のメニューの「お知らせ」（2026-12-08）から開く。

import { GUMI_CHANGE } from '../gumi';
import { NEWS, isNewNews, markNewsSeen } from '../news';
import { esc, html } from '../ui/dom';

const newsHtml = (): string =>
  NEWS.map(
    (n) => `
    <section class="sns-card news-card">
      <div class="news-head">${isNewNews(n.id) ? '<span class="news-new">NEW</span>' : ''}<span class="news-date">${esc(n.date.replaceAll('-', '/'))}</span></div>
      <div class="news-title">${esc(n.title)}</div>
      <ul class="news-items">${n.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </section>`,
  ).join('');

/** 開く。onClose：閉じたあと（ホームの描き直しなど） */
export function openNewsPage(onClose?: () => void): void {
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
    onClose?.();
  };
  markNewsSeen();
  document.dispatchEvent(new CustomEvent(GUMI_CHANGE)); // しるし（赤い点）を直す
}
