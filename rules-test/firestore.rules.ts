// firestore.rules をエミュレーターに読み込んで、許すもの・断るものを確かめる。
// 動かし方：npm run test:rules（Java と firebase-tools が要る。GitHub Actions ではルールを公開する前に走る）
// 本番の Firebase にはつながない（プロジェクトは demo-gumiben）。

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  addDoc,
  arrayUnion,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  serverTimestamp,
  setDoc,
  terminate,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT = 'demo-gumiben';
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
const DEV = 'WrJppVm6T2VDHKUC1otLdn9rC7w1';

const apps: FirebaseApp[] = [];
const dbs: Firestore[] = [];

/** uid でログインした人として。null は未ログイン、'admin' はルールを通さない（下ごしらえ用） */
function as(uid: string | null | 'admin'): Firestore {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'test' }, `t${apps.length}`);
  apps.push(app);
  const db = getFirestore(app);
  if (uid === 'admin') connectFirestoreEmulator(db, HOST, Number(PORT), { mockUserToken: 'owner' });
  else if (uid) connectFirestoreEmulator(db, HOST, Number(PORT), { mockUserToken: { user_id: uid } });
  else connectFirestoreEmulator(db, HOST, Number(PORT));
  dbs.push(db);
  return db;
}

/** 通る（断られたらそのエラーでテストが落ちる） */
const ok = async (p: Promise<unknown>) => {
  await p;
};
/** 権限がないと断られる */
const ng = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: 'permission-denied' });

const icon = { c: 'あ', h: 120 };
const profile = (extra: Record<string, unknown> = {}) => ({
  name: 'あり',
  bio: '',
  icon,
  groupIds: [],
  postPrefs: {},
  updatedAt: serverTimestamp(),
  ...extra,
});

