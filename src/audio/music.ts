/**
 * Music: electro-funk, sequenced and synthesized live in Web Audio (a MIDI-style score played by
 * the game's own instruments), so every song shares one clock.
 *
 * ONE TRANSPORT. Everything runs at BPM on a single clock started once (the first key or click).
 * Songs are not files with their own timing: each is a function that, for every sixteenth of
 * every bar, says what its instruments play. The scheduler asks every song that is sounding,
 * a little ahead of time, and schedules the notes on the audio clock to the sample.
 *
 * ONE KEY. Every song has its own chords and form, all in A minor (combat in its darker Phrygian
 * mode), so the one bar two songs overlap during a change never fights.
 *
 * CHANGES ON THE BAR LINE. When the scene changes, the song playing finishes its bar and the new
 * one starts on the next downbeat at full strength: a clean swap, no fade, and the beat never
 * stumbles because there is only one.
 *
 * The positions the intro animates against come from the same clock (`music.pos()`), corrected
 * for the output latency, so what is seen lands on what is heard.
 */

export const BPM = 116;
const SPB = 60 / BPM;           // seconds per beat
const STEP = SPB / 4;           // a sixteenth
const BAR = SPB * 4;
/** How far ahead notes are scheduled, and how often the scheduler looks. */
const AHEAD = 0.16, TICK = 25;

export type Song = 'title' | 'flight' | 'combat' | 'port' | 'bar' | 'boarding';

// ---- harmony -------------------------------------------------------------------------------------

/** A chord: the bass root (octave 1-2) and the voicing the keys play (MIDI note numbers). */
export interface Chord { root: number; tones: number[] }

const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);

// ---- drum kits: each song has its own -----------------------------------------------------------------

interface Kit {
  /** Kick: start and end pitch (Hz), sweep time, body decay, level, beater click, saturation. */
  kick: { f0: number; f1: number; sweep: number; decay: number; gain: number; click: number; drive: boolean };
  /** Hats: high-pass (Hz), closed length and level, open length and level. */
  hat: { hp: number; len: number; gain: number; openLen: number; openGain: number };
  /** Clap: the band its noise sits in (Hz). */
  clap: number;
  /** Bass: its two waves (the second may be none), filter resonance, sub level, and whether it growls. */
  bass: { a: OscillatorType; b: OscillatorType | null; q: number; sub: number; growl: boolean };
  /** The wave the chord stabs are built from. */
  stab: OscillatorType;
}
const KITS: Record<Song, Kit> = {
  title: { kick: { f0: 165, f1: 48, sweep: 0.1, decay: 0.42, gain: 0.85, click: 0.25, drive: false }, hat: { hp: 8000, len: 0.04, gain: 0.3, openLen: 0.26, openGain: 0.36 }, clap: 1500, bass: { a: 'sawtooth', b: 'square', q: 7, sub: 0.9, growl: true }, stab: 'sawtooth' },
  flight: { kick: { f0: 140, f1: 50, sweep: 0.12, decay: 0.38, gain: 0.75, click: 0.08, drive: false }, hat: { hp: 7000, len: 0.03, gain: 0.24, openLen: 0.2, openGain: 0.28 }, clap: 1300, bass: { a: 'triangle', b: 'sine', q: 2, sub: 0.8, growl: false }, stab: 'triangle' },
  port: { kick: { f0: 185, f1: 55, sweep: 0.06, decay: 0.26, gain: 0.85, click: 0.32, drive: false }, hat: { hp: 9500, len: 0.045, gain: 0.34, openLen: 0.22, openGain: 0.32 }, clap: 1700, bass: { a: 'square', b: 'sawtooth', q: 10, sub: 0.6, growl: false }, stab: 'square' },
  bar: { kick: { f0: 120, f1: 48, sweep: 0.1, decay: 0.3, gain: 0.6, click: 0.05, drive: false }, hat: { hp: 3200, len: 0.075, gain: 0.2, openLen: 0.25, openGain: 0.2 }, clap: 1100, bass: { a: 'triangle', b: null, q: 1, sub: 0.5, growl: false }, stab: 'triangle' },
  boarding: { kick: { f0: 210, f1: 58, sweep: 0.05, decay: 0.2, gain: 0.8, click: 0.45, drive: false }, hat: { hp: 10000, len: 0.015, gain: 0.32, openLen: 0.12, openGain: 0.22 }, clap: 1900, bass: { a: 'square', b: null, q: 5, sub: 1, growl: true }, stab: 'sawtooth' },
  combat: { kick: { f0: 130, f1: 36, sweep: 0.14, decay: 0.75, gain: 0.95, click: 0.18, drive: true }, hat: { hp: 6000, len: 0.03, gain: 0.26, openLen: 0.3, openGain: 0.3 }, clap: 1100, bass: { a: 'sawtooth', b: 'sawtooth', q: 6, sub: 1, growl: true }, stab: 'sawtooth' },
};

// ---- one song's sound: drums straight to its bus, the rest through a sidechain duck ------------------

interface Bus { gain: GainNode; filter: BiquadFilterNode; duck: GainNode; startBar: number; until: number }

class Instruments {
  private noise: AudioBuffer;
  private growl: Float32Array<ArrayBuffer>;
  private lastLead = 0;
  /** The kit the current song plays (set for every step). */
  kit: Kit = KITS.title;
  /** Audio times of the hi-hats scheduled lately (the pilot's guns fire on them). */
  readonly hats: number[] = [];

