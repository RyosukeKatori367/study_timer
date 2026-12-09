// グミガチャの演出（全画面）と、排出確率のページ。

import { uniqueOwner } from '../unique';
import * as sfx from '../sfx';
import {
  GACHA10_COST,
  GACHA_COST,
  GACHA_ITEMS,
  UNIQUE_ITEMS,
  isUniqueItem,
  type TagItem,
  GACHA_RARITIES,
  KAKERA_PER_DUPE,
  KAKERA_UR_PRICE,
  PITY,
  REFUND,
  RARITY_RATE,
  FIXED_RARITIES,
  currentRates,
  currentTheme,
  isOwned,
  useStyle,
  type DrawResult,
  type Rarity,
  type StyleItem,
} from '../styles';
import { pityCount } from '../gumi';
import { $, esc, html } from '../ui/dom';
import { toast } from '../ui/toast';
import { openNameStyle } from './namestyle';
import { playReveal } from './reveal';
import { KIND_NAME, paintPatterns, previewHtml, rarityTag, starsOf } from './styleparts';

const ORDER: Rarity[] = ['N', 'R', 'SR', 'SSR', 'UR', 'LEGEND'];

/** ★5・★6 を引いたときのひとこと */
const bigWin = (r: Rarity): string =>
  r === 'UR'
    ? '<div class="g-secret">★5！ 0.3%を引きました</div>'
    : r === 'LEGEND'
      ? '<div class="g-secret gold">★6！ 0.05%を引きました</div>'
      : '';

/** タグを付ける（スタイルのページから渡してもらう。ログインやプロフィールのことはそちらで） */
export type SetTag = (tag: string) => Promise<void>;

/** 引いたあと：★ごとの動画（あれば）→ 1つずつ出た後の演出（reveal.ts）→ 10連はまとめ。
 *  2026-12-01 から（ユーザーの指示。前の「びんが揺れる → グミが落ちる → タップで開ける」はやめた） */
export function openGacha(results: DrawResult[], setTag: SetTag, onDone: () => void): void {
  const many = results.length > 1;
  let toSummary = false;
  const summary = () => {
    toSummary = true;
    showSummary(results, onDone);
  };
  void playReveal(results, {
    onSkip: many ? summary : undefined,
    onClose: () => {
      if (!toSummary) onDone();
    },
    onEnd: ({ host, foot, close }) => {
      if (many) {
        foot.innerHTML = '<div class="rv-next">タップしてまとめを見る</div>';
        host.addEventListener(
          'pointerdown',
          () => {
            toSummary = true;
            close();
            showSummary(results, onDone);
          },
          { once: true },
        );
        return;
      }
      const { item, dupe } = results[0];
      // ★6 のタグ（世界で1人だけ）には、名前の文字色・フォントが付く（2026-12-08）
      const perk = !dupe && item.kind === 'tag' && item.rarity === 'LEGEND';
      foot.innerHTML = `
        ${perk ? '<p class="rv-perk">名前の文字色・フォントも変えられるようになりました<button type="button" class="head-link" data-ns>設定する ›</button></p>' : ''}
        <div class="rv-buttons">
          <button type="button" class="btn ghost" data-close>閉じる</button>
          ${dupe ? '' : `<button type="button" class="btn primary" data-use>${item.kind === 'tag' ? '付けてみる' : item.kind === 'perk' ? '設定する' : '使ってみる'}</button>`}
        </div>`;
      foot.querySelector<HTMLElement>('[data-close]')!.onclick = close;
      foot.querySelector<HTMLElement>('[data-ns]')?.addEventListener('click', () => {
        close();
        openNameStyle();
      });
      const use = foot.querySelector<HTMLElement>('[data-use]');
      if (use)
        use.onclick = () => {
          close();
          if (item.kind === 'tag') return void setTag(item.tag);
          if (item.kind === 'perk') return openNameStyle();
          useStyle(item);
          toast(`「${item.name}」にしました`);
        };
    },
  });
}

