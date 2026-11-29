// 背景のアニメーション（canvas に描く）。SR 以上のテーマと、さくら・わかばで動く。
// 花びら・葉っぱ・波・星空と流れ星・オーロラ・金のきらめき・光の粒・泡・ハート・紙吹雪・ネオン・にじいろ・火の粉・灰・雪。
// 計測中の画面・アプリを閉じているとき・「動きを減らす」・設定でオフのときは止める（電池のため）。

export type FxName =
  | 'petals'
  | 'leaves'
  | 'waves'
  | 'stars'
  | 'aurora'
  | 'glitter'
  | 'bokeh'
  | 'pearl'
  | 'fizz'
  | 'hearts'
  | 'confetti'
  | 'neon'
  | 'prism'
  | 'embers'
  | 'ash'
  | 'snow'
  | 'heavysnow'
  | 'holynight';

/** テーマごとの背景のアニメーション */
export const THEME_FX: Record<string, { fx: FxName; name: string }> = {
  sakura: { fx: 'petals', name: '桜の花びら' },
  wakaba: { fx: 'leaves', name: '舞う葉っぱ' },
  tropical: { fx: 'bokeh', name: '南国の光の粒' },
  citrus: { fx: 'fizz', name: 'しゅわしゅわの泡' },
  berry: { fx: 'hearts', name: 'ふわふわハート' },
  ocean: { fx: 'waves', name: '波と泡' },
  candy: { fx: 'confetti', name: '紙吹雪' },
  midnight: { fx: 'stars', name: '星空と流れ星' },
  aurora: { fx: 'aurora', name: 'オーロラ' },
  gold: { fx: 'glitter', name: '金のきらめき' },
  pearl: { fx: 'pearl', name: '真珠の光' },
  neon: { fx: 'neon', name: 'ネオンのグリッド' },
  rainbow: { fx: 'prism', name: 'にじいろの光' },
  zanka: { fx: 'embers', name: '火の粉' },
  kougai: { fx: 'ash', name: '灰と火の粉' },
  seiya: { fx: 'holynight', name: '聖夜の雪と星' },
  xmasred: { fx: 'snow', name: '雪' },
  ginsekai: { fx: 'heavysnow', name: '降りしきる雪' },
};

/** テーマの id（'t:sakura' でも 'sakura' でも）から背景のアニメーション */
export const fxOf = (themeId: string): { fx: FxName; name: string } | undefined => THEME_FX[themeId.replace(/^t:/, '')];

// ---- 道具 ----

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const TAU = Math.PI * 2;

type Ctx = CanvasRenderingContext2D;

/** 小さな絵を先に描いておく（毎回描くより速い） */
function sprite(size: number, draw: (c: Ctx, s: number) => void): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.ceil(size);
  const c = cv.getContext('2d')!;
  draw(c, size);
  return cv;
}

/** ぼんやり光る丸 */
function glow(color: string, size = 64, core = 0.15): HTMLCanvasElement {
  return sprite(size, (c, s) => {
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, color);
    g.addColorStop(core, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  });
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** 桜の花びら（先に切れこみ） */
function petalSprite(tip: string, base: string): HTMLCanvasElement {
  return sprite(48, (c, s) => {
    const w = s * 0.62;
    const h = s * 0.9;
    c.translate(s / 2, s / 2);
    c.beginPath();
    c.moveTo(0, h / 2);
    c.bezierCurveTo(-w * 0.62, h * 0.18, -w * 0.58, -h * 0.42, -w * 0.13, -h / 2);
    c.lineTo(0, -h * 0.36);
    c.lineTo(w * 0.13, -h / 2);
    c.bezierCurveTo(w * 0.58, -h * 0.42, w * 0.62, h * 0.18, 0, h / 2);
    const g = c.createLinearGradient(0, h / 2, 0, -h / 2);
    g.addColorStop(0, base);
    g.addColorStop(1, tip);
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, h * 0.42);
    c.lineTo(0, -h * 0.2);
    c.stroke();
  });
}

