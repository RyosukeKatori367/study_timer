// 下のメニューの「今いるところ」の丸（2026-12-10、ユーザーの希望）。
// - 指で横にすーっとなぞると、丸が指についてくる。項目のまん中では少し吸い付く（磁力）
// - 離すと、いちばん近い項目にばねで戻って、そのタブを開く
// - 速く動くほど横に伸びて縦に縮み、止まるとぷよっと揺れる
// 強さはラボの「メニュー」タブで変えられる（この端末に保存。アプリは開いたときに読む）。

export interface PillParams {
  /** 磁力 0〜1（0：指にそのまま、1：項目のまん中にかなり吸い付く） */
  magnet: number;
  /** 伸び 0〜1（速いときにどれだけ横に伸びるか） */
  stretch: number;
  /** ぷよぷよ 0〜1（止まったあとにどれだけ揺れるか） */
  wobble: number;
  /** ばねの速さ 0〜1（離したあと、どれだけ速く戻るか） */
  speed: number;
}

export const PILL_DEFAULTS: PillParams = { magnet: 0.55, stretch: 0.5, wobble: 0.5, speed: 0.5 };
const KEY = 'studytimer:navPill';

export function readPillParams(): PillParams {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PillParams>;
    const n = (x: unknown, d: number) => (typeof x === 'number' && x >= 0 && x <= 1 ? x : d);
    return {
      magnet: n(v.magnet, PILL_DEFAULTS.magnet),
      stretch: n(v.stretch, PILL_DEFAULTS.stretch),
      wobble: n(v.wobble, PILL_DEFAULTS.wobble),
      speed: n(v.speed, PILL_DEFAULTS.speed),
    };
  } catch {
    return { ...PILL_DEFAULTS };
  }
}

export function savePillParams(p: PillParams): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* 覚えられなくても動く */
  }
}

/**
 * 磁力：項目のまん中からのずれ d（-1〜1、±1 が隣との境目）を、丸の位置のずれに変える。
 * 磁力が強いほど、まん中の近くでは動きにくく（吸い付く）、境目の近くで一気に隣へ動く。
 */
export function magnetize(d: number, magnet: number): number {
  const p = 1 + magnet * 3;
  return Math.sign(d) * Math.pow(Math.min(1, Math.abs(d)), p);
}

export interface NavPill {
  /** 今いる項目（aria-current）に合わせる。jump なら動かさずにその場所へ */
  sync(jump?: boolean): void;
  setParams(p: PillParams): void;
  destroy(): void;
}

/**
 * nav（ボタンが横に並んだもの）に丸を付ける。
 * select：指を離したときに、その項目を選ぶ（ふつうはボタンの click）
 */
