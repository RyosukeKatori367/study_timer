// シーズンとランクを閉じるお知らせ「スタプラで良くね」（2026-12-24、ユーザーの指示。名前もユーザー）。
// アプリを開いたとき、1人1回だけ（この端末で）まん中にカードで出す。1/31 を過ぎたら出さない。
// 見た目は新しいタグのお知らせ（.nt-intro）と同じ。計測中やほかの全画面が出ているときは待つ。

import { openGifts } from '../gifts';
import { seasonsClosed } from '../seasons';
import { ui } from '../sfx';
import { html } from '../ui/dom';

const SEEN = 'studytimer:closingIntro';
const UNTIL = Date.UTC(2027, 0, 31, 15);
const GIFT = '20261224';

const seen = (): boolean => {
  try {
    return localStorage.getItem(SEEN) === '1';
  } catch {
    return true;
  }
};

/** 起動したときに呼ぶ：出せるようになるまで少しずつ見る */
export function watchClosingIntro(openGift: () => void): void {
  const over = () => seen() || Date.now() >= UNTIL;
  if (over()) return;
  const id = window.setInterval(() => {
    if (over()) return window.clearInterval(id);
    if (document.visibilityState !== 'visible') return;
    if (!document.getElementById('run')?.hidden) return;
    if (document.querySelector('.fes-intro, .fes-result, .season-intro, .one-intro, .nt-intro, .rank-guide, .rank-reveal, .fullpage, #sheet .sheet-panel, #gacha, .rv-shape, #menu')) return;
    playClosingIntro(openGift);
  }, 1200);
}

export function playClosingIntro(openGift: () => void): void {
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    /* 覚えられなければ、次もまた出る */
  }
  const closed = seasonsClosed();
  const gift = openGifts().some((g) => g.id === GIFT);
  const rows: [string, string][] = closed
    ? [['1/31まで', '達成したシーズンの報酬を、ホームから受け取れます']]
    : [
        ['12/30まで', '最後のシーズンと、最後のラダー'],
        ['12/31', '朝7時ごろ、ランクの最後の結果'],
        ['1/1', '「シーズン」と「ランク」のタブが消えます'],
      ];
  const host = html(`
    <div class="nt-intro" role="dialog" aria-modal="true" aria-label="スタプラで良くね">
      <div class="nt-card">
        <button type="button" class="nt-x" aria-label="閉じる">×</button>
        <div class="nt-kicker">サ終</div>
        <div class="nt-head">スタプラで良くね</div>
        <p class="nt-note cl-lead">シーズンとランクは${closed ? '終了しました' : '、12/31 で終了します'}。</p>
        <div class="nt-list">${rows.map(([d, t], i) => `<div class="nt-row cl-row" style="--i:${i}"><b>${d}</b><span>${t}</span></div>`).join('')}</div>
        <p class="nt-note">タイマー・統計・グループ・ガチャは<br>これまで通り使えます。</p>
        <button type="button" class="btn primary nt-ok">${gift ? '全員に20,000グミ・受け取る' : 'OK'}</button>
      </div>
    </div>`);
  document.body.append(host);
  ui('open');
  const close = () => {
    host.classList.add('out');
    window.setTimeout(() => host.remove(), 260);
  };
  host.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('.nt-x')) close();
    else if (t.closest('.nt-ok')) {
      close();
      if (gift) window.setTimeout(openGift, 280);
    }
  });
}
