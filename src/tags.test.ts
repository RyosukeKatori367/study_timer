import { describe, expect, it } from 'vitest';
import { DEVELOPER_UIDS } from './cloud/model';
import { shownTag } from './tags';

describe('タグ', () => {
  const dev = DEVELOPER_UIDS[0];
  it('開発者は、決めていなければ開発者タグ', () => {
    expect(shownTag(dev, undefined)?.id).toBe('dev');
    expect(shownTag(dev, 'none')).toBeNull();
    expect(shownTag(dev, 'kakusei')?.id).toBe('kakusei');
  });
  it('ほかの人は開発者タグを付けられない', () => {
    expect(shownTag('someone', 'dev')).toBeNull();
    expect(shownTag('someone', undefined)).toBeNull();
    expect(shownTag('someone', 'kakusei')?.name).toBe('覚醒');
    // ガチャから外した K も、持っている人は付けられる
    expect(shownTag('someone', 'gouun')?.name).toBe('K');
    expect(shownTag('someone', 'unknown')).toBeNull();
  });
  it('古参は銀色のタグ', () => {
    expect(shownTag('someone', 'kosan')).toMatchObject({ name: '古参', look: 'silver' });
  });
});

describe('実績のタグ', () => {
  it('実績の報酬のタグがあり、名前がかぶっていない', async () => {
    const { TAGS, achTag } = await import('./tags');
    expect(achTag('total100')?.name).toBe('努力家');
    expect(achTag('secret')?.name).toBe('虹の使い');
    const ids = TAGS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(TAGS.every((t) => t.id.length <= 24)).toBe(true);
  });
  it('実績を受け取ったら、そのタグを持っている', async () => {
    const { settings } = await import('./store');
    const { ownedTags } = await import('./styles');
    settings.gumi = {};
    expect(ownedTags('x')).not.toContain('doryoku');
    settings.gumi = { 'a:total100': 200 };
    expect(ownedTags('x')).toContain('doryoku');
  });
});

describe('後ろに文字を足せるタグ', () => {
  it('保存の値と表示', async () => {
    const { tagById, tagValue, splitTag } = await import('./tags');
    expect(tagValue('hayaoki', ' 東京科学大<b> ')).toBe('hayaoki~東京科学大b');
    expect(tagValue('hayaoki', '')).toBe('hayaoki');
    expect(tagById('hayaoki~東京科学大')?.name.endsWith('東京科学大')).toBe(true);
    expect(tagById('hayaoki~東京科学大')?.id).toBe('hayaoki');
    expect(splitTag('hayaoki~abc')).toEqual(['hayaoki', 'abc']);
    expect(tagValue('hayaoki', 'あいうえおかきくけこさし').length).toBeLessThanOrEqual(24);
  });
});

describe('タグは3つまで', () => {
  it('分ける・つなぐ・出す', async () => {
    const { tagParts, joinTags, shownTags, hasTag } = await import('./tags');
    expect(tagParts('kakusei|hayaoki~東京|meroi|extra')).toEqual(['kakusei', 'hayaoki~東京', 'meroi']);
    expect(tagParts('none')).toEqual([]);
    expect(joinTags([])).toBe('none');
    expect(joinTags(['a', 'b'])).toBe('a|b');
    expect(hasTag('kakusei|hayaoki~東京', 'hayaoki')).toBe(true);
    // 開発者でない人の 'dev' は出さない
    expect(shownTags('someone', 'dev|kakusei').map((t) => t.id)).toEqual(['kakusei']);
    expect(shownTags('someone', 'hayaoki~東京').map((t) => t.name)).toEqual([expect.stringContaining('東京')]);
  });
});

describe('途中に文字を入れるタグ（しがない〇〇徒。2026-12-08）', () => {
  it('入れた文字が「しがない」と「徒」のあいだに入る', async () => {
    const { tagById, tagValue } = await import('./tags');
    expect(tagById('to~数学')?.name).toBe('しがない数学徒');
    expect(tagById('to')?.name).toBe('しがない徒');
    expect(tagValue('to', ' 東進 ')).toBe('to~東進');
  });
});
