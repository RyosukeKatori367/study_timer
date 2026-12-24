// グミ（アプリの中だけのお金）。勉強・ログイン・クエスト・実績・イベントでもらい、ガチャと交換所で使う。
// 本物のお金では買えない。
//
// 残高は持たず、台帳（settings.gumi）の合計で出す。台帳のキーで「何でもらったか」が分かり、
// 同じキーは1回だけなので、同じ日のログインボーナスを2回もらうことはない。
// 端末どうしでは台帳を足し合わせるので、どちらの端末でもらった・使った分も残る。
//
// キーの形
//   b:open           開店記念
//   l:<日付>          ログインボーナス           L:<日付>  7日連続のおまけ
//   s                 勉強ボーナス（前の額。3時間ごとに30。2026-12-02 からは増えない）
//   S                 勉強ボーナス（3時間ごとに100。s で払った時間のあとの分をまとめて1件、増えるだけ）
//   d:<日付>:<id>     今日のクエスト             D:<日付>  今日のクエストを全部
//   w:<週>:<id>       今週の目標
//   e:<シーズン>:<時間> みんなのイベント（e:c1s1:100）
//   a:<id>            実績
//   g:<id> G:<id>     ガチャ1回・10回（マイナス）  r:<id>   かぶりのお返し
//   x:<スタイルid>     交換所（マイナス）
//   f:<フェス>:<陣営>  フェスに参加（0）          F:<フェス>:join / win  フェスの参加賞・優勝

import { getSessions, saveSettings, settings, type Settings } from "./store";
import { dateKey } from "./cloud/model";
import { FESTS } from "./fes";
import { seasonShort } from "./seasons";
import { HOUR } from "./time";

export const GUMI_CHANGE = "gumi:change";

const fesName = (id: string): string =>
  FESTS.find((f) => f.id === id)?.name ?? "フェス";

export const LOGIN_BONUS = 120;
/** 7日連続で、7日目にもう1回分 */
export const STREAK_BONUS = 120;
export const STREAK_DAYS = 7;
export const OPEN_BONUS = 300;
/** 勉強ボーナス：累計の勉強時間 STUDY_BLOCK ごとに STUDY_BONUS（2026-12-02 にユーザーの指示で 30 → 100） */
export const STUDY_BLOCK = 3 * HOUR;
export const STUDY_BONUS = 100;
/** 前の額（台帳 s は前の額で払った分の合計。そこまでの時間は前の額のまま、そのあとの時間を新しい額で S に払う） */
const OLD_STUDY_BONUS = 30;

// 台帳には、グミのほかに次のものも入れる（グミの残高には数えない。端末どうしの合わせ方が同じなので）
//   c:<ガチャの id> かけら（かぶり1回で20）／ C:<アイテムの id> かけらで交換（-2000）／ h:<ガチャの id>:<何回目> ★5以上が出た（0。天井を数えるため）
const isKakera = (k: string): boolean =>
  k.startsWith("c:") || k.startsWith("C:");
const isMark = (k: string): boolean => k.startsWith("h:");
/** ガチャの履歴のしるし（d:<ガチャの id>:<何番目>:<n か d、天井なら p も>:<アイテム>・b:<ガチャの id>:<バナー>。shop.ts の logDraws）。
 *  グミの履歴には出さない。今日のクエスト d:<日付>:<id> と開店記念 b:open も同じ文字で始まるので、形で見分ける
 *  （2026-12-25：見分けていなかったので、クエストを受け取った人はストアを作るところで止まり、アプリ全体が動かなくなった） */
const isPull = (k: string): boolean => /^d:[^:]+:\d+:[nd]p?:./.test(k);
const isBannerLog = (k: string): boolean => /^b:[^:]+:./.test(k);
const isLog = (k: string): boolean => isPull(k) || isBannerLog(k);

export const balance = (): number =>
  Object.entries(settings.gumi).reduce(
    (t, [k, v]) => (isKakera(k) ? t : t + v),
    0,
  );
