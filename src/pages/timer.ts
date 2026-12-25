import { unlockAudio } from '../audio';
import { newRun } from '../engine';
import { startRun } from '../run';
import { currentMaterialId, nextLapNumber, saveSettings, settings, type TimerKind } from '../store';
import { HOUR, MIN, SEC, fmtRemain } from '../time';
import { $, html } from '../ui/dom';
import { createDrum } from '../ui/drum';
import { toast } from '../ui/toast';
import { createStartRow, lastLapAverage } from './lapinfo';
import { LAPEND_CHANGE, RUNCFG_CHANGE, createEndRow, lapEndCondition, lapEndError, untilEndMs } from './lapend';
import { createMaterialChip } from './material';

const LONG_PRESS_MS = 550;

export function initTimerPage(page: HTMLElement): () => void {
  const save = () => saveSettings({ timerMs: read() });

  const hours = createDrum({ min: 0, max: Infinity, value: Math.floor(settings.timerMs / HOUR), onChange: save });
  const minutes = createDrum({ min: 0, max: 59, value: Math.floor((settings.timerMs % HOUR) / MIN), onChange: save });
  const seconds = createDrum({ min: 0, max: 59, value: Math.floor((settings.timerMs % MIN) / SEC), onChange: save });

  const read = () => hours.get() * HOUR + minutes.get() * MIN + seconds.get() * SEC;
  const setTime = (ms: number) => {
    hours.set(Math.floor(ms / HOUR));
    minutes.set(Math.floor((ms % HOUR) / MIN));
    seconds.set(Math.floor((ms % MIN) / SEC));
    saveSettings({ timerMs: ms });
  };

  const main = html(`
    <div class="page-main timer-set">
      <div class="presets" aria-label="プリセット"></div>
      <div class="drum-group">
        <div class="drum-bar"></div>
        <div class="drum-col"><span class="drum-unit">時間</span></div>
        <div class="drum-col"><span class="drum-unit">分</span></div>
        <div class="drum-col"><span class="drum-unit">秒</span></div>
      </div>
    </div>`);
  const cols = main.querySelectorAll('.drum-col');
  cols[0].prepend(hours.el);
  cols[1].prepend(minutes.el);
  cols[2].prepend(seconds.el);

  const presets = $('.presets', main);

  // タイマーの種類（カウントダウン／カウントアップ）。設定時間とプリセットは共通
  const kinds = html(`
    <div class="seg" role="group" aria-label="タイマーの種類">
      <button type="button" data-kind="down">カウントダウン</button>
      <button type="button" data-kind="up">カウントアップ</button>
    </div>`);
  const kindButtons = kinds.querySelectorAll<HTMLElement>('button');
  const renderKind = () => {
    kindButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === settings.timerKind)));
  };
  kindButtons.forEach((b) => {
    b.onclick = () => {
      saveSettings({ timerKind: b.dataset.kind as TimerKind });
      renderKind();
    };
  });

  /** プリセットのボタンを作る。長押しで削除（前回の平均は消せない）。 */
  const presetButton = (ms: number, label?: string) => {
    const b = html<HTMLButtonElement>(
      `<button type="button" class="preset${label ? ' pinned' : ''}${ms >= 100 * HOUR ? ' xlong' : ms >= 10 * HOUR ? ' long' : ''}">${
        label ? `<small>${label}</small>` : ''
      }${fmtRemain(ms)}</button>`,
    );
    let hold: number | undefined;
    let removed = false;
    b.onclick = () => {
      if (!removed) setTime(ms);
    };
    if (!label) {
      b.addEventListener('pointerdown', () => {
        removed = false;
        hold = window.setTimeout(() => {
          removed = true;
          saveSettings({ presets: settings.presets.filter((p) => p !== ms) });
          renderPresets();
          toast('プリセットを削除しました');
        }, LONG_PRESS_MS);
      });
      for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) {
        b.addEventListener(type, () => clearTimeout(hold));
      }
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    return b;
  };

  const renderPresets = () => {
    presets.replaceChildren();
    // ラップを使わないときは、いちばん上に「終了条件まで」（時刻ならその時刻まで・合計時間ならその時間。2026-12-10、ユーザーの指示）
    const until = untilEndMs();
    if (until !== null && until >= SEC) {
      const b = html<HTMLButtonElement>(`<button type="button" class="preset pinned until"><small>終了条件まで</small>${fmtRemain(until)}</button>`);
      // 時刻のときは、押したときの残りで入れる
      b.onclick = () => {
        const ms = untilEndMs();
        if (ms === null || ms < SEC) return toast('終了条件の時刻を過ぎています');
        setTime(ms);
      };
      presets.append(b);
    }
    // 前回の平均ラップ時間を一番上に固定する
    const avg = lastLapAverage();
    if (avg !== null && avg >= SEC) presets.append(presetButton(Math.round(avg / SEC) * SEC, '前回平均'));
    for (const ms of settings.presets) presets.append(presetButton(ms));

    const add = html<HTMLButtonElement>(
      `<button type="button" class="preset add" aria-label="今の時間をプリセットに追加">＋</button>`,
    );
    add.onclick = () => {
      const ms = read();
      if (ms <= 0) return toast('時間を選んでから追加してください');
      if (settings.presets.includes(ms)) return toast('同じプリセットがあります');
      saveSettings({ presets: [...settings.presets, ms].sort((a, b) => a - b) });
      renderPresets();
    };
    presets.append(add);
  };

  const row = createStartRow(() => {
    const ms = read();
    if (ms <= 0) return toast('時間を設定してください');
    const err = lapEndError();
    if (err) return toast(err);
    unlockAudio();
    saveSettings({ timerMs: ms });
    const now = Date.now();
    // ラップ数で終えるときの残り時間は、設定により平均ラップか設定時間で見積もる（最初のラップまではどちらも設定時間）
    const common = {
      firstLap: nextLapNumber(),
      durationMs: ms,
      end: lapEndCondition(now),
      lapEstMs: ms,
      estimateFixed: settings.lapEstimate === 'timer',
      material: currentMaterialId() ?? undefined,
    };
    if (settings.timerKind === 'up') {
      // 0 から増えていく。lap で 0 に戻り、設定時間を過ぎると赤くなる
      startRun(newRun('timerUp', now, common));
    } else {
      startRun(newRun('timer', now, { ...common, overrun: settings.overrun }));
    }
  });
  const endRow = createEndRow();

  const materialChip = createMaterialChip();
  const picks = html(`<div class="pick-row"></div>`);
  picks.append(materialChip.el, endRow.el);

  page.append(html(`<h1>タイマー</h1>`), kinds, main, picks, row.el);
  renderKind();
  renderPresets();
  // 終了条件・ラップのオンオフが変わったら「終了条件まで」を出し直す。時刻のときは残りが減るので30秒ごとにも
  document.addEventListener(LAPEND_CHANGE, renderPresets);
  document.addEventListener(RUNCFG_CHANGE, renderPresets);
  window.setInterval(() => {
    if (!document.hidden && untilEndMs() !== null && settings.lapEndKind === 'clock') renderPresets();
  }, 30 * SEC);

  return () => {
    // 新デザインやほかの端末で時間を変えていたら、ドラムも合わせる
    if (read() !== settings.timerMs) setTime(settings.timerMs);
    row.refresh();
    endRow.refresh();
    materialChip.refresh();
    renderPresets();
  };
}
