// 定期テストの振り返り（統計タブの「テスト」）。2026-12-15、ユーザーの希望。
// - 一覧（統計タブの中）：テストの一覧・新しいテスト・ファイルに書き出す／読み込む
// - 振り返り表（全画面）：科目・点数・平均点・目標の表、まとめの数字、グラフ、振り返りのメモ
// - 表とグラフの表示（全画面）：表の列、グラフの並び・出す出さない・印、画像の見た目
// - 画像で書き出す（全画面）：1枚の PNG にして保存・共有
// ★ すべてこの端末の中だけ（localStorage の studytimer:exams）。アップロード・公開はしない。
//   入力するたびにすぐ保存し、開いていたテストとスクロールの位置も覚える（タスクキルしても、30分以内ならそのまま戻る）。

import {
  CHART_NAMES,
  blankSubject,
  examTitle,
  examsNewestFirst,
  exportText,
  filledSubjects,
  fmtDateLong,
  fmtDiff,
  fmtNum,
  fmtRate,
  importText,
  loadBook,
  newExam,
  parseNum,
  prevExam,
  prevSubject,
  prevTotalDiff,
  saveBook,
  subjectLabel,
  todayKey,
  totals,
  trendExams,
  type ChartId,
  type Exam,
  type ExamBook,
  type ExamSubject,
} from '../exams';
import { chartHeight, darkInk, drawChart, emptyReason, subjectColor, whiteInk, type ChartData } from '../ui/examcharts';
import { renderExamImage, summaryTiles } from './exam-image';
import { currentTheme } from '../styles';
import { esc, html } from '../ui/dom';
import { HANDLE, bindDrag } from '../ui/drag';
import { pickInteger, pickList } from '../ui/sheet';
import { toast } from '../ui/toast';

/** テストが増えた・消えた・直した（統計の一覧を描き直す） */
export const EXAMS_CHANGE = 'exams:change';
const notify = () => document.dispatchEvent(new CustomEvent(EXAMS_CHANGE));

/** アプリを閉じてから、これより早く開き直したら、開いていたテストに戻る */
const RESTORE_MS = 30 * 60 * 1000;

let book: ExamBook = loadBook();
let warned = false;

/** すぐ保存する（入力のたび。localStorage は速いので、まとめない） */
function persist(): void {
  if (saveBook(book) || warned) return;
  warned = true;
  toast('保存できませんでした（端末の空きが足りないかもしれません）');
}

const LOCK = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2.6" fill="currentColor"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>`;

const accent = (): string => currentTheme().light;

// ================= 一覧（統計タブ） =================

function itemHtml(e: Exam): string {
  const t = totals(e);
  const diff = prevTotalDiff(e, prevExam(book, e));
  const n = filledSubjects(e).length;
  return `
    <button type="button" class="sns-row ex-item" data-ex-open="${esc(e.id)}">
      <span class="sns-row-main">
        <span class="ex-item-title">${esc(examTitle(e))}</span>
        <span class="sns-row-sub">${esc(fmtDateLong(e.date))}${n ? ` · ${n}科目` : ''}</span>
      </span>
      <span class="ex-item-end">
        ${
          t.count
            ? `<span class="ex-item-score"><b>${fmtNum(t.score)}</b><small>/${fmtNum(t.max)}</small></span>
               <span class="ex-item-rate">${t.rate === null ? '' : fmtRate(t.rate)}${
                 diff === null ? '' : ` <i class="${diff > 0 ? 'pos' : diff < 0 ? 'neg' : ''}">${fmtDiff(diff)}</i>`
               }</span>`
            : '<span class="ex-item-rate">点数まだ</span>'
        }
      </span>
      <span class="chevron">›</span>
    </button>`;
}

