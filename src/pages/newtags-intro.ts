// 新しいタグのお知らせ（2026-12-08、ユーザーの指示「次ガチャタブ開いたら画面に新タグ追加のアナウンス」）。
// ストア（ガチャ）を開いたとき、まだ見ていなければ1回だけ（この端末で）、まん中にカードで出す。
// 次に新しいタグを足したら、BATCH の id と tags を変えればまた出る。

import { ui } from '../sfx';
import { TAG_ITEMS } from '../styles';
import { tagById, tagHtml } from '../tags';
import { html } from '../ui/dom';
import { rarityTag } from './styleparts';

const BATCH = { id: '2026-12-08', tags: ['zenkoku5', 'jiinius', 'nijuu', 'taiikukai', 'ri', 're'], until: new Date(2027, 0, 8).getTime() };
const SEEN = 'studytimer:newTags';

const seen = (): boolean => {
  try {
    return localStorage.getItem(SEEN) === BATCH.id;
  } catch {
    return true;
  }
};

/** ストアを開いたときに呼ぶ。ほかの全画面のお知らせやガチャが出ているときは、次に開いたときにする */
export function maybeNewTagsIntro(): void {
  if (seen() || Date.now() > BATCH.until) return;
  if (!document.querySelector('.view.active[data-view="store"]')) return;
  if (document.querySelector('.fes-intro, .fes-result, .season-intro, .one-intro, .nt-intro, .fullpage, #sheet .sheet-panel, #gacha, .rv-shape, #menu')) return;
  playNewTagsIntro();
}

export function playNewTagsIntro(): void {
  try {
    localStorage.setItem(SEEN, BATCH.id);
  } catch {
    /* 覚えられなければ、次もまた出る */
  }
  const rows = BATCH.tags
    .map((id, i) => {
      const def = tagById(id);
      const item = TAG_ITEMS.find((x) => x.tag === id);
      if (!def || !item) return '';
      return `<div class="nt-row" style="--i:${i}"><span class="nt-tag">${tagHtml(def)}</span>${rarityTag(item.rarity)}</div>`;
    })
    .join('');
  const host = html(`
    <div class="nt-intro" role="dialog" aria-modal="true" aria-label="新しいタグ">
      <div class="nt-card">
        <div class="nt-kicker">NEW</div>
        <div class="nt-head">新しいタグが ${BATCH.tags.length}種類</div>
        <div class="nt-list">${rows}</div>
        <p class="nt-note">グミガチャで出ます</p>
        <button type="button" class="btn primary nt-ok">OK</button>
      </div>
    </div>`);
  document.body.append(host);
  ui('open');
  const close = () => {
    host.classList.add('out');
    window.setTimeout(() => host.remove(), 260);
  };
  host.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t === host || t.closest('.nt-ok')) close();
  });
}
