/**
 * Sound, through the Web Audio API. Game code calls `sfx(name, opts)` and never
 * touches the audio graph; the call is a no-op until the browser has allowed audio (the
 * first key or click) and in the headless tools.
 *
 * The effects themselves are recorded samples (public/sfx, made by tools/audio/make_sfx.py:
 * ElevenLabs takes chosen by a local CLAP judge), with a synthesized recipe for each in
 * RECIPES as a stand-in until the samples have loaded. Effects out in space go through the
 * browser's HRTF 3D panner, placed around the pilot in the frame of the view (left of the
 * screen is heard on the left, ahead in front), fade and lose their top end with distance,
 * and send some of themselves to a reverb. The pilot's engine and the ambience of ports, bars
 * and boarded ships are recorded loops.
 *
 * The guns are part of the music: each shot is asked for on the music's grid and starts exactly on its
 * line (`at`). With MUSICAL WEAPONS on (the default) they are notes of the song too: pitched to the
 * chord playing at that moment (music.harmonyAt), a little heavier on the downbeat and the snare, cut
 * short so a burst is a run of notes, and the music dips under them like a sidechain.
 */

import { music, type Chord } from './music';

/** Every one-shot effect the game can ask for. */
export type SfxName =
  // flight and combat (pass the source's x, y so it is panned and fades with distance)
  | 'laser' | 'cannon' | 'missile' | 'shieldHit' | 'hullHit' | 'explode' | 'rockHit' | 'rockBreak' | 'pickup' | 'mine'
  // the bugs (bugs.ts): a telegraph's screech, an acid glob spat and landing, a body bursting
  | 'screech' | 'spit' | 'splat' | 'squish'
  // the pilot's own ship (not positional)
  | 'lockTick' | 'lockOn' | 'lockLost' | 'boost' | 'shieldDown' | 'shieldUp' | 'hullAlarm' | 'missileWarn'
  | 'warpCharge' | 'warpJump' | 'warpArrive' | 'warpFail' | 'gateJump'
  | 'dockStart' | 'dockClamp' | 'launch' | 'reentry' | 'boardCut' | 'castOff'
  // story, contracts and money
  | 'comm' | 'objective' | 'missionAccept' | 'missionDone' | 'missionFail' | 'credits' | 'scan' | 'distress'
  // the pilot's own shots: a hit landing on an enemy, and a kill of hers (a ship of a capital's size, or smaller)
  | 'hitTick' | 'killConfirm' | 'killBig'
  // interface
  | 'uiMove' | 'uiSelect' | 'uiBack' | 'uiError' | 'uiTab' | 'buy' | 'sell' | 'repair' | 'refuel' | 'door' | 'mapOpen' | 'journalOpen'
  // aboard a boarded ship
  | 'bGun' | 'bGunEnemy' | 'bHurt' | 'bKill' | 'bDoor' | 'hackKey' | 'hackFail' | 'hackOk' | 'bAlarm' | 'bLoot' | 'bMedkit' | 'bBreak' | 'bCountdown'
  // a charging point's hum while a battery fills (played on the beat of the fill, pitch rising with it)
  | 'bCharge';

export interface SfxOpts {
  /** Where it happens in the sector (world units). Leave out for sounds in the pilot's own ship or the interface. */
  x?: number;
  y?: number;
  /** How big the thing is: hull length for explosions and guns, rock radius for rocks. */
  size?: number;
  /** Pitch multiplier (1 = as designed). */
  pitch?: number;
  /** Loudness multiplier (1 = as designed). */
  gain?: number;
  /** Start at this audio-clock time instead of now (to land exactly on the music's grid). */
  at?: number;
  /** A warship laser turret's beam pulse (a 'laser'): with MUSICAL WEAPONS it rings a chord tone. */
  beam?: boolean;
}

export type Ambience = 'none' | 'space' | 'port' | 'bar' | 'ship';

type Wave = OscillatorType;
/** What a recipe gets: the audio context, where to send its sound, when it starts, and the caller's options. */
interface Voice { ac: AudioContext; out: AudioNode; t: number; p: number; size: number; noise: AudioBuffer }

/** A swept oscillator with an attack and an exponential tail. */
function tone(v: Voice, wave: Wave, f0: number, f1: number, dur: number, gain: number, at = 0, attack = 0.004): void {
  const { ac } = v, t = v.t + at;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = wave;
  o.frequency.setValueAtTime(Math.max(20, f0 * v.p), t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * v.p), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(v.out);
  o.start(t);
  o.stop(t + dur + 0.03);
}