/** 統計タブの「テスト」の中身 */
export function examsTabHtml(): string {
  const list = examsNewestFirst(book);
  return `
    <div class="ex-tab">
      <div class="ex-lock big" role="note">
        <span class="ex-lock-icon">${LOCK}</span>
        <div class="ex-lock-text">
          <b>この端末の中だけに保存</b>
          <span>点数や振り返りは<strong>アップロードされず、どこにも公開されません</strong>。グループ・ランキング・バックアップにも送りません</span>
          <span class="ex-lock-note">そのぶん、アプリを消すといっしょに消えます。機種変更のときは、下の「ファイルに書き出す」で持ち出せます</span>
        </div>
      </div>
      <button type="button" class="btn primary ex-new" data-ex-new>＋ 新しいテストの振り返り</button>
      ${
        list.length
          ? `<div class="sns-card ex-list">${list.map(itemHtml).join('')}</div>`
          : '<p class="sns-lead">定期テストの点数を科目ごとに入れると、グラフにして振り返れます。<br>入れたそばから保存されるので、途中でアプリを閉じても大丈夫です</p>'
      }
      <div class="ex-file">
        <button type="button" class="btn ghost small" data-ex-export ${list.length ? '' : 'disabled'}>ファイルに書き出す</button>
        <button type="button" class="btn ghost small" data-ex-import>ファイルから読み込む</button>
      </div>
    </div>`;
}

export function bindExamsTab(view: HTMLElement): void {
  view.querySelector<HTMLElement>('[data-ex-new]')!.onclick = () => {
    const e = newExam(book);
    book.exams.push(e);
    persist();
    openExam(e.id);
  };
  view.querySelectorAll<HTMLElement>('[data-ex-open]').forEach((b) => {
    b.onclick = () => openExam(b.dataset.exOpen!);
  });
  view.querySelector<HTMLElement>('[data-ex-export]')!.onclick = () => {
    const name = `グミ勉 テストの振り返り ${todayKey()}.json`;
    void saveFile(new Blob([exportText(book)], { type: 'application/json' }), name);
  };
  view.querySelector<HTMLElement>('[data-ex-import]')!.onclick = () => {
    const input = html<HTMLInputElement>('<input type="file" accept=".json,application/json" hidden>');
    document.body.append(input);
    input.onchange = async () => {
      const f = input.files?.[0];
      input.remove();
      if (!f) return;
      try {
        const n = importText(book, await f.text());
        persist();
        notify();
        toast(n ? `${n}件のテストを読み込みました` : '新しいテストはありませんでした');
      } catch (err) {
        toast(err instanceof Error ? err.message : '読み込めませんでした');
      }
    };
    input.click();
  };
}

/** 保存・共有（共有シートが使えなければダウンロード） */
async function saveFile(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// ================= 振り返り表（全画面） =================

interface Page {
  root: HTMLElement;
  exam: Exam;
}
let page: Page | null = null;

const PLACEHOLDERS = ['例：現代文', '例：数学Ⅱ', '例：英語', '例：化学', '例：日本史'];

/** 次に開いたときに戻れるように、開いているテストとスクロールの位置を覚える */
function remember(): void {
  if (!page) return;
  book.open = { id: page.exam.id, at: Date.now(), y: Math.round(page.root.scrollTop) };
  persist();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') remember();
});
window.addEventListener('pagehide', remember);

/** 起動したときに開き直すテスト（閉じずにアプリを離れてから30分以内） */
export function examToRestore(): { id: string; y: number } | null {
  const o = book.open;
  if (!o) return null;
  if (Date.now() - o.at > RESTORE_MS || !book.exams.some((e) => e.id === o.id)) {
    book.open = null;
    persist();
    return null;
  }
  return { id: o.id, y: o.y };
}

/** 作ってから一度も入力していないテスト（間違えて作ったもの） */
const isBlank = (e: Exam): boolean =>
  e.updated === e.created &&
  !e.title.trim() &&
  !e.rank.trim() &&
  !e.good.trim() &&
  !e.bad.trim() &&
  !e.next.trim() &&
  e.subjects.every((s) => s.score === null && s.avg === null && s.goal === null);

export function openExam(id: string, y = 0): void {
  const exam = book.exams.find((x) => x.id === id);
  if (!exam) return;
  document.getElementById('exam')?.remove();
  const root = html('<div id="exam" class="fullpage ex-page" role="dialog" aria-modal="true" aria-label="定期テストの振り返り"></div>');
  document.getElementById('app')!.append(root);
  page = { root, exam };
  renderEditor();
  root.scrollTop = y;
  remember();
  let t = 0;
  root.addEventListener(
    'scroll',
    () => {
      clearTimeout(t);
      t = window.setTimeout(remember, 400);
    },
    { passive: true },
  );
  root.addEventListener('input', onInput);
  root.addEventListener('change', onInput);
  root.addEventListener('keydown', onKey);
}

