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
const base = (): string => `${import.meta.env?.BASE_URL ?? '/'}voice/`;
/** A recording that cannot start within this long of its line coming up is skipped: the player has read on. */
const LATE = 1.2;
/** The recordings' level into the effects' volume (they are made peaking near full scale). */
const LEVEL = 0.9;
/** Decoded recordings kept for replays (a second of one is about 200 kB decoded: the oldest go). */
const KEEP = 16;

let manifest: Manifest | null = null;
let asked = false;
const takes = new Map<string, Promise<AudioBuffer | null>>();
/** The line on the channel: its manifest key, which saying of it this is (the story's serial: the same words said again are said anew), its words, when it came up (ms), and how its recording is getting on. */
type Line = { key: string; id: string; text: string; since: number; state: 'waiting' | 'loading' | 'playing' | 'done' | 'failed'; ended?: number };
let line: Line | null = null;
let now: { key: string; text: string; src: AudioBufferSourceNode; g: GainNode; meter: AnalyserNode; started: number; duration: number } | null = null;
const wave = new Float32Array(512);

/** The recording uses Razz's current look to pick the speaker id. */
export function voiceSpeaker(who: string, look: 'm' | 'f'): string {
  return who === 'razz' ? `razz-${look}` : who;
}

/** How a line is listed in the manifest: its voice id and its words, exactly as the comm shows them. */
export function voiceKey(who: string, text: string): string {
  return `${who}|${text}`;
}

export function preloadVoices(): void {
  if (asked) return;
  asked = true;
  fetch(`${base()}manifest.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .then((m: Manifest) => { manifest = m; }, () => { manifest = {}; });
}

function take(file: string, ac: BaseAudioContext): Promise<AudioBuffer | null> {
  let p = takes.get(file);
  if (p) takes.delete(file);
  else {
    p = fetch(base() + file).then((r) => {
      if (!r.ok) throw new Error('Voice take unavailable');
      return r.arrayBuffer();
    }).then((b) => ac.decodeAudioData(b)).catch(() => null);
  }
  takes.set(file, p);
  if (takes.size > KEEP) takes.delete(takes.keys().next().value!);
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

function play(buf: AudioBuffer, current: Line, ac: AudioContext, out: AudioNode): void {
  const src = ac.createBufferSource(), g = ac.createGain(), meter = ac.createAnalyser();
  src.buffer = buf;
  g.gain.value = LEVEL;
  meter.fftSize = wave.length;
  // (The meter passes the sound through: one that hangs off the graph is not run by every browser.)
  src.connect(g).connect(meter).connect(out);
  src.onended = () => {
    meter.disconnect();
    if (now?.src === src) {
      current.state = 'done';
      current.ended = performance.now();
      now = null;
      music.underVoice(false);
    }
  };
  src.start();
  current.state = 'playing';
  now = { key: current.key, text: current.text, src, g, meter, started: ac.currentTime, duration: buf.duration };
  music.underVoice(true);
}

function audible(): boolean {
  return !!sound.context && !!sound.speech && !sound.muted && sound.level > 0;
}

function late(current: Line): boolean {
  return performance.now() - current.since >= LATE * 1000;
}

/** Call every frame with who is on the comm channel, the line they are saying ('' when it is closed) and the story's serial for it. */
export function followVoice(who: string, text: string, serial = 0, next?: { who: string; text: string }): void {
  preloadVoices();
  const key = who && text ? voiceKey(who, text) : '';
  const id = key ? `${key}#${serial}` : '';
  if (id !== (line?.id ?? '')) {
    stop();
    line = key ? { key, id, text, since: performance.now(), state: 'waiting' } : null;
  }
  const current = line;
  if (!current) return;
  if ((current.state === 'loading' || current.state === 'playing') && !audible()) {
    current.state = 'failed';
    stop();
  }
  if ((current.state === 'waiting' || current.state === 'loading') && late(current)) current.state = 'failed';
  if (!manifest) return;
  const file = manifest[key], ac = sound.context, out = sound.speech;
  if (current.state === 'waiting') {
    if (!file || !ac || !out || !audible()) current.state = 'failed';
    else {
      current.state = 'loading';
      void take(file, ac).then((buf) => {
        if (line !== current || current.state !== 'loading') return;
        if (buf && !late(current) && audible()) play(buf, current, ac, out);
        else current.state = 'failed';
      });
    }
  }
  const nextFile = next && manifest[voiceKey(next.who, next.text)];
  if (nextFile && ac && audible() && !takes.has(nextFile)) void take(nextFile, ac);
}

function covered(current: Line): boolean {
  return audible() && (current.state === 'playing' || current.state === 'done' || (current.state === 'loading' && !late(current)));
}

/** Coverage lasts through the end of the take, even after the speaker falls quiet. */
export function voiceCovers(who: string, text: string): boolean {
  return !!line && line.key === voiceKey(who, text) && covered(line);
}

/** -1 for uncovered text, 0 while loading, and 1 when the take has ended or was skipped. */
export function voiceProgress(text: string): number {
  if (!line || line.text !== text || !covered(line)) return -1;
  if (line.state === 'done') return 1;
  return now ? Math.min(1, (sound.context!.currentTime - now.started) / now.duration) : 0;
}

/** Skip this take without bringing its subtitles back while the line is still on the channel. */
export function skipVoice(): void {
  if (!line || !covered(line)) return;
  line.state = 'done';
  line.ended = performance.now();
  stop();
}

/** The breath after a line said aloud, and a longer one before the call closes or Razz is asked something (s). */
const BEAT = 0.45, LAST_BEAT = 1.2;

/**
 * Whether `text` has been said aloud (played through, or skipped) and the breath after it taken: the comm then
 * moves on by itself, the voice keeping the pace. Never for a line that was not said aloud (no recording, or the
 * sound off): those wait for ENTER, for reading.
 */
export function voiceSaid(text: string, last = false): boolean {
  if (!line || line.text !== text || line.state !== 'done' || line.ended === undefined || !audible()) return false;
  return performance.now() - line.ended >= (last ? LAST_BEAT : BEAT) * 1000;
}

/** Silence the comm at once and forget its line (leaving the game for the title: the frame's voice hook stops running). */
export function stopVoice(): void {
  stop();
  line = null;
}

/** Debug (window.razz.voice()): the line being spoken aloud ('' when none), and how loud it is right now. */
export function voiceNow(): { line: string; level: number } {
  return { line: now?.key ?? '', level: now ? voiceMouth(now.text) : 0 };
}

/**
 * How open the speaker's mouth is (0..1) while the recording of `text` plays, from how loud it is right now;
 * 0 while its recording is still on its way, and once it has been said (or skipped) while the line stays up;
 * -1 when that line is not spoken aloud (the portrait then lip-syncs to the typing, with the babble).
 */
export function voiceMouth(text: string): number {
  if (!now) return line?.text === text && covered(line) ? 0 : -1;
  if (!text || now.text !== text) return -1;
  now.meter.getFloatTimeDomainData(wave);
  let s = 0;
  for (let i = 0; i < wave.length; i++) s += wave[i] * wave[i];
  return Math.min(1, Math.sqrt(s / wave.length) * 6);
}