  constructor(private ac: AudioContext) {
    const n = ac.sampleRate * 2, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noise = b;
    // A soft-clipping curve the bass goes through for its growl.
    const c = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 511.5) - 1; c[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); }
    this.growl = c;
  }

  private env(t: number, a: number, peak: number, d: number, sustain = 0.0001): GainNode {
    const g = this.ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain), t + a + d);
    return g;
  }

  private noiseSrc(t: number, dur: number): AudioBufferSourceNode {
    const s = this.ac.createBufferSource();
    s.buffer = this.noise;
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
    return s;
  }

  kick(bus: Bus, t: number, v = 1): void {
    const K = this.kit.kick;
    const ac = this.ac, o = ac.createOscillator(), g = this.env(t, 0.002, K.gain * v, K.decay);
    o.type = 'sine';
    o.frequency.setValueAtTime(K.f0, t);
    o.frequency.exponentialRampToValueAtTime(K.f1, t + K.sweep);
    if (K.drive) {
      // A saturated, heavier kick: the body through the soft clipper.
      const sh = ac.createWaveShaper();
      sh.curve = this.growl;
      o.connect(sh).connect(g);
    } else o.connect(g);
    g.connect(bus.gain);
    o.start(t); o.stop(t + K.decay + 0.1);
    // The beater: a short bright tick on top.
    const n = this.noiseSrc(t, 0.012), f = ac.createBiquadFilter(), ng = this.env(t, 0.001, K.click * v, 0.012);
    f.type = 'highpass'; f.frequency.value = 2500;
    n.connect(f).connect(ng).connect(bus.gain);
    // Pump: everything on the duck dips under the kick and swells back.
    bus.duck.gain.setValueAtTime(0.32, t);
    bus.duck.gain.setTargetAtTime(1, t + 0.03, 0.085);
  }

  clap(bus: Bus, t: number, v = 1): void {
    const ac = this.ac, n = this.noiseSrc(t, 0.3), f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'bandpass'; f.frequency.value = this.kit.clap; f.Q.value = 0.9;
    // Three hands, then the room.
    g.gain.setValueAtTime(0.0001, t);
    for (let k = 0; k < 3; k++) { g.gain.setValueAtTime(0.75 * v, t + k * 0.011); g.gain.exponentialRampToValueAtTime(0.12 * v, t + k * 0.011 + 0.009); }
    g.gain.setValueAtTime(0.5 * v, t + 0.034);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    n.connect(f).connect(g).connect(bus.gain);
  }

  snare(bus: Bus, t: number, v = 1): void {
    const ac = this.ac, n = this.noiseSrc(t, 0.2), f = ac.createBiquadFilter(), g = this.env(t, 0.001, 0.55 * v, 0.16);
    f.type = 'bandpass'; f.frequency.value = 2100; f.Q.value = 0.7;
    n.connect(f).connect(g).connect(bus.gain);
    const o = ac.createOscillator(), og = this.env(t, 0.001, 0.4 * v, 0.08);
    o.type = 'triangle'; o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    o.connect(og).connect(bus.gain); o.start(t); o.stop(t + 0.12);
  }

  rim(bus: Bus, t: number, v = 1): void {
    const ac = this.ac, o = ac.createOscillator(), g = this.env(t, 0.001, 0.3 * v, 0.04);
    o.type = 'square'; o.frequency.value = 1700;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 3;
    o.connect(f).connect(g).connect(bus.gain); o.start(t); o.stop(t + 0.06);
  }

  hat(bus: Bus, t: number, v = 1, open = false): void {
    this.hats.push(t);
    if (this.hats.length > 96) this.hats.shift();
    const H = this.kit.hat;
    const ac = this.ac, len = open ? H.openLen : H.len, n = this.noiseSrc(t, len), f = ac.createBiquadFilter(), g = this.env(t, 0.001, (open ? H.openGain : H.gain) * v, len);
    f.type = 'highpass'; f.frequency.value = open ? H.hp * 0.85 : H.hp;
    n.connect(f).connect(g).connect(bus.gain);
  }

  crash(bus: Bus, t: number, v = 1): void {
    const ac = this.ac, n = this.noiseSrc(t, 1.9), f = ac.createBiquadFilter(), g = this.env(t, 0.002, 0.3 * v, 1.8);
    f.type = 'highpass'; f.frequency.value = 4200;
    n.connect(f).connect(g).connect(bus.gain);
  }

  /** A rising sweep of noise and pitch into a downbeat at t + dur. */
  riser(bus: Bus, t: number, dur: number, v = 1): void {
    const ac = this.ac, n = this.noiseSrc(t, dur), f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'bandpass'; f.Q.value = 2.5;
    f.frequency.setValueAtTime(350, t); f.frequency.exponentialRampToValueAtTime(9000, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * v, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    n.connect(f).connect(g).connect(bus.gain);
    const o = ac.createOscillator(), og = ac.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(880, t + dur);
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.05 * v, t + dur); og.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    o.connect(og).connect(bus.gain); o.start(t); o.stop(t + dur + 0.05);
  }

  /** The drop: a deep sub boom under the downbeat. */
  boom(bus: Bus, t: number): void {
    const o = this.ac.createOscillator(), g = this.env(t, 0.003, 0.8, 1.3);
    o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(30, t + 1.1);
    o.connect(g).connect(bus.gain); o.start(t); o.stop(t + 1.4);
  }

  /** Funk synth bass: saw and square through a snapping filter, a sine sub, a little growl. */
  bass(bus: Bus, t: number, m: number, dur: number, v = 1, bright = 0.5): void {
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'lowpass'; f.Q.value = 7;
    const top = 260 + bright * 2600;
    f.frequency.setValueAtTime(top, t);
    f.frequency.exponentialRampToValueAtTime(180, t + Math.max(0.06, dur * 0.8));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.42 * v, t + 0.004);
    g.gain.setValueAtTime(0.42 * v, t + dur * 0.85);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);
    const B = this.kit.bass;
    f.Q.value = B.q;
    for (const [type, det] of (B.b ? [[B.a, -6], [B.b, 6]] : [[B.a, 0]]) as [OscillatorType, number][]) {
      const o = ac.createOscillator();
      o.type = type; o.frequency.value = hz(m); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.06);
    }
    const sub = ac.createOscillator(), sg = ac.createGain();
    sub.type = 'sine'; sub.frequency.value = hz(m - 12); sg.gain.value = B.sub;
    sub.connect(sg).connect(g); sub.start(t); sub.stop(t + dur + 0.06);
    f.connect(g);
    // Through a soft clipper (for the songs whose bass growls) into the pumped part of the mix.
    if (B.growl) {
      const sh = ac.createWaveShaper();
      sh.curve = this.growl;
      g.connect(sh).connect(bus.duck);
    } else g.connect(bus.duck);
  }

  /** Chopped filter-disco chord stab: detuned saws per note through a closing filter. */
  stab(bus: Bus, t: number, notes: number[], dur: number, v = 1, cutoff = 1800): void {
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'lowpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(cutoff * 1.8, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff * 0.6), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.085 * v, t + 0.003);
    g.gain.setValueAtTime(0.085 * v, t + dur);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
    for (const m of notes) for (const det of [-9, 9]) {
      const o = ac.createOscillator();
      o.type = this.kit.stab; o.frequency.value = hz(m); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.08);
    }
    f.connect(g).connect(bus.duck);
  }

  /** A slow, warm pad under everything. */
  pad(bus: Bus, t: number, notes: number[], dur: number, v = 1, cutoff = 900): void {
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.6;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05 * v, t + Math.min(0.6, dur * 0.4));
    g.gain.setValueAtTime(0.05 * v, t + dur * 0.8);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
    for (const m of notes) for (const det of [-12, 0, 12]) {
      const o = ac.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.5);
    }
    f.connect(g).connect(bus.duck);
  }

  /** Electric piano: two-operator FM, a bell on the attack mellowing into a round tone. */
  ep(bus: Bus, t: number, notes: number[], dur: number, v = 1): void {
    const ac = this.ac;
    for (const m of notes) {
      const f0 = hz(m), car = ac.createOscillator(), mod = ac.createOscillator(), mg = ac.createGain(), g = this.env(t, 0.004, 0.07 * v, dur + 0.4);
      car.type = 'sine'; car.frequency.value = f0;
      mod.type = 'sine'; mod.frequency.value = f0;
      mg.gain.setValueAtTime(f0 * 2.2, t);
      mg.gain.exponentialRampToValueAtTime(f0 * 0.25, t + 0.35);
      mod.connect(mg).connect(car.frequency);
      car.connect(g).connect(bus.duck);
      car.start(t); mod.start(t); car.stop(t + dur + 0.5); mod.stop(t + dur + 0.5);
    }
  }

  /** Clavinet-ish pluck: a bright, damped square. */
  clav(bus: Bus, t: number, m: number, v = 1): void {
    const ac = this.ac, o = ac.createOscillator(), hp = ac.createBiquadFilter(), lp = ac.createBiquadFilter(), g = this.env(t, 0.002, 0.09 * v, 0.13);
    o.type = 'square'; o.frequency.value = hz(m);
    hp.type = 'highpass'; hp.frequency.value = 500;
    lp.type = 'lowpass'; lp.Q.value = 5; lp.frequency.setValueAtTime(4200, t); lp.frequency.exponentialRampToValueAtTime(900, t + 0.12);
    o.connect(hp).connect(lp).connect(g).connect(bus.duck); o.start(t); o.stop(t + 0.18);
  }

  /** A resonant square arpeggio note (the combat drive). */
  arp(bus: Bus, t: number, m: number, v = 1, cutoff = 2000): void {
    const ac = this.ac, o = ac.createOscillator(), f = ac.createBiquadFilter(), g = this.env(t, 0.002, 0.08 * v, 0.11);
    o.type = 'square'; o.frequency.value = hz(m);
    f.type = 'lowpass'; f.Q.value = 11; f.frequency.setValueAtTime(cutoff, t); f.frequency.exponentialRampToValueAtTime(Math.max(250, cutoff * 0.3), t + 0.1);
    o.connect(f).connect(g).connect(bus.duck); o.start(t); o.stop(t + 0.15);
  }

  /**
   * The robot voice: a saw and a square sliding into each note, through two vowel formants that
   * move from "oh" to "ah" across the note, with a little vibrato. Daft Punk's vocoder, more or less.
   */
  lead(bus: Bus, t: number, m: number, dur: number, v = 1): void {
    const ac = this.ac, f = hz(m), from = this.lastLead ? hz(this.lastLead) : f;
    this.lastLead = m;
    const mix = ac.createGain(), g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.11 * v, t + 0.012);
    g.gain.setValueAtTime(0.11 * v, t + dur * 0.9);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.07);
    const vib = ac.createOscillator(), vg = ac.createGain();
    vib.frequency.value = 5.5; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.012, t + Math.min(dur, 0.3));
    vib.connect(vg);
    for (const [type, det] of [['sawtooth', -5], ['square', 7]] as [OscillatorType, number][]) {
      const o = ac.createOscillator();
      o.type = type; o.detune.value = det;
      o.frequency.setValueAtTime(from, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.045);
      vg.connect(o.frequency);
      o.connect(mix); o.start(t); o.stop(t + dur + 0.1);
    }
    vib.start(t); vib.stop(t + dur + 0.1);
    for (const [a, b, q, gain] of [[420, 760, 7, 1], [1050, 1250, 9, 0.7], [2500, 2700, 10, 0.35]]) {
      const bp = ac.createBiquadFilter(), bg = ac.createGain();
      bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(a, t); bp.frequency.linearRampToValueAtTime(b, t + Math.min(dur, 0.25));
      bg.gain.value = gain * 2.2;
      mix.connect(bp).connect(bg).connect(g);
    }
    g.connect(bus.duck);
  }

  /**
   * The reese: two saws a quarter-tone apart beating against each other through a growling filter,
   * with a clean sine an octave under it. The danger bass.
   */
  reese(bus: Bus, t: number, m: number, dur: number, v = 1, cutoff = 700): void {
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain(), sh = ac.createWaveShaper();
    f.type = 'lowpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(cutoff * 2.2, t);
    f.frequency.exponentialRampToValueAtTime(cutoff, t + Math.min(dur, 0.12));
    sh.curve = this.growl;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.4 * v, t + 0.006);
    g.gain.setValueAtTime(0.4 * v, t + Math.max(0.01, dur * 0.9));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    for (const det of [-24, 24]) {
      const o = ac.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.08);
    }
    f.connect(sh).connect(g);
    const sub = ac.createOscillator(), sg = ac.createGain();
    sub.type = 'sine'; sub.frequency.value = hz(m - 12); sg.gain.value = 0.85;
    sub.connect(sg).connect(g); sub.start(t); sub.stop(t + dur + 0.08);
    g.connect(bus.duck);
  }

  /** A tom: a pitched thump with a little skin noise. */
  tom(bus: Bus, t: number, m: number, v = 1): void {
    const ac = this.ac, o = ac.createOscillator(), g = this.env(t, 0.002, 0.75 * v, 0.38);
    o.type = 'sine';
    o.frequency.setValueAtTime(hz(m) * 1.7, t);
    o.frequency.exponentialRampToValueAtTime(hz(m), t + 0.12);
    o.connect(g).connect(bus.gain); o.start(t); o.stop(t + 0.45);
    const n = this.noiseSrc(t, 0.05), f = ac.createBiquadFilter(), ng = this.env(t, 0.001, 0.2 * v, 0.05);
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
    n.connect(f).connect(ng).connect(bus.gain);
  }

  /** Brass: two saws through a filter that opens on the attack, with a late vibrato. */
  horn(bus: Bus, t: number, m: number, dur: number, v = 1, bright = 1): void {
    const ac = this.ac, f = ac.createBiquadFilter(), g = ac.createGain(), fr = hz(m);
    f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(260, t);
    f.frequency.exponentialRampToValueAtTime(500 + 2400 * bright, t + 0.05);
    f.frequency.exponentialRampToValueAtTime(350 + 1300 * bright, t + 0.05 + Math.min(0.3, dur));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.11 * v, t + 0.02);
    g.gain.setValueAtTime(0.1 * v, t + Math.max(0.03, dur * 0.85));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
    const vib = ac.createOscillator(), vg = ac.createGain();
    vib.frequency.value = 5.2; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(fr * 0.008, t + Math.min(dur, 0.4));
    vib.connect(vg); vib.start(t); vib.stop(t + dur + 0.1);
    for (const det of [-7, 7]) {
      const o = ac.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = fr; o.detune.value = det;
      vg.connect(o.frequency);
      o.connect(f); o.start(t); o.stop(t + dur + 0.1);
    }
    f.connect(g).connect(bus.duck);
  }

  /** A soft mallet pluck (the flight song's floating arpeggios). */
  pluck(bus: Bus, t: number, m: number, v = 1): void {
    const ac = this.ac, g = this.env(t, 0.002, 0.075 * v, 0.42);
    const a = ac.createOscillator(), b = ac.createOscillator(), bg = ac.createGain();
    a.type = 'triangle'; a.frequency.value = hz(m);
    b.type = 'sine'; b.frequency.value = hz(m + 19); bg.gain.setValueAtTime(0.35, t); bg.gain.exponentialRampToValueAtTime(0.01, t + 0.12);
    a.connect(g); b.connect(bg).connect(g);
    g.connect(bus.duck);
    a.start(t); b.start(t); a.stop(t + 0.5); b.stop(t + 0.2);
  }

  /** A glassy FM bell: a bright strike that rings down to a pure tone. */
  bell(bus: Bus, t: number, m: number, dur: number, v = 1): void {
    const ac = this.ac, f0 = hz(m), car = ac.createOscillator(), mod = ac.createOscillator(), mg = ac.createGain();
    const ring = Math.max(0.6, dur + 0.5), g = this.env(t, 0.002, 0.075 * v, ring);
    car.type = 'sine'; car.frequency.value = f0;
    mod.type = 'sine'; mod.frequency.value = f0 * 3.5;
    mg.gain.setValueAtTime(f0 * 3.2, t);
    mg.gain.exponentialRampToValueAtTime(f0 * 0.15, t + 0.7);
    mod.connect(mg).connect(car.frequency);
    // A quiet octave above for air.
    const oct = ac.createOscillator(), og = this.env(t, 0.002, 0.018 * v, ring * 0.5);
    oct.type = 'sine'; oct.frequency.value = f0 * 2;
    car.connect(g); oct.connect(og);
    g.connect(bus.duck); og.connect(bus.duck);
    car.start(t); mod.start(t); oct.start(t);
    car.stop(t + ring + 0.1); mod.stop(t + ring + 0.1); oct.stop(t + ring * 0.5 + 0.1);
  }

  /** A bongo: high or low skin. */
  bongo(bus: Bus, t: number, high: boolean, v = 1): void {
    const ac = this.ac, o = ac.createOscillator(), g = this.env(t, 0.001, 0.32 * v, high ? 0.09 : 0.14);
    const f0 = high ? 420 : 280;
    o.type = 'sine'; o.frequency.setValueAtTime(f0 * 1.25, t); o.frequency.exponentialRampToValueAtTime(f0, t + 0.03);
    o.connect(g).connect(bus.gain); o.start(t); o.stop(t + 0.2);
  }

}

