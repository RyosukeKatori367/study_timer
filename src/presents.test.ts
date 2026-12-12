import { describe, expect, it, vi } from 'vitest';

vi.mock('./ui/toast', () => ({ toast: () => {} }));
import { addSession, settings } from './store';
import { balance } from './gumi';
import { claimAllPresents, claimPresent, presents } from './presents';

const HOUR = 3600000;
const now = new Date(2026, 11, 8, 12).getTime();

describe('プレゼント（2026-12-08）', () => {
  it('勉強ボーナスと運営からの配布が並び、1つずつでもまとめてでも受け取れる', () => {
    settings.gumi = {};
    addSession({ id: 'p1', mode: 'stopwatch', start: now - 7 * HOUR, end: now, studyMs: 7 * HOUR, laps: [7 * HOUR], firstLap: 1 });
    const list = presents(now);
    expect(list[0]).toMatchObject({ key: 'study', amount: 200 });
    expect(list.some((p) => p.key === 'gift:20261208' && p.amount === 2000)).toBe(true);
    expect(balance()).toBe(0); // 勉強ボーナスも自動では入らない

    expect(claimPresent('study', now)).toBe(200);
    expect(presents(now).some((p) => p.key === 'study')).toBe(false);
    const rest = presents(now).reduce((t, p) => t + p.amount, 0);
    expect(claimAllPresents(now)).toBe(rest);
    expect(presents(now)).toHaveLength(0);
    expect(claimPresent('gift:20261208', now)).toBe(0); // 2回はもらえない
  });

  it('期限を過ぎた配布は出ない', () => {
    settings.gumi = {};
    expect(presents(new Date(2027, 0, 2, 12).getTime()).filter((p) => p.key.startsWith('gift:'))).toHaveLength(0);
  });
});

describe('アプリの中で配るタグ（2026-12-08）', () => {
  it('K を kbowf… に。ほかの人には出ない', async () => {
    const { grantedTags } = await import('./grants');
    expect(grantedTags('kbowfIoMHIP0frZIuADVPf9iSAk2')).toContain('gouun');
    expect(grantedTags('someoneelse')).not.toContain('gouun');
  });
});

describe('名前の文字色・フォントは ★6 のタグに付く（2026-12-08）', () => {
  it('★6 のタグを持っていれば使える。前に特典を手に入れた人もそのまま', async () => {
    const { hasNamePerk } = await import('./namestyle');
    settings.unlocked = [];
    expect(hasNamePerk()).toBe(false);
    settings.unlocked = ['g:one-alpha'];
    expect(hasNamePerk()).toBe(true);
    settings.unlocked = ['k:namestyle'];
    expect(hasNamePerk()).toBe(true);
    settings.unlocked = [];
  });
});

describe('取りやめた★6（owe:おうぇ。2026-12-08）', () => {
  it('引いていた人からは消して、かけらを1回だけ返す', async () => {
    const { refundRetiredUnique } = await import('./unique');
    const { kakera } = await import('./gumi');
    settings.gumi = {};
    settings.unlocked = ['g:one-owe', 'g:one-alpha'];
    const before = kakera();
    refundRetiredUnique();
    expect(settings.unlocked).toEqual(['g:one-alpha']);
    expect(kakera() - before).toBe(2000);
    // ほかの端末から戻ってきても、消すだけ
    settings.unlocked = ['g:one-owe'];
    refundRetiredUnique();
    expect(settings.unlocked).toEqual([]);
    expect(kakera() - before).toBe(2000);
  });
});

describe('教材のピン留め（2026-12-08）', () => {
  it('付けると pinned、外すと消える', async () => {
    const { addMaterial, updateMaterial, materialById } = await import('./store');
    const m = addMaterial('ピンの教材', {});
    updateMaterial(m.id, { pinned: true });
    expect(materialById(m.id)?.pinned).toBe(true);
    updateMaterial(m.id, { pinned: false });
    expect('pinned' in materialById(m.id)!).toBe(false);
  });
});

describe('天井でも★6は0.05%（2026-12-09）', () => {
  it('天井のとき、★6 は 0.05% だけ・ほかは★5', async () => {
    const { pickFixed, setUniqueGate, RARITY_RATE } = await import('./styles');
    setUniqueGate(() => true);
    const none = () => false;
    // 1回目の乱数が 0.05% 未満なら★6、それ以外は★5
    expect(pickFixed(none, () => (RARITY_RATE.LEGEND / 100) * 0.99)!.item.rarity).toBe('LEGEND');
    expect(pickFixed(none, () => (RARITY_RATE.LEGEND / 100) * 1.01)!.item.rarity).toBe('UR');
    expect(pickFixed(none, () => 0.5)!.item.rarity).toBe('UR');
    // ★5を全部持っていたら、★6 が出なければふつうに引く
    const urOwned = (id: string) => !id.startsWith('g:one-');
    expect(pickFixed(urOwned, () => 0.5)).toBeNull();
    setUniqueGate(() => false);
  });
});

describe('下のメニューの丸の磁力（2026-12-10）', () => {
  it('まん中と境目は動かさず、磁力が強いほどまん中に吸い付く', async () => {
    const { magnetize } = await import('./ui/navpill');
    expect(magnetize(0, 0.8)).toBe(0);
    expect(magnetize(1, 0.8)).toBe(1);
    expect(magnetize(-1, 0.8)).toBe(-1);
    expect(magnetize(0.5, 0)).toBeCloseTo(0.5);
    expect(Math.abs(magnetize(0.5, 0.8))).toBeLessThan(0.2);
  });

  it('指を追うばね：通りすぎずに追いつき、フレームの間隔が変わっても同じところへ', async () => {
    const { follow } = await import('./ui/navpill');
    let [x, v] = [0, 0];
    let maxX = 0;
    for (let i = 0; i < 60; i++) {
      [x, v] = follow(x, v, 100, 1 / 60);
      maxX = Math.max(maxX, x);
    }
    expect(maxX).toBeLessThanOrEqual(100.0001);
    expect(x).toBeGreaterThan(99);
    let [y, w] = [0, 0];
    for (let i = 0; i < 30; i++) [y, w] = follow(y, w, 100, 1 / 30);
    expect(y).toBeCloseTo(x, 3);
  });

  it('離したあとは減速するだけ：行き先を通りすぎない', async () => {
    const { simulate, settleVelocity, PILL_DEFAULTS } = await import('./ui/navpill');
    // 行き先（0）に向かって速くはじいた → 通りすぎない
    const fast = simulate({ x: 30, v: -3000, s: 1, sv: 0 }, 0, PILL_DEFAULTS);
    expect(Math.min(...fast.map((f) => f.x))).toBeGreaterThanOrEqual(-0.5);
    // 行き先から離れる向きに離した → ほとんど流れずに戻る
    const away = simulate({ x: 30, v: 3000, s: 1, sv: 0 }, 0, PILL_DEFAULTS);
    expect(Math.max(...away.map((f) => f.x))).toBeLessThan(45);
    expect(Math.min(...away.map((f) => f.x))).toBeGreaterThanOrEqual(-0.5);
    // ゆっくりなら、勢いはそのまま
    expect(settleVelocity(30, -100, PILL_DEFAULTS)).toBe(-100);
  });
});
