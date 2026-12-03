// グループのメンバーの統計（ランキング・メンバー一覧・投稿のアイコンから開く）。
// 見られるのは、メンバー文書にある直近2週間の日ごと・教材ごとの時間と、今月・先月・累計。

import { api } from '../../cloud/api';
import { bannerHtml, paintBanners } from '../banner';
import { rankKeys, type Member } from '../../cloud/groups';
import { matBreakdown, sumDays, weekKeys, type MatSlice } from '../../cloud/model';
import { activeMaterials, addMaterial, settings } from '../../store';
import { toast } from '../../ui/toast';
import { MATERIAL_CHANGE } from '../material';
import { fmtHM } from '../../time';
import { columnsHtml, donutHtml } from '../../ui/charts';
import { $, esc, html } from '../../ui/dom';
import { bindMemberDay, memberDayHtml, type MemberDayTab } from './member-day';
import type { Post } from '../../cloud/posts';
import { bindPosts, postHtml, type PostCtx } from './timeline';
import { avatarWithPresence, header, nameHtml, onlyPresenceChanged, patchPresence, presenceLabel, tickPresence, type Nav, type Screen } from './ui';

/** その人の直近2週間の教材（名前と色。教材なしは除く） */
function theirMaterials(m: Member): { key: string; n: string; c: string }[] {
  const out = new Map<string, { key: string; n: string; c: string }>();
  for (const day of Object.values(m.mats ?? {})) {
    for (const [key, v] of Object.entries(day)) {
      if (key === '_' || !v?.n || v.n === '教材なし' || out.has(key)) continue;
      out.set(key, { key, n: v.n, c: v.c });
    }
  }
  return [...out.values()];
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const DAY = 24 * 60 * 60 * 1000;

/** '2026-11-27' → { label: '11/27', sub: '金' } */
function dayLabel(key: string): { label: string; sub: string } {
  const [y, m, d] = key.split('-').map(Number);
  return { label: `${m}/${d}`, sub: WEEKDAYS[new Date(y, m - 1, d).getDay()] };
}

export async function memberScreen(nav: Nav, gid: string, uid: string): Promise<Screen> {
  let member: Member | null = null;
  let ownerId = '';
  /** 0 = 今週、1 = 先週（メンバー文書には2週間分しかない） */
  let week = 0;
  /** 詳細を出している日（'2026-11-30'）。null なら今日（先週なら記録のあるいちばん新しい日） */
  let selKey: string | null = null;
  let dayTab: MemberDayTab = 'hour';
  /** 統計／この人の投稿（2026-12-03、ユーザーの希望「その人だけの過去のタイムライン」） */
  let mtab: 'stats' | 'posts' = 'stats';
  let posts: Post[] | null = null;
  let stopPosts: (() => void) | null = null;
  const ctx: PostCtx = { gid, group: null, members: new Map() };
  const memberPostsHtml = () =>
    !posts
      ? '<div class="sns-loading">読み込んでいます…</div>'
      : posts.length
        ? `<div class="sns-card" data-mposts>${posts.map((p) => postHtml(p, ctx)).join('')}</div>${posts.length >= 100 ? '<p class="sns-lead">新しい100件を出しています</p>' : ''}`
        : '<div class="sns-card sns-hero"><div class="sns-hero-title">まだ投稿がありません</div></div>';
  const el = html(`
    <div class="sns">
      ${header('統計', { back: true })}
      <div data-body><div class="sns-loading">読み込んでいます…</div></div>
    </div>`);
  const body = $('[data-body]', el);
  // 投稿のタブ：いいね・返信・写真（タイムラインと同じ動き）
  bindPosts(body, nav, ctx, (pid) => posts?.find((p) => p.id === pid));

  const render = () => {
    const m = member;
    if (!m) {
      body.innerHTML = '<div class="sns-error">このメンバーはグループにいません</div>';
      return;
    }
    const now = Date.now();
    const opt = { boundaryMin: settings.dayBoundaryMin, weekStartsOn: settings.weekStartsOn };
    const today = rankKeys(now).today;
    const keys = weekKeys(now - week * 7 * DAY, opt);
    const month = today[0].slice(0, 7);
    const weekName = week === 0 ? '今週' : '先週';

    // 教材の積む順は、その週に多かった順（いちばん多い教材をいちばん下に）
    const parts = matBreakdown(m, keys);
    const sel =
      selKey && keys.includes(selKey)
        ? selKey
        : week === 0
          ? today[0]
          : ([...keys].reverse().find((k) => (m.days?.[k] ?? 0) > 0) ?? keys[6]);
    const order = new Map(parts.map((p, i) => [p.key, i]));
    const cols = keys.map((k) => {
      const day = matBreakdown(m, [k]);
      return {
        ...dayLabel(k),
        mark: k === today[0],
        sel: k === sel,
        off: k > today[0],
        segs: day
          .sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99))
          .map((s: MatSlice) => ({ ms: s.ms, color: s.c })),
      };
    });
    const first = dayLabel(keys[0]).label;
    const last = dayLabel(keys[6]).label;

    const statsHtml = `
        <div class="stat-grid">
          <div><span class="label">今日</span><span class="value">${esc(fmtHM(sumDays(m.days, today)))}</span></div>
          <div><span class="label">今週</span><span class="value">${esc(fmtHM(sumDays(m.days, weekKeys(now, opt))))}</span></div>
          <div><span class="label">今月</span><span class="value">${m.sums ? esc(fmtHM(m.sums.months[month] ?? 0)) : '—'}</span></div>
          <div><span class="label">累計</span><span class="value">${m.sums ? esc(fmtHM(m.sums.all)) : '—'}</span></div>
        </div>
        <div class="sns-card sns-section">
          <div class="sns-section-head">
            <span>学習推移</span>
            <span class="week-switch">
              <button type="button" data-week="1" aria-label="先週"${week === 1 ? ' disabled' : ''}>‹</button>
              <span>${weekName} ${esc(first)}〜${esc(last)}</span>
              <button type="button" data-week="0" aria-label="今週"${week === 0 ? ' disabled' : ''}>›</button>
            </span>
          </div>
          ${columnsHtml(cols, settings.durationStyle, 150, true)}
          <div class="mem-day-hint">棒を押すと、その日の詳細が下に出ます</div>
        </div>
        <div class="sns-card sns-section mem-day-card">
          ${memberDayHtml(m, sel, settings.dayBoundaryMin, dayTab)}
        </div>
        <div class="sns-card sns-section">
          <div class="sns-section-head"><span>${weekName}の教材の割合</span></div>
          ${
            parts.length
              ? donutHtml(
                  parts.map((p) => ({ ms: p.ms, color: p.c, label: p.n, img: m.matImgs?.[p.key] })),
                  weekName,
                )
              : `<div class="sns-lead">${weekName}の記録はまだありません</div>`
          }
        </div>
        ${
          m.uid === api.user()?.uid
            ? ''
            : (() => {
                const list = theirMaterials(m);
                if (!list.length) return '';
                const have = new Set(activeMaterials().map((x) => x.name));
                return `
        <div class="sns-card sns-section">
          <div class="sns-section-head"><span>この人の教材</span><span class="sns-row-sub">直近2週間</span></div>
          ${list
            .map(
              (x) => `
            <div class="mem-mat">
              ${
                m.matImgs?.[x.key]
                  ? `<span class="mthumb" style="--s:32px"><img src="${esc(m.matImgs[x.key])}" alt=""></span>`
                  : `<span class="mthumb" style="--s:32px;background:${esc(x.c)}"><span>${esc([...x.n][0] ?? '')}</span></span>`
              }
              <span class="mem-mat-name">${esc(x.n)}</span>
              ${
                have.has(x.n)
                  ? '<span class="mem-mat-have">追加ずみ</span>'
                  : `<button type="button" class="btn dark small mem-mat-add" data-add-mat="${esc(x.key)}">＋ 自分の教材に</button>`
              }
            </div>`,
            )
            .join('')}
        </div>`;
              })()
        }
        <p class="sns-note">グループで見られるのは、直近2週間の日ごとの時間と記録、今月・累計です。色はこの人の教材の色です</p>
`;
    // 描き直しても見ている位置はそのまま（いいねなど）
    const scv = el.closest<HTMLElement>('.view');
    const keepY = scv?.scrollTop ?? 0;
    body.innerHTML = `
      <div class="sns">
        <div class="sns-card sns-hero has-tb" style="padding:20px 16px">
          ${bannerHtml(m.style, true)}
          ${avatarWithPresence(m.icon, m, 64)}
          <div class="sns-row-title" style="font-size:18px;justify-content:center">${nameHtml(m.uid, m.name, { owner: m.uid === ownerId, tag: m.tag })}</div>
          ${presenceLabel(m, 'mem-pres')}
          ${m.goal ? `<div class="mem-goal">🎯 ${esc(m.goal)}</div>` : ''}
          ${m.bio ? `<div class="mem-bio">${esc(m.bio)}</div>` : ''}
        </div>
        <div class="sns-seg mem-tabs" role="group" aria-label="表示">
          <button type="button" data-mtab="stats" aria-pressed="${mtab === 'stats'}">統計</button>
          <button type="button" data-mtab="posts" aria-pressed="${mtab === 'posts'}">投稿${posts ? ` ${posts.length >= 100 ? '100+' : posts.length}` : ''}</button>
        </div>
        ${mtab === 'stats' ? statsHtml : memberPostsHtml()}
      </div>`;
    if (scv) scv.scrollTop = keepY;
    paintBanners(body);
    body.querySelectorAll<HTMLElement>('[data-mtab]').forEach((b) => {
      b.onclick = () => {
        mtab = b.dataset.mtab as typeof mtab;
        if (mtab === 'posts' && !stopPosts) {
          stopPosts = () => undefined;
          void api
            .watchMemberPosts(gid, uid, (list) => {
              posts = list;
              if (mtab === 'posts') render();
            })
            .then((s) => (stopPosts = s));
        }
        render();
      };
    });
    if (mtab === 'posts') return;
    body.querySelectorAll<HTMLElement>('[data-add-mat]').forEach((b) => {
      b.onclick = () => {
        const x = theirMaterials(m).find((y) => y.key === b.dataset.addMat);
        if (!x) return;
        const img = m.matImgs?.[x.key];
        addMaterial(x.n, { ...(img ? { img } : {}) });
        document.dispatchEvent(new CustomEvent(MATERIAL_CHANGE));
        toast(`「${x.n}」を自分の教材に追加しました（番号は1から）`);
        render();
      };
    });
    body.querySelectorAll<HTMLElement>('[data-week]').forEach((b) => {
      b.onclick = () => {
        week = Number(b.dataset.week);
        selKey = null;
        render();
      };
    });
    body.querySelectorAll<HTMLElement>('[data-col]').forEach((b) => {
      b.onclick = () => {
        selKey = keys[Number(b.dataset.col)];
        // 描き直してもスクロールの位置を保つ（いちばん近いスクロールする親）
        let sc: HTMLElement | null = el;
        while (sc && sc.scrollHeight <= sc.clientHeight) sc = sc.parentElement;
        const top = sc?.scrollTop ?? 0;
        render();
        if (sc) sc.scrollTop = top;
      };
    });
    bindMemberDay($('.mem-day-card', body), m, sel, settings.dayBoundaryMin, (t) => {
      dayTab = t;
      render();
    });
  };

  const stops = await Promise.all([
    api.watchGroup(gid, (g) => {
      ownerId = g?.ownerId ?? '';
      ctx.group = g;
      render();
    }),
    api.watchMembers(gid, (list) => {
      ctx.members = new Map(list.map((x) => [x.uid, x]));
      const next = list.find((x) => x.uid === uid) ?? null;
      const same = !!member && !!next && onlyPresenceChanged([member], [next]);
      member = next;
      if (member) $('.sns-head-title', el).textContent = `${member.name}の統計`;
      if (same) patchPresence(el, () => member ?? undefined);
      else render();
    }),
  ]);
  const stopTick = tickPresence(el, () => member ?? undefined);
  return {
    el,
    dispose: () => {
      stops.forEach((s) => s());
      stopPosts?.();
      stopTick();
    },
  };
}
