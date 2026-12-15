// 定期テストの振り返り表（2026-12-15、ユーザーの希望）。
// 科目ごとの点数・平均点・目標を入れて、グラフにして振り返り、画像に書き出す。
// ★ この端末の localStorage だけに保存する。アップロード・公開はしない（バックアップの設定・記録とも別のキー）。
// 入力するたびにすぐ保存するので、アプリを閉じても（タスクキルしても）次に開いたときそのまま。

const KEY = 'studytimer:exams';

export interface ExamSubject {
  id: string;
  name: string;
  /** 点数（まだなら null） */
  score: number | null;
  /** 満点（ふつうは 100） */
  max: number;
  /** 平均点（学校で配られたもの。なければ null） */
  avg: number | null;
  /** 目標 */
  goal: number | null;
}

export interface Exam {
  id: string;
  /** 「2学期 期末テスト」など */
  title: string;
  /** 'YYYY-MM-DD' */
  date: string;
  /** 順位（「12 / 240」など、自由に） */
  rank: string;
  subjects: ExamSubject[];
  /** 振り返り：よかったこと・反省・次にやること */
  good: string;
  bad: string;
  next: string;
  created: number;
  updated: number;
}

export type ChartId = 'score' | 'radar' | 'vsPrev' | 'vsAvg' | 'vsGoal' | 'trend';

export interface ChartCfg {
  id: ChartId;
  on: boolean;
}

/** 表とグラフの見せ方（全部のテストで共通） */
export interface ExamView {
  /** グラフの順番と、出す・出さない */
  charts: ChartCfg[];
  /** 点数の棒に重ねる印 */
  marks: { avg: boolean; goal: boolean; prev: boolean };
  /** レーダーに重ねるもの */
  radar: { avg: boolean; prev: boolean };
  /** 推移：合計の得点率か、科目ごとか */
  trend: 'total' | 'each';
  /** 表の列 */
  cols: { avg: boolean; goal: boolean; max: boolean };
  /** 画像：背景（ダーク・白）と、入れるもの */
  img: { dark: boolean; table: boolean; charts: boolean; memo: boolean };
}

export interface ExamBook {
  v: 1;
  exams: Exam[];
  view: ExamView;
  /** 開いていたテスト（アプリを閉じてもすぐ戻れるように）。at は最後に触った時刻、y はスクロールの位置 */
  open: { id: string; at: number; y: number } | null;
}

export const CHART_NAMES: Record<ChartId, string> = {
  score: '科目ごとの点数',
  radar: 'バランス（レーダー）',
  vsPrev: '前回との差',
  vsAvg: '平均点との差',
  vsGoal: '目標との差',
  trend: '推移',
};

const CHART_IDS = Object.keys(CHART_NAMES) as ChartId[];

export function defaultView(): ExamView {
  return {
    charts: [
      { id: 'score', on: true },
      { id: 'vsPrev', on: true },
      { id: 'radar', on: true },
      { id: 'trend', on: true },
      { id: 'vsAvg', on: false },
      { id: 'vsGoal', on: false },
    ],
    marks: { avg: true, goal: true, prev: false },
    radar: { avg: true, prev: true },
    trend: 'total',
    cols: { avg: true, goal: true, max: false },
    img: { dark: true, table: true, charts: true, memo: true },
  };
}

export const emptyBook = (): ExamBook => ({ v: 1, exams: [], view: defaultView(), open: null });

// ---- 数字 ----

/** 入力した文字を点数にする（空・読めないものは null。全角の数字も読む） */
export function parseNum(text: string): number | null {
  const t = text.normalize('NFKC').replace(/[,\s点]/g, '');
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10) / 10;
}

/** 点数の表示（整数はそのまま、小数は1桁） */
export const fmtNum = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** 差の表示（+6・−4・±0） */
export function fmtDiff(n: number): string {
  const r = Math.round(n * 10) / 10;
  if (r === 0) return '±0';
  return `${r > 0 ? '+' : '−'}${fmtNum(Math.abs(r))}`;
}

/** 得点率の表示（79%） */
export const fmtRate = (r: number): string => `${Math.round(r * 100)}%`;

// ---- 日付 ----

