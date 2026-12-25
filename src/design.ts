// 旧デザインと新デザインの切り替え（2026-12-25、ユーザーの指示「旧デザインと新デザイン切り替えれる形で実装していきたい」）。
// - はじめは新デザイン（2026-12-25、ユーザーの指示「デフォを新UIにして」）。どちらで開くかは index.html が決める
// - 選んだデザインは、この端末だけで覚える（ほかの端末やバックアップには入れない）
// - 新デザイン（src/neo）は別のファイル。旧デザインで開く人は、保存だけして読み込まない
// - 計測・記録・教材・グループなどの中身は、どちらも同じもの。計測中に切り替えてもよい
// - 新デザインを読み込めない・途中で止まったときは、旧デザインに戻す（アプリが使えなくならないように）

import type { Bridge } from './neo/bridge';
import { toast } from './ui/toast';

export type Design = 'old' | 'new';

const KEY = 'studytimer:design';
/** 旧デザイン・新デザインが入れ替わった */
export const DESIGN_CHANGE = 'design:change';
/** 新デザインを待つのは、ここまで。これより遅ければ旧デザインで始める */
const WAIT_MS = 12_000;

/** 自分で新デザインを選んでいるのに読めなかったとき。電波がない・アプリが古くて前のファイルがもうない、のどちらでも、これで直る */
const UNREAD = '新しいデザインを読み込めませんでした。電波のあるところで、アプリを開き直してみてください';

const root = document.documentElement;
let bridge: Bridge | null = null;
let neo: typeof import('./neo/neo') | null = null;
let mounted = false;
let timer = 0;
let loading: Promise<typeof import('./neo/neo')> | null = null;

const importNeo = () => import('./neo/neo');

/**
 * 新デザインのファイルを読む。import の前に、ふつうに1回取っておく（あとの import は保存したものから読む）。
 * iPhone（WebKit）は import が一度失敗すると、電波が戻っても・開き直しても失敗しつづけることがあるので、取れると分かってから import する
 */
