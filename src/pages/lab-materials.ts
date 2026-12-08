// ラボ：教材の選び方・管理の別の案（2026-12-08、ユーザーの希望）。アプリにはまだ入れていない。
// - 本棚：本棚を真横から見た2次元の壁。ドラッグで縦横に動かす・本をタップすると、その本の横に小さなメニュー
// - タイル：種類のチップで絞り込む、3列のタイル（いちばん詰まる）
// - フォルダ：種類ごとのフォルダ。押すとその場で開く（スマホのホーム画面のフォルダのように）
// この端末の教材を使う（少ないときは見本）。ここで選んでも、アプリには反映されない。

import { materialColor } from '../colors';
import { activeMaterials, currentMaterialId, nextLapNumber } from '../store';
import { nth, unitFor } from '../units';
import { esc, html } from '../ui/dom';
import { recentMaterials } from './material';

interface Book {
  id: string;
  name: string;
  color: string;
  img?: string;
  genre: string;
  next: string;
}

interface Shelf {
  list: Book[];
  sample: boolean;
  current: string | null;
  recent: string[];
}

const SAMPLE: Record<string, string[]> = {
  数学: ['青チャート IA', '青チャート IIB', 'フォーカスゴールド', '東進 数学 ハイレベル', '大学への数学', '1対1対応 III', 'プラチカ', '新数学スタンダード演習', '数学 III 微積', '確率 標準問題', '整数 問題集', '東京科学大 数学 過去問'],
  英語: ['ターゲット1900', 'ネクステ', '英語長文ハイパー', 'ポレポレ', '速読英単語', '英文解釈の技術', 'リスニング 問題集', '和文英訳'],
  物理: ['物理のエッセンス', '名問の森', '重要問題集 物理', '難問題の系統'],
  化学: ['セミナー化学', '重要問題集 化学', '化学の新演習', '有機化学 演習'],
  国語: ['現代文 読解', '古文単語315', '漢文 句形'],
  '': ['過去問 東京科学大', '模試の復習', '共通テスト 予想'],
};
const COLORS = ['#ff8b6a', '#6ab7ff', '#b18bff', '#4cd08a', '#f2c94c', '#ff5a8a', '#5fe3d0', '#ffa94d', '#4f7cff', '#b6e35a'];

/** この端末の教材（6つより少なければ見本） */
function shelfData(): Shelf {
  const real = activeMaterials();
  if (real.length >= 6) {
    return {
      list: real.map((m) => ({ id: m.id, name: m.name, color: materialColor(m.id), img: m.img, genre: m.genre ?? '', next: `次は${nth(nextLapNumber(m.id), unitFor(m.id))}` })),
      sample: false,
      current: currentMaterialId(),
      recent: recentMaterials(4).map((m) => m.id),
    };
  }
  const list: Book[] = [];
  let i = 0;
  for (const [g, names] of Object.entries(SAMPLE))
    for (const n of names) {
      list.push({ id: `s${i}`, name: n, color: COLORS[i % COLORS.length], genre: g, next: `次は${(i * 7) % 23 + 1}問目` });
      i++;
    }
  return { list, sample: true, current: 's3', recent: ['s3', 's13', 's0', 's21'] };
}

/** 種類ごと（ジャンルなしは最後） */
function groups(list: Book[]): [string, Book[]][] {
  const names: string[] = [];
  for (const b of list) if (b.genre && !names.includes(b.genre)) names.push(b.genre);
  const out: [string, Book[]][] = names.map((g) => [g, list.filter((b) => b.genre === g)]);
  const none = list.filter((b) => !b.genre);
  if (none.length) out.push(['ジャンルなし', none]);
  return out;
}

/** 名前から決まる数（本の幅・高さを毎回同じにする） */
const hash = (s: string): number => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

function thumb(b: Book, size: number): string {
  if (b.img) return `<span class="mthumb" style="--s:${size}px" aria-hidden="true"><img src="${esc(b.img)}" alt="" draggable="false"></span>`;
  return `<span class="mthumb" style="--s:${size}px;background:${esc(b.color)}" aria-hidden="true"><span>${esc([...b.name.trim()][0] ?? '?')}</span></span>`;
}

// ---- 共通：全画面の入れ物と、ひとこと ----

