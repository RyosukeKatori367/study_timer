// ガチャの「出た後」の演出（2026-11-30、ユーザーの案。今はラボだけで使う）。
// 星ごとの動画（public/gacha/star3.mp4〜star6.mp4、ユーザーが作る）を流したあと、
//   後光（レア度の色）＋黒いシルエットのアイテムがズームアウトしながら出る
//   → 0.5秒待つ（光の粒が真ん中に集まる）
//   → シルエットが消えてアイテムが見える（光がはじける）
//   → 下に名前と星が付く
// 動画がないとき（まだ置いていない・読めない）は、すぐ後光から始まる。
// 途中でタップすると、そのアイテムの演出の最後まで飛ばす。

import { PATTERNS, STARS, patternUrl, type DrawResult, type Rarity, type StyleItem } from '../styles';
import { tagById, tagHtml } from '../tags';
import { esc, html } from '../ui/dom';
import { KIND_NAME, themePreview } from './styleparts';

/** レア度ごとの見た目（動画の色に合わせて、ここだけ直せばよい） */
interface Look {
  /** 後光のいちばんの色 */
  main: string;
  /** 光の筋・粒に使う色（いくつかあると混ぜる） */
  colors: string[];
  /** 模様を塗る色（光の上でも見えるように） */
  ink: string;
  /** 光の筋の数のめやす */
  rays: number;
  /** ふわふわ漂う粒の数 */
  ambient: number;
  /** はじける粒の数 */
  burst: number;
  /** 4つ角のきらめき（★）を混ぜる割合 0〜1 */
  sparkle: number;
  /** 出たときに画面を揺らす */
  shake: boolean;
}

const LOOKS: Record<Rarity, Look> = {
  // 色はユーザーの指定（2026-11-30）：★1 灰・★2 暗めの緑・★3 ちょい暗めの青・★4 ちょい暗めの紫・★5 金・★6 赤
  BASE: { main: '#bdbdbd', colors: ['#ffffff', '#bdbdbd'], ink: '#ffffff', rays: 10, ambient: 10, burst: 24, sparkle: 0, shake: false },
  N: { main: '#bdbdbd', colors: ['#ffffff', '#bdbdbd', '#8a8a8a'], ink: '#ffffff', rays: 10, ambient: 10, burst: 24, sparkle: 0, shake: false },
  R: { main: '#2fae64', colors: ['#2fae64', '#8fe0a8', '#1f8a4c'], ink: '#d8f5e2', rays: 14, ambient: 18, burst: 40, sparkle: 0.1, shake: false },
  SR: { main: '#3a7bd5', colors: ['#3a7bd5', '#9cc3ff', '#2a5fb0'], ink: '#dbe9ff', rays: 18, ambient: 28, burst: 70, sparkle: 0.2, shake: false },
  SSR: { main: '#8a5cf0', colors: ['#8a5cf0', '#c9b0ff', '#6a3fd6', '#e6dcff'], ink: '#efe8ff', rays: 22, ambient: 40, burst: 110, sparkle: 0.3, shake: false },
  UR: {
    main: '#f2c94c',
    colors: ['#f2c94c', '#fff6c9', '#f7d774', '#ffffff', '#ffb340'],
    ink: '#fff6c9',
    rays: 26,
    ambient: 55,
    burst: 160,
    sparkle: 0.45,
    shake: true,
  },
  LEGEND: {
    main: '#e5383b',
    colors: ['#e5383b', '#ff8a80', '#ff4d4f', '#ffd0cc', '#b3122a'],
    ink: '#ffe0dd',
    rays: 30,
    ambient: 70,
    burst: 220,
    sparkle: 0.6,
    shake: true,
  },
};

/** 星ごとの動画の場所（まだないものは飛ばす） */
export const introVideoUrl = (r: Rarity): string => `${import.meta.env.BASE_URL}gacha/star${STARS[r]}.mp4`;

export interface RevealOptions {
  /** 前に動画を流す（既定 true。ないときは自動で飛ばす） */
  video?: boolean;
  /** 光の粒が真ん中に集まって、出た瞬間にはじける（既定 true） */
  gather?: boolean;
  /** 最後のボタン「もう一度」（ラボ用） */
  again?: () => void;
  /** 閉じたとき */
  onClose?: () => void;
}

