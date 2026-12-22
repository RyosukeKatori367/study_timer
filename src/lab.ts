// ラボ：作ったアニメーションを確かめるページ（lab.html。アプリからはリンクしない）。
// 背景のアニメーション・テーマの帯・シーズンのはじまり・ガチャの演出を、持っていなくても見られる。

import './style.css';
import { GACHA_ITEMS, THEMES, themeBackground, themeVars, type DrawResult, type StyleItem } from './styles';
import { FxPlayer, fxOf } from './ui/bgfx';
import { bannerHtml, paintBanners } from './pages/banner';
import { playSeasonIntro } from './pages/season-intro';
import { openGacha } from './pages/gacha';
import { DEFAULT_TUNE, playReveal, type Tune } from './pages/reveal';
import { seasonAt } from './seasons';
import { esc } from './ui/dom';
import { FESTS } from './fes';
import { playFesIntro } from './pages/fes-intro';
import { playOneIntro } from './pages/one-intro';
import { playRankReveal } from './pages/rank';
import { EPHEMERAL, RANKS } from './rank';
import { rankIcon } from './rank-icons';
import { playFesResult } from './pages/fes-result';
import * as sfx from './sfx';
import { HOLD_MS, LAB_HOLD, holdMs, installHold } from './ui/hold';
import { bindMatLab, matLabHtml } from './pages/lab-materials';
import { bindNavLab, navLabHtml } from './pages/lab-nav';

const app = document.getElementById('app')!;
const fxThemes = THEMES.filter((t) => fxOf(t.id));
let tab: 'bg' | 'band' | 'show' | 'snd' | 'mat' | 'nav' = 'bg';
let cueGroup: sfx.CueGroup = 'comet';
let cur = fxThemes[0];
let cards = true;
let player: FxPlayer | null = null;
/** 出た後の演出で見る種類 */
let rvKind: 'any' | 'theme' | 'pattern' | 'tag' = 'any';
/** 長押しで受け取った回数（ラボの見本） */
let holdCount = 0;

// 出た後の演出の調節（この端末のラボだけで覚える）
const TUNE_KEY = 'gumiben-lab:reveal-tune';
const loadTune = (): Tune => {
  try {
    return { ...DEFAULT_TUNE, ...(JSON.parse(localStorage.getItem(TUNE_KEY) ?? '{}') as Partial<Tune>) };
  } catch {
    return { ...DEFAULT_TUNE };
  }
};
let tune: Tune = loadTune();
const saveTune = () => {
  try {
    localStorage.setItem(TUNE_KEY, JSON.stringify(tune));
  } catch {
    /* 覚えられなくても動く */
  }
};
/** [キー, 名前, 単位, 最小, 最大, きざみ] */
const TUNE_UI: [keyof Tune, string, string, number, number, number][] = [
  ['haloT', '後光が出る t', 'ms', 0, 2000, 25],
  ['haloGrow', '後光が広がるのにかかる時間', 'ms', 0, 1500, 25],
  ['haloSize', '後光の直径（画面の横に対して）', '%', 20, 200, 5],
  ['haloR', '外へ向かって薄くなる長さ r（ふちから測る、半径に対して。100で中心から）', '%', 0, 100, 5],
  ['haloD', '後光の不透明度 d', '%', 0, 100, 5],
  ['sparkT', '小さな粒が広がる t2', 'ms', 0, 2000, 25],
  ['shardT', '光の筋が出る t3（シルエットが消えるまでに消え終わる）', 'ms', 0, 2000, 25],
  ['shards', '光の筋の本数', '本', 0, 30, 1],
  ['shardSize', '光の筋の大きさ', '%', 30, 250, 10],
  ['zoom', 'シルエットが小さくなるまで', 'ms', 100, 2000, 25],
  ['show', 'シルエットが消えはじめる', 'ms', 200, 3000, 25],
];
const tuneText = (): string => TUNE_UI.map(([k, name, unit]) => `${name.replace(/（.*）/, '')} ${tune[k]}${unit}`).join('、');

