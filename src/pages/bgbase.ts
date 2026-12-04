// 背景のベースカラーを選ぶページ（全画面）。ロッカーの「背景」から開く（2026-12-04、ユーザーの希望）。

import { saveSettings, settings } from '../store';
import { BG_BASES, applyStyle, bgBaseColor, currentTheme, themeBackground } from '../styles';
import { esc, html } from '../ui/dom';

/** その色の見本（ベースカラーにテーマのグラデーションを重ねたもの） */
export function bgSwatch(color: string, tint = settings.bgTint ?? 1): string {
  return `background-color:${color};background-image:${themeBackground(currentTheme(), tint)}`;
}

export function openBgBase(): void {
  document.getElementById('bgbase-page')?.remove();
  const root = html(`
    <div id="bgbase-page" class="fullpage" role="dialog" aria-modal="true" aria-label="背景のベースカラー">
      <div class="sns">
        <div class="sns-head">
          <button type="button" class="sns-back" data-close aria-label="閉じる">‹</button>
          <div class="sns-head-title">背景</div>
          <span class="sns-head-side"></span>
        </div>
        <div class="bgb-body"></div>
      </div>
    </div>`);
  document.getElementById('app')!.append(root);
  const body = root.querySelector<HTMLElement>('.bgb-body')!;
  const render = () => {
    const th = currentTheme();
    const tint = Math.round((settings.bgTint ?? 1) * 100);
    body.innerHTML = `
      <p class="sns-lead">テーマとは別に、背景のいちばん下の色を選べます。その上にテーマの色がうっすら重なります。計測中の画面はいつも黒です</p>
      <div class="bgb-grid" role="group" aria-label="ベースカラー">
        ${BG_BASES.map((b) => {
          const c = b.color === 'theme' ? bgBaseColor(th) : b.color;
          const on = (settings.bgBase || 'black') === b.id;
          return `<button type="button" class="bgb-item" data-base="${b.id}" aria-pressed="${on}">
            <span class="bgb-sw" style="${bgSwatch(c)}">${on ? '<i>✓</i>' : ''}</span>
            <small>${esc(b.name)}</small>
          </button>`;
        }).join('')}
      </div>
      <h2 class="group-head">テーマの色の濃さ</h2>
      <div class="sns-card bgm-vol">
        <span aria-hidden="true">うすい</span>
        <input type="range" min="0" max="200" step="10" value="${tint}" aria-label="テーマの色の濃さ" data-tint>
        <span aria-hidden="true">こい</span>
      </div>
      <p class="settings-foot">「黒」は真っ黒なので、有機ELの iPhone では電池の減りがいちばん少なくなります。白っぽい背景（ライトモード）は、文字やカードの色を全部変える必要があるので、今は選べません</p>`;
    body.querySelectorAll<HTMLElement>('[data-base]').forEach((b) => {
      b.onclick = () => {
        saveSettings({ bgBase: b.dataset.base! });
        void applyStyle();
        render();
      };
    });
    const r = body.querySelector<HTMLInputElement>('[data-tint]')!;
    r.oninput = () => {
      settings.bgTint = Number(r.value) / 100;
      void applyStyle();
      body.querySelectorAll<HTMLElement>('.bgb-sw').forEach((sw, i) => {
        const b = BG_BASES[i];
        sw.setAttribute('style', bgSwatch(b.color === 'theme' ? bgBaseColor(currentTheme()) : b.color));
      });
    };
    r.onchange = () => saveSettings({ bgTint: Number(r.value) / 100 });
  };
  render();
  root.querySelector<HTMLElement>('[data-close]')!.onclick = () => {
    root.remove();
    document.dispatchEvent(new CustomEvent('style:show'));
  };
}
