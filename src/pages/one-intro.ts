// ★6「世界で1人だけのタグ」が入ったことの全画面のお知らせ（2026-12-07、ユーザーの希望「次にアプリを開いた全員の画面に通達」）。
// 1人1回だけ（この端末で）。2027-01-07 を過ぎたら出さない。フェスのお知らせと同じく、計測中やほかの全画面が出ているときは待つ。
// 流れ：暗い中に光の線 → 赤い「★6」がドンと押される → 「世界で、1人だけ。」→ 6つのタグが1つずつ光って出る → 説明とボタン

import { audioCtx, unlockAudio } from '../audio';
import * as sfx from '../sfx';
import { settings } from '../store';
import { TAGS, tagHtml } from '../tags';
import { html } from '../ui/dom';

const SEEN = 'studytimer:oneIntro';
const UNTIL = new Date(2027, 0, 8).getTime();
/** 演出が終わる（「タップで閉じる」が出る）まで。style.css の .oi-skip と同じ */
const READY_MS = 5600;

const seen = (): boolean => {
  try {
    return localStorage.getItem(SEEN) === '1';
  } catch {
    return true;
  }
};

/** 起動したときに呼ぶ：出せるようになるまで（フェスのお知らせを閉じたあと・計測が終わったあとなど）、少しずつ見る */
export function watchOneIntro(openStore: () => void): void {
  if (seen() || Date.now() > UNTIL) return;
  const id = window.setInterval(() => {
    if (seen() || Date.now() > UNTIL) return window.clearInterval(id);
    maybeOneIntro(openStore);
  }, 2500);
}

/** 出すべきなら出す */
export function maybeOneIntro(openStore: () => void): void {
  if (seen() || Date.now() > UNTIL) return;
  if (document.visibilityState !== 'visible') return;
  if (!document.getElementById('run')?.hidden) return;
  if (document.querySelector('.fes-intro, .season-intro, .one-intro, .nt-intro, .fullpage, #sheet .sheet-panel, #gacha, .rv-shape, #menu')) return;
  playOneIntro(openStore);
}

export function playOneIntro(openStore: () => void): void {
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    /* 覚えられなければ、次もまた出る */
  }
  document.querySelector('.one-intro')?.remove();
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const gate = settings.sfx !== false && !sfx.sfxReady() && !reduce;
  const tags = TAGS.filter((t) => t.unique)
    .map((t, i) => `<div class="oi-tag" style="--i:${i}">${tagHtml(t)}</div>`)
    .join('');
  const host = html(`
    <div class="one-intro${reduce ? ' still' : ''}${gate ? ' wait' : ''}" role="dialog" aria-modal="true" aria-label="★6 世界で1人だけのタグ">
      <div class="oi-glow" aria-hidden="true"></div>
      <div class="oi-line" aria-hidden="true"></div>
      <div class="oi-center">
        <div class="oi-kicker">NEW</div>
        <div class="oi-star"><span>★</span>6</div>
        <div class="oi-head">世界で、1人だけ。</div>
        <div class="oi-tags">${tags}</div>
        <p class="oi-note">★6 に、世界で1人しか持てないタグが6種類。<br>ガチャで<b>いちばん最初に引いた人</b>のものになり、<br>そのあとは、だれのガチャにも出ません。</p>
        <button type="button" class="oi-go">ガチャを見る ›</button>
      </div>
      <div class="oi-skip">タップで閉じる</div>
      ${gate ? '<div class="oi-gate"><div class="oi-gate-icon">📣</div><div class="oi-gate-text">新しい ★6 のお知らせ</div><div class="oi-gate-tap">タップして見る</div></div>' : ''}
    </div>`);
  document.body.append(host);
  let done = false;
  let waiting = gate;
  /** 演出が終わるまで（ボタンと「タップで閉じる」が出るまで）は閉じない（2026-12-07、ユーザーの指示） */
  let ready = !!reduce;
  let sound: sfx.Scene | null = null;
  const start = () => {
    waiting = false;
    host.classList.remove('wait');
    sound = sfx.oneIntro();
    if (!ready) window.setTimeout(() => (ready = true), READY_MS);
  };
  if (!gate) start();
  const close = (open = false) => {
    if (done) return;
    done = true;
    sound?.stop(0.4);
    host.classList.add('out');
    if (open) openStore();
    window.setTimeout(() => host.remove(), 500);
  };
  host.querySelector<HTMLElement>('.oi-go')!.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ready) close(true);
  });
  host.addEventListener('click', () => {
    if (!waiting) {
      if (ready) close();
      return;
    }
    waiting = false;
    unlockAudio();
    const t0 = performance.now();
    const go = () => {
      if (audioCtx()?.state === 'running' || performance.now() - t0 > 500) start();
      else window.setTimeout(go, 20);
    };
    go();
  });
}
