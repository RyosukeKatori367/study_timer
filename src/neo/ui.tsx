// 新デザインの部品：画面の出入り・ガラスの板と文字を重ねた部品・横の目盛り

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { El, S, Scr, W, layer, layers, topOf, unit, useS } from './store';
import { Pane, clamp, still } from './world';

export type Glyph = React.ComponentProps<typeof HugeiconsIcon>['icon'];
export const Icon = ({ i, s = 24, w = 1.9 }: { i: Glyph; s?: number; w?: number }) => (
  <HugeiconsIcon icon={i} size={s} strokeWidth={w} aria-hidden="true" />
);

interface Reg {
  el: HTMLElement;
  ly: string;
  n: number;
  pane: () => Pane | null;
  base: string;
}
const regs = new Set<Reg>();
/** 出入りの動きと、ガラスの板。部品を登録しておくと、毎フレームここで動かす */
export function startUi() {
  W.ticks.add((dt) => {
    let go = false;
    for (const k in layers) {
      const l = layers[k];
      if (l.to > 0) l.t += dt;
      const d = l.to - l.a;
      if (Math.abs(d) > 0.002) {
        l.a = still ? l.to : clamp(l.a + (Math.sign(d) * dt) / (d > 0 ? 0.08 : 0.12));
        go = true;
      } else l.a = l.to;
      const q = l.dimTo - l.dim;
      if (Math.abs(q) > 0.003) {
        l.dim += q * (1 - Math.exp(-dt * 12));
        go = true;
      } else l.dim = l.dimTo;
      if (l.to > 0 && l.t < 0.7) go = true;
    }
    for (const r of regs) {
      const [e, a] = prog(r),
        l = layer(r.ly);
      r.el.style.opacity = a.toFixed(3);
      r.el.style.transform = `${r.base} scale(${((1 + 0.14 * (1 - e)) * (1 - 0.05 * l.dim)).toFixed(4)})`;
      const b = (1 - e) * 9 + l.dim * 5;
      r.el.style.filter = b > 0.08 ? `blur(${b.toFixed(2)}px)` : '';
      r.el.style.pointerEvents = a > 0.5 && l.dimTo < 0.5 ? '' : 'none';
    }
    return go;
  });
  W.collect.add(() => {
    const o: Pane[] = [];
    for (const r of regs) {
      const p = r.pane();
      if (!p) continue;
      const [e, a] = prog(r),
        s = (1 + 0.14 * (1 - e)) * (1 - 0.05 * layer(r.ly).dim);
      o.push({ ...p, w: p.w * s, h: p.h * s, r: p.r * s, a: a * p.a, b: (1 - e) * 5 + layer(r.ly).dim * 7 });
    }
    W.quiet = [];
    for (const r of regs) {
      const f =
        r.el.classList.contains('n-hush') && r.el.style.visibility !== 'hidden'
          ? ((r.el.querySelector('.n-fit>span') || r.el.querySelector('.n-fit')?.firstElementChild) as HTMLElement | null)
          : null;
      if (f) {
        const [, a] = prog(r);
        if (a > 0.01)
          W.quiet.push({
            x: r.el.offsetLeft + (f.offsetLeft + f.offsetWidth / 2 - r.el.offsetWidth / 2),
            y: r.el.offsetTop,
            w: f.offsetWidth / 2,
            h: f.offsetHeight * 0.4,
            a: a * 0.95,
          });
      }
    }
    return o;
  });
}
const prog = (r: Reg): [number, number] => {
  const l = layer(r.ly),
    k = still ? 1 : clamp((l.t - r.n * 0.03) / 0.28),
    e = 1 - (1 - k) ** 3;
  return [e, e * l.a * (1 - l.dim)];
};
/** 中身は、消える動きが終わるまで残す */
export function Layer({ id, show, dim = false, children }: { id: string; show: boolean; dim?: boolean; children: React.ReactNode }) {
  const [on, setOn] = useState(show);
  const l = layer(id);
  useLayoutEffect(() => {
    l.dimTo = dim ? 1 : 0;
    W.wake();
  }, [dim]);
  useLayoutEffect(() => {
    if (show) {
      if (!l.to) l.t = 0;
      l.to = 1;
      setOn(true);
      W.wake();
      return;
    }
    l.to = 0;
    W.wake();
    const f = W.add(() => {
      if (l.a <= 0) {
        f();
        setOn(false);
        return false;
      }
      return true;
    });
    return f;
  }, [show]);
  return show || on ? (
    <div className="n-layer" data-ly={id}>
      {children}
    </div>
  ) : null;
}
export function useReg(ref: React.RefObject<HTMLElement | null>, ly: string, n: number, pane: () => Pane | null, base = '') {
  const p = useRef(pane);
  p.current = pane;
  useLayoutEffect(() => {
    const r: Reg = { el: ref.current!, ly, n, pane: () => p.current(), base };
    regs.add(r);
    W.wake();
    return () => {
      regs.delete(r);
      W.wake();
    };
  }, [ly, n]);
}

