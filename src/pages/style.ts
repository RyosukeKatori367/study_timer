// スタイルのページ（マイページから開く）。テーマ・模様・タグの一覧。
// まだ持っていないものは灰色で鍵がかかる。ガチャで出るか、交換所でグミと交換すると使えるようになる。

import {
  ALL_ITEMS,
  GACHA_ITEMS,
  isListed,
  listedPatterns,
  TAG_ITEMS,
  THEMES,
  currentPattern,
  currentTheme,
  exchangePrice,
  isOwned,
  ownedTags,
  useStyle,
  type StyleItem,
} from '../styles';
import { FACES, faceById, facePreview, type FaceId } from '../ui/faces';
import { fxOf } from '../ui/bgfx';
import { saveSettings, settings } from '../store';
import { api } from '../cloud/api';
import { balance, fmtGumi } from '../gumi';
import { exchange } from '../shop';
import { TAGS, TAG_MAX, askTagText, joinTags, shownTags, splitTag, tagById, tagHtml, tagParts } from '../tags';
import { ACHIEVEMENTS } from '../achievements';
import { GRANTS_CHANGE } from '../grants';
import { $, esc } from '../ui/dom';
import { pickList } from '../ui/sheet';
import { toast } from '../ui/toast';
import { LOCK, coinHtml, paintPatterns, previewHtml, rarityTag } from './styleparts';
import { limitedBanner } from './limited';
import { md } from '../seasons';

/** 一覧の絞り込み */
let filter: 'all' | 'owned' | 'locked' = 'all';

/** レア度の高い順に並べる（同じレア度は元の順） */
const RANK: Record<string, number> = { BASE: 0, N: 1, R: 2, SR: 3, SSR: 4, SECRET: 5, LEGEND: 6 };
const byRarity = <T extends { rarity: string }>(list: T[]): T[] => [...list].sort((a, b) => RANK[b.rarity] - RANK[a.rarity]);

/** 種類ごとの開け閉め（端末で覚える。はじめは全部閉じる） */
type Sec = 'face' | 'base' | 'theme' | 'pattern' | 'tag';
const OPEN_KEY = 'studytimer:styleopen';
function readOpen(): Partial<Record<Sec, boolean>> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') as Partial<Record<Sec, boolean>>;
  } catch {
    return {};
  }
}
function toggleOpen(sec: Sec): void {
  const o = readOpen();
  o[sec] = !o[sec];
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify(o));
  } catch {
    /* 覚えられなくても動く */
  }
}

function tileHtml(item: StyleItem, selected: boolean): string {
  const owned = isOwned(item.id);
  // シークレットは、手に入れるまで中身も名前も隠す
  if (item.rarity === 'SECRET' && !owned) {
    return `
      <button type="button" class="style-tile locked secret" data-id="${esc(item.id)}" aria-label="シークレット（まだ持っていません）">
        <span class="style-prev"><span class="secret-prev">？</span></span>
        <span class="style-name">？？？</span>
        ${rarityTag(item.rarity)}
      </button>`;
  }
  const price = owned ? undefined : exchangePrice(item);
  return `
    <button type="button" class="style-tile${owned ? '' : ' locked'}" data-id="${esc(item.id)}" aria-pressed="${selected}"
      aria-label="${esc(item.name)}${owned ? '' : '（まだ持っていません）'}">
      <span class="style-prev">${item.limited ? '<span class="lim-badge">限定</span>' : ''}${
        item.kind === 'theme' && fxOf(item.id) ? `<span class="fx-badge" title="${esc(fxOf(item.id)!.name)}">動く</span>` : ''
      }${previewHtml(item)}${
        owned ? '' : item.kind === 'tag' ? `<span class="lock-mini">${LOCK}</span>` : `<span class="lock-badge">${LOCK}</span>`
      }${selected ? '<span class="sel-badge">✓</span>' : ''}</span>
      <span class="style-name">${esc(item.name)}</span>
      ${price ? `<span class="style-price">${fmtGumi(price)}</span>` : rarityTag(item.rarity)}
    </button>`;
}

/** 今プロフィールで付けているタグ */
const profileTag = (): string | undefined => api.cachedProfile()?.tag;