/** 葉っぱ（とがった楕円と葉脈） */
function leafSprite(a: string, b: string): HTMLCanvasElement {
  return sprite(56, (c, s) => {
    c.translate(s / 2, s / 2);
    const h = s * 0.86;
    const w = s * 0.4;
    c.beginPath();
    c.moveTo(0, -h / 2);
    c.quadraticCurveTo(w, -h * 0.1, 0, h / 2);
    c.quadraticCurveTo(-w, -h * 0.1, 0, -h / 2);
    const g = c.createLinearGradient(-w / 2, 0, w / 2, 0);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.4)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, -h * 0.42);
    c.lineTo(0, h * 0.46);
    for (let i = -2; i <= 2; i++) {
      const y = i * h * 0.13;
      c.moveTo(0, y);
      c.lineTo(w * 0.42, y - h * 0.08);
      c.moveTo(0, y);
      c.lineTo(-w * 0.42, y - h * 0.08);
    }
    c.stroke();
  });
}

/** ハート */
function heartSprite(a: string, b: string): HTMLCanvasElement {
  return sprite(48, (c, s) => {
    c.translate(s / 2, s / 2 + s * 0.04);
    const k = s * 0.022;
    c.beginPath();
    c.moveTo(0, 13 * k);
    c.bezierCurveTo(-18 * k, 0, -14 * k, -16 * k, 0, -7 * k);
    c.bezierCurveTo(14 * k, -16 * k, 18 * k, 0, 0, 13 * k);
    const g = c.createLinearGradient(0, -14 * k, 0, 14 * k);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    c.fillStyle = g;
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.beginPath();
    c.ellipse(-6 * k, -6 * k, 3 * k, 2 * k, -0.6, 0, TAU);
    c.fill();
  });
}

/** 4本の光（きらめき） */
function sparkSprite(color: string): HTMLCanvasElement {
  return sprite(48, (c, s) => {
    c.translate(s / 2, s / 2);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, s / 2);
    g.addColorStop(0, '#fff');
    g.addColorStop(0.25, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    for (const r of [0, Math.PI / 2]) {
      c.save();
      c.rotate(r);
      c.beginPath();
      c.moveTo(-s / 2, 0);
      c.quadraticCurveTo(0, -s * 0.05, s / 2, 0);
      c.quadraticCurveTo(0, s * 0.05, -s / 2, 0);
      c.fill();
      c.restore();
    }
    c.beginPath();
    c.arc(0, 0, s * 0.08, 0, TAU);
    c.fill();
  });
}

/** 泡（輪と、光るところ） */
function bubbleSprite(color: string): HTMLCanvasElement {
  return sprite(32, (c, s) => {
    const r = s / 2 - 1.5;
    c.translate(s / 2, s / 2);
    const g = c.createRadialGradient(0, 0, r * 0.6, 0, 0, r);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, color);
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = 1.2;
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.8)';
    c.beginPath();
    c.ellipse(-r * 0.38, -r * 0.4, r * 0.22, r * 0.13, -0.7, 0, TAU);
    c.fill();
  });
}

/** 灰のかけら（ふぞろいの形） */
function ashSprite(): HTMLCanvasElement {
  return sprite(16, (c, s) => {
    c.translate(s / 2, s / 2);
    c.beginPath();
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const r = s * rnd(0.22, 0.45);
      if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fillStyle = 'rgba(190,186,182,0.85)';
    c.fill();
  });
}

// ---- 粒の動き ----

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  s: number;
  r: number;
  vr: number;
  ph: number;
  f: number;
  a: number;
  life: number;
  age: number;
  img: HTMLCanvasElement;
}

const part = (o: Partial<P> & { img: HTMLCanvasElement }): P => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  s: 10,
  r: 0,
  vr: 0,
  ph: Math.random() * TAU,
  f: 1,
  a: 1,
  life: Infinity,
  age: 0,
  ...o,
});

interface System {
  step(dt: number, t: number): void;
  draw(c: Ctx, t: number): void;
}

/** 画面の大きさに合わせた数（iPhone の縦の画面で base 個） */
const count = (w: number, h: number, base: number) => Math.max(4, Math.round((base * w * h) / (390 * 760)));