export const rad = (e: El, k = 1) => ((e.r * Math.min(e.w, e.h)) / 2) * k;
/** 部品の形を CSS にも（塗りのとき・触れる範囲・枠） */
export const shapeCss = (e: El, k: number): React.CSSProperties =>
  e.shape === 2
    ? { clipPath: 'polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)' }
    : { borderRadius: e.shape === 1 ? `${rad(e, k)}px 5px ${rad(e, k)}px 5px` : rad(e, k) };
export const paneOf = (e: El, hot = 0): Pane | null => {
  const k = unit();
  return e.look !== 1
    ? null
    : {
        x: e.x * S.W,
        y: topOf(e),
        w: e.shape === 2 ? (e.w * k) / 2 : (e.w * k) / 2,
        h: (e.h * k) / 2,
        r: e.shape === 2 ? 8 : rad(e, k),
        a: 1,
        hot,
        kind: e.shape === 2 ? 1 : e.shape === 1 ? 4 : 0,
      };
};
/** 画面の部品。場所・大きさ・文字・形は S.lay から（編集できる） */
export function Item({
  scr,
  id,
  ly,
  n = 0,
  className = '',
  onClick,
  label,
  hot = 0,
  gone = false,
  children,
}: {
  scr: Scr;
  id: string;
  ly: string;
  n?: number;
  className?: string;
  onClick?: () => void;
  label?: string;
  hot?: number;
  gone?: boolean;
  children: React.ReactNode;
}) {
  useS();
  const e = S.lay[scr][id],
    ref = useRef<HTMLButtonElement & HTMLDivElement>(null),
    k = unit(),
    [dn, setDn] = useState(0);
  useReg(ref, ly, n, () => (!gone && (e.on || S.edit) ? paneOf(e, hot + dn) : null), 'translate(-50%,-50%)');
  const T = (onClick && !S.edit ? 'button' : 'div') as 'button';
  return (
    <T
      ref={ref}
      type={T === 'button' ? 'button' : undefined}
      data-item={id}
      className={`n-item ${className} n-look${e.look}`}
      aria-label={label}
      onClick={S.edit ? undefined : onClick}
      onPointerDown={
        onClick
          ? () => {
              setDn(0.6);
              W.wake();
            }
          : undefined
      }
      onPointerUp={() => dn && (setDn(0), W.wake())}
      onPointerCancel={() => dn && (setDn(0), W.wake())}
      onPointerLeave={() => dn && (setDn(0), W.wake())}
      style={{
        left: e.x * S.W,
        top: topOf(e),
        width: e.w * k,
        height: e.h * k,
        fontSize: e.fs * k,
        visibility: !gone && (e.on || S.edit) ? 'visible' : 'hidden',
        opacity: 0,
        ...shapeCss(e, k),
      }}
    >
      <div className="n-fit" style={{ opacity: e.on ? 1 : 0.35 }}>
        {children}
      </div>
    </T>
  );
}