/** マイページに戻る */
const back = () => document.dispatchEvent(new CustomEvent('view:show', { detail: 'my' }));

export function initStylePage(view: HTMLElement): void {
  // 描き直しても、見ている位置はそのまま（タグを付けるたびに上に戻らないように）
  const render = () => {
    const y = view.scrollTop;
    renderInner();
    view.scrollTop = y;
  };
  const renderInner = () => {
    const theme = currentTheme();
    const pattern = currentPattern();
    const owned = GACHA_ITEMS.filter((x) => isOwned(x.id)).length;
    const shown = (x: StyleItem) => filter === 'all' || (filter === 'owned') === isOwned(x.id);
    const grid = (items: StyleItem[], sel: string | string[]) => {
      const list = byRarity(items.filter(shown));
      return list.length
        ? `<div class="style-grid">${list.map((x) => tileHtml(x, Array.isArray(sel) ? sel.includes(x.id) : x.id === sel)).join('')}</div>`
        : '<p class="sns-lead">ありません</p>';
    };
    const base = THEMES.filter((x) => x.rarity === 'BASE');
    const gachaThemes = THEMES.filter((x) => x.rarity !== 'BASE');
    const ownedOf = (items: StyleItem[]) => `${items.filter((x) => isOwned(x.id)).length}/${items.length}`;
    const open = readOpen();
    /** 開け閉めできる種類の見出しと中身 */
    const section = (sec: Sec, title: string, note: string, body: () => string) => `
      <section class="style-section${open[sec] ? ' open' : ''}">
        <button type="button" class="sec-toggle" data-sec="${sec}" aria-expanded="${!!open[sec]}">
          <span class="sec-title">${title}</span><span class="head-note">${note}</span><span class="sec-chev" aria-hidden="true">›</span>
        </button>
        ${open[sec] ? body() : ''}
      </section>`;
    view.innerHTML = `
      <button type="button" class="view-back" aria-label="マイページに戻る">‹</button>
      <h1>スタイル</h1>
      <div class="style-top">
        <span class="style-count">集めた ${owned} / ${GACHA_ITEMS.length}</span>
        ${coinHtml(balance())}
      </div>
      <div class="sns-seg small style-filter" role="group">
        <button type="button" data-filter="all" aria-pressed="${filter === 'all'}">すべて</button>
        <button type="button" data-filter="owned" aria-pressed="${filter === 'owned'}">持っている</button>
        <button type="button" data-filter="locked" aria-pressed="${filter === 'locked'}">まだ</button>
      </div>
      ${
        filter === 'locked'
          ? ''
          : section(
              'face',
              'ウォッチフェイス',
              `${faceById(settings.face).name}・全部使える`,
              () => `<div class="style-grid">${FACES.map(
                (f) => `
          <button type="button" class="style-tile" data-face="${f.id}" aria-pressed="${f.id === faceById(settings.face).id}" aria-label="${esc(f.name)}">
            <span class="style-prev" data-faceprev="${f.id}">${f.id === faceById(settings.face).id ? '<span class="sel-badge">✓</span>' : ''}</span>
            <span class="style-name">${esc(f.name)}</span>
            <span class="style-ach face-note">${esc(f.note)}</span>
          </button>`,
              ).join('')}</div>`,
            )
      }
      ${section('base', 'ベースカラー', 'はじめから使える', () => grid(base, theme.id))}
      ${section('theme', 'テーマ', `${theme.rarity === 'BASE' ? '' : `${esc(theme.name)}・`}${ownedOf(gachaThemes)}`, () => grid(gachaThemes, theme.id))}
      ${section('pattern', '模様', `${pattern.rarity === 'BASE' ? '' : `${esc(pattern.name)}・`}${ownedOf(listedPatterns().filter((x) => x.rarity !== 'BASE'))}`, () =>
        grid(listedPatterns(), pattern.id),
      )}
      ${section('tag', 'タグ', `${ownedOf(TAG_ITEMS)}・名前の横に出ます`, () => tagGrid(filter, grid))}
      <p class="settings-foot">まだのものは、ショップのグミガチャで出るか、グミと交換できます（数字は交換に使うグミ）。テーマはボタン・計測の円・下のメニューの色が、模様は背景が変わります（計測中の画面には出しません）</p>`;
    paintPatterns(view, theme.light);
    view.querySelectorAll<HTMLElement>('[data-faceprev]').forEach((el) => el.prepend(facePreview(el.dataset.faceprev as FaceId)));
    view.querySelectorAll<HTMLElement>('.style-tile[data-face]').forEach((b) => {
      b.onclick = () => {
        const f = faceById(b.dataset.face);
        saveSettings({ face: f.id });
        toast(`計測中の時計を「${f.name}」にしました`);
        render();
      };
    });
    $('.view-back', view).onclick = back;
    view.querySelectorAll<HTMLElement>('[data-sec]').forEach((b) => {
      b.onclick = () => {
        toggleOpen(b.dataset.sec as Sec);
        render();
      };
    });

    view.querySelectorAll<HTMLElement>('.style-tile[data-tag]').forEach((b) => {
      b.onclick = () => void setTag(b.dataset.tag!).then(render);
    });
    view.querySelectorAll<HTMLElement>('.style-tile[data-achtag]').forEach((b) => {
      b.onclick = () => {
        const t = tagById(b.dataset.achtag);
        const a = ACHIEVEMENTS.find((x) => x.id === t?.ach);
        if (!t || !a) return;
        toast(a.hidden ? 'ひみつの実績を達成すると手に入ります' : `実績「${a.title}」（${a.desc}）で手に入ります`);
      };
    });
    view.querySelectorAll<HTMLElement>('.style-tile[data-id]').forEach((b) => {
      b.onclick = () => {
        const item = ALL_ITEMS.find((x) => x.id === b.dataset.id)!;
        if (!isOwned(item.id)) return void offerExchange(item).then((ok) => ok && render());
        if (item.kind === 'tag') return void setTag(item.tag).then(render);
        useStyle(item);
        render();
      };
    });
    view.querySelectorAll<HTMLElement>('[data-filter]').forEach((b) => {
      b.onclick = () => {
        filter = b.dataset.filter as typeof filter;
        render();
      };
    });
  };
  document.addEventListener('style:show', render);
  document.addEventListener(GRANTS_CHANGE, render);
  render();
}

