// 新デザインの時計まわり。階層は2つだけ：最初（玉だけ）⇄ その先（タイマー・ストップウォッチ・ポモドーロ・手入力）。
// 引いて離すと、引いた逆へ飛ぶ。上へ飛ぶ＝進む（始める）、下へ飛ぶ＝1つ戻る（計測中なら終わって記録）。始めるときは、その場で切り替わるだけで動かない。
// 手入力だけは、引いて離しても記録しない（押したときだけ）。
// 計測の中身は、旧デザインと同じ src/run.ts・src/engine.ts（ここは画面だけ）。ラップと終了条件は使わない（2026-12-24、ユーザーの指示）

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown01Icon,
  ArrowUp02Icon,
  Cancel01Icon,
  Home01Icon,
  PauseIcon,
  PencilEdit01Icon,
  PlayIcon,
  PlusSignIcon,
  RepeatIcon,
  StopWatchIcon,
  Tick02Icon,
  Timer02Icon,
} from '@hugeicons/core-free-icons';
import { unlockAudio } from '../audio';
import { openedByDefault, switchDesign, switchIcon } from '../design';
import { cycleView, elapsed, isRunning, manualSession, materialAt, newRun, overlapping, timerRemaining, totalElapsed, type Run } from '../engine';
import { SESSIONS_CHANGE, openManual } from '../pages/manual';
import { openMaterialEdit, recentMaterials, setCurrentMaterial } from '../pages/material';
import { currentRun, finishRun, setRunMaterial, startRun, toggleRun } from '../run';
import { ui } from '../sfx';
import { addSession, currentMaterialId, getSessions, removeSession, saveSettings, settings } from '../store';
import { studyDayStart } from '../summary';
import { HOUR, MIN, SEC, fmtElapsed, fmtHM, fmtRemain, pad2 } from '../time';
import { haptic } from '../ui/haptic';
import { pickDrums, type DrumColumn } from '../ui/sheet';
import { toast } from '../ui/toast';
import { onAwakeBlocked, retryAwake } from '../wakelock';
import { MODES, clk, clockOf, fmtMin, genres, inGenre, matOf, pinned, untilText, weekByMat, type Mat } from './data';
import { closeMenu, closePage, openMenu, openPage, pageBack } from './menu';
import { angleOf, type V } from './sling';
import { S, SITE, W, Z, at, redraw, set, unit, useS, type El, type Scr } from './store';
import { Icon, Item, Layer, Ruler, rad } from './ui';
import { clamp, lerp, smooth, still } from './world';

const up: V = { x: 0, y: -1 },
  down: V = { x: 0, y: 1 };
export const scrOf = (m: number): Scr => (m === 2 ? 'pomo' : m === 3 ? 'man' : 'set');
/** 離した方向 → 行き先。上＝ストップウォッチ、左上＝タイマー、右上＝ポモドーロ、左＝手入力（過去）。下は行き先なし */
export const modeOf = (u: V) => {
  const a = (angleOf(u) * 180) / Math.PI;
  return Math.abs(a) <= 24 ? 1 : a > 24 && a <= 125 ? 2 : a < -24 && a >= -71 ? 0 : a < -71 && a >= -135 ? 3 : -1;
};
const AIMS = [
  { a: -47, i: Timer02Icon },
  { a: 0, i: StopWatchIcon },
  { a: 47, i: RepeatIcon },
  { a: -94, i: PencilEdit01Icon },
];
const TH = [-43.6, 0, 43.6, -88];
/** いまの計測は、どの行き先のものか */
export const modeOfRun = (r: Readonly<Run>): number => (r.mode === 'stopwatch' ? 1 : r.mode === 'pomoCycle' ? 2 : 0);
/** 0 になって止まったタイマー（あとは記録して終わるだけ） */
const isOver = (r: Readonly<Run> | null): boolean => !!r && r.mode === 'timer' && !r.overrun && elapsed(r, Date.now()) >= r.durationMs;

