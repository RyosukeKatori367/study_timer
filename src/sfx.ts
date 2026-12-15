// 効果音（2026-12-01、ユーザーの希望「UIとガチャ演出とアニメーションに音」）。
// 音のファイルは使わず、Web Audio でその場で作る（軽い・オフラインでも鳴る・著作権の心配がない）。
// iPhone は画面を触るまで音を出せないので、最初のタップで準備する（installSfx）。
// 設定「効果音」（settings.sfx）がオフなら鳴らさない。iPhone のマナーモード（消音スイッチ）でも鳴らない。
//
// 1つの演出の音は Scene にまとめ、飛ばしたときは stop() でまとめて消す。

import { audioCtx, unlockAudio } from './audio';
import type { Rarity } from './styles';
import { settings, type StartSound as StartSoundChoice } from './store';
import { TIMEUP_GAIN, decodeSamples, playSample, preloadSamples, type SampleName, type SampleVoice } from './samples';

// ---- 土台 ----

let master: GainNode | null = null;
let verbIn: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let base: AudioContext | null = null;

function impulse(ctx: AudioContext, sec: number, decay: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * sec);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** decay;
  }
  return buf;
}

function setup(ctx: AudioContext): void {
  if (base === ctx) return;
  base = ctx;
  master = ctx.createGain();
  master.gain.value = 0.6;
  // 重なっても割れないように
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 8;
  comp.ratio.value = 6;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;
  master.connect(comp).connect(ctx.destination);
  // 残響（きらきらした音を広げる）
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx, 2.2, 2.6);
  verbIn = ctx.createGain();
  verbIn.gain.value = 0.5;
  verbIn.connect(verb).connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

export interface Scene {
  ctx: AudioContext;
  /** 始まりの時刻（ctx.currentTime） */
  t: number;
  out: GainNode;
  wet: GainNode;
  stop: (fade?: number) => void;
}

/** 音が鳴らせる状態か */
export const sfxReady = (): boolean => settings.sfx !== false && audioCtx()?.state === 'running';

/** 音のまとまりを始める（鳴らせないときは null）。out はそのまま、wet は残響も付ける */
function scene(delay = 0): Scene | null {
  const ctx = audioCtx();
  if (!ctx || settings.sfx === false || ctx.state !== 'running') return null;
  setup(ctx);
  // 止めるときにまとめて小さくする
  const gate = ctx.createGain();
  gate.connect(master!);
  const gateWet = ctx.createGain();
  gateWet.connect(verbIn!);
  const out = ctx.createGain();
  out.connect(gate);
  const wet = ctx.createGain();
  wet.connect(gate);
  wet.connect(gateWet);
  let stopped = false;
  return {
    ctx,
    t: ctx.currentTime + 0.01 + delay,
    out,
    wet,
    stop: (fade = 0.12) => {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      for (const g of [gate, gateWet]) {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0, now + fade);
      }
      window.setTimeout(() => {
        gate.disconnect();
        gateWet.disconnect();
      }, fade * 1000 + 80);
    },
  };
}

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

function env(g: AudioParam, t: number, vol: number, a: number, dur: number): void {
  g.setValueAtTime(0.0001, t);
  g.linearRampToValueAtTime(vol, t + a);
  g.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, dur));
}

function panned(sc: Scene, node: AudioNode, pan = 0, wet = false): void {
  let n: AudioNode = node;
  if (pan && sc.ctx.createStereoPanner) {
    const p = sc.ctx.createStereoPanner();
    p.pan.value = pan;
    n.connect(p);
    n = p;
  }
  n.connect(wet ? sc.wet : sc.out);
}

interface ToneOpt {
  type?: OscillatorType;
  /** 終わりの高さ（なければそのまま） */
  to?: number;
  a?: number;
  pan?: number;
  wet?: boolean;
  detune?: number;
}

