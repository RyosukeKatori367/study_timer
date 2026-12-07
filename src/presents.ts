// プレゼント（2026-12-08、ユーザーの指示）：運営からの配布と、累計3時間ごとの勉強ボーナスを、
// 時計タブの右上の🎁から（ログインボーナスといっしょに）一覧で受け取る。勉強ボーナスも自動では入れず、ここで受け取る。

import { claimGift, openGifts } from './gifts';
import { STUDY_BONUS, claimStudyBonus, pendingStudyBonus } from './gumi';

export interface Present {
  /** study（勉強ボーナス）／ gift:<id>（運営からの配布） */
  key: string;
  title: string;
  sub: string;
  amount: number;
}

/** 今受け取れるもの（勉強ボーナスが先） */
export function presents(now = Date.now()): Present[] {
  const list: Present[] = [];
  const study = pendingStudyBonus();
  if (study > 0) {
    const n = study / STUDY_BONUS;
    list.push({ key: 'study', title: '勉強ボーナス', sub: `累計3時間ごとに${STUDY_BONUS}${n > 1 ? `・${n}回ぶん` : ''}`, amount: study });
  }
  for (const g of openGifts(now)) {
    list.push({ key: `gift:${g.id}`, title: g.title, sub: `運営から・${g.until.slice(5).replace('-', '/')}まで`, amount: g.amount });
  }
  return list;
}

/** 1つ受け取る。もらえたグミ */
export function claimPresent(key: string, now = Date.now()): number {
  if (key === 'study') return claimStudyBonus();
  if (key.startsWith('gift:')) return claimGift(key.slice(5), now);
  return 0;
}

/** 全部受け取る。もらえたグミ */
export function claimAllPresents(now = Date.now()): number {
  return presents(now).reduce((t, p) => t + claimPresent(p.key, now), 0);
}