function overlay(cls: string, title: string, note: string, body: string): HTMLElement {
  document.getElementById('labm')?.remove();
  const root = html(`
    <div id="labm" class="labm ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="labm-head">
        <button type="button" class="sns-back" data-labm-close aria-label="閉じる">×</button>
        <div class="labm-title">${esc(title)}<small>${esc(note)}</small></div>
        <span class="sns-head-side"></span>
      </div>
      ${body}
    </div>`);
  document.body.append(root);
  root.querySelector<HTMLElement>('[data-labm-close]')!.onclick = () => root.remove();
  return root;
}

function flash(root: HTMLElement, text: string): void {
  root.querySelector('.labm-flash')?.remove();
  const el = html(`<div class="labm-flash">${esc(text)}</div>`);
  root.append(el);
  window.setTimeout(() => el.remove(), 1800);
}

const NOTE = (d: Shelf) => (d.sample ? '見本の教材です（この端末の教材が6つより少ないので）' : 'この端末の教材です。ここで選んでもアプリは変わりません');

// ---- 案1：本棚 ----

const CASE_W = 292; // 本棚1つの中の幅（本はここで折り返して、次の段へ）

/** 本の厚さ・高さ（毎回同じ） */
function bookSize(b: Book): { w: number; h: number; tilt: boolean } {
  const h = hash(b.id + b.name);
  const n = [...b.name.replace(/\s+/g, '')].length;
  // 名前が長いほど高く・少し厚く（背表紙に名前が入るように。段の中は 150px まで）
  return { w: Math.round(26 + Math.min(n, 12) * 1.1 + (h % 8)), h: Math.min(150, 104 + Math.min(n, 10) * 4 + (h % 9)), tilt: h % 11 === 0 };
}

