// 定期テストの振り返りのグラフ（canvas に描く）。画面と、書き出す画像の両方で同じものを使う。
// どのグラフも「高さを決める（chartHeight）」と「描く（drawChart）」の2つ。高さが 0 ならデータが足りない。

import { MATERIAL_COLORS } from '../palette';
import {
  diffRows,
  filledSubjects,
  fmtDateShort,
  fmtDiff,
  fmtNum,
  normName,
  prevSubject,
  scoredSubjects,
  subjectLabel,
  totals,
  type ChartId,
  type Exam,
  type ExamSubject,
  type ExamView,
} from '../exams';

/** 色の組み合わせ（画面はダーク、画像はダークか白） */
export interface Ink {
  dark: boolean;
  bg: string;
  card: string;
  text: string;
  sub: string;
  faint: string;
  grid: string;
  track: string;
  accent: string;
  pos: string;
  neg: string;
}

export const FONT = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif';
export const font = (px: number, weight = 400): string => `${weight} ${px}px ${FONT}`;

function hexRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 白い背景でも読めるように、明るすぎる色を暗くする */
function forWhite(hex: string): string {
  const c = hexRgb(hex);
  if (!c) return '#2f6fd6';
  const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  const k = lum > 0.55 ? 0.55 / lum : 1;
  return `rgb(${c.map((v) => Math.round(v * k)).join(', ')})`;
}

export function darkInk(accent: string, card = '#1c1c1c'): Ink {
  return {
    dark: true,
    bg: '#0b0b0d',
    card,
    text: '#ffffff',
    sub: '#a8a8a8',
    faint: '#6a6a6a',
    grid: 'rgba(255, 255, 255, 0.13)',
    track: 'rgba(255, 255, 255, 0.08)',
    accent: hexRgb(accent) ? accent : '#e6e6e6',
    pos: '#30d158',
    neg: '#ff6259',
  };
}

export function whiteInk(accent: string): Ink {
  return {
    dark: false,
    bg: '#ffffff',
    card: '#f2f3f5',
    text: '#16171a',
    sub: '#5f6368',
    faint: '#9aa0a6',
    grid: 'rgba(0, 0, 0, 0.11)',
    track: 'rgba(0, 0, 0, 0.07)',
    accent: forWhite(accent),
    pos: '#1a9e45',
    neg: '#e5484d',
  };
}

/** 科目の色（表の上からの順番で決まる） */
export const subjectColor = (e: Exam, s: ExamSubject): string => MATERIAL_COLORS[Math.max(0, e.subjects.indexOf(s)) % MATERIAL_COLORS.length];

export function alpha(color: string, a: number): string {
  const c = hexRgb(color);
  if (c) return `rgba(${c.join(', ')}, ${a})`;
  const m = /^rgb\(([^)]+)\)$/.exec(color);
  return m ? `rgba(${m[1]}, ${a})` : color;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 幅に入らない文字は「…」で切る */
export function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  const chars = [...text];
  while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxW) chars.pop();
  return chars.join('') + '…';
}

/** グラフに渡すもの */
export interface ChartData {
  exam: Exam;
  prev: Exam | null;
  /** 推移に出すテスト（古い順） */
  series: Exam[];
  view: ExamView;
}

const ROW = 30; // 点数・差の1行の高さ
const LEGEND = 24;

/** 左の科目名の幅 */
function labelWidth(ctx: CanvasRenderingContext2D, names: string[], w: number): number {
  ctx.font = font(13, 500);
  const longest = Math.max(0, ...names.map((n) => ctx.measureText(n).width));
  return Math.round(Math.max(52, Math.min(longest + 14, w * 0.34)));
}

// ---- 点数（横の棒） ----

function scoreRows(e: Exam): ExamSubject[] {
  return filledSubjects(e);
}

/** 点数の棒に出す印（オンで、データが1つでもあるもの） */
function scoreMarks(d: ChartData): { avg: boolean; goal: boolean; prev: boolean } {
  const rows = scoreRows(d.exam);
  return {
    avg: d.view.marks.avg && rows.some((s) => s.avg !== null),
    goal: d.view.marks.goal && rows.some((s) => s.goal !== null),
    prev: d.view.marks.prev && rows.some((s) => prevSubject(d.prev, s)),
  };
}