let sizeTo = 64;
const morph = (e: El) => {
  sizeTo = e.w * unit();
  Z.r = e.r;
};
function startMode(mode: number) {
  const now = Date.now(),
    material = currentMaterialId() ?? undefined;
  unlockAudio();
  ui('start');
  if (mode === 1) startRun(newRun('stopwatch', now, { noLap: true, material }));
  else if (mode === 2) startRun(newRun('pomoCycle', now, { workMs: settings.workMs, breakMs: settings.breakMs, material }));
  else startRun(newRun('timer', now, { noLap: true, durationMs: settings.timerMs, overrun: settings.overrun, material }));
}
/** 最初の画面から、行き先へ飛ぶ。ストップウォッチは、離した瞬間から計りはじめる */
export function travel(mode: number, u: V, p: number, slowK = 1) {
  const th = (TH[mode] * Math.PI) / 180,
    x = Math.sin(th) * 0.55 + u.x * 0.45,
    y = -Math.cos(th) * 0.55 + u.y * 0.45,
    q = Math.hypot(x, y) || 1,
    e = S.lay.set.puck;
  set({ mode, phase: 'fly', hud: mode === 1 });
  if (mode === 1) startMode(1);
  morph(e);
  Z.fly(
    { x: x / q, y: y / q },
    p,
    SITE.m[mode],
    at(e),
    () => {
      W.linesTo = mode === 1 ? 0 : 0.5;
      W.revealTo = 1200;
      set({ phase: mode === 1 ? 'run' : 'set', hud: false });
      if (mode === 1 && !currentRun()) home();
    },
    () => set({ hud: true }),
    slowK,
  );
}
/** その場で始める（カメラは動かない） */
function begin() {
  if (S.mode === 3) return saveMan();
  if (S.mode === 0 && settings.timerMs < SEC) return toast('時間を設定してください');
  set({ phase: 'run' });
  startMode(S.mode);
  W.wave(W.well.x, W.well.y, 0.8, 1500);
  W.flash = 0.4;
  W.linesTo = 0;
}
/** 1つ戻る（最初の画面へ）。統計から来ていたら統計へ */
export function home() {
  const e = S.lay.home.puck,
    ret = S.ret;
  morph(e);
  set({ phase: 'fly', hud: false, pick: false });
  Z.back(
    SITE.home,
    at(e),
    () => {
      W.linesTo = 0;
      W.revealTo = 40;
      set({ phase: 'home', ret: null });
      if (currentRun()) follow();
      else if (ret) openPage(ret);
    },
    down,
  );
}
/** 計測の画面へ（開き直した・「つづける」を押した・旧デザインで計っていた） */
function resumeScreen(jump: boolean) {
  const r = currentRun();
  if (!r) return;
  const e = S.lay.set.puck,
    mode = modeOfRun(r);
  morph(e);
  const land = () => {
    W.linesTo = 0;
    W.revealTo = 1200;
    set({ phase: 'run', hud: false });
    if (!currentRun()) home();
  };
  if (jump) {
    set({ mode, hud: false });
    Z.home(SITE.m[mode], at(e));
    Z.size = e.w * unit();
    return land();
  }
  set({ mode, phase: 'fly', hud: true });
  Z.fly(up, 0.1, SITE.m[mode], at(e), land, undefined, 0);
}
/** 計測が始まった・終わったのに合わせて、画面を動かす（音や自動の終わりは src/run.ts が決める） */
export function follow(jump = false) {
  const r = currentRun();
  if (!r) {
    if (S.phase === 'run') home();
    return redraw();
  }
  if (S.phase === 'run' || S.phase === 'fly' || S.edit) return redraw();
  if (jump) return resumeScreen(true);
  if (S.phase === 'menu') return closeMenu(() => follow());
  if (S.phase === 'page') {
    closePage();
    window.setTimeout(() => follow(), still ? 0 : 200);
    return;
  }
  resumeScreen(false);
}

// ---- 手入力 ----
const midnight = (day = 0) => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day).getTime();
  },
  nowMin = () => Math.floor((Date.now() - midnight()) / MIN),
  manEnd = () => S.man.end ?? nowMin();
const manSpan = (): [number, number] => {
  const end = midnight(S.man.day) + manEnd() * MIN;
  return [end - S.man.len * MIN, end];
};
const manHit = () => overlapping(getSessions(), ...manSpan()).length > 0;
const told = () => document.dispatchEvent(new CustomEvent(SESSIONS_CHANGE));
function saveMan() {
  const [start, end] = manSpan(),
    len = S.man.len;
  if (len < 1) return toast('長さを選んでください');
  if (end > Date.now() + MIN) return toast('まだ来ていない時間です');
  const s = manualSession(start, len * MIN, currentMaterialId());
  addSession(s);
  told();
  S.man = { day: 0, len, end: null };
  home();
  toast(`${matOf(s.material).name} ${fmtHM(s.studyMs)}を記録しました`, {
    label: '取り消す',
    run: () => {
      removeSession(s.id);
      told();
      toast('記録を取り消しました');
    },
  });
}
/** 手入力を開く。day は統計で選んでいた日の始まり（なければ今日） */
export function openMan(ts?: number) {
  const back = ts === undefined ? 0 : Math.round((midnight() - new Date(ts).setHours(0, 0, 0, 0)) / (24 * HOUR));
  S.man = { day: -clamp(back, 0, 13), len: S.man.len, end: back > 0 ? 21 * 60 : null };
  const ret = S.page;
  closePage();
  S.ret = ret;
  window.setTimeout(() => travel(3, { x: -1, y: 0 }, 0.2, 0), still ? 0 : 190);
}

const release = (u: V, p: number) => {
  if (S.phase === 'home') {
    const m = modeOf(u);
    if (m >= 0) travel(m, u, p);
  } else if (S.phase === 'set') {
    if (u.y > 0.25) home();
    else if (S.mode !== 3) begin(); // 手入力は、押したときだけ記録する（2026-12-25、ユーザーの指示）
  } else if (S.phase === 'run') finishRun();
  else if (S.phase === 'page') {
    if (u.y > 0) pageBack();
  }
};
export function tapPuck() {
  if (S.edit) return;
  if (S.pick) return set({ pick: false });
  if (S.phase === 'home') return openMenu();
  if (S.phase === 'menu') return closeMenu();
  if (S.phase === 'page') return closePage();
  if (S.phase === 'set') return begin();
  if (S.phase === 'run' && currentRun()) {
    if (isOver(currentRun())) return finishRun();
    toggleRun();
    W.wave(W.well.x, W.well.y, 0.35, 700);
    ui('tap');
  }
}
export function bindPuck() {
  Z.onTap = tapPuck;
  Z.onFire = release;
  Z.onArm = () => {
    if (S.phase === 'set' && S.mode === 3 && Z.dir.y > -0.25) return; // 手入力：離しても何も起きない向き
    haptic();
  };
  Z.onGrip = (on) => {
    if (S.phase === 'home') {
      W.linesTo = on ? 1 : 0;
      W.revealTo = on ? 150 : 40;
    }
    W.wake();
  };
}

