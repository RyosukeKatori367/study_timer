// 新デザインの編集：画面の部品を、指でつかんで動かす・角を引いて大きさを変える・文字の大きさ・形・見た目を変える。ひとつ前に戻せる
import React, { useEffect, useRef, useState } from 'react';
import { ArrowTurnBackwardIcon, Copy01Icon, ViewIcon, ViewOffSlashIcon } from '@hugeicons/core-free-icons';
import { toast } from '../ui/toast';
import { LAY0, S, SCRS, W, Z, at, keepLayout, link, nameOf, set, unit, useS, type El, type Scr } from './store';
import { LOOK0, calm, clamp, setStill, still, type Look } from './world';
import { Icon, Ruler } from './ui';

/** 部品ごとの、大きさの限り（幅の小・大、高さの小・大、文字の小・大） */
const LIM: Record<string, [number, number, number, number, number, number]> = {
  puck: [48, 150, 48, 150, 0, 0],
  time: [180, 390, 56, 240, 18, 128],
  rest: [150, 390, 48, 200, 14, 64],
  mat: [96, 380, 44, 170, 13, 44],
  sub: [80, 380, 26, 110, 13, 44],
  day: [180, 390, 44, 90, 13, 24],
};
const near = (v: number, list: number[], d = 7) => {
  let b: number | null = null;
  for (const x of list) if (Math.abs(v - x) < d && (b === null || Math.abs(v - x) < Math.abs(v - b))) b = x;
  return b;
};
const hist: string[] = [];
const keep = () => {
  const j = JSON.stringify({ lay: S.lay, look: S.look });
  if (hist[hist.length - 1] !== j) hist.push(j);
  if (hist.length > 60) hist.shift();
};
const moveTo = (scr: Scr) => {
  const e = S.lay[scr].puck;
  Z.rest = at(e);
  Z.r = e.r;
  W.wake();
};
export function startEdit(scr: Scr) {
  hist.length = 0;
  set({ edit: scr });
  moveTo(scr);
}
export function endEdit() {
  const e = S.lay.home.puck;
  keepLayout();
  set({ edit: null, phase: 'home' });
  Z.rest = at(e);
  Z.r = e.r;
  W.wake();
}

