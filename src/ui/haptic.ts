// 振動（2026-12-10、ユーザーの希望：タブが切り替わったら「ぽこっ」）。
// - Android などは navigator.vibrate
// - iPhone の Safari には vibrate がないので、スイッチ型のチェックボックス（iOS 18 から）を押したときの軽い振動を使う。
//   毎回あたらしいスイッチを作って、ラベルから押して、すぐ消す。
//   iPhone では、指を離した瞬間（touchend / pointerup / click の中）でないとふるえない（なぞっている途中はふるわせられない）

/** 軽く1回ふるわせる。指を離したときのイベントの中で呼ぶこと */
export function haptic(): void {
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(8);
      return;
    }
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
  } catch {
    /* ふるえなくても動く */
  }
}