/** 上から落ちる（花びら・葉っぱ・紙吹雪・雪・灰） */
function falling(
  w: number,
  h: number,
  n: number,
  make: () => Partial<P> & { img: HTMLCanvasElement },
  opt: { sway?: number; flip?: boolean; spin?: boolean } = {},
): System {
  const sway = opt.sway ?? 30;
  const ps: P[] = [];
  const spawn = (p: P | null, top: boolean): P => {
    const q = part(make());
    q.x = rnd(-20, w + 20);
    q.y = top ? rnd(-60, -10) : rnd(-20, h);
    if (p) Object.assign(p, q);
    return p ?? q;
  };
  for (let i = 0; i < n; i++) ps.push(spawn(null, false));
  return {
    step(dt) {
      for (const p of ps) {
        p.y += p.vy * dt;
        p.x += p.vx * dt;
        p.r += p.vr * dt;
        p.ph += p.f * dt;
        if (p.y > h + 40 || p.x < -60 || p.x > w + 60) spawn(p, true);
      }
    },
    draw(c) {
      for (const p of ps) {
        const x = p.x + Math.sin(p.ph) * sway * (p.s / 20);
        c.save();
        c.globalAlpha = p.a;
        c.translate(x, p.y);
        if (opt.spin !== false) c.rotate(p.r + Math.sin(p.ph) * 0.5);
        if (opt.flip) c.scale(0.3 + 0.7 * Math.abs(Math.cos(p.ph * 1.3 + p.r)), 1);
        c.drawImage(p.img, -p.s / 2, -p.s / 2, p.s, p.s);
        c.restore();
      }
      c.globalAlpha = 1;
    },
  };
}

