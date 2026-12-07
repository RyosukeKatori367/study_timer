// ログインボーナスのカード（ホーム）。受け取ったら、その日は出さない（2026-11-29、ユーザーの希望）。

import { LOGIN_BONUS, OPEN_BONUS, STREAK_BONUS, STREAK_DAYS, claimLogin, fmtGumi, loginStatus } from '../gumi';
import { toast } from '../ui/toast';
import { ui } from '../sfx';

/** always：受け取った後も出す（時計タブから開くシート） */
export function loginCardHtml({ always = false }: { always?: boolean } = {}): string {
  const st = loginStatus();
  if (st.claimed && !always) return '';
  const days = Array.from({ length: STREAK_DAYS }, (_, i) => {
    const d = i + 1;
    const cls = d < st.day || (d === st.day && st.claimed) ? 'got' : d === st.day ? 'today' : '';
    const amt = LOGIN_BONUS + (d === STREAK_DAYS ? STREAK_BONUS : 0);
    return `<span class="ld ${cls}${d === STREAK_DAYS ? ' big' : ''}"><small>${d}日目</small><b>${amt}</b></span>`;
  }).join('');
  return `
    <section class="login-card${st.claimed ? ' done' : ''}">
      <div class="login-head"><b>ログインボーナス</b><span>${
        st.streak > 1 ? `${st.claimed ? '' : '今日で'}${st.streak}日 連続` : '毎日もらえる'
      }</span></div>
      <div class="login-days">${days}</div>
      ${
        st.claimed
          ? '<div class="login-note">今日の分は受け取りました。また明日</div>'
          : `<button type="button" class="btn primary" data-bonus data-hold data-sfx="none">+${fmtGumi(st.amount + (st.open ? OPEN_BONUS : 0))} 受け取る</button>
             ${st.open ? `<div class="login-note">開店記念の ${OPEN_BONUS}グミも いっしょに</div>` : ''}`
      }
    </section>`;
}

export function bindLoginCard(root: HTMLElement): void {
  root.querySelector<HTMLElement>('[data-bonus]')?.addEventListener('click', () => {
    const st = loginStatus();
    const got = claimLogin();
    if (got) toast(`+${fmtGumi(got)}グミ（${st.streak > 1 ? `${st.streak}日連続` : 'ログインボーナス'}）`);
  });
}

/** 時計タブの右上から開くログボ（2026-12-07、ユーザーの指示。計測画面の設定のボタンの左） */
export function openLoginSheet(): void {
  const host = document.getElementById('sheet');
  if (!host) return;
  const panel = document.createElement('div');
  panel.className = 'sheet-panel login-sheet';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'ログインボーナス');
  const close = () => {
    host.hidden = true;
    host.replaceChildren();
    host.onclick = null;
  };
  const render = () => {
    panel.innerHTML = `${loginCardHtml({ always: true })}
      <div class="sheet-actions single"><button type="button" class="sheet-cancel">閉じる</button></div>`;
    bindLoginCard(panel);
    // 受け取ったら、受け取り済みの形に変える
    panel.querySelector<HTMLElement>('[data-bonus]')?.addEventListener('click', () => setTimeout(render, 0));
    panel.querySelector<HTMLElement>('.sheet-cancel')!.onclick = close;
  };
  render();
  host.replaceChildren(panel);
  host.hidden = false;
  host.onclick = (e) => {
    if (e.target === host) close();
  };
  ui('open');
}
