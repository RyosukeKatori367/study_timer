// 投稿・タイムライン・いいね。
// 投稿はオフラインでも作れて、つながったときに送られる（送るまでは「送信待ち」として出せる）。

import type { Unsubscribe } from 'firebase/firestore';
import { materialColor } from '../colors';
import type { Session } from '../engine';
import { materialById } from '../store';
import { cloudUser } from './account';
import { fb } from './firebase';
import { postFromSession, replyError, type PostDoc, type PostOptions, type ReplyDoc } from './model';
import { cachedProfile, getProfile, savePostPrefs } from './profile';
import type { PhotoData } from '../ui/photo';

export type Post = PostDoc & {
  id: string;
  /** まだサーバーに届いていない（オフラインで投稿した） */
  pending: boolean;
  /** 投稿した時刻（届く前は端末の時刻で見積もる） */
  at: number;
};

function me(): string {
  const u = cloudUser();
  if (!u) throw new Error('ログインしていません');
  return u.uid;
}

/**
 * 記録を投稿する。groups に選んだグループすべてに出す。
 * 出したもの（教材名など）と投稿先は、次の確認画面の初期値として覚える。
 * 届くのを待たずに返す（オフラインでも投稿の操作は終わる）。
 */
export async function createPost(
  s: Session,
  opt: PostOptions,
  groups: string[],
  photo?: PhotoData | null,
  lite = false,
): Promise<void> {
  if (groups.length === 0) throw new Error('投稿先のグループを選んでください');
  const p = cachedProfile() ?? (await getProfile());
  if (!p) throw new Error('先にプロフィールを作ってください');
  const { db, F } = await fb();
  const uid = me();
  const m = materialById(s.material);
  // lite：ルールが古いときに断られない形（教材の画像と数え方を入れない）
  const body = postFromSession(
    s,
    opt,
    m ? { name: m.name, color: materialColor(m.id), ...(m.img && !lite ? { img: m.img } : {}) } : null,
    lite ? undefined : m?.unit,
  );
  // 写真：小さい版は投稿に、大きい版は投稿の下の photo/full に入れる（ルールが古いときは写真なし）
  const withPhoto = photo && !lite;
  const batch = F.writeBatch(db);
  // 2つ以上のグループに出すときは、おたがいの場所（copies）を入れておく。いいねをどのグループでも同じにするため（2026-12-03）
  const refs = groups.filter((gid) => p.groupIds.includes(gid)).map((gid) => ({ gid, ref: F.doc(F.collection(db, 'groups', gid, 'posts')) }));
  const copies = refs.length > 1 && !lite ? Object.fromEntries(refs.slice(0, 6).map((r) => [r.gid, r.ref.id])) : null;
  for (const { ref } of refs) {
    batch.set(ref, {
      ...body,
      ...(withPhoto ? { photo: { t: photo.thumb, w: photo.w, h: photo.h, ...(photo.gif ? { g: true } : {}) } } : {}),
      ...(copies ? { copies } : {}),
      uid,
      name: p.name,
      icon: p.icon,
      createdAt: F.serverTimestamp(),
    });
    if (withPhoto) batch.set(F.doc(ref, 'photo', 'full'), { d: photo.full });
  }
  // 送信はつながったときに済む。ここでは待たない。ルールが古くて断られたら、画像・数え方・写真なしで送り直す
  void batch.commit().catch((e) => {
    if ((e as { code?: string }).code === 'permission-denied' && !lite && (body.material?.img || body.laps?.u || withPhoto || copies)) {
      if (withPhoto) {
        document.dispatchEvent(new CustomEvent('post:failed', { detail: '写真を投稿するにはルールの更新が必要です（写真なしで投稿しました）' }));
      }
      void createPost(s, opt, groups, null, true);
      return;
    }
    console.warn('投稿できませんでした', e);
    // 手入力の記録は、ルールを貼り直すまで投稿できない
    if ((e as { code?: string }).code === 'permission-denied' && s.mode === 'manual') {
      document.dispatchEvent(new CustomEvent('post:failed', { detail: '手入力の記録を投稿するには、ルールの更新が必要です' }));
    }
  });
  void savePostPrefs({ material: opt.material, laps: opt.laps, lapTimes: opt.lapTimes, away: opt.away, groups }).catch(
    () => undefined,
  );
}

/** グループのタイムライン（新しい順に n 件）を見張る */
export async function watchTimeline(gid: string, cb: (posts: Post[]) => void, n = 30): Promise<Unsubscribe> {
  const { db, F } = await fb();
  const q = F.query(F.collection(db, 'groups', gid, 'posts'), F.orderBy('createdAt', 'desc'), F.limit(n));
  return F.onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) =>
      cb(
        snap.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' }) as PostDoc & { createdAt?: { toMillis(): number } };
          return {
            ...data,
            id: d.id,
            pending: d.metadata.hasPendingWrites,
            at: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        }),
      ),
    () => cb([]),
  );
}

