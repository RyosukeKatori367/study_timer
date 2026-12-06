// 録音した音（public/sfx/*.mp3）を Web Audio で鳴らす。
// ファイルは起動したらすぐ読んでおき、音の準備ができたら（最初のタップ）デコードしておく。
// 2026-12-07：start の音・グミ回収・時間切れ（ユーザーが録った音）

import { audioCtx } from './audio';

export const SAMPLE_FILES = {
  start1: 'sfx/start1.mp3',
  start2: 'sfx/start2.mp3',
  start3: 'sfx/start3.mp3',
  collect: 'sfx/collect.mp3',
  timeup: 'sfx/timeup.mp3',
} as const;
export type SampleName = keyof typeof SAMPLE_FILES;

/** 時間切れの音の大きさ（2026-12-07、ユーザーの指示で 0.9 の 70%） */
export const TIMEUP_GAIN = 0.63;

const raw = new Map<SampleName, Promise<ArrayBuffer>>();
const decoding = new Map<SampleName, Promise<AudioBuffer>>();
const bufs = new Map<SampleName, AudioBuffer>();

function load(name: SampleName): Promise<ArrayBuffer> {
  let p = raw.get(name);
  if (!p) {
    p = fetch(import.meta.env.BASE_URL + SAMPLE_FILES[name])
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .catch((e: unknown) => {
        raw.delete(name);
        throw e;
      });
    raw.set(name, p);
  }
  return p;
}

function decode(ctx: AudioContext, name: SampleName): Promise<AudioBuffer> {
  let p = decoding.get(name);
  if (!p) {
    p = load(name)
      .then((b) => ctx.decodeAudioData(b.slice(0)))
      .then((buf) => {
        bufs.set(name, buf);
        return buf;
      })
      .catch((e: unknown) => {
        decoding.delete(name);
        throw e;
      });
    decoding.set(name, p);
  }
  return p;
}

/** ファイルを先に読んでおく */
export function preloadSamples(): void {
  for (const n of Object.keys(SAMPLE_FILES) as SampleName[]) void load(n).catch(() => undefined);
}

/** 音の準備ができたら呼ぶ（デコードしておく） */
export function decodeSamples(): void {
  const ctx = audioCtx();
  if (!ctx) return;
  for (const n of Object.keys(SAMPLE_FILES) as SampleName[]) if (!bufs.has(n)) void decode(ctx, n).catch(() => undefined);
}

/** すぐ鳴らせるか（デコード済みか） */
export const sampleReady = (name: SampleName): boolean => bufs.has(name);

export interface SampleVoice {
  /** 止める（少し小さくしてから） */
  stop: (fade?: number) => void;
}

/** 鳴らす。まだデコードできていなければ、できしだい鳴らす（その前に stop されたら鳴らさない） */
export function playSample(name: SampleName, dest: AudioNode, gain = 1): SampleVoice {
  const ctx = audioCtx();
  let stopped = false;
  let src: AudioBufferSourceNode | null = null;
  let g: GainNode | null = null;
  const voice: SampleVoice = {
    stop: (fade = 0.12) => {
      stopped = true;
      if (!ctx || !src || !g) return;
      const t = ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + fade);
      try {
        src.stop(t + fade + 0.02);
      } catch {
        /* もう止まっている */
      }
    },
  };
  if (!ctx) return voice;
  const go = (buf: AudioBuffer) => {
    if (stopped) return;
    src = ctx.createBufferSource();
    src.buffer = buf;
    g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(dest);
    src.start();
  };
  const b = bufs.get(name);
  if (b) go(b);
  else void decode(ctx, name).then(go).catch(() => undefined);
  return voice;
}