const ORDER: Rarity[] = ['BASE', 'N', 'R', 'SR', 'SSR', 'UR', 'LEGEND'];
const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 結果を1つずつ見せる（複数なら、タップで次へ） */
export async function playReveal(results: DrawResult[], opts: RevealOptions = {}): Promise<void> {
  if (!results.length) return;
  const best = results.reduce<Rarity>((b, r) => (ORDER.indexOf(r.item.rarity) > ORDER.indexOf(b) ? r.item.rarity : b), 'N');
  const host = html<HTMLDivElement>(`
    <div id="reveal" role="dialog" aria-modal="true" aria-label="ガチャの結果">
      <div class="rv-bg"></div>
      <div class="rv-shake">
        <div class="rv-core">
          <div class="rv-halo" aria-hidden="true"><i class="rv-glow"></i><i class="rv-rays a"></i><i class="rv-rays b"></i><i class="rv-ring"></i></div>
          <div class="rv-shape"></div>
        </div>
        <div class="rv-info">
          <div class="rv-name"></div>
          <div class="rv-stars"></div>
          <div class="rv-kind"></div>
        </div>
      </div>
      <canvas class="rv-fx" aria-hidden="true"></canvas>
      <div class="rv-flash" aria-hidden="true"></div>
      <div class="rv-foot"></div>
    </div>`);
  document.body.append(host);
  const fx = new Sparks(host.querySelector('canvas')!);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    fx.stop();
    host.remove();
    opts.onClose?.();
  };

  if (opts.video !== false && !reduced()) await playIntro(host, best);
  if (closed) return;
  fx.start();

  for (let i = 0; i < results.length; i++) {
    const last = i === results.length - 1;
    await revealOne(host, fx, results[i], opts.gather !== false);
    if (closed) return;
    const foot = host.querySelector<HTMLElement>('.rv-foot')!;
    if (!last) {
      foot.innerHTML = `<div class="rv-next">タップして次へ（${i + 1}/${results.length}）</div>`;
      await tap(host);
      foot.innerHTML = '';
      continue;
    }
    foot.innerHTML = `
      <div class="rv-buttons">
        ${opts.again ? '<button type="button" class="btn ghost" data-again>もう一度</button>' : ''}
        <button type="button" class="btn primary" data-close>閉じる</button>
      </div>`;
    foot.querySelector<HTMLElement>('[data-close]')!.onclick = close;
    const again = foot.querySelector<HTMLElement>('[data-again]');
    if (again)
      again.onclick = () => {
        close();
        opts.again?.();
      };
  }
}

/** 次のタップを待つ */
const tap = (el: HTMLElement): Promise<void> =>
  new Promise((res) => el.addEventListener('pointerdown', () => res(), { once: true }));

/** 動画を流す（読めなければすぐ終わる。タップで飛ばせる） */
function playIntro(host: HTMLElement, r: Rarity): Promise<void> {
  return new Promise((done) => {
    const v = document.createElement('video');
    v.className = 'rv-video';
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    let over = false;
    const finish = () => {
      if (over) return;
      over = true;
      clearTimeout(guard);
      // 動画は少しずつ消して、後光につなげる
      v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: 'ease-out' }).onfinish = () => v.remove();
      done();
    };
    // 読み込めないまま止まったときの保険
    const guard = window.setTimeout(() => {
      if (v.readyState < 2) finish();
    }, 4000);
    v.addEventListener('error', () => {
      v.remove();
      over = true;
      clearTimeout(guard);
      done();
    });
    v.addEventListener('ended', finish);
    v.addEventListener('canplay', () => void v.play().catch(finish), { once: true });
    host.addEventListener('pointerdown', finish, { once: true });
    v.src = introVideoUrl(r);
    host.append(v);
  });
}

/** アイテムの形（シルエットになるもの） */
function shapeHtml(item: StyleItem): string {
  if (item.kind === 'theme') return `<div class="rv-theme">${themePreview(item)}</div>`;
  if (item.kind === 'tag') {
    const t = tagById(item.tag);
    return `<div class="rv-tag">${t ? tagHtml(t) : ''}</div>`;
  }
  return `<div class="rv-pattern" data-pattern="${esc(item.id)}"></div>`;
}