/** 横の目盛りで時間を選ぶ（3枚目の画像の形）。引くと流れ、離すと5分に吸い付く。max を Infinity にすると、どこまでも続く */
export function Ruler({
  v,
  set,
  min = 5,
  max = 240,
  step = 5,
  big = 30,
  ppm = 2.2,
  fmt,
  label,
  fs,
  h,
  force,
  exact,
}: {
  v: number;
  set: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  big?: number;
  ppm?: number;
  fmt: (v: number) => string;
  label: string;
  fs: number;
  h: number;
  force?: boolean;
  exact?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null),
    cv = useRef<HTMLCanvasElement>(null),
    mid = useRef<HTMLElement>(null),
    st = useRef({
      p: v,
      vel: 0,
      to: null as number | null,
      g: null as null | { id: number; x: number; p: number; h: [number, number][]; moved: boolean },
      last: v,
      live: false,
      hit: false,
      set,
      k: 1,
    });
  st.current.set = set;
  const draw = () => {
    const c = cv.current,
      r = root.current;
    if (!c || !r || !r.offsetWidth) return;
    const w = r.offsetWidth,
      hh = r.offsetHeight,
      D = Math.min(devicePixelRatio || 1, 3);
    if (c.width !== Math.round(w * D) || c.height !== Math.round(hh * D)) {
      c.width = Math.round(w * D);
      c.height = Math.round(hh * D);
    }
    const g = c.getContext('2d')!,
      cs = getComputedStyle(r),
      ink = cs.getPropertyValue('--n-ink'),
      s = st.current,
      half = w / 2;
    g.setTransform(D, 0, 0, D, 0, 0);
    g.clearRect(0, 0, w, hh);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const y0 = Math.min(10, hh * 0.1),
      a = Math.max(min, Math.ceil((s.p - half / ppm) / step) * step),
      b = Math.min(max, s.p + half / ppm),
      mw = (mid.current?.offsetWidth || 80) / 2,
      inset = Math.min(rad0(r), 34);
    for (let t = a; t <= b; t += step) {
      const x = half + (t - s.p) * ppm,
        d = Math.abs(x - half) / (half - 8),
        L = t % big === 0,
        n = Math.max(0, 1 - d ** 2.4),
        edge = Math.max(0, Math.abs(x - half) - (half - inset)),
        cut = edge ? inset - Math.sqrt(Math.max(0, inset * inset - edge * edge)) : 0,
        l = ((L ? 11 : 5.5) * hh) / 92;
      if (n < 0.03) continue;
      g.globalAlpha = n * (L ? 0.72 : 0.42);
      const ww = L ? 1.6 : 1.4;
      g.fillRect(x - ww / 2, y0 + cut, ww, l);
      g.fillRect(x - ww / 2, hh - y0 - cut - l, ww, l);
      if (L) {
        g.font = `600 ${Math.max(13, fs * 0.5)}px ${cs.fontFamily}`;
        const tx = fmt(t),
          tw = g.measureText(tx).width,
          // 「12時間30分」のように長くて、となりの字にくっつくときは、1つおきに
          tight = t % (big * 2) !== 0 && (tw + g.measureText(fmt(t + big)).width) / 2 + 6 > big * ppm,
          q = tight ? 0 : clamp((Math.abs(x - half) - mw - tw / 2 - 4) / 16);
        if (q > 0) {
          g.globalAlpha = n * q * 0.78;
          g.fillText(tx, x, hh / 2 + 1);
        }
      }
    }
    g.globalAlpha = 1;
    for (const y of [y0 - 1, hh - y0 - (8 * hh) / 92 + 1]) {
      g.beginPath();
      g.roundRect(half - 1.6, y, 3.2, (8 * hh) / 92, 1.6);
      g.fill();
    }
  };
  useEffect(() => {
    const s = st.current;
    if (!s.g && s.last !== v) {
      s.to = v;
      s.last = v;
      s.live = false;
    }
    draw();
    return W.add((dt) => {
      let go = false;
      if (!s.g) {
        if (s.to !== null) {
          const e = 1 - Math.exp(-dt * 13);
          s.p += (s.to - s.p) * e;
          if (Math.abs(s.to - s.p) < 0.02) {
            s.p = s.to;
            s.to = null;
          }
          go = true;
        } else s.live = false;
      }
      const q = clamp(Math.round(s.p / step) * step, min, max);
      if (s.live && q !== s.last) {
        s.last = q;
        s.set(q);
        s.k = 1.06;
      }
      if (s.k > 1.001) {
        s.k = 1 + (s.k - 1) * Math.exp(-dt * 16);
        go = true;
        if (mid.current) mid.current.style.transform = `translate(-50%,-50%) scale(${s.k.toFixed(3)})`;
      }
      if (go || s.g) draw();
      return go;
    });
  }, [v, S.W, h, fs, S.look.light, min, max]);
  const end = (e: React.PointerEvent) => {
    const s = st.current,
      g = s.g;
    if (!g || g.id !== e.pointerId) return;
    s.g = null;
    const r = root.current!.getBoundingClientRect();
    let to = s.p;
    if (!g.moved) {
      const dx = e.clientX - r.left - r.width / 2;
      if (exact && Math.abs(dx) < (mid.current?.offsetWidth ?? 80) / 2 + 8) {
        s.hit = true;
        return;
      }
      to = s.p + dx / ppm;
    } else {
      const a = g.h[0],
        b = g.h[g.h.length - 1],
        dt = b[1] - a[1];
      if (dt > 4 && performance.now() - b[1] < 60) to = s.p - (((b[0] - a[0]) / dt) * 190) / ppm;
    }
    s.live = true;
    s.to = clamp(Math.round(to / step) * step, min, max);
    W.wake();
  };
  return (
    <div
      ref={root}
      className="n-ruler"
      role="slider"
      tabIndex={S.edit && !force ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max < Infinity ? max : undefined}
      aria-valuenow={v}
      aria-valuetext={fmt(v)}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0;
        if (d) {
          e.preventDefault();
          set(clamp(v + d, min, max));
        }
      }}
      onPointerDown={(e) => {
        if ((S.edit && !force) || st.current.g) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const s = st.current;
        s.to = null;
        s.hit = false;
        s.g = { id: e.pointerId, x: e.clientX, p: s.p, h: [[e.clientX, performance.now()]], moved: false };
      }}
      onPointerMove={(e) => {
        const s = st.current,
          g = s.g;
        if (!g || g.id !== e.pointerId) return;
        if (Math.abs(e.clientX - g.x) > 5) g.moved = true;
        if (!g.moved) return;
        s.live = true;
        let p = g.p - (e.clientX - g.x) / ppm;
        if (p < min) p = min - (min - p) * 0.3;
        if (p > max) p = max + (p - max) * 0.3;
        s.p = p;
        g.h.push([e.clientX, performance.now()]);
        while (g.h.length > 5) g.h.shift();
        W.wake();
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClick={() => {
        const s = st.current;
        if (s.hit) {
          s.hit = false;
          exact?.();
        }
      }}
    >
      <canvas ref={cv} aria-hidden="true" />
      <b ref={mid}>{fmt(v)}</b>
    </div>
  );
}
const rad0 = (r: HTMLElement) => {
  const p = r.closest('.n-item') as HTMLElement | null;
  return p ? parseFloat(getComputedStyle(p).borderTopLeftRadius) || 0 : 0;
};
