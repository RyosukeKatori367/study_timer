// 交換所。グミが足りなければ何もしない。
// ガチャは 2026-12-25 に廃止した（ユーザーの指示）。引く処理（drawGacha・drawLimited）は、履歴の形の確かめとラボのためだけに残してある。アプリからは呼ばない。

import { activeBanner } from "./banners";

import { balance, newId, pityCount, spend, spendKakera } from "./gumi";
import { settings } from "./store";
import {
  EXCHANGE_PRICE,
  GACHA10_COST,
  GACHA_COST,
  KAKERA_PER_DUPE,
  KAKERA_UR_PRICE,
  PITY,
  exchangePrice,
  isOwned,
  isTopRarity,
  itemById,
  pickLimited,
  pickReward,
  type DrawResult,
  type StyleItem,
  isUniqueItem,
} from "./styles";

/** ガチャの履歴（2026-12-22、ユーザーの希望「ガチャ履歴見れるようにして、当たったものも」）：
 *  台帳に 0グミのしるし d:<ガチャの id>:<何番目>:<n=新しい・d=かぶり、p=天井>:<アイテムの id> を入れる（端末どうし・バックアップで合わさる）。
 *  期間限定は b:<ガチャの id>:<バナーの id> も。読むのは gumi.ts の gachaLog */
function logDraws(
  extra: Record<string, number>,
  id: string,
  results: DrawResult[],
): void {
  results.forEach((r, i) => {
    extra[
      `d:${id}:${i}:${r.dupe ? "d" : "n"}${r.pity ? "p" : ""}:${r.item.id}`
    ] = 0;
  });
}

/** ガチャを n 回引く。グミが足りなければ null。
 *  天井：★5以上が出ないまま PITY 回目なら★5以上。かぶりはグミのお返し＋かけら */
export function drawGacha(
  n: 1 | 10,
  rand: () => number = Math.random,
): DrawResult[] | null {
  const cost = n === 10 ? GACHA10_COST : GACHA_COST;
  if (balance() < cost) return null;
  const owned = new Set(settings.unlocked);
  const has = (id: string) => itemById(id)?.rarity === "BASE" || owned.has(id);
  const results: DrawResult[] = [];
  const hits: number[] = [];
  let since = pityCount();
  for (let i = 0; i < n; i++) {
    const r = pickReward(has, rand, since >= PITY - 1);
    if (isTopRarity(r.item.rarity)) {
      hits.push(i);
      since = 0;
    } else since++;
    if (r.dupe) r.kakera = KAKERA_PER_DUPE;
    results.push(r);
    if (!r.dupe) owned.add(r.item.id);
  }
  const id = newId();
  const extra: Record<string, number> = {};
  const refund = results.reduce((t, r) => t + r.refund, 0);
  if (refund) extra[`r:${id}`] = refund;
  const kk = results.reduce((t, r) => t + (r.kakera ?? 0), 0);
  if (kk) extra[`c:${id}`] = kk;
  for (const i of hits) extra[`h:${id}:${i}`] = 0;
  logDraws(extra, id, results);
  const key = spend(cost, `${n === 10 ? "G" : "g"}:${id}`, extra, {
    unlocked: [...owned],
  });
  return key ? results : null;
}

/** 期間限定ガチャを n 回引く（値段はいつものガチャと同じ）。グミが足りなければ null。かぶりはかけらも */
export function drawLimited(
  season: string,
  n: 1 | 10,
  rand: () => number = Math.random,
): DrawResult[] | null {
  const cost = n === 10 ? GACHA10_COST : GACHA_COST;
  const owned = new Set(settings.unlocked);
  const results: DrawResult[] = [];
  for (let i = 0; i < n; i++) {
    const r = pickLimited(season, (id) => owned.has(id), rand);
    if (r.dupe) r.kakera = KAKERA_PER_DUPE;
    results.push(r);
    if (!r.dupe) owned.add(r.item.id);
  }
  const id = newId();
  const extra: Record<string, number> = {};
  const refund = results.reduce((t, r) => t + r.refund, 0);
  if (refund) extra[`r:${id}`] = refund;
  const kk = results.reduce((t, r) => t + (r.kakera ?? 0), 0);
  if (kk) extra[`c:${id}`] = kk;
  logDraws(extra, id, results);
  extra[`b:${id}:${season}`] = 0;
  const key = spend(cost, `${n === 10 ? "K" : "k"}:${id}`, extra, {
    unlocked: [...owned],
  });
  return key ? results : null;
}

/** かけらで★5・★6と交換する。できたら true */
export function exchangeKakera(item: StyleItem): boolean {
  if (
    (item.rarity !== "UR" && item.rarity !== "LEGEND") ||
    item.limited ||
    isUniqueItem(item) ||
    isOwned(item.id)
  )
    return false;
  return spendKakera(KAKERA_UR_PRICE, `C:${item.id}`, {
    unlocked: [...settings.unlocked, item.id],
  });
}

/** 今いくらで交換できるか（できないものは undefined）。期間限定のものは、その期間のあいだだけ交換所に並ぶ */
export const priceOf = (item: StyleItem): number | undefined =>
  isUniqueItem(item)
    ? undefined
    : item.limited
      ? activeBanner(item.limited)
        ? EXCHANGE_PRICE[item.rarity]
        : undefined
      : exchangePrice(item);

/** 交換所で手に入れる。できたら true */
export function exchange(item: StyleItem): boolean {
  const price = priceOf(item);
  if (price === undefined || isOwned(item.id)) return false;
  return (
    spend(
      price,
      `x:${item.id}`,
      {},
      { unlocked: [...settings.unlocked, item.id] },
    ) !== null
  );
}
