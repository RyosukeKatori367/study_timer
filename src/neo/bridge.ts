// 新デザインから、いまあるアプリの画面と機能を使うためのつなぎ（src/main.ts が渡す）

import type { MenuHooks } from '../pages/menu';

export type OldView = 'main' | 'stats' | 'group' | 'event' | 'rank' | 'store' | 'my' | 'style' | 'runcfg' | 'settings';

/** 画面が切り替わった（detail は OldView）。新デザインは、その画面を自分の枠の中に出す */
export const VIEW_CHANGED = 'view:changed';

export interface Bridge {
  /** いまの画面 */
  view: () => OldView;
  /** 画面を出す */
  showView: (name: OldView) => void;
  /** ストア・お知らせ・実績・設定など */
  menu: MenuHooks;
  openLogin: () => void;
  /** プレゼント（ログインボーナスなど） */
  openPresents: () => void;
}