/** 引いているあいだの行き先。最初の画面では4つ、その先では「下＝戻る」がいつも玉の下に見えている */
export function Aim() {
  const s = useS(),
    r = useRef<(HTMLElement | null)[]>([]);
  useLayoutEffect(() => {
    Z.onAim = (p, u, held) => {
      const k = unit(),
        hm = S.phase === 'home',
        fly = !!Z.f,
        q = W.toScreen(W.well.x, W.well.y),
        sel = p > 0.15 ? modeOf(u) : -1;
      if (hm && Z.grip) W.revealTo = 150 + Z.pulled * 2.6;
      const kk = Z.grip && !fly ? clamp(Math.max(held > 0.75 ? (held - 0.75) * 1.7 : 0, p)) : 0;
      AIMS.forEach((A, i) => {
        const e = r.current[i];
        if (!e) return;
        const a = (A.a * Math.PI) / 180,
          on = sel === i,
          R = (112 + kk * 30) * k,
          o = hm ? kk * (on ? 1 : 0.78) : 0,
          x = q.x + Math.sin(a) * R,
          y = q.y - Math.cos(a) * R,
          n = fly ? parseFloat(e.style.opacity || '0') * 0.72 : o;
        e.style.opacity = n < 0.01 ? '0' : n.toFixed(3);
        e.style.transform = `translate(${clamp(x, 46, S.W - 52).toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${on && p >= 1 ? 1.12 : 1})`;
        e.classList.toggle('n-on', on && p >= 0.6);
        const st = W.sites[(i + 1) % 4],
          c = W.toScreen(0, 0);
        if (i < 3) {
          st[0] = x - c.x;
          st[1] = y - c.y;
          st[2] = 54;
          st[3] += ((hm && !fly ? kk * (on ? 1.35 : 0.35) : 0) - st[3]) * 0.3;
          if (st[3] < 0.003) st[3] = 0;
        }
      });
      const lo = r.current[4],
        hi = r.current[5],
        pull = Z.grip && Z.canPull && !hm ? p : 0,
        dn = u.y > 0.25 || S.phase === 'run'; // その先の画面：下の札（戻る・終わる）と、上の札（始める）
      if (lo) {
        lo.style.transform = `translate(-50%,0) translateY(${(pull && dn ? pull * 10 : 0).toFixed(1)}px) scale(${pull >= 1 && dn ? 1.14 : 1})`;
        lo.classList.toggle('n-on', pull >= 0.6 && dn);
      }
      if (hi) {
        hi.style.opacity = (pull && !dn && S.phase === 'set' && S.mode !== 3 ? pull : 0).toFixed(2);
        hi.classList.toggle('n-on', pull >= 0.6);
      }
    };
  }, []);
  const e = s.lay.set.puck,
    k = unit(),
    on = !s.edit && !s.pick && !s.hud && (s.phase === 'set' || s.phase === 'run'),
    run = s.phase === 'run',
    y = e.y * s.H,
    rr = (e.w * k) / 2 + 7;
  return (
    <>
      <div className="n-aims" aria-hidden="true">
        {AIMS.map((q, i) => (
          <div
            key={i}
            ref={(x) => {
              r.current[i] = x;
            }}
            style={{ opacity: 0 }}
          >
            <Icon i={q.i} s={24} />
            <span>{MODES[i]}</span>
          </div>
        ))}
        <div
          className="n-hi"
          ref={(x) => {
            r.current[5] = x;
          }}
          style={{ opacity: 0, left: e.x * s.W, top: y - rr - 40 }}
        >
          <span>離すとスタート</span>
        </div>
      </div>
      <button
        type="button"
        className={`n-low${on ? ' n-show' : ''}`}
        style={{ left: e.x * s.W, top: y + rr + 12 }}
        ref={(x) => {
          r.current[4] = x;
        }}
        tabIndex={on ? 0 : -1}
        aria-hidden={!on}
        onClick={() => {
          if (Z.f) return;
          if (S.phase === 'set') home();
          else if (S.phase === 'run') finishRun();
        }}
      >
        <Icon i={ArrowDown01Icon} s={18} w={2.4} />
        <span>{run ? '終わる' : s.ret === 'stats' ? '統計へ戻る' : '最初へ戻る'}</span>
      </button>
    </>
  );
}