// ---- the songs ---------------------------------------------------------------------------------------
//
// Each scene has its own song: its own chords, bass lines, rhythms, instruments and melodies, laid
// out in sections over a long cycle, so it takes minutes before anything repeats exactly. They all
// run on the one clock, so any can follow any on a bar line.
//
// Notation. Patterns are strings of sixteenths: X accent, x hit, o ghost, . rest. Bass lines and
// melodies are "step:value:length:velocity" lists, bars separated by |; a bass value is an interval
// above the chord's root, a melody value a MIDI note. A song's form is a list of sections.

/** One sixteenth of one song: where it is (bar, section) and what it plays with. */
interface Cue {
  k: Instruments; bus: Bus; bar: number; local: number; s: number; t: number; c: Chord; next: Chord;
  /** Section name, bar within it, its length, and how many times the whole form has come round. */
  sec: string; i: number; n: number; cycle: number;
  /** Still in the song's lead-in (the title's build). */
  intro: boolean;
}

interface SongDef { prog: Chord[]; intro?: number; form: [string, number][]; play: (q: Cue) => void }

type Ev = [number, number, number, number];
const ev = (src: string): Ev[] => (src.trim() ? src.trim().split(/\s+/).map((tok) => { const [a, b, c = '1', d = '1'] = tok.split(':'); return [+a, +b, +c, +d] as Ev; }) : []);
const bars = (src: string): Ev[][] => src.split('|').map(ev);
/** A drum pattern's velocity at step s (0 for a rest). */
const hit = (p: string, s: number): number => { const ch = p[s]; return ch === 'X' ? 1 : ch === 'x' ? 0.75 : ch === 'o' ? 0.4 : 0; };

function where(form: [string, number][], local: number): { name: string; i: number; n: number; cycle: number } {
  const total = form.reduce((a, f) => a + f[1], 0);
  const cycle = Math.floor(local / total);
  let r = local - cycle * total;
  for (const [name, n] of form) { if (r < n) return { name, i: r, n, cycle }; r -= n; }
  return { name: form[0][0], i: 0, n: form[0][1], cycle };
}

/** Play the notes of a bar-list at this step (`fn` gets the event). */
function each(list: Ev[][], bar: number, s: number, fn: (e: Ev) => void): void {
  for (const e of list[((bar % list.length) + list.length) % list.length]) if (e[0] === s) fn(e);
}

// Chords: a root (bass, octave 1-2) and the voicing the keys play.
const ch = (root: number, ...tones: number[]): Chord => ({ root, tones });

// ---- shared drum moves ----

/** A fill into the next section on the last bar: snare sixteenths rising, or toms. */
function fill(q: Cue, toms = false): void {
  const { k, bus, s, t } = q;
  if (s < 12) return;
  if (toms) k.tom(bus, t, [52, 48, 45, 40][s - 12], 0.9);
  else k.snare(bus, t, 0.45 + (s - 12) * 0.15);
}

/** The groove kit: kick, claps, hats, from patterns. */
function kit(q: Cue, kick: string, clap: string, hats: string, open: string, vel = 1): void {
  const { k, bus, s, t } = q;
  const kv = hit(kick, s), cv = hit(clap, s), hv = hit(hats, s), ov = hit(open, s);
  if (kv) k.kick(bus, t, kv * vel);
  if (cv) k.clap(bus, t, cv * 0.85 * vel);
  if (ov) k.hat(bus, t, ov * 0.8 * vel, true);
  else if (hv) k.hat(bus, t, hv * 0.55 * vel);
}

const FOUR = 'X...x...X...x...';

// ---- the title: an anthem with a big drop -------------------------------------------------------------

const T_PROG = [ch(45, 60, 64, 67, 71), ch(45, 60, 64, 67, 71), ch(41, 57, 60, 64, 67), ch(41, 57, 60, 64, 67),
  ch(36, 55, 59, 62, 64), ch(43, 59, 62, 64, 67), ch(38, 53, 57, 60, 64), ch(40, 56, 62, 67, 71)];
