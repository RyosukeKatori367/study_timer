// 計測中の画面。4つのモード（タイマー／ストップウォッチ／ポモドーロ2種）で
// 同じ画面を使い回し、モードごとに表示する中身だけ変える。

import { play } from './audio';
import { isNew } from './design';
import {
  changeMaterialFrom,
  cycleRemaining,
  cycleView,
  elapsed,
  finishAll,
  isRunning,
  materialAt,
  lap,
  pause,
  resume,
  timerRemaining,
  totalElapsed,
  lapEndView,
  LEAVE_MIN_MS,
  markBack,
  markLeft,
  usesLapNumbers,
  newRun,
  type Run,
  type Session,
} from './engine';
import { addSession, clearRun, currentMaterialId, getSessions, loadRun, materialName, removeSession, saveRun, setNextLap, settings } from './store';
import { studyDayStart } from './summary';
import { getTilt, onTiltChange, tiltOnStart } from './tilt';
import { HOUR, fmtElapsed, fmtHM, fmtLap, fmtRemain, pad2 } from './time';
import { $, html, setText } from './ui/dom';
import { type Ring } from './ui/ring';
import { bigHtml, createFace, faceById, type FaceId } from './ui/faces';
import { toast } from './ui/toast';
import { count, nth, unitFor } from './units';
import { materialThumb, pickMaterial } from './pages/material';
import { onAwakeBlocked, retryAwake, setAwake } from './wakelock';

const HOLD_MS = 600; // finish を押し続ける時間（押し間違い防止）
const TICK_MS = 200;

let run: Run | null = null;
let onExit: () => void = () => undefined;
let ticker: number | undefined;
let lastPhase = '';
let renderedLaps = -1;

let root: HTMLElement;
let app: HTMLElement;
let ring: Ring;
let face: FaceId | '' = '';
let lastBig = '';
let lastMat = '';
let el: {
  kicker: HTMLElement;
  titleA: HTMLElement;
  titleB: HTMLElement;
  big: HTMLElement;
  sub: HTMLElement;
  info: HTMLElement;
  infoLabels: HTMLElement[];
  infoValues: HTMLElement[];
  btnFinish: HTMLButtonElement;
  btnStop: HTMLButtonElement;
  btnLap: HTMLButtonElement;
  zenNext: HTMLButtonElement;
  zenNextNo: HTMLElement;
  laps: HTMLElement;
  lapList: HTMLElement;
  lapNumber: HTMLElement;
  lapPre: HTMLElement;
  lapSuf: HTMLElement;
  lapTotal: HTMLElement;
  pomoMat: HTMLElement;
};

export const isActive = (): boolean => run !== null;

// ---- 新デザイン（src/neo）から使う口（2026-12-25） ----
// 計測の中身（時刻・音・画面をつけたまま・記録）は旧デザインと同じここで動かし、画面だけ新デザインが描く。
// そのあいだ旧デザインの計測画面（#run）は、出ていることにしたまま CSS で見えなくしてある（計測中かどうかを #run で見ている所が多いため）

/** 計測が変わった（始めた・止めた・終わった・教材を変えた） */
export const RUN_CHANGE = 'run:change';
const changed = (): void => void document.dispatchEvent(new CustomEvent(RUN_CHANGE));

/** いまの計測（なければ null。書きかえない） */
export const currentRun = (): Readonly<Run> | null => run;

/** 一時停止・再開 */
export function toggleRun(): void {
  if (!run) return;
  const now = Date.now();
  if (isRunning(run)) pause(run, now);
  else resume(run, now);
  persist(run);
  render();
  changed();
}

/** 終わって記録する */
export const finishRun = (): void => end();

/** 計測中の教材を変える。ポモドーロは、作業中なら今のセットから、休憩中なら次のセットから */
export function setRunMaterial(id: string | null): void {
  if (!run) return;
  if (run.mode === 'pomoCycle') {
    const v = cycleView(run, Date.now());
    changeMaterialFrom(run, v.phase === 'work' ? v.set : v.set + 1, id ?? undefined);
  } else if (id) run.material = id;
  else delete run.material;
  persist(run);
  render();
  changed();
}

/** まちがえて終わったとき：入れた記録を消して、続きから計る */
function reopen(r: Run, ids: string[]): void {
  if (run) return;
  document.getElementById('compose')?.remove(); // 投稿の画面が出ていたら閉じる
  ids.forEach((id) => removeSession(id));
  run = r;
  persist(r);
  show();
  onExit();
  changed();
}

