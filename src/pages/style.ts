// ロッカーのジャンルのページ（ストアのタブで左にスワイプしたロッカーから開く）。テーマ・模様・タグの一覧。
// まだ持っていないものは灰色で鍵がかかる。ガチャで出るか、交換所でグミと交換すると使えるようになる。
// ウォッチフェイスは「計測画面」のページ（src/pages/runcfg.ts）にある。

import { isMyUnique, refreshUnique, uniqueOwner } from '../unique';
import {
  STARS,
  ALL_ITEMS,
  GACHA_ITEMS,
  KAKERA_UR_PRICE,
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
  isUniqueItem,
  type TagItem,
} from '../styles';
import { fxOf } from '../ui/bgfx';
import { api } from '../cloud/api';
import { balance, fmtGumi, kakera } from '../gumi';
import { exchange, exchangeKakera } from '../shop';
import { TAGS, TAG_MAX, askTagText, joinTags, shownTags, splitTag, tagById, tagHtml, tagParts } from '../tags';
import { ACHIEVEMENTS } from '../achievements';
import { GRANTS_CHANGE } from '../grants';
import { $, esc } from '../ui/dom';
import { pickList } from '../ui/sheet';
import { toast } from '../ui/toast';
import { LOCK, coinHtml, paintPatterns, previewHtml, rarityTag, starsOf } from './styleparts';
import { openNameStyle } from './namestyle';
import { limitedBanner } from './limited';
import { openLocker } from './store';
import { md } from '../seasons';

/** 一覧の絞り込み */
let filter: 'all' | 'owned' | 'locked' = 'all';

/** レア度の高い順に並べる（同じレア度は元の順） */
const RANK: Record<string, number> = STARS;
const byRarity = <T extends { rarity: string }>(list: T[]): T[] => [...list].sort((a, b) => RANK[b.rarity] - RANK[a.rarity]);

/** ロッカーのジャンル */
export type Genre = 'theme' | 'pattern' | 'tag';
let genre: Genre = 'theme';
const GENRE_NAME: Record<Genre, string> = { theme: 'テーマ', pattern: '模様', tag: 'タグ' };

/** ロッカーからジャンルのページを開く */
export function openGenre(g: Genre): void {
  genre = g;
  document.dispatchEvent(new CustomEvent('view:show', { detail: 'style' }));
}

