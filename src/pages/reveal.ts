// ガチャの「出た後」の演出（2026-11-30、ユーザーの案。今はラボだけで使う）。
// 星ごとの動画（public/gacha/star3.mp4〜star6.mp4、ユーザーが作る）を流したあと、
//   暗い背景に、黒いシルエットのアイテムが大きいところから急に小さくなって出る（最後だけゆっくり）
//   → t：アイテムを中心に後光が広がる（直径はスマホの横くらい。中心が濃く、外へ r の長さで薄くなる。不透明度 d）
//   → t2：小さな光の粒が少し広がる
//   → t3：筆で描いたような光の筋が、中心を向いたまま大きくなりながら外へ広がり、中心側から消えていく（シルエットが消える前に消え終わる）
//   → シルエットが消えてアイテムが見える（弱い光だけ、ズームはしない）
//   → 下に名前と星が付く
// 2026-11-30 夕方、ユーザーの指摘で2回直した。時間と後光の大きさなどは Tune で変えられる（ラボで調節できる）。
// 動画がないとき（まだ置いていない・読めない）は、すぐ始まる。
// 途中でタップすると、そのアイテムの演出の最後まで飛ばす。複数なら1つずつ（タップで次へ）。

import { PATTERNS, STARS, isUniqueItem, patternUrl, type DrawResult, type Rarity, type StyleItem } from '../styles';
import { tagById, tagHtml } from '../tags';
import { esc, html } from '../ui/dom';
import { KIND_NAME, themePreview } from './styleparts';
import * as sfx from '../sfx';
import { settings } from '../store';

/** レア度ごとの見た目（動画の色に合わせて、ここだけ直せばよい） */
interface Look {
  /** 広がる色（背景になる） */
  main: string;
  /** 粒に使う色（いくつかあると混ぜる） */
  colors: string[];
  /** 模様を塗る色（色の上でも見えるように） */
  ink: string;
  /** 広がるときの粒の数 */
  burst: number;
  /** 4つ角のきらめき（★）を混ぜる割合 0〜1 */
  sparkle: number;
  /** シルエットが消えるときに画面を揺らす */
  shake: boolean;
}

// 色はユーザーの指定（2026-11-30）：★1 灰・★2 暗めの緑・★3 ちょい暗めの青・★4 ちょい暗めの紫・★5 金・★6 赤
// 粒の数は、最初の版の 0.25倍くらい（ユーザーの指定）
const LOOKS: Record<Rarity, Look> = {
  BASE: { main: '#8a8a8a', colors: ['#ffffff', '#bdbdbd'], ink: '#ffffff', burst: 6, sparkle: 0, shake: false },
  N: { main: '#8a8a8a', colors: ['#ffffff', '#bdbdbd'], ink: '#ffffff', burst: 6, sparkle: 0, shake: false },
  R: { main: '#2f9e5e', colors: ['#2fae64', '#8fe0a8', '#ffffff'], ink: '#d8f5e2', burst: 10, sparkle: 0.1, shake: false },
  SR: { main: '#3a7bd5', colors: ['#5b9bff', '#9cc3ff', '#ffffff'], ink: '#dbe9ff', burst: 18, sparkle: 0.2, shake: false },
  SSR: { main: '#8458d8', colors: ['#a07cff', '#c9b0ff', '#ffffff'], ink: '#efe8ff', burst: 28, sparkle: 0.3, shake: false },
  UR: { main: '#d9a92e', colors: ['#f2c94c', '#fff6c9', '#ffffff'], ink: '#fff6c9', burst: 40, sparkle: 0.45, shake: true },
  LEGEND: { main: '#d42a35', colors: ['#ff4d4f', '#ffb3ab', '#ffffff'], ink: '#ffe0dd', burst: 55, sparkle: 0.6, shake: true },
};

