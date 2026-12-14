// 返信の受信箱（2026-12-03、ユーザーの希望「返信が来たらグループタブ右上あたりに受信箱」）。
// 自分の投稿に返信がつくと、返信した人が inbox/{自分}/items/{返信} に1件入れる（src/cloud/posts.ts の addReply）。

import type { Unsubscribe } from 'firebase/firestore';
import { cloudUser } from './account';
import { fb } from './firebase';
import type { Icon } from './model';

export interface InboxItem {
  id: string;
  from: string;
  name: string;
  icon: Icon;
  text: string;
  gid: string;
  pid: string;
  gname: string;
  /** 'b' なら掲示板のスレッドへの返信（pid はスレッドの id）。なければ投稿への返信 */
  k?: 'b';
  at: number;
}

/** 新しい順に n 件を見張る */
export async function watchInbox(cb: (list: InboxItem[]) => void, n = 30): Promise<Unsubscribe> {
  const u = cloudUser();
  if (!u) {
    cb([]);
    return () => undefined;
  }
  const { db, F } = await fb();
  const q = F.query(F.collection(db, 'inbox', u.uid, 'items'), F.orderBy('createdAt', 'desc'), F.limit(n));
  return F.onSnapshot(
    q,
    (snap) =>
      cb(
        snap.docs.map((d) => {
          const x = d.data({ serverTimestamps: 'estimate' }) as Omit<InboxItem, 'id' | 'at'> & { createdAt?: { toMillis(): number } };
          return { ...x, id: d.id, at: x.createdAt?.toMillis?.() ?? Date.now() };
        }),
      ),
    () => cb([]),
  );
}

/** 受信箱を空にする */
export async function clearInbox(ids: string[]): Promise<void> {
  const u = cloudUser();
  if (!u || !ids.length) return;
  const { db, F } = await fb();
  const batch = F.writeBatch(db);
  for (const id of ids.slice(0, 450)) batch.delete(F.doc(db, 'inbox', u.uid, 'items', id));
  await batch.commit();
}