function tone(sc: Scene, f: number, at: number, dur: number, vol: number, o: ToneOpt = {}): void {
  const t = sc.t + at;
  const osc = sc.ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(f, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  if (o.detune) osc.detune.value = o.detune;
  const g = sc.ctx.createGain();
  env(g.gain, t, vol, o.a ?? 0.005, dur);
  osc.connect(g);
  panned(sc, g, o.pan, o.wet);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

interface NoiseOpt {
  type?: BiquadFilterType;
  f?: number;
  to?: number;
  q?: number;
  a?: number;
  pan?: number;
  panTo?: number;
  wet?: boolean;
  /** 音量の動き：'env'（すぐ大きく→消える）・'swell'（だんだん大きく→ぱっと消える） */
  shape?: 'env' | 'swell';
}

function noise(sc: Scene, at: number, dur: number, vol: number, o: NoiseOpt = {}): void {
  const t = sc.t + at;
  const src = sc.ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  src.playbackRate.value = rnd(0.9, 1.1);
  const fl = sc.ctx.createBiquadFilter();
  fl.type = o.type ?? 'bandpass';
  fl.frequency.setValueAtTime(o.f ?? 1000, t);
  if (o.to) fl.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  fl.Q.value = o.q ?? 1;
  const g = sc.ctx.createGain();
  if (o.shape === 'swell') {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.92);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
  } else env(g.gain, t, vol, o.a ?? 0.01, dur);
  src.connect(fl).connect(g);
  let n: AudioNode = g;
  if (sc.ctx.createStereoPanner && (o.pan || o.panTo)) {
    const p = sc.ctx.createStereoPanner();
    p.pan.setValueAtTime(o.pan ?? 0, t);
    if (o.panTo !== undefined) p.pan.linearRampToValueAtTime(o.panTo, t + dur);
    g.connect(p);
    n = p;
  }
  n.connect(o.wet ? sc.wet : sc.out);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

/** きれいな鐘（倍音を足して、ゆっくり消える） */
function bell(sc: Scene, f: number, at: number, dur: number, vol: number, pan = 0): void {
  tone(sc, f, at, dur, vol, { wet: true, pan });
  tone(sc, f * 2, at, dur * 0.6, vol * 0.35, { wet: true, pan, detune: 4 });
  tone(sc, f * 3.01, at, dur * 0.35, vol * 0.18, { wet: true, pan });
  tone(sc, f * 4.2, at, dur * 0.18, vol * 0.08, { wet: true, pan });
}

/** はじく音（星が付くとき） */
function pluck(sc: Scene, f: number, at: number, vol: number, pan = 0): void {
  tone(sc, f, at, 0.35, vol, { type: 'triangle', wet: true, pan });
  tone(sc, f * 2, at, 0.12, vol * 0.4, { pan });
}

/** 低いドン */
function boom(sc: Scene, at: number, vol: number, len = 0.9): void {
  tone(sc, 110, at, len, vol, { to: 38, a: 0.004 });
  tone(sc, 55, at, len * 1.2, vol * 0.7, { to: 30, a: 0.01 });
  noise(sc, at, 0.12, vol * 0.5, { type: 'lowpass', f: 900, to: 200 });
}

/** シャーン（明るい広がる音） */
function crash(sc: Scene, at: number, vol: number, len = 1.4): void {
  noise(sc, at, len, vol, { type: 'highpass', f: 5000, to: 2500, wet: true });
  noise(sc, at, len * 0.5, vol * 0.6, { type: 'bandpass', f: 8000, q: 0.7 });
}

/** きらきら（高い短い音をばらまく） */
function sparkle(sc: Scene, at: number, n: number, spread: number, vol: number, low = 2200, high = 6000): void {
  for (let i = 0; i < n; i++) tone(sc, rnd(low, high), at + rnd(0, spread), rnd(0.08, 0.22), vol * rnd(0.5, 1), { wet: true, pan: rnd(-0.8, 0.8) });
}

/** やわらかい和音（コーラスのような。ずらした のこぎり波を丸める） */
function pad(sc: Scene, notes: number[], at: number, dur: number, vol: number, attack = 0.4): void {
  const t = sc.t + at;
  const fl = sc.ctx.createBiquadFilter();
  fl.type = 'lowpass';
  fl.frequency.setValueAtTime(700, t);
  fl.frequency.linearRampToValueAtTime(2200, t + attack + 0.2);
  fl.Q.value = 0.5;
  const g = sc.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.setValueAtTime(vol, t + Math.max(attack, dur - 0.5));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  fl.connect(g);
  g.connect(sc.wet);
  for (const m of notes)
    for (const dt of [-9, 9]) {
      const o = sc.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(m);
      o.detune.value = dt;
      const og = sc.ctx.createGain();
      og.gain.value = 1 / (notes.length * 2);
      o.connect(og).connect(fl);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
}

/** 金管っぽい音（ファンファーレ） */
function brass(sc: Scene, m: number, at: number, dur: number, vol: number, pan = 0): void {
  const t = sc.t + at;
  const fl = sc.ctx.createBiquadFilter();
  fl.type = 'lowpass';
  fl.Q.value = 2;
  fl.frequency.setValueAtTime(300, t);
  fl.frequency.exponentialRampToValueAtTime(3200, t + 0.06);
  fl.frequency.exponentialRampToValueAtTime(1400, t + Math.min(dur, 0.4));
  const g = sc.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.03);
  g.gain.setValueAtTime(vol * 0.8, t + Math.max(0.05, dur - 0.08));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
  fl.connect(g);
  panned(sc, g, pan, true);
  for (const dt of [-6, 6]) {
    const o = sc.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = hz(m);
    o.detune.value = dt;
    o.connect(fl);
    o.start(t);
    o.stop(t + dur + 0.3);
  }
}

// ---- UI ----

export type UiSound = 'tap' | 'tab' | 'toggle' | 'open' | 'coin' | 'toast' | 'error' | 'draw' | 'start' | 'none';

// ---- start の音（2026-12-07、ユーザーが録った街の環境音。3つからランダム。src/samples.ts） ----

const START_NAMES = ['start1', 'start2', 'start3'] as const;

/** 計測画面の設定「start の音」に従う（2026-12-07） */
function playStart(sc: Scene, which = settings.startSound): void {
  if (which === 'none') return;
  const name = which === 'random' ? START_NAMES[Math.floor(Math.random() * START_NAMES.length)] : which;
  playSample(name, sc.out, 1.4);
}

let preview: SampleVoice | null = null;
/** 設定で選んだときに試しに鳴らす（前の試し聞きは止める） */
export function previewStart(which: StartSoundChoice): void {
  preview?.stop(0.1);
  preview = null;
  if (which === 'none') return;
  const sc = scene();
  if (!sc) return;
  const name = which === 'random' ? START_NAMES[Math.floor(Math.random() * START_NAMES.length)] : which;
  preview = playSample(name, sc.out, 1.4);
}

let collectedAt = -1e9;
/** 長押しで受け取ったとき（このあとのトーストの「チャリーン」は鳴らさない。回収の音と重なるので） */
export function collectDone(): void {
  collectedAt = performance.now();
}
export const justCollected = (): boolean => performance.now() - collectedAt < 3000;

/** 録った音をそのまま鳴らす（ラボ用） */
export function sample(name: SampleName): SampleVoice | null {
  const sc = scene();
  return sc ? playSample(name, sc.out, name === 'timeup' ? TIMEUP_GAIN : name === 'collect' ? 1.2 : 1.4) : null;
}

/** グミ回収（長押しし始めから鳴らす。src/ui/hold.ts）。止めるときは stop */
export function collect(): SampleVoice | null {
  const sc = scene();
  return sc ? playSample('collect', sc.out, 1.2) : null;
}

const lastUi: Partial<Record<UiSound, number>> = {};

export function ui(kind: UiSound): void {
  if (kind === 'none') return;
  // 同じ音を同じ瞬間に何回も鳴らさない
  const now = performance.now();
  if (now - (lastUi[kind] ?? 0) < 40) return;
  lastUi[kind] = now;
  const sc = scene();
  if (!sc) return;
  switch (kind) {
    case 'tap': // ころっ
      tone(sc, 1500, 0, 0.045, 0.06, { to: 900 });
      break;
    case 'tab': // ぽこ
      tone(sc, 660, 0, 0.07, 0.09, { type: 'triangle', to: 880 });
      tone(sc, 1320, 0.035, 0.06, 0.04);
      break;
    case 'toggle':
      tone(sc, 900, 0, 0.05, 0.07, { type: 'triangle' });
      tone(sc, 1350, 0.045, 0.05, 0.05, { type: 'triangle' });
      break;
    case 'open': // ふわっ
      noise(sc, 0, 0.22, 0.05, { type: 'bandpass', f: 600, to: 2400, q: 1.2, shape: 'swell' });
      tone(sc, 520, 0.02, 0.18, 0.05, { to: 780, a: 0.04 });
      break;
    case 'coin': // チャリーン
      tone(sc, hz(83), 0, 0.12, 0.1, { type: 'square', wet: true });
      tone(sc, hz(88), 0.08, 0.5, 0.09, { type: 'square', wet: true });
      sparkle(sc, 0.1, 4, 0.2, 0.03, 4000, 7000);
      break;
    case 'toast':
      tone(sc, 880, 0, 0.08, 0.04, { a: 0.01 });
      break;
    case 'error': // ブブッ
      tone(sc, 180, 0, 0.09, 0.08, { type: 'square' });
      tone(sc, 150, 0.12, 0.12, 0.08, { type: 'square' });
      break;
    case 'start':
      playStart(sc);
      break;
    case 'draw': // グミを入れる：コロコロ → ふわっ
      for (let i = 0; i < 4; i++) tone(sc, rnd(1800, 2600), i * 0.05, 0.05, 0.07, { type: 'triangle' });
      noise(sc, 0.18, 0.45, 0.08, { type: 'bandpass', f: 400, to: 3000, q: 0.8, shape: 'swell' });
      break;
  }
}

/** 陣取りで塗ったとき（続けて塗るほど高くなる） */
export function paint(n: number): void {
  const sc = scene();
  if (!sc) return;
  const scale = [0, 2, 4, 7, 9];
  const m = 72 + 12 * Math.floor((n % 15) / 5) + scale[n % 5];
  tone(sc, hz(m), 0, 0.12, 0.07, { type: 'triangle', wet: true });
}

/** フェスに参加したとき（短いファンファーレ） */
export function joinFanfare(): void {
  const sc = scene();
  if (!sc) return;
  [60, 64, 67].forEach((m, i) => brass(sc, m, i * 0.1, 0.12, 0.09));
  [60, 64, 67, 72].forEach((m) => brass(sc, m, 0.32, 0.6, 0.07));
  sparkle(sc, 0.32, 8, 0.5, 0.03);
}

// ---- ガチャ ----

/** レア度ごとの音の高さと和音（半音、MIDI） */
const CHORD: Record<Rarity, number[]> = {
  BASE: [72],
  N: [72],
  R: [72, 76, 79],
  SR: [74, 78, 81, 86],
  SSR: [76, 80, 83, 87],
  UR: [65, 69, 72, 77, 81],
  LEGEND: [62, 65, 69, 74, 78],
};
const STAR_N: Record<Rarity, number> = { BASE: 0, N: 1, R: 2, SR: 3, SSR: 4, UR: 5, LEGEND: 6 };

// ---- 音のタイミング（ラボで調節できる。2026-12-01、ユーザーの希望。彗星の値はユーザーがラボで決めた） ----
// 秒。comet・fes・season は演出のはじまりから、reveal は演出の時間からのずらし（マイナスで早く）。
// ラボで変えた値はこの端末の localStorage（LAB_CUES）に入り、アプリのガチャや演出でもそのまま使われる。

export const CUE_GROUPS = {
  comet: {
    name: '彗星の動画',
    note: '動画が流れはじめてから（秒）。全体のずらし＋それぞれの時刻',
    cues: {
      delay: ['全体のずらし', 0, 0, 2],
      star: ['四芒星のきらっ', 0, 0, 2],
      approach: ['近づく風が始まる', 1.66, 0, 4],
      pass: ['通り過ぎる（ゴーッ・ドン）', 3.24, 0.5, 5],
      away: ['遠ざかる風', 4.08, 1, 6],
      glint: ['八芒星のきらきら・遠くのドン', 5.19, 2, 7],
    },
  },
  reveal: {
    name: '出た後の演出',
    note: '演出の動きからのずらし（秒。マイナスで早く）',
    cues: {
      zoom: ['シュッ（ズーム）', 0, -0.5, 0.5],
      halo: ['後光の和音', 0, -0.5, 0.5],
      sparks: ['粒・筋のきらきら', 0, -0.5, 0.5],
      chord: ['色が付く和音・ドン', 0, -0.5, 0.5],
      name: ['名前のすっ', 0, -0.5, 0.5],
      stars: ['星の音', 0, -0.5, 0.5],
      fin: ['NEW・かぶり', 0, -0.5, 0.5],
    },
  },
  fes: {
    name: 'フェスのお知らせ',
    note: 'お知らせのはじまりから（秒）',
    cues: {
      panels: ['左右から風', 0, 0, 1.5],
      impact: ['ぶつかる（ドン・シャーン）', 0.62, 0, 2],
      names: ['陣営の名前のシュッ', 0.75, 0, 2],
      charge: ['ためる', 1.45, 0, 3],
      stamp: ['「期末フェス」のドン', 1.96, 0, 4],
      fanfare: ['ファンファーレ', 2.05, 0, 4],
      confetti: ['紙吹雪', 1.8, 0, 4],
    },
  },
  season: {
    name: 'シーズンのはじまり',
    note: '演出のはじまりから（秒）',
    cues: {
      line: ['光の線', 0.15, 0, 2],
      glitch: ['ザザッ（組み上がる）', 0.75, 0, 3],
      hit: ['そろったドン', 1.45, 0, 4],
      shimmer: ['光が通る・灰', 2.2, 0, 5],
    },
  },
} as const satisfies Record<string, { name: string; note: string; cues: Record<string, readonly [string, number, number, number]> }>;

export type CueGroup = keyof typeof CUE_GROUPS;
export const LAB_CUES = 'gumiben-lab:sfx-cues';

/** ラボで変えた値 */
export function cueOverrides(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(LAB_CUES) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

/** タイミング（秒） */
export function cue<G extends CueGroup>(g: G, k: keyof (typeof CUE_GROUPS)[G]['cues']): number {
  const v = cueOverrides()[`${g}.${String(k)}`];
  const def = (CUE_GROUPS[g].cues as Record<string, readonly [string, number, number, number]>)[k as string][1];
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

/** 動画（彗星）に合わせた音。動画が流れはじめたときに呼ぶ（public/gacha/star*.mp4、30fps・6.4秒）。
 *  四芒星 → 動きだす → カメラのそばを通り過ぎる → 地球へ消えるときの八芒星。時刻は CUE_GROUPS.comet */
export function comet(r: Rarity, delay = cue('comet', 'delay')): Scene | null {
  const sc = scene(delay);
  if (!sc) return null;
  const s = STAR_N[r];
  const root = CHORD[r][0];
  const star = cue('comet', 'star');
  const ap = cue('comet', 'approach');
  const pass = cue('comet', 'pass');
  const away = cue('comet', 'away');
  const glint = cue('comet', 'glint');
  const len = Math.max(0.3, pass - ap);
  // 四芒星：きらっと回る
  bell(sc, hz(root + 12), star, 1.2, 0.07);
  sparkle(sc, star, 6, 0.5, 0.025, 3000, 7000);
  // 近づいてくる：低いうなりと風が、だんだん大きく高く（通り過ぎるところでいちばん大きく）
  noise(sc, ap, len + 0.08, 0.22, { type: 'bandpass', f: 140, to: 1600, q: 0.9, shape: 'swell' });
  tone(sc, 42, ap, len + 0.2, 0.16, { to: 70, a: Math.max(0.1, len - 0.4) });
  if (s >= 5) pad(sc, CHORD[r].map((m) => m - 12), ap + 0.2, len + 0.2, 0.08, Math.max(0.2, len - 0.4));
  // 通り過ぎる：ゴーッと右へ抜けて、低くなる
  noise(sc, pass, 1.6, 0.55, { type: 'bandpass', f: 2200, to: 260, q: 0.8, a: 0.03, pan: 0, panTo: 0.85 });
  boom(sc, pass + 0.04, 0.2 + s * 0.02, 0.8);
  noise(sc, pass + 0.03, 0.4, 0.14, { type: 'highpass', f: 4000, to: 1500, wet: true, pan: 0.5 });
  tone(sc, 160, pass + 0.03, 1.3, 0.12, { to: 50, type: 'triangle' });
  // 地球へ向かう：遠くなっていく風
  noise(sc, away, 1.4, 0.1, { type: 'lowpass', f: 900, to: 200 });
  // 八芒星：きらきら → 遠くでドン
  bell(sc, hz(root + 24), glint, 1.4, 0.06);
  sparkle(sc, glint - 0.02, 8 + s * 2, 0.8, 0.03, 3500, 8000);
  boom(sc, glint + 0.03, 0.12 + s * 0.02, 1.2);
  return sc;
}

/** 出た後の演出の音（reveal.ts の時間に合わせる。ms）。ずらしは CUE_GROUPS.reveal */
export function reveal(r: Rarity, t: { zoom: number; show: number; haloT: number; sparkT: number; shardT: number; name: number; star0: number; step: number; end: number }, dupe: boolean): Scene | null {
  const sc = scene();
  if (!sc) return null;
  const s = STAR_N[r];
  const ch = CHORD[r];
  const sec = (ms: number) => Math.max(0, ms / 1000);
  const o = (k: keyof (typeof CUE_GROUPS)['reveal']['cues']) => cue('reveal', k);
  // シルエットが大きいところから小さくなる：シュッ
  const z = o('zoom');
  noise(sc, Math.max(0, z), sec(t.zoom), 0.14, { type: 'bandpass', f: 3200, to: 350, q: 1.1, a: 0.02 });
  tone(sc, 90, Math.max(0, sec(t.zoom) - 0.05 + z), 0.25, 0.1, { to: 55 });
  // 後光：ふわっと和音がふくらむ
  pad(sc, ch.map((m) => m - 12), sec(t.haloT) + Math.max(-sec(t.haloT), o('halo')), sec(t.show - t.haloT) + 0.6, 0.05 + s * 0.012, 0.35);
  // 小さな粒・光の筋
  sparkle(sc, Math.max(0, sec(t.sparkT) + o('sparks')), 3 + s, 0.25, 0.025);
  noise(sc, Math.max(0, sec(t.shardT) + o('sparks')), 0.5, 0.05 + s * 0.01, { type: 'highpass', f: 6000, to: 3000, wet: true });
  // シルエットが消えてアイテムが見える：レア度の和音
  const at = Math.max(0, sec(t.show) + o('chord'));
  ch.forEach((m, i) => bell(sc, hz(m), at + i * (s >= 5 ? 0.025 : 0.015), s >= 5 ? 2.4 : 1.4, (0.11 - i * 0.012) * (s >= 3 ? 1 : 0.8), (i % 2 ? 1 : -1) * 0.25));
  if (s >= 4) crash(sc, at, 0.05 + (s - 4) * 0.04);
  if (s >= 5) {
    boom(sc, at, 0.25 + (s - 5) * 0.08);
    brass(sc, ch[0] - 12, at, 1.0, 0.06);
    brass(sc, ch[2] - 12, at + 0.02, 1.0, 0.05);
    sparkle(sc, at + 0.1, 16 + (s - 5) * 10, 1.2, 0.03, 3000, 9000);
  }
  if (s === 6) pad(sc, [50, 57, 62, 66, 69], at, 3.2, 0.09, 0.15);
  // 名前：すっと上がる
  noise(sc, Math.max(0, sec(t.name) + o('name')), 0.35, 0.04, { type: 'bandpass', f: 1200, to: 4500, q: 1.5, shape: 'swell' });
  // 星：1つずつ高くなる
  const scale = [0, 2, 4, 7, 9, 12, 14];
  for (let i = 0; i < s; i++)
    pluck(sc, hz(ch[0] + scale[i]), Math.max(0, sec(t.star0 + t.step * i) + 0.24 + o('stars')), 0.09 + (i === s - 1 && s >= 5 ? 0.04 : 0), (i / Math.max(1, s - 1) - 0.5) * 0.6);
  // NEW・かぶり
  const fin = Math.max(0, sec(t.end) + o('fin'));
  if (dupe) tone(sc, hz(79), fin - 0.2, 0.25, 0.05, { type: 'triangle', wet: true });
  else {
    bell(sc, hz(84), Math.max(0, fin - 0.22), 0.6, 0.05);
    bell(sc, hz(91), Math.max(0, fin - 0.12), 0.8, 0.04);
  }
  return sc;
}

/** 飛ばしたとき：すぐ見せる音（和音だけ） */
export function revealSkip(r: Rarity): void {
  const sc = scene();
  if (!sc) return;
  const s = STAR_N[r];
  CHORD[r].forEach((m, i) => bell(sc, hz(m), i * 0.012, 1.0, 0.08 - i * 0.008));
  if (s >= 5) sparkle(sc, 0.05, 10, 0.6, 0.03);
}

/** 10連のまとめ：マスが出るたびにぽん、最後にいちばん高い星の和音 */
export function summary(rarities: Rarity[], best: Rarity): void {
  const sc = scene();
  if (!sc) return;
  rarities.forEach((r, i) => tone(sc, hz(72 + STAR_N[r] * 2 + (i % 5)), 0.08 * i + 0.1, 0.12, 0.06 + STAR_N[r] * 0.01, { type: 'triangle', wet: true, pan: ((i % 5) - 2) * 0.25 }));
  const at = 0.08 * rarities.length + 0.25;
  CHORD[best].forEach((m, i) => bell(sc, hz(m), at + i * 0.02, 1.4, 0.07 - i * 0.008));
}

// ---- 全画面の演出 ----

/** フェスのお知らせ（style.css の「フェスの全画面のお知らせ」の時間に合わせる。時刻は CUE_GROUPS.fes） */
export function fesIntro(): Scene | null {
  const sc = scene();
  if (!sc) return null;
  const c = (k: keyof (typeof CUE_GROUPS)['fes']['cues']) => cue('fes', k);
  // 左右から2色が飛んでくる（ぶつかるところでいちばん大きく）
  const p0 = c('panels');
  const plen = Math.max(0.2, c('impact') - p0);
  noise(sc, p0, plen, 0.2, { type: 'bandpass', f: 500, to: 3500, q: 0.9, shape: 'swell', pan: -0.8, panTo: -0.1 });
  noise(sc, p0 + 0.04, Math.max(0.2, plen - 0.04), 0.2, { type: 'bandpass', f: 450, to: 3200, q: 0.9, shape: 'swell', pan: 0.8, panTo: 0.1 });
  // ぶつかる（ドン・シャーン・キーン）
  const hit = c('impact');
  boom(sc, hit, 0.45, 1.1);
  crash(sc, hit, 0.14, 1.6);
  bell(sc, hz(88), hit + 0.01, 1.2, 0.06);
  tone(sc, hz(76), hit, 0.5, 0.06, { type: 'square', to: hz(64) });
  // 陣営の名前：シュッ（左・右）
  const nm = c('names');
  noise(sc, nm, 0.22, 0.08, { type: 'highpass', f: 2500, to: 6000, pan: -0.6, a: 0.02 });
  noise(sc, nm + 0.1, 0.22, 0.08, { type: 'highpass', f: 2500, to: 6000, pan: 0.6, a: 0.02 });
  // 色が下がる・ためる
  const ch = c('charge');
  noise(sc, ch, 0.55, 0.1, { type: 'bandpass', f: 300, to: 2500, q: 1.2, shape: 'swell' });
  tone(sc, 60, ch, 0.6, 0.1, { to: 110, a: 0.5 });
  // 「期末フェス」がはんこのように押される（ドン！）
  const st = c('stamp');
  boom(sc, st, 0.5, 0.9);
  noise(sc, st, 0.08, 0.2, { type: 'lowpass', f: 3000, to: 500 });
  // 「開催決定‼️」とファンファーレ
  const ff = c('fanfare');
  [67, 72, 76].forEach((m, i) => brass(sc, m, ff + i * 0.11, 0.1, 0.1, (i - 1) * 0.3));
  [60, 67, 72, 76, 79].forEach((m) => brass(sc, m, ff + 0.35, 1.1, 0.07));
  boom(sc, ff + 0.35, 0.2, 0.7);
  crash(sc, ff + 0.35, 0.08, 1.8);
  // 紙吹雪：ぽんぽん
  const cf = c('confetti');
  for (let i = 0; i < 14; i++) tone(sc, rnd(900, 2200), cf + rnd(0, 1.8), 0.06, 0.03, { type: 'triangle', to: rnd(1500, 3000), pan: rnd(-0.9, 0.9), wet: true });
  sparkle(sc, cf + 0.6, 14, 1.4, 0.025);
  return sc;
}

/** フェスの結果発表（src/pages/fes-result.ts と同じ時刻）。win：優勝した陣営がある */
export function fesResult(win: boolean): Scene | null {
  const sc = scene();
  if (!sc) return null;
  // 「結果発表」ドン
  boom(sc, 0.3, 0.45, 1.1);
  crash(sc, 0.3, 0.1, 1.4);
  // ドラムロール（部門のあいだ）
  for (let t = 0.9; t < 5.1; t += 0.055) noise(sc, t, 0.04, 0.025 + (t / 5.1) * 0.03, { type: 'bandpass', f: 1800, q: 1.5, pan: rnd(-0.3, 0.3) });
  // 部門ごとに：棒が伸びて、勝ったほうでキン
  [1.5, 2.7, 3.9].forEach((t, i) => {
    noise(sc, t, 0.5, 0.06, { type: 'bandpass', f: 600, to: 3000, q: 1, shape: 'swell' });
    bell(sc, hz(76 + i * 2), t + 0.55, 1.0, 0.06);
    boom(sc, t + 0.55, 0.18, 0.5);
  });
  // 優勝
  const w = 5.2;
  boom(sc, w, 0.55, 1.4);
  crash(sc, w, 0.12, 2.2);
  if (win) {
    [67, 72, 76].forEach((m, i) => brass(sc, m, w + i * 0.11, 0.1, 0.1, (i - 1) * 0.3));
    [60, 67, 72, 76, 79].forEach((m) => brass(sc, m, w + 0.35, 1.3, 0.07));
    for (let i = 0; i < 14; i++) tone(sc, rnd(900, 2200), w + 0.4 + rnd(0, 1.8), 0.06, 0.03, { type: 'triangle', to: rnd(1500, 3000), pan: rnd(-0.9, 0.9), wet: true });
    sparkle(sc, w + 0.8, 14, 1.4, 0.025);
  } else {
    [60, 64, 67].forEach((m) => bell(sc, hz(m), w + 0.1, 2, 0.05));
  }
  return sc;
}

/** ★6「世界で1人だけのタグ」のお知らせ（style.css の .one-intro の時間に合わせる。2026-12-07） */
export function oneIntro(): Scene | null {
  const sc = scene();
  if (!sc) return null;
  // 低いうなりと、光の線
  pad(sc, [36, 43, 48], 0, 6.5, 0.06, 1.2);
  noise(sc, 0.25, 0.9, 0.07, { type: 'bandpass', f: 700, to: 5000, q: 3, shape: 'swell', pan: -0.6, panTo: 0.6 });
  // 「★6」がドンと押される
  const hit = 1.15;
  boom(sc, hit, 0.5, 1.4);
  crash(sc, hit, 0.1, 2.0);
  CHORD.LEGEND.forEach((m, i) => bell(sc, hz(m), hit + 0.02 + i * 0.015, 2.2, 0.07 - i * 0.008));
  // 「世界で、1人だけ。」：すーっと
  noise(sc, 2.0, 0.9, 0.04, { type: 'highpass', f: 4000, to: 9000, wet: true, pan: 0.4, panTo: -0.4 });
  // タグが1つずつ光る（だんだん高く）
  [72, 74, 76, 79, 81, 84].forEach((m, i) => {
    const t = 3.0 + i * 0.22;
    bell(sc, hz(m), t, 0.9, 0.05);
    tone(sc, hz(m + 12), t, 0.08, 0.02, { type: 'triangle', wet: true, pan: (i % 2 ? 1 : -1) * 0.5 });
  });
  // 説明が出るところで和音
  const fin = 4.6;
  [60, 67, 72, 76, 79].forEach((m, i) => bell(sc, hz(m), fin + i * 0.03, 2.4, 0.045));
  sparkle(sc, fin, 12, 1.8, 0.02, 2500, 7000);
  return sc;
}

/** シーズンのはじまり（暗い中で光の線 → 文字が組み上がる → しばらく止まる。時刻は CUE_GROUPS.season） */
export function seasonIntro(): Scene | null {
  const sc = scene();
  if (!sc) return null;
  const c = (k: keyof (typeof CUE_GROUPS)['season']['cues']) => cue('season', k);
  // 低いうなり
  pad(sc, [38, 45, 50], 0, 5.2, 0.07, 1.2);
  // 光の線：すーっと
  noise(sc, c('line'), 1.0, 0.07, { type: 'bandpass', f: 800, to: 5000, q: 3, shape: 'swell', pan: -0.6, panTo: 0.6 });
  // 帯がずれて組み上がる：ザザッ（ノイズの切れはし）
  const g = c('glitch');
  for (let i = 0; i < 9; i++) noise(sc, g + i * 0.06 + rnd(0, 0.04), 0.04, 0.06, { type: 'bandpass', f: rnd(1500, 6000), q: 4, pan: rnd(-0.7, 0.7) });
  // そろったところでドン
  const h = c('hit');
  boom(sc, h, 0.3, 1.4);
  bell(sc, hz(62), h + 0.01, 2.5, 0.06);
  bell(sc, hz(69), h + 0.05, 2.5, 0.05);
  // 光が文字を通る・灰
  const sh = c('shimmer');
  noise(sc, sh, 0.8, 0.05, { type: 'highpass', f: 5000, to: 9000, wet: true, pan: -0.5, panTo: 0.5 });
  sparkle(sc, sh + 0.4, 10, 2.4, 0.018, 2500, 6000);
  return sc;
}

/** ランクの結果発表（src/pages/rank.ts の playRankReveal。0.8 順位・1.4 前のアイコン・2.4 変わる。2026-12-15） */
export function rankResult(kind: 'up' | 'stay' | 'down' | 'absent' | 'eph'): Scene | null {
  const sc = scene();
  if (!sc) return null;
  pad(sc, [41, 48, 53], 0, 4.2, 0.05, 1.0);
  bell(sc, hz(72), 0.8, 0.8, 0.04);
  // ためるドラムロール
  for (let t = 1.4; t < 2.4; t += 0.05) noise(sc, t, 0.035, 0.02 + (t - 1.4) * 0.04, { type: 'bandpass', f: 1800, q: 1.5, pan: rnd(-0.3, 0.3) });
  const h = 2.4;
  if (kind === 'up' || kind === 'eph') {
    boom(sc, h, 0.5, 1.3);
    crash(sc, h, 0.1, 1.8);
    const chord = kind === 'eph' ? [62, 65, 69, 74, 78] : [67, 71, 74, 79];
    chord.forEach((m, i) => bell(sc, hz(m), h + 0.02 + i * 0.02, 2.2, 0.06 - i * 0.006));
    if (kind === 'up') [67, 72, 76].forEach((m, i) => brass(sc, m, h + 0.35 + i * 0.1, 0.12, 0.08));
    sparkle(sc, h + 0.2, 12, 1.4, 0.025);
  } else if (kind === 'down' || kind === 'absent') {
    boom(sc, h, 0.25, 1.0);
    [62, 65, 69].forEach((m, i) => bell(sc, hz(m), h + i * 0.12, 1.6, 0.045));
  } else {
    boom(sc, h, 0.3, 1.0);
    [72, 76, 79].forEach((m) => bell(sc, hz(m), h + 0.02, 1.8, 0.05));
  }
  return sc;
}

// ---- 準備（最初のタップ）と、ボタンの音 ----

/** 起動したときに1回呼ぶ */
export function installSfx(): void {
  // 最初に触ったときに音を準備する（iPhone は pointerup / touchend / click のときだけ）
  const unlock = () => {
    if (audioCtx()?.state !== 'running') unlockAudio();
    // 録った音を準備しておく（押した瞬間に鳴るように）
    if (audioCtx()) decodeSamples();
  };
  preloadSamples();
  for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(ev, unlock, { capture: true, passive: true });
  // ボタンの音（計測中の画面・ガチャ・全画面の演出の中は鳴らさない。data-sfx で変えられる）
  document.addEventListener(
    'click',
    (e) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>('button, [role="button"], summary, input[type="checkbox"], select');
      if (!el || (el as HTMLButtonElement).disabled) return;
      if (el.closest('#run, #reveal, .fes-intro, .season-intro, [data-sfx="none"]')) return;
      // 下のメニューを指で押したときは、丸（src/ui/navpill.ts）がタブを開くときに鳴らす（2回鳴らない）
      if (e.isTrusted && (e as MouseEvent).detail > 0 && el.closest('nav.has-pill')) return;
      const kind = (el.dataset.sfx as UiSound | undefined) ?? (el.closest('nav') ? 'tab' : el.matches('input[type="checkbox"]') ? 'toggle' : 'tap');
      ui(kind);
    },
    true,
  );
}