function closeEditor(): void {
  if (!page) return;
  const e = page.exam;
  if (isBlank(e)) {
    book.exams = book.exams.filter((x) => x.id !== e.id);
    toast('何も入っていないので消しました');
  }
  book.open = null;
  persist();
  page.root.remove();
  page = null;
  notify();
}

const savedText = (e: Exam): string => {
  const d = new Date(e.updated);
  return `保存済み ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 表の列（CSS の grid） */
function columns(): { key: 'score' | 'max' | 'avg' | 'goal'; label: string; w: number }[] {
  const c = book.view.cols;
  return [
    { key: 'score' as const, label: '点数', w: 62 },
    ...(c.max ? [{ key: 'max' as const, label: '満点', w: 52 }] : []),
    ...(c.avg ? [{ key: 'avg' as const, label: '平均点', w: 58 }] : []),
    ...(c.goal ? [{ key: 'goal' as const, label: '目標', w: 54 }] : []),
  ];
}

const numValue = (n: number | null): string => (n === null ? '' : fmtNum(n));

function rowHtml(e: Exam, s: ExamSubject, i: number): string {
  const cols = columns();
  return `
    <div class="ex-tr" data-row="${esc(s.id)}">
      <div class="ex-name">
        <span class="ex-dot" style="background:${subjectColor(e, s)}"></span>
        <input class="ex-in ex-in-name" data-s="${esc(s.id)}" data-k="name" value="${esc(s.name)}" placeholder="${esc(PLACEHOLDERS[i] ?? '科目')}" maxlength="30" enterkeyhint="next" autocomplete="off" aria-label="科目${i + 1}の名前">
        <small class="ex-prev" data-prev="${esc(s.id)}"></small>
      </div>
      ${cols
        .map(
          (c) => `
        <div class="ex-num">
          <input class="ex-in ex-in-num" data-s="${esc(s.id)}" data-k="${c.key}" value="${c.key === 'max' ? fmtNum(s.max) : numValue(s[c.key])}" inputmode="decimal" placeholder="—" maxlength="6" enterkeyhint="next" autocomplete="off" aria-label="${esc(c.label)}">
          ${c.key === 'score' ? `<small class="ex-of" data-of="${esc(s.id)}"></small>` : ''}
        </div>`,
        )
        .join('')}
      <button type="button" class="ex-row-more" data-rowmore="${esc(s.id)}" aria-label="この科目の操作">⋯</button>
    </div>`;
}

function chartsHtml(): string {
  const on = book.view.charts.filter((c) => c.on);
  if (!on.length) return '<p class="sns-lead">グラフをすべて隠しています。「表示を変える」から出せます</p>';
  return on
    .map(
      (c) => `
      <div class="sns-card ex-chart" data-chart="${c.id}">
        <div class="ex-chart-title">${esc(CHART_NAMES[c.id])}</div>
        <canvas aria-label="${esc(CHART_NAMES[c.id])}のグラフ"></canvas>
        <p class="ex-empty" hidden></p>
      </div>`,
    )
    .join('');
}

const MEMOS = [
  { k: 'good', label: 'よかったこと', ph: '例：英単語を毎日やったら、英語が10点上がった', tone: 'pos' },
  { k: 'bad', label: '反省', ph: '例：数学の計算ミスが多かった。見直しの時間がなかった', tone: 'neg' },
  { k: 'next', label: '次にやること', ph: '例：毎日10分、計算練習。テスト2週間前から過去問', tone: 'acc' },
] as const;

function renderEditor(): void {
  if (!page) return;
  const { root, exam: e } = page;
  const keepY = root.scrollTop;
  const cols = columns();
  const template = ['minmax(0, 1fr)', ...cols.map((c) => `${c.w}px`), '30px'].join(' ');
  root.innerHTML = `
    <div class="sns ex-sns">
      <div class="sns-head">
        <button type="button" class="sns-back" data-close aria-label="閉じる">‹</button>
        <div class="sns-head-title">テストの振り返り</div>
        <button type="button" class="sns-more" data-more aria-label="そのほかの操作">⋯</button>
      </div>
      <div class="ex-lock" role="note">
        <span class="ex-lock-icon">${LOCK}</span>
        <span class="ex-lock-text"><b>この端末だけに保存</b><span>アップロード・公開はされません</span></span>
        <span class="ex-saved" aria-live="polite">${savedText(e)}</span>
      </div>
      <div class="sns-card ex-info">
        <input class="ex-in ex-title" data-e="title" value="${esc(e.title)}" placeholder="テストの名前（例：2学期 期末）" maxlength="40" enterkeyhint="next" autocomplete="off" aria-label="テストの名前">
        <div class="ex-info-row">
          <label class="ex-field"><span>日付</span><input type="date" class="ex-in ex-date" data-e="date" value="${esc(e.date)}"></label>
          <label class="ex-field"><span>順位（任意）</span><input class="ex-in" data-e="rank" value="${esc(e.rank)}" placeholder="例：12 / 240" maxlength="30" enterkeyhint="next" autocomplete="off"></label>
        </div>
      </div>
      <section class="ex-sec">
        <div class="ex-sec-head"><span class="section-label">点数</span><button type="button" class="ex-link" data-custom>表示を変える ›</button></div>
        <div class="sns-card ex-table" style="--ex-cols:${template}">
          <div class="ex-tr ex-th"><span>科目</span>${cols.map((c) => `<span>${esc(c.label)}</span>`).join('')}<span></span></div>
          ${e.subjects.map((s, i) => rowHtml(e, s, i)).join('')}
          <div class="ex-tr ex-tf">
            <span>合計</span>
            ${cols.map((c) => `<span data-total="${c.key}"></span>`).join('')}
            <span></span>
          </div>
        </div>
        <button type="button" class="btn ghost small ex-add" data-add>＋ 科目を足す</button>
      </section>
      <div class="ex-sum" aria-live="polite"></div>
      <section class="ex-sec">
        <div class="ex-sec-head"><span class="section-label">グラフ</span><button type="button" class="ex-link" data-custom>表示を変える ›</button></div>
        <div class="ex-charts">${chartsHtml()}</div>
      </section>
      <section class="ex-sec">
        <div class="ex-sec-head"><span class="section-label">振り返り</span></div>
        ${MEMOS.map(
          (m) => `
          <label class="sns-card ex-memo ${m.tone}">
            <span class="ex-memo-label">${m.label}</span>
            <textarea class="ex-in ex-memo-in" data-e="${m.k}" rows="2" maxlength="2000" placeholder="${esc(m.ph)}">${esc(e[m.k])}</textarea>
          </label>`,
        ).join('')}
      </section>
      <button type="button" class="btn primary ex-export" data-export>画像で書き出す</button>
      <p class="ex-foot">${LOCK}<span>入れたものは、この端末の中にだけ自動で保存されます。画像も端末の中で作ります</span></p>
    </div>`;
  root.scrollTop = keepY;
  bindEditor();
  refreshDerived();
  root.querySelectorAll<HTMLTextAreaElement>('textarea').forEach(grow);
}

function grow(t: HTMLTextAreaElement): void {
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight + 2}px`;
}

