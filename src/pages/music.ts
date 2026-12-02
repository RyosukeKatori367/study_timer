// ロビーの音楽（BGM）を選ぶページ（全画面）。ロッカーの「BGM」から開く。中身は src/music.ts

import { BGM_AUTO, BGM_NONE, cachedMine, cachedTracks, currentTrack, forgetTrack, loadTracks, reloadMine, syncMusic, type Track } from '../music';
import { MY_MAX_BYTES, addMine, removeMine, renameMine } from '../mymusic';
import { pickList, pickText } from '../ui/sheet';
import { toast } from '../ui/toast';
import { saveSettings, settings } from '../store';
import { esc, html } from '../ui/dom';

const DEFAULT_COLORS = ['#ff5fa2', '#6ab7ff', '#4cd08a', '#f2c94c', '#b18bff', '#ff7a3d'];
const MY_COLORS = ['#5fe3d0', '#ffa94d', '#b6e35a', '#ff8bd8', '#9aa0a6', '#4f7cff'];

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
        ${list.length ? '' : '<p class="bgm-empty">みんなの曲はまだありません（準備中）</p>'}
      </div>
      <h2 class="group-head">自分の曲（この端末だけ）</h2>
      <div class="sns-card bgm-list">
        ${cachedMine()
          .map(
            (t, i) => `
          <div class="bgm-row-wrap">
            <button type="button" class="bgm-row" data-bgm="${esc(t.id)}" aria-pressed="${cur?.id === t.id}">
              ${jacketHtml({ ...t, color: t.color ?? MY_COLORS[i % MY_COLORS.length] }, i)}
              <span class="bgm-main"><b>${esc(t.name)}</b><small>自分の曲</small></span>
              ${cur?.id === t.id ? `${eqHtml()}<span class="bgm-check">✓</span>` : ''}
            </button>
            <button type="button" class="bgm-more" data-mine-more="${esc(t.id)}" aria-label="${esc(t.name)}の操作">…</button>
          </div>`,
          )
          .join('')}
        <label class="bgm-add">
          <input type="file" accept="audio/*,.mp3,.m4a,.aac,.wav" multiple hidden data-mine-add>
          <span class="bgm-add-plus">＋</span><span>曲を追加（「ファイル」から選ぶ）</span>
        </label>
      </div>
      <p class="settings-foot">自分の曲はこの端末の中にだけ保存され、ほかの人には聞こえません。iPhone の「ファイル」アプリにある mp3・m4a などを選べます（ミュージックアプリの曲や、Apple Music・Spotify の曲は選べません）</p>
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
    // 自分の曲を足す
    const add = body.querySelector<HTMLInputElement>('[data-mine-add]')!;
    add.onchange = async () => {
      const files = [...(add.files ?? [])];
      add.value = '';
      let last = '';
      for (const f of files) {
        if (f.size > MY_MAX_BYTES) {
          toast(`「${f.name}」は大きすぎます（${Math.round(MY_MAX_BYTES / 1024 / 1024)}MBまで）`);
          continue;
        }
        try {
          last = (await addMine(f)).id;
        } catch (e) {
          console.warn(e);
          toast('保存できませんでした（端末の空きを確かめてください）');
        }
      }
      await reloadMine();
      if (last) {
        saveSettings({ bgm: last });
        toast(files.length > 1 ? `${files.length}曲を追加しました` : '曲を追加しました');
      }
      render();
      void syncMusic();
    };
    // 名前を変える・消す
    body.querySelectorAll<HTMLElement>('[data-mine-more]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.mineMore!;
        const t = cachedMine().find((x) => x.id === id);
        if (!t) return;
        const i = await pickList(t.name, [{ label: '名前を変える' }, { label: '消す', sub: 'この端末から消します', danger: true }]);
        if (i === 0) {
          const name = await pickText('曲の名前', t.name, '', 40);
          if (!name) return;
          await renameMine(id, name);
        } else if (i === 1) {
          await removeMine(id);
          forgetTrack(id);
          if (settings.bgm === id) saveSettings({ bgm: BGM_AUTO });
        } else return;
        await reloadMine();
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