/** 下から上る（泡・ハート・火の粉） */
function rising(
  w: number,
  h: number,
  n: number,
  make: () => Partial<P> & { img: HTMLCanvasElement },
  opt: { wobble?: number; fade?: boolean; flicker?: boolean } = {},
): System {
  const wob = opt.wobble ?? 12;
  const ps: P[] = [];
  const spawn = (p: P | null, bottom: boolean): P => {
    const q = part(make());
    q.x = rnd(0, w);
    q.y = bottom ? h + rnd(10, 60) : rnd(0, h);
    q.age = bottom ? 0 : rnd(0, q.life === Infinity ? 0 : q.life);
    if (p) Object.assign(p, q);
    return p ?? q;
  };
  for (let i = 0; i < n; i++) ps.push(spawn(null, false));
  return {
    step(dt) {
      for (const p of ps) {
        p.y += p.vy * dt;
        p.x += p.vx * dt;
        p.ph += p.f * dt;
        p.age += dt;
        if (p.y < -40 || p.age > p.life) spawn(p, true);
      }
    },
    draw(c, t) {
      for (const p of ps) {
        let a = p.a;
        if (opt.fade && p.life !== Infinity) {
          const k = p.age / p.life;
          a *= Math.min(1, k * 4) * Math.min(1, (1 - k) * 3);
        } else {
          a *= Math.min(1, (h - p.y) / 120 + 0.2) * Math.min(1, p.y / 140);
        }
        if (opt.flicker) a *= 0.65 + 0.35 * Math.sin(t * 9 + p.ph * 3);
        if (a <= 0.01) continue;
        c.globalAlpha = Math.max(0, Math.min(1, a));
        const x = p.x + Math.sin(p.ph) * wob;
        c.drawImage(p.img, x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      }
      c.globalAlpha = 1;
    },
  };
}

/** その場で光ったり消えたり（きらめき・星） */
function twinkle(w: number, h: number, n: number, imgs: HTMLCanvasElement[], size: [number, number], area: [number, number] = [0, 1]): System {
  const ps: P[] = [];
  const spawn = (p: P | null): P => {
    const q = part({ img: pick(imgs), s: rnd(size[0], size[1]), life: rnd(1.4, 3.2) });
    q.x = rnd(0, w);
    q.y = rnd(h * area[0], h * area[1]);
    q.age = p ? 0 : rnd(0, q.life);
    if (p) Object.assign(p, q);
    return p ?? q;
  };
  for (let i = 0; i < n; i++) ps.push(spawn(null));
  return {
    step(dt) {
      for (const p of ps) {
        p.age += dt;
        if (p.age > p.life) spawn(p);
      }
    },
    draw(c) {
      for (const p of ps) {
        const k = Math.sin((p.age / p.life) * Math.PI);
        if (k <= 0.02) continue;
        const s = p.s * (0.4 + 0.6 * k);
        c.globalAlpha = k;
        c.drawImage(p.img, p.x - s / 2, p.y - s / 2, s, s);
      }
      c.globalAlpha = 1;
    },
  };
}

/** ゆっくりただよう、ぼんやりした丸 */
function drifting(w: number, h: number, n: number, imgs: HTMLCanvasElement[], size: [number, number], alpha: [number, number]): System {
  const ps: P[] = [];
  for (let i = 0; i < n; i++) {
    ps.push(
      part({
        img: pick(imgs),
        x: rnd(0, w),
        y: rnd(0, h),
        vx: rnd(-8, 8),
        vy: rnd(-12, 4),
        s: rnd(size[0], size[1]),
        f: rnd(0.3, 0.8),
        a: rnd(alpha[0], alpha[1]),
      }),
    );
  }
  return {
    step(dt) {
      for (const p of ps) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.ph += p.f * dt;
        const m = p.s / 2;
        if (p.x < -m) p.x = w + m;
        if (p.x > w + m) p.x = -m;
        if (p.y < -m) p.y = h + m;
        if (p.y > h + m) p.y = -m;
      }
    },
    draw(c) {
      for (const p of ps) {
        c.globalAlpha = p.a * (0.6 + 0.4 * Math.sin(p.ph));
        c.drawImage(p.img, p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      }
      c.globalAlpha = 1;
    },
  };
}

const both = (...xs: System[]): System => ({
  step: (dt, t) => xs.forEach((x) => x.step(dt, t)),
  draw: (c, t) => xs.forEach((x) => x.draw(c, t)),
});

// ---- 1つずつの背景 ----

function starfield(w: number, h: number, n: number, area: [number, number] = [0, 0.75]): System {
  const dot = glow('rgba(255,255,255,1)', 16, 0.2);
  const blue = glow('rgba(190,210,255,1)', 16, 0.2);
  const stars = Array.from({ length: n }, () => ({
    x: rnd(0, w),
    y: rnd(h * area[0], h * area[1]),
    s: Math.random() < 0.15 ? rnd(5, 9) : rnd(2.2, 4.6),
    ph: rnd(0, TAU),
    f: rnd(0.6, 2.2),
    img: Math.random() < 0.3 ? blue : dot,
  }));
  return {
    step() {},
    draw(c, t) {
      for (const s of stars) {
        c.globalAlpha = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.f + s.ph));
        c.drawImage(s.img, s.x - s.s / 2, s.y - s.s / 2, s.s, s.s);
      }
      c.globalAlpha = 1;
    },
  };
}

