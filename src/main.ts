import { refreshUnique, refundRetiredUnique } from './unique';
import { installHold } from './ui/hold';
import './style.css';
import { DESIGN_CHANGE, initSwitchButton, isNew, prepareDesign, startDesign, switchDesign } from './design';
import { VIEW_CHANGED } from './neo/bridge';
import { registerSW } from 'virtual:pwa-register';
import { initPomodoroPage } from './pages/pomodoro';
import { initSettingsPage } from './pages/settings';
import { openExamsTab, renderStats } from './pages/stats';
import { EXAMS_CHANGE, examToRestore, openExam } from './pages/exams';
import { initStopwatchPage } from './pages/stopwatch';
import { initTimerPage } from './pages/timer';
import { initCloud } from './cloud';
import { api, setApi } from './cloud/api';
import { SHOW_VIEW, groupRetap, initGroupPage, openGroupScreen } from './pages/group';
import { authScreen } from './pages/group/account';
import { initRun } from './run';
import { initStylePage, setTag } from './pages/style';
import { GRANTS_CHANGE } from './grants';
import { tagById } from './tags';
import { initEventPage } from './pages/event';
import { applyFesChrome, loadFesFinal } from './pages/fes';
import { installSfx } from './sfx';
import { installTagSlide } from './ui/tagslide';
import { installMusic } from './music';
import { maybeFesIntro } from './pages/fes-intro';
import { maybeNewTagsIntro } from './pages/newtags-intro';
import { watchClosingIntro } from './pages/closing-intro';
import { seasonsClosed } from './seasons';
import { fesClaimable } from './fes';
import { initMyPage, myAch, myHome } from './pages/my';
import { openMaterials } from './pages/material';
import { STORE_SHOW, initStorePage, openShop } from './pages/store';
import { RANK_SHOW, initRankPage } from './pages/rank';
import { RANK_CHANGE, initRankFlow, unseenResult } from './rankflow';
import { initRunCfgPage, openRunCfg, runCfgFrom } from './pages/runcfg';
import { initMeButtons, refreshMeButtons, resetMeProfile } from './pages/mebtn';
import type { MenuHooks } from './pages/menu';
import { USER_CHANGE } from './cloud/account';
import { SESSIONS_CHANGE } from './pages/manual';
import { claimableAchievements } from './achievements';
import { claimableTiers } from './events';
import { GUMI_CHANGE, fmtGumi, loginStatus, pendingStudyBonus } from './gumi';
import { unseenNews } from './news';
import { openNewsPage } from './pages/news-page';
import { PLANS_CHANGE } from './planbook';
import { initBgFx } from './bgfx-app';
import { presents } from './presents';
import { openPresents } from './pages/presents';
import { claimableQuests } from './quests';
import { applyStyle } from './styles';
import { onStoreChange, requestPersistence } from './store';
import { armTilt } from './tilt';
import { attachNavPill } from './ui/navpill';
import { haptic } from './ui/haptic';
import { installNavIcons } from './ui/navicons';
import { $, html } from './ui/dom';
import { toast } from './ui/toast';

type ViewName = 'main' | 'stats' | 'group' | 'event' | 'rank' | 'store' | 'my' | 'style' | 'runcfg' | 'settings';
/** 下のメニューにあるタブ */
// 2026-12-15：ストアをランクに入れ替えた（ユーザーの指示。ストアはロビーができるまで ≡ のメニューから）
const TABS: ViewName[] = ['main', 'stats', 'group', 'event', 'rank'];
/** 下のメニューのどれを光らせるか（計測画面は開いたところ。ストア・ジャンルの一覧・マイページ・設定はどれも光らせない） */
const litOf = (name: ViewName): ViewName | '' =>
  name === 'runcfg' ? (runCfgFrom() === 'main' ? 'main' : '') : TABS.includes(name) ? name : '';

// 前に新デザインを選んでいたら、旧デザインの画面を一瞬も出さない（2026-12-25）
prepareDesign();

// 効果音（最初のタップで準備する・ボタンの音）
installSfx();
installHold();
// 入りきらないタグを左右に動かす
installTagSlide();
// ロビーの音楽（計測中の画面以外）
installMusic();

