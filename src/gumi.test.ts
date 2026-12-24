import { describe, expect, it } from "vitest";
import { addSession, mergeLedger, settings } from "./store";
import {
  balance,
  claimLogin,
  earn,
  gachaLog,
  hasDraws,
  history,
  kakera,
  loginStatus,
  pityCount,
  spend,
  claimStudyBonus,
  pendingStudyBonus,
} from "./gumi";
import { drawGacha, drawLimited, exchange, exchangeKakera } from "./shop";
import { GACHA_ITEMS, isOwned } from "./styles";

const HOUR = 3600000;
const day = (d: number) => new Date(2026, 10, d, 12).getTime();

describe("グミの台帳", () => {
  it("同じキーは1回だけ。足りなければ使えない", () => {
    settings.gumi = {};
    expect(earn("a:test", 50)).toBe(true);
    expect(earn("a:test", 50)).toBe(false);
    expect(balance()).toBe(50);
    expect(spend(120, "g:1")).toBeNull();
    expect(balance()).toBe(50);
  });
  it("端末どうしでは足し合わせる（同じキーは大きいほう、おかしな値は捨てる）", () => {
    const m = mergeLedger(
      { "l:2026-11-27": 120, s: 60 },
      { "l:2026-11-28": 120, s: 90, bad: "x", g: NaN },
    );
    expect(m).toEqual({ "l:2026-11-27": 120, "l:2026-11-28": 120, s: 90 });
  });
});

describe("ログインボーナス", () => {
  it("はじめは開店記念もいっしょ。1日1回", () => {
    settings.gumi = {};
    expect(claimLogin(day(1))).toBe(120 + 300);
    expect(claimLogin(day(1))).toBe(0);
    expect(loginStatus(day(1))).toMatchObject({
      claimed: true,
      streak: 1,
      day: 1,
    });
  });
  it("7日続けると7日目は2回分。1日あくと1日目に戻る", () => {
    settings.gumi = {};
    for (let d = 1; d <= 6; d++) claimLogin(day(d));
    expect(loginStatus(day(7))).toMatchObject({
      claimed: false,
      day: 7,
      amount: 240,
    });
    expect(claimLogin(day(7))).toBe(240);
    expect(loginStatus(day(8)).day).toBe(1);
    expect(loginStatus(day(10))).toMatchObject({ streak: 1, day: 1 });
  });
});

describe("勉強ボーナス", () => {
  it("累計3時間ごとに100。増えた分だけ", () => {
    settings.gumi = {};
    addSession({
      id: "s1",
      mode: "stopwatch",
      start: day(2),
      end: day(2) + 4 * HOUR,
      studyMs: 4 * HOUR,
      laps: [4 * HOUR],
      firstLap: 1,
    });
    expect(pendingStudyBonus()).toBe(100); // 自動では入らない
    expect(balance()).toBe(0);
    expect(claimStudyBonus()).toBe(100);
    expect(pendingStudyBonus()).toBe(0);
    expect(claimStudyBonus()).toBe(0);
    addSession({
      id: "s2",
      mode: "stopwatch",
      start: day(3),
      end: day(3) + 3 * HOUR,
      studyMs: 3 * HOUR,
      laps: [3 * HOUR],
      firstLap: 1,
    });
    expect(claimStudyBonus()).toBe(100); // 7時間 → 2回分
    expect(settings.gumi.S).toBe(200);
  });

  it("前の額（30）で払った時間はそのまま、そのあとから100", () => {
    settings.gumi = { s: 30 }; // 3時間ぶんは前にもらった
    expect(claimStudyBonus()).toBe(100); // 7時間 → 2回分のうち、新しい1回分
    expect(settings.gumi.s).toBe(30);
  });
});

describe("ショップ", () => {
  it("10回引くと1000使い、同じものは出ない", () => {
    settings.gumi = { b: 1800 };
    settings.unlocked = [];
    const r = drawGacha(10, () => 0.1)!;
    expect(r).toHaveLength(10);
    expect(new Set(r.map((x) => x.item.id)).size).toBe(10);
    expect(balance()).toBe(800);
    expect(settings.unlocked).toHaveLength(10);
    expect(drawGacha(10)).toBeNull(); // 足りない
  });
  it("かぶったらお返しが台帳に入る", () => {
    settings.unlocked = GACHA_ITEMS.map((x) => x.id);
    settings.gumi = { b: 120 };
    const r = drawGacha(1, () => 0)!;
    expect(r[0].dupe).toBe(true);
    expect(balance()).toBe(20);
  });
  it("交換所は値段どおり。★5 は交換できない", () => {
    settings.unlocked = [];
    settings.gumi = { b: 1000 };
    const n = GACHA_ITEMS.find((x) => x.rarity === "N")!;
    const secret = GACHA_ITEMS.find((x) => x.rarity === "UR")!;
    expect(exchange(n)).toBe(true);
    expect(isOwned(n.id)).toBe(true);
    expect(balance()).toBe(700);
    expect(exchange(n)).toBe(false);
    expect(exchange(secret)).toBe(false);
  });
});