/** 見本（計測画面の設定から）。保存も記録もしない */
let demo = false;

/** 計測中の状態を保存する（見本のときは保存しない） */
function persist(r: Run): void {
  if (!demo) saveRun(r);
}

/** 計測画面の見本を全画面で出す（25分ほど計ったところ）。× で閉じる */
export function previewRun(mode: 'stopwatch' | 'timer'): void {
  if (run) return;
  const now = Date.now();
  const lapOn = settings.lapOn;
  const laps = lapOn ? (mode === 'timer' ? [600000, 584000] : [751000, 584000]) : [];
  const cur = lapOn ? 192000 : mode === 'timer' ? 792000 : 1527000;
  const sum = laps.reduce((a, b) => a + b, 0) + cur;
  const material = currentMaterialId();
  const r = newRun(mode, now - sum, {
    laps,
    acc: 0,
    resumedAt: now - cur,
    spans: [],
    durationMs: mode === 'timer' ? (lapOn ? 600000 : 1800000) : 0,
    ...(material ? { material } : {}),
    ...(lapOn ? {} : { noLap: true }),
  });
  demo = true;
  run = r;
  show();
}

/**
 * 「時間だけ」の計測画面（設定の計測画面。2026-12-10、ユーザーの希望）：ふだんは時間だけ大きく出して、
 * 画面をタップするとメニュー（見出し・情報・ボタン）が出る。4秒さわらなければ消える。止めているあいだは出しっぱなし
 */
/** 時間だけの見た目（.zen）にするか：時間だけの設定で、メニューを出していない・止めていない。
 *  切り替えは View Transition で、時間がまん中の大きい場所と、ふだんの場所のあいだをなめらかに動く */
function syncZen(animate = true): void {
  const zen = root.classList.contains('focus') && !root.classList.contains('menu') && !root.classList.contains('paused');
  if (zen === root.classList.contains('zen')) return;
  const go = () => root.classList.toggle('zen', zen);
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (animate && doc.startViewTransition && !root.hidden && !still && !isNew()) doc.startViewTransition(go);
  else go();
}

