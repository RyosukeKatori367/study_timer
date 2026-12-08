// 新しいタグのお知らせ（2026-12-08、ユーザーの指示「次ガチャタブ開いたら画面に新タグ追加のアナウンス」）。
// ストア（ガチャ）を開いたとき、まだ見ていなければ1回だけ（この端末で）、まん中にカードで出す。
// 次に新しいタグを足したら、BATCHES の頭に足す。前のお知らせを見た人には、そのあとに足したタグだけ出す。

import { ui } from '../sfx';
import { STARS, TAG_ITEMS } from '../styles';
import { tagById, tagHtml } from '../tags';
import { html } from '../ui/dom';
import { rarityTag } from './styleparts';

/** 新しい順 */
const BATCHES: { id: string; tags: string[]; submitted?: boolean }[] = [
  // submitted：ユーザーの応募で足したタグ（アナウンスにそう書く）
  // owe:おうぇ（★6、ユーザーの応募）は 2026-12-08 に取りやめた（ユーザーの指示）。見た人の目印に id だけ残す
  { id: '2026-12-08c', tags: [] },
  { id: '2026-12-08b', tags: ['to'] },
  { id: '2026-12-08', tags: ['zenkoku5', 'jiinius', 'nijuu', 'taiikukai', 'ri', 're'] },
];
const UNTIL = new Date(2027, 0, 8).getTime();
const SUBMITTED = new Set(BATCHES.filter((b) => b.submitted).flatMap((b) => b.tags));
const SEEN = 'studytimer:newTags';

/** まだ見ていないタグ（新しい順）。覚えられない端末では出さない */
function unseenTags(): string[] {
  let last: string | null;
  try {
    last = localStorage.getItem(SEEN);
  } catch {
    return [];
  }
  const i = BATCHES.findIndex((b) => b.id === last);
  return BATCHES.slice(0, i === -1 ? BATCHES.length : i)
    .flatMap((b) => b.tags)
    .filter((t) => tagById(t));
}
const seen = (): boolean => unseenTags().length === 0;

/** ストアを開いたときに呼ぶ。ほかの全画面のお知らせやガチャが出ているときは、次に開いたときにする */
export function maybeNewTagsIntro(): void {
  if (seen() || Date.now() > UNTIL) return;
  if (!document.querySelector('.view.active[data-view="store"]')) return;
  if (document.querySelector('.fes-intro, .fes-result, .season-intro, .one-intro, .nt-intro, .fullpage, #sheet .sheet-panel, #gacha, .rv-shape, #menu')) return;
  playNewTagsIntro();
}

export function playNewTagsIntro(): void {
  const tags = unseenTags();
  if (!tags.length) return;
  try {
    localStorage.setItem(SEEN, BATCHES[0].id);
  } catch {
    /* 覚えられなければ、次もまた出る */
  }
  // 高いレア度から
  const rows = [...tags]
    .sort((a, b) => STARS[TAG_ITEMS.find((x) => x.tag === b)?.rarity ?? 'N'] - STARS[TAG_ITEMS.find((x) => x.tag === a)?.rarity ?? 'N'])
    .map((id, i) => {
      const def = tagById(id);
      const item = TAG_ITEMS.find((x) => x.tag === id);
      if (!def || !item) return '';
      const sub = [
        def.unique ? '世界で1人だけ（最初に引いた人のもの）' : '',
        SUBMITTED.has(id) ? 'このタグはユーザーの応募により追加されました' : '',
      ].filter(Boolean);
      return `<div class="nt-row" style="--i:${i}"><span class="nt-tag">${tagHtml(def)}</span>${rarityTag(item.rarity)}${
        sub.length ? `<small class="nt-sub">${sub.join('<br>')}</small>` : ''
      }</div>`;
    })
    .join('');
  const host = html(`
    <div class="nt-intro" role="dialog" aria-modal="true" aria-label="新しいタグ">
      <div class="nt-card">
        <button type="button" class="nt-x" aria-label="閉じる">×</button>
        <div class="nt-kicker">NEW</div>
        <div class="nt-head">新しいタグが ${tags.length}種類</div>
        <div class="nt-list">${rows}</div>
        <p class="nt-note">グミガチャで出ます${tags.includes('to') ? '<br>「しがない〇〇徒」の〇〇に好きな文字を入れられます（例：しがない数学徒）' : ''}</p>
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
    // まわりを押しても閉じない（まちがえて閉じる人が多かった。2026-12-08）。OK か × だけ
    if (t.closest('.nt-ok, .nt-x')) close();
  });
}
