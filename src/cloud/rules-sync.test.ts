// firestore.rules とアプリのコードの両方に書いてある値がずれていないか、
// ルールに危ない書き方が入っていないかを確かめる（エミュレーターなしで動く。push のたびに走る）。

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KOSAN_BEFORE } from './grants';
import { BOARD_KINDS, BOARD_LATE_H, BOARD_MAX, CODE_LENGTH, DEVELOPER_UIDS, boardDay, newInviteCode } from './model';
import { UNIQUE_TAGS } from '../tags';
import { FESTS, FES_SETTLE_MS } from '../fes';
import { RANKS, SETTLE_MS, DAY_CAP, ladders } from '../rank';
import { seasonsUntil } from '../seasons';

const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
// コメントを除いた中身（コメントの中の説明には引っかからないように）
const code = rules
  .split('\n')
  .map((l) => l.replace(/\/\/.*$/, ''))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

describe('ルールとコードの値がそろっている', () => {
  it('古参タグの締め切り（KOSAN_BEFORE）', () => {
    const found = [...code.matchAll(/auth_time < (\d+)/g)].map((m) => Number(m[1]));
    expect(found.length).toBeGreaterThan(0);
    for (const n of found) expect(n).toBe(KOSAN_BEFORE);
  });

  it('フェスの終わりと、記録を送れる長さ', () => {
    const map = code.match(/function fesEnd\(fes\) \{ return \{([^}]*)\}/)?.[1] ?? '';
    for (const f of FESTS) expect(map).toContain(`'${f.id}': ${f.end}`);
    expect(code).toContain(`fesEnd(fes) + ${FES_SETTLE_MS}`);
  });

  it('ランク：ランクの id・結果が出るまでの時間・ラダーの名前の形・時間の上限（2026-12-15）', () => {
    const tiers = [...(code.match(/function validRankTier\(t\) \{ return t in \[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(tiers).toEqual(RANKS.map((r) => r.id));
    expect(code).toContain(`rankEnd(lid) + ${SETTLE_MS}`);
    const re = new RegExp(code.match(/function validRankId\(lid\) \{ return lid\.matches\('([^']+)'\)/)![1]);
    const all = seasonsUntil('2028-12-31').flatMap(ladders);
    for (const l of all) {
      expect(l.id).toMatch(re);
      // ルールは名前の3つ目を秒として読む
      expect(Number(l.id.split('-')[2]) * 1000).toBe(l.end);
    }
    // いちばん長いラダーでも上限に収まる
    const longest = Math.max(...all.map((l) => Math.round((l.end - l.start) / 86400000)));
    const cap = Number(code.match(/function validRankUser[\s\S]*?d\.ms <= (\d+)/)?.[1]);
    expect(cap).toBeGreaterThanOrEqual(longest * DAY_CAP);
  });

  it('世界で1人だけのタグ（unique）の id', () => {
    const ids = UNIQUE_TAGS();
    expect(ids.length).toBeGreaterThan(0);
    const list = code.match(/tag in \[([^\]]*)\]/)?.[1] ?? '';
    const inRules = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(inRules.sort()).toEqual([...ids].sort());
    for (const id of ids) expect(code).toContain(`ownsUnique(tag, '${id}', uid)`);
  });

  it('開発者の UID', () => {
    for (const uid of DEVELOPER_UIDS) expect(code).toContain(`'${uid}'`);
    const inRules = [...code.matchAll(/== '([A-Za-z0-9]{28})'/g)].map((m) => m[1]);
    for (const uid of inRules) expect(DEVELOPER_UIDS).toContain(uid);
  });

  it('掲示板：種類・長さ・1日の区切りを遅らせられる時間（2026-12-14）', () => {
    const fn = code.match(/function validBoardText\(d\) \{([\s\S]*?)\n    \}/)?.[1] ?? '';
    const kinds = [...(fn.match(/kind in \[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(kinds.sort()).toEqual(BOARD_KINDS.map((k) => k.id).sort());
    expect(fn).toContain(`d.text.size() <= ${BOARD_MAX * 2}`);
    expect(code).toContain(`jstDay(request.time - duration.value(${BOARD_LATE_H}, 'h'))`);
    // 日本時間の日付（ルールの jstDay と同じ）。区切りは BOARD_LATE_H 時間まで
    const t = Date.UTC(2026, 11, 14, 15, 30); // 日本時間 12/15 0:30
    expect(boardDay(t, 0)).toBe('20261215');
    expect(boardDay(t, 60)).toBe('20261214');
    expect(boardDay(t, 24 * 60)).toBe(boardDay(t, BOARD_LATE_H * 60));
  });

  it('招待コードの形（validCode）', () => {
    const m = code.match(/function validCode\(c\)[^}]*matches\('([^']+)'\)/);
    expect(m).not.toBeNull();
    const re = new RegExp(m![1]);
    for (let i = 0; i < 200; i++) expect(newInviteCode()).toMatch(re);
    expect('A'.repeat(CODE_LENGTH)).toMatch(re);
    expect('A'.repeat(CODE_LENGTH + 1)).not.toMatch(re);
  });
});

describe('ルールに危ない書き方がない', () => {
  it("rules_version = '2'", () => {
    expect(code).toMatch(/^\s*rules_version = '2';/);
  });

  it('全部ゆるす（if true）がない', () => {
    expect(code).not.toMatch(/if\s+true\b/);
  });

  it('期限つきのテストモード（request.time < timestamp.date）がない', () => {
    expect(code).not.toMatch(/request\.time\s*<\s*timestamp\.date/);
  });

  it('全部の文書にかかる match（{document=**}）がない', () => {
    expect(code).not.toMatch(/\{[a-zA-Z]+=\*\*\}/);
  });

  it('「ログインしていれば何でも書ける」がない', () => {
    expect(code).not.toMatch(/allow\s+(write|create|update|delete)[^:]*:\s*if\s+signedIn\(\)\s*;/);
    expect(code).not.toMatch(/allow\s+(write|create|update|delete)[^:]*:\s*if\s+request\.auth\s*!=\s*null\s*;/);
  });
});
