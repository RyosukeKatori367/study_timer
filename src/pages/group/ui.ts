// グループ画面の部品（アイコン、名前のしるし、見出し、入力欄）と、画面の切り替え。

import { api } from '../../cloud/api';
import { errorMessage } from '../../cloud/account';
import { firstGrapheme, iconColors, type Icon } from '../../cloud/model';
import { tagsHtml } from '../../tags';
import { presenceOf } from './fmt';
import { esc, html } from '../../ui/dom';
import { toast } from '../../ui/toast';

/** 丸いアイコン（人）。size は px */
export function avatar(icon: Icon, size = 36): string {
  const { bg, fg } = iconColors(icon.h);
  const inner = icon.img
    ? `<img src="${esc(icon.img)}" alt="" draggable="false">`
    : `<span>${esc(icon.c || '?')}</span>`;
  return `<span class="av" style="--s:${size}px;background:${bg};color:${fg}" aria-hidden="true">${inner}</span>`;
}

// ---- 今いるかどうか ----

type Pres = { uid: string; seen?: unknown; act?: string; runFrom?: number };

/** アイコンの右下の点（勉強中＝光る緑、オンライン＝緑、それ以外は出さない） */
export function presenceDot(m: Pres): string {
  const p = presenceOf(m);
  return `<span class="pres-dot ${p.kind}" data-pres-dot="${esc(m.uid)}" aria-hidden="true"></span>`;
}

/** 「勉強中・32分」「オンライン」「5分前」 */
export function presenceLabel(m: Pres, cls = ''): string {
  const p = presenceOf(m);
  return `<span class="pres-text ${p.kind}${cls ? ` ${cls}` : ''}" data-pres-text="${esc(m.uid)}">${esc(p.text)}</span>`;
}

/** アイコンに点を付けたもの */
export const avatarWithPresence = (icon: Icon, m: Pres, size = 36): string =>
  `<span class="av-pres">${avatar(icon, size)}${presenceDot(m)}</span>`;

/** 点と文字だけ今の様子に直す（描き直さないので、スクロールの位置も画像もそのまま） */
export function patchPresence(root: HTMLElement, get: (uid: string) => Pres | undefined): void {
  root.querySelectorAll<HTMLElement>('[data-pres-dot]').forEach((el) => {
    const m = get(el.dataset.presDot!);
    if (m) el.className = `pres-dot ${presenceOf(m).kind}`;
  });
  root.querySelectorAll<HTMLElement>('[data-pres-text]').forEach((el) => {
    const m = get(el.dataset.presText!);
    if (!m) return;
    const p = presenceOf(m);
    el.className = el.className.replace(/\b(run|on|away|none)\b/, p.kind);
    el.textContent = p.text;
  });
}

/** 1分ごとに点と文字を直す。止める関数を返す */
export function tickPresence(root: HTMLElement, get: (uid: string) => Pres | undefined): () => void {
  const t = setInterval(() => patchPresence(root, get), 60_000);
  return () => clearInterval(t);
}

/** メンバーの一覧のうち、今いるかどうか（seen・act・runFrom）のほかは変わっていないか */
export function onlyPresenceChanged(a: readonly object[], b: readonly object[]): boolean {
  if (a.length !== b.length) return false;
  const strip = (m: object) => {
    const { seen: _s, act: _a, runFrom: _r, ...rest } = m as Record<string, unknown>;
    return JSON.stringify(rest);
  };
  return a.every((m, i) => strip(m) === strip(b[i]));
}

/** 角の丸い四角のアイコン（グループ）。名前の最初の1文字 */
export function groupIcon(name: string, hue: number, size = 44): string {
  const { bg, fg } = iconColors(hue);
  return `<span class="gicon" style="--s:${size}px;background:${bg};color:${fg}" aria-hidden="true"><span>${esc(firstGrapheme(name) || '?')}</span></span>`;
}

/** 名前と、そのあとのしるし（開発者・作成者・自分） */
export function nameHtml(uid: string, name: string, opt: { owner?: boolean; tag?: string } = {}): string {
  const me = api.user()?.uid === uid;
  return `<span class="sns-name">${esc(name)}</span>${tagsHtml(uid, opt.tag)}${
    opt.owner ? '<span class="tag">作成者</span>' : ''
  }${me ? '<span class="tag me">自分</span>' : ''}`;
}

/** 色相を選ぶスライダー（虹色の帯） */
export function hueSlider(value: number, label: string): HTMLInputElement {
  const stops = Array.from({ length: 13 }, (_, i) => iconColors(i * 30).bg).join(',');
  const el = html<HTMLInputElement>(
    `<input class="hue" type="range" min="0" max="359" step="1" value="${Math.round(value)}" aria-label="${esc(label)}">`,
  );
  el.style.setProperty('--track', `linear-gradient(90deg, ${stops})`);
  return el;
}

