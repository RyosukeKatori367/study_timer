// 期間限定のもの（ピックアップ）。2026-12-25 にガチャを廃止したので、期間のあいだだけ交換所に並べる（引くページはなくした）。

import { activeBanner, activeBanners } from "../banners";
import { fmtGumi } from "../gumi";
import { md } from "../seasons";
import { priceOf } from "../shop";
import { STARS, isOwned, limitedItems } from "../styles";
import { esc } from "../ui/dom";
import { previewHtml, rarityTag } from "./styleparts";

/** 今並んでいる期間限定のもの（なければ undefined。スタイルの説明に使う） */
export const limitedBanner = activeBanner;

/** 交換所のいちばん上に出す、期間限定のもの（まだ持っていないものだけ。なければ空） */
export function limitedShop(): string {
  return activeBanners()
    .map((b) => {
      const items = limitedItems(b.id)
        .filter((x) => !isOwned(x.id))
        .sort((x, y) => STARS[x.rarity] - STARS[y.rarity]);
      if (!items.length) return "";
      return `
    <section class="sns-card exch lim-shop">
      <div class="ev-card-head"><span>${esc(b.title)}</span><span class="head-note">${md(b.end)}まで</span></div>
      <div class="style-grid">${items
        .map(
          (x) => `
        <button type="button" class="style-tile" data-id="${esc(x.id)}" aria-label="${esc(x.name)}を交換">
          <span class="style-prev">${previewHtml(x)}</span>
          <span class="style-name">${esc(x.name)}</span>
          <span class="style-price">${fmtGumi(priceOf(x) ?? 0)}</span>
          ${rarityTag(x.rarity)}
        </button>`,
        )
        .join("")}</div>
    </section>`;
    })
    .join("");
}