export function todayKey(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** '2026-12-05' → '2026年12月5日（土）' */
export function fmtDateLong(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return '';
  const w = new Date(y, m - 1, d).getDay();
  return `${y}年${m}月${d}日（${WEEK[w]}）`;
}

/** '2026-12-05' → '12/5' */
export function fmtDateShort(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return m && d ? `${m}/${d}` : '';
}

// ---- 集計 ----

/** 科目名を比べるための形（全角・半角、空白、大文字小文字の違いを無視） */
export const normName = (s: string): string => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

/** 入力のある科目（名前も点数も空の行は数えない） */
export const filledSubjects = (e: Exam): ExamSubject[] => e.subjects.filter((s) => s.name.trim() !== '' || s.score !== null);

/** 点数の入った科目 */
export const scoredSubjects = (e: Exam): ExamSubject[] => e.subjects.filter((s) => s.score !== null);

/** 表やグラフに出す名前（空なら「科目n」） */
export const subjectLabel = (e: Exam, s: ExamSubject): string => s.name.trim() || `科目${e.subjects.indexOf(s) + 1}`;

export interface Totals {
  /** 点数の入った科目の数 */
  count: number;
  score: number;
  max: number;
  /** 得点率（0〜1）。点数がなければ null */
  rate: number | null;
  /** 1科目あたりの点数 */
  mean: number | null;
  /** 平均点の合計（点数と平均点の両方がある科目だけ）と、その科目の点数の合計 */
  avgSum: number | null;
  avgOwn: number;
  /** 目標の合計（目標のある科目だけ）と、その科目の点数の合計 */
  goalSum: number | null;
  goalOwn: number;
}

export function totals(e: Exam): Totals {
  const list = scoredSubjects(e);
  const score = list.reduce((a, s) => a + (s.score ?? 0), 0);
  const max = list.reduce((a, s) => a + s.max, 0);
  const withAvg = list.filter((s) => s.avg !== null);
  const withGoal = e.subjects.filter((s) => s.goal !== null);
  return {
    count: list.length,
    score: round1(score),
    max,
    rate: list.length && max > 0 ? score / max : null,
    mean: list.length ? round1(score / list.length) : null,
    avgSum: withAvg.length ? round1(withAvg.reduce((a, s) => a + (s.avg ?? 0), 0)) : null,
    avgOwn: round1(withAvg.reduce((a, s) => a + (s.score ?? 0), 0)),
    goalSum: withGoal.length ? round1(withGoal.reduce((a, s) => a + (s.goal ?? 0), 0)) : null,
    goalOwn: round1(withGoal.reduce((a, s) => a + (s.score ?? 0), 0)),
  };
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** 日付の順（同じ日なら作った順） */
const chrono = (a: Exam, b: Exam): number => (a.date === b.date ? a.created - b.created : a.date < b.date ? -1 : 1);

/** 新しい順の一覧 */
export const examsNewestFirst = (book: ExamBook): Exam[] => [...book.exams].sort((a, b) => chrono(b, a));

/** そのテストの前のテスト（日付が前で、点数が1つでも入っているもののうち、いちばん新しいもの） */
export function prevExam(book: ExamBook, e: Exam): Exam | null {
  const before = book.exams.filter((x) => x.id !== e.id && chrono(x, e) < 0 && x.subjects.some((s) => s.score !== null));
  return before.sort(chrono).at(-1) ?? null;
}

/** 前のテストの、同じ名前の科目 */
export function prevSubject(prev: Exam | null, s: ExamSubject): ExamSubject | null {
  if (!prev || !s.name.trim()) return null;
  const n = normName(s.name);
  return prev.subjects.find((p) => p.score !== null && normName(p.name) === n) ?? null;
}

export interface DiffRow {
  subject: ExamSubject;
  label: string;
  diff: number;
}

/** 科目ごとの差（前回・平均点・目標と比べる）。両方そろっている科目だけ */
export function diffRows(e: Exam, prev: Exam | null, by: 'prev' | 'avg' | 'goal'): DiffRow[] {
  const out: DiffRow[] = [];
  for (const s of e.subjects) {
    if (s.score === null) continue;
    const base = by === 'prev' ? prevSubject(prev, s)?.score ?? null : by === 'avg' ? s.avg : s.goal;
    if (base === null || base === undefined) continue;
    out.push({ subject: s, label: subjectLabel(e, s), diff: round1(s.score - base) });
  }
  return out;
}

/** 前回との合計点の差（同じ科目どうしだけで比べる。そろう科目がなければ null） */
export function prevTotalDiff(e: Exam, prev: Exam | null): number | null {
  const rows = diffRows(e, prev, 'prev');
  return rows.length ? round1(rows.reduce((a, r) => a + r.diff, 0)) : null;
}

/** 推移に出すテスト（そのテストまでの、点数の入ったもの。古い順に最大 n 個） */
export function trendExams(book: ExamBook, e: Exam, n = 8): Exam[] {
  return book.exams
    .filter((x) => (x.id === e.id || chrono(x, e) < 0) && x.subjects.some((s) => s.score !== null))
    .sort(chrono)
    .slice(-n);
}

// ---- 作る・直す ----

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const blankSubject = (name = '', max = 100): ExamSubject => ({ id: newId(), name, score: null, max, avg: null, goal: null });

/** 新しいテスト。科目は、いちばん新しいテストの科目（名前と満点）を写す。なければ空の行を5つ */
export function newExam(book: ExamBook, now = Date.now()): Exam {
  const last = examsNewestFirst(book)[0];
  const subjects = last
    ? filledSubjects(last)
        .filter((s) => s.name.trim())
        .map((s) => blankSubject(s.name, s.max))
    : [];
  while (subjects.length < 5) subjects.push(blankSubject());
  return { id: newId(), title: '', date: todayKey(now), rank: '', subjects, good: '', bad: '', next: '', created: now, updated: now };
}

/** 一覧の見出し（名前がなければ日付） */
export const examTitle = (e: Exam): string => e.title.trim() || `${fmtDateShort(e.date)} のテスト`;

// ---- 読み書き（この端末だけ） ----

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? round1(v) : null);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

function cleanSubject(x: unknown): ExamSubject | null {
  if (typeof x !== 'object' || x === null) return null;
  const s = x as Record<string, unknown>;
  const max = num(s.max);
  return {
    id: str(s.id, 40) || newId(),
    name: str(s.name, 30),
    score: num(s.score),
    max: max && max > 0 ? max : 100,
    avg: num(s.avg),
    goal: num(s.goal),
  };
}

function cleanExam(x: unknown): Exam | null {
  if (typeof x !== 'object' || x === null) return null;
  const e = x as Record<string, unknown>;
  if (typeof e.id !== 'string' || !Array.isArray(e.subjects)) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) ? String(e.date) : todayKey();
  const created = num(e.created) ?? Date.now();
  return {
    id: e.id.slice(0, 40),
    title: str(e.title, 40),
    date,
    rank: str(e.rank, 30),
    subjects: e.subjects.map(cleanSubject).filter((s): s is ExamSubject => !!s).slice(0, 40),
    good: str(e.good, 2000),
    bad: str(e.bad, 2000),
    next: str(e.next, 2000),
    created,
    updated: num(e.updated) ?? created,
  };
}