function tileHtml(item: StyleItem, selected: boolean): string {
  const owned = isOwned(item.id);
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
      ${
        isUniqueItem(item)
          ? `<span class="style-price one-owner">${uniqueLabel(item)}</span>`
          : price
          ? `<span class="style-price">${fmtGumi(price)}</span>`
          : !owned && (item.rarity === 'UR' || item.rarity === 'LEGEND')
            ? `<span class="style-price"><span class="kk">◆${fmtGumi(KAKERA_UR_PRICE)}</span></span>`
            : rarityTag(item.rarity)
      }
    </button>`;
}

/** 今プロフィールで付けているタグ */
const profileTag = (): string | undefined => api.cachedProfile()?.tag;

/** ロッカーに戻る */
const back = () => {
  openLocker();
  document.dispatchEvent(new CustomEvent('view:show', { detail: 'store' }));
};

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
    const head = (title: string, note: string) => `<h2 class="group-head genre-head"><span>${title}</span><span class="head-note">${note}</span></h2>`;
    let body = '';
    if (genre === 'theme') {
      body = `${filter === 'locked' ? '' : `${head('ベースカラー', 'はじめから使える')}${grid(base, theme.id)}`}
        ${head('テーマ', ownedOf(gachaThemes))}${grid(gachaThemes, theme.id)}`;
    } else if (genre === 'pattern') {
      body = `${head('模様', ownedOf(listedPatterns().filter((x) => x.rarity !== 'BASE')))}${grid(listedPatterns(), pattern.id)}`;
    } else {
      body = `${head('タグ', `${ownedOf(TAG_ITEMS)}・3つまで付けられます`)}${tagGrid(filter, grid)}`;
    }
    const now =
      genre === 'theme' ? theme.name : genre === 'pattern' ? pattern.name : '';
    view.innerHTML = `
      <button type="button" class="view-back" aria-label="ロッカーに戻る">‹</button>
      <h1>${GENRE_NAME[genre]}</h1>
      <div class="style-top">
        <span class="style-count">${now ? `使っている：${esc(now)}` : `集めた ${owned} / ${GACHA_ITEMS.length}`}</span>
        ${coinHtml(balance())}
      </div>
      <div class="sns-seg small style-filter" role="group">
        <button type="button" data-filter="all" aria-pressed="${filter === 'all'}">すべて</button>
        <button type="button" data-filter="owned" aria-pressed="${filter === 'owned'}">持っている</button>
        <button type="button" data-filter="locked" aria-pressed="${filter === 'locked'}">まだ</button>
      </div>
      ${body}
      <p class="settings-foot">${
        genre === 'tag'
          ? 'タグはグループで名前の横に出ます。押すと付ける・外す。'
          : genre === 'theme'
            ? 'テーマはボタン・計測の円・下のメニューの色が変わります。「動く」は背景が動くテーマです。'
            : '模様は背景に出ます（計測中の画面には出しません）。'
      }まだのものは、ストアのグミガチャで出るか、グミと交換できます（数字は交換に使うグミ）</p>`;
    paintPatterns(view, theme.light);
    $('.view-back', view).onclick = back;

    view.querySelectorAll<HTMLElement>('.style-tile[data-tag]').forEach((b) => {
      b.onclick = () => void setTag(b.dataset.tag!).then(render);
    });
    view.querySelectorAll<HTMLElement>('.style-tile[data-achtag]').forEach((b) => {
      b.onclick = () => {
        const t = tagById(b.dataset.achtag);
        if (t?.rank) return toast('シーズンが終わったときに、勉強時間のランキング（貢献度ランキング）で5位以内だった人がもらえます');
        if (t?.tier?.startsWith('f:') || t?.tier?.startsWith('F:')) {
          return toast(t.tier.endsWith(':win') ? 'フェスで優勝した陣営の人がもらえます' : `フェスで「${t.name}」の陣営に参加するともらえます`);
        }
        if (t?.tier) {
          const [, sid, h] = t.tier.split(':');
          return toast(`みんなのイベント（${sid.toUpperCase()}）の「みんなで ${Number(h).toLocaleString('ja-JP')}時間」の報酬で手に入ります`);
        }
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
        if (item.kind === 'perk') return openNameStyle();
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
  // ガチャのタグでも、ガチャで引かずに配られたもの（K を配ったときなど）はここに出す
  const extra =
    filter === 'locked'
      ? []
      : owned.filter((t) => {
          const item = TAG_ITEMS.find((x) => x.tag === t);
          return !item || !isOwned(item.id);
        });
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
      : TAGS.filter((t) => (t.ach || t.tier || t.rank) && !owned.includes(t.id))
          .map((t) => {
            const secret = t.ach === 'secret';
            return `
        <button type="button" class="style-tile locked achtag" data-achtag="${esc(t.id)}" aria-label="${secret ? 'ひみつのタグ' : `${esc(t.name)}（${t.tier || t.rank ? 'イベント' : '実績'}で手に入る）`}">
          <span class="style-prev"><span class="tag-prev" aria-hidden="true">${secret ? '<span class="tag">？？？</span>' : tagHtml(t)}</span><span class="lock-mini">${LOCK}</span></span>
          <span class="style-name">${secret ? '？？？' : esc(t.name)}</span>
          <span class="style-ach">${t.tier?.match(/^[fF]:/) ? 'フェス' : t.tier || t.rank ? 'イベント' : '実績'}</span>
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

/** 世界で1人だけのタグの下に出すこと（持ち主・空いている） */
function uniqueLabel(item: StyleItem): string {
  const tag = (item as TagItem).tag;
  if (isOwned(item.id)) return isMyUnique(tag) ? '世界で1人：あなた' : '確認中…';
  const o = uniqueOwner(tag);
  return o ? `持ち主：${esc(o.name || 'だれか')}` : '世界で1人・空き';
}

/** まだ持っていないものを押したとき：交換できるものなら、交換するか聞く。交換したら true */
export async function offerExchange(item: StyleItem): Promise<boolean> {
  if (isUniqueItem(item)) {
    const o = uniqueOwner((item as TagItem).tag);
    toast(o ? `「${item.name}」は ${o.name || 'だれか'}さんが持っています（世界で1人だけ）` : `「${item.name}」は世界で1人だけのタグ。ガチャで最初に引いた人のものになります`);
    return false;
  }
  const price = exchangePrice(item);
  if (price === undefined) {
    if (item.limited) {
      const s = limitedBanner(item.limited);
      toast(s ? `${s.kind === 'pickup' ? 'ピックアップガチャ' : '期間限定ガチャ'}で出ます（${md(s.end)}まで）` : '期間限定でした（今は手に入りません）');
      return false;
    }
    // ★5・★6 はかけらで交換
    const kk = kakera();
    if (kk < KAKERA_UR_PRICE) {
      toast(`${starsOf(item.rarity)} の交換には かけら ◆${fmtGumi(KAKERA_UR_PRICE)} いります（今 ◆${fmtGumi(kk)}。ガチャでかぶるたびに ◆20）`);
      return false;
    }
    const j = await pickList(`「${item.name}」を交換しますか？`, [
      { label: `かけら ◆${fmtGumi(KAKERA_UR_PRICE)}で交換する`, sub: `残り ◆${fmtGumi(kk - KAKERA_UR_PRICE)}` },
    ]);
    if (j !== 0 || !exchangeKakera(item)) return false;
    toast(`「${item.name}」を手に入れました`);
    if (item.kind === 'perk') openNameStyle();
    return true;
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
    // なくなったタグ（K など）は外しておく（3つの枠をふさがないように）
    const parts = (p.tag === undefined ? shownTags(api.user()!.uid, undefined).map((d) => d.id) : tagParts(p.tag)).filter((x) => x === 'dev' || tagById(x));
    const i = parts.findIndex((x) => splitTag(x)[0] === tag);
    const def = tagById(tag);
    // 世界で1人だけのタグは、持ち主だと確かめられてから（ルールでも持ち主だけ）
    if (def?.unique && !parts.some((x) => splitTag(x)[0] === tag) && !isMyUnique(tag)) {
      void refreshUnique();
      return toast('持ち主の確認中です。少ししてからもう一度押してください');
    }
    let msg = '';
    if (i >= 0) {
      // 付けているタグを押したら外す（後ろに文字を足せるタグは、文字を変えるか聞く）
      if (def?.custom) {
        const cur = splitTag(parts[i])[1];
        const k = await pickList(tagById(parts[i])?.name ?? def.name, [{ label: def.customAt === undefined ? '後ろの文字を変える' : '〇〇の文字を変える' }, { label: 'タグを外す', danger: true }]);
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
