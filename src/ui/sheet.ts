// 画面の下から出てくる入力シート（ドラムで選ぶ／数字を打つ）。

import { ui } from '../sfx';
import { $, esc, html } from './dom';
import { createDrum } from './drum';
import { toast } from './toast';

export interface DrumColumn {
  min: number;
  max: number;
  value: number;
  unit: string;
  pad?: boolean;
}

/**
 * シートを開く。read() が null を返したら（入力が範囲外など）、invalid を知らせて開いたままにする。
 * withOk = false なら OK ボタンを出さない（選択肢をタップしたら決まるシート）。
 */
function open(
  title: string,
  body: HTMLElement,
  read: () => number[] | null,
  { withOk = true, invalid = '' }: { withOk?: boolean; invalid?: string } = {},
): Promise<number[] | null> {
  const host = $('#sheet');
  const panel = html(`
    <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-title">${esc(title)}</div>
      <div class="sheet-body"></div>
      <div class="sheet-actions${withOk ? '' : ' single'}">
        <button type="button" class="sheet-cancel">キャンセル</button>
        ${withOk ? '<button type="button" class="sheet-ok">OK</button>' : ''}
      </div>
    </div>`);
  $('.sheet-body', panel).append(body);
  host.replaceChildren(panel);
  host.hidden = false;
  ui('open');

  return new Promise((resolve) => {
    const close = (result: number[] | null) => {
      host.hidden = true;
      host.replaceChildren();
      host.onclick = null;
      resolve(result);
    };
    $('.sheet-cancel', panel).onclick = () => close(null);
    const ok = panel.querySelector<HTMLElement>('.sheet-ok');
    const submit = () => {
      const result = read();
      if (result === null && invalid) toast(invalid);
      else close(result);
    };
    if (ok) ok.onclick = submit;
    (panel as HTMLElement & { submit?: () => void }).submit = submit;
    // 背景（シートの外）をタップしたら閉じる
    host.onclick = (e) => {
      if (e.target === host) close(null);
    };
  });
}

/** ドラムを横に並べて値を選ぶ。キャンセルしたら null。 */
export function pickDrums(title: string, cols: DrumColumn[]): Promise<number[] | null> {
  const body = html(`<div class="drum-group"><div class="drum-bar"></div></div>`);
  const drums = cols.map((c) => {
    const drum = createDrum(c);
    const col = html(`<div class="drum-col"></div>`);
    col.append(drum.el, html(`<span class="drum-unit">${esc(c.unit)}</span>`));
    body.append(col);
    return drum;
  });
  return open(title, body, () => drums.map((d) => d.get()));
}

/** 数字を1つ入力する。キャンセルや範囲外なら null。 */
export async function pickInteger(
  title: string,
  value: number,
  min: number,
  max: number,
  invalid = '',
): Promise<number | null> {
  const input = html<HTMLInputElement>(
    `<input class="sheet-input" type="number" inputmode="numeric" pattern="[0-9]*" min="${min}" max="${max}" value="${value}" aria-label="${esc(title)}">`,
  );
  const result = await open(title, input, () => {
    const n = Math.floor(Number(input.value));
    return Number.isFinite(n) && n >= min && n <= max ? [n] : null;
  }, { invalid });
  return result ? result[0] : null;
}

/** 選択肢から1つ選ぶ。タップしたらすぐ閉じる。キャンセルなら null。 */
export async function pickOption(title: string, labels: string[], current: number): Promise<number | null> {
  // 選択肢が奇数なら、最初の1つを横いっぱいにして並びをそろえる
  const body = html(`<div class="sheet-options${labels.length % 2 ? ' odd' : ''}" role="group"></div>`);
  let picked = current;
  labels.forEach((label, i) => {
    const b = html<HTMLButtonElement>(`<button type="button" class="sheet-option">${esc(label)}</button>`);
    b.setAttribute('aria-pressed', String(i === current));
    b.onclick = () => {
      picked = i;
      (body.closest('.sheet-panel') as (HTMLElement & { submit?: () => void }) | null)?.submit?.();
    };
    body.append(b);
  });
  const result = await open(title, body, () => [picked], { withOk: false });
  return result ? result[0] : null;
}

export interface ListItem {
  label: string;
  /** 右に小さく出す補足 */
  sub?: string;
  danger?: boolean;
}

/** 縦に並んだ一覧から1つ選ぶ。タップしたらすぐ閉じる。キャンセルなら null。 */
export async function pickList(title: string, items: ListItem[], current = -1): Promise<number | null> {
  const body = html(`<div class="sheet-list" role="group"></div>`);
  let picked = current;
  items.forEach((item, i) => {
    const b = html<HTMLButtonElement>(`
      <button type="button" class="sheet-item${item.danger ? ' danger' : ''}">
        <span>${esc(item.label)}</span>${item.sub ? `<small>${esc(item.sub)}</small>` : ''}
      </button>`);
    b.setAttribute('aria-pressed', String(i === current));
    b.onclick = () => {
      picked = i;
      (body.closest('.sheet-panel') as (HTMLElement & { submit?: () => void }) | null)?.submit?.();
    };
    body.append(b);
  });
  const result = await open(title, body, () => [picked], { withOk: false });
  return result ? result[0] : null;
}

/** 文字を入力する。キャンセルや空なら null。 */
export async function pickText(title: string, value = '', placeholder = '', maxLength = 20, allowEmpty = false): Promise<string | null> {
  const input = html<HTMLInputElement>(
    `<input class="sheet-text" type="text" maxlength="${maxLength}" placeholder="${esc(placeholder)}" aria-label="${esc(title)}">`,
  );
  input.value = value;
  let text = '';
  const opened = open(
    title,
    input,
    () => {
      text = input.value.trim();
      return text || allowEmpty ? [1] : null;
    },
    { invalid: '名前を入れてください' },
  );
  // キーボードの「改行」でも決定する
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      (input.closest('.sheet-panel') as (HTMLElement & { submit?: () => void }) | null)?.submit?.();
    }
  });
  setTimeout(() => input.focus(), 50);
  return (await opened) ? text : null;
}

/** 色を選ぶ（丸い色見本を並べる）。タップしたらすぐ閉じる。キャンセルなら null */
export async function pickColor(title: string, colors: string[], current: string): Promise<string | null> {
  const body = html(`<div class="sheet-colors" role="group"></div>`);
  let picked = colors.indexOf(current);
  colors.forEach((c, i) => {
    const b = html<HTMLButtonElement>(`<button type="button" class="sheet-color" style="background:${esc(c)}" aria-label="色${i + 1}"></button>`);
    b.setAttribute('aria-pressed', String(c === current));
    b.onclick = () => {
      picked = i;
      (body.closest('.sheet-panel') as (HTMLElement & { submit?: () => void }) | null)?.submit?.();
    };
    body.append(b);
  });
  const result = await open(title, body, () => [picked], { withOk: false });
  return result && result[0] >= 0 ? colors[result[0]] : null;
}
