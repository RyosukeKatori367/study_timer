// ≡ をつかんで並べ替える（教材の並べ替え・ホームの並べ替え・テストのグラフの並べ替え）。

/** つかむところの ≡ */
export const HANDLE = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8h16M4 12h16M4 16h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

/**
 * ≡ をつかんで、同じ一覧の中で上下に動かす。離したら onDrop。
 * 行をページの中で入れかえると、iPhone では ≡ の「指でつかんでいる」がはずれて、離したことが届かなくなる
 * （2026-12-15、テストのグラフの並べ替えで行が浮いたまま重なった）。なので、指の動きはページ全体（document）で見る
 */
export function bindDrag(handle: HTMLElement, onDrop: () => void): void {
  handle.addEventListener('pointerdown', (e) => {
    const row = handle.closest<HTMLElement>('.sort-row');
    if (!row || row.classList.contains('dragging')) return;
    e.preventDefault();
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* つかめなくても document で見ているので動く */
    }
    row.classList.add('dragging');
    let startY = e.clientY;
    let moved = false;
    const mine = (ev: PointerEvent) => ev.pointerId === e.pointerId;
    const move = (ev: PointerEvent) => {
      if (!mine(ev)) return;
      ev.preventDefault();
      let dy = ev.clientY - startY;
      // 高さのちがう行（下に印のボタンがある行など）でも、となりの行の半分をこえたら入れかえる
      for (;;) {
        const prev = row.previousElementSibling as HTMLElement | null;
        const next = row.nextElementSibling as HTMLElement | null;
        if (next?.classList.contains('sort-row') && dy > next.offsetHeight / 2) {
          next.after(row);
          startY += next.offsetHeight;
          dy -= next.offsetHeight;
        } else if (prev?.classList.contains('sort-row') && dy < -prev.offsetHeight / 2) {
          prev.before(row);
          startY -= prev.offsetHeight;
          dy += prev.offsetHeight;
        } else break;
        moved = true;
      }
      row.style.transform = `translateY(${dy}px)`;
    };
    const up = (ev: PointerEvent) => {
      if (!mine(ev)) return;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      row.style.transform = '';
      row.classList.remove('dragging');
      if (moved) onDrop();
    };
    document.addEventListener('pointermove', move, { passive: false });
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  });
}