/** いまどこにいるか：上に、最初の画面から見た位置の小さな地図と名前 */
const PT = [
  [8, 9],
  [17, 5],
  [26, 9],
  [5, 18],
];
export function Where() {
  const s = useS(),
    r = currentRun(),
    ed = s.edit && s.edit !== 'home' ? ({ set: 0, pomo: 2, man: 3, run: 1 } as Record<string, number>)[s.edit] : -1,
    on = !s.pick && (ed >= 0 || (!s.edit && (s.phase === 'set' || s.phase === 'run' || (s.phase === 'fly' && s.hud)))),
    m = ed >= 0 ? ed : r ? modeOfRun(r) : s.mode,
    last = useRef(0);
  if (on) last.current = m;
  const c = last.current,
    man = on && !s.edit && s.phase === 'set' && s.mode === 3;
  return (
    <>
      <div className={`n-where${on ? ' n-show' : ''}`} aria-hidden={!on}>
        <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
          <path d={`M17 23L${PT[c][0]} ${PT[c][1]}`} />
          {PT.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i === c ? 4.2 : 2} className={i === c ? 'n-me' : ''} />
          ))}
          <circle cx="17" cy="25" r="3.4" className="n-hm" />
        </svg>
        <b>{MODES[c]}</b>
      </div>
      {man && (
        <button
          type="button"
          className="n-more"
          onClick={() => openManual(s.man.day ? studyDayStart(midnight(s.man.day) + 12 * HOUR, settings.dayBoundaryMin) : undefined)}
        >
          くわしく
        </button>
      )}
    </>
  );
}

/** 玉（見た目は React Bits の Sling Button） */
export function Puck() {
  const s = useS(),
    run = currentRun(),
    ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const q = <T extends Element>(x: string) => document.querySelector<T>('#neo ' + x) ?? undefined;
    Z.el = {
      pad: ref.current!,
      icon: q('.n-pk-icon'),
      well: q('.n-pk-well'),
      well2: q('.n-pk-well2'),
      band: q('.n-pk-band'),
      hot: q('.n-pk-hot'),
      arc: q('.n-pk-arc'),
      guide: q('.n-pk-guide'),
    };
    Z.paint();
  }, []);
  const over = isOver(run),
    paused = !!run && !isRunning(run),
    man = s.phase === 'set' && s.mode === 3,
    icon =
      s.pick || man
        ? Tick02Icon
        : s.phase === 'menu'
          ? Cancel01Icon
          : s.phase === 'page'
            ? Home01Icon
            : s.phase === 'set'
              ? PlayIcon
              : s.phase === 'run'
                ? over
                  ? Tick02Icon
                  : paused
                    ? PlayIcon
                    : PauseIcon
                : ArrowUp02Icon;
  const name = s.pick
    ? '閉じる'
    : man
      ? '記録する'
      : s.phase === 'menu'
        ? 'メニューを閉じる'
        : s.phase === 'page'
          ? '最初の画面へ'
          : s.phase === 'set'
            ? 'スタート'
            : s.phase === 'run'
              ? over
                ? '記録して終わる'
                : paused
                  ? '再開'
                  : '一時停止'
              : '押すとメニュー、引いて離すと計測';
  const keys = (e: React.KeyboardEvent) => {
    const u = ({ ArrowLeft: { x: -0.7, y: -0.7 }, ArrowUp: up, ArrowRight: { x: 0.7, y: -0.7 }, ArrowDown: down } as Record<string, V>)[e.key];
    if (u && S.phase !== 'menu' && S.phase !== 'fly') {
      e.preventDefault();
      release(u, 0.5);
    }
    if (e.key === 'Escape') {
      if (S.pick) set({ pick: false });
      else if (S.phase === 'menu') closeMenu();
      else if (S.phase === 'page') closePage();
    }
  };
  return (
    <>
      <svg className="n-pk" aria-hidden="true">
        <g className="n-pk-guide">
          {[1, 0.72, 0.46, 0.24].map((a, i) => (
            <circle key={i} cx={i * 11.5} r={2.3} opacity={a} />
          ))}
        </g>
        <path className="n-pk-band" />
        <path className="n-pk-hot" />
        <defs>
          <radialGradient id="n-wg">
            <stop offset="0" stopColor="var(--n-bg)" />
            <stop offset=".72" stopColor="color-mix(in srgb,var(--n-bg) 45%,var(--n-well))" />
            <stop offset="1" stopColor="var(--n-well)" />
          </radialGradient>
        </defs>
        <rect className="n-pk-well" />
        <rect className="n-pk-well2" />
        <rect className="n-pk-arc" pathLength={1} strokeDasharray="0 1" />
      </svg>
      <button
        ref={ref}
        type="button"
        className="n-pad"
        data-sfx="none"
        aria-label={name}
        onPointerDown={(e) => {
          if (S.edit) return;
          Z.canPull = !S.pick && S.phase !== 'menu';
          Z.spin = S.phase === 'home';
          Z.down(e.nativeEvent, e.currentTarget);
        }}
        onPointerMove={(e) => Z.move(e.nativeEvent)}
        onPointerUp={(e) => Z.up(e.nativeEvent)}
        onPointerCancel={(e) => Z.up(e.nativeEvent, true)}
        onLostPointerCapture={(e) => Z.up(e.nativeEvent, true)}
        onKeyDown={keys}
        onClick={(e) => {
          if (e.detail === 0 && !S.edit) Z.tap();
        }}
      >
        <span className="n-pk-icon">
          <Icon key={name} i={icon} s={62} w={2.2} />
        </span>
      </button>
    </>
  );
}

