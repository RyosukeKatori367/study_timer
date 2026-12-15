// 開発用の偽のグループ機能（?fake で開いたときだけ読み込む。公開版には入らない）。
// Firebase につながずに、画面の見た目と動きを確かめるためのもの。
// ?fake     … ログインしていない状態から
// ?fake=in  … ログインしてグループに2つ入っている状態から

import type { FesFinal, FesMember } from '../fes';
import type { Api } from './api';
import type { CloudUser } from './account';
import { USER_CHANGE } from './account';
import type { Group, Member } from './groups';
import { DEVELOPER_UIDS, dateKey, newInviteCode, normalizeCode, postFromSession, type UserDoc } from './model';
import type { Post, Reply } from './posts';
import type { RankDoc } from './rank';
import type { Message } from './chat';
import type { BoardNote } from './board';
import { boardDay, boardId, type BoardKind } from './model';
import { DEFAULT_POST_PREFS } from './model';
import { materialById, settings } from '../store';
import { materialColor } from '../colors';
import { weekKeys } from './model';

const MIN = 60000;
const now = Date.now();
const wait = (ms = 250) => new Promise<void>((r) => setTimeout(r, ms));

let user: CloudUser | null = null;
let profile: UserDoc | null = null;
/** アンケートで選んだもの（偽物） */
let fakeVote: string | null = null;

const today = dateKey(now, settings.dayBoundaryMin);
const week = weekKeys(now, { boundaryMin: settings.dayBoundaryMin, weekStartsOn: settings.weekStartsOn });
const d = (todayMin: number, weekMin: number) => {
  const out: Record<string, number> = { [today]: todayMin * MIN };
  const other = week.find((k) => k !== today && k < today) ?? week[0];
  if (other !== today) out[other] = Math.max(0, weekMin - todayMin) * MIN;
  return out;
};

const people: Record<string, { name: string; icon: { c: string; h: number } }> = {
  me: { name: 'そら', icon: { c: 'そ', h: 170 } },
  dev: { name: 'りょう', icon: { c: '🧪', h: 280 } },
  haru: { name: 'はる', icon: { c: 'は', h: 25 } },
  yuu: { name: 'ゆう', icon: { c: 'ゆ', h: 45 } },
  rin: { name: 'りん', icon: { c: '🐱', h: 330 } },
  kei: { name: 'けい', icon: { c: 'け', h: 210 } },
};

/** 偽のフェス（参加した人と盤面） */
const fakeSnaps: Record<string, Record<string, string>> = {};
let fakeFinal: FesFinal | null = null;
const fakeUnique: Record<string, { uid: string; name: string }> = {};
const fakeRank: Record<string, RankDoc> = {};
const fakeFesDays = (h: number[]): Record<string, number> =>
  Object.fromEntries(h.map((x, i) => [`2026-12-0${i + 2}`, x * 3600000]).filter(([, v]) => (v as number) > 0));
const fakeFes: FesMember[] = [
  { uid: 'dev', team: 'kotsu', ms: 9.5 * 3600000, days: fakeFesDays([3, 2.5, 4]), used: 20, ...people.dev, tag: 'dev' },
  { uid: 'haru', team: 'kotsu', ms: 6 * 3600000, days: fakeFesDays([2, 2, 2]), used: 12, ...people.haru },
  { uid: 'yuu', team: 'oikomi', ms: 4 * 3600000, days: fakeFesDays([0, 1, 3]), used: 8, ...people.yuu },
  { uid: 'rin', team: 'oikomi', ms: 8 * 3600000, days: fakeFesDays([1, 2, 5]), used: 25, ...people.rin },
  { uid: 'kei', team: 'oikomi', ms: 2 * 3600000, days: fakeFesDays([1, 0.5, 0.5]), used: 4, ...people.kei },
  { uid: 'x1', team: 'kotsu', ms: 1 * 3600000, days: fakeFesDays([1]), used: 0 },
];
const fakeBoard: Record<string, string> = Object.fromEntries(
  Array.from({ length: 60 }, (_, i) => [`c${(i * 37) % 192}`, i % 3 === 0 ? 'oikomi' : 'kotsu']),
);

/** 偽の教材の画像（色の地に白い文字） */
function fakeImg(color: string, text: string): string {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, 96, 96);
  g.fillStyle = 'rgba(255,255,255,.9)';
  g.fillRect(10, 58, 76, 8);
  g.font = 'bold 34px sans-serif';
  g.textAlign = 'center';
  g.fillText(text, 48, 46);
  return c.toDataURL('image/jpeg', 0.8);
}

