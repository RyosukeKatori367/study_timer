// 下のメニューのアイコンの動き（2026-12-13、ユーザーの希望。Claude のアプリのように、選んだ瞬間にそのアイコンらしく動く）。
// アイコンは SVG なので、部品（針・人・旗の布）ごとに SVG のアニメーション（SMIL の <animate>）を入れておき、
// 選ばれたときに beginElement() で 1回だけ流す。どれも 0.5 秒に収める
// - 時計：長い針が1周
// - グループ：手前の人が少し上がって下がる → 0.1 秒（動きの 0.3 周期）遅れて後ろの人も同じ
// - フェスの旗：布が1波長ぶんなびく（波が竿から先へ流れる）
// - 統計（JS で描く、約1.1秒。ユーザーの希望で凝ったもの）：左から折れ線が流れ星のように伸びる（尾は横幅の半分で、古いところから薄くなる）。
//   頂点（高さはランダム）に丸が3つ、ぽんと出る → 右まで行ったら線だけ消え、丸が跡を残しながら下へ落ちて地面を突き抜ける
//   （地面より下は見えない）→ 残った跡が棒グラフ → いつもの高さにそろう
// どの動きも、最後だけ少しゆっくりになる（2026-12-13、ユーザーの希望）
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

/** 3次ベジェのイーズ（CSS の cubic-bezier と同じ）。x → y */
export function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const bx = (t: number) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
  const by = (t: number) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 20; k++) {
      const m = (lo + hi) / 2;
      if (bx(m) < x) lo = m;
      else hi = m;
    }
    return by((lo + hi) / 2);
  };
}
/** 最後だけ少しゆっくりになるイーズ（はじめはまっすぐ） */
export const easeEnd = bezier(0.35, 0.35, 0.62, 1);

// 旗：波の進み方に easeEnd をかけて、16 こまに分ける（こまの間はまっすぐ補間）
const flagFrames = Array.from({ length: 17 }, (_, k) => flagD(TAU * easeEnd(k / 16))).join(';');

/** フェスの旗（塗りつぶし）。布がなびくアニメーションつき */
export const FLAG_FILL =
  '<svg class="ni-fill" aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="currentColor">' +
  '<path d="M5.2 21.2V4.4" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" />' +
  `<path d="${flagD(0)}" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round">` +
  `<animate data-play attributeName="d" dur="0.5s" begin="indefinite" calcMode="linear" values="${flagFrames}" /></path></svg>`;

// ---- 統計：流れ星の折れ線 → 落ちる丸 → 棒グラフ ----

const GROUND = 20.6; // 地面（棒の下）
const BAR_X = [5.8, 12, 18.2]; // 棒のまん中
const BAR_TOP = [12.4, 7.4, 3.4]; // いつもの棒の上
const R = 2.2; // 丸の半径＝棒の幅の半分
const LINE_FROM = 1.4;
const LINE_TO = 22.6;
const TAIL = 12; // 尾の長さ（横幅 24 の半分）
// 時間（ミリ秒）
const T_GROW = 420; // 線が左から右まで
const T_FADE = 130; // 線が消える
const T_FALL0 = 440; // 丸が落ちはじめる（左から 50ms ずつ遅れて）
const T_FALL_GAP = 50;
const T_FALL = 380;
const T_SETTLE = 250; // 棒がいつもの高さにそろう
const T_POP = 150; // 丸がぽんと出る
const fallEase = bezier(0.8, 0, 0.25, 1); // 緩急つよめ（地面より下でゆっくりになるので、見えるところは加速して突き抜ける）
const easeOutBack = (t: number) => {
  const c = 1.9;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
};
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const running = new WeakMap<SVGSVGElement, { stop: () => void }>();

