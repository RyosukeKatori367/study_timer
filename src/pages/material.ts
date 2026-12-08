// 教材のページ（全画面）。「教材」のチップから開いて選ぶ・追加する・編集する。設定の教材の欄からも開く。
// 教材はジャンルごとに並べ、画像と色を付けられる。画像を選ぶと、色は画像から自動で決まる（あとから変えられる）。
// 教材を変えると、ラップ番号（次は何番から）・前回の範囲・前回平均がその教材のものに切り替わる。

import { materialColor } from '../colors';
import { DEFAULT_UNIT, UNITS, nth, unitById, unitFor } from '../units';
import { colorFromPixels } from '../imagecolor';
import { MATERIAL_COLORS } from '../palette';
import {
  activeMaterials,
  addMaterial,
  getSessions,
  settings,
  type Settings,
  archiveMaterial,
  assignUntagged,
  currentMaterialId,
  materialById,
  materialGenres,
  materialName,
  nextLapNumber,
  reorderMaterials,
  saveSettings,
  setNextLap,
  untaggedLapSessions,
  updateMaterial,
  type Material,
} from '../store';
import { cropImage, samplePixels } from '../ui/cropper';
import { HANDLE, bindDrag } from '../ui/drag';
import { $, esc, html, setText } from '../ui/dom';
import { pickInteger, pickText } from '../ui/sheet';
import { toast } from '../ui/toast';

export const MATERIAL_CHANGE = 'material:change';
const notifyChange = () => document.dispatchEvent(new CustomEvent(MATERIAL_CHANGE));

/** 今の教材を変える（教材のチップなども変わる） */
export function setCurrentMaterial(id: string | null): void {
  saveSettings({ materialId: id });
  notifyChange();
}

/** 画像がない教材や、画像から色が取れないときの灰色 */
const GRAY = '#b0b0b0';

/** 教材の小さな絵（画像、なければ色の四角に名前の1文字）。id が null なら「教材なし」 */
export function materialThumb(id: string | null | undefined, size = 40): string {
  const m = id ? materialById(id) : undefined;
  return thumbHtml(m ? { name: m.name, img: m.img, color: materialColor(m.id) } : null, size);
}

function thumbHtml(m: { name: string; img?: string; color: string } | null, size: number): string {
  const style = `--s:${size}px`;
  if (!m) return `<span class="mthumb none" style="${style}" aria-hidden="true"></span>`;
  if (m.img) return `<span class="mthumb" style="${style}" aria-hidden="true"><img src="${esc(m.img)}" alt="" draggable="false"></span>`;
  const ch = Array.from(m.name.trim())[0] ?? '?';
  return `<span class="mthumb" style="${style};background:${esc(m.color)}" aria-hidden="true"><span>${esc(ch)}</span></span>`;
}

// ---- 全画面のページ ----

/** select：今の教材を選ぶ（チップから）、manage：編集する（設定から）、pick：選んで返すだけ（pickMaterial） */
type Mode = 'select' | 'manage' | 'pick';
let host: HTMLElement | null = null;

/** pickMaterial で選んでいるところ */
let picking: { current: string | null; title: string; lead: string; done: (id: string | null | undefined) => void } | null = null;

function openHost(): HTMLElement {
  host?.remove();
  host = html('<div id="materials" role="dialog" aria-modal="true" aria-label="教材"></div>');
  $('#app').append(host);
  return host;
}

function closeHost(): void {
  host?.remove();
  host = null;
  const p = picking;
  picking = null;
  p?.done(undefined); // 選ばずに閉じた
}

/**
 * 教材を選んでもらって返す（今の教材の設定は変えない）。選ばずに閉じたら undefined、教材なしなら null。
 * ポモドーロの途中で教材を変えるときなどに使う。
 */
export function pickMaterial(current: string | null, title: string, lead = ''): Promise<string | null | undefined> {
  return new Promise((done) => {
    const root = openHost();
    picking?.done(undefined);
    picking = { current, title, lead, done };
    listView(root, 'pick');
  });
}

/** 教材のページを開く。select なら選ぶため（チップから）、manage なら編集のため（設定から） */
export function openMaterials(mode: Mode = 'select'): void {
  listView(openHost(), mode);
}

/** 教材の編集を直接開く（id が null なら追加） */
export function openMaterialEdit(id: string | null): void {
  editView(openHost(), id, null);
}

// ---- 種類（ジャンル）ごとにたたむ（2026-12-08、ユーザーの指示） ----
// 見出しを押すと開く・閉じる。開いた・閉じたはこの端末で覚える（はじめは閉じている）。
// 選ぶとき、今の教材が入っている種類は開いて出す。

const FOLD_KEY = 'studytimer:materialFold';
/** ジャンル → 開いているか（ジャンルなしは ''） */
function readFold(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '{}') as Record<string, boolean>;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
function saveFold(genre: string, open: boolean): void {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify({ ...readFold(), [genre]: open }));
  } catch {
    /* 覚えられなくても動く */
  }
}