/** かけらの残り */
export const kakera = (): number =>
  Object.entries(settings.gumi).reduce(
    (t, [k, v]) => (isKakera(k) ? t + v : t),
    0,
  );
export const hasEntry = (key: string): boolean => key in settings.gumi;

const changed = () => {
  if (typeof document !== "undefined")
    document.dispatchEvent(new CustomEvent(GUMI_CHANGE));
};

/** 台帳に足す（まとめて1回で保存する。patch は同時に変える設定） */
export function addEntries(
  entries: Record<string, number>,
  patch: Partial<Settings> = {},
): void {
  saveSettings({ ...patch, gumi: { ...settings.gumi, ...entries } });
  changed();
}

/** もらう。もうもらっていたら false */
export function earn(key: string, amount: number): boolean {
  if (hasEntry(key)) return false;
  addEntries({ [key]: amount });
  return true;
}

export const newId = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * 使う。足りなければ null。extra は同時に台帳に入れるもの（かぶりのお返しなど）。
 * 使ったときのキーを返す
 */
export function spendKakera(
  amount: number,
  key: string,
  patch: Partial<Settings> = {},
): boolean {
  if (kakera() < amount || hasEntry(key)) return false;
  addEntries({ [key]: -amount }, patch);
  return true;
}

/** 天井を数えはじめた時刻（これより前のガチャは数えない） */
export const PITY_SINCE = Date.UTC(2026, 11, 1, 11, 0); // 2026-12-01 20:00 JST

/** 前に★5以上が出てから、グミガチャ（1回・10回）を何回引いたか。
 *  台帳を入れた順に見る（ガチャのキーのすぐ後ろに、そのガチャの h: が入っている）。ほかの端末の分は後ろにつく */
export function pityCount(): number {
  const size: Record<string, number> = {};
  let n = 0;
  for (const k of Object.keys(settings.gumi)) {
    const [p, id, i] = k.split(":");
    if (p === "g" || p === "G") {
      if (!(parseInt(id.slice(0, -4), 36) >= PITY_SINCE)) continue;
      size[id] = p === "G" ? 10 : 1;
      n += size[id];
    } else if (isMark(k) && id in size) {
      n = size[id] - Number(i) - 1;
    }
  }
  return n;
}

export function spend(
  amount: number,
  key: string,
  extra: Record<string, number> = {},
  patch: Partial<Settings> = {},
): string | null {
  if (balance() < amount || hasEntry(key)) return null;
  addEntries({ [key]: -amount, ...extra }, patch);
  return key;
}

// ---- 日付 ----

export const todayKey = (now = Date.now()): string =>
  dateKey(now, settings.dayBoundaryMin);