function openShelf(): void {
  const d = shelfData();
  const gs = groups(d.list);
  // 種類ごとに本棚を1つ。本棚は2列に並べて、上下左右に広がる壁にする
  const cols = gs.length >= 3 ? 2 : 1;
  const cases = gs
    .map(([g, list]) => {
      const rows: Book[][] = [];
      let row: Book[] = [];
      let used = 0;
      for (const b of list) {
        const w = bookSize(b).w + 3;
        if (row.length && used + w > CASE_W) {
          rows.push(row);
          row = [];
          used = 0;
        }
        row.push(b);
        used += w;
      }
      if (row.length) rows.push(row);
      const shelf = (r: Book[]) =>
        `<div class="shelf"><div class="shelf-books">${r
          .map((b) => {
            const z = bookSize(b);
            return `<button type="button" class="book${b.id === d.current ? ' cur' : ''}${z.tilt ? ' tilt' : ''}" data-book="${esc(b.id)}" style="--c:${esc(b.color)};--bw:${z.w}px;--bh:${z.h}px" aria-label="${esc(b.name)}">
            ${b.img ? `<span class="book-img" style="background-image:url('${esc(b.img)}')"></span>` : '<span class="book-band"></span>'}
            <span class="book-title">${esc(b.name.replace(/\s+/g, ''))}</span>
            <span class="book-band low"></span>
          </button>`;
          })
          .join('')}</div></div>`;
      return `<div class="bcase" style="--cw:${CASE_W}px"><div class="bcase-sign"><b>${esc(g)}</b><small>${list.length}冊</small></div>${rows.map(shelf).join('')}</div>`;
    })
    .join('');
  const root = overlay(
    'labm-shelf',
    '本棚',
    NOTE(d),
    `<div class="shelf-view"><div class="shelf-world"><div class="bcases" style="grid-template-columns:repeat(${cols}, auto)">${cases}</div><div class="shelf-menu" hidden></div></div></div>
     <p class="shelf-hint">ドラッグで上下左右に動かす・本をタップ</p>`,
  );
  const view = root.querySelector<HTMLElement>('.shelf-view')!;
  const world = root.querySelector<HTMLElement>('.shelf-world')!;
  const menu = root.querySelector<HTMLElement>('.shelf-menu')!;

  // ---- 動かす（指についてくる・離すと少し滑る・はみ出したら戻る） ----
  let x = 0;
  let y = 0;
  let raf = 0;
  const limits = () => ({
    minX: Math.min(0, view.clientWidth - world.offsetWidth),
    minY: Math.min(0, view.clientHeight - world.offsetHeight),
  });
  const paint = () => (world.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`);
  const rubber = (v: number, min: number) => (v > 0 ? v * 0.35 : v < min ? min + (v - min) * 0.35 : v);
  /** そこまでなめらかに動かす */
  const glide = (tx: number, ty: number) => {
    cancelAnimationFrame(raf);
    const step = () => {
      x += (tx - x) * 0.2;
      y += (ty - y) * 0.2;
      if (Math.abs(tx - x) < 0.5 && Math.abs(ty - y) < 0.5) {
        x = tx;
        y = ty;
        return paint();
      }
      paint();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  const settle = () => {
    const { minX, minY } = limits();
    glide(Math.min(0, Math.max(minX, x)), Math.min(0, Math.max(minY, y)));
  };

  let down: { px: number; py: number; ox: number; oy: number; target: EventTarget | null } | null = null;
  let moved = false;
  let samples: { t: number; x: number; y: number }[] = [];
  view.addEventListener('pointerdown', (e) => {
    if ((e.target as Element).closest('.shelf-menu')) return;
    cancelAnimationFrame(raf);
    down = { px: e.clientX, py: e.clientY, ox: x, oy: y, target: e.target };
    moved = false;
    samples = [{ t: performance.now(), x: e.clientX, y: e.clientY }];
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - down.px;
    const dy = e.clientY - down.py;
    if (!moved && Math.hypot(dx, dy) < 8) return;
    moved = true;
    const { minX, minY } = limits();
    x = rubber(down.ox + dx, minX);
    y = rubber(down.oy + dy, minY);
    paint();
    samples.push({ t: performance.now(), x: e.clientX, y: e.clientY });
    if (samples.length > 5) samples.shift();
  });
  const up = () => {
    if (!down) return;
    const target = down.target as Element | null;
    down = null;
    if (!moved) return tap(target);
    // 離したときの速さで少し滑る
    const a = samples[0];
    const b = samples[samples.length - 1];
    const dt = Math.max(1, b.t - a.t);
    let vx = (b.x - a.x) / dt;
    let vy = (b.y - a.y) / dt;
    if (performance.now() - b.t > 80) vx = vy = 0;
    let last = performance.now();
    const step = (now: number) => {
      const t = now - last;
      last = now;
      const { minX, minY } = limits();
      x += vx * t;
      y += vy * t;
      const k = Math.pow(0.94, t / 16);
      vx *= k;
      vy *= k;
      // はみ出したら強く止める
      if (x > 0 || x < minX) vx *= 0.6;
      if (y > 0 || y < minY) vy *= 0.6;
      paint();
      if (Math.hypot(vx, vy) > 0.02) raf = requestAnimationFrame(step);
      else settle();
    };
    raf = requestAnimationFrame(step);
  };
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', up);

  // ---- タップ：本を少し引き出して、横に小さなメニュー ----
  const close = () => {
    world.querySelector('.book.out')?.classList.remove('out');
    menu.hidden = true;
  };
  const tap = (t: Element | null) => {
    const el = t?.closest<HTMLElement>('.book');
    if (!el) return close();
    if (el.classList.contains('out')) return close();
    close();
    const b = d.list.find((x) => x.id === el.dataset.book);
    if (!b) return;
    el.classList.add('out');
    menu.innerHTML = `
      <div class="shelf-menu-head">${thumb(b, 30)}<span><b>${esc(b.name)}</b><small>${esc(b.next)}</small></span></div>
      <button type="button" class="shelf-menu-btn primary" data-act="pick">${b.id === d.current ? '選んでいます' : 'これにする'}</button>
      <button type="button" class="shelf-menu-btn" data-act="edit">編集</button>
      <button type="button" class="shelf-menu-btn" data-act="lap">次の番号を変える</button>`;
    menu.hidden = false;
    // 本の右に出す。右に入らなければ左
    const wr = world.getBoundingClientRect();
    const br = el.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const right = br.right + 10 + mw <= view.getBoundingClientRect().right;
    const left = right ? br.right - wr.left + 10 : br.left - wr.left - mw - 10;
    const top = Math.max(8, br.top - wr.top - 6);
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${top}px`;
    menu.classList.toggle('to-left', !right);
    // メニューが画面の外なら、見えるところまで動かす
    const vr = view.getBoundingClientRect();
    const mr = menu.getBoundingClientRect();
    let tx = x;
    let ty = y;
    if (mr.right > vr.right - 8) tx -= mr.right - vr.right + 8;
    if (mr.left < vr.left + 8) tx += vr.left + 8 - mr.left;
    if (mr.bottom > vr.bottom - 8) ty -= mr.bottom - vr.bottom + 8;
    if (mr.top < vr.top + 8) ty += vr.top + 8 - mr.top;
    const { minX, minY } = limits();
    if (tx !== x || ty !== y) glide(Math.min(0, Math.max(minX, tx)), Math.min(0, Math.max(minY, ty)));
    menu.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
      btn.onclick = () => {
        const act = btn.dataset.act;
        if (act === 'pick') {
          d.current = b.id;
          world.querySelector('.book.cur')?.classList.remove('cur');
          el.classList.add('cur');
          flash(root, `「${b.name}」にしました（ラボなので、アプリは変わりません）`);
        } else flash(root, act === 'edit' ? `「${b.name}」の編集を開きます（ラボなので開きません）` : '次の番号を変えるシートを開きます（ラボなので開きません）');
        close();
      };
    });
  };

  // はじめは、今の教材が見えるところ
  const cur = world.querySelector<HTMLElement>('.book.cur');
  if (cur) {
    const wr = world.getBoundingClientRect();
    const br = cur.getBoundingClientRect();
    const { minX, minY } = limits();
    x = Math.min(0, Math.max(minX, view.clientWidth / 2 - (br.left - wr.left) - br.width / 2));
    y = Math.min(0, Math.max(minY, view.clientHeight / 2 - (br.top - wr.top) - br.height / 2));
  }
  paint();
}

