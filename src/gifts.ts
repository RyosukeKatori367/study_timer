// 運営からの配布（全員にグミを配る）。時計タブの右上の🎁（プレゼント）で受け取る（2026-12-08 まではホームのいちばん上）。
// 台帳のキーは p:<id>。同じキーは1回だけなので、ログインしていれば端末を変えても2回はもらえない。
// 配るときは GIFTS に足す（期限 until を過ぎたら出さない）。決まった人だけに配るときは uids（2026-12-15〜）。

import { earn, hasEntry } from './gumi';
import { dateKey } from './cloud/model';
import { settings } from './store';
import { cloudUser } from './cloud/account';

export interface Gift {
  id: string;
  amount: number;
  title: string;
  /** 受け取れる最後の日（含む） */
  until: string;
  /** この人たちだけ（Firebase の UID。ログインしているときだけ出る）。なければ全員 */
  uids?: string[];
}

export const GIFTS: Gift[] = [
  // 2026-12-24（ユーザーの指示）：シーズンとランクを閉じるお知らせ（src/pages/closing-intro.ts）といっしょに、全員に。
  // 額が大きいので、一覧のいちばん上に出す
  { id: '20261224', amount: 20000, title: '20000グミ（スタプラで良くね）', until: '2027-01-31' },
  { id: '20261129', amount: 1000, title: '1000グミ（アップデート記念）', until: '2026-12-31' },
  // 2026-12-01（ユーザーの指示）：新しいガチャの演出の記念
  { id: '20261201', amount: 1000, title: '1000グミ（ガチャ演出リニューアル記念）', until: '2026-12-31' },
  // 2026-12-08（ユーザーの指示）：ガチャの内容のアップデート記念
  { id: '20261208', amount: 2000, title: '2000グミ（ガチャ内容アップデート記念）', until: '2026-12-31' },
  // 2026-12-15（ユーザーの指示）：1人だけに20000グミ
  { id: '20261215u1', amount: 20000, title: '20000グミ（運営から）', until: '2027-01-31', uids: ['1Mvm4nthDbWXOeqjGYpAODn1vhv1'] },
  // 2026-12-16（ユーザーの指示「1000グミ配布」）：全員に。名前は Claude がつけた（前の日にランクを始めたので）
  { id: '20261216', amount: 1000, title: '1000グミ（ランク開始記念）', until: '2026-12-31' },
];

const key = (g: Gift) => `p:${g.id}`;

/** 今受け取れる配布 */
export function openGifts(now = Date.now()): Gift[] {
  const day = dateKey(now, settings.dayBoundaryMin);
  const uid = cloudUser()?.uid;
  return GIFTS.filter((g) => day <= g.until && !hasEntry(key(g)) && (!g.uids || (!!uid && g.uids.includes(uid))));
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
