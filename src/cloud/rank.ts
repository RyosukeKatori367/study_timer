// ランクの Firestore（src/rank.ts・src/rankflow.ts）。
// rank/{lid}/users/{uid}：{ tier, eph?, ms, name?, icon?, tag?, updatedAt }（自分の分だけ書ける。ランクはあとから変えられない）
//   ラダーが終わって3時間（記録を送れる時間）たつまでは、ほかの人の分は読めない（ルール）
// rank/{lid}/entries/{uid}：{ tier, at }（参加したしるし。だれでも読めるので、ラダーの途中でも人数だけわかる）

import { cloudUser } from './account';
import { fb } from './firebase';
import { shownAs } from './events';
import type { Icon } from './model';

export interface RankDoc {
  uid: string;
  tier: string;
  eph?: boolean;
  ms: number;
  name?: string;
  icon?: Icon;
  tag?: string;
}

/** 自分のそのラダーの文書（なければ null） */
export async function myRankDoc(lid: string): Promise<RankDoc | null> {
  const u = cloudUser();
  if (!u) return null;
  const { db, F } = await fb();
  const d = await F.getDoc(F.doc(db, 'rank', lid, 'users', u.uid));
  return d.exists() ? ({ uid: d.id, ...(d.data() as Omit<RankDoc, 'uid'>) } as RankDoc) : null;
}

/** そのラダーの同じランクの人全員（ラダーの結果が出たあとだけ読める） */
export async function rankBracket(lid: string, tier: string): Promise<RankDoc[]> {
  const { db, F } = await fb();
  const snap = await F.getDocs(F.query(F.collection(db, 'rank', lid, 'users'), F.where('tier', '==', tier)));
  return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<RankDoc, 'uid'>) }) as RankDoc);
}

/** そのラダーで同じランクに参加している人数（途中でも読める） */
export async function rankCount(lid: string, tier: string): Promise<number> {
  const { db, F } = await fb();
  const snap = await F.getCountFromServer(F.query(F.collection(db, 'rank', lid, 'entries'), F.where('tier', '==', tier)));
  return snap.data().count;
}

/** 自分の時間を送る。はじめて送るときは参加のしるしも作る */
export async function publishRank(lid: string, x: { tier: string; eph: boolean; ms: number }, first: boolean): Promise<void> {
  const u = cloudUser();
  if (!u) return;
  const { db, F } = await fb();
  const who = await shownAs();
  const data: Record<string, unknown> = { tier: x.tier, ms: x.ms, ...(x.eph ? { eph: true } : {}), ...(who ?? {}), updatedAt: F.serverTimestamp() };
  // 名前を出さないにしたとき・Ephemeral でなくなったときは消す（merge で残らないように）
  if (!who) Object.assign(data, { name: F.deleteField(), icon: F.deleteField(), tag: F.deleteField() });
  if (!x.eph) data.eph = F.deleteField();
  await F.setDoc(F.doc(db, 'rank', lid, 'users', u.uid), data, { merge: true });
  if (first) {
    try {
      await F.setDoc(F.doc(db, 'rank', lid, 'entries', u.uid), { tier: x.tier, at: F.serverTimestamp() });
    } catch (e) {
      // もうある（ほかの端末で作った）
      if ((e as { code?: string }).code !== 'permission-denied') throw e;
    }
  }
}

/** アカウントを消すときに、自分の分を消す */
export async function deleteMyRank(uid: string, lids: string[]): Promise<void> {
  const { db, F } = await fb();
  for (const lid of lids) {
    await F.deleteDoc(F.doc(db, 'rank', lid, 'entries', uid)).catch(() => undefined);
    await F.deleteDoc(F.doc(db, 'rank', lid, 'users', uid)).catch(() => undefined);
  }
}
