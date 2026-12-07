// セキュリティルールの確かめ（cloud-test.html から使う。アプリの画面からは使わない）。
// テスト用のアカウントを3つ作り、グループの作成・参加・投稿などが
// 「できるべきことはでき、できてはいけないことはできない」かを、本物の Firebase で確かめる。
// 最後にテスト用のデータとアカウントは消す。今のログインには影響しない（別の接続を使う）。

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import * as A from 'firebase/auth';
import * as F from 'firebase/firestore';
import { newInviteCode } from './model';

const config = {
  apiKey: 'AIzaSyAiAdS8sQ5LhNgma9RFPaYXv_kKnlKEcvM',
  authDomain: 'gumibenn-e740d.firebaseapp.com',
  projectId: 'gumibenn-e740d',
};

interface Who {
  name: string;
  app: FirebaseApp;
  auth: A.Auth;
  db: F.Firestore;
  uid: string;
}

const out = document.getElementById('out')!;
let pass = 0;
let fail = 0;

function line(ok: boolean, text: string, detail = ''): void {
  const li = document.createElement('li');
  li.className = ok ? 'ok' : 'ng';
  li.textContent = `${ok ? '○' : '×'} ${text}${detail ? `（${detail}）` : ''}`;
  out.append(li);
  if (ok) pass++;
  else fail++;
}

/** できるべきこと */
async function allow(text: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    line(true, text);
  } catch (e) {
    line(false, text, (e as { code?: string }).code ?? String(e));
  }
}

/** できてはいけないこと */
async function deny(text: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    line(false, text, 'できてしまった');
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    line(code === 'permission-denied', text, code === 'permission-denied' ? '' : code || String(e));
  }
}

async function user(name: string): Promise<Who> {
  const app = initializeApp(config, `test-${name}-${Date.now()}`);
  const auth = A.initializeAuth(app, { persistence: A.inMemoryPersistence });
  const db = F.initializeFirestore(app, { ignoreUndefinedProperties: true });
  const email = `gumiben-test-${name}-${Date.now().toString(36)}@example.com`;
  const cred = await A.createUserWithEmailAndPassword(auth, email, `test-${crypto.randomUUID()}`);
  return { name, app, auth, db, uid: cred.user.uid };
}

const icon = { c: '🧪', h: 200 };
/** 1×1 の小さな画像 */
const TINY_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const profile = (name: string) => ({
  name,
  bio: '',
  icon,
  groupIds: [],
  postPrefs: { material: true, laps: true, lapTimes: false, groups: [], ask: true },
  updatedAt: F.serverTimestamp(),
});
const member = (code: string) => ({
  name: 'テスト',
  icon,
  joinedAt: F.serverTimestamp(),
  joinCode: code,
  days: { '2026-11-27': 3600000 },
  mats: { '2026-11-27': { m1: { n: 'リードα', c: '#338ced', ms: 3600000 } } },
  sums: { all: 3600000, months: { '2026-11': 3600000, '2026-10': 0 } },
  lastStudyAt: 0,
});
const post = (uid: string) => ({
  uid,
  name: 'テスト',
  icon,
  createdAt: F.serverTimestamp(),
  sessionId: 'test',
  mode: 'timer',
  start: 0,
  end: 1,
  studyMs: 600000,
  laps: { from: 1, count: 3 },
  comment: 'テスト投稿',
  likes: [],
});