/** 10連のまとめ（5列×2、NEW とかぶりのお返し） */
function showSummary(results: DrawResult[], onDone: () => void): void {
  const best = results.reduce<Rarity>((b, r) => (ORDER.indexOf(r.item.rarity) > ORDER.indexOf(b) ? r.item.rarity : b), 'N');
  const host = html(`
    <div id="gacha" class="g-open g-many r-${best}" role="dialog" aria-modal="true" aria-label="グミガチャの結果">
      <div class="g-rays" aria-hidden="true"></div>
      <div class="g-result">${manyHtml(results, best)}</div>
    </div>`);
  document.body.append(host);
  paintPatterns(host, currentTheme().light);
  sfx.summary(
    results.map((r) => r.item.rarity),
    best,
  );
  $('[data-close]', host).addEventListener('click', () => {
    host.remove();
    onDone();
  });
}

function manyHtml(results: DrawResult[], best: Rarity): string {
  const fresh = results.filter((r) => !r.dupe).length;
  const refund = results.reduce((t, r) => t + r.refund, 0);
  const kk = results.reduce((t, r) => t + (r.kakera ?? 0), 0);
  const cells = results
    .map(
      (r, i) => `
      <div class="g-cell r-${r.item.rarity}${r.dupe ? ' dupe' : ''}" style="animation-delay:${0.08 * i}s">
        <span class="g-cell-prev">${previewHtml(r.item)}</span>
        <span class="g-cell-name">${esc(r.item.name)}</span>
        <span class="g-cell-foot">${rarityTag(r.item.rarity)}${r.dupe ? `<small>+${r.refund}</small>` : '<b>NEW</b>'}</span>
      </div>`,
    )
    .join('');
  return `
    <div class="g-rarity small">${starsOf(best)}</div>
    ${bigWin(best)}
    <div class="g-multi">${cells}</div>
    <div class="g-kind">新しく ${fresh}個${refund ? `・かぶりのお返し <b class="g-refund">${refund}グミ</b>` : ''}${kk ? `・かけら <b class="g-refund">◆${kk}</b>` : ''}</div>
    <div class="g-buttons"><button type="button" class="btn primary" data-close>閉じる</button></div>`;
}

// ---- 排出確率 ----

const RARITY_NOTE: Record<string, string> = {
  N: '2色のテーマ・よくある模様',
  R: 'やわらかいグラデーション・和柄や小物の模様',
  SR: 'あざやかなグラデーション・動物や理科の模様',
  SSR: '特別なグラデーション・文字や宇宙の模様',
  UR: '名前の横に出る、光が流れる四字熟語のタグ',
  LEGEND: '世界で1人だけのタグ（名前の文字色・フォントも変えられるようになる）',
};

const pct = (p: number): string => (p === 0 ? '0%' : p < 0.1 ? `${p.toFixed(2)}%` : p < 1 ? `${p.toFixed(2)}%` : `${p.toFixed(1)}%`);

