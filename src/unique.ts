// 世界で1人だけのタグ（★6、2026-12-07、ユーザーの指示）。ガチャで最初に引いた人が、ずっと持つ（早い者勝ち）。
// - どれに持ち主がいるかを読んで覚えておく（6時間まで）。読めていない・ログインしていないときは、ガチャに出さない
// - 引いたら unique/{タグ} に自分の名前を書く。先にほかの人が持っていたら（ほぼ同時に引いたときなど）、
//   そのタグは消して、かけら ◆2000（★5・★6 と交換できる分）を返す
// - つながらなくて書けなかったら、あとで（次に開いたとき・ストアを開いたとき）もう一度
// - 持ち主になれたと確かめられるまで、名前の横には付けられない（ルールでも持ち主だけ）

import { api } from './cloud/api';
import { addEntries, hasEntry } from './gumi';
import { saveSettings, settings } from './store';
import { KAKERA_UR_PRICE, setUniqueGate, type DrawResult, type TagItem } from './styles';
import { TAGS } from './tags';
import { toast } from './ui/toast';

export interface UniqueOwner {
  uid: string;
  name: string;
}

const KEY = 'studytimer:unique';
const PENDING = 'studytimer:uniquePending';
/** 読んだ一覧を信じる長さ */
const FRESH_MS = 6 * 60 * 60 * 1000;

interface Cache {
  at: number;
  owners: Record<string, UniqueOwner>;
}

function readCache(): Cache | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Cache | null;
    return c && typeof c.at === 'number' && c.owners ? c : null;
  } catch {
    return null;
  }
}
let cache: Cache | null = readCache();
function writeCache(c: Cache): void {
  cache = c;
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* 覚えられなくても動く */
  }
}

const pending = (): string[] => {
  try {
    return (JSON.parse(localStorage.getItem(PENDING) ?? '[]') as string[]).filter((x) => typeof x === 'string');
  } catch {
    return [];
  }
};
const setPending = (list: string[]) => {
  try {
    if (list.length) localStorage.setItem(PENDING, JSON.stringify([...new Set(list)]));
    else localStorage.removeItem(PENDING);
  } catch {
    /* 覚えられなくても動く */
  }
};

/** そのタグの持ち主（わかっていれば） */
export const uniqueOwner = (tag: string): UniqueOwner | undefined => cache?.owners[tag];

/** 自分が持ち主だと確かめられたか */
export const isMyUnique = (tag: string): boolean => {
  const u = api.user();
  return !!u && cache?.owners[tag]?.uid === u.uid;
};

/** ガチャに出してよいか：ログインしていて、最近読んだ一覧で、まだだれも持っていない */
function open(tag: string): boolean {
  if (!api.user() || !cache || Date.now() - cache.at > FRESH_MS) return false;
  return !cache.owners[tag] && !pending().includes(tag);
}
setUniqueGate(open);

/** 持ち主の一覧を読み直す（ストアを開いたとき・起動したとき）。たまっている書き込みもする */
let loading: Promise<void> | null = null;
export function refreshUnique(): Promise<void> {
  if (!api.user()) return Promise.resolve();
  loading ??= api
    .listUnique()
    .then((owners) => writeCache({ at: Date.now(), owners }))
    .then(() => retryPending())
    .catch((e: unknown) => console.warn('世界で1人のタグの持ち主を読めませんでした', e))
    .finally(() => {
      loading = null;
    });
  return loading;
}

const tagName = (tag: string): string => TAGS.find((t) => t.id === tag)?.name ?? tag;
const itemId = (tag: string) => `g:${tag}`;

/** 先にほかの人が持っていた：タグを消して、かけらを返す */
function giveBack(tag: string, owner?: UniqueOwner): void {
  const key = `c:u-${tag}`;
  const unlocked = settings.unlocked.filter((x) => x !== itemId(tag));
  if (hasEntry(key)) saveSettings({ unlocked });
  else addEntries({ [key]: KAKERA_UR_PRICE }, { unlocked });
  toast(`「${tagName(tag)}」は${owner?.name ? `${owner.name}さん` : 'ほかの人'}が先に手に入れていました。かけら ◆${KAKERA_UR_PRICE.toLocaleString()} を返しました`);
}

/**
 * 取りやめた世界で1人だけのタグ（2026-12-08、ユーザーの指示：owe:おうぇ）。
 * 引いていた人からは消して、かけら ◆2000 を1回だけ返す（ほかの端末から戻ってきても、また消すだけ）
 */
const RETIRED = ['one-owe'];
export function refundRetiredUnique(): void {
  setPending(pending().filter((t) => !RETIRED.includes(t)));
  for (const tag of RETIRED) {
    if (!settings.unlocked.includes(itemId(tag))) continue;
    const key = `c:u-${tag}`;
    const unlocked = settings.unlocked.filter((x) => x !== itemId(tag));
    if (hasEntry(key)) {
      saveSettings({ unlocked });
      continue;
    }
    addEntries({ [key]: KAKERA_UR_PRICE }, { unlocked });
    toast(`★6「owe:おうぇ」は取りやめになりました。かけら ◆${KAKERA_UR_PRICE.toLocaleString()} を返しました`);
  }
}

async function claim(tag: string): Promise<void> {
  const name = api.cachedProfile()?.name ?? '';
  const r = await api.claimUnique(tag, name);
  const u = api.user();
  if (r === 'ok' && u) {
    writeCache({ at: cache?.at ?? Date.now(), owners: { ...(cache?.owners ?? {}), [tag]: { uid: u.uid, name } } });
    toast(`「${tagName(tag)}」は世界であなただけのタグになりました`);
  } else {
    // 持ち主を読み直してから返す
    const owners = await api.listUnique().catch(() => cache?.owners ?? {});
    writeCache({ at: Date.now(), owners });
    giveBack(tag, owners[tag]);
  }
}

/** ガチャの結果に世界で1人のタグがあれば、自分のものにする（つながらなければ、あとでもう一度） */
export function claimFromResults(results: DrawResult[]): void {
  const tags = results
    .map((r) => r.item)
    .filter((x): x is TagItem => x.kind === 'tag' && !!TAGS.find((t) => t.id === x.tag)?.unique)
    .map((x) => x.tag);
  if (!tags.length) return;
  setPending([...pending(), ...tags]);
  void retryPending();
}

async function retryPending(): Promise<void> {
  for (const tag of pending()) {
    try {
      await claim(tag);
      setPending(pending().filter((x) => x !== tag));
    } catch (e) {
      console.warn('世界で1人のタグを書けませんでした（あとでもう一度）', tag, e);
    }
  }
}