/** 時間と後光の調節（ラボで変えられる。ms は演出のはじまりからの時間） */
export interface Tune {
  /** シルエットが大きいところから小さくなるまで（ms） */
  zoom: number;
  /** シルエットが消えはじめる（ms） */
  show: number;
  /** t：後光が出る（ms） */
  haloT: number;
  /** 後光が広がるのにかかる時間（ms） */
  haloGrow: number;
  /** 後光の直径（画面の横に対する%） */
  haloSize: number;
  /** r：外へ向かって薄くなる部分の長さ（ふちから内側へ測る、半径に対する%。100 なら中心から薄くなりはじめる） */
  haloR: number;
  /** d：後光の不透明度（%） */
  haloD: number;
  /** t2：小さな粒が広がる（ms） */
  sparkT: number;
  /** t3：光の筋が出る（ms）。シルエットが消えるまでに消え終わる */
  shardT: number;
  /** 光の筋の本数 */
  shards: number;
  /** 光の筋の大きさ（%） */
  shardSize: number;
}

// ユーザーがラボで決めた値（2026-11-30）
export const DEFAULT_TUNE: Tune = {
  zoom: 650,
  show: 1150,
  haloT: 225,
  haloGrow: 350,
  haloSize: 150,
  haloR: 100,
  haloD: 80,
  sparkT: 225,
  shardT: 225,
  shards: 12,
  shardSize: 100,
};

/** 星ごとの動画の場所（まだないものは飛ばす）。★1・★2 も ★3 の動画（2026-12-01、ユーザーの指示） */
/** 動画を作り直したら 1 つ上げる（端末に保存したものを読み直させる） */
const VIDEO_VERSION = 1;
export const introVideoUrl = (r: Rarity): string =>
  `${import.meta.env.BASE_URL}gacha/star${Math.max(3, STARS[r])}.mp4?v=${VIDEO_VERSION}`;

export interface RevealOptions {
  /** 前に動画を流す（既定 true。ないときは自動で飛ばす） */
  video?: boolean;
  /** 時間と後光の調節（なければ DEFAULT_TUNE） */
  tune?: Partial<Tune>;
  /** 最後のアイテムの演出が終わったとき（なければ「閉じる」ボタン。foot に自分でボタンを出す） */
  onEnd?: (ctx: { host: HTMLElement; foot: HTMLElement; close: () => void }) => void;
  /** 右上に「スキップ」を出す（10連など）。押すと演出を閉じて onSkip */
  onSkip?: () => void;
  /** 最後のボタン「もう一度」（ラボ用） */
  again?: () => void;
  /** 閉じたとき */
  onClose?: () => void;
}

const ORDER: Rarity[] = ['BASE', 'N', 'R', 'SR', 'SSR', 'UR', 'LEGEND'];
/** 今鳴っている演出の音（閉じたら止める） */
let liveSound: sfx.Scene | null = null;
// 端末の「視差効果を減らす」ではなく、アプリの設定で決める（2026-12-06：iPhone でそれがオンの人に演出が出ないという報告）
const reduced = (): boolean => !settings.gachaFx;

/** 動画を前もって読んでおく（Service Worker が端末に保存する。はじめて引いたときに読み込みが遅くて飛ばされないように） */
let prefetched = false;
export function prefetchIntroVideos(): void {
  if (prefetched || !settings.gachaFx) return;
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  prefetched = true;
  const urls = [...new Set((['N', 'SSR', 'UR', 'LEGEND'] as Rarity[]).map(introVideoUrl))];
  // 1本ずつ、ゆっくり
  void urls.reduce<Promise<unknown>>((p, u) => p.then(() => fetch(u).then((r) => r.blob()).catch(() => undefined)), Promise.resolve());
}

