// ランクの使い方のスライド（2026-12-15、ユーザーの希望「ランクタブのアナウンスで画像付き使い方スライド」）。
// はじめてランクのタブを開いたときに1回（この端末で）。ランクのタブの右上の「?」からもう一度見られる。
// 画面の写真は public/rank-guide/*.webp（偽のデータで撮ったもの）。アイコンはその場で描く

import { EPHEMERAL, RANKS } from '../rank';
import { rankIcon } from '../rank-icons';
import { ui } from '../sfx';
import { html } from '../ui/dom';

const SEEN = 'studytimer:rankGuide';
const img = (name: string, alt: string) =>
  `<img class="rg-shot" src="${import.meta.env.BASE_URL}rank-guide/${name}.webp" alt="${alt}" draggable="false" decoding="async">`;

interface Slide {
  title: string;
  art: string;
  text: string[];
}

const ladderArt = () => `
  <div class="rg-ladder">
    <div class="rg-top">${rankIcon(EPHEMERAL.id, { season: 'c1s2', px: 76 })}<b>${EPHEMERAL.name}</b></div>
    <div class="rg-grid">${RANKS.slice()
      .reverse()
      .map((r) => `<div class="rq-c-${r.id}">${rankIcon(r.id, { px: 56 })}<b>${r.name}</b></div>`)
      .join('')}</div>
  </div>`;

const SLIDES = (): Slide[] => [
  {
    title: 'ランクが始まりました',
    art: ladderArt(),
    text: ['勉強時間で同じランクの人と競って、上のランクをめざします', 'シーズンのはじめは全員ブロンズ。いちばん上は、Astral の1位だけがなれる Ephemeral'],
  },
  {
    title: '3日ごとの「ラダー」',
    art: img('ladder', 'ランクのタブの今のランクと、このラダーの自分の時間'),
    text: ['シーズンを3日ずつに分けます（朝4時で区切り）。この3日の勉強時間で比べます', '記録すれば自動で参加。1日10時間まで数えて、手入力の記録も入ります'],
  },
  {
    title: '昇格と降格',
    art: img('result', 'ラダーの結果の表。上位は▲、下位は▼'),
    text: ['上位30%に入れば昇格 ▲（シルバー・ゴールドへは、上のランクの残留ラインも必要。プラチナから上は順位だけ）', '下位30%か、残留ラインに届かなければ降格 ▼。ラダーのあいだに1回も記録しないと1つ下がります'],
  },
  {
    title: '結果は朝7時ごろ',
    art: img('reveal', '結果発表の画面'),
    text: ['ラダーが終わるまで、ほかの人の時間は見えません', '終わって3時間後に結果が出て、ランクのタブを開くと結果発表'],
  },
  {
    title: '世界で1人の Ephemeral',
    art: `<div class="rg-eph">${rankIcon(EPHEMERAL.id, { season: 'c1s2', px: 170 })}</div>`,
    text: ['Astral のラダーで1位になると（3人以上のとき）、次の3日間は Ephemeral', 'また1位なら続投。Astral の人と、いちばん上を取り合います'],
  },
  {
    title: '報酬はランクのアイコン',
    art: `<div class="rg-rew">${[...RANKS.map((r) => r.id), EPHEMERAL.id].map((id) => rankIcon(id, { season: 'c1s2', px: 64 })).join('')}<small>C1S2 のアイコン</small></div>`,
    text: [
      'そのランク以上で3回ラダーに参加するか、シーズンが終わったときにそのランク以上なら、そのランクのアイコン（シーズンごとに模様が変わります）',
      '12/21 まではプレシーズン（試運転・報酬なし）。本番は 12/22 からの C1S2',
    ],
  },
];

export const rankGuideSeen = (): boolean => {
  try {
    return localStorage.getItem(SEEN) === '1';
  } catch {
    return true;
  }
};

/** 使い方のスライドを開く。閉じたら done */
export function openRankGuide(done?: () => void): void {
  document.querySelector('.rank-guide')?.remove();
  const slides = SLIDES();
  const root = html(`
    <div class="rank-guide" role="dialog" aria-modal="true" aria-label="ランクの使い方">
      <button type="button" class="rg-skip" data-rg-close>スキップ</button>
      <div class="rg-pager">
        ${slides
          .map(
            (s, i) => `
          <section class="rg-slide" aria-label="${i + 1}/${slides.length}">
            <div class="rg-art">${s.art}</div>
            <h2>${s.title}</h2>
            ${s.text.map((t) => `<p>${t}</p>`).join('')}
          </section>`,
          )
          .join('')}
      </div>
      <div class="rg-foot">
        <div class="rg-dots">${slides.map((_, i) => `<i${i === 0 ? ' class="on"' : ''}></i>`).join('')}</div>
        <button type="button" class="btn primary rg-next" data-rg-next>次へ</button>
      </div>
    </div>`);
  document.getElementById('app')!.append(root);
  ui('open');
  const pager = root.querySelector<HTMLElement>('.rg-pager')!;
  const dots = [...root.querySelectorAll<HTMLElement>('.rg-dots i')];
  const next = root.querySelector<HTMLElement>('[data-rg-next]')!;
  let page = 0;
  const mark = () => {
    dots.forEach((d, i) => d.classList.toggle('on', i === page));
    next.textContent = page === slides.length - 1 ? 'はじめる' : '次へ';
  };
  pager.addEventListener(
    'scroll',
    () => {
      const i = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
      if (i !== page) {
        page = i;
        mark();
      }
    },
    { passive: true },
  );
  const close = () => {
    try {
      localStorage.setItem(SEEN, '1');
    } catch {
      /* 次にまた出るだけ */
    }
    root.classList.add('out');
    setTimeout(() => root.remove(), 260);
    done?.();
  };
  next.onclick = () => {
    if (page >= slides.length - 1) return close();
    page++;
    pager.scrollTo({ left: pager.clientWidth * page, behavior: 'smooth' });
    mark();
  };
  root.querySelector<HTMLElement>('[data-rg-close]')!.onclick = close;
}