beforeEach(async () => {
  const r = await fetch(`http://${HOST}:${PORT}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {
    method: 'DELETE',
  });
  expect(r.ok).toBe(true);
});

afterAll(async () => {
  await Promise.all(dbs.map((d) => terminate(d)));
  await Promise.all(apps.map((a) => deleteApp(a)));
});

describe('全体', () => {
  it('未ログインはプロフィールを読めない', async () => {
    await setDoc(doc(as('admin'), 'users/alice'), profile());
    await ng(getDoc(doc(as(null), 'users/alice')));
  });

  it('ルールに書いていない場所は読めないし書けない', async () => {
    const db = as('alice');
    await ng(setDoc(doc(db, 'secret/x'), { a: 1 }));
    await ng(getDoc(doc(db, 'secret/x')));
  });
});

describe('プロフィール users/{uid}', () => {
  it('本人は作れる・読める', async () => {
    const db = as('alice');
    await ok(setDoc(doc(db, 'users/alice'), profile()));
    await ok(getDoc(doc(db, 'users/alice')));
  });

  it('ほかの人のは読めないし書けない', async () => {
    await setDoc(doc(as('admin'), 'users/alice'), profile());
    const bob = as('bob');
    await ng(getDoc(doc(bob, 'users/alice')));
    await ng(setDoc(doc(bob, 'users/alice'), profile()));
  });

  it('決めていないフィールドは断る', async () => {
    await ng(setDoc(doc(as('alice'), 'users/alice'), profile({ isAdmin: true })));
  });

  it('開発者タグは開発者だけ', async () => {
    await ng(setDoc(doc(as('alice'), 'users/alice'), profile({ tag: 'dev' })));
    await ok(setDoc(doc(as(DEV), `users/${DEV}`), profile({ tag: 'dev' })));
  });
});

describe('バックアップ users/{uid}/backup', () => {
  it('本人だけ読み書きできる', async () => {
    await ok(setDoc(doc(as('alice'), 'users/alice/backup/state'), { s: 1 }));
    await ok(getDoc(doc(as('alice'), 'users/alice/backup/state')));
    await ng(getDoc(doc(as('bob'), 'users/alice/backup/state')));
    await ng(setDoc(doc(as('bob'), 'users/alice/backup/state'), { s: 2 }));
  });
});

describe('グループ', () => {
  beforeEach(async () => {
    const admin = as('admin');
    await setDoc(doc(admin, 'groups/g1'), {
      name: 'ぐる',
      hue: 10,
      ownerId: 'alice',
      code: 'ABCDEFGH',
      memberCount: 1,
      lastMember: 'alice',
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(admin, 'groups/g1/members/alice'), { name: 'あり', icon, days: {}, lastStudyAt: 0 });
    await setDoc(doc(admin, 'groups/g1/posts/p1'), { uid: 'alice', likes: [] });
    await setDoc(doc(admin, 'invites/ABCDEFGH'), { groupId: 'g1', name: 'ぐる', hue: 10, memberCount: 1 });
  });

  const msg = (extra: Record<string, unknown> = {}) => ({
    uid: 'alice',
    name: 'あり',
    icon,
    text: 'やあ',
    createdAt: serverTimestamp(),
    ...extra,
  });

  it('メンバーは読める、メンバーでない人は読めない', async () => {
    await ok(getDoc(doc(as('alice'), 'groups/g1')));
    await ng(getDoc(doc(as('bob'), 'groups/g1')));
    await ng(getDoc(doc(as('bob'), 'groups/g1/posts/p1')));
  });

  it('招待コードは1件だけ読めて、一覧は取れない', async () => {
    await ok(getDoc(doc(as('bob'), 'invites/ABCDEFGH')));
    await ng(getDocs(collection(as('bob'), 'invites')));
  });

  it('メンバーはチャットを送れる', async () => {
    await ok(addDoc(collection(as('alice'), 'groups/g1/messages'), msg()));
  });

  it('チャット：メンバーでない人・なりすまし・長すぎるのは断る', async () => {
    await ng(addDoc(collection(as('bob'), 'groups/g1/messages'), msg({ uid: 'bob' })));
    await ng(addDoc(collection(as('alice'), 'groups/g1/messages'), msg({ uid: 'bob' })));
    await ng(addDoc(collection(as('alice'), 'groups/g1/messages'), msg({ text: 'あ'.repeat(1001) })));
  });

  it('いいねは自分の分だけ足せる', async () => {
    const db = as('alice');
    await ok(updateDoc(doc(db, 'groups/g1/posts/p1'), { likes: arrayUnion('alice') }));
    await ng(updateDoc(doc(db, 'groups/g1/posts/p1'), { likes: ['alice', 'bob'] }));
  });
});

describe('フェス：終わったら書き換えられない（2026-12-07）', () => {
  const fu = (team = 'kotsu') => ({ team, ms: 3600000, days: { '2026-12-07': 3600000 }, used: 0, updatedAt: serverTimestamp() });
  const final = { winner: 'kotsu', wins: { time: 'kotsu', land: null, rate: 'oikomi' }, teams: { kotsu: { people: 1 }, oikomi: { people: 1 } }, at: serverTimestamp() };

  it('開催中：参加・塗る・毎日の盤面（1回だけ）。結果はまだ書けない', async () => {
    await ok(setDoc(doc(as('alice'), 'fes/kimatsu2612/users/alice'), fu()));
    await ok(setDoc(doc(as('alice'), 'fes/kimatsu2612/board/map'), { t: { c0: 'kotsu' } }));
    await ok(setDoc(doc(as('bob'), 'fes/kimatsu2612/board/s20261207'), { t: { c0: 'kotsu' } }));
    await ng(setDoc(doc(as('bob'), 'fes/kimatsu2612/board/s20261207'), { t: { c0: 'oikomi' } }));
    await ng(setDoc(doc(as('bob'), 'fes/kimatsu2612/board/hack'), { t: {} }));
    await ng(setDoc(doc(as('alice'), 'fes/kimatsu2612/result/final'), final));
  });

  it('終わったあと：参加・記録・塗る・盤面は断る。結果は1回だけ書けて、変えられない', async () => {
    await setDoc(doc(as('admin'), 'fes/x-ended/users/alice'), { team: 'kotsu', ms: 0, days: {}, used: 0, updatedAt: new Date() });
    await setDoc(doc(as('admin'), 'fes/x-ended/board/map'), { t: {} });
    await ng(setDoc(doc(as('bob'), 'fes/x-ended/users/bob'), fu('oikomi')));
    await ng(setDoc(doc(as('alice'), 'fes/x-ended/users/alice'), fu()));
    await ng(setDoc(doc(as('alice'), 'fes/x-ended/board/map'), { t: { c1: 'kotsu' } }, { merge: true }));
    await ng(setDoc(doc(as('alice'), 'fes/x-ended/board/s20261215'), { t: {} }));
    await ok(setDoc(doc(as('bob'), 'fes/x-ended/result/final'), final));
    await ng(setDoc(doc(as('alice'), 'fes/x-ended/result/final'), { ...final, winner: 'oikomi' }));
    await ng(deleteDoc(doc(as('alice'), 'fes/x-ended/result/final')));
    await ng(setDoc(doc(as('alice'), 'fes/x-ended/result/other'), final));
  });
});

describe('世界で1人だけのタグ unique/{tag}', () => {
  const one = (uid: string, extra: Record<string, unknown> = {}) => ({ uid, name: 'あり', at: serverTimestamp(), ...extra });

  it('まだだれも持っていなければ、自分の名前で作れる（早い者勝ち）', async () => {
    await ok(setDoc(doc(as('alice'), 'unique/one-alpha'), one('alice')));
    // 2人目は作れない（書き換えになる）
    await ng(setDoc(doc(as('bob'), 'unique/one-alpha'), one('bob')));
    // 持ち主でも書き換えられない
    await ng(setDoc(doc(as('alice'), 'unique/one-alpha'), one('alice', { name: 'かえた' })));
  });

  it('ほかの人の名前・決めていないタグ・余計なフィールドは断る', async () => {
    await ng(setDoc(doc(as('alice'), 'unique/one-beta'), one('bob')));
    await ng(setDoc(doc(as('alice'), 'unique/hack'), one('alice')));
    await ng(setDoc(doc(as('alice'), 'unique/one-beta'), one('alice', { extra: 1 })));
    await ng(setDoc(doc(as(null), 'unique/one-beta'), one('alice')));
  });

  it('ログインしていれば読める。消せるのは持ち主だけ', async () => {
    await setDoc(doc(as('admin'), 'unique/one-gamma'), { uid: 'alice', name: 'あり', at: new Date() });
    await ok(getDoc(doc(as('bob'), 'unique/one-gamma')));
    await ng(getDoc(doc(as(null), 'unique/one-gamma')));
    await ng(deleteDoc(doc(as('bob'), 'unique/one-gamma')));
    await ok(deleteDoc(doc(as('alice'), 'unique/one-gamma')));
  });

  it('名前の横に付けられるのは持ち主だけ', async () => {
    await setDoc(doc(as('admin'), 'unique/one-delta'), { uid: 'alice', name: 'あり', at: new Date() });
    await ok(setDoc(doc(as('alice'), 'users/alice'), profile({ tag: 'one-delta' })));
    await ng(setDoc(doc(as('bob'), 'users/bob'), profile({ tag: 'one-delta' })));
    // だれも持っていないタグも付けられない
    await ng(setDoc(doc(as('bob'), 'users/bob'), profile({ tag: 'kakusei|one-omega' })));
  });

  it('ユーザーの応募の owe:おうぇ（2026-12-08）も同じ', async () => {
    await ok(setDoc(doc(as('alice'), 'unique/one-owe'), one('alice')));
    await ng(setDoc(doc(as('bob'), 'unique/one-owe'), one('bob')));
    await ok(setDoc(doc(as('alice'), 'users/alice'), profile({ tag: 'one-owe' })));
    await ng(setDoc(doc(as('bob'), 'users/bob'), profile({ tag: 'one-owe' })));
  });
});

describe('みんなのイベント・アンケート', () => {
  it('自分の勉強時間だけ書ける', async () => {
    const db = as('alice');
    await ok(setDoc(doc(db, 'events/c1s1/users/alice'), { ms: 3600000, updatedAt: serverTimestamp() }));
    await ng(setDoc(doc(db, 'events/c1s1/users/bob'), { ms: 3600000, updatedAt: serverTimestamp() }));
    await ng(setDoc(doc(db, 'events/c1s1/users/alice'), { ms: -1, updatedAt: serverTimestamp() }));
    await ng(setDoc(doc(db, 'events/hack/users/alice'), { ms: 1, updatedAt: serverTimestamp() }));
  });

  it('アンケートは自分の1票だけ', async () => {
    const db = as('alice');
    await ok(setDoc(doc(db, 'polls/p1/votes/alice'), { c: 'a', at: serverTimestamp() }));
    await ng(setDoc(doc(db, 'polls/p1/votes/bob'), { c: 'a', at: serverTimestamp() }));
  });
});