function bindEditor(): void {
  if (!page) return;
  const { root, exam: e } = page;
  root.querySelector<HTMLElement>('[data-close]')!.onclick = closeEditor;
  root.querySelectorAll<HTMLElement>('[data-custom]').forEach((b) => (b.onclick = openViewPage));
  root.querySelector<HTMLElement>('[data-export]')!.onclick = () => openImagePage(e);
  root.querySelector<HTMLElement>('[data-add]')!.onclick = () => {
    e.subjects.push(blankSubject());
    touch();
    renderEditor();
    root.querySelector<HTMLInputElement>(`[data-s="${e.subjects.at(-1)!.id}"][data-k="name"]`)?.focus();
  };
  root.querySelector<HTMLElement>('[data-more]')!.onclick = async () => {
    const i = await pickList('このテスト', [{ label: '画像で書き出す' }, { label: '表とグラフの表示を変える' }, { label: 'このテストを消す', danger: true }]);
    if (i === 0) openImagePage(e);
    if (i === 1) openViewPage();
    if (i === 2) {
      const ok = await pickList(`「${examTitle(e)}」を消しますか？`, [{ label: '消す（元に戻せません）', danger: true }]);
      if (ok !== 0) return;
      book.exams = book.exams.filter((x) => x.id !== e.id);
      book.open = null;
      persist();
      page?.root.remove();
      page = null;
      notify();
      toast('テストを消しました');
    }
  };
  root.querySelectorAll<HTMLElement>('[data-rowmore]').forEach((b) => {
    b.onclick = async () => {
      const idx = e.subjects.findIndex((s) => s.id === b.dataset.rowmore);
      const s = e.subjects[idx];
      if (!s) return;
      const name = subjectLabel(e, s);
      const i = await pickList(name, [
        { label: '上へ' },
        { label: '下へ' },
        { label: '満点を変える', sub: `今 ${fmtNum(s.max)}点` },
        { label: 'この科目を消す', danger: true },
      ]);
      if (i === 0 || i === 1) {
        const j = i === 0 ? idx - 1 : idx + 1;
        if (j < 0 || j >= e.subjects.length) return;
        [e.subjects[idx], e.subjects[j]] = [e.subjects[j], e.subjects[idx]];
      } else if (i === 2) {
        const max = await pickInteger(`${name}の満点`, Math.round(s.max), 1, 1000, '1〜1000 で入れてください');
        if (max === null) return;
        s.max = max;
      } else if (i === 3) {
        e.subjects.splice(idx, 1);
        toast(`「${name}」を消しました`, {
          label: '元に戻す',
          run: () => {
            e.subjects.splice(Math.min(idx, e.subjects.length), 0, s);
            touch();
            renderEditor();
          },
        });
      } else return;
      touch();
      renderEditor();
    };
  });
}

