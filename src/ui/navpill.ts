// 下のメニューの「今いるところ」の丸（2026-12-10、ユーザーの希望）。
// - ほかの項目に指を置いたら、丸はそこにフェードで出て（飛んでいかない）、そのまま指についてくる。項目のまん中では少し吸い付く（磁力）
// - なぞっている途中でも、丸がその項目（隣とのまん中が境目）に少しいたらタブを開く。押しただけなら、指を置いた瞬間に開く。
//   項目のあいだでは丸が薄くなる。タブが変わったら、指を離した瞬間に振動
// - 速く動くほど横に伸びて縦に縮み、止まるとぷよっと揺れる（2026-12-13 から伸び・揺れは 0）
// - 指は「ちょうど揺れないばね」で追う（follow。速さがなめらかに変わる）
// 軽くするために：指についていくとき以外の動き（離したあと・押して切り替えたとき・ページのスワイプ）は、
// ばねの動きを先に計算して Web Animations で流す（画面の切り替えで JS が重くなっても、丸はカクつかない）。
// 離したあとは「減速するだけ」（2026-12-13、ユーザーが Claude のアプリと比べて。指の勢いで行き先を通りすぎて戻らない）。
// 強さは全員同じ（PILL_DEFAULTS）。ラボの「メニュー」タブのスライダーは、ラボの見本の中だけで試すもの
// （ホーム画面のアプリと Safari は保存場所が別なので、ラボで変えてもアプリには届かない）。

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

// 2026-12-10：ユーザーがラボで決めた値（磁力22・ばねの速さ0）。2026-12-13：ぷよぷよ・慣性は全員 0、伸びは 10（ユーザーの指示）
export const PILL_DEFAULTS: PillParams = { magnet: 0.22, stretch: 0.1, wobble: 0, speed: 0 };

/**
 * 磁力：項目のまん中からのずれ d（-1〜1、±1 が隣との境目）を、丸の位置のずれに変える。
 * 磁力が強いほど、まん中の近くでは動きにくく（吸い付く）、境目の近くで一気に隣へ動く。
 */
export function magnetize(d: number, magnet: number): number {
  const p = 1 + magnet * 3;
  return Math.sign(d) * Math.pow(Math.min(1, Math.abs(d)), p);
}

/** 丸の状態：x＝まん中の位置、v＝速さ（px/秒）、s＝横の伸び（1 がふつう）、sv＝伸びの速さ */
interface State {
  x: number;
  v: number;
  s: number;
  sv: number;
}

const springK = (P: PillParams) => 260 + P.speed * 520;
const springC = (P: PillParams) => 2 * Math.sqrt(springK(P)) * (0.78 + (1 - P.wobble) * 0.22);
const shapeK = (P: PillParams) => 340 + P.speed * 260;
const shapeC = (P: PillParams) => 2 * Math.sqrt(shapeK(P)) * (0.12 + (1 - P.wobble) * 0.75); // 小さいほどぷよぷよ
/** 速さ v のときに向かう伸び（伸び 0 なら伸びない） */
const stretchOf = (v: number, P: PillParams) => 1 + Math.min(0.6, (Math.abs(v) / 1400) * P.stretch * 1.8);

/** 形だけを dt 秒すすめる（位置は外で決める） */
function stepShape(st: State, dt: number, P: PillParams): void {
  const a = -shapeK(P) * (st.s - stretchOf(st.v, P)) - shapeC(P) * st.sv;
  st.sv += a * dt;
  st.s += st.sv * dt;
}

/**
 * 指を追うばね（ちょうど揺れない＝臨界減衰）を dt 秒すすめる。行き先 to は dt のあいだ動かないとして、式でぴったり解く
 * （フレームが飛んでも暴れない）。FOLLOW_W が大きいほど速く追う（34 で、指が止まってから 0.1 秒ほどで追いつく）
 */
export const FOLLOW_W = 34;
export function follow(x: number, v: number, to: number, dt: number, w = FOLLOW_W): [number, number] {
  const e = x - to;
  const c = v + w * e;
  const ex = Math.exp(-w * dt);
  return [to + (e + c * dt) * ex, (v - w * c * dt) * ex];
}