/** 写真の大きい版を読む（なければ null） */
export async function getPostPhoto(gid: string, pid: string): Promise<string | null> {
  const { db, F } = await fb();
  const snap = await F.getDoc(F.doc(db, 'groups', gid, 'posts', pid, 'photo', 'full'));
  return snap.exists() ? ((snap.data() as { d?: string }).d ?? null) : null;
}

/** いいねする・取り消す。ほかのグループに出した同じ投稿（copies）にも同じようにする */
export async function setLike(gid: string, pid: string, liked: boolean, copies?: Record<string, string>): Promise<void> {
  const { db, F } = await fb();
  const uid = me();
  const change = { likes: liked ? F.arrayUnion(uid) : F.arrayRemove(uid) };
  await F.updateDoc(F.doc(db, 'groups', gid, 'posts', pid), change);
  // ほかのグループの分（消されていたり、ルールが古かったりしたら飛ばす）
  await Promise.all(
    Object.entries(copies ?? {})
      .filter(([g, p]) => !(g === gid && p === pid))
      .map(([g, p]) => F.updateDoc(F.doc(db, 'groups', g, 'posts', p), change).catch(() => undefined)),
  );
}

/** その人のグループでの投稿（新しい順に n 件）を見張る（人の統計の「投稿」） */
export async function watchMemberPosts(gid: string, uid: string, cb: (posts: Post[]) => void, n = 100): Promise<Unsubscribe> {
  const { db, F } = await fb();
  // 並べかえの索引を作らなくていいように、uid だけで読んで端末で並べる
  const q = F.query(F.collection(db, 'groups', gid, 'posts'), F.where('uid', '==', uid), F.limit(n));
  return F.onSnapshot(
    q,
    (snap) =>
      cb(
        snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' }) as PostDoc & { createdAt?: { toMillis(): number } };
            return { ...data, id: d.id, pending: d.metadata.hasPendingWrites, at: data.createdAt?.toMillis?.() ?? Date.now() };
          })
          .sort((a, b) => b.at - a.at),
      ),
    () => cb([]),
  );
}

/** 投稿を消す（自分の投稿、または作成者ならグループの投稿）。返信と写真も一緒に消す */
export async function deletePost(gid: string, pid: string, hasPhoto = false): Promise<void> {
  const { db, F } = await fb();
  const replies = await F.getDocs(F.collection(db, 'groups', gid, 'posts', pid, 'replies'));
  // 投稿と返信を1回で消す（1回で消せるのは 500 件まで。返信がそれ以上つくことは考えない）
  const batch = F.writeBatch(db);
  for (const d of replies.docs.slice(0, 498)) batch.delete(d.ref);
  if (hasPhoto) batch.delete(F.doc(db, 'groups', gid, 'posts', pid, 'photo', 'full'));
  batch.delete(F.doc(db, 'groups', gid, 'posts', pid));
  await batch.commit();
}

// ---- 返信 ----

export type Reply = ReplyDoc & { id: string; pending: boolean; at: number };

/** 同じ投稿のほかのグループの写し（copies から、今のグループの分を除いたもの） */
const otherCopies = (gid: string, pid: string, copies?: Record<string, string>): [string, string][] =>
  Object.entries(copies ?? {}).filter(([g, p]) => !(g === gid && p === pid));

/**
 * 投稿に返信する（オフラインでも返信でき、つながったときに送られる）。
 * to：投稿した人。自分以外なら、その人の受信箱（inbox）にも1件入れる。
 * copies：同じ投稿をほかのグループにも出しているとき（2026-12-14、ユーザーの希望「返信が同じ投稿なのにグループごとに独立してる」）。
 * 返信は同じ id で全部の写しに入れる（どのグループから見ても同じ返信。写しが消されていても、ほかには残る）
 */
export async function addReply(
  gid: string,
  pid: string,
  text: string,
  to?: { uid: string; gname: string },
  copies?: Record<string, string>,
): Promise<void> {
  const err = replyError(text);
  if (err) throw new Error(err);
  const p = cachedProfile() ?? (await getProfile());
  if (!p) throw new Error('先にプロフィールを作ってください');
  const { db, F } = await fb();
  const rid = F.doc(F.collection(db, 'groups', gid, 'posts', pid, 'replies')).id;
  const body = { uid: me(), name: p.name, icon: p.icon, text: text.trim(), createdAt: F.serverTimestamp() };
  /** 写し1つに返信を入れる（返信と数を同時に） */
  const put = (g: string, pp: string, batch = F.writeBatch(db)) => {
    const post = F.doc(db, 'groups', g, 'posts', pp);
    batch.set(F.doc(post, 'replies', rid), body);
    batch.update(post, { replyCount: F.increment(1), lastReply: rid });
    return batch;
  };
  const send = (withInbox: boolean): void => {
    const batch = put(gid, pid);
    if (withInbox && to) {
      batch.set(F.doc(db, 'inbox', to.uid, 'items', rid), {
        from: me(),
        name: p.name,
        icon: p.icon,
        text: text.trim().slice(0, 280),
        gid,
        pid,
        rid,
        gname: to.gname.slice(0, 40),
        createdAt: F.serverTimestamp(),
      });
    }
    void batch.commit().catch((e) => {
      // ルールが古くて受信箱に入れられないときは、返信だけ送り直す
      if (withInbox && (e as { code?: string }).code === 'permission-denied') return send(false);
      console.warn('返信できませんでした', e);
    });
  };
  send(!!to && to.uid !== me());
  // ほかのグループの写し（消されていたり、ルールが古かったりしたら飛ばす）
  for (const [g, pp] of otherCopies(gid, pid, copies)) void put(g, pp).commit().catch(() => undefined);
}

