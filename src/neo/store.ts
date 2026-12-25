// 新デザインの状態と、画面の部品の場所・大きさ・形（編集できる）。
// 記録・教材・設定は、いまのアプリと同じもの（src/store.ts）。ここで覚えるのは部品の置き方と色だけで、この端末に残す

import { useSyncExternalStore } from 'react';
import type { Bridge, OldView } from './bridge';
import { Sling } from './sling';
import { LOOK0, World, type Look } from './world';

export type Phase = 'home' | 'menu' | 'fly' | 'set' | 'run' | 'page';
export type Scr = 'home' | 'set' | 'pomo' | 'man' | 'run';
/** old＝いまのアプリの画面（グループのタイムライン・ストア・設定など）を、新デザインの枠の中に出す */
export type PageId = 'stats' | 'group' | 'my' | 'tags' | 'quest' | 'mats' | 'old';

/** x,y は画面に対する割合。w,h,fs は幅390の画面での px。r は角の丸み 0〜1。look 0 なし・1 ガラス・2 塗り。shape 0 角丸・1 葉・2 六角 */
export interface El {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  fs: number;
  look: number;
  shape: number;
  on: boolean;
}
export type Lay = Record<Scr, Record<string, El>>;

const el = (x: number, y: number, w: number, h: number, r: number, fs: number, look = 1): El => ({ x, y, w, h, r, fs, look, shape: 0, on: true });

/** 玉・教材・小さい文字は、どの画面でも同じ1つ（始めても場所が動かない） */
export function link(L: Lay): Lay {
  L.pomo.puck = L.man.puck = L.run.puck = L.set.puck;
  L.pomo.mat = L.man.mat = L.run.mat = L.set.mat;
  L.run.sub = L.set.sub;
  return L;
}

export const LAY0 = (): Lay =>
  link({
    home: { puck: el(0.5, 0.5, 64, 64, 1, 0, 2), swap: el(0.0925, 0.0735, 44, 44, 1, 22) },
    set: {
      time: el(0.5, 0.335, 358, 92, 1, 30),
      sub: el(0.5, 0.43, 330, 30, 1, 16, 0),
      mat: el(0.5, 0.525, 246, 56, 1, 18),
      puck: el(0.5, 0.765, 76, 76, 1, 0, 2),
    },
    pomo: { time: el(0.5, 0.262, 358, 88, 1, 30), rest: el(0.5, 0.393, 270, 64, 1, 21) },
    man: {
      day: el(0.5, 0.158, 358, 48, 1, 15, 0),
      time: el(0.5, 0.262, 358, 88, 1, 30),
      rest: el(0.5, 0.388, 358, 64, 1, 21),
      sub: el(0.5, 0.462, 330, 26, 1, 15, 0),
    },
    run: { time: el(0.5, 0.325, 344, 112, 0.5, 90, 0) },
  } as Lay);

const NAMES: Record<string, string> = { puck: '玉', time: '時間', rest: '休憩', mat: '教材', sub: '小さい文字', day: '日付', swap: '切り替え' };
export const nameOf = (s: Scr, k: string): string => (s === 'man' && k === 'rest' ? '終わった時刻' : s === 'man' && k === 'time' ? '長さ' : NAMES[k]);
export const SCRS: [Scr, string][] = [
  ['home', '最初'],
  ['set', 'タイマー'],
  ['pomo', 'ポモ'],
  ['man', '手入力'],
  ['run', '計測'],
];

/** 手入力：day 何日前か（0＝今日・-1＝昨日）、len 長さ（分）、end 終わった時刻（0時からの分。null＝今） */
export interface Man {
  day: number;
  len: number;
  end: number | null;
}

interface State {
  phase: Phase;
  /** 0 タイマー・1 ストップウォッチ・2 ポモドーロ・3 手入力 */
  mode: number;
  /** 教材えらびを出している */
  pick: boolean;
  edit: Scr | null;
  page: PageId | null;
  /** 枠の中に出している、いまのアプリの画面 */
  old: OldView | null;
  /** 戻ったときに出すページ（なければ最初の画面） */
  from: PageId | null;
  /** 手入力をどのページから開いたか */
  ret: PageId | null;
  man: Man;
  lay: Lay;
  look: Look;
  /** 飛んでいる途中で、もう行き先の画面を出しはじめている */
  hud: boolean;
  W: number;
  H: number;
  st: number;
  sb: number;
}