export function Editor() {
  const s = useS();
  return s.edit ? <Ed scr={s.edit} /> : null;
}
function Ed({ scr }: { scr: Scr }) {
  const s = useS(),
    [sel, setSel] = useState<string | null>(null),
    [guide, setGuide] = useState<{ x: number | null; y: number | null }>({ x: null, y: null }),
    [tab, setTab] = useState(0),
    g = useRef<null | {
      id: number;
      k: string;
      mode: number;
      sx: number;
      sy: number;
      e: El;
      moved: boolean;
      two?: { id: number; x: number; y: number; d: number };
      px: number;
      py: number;
    }>(null),
    k = unit(),
    lay = s.lay[scr],
    e = sel ? lay[sel] : null;
  useEffect(() => {
    setSel(scr === 'home' ? 'puck' : null);
    moveTo(scr);
  }, [scr]);
  const box = (q: El) => ({ x: q.x * s.W, y: q.y * s.H, w: q.w * k, h: q.h * k }),
    low = e ? e.y > 0.56 : false;
  const hit = (x: number, y: number) => {
    let b: string | null = null,
      a = 1e9;
    for (const n in lay) {
      const o = box(lay[n]),
        px = Math.max(o.w, 48) / 2 + 6,
        py = Math.max(o.h, 48) / 2 + 6;
      if (Math.abs(x - o.x) < px && Math.abs(y - o.y) < py && px * py < a) {
        b = n;
        a = px * py;
      }
    }
    return b;
  };
  const upd = (n: string, p: Partial<El>) => {
    const q = lay[n],
      L = LIM[n];
    Object.assign(q, p);
    q.w = clamp(q.w, L[0], Math.min(L[1], s.W / k));
    q.h = clamp(q.h, L[2], L[3]);
    if (L[4]) q.fs = clamp(q.fs, L[4], L[5]);
    const hw = (q.w * k) / 2 / s.W,
      hh = (q.h * k) / 2 / s.H;
    q.x = hw * 2 > 0.97 ? 0.5 : clamp(q.x, hw + 0.008, 1 - hw - 0.008);
    q.y = clamp(q.y, hh + 0.01, 1 - hh - 0.01);
    if (n === 'puck') {
      q.h = q.w;
      moveTo(scr);
    }
    keepLayout();
    set({});
    W.wake();
  };
  const down = (ev: React.PointerEvent) => {
    if ((ev.target as Element).closest('.n-pal')) return;
    const d = g.current;
    if (d && ev.pointerId !== d.id) {
      d.two = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, d: Math.hypot(ev.clientX - d.px, ev.clientY - d.py) };
      d.e = { ...lay[d.k] };
      d.mode = 9;
      return;
    }
    if (d) return;
    const c = (ev.target as Element).closest('[data-c]'),
      n = c ? sel : hit(ev.clientX, ev.clientY);
    if (!n) {
      if (scr !== 'home') setSel(null);
      return;
    }
    ev.currentTarget.setPointerCapture(ev.pointerId);
    if (n !== sel) setSel(n);
    g.current = {
      id: ev.pointerId,
      k: n,
      mode: c ? 1 : 0,
      sx: ev.clientX,
      sy: ev.clientY,
      px: ev.clientX,
      py: ev.clientY,
      e: { ...lay[n] },
      moved: false,
    };
  };
  const move = (ev: React.PointerEvent) => {
    const d = g.current;
    if (!d) return;
    if (d.two) {
      if (ev.pointerId === d.two.id) {
        d.two.x = ev.clientX;
        d.two.y = ev.clientY;
      } else {
        d.px = ev.clientX;
        d.py = ev.clientY;
      }
      if (!d.moved) {
        keep();
        d.moved = true;
      }
      const r = clamp(Math.hypot(d.two.x - d.px, d.two.y - d.py) / Math.max(40, d.two.d), 0.3, 4);
      return upd(d.k, { w: d.e.w * r, h: d.e.h * r, fs: d.e.fs * r });
    }
    if (ev.pointerId !== d.id) return;
    d.px = ev.clientX;
    d.py = ev.clientY;
    const dx = ev.clientX - d.sx,
      dy = ev.clientY - d.sy;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      keep();
      d.moved = true;
    }
    const o = d.e;
    if (d.mode) {
      const cx = o.x * s.W,
        cy = o.y * s.H,
        w = (Math.abs(ev.clientX - cx) * 2) / k,
        h = (Math.abs(ev.clientY - cy) * 2) / k;
      if (d.k === 'puck') {
        const w1 = Math.max(w, h) * 0.92;
        return upd('puck', { w: w1 });
      }
      if (o.look === 0) {
        const r = clamp(Math.max(w / o.w, h / o.h), 0.3, 4);
        return upd(d.k, { w: o.w * r, h: o.h * r, fs: o.fs * r });
      }
      return upd(d.k, { w, h });
    }
    let x = o.x * s.W + dx,
      y = o.y * s.H + dy;
    const oth = Object.keys(lay)
        .filter((n) => n !== d.k && lay[n].on)
        .map((n) => box(lay[n])),
      gx = near(x, [s.W / 2, ...oth.map((q) => q.x)]),
      gy = near(y, [s.H / 2, ...oth.map((q) => q.y)]);
    if (gx !== null) x = gx;
    if (gy !== null) y = gy;
    setGuide({ x: gx, y: gy });
    upd(d.k, { x: x / s.W, y: y / s.H });
  };
  const up = (ev: React.PointerEvent) => {
    const d = g.current;
    if (!d || (ev.pointerId !== d.id && ev.pointerId !== d.two?.id)) return;
    g.current = null;
    setGuide({ x: null, y: null });
  };
  const back = () => {
    const j = hist.pop();
    if (!j) return;
    const v = JSON.parse(j);
    S.lay = link(v.lay);
    Object.assign(S.look, v.look);
    W.paint();
    keepLayout();
    set({});
    moveTo(scr);
  };
  const look = (p: Partial<Look>) => {
    Object.assign(S.look, p);
    W.paint();
    keepLayout();
    set({});
  };
  const copy = async () => {
    const t = JSON.stringify({ lay: S.lay, look: S.look }, (_, v) => (typeof v === 'number' ? +v.toFixed(3) : v));
    let ok = false;
    try {
      await navigator.clipboard.writeText(t);
      ok = true;
    } catch {
      const a = document.createElement('textarea');
      a.value = t;
      a.style.cssText = 'position:fixed;opacity:0;font-size:16px';
      document.body.append(a);
      a.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        /* 使えない端末 */
      }
      a.remove();
    }
    toast(ok ? 'コピーしました。チャットに貼ると伝わります' : 'コピーできませんでした');
  };
  const b = e && box(e);
  return (
    <div className="n-edit" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {Object.keys(lay)
        .filter((n) => n !== sel)
        .map((n) => {
          const o = box(lay[n]);
          return (
            <i
              key={n}
              className="n-ghost"
              style={{ left: o.x, top: o.y, width: o.w + 8, height: o.h + 8, borderRadius: (lay[n].r * Math.min(o.w, o.h)) / 2 + 4 }}
            />
          );
        })}
      {guide.x !== null && <i className="n-gx" style={{ left: guide.x }} />}
      {guide.y !== null && <i className="n-gy" style={{ top: guide.y }} />}
      {b && (
        <div className="n-frame" style={{ left: b.x, top: b.y, width: b.w + 12, height: b.h + 12 }}>
          {[0, 1, 2, 3].map((i) => (
            <i key={i} data-c={i} className={`n-c n-c${i}`} />
          ))}
        </div>
      )}
      <div className={`n-pal ${low ? 'n-top' : ''}`} onPointerDown={(ev) => ev.stopPropagation()}>
        <div className="n-ptop">
          <div className="n-chips">
            {SCRS.map(([id, n]) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === scr}
                onClick={() => {
                  set({ edit: id });
                  moveTo(id);
                }}
                ref={(x) => {
                  if (x && id === scr)
                    x.parentElement!.scrollTo({
                      left: x.offsetLeft - x.parentElement!.offsetLeft - (x.parentElement!.offsetWidth - x.offsetWidth) / 2,
                    });
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <button type="button" className="n-ib" aria-label="ひとつ戻す" disabled={!hist.length} onClick={back}>
            <Icon i={ArrowTurnBackwardIcon} s={22} w={2.1} />
          </button>
          <button type="button" className="n-btn" onClick={endEdit}>
            完了
          </button>
        </div>
        {e && sel ? (
          <Sel
            n={sel}
            name={nameOf(scr, sel)}
            e={e}
            upd={(p) => upd(sel, p)}
            reset={() => {
              keep();
              upd(sel, LAY0()[scr][sel]);
            }}
            close={scr === 'home' ? undefined : () => setSel(null)}
            key={scr + sel}
          />
        ) : (
          <div className="n-pbody">
            <div className="n-tabs">
              {['部品', '色', 'ガラス', '動き', '保存'].map((n, i) => (
                <button key={n} type="button" aria-pressed={tab === i} onClick={() => setTab(i)}>
                  {n}
                </button>
              ))}
            </div>
            {tab === 0 && (
              <>
                <div className="n-parts">
                  {['day', 'time', 'rest', 'sub', 'mat', 'puck']
                    .filter((n) => lay[n])
                    .map((n) => (
                      <button key={n} type="button" onClick={() => setSel(n)} className={lay[n].on ? '' : 'n-off'}>
                        {nameOf(scr, n)}
                      </button>
                    ))}
                </div>
                <p className="n-note">画面の部品は、直接つかんでも動かせます</p>
              </>
            )}
            {tab === 1 && (
              <>
                <Hue v={s.look.hue} set={(hue) => look({ hue })} />
                <Row n="濃さ" v={Math.round(s.look.sat * 100)} set={(v) => look({ sat: v / 100 })} max={200} />
              </>
            )}
            {tab === 2 && (
              <>
                <Row n="くもり" v={Math.round(s.look.frost * 50)} set={(v) => look({ frost: v / 50 })} />
                <Row n="ふちの曲がり" v={Math.round(s.look.bend * 50)} set={(v) => look({ bend: v / 50 })} />
                <Row n="奥のぼけ" v={Math.round(s.look.blur * 50)} set={(v) => look({ blur: v / 50 })} />
              </>
            )}
            {tab === 3 && (
              <>
                <Row
                  n="スロー"
                  v={Math.round(s.look.slow * 100)}
                  set={(v) => look({ slow: v / 100 })}
                  max={250}
                  step={5}
                  big={50}
                  fmt={(v) => (v ? `${(v / 100).toFixed(2)}秒` : 'なし')}
                />
                <Row n="線の濃さ" v={Math.round(s.look.lines * 50)} set={(v) => look({ lines: v / 50 })} />
                {calm && (
                  <div className="n-prow">
                    <span>動き</span>
                    <div className="n-opts">
                      {['止める', '動かす'].map((n, i) => (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={still === !i}
                          onClick={() => {
                            setStill(!i);
                            set({});
                            W.wake();
                          }}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
            {tab === 4 && (
              <div className="n-prow n-save">
                <button type="button" className="n-btn n-sub" onClick={copy}>
                  <Icon i={Copy01Icon} s={20} />
                  設定をコピー
                </button>
                <button
                  type="button"
                  className="n-btn n-sub"
                  onClick={() => {
                    keep();
                    S.lay = LAY0();
                    Object.assign(S.look, LOOK0);
                    W.paint();
                    keepLayout();
                    set({});
                    moveTo(scr);
                    toast('はじめの形に戻しました', { label: '取り消す', run: back });
                  }}
                >
                  全部もとに戻す
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
const LK = ['文字だけ', 'ガラス', '塗り'],
  SH = ['角丸', '葉', '六角'];
function Sel({
  n,
  name,
  e,
  upd,
  reset,
  close,
}: {
  n: string;
  name: string;
  e: El;
  upd: (p: Partial<El>) => void;
  reset: () => void;
  close?: () => void;
}) {
  const L = LIM[n],
    pk = n === 'puck';
  return (
    <div className="n-pbody">
      <div className="n-prow n-head">
        {close && (
          <button type="button" className="n-lnk" onClick={close}>
            全体
          </button>
        )}
        <b>{name}</b>
        {!pk && (
          <button
            type="button"
            className="n-ib"
            aria-pressed={e.on}
            aria-label={e.on ? '隠す' : '出す'}
            onClick={() => {
              keep();
              upd({ on: !e.on });
            }}
          >
            <Icon i={e.on ? ViewIcon : ViewOffSlashIcon} s={22} />
          </button>
        )}
        <button type="button" className="n-lnk" onClick={reset}>
          もとに戻す
        </button>
      </div>
      {pk ? (
        <Row n="大きさ" v={Math.round(e.w)} set={(w) => upd({ w })} min={L[0]} max={L[1]} />
      ) : (
        <Row n="文字" v={Math.round(e.fs)} set={(fs) => upd({ fs })} min={L[4]} max={L[5]} />
      )}
      <Row n="丸み" v={Math.round(e.r * 100)} set={(v) => upd({ r: v / 100 })} />
      {!pk && (
        <div className="n-prow n-glyphs">
          {LK.map((t, i) => (
            <button
              key={t}
              type="button"
              className={`n-gl n-lk${i}`}
              aria-pressed={e.look === i}
              aria-label={t}
              onClick={() => {
                keep();
                upd({ look: i });
              }}
            >
              <i>{i ? '' : 'あ'}</i>
            </button>
          ))}
          <span className="n-bar1" />
          {SH.map((t, i) => (
            <button
              key={t}
              type="button"
              className={`n-gl n-sh${i}`}
              aria-pressed={e.shape === i}
              aria-label={t}
              disabled={!e.look}
              onClick={() => {
                keep();
                upd({ shape: i });
              }}
            >
              <i />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
/** 目盛りのスライダー（時間えらびと同じ形） */
const Row = ({
  n,
  v,
  set: f,
  min = 0,
  max = 100,
  step = 1,
  big = 10,
  fmt = (v) => String(v),
}: {
  n: string;
  v: number;
  set: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  big?: number;
  fmt?: (v: number) => string;
}) => (
  <div className="n-prow">
    <span>{n}</span>
    <div className="n-sl" onPointerDownCapture={keep}>
      <Ruler v={v} set={f} min={min} max={max} step={step} big={big} ppm={step > 1 ? 1.5 : 6} fmt={fmt} label={n} fs={17} h={44} force />
    </div>
  </div>
);
function Hue({ v, set: f }: { v: number; set: (v: number) => void }) {
  const r = useRef<HTMLDivElement>(null),
    go = (x: number) => {
      const b = r.current!.getBoundingClientRect();
      f(Math.round(clamp((x - b.left - 14) / (b.width - 28)) * 360) % 360);
    };
  return (
    <div className="n-prow">
      <span>色あい</span>
      <div
        ref={r}
        className="n-hue"
        role="slider"
        tabIndex={0}
        aria-label="色あい"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={v}
        onPointerDown={(e) => {
          keep();
          e.currentTarget.setPointerCapture(e.pointerId);
          go(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) go(e.clientX);
        }}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
          if (d) {
            e.preventDefault();
            f((v + d + 360) % 360);
          }
        }}
      >
        <i style={{ left: `calc(14px + (100% - 28px) * ${v / 360})` }} />
      </div>
    </div>
  );
}
