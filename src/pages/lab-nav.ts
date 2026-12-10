// ラボ：下のメニューの丸（src/ui/navpill.ts）の強さを試す（2026-12-10）。
// ここで動かした値はこの端末に保存されて、アプリを開き直すと下のメニューに入る。

import { esc } from '../ui/dom';
import { haptic, hapticWay, setHapticWay, type HapticWay } from '../ui/haptic';
import { PILL_DEFAULTS, attachNavPill, readPillParams, savePillParams, type NavPill, type PillParams } from '../ui/navpill';

const ICONS = [
  '<path d="M6 20v-5M12 20V9M18 20V4" />',
  '<circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />',
  '<circle cx="9" cy="8" r="3.2" /><circle cx="17" cy="9.5" r="2.4" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />',
  '<path d="M3.5 10.5 12 3.8l8.5 6.7" /><path d="M5.8 9v10.2h12.4V9" />',
  '<path d="M5 8h14l-1.2 11.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8Z" /><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5" />',
];

const SLIDERS: { key: keyof PillParams; name: string; low: string; high: string }[] = [
  { key: 'magnet', name: '磁力', low: '指にそのまま', high: 'まん中に吸い付く' },
  { key: 'stretch', name: '伸び', low: '伸びない', high: '速いとよく伸びる' },
  { key: 'wobble', name: 'ぷよぷよ', low: 'ぴたっと止まる', high: 'よく揺れる' },
  { key: 'speed', name: 'ばねの速さ', low: 'ゆっくり', high: 'きびきび' },
  { key: 'inertia', name: '慣性', low: '離したところで止まる', high: 'はじくと遠くまで滑る' },
];

let pill: NavPill | null = null;

export function navLabHtml(): string {
  const p = readPillParams();
  return `
    <p class="lab-note">下のメニューを指で横になぞってみてください。ほかの項目に指を置くと丸はそこにフェードで出て、そのままついてきます。項目のまん中では少し吸い付いて、タブが変わったら指を離したときに振動します（iPhone は iOS 18 から）。離すと近い項目に戻ります。押して切り替えても、速さで伸びてぷよっと揺れます。<br>ここで変えた値はこの端末に保存されて、アプリを開き直すと下のメニューに入ります。「はじめの値」は磁力22・伸び13・ぷよぷよ0・ばねの速さ0です</p>
    <div class="lab-nav-stage"><nav class="lab-nav" aria-label="ためしのメニュー">${ICONS.map(
      (d, i) =>
        `<button type="button" data-i="${i}"${i === 1 ? ' aria-current="page"' : ''} aria-label="${i + 1}つ目"><svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg></button>`,
    ).join('')}</nav></div>
    <div class="sns-card lab-nav-sliders">${SLIDERS.map(
      (x) => `
      <label class="lab-nav-slider">
        <span class="lab-nav-row"><b>${esc(x.name)}</b><output data-out="${x.key}">${Math.round(p[x.key] * 100)}</output></span>
        <input type="range" min="0" max="100" step="1" value="${Math.round(p[x.key] * 100)}" data-k="${x.key}">
        <span class="lab-nav-ends"><small>${esc(x.low)}</small><small>${esc(x.high)}</small></span>
      </label>`,
    ).join('')}</div>
    <button type="button" class="btn dark" data-pill-reset>はじめの値に戻す</button>
    <div class="lab-haptic">
      <p class="lab-haptic-title">振動のテスト（iPhone）</p>
      <p class="lab-haptic-note">押してふるえたほうを使います。どちらもふるえないときは、設定アプリの「サウンドと触覚」→「システムの触覚」がオンか確かめてください</p>
      <div class="lab-haptic-row">
        <button type="button" class="btn dark" data-haptic="a">やり方A</button>
        <button type="button" class="btn dark" data-haptic="b">やり方B</button>
      </div>
    </div>`;
}

export function bindNavLab(app: HTMLElement): void {
  pill?.destroy();
  const nav = app.querySelector<HTMLElement>('.lab-nav')!;
  const select = (b: HTMLElement) => {
    nav.querySelectorAll('button').forEach((x) => x.removeAttribute('aria-current'));
    b.setAttribute('aria-current', 'page');
  };
  nav.querySelectorAll<HTMLElement>('button').forEach((b) => (b.onclick = () => select(b)));
  pill = attachNavPill(nav, select, undefined, haptic);
  const params = (): PillParams => {
    const p = { ...PILL_DEFAULTS };
    app.querySelectorAll<HTMLInputElement>('[data-k]').forEach((r) => (p[r.dataset.k as keyof PillParams] = Number(r.value) / 100));
    return p;
  };
  app.querySelectorAll<HTMLInputElement>('[data-k]').forEach((r) => {
    r.oninput = () => {
      app.querySelector(`[data-out="${r.dataset.k}"]`)!.textContent = r.value;
      const p = params();
      pill?.setParams(p);
      savePillParams(p);
    };
  });
  const markWay = () =>
    app.querySelectorAll<HTMLElement>('[data-haptic]').forEach((b) => b.classList.toggle('on', b.dataset.haptic === hapticWay()));
  markWay();
  app.querySelectorAll<HTMLElement>('[data-haptic]').forEach((b) => {
    b.onclick = () => {
      const w = b.dataset.haptic as HapticWay;
      haptic(w);
      setHapticWay(w);
      markWay();
    };
  });
  app.querySelector<HTMLElement>('[data-pill-reset]')!.onclick = () => {
    app.querySelectorAll<HTMLInputElement>('[data-k]').forEach((r) => {
      r.value = String(Math.round(PILL_DEFAULTS[r.dataset.k as keyof PillParams] * 100));
      app.querySelector(`[data-out="${r.dataset.k}"]`)!.textContent = r.value;
    });
    pill?.setParams({ ...PILL_DEFAULTS });
    savePillParams({ ...PILL_DEFAULTS });
  };
}
