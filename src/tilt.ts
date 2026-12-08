// 傾きセンサー。画面の向きをロックしていても、本体を横に倒したら横向きで表示するために使う。
// iPhone では、タップした瞬間に許可を求めないとセンサーが使えない。

import { nextTilt, type Tilt } from './orientation';
import { settings } from './store';

const HOLD_MS = 250; // この時間ずっと同じ向きなら切り替える（持ち上げたときのふらつき対策）

type Listener = (tilt: Tilt) => void;
type PermissionRequester = { requestPermission?: () => Promise<'granted' | 'denied'> };

let tilt: Tilt = 'portrait';
let listening = false;
let candidate: Tilt | null = null;
let since = 0;
const listeners = new Set<Listener>();

export const getTilt = (): Tilt => tilt;

export function onTiltChange(fn: Listener): void {
  listeners.add(fn);
}

function setTilt(next: Tilt): void {
  if (next === tilt) return;
  tilt = next;
  listeners.forEach((fn) => fn(tilt));
}

function handle(e: DeviceOrientationEvent): void {
  if (e.beta === null || e.gamma === null) return;
  const next = nextTilt(tilt, e.beta, e.gamma);
  if (next === tilt) {
    candidate = null;
    return;
  }
  const now = performance.now();
  if (candidate !== next) {
    candidate = next;
    since = now;
    return;
  }
  if (now - since < HOLD_MS) return;
  candidate = null;
  setTilt(next);
}

const requester = (): PermissionRequester | null =>
  'DeviceOrientationEvent' in window ? (DeviceOrientationEvent as unknown as PermissionRequester) : null;

/** センサーを使い始める。iPhone ではタップの中から呼ぶこと。使えなければ false。 */
export async function enableTilt(): Promise<boolean> {
  if (listening) return true;
  const api = requester();
  if (!api) return false;
  if (typeof api.requestPermission === 'function') {
    try {
      if ((await api.requestPermission()) !== 'granted') return false;
    } catch {
      return false;
    }
  }
  if (!listening) {
    window.addEventListener('deviceorientation', handle);
    listening = true;
  }
  return true;
}

export function disableTilt(): void {
  window.removeEventListener('deviceorientation', handle);
  listening = false;
  candidate = null;
  setTilt('portrait');
}

/**
 * 起動時に呼ぶ。設定がオンなら、センサーを使えるようにしておく。
 * iPhone は起動のたびに許可が要る（iOS の決まりで、アプリからは覚えておけない）。
 * 2026-12-08 から、許可を求めるのは計測を始めるときだけ（前は起動して最初にどこかを押したとき＝計測しない日も出ていた）。
 */
export function armTilt(): void {
  if (!settings.tilt) return;
  if (typeof requester()?.requestPermission !== 'function') return void enableTilt();
  // 計測画面の中を押したとき（start の直後に許可を出せなかったときの予備）
  const onTap = (e: Event) => {
    if (!settings.tilt || listening) return document.removeEventListener('click', onTap, true);
    if ((e.target as Element | null)?.closest?.('#run')) void enableTilt();
  };
  document.addEventListener('click', onTap, true);
}

/** 計測を始めるとき（start を押した流れの中で）に呼ぶ。iPhone ではここで許可を求める */
export function tiltOnStart(): void {
  if (settings.tilt && !listening) void enableTilt();
}