/** 直した時刻を進めて保存する */
function touch(): void {
  if (!page) return;
  page.exam.updated = Date.now();
  book.open = { id: page.exam.id, at: Date.now(), y: Math.round(page.root.scrollTop) };
  persist();
  const saved = page.root.querySelector('.ex-saved');
  if (saved) saved.textContent = savedText(page.exam);
}

function onInput(ev: Event): void {
  if (!page) return;
  const t = ev.target as HTMLInputElement | HTMLTextAreaElement;
  const e = page.exam;
  if (t.dataset.s) {
    const s = e.subjects.find((x) => x.id === t.dataset.s);
    if (!s) return;
    const k = t.dataset.k as 'name' | 'score' | 'max' | 'avg' | 'goal';
    if (k === 'name') s.name = t.value.slice(0, 30);
    else if (k === 'max') {
      const v = parseNum(t.value);
      s.max = v && v > 0 ? v : 100;
    } else s[k] = parseNum(t.value);
  } else if (t.dataset.e) {
    const k = t.dataset.e as 'title' | 'date' | 'rank' | 'good' | 'bad' | 'next';
    if (k === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t.value)) return;
      e.date = t.value;
    } else e[k] = t.value;
    if (t instanceof HTMLTextAreaElement) grow(t);
  } else return;
  touch();
  refreshDerived();
}

/** 改行キーで次の入力へ */
function onKey(ev: KeyboardEvent): void {
  const t = ev.target as HTMLElement;
  if (ev.key !== 'Enter' || ev.isComposing || !(t instanceof HTMLInputElement) || !page) return;
  ev.preventDefault();
  const all = [...page.root.querySelectorAll<HTMLInputElement>('input.ex-in:not([type="date"])')];
  const next = all[all.indexOf(t) + 1];
  if (next) next.focus();
  else t.blur();
}