/** 最近使った教材（新しい順。アーカイブしたもの・ピン留めしたもの（上に別に出る）は出さない） */
export function recentMaterials(n = 4): Material[] {
  const ss = getSessions();
  const out: Material[] = [];
  for (let i = ss.length - 1; i >= 0 && out.length < n; i--) {
    const m = materialById(ss[i].material ?? null);
    if (m && !m.archived && !m.pinned && !out.includes(m)) out.push(m);
  }
  return out;
}

/** ピン留めした教材（並び順） */
const pinnedMaterials = (): Material[] => activeMaterials().filter((m) => m.pinned);

const PIN = (on: boolean) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l-1 6 4 3v2H6v-2l4-3-1-6Z"/><path d="M12 14v7"/></svg>`;

/** ピン留めを切り替える（ボタンから） */
function togglePin(id: string): boolean {
  const m = materialById(id);
  if (!m) return false;
  updateMaterial(id, { pinned: !m.pinned });
  notifyChange();
  toast(m.pinned ? `「${m.name}」をピン留め` : `「${m.name}」のピン留めを外しました`);
  return !!m.pinned;
}

const PENCIL =
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>';

// ---- 並べ方（2026-12-08、ユーザーの指示）：リスト・タイル・フォルダ。設定の「教材」と、はじめのお知らせで選ぶ ----

export const MATERIAL_VIEWS: { label: string; short: string; value: Settings['materialView'] }[] = [
  { label: 'リスト（種類ごとにたたむ）', short: 'リスト', value: 'list' },
  { label: 'タイル（チップで絞る）', short: 'タイル', value: 'tiles' },
  { label: 'フォルダ（種類ごと）', short: 'フォルダ', value: 'folders' },
];

const INTRO_KEY = 'studytimer:materialViewIntro';
const introSeen = (): boolean => {
  try {
    return localStorage.getItem(INTRO_KEY) === '1';
  } catch {
    return true;
  }
};

/** はじめのお知らせ（全画面ではなく、ページの上に × で閉じるカード。まちがえて閉じないように） */
function introHtml(): string {
  if (introSeen()) return '';
  const v = settings.materialView ?? 'list';
  return `
    <div class="mview-intro" role="note">
      <button type="button" class="mview-intro-x" data-intro-x aria-label="お知らせを閉じる">×</button>
      <div class="mview-intro-head"><span class="mview-new">NEW</span><b>教材の並べ方を選べるようになりました</b></div>
      <p>リスト・タイル・フォルダから選べます。押すとすぐ変わるので、試してみてください。あとから設定の「教材」でも変えられます</p>
      <div class="seg mview-seg" role="group">${MATERIAL_VIEWS.map(
        (o) => `<button type="button" data-view-pick="${o.value}" aria-pressed="${o.value === v}">${o.short}</button>`,
      ).join('')}</div>
    </div>`;
}

function bindIntro(root: HTMLElement, mode: Mode): void {
  root.querySelector<HTMLElement>('[data-intro-x]')?.addEventListener('click', () => {
    try {
      localStorage.setItem(INTRO_KEY, '1');
    } catch {
      /* 覚えられなければ、次もまた出る */
    }
    root.querySelector('.mview-intro')?.remove();
  });
  root.querySelectorAll<HTMLElement>('[data-view-pick]').forEach((b) => {
    b.onclick = () => {
      saveSettings({ materialView: b.dataset.viewPick as Settings['materialView'] });
      listView(root, mode);
    };
  });
}

/** 長押し（指が動いたらやめる）。長押しのあとのクリックは、el.dataset.long で見分ける */
function bindLongPress(box: HTMLElement, sel: string, fn: (el: HTMLElement) => void): void {
  let timer = 0;
  let sx = 0;
  let sy = 0;
  box.addEventListener('pointerdown', (e) => {
    const el = (e.target as Element).closest<HTMLElement>(sel);
    if (!el) return;
    sx = e.clientX;
    sy = e.clientY;
    timer = window.setTimeout(() => {
      el.dataset.long = '1';
      fn(el);
    }, 500);
  });
  box.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) clearTimeout(timer);
  });
  box.addEventListener('pointerup', () => clearTimeout(timer));
  box.addEventListener('pointercancel', () => clearTimeout(timer));
  box.addEventListener('contextmenu', (e) => {
    if ((e.target as Element).closest(sel)) e.preventDefault();
  });
}

/** タイルで今絞っているもの（'recent'・'all'・ジャンル・''＝ジャンルなし）。アプリを開いているあいだ覚える */
let tileFilter: string | null = null;

