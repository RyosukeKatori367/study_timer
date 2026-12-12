// タイムラインの GIF を自動で再生する（2026-12-13、ユーザーの希望）。
// 投稿には最初のこまの JPEG だけが入っていて、画面に半分以上入ったら GIF（大きい版）を読んで差しかえる。
// 画面から出たら止まった絵にもどす（動かし続けると電池を使うので）。読んだ GIF はアプリを開いているあいだ覚えておく
// 設定「タイムラインの GIF を自動で再生」（settings.gifAuto）がオフなら、押したときだけ（大きく出して）動く

import { settings } from '../store';

const cache = new Map<string, Promise<string | null>>();

function load(key: string, get: () => Promise<string | null>): Promise<string | null> {
  let p = cache.get(key);
  if (!p) {
    p = get().catch(() => null);
    cache.set(key, p);
    void p.then((v) => v ?? cache.delete(key)); // 読めなかったら、次にまた試す
  }
  return p;
}

/**
 * root の中の GIF の投稿（img[data-gif]）を見張る。get(pid) で GIF を読む。
 * root の中身が描き直されても、新しい img を見つけて見張る
 */
export function watchGifs(root: HTMLElement, scope: string, get: (pid: string) => Promise<string | null>): void {
  if (typeof IntersectionObserver !== 'function') return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        const img = en.target as HTMLImageElement;
        const pid = img.dataset.gif!;
        const still = img.dataset.still!;
        if (en.isIntersecting && settings.gifAuto !== false) {
          img.dataset.on = '1';
          void load(`${scope}/${pid}`, () => get(pid)).then((url) => {
            if (url && img.dataset.on === '1' && img.isConnected) img.src = url;
          });
        } else if (img.dataset.on) {
          delete img.dataset.on;
          if (img.src !== still) img.src = still;
        }
      }
    },
    { threshold: 0.5 },
  );
  const scan = () => root.querySelectorAll<HTMLImageElement>('img[data-gif]:not([data-watched])').forEach((img) => {
    img.dataset.watched = '1';
    io.observe(img);
  });
  scan();
  new MutationObserver((list) => {
    // 消えた投稿の img は見張るのをやめる（描き直しのたびにたまらないように）
    for (const m of list)
      m.removedNodes.forEach((n) => {
        if (n instanceof HTMLElement) {
          if (n.matches('img[data-gif]')) io.unobserve(n);
          n.querySelectorAll('img[data-gif]').forEach((x) => io.unobserve(x));
        }
      });
    scan();
  }).observe(root, { childList: true, subtree: true });
}