/** タグの一覧：開発者タグ・配られたタグ（古参など）と、ガチャのタグ */
function tagGrid(filter: 'all' | 'owned' | 'locked', grid: (items: StyleItem[], sel: string | string[]) => string): string {
  const uid = api.user()?.uid;
  // 付けているタグ（3つまで）
  const wearing = uid ? shownTags(uid, profileTag()).map((d) => d.id) : [];
  const owned = ownedTags(uid);
  const extra = filter === 'locked' ? [] : owned.filter((t) => !TAG_ITEMS.some((x) => x.tag === t));
  const tiles = extra
    .map((t) => {
      const def = tagById(t);
      if (!def) return '';
      return `
        <button type="button" class="style-tile" data-tag="${esc(t)}" aria-pressed="${wearing.includes(t)}" aria-label="${esc(def.name)}">
          <span class="style-prev"><span class="tag-prev" aria-hidden="true">${tagHtml(def)}</span>${wearing.includes(t) ? '<span class="sel-badge">✓</span>' : ''}</span>
          <span class="style-name">${esc(def.name)}</span>
        </button>`;
    })
    .join('');
  // まだの実績のタグ（鍵つき。押すと、どの実績で手に入るか出す。ひみつの実績のタグは隠す）
  const locked =
    filter === 'owned'
      ? ''
      : TAGS.filter((t) => t.ach && !owned.includes(t.id))
          .map((t) => {
            const secret = t.ach === 'secret';
            return `
        <button type="button" class="style-tile locked achtag" data-achtag="${esc(t.id)}" aria-label="${secret ? 'ひみつのタグ' : `${esc(t.name)}（実績で手に入る）`}">
          <span class="style-prev"><span class="tag-prev" aria-hidden="true">${secret ? '<span class="tag">？？？</span>' : tagHtml(t)}</span><span class="lock-mini">${LOCK}</span></span>
          <span class="style-name">${secret ? '？？？' : esc(t.name)}</span>
          <span class="style-ach">実績</span>
        </button>`;
          })
          .join('');
  const gacha = grid(
    TAG_ITEMS.filter(isListed),
    TAG_ITEMS.filter((x) => wearing.includes(x.tag)).map((x) => x.id),
  );
  if (!tiles && !locked) return gacha;
  if (!gacha.includes('class="style-grid"')) return `<div class="style-grid">${tiles}${locked}</div>`;
  // 持っているほかのタグはガチャのタグの一覧（style-grid）の頭に、まだの実績のタグは最後に足す
  const out = gacha.replace('<div class="style-grid">', `<div class="style-grid">${tiles}`);
  const end = out.lastIndexOf('</div>');
  return `${out.slice(0, end)}${locked}${out.slice(end)}`;
}