/** A band of noise whose filter sweeps from f0 to f1. */
function hiss(v: Voice, kind: BiquadFilterType, f0: number, f1: number, dur: number, gain: number, at = 0, q = 0.9, attack = 0.004): void {
  const { ac } = v, t = v.t + at;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = v.noise;
  f.type = kind;
  f.Q.value = q;
  f.frequency.setValueAtTime(Math.max(30, f0), t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(v.out);
  s.start(t, Math.random() * 1.5);
  s.stop(t + dur + 0.03);
}

/** A run of notes (an arpeggio, a chirp, a siren). */
function notes(v: Voice, wave: Wave, freqs: number[], step: number, len: number, gain: number, at = 0): void {
  freqs.forEach((f, i) => tone(v, wave, f, f, len, gain, at + i * step));
}

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

const RECIPES: Record<SfxName, (v: Voice) => void> = {
  // ---- flight and combat ----
  laser: (v) => {
    // Small guns sing, big ones bark.
    const k = clamp(1.25 - v.size / 420, 0.45, 1.25) * (0.94 + Math.random() * 0.12);
    tone(v, 'square', 1500 * k, 260 * k, 0.13, 0.11);
    tone(v, 'sawtooth', 2200 * k, 500 * k, 0.07, 0.06);
    hiss(v, 'highpass', 3000, 1500, 0.04, 0.05);
  },
  cannon: (v) => {
    const k = clamp(1.2 - v.size / 900, 0.5, 1.1) * (0.93 + Math.random() * 0.14);
    tone(v, 'sawtooth', 520 * k, 70 * k, 0.24, 0.16);
    tone(v, 'sine', 140 * k, 45 * k, 0.2, 0.2);
    hiss(v, 'lowpass', 1600, 200, 0.2, 0.18);
  },
  missile: (v) => {
    hiss(v, 'bandpass', 350, 2600, 0.55, 0.42, 0, 1.4, 0.03);
    tone(v, 'sawtooth', 190, 80, 0.45, 0.16);
    tone(v, 'sine', 900, 1500, 0.08, 0.06);
  },
  shieldHit: (v) => {
    const k = 0.9 + Math.random() * 0.25;
    tone(v, 'sine', 1250 * k, 900 * k, 0.16, 0.1);
    tone(v, 'sine', 1880 * k, 1500 * k, 0.12, 0.07);
    hiss(v, 'highpass', 4200, 2600, 0.06, 0.06);
  },
  hullHit: (v) => {
    hiss(v, 'lowpass', 1100, 140, 0.15, 0.24);
    tone(v, 'sine', 150, 55, 0.14, 0.22);
    tone(v, 'square', 320 + Math.random() * 120, 120, 0.05, 0.05);
  },
  explode: (v) => {
    // Longer, lower and louder the bigger the hull; a tail of crackle for the big ones.
    const s = clamp(v.size / 220, 0.25, 3), dur = clamp(0.45 + s * 0.55, 0.45, 2.4);
    hiss(v, 'lowpass', 2200 / (0.6 + s * 0.4), 60, dur, 0.5, 0, 0.7, 0.008);
    tone(v, 'sine', 120 / (0.7 + s * 0.3), 28, Math.min(1.2, dur * 0.7), 0.5);
    hiss(v, 'bandpass', 900, 300, dur * 0.5, 0.2, 0.03, 0.6);
    const pops = Math.round(2 + s * 4);
    for (let i = 0; i < pops; i++) hiss(v, 'bandpass', 600 + Math.random() * 2400, 300, 0.06 + Math.random() * 0.08, 0.14 * Math.random() + 0.04, 0.08 + Math.random() * dur * 0.8, 2);
  },
  rockHit: (v) => { hiss(v, 'bandpass', 1900, 1200, 0.06, 0.26, 0, 2.2); tone(v, 'triangle', 320, 190, 0.05, 0.1); },
  rockBreak: (v) => {
    const s = clamp(v.size / 40, 0.4, 2.5);
    hiss(v, 'lowpass', 1500 / s, 150, 0.3 + s * 0.15, 0.3);
    tone(v, 'sine', 95 / Math.sqrt(s), 40, 0.3, 0.25);
    for (let i = 0; i < 4; i++) hiss(v, 'bandpass', 1200 + Math.random() * 2000, 800, 0.05, 0.1, 0.04 + Math.random() * 0.3, 3);
  },
  pickup: (v) => notes(v, 'sine', [880, 1320], 0.06, 0.12, 0.12),
  mine: (v) => { hiss(v, 'bandpass', 2600, 1800, 0.05, 0.1, 0, 4); tone(v, 'triangle', 660, 520, 0.05, 0.05); },
  // A rising, rasping shriek (the bigger the bug, the lower and longer): the warning before a dive or a charge.
  screech: (v) => {
    const s = clamp(v.size / 60, 0.5, 4), dur = 0.35 + 0.2 * s;
    tone(v, 'sawtooth', 900 / s, 2600 / s, dur, 0.12, 0, 0.03);
    tone(v, 'square', 1340 / s, 3100 / s, dur * 0.9, 0.05, 0.02, 0.03);
    hiss(v, 'bandpass', 2400 / s, 5200 / s, dur, 0.1, 0, 3, 0.04);
  },
  spit: (v) => { hiss(v, 'bandpass', 700, 1500, 0.16, 0.22, 0, 2.5); tone(v, 'sine', 260, 120, 0.12, 0.1); },
  splat: (v) => { hiss(v, 'lowpass', 1200, 200, 0.22, 0.24); tone(v, 'sine', 180, 60, 0.15, 0.12); hiss(v, 'bandpass', 3200, 900, 0.18, 0.08, 0.03, 4); },
  squish: (v) => {
    const s = clamp(v.size / 40, 0.4, 4);
    hiss(v, 'lowpass', 1600 / s, 120, 0.25 + 0.15 * s, 0.32);
    tone(v, 'sine', 210 / Math.sqrt(s), 50, 0.22 + 0.1 * s, 0.22);
    for (let i = 0; i < 3; i++) hiss(v, 'bandpass', 900 + Math.random() * 1800, 400, 0.05, 0.08, 0.03 + Math.random() * 0.2, 3);
  },

  // ---- the pilot's own ship ----
  lockTick: (v) => tone(v, 'square', 1250, 1250, 0.03, 0.05),
  lockOn: (v) => { notes(v, 'square', [1650, 1650, 1650], 0.07, 0.04, 0.07); tone(v, 'square', 1650, 1650, 0.28, 0.06, 0.22); },
  lockLost: (v) => tone(v, 'triangle', 640, 300, 0.18, 0.09),
  boost: (v) => { hiss(v, 'bandpass', 280, 1700, 0.55, 0.38, 0, 1.2, 0.04); tone(v, 'sawtooth', 70, 170, 0.5, 0.16, 0, 0.05); },
  shieldDown: (v) => { tone(v, 'sawtooth', 820, 90, 0.55, 0.14); hiss(v, 'highpass', 5000, 800, 0.4, 0.08); notes(v, 'square', [440, 330], 0.14, 0.12, 0.07, 0.3); },
  shieldUp: (v) => { tone(v, 'sine', 300, 1250, 0.4, 0.1, 0, 0.05); tone(v, 'sine', 600, 2500, 0.4, 0.04, 0.02, 0.05); },
  hullAlarm: (v) => notes(v, 'square', [880, 660, 880, 660], 0.13, 0.11, 0.1),
  // A missile coming for her (the cockpit's MSL lamp): a fast high warble, over before the next can start.
  missileWarn: (v) => notes(v, 'square', [1480, 1180, 1480, 1180, 1480, 1180], 0.055, 0.06, 0.055),
  warpCharge: (v) => {
    const dur = 2.8;
    tone(v, 'sine', 70, 620, dur, 0.16, 0, dur * 0.8);
    tone(v, 'sawtooth', 35, 310, dur, 0.06, 0, dur * 0.85);
    hiss(v, 'bandpass', 300, 5200, dur, 0.1, 0, 3, dur * 0.85);
  },
  warpJump: (v) => {
    hiss(v, 'lowpass', 9000, 70, 1.1, 0.36, 0, 0.8, 0.01);
    tone(v, 'sine', 90, 26, 1.0, 0.36);
    tone(v, 'sawtooth', 1400, 60, 0.5, 0.12);
  },
  warpArrive: (v) => { hiss(v, 'bandpass', 180, 3400, 0.3, 0.3, 0, 1, 0.05); hiss(v, 'lowpass', 3000, 120, 0.6, 0.3, 0.25); tone(v, 'sine', 420, 70, 0.5, 0.25, 0.22); },
  warpFail: (v) => { tone(v, 'sawtooth', 430, 60, 0.4, 0.14); hiss(v, 'lowpass', 2000, 200, 0.3, 0.12); notes(v, 'square', [180, 150], 0.12, 0.1, 0.07, 0.15); },
  gateJump: (v) => {
    hiss(v, 'lowpass', 8000, 80, 1.0, 0.45, 0, 0.8, 0.01);
    tone(v, 'sine', 80, 26, 0.9, 0.45);
    for (const f of [220, 277, 330, 440]) tone(v, 'sine', f * 3, f, 0.65, 0.06, 0, 0.018);
  },
  dockStart: (v) => notes(v, 'sine', [660, 880], 0.11, 0.12, 0.09),
  dockClamp: (v) => {
    tone(v, 'sine', 130, 48, 0.2, 0.4);
    hiss(v, 'lowpass', 1800, 300, 0.07, 0.25);
    hiss(v, 'highpass', 5000, 3000, 0.5, 0.05, 0.12);
    // The welcome chime starts with the clamp.
    tone(v, 'sine', 660, 660, 0.22, 0.09);
    tone(v, 'sine', 880, 880, 0.27, 0.08, 0.08);
  },
  launch: (v) => { hiss(v, 'bandpass', 180, 1400, 0.8, 0.22, 0, 1, 0.3); tone(v, 'sine', 60, 130, 0.7, 0.2, 0, 0.2); tone(v, 'sine', 110, 50, 0.12, 0.25); },
  reentry: (v) => { hiss(v, 'lowpass', 300, 1400, 2.6, 0.3, 0, 0.7, 1.4); hiss(v, 'bandpass', 900, 2600, 2.6, 0.08, 0.3, 2, 1.6); tone(v, 'sine', 45, 80, 2.4, 0.2, 0, 1.2); },
  boardCut: (v) => {
    tone(v, 'sawtooth', 92, 96, 1.2, 0.1, 0, 0.1);
    hiss(v, 'highpass', 3800, 5200, 1.2, 0.12, 0, 1, 0.1);
    for (let i = 0; i < 8; i++) hiss(v, 'bandpass', 2500 + Math.random() * 3000, 2000, 0.04, 0.12, Math.random() * 1.1, 4);
    tone(v, 'sine', 120, 45, 0.25, 0.35, 1.2);
  },
  castOff: (v) => { tone(v, 'sine', 120, 50, 0.2, 0.35); hiss(v, 'highpass', 4500, 2500, 0.6, 0.12, 0.05); },

  // ---- story, contracts and money ----
  comm: (v) => notes(v, 'square', [1320, 1760, 1320], 0.05, 0.04, 0.065),
  objective: (v) => { notes(v, 'triangle', [523, 659, 784, 1047], 0.09, 0.3, 0.1); tone(v, 'sine', 2093, 2093, 0.5, 0.03, 0.27); },
  missionAccept: (v) => notes(v, 'triangle', [440, 660], 0.1, 0.18, 0.1),
  missionDone: (v) => { notes(v, 'triangle', [659, 880, 1319], 0.08, 0.25, 0.1); notes(v, 'sine', [1568, 2093], 0.07, 0.3, 0.07, 0.3); },
  missionFail: (v) => notes(v, 'triangle', [392, 311, 233], 0.16, 0.3, 0.1),
  credits: (v) => notes(v, 'sine', [1568, 2093], 0.06, 0.28, 0.08),
  scan: (v) => { tone(v, 'sine', 420, 1700, 0.3, 0.09, 0, 0.05); tone(v, 'square', 1700, 1700, 0.05, 0.05, 0.32); },
  // (A quiet tick, apart from every sound of being hit; the kill's two rising notes over a thump, not the credits chime.)
  hitTick: (v) => tone(v, 'square', 2600, 2100, 0.018, 0.035),
  killConfirm: (v) => { tone(v, 'triangle', 220, 80, 0.14, 0.16); notes(v, 'square', [1047, 1568], 0.05, 0.08, 0.05, 0.02); },
  killBig: (v) => { tone(v, 'triangle', 150, 55, 0.3, 0.2); notes(v, 'square', [523, 784, 1047], 0.07, 0.12, 0.05, 0.03); },
  distress: (v) => notes(v, 'square', [740, 932, 740, 932, 740, 932], 0.14, 0.1, 0.09),

  // ---- interface ----
  uiMove: (v) => tone(v, 'sine', 880, 880, 0.03, 0.045),
  uiSelect: (v) => tone(v, 'triangle', 660, 990, 0.07, 0.08),
  uiBack: (v) => tone(v, 'triangle', 520, 390, 0.07, 0.07),
  uiError: (v) => { tone(v, 'square', 165, 150, 0.16, 0.08); tone(v, 'square', 110, 100, 0.16, 0.06); },
  uiTab: (v) => { tone(v, 'sine', 740, 740, 0.035, 0.05); hiss(v, 'highpass', 5000, 5000, 0.02, 0.02); },
  buy: (v) => { notes(v, 'sine', [1047, 1568], 0.06, 0.22, 0.08); hiss(v, 'bandpass', 5000, 4000, 0.03, 0.04, 0, 5); },
  sell: (v) => { notes(v, 'sine', [1568, 1047, 2093], 0.055, 0.2, 0.07); hiss(v, 'bandpass', 5000, 4000, 0.03, 0.04, 0.11, 5); },
  repair: (v) => { for (let i = 0; i < 5; i++) hiss(v, 'bandpass', 2600, 1800, 0.035, 0.4, i * 0.07, 5); tone(v, 'triangle', 1500, 1450, 0.35, 0.07, 0.36); hiss(v, 'bandpass', 1200, 3000, 0.25, 0.2, 0.36, 2); },
  refuel: (v) => { hiss(v, 'bandpass', 500, 2200, 0.7, 0.14, 0, 2, 0.1); tone(v, 'sine', 180, 520, 0.7, 0.07, 0, 0.1); tone(v, 'sine', 120, 60, 0.1, 0.2, 0.7); },
  door: (v) => { hiss(v, 'highpass', 2600, 5200, 0.22, 0.09, 0, 1, 0.03); tone(v, 'sine', 90, 50, 0.12, 0.2, 0.2); },
  mapOpen: (v) => { tone(v, 'sine', 500, 1500, 0.12, 0.07); tone(v, 'square', 1500, 1500, 0.03, 0.04, 0.13); },
  journalOpen: (v) => { hiss(v, 'bandpass', 3200, 2200, 0.07, 0.22, 0, 1.5); hiss(v, 'bandpass', 2600, 3600, 0.08, 0.18, 0.08, 1.5); },

  // ---- aboard a boarded ship ----
  bGun: (v) => { hiss(v, 'highpass', 2400, 900, 0.06, 0.2); tone(v, 'square', 760, 180, 0.09, 0.12); },
  bGunEnemy: (v) => { hiss(v, 'bandpass', 1500, 700, 0.07, 0.3, 0, 1.5); tone(v, 'sawtooth', 470, 130, 0.1, 0.13); },
  bHurt: (v) => { tone(v, 'sine', 210, 80, 0.16, 0.25); hiss(v, 'lowpass', 900, 200, 0.12, 0.18); },
  bKill: (v) => { hiss(v, 'lowpass', 1300, 150, 0.22, 0.18); tone(v, 'triangle', 320, 70, 0.25, 0.1); },
  bDoor: (v) => { hiss(v, 'highpass', 3000, 5600, 0.18, 0.08, 0, 1, 0.02); tone(v, 'sine', 95, 55, 0.1, 0.15, 0.16); },
  hackKey: (v) => tone(v, 'sine', 1100, 1320, 0.045, 0.08),
  hackFail: (v) => notes(v, 'square', [200, 150, 110], 0.1, 0.12, 0.09),
  hackOk: (v) => notes(v, 'triangle', [880, 1175, 1760], 0.07, 0.2, 0.1),
  bAlarm: (v) => { for (let i = 0; i < 3; i++) { tone(v, 'sawtooth', 600, 820, 0.2, 0.14, i * 0.42, 0.02); tone(v, 'sawtooth', 820, 600, 0.2, 0.14, i * 0.42 + 0.2, 0.02); } },
  bLoot: (v) => notes(v, 'sine', [1319, 1760, 2093], 0.05, 0.22, 0.07),
  bMedkit: (v) => { tone(v, 'sine', 520, 1040, 0.28, 0.1, 0, 0.05); hiss(v, 'highpass', 4500, 6000, 0.2, 0.04); },
  bBreak: (v) => {
    hiss(v, 'lowpass', 1800, 90, 0.7, 0.4, 0, 0.7, 0.008);
    tone(v, 'sine', 110, 35, 0.5, 0.4);
    for (let i = 0; i < 7; i++) tone(v, 'square', 400 + Math.random() * 2400, 200 + Math.random() * 800, 0.04, 0.07, 0.05 + Math.random() * 0.7);
  },
  bCountdown: (v) => tone(v, 'sine', 1000, 1000, 0.07, 0.09),
  bCharge: (v) => { tone(v, 'sine', 110, 132, 0.42, 0.09, 0, 0.08); tone(v, 'triangle', 220, 264, 0.42, 0.04, 0, 0.08); tone(v, 'sine', 880, 990, 0.18, 0.02, 0.1, 0.05); },
};

/** The shortest gap allowed between two plays of the same effect, in seconds (default 0.04). */
const GAP: Partial<Record<SfxName, number>> = {
  screech: 0.25, spit: 0.08, splat: 0.06, squish: 0.05,
  laser: 0.05, cannon: 0.07, shieldHit: 0.06, hullHit: 0.06, explode: 0.08, rockHit: 0.08, mine: 0.1, uiMove: 0.03,
  comm: 0.3, lockTick: 0.12, boost: 1.2, shieldDown: 1, shieldUp: 1, warpFail: 0.5, hullAlarm: 1.2, missileWarn: 1.5, bCountdown: 0.5, bGun: 0.05, bGunEnemy: 0.06, credits: 0.2, pickup: 0.08, bHurt: 0.12, hitTick: 0.05, killConfirm: 0.15, killBig: 0.4,
};
/** Where each effect sits in the mix (the samples are all levelled to the same loudness). */
const MIX: Partial<Record<SfxName, number>> = {
  screech: 0.5, spit: 0.4, splat: 0.4, squish: 0.6,
  laser: 0.42, cannon: 0.6, missile: 0.6, shieldHit: 0.55, hullHit: 0.65, explode: 1, rockHit: 0.45, rockBreak: 0.7, pickup: 0.55, mine: 0.45,
  lockTick: 0.28, lockOn: 0.4, lockLost: 0.35, boost: 0.45, shieldDown: 0.6, shieldUp: 0.5, hullAlarm: 0.42, missileWarn: 0.4,
  warpCharge: 0.6, warpJump: 0.8, warpArrive: 0.75, warpFail: 0.55, gateJump: 0.8, dockStart: 0.4, dockClamp: 0.7, launch: 0.6, reentry: 0.65,
  boardCut: 0.7, castOff: 0.6, comm: 0.4, objective: 0.55, missionAccept: 0.5, missionDone: 0.55, missionFail: 0.5, credits: 0.45, scan: 0.45, distress: 0.45, hitTick: 0.2, killConfirm: 0.5, killBig: 0.6,
  uiMove: 0.22, uiSelect: 0.32, uiBack: 0.3, uiError: 0.38, uiTab: 0.28, buy: 0.42, sell: 0.42, repair: 0.5, refuel: 0.5, door: 0.45, mapOpen: 0.35, journalOpen: 0.35,
  bGun: 0.5, bGunEnemy: 0.48, bHurt: 0.55, bKill: 0.55, bDoor: 0.5, hackKey: 0.3, hackFail: 0.45, hackOk: 0.45, bAlarm: 0.45, bLoot: 0.5, bMedkit: 0.45, bBreak: 0.8, bCountdown: 0.4, bCharge: 0.35,
};
/** How much of each effect goes to the reverb (big events and the inside of a warship ring on). */
const WET: Partial<Record<SfxName, number>> = {
  explode: 0.35, cannon: 0.2, rockBreak: 0.2, warpJump: 0.3, warpArrive: 0.3, gateJump: 0.35, dockClamp: 0.15, boardCut: 0.25,
  bGun: 0.22, bGunEnemy: 0.3, bKill: 0.2, bDoor: 0.25, bAlarm: 0.3, bBreak: 0.35, missile: 0.12, hullHit: 0.12,
};
/** Effects that wander a little in pitch on every play, so repeats are not identical. */
const VARY = new Set<SfxName>(['laser', 'cannon', 'missile', 'shieldHit', 'hullHit', 'explode', 'rockHit', 'rockBreak', 'mine', 'bGun', 'bGunEnemy', 'bHurt', 'bKill', 'pickup', 'spit', 'splat', 'squish']);
/** Effects pitched by the size of what makes them: bigger hulls and rocks sound deeper. */
const SIZED = new Set<SfxName>(['laser', 'cannon', 'explode', 'rockHit', 'rockBreak', 'shieldHit', 'hullHit']);
/** Past this distance (world units) a positional effect is not played at all. */
const EARSHOT = 4200;
/** World units per metre of audio space (the panner's distance model works in these). */
const METRE = 120;

// ---- the guns as notes of the song ---------------------------------------------------------------

/** What the music plays at a moment: its chord, and where in the bar (sixteenths, 0..16 with the fraction). */
export interface Harmony { chord: Chord; step: number }
const harmony = (t: number): Harmony | null => music.harmonyAt(t);
const pump = (t: number, depth: number): void => music.pump(t, depth);
const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);
/** A playback rate moved to the nearest whole semitone, so a tuned sample stays in the key. */
const semitone = (r: number): number => 2 ** (Math.round(12 * Math.log2(r)) / 12);

