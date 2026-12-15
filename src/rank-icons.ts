// ランクのアイコン（2026-12-15、ユーザーと決めた形）。SVG の文字列を作る。
// 土台はアプリのアイコンのグミの立方体（斜めから見ると六角形）。上のランクほど飾りが増える。
// - Astral：薄紫の立方体に星の粒、軌道の輪、上に四芒星（集中線・後光はなし）
// - Ephemeral：真っ黒と白（このアプリは背景が暗いので、反転して白い立方体）。右側がひび割れから三角の破片になって散る（disintegrate）。
//   破片はシーズンの id をたねにした乱数で作るので、シーズンごとに割れ方が変わる。小さいときは大きい破片だけ
// 色の変わるところ（Ephemeral のインクとすきま）は CSS の .ri-ink・.ri-gap（style.css）

import { EPHEMERAL, RANKS } from './rank';

const HEX = '0,-30 26,-15 26,15 0,30 -26,15 -26,-15';
const RING = '0,-38 32.9,-19 32.9,19 0,38 -32.9,19 -32.9,-19';

const cube = (top: string, left: string, right: string, shine = '#ffffff') =>
  `<polygon points="0,-30 26,-15 0,0 -26,-15" fill="${top}"/><polygon points="-26,-15 0,0 0,30 -26,15" fill="${left}"/><polygon points="0,0 26,-15 26,15 0,30" fill="${right}"/><line x1="-13" y1="-18" x2="-2" y2="-24" stroke="${shine}" stroke-width="2" stroke-linecap="round" opacity="0.9"/>`;
const ring = (c: string) => `<polygon points="${RING}" fill="none" stroke="${c}" stroke-width="1.5"/>`;

/** 中身（-80〜80 の座標）。Ephemeral 以外 */
const BODY: Record<string, string> = {
  bronze: `${cube('#E7AE80', '#B87333', '#8A5226', '#FBEFE4')}<polygon points="${HEX}" fill="none" stroke="#F0C9A0" stroke-width="1.5"/>`,
  silver: `${ring('#C3CAD2')}${cube('#F2F4F6', '#C3CAD2', '#8E98A3')}`,
  gold: `<polygon points="-36,-12 -54,0 -36,12 -41,0" fill="#E8B33A"/><polygon points="36,-12 54,0 36,12 41,0" fill="#E8B33A"/>${ring('#FFD66B')}${cube('#FFE7A3', '#E8B33A', '#B9851A', '#FFF8E1')}`,
  platinum: `<polygon points="-36,-14 -60,-8 -46,0 -60,8 -36,14" fill="#3FD0C9"/><polygon points="36,-14 60,-8 46,0 60,8 36,14" fill="#3FD0C9"/><polygon points="-7,-40 0,-54 7,-40" fill="#3FD0C9"/>${ring('#9CF5EE')}${cube('#C9FFF8', '#3FD0C9', '#1E8E8A')}`,
  diamond: `<polygon points="-36,-14 -62,-10 -48,0 -62,10 -36,14" fill="#4A8BFF"/><polygon points="36,-14 62,-10 48,0 62,10 36,14" fill="#4A8BFF"/><polygon points="-8,-40 0,-56 8,-40" fill="#4A8BFF"/><polygon points="-6,40 0,52 6,40" fill="#4A8BFF"/>${ring('#A9C8FF')}<polygon points="0,-30 26,-15 0,0" fill="#EAF2FF"/><polygon points="0,-30 0,0 -26,-15" fill="#C2D8FF"/><polygon points="-26,-15 0,0 -26,15" fill="#6FA2FF"/><polygon points="0,0 0,30 -26,15" fill="#4A8BFF"/><polygon points="0,0 26,-15 26,15" fill="#3468D9"/><polygon points="0,0 26,15 0,30" fill="#2457C5"/>`,
  astral: `<g transform="scale(1.1)">${ring('#E4D6FF')}${cube('#F1E8FF', '#CDB8F7', '#9F86E3')}<circle cx="-9" cy="8" r="1.3" fill="#fff"/><circle cx="-17" cy="17" r="0.9" fill="#fff"/><circle cx="-6" cy="20" r="1" fill="#fff"/><circle cx="10" cy="5" r="1.3" fill="#fff"/><circle cx="18" cy="14" r="0.9" fill="#fff"/><circle cx="8" cy="18" r="1" fill="#fff"/><circle cx="20" cy="-3" r="0.8" fill="#fff"/><ellipse cx="0" cy="0" rx="51" ry="13" fill="none" stroke="#E4D6FF" stroke-width="1.3" transform="rotate(-18)"/><circle cx="45" cy="-16.5" r="3" fill="#F1E8FF"/><polygon points="0,-56 2.3,-48.3 9,-46 2.3,-43.7 0,-36 -2.3,-43.7 -9,-46 -2.3,-48.3" fill="#fff"/></g>`,
};

function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const H: [number, number][] = [
  [0, -40],
  [34.64, -20],
  [34.64, 20],
  [0, 40],
  [-34.64, 20],
  [-34.64, -20],
];
function inHex(x: number, y: number): boolean {
  for (let i = 0; i < 6; i++) {
    const a = H[i];
    const b = H[(i + 1) % 6];
    if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false;
  }
  return true;
}
const f2 = (n: number) => Math.round(n * 100) / 100;
let clipN = 0;