/** まだ持っていないものを押したとき：交換できるものなら、交換するか聞く。交換したら true */
export async function offerExchange(item: StyleItem): Promise<boolean> {
  const price = exchangePrice(item);
  if (price === undefined) {
    if (item.limited) {
      const s = limitedBanner(item.limited);
      toast(s ? `${s.kind === 'pickup' ? 'ピックアップガチャ' : '期間限定ガチャ'}で出ます（${md(s.end)}まで）` : '期間限定でした（今は手に入りません）');
      return false;
    }
    toast(item.rarity === 'SECRET' ? 'シークレット。グミガチャでだけ出ます' : '豪運はグミガチャでだけ出ます（0.05%）');
    return false;
  }
  const have = balance();
  if (have < price) {
    toast(`交換には ${fmtGumi(price)}グミ いります（今 ${fmtGumi(have)}グミ）`);
    return false;
  }
  const i = await pickList(`「${item.name}」を交換しますか？`, [
    { label: `${fmtGumi(price)}グミで交換する`, sub: `残り ${fmtGumi(have - price)}グミ` },
  ]);
  if (i !== 0 || !exchange(item)) return false;
  toast(`「${item.name}」を手に入れました`);
  if (item.kind !== 'tag') useStyle(item);
  return true;
}

/** プロフィールのタグを付ける（ログインしていないときは、付け方を伝える） */
export async function setTag(tag: string): Promise<void> {
  if (!api.user()) return toast('ログインすると、グループで名前の横に出せます');
  try {
    const p = api.cachedProfile() ?? (await api.getProfile());
    if (!p) return toast('先にプロフィールを作ってください');
    // 今付けているタグ（決めていない開発者は、開発者タグを付けていることにする）
    const parts = p.tag === undefined ? shownTags(api.user()!.uid, undefined).map((d) => d.id) : tagParts(p.tag);
    const i = parts.findIndex((x) => splitTag(x)[0] === tag);
    const def = tagById(tag);
    let msg = '';
    if (i >= 0) {
      // 付けているタグを押したら外す（後ろに文字を足せるタグは、文字を変えるか聞く）
      if (def?.custom) {
        const cur = splitTag(parts[i])[1];
        const k = await pickList(def.name + cur, [{ label: '後ろの文字を変える' }, { label: 'タグを外す', danger: true }]);
        if (k === null) return;
        if (k === 0) {
          const v = await askTagText(tag, cur);
          if (v === null) return;
          parts[i] = v;
          msg = `「${tagById(v)?.name}」に変えました`;
        } else parts.splice(i, 1);
      } else parts.splice(i, 1);
      if (!msg) msg = `「${def?.name ?? 'タグ'}」を外しました`;
    } else {
      if (parts.length >= TAG_MAX) return toast(`タグは${TAG_MAX}つまでです。付けているタグを押して外してから付けてください`);
      const v = def?.custom ? await askTagText(tag, '') : tag;
      if (v === null) return;
      parts.push(v);
      msg = `「${tagById(v)?.name}」を付けました（${parts.length}/${TAG_MAX}）`;
    }
    await api.saveProfile({ name: p.name, bio: p.bio, icon: p.icon, tag: joinTags(parts) });
    toast(msg);
    document.dispatchEvent(new CustomEvent('style:show')); // 一覧の「付けている」を直す
  } catch {
    toast('付けられませんでした。オフラインかもしれません');
  }
}
