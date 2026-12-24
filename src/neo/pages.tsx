// メニューから開くページ。上の帯に、戻る・いまの場所の名前。中身は、いまのアプリの記録・グループ・クエストなど。
// 細かい画面（グループのタイムライン・ストア・設定など）は、いまのアプリの画面をそのまま新デザインの枠の中に出す（Old）。
// React Bits の部品：Carousel（統計）・Flowing Menu（グループ）・Card Swap と Line Sidebar（マイページ）

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft01Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { claimableAchievements, currentStreak } from '../achievements';
import { api } from '../cloud/api';
import type { Group } from '../cloud/groups';
import { dateKey } from '../cloud/model';
import { switchDesign } from '../design';
import { balance, claimLogin, fmtGumi, loginStatus, totalStudyMs } from '../gumi';
import { unseenNews } from '../news';
import { chatSeenKey } from '../pages/group/chat';
import { presenceOf } from '../pages/group/fmt';
import { createScreen, joinScreen, seenAt } from '../pages/group/groups';
import { openGroupScreen, openGroupTimeline } from '../pages/group';
import { rememberGroups } from '../pages/group/compose';
import { unreadInbox } from '../pages/group/inbox';
import { avatar } from '../pages/group/ui';
import { openMaterials, setCurrentMaterial } from '../pages/material';
import { myHistory, myProfile } from '../pages/my';
import { openLocker } from '../pages/store';
import { setTag } from '../pages/style';
import { presents } from '../presents';
import { claimQuest, claimSunday, dailyAllClear, dailyQuests, sundayBonus, weeklyQuests } from '../quests';
import { seasonsClosed } from '../seasons';
import { currentMaterialId, getSessions, settings } from '../store';
import { STARS, TAG_ITEMS, ownedTags } from '../styles';
import { TAG_MAX, shownTags, splitTag, tagById, tagHtml, tagsHtml } from '../tags';
import { MIN, fmtHM } from '../time';
import { resyncDrums } from '../ui/drum';
import { toast } from '../ui/toast';
import type { OldView } from './bridge';
import { Dot } from './clock';
import { bigHm, genres, head, inGenre, mats, weekByMat, type Mat } from './data';
import { closePage, openPage, pageBack } from './menu';
import Carousel from './rb/Carousel';
import CardSwap, { Card } from './rb/CardSwap';
import FlowingMenu from './rb/FlowingMenu';
import LineSidebar from './rb/LineSidebar';
import { B, S, redraw, set, useS, type PageId } from './store';
import { Icon } from './ui';
import { still } from './world';

const Big = ({ ms }: { ms: number }) => <span className="n-big" dangerouslySetInnerHTML={{ __html: bigHm(ms) }} />;
const Bar = ({ k }: { k: number }) => (
  <div className="n-barr">
    <i style={{ width: `${Math.min(100, Math.max(0, k) * 100).toFixed(1)}%` }} />
  </div>
);

function Frame({ title, up, right, children }: { title: string; up?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <div className="n-scroll">
        <div className="n-in">{children}</div>
      </div>
      <header className="n-bar">
        <div className="n-barin">
          <button type="button" className="n-back" aria-label={up ? `${up}へ戻る` : '最初の画面へ戻る'} onClick={pageBack}>
            <Icon i={ArrowLeft01Icon} s={24} w={2.2} />
          </button>
          <b className="n-ttl">
            {up && <small>{up}</small>}
            {title}
          </b>
          {right}
        </div>
      </header>
    </>
  );
}

/** いまのアプリの画面を1つ、このページの中に置く（中身と動きはそのまま） */
function Host({ view }: { view: OldView }) {
  const r = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>(`.view[data-view="${view}"]`),
      home = el?.parentElement;
    if (!el || !home) return;
    r.current!.append(el);
    return () => home.append(el);
  }, [view]);
  return <div ref={r} className="n-host" />;
}

