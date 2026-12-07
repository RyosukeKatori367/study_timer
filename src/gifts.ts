// 運営からの配布（全員にグミを配る）。時計タブの右上の🎁（プレゼント）で受け取る（2026-12-08 まではホームのいちばん上）。
// 台帳のキーは p:<id>。同じキーは1回だけなので、ログインしていれば端末を変えても2回はもらえない。
// 配るときは GIFTS に足す（期限 until を過ぎたら出さない）。

import { earn, hasEntry } from './gumi';
import { dateKey } from './cloud/model';
import { settings } from './store';

export interface Gift {
  id: string;
  amount: number;
  title: string;
  /** 受け取れる最後の日（含む） */
  until: string;
}

export const GIFTS: Gift[] = [
  { id: '20261129', amount: 1000, title: '1000グミ（アップデート記念）', until: '2026-12-31' },
  // 2026-12-01（ユーザーの指示）：新しいガチャの演出の記念
  { id: '20261201', amount: 1000, title: '1000グミ（ガチャ演出リニューアル記念）', until: '2026-12-31' },
  // 2026-12-08（ユーザーの指示）：ガチャの内容のアップデート記念
  { id: '20261208', amount: 2000, title: '2000グミ（ガチャ内容アップデート記念）', until: '2026-12-31' },
];

const key = (g: Gift) => `p:${g.id}`;

/** 今受け取れる配布 */
export function openGifts(now = Date.now()): Gift[] {
  const day = dateKey(now, settings.dayBoundaryMin);
  return GIFTS.filter((g) => day <= g.until && !hasEntry(key(g)));
}

/** 1つ受け取る。もらえたグミ */
export function claimGift(id: string, now = Date.now()): number {
  const g = openGifts(now).find((x) => x.id === id);
  return g && earn(key(g), g.amount) ? g.amount : 0;
}

/** まとめて受け取る。もらえたグミ */
export function claimGifts(now = Date.now()): number {
  let total = 0;
  for (const g of openGifts(now)) if (earn(key(g), g.amount)) total += g.amount;
  return total;
}

export const giftName = (k: string): string | undefined => GIFTS.find((g) => key(g) === k)?.title;
