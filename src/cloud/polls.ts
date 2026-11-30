// 機能のアンケートの票（polls/{投票の id}/votes/{uid} = { c: 選んだもの, at }）。
// 1人1つの文書なので1人1票。数は選択肢ごとに count で数える（読むのは1回につき選択肢の数だけ）。

import { cloudUser } from './account';
import { fb } from './firebase';

export async function pollResult(pollId: string, choiceIds: string[]): Promise<{ counts: number[]; mine: string | null }> {
  const { db, F } = await fb();
  const col = F.collection(db, 'polls', pollId, 'votes');
  const u = cloudUser();
  const [counts, mine] = await Promise.all([
    Promise.all(choiceIds.map(async (c) => (await F.getCountFromServer(F.query(col, F.where('c', '==', c)))).data().count)),
    u ? F.getDoc(F.doc(col, u.uid)).then((s) => (s.exists() ? ((s.data() as { c?: string }).c ?? null) : null)) : Promise.resolve(null),
  ]);
  return { counts, mine };
}

export async function votePoll(pollId: string, choice: string): Promise<void> {
  const u = cloudUser();
  if (!u) throw new Error('ログインが必要です');
  const { db, F } = await fb();
  await F.setDoc(F.doc(db, 'polls', pollId, 'votes', u.uid), { c: choice, at: F.serverTimestamp() });
}