/** 入力から決まるところ（前回の点数・合計・まとめ・グラフ）だけ直す */
function refreshDerived(): void {
  if (!page) return;
  const { root, exam: e } = page;
  const prev = prevExam(book, e);
  for (const s of e.subjects) {
    const pv = root.querySelector<HTMLElement>(`[data-prev="${s.id}"]`);
    if (pv) {
      const p = prevSubject(prev, s);
      if (p && p.score !== null) {
        const d = s.score === null ? null : s.score - p.score;
        pv.innerHTML = `前回 ${fmtNum(p.score)}${d === null ? '' : ` → <b class="${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${fmtDiff(d)}</b>`}`;
      } else pv.textContent = '';
    }
    const of = root.querySelector<HTMLElement>(`[data-of="${s.id}"]`);
    if (of) of.textContent = !book.view.cols.max && s.max !== 100 ? `/${fmtNum(s.max)}` : '';
    const sc = root.querySelector<HTMLElement>(`[data-s="${s.id}"][data-k="score"]`);
    sc?.classList.toggle('warn', s.score !== null && s.score > s.max);
  }
  const t = totals(e);
  const set = (k: string, v: string) => {
    const el = root.querySelector<HTMLElement>(`[data-total="${k}"]`);
    if (el) el.innerHTML = v;
  };
  set('score', t.count ? `<b>${fmtNum(t.score)}</b><small>/${fmtNum(t.max)}</small>` : '—');
  set('max', t.count ? fmtNum(t.max) : '');
  set('avg', t.avgSum === null ? '' : fmtNum(t.avgSum));
  set('goal', t.goalSum === null ? '' : fmtNum(t.goalSum));
  const sum = root.querySelector<HTMLElement>('.ex-sum');
  if (sum)
    sum.innerHTML = summaryTiles(e, prev)
      .map(
        (x) => `
        <div class="ex-tile">
          <span class="ex-tile-label">${esc(x.label)}</span>
          <b class="ex-tile-value ${x.tone ?? ''}">${esc(x.value)}</b>
          <span class="ex-tile-unit">${esc(x.unit)}</span>
        </div>`,
      )
      .join('');
  scheduleCharts();
}

let chartFrame = 0;
function scheduleCharts(): void {
  cancelAnimationFrame(chartFrame);
  chartFrame = requestAnimationFrame(drawCharts);
}
window.addEventListener('resize', () => page && scheduleCharts());

function chartData(e: Exam): ChartData {
  return { exam: e, prev: prevExam(book, e), series: trendExams(book, e), view: book.view };
}

function drawCharts(): void {
  if (!page) return;
  const d = chartData(page.exam);
  const ink = darkInk(accent());
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  page.root.querySelectorAll<HTMLElement>('[data-chart]').forEach((card) => {
    const id = card.dataset.chart as ChartId;
    const canvas = card.querySelector('canvas')!;
    const empty = card.querySelector<HTMLElement>('.ex-empty')!;
    const w = Math.floor(canvas.parentElement!.clientWidth - 28);
    const ctx = canvas.getContext('2d');
    if (!ctx || w <= 0) return;
    const h = chartHeight(ctx, id, d, w);
    canvas.hidden = h <= 0;
    empty.hidden = h > 0;
    if (h <= 0) {
      empty.textContent = emptyReason(id, d);
      return;
    }
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawChart(ctx, id, d, 0, 0, w, ink);
  });
}

// ================= 表とグラフの表示（全画面） =================

