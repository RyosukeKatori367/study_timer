// 掲示板（2026-12-14、ユーザーの希望）。グループに1つ。1人1日1本スレッドを立てられて、だれでも返信できる。
// groups/{gid}/board/{uid_YYYYMMDD}（返信は replies）。返信がつくと lastAt が新しくなって上に上がる。
// スレッドを立てた人には、返信が受信箱に届く（inbox の k: 'b'）。

import type { Unsubscribe } from 'firebase/firestore';
import { settings } from '../store';
import { cloudUser } from './account';
import { fb } from './firebase';
import { boardDay, boardError, boardId, replyError, type BoardDoc, type BoardKind, type ReplyDoc } from './model';
import type { Reply } from './posts';
import { cachedProfile, getProfile } from './profile';

export type BoardNote = BoardDoc & {
  id: string;
  pending: boolean;
  /** 立てた時刻 */
  at: number;
  /** 最後に動いた時刻（立てた・返信がついた） */
  last: number;
};

type Stamp = { toMillis(): number } | undefined;

function me(): string {
  const u = cloudUser();
  if (!u) throw new Error('ログインしていません');
  return u.uid;
}

/** 自分の今日のスレッドの id（1日の区切りの設定に合わせる） */
export const myTodayId = (uid: string, now = Date.now()): string => boardId(uid, boardDay(now, settings.dayBoundaryMin));

function toNote(d: { id: string; data(o: { serverTimestamps: 'estimate' }): unknown; metadata: { hasPendingWrites: boolean } }): BoardNote {
  const x = d.data({ serverTimestamps: 'estimate' }) as BoardDoc & { createdAt?: Stamp; lastAt?: Stamp };
  const at = x.createdAt?.toMillis?.() ?? Date.now();
  return { ...x, id: d.id, pending: d.metadata.hasPendingWrites, at, last: x.lastAt?.toMillis?.() ?? at };
}

/** 掲示板（最後に動いた順に n 件）を見張る */
export async function watchNotes(gid: string, cb: (list: BoardNote[]) => void, n = 40): Promise<Unsubscribe> {
  const { db, F } = await fb();
  const q = F.query(F.collection(db, 'groups', gid, 'board'), F.orderBy('lastAt', 'desc'), F.limit(n));
  return F.onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => cb(snap.docs.map(toNote)),
    () => cb([]),
  );
}

/** スレッドを1つ見張る（消えたら null） */
export async function watchNote(gid: string, bid: string, cb: (n: BoardNote | null) => void): Promise<Unsubscribe> {
  const { db, F } = await fb();
  return F.onSnapshot(
    F.doc(db, 'groups', gid, 'board', bid),
    { includeMetadataChanges: true },
    (d) => cb(d.exists() ? toNote(d) : null),
    () => cb(null),
  );
}

/**
 * 今日のスレッドを立てる。もう立てていたら断る（1人1日1本）。
 * 立てたかどうかはサーバーで確かめる（オフラインのときは端末の分で）
 */
export async function putNote(gid: string, text: string, kind: BoardKind): Promise<void> {
  const err = boardError(text);
  if (err) throw new Error(err);
  const p = cachedProfile() ?? (await getProfile());
  if (!p) throw new Error('先にプロフィールを作ってください');
  const { db, F } = await fb();
  const uid = me();
  const day = boardDay(Date.now(), settings.dayBoundaryMin);
  const ref = F.doc(db, 'groups', gid, 'board', boardId(uid, day));
  const had = await F.getDoc(ref).catch(() => null);
  if (had?.exists()) throw new Error('今日のスレッドはもう立てました（明日また立てられます）');
  const body: BoardDoc = {
    uid,
    name: p.name,
    icon: p.icon,
    text: text.trim(),
    kind,
    day,
    likes: [],
    createdAt: F.serverTimestamp(),
    lastAt: F.serverTimestamp(),
  };
  // 届くのを待たない（オフラインでも立てられて、つながったときに送られる）
  void F.setDoc(ref, body).catch((e) => {
    console.warn('スレッドを立てられませんでした', e);
    if ((e as { code?: string }).code === 'permission-denied') {
      document.dispatchEvent(new CustomEvent('post:failed', { detail: '掲示板を使うにはルールの更新が必要です（少し待ってから開き直してください）' }));
    }
  });
}

/** 自分のスレッドを直す（中身と種類） */
export async function editNote(gid: string, bid: string, text: string, kind: BoardKind): Promise<void> {
  const err = boardError(text);
  if (err) throw new Error(err);
  const { db, F } = await fb();
  await F.updateDoc(F.doc(db, 'groups', gid, 'board', bid), { text: text.trim(), kind, edited: true });
}

