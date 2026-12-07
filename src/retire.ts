// やめたアイテムの後始末（2026-12-07〜）。持っていた人には、一度だけかけらを返す。
// 台帳のキーで一度きり（ほかの端末やバックアップから戻ってきても、二重には返さない）。

import { addEntries, hasEntry } from './gumi';
import { settings } from './store';
import { KAKERA_UR_PRICE } from './styles';
import { toast } from './ui/toast';

/** [アイテムの id, 名前]。持っていたらかけら ◆KAKERA_UR_PRICE（★5・★6 と交換できる分）を返す */
const RETIRED: [string, string][] = [['g:gouun', 'K']]; // タグ「K」（★5）は 2026-12-07 に廃止（ユーザーの指示）

/** 起動したとき・バックアップを取り込んだときに呼ぶ */
export function settleRetired(): void {
  for (const [id, name] of RETIRED) {
    const key = `c:retire-${id}`;
    if (!settings.unlocked.includes(id) || hasEntry(key)) continue;
    addEntries({ [key]: KAKERA_UR_PRICE });
    setTimeout(() => toast(`タグ「${name}」はなくなりました。かわりに かけら ◆${KAKERA_UR_PRICE.toLocaleString()} を返しました（交換所で★5・★6と交換できます）`), 3000);
  }
}