/** 光の筋（太さと間をばらばらにした conic-gradient） */
function raysCss(look: Look, seed: number, alpha: number): string {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const stops: string[] = [];
  let a = 0;
  let i = 0;
  const step = 360 / look.rays;
  while (a < 360 - 2) {
    const w = 1 + rnd() * 4.5;
    const gap = step * (0.5 + rnd());
    const c = look.colors[i++ % look.colors.length];
    const col = rgba(c, alpha);
    const end = Math.min(a + gap, 360);
    stops.push(`transparent ${a.toFixed(1)}deg`, `${col} ${(a + w / 2).toFixed(1)}deg`, `transparent ${(a + w).toFixed(1)}deg`, `transparent ${end.toFixed(1)}deg`);
    a = end;
  }
  return `conic-gradient(from ${Math.round(rnd() * 360)}deg, ${stops.join(', ')})`;
}

/** 1つ分の演出。最後まで（または飛ばして）終わったら resolve */
function revealOne(host: HTMLElement, fx: Sparks, res: DrawResult, gather: boolean): Promise<void> {
  const { item } = res;
  const look = LOOKS[item.rarity];
  const stars = STARS[item.rarity];
  host.className = `r-${item.rarity}`;
  host.style.setProperty('--rc', look.main);
  host.style.setProperty('--rays', raysCss(look, 7 + stars * 31, 0.9));
  host.style.setProperty('--rays2', raysCss(look, 101 + stars * 17, 0.6));

  const $ = <T extends HTMLElement>(s: string) => host.querySelector<T>(s)!;
  const shape = $('.rv-shape');
  shape.innerHTML = shapeHtml(item);
  shape.className = `rv-shape k-${item.kind}`;
  if (item.kind === 'pattern') {
    const p = PATTERNS.find((x) => x.id === item.id);
    const el = shape.querySelector<HTMLElement>('.rv-pattern');
    if (p && el) void patternUrl(p, look.ink, 1).then((url) => (el.style.backgroundImage = url), () => undefined);
  }
  $('.rv-name').textContent = item.name;
  $('.rv-stars').innerHTML = Array.from({ length: stars }, () => '<i>★</i>').join('');
  $('.rv-kind').textContent = res.dupe ? `もう持っていたので ${res.refund}グミ 返ってきました` : `${KIND_NAME[item.kind]}・NEW`;

  // 前のアイテムの動き（CSS のくり返しの動きは残す）
  host.getAnimations({ subtree: true }).forEach((a) => !(a instanceof CSSAnimation) && a.cancel());
  fx.setLook(look);
  const anims: Animation[] = [];
  const timers: number[] = [];
  const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
  const play = (el: Element, kf: Keyframe[], o: KeyframeAnimationOptions) => {
    const a = el.animate(kf, { fill: 'both', ...o });
    anims.push(a);
    return a;
  };

  // 時間の割り振り（ms）
  const IN = 650; // ズームアウトしながら出てくる
  const WAIT = 500; // シルエットのまま待つ
  const SHOW = IN + WAIT; // シルエットが消えはじめる
  const NAME = SHOW + 300;
  const STAR0 = NAME + 220;
  const STEP = stars >= 5 ? 150 : 120;
  const END = STAR0 + STEP * stars + 350;

  const halo = $('.rv-halo');
  const glow = $('.rv-glow');
  const ring = $('.rv-ring');
  const nameEl = $('.rv-name');
  const kindEl = $('.rv-kind');
  const starEls = [...host.querySelectorAll<HTMLElement>('.rv-stars i')];
  const ease = 'cubic-bezier(.2,.8,.2,1)';

  // 1. 後光とシルエット
  play($('.rv-bg'), [{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' });
  play(halo, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.55)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], {
    duration: IN + 150,
    easing: ease,
  });
  play(ring, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(1.6)' }, { opacity: 0.85, transform: 'translate(-50%,-50%) scale(1)' }], {
    duration: IN,
    easing: ease,
  });
  play(shape, [{ opacity: 0, transform: 'scale(1.75)' }, { opacity: 1, transform: 'scale(1)' }], { duration: IN, easing: ease });
  // シルエット → 少し白飛び → ふつうの色
  play(
    shape,
    [
      { filter: 'brightness(0) drop-shadow(0 0 0 rgba(0,0,0,0))', offset: 0 },
      { filter: 'brightness(0) drop-shadow(0 0 0 rgba(0,0,0,0))', offset: SHOW / (SHOW + 520) },
      { filter: 'brightness(1.7) drop-shadow(0 0 18px rgba(255,255,255,.9))', offset: (SHOW + 220) / (SHOW + 520) },
      { filter: 'brightness(1) drop-shadow(0 0 10px rgba(0,0,0,.55))', offset: 1 },
    ],
    { duration: SHOW + 520, easing: 'linear' },
  );

  // 2. 待つあいだ：光の粒が集まり、後光がふくらむ
  if (gather) at(IN - 100, () => fx.charge(WAIT + 100));
  // 出たあとは真ん中の白さを少し落として、アイテムを見やすくする
  const GD = WAIT + 900;
  play(
    glow,
    [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(.84)', opacity: 1, offset: WAIT / GD },
      { transform: 'scale(1.3)', opacity: 1, offset: (WAIT + 160) / GD },
      { transform: 'scale(.95)', opacity: 0.55 },
    ],
    { duration: GD, delay: IN, easing: 'ease-in-out' },
  );

  // 3. 見える：光がはじける
  at(SHOW, () => {
    if (gather) fx.burst();
    play($('.rv-flash'), [{ opacity: 0 }, { opacity: stars >= 5 ? 0.95 : 0.75, offset: 0.18 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' });
    play(shape, [{ transform: 'scale(1)' }, { transform: 'scale(1.08)', offset: 0.35 }, { transform: 'scale(1)' }], {
      duration: 520,
      easing: 'ease-out',
      composite: 'add',
    });
    if (look.shake)
      play($('.rv-shake'), [0, -7, 6, -4, 3, 0].map((x, i) => ({ transform: `translate(${x}px, ${i % 2 ? -x / 2 : x / 3}px)` })), {
        duration: 380,
        easing: 'linear',
      });
  });

  // 4. 名前と星
  play(nameEl, [{ opacity: 0, transform: 'translateY(22px)', letterSpacing: '.45em' }, { opacity: 1, transform: 'translateY(0)', letterSpacing: '.06em' }], {
    duration: 520,
    delay: NAME,
    easing: ease,
  });
  starEls.forEach((el, i) =>
    play(
      el,
      [
        { opacity: 0, transform: 'translateY(10px) scale(.2) rotate(-90deg)' },
        { opacity: 1, transform: 'translateY(0) scale(1.45) rotate(10deg)', offset: 0.6 },
        { opacity: 1, transform: 'translateY(0) scale(1) rotate(0)' },
      ],
      { duration: 420, delay: STAR0 + STEP * i, easing: 'ease-out' },
    ),
  );
  at(STAR0, () => starEls.forEach((el, i) => window.setTimeout(() => fx.pop(el), STEP * i + 240)));
  play(kindEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: END - 250, easing: 'ease-out' });

  if (reduced()) anims.forEach((a) => a.finish());

  return new Promise((done) => {
    let over = false;
    const finish = (skipped: boolean) => {
      if (over) return;
      over = true;
      host.removeEventListener('pointerdown', skip);
      timers.forEach(clearTimeout);
      if (skipped) {
        anims.forEach((a) => a.finish());
        if (gather) fx.burst(0.5);
      }
      done();
    };
    const skip = () => finish(true);
    // 少し待ってから飛ばせるように（動画を飛ばしたタップで、いきなり最後まで行かないように）
    window.setTimeout(() => !over && host.addEventListener('pointerdown', skip), 250);
    at(END, () => finish(false));
  });
}

// ---- 光の粒（canvas、重ねると明るくなる描き方） ----

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  img: HTMLCanvasElement;
  drag: number;
  /** 真ん中に吸い寄せられる */
  pull?: boolean;
  twinkle: number;
}

class Sparks {
  private ctx: CanvasRenderingContext2D;
  private ps: P[] = [];
  private raf = 0;
  private last = 0;
  private look: Look = LOOKS.SR;
  private dots: HTMLCanvasElement[] = [];
  private stars: HTMLCanvasElement[] = [];
  private w = 0;
  private h = 0;
  private dpr = 1;
  private spawn = 0;
  private charging = 0;
  private onResize = () => this.resize();

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  setLook(look: Look): void {
    this.look = look;
    this.dots = look.colors.map((c) => sprite(c, false));
    this.stars = look.colors.map((c) => sprite(c, true));
  }

  start(): void {
    this.resize();
    addEventListener('resize', this.onResize);
    this.last = performance.now();
    const loop = (t: number) => {
      this.step(Math.min(0.05, (t - this.last) / 1000));
      this.last = t;
      this.raf = requestAnimationFrame(loop);
    };
    if (!reduced()) this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this.onResize);
  }

  private resize(): void {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  /** アイテムの真ん中（canvas の中の位置） */
  private center(): [number, number] {
    const core = this.canvas.parentElement!.querySelector('.rv-core');
    const box = this.canvas.getBoundingClientRect();
    if (!core) return [this.w / 2, this.h * 0.42];
    const r = core.getBoundingClientRect();
    return [r.left + r.width / 2 - box.left, r.top + r.height / 2 - box.top];
  }

  private pick(): HTMLCanvasElement {
    const list = Math.random() < this.look.sparkle ? this.stars : this.dots;
    return list[Math.floor(Math.random() * list.length)];
  }

  private add(p: Partial<P> & { x: number; y: number }): void {
    this.ps.push({ vx: 0, vy: 0, life: 0, max: 1, size: 10, img: this.pick(), drag: 1, twinkle: Math.random() * 6, ...p });
  }

  /** 真ん中に集まる（待っているあいだ） */
  charge(ms: number): void {
    this.charging = performance.now() + ms;
  }

  /** はじける */
  burst(k = 1): void {
    const [cx, cy] = this.center();
    const n = Math.round(this.look.burst * k);
    const s = Math.min(this.w, this.h) / 400;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (180 + Math.random() * 620) * s;
      this.add({
        x: cx,
        y: cy,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        max: 0.7 + Math.random() * 1.1,
        size: (6 + Math.random() * 16) * Math.max(1, s),
        drag: 2.6,
      });
    }
    this.ps = this.ps.filter((p) => !p.pull);
  }

  /** 星が付いたときの小さなきらめき */
  pop(el: HTMLElement): void {
    const box = this.canvas.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2 - box.left;
    const y = r.top + r.height / 2 - box.top;
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 120;
      this.add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: 0.5 + Math.random() * 0.4, size: 6 + Math.random() * 8, drag: 3 });
    }
  }

  private step(dt: number): void {
    const { ctx, w, h } = this;
    const [cx, cy] = this.center();
    const R = Math.min(w, h) * 0.42;
    const now = performance.now();

    // ふわふわ漂う粒（後光のまわりから上へ）
    this.spawn += dt * this.look.ambient;
    while (this.spawn >= 1) {
      this.spawn -= 1;
      const a = Math.random() * Math.PI * 2;
      const d = R * (0.25 + Math.random() * 0.9);
      this.add({
        x: cx + Math.cos(a) * d,
        y: cy + Math.sin(a) * d * 0.9 + R * 0.2,
        vx: (Math.random() - 0.5) * 16,
        vy: -(14 + Math.random() * 40),
        max: 1.6 + Math.random() * 2.2,
        size: 4 + Math.random() * 10,
      });
    }
    // 集まる粒
    if (now < this.charging) {
      const n = Math.ceil(dt * this.look.burst * 1.6);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = R * (1 + Math.random() * 0.8);
        this.add({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, max: 0.9, size: 5 + Math.random() * 9, pull: true });
      }
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const keep: P[] = [];
    for (const p of this.ps) {
      p.life += dt;
      if (p.life >= p.max) continue;
      if (p.pull) {
        const dx = cx - p.x;
        const dy = cy - p.y;
        const d = Math.hypot(dx, dy);
        if (d < 14) continue;
        const sp = 260 + (1 - d / (R * 1.8)) * 900;
        p.vx = (dx / d) * sp;
        p.vy = (dy / d) * sp;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const t = p.life / p.max;
      const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
      ctx.globalAlpha = Math.max(0, fade) * (0.65 + 0.35 * Math.sin(p.twinkle + p.life * 9));
      const s = p.size;
      ctx.drawImage(p.img, p.x - s, p.y - s, s * 2, s * 2);
      keep.push(p);
    }
    ctx.globalAlpha = 1;
    this.ps = keep;
  }
}

/** ぼんやり光る丸、または4つ角のきらめき（先に描いておいて使い回す） */
function sprite(color: string, star: boolean): HTMLCanvasElement {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const h = S / 2;
  const grad = g.createRadialGradient(h, h, 0, h, h, h);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.18, color);
  grad.addColorStop(0.5, rgba(color, 0.25));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  if (!star) {
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    return c;
  }
  g.fillStyle = grad;
  g.globalAlpha = 0.5;
  g.fillRect(0, 0, S, S);
  g.globalAlpha = 1;
  g.fillStyle = '#ffffff';
  g.shadowColor = color;
  g.shadowBlur = 8;
  g.beginPath();
  const r1 = h * 0.95;
  const r2 = h * 0.12;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 ? r2 : r1 * (i % 4 === 0 ? 1 : 0.6);
    g.lineTo(h + Math.cos(a) * r, h + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  return c;
}

const rgba = (hex: string, a: number): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
