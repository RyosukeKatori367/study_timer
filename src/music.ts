// ロビーの音楽（BGM。2026-12-02、ユーザーの希望。フォートナイトのミュージックパックのように選べる）。
// - 曲は public/music/ に mp3 を置いて、public/music/music.json に足す（コードを直さなくても増やせる）
// - 最初から全部選べる（ユーザーの指定）。ロッカーの「BGM」で選ぶ（src/pages/music.ts）
// - 計測中の画面以外ずっと流す（ユーザーの指定）。アプリを閉じたら止める。ガチャやフェスの演出の最中は小さくする
// - iPhone は画面に触るまで流せないので、最初のタップで始める。ほかのアプリの音楽を止めないように、
//   音の種類を「ambient」にする（マナーモードでは鳴らない）
// - 曲は丸ごと読んでから流す（Service Worker が端末に保存して、オフラインでも流れる）

import { audioCtx } from './audio';
import { listMine, mineBlob } from './mymusic';
import { settings } from './store';

export interface Track {
  id: string;
  name: string;
  /** public/music/ の中のファイル名 */
  file: string;
  /** 作った人など（任意） */
  artist?: string;
  /** ジャケットの色（任意） */
  color?: string;
  /** 自分の曲（この端末の中だけ。src/mymusic.ts） */
  mine?: boolean;
}

/** settings.bgm の値：'auto' は一覧のいちばん上の曲、'none' は流さない */
export const BGM_AUTO = 'auto';
export const BGM_NONE = 'none';

const base = (): string => `${import.meta.env.BASE_URL}music/`;

let tracks: Track[] | null = null;
let loading: Promise<Track[]> | null = null;
let mine: Track[] | null = null;

/** 自分の曲を読み直す（足した・消した・名前を変えたあと） */
export async function reloadMine(): Promise<Track[]> {
  mine = (await listMine()).map((m) => ({ id: m.id, name: m.name, file: '', mine: true }));
  return mine;
}

export const cachedMine = (): Track[] => mine ?? [];

/** 曲の一覧（public/music/music.json と自分の曲） */
export async function loadTracks(): Promise<Track[]> {
  if (!mine) await reloadMine();
  return loadShared();
}

function loadShared(): Promise<Track[]> {
  if (tracks) return Promise.resolve(tracks);
  loading ??= fetch(`${base()}music.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : []))
    .then((list: unknown) => {
      tracks = Array.isArray(list)
        ? (list as Track[]).filter((t) => t && typeof t.id === 'string' && typeof t.file === 'string' && typeof t.name === 'string')
        : [];
      return tracks;
    })
    .catch(() => {
      loading = null;
      return [];
    });
  return loading;
}

/** みんなの曲（public/music） */
export const cachedTracks = (): Track[] => tracks ?? [];

/** 今選んでいる曲（なし・まだ一覧を読んでいないときは undefined） */
export function currentTrack(): Track | undefined {
  const list = [...cachedTracks(), ...cachedMine()];
  const id = settings.bgm || BGM_AUTO;
  if (id === BGM_NONE) return undefined;
  if (id === BGM_AUTO) return list[0];
  return list.find((t) => t.id === id) ?? list[0];
}

// ---- 流す ----

let audio: HTMLAudioElement | null = null;
let gain: GainNode | null = null;
let playingId: string | null = null;
const blobs = new Map<string, string>();
let fetching: string | null = null;

function ensureNodes(): boolean {
  const ctx = audioCtx();
  if (!ctx || ctx.state !== 'running') return false;
  if (audio && gain && gain.context === ctx) return true;
  audio = new Audio();
  audio.loop = true;
  audio.preload = 'auto';
  audio.setAttribute('playsinline', '');
  gain = ctx.createGain();
  gain.gain.value = 0;
  try {
    ctx.createMediaElementSource(audio).connect(gain);
  } catch {
    return false;
  }
  gain.connect(ctx.destination);
  return true;
}

/** 演出の最中など、小さくするとき */
function ducked(): boolean {
  return !!document.querySelector('#reveal, #gacha, .fes-intro:not(.wait), .season-intro');
}

function shouldPlay(): boolean {
  return document.visibilityState === 'visible' && !!document.getElementById('run')?.hidden && !!currentTrack();
}

function targetVolume(): number {
  const v = Math.max(0, Math.min(1, settings.bgmVol ?? 0.5));
  return ducked() ? v * 0.15 : v;
}

function fadeTo(v: number, sec = 0.6): void {
  if (!gain) return;
  const ctx = gain.context;
  const now = ctx.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(v, now + sec);
}

async function load(t: Track): Promise<string | null> {
  const hit = blobs.get(t.id);
  if (hit) return hit;
  if (fetching === t.id) return null;
  fetching = t.id;
  try {
    let blob: Blob | null;
    if (t.mine) blob = await mineBlob(t.id);
    else {
      const res = await fetch(`${base()}${encodeURIComponent(t.file)}`);
      if (!res.ok) throw new Error(String(res.status));
      blob = await res.blob();
    }
    if (!blob) throw new Error('なし');
    const url = URL.createObjectURL(blob);
    blobs.set(t.id, url);
    return url;
  } catch (e) {
    console.warn('曲を読めませんでした', t.file, e);
    return null;
  } finally {
    fetching = null;
  }
}

let chain: Promise<void> = Promise.resolve();

/** 今の状態に合わせて、流す・止める・音量を変える（何度呼んでもよい。順番に1つずつ） */
export function syncMusic(): Promise<void> {
  chain = chain.then(doSync).catch((e) => console.warn(e));
  return chain;
}

async function doSync(): Promise<void> {
  if (!tracks || !mine) await loadTracks();
  const want = shouldPlay() ? currentTrack() : undefined;
  if (!want) {
    if (audio && !audio.paused) {
      fadeTo(0, 0.4);
      const a = audio;
      window.setTimeout(() => {
        if (!(shouldPlay() && currentTrack())) a.pause();
      }, 450);
    }
    return;
  }
  if (!ensureNodes()) return;
  if (playingId !== want.id) {
    const url = await load(want);
    if (!url || currentTrack()?.id !== want.id) return;
    fadeTo(0, 0.25);
    await new Promise((r) => window.setTimeout(r, 260));
    audio!.src = url;
    playingId = want.id;
    audio!.currentTime = 0;
  }
  if (audio!.paused) {
    try {
      await audio!.play();
    } catch (e) {
      console.warn('BGM を流せませんでした', e);
      return;
    }
  }
  fadeTo(targetVolume());
}

/** 消した曲の読んだものを捨てる */
export function forgetTrack(id: string): void {
  const u = blobs.get(id);
  if (u) URL.revokeObjectURL(u);
  blobs.delete(id);
  if (playingId === id) {
    audio?.pause();
    playingId = null;
  }
}

/** 起動したときに1回呼ぶ */
export function installMusic(): void {
  // ほかのアプリの音楽を止めない・マナーモードでは鳴らさない（iOS 16.4〜）
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (nav.audioSession) {
    try {
      nav.audioSession.type = 'ambient';
    } catch {
      /* 使えなければそのまま */
    }
  }
  void loadTracks();
  const sync = () => void syncMusic();
  // 最初に触ったとき（音の準備ができたあと）
  for (const ev of ['pointerup', 'touchend', 'click']) document.addEventListener(ev, () => window.setTimeout(sync, 60), { passive: true });
  document.addEventListener('visibilitychange', sync);
  // 計測の画面が出た・消えた、演出が出た・消えた
  const run = document.getElementById('run');
  if (run) new MutationObserver(sync).observe(run, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(sync).observe(document.body, { childList: true });
}