const T_BASS1 = ev('0:0:2:1 3:12:1:0.8 6:0:1:0.8 7:0:1:0.7 10:7:1:0.8 12:10:1:0.8 14:12:1:0.8');
const T_BASS2 = ev('0:0:1:1 2:12:1:0.7 4:0:1:0.9 6:12:1:0.7 7:0:1:0.8 8:7:1:0.9 10:12:1:0.7 11:10:1:0.7 12:0:1:0.9 14:12:1:0.7 15:7:1:0.7');
const T_HOOK1 = bars(`0:76:2 3:74:1 4:72:2 6:69:3 10:72:1 11:74:2 14:76:2 | 0:79:3 4:76:2 7:74:1 8:72:5 14:69:2 |
  0:72:2 3:72:1 4:74:2 6:76:4 11:74:1 12:72:3 | 0:71:2 3:74:2 6:79:3 10:76:2 13:74:3 |
  0:76:2 3:74:1 4:72:2 6:69:3 10:72:1 11:74:2 14:76:2 | 0:81:3 4:79:2 7:76:1 8:79:4 13:76:3 |
  0:77:2 3:76:1 4:74:2 6:72:3 10:74:2 13:76:3 | 0:76:3 4:74:1 5:71:2 8:68:4 13:71:3`);
const T_HOOK2 = bars(`0:81:2 2:79:1 3:76:2 6:79:2 8:76:1 9:74:1 10:72:2 12:74:4 | 0:76:4 6:72:1 7:74:1 8:76:2 11:79:2 14:76:2 |
  0:77:2 2:76:1 3:72:2 6:69:2 10:72:2 12:74:2 14:76:2 | 0:72:4 6:74:2 8:76:6 |
  0:81:2 2:79:1 3:76:2 6:79:2 8:76:1 9:74:1 10:72:2 12:74:4 | 0:79:2 3:81:1 4:84:3 8:81:2 11:79:2 14:76:2 |
  0:77:2 3:76:1 4:74:2 6:72:3 10:74:2 13:77:3 | 0:76:3 4:74:1 5:71:2 8:68:4 13:71:3`);

const TITLE: SongDef = {
  prog: T_PROG,
  intro: 2,
  form: [['drop', 8], ['hook', 8], ['break', 4], ['rise', 4], ['hook2', 8], ['groove', 8]],
  play(q) {
    const { k, bus, local, s, t, c, sec, i, n } = q;
    if (q.intro) {
      // The build: kick and hats come up through the filter; a snare roll and a riser into the drop.
      if (s % 4 === 0) k.kick(bus, t, 0.85);
      if (s % 2 === 0) k.hat(bus, t, 0.35 + local * 0.2);
      if (local === 1 && s >= 8) k.snare(bus, t, 0.25 + (s - 8) * 0.08);
      if (local === 1 && s >= 12) k.snare(bus, t + STEP / 2, 0.3 + (s - 12) * 0.08);
      if (local === 1 && s === 0) k.riser(bus, t, BAR);
      if (s === 0) k.pad(bus, t, c.tones, BAR, 0.8, 500 + local * 900);
      if (local === 0 && s === 0) {
        bus.filter.frequency.setValueAtTime(260, t);
        bus.filter.frequency.exponentialRampToValueAtTime(5200, t + BAR * 2);
      }
      return;
    }
    if (i === 0 && s === 0) {
      if (local === 2) { k.boom(bus, t); bus.filter.frequency.setValueAtTime(20000, t); }
      if (sec !== 'break') k.crash(bus, t, sec === 'drop' ? 1.1 : 0.7);
    }
    if (sec === 'break') {
      // Breakdown: no kick, the keys and a pad, the bass holding the root.
      if (s % 2 === 0) k.hat(bus, t, 0.25);
      if (s === 0) { k.pad(bus, t, c.tones, BAR, 0.9, 1100); k.bass(bus, t, c.root, BAR * 0.9, 0.7, 0.15); }
      if (s === 0 || s === 6 || s === 10) k.ep(bus, t, c.tones, STEP * (s === 0 ? 6 : 4), 0.9);
      return;
    }
    if (sec === 'rise') {
      if (s % 4 === 0) k.kick(bus, t, 0.9);
      if (i < 2 ? s % 4 === 2 : s % 2 === 0) k.snare(bus, t, 0.3 + (i * 16 + s) / 128);
      if (i === 3 && s === 0) k.riser(bus, t, BAR);
      if (s % 2 === 1) k.stab(bus, t, c.tones, STEP * 0.8, 0.7, 500 + (i * 16 + s) * 40);
      if (s === 0) k.bass(bus, t, c.root, BAR * 0.95, 0.8, 0.1 + i * 0.15);
      return;
    }
    kit(q, FOUR, '....x.......x...', 'xoxoxoxoxoxoxoxo', '..x...x...x...x.');
    const line = sec === 'hook2' ? T_BASS2 : T_BASS1;
    for (const [st, iv, len, v] of line) if (st === s) k.bass(bus, t, c.root + iv, len * STEP * 0.92, v, sec === 'drop' ? 0.75 : 0.6);
    const stabs = sec === 'hook2' ? 'x..x..x...x..x.x' : '...X..x...X..x..';
    const sv = hit(stabs, s);
    if (sv) k.stab(bus, t, c.tones, STEP * 1.5, sv, sec === 'groove' ? 1500 : 2400);
    if (sec === 'hook') each(T_HOOK1, i, s, ([, m, len]) => k.lead(bus, t, m, len * STEP * 0.95));
    if (sec === 'hook2') {
      each(T_HOOK2, i, s, ([, m, len]) => k.lead(bus, t, m, len * STEP * 0.95));
      if (s === 8) k.ep(bus, t, c.tones, STEP * 6, 0.6);
    }
    if (sec === 'groove' && s % 4 === 2) k.clav(bus, t, c.tones[(i + s) % 4] + 12, 0.7);
    if (i === n - 1) fill(q);
  },
};

// ---- flying: mellow, floating -------------------------------------------------------------------------

const F_PROG = [ch(38, 53, 57, 60, 64), ch(38, 53, 57, 60, 64), ch(43, 53, 59, 64, 69), ch(43, 53, 59, 64, 69),
  ch(36, 52, 55, 59, 62), ch(36, 52, 55, 59, 62), ch(45, 55, 60, 62, 67), ch(45, 55, 60, 62, 67)];
const F_BASS1 = ev('0:0:3:1 3:7:1:0.6 4:12:2:0.8 7:0:1:0.6 8:0:3:0.9 11:7:1:0.6 12:10:2:0.8 14:12:2:0.7');
const F_BASS2 = ev('0:0:2:1 2:12:1:0.6 3:0:1:0.7 6:7:2:0.8 8:0:1:0.9 9:12:1:0.6 10:10:2:0.8 12:7:1:0.7 14:5:1:0.6 15:7:1:0.7');
const F_LEAD1 = bars(`0:69:4 6:72:2 8:74:6 | 0:72:2 2:69:2 4:67:4 10:65:2 12:67:4 | 0:71:4 6:74:2 8:76:6 | 0:74:2 2:71:2 4:69:4 10:67:6 |
  0:67:4 6:71:2 8:72:6 | 0:74:3 4:72:2 6:71:2 8:67:8 | 0:69:4 6:72:2 8:76:6 | 0:74:2 2:72:2 4:69:12`);
const F_LEAD2 = bars(`0:76:2 3:74:1 4:72:2 6:69:2 8:72:2 10:74:4 | 0:77:4 6:76:2 8:74:2 10:72:6 | 0:79:2 3:76:1 4:74:2 6:71:2 8:74:2 10:76:4 | 0:79:4 6:81:2 8:79:8 |
  0:76:2 3:74:1 4:72:2 6:71:2 8:67:2 10:71:4 | 0:72:4 6:74:2 8:76:8 | 0:76:2 3:77:1 4:76:2 6:72:2 8:69:2 10:72:4 | 0:71:4 6:72:2 8:69:8`);

const FLIGHT: SongDef = {
  prog: F_PROG,
  form: [['groove', 8], ['glide', 8], ['lead', 8], ['space', 4], ['lift', 4], ['full', 8], ['coast', 8]],
  play(q) {
    const { k, bus, s, t, c, sec, i, n, local } = q;
    const breathe = 900 + 700 * (0.5 + 0.5 * Math.sin((local * 16 + s) * (Math.PI / 64)));
    if (sec === 'space') {
      if (s % 2 === 0) k.hat(bus, t, s % 4 === 2 ? 0.3 : 0.15);
      if (s === 0 && i % 2 === 0) { k.pad(bus, t, c.tones, BAR * 2, 1, 900); k.bass(bus, t, c.root, BAR * 1.9, 0.6, 0.1); }
      if (s === 0 || s === 10) k.ep(bus, t, c.tones.slice(1), STEP * 5, 0.7);
      if (s % 4 === 3) k.pluck(bus, t, c.tones[(s + i) % 4] + 24, 0.5);
      return;
    }
    if (sec === 'lift') {
      if (i >= 1 && s % 4 === 0) k.kick(bus, t, 0.8);
      if (i >= 2 && (i === 3 ? s % 2 === 0 : s % 4 === 2)) k.snare(bus, t, 0.25 + (i * 16 + s) / 110);
      if (i === 3 && s === 0) k.riser(bus, t, BAR, 0.7);
      if (s % 2 === 0) k.pluck(bus, t, c.tones[(s / 2) % 4] + 12, 0.6);
      if (s === 0) k.bass(bus, t, c.root, BAR * 0.95, 0.7, 0.15);
      return;
    }
    if (i === 0 && s === 0 && sec === 'full') k.crash(bus, t, 0.7);
    kit(q, FOUR, sec === 'full' ? '....x.......x...' : '................', sec === 'groove' ? '..x...x...x...x.' : 'o.x.o.x.o.x.o.xo', sec === 'coast' ? '' : '..x...x...x...x.', 0.9);
    if (sec !== 'full' && (s === 4 || s === 12)) k.rim(bus, t, 0.6);
    const line = sec === 'full' ? F_BASS2 : F_BASS1;
    for (const [st, iv, len, v] of line) if (st === s) k.bass(bus, t, c.root + iv, len * STEP * 0.92, v, 0.32);
    if (hit('..x...x...x..x..', s) && sec !== 'coast') k.stab(bus, t, c.tones, STEP * 1.3, 0.75, breathe);
    if (sec === 'glide' || sec === 'full' || (sec === 'coast' && i % 2 === 0)) {
      const order = [0, 1, 2, 3, 2, 1, 3, 2];
      if (s % 2 === 0) k.pluck(bus, t, c.tones[order[(s / 2) % 8]] + 12, s % 4 === 0 ? 0.7 : 0.5);
    }
    if (s === 0 && i % 4 === 0) k.pad(bus, t, c.tones.map((m) => m - 12), BAR * 4, 0.6, 700);
    if (sec === 'lead') each(F_LEAD1, i, s, ([, m, len]) => k.bell(bus, t, m + 12, len * STEP, 0.9));
    if (sec === 'full') each(F_LEAD2, i, s, ([, m, len]) => k.bell(bus, t, m + 12, len * STEP, 1));
    if (i === n - 1 && sec !== 'coast') fill(q);
  },
};