function tileHtml(m: Material | null, current: string | null, choosing: boolean, size = 50): string {
  const id = m?.id ?? '';
  const sel = choosing && (m?.id ?? null) === current;
  return `<button type="button" class="mtile${sel ? ' selected' : ''}${m ? '' : ' none'}" data-tile="${esc(id)}" aria-label="${esc(m ? m.name : '教材なし')}">
    ${materialThumb(m?.id ?? null, size)}
    <span class="mtile-name">${esc(m ? m.name : '教材なし')}</span>
    <span class="mtile-sub">次は${nth(nextLapNumber(m?.id ?? null), unitFor(m?.id ?? null))}</span>
    ${sel ? '<span class="mtile-check" aria-hidden="true">✓</span>' : ''}
    ${m ? `<span class="mtile-pin${m.pinned ? ' on' : ''}" role="button" data-pin="${esc(m.id)}" aria-pressed="${!!m.pinned}" aria-label="${esc(m.name)}をピン留め">${PIN(!!m.pinned)}</span>` : ''}
  </button>`;
}

function pageHead(mode: Mode, count: number): string {
  return `
      <div class="sns-head wide">
        <button type="button" class="sns-back" data-close aria-label="閉じる">×</button>
        <div class="sns-head-title">${esc(mode === 'pick' ? (picking?.title ?? '教材') : mode === 'manage' ? '教材の管理' : '教材')}</div>
        ${count >= 2 && mode !== 'pick' ? '<button type="button" class="head-text-btn" data-sort>並べ替え</button>' : '<span class="sns-head-side"></span>'}
      </div>
      ${mode === 'pick' && picking?.lead ? `<p class="sns-lead">${esc(picking.lead)}</p>` : ''}`;
}

/** 選んだとき（manage なら編集を開く） */
function chooser(root: HTMLElement, mode: Mode): (id: string | null) => void {
  return (id) => {
    if (mode === 'manage') {
      if (id) editView(root, id, mode);
      return;
    }
    if (mode === 'pick') {
      const p = picking;
      picking = null;
      closeHost();
      p?.done(id);
      return;
    }
    saveSettings({ materialId: id });
    notifyChange();
    closeHost();
  };
}

/** タイル：上のチップ（最近・すべて・種類）で絞って、3列のタイル */
function tilesView(root: HTMLElement, mode: Mode): void {
  const current = mode === 'pick' ? (picking?.current ?? null) : currentMaterialId();
  const choosing = mode !== 'manage';
  const list = activeMaterials();
  const genres = materialGenres();
  const noGenre = list.filter((m) => !m.genre);
  const recents = choosing ? recentMaterials(6) : [];
  const pins = pinnedMaterials();
  const keys = [...(pins.length ? ['pin'] : []), ...(recents.length ? ['recent'] : []), 'all', ...genres, ...(genres.length && noGenre.length ? [''] : [])];
  if (tileFilter === null || !keys.includes(tileFilter)) tileFilter = pins.length ? 'pin' : recents.length ? 'recent' : 'all';
  const f = tileFilter;
  const shown = f === 'pin' ? pins : f === 'recent' ? recents : f === 'all' ? list : list.filter((m) => (m.genre ?? '') === f);
  const label = (k: string) => (k === 'pin' ? 'ピン留め' : k === 'recent' ? '最近' : k === 'all' ? 'すべて' : k === '' ? 'ジャンルなし' : k);
  root.innerHTML = `
    <div class="sns mview">
      ${pageHead(mode, list.length)}
      ${introHtml()}
      ${keys.length > 1 ? `<div class="mchips">${keys.map((k) => `<button type="button" class="chip" data-f="${esc(k)}" aria-pressed="${k === f}">${esc(label(k))}</button>`).join('')}</div>` : ''}
      <div class="mtiles">
        ${choosing && f === 'all' ? tileHtml(null, current, choosing) : ''}
        ${shown.map((m) => tileHtml(m, current, choosing)).join('')}
        <button type="button" class="mtile add" data-add><span class="mtile-plus">＋</span><span class="mtile-name">教材を追加</span></button>
      </div>
      <p class="sns-lead">${choosing ? 'タップで選びます。長押しで編集します。左上のピンでピン留め' : 'タップで編集します。左上のピンでピン留め'}</p>
    </div>`;
  bindPage(root, mode);
  const box = $('.mview', root);
  const choose = chooser(root, mode);
  box.addEventListener('click', (e) => {
    const t = e.target as Element;
    const pin = t.closest<HTMLElement>('[data-pin]');
    if (pin) {
      togglePin(pin.dataset.pin!);
      return tilesView(root, mode);
    }
    const chip = t.closest<HTMLElement>('[data-f]');
    if (chip) {
      tileFilter = chip.dataset.f!;
      return tilesView(root, mode);
    }
    const tile = t.closest<HTMLElement>('[data-tile]');
    if (!tile) return;
    if (tile.dataset.long) return void delete tile.dataset.long;
    choose(tile.dataset.tile || null);
  });
  if (choosing) bindLongPress(box, '[data-tile]:not(.none)', (el) => editView(root, el.dataset.tile!, mode));
}

