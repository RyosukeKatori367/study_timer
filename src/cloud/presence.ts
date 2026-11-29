// 今いるかどうか（オンライン・勉強中）を、入っているグループのメンバー文書に書く。
// 書くのは様子が変わったときと、アプリを開いているあいだ数分ごと。計測中は書かない
// （画面を消して勉強していても「勉強中」のまま。見る側が時間で区切る。src/pages/group/fmt.ts の presenceOf）。

import { PRESENCE_BEAT_MS } from '../pages/group/fmt';
import { loadRun, settings } from '../store';
import { cloudUser } from './account';
import { fb } from './firebase';
import { cachedProfile, getProfile } from './profile';

type Act = 'on' | 'run' | 'off' | 'hide';

let started = false;
let lastKey = '';
let lastAt = 0;
let refused = false;

function current(): { act: Act; runFrom?: number } {
  if (!settings.presence) return { act: 'hide' };
  const r = loadRun();
  const runEl = document.getElementById('run');
  if (r && runEl && !runEl.hidden) return { act: 'run', runFrom: r.startedAt };
  return { act: document.visibilityState === 'visible' ? 'on' : 'off' };
}

/** 今の様子を送る。同じ様子なら、オンラインのときだけ間かくをあけて送り直す */
export async function sendPresence(force = false): Promise<void> {
  const u = cloudUser();
  if (!u || refused) return;
  const s = current();
  const key = `${s.act}:${s.runFrom ?? ''}`;
  const now = Date.now();
  if (!force && key === lastKey && (s.act !== 'on' || now - lastAt < PRESENCE_BEAT_MS - 10_000)) return;
  const p = cachedProfile() ?? (await getProfile().catch(() => null));
  if (!p || p.groupIds.length === 0) return;
  lastKey = key;
  lastAt = now;
  const { db, F } = await fb();
  const data =
    s.act === 'hide'
      ? { act: 'hide', seen: F.deleteField(), runFrom: F.deleteField() }
      : { act: s.act, seen: F.serverTimestamp(), runFrom: s.runFrom ?? F.deleteField() };
  await Promise.all(
    p.groupIds.map((gid) =>
      F.updateDoc(F.doc(db, 'groups', gid, 'members', u.uid), data).catch((e: { code?: string }) => {
        // ルールが古いうちは送らない（次に開いたときにまた試す）
        if (e?.code === 'permission-denied') refused = true;
      }),
    ),
  );
}

/** ログインしているときに1回呼ぶ */
export function startPresence(): void {
  if (started) return;
  started = true;
  const kick = () => void sendPresence().catch(() => undefined);
  document.addEventListener('visibilitychange', kick);
  const runEl = document.getElementById('run');
  if (runEl) new MutationObserver(kick).observe(runEl, { attributes: true, attributeFilter: ['hidden'] });
  setInterval(() => {
    if (document.visibilityState === 'visible') kick();
  }, PRESENCE_BEAT_MS);
  kick();
}

/** 設定を変えたとき・グループに入ったとき */
export function presenceChanged(): void {
  void sendPresence(true).catch(() => undefined);
}

/** ログアウトしたとき */
export function stopPresence(): void {
  lastKey = '';
  refused = false;
}