/** いいねする・取り消す */
export async function likeNote(gid: string, bid: string, liked: boolean): Promise<void> {
  const { db, F } = await fb();
  await F.updateDoc(F.doc(db, 'groups', gid, 'board', bid), { likes: liked ? F.arrayUnion(me()) : F.arrayRemove(me()) });
}

/** スレッドを消す（立てた本人か、グループの作成者）。返信も一緒に消す */
export async function deleteNote(gid: string, bid: string): Promise<void> {
  const { db, F } = await fb();
  const replies = await F.getDocs(F.collection(db, 'groups', gid, 'board', bid, 'replies'));
  const batch = F.writeBatch(db);
  for (const d of replies.docs.slice(0, 498)) batch.delete(d.ref);
  batch.delete(F.doc(db, 'groups', gid, 'board', bid));
  await batch.commit();
}

/** スレッドに返信する。to：立てた人（自分以外なら受信箱にも入れる） */
export async function addNoteReply(gid: string, bid: string, text: string, to?: { uid: string; gname: string }): Promise<void> {
  const err = replyError(text);
  if (err) throw new Error(err);
  const p = cachedProfile() ?? (await getProfile());
  if (!p) throw new Error('先にプロフィールを作ってください');
  const { db, F } = await fb();
  const note = F.doc(db, 'groups', gid, 'board', bid);
  const ref = F.doc(F.collection(note, 'replies'));
  const send = (withInbox: boolean) => {
    const batch = F.writeBatch(db);
    batch.set(ref, { uid: me(), name: p.name, icon: p.icon, text: text.trim(), createdAt: F.serverTimestamp() });
    // 返信がついたスレッドは上に上がる
    batch.update(note, { replyCount: F.increment(1), lastReply: ref.id, lastAt: F.serverTimestamp() });
    if (withInbox && to) {
      batch.set(F.doc(db, 'inbox', to.uid, 'items', ref.id), {
        from: me(),
        name: p.name,
        icon: p.icon,
        text: text.trim().slice(0, 280),
        gid,
        pid: bid,
        rid: ref.id,
        gname: to.gname.slice(0, 40),
        k: 'b',
        createdAt: F.serverTimestamp(),
      });
    }
    void batch.commit().catch((e) => {
      if (withInbox && (e as { code?: string }).code === 'permission-denied') return send(false);
      console.warn('返信できませんでした', e);
    });
  };
  send(!!to && to.uid !== me());
}

/** スレッドの返信を見張る（古い順） */
export async function watchNoteReplies(gid: string, bid: string, cb: (list: Reply[]) => void): Promise<Unsubscribe> {
  const { db, F } = await fb();
  const q = F.query(F.collection(db, 'groups', gid, 'board', bid, 'replies'), F.orderBy('createdAt'));
  return F.onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) =>
      cb(
        snap.docs.map((d) => {
          const x = d.data({ serverTimestamps: 'estimate' }) as ReplyDoc & { createdAt?: Stamp };
          return { ...x, id: d.id, pending: d.metadata.hasPendingWrites, at: x.createdAt?.toMillis?.() ?? Date.now() };
        }),
      ),
    () => cb([]),
  );
}

/** スレッドの返信を消す（返信した本人か、グループの作成者） */
export async function deleteNoteReply(gid: string, bid: string, rid: string): Promise<void> {
  const { db, F } = await fb();
  const batch = F.writeBatch(db);
  batch.delete(F.doc(db, 'groups', gid, 'board', bid, 'replies', rid));
  batch.update(F.doc(db, 'groups', gid, 'board', bid), { replyCount: F.increment(-1), lastReply: rid });
  await batch.commit();
}

/** そのグループの自分のスレッドと返信を全部消す（アカウントを消すとき） */
export async function deleteMyNotes(gid: string): Promise<void> {
  const { db, F } = await fb();
  const uid = me();
  const col = F.collection(db, 'groups', gid, 'board');
  const mine = await F.getDocs(F.query(col, F.where('uid', '==', uid)));
  for (const d of mine.docs) await deleteNote(gid, d.id);
  const withReplies = await F.getDocs(F.query(col, F.where('replyCount', '>', 0)));
  for (const n of withReplies.docs) {
    const replies = await F.getDocs(F.query(F.collection(n.ref, 'replies'), F.where('uid', '==', uid)));
    for (const r of replies.docs) await deleteNoteReply(gid, n.id, r.id).catch(() => undefined);
  }
}