/** ラベルつきの入力欄 */
export function field(label: string, input: string): string {
  return `<label class="field"><span class="field-label">${esc(label)}</span>${input}</label>`;
}

/**
 * ボタンを押したときの処理を、二重押しを防ぎながら行う。失敗したら理由をお知らせに出す。
 * 成功したら true。
 */
export async function busy(button: HTMLElement, fn: () => Promise<unknown>): Promise<boolean> {
  if (button.classList.contains('busy')) return false;
  button.classList.add('busy');
  button.setAttribute('aria-busy', 'true');
  try {
    await fn();
    return true;
  } catch (e) {
    console.warn(e);
    toast(errorMessage(e));
    return false;
  } finally {
    button.classList.remove('busy');
    button.removeAttribute('aria-busy');
  }
}

// ---- 画面の切り替え（グループタブの中だけで使う、戻るつきの画面の重なり） ----

export interface Screen {
  el: HTMLElement;
  /** 画面を離れるときの片付け（見張りの解除など） */
  dispose?: () => void;
}

export type ScreenFn = (nav: Nav) => Screen | Promise<Screen>;

export interface Nav {
  /** 重ねて開く。key を付けておくと、あとで backTo(key) でその画面まで戻れる */
  push(fn: ScreenFn, key?: string): void;
  /** いちばん下の画面の上に、この画面だけを重ねる（その前に開いていたものは捨てる） */
  only(fn: ScreenFn, key?: string): void;
  /** 一つ前の画面に戻る */
  back(): void;
  /** 重なりを捨てて、この画面から始める */
  reset(fn: ScreenFn): void;
  /** 今の画面を差し替える（戻ったときにこの画面に戻らない） */
  replace(fn: ScreenFn, key?: string): void;
  /** いちばん下（グループ一覧など）に戻る */
  home(): void;
  /** いちばん上の画面の key */
  topKey(): string | undefined;
  /** 重なりの数（1＝いちばん下の画面だけ） */
  depth(): number;
  /** key の画面まで戻って、いちばん上から出す。その画面がなければ false */
  backTo(key: string): boolean;
  /** 今の画面のいちばん上までスクロールする */
  scrollTop(): void;
}

/** 見出し（戻るボタン・題・右のボタン） */
export function header(title: string, opt: { back?: boolean; right?: string; titleButton?: boolean; wide?: boolean } = {}): string {
  const t = opt.titleButton
    ? `<button type="button" class="sns-head-title switch-title"><span class="t">${esc(title)}</span><span class="caret" aria-hidden="true">▾</span></button>`
    : `<div class="sns-head-title">${esc(title)}</div>`;
  return `<div class="sns-head${opt.wide ? ' wide' : ''}">
    ${opt.back ? '<button type="button" class="sns-back" aria-label="戻る">‹</button>' : '<span class="sns-head-side"></span>'}
    ${t}
    ${opt.right ?? '<span class="sns-head-side"></span>'}
  </div>`;
}

export function createNav(view: HTMLElement, root: () => ScreenFn): Nav {
  const stack: { fn: ScreenFn; scroll: number; key?: string }[] = [];
  let current: Screen | null = null;
  let token = 0;

  const show = async (restoreScroll = 0) => {
    const entry = stack.at(-1)!;
    const my = ++token;
    current?.dispose?.();
    current = null;
    let screen: Screen;
    try {
      screen = await entry.fn(nav);
    } catch (e) {
      console.warn(e);
      screen = { el: html(`<div class="sns-error">${esc(errorMessage(e))}</div>`) };
    }
    if (my !== token) return screen.dispose?.(); // 待っているあいだに別の画面に移った
    current = screen;
    view.replaceChildren(screen.el);
    screen.el.querySelector<HTMLElement>('.sns-back')?.addEventListener('click', () => nav.back());
    view.scrollTop = restoreScroll;
  };

  const nav: Nav = {
    push(fn, key) {
      if (stack.length) stack.at(-1)!.scroll = view.scrollTop;
      stack.push({ fn, scroll: 0, key });
      void show();
    },
    only(fn, key) {
      stack.length = Math.min(stack.length, 1);
      nav.push(fn, key);
    },
    back() {
      if (stack.length <= 1) return nav.home();
      stack.pop();
      void show(stack.at(-1)!.scroll);
    },
    reset(fn) {
      stack.length = 0;
      stack.push({ fn, scroll: 0 });
      void show();
    },
    replace(fn, key) {
      stack.pop();
      stack.push({ fn, scroll: 0, key });
      void show();
    },
    home() {
      nav.reset(root());
    },
    topKey: () => stack.at(-1)?.key,
    depth: () => stack.length,
    backTo(key) {
      let i = stack.length - 1;
      while (i >= 0 && stack[i].key !== key) i--;
      if (i < 0) return false;
      stack.length = i + 1;
      void show(0);
      return true;
    },
    scrollTop() {
      view.scrollTo({ top: 0, behavior: 'smooth' });
    },
  };
  return nav;
}