function bindFocusMenu(): void {
  let timer = 0;
  let swallow = false;
  const hideLater = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      root.classList.remove('menu');
      syncZen();
    }, 4000);
  };
  root.addEventListener(
    'pointerdown',
    (e) => {
      if (!root.classList.contains('focus')) return;
      // 「時間だけ」の next は、メニューを出さずにそのまま押せる
      if ((e.target as Element).closest('.zen-next')) return;
      const shown = root.classList.contains('menu') || root.classList.contains('paused');
      if (!shown) {
        // 1回目のタップはメニューを出すだけ（下にあるボタンを押さない）
        root.classList.add('menu');
        syncZen();
        hideLater();
        swallow = true;
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      const onUi = (e.target as Element).closest('button, .lap-list, .run-info, .run-head, .pomo-mat');
      if (onUi) return hideLater();
      if (root.classList.contains('paused')) return;
      root.classList.remove('menu');
      syncZen();
      swallow = true;
    },
    true,
  );
  root.addEventListener(
    'click',
    (e) => {
      if (!swallow) return;
      swallow = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
}

export function initRun(exit: () => void): void {
  onExit = exit;
  root = $('#run');
  app = $('#app');
  root.append(
    // 記録せずにやめる（押し間違えないように、確かめてから）
    html(`<button type="button" class="run-cancel" aria-label="記録せずにやめる">×</button>`),
    html(`
      <div class="run-head">
        <div class="run-kicker"></div>
        <div class="run-title"><span class="a"></span><span class="b"></span></div>
      </div>`),
    html(`
      <div class="ring-wrap">
        <div class="ring-center">
          <div class="big" role="timer"></div>
          <div class="sub"></div>
        </div>
      </div>`),
    html(`
      <div class="run-info">
        <div><span class="label"></span><span class="value"></span></div>
        <div><span class="label"></span><span class="value"></span></div>
        <div><span class="label"></span><span class="value"></span></div>
      </div>`),
    html(`
      <div class="run-btns">
        <button type="button" class="btn-finish"><span>finish</span><small class="hold-hint">長押し</small></button>
        <button type="button" class="btn-stop">stop</button>
        <button type="button" class="btn-lap">next</button>
      </div>`),
    html(`
      <div class="run-laps">
        <div class="lap-list"></div>
        <div class="lap-box">
          <div class="lap-now"><span class="pre"></span><span class="n"></span><span class="suf"></span></div>
          <div class="lap-total"></div>
        </div>
      </div>`),
    // ポモドーロ：今のセット（休憩中は次のセット）の教材。タップで変える
    html(`
      <div class="pomo-mat" hidden>
        <button type="button" class="pm-btn">
          <span class="pm-thumb"></span>
          <span class="pm-text"><span class="pm-label"></span><span class="pm-name"></span></span>
          <span class="pm-change">変える</span>
        </button>
        <div class="pm-next"></div>
      </div>`),
    // 「時間だけ」でも next はいつも出しておく（ラップを使うとき。1回タップで次へ。2026-12-14、ユーザーの希望）
    html(`<button type="button" class="zen-next"><span>next</span><small></small></button>`),
    // 常時点灯が外れているとき（アプリに戻った・開き直したとき。iOS は画面を触るまでかけ直せない）
    html(`<button type="button" class="awake-hint" hidden>画面が消えます・タップでつけたままに</button>`),
  );
  bindFocusMenu();
  const awakeHint = root.querySelector<HTMLButtonElement>('.awake-hint')!;
  awakeHint.addEventListener('click', () => retryAwake());
  onAwakeBlocked((b) => {
    awakeHint.hidden = !b;
    root.classList.toggle('awake-off', b);
  });

  applyFace();

  el = {
    kicker: $('.run-kicker', root),
    titleA: $('.run-title .a', root),
    titleB: $('.run-title .b', root),
    big: $('.big', root),
    sub: $('.sub', root),
    info: $('.run-info', root),
    infoLabels: [...root.querySelectorAll<HTMLElement>('.run-info .label')],
    infoValues: [...root.querySelectorAll<HTMLElement>('.run-info .value')],
    btnFinish: $<HTMLButtonElement>('.btn-finish', root),
    btnStop: $<HTMLButtonElement>('.btn-stop', root),
    btnLap: $<HTMLButtonElement>('.btn-lap', root),
    zenNext: $<HTMLButtonElement>('.zen-next', root),
    zenNextNo: $('.zen-next small', root),
    laps: $('.run-laps', root),
    lapList: $('.lap-list', root),
    lapNumber: $('.lap-now .n', root),
    lapPre: $('.lap-now .pre', root),
    lapSuf: $('.lap-now .suf', root),
    lapTotal: $('.lap-total', root),
    pomoMat: $('.pomo-mat', root),
  };

  $('.pm-btn', root).onclick = () => void changePomoMaterial();

  $('.run-cancel', root).onclick = () => {
    if (!run) return;
    if (demo) return close();
    if (!confirm('記録せずにやめますか？\nこの計測の時間と番号は残りません')) return;
    close();
    toast('記録せずにやめました');
    onExit();
    changed();
  };

  el.btnStop.onclick = () => {
    if (!run) return;
    const now = Date.now();
    if (isRunning(run)) pause(run, now);
    else resume(run, now);
    persist(run);
    render();
  };

  el.btnLap.onclick = el.zenNext.onclick = () => {
    if (!run) return;
    const now = Date.now();
    lap(run, now);
    persist(run);
    play('lap');
    // 決めたラップ数に達したら、そこで終わる
    if (lapEndView(run, now).done) {
      play('done');
      end(now);
      return;
    }
    render();
  };

  bindHoldToFinish();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      cameBack();
      render();
    } else if (run && settings.leaveTrack) {
      // 計測中にアプリから離れた（ほかのアプリ・画面を消した）
      markLeft(run, Date.now());
      persist(run);
    }
  });
  onTiltChange(applyLayout);
  window.addEventListener('resize', applyLayout);

  // アプリを閉じる前に計測していたら、続きから再開する
  const saved = loadRun();
  if (saved) {
    run = saved;
    cameBack(); // 離れているあいだにアプリが閉じられていたときも、戻ったことにする
    show();
  }
}