export function openRates(): void {
  const now = currentRates();
  const host = html('<div class="fullpage" role="dialog" aria-modal="true" aria-label="排出確率"></div>');
  const rows = GACHA_RARITIES.map((r) => {
    const all = GACHA_ITEMS.filter((x) => x.rarity === r);
    const left = all.filter((x) => !isOwned(x.id));
    return `<tr><td>${rarityTag(r)}</td><td>${RARITY_RATE[r]}%${FIXED_RARITIES.includes(r) ? '<small>固定</small>' : ''}</td><td>${left.length}/${all.length}</td><td class="now">${
      left.length ? pct(now.rarity[r] ?? 0) : 'そろった'
    }</td></tr>`;
  }).join('');
  const lists = GACHA_RARITIES.map((r) => {
    const items: StyleItem[] = [...GACHA_ITEMS, ...UNIQUE_ITEMS].filter((x) => x.rarity === r);
    return `
      <details class="rate-list">
        <summary>${rarityTag(r)}<span>${esc(RARITY_NOTE[r])}（${items.length}種）</span></summary>
        ${items
          .map((x) => {
            const uq = isUniqueItem(x);
            const name = `${esc(x.name)}<small>${uq ? '世界で1人のタグ' : KIND_NAME[x.kind]}</small>`;
            const owner = uq ? uniqueOwner((x as TagItem).tag) : undefined;
            const p = isOwned(x.id)
              ? '持っている'
              : owner
                ? `${esc(owner.name || 'だれか')}が持っている`
                : now.item.has(x.id)
                  ? pct(now.item.get(x.id) ?? 0)
                  : uq
                    ? '確かめられません'
                    : pct(0);
            return `<div class="rate-row${isOwned(x.id) ? ' owned' : ''}"><span>${name}</span><span>${p}</span></div>`;
          })
          .join('')}
      </details>`;
  }).join('');
  host.innerHTML = `
    <div class="sns">
      <div class="sns-head">
        <button type="button" class="sns-back" data-close aria-label="閉じる">×</button>
        <div class="sns-head-title">排出確率</div>
        <span class="sns-head-side"></span>
      </div>
      <div class="prose">
        <p>グミガチャは1回 ${GACHA_COST}グミ、10回 ${GACHA10_COST.toLocaleString()}グミです。テーマ・模様・タグのどれかが出ます。</p>
        <p><b>かぶりません。</b>出るのは、まだ持っていないものだけです。</p>
        <p>レア度は星の数（★1〜★6）です。★5（${RARITY_RATE.UR}%）と★6（${RARITY_RATE.LEGEND}%）は、集めても確率が変わりません。全部持つと出なくなります（かぶりません）。</p>
        <p>★1〜★4 は、残りの確率を「もとの確率 × まだ持っていない数の割合」で分けます。集めた星ほど出にくくなり、そろった星は出なくなります（そのぶん、ほかの星が出やすくなります）。星が決まったら、その星のまだ持っていないものから同じ確率で1つ。★1〜★4 が全部そろったあとだけ「かぶり」になり、グミが返ってきます（★1 ${REFUND.N}・★2 ${REFUND.R}・★3 ${REFUND.SR}・★4 ${REFUND.SSR}）。ベースカラーは、はじめから使えるのでガチャには出ません。</p>
        <p><b>天井：</b>★5以上が出ないまま ${PITY}回目を引くと、必ず★5以上（まだ持っていないものから）が出ます。そのときも★6は ${RARITY_RATE.LEGEND}% のままで、ほかは★5です。★5以上が出たら数え直し。今は<b>あと${Math.max(1, PITY - pityCount())}回</b>です（期間限定・ピックアップは数えません）。</p>
        <p><b>世界で1人だけのタグ（★6）：</b>${UNIQUE_ITEMS.length}種あり、それぞれ世界で1人しか持てません。ガチャでいちばん最初に引いた人のものになり、そのあとはだれのガチャにも出ません。かけらでは交換できません。ログインしていて、つながっているときだけ出ます。ほぼ同時にほかの人が引いていたら、かけら ◆${KAKERA_UR_PRICE.toLocaleString()} が返ってきます。</p>
        <p><b>かけら：</b>かぶるたびに、グミのお返しといっしょにかけら ◆${KAKERA_PER_DUPE}。◆${KAKERA_UR_PRICE.toLocaleString()} で、交換所で好きな★5と交換できます。</p>
      </div>
      <table class="rate-table">
        <thead><tr><th>星</th><th>もと</th><th>残り</th><th>今の確率</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="sns-note">今の確率は、あなたが次に引いたときの確率です${now.dupe ? '（★1〜★4 はそろったので、そのぶんはかぶりになります）' : ''}</p>
      <div class="sns-card rate-lists">${lists}</div>
      <p class="sns-note">1つずつの確率は、次に引くときにそれが出る確率です</p>
    </div>`;
  $('[data-close]', host).onclick = () => host.remove();
  $('#app').append(host);
}
