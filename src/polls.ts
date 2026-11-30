// 機能のアンケート（投票）。ホームのウィジェットに出す。
// 1人1票（グループと同じアカウントで）。締め切りまでは入れ直せる。今の割合は全員の票から数える。
// 新しいアンケートは POLLS の先頭に足す（選択肢は足してもいい。id は英小文字・数字・ハイフン）。

export interface PollChoice {
  id: string;
  name: string;
  /** ひとことの説明 */
  note?: string;
  /** おまけ（名前の横に小さな札で出す） */
  bonus?: string;
}

export interface Poll {
  /** Firebase の文書の名前（polls/{id}/votes/{uid}） */
  id: string;
  title: string;
  /** 締め切りの日（この日の終わりまで） */
  until: string;
  choices: PollChoice[];
}

export const POLLS: Poll[] = [
  {
    id: '2612w1',
    title: '今週末に作ってほしい機能',
    until: '2026-12-04',
    choices: [
      { id: 'video-bg', name: '動画背景', note: '背景に動画を流せる', bonus: '＋10連無料' },
      { id: 'premium-gacha', name: 'プレミアムガチャ', note: '特別なものが出るガチャ', bonus: '＋10連無料' },
      { id: 'gacha-fx', name: 'ガチャ演出進化', note: '引くときの演出をもっと派手に', bonus: '＋10連無料' },
      { id: 'spotify', name: 'Spotifyの再生中の曲', note: '聞いている曲がグループで分かる', bonus: '＋10連無料' },
      { id: 'all', name: '全部', note: '4つとも作る' },
    ],
  },
];

const endOf = (day: string): number => new Date(`${day}T23:59:59`).getTime();

/** 今やっているアンケート（締め切りから3日は結果を出す） */
export function currentPoll(now = Date.now()): { poll: Poll; open: boolean } | null {
  const p = POLLS.find((x) => now <= endOf(x.until) + 3 * 86400000);
  return p ? { poll: p, open: now <= endOf(p.until) } : null;
}

/** 割合（%、合わせて100になるように丸める）。票がなければ全部0 */
export function percents(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return counts.map(() => 0);
  const raw = counts.map((c) => (c / total) * 100);
  const out = raw.map(Math.floor);
  let rest = 100 - out.reduce((a, b) => a + b, 0);
  // 端数の大きい順に1ずつ足す
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    out[i]++;
    rest--;
  }
  return out;
}