// ---- 案2：タイル（種類のチップで絞る） ----

function openTiles(): void {
  const d = shelfData();
  const gs = groups(d.list);
  let filter = d.recent.length ? 'recent' : 'all';
  const chips = () =>
    [['recent', '最近'], ['all', 'すべて'], ...gs.map(([g]) => [g, g])]
      .filter(([k]) => k !== 'recent' || d.recent.length)
      .map(([k, n]) => `<button type="button" class="chip" data-f="${esc(k)}" aria-pressed="${k === filter}">${esc(n)}</button>`)
      .join('');
  const shown = () =>
    filter === 'recent'
      ? d.recent.map((id) => d.list.find((b) => b.id === id)).filter((b): b is Book => !!b)
      : filter === 'all'
        ? d.list
        : (gs.find(([g]) => g === filter)?.[1] ?? []);
  const grid = () =>
    shown()
      .map(
        (b) => `<button type="button" class="tile${b.id === d.current ? ' cur' : ''}" data-tile="${esc(b.id)}">
          ${thumb(b, 52)}<span class="tile-name">${esc(b.name)}</span><span class="tile-sub">${esc(b.next)}</span>
        </button>`,
      )
      .join('') + '<button type="button" class="tile add" data-add><span class="tile-plus">＋</span><span class="tile-name">追加</span></button>';
  const root = overlay(
    'labm-tiles',
    'タイル',
    NOTE(d),
    `<div class="tiles-chips">${chips()}</div><div class="tiles-grid">${grid()}</div><p class="shelf-hint">タップで選ぶ・長押しで編集</p>`,
  );
  const paint = () => {
    root.querySelector('.tiles-chips')!.innerHTML = chips();
    root.querySelector('.tiles-grid')!.innerHTML = grid();
  };
  root.addEventListener('click', (e) => {
    const t = e.target as Element;
    const f = t.closest<HTMLElement>('[data-f]');
    if (f) {
      filter = f.dataset.f!;
      return paint();
    }
    if (t.closest('[data-add]')) return flash(root, '教材を追加（ラボなので開きません）');
    const tile = t.closest<HTMLElement>('[data-tile]');
    if (!tile || tile.dataset.long) return void (tile && delete tile.dataset.long);
    const b = d.list.find((x) => x.id === tile.dataset.tile)!;
    d.current = b.id;
    paint();
    flash(root, `「${b.name}」にしました（ラボなので、アプリは変わりません）`);
  });
  // 長押しで編集
  let timer = 0;
  root.addEventListener('pointerdown', (e) => {
    const tile = (e.target as Element).closest<HTMLElement>('[data-tile]');
    if (!tile) return;
    timer = window.setTimeout(() => {
      tile.dataset.long = '1';
      const b = d.list.find((x) => x.id === tile.dataset.tile)!;
      flash(root, `「${b.name}」の編集を開きます（ラボなので開きません）`);
    }, 500);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointermove'] as const)
    root.addEventListener(ev, (e) => {
      if (ev !== 'pointermove' || Math.abs((e as PointerEvent).movementY) > 3) clearTimeout(timer);
    });
}

// ---- 案3：フォルダ ----

function openFolders(): void {
  const d = shelfData();
  const gs = groups(d.list);
  const folders = gs
    .map(
      ([g, list], i) => `<button type="button" class="folder${list.some((b) => b.id === d.current) ? ' has-cur' : ''}" data-folder="${i}">
        <span class="folder-box">${list
          .slice(0, 9)
          .map((b) => thumb(b, 26))
          .join('')}</span>
        <span class="folder-name">${esc(g)}</span><span class="tile-sub">${list.length}冊</span>
      </button>`,
    )
    .join('');
  const root = overlay('labm-folders', 'フォルダ', NOTE(d), `<div class="folders-grid">${folders}</div><div class="folder-pop" hidden></div><p class="shelf-hint">フォルダを押すと、その場で開きます</p>`);
  const pop = root.querySelector<HTMLElement>('.folder-pop')!;
  const openFolder = (i: number, from: HTMLElement) => {
    const [g, list] = gs[i];
    pop.innerHTML = `<div class="folder-panel"><div class="folder-panel-name">${esc(g)}</div><div class="folder-panel-grid">${list
      .map(
        (b) => `<button type="button" class="tile${b.id === d.current ? ' cur' : ''}" data-tile="${esc(b.id)}">${thumb(b, 48)}<span class="tile-name">${esc(b.name)}</span></button>`,
      )
      .join('')}</div></div>`;
    // フォルダのあったところから広がる
    const r = from.getBoundingClientRect();
    pop.style.setProperty('--ox', `${r.left + r.width / 2}px`);
    pop.style.setProperty('--oy', `${r.top + r.height / 2}px`);
    pop.hidden = false;
    pop.classList.remove('in');
    void pop.offsetWidth;
    pop.classList.add('in');
  };
  root.addEventListener('click', (e) => {
    const t = e.target as Element;
    const f = t.closest<HTMLElement>('[data-folder]');
    if (f) return openFolder(Number(f.dataset.folder), f);
    const tile = t.closest<HTMLElement>('[data-tile]');
    if (tile) {
      const b = d.list.find((x) => x.id === tile.dataset.tile)!;
      d.current = b.id;
      pop.hidden = true;
      flash(root, `「${b.name}」にしました（ラボなので、アプリは変わりません）`);
      return;
    }
    if (t === pop) pop.hidden = true;
  });
}

// ---- ラボのタブ ----

export function matLabHtml(): string {
  return `
    <p class="lab-note">教材の選び方・管理の別の案です（アプリに入っているのは「種類ごとにたたむ＋最近」）。この端末の教材を使います。6つより少ないときは見本の教材で出ます。ここで選んでも、アプリは変わりません</p>
    <div class="labm-cards">
      <button type="button" class="sns-card labm-card" data-labm="shelf">
        <b>本棚</b>
        <span>本棚を真横から見た壁。種類が1段ずつ。ドラッグで上下左右に動かして、本をタップすると少し引き出されて、横に「これにする・編集・次の番号」</span>
        <small>重さ：本は普通の部品で、動かすのは壁1枚だけ（指についてくる・離すと少し滑る）。100冊くらいなら軽いはず</small>
      </button>
      <button type="button" class="sns-card labm-card" data-labm="tiles">
        <b>タイル</b>
        <span>上の「最近・すべて・数学…」のチップで絞って、3列のタイルから選ぶ。長押しで編集。いちばんたくさん一度に見える</span>
      </button>
      <button type="button" class="sns-card labm-card" data-labm="folders">
        <b>フォルダ</b>
        <span>種類ごとのフォルダ（中の教材が小さく並ぶ）。押すとその場で開いて、タイルから選ぶ。スマホのホーム画面のフォルダと同じ動き</span>
      </button>
    </div>`;
}

export function bindMatLab(app: HTMLElement): void {
  app.querySelectorAll<HTMLElement>('[data-labm]').forEach((b) => {
    b.onclick = () => (b.dataset.labm === 'shelf' ? openShelf() : b.dataset.labm === 'tiles' ? openTiles() : openFolders());
  });
}
