// プレゼント（2026-12-08、ユーザーの指示）：時計タブの右上の🎁から、ログインボーナス・運営からの配布・
// 累計3時間ごとの勉強ボーナスを一覧で受け取る（前はログボだけのシート）。画面の下から出てくる。
// 受け取るボタンは実績と同じ長押し（data-hold）。

import { GUMI_CHANGE, OPEN_BONUS, claimLogin, fmtGumi, loginStatus } from '../gumi';
import { claimAllPresents, claimPresent, presents } from '../presents';
import { ui } from '../sfx';
import { $, esc } from '../ui/dom';
import { toast } from '../ui/toast';
import { loginCardHtml } from './login-card';

export function openPresents(): void {
  const host = $('#sheet');
  const paint = () => {
    const list = presents();
    const st = loginStatus();
    const login = st.claimed ? 0 : st.amount + (st.open ? OPEN_BONUS : 0);
    const total = list.reduce((t, p) => t + p.amount, 0) + login;
    const count = list.length + (login ? 1 : 0);
    host.innerHTML = `
      <div class="sheet-panel presents" role="dialog" aria-modal="true" aria-label="プレゼント">
        <div class="pr-scroll">
          ${loginCardHtml({ always: true })}
          <div class="pr-title">プレゼント</div>
          <div class="pr-list">${
            list.length
              ? list
                  .map(
                    (p) => `
            <div class="q-row pr-row">
              <span class="q-main"><span class="q-title">${esc(p.title)}</span><span class="q-desc">${esc(p.sub)}</span></span>
              <button type="button" class="q-claim" data-present="${esc(p.key)}" data-hold data-sfx="none">+${fmtGumi(p.amount)} 受け取る</button>
            </div>`,
                  )
                  .join('')
              : '<p class="pr-empty">今、受け取れるものはありません<small>運営からの配布と、累計3時間ごとの勉強ボーナスがここに届きます</small></p>'
          }</div>
        </div>
        ${count > 1 ? `<button type="button" class="btn primary" data-present-all data-hold data-sfx="none">まとめて受け取る（+${fmtGumi(total)}）</button>` : ''}
        <div class="sheet-actions single"><button type="button" class="sheet-cancel" data-close>閉じる</button></div>
      </div>`;
  };
  const close = () => {
    host.hidden = true;
    host.replaceChildren();
    host.onclick = null;
    document.removeEventListener(GUMI_CHANGE, onChange);
  };
  // ほかの端末で受け取ったときなど
  const onChange = () => {
    if (!host.hidden && host.querySelector('.presents')) paint();
  };
  host.onclick = (e) => {
    const t = e.target as Element;
    if (t === host || t.closest('[data-close]')) return close();
    let got = 0;
    if (t.closest('[data-bonus]')) got = claimLogin();
    else if (t.closest<HTMLElement>('[data-present]')) got = claimPresent(t.closest<HTMLElement>('[data-present]')!.dataset.present!);
    else if (t.closest('[data-present-all]')) got = claimLogin() + claimAllPresents();
    else return;
    if (got) toast(`+${fmtGumi(got)}グミ`);
    paint();
  };
  paint();
  host.hidden = false;
  document.addEventListener(GUMI_CHANGE, onChange);
  ui('open');
}
