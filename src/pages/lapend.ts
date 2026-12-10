// タイマーとストップウォッチの「終了条件」の行。設定は2つの画面で共通。

import { clockToTimestamp, type EndCondition } from '../engine';
import {
  currentMaterialId,
  endLapNo,
  materialName,
  nextLapNumber,
  saveSettings,
  setEndLapNo,
  settings,
  type LapEndKind,
} from '../store';
import { HOUR, MIN, fmtHM, fmtTimeOfDay } from '../time';
import { $, html, setText } from '../ui/dom';
import { pickDrums, pickInteger, pickOption } from '../ui/sheet';
import { toast } from '../ui/toast';
import { count, nth, unitFor } from '../units';

const ALL_KINDS: LapEndKind[] = ['none', 'clock', 'total', 'count', 'lapNo'];
/** next（ラップ）を使わない設定のときは、数と番号で終わる条件は選べない */
const kinds = (): LapEndKind[] => (settings.lapOn ? ALL_KINDS : ALL_KINDS.slice(0, 3));
/** 選ぶときの名前（数と番号は、今の教材の数え方で：問題数・何問目まで） */
const labels = (): string[] => {
  const u = unit();
  return ['なし', '時刻', '合計時間', u.countLabel, u.upTo].slice(0, kinds().length);
};
/** 今効いている終了条件の種類（ラップを使わないときの数・番号は「なし」） */
const kindNow = (): LapEndKind =>
  !settings.lapOn && (settings.lapEndKind === 'count' || settings.lapEndKind === 'lapNo') ? 'none' : settings.lapEndKind;
/** 計測画面の設定（ラップを使うか）が変わったとき */
export const RUNCFG_CHANGE = 'runcfg:change';
const unit = () => unitFor(currentMaterialId());
const CHANGE = 'lapend:change';

/** 計測を始めるときの終了条件 */
export function lapEndCondition(now: number): EndCondition {
  switch (kindNow()) {
    case 'clock':
      return { kind: 'clock', at: clockToTimestamp(settings.lapEndClockMin, now) };
    case 'total':
      return { kind: 'total', ms: settings.lapEndTotalMs };
    case 'count':
      return { kind: 'count', n: settings.lapEndCount };
    case 'lapNo':
      // 番号は教材ごと。決まっていないときは lapEndError で止めるので、ここには来ない
      return { kind: 'lapNo', to: endLapNo() ?? nextLapNumber() };
    default:
      return { kind: 'none' };
  }
}

/**
 * ラップを使わないとき、終了条件までの時間（タイマーの「終了条件まで」のボタン用。2026-12-10）。
 * 時刻なら今からその時刻まで（秒は切り捨て）、合計時間ならその時間。条件がない・使えないときは null
 */
export function untilEndMs(now = Date.now()): number | null {
  if (settings.lapOn) return null;
  const k = kindNow();
  if (k === 'total') return settings.lapEndTotalMs > 0 ? settings.lapEndTotalMs : null;
  if (k === 'clock') {
    const ms = Math.floor((clockToTimestamp(settings.lapEndClockMin, now) - now) / 1000) * 1000;
    return ms > 0 ? Math.min(ms, 9 * HOUR + 59 * MIN + 59 * 1000) : null;
  }
  return null;
}
/** 終了条件が変わったとき（ほかの画面に知らせる） */
export const LAPEND_CHANGE = CHANGE;

/** 今の終了条件では始められないとき、その理由。始められるなら null。 */
export function lapEndError(): string | null {
  if (kindNow() === 'lapNo') {
    const to = endLapNo();
    if (to === null) return `${materialName(currentMaterialId())}の終了番号が決まっていません。終了条件から決めてください`;
    if (to < nextLapNumber()) return `終わりの${nth(to, unit())}が、始める${nth(nextLapNumber(), unit())}より前です`;
  }
  return null;
}

