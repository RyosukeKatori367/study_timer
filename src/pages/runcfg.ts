// 計測画面の設定（ロッカーの「計測画面」と、時計タブの右上から開く）。
// 文字盤・大きさ・ボタンの並び・ラップ（next）を使うか・ラップの一覧の行数と、計測中に効くほかの設定をまとめる。

import { saveSettings, settings, type RunLayout, type StartSound } from '../store';
import { previewStart, sfxReady } from '../sfx';
import { disableTilt, enableTilt } from '../tilt';
import { FACES, faceById, facePreview, type FaceId } from '../ui/faces';
import { $, esc } from '../ui/dom';
import { toast } from '../ui/toast';
import { RUNCFG_CHANGE } from './lapend';
import { previewRun } from '../run';

export const LAYOUTS: { id: RunLayout; name: string; note: string }[] = [
  { id: 'thumb', name: '親指', note: 'next を下の真ん中に大きく。finish と stop は両脇' },
  { id: 'pad', name: '下半分', note: '画面の下半分が next。見なくても押せる' },
  { id: 'clock', name: '時計風', note: 'iPhone の時計のように、左右に丸いボタン' },
  { id: 'row', name: '横並び', note: '前の形。3つのボタンを横に並べる' },
];

const ROWS = [0, 2, 4];

/** start の音（2026-12-07、ユーザーの指示。録った街の音3つ） */
const START_SOUNDS: { id: StartSound; name: string }[] = [
  { id: 'random', name: 'ランダム' },
  { id: 'start1', name: '1' },
  { id: 'start2', name: '2' },
  { id: 'start3', name: '3' },
  { id: 'none', name: 'なし' },
];

let from: 'store' | 'main' = 'store';
/** どこから開いたか（戻る先と、下のメニューのどれを光らせるか） */
export const runCfgFrom = (): 'store' | 'main' => from;

/** 設定の「計測画面」のタブを開いたとき（中身を作り直す） */
export const RUNCFG_EMBED_SHOW = 'runcfg:embed-show';

/** 計測画面の設定を開く */
export function openRunCfg(at: 'store' | 'main'): void {
  from = at;
  document.dispatchEvent(new CustomEvent('view:show', { detail: 'runcfg' }));
}

/** 見本（ボタンの並びの形だけ）。本物は「全画面で見る」 */
function miniHtml(): string {
  const next = settings.lapOn;
  const rows = next ? Math.max(0, settings.lapRows) : 0;
  const list = `<span class="rcp-list">${'<i></i>'.repeat(settings.runLayout === 'row' ? 4 : rows)}</span>`;
  const box = next ? '<span class="rcp-box"><b>3</b>問目 3:12</span>' : '';
  let btns = '';
  if (!next) btns = '<span class="rcp-btns two"><i class="s"></i><i class="f"></i></span>';
  else if (settings.runLayout === 'thumb') btns = '<span class="rcp-btns thumb"><i class="f"></i><i class="n"></i><i class="s"></i></span>';
  else if (settings.runLayout === 'pad') btns = '<span class="rcp-btns pad"><i class="s"></i><i class="f"></i></span>';
  else if (settings.runLayout === 'clock') btns = '<span class="rcp-btns clock"><i class="s"></i><i class="f"></i><i class="n"></i></span>';
  else btns = '<span class="rcp-btns row"><i class="f"></i><i class="s"></i><i class="n"></i></span>';
  const parts =
    !next
      ? ['face', 'gap', 'btns']
      : settings.runLayout === 'pad'
        ? ['face', 'btns', 'list', 'gap', 'pad']
        : settings.runLayout === 'clock'
          ? ['face', 'btns', 'box', 'list', 'gap']
          : settings.runLayout === 'row'
            ? ['face', 'btns', 'list']
            : ['face', 'box', 'list', 'gap', 'btns'];
  const html = parts
    .map((p) => {
      switch (p) {
        case 'face':
          return '<span class="rcp-face" data-rcface></span>';
        case 'btns':
          return btns;
        case 'list':
          return list;
        case 'box':
          return box;
        case 'pad':
          return '<span class="rcp-pad"><b>3</b>問目<small>next</small></span>';
        default:
          return '<span class="rcp-gap"></span>';
      }
    })
    .join('');
  return `<div class="rcp${next ? '' : ' nonext'}${settings.faceRing === false ? ' noring' : ''}" aria-hidden="true">${html}</div>`;
}

