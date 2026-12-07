// ライトモード（2026-12-04、ユーザーの希望）を CSS から自動で作る Vite のプラグイン。
//
// グミ勉の CSS は黒い背景の前提で、白・灰色（無彩色）を直接書いている。それを1つずつ書き換えるのは大変なので、
// ビルドのときに src/style.css の無彩色を CSS の変数に置き換える：
//   color: #ddd            → color: var(--n-dddddd, #ddd)
//   rgba(255,255,255,0.1)  → rgba(var(--ink, 255, 255, 255), 0.1)
// ふだん（ダーク）は変数が無いので、うしろの元の色がそのまま使われる。html に .lm が付くと、
// 最後に足した html.lm { --n-dddddd: #3e3e3e; … } で明るさが入れ替わる（背景は明るく、文字は暗く）。
// 色のついた色（テーマ・レア度・タグなど）はそのまま。影の黒もそのまま。
// 黒のままにしたいところ（KEEP_DARK）は、変数を initial に戻して元の色にする。
// 新しく CSS を書くときも、ふつうに #fff などと書けば自動でライトモードに対応する。

import type { Plugin } from 'vite';

/** ライトモードでも黒い見た目のままにするところ */
const KEEP_DARK = [
  '.tag',
  '.rarity',
  '#reveal',
  '#gacha',
  '.fes-intro',
  '.one-intro',
  '.fes-result',
  '.season-intro',
  '#fes-ticker',
  '.fes-hero',
  '.fes-team',
  '.fes-me',
  '.perk-prev',
  '.bgm-jacket',
  '[data-keep-dark]',
];

/** 黒のままにするところで、:root の変数を元（ダーク）の値に戻す */
const ROOT_DARK: Record<string, string> = {
  '--bg': '#000',
  '--card': '#1c1c1c',
  '--line': '#4a4a4a',
  '--muted': '#a8a8a8',
  '--light': 'var(--light-dark, #e6e6e6)',
};

/** ダークの明るさ（0〜255）→ ライトの明るさ。背景は明るい灰色、カードは白、文字は黒に近く */
const CURVE: [number, number][] = [
  [0, 242],
  [12, 248],
  [28, 255],
  [40, 238],
  [60, 222],
  [90, 198],
  [130, 160],
  [168, 112],
  [200, 82],
  [221, 62],
  [240, 38],
  [255, 22],
];

export function lightOf(v: number): number {
  for (let i = 1; i < CURVE.length; i++) {
    const [x0, y0] = CURVE[i - 1];
    const [x1, y1] = CURVE[i];
    if (v <= x1) return Math.round(y0 + ((y1 - y0) * (v - x0)) / (x1 - x0));
  }
  return CURVE[CURVE.length - 1][1];
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

/** '#ddd' '#dddddd' '#dddddd80' → [r, g, b, a?] */
function parseHex(h: string): [number, number, number, number | undefined] | null {
  let s = h.slice(1);
  if (s.length === 3 || s.length === 4) s = [...s].map((c) => c + c).join('');
  if (s.length !== 6 && s.length !== 8) return null;
  const n = (i: number) => parseInt(s.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), s.length === 8 ? n(6) / 255 : undefined];
}

const neutral = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b) <= 6;