function scoreHeight(d: ChartData): number {
  if (scoredSubjects(d.exam).length === 0) return 0;
  const m = scoreMarks(d);
  return (m.avg || m.goal || m.prev ? LEGEND : 4) + scoreRows(d.exam).length * ROW + 2;
}

function legendItem(ctx: CanvasRenderingContext2D, x: number, y: number, ink: Ink, kind: 'bar' | 'avg' | 'goal' | 'prev' | 'line' | 'dash' | 'dot', label: string, color = ink.accent): number {
  const cy = y + 8;
  ctx.save();
  if (kind === 'bar') {
    ctx.fillStyle = color;
    roundRect(ctx, x, cy - 4, 16, 8, 4);
    ctx.fill();
  } else if (kind === 'avg') {
    ctx.strokeStyle = ink.text;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 8, cy - 7);
    ctx.lineTo(x + 8, cy + 7);
    ctx.stroke();
  } else if (kind === 'goal') {
    ctx.strokeStyle = ink.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(x + 8, cy - 7);
    ctx.lineTo(x + 8, cy + 7);
    ctx.stroke();
  } else if (kind === 'prev') {
    ctx.strokeStyle = ink.text;
    ctx.fillStyle = ink.card;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x + 8, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    if (kind === 'dash') ctx.setLineDash([4, 3]);
    if (kind === 'dot') ctx.setLineDash([1.5, 3]);
    ctx.beginPath();
    ctx.moveTo(x, cy);
    ctx.lineTo(x + 16, cy);
    ctx.stroke();
  }
  ctx.restore();
  ctx.font = font(11);
  ctx.fillStyle = ink.sub;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 21, cy);
  return x + 21 + ctx.measureText(label).width + 14;
}

function drawScore(ctx: CanvasRenderingContext2D, d: ChartData, x: number, y: number, w: number, ink: Ink): void {
  const e = d.exam;
  const rows = scoreRows(e);
  const m = scoreMarks(d);
  let top = y + 4;
  if (m.avg || m.goal || m.prev) {
    let lx = x;
    lx = legendItem(ctx, lx, y, ink, 'bar', '点数', ink.sub);
    if (m.avg) lx = legendItem(ctx, lx, y, ink, 'avg', '平均点');
    if (m.goal) lx = legendItem(ctx, lx, y, ink, 'goal', '目標');
    if (m.prev) legendItem(ctx, lx, y, ink, 'prev', '前回');
    top = y + LEGEND;
  }
  const names = rows.map((s) => subjectLabel(e, s));
  const lw = labelWidth(ctx, names, w);
  ctx.font = font(14, 700);
  const vw = Math.max(46, ...rows.map((s) => ctx.measureText(s.score === null ? '—' : fmtNum(s.score)).width + (s.max !== 100 ? 30 : 0) + 8));
  const x0 = x + lw;
  const bw = Math.max(40, w - lw - vw - 6);
  rows.forEach((s, i) => {
    const cy = top + i * ROW + ROW / 2;
    // 科目名
    ctx.font = font(13, 500);
    ctx.fillStyle = s.score === null ? ink.faint : ink.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fit(ctx, names[i], lw - 10), x, cy);
    // 棒
    ctx.fillStyle = ink.track;
    roundRect(ctx, x0, cy - 6, bw, 12, 6);
    ctx.fill();
    if (s.score !== null && s.score > 0) {
      ctx.fillStyle = subjectColor(e, s);
      roundRect(ctx, x0, cy - 6, Math.max(12, bw * Math.min(1, s.score / s.max)), 12, 6);
      ctx.fill();
    }
    const at = (v: number) => x0 + bw * Math.min(1, v / s.max);
    // 印：平均点（線）・目標（点線）・前回（丸）
    if (m.avg && s.avg !== null) {
      ctx.save();
      ctx.strokeStyle = ink.dark ? '#ffffff' : '#16171a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(at(s.avg), cy - 10);
      ctx.lineTo(at(s.avg), cy + 10);
      ctx.stroke();
      ctx.restore();
    }
    if (m.goal && s.goal !== null) {
      ctx.save();
      ctx.strokeStyle = ink.accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(at(s.goal), cy - 11);
      ctx.lineTo(at(s.goal), cy + 11);
      ctx.stroke();
      ctx.restore();
    }
    const p = m.prev ? prevSubject(d.prev, s) : null;
    if (p && p.score !== null) {
      ctx.save();
      ctx.strokeStyle = ink.text;
      ctx.fillStyle = ink.card;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x0 + bw * Math.min(1, p.score / s.max), cy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // 点数
    ctx.textAlign = 'right';
    let rx = x + w;
    if (s.max !== 100 && s.score !== null) {
      ctx.font = font(11);
      ctx.fillStyle = ink.sub;
      const of = `/${fmtNum(s.max)}`;
      ctx.fillText(of, rx, cy + 1);
      rx -= ctx.measureText(of).width + 1;
    }
    ctx.font = font(14, 700);
    const met = s.score !== null && s.goal !== null && s.score >= s.goal;
    ctx.fillStyle = s.score === null ? ink.faint : met ? ink.pos : ink.text;
    ctx.fillText(s.score === null ? '—' : fmtNum(s.score), rx, cy);
  });
}

