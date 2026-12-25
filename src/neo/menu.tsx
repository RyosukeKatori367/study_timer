// 玉を押したときのメニュー。開き方は「結晶」：六角の面が、玉のとなりへ次々に育つ（2026-12-25、ユーザーが 6番を選んだ）。
// 選んだ面が、そのまま画面いっぱいに広がってページになる。ページの出し入れもここ

import { useLayoutEffect, useRef } from 'react';
import { BookOpen01Icon, ChartNoAxesColumnIcon, PencilEdit02Icon, Target02Icon, UserCircleIcon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { claimableAchievements } from '../achievements';
import { api } from '../cloud/api';
import { loginStatus } from '../gumi';
import { unseenNews } from '../news';
import { groupAtTop } from '../pages/group';
import { presents } from '../presents';
import { claimableQuests } from '../quests';
import { ui } from '../sfx';
import type { OldView } from './bridge';
import { B, S, SITE, W, Z, set, useS, type PageId } from './store';
import { startEdit } from './edit';
import { Icon } from './ui';
import { clamp, lerp, smooth, spr, still, type Pane } from './world';

const ITEMS = [
  { id: 'stats', name: '統計', icon: ChartNoAxesColumnIcon },
  { id: 'group', name: 'グループ', icon: UserGroupIcon },
  { id: 'my', name: 'マイページ', icon: UserCircleIcon },
  { id: 'quest', name: 'クエスト', icon: Target02Icon },
  { id: 'mats', name: '教材', icon: BookOpen01Icon },
  { id: 'edit', name: '編集', icon: PencilEdit02Icon },
] as const;
/** しるし（受け取れるもの・新しいお知らせ） */
function badge(id: string): boolean {
  try {
    if (id === 'quest') return claimableQuests() > 0 || presents().length > 0 || !loginStatus().claimed;
    if (id === 'my') return unseenNews() > 0 || claimableAchievements().length > 0;
  } catch (e) {
    console.warn(e);
  }
  return false;
}

/** t 開いてからの秒数、dir 開く・閉じる、hot 押している面、pick 選んだ面、c 画面いっぱいまでの広がり */
export const M = {
  t: 0,
  dir: 0 as -1 | 0 | 1,
  hot: -1,
  pick: -1,
  c: 0,
  cTo: 0,
  done: null as null | (() => void),
  at: null as null | { x: number; y: number },
};
export const resetMenu = () => {
  Object.assign(M, { t: 0, dir: 0, hot: -1, pick: -1, c: 0, cTo: 0, done: null, at: null });
};
const DUR = 0.95,
  HEX = [90, 30, -30, -90, -150, 150];
export const menuRest = () => ({ x: S.W / 2, y: Math.round(S.H * 0.5) });
export const pageRest = () => ({ x: S.W / 2, y: S.H - 44 - Math.max(S.sb - 8, 0) });
const homeRest = () => {
  const e = S.lay.home.puck;
  return { x: Math.round(S.W * e.x), y: Math.round(S.H * e.y) };
};

export function openMenu() {
  M.t = still ? 9 : 0;
  M.dir = 1;
  M.hot = -1;
  M.pick = -1;
  M.c = 0;
  M.cTo = 0;
  Z.rest = menuRest();
  W.linesTo = 0.75;
  W.revealTo = Math.max(S.W, S.H) * 0.8;
  W.softTo = 1.6;
  set({ phase: 'menu' });
  W.wave(0, 0, 0.5, 1100);
  W.wake();
  ui('open');
}
export function closeMenu(then?: () => void) {
  if (M.dir < 0) return;
  M.dir = -1;
  M.t = Math.min(M.t, DUR);
  if (still) M.t = 0;
  M.done = then || null;
  W.linesTo = 0;
  W.softTo = 0;
  Z.rest = homeRest();
  W.wake();
}

// ---- ページの出し入れ ----
let muted = false;
/** 旧デザインの側にも、いま出している画面を知らせる（こちらから知らせたときは、onView を動かさない） */
function tell(v: OldView) {
  if (B.view() === v && v !== 'stats') return;
  muted = true;
  try {
    B.showView(v);
  } finally {
    muted = false;
  }
}
/** グループの一覧は、ログインしてプロフィールがある人だけ新しい画面（そうでなければ、いまのアプリの案内を出す） */
const canList = () => !!api.user() && !!api.cachedProfile()?.name;
function land(id: PageId, old: OldView | null = null, from: PageId | null = null) {
  if (id === 'group' && !canList()) {
    tell('group');
    id = 'old';
    old = 'group';
  }
  if (id === 'stats') tell('stats');
  set({ phase: 'page', page: id, old, from });
}
/** ページを開く（メニューを通さないとき。玉から広がる） */
export function openPage(id: PageId, old: OldView | null = null, from: PageId | null = null) {
  if (S.phase === 'page') return land(id, old, from);
  if (S.phase === 'menu') return closeMenu(() => openPage(id, old, from));
  M.pick = -1;
  M.dir = 0;
  M.t = 0;
  M.cTo = 1;
  W.softTo = 5;
  W.linesTo = 0.5;
  Z.rest = pageRest();
  M.done = () => land(id, old, from);
  if (M.c === 1) {
    // もう板が開ききっているとき（広がる動きの終わりを待っても来ない）
    M.done = null;
    land(id, old, from);
  }
  W.wake();
}
/** ページを閉じる：板が玉へ吸い込まれる */
export function closePage() {
  if (S.phase !== 'page') return;
  M.cTo = 0;
  M.dir = 0;
  M.t = 0;
  W.softTo = 0;
  W.linesTo = 0;
  Z.rest = homeRest();
  set({ phase: 'home', page: null, old: null, from: null });
  tell('main');
  W.wake();
}
/** 1つ戻る：中の画面 → もとのページ → 最初の画面 */
export function pageBack() {
  if (S.page === 'tags') return set({ page: 'my' });
  if (S.page !== 'old') return closePage();
  const b = document.querySelector<HTMLElement>('#neo .view.active :is(.sns-back,.view-back)');
  if (b?.getClientRects().length) return b.click();
  leaveOld();
}
function leaveOld() {
  const from = S.from;
  if (from) {
    land(from);
    if (from !== 'stats') tell('main');
  } else closePage();
}
/** いまのアプリの画面が切り替わった（あちらのボタン・お知らせなどから）。新デザインの枠の中に出す */
export function onView(v: OldView) {
  if (muted || S.edit || S.phase === 'run' || S.phase === 'set' || S.phase === 'fly') return;
  if (v === 'main') {
    if (S.page === 'old') leaveOld();
    else closePage();
    return;
  }
  if (v === 'stats') return openPage('stats');
  if (v === 'group' && canList() && groupAtTop()) return openPage('group');
  openPage('old', v, S.phase !== 'page' ? null : S.page === 'old' ? S.from : S.page);
}

/** 選んだ面が、画面いっぱいに広がる */
function choose(i: number) {
  if (M.pick >= 0 || M.dir < 0) return;
  M.pick = i;
  M.at = W.toScreen(SITE.home.x, SITE.home.y);
  M.cTo = 1;
  set({});
  const id = ITEMS[i].id;
  W.softTo = 5;
  W.linesTo = 0.5;
  if (id !== 'edit') Z.rest = pageRest();
  W.wake();
  M.done = () => {
    if (id === 'edit') {
      M.c = M.cTo = 0;
      M.pick = -1;
      M.dir = 0;
      M.t = 0;
      set({ phase: 'home' });
      startEdit('set');
    } else land(id);
  };
}

// ---- 結晶 ----
interface Face extends Pane {
  ls: number;
  la: number;
}
const center = () => {
  const p = M.pick >= 0 && M.at ? M.at : W.toScreen(SITE.home.x, SITE.home.y),
    U = Math.min(S.W, 430);
  return { x: p.x, y: p.y, R: Math.min(57, U * 0.148) };
};
/** i 番目の面。1つ前の面のとなりから生えて、くるっと収まる */
function face(i: number, t: number): Face {
  const c = center(),
    d = Math.sqrt(3) * c.R + 7,
    at = (k: number): [number, number] =>
      k < 0 ? [c.x, c.y] : [c.x + Math.cos((HEX[k] * Math.PI) / 180) * d, c.y - Math.sin((HEX[k] * Math.PI) / 180) * d],
    s = spr(t - 0.02 - i * 0.055, 12, 0.68),
    [ax, ay] = at(i - 1),
    [bx, by] = at(i);
  const k = still || M.dir < 0 ? 0 : smooth(1, 2, t); // 開ききったあとは、ほんの少しただよう
  return {
    kind: 1,
    x: lerp(ax, bx, s) + Math.sin(t * 1.1 + i * 1.7) * 1.5 * k,
    y: lerp(ay, by, s) + Math.cos(t * 0.9 + i * 2.3) * 2 * k,
    w: c.R * (0.35 + 0.65 * s),
    h: c.R,
    r: 9,
    rot: (1 - s) * 1.05,
    a: clamp(s * 5),
    ls: clamp(s, 0.2, 1.05),
    la: smooth(0.55, 0.95, s),
    hot: M.hot === i ? 0.9 : 0,
  };
}

export function Menu() {
  useS();
  const btn = useRef<(HTMLButtonElement | null)[]>([]),
    lab = useRef<(HTMLElement | null)[]>([]),
    root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const collect = () => {
      const o: Pane[] = [],
        k = M.c,
        open = M.dir !== 0 || M.t > 0,
        faces = open ? ITEMS.map((_, i) => face(i, M.t)) : [],
        c = center();
      if (open) {
        const fade = 1 - smooth(0, 0.45, k);
        o.push({ kind: 1, x: c.x, y: c.y, w: c.R * (0.7 + 0.3 * spr(M.t, 11, 0.7)), h: c.R, r: 9, a: clamp(M.t * 7) * 0.55 * fade });
        faces.forEach((p, i) => {
          if (i !== M.pick) o.push({ ...p, a: p.a * fade });
        });
      }
      const f = M.pick >= 0 ? faces[M.pick] : undefined;
      if (k > 0) {
        const a: Pane = f ? { x: f.x, y: f.y, w: f.w, h: f.w * 0.8, r: 26, a: 1 } : { x: c.x, y: c.y, w: Z.wellR, h: Z.wellR, r: Z.wellR, a: 0 },
          F = { x: S.W / 2, y: S.H / 2, w: S.W / 2 + 40, h: S.H / 2 + 40 },
          e = M.cTo ? 1 - (1 - k) ** 3 : k * k * (3 - 2 * k);
        o.push({
          x: lerp(a.x, F.x, e),
          y: lerp(a.y, F.y, e),
          w: lerp(a.w, F.w, e),
          h: lerp(a.h, F.h, e),
          r: lerp(a.r, 40, Math.min(1, e * 1.6)) * (1 - smooth(0.7, 1, e)),
          a: lerp(a.a, 1, smooth(0, 0.3, e)),
          hot: -0.26 * e,
        });
      } else if (f) o.push(f);
      return o;
    };
    W.collect.add(collect);
    return W.add((dt) => {
      let go = false;
      if (M.dir > 0) {
        M.t += dt * 1.9;
        if (M.t < DUR + 14) go = true;
      } else if (M.dir < 0) {
        M.t -= dt * 4.2;
        go = true;
        if (M.t <= 0) {
          M.t = 0;
          M.dir = 0;
          const f = M.done;
          M.done = null;
          if (S.phase === 'menu') set({ phase: 'home' });
          f?.();
        }
      }
      if (Math.abs(M.cTo - M.c) > 0.001) {
        M.c = still ? M.cTo : clamp(M.c + (M.cTo > M.c ? dt / 0.25 : -dt / 0.19));
        if (Math.abs(M.cTo - M.c) <= 0.002) M.c = M.cTo;
        go = true;
        if (M.c === 1) {
          const f = M.done;
          M.done = null;
          M.t = 0;
          M.dir = 0;
          M.pick = -1;
          f?.();
        }
        if (M.c === 0) M.pick = -1;
      }
      const el = root.current;
      if (el) {
        const show = M.dir !== 0 || M.t > 0;
        el.style.display = show ? '' : 'none';
        if (show) {
          const fade = 1 - smooth(0, 0.4, M.c);
          ITEMS.forEach((_, i) => {
            const b = btn.current[i],
              l = lab.current[i],
              p = face(i, M.t);
            if (!b || !l) return;
            const a = p.la * (i === M.pick ? 1 - smooth(0.1, 0.5, M.c) : fade),
              sz = Math.max(44, p.w * 1.8).toFixed(1) + 'px';
            b.style.transform = `translate(${p.x.toFixed(2)}px,${p.y.toFixed(2)}px) translate(-50%,-50%)`;
            b.style.width = b.style.height = sz;
            b.style.pointerEvents = a > 0.5 && M.dir > 0 ? '' : 'none';
            l.style.transform = `translate(-50%,-50%) scale(${p.ls.toFixed(3)})`;
            l.style.opacity = a.toFixed(3);
          });
        }
      }
      return go;
    });
  }, []);
  const hot = (i: number) => {
    M.hot = i;
    W.wake();
  };
  return (
    <div
      ref={root}
      className="n-menu"
      style={{ display: 'none' }}
      role="menu"
      aria-label="メニュー"
      onClick={(e) => {
        if (M.dir > 0 && !(e.target as Element).closest('.n-mi')) closeMenu();
      }}
    >
      {ITEMS.map((it, i) => {
        const dot = S.phase === 'menu' && badge(it.id);
        return (
          <button
            key={it.id}
            ref={(e) => {
              btn.current[i] = e;
            }}
            type="button"
            role="menuitem"
            className="n-mi"
            aria-label={dot ? `${it.name}（新しいものがあります）` : it.name}
            onPointerDown={() => hot(i)}
            onPointerUp={() => hot(-1)}
            onPointerCancel={() => hot(-1)}
            onPointerLeave={() => {
              if (M.hot === i) hot(-1);
            }}
            onClick={() => choose(i)}
          >
            <span
              ref={(e) => {
                lab.current[i] = e;
              }}
              className="n-mlb"
            >
              <span className="n-mic">
                <Icon i={it.icon} s={25} />
                {dot && <i className="n-bdg" />}
              </span>
              <span>{it.name}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
