// 世界で1人だけのタグ（★6、2026-12-07）の持ち主。unique/{タグ} = { uid, name, at }。
// だれでも読める。作れるのは自分の名前でまだだれも持っていないときだけ（ルールで止める）。変えられない。消せるのは持ち主だけ。

import { cloudUser } from "./account";
import { fb } from "./firebase";

export interface UniqueOwner {
  uid: string;
  name: string;
}

/** 持ち主がいるタグの一覧 */
export async function listUnique(): Promise<Record<string, UniqueOwner>> {
  const { db, F } = await fb();
  const snap = await F.getDocs(F.collection(db, "unique"));
  const out: Record<string, UniqueOwner> = {};
  snap.forEach((d) => {
    const x = d.data() as Partial<UniqueOwner>;
    if (typeof x.uid === "string")
      out[d.id] = {
        uid: x.uid,
        name: typeof x.name === "string" ? x.name : "",
      };
  });
  return out;
}

/**
 * 自分のものにする。ok：自分のものになった（もう自分のものだったときも）、taken：ほかの人が先に持っていた。
 * つながらないときなどは投げる（あとでもう一度）
 */
export async function claimUnique(
  tag: string,
  name: string,
): Promise<"ok" | "taken"> {
  const u = cloudUser();
  if (!u) throw new Error("ログインしていません");
  const { db, F } = await fb();
  const ref = F.doc(db, "unique", tag);
  try {
    await F.setDoc(ref, {
      uid: u.uid,
      name: Array.from(name).slice(0, 1000).join("") || "名無し",
      at: F.serverTimestamp(),
    });
    return "ok";
  } catch (e) {
    if ((e as { code?: string }).code !== "permission-denied") throw e;
    // もう文書がある（ルールで書き換えを断られた）：だれのものか確かめる。読めなければ投げる
    const snap = await F.getDoc(ref);
    if (!snap.exists()) throw e;
    return (snap.data() as UniqueOwner).uid === u.uid ? "ok" : "taken";
  }
}

/** アカウントを消すとき：持っていたタグを手放す（またガチャに出る） */
export async function releaseMyUnique(uid: string): Promise<void> {
  const { db, F } = await fb();
  const snap = await F.getDocs(
    F.query(F.collection(db, "unique"), F.where("uid", "==", uid)),
  );
  await Promise.all(
    snap.docs.map((d) => F.deleteDoc(d.ref).catch(() => undefined)),
  );
}
