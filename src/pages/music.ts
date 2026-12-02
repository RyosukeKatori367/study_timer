// ロビーの音楽（BGM）を選ぶページ（全画面）。ロッカーの「BGM」から開く。中身は src/music.ts

import { BGM_AUTO, BGM_NONE, cachedTracks, currentTrack, loadTracks, syncMusic, type Track } from '../music';
import { saveSettings, settings } from '../store';
import { esc, html } from '../ui/dom';

const DEFAULT_COLORS = ['#ff5fa2', '#6ab7ff', '#4cd08a', '#f2c94c', '#b18bff', '#ff7a3d'];

/** ジャケット（色の四角とレコード） */
export function jacketHtml(t: Track | undefined, i = 0, size = 52): string {
  const c = t?.color ?? DEFAULT_COLORS[Math.max(0, i) % DEFAULT_COLORS.length];
  return `<span class="bgm-jacket${t ? '' : ' none'}" style="--c:${esc(c)};--s:${size}px" aria-hidden="true"><span class="bgm-disc"></span><span class="bgm-note">${t ? '♪' : '×'}</span></span>`;
}

/** 流れているしるし（棒が動く） */
export const eqHtml = (): string => '<span class="bgm-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';

export function openMusic(): void {
  document.getElementById('music-page')?.remove();
  const root = html(`
    <div id="music-page" class="fullpage" role="dialog" aria-modal="true" aria-label="ロビーの音楽">
      <div class="sns">
        <div class="sns-head">
          <button type="button" class="sns-back" data-close aria-label="閉じる">‹</button>
          <div class="sns-head-title">ロビーの音楽</div>
          <span class="sns-head-side"></span>
        </div>
        <div class="bgm-body"></div>
      </div>
    </div>`);
  document.getElementById('app')!.append(root);
  const body = root.querySelector<HTMLElement>('.bgm-body')!;

  const render = () => {
    const list = cachedTracks();
    const cur = currentTrack();
    const sel = settings.bgm || BGM_AUTO;
    const vol = Math.round((settings.bgmVol ?? 0.5) * 100);
    body.innerHTML = `
      <p class="sns-lead">計測中の画面以外で流れる音楽です。選ぶとすぐ流れます</p>
      <div class="sns-card bgm-list">
        <button type="button" class="bgm-row" data-bgm="${BGM_NONE}" aria-pressed="${sel === BGM_NONE}">
          ${jacketHtml(undefined)}
          <span class="bgm-main"><b>なし</b><small>音楽を流さない</small></span>
          ${sel === BGM_NONE ? '<span class="bgm-check">✓</span>' : ''}
        </button>
        ${list
          .map(
            (t, i) => `
          <button type="button" class="bgm-row" data-bgm="${esc(t.id)}" aria-pressed="${cur?.id === t.id}">
            ${jacketHtml(t, i)}
            <span class="bgm-main"><b>${esc(t.name)}</b><small>${esc(t.artist ?? (i === 0 ? 'はじめの曲' : ''))}</small></span>
            ${cur?.id === t.id ? `${eqHtml()}<span class="bgm-check">✓</span>` : ''}
          </button>`,
          )
          .join('')}
        ${list.length ? '' : '<p class="bgm-empty">曲はまだありません（準備中）</p>'}
      </div>
      <h2 class="group-head">音量</h2>
      <div class="sns-card bgm-vol">
        <span aria-hidden="true">🔈</span>
        <input type="range" min="0" max="100" step="5" value="${vol}" aria-label="音量" data-bgm-vol>
        <b data-bgm-vol-n>${vol}</b>
      </div>
      <p class="settings-foot">iPhone はマナーモード（消音）のときは鳴りません。ほかのアプリの音楽を流しているときは、いっしょに鳴ります。一度流れた曲は端末に保存され、オフラインでも流れます</p>`;
    body.querySelectorAll<HTMLElement>('[data-bgm]').forEach((b) => {
      b.onclick = () => {
        saveSettings({ bgm: b.dataset.bgm! });
        render();
        void syncMusic();
      };
    });
    const vr = body.querySelector<HTMLInputElement>('[data-bgm-vol]')!;
    vr.oninput = () => {
      body.querySelector('[data-bgm-vol-n]')!.textContent = vr.value;
      settings.bgmVol = Number(vr.value) / 100;
      void syncMusic();
    };
    vr.onchange = () => saveSettings({ bgmVol: Number(vr.value) / 100 });
  };
  render();
  void loadTracks().then(render);
  root.querySelector<HTMLElement>('[data-close]')!.onclick = () => {
    root.remove();
    document.dispatchEvent(new CustomEvent('style:show'));
  };
}