/** 結果を1つずつ見せる（複数なら、タップで次へ） */
export async function playReveal(results: DrawResult[], opts: RevealOptions = {}): Promise<void> {
  if (!results.length) return;
  const best = results.reduce<Rarity>((b, r) => (ORDER.indexOf(r.item.rarity) > ORDER.indexOf(b) ? r.item.rarity : b), 'N');
  const host = html<HTMLDivElement>(`
    <div id="reveal" role="dialog" aria-modal="true" aria-label="ガチャの結果">
      <div class="rv-bg"></div>
      <div class="rv-halo" aria-hidden="true"></div>
      <canvas class="rv-fx" aria-hidden="true"></canvas>
      <div class="rv-shake">
        <div class="rv-core">
          <div class="rv-shape"></div>
        </div>
        <div class="rv-info">
          <div class="rv-name"></div>
          <div class="rv-stars"></div>
          <div class="rv-kind"></div>
        </div>
      </div>
      <div class="rv-flash" aria-hidden="true"></div>
      <div class="rv-foot"></div>
      ${opts.onSkip ? '<button type="button" class="rv-skip">スキップ ›</button>' : ''}
    </div>`);
  document.body.append(host);
  const fx = new Sparks(host.querySelector('canvas')!);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    fx.stop();
    liveSound?.stop(0.2);
    liveSound = null;
    host.remove();
    opts.onClose?.();
  };

  const skipBtn = host.querySelector<HTMLElement>('.rv-skip');
  if (skipBtn) {
    // 下の「タップで飛ばす・次へ」に届かないように
    skipBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    skipBtn.onclick = (e) => {
      e.stopPropagation();
      close();
      opts.onSkip?.();
    };
  }

  // 動画は star3.mp4〜star6.mp4（★1・★2 は star3）
  if (opts.video !== false && !reduced()) await playIntro(host, best);
  if (closed) return;
  fx.start();

  for (let i = 0; i < results.length; i++) {
    const last = i === results.length - 1;
    await revealOne(host, fx, results[i], { ...DEFAULT_TUNE, ...opts.tune });
    if (closed) return;
    const foot = host.querySelector<HTMLElement>('.rv-foot')!;
    if (!last) {
      foot.innerHTML = `<div class="rv-next">タップして次へ（${i + 1}/${results.length}）</div>`;
      await tap(host);
      if (closed) return;
      foot.innerHTML = '';
      continue;
    }
    if (opts.onEnd) {
      skipBtn?.remove();
      opts.onEnd({ host, foot, close });
      return;
    }
    foot.innerHTML = `
      <div class="rv-buttons">
        ${opts.again ? '<button type="button" class="btn ghost" data-again>もう一度</button>' : ''}
        <button type="button" class="btn primary" data-close>閉じる</button>
      </div>`;
    foot.querySelector<HTMLElement>('[data-close]')!.onclick = close;
    const again = foot.querySelector<HTMLElement>('[data-again]');
    if (again)
      again.onclick = () => {
        close();
        opts.again?.();
      };
  }
}

/** 次のタップを待つ */
const tap = (el: HTMLElement): Promise<void> =>
  new Promise((res) => el.addEventListener('pointerdown', () => res(), { once: true }));

/** 動画を流す（読めなければすぐ終わる。タップで飛ばせる） */
function playIntro(host: HTMLElement, r: Rarity): Promise<void> {
  return new Promise((done) => {
    const v = document.createElement('video');
    v.className = 'rv-video';
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    let over = false;
    let blobUrl = '';
    let sound: ReturnType<typeof sfx.comet> = null;
    v.addEventListener(
      'playing',
      () => {
        sound ??= sfx.comet(r);
        liveSound = sound;
      },
      { once: true },
    );
    const hint = document.createElement('div');
    hint.className = 'rv-tap-play';
    hint.textContent = 'タップして再生';
    const cleanup = () => {
      v.remove();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
    const finish = () => {
      if (over) return;
      over = true;
      clearTimeout(guard);
      hint.remove();
      // 動画は少しずつ消して、次につなげる
      if (v.isConnected) {
        v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: 'ease-out', fill: 'forwards' });
        window.setTimeout(cleanup, 380);
      } else cleanup();
      done();
    };
    // 読み込めないまま止まったときの保険（はじめての動画を読むのが遅いときは、今回は飛ばす。読み終われば次から端末に入っている）
    const guard = window.setTimeout(() => {
      if (v.readyState < 2) finish();
    }, 4000);
    v.addEventListener('error', finish);
    v.addEventListener('ended', finish);
    // 自動で流せないとき（iPhone の低電力モードなど）は、タップで流す（2026-12-06）
    let blocked = false;
    v.addEventListener(
      'canplay',
      () =>
        void v.play().catch((e: unknown) => {
          if ((e as { name?: string }).name !== 'NotAllowedError') return finish();
          blocked = true;
          clearTimeout(guard);
          host.append(hint);
        }),
      { once: true },
    );
    // タップで飛ばしたときは、音もすぐ消す（流れていないときは、そのタップで流す）
    const onTap = () => {
      if (blocked) {
        blocked = false;
        hint.remove();
        void v.play().catch(finish);
        host.addEventListener('pointerdown', onTap, { once: true });
        return;
      }
      sound?.stop(0.15);
      finish();
    };
    host.addEventListener('pointerdown', onTap, { once: true });
    host.append(v);
    // 動画は丸ごと読んでから流す（Service Worker が端末に保存できるように。iPhone で保存した動画を部分読みすると流れないことがあるのも避けられる）
    fetch(introVideoUrl(r))
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then((blob) => {
        if (over) return;
        blobUrl = URL.createObjectURL(blob);
        v.src = blobUrl;
      })
      .catch(finish);
  });
}