const BOOKS: Record<string, [string, string][]> = {
  me: [['リードα', '#338ced'], ['名門の森', '#e76624'], ['英単語', '#00a888']],
  dev: [['青チャート', '#338ced'], ['速読英単語', '#e76624']],
  haru: [['リードα', '#338ced'], ['化学の新研究', '#e76624'], ['古文単語', '#00a888'], ['教材なし', '#d9d9d9']],
  yuu: [['ターゲット1900', '#338ced']],
  rin: [['数学IA', '#338ced'], ['物理基礎', '#e76624']],
  kei: [['英文法', '#338ced'], ['現代文', '#e76624']],
};

/** 日ごとの合計を、その人の教材に 5:3:2 くらいで分ける */
function split(uid: string, days: Record<string, number>) {
  const books = BOOKS[uid] ?? [['教材なし', '#d9d9d9']];
  const w = [5, 3, 2, 1].slice(0, books.length);
  const sum = w.reduce((a, b) => a + b, 0);
  return Object.fromEntries(
    Object.entries(days).map(([k, ms]) => [k, Object.fromEntries(books.map(([n, c], i) => [`m${i}`, { n, c, ms: Math.round((ms * w[i]) / sum) }]))]),
  );
}

/** 日ごとの記録の写し（見本）：教材ごとに、朝から順に1回ずつ。ラップは10〜20分くらい */
function fakeLogs(mats: ReturnType<typeof split>): NonNullable<Member['logs']> {
  const out: NonNullable<Member['logs']> = {};
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (const [k, day] of Object.entries(mats)) {
    const [y, mo, da] = k.split('-').map(Number);
    let t = new Date(y, mo - 1, da, 8, Math.floor(rnd() * 50)).getTime();
    out[k] = Object.entries(day)
      .filter(([, v]) => v.ms >= 60000)
      .map(([key, v], i) => {
        const laps: number[] = [];
        let left = v.ms;
        while (left > 0) {
          const l = Math.min(left, Math.round((10 + rnd() * 10) * 60000));
          laps.push(l);
          left -= l;
        }
        const s = t;
        t += v.ms + Math.round((30 + rnd() * 90) * 60000);
        const pomo = i === 2;
        return pomo
          ? { s, e: s + v.ms * 1.2, ms: v.ms, k: key, md: 'pomoCycle' }
          : { s, e: s + v.ms, ms: v.ms, k: key, md: i === 1 ? 'timer' : 'stopwatch', f: 12 + i * 30, l: laps, ...(i === 1 ? { u: '講' } : {}) };
      });
  }
  return out;
}

function member(uid: string, todayMin: number, weekMin: number, joined: number): Member {
  const p = uid === 'me' && profile ? profile : people[uid];
  const days = d(todayMin, weekMin);
  const month = Object.values(days).reduce((a, b) => a + b, 0) * 3;
  const sums = { all: month * 7, months: { [today.slice(0, 7)]: month } };
  const matImgs = uid === 'haru' ? { m0: fakeImg('#1e5bd8', 'α'), m1: fakeImg('#ef6c1a', '化') } : undefined;
  const tag = uid === 'haru' ? { tag: 'one-gamma|ur-meikyo|fes-kotsu' } : uid === 'yuu' ? { tag: 'ur-keisetsu' } : {};
  // 使っているテーマと模様（帯の見本）
  const styles: Record<string, { t: string; p: string }> = {
    me: { t: settings.theme, p: settings.pattern },
    haru: { t: 't:sakura', p: 'p:sakura' },
    dev: { t: 't:midnight', p: 'p:stars' },
    yuu: { t: 't:ramune', p: 'p:none' },
    rin: { t: 't:hojicha', p: 'p:none' },
    kei: { t: 't:aurora', p: 'p:none' },
  };
  const style = styles[uid] ? { style: styles[uid] } : {};
  // ひとことと志望大学（見本）
  const prof: Record<string, { bio: string; goal: string }> = {
    haru: { bio: '朝型。毎日5時起き', goal: '大阪大学 工学部' },
    dev: { bio: 'グミ勉つくってます', goal: '東京科学大学' },
  };
  // 今いるかどうか（見本）
  const pres: Record<string, { seen: number; act: 'on' | 'run' | 'off'; runFrom?: number }> = {
    me: { seen: now, act: 'on' },
    haru: { seen: now - 20 * 60000, act: 'run', runFrom: now - 47 * 60000 },
    dev: { seen: now - 60000, act: 'on' },
    yuu: { seen: now - 25 * 60000, act: 'off' },
    rin: { seen: now - 3 * 3600000, act: 'off' },
  };
  const mats = split(uid, days);
  // kei は古いアプリのまま（1日の詳細はまだ見られない）の見本
  const logs = uid === 'kei' ? {} : { logs: fakeLogs(mats) };
  return { uid, name: p.name, icon: p.icon, joinedAt: joined, joinCode: '', days, mats, sums, ...logs, lastStudyAt: now, ...(matImgs ? { matImgs } : {}), ...tag, ...style, ...(prof[uid] ?? {}), ...(pres[uid] ?? {}) };
}

