// タイマーとストップウォッチの下段（前回の範囲と平均・次の番号＋start ボタン）。

import { currentMaterialId, lastLapSession, nextLapNumber, saveSettings, setNextLap, settings } from '../store';
import { toast } from '../ui/toast';
import { range, unitFor } from '../units';
import { MIN, SEC, fmtHM, fmtLap } from '../time';
import { $, esc, html, setText } from '../ui/dom';
import { pickInteger } from '../ui/sheet';

export interface StartRow {
  el: HTMLElement;
  refresh(): void;
}

/** 前回の1つあたりの平均時間。記録がなければ null。 */
export function lastLapAverage(): number | null {
  const last = lastLapSession();
  if (!last) return null;
  return last.laps.reduce((a, b) => a + b, 0) / last.laps.length;
}

// 1分以上は分まで、1分未満は秒で出す。どちらも四捨五入する
const fmtAverage = (ms: number): string =>
  ms >= MIN ? fmtHM(Math.round(ms / MIN) * MIN) : fmtLap(Math.round(ms / SEC) * SEC);

export function createStartRow(onStart: () => void): StartRow {
  const el = html(`
    <div class="start-row">
      <div class="lap-side">
      <button type="button" class="lap-toggle" aria-label="ラップ（next）を使う" role="switch">
        <b>LAP</b><small></small>
      </button>
      <p class="lap-off-note">ラップなし</p>
      <div class="lap-info">
        <div class="prev">
          <div class="prev-label">前回:</div>
          <div class="prev-range"></div>
          <div class="prev-avg"></div>
        </div>
        <button type="button" class="lap-pill" aria-label="始める番号を変える">
          <span class="lap-pill-label">次は</span>
          <span class="lap-pill-value"></span>
        </button>
      </div>
      </div>
      <button type="button" class="btn-start" data-sfx="start">start</button>
    </div>`);

  const refresh = () => {
    // next（ラップ）を使わない設定なら、前回の範囲と次の番号は出さない
    $('.lap-info', el).hidden = !settings.lapOn;
    $('.lap-off-note', el).hidden = settings.lapOn;
    const tg = $('.lap-toggle', el);
    tg.setAttribute('aria-checked', String(settings.lapOn));
    setText($('small', tg), settings.lapOn ? 'ON' : 'OFF');
    const last = lastLapSession();
    const unit = unitFor(currentMaterialId());
    if (last) {
      const to = last.firstLap + last.laps.length - 1;
      setText($('.prev-range', el), range(last.firstLap, to, unit));
      setText($('.prev-avg', el), `平均${fmtAverage(lastLapAverage() ?? 0)}`);
    } else {
      setText($('.prev-range', el), 'なし');
      setText($('.prev-avg', el), '');
    }
    $('.lap-pill-value', el).innerHTML = `${esc(unit.pre)}<b>${nextLapNumber()}</b>${esc(unit.suf)}から`;
  };

  $('.lap-pill', el).onclick = async () => {
    const n = await pickInteger(unitFor(currentMaterialId()).upTo.replace('まで', 'から始める？'), nextLapNumber(), 1, 99999);
    if (n !== null) {
      setNextLap(n);
      // タイマーとストップウォッチの両方の表示を更新する
      document.dispatchEvent(new CustomEvent('lapinfo:change'));
    }
  };
  // ラップを使う・使わないをワンタップで（2026-12-04、ユーザーの希望。計測画面の設定の「ラップを使う」と同じ）
  $('.lap-toggle', el).onclick = () => {
    saveSettings({ lapOn: !settings.lapOn });
    document.dispatchEvent(new CustomEvent('runcfg:change'));
    toast(settings.lapOn ? 'ラップ（next）を使います' : 'ラップ（next）を使いません');
  };
  $('.btn-start', el).onclick = onStart;
  document.addEventListener('lapinfo:change', refresh);
  document.addEventListener('material:change', refresh);
  document.addEventListener('runcfg:change', refresh);

  refresh();
  return { el, refresh };
}
