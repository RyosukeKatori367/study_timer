// ホームの「アンケート」（機能の投票）。今の割合は投票していなくても出す（ログインしている人）。
// 結果は読み込んだら覚えておき、このカードだけ描き直す（ホーム全体は描き直さない＝スクロールが動かない）。

import { api } from '../cloud/api';
import { currentPoll, percents, type Poll } from '../polls';
import { esc } from '../ui/dom';
import { toast } from '../ui/toast';

interface Result {
  counts: number[];
  mine: string | null;
  at: number;
}

const cache = new Map<string, Result>();
let loading = false;

const md = (day: string): string => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

function cardHtml(poll: Poll, open: boolean): string {
  const r = cache.get(poll.id);
  const signed = !!api.user();
  const counts = r?.counts ?? poll.choices.map(() => 0);
  const total = counts.reduce((a, b) => a + b, 0);
  const pct = percents(counts);
  const top = Math.max(...counts);
  const rows = poll.choices
    .map((c, i) => {
      const mine = r?.mine === c.id;
      const lead = total > 0 && counts[i] === top;
      return `
        <button type="button" class="poll-opt${mine ? ' mine' : ''}${lead ? ' lead' : ''}" data-vote="${esc(c.id)}"${open ? '' : ' disabled'}
          aria-pressed="${mine}" aria-label="${esc(c.name)} ${r ? `${pct[i]}%` : ''}${mine ? '（投票済み）' : ''}">
          <span class="poll-bar" style="width:${r ? pct[i] : 0}%"></span>
          <span class="poll-check" aria-hidden="true">${mine ? '✓' : ''}</span>
          <span class="poll-name"><b>${esc(c.name)}${
            c.bonus ? `<em class="poll-bonus">${esc(c.bonus)}</em>` : ''
          }</b>${
            c.note ? `<small>${esc(c.note)}</small>` : ''
          }</span>
          <span class="poll-pct">${r ? `${pct[i]}%` : ''}</span>
        </button>`;
    })
    .join('');
  const foot = !signed
    ? 'ログインすると投票でき、今の割合も見られます'
    : !open
      ? '締め切りました。結果をもとに作ります'
      : r?.mine
        ? '締め切りまでは、押すと入れ直せます'
        : '押すと投票（1人1票）';
  return `
    <section class="sns-card ev-card home-poll" data-poll="${esc(poll.id)}">
      <div class="ev-card-head"><span>アンケート</span><span class="head-note">${open ? `${md(poll.until)} まで` : '締め切り'}${r ? `・${total}票` : ''}</span></div>
      <p class="poll-title">${esc(poll.title)}</p>
      <div class="poll-list">${rows}</div>
      <p class="poll-foot">${foot}</p>
    </section>`;
}

/** ホームのウィジェット（アンケートがなければ出さない） */
export function pollHtml(): string {
  const cur = currentPoll();
  return cur ? cardHtml(cur.poll, cur.open) : '';
}

function repaint(root: HTMLElement, openLogin: () => void): void {
  const el = root.querySelector<HTMLElement>('[data-poll]');
  const cur = currentPoll();
  if (!el || !cur) return;
  el.outerHTML = cardHtml(cur.poll, cur.open);
  bindPoll(root, openLogin, false);
}

async function load(root: HTMLElement, openLogin: () => void, poll: Poll): Promise<void> {
  if (loading || !api.user()) return;
  loading = true;
  try {
    const r = await api.pollResult(poll.id, poll.choices.map((c) => c.id));
    cache.set(poll.id, { ...r, at: Date.now() });
    repaint(root, openLogin);
  } catch {
    /* 読めなくても、前の結果のまま */
  } finally {
    loading = false;
  }
}

/** カードのボタンを付ける。fetch は結果を読み直すか（1分より古いとき） */
export function bindPoll(root: HTMLElement, openLogin: () => void, fetch = true): void {
  const el = root.querySelector<HTMLElement>('[data-poll]');
  const cur = currentPoll();
  if (!el || !cur) return;
  const { poll, open } = cur;
  if (fetch && Date.now() - (cache.get(poll.id)?.at ?? 0) > 60_000) void load(root, openLogin, poll);
  el.querySelectorAll<HTMLElement>('[data-vote]').forEach((b) => {
    b.onclick = async () => {
      if (!open) return;
      if (!api.user()) return openLogin();
      const id = b.dataset.vote!;
      const r = cache.get(poll.id);
      if (r?.mine === id) return;
      // 先に見た目を変える（あとで数え直す）
      if (r) {
        const counts = [...r.counts];
        const oldI = poll.choices.findIndex((c) => c.id === r.mine);
        if (oldI >= 0) counts[oldI] = Math.max(0, counts[oldI] - 1);
        counts[poll.choices.findIndex((c) => c.id === id)]++;
        cache.set(poll.id, { counts, mine: id, at: r.at });
        repaint(root, openLogin);
      }
      try {
        await api.votePoll(poll.id, id);
        toast(`「${poll.choices.find((c) => c.id === id)?.name ?? ''}」に投票しました`);
        cache.delete(poll.id);
        await load(root, openLogin, poll);
      } catch (e) {
        const code = (e as { code?: string })?.code;
        toast(code === 'permission-denied' ? '投票できませんでした（ルールの更新が必要です）' : '投票できませんでした。通信を確かめてください');
        cache.delete(poll.id);
        await load(root, openLogin, poll);
      }
    };
  });
}