/** アプリに戻ったとき。30秒以上離れていたら記録して、お知らせを出す */
function cameBack(): void {
  if (!run || run.leftAt == null) return;
  const ms = markBack(run, Date.now());
  persist(run);
  if (ms === null) return;
  // 今日の何回目か（終えた記録＋今の計測）
  const today = studyDayStart(Date.now(), settings.dayBoundaryMin);
  const before = getSessions()
    .filter((s) => studyDayStart(s.start, settings.dayBoundaryMin) === today)
    .reduce((a, s) => a + (s.leaves?.length ?? 0), 0);
  const r = run;
  const leave = r.leaves!.at(-1)!;
  toast(`${ms < HOUR ? fmtLap(ms) : fmtHM(ms)}離れていました（今日${before + (r.leaves?.length ?? 0)}回目）`, {
    label: '画面を消していただけ',
    // 画面を消して紙で勉強していたときなどは、離脱に数えない
    run: () => {
      if (run !== r || !r.leaves) return;
      r.leaves = r.leaves.filter((x) => x !== leave);
      persist(r);
      render();
      toast('離脱に数えないようにしました');
    },
  });
}

export function startRun(r: Run): void {
  tiltOnStart(); // 傾きセンサーの許可（iPhone は start のタップの中で求める）
  demo = false;
  // next を使わない設定なら、ラップを数えない計測にする（ラップで終わる終了条件もなし）
  if (!settings.lapOn && r.mode !== 'pomoCycle') {
    r.noLap = true;
    if (r.end.kind === 'count' || r.end.kind === 'lapNo') r.end = { kind: 'none' };
  }
  run = r;
  persist(r);
  show();
  changed();
}

/** ウォッチフェイスを設定に合わせる（変わっていたら作り直す） */
function applyFace(): void {
  const id = faceById(settings.face).id;
  if (id === face) return;
  ring?.el.remove();
  ring = createFace(id);
  $('.ring-wrap', root).prepend(ring.el);
  root.dataset.face = id;
  face = id;
  lastBig = '';
}

function show(): void {
  if (!run) return;
  applyFace();
  const cycle = run.mode === 'pomoCycle';
  root.dataset.mode = run.mode;
  root.hidden = false;
  // ポモドーロと、終了条件のあるタイマー・ストップウォッチは、残りなどを出す
  el.info.hidden = !cycle && run.end.kind === 'none';
  const noNext = cycle || !!run.noLap;
  el.laps.hidden = noNext;
  el.btnLap.hidden = noNext;
  el.zenNext.hidden = noNext;
  // ボタンの並び・時計の大きさ・ラップの一覧の行数（計測画面の設定）
  root.dataset.layout = settings.runLayout;
  root.classList.toggle('nonext', noNext);
  root.classList.toggle('nolist', settings.lapRows <= 0);
  root.classList.toggle('hold', settings.finishHold);
  root.classList.toggle('noring', settings.faceRing === false);
  root.classList.toggle('focus', !!settings.runFocus);
  root.classList.remove('menu');
  syncZen(false);
  root.style.setProperty('--face-scale', String(Math.min(1.8, Math.max(0.8, settings.faceScale || 1))));
  root.style.setProperty('--lap-rows', String(noNext || settings.lapRows <= 0 ? 0 : settings.lapRows));
  // 大きさを決めるときに引く高さ（終了条件の表・ポモドーロの教材）
  root.style.setProperty('--info-h', el.info.hidden ? '0px' : '76px');
  root.style.setProperty('--pomo-h', cycle ? '86px' : '0px');
  el.pomoMat.hidden = !cycle;
  lastMat = '';
  lastPhase = '';
  renderedLaps = -1;
  root.classList.remove('break');
  applyLayout();
  setAwake(settings.keepAwake);
  clearInterval(ticker);
  ticker = window.setInterval(render, TICK_MS);
  render();
}

/**
 * 次に始めるラップ番号。
 * finish したときに途中だったラップ（記録に入ったもの）を、設定によって
 * 済んだことにして次の番号から始めるか、同じ番号からやり直すかを決める。
 * lap の直後に finish したなど、途中のラップが記録に入らなかったときは、その番号から始める。
 */
function nextLapAfter(r: Run, s: Session): number {
  const inProgress = r.firstLap + r.laps.length;
  const partial = s.laps.length > r.laps.length;
  return partial && settings.lapAdvance ? inProgress + 1 : inProgress;
}

/**
 * 計測を終えて記録する。at は終了時刻（終了条件に達した時刻など）。
 * 離れているあいだに終わったときは、終わった時刻までを離脱にする。
 */
