import { beforeEach, describe, expect, it } from 'vitest';
import { ALL_ITEMS, GACHA_ITEMS, REFUND, TAG_ITEMS, THEMES, UNIQUE_ITEMS, currentRates, isUniqueItem, pickRarity, pickReward, setUniqueGate } from './styles';

const ids = (r: string) => GACHA_ITEMS.filter((x) => x.rarity === r).map((x) => x.id);
const REST = 30 + 14.65 + 5;
import { tagById } from './tags';

const none = () => false;

describe('グミガチャ', () => {
  // ふだん（ログインしていて、空いている★6 のタグがある）。★6 は世界で1人だけのタグだけ（2026-12-08 から特典はタグに付く）
  beforeEach(() => setUniqueGate(() => true));
  it('レア度は書いてある確率で決まる（乱数 0 → ★1、0.999 → ★5、0.9996 → ★6 のタグ）', () => {
    expect(pickRarity(() => 0)).toBe('N');
    expect(pickRarity(() => 0.5)).toBe('R');
    expect(pickRarity(() => 0.999)).toBe('UR');
    expect(pickReward(none, () => 0.999).item.rarity).toBe('UR');
    expect(pickRarity(() => 0.9996)).toBe('LEGEND');
    expect(pickReward(none, () => 0.9996).item.id.startsWith('g:one-')).toBe(true);
    // 名前の文字色・フォントは、もうガチャに出ない
    expect(GACHA_ITEMS.some((x) => x.kind === 'perk')).toBe(false);
  });
  it('そのレア度のまだ持っていないものから選ぶ', () => {
    const ownedN = new Set(GACHA_ITEMS.filter((x) => x.rarity === 'N').slice(1).map((x) => x.id));
    const r = pickReward((id) => ownedN.has(id), () => 0);
    expect(r.item.rarity).toBe('N');
    expect(r.dupe).toBe(false);
    expect(ownedN.has(r.item.id)).toBe(false);
  });
  it('そのレア度を全部持っていたら、かぶりでグミが返ってくる', () => {
    const all = new Set(GACHA_ITEMS.map((x) => x.id));
    const r = pickReward((id) => all.has(id), () => 0);
    expect(r.dupe).toBe(true);
    expect(r.refund).toBe(REFUND.N);
  });
  it('回数を重ねると N のほうが SSR より多い', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const count: Record<string, number> = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0, LEGEND: 0 };
    for (let i = 0; i < 3000; i++) count[pickReward(none, rand).item.rarity]++;
    expect(count.N).toBeGreaterThan(count.R);
    expect(count.R).toBeGreaterThan(count.SR);
    expect(count.SR).toBeGreaterThan(count.SSR);
  });
  it('次の確率：1つずつの合計とかぶりの合計で 100%', () => {
    const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
    const fresh = currentRates(none);
    expect(sum(fresh.item)).toBeCloseTo(100, 6);
    expect(fresh.dupe).toBe(0);
    const ownN = new Set(GACHA_ITEMS.filter((x) => x.rarity === 'N').map((x) => x.id));
    const noN = currentRates((id) => ownN.has(id));
    // N がそろったら N は出ず、かぶりもない。ほかのレア度が出やすくなる
    expect(noN.dupe).toBe(0);
    expect(noN.rarity.N).toBe(0);
    expect(noN.rarity.R).toBeCloseTo((99.65 * 30) / REST, 6);
    expect(noN.rarity.UR).toBeCloseTo(0.3, 6);
    expect(sum(noN.item)).toBeCloseTo(100, 6);
  });
  it('かぶらない：N を全部持っていたら、N 以外のまだ持っていないものが出る', () => {
    const ownN = new Set(GACHA_ITEMS.filter((x) => x.rarity === 'N').map((x) => x.id));
    for (const v of [0, 0.3, 0.6, 0.99]) {
      const r = pickReward((id) => ownN.has(id), () => v);
      expect(r.dupe).toBe(false);
      expect(r.item.rarity).not.toBe('N');
    }
  });
  it('集めたレア度ほど出にくい（残りの割合）', () => {
    const half = new Set(GACHA_ITEMS.filter((x) => x.rarity === 'N').filter((_, i) => i % 2 === 0).map((x) => x.id));
    const n = GACHA_ITEMS.filter((x) => x.rarity === 'N').length;
    const left = n - half.size;
    const r = currentRates((id) => half.has(id));
    const wN = (50 * left) / n;
    expect(r.rarity.N).toBeCloseTo((wN / (wN + REST)) * 99.65, 6);
  });
  it('全部で203種類（2026-12-08 にタグ8を足した。★6 owe を含む）、ベースカラー12・★5 11（四字熟語10と、ガチャから外した K）・★6 は特典と世界で1人だけのタグ6', () => {
    expect(ALL_ITEMS.length).toBe(203);
    expect(GACHA_ITEMS.some((x) => x.id === 'g:gouun')).toBe(false);
    expect(ALL_ITEMS.filter((x) => x.rarity === 'LEGEND' && !isUniqueItem(x)).map((x) => x.name)).toEqual(['名前の文字色・フォント']); // 前に手に入れた人の分だけ残す
    expect(UNIQUE_ITEMS.length).toBe(7);
    expect(UNIQUE_ITEMS.every((x) => x.rarity === 'LEGEND' && x.kind === 'tag')).toBe(true);
    // 集めた数・コンプリートには数えない
    expect(GACHA_ITEMS.some(isUniqueItem)).toBe(false);
    expect(THEMES.filter((x) => x.rarity === 'BASE').length).toBe(12);
    expect(ALL_ITEMS.filter((x) => x.rarity === 'UR').length).toBe(11);
    expect(ALL_ITEMS.filter((x) => x.rarity === 'UR').every((x) => x.kind === 'tag')).toBe(true);
    expect(GACHA_ITEMS.every((x) => x.rarity !== 'BASE')).toBe(true);
  });
  it('世界で1人だけのタグは、空いていると教わったときだけ出る（★6 の確率は変わらない）', () => {
    const own = (id: string) => id === 'k:namestyle';
    setUniqueGate(() => false);
    expect(currentRates(own).rarity.LEGEND ?? 0).toBe(0);
    setUniqueGate((tag) => tag !== 'one-gamma');
    const r = currentRates(own);
    expect(r.rarity.LEGEND).toBeCloseTo(0.05, 6);
    expect(r.item.has('g:one-gamma')).toBe(false);
    expect(r.item.get('g:one-alpha')).toBeCloseTo(0.05 / 6, 6); // 空いている6つ（gamma 以外）で分ける
    expect(pickReward(own, () => 0.99999).item.id.startsWith('g:one-')).toBe(true);
    setUniqueGate(() => false);
  });
  it('★5・★6 は集めても確率が変わらず、そろったら出ない（かぶらない）', () => {
    const ownN = new Set(ids('N'));
    expect(currentRates((id) => ownN.has(id)).rarity.UR).toBeCloseTo(0.3, 6);
    expect(currentRates((id) => ownN.has(id)).rarity.LEGEND).toBeCloseTo(0.05, 6);
    const ownUR = new Set(ids('UR'));
    const noUR = currentRates((id) => ownUR.has(id));
    expect(noUR.rarity.UR ?? 0).toBe(0);
    expect(noUR.rarity.N).toBeCloseTo((99.95 * 50) / (50 + REST), 6);
    for (const v of [0.9965, 0.999]) expect(pickReward((id) => ownUR.has(id), () => v).item.rarity).not.toBe('UR');
    // ★1〜★4 がそろっても ★5・★6 はかぶりにならない
    const low = new Set([...ids('N'), ...ids('R'), ...ids('SR'), ...ids('SSR')]);
    const r = currentRates((id) => low.has(id));
    expect(r.dupe).toBeCloseTo(99.65, 6);
    expect(r.rarity.UR).toBeCloseTo(0.3, 6);
    expect(pickReward((id) => low.has(id), () => 0.999).dupe).toBe(false);
    // 全部そろったら ★1〜★4 のかぶりだけ（★6 のタグも全部持ち主がいる）
    setUniqueGate(() => false);
    const all = new Set(GACHA_ITEMS.map((x) => x.id));
    for (const v of [0.999, 0.9999]) {
      const d = pickReward((id) => all.has(id), () => v);
      expect(d.dupe).toBe(true);
      expect(['UR', 'LEGEND']).not.toContain(d.item.rarity);
    }
  });
  it('id がかぶっていない', () => {
    const ids = ALL_ITEMS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('ガチャのタグは全部 tags.ts にあり、名前が同じ', () => {
    for (const x of TAG_ITEMS) expect(tagById(x.tag)?.name).toBe(x.name);
    expect(TAG_ITEMS.filter((x) => x.rarity === 'N').length).toBe(22);
    expect(TAG_ITEMS.filter((x) => x.rarity === 'SSR' && !x.limited).length).toBe(8);
    expect(new Set(TAG_ITEMS.map((x) => x.name)).size).toBe(TAG_ITEMS.length);
  });
});

describe('期間限定ガチャ', () => {
  it('そのシーズンの限定だけが出て、いつものガチャや交換所には出ない', async () => {
    const { limitedItems, pickLimited, GACHA_ITEMS, exchangePrice } = await import('./styles');
    const items = limitedItems('c1s1');
    expect(items.map((x) => x.rarity).sort()).toEqual(['R', 'R', 'SR', 'SR', 'SSR', 'SSR']);
    expect(items.some((x) => x.kind === 'pattern')).toBe(false);
    expect(GACHA_ITEMS.some((x) => x.limited)).toBe(false);
    for (const x of items) expect(exchangePrice(x)).toBeUndefined();
    const seq = [0.99, 0.1, 0.1, 0.5];
    let i = 0;
    const r = pickLimited('c1s1', () => false, () => seq[i++]);
    expect(r.item.rarity).toBe('SSR');
    expect(r.item.limited).toBe('c1s1');
    // 全部持っていたら、かぶり
    const d = pickLimited('c1s1', () => true, () => 0.1);
    expect(d.dupe).toBe(true);
    expect(d.refund).toBe(40);
  });
});