/** フォルダ：種類ごとのフォルダ。押すとその場で開いて、タイルから選ぶ */
function foldersView(root: HTMLElement, mode: Mode): void {
  const current = mode === 'pick' ? (picking?.current ?? null) : currentMaterialId();
  const choosing = mode !== 'manage';
  const list = activeMaterials();
  const genres = materialGenres();
  const noGenre = list.filter((m) => !m.genre);
  const folders: [string, Material[]][] = genres.map((g) => [g, list.filter((m) => m.genre === g)]);
  if (noGenre.length) folders.push([genres.length ? 'ジャンルなし' : 'すべて', noGenre]);
  const recents = choosing && list.length >= 5 ? recentMaterials(4) : [];
  const pins = pinnedMaterials();
  root.innerHTML = `
    <div class="sns mview">
      ${pageHead(mode, list.length)}
      ${introHtml()}
      ${pins.length ? `<section class="mrecent mpinned"><div class="mgroup-head">${PIN(true)} ピン留め</div><div class="mtiles">${pins.map((m) => tileHtml(m, current, choosing, 44)).join('')}</div></section>` : ''}
      ${
        recents.length
          ? `<section class="mrecent"><div class="mgroup-head">最近</div><div class="mrecent-row">${recents
              .map((m) => `<button type="button" class="mrecent-btn${m.id === current ? ' selected' : ''}" data-tile="${esc(m.id)}">${materialThumb(m.id, 44)}<span>${esc(m.name)}</span></button>`)
              .join('')}</div></section>`
          : ''
      }
      ${choosing ? `<button type="button" class="mnone-tile${current === null ? ' selected' : ''}" data-tile="">${materialThumb(null, 30)}<span>教材なし</span>${current === null ? '<span class="mtile-check" aria-hidden="true">✓</span>' : ''}</button>` : ''}
      <div class="mfolders">${folders
        .map(
          ([g, items], i) => `
        <button type="button" class="mfolder${choosing && items.some((m) => m.id === current) ? ' has-cur' : ''}" data-folder="${i}" aria-label="${esc(g)}（${items.length}）">
          <span class="mfolder-box">${items
            .slice(0, 9)
            .map((m) => materialThumb(m.id, 26))
            .join('')}</span>
          <span class="mfolder-name">${esc(g)}</span>
          <span class="mtile-sub">${items.length}つ${choosing && items.some((m) => m.id === current) ? '・選択中' : ''}</span>
        </button>`,
        )
        .join('')}</div>
      <button type="button" class="btn dark" data-add>＋ 教材を追加</button>
      <p class="sns-lead">${choosing ? 'フォルダを押すと開きます。タップで選んで、長押しで編集します' : 'フォルダを押すと開きます。タップで編集します'}</p>
      <div class="mpop" hidden></div>
    </div>`;
  bindPage(root, mode);
  const box = $('.mview', root);
  const pop = $('.mpop', root);
  const choose = chooser(root, mode);
  const openFolder = (i: number) => {
    const [g, items] = folders[i];
    pop.innerHTML = `
      <div class="mpop-panel" role="dialog" aria-label="${esc(g)}">
        <div class="mpop-head"><b>${esc(g)}</b><button type="button" class="mview-intro-x" data-pop-x aria-label="閉じる">×</button></div>
        <div class="mtiles">${items.map((m) => tileHtml(m, current, choosing, 46)).join('')}</div>
      </div>`;
    pop.hidden = false;
    pop.classList.remove('in');
    void pop.offsetWidth;
    pop.classList.add('in');
  };
  box.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t === pop || t.closest('[data-pop-x]')) return void (pop.hidden = true);
    const pin = t.closest<HTMLElement>('[data-pin]');
    if (pin) {
      togglePin(pin.dataset.pin!);
      return foldersView(root, mode);
    }
    const f = t.closest<HTMLElement>('[data-folder]');
    if (f) return openFolder(Number(f.dataset.folder));
    const tile = t.closest<HTMLElement>('[data-tile]');
    if (!tile) return;
    if (tile.dataset.long) return void delete tile.dataset.long;
    choose(tile.dataset.tile || null);
  });
  if (choosing) bindLongPress(box, '[data-tile]:not([data-tile=""])', (el) => editView(root, el.dataset.tile!, mode));
}

/** どの並べ方でも同じところ（閉じる・並べ替え・追加・お知らせ） */
function bindPage(root: HTMLElement, mode: Mode): void {
  $('[data-close]', root).onclick = closeHost;
  root.querySelector<HTMLElement>('[data-sort]')?.addEventListener('click', () => sortView(root, mode));
  root.querySelectorAll<HTMLElement>('[data-add]').forEach((b) => (b.onclick = () => editView(root, null, mode)));
  bindIntro(root, mode);
}

