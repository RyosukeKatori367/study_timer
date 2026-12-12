// 下のメニューのアイコンの動き（2026-12-13、ユーザーの希望。Claude のアプリのように、選んだ瞬間にそのアイコンらしく動く）。
// アイコンは SVG なので、部品（針・人・旗の布）ごとに SVG のアニメーション（SMIL の <animate>）を入れておき、
// 選ばれたときに beginElement() で 1回だけ流す。どれも 0.5 秒に収める
// - 時計：長い針が1周
// - グループ：手前の人が少し上がって下がる → 0.1 秒（動きの 0.3 周期）遅れて後ろの人も同じ
// - フェスの旗：布が1波長ぶんなびく（波が竿から先へ流れる）
// 動くものがないアイコンは、CSS の「ぽん」（ni-pop）だけ

const TAU = Math.PI * 2;

/** 旗の布の形。phase（0〜2π）で波が竿から先へ流れる。phase 0 がふだんの形。どの phase でも同じ命令の並び（形をなめらかに補間できる） */
export function flagD(phase: number): string {
  const x0 = 6.4;
  const w = 13.8;
  const top = 5;
  const h = 8.6;
  const n = 8;
  const pts = (y0: number) =>
    Array.from({ length: n + 1 }, (_, k) => {
      const u = k / n;
      // 竿のところは動かず、先へいくほど大きく揺れる
      return [x0 + w * u, y0 + 1.3 * u * Math.sin(TAU * u - phase)] as const;
    });
  const curve = (p: (readonly [number, number])[]) => {
    // Catmull-Rom を3次ベジェにして、点をなめらかにつなぐ
    let d = '';
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[Math.max(0, i - 1)];
      const b = p[i];
      const c = p[i + 1];
      const e = p[Math.min(p.length - 1, i + 2)];
      const c1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
      const c2 = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
      d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(c[0])} ${f(c[1])}`;
    }
    return d;
  };
  const f = (v: number) => v.toFixed(2);
  const t = pts(top);
  const b = pts(top + h).reverse();
  return `M${f(t[0][0])} ${f(t[0][1])}${curve(t)}L${f(b[0][0])} ${f(b[0][1])}${curve(b)}Z`;
}

const flagFrames = Array.from({ length: 9 }, (_, k) => flagD((TAU * k) / 8)).join(';');

/** フェスの旗（塗りつぶし）。布がなびくアニメーションつき */
export const FLAG_FILL =
  '<svg class="ni-fill" aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="currentColor">' +
  '<path d="M5.2 21.2V4.4" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" />' +
  `<path d="${flagD(0)}" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round">` +
  `<animate data-play attributeName="d" dur="0.5s" begin="indefinite" calcMode="linear" values="${flagFrames}" /></path></svg>`;

/** そのボタンのアイコンの動きを流す */
export function playNavIcon(btn: Element): void {
  btn.querySelectorAll<SVGAnimationElement>('.ni-fill [data-play]').forEach((a) => {
    try {
      const delay = Number(a.dataset.delay ?? 0);
      if (delay > 0) a.beginElementAt(delay);
      else a.beginElement();
    } catch {
      /* 動かなくても困らない */
    }
  });
}

/** nav のボタンが選ばれたら（aria-current がついたら）、そのアイコンを動かす */
export function installNavIcons(nav: HTMLElement): void {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  new MutationObserver((list) => {
    for (const m of list) {
      const b = m.target as HTMLElement;
      if (m.attributeName === 'aria-current' && b.getAttribute('aria-current') === 'page' && m.oldValue !== 'page') playNavIcon(b);
    }
  }).observe(nav, { attributes: true, attributeFilter: ['aria-current'], attributeOldValue: true, subtree: true });
}