describe("天井とかけら（2026-12-01）", () => {
  it("★5以上が出ないまま80回目は★5以上。出たら数え直す", () => {
    settings.gumi = { "a:big": 1_000_000 };
    settings.unlocked = [];
    let i = 0;
    const tops: number[] = [];
    // rand が 0 なら、いつもいちばん低い星
    for (; i < 85; i++) {
      const r = drawGacha(1, () => 0)!;
      if (r[0].item.rarity === "UR" || r[0].item.rarity === "LEGEND")
        tops.push(i + 1);
    }
    expect(tops).toEqual([80]);
    expect(pityCount()).toBe(5);
  });
  it("10回の途中で天井が来ても、その後ろから数える", () => {
    settings.gumi = { "a:big": 1_000_000 };
    settings.unlocked = [];
    for (let i = 0; i < 75; i++) drawGacha(1, () => 0);
    const r = drawGacha(10, () => 0)!;
    expect(r.findIndex((x) => x.pity)).toBe(4);
    expect(pityCount()).toBe(5);
  });
  it("かぶり1回で20かけら。グミの残高には入らない。2000で★5と交換", () => {
    settings.gumi = { "a:big": 1_000_000 };
    settings.unlocked = GACHA_ITEMS.filter(
      (x) => x.rarity !== "UR" && x.rarity !== "LEGEND",
    ).map((x) => x.id);
    const before = balance();
    const r = drawGacha(10, () => 0)!;
    expect(r.every((x) => x.dupe && x.kakera === 20)).toBe(true);
    expect(kakera()).toBe(200);
    expect(balance()).toBe(before - 1000 + r.reduce((t, x) => t + x.refund, 0));
    const ur = GACHA_ITEMS.find((x) => x.rarity === "UR")!;
    expect(exchangeKakera(ur)).toBe(false);
    settings.gumi["c:test"] = 1800;
    expect(exchangeKakera(ur)).toBe(true);
    expect(isOwned(ur.id)).toBe(true);
    expect(kakera()).toBe(0);
  });
  it("ガチャの履歴：出たもの・かぶり・天井・期間限定のバナーを覚える。グミの履歴と天井の数え方には入らない", () => {
    settings.gumi = { "a:big": 1_000_000, "g:oldoldxxxx": -120 };
    settings.unlocked = [];
    for (let i = 0; i < 75; i++) drawGacha(1, () => 0);
    const ten = drawGacha(10, () => 0)!;
    const lim = drawLimited("c1s1", 1, () => 0)!;
    const log = gachaLog();
    expect(log[0].banner).toBe("c1s1");
    expect(log[0].pulls?.map((p) => p.item)).toEqual(lim.map((r) => r.item.id));
    const t = log.find((d) => d.n === 10)!;
    expect(t.pulls?.map((p) => p.item)).toEqual(ten.map((r) => r.item.id));
    expect(t.pulls?.map((p) => p.pity)).toEqual(ten.map((r) => !!r.pity));
    expect(t.cost).toBe(1000);
    // 記録を入れる前のガチャは中身なし
    expect(log.find((d) => d.id === "oldoldxxxx")?.pulls).toBeNull();
    expect(log.filter((d) => d.n === 1 && !d.banner)).toHaveLength(76);
    expect(pityCount()).toBe(5);
    expect(history().some((h) => JSON.stringify(h).includes("d:"))).toBe(false);
    expect(history()).toHaveLength(
      Object.keys(settings.gumi).filter((k) => !/^(d|b|h|c|C):/.test(k)).length,
    );
  });
  it("ガチャの履歴：今日のクエスト（d:日付:id）と開店記念（b:open）は、同じ文字で始まってもガチャではない", () => {
    settings.gumi = {
      "b:open": 300,
      "l:2026-12-24": 120,
      "d:2026-12-24:study1": 30,
      "D:2026-12-24": 60,
      "a:big": 10_000,
    };
    settings.unlocked = [];
    expect(hasDraws()).toBe(false);
    expect(gachaLog()).toEqual([]);
    const ten = drawGacha(10, () => 0)!;
    expect(hasDraws()).toBe(true);
    expect(gachaLog()).toHaveLength(1);
    expect(gachaLog()[0].pulls).toHaveLength(ten.length);
    // グミの履歴には、クエストと開店記念が出て、ガチャの中身のしるしは出ない
    expect(history()).toHaveLength(
      5 + Object.keys(settings.gumi).filter((k) => /^[Gr]:/.test(k)).length,
    );
  });
});
