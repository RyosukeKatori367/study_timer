// 旧デザインと新デザインの切り替え（2026-12-25、ユーザーの指示「旧デザインと新デザイン切り替えれる形で実装していきたい」）。
// - 選んだデザインは、この端末だけで覚える（ほかの端末やバックアップには入れない）。はじめは旧デザイン
// - 新デザイン（src/neo）は、選んだ人だけがあとから読み込む。旧デザインの人の重さは変わらない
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

const root = document.documentElement;
let bridge: Bridge | null = null;
let neo: typeof import('./neo/neo') | null = null;
let mounted = false;
let timer = 0;
let loading: Promise<typeof import('./neo/neo')> | null = null;

/** 新デザインを読みはじめる（失敗したら、次にまた読みにいく） */
function load(): Promise<typeof import('./neo/neo')> {
  loading ??= import('./neo/neo').catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

export function savedDesign(): Design {
  try {
    return localStorage.getItem(KEY) === 'new' ? 'new' : 'old';
  } catch {
    return 'old';
  }
}

function remember(d: Design): void {
  try {
    if (d === 'new') localStorage.setItem(KEY, d);
    else localStorage.removeItem(KEY);
  } catch {
    /* 覚えられない端末では、開くたびに旧デザイン */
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

/** 起動のいちばん初め：前に新デザインを選んでいたら、旧デザインの画面を出さずに待つ（印は index.html でも先に付けている） */
export function prepareDesign(): void {
  if (savedDesign() !== 'new') return;
  mark('new');
  void load().catch(() => undefined); // ほかの用意をしているあいだに読んでおく
  timer = window.setTimeout(() => giveUp('新しいデザインの読み込みに時間がかかったので、旧デザインで開きました'), WAIT_MS);
}

/** 起動の最後：画面のつなぎを受け取って、選んでいるほうを出す */
export function startDesign(b: Bridge): void {
  bridge = b;
  if (isNew()) void open();
}

/** 切り替える（設定・新デザインのマイページから） */
export function switchDesign(to: Design): void {
  if (to === 'old') {
    remember('old');
    bridge?.showView('main');
    close();
    toast('旧デザインに戻しました');
    return;
  }
  remember('new');
  bridge?.showView('main');
  mark('new');
  void open();
}

async function open(): Promise<void> {
  if (mounted || !bridge) return;
  try {
    neo ??= await load();
  } catch (e) {
    console.error(e);
    return giveUp('新しいデザインを読み込めませんでした。電波のあるところで、もう一度開いてください');
  }
  if (!isNew() || mounted) return; // 待っているあいだに戻した
  clearTimeout(timer);
  mounted = true;
  try {
    neo.mount(bridge, crashed);
  } catch (e) {
    crashed(e);
  }
}

function close(): void {
  clearTimeout(timer);
  mark('old');
  if (!mounted) return;
  mounted = false;
  try {
    neo?.unmount();
  } catch (e) {
    console.error(e);
  }
}

/** 今回だけ旧デザインで開く（次に開いたときに、また試す） */
function giveUp(message: string): void {
  if (!isNew() || mounted) return;
  close();
  toast(message);
}

/** 新デザインの途中で止まった：旧デザインに戻して、次からも旧デザインで開く */
function crashed(e: unknown): void {
  console.error('新しいデザインで問題が起きました', e);
  if (!mounted) return;
  remember('old');
  close();
  toast('新しいデザインで問題が起きたので、旧デザインに戻しました');
}