function end(at = Date.now()): void {
  if (!run) return;
  if (demo) {
    close();
    toast('見本を閉じました（記録はしません）');
    return;
  }
  if (run.leftAt != null) {
    if (at - run.leftAt >= LEAVE_MIN_MS) (run.leaves ??= []).push([run.leftAt, at]);
    run.leftAt = null;
  }
  const mode = run.mode;
  const before = structuredClone(run); // 新デザインの「つづける」用
  // ポモドーロで途中から教材を変えていたら、教材ごとに分けて記録する
  const parts = finishAll(run, at);
  const session = parts.length ? postView(parts) : null;
  if (session) {
    for (const p of parts) addSession(p);
    // ログインしていれば、投稿の確認画面が出る（分けたときも1回の計測として）。新デザインでは、最初の画面へ戻る動きのあとに
    const saved = () => document.dispatchEvent(new CustomEvent('session:saved', { detail: session }));
    if (isNew()) window.setTimeout(() => !run && saved(), 900);
    else queueMicrotask(saved);
    if (usesLapNumbers(mode) && !run.noLap) setNextLap(nextLapAfter(run, parts[0]), run.material ?? null);
  }
  close();
  if (session) {
    const t = session.studyMs >= HOUR ? fmtHM(session.studyMs) : fmtLap(session.studyMs);
    const text = parts.length > 1 ? `記録しました（${t}・教材${parts.length}つに分けて）` : `記録しました（${t}）`;
    // 新デザインは引くだけで終わるので、まちがえたときに続きから計れるようにする
    toast(text, isNew() ? { label: 'つづける', run: () => reopen(before, parts.map((p) => p.id)) } : undefined);
  } else {
    toast('記録せずに終了しました');
  }
  onExit();
  changed();
}

/** 投稿に使う1回分の記録（教材ごとに分けたときは合わせて、教材はいちばん長かったもの） */
function postView(parts: Session[]): Session {
  if (parts.length === 1) return parts[0];
  const main = [...parts].sort((a, b) => b.studyMs - a.studyMs)[0];
  const leaves = parts.flatMap((p) => p.leaves ?? []);
  const s: Session = {
    ...parts[0],
    end: parts[parts.length - 1].end,
    studyMs: parts.reduce((t, p) => t + p.studyMs, 0),
    spans: parts.flatMap((p) => p.spans ?? []),
    ...(leaves.length ? { leaves } : {}),
  };
  if (main.material) s.material = main.material;
  else delete s.material;
  delete s.cont;
  return s;
}

/** ポモドーロの教材を変える。作業中は今のセットから、休憩中は次のセットから */
async function changePomoMaterial(): Promise<void> {
  if (!run || run.mode !== 'pomoCycle') return;
  const r = run;
  const v = cycleView(r, Date.now());
  const work = v.phase === 'work';
  const target = work ? v.set : v.set + 1;
  const picked = await pickMaterial(
    materialAt(r, target) ?? null,
    `${target}セット目の教材`,
    work ? 'このセットの最初から、この教材にします' : '休憩のあと、このセットからこの教材にします',
  );
  if (picked === undefined || run !== r) return;
  changeMaterialFrom(r, target, picked ?? undefined);
  persist(r);
  render();
  toast(`${target}セット目から「${materialName(picked)}」にしました`);
}

/** 計測の画面を閉じる（記録するかどうかは呼ぶ側で決める） */
function close(): void {
  if (!demo) clearRun();
  demo = false;
  run = null;
  clearInterval(ticker);
  setAwake(false);
  root.hidden = true;
  delete app.dataset.rot;
}

/**
 * 縦・横のレイアウトを切り替える。横向きになるのは次の2通り。
 * - 本体が実際に横向きになった（画面の向きロックがオフ）→ そのまま横長のレイアウトにする
 * - 向きロック中に本体を倒した（設定がオンのとき）→ 画面は縦のままなので、CSS で90度回して見せる
 */
