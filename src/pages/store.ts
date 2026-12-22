// ストアのタブ。左右にスワイプして「ストア（ガチャ・交換所）」と「ロッカー（着替え）」を行き来する。
// ロッカーのジャンルのボタンは、今使っているもの（テーマ・模様・タグ・計測画面）の見た目にする。

import { claimFromResults, refreshUnique } from "../unique";
import { prefetchIntroVideos } from "./reveal";
import { bgSwatch, openBgBase } from "./bgbase";
import { cachedMine, cachedTracks, currentTrack, loadTracks } from "../music";
import { eqHtml, jacketHtml, openMusic } from "./music";
import { hasNamePerk, myNameStyle } from "../namestyle";
import { openNameStyle } from "./namestyle";
import { api } from "../cloud/api";
import { GUMI_CHANGE, balance, fmtGumi, kakera, pityCount } from "../gumi";
import { drawGacha } from "../shop";
import { settings } from "../store";
import {
  EXCHANGE_PRICE,
  GACHA10_COST,
  GACHA_COST,
  GACHA_ITEMS,
  KAKERA_UR_PRICE,
  PITY,
  STARS,
  currentPattern,
  currentTheme,
  isOwned,
  itemById,
  type Rarity,
  BG_BASES,
  bgBaseColor,
} from "../styles";
import { GRANTS_CHANGE } from "../grants";
import { shownTags, tagHtml } from "../tags";
import { faceById, facePreview, type FaceId } from "../ui/faces";
import { $, esc } from "../ui/dom";
import { toast } from "../ui/toast";
import { bannerHtml, paintBanners } from "./banner";
import { openGacha, openRates } from "./gacha";
import { openGachaHistory } from "./gacha-history";
import { bindLimitedEntries, limitedEntry } from "./limited";
import { LAYOUTS, openRunCfg } from "./runcfg";
import { offerExchange, openGenre, setTag } from "./style";
import {
  LOCK,
  coinHtml,
  jarSvg,
  paintPatterns,
  previewHtml,
  rarityTag,
} from "./styleparts";

export const STORE_SHOW = "store:show";

let pager: HTMLElement | null = null;
let page = 0;

// ---- ストア（ガチャ・交換所） ----

// ★6 は世界で1人だけのタグ（交換できない）だけになったので、交換所には ★5 まで（2026-12-08）
const SHOP_RARITIES: Rarity[] = ["N", "R", "SR", "SSR", "UR"];
let shopRarity: Rarity = "N";