interface FakeGroup {
  g: Group;
  members: Member[];
  posts: Post[];
  replies: Map<string, Reply[]>;
  messages: Message[];
  /** 掲示板のスレッドと返信 */
  notes: BoardNote[];
  noteReplies: Map<string, Reply[]>;
}

const groups = new Map<string, FakeGroup>();
/** 写真の大きい版（投稿の id → data URL） */
const fullPhotos = new Map<string, string>();
const invites = new Map<string, string>();

function seed(): void {
  const g1: FakeGroup = {
    g: { id: 'g1', name: '物理勉強会', hue: 210, ownerId: 'me', code: 'K7Q2MXRA', memberCount: 5, lastMember: 'kei', createdAt: now },
    members: [member('me', 173, 610, 1), member('dev', 95, 400, 2), member('haru', 123, 820, 3), member('yuu', 80, 300, 4), member('rin', 0, 120, 5)],
    posts: [],
    replies: new Map(),
    messages: [],
    notes: [],
    noteReplies: new Map(),
  };
  const msg = (uid: string, ago: number, text: string): Message => ({
    id: `c${ago}${uid}`,
    uid,
    name: people[uid].name,
    icon: people[uid].icon,
    text,
    createdAt: now - ago * MIN,
    at: now - ago * MIN,
    pending: false,
  });
  g1.messages = [
    msg('haru', 60 * 25, '明日の小テストの範囲どこまでだっけ'),
    msg('yuu', 60 * 25 - 2, 'p.120まで！'),
    msg('haru', 60 * 25 - 3, 'ありがと'),
    msg('dev', 95, '今日21時から一緒にポモドーロやる人いる？'),
    msg('me', 90, 'やる！'),
    msg('haru', 88, '自分もやる'),
    msg('haru', 87, '25分×4セットでいい？'),
    msg('dev', 30, 'おつかれー。リードα 240番まで終わった'),
  ];
  const post = (id: string, uid: string, ago: number, extra: Partial<Post>): Post => ({
    id,
    uid,
    name: people[uid].name,
    icon: people[uid].icon,
    createdAt: now - ago * MIN,
    at: now - ago * MIN,
    pending: false,
    sessionId: id,
    mode: 'stopwatch',
    start: now - ago * MIN - 120 * MIN,
    end: now - ago * MIN,
    studyMs: 120 * MIN,
    comment: '',
    likes: [],
    ...extra,
  });
  g1.posts = [
    post('p1', 'haru', 12, {
      studyMs: 123 * MIN,
      material: { name: 'リードα', color: '#338ced', img: fakeImg('#1e5bd8', 'α') },
      laps: { from: 231, count: 10 },
      lapMs: [11, 13, 12, 10, 14, 12, 11, 15, 13, 12].map((m) => m * MIN),
      away: { n: 2, ms: 6 * MIN },
      comment: '力学おわった！円運動むずい',
      likes: ['me', 'yuu', 'dev'],
      replyCount: 2,
    }),
    post('p2', 'me', 64, { mode: 'pomoCycle', studyMs: 50 * MIN, material: { name: '名門の森', color: '#e76624' }, likes: ['haru'] }),
    post('p3', 'dev', 190, { mode: 'timer', studyMs: 80 * MIN, comment: '英語長文3題', laps: { from: 12, count: 3 } }),
    post('p4', 'yuu', 60 * 26, { mode: 'timerUp', studyMs: 45 * MIN }),
  ];
  g1.replies.set('p1', [
    { id: 'r1', uid: 'me', name: people.me.name, icon: people.me.icon, text: 'おつかれ！円運動わかる', createdAt: now - 8 * MIN, at: now - 8 * MIN, pending: false },
    { id: 'r2', uid: 'haru', name: people.haru.name, icon: people.haru.icon, text: '明日いっしょにやろ', createdAt: now - 5 * MIN, at: now - 5 * MIN, pending: false },
  ]);
  const g2: FakeGroup = {
    g: { id: 'g2', name: '2年3組 受験組', hue: 25, ownerId: 'kei', code: 'ZP4H9WQE', memberCount: 3, lastMember: 'me', createdAt: now },
    members: [member('kei', 60, 500, 1), member('me', 173, 610, 2), member('yuu', 80, 300, 3)],
    posts: [],
    replies: new Map(),
    messages: [],
    notes: [],
    noteReplies: new Map(),
  };
  // 掲示板（2026-12-14）
  const day = (ago: number) => boardDay(now - ago * MIN, settings.dayBoundaryMin);
  const note = (uid: string, ago: number, kind: BoardKind, text: string, last: number, extra: Partial<BoardNote> = {}): BoardNote => ({
    id: boardId(uid, day(ago)),
    uid,
    name: people[uid].name,
    icon: people[uid].icon,
    text,
    kind,
    day: day(ago),
    createdAt: now - ago * MIN,
    lastAt: now - last * MIN,
    at: now - ago * MIN,
    last: now - last * MIN,
    likes: [],
    pending: false,
    ...extra,
  });
  const rep = (id: string, uid: string, ago: number, text: string): Reply => ({ id, uid, name: people[uid].name, icon: people[uid].icon, text, createdAt: now - ago * MIN, at: now - ago * MIN, pending: false });
  g1.notes = [
    note('haru', 180, 'ask', '名門の森の円運動の問題、遠心力を入れるときと入れないときの違いがいまいちわからない…\nだれか説明してほしい', 6, { replyCount: 3, likes: ['yuu'] }),
    note('dev', 60 * 9, 'goal', '今日は数学の青チャ IIB を 50 題やりきる。終わったらここに報告する', 40, { replyCount: 1, likes: ['me', 'haru', 'rin'] }),
    note('yuu', 60 * 20, 'tip', '英単語、寝る前の15分と朝の10分で同じ範囲を回すと定着がぜんぜん違った。おすすめ', 60 * 20, { likes: ['dev'] }),
    note('rin', 60 * 30, 'talk', '冬期講習の申し込み、みんなどれ取った？', 60 * 26, { replyCount: 2 }),
  ];
  g1.noteReplies.set(g1.notes[0].id, [
    rep('nr1', 'dev', 150, '回転する人から見るなら遠心力を入れる、外から見るなら入れない（向心力だけ）'),
    rep('nr2', 'yuu', 40, 'どっちで解くか最初に決めるのが大事って先生も言ってた'),
    rep('nr3', 'haru', 6, 'なるほど！外から見る方で統一してみる'),
  ]);
  g1.noteReplies.set(g1.notes[1].id, [rep('nr4', 'me', 40, '自分も IIB やる。いっしょにがんばろ')]);
  g1.noteReplies.set(g1.notes[3].id, [rep('nr5', 'haru', 60 * 27, '物理と英語'), rep('nr6', 'me', 60 * 26, '数学だけ！')]);
  // 2つのグループに出した投稿（返信はどちらから見ても同じ）
  const shared = g1.posts.find((p) => p.id === 'p2');
  if (shared) {
    shared.copies = { g1: 'p2', g2: 'p2' };
    shared.replyCount = 1;
    g2.posts = [{ ...shared, likes: [...shared.likes] }];
    const r = rep('r9', 'kei', 30, 'ポモドーロえらい。名門の森どこまで進んだ？');
    g1.replies.set('p2', [r]);
    g2.replies.set('p2', [r]);
  }
  for (const fg of [g1, g2]) {
    groups.set(fg.g.id, fg);
    invites.set(fg.g.code, fg.g.id);
  }
}