// ---- 差（真ん中から左右に伸びる棒） ----

const DIFF_BY: Record<'vsPrev' | 'vsAvg' | 'vsGoal', 'prev' | 'avg' | 'goal'> = { vsPrev: 'prev', vsAvg: 'avg', vsGoal: 'goal' };

function niceScale(v: number): number {
  for (const s of [5, 10, 15, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 500, 1000]) if (v <= s) return s;
  return Math.ceil(v / 100) * 100;
}

function diffHeight(d: ChartData, id: 'vsPrev' | 'vsAvg' | 'vsGoal'): number {
  const rows = diffRows(d.exam, d.prev, DIFF_BY[id]);
  return rows.length ? rows.length * ROW + 20 : 0;
}

function drawDiff(ctx: CanvasRenderingContext2D, d: ChartData, id: 'vsPrev' | 'vsAvg' | 'vsGoal', x: number, y: number, w: number, ink: Ink): void {
  const rows = diffRows(d.exam, d.prev, DIFF_BY[id]);
  const lw = labelWidth(ctx, rows.map((r) => r.label), w);
  const scale = niceScale(Math.max(1, ...rows.map((r) => Math.abs(r.diff))));
  const room = 40; // 数字のぶん
  const half = Math.max(20, (w - lw - room * 2) / 2);
  const cx = x + lw + room + half;
  const bottom = y + rows.length * ROW;
  // 0 の線と目盛り
  ctx.save();
  ctx.strokeStyle = ink.grid;
  ctx.lineWidth = 1;
  for (const k of [-1, -0.5, 0.5, 1]) {
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(cx + half * k, y);
    ctx.lineTo(cx + half * k, bottom);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = ink.sub;
  ctx.beginPath();
  ctx.moveTo(cx, y);
  ctx.lineTo(cx, bottom);
  ctx.stroke();
  ctx.restore();
  ctx.font = font(10);
  ctx.fillStyle = ink.faint;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.fillText('0', cx, bottom + 5);
  ctx.fillText(`−${scale}`, cx - half, bottom + 5);
  ctx.fillText(`+${scale}`, cx + half, bottom + 5);
  rows.forEach((r, i) => {
    const cy = y + i * ROW + ROW / 2;
    ctx.font = font(13, 500);
    ctx.fillStyle = ink.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fit(ctx, r.label, lw - 10), x, cy);
    const len = (half * Math.min(Math.abs(r.diff), scale)) / scale;
    const color = r.diff > 0 ? ink.pos : r.diff < 0 ? ink.neg : ink.sub;
    if (len > 0) {
      ctx.fillStyle = color;
      roundRect(ctx, r.diff > 0 ? cx : cx - len, cy - 7, Math.max(3, len), 14, 3);
      ctx.fill();
    }
    ctx.font = font(13, 700);
    ctx.fillStyle = color;
    ctx.textAlign = r.diff < 0 ? 'right' : 'left';
    ctx.fillText(fmtDiff(r.diff), r.diff < 0 ? cx - len - 6 : cx + len + 6, cy);
  });
}