/* ---- 統計：上の3枚のほかは、いまのアプリの統計（週・月・年、カレンダー、テスト、手入力、記録を消す） ---- */
function Stats() {
  const s = useS(),
    h = head(),
    goal = settings.dailyGoalMs,
    w = Math.min(s.W, 520),
    top = Math.max(goal, ...h.days, MIN);
  return (
    <Frame title="統計">
      <Carousel
        className="n-cr"
        baseWidth={w}
        aspectRatio={(w - 64) / 142}
        peek={32}
        gap={10}
        radius={24}
        frame={false}
        effect="scale"
        indicator="none"
        items={[
          <div className="n-cc" key="a">
            <span className="n-lab">今日</span>
            <Big ms={h.today} />
            {goal > 0 ? (
              <>
                <Bar k={h.today / goal} />
                <span className="n-note">
                  目標 {fmtHM(goal)}・{Math.floor((h.today / goal) * 100)}%
                </span>
              </>
            ) : (
              <span className="n-note">1日の目標は、設定で決められます</span>
            )}
          </div>,
          <div className="n-cc" key="b">
            <span className="n-lab">今週</span>
            <Big ms={h.week} />
            <span className="n-note">
              先週の今ごろより {fmtHM(Math.abs(h.diff))}
              {h.diff >= 0 ? '多い' : '少ない'}
            </span>
          </div>,
          <div className="n-cc" key="c">
            <span className="n-lab">つづいている日</span>
            <span className="n-big">
              {currentStreak()}
              <small>日</small>
            </span>
            <div className="n-dots" aria-hidden="true">
              {h.days.map((ms, i) => (
                <i key={i} style={{ opacity: ms ? 0.35 + (0.65 * ms) / top : 0.14, height: ms ? 8 + (18 * ms) / top : 5 }} />
              ))}
            </div>
          </div>,
        ]}
      />
      <Host view="stats" />
    </Frame>
  );
}

/* ---- グループ ---- */
interface Live {
  meta: string;
  live: string;
  fresh: number;
}
let groupCache: Group[] | null = null;
const liveCache: Record<string, Live> = {};
const NO_LIVE: Live = { meta: '', live: '', fresh: 0 };
async function readLive(g: Group): Promise<Live> {
  const today = dateKey(Date.now(), settings.dayBoundaryMin),
    ms = await api.getMembers(g.id),
    run = ms.filter((m) => presenceOf(m).kind === 'run'),
    did = ms.filter((m) => (m.days?.[today] ?? 0) > 0),
    all = did.reduce((t, m) => t + (m.days?.[today] ?? 0), 0);
  const [p, c] = await Promise.all([
    api.unreadCount(g.id, seenAt(g.id)).catch(() => 0),
    api.chatUnread(g.id, seenAt(chatSeenKey(g.id))).catch(() => 0),
  ]);
  return {
    fresh: p + c,
    meta: run.length ? `${run.length}人が勉強中` : `${ms.length}人`,
    live: run.length
      ? run.map((m) => `${m.name} ${presenceOf(m).text}`).join('　・　')
      : did.length
        ? `今日は ${did.length}人が勉強　・　合計 ${fmtHM(all)}`
        : '今日の1人目になろう',
  };
}
function Groups() {
  useS();
  const [list, setList] = useState(groupCache),
    [bad, setBad] = useState(false),
    [n, again] = useState(0),
    inbox = unreadInbox();
  useEffect(() => {
    let on = true;
    setBad(false);
    api
      .listGroups()
      .then((l) => {
        groupCache = l;
        rememberGroups(l);
        if (on) setList(l);
        for (const g of l)
          void readLive(g)
            .then((v) => {
              liveCache[g.id] = v;
              if (on) redraw();
            })
            .catch(() => undefined);
      })
      .catch(() => on && setBad(true));
    return () => {
      on = false;
    };
  }, [n]);
  return (
    <Frame
      title="グループ"
      right={
        <button type="button" className="n-act" onClick={() => document.dispatchEvent(new CustomEvent('inbox:open'))}>
          返信{inbox > 0 && <i className="n-num">{inbox > 9 ? '9+' : inbox}</i>}
        </button>
      }
    >
      {!list ? (
        <p className="n-msg">{bad ? '読み込めませんでした。オフラインかもしれません' : '読み込んでいます…'}</p>
      ) : list.length ? (
        <div className="n-flow" style={{ height: list.length * 96 }}>
          <FlowingMenu
            items={list.map((g) => {
              const v = liveCache[g.id] ?? NO_LIVE;
              return {
                text: g.name,
                marquee: (v.live || g.name) + '　',
                meta: `${v.fresh ? `新着${v.fresh > 9 ? '9+' : v.fresh}　` : ''}${v.meta || `${g.memberCount}人`}`,
              };
            })}
            speed={40}
            stretch={0.3}
            magnet={0.15}
            dimInactive
            imageShape="rounded"
            direction="alternate"
            duration={0.45}
            align="left"
            showArrow
            bgColor="transparent"
            textColor="var(--n-ink)"
            marqueeBgColor="var(--n-pad)"
            marqueeTextColor="var(--n-arrow)"
            borderColor="color-mix(in srgb,var(--n-sub) 34%,transparent)"
            ariaLabel="グループ"
            onItemClick={(_, i) => {
              const g = list[i];
              window.setTimeout(() => openGroupTimeline(g.id), still ? 0 : 160);
            }}
          />
        </div>
      ) : (
        <p className="n-msg">まだグループに入っていません。招待コードで参加するか、グループを作って友達を招待しましょう</p>
      )}
      {bad && (
        <button type="button" className="n-wide" onClick={() => again(n + 1)}>
          もう一度
        </button>
      )}
      <div className="n-pair">
        <button type="button" className="n-wide" onClick={() => openGroupScreen(createScreen)}>
          グループを作る
        </button>
        <button type="button" className="n-wide" onClick={() => openGroupScreen((v) => joinScreen(v))}>
          招待コードで参加
        </button>
      </div>
    </Frame>
  );
}

