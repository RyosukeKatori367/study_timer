import { describe, expect, it } from 'vitest';
import { POLLS, currentPoll, percents } from './polls';

describe('アンケート', () => {
  it('割合は合わせて100（端数は大きい順）', () => {
    expect(percents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percents([2, 1, 0])).toEqual([67, 33, 0]);
    expect(percents([0, 0, 0])).toEqual([0, 0, 0]);
  });
  it('締め切りまでは投票できて、3日は結果だけ出す', () => {
    const p = POLLS[POLLS.length - 1];
    const end = new Date(`${p.until}T23:59:59`).getTime();
    expect(currentPoll(end - 1000)).toMatchObject({ poll: p, open: true });
    expect(currentPoll(end + 86400000)).toMatchObject({ poll: p, open: false });
    expect(currentPoll(end + 4 * 86400000)).toBeNull();
  });
  it('選択肢の id は英小文字・数字・ハイフン（ルールと同じ）', () => {
    for (const p of POLLS) {
      expect(p.id).toMatch(/^[a-z0-9-]{1,20}$/);
      for (const c of p.choices) expect(c.id).toMatch(/^[a-z0-9-]{1,20}$/);
    }
  });
});
