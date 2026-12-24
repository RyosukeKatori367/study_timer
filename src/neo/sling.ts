// 玉：引いて離す（スリング）。引く手ざわり・帯・輪・点は React Bits の Sling Button の式と見た目をもとにしている。
// 飛んでいるあいだのカメラとスローモーションもここ（弾けた瞬間に時間がほぼ止まり、カメラが寄って、加速して着く）。
import { World, clamp, lerp, smooth, still } from './world';

export interface V {
  x: number;
  y: number;
}
interface Grip {
  id: number;
  sx: number;
  sy: number;
  ox: number;
  oy: number;
  moved: boolean;
  hist: { x: number; y: number; t: number }[];
  slop: number;
  at: number;
}
interface Flight {
  back?: boolean;
  near?: () => void;
  t: number;
  from: V;
  well: V;
  u: V;
  to: V;
  rest: V;
  slow: number;
  end: () => void;
  boom: boolean;
  go: boolean;
  p1: V;
  c1: { x: number; y: number; z: number; r: number };
  whip: number;
  len: number;
  power: number;
}
const R = 160,
  GAP = 4,
  STROKE = 3; // 引ける長さなどは元の部品と同じ
export const ARM = 48;

export class Sling {
  w: World;
  size = 64;
  rest: V = { x: 195, y: 350 };
  px = 0;
  py = 0;
  private vx = 0;
  private vy = 0;
  dir: V = { x: 0, y: 1 };
  grip: Grip | null = null;
  armed = false;
  on = true;
  canPull = true;
  f: Flight | null = null;
  arc = 0;
  arcTo = 0;
  pop = 1;
  private popV = 0;
  fade = 1;
  fadeTo = 1;
  r = 1;
  spin = true;
  blur = 0;
  blurTo = 0;
  tapScale = 1;
  dest: V | null = null;
  destA = 0;
  press = 0;
  onTap: () => void = () => {};
  onFire: (u: V, power: number) => void = () => {};
  onAim: (p: number, u: V, held: number) => void = () => {};
  onGrip: (held: boolean) => void = () => {};
  onArm: () => void = () => {};
  el: {
    pad?: HTMLElement;
    face?: HTMLElement;
    icon?: HTMLElement;
    well?: SVGRectElement;
    well2?: SVGRectElement;
    band?: SVGPathElement;
    hot?: SVGPathElement;
    arc?: SVGRectElement;
    guide?: SVGGElement;
  } = {};
  constructor(w: World) {
    this.w = w;
    w.ticks.add(this.tick);
  }
  get wellR() {
    return this.size / 2 + GAP + STROKE;
  }
  get pulled() {
    return Math.hypot(this.px, this.py);
  }
  /** 井戸（玉の休む場所）を、世界の点 at・画面の点 rest に置く */
  home(at: V, rest: V, snap = true) {
    this.rest = rest;
    this.w.well = { ...at };
    const c = this.w.camFor(at.x, at.y, rest.x, rest.y);
    if (snap) {
      Object.assign(this.w.cam, { ...c, z: 1, r: 0 });
      this.w.puck = { ...at };
      this.px = this.py = 0;
    }
    this.w.wake();
  }
  down = (e: PointerEvent, el: Element) => {
    if (this.f) {
      this.skip();
      return;
    }
    if (!this.on || this.grip || e.button) return;
    const d = this.pulled,
      c = Math.min(d, 0.95 * R),
      raw = d > 0.5 ? (R * c) / (R - c) : 0;
    this.grip = {
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      ox: d > 0.5 ? (raw * this.px) / d : 0,
      oy: d > 0.5 ? (raw * this.py) / d : 0,
      moved: false,
      hist: [],
      slop: e.pointerType === 'touch' ? 8 : 4,
      at: performance.now(),
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 古い端末 */
    }
    this.vx = this.vy = 0;
    this.onGrip(true);
    this.w.wake();
  };
  move = (e: PointerEvent) => {
    const g = this.grip;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.sx,
      dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) > g.slop) g.moved = true;
    if (!g.moved || !this.canPull) return;
    const x = g.ox + dx,
      y = g.oy + dy,
      raw = Math.hypot(x, y);
    if (raw < 0.01) {
      this.px = this.py = 0;
      this.armed = false;
      return;
    }
    const d = (R * raw) / (R + raw);
    this.dir = { x: x / raw, y: y / raw };
    this.px = d * this.dir.x;
    this.py = d * this.dir.y;
    const was = this.armed;
    this.armed = d >= ARM;
    if (this.armed && !was) this.onArm();
    const t = performance.now();
    g.hist.push({ x: this.px, y: this.py, t });
    while (g.hist.length > 4 || t - g.hist[0].t > 80) g.hist.shift();
    this.w.wake();
  };
  up = (e: PointerEvent, cancel = false) => {
    const g = this.grip;
    if (!g || g.id !== e.pointerId) return;
    this.grip = null;
    this.onGrip(false);
    const p = this.pulled / ARM,
      fire = this.armed && !cancel;
    this.armed = false;
    if (!g.moved) {
      this.px = this.py = 0;
      if (!cancel) this.tap();
    } else if (fire) this.onFire({ x: -this.dir.x, y: -this.dir.y }, clamp((Math.min(p, 1.9) - 1) / 0.9));
    else {
      const v = -1300 * Math.min(p, 1);
      this.vx = this.dir.x * v;
      this.vy = this.dir.y * v;
    }
    this.w.wake();
  };
  tap() {
    this.popV = 7;
    this.onTap();
    this.w.wake();
  }
  /** 飛ばす。to＝着く世界の点、rest＝着いたときの画面の点 */
  fly(u: V, power: number, to: V, rest: V, end: () => void, near?: () => void, slowK = 1) {
    const w = this.w;
    if (!this.pulled) {
      this.dir = { x: -u.x, y: -u.y };
    }
    this.f = {
      t: 0,
      from: { ...w.puck },
      well: { ...w.well },
      u,
      to,
      rest,
      slow: still ? 0 : w.look.slow * slowK,
      end,
      boom: false,
      go: false,
      near,
      p1: { ...w.puck },
      c1: { ...w.cam },
      whip: 0,
      len: Math.max(this.pulled, 40),
      power,
    };
    this.dest = to;
    this.destA = 0;
    w.linesTo = 1;
    w.revealTo = 1500;
    w.softTo = 0;
    w.wake();
    if (still) {
      this.finish();
    }
  }
  /** 来た道をまっすぐ戻る。粒もスローもなし（飛ぶ・始まるとは別の動き） */
  back(to: V, rest: V, end: () => void, u: V = { x: 0, y: 1 }) {
    const w = this.w;
    this.f = {
      back: true,
      t: 0,
      from: { ...w.puck },
      well: { ...w.well },
      u,
      to,
      rest,
      slow: 0,
      end,
      boom: false,
      go: false,
      p1: { ...w.puck },
      c1: { ...w.cam },
      whip: 0,
      len: 0,
      power: 0,
    };
    this.px = this.py = 0;
    this.dest = to;
    this.destA = 0;
    w.linesTo = 0.7;
    w.revealTo = 1500;
    w.softTo = 0;
    w.wake();
    if (still) this.finish();
  }
  /** 飛んでいる途中で触ったら、すぐ着く */
  skip() {
    const f = this.f;
    if (f?.back) f.t = 9;
    else if (f) {
      f.t = Math.max(f.t, 0.05 + f.slow);
      f.slow = Math.min(f.slow, Math.max(0, f.t - 0.05));
    }
  }
  private finish() {
    const f = this.f!,
      w = this.w;
    w.puck = { ...f.to };
    w.well = { ...f.to };
    Object.assign(w.cam, { ...w.camFor(f.to.x, f.to.y, f.rest.x, f.rest.y), z: 1, r: 0 });
    this.rest = f.rest;
    this.px = this.py = this.vx = this.vy = 0;
    w.ts = 1;
    w.trail = 0;
    w.ca = 0;
    this.dest = null;
    this.f = null;
    this.popV = -3.4;
    if (!f.back) w.wave(f.to.x, f.to.y, 0.42, 900);
    f.near?.();
    f.end();
  }
  private tick = (dt: number): boolean => {
    let go = false;
    const w = this.w,
      f = this.f;
    if (f) {
      go = true;
      if (f.back) this.back1(f, dt);
      else this.fly1(f, dt);
    } else {
      if (!this.grip && (this.px || this.py || this.vx || this.vy)) {
        // 離して戻る：元の部品と同じ 0.4秒・弾み 0.2 のばね
        const k = 247,
          c = 25;
        for (let i = 0; i < 4; i++) {
          const h = dt / 4;
          this.vx += (-k * this.px - c * this.vx) * h;
          this.vy += (-k * this.py - c * this.vy) * h;
          this.px += this.vx * h;
          this.py += this.vy * h;
        }
        if (Math.hypot(this.px, this.py) < 0.15 && Math.hypot(this.vx, this.vy) < 6) this.px = this.py = this.vx = this.vy = 0;
        else go = true;
      }
      w.puck = { x: w.well.x + this.px, y: w.well.y + this.py };
      const p = clamp(this.pulled / 110);
      w.pull += (p - w.pull) * Math.min(1, dt * 24);
      if (Math.abs(p - w.pull) > 0.003) go = true;
      else w.pull = p;
    }
    const held = this.grip ? 1 : 0;
    this.press += (held - this.press) * Math.min(1, dt * 14);
    if (Math.abs(held - this.press) > 0.004) go = true;
    else this.press = held;
    w.depth = this.press * 0.55 + w.pull * 0.5;
    this.onAim(clamp(this.pulled / ARM), { x: -this.dir.x, y: -this.dir.y }, this.press);
    const po = (1 - this.pop) * 420 - this.popV * 21;
    this.popV += po * dt;
    this.pop += this.popV * dt;
    if (Math.abs(1 - this.pop) > 0.001 || Math.abs(this.popV) > 0.02) go = true;
    else {
      this.pop = 1;
      this.popV = 0;
    }
    for (const [k, s] of [
      ['fade', 12],
      ['arc', 8],
      ['blur', 12],
    ] as ['fade' | 'arc' | 'blur', number][]) {
      const to = this[(k + 'To') as 'fadeTo'];
      const v = this[k];
      if (Math.abs(to - v) > 0.002) {
        this[k] = v + (to - v) * (1 - Math.exp(-dt * s));
        go = true;
      } else this[k] = to;
    }
    this.paint();
    return go;
  };
  private back1(f: Flight, dt: number) {
    const w = this.w;
    f.t += dt;
    const k = clamp(f.t / 0.4),
      e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2,
      F = w.camFor(f.to.x, f.to.y, f.rest.x, f.rest.y);
    w.pull = Math.max(0, w.pull - dt * 14);
    const L = Math.hypot(f.to.x - f.well.x, f.to.y - f.well.y) * 0.42,
      q = 1 - e,
      mx = f.well.x + f.u.x * L,
      my = f.well.y + f.u.y * L,
      cx = f.c1.x + (mx - f.well.x),
      cy = f.c1.y + (my - f.well.y);
    w.puck = { x: q * q * f.from.x + 2 * q * e * mx + e * e * f.to.x, y: q * q * f.from.y + 2 * q * e * my + e * e * f.to.y };
    w.cam.x = q * q * f.c1.x + 2 * q * e * cx + e * e * F.x;
    w.cam.y = q * q * f.c1.y + 2 * q * e * cy + e * e * F.y;
    w.cam.z = lerp(f.c1.z, 1, e) * (1 - 0.24 * Math.sin(Math.PI * k));
    w.cam.r = f.c1.r * (1 - e);
    this.destA = smooth(0.4, 0.95, k);
    if (k >= 1) this.finish();
  }
  private fly1(f: Flight, dt: number) {
    const w = this.w,
      A = 0.05,
      B = 0.5,
      q0 = clamp(0.45 / Math.max(f.slow, 0.05), 0.42, 2.4);
    f.t += dt;
    const t = f.t;
    w.pull = Math.max(0, w.pull - dt * 14);
    if (t < A) {
      const k = t / A;
      w.puck = { x: lerp(f.from.x, f.well.x, k * k), y: lerp(f.from.y, f.well.y, k * k) };
      w.ts = 1;
      return;
    }
    if (!f.boom) {
      f.boom = true;
      w.flash = 1;
      w.trail = 1;
      w.burst(f.well.x, f.well.y, f.u.x, f.u.y, f.power);
      w.wave(f.well.x, f.well.y, 1.15, 2600);
      w.wave(f.well.x, f.well.y, 0.5, 1500);
      this.popV = 2.4;
    }
    if (t < A + f.slow) {
      // ほぼ止まった時間。カメラが玉に寄って、少しかたむく
      const k = (t - A) / f.slow,
        d = 34 + (74 + 26 * f.power) * (1 - (1 - k) ** 2.2);
      w.ts = lerp(0.05, 0.075, k) * (1 + 1.3 * Math.min(q0, 1.4));
      f.whip += dt * w.ts;
      w.puck = { x: f.well.x + f.u.x * d, y: f.well.y + f.u.y * d };
      const e = 1 - Math.exp(-dt * 11.5 * q0),
        z = 2.3,
        ox = (f.u.x * w.W * 0.1) / z,
        oy = (f.u.y < 0 ? f.u.y * w.H * 0.115 : f.u.y * w.H * 0.04) / z;
      w.cam.x += (w.puck.x + ox - w.cam.x) * e;
      w.cam.y += (w.puck.y + oy - w.cam.y) * e;
      w.cam.z += (z + k * 0.25 - w.cam.z) * e;
      w.cam.r += (f.u.x * 0.2 + (f.u.x >= 0 ? 0.05 : -0.05) - w.cam.r) * e * 0.75;
      w.ca = lerp(w.ca, 0.9, e);
      w.trail = 1;
      f.p1 = { ...w.puck };
      f.c1 = { ...w.cam };
      return;
    }
    if (!f.go) {
      f.go = true;
      w.ts = 1.5;
      f.p1 = { ...w.puck };
      f.c1 = { ...w.cam };
    }
    const k = clamp((t - A - f.slow) / B),
      io = (x: number) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2),
      ep = io(clamp(k * 1.06)),
      ec = io(k),
      L = Math.hypot(f.to.x - f.p1.x, f.to.y - f.p1.y),
      c = { x: f.p1.x + f.u.x * L * 0.5, y: f.p1.y + f.u.y * L * 0.5 },
      q = 1 - ep;
    f.whip += dt * 1.5;
    w.puck = { x: q * q * f.p1.x + 2 * q * ep * c.x + ep * ep * f.to.x, y: q * q * f.p1.y + 2 * q * ep * c.y + ep * ep * f.to.y };
    const F = w.camFor(f.to.x, f.to.y, f.rest.x, f.rest.y),
      qc = 1 - ec;
    w.cam.x = qc * qc * f.c1.x + 2 * qc * ec * c.x + ec * ec * F.x;
    w.cam.y = qc * qc * f.c1.y + 2 * qc * ec * c.y + ec * ec * F.y;
    w.cam.z = lerp(lerp(f.c1.z, 0.72, smooth(0, 0.42, k)), 1, smooth(0.46, 1, k));
    w.cam.r = f.c1.r * (1 - smooth(0, 0.7, k));
    w.trail *= Math.exp(-dt * 7);
    w.ca = lerp(1.6, 0, smooth(0.3, 1, k));
    this.destA = smooth(0.45, 0.95, k);
    if (k > 0.52 && f.near) {
      const n = f.near;
      f.near = undefined;
      n();
    }
    if (k >= 1) this.finish();
  }
  /** 玉・輪・帯を、いまのカメラで画面に置く */
  paint() {
    const w = this.w,
      E = this.el,
      z = w.cam.z,
      P = w.toScreen(w.puck.x, w.puck.y),
      Q = w.toScreen((this.f ? this.f.well : w.well).x, (this.f ? this.f.well : w.well).y),
      f = this.f,
      s = (this.size / 160) * z * this.pop * this.tapScale * (this.grip ? (this.armed ? 1.04 : 0.97) : 1),
      wr = this.wellR * z,
      pr = (this.size / 2 - STROKE / 2) * z;
    if (!E.pad) return;
    let sx = 1,
      sy = 1,
      rot = 0;
    if (f && f.go) {
      const v = Math.hypot(w.vel.x, w.vel.y) * z,
        k = clamp(v / 9000, 0, 0.32);
      sx = 1 + k;
      sy = 1 - k * 0.5;
      rot = Math.atan2(w.vel.y, w.vel.x) - w.cam.r;
    }
    E.pad.style.transform = `translate(${P.x.toFixed(2)}px,${P.y.toFixed(2)}px) rotate(${rot.toFixed(4)}rad) scale(${(s * sx).toFixed(4)},${(s * sy).toFixed(4)}) rotate(${(-rot).toFixed(4)}rad)`;
    E.pad.style.opacity = this.fade.toFixed(3);
    E.pad.style.pointerEvents = this.fadeTo < 0.3 ? 'none' : '';
    E.pad.style.filter = this.blur > 0.05 ? `blur(${(this.blur * 2.5).toFixed(2)}px)` : '';
    const D = this.dir,
      dist = Math.hypot(P.x - Q.x, P.y - Q.y),
      ang = (Math.atan2(-D.y, -D.x) * 180) / Math.PI,
      p = clamp(this.pulled / ARM);
    if (E.icon)
      E.icon.style.transform =
        f && !f.back
          ? `rotate(${((Math.atan2(f.u.y, f.u.x) * 180) / Math.PI + 90 - w.cam.r * 57.3) * (1 - smooth(0.55, 1, this.destA))}deg)`
          : this.spin && this.grip && this.pulled > 1
            ? `rotate(${(ang + 90) * clamp(this.pulled / 12)}deg)`
            : '';
    const put = (c: SVGRectElement | undefined, x: number, y: number, r: number, a: number) => {
      if (!c) return;
      r = Math.max(0.1, r);
      c.setAttribute('x', (x - r).toFixed(2));
      c.setAttribute('y', (y - r).toFixed(2));
      c.setAttribute('width', (r * 2).toFixed(2));
      c.setAttribute('height', (r * 2).toFixed(2));
      c.setAttribute('rx', (r * this.r).toFixed(2));
      c.style.opacity = a.toFixed(3);
    };
    E.pad.style.borderRadius = this.r > 0.99 ? '50%' : (this.r * 50).toFixed(1) + '%';
    put(E.well, Q.x, Q.y, wr, this.fade);
    if (this.dest && f) {
      const T = w.toScreen(f.to.x, f.to.y);
      put(E.well2, T.x, T.y, wr * lerp(1.7, 1, this.destA), this.destA);
    } else put(E.well2, -99, -99, 1, 0);
    let d = '';
    if (f?.back) d = '';
    else if (f) {
      if (f.boom && f.whip < 0.6) {
        // 弾けた帯：縮みながら、ゆっくり波打つ
        const l = f.len * Math.exp(-f.whip * 17) * z,
          a = Math.sin(f.whip * 118) * 15 * Math.exp(-f.whip * 13) * z,
          u = Math.atan2(-f.u.y, -f.u.x) - w.cam.r;
        for (const o of [1.15, -1.15]) {
          const x0 = Q.x + wr * Math.cos(u + o),
            y0 = Q.y + wr * Math.sin(u + o),
            nx = Math.cos(u),
            ny = Math.sin(u),
            tx = -ny,
            ty = nx,
            g = o > 0 ? 1 : -1;
          d += `M${x0.toFixed(1)},${y0.toFixed(1)}C${(x0 + nx * l * 0.35 + tx * a * g).toFixed(1)},${(y0 + ny * l * 0.35 + ty * a * g).toFixed(1)} ${(x0 + nx * l * 0.7 - tx * a * 1.3 * g).toFixed(1)},${(y0 + ny * l * 0.7 - ty * a * 1.3 * g).toFixed(1)} ${(x0 + nx * l + tx * a * 0.8 * g).toFixed(1)},${(y0 + ny * l + ty * a * 0.8 * g).toFixed(1)}`;
        }
      } else if (!f.boom) d = tangent(Q, P, wr, pr);
    } else if (dist > 0.5) d = tangent(Q, P, wr, pr);
    const bw = STROKE * (this.armed ? 1.5 : 1) * Math.min(z, 1.5) * (f ? 0.8 : 1);
    for (const [b, a] of [
      [E.band, 1],
      [E.hot, f ? 1 : p],
    ] as [SVGPathElement | undefined, number][])
      if (b) {
        b.setAttribute('d', d);
        b.style.opacity = (a * clamp(f ? 1 : this.pulled / 6)).toFixed(3);
        b.style.strokeWidth = bw.toFixed(2);
      }
    if (E.arc) {
      const a = this.grip || f ? p : this.arc,
        sq = this.r < 0.985,
        rotA = sq || !(this.grip || f) ? 0 : ang - 180 * a + 90,
        on = a > 0.01 && !f;
      put(E.arc, Q.x, Q.y, wr, on ? (sq && this.grip ? a : 1) : 0);
      E.arc.setAttribute('stroke-dasharray', sq && this.grip ? '1 0' : `${a} ${1 - a}`);
      E.arc.setAttribute('transform', `rotate(${rotA.toFixed(2)} ${Q.x.toFixed(2)} ${Q.y.toFixed(2)})`);
      E.arc.style.strokeWidth = (STROKE * (this.armed ? 1.5 : 1)).toFixed(1);
    }
    if (E.guide) {
      E.guide.style.opacity = this.grip ? p.toFixed(3) : '0';
      E.guide.setAttribute(
        'transform',
        `translate(${Q.x.toFixed(2)} ${Q.y.toFixed(2)}) rotate(${ang.toFixed(2)}) translate(${wr + 9}) scale(${0.65 + p * 0.35})`,
      );
    }
    E.pad.toggleAttribute('data-held', !!this.grip);
    E.pad.toggleAttribute('data-armed', this.armed);
  }
}
function tangent(Q: V, P: V, wr: number, pr: number) {
  const x = P.x - Q.x,
    y = P.y - Q.y,
    a = Math.atan2(y, x),
    b = Math.acos(clamp((wr - pr) / Math.hypot(x, y), -1, 1));
  return [a + b, a - b]
    .map(
      (t) =>
        `M${(Q.x + wr * Math.cos(t)).toFixed(2)},${(Q.y + wr * Math.sin(t)).toFixed(2)}L${(P.x + pr * Math.cos(t)).toFixed(2)},${(P.y + pr * Math.sin(t)).toFixed(2)}`,
    )
    .join('');
}
export const angleOf = (u: V) => Math.atan2(u.x, -u.y); // 上が0、右がプラス