function cleanView(x: unknown): ExamView {
  const d = defaultView();
  if (typeof x !== 'object' || x === null) return d;
  const v = x as { charts?: unknown; trend?: unknown; marks?: Record<string, unknown>; radar?: Record<string, unknown>; cols?: Record<string, unknown>; img?: Record<string, unknown> };
  // グラフ：知っているものだけ、保存した順に。新しく増えたグラフは後ろに（出さない）
  const seen = new Set<ChartId>();
  const charts: ChartCfg[] = [];
  if (Array.isArray(v.charts)) {
    for (const c of v.charts as unknown[]) {
      const id = (c as ChartCfg | null)?.id as ChartId;
      if (CHART_IDS.includes(id) && !seen.has(id)) {
        seen.add(id);
        charts.push({ id, on: !!(c as ChartCfg).on });
      }
    }
  }
  const had = charts.length > 0;
  for (const c of d.charts) if (!seen.has(c.id)) charts.push(had ? { id: c.id, on: false } : c);
  const m = v.marks ?? {};
  const r = v.radar ?? {};
  const c = v.cols ?? {};
  const i = v.img ?? {};
  return {
    charts,
    marks: { avg: bool(m.avg, d.marks.avg), goal: bool(m.goal, d.marks.goal), prev: bool(m.prev, d.marks.prev) },
    radar: { avg: bool(r.avg, d.radar.avg), prev: bool(r.prev, d.radar.prev) },
    trend: v.trend === 'each' ? 'each' : 'total',
    cols: { avg: bool(c.avg, d.cols.avg), goal: bool(c.goal, d.cols.goal), max: bool(c.max, d.cols.max) },
    img: { dark: bool(i.dark, true), table: bool(i.table, true), charts: bool(i.charts, true), memo: bool(i.memo, true) },
  };
}

/** 読み込んだもの（JSON）を正しい形にする */
export function cleanBook(x: unknown): ExamBook {
  if (typeof x !== 'object' || x === null) return emptyBook();
  const b = x as Record<string, unknown>;
  const exams = Array.isArray(b.exams) ? b.exams.map(cleanExam).filter((e): e is Exam => !!e) : [];
  const o = b.open as Record<string, unknown> | null | undefined;
  const open =
    o && typeof o.id === 'string' && typeof o.at === 'number' ? { id: o.id, at: o.at, y: typeof o.y === 'number' ? Math.max(0, o.y) : 0 } : null;
  return { v: 1, exams, view: cleanView(b.view), open };
}

export function loadBook(): ExamBook {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? cleanBook(JSON.parse(raw)) : emptyBook();
  } catch {
    return emptyBook();
  }
}

/** 保存できたら true（容量がいっぱい・プライベートブラウズなどで失敗したら false） */
export function saveBook(book: ExamBook): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(book));
    return true;
  } catch {
    return false;
  }
}

// ---- ファイルに書き出す・読み込む（機種変更やアプリを入れ直すとき用。ファイルも端末の中に保存されるだけ） ----

export function exportText(book: ExamBook): string {
  return JSON.stringify({ app: 'gumiben-exams', version: 1, exportedAt: new Date().toISOString(), exams: book.exams, view: book.view }, null, 2);
}

/** 書き出したファイルを取り込む。同じテストは新しく直したほうを残す。増えた・新しくなった数を返す */
export function importText(book: ExamBook, text: string): number {
  const data = JSON.parse(text) as Record<string, unknown>;
  if (data.app !== 'gumiben-exams' || !Array.isArray(data.exams)) throw new Error('グミ勉のテストの振り返りのファイルではありません');
  const incoming = cleanBook({ exams: data.exams }).exams;
  let n = 0;
  for (const e of incoming) {
    const i = book.exams.findIndex((x) => x.id === e.id);
    if (i < 0) {
      book.exams.push(e);
      n++;
    } else if (e.updated > book.exams[i].updated) {
      book.exams[i] = e;
      n++;
    }
  }
  return n;
}