// ---- in port: disco ---------------------------------------------------------------------------------

const P_PROG = [ch(41, 53, 57, 60, 64), ch(40, 55, 59, 62, 64), ch(38, 53, 57, 60, 62), ch(36, 52, 55, 59, 60),
  ch(41, 53, 57, 60, 64), ch(40, 55, 59, 62, 64), ch(38, 53, 57, 60, 62), ch(40, 56, 59, 62, 64)];
const P_HOOK = bars(`0:72:2 2:72:1 3:69:2 6:72:2 8:74:2 10:72:1 11:69:3 | 0:71:2 2:71:1 3:67:2 6:71:2 8:72:2 10:71:1 11:67:3 |
  0:69:2 2:69:1 3:65:2 6:69:2 8:72:2 10:74:2 12:72:4 | 0:67:6 8:64:2 10:67:2 12:72:4 |
  0:72:2 2:72:1 3:69:2 6:72:2 8:74:2 10:72:1 11:69:3 | 0:71:2 2:71:1 3:67:2 6:71:2 8:72:2 10:71:1 11:67:3 |
  0:69:2 2:72:2 4:74:2 6:77:2 8:76:4 12:74:4 | 0:76:6 8:71:2 10:68:2 12:71:4`);
const CLAV_A = [0, -1, 2, 1, -1, 3, -1, 2, 0, -1, 2, 1, 3, -1, 2, -1];
const CLAV_B = [3, -1, 2, -1, 1, 2, -1, 0, 3, -1, 2, 3, -1, 1, 0, -1];

const PORT: SongDef = {
  prog: P_PROG,
  form: [['intro', 4], ['strut', 8], ['clav', 8], ['hook', 8], ['strings', 8], ['break', 4], ['hook2', 8]],
  play(q) {
    const { k, bus, s, t, c, next, sec, i, n } = q;
    if (sec === 'break') {
      // Bongos and bass, the clav filtered behind them; the kick back for the last two bars.
      if (hit('X..x..X.x.x..x..', s)) k.bongo(bus, t, s % 3 === 0, hit('X..x..X.x.x..x..', s));
      if (i >= 2 && s % 4 === 0) k.kick(bus, t, 0.8);
      if (s % 2 === 0) k.bass(bus, t, c.root + (s % 4 === 2 ? 12 : 0), STEP * 1.5, 0.75, 0.4);
      if (CLAV_A[s] >= 0) k.clav(bus, t, c.tones[CLAV_A[s]] + 12, 0.45);
      if (i === n - 1) fill(q);
      return;
    }
    kit(q, FOUR, sec === 'intro' ? '' : '....x.......x...', 'xxxxxxxxxxxxxxxx', '..X...X...X...X.', sec === 'intro' ? 0.8 : 1);
    if (sec !== 'intro' && (s === 4 || s === 12)) k.snare(bus, t, 0.35);
    if ((sec === 'strut' || sec === 'hook' || sec === 'hook2') && s % 2 === 1) k.hat(bus, t, 0.55, false);
    if (i === 0 && s === 0 && sec !== 'intro') k.crash(bus, t, 0.6);
    // Octave disco bass, a walk into the next chord at the end of the bar.
    if (s % 2 === 0) k.bass(bus, t, c.root + (s % 4 === 2 ? 12 : 0), STEP * 1.5, s % 4 === 0 ? 1 : 0.75, 0.55);
    if (s === 15) k.bass(bus, t, next.root + (next.root > c.root ? -1 : 1), STEP * 0.8, 0.7, 0.5);
    if (sec === 'strut' || sec === 'hook' || sec === 'hook2') {
      const hv = hit(sec === 'hook2' ? '..x...x...x.x...' : 'x.....x...x.....', s);
      if (hv) k.horn(bus, t, c.tones[3] + 12, STEP * 1.2, hv * 0.8);
      if (s === 0) k.pad(bus, t, c.tones, BAR, 0.6, 1800);
    }
    if (sec === 'clav' || sec === 'hook' || sec === 'hook2') {
      const riff = (i % 4 < 2) !== (sec === 'hook2') ? CLAV_A : CLAV_B;
      if (riff[s] >= 0) k.clav(bus, t, c.tones[riff[s]] + 12, s % 4 === 0 ? 1 : 0.75);
    }
    if (sec === 'strings') {
      // Strings: swelling chords, a slow brass line over them, the electric piano answering.
      if (s === 0) k.pad(bus, t, c.tones.map((m) => m + 12), BAR, 1.2, 2600);
      if (s === 0 && i % 2 === 0) k.horn(bus, t, c.tones[3] + 12, BAR * 1.8, 0.7, 0.6);
      if (s === 6 || s === 11) k.ep(bus, t, c.tones, STEP * 4, 0.6);
    }
    if (sec === 'hook2') {
      each(P_HOOK, i, s, ([, m, len]) => k.horn(bus, t, m + 12, len * STEP * 0.95, 0.9, 1.2));
      if (s === 0) k.pad(bus, t, c.tones.map((m) => m + 12), BAR, 0.7, 2200);
    }
    if (sec === 'hook') {
      each(P_HOOK, i, s, ([, m, len]) => k.horn(bus, t, m, len * STEP * 0.95, 1));
      if (s === 0 || s === 10) k.ep(bus, t, c.tones, s === 0 ? STEP * 9 : STEP * 5, 0.7);
    }
    if (i === n - 1) fill(q);
  },
};

// ---- the bar: a half-time lounge, swung -----------------------------------------------------------------

const B_PROG = [ch(45, 55, 60, 64, 67), ch(38, 54, 60, 64, 69), ch(43, 54, 59, 62, 66), ch(36, 52, 55, 59, 62),
  ch(41, 52, 57, 60, 64), ch(47, 57, 62, 65, 69), ch(40, 56, 59, 62, 65), ch(45, 55, 60, 64, 67)];
const B_SOLO1 = bars(`0:76:3 4:74:1 6:72:2 8:69:4 14:72:2 | 0:74:3 4:72:1 6:69:2 8:66:4 12:69:4 | 0:71:2 2:74:2 4:78:4 10:76:2 12:74:4 | 0:72:6 8:71:2 10:72:2 12:76:4 |
  0:77:3 4:76:1 6:72:2 8:69:4 14:72:2 | 0:74:3 4:72:1 6:71:2 8:69:4 12:65:4 | 0:68:2 2:71:2 4:74:2 6:76:2 8:77:4 12:76:4 | 0:72:4 6:69:2 8:69:8`);
const B_SOLO2 = bars(`0:69:1 1:72:1 2:76:2 6:79:2 8:76:2 10:72:2 12:74:4 | 0:72:2 3:69:1 4:66:2 8:69:2 10:72:2 12:74:4 | 0:74:1 1:76:1 2:78:2 4:79:4 10:78:2 12:74:4 | 0:76:4 6:72:2 8:71:2 10:67:6 |
  0:72:1 1:76:1 2:77:2 6:76:2 8:72:2 10:69:2 12:72:4 | 0:71:2 3:74:1 4:77:2 8:74:2 10:71:2 12:69:4 | 0:68:2 4:71:2 6:74:2 8:76:4 12:80:4 | 0:81:4 6:76:2 8:72:8`);