async function run(): Promise<void> {
  out.textContent = '';
  pass = fail = 0;
  const status = document.getElementById('status')!;
  status.textContent = '確かめています…';
  const users: Who[] = [];
  try {
    const a = await user('a');
    const b = await user('b');
    const c = await user('c');
    users.push(a, b, c);
    line(true, 'テスト用のアカウントを3つ作った');

    // ---- プロフィール ----
    await allow('自分のプロフィールを作れる', () => F.setDoc(F.doc(a.db, 'users', a.uid), profile('A')));
    await F.setDoc(F.doc(b.db, 'users', b.uid), profile('B'));
    await F.setDoc(F.doc(c.db, 'users', c.uid), profile('C'));
    await deny('人のプロフィールは読めない', () => F.getDoc(F.doc(b.db, 'users', a.uid)));
    await deny('人のプロフィールは書けない', () => F.setDoc(F.doc(b.db, 'users', a.uid), profile('x')));
    await deny('人のバックアップは読めない', () => F.getDoc(F.doc(b.db, 'users', a.uid, 'backup', 'state')));
    await allow('自分のバックアップは書ける', () =>
      F.setDoc(F.doc(a.db, 'users', a.uid, 'backup', 'state'), { stateAt: 1 }),
    );
    await deny('開発者のタグは開発者しか付けられない', () => F.setDoc(F.doc(a.db, 'users', a.uid), { ...profile('A'), tag: 'dev' }));
    await allow('ほかのタグは付けられる', () => F.setDoc(F.doc(a.db, 'users', a.uid), { ...profile('A'), tag: 'kakusei' }));
    await allow('タグは3つまでつなげて付けられる', () =>
      F.setDoc(F.doc(a.db, 'users', a.uid), { ...profile('A'), tag: 'kakusei|hayaoki~東京科学大|meroi' }),
    );
    await deny('つないだ中に開発者のタグは入れられない', () =>
      F.setDoc(F.doc(a.db, 'users', a.uid), { ...profile('A'), tag: 'kakusei|dev' }),
    );
    await deny('つないだ中に古参のタグも（配られていなければ）入れられない', () =>
      F.setDoc(F.doc(a.db, 'users', a.uid), { ...profile('A'), tag: 'kosan|kakusei' }),
    );
    await deny('表示名が長すぎると保存できない', () =>
      F.setDoc(F.doc(a.db, 'users', a.uid), { ...profile('あ'.repeat(41)) }),
    );

    // ---- グループを作る ----
    const gid = F.doc(F.collection(a.db, 'groups')).id;
    const code = newInviteCode();
    const g = F.doc(a.db, 'groups', gid);
    await allow('グループを作れる', async () => {
      const batch = F.writeBatch(a.db);
      batch.set(g, { name: 'テスト班', hue: 120, ownerId: a.uid, code, memberCount: 1, lastMember: a.uid, createdAt: F.serverTimestamp() });
      batch.set(F.doc(a.db, 'invites', code), { groupId: gid, name: 'テスト班', hue: 120, memberCount: 1 });
      batch.set(F.doc(a.db, 'groups', gid, 'members', a.uid), member(code));
      batch.update(F.doc(a.db, 'users', a.uid), { groupIds: F.arrayUnion(gid) });
      await batch.commit();
    });
    await deny('人を作成者にしてグループを作れない', async () => {
      const gid2 = F.doc(F.collection(b.db, 'groups')).id;
      const code2 = newInviteCode();
      const batch = F.writeBatch(b.db);
      batch.set(F.doc(b.db, 'groups', gid2), { name: 'x', hue: 1, ownerId: a.uid, code: code2, memberCount: 1, lastMember: b.uid, createdAt: F.serverTimestamp() });
      batch.set(F.doc(b.db, 'invites', code2), { groupId: gid2, name: 'x', hue: 1, memberCount: 1 });
      batch.set(F.doc(b.db, 'groups', gid2, 'members', b.uid), member(code2));
      batch.update(F.doc(b.db, 'users', b.uid), { groupIds: F.arrayUnion(gid2) });
      await batch.commit();
    });

    // ---- 参加する前 ----
    await allow('コードを知っていれば、招待のプレビューを読める', async () => {
      const s = await F.getDoc(F.doc(b.db, 'invites', code));
      if (!s.exists() || s.data().groupId !== gid) throw new Error('中身が違う');
    });
    await deny('招待コードの一覧は取れない', () => F.getDocs(F.collection(b.db, 'invites')));
    await deny('入る前はグループを読めない', () => F.getDoc(F.doc(b.db, 'groups', gid)));
    await deny('入る前はメンバーを読めない', () => F.getDocs(F.collection(b.db, 'groups', gid, 'members')));
    await deny('入る前は投稿を読めない', () => F.getDocs(F.collection(b.db, 'groups', gid, 'posts')));
    await deny('違うコードでは入れない', async () => {
      const batch = F.writeBatch(b.db);
      batch.update(F.doc(b.db, 'groups', gid), { memberCount: F.increment(1), lastMember: b.uid });
      batch.set(F.doc(b.db, 'groups', gid, 'members', b.uid), member(newInviteCode()));
      batch.update(F.doc(b.db, 'users', b.uid), { groupIds: F.arrayUnion(gid) });
      await batch.commit();
    });
    await deny('人数を増やさずには入れない', async () => {
      const batch = F.writeBatch(b.db);
      batch.set(F.doc(b.db, 'groups', gid, 'members', b.uid), member(code));
      batch.update(F.doc(b.db, 'users', b.uid), { groupIds: F.arrayUnion(gid) });
      await batch.commit();
    });
    await deny('人数を2以上増やせない', async () => {
      const batch = F.writeBatch(b.db);
      batch.update(F.doc(b.db, 'groups', gid), { memberCount: F.increment(2), lastMember: b.uid });
      batch.set(F.doc(b.db, 'groups', gid, 'members', b.uid), member(code));
      batch.update(F.doc(b.db, 'users', b.uid), { groupIds: F.arrayUnion(gid) });
      await batch.commit();
    });

    // ---- 参加する ----
    await allow('正しいコードで入れる', async () => {
      const batch = F.writeBatch(b.db);
      batch.update(F.doc(b.db, 'groups', gid), { memberCount: F.increment(1), lastMember: b.uid });
      batch.set(F.doc(b.db, 'groups', gid, 'members', b.uid), member(code));
      batch.update(F.doc(b.db, 'users', b.uid), { groupIds: F.arrayUnion(gid) });
      await batch.commit();
    });
    await allow('入ったあとは、プレビューの人数をグループに合わせられる', () =>
      F.updateDoc(F.doc(b.db, 'invites', code), { name: 'テスト班', hue: 120, memberCount: 2 }),
    );
    await deny('プレビューに違う人数は入れられない', () => F.updateDoc(F.doc(b.db, 'invites', code), { memberCount: 40 }));
    await allow('入ったあとはメンバーを読める', () => F.getDocs(F.collection(b.db, 'groups', gid, 'members')));
    await deny('メンバーは作成者を変えられない', () => F.updateDoc(F.doc(b.db, 'groups', gid), { ownerId: b.uid }));
    await deny('メンバーは招待コードを変えられない', () => F.updateDoc(F.doc(b.db, 'groups', gid), { code: newInviteCode() }));
    await deny('メンバーは人数だけを変えられない', () => F.updateDoc(F.doc(b.db, 'groups', gid), { memberCount: 1 }));
    await deny('人のメンバー情報は書き換えられない', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', a.uid), { todayMs: 999 }),
    );
    await allow('自分の今日の時間は書ける', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), {
        days: { '2026-11-27': 60000 },
        mats: { '2026-11-27': { _: { n: '教材なし', c: '#d9d9d9', ms: 60000 } } },
        lastStudyAt: 2,
      }),
    );
    await deny('メンバーの情報にも開発者のタグは付けられない', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { tag: 'dev' }),
    );
    await allow('メンバーの情報にタグを付けられる', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { tag: 'kakusei' }),
    );
    await allow('教材の画像を書ける', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { matImgs: { m1: TINY_JPEG } }),
    );
    await allow('ひとことと志望大学を書ける', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { bio: '物理がんばる', goal: '東京科学大学' }),
    );
    await deny('志望大学は30文字まで', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { goal: 'あ'.repeat(31) }),
    );
    await allow('使っているテーマと模様を書ける', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { style: { t: 't:sakura', p: 'p:none' } }),
    );
    await deny('テーマに知らない項目は入れられない', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { style: { t: 't:sakura', p: 'p:none', x: 1 } }),
    );
    await allow('名前の色・字体を書ける（★6 の特典）', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { style: { t: 't:sakura', p: 'p:none', c: '#ff5a5f', f: 'mincho' } }),
    );
    await deny('名前の色は7文字まで', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { style: { t: 't:sakura', p: 'p:none', c: 'red;'.repeat(3) } }),
    );
    await allow('累計と月の合計を書ける', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { sums: { all: 7200000, months: { '2026-11': 7200000 } } }),
    );
    await deny('累計に知らない項目は入れられない', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { sums: { all: 1, months: {}, extra: 1 } }),
    );
    await deny('教材ごとの内訳も14日分まで', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), {
        mats: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, {}])),
      }),
    );
    await allow('日ごとの記録の写しを書ける（人の統計の1日の詳細）', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), {
        logs: { '2026-11-30': [{ s: 1, e: 2, ms: 1, k: '_', md: 'timer', sp: [1, 2] }] },
      }),
    );
    await deny('記録の写しも14日分まで', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), {
        logs: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, []])),
      }),
    );
    await allow('今いるかどうかを書ける（サーバーの時刻）', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { seen: F.serverTimestamp(), act: 'run', runFrom: Date.now() }),
    );
    await deny('今いるかどうかの時刻はごまかせない', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { seen: F.Timestamp.fromMillis(Date.now() + 3600_000), act: 'on' }),
    );
    await deny('知らない様子は書けない', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { act: 'sleep' }),
    );
    await allow('見せないにすると時刻を消せる', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), { act: 'hide', seen: F.deleteField(), runFrom: F.deleteField() }),
    );
    await deny('日ごとの時間は14日分まで', () =>
      F.updateDoc(F.doc(b.db, 'groups', gid, 'members', b.uid), {
        days: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, 1])),
      }),
    );

    // ---- 投稿 ----
    const pid = F.doc(F.collection(b.db, 'groups', gid, 'posts')).id;
    await allow('メンバーは投稿できる', () => F.setDoc(F.doc(b.db, 'groups', gid, 'posts', pid), post(b.uid)));
    // 写真（小さい版は投稿に、大きい版は photo/full に）
    const ppid = F.doc(F.collection(b.db, 'groups', gid, 'posts')).id;
    const jpg = 'data:image/jpeg;base64,/9j/AAAA';
    await allow('写真つきで投稿できる', async () => {
      const bt = F.writeBatch(b.db);
      bt.set(F.doc(b.db, 'groups', gid, 'posts', ppid), { ...post(b.uid), photo: { t: jpg, w: 640, h: 480 } });
      bt.set(F.doc(b.db, 'groups', gid, 'posts', ppid, 'photo', 'full'), { d: jpg });
      await bt.commit();
    });
    await allow('メンバーは写真の大きい版を読める', () => F.getDoc(F.doc(a.db, 'groups', gid, 'posts', ppid, 'photo', 'full')));
    await deny('入っていない人は写真を読めない', () => F.getDoc(F.doc(c.db, 'groups', gid, 'posts', ppid, 'photo', 'full')));
    await deny('人の投稿の写真は書き換えられない', () =>
      F.setDoc(F.doc(a.db, 'groups', gid, 'posts', ppid, 'photo', 'full'), { d: jpg }),
    );
    await deny('写真でないものは入れられない', () =>
      F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), { ...post(b.uid), photo: { t: 'data:text/html;base64,AAAA', w: 1, h: 1 } }),
    );
    await allow('写真つきの投稿を写真ごと消せる', async () => {
      const bt = F.writeBatch(b.db);
      bt.delete(F.doc(b.db, 'groups', gid, 'posts', ppid, 'photo', 'full'));
      bt.delete(F.doc(b.db, 'groups', gid, 'posts', ppid));
      await bt.commit();
    });
    await allow('時間を入力した記録も投稿できる', () => F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), { ...post(b.uid), mode: 'manual' }));
    await deny('人になりすまして投稿できない', () => F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), post(a.uid)));
    await deny('最初からいいねの入った投稿は作れない', () =>
      F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), { ...post(b.uid), likes: [a.uid] }),
    );
    await deny('入っていない人は投稿できない', () => F.addDoc(F.collection(c.db, 'groups', gid, 'posts'), post(c.uid)));
    await allow('メンバーはタイムラインを読める', () =>
      F.getDocs(F.query(F.collection(a.db, 'groups', gid, 'posts'), F.orderBy('createdAt', 'desc'), F.limit(30))),
    );
    await allow('いいねできる', () => F.updateDoc(F.doc(a.db, 'groups', gid, 'posts', pid), { likes: F.arrayUnion(a.uid) }));
    await deny('人の分のいいねは足せない', () => F.updateDoc(F.doc(a.db, 'groups', gid, 'posts', pid), { likes: F.arrayUnion(c.uid) }));
    await deny('人の投稿の中身は変えられない', () => F.updateDoc(F.doc(a.db, 'groups', gid, 'posts', pid), { comment: '書き換え' }));
    await allow('いいねを取り消せる', () => F.updateDoc(F.doc(a.db, 'groups', gid, 'posts', pid), { likes: F.arrayRemove(a.uid) }));
    await deny('入っていない人は投稿を読めない', () => F.getDocs(F.collection(c.db, 'groups', gid, 'posts')));
    await deny('入っていない人はいいねできない', () =>
      F.updateDoc(F.doc(c.db, 'groups', gid, 'posts', pid), { likes: F.arrayUnion(c.uid) }),
    );
    await allow('教材の画像つきで投稿できる', () =>
      F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), { ...post(b.uid), material: { name: 'リードα', color: '#338ced', img: TINY_JPEG } }),
    );
    await deny('教材の画像に画像でないものは入れられない', () =>
      F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), { ...post(b.uid), material: { name: 'x', color: '#338ced', img: 'https://example.com/a.png' } }),
    );
    await allow('数え方（講など）つきの投稿ができる', () =>
      F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), { ...post(b.uid), laps: { from: 3, count: 2, u: '講' } }),
    );
    await deny('数え方に長すぎる文字は入れられない', () =>
      F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), { ...post(b.uid), laps: { from: 3, count: 2, u: 'ながすぎるたんいのなまえ' } }),
    );
    await allow('離れた回数つきで投稿できる', () =>
      F.addDoc(F.collection(b.db, 'groups', gid, 'posts'), { ...post(b.uid), away: { n: 2, ms: 180000 } }),
    );

    // ---- 返信 ----
    const postRef = (w: Who) => F.doc(w.db, 'groups', gid, 'posts', pid);
    const reply = (w: Who, text = 'ナイス') => ({ uid: w.uid, name: 'テスト', icon, text, createdAt: F.serverTimestamp() });
    const addReply = async (w: Who, body = reply(w)) => {
      const r = F.doc(F.collection(postRef(w), 'replies'));
      const batch = F.writeBatch(w.db);
      batch.set(r, body);
      batch.update(postRef(w), { replyCount: F.increment(1), lastReply: r.id });
      await batch.commit();
      return r.id;
    };
    let ridA = '';
    let ridB = '';
    await allow('返信できる', async () => (ridA = await addReply(a)));
    await allow('自分の投稿にも返信できる', async () => (ridB = await addReply(b)));
    await allow('返信の数が合っている', async () => {
      const n = (await F.getDoc(postRef(a))).data()?.replyCount;
      if (n !== 2) throw new Error(`数が ${n}`);
    });
    await deny('数を増やさずには返信できない', () =>
      F.addDoc(F.collection(postRef(a), 'replies'), reply(a)),
    );
    await deny('数だけを増やせない', () => F.updateDoc(postRef(a), { replyCount: F.increment(1), lastReply: 'x' }));
    await deny('人になりすまして返信できない', () => addReply(a, reply(b)));
    await deny('空の返信はできない', () => addReply(a, reply(a, '')));
    await deny('入っていない人は返信できない', () => addReply(c));
    await deny('入っていない人は返信を読めない', () => F.getDocs(F.collection(postRef(c), 'replies')));
    await deny('人の返信は消せない', async () => {
      const batch = F.writeBatch(b.db);
      batch.delete(F.doc(postRef(b), 'replies', ridA));
      batch.update(postRef(b), { replyCount: F.increment(-1), lastReply: ridA });
      await batch.commit();
    });
    await allow('自分の返信は消せる', async () => {
      const batch = F.writeBatch(b.db);
      batch.delete(F.doc(postRef(b), 'replies', ridB));
      batch.update(postRef(b), { replyCount: F.increment(-1), lastReply: ridB });
      await batch.commit();
    });
    await allow('投稿した人は、返信ごと投稿を消せる', async () => {
      const p2 = F.doc(F.collection(b.db, 'groups', gid, 'posts'));
      await F.setDoc(p2, post(b.uid));
      const r = F.doc(F.collection(p2, 'replies'));
      const add = F.writeBatch(a.db);
      add.set(F.doc(a.db, r.path), reply(a));
      add.update(F.doc(a.db, p2.path), { replyCount: F.increment(1), lastReply: r.id });
      await add.commit();
      const del = F.writeBatch(b.db);
      del.delete(r);
      del.delete(p2);
      await del.commit();
    });

    // ---- 返信の受信箱（2026-12-03） ----
    const inboxItem = (rid: string) => ({ from: a.uid, name: 'テスト', icon, text: 'ナイス', gid, pid, rid, gname: 'テスト', createdAt: F.serverTimestamp() });
    let ridI = '';
    await allow('返信と一緒に、投稿した人の受信箱に入れられる', async () => {
      const r = F.doc(F.collection(postRef(a), 'replies'));
      const batch = F.writeBatch(a.db);
      batch.set(r, reply(a));
      batch.update(postRef(a), { replyCount: F.increment(1), lastReply: r.id });
      batch.set(F.doc(a.db, 'inbox', b.uid, 'items', r.id), inboxItem(r.id));
      await batch.commit();
      ridI = r.id;
    });
    await deny('返信なしには受信箱に入れられない', () => F.setDoc(F.doc(a.db, 'inbox', b.uid, 'items', 'x1'), inboxItem('x1')));
    await allow('自分の受信箱を読める', () => F.getDocs(F.collection(b.db, 'inbox', b.uid, 'items')));
    await deny('人の受信箱は読めない', () => F.getDocs(F.collection(a.db, 'inbox', b.uid, 'items')));
    await allow('受信箱を片付けられる', async () => {
      await F.deleteDoc(F.doc(b.db, 'inbox', b.uid, 'items', ridI));
      const batch = F.writeBatch(a.db);
      batch.delete(F.doc(postRef(a), 'replies', ridI));
      batch.update(postRef(a), { replyCount: F.increment(-1), lastReply: ridI });
      await batch.commit();
    });

    // ---- チャット ----
    const msgs = (w: Who) => F.collection(w.db, 'groups', gid, 'messages');
    const message = (w: Who, text = 'おつかれ') => ({ uid: w.uid, name: 'テスト', icon, text, createdAt: F.serverTimestamp() });
    let midA = '';
    let midB = '';
    await allow('メンバーはチャットに送れる', async () => (midB = (await F.addDoc(msgs(b), message(b))).id));
    await allow('作成者もチャットに送れる', async () => (midA = (await F.addDoc(msgs(a), message(a))).id));
    await allow('メンバーはチャットを読める', () =>
      F.getDocs(F.query(msgs(b), F.orderBy('createdAt'), F.limitToLast(50))),
    );
    await deny('人になりすまして送れない', () => F.addDoc(msgs(b), message(a)));
    await deny('空のメッセージは送れない', () => F.addDoc(msgs(b), message(b, '')));
    await deny('入っていない人はチャットを読めない', () => F.getDocs(msgs(c)));
    await deny('入っていない人はチャットに送れない', () => F.addDoc(msgs(c), message(c)));
    await deny('送ったメッセージは書き換えられない', () => F.updateDoc(F.doc(msgs(b), midB), { text: '書き換え' }));
    await deny('人のメッセージは消せない', () => F.deleteDoc(F.doc(msgs(b), midA)));
    await allow('自分のメッセージは消せる', () => F.deleteDoc(F.doc(msgs(b), midB)));
    midB = (await F.addDoc(msgs(b), message(b))).id;
    await allow('作成者は人のメッセージも消せる', () => F.deleteDoc(F.doc(msgs(a), midB)));

    // ---- 外す・コードを作り直す ----
    await deny('メンバーは人を外せない', async () => {
      const batch = F.writeBatch(b.db);
      batch.delete(F.doc(b.db, 'groups', gid, 'members', a.uid));
      batch.update(F.doc(b.db, 'groups', gid), { memberCount: F.increment(-1), lastMember: a.uid });
      await batch.commit();
    });
    await deny('作成者は抜けられない（先に作成者を渡す）', async () => {
      const batch = F.writeBatch(a.db);
      batch.delete(F.doc(a.db, 'groups', gid, 'members', a.uid));
      batch.update(F.doc(a.db, 'groups', gid), { memberCount: F.increment(-1), lastMember: a.uid });
      await batch.commit();
    });
    await allow('作成者はメンバーを外せる', async () => {
      const batch = F.writeBatch(a.db);
      batch.delete(F.doc(a.db, 'groups', gid, 'members', b.uid));
      batch.update(F.doc(a.db, 'groups', gid), { memberCount: F.increment(-1), lastMember: b.uid });
      await batch.commit();
    });
    await deny('外されたら投稿を読めない', () => F.getDocs(F.collection(b.db, 'groups', gid, 'posts')));
    const code2 = newInviteCode();
    await allow('作成者は招待コードを作り直せる', async () => {
      const batch = F.writeBatch(a.db);
      batch.update(F.doc(a.db, 'groups', gid), { code: code2 });
      batch.delete(F.doc(a.db, 'invites', code));
      batch.set(F.doc(a.db, 'invites', code2), { groupId: gid, name: 'テスト班', hue: 120, memberCount: 1 });
      await batch.commit();
    });
    await allow('古いコードのプレビューは消えている', async () => {
      if ((await F.getDoc(F.doc(b.db, 'invites', code))).exists()) throw new Error('残っている');
    });
    await deny('古いコードでは入り直せない', async () => {
      const batch = F.writeBatch(b.db);
      batch.update(F.doc(b.db, 'groups', gid), { memberCount: F.increment(1), lastMember: b.uid });
      batch.set(F.doc(b.db, 'groups', gid, 'members', b.uid), member(code));
      await batch.commit();
    });
    await allow('外された人は、自分の投稿を消せる', () => F.deleteDoc(F.doc(b.db, 'groups', gid, 'posts', pid)));

    // ---- 配られたタグ（古参） ----
    await deny('古参：あとから作ったアカウントは受け取れない', () =>
      F.setDoc(F.doc(a.db, 'grants', a.uid), { tags: ['kosan'], at: F.serverTimestamp() }),
    );
    await deny('古参：配られていなければ付けられない', () => F.setDoc(F.doc(a.db, 'users', a.uid), { ...profile('A'), tag: 'kosan' }));
    await deny('配られたタグ：自分で別のタグは配れない', () =>
      F.setDoc(F.doc(a.db, 'grants', a.uid), { tags: ['dev'], at: F.serverTimestamp() }),
    );
    await allow('配られたタグ：自分の分は読める', () => F.getDoc(F.doc(a.db, 'grants', a.uid)));
    await deny('配られたタグ：人の分は読めない', () => F.getDoc(F.doc(b.db, 'grants', a.uid)));

    // ---- みんなのイベント ----
    // 本物のシーズンとまざらないように、チャプター0 を使う
    const month = `c0s${1000 + Math.floor(Math.random() * 9000)}`;
    const ev = (w: Who, uid: string) => F.doc(w.db, 'events', month, 'users', uid);
    await allow('イベント：自分の月の合計を書ける', () => F.setDoc(ev(a, a.uid), { ms: 3600000, updatedAt: F.serverTimestamp() }));
    await F.setDoc(ev(b, b.uid), { ms: 7200000, updatedAt: F.serverTimestamp() });
    await allow('イベント：自分の合計を直せる', () => F.setDoc(ev(a, a.uid), { ms: 5400000, updatedAt: F.serverTimestamp() }));
    await deny('イベント：人の合計は書けない', () => F.setDoc(ev(a, b.uid), { ms: 1, updatedAt: F.serverTimestamp() }));
    await deny('イベント：100日より長い時間は書けない', () =>
      F.setDoc(ev(a, a.uid), { ms: 9000000000, updatedAt: F.serverTimestamp() }),
    );
    await deny('イベント：シーズンでない名前には書けない', () =>
      F.setDoc(F.doc(a.db, 'events', '2026-11', 'users', a.uid), { ms: 1, updatedAt: F.serverTimestamp() }),
    );
    await deny('イベント：ほかの項目は書けない', () =>
      F.setDoc(ev(a, a.uid), { ms: 1, secret: 'A', updatedAt: F.serverTimestamp() }),
    );
    await allow('イベント：ランキング用に名前とアイコンを入れられる', () =>
      F.setDoc(ev(a, a.uid), { ms: 5400000, name: 'テストA', icon: { c: 'A', h: 10 }, updatedAt: F.serverTimestamp() }),
    );
    await deny('イベント：開発者のタグは付けられない', () =>
      F.setDoc(ev(a, a.uid), { ms: 5400000, name: 'テストA', icon: { c: 'A', h: 10 }, tag: 'dev', updatedAt: F.serverTimestamp() }),
    );
    await allow('イベント：ランキング（多い順）を読める', () =>
      F.getDocs(F.query(F.collection(c.db, 'events', month, 'users'), F.orderBy('ms', 'desc'), F.limit(30))),
    );
    await allow('イベント：全員の合計を集計で読める（1.5時間＋2時間）', async () => {
      const snap = await F.getAggregateFromServer(F.collection(c.db, 'events', month, 'users'), {
        total: F.sum('ms'),
        n: F.count(),
      });
      const d = snap.data();
      if (d.total !== 12600000 || d.n !== 2) throw new Error(`合計 ${d.total}・${d.n}人`);
    });
    await deny('イベント：人の合計は消せない', () => F.deleteDoc(ev(c, a.uid)));
    await allow('イベント：自分の合計を消せる', async () => {
      await F.deleteDoc(ev(a, a.uid));
      await F.deleteDoc(ev(b, b.uid));
    });

    // ---- 機能のアンケート ----
    // 本物のアンケートとまざらないように、テスト用の名前を使う
    const pollId = `t-${Math.floor(Math.random() * 1e8)}`;
    const vote = (w: Who, uid: string) => F.doc(w.db, 'polls', pollId, 'votes', uid);
    await allow('アンケート：自分の票を入れられる', () => F.setDoc(vote(a, a.uid), { c: 'video-bg', at: F.serverTimestamp() }));
    await allow('アンケート：入れ直せる', () => F.setDoc(vote(a, a.uid), { c: 'gacha-fx', at: F.serverTimestamp() }));
    await F.setDoc(vote(b, b.uid), { c: 'gacha-fx', at: F.serverTimestamp() });
    await deny('アンケート：人の票は入れられない', () => F.setDoc(vote(a, b.uid), { c: 'video-bg', at: F.serverTimestamp() }));
    await deny('アンケート：変な選択肢は入れられない', () => F.setDoc(vote(a, a.uid), { c: 'A B<', at: F.serverTimestamp() }));
    await deny('アンケート：ほかの項目は書けない', () => F.setDoc(vote(a, a.uid), { c: 'video-bg', n: 99, at: F.serverTimestamp() }));
    await allow('アンケート：選択肢ごとの票を数えられる（2票）', async () => {
      const snap = await F.getCountFromServer(F.query(F.collection(c.db, 'polls', pollId, 'votes'), F.where('c', '==', 'gacha-fx')));
      if (snap.data().count !== 2) throw new Error(`${snap.data().count}票`);
    });
    await deny('アンケート：人の票は消せない', () => F.deleteDoc(vote(c, a.uid)));
    await allow('アンケート：自分の票を消せる', async () => {
      await F.deleteDoc(vote(a, a.uid));
      await F.deleteDoc(vote(b, b.uid));
    });

    // ---- フェス ----
    const fesId = `t-${Math.floor(Math.random() * 1e8)}`;
    const fu = (w: Who, uid: string) => F.doc(w.db, 'fes', fesId, 'users', uid);
    const board = (w: Who) => F.doc(w.db, 'fes', fesId, 'board', 'map');
    const fesUser = (team: string) => ({ team, ms: 3600000, days: { '2026-12-02': 3600000 }, used: 0, updatedAt: F.serverTimestamp() });
    await deny('フェス：参加する前は塗れない', () => F.setDoc(board(a), { t: { c1: 'kotsu' } }, { merge: true }));
    await allow('フェス：陣営を選んで参加できる', () => F.setDoc(fu(a, a.uid), fesUser('kotsu')));
    await deny('フェス：人の分は書けない', () => F.setDoc(fu(a, b.uid), fesUser('kotsu')));
    await deny('フェス：知らない項目は書けない', () => F.setDoc(fu(b, b.uid), { ...fesUser('oikomi'), x: 1 }));
    await allow('フェス：もう1人参加', () => F.setDoc(fu(b, b.uid), fesUser('oikomi')));
    await allow('フェス：合計と塗った数を送れる', () => F.setDoc(fu(a, a.uid), { ms: 7200000, used: 3, updatedAt: F.serverTimestamp() }, { merge: true }));
    await deny('フェス：陣営は変えられない', () => F.setDoc(fu(a, a.uid), { team: 'oikomi', updatedAt: F.serverTimestamp() }, { merge: true }));
    await allow('フェス：参加した人は塗れる', () => F.setDoc(board(a), { t: { c1: 'kotsu', c2: 'kotsu' } }, { merge: true }));
    await allow('フェス：ほかの陣営が塗り返せる', () => F.setDoc(board(b), { t: { c2: 'oikomi' } }, { merge: true }));
    await deny('フェス：1回で41マス以上は塗れない', () =>
      F.setDoc(board(a), { t: Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`c${i + 10}`, 'kotsu'])) }, { merge: true }),
    );
    await deny('フェス：参加していない人は塗れない', () => F.setDoc(board(c), { t: { c3: 'kotsu' } }, { merge: true }));
    await allow('フェス：参加した人の一覧を読める', () => F.getDocs(F.collection(c.db, 'fes', fesId, 'users')));
    await allow('フェス：片付け', async () => {
      await F.deleteDoc(board(a));
      await F.deleteDoc(fu(a, a.uid));
      await F.deleteDoc(fu(b, b.uid));
    });

    // ---- 片付け（グループを消す） ----
    await allow('作成者は、残ったメッセージを消せる', async () => {
      const rest = await F.getDocs(F.collection(a.db, 'groups', gid, 'messages'));
      for (const d of rest.docs) await F.deleteDoc(d.ref);
    });
    void midA;
    await allow('作成者は、人の投稿を消せる', async () => {
      const rest = await F.getDocs(F.collection(a.db, 'groups', gid, 'posts'));
      for (const d of rest.docs) await F.deleteDoc(d.ref);
    });
    await allow('投稿が消えたあと、残った自分の返信を消せる', () =>
      F.deleteDoc(F.doc(a.db, 'groups', gid, 'posts', pid, 'replies', ridA)),
    );
    await allow('作成者1人なら、グループを消せる', async () => {
      const batch = F.writeBatch(a.db);
      batch.delete(F.doc(a.db, 'groups', gid, 'members', a.uid));
      batch.delete(F.doc(a.db, 'invites', code2));
      batch.delete(g);
      batch.update(F.doc(a.db, 'users', a.uid), { groupIds: F.arrayRemove(gid) });
      await batch.commit();
    });
  } catch (e) {
    line(false, '途中で止まりました', (e as { code?: string }).code ?? String(e));
  } finally {
    for (const u of users) {
      try {
        await F.deleteDoc(F.doc(u.db, 'users', u.uid, 'backup', 'state')).catch(() => undefined);
        await F.deleteDoc(F.doc(u.db, 'users', u.uid)).catch(() => undefined);
        await A.deleteUser(u.auth.currentUser!);
      } catch {
        /* 残っても害はない（Firebase コンソールで消せる） */
      }
      await deleteApp(u.app).catch(() => undefined);
    }
    status.textContent = fail === 0 ? `すべて OK（${pass}件）` : `${fail}件 おかしい（OK ${pass}件）`;
    status.className = fail === 0 ? 'ok' : 'ng';
  }
}

document.getElementById('run')!.addEventListener('click', () => void run());