/** 教材の色（画像があれば画像） */
export const Dot = ({ m }: { m: Mat }) =>
  m.img ? (
    <img className="n-mimg" src={m.img} alt="" draggable={false} />
  ) : (
    <i className={`n-dot${m.id ? '' : ' n-none'}`} style={m.id ? { background: m.c } : undefined} />
  );
/** いま出す教材：計測中はその計測の（ポモドーロは今のセットの）、そうでなければ選んでいるもの */
const shownMat = (): Mat => {
  const r = currentRun();
  if (!r) return matOf(currentMaterialId());
  if (r.mode !== 'pomoCycle') return matOf(r.material);
  const v = cycleView(r, Date.now());
  return matOf(materialAt(r, v.phase === 'work' ? v.set : v.set + 1));
};
const MatChip = ({ scr }: { scr: Scr }) => {
  const s = useS(),
    m = shownMat();
  return (
    <Item
      scr={scr}
      id="mat"
      ly="base"
      n={1}
      gone={s.pick}
      className="n-mat n-hush"
      label={`教材：${m.name}。変える`}
      onClick={() => set({ pick: true })}
    >
      <Dot m={m} />
      <span>{m.name}</span>
      <Icon i={ArrowDown01Icon} s={18} w={2.2} />
    </Item>
  );
};
/** 設定と計測中で共通：教材と、下の小さい文字。始めても動かない */
export function Base() {
  const s = useS(),
    ed = s.edit && s.edit !== 'home',
    scr: Scr = ed ? s.edit! : currentRun() ? 'run' : scrOf(s.mode),
    show = !!ed || (!s.edit && (s.phase === 'set' || s.phase === 'run' || s.hud)),
    b = useRef<HTMLSpanElement>(null),
    sub = scr === 'set' || scr === 'run';
  useEffect(() => {
    if (!show || !sub) return;
    const f = () => {
      const t = subTx();
      if (b.current && b.current.textContent !== t) b.current.textContent = t;
    };
    f();
    const t = setInterval(f, 500);
    return () => clearInterval(t);
  });
  return (
    <Layer id="base" show={show}>
      {sub && (
        <Item scr={scr} id="sub" ly="base" n={0} gone={s.pick} className="n-subt n-hush">
          <span ref={b}>{subTx()}</span>
        </Item>
      )}
      <MatChip scr={scr} />
    </Layer>
  );
}