function applyLayout(): void {
  if (!run) return;
  const w = app.clientWidth;
  const h = app.clientHeight;
  const native = w > h;
  const tilt = settings.tilt ? getTilt() : 'portrait';
  const rotated = !native && tilt !== 'portrait';

  root.classList.toggle('land', native || rotated);
  root.classList.toggle('rot-left', rotated && tilt === 'left');
  root.classList.toggle('rot-right', rotated && tilt === 'right');
  // 回すときは、幅と高さを入れ替えた大きさにしてから回転させる
  root.style.width = rotated ? `${h}px` : '';
  root.style.height = rotated ? `${w}px` : '';
  root.style.setProperty('--short', `${Math.min(w, h)}px`);
  root.style.setProperty('--long', `${Math.max(w, h)}px`);
  if (rotated) app.dataset.rot = tilt;
  else delete app.dataset.rot;
}

/** finish は 0.6 秒押し続けたときだけ効く。 */
function bindHoldToFinish(): void {
  const btn = el.btnFinish;
  let hold: number | undefined;

  const cancel = (hint: boolean) => {
    if (hold === undefined) return;
    clearTimeout(hold);
    hold = undefined;
    btn.classList.remove('holding');
    if (hint) toast('finish は長押しで終了します');
  };

  btn.addEventListener('pointerdown', () => {
    if (!settings.finishHold) return; // 1回タップで終わる設定のときは click で終える
    btn.classList.add('holding');
    hold = window.setTimeout(() => {
      hold = undefined;
      btn.classList.remove('holding');
      end();
    }, HOLD_MS);
  });
  btn.addEventListener('pointerup', () => cancel(true));
  btn.addEventListener('pointerleave', () => cancel(false));
  btn.addEventListener('pointercancel', () => cancel(false));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  // キーボード（Enter / Space）で押したとき、長押しなしの設定のときはそのまま終了
  btn.addEventListener('click', (e) => {
    if (e.detail === 0 || !settings.finishHold) end();
  });
}

/** 計測中の画面の一番上の小さい見出し。教材があれば並べる */
const kicker = (r: Run, mode: string, material = r.material): string => {
  const parts = [mode];
  if (material) parts.push(materialName(material));
  if (settings.leaveTrack && r.leaves?.length) parts.push(`離脱${r.leaves.length}回`);
  return parts.join(' · ');
};

function setBig(text: string, over = false): void {
  if (text !== lastBig) {
    const html = bigHtml(face || 'ring', text, lastBig);
    if (html) el.big.innerHTML = html;
    else setText(el.big, text);
    el.big.dataset.ghost = text.replace(/\d/g, '8'); // デジタルの、消えている部分
    lastBig = text;
  }
  el.big.classList.toggle('long', text.length >= 7);
  // 10時間から先（「12:34:00」のように8文字以上）は、円や画面に入るように縮める。フリップは2桁ずつの札なので、そのまま
  const n = text.length;
  el.big.style.scale = n < 8 || face === 'flip' ? '' : String([0.86, 0.75, 0.66][n - 8] ?? 0.6);
  el.big.classList.toggle('over', over);
  el.sub.classList.toggle('over', over);
}

function render(): void {
  if (!run) return;
  const now = Date.now();

  switch (run.mode) {
    case 'stopwatch':
      renderStopwatch(run, now);
      break;
    case 'timer':
      renderTimer(run, now);
      break;
    case 'timerUp':
      renderTimerUp(run, now);
      break;
    case 'pomoCycle':
      renderPomoCycle(run, now);
      break;
  }
  if (!run) return; // ポモドーロが終了条件に達して、自動で終わった
  if (run.mode !== 'pomoCycle' && run.end.kind !== 'none') {
    renderLapEnd(run, now);
    if (!run) return; // 時刻・合計時間に達して、自動で終わった
  }

  const running = isRunning(run);
  setText(el.btnStop, running ? 'stop' : 'start');
  const ended = run.mode === 'timer' && !run.overrun && run.rang;
  root.classList.toggle('paused', !running && !ended);
  syncZen();
  if (run.mode !== 'pomoCycle') renderLaps(run);
  el.lapTotal.classList.toggle('long', (el.lapTotal.textContent ?? '').length >= 8);
}

function renderStopwatch(r: Run, now: number): void {
  const total = totalElapsed(r, now);
  setText(el.kicker, kicker(r, 'ストップウォッチ'));
  setText(el.titleA, '');
  setText(el.titleB, '');
  // ラップを使わないときは、1時間までは時の桁を出さない（数字を大きくできる）
  setBig(fmtElapsed(total, !r.noLap));
  setText(el.sub, '');
  // 円の時計は1分で1周。数字だけの時計（デジタル・フリップ・ミニマル）は線を出さない（CSS）
  ring.set(0, ((total % 60000) / 60000) * 360);
  setText(el.lapTotal, fmtLap(elapsed(r, now)));
  el.btnStop.disabled = false;
}