// オフラインでも動くようにする。新しい版を公開したら自動で入れ替わる
registerSW({ immediate: true });
// 前の版で別に保存していた新デザインのファイル（いまはほかのファイルと一緒に保存する）
void globalThis.caches?.delete('neo').catch(() => undefined);
requestPersistence();

// シーズンとランクは 2026-12-31 で終わり（2026-12-24、ユーザーの指示）。1/1 からは下のメニューにランクを出さない
if (seasonsClosed()) document.querySelector('nav button[data-view="rank"]')?.remove();

const views = document.querySelectorAll<HTMLElement>('.view');
const navButtons = document.querySelectorAll<HTMLElement>('nav button');
const pager = $('#pager');
const dots = $('#dots');
const statsView = $('.view[data-view="stats"]');
let current: ViewName = 'main';
/** 最後に開いていたタブ（マイページを閉じたら戻る） */
let lastTab: ViewName = 'main';

// ---- 3つのモードのページ ----

const refreshPomodoro = initPomodoroPage($('.page[data-mode="pomodoro"]'));
const refreshTimer = initTimerPage($('.page[data-mode="timer"]'));
const refreshStopwatch = initStopwatchPage($('.page[data-mode="stopwatch"]'));

/** 前に知らせた時点の、受け取れる勉強ボーナス（増えたときだけ知らせる） */
let lastStudyPending = pendingStudyBonus();

/** 記録が変わったとき（計測の終了・読み込み・全消去）に表示を更新する。 */
function refreshAll(): void {
  // バックアップから設定を取り込んだときなどに、テーマと模様も合わせる
  void applyStyle();
  refreshPomodoro();
  refreshTimer();
  refreshStopwatch();
  if (current === 'stats') renderStats(statsView);
  // 累計3時間ごとの勉強ボーナス：たまったら知らせる（受け取りは時計タブの右上の🎁から。2026-12-08）
  const pending = pendingStudyBonus();
  const added = pending - lastStudyPending;
  if (added > 0) window.setTimeout(() => toast(`勉強ボーナス +${fmtGumi(added)}グミが届きました`, { label: '受け取る', run: openPresents }), 2600);
  lastStudyPending = pending;
  updateBadges();
}

$('.runcfg-btn').onclick = () => openRunCfg('main');
$('.login-btn').onclick = () => openPresents();
initSwitchButton($('.design-btn'));
// 時間を入力して記録した・記録を消した
document.addEventListener(SESSIONS_CHANGE, refreshAll);
// 新デザインで変えた時間・教材を、旧デザインの時計のページにも出す
document.addEventListener(DESIGN_CHANGE, () => isNew() || refreshAll());
document.addEventListener('post:failed', (e) => toast((e as CustomEvent<string>).detail));

/**
 * ページを1つ用意する。そのページで失敗しても、ほかのページとタイマーは動くようにする
 * （2026-12-25：ストアの用意で止まって、アプリ全体が何も反応しなくなったことがある）
 */
function setup(name: string, run: () => void): void {
  try {
    run();
  } catch (e) {
    console.error(`${name}を用意できませんでした`, e);
  }
}