/** 目盛りのまん中を押したら、いまのアプリと同じドラムで細かく入れる。hours は選べるいちばん長い時間（なければ上限なし） */
async function drums(title: string, ms: number, cols: ('h' | 'm' | 's')[], done: (ms: number) => void, hours = Infinity) {
  const col: Record<string, DrumColumn> = {
    h: { min: 0, max: hours, value: Math.floor(ms / HOUR), unit: '時間' },
    m: cols.includes('h')
      ? { min: 0, max: 59, value: Math.floor((ms % HOUR) / MIN), unit: '分' }
      : { min: 0, max: 180, value: Math.floor(ms / MIN), unit: '分' },
    s: { min: 0, max: 59, value: Math.floor((ms % MIN) / SEC), unit: '秒', pad: true },
  };
  const r = await pickDrums(
    title,
    cols.map((c) => col[c]),
  );
  if (!r) return;
  const v = r.reduce((a, x, i) => a + x * { h: HOUR, m: MIN, s: SEC }[cols[i]], 0);
  if (v < SEC) return toast('1秒以上にしてください');
  done(v);
}
const DW = '日月火水木金土';
export function SetScreen() {
  const s = useS(),
    ed = s.edit && s.edit !== 'run' && s.edit !== 'home',
    sc = ed ? s.edit! : scrOf(s.mode),
    show = !!ed || (!s.edit && (s.phase === 'set' || (s.phase === 'fly' && s.hud && s.mode !== 1 && !currentRun()))),
    L = s.lay[sc],
    k = unit(),
    m = s.man,
    now = nowMin(),
    end = m.end ?? now;
  const man = (p: Partial<typeof m>) => set({ man: { ...m, ...p } }),
    save = (p: Partial<typeof settings>) => {
      saveSettings(p);
      redraw();
    };
  const T =
    sc === 'pomo'
      ? {
          v: settings.workMs / MIN,
          set: (v: number) => save({ workMs: v * MIN }),
          max: 120,
          label: '作業の時間',
          exact: () => void drums('作業の時間', settings.workMs, ['m', 's'], (v) => save({ workMs: v })),
        }
      : sc === 'man'
        ? {
            v: m.len,
            set: (v: number) => man({ len: v }),
            max: 720,
            label: '勉強した長さ',
            exact: () => void drums('勉強した長さ', m.len * MIN, ['h', 'm'], (v) => man({ len: Math.round(v / MIN) }), 15),
          }
        : {
            v: settings.timerMs / MIN,
            set: (v: number) => save({ timerMs: v * MIN }),
            max: Infinity, // 上限なし（2026-12-25、ユーザーの指示）
            label: 'タイマーの時間',
            exact: () => void drums('タイマーの時間', settings.timerMs, ['h', 'm', 's'], (v) => save({ timerMs: v })),
          };
  const clock = async () => {
      const r = await pickDrums('終わった時刻', [
        { min: 0, max: 23, value: Math.floor(end / 60), unit: '時' },
        { min: 0, max: 59, value: end % 60, unit: '分', pad: true },
      ]);
      if (r) man({ end: r[0] * 60 + r[1] });
    },
    rest = settings.breakMs / MIN;
  return (
    <Layer id="set" show={show} dim={s.pick} key={sc}>
      {sc === 'man' && (
        <Item scr="man" id="day" ly="set" n={0}>
          <div className="n-dr" role="group" aria-label="日付">
            {Array.from({ length: 14 }, (_, i) => {
              const d = new Date(midnight(-i));
              return (
                <button
                  key={i}
                  type="button"
                  disabled={!!s.edit}
                  aria-pressed={m.day === -i}
                  onClick={() => man({ day: -i, end: i ? (m.end ?? now) : m.end !== null && m.end > now ? null : m.end })}
                >
                  {i ? (
                    i === 1 ? (
                      '昨日'
                    ) : (
                      <>
                        {d.getMonth() + 1}/{d.getDate()}
                        <small>{DW[d.getDay()]}</small>
                      </>
                    )
                  ) : (
                    '今日'
                  )}
                </button>
              );
            })}
          </div>
        </Item>
      )}
      <Item scr={sc} id="time" ly="set" n={0}>
        <Ruler key={sc + s.edit} v={T.v} set={T.set} fmt={fmtMin} label={T.label} exact={T.exact} fs={L.time.fs * k} h={L.time.h * k} max={T.max} />
      </Item>
      {sc === 'pomo' && (
        <Item scr="pomo" id="rest" ly="set" n={1}>
          <Ruler
            key={'r' + s.edit}
            v={rest}
            set={(v) => save({ breakMs: v * MIN })}
            min={1}
            max={60}
            step={1}
            big={5}
            ppm={11}
            fmt={(v) => (v === rest ? `休憩 ${fmtMin(v)}` : `${v}分`)}
            label="休憩の時間"
            exact={() => void drums('休憩の時間', settings.breakMs, ['m', 's'], (v) => save({ breakMs: v }))}
            fs={L.rest.fs * k}
            h={L.rest.h * k}
          />
        </Item>
      )}
      {sc === 'man' && (
        <>
          <Item scr="man" id="rest" ly="set" n={1}>
            <Ruler
              key={'e' + s.edit + m.day}
              v={m.day ? end : Math.min(end, now)}
              set={(v) => man({ end: !m.day && v >= now - 2 ? null : v })}
              min={0}
              max={m.day ? 1439 : now}
              step={5}
              big={60}
              fmt={(v) => (m.end === null && !m.day && v >= now - 2 ? '今まで' : `${clk(v)}${v === end ? ' まで' : ''}`)}
              label="終わった時刻"
              exact={() => void clock()}
              fs={L.rest.fs * k}
              h={L.rest.h * k}
            />
          </Item>
          <Item scr="man" id="sub" ly="set" n={2} className="n-subt n-hush">
            <span className={manHit() ? 'n-warn' : ''}>
              {`${end < m.len ? '前の日 ' : ''}${clk(end - m.len)}〜${clk(end)}`}
              {manHit() ? '　ほかの記録と重なっています' : ''}
            </span>
          </Item>
        </>
      )}
    </Layer>
  );
}

// ---- 計測中 ----
const until = (ms: number) => untilText(ms, Date.now());
function face(): string {
  const r = currentRun(),
    now = Date.now();
  if (!r) return '25:00';
  if (r.mode === 'stopwatch') return fmtElapsed(totalElapsed(r, now));
  if (r.mode === 'timerUp') return fmtElapsed(elapsed(r, now));
  if (r.mode === 'pomoCycle') return fmtRemain(cycleView(r, now).phaseRemain);
  const rest = timerRemaining(r, now);
  return r.overrun && rest <= -SEC ? `-${fmtElapsed(-rest)}` : fmtRemain(Math.max(0, rest));
}
/** 玉のふちの細い線（ストップウォッチは1分で1周） */
function around(r: Readonly<Run>): number {
  const now = Date.now();
  if (r.mode === 'stopwatch') return (totalElapsed(r, now) / MIN) % 1;
  if (r.mode === 'pomoCycle') {
    const v = cycleView(r, now);
    return v.phaseElapsed / Math.max(1, v.phaseLen);
  }
  return Math.min(1, elapsed(r, now) / Math.max(1, r.durationMs));
}
function subTx(): string {
  const r = currentRun(),
    now = Date.now();
  if (!r) return until(settings.timerMs);
  if (isOver(r)) return '時間になりました';
  if (!isRunning(r)) return '一時停止中';
  if (r.mode === 'stopwatch') return `${clockOf(r.startedAt)} から`;
  if (r.mode === 'pomoCycle') {
    const v = cycleView(r, now);
    return v.phase === 'break' ? '休憩' : `${v.set}回目`;
  }
  const rest = r.durationMs - elapsed(r, now);
  return rest > 0 ? until(rest) : '時間になりました';
}
export function RunScreen() {
  const s = useS(),
    run = currentRun(),
    live = !!run && isRunning(run),
    show = s.edit === 'run' || (!s.edit && !!run && (s.phase === 'run' || s.hud)),
    t = useRef<HTMLSpanElement>(null),
    c = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // 数字は1秒に1回。飛んでいるあいだだけ、百分の一秒まで本当の速さで回す
    if (!run && s.edit !== 'run') return;
    let id = 0,
      raf = 0,
      over = isOver(run);
    const paint = () => {
      const r = currentRun(),
        f = face();
      if (t.current && t.current.textContent !== f) {
        t.current.textContent = f;
        t.current.parentElement!.dataset.len = String(f.length);
      }
      if (c.current) c.current.textContent = S.hud && r ? '.' + pad2(Math.floor(elapsed(r, Date.now()) / 10) % 100) : '';
      if (r && S.phase === 'run') {
        Z.arcTo = around(r);
        if (isOver(r) && !over) {
          over = true;
          W.flash = 0.7;
          W.wave(W.well.x, W.well.y, 0.9, 1500);
          redraw();
        }
      }
      W.wake();
    };
    const loop = () => {
      paint();
      const r = currentRun();
      if (S.hud) raf = requestAnimationFrame(loop);
      else id = window.setTimeout(loop, r && isRunning(r) ? Math.max(40, SEC - (elapsed(r, Date.now()) % SEC) + 8) : 500);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(id);
      Z.arcTo = 0;
    };
  }, [run, live, s.hud, s.phase, s.edit]);
  const f = face();
  return (
    <Layer id="run" show={show} dim={s.pick}>
      <Item scr="run" id="time" ly="run" n={0} className="n-digits n-hush">
        <span className="n-dg" data-len={f.length} role="timer">
          <span ref={t}>{f}</span>
          <span ref={c} className="n-cs" />
        </span>
      </Item>
    </Layer>
  );
}
/** 画面をつけたままにできなくなったとき（iPhone は、触るまでかけ直せない） */
export function Awake() {
  const s = useS(),
    [b, setB] = useState(false);
  useEffect(() => onAwakeBlocked(setB), []);
  return b && s.phase === 'run' && !s.pick ? (
    <button type="button" className="n-awake" onClick={() => retryAwake()}>
      画面が消えます・タップでつけたままに
    </button>
  ) : null;
}