function listView(root: HTMLElement, mode: Mode): void {
  const view = settings.materialView ?? 'list';
  if (view === 'tiles') return tilesView(root, mode);
  if (view === 'folders') return foldersView(root, mode);
  const current = mode === 'pick' ? (picking?.current ?? null) : currentMaterialId();
  const choosing = mode !== 'manage';
  const list = activeMaterials();
  const genres = materialGenres();
  const fold = readFold();
  const curGenre = choosing ? (materialById(current)?.genre ?? (current ? '' : null)) : null;
  const row = (m: Material | null) => {
    const id = m?.id ?? '';
    const selected = choosing && (m?.id ?? null) === current;
    return `
      <div class="mrow${selected ? ' selected' : ''}" data-id="${esc(id)}">
        <button type="button" class="mrow-main" data-pick>
          ${materialThumb(m?.id ?? null, 38)}
          <span class="mrow-text">
            <span class="mrow-name">${esc(m ? m.name : '教材なし')}</span>
            <span class="mrow-sub">次は${nth(nextLapNumber(m?.id ?? null), unitFor(m?.id ?? null))}</span>
          </span>
          ${selected ? '<span class="mrow-check" aria-label="選んでいる">✓</span>' : ''}
        </button>
        ${m ? `<button type="button" class="mrow-edit icon pin${m.pinned ? ' on' : ''}" data-pin aria-pressed="${!!m.pinned}" aria-label="${esc(m.name)}をピン留め">${PIN(!!m.pinned)}</button>` : ''}
        ${m && choosing ? `<button type="button" class="mrow-edit icon" data-edit aria-label="${esc(m.name)}を編集">${PENCIL}</button>` : ''}
        ${m && !choosing ? '<span class="mrow-go" aria-hidden="true">›</span>' : ''}
      </div>`;
  };
  // 種類が1つだけ（ジャンルを使っていない）なら、たたまずにそのまま
  const foldable = genres.length > 0;
  const section = (title: string, key: string, items: Material[]) => {
    if (!items.length) return '';
    if (!foldable) return `<section class="mgroup"><div class="sns-card">${items.map(row).join('')}</div></section>`;
    const open = fold[key] ?? false;
    const shown = open || key === curGenre;
    const hasCur = choosing && items.some((m) => m.id === current);
    return `
      <section class="mgroup mfold${shown ? ' open' : ''}" data-fold="${esc(key)}">
        <button type="button" class="mfold-head" aria-expanded="${shown}">
          <span class="mfold-chev" aria-hidden="true">›</span>
          <span class="mfold-name">${esc(title)}</span>
          <span class="mfold-count">${items.length}</span>
          ${hasCur ? '<span class="mfold-cur">選択中</span>' : ''}
          <span class="mfold-thumbs" aria-hidden="true">${items
            .slice(0, 5)
            .map((m) => materialThumb(m.id, 24))
            .join('')}</span>
        </button>
        <div class="mfold-body"><div class="mfold-inner"><div class="sns-card">${items.map(row).join('')}</div></div></div>
      </section>`;
  };
  const noGenre = list.filter((m) => !m.genre);
  // 最近使ったもの（選ぶとき、教材が多いときだけ。いちばん上から1回で選べる）
  const recents = choosing && list.length >= 5 ? recentMaterials(4) : [];
  const pins = pinnedMaterials();
  root.innerHTML = `
    <div class="sns">
      ${pageHead(mode, list.length)}
      ${introHtml()}
      ${
        recents.length
          ? `<section class="mrecent"><div class="mgroup-head">最近</div><div class="mrecent-row">${recents
              .map(
                (m) => `
            <button type="button" class="mrecent-btn${m.id === current ? ' selected' : ''}" data-recent="${esc(m.id)}">
              ${materialThumb(m.id, 44)}<span>${esc(m.name)}</span>
            </button>`,
              )
              .join('')}</div></section>`
          : ''
      }
      ${pins.length ? `<section class="mgroup mpinned"><div class="mgroup-head">${PIN(true)} ピン留め</div><div class="sns-card">${pins.map(row).join('')}</div></section>` : ''}
      ${choosing ? `<div class="sns-card mnone">${row(null)}</div>` : ''}
      ${foldable && genres.length + (noGenre.length ? 1 : 0) >= 2 ? '<div class="mfold-all"><button type="button" class="head-link" data-fold-all="1">すべて開く</button><button type="button" class="head-link" data-fold-all="0">すべて閉じる</button></div>' : ''}
      ${genres.map((g) => section(g, g, list.filter((m) => m.genre === g))).join('')}
      ${section('ジャンルなし', '', noGenre)}
      <button type="button" class="btn dark" data-add>＋ 教材を追加</button>
      ${
        mode === 'pick'
          ? ''
          : `<p class="sns-lead">${
              mode === 'select'
                ? 'タップで選びます。種類の見出しで開く・閉じる。教材ごとに、次の番号・前回の範囲・前回平均を分けて記録します'
                : 'タップで編集します。教材ごとに、次の番号・前回の範囲・前回平均を分けて記録します'
            }</p>`
      }
    </div>`;

  const choose = chooser(root, mode);
  bindPage(root, mode);
  root.querySelectorAll<HTMLElement>('.mrow').forEach((r) => {
    const id = r.dataset.id || null;
    $('[data-pick]', r).onclick = () => choose(id);
    r.querySelector<HTMLElement>('[data-edit]')?.addEventListener('click', () => editView(root, id, mode));
    r.querySelector<HTMLElement>('[data-pin]')?.addEventListener('click', () => {
      if (id) togglePin(id);
      listView(root, mode);
    });
  });
  root.querySelectorAll<HTMLElement>('[data-recent]').forEach((b) => (b.onclick = () => choose(b.dataset.recent!)));
  const setOpen = (sec: HTMLElement, open: boolean) => {
    sec.classList.toggle('open', open);
    sec.querySelector('.mfold-head')!.setAttribute('aria-expanded', String(open));
    saveFold(sec.dataset.fold ?? '', open);
  };
  root.querySelectorAll<HTMLElement>('.mfold').forEach((sec) => {
    $('.mfold-head', sec).onclick = () => setOpen(sec, !sec.classList.contains('open'));
  });
  root.querySelectorAll<HTMLElement>('[data-fold-all]').forEach((b) => {
    b.onclick = () => root.querySelectorAll<HTMLElement>('.mfold').forEach((sec) => setOpen(sec, b.dataset.foldAll === '1'));
  });
}

