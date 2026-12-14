// 掲示板（2026-12-14、ユーザーの希望「1人につき1日1回設置できる掲示板。他の人が返信できる、コミュニティの側面が強い共有場所」）。
// グループの画面の「掲示板」タブ。1人1日1本スレッドを立てられて、だれでも返信できる。返信がつくと上に上がる。
// データは src/cloud/board.ts（groups/{gid}/board）。

import { api } from '../../cloud/api';
import type { BoardNote } from '../../cloud/board';
import { BOARD_KINDS, BOARD_MAX, boardDay, boardId, boardKindLabel, type BoardKind, type Icon } from '../../cloud/model';
import type { Reply } from '../../cloud/posts';
import { settings } from '../../store';
import { $, esc, html } from '../../ui/dom';
import { pickList } from '../../ui/sheet';
import { toast } from '../../ui/toast';
import { likeNames, postTime, relTime } from './fmt';
import { HEART_OFF, HEART_ON, REPLY_SVG } from './icons';
import { memberScreen } from './member';
import type { PostCtx } from './timeline';
import { avatar, avatarWithPresence, busy, header, nameHtml, type Nav, type Screen } from './ui';

const me = (): string => api.user()?.uid ?? '';

/** 自分の今日のスレッドの id */
export const myTodayNote = (): string => boardId(me(), boardDay(Date.now(), settings.dayBoundaryMin));

/** まだ見ていない動きがあるか（掲示板のタブの点）。立てただけの自分のスレッドは数えない */
export const boardSeenKey = (gid: string): string => `board:${gid}`;
export const hasNewNotes = (notes: BoardNote[], since: number): boolean =>
  notes.some((n) => n.last > since && !(n.uid === me() && n.last === n.at));

function who(ctx: PostCtx, uid: string, fallback: { name: string; icon: Icon }): { name: string; icon: Icon } {
  const m = ctx.members.get(uid);
  return m ? { name: m.name, icon: m.icon } : fallback;
}

const PLACEHOLDER: Record<BoardKind, string> = {
  talk: '話したいこと・今日あったこと',
  ask: 'わからない問題・教えてほしいこと',
  goal: '今日・今週やりきること',
  tip: 'おすすめの参考書・勉強のやり方など',
};

/** スレッド1つ。detail は開いたとき（全文・いいねした人） */
export function noteHtml(n: BoardNote, ctx: PostCtx, opt: { detail?: boolean } = {}): string {
  const w = who(ctx, n.uid, n);
  const m = ctx.members.get(n.uid);
  const liked = n.likes.includes(me());
  const replies = n.replyCount ?? 0;
  const likers = n.likes.map((u) => ctx.members.get(u)?.name ?? '抜けた人');
  const canMenu = opt.detail && (n.uid === me() || ctx.group?.ownerId === me());
  // 返信が最後にあったのが立てたときより後なら、そのことを出す（上に上がった理由がわかるように）
  const lastRel = replies > 0 && n.last > n.at + 1000 ? relTime(n.last) : '';
  return `
    <article class="note${n.pending ? ' pending' : ''}${opt.detail ? ' detail' : ''}" data-bid="${esc(n.id)}">
      <div class="post-head">
        <button type="button" class="post-avatar" data-who aria-label="${esc(w.name)}の統計">${m ? avatarWithPresence(w.icon, m, 36) : avatar(w.icon, 36)}</button>
        <div class="post-who">
          <div class="sns-row-title">${nameHtml(n.uid, w.name, { tag: m?.tag })}</div>
          <div class="post-time">${n.pending ? '送信待ち' : esc(postTime(n.at))}${n.edited ? '・編集済み' : ''}</div>
        </div>
        <span class="note-kind k-${esc(n.kind)}">${esc(boardKindLabel(n.kind))}</span>
        ${canMenu ? '<button type="button" class="post-menu" data-note-menu aria-label="メニュー">⋯</button>' : ''}
      </div>
      <div class="note-text${opt.detail ? '' : ' clamp'}">${esc(n.text)}</div>
      <div class="note-foot">
        <div class="post-actions">
          ${
            opt.detail
              ? ''
              : `<button type="button" class="reply-btn" data-open aria-label="返信${replies ? ` ${replies}件` : ''}">${REPLY_SVG}${replies ? `<span>${replies}</span>` : ''}</button>`
          }
          <button type="button" data-like class="like-btn${liked ? ' liked' : ''}" aria-pressed="${liked}" aria-label="いいね${n.likes.length ? ` ${n.likes.length}` : ''}">
            ${liked ? HEART_ON : HEART_OFF}${n.likes.length ? `<span>${n.likes.length}</span>` : ''}
          </button>
        </div>
        ${lastRel && !opt.detail ? `<span class="note-last">返信 ${esc(lastRel)}</span>` : ''}
      </div>
      ${opt.detail && likers.length ? `<div class="like-names">♥ ${esc(likeNames(likers))}</div>` : ''}
    </article>`;
}

