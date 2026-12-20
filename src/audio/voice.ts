/**
 * Spoken lines: the story's main characters speak their comm lines aloud, recorded over a worn-out channel
 * (tools/audio/make_voices.py makes them into public/voice/, listed in its manifest by speaker and exact words).
 *
 * Every frame the game says who is on the channel and the line on it. When that line has a recording, it plays
 * through the effects' volume (and their mute) and the music dips under it; it stops the moment the line moves
 * on. A line whose words changed after it was recorded is no longer listed, so it falls back to the babble
 * rather than saying the wrong thing.
 */
import { music } from './music';
import { sound } from './sound';

/** Each recorded line's file under public/voice/, by `voiceKey`. */
type Manifest = Record<string, string>;

/** Where the recordings are (asked for when needed: the game's tools load this module outside the browser). */
const base = (): string => `${import.meta.env.BASE_URL}voice/`;
/** A recording that cannot start within this long of its line coming up is skipped: the player has read on. */
const LATE = 1.2;
/** The recordings' level into the effects' volume (they are made peaking near full scale). */
const LEVEL = 0.9;
/** Decoded recordings kept for replays (a second of one is about 200 kB decoded: the oldest go). */
const KEEP = 12;

let manifest: Manifest | null = null;
let asked = false;
const takes = new Map<string, Promise<AudioBuffer | null>>();
/** The line on the channel ('' when it is closed), when it came up (ms), and whether its recording was looked for. */
let key = '';
let since = 0;
let tried = false;
/** The line whose recording is on its way (fetched, decoding): its portrait already keeps the babble quiet. */
let pending = '';
let now: { key: string; text: string; src: AudioBufferSourceNode; g: GainNode; meter: AnalyserNode } | null = null;
const wave = new Float32Array(512);

/** How a line is listed in the manifest: its speaker's contact id and its words, exactly as the comm shows them. */
export function voiceKey(who: string, text: string): string {
  return `${who}|${text}`;
}

function ask(): void {
  if (asked) return;
  asked = true;
  fetch(`${base()}manifest.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .then((m: Manifest) => { manifest = m; }, () => { manifest = {}; });
}

function take(file: string, ac: BaseAudioContext): Promise<AudioBuffer | null> {
  let p = takes.get(file);
  if (!p) {
    p = fetch(base() + file).then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)).catch(() => null);
    takes.set(file, p);
    if (takes.size > KEEP) takes.delete(takes.keys().next().value!);
  }
  return p;
}

function stop(): void {
  const n = now, ac = sound.context;
  if (!n) return;
  now = null;
  if (ac) {
    n.g.gain.setTargetAtTime(0, ac.currentTime, 0.015);
    n.src.stop(ac.currentTime + 0.08);
  }
  music.underVoice(false);
}

function play(buf: AudioBuffer, k: string, text: string, ac: AudioContext, out: AudioNode): void {
  const src = ac.createBufferSource(), g = ac.createGain(), meter = ac.createAnalyser();
  src.buffer = buf;
  g.gain.value = LEVEL;
  meter.fftSize = wave.length;
  // (The meter passes the sound through: one that hangs off the graph is not run by every browser.)
  src.connect(g).connect(meter).connect(out);
  src.onended = () => {
    meter.disconnect();
    if (now?.src === src) { now = null; music.underVoice(false); }
  };
  src.start();
  now = { key: k, text, src, g, meter };
  music.underVoice(true);
}

/** Call every frame with who is on the comm channel and the line they are saying ('' when it is closed). */
export function followVoice(who: string, text: string): void {
  ask();
  const k = who && text ? voiceKey(who, text) : '';
  if (k !== key) {
    stop();
    key = k;
    since = performance.now();
    tried = false;
    pending = '';
  }
  // Effects switched off or turned right down mid-line: the voice goes, and the music's dip with it.
  if (now && (sound.muted || sound.level <= 0)) stop();
  // (Until the manifest has arrived, a line keeps waiting, up to LATE.)
  if (!k || tried || !manifest) return;
  tried = true;
  const file = manifest[k], ac = sound.context, out = sound.speech;
  // (Effects switched off or turned right down: no voice, and no dip in the music for one.)
  if (!file || !ac || !out || sound.muted || sound.level <= 0) return;
  pending = text;
  void take(file, ac).then((buf) => {
    if (key !== k) return;
    pending = '';
    if (buf && !now && performance.now() - since < LATE * 1000) play(buf, k, text, ac, out);
  });
}

/** Silence the comm at once and forget its line (leaving the game for the title: the frame's voice hook stops running). */
export function stopVoice(): void {
  stop();
  key = '';
  tried = false;
  pending = '';
}

/** Debug (window.razz.voice()): the line being spoken aloud ('' when none), and how loud it is right now. */
export function voiceNow(): { line: string; level: number } {
  return { line: now?.key ?? '', level: now ? voiceMouth(now.text) : 0 };
}

/**
 * How open the speaker's mouth is (0..1) while the recording of `text` plays, from how loud it is right now;
 * 0 while its recording is still on its way; -1 when that line is not being spoken aloud (the portrait then
 * lip-syncs to the typing, with the babble).
 */
export function voiceMouth(text: string): number {
  if (!now) return text && text === pending && performance.now() - since < LATE * 1000 ? 0 : -1;
  if (!text || now.text !== text) return -1;
  now.meter.getFloatTimeDomainData(wave);
  let s = 0;
  for (let i = 0; i < wave.length; i++) s += wave[i] * wave[i];
  return Math.min(1, Math.sqrt(s / wave.length) * 6);
}
