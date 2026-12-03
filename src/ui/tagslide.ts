// 名前の横のタグが入りきらないとき、タグだけ左右にゆっくり動かして（端で折り返して）全部見られるようにする
// （2026-12-03、ユーザーの希望「タグが3つついてると見切れることが多い」）。
// tagsHtml（src/tags.ts）が作る .tags > .tags-in を見つけて、はみ出す幅を CSS の --shift に入れる。

const seen = new WeakSet<Element>();
let ro: ResizeObserver | null = null;
let queued = false;

function fit(box: HTMLElement): void {
  const inner = box.firstElementChild as HTMLElement | null;
  if (!inner) return;
  // .tags は右に 4px の余白がある（光るタグの影が切れないように）
  const room = box.clientWidth - 4;
  const over = inner.scrollWidth - room;
  if (room > 0 && over > 2) {
    box.style.setProperty('--shift', `${-Math.ceil(over + 8)}px`);
    // 1秒に 14px くらいで動く。両端で少し止まる
    box.style.setProperty('--dur', `${Math.max(5, (over / 14) * 2 + 3).toFixed(1)}s`);
    box.classList.add('slide');
  } else box.classList.remove('slide');
}

function scan(): void {
  queued = false;
  document.querySelectorAll<HTMLElement>('.tags').forEach((box) => {
    if (seen.has(box)) return;
    seen.add(box);
    ro?.observe(box);
    fit(box);
  });
}

/** 起動したときに1回呼ぶ */
export function installTagSlide(): void {
  if (typeof ResizeObserver === 'undefined') return;
  ro = new ResizeObserver((entries) => entries.forEach((e) => fit(e.target as HTMLElement)));
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(scan);
  }).observe(document.body, { childList: true, subtree: true });
  scan();
  // 字体を読み終わると幅が変わる
  void document.fonts?.ready.then(() => document.querySelectorAll<HTMLElement>('.tags').forEach(fit));
}