const openLogin = () => openGroupScreen((n) => authScreen(n, 'login'));
const settingsView = $('.view[data-view="settings"]');
setup('設定', () => initSettingsPage(settingsView, refreshAll));
settingsView.prepend(html('<button type="button" class="view-back" aria-label="戻る">‹</button>'));
// 設定の戻る先（マイページから開いたらマイページ、左上のメニューから開いたら元のタブ）
let settingsBack: ViewName = 'my';
$('.view-back', settingsView).onclick = () => showView(settingsBack);
setup('スタイル', () => initStylePage($('.view[data-view="style"]')));
setup('ストア', () => initStorePage($('.view[data-view="store"]'), () => showView(lastTab)));
setup('ランク', () => initRankPage($('.view[data-view="rank"]'), openLogin));
setup('計測画面の設定', () => initRunCfgPage($('.view[data-view="runcfg"]'), () => showView(runCfgFrom())));
setup('ホーム', () => initEventPage($('.view[data-view="event"]'), openLogin));
// フェス：いちばん上を流れる帯と、下のメニューのホームを「フェス」に（1分ごとに見直す）
applyFesChrome();
setInterval(() => {
  applyFesChrome();
  maybeFesIntro();
  closeRankTab();
}, 60 * 1000);
// 期間中にはじめて開いたときの全画面のお知らせ（画面が出てから）
setTimeout(maybeFesIntro, 900);
// シーズンとランクを閉じるお知らせ（1人1回。2026-12-24）
watchClosingIntro(openPresents);
// 新しいタグのお知らせ（ストアを開いたとき1回だけ。2026-12-08）
document.addEventListener(STORE_SHOW, () => window.setTimeout(maybeNewTagsIntro, 450));
initMyPage($('.view[data-view="my"]'), {
  openLogin,
  openView: (name) => {
    if (name === 'settings') settingsBack = 'my';
    showView(name);
  },
  close: () => showView(lastTab),
});
// 左上のメニュー（≡。2026-12-07 から。前は自分のアイコンとランキング）
const menuHooks: MenuHooks = {
  store: () => {
    openShop();
    showView('store');
  },
  my: () => {
    myHome();
    showView('my');
  },
  ranking: () => void import('./pages/ranking').then((m) => m.openRanking()),
  news: () => openNewsPage(),
  ach: () => {
    myAch();
    showView('my');
  },
  materials: () => openMaterials('manage'),
  runcfg: () => openRunCfg('main'),
  settings: () => {
    settingsBack = lastTab;
    showView('settings');
  },
  design: () => switchDesign('new'),
};
initMeButtons(
  (['main', 'stats', 'event', 'rank'] as const).map((v) => $(`.view[data-view="${v}"]`)),
  menuHooks,
);
document.addEventListener(USER_CHANGE, resetMeProfile);
// 取りやめた★6 のタグを引いていたら、かけらを返す（2026-12-08）
refundRetiredUnique();
document.addEventListener(GUMI_CHANGE, () => refundRetiredUnique());
// 世界で1人だけのタグの持ち主（ログインしたとき・起動したとき。書けていない分もここで書く）
document.addEventListener(USER_CHANGE, () => setTimeout(() => void refreshUnique(), 3000));
// 終わったフェスの確定した結果（結果発表の演出・あとから受け取る報酬）
document.addEventListener(USER_CHANGE, () => setTimeout(() => void loadFesFinal().then(maybeFesIntro), 2000));
// 背景のアニメーションは、テーマを反映する前につなぐ（反映したら動き出す）
initBgFx();
void applyStyle();
// 背景のベースカラーなどを変えたとき・ほかの端末から設定が届いたとき
onStoreChange((c) => c.kind === 'state' && void applyStyle());
document.addEventListener('material:change', refreshAll);
// 定期テストの振り返りを直したら、統計（テスト）を開いていれば描き直す
document.addEventListener(EXAMS_CHANGE, () => {
  if (current === 'stats') renderStats(statsView);
});
// 予定が変わったら、統計（カレンダー）を開いていれば描き直す
document.addEventListener(PLANS_CHANGE, () => {
  if (current === 'stats') renderStats(statsView);
});
initRun(refreshAll);

// ---- グループとバックアップ ----
// 開発中は ?fake（ログイン前）・?fake=in（ログイン後）で、Firebase につながずに偽のデータで画面を確かめる
const fake = import.meta.env.DEV ? new URLSearchParams(location.search).get('fake') : null;
const cloudReady =
  fake !== null
    ? import('./cloud/fake').then((m) => setApi(m.makeFakeApi(fake === 'in', api)))
    : Promise.resolve(initCloud(refreshAll));
void cloudReady.then(() => initGroupPage($('.view[data-view="group"]'), $('.view[data-view="settings"]')));
// ランク（結果を決める・時間を送る。ログインしたとき・記録が増えたとき・アプリに戻ったとき）
void cloudReady.then(() => initRankFlow());
document.addEventListener(RANK_CHANGE, () => updateBadges());

armTilt();

// ---- ダブルタップ対策 ----
// iPhone のホーム画面アプリでは、何もないところをダブルタップすると画面全体がずれて、
// ボタンの反応する位置までずれてしまうことがある。ボタン以外でのダブルタップを無効にする。
let lastTouchEnd = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const now = Date.now();
    const target = e.target instanceof Element ? e.target : null;
    const interactive = target?.closest('button, input, .drum, .presets, .lap-list');
    if (now - lastTouchEnd < 350 && !interactive) e.preventDefault();
    lastTouchEnd = now;
  },
  { passive: false },
);
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---- 下のメニュー ----