/** Effects fired on a grid line: their sample's attack must land on it. */
const GRID = new Set<SfxName>(['laser', 'cannon', 'missile', 'boost']);
/** Effects MUSICAL WEAPONS makes notes of the chord. */
const NOTED = new Set<SfxName>(['laser', 'cannon', 'missile', 'shieldHit', 'hullHit', 'explode']);
/** The guns, whose bursts pump the music. */
const GUNS = new Set<SfxName>(['laser', 'cannon', 'missile']);
/** Recorded takes with a pitch of their own (the rest are noise and thump, and keep theirs). */
const TONAL = new Set<SfxName>(['laser', 'shieldHit']);
/**
 * With MUSICAL WEAPONS, how each sits against the music: the note layer adds body, so the samples step back.
 * (Rendered against the combat song, tools/audio/combat.ts: a fighter's held lasers sit about 10 dB under
 * the music, a warship's beams and cannons on every half beat about 5 dB under; plain, her guns came
 * within 1-2 dB of it.)
 */
const MUSICAL_MIX: Partial<Record<SfxName, number>> = { laser: 1.1, cannon: 1, missile: 0.8, explode: 0.9 };
/**
 * With MUSICAL WEAPONS, where each take is thinned from below (Hz), so its own pitch gives way to the note:
 * the laser takes ring on C# and G of their own (C# fights A minor), the cannon's and the blast's bodies
 * would muddy the tuned thump. What is left is each one's texture: the zap, the crack, the roar.
 */