/** アイテムの形（シルエットになるもの） */
function shapeHtml(item: StyleItem): string {
  if (item.kind === 'theme') return `<div class="rv-theme">${themePreview(item)}</div>`;
  if (item.kind === 'tag') {
    const t = tagById(item.tag);
    return `<div class="rv-tag">${t ? tagHtml(t) : ''}</div>`;
  }
  if (item.kind === 'perk') return '<div class="rv-perk"><span class="perk-aa">Aa</span></div>';
  return `<div class="rv-pattern" data-pattern="${esc(item.id)}"></div>`;
}

/** 1つ分の演出。最後まで（または飛ばして）終わったら resolve */
function revealOne(host: HTMLElement, fx: Sparks, res: DrawResult, tune: Tune): Promise<void> {
  const { item } = res;
  const look = LOOKS[item.rarity];
  const stars = STARS[item.rarity];
  host.className = `r-${item.rarity}`;
  host.style.setProperty('--rc', look.main);

  const $ = <T extends HTMLElement>(s: string) => host.querySelector<T>(s)!;
  const shape = $('.rv-shape');
  shape.innerHTML = shapeHtml(item);
  shape.className = `rv-shape k-${item.kind}`;
  if (item.kind === 'pattern') {
    const p = PATTERNS.find((x) => x.id === item.id);
    const el = shape.querySelector<HTMLElement>('.rv-pattern');
    if (p && el) void patternUrl(p, look.ink, 1).then((url) => (el.style.backgroundImage = url), () => undefined);
  }
  $('.rv-name').textContent = item.name;
  $('.rv-stars').innerHTML = Array.from({ length: stars }, () => '<i>★</i>').join('');
  $('.rv-kind').textContent = res.dupe
    ? `もう持っていたので ${res.refund}グミ${res.kakera ? `とかけら◆${res.kakera}` : ''} が返ってきました`
    : isUniqueItem(item)
      ? `世界で1人だけのタグ・あなたが最初${res.pity ? '（天井）' : ''}`
      : `${KIND_NAME[item.kind]}・NEW${res.pity ? '（天井）' : ''}`;

  // 前のアイテムの動きを消す（CSS のくり返しの動きは残す）
  host
    .getAnimations({ subtree: true })
    .forEach((a) => {
      const target = (a.effect as KeyframeEffect | null)?.target;
      // CSS のくり返しの動きと、消えていく動画はそのまま
      if (!(a instanceof CSSAnimation) && !(target instanceof HTMLVideoElement)) a.cancel();
    });
  fx.setLook(look);

  // 後光の中心＝アイテムの真ん中
  const box = host.getBoundingClientRect();
  const core = $('.rv-core').getBoundingClientRect();
  host.style.setProperty('--cx', `${(core.left + core.width / 2 - box.left).toFixed(1)}px`);
  host.style.setProperty('--cy', `${(core.top + core.height / 2 - box.top).toFixed(1)}px`);
  // 後光：直径は画面の横の haloSize%、中心が濃く、ふちから内側へ r の長さのところから外へ薄くなる（2026-11-30、ユーザーの指摘で向きを逆に）
  const halo = $('.rv-halo');
  const r = Math.max(0, Math.min(100, tune.haloR));
  halo.style.width = `${((box.width * tune.haloSize) / 100).toFixed(1)}px`;
  halo.style.background = `radial-gradient(circle closest-side, var(--rc) ${100 - r}%, transparent 100%)`;

  const anims: Animation[] = [];
  const timers: number[] = [];
  const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
  const play = (el: Element, kf: Keyframe[], o: KeyframeAnimationOptions) => {
    const a = el.animate(kf, { fill: 'both', ...o });
    anims.push(a);
    return a;
  };

  // 時間の割り振り（ms、演出のはじまりから）
  const IN = tune.zoom; // 大きいところから急に小さくなって出てくる
  const SHOW = tune.show; // シルエットが消えはじめる
  const FADE = 450; // シルエットが消えるまで
  const NAME = SHOW + 300;
  const STAR0 = NAME + 220;
  const STEP = stars >= 5 ? 150 : 120;
  const END = STAR0 + STEP * stars + 350;

  const nameEl = $('.rv-name');
  const kindEl = $('.rv-kind');
  const starEls = [...host.querySelectorAll<HTMLElement>('.rv-stars i')];
  const ease = 'cubic-bezier(.2,.8,.2,1)';

  // 1. 暗い背景に、シルエットが大きいところから急に小さくなる（最後だけゆっくり）
  play($('.rv-bg'), [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
  play(shape, [{ transform: 'scale(4.2)' }, { transform: 'scale(1)' }], { duration: IN, easing: 'cubic-bezier(.12,.9,.25,1)' });
  play(shape, [{ opacity: 0 }, { opacity: 1 }], { duration: IN * 0.45, easing: 'ease-out' });
  // シルエット → 少し明るく → ふつうの色
  play(
    shape,
    [
      { filter: 'brightness(0) drop-shadow(0 0 0 rgba(0,0,0,0))', offset: 0 },
      { filter: 'brightness(0) drop-shadow(0 0 0 rgba(0,0,0,0))', offset: SHOW / (SHOW + FADE) },
      { filter: 'brightness(1.15) drop-shadow(0 0 8px rgba(255,255,255,.35))', offset: (SHOW + FADE * 0.5) / (SHOW + FADE) },
      { filter: 'brightness(1) drop-shadow(0 0 8px rgba(0,0,0,.45))', offset: 1 },
    ],
    { duration: SHOW + FADE, easing: 'linear' },
  );

  // 2. t：後光が広がる／t2：小さな粒／t3：光の筋（シルエットが消えるまでに消え終わる）
  const d = Math.max(0, Math.min(100, tune.haloD)) / 100;
  play(
    halo,
    [
      { transform: 'translate(-50%,-50%) scale(0)', opacity: d },
      { transform: 'translate(-50%,-50%) scale(1)', opacity: d },
    ],
    { duration: Math.max(1, tune.haloGrow), delay: tune.haloT, easing: 'cubic-bezier(.2,.75,.3,1)' },
  );
  at(tune.sparkT, () => fx.burst());
  if (tune.shards > 0 && SHOW - tune.shardT > 120) at(tune.shardT, () => fx.shards(Math.round(tune.shards), SHOW - tune.shardT - 30, tune.shardSize / 100));

  // 3. シルエットが消えてアイテムが見える（弱い光だけ）
  at(SHOW, () => {
    play($('.rv-flash'), [{ opacity: 0 }, { opacity: stars >= 5 ? 0.35 : 0.25, offset: 0.25 }, { opacity: 0 }], { duration: 600, easing: 'ease-out' });
    if (look.shake)
      play($('.rv-shake'), [0, -6, 5, -3, 2, 0].map((x, i) => ({ transform: `translate(${x}px, ${i % 2 ? -x / 2 : x / 3}px)` })), {
        duration: 360,
        easing: 'linear',
      });
  });

  // 4. 名前と星
  play(nameEl, [{ opacity: 0, transform: 'translateY(22px)', letterSpacing: '.45em' }, { opacity: 1, transform: 'translateY(0)', letterSpacing: '.06em' }], {
    duration: 520,
    delay: NAME,
    easing: ease,
  });
  starEls.forEach((el, i) =>
    play(
      el,
      [
        { opacity: 0, transform: 'translateY(10px) scale(.2) rotate(-90deg)' },
        { opacity: 1, transform: 'translateY(0) scale(1.45) rotate(10deg)', offset: 0.6 },
        { opacity: 1, transform: 'translateY(0) scale(1) rotate(0)' },
      ],
      { duration: 420, delay: STAR0 + STEP * i, easing: 'ease-out' },
    ),
  );
  at(STAR0, () => starEls.forEach((el, i) => window.setTimeout(() => fx.pop(el), STEP * i + 240)));
  play(kindEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: END - 250, easing: 'ease-out' });

  // 音（時間はこの演出に合わせる）
  const sound = reduced()
    ? (sfx.revealSkip(item.rarity), null)
    : sfx.reveal(item.rarity, { zoom: IN, show: SHOW, haloT: tune.haloT, sparkT: tune.sparkT, shardT: tune.shardT, name: NAME, star0: STAR0, step: STEP, end: END }, !!res.dupe);
  liveSound = sound;

  if (reduced()) anims.forEach((a) => a.finish());

  return new Promise((done) => {
    let over = false;
    const finish = (skipped: boolean) => {
      if (over) return;
      over = true;
      host.removeEventListener('pointerdown', skip);
      timers.forEach(clearTimeout);
      if (skipped) {
        anims.forEach((a) => a.finish());
        fx.clearShards();
        if (sound) {
          sound.stop(0.1);
          sfx.revealSkip(item.rarity);
        }
      }
      done();
    };
    const skip = () => finish(true);
    // 少し待ってから飛ばせるように（動画を飛ばしたタップで、いきなり最後まで行かないように）
    window.setTimeout(() => !over && host.addEventListener('pointerdown', skip), 250);
    at(END, () => finish(false));
  });
}

// ---- 光の粒（canvas、重ねると明るくなる描き方） ----

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  img: HTMLCanvasElement;
  drag: number;
  twinkle: number;
}

