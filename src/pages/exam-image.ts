// 定期テストの振り返りを1枚の画像（PNG）にする。すべてこの端末の中で描く（どこにも送らない）。
// 見出し → まとめの数字 → 点数の表 → グラフ（表示しているもの）→ 振り返り の順。

import {
  diffRows,
  fmtDateLong,
  fmtDiff,
  fmtNum,
  fmtRate,
  filledSubjects,
  prevSubject,
  subjectLabel,
  totals,
  type Exam,
  type ExamView,
} from '../exams';
import { chartHeight, drawChart, fit, font, roundRect, subjectColor, type ChartData, type Ink } from '../ui/examcharts';
import { CHART_NAMES } from '../exams';

const W = 540; // 画像の幅（論理）。2倍で書き出す → 1080px
const PAD = 26;
const INNER = W - PAD * 2;

/** 文字を幅で折り返す（日本語は1文字ずつ。句読点は行の頭に来ないように） */
export function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  const NO_HEAD = '、。，．,.)）」』】!！?？ー〜ぁぃぅぇぉっゃゅょァィゥェォッャュョ';
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of [...para]) {
      if (line && ctx.measureText(line + ch).width > maxW && !NO_HEAD.includes(ch)) {
        out.push(line);
        line = ch;
      } else line += ch;
    }
    out.push(line);
  }
  // 最後の空行は詰める
  while (out.length > 1 && out.at(-1) === '') out.pop();
  return out;
}

/** まとめの数字（4つ） */
export interface Tile {
  label: string;
  value: string;
  unit: string;
  tone?: 'pos' | 'neg';
}

export function summaryTiles(e: Exam, prev: Exam | null): Tile[] {
  const t = totals(e);
  const tiles: Tile[] = [
    { label: '合計点', value: t.count ? fmtNum(t.score) : '—', unit: t.count ? `/ ${fmtNum(t.max)}` : '' },
    { label: '得点率', value: t.rate === null ? '—' : fmtRate(t.rate), unit: '' },
    { label: '1科目あたり', value: t.mean === null ? '—' : t.mean.toFixed(1), unit: t.mean === null ? '' : '点' },
  ];
  const pd = diffRows(e, prev, 'prev');
  if (pd.length) {
    const s = pd.reduce((a, r) => a + r.diff, 0);
    tiles.push({ label: '前回比', value: fmtDiff(s), unit: `${pd.length}科目で`, tone: s > 0 ? 'pos' : s < 0 ? 'neg' : undefined });
  } else if (t.goalSum !== null) {
    const s = t.goalOwn - t.goalSum;
    tiles.push({ label: '目標との差', value: fmtDiff(s), unit: '合計', tone: s >= 0 ? 'pos' : 'neg' });
  } else if (t.avgSum !== null) {
    const s = t.avgOwn - t.avgSum;
    tiles.push({ label: '平均点との差', value: fmtDiff(s), unit: '合計', tone: s >= 0 ? 'pos' : 'neg' });
  } else {
    tiles.push({ label: '科目', value: String(filledSubjects(e).length), unit: t.count ? `${t.count}科目に点数` : '点数はまだ' });
  }
  return tiles;
}

interface Opts {
  exam: Exam;
  prev: Exam | null;
  series: Exam[];
  view: ExamView;
  ink: Ink;
}

