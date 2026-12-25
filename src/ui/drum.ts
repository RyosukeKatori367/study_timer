// ドラム（ホイール）ピッカー。中身はただの縦スクロールで、
// CSS の scroll-snap で1行ずつ止まるようにしている。

import { pad2 } from '../time';

export const DRUM_ITEM = 44; // 1行の高さ（CSS の --drum-item と同じ値にする）

export interface Drum {
  el: HTMLElement;
  get(): number;
  set(value: number): void;
}

/** 上限のないドラムで、続きを一度に足す数 */
const MORE = 48;

export interface DrumOptions {
  min: number;
  /** いちばん大きい値。上限をなくすときは Infinity（終わりに近づいたら、続きを足していく） */
  max: number;
  value: number;
  /** 2桁にそろえる（分・秒など） */
  pad?: boolean;
  onChange?: (value: number) => void;
}

/** ドラムごとの「選んでいる値の所へ合わせ直す」 */
const resync = new WeakMap<Element, () => void>();

/**
 * ドラムの入った画面を、DOM の別の場所へ移したあとに呼ぶ（新デザインとの切り替え。src/neo）。
 * 移すとスクロールの位置が 0 に戻り、そのままだと「0 を選んだ」ことになって設定が消えてしまう
 */
export function resyncDrums(root: ParentNode): void {
  root.querySelectorAll('.drum').forEach((el) => resync.get(el)?.());
}

export function createDrum(o: DrumOptions): Drum {
  const el = document.createElement('div');
  el.className = 'drum';
  /** いま並べてある、いちばん大きい値 */
  let last = o.min - 1;
  /** v を選べるところまで並べる */
  const reach = (v: number) => {
    const to = o.max < Infinity ? o.max : v + MORE / 2 > last ? v + MORE : last;
    while (last < to) {
      last++;
      const item = document.createElement('div');
      item.textContent = o.pad ? pad2(last) : String(last);
      if (last > 99) item.className = last > 999 ? 'd4' : 'd3'; // 3桁からは、幅に入るように小さく
      el.append(item);
    }
  };

  const clamp = (v: number) => Math.min(o.max, Math.max(o.min, v));
  let value = clamp(o.value);
  reach(value);
  /** まだ画面に出ていなくてスクロール位置を合わせられていない */
  let pending = true;

  const apply = () => {
    if (el.clientHeight === 0) return; // 非表示のあいだは位置を変えられない
    el.scrollTop = (value - o.min) * DRUM_ITEM;
    pending = false;
  };

  let settle: number | undefined;
  el.addEventListener(
    'scroll',
    () => {
      if (pending) return;
      reach(clamp(o.min + Math.round(el.scrollTop / DRUM_ITEM)));
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        const next = clamp(o.min + Math.round(el.scrollTop / DRUM_ITEM));
        if (next !== value) {
          value = next;
          o.onChange?.(value);
        }
      }, 100);
    },
    { passive: true },
  );

  // 画面に出たタイミングで位置を合わせる
  new ResizeObserver(() => {
    if (pending) apply();
  }).observe(el);

  resync.set(el, () => {
    pending = true;
    apply();
  });

  return {
    el,
    get: () => (pending ? value : clamp(o.min + Math.round(el.scrollTop / DRUM_ITEM))),
    set(v) {
      value = clamp(v);
      reach(value);
      pending = true;
      apply();
    },
  };
}