class Sparks {
  private ctx: CanvasRenderingContext2D;
  private ps: P[] = [];
  private raf = 0;
  private last = 0;
  private look: Look = LOOKS.SR;
  private dots: HTMLCanvasElement[] = [];
  private stars: HTMLCanvasElement[] = [];
  private w = 0;
  private h = 0;
  private dpr = 1;
  private sh: Shard[] = [];
  private onResize = () => this.resize();

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  setLook(look: Look): void {
    this.look = look;
    this.dots = look.colors.map((c) => sprite(c, false));
    this.stars = look.colors.map((c) => sprite(c, true));
  }

  start(): void {
    this.resize();
    addEventListener('resize', this.onResize);
    this.last = performance.now();
    const loop = (t: number) => {
      this.step(Math.min(0.05, (t - this.last) / 1000));
      this.last = t;
      this.raf = requestAnimationFrame(loop);
    };
    if (!reduced()) this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this.onResize);
  }

  private resize(): void {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  /** アイテムの真ん中（canvas の中の位置） */
  private center(): [number, number] {
    const core = this.canvas.parentElement!.querySelector('.rv-core');
    const box = this.canvas.getBoundingClientRect();
    if (!core) return [this.w / 2, this.h * 0.42];
    const r = core.getBoundingClientRect();
    return [r.left + r.width / 2 - box.left, r.top + r.height / 2 - box.top];
  }

  private pick(): HTMLCanvasElement {
    const list = Math.random() < this.look.sparkle ? this.stars : this.dots;
    return list[Math.floor(Math.random() * list.length)];
  }

  private add(p: Partial<P> & { x: number; y: number }): void {
    this.ps.push({ vx: 0, vy: 0, life: 0, max: 1, size: 10, img: this.pick(), drag: 1, twinkle: Math.random() * 6, ...p });
  }

  /** 色が広がるのといっしょに、小さな粒が広がる */
  burst(): void {
    const [cx, cy] = this.center();
    const s = Math.min(this.w, this.h) / 400;
    for (let i = 0; i < this.look.burst; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (260 + Math.random() * 560) * s;
      this.add({
        x: cx,
        y: cy,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        max: 0.7 + Math.random() * 0.9,
        // 最初の版の 0.3倍くらいの大きさ（ユーザーの指定）
        size: (2 + Math.random() * 5) * Math.max(1, s),
        drag: 2.2,
      });
    }
  }

  /** 光の筋：中心を向いたまま、大きくなりながら外へ。中心側から消えていき、ms で消え終わる */
  shards(n: number, ms: number, size = 1): void {
    const t0 = performance.now();
    const light = mixHex(this.look.main, '#ffffff', 0.55);
    const mid = mixHex(this.look.main, '#ffffff', 0.2);
    const dark = mixHex(this.look.main, '#000000', 0.3);
    const W = Math.min(this.w, 520) * size;
    for (let i = 0; i < n; i++) {
      const L = W * (0.28 + Math.random() * 0.2);
      this.sh.push({
        t0: t0 + Math.random() * 60,
        dur: ms,
        a: ((i + Math.random() * 0.7) / n) * Math.PI * 2,
        L,
        from: W * (0.04 + Math.random() * 0.05),
        to: W * (0.26 + Math.random() * 0.14),
        body: shardPath(L, L * (0.08 + Math.random() * 0.06)),
        smudge: shardPath(L * 0.5, L * (0.05 + Math.random() * 0.04)),
        side: (Math.random() - 0.5) * L * 0.05,
        light,
        mid,
        dark,
      });
    }
  }

  clearShards(): void {
    this.sh = [];
  }

  private drawShards(now: number): void {
    const { ctx } = this;
    const [cx, cy] = this.center();
    ctx.globalCompositeOperation = 'source-over';
    const keep: Shard[] = [];
    for (const s of this.sh) {
      const p = (now - s.t0) / s.dur;
      if (p >= 1) continue;
      keep.push(s);
      if (p < 0) continue;
      const e = 1 - Math.pow(1 - p, 3);
      const dist = s.from + (s.to - s.from) * e;
      const sc = 0.35 + 0.85 * e;
      // 中心側から消える：消える前のふちが、中心側（0）から外側（1）へ進む
      const front = p < 0.3 ? -0.3 : ((p - 0.3) / 0.7) * 1.35 - 0.3;
      const fadeIn = Math.min(1, p / 0.08);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.translate(cx, cy);
      ctx.rotate(s.a);
      ctx.translate(dist, 0);
      ctx.scale(sc, sc);
      const grad = (x0: number, len: number, cols: [number, string][], alpha: number) => {
        const g = ctx.createLinearGradient(x0, 0, x0 + len, 0);
        for (let k = 0; k <= 8; k++) {
          const u = k / 8;
          const at = (x0 + u * len) / s.L; // 筋全体での位置 0〜1
          const m = Math.max(0, Math.min(1, (at - front) / 0.3)) * alpha * fadeIn;
          g.addColorStop(u, rgbaOf(pickColor(cols, u), m));
        }
        return g;
      };
      // ふちを少しぼかす
      ctx.shadowColor = rgba(s.mid, 0.5 * fadeIn * Math.max(0, 1 - Math.max(0, front)));
      ctx.shadowBlur = 8;
      ctx.fillStyle = grad(0, s.L, [[0, s.light], [0.55, s.light], [0.8, s.mid], [1, s.dark]], 0.95);
      ctx.fill(s.body);
      // アイテムと反対側（外側）に、同じ色の暗い色をにじませる
      ctx.translate(s.L * 0.5, s.side);
      ctx.fillStyle = grad(s.L * 0.5, s.L * 0.5, [[0, s.mid], [0.4, s.dark], [1, s.dark]], 0.75);
      ctx.fill(s.smudge);
    }
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.sh = keep;
  }

  /** 星が付いたときの小さなきらめき */
  pop(el: HTMLElement): void {
    const box = this.canvas.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2 - box.left;
    const y = r.top + r.height / 2 - box.top;
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 120;
      this.add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, max: 0.5 + Math.random() * 0.4, size: 6 + Math.random() * 8, drag: 3 });
    }
  }

  private step(dt: number): void {
    const { ctx, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (this.sh.length) this.drawShards(performance.now());
    if (!this.ps.length) return;
    ctx.globalCompositeOperation = 'lighter';
    const keep: P[] = [];
    for (const p of this.ps) {
      p.life += dt;
      if (p.life >= p.max) continue;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const t = p.life / p.max;
      const fade = t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9;
      ctx.globalAlpha = Math.max(0, fade) * (0.7 + 0.3 * Math.sin(p.twinkle + p.life * 9));
      const s = p.size;
      ctx.drawImage(p.img, p.x - s, p.y - s, s * 2, s * 2);
      keep.push(p);
    }
    ctx.globalAlpha = 1;
    this.ps = keep;
  }
}