/** embedded：設定のタブの中に出す（戻るボタンと見出しなし。2026-12-07） */
export function initRunCfgPage(view: HTMLElement, back: () => void, { embedded = false }: { embedded?: boolean } = {}): void {
  const render = () => {
    const y = view.scrollTop;
    const face = faceById(settings.face);
    const scale = Math.round((settings.faceScale || 1) * 100);
    view.innerHTML = `
      ${embedded ? '' : '<button type="button" class="view-back" aria-label="戻る">‹</button><h1>計測画面</h1>'}
      <div class="rc-top">
        <div class="rc-mini" style="--fs:${(settings.faceScale || 1).toFixed(2)}">${miniHtml()}</div>
        <div class="rc-side">
          <p class="rc-now"><b>${esc(face.name)}</b>・${esc((LAYOUTS.find((l) => l.id === settings.runLayout) ?? LAYOUTS[0]).name)}${settings.lapOn ? '' : '・ラップなし'}</p>
          <button type="button" class="btn rc-try" data-try="stopwatch">ストップウォッチで見る</button>
          <button type="button" class="btn rc-try" data-try="timer">タイマーで見る</button>
          <p class="rc-hint">全画面の見本。左上の × で戻ります</p>
        </div>
      </div>

      <h2 class="group-head">文字盤</h2>
      <div class="style-grid">${FACES.map(
        (f) => `
        <button type="button" class="style-tile" data-face="${f.id}" aria-pressed="${f.id === face.id}" aria-label="${esc(f.name)}">
          <span class="style-prev" data-faceprev="${f.id}">${f.id === face.id ? '<span class="sel-badge">✓</span>' : ''}</span>
          <span class="style-name">${esc(f.name)}</span>
          <span class="style-ach face-note">${esc(f.note)}</span>
        </button>`,
      ).join('')}</div>

      <div class="group-card rc-card">
        <button type="button" class="row" role="switch" data-toggle="runFocus" aria-checked="${!!settings.runFocus}">
          <span class="row-label">時間だけにする（タップでメニュー）</span><span class="switch" aria-hidden="true"></span>
        </button>
        <div class="row-note">計測中は時間だけを大きく出します。画面をタップすると、ボタンや残り時間が出てきて、4秒さわらなければ消えます（止めているあいだは出たまま）</div>
        <button type="button" class="row" role="switch" data-toggle="faceRing" aria-checked="${settings.faceRing !== false}">
          <span class="row-label">まわりの円・バーを出す</span><span class="switch" aria-hidden="true"></span>
        </button>
        <div class="row-note">オフにすると、時計の数字だけになります（残り時間や進み具合の円・バーを出しません）</div>
        <div class="row rc-scale">
          <span class="row-label">大きさ</span>
          <span class="rc-range"><small>小</small><input type="range" min="80" max="180" step="5" value="${scale}" aria-label="文字盤の大きさ"><small>大</small><b>${scale}%</b></span>
        </div>
      </div>

      <h2 class="group-head">ボタンの並び</h2>
      <div class="rc-layouts">${LAYOUTS.map(
        (l) => `
        <button type="button" class="rc-layout" data-layout="${l.id}" aria-pressed="${l.id === settings.runLayout}">
          <span class="rc-l-icon ${l.id}" aria-hidden="true"><i></i><i></i><i></i></span>
          <b>${esc(l.name)}</b><small>${esc(l.note)}</small>
        </button>`,
      ).join('')}</div>

      <div class="group-card">
        <button type="button" class="row" role="switch" data-lap aria-checked="${settings.lapOn}">
          <span class="row-label">ラップ（next）を使う</span><span class="switch" aria-hidden="true"></span>
        </button>
        <div class="row-note">オフにすると、タイマーとストップウォッチで next がなくなり、時計を大きく出します。番号は進まず、記録は時間だけになります（ポモドーロは関係ありません）</div>
        <div class="row rc-rows"${settings.lapOn && settings.runLayout !== 'row' ? '' : ' hidden'}>
          <span class="row-label">ラップの一覧</span>
          <span class="sns-seg small" role="group">${ROWS.map(
            (n) => `<button type="button" data-rows="${n}" aria-pressed="${n === settings.lapRows}">${n ? `${n}行` : 'なし'}</button>`,
          ).join('')}</span>
        </div>
      </div>

      <h2 class="group-head">start の音</h2>
      <div class="group-card">
        <div class="row rc-start">
          <span class="sns-seg small" role="group" aria-label="start の音">${START_SOUNDS.map(
            (o) => `<button type="button" data-startsnd="${o.id}" data-sfx="none" aria-pressed="${o.id === settings.startSound}">${esc(o.name)}</button>`,
          ).join('')}</span>
        </div>
        <div class="row-note">選ぶと試しに鳴ります。「ランダム」は3つから毎回選びます${settings.sfx === false ? '。いまは設定の「効果音」がオフなので鳴りません' : ''}</div>
      </div>

      <h2 class="group-head">そのほか</h2>
      <div class="group-card">
        <button type="button" class="row" role="switch" data-toggle="finishHold" aria-checked="${settings.finishHold}">
          <span class="row-label">finish は長押しで終える</span><span class="switch" aria-hidden="true"></span>
        </button>
        <button type="button" class="row" role="switch" data-toggle="keepAwake" aria-checked="${settings.keepAwake}">
          <span class="row-label">計測中は画面をつけたままにする</span><span class="switch" aria-hidden="true"></span>
        </button>
        <button type="button" class="row" role="switch" data-toggle="tilt" aria-checked="${settings.tilt}">
          <span class="row-label">計測中、傾けたら横向きにする</span><span class="switch" aria-hidden="true"></span>
        </button>
        <div class="row-note">画面の向きをロックしていても横向きにできます。そのかわり iPhone では、アプリを開くたびに「動作と方向」の許可を聞かれます（iPhone の決まりで、アプリからは覚えておけません）。聞かれるのは計測を始めたときだけです。<br>許可を出したくなければ、これをオフにして、コントロールセンターで画面の向きのロックを外してください。本体を横にすると、許可なしで横向きになります</div>
      </div>
      <p class="settings-foot">横向きのときは、ボタンの並びにかかわらず横向きの形になります。${
        embedded ? '' : 'ここは、設定の「計測画面」のタブと同じです'
      }</p>`;

    view.querySelectorAll<HTMLElement>('[data-faceprev]').forEach((el) => el.prepend(facePreview(el.dataset.faceprev as FaceId)));
    view.querySelectorAll<HTMLElement>('[data-rcface]').forEach((el) => el.append(facePreview(face.id)));
    if (!embedded) $('.view-back', view).onclick = back;
    view.querySelectorAll<HTMLElement>('[data-try]').forEach((b) => {
      b.onclick = () => previewRun(b.dataset.try as 'stopwatch' | 'timer');
    });
    view.querySelectorAll<HTMLElement>('.style-tile[data-face]').forEach((b) => {
      b.onclick = () => {
        saveSettings({ face: faceById(b.dataset.face).id });
        render();
      };
    });
    const range = $<HTMLInputElement>('.rc-range input', view);
    range.oninput = () => {
      $('.rc-range b', view).textContent = `${range.value}%`;
      view.querySelector<HTMLElement>('.rc-mini')?.style.setProperty('--fs', String(Number(range.value) / 100));
    };
    range.onchange = () => saveSettings({ faceScale: Number(range.value) / 100 });
    view.querySelectorAll<HTMLElement>('[data-layout]').forEach((b) => {
      b.onclick = () => {
        saveSettings({ runLayout: b.dataset.layout as RunLayout });
        render();
      };
    });
    $('[data-lap]', view).onclick = () => {
      saveSettings({ lapOn: !settings.lapOn });
      document.dispatchEvent(new CustomEvent(RUNCFG_CHANGE));
      toast(settings.lapOn ? 'next（ラップ）を使います' : 'next（ラップ）を使いません。時計を大きく出します');
      render();
    };
    view.querySelectorAll<HTMLElement>('[data-rows]').forEach((b) => {
      b.onclick = () => {
        saveSettings({ lapRows: Number(b.dataset.rows) });
        render();
      };
    });
    view.querySelectorAll<HTMLElement>('[data-startsnd]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.startsnd as StartSound;
        saveSettings({ startSound: id });
        if (sfxReady()) previewStart(id);
        view.querySelectorAll<HTMLElement>('[data-startsnd]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      };
    });
    view.querySelectorAll<HTMLElement>('[data-toggle]').forEach((b) => {
      b.onclick = async () => {
        const key = b.dataset.toggle as 'finishHold' | 'keepAwake' | 'tilt' | 'faceRing' | 'runFocus';
        const on = !(settings[key] ?? true);
        if (key === 'tilt') {
          if (on && !(await enableTilt())) return toast('モーションセンサーを使えませんでした');
          if (!on) disableTilt();
        }
        saveSettings({ [key]: on });
        render();
      };
    });
    view.scrollTop = y;
  };
  document.addEventListener(embedded ? RUNCFG_EMBED_SHOW : 'runcfg:show', render);
  render();
}