// ---- 並べ替え ----


/**
 * 並べ替えの画面。教材は右の ≡ をつかんで上下に動かす（同じジャンルの中で）。
 * ジャンルの順番は、見出しの ▲▼ で入れ替える。動かしたらすぐ保存する。
 */
function sortView(root: HTMLElement, back: Mode): void {
  const list = activeMaterials();
  const genres = materialGenres();
  const noGenre = list.filter((m) => !m.genre);
  const sections: [string | null, Material[]][] = [...genres.map((g): [string, Material[]] => [g, list.filter((m) => m.genre === g)])];
  if (noGenre.length) sections.push([genres.length ? null : '', noGenre]);
  const movable = genres.length >= 2;
  root.innerHTML = `
    <div class="sns">
      <div class="sns-head wide">
        <span class="sns-head-side"></span>
        <div class="sns-head-title">並べ替え</div>
        <button type="button" class="head-text-btn strong" data-done>完了</button>
      </div>
      <p class="sns-lead">右の ≡ をつかんで上下に動かします${movable ? '。ジャンルの順番は ▲▼ で入れ替えます' : ''}</p>
      ${sections
        .map(
          ([g, items], i) => `
        <section class="mgroup" data-genre="${esc(g ?? '')}">
          ${
            g === ''
              ? ''
              : `<div class="mgroup-head sort-head"><span>${esc(g ?? 'ジャンルなし')}</span>${
                  movable && g !== null
                    ? `<span class="sort-genre-btns">
                        <button type="button" data-up="${i}" aria-label="${esc(g)}を上へ" ${i === 0 ? 'disabled' : ''}>▲</button>
                        <button type="button" data-down="${i}" aria-label="${esc(g)}を下へ" ${i === genres.length - 1 ? 'disabled' : ''}>▼</button>
                      </span>`
                    : ''
                }</div>`
          }
          <div class="sns-card sort-list">${items
            .map(
              (m) => `
            <div class="mrow sort-row" data-id="${esc(m.id)}">
              <span class="mrow-main">
                ${materialThumb(m.id, 40)}
                <span class="mrow-text"><span class="mrow-name">${esc(m.name)}</span></span>
              </span>
              <span class="sort-handle" role="button" aria-label="${esc(m.name)}を動かす">${HANDLE}</span>
            </div>`,
            )
            .join('')}</div>
        </section>`,
        )
        .join('')}
    </div>`;

  const save = () => {
    const ids = [...root.querySelectorAll<HTMLElement>('.sort-row')].map((r) => r.dataset.id!);
    reorderMaterials(ids);
    notifyChange();
  };
  $('[data-done]', root).onclick = () => listView(root, back);
  const moveGenre = (i: number, d: -1 | 1) => {
    const secs = [...root.querySelectorAll<HTMLElement>('.mgroup')];
    const a = secs[i];
    const b = secs[i + d];
    if (!a || !b) return;
    if (d < 0) b.before(a);
    else b.after(a);
    save();
    sortView(root, back);
  };
  root.querySelectorAll<HTMLElement>('[data-up]').forEach((b) => (b.onclick = () => moveGenre(Number(b.dataset.up), -1)));
  root.querySelectorAll<HTMLElement>('[data-down]').forEach((b) => (b.onclick = () => moveGenre(Number(b.dataset.down), 1)));
  root.querySelectorAll<HTMLElement>('.sort-handle').forEach((h) => bindDrag(h, save));
}