/**
 * 投稿への返信を見張る（古い順）。ほかのグループにも出した投稿なら、全部の写しの返信をまとめる
 * （同じ id は1つに。前はグループごとに別々だったので、その返信も合わせて出す）
 */
export async function watchReplies(gid: string, pid: string, cb: (list: Reply[]) => void): Promise<Unsubscribe> {
  const { db, F } = await fb();
  const lists = new Map<string, Reply[]>();
  const stops: Unsubscribe[] = [];
  let closed = false;
  const emit = () => {
    const byId = new Map<string, Reply>();
    // 今のグループの分をいちばん先に（同じ返信なら、今のグループのものを使う）
    for (const list of lists.values()) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
    cb([...byId.values()].sort((a, b) => a.at - b.at));
  };
  const listen = (g: string, pp: string) => {
    const key = `${g}/${pp}`;
    lists.set(key, []);
    const q = F.query(F.collection(db, 'groups', g, 'posts', pp, 'replies'), F.orderBy('createdAt'));
    stops.push(
      F.onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snap) => {
          lists.set(
            key,
            snap.docs.map((d) => {
              const data = d.data({ serverTimestamps: 'estimate' }) as ReplyDoc & { createdAt?: { toMillis(): number } };
              return { ...data, id: d.id, pending: d.metadata.hasPendingWrites, at: data.createdAt?.toMillis?.() ?? Date.now() };
            }),
          );
          emit();
        },
        // 読めない写し（消された・ルールが古い）は、なかったことにする
        () => {
          lists.set(key, []);
          emit();
        },
      ),
    );
  };
  listen(gid, pid);
  // ほかの写しは、投稿の copies を見てから
  void F.getDoc(F.doc(db, 'groups', gid, 'posts', pid))
    .then((d) => {
      if (closed) return;
      for (const [g, pp] of otherCopies(gid, pid, (d.data() as PostDoc | undefined)?.copies)) listen(g, pp);
    })
    .catch(() => undefined);
  return () => {
    closed = true;
    stops.forEach((s) => s());
  };
}

/** 返信を消す（自分の返信、または作成者）。ほかのグループの写しからも消す */
export async function deleteReply(gid: string, pid: string, rid: string, copies?: Record<string, string>): Promise<void> {
  const { db, F } = await fb();
  const del = (g: string, pp: string) => {
    const batch = F.writeBatch(db);
    batch.delete(F.doc(db, 'groups', g, 'posts', pp, 'replies', rid));
    batch.update(F.doc(db, 'groups', g, 'posts', pp), { replyCount: F.increment(-1), lastReply: rid });
    return batch.commit();
  };
  // 今のグループの分（前からの返信は、どれか1つの写しにしかないことがある）と、ほかの写し
  const results = await Promise.allSettled([del(gid, pid), ...otherCopies(gid, pid, copies).map(([g, pp]) => del(g, pp))]);
  if (results.every((r) => r.status === 'rejected')) throw (results[0] as PromiseRejectedResult).reason;
}

/** そのグループの自分の投稿と返信を全部消す（アカウントを消すとき） */
export async function deleteMyPosts(gid: string): Promise<void> {
  const { db, F } = await fb();
  const uid = me();
  const mine = await F.getDocs(F.query(F.collection(db, 'groups', gid, 'posts'), F.where('uid', '==', uid)));
  for (const d of mine.docs) await deletePost(gid, d.id, 'photo' in d.data());
  // 人の投稿への自分の返信（返信のある投稿だけ見る）
  const withReplies = await F.getDocs(F.query(F.collection(db, 'groups', gid, 'posts'), F.where('replyCount', '>', 0)));
  for (const post of withReplies.docs) {
    const replies = await F.getDocs(F.query(F.collection(post.ref, 'replies'), F.where('uid', '==', uid)));
    const copies = (post.data() as PostDoc).copies;
    for (const r of replies.docs) await deleteReply(gid, post.id, r.id, copies).catch(() => undefined);
  }
}

/** 投稿を1件見張る（返信の画面で、いいねの数などを最新にする）。消えたら null */
export async function watchPost(gid: string, pid: string, cb: (p: Post | null) => void): Promise<Unsubscribe> {
  const { db, F } = await fb();
  return F.onSnapshot(
    F.doc(db, 'groups', gid, 'posts', pid),
    { includeMetadataChanges: true },
    (d) => {
      if (!d.exists()) return cb(null);
      const data = d.data({ serverTimestamps: 'estimate' }) as PostDoc & { createdAt?: { toMillis(): number } };
      cb({ ...data, id: d.id, pending: d.metadata.hasPendingWrites, at: data.createdAt?.toMillis?.() ?? Date.now() });
    },
    () => cb(null),
  );
}
