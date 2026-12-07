// フェスの Firestore（src/fes.ts）。
// fes/{id}/users/{uid}：{ team, ms, days, used, name?, icon?, tag?, updatedAt }（自分の分だけ書ける。陣営はあとから変えられない）
// fes/{id}/board/map：{ t: { c0: 'kotsu', … } }（参加した人が塗る。1回で40マスまで。終わったら塗れない）
// fes/{id}/board/s{YYYYMMDD}：その日の0:00（日本時間）の盤面（2026-12-07〜。作るだけ・変えられない）
// fes/{id}/result/final：確定した結果（終わって24時間たったら、最初に開いた人が1回だけ書く・変えられない）

import { cloudUser } from './account';
import { fb } from './firebase';
import { shownAs } from './events';
import { FESTS, fesNow, myFesStats, myTeam, type FesFinal, type FesMember, FES_SETTLE_MS } from '../fes';

const PUB = 'studytimer:fespub';

/** 参加する（陣営を決める）。もう参加していたら、その陣営のまま */
export async function joinFes(id: string, team: string): Promise<void> {
  const u = cloudUser();
  if (!u) throw new Error('ログインしてください');
  const f = FESTS.find((x) => x.id === id)!;
  const { db, F } = await fb();
  const ref = F.doc(db, 'fes', id, 'users', u.uid);
  const now = await F.getDoc(ref);
  if (now.exists()) return;
  const { ms, days } = myFesStats(f);
  const who = await shownAs();
  await F.setDoc(ref, { team, ms, days, used: 0, ...(who ?? {}), updatedAt: F.serverTimestamp() });
}

/** 自分の参加の文書（ほかの端末で参加したときに、陣営を合わせる） */
export async function myFesEntry(id: string): Promise<{ team: string; used: number } | null> {
  const u = cloudUser();
  if (!u) return null;
  const { db, F } = await fb();
  const d = await F.getDoc(F.doc(db, 'fes', id, 'users', u.uid));
  if (!d.exists()) return null;
  const x = d.data() as { team: string; used?: number };
  return { team: x.team, used: x.used ?? 0 };
}

/** 自分の合計・日ごとを送る（前と同じなら送らない）。参加していない・終わって1日たったら送らない */
export async function publishFes(used?: number): Promise<boolean> {
  const u = cloudUser();
  const f = fesNow();
  if (!u || !f || !myTeam(f) || Date.now() >= f.end + FES_SETTLE_MS) return false;
  const { ms, days } = myFesStats(f);
  const who = await shownAs();
  const sig = JSON.stringify([u.uid, f.id, ms, days, used ?? null, who]);
  if (used === undefined && localStorage.getItem(PUB) === sig) return false;
  const { db, F } = await fb();
  const ref = F.doc(db, 'fes', f.id, 'users', u.uid);
  const data: Record<string, unknown> = { ms, days, ...(who ?? {}), updatedAt: F.serverTimestamp() };
  if (used !== undefined) data.used = used;
  // 名前を出さないにしたときは消す
  if (!who) Object.assign(data, { name: F.deleteField(), icon: F.deleteField(), tag: F.deleteField() });
  await F.setDoc(ref, data, { merge: true });
  try {
    localStorage.setItem(PUB, sig);
  } catch {
    /* 次にまた送るだけ */
  }
  return true;
}

/** 参加した人の一覧 */
export async function fesMembers(id: string): Promise<FesMember[]> {
  const { db, F } = await fb();
  const snap = await F.getDocs(F.collection(db, 'fes', id, 'users'));
  return snap.docs.map((d) => {
    const x = d.data() as Partial<FesMember>;
    return { uid: d.id, team: x.team ?? '', ms: x.ms ?? 0, days: x.days ?? {}, used: x.used ?? 0, name: x.name, icon: x.icon, tag: x.tag };
  });
}

/** 盤面を見張る。やめる関数を返す */
export async function watchBoard(id: string, cb: (t: Record<string, string>) => void): Promise<() => void> {
  const { db, F } = await fb();
  return F.onSnapshot(
    F.doc(db, 'fes', id, 'board', 'map'),
    (d) => cb(((d.data() as { t?: Record<string, string> } | undefined)?.t ?? {}) as Record<string, string>),
    (e) => console.warn('盤面を読めませんでした', e),
  );
}

/** 塗る（tiles は { c37: 陣営 }）。そのあと自分の塗った数を送る */
export async function paintFes(id: string, tiles: Record<string, string>, used: number): Promise<void> {
  const { db, F } = await fb();
  await F.setDoc(F.doc(db, 'fes', id, 'board', 'map'), { t: tiles }, { merge: true });
  await publishFes(used);
}

/** とっておいた毎日の盤面（日付 → 盤面） */
export async function fesSnapshots(id: string): Promise<Record<string, Record<string, string>>> {
  const { db, F } = await fb();
  const snap = await F.getDocs(F.collection(db, 'fes', id, 'board'));
  const out: Record<string, Record<string, string>> = {};
  snap.forEach((d) => {
    const m = /^s(\d{4})(\d{2})(\d{2})$/.exec(d.id);
    if (m) out[`${m[1]}-${m[2]}-${m[3]}`] = ((d.data() as { t?: Record<string, string> }).t ?? {}) as Record<string, string>;
  });
  return out;
}

/** その日の盤面をとっておく（もうあれば何もしない。ルールで書き換えは断られる） */
export async function saveFesSnapshot(id: string, snapId: string, t: Record<string, string>): Promise<void> {
  const { db, F } = await fb();
  try {
    await F.setDoc(F.doc(db, 'fes', id, 'board', snapId), { t });
  } catch (e) {
    // もうある（ほかの人が先にとっておいた）
    if ((e as { code?: string }).code !== 'permission-denied') throw e;
  }
}

/** 確定した結果（まだなければ null） */
export async function getFesFinal(id: string): Promise<FesFinal | null> {
  const { db, F } = await fb();
  const d = await F.getDoc(F.doc(db, 'fes', id, 'result', 'final'));
  return d.exists() ? (d.data() as FesFinal) : null;
}

/** 確定した結果を書く（もうあれば、そちらを返す） */
export async function saveFesFinal(id: string, x: FesFinal): Promise<FesFinal> {
  const { db, F } = await fb();
  const ref = F.doc(db, 'fes', id, 'result', 'final');
  try {
    await F.setDoc(ref, { ...x, at: F.serverTimestamp() });
    return x;
  } catch (e) {
    const d = await F.getDoc(ref);
    if (d.exists()) return d.data() as FesFinal;
    throw e;
  }
}

/** アカウントを消すときに、自分の分を消す */
export async function deleteMyFes(uid: string): Promise<void> {
  const { db, F } = await fb();
  for (const f of FESTS) await F.deleteDoc(F.doc(db, 'fes', f.id, 'users', uid)).catch(() => undefined);
}
