// 人の統計の「1日の詳細」（2026-11-30、ユーザーの希望）。
// メンバー文書の logs（直近2週間の記録の写し）から、自分の統計の1日の詳細と同じもの
// （記録・こなした数・平均・最長、時間帯／ごとのグラフ、記録の一覧）を出す。

import { countsAsRecord, leaveTotal, type Mode, type Session } from '../../engine';
import { logSessions } from '../../cloud/model';
import type { Member } from '../../cloud/groups';
import { dayDetail, fmtAxis, hourly, type DayDetail } from '../../summary';
import { HOUR, MIN, fmtHM, fmtLap, pad2 } from '../../time';
import { DEFAULT_UNIT, count, nth, one, range, unitById, type Unit } from '../../units';
import { esc } from '../../ui/dom';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const HOUR_H = 90;
const LONG_LAP = 1.5;
const NO_MAT = '#d9d9d9';

const MODE_NAMES: Record<Mode, string> = {
  timer: 'タイマー（カウントダウン）',
  timerUp: 'タイマー（カウントアップ）',
  stopwatch: 'ストップウォッチ',
  pomoCycle: 'ポモドーロ',
  manual: '手入力',
};

export type MemberDayTab = 'hour' | 'lap';

const fmtClock = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getHours()}:${pad2(d.getMinutes())}`;
};

/** '2026-11-27' の1日の始まり（見ている人の「1日の区切り」で） */
export function dayStartOf(key: string, boundaryMin: number): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime() + boundaryMin * MIN;
}

/** その日のその人の記録と、教材の名前・色・数え方を引くもの */
function dayOf(m: Member, key: string) {
  const sessions: Session[] = logSessions(m.logs?.[key] ?? []);
  const units = new Map<string, Unit>();
  for (const x of m.logs?.[key] ?? []) if (x.u) units.set(x.k === '_' ? '' : x.k, unitById(x.u));
  const info = (k: string): { n: string; c: string } => {
    if (!k) return { n: '教材なし', c: NO_MAT };
    const here = m.mats?.[key]?.[k];
    if (here) return { n: here.n, c: here.c };
    for (const day of Object.values(m.mats ?? {})) if (day[k]) return { n: day[k].n, c: day[k].c };
    return { n: '教材', c: NO_MAT };
  };
  const unitOf = (k: string | undefined): Unit => units.get(k ?? '') ?? DEFAULT_UNIT;
  return { sessions, info, unitOf };
}

/** その日の数え方が全部同じならそれ、混ざっていれば null */
function commonOf(keys: string[], unitOf: (k: string) => Unit): Unit | null {
  const set = new Set(keys.map((k) => unitOf(k).id));
  return set.size === 1 ? unitById([...set][0]) : null;
}

function hourHtml(hours: Map<string, number>[], start: number, color: (k: string) => string, order: (k: string) => number): string {
  const firstHour = new Date(start).getHours();
  const y = (ms: number) => (ms / HOUR) * HOUR_H;
  const lines = [0, 30 * MIN, HOUR]
    .map((ms) => `<div class="grid-line" style="bottom:${y(ms)}px"><span>${ms === 0 ? '0' : fmtAxis(ms, 'm')}</span></div>`)
    .join('');
  const bars = hours
    .map((m, i) => {
      const total = [...m.values()].reduce((a, b) => a + b, 0);
      const segs = [...m.entries()]
        .filter(([, ms]) => ms >= 1000)
        .sort((a, b) => order(a[0]) - order(b[0]))
        .map(([key, ms]) => `<div class="hour-seg" style="flex-grow:${ms};background:${esc(color(key))}"></div>`)
        .join('');
      const hour = (firstHour + i) % 24;
      return `<button type="button" class="hour" data-h="${i}" aria-label="${hour}時台 ${fmtHM(total)}">
        ${total >= MIN ? `<div class="hour-bar" style="height:${Math.min(HOUR_H, y(total)).toFixed(1)}px">${segs}</div>` : ''}
      </button>`;
    })
    .join('');
  const labels = hours.map((_, i) => `<span>${i % 6 === 0 ? `${(firstHour + i) % 24}時` : ''}</span>`).join('');
  return `
    <div class="hour-chart">
      <div class="plot hour-plot" style="height:${HOUR_H}px">${lines}<div class="hours">${bars}</div></div>
      <div class="hour-labels">${labels}</div>
    </div>
    <div class="hour-caption">棒をタップすると、その時間帯の内訳が出ます</div>`;
}

function lapHtml(d: DayDetail, unitOf: (k: string) => Unit, per: string): string {
  if (d.laps.length === 0 || !d.lapMaxMs || !d.lapAvgMs) return `<div class="empty">この日は next を押した記録がありません</div>`;
  const max = d.lapMaxMs;
  const avg = d.lapAvgMs;
  const bars = d.laps
    .map((l, i) => {
      const long = d.laps.length >= 3 && l.ms >= avg * LONG_LAP;
      const prev = d.laps[i - 1];
      const gap = prev && (prev.session !== l.session || prev.material !== l.material) ? ' gap' : '';
      return `<button type="button" class="lap-bar${long ? ' long' : ''}${gap}" style="height:${Math.max(2, (l.ms / max) * 100).toFixed(1)}%"
        data-i="${i}" aria-label="${nth(l.no, unitOf(l.material))} ${fmtLap(l.ms)}"></button>`;
    })
    .join('');
  const one1 = new Set(d.laps.map((l) => l.material)).size === 1;
  const u0 = unitOf(d.laps[0].material);
  return `
    <div class="lap-chart-wrap">
      <div class="avg-line" style="bottom:${((avg / max) * 100).toFixed(1)}%"><span>平均</span></div>
      <div class="lap-chart">${bars}</div>
    </div>
    ${one1 ? `<div class="lap-range"><span>${nth(d.laps[0].no, u0)}</span><span>${nth(d.laps[d.laps.length - 1].no, u0)}</span></div>` : ''}
    <div class="lap-caption">棒をタップすると、その時間が出ます</div>
    <div class="lap-legend">1本が${per}（途中で終えて分かれたものも合計）。点線は平均、平均の1.5倍以上は赤</div>`;
}

function sessionHtml(s: Session, name: string, u: Unit): string {
  const parts = s.material ? [name, MODE_NAMES[s.mode] ?? ''] : [MODE_NAMES[s.mode] ?? ''];
  if (s.laps.length > 0) {
    parts.push(range(s.firstLap, s.firstLap + s.laps.length - 1, u));
    parts.push(count(s.laps.length, u));
    if (s.laps.length > 1) parts.push(`${one(u)}の平均${fmtLap(s.studyMs / s.laps.length)}`);
  }
  if (s.leaves?.length) parts.push(`離脱${s.leaves.length}回（${fmtHM(leaveTotal(s.leaves))}）`);
  return `
    <div class="sess">
      <div class="sess-top"><span>${fmtClock(s.start)}〜${fmtClock(s.end)}</span><span>${fmtHM(s.studyMs)}</span></div>
      <div class="sess-sub"><span>${esc(parts.filter(Boolean).join(' · '))}</span></div>
    </div>`;
}

/** その日の詳細のカード */
export function memberDayHtml(m: Member, key: string, boundaryMin: number, tab: MemberDayTab): string {
  const [y, mo, da] = key.split('-').map(Number);
  const date = `${mo}月${da}日（${WEEKDAYS[new Date(y, mo - 1, da).getDay()]}）`;
  const total = m.days?.[key] ?? 0;
  const head = `
    <div class="detail-head">
      <span class="detail-date">${date}</span>
      <span class="detail-total">${fmtHM(total)}</span>
    </div>`;
  const wrap = (inner: string) => `<section class="detail mem-day" aria-label="${date}の詳細">${head}${inner}</section>`;
  if (!m.logs) {
    return wrap(`<div class="empty">この人のアプリが新しくなると、1日の詳細（時間帯や記録の一覧）が見られます</div>`);
  }
  const { sessions, info, unitOf } = dayOf(m, key);
  if (sessions.length === 0) return wrap(`<div class="empty">この日の記録はありません</div>`);

  const d = dayDetail(sessions);
  const withLaps = sessions.filter((s) => s.laps.length > 0).map((s) => s.material ?? '');
  const u = withLaps.length ? commonOf(withLaps, unitOf) : null;
  const leaves = sessions.flatMap((s) => s.leaves ?? []);
  const stats = `
    <div class="detail-stats">
      <div><span class="label">記録</span><span class="value">${sessions.filter(countsAsRecord).length}回</span></div>
      <div><span class="label">${u ? u.countLabel : 'こなした数'}</span><span class="value">${u ? count(d.laps.length, u) : d.laps.length}</span></div>
      <div><span class="label">平均</span><span class="value">${d.lapAvgMs === null ? '—' : fmtLap(d.lapAvgMs)}</span></div>
      <div><span class="label">最長</span><span class="value">${d.lapMaxMs === null ? '—' : fmtLap(d.lapMaxMs)}</span></div>
    </div>
    ${leaves.length ? `<div class="leave-line"><span>離脱</span><span>${leaves.length}回・合計${fmtHM(leaveTotal(leaves))}</span></div>` : ''}`;
  const per = u ? one(u) : '1つ';
  const tabs = `
    <div class="seg detail-tabs" role="group" aria-label="グラフの種類">
      <button type="button" data-mtab="hour" aria-pressed="${tab === 'hour'}">時間帯</button>
      <button type="button" data-mtab="lap" aria-pressed="${tab === 'lap'}">${per}ごと</button>
    </div>`;
  const order = new Map(d.byMaterial.map((x, i) => [x.key, i]));
  const chart =
    tab === 'hour'
      ? hourHtml(
          hourly(sessions, dayStartOf(key, boundaryMin)),
          dayStartOf(key, boundaryMin),
          (k) => info(k).c,
          (k) => order.get(k) ?? 99,
        ) +
        `<div class="legend">${d.byMaterial
          .map(
            (x) => `
        <div class="legend-item">
          <span class="legend-name"><i style="background:${esc(info(x.key).c)}"></i>${esc(info(x.key).n)}</span>
          <span class="legend-value">${fmtHM(x.ms)}</span>
        </div>`,
          )
          .join('')}</div>`
      : lapHtml(d, unitOf, per);
  return wrap(`${stats}${tabs}${chart}
    <div class="sess-list">${sessions.map((s) => sessionHtml(s, info(s.material ?? '').n, unitOf(s.material ?? ''))).join('')}</div>`);
}

/** 棒を押したときの説明と、グラフの切り替え */
export function bindMemberDay(root: HTMLElement, m: Member, key: string, boundaryMin: number, onTab: (t: MemberDayTab) => void): void {
  root.querySelectorAll<HTMLElement>('[data-mtab]').forEach((b) => {
    b.onclick = () => onTab(b.dataset.mtab as MemberDayTab);
  });
  if (!m.logs?.[key]?.length) return;
  const { sessions, info, unitOf } = dayOf(m, key);
  const start = dayStartOf(key, boundaryMin);
  const hours = hourly(sessions, start);
  const firstHour = new Date(start).getHours();
  const hourCaption = root.querySelector('.hour-caption');
  root.querySelectorAll<HTMLElement>('.hour').forEach((b) => {
    b.onclick = () => {
      root.querySelectorAll('.hour.sel').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      const h = hours[Number(b.dataset.h)];
      const total = [...h.values()].reduce((a, x) => a + x, 0);
      const parts = [...h.entries()]
        .filter(([, ms]) => ms >= MIN)
        .sort((a, x) => x[1] - a[1])
        .map(([k, ms]) => `${info(k).n} ${fmtHM(ms)}`);
      const hour = (firstHour + Number(b.dataset.h)) % 24;
      if (hourCaption) {
        hourCaption.textContent =
          total < MIN ? `${hour}時台 記録なし` : `${hour}時台 ${fmtHM(total)}${parts.length > 1 ? `（${parts.join('・')}）` : ''}`;
      }
    };
  });
  const d = dayDetail(sessions);
  const caption = root.querySelector('.lap-caption');
  root.querySelectorAll<HTMLElement>('.lap-bar').forEach((b) => {
    b.onclick = () => {
      root.querySelectorAll('.lap-bar.sel').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      const l = d.laps[Number(b.dataset.i)];
      const diff = d.lapAvgMs === null ? 0 : l.ms - d.lapAvgMs;
      const vs = Math.abs(diff) < 1000 ? '平均くらい' : `平均より${diff > 0 ? '+' : '−'}${fmtLap(Math.abs(diff))}`;
      const split = l.parts > 1 ? `${l.parts}回に分けて・` : '';
      if (caption) caption.textContent = `${nth(l.no, unitOf(l.material))} ${fmtLap(l.ms)}（${split}${vs}）`;
    };
  });
}