const fresh = (): State => ({
  phase: 'home',
  mode: 0,
  pick: false,
  edit: null,
  page: null,
  old: null,
  from: null,
  ret: null,
  man: { day: 0, len: 60, end: null },
  lay: LAY0(),
  look: { ...LOOK0 },
  hud: false,
  W: 390,
  H: 700,
  st: 0,
  sb: 0,
});
export const S: State = fresh();

const KEY = 'studytimer:neo';
const same = <T extends object>(o: T, v: unknown): void => {
  if (v && typeof v === 'object')
    for (const k of Object.keys(o) as (keyof T)[]) {
      const x = (v as T)[k];
      if (typeof x === typeof o[k]) o[k] = x;
    }
};

/** 新デザインを出すたびに、はじめの状態に戻して、覚えてある置き方と色を読む */
export function resetState(): void {
  Object.assign(S, fresh());
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { lay?: Lay; look?: Look } | null;
    if (!v) return;
    for (const s of Object.keys(S.lay) as Scr[]) for (const k of Object.keys(S.lay[s])) same(S.lay[s][k], v.lay?.[s]?.[k]);
    same(S.look, v.look);
    S.look.light = false; // 明るい見た目は、中のページを作り直してから
  } catch {
    /* 覚えられない端末・こわれたデータは、はじめの形で */
  }
}

let ver = 0;
let saving = 0;
const subs = new Set<() => void>();

export function set(p: Partial<State>): void {
  Object.assign(S, p);
  ver++;
  for (const f of [...subs]) f();
}
/** 中身（記録・教材・計測など）が変わったので描き直す */
export const redraw = (): void => set({});

/** 部品の置き方と色を覚える（編集したときだけ呼ぶ） */
export function keepLayout(): void {
  clearTimeout(saving);
  saving = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ lay: S.lay, look: S.look }));
    } catch {
      /* 覚えられない端末 */
    }
  }, 250);
}

export function useS(): State {
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => ver,
  );
  return S;
}

// ---- 奥の世界・玉・つなぎ（出すときに作る） ----
export let W: World;
export let Z: Sling;
export let B: Bridge;
export function boot(cv: HTMLCanvasElement, b: Bridge): void {
  B = b;
  W = new World(cv);
  W.look = S.look;
  W.paint();
  Z = new Sling(W);
}

export const unit = (): number => Math.min(S.W, 430, S.H * 0.66) / 390;
export const at = (e: El): { x: number; y: number } => ({ x: Math.round(S.W * e.x), y: Math.round(S.H * e.y) });
/** 部品の縦の場所（px）。画面の上に時刻などが重なる端末では、その下まで */
export const topOf = (e: El): number => Math.max(e.y * S.H, S.st ? S.st + (e.h * unit()) / 2 + 4 : 0);

/**
 * 世界の中の場所は2階だけ：まん中が最初の画面、そのまわりに 0 タイマー（左上）・1 ストップウォッチ（上）・2 ポモドーロ（右上）・3 手入力（左＝過去）。
 * 始めても、ここから先へは動かない
 */
export const SITE = {
  home: { x: 0, y: 0 },
  m: [
    { x: -1180, y: -1240 },
    { x: 0, y: -1720 },
    { x: 1180, y: -1240 },
    { x: -1720, y: 90 },
  ],
};

// ---- 画面の出入り：手前から降りてきて、ピントが合う ----
export interface Lyr {
  a: number;
  to: number;
  t: number;
  dim: number;
  dimTo: number;
}
export const layers: Record<string, Lyr> = {};
export const layer = (id: string): Lyr => (layers[id] ??= { a: 0, to: 0, t: 0, dim: 0, dimTo: 0 });
export const clearLayers = (): void => {
  for (const k of Object.keys(layers)) delete layers[k];
};