/** 最初の画面の左上：旧デザインへ（文字なし。旧デザインの時計タブの左上にも、同じ絵のボタンがある） */
export function Swap() {
  const s = useS();
  return (
    <Layer id="home" show={s.edit ? s.edit === 'home' : s.phase === 'home'}>
      <Item scr="home" id="swap" ly="home" className="n-swapb" label="旧デザインに切り替える" onClick={() => switchDesign('old')}>
        <span dangerouslySetInnerHTML={SWAP} />
      </Item>
    </Layer>
  );
}
const SWAP = { __html: switchIcon('new', '1em') };

/** はじめて開いたときだけ、使い方を短く出す（1回でも押すか引いたら、もう出さない） */
const HINT = 'studytimer:neoHint';
export function Hint() {
  const s = useS(),
    // 'use' 使い方だけ・'moved' 前のデザインから変わった人（戻り方も）・'' もう出さない
    [on, setOn] = useState<'use' | 'moved' | ''>(() => {
      try {
        const v = localStorage.getItem(HINT);
        return v === '1' ? '' : v === 'moved' || (openedByDefault() && getSessions().length > 0) ? 'moved' : 'use';
      } catch {
        return '';
      }
    });
  useEffect(() => {
    const home = s.phase === 'home';
    if (!on || (home && on === 'use')) return;
    if (!home) setOn('');
    try {
      localStorage.setItem(HINT, home ? on : '1'); // さわらずに閉じた人には、次にまた戻り方を出す
    } catch {
      /* 覚えられなければ、次もまた出る */
    }
  }, [on, s.phase]);
  return on && s.phase === 'home' && !s.edit ? (
    <p className="n-hint" style={{ top: S.lay.home.puck.y * s.H + 74 * unit() }}>
      引いて離すと計測
      <br />
      押すとメニュー
      {on === 'moved' && (
        <>
          <br />
          左上のボタンで前のデザインに戻せます
        </>
      )}
    </p>
  ) : null;
}

