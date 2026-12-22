// firestore.rules をエミュレーターに読み込んで、許すもの・断るものを確かめる。
// 動かし方：npm run test:rules（Java と firebase-tools が要る。GitHub Actions ではルールを公開する前に走る）
// 本番の Firebase にはつながない（プロジェクトは demo-gumiben）。

import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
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
  increment,
  query,
  serverTimestamp,
  setDoc,
  terminate,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const PROJECT = "demo-gumiben";
const [HOST, PORT] = (
  process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080"
).split(":");
const DEV = "WrJppVm6T2VDHKUC1otLdn9rC7w1";

const apps: FirebaseApp[] = [];
const dbs: Firestore[] = [];

/** uid でログインした人として。null は未ログイン、'admin' はルールを通さない（下ごしらえ用） */
function as(uid: string | null | "admin"): Firestore {
  const app = initializeApp(
    { projectId: PROJECT, apiKey: "test" },
    `t${apps.length}`,
  );
  apps.push(app);
  const db = getFirestore(app);
  if (uid === "admin")
    connectFirestoreEmulator(db, HOST, Number(PORT), {
      mockUserToken: "owner",
    });
  else if (uid)
    connectFirestoreEmulator(db, HOST, Number(PORT), {
      mockUserToken: { user_id: uid },
    });
  else connectFirestoreEmulator(db, HOST, Number(PORT));
  dbs.push(db);
  return db;
}

/** 通る（断られたらそのエラーでテストが落ちる） */
const ok = async (p: Promise<unknown>) => {
  await p;
};
/** 権限がないと断られる */
const ng = (p: Promise<unknown>) =>
  expect(p).rejects.toMatchObject({ code: "permission-denied" });

const icon = { c: "あ", h: 120 };
const profile = (extra: Record<string, unknown> = {}) => ({
  name: "あり",
  bio: "",
  icon,
  groupIds: [],
  postPrefs: {},
  updatedAt: serverTimestamp(),
  ...extra,
});