function tuneHtml(): string {
  return `
    <div class="sns-card lab-tune">
      <div class="lab-tune-head"><b>調節</b><button type="button" class="btn ghost" data-tune-reset>初期値に戻す</button></div>
      <p class="lab-note">時間は演出のはじまり（シルエットが出はじめる）からです。この端末のラボだけで覚えます</p>
      ${TUNE_UI.map(
        ([k, name, unit, min, max, step]) => `
        <label class="lab-slider">
          <span>${esc(name)}<b data-tune-val="${k}">${tune[k]}${unit}</b></span>
          <input type="range" min="${min}" max="${max}" step="${step}" value="${tune[k]}" data-tune="${k}">
        </label>`,
      ).join('')}
      <button type="button" class="btn dark" data-tune-copy>今の値をコピー（Claude に送る用）</button>
    </div>`;
}

function bindTune(): void {
  app.querySelectorAll<HTMLInputElement>('[data-tune]').forEach((el) => {
    el.oninput = () => {
      const k = el.dataset.tune as keyof Tune;
      tune = { ...tune, [k]: Number(el.value) };
      const unit = TUNE_UI.find((x) => x[0] === k)![2];
      app.querySelector(`[data-tune-val="${k}"]`)!.textContent = `${tune[k]}${unit}`;
      saveTune();
    };
  });
  app.querySelector<HTMLElement>('[data-tune-reset]')!.onclick = () => {
    tune = { ...DEFAULT_TUNE };
    saveTune();
    render();
  };
  app.querySelector<HTMLElement>('[data-tune-copy]')!.onclick = (e) => {
    const b = e.currentTarget as HTMLElement;
    void navigator.clipboard?.writeText(tuneText()).then(
      () => (b.textContent = 'コピーしました'),
      () => (b.textContent = tuneText()),
    );
  };
}

const RANK: Record<string, number> = { BASE: 0, N: 1, R: 2, SR: 3, SSR: 4, UR: 5, LEGEND: 6 };