const THIN: Partial<Record<SfxName, number>> = { laser: 1900, cannon: 260, shieldHit: 1400, hullHit: 200, explode: 110 };
/** A beam pulse rings longer than a bolt's zap, and comes every half beat: it sits lower. */
const BEAM_MIX = 0.8;

/** One shot as a note. */
export interface NotePlan {
  /** The note it sounds (MIDI). */
  midi: number;
  /** Loudness for where in the bar it falls: the downbeat heaviest, then the snare's beats. */
  accent: number;
  /** The sample's transposition with the chord's root (0: it keeps its own pitch). */
  rate: number;
  /** Seconds the sample rings at full before it is cut short (0: it rings out). */
  gate: number;
}

/**
 * Which note a shot plays, for the chord sounding and where in the bar it lands: lasers climb the chord
 * tones over a held burst (`arp` is the shot's place in it) and take the root on the downbeat; a beam
 * pulse rings a chord tone; cannons hit the root, low; a missile starts on the root and swells to the
 * fifth; shield hits ping the root high, hull hits and explosions thump it low.
 */
export function notePlan(name: SfxName, h: Harmony, size: number, arp: number, beam: boolean): NotePlan {
  const { root, tones } = h.chord;
  const near = Math.round(h.step), on = Math.abs(h.step - near) < 0.3, s = near % 16;
  const accent = on && s === 0 ? 1.3 : on && (s === 4 || s === 12) ? 1.15 : 1;
  // The samples move with the bass: the root's distance from A, the key's home, folded to within a fourth or so.
  let semis = (((root - 33) % 12) + 12) % 12;
  if (semis > 6) semis -= 12;
  const rate = TONAL.has(name) ? 2 ** (semis / 12) : 0;
  const n = tones.length, climb = tones[arp % n] + 12 * (Math.floor(arp / n) % 2);
  switch (name) {
    case 'laser':
      if (beam) return { midi: climb + 24, accent, rate, gate: 0.07 };
      // Small guns sing high, big ones an octave down; the downbeat lands on the root.
      return { midi: (on && s === 0 ? tones[0] : climb) + (size < 60 ? 24 : 12), accent, rate, gate: 0.06 };
    case 'cannon': return { midi: root + 12, accent, rate, gate: 0.12 };
    case 'missile': return { midi: root + 24, accent, rate, gate: 0 };
    case 'shieldHit': return { midi: root + 48, accent: 1, rate, gate: 0 };
    case 'hullHit': return { midi: root + 24, accent: 1, rate, gate: 0 };
    default: return { midi: root + 12, accent: 1, rate, gate: 0 };
  }
}