/**
 * 下のメニューのタブどうしを切り替えたとき、横にすべりながらフェードで入れ替える（2026-12-10、ユーザーの希望）。
 * Web Animations で動かすので、開いたページの描画が重くてもカクつかない
 */
const TAB_ORDER = [...navButtons].map((b) => b.dataset.view as ViewName);
const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
function slideViews(from: ViewName, to: ViewName): void {
  const a = TAB_ORDER.indexOf(litOf(from) as ViewName);
  const b = TAB_ORDER.indexOf(litOf(to) as ViewName);
  if (reduceMotion || a < 0 || b < 0 || a === b || typeof document.body.animate !== 'function') return;
  const dir = b > a ? 1 : -1;
  const inEl = document.querySelector<HTMLElement>(`.view[data-view="${to}"]`);
  const outEl = document.querySelector<HTMLElement>(`.view[data-view="${from}"]`);
  // 2026-12-13（ユーザーの指摘「一回黒を通るから騒がしい」）：前のページはすぐ消して、次のページをそのまま出す。
  // 暗くはせず、次のページを少しだけ横からすべり込ませる
  for (const el of [inEl, outEl]) el?.getAnimations().forEach((x) => x.cancel());
  inEl?.animate([{ transform: `translate3d(${dir * 12}px,0,0)` }, { transform: 'none' }], {
    duration: 200,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  });
}

/** quiet：切り替えのアニメーションをしない（下のメニューをなぞって離したとき。見本から入れかえる動きは呼ぶ側） */
function showView(name: ViewName, quiet = false): void {
  if (name !== current && !quiet && !isNew()) slideViews(current, name);
  current = name;
  if (TABS.includes(name)) lastTab = name;
  updateBadges(); // 左上のメニューの赤い点なども、開くたびに見直す
  const lit = litOf(name);
  views.forEach((v) => v.classList.toggle('active', v.dataset.view === name));
  navButtons.forEach((b) => {
    if (b.dataset.view === lit) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  dots.classList.toggle('hide', name !== 'main');
  if (name === 'stats') renderStats(statsView, true); // メニューから開いたら今週に戻す
  if (name === 'settings') document.dispatchEvent(new CustomEvent('settings:show'));
  if (name === 'group') document.dispatchEvent(new CustomEvent('group:show'));
  if (name === 'style') document.dispatchEvent(new CustomEvent('style:show'));
  if (name === 'event') document.dispatchEvent(new CustomEvent('event:show'));
  if (name === 'my') document.dispatchEvent(new CustomEvent('my:show'));
  if (name === 'store') document.dispatchEvent(new CustomEvent(STORE_SHOW));
  if (name === 'rank') document.dispatchEvent(new CustomEvent(RANK_SHOW));
  if (name === 'runcfg') document.dispatchEvent(new CustomEvent('runcfg:show'));
  updateBadges();
  document.dispatchEvent(new CustomEvent(VIEW_CHANGED, { detail: name })); // 新デザイン（src/neo）が見る
}
/** 開いたまま 1/1 になったとき：ランクのタブを消す（なぞっている途中なら次の1分で） */
function closeRankTab(): void {
  const b = document.querySelector('nav button[data-view="rank"]');
  if (!b || drag || !seasonsClosed()) return;
  if (lastTab === 'rank') lastTab = 'main';
  if (current === 'rank') showView('main');
  b.remove();
  window.dispatchEvent(new Event('resize')); // 下のメニューの丸の位置を測り直す
  if (current === 'event') document.dispatchEvent(new CustomEvent('event:show'));
}
document.addEventListener(SHOW_VIEW, (e) => showView((e as CustomEvent<ViewName>).detail));
// 下のメニューの丸：指でなぞって選べる・速さで伸びてぷよっと揺れる（2026-12-10。src/ui/navpill.ts）
// なぞっているあいだは、指の位置でページを薄くして横にずらす（2026-12-10、ユーザーの指示）。
// - ずれ：項目のまん中で 0、隣との境目で画面の 12%（前のページは反対側へ、次のページは進む側から）
// - 濃さ：ページのまん中からの距離 e（項目いくつぶん）で決める。境目（e＝0.5）をこえた少し先（e＝0.68）まで前のページがかすかに残り、
//   その先で消える。次のページは境目から出てくる。濃さの変わり方は、入りが短く抜けが長いゆるいイーズ
const SWEEP_SHIFT = 0.12;
const SWEEP_FADE = 0.68;
/** 3次ベジェのイーズ（CSS の cubic-bezier と同じ）。x → y */
function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const bx = (t: number) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
  const by = (t: number) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 18; k++) {
      const m = (lo + hi) / 2;
      if (bx(m) < x) lo = m;
      else hi = m;
    }
    return by((lo + hi) / 2);
  };
}
const sweepEase = bezier(0.3, 0, 0.4, 1);
/**
 * 濃さは、指の位置から決めた値をなめらかに追う（2026-12-13、ユーザーの気づき：Claude のアプリは暗くなるのに時間がかかる。
 * だから一気になぞってもチカチカせず、すぐ戻ってきても真っ暗になっていない）。
 * 暗くなるときはゆっくり、明るくなるときは速く（時定数）
 */