// ---- バランス（レーダー） ----

function radarSize(w: number): number {
  return Math.min(w, 330);
}

function radarHeight(d: ChartData, w: number): number {
  return scoredSubjects(d.exam).length >= 3 ? radarSize(w) + LEGEND : 0;
}

function drawRadar(ctx: CanvasRenderingContext2D, d: ChartData, x: number, y: number, w: number, ink: Ink): void {
  const e = d.exam;
  const list = scoredSubjects(e);
  const n = list.length;
  const size = radarSize(w);
  const cx = x + w / 2;
  const cy = y + size / 2;
  const R = size / 2 - 34;
  const ang = (i: number) => -Math.PI / 2 + (i * Math.PI * 2) / n;
  const pt = (i: number, r: number): [number, number] => [cx + Math.cos(ang(i)) * R * r, cy + Math.sin(ang(i)) * R * r];
  // 網
  ctx.save();
  ctx.strokeStyle = ink.grid;
  ctx.lineWidth = 1;
  for (const r of [0.25, 0.5, 0.75, 1]) {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const [px, py] = pt(i, r);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  for (let i = 0; i < n; i++) {
    const [px, py] = pt(i, 1);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.stroke();
  }
  ctx.restore();
  // 網の目盛り（科目名とかぶらないように、1つ目と2つ目の科目のあいだに）
  ctx.font = font(9);
  ctx.fillStyle = ink.faint;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const mid = ang(0) + Math.PI / n;
  for (const r of [0.5, 1]) ctx.fillText(`${r * 100}%`, cx + Math.cos(mid) * R * r * 0.92, cy + Math.sin(mid) * R * r * 0.92);

  const poly = (rates: (number | null)[], stroke: string, fill: string | null, dash: number[], lw: number) => {
    const pts = rates.map((r, i) => (r === null ? null : pt(i, Math.min(1, r)))).filter((p): p is [number, number] => !!p);
    if (pts.length < 3) return;
    ctx.save();
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.setLineDash(dash);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.restore();
  };
  const showAvg = d.view.radar.avg && list.filter((s) => s.avg !== null).length >= 3;
  const prevRates = list.map((s) => {
    const p = prevSubject(d.prev, s);
    return p && p.score !== null ? p.score / p.max : null;
  });
  const showPrev = d.view.radar.prev && prevRates.filter((r) => r !== null).length >= 3;
  if (showAvg) poly(list.map((s) => (s.avg === null ? null : s.avg / s.max)), ink.sub, null, [4, 3], 1.5);
  if (showPrev) poly(prevRates, ink.dark ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.6)', null, [1.5, 3], 1.8);
  poly(list.map((s) => (s.score ?? 0) / s.max), ink.accent, alpha(ink.accent, 0.22), [], 2.2);
  // 点と科目名
  list.forEach((s, i) => {
    const [px, py] = pt(i, Math.min(1, (s.score ?? 0) / s.max));
    ctx.fillStyle = subjectColor(e, s);
    ctx.beginPath();
    ctx.arc(px, py, 3.5, 0, Math.PI * 2);
    ctx.fill();
    const [lx, ly] = pt(i, 1);
    const dx = lx - cx;
    const dy = ly - cy;
    const tx = lx + (Math.abs(dx) < 4 ? 0 : Math.sign(dx) * 6);
    const ty = ly + (Math.abs(dy) < 4 ? 0 : Math.sign(dy) * 10);
    ctx.textAlign = Math.abs(dx) < 4 ? 'center' : dx > 0 ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.font = font(11, 500);
    ctx.fillStyle = ink.text;
    const label = fit(ctx, subjectLabel(e, s), 74);
    ctx.fillText(label, tx, ty - 6);
    ctx.font = font(10);
    ctx.fillStyle = ink.sub;
    ctx.fillText(`${Math.round(((s.score ?? 0) / s.max) * 100)}%`, tx, ty + 7);
  });
  // 説明
  let lx = x + Math.max(0, (w - 220) / 2);
  const ly = y + size;
  lx = legendItem(ctx, lx, ly, ink, 'line', '今回', ink.accent);
  if (showAvg) lx = legendItem(ctx, lx, ly, ink, 'dash', '平均点', ink.sub);
  if (showPrev) legendItem(ctx, lx, ly, ink, 'dot', '前回', ink.dark ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.6)');
}

// ---- 推移（折れ線） ----

const TREND_PLOT = 150;
const TREND_LABEL = 38;

interface TrendLine {
  name: string;
  color: string;
  values: (number | null)[];
}

function trendLines(d: ChartData): TrendLine[] {
  if (d.view.trend === 'total') {
    // 色は描くときにテーマの色にする
    return [{ name: '合計の得点率', color: '', values: d.series.map((x) => totals(x).rate) }];
  }
  return scoredSubjects(d.exam).map((s) => {
    const n = normName(s.name);
    return {
      name: subjectLabel(d.exam, s),
      color: subjectColor(d.exam, s),
      values: d.series.map((x) => {
        const hit = x.id === d.exam.id ? s : x.subjects.find((p) => p.score !== null && n !== '' && normName(p.name) === n);
        return hit && hit.score !== null ? hit.score / hit.max : null;
      }),
    };
  });
}

function trendLegendRows(ctx: CanvasRenderingContext2D, lines: TrendLine[], w: number): { line: TrendLine; x: number; row: number }[] {
  ctx.font = font(11);
  const out: { line: TrendLine; x: number; row: number }[] = [];
  let x = 0;
  let row = 0;
  for (const l of lines) {
    const iw = 21 + ctx.measureText(l.name).width + 14;
    if (x > 0 && x + iw > w) {
      x = 0;
      row++;
    }
    out.push({ line: l, x, row });
    x += iw;
  }
  return out;
}

function trendHeight(ctx: CanvasRenderingContext2D, d: ChartData, w: number): number {
  if (d.series.length < 2) return 0;
  const lines = trendLines(d);
  // 線が1本も引けない（科目ごとで、今回の点数がまだ）ときは出さない
  if (!lines.some((l) => l.values.filter((v) => v !== null).length > 0)) return 0;
  const base = 12 + TREND_PLOT + TREND_LABEL;
  if (d.view.trend === 'total') return base;
  const rows = trendLegendRows(ctx, lines, w);
  return base + 6 + ((rows.at(-1)?.row ?? 0) + 1) * 20;
}

function drawTrend(ctx: CanvasRenderingContext2D, d: ChartData, x: number, y: number, w: number, ink: Ink): void {
  const lines = trendLines(d);
  if (d.view.trend === 'total') lines[0].color = ink.accent;
  const all = lines.flatMap((l) => l.values).filter((v): v is number => v !== null);
  const min = Math.min(...all) * 100;
  const lo = Math.max(0, Math.min(60, Math.floor((min - 5) / 10) * 10));
  const span = 100 - lo;
  const step = span <= 40 ? 10 : span <= 80 ? 20 : 25;
  const top = y + 12;
  const left = x + 34;
  const pw = w - 34;
  const yOf = (r: number) => top + TREND_PLOT - ((Math.max(lo, Math.min(100, r * 100)) - lo) / span) * TREND_PLOT;
  const n = d.series.length;
  const xOf = (i: number) => left + (i + 0.5) * (pw / n);
  // 目盛り
  ctx.font = font(10);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const ticks: number[] = [];
  for (let v = lo; v < 100 - step / 2; v += step) ticks.push(v);
  ticks.push(100);
  for (const v of ticks) {
    const yy = top + TREND_PLOT - ((v - lo) / span) * TREND_PLOT;
    ctx.strokeStyle = ink.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, yy);
    ctx.lineTo(x + w, yy);
    ctx.stroke();
    ctx.fillStyle = ink.faint;
    ctx.fillText(`${v}%`, left - 6, yy);
  }
  // 下のテストの名前と日付
  const cell = pw / n;
  d.series.forEach((t, i) => {
    const cur = t.id === d.exam.id;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(11, cur ? 700 : 400);
    ctx.fillStyle = cur ? ink.text : ink.sub;
    ctx.fillText(fit(ctx, t.title.trim() || 'テスト', cell - 4), xOf(i), top + TREND_PLOT + 8);
    ctx.font = font(10);
    ctx.fillStyle = ink.faint;
    ctx.fillText(fmtDateShort(t.date), xOf(i), top + TREND_PLOT + 23);
  });
  // 線
  const curIdx = d.series.findIndex((t) => t.id === d.exam.id);
  for (const l of lines) {
    ctx.save();
    ctx.strokeStyle = l.color;
    ctx.lineWidth = d.view.trend === 'total' ? 2.5 : 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let pen = false;
    l.values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      if (!pen) ctx.moveTo(xOf(i), yOf(v));
      else ctx.lineTo(xOf(i), yOf(v));
      pen = true;
    });
    ctx.stroke();
    ctx.restore();
    l.values.forEach((v, i) => {
      if (v === null) return;
      const big = d.view.trend === 'total' && i === curIdx;
      ctx.fillStyle = l.color;
      ctx.beginPath();
      ctx.arc(xOf(i), yOf(v), big ? 5.5 : d.view.trend === 'total' ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (big) {
        ctx.strokeStyle = ink.card;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (d.view.trend === 'total') {
        ctx.font = font(11, big ? 700 : 500);
        ctx.fillStyle = big ? ink.text : ink.sub;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${Math.round(v * 100)}%`, xOf(i), yOf(v) - 8);
      }
    });
  }
  if (d.view.trend === 'each') {
    const ly = top + TREND_PLOT + TREND_LABEL + 6;
    for (const it of trendLegendRows(ctx, lines, w)) legendItem(ctx, x + it.x, ly + it.row * 20, ink, 'line', it.line.name, it.line.color);
  }
}

// ---- まとめ ----

/** グラフの高さ（0 ならデータが足りないので出さない） */
export function chartHeight(ctx: CanvasRenderingContext2D, id: ChartId, d: ChartData, w: number): number {
  switch (id) {
    case 'score':
      return scoreHeight(d);
    case 'radar':
      return radarHeight(d, w);
    case 'trend':
      return trendHeight(ctx, d, w);
    default:
      return diffHeight(d, id);
  }
}

export function drawChart(ctx: CanvasRenderingContext2D, id: ChartId, d: ChartData, x: number, y: number, w: number, ink: Ink): void {
  ctx.save();
  switch (id) {
    case 'score':
      drawScore(ctx, d, x, y, w, ink);
      break;
    case 'radar':
      drawRadar(ctx, d, x, y, w, ink);
      break;
    case 'trend':
      drawTrend(ctx, d, x, y, w, ink);
      break;
    default:
      drawDiff(ctx, d, id, x, y, w, ink);
  }
  ctx.restore();
}

/** データが足りないときの説明（画面だけ。画像には入れない） */
export function emptyReason(id: ChartId, d: ChartData): string {
  switch (id) {
    case 'score':
      return '点数を入れると出ます';
    case 'radar':
      return '3科目以上の点数を入れると出ます';
    case 'vsPrev':
      return d.prev ? '前回のテストと同じ名前の科目に点数を入れると出ます' : '前のテストがあると出ます（日付が前のテスト）';
    case 'vsAvg':
      return '平均点を入れると出ます（表の「平均点」の列）';
    case 'vsGoal':
      return '目標を入れると出ます（表の「目標」の列）';
    case 'trend':
      return d.view.trend === 'each' && d.series.length >= 2 ? '点数を入れると出ます' : 'テストが2回分以上になると出ます';
  }
}
