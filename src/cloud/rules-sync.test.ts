// firestore.rules とアプリのコードの両方に書いてある値がずれていないか、
// ルールに危ない書き方が入っていないかを確かめる（エミュレーターなしで動く。push のたびに走る）。

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KOSAN_BEFORE } from './grants';
import { CODE_LENGTH, DEVELOPER_UIDS, newInviteCode } from './model';
import { UNIQUE_TAGS } from '../tags';
import { FESTS, FES_SETTLE_MS } from '../fes';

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
