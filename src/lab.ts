// ラボ：作ったアニメーションを確かめるページ（lab.html。アプリからはリンクしない）。
// 背景のアニメーション・テーマの帯・シーズンのはじまり・ガチャの演出を、持っていなくても見られる。

import './style.css';
import { GACHA_ITEMS, THEMES, themeBackground, themeVars, type DrawResult, type StyleItem } from './styles';
import { FxPlayer, fxOf } from './ui/bgfx';
import { bannerHtml, paintBanners } from './pages/banner';
import { playSeasonIntro } from './pages/season-intro';
import { openGacha } from './pages/gacha';
import { seasonAt } from './seasons';
import { esc } from './ui/dom';

const app = document.getElementById('app')!;
const fxThemes = THEMES.filter((t) => fxOf(t.id));
let tab: 'bg' | 'band' | 'show' = 'bg';
let cur = fxThemes[0];
let cards = true;
let player: FxPlayer | null = null;

const RANK: Record<string, number> = { BASE: 0, N: 1, R: 2, SR: 3, SSR: 4, UR: 5, LEGEND: 6 };

function render(): void {
  player?.stop();
  player = null;
  app.innerHTML = `
    <div class="lab">
      <div class="lab-head">
        <h1>グミ勉 ラボ</h1>
        <p class="sns-lead">アニメーションの確かめ用。持っていないテーマも見られます（ここで選んでも、アプリには反映されません）</p>
        <div class="seg lab-tabs" role="group">
          <button type="button" data-tab="bg" aria-pressed="${tab === 'bg'}">背景</button>
          <button type="button" data-tab="band" aria-pressed="${tab === 'band'}">帯</button>
          <button type="button" data-tab="show" aria-pressed="${tab === 'show'}">演出</button>
        </div>
      </div>
      <div class="lab-body">${tab === 'bg' ? bgHtml() : tab === 'band' ? bandHtml() : showHtml()}</div>
    </div>`;
  app.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => {
    b.onclick = () => {
      tab = b.dataset.tab as typeof tab;
      render();
    };
  });
  if (tab === 'bg') bindBg();
  if (tab === 'band') paintBanners(app);
  if (tab === 'show') bindShow();
}

function bgHtml(): string {
  const list = [...fxThemes].sort((a, b) => RANK[b.rarity] - RANK[a.rarity]);
  return `
    <div class="lab-stage" style="background:${esc(themeBackground(cur))}">
      <canvas class="lab-canvas"></canvas>
      ${
        cards
          ? `<div class="lab-mock">
               <div class="sns-card ev-card"><div class="ev-card-head"><span>今日の勉強</span></div><div class="home-stats-nums"><span><small>今日</small><b>2時間10分</b></span><span><small>今週</small><b>10時間</b></span></div></div>
               <div class="sns-card ev-card"><div class="ev-card-head"><span>今日のやること</span></div><p class="sns-lead">東進 数学 第8〜9講</p></div>
             </div>`
          : ''
      }
      <div class="lab-name"><span class="lab-r">${cur.rarity}</span>${esc(cur.name)}・${esc(fxOf(cur.id)!.name)}</div>
    </div>
    <label class="lab-check"><input type="checkbox" data-cards ${cards ? 'checked' : ''}> カードを重ねる（実際の見え方）</label>
    <div class="lab-chips">${list
      .map(
        (t) =>
          `<button type="button" class="lab-chip${t.id === cur.id ? ' on' : ''}" data-theme="${t.id}" style="--c:${t.light}"><b>${t.rarity}</b>${esc(t.name)}<small>${esc(fxOf(t.id)!.name)}</small></button>`,
      )
      .join('')}</div>`;
}

function bindBg(): void {
  const stage = app.querySelector<HTMLElement>('.lab-stage')!;
  for (const [k, v] of Object.entries(themeVars(cur))) stage.style.setProperty(k, v);
  const canvas = app.querySelector<HTMLCanvasElement>('.lab-canvas')!;
  player = new FxPlayer(canvas);
  player.resize();
  player.set(fxOf(cur.id)!.fx, cur.light);
  player.start();
  app.querySelectorAll<HTMLElement>('[data-theme]').forEach((b) => {
    b.onclick = () => {
      cur = fxThemes.find((t) => t.id === b.dataset.theme) ?? cur;
      render();
    };
  });
  app.querySelector<HTMLInputElement>('[data-cards]')!.onchange = (e) => {
    cards = (e.target as HTMLInputElement).checked;
    render();
  };
}

function bandHtml(): string {
  const list = THEMES.filter((t) => t.rarity !== 'BASE').sort((a, b) => RANK[b.rarity] - RANK[a.rarity]);
  return list
    .map((t) => `<div class="lab-band"><div class="lab-band-name"><b>${t.rarity}</b> ${esc(t.name)}</div>${bannerHtml({ t: t.id, p: 'p:none' }, true)}</div>`)
    .join('');
}

function showHtml(): string {
  return `
    <div class="lab-buttons">
      <button type="button" class="btn dark" data-show="intro">シーズンのはじまり</button>
      <button type="button" class="btn dark" data-show="g1">ガチャ 1回（SSR）</button>
      <button type="button" class="btn dark" data-show="g10">ガチャ 10回</button>
      <button type="button" class="btn dark" data-show="ur">ガチャ 1回（★5）</button>
      <button type="button" class="btn dark" data-show="legend">ガチャ 1回（豪運）</button>
    </div>`;
}

function fake(items: StyleItem[]): DrawResult[] {
  return items.map((item) => ({ item, dupe: false, refund: 0 }));
}

function bindShow(): void {
  const by = (r: string) => GACHA_ITEMS.filter((x) => x.rarity === r);
  app.querySelectorAll<HTMLElement>('[data-show]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.show;
      if (k === 'intro') {
        const s = seasonAt('2026-12-01');
        if (s) playSeasonIntro(s);
        return;
      }
      const res =
        k === 'g1'
          ? fake([by('SSR')[0]])
          : k === 'legend'
            ? fake([by('LEGEND')[0]])
            : k === 'ur'
              ? fake([by('UR')[Math.floor(Math.random() * by('UR').length)]])
              : fake([...by('N').slice(0, 5), ...by('R').slice(0, 3), by('SR')[0], by('UR')[3]]);
      openGacha(res, async () => undefined, () => undefined);
    };
  });
}

render();
