// GIF の投稿（2026-12-13、ユーザーの希望「GIF をタイムラインで自動再生」）。
// 写真と同じく Firestore に文字（data URL）で入れる。1つの文書は 1MB までなので、大きい版の GIF は 100万字（約740KB）まで。
// - そのまま入るなら、そのまま（いちばんきれい）
// - 入らないときは、こま（フレーム）を読んで小さく描き直し、GIF に作り直す（gifuct-js で読む・gifenc で作る。どちらも MIT）。
//   長い辺 480 → 360 → 280 → 220px、それでも入らなければ こまを1つおきに間引く
// タイムラインには、最初のこまの JPEG（小さい版）を出し、画面に入ったら GIF を読んで動かす（src/ui/gifplay.ts）

export const GIF_MAX = 1_000_000;

function toDataUrl(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return `data:image/gif;base64,${btoa(bin)}`;
}

/** 文字にしたときの長さ（data URL）。base64 は 3バイト → 4文字 */
export const gifUrlLength = (bytes: number): number => 22 + Math.ceil(bytes / 3) * 4;

/** GIF のファイルを、Firestore に入る大きさの data URL にする */
export async function prepareGif(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (gifUrlLength(buf.length) <= GIF_MAX) return toDataUrl(buf);
  return shrinkGif(buf.buffer);
}

interface Frame {
  rgba: ImageData;
  delay: number;
}

/** こまを、前のこまに重ねた「見えている絵」として全部取り出す */
async function readFrames(buf: ArrayBuffer): Promise<{ w: number; h: number; frames: Frame[] }> {
  const { parseGIF, decompressFrames } = await import('gifuct-js');
  const gif = parseGIF(buf);
  const raw = decompressFrames(gif, true);
  const w = gif.lsd.width;
  const h = gif.lsd.height;
  const comp = document.createElement('canvas');
  comp.width = w;
  comp.height = h;
  const g = comp.getContext('2d', { willReadFrequently: true })!;
  const patch = document.createElement('canvas');
  const pg = patch.getContext('2d')!;
  const frames: Frame[] = [];
  for (const f of raw.slice(0, 300)) {
    const { left, top, width, height } = f.dims;
    const before = f.disposalType === 3 ? g.getImageData(0, 0, w, h) : null;
    patch.width = width;
    patch.height = height;
    pg.putImageData(new ImageData(new Uint8ClampedArray(f.patch), width, height), 0, 0);
    g.drawImage(patch, left, top);
    frames.push({ rgba: g.getImageData(0, 0, w, h), delay: Math.max(20, f.delay || 100) });
    if (f.disposalType === 2) g.clearRect(left, top, width, height);
    else if (before) g.putImageData(before, 0, 0);
  }
  return { w, h, frames };
}

async function shrinkGif(buf: ArrayBuffer): Promise<string> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const { w, h, frames } = await readFrames(buf);
  if (!frames.length) throw new Error('GIF を読み込めませんでした');
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sg = src.getContext('2d')!;
  const out = document.createElement('canvas');
  const og = out.getContext('2d', { willReadFrequently: true })!;
  for (const [side, skip] of [
    [480, 1],
    [360, 1],
    [280, 1],
    [220, 1],
    [220, 2],
    [180, 3],
  ] as const) {
    const k = Math.min(1, side / Math.max(w, h));
    const ow = Math.max(1, Math.round(w * k));
    const oh = Math.max(1, Math.round(h * k));
    out.width = ow;
    out.height = oh;
    const enc = GIFEncoder();
    for (let i = 0; i < frames.length; i += skip) {
      let delay = 0;
      for (let j = i; j < Math.min(frames.length, i + skip); j++) delay += frames[j].delay;
      sg.putImageData(frames[i].rgba, 0, 0);
      og.fillStyle = '#fff'; // 透明なところは白に（作り直すと透明がきれいに残らないので）
      og.fillRect(0, 0, ow, oh);
      og.drawImage(src, 0, 0, ow, oh);
      const px = og.getImageData(0, 0, ow, oh).data;
      const palette = quantize(px, 128, { format: 'rgb444' });
      enc.writeFrame(applyPalette(px, palette, 'rgb444'), ow, oh, { palette, delay });
    }
    enc.finish();
    const bytes = enc.bytes();
    if (gifUrlLength(bytes.length) <= GIF_MAX) return toDataUrl(bytes);
  }
  throw new Error('GIF が大きすぎます（短くするか、小さくしてください）');
}