function shootingStars(w: number, h: number): System {
  const head = glow('rgba(255,255,255,1)', 24, 0.25);
  let next = rnd(1.5, 4);
  const live: { x: number; y: number; vx: number; vy: number; len: number; age: number; life: number }[] = [];
  return {
    step(dt) {
      next -= dt;
      if (next <= 0) {
        next = rnd(3, 8);
        const ang = rnd(Math.PI * 0.72, Math.PI * 0.82);
        const sp = rnd(520, 820);
        live.push({ x: rnd(w * 0.3, w * 1.1), y: rnd(-20, h * 0.35), vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, len: rnd(110, 200), age: 0, life: rnd(0.7, 1.1) });
      }
      for (const s of live) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.age += dt;
      }
      for (let i = live.length - 1; i >= 0; i--) if (live[i].age > live[i].life) live.splice(i, 1);
    },
    draw(c) {
      for (const s of live) {
        const k = Math.sin((s.age / s.life) * Math.PI);
        const sp = Math.hypot(s.vx, s.vy);
        const tx = s.x - (s.vx / sp) * s.len;
        const ty = s.y - (s.vy / sp) * s.len;
        const g = c.createLinearGradient(s.x, s.y, tx, ty);
        g.addColorStop(0, `rgba(255,255,255,${0.9 * k})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.strokeStyle = g;
        c.lineWidth = 1.8;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(s.x, s.y);
        c.lineTo(tx, ty);
        c.stroke();
        c.globalAlpha = k;
        c.drawImage(head, s.x - 9, s.y - 9, 18, 18);
        c.globalAlpha = 1;
      }
    },
  };
}

function waves(w: number, h: number, color: string): System {
  const layers = [0, 1, 2, 3].map((i) => ({
    base: h * (0.7 + i * 0.075),
    amp: 9 + i * 3,
    len: 260 - i * 30,
    sp: 0.35 + i * 0.18,
    a: 0.07 + i * 0.045,
    ph: rnd(0, TAU),
  }));
  const bubbles = rising(w, h, count(w, h, 14), () => ({ img: bubbleSprite(hexA(color, 0.35)), s: rnd(4, 10), vy: rnd(-40, -18), f: rnd(1, 2.4), a: 0.7 }), { wobble: 6 });
  const glint = sparkSprite('rgba(255,255,255,0.8)');
  return {
    step: (dt, t) => bubbles.step(dt, t),
    draw(c, t) {
      bubbles.draw(c, t);
      for (const L of layers) {
        c.beginPath();
        c.moveTo(0, h);
        for (let x = 0; x <= w + 12; x += 12) {
          const y = L.base + Math.sin((x / L.len) * TAU + t * L.sp + L.ph) * L.amp + Math.sin((x / (L.len * 0.43)) * TAU - t * L.sp * 1.6) * L.amp * 0.35;
          c.lineTo(x, y);
        }
        c.lineTo(w, h);
        c.closePath();
        const g = c.createLinearGradient(0, L.base - L.amp, 0, h);
        g.addColorStop(0, hexA(color, L.a * 1.6));
        g.addColorStop(1, hexA(color, L.a * 0.4));
        c.fillStyle = g;
        c.fill();
      }
      // 波の上のきらめき
      const top = layers[0];
      for (let i = 0; i < 5; i++) {
        const x = ((i * 97 + t * 30) % (w + 40)) - 20;
        const y = top.base + Math.sin((x / top.len) * TAU + t * top.sp + top.ph) * top.amp - 2;
        const k = 0.5 + 0.5 * Math.sin(t * 2.3 + i * 1.7);
        c.globalAlpha = k * 0.8;
        c.drawImage(glint, x - 7, y - 7, 14, 14);
      }
      c.globalAlpha = 1;
    },
  };
}

function aurora(w: number, h: number): System {
  const colors = ['#5dffc4', '#4fd8ff', '#b78bff'];
  const strips = colors.map((col) =>
    (() => {
      const cv = document.createElement('canvas');
      cv.width = 4;
      cv.height = 256;
      const c = cv.getContext('2d')!;
      const g = c.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.55, hexA(col, 0.35));
      g.addColorStop(0.9, hexA(col, 0.9));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 4, 256);
      return cv;
    })(),
  );
  const stars = starfield(w, h, count(w, h, 45), [0, 0.6]);
  const step = 4;
  return {
    step: () => undefined,
    draw(c, t) {
      stars.draw(c, t);
      c.globalCompositeOperation = 'lighter';
      strips.forEach((img, i) => {
        const base = h * (0.12 + i * 0.09);
        for (let x = -step; x < w + step; x += step) {
          const y = base + Math.sin(x * 0.0065 + t * 0.28 + i * 1.7) * 34 + Math.sin(x * 0.017 - t * 0.45 + i) * 14;
          const len = 150 + Math.sin(x * 0.021 + t * 0.7 + i * 2.1) * 55;
          c.globalAlpha = Math.max(0, 0.2 + 0.14 * Math.sin(x * 0.012 + t * 0.9 + i * 3));
          c.drawImage(img, x, y - len * 0.9, step, len);
        }
      });
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    },
  };
}

function neon(w: number, h: number): System {
  const stars = starfield(w, h, count(w, h, 30), [0, 0.5]);
  return {
    step: () => undefined,
    draw(c, t) {
      stars.draw(c, t);
      const hz = h * 0.62;
      const cx = w / 2;
      // 夕日（しま模様）
      const sunR = Math.min(w, h) * 0.2;
      const sunY = hz - sunR * 0.35;
      c.save();
      c.beginPath();
      c.arc(cx, sunY, sunR, 0, TAU);
      c.clip();
      const sg = c.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
      sg.addColorStop(0, 'rgba(255,214,107,0.55)');
      sg.addColorStop(1, 'rgba(255,79,216,0.55)');
      c.fillStyle = sg;
      c.fillRect(cx - sunR, sunY - sunR, sunR * 2, sunR * 2);
      c.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 6; i++) {
        const y = sunY + sunR * (0.05 + i * 0.16) + ((t * 6) % (sunR * 0.16));
        c.fillRect(cx - sunR, y, sunR * 2, 2 + i * 1.3);
      }
      c.restore();
      // 地平線の光
      const hg = c.createLinearGradient(0, hz - 60, 0, hz + 40);
      hg.addColorStop(0, 'rgba(255,79,216,0)');
      hg.addColorStop(0.6, 'rgba(255,79,216,0.22)');
      hg.addColorStop(1, 'rgba(255,79,216,0)');
      c.fillStyle = hg;
      c.fillRect(0, hz - 60, w, 100);
      // 床のグリッド
      const line = (x1: number, y1: number, x2: number, y2: number, a: number, col: string) => {
        c.strokeStyle = hexA(col, a * 0.25);
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.stroke();
        c.strokeStyle = hexA(col, a);
        c.lineWidth = 1.2;
        c.stroke();
      };
      for (let i = -14; i <= 14; i++) line(cx + i * 6, hz, cx + i * w * 0.14, h, 0.45, '#5ff4ff');
      const N = 12;
      for (let k = 0; k < N; k++) {
        const z = ((k + t * 0.9) % N) / N;
        const y = hz + (h - hz) * Math.pow(z, 2.3);
        line(0, y, w, y, 0.15 + 0.5 * z, '#ff4fd8');
      }
      line(0, hz, w, hz, 0.8, '#ff9cf2');
    },
  };
}

function build(fx: FxName, w: number, h: number, light: string): System {
  switch (fx) {
    case 'petals': {
      const imgs = [petalSprite('#ffc2d4', '#fff3f7'), petalSprite('#ffb0c8', '#ffe6ee'), petalSprite('#ffd6e2', '#ffffff')];
      return falling(w, h, count(w, h, 26), () => ({ img: pick(imgs), s: rnd(11, 22), vy: rnd(28, 58), vx: rnd(8, 26), vr: rnd(-1.2, 1.2), f: rnd(0.8, 1.6), a: rnd(0.6, 0.95) }), {
        sway: 26,
        flip: true,
      });
    }
    case 'leaves': {
      const imgs = [leafSprite('#8fd97a', '#4fae5c'), leafSprite('#b6e88a', '#6cbf5e'), leafSprite('#d7ef8f', '#9fcf5a')];
      return falling(w, h, count(w, h, 16), () => ({ img: pick(imgs), s: rnd(16, 30), vy: rnd(22, 46), vx: rnd(-12, 18), vr: rnd(-1.6, 1.6), f: rnd(0.6, 1.2), a: rnd(0.55, 0.9) }), {
        sway: 34,
        flip: true,
      });
    }
    case 'confetti': {
      const cols = ['#ff8ec4', '#ffd36a', '#7de3c3', '#8ec5ff', '#d4b6ff', '#ffb0d6'];
      const imgs = cols.map((col) =>
        sprite(20, (c, s) => {
          c.fillStyle = col;
          c.fillRect(s * 0.25, s * 0.1, s * 0.5, s * 0.8);
        }),
      );
      return falling(w, h, count(w, h, 34), () => ({ img: pick(imgs), s: rnd(8, 14), vy: rnd(34, 70), vx: rnd(-10, 10), vr: rnd(-3, 3), f: rnd(1.4, 3), a: rnd(0.7, 1) }), {
        sway: 16,
        flip: true,
      });
    }
    case 'snow':
    case 'heavysnow':
    case 'holynight': {
      const flake = glow('rgba(255,255,255,1)', 32, 0.35);
      const soft = glow('rgba(235,244,255,0.9)', 64, 0.05);
      const n = fx === 'heavysnow' ? 110 : fx === 'holynight' ? 50 : 64;
      const snow = falling(
        w,
        h,
        count(w, h, n),
        () => {
          const big = Math.random() < 0.12;
          const s = big ? rnd(14, 26) : rnd(3, 8);
          return { img: big ? soft : flake, s, vy: big ? rnd(40, 70) : 18 + s * 6, vx: rnd(-6, 10), f: rnd(0.4, 1.1), a: big ? rnd(0.25, 0.45) : rnd(0.55, 0.95) };
        },
        { sway: 14, spin: false },
      );
      if (fx === 'holynight') return both(twinkle(w, h, count(w, h, 22), [sparkSprite('#f3d98b'), sparkSprite('#ffffff')], [10, 20], [0, 0.6]), snow);
      if (fx === 'heavysnow') return both(drifting(w, h, count(w, h, 8), [glow('rgba(207,230,255,0.5)', 128, 0.1)], [60, 140], [0.15, 0.35]), snow);
      return snow;
    }
    case 'ash': {
      const imgs = [ashSprite(), ashSprite(), ashSprite()];
      const ember = glow('rgba(255,140,60,1)', 24, 0.25);
      return both(
        falling(w, h, count(w, h, 40), () => ({ img: pick(imgs), s: rnd(5, 12), vy: rnd(14, 34), vx: rnd(-6, 12), vr: rnd(-2, 2), f: rnd(0.5, 1.2), a: rnd(0.45, 0.8) }), { sway: 20 }),
        rising(w, h, count(w, h, 24), () => ({ img: ember, s: rnd(6, 13), vy: rnd(-60, -25), vx: rnd(-8, 8), f: rnd(1, 3), a: 0.9, life: rnd(3, 6) }), { wobble: 10, fade: true, flicker: true }),
      );
    }
    case 'embers': {
      const ember = glow('rgba(255,150,60,1)', 24, 0.25);
      const hot = glow('rgba(255,220,140,1)', 24, 0.3);
      const sparks = rising(
        w,
        h,
        count(w, h, 56),
        () => ({ img: Math.random() < 0.3 ? hot : ember, s: rnd(6, 15), vy: rnd(-80, -28), vx: rnd(-10, 10), f: rnd(1, 3), a: 0.95, life: rnd(3, 7) }),
        { wobble: 14, fade: true, flicker: true },
      );
      return {
        step: sparks.step,
        draw(c, t) {
          const g = c.createLinearGradient(0, h * 0.7, 0, h);
          g.addColorStop(0, 'rgba(255,110,40,0)');
          g.addColorStop(1, `rgba(255,110,40,${0.14 + 0.04 * Math.sin(t * 1.3)})`);
          c.fillStyle = g;
          c.fillRect(0, h * 0.7, w, h * 0.3);
          sparks.draw(c, t);
        },
      };
    }
    case 'fizz': {
      const imgs = [bubbleSprite(hexA(light, 0.45)), bubbleSprite('rgba(255,255,255,0.3)')];
      return rising(w, h, count(w, h, 46), () => ({ img: pick(imgs), s: rnd(5, 16), vy: rnd(-95, -35), f: rnd(2, 4.5), a: rnd(0.65, 1) }), { wobble: 5 });
    }
    case 'hearts': {
      const imgs = [heartSprite('#ffb0d6', '#ff7ab6'), heartSprite('#e3b6ff', '#b98bff'), heartSprite('#ffd0ea', '#ff9ac9')];
      return rising(w, h, count(w, h, 20), () => ({ img: pick(imgs), s: rnd(14, 28), vy: rnd(-34, -14), f: rnd(0.8, 1.5), a: rnd(0.55, 0.85), life: rnd(8, 14) }), {
        wobble: 18,
        fade: true,
      });
    }
    case 'bokeh': {
      const imgs = ['rgba(255,216,138,0.9)', 'rgba(255,158,122,0.8)', 'rgba(255,240,201,0.9)', 'rgba(126,227,195,0.7)'].map((c) => glow(c, 128, 0.35));
      return both(drifting(w, h, count(w, h, 15), imgs, [50, 130], [0.28, 0.5]), twinkle(w, h, count(w, h, 14), [sparkSprite('#fff0c9')], [10, 20]));
    }
    case 'pearl': {
      const imgs = ['rgba(240,230,255,0.9)', 'rgba(217,242,255,0.9)', 'rgba(255,230,242,0.9)', 'rgba(255,250,235,0.9)'].map((c) => glow(c, 128, 0.55));
      return both(drifting(w, h, count(w, h, 14), imgs, [40, 120], [0.28, 0.5]), twinkle(w, h, count(w, h, 26), [sparkSprite('#ffffff'), sparkSprite('#e6dcff')], [12, 26]));
    }
    case 'glitter': {
      const imgs = [sparkSprite('#f3d98b'), sparkSprite('#fff0c2'), sparkSprite('#e8b84a')];
      const dust = glow('rgba(243,217,139,1)', 12, 0.3);
      return both(
        twinkle(w, h, count(w, h, 40), imgs, [14, 34]),
        falling(w, h, count(w, h, 40), () => ({ img: dust, s: rnd(3, 7), vy: rnd(8, 22), f: rnd(0.5, 1.5), a: rnd(0.55, 1) }), { sway: 10, spin: false }),
      );
    }
    case 'prism': {
      const cols = ['#ff8bd8', '#ffd36a', '#7de3c3', '#6ab7ff', '#b98bff'];
      const imgs = cols.map((c) => glow(hexA(c, 0.9), 128, 0.3));
      const sparks = cols.map((c) => sparkSprite(c));
      return both(drifting(w, h, count(w, h, 16), imgs, [60, 150], [0.32, 0.6]), twinkle(w, h, count(w, h, 30), sparks, [12, 28]));
    }
    case 'stars':
      return both(starfield(w, h, count(w, h, 90)), shootingStars(w, h));
    case 'aurora':
      return aurora(w, h);
    case 'waves':
      return waves(w, h, light);
    case 'neon':
      return neon(w, h);
  }
}

/**
 * canvas に背景のアニメーションを流す。set で中身を変え、start / stop で動かす・止める
 */
export class FxPlayer {
  private ctx: Ctx;
  private sys: System | null = null;
  private fx: FxName | null = null;
  private light = '#ffffff';
  private raf = 0;
  private last = 0;
  private t = 0;
  private w = 0;
  private h = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** 大きさを合わせる（変わったら作り直す） */
  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(r.width);
    const h = Math.round(r.height);
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.rebuild();
  }

  set(fx: FxName | null, light = '#ffffff'): void {
    if (fx === this.fx && light === this.light) return;
    this.fx = fx;
    this.light = light;
    this.rebuild();
  }

  private rebuild(): void {
    this.sys = this.fx && this.w > 0 && this.h > 0 ? build(this.fx, this.w, this.h, this.light) : null;
    if (!this.sys) this.ctx.clearRect(0, 0, this.w, this.h);
  }

  get running(): boolean {
    return this.raf !== 0;
  }

  start(): void {
    if (this.raf || !this.sys) return;
    this.last = performance.now();
    const loop = (now: number) => {
      // 長く止まっていたら、まとめて進めない
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.t += dt;
      const sys = this.sys;
      if (sys) {
        sys.step(dt, this.t);
        this.ctx.clearRect(0, 0, this.w, this.h);
        sys.draw(this.ctx, this.t);
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.w, this.h);
  }
}