/** A note: a glide from f0 onto f over `glide` seconds, then a held exponential decay. */
function note(v: Voice, wave: Wave, f0: number, f: number, glide: number, dur: number, gain: number, attack = 0.003): void {
  const { ac, t } = v;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = wave;
  o.frequency.setValueAtTime(f0, t);
  if (glide > 0 && f0 !== f) o.frequency.exponentialRampToValueAtTime(f, t + glide);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(v.out);
  o.start(t);
  o.stop(t + dur + 0.03);
}

/** The pitched layer each noted effect adds under its sample, at the note `f` (Hz) notePlan chose. */
const NOTES: Partial<Record<SfxName, (v: Voice, f: number, beam: boolean) => void>> = {
  laser: (v, f, beam) => {
    if (beam) {
      // A beam pulse rings: a struck tone with its octave, lit by a quick zap down onto it.
      note(v, 'sine', f, f, 0, 0.5, 0.2, 0.002);
      note(v, 'sine', f * 2, f * 2, 0, 0.22, 0.06, 0.002);
      note(v, 'triangle', f * 4, f, 0.03, 0.12, 0.07);
      return;
    }
    // The laser's zap, landing on its note: a fast fall from the octave, then a short pluck.
    note(v, 'square', f * 2, f, 0.022, 0.14, 0.06);
    note(v, 'triangle', f * 2, f, 0.018, 0.24, 0.32);
  },
  cannon: (v, f) => {
    // A tuned thump on the root, under the blast: like a tom pitched to the bass.
    note(v, 'sine', f * 2, f, 0.05, 0.34, 0.45, 0.002);
    note(v, 'triangle', f * 2, f * 2, 0, 0.14, 0.14, 0.002);
  },
  missile: (v, f) => {
    // The launch swells from the root up to the fifth as the motor lights.
    const { ac, t } = v;
    const lp = ac.createBiquadFilter(), g = ac.createGain();
    lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.exponentialRampToValueAtTime(2800, t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.26);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    for (const [wave, k, lvl] of [['sawtooth', 1, 0.6], ['sine', 2, 0.5]] as [Wave, number, number][]) {
      const o = ac.createOscillator(), og = ac.createGain();
      o.type = wave; og.gain.value = lvl;
      o.frequency.setValueAtTime(f * k, t);
      o.frequency.exponentialRampToValueAtTime(f * k * 2 ** (7 / 12), t + 0.3);
      o.connect(og).connect(lp);
      o.start(t); o.stop(t + 0.75);
    }
    lp.connect(g).connect(v.out);
  },
  shieldHit: (v, f) => { note(v, 'sine', f, f, 0, 0.3, 0.12, 0.002); note(v, 'sine', f * 1.5, f * 1.5, 0, 0.18, 0.05, 0.002); },
  hullHit: (v, f) => note(v, 'sine', f * 1.5, f, 0.04, 0.24, 0.22, 0.002),
  explode: (v, f) => {
    // The boom sits on the root: a deep drop onto it, longer for the bigger hulls.
    const len = clamp(0.6 + v.size / 300, 0.6, 1.6);
    note(v, 'sine', f * 2, f / 2, len * 0.5, len, 0.4, 0.004);
    note(v, 'triangle', f, f, 0, 0.5, 0.08, 0.004);
  },
};

type Loop = 'engineLoop' | 'ambPort' | 'ambBar' | 'ambShip';
interface Manifest { [name: string]: { files: string[]; loop: boolean; score: number } }

class Engine {
  /** The pilot is indoors (docked, walking the station): what happens out in space is not heard at all. */
  indoors = false;
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  /** The shared limiter's input: the effects' volume (master) feeds it, and the music plays straight into it. */
  private bus: GainNode | null = null;
  private dry: GainNode | null = null;
  private wet: ConvolverNode | null = null;
  private noise: AudioBuffer | null = null;
  private buffers = new Map<string, AudioBuffer[]>();
  private turn = new Map<string, number>();
  /** Where each sample's attack is (seconds from its start), so a shot on the grid starts with it on the line. */
  private leads = new Map<AudioBuffer, number>();
  private lastAt = new Map<SfxName, number>();
  /** MUSICAL WEAPONS: shots as notes of the chord (on by default). */
  private tuned = true;
  /** A held burst's place in its arpeggio, by kind of gun. */
  private arp = new Map<string, { n: number; t: number }>();
  /** How hard the guns have been firing lately (each shot adds one, gone in about a second), for the pump. */
  private heat = 0;
  private heatT = 0;
  /** Sounds not played because too many were sounding (debug). */
  dropped = 0;
  /** Debug and the timing tests: every sound asked for, before anything else is decided. */
  tap: ((name: SfxName, o: SfxOpts) => void) | null = null;
  /** Hears every sound asked for, as `tap` does (main.ts: the pad's rumble follows the game's sounds). */
  watch: ((name: SfxName, o: SfxOpts) => void) | null = null;
  private voices = 0;
  private lx = 0;
  private ly = 0;
  private rx = 1;
  private ry = 0;
  private fx = 0;
  private fy = 1;
  private vol = 0.7;
  private off = false;
  private engineSrc: { src: AudioBufferSourceNode; g: GainNode; lp: BiquadFilterNode } | null = null;
  private amb = new Map<Loop, { src: AudioBufferSourceNode; g: GainNode }>();
  private ambMode: Ambience = 'none';
  /** Talking heads: when each may say its next syllable. */
  private talkers = new WeakMap<object, number>();
  /** Where the babble recordings are loud (seconds), so a syllable never lands in a gap. */
  private syllables = new Map<AudioBuffer, number[]>();