const FADE_DOWN = 110; // 2026-12-13：170 → 110（ユーザー「ちょいゆっくりすぎ」）
const FADE_UP = 60;
/**
 * 横のずれ（2026-12-13、ユーザーの希望。案A と案B の両方）：
 * - 離れたばかりのページは 0.2 秒その場で止める。0.2 秒以内に戻ってきたら、戻ってからも 0.2 秒止める
 *   （すぐ戻ったときに「横へ行ってから戻る」動きにならない）。0.2 秒すぎたら指の位置に合わせてずれる（なめらかにつなぐ）
 * - 新しく出るページ（見本）は、止めずに、指の位置に応じた横の位置から出る（前のアイコンの流れとつながる）
 */
const SHIFT_HOLD = 200;
const SHIFT_TAU = 70;
interface Paint {
  op: number;
  t: number;
  /** 今の横のずれ（px）。NaN なら次に描くとき指の位置どおりの所から */
  x: number;
  /** 見えはじめた・離れた時刻と、そのときのずれ */
  since: number;
  hold: number;
}
const shownOp = new WeakMap<HTMLElement, Paint>();
/** ページが見えはじめた・離れたときに呼ぶ（fresh：新しく出すページ。濃さ 0・ずれ 0 から） */
function markPaint(v: HTMLElement, fresh = false): void {
  const now = performance.now();
  const was = shownOp.get(v);
  if (fresh || !was) shownOp.set(v, { op: fresh ? 0 : 1, t: now, x: Number.NaN, since: -Infinity, hold: 0 });
  else shownOp.set(v, { ...was, since: now, hold: was.x });
}
/** 止めずに、指の位置に合わせて動かす */
function freePaint(v: HTMLElement): void {
  const was = shownOp.get(v);
  if (was) shownOp.set(v, { ...was, since: -Infinity });
}
/** その項目のページを、指の位置 p にあわせて描く。見えなくなったら false */
function sweepPaint(v: HTMLElement, i: number, p: number): boolean {
  const e = Math.abs(p - i);
  // 見本（アイコンだけ）は、見える幅を 1.5 倍に（2026-12-13、ユーザーの希望。そのぶん横にも長く動く）
  const fade = v.classList.contains('view-ph') ? SWEEP_FADE * 1.5 : SWEEP_FADE;
  const target = 1 - sweepEase(e / fade);
  const now = performance.now();
  const was = shownOp.get(v) ?? { op: target, t: now, x: 0, since: now, hold: 0 };
  const dt = now - was.t;
  const op = target + (was.op - target) * Math.exp(-dt / (target < was.op ? FADE_DOWN : FADE_UP));
  const aim = now - was.since < SHIFT_HOLD ? was.hold : -(p - i) * 2 * SWEEP_SHIFT * v.clientWidth;
  const x = Number.isNaN(was.x) ? aim : aim + (was.x - aim) * Math.exp(-dt / SHIFT_TAU);
  shownOp.set(v, { ...was, op, t: now, x });
  v.style.opacity = op.toFixed(3);
  v.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
  return target > 0 || op > 0.004;
}
/** なぞっている途中で離れたページ（ゆっくり暗くなりながら残る。いくつでも） */
let ghosts: { v: HTMLElement; i: number }[] = [];
function hideGhost(g: { v: HTMLElement }, fade = false): void {
  const done = () => {
    g.v.classList.remove('leaving');
    if (g.v.classList.contains('view-ph')) g.v.classList.remove('on');
    // 元のページは、なぞっているあいだは隠したまま
    else if (drag && g.v === drag.originEl) {
      g.v.style.opacity = '0';
      return;
    }
    g.v.style.opacity = '';
    g.v.style.transform = '';
  };
  if (!fade || typeof g.v.animate !== 'function') return done();
  g.v.animate([{ opacity: g.v.style.opacity || '0' }, { opacity: '0' }], { duration: 120, easing: 'ease-out' }).onfinish = done;
}
const tabIndexOf = (name: ViewName) => TAB_ORDER.indexOf(litOf(name) as ViewName);
// ---- なぞっているあいだの見本（2026-12-13、ユーザーの希望。Claude のアプリのように） ----
// なぞり始めたタブ以外は、本物のページを開かずに「アイコンだけの見本」を出す
// （一気になぞってもチカチカしない・通りすぎるだけの重いページを作らない）。
// 指を離したところのタブを、そこで本当に開く（見本と同じ濃さ・位置から、本物のページに入れかわる）
interface Drag {
  origin: ViewName;
  originEl: HTMLElement;
  shown: ViewName;
  el: HTMLElement;
}
let drag: Drag | null = null;
const placeholders = new Map<ViewName, HTMLElement>();
function placeholder(name: ViewName): HTMLElement {
  let el = placeholders.get(name);
  if (!el) {
    el = document.createElement('div');
    el.className = 'view-ph';
    el.setAttribute('aria-hidden', 'true');
    document.querySelector('.views')!.append(el);
    placeholders.set(name, el);
  }
  // アイコンはそのときのもの（フェスの旗など）。動きと id は外す
  const icon = document.querySelector(`nav button[data-view="${name}"] .ni-fill`)?.cloneNode(true) as SVGElement | undefined;
  const box = document.createElement('span');
  box.className = 'ph-icon';
  if (icon) {
    icon.querySelectorAll('[data-play]').forEach((a) => a.remove());
    icon.removeAttribute('class');
    box.append(icon);
  }
  el.replaceChildren(box);
  return el;
}
function previewTab(name: ViewName): void {
  if (!drag || name === drag.shown) return;
  const back = ghosts.findIndex((g) => g.v === (name === drag!.origin ? drag!.originEl : placeholders.get(name)));
  // まだ暗くなりきっていないページに戻ってきたら、その濃さから続ける
  const el = back >= 0 ? ghosts.splice(back, 1)[0].v : name === drag.origin ? drag.originEl : placeholder(name);
  if (back < 0) {
    el.getAnimations().forEach((x) => x.cancel());
    el.style.opacity = '0';
    markPaint(el, true);
  } else if (performance.now() - (shownOp.get(el)?.since ?? -Infinity) < SHIFT_HOLD) markPaint(el);
  else freePaint(el);
  // 見本（アイコン）どうしは同じ画面に出さない：前の見本はすぐ消す（2026-12-13、ユーザーの希望）
  if (el.classList.contains('view-ph'))
    ghosts = ghosts.filter((g) => !g.v.classList.contains('view-ph') || (hideGhost(g), false));
  const prev = drag.el;
  prev.classList.add('leaving');
  if (prev.classList.contains('view-ph') && el.classList.contains('view-ph')) hideGhost({ v: prev });
  else {
    markPaint(prev);
    ghosts.push({ v: prev, i: tabIndexOf(drag.shown) });
  }
  el.classList.remove('leaving');
  el.classList.add('on');
  drag.shown = name;
  drag.el = el;
}
function finishDrag(): void {
  const d = drag;
  drag = null;
  if (!d) return;
  ghosts.forEach((g) => hideGhost(g, true));
  ghosts = [];
  const from = { opacity: d.el.style.opacity || '1', transform: d.el.style.transform || 'none' };
  const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
  let v: HTMLElement | null = d.originEl;
  if (d.shown !== d.origin) {
    // 見本を消して、本物のページをその濃さ・位置から出す
    d.el.classList.remove('on');
    d.el.style.opacity = '';
    d.el.style.transform = '';
    d.originEl.style.opacity = '';
    d.originEl.style.transform = '';
    showView(d.shown, true);
    v = document.querySelector<HTMLElement>('.view.active');
  }
  if (!v) return;
  v.style.opacity = '';
  v.style.transform = '';
  if (typeof v.animate === 'function' && (from.opacity !== '1' || from.transform !== 'none'))
    v.animate([from, { opacity: '1', transform: 'none' }], { duration: 240, easing: ease });
}
const navEl = $('nav');
attachNavPill(
  navEl,
  (b) => {
    // なぞっているあいだは見本だけ。押したとき・離したあとは本物
    if (drag && navEl.classList.contains('pill-sweep')) previewTab(b.dataset.view as ViewName);
    else b.click();
  },
  undefined,
  haptic,
  (p) => {
    if (p === null) return finishDrag();
    if (!drag) {
      // 元のタブ＝なぞり始めた時点で開いていたタブ（ほかのタブに指を置いても、離すまでは開かないので今のタブ）
      const el = document.querySelector<HTMLElement>('.view.active');
      if (!el) return;
      drag = { origin: current, originEl: el, shown: current, el };
      shownOp.set(el, { op: 1, t: performance.now(), x: 0, since: -Infinity, hold: 0 });
    }
    sweepPaint(drag.el, tabIndexOf(drag.shown), p);
    ghosts = ghosts.filter((g) => sweepPaint(g.v, g.i, p) || (hideGhost(g), false));
  },
);
installNavIcons(navEl);
navButtons.forEach((b) => {
  b.onclick = () => {
    const to = b.dataset.view as ViewName;
    // グループを開いているときにもう一度押したら、今のグループのタイムラインへ
    if (to === 'group' && current === 'group') return groupRetap();
    showView(to);
  };
});

