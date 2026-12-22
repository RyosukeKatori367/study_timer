// ガチャの履歴（2026-12-22、ユーザーの希望「ガチャ履歴見れるようにして、当たったものも」）。ストアのガチャの「履歴 ›」から全画面で開く。
// 上：引いた回数・使ったグミ・★5以上の回数・出たもののレア度の帯グラフ
// 下：1回ごと（10連は10個まとめて）に、日時・どのガチャか・出たもの（見本・星・名前・NEW／かぶり／天井）
// 出たものの記録は 2026-12-22 から（shop.ts の logDraws）。それより前のガチャは回数と日付だけ

import { fmtGumi, gachaLog, type GachaDraw } from "../gumi";
import { PICKUPS } from "../banners";
import { seasonsUntil } from "../seasons";
import { STARS, currentTheme, itemById, type Rarity } from "../styles";
import { esc, html } from "../ui/dom";
import { paintPatterns, previewHtml, rarityTag } from "./styleparts";

const KIND: Record<string, string> = {
  theme: "テーマ",
  pattern: "模様",
  tag: "タグ",
  perk: "特典",
};
const RAR: Rarity[] = ["N", "R", "SR", "SSR", "UR", "LEGEND"];
const PAGE = 30;

const when = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function bannerName(id?: string): string {
  if (!id) return "グミガチャ";
  const p = PICKUPS.find((x) => x.id === id);
  if (p) return `ピックアップ「${p.title}」`;
  const s = seasonsUntil("2030-12-31").find((x) => x.id === id);
  if (s) return `期間限定「${s.title ?? s.name}」`;
  return "期間限定ガチャ";
}

const rarityOf = (id: string): Rarity => itemById(id)?.rarity ?? "N";

