// アプリの背景のアニメーションをつなぐ（テーマ・設定・計測中の画面に合わせて動かす・止める）。

import { currentTheme } from './styles';
import { onStoreChange, settings } from './store';
import { FxPlayer, fxOf } from './ui/bgfx';
import { DESIGN_CHANGE, isNew } from './design';

export const STYLE_APPLIED = 'style:applied';

export function initBgFx(): void {
  const app = document.getElementById('app');
  if (!app) return;
  const canvas = document.createElement('canvas');
  canvas.id = 'bgfx';
  canvas.setAttribute('aria-hidden', 'true');
  app.prepend(canvas);
  const player = new FxPlayer(canvas);
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const run = document.getElementById('run');

  const update = () => {
    const th = currentTheme();
    const fx = settings.bgAnim && !reduce?.matches ? fxOf(th.id) : undefined;
    if (!fx) {
      player.stop();
      player.set(null);
      canvas.hidden = true;
      return;
    }
    canvas.hidden = false;
    player.resize();
    player.set(fx.fx, th.light);
    // 計測中の画面（黒い背景）とアプリを閉じているあいだは止める。新デザインでは背景を出さない
    if (document.hidden || isNew() || (run && !run.hidden)) player.stop();
    else player.start();
  };

  document.addEventListener(STYLE_APPLIED, update);
  document.addEventListener('visibilitychange', update);
  document.addEventListener(DESIGN_CHANGE, update);
  reduce?.addEventListener?.('change', update);
  onStoreChange((c) => {
    if (c.kind === 'state') update();
  });
  if (run) new MutationObserver(update).observe(run, { attributes: true, attributeFilter: ['hidden'] });
  new ResizeObserver(() => {
    if (!canvas.hidden) player.resize();
  }).observe(app);
  update();
}