/**
 * 離したときの勢いを、「行き先に向かって減速するだけ」になるように直す（2026-12-13）。
 * d＝行き先からのずれ、v＝今の速さ。
 * - 行き先に向かう勢いは、ばねがちょうど通りすぎない速さ（ω×ずれ）まで。それより速いと行き先を通りすぎて戻ってしまう
 * - 行き先から離れる勢い（はじいたけど境目の手前で離した）は、ほとんど捨てる（少しだけ流れてから戻る）
 */
export function settleVelocity(d: number, v: number, P: PillParams): number {
  const w = Math.sqrt(springK(P));
  if (d * v > 0) return v * 0.12;
  return Math.sign(v) * Math.min(Math.abs(v), w * Math.abs(d));
}

/** target までのばねの動きを、1/60 秒ごとに先に計算する（止まるまで。最後は target でぴったり） */
export function simulate(from: State, target: number, P: PillParams): State[] {
  const st = { ...from, v: settleVelocity(from.x - target, from.v, P) };
  const out: State[] = [{ ...st }];
  const sub = 4;
  const dt = 1 / 60 / sub;
  for (let f = 0; f < 90; f++) {
    for (let k = 0; k < sub; k++) {
      const a = -springK(P) * (st.x - target) - springC(P) * st.v;
      st.v += a * dt;
      st.x += st.v * dt;
      stepShape(st, dt, P);
    }
    out.push({ ...st });
    if (Math.abs(st.x - target) < 0.3 && Math.abs(st.v) < 4 && Math.abs(st.s - 1) < 0.003 && Math.abs(st.sv) < 0.03) break;
  }
  out.push({ x: target, v: 0, s: 1, sv: 0 });
  return out;
}

export interface NavPill {
  /** 今いる項目（aria-current）に合わせる。jump なら動かさずにその場所へ */
  sync(jump?: boolean): void;
  setParams(p: PillParams): void;
  destroy(): void;
}

/**
 * nav（ボタンが横に並んだもの）に丸を付ける。
 * select：その項目を開く（ふつうはボタンの click。開いているタブをもう一度押したときも呼ぶ）
 */