/* ---- マイページ ---- */
const TagEl = ({ id }: { id: string }) => {
  const t = tagById(id);
  return t ? <span className="n-gt" dangerouslySetInnerHTML={{ __html: tagHtml(t) }} /> : null;
};
/** いま着けているタグ（後ろに文字を足したものは、その形のまま） */
const worn = (): string[] => {
  const u = api.user();
  return u ? shownTags(u.uid, api.cachedProfile()?.tag).map((t) => t.id) : [];
};
function My() {
  const s = useS(),
    w = Math.min(s.W, 520),
    cw = Math.min(268, w - 104),
    u = api.user(),
    p = u ? api.cachedProfile() : null,
    ach = claimableAchievements().length,
    news = unseenNews();
  useEffect(() => {
    if (u && !p)
      void api
        .getProfile()
        .then(redraw)
        .catch(() => undefined);
  }, [u, p]);
  const rows: [string, () => void][] = [
    ['集めたタグ', () => set({ page: 'tags' })],
    ['グミの交換所', B.menu.store],
    [
      'ロッカー',
      () => {
        openLocker();
        B.showView('store');
      },
    ],
    [`実績${ach ? `　${ach}個 受け取れます` : ''}`, B.menu.ach],
    [`お知らせ${news ? `　新しい${news}件` : ''}`, B.menu.news],
    ['ランキング', B.menu.ranking],
    ...(seasonsClosed() ? [] : ([['ランク', () => B.showView('rank')]] as [string, () => void][])),
    [seasonsClosed() ? 'ホーム' : 'ホーム・シーズン', () => B.showView('event')],
    ['設定', B.menu.settings],
    ['旧デザインに戻す', () => switchDesign('old')],
  ];
  return (
    <Frame title="マイページ">
      <div className="n-swap">
        <CardSwap
          width={cw}
          height={168}
          cardDistance={26}
          verticalDistance={26}
          depth={60}
          skewAmount={0}
          visibleCards={3}
          autoplay={false}
          cardRadius={24}
          dim={0.3}
          hoverSpread={0}
          intro={!still}
          theme="dark"
          onCardClick={(i) => [() => (u ? myProfile() : B.openLogin()), () => openPage('stats'), myHistory][i]?.()}
        >
          <Card>
            <div className="n-cc n-id">
              <div className="n-ph">
                {p ? <span dangerouslySetInnerHTML={{ __html: avatar(p.icon, 42) }} /> : <span className="n-av">？</span>}
                <div>
                  <div className="n-nm">{p?.name ?? (u ? 'プロフィールを作る' : 'ゲスト')}</div>
                  <div className="n-note">{u ? `つづけて ${currentStreak()}日` : 'ログインするとグループに入れます'}</div>
                </div>
              </div>
              {/* 入りきらない長いタグは、いまのアプリと同じように左右へゆっくり動く（src/ui/tagslide.ts） */}
              <div className="n-tags" dangerouslySetInnerHTML={{ __html: u ? tagsHtml(u.uid, p?.tag) : '' }} />
            </div>
          </Card>
          <Card>
            <div className="n-cc">
              <span className="n-lab">これまでの合計</span>
              <Big ms={totalStudyMs()} />
              <span className="n-note">勉強した日 {new Set(getSessions().map((x) => dateKey(x.start, settings.dayBoundaryMin))).size}日</span>
            </div>
          </Card>
          <Card>
            <div className="n-cc">
              <span className="n-lab">グミ</span>
              <span className="n-big">
                {fmtGumi(balance())}
                <small>グミ</small>
              </span>
              <span className="n-note">押すと、もらった・使った履歴</span>
            </div>
          </Card>
        </CardSwap>
      </div>
      <LineSidebar
        items={rows.map((r) => r[0])}
        accentColor="var(--n-ink)"
        textColor="var(--n-ink)"
        markerColor="color-mix(in srgb,var(--n-sub) 60%,transparent)"
        showIndex={false}
        markerLength={44}
        markerGap={16}
        maxShift={14}
        itemGap={24}
        fontSize={1.22}
        smoothing={70}
        defaultActive={null}
        onItemClick={(i) => {
          window.setTimeout(rows[i][1], still ? 0 : 90);
        }}
      />
    </Frame>
  );
}
/** 集めたタグ：★ごとの一覧。押すと着ける・外す（見た目はアプリの本物のタグ） */
function Tags() {
  useS();
  const u = api.user(),
    on = worn(),
    has = (id: string) => on.some((x) => splitTag(x)[0] === id),
    star = (id: string) => {
      const r = TAG_ITEMS.find((x) => x.tag === id)?.rarity;
      return r ? STARS[r] : 0;
    },
    L = ownedTags(u?.uid).filter((id) => tagById(id));
  return (
    <Frame title="集めたタグ" up="マイページ">
      <div className="n-card">
        <div className="n-dh">
          <b>着けている</b>
          <span className="n-note">{u ? `${on.length} / ${TAG_MAX}` : 'ログインすると着けられます'}</span>
        </div>
        <div className="n-slots">
          {Array.from({ length: TAG_MAX }, (_, i) =>
            on[i] ? (
              <button
                key={i}
                type="button"
                aria-label={`${tagById(on[i])?.name ?? 'タグ'}を外す`}
                onClick={() => void setTag(splitTag(on[i])[0] ?? on[i])}
              >
                <TagEl id={on[i]} />
                <small>外す</small>
              </button>
            ) : (
              <button key={i} type="button" disabled>
                <small>あき</small>
              </button>
            ),
          )}
        </div>
      </div>
      {L.length === 0 && <p className="n-msg">まだタグを持っていません。交換所や実績で手に入ります</p>}
      {[6, 5, 4, 3, 2, 1, 0].map((k) => {
        const g = L.filter((id) => star(id) === k);
        return g.length ? (
          <section key={k} className="n-tg">
            <h2>
              {k ? '★'.repeat(k) : '実績・イベント'}
              <small>{g.length}個</small>
            </h2>
            <div className="n-tgrid">
              {g.map((id) => (
                <button key={id} type="button" aria-pressed={has(id)} onClick={() => void setTag(id)}>
                  <TagEl id={id} />
                  {has(id) && <Icon i={Tick02Icon} s={20} w={2.8} />}
                </button>
              ))}
            </div>
          </section>
        ) : null;
      })}
    </Frame>
  );
}

