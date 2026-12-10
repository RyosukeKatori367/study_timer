// 振動（2026-12-10、ユーザーの希望：タブが切り替わったら「ぽこっ」）。
// - Android などは navigator.vibrate
// - iPhone（iOS 18 以降の Safari）は vibrate がないので、スイッチ型のチェックボックスを押したときの軽い振動を使う
//   （見えないスイッチをラベルから押す。指で触っている流れの中で呼ぶと効く。古い iOS では何も起きない）

let label: HTMLLabelElement | null = null;

function iosSwitch(): HTMLLabelElement {
  if (label) return label;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.id = 'haptic-switch';
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  label = document.createElement('label');
  label.htmlFor = input.id;
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
  label.append(input);
  document.body.append(label);
  return label;
}

/** 軽く1回ふるわせる */
export function haptic(): void {
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(8);
      return;
    }
    iosSwitch().click();
  } catch {
    /* ふるえなくても動く */
  }
}