// ---- 下のメニューのしるし（受け取れるグミ・新しいお知らせ） ----

function setBadge(view: ViewName, on: boolean): void {
  const b = document.querySelector<HTMLElement>(`nav button[data-view="${view}"]`);
  if (!b) return;
  let dot = b.querySelector('.nav-dot');
  if (on && !dot) b.append((dot = html('<span class="nav-dot" aria-hidden="true"></span>')));
  if (!on) dot?.remove();
  const base = b.getAttribute('aria-label')!.replace(/（.*）$/, '');
  b.setAttribute('aria-label', on ? `${base}（受け取れるものがあります）` : base);
}

function updateBadges(): void {
  try {
    $('.login-dot').hidden = loginStatus().claimed && presents().length === 0;
    setBadge('event', !loginStatus().claimed || claimableQuests() + claimableTiers() + unseenNews() > 0 || fesClaimable());
    refreshMeButtons(claimableAchievements().length + unseenNews() > 0);
    setBadge('rank', !!unseenResult());
  } catch (e) {
    console.warn(e);
  }
}
document.addEventListener(GUMI_CHANGE, updateBadges);
// 古参タグなどを受け取ったとき
document.addEventListener(GRANTS_CHANGE, (e) => {
  const got = (e as CustomEvent<string[]>).detail ?? [];
  const t = tagById(got[0]);
  if (t) toast(`「${t.name}」タグを受け取りました！`, { label: '付ける', run: () => void setTag(t.id) });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') updateBadges(); // 日付が変わったとき
});

// ---- 横スワイプ ----

function updateDots(): void {
  const index = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
  [...dots.children].forEach((d, i) => d.classList.toggle('on', i === index));
}
pager.addEventListener('scroll', updateDots, { passive: true });

// 最初は中央（タイマー）を表示する
pager.scrollLeft = pager.clientWidth;
updateDots();
showView('main');

// 定期テストの振り返りを開いたままアプリを離れていたら（タスクキルしても）、30分以内ならそのまま開き直す
const restoreExam = examToRestore();
if (restoreExam) {
  openExamsTab();
  showView('stats');
  openExam(restoreExam.id, restoreExam.y);
}

// ---- 旧デザインと新デザイン（2026-12-25） ----
startDesign({ view: () => current, showView, menu: menuHooks, openLogin, openPresents });