/** Ephemeral（崩れて散る立方体）。seed はシーズンの id */
function ephemeral(seed: string, small: boolean): string {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  const r = rng(h);
  const ph = r() * 6.28;
  const ph2 = r() * 6.28;
  const amp = 5 + r() * 4;
  const bx = (y: number) => -2 + amp * Math.sin(y * 0.09 + ph) + 3 * Math.sin(y * 0.31 + ph2);
  const id = '__CLIP__';
  const cp: string[] = [];
  for (let y = -48; y <= 48; y += 3) cp.push(`${f2(bx(y))},${y}`);
  cp.push('-75,48', '-75,-48');
  let s = `<defs><clipPath id="${id}"><polygon points="${cp.join(' ')}"/></clipPath></defs><g clip-path="url(#${id})">`;
  s += `<polygon class="ri-ink" points="${H.map((p) => p.join(',')).join(' ')}"/>`;
  s += '<g class="ri-gap" stroke-width="1.4" stroke-linecap="round" fill="none"><line x1="0" y1="0" x2="34.64" y2="-20"/><line x1="0" y1="0" x2="-34.64" y2="-20"/><line x1="0" y1="0" x2="0" y2="40"/></g>';
  if (!small) {
    for (let k = 0; k < 7; k++) {
      const y0 = (r() - 0.5) * 66;
      let x = bx(y0);
      let y = y0;
      if (!inHex(x - 3, y)) continue;
      const p = [`${f2(x)},${f2(y)}`];
      let ang = Math.PI + (r() - 0.5) * 0.9;
      const n = 2 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const L = 3 + r() * 5;
        ang += (r() - 0.5) * 0.9;
        x += Math.cos(ang) * L;
        y += Math.sin(ang) * L;
        p.push(`${f2(x)},${f2(y)}`);
      }
      s += `<polyline class="ri-gap" points="${p.join(' ')}" fill="none" stroke-width="${f2(0.5 + r() * 0.5)}"/>`;
    }
  }
  s += '</g>';
  // 破片：ゆらした格子を三角に割って、ひびの線より右を飛ばす（線から遠いほど遠く・大きく回して・小さく・まばらに）
  const st = small ? 11 : 6.2;
  const N = Math.ceil(92 / st);
  const P: [number, number][][] = [];
  for (let i = 0; i <= N; i++) {
    P[i] = [];
    for (let j = 0; j <= N; j++) {
      const edge = i === 0 || j === 0 || i === N || j === N;
      const x = -46 + i * st;
      const y = -46 + j * st;
      P[i][j] = [x + (edge ? 0 : (r() - 0.5) * st * 0.75), y + (edge ? 0 : (r() - 0.5) * st * 0.75)];
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const a = P[i][j];
      const b = P[i + 1][j];
      const c = P[i + 1][j + 1];
      const d = P[i][j + 1];
      const tris = r() < 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
      for (const tr of tris) {
        const cx = (tr[0][0] + tr[1][0] + tr[2][0]) / 3;
        const cy = (tr[0][1] + tr[1][1] + tr[2][1]) / 3;
        if (!inHex(cx, cy)) continue;
        const fx = cx - bx(cy);
        if (fx < 0) continue;
        const t = fx / 42;
        if (r() < t * 0.45) continue;
        const dd = t ** 1.6 * 40 * (0.5 + r());
        const dx = dd + t * 3 * r();
        const dy = (r() - 0.55) * dd * 0.55;
        const ang = (r() - 0.5) * t * 140;
        const sc = 1 - 0.5 * Math.min(1, t) * r();
        s += `<polygon class="ri-ink ri-gap" stroke-width="${small ? 1.4 : 0.7}" points="${tr.map((p) => `${f2(p[0])},${f2(p[1])}`).join(' ')}" transform="translate(${f2(cx + dx)},${f2(cy + dy)}) rotate(${f2(ang)}) scale(${f2(sc)}) translate(${f2(-cx)},${f2(-cy)})"/>`;
      }
    }
  }
  if (!small) {
    for (let k = 0; k < 70; k++) {
      const x = 26 + r() ** 1.3 * 50;
      const y = (r() - 0.5) * 72;
      if (r() < (x - 26) / 70) continue;
      const sz = 0.7 + r() * 3.4 * (1 - (x - 26) / 60);
      const a0 = r() * 6.28;
      const p: string[] = [];
      for (let q = 0; q < 3; q++) {
        const an = a0 + q * 2.09 + (r() - 0.5) * 1.1;
        const rr = sz * (0.6 + r() * 0.7);
        p.push(`${f2(x + Math.cos(an) * rr)},${f2(y + Math.sin(an) * rr)}`);
      }
      s += `<polygon class="ri-ink" points="${p.join(' ')}"/>`;
    }
  }
  return s;
}

const cache = new Map<string, string>();

/** ランクのアイコン（id は RANKS の id か 'ephemeral'、season は破片のたね、px は表示の大きさ） */
export function rankIcon(id: string, opts: { season?: string; px?: number; label?: string } = {}): string {
  const px = opts.px ?? 64;
  const small = px < 44;
  const k = `${id}|${opts.season ?? ''}|${small ? 1 : 0}`;
  let body = cache.get(k);
  if (!body) {
    body = id === EPHEMERAL.id ? ephemeral(opts.season ?? 'c1s1', small) : (BODY[id] ?? BODY.bronze);
    cache.set(k, body);
  }
  const name = opts.label ?? (id === EPHEMERAL.id ? EPHEMERAL.name : RANKS.find((r) => r.id === id)?.name ?? '');
  if (body.includes('__CLIP__')) body = body.replaceAll('__CLIP__', `ri-clip${++clipN}`);
  return `<svg class="rank-icon ri-${id}" viewBox="-80 -80 160 160" width="${px}" height="${px}" role="img" aria-label="${name}">${body}</svg>`;
}