// ---- 見張り ----
type Fn = () => void;
const listeners = new Set<Fn>();
const changed = () => listeners.forEach((f) => f());
function watch(fn: Fn): () => void {
  listeners.add(fn);
  queueMicrotask(fn);
  return () => listeners.delete(fn);
}

function me(): string {
  if (!user) throw new Error('ログインしていません');
  return user.uid;
}

function setUser(u: CloudUser | null): void {
  user = u;
  document.dispatchEvent(new CustomEvent(USER_CHANGE));
}

const fg = (gid: string): FakeGroup => {
  const x = groups.get(gid);
  if (!x || !x.members.some((m) => m.uid === user?.uid)) throw Object.assign(new Error('permission'), { code: 'permission-denied' });
  return x;
};

export function makeFakeApi(loggedIn: boolean, real: Api): Api {
  DEVELOPER_UIDS.push('dev');
  if (loggedIn) {
    user = { uid: 'me', email: 'sora@example.com' };
    profile = { name: 'そら', bio: '物理がんばる', goal: '東京科学大学', icon: { c: 'そ', h: 170 }, groupIds: ['g1', 'g2'], postPrefs: { ...DEFAULT_POST_PREFS, groups: ['g1'] } };
    people.me = { name: profile.name, icon: profile.icon };
    seed();
  }
  let synced = Date.now() - 3 * MIN;

  return {
    ...real,
    user: () => user,
    startCloud: async () => {},
    signUp: async (email) => {
      await wait();
      profile = null;
      setUser({ uid: 'me', email });
    },
    signIn: async (email, password) => {
      await wait();
      if (password !== 'password') throw { code: 'auth/invalid-credential' };
      profile = { name: 'そら', bio: '', icon: { c: 'そ', h: 170 }, groupIds: [], postPrefs: DEFAULT_POST_PREFS };
      setUser({ uid: 'me', email });
    },
    signOut: async () => setUser(null),
    sendReset: async () => wait(),
    changePassword: async () => wait(),
    deleteAccount: async () => {
      await wait();
      profile = null;
      setUser(null);
    },

    getProfile: async () => (await wait(100), profile),
    cachedProfile: () => profile,
    saveProfile: async (p) => {
      await wait();
      profile = { ...(profile ?? { groupIds: [], postPrefs: DEFAULT_POST_PREFS }), ...p, name: p.name.trim(), bio: p.bio.trim() };
      people.me = { name: profile.name, icon: profile.icon };
      for (const x of groups.values())
        for (const m of x.members)
          if (m.uid === 'me') Object.assign(m, people.me, profile.tag ? { tag: profile.tag } : {}, { bio: profile.bio, goal: profile.goal ?? '' });
      changed();
    },
    savePostPrefs: async (prefs) => {
      if (profile) profile.postPrefs = { ...profile.postPrefs, ...prefs };
    },

    listGroups: async () => {
      await wait();
      return (profile?.groupIds ?? []).flatMap((gid) => (groups.get(gid) ? [groups.get(gid)!.g] : []));
    },
    getMembers: async (gid) => fg(gid).members,
    unreadCount: async (gid, since) => groups.get(gid)?.posts.filter((p) => p.at > since).length ?? 0,
    watchGroup: async (gid, cb) => watch(() => cb(groups.get(gid)?.g ?? null)),
    watchMembers: async (gid, cb) => watch(() => cb([...(groups.get(gid)?.members ?? [])])),
    createGroup: async (name, hue) => {
      await wait();
      const id = `g${Date.now()}`;
      const code = newInviteCode();
      groups.set(id, {
        g: { id, name: name.trim(), hue: Math.round(hue), ownerId: me(), code, memberCount: 1, lastMember: me(), createdAt: Date.now() },
        members: [member('me', 0, 0, Date.now())],
        posts: [],
        replies: new Map(),
        messages: [],
        notes: [],
        noteReplies: new Map(),
      });
      invites.set(code, id);
      profile!.groupIds.push(id);
      return { id, code };
    },
    previewInvite: async (input) => {
      await wait();
      const code = normalizeCode(input);
      const gid = code && invites.get(code);
      if (!code || !gid) return null;
      const g = groups.get(gid)!.g;
      return { code, groupId: gid, name: g.name, hue: g.hue, memberCount: g.memberCount };
    },
    joinGroup: async (input) => {
      await wait();
      const gid = invites.get(normalizeCode(input) ?? '');
      if (!gid) throw new Error('招待コードが違います。もう一度確かめてください');
      const x = groups.get(gid)!;
      if (!x.members.some((m) => m.uid === 'me')) {
        x.members.push(member('me', 0, 0, Date.now()));
        x.g.memberCount++;
      }
      if (!profile!.groupIds.includes(gid)) profile!.groupIds.push(gid);
      changed();
      return gid;
    },
    leaveGroup: async (gid) => {
      await wait();
      const x = groups.get(gid)!;
      x.members = x.members.filter((m) => m.uid !== 'me');
      x.g.memberCount--;
      profile!.groupIds = profile!.groupIds.filter((g) => g !== gid);
      changed();
    },
    removeMember: async (gid, uid) => {
      await wait();
      const x = fg(gid);
      x.members = x.members.filter((m) => m.uid !== uid);
      x.g.memberCount--;
      changed();
    },
    regenerateCode: async (gid) => {
      await wait();
      const x = fg(gid);
      invites.delete(x.g.code);
      x.g.code = newInviteCode();
      invites.set(x.g.code, gid);
      changed();
      return x.g.code;
    },
    editGroup: async (gid, name, hue) => {
      await wait();
      Object.assign(fg(gid).g, { name: name.trim(), hue: Math.round(hue) });
      changed();
    },

    createPost: async (s, opt, gids, photo) => {
      const m = materialById(s.material);
      const body = postFromSession(s, opt, m ? { name: m.name, color: materialColor(m.id) } : null);
      const ids = gids.map(() => `p${Math.random()}`);
      const copies = gids.length > 1 ? Object.fromEntries(gids.map((g, i) => [g, ids[i]])) : undefined;
      for (const [i, gid] of gids.entries()) {
        const id = ids[i];
        if (photo) fullPhotos.set(id, photo.full);
        fg(gid).posts.unshift({
          ...body,
          ...(photo ? { photo: { t: photo.thumb, w: photo.w, h: photo.h } } : {}),
          ...(copies ? { copies } : {}),
          id,
          uid: 'me',
          name: profile!.name,
          icon: profile!.icon,
          createdAt: Date.now(),
          at: Date.now(),
          pending: false,
        });
      }
      if (profile) profile.postPrefs = { ...profile.postPrefs, material: opt.material, laps: opt.laps, lapTimes: opt.lapTimes, away: opt.away, groups: gids };
      changed();
    },
    watchTimeline: async (gid, cb) => watch(() => cb([...(groups.get(gid)?.posts ?? [])])),
    watchPost: async (gid, pid, cb) => watch(() => cb(groups.get(gid)?.posts.find((p) => p.id === pid) ?? null)),
    watchMemberPosts: async (gid, uid, cb) => watch(() => cb((groups.get(gid)?.posts ?? []).filter((p) => p.uid === uid))),
    // 受信箱：偽の返信2件
    watchInbox: async (cb) => {
      const g = [...groups.keys()][0] ?? '';
      const p = groups.get(g)?.posts.find((x) => x.uid === 'me') ?? groups.get(g)?.posts[0];
      cb(
        p
          ? [
              { id: 'i1', from: 'haru', ...people.haru, text: 'おつかれ！その問題集どう？', gid: g, pid: p.id, gname: groups.get(g)!.g.name, at: Date.now() - 5 * 60000 },
              { id: 'i2', from: 'yuu', ...people.yuu, text: 'すご', gid: g, pid: p.id, gname: groups.get(g)!.g.name, at: Date.now() - 3 * 3600000 },
            ]
          : [],
      );
      return () => undefined;
    },
    clearInbox: async () => undefined,
    setLike: async (gid, pid, liked) => {
      const p = fg(gid).posts.find((x) => x.id === pid)!;
      p.likes = liked ? [...new Set([...p.likes, 'me'])] : p.likes.filter((u) => u !== 'me');
      changed();
    },
    getPostPhoto: async (_gid, pid) => fullPhotos.get(pid) ?? null,
    deletePost: async (gid, pid) => {
      const x = fg(gid);
      x.posts = x.posts.filter((p) => p.id !== pid);
      changed();
    },
    addReply: async (gid, pid, text, _to, copies) => {
      const r: Reply = { id: `r${Math.random()}`, uid: 'me', name: profile!.name, icon: profile!.icon, text: text.trim(), createdAt: Date.now(), at: Date.now(), pending: false };
      for (const [g, pp] of Object.entries(copies ?? { [gid]: pid })) {
        const x = groups.get(g);
        const p = x?.posts.find((q) => q.id === pp);
        if (!x || !p) continue;
        const list = [...(x.replies.get(pp) ?? []), r];
        x.replies.set(pp, list);
        p.replyCount = list.length;
      }
      changed();
    },
    // ほかのグループの写しの返信もまとめる（本物と同じ）
    watchReplies: async (gid, pid, cb) =>
      watch(() => {
        const copies = groups.get(gid)?.posts.find((p) => p.id === pid)?.copies ?? {};
        const byId = new Map<string, Reply>();
        for (const [g, pp] of [[gid, pid], ...Object.entries(copies)]) {
          for (const r of groups.get(g)?.replies.get(pp) ?? []) if (!byId.has(r.id)) byId.set(r.id, r);
        }
        cb([...byId.values()].sort((a, b) => a.at - b.at));
      }),
    deleteReply: async (gid, pid, rid, copies) => {
      for (const [g, pp] of Object.entries(copies ?? { [gid]: pid })) {
        const x = groups.get(g);
        const p = x?.posts.find((q) => q.id === pp);
        if (!x || !p) continue;
        const list = (x.replies.get(pp) ?? []).filter((r) => r.id !== rid);
        x.replies.set(pp, list);
        p.replyCount = list.length;
      }
      changed();
    },

    // 掲示板（2026-12-14）
    watchNotes: async (gid, cb) => watch(() => cb([...(groups.get(gid)?.notes ?? [])].sort((a, b) => b.last - a.last))),
    watchNote: async (gid, bid, cb) => watch(() => cb(groups.get(gid)?.notes.find((n) => n.id === bid) ?? null)),
    putNote: async (gid, text, kind) => {
      await wait();
      const x = fg(gid);
      const day = boardDay(Date.now(), settings.dayBoundaryMin);
      const id = boardId('me', day);
      if (x.notes.some((n) => n.id === id)) throw new Error('今日のスレッドはもう立てました（明日また立てられます）');
      const t = Date.now();
      x.notes.unshift({ id, uid: 'me', name: profile!.name, icon: profile!.icon, text: text.trim(), kind, day, createdAt: t, lastAt: t, at: t, last: t, likes: [], pending: false });
      changed();
    },
    editNote: async (gid, bid, text, kind) => {
      Object.assign(fg(gid).notes.find((n) => n.id === bid)!, { text: text.trim(), kind, edited: true });
      changed();
    },
    likeNote: async (gid, bid, liked) => {
      const n = fg(gid).notes.find((x) => x.id === bid)!;
      n.likes = liked ? [...new Set([...n.likes, 'me'])] : n.likes.filter((u) => u !== 'me');
      changed();
    },
    deleteNote: async (gid, bid) => {
      const x = fg(gid);
      x.notes = x.notes.filter((n) => n.id !== bid);
      changed();
    },
    addNoteReply: async (gid, bid, text) => {
      const x = fg(gid);
      const t = Date.now();
      const r: Reply = { id: `nr${Math.random()}`, uid: 'me', name: profile!.name, icon: profile!.icon, text: text.trim(), createdAt: t, at: t, pending: false };
      const list = [...(x.noteReplies.get(bid) ?? []), r];
      x.noteReplies.set(bid, list);
      Object.assign(x.notes.find((n) => n.id === bid)!, { replyCount: list.length, lastAt: t, last: t });
      changed();
    },
    watchNoteReplies: async (gid, bid, cb) => watch(() => cb([...(groups.get(gid)?.noteReplies.get(bid) ?? [])])),
    deleteNoteReply: async (gid, bid, rid) => {
      const x = fg(gid);
      const list = (x.noteReplies.get(bid) ?? []).filter((r) => r.id !== rid);
      x.noteReplies.set(bid, list);
      x.notes.find((n) => n.id === bid)!.replyCount = list.length;
      changed();
    },

    sendMessage: async (gid, text) => {
      fg(gid).messages.push({ id: `c${Math.random()}`, uid: 'me', name: profile!.name, icon: profile!.icon, text: text.trim(), createdAt: Date.now(), at: Date.now(), pending: false });
      changed();
    },
    watchMessages: async (gid, n, cb) => watch(() => cb((groups.get(gid)?.messages ?? []).slice(-n))),
    deleteMessage: async (gid, mid) => {
      const x = fg(gid);
      x.messages = x.messages.filter((m) => m.id !== mid);
      changed();
    },
    chatUnread: async (gid, since) => groups.get(gid)?.messages.filter((m) => m.at > since && m.uid !== 'me').length ?? 0,

    // みんなのイベント：今のシーズン 342 時間（6人）
    eventTotal: async () => {
      await wait(400);
      return { total: 342 * 3600000, people: 6 };
    },
    publishEvent: async () => false,
    // 世界で1人だけのタグ：ZEN:γ だけ「はる」が持っている
    listUnique: async () => {
      await wait(200);
      return { 'one-gamma': { uid: 'haru', name: 'はる' }, ...fakeUnique };
    },
    claimUnique: async (tag: string) => {
      await wait(300);
      if (tag === 'one-gamma') return 'taken' as const;
      fakeUnique[tag] = { uid: 'me', name: people.me.name };
      return 'ok' as const;
    },
    // フェス：12人（自分は入っていない）。盤面は少し塗ってある
    joinFes: async (_id: string, team: string) => {
      await wait(300);
      fakeFes.push({ uid: 'me', team, ms: 0, days: {}, used: 0, ...people.me });
    },
    myFesEntry: async () => {
      const m = fakeFes.find((x) => x.uid === 'me');
      return m ? { team: m.team, used: m.used } : null;
    },
    publishFes: async (used?: number) => {
      const m = fakeFes.find((x) => x.uid === 'me');
      if (m && used !== undefined) m.used = used;
      return false;
    },
    fesMembers: async () => {
      await wait(300);
      return fakeFes.map((x) => ({ ...x }));
    },
    watchBoard: async (_id: string, cb: (t: Record<string, string>) => void) => {
      cb({ ...fakeBoard });
      const t = setInterval(() => {
        const i = Math.floor(Math.random() * 192);
        fakeBoard[`c${i}`] = Math.random() < 0.5 ? 'kotsu' : 'oikomi';
        cb({ ...fakeBoard });
      }, 4000);
      return () => clearInterval(t);
    },
    paintFes: async (_id: string, tiles: Record<string, string>, used: number) => {
      await wait(200);
      Object.assign(fakeBoard, tiles);
      const m = fakeFes.find((x) => x.uid === 'me');
      if (m) m.used = used;
    },
    fesSnapshots: async () => {
      await wait(150);
      return Object.fromEntries(Object.entries(fakeSnaps).map(([k, v]) => [k, { ...v }]));
    },
    saveFesSnapshot: async (_id: string, snapId: string, t: Record<string, string>) => {
      const d = `${snapId.slice(1, 5)}-${snapId.slice(5, 7)}-${snapId.slice(7, 9)}`;
      fakeSnaps[d] ??= { ...t };
    },
    getFesFinal: async () => fakeFinal,
    saveFesFinal: async (_id: string, x: FesFinal) => (fakeFinal ??= x),
    pollResult: async (_id: string, choices: string[]) => {
      await wait(300);
      const base = [7, 4, 9, 2, 1];
      const counts = choices.map((c, i) => (base[i] ?? 1) + (fakeVote === c ? 1 : 0));
      return { counts, mine: fakeVote };
    },
    votePoll: async (_id: string, c: string) => {
      await wait(300);
      fakeVote = c;
    },
    // ランク：送った自分の文書を覚える。終わったラダーで自分の文書がなければ、8.5時間勉強したことにする
    rankDoc: async (lid: string) => {
      await wait(150);
      if (fakeRank[lid]) return { ...fakeRank[lid] };
      const end = Number(lid.split('-')[2]) * 1000;
      return Date.now() >= end ? { uid: 'me', tier: 'bronze', ms: 8.5 * 3600000, ...people.me } : null;
    },
    rankBracket: async (lid: string, tier: string) => {
      await wait(300);
      const H = 3600000;
      const mine = fakeRank[lid] ?? { uid: 'me', tier, ms: 8.5 * H, ...people.me };
      const others = [
        { uid: 'dev', ms: 14.2 * H, ...people.dev, tag: 'dev' },
        { uid: 'haru', ms: 11.6 * H, ...people.haru },
        { uid: 'x1', ms: 7.9 * H },
        { uid: 'yuu', ms: 6.4 * H, ...people.yuu },
        { uid: 'rin', ms: 5.1 * H, ...people.rin },
        { uid: 'x2', ms: 3.3 * H },
        { uid: 'kei', ms: 2.2 * H, ...people.kei },
        { uid: 'x3', ms: 0.9 * H },
        { uid: 'x4', ms: 0.4 * H },
      ];
      return [...others.map((x) => ({ ...x, tier })), mine];
    },
    rankCount: async () => {
      await wait(200);
      return 10;
    },
    rankEntrants: async () => {
      await wait(250);
      return [
        { uid: 'me', ...people.me },
        { uid: 'dev', ...people.dev, tag: 'dev' },
        { uid: 'haru', ...people.haru },
        { uid: 'yuu', ...people.yuu },
        { uid: 'rin', ...people.rin },
        { uid: 'kei', ...people.kei },
        { uid: 'x1' },
        { uid: 'x2' },
        { uid: 'x3' },
        { uid: 'x4' },
      ];
    },
    publishRank: async (lid: string, x: { tier: string; eph: boolean; ms: number }) => {
      await wait(150);
      fakeRank[lid] = { uid: 'me', tier: fakeRank[lid]?.tier ?? x.tier, ms: x.ms, ...(x.eph ? { eph: true } : {}), ...people.me };
    },
    eventRanking: async () => {
      await wait(300);
      const H = 3600000;
      const top = [
        { uid: 'dev', ms: 68.5 * H, ...people.dev, tag: 'dev' },
        { uid: 'haru', ms: 61.2 * H, ...people.haru },
        { uid: 'x1', ms: 55 * H },
        { uid: 'me', ms: 48.3 * H, ...people.me },
        { uid: 'yuu', ms: 40.1 * H, ...people.yuu },
        { uid: 'x2', ms: 31.7 * H },
      ];
      return { top, me: { rank: 4, ms: 48.3 * H } };
    },

    syncInfo: () => ({ status: 'idle', syncedAt: synced, pending: 0 }),
    syncNow: async () => {
      await wait(600);
      synced = Date.now();
    },
  };
}