/** 掲示板のタブの中身を作る（タイムラインの画面の body に描く）。いいねなどで1つだけ変わったときは、その1つだけ描き直す */
export function createBoardList(nav: Nav, ctx: PostCtx): { render(body: HTMLElement, notes: BoardNote[]): void; bind(body: HTMLElement): void } {
  let shown: { id: string; html: string }[] = [];
  let top = '';
  let notes: BoardNote[] = [];
  return {
    render(body, list) {
      notes = list;
      const today = myTodayNote();
      const mine = list.find((n) => n.id === today);
      const head = mine
        ? `<div class="note-done" data-open-id="${esc(mine.id)}">今日のスレッドは立てました。また明日立てられます</div>`
        : `<button type="button" class="note-new" data-new>
            <span class="note-new-plus" aria-hidden="true">＋</span>
            <span class="note-new-main"><b>今日のスレッドを立てる</b><small>1日1本。グループのみんなが返信できます</small></span>
          </button>`;
      const next = list.map((n) => ({ id: n.id, html: noteHtml(n, ctx) }));
      const box = body.querySelector<HTMLElement>('[data-notes]');
      const same = box && top === head && shown.length === next.length && shown.every((x, i) => x.id === next[i].id);
      if (same) {
        next.forEach((x, i) => {
          if (x.html === shown[i].html) return;
          const a = box.querySelector(`[data-bid="${CSS.escape(x.id)}"]`);
          if (a) a.outerHTML = x.html;
        });
      } else {
        const sc = body.closest<HTMLElement>('.view');
        const y = sc?.scrollTop ?? 0;
        body.innerHTML = `
          <div class="board">
            ${head}
            ${
              list.length
                ? `<div class="sns-card" data-notes>${next.map((x) => x.html).join('')}</div>
                   ${list.length >= 40 ? '<p class="sns-lead">新しく動いた40本を出しています</p>' : ''}`
                : `<div class="sns-card sns-hero"><div class="sns-hero-title">まだスレッドがありません</div>
                   <p class="sns-lead">雑談・質問・宣言・おすすめの共有など、なんでも。<br>返信がつくと、そのスレッドが上に上がります</p></div>`
            }
          </div>`;
        if (sc) sc.scrollTop = y;
      }
      shown = next;
      top = head;
    },
    bind(body) {
      body.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        if (t.closest('[data-new]')) return void nav.push((n) => noteComposeScreen(n, ctx.gid));
        const done = t.closest<HTMLElement>('[data-open-id]');
        if (done) return void nav.push((n) => noteScreen(n, ctx.gid, done.dataset.openId!));
        const art = t.closest<HTMLElement>('[data-bid]');
        const n = art && notes.find((x) => x.id === art.dataset.bid);
        if (!n || art.classList.contains('detail')) return;
        if (t.closest('[data-who]')) {
          if (ctx.members.has(n.uid)) nav.push((s) => memberScreen(s, ctx.gid, n.uid));
          return;
        }
        if (t.closest('[data-like]')) {
          void api.likeNote(ctx.gid, n.id, !n.likes.includes(me())).catch(() => toast('いいねできませんでした'));
          return;
        }
        // そのほか（本文・返信のボタン）はスレッドを開く
        nav.push((s) => noteScreen(s, ctx.gid, n.id));
      });
    },
  };
}

// ---- スレッドと返信 ----

