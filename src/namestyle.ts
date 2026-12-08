// ★6 の特典「名前の文字色・フォント」（2026-12-01、ユーザーの指示）。
// 2026-12-08（ユーザーの指示）から、ガチャ・交換所には出さず、★6 の世界で1人だけのタグを持っている人に付く。前に手に入れた人はそのまま使える。
// 持っている人は、自分の帯（グループのランキング・メンバー一覧・人の統計・マイページ）に出る名前の色と字体を選べる。
// メンバー文書の style に c（色 '#rrggbb'）と f（字体の id）を足して、グループの人にも同じ見た目で見せる。

import { UNIQUE_ITEMS, isOwned } from './styles';
import { settings } from './store';

export const NAME_PERK = 'k:namestyle';

export const NAME_COLORS = [
  '#ffffff',
  '#ff8bd8',
  '#ff5a5f',
  '#ffa94d',
  '#f2c94c',
  '#b6e35a',
  '#4cd08a',
  '#5fe3d0',
  '#6ab7ff',
  '#4f7cff',
  '#b18bff',
  '#9aa0a6',
] as const;

export interface NameFont {
  id: string;
  name: string;
}

/** 字体（見た目は style.css の [data-nf=…]） */
export const NAME_FONTS: NameFont[] = [
  { id: '', name: 'ふつう' },
  { id: 'bold', name: '極太' },
  { id: 'mincho', name: '明朝' },
  { id: 'maru', name: '丸ゴシック' },
  { id: 'mono', name: '等幅' },
  { id: 'italic', name: 'ななめ' },
];

const okColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const okFont = (f: unknown): f is string => typeof f === 'string' && f !== '' && NAME_FONTS.some((x) => x.id === f);

/** 名前の見た目（色・字体）。おかしな値は捨てる */
export function cleanNameStyle(s: { c?: unknown; f?: unknown } | undefined): { c?: string; f?: string } {
  if (!s) return {};
  return { ...(okColor(s.c) ? { c: s.c } : {}), ...(okFont(s.f) ? { f: s.f } : {}) };
}

/** 名前の文字色・フォントを使えるか：★6 のタグを持っている（前に特典だけ手に入れた人も） */
export function hasNamePerk(): boolean {
  return isOwned(NAME_PERK) || UNIQUE_ITEMS.some((x) => isOwned(x.id));
}

/** 自分の名前の見た目（特典を持っていて、選んでいるものだけ） */
export function myNameStyle(): { c?: string; f?: string } {
  if (!hasNamePerk()) return {};
  return cleanNameStyle({ c: settings.nameColor, f: settings.nameFont });
}