function renderTimer(r: Run, now: number): void {
  const e = elapsed(r, now);
  if (!r.rang && e >= r.durationMs) {
    r.rang = true;
    if (!r.overrun && r.resumedAt !== null) {
      // 超過なし: ちょうど 0 になった時刻で止める
      pause(r, r.resumedAt + (r.durationMs - r.acc));
    }
    persist(r);
    play('timeUp');
  }

  const rest = timerRemaining(r, now);
  const overSeconds = Math.floor(-rest / 1000);
  const over = r.overrun && r.rang;
  setText(el.kicker, kicker(r, 'タイマー・カウントダウン'));
  setText(el.titleA, '設定');
  setText(el.titleB, fmtRemain(r.durationMs));
  if (over) {
    setBig(overSeconds > 0 ? `-${fmtElapsed(-rest)}` : '0:00', true);
    setText(el.sub, '超過');
    ring.set(0, 360, true);
  } else {
    setBig(fmtRemain(rest));
    setText(el.sub, r.rang ? '終了' : '残り');
    ring.set((e / r.durationMs) * 360, 360); // 残り時間のぶんだけ光る
  }
  setText(el.lapTotal, `合計 ${fmtLap(totalElapsed(r, now))}`);
  // 0 で止まったあとは、lap（次へ）か finish だけ
  el.btnStop.disabled = !r.overrun && r.rang;
}

/** カウントアップ: 0 から増えていき、設定時間を過ぎたら赤くなる（自動では止まらない） */
function renderTimerUp(r: Run, now: number): void {
  const e = elapsed(r, now);
  const over = e > r.durationMs;
  if (!r.rang && over) {
    r.rang = true;
    persist(r);
    play('timeUp');
  }
  setText(el.kicker, kicker(r, 'タイマー・カウントアップ'));
  setText(el.titleA, '設定');
  setText(el.titleB, fmtRemain(r.durationMs));
  setBig(fmtElapsed(e), over);
  setText(el.sub, over ? `+${fmtElapsed(e - r.durationMs)} 超過` : '');
  if (over) ring.set(0, 360, true);
  else ring.set(0, (e / r.durationMs) * 360);
  setText(el.lapTotal, `合計 ${fmtLap(totalElapsed(r, now))}`);
  el.btnStop.disabled = false;
}

function renderPomoCycle(r: Run, now: number): void {
  const v = cycleView(r, now);
  if (v.done) {
    play('done');
    // 終わった時刻で記録する（アプリを閉じていて、あとから開いたときも）
    const over = isRunning(r) ? Math.max(0, elapsed(r, now) - v.elapsed) : 0;
    end(now - over);
    return;
  }

  const phase = `${v.set}-${v.phase}`;
  if (phase !== lastPhase) {
    if (lastPhase) play(v.phase === 'break' ? 'toBreak' : 'toWork');
    lastPhase = phase;
  }

  const work = v.phase === 'work';
  const lastSet = r.end.kind === 'count' && v.set >= r.end.n;
  setText(el.kicker, kicker(r, 'ポモドーロ', materialAt(r, v.set)));
  setText(el.titleA, work ? '作業' : '休憩');
  setText(el.titleB, `${v.set}セット目`);
  setBig(fmtRemain(v.phaseRemain));
  if (work && lastSet) setText(el.sub, '最後のセット');
  else if (work && r.breakMs > 0) setText(el.sub, `次は休憩 ${fmtRemain(r.breakMs)}`);
  else setText(el.sub, `次は作業 ${fmtRemain(r.workMs)}`);
  ring.set(0, (v.phaseElapsed / v.phaseLen) * 360);
  root.classList.toggle('break', !work);
  renderPomoMat(r, v.set, work);

  const rest = cycleRemaining(r, now, v);
  const info: [string, string][] = [];
  switch (r.end.kind) {
    case 'clock': {
      const d = new Date(r.end.at);
      info.push(['終了', `${d.getHours()}:${pad2(d.getMinutes())}`], ['残り', fmtRemain(rest ?? 0)]);
      break;
    }
    case 'total':
      info.push(['合計', fmtHM(r.end.ms)], ['残り', fmtRemain(rest ?? 0)]);
      break;
    case 'count':
      info.push(['回数', `${r.end.n}セット`], ['残り', `${rest ?? 0}セット`]);
      break;
    default:
      info.push(['終了', 'なし'], ['経過', fmtElapsed(v.elapsed)]);
  }
  info.push(['完了', `${v.completed}セット`]);
  info.forEach(([label, value], i) => {
    setText(el.infoLabels[i], label);
    setText(el.infoValues[i], value);
  });
  el.btnStop.disabled = false;
}