function paintShop(el: HTMLElement): void {
  const have = balance();
  const owned = GACHA_ITEMS.filter((x) => isOwned(x.id)).length;
  const items = GACHA_ITEMS.filter(
    (x) => x.rarity === shopRarity && !isOwned(x.id),
  );
  const kk = kakera();
  const urLeft = GACHA_ITEMS.some((x) => x.rarity === "UR" && !isOwned(x.id));
  const pityLeft = Math.max(1, PITY - pityCount());
  // ★5・★6（かけらで交換）のときは、値段がかけら
  // 交換所の切り替えは6つ並ぶので、★は「★5」のように数字で（★を並べると枠からはみ出す。2026-12-07）
  const priceOf = (r: Rarity) =>
    r === "UR" || r === "LEGEND"
      ? `<span class="kk">◆${fmtGumi(KAKERA_UR_PRICE)}</span>`
      : fmtGumi(EXCHANGE_PRICE[r]!);
  el.innerHTML = `
    <div class="shop-coin">${coinHtml(have)}<span class="kakera-chip" title="かけら">◆ ${fmtGumi(kk)}</span></div>
    ${limitedEntry()}
    <section class="gacha-card shop-gacha">
      <div class="gacha-jar-mini">${jarSvg()}</div>
      <div class="gacha-info">
        <div class="gacha-title">グミガチャ</div>
        <div class="gacha-sub">テーマ・模様・タグのどれかが出ます。まだ持っていないものから選ばれます</div>
        <div class="gacha-buttons">
          <button type="button" class="gacha-btn" data-sfx="draw" data-draw="1" ${have < GACHA_COST ? "disabled" : ""}>1回<small>${GACHA_COST}グミ</small></button>
          <button type="button" class="gacha-btn ten" data-sfx="draw" data-draw="10" ${have < GACHA10_COST ? "disabled" : ""}>10回<small>${fmtGumi(GACHA10_COST)}グミ</small></button>
        </div>
        <div class="gacha-pity">${
          urLeft ||
          GACHA_ITEMS.some((x) => x.rarity === "LEGEND" && !isOwned(x.id))
            ? `★5以上まで <b>あと${pityLeft}回</b><small>（${PITY}回引くと必ず★5以上）</small>`
            : "★5 は全部持っています"
        }</div>
        <div class="gacha-progress"><span style="width:${(owned / GACHA_ITEMS.length) * 100}%"></span></div>
        <div class="gacha-foot">
          <span class="gacha-count">集めた ${owned} / ${GACHA_ITEMS.length}</span>
          <span class="gacha-links">
            <button type="button" class="gacha-rates" data-ghist>履歴 ›</button>
            <button type="button" class="gacha-rates" data-rates>排出確率 ›</button>
          </span>
        </div>
      </div>
    </section>
    <section class="sns-card exch">
      <div class="ev-card-head"><span>交換所</span><span class="head-note">ほしいものを直接</span></div>
      ${shopRarity === "UR" ? `<p class="sns-lead kk-lead">★5 は<b>かけら ◆${fmtGumi(KAKERA_UR_PRICE)}</b>で交換できます（今 ◆${fmtGumi(kk)}）。かけらは、ガチャでかぶるたびに ◆20 もらえます</p>` : ""}
      <div class="sns-seg small" role="group">
        ${SHOP_RARITIES.map(
          (r) =>
            `<button type="button" data-r="${r}" aria-pressed="${r === shopRarity}" aria-label="星${STARS[r]}">★${STARS[r]}<small>${priceOf(r)}</small></button>`,
        ).join("")}
      </div>
      ${
        items.length
          ? `<div class="style-grid">${items
              .map(
                (x) => `
            <button type="button" class="style-tile" data-id="${esc(x.id)}" aria-label="${esc(x.name)}を交換">
              <span class="style-prev">${previewHtml(x)}</span>
              <span class="style-name">${esc(x.name)}</span>
              <span class="style-price">${priceOf(x.rarity)}</span>
            </button>`,
              )
              .join("")}</div>`
          : `<p class="sns-lead">${rarityTag(shopRarity)} は全部持っています</p>`
      }
    </section>
    <p class="settings-foot">グミは勉強・ログインボーナス・クエスト・実績・イベントでたまります。★5 はかけら（◆）で交換できます。★6 のタグを手に入れると、名前の文字色・フォントも変えられます。手に入れたものは、左にスワイプしたロッカーで着替えられます</p>`;
  paintPatterns(el, currentTheme().light);
  el.querySelectorAll<HTMLElement>("[data-draw]").forEach((b) => {
    b.onclick = () => {
      const results = drawGacha(b.dataset.draw === "10" ? 10 : 1);
      if (!results) return toast("グミが足りません");
      // 世界で1人だけのタグが出たら、すぐ自分の名前を書く（早い者勝ち）
      claimFromResults(results);
      openGacha(results, setTag, () =>
        document.dispatchEvent(new CustomEvent("style:show")),
      );
    };
  });
  $("[data-rates]", el).onclick = openRates;
  $("[data-ghist]", el).onclick = openGachaHistory;
  bindLimitedEntries(el);
  el.querySelectorAll<HTMLElement>("[data-r]").forEach((b) => {
    b.onclick = () => {
      shopRarity = b.dataset.r as Rarity;
      paintShop(el);
    };
  });
  el.querySelectorAll<HTMLElement>(".style-tile").forEach((b) => {
    b.onclick = () => {
      const item = itemById(b.dataset.id!);
      if (item) void offerExchange(item);
    };
  });
}