/** 教材の追加・編集。back が null なら、閉じるとページごと閉じる */
function editView(root: HTMLElement, id: string | null, back: Mode | null): void {
  const m = id ? materialById(id) : undefined;
  const draft = {
    name: m?.name ?? '',
    genre: m?.genre ?? '',
    img: m?.img,
    color: m ? materialColor(m.id) : undefined,
    unit: unitFor(m?.id ?? null).id,
    pinned: !!m?.pinned,
    auto: false, // 色を画像から自動で決めた
  };

  root.innerHTML = `
    <form class="sns" novalidate>
      <div class="sns-head">
        <button type="button" class="sns-back" data-back aria-label="${back ? '戻る' : '閉じる'}">${back ? '‹' : '×'}</button>
        <div class="sns-head-title">${m ? '教材を編集' : '教材を追加'}</div>
        <span class="sns-head-side"></span>
      </div>
      <div class="medit-top">
        <button type="button" class="medit-thumb" data-image aria-label="画像を選ぶ"></button>
        <div class="medit-image-btns">
          <button type="button" class="btn dark small" data-image>画像を選ぶ</button>
          <button type="button" class="btn ghost small" data-noimage>画像をやめる</button>
        </div>
      </div>
      <input type="file" accept="image/*" hidden>
      <label class="field"><span class="field-label">名前</span>
        <input class="input" name="name" autocomplete="off" placeholder="例: リードα、名門の森" maxlength="40"></label>
      <div class="field"><span class="field-label">ジャンル（この端末の中での分け方）</span><div class="chip-row" data-genres></div></div>
      <div class="field"><span class="field-label">数え方（next を押すたびに1つ進む）</span><div class="chip-row" data-units></div><span class="field-note" data-unit-note></span></div>
      <div class="field"><span class="field-label" data-color-label>色</span><div class="mcolors" data-colors></div></div>
      <button type="button" class="sns-card sns-row" role="switch" data-pin-switch aria-checked="${draft.pinned}"><span class="sns-row-main">ピン留め（教材のページのいちばん上に出す）</span><span class="switch" aria-hidden="true"></span></button>
      ${m ? `<button type="button" class="sns-card sns-row" data-next><span class="sns-row-main">次の番号</span><span class="sns-row-end">${nth(nextLapNumber(m.id), unitFor(m.id))}から<span class="chevron">›</span></span></button>` : ''}
      <button type="submit" class="btn primary">${m ? '保存' : '追加'}</button>
      ${m ? '<button type="button" class="btn ghost" data-delete style="color:var(--red)">この教材を削除</button><p class="sns-lead">削除しても、これまでの記録は消えず、統計にも残ります</p>' : ''}
    </form>`;

  const form = $<HTMLFormElement>('form', root);
  const name = $<HTMLInputElement>('[name="name"]', root);
  const file = $<HTMLInputElement>('input[type="file"]', root);
  name.value = draft.name;

  const render = () => {
    draft.name = name.value;
    const color = draft.color ?? MATERIAL_COLORS[0];
    $('.medit-thumb', root).innerHTML = thumbHtml({ name: draft.name || '？', img: draft.img, color }, 88);
    $<HTMLButtonElement>('[data-noimage]', root).hidden = !draft.img;
    root.querySelectorAll<HTMLElement>('.medit-image-btns [data-image]').forEach((b) => (b.textContent = draft.img ? '画像を変える' : '画像を選ぶ'));
    setText($('[data-color-label]', root), draft.auto ? '色（画像から自動で選びました）' : '色');
    $('[data-units]', root).innerHTML = UNITS.map(
      (x) => `<button type="button" class="chip" data-unit="${esc(x.id)}" aria-pressed="${x.id === draft.unit}">${esc(x.name)}</button>`,
    ).join('');
    setText($('[data-unit-note]', root), `例：${unitById(draft.unit).example}`);
    $('[data-colors]', root).innerHTML = MATERIAL_COLORS.map(
      (c) => `<button type="button" class="sheet-color" style="background:${c}" data-color="${c}" aria-pressed="${c === draft.color}" aria-label="色"></button>`,
    ).join('');
    const genres = [...new Set([...materialGenres(), ...(draft.genre ? [draft.genre] : [])])];
    $('[data-genres]', root).innerHTML = [
      `<button type="button" class="chip" data-genre="" aria-pressed="${!draft.genre}">なし</button>`,
      ...genres.map((g) => `<button type="button" class="chip" data-genre="${esc(g)}" aria-pressed="${g === draft.genre}">${esc(g)}</button>`),
      '<button type="button" class="chip" data-genre-new>＋ 新しいジャンル</button>',
    ].join('');
  };

  name.oninput = () => {
    draft.name = name.value;
    if (!draft.img) $('.medit-thumb', root).innerHTML = thumbHtml({ name: draft.name || '？', color: draft.color ?? MATERIAL_COLORS[0] }, 88);
  };
  root.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const colorBtn = t.closest<HTMLElement>('[data-color]');
    const genreBtn = t.closest<HTMLElement>('[data-genre]');
    const unitBtn = t.closest<HTMLElement>('[data-unit]');
    if (unitBtn) {
      draft.unit = unitBtn.dataset.unit ?? DEFAULT_UNIT.id;
      render();
    } else if (colorBtn) {
      draft.color = colorBtn.dataset.color;
      draft.auto = false;
      render();
    } else if (genreBtn) {
      draft.genre = genreBtn.dataset.genre ?? '';
      render();
    } else if (t.closest('[data-genre-new]')) {
      const g = await pickText('新しいジャンル', '', '例: 数学、英語、物理');
      if (g) draft.genre = g.slice(0, 20);
      render();
    } else if (t.closest('[data-image]')) {
      file.click();
    } else if (t.closest('[data-noimage]')) {
      draft.img = undefined;
      draft.auto = false;
      render();
    }
  });
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      const url = await cropImage(f, { size: 96, maxLength: 12000 });
      if (!url) return;
      draft.img = url;
      draft.color = colorFromPixels(await samplePixels(url), MATERIAL_COLORS, GRAY);
      draft.auto = true;
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : '画像を読み込めませんでした');
    }
  };
  $('[data-pin-switch]', root).onclick = () => {
    draft.pinned = !draft.pinned;
    $('[data-pin-switch]', root).setAttribute('aria-checked', String(draft.pinned));
  };
  root.querySelector<HTMLElement>('[data-next]')?.addEventListener('click', async () => {
    if (!m) return;
    const u = unitById(draft.unit);
    const n = await pickInteger(`${m.name}：${u.upTo.replace('まで', 'から始める？')}`, nextLapNumber(m.id), 1, 99999, '1以上にしてください');
    if (n === null) return;
    setNextLap(n, m.id);
    notifyChange();
    $('[data-next] .sns-row-end', root).innerHTML = `${esc(nth(n, u))}から<span class="chevron">›</span>`;
  });
  root.querySelector<HTMLElement>('[data-delete]')?.addEventListener('click', () => {
    if (!m || !confirm(`「${m.name}」を削除しますか？\nこれまでの記録は消えず、統計にも残ります。`)) return;
    archiveMaterial(m.id);
    notifyChange();
    if (back) listView(root, back);
    else closeHost();
  });
  $('[data-back]', root).onclick = () => (back ? listView(root, back) : closeHost());

  form.onsubmit = (e) => {
    e.preventDefault();
    const n = name.value.trim();
    if (!n) return toast('名前を入れてください');
    if (activeMaterials().some((x) => x.name === n && x.id !== m?.id)) return toast('同じ名前の教材があります');
    const patch = {
      name: n,
      genre: draft.genre || undefined,
      img: draft.img,
      unit: draft.unit === DEFAULT_UNIT.id ? undefined : draft.unit,
      pinned: draft.pinned,
      ...(draft.color ? { color: draft.color } : {}),
    };
    if (m) {
      updateMaterial(m.id, patch);
    } else {
      const first = activeMaterials().length === 0;
      const made = addMaterial(n, patch);
      // 最初の教材なら、これまでの記録（教材なし）を引き継げるようにする
      if (
        first &&
        untaggedLapSessions() > 0 &&
        confirm(`これまでの記録（教材なし）を「${n}」の記録にしますか？\n前回の番号の続きから始められます。`)
      ) {
        assignUntagged(made.id);
      }
      // 選ぶために開いていたなら、作った教材を選ぶ
      if (back === 'select') {
        saveSettings({ materialId: made.id });
        notifyChange();
        return closeHost();
      }
      if (back === 'pick') {
        const p = picking;
        picking = null;
        notifyChange();
        closeHost();
        return p?.done(made.id);
      }
    }
    notifyChange();
    if (back) listView(root, back);
    else closeHost();
  };
  render();
}

/** 今の教材を出すチップ。タップで教材のページを開く */
export function createMaterialChip(): { el: HTMLElement; refresh: () => void } {
  const el = html(`
    <button type="button" class="pick-chip material-chip">
      <span class="chip-thumb"></span>
      <span class="pick-text"><span class="pick-label">教材</span><span class="pick-value"></span></span>
      <span class="chevron" aria-hidden="true">›</span>
    </button>`);
  const refresh = () => {
    const id = currentMaterialId();
    setText($('.pick-value', el), materialName(id));
    $('.chip-thumb', el).innerHTML = id ? materialThumb(id, 26) : '';
    el.classList.toggle('on', id !== null);
  };
  el.onclick = () => openMaterials('select');
  document.addEventListener(MATERIAL_CHANGE, refresh);
  refresh();
  return { el, refresh };
}
