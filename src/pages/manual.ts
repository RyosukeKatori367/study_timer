// 時間を入力して記録する（タイマーを使わなかった勉強や、計り忘れたとき）。
// 2026-12-17 作り直し（ユーザーの希望「手動入力の画面UIをもっと洗練して。開始時間〜終了時間の形式と、時間数〜終了時間の形式とか。他任せる」）：
// - 入れ方を3つから選ぶ：「時間と終わり」（勉強した時間＋終わった時刻。はじめは終わり＝今）・「開始〜終了」・「時間と開始」
//   入れ方を変えても、今の開始・終了はそのまま引きつぐ。最後に使った入れ方を覚える
// - 日付は上のチップ（今日・昨日・…14日前）
// - 勉強した時間は、よく使う長さのチップ（15分〜3時間）か、押してドラム
// - その日の 0〜24時の帯に、入れる時間（教材の色）と、その日のほかの記録（灰色。重なると赤）、今の線
// - 開始〜終了で終わりが開始より前なら、次の日（夜をまたぐ）
// 入力した記録は「手入力」として残り、統計の記録の一覧から消せる。

import { MANUAL_MAX_MS, manualSession, overlapping, type Session } from '../engine';
import { addSession, currentMaterialId, getSessions, materialName, removeSession, settings } from '../store';
import { studyDayStart } from '../summary';
import { HOUR, MIN, fmtHM, pad2 } from '../time';
import { $, esc, html } from '../ui/dom';
import { pickDrums, pickList } from '../ui/sheet';
import { toast } from '../ui/toast';
import { materialColor } from '../colors';
import { materialThumb, pickMaterial } from './material';
import { api } from '../cloud/api';
import { openCompose } from './group/compose';
import { preparePhoto, type PhotoData } from '../ui/photo';