// ---- ロッカー（着替え） ----

function paintLocker(el: HTMLElement): void {
  // 曲の一覧をまだ読んでいなければ、読んでから描き直す
  if (!cachedTracks().length && !cachedMine().length)
    void loadTracks().then(
      (t) =>
        (t.length || cachedMine().length) && el.isConnected && paintLocker(el),
    );
  const theme = currentTheme();
  const pattern = currentPattern();
  const face = faceById(settings.face);
  const layout = LAYOUTS.find((l) => l.id === settings.runLayout) ?? LAYOUTS[0];
  const uid = api.user()?.uid;
  const tags = uid ? shownTags(uid, api.cachedProfile()?.tag) : [];
  const nsOwned = hasNamePerk();
  const owned = GACHA_ITEMS.filter((x) => isOwned(x.id)).length;
  el.innerHTML = `
    <div class="locker-top"><span>集めた ${owned} / ${GACHA_ITEMS.length}</span>${coinHtml(balance())}</div>
    <div class="locker-grid">
      <button type="button" class="lk-tile lk-run" data-genre="run" aria-label="計測画面（${esc(face.name)}・${esc(layout.name)}）">
        <span class="lk-face" data-lkface="${face.id}"></span>
        <span class="lk-label"><b>計測画面</b><small>${esc(face.name)}・${esc(layout.name)}</small></span>
      </button>
      <button type="button" class="lk-tile has-tb" data-genre="theme" aria-label="テーマ（${esc(theme.name)}）">
        ${bannerHtml({ t: theme.id, p: "p:none" }, true)}
        <span class="lk-theme" style="--a:${esc(theme.light)};--b:${esc(theme.strong)}" aria-hidden="true"></span>
        <span class="lk-label"><b>テーマ</b><small>${esc(theme.name)}</small></span>
      </button>
      <button type="button" class="lk-tile" data-genre="pattern" aria-label="模様（${esc(pattern.name)}）">
        <span class="lk-pat">${previewHtml(pattern, true)}</span>
        <span class="lk-label"><b>模様</b><small>${esc(pattern.name)}</small></span>
      </button>
      <button type="button" class="lk-tile lk-tags" data-genre="tag" aria-label="タグ（${tags.length}つ付けています）">
        <span class="lk-tagbox">${tags.length ? tags.map((t) => tagHtml(t)).join("") : '<span class="lk-none">なし</span>'}</span>
        <span class="lk-label"><b>タグ</b><small>${uid ? `${tags.length}/3 付けている` : "ログインで付けられます"}</small></span>
      </button>
      <button type="button" class="lk-tile lk-ns${nsOwned ? " has-tb" : " locked"}" data-genre="namestyle" aria-label="名前の文字色・フォント">
        ${nsOwned ? bannerHtml({ t: theme.id, p: "p:none", ...myNameStyle() }, true) : ""}
        <span class="lk-nsbox"><span class="sns-row-title">${esc(api.cachedProfile()?.name ?? "Aa")}</span></span>
        <span class="lk-label"><b>名前の色・字体</b><small>${nsOwned ? "★6 のタグの特典" : `${LOCK} ★6 のタグの特典`}</small></span>
      </button>
      <button type="button" class="lk-tile lk-bgb" data-genre="bgbase" aria-label="背景のベースカラー">
        <span class="lk-bgbbox" style="${bgSwatch(bgBaseColor())}"></span>
        <span class="lk-label"><b>背景</b><small>${esc(BG_BASES.find((b) => b.id === settings.bgBase)?.name ?? "黒")}</small></span>
      </button>
      <button type="button" class="lk-tile lk-bgm" data-genre="music" aria-label="ロビーの音楽">
        <span class="lk-bgmbox">${jacketHtml(currentTrack(), cachedTracks().indexOf(currentTrack()!), 64)}${currentTrack() ? eqHtml() : ""}</span>
        <span class="lk-label"><b>BGM</b><small>${esc(currentTrack()?.name ?? "なし")}</small></span>
      </button>
    </div>
    <p class="settings-foot">押すと、そのジャンルの一覧を開きます。ボタンは、今使っているものの見た目です</p>`;
  paintBanners(el);
  paintPatterns(el, theme.light);
  el.querySelectorAll<HTMLElement>("[data-lkface]").forEach((x) =>
    x.append(facePreview(x.dataset.lkface as FaceId)),
  );
  el.querySelectorAll<HTMLElement>("[data-genre]").forEach((b) => {
    b.onclick = () => {
      const g = b.dataset.genre!;
      if (g === "run") openRunCfg("store");
      else if (g === "namestyle") openNameStyle();
      else if (g === "music") openMusic();
      else if (g === "bgbase") openBgBase();
      else openGenre(g as "theme" | "pattern" | "tag");
    };
  });
}