/* ---- クエスト ---- */
interface Row {
  note?: string;
  title: string;
  value: number;
  target: number;
  unit: 'ms' | 'count';
  reward: number;
  done: boolean;
  claimed: boolean;
  claim: () => number;
}
const Q = ({ r }: { r: Row }) => (
  <div className="n-q">
    <div>
      <b>{r.title}</b>
      <Bar k={r.value / Math.max(1, r.target)} />
      <span className="n-note">
        {r.unit === 'ms' ? `${fmtHM(r.value)} / ${fmtHM(r.target)}` : `${Math.min(r.value, r.target)} / ${r.target}`}
        {r.note ? `　${r.note}` : ''}
      </span>
    </div>
    <button
      type="button"
      className="n-btn"
      data-sfx="none"
      disabled={!r.done || r.claimed}
      onClick={() => {
        const n = r.claim();
        if (n) toast(`+${fmtGumi(n)}グミ`);
        redraw();
      }}
    >
      {r.claimed ? '受け取り済み' : `${r.reward}グミ`}
    </button>
  </div>
);
function Quest() {
  useS();
  const day = dailyQuests(),
    all = dailyAllClear(),
    week = weeklyQuests(),
    sun = sundayBonus(),
    st = loginStatus(),
    gifts = presents(),
    row = (q: (typeof day)[number]): Row => ({
      ...q,
      note: q.id === 'lap5' ? '旧デザインの next で進みます' : undefined,
      claim: () => (claimQuest(q) ? q.reward : 0),
    });
  return (
    <Frame title="クエスト">
      <div className="n-card n-list">
        <Q
          r={{
            title: `ログインボーナス ${st.day}日目`,
            value: st.claimed ? 1 : 0,
            target: 1,
            unit: 'count',
            reward: st.amount,
            done: !st.claimed,
            claimed: st.claimed,
            claim: claimLogin,
          }}
        />
        {gifts.length > 0 && (
          <div className="n-q">
            <div>
              <b>プレゼント</b>
              <span className="n-note">{gifts.length}件 届いています</span>
            </div>
            <button type="button" className="n-btn" onClick={B.openPresents}>
              開く
            </button>
          </div>
        )}
      </div>
      <div className="n-card n-list">
        <span className="n-lab">今日</span>
        {day.map((q) => (
          <Q key={q.key} r={row(q)} />
        ))}
        <Q
          r={{
            title: '今日のクエストを全部',
            value: day.filter((q) => q.done).length,
            target: day.length,
            unit: 'count',
            reward: all.reward,
            done: all.done,
            claimed: all.claimed,
            claim: () => (claimQuest(all) ? all.reward : 0),
          }}
        />
      </div>
      <div className="n-card n-list">
        <span className="n-lab">今週</span>
        {week.map((q) => (
          <Q key={q.key} r={row(q)} />
        ))}
        {sun.today && (
          <Q
            r={{
              title: '日曜ボーナス（1時間ごと）',
              value: sun.value,
              target: sun.target,
              unit: 'ms',
              reward: sun.reward,
              done: sun.done,
              claimed: sun.claimed,
              claim: claimSunday,
            }}
          />
        )}
      </div>
      <button type="button" className="n-wide" onClick={() => B.showView('event')}>
        {seasonsClosed() ? 'ホーム（お知らせ・今週の目標）' : 'ホーム（シーズン・お知らせ）'}
      </button>
    </Frame>
  );
}

