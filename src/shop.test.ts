// ガチャの廃止（2026-12-25）のあとの交換所：★5 もグミで、期間限定は期間のあいだだけ
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { achievements, isClosedAch } from './achievements';
import { balance } from './gumi';
import { exchange, exchangeKakera, priceOf } from './shop';
import { saveSettings, settings } from './store';
import { GACHA_ITEMS, UNIQUE_ITEMS, isOwned, limitedItems } from './styles';

const at = (iso: string) => vi.setSystemTime(new Date(iso));

describe('ガチャの廃止のあとの交換所', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    at('2026-12-26T12:00:00+09:00');
    saveSettings({ gumi: { 'p:test': 20000 }, unlocked: [] });
  });
  afterEach(() => vi.useRealTimers());

  it('いつものものは、全部グミで値段が付く（★5 は 8000）', () => {
    for (const x of GACHA_ITEMS.filter((x) => x.rarity !== 'LEGEND')) expect(priceOf(x), x.id).toBeGreaterThan(0);
    const ur = GACHA_ITEMS.find((x) => x.rarity === 'UR')!;
    expect(priceOf(ur)).toBe(8000);
    expect(exchange(ur)).toBe(true);
    expect(isOwned(ur.id)).toBe(true);
    expect(balance()).toBe(12000);
    expect(exchange(ur)).toBe(false); // 2回は交換できない
  });

  it('★5 は、かけらでも交換できる（グミは減らない）', () => {
    saveSettings({ gumi: { 'p:test': 100, 'c:x': 2000 }, unlocked: [] });
    const ur = GACHA_ITEMS.find((x) => x.rarity === 'UR')!;
    expect(exchange(ur)).toBe(false);
    expect(exchangeKakera(ur)).toBe(true);
    expect(balance()).toBe(100);
  });

  it('ピックアップのものは 12/31 まで。世界で1人だけのタグは交換できない', () => {
    const xmas = limitedItems('pu2612');
    expect(xmas.length).toBeGreaterThan(0);
    for (const x of xmas) expect(priceOf(x), x.id).toBeGreaterThan(0);
    at('2027-01-02T12:00:00+09:00');
    for (const x of xmas) expect(priceOf(x), x.id).toBeUndefined();
    expect(exchange(xmas[0])).toBe(false);
    for (const x of UNIQUE_ITEMS) expect(priceOf(x)).toBeUndefined();
  });

  it('ガチャの実績は、達成した人にだけ残る', () => {
    expect(isClosedAch('gacha10')).toBe(true);
    expect(achievements().some((a) => a.id.startsWith('gacha') || a.id === 'legend')).toBe(false);
    saveSettings({ gumi: { ...settings.gumi, 'G:a': -1000 } });
    const ids = achievements().map((a) => a.id);
    expect(ids).toContain('gacha1');
    expect(ids).toContain('gacha10');
    expect(ids).not.toContain('gacha50');
  });
});