// ---- タブ ----

function setPage(i: number, smooth = true): void {
  page = i;
  if (!pager) return;
  pager.scrollTo({
    left: pager.clientWidth * i,
    behavior: smooth ? "smooth" : "instant",
  });
}

export function initStorePage(view: HTMLElement, back: () => void): void {
  view.innerHTML = `
    <div class="store-top">
      <button type="button" class="sns-back store-back" data-store-back aria-label="戻る">‹</button>
      <div class="sns-seg small store-seg" role="group" aria-label="ストアとロッカー">
        <button type="button" data-sp="0" aria-pressed="true">ストア</button>
        <button type="button" data-sp="1" aria-pressed="false">ロッカー</button>
      </div>
    </div>
    <div class="store-pager">
      <section class="store-page" data-shop aria-label="ストア"></section>
      <section class="store-page" data-locker aria-label="ロッカー"></section>
    </div>`;
  pager = $(".store-pager", view);
  // 2026-12-15：ストアは下のメニューから外して ≡ のメニューから開くので、戻るボタン
  $("[data-store-back]", view).onclick = back;
  const shop = $("[data-shop]", view);
  const locker = $("[data-locker]", view);
  const segs = [...view.querySelectorAll<HTMLElement>("[data-sp]")];
  const mark = () =>
    segs.forEach((b, i) => b.setAttribute("aria-pressed", String(i === page)));
  segs.forEach(
    (b, i) =>
      (b.onclick = () => {
        setPage(i);
        mark();
      }),
  );
  pager.addEventListener(
    "scroll",
    () => {
      const i = Math.round(pager!.scrollLeft / Math.max(1, pager!.clientWidth));
      if (i !== page) {
        page = i;
        mark();
      }
    },
    { passive: true },
  );
  const paint = () => {
    // 描き直しても、見ている位置はそのまま
    const ys = [shop.scrollTop, locker.scrollTop];
    paintShop(shop);
    paintLocker(locker);
    shop.scrollTop = ys[0];
    locker.scrollTop = ys[1];
  };
  const onShow = () => {
    paint();
    setPage(page, false);
    mark();
    // 世界で1人だけのタグの持ち主を読み直す（空いているものだけガチャに出す）
    void refreshUnique().then(
      () => view.classList.contains("active") && paint(),
    );
    // ガチャの動画を前もって端末に入れておく（ストアを開いたときに1回だけ）
    setTimeout(prefetchIntroVideos, 1500);
  };
  document.addEventListener(STORE_SHOW, onShow);
  document.addEventListener(
    GUMI_CHANGE,
    () => view.classList.contains("active") && paint(),
  );
  document.addEventListener("style:applied", () => paintLocker(locker));
  document.addEventListener(
    "style:show",
    () => view.classList.contains("active") && paint(),
  );
  document.addEventListener(GRANTS_CHANGE, () => paintLocker(locker));
  paint();
}

/** ストアを開いた状態にする（ホームのガチャから。このあとストアのタブを出す） */
export function openShop(): void {
  page = 0;
  setPage(0, false);
}

/** ロッカーを開いた状態にする（ジャンルの一覧から戻るとき） */
export function openLocker(): void {
  page = 1;
  setPage(1, false);
}