  constructor() {
    try {
      const s = JSON.parse(localStorage.getItem('razz.sound') ?? '{}') as { v?: number; off?: boolean; musical?: boolean };
      if (typeof s.v === 'number') this.vol = clamp(s.v, 0, 1);
      this.off = !!s.off;
      this.tuned = s.musical !== false;
    } catch { /* no storage: defaults */ }
  }

  get on(): boolean { return !this.off; }
  get level(): number { return this.vol; }
  get ready(): boolean { return !!this.ac && this.ac.state === 'running'; }
  /** The audio context, and where the music plays in: the same limiter, but not the effects' volume (each has its own). */
  get context(): AudioContext | null { return this.ac; }
  get output(): AudioNode | null { return this.bus; }
  /** Where a spoken line plays in (audio/voice.ts): the effects' volume and mute, without their reverb. */
  get speech(): AudioNode | null { return this.dry; }
  /** MUSICAL WEAPONS: on, the shots are pitched to the chord and accented with the bar; off, the plain sounds (on the same beat). */
  get musical(): boolean { return this.tuned; }
  musicalToggle(): boolean { this.tuned = !this.tuned; this.save(); return this.tuned; }
  /** How many effects have their recorded samples loaded. */
  get loaded(): number { return this.buffers.size; }

  /** Browsers only allow sound after a key or a click: call this from one. */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    if (!this.ac) {
      // (Whatever goes wrong building the effects' graph, the recorded effects still load.)
      try { this.open(new AudioContext({ latencyHint: 'interactive' })); }
      finally { if (this.ac) void this.load(); }
    }
    if (this.ac!.state === 'suspended') void this.ac!.resume();
  }

  /** Build the effects' graph on `ac` (the browser's context, or an offline one for a render). */
  open(ac: AudioContext): void {
    this.ac = ac;
    // Master: a gentle limiter keeps a pile-up of explosions from clipping.
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.18;
    this.bus = ac.createGain();
    this.bus.connect(comp).connect(ac.destination);
    // The effects' own volume; the music joins after it (it used to play through it, so turning the
    // effects down turned the music down too).
    this.master = ac.createGain();
    this.master.gain.value = this.off ? 0 : this.vol;
    this.master.connect(this.bus);
    this.dry = ac.createGain();
    this.dry.connect(this.master);
    // A reverb tail from a made impulse: a short bright early part and a long dark decay, wide in stereo.
    this.wet = ac.createConvolver();
    this.reverb(ac, this.wet);
    const wg = ac.createGain();
    wg.gain.value = 0.55;
    this.wet.connect(wg).connect(this.master);
    const n = ac.sampleRate * 2, buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }

  /** Hand over decoded takes of an effect (the loader, and offline renders, which cannot fetch). */
  addTakes(name: string, bufs: AudioBuffer[]): void {
    this.buffers.set(name, bufs);
    for (const b of bufs) this.leads.set(b, attackOf(b));
  }

  /**
   * The reverb's impulse, made at the context's rate. A browser can refuse it when the sound device
   * changes rate while the context is being made (headphones connecting or switching mode, a new
   * default output: "the buffer sample rate of 48000 does not match the context rate of 44100 Hz", 23
   * November): it is then made at the other usual rates, and if every one is refused the effects play
   * without reverb, rather than the whole graph (and every effect after it) being lost.
   */
  private reverb(ac: AudioContext, wet: ConvolverNode): void {
    for (const rate of new Set([ac.sampleRate, 48000, 44100])) {
      try { wet.buffer = this.impulse(ac, 2.4, rate); return; } catch { /* refused at this rate: the next */ }
    }
  }

  private impulse(ac: AudioContext, seconds: number, rate = ac.sampleRate): AudioBuffer {
    const n = Math.floor(rate * seconds), b = ac.createBuffer(2, n, rate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / rate;
        // The tail darkens as it decays: a one-pole low-pass whose cut-off falls with time.
        const k = 0.15 + 0.8 * Math.exp(-t * 3);
        lp += k * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.exp(-t * 2.6) * (i < rate * 0.012 ? i / (rate * 0.012) : 1);
      }
    }
    return b;
  }

  /** Fetch the judged samples (public/sfx) and decode them; effects play synthesized until theirs arrive. */
  private async load(): Promise<void> {
    const ac = this.ac!;
    const base = `${import.meta.env.BASE_URL}sfx/`;
    let man: Manifest;
    try { man = (await (await fetch(`${base}manifest.json`)).json()) as Manifest; } catch { return; }
    await Promise.all(Object.entries(man).map(async ([name, m]) => {
      try {
        const bufs = await Promise.all(m.files.map(async (f) => ac.decodeAudioData(await (await fetch(base + f)).arrayBuffer())));
        this.addTakes(name, bufs);
      } catch { /* that one stays synthesized */ }
    }));
    this.startLoops();
    this.applyAmbience();
  }

  private save(): void {
    try { localStorage.setItem('razz.sound', JSON.stringify({ v: this.vol, off: this.off, musical: this.tuned })); } catch { /* ignore */ }
    if (this.master && this.ac) this.master.gain.setTargetAtTime(this.off ? 0 : this.vol, this.ac.currentTime, 0.03);
  }

  /** Sound on or off; returns the new state. */
  toggle(): boolean { this.off = !this.off; this.save(); return !this.off; }
  /** Switched off (N, or the mute that silences everything). */
  get muted(): boolean { return this.off; }
  /** Step the volume; returns the new level 0..1. */
  volume(delta: number): number { this.vol = clamp(Math.round((this.vol + delta) * 10) / 10, 0, 1); this.off = false; this.save(); return this.vol; }

  /**
   * Where the pilot is, and how the view is turned: (rx, ry) is the screen's right-hand side and
   * (fx, fy) the way "up the screen" points, both in the sector's plane. Sounds are placed around
   * the pilot in that frame, so what is on the left of the screen is heard on the left and what
   * is ahead is heard in front.
   */
  listener(x: number, y: number, rx: number, ry: number, fx = -ry, fy = rx): void {
    this.lx = x; this.ly = y;
    const l = Math.hypot(rx, ry) || 1, m = Math.hypot(fx, fy) || 1;
    this.rx = rx / l; this.ry = ry / l; this.fx = fx / m; this.fy = fy / m;
  }

  play(name: SfxName, o: SfxOpts = {}): void {
    const ac = this.ac, dry = this.dry, wet = this.wet;
    if (!ac || !dry || !wet || this.off || ac.state !== 'running') return;
    const now = ac.currentTime;
    // When it sounds: on its grid line if that is still to come (a shot is asked for a frame ahead), else
    // at once. The repeat guard compares those times, not the moment of asking, so two shots asked in one
    // frame for two lines both play, and two asked for one line make one sound.
    const start = o.at !== undefined && o.at > now ? Math.min(o.at, now + 0.25) : now + 0.002;
    if (Math.abs(start - (this.lastAt.get(name) ?? -1)) < (GAP[name] ?? 0.04)) return;
    let gain = (o.gain ?? 1) * (MIX[name] ?? 0.5), d = 0, side = 0, ahead = 0;
    const placed = o.x !== undefined && o.y !== undefined;
    // (A sound placed in the sector is out in space: nobody inside the station hears it.)
    if (placed && this.indoors) return;
    if (placed) {
      const dx = o.x! - this.lx, dy = o.y! - this.ly;
      d = Math.hypot(dx, dy);
      if (d > EARSHOT) return;
      side = dx * this.rx + dy * this.ry;
      ahead = dx * this.fx + dy * this.fy;
    }
    // Under a pile-up, distant ones go first.
    if (this.voices > 28 && d > 900) { this.dropped++; return; }
    if (this.voices > 48) { this.dropped++; return; }
    this.lastAt.set(name, start);

    // MUSICAL WEAPONS: the chord sounding at that moment makes the shot a note of the song.
    const h = this.musical && NOTED.has(name) ? harmony(start) : null;
    let plan: NotePlan | null = null;
    if (h) {
      plan = notePlan(name, h, o.size ?? 20, this.arpeggio(o.beam ? 'beam' : name, start), !!o.beam);
      gain *= plan.accent * (MUSICAL_MIX[name] ?? 1) * (o.beam ? BEAM_MIX : 1);
      if (GUNS.has(name)) this.pumpFor(start, placed ? clamp(1 - d / 1600, 0, 1) : 1);
    }

    // The chain: source -> (distance low-pass) -> gain -> 3D panner -> dry, with a send to the reverb.
    const g = ac.createGain();
    g.gain.value = gain;
    let head: AudioNode = g, tail: AudioNode = g;
    if (placed) {
      const p = ac.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 3;
      p.rolloffFactor = 1.1;
      p.maxDistance = EARSHOT / METRE;
      // A little height so things right ahead or behind still resolve front from back.
      p.positionX.value = side / METRE;
      p.positionY.value = 0.6;
      p.positionZ.value = -ahead / METRE;
      tail.connect(p);
      tail = p;
      if (d > 500) {
        // Far away the top end goes first.
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = clamp(20000 * Math.exp(-(d - 500) / 1500), 900, 20000);
        lp.connect(g);
        head = lp;
      }
    }
    tail.connect(dry);
    const send = WET[name] ?? 0.06;
    if (send > 0) {
      const s = ac.createGain();
      s.gain.value = send;
      tail.connect(s).connect(wet);
    }
    this.voices++;
    let rate = o.pitch ?? 1;
    if (SIZED.has(name) && o.size) rate *= clamp(1.12 - Math.log2(Math.max(8, o.size) / 20) * 0.07, 0.68, 1.15);
    // (A tuned sample keeps to whole semitones, moved with the chord's root; the rest wander as they always did.)
    if (plan && plan.rate) rate = semitone(rate) * plan.rate;
    else if (VARY.has(name)) rate *= 0.95 + Math.random() * 0.1;
    let life = 3.2;
    const all = this.buffers.get(name);
    // A gun on the beat plays only the takes whose attack is at the front (one laser take swells for a
    // sixteenth before it hits, and so landed late every third shot).
    const tight = all && GRID.has(name) ? all.filter((b) => (this.leads.get(b) ?? 0) <= 0.03) : all;
    const bufs = tight && tight.length ? tight : all;
    if (bufs && bufs.length) {
      // Several judged takes of the busy sounds: play them in turn, never the same one twice running.
      const k = ((this.turn.get(name) ?? Math.floor(Math.random() * bufs.length)) + 1) % bufs.length;
      this.turn.set(name, k);
      const src = ac.createBufferSource(), buf = bufs[k];
      src.buffer = buf;
      src.playbackRate.value = rate;
      let into: AudioNode = head;
      if (plan && plan.gate > 0) {
        // Cut short, so a burst on the beat is a run of notes rather than one long smear.
        const sg = ac.createGain();
        sg.gain.setValueAtTime(1, start);
        sg.gain.setTargetAtTime(0, start + plan.gate, plan.gate * 0.6);
        sg.connect(head);
        into = sg;
      }
      const thin = plan ? THIN[name] : undefined;
      if (thin) {
        const hp = ac.createBiquadFilter();
        hp.type = 'highpass'; hp.frequency.value = thin; hp.Q.value = 0.7;
        hp.connect(into);
        into = hp;
      }
      src.connect(into);
      // Line the sample's attack up with the line: start it that much early, or skip into it if that has passed.
      const lead = GRID.has(name) ? (this.leads.get(buf) ?? 0) / rate : 0;
      if (start - lead >= now) src.start(start - lead);
      else src.start(now, (now - (start - lead)) * rate);
      life = (plan && plan.gate > 0 ? plan.gate * 4 : buf.duration / rate) + 0.3;
    } else if (this.noise) {
      RECIPES[name]({ ac, out: head, t: start, p: rate, size: o.size ?? 20, noise: this.noise });
    }
    if (plan && this.noise) NOTES[name]?.({ ac, out: head, t: start, p: 1, size: o.size ?? 20, noise: this.noise }, hz(plan.midi), !!o.beam);
    // Free the voice once it has rung out (and its reverb with it).
    // (It counts against the pile-up only while it sounds: counted until its reverb had gone too, a warship's
    // guns on the half beat kept thirty voices "playing" and her own shots began to be dropped.)
    setTimeout(() => { this.voices--; }, (life + (start - now)) * 1000);
    setTimeout(() => { try { g.disconnect(); if (tail !== g) tail.disconnect(); if (head !== g) head.disconnect(); } catch { /* gone */ } }, (life + 2.6 + (start - now)) * 1000);
  }

  /** A held burst climbs the chord: the count of shots in this run (a gap of most of a second starts a new run). */
  private arpeggio(key: string, start: number): number {
    const a = this.arp.get(key);
    if (!a || start - a.t > 0.75 || start < a.t - 0.25) { this.arp.set(key, { n: 0, t: start }); return 0; }
    if (start - a.t > 0.02) { a.n++; a.t = start; }
    return a.n;
  }

  /** The guns pump the music: each shot dips it, deeper the more shots of late and the nearer they are. */
  private pumpFor(start: number, near: number): void {
    this.heat = this.heat * Math.exp(-Math.max(0, start - this.heatT) / 0.6) + 1;
    this.heatT = Math.max(this.heatT, start);
    pump(start, Math.min(0.16, 0.025 + this.heat * 0.018) * near);
  }

  // ---- loops ---------------------------------------------------------------------------------

  private loop(name: Loop): { src: AudioBufferSourceNode; g: GainNode } | null {
    const ac = this.ac, buf = this.buffers.get(name)?.[0];
    if (!ac || !buf || !this.dry) return null;
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = buf; src.loop = true; g.gain.value = 0;
    src.connect(g).connect(this.dry);
    src.start(0, Math.random() * buf.duration);
    return { src, g };
  }

  private startLoops(): void {
    const ac = this.ac;
    if (!ac || this.engineSrc) return;
    const e = this.loop('engineLoop');
    if (e) {
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1200;
      e.src.disconnect();
      e.src.connect(lp).connect(e.g);
      this.engineSrc = { src: e.src, g: e.g, lp };
    }
    for (const n of ['ambPort', 'ambBar', 'ambShip'] as Loop[]) {
      const a = this.loop(n);
      if (a) this.amb.set(n, a);
    }
  }

  /**
   * The pilot's engine: `throttle` 0..1.5 (boost above 1), `length` the hull length (big
   * ships rumble lower). Call every frame; pass a throttle of -1 to silence it (in port).
   */
  engine(throttle: number, length: number): void {
    const e = this.engineSrc, ac = this.ac;
    if (!e || !ac) return;
    const t = ac.currentTime;
    if (throttle < 0) { e.g.gain.setTargetAtTime(0, t, 0.1); return; }
    const th = clamp(throttle, 0, 1.5);
    const size = clamp(1.08 - Math.log2(Math.max(20, length) / 20) * 0.09, 0.55, 1.08);
    e.src.playbackRate.setTargetAtTime(size * (0.82 + th * 0.32), t, 0.15);
    e.lp.frequency.setTargetAtTime(700 + th * 2600, t, 0.12);
    e.g.gain.setTargetAtTime(0.08 + th * 0.16, t, 0.12);
  }

  /** The bed of sound for where the pilot is (space itself is left quiet). */
  ambience(mode: Ambience): void {
    if (mode === this.ambMode) return;
    this.ambMode = mode;
    this.applyAmbience();
  }

  private applyAmbience(): void {
    const ac = this.ac;
    if (!ac) return;
    const want: Record<Loop, number> = { engineLoop: 0, ambPort: this.ambMode === 'port' ? 0.32 : 0, ambBar: this.ambMode === 'bar' ? 0.38 : 0, ambShip: this.ambMode === 'ship' ? 0.34 : 0 };
    for (const [n, a] of this.amb) a.g.gain.setTargetAtTime(want[n], ac.currentTime, 0.6);
  }

  /**
   * A talking head's chatter: call every frame it is drawn, with its voice (1 = middle pitch;
   * small and quick species higher, big ones lower) and whether its mouth is moving. While it
   * talks it says a short made-up syllable every tenth of a second or so, each one a slice of
   * the babble recordings at that voice's pitch.
   */
  chatter(who: object, voice: number, talking: boolean): void {
    const ac = this.ac, dry = this.dry;
    if (!talking || !ac || !dry || this.off || ac.state !== 'running') return;
    const now = ac.currentTime, next = this.talkers.get(who) ?? 0;
    if (now < next) return;
    // Syllables come at the voice's own pace (higher voices a touch quicker).
    this.talkers.set(who, now + (0.085 + Math.random() * 0.05) / Math.sqrt(voice));
    const g = ac.createGain();
    g.connect(dry);
    const len = 0.07 + Math.random() * 0.05;
    const rate = voice * (0.9 + Math.random() * 0.2);
    const bufs = this.buffers.get('babble');
    const t = now + 0.005;
    if (bufs && bufs.length) {
      const buf = bufs[Math.floor(Math.random() * bufs.length)];
      const spots = this.loudSpots(buf);
      const at = spots.length ? spots[Math.floor(Math.random() * spots.length)] : Math.random() * Math.max(0, buf.duration - len);
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      src.connect(g);
      // A short fade at each end so the cut never clicks.
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.34, t + 0.008);
      g.gain.setValueAtTime(0.34, t + len / rate - 0.018);
      g.gain.linearRampToValueAtTime(0, t + len / rate);
      src.start(t, at, len);
    } else {
      // Until the recordings load: a little gliding chirp.
      const o = ac.createOscillator();
      o.type = 'triangle';
      const f = 520 * rate;
      o.frequency.setValueAtTime(f * (0.85 + Math.random() * 0.3), t);
      o.frequency.exponentialRampToValueAtTime(f * (0.8 + Math.random() * 0.5), t + len);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g);
      o.start(t);
      o.stop(t + len + 0.02);
    }
    window.setTimeout(() => { try { g.disconnect(); } catch { /* gone */ } }, 600);
  }

  /** Start times (seconds) of the loud 10 ms stretches of a babble recording. */
  private loudSpots(buf: AudioBuffer): number[] {
    let spots = this.syllables.get(buf);
    if (spots) return spots;
    const d = buf.getChannelData(0), hop = Math.floor(buf.sampleRate * 0.01), n = Math.floor(d.length / hop);
    const env = new Float32Array(n);
    let max = 0;
    for (let i = 0; i < n; i++) {
      let e = 0;
      for (let j = i * hop; j < (i + 1) * hop; j++) e += d[j] * d[j];
      env[i] = Math.sqrt(e / hop);
      if (env[i] > max) max = env[i];
    }
    spots = [];
    for (let i = 0; i < n - 12; i++) if (env[i] > max * 0.3 && (i === 0 || env[i - 1] <= env[i])) spots.push((i * hop) / buf.sampleRate);
    this.syllables.set(buf, spots);
    return spots;
  }
}

