// 振動（2026-12-10、ユーザーの希望：タブが切り替わったら「ぽこっ」）。
// - Android などは navigator.vibrate
// - iPhone の Safari には vibrate がないので、スイッチ型のチェックボックス（iOS 18 から）を押したときの軽い振動を使う。
//   iPhone では、指を離した瞬間（touchend / click の中）でないとふるえない（なぞっている途中はふるわせられない）
// - iPhone のやり方は2つ。A：毎回スイッチを作って押してすぐ消す（見えない）。B：画面のすみに置いたままの透明なスイッチを押す。
//   どちらが効くかを、ラボの「メニュー」タブのボタンで試せる。選んだほうをこの端末に覚える

const KEY = 'studytimer:hapticWay';
export type HapticWay = 'a' | 'b';

export function hapticWay(): HapticWay {
  try {
    return localStorage.getItem(KEY) === 'b' ? 'b' : 'a';
  } catch {
    return 'a';
  }
}

export function setHapticWay(w: HapticWay): void {
  try {
    localStorage.setItem(KEY, w);
  } catch {
    /* 覚えられなくても動く */
  }
}

let kept: HTMLLabelElement | null = null;

function switchA(): void {
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  label.append(input);
  document.head.append(label);
  label.click();
  label.remove();
}

function switchB(): void {
  if (!kept || !kept.isConnected) {
    kept = document.createElement('label');
    kept.setAttribute('aria-hidden', 'true');
    kept.style.cssText =
      'position:fixed;left:0;bottom:0;width:1px;height:1px;overflow:hidden;opacity:0.01;pointer-events:none;z-index:-1';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    kept.append(input);
    document.body.append(kept);
  }
  kept.click();
}

/** 軽く1回ふるわせる。指を離したときのイベント（touchend・click）の中で呼ぶこと */
export function haptic(way: HapticWay = hapticWay()): void {
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(8);
      return;
    }
    if (way === 'b') switchB();
    else switchA();
  } catch {
    /* ふるえなくても動く */
  }
}