/** 教材えらび：教材のボタンが、その場で広がって一覧になる（別の画面へは行かない） */
const K = { k: 0, to: 0 };
let box = { x: 0, y: 0, w: 0, h: 0 };
const place = () => {
  const k = unit(),
    e = S.lay.set.mat,
    p = S.lay.set.puck,
    w = Math.min(S.W - 28, 348),
    h = 322,
    low = p.y * S.H - (p.w / 2 + 7) * k - 10,
    y = clamp(Math.min(e.y * S.H - h / 2, low - h), S.st + 14, Math.max(S.st + 14, S.H - h - 12));
  return { x: clamp(e.x * S.W, w / 2 + 14, S.W - w / 2 - 14), y: y + h / 2, w, h, over: y + h > low + 12 && y < p.y * S.H + (p.w / 2) * k };
};
export function startPick() {
  K.k = K.to = 0;
  W.collect.add(() => {
    if (K.k <= 0) return [];
    const a = S.lay.set.mat,
      k = unit(),
      e = K.to ? 1 - (1 - K.k) ** 3 : K.k * K.k;
    return [
      {
        x: lerp(a.x * S.W, box.x, e),
        y: lerp(a.y * S.H, box.y, e),
        w: lerp(a.w * k, box.w, e) / 2,
        h: lerp(a.h * k, box.h, e) / 2,
        r: lerp(rad(a, k), 30, e),
        a: 1,
      },
    ];
  });
  W.ticks.add((dt) => {
    if (K.k === K.to) return false;
    K.k = still ? K.to : clamp(K.k + (K.to ? dt / 0.24 : -dt / 0.17));
    const el = document.querySelector<HTMLElement>('.n-pickp');
    if (el) {
      const a = smooth(0.35, 0.95, K.k);
      el.style.opacity = a.toFixed(3);
      el.style.transform = `translate(-50%,-50%) scale(${(0.94 + 0.06 * a).toFixed(3)})`;
    }
    return true;
  });
}
const NONE = matOf(null);
/** 「最近」：ピン留め → 最近使ったもの（いまの教材は必ず入れる） */
function recent(cur: Mat): Mat[] {
  const L = [...pinned(), ...recentMaterials(6).map((m) => matOf(m.id))].filter((m, i, a) => a.findIndex((x) => x.id === m.id) === i).slice(0, 7);
  return cur.id && !L.some((m) => m.id === cur.id) ? [cur, ...L] : L;
}
export function Pick() {
  const s = useS(),
    cur = shownMat(),
    [tab, setTab] = useState(''),
    [on, setOn] = useState(false);
  useLayoutEffect(() => {
    if (s.pick) {
      const p = place();
      box = p;
      K.to = 1;
      setTab('');
      setOn(true);
      W.softTo = 2.4;
      Z.fadeTo = p.over ? 0 : 1;
    } else {
      K.to = 0;
      Z.fadeTo = 1;
      if (S.phase === 'set' || S.phase === 'run') W.softTo = 0;
    }
    W.wake();
    if (!s.pick) {
      const t = setTimeout(() => setOn(false), still ? 0 : 200);
      return () => clearTimeout(t);
    }
  }, [s.pick]);
  if (!on) return null;
  const wk = weekByMat(),
    G = genres(),
    L = tab && G.includes(tab) ? inGenre(tab) : [...recent(cur), NONE];
  const pick = (id: string | null) => {
    if (currentRun()) setRunMaterial(id);
    setCurrentMaterial(id);
    setTimeout(() => set({ pick: false }), still ? 0 : 110);
  };
  return (
    <div
      className={`n-pick${s.pick ? ' n-on' : ''}`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) set({ pick: false });
      }}
    >
      <div className="n-pickp" role="dialog" aria-label="教材をえらぶ" style={{ left: box.x, top: box.y, width: box.w, height: box.h, opacity: 0 }}>
        {G.length > 0 && (
          <div className={`n-ptabs${G.length > 5 ? ' n-many' : ''}`} role="group" aria-label="ジャンル">
            {['', ...G].map((n) => (
              <button key={n} type="button" aria-pressed={tab === n} onClick={() => setTab(n)}>
                {n || '最近'}
              </button>
            ))}
          </div>
        )}
        <div className="n-plist">
          {L.map((m) => {
            const t = m.id ? (wk.get(m.id) ?? 0) : 0,
              me = m.id === cur.id;
            return (
              <button key={m.id ?? '-'} type="button" className="n-pr" aria-pressed={me} onClick={() => pick(m.id)}>
                <Dot m={m} />
                <span>{m.name}</span>
                <em>{t >= MIN ? `今週 ${fmtHM(t)}` : ''}</em>
                {me ? <Icon i={Tick02Icon} s={22} w={2.6} /> : <i className="n-sp" />}
              </button>
            );
          })}
          <button type="button" className="n-pr n-add" onClick={() => openMaterialEdit(null)}>
            <Icon i={PlusSignIcon} s={18} w={2.4} />
            <span>教材を足す</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** 毎フレーム：カメラと玉の大きさを、いまの画面に合わせる */
export function startClock() {
  sizeTo = S.lay.home.puck.w * unit();
  startPick();
  W.ticks.add((dt) => {
    let g = false;
    const goal =
      S.phase === 'fly'
        ? sizeTo
        : S.edit
          ? S.lay[S.edit].puck.w * unit()
          : S.phase === 'page'
            ? 50
            : S.phase === 'home' || S.phase === 'menu'
              ? S.lay.home.puck.w * unit()
              : S.lay.set.puck.w * unit();
    if (Math.abs(goal - Z.size) > 0.05) {
      const f = Z.f;
      Z.size += (goal - Z.size) * (1 - Math.exp(-dt * (f && !f.back ? (f.go ? 7 : 0) : 11)));
      g = true;
    } else Z.size = goal;
    if (!Z.f) {
      const c = W.cam,
        t = W.camFor(W.well.x, W.well.y, Z.rest.x, Z.rest.y),
        z = S.phase === 'menu' && !S.edit ? 0.96 : 1,
        e = still ? 1 : 1 - Math.exp(-dt * 13);
      if (Math.abs(t.x - c.x) + Math.abs(t.y - c.y) > 0.05 || Math.abs(z - c.z) > 0.0004 || c.r) {
        c.x += (t.x - c.x) * e;
        c.y += (t.y - c.y) * e;
        c.z += (z - c.z) * e;
        c.r = 0;
        g = true;
      } else {
        c.x = t.x;
        c.y = t.y;
        c.z = z;
      }
    }
    return g;
  });
}
