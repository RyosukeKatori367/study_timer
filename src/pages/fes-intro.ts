// フェスの全画面のお知らせ（2026-12-01、ユーザーの希望「期間中に初めて開いたら、画面全体に期末フェス開催‼️ をアニメーションとともに」）。
// 受付中（開催決定）と開催中（開幕）にそれぞれ1回ずつ、アプリを開いたときに出す。タップで閉じる。「陣営を選ぶ」でフェスのページへ。
// 流れ：左上から陣営Aの色、右下から陣営Bの色が斜めにぶつかる → VS と光の輪・画面が揺れる → 陣営の名前
//       → 色が下がって、まんなかに大きな「期末フェス」がはんこのように押される → 紙吹雪 → 日付とボタン

import { audioCtx, unlockAudio } from '../audio';
import { canJoin, fesNow, fesPhase, fesSettled, myTeam, type Fes } from '../fes';
import { playFesResult } from './fes-result';
import * as sfx from '../sfx';
import { settings } from '../store';
import { esc, html } from '../ui/dom';
import { FES_OPEN, cachedFinal } from './fes';

const SEEN = 'studytimer:fesIntro';

const md = (t: number): string => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

function seenKey(f: Fes, phase: string): string {
  return `${f.id}:${phase}`;
}

function seen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[];
  } catch {
    return [];
  }
}

function markSeen(key: string): void {
  try {
    localStorage.setItem(SEEN, JSON.stringify([...seen().filter((k) => k !== key), key].slice(-10)));
  } catch {
    /* 覚えられなければ、次もまた出る */
  }
}

/** 今出すべきなら出す（起動したとき・1分ごと）。計測中や、ほかの全画面が出ているときは待つ */
export function maybeFesIntro(): void {
  const f = fesNow();
  if (!f) return;
  const phase = fesPhase(f);
  // 結果発表：確定した結果を読めてから（2026-12-07）
  const fin = phase === 'result' && fesSettled(f) ? cachedFinal(f) : null;
  if (phase === 'result' && !fin) return;
  const key = fin ? seenKey(f, 'final') : seenKey(f, phase);
  if (seen().includes(key)) return;
  if (document.visibilityState !== 'visible') return;
  if (!document.getElementById('run')?.hidden) return;
  if (document.querySelector('.fes-intro, .fes-result, .season-intro, .one-intro, .nt-intro, .fullpage, #sheet .sheet-panel, #gacha, .rv-shape, #menu')) return;
  if (fin) {
    markSeen(key);
    playFesResult(f, fin, () => document.dispatchEvent(new CustomEvent(FES_OPEN)));
    return;
  }
  playFesIntro(f);
}

export function playFesIntro(f: Fes): void {
  const phase = fesPhase(f);
  markSeen(seenKey(f, phase));
  document.querySelector('.fes-intro')?.remove();
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [a, b] = f.teams;
  const joined = myTeam(f);
  const sub = phase === 'entry' ? '開催決定‼️' : '開幕‼️';
  const dates =
    phase === 'entry'
      ? `${md(f.start)} 0:00 スタート〜${md(f.end - 1)}・参加は ${md(f.joinUntil - 1)} まで`
      : `${md(f.end - 1)} まで・${canJoin(f) ? `参加は ${md(f.joinUntil - 1)} まで` : '3部門で勝負'}`;
  const go = joined ? `${esc(joined.name)}で戦う ›` : canJoin(f) ? '陣営を選ぶ ›' : 'フェスを見る ›';
  // 紙吹雪（2つの陣営の色と白）
  const colors = [a.color, b.color, '#ffffff', a.color, b.color, '#ffe08a'];
  const confetti = Array.from({ length: 46 }, (_, i) => {
    const left = (i * 37 + 7) % 100;
    const w = 5 + ((i * 7) % 5);
    const h = 8 + ((i * 11) % 8);
    const dur = 2.6 + ((i * 13) % 20) / 10;
    const delay = 1.75 + ((i * 29) % 12) / 10;
    const drift = ((i * 23) % 60) - 30;
    const spin = 360 + ((i * 47) % 540);
    return `<i style="left:${left}%;width:${w}px;height:${h}px;background:${colors[i % colors.length]};--t:${dur.toFixed(1)}s;--d:${delay.toFixed(2)}s;--x:${drift}px;--r:${spin}deg"></i>`;
  }).join('');
  // 光の筋（VS のところから外へ）
  const rays = Array.from({ length: 14 }, (_, i) => `<i style="--a:${(i * 360) / 14 + ((i * 17) % 9)}deg;--l:${40 + ((i * 29) % 35)}vmax"></i>`).join('');
  // 音を出すには一度画面に触ってもらう必要がある（iPhone）。まだなら「タップして見る」から始める
  const gate = settings.sfx !== false && !sfx.sfxReady() && !reduce;
  const host = html(`
    <div class="fes-intro${reduce ? ' still' : ''}${gate ? ' wait' : ''}" role="dialog" aria-modal="true" aria-label="${esc(f.name)} ${sub}"
      style="--a:${a.color};--b:${b.color};--ad:${a.dark};--bd:${b.dark}">
      <div class="fi-stage">
        <div class="fi-panel fi-a"><div class="fi-team"><b>${esc(a.name)}</b><small>${esc(a.motto)}</small></div></div>
        <div class="fi-panel fi-b"><div class="fi-team"><b>${esc(b.name)}</b><small>${esc(b.motto)}</small></div></div>
        <div class="fi-rays" aria-hidden="true">${rays}</div>
        <div class="fi-ring" aria-hidden="true"></div>
        <div class="fi-vs" aria-hidden="true">VS</div>
      </div>
      <div class="fi-flash" aria-hidden="true"></div>
      <div class="fi-confetti" aria-hidden="true">${confetti}</div>
      <div class="fi-center">
        <div class="fi-kicker">GUMIBEN FESTIVAL</div>
        <div class="fi-title">${esc(f.name)}</div>
        <div class="fi-sub">${sub}</div>
        <div class="fi-match"><b style="color:${a.color}">${esc(a.name)}</b><span>VS</span><b style="color:${b.color}">${esc(b.name)}</b></div>
        <div class="fi-dates">${dates}</div>
        <button type="button" class="fi-go">${go}</button>
      </div>
      <div class="fi-skip">タップで閉じる</div>
      ${gate ? `<div class="fi-gate"><div class="fi-gate-icon">📣</div><div class="fi-gate-text">${esc(f.name)}のお知らせ</div><div class="fi-gate-tap">タップして見る</div></div>` : ''}
    </div>`);
  document.body.append(host);
  let done = false;
  let waiting = gate;
  let sound: sfx.Scene | null = null;
  const start = () => {
    waiting = false;
    host.classList.remove('wait');
    sound = sfx.fesIntro();
  };
  if (!gate) start();
  const close = (open = false) => {
    if (done) return;
    done = true;
    sound?.stop(0.4);
    host.classList.add('out');
    if (open) document.dispatchEvent(new CustomEvent(FES_OPEN));
    window.setTimeout(() => host.remove(), 500);
  };
  host.querySelector<HTMLElement>('.fi-go')!.addEventListener('click', (e) => {
    e.stopPropagation();
    close(true);
  });
  host.addEventListener('click', () => {
    if (!waiting) return close();
    // 音を準備してから始める（準備に少しかかる）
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