export function openGachaHistory(): void {
  document.getElementById("gacha-history")?.remove();
  const root = html(
    '<div id="gacha-history" class="fullpage" role="dialog" aria-modal="true" aria-label="ガチャの履歴"></div>',
  );
  document.getElementById("app")!.append(root);
  const all = gachaLog();
  let onlyRare = false;
  let shown = PAGE;

  const summary = () => {
    const total = all.reduce((t, d) => t + d.n, 0);
    const spent = all.reduce((t, d) => t + Math.max(0, d.cost), 0);
    const pulls = all.flatMap((d) => d.pulls ?? []);
    const count = Object.fromEntries(RAR.map((r) => [r, 0])) as Record<
      Rarity,
      number
    >;
    for (const p of pulls)
      count[rarityOf(p.item)] = (count[rarityOf(p.item)] ?? 0) + 1;
    const top = count.UR + count.LEGEND;
    const fresh = pulls.filter((p) => !p.dupe).length;
    const max = Math.max(1, pulls.length);
    return `
      <div class="sns-card gh-sum">
        <div class="gh-stats">
          <div><b>${fmtGumi(total)}</b><small>回引いた</small></div>
          <div><b>${fmtGumi(spent)}</b><small>グミ使った</small></div>
          <div><b>${top}</b><small>★5以上</small></div>
        </div>
        ${
          pulls.length
            ? `<div class="gh-bar" aria-hidden="true">${RAR.filter(
                (r) => count[r],
              )
                .map(
                  (r) =>
                    `<i class="gh-r-${r}" style="flex:${count[r] / max}"></i>`,
                )
                .join("")}</div>
               <div class="gh-legend">${RAR.map((r) => `<span>${rarityTag(r)}<b>${count[r]}</b></span>`).join("")}</div>
               <p class="gh-note">記録のある ${pulls.length}個のうち、新しく手に入れたのは ${fresh}個。出たものの記録は 12/22 からです</p>`
            : '<p class="gh-note">出たものの記録は 12/22 から残ります。これから引いたガチャで、何が出たか見られます</p>'
        }
      </div>`;
  };

  const drawCard = (d: GachaDraw): string => {
    const pulls = (d.pulls ?? []).map((p, i) => ({
      ...p,
      i,
      r: rarityOf(p.item),
    }));
    const list = onlyRare ? pulls.filter((p) => STARS[p.r] >= 4) : pulls;
    const best = pulls.reduce((m, p) => Math.max(m, STARS[p.r]), 0);
    return `
      <section class="sns-card gh-draw${best >= 5 ? " gh-hot" : ""}">
        <div class="gh-head">
          <span><b>${esc(bannerName(d.banner))}</b>${d.n === 10 ? "<em>10連</em>" : ""}</span>
          <small>${when(d.at)}・${fmtGumi(d.cost)}グミ</small>
        </div>
        <div class="gh-grid">${list
          .map((p) => {
            const item = itemById(p.item);
            if (!item)
              return `<div class="gh-cell"><span class="gh-prev"></span><small>（なくなったアイテム）</small></div>`;
            return `
              <div class="gh-cell gh-r-${p.r}${p.dupe ? " dupe" : ""}">
                <span class="gh-prev">${previewHtml(item)}</span>
                ${rarityTag(p.r)}
                <span class="gh-name">${esc(item.name)}</span>
                <small>${KIND[item.kind] ?? ""}${p.pity ? '・<b class="gh-pity">天井</b>' : ""}</small>
                ${p.dupe ? '<i class="gh-badge dupe">かぶり</i>' : '<i class="gh-badge new">NEW</i>'}
              </div>`;
          })
          .join("")}</div>
      </section>`;
  };

  const render = () => {
    const y = root.scrollTop;
    const withPulls = all.filter(
      (d) =>
        d.pulls &&
        (!onlyRare || d.pulls.some((p) => STARS[rarityOf(p.item)] >= 4)),
    );
    const old = all.filter((d) => !d.pulls);
    const oldCount = old.reduce((t, d) => t + d.n, 0);
    const page = withPulls.slice(0, shown);
    root.innerHTML = `
      <div class="sns gh">
        <div class="sns-head">
          <button type="button" class="sns-back" data-close aria-label="閉じる">×</button>
          <div class="sns-head-title">ガチャの履歴</div>
          <span class="sns-head-side"></span>
        </div>
        ${summary()}
        <div class="sns-seg small" role="group" aria-label="出すもの">
          <button type="button" data-f="all" aria-pressed="${!onlyRare}">すべて</button>
          <button type="button" data-f="rare" aria-pressed="${onlyRare}">★4以上だけ</button>
        </div>
        ${page.map(drawCard).join("")}
        ${withPulls.length > shown ? `<button type="button" class="btn dark" data-more>もっと見る（あと${withPulls.length - shown}回）</button>` : ""}
        ${!withPulls.length && !old.length ? '<p class="sns-lead">まだガチャを引いていません</p>' : ""}
        ${!withPulls.length && onlyRare && all.some((d) => d.pulls) ? '<p class="sns-lead">記録のあるガチャでは、★4以上はまだ出ていません</p>' : ""}
        ${
          old.length
            ? `<div class="sns-card gh-old"><b>12/22 より前のガチャ</b><span>${old.length}回・${fmtGumi(oldCount)}個ぶん（${when(old[old.length - 1].at).split(" ")[0]}〜${when(old[0].at).split(" ")[0]}）</span><small>このころは、何が出たかを記録していませんでした</small></div>`
            : ""
        }
      </div>`;
    paintPatterns(root, currentTheme().light);
    root.scrollTop = y;
    root.querySelector<HTMLElement>("[data-close]")!.onclick = () =>
      root.remove();
    root.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => {
      b.onclick = () => {
        onlyRare = b.dataset.f === "rare";
        shown = PAGE;
        render();
      };
    });
    root
      .querySelector<HTMLElement>("[data-more]")
      ?.addEventListener("click", () => {
        shown += PAGE;
        render();
      });
  };
  render();
}
