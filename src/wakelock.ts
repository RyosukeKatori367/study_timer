// 計測中に画面が消えないようにする（Wake Lock API）。
// ホーム画面から開いた Web アプリでは iOS 18.4 以降で効く。
//
// iOS は「画面を触った直後」でないとロックを取らせてくれない。
// アプリに戻ったときやアプリを開き直したときは触っていないので断られる。
// そこで、外れているあいだは次に画面を触ったときに取り直し、
// それまでは計測画面に「タップで画面をつけたままに」を出す（onAwakeBlocked）。

let wanted = false;
let lock: WakeLockSentinel | null = null;
let pending = false;
/** 触った直後に頼んでも断られた（省電力モードなど）。setAwake し直すまで頼まない */
let refused = false;
let blocked = false;
const listeners = new Set<(blocked: boolean) => void>();

function setBlocked(b: boolean): void {
  if (b === blocked) return;
  blocked = b;
  for (const f of listeners) f(b);
}

/** 外れているか（つけたままにしたいのにロックがない）を知らせる。今の値もすぐ渡す */
export function onAwakeBlocked(f: (blocked: boolean) => void): () => void {
  listeners.add(f);
  f(blocked);
  return () => listeners.delete(f);
}

async function acquire(byGesture: boolean): Promise<void> {
  if (!wanted || lock || pending || refused || document.visibilityState !== 'visible') return;
  if (!('wakeLock' in navigator)) return;
  pending = true;
  try {
    // await より前に request を呼ぶ（触った直後のうちに頼むため）
    const l = await navigator.wakeLock.request('screen');
    if (!wanted) {
      void l.release().catch(() => undefined);
      return;
    }
    lock = l;
    setBlocked(false);
    l.addEventListener('release', () => {
      if (lock === l) lock = null;
      // 見えているのに外れた（iOS が外した）ときは、次に触ったら取り直す
      if (wanted && document.visibilityState === 'visible') setBlocked(true);
    });
  } catch {
    if (byGesture) {
      // 触った直後でも断られた → 省電力モードなど。しつこく出さない
      refused = true;
      setBlocked(false);
    } else {
      setBlocked(true);
    }
  } finally {
    pending = false;
  }
}

export function setAwake(on: boolean): void {
  wanted = on;
  refused = false;
  if (on) {
    void acquire(false);
  } else {
    setBlocked(false);
    if (lock) {
      void lock.release().catch(() => undefined);
      lock = null;
    }
  }
}

/** 計測画面のヒントを押したとき（どこを触っても同じだが、ボタンとしても置く） */
export function retryAwake(): void {
  void acquire(true);
}

// アプリを裏に回すとロックが外れるので、戻ってきたら取り直す（iOS では断られることが多い）
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void acquire(false);
});

// 外れていたら、次に画面を触ったときに取り直す。
// iOS で「触った直後」と数えられるのは指を離したとき（touchend・pointerup・click）
for (const type of ['touchend', 'pointerup', 'click', 'keydown'] as const) {
  document.addEventListener(
    type,
    () => {
      if (wanted && !lock && !pending) void acquire(true);
    },
    { capture: true, passive: true },
  );
}