const BAR_SONG: SongDef = {
  prog: B_PROG,
  form: [['vamp', 8], ['solo', 8], ['vamp2', 8], ['solo2', 8]],
  play(q) {
    const { k, bus, s, c, next, sec, i, n, cycle } = q;
    // Swing: the off-beat sixteenths come late.
    const t = s % 2 === 1 ? q.t + STEP * 0.3 : q.t;
    if (hit('X.........x.....', s) || (s === 7 && i % 2 === 1)) k.kick(bus, t, 0.8);
    if (s === 8) { k.snare(bus, t, 0.3); k.rim(bus, t, 0.5); }
    if (s % 2 === 0) k.hat(bus, t, s % 4 === 2 ? 0.35 : 0.2);
    if (s === 14 && i % 4 === 3) k.hat(bus, t, 0.4, true);
    // Walking bass: a note a beat, the last one leaning into the next chord.
    const walk = cycle % 2 === 0 ? [0, 7, 12, 10] : [0, 4, 7, 9];
    if (s % 4 === 0) k.bass(bus, t, s === 12 ? next.root + (next.root > c.root ? -1 : 1) : c.root + walk[s / 4], STEP * 3.6, 0.75, 0.18);
    // Comping: the electric piano, a different rhythm in each half.
    const comp = sec === 'vamp' || sec === 'solo' ? 'x.....x....x....' : 'x...x.....x..x..';
    const cv = hit(comp, s);
    if (cv) k.ep(bus, t, c.tones, s === 0 ? STEP * 6 : STEP * 3, cv * (sec.startsWith('solo') ? 0.6 : 0.85));
    if (sec === 'solo') each(B_SOLO1, i, s, ([, m, len]) => k.ep(bus, t, [m], len * STEP * 0.9, 1.2));
    if (sec === 'solo2') {
      each(B_SOLO2, i, s, ([, m, len]) => k.ep(bus, t, [m], len * STEP * 0.9, 1.2));
      if (i >= 4) each(B_SOLO2, i, s, ([, m, len]) => k.lead(bus, t, m - 12, len * STEP * 0.85, 0.4));
    }
    if (sec === 'vamp2' && s === 0 && i % 2 === 0) k.pad(bus, t, c.tones.slice(1), BAR * 2, 0.5, 1200);
    if (i === n - 1 && s >= 12) k.rim(bus, t, 0.4 + (s - 12) * 0.1);
  },
};

// ---- aboard an enemy ship: dark, ticking ----------------------------------------------------------------

const D_PROG = [ch(33, 57, 60, 64), ch(33, 57, 60, 64), ch(34, 58, 62, 65), ch(33, 57, 60, 64),
  ch(29, 57, 60, 65), ch(28, 56, 59, 64), ch(33, 57, 60, 64), ch(33, 57, 60, 64)];
const D_MOTIF = bars('0:57:4 6:58:2 8:57:6 | | 0:52:4 6:53:2 8:52:6 |');
/** The alarm: a two-note wail, a tritone apart. */
const D_SIREN = bars('0:57:8 8:63:8 | 0:57:8 8:63:8 | 0:57:4 4:63:4 8:57:4 12:63:4 | 0:57:16');

const BOARDING: SongDef = {
  prog: D_PROG,
  form: [['stalk', 8], ['creep', 8], ['alarm', 8], ['chase', 8], ['drift', 4], ['return', 4]],
  play(q) {
    const { k, bus, s, t, c, sec, i, n, cycle } = q;
    if (sec === 'drift') {
      // The floor drops away: a drone, distant knocks, the ticking.
      if (s === 0) { k.pad(bus, t, [c.root + 24, c.root + 31, c.root + 37], BAR, 1, 450); k.reese(bus, t, c.root + 12, BAR * 0.98, 0.45, 300); }
      if (s % 4 === 2) k.hat(bus, t, 0.18);
      if (s === 6 || s === 13) k.tom(bus, t, 40 + (i % 2) * 3, 0.35);
      return;
    }
    if (sec === 'return') {
      if (s % 4 === 0) k.kick(bus, t, 0.6 + i * 0.1);
      if (i >= 2 && (i === 3 || s % 2 === 0)) k.snare(bus, t, 0.25 + (i * 16 + s) / 110);
      if (i === 3 && s === 0) k.riser(bus, t, BAR, 0.7);
      k.hat(bus, t, s % 2 ? 0.12 : 0.22);
      if (s % 2 === 0) k.bass(bus, t, c.root + 12, STEP * 1.5, 0.7, 0.1 + i * 0.1);
      return;
    }
    // Kick: half-time while stalking and creeping, four on the floor in the alarm and the chase.
    const drive = sec === 'alarm' || sec === 'chase';
    if (drive ? s % 4 === 0 || (sec === 'chase' && s === 14 && i % 2 === 1) : s === 0 || s === 8 || (s === 11 && i % 2)) k.kick(bus, t, 0.9);
    if (s === 12 || (drive && s === 4)) sec === 'stalk' ? k.rim(bus, t, 0.6) : k.snare(bus, t, 0.5);
    k.hat(bus, t, s % 4 === 2 ? 0.28 : sec === 'chase' ? 0.2 : 0.12);
    if (sec === 'creep' && hit('...x..x....x..x.', s)) k.rim(bus, t, 0.45);
    // The bass: a low pulse, a sixteenth throb from the creep on, a reese in the chase.
    if (sec === 'chase') { if (s % 2 === 0) k.reese(bus, t, c.root + 12 + (s % 8 === 6 ? 12 : 0), STEP * 1.6, s % 4 === 0 ? 0.9 : 0.7, 700); }
    else if (sec === 'creep' || sec === 'alarm') { const pv = hit('X.x.x.X.x.x.X.x.', s); if (pv) k.bass(bus, t, c.root + 12, STEP * 1.4, pv * 0.85, 0.15); }
    else if (s % 2 === 0) k.bass(bus, t, c.root + 12, STEP * 1.6, s % 8 === 0 ? 0.9 : 0.55, 0.1);
    if (s === 0 && i % 2 === 0 && sec !== 'chase') k.pad(bus, t, [c.root + 24, c.root + 31, c.root + 37], BAR * 2, 0.9, 600);
    // A dark sequence that opens up through the creep and climbs an octave in the chase.
    if (sec === 'creep' || sec === 'chase') {
      const order = [0, 1, 2, 1, 0, 2, 1, 2];
      k.arp(bus, t, c.tones[order[s % 8]] - 12 + (sec === 'chase' ? 12 : 0), 0.6, 350 + (i * 16 + s) * (sec === 'chase' ? 12 : 9));
    }
    if (sec === 'creep' && (i === 2 || i === 6)) each(D_MOTIF, 0, s, ([, m, len]) => k.horn(bus, t, m, len * STEP * 0.95, 0.6, 0.45));
    if (sec === 'alarm') {
      each(D_SIREN, i, s, ([, m, len]) => k.horn(bus, t, m + (cycle % 2 ? 12 : 0), len * STEP * 0.98, 0.75, 0.8));
      if (s === 2 || s === 10) k.stab(bus, t, [c.root + 24, c.root + 25, c.root + 30], STEP * 1.5, 0.55, 1600);
    }
    if (sec === 'chase') each(D_MOTIF, i, s, ([, m, len]) => k.horn(bus, t, m, len * STEP * 0.95, 0.85, 0.7));
    if (sec === 'stalk' && s === 6 && i % 4 === 3) k.stab(bus, t, [c.root + 24, c.root + 25], STEP * 2, 0.6, 1400);
    if (i === n - 1) fill(q, true);
  },
};

// ---- under attack: low, heavy, threatening ----------------------------------------------------------

const K_PROG = [ch(33, 45, 48, 52), ch(33, 45, 48, 52), ch(34, 46, 50, 53), ch(33, 45, 48, 52),
  ch(29, 41, 45, 48), ch(29, 41, 45, 48), ch(28, 40, 44, 47), ch(28, 40, 44, 47)];
const K_STOMP = ev('0:0:2:1 3:0:1:0.7 4:0:2:0.9 6:12:1:0.6 7:0:1:0.8 8:0:2:1 10:1:1:0.8 11:0:1:0.7 12:0:2:0.9 14:-2:1:0.7 15:0:1:0.8');
const K_MOTIF = bars('0:57:3 4:58:1 6:57:2 8:52:4 14:53:2 | 0:52:6 8:57:2 10:58:2 12:60:4');
const K_MOTIF_LOW = bars('0:45:4 4:46:2 6:45:2 8:40:8 | 0:41:6 8:40:2 10:41:2 12:45:4');