interface Shard {
  t0: number;
  dur: number;
  /** 向き（中心から見た角度） */
  a: number;
  /** 長さ */
  L: number;
  /** 中心からの距離（はじめ・おわり） */
  from: number;
  to: number;
  body: Path2D;
  smudge: Path2D;
  side: number;
  light: string;
  mid: string;
  dark: string;
}

/** 筆で描いたような筋の形（中心側＝x=0 がとがり、外側は細くなって終わる。ふちはぎざぎざ） */
function shardPath(L: number, w: number): Path2D {
  const prof = (u: number) => (u < 0.6 ? Math.pow(u / 0.6, 0.7) : 1 - Math.pow((u - 0.6) / 0.4, 1.6));
  const N = 12;
  const top: [number, number][] = [];
  const bot: [number, number][] = [];
  for (let i = 1; i < N; i++) {
    const u = i / N;
    const x = u * L;
    top.push([x, -w * prof(u) * (0.7 + Math.random() * 0.5)]);
    bot.push([x + (Math.random() - 0.5) * L * 0.03, w * prof(u) * (0.6 + Math.random() * 0.5)]);
    // ときどき、ふちに段をつける（筆のかすれ）
    if (Math.random() < 0.25) top.push([x - L * 0.025, -w * prof(u) * 0.55]);
  }
  const path = new Path2D();
  path.moveTo(0, 0);
  for (const [x, y] of top) path.lineTo(x, y);
  path.lineTo(L, (Math.random() - 0.5) * w * 0.3);
  for (const [x, y] of bot.reverse()) path.lineTo(x, y);
  path.closePath();
  return path;
}

