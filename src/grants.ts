// 配られたタグ（古参など）。持っているかどうかは Firebase の grants/{uid} にあり、ここではその写しを端末に覚えておく。
// 受け取り・読み込みは cloud/grants.ts。

const KEY = 'studytimer:grants';

export const GRANTS_CHANGE = 'grants:change';

interface Cache {
  uid: string;
  tags: string[];
}

function read(): Cache | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Cache | null;
  } catch {
    return null;
  }
}

/**
 * アプリの中で配るタグ（uid → タグ）。Firebase の grants と同じく、その人だけが持っている扱いになる。
 * - 2026-12-08（ユーザーの指示）：K（gouun）を kbowfIoMHIP0frZIuADVPf9iSAk2 に
 */
const CODE_GRANTS: Record<string, string[]> = {
  kbowfIoMHIP0frZIuADVPf9iSAk2: ['gouun'],
};

/** その人に配られたタグ（src/tags.ts の id） */
export function grantedTags(uid: string | undefined): string[] {
  if (!uid) return [];
  const c = read();
  const cloud = c?.uid === uid && Array.isArray(c.tags) ? c.tags.filter((t) => typeof t === 'string') : [];
  return [...new Set([...cloud, ...(CODE_GRANTS[uid] ?? [])])];
}

export function saveGranted(uid: string, tags: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ uid, tags }));
  } catch {
    /* 覚えられなくても、次に読み直す */
  }
}