async function read(): Promise<typeof import('./neo/neo')> {
  const file = /import\(\s*["'`]([^"'`]+)/.exec(String(importNeo))?.[1];
  if (file) {
    const r = await fetch(new URL(file, import.meta.url));
    if (!r.ok) throw new Error(`${file}（${r.status}）`);
    await r.arrayBuffer(); // 最後まで届くのを待つ
  }
  return importNeo();
}

/** 新デザインを読みはじめる（失敗したら、次にまた読みにいく） */
function load(): Promise<typeof import('./neo/neo')> {
  loading ??= read().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** 前に選んだ（または、はじめの設定で一度出した）ほう。まだなければ null */
function savedDesign(): Design | null {
  try {
    const d = localStorage.getItem(KEY);
    return d === 'new' || d === 'old' ? d : null;
  } catch {
    return null;
  }
}

function remember(d: Design): void {
  try {
    localStorage.setItem(KEY, d);
  } catch {
    /* 覚えられない端末では、開くたびにはじめの設定 */
  }
}

/** 画面全体に、どちらのデザインかの印を付ける（CSS と isNew が見る） */
function mark(d: Design): void {
  if (d === 'new') root.dataset.design = 'new';
  else delete root.dataset.design;
  document.dispatchEvent(new CustomEvent(DESIGN_CHANGE));
}

/** いま新デザインか */
export const isNew = (): boolean => root.dataset.design === 'new';

/** 選んだのではなく、はじめの設定で新デザインになった（まだ一度も出していない） */
let byDefault = false;
export const openedByDefault = (): boolean => byDefault;

/** 起動のいちばん初め：新デザインで開くなら（index.html が印を付けている）、旧デザインの画面を出さずに待つ */
export function prepareDesign(): void {
  if (!isNew()) return;
  byDefault = savedDesign() === null;
  void load().catch(() => undefined); // ほかの用意をしているあいだに読んでおく
  timer = window.setTimeout(() => giveUp('新しいデザインの読み込みに時間がかかったので、旧デザインで開きました'), WAIT_MS);
}

/** 起動の最後：画面のつなぎを受け取って、選んでいるほうを出す */
export function startDesign(b: Bridge): void {
  bridge = b;
  if (isNew()) void open();
}

/** 切り替える（メイン画面の左上のボタン・設定・≡ のメニュー・新デザインのマイページから） */
export function switchDesign(to: Design): void {
  if (to === 'new') return void toNew();
  remember('old');
  bridge?.showView('main');
  close();
  toast('旧デザインに戻しました');
}

/** 新デザインへ。読み込み終わるまでは、旧デザインのまま使える（ボタンの絵が回る）。読めなければ、そのまま旧デザイン */
async function toNew(): Promise<void> {
  if (isNew() || 'designWait' in root.dataset) return;
  root.dataset.designWait = '';
  const slow = window.setTimeout(() => toast('新デザインを読み込んでいます'), 800);
  try {
    // 重い用意の前に、押したことが見えるように1回描く
    const [m] = await Promise.all([load(), new Promise((r) => requestAnimationFrame(() => setTimeout(r)))]);
    neo = m;
    document.getElementById('toast')?.classList.remove('show'); // 「読み込んでいます」などを残さない
    remember('new');
    bridge?.showView('main');
    mark('new');
    void open();
  } catch (e) {
    console.error(e);
    toast(UNREAD);
  } finally {
    clearTimeout(slow);
    delete root.dataset.designWait;
  }
}

/**
 * 切り替えボタンの絵（文字なし。2026-12-25、ユーザーの指示「メイン画面に文字ない切り替えボタン」）。
 * 角丸の四角＝旧デザイン、玉＝新デザイン。いま使っているほうを塗る
 */
export const switchIcon = (now: Design, size: number | string = 20): string => {
  const on = (d: Design) => (d === now ? ' fill="currentColor"' : '');
  return (
    `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    `<rect x="2.8" y="2.8" width="8.4" height="8.4" rx="2.5"${on('old')} /><circle cx="17" cy="17" r="4.2"${on('new')} />` +
    '<path d="M14.8 4.8h1.7a2.8 2.8 0 0 1 2.8 2.8v2M17.3 7.8l2 2 2-2M9.2 19.2H7.5a2.8 2.8 0 0 1-2.8-2.8v-2M6.7 16.2l-2-2-2 2" /></svg>'
  );
};

/** 旧デザインの時計タブの左上のボタン。指が触れたところで読みはじめて、離したらすぐ切り替わるようにする */
export function initSwitchButton(b: HTMLElement): void {
  b.innerHTML = switchIcon('old');
  b.addEventListener('pointerdown', () => void load().catch(() => undefined));
  b.addEventListener('click', () => switchDesign('new'));
}

async function open(): Promise<void> {
  if (mounted || !bridge) return;
  try {
    neo ??= await load();
  } catch (e) {
    console.error(e);
    return giveUp(UNREAD);
  }
  if (!isNew() || mounted) return; // 待っているあいだに戻した
  clearTimeout(timer);
  mounted = true;
  try {
    neo.mount(bridge, crashed);
    remember('new');
  } catch (e) {
    crashed(e);
  }
}

function close(): void {
  clearTimeout(timer);
  delete root.dataset.neoBoot; // 先に出しておいた玉
  mark('old');
  if (!mounted) return;
  mounted = false;
  try {
    neo?.unmount();
  } catch (e) {
    console.error(e);
  }
}

/** 今回だけ旧デザインで開く（次に開いたときに、また試す）。自分で選んでいない人には、何も知らせない */
function giveUp(message: string): void {
  if (!isNew() || mounted) return;
  close();
  if (!byDefault) toast(message);
}

/** 新デザインの途中で止まった：旧デザインに戻して、次からも旧デザインで開く */
function crashed(e: unknown): void {
  console.error('新しいデザインで問題が起きました', e);
  if (!mounted) return;
  remember('old');
  close();
  toast('新しいデザインで問題が起きたので、旧デザインに戻しました');
}