export function attachNavPill(nav: HTMLElement, select: (btn: HTMLElement) => void, params = readPillParams()): NavPill {
  let P = params;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const pill = document.createElement('span');
  pill.className = 'nav-pill';
  pill.setAttribute('aria-hidden', 'true');
  nav.prepend(pill);
  nav.classList.add('has-pill');

  const buttons = () => [...nav.querySelectorAll<HTMLElement>(':scope > button')];
  const centers = () => buttons().map((b) => b.offsetLeft + b.offsetWidth / 2);
  const currentIndex = () => buttons().findIndex((b) => b.getAttribute('aria-current') === 'page');

  // 位置のばね（x：丸のまん中）と、形のばね（s：横の伸び。1 がふつう）
  let x = 0;
  let v = 0;
  let target = 0;
  let s = 1;
  let sv = 0;
  let visible = false;
  let raf = 0;
  let last = 0;
  let dragging = false;

  const stiffness = () => 260 + P.speed * 520; // 位置のばね
  const damping = () => 2 * Math.sqrt(stiffness()) * (0.78 + (1 - P.wobble) * 0.22);
  const shapeK = () => 340 + P.speed * 260; // 形のばね
  const shapeDamp = () => 2 * Math.sqrt(shapeK()) * (0.12 + (1 - P.wobble) * 0.75); // 小さいほどぷよぷよ

  const paint = () => {
    const w = buttons()[0]?.offsetWidth ?? 52;
    const sx = reduce ? 1 : Math.max(0.7, Math.min(1.7, s));
    const sy = reduce ? 1 : Math.max(0.75, Math.min(1.25, 1 / Math.sqrt(sx)));
    pill.style.width = `${w}px`;
    pill.style.transform = `translate3d(${(x - w / 2).toFixed(2)}px, 0, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    pill.style.opacity = visible ? '1' : '0';
  };

  const step = (now: number) => {
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016);
    last = now;
    // 位置
    const a = -stiffness() * (x - target) - damping() * v;
    v += a * dt;
    x += v * dt;
    // 形：速いほど横に伸びる（伸びた形に向かうばね。止まると 1 に戻りながら揺れる）
    const want = 1 + Math.min(0.6, (Math.abs(v) / 1400) * (0.2 + P.stretch * 1.6));
    const sa = -shapeK() * (s - want) - shapeDamp() * sv;
    sv += sa * dt;
    s += sv * dt;
    paint();
    const still = !dragging && Math.abs(x - target) < 0.3 && Math.abs(v) < 4 && Math.abs(s - 1) < 0.002 && Math.abs(sv) < 0.02;
    if (still) {
      x = target;
      v = 0;
      s = 1;
      sv = 0;
      paint();
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(step);
  };
  const kick = () => {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(step);
  };

  const sync = (jump = false) => {
    const i = currentIndex();
    visible = i >= 0;
    if (i < 0) return paint();
    target = centers()[i];
    if (jump || reduce) {
      x = target;
      v = 0;
      s = 1;
      sv = 0;
      return paint();
    }
    kick();
  };

  // ---- 指でなぞる ----
  let down: { id: number; x0: number; y0: number } | null = null;
  let near = -1;
  let endedAt = 0;
  const nearest = (px: number) => {
    const cs = centers();
    let best = 0;
    for (let i = 1; i < cs.length; i++) if (Math.abs(cs[i] - px) < Math.abs(cs[best] - px)) best = i;
    return best;
  };
  /** 指の位置（nav の中の x）を、磁力をかけた丸の位置にする */
  const follow = (px: number) => {
    const cs = centers();
    const gap = cs.length > 1 ? cs[1] - cs[0] : 60;
    const i = nearest(px);
    if (px < cs[0]) target = cs[0] - Math.min(gap * 0.2, (cs[0] - px) * 0.3); // 端より外は少しだけ（ゴムのように）
    else if (px > cs[cs.length - 1]) target = cs[cs.length - 1] + Math.min(gap * 0.2, (px - cs[cs.length - 1]) * 0.3);
    else target = cs[i] + magnetize((px - cs[i]) / (gap / 2), P.magnet) * (gap / 2);
    if (i !== near) {
      near = i;
      buttons().forEach((b, k) => b.classList.toggle('pill-near', k === i));
    }
  };
  const localX = (e: PointerEvent) => e.clientX - nav.getBoundingClientRect().left;

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    down = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
  };
  const onMove = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    if (!dragging) {
      const dx = e.clientX - down.x0;
      const dy = e.clientY - down.y0;
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      dragging = true;
      visible = true;
      nav.classList.add('pill-drag');
      try {
        nav.setPointerCapture(e.pointerId);
      } catch {
        /* 取れなくても動く */
      }
    }
    follow(localX(e));
    kick();
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    down = null;
    if (!dragging) return;
    dragging = false;
    endedAt = performance.now();
    nav.classList.remove('pill-drag');
    buttons().forEach((b) => b.classList.remove('pill-near'));
    const i = nearest(localX(e));
    near = -1;
    target = centers()[i];
    kick();
    const btn = buttons()[i];
    if (btn && btn.getAttribute('aria-current') !== 'page') select(btn);
    else if (btn) sync();
  };
  // なぞったあとに指の下のボタンが押された扱いにならないように（プログラムからの click は通す）
  const onClick = (e: MouseEvent) => {
    if (e.isTrusted && performance.now() - endedAt < 400) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  nav.addEventListener('pointerdown', onDown);
  nav.addEventListener('pointermove', onMove);
  nav.addEventListener('pointerup', onUp);
  nav.addEventListener('pointercancel', onUp);
  nav.addEventListener('click', onClick, true);

  // タブが変わったら（ボタン・ページのスワイプ・プログラムから）丸を動かす
  const mo = new MutationObserver(() => {
    if (!dragging) sync();
  });
  mo.observe(nav, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  const onResize = () => sync(true);
  window.addEventListener('resize', onResize);

  requestAnimationFrame(() => sync(true));

  return {
    sync,
    setParams(p) {
      P = p;
    },
    destroy() {
      cancelAnimationFrame(raf);
      mo.disconnect();
      window.removeEventListener('resize', onResize);
      nav.removeEventListener('pointerdown', onDown);
      nav.removeEventListener('pointermove', onMove);
      nav.removeEventListener('pointerup', onUp);
      nav.removeEventListener('pointercancel', onUp);
      nav.removeEventListener('click', onClick, true);
      pill.remove();
      nav.classList.remove('has-pill');
    },
  };
}
