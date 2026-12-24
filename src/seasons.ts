// みんなのイベントのシーズン。「チャプター1 シーズン1」のように数える。
// 決めたシーズンは SEASONS。
// 2026-12-24（ユーザーの指示）：シーズンとランクは 2026-12-31 で終わり。C1S2 が最後で、自動では続かない（下の SEASONS_CLOSE_AT）。

export interface Tier {
  h: number;
  reward: number;
  /** その段階でもらえるタグ（src/tags.ts の id） */
  tag?: string;
}

export interface Season {
  /** 'c1s1'（Firebase の文書の名前と、グミの台帳のキーに使う） */
  id: string;
  chapter: number;
  season: number;
  /** 'チャプター1 シーズン1' */
  name: string;
  /** 'C1S1' */
  short: string;
  /** 始まりと終わりの日（どちらも含む。1日の区切りの設定で数える） */
  start: string;
  end: string;
  days: number;
  /** みんなで何時間 */
  goalH: number;
  tiers: readonly Tier[];
  /** シーズンの名前（'虚空劫灰のプラーナ'）。自動で続くシーズンにはない */
  title?: string;
  /** 英語の副題（はじまりの演出に出す） */
  en?: string;
  /** 見た目（イベントの帯と演出の色）。src/style.css の .season-<look> */
  look?: string;
}

// 2026-11-29 夜に4倍にした（ユーザーの指示。前は 50・100・150・200・300）。前に受け取った人は差額を受け取れる
const TIERS: Tier[] = [
  { h: 100, reward: 200 },
  { h: 300, reward: 400 },
  { h: 600, reward: 600 },
  { h: 1000, reward: 1000 },
  { h: 2000, reward: 2000 },
];

interface Def {
  chapter: number;
  season: number;
  start: string;
  days: number;
  goalH?: number;
  tiers?: Tier[];
  title?: string;
  en?: string;
  look?: string;
}

/** 決めたシーズン（日付の順）。これで全部 */
export const SEASONS: Def[] = [
  {
    chapter: 1,
    season: 1,
    start: '2026-11-28',
    // 2026-12-15、ユーザーの指示「あと7日くらいで終わらせよう」：40日 → 24日（12/21 まで）。目標も 2000 → 1700時間
    days: 24,
    goalH: 1700,
    title: '虚空劫灰のプラーナ',
    en: 'PRANA OF THE VOID AND ASH',
    look: 'kuukou',
    // いちばん上（1700時間。前は2000時間）の報酬に「C1S1」タグ（ユーザーの指示）
    tiers: TIERS.map((t) => (t.h === 2000 ? { ...t, h: 1700, tag: 'c1s1' } : t)),
  },
  // 2026-12-22（ユーザーの指示「シーズン2の名前とアイコンも適当に考えといて」）。名前と紋章は Claude が考えた：
  // 冬（霜天＝霜の降りる冬の空）と、年明け・共通テストに向かう夜明け（黎明）。紋章は雪の結晶と、地平から昇る朝日とオーロラ
  {
    chapter: 1,
    season: 2,
    start: '2026-12-22',
    // 2026-12-24（ユーザーの指示「12/31で閉じる」）：40日 → 9日（12/30 まで）。ラダー3回ぶんでちょうど終わり、
    // 最後の結果（12/31 朝7時ごろ）と報酬の受け取りを、タブが消える前の 12/31 に見られる
    days: 9,
    title: '霜天黎明のアウローラ',
    en: 'AURORA OF FROST AND DAWN',
    look: 'soutei',
  },
];

/** シーズンとランクのタブを消す時刻（日本時間 2027-01-01 0:00） */
export const SEASONS_CLOSE_AT = Date.UTC(2026, 11, 31, 15);
export const seasonsClosed = (now = Date.now()): boolean => now >= SEASONS_CLOSE_AT;
/** 終わったシーズンの報酬を受け取れる最後の日（タブが消えたあとはホームから） */
export const SEASON_CLAIM_UNTIL = '2027-01-31';

const DEFAULT_GOAL_H = 2000;

