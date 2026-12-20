/**
 * The pieces the touch and gamepad flight controls share (docs/mobile-plan.md, phases 0 and 2):
 * "point to fly" steering, flick gestures to maneuvers, aim assist, the controls setting, and the
 * screen rules (when to ask for the phone to be turned, how big the game's pixels are).
 *
 * Nothing here touches the page, so the headless test (tools/mp/touch.ts) can run it in node.
 */
import type { ManeuverCall } from '../game/maneuvers';
import { DEFAULT_PAD, cleanBinds, type FlightMap, type PadSettings } from './gamepad';

export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));

/** Pointing the stick further than this from the nose (radians, about 137 degrees) brakes instead of turning. */
export const BRAKE_ANGLE = 2.4;

/**
 * Point to fly: turn toward the heading the stick points at, with the throttle at how far it is pushed.
 * Pulling it back, well behind the nose, brakes (it does not swing the ship round: a flick back does that).
 * `err`: the heading wanted minus the ship's, in the world's sense (a positive steer raises the heading).
 */
export function pointToFly(err: number, push: number): { steer: number; thrust: number } {
  err = wrapAngle(err);
  const a = Math.abs(err);
  if (a > BRAKE_ANGLE) return { steer: 0, thrust: -0.6 * push };
  // Hard over, it mostly turns; near the nose it flies at the throttle asked for.
  return { steer: clamp1(err * 3), thrust: push * (a < 1.2 ? 1 : 0.4) };
}

/**
 * A quick flick of the stick, in the world's sense relative to the nose: sideways rolls that way,
 * back flips 180. A flick forward does nothing.
 */
export function flickManeuver(err: number): ManeuverCall | null {
  const a = Math.abs(wrapAngle(err));
  if (a < 0.8) return null;
  if (a > 2.3) return { kind: 'flip', dir: 0 };
  return { kind: 'roll', dir: wrapAngle(err) > 0 ? 1 : -1 };
}

/** A pad's left-stick flick: sideways a jink (with flares; the d-pad rolls), back the fast 180. */
export function padFlick(err: number): ManeuverCall | null {
  const c = flickManeuver(err);
  return c && c.kind === 'roll' ? { kind: 'jink', dir: c.dir } : c;
}

/** Aim assist (touch only): the aim pulls onto the nearest target within `radius` screen pixels of it. */
export function assistAim(x: number, y: number, targets: readonly { x: number; y: number }[], radius: number, pull = 0.85): { x: number; y: number; on: boolean } {
  let best = radius * radius, bx = 0, by = 0, on = false;
  for (const t of targets) {
    const d = (t.x - x) ** 2 + (t.y - y) ** 2;
    if (d < best) { best = d; bx = t.x; by = t.y; on = true; }
  }
  return on ? { x: x + (bx - x) * pull, y: y + (by - y) * pull, on } : { x, y, on };
}

/**
 * A stick's quick moves, read frame by frame: a flick (out to the edge and back to rest within
 * FLICK_TIME) gives its screen angle; a double tap (two short touches close together) is the jink.
 */
export const FLICK_TIME = 0.25, TAP_TIME = 0.2, DOUBLE_GAP = 0.35;
/** A tap on a reply (a friendly ship's hail) is a press and a lift within this (s), by mouse or by any finger. */
export const REPLY_TAP = 0.35;
export class Flick {
  private t0 = -1;
  private maxPush = 0;
  private angle = 0;
  private lastTap = -Infinity;

  /** `active`: the stick is held (a touch is down, or a pad's stick is off centre). Returns what a release meant. */
  update(active: boolean, x: number, y: number, push: number, t: number): { flick: number | null; double: boolean } {
    if (active) {
      if (this.t0 < 0) { this.t0 = t; this.maxPush = 0; }
      if (push >= this.maxPush) { this.maxPush = push; this.angle = Math.atan2(y, x); }
      return { flick: null, double: false };
    }
    if (this.t0 < 0) return { flick: null, double: false };
    const dur = t - this.t0;
    this.t0 = -1;
    if (dur <= FLICK_TIME && this.maxPush >= 0.7) return { flick: this.angle, double: false };
    if (dur <= TAP_TIME && this.maxPush < 0.35) {
      if (t - this.lastTap <= DOUBLE_GAP) { this.lastTap = -Infinity; return { flick: null, double: true }; }
      this.lastTap = t;
    }
    return { flick: null, double: false };
  }
}

// ---- the controls setting ------------------------------------------------------------------

export type ControlsPref = 'auto' | 'touch' | 'keyboard';
/** `dof`: the depth-of-field blur when zoomed in (unset = on, except by touch). `freeCam`: on a desktop, dragging with the right mouse button swings the camera round the ship. */
export interface ControlPrefs { controls: ControlsPref; lefty: boolean; freeCam?: boolean; dof?: boolean; worldPulse?: boolean; /** OPTIONS > DISPLAY > SCREEN SHAKE (missing: off: some pilots do not like it). */ shake?: boolean; /** OPTIONS > DISPLAY > SUBTITLES (missing: off). */ subtitles?: boolean; /** OPTIONS > VIBRATION, on a touch screen (missing: on). */ vibrate?: boolean; /** The cockpit's screens turn only by hand (docs/dashboards.md). */ dashManual?: boolean; /** The difficulty a new game starts at (difficulty.ts; missing: NORMAL). */ difficulty?: number; /** OPTIONS > CONTROLLER (core/gamepad.ts). */ pad?: PadSettings }
const PREFS_KEY = 'razz.controls';