/* ---- 教材 ---- */
function Mats() {
  useS();
  const wk = weekByMat(),
    cur = currentMaterialId(),
    G = genres(),
    box = (t: string, L: Mat[]) => (
      <div className="n-card n-list" key={t}>
        {t && <span className="n-lab">{t}</span>}
        {L.map((m) => {
          const ms = m.id ? (wk.get(m.id) ?? 0) : 0,
            me = m.id === cur;
          return (
            <button
              type="button"
              className="n-mr"
              key={m.id ?? '-'}
              aria-pressed={me}
              onClick={() => {
                setCurrentMaterial(me ? null : m.id);
              }}
            >
              <Dot m={m} />
              <span>{m.name}</span>
              <em>{ms >= MIN ? `今週 ${fmtHM(ms)}` : ''}</em>
              {me ? <Icon i={Tick02Icon} s={22} w={2.4} /> : <i className="n-sp" />}
            </button>
          );
        })}
      </div>
    );
  return (
    <Frame
      title="教材"
      right={
        <button type="button" className="n-act" onClick={() => openMaterials('manage')}>
          足す・直す
        </button>
      }
    >
      {mats().length === 0 ? (
        <p className="n-msg">教材を作ると、教材ごとに時間を分けて記録できます</p>
      ) : G.length ? (
        G.map((g) => box(g, inGenre(g)))
      ) : (
        box('', mats())
      )}
      <p className="n-msg">押した教材で、次から計ります</p>
    </Frame>
  );
}