/** '2026-11-28' の n 日後 */
// ---- 週間・月間のランキング（2026-12-02、ユーザーの希望。events/{id}/users に入れる） ----

/** その日の週（月曜はじまり。全員そろえるので、週の始まりの設定は使わない）の id：'w20261130' */
export function weekBoardId(day: string): string {
  const d = new Date(`${day}T12:00:00`);
  const back = (d.getDay() + 6) % 7;
  return `w${addDayKey(day, -back).replace(/-/g, '')}`;
}

/** その日の月の id：'m202612' */
export const monthBoardId = (day: string): string => `m${day.slice(0, 4)}${day.slice(5, 7)}`;

/** 週・月の id に入る日か */
export function inBoard(id: string, day: string): boolean {
  if (id.startsWith('w')) return weekBoardId(day) === id;
  if (id.startsWith('m')) return monthBoardId(day) === id;
  return false;
}

/** 週・月の id の期間（表示用：'12/1〜12/7'） */
export function boardRange(id: string): string {
  if (id.startsWith('w')) {
    const start = `${id.slice(1, 5)}-${id.slice(5, 7)}-${id.slice(7, 9)}`;
    const end = addDayKey(start, 6);
    const f = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
    return `${f(start)}〜${f(end)}`;
  }
  return `${id.slice(1, 5)}年${Number(id.slice(5, 7))}月`;
}

export function addDayKey(key: string, n: number): string {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** a から b まで何日か（b − a） */
export function dayDiff(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);
}

function make(d: Def): Season {
  const goalH = d.goalH ?? DEFAULT_GOAL_H;
  return {
    id: `c${d.chapter}s${d.season}`,
    chapter: d.chapter,
    season: d.season,
    name: `チャプター${d.chapter} シーズン${d.season}`,
    short: `C${d.chapter}S${d.season}`,
    start: d.start,
    end: addDayKey(d.start, d.days - 1),
    days: d.days,
    goalH,
    tiers: d.tiers ?? TIERS.filter((t) => t.h <= goalH),
    ...(d.title ? { title: d.title } : {}),
    ...(d.en ? { en: d.en } : {}),
    ...(d.look ? { look: d.look } : {}),
  };
}

/** day の日を含むシーズンまでの一覧（最初から順に） */
export function seasonsUntil(day: string): Season[] {
  const out: Season[] = [];
  let i = 0;
  let s = make(SEASONS[0]);
  out.push(s);
  while (s.end < day) {
    const next = SEASONS[i + 1];
    if (next && next.start > s.end) {
      i++;
      s = make(next);
    } else break; // 決めたシーズンはこれで終わり（2026-12-24 までは、同じチャプターで自動で続けていた）
    out.push(s);
  }
  return out;
}

/** day の日のシーズン（最初のシーズンより前、またはシーズンのあいだの日なら null） */
export function seasonAt(day: string): Season | null {
  if (day < SEASONS[0].start) return null;
  const s = seasonsUntil(day).at(-1)!;
  return day >= s.start && day <= s.end ? s : null;
}

/** day より前に終わったシーズンのうち、まだ報酬を受け取れるもの（新しい順） */
export function pastSeasons(day: string): Season[] {
  if (day > SEASON_CLAIM_UNTIL) return [];
  return seasonsUntil(day)
    .filter((s) => s.end < day)
    .reverse();
}

/** 名前（'C1S1' など）。わからなければ id のまま */
export function seasonShort(id: string): string {
  const m = id.match(/^c(\d+)s(\d+)$/);
  return m ? `C${m[1]}S${m[2]}` : id;
}

export const inSeason = (s: Season, day: string): boolean => day >= s.start && day <= s.end;

/** 終わりまでの日数（今日を含む） */
export const daysLeftIn = (s: Season, today: string): number => dayDiff(today, s.end) + 1;

/** '11/28' */
export const md = (key: string): string => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;

/** トップランカー：シーズンが終わったときの貢献度ランキングで、この順位以内（2026-12-01、ユーザーの指示） */
export const TOP_RANK = 5;
