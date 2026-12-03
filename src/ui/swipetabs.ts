// 横にスワイプして、上の切り替え（統計｜カレンダー、タイムライン｜ランキング｜チャット）を変える（2026-12-03、ユーザーの希望）。
// 縦のスクロールや、横に動かすもの（入力欄・スライダー・陣取りの盤面など）とはぶつからないようにする。

const IGNORE = 'input, textarea, select, [contenteditable], .fes-board, .crop-stage, [data-noswipe], .drag-handle';

/** 横にさっとスワイプしたら cb（左へ = +1、右へ = -1） */
export function onSwipe(el: HTMLElement, cb: (dir: 1 | -1) => void): void {
  let x0 = 0;
  let y0 = 0;
  let t0 = 0;
  let ok = false;
  el.addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0];
      const target = e.target as Element | null;
      ok = e.touches.length === 1 && !target?.closest(IGNORE) && !hScrollable(target, el);
      x0 = t.clientX;
      y0 = t.clientY;
      t0 = performance.now();
    },
    { passive: true },
  );
  el.addEventListener(
    'touchend',
    (e) => {
      if (!ok) return;
      ok = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - x0;
      const dy = t.clientY - y0;
      if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.6 && performance.now() - t0 < 800) cb(dx < 0 ? 1 : -1);
    },
    { passive: true },
  );
}

/** 横にスクロールできる要素の中で始まったか */
function hScrollable(t: Element | null, stop: HTMLElement): boolean {
  for (let n = t; n && n !== stop; n = n.parentElement) {
    if (n instanceof HTMLElement && n.scrollWidth > n.clientWidth + 2) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

/** 切り替えたあと、中身を横からすっと出す */
export function slideIn(el: HTMLElement, dir: 1 | -1): void {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  el.animate(
    [
      { transform: `translateX(${dir * 28}px)`, opacity: 0.2 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 220, easing: 'cubic-bezier(.2,.8,.3,1)' },
  );
}