const VIEW: Partial<Record<PageId, React.FC>> = { stats: Stats, group: Groups, my: My, tags: Tags, quest: Quest, mats: Mats },
  LAB: Record<string, string> = { stats: '統計', group: 'グループ', my: 'マイページ', tags: '集めたタグ', quest: 'クエスト', mats: '教材' };
export function Pages() {
  const s = useS(),
    [id, setId] = useState<PageId | null>(null),
    mine = s.page && s.page !== 'old' ? s.page : null,
    show = s.phase === 'page' && !!mine;
  useEffect(() => {
    if (mine) {
      setId(mine);
      return;
    }
    const t = setTimeout(() => setId(null), still ? 0 : 170);
    return () => clearTimeout(t);
  }, [mine]);
  const now = mine ?? id,
    V = now ? VIEW[now] : null;
  return V ? (
    <section className={`n-page${show ? ' n-on' : ''}`} key={now} aria-label={LAB[now!]}>
      <V />
    </section>
  ) : null;
}

/** 借りていた、いまのアプリの画面を、もとの場所に返す */
export function returnViews(): void {
  const v = document.querySelector<HTMLElement>('#neo .views');
  if (!v) return;
  document.querySelector('#chrome')?.before(v);
  // 置き場所を移すと、横の位置とドラムの位置が消えるので合わせ直す（最初の画面は、まん中のタイマー）
  const pager = v.querySelector<HTMLElement>('#pager');
  if (pager) pager.scrollLeft = pager.clientWidth;
  resyncDrums(v);
}

/** いまのアプリの画面を、枠の中に出すところ。下は玉（最初の画面へ）のために空けてある */
export function Old() {
  const s = useS(),
    r = useRef<HTMLDivElement>(null),
    on = s.phase === 'page' && s.page === 'old',
    bare = s.old === 'event' || s.old === 'rank' || (s.old === 'group' && !api.user());
  useLayoutEffect(() => {
    const v = document.querySelector<HTMLElement>('#app > .views');
    if (v) {
      r.current!.append(v);
      resyncDrums(v);
    }
    // 途中で止まって画面ごと消えるときも、先に返しておく
    return returnViews;
  }, []);
  return (
    <>
      <div className={`n-old${on ? ' n-on' : ''}${on && bare ? ' n-bare' : ''}`} ref={r} />
      {on && bare && (
        <button
          type="button"
          className="n-back n-oback"
          aria-label={s.from ? '戻る' : '最初の画面へ戻る'}
          onClick={() => (S.from ? openPage(S.from) : closePage())}
        >
          <Icon i={ArrowLeft01Icon} s={24} w={2.2} />
        </button>
      )}
    </>
  );
}