function describe(): string {
  switch (kindNow()) {
    case 'clock':
      return `${fmtTimeOfDay(settings.lapEndClockMin)}まで`;
    case 'total':
      return `合計${fmtHM(settings.lapEndTotalMs)}`;
    case 'count': {
      const from = nextLapNumber();
      return `${count(settings.lapEndCount, unit())}（〜${nth(from + settings.lapEndCount - 1, unit())}）`;
    }
    case 'lapNo': {
      const to = endLapNo();
      if (to === null) return `${unit().upTo}（未設定）`;
      const n = to - nextLapNumber() + 1;
      return n > 0 ? `${nth(to, unit())}まで（${count(n, unit())}）` : `${nth(to, unit())}まで（過ぎています）`;
    }
    default:
      return 'なし';
  }
}

/** 終了条件の値を選ぶ。キャンセルしたら false。 */
async function pickValue(kind: LapEndKind): Promise<boolean> {
  if (kind === 'clock') {
    const r = await pickDrums('終了時刻', [
      { min: 0, max: 23, value: Math.floor(settings.lapEndClockMin / 60), unit: '時' },
      { min: 0, max: 59, value: settings.lapEndClockMin % 60, unit: '分', pad: true },
    ]);
    if (!r) return false;
    saveSettings({ lapEndClockMin: r[0] * 60 + r[1] });
  } else if (kind === 'total') {
    const r = await pickDrums('合計時間', [
      { min: 0, max: 12, value: Math.floor(settings.lapEndTotalMs / HOUR), unit: '時間' },
      { min: 0, max: 59, value: Math.floor((settings.lapEndTotalMs % HOUR) / MIN), unit: '分', pad: true },
    ]);
    if (!r) return false;
    const ms = r[0] * HOUR + r[1] * MIN;
    if (ms < MIN) {
      toast('1分以上にしてください');
      return false;
    }
    saveSettings({ lapEndTotalMs: ms });
  } else if (kind === 'count') {
    const n = await pickInteger(`${unit().countLabel}（${nth(nextLapNumber(), unit())}から）`, settings.lapEndCount, 1, 999);
    if (n === null) return false;
    saveSettings({ lapEndCount: n });
  } else if (kind === 'lapNo') {
    const from = nextLapNumber();
    // 前に決めた番号が過ぎていたら、今の番号から10個分を初めの値にする
    const saved = endLapNo();
    const value = saved !== null && saved >= from ? saved : from + 9;
    const id = currentMaterialId();
    const title = `${id ? `${materialName(id)}：` : ''}${unit().upTo}（${nth(from, unit())}から）`;
    const n = await pickInteger(title, value, from, 99999, `${nth(from, unit())}以降にしてください`);
    if (n === null) return false;
    setEndLapNo(n); // 教材ごとに覚える
  }
  return true;
}

export function createEndRow(): { el: HTMLElement; refresh: () => void } {
  const el = html(`
    <button type="button" class="pick-chip">
      <span class="pick-text"><span class="pick-label">終了条件</span><span class="pick-value"></span></span>
      <span class="chevron" aria-hidden="true">›</span>
    </button>`);
  const refresh = () => {
    setText($('.pick-value', el), describe());
    el.classList.toggle('on', kindNow() !== 'none');
  };

  el.onclick = async () => {
    const i = await pickOption('終了条件', labels(), kinds().indexOf(kindNow()));
    if (i === null) return;
    const kind = kinds()[i];
    if (kind !== 'none' && !(await pickValue(kind))) return;
    saveSettings({ lapEndKind: kind });
    document.dispatchEvent(new CustomEvent(CHANGE));
  };
  // もう一方の画面で変えたときや、開始ラップ番号を変えたときも表示を合わせる
  document.addEventListener(CHANGE, refresh);
  document.addEventListener('lapinfo:change', refresh);
  document.addEventListener('material:change', refresh);
  document.addEventListener(RUNCFG_CHANGE, refresh);

  refresh();
  return { el, refresh };
}