/** 色を混ぜる（#rrggbb どうし、k は b の割合） */
function mixHex(a: string, b: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

/** 色の並び（位置と色）から、u の位置の色 */
function pickColor(cols: [number, string][], u: number): string {
  for (let i = 1; i < cols.length; i++) {
    const [u1, c1] = cols[i];
    const [u0, c0] = cols[i - 1];
    if (u <= u1) return mixHex(c0, c1, u1 === u0 ? 1 : (u - u0) / (u1 - u0));
  }
  return cols[cols.length - 1][1];
}

const rgbaOf = (hex: string, a: number): string => rgba(hex, Math.round(a * 1000) / 1000);

/** ぼんやり光る丸、または4つ角のきらめき（先に描いておいて使い回す） */
function sprite(color: string, star: boolean): HTMLCanvasElement {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const h = S / 2;
  const grad = g.createRadialGradient(h, h, 0, h, h, h);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.18, color);
  grad.addColorStop(0.5, rgba(color, 0.25));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  if (!star) {
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    return c;
  }
  g.fillStyle = grad;
  g.globalAlpha = 0.5;
  g.fillRect(0, 0, S, S);
  g.globalAlpha = 1;
  g.fillStyle = '#ffffff';
  g.shadowColor = color;
  g.shadowBlur = 8;
  g.beginPath();
  const r1 = h * 0.95;
  const r2 = h * 0.12;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 ? r2 : r1 * (i % 4 === 0 ? 1 : 0.6);
    g.lineTo(h + Math.cos(a) * r, h + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  return c;
}

const rgba = (hex: string, a: number): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
