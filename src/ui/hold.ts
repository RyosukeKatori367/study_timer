// 長押しで押せるボタン（2026-12-07、ユーザーの指示：実績・ログボ・シーズン報酬のグミ回収。長さは 1100ms、ラボで決めた）。
// ボタンに data-hold を付けると、HOLD_MS 押し続けたときだけ click が届く。
// 押している間はボタンの中が左から満ちていき（CSS .holding）、押し始めからグミ回収の音が鳴る。
// 普通のタップの click は止めて「長押しで受け取れます」と出す。キーボード・読み上げの click（detail 0）はそのまま通す。

import * as sfx from '../sfx';
import type { SampleVoice } from '../samples';
import { toast } from './toast';

export const HOLD_MS = 1100;
/** ラボで変えた長さ（この端末だけ。lab.ts） */
export const LAB_HOLD = 'gumiben-lab:hold-ms';
export function holdMs(): number {
  try {
    const v = Number(localStorage.getItem(LAB_HOLD));
    return v >= 200 && v <= 3000 ? v : HOLD_MS;
  } catch {
    return HOLD_MS;
  }
}
/** 動いたら長押しをやめる（スクロールしようとしたとき） */
const MOVE_PX = 12;

export function installHold(): void {
  let cur: { el: HTMLElement; id: number; x: number; y: number; timer: number; voice: SampleVoice | null } | null = null;
  /** 長押しが終わった直後の指を離した click は、案内を出さずに捨てる */
  let swallowNext = false;

  const cancel = () => {
    if (!cur) return;
    clearTimeout(cur.timer);
    cur.voice?.stop(0.15);
    cur.el.classList.remove('holding');
    cur = null;
  };

  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>('[data-hold]');
      if (!el || (el as HTMLButtonElement).disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
      cancel();
      swallowNext = false;
      const ms = holdMs();
      el.style.setProperty('--hold-ms', `${ms}ms`);
      // 今の幅から満たしはじめる（クラスを付け直してアニメーションをやり直す）
      void el.offsetWidth;
      el.classList.add('holding');
      const voice = sfx.collect();
      const timer = window.setTimeout(() => {
        if (!cur || cur.el !== el) return;
        cur = null;
        el.classList.remove('holding');
        el.classList.add('held');
        setTimeout(() => el.classList.remove('held'), 400);
        navigator.vibrate?.(20);
        sfx.collectDone();
        swallowNext = true;
        // 指を離したときの click は下で捨てる。ここで受け取る
        if (el.isConnected) el.click();
      }, ms);
      cur = { el, id: e.pointerId, x: e.clientX, y: e.clientY, timer, voice };
    },
    { passive: true },
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (cur && e.pointerId === cur.id && Math.hypot(e.clientX - cur.x, e.clientY - cur.y) > MOVE_PX) cancel();
    },
    { passive: true },
  );
  for (const ev of ['pointerup', 'pointercancel'] as const) {
    document.addEventListener(ev, (e) => {
      if (cur && e.pointerId === cur.id) cancel();
    });
  }
  // 長押し中に iPhone のメニューが出ないように
  document.addEventListener('contextmenu', (e) => {
    if ((e.target as Element | null)?.closest('[data-hold]')) e.preventDefault();
  });
  // 普通のタップは通さない（ほかの click より先に止める）
  window.addEventListener(
    'click',
    (e) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>('[data-hold]');
      if (!el || e.detail === 0) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (swallowNext) {
        swallowNext = false;
        return;
      }
      toast('長押しで受け取れます');
    },
    true,
  );
}
