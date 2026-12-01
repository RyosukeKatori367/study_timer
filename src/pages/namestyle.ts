// ★6 の特典「名前の文字色・フォント」を選ぶページ（全画面）。ロッカーと、ガチャで当たったときの「設定する」から開く。

import { api } from '../cloud/api';
import { NAME_COLORS, NAME_FONTS, NAME_PERK, myNameStyle } from '../namestyle';
import { saveSettings, settings } from '../store';
import { currentPattern, currentTheme, isOwned } from '../styles';
import { shownTags, tagHtml } from '../tags';
import { avatar } from './group/ui';
import { esc, html } from '../ui/dom';
import { toast } from '../ui/toast';
import { bannerHtml, paintBanners } from './banner';

export function openNameStyle(): void {
  if (!isOwned(NAME_PERK)) return toast('★6「名前の文字色・フォント」を手に入れると使えます（ガチャか、かけら◆2000で交換）');
  document.getElementById('namestyle-page')?.remove();
  const root = html(`
    <div id="namestyle-page" class="fullpage" role="dialog" aria-modal="true" aria-label="名前の文字色・フォント">
      <div class="sns">
        <div class="sns-head">
          <button type="button" class="sns-back" data-close aria-label="閉じる">‹</button>
          <div class="sns-head-title">名前の文字色・フォント</div>
          <span class="sns-head-side"></span>
        </div>
        <div class="ns-body"></div>
      </div>
    </div>`);
  document.getElementById('app')!.append(root);
  const body = root.querySelector<HTMLElement>('.ns-body')!;

  const render = () => {
    const p = api.cachedProfile();
    const uid = api.user()?.uid;
    const tags = uid ? shownTags(uid, p?.tag) : [];
    const style = { t: currentTheme().id, p: currentPattern().id, ...myNameStyle() };
    body.innerHTML = `
      <p class="sns-lead">★6 の特典。グループのランキング・メンバー一覧・人の統計・マイページの帯に出る、あなたの名前の色と字体を変えられます。グループの人にも同じように見えます</p>
      <div class="sns-card ns-preview">
        <div class="sns-row has-tb">
          ${bannerHtml(style)}
          ${p ? avatar(p.icon, 36) : '<span class="av guest" style="--s:36px" aria-hidden="true"><span>？</span></span>'}
          <span class="sns-row-main"><span class="sns-row-title">${esc(p?.name ?? 'あなたの名前')}${tags.map((t) => tagHtml(t)).join('')}</span><span class="sns-row-sub">見本</span></span>
        </div>
      </div>
      <h2 class="group-head">文字色</h2>
      <div class="ns-colors" role="group" aria-label="文字色">
        <button type="button" class="ns-color none" data-c="" aria-pressed="${!settings.nameColor}" aria-label="ふつう">ふつう</button>
        ${NAME_COLORS.map((c) => `<button type="button" class="ns-color" data-c="${c}" style="--c:${c}" aria-pressed="${settings.nameColor === c}" aria-label="${c}"></button>`).join('')}
      </div>
      <h2 class="group-head">フォント</h2>
      <div class="ns-fonts" role="group" aria-label="フォント">
        ${NAME_FONTS.map(
          (f) => `<button type="button" class="ns-font" data-f="${f.id}" data-nf="${f.id}" aria-pressed="${settings.nameFont === f.id}"><span class="ns-font-sample">${esc(p?.name ?? 'グミ勉')}</span><small>${esc(f.name)}</small></button>`,
        ).join('')}
      </div>
      <p class="settings-foot">選ぶと、グループの人の画面にもすぐ変わります（オンラインのとき）</p>`;
    paintBanners(body);
    body.querySelectorAll<HTMLElement>('[data-c]').forEach((b) => {
      b.onclick = () => {
        saveSettings({ nameColor: b.dataset.c! });
        render();
      };
    });
    body.querySelectorAll<HTMLElement>('[data-f]').forEach((b) => {
      b.onclick = () => {
        saveSettings({ nameFont: b.dataset.f! });
        render();
      };
    });
  };
  render();
  root.querySelector<HTMLElement>('[data-close]')!.onclick = () => {
    root.remove();
    document.dispatchEvent(new CustomEvent('style:show'));
  };
}