function openViewPage(): void {
  document.getElementById('exam-view')?.remove();
  const root = html('<div id="exam-view" class="fullpage ex-page" role="dialog" aria-modal="true" aria-label="表とグラフの表示"></div>');
  document.getElementById('app')!.append(root);
  const v = book.view;
  const changed = () => {
    persist();
    render();
    renderEditor();
  };
  const sw = (on: boolean, attr: string, label: string, note = '') => `
    <button type="button" class="row" role="switch" aria-checked="${on}" ${attr}>
      <span class="row-label">${esc(label)}${note ? `<small class="ex-row-note">${esc(note)}</small>` : ''}</span><span class="switch" aria-hidden="true"></span>
    </button>`;
  const chip = (on: boolean, attr: string, label: string) => `<button type="button" aria-pressed="${on}" ${attr}>${esc(label)}</button>`;
  const opts = (id: ChartId): string => {
    if (id === 'score')
      return `<div class="ex-opts"><span>重ねる印</span>${chip(v.marks.avg, 'data-mark="avg"', '平均点')}${chip(v.marks.goal, 'data-mark="goal"', '目標')}${chip(v.marks.prev, 'data-mark="prev"', '前回')}</div>`;
    if (id === 'radar')
      return `<div class="ex-opts"><span>重ねる</span>${chip(v.radar.avg, 'data-radar="avg"', '平均点')}${chip(v.radar.prev, 'data-radar="prev"', '前回')}</div>`;
    if (id === 'trend')
      return `<div class="ex-opts"><span>線</span>${chip(v.trend === 'total', 'data-trend="total"', '合計の得点率')}${chip(v.trend === 'each', 'data-trend="each"', '科目ごと')}</div>`;
    return '';
  };
  const render = () => {
    const keepY = root.scrollTop;
    root.innerHTML = `
      <div class="sns">
        <div class="sns-head">
          <button type="button" class="sns-back" data-close aria-label="戻る">‹</button>
          <div class="sns-head-title">表とグラフの表示</div>
          <span></span>
        </div>
        <p class="sns-lead">どのテストでも同じ見せ方になります。画像に書き出すときもこの並びです</p>
        <section class="ex-sec">
          <div class="section-label">表の列</div>
          <div class="sns-card group-card">
            ${sw(v.cols.avg, 'data-col="avg"', '平均点', '学校で配られた平均点。グラフの印や「平均点との差」に使います')}
            ${sw(v.cols.goal, 'data-col="goal"', '目標', '目標に届いた点数は緑になります')}
            ${sw(v.cols.max, 'data-col="max"', '満点', '100点でない科目があるとき。⋯ からも変えられます')}
          </div>
        </section>
        <section class="ex-sec">
          <div class="section-label">グラフ（≡ をつかんで並べ替え）</div>
          <div class="sns-card home-sort ex-sort">
            ${v.charts
              .map(
                (c) => `
              <div class="sort-row home-sort-row ex-sort-row" data-cid="${c.id}">
                <button type="button" class="home-sort-main" role="switch" aria-checked="${c.on}" data-chart-toggle="${c.id}">
                  <span class="switch" aria-hidden="true"></span><span>${esc(CHART_NAMES[c.id])}</span>
                </button>
                <span class="sort-handle" role="button" aria-label="${esc(CHART_NAMES[c.id])}を動かす">${HANDLE}</span>
                ${c.on ? opts(c.id) : ''}
              </div>`,
              )
              .join('')}
          </div>
        </section>
        <section class="ex-sec">
          <div class="section-label">書き出す画像</div>
          <div class="sns-card ex-img-opts">
            <div class="ex-opts"><span>背景</span>${chip(v.img.dark, 'data-bg="dark"', 'ダーク')}${chip(!v.img.dark, 'data-bg="white"', '白')}</div>
            <div class="ex-opts"><span>入れるもの</span>${chip(v.img.table, 'data-img="table"', '表')}${chip(v.img.charts, 'data-img="charts"', 'グラフ')}${chip(v.img.memo, 'data-img="memo"', '振り返り')}</div>
          </div>
        </section>
      </div>`;
    root.scrollTop = keepY;
    root.querySelector<HTMLElement>('[data-close]')!.onclick = () => root.remove();
    root.querySelectorAll<HTMLElement>('[data-col]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.col as keyof typeof v.cols;
        v.cols[k] = !v.cols[k];
        changed();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-chart-toggle]').forEach((b) => {
      b.onclick = () => {
        const c = v.charts.find((x) => x.id === b.dataset.chartToggle);
        if (c) c.on = !c.on;
        changed();
      };
    });
    root.querySelectorAll<HTMLElement>('.ex-sort .sort-handle').forEach((h) =>
      bindDrag(h, () => {
        const order = [...root.querySelectorAll<HTMLElement>('.ex-sort-row')].map((r) => r.dataset.cid as ChartId);
        v.charts.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        changed();
      }),
    );
    root.querySelectorAll<HTMLElement>('[data-mark]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.mark as keyof typeof v.marks;
        v.marks[k] = !v.marks[k];
        changed();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-radar]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.radar as keyof typeof v.radar;
        v.radar[k] = !v.radar[k];
        changed();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-trend]').forEach((b) => {
      b.onclick = () => {
        v.trend = b.dataset.trend as 'total' | 'each';
        changed();
      };
    });
    bindImgOpts(root, changed);
  };
  render();
}