export function transformCss(css: string): string {
  const grays = new Set<number>();
  const rgbGrays = new Set<number>();

  const mapValue = (prop: string, value: string): string => {
    const shadow = /shadow/i.test(prop) || /drop-shadow/i.test(value);
    // #rgb / #rrggbb / #rrggbbaa
    value = value.replace(/#[0-9a-f]{3,8}\b/gi, (m) => {
      const c = parseHex(m);
      if (!c || !neutral(c[0], c[1], c[2])) return m;
      const v = Math.round((c[0] + c[1] + c[2]) / 3);
      if (shadow && v <= 24) return m;
      if (c[3] !== undefined) {
        if (v >= 250) return `rgba(var(--ink, 255, 255, 255), ${c[3].toFixed(3)})`;
        if (v <= 5) return m;
        rgbGrays.add(v);
        return `rgba(var(--nr-${v}, ${v}, ${v}, ${v}), ${c[3].toFixed(3)})`;
      }
      grays.add(v);
      return `var(--n-${hex2(v)}, ${m})`;
    });
    // rgb() / rgba()（数字で書いたもの）
    value = value.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+%?)\s*)?\)/gi, (m, r, g, b, a) => {
      const [R, G, B] = [Number(r), Number(g), Number(b)];
      if (!neutral(R, G, B)) return m;
      const v = Math.round((R + G + B) / 3);
      if (v <= 5) return m; // 黒い影・暗くするための黒はそのまま
      if (shadow && v <= 24) return m;
      const alpha = a ?? '1';
      if (v >= 250) return `rgba(var(--ink, 255, 255, 255), ${alpha})`;
      rgbGrays.add(v);
      return `rgba(var(--nr-${v}, ${v}, ${v}, ${v}), ${alpha})`;
    });
    // white / black の名前
    value = value.replace(/(^|[\s,(])(white|black)(?=$|[\s,);])/gi, (m, pre, name) => {
      const v = name.toLowerCase() === 'white' ? 255 : 0;
      if (shadow && v === 0) return m;
      grays.add(v);
      return `${pre}var(--n-${hex2(v)}, ${name})`;
    });
    return value;
  };

  // いちばん内側の { … }（宣言のかたまり）だけを書き換える。セレクタの #id などはさわらない
  const out = css.replace(/\{([^{}]*)\}/g, (_m, body: string) => {
    const next = body.replace(/(^|;|\n)(\s*)(--[\w-]+|[a-z-]+)(\s*:\s*)([^;]*)/gi, (m, sep, sp, prop, colon, value) => {
      // 変数を書いている :root の行も同じように（ダークの値はそのまま、ライトでは入れ替わる）
      if (!/#|rgb|white|black/i.test(value)) return m;
      return `${sep}${sp}${prop}${colon}${mapValue(prop, value)}`;
    });
    return `{${next}}`;
  });

  // ライトの値と、黒のままにするところ
  const lightVars = [
    '--ink: 0, 0, 0',
    ...[...grays].sort((a, b) => a - b).map((v) => `--n-${hex2(v)}: #${hex2(lightOf(v)).repeat(3)}`),
    ...[...rgbGrays].sort((a, b) => a - b).map((v) => `--nr-${v}: ${lightOf(v)}, ${lightOf(v)}, ${lightOf(v)}`),
  ];
  const resetVars = [
    '--ink: initial',
    ...[...grays].map((v) => `--n-${hex2(v)}: initial`),
    ...[...rgbGrays].map((v) => `--nr-${v}: initial`),
    ...Object.entries(ROOT_DARK).map(([k, v]) => `${k}: ${v}`),
  ];
  const keep = [...KEEP_DARK.map((s) => `html.lm ${s}`), 'html.lm:not(.lm-run) #run'].join(',\n');
  return `${out}

/* ---- ライトモード（lightmode.ts が作る。ここは手で書かない） ---- */
html.lm {
  color-scheme: light;
  ${lightVars.join(';\n  ')};
}
${keep} {
  color-scheme: dark;
  ${resetVars.join(';\n  ')};
}
/* 黒のままのところは、文字の色も白から（外から暗い文字の色を受け継がない。:where で強さ 0 なので、そこで色を決めていれば、そちらが勝つ） */
:where(${keep}) {
  color: #fff;
}
`;
}

export function lightMode(): Plugin {
  return {
    name: 'gumiben-lightmode',
    enforce: 'pre',
    transform(code, id) {
      if (!/src\/style\.css(\?|$)/.test(id)) return null;
      return { code: transformCss(code), map: null };
    },
  };
}