beforeEach(async () => {
  const r = await fetch(
    `http://${HOST}:${PORT}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
    {
      method: "DELETE",
    },
  );
  expect(r.ok).toBe(true);
});

afterAll(async () => {
  await Promise.all(dbs.map((d) => terminate(d)));
  await Promise.all(apps.map((a) => deleteApp(a)));
});

describe("全体", () => {
  it("未ログインはプロフィールを読めない", async () => {
    await setDoc(doc(as("admin"), "users/alice"), profile());
    await ng(getDoc(doc(as(null), "users/alice")));
  });

  it("ルールに書いていない場所は読めないし書けない", async () => {
    const db = as("alice");
    await ng(setDoc(doc(db, "secret/x"), { a: 1 }));
    await ng(getDoc(doc(db, "secret/x")));
  });
});

describe("プロフィール users/{uid}", () => {
  it("本人は作れる・読める", async () => {
    const db = as("alice");
    await ok(setDoc(doc(db, "users/alice"), profile()));
    await ok(getDoc(doc(db, "users/alice")));
  });

  it("ほかの人のは読めないし書けない", async () => {
    await setDoc(doc(as("admin"), "users/alice"), profile());
    const bob = as("bob");
    await ng(getDoc(doc(bob, "users/alice")));
    await ng(setDoc(doc(bob, "users/alice"), profile()));
  });

  it("表示名は1000文字まで（2026-12-23 に文字数制限を撤廃。1000 は保存の大きさを守るためだけ）", async () => {
    const db = as("alice");
    await ok(
      setDoc(doc(db, "users/alice"), profile({ name: "あ".repeat(1000) })),
    );
    await ng(
      setDoc(doc(db, "users/alice"), profile({ name: "あ".repeat(1001) })),
    );
    await ng(setDoc(doc(db, "users/alice"), profile({ name: "" })));
  });
  it("決めていないフィールドは断る", async () => {
    await ng(
      setDoc(doc(as("alice"), "users/alice"), profile({ isAdmin: true })),
    );
  });

  it("開発者タグは開発者だけ", async () => {
    await ng(setDoc(doc(as("alice"), "users/alice"), profile({ tag: "dev" })));
    await ok(setDoc(doc(as(DEV), `users/${DEV}`), profile({ tag: "dev" })));
  });
});

describe("バックアップ users/{uid}/backup", () => {
  it("本人だけ読み書きできる", async () => {
    await ok(setDoc(doc(as("alice"), "users/alice/backup/state"), { s: 1 }));
    await ok(getDoc(doc(as("alice"), "users/alice/backup/state")));
    await ng(getDoc(doc(as("bob"), "users/alice/backup/state")));
    await ng(setDoc(doc(as("bob"), "users/alice/backup/state"), { s: 2 }));
  });
});

describe("グループ", () => {
  beforeEach(async () => {
    const admin = as("admin");
    await setDoc(doc(admin, "groups/g1"), {
      name: "ぐる",
      hue: 10,
      ownerId: "alice",
      code: "ABCDEFGH",
      memberCount: 1,
      lastMember: "alice",
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(admin, "groups/g1/members/alice"), {
      name: "あり",
      icon,
      days: {},
      lastStudyAt: 0,
    });
    await setDoc(doc(admin, "groups/g1/posts/p1"), { uid: "alice", likes: [] });
    await setDoc(doc(admin, "invites/ABCDEFGH"), {
      groupId: "g1",
      name: "ぐる",
      hue: 10,
      memberCount: 1,
    });
  });

  const msg = (extra: Record<string, unknown> = {}) => ({
    uid: "alice",
    name: "あり",
    icon,
    text: "やあ",
    createdAt: serverTimestamp(),
    ...extra,
  });

  it("メンバーは読める、メンバーでない人は読めない", async () => {
    await ok(getDoc(doc(as("alice"), "groups/g1")));
    await ng(getDoc(doc(as("bob"), "groups/g1")));
    await ng(getDoc(doc(as("bob"), "groups/g1/posts/p1")));
  });

  it("招待コードは1件だけ読めて、一覧は取れない", async () => {
    await ok(getDoc(doc(as("bob"), "invites/ABCDEFGH")));
    await ng(getDocs(collection(as("bob"), "invites")));
  });

  it("メンバーはチャットを送れる", async () => {
    await ok(addDoc(collection(as("alice"), "groups/g1/messages"), msg()));
  });

  it("チャット：メンバーでない人・なりすまし・長すぎるのは断る", async () => {
    await ng(
      addDoc(collection(as("bob"), "groups/g1/messages"), msg({ uid: "bob" })),
    );
    await ng(
      addDoc(
        collection(as("alice"), "groups/g1/messages"),
        msg({ uid: "bob" }),
      ),
    );
    await ng(
      addDoc(
        collection(as("alice"), "groups/g1/messages"),
        msg({ text: "あ".repeat(1001) }),
      ),
    );
  });

  it("いいねは自分の分だけ足せる", async () => {
    const db = as("alice");
    await ok(
      updateDoc(doc(db, "groups/g1/posts/p1"), { likes: arrayUnion("alice") }),
    );
    await ng(
      updateDoc(doc(db, "groups/g1/posts/p1"), { likes: ["alice", "bob"] }),
    );
  });
});

describe("フェス：終わったら書き換えられない（2026-12-07）", () => {
  const fu = (team = "kotsu") => ({
    team,
    ms: 3600000,
    days: { "2026-12-07": 3600000 },
    used: 0,
    updatedAt: serverTimestamp(),
  });
  const final = {
    winner: "kotsu",
    wins: { time: "kotsu", land: null, rate: "oikomi" },
    teams: { kotsu: { people: 1 }, oikomi: { people: 1 } },
    at: serverTimestamp(),
  };

  // 期末フェス（kimatsu2612）は 12/22 に終わったので、終わりの決まっていないフェス x-open で確かめる
  it("開催中：参加・塗る・毎日の盤面（1回だけ）。結果はまだ書けない", async () => {
    await ok(setDoc(doc(as("alice"), "fes/x-open/users/alice"), fu()));
    await ok(
      setDoc(doc(as("alice"), "fes/x-open/board/map"), {
        t: { c0: "kotsu" },
      }),
    );
    await ok(
      setDoc(doc(as("bob"), "fes/x-open/board/s20261207"), {
        t: { c0: "kotsu" },
      }),
    );
    await ng(
      setDoc(doc(as("bob"), "fes/x-open/board/s20261207"), {
        t: { c0: "oikomi" },
      }),
    );
    await ng(setDoc(doc(as("bob"), "fes/x-open/board/hack"), { t: {} }));
    await ng(setDoc(doc(as("alice"), "fes/x-open/result/final"), final));
  });

  it("終わったあと：参加・記録・塗る・盤面は断る。結果は1回だけ書けて、変えられない", async () => {
    await setDoc(doc(as("admin"), "fes/x-ended/users/alice"), {
      team: "kotsu",
      ms: 0,
      days: {},
      used: 0,
      updatedAt: new Date(),
    });
    await setDoc(doc(as("admin"), "fes/x-ended/board/map"), { t: {} });
    await ng(setDoc(doc(as("bob"), "fes/x-ended/users/bob"), fu("oikomi")));
    await ng(setDoc(doc(as("alice"), "fes/x-ended/users/alice"), fu()));
    await ng(
      setDoc(
        doc(as("alice"), "fes/x-ended/board/map"),
        { t: { c1: "kotsu" } },
        { merge: true },
      ),
    );
    await ng(
      setDoc(doc(as("alice"), "fes/x-ended/board/s20261215"), { t: {} }),
    );
    await ok(setDoc(doc(as("bob"), "fes/x-ended/result/final"), final));
    await ng(
      setDoc(doc(as("alice"), "fes/x-ended/result/final"), {
        ...final,
        winner: "oikomi",
      }),
    );
    await ng(deleteDoc(doc(as("alice"), "fes/x-ended/result/final")));
    await ng(setDoc(doc(as("alice"), "fes/x-ended/result/other"), final));
  });
});

describe("世界で1人だけのタグ unique/{tag}", () => {
  const one = (uid: string, extra: Record<string, unknown> = {}) => ({
    uid,
    name: "あり",
    at: serverTimestamp(),
    ...extra,
  });

  it("まだだれも持っていなければ、自分の名前で作れる（早い者勝ち）", async () => {
    await ok(setDoc(doc(as("alice"), "unique/one-alpha"), one("alice")));
    // 2人目は作れない（書き換えになる）
    await ng(setDoc(doc(as("bob"), "unique/one-alpha"), one("bob")));
    // 持ち主でも書き換えられない
    await ng(
      setDoc(
        doc(as("alice"), "unique/one-alpha"),
        one("alice", { name: "かえた" }),
      ),
    );
  });

  it("ほかの人の名前・決めていないタグ・余計なフィールドは断る", async () => {
    await ng(setDoc(doc(as("alice"), "unique/one-beta"), one("bob")));
    await ng(setDoc(doc(as("alice"), "unique/hack"), one("alice")));
    await ng(
      setDoc(doc(as("alice"), "unique/one-beta"), one("alice", { extra: 1 })),
    );
    await ng(setDoc(doc(as(null), "unique/one-beta"), one("alice")));
  });

  it("ログインしていれば読める。消せるのは持ち主だけ", async () => {
    await setDoc(doc(as("admin"), "unique/one-gamma"), {
      uid: "alice",
      name: "あり",
      at: new Date(),
    });
    await ok(getDoc(doc(as("bob"), "unique/one-gamma")));
    await ng(getDoc(doc(as(null), "unique/one-gamma")));
    await ng(deleteDoc(doc(as("bob"), "unique/one-gamma")));
    await ok(deleteDoc(doc(as("alice"), "unique/one-gamma")));
  });

  it("名前の横に付けられるのは持ち主だけ", async () => {
    await setDoc(doc(as("admin"), "unique/one-delta"), {
      uid: "alice",
      name: "あり",
      at: new Date(),
    });
    await ok(
      setDoc(doc(as("alice"), "users/alice"), profile({ tag: "one-delta" })),
    );
    await ng(
      setDoc(doc(as("bob"), "users/bob"), profile({ tag: "one-delta" })),
    );
    // だれも持っていないタグも付けられない
    await ng(
      setDoc(
        doc(as("bob"), "users/bob"),
        profile({ tag: "kakusei|one-omega" }),
      ),
    );
  });
});

describe("ランク rank/{lid}（2026-12-15）", () => {
  // 終わっていないラダー（終わりは 2286 年）と、とっくに終わったラダー（2001 年）
  const OPEN = "c1s2-0-9999999999";
  const DONE = "c1s1-5-1000000000";
  const ru = (extra: Record<string, unknown> = {}) => ({
    tier: "bronze",
    ms: 3600000,
    updatedAt: serverTimestamp(),
    ...extra,
  });

  it("自分の分だけ書ける。ランクはあとから変えられない・決めていない形は断る", async () => {
    const a = as("alice");
    await ok(
      setDoc(doc(a, `rank/${OPEN}/users/alice`), ru({ name: "あり", icon })),
    );
    await ok(
      setDoc(doc(a, `rank/${OPEN}/users/alice`), ru({ ms: 7200000 }), {
        merge: true,
      }),
    );
    await ng(
      setDoc(doc(a, `rank/${OPEN}/users/alice`), ru({ tier: "gold" }), {
        merge: true,
      }),
    );
    await ng(setDoc(doc(a, `rank/${OPEN}/users/bob`), ru()));
    await ng(
      setDoc(doc(as("bob"), `rank/${OPEN}/users/bob`), ru({ tier: "master" })),
    );
    await ng(
      setDoc(doc(as("bob"), `rank/${OPEN}/users/bob`), ru({ ms: 200000000 })),
    );
    await ng(setDoc(doc(as("bob"), `rank/${OPEN}/users/bob`), ru({ hack: 1 })));
    await ng(setDoc(doc(as("bob"), "rank/hack-0-9999999999/users/bob"), ru()));
    await ng(
      setDoc(doc(as("bob"), `rank/${OPEN}/users/bob`), ru({ tag: "dev" })),
    );
  });

  it("終わるまで（送れる時間のあいだも）ほかの人の分は読めない。人数（entries）は読める", async () => {
    await ok(setDoc(doc(as("alice"), `rank/${OPEN}/users/alice`), ru()));
    await ok(
      setDoc(doc(as("alice"), `rank/${OPEN}/entries/alice`), {
        tier: "bronze",
        at: serverTimestamp(),
      }),
    );
    await ok(getDoc(doc(as("alice"), `rank/${OPEN}/users/alice`)));
    await ng(getDoc(doc(as("bob"), `rank/${OPEN}/users/alice`)));
    await ng(
      getDocs(
        query(
          collection(as("bob"), `rank/${OPEN}/users`),
          where("tier", "==", "bronze"),
        ),
      ),
    );
    await ok(
      getDocs(
        query(
          collection(as("bob"), `rank/${OPEN}/entries`),
          where("tier", "==", "bronze"),
        ),
      ),
    );
    await ng(getDoc(doc(as(null), `rank/${OPEN}/entries/alice`)));
  });

  it("参加のしるしは、自分の文書と同じランクで。名前は付けられて、ランクは変えられない・時間は入れられない", async () => {
    const b = as("bob");
    await ng(
      setDoc(doc(b, `rank/${OPEN}/entries/bob`), {
        tier: "bronze",
        at: serverTimestamp(),
      }),
    );
    await ok(setDoc(doc(b, `rank/${OPEN}/users/bob`), ru()));
    await ng(
      setDoc(doc(b, `rank/${OPEN}/entries/bob`), {
        tier: "gold",
        at: serverTimestamp(),
      }),
    );
    await ok(
      setDoc(doc(b, `rank/${OPEN}/entries/bob`), {
        tier: "bronze",
        at: serverTimestamp(),
        name: "ぼぶ",
        icon,
      }),
    );
    await ok(
      setDoc(doc(b, `rank/${OPEN}/entries/bob`), {
        tier: "bronze",
        at: serverTimestamp(),
      }),
    );
    await ng(
      setDoc(doc(b, `rank/${OPEN}/entries/bob`), {
        tier: "gold",
        at: serverTimestamp(),
      }),
    );
    await ng(
      setDoc(doc(b, `rank/${OPEN}/entries/bob`), {
        tier: "bronze",
        at: serverTimestamp(),
        ms: 1,
      }),
    );
    await ng(
      setDoc(doc(as("alice"), `rank/${OPEN}/entries/bob`), {
        tier: "bronze",
        at: serverTimestamp(),
      }),
    );
  });

  it("終わったら：だれでも読めて、もう書けない", async () => {
    await setDoc(doc(as("admin"), `rank/${DONE}/users/alice`), {
      tier: "bronze",
      ms: 3600000,
      updatedAt: new Date(),
    });
    await ok(getDoc(doc(as("bob"), `rank/${DONE}/users/alice`)));
    await ok(
      getDocs(
        query(
          collection(as("bob"), `rank/${DONE}/users`),
          where("tier", "==", "bronze"),
        ),
      ),
    );
    await ng(
      setDoc(
        doc(as("alice"), `rank/${DONE}/users/alice`),
        ru({ ms: 9 * 3600000 }),
        { merge: true },
      ),
    );
    await ng(setDoc(doc(as("bob"), `rank/${DONE}/users/bob`), ru()));
    await ok(deleteDoc(doc(as("alice"), `rank/${DONE}/users/alice`)));
  });
});

describe("みんなのイベント・アンケート", () => {
  it("自分の勉強時間だけ書ける", async () => {
    const db = as("alice");
    await ok(
      setDoc(doc(db, "events/c1s1/users/alice"), {
        ms: 3600000,
        updatedAt: serverTimestamp(),
      }),
    );
    await ng(
      setDoc(doc(db, "events/c1s1/users/bob"), {
        ms: 3600000,
        updatedAt: serverTimestamp(),
      }),
    );
    await ng(
      setDoc(doc(db, "events/c1s1/users/alice"), {
        ms: -1,
        updatedAt: serverTimestamp(),
      }),
    );
    await ng(
      setDoc(doc(db, "events/hack/users/alice"), {
        ms: 1,
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("アンケートは自分の1票だけ", async () => {
    const db = as("alice");
    await ok(
      setDoc(doc(db, "polls/p1/votes/alice"), {
        c: "a",
        at: serverTimestamp(),
      }),
    );
    await ng(
      setDoc(doc(db, "polls/p1/votes/bob"), { c: "a", at: serverTimestamp() }),
    );
  });
});

// ---- 返信を共通に（2026-12-14）：同じ投稿をほかのグループにも出したとき、写しのどれかのメンバーなら返信を読めて書ける ----
describe("ほかのグループにも出した投稿の返信", () => {
  // g1（作成者 alice）と g2（作成者 bob、carol もいる）。alice が両方に出した投稿 g1/p1・g2/q1。dave はどちらにもいない
  const copies = { g1: "p1", g2: "q1" };
  beforeEach(async () => {
    const admin = as("admin");
    const group = (owner: string) => ({
      name: "ぐる",
      hue: 10,
      ownerId: owner,
      code: "ABCDEFGH",
      memberCount: 2,
      lastMember: owner,
      createdAt: serverTimestamp(),
    });
    const mem = { name: "あり", icon, days: {}, lastStudyAt: 0 };
    await setDoc(doc(admin, "groups/g1"), group("alice"));
    await setDoc(doc(admin, "groups/g2"), group("bob"));
    for (const m of [
      "groups/g1/members/alice",
      "groups/g2/members/alice",
      "groups/g2/members/bob",
      "groups/g2/members/carol",
    ])
      await setDoc(doc(admin, m), mem);
    await setDoc(doc(admin, "groups/g1/posts/p1"), {
      uid: "alice",
      likes: [],
      copies,
    });
    await setDoc(doc(admin, "groups/g2/posts/q1"), {
      uid: "alice",
      likes: [],
      copies,
    });
    // ほかのグループに出していない投稿
    await setDoc(doc(admin, "groups/g1/posts/p2"), { uid: "alice", likes: [] });
    await setDoc(doc(admin, "groups/g1/posts/p1/replies/old"), {
      uid: "alice",
      name: "あり",
      icon,
      text: "前からの返信",
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(admin, "groups/g1/posts/p1"), {
      uid: "alice",
      likes: [],
      copies,
      replyCount: 1,
      lastReply: "old",
    });
  });

  const reply = (
    db: Firestore,
    gid: string,
    pid: string,
    rid: string,
    uid: string,
  ) => {
    const b = writeBatch(db);
    b.set(doc(db, `groups/${gid}/posts/${pid}/replies/${rid}`), {
      uid,
      name: "きゃろ",
      icon,
      text: "おつかれ",
      createdAt: serverTimestamp(),
    });
    b.update(doc(db, `groups/${gid}/posts/${pid}`), {
      replyCount: increment(1),
      lastReply: rid,
    });
    return b.commit();
  };
  const unreply = (db: Firestore, gid: string, pid: string, rid: string) => {
    const b = writeBatch(db);
    b.delete(doc(db, `groups/${gid}/posts/${pid}/replies/${rid}`));
    b.update(doc(db, `groups/${gid}/posts/${pid}`), {
      replyCount: increment(-1),
      lastReply: rid,
    });
    return b.commit();
  };

  it("ほかのグループのメンバーも、写しの返信を読める。出していない投稿・どこにもいない人は読めない", async () => {
    await ok(getDocs(collection(as("carol"), "groups/g1/posts/p1/replies")));
    await ng(getDocs(collection(as("carol"), "groups/g1/posts/p2/replies")));
    await ng(getDocs(collection(as("dave"), "groups/g1/posts/p1/replies")));
  });

  it("同じ id で、入っていないグループの写しにも返信を入れられる", async () => {
    const db = as("carol");
    await ok(reply(db, "g2", "q1", "r1", "carol"));
    await ok(reply(db, "g1", "p1", "r1", "carol"));
    await ng(reply(as("dave"), "g1", "p1", "r2", "dave"));
    await ng(reply(db, "g1", "p2", "r3", "carol"));
    // なりすましはだめ
    await ng(reply(db, "g1", "p1", "r4", "alice"));
  });

  it("自分の返信はどの写しからも消せる。写しのどれかの作成者は、人の返信も消せる", async () => {
    await ok(reply(as("carol"), "g1", "p1", "r1", "carol"));
    await ok(unreply(as("carol"), "g1", "p1", "r1"));
    // bob は g2 の作成者。g1 の写しにある alice の返信も消せる
    await ok(unreply(as("bob"), "g1", "p1", "old"));
    // carol は作成者ではないので、人の返信は消せない
    await ok(reply(as("alice"), "g1", "p1", "r5", "alice"));
    await ng(unreply(as("carol"), "g1", "p1", "r5"));
  });
});

// ---- 掲示板（2026-12-14）：1人1日1本のスレッド ----
describe("掲示板 groups/{gid}/board", () => {
  /** 日本時間の YYYYMMDD（src/cloud/model.ts の boardDay と同じ） */
  const jst = (t: number) => {
    const d = new Date(t + 9 * 3600000);
    return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  };
  const today = jst(Date.now());
  beforeEach(async () => {
    const admin = as("admin");
    await setDoc(doc(admin, "groups/g1"), {
      name: "ぐる",
      hue: 10,
      ownerId: "alice",
      code: "ABCDEFGH",
      memberCount: 2,
      lastMember: "bob",
      createdAt: serverTimestamp(),
    });
    for (const m of ["alice", "bob"])
      await setDoc(doc(admin, `groups/g1/members/${m}`), {
        name: "あり",
        icon,
        days: {},
        lastStudyAt: 0,
      });
  });

  const note = (uid: string, extra: Record<string, unknown> = {}) => ({
    uid,
    name: "あり",
    icon,
    text: "今日は数学の日",
    kind: "goal",
    day: today,
    createdAt: serverTimestamp(),
    lastAt: serverTimestamp(),
    likes: [],
    ...extra,
  });
  const put = (
    db: Firestore,
    uid: string,
    extra: Record<string, unknown> = {},
    id = `${uid}_${today}`,
  ) => setDoc(doc(db, `groups/g1/board/${id}`), note(uid, extra));
  const reply = (
    db: Firestore,
    bid: string,
    rid: string,
    uid: string,
    inboxTo?: string,
  ) => {
    const b = writeBatch(db);
    b.set(doc(db, `groups/g1/board/${bid}/replies/${rid}`), {
      uid,
      name: "ぼぶ",
      icon,
      text: "がんばれ",
      createdAt: serverTimestamp(),
    });
    b.update(doc(db, `groups/g1/board/${bid}`), {
      replyCount: increment(1),
      lastReply: rid,
      lastAt: serverTimestamp(),
    });
    if (inboxTo) {
      b.set(doc(db, `inbox/${inboxTo}/items/${rid}`), {
        from: uid,
        name: "ぼぶ",
        icon,
        text: "がんばれ",
        gid: "g1",
        pid: bid,
        rid,
        gname: "ぐる",
        k: "b",
        createdAt: serverTimestamp(),
      });
    }
    return b.commit();
  };

  it("メンバーは今日のスレッドを1本立てられる。2本目は立てられない", async () => {
    const db = as("alice");
    await ok(put(db, "alice"));
    await ng(put(db, "alice", { text: "2本目" }));
    await ok(getDocs(collection(as("bob"), "groups/g1/board")));
  });

  it("人の名前・別の日・決めていない種類・長すぎる・メンバーでない人は断る", async () => {
    const db = as("alice");
    await ng(put(db, "bob", {}, `bob_${today}`));
    await ng(put(db, "alice", {}, `alice_20200101`));
    await ng(put(db, "alice", { day: "20200101" }, "alice_20200101"));
    await ng(put(db, "alice", { kind: "spam" }));
    await ng(put(db, "alice", { text: "あ".repeat(801) }));
    await ng(put(db, "alice", { likes: ["bob"] }));
    await ng(put(as("carol"), "carol"));
    await ng(getDocs(collection(as("carol"), "groups/g1/board")));
  });

  it("返信すると数が増えて上に上がる。立てた人の受信箱にも入れられる", async () => {
    await ok(put(as("alice"), "alice"));
    const bid = `alice_${today}`;
    await ok(reply(as("bob"), bid, "r1", "bob", "alice"));
    await ng(reply(as("carol"), bid, "r2", "carol"));
    const after = await getDoc(doc(as("alice"), `groups/g1/board/${bid}`));
    expect(after.data()?.replyCount).toBe(1);
  });

  it("いいねは自分の分だけ。直せるのは立てた本人だけ。消せるのは本人と作成者", async () => {
    await ok(put(as("bob"), "bob"));
    const bid = `bob_${today}`;
    await ok(
      updateDoc(doc(as("alice"), `groups/g1/board/${bid}`), {
        likes: arrayUnion("alice"),
      }),
    );
    await ng(
      updateDoc(doc(as("alice"), `groups/g1/board/${bid}`), {
        likes: ["alice", "bob"],
      }),
    );
    await ok(
      updateDoc(doc(as("bob"), `groups/g1/board/${bid}`), {
        text: "直した",
        kind: "talk",
        edited: true,
      }),
    );
    await ng(
      updateDoc(doc(as("alice"), `groups/g1/board/${bid}`), {
        text: "人のを直す",
        edited: true,
      }),
    );
    await ng(
      updateDoc(doc(as("bob"), `groups/g1/board/${bid}`), { day: "20200101" }),
    );
    // alice はグループの作成者
    await ok(deleteDoc(doc(as("alice"), `groups/g1/board/${bid}`)));
  });
});