/** 記録が増えた・消えた（統計などを描き直す） */
export const SESSIONS_CHANGE = 'sessions:change';
const notify = () => document.dispatchEvent(new CustomEvent(SESSIONS_CHANGE));

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const DAY = 24 * HOUR;
const clock = (ts: number) => {
  const d = new Date(ts);
  return `${d.getHours()}:${pad2(d.getMinutes())}`;
};
const dateLabel = (ts: number) => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日（${WEEKDAYS[d.getDay()]}）`;
};
/** その日の 0:00 */
const midnight = (ts: number) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
/** n 日あと（夏時間はないが、日付で数える） */
const addDays = (day: number, n: number) => midnight(day + n * DAY + 12 * HOUR);
/** 分の単位にそろえる */
const toMinute = (ts: number) => Math.floor(ts / MIN) * MIN;

type Mode = 'dur-end' | 'start-end' | 'dur-start';
const MODES: [Mode, string, string][] = [
  ['dur-end', '時間と終わり', '勉強した時間と、終わった時刻'],
  ['start-end', '開始〜終了', '始めた時刻と、終わった時刻'],
  ['dur-start', '時間と開始', '始めた時刻と、勉強した時間'],
];
const MODE_KEY = 'studytimer:manualMode';
const QUICK = [15, 30, 45, 60, 90, 120, 180].map((m) => m * MIN);

function loadMode(): Mode {
  try {
    const m = localStorage.getItem(MODE_KEY) as Mode | null;
    if (m && MODES.some(([k]) => k === m)) return m;
  } catch {
    /* はじめの入れ方 */
  }
  return 'dur-end';
}

/**
 * 時間を入力して記録する画面を開く。day は統計で選んでいた日の始まり（今日なら省略）。
 * 今日でない日なら、その日の、今と同じ時刻に終わったことにしておく。
 */
export function openManual(day?: number): void {
  document.getElementById('manual')?.remove();
  const root = html('<div id="manual" class="fullpage" role="dialog" aria-modal="true" aria-label="時間を入力して記録"></div>');
  document.getElementById('app')!.append(root);
  const close = () => {
    root.remove();
    file.remove();
  };

  const now0 = Date.now();
  const today0 = midnight(now0);
  let mode: Mode = loadMode();
  let material = currentMaterialId();
  // 入れたもの（入れ方によって使うものが違う）。時刻はその日の 0:00 からの分
  let date = today0;
  let dur = HOUR;
  let endNow = true;
  let endMin = Math.floor((now0 - today0) / MIN);
  let startMin = endMin - 60;
  if (day !== undefined && day !== studyDayStart(now0, settings.dayBoundaryMin)) {
    date = midnight(day + 12 * HOUR);
    endNow = false;
  }
  if (startMin < 0) startMin = 0;

  /** 今の入力での開始・終了 */
  const range = (): { start: number; end: number } => {
    if (mode === 'dur-end') {
      const end = endNow ? toMinute(Date.now()) : date + endMin * MIN;
      return { start: end - dur, end };
    }
    const start = date + startMin * MIN;
    if (mode === 'dur-start') return { start, end: start + dur };
    let end = date + endMin * MIN;
    if (end <= start) end += DAY; // 夜をまたぐ
    return { start, end };
  };

  /** 入れ方を変える（今の開始・終了を引きつぐ） */
  const switchMode = (m: Mode) => {
    const { start, end } = range();
    mode = m;
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* 覚えなくても使える */
    }
    date = midnight(start);
    startMin = Math.round((start - date) / MIN);
    const endDay = midnight(end - 1);
    // 時間と終わり：終わりの日の 0:00 から（ちょうど0:00に終わったら 24:00）。開始〜終了：その時刻（次の日なら range で足す）
    endMin = m === 'dur-end' ? Math.round((end - endDay) / MIN) : Math.round((end - date) / MIN) % (24 * 60);
    if (m === 'dur-end') {
      date = endDay;
      endNow = Math.abs(end - toMinute(Date.now())) < MIN;
    } else endNow = false;
    dur = Math.max(MIN, end - start);
  };

  // ログインしていてグループに入っていれば、記録して投稿できる（写真も添えられる）
  const canPost = !!api.user() && (api.cachedProfile()?.groupIds.length ?? 0) > 0;
  let photo: PhotoData | null = null;
  let busyPhoto = false;
  const file = html('<input type="file" accept="image/*" hidden>') as HTMLInputElement;
  root.after(file);
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    busyPhoto = true;
    render();
    try {
      photo = await preparePhoto(f);
    } catch (e) {
      toast(e instanceof Error ? e.message : '写真を読み込めませんでした');
    }
    busyPhoto = false;
    render();
  };

  /** その日の 0〜24時の帯（入れる時間・ほかの記録・今） */
  const dayBar = (start: number, end: number, over: Session[]) => {
    const d0 = midnight(start);
    const pos = (t: number) => Math.max(0, Math.min(100, ((t - d0) / DAY) * 100));
    const others = getSessions().filter((s) => s.end > d0 && s.start < d0 + DAY);
    const nowT = Date.now();
    const overIds = new Set(over.map((s) => s.id));
    return `
      <div class="mn-bar">
        ${others.map((s) => `<i class="mn-other${overIds.has(s.id) ? ' over' : ''}" style="left:${pos(s.start)}%;width:${Math.max(0.6, pos(s.end) - pos(s.start))}%"></i>`).join('')}
        <i class="mn-sel" style="left:${pos(start)}%;width:${Math.max(0.8, pos(end) - pos(start))}%;--c:${materialColor(material)}"></i>
        ${end > d0 + DAY ? '<i class="mn-next" title="次の日へ">›</i>' : ''}
        ${nowT > d0 && nowT < d0 + DAY ? `<i class="mn-now" style="left:${pos(nowT)}%"></i>` : ''}
      </div>
      <div class="mn-ticks">${[0, 6, 12, 18, 24].map((h) => `<span>${h}</span>`).join('')}</div>
      <div class="mn-legend">
        <span><i class="mn-key sel" style="--c:${materialColor(material)}"></i>入れる時間</span>
        ${others.length ? '<span><i class="mn-key other"></i>ほかの記録</span>' : ''}
        ${over.length ? '<span><i class="mn-key over"></i>重なり</span>' : ''}
      </div>`;
  };

  const render = () => {
    const { start, end } = range();
    const len = end - start;
    const future = end > Date.now() + MIN;
    const tooShort = len < MIN;
    const tooLong = len > MANUAL_MAX_MS;
    const bad = future || tooShort || tooLong;
    const over = bad ? [] : overlapping(getSessions(), start, end);
    const nextDay = midnight(end - 1) !== midnight(start);
    const durEditable = mode !== 'start-end';
    const startEditable = mode !== 'dur-end';
    const endEditable = mode !== 'dur-start';
    const days = Array.from({ length: 14 }, (_, i) => addDays(today0, -i));
    const selDay = mode === 'dur-end' ? midnight(end - 1) : midnight(start);
    const scroll = root.scrollTop;
    const chipsScroll = root.querySelector('.mn-days')?.scrollLeft ?? 0;
    root.innerHTML = `
      <div class="sns mn">
        <div class="sns-head">
          <button type="button" class="sns-back" data-close aria-label="閉じる">×</button>
          <div class="sns-head-title">時間を入力して記録</div>
          <span class="sns-head-side"></span>
        </div>

        <div class="mn-days" role="group" aria-label="日付">
          ${days
            .map((d, i) => {
              const dt = new Date(d);
              const top = i === 0 ? '今日' : i === 1 ? '昨日' : WEEKDAYS[dt.getDay()];
              return `<button type="button" class="mn-day${d === selDay ? ' on' : ''}${dt.getDay() === 0 ? ' sun' : dt.getDay() === 6 ? ' sat' : ''}" data-day="${d}"><small>${top}</small><b>${dt.getMonth() + 1}/${dt.getDate()}</b></button>`;
            })
            .join('')}
        </div>

        <div class="sns-seg mn-modes" role="group" aria-label="入れ方">
          ${MODES.map(([k, n]) => `<button type="button" data-mode="${k}" aria-pressed="${k === mode}">${n}</button>`).join('')}
        </div>
        <p class="mn-mode-note">${MODES.find(([k]) => k === mode)![2]}を入れます</p>

        <div class="sns-card mn-hero${bad ? ' bad' : ''}">
          <button type="button" class="mn-dur${durEditable ? '' : ' auto'}" data-dur ${durEditable ? '' : 'tabindex="-1"'}>
            <small>勉強した時間${durEditable ? '' : '（自動）'}</small>
            <b>${tooShort ? '—' : fmtHM(len)}</b>
          </button>
          ${
            durEditable
              ? `<div class="mn-quick">${QUICK.map((q) => `<button type="button" class="mn-chip${q === dur ? ' on' : ''}" data-quick="${q}">${fmtHM(q)}</button>`).join('')}</div>`
              : ''
          }
          <div class="mn-times">
            <button type="button" class="mn-time${startEditable ? '' : ' auto'}" data-start ${startEditable ? '' : 'tabindex="-1"'}>
              <small>開始${startEditable ? '' : '（自動）'}</small>
              <b>${clock(start)}</b>
              ${midnight(start) !== selDay ? `<em>${new Date(start).getMonth() + 1}/${new Date(start).getDate()}</em>` : ''}
            </button>
            <span class="mn-arrow" aria-hidden="true">→</span>
            <button type="button" class="mn-time${endEditable ? '' : ' auto'}" data-end ${endEditable ? '' : 'tabindex="-1"'}>
              <small>終了${endEditable ? '' : '（自動）'}</small>
              <b>${mode === 'dur-end' && endNow ? '今' : clock(end)}</b>
              ${mode === 'dur-end' && endNow ? `<em>${clock(end)}</em>` : nextDay ? '<em>次の日</em>' : ''}
            </button>
          </div>
          ${mode === 'dur-end' && !endNow && selDay === today0 ? '<button type="button" class="mn-chip mn-nowbtn" data-endnow>終わりを今にする</button>' : ''}
          ${dayBar(start, end, over)}
        </div>

        <div class="sns-card">
          <button type="button" class="sns-row" data-material>
            <span class="sns-row-main">教材</span>
            <span class="sns-row-end">${materialThumb(material, 24)}<span>${esc(materialName(material))}</span><span class="chevron">›</span></span>
          </button>
        </div>
        ${
          canPost
            ? `<div class="field">
                 <span class="field-label">写真（投稿するとき・1枚・なくてもいい）</span>
                 <div class="compose-photo">${
                   photo
                     ? `<div class="compose-photo-prev"><img src="${photo.thumb}" alt="添える写真"><button type="button" class="photo-del" data-photo-del aria-label="写真をやめる">×</button></div>`
                     : busyPhoto
                       ? '<span class="sns-lead">写真を小さくしています…</span>'
                       : '<button type="button" class="btn dark small" data-photo-add>＋ 写真を添える</button>'
                 }</div>
               </div>`
            : ''
        }

        ${future ? '<p class="manual-warn bad">まだ来ていない時間です。終わりを今より前にしてください</p>' : ''}
        ${tooShort ? '<p class="manual-warn bad">1分以上にしてください</p>' : ''}
        ${tooLong ? `<p class="manual-warn bad">1回に記録できるのは ${MANUAL_MAX_MS / HOUR}時間までです</p>` : ''}
        ${
          over.length
            ? `<p class="manual-warn">この時間帯の記録と重なっています（${over
                .slice(0, 2)
                .map((s) => `${clock(s.start)}〜${clock(s.end)}`)
                .join('、')}${over.length > 2 ? ' ほか' : ''}）。そのまま記録すると、時間が2重に数えられます</p>`
            : ''
        }

        <div class="mn-foot">
          <div class="mn-sum${bad ? ' bad' : ''}">${esc(dateLabel(start))} ${clock(start)}〜${nextDay ? '翌' : ''}${clock(end)}<b>${tooShort ? '' : fmtHM(len)}・${esc(materialName(material))}</b></div>
          ${
            canPost
              ? `<div class="mn-btns"><button type="button" class="btn dark" data-save ${bad ? 'disabled' : ''}>記録だけする</button><button type="button" class="btn primary" data-save="post" ${bad ? 'disabled' : ''}>記録して投稿</button></div>`
              : `<button type="button" class="btn primary" data-save ${bad ? 'disabled' : ''}>記録する</button>`
          }
        </div>
      </div>`;
    root.scrollTop = scroll;
    root.querySelector('.mn-days')!.scrollLeft = chipsScroll;

    $('[data-close]', root).onclick = close;
    root.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.mode === mode) return;
        switchMode(b.dataset.mode as Mode);
        render();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-day]').forEach((b) => {
      b.onclick = () => {
        const d = Number(b.dataset.day);
        if (mode === 'dur-end') {
          // 終わりの時刻はそのままで日付だけ（今日の「今」から別の日にしたら、今と同じ時刻に）
          if (endNow) endMin = Math.floor((Date.now() - today0) / MIN);
          endNow = false;
          date = d;
          if (d === today0 && date + endMin * MIN > Date.now()) endNow = true;
        } else date = d;
        render();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-quick]').forEach((b) => {
      b.onclick = () => {
        dur = Number(b.dataset.quick);
        render();
      };
    });
    if (durEditable) {
      $('[data-dur]', root).onclick = async () => {
        const r = await pickDrums('勉強した時間', [
          { min: 0, max: MANUAL_MAX_MS / HOUR, value: Math.floor(dur / HOUR), unit: '時間' },
          { min: 0, max: 59, value: Math.floor((dur % HOUR) / MIN), unit: '分', pad: true },
        ]);
        if (!r) return;
        const ms = r[0] * HOUR + r[1] * MIN;
        if (ms < MIN) return toast('1分以上にしてください');
        if (ms > MANUAL_MAX_MS) return toast(`1回に記録できるのは ${MANUAL_MAX_MS / HOUR}時間までです`);
        dur = ms;
        render();
      };
    }
    const pickClock = async (title: string, ts: number): Promise<number | null> => {
      const d = new Date(ts);
      const r = await pickDrums(title, [
        { min: 0, max: 23, value: d.getHours(), unit: '時' },
        { min: 0, max: 59, value: d.getMinutes(), unit: '分', pad: true },
      ]);
      return r ? r[0] * 60 + r[1] : null;
    };
    if (startEditable) {
      $('[data-start]', root).onclick = async () => {
        const m = await pickClock('開始時刻', start);
        if (m === null) return;
        startMin = m;
        render();
      };
    }
    if (endEditable) {
      $('[data-end]', root).onclick = async () => {
        const m = await pickClock('終了時刻', end);
        if (m === null) return;
        endMin = m;
        if (mode === 'dur-end') {
          endNow = false;
          date = selDay;
        }
        render();
      };
    }
    root.querySelector<HTMLElement>('[data-endnow]')?.addEventListener('click', () => {
      endNow = true;
      date = today0;
      render();
    });
    $('[data-material]', root).onclick = async () => {
      const id = await pickMaterial(material, '教材');
      if (id === undefined) return;
      material = id;
      render();
    };
    root.querySelector<HTMLElement>('[data-photo-add]')?.addEventListener('click', () => file.click());
    root.querySelector<HTMLElement>('[data-photo-del]')?.addEventListener('click', () => {
      photo = null;
      render();
    });
    root.querySelectorAll<HTMLElement>('[data-save]').forEach((b) => {
      b.onclick = () => {
        const r = range();
        const ms = r.end - r.start;
        if (r.end > Date.now() + MIN) return toast('まだ来ていない時間です');
        if (ms < MIN || ms > MANUAL_MAX_MS) return;
        const s = manualSession(r.start, ms, material);
        addSession(s);
        notify();
        close();
        toast(`記録しました（${fmtHM(ms)}・${clock(r.start)}〜${clock(r.end)}）`);
        // 「記録して投稿」なら、投稿の画面を出す（ひとこと・投稿先を選んで投稿）
        if (b.dataset.save === 'post') {
          void openCompose(s, true, photo).then((ok) => {
            if (!ok) toast('投稿するには、ログインしてグループに入ってください');
          });
        }
      };
    });
  };

  render();
}

/** 記録を消す（確かめてから） */
export async function confirmRemove(s: Session): Promise<void> {
  const i = await pickList(`${clock(s.start)}〜${clock(s.end)} の記録（${fmtHM(s.studyMs)}）`, [
    { label: 'この記録を消す', danger: true, sub: '統計・グループのランキング・イベントからも消えます（投稿したものは残ります）' },
  ]);
  if (i !== 0) return;
  removeSession(s.id);
  notify();
  toast('記録を消しました');
}
