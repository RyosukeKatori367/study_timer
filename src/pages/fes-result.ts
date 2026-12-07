// フェスの結果発表（全画面。2026-12-07、ユーザーの希望）。結果が確定して（終わった次の日の0:00）、確定した結果を読めたら1回だけ出す。
// 流れ：「結果発表」がドン → 3つの部門が1つずつ（両陣営の棒が伸びて、勝ったほうの色に）→ 優勝した陣営の色が広がって「優勝！」→ 紙吹雪 → ボタン
// 時刻は sfx.fesResult と style.css の .fes-result に合わせる：0.3 見出し／1.5・2.7・3.9 部門／5.2 優勝／6.3 ボタン

import { audioCtx, unlockAudio } from '../audio';
import { CATEGORIES, fromFinal, myTeam, teamOf, type Fes, type FesFinal, type FesScore } from '../fes';
import * as sfx from '../sfx';
import { settings } from '../store';
import { HOUR } from '../time';
import { esc, html } from '../ui/dom';

const hours = (ms: number): string => `${(ms / HOUR).toFixed(1)}時間`;

function value(s: FesScore, cat: (typeof CATEGORIES)[number]['id'], team: string): { text: string; v: number } {
  const t = s.teams.find((x) => x.id === team)!;
  if (cat === 'time') return { text: hours(t.perHead), v: t.perHead };
  if (cat === 'land') return { text: `${t.land}点`, v: t.land };
  return { text: `${Math.round(t.rate * 100)}%`, v: t.rate };
}

export function playFesResult(f: Fes, fin: FesFinal, onOpen: () => void): void {
  document.querySelector('.fes-result')?.remove();
  const s = fromFinal(f, fin);
  const [a, b] = f.teams;
  const win = teamOf(f, s.winner ?? undefined);
  const mine = myTeam(f);
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const gate = settings.sfx !== false && !sfx.sfxReady() && !reduce;
  const rows = CATEGORIES.map((c, i) => {
    const va = value(s, c.id, a.id);
    const vb = value(s, c.id, b.id);
    const max = Math.max(1e-9, va.v, vb.v);
    const w = teamOf(f, s.wins[c.id] ?? undefined);
    return `
      <div class="fr-row" style="--i:${i};--w:${w?.color ?? '#888'}">
        <div class="fr-cat"><span>${i + 1}</span>${esc(c.name)}</div>
        <div class="fr-bars">
          <div class="fr-bar fr-a${w?.id === a.id ? ' win' : ''}"><i style="--p:${(va.v / max) * 100}%"></i><b>${esc(va.text)}</b></div>
          <div class="fr-bar fr-b${w?.id === b.id ? ' win' : ''}"><i style="--p:${(vb.v / max) * 100}%"></i><b>${esc(vb.text)}</b></div>
        </div>
        <div class="fr-chip">${w ? `${esc(w.name)}の勝ち` : '引き分け'}</div>
      </div>`;
  }).join('');
  const colors = [win?.color ?? a.color, '#ffffff', '#ffe08a', win?.color ?? b.color];
  const confetti = win
    ? Array.from({ length: 50 }, (_, i) => {
        const left = (i * 37 + 7) % 100;
        const dur = 2.6 + ((i * 13) % 20) / 10;
        const delay = 5.3 + ((i * 29) % 12) / 10;
        return `<i style="left:${left}%;width:${5 + ((i * 7) % 5)}px;height:${8 + ((i * 11) % 8)}px;background:${colors[i % colors.length]};--t:${dur.toFixed(1)}s;--d:${delay.toFixed(2)}s;--x:${((i * 23) % 60) - 30}px;--r:${360 + ((i * 47) % 540)}deg"></i>`;
      }).join('')
    : '';
  const mineLine = mine ? (win ? (win.id === mine.id ? 'あなたの陣営の優勝です！' : `あなたは${esc(mine.name)}。おつかれさまでした`) : 'おつかれさまでした') : '';
  const host = html(`
    <div class="fes-result${reduce ? ' still' : ''}${gate ? ' wait' : ''}" role="dialog" aria-modal="true" aria-label="${esc(f.name)} 結果発表"
      style="--a:${a.color};--b:${b.color};--w:${win?.color ?? '#999'}">
      <div class="fr-flood" aria-hidden="true"></div>
      <div class="fi-confetti" aria-hidden="true">${confetti}</div>
      <div class="fr-center">
        <div class="fr-kicker">${esc(f.name)}</div>
        <div class="fr-title">結果発表</div>
        <div class="fr-teams"><b style="color:${a.color}">${esc(a.name)}</b><span>VS</span><b style="color:${b.color}">${esc(b.name)}</b></div>
        <div class="fr-rows">${rows}</div>
        <div class="fr-final">
          <div class="fr-count"><b style="color:${a.color}">${s.count[a.id]}</b><span>部門</span><b style="color:${b.color}">${s.count[b.id]}</b></div>
          <div class="fr-win">${win ? `🏆 ${esc(win.name)} 優勝！` : '引き分け'}</div>
          ${mineLine ? `<div class="fr-mine">${mineLine}</div>` : ''}
        </div>
        <button type="button" class="fr-go">${mine ? '結果と報酬を見る ›' : '結果を見る ›'}</button>
      </div>
      <div class="fi-skip fr-skip">タップで閉じる</div>
      ${gate ? `<div class="fr-gate"><div class="fi-gate-icon">🏆</div><div class="fi-gate-text">${esc(f.name)} 結果発表</div><div class="fi-gate-tap">タップして見る</div></div>` : ''}
    </div>`);
  document.body.append(host);
  let done = false;
  let waiting = gate;
  let sound: sfx.Scene | null = null;
  const start = () => {
    waiting = false;
    host.classList.remove('wait');
    sound = sfx.fesResult(!!win);
  };
  if (!gate) start();
  const close = (open = false) => {
    if (done) return;
    done = true;
    sound?.stop(0.4);
    host.classList.add('out');
    if (open) onOpen();
    window.setTimeout(() => host.remove(), 500);
  };
  host.querySelector<HTMLElement>('.fr-go')!.addEventListener('click', (e) => {
    e.stopPropagation();
    close(true);
  });
  host.addEventListener('click', () => {
    if (!waiting) return close();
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
