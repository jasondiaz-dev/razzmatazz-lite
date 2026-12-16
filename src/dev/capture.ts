import type { CameraRig } from '../game/cameraRig';
import type { World } from '../game/world';

const FRAME_MS = 1000 / 30;
const realNow = performance.now.bind(performance);
const realRequest = window.requestAnimationFrame.bind(window);
const realCancel = window.cancelAnimationFrame.bind(window);
const dateOrigin = Date.now() - realNow();
let locked = true, clockStart = realNow(), realStart = clockStart, frames = 0;
const now = (): number => clockStart + (locked ? frames * FRAME_MS : realNow() - realStart);

performance.now = now;
Date.now = () => Math.floor(dateOrigin + now());

const pending = new Map<number, FrameRequestCallback>();
let nextId = 0, realFrame: number | undefined;

function runFrame(timestamp: number): void {
  // New requests wait until the next frame. A callback can still cancel a later one in this frame.
  for (const id of [...pending.keys()]) {
    const callback = pending.get(id);
    pending.delete(id);
    callback?.(timestamp);
  }
}

function queueRealFrame(): void {
  if (locked || realFrame !== undefined || !pending.size) return;
  realFrame = realRequest((timestamp) => {
    realFrame = undefined;
    runFrame(clockStart + (timestamp - realStart));
  });
}

window.requestAnimationFrame = (callback) => {
  const id = ++nextId;
  pending.set(id, callback);
  queueRealFrame();
  return id;
};
window.cancelAnimationFrame = (id) => { pending.delete(id); };

function free(): void {
  if (!locked) return;
  clockStart = now();
  realStart = realNow();
  locked = false;
  queueRealFrame();
}

function lock(): void {
  if (locked) return;
  clockStart = now();
  frames = 0;
  locked = true;
  if (realFrame !== undefined) realCancel(realFrame);
  realFrame = undefined;
}

async function step(n = 1): Promise<void> {
  if (!locked) throw new Error('Call lock() before stepping.');
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Expected a non-negative frame count.');
  for (let i = 0; i < n; i++) {
    frames++;
    runFrame(now());
  }
}

// Keep the transport on the same clock as gameplay, even before a real audio gesture.
if (typeof AudioContext !== 'undefined') {
  const starts = new WeakMap<AudioContext, number>();
  for (const proto of [AudioContext.prototype, BaseAudioContext.prototype]) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'currentTime');
    if (!descriptor?.get) continue;
    const currentTime = descriptor.get;
    Object.defineProperty(proto, 'currentTime', {
      ...descriptor,
      get(this: BaseAudioContext): number {
        if (!(this instanceof AudioContext)) return currentTime.call(this);
        const seconds = now() / 1000;
        let start = starts.get(this);
        if (start === undefined) {
          start = currentTime.call(this) - seconds;
          starts.set(this, start);
        }
        return start + seconds;
      },
    });
  }
  AudioContext.prototype.getOutputTimestamp = function () {
    return { contextTime: this.currentTime, performanceTime: now() };
  };

  // Both music and effects connect here. Leave offline renders on their original destination.
  const destination = Object.getOwnPropertyDescriptor(AudioContext.prototype, 'destination')
    ?? Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination');
  const muted = new WeakMap<AudioContext, GainNode>();
  Object.defineProperty(AudioContext.prototype, 'destination', {
    ...destination,
    get(this: AudioContext): GainNode {
      let gain = muted.get(this);
      if (!gain) {
        gain = this.createGain();
        gain.gain.value = 0;
        gain.connect(destination!.get!.call(this));
        muted.set(this, gain);
      }
      return gain;
    },
  });
}

function key(code: string, down: boolean): void {
  const value = /^(Key[A-Z]|Digit[0-9])$/.test(code) ? code.slice(-1).toLowerCase() : code === 'Space' ? ' ' : code;
  window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: value, bubbles: true, cancelable: true }));
}

async function tap(code: string, frames = 2): Promise<void> {
  key(code, true);
  try { await step(frames); } finally { key(code, false); }
}

export function attach(world: () => World, rig: CameraRig, screen: HTMLCanvasElement, hud: HTMLCanvasElement, layer?: HTMLCanvasElement): void {
  const output = document.createElement('canvas');
  output.width = 1920;
  output.height = 1080;
  const ctx = output.getContext('2d', { alpha: false })!;
  ctx.imageSmoothingEnabled = false;

  async function grab(name: string): Promise<void> {
    ctx.drawImage(screen, 0, 0, output.width, output.height);
    // (The HUD's pixels over a finer scene: render/look.ts.)
    if (layer && layer.style.display !== 'none') ctx.drawImage(layer, 0, 0, output.width, output.height);
    ctx.drawImage(hud, 0, 0, output.width, output.height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      output.toBlob((png) => png ? resolve(png) : reject(new Error('PNG encoding failed.')), 'image/png');
    });
    const response = await fetch(`http://127.0.0.1:5237/${encodeURIComponent(name)}`, { method: 'POST', body: blob });
    if (!response.ok) throw new Error(`Upload failed for ${name} (HTTP ${response.status}).`);
  }

  async function record(prefix: string, frames: number, onFrame?: (i: number) => void | Promise<void>): Promise<void> {
    for (let i = 0; i < frames; i++) {
      await onFrame?.(i);
      await step();
      await grab(`${prefix}-${String(i).padStart(4, '0')}.png`);
    }
  }

  window.__cap = { get world() { return world(); }, rig, get locked() { return locked; }, step, grab, record, key, tap, free, lock };
}

declare global {
  interface Window {
    __cap?: {
      readonly world: World;
      readonly rig: CameraRig;
      readonly locked: boolean;
      step: typeof step;
      grab: (name: string) => Promise<void>;
      record: (prefix: string, frames: number, onFrame?: (i: number) => void | Promise<void>) => Promise<void>;
      key: typeof key;
      tap: typeof tap;
      free: typeof free;
      lock: typeof lock;
    };
  }
}