/** '2026-11-28' の前の日 */
export function prevDay(key: string): string {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---- ログインボーナス ----

/** key の日まで、ログインボーナスを何日続けてもらったか（key の日も含む） */
function streakUntil(key: string): number {
  let n = 0;
  for (let k = key; hasEntry(`l:${k}`); k = prevDay(k)) n++;
  return n;
}

export interface LoginStatus {
  /** 今日はもうもらった */
  claimed: boolean;
  /** 今日を含めて何日続いているか（まだもらっていなければ、もらったら何日目か） */
  streak: number;
  /** 7日のうちの何日目か（1〜7） */
  day: number;
  /** 今日もらえる（もらった）グミ */
  amount: number;
  /** 開店記念もまだ */
  open: boolean;
}

export function loginStatus(now = Date.now()): LoginStatus {
  const today = todayKey(now);
  const claimed = hasEntry(`l:${today}`);
  const streak = claimed ? streakUntil(today) : streakUntil(prevDay(today)) + 1;
  const day = ((streak - 1) % STREAK_DAYS) + 1;
  return {
    claimed,
    streak,
    day,
    amount: LOGIN_BONUS + (day === STREAK_DAYS ? STREAK_BONUS : 0),
    open: !hasEntry("b:open"),
  };
}

/** ログインボーナスを受け取る。もらったグミ（もうもらっていたら 0） */
export function claimLogin(now = Date.now()): number {
  const st = loginStatus(now);
  if (st.claimed) return 0;
  const today = todayKey(now);
  const entries: Record<string, number> = { [`l:${today}`]: LOGIN_BONUS };
  if (st.day === STREAK_DAYS) entries[`L:${today}`] = STREAK_BONUS;
  if (st.open) entries["b:open"] = OPEN_BONUS;
  addEntries(entries);
  return Object.values(entries).reduce((t, v) => t + v, 0);
}

// ---- 勉強ボーナス ----

export const totalStudyMs = (): number =>
  getSessions().reduce((t, s) => t + s.studyMs, 0);

/** 次の勉強ボーナスまでの時間 */
export const nextStudyBonusIn = (): number =>
  STUDY_BLOCK - (totalStudyMs() % STUDY_BLOCK);

/** 勉強ボーナスで、たまっていてまだ受け取っていない分（S をどこまで増やせるか） */
function studyBonusWant(): { want: number; have: number } {
  const blocks = Math.floor(totalStudyMs() / STUDY_BLOCK);
  // 前の額で払った分（s）はそのまま。新しい時間ぶんだけ新しい額（S）
  const paidOld = Math.floor((settings.gumi.s ?? 0) / OLD_STUDY_BONUS);
  return {
    want: Math.max(0, blocks - paidOld) * STUDY_BONUS,
    have: settings.gumi.S ?? 0,
  };
}

/** 受け取れる勉強ボーナス（2026-12-08 から自動では入れず、メニューのプレゼントで受け取る） */
export function pendingStudyBonus(): number {
  const { want, have } = studyBonusWant();
  return Math.max(0, want - have);
}

/**
 * たまっている勉強ボーナスを受け取る。受け取った分を返す。
 * 記録を消しても、もらった分は減らさない（また同じ時間をこえるまで増えない）
 */
export function claimStudyBonus(): number {
  const { want, have } = studyBonusWant();
  if (want <= have) return 0;
  addEntries({ S: want });
  return want - have;
}

// ---- 履歴 ----

export interface HistoryItem {
  key: string;
  amount: number;
  label: string;
  /** 日付（分かるものだけ。'11/28'） */
  date?: string;
}

const md = (key: string): string => {
  const m = key.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[2])}/${Number(m[3])}` : "";
};

/** 台帳の1件の名前。名前は labels（クエスト・実績・スタイルの名前）から引く */
export function entryLabel(
  key: string,
  names: (key: string) => string | undefined = () => undefined,
): HistoryItem {
  const amount = settings.gumi[key] ?? 0;
  const [p, a = "", b = ""] = key.split(":");
  const named = names(key);
  const item = (label: string, date?: string): HistoryItem => ({
    key,
    amount,
    label,
    ...(date ? { date } : {}),
  });
  switch (p) {
    case "b":
      return item("開店記念");
    case "l":
      return item("ログインボーナス", md(a));
    case "L":
      return item("7日連続ボーナス", md(a));
    case "s":
      return item(
        `勉強ボーナス（累計 ${(amount / OLD_STUDY_BONUS) * 3}時間ぶん・1回30）`,
      );
    case "S":
      return item(
        `勉強ボーナス（${(amount / STUDY_BONUS) * 3}時間ぶん・1回${STUDY_BONUS}）`,
      );
    case "d":
      return item(
        named ? `今日のクエスト「${named}」` : "今日のクエスト",
        md(a),
      );
    case "D":
      return item("今日のクエストを全部", md(a));
    case "w":
      return item(named ? `今週の目標「${named}」` : "今週の目標", md(a));
    case "e":
      return item(`みんなのイベント（${seasonShort(a)}・${b}時間）`);
    case "a":
      return item(named ? `実績「${named}」` : "実績");
    case "g":
      return item("グミガチャ 1回", idDate(a));
    case "G":
      return item("グミガチャ 10回", idDate(a));
    case "k":
      return item("期間限定ガチャ 1回", idDate(a));
    case "K":
      return item("期間限定ガチャ 10回", idDate(a));
    case "u":
      return item("日曜ボーナス", md(a));
    case "r":
      return item("かぶりのお返し", idDate(a));
    case "f":
      return item(`フェスに参加（${fesName(a)}）`);
    case "F":
      return item(`${fesName(a)}の${b === "win" ? "優勝" : "参加賞"}`);
    case "T":
      return item(`トップランカー（${seasonShort(a)}）`);
    case "x":
      return item(named ? `交換「${named}」` : "交換所");
    case "p":
      return item(named ?? "運営からのプレゼント");
    default:
      return item(named ?? "そのほか");
  }
}

/** newId() で作った id から日付を出す */
function idDate(id: string): string | undefined {
  const ts = parseInt(id.slice(0, -4), 36);
  if (!Number.isFinite(ts) || ts < 1.6e12) return undefined;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 台帳を新しい順に（台帳に入れた順の逆） */
export function history(
  names?: (key: string) => string | undefined,
): HistoryItem[] {
  return Object.keys(settings.gumi)
    .filter((k) => !isKakera(k) && !isMark(k) && !isLog(k))
    .reverse()
    .map((k) => entryLabel(k, names));
}

/** 3桁ごとにカンマ */
export const fmtGumi = (n: number): string => n.toLocaleString("ja-JP");

// ---- ガチャの履歴（2026-12-22。shop.ts の logDraws が入れるしるしを読む） ----

export interface GachaPull {
  /** アイテムの id（styles の StyleItem.id） */
  item: string;
  dupe: boolean;
  pity: boolean;
}

export interface GachaDraw {
  id: string;
  at: number;
  /** 何回引いたか */
  n: 1 | 10;
  /** 期間限定・ピックアップならバナーの id（記録がなければ 'limited'） */
  banner?: string;
  cost: number;
  /** 出たもの（2026-12-22 より前は記録がないので null） */
  pulls: GachaPull[] | null;
}

/** ガチャを引いたことがあるか（ストアに履歴の入口を出すか） */
export const hasDraws = (): boolean =>
  Object.keys(settings.gumi).some((k) => /^[gGkK]:/.test(k));

/** ガチャの履歴（新しい順） */
export function gachaLog(): GachaDraw[] {
  const draws = new Map<string, GachaDraw>();
  const pulls = new Map<string, (GachaPull & { i: number })[]>();
  const banners = new Map<string, string>();
  for (const [k, v] of Object.entries(settings.gumi)) {
    const p = k[0];
    if ((p === "g" || p === "G" || p === "k" || p === "K") && k[1] === ":") {
      const id = k.slice(2);
      const at = parseInt(id.slice(0, -4), 36);
      draws.set(id, {
        id,
        at: Number.isFinite(at) ? at : 0,
        n: p === "G" || p === "K" ? 10 : 1,
        ...(p === "k" || p === "K" ? { banner: "limited" } : {}),
        cost: -v,
        pulls: null,
      });
    } else if (isPull(k)) {
      const [, id, i, flag, ...rest] = k.split(":");
      const list = pulls.get(id) ?? [];
      list.push({
        i: Number(i),
        item: rest.join(":"),
        dupe: flag.includes("d"),
        pity: flag.includes("p"),
      });
      pulls.set(id, list);
    } else if (isBannerLog(k)) {
      const [, id, ...rest] = k.split(":");
      banners.set(id, rest.join(":"));
    }
  }
  for (const [id, d] of draws) {
    const ps = pulls.get(id);
    if (ps)
      d.pulls = ps
        .sort((a, b) => a.i - b.i)
        .map(({ item, dupe, pity }) => ({ item, dupe, pity }));
    const b = banners.get(id);
    if (b) d.banner = b;
  }
  // 同じ時刻なら、台帳にあとで入れたほうが新しい（sort は安定なので、先に逆にしておく）
  return [...draws.values()].reverse().sort((a, b) => b.at - a.at);
}
