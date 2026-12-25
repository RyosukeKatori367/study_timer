// 新デザイン（2026-12-25、ユーザーの案「開いたら中央にボタン1つだけ、引いて離すと計測、押すとメニュー」）。
// 旧デザインと同じ中身（計測・記録・教材・グループ・クエスト）の上に、画面だけを新しく描く。切り替えは src/design.ts。
//   clock 玉・時計まわり ／ menu 結晶のメニューとページの出し入れ ／ pages ページ ／ edit 編集
//   world 奥の世界とガラス ／ sling 玉を引く・飛ばす ／ store 状態と部品の置き方 ／ rb React Bits の部品

import React, { useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { USER_CHANGE } from '../cloud/account';
import { GUMI_CHANGE } from '../gumi';
import { groupAtTop, GROUP_HOME } from '../pages/group';
import { MATERIAL_CHANGE } from '../pages/material';
import { MY_HOME, myAtTop } from '../pages/my';
import { SESSIONS_CHANGE } from '../pages/manual';
import { RUN_CHANGE, currentRun } from '../run';
import { onStoreChange } from '../store';
import { toast } from '../ui/toast';
import { VIEW_CHANGED, type Bridge, type OldView } from './bridge';
import { Aim, Awake, Base, Hint, Pick, Puck, RunScreen, SetScreen, Swap, Where, bindPuck, follow, openMan, startClock } from './clock';
import { Editor } from './edit';
import { M, Menu, menuRest, onView, openPage, pageRest, resetMenu } from './menu';
import { addLook } from './look';
import { Old, Pages, returnViews } from './pages';
import { S, SITE, W, Z, at, boot, clearLayers, redraw, resetState, set, unit, useS } from './store';
import { startUi } from './ui';
import { calm, savedMove, setStill, still } from './world';

/** 画面の途中で止まったら、旧デザインに戻す */
class Guard extends React.Component<{ fail: (e: unknown) => void; children: React.ReactNode }> {
  state = { bad: false };
  static getDerivedStateFromError() {
    return { bad: true };
  }
  componentDidCatch(e: unknown) {
    this.props.fail(e);
  }
  render() {
    return this.state.bad ? null : this.props.children;
  }
}

function App({ ready }: { ready: () => void }) {
  const s = useS();
  useEffect(ready, [ready]);
  // お知らせの札などの置き場所を、画面に合わせる（neo.css）
  useEffect(() => {
    document.documentElement.dataset.neoPhase = s.edit ? 'edit' : s.phase;
  }, [s.phase, s.edit]);
  return (
    <>
      <SetScreen />
      <RunScreen />
      <Base />
      <Where />
      <Awake />
      <Swap />
      <Hint />
      <Pick />
      <Pages />
      <Old />
      <Menu />
      <Aim />
      <Puck />
      <Editor />
    </>
  );
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let off: (() => void)[] = [];

export function mount(b: Bridge, fail: (e: unknown) => void): void {
  addLook();
  resetState();
  resetMenu();
  clearLayers();
  const move = savedMove();
  setStill(calm && move !== true, false);

  host = document.createElement('div');
  host.id = 'neo';
  host.innerHTML = '<canvas class="n-world" aria-hidden="true"></canvas><div class="n-app"></div><i class="n-probe" aria-hidden="true"></i>';
  document.getElementById('app')!.before(host);
  boot(host.querySelector('canvas')!, b);
  // 描いている途中で失敗したら旧デザインへ。いまの処理が終わってから片付ける
  const stop = (e: unknown) => void window.setTimeout(() => fail(e), 0);
  W.onError = stop;
  const probe = host.querySelector('.n-probe')!;
  const size = () => {
    const w = host!.clientWidth;
    const h = host!.clientHeight;
    if (w < 20 || h < 20) return;
    const q = getComputedStyle(probe);
    S.st = parseFloat(q.paddingTop) || 0;
    S.sb = parseFloat(q.paddingBottom) || 0;
    const same = S.W === w && S.H === h;
    S.W = w;
    S.H = h;
    W.W = w;
    W.H = h;
    if (!Z.f) {
      const early = S.phase === 'home' || S.phase === 'menu' || S.phase === 'page';
      const e = S.edit ? S.lay[S.edit].puck : early ? S.lay.home.puck : S.lay.set.puck;
      Z.home(W.well, S.phase === 'page' ? pageRest() : S.phase === 'menu' ? menuRest() : at(e));
      if (S.phase === 'home') Z.size = e.w * unit();
    }
    W.size(w, h);
    if (!same) redraw();
  };
  Z.home(SITE.home, at(S.lay.home.puck));
  W.lines = 0;
  W.reveal = W.revealTo = 40;
  Z.r = S.lay.home.puck.r;
  startUi();
  startClock();
  bindPuck();

  /** 先に出しておいた玉（index.html の #neo-boot）があるか */
  const { dataset } = document.documentElement;
  const booted = 'neoBoot' in dataset;
  const ready = () => {
    requestAnimationFrame(() => delete dataset.neoBoot);
    // 旧デザインで計っていた・計ったままアプリを閉じていたら、計測の画面から
    if (currentRun()) follow(true);
    else if (b.view() !== 'main') onView(b.view());
  };
  root = createRoot(host.querySelector('.n-app')!, { onUncaughtError: stop });
  root.render(
    <Guard fail={stop}>
      <App ready={ready} />
    </Guard>,
  );
  size();
  if (!still && !currentRun()) {
    // はじめの1回だけ、玉が置かれて波が広がる
    if (!booted) Z.pop = 0.2;
    W.lines = 0.5;
    W.reveal = 900;
    W.revealTo = 40;
    W.wave(0, 0, 0.5, 1000);
  }

  // ---- 中身が変わったら描き直す ----
  const listen = (type: string, f: (e: Event) => void, to: EventTarget = document) => {
    to.addEventListener(type, f);
    off.push(() => to.removeEventListener(type, f));
  };
  let queued = 0;
  /** 続けて来たら1回にまとめる */
  const soon = () => {
    queued ||= requestAnimationFrame(() => {
      queued = 0;
      redraw();
    });
  };
  off.push(() => cancelAnimationFrame(queued));
  listen(RUN_CHANGE, () => follow());
  listen(VIEW_CHANGED, (e) => onView((e as CustomEvent<OldView>).detail));
  listen(GROUP_HOME, () => S.page === 'old' && S.old === 'group' && groupAtTop() && openPage('group'));
  listen(MY_HOME, () => S.page === 'old' && S.old === 'my' && myAtTop() && openPage('my'));
  for (const t of [GUMI_CHANGE, MATERIAL_CHANGE, SESSIONS_CHANGE, USER_CHANGE, 'style:show', 'inbox:change']) listen(t, soon);
  off.push(onStoreChange(soon));
  listen('visibilitychange', () => {
    if (document.hidden) return;
    W.wake();
    soon();
  });
  // 統計の「＋ 時間を入力して記録」は、新デザインの手入力へ
  listen('neo:manual', (e) => openMan((e as CustomEvent<number | undefined>).detail));
  listen('resize', size, window);
  const ro = new ResizeObserver(size);
  ro.observe(host);
  off.push(() => ro.disconnect());

  if (calm && move === null)
    window.setTimeout(() => {
      if (!host) return;
      toast('動きを減らす設定なので、止めています', {
        label: '動かす',
        run: () => {
          setStill(false);
          W.wake();
        },
      });
    }, 900);
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__neo = { S, W, Z, M, set };
}

export function unmount(): void {
  off.forEach((f) => f());
  off = [];
  returnViews();
  root?.unmount();
  root = null;
  W?.destroy();
  host?.remove();
  host = null;
  document.documentElement.removeAttribute('data-neo-move');
  document.documentElement.removeAttribute('data-neo-phase');
}