const COMBAT: SongDef = {
  prog: K_PROG,
  form: [['stomp', 8], ['siege', 8], ['assault', 8], ['down', 4], ['charge', 4]],
  play(q) {
    const { k, bus, s, t, c, sec, i, n } = q;
    if (i === 0 && s === 0 && sec !== 'down') k.crash(bus, t, 0.8);
    if (sec === 'down') {
      // The floor drops out: the reese alone with a dark pad and a heartbeat.
      if (s === 0 || s === 3) k.kick(bus, t, s === 0 ? 0.9 : 0.6);
      if (s === 0) { k.reese(bus, t, c.root + 12, BAR * 0.98, 0.9, 500); k.pad(bus, t, c.tones, BAR, 0.8, 500); }
      if (s === 8) k.tom(bus, t, 40, 0.5);
      return;
    }
    if (sec === 'charge') {
      if (s % 4 === 0) k.kick(bus, t, 1);
      if (i >= 1 && (i === 3 ? true : s % 2 === 0)) k.snare(bus, t, 0.3 + (i * 16 + s) / 100);
      if (i === 3 && s === 0) k.riser(bus, t, BAR, 0.8);
      k.reese(bus, t, c.root + 12 + (s % 8 === 6 ? 12 : 0), STEP * 0.9, 0.8, 300 + (i * 16 + s) * 18);
      if (i === n - 1) fill(q, true);
      return;
    }
    // The kit: heavy four-on-the-floor with extra kicks, a dark clap, sixteenth hats kept low.
    kit(q, sec === 'siege' ? 'X...x...X.x.x...' : 'X...x...X...x.x.', '....X.......X...', 'xoxoxoxoxoxoxoxo', sec === 'assault' ? '..x...x...x...x.' : '', 0.95);
    if (s === 4 || s === 12) k.snare(bus, t, 0.4);
    // The bass: a growling reese an octave above the root, a clean sub under it.
    if (sec === 'siege') {
      const v = hit('X.x.X.xxX.x.X.xx', s);
      if (v) k.reese(bus, t, c.root + 12 + (s === 6 || s === 14 ? 12 : 0), STEP * 0.9, v, 650);
    } else for (const [st, iv, len, v] of K_STOMP) if (st === s) k.reese(bus, t, c.root + 12 + iv, len * STEP * 0.9, v, sec === 'assault' ? 900 : 700);
    // Low stabs, dark and short.
    const sv = hit(sec === 'siege' ? 'X.....X.....X...' : '..X..X....X..X..', s);
    if (sv) k.stab(bus, t, c.tones, STEP * 0.9, sv, 900);
    // The brass motif: half-steps, low; in the assault an octave lower still, with a dark arp.
    if (sec === 'stomp' && i >= 4) each(K_MOTIF, i, s, ([, m, len]) => k.horn(bus, t, m, len * STEP * 0.95, 0.9, 0.7));
    if (sec === 'assault') {
      each(K_MOTIF_LOW, i, s, ([, m, len]) => k.horn(bus, t, m, len * STEP * 0.95, 1, 0.6));
      const order = [0, 1, 2, 1, 0, 2, 1, 2];
      k.arp(bus, t, c.tones[order[s % 8]] + 12, 0.7, 500 + ((i % 4) * 16 + s) * 15);
    }
    if (i === n - 1) fill(q, true);
  },
};

const SONGS: Record<Song, SongDef> = { title: TITLE, flight: FLIGHT, combat: COMBAT, port: PORT, bar: BAR_SONG, boarding: BOARDING };

/** The chord `song` plays in its bar `local` (counted from the bar it came in on), as playStep reads it. */
export function chordOf(song: Song, local: number): Chord {
  const def = SONGS[song], L = Math.max(0, local - (def.intro ?? 0)), P = def.prog.length;
  return def.prog[L % P];
}

/**
 * How far ahead of the audio clock the world reads the beat grid, for a frame that takes `frame`
 * seconds. A line is fired in the frame whose window reaches it, and its sound is scheduled for the
 * line's own time, which must still be to come when the sound is asked for. The window is one frame
 * (capped, so a slow machine does not fire visibly early) plus a slack for the audio clock, which
 * moves in blocks (about 10 ms on Windows) and so can jump past a line the frame before read as ahead.
 */
export function lookAhead(frame: number): number {
  return Math.min(0.05, Math.max(0, frame)) + 0.015;
}

/** Ask \`song\` for one sixteenth (live and offline renders share this). */
function playStep(song: Song, k: Instruments, bus: Bus, bar: number, local: number, s: number, t: number): void {
  const def = SONGS[song], intro = def.intro ?? 0, L = local - intro, P = def.prog.length;
  const at = (b: number): Chord => def.prog[((b % P) + P) % P];
  const pl = where(def.form, Math.max(0, L));
  k.kit = KITS[song];
  def.play({ k, bus, bar, local, s, t, c: at(Math.max(0, L)), next: at(Math.max(0, L) + 1), sec: pl.name, i: pl.i, n: pl.n, cycle: pl.cycle, intro: L < 0 });
}

/**
 * Render `bars` of a song offline (for the music judge, tools/audio/judge_music.py): the same
 * instruments and mix, from bar `from` of the song, into a stereo buffer with two seconds of tail.
 * Long songs are rendered a chunk at a time and overlap-added (one huge offline graph slows down
 * far faster than its length grows).
 */
export async function renderSong(song: Song, bars: number, rate = 48000, from = 0): Promise<AudioBuffer> {
  const len = Math.ceil((bars * BAR + 2) * rate);
  const ac = new OfflineAudioContext(2, len, rate);
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.15;
  const out = ac.createGain();
  out.gain.value = 0.8;
  comp.connect(out).connect(ac.destination);
  const k = new Instruments(ac as unknown as AudioContext);
  const gain = ac.createGain(), filter = ac.createBiquadFilter(), duck = ac.createGain();
  filter.type = 'lowpass'; filter.frequency.value = 20000; filter.Q.value = 1.1;
  duck.connect(gain);
  const air = ac.createBiquadFilter();
  air.type = 'highshelf'; air.frequency.value = 6500; air.gain.value = 4;
  gain.connect(filter).connect(air).connect(comp);
  const bus: Bus = { gain, filter, duck, startBar: 0, until: Infinity };
  // Global bar 2 is where the shared chord cycle starts on Am9; renders start there too.
  for (let step = from * 16; step < (from + bars) * 16; step++) {
    const bar = Math.floor(step / 16);
    playStep(song, k, bus, bar, bar, step % 16, 0.05 + (step - from * 16) * STEP);
  }
  return ac.startRendering();
}

// ---- the engine --------------------------------------------------------------------------------------

export interface MusicPos {
  /** Whole bars since the transport started (negative before it has). */
  bar: number;
  /** Beat within the bar, 0..3, and the fraction of the beat. */
  beat: number;
  frac: number;
  /** Bars as a continuous number: bar + (beat + frac) / 4. */
  bars: number;
}

export class Music {
  private ac: AudioContext | null = null;
  private out: GainNode | null = null;
  /** The dip under a spoken line (audio/voice.ts), after the volume. */
  private talk: GainNode | null = null;
  private master: BiquadFilterNode | null = null;
  private k: Instruments | null = null;
  private t0 = 0;
  private step = 0;
  private timer = 0;
  private buses = new Map<Song, Bus>();
  private current: Song | null = null;
  private wanted: Song | null = null;
  private vol = 0.6;
  private off = false;
  private muffled = false;
  /** The sidechain the guns pump: a gain on the whole music bus, dipped for a moment by each shot. */
  private pumpG: GainNode | null = null;

  constructor() {
    try {
      const s = JSON.parse(localStorage.getItem('razz.music') ?? '{}') as { v?: number; off?: boolean };
      if (typeof s.v === 'number') this.vol = Math.max(0, Math.min(1, s.v));
      this.off = !!s.off;
    } catch { /* defaults */ }
  }

  get on(): boolean { return !this.off; }
  get song(): Song | null { return this.current; }
  get started(): boolean { return !!this.ac; }

  /** Start the transport on `song` (call from the key or click that unlocked audio). */
  start(ac: AudioContext, dest: AudioNode, song: Song): void {
    if (this.ac) return;
    this.ac = ac;
    // Music bus: songs -> a master low-pass (for menus) -> a glue compressor -> volume -> the sound master.
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.15;
    this.out = ac.createGain();
    this.out.gain.value = this.off ? 0 : this.vol;
    this.master = ac.createBiquadFilter();
    this.master.type = 'lowpass'; this.master.frequency.value = 20000; this.master.Q.value = 0.8;
    const air = ac.createBiquadFilter();
    air.type = 'highshelf'; air.frequency.value = 6500; air.gain.value = 4;
    this.pumpG = ac.createGain();
    this.talk = ac.createGain();
    this.master.connect(air).connect(comp).connect(this.pumpG).connect(this.out).connect(this.talk).connect(dest);
    this.k = new Instruments(ac);
    this.t0 = ac.currentTime + 0.12;
    this.step = 0;
    this.current = song;
    this.bus(song, 0);
    this.timer = window.setInterval(() => this.schedule(), TICK);
    this.schedule();
  }

  private bus(song: Song, startBar: number): Bus {
    const ac = this.ac!, gain = ac.createGain(), filter = ac.createBiquadFilter(), duck = ac.createGain();
    filter.type = 'lowpass'; filter.frequency.value = 20000; filter.Q.value = 1.1;
    duck.connect(gain);
    gain.connect(filter).connect(this.master!);
    const b: Bus = { gain, filter, duck, startBar, until: Infinity };
    this.buses.set(song, b);
    return b;
  }

  /** Ask for a song. The one playing finishes its bar; the new one starts on the next downbeat. */
  want(song: Song): void {
    if (song === this.current && !this.wanted) return;
    if (song === this.wanted) return;
    this.wanted = song === this.current ? null : song;
  }

  /** Muffle the music under a closed filter (menus, the map, pause). */
  muffle(on: boolean): void {
    if (on === this.muffled || !this.ac || !this.master) return;
    this.muffled = on;
    this.master.frequency.setTargetAtTime(on ? 650 : 20000, this.ac.currentTime, on ? 0.12 : 0.25);
  }