export function attachNavPill(
  nav: HTMLElement,
  select: (btn: HTMLElement) => void,
  params: PillParams = { ...PILL_DEFAULTS },
  /** タブが変わったとき、指を離した瞬間に呼ぶ（振動用。iPhone は指を離したときのイベントの中でしかふるえない） */
  tick: () => void = () => {},
  /**
   * なぞっているあいだ毎フレーム：指が今どの項目の位置にいるか（0＝いちばん左の項目のまん中、1＝その隣…。小数。
   * 磁力はかけない＝指の動きそのまま）。指を離したら null。ページの濃さと横のずれを指の位置で変えるのに使う（2026-12-10）
   */
  sweep: (p: number | null) => void = () => {},
): NavPill {
  let P = params;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const pill = document.createElement('span');
  pill.className = 'nav-pill';
  pill.setAttribute('aria-hidden', 'true');
  nav.prepend(pill);
  nav.classList.add('has-pill');

  // 位置は指を置いたとき・タブが変わったとき・大きさが変わったときだけ測る（なぞるたびには測らない）
  let btns: HTMLElement[] = [];
  let cs: number[] = [];
  let w = 52;
  let gap = 60;
  let navLeft = 0;
  let navW = 360;
  const measure = () => {
    navW = nav.clientWidth;
    btns = [...nav.querySelectorAll<HTMLElement>(':scope > button')];
    cs = btns.map((b) => b.offsetLeft + b.offsetWidth / 2);
    w = btns[0]?.offsetWidth ?? 52;
    gap = cs.length > 1 ? cs[1] - cs[0] : 60;
    navLeft = nav.getBoundingClientRect().left;
    pill.style.width = `${w}px`;
  };
  const currentIndex = () => btns.findIndex((b) => b.getAttribute('aria-current') === 'page');
  const nearest = (px: number) => {
    let best = 0;
    for (let i = 1; i < cs.length; i++) if (Math.abs(cs[i] - px) < Math.abs(cs[best] - px)) best = i;
    return best;
  };

  const tf = (st: State) => {
    // 伸びても、メニューの外にははみ出さない
    const room = (2 * Math.min(st.x, navW - st.x) - 8) / w;
    const sx = reduce ? 1 : Math.max(0.7, Math.min(1.7, st.s, Math.max(1, room)));
    const sy = reduce ? 1 : Math.max(0.75, Math.min(1.25, 1 / Math.sqrt(sx)));
    return `translate3d(${(st.x - w / 2).toFixed(2)}px,0,0) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
  };

  // ---- 状態と、流しているアニメーション ----
  let state: State = { x: 0, v: 0, s: 1, sv: 0 };
  let anim: { a: Animation; frames: State[]; t0: number; target: number } | null = null;
  const show = (on: boolean) => {
    pill.style.opacity = on ? '1' : '0';
  };
  /** 今の状態（アニメーションの途中なら、その時点の値） */
  const now = (): State => {
    if (!anim) return state;
    const i = Math.min(anim.frames.length - 1, Math.max(0, Math.round(((performance.now() - anim.t0) / 1000) * 60)));
    return { ...anim.frames[i] };
  };
  const stopAnim = () => {
    if (!anim) return;
    state = now();
    anim.a.cancel();
    anim = null;
    pill.style.transform = tf(state);
  };
  /** target へばねで動かす（Web Animations で。JS が重くても止まらない） */
  const playTo = (target: number) => {
    if (anim && anim.target === target) return;
    const from = now();
    stopAnim();
    if (reduce || typeof pill.animate !== 'function') {
      state = { x: target, v: 0, s: 1, sv: 0 };
      pill.style.transform = tf(state);
      return;
    }
    const frames = simulate(from, target, P);
    state = { ...frames[frames.length - 1] };
    pill.style.transform = tf(state); // 終わったあとの形（アニメーションが上にかぶさる）
    const a = pill.animate(
      frames.map((f) => ({ transform: tf(f) })),
      { duration: ((frames.length - 1) * 1000) / 60, easing: 'linear' },
    );
    const mine = { a, frames, t0: performance.now(), target };
    anim = mine;
    a.onfinish = () => {
      if (anim === mine) anim = null;
    };
  };

  // ---- なぞっているあいだ、丸の上に今の項目の名前（Claude のアプリのように。2026-12-13） ----
  const host = nav.parentElement;
  const tip = document.createElement('span');
  tip.className = 'nav-tip';
  tip.setAttribute('aria-hidden', 'true');
  if (host) {
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(tip);
  }
  let tipFor = -1;
  const tipAt = (x: number) => {
    const i = nearest(x);
    if (i !== tipFor) {
      tipFor = i;
      tip.textContent = (btns[i]?.getAttribute('aria-label') ?? '').replace(/（.*$/, ''); // 「（受け取れるものがあります）」などは出さない
    }
    tip.style.top = `${nav.offsetTop - 46}px`;
    tip.style.transform = `translate3d(${(nav.offsetLeft + x).toFixed(1)}px,0,0) translateX(-50%)`;
    tip.classList.add('on');
  };
  const tipOff = () => {
    tip.classList.remove('on');
    tipFor = -1;
  };

  // ---- 指についてくる（なぞっているあいだだけ JS で毎フレーム） ----
  let dragging = false;
  let finger = 0; // 磁力をかけた、丸の行き先
  let raf = 0;
  let last = 0;
  let near = -1;
  /** なぞっている途中で開いた項目（同じところで何度も開かない） */
  let opened = -1;
  let openTimer = 0;

  const sync = (jump = false) => {
    measure();
    if (dragging) return;
    const i = currentIndex();
    show(i >= 0);
    if (i < 0) return;
    if (jump) {
      stopAnim();
      state = { x: cs[i], v: 0, s: 1, sv: 0 };
      pill.style.transform = tf(state);
      return;
    }
    playTo(cs[i]);
  };

  let raw = 0; // 指の位置（磁力なし）
  let sweepAt = 0; // なぞり始めた時刻（ページを薄くし始めた）
  let fx = 0; // 指の位置を、丸と同じなめらかさで追ったもの
  let fv = 0;
  const aim = (px: number) => {
    raw = px;
    const i = nearest(px);
    if (px < cs[0]) finger = cs[0] - Math.min(gap * 0.2, (cs[0] - px) * 0.3); // 端より外は少しだけ（ゴムのように）
    else if (px > cs[cs.length - 1]) finger = cs[cs.length - 1] + Math.min(gap * 0.2, (px - cs[cs.length - 1]) * 0.3);
    else finger = cs[i] + magnetize((px - cs[i]) / (gap / 2), P.magnet) * (gap / 2);
    if (i !== near) {
      btns[near]?.classList.remove('pill-near');
      btns[i]?.classList.add('pill-near');
      near = i;
    }
  };
  /**
   * なぞっている途中でも、丸のいちばん近い項目（隣とのまん中が境目）にしばらくいたら、そのタブを開く。
   * 2026-12-10：待たずに、境目をこえたらすぐ開く（ページは丸の位置で薄くなっているので、切り替わりが目立たない）
   */
  const DWELL = 0;
  let over = -1;
  let overSince = 0;
  const openIfOver = (t: number) => {
    const i = nearest(state.x);
    if (i !== over) {
      over = i;
      overSince = t;
    }
    if (i === opened || t - overSince < DWELL) return;
    opened = i;
    const btn = btns[i];
    // なぞっているあいだは、今のタブ（なぞり始めたタブ）に戻ってきたときも知らせる（main は見本から元のページに戻す）
    if (!btn || (btn.getAttribute('aria-current') === 'page' && !down?.moved)) return;
    clearTimeout(openTimer);
    const sweeping = !!down?.moved;
    openTimer = window.setTimeout(() => {
      if (sweeping || btn.getAttribute('aria-current') !== 'page') select(btn);
    }, 0);
  };
  const frame = (t: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000));
    last = t;
    // 指を追う（2026-12-13、ユーザーの希望「Claude のようななめらかさ」）：
    // 前は 14ms で一気に近づいていた（遅れはほぼないが、速さが急に変わってカクっとする）。
    // いまは「ちょうど揺れないばね」で追う。速さがなめらかに上がって、なめらかに減速して止まる。そのぶん少しだけ遅れる
    [state.x, state.v] = follow(state.x, state.v, finger, dt);
    [fx, fv] = follow(fx, fv, raw, dt);
    stepShape(state, dt, P);
    pill.style.transform = tf(state);
    // 項目と項目のあいだでは、丸を薄く（まん中で 1、境目で 0.45）
    const off = Math.min(1, Math.abs(state.x - cs[nearest(state.x)]) / (gap / 2));
    pill.style.opacity = (1 - 0.55 * off * off).toFixed(3);
    if (down?.moved) {
      tipAt(state.x);
      // なぞり始めは 0.1 秒かけて効かせる（指を項目のまん中以外に置いたときに、ページがいきなり薄くならないように）
      if (!sweepAt) sweepAt = t;
      const ramp = Math.min(1, (t - sweepAt) / 100);
      const cur = currentIndex();
      if (cur >= 0) {
        const p = Math.max(-0.4, Math.min(cs.length - 0.6, (fx - cs[0]) / gap));
        sweep(cur + (p - cur) * ramp);
      }
    }
    openIfOver(t);
    if (dragging) raf = requestAnimationFrame(frame);
  };

  let down: { id: number; x0: number; moved: boolean; was: number } | null = null;
  /**
   * 振動（2026-12-10 直し）：iPhone では touchend の中でないとふるえない。
   * ところが iPhone は touchend が pointerup より先に来ることがあり、前は pointerup で「ふるわせる」と決めてから
   * touchend を待っていたので、一度もふるえなかった。どちらが先でも、touchend の中で決めてふるわせる
   */
  let hapticPending = false; // pointerup が先に来て、タブが変わると決まった
  let hapticDone = false; // touchend が先に来て、もうふるわせた
  /** 離したときの行き先：指の位置にいちばん近い項目（慣性なし、2026-12-13） */
  const releaseIndex = (_d: NonNullable<typeof down>, clientX: number) => nearest(clientX - navLeft);
  const onTouchEnd = (e: TouchEvent) => {
    if (hapticPending) {
      hapticPending = false;
      tick();
      return;
    }
    const t = e.changedTouches[0];
    if (!down || !t || e.type !== 'touchend') return;
    hapticDone = true;
    if (releaseIndex(down, t.clientX) !== down.was) tick();
  };
  let lastPointerAt = 0;
  /** 丸をその場でフェードで出す（ほかの項目からなぞり始めたとき。飛んでいかずに、触ったところに出る） */
  const fadeInAt = (x: number) => {
    if (!reduce && typeof pill.animate === 'function') {
      // 前の丸は、その場で消える
      const ghost = pill.cloneNode() as HTMLElement;
      ghost.classList.add('nav-pill-ghost');
      ghost.style.transform = tf(state);
      nav.prepend(ghost);
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-out' }).onfinish = () => ghost.remove();
    }
    state = { x, v: 0, s: 1, sv: 0 };
    pill.style.transform = tf(state);
    if (!reduce && typeof pill.animate === 'function')
      pill.animate([{ opacity: 0, scale: '0.86' }, { opacity: 1, scale: '1' }], { duration: 110, easing: 'ease-out' });
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    measure();
    stopAnim();
    const px = e.clientX - navLeft;
    const was = currentIndex();
    const i = nearest(px);
    down = { id: e.pointerId, x0: e.clientX, moved: false, was };
    hapticPending = false;
    hapticDone = false;
    dragging = true;
    opened = was;
    over = -1;
    near = -1;
    show(true);
    nav.classList.add('pill-drag');
    try {
      nav.setPointerCapture(e.pointerId);
    } catch {
      /* 取れなくても動く */
    }
    aim(px);
    fx = px;
    fv = 0;
    sweepAt = 0;
    if (i !== was) {
      fadeInAt(finger);
      // 押したところのタブは、すぐ開く（丸を出してから）
      opened = i;
      const btn = btns[i];
      requestAnimationFrame(() => {
        clearTimeout(openTimer);
        openTimer = window.setTimeout(() => btn && btn.getAttribute('aria-current') !== 'page' && select(btn), 0);
      });
    }
    last = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  };
  const onMove = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    if (!down.moved && Math.abs(e.clientX - down.x0) > 8) {
      down.moved = true;
      nav.classList.add('pill-sweep');
    }
    aim(e.clientX - navLeft);
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down;
    down = null;
    dragging = false;
    lastPointerAt = performance.now();
    cancelAnimationFrame(raf);
    const i = releaseIndex(d, e.clientX);
    const btn = btns[i];
    if (d.moved) {
      // なぞったとき：指を離したところの項目を、なぞっている扱いのまま選んでから終える
      // （main 側は、なぞっているあいだは「見本」だけ出して、離したときに本物のページを開く。2026-12-13）
      clearTimeout(openTimer);
      if (btn && i !== opened) select(btn);
      opened = i;
    }
    nav.classList.remove('pill-drag', 'pill-sweep');
    tipOff();
    if (d.moved) sweep(null);
    btns[near]?.classList.remove('pill-near');
    near = -1;
    playTo(cs[i]);
    pill.style.opacity = '1';
    // タブが変わったら、指を離した瞬間にふるわせる（iPhone は touchend の中で）
    if (i !== d.was && !hapticDone) {
      if (e.pointerType === 'touch') hapticPending = true;
      else tick();
    }
    hapticDone = false;
    if (!btn) return;
    if (btn.getAttribute('aria-current') !== 'page') {
      if (!d.moved && i !== opened) {
        clearTimeout(openTimer);
        requestAnimationFrame(() => window.setTimeout(() => btn.getAttribute('aria-current') !== 'page' && select(btn), 0));
      }
    } else if (!d.moved && d.was === i) {
      select(btn); // 開いているタブをもう一度押した（ストア・グループはそれぞれの動き）
    }
  };
  // 指で押したときのボタンの click は、上で全部あつかったので止める（キーボードの Enter は通す）
  const onClick = (e: MouseEvent) => {
    if (e.isTrusted && (e.detail > 0 || performance.now() - lastPointerAt < 600)) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  nav.addEventListener('pointerdown', onDown);
  nav.addEventListener('pointermove', onMove);
  nav.addEventListener('pointerup', onUp);
  nav.addEventListener('pointercancel', onUp);
  nav.addEventListener('click', onClick, true);
  nav.addEventListener('touchend', onTouchEnd);
  nav.addEventListener('touchcancel', onTouchEnd);

  // タブが変わったら（キーボード・ページのスワイプ・プログラムから）丸を動かす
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
      clearTimeout(openTimer);
      stopAnim();
      mo.disconnect();
      window.removeEventListener('resize', onResize);
      nav.removeEventListener('pointerdown', onDown);
      nav.removeEventListener('pointermove', onMove);
      nav.removeEventListener('pointerup', onUp);
      nav.removeEventListener('pointercancel', onUp);
      nav.removeEventListener('click', onClick, true);
      tip.remove();
      nav.removeEventListener('touchend', onTouchEnd);
      nav.removeEventListener('touchcancel', onTouchEnd);
      pill.remove();
      nav.classList.remove('has-pill');
    },
  };
}