/** ポモドーロの教材（作業中は今のセット、休憩中は次のセット）と、その先で変わるところ */
function renderPomoMat(r: Run, set: number, work: boolean): void {
  const target = work ? set : set + 1;
  const m = materialAt(r, target) ?? null;
  const next = r.sets?.find((c) => c.from > target && (r.end.kind !== 'count' || c.from <= r.end.n));
  const key = `${target}|${work}|${m}|${next?.from}|${next?.material}`;
  if (key === lastMat) return;
  lastMat = key;
  el.pomoMat.classList.toggle('soon', !work);
  setText($('.pm-label', el.pomoMat), work ? '今のセットの教材' : `次のセット（${target}セット目）の教材`);
  setText($('.pm-name', el.pomoMat), materialName(m));
  $('.pm-thumb', el.pomoMat).innerHTML = materialThumb(m, 34);
  const nx = $('.pm-next', el.pomoMat);
  setText(nx, next ? `${next.from}セット目から「${materialName(next.material ?? null)}」` : '');
  nx.hidden = !next;
}

/** タイマー・ストップウォッチの終了条件（残り時間・残りラップ） */
function renderLapEnd(r: Run, now: number): void {
  const v = lapEndView(r, now);
  if (v.done) {
    play('done');
    end(v.doneAt);
    return;
  }
  const rest = v.remainMs === null ? '—' : fmtRemain(v.remainMs);
  const info: [string, string][] = [];
  switch (r.end.kind) {
    case 'clock': {
      const d = new Date(r.end.at);
      info.push(['終了', `${d.getHours()}:${pad2(d.getMinutes())}`], ['残り時間', rest], ['終わった', count(v.lapsDone, unitFor(r.material))]);
      break;
    }
    case 'total':
      info.push(['合計', fmtHM(r.end.ms)], ['残り時間', rest], ['終わった', count(v.lapsDone, unitFor(r.material))]);
      break;
    case 'count':
    case 'lapNo':
      info.push(
        ['終了', nth(r.end.kind === 'count' ? r.firstLap + r.end.n - 1 : r.end.to, unitFor(r.material))],
        // ストップウォッチは決まった時間がないので、目安の残り時間ではなく終わった数を出す
        r.mode === 'stopwatch' ? ['終わった', count(v.lapsDone, unitFor(r.material))] : ['残り時間（目安）', rest],
        ['残り', count(v.remainLaps ?? 0, unitFor(r.material))],
      );
      break;
  }
  info.forEach(([label, value], i) => {
    setText(el.infoLabels[i], label);
    setText(el.infoValues[i], value);
  });
}

function renderLaps(r: Run): void {
  const unit = unitFor(r.material);
  setText(el.lapPre, unit.pre);
  setText(el.lapNumber, String(r.firstLap + r.laps.length));
  setText(el.lapSuf, unit.suf);
  setText(el.zenNextNo, nth(r.firstLap + r.laps.length, unit));
  if (renderedLaps === r.laps.length) return;
  renderedLaps = r.laps.length;

  // 設定時間を超えたラップは赤で出す
  const limit = r.mode === 'timerUp' || (r.mode === 'timer' && r.overrun) ? r.durationMs : Infinity;
  const rows = r.laps
    .map((ms, i) => {
      const cls = ms > limit ? ' class="over"' : '';
      return `<div class="lap-row"><span>${nth(r.firstLap + i, unit)}</span><span${cls}>${fmtLap(ms)}</span></div>`;
    })
    .reverse(); // 新しいラップを上に
  // 決めた行数（横並びのときは前と同じ4行）まで空の行で埋めて、高さを変えない
  const want = settings.runLayout === 'row' ? 4 : settings.lapRows;
  while (rows.length < want) rows.push('<div class="lap-row"></div>');
  el.lapList.innerHTML = rows.join('');
  el.lapList.scrollTop = 0;
}