export async function noteScreen(nav: Nav, gid: string, bid: string): Promise<Screen> {
  const ctx: PostCtx = { gid, group: null, members: new Map() };
  let note: BoardNote | null = null;
  let replies: Reply[] = [];
  const el = html(`
    <div class="sns">
      ${header('スレッド', { back: true })}
      <div class="sns-card" data-note></div>
      <div class="sns-card" data-replies></div>
      <form class="reply-form" novalidate>
        <textarea class="input" name="text" rows="2" maxlength="280" placeholder="返信する"></textarea>
        <button type="submit" class="btn primary">送る</button>
      </form>
    </div>`);
  const noteBox = $('[data-note]', el);
  const replyBox = $('[data-replies]', el);
  const form = $<HTMLFormElement>('form', el);
  const text = $<HTMLTextAreaElement>('textarea', el);

  const render = () => {
    noteBox.innerHTML = note ? noteHtml(note, ctx, { detail: true }) : '';
    replyBox.hidden = replies.length === 0;
    replyBox.innerHTML = replies
      .map((r) => {
        const w = who(ctx, r.uid, r);
        const canDelete = r.uid === me() || ctx.group?.ownerId === me();
        return `
          <div class="reply" data-rid="${esc(r.id)}">
            ${avatar(w.icon, 32)}
            <div class="reply-body">
              <div class="reply-head">
                <span class="sns-row-title">${nameHtml(r.uid, w.name, { tag: ctx.members.get(r.uid)?.tag })}</span>
                <span class="post-time">${r.pending ? '送信待ち' : esc(postTime(r.at))}</span>
                ${canDelete ? '<button type="button" class="post-menu" data-reply-menu aria-label="メニュー">⋯</button>' : ''}
              </div>
              <div class="post-comment">${esc(r.text)}</div>
            </div>
          </div>`;
      })
      .join('');
  };

  noteBox.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const n = note;
    if (!n) return;
    if (t.closest('[data-who]')) {
      if (ctx.members.has(n.uid)) nav.push((s) => memberScreen(s, gid, n.uid));
    } else if (t.closest('[data-like]')) {
      void api.likeNote(gid, n.id, !n.likes.includes(me())).catch(() => toast('いいねできませんでした'));
    } else if (t.closest('[data-note-menu]')) {
      const mine = n.uid === me();
      const items = mine ? [{ label: '直す' }, { label: 'このスレッドを削除', danger: true }] : [{ label: 'このスレッドを削除', danger: true }];
      const i = await pickList('スレッド', items);
      if (i === null) return;
      if (mine && i === 0) return void nav.push((s) => noteComposeScreen(s, gid, n));
      if (!confirm('このスレッドを削除しますか？返信も消えます')) return;
      try {
        await api.deleteNote(gid, n.id);
        toast('削除しました');
      } catch {
        toast('削除できませんでした');
      }
    }
  });
  replyBox.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const rid = t.closest<HTMLElement>('[data-rid]')?.dataset.rid;
    if (!rid || !t.closest('[data-reply-menu]')) return;
    const i = await pickList('返信', [{ label: 'この返信を削除', danger: true }]);
    if (i !== 0) return;
    try {
      await api.deleteNoteReply(gid, bid, rid);
    } catch {
      toast('削除できませんでした');
    }
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const to = note ? { uid: note.uid, gname: ctx.group?.name ?? '' } : undefined;
    if (await busy($('[type="submit"]', form), () => api.addNoteReply(gid, bid, text.value, to))) {
      text.value = '';
      text.blur();
    }
  };

  const stops = await Promise.all([
    api.watchGroup(gid, (g) => {
      ctx.group = g;
      render();
    }),
    api.watchMembers(gid, (list) => {
      ctx.members = new Map(list.map((m) => [m.uid, m]));
      render();
    }),
    api.watchNote(gid, bid, (n) => {
      if (!n) {
        toast('このスレッドは削除されました');
        return nav.back();
      }
      note = n;
      render();
    }),
    api.watchNoteReplies(gid, bid, (list) => {
      replies = list;
      render();
    }),
  ]);
  return { el, dispose: () => stops.forEach((s) => s()) };
}

// ---- 立てる・直す ----

export function noteComposeScreen(nav: Nav, gid: string, edit?: BoardNote): Screen {
  let kind: BoardKind = edit?.kind ?? 'talk';
  const el = html(`
    <div class="sns">
      ${header(edit ? 'スレッドを直す' : '今日のスレッド', { back: true })}
      <form class="sns note-form" novalidate>
        <div class="sns-seg small" role="group" aria-label="種類">
          ${BOARD_KINDS.map((k) => `<button type="button" data-kind="${k.id}" class="k-${k.id}">${k.label}</button>`).join('')}
        </div>
        <textarea class="input" name="text" rows="7" maxlength="${BOARD_MAX}"></textarea>
        <div class="note-count"><span data-count>0</span> / ${BOARD_MAX}</div>
        <button type="submit" class="btn primary">${edit ? '直す' : '立てる'}</button>
        <p class="sns-note">グループのメンバーが見られて、返信できます。スレッドは1日1本までです（立てたあとも直せます）。返信がつくと、そのスレッドが上に上がります</p>
      </form>
    </div>`);
  const form = $<HTMLFormElement>('form', el);
  const text = $<HTMLTextAreaElement>('textarea', el);
  const countEl = $('[data-count]', el);
  if (edit) text.value = edit.text;
  const paint = () => {
    el.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    text.placeholder = PLACEHOLDER[kind];
    countEl.textContent = String(Array.from(text.value.trim()).length);
  };
  el.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => {
    b.onclick = () => {
      kind = b.dataset.kind as BoardKind;
      paint();
    };
  });
  text.oninput = paint;
  paint();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const ok = await busy($('[type="submit"]', form), () =>
      edit ? api.editNote(gid, edit.id, text.value, kind) : api.putNote(gid, text.value, kind),
    );
    if (!ok) return;
    toast(edit ? '直しました' : 'スレッドを立てました');
    nav.back();
  };
  // 開いたらすぐ書けるように
  queueMicrotask(() => text.focus());
  return { el };
}