export function playStatsIcon(svg: SVGSVGElement): void {
  running.get(svg)?.stop();
  const original = svg.innerHTML;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  // 折れ線の点：左はし・3つの頂点（棒のまん中）・右はし。高さはランダム
  const tops = BAR_X.map(() => rnd(4.5, 14.5));
  const pts: [number, number][] = [
    [LINE_FROM, rnd(9, 17)],
    ...BAR_X.map((x, i) => [x, tops[i]] as [number, number]),
    [LINE_TO, rnd(6, 16)],
  ];
  const NS = 'http://www.w3.org/2000/svg';
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  svg.replaceChildren();
  const defs = el('defs', {});
  // 尾：頭から TAIL 手前まで、だんだん薄く
  const grad = el('linearGradient', { id: 'ni-st-grad', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 1, y2: 0 });
  grad.append(el('stop', { offset: 0, 'stop-color': 'currentColor', 'stop-opacity': 0 }), el('stop', { offset: 1, 'stop-color': 'currentColor', 'stop-opacity': 1 }));
  // 線は頭より右を見せない
  const lineClip = el('clipPath', { id: 'ni-st-head' });
  const headRect = el('rect', { x: 0, y: 0, width: 0, height: 24 });
  lineClip.append(headRect);
  // 地面より下は見せない
  const groundClip = el('clipPath', { id: 'ni-st-ground' });
  groundClip.append(el('rect', { x: 0, y: 0, width: 24, height: GROUND }));
  defs.append(grad, lineClip, groundClip);
  const line = el('polyline', {
    points: pts.map((p) => p.join(',')).join(' '),
    fill: 'none',
    stroke: 'url(#ni-st-grad)',
    'stroke-width': 1.9,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'clip-path': 'url(#ni-st-head)',
  });
  const marks = el('g', { 'clip-path': 'url(#ni-st-ground)' });
  const bars = BAR_X.map((x) => el('rect', { x: x - R, width: R * 2, rx: R, y: 0, height: 0 }));
  const dots = BAR_X.map((x) => el('circle', { cx: x, cy: 0, r: 0 }));
  marks.append(...bars, ...dots);
  svg.append(defs, line, marks);

  const fallStart = (i: number) => T_FALL0 + T_FALL_GAP * i;
  const settleStart = fallStart(BAR_X.length - 1) + T_FALL * 0.62;
  const total = settleStart + T_SETTLE;
  let t0 = 0;
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    running.delete(svg);
    svg.innerHTML = original;
  };
  running.set(svg, { stop });
  const frame = (now: number) => {
    if (!t0) t0 = now;
    const t = now - t0;
    // 線：頭が左から右へ（最後だけ少しゆっくり）。尾は頭から TAIL まで
    const head = lerp(LINE_FROM, LINE_TO, easeEnd(clamp01(t / T_GROW)));
    headRect.setAttribute('width', (head + 1.2).toFixed(2));
    grad.setAttribute('x1', (head - TAIL).toFixed(2));
    grad.setAttribute('x2', head.toFixed(2));
    line.setAttribute('opacity', (1 - clamp01((t - T_GROW) / T_FADE)).toFixed(3));
    const settle = easeEnd(clamp01((t - settleStart) / T_SETTLE));
    BAR_X.forEach((x, i) => {
      // 丸：頭が通ったら、ぽんと出る
      const passAt = (T_GROW * (x - LINE_FROM)) / (LINE_TO - LINE_FROM);
      const pop = clamp01((t - passAt * 0.85) / T_POP);
      const fall = fallEase(clamp01((t - fallStart(i)) / T_FALL));
      const cy = lerp(tops[i], GROUND + 14, fall);
      dots[i].setAttribute('r', pop > 0 ? (R * Math.max(0, easeOutBack(pop))).toFixed(2) : '0');
      dots[i].setAttribute('cy', cy.toFixed(2));
      // 跡（棒）：もとの高さから丸のところまで。落ちきったら、いつもの高さへそろう
      const top = lerp(tops[i], BAR_TOP[i], settle);
      const bottom = fall > 0 ? cy + R : top;
      bars[i].setAttribute('y', (top - R).toFixed(2));
      bars[i].setAttribute('height', Math.max(0, bottom - top + R * (fall > 0 ? 1 : 0)).toFixed(2));
    });
    if (t >= total) return stop();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

/** そのボタンのアイコンの動きを流す */
export function playNavIcon(btn: Element): void {
  const js = btn.querySelector<SVGSVGElement>('.ni-fill[data-play-js="stats"]');
  if (js) playStatsIcon(js);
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