/** 画像の見た目のボタン（表示のページと、書き出すページの両方） */
function bindImgOpts(root: HTMLElement, changed: () => void): void {
  const v = book.view;
  root.querySelectorAll<HTMLElement>('[data-bg]').forEach((b) => {
    b.onclick = () => {
      v.img.dark = b.dataset.bg === 'dark';
      changed();
    };
  });
  root.querySelectorAll<HTMLElement>('[data-img]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.img as 'table' | 'charts' | 'memo';
      v.img[k] = !v.img[k];
      changed();
    };
  });
}

// ================= 画像で書き出す（全画面） =================

/** ファイルの名前に使えない文字をよける */
const safeName = (s: string): string => s.replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'テスト';

function openImagePage(e: Exam): void {
  document.getElementById('exam-image')?.remove();
  const root = html('<div id="exam-image" class="fullpage ex-page" role="dialog" aria-modal="true" aria-label="画像で書き出す"></div>');
  document.getElementById('app')!.append(root);
  let url = '';
  let blob: Blob | null = null;
  const v = book.view;
  const close = () => {
    if (url) URL.revokeObjectURL(url);
    root.remove();
  };
  const chip = (on: boolean, attr: string, label: string) => `<button type="button" aria-pressed="${on}" ${attr}>${esc(label)}</button>`;
  const fileName = () => `振り返り ${safeName(e.title.trim() || e.date)}.png`;

  const render = () => {
    root.innerHTML = `
      <div class="sns">
        <div class="sns-head">
          <button type="button" class="sns-back" data-close aria-label="閉じる">×</button>
          <div class="sns-head-title">画像で書き出す</div>
          <span></span>
        </div>
        <div class="ex-lock" role="note">
          <span class="ex-lock-icon">${LOCK}</span>
          <span class="ex-lock-text"><b>画像もこの端末の中で作ります</b><span>アップロードはしません。共有するかどうかは自分で決められます</span></span>
        </div>
        <div class="sns-card ex-img-opts">
          <div class="ex-opts"><span>背景</span>${chip(v.img.dark, 'data-bg="dark"', 'ダーク')}${chip(!v.img.dark, 'data-bg="white"', '白')}</div>
          <div class="ex-opts"><span>入れるもの</span>${chip(v.img.table, 'data-img="table"', '表')}${chip(v.img.charts, 'data-img="charts"', 'グラフ')}${chip(v.img.memo, 'data-img="memo"', '振り返り')}</div>
        </div>
        <div class="ex-preview"><img alt="書き出す画像の見本" class="ex-preview-img"></div>
        <button type="button" class="btn primary" data-save disabled>画像を保存・共有</button>
        <p class="sns-note ex-center">共有のメニューの「画像を保存」で写真に入ります。画像を長押ししても保存できます。グラフの並びは「表とグラフの表示」で変えられます</p>
      </div>`;
    root.querySelector<HTMLElement>('[data-close]')!.onclick = close;
    bindImgOpts(root, () => {
      persist();
      render();
      if (page) renderEditor();
    });
    const img = root.querySelector<HTMLImageElement>('.ex-preview-img')!;
    const save = root.querySelector<HTMLButtonElement>('[data-save]')!;
    save.onclick = () => blob && void saveFile(blob, fileName());
    // 画面が出てから描く（大きいので少し待つ）
    requestAnimationFrame(() => {
      const canvas = renderExamImage({
        exam: e,
        prev: prevExam(book, e),
        series: trendExams(book, e),
        view: book.view,
        ink: v.img.dark ? darkInk(accent()) : whiteInk(accent()),
      });
      canvas.toBlob((b) => {
        if (!b) {
          toast('画像を作れませんでした');
          return;
        }
        blob = b;
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(b);
        img.src = url;
        save.disabled = false;
      }, 'image/png');
    });
  };
  render();
}