/**
 * Where a take's attack is: the first moment its loudness (in 2 ms slices, over its first half second)
 * reaches half its peak. Most takes hit within a few milliseconds; one laser take swells for 160 ms.
 */
export function attackOf(b: AudioBuffer): number {
  const d = b.getChannelData(0), hop = Math.max(1, Math.round(b.sampleRate * 0.002));
  const n = Math.min(Math.floor(d.length / hop), Math.round(0.5 / 0.002)), env: number[] = [];
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) e += d[j] * d[j];
    env.push(e);
    if (e > peak) peak = e;
  }
  // (Half the loudness is a quarter of the energy.)
  const i = env.findIndex((e) => e >= peak * 0.25);
  return i > 0 ? i * hop / b.sampleRate : 0;
}

/** The one sound engine. In the headless tools it exists but never opens an audio context. */
export const sound = new Engine();

/** Ask for a sound. Safe to call from anywhere, any number of times a frame. */
export function sfx(name: SfxName, o?: SfxOpts): void {
  sound.tap?.(name, o ?? {});
  sound.watch?.(name, o ?? {});
  sound.play(name, o);
}

/**
 * Debug: render one effect offline and report how loud and how long it is (peak and RMS,
 * 0..1, before the master volume), so the mix can be checked without ears.
 */
export async function measure(name: SfxName, size = 20): Promise<{ peak: number; rms: number; seconds: number }> {
  const rate = 44100, oc = new OfflineAudioContext(1, rate * 4, rate);
  const n = rate * 2, buf = oc.createBuffer(1, n, rate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  RECIPES[name]({ ac: oc as unknown as AudioContext, out: oc.destination, t: 0.01, p: 1, size, noise: buf });
  const out = (await oc.startRendering()).getChannelData(0);
  let peak = 0, sum = 0, last = 0;
  for (let i = 0; i < out.length; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
    sum += a * a;
    if (a > 0.003) last = i;
  }
  return { peak, rms: Math.sqrt(sum / Math.max(1, last)), seconds: last / rate };
}
