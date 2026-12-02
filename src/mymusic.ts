// 自分の曲（2026-12-02、ユーザーの希望「各自が好きな曲を流せるように」）。
// スマホの「ファイル」から選んだ曲を、この端末の中（IndexedDB）にだけ保存する。サーバーには送らない・ほかの人には聞こえない。
// ロビーの音楽（src/music.ts）の一覧に「自分の曲」として並ぶ。

export interface MyTrackMeta {
  id: string;
  name: string;
  size: number;
  type: string;
  at: number;
}

interface MyTrackRow extends MyTrackMeta {
  blob: Blob;
}

const DB = 'gumiben-music';
const STORE = 'tracks';
/** 1曲の大きさの上限 */
export const MY_MAX_BYTES = 40 * 1024 * 1024;

let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbp = null;
      reject(req.error);
    };
  });
  return dbp;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error ?? req.error);
        tx.onabort = () => reject(tx.error ?? new Error('abort'));
      }),
  );
}

/** 保存している曲（古い順。中身は読まない） */
export async function listMine(): Promise<MyTrackMeta[]> {
  try {
    const rows = await run<MyTrackRow[]>('readonly', (s) => s.getAll() as IDBRequest<MyTrackRow[]>);
    return rows.map(({ id, name, size, type, at }) => ({ id, name, size, type, at })).sort((a, b) => a.at - b.at);
  } catch (e) {
    console.warn('自分の曲を読めませんでした', e);
    return [];
  }
}

export async function mineBlob(id: string): Promise<Blob | null> {
  try {
    const row = await run<MyTrackRow | undefined>('readonly', (s) => s.get(id) as IDBRequest<MyTrackRow | undefined>);
    return row?.blob ?? null;
  } catch {
    return null;
  }
}

/** ファイル名から曲の名前（拡張子を外す） */
export const nameOf = (file: string): string => file.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 40) || '自分の曲';

export async function addMine(file: File): Promise<MyTrackMeta> {
  const meta: MyTrackMeta = {
    id: `my-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: nameOf(file.name),
    size: file.size,
    type: file.type || 'audio/mpeg',
    at: Date.now(),
  };
  // Safari は File をそのまま入れると読めなくなることがあるので、中身を写した Blob にする
  const blob = new Blob([await file.arrayBuffer()], { type: meta.type });
  await run('readwrite', (s) => s.put({ ...meta, blob }));
  return meta;
}

export async function renameMine(id: string, name: string): Promise<void> {
  const row = await run<MyTrackRow | undefined>('readonly', (s) => s.get(id) as IDBRequest<MyTrackRow | undefined>);
  if (row) await run('readwrite', (s) => s.put({ ...row, name: name.slice(0, 40) }));
}

export async function removeMine(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
}
