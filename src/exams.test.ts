import { describe, expect, it } from 'vitest';
import {
  cleanBook,
  defaultView,
  diffRows,
  emptyBook,
  exportText,
  fmtDiff,
  importText,
  newExam,
  parseNum,
  prevExam,
  prevTotalDiff,
  totals,
  trendExams,
  type Exam,
  type ExamSubject,
} from './exams';

const subj = (name: string, score: number | null, extra: Partial<ExamSubject> = {}): ExamSubject => ({
  id: name || Math.random().toString(36),
  name,
  score,
  max: 100,
  avg: null,
  goal: null,
  ...extra,
});

const exam = (id: string, date: string, subjects: ExamSubject[], created = 0): Exam => ({
  id,
  title: id,
  date,
  rank: '',
  subjects,
  good: '',
  bad: '',
  next: '',
  created,
  updated: created,
});

describe('parseNum', () => {
  it('全角・空白・「点」を読む', () => {
    expect(parseNum('８５')).toBe(85);
    expect(parseNum(' 72 点')).toBe(72);
    expect(parseNum('87.55')).toBe(87.6);
  });
  it('空や読めないもの・マイナスは null', () => {
    expect(parseNum('')).toBeNull();
    expect(parseNum('abc')).toBeNull();
    expect(parseNum('-3')).toBeNull();
  });
});

describe('fmtDiff', () => {
  it('プラス・マイナス・ゼロ', () => {
    expect(fmtDiff(6)).toBe('+6');
    expect(fmtDiff(-4)).toBe('−4');
    expect(fmtDiff(0)).toBe('±0');
    expect(fmtDiff(2.5)).toBe('+2.5');
  });
});

describe('totals', () => {
  it('点数の入った科目だけで合計・得点率', () => {
    const e = exam('a', '2026-12-01', [subj('国語', 80, { avg: 60 }), subj('数学', 45, { max: 50, goal: 40 }), subj('英語', null)]);
    const t = totals(e);
    expect(t.count).toBe(2);
    expect(t.score).toBe(125);
    expect(t.max).toBe(150);
    expect(t.rate).toBeCloseTo(125 / 150);
    expect(t.mean).toBe(62.5);
    expect(t.avgSum).toBe(60);
    expect(t.avgOwn).toBe(80);
    expect(t.goalSum).toBe(40);
    expect(t.goalOwn).toBe(45);
  });
  it('点数がなければ得点率は null', () => {
    expect(totals(exam('a', '2026-12-01', [subj('国語', null)])).rate).toBeNull();
  });
});

describe('前のテストと差', () => {
  const book = emptyBook();
  const a = exam('a', '2026-10-01', [subj('数学Ⅱ', 60), subj('英語', 70)], 1);
  const b = exam('b', '2026-12-01', [subj('数学II', 72), subj(' 英語 ', 65), subj('化学', 50)], 2);
  const empty = exam('c', '2026-11-01', [subj('数学Ⅱ', null)], 3);
  book.exams.push(b, a, empty);

  it('日付が前で、点数のあるいちばん新しいテスト', () => {
    expect(prevExam(book, b)?.id).toBe('a');
    expect(prevExam(book, a)).toBeNull();
  });
  it('名前の全角・半角・空白の違いを無視して比べる', () => {
    const rows = diffRows(b, a, 'prev');
    expect(rows.map((r) => [r.label, r.diff])).toEqual([
      ['数学II', 12],
      ['英語', -5],
    ]);
    expect(prevTotalDiff(b, a)).toBe(7);
  });
  it('平均点・目標との差', () => {
    const e = exam('x', '2026-12-01', [subj('国語', 80, { avg: 62, goal: 85 }), subj('数学', 70)]);
    expect(diffRows(e, null, 'avg').map((r) => r.diff)).toEqual([18]);
    expect(diffRows(e, null, 'goal').map((r) => r.diff)).toEqual([-5]);
  });
  it('推移は古い順・そのテストまで', () => {
    expect(trendExams(book, b).map((x) => x.id)).toEqual(['a', 'b']);
    expect(trendExams(book, a).map((x) => x.id)).toEqual(['a']);
  });
});

describe('newExam', () => {
  it('いちばん新しいテストの科目の名前と満点を写す（点数は空）', () => {
    const book = emptyBook();
    book.exams.push(exam('a', '2026-10-01', [subj('国語', 80), subj('情報', 40, { max: 50 }), subj('', null)], 1));
    const e = newExam(book, Date.UTC(2026, 11, 15, 3));
    expect(e.subjects.slice(0, 2).map((s) => [s.name, s.max, s.score])).toEqual([
      ['国語', 100, null],
      ['情報', 50, null],
    ]);
    expect(e.subjects.length).toBe(5);
    expect(e.created).toBe(e.updated);
  });
  it('はじめてなら空の行が5つ', () => {
    expect(newExam(emptyBook()).subjects.every((s) => s.name === '' && s.score === null)).toBe(true);
  });
});

describe('cleanBook', () => {
  it('壊れたデータは捨てて、足りないところははじめの値', () => {
    const b = cleanBook({ exams: [{ id: 'a', subjects: [{ name: 'x', score: -1, max: 0 }, 'bad'] }, { nope: 1 }], view: { charts: [{ id: 'radar', on: true }, { id: 'zzz', on: true }] } });
    expect(b.exams).toHaveLength(1);
    expect(b.exams[0].subjects).toEqual([expect.objectContaining({ name: 'x', score: null, max: 100 })]);
    // 保存した順のあとに、知らないグラフは出さない形で足す
    expect(b.view.charts[0]).toEqual({ id: 'radar', on: true });
    expect(b.view.charts.filter((c) => c.on)).toHaveLength(1);
    expect(b.view.charts).toHaveLength(defaultView().charts.length);
  });
  it('何もなければはじめの表示', () => {
    expect(cleanBook(null).view).toEqual(defaultView());
    expect(cleanBook({}).view.charts.filter((c) => c.on).length).toBeGreaterThan(0);
  });
});

describe('ファイルに書き出す・読み込む', () => {
  it('同じテストは新しく直したほうを残す', () => {
    const book = emptyBook();
    book.exams.push({ ...exam('a', '2026-10-01', [subj('国語', 80)], 1), updated: 5 });
    const other = emptyBook();
    other.exams.push({ ...exam('a', '2026-10-01', [subj('国語', 90)], 1), updated: 9 }, exam('b', '2026-12-01', [subj('数学', 50)], 2));
    expect(importText(book, exportText(other))).toBe(2);
    expect(book.exams.find((e) => e.id === 'a')!.subjects[0].score).toBe(90);
    // もう一度読んでも増えない
    expect(importText(book, exportText(other))).toBe(0);
  });
  it('ほかのファイルは読まない', () => {
    expect(() => importText(emptyBook(), JSON.stringify({ app: 'gumiben', sessions: [] }))).toThrow();
  });
});