export function loadPrefs(): ControlPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<ControlPrefs>;
    return { controls: p.controls === 'touch' || p.controls === 'keyboard' ? p.controls : 'auto', lefty: p.lefty === true, ...(p.freeCam ? { freeCam: true } : {}), ...(typeof p.dof === 'boolean' ? { dof: p.dof } : {}), ...(typeof p.worldPulse === 'boolean' ? { worldPulse: p.worldPulse } : {}), ...(p.shake === true ? { shake: true } : {}), ...(p.subtitles === true ? { subtitles: true } : {}), ...(p.vibrate === false ? { vibrate: false } : {}), ...(p.dashManual === true ? { dashManual: true } : {}), ...(typeof p.difficulty === 'number' ? { difficulty: p.difficulty } : {}), ...(p.pad ? { pad: cleanPad(p.pad) } : {}) };
  } catch { return { controls: 'auto', lefty: false }; }
}
export function savePrefs(p: ControlPrefs): void {
  const { subtitles, ...prefs } = p;
  try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, ...(subtitles === true ? { subtitles: true } : {}) })); } catch { /* private window: forget it */ }
}
export const PREF_NAMES: Record<ControlsPref, string> = { auto: 'AUTO', touch: 'TOUCH', keyboard: 'KEYBOARD' };
export const PREF_ORDER: ControlsPref[] = ['auto', 'touch', 'keyboard'];

// ---- the screen ------------------------------------------------------------------------------

/**
 * Ask for the phone to be turned only when the screen is clearly portrait: a near-square screen
 * (a foldable's inner screen, about 2184 x 1968) plays either way up.
 */
export const TURN_RATIO = 1.15;
export function askToTurn(w: number, h: number): boolean {
  return h > w * TURN_RATIO;
}

/**
 * How many device pixels each game pixel covers. With a mouse: about 270 rows, as always. On a touch
 * screen the rows follow the screen's physical height (CSS pixels track inches on phones), so text
 * stays readable on a phone held sideways (216 rows) and a tablet or an unfolded foldable keeps 270;
 * and a narrow screen keeps at least 280 columns for the HUD.
 */
export function fitScale(devW: number, devH: number, cssH: number, touch: boolean): number {
  if (!touch) return Math.max(2, Math.round(devH / 270));
  const rows = Math.max(216, Math.min(270, cssH / 2));
  let s = Math.max(2, Math.round(devH / rows));
  while (s > 2 && devW / s < 280) s--;
  return s;
}

/**
 * A direction on screen (x, y; y down) against the ship's nose, as a turn in the world's sense
 * (+: to starboard, the way a positive steer turns). `a0`: the nose's angle on screen; `a1`: where it
 * would point after turning a little to starboard (which tells the screen's handedness). Without them
 * (the cockpit, where up is ahead), up is the nose and right is starboard.
 */
export function noseError(x: number, y: number, a0: number | null, a1: number | null): number {
  if (a0 === null || a1 === null) return wrapAngle(Math.atan2(x, -y));
  return wrapAngle(Math.atan2(y, x) - a0) * (wrapAngle(a1 - a0) >= 0 ? 1 : -1);
}

/** Saved controller settings, checked (anything odd falls back to the default). */
export function cleanPad(p: Partial<PadSettings> | undefined): PadSettings {
  const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  const flights: FlightMap[] = ['auto', 'point', 'classic'];
  return {
    dead: num(p?.dead, 0.1, 0.4, DEFAULT_PAD.dead),
    sens: num(p?.sens, 0.5, 2, DEFAULT_PAD.sens),
    invert: p?.invert === true,
    flight: flights.includes(p?.flight as FlightMap) ? (p!.flight as FlightMap) : 'auto',
    rumble: num(p?.rumble, 0, 1, DEFAULT_PAD.rumble),
    binds: cleanBinds(p?.binds),
  };
}

/**
 * The classic stick (a pad, OPTIONS > CONTROLLER): sideways turns (+: to starboard), pushed up is the
 * throttle, pulled back the brake. `x`, `y`: the stick with its push (-1..1, y down).
 */
export function classicStick(x: number, y: number): { steer: number; thrust: number } {
  const t = -y;
  return { steer: clamp1(x * 1.1), thrust: t >= 0 ? Math.min(1, t * 1.15) : Math.max(-0.6, t * 0.8) };
}

/**
 * Aim assist for a pad's right stick (out from the ship): the target nearest the stick's direction,
 * within `cone` radians of it and `reach` pixels of (x, y); or null.
 */
export function assistCone(x: number, y: number, dx: number, dy: number, targets: readonly { x: number; y: number }[], cone: number, reach: number): { x: number; y: number } | null {
  const a = Math.atan2(dy, dx);
  let best: { x: number; y: number } | null = null, bestD = cone;
  for (const t of targets) {
    const d = Math.hypot(t.x - x, t.y - y);
    if (d < 4 || d > reach) continue;
    const off = Math.abs(wrapAngle(Math.atan2(t.y - y, t.x - x) - a));
    if (off < bestD) { bestD = off; best = t; }
  }
  return best;
}