function render(): void {
  player?.stop();
  player = null;
  app.innerHTML = `
    <div class="lab">
      <div class="lab-head">
        <h1>グミ勉 ラボ</h1>
        <p class="sns-lead">アニメーションの確かめ用。持っていないテーマも見られます（ここで選んでも、アプリには反映されません）</p>
        <div class="seg lab-tabs lab-top-tabs" role="group">
          <button type="button" data-tab="bg" aria-pressed="${tab === 'bg'}">背景</button>
          <button type="button" data-tab="band" aria-pressed="${tab === 'band'}">帯</button>
          <button type="button" data-tab="show" aria-pressed="${tab === 'show'}">演出</button>
          <button type="button" data-tab="snd" aria-pressed="${tab === 'snd'}">音</button>
          <button type="button" data-tab="mat" aria-pressed="${tab === 'mat'}">教材</button>
          <button type="button" data-tab="nav" aria-pressed="${tab === 'nav'}">メニュー</button>
        </div>
      </div>
      <div class="lab-body">${tab === 'bg' ? bgHtml() : tab === 'band' ? bandHtml() : tab === 'snd' ? cueHtml() : tab === 'mat' ? matLabHtml() : tab === 'nav' ? navLabHtml() : showHtml()}</div>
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
  if (tab === 'snd') bindCues();
  if (tab === 'mat') bindMatLab(app);
  if (tab === 'nav') bindNavLab(app);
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

// 帯は行の中に敷く（.tb は親いっぱいに広がるので、has-tb の行に入れる。2026-12-08 に直した：前は画面全体に重なっていた）
function bandHtml(): string {
  const list = THEMES.filter((t) => t.rarity !== 'BASE').sort((a, b) => RANK[b.rarity] - RANK[a.rarity]);
  return list
    .map(
      (t, i) => `
    <div class="lab-band">
      <div class="lab-band-name"><b>${t.rarity}</b> ${esc(t.name)}</div>
      <div class="sns-card lab-band-card">
        <div class="sns-row rank-row has-tb">
          ${bannerHtml({ t: t.id, p: 'p:none' })}
          <span class="rank">${(i % 3) + 1}</span>
          <span class="lab-band-avatar" style="background:${esc(t.strong)}"></span>
          <span class="sns-row-main"><span class="rank-line"><span class="sns-row-title">なまえ</span><span class="ms">2時間10分</span></span></span>
        </div>
      </div>
    </div>`,
    )
    .join('');
}

function showHtml(): string {
  return `
    <div class="lab-buttons">
      <button type="button" class="btn dark" data-show="intro">シーズンのはじまり</button>
      <button type="button" class="btn dark" data-show="g1">ガチャ 1回（SSR）</button>
      <button type="button" class="btn dark" data-show="g10">ガチャ 10回</button>
      <button type="button" class="btn dark" data-show="ur">ガチャ 1回（★5）</button>
      <button type="button" class="btn dark" data-show="legend">ガチャ 1回（★6）</button>
      <button type="button" class="btn dark" data-fesintro>フェスのお知らせ</button>
      <button type="button" class="btn dark" data-oneintro>★6 のお知らせ</button>
      <button type="button" class="btn dark" data-fesresult>フェスの結果発表</button>
    </div>
    <h2 class="lab-h">ランク（2026-12-15）</h2>
    <p class="lab-note">結果発表（数字は作りもの）と、アイコン。Ephemeral の破片はシーズンの id で割れ方が変わります</p>
    <div class="lab-buttons">
      ${(
        [
          ['up', 'ゴールド → プラチナ（昇格）'],
          ['stay', 'ゴールドのまま（残留）'],
          ['down', 'ゴールド → シルバー（降格）'],
          ['absent', '不参加'],
          ['eph', 'Astral → Ephemeral'],
        ] as const
      )
        .map(([k, n]) => `<button type="button" class="btn dark" data-rankrv="${k}">${n}</button>`)
        .join('')}
    </div>
    <div class="sns-card lab-rank-icons">
      ${[...RANKS.map((r) => r.id), EPHEMERAL.id].map((id) => `<div>${rankIcon(id, { season: 'c1s2', px: 72 })}<small>${id}</small></div>`).join('')}
      ${['c1s3', 'c1s4', 'c2s1'].map((sid) => `<div>${rankIcon(EPHEMERAL.id, { season: sid, px: 72 })}<small>ephemeral ${sid}</small></div>`).join('')}
      ${[...RANKS.map((r) => r.id), EPHEMERAL.id].map((id) => `<div>${rankIcon(id, { season: 'c1s2', px: 28 })}<small>小</small></div>`).join('')}
    </div>
    <h2 class="lab-h">効果音</h2>
    <p class="lab-note">音のファイルは使わず、その場で作っています（src/sfx.ts）。iPhone はマナーモードだと鳴りません</p>
    <div class="lab-buttons">
      ${(
        [
          ['tap', 'ボタン'],
          ['tab', '下のメニュー'],
          ['toggle', 'スイッチ'],
          ['open', 'シートを開く'],
          ['coin', 'グミをもらう'],
          ['error', 'できない'],
          ['draw', 'ガチャを引く'],
        ] as const
      )
        .map(([k, n]) => `<button type="button" class="btn dark" data-sfx="none" data-ui="${k}">${n}</button>`)
        .join('')}
      <button type="button" class="btn dark" data-sfx="none" data-snd="paint">陣取りで塗る（5回）</button>
      <button type="button" class="btn dark" data-sfx="none" data-snd="join">フェスに参加</button>
      ${['N', 'SR', 'SSR', 'UR', 'LEGEND'].map((r) => `<button type="button" class="btn dark" data-sfx="none" data-comet="${r}">彗星の動画の音（${r}）</button>`).join('')}
    </div>
    <h2 class="lab-h">録った音</h2>
    <p class="lab-note">public/sfx/ の mp3（src/samples.ts）。時間切れの音は、アプリでは「終了・切り替えで音を鳴らす」に従います</p>
    <div class="lab-buttons">
      ${(
        [
          ['start1', 'start の音 1'],
          ['start2', 'start の音 2'],
          ['start3', 'start の音 3'],
          ['collect', 'グミ回収'],
          ['timeup', 'タイマーの時間切れ'],
        ] as const
      )
        .map(([k, n]) => `<button type="button" class="btn dark" data-sfx="none" data-sample="${k}">${n}</button>`)
        .join('')}
    </div>
    <h2 class="lab-h">長押しで受け取る</h2>
    <p class="lab-note">実績・ログボ・シーズン報酬のボタン（src/ui/hold.ts）。押し始めからグミ回収の音、ボタンの中が左から満ちて、離したり指が動いたりしたらやめる。短いタップは「長押しで受け取れます」</p>
    <div class="sns-card lab-tune lab-hold">
      <div class="q-row lab-hold-row"><span>実績・シーズン報酬の形</span><button type="button" class="q-claim" data-hold data-sfx="none" data-holdtest>+120 受け取る</button></div>
      <button type="button" class="btn primary" data-hold data-sfx="none" data-holdtest>+420 受け取る</button>
      <button type="button" class="btn primary" data-hold data-sfx="none" data-holdtest>まとめて受け取る（+1,200）</button>
      <p class="lab-note">受け取った回数 <b data-holdcount>${holdCount}</b></p>
      <label class="lab-slider">
        <span>長押しの長さ<b data-holdmsv>${holdMs()}ms</b></span>
        <input type="range" min="300" max="2000" step="50" value="${holdMs()}" data-holdms>
      </label>
      <p class="lab-note">いまアプリに入っているのは ${HOLD_MS}ms。ここで変えると、この端末のアプリでも同じ長さになります <button type="button" class="btn dark small" data-holdreset>${HOLD_MS}ms に戻す</button></p>
    </div>
    <h2 class="lab-h">出た後の演出（新しい案）</h2>
    <p class="lab-note">シルエットが大きいところから出る → 後光・粒・光の筋 → 色が付いて、名前と星。下の「調節」で時間や後光を変えられます。途中でタップすると最後まで飛ばします。<br>前に流す動画は public/gacha/star3.mp4〜star6.mp4 に置くと自動で流れます（まだないので、すぐ演出から始まります）。★5 はタグ、★6 は特典（名前の色・字体）</p>
    <div class="seg lab-tabs" role="group">
      ${(['any', 'theme', 'pattern', 'tag'] as const)
        .map((k) => `<button type="button" data-rvkind="${k}" aria-pressed="${rvKind === k}">${{ any: 'おまかせ', theme: 'テーマ', pattern: '模様', tag: 'タグ' }[k]}</button>`)
        .join('')}
    </div>
    <div class="lab-row">
      <button type="button" class="btn dark" data-rv="SR">★3</button>
      <button type="button" class="btn dark" data-rv="SSR">★4</button>
      <button type="button" class="btn dark" data-rv="UR">★5</button>
      <button type="button" class="btn dark" data-rv="LEGEND">★6</button>
    </div>
    <button type="button" class="btn dark" data-rv="all">★3 → ★6 を続けて（タップで次へ）</button>
    ${tuneHtml()}`;
}

function fake(items: StyleItem[]): DrawResult[] {
  return items.map((item) => ({ item, dupe: false, refund: 0 }));
}

/** 出た後の演出で見るもの（その星・種類から1つ選ぶ） */
function revealItem(r: string): StyleItem {
  const all = GACHA_ITEMS.filter((x) => x.rarity === r);
  const list = rvKind === 'any' ? all : all.filter((x) => x.kind === rvKind);
  const from = list.length ? list : all;
  return from[Math.floor(Math.random() * from.length)];
}

function playRv(k: string): void {
  const items = k === 'all' ? ['SR', 'SSR', 'UR', 'LEGEND'].map(revealItem) : [revealItem(k)];
  void playReveal(fake(items), { tune, again: () => playRv(k) });
}

// ---- 音のタイミング（2026-12-01、ユーザーの希望。値は sfx.ts が読む localStorage に入れる。アプリのガチャ・演出でもこの値になる） ----

function saveCues(v: Record<string, number>): void {
  try {
    if (Object.keys(v).length) localStorage.setItem(sfx.LAB_CUES, JSON.stringify(v));
    else localStorage.removeItem(sfx.LAB_CUES);
  } catch {
    /* 覚えられなくてもよい */
  }
}

const cueList = (g: sfx.CueGroup) => Object.entries(sfx.CUE_GROUPS[g].cues) as [string, readonly [string, number, number, number]][];

function cueText(): string {
  return (Object.keys(sfx.CUE_GROUPS) as sfx.CueGroup[])
    .map((g) => `${sfx.CUE_GROUPS[g].name}：${cueList(g).map(([k, [name]]) => `${name} ${sfx.cue(g, k as never).toFixed(2)}`).join('、')}`)
    .join('\n');
}

function cueHtml(): string {
  const g = sfx.CUE_GROUPS[cueGroup];
  const tests =
    cueGroup === 'comet' || cueGroup === 'reveal'
      ? ['SR', 'SSR', 'UR', 'LEGEND'].map((r) => `<button type="button" class="btn dark" data-sfx="none" data-cue-rv="${r}">${{ SR: '★3', SSR: '★4', UR: '★5', LEGEND: '★6' }[r]}で流す</button>`).join('')
      : `<button type="button" class="btn dark" data-sfx="none" data-cue-play>流す</button>`;
  return `
    <p class="lab-note">それぞれの音が鳴る時刻を変えられます。変えた値はこの端末で覚えて、アプリのガチャや演出でもその値で鳴ります。決まったら「今の値をコピー」で送ってください（初期値にします）</p>
    <div class="seg lab-tabs" role="group">
      ${(Object.keys(sfx.CUE_GROUPS) as sfx.CueGroup[])
        .map((k) => `<button type="button" data-cue-group="${k}" aria-pressed="${k === cueGroup}">${esc(sfx.CUE_GROUPS[k].name)}</button>`)
        .join('')}
    </div>
    <div class="lab-row">${tests}</div>
    <div class="sns-card lab-tune">
      <div class="lab-tune-head"><b>${esc(g.name)}</b><button type="button" class="btn ghost" data-cue-reset>この演出を初期値に戻す</button></div>
      <p class="lab-note">${esc(g.note)}</p>
      ${cueList(cueGroup)
        .map(([k, [name, def, min, max]]) => {
          const v = sfx.cue(cueGroup, k as never);
          return `
        <label class="lab-slider">
          <span>${esc(name)}<b data-cue-val="${k}">${v.toFixed(2)}秒${Math.abs(v - def) > 1e-9 ? `（初期 ${def}）` : ''}</b></span>
          <input type="range" min="${min}" max="${max}" step="0.01" value="${v}" data-cue="${k}">
        </label>`;
        })
        .join('')}
      <button type="button" class="btn dark" data-cue-copy>今の値をコピー（Claude に送る用）</button>
    </div>`;
}

function bindCues(): void {
  app.querySelectorAll<HTMLElement>('[data-cue-group]').forEach((b) => {
    b.onclick = () => {
      cueGroup = b.dataset.cueGroup as sfx.CueGroup;
      render();
    };
  });
  app.querySelectorAll<HTMLInputElement>('[data-cue]').forEach((el) => {
    el.oninput = () => {
      const k = el.dataset.cue!;
      const def = (sfx.CUE_GROUPS[cueGroup].cues as Record<string, readonly [string, number, number, number]>)[k][1];
      const v = Number(el.value);
      const all = sfx.cueOverrides();
      if (Math.abs(v - def) < 1e-9) delete all[`${cueGroup}.${k}`];
      else all[`${cueGroup}.${k}`] = v;
      saveCues(all);
      app.querySelector(`[data-cue-val="${k}"]`)!.textContent = `${v.toFixed(2)}秒${Math.abs(v - def) > 1e-9 ? `（初期 ${def}）` : ''}`;
    };
  });
  app.querySelector<HTMLElement>('[data-cue-reset]')!.onclick = () => {
    const all = sfx.cueOverrides();
    for (const k of Object.keys(all)) if (k.startsWith(`${cueGroup}.`)) delete all[k];
    saveCues(all);
    render();
  };
  app.querySelector<HTMLElement>('[data-cue-copy]')!.onclick = (e) => {
    const b = e.currentTarget as HTMLElement;
    void navigator.clipboard?.writeText(cueText()).then(
      () => (b.textContent = 'コピーしました'),
      () => (b.textContent = cueText()),
    );
  };
  app.querySelectorAll<HTMLElement>('[data-cue-rv]').forEach((b) => (b.onclick = () => playRv(b.dataset.cueRv!)));
  app.querySelector<HTMLElement>('[data-cue-play]')?.addEventListener('click', () => {
    if (cueGroup === 'fes') playFesIntro(FESTS[0]);
    else {
      // 今のシーズン（C1S1 の後は C1S2「霜天黎明のアウローラ」）
      const s = seasonAt(new Date().toISOString().slice(0, 10)) ?? seasonAt('2026-12-01');
      if (s) playSeasonIntro(s);
    }
  });
}

function bindShow(): void {
  app.querySelector<HTMLElement>('[data-fesintro]')!.onclick = () => playFesIntro(FESTS[0]);
  app.querySelector<HTMLElement>('[data-oneintro]')!.onclick = () => playOneIntro(() => undefined);
  app.querySelectorAll<HTMLElement>('[data-rankrv]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.rankrv as 'up' | 'stay' | 'down' | 'absent' | 'eph';
      const eph = k === 'eph';
      const outcome = eph ? 'stay' : k;
      playRankReveal({
        lid: 'lab',
        season: 'c1s2',
        k: 3,
        t: eph ? 5 : 2,
        e: false,
        j: { outcome, eph, place: eph ? 1 : outcome === 'absent' ? 0 : outcome === 'down' ? 9 : outcome === 'stay' ? 5 : 1, n: 12, up: 4, down: 3 },
        list: [],
        at: Date.now(),
      });
    };
  });
  // 結果発表の見本（数字は作りもの）
  app.querySelector<HTMLElement>('[data-fesresult]')!.onclick = () =>
    playFesResult(
      FESTS[0],
      {
        winner: 'kotsu',
        wins: { time: 'kotsu', land: 'oikomi', rate: 'kotsu' },
        teams: {
          kotsu: { people: 23, total: 23 * 31.4 * 3600000, perHead: 31.4 * 3600000, tiles: 88, land: 1104, rate: 0.62 },
          oikomi: { people: 18, total: 18 * 28.9 * 3600000, perHead: 28.9 * 3600000, tiles: 104, land: 1187, rate: 0.48 },
        },
      },
      () => undefined,
    );
  app.querySelectorAll<HTMLElement>('[data-ui]').forEach((b) => (b.onclick = () => sfx.ui(b.dataset.ui as sfx.UiSound)));
  app.querySelector<HTMLElement>('[data-snd="paint"]')!.onclick = () => [0, 1, 2, 3, 4].forEach((i) => setTimeout(() => sfx.paint(i), i * 90));
  app.querySelector<HTMLElement>('[data-snd="join"]')!.onclick = () => sfx.joinFanfare();
  app.querySelectorAll<HTMLElement>('[data-sample]').forEach((b) => (b.onclick = () => sfx.sample(b.dataset.sample as 'collect')));
  // 長押し
  app.querySelectorAll<HTMLElement>('[data-holdtest]').forEach((b) =>
    b.addEventListener('click', () => {
      holdCount++;
      app.querySelector<HTMLElement>('[data-holdcount]')!.textContent = String(holdCount);
    }),
  );
  const ms = app.querySelector<HTMLInputElement>('[data-holdms]')!;
  ms.oninput = () => {
    app.querySelector<HTMLElement>('[data-holdmsv]')!.textContent = `${ms.value}ms`;
    try {
      if (Number(ms.value) === HOLD_MS) localStorage.removeItem(LAB_HOLD);
      else localStorage.setItem(LAB_HOLD, ms.value);
    } catch {
      /* 覚えられなくても動く */
    }
  };
  app.querySelector<HTMLElement>('[data-holdreset]')!.onclick = () => {
    ms.value = String(HOLD_MS);
    ms.dispatchEvent(new Event('input'));
  };
  app.querySelectorAll<HTMLElement>('[data-comet]').forEach((b) => (b.onclick = () => sfx.comet(b.dataset.comet as 'N', 0)));
  app.querySelectorAll<HTMLElement>('[data-rvkind]').forEach((b) => {
    b.onclick = () => {
      rvKind = b.dataset.rvkind as typeof rvKind;
      app.querySelectorAll<HTMLElement>('[data-rvkind]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
  });
  app.querySelectorAll<HTMLElement>('[data-rv]').forEach((b) => (b.onclick = () => playRv(b.dataset.rv!)));
  bindTune();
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

sfx.installSfx();
installHold();
render();