/** 描いて、使った高さを返す（ctx が小さいキャンバスなら、高さを測るだけになる） */
function paint(ctx: CanvasRenderingContext2D, o: Opts, height: number): number {
  const { exam: e, prev, ink, view } = o;
  const img = view.img;
  ctx.fillStyle = ink.bg;
  ctx.fillRect(0, 0, W, height);
  // いちばん上の細い帯（テーマの色）
  ctx.fillStyle = ink.accent;
  ctx.fillRect(0, 0, W, 5);

  let y = PAD + 4;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = font(12, 700);
  ctx.fillStyle = ink.accent;
  ctx.fillText('定期テスト 振り返り', PAD, y + 10);
  ctx.textAlign = 'right';
  ctx.font = font(11, 600);
  ctx.fillStyle = ink.faint;
  ctx.fillText('グミ勉', W - PAD, y + 10);
  y += 24;

  // テストの名前（2行まで）
  ctx.textAlign = 'left';
  ctx.font = font(25, 700);
  ctx.fillStyle = ink.text;
  const title = e.title.trim() || 'テスト';
  const lines = wrapLines(ctx, title, INNER).slice(0, 2);
  for (const l of lines) {
    y += 32;
    ctx.fillText(l, PAD, y);
  }
  const meta = [fmtDateLong(e.date), e.rank.trim() ? `順位 ${e.rank.trim()}` : ''].filter(Boolean).join('　');
  if (meta) {
    y += 24;
    ctx.font = font(13);
    ctx.fillStyle = ink.sub;
    ctx.fillText(meta, PAD, y);
  }
  y += 20;

  // まとめの数字
  const tiles = summaryTiles(e, prev);
  const gap = 8;
  const tw = (INNER - gap * (tiles.length - 1)) / tiles.length;
  const th = 74;
  tiles.forEach((t, i) => {
    const tx = PAD + i * (tw + gap);
    ctx.fillStyle = ink.card;
    roundRect(ctx, tx, y, tw, th, 14);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = font(11);
    ctx.fillStyle = ink.sub;
    ctx.fillText(t.label, tx + 12, y + 21);
    ctx.font = font(23, 700);
    ctx.fillStyle = t.tone === 'pos' ? ink.pos : t.tone === 'neg' ? ink.neg : ink.text;
    const v = fit(ctx, t.value, tw - 20);
    ctx.fillText(v, tx + 12, y + 50);
    ctx.font = font(10.5);
    ctx.fillStyle = ink.faint;
    ctx.fillText(fit(ctx, t.unit, tw - 20), tx + 12, y + 65);
  });
  y += th + 26;

  const section = (label: string) => {
    ctx.textAlign = 'left';
    ctx.font = font(15, 700);
    ctx.fillStyle = ink.text;
    ctx.fillText(label, PAD + 2, y + 14);
    y += 26;
  };

  // 点数の表
  const rows = filledSubjects(e);
  if (img.table && rows.length) {
    section('点数');
    const hasAvg = rows.some((s) => s.avg !== null);
    const hasGoal = rows.some((s) => s.goal !== null);
    const hasPrev = rows.some((s) => s.score !== null && prevSubject(prev, s));
    const cols: { key: string; label: string; w: number }[] = [{ key: 'score', label: '点数', w: 74 }];
    if (hasAvg) cols.push({ key: 'avg', label: '平均点', w: 58 });
    if (hasGoal) cols.push({ key: 'goal', label: '目標', w: 54 });
    if (hasPrev) cols.push({ key: 'prev', label: '前回比', w: 60 });
    const nameW = INNER - cols.reduce((a, c) => a + c.w, 0);
    const RH = 34;
    const tableH = 28 + rows.length * RH + 40;
    ctx.fillStyle = ink.card;
    roundRect(ctx, PAD, y, INNER, tableH, 14);
    ctx.fill();
    // 見出し
    ctx.font = font(11);
    ctx.fillStyle = ink.sub;
    ctx.textAlign = 'left';
    ctx.fillText('科目', PAD + 14, y + 19);
    let cx = PAD + nameW;
    for (const c of cols) {
      ctx.textAlign = 'right';
      ctx.fillText(c.label, cx + c.w - 12, y + 19);
      cx += c.w;
    }
    let ry = y + 28;
    rows.forEach((s, i) => {
      if (i % 2 === 0) {
        ctx.fillStyle = ink.dark ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.03)';
        ctx.fillRect(PAD, ry, INNER, RH);
      }
      const mid = ry + RH / 2;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = subjectColor(e, s);
      ctx.beginPath();
      ctx.arc(PAD + 18, mid, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.font = font(14, 500);
      ctx.fillStyle = ink.text;
      ctx.fillText(fit(ctx, subjectLabel(e, s), nameW - 40), PAD + 30, mid);
      let x = PAD + nameW;
      for (const c of cols) {
        const right = x + c.w - 12;
        ctx.textAlign = 'right';
        if (c.key === 'score') {
          let rx = right;
          if (s.max !== 100 && s.score !== null) {
            ctx.font = font(11);
            ctx.fillStyle = ink.sub;
            const of = `/${fmtNum(s.max)}`;
            ctx.fillText(of, rx, mid + 1);
            rx -= ctx.measureText(of).width + 1;
          }
          const met = s.score !== null && s.goal !== null && s.score >= s.goal;
          ctx.font = font(16, 700);
          ctx.fillStyle = s.score === null ? ink.faint : met ? ink.pos : ink.text;
          ctx.fillText(s.score === null ? '—' : fmtNum(s.score), rx, mid);
        } else if (c.key === 'avg' || c.key === 'goal') {
          const v = c.key === 'avg' ? s.avg : s.goal;
          ctx.font = font(14);
          ctx.fillStyle = v === null ? ink.faint : ink.sub;
          ctx.fillText(v === null ? '—' : fmtNum(v), right, mid);
        } else {
          const p = prevSubject(prev, s);
          if (p && p.score !== null && s.score !== null) {
            const dd = s.score - p.score;
            ctx.font = font(14, 700);
            ctx.fillStyle = dd > 0 ? ink.pos : dd < 0 ? ink.neg : ink.sub;
            ctx.fillText(fmtDiff(dd), right, mid);
          } else {
            ctx.font = font(14);
            ctx.fillStyle = ink.faint;
            ctx.fillText('—', right, mid);
          }
        }
        x += c.w;
      }
      ry += RH;
    });
    // 合計
    ctx.strokeStyle = ink.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD + 12, ry + 0.5);
    ctx.lineTo(PAD + INNER - 12, ry + 0.5);
    ctx.stroke();
    const mid = ry + 20;
    const t = totals(e);
    ctx.textAlign = 'left';
    ctx.font = font(14, 700);
    ctx.fillStyle = ink.text;
    ctx.fillText('合計', PAD + 14, mid);
    let x = PAD + nameW;
    for (const c of cols) {
      const right = x + c.w - 12;
      ctx.textAlign = 'right';
      if (c.key === 'score' && t.count) {
        ctx.font = font(11);
        ctx.fillStyle = ink.sub;
        const of = `/${fmtNum(t.max)}`;
        ctx.fillText(of, right, mid + 1);
        const ofW = ctx.measureText(of).width;
        ctx.font = font(15, 700);
        ctx.fillStyle = ink.text;
        ctx.fillText(fmtNum(t.score), right - ofW - 1, mid);
      } else if (c.key === 'avg' && t.avgSum !== null) {
        ctx.font = font(13);
        ctx.fillStyle = ink.sub;
        ctx.fillText(fmtNum(t.avgSum), right, mid);
      } else if (c.key === 'goal' && t.goalSum !== null) {
        ctx.font = font(13);
        ctx.fillStyle = ink.sub;
        ctx.fillText(fmtNum(t.goalSum), right, mid);
      } else if (c.key === 'prev') {
        const pd = diffRows(e, prev, 'prev');
        if (pd.length) {
          const s = pd.reduce((a, r) => a + r.diff, 0);
          ctx.font = font(14, 700);
          ctx.fillStyle = s > 0 ? ink.pos : s < 0 ? ink.neg : ink.sub;
          ctx.fillText(fmtDiff(s), right, mid);
        }
      }
      x += c.w;
    }
    ctx.textBaseline = 'alphabetic';
    y += tableH + 26;
  }

  // グラフ（表示しているもので、データがあるもの）
  if (img.charts) {
    const d: ChartData = { exam: e, prev, series: o.series, view };
    const cw = INNER - 28;
    for (const c of view.charts) {
      if (!c.on) continue;
      const h = chartHeight(ctx, c.id, d, cw);
      if (h <= 0) continue;
      section(CHART_NAMES[c.id]);
      ctx.fillStyle = ink.card;
      roundRect(ctx, PAD, y, INNER, h + 28, 14);
      ctx.fill();
      drawChart(ctx, c.id, d, PAD + 14, y + 14, cw, ink);
      y += h + 28 + 26;
    }
  }

  // 振り返り
  const memos = [
    { label: 'よかったこと', text: e.good.trim(), color: ink.pos },
    { label: '反省', text: e.bad.trim(), color: ink.neg },
    { label: '次にやること', text: e.next.trim(), color: ink.accent },
  ].filter((m) => m.text);
  if (img.memo && memos.length) {
    section('振り返り');
    for (const m of memos) {
      ctx.font = font(14);
      const ls = wrapLines(ctx, m.text, INNER - 32);
      const h = 18 + 22 + ls.length * 22 + 10;
      ctx.fillStyle = ink.card;
      roundRect(ctx, PAD, y, INNER, h, 14);
      ctx.fill();
      ctx.fillStyle = m.color;
      roundRect(ctx, PAD + 14, y + 16, 4, 16, 2);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.font = font(13, 700);
      ctx.fillStyle = ink.text;
      ctx.fillText(m.label, PAD + 25, y + 29);
      ctx.font = font(14);
      ctx.fillStyle = ink.text;
      ls.forEach((l, i) => ctx.fillText(l, PAD + 16, y + 18 + 22 + 16 + i * 22));
      y += h + 10;
    }
    y += 16;
  }

  // いちばん下
  ctx.textAlign = 'center';
  ctx.font = font(10.5);
  ctx.fillStyle = ink.faint;
  ctx.fillText('グミ勉で作成', W / 2, y + 6);
  return y + 24;
}

/** 画像を作る（キャンバス）。iPhone のキャンバスの大きさの上限（約1670万ピクセル）を超えないように倍率を下げる */
export function renderExamImage(o: Opts): HTMLCanvasElement {
  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  const h = Math.ceil(paint(probe.getContext('2d')!, o, 1));
  const scale = Math.max(1, Math.min(2, Math.sqrt(16_000_000 / (W * h))));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  paint(ctx, o, h);
  return canvas;
}