  /** Dip the music while a character speaks over the comm (audio/voice.ts), and bring it back after. */
  underVoice(on: boolean): void {
    if (!this.ac || !this.talk) return;
    this.talk.gain.setTargetAtTime(on ? 0.5 : 1, this.ac.currentTime, on ? 0.08 : 0.4);
  }

  /** Music volume 0..1. */
  get level(): number { return this.off ? 0 : this.vol; }
  /** Step the volume; returns the new level. */
  volume(delta: number): number {
    this.vol = Math.max(0, Math.min(1, Math.round((this.vol + delta) * 10) / 10));
    this.off = false;
    this.save();
    return this.vol;
  }

  toggle(): boolean {
    this.off = !this.off;
    this.save();
    return !this.off;
  }

  /** Switched off (B, or the mute that silences everything). */
  get muted(): boolean {
    return this.off;
  }

  private save(): void {
    try { localStorage.setItem('razz.music', JSON.stringify({ v: this.vol, off: this.off })); } catch { /* ignore */ }
    if (this.out && this.ac) this.out.gain.setTargetAtTime(this.off ? 0 : this.vol, this.ac.currentTime, 0.1);
  }

  /**
   * The transport in beats at audio time now + `ahead` seconds, on the scheduling clock (not
   * corrected for output latency, unlike pos()): a sound started at timeOfBeat(b) lands exactly
   * with the music's own notes at beat b, whatever the latency.
   */
  beatsAhead(ahead: number): number | null {
    return this.ac ? (this.ac.currentTime + ahead - this.t0) / SPB : null;
  }

  /** Translate a frame's scheduling reading to the beat heard at the same instant. */
  heardBeat(beat: number, ahead: number): number {
    return beat - (ahead + this.outputDelay()) / SPB;
  }

  private outputDelay(): number {
    return (this.ac?.outputLatency || 0) + (this.ac?.baseLatency || 0);
  }

  /** The scheduled hi-hat nearest `time` (within half a sixteenth), or null. */
  hatNear(time: number): number | null {
    if (!this.k) return null;
    let best: number | null = null, d = STEP * 0.45;
    for (const h of this.k.hats) if (Math.abs(h - time) <= d) { d = Math.abs(h - time); best = h; }
    return best;
  }

  /** The audio-clock time of a transport position in beats. */
  timeOfBeat(beats: number): number {
    return this.t0 + beats * SPB;
  }

  /** The transport position, in beats, of an audio-clock time. */
  beatOfTime(time: number): number {
    return (time - this.t0) / SPB;
  }

  // ---- the shared beat (multiplayer): this transport against the machine's clock -----------------

  /**
   * One reading of the audio clock against performance.now(): the context time now sounding and the
   * moment it does (the output timestamp where the browser gives one; else the clock as it stands).
   */
  private stamp(): [number, number] {
    const ac = this.ac!;
    const ts = typeof ac.getOutputTimestamp === 'function' ? ac.getOutputTimestamp() : null;
    if (ts && ts.contextTime && ts.performanceTime) return [ts.contextTime, ts.performanceTime];
    return [ac.currentTime, performance.now()];
  }

  /** When (performance.now() milliseconds) an audio-clock time sounds, and the reverse. */
  perfOfTime(time: number): number {
    if (!this.ac) return performance.now();
    const [ct, pt] = this.stamp();
    return pt + (time - ct) * 1000;
  }
  timeOfPerf(ms: number): number {
    if (!this.ac) return 0;
    const [ct, pt] = this.stamp();
    return ct + (ms - pt) / 1000;
  }

  /** When beat 0 of this transport sounded, in performance.now() milliseconds (null before the music starts). */
  epochMs(): number | null {
    return this.ac ? this.perfOfTime(this.t0) : null;
  }

  /**
   * Bring this transport's grid onto another's: `epochMs` is when a bar line of the other falls on
   * this machine's clock (a host's beat 0, through the clock sync). Bar lines and sixteenths then
   * coincide; which bar each player is in stays their own. A big difference is taken at once, by
   * skipping ahead less than a bar; the small ones that follow (clocks drift) are eased in, a
   * fraction of a millisecond at a time. Returns how far off the grids were, in milliseconds.
   */
  alignEpoch(epochMs: number): number {
    const ac = this.ac, mine = this.epochMs();
    if (!ac || mine === null) return 0;
    const bar = BAR * 1000;
    // How much later this transport's bar lines fall than the other's: -half a bar .. half a bar.
    let err = (((mine - epochMs) % bar) + bar) % bar;
    if (err > bar / 2) err -= bar;
    if (Math.abs(err) < 25) {
      this.t0 -= (err / 1000) * (Math.abs(err) < 2 ? 0.3 : 0.6);
      return err;
    }
    // Skip ahead (never back: nothing built on the bar count sees it fall).
    const skip = err > 0 ? err : err + bar;
    this.t0 -= skip / 1000;
    this.step = Math.ceil((ac.currentTime + AHEAD - this.t0) / STEP);
    return err;
  }

  /** Where the music is now, as heard (corrected for the output latency). */
  pos(): MusicPos {
    if (!this.ac) return { bar: -1, beat: 0, frac: 0, bars: -1 };
    const beats = (this.ac.currentTime - this.outputDelay() - this.t0) / SPB;
    const bars = beats / 4;
    const bar = Math.floor(bars), b = beats - bar * 4;
    return { bar, beat: Math.floor(b), frac: b - Math.floor(b), bars };
  }

  /**
   * What the music plays at audio time `time` (on the scheduling clock, like timeOfBeat): the chord,
   * where in the bar it falls (`step`, sixteenths 0..16 with the fraction) and the song. Shots read it
   * to sound as notes of the chord and to find the downbeat. Null before the music starts.
   */
  harmonyAt(time: number): { chord: Chord; step: number; bar: number; song: Song } | null {
    if (!this.ac || !this.current) return null;
    const steps = (time - this.t0) / STEP, bar = Math.floor(steps / 16);
    // The song sounding in that bar: the newest one started by then and not yet stopped.
    let song: Song = this.current, best = -Infinity;
    for (const [n, b] of this.buses) if (b.startBar <= bar && b.startBar > best && time < b.until) { best = b.startBar; song = n; }
    const b = this.buses.get(song);
    return { chord: chordOf(song, bar - (b ? b.startBar : 0)), step: steps - bar * 16, bar, song };
  }

  /**
   * The music breathes with the guns: at audio time `at` the whole music bus dips by `depth` (0..1)
   * and comes back over a tenth of a second, like a sidechain from a kick. Subtle by design: a burst of
   * fire pumps it, a lone shot barely does.
   */
  pump(at: number, depth: number): void {
    const g = this.pumpG?.gain, ac = this.ac;
    if (!g || !ac || depth <= 0.005) return;
    const t = Math.max(at, ac.currentTime);
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1 - Math.min(0.35, depth), t, 0.006);
    g.setTargetAtTime(1, t + 0.035, 0.09);
  }

  private schedule(): void {
    const ac = this.ac, k = this.k;
    if (!ac || !k) return;
    // After a stall (a background tab), skip ahead instead of firing a burst of late notes.
    const late = (ac.currentTime - this.t0) / STEP;
    if (this.step < late - 2) this.step = Math.ceil(late);
    while (this.t0 + this.step * STEP < ac.currentTime + AHEAD) {
      const t = this.t0 + this.step * STEP, bar = Math.floor(this.step / 16), s = this.step % 16;
      // A change of song, on the bar line.
      if (this.wanted && s === 0) this.change(this.wanted, bar, t);
      for (const [song, b] of this.buses) {
        if (t >= b.until) {
          this.buses.delete(song);
          window.setTimeout(() => { try { b.filter.disconnect(); } catch { /* gone */ } }, 3000);
          continue;
        }
        playStep(song, k, b, bar, bar - b.startBar, s, t);
      }
      this.step++;
    }
  }

  /** The swap, on a downbeat: the old song stops dead as its bar ends, the new one starts at once. */
  private change(song: Song, bar: number, t: number): void {
    const old = this.current ? this.buses.get(this.current) : null;
    if (old && old.until === Infinity) {
      // A few milliseconds of fade right at the bar line, only so the cut does not click.
      old.gain.gain.cancelScheduledValues(t - 0.008);
      old.gain.gain.setValueAtTime(1, t - 0.006);
      old.gain.gain.linearRampToValueAtTime(0.0001, t);
      old.until = t;
    }
    let b = this.buses.get(song);
    if (b) {
      b.until = Infinity;
      b.startBar = bar;
      b.gain.gain.cancelScheduledValues(t - 0.01);
      b.filter.frequency.cancelScheduledValues(t - 0.01);
    } else b = this.bus(song, bar);
    b.gain.gain.setValueAtTime(1, t);
    // Wide open from the first note (the title builds its own filter in its lead-in).
    if (song !== 'title') b.filter.frequency.setValueAtTime(20000, t);
    this.current = song;
    this.wanted = null;
  }

  stop(): void {
    window.clearInterval(this.timer);
  }
}

/** The one music player. */
export const music = new Music();
