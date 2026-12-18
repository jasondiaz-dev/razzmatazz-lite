/**
 * Flying by touch, "point to fly" (docs/mobile-plan.md, phase 2). It reads fingers and says, once a
 * frame, what they ask for; main.ts turns that into the frame's Controls and actions, and
 * ui/touchHud.ts draws it.
 *
 * - Left thumb: a floating stick that appears where the thumb lands. Its direction on screen is the
 *   heading wanted, how far it is pushed the throttle; pulled back behind the nose it brakes. A quick
 *   flick sideways rolls, a flick back flips 180, a double tap jinks and drops flares.
 * - Right thumb: touch and hold to aim there and fire; dragging sweeps the aim further than the thumb
 *   moves, so the whole screen is in reach. A quick tap picks the ship under it as the target.
 * - Buttons by the right thumb: BOOST and SPECIAL (held), MISSILE; a context button that shows and
 *   does the current prompt (DOCK, LAND, BOARD, JUMP...); along the top VIEW, MAP, JOURNAL, CHAT (in
 *   sessions) and PAUSE.
 * - Two fingers on one side: pinch to zoom, twist to turn the camera.
 * - Left-handed: the stick and the buttons swap sides.
 * - On foot aboard a ship (`deck`): the same stick walks (pushed all the way it runs); a finger on the
 *   deck aims there and fires, a tap fires at that spot; FIRE (held) shoots at the nearest crewman in
 *   sight, USE is E; MENU (Esc) along the top. While a panel is open (the hacking pads) every finger off
 *   the buttons is a press where it lands.
 *
 * Coordinates are framebuffer pixels. A touch on one of the game's own click regions (the comms
 * panel, a menu) is not taken: it goes on as a tap (core/input.ts).
 */
import { DOUBLE_GAP, FLICK_TIME, REPLY_TAP, TAP_TIME } from './controls';
import type { KeySink } from './gamepad';
import type { FootDevice } from '../game/boarding';

export type TouchButton = 'boost' | 'missile' | 'special' | 'wing' | 'context' | 'view' | 'map' | 'journal' | 'chat' | 'mute' | 'pause' | 'fire' | 'use';
export interface Btn { id: TouchButton; x: number; y: number; w: number; h: number; round: boolean; label: string; hold: boolean }

type Role = 'stick' | 'aim' | 'button' | 'pinch' | 'spent';
interface Finger { id: number; role: Role; x0: number; y0: number; x: number; y: number; t0: number; moved: number; btn: TouchButton | null; ox: number; oy: number }

export interface TouchFrame {
  /** The stick: its direction on screen (a unit vector, y down) and how far it is pushed (0..1); null at rest. */
  stick: { x: number; y: number; push: number } | null;
  /** Where a held stick is (for drawing): its base and the thumb. */
  stickBase: { x: number; y: number; tx: number; ty: number } | null;
  /** Where the guns are pointed while the right thumb is down. */
  aim: { x: number; y: number } | null;
  fire: boolean;
  held: ReadonlySet<TouchButton>;
  /** Buttons pressed this frame. */
  taps: TouchButton[];
  /** A flick of the stick this frame: its angle on screen (atan2, y down). */
  flick: number | null;
  /** A double tap on the stick this frame. */
  double: boolean;
  /** Pinch: the zoom factor since last frame (1: none). */
  zoom: number;
  /** Twist: camera turns asked for since last frame (whole steps, + clockwise on screen). */
  rotate: number;
  /** A quick tap on the right side: pick the ship there as the target. */
  select: { x: number; y: number } | null;
  /** On the deck: where quick taps (and, with a panel open, any finger) landed this frame. */
  spots: { x: number; y: number }[];
  /** A quick tap on one of the cockpit's screens turns its page (0 the left, 1 the right; -1 none): told once no second tap came (a double tap on the stick is still a jink). */
  page: number;
  /** A quick tap by the stick's thumb this frame: where it landed (main.ts reads what is drawn there: a hail's replies). */
  tap: { x: number; y: number } | null;
}

/** The right thumb's drag moves the aim this many times as far. */
export const AIM_GAIN = 2.5;
/** Each this many radians of two-finger twist turns the camera one step. */
export const TWIST_STEP = 0.5;
/** A second finger landing this soon after the first on the same side, before it moved: a camera gesture. */
const PINCH_WINDOW = 0.3;
/** The minimap's corner and the ship panel's (ui/hud.ts), which the buttons sit around. */
const MAP_BOX = 80, PANEL_H = 63;
/** How far down the stats (top right) and the view tabs (top left) reach, and how wide each is. */
const STATS_H = 30, TABS_W = 76, STATS_W = 44;

/**
 * `muted`: sound and music are both off (the MUTE button reads SOUND, to turn them back on). `wing`: the
 * WING button's label on a carrier or dreadnought (WING, or the seconds until the launch bay is ready); '' none.
 * `deck`: on foot aboard a ship (the deck's controls instead of flight's).
 */
export interface TouchLayout { lefty: boolean; chat: boolean; context: string; contextY: number; muted?: boolean; wing?: string; deck?: boolean }

export class TouchPad {
  W = 320;
  H = 180;
  lefty = false;
  /** The flight controls are on screen and take touches (in flight, with no menu open). */
  live = false;
  /** One of the game's own click regions is under this point: the touch goes there as a tap. */
  hit: (x: number, y: number) => boolean = () => false;
  buttons: Btn[] = [];
  stickR = 18;
  /** When a finger last touched the controls (seconds): they fade when left alone. */
  lastTouch = -Infinity;
  /** The on-foot layout (set by layout()). */
  deck = false;
  /** On the deck, a panel is open (the hacking pads): fingers off the buttons press where they land. */
  panel = false;
  private fingers = new Map<number, Finger>();
  private taps: TouchButton[] = [];
  private flick: number | null = null;
  private dbl = false;
  private lastStickTap = -Infinity;
  private zoom = 1;
  private rot = 0;
  private twist = 0;
  private pinchD = 0;
  private pinchA = 0;
  private select: { x: number; y: number } | null = null;
  /**
   * The cockpit's screens this frame (cockpit/pages.ts dash.rects: x, y, w, h each, w 0 for none). A quick tap on
   * one waits DOUBLE_GAP for a second before it turns the page: two on the stick's side are the jink, as ever.
   */
  screens: Int16Array | null = null;
  private pageAt = -1;
  private stickTap: { x: number; y: number } | null = null;
  private pageT = 0;
  private spots: { x: number; y: number }[] = [];
  private stickMax = 0;
  private stickAngle = 0;
  private layoutKey = '';

  /** Place the controls for a W x H framebuffer. Fingers already down keep their place (a fold or unfold rescales them). */
  layout(W: number, H: number, o: TouchLayout): void {
    if (W !== this.W || H !== this.H) {
      const kx = W / this.W, ky = H / this.H;
      for (const f of this.fingers.values()) { f.x *= kx; f.x0 *= kx; f.ox *= kx; f.y *= ky; f.y0 *= ky; f.oy *= ky; }
    }
    const key = `${W}x${H}:${o.lefty}:${o.chat}:${o.context}:${o.contextY}:${!!o.muted}:${o.wing ?? ''}:${!!o.deck}`;
    this.W = W;
    this.H = H;
    this.lefty = o.lefty;
    this.deck = !!o.deck;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.stickR = Math.max(16, Math.round(H * 0.09));
    const r = Math.max(10, Math.round(H * 0.06));
    const b: Btn[] = [];
    const round = (id: TouchButton, label: string, x: number, y: number, hold: boolean): void => {
      b.push({ id, label, x: x - r, y: y - r, w: r * 2, h: r * 2, round: true, hold });
    };
    if (o.deck) {
      this.buttons = deckButtons(W, H, r, o);
      return;
    }
    // Up the side above the minimap (left-handed: above the ship panel), clear of the comms and the
    // chat along the foot of the screen: BOOST nearest the thumb, SPECIAL above it, MISSILE on top. A
    // screen too short for three in a column (they would reach the stats in the top corner) puts
    // MISSILE beside BOOST instead.
    {
      const step = 2 * r + 6, dir = o.lefty ? 1 : -1;
      const x = o.lefty ? 6 + r : W - 6 - r, y0 = H - (o.lefty ? PANEL_H : MAP_BOX) - 4 - r;
      round('boost', 'BOOST', x, y0, true);
      round('special', 'SPEC', x, y0 - step, true);
      // (Held, MSL keeps firing on the beat, as F does.)
      if (y0 - 2 * step - r >= STATS_H) round('missile', 'MSL', x, y0 - 2 * step, true);
      else round('missile', 'MSL', x + dir * step, y0, true);
      // A carrier's or dreadnought's fighter wing, beside SPECIAL (inward, where the thumb reaches it).
      if (o.wing) round('wing', o.wing, x + dir * step, y0 - step, false);
    }
    // Along the top, between the view tabs and the stats.
    const wide: [TouchButton, string, string][] = [['view', 'VIEW', 'VIEW'], ['map', 'MAP', 'MAP'], ['journal', 'JOURNAL', 'LOG'], ...(o.chat ? [['chat', 'CHAT', 'CHAT'] as [TouchButton, string, string]] : []), o.muted ? ['mute', 'SOUND', 'SND'] : ['mute', 'MUTE', 'MUTE'], ['pause', 'PAUSE', 'II']];
    const width = (labels: string[]): number => labels.reduce((s, l) => s + l.length * 4 + 7, 0) + (labels.length - 1) * 3;
    const short = width(wide.map((q) => q[1])) > W - 170;
    const labels = wide.map((q) => (short ? q[2] : q[1]));
    // Centred, but kept between the view tabs (left) and the stats (right) on a narrow screen.
    let x = Math.max(TABS_W, Math.min(W - STATS_W - width(labels), Math.round((W - width(labels)) / 2)));
    wide.forEach(([id], i) => {
      const w = labels[i].length * 4 + 7;
      b.push({ id, label: labels[i], x, y: 2, w, h: 11, round: false, hold: false });
      x += w + 3;
    });
    if (o.context) {
      const w = o.context.length * 4 + 9, x = Math.round((W - w) / 2);
      // On a narrow (near-square) screen the thumb buttons come in under it: it moves up above them.
      let y = o.contextY;
      for (const q of b) if (q.round && x < q.x + q.w && x + w > q.x && y < q.y + q.h && y + 11 > q.y) y = Math.min(y, q.y - 14);
      b.push({ id: 'context', label: o.context, x, y, w, h: 11, round: false, hold: false });
    }
    this.buttons = b;
  }

  /** Where the stick's resting hint sits (the thumb's natural spot). */
  home(): { x: number; y: number } {
    return { x: this.lefty ? this.W * 0.83 : this.W * 0.17, y: this.H * 0.62 };
  }

  buttonAt(x: number, y: number): Btn | null {
    for (const b of this.buttons) {
      if (b.round) {
        const r = b.w / 2 + 4;
        if ((x - b.x - b.w / 2) ** 2 + (y - b.y - b.h / 2) ** 2 <= r * r) return b;
      } else if (x >= b.x - 2 && x < b.x + b.w + 2 && y >= b.y - 2 && y < b.y + b.h + 6) return b;
    }
    return null;
  }

  /** The stick's half of the screen. */
  stickSide(x: number): boolean {
    return this.lefty ? x > this.W * 0.58 : x < this.W * 0.42;
  }

  /** Whether a thumb holds the stick now. */
  stickDown(): boolean {
    return this.find('stick') !== null;
  }

  /** A tap that answered something (a hail's reply) is no half of a double tap, and turns no screen's page. */
  forgetTap(): void {
    // (A page the other thumb asked for, by a tap on a screen, still turns.)
    if (this.pageAt >= 0 && this.pageT === this.lastStickTap) this.pageAt = -1;
    this.lastStickTap = -Infinity;
  }

  private find(role: Role): Finger | null {
    for (const f of this.fingers.values()) if (f.role === role) return f;
    return null;
  }

  /** A finger down. Returns false when it is not the controls' (it then works as a tap on the game). */
  down(id: number, x: number, y: number, t: number): boolean {
    if (!this.live || this.hit(x, y)) return false;
    this.lastTouch = t;
    const f: Finger = { id, role: 'spent', x0: x, y0: y, x, y, t0: t, moved: 0, btn: null, ox: x, oy: y };
    this.fingers.set(id, f);
    // (With a panel open on the deck FIRE and USE are put away: only the top row is drawn.)
    const b = this.buttonAt(x, y);
    if (b && !(this.deck && this.panel && b.round)) {
      f.role = 'button';
      f.btn = b.id;
      // (MSL is both: a tap fires once, however quick; held, it keeps firing on the beat.)
      if (!b.hold || b.id === 'missile') this.taps.push(b.id);
      return true;
    }
    if (this.deck && this.panel) {
      this.spots.push({ x, y });
      return true;
    }
    // A second finger just after a first on the same side, before it moved: pinch and twist. (Not on the deck: no camera to work.)
    const side = this.stickSide(x);
    for (const g of this.deck ? [] : this.fingers.values()) {
      if (g === f || (g.role !== 'stick' && g.role !== 'aim') || t - g.t0 > PINCH_WINDOW || g.moved > 6 || this.stickSide(g.x) !== side) continue;
      g.role = 'pinch';
      f.role = 'pinch';
      this.pinchD = Math.max(1, Math.hypot(x - g.x, y - g.y));
      // (From the lower pointer id to the higher, as move() measures it: ids need not come in landing order.)
      this.pinchA = g.id < id ? Math.atan2(y - g.y, x - g.x) : Math.atan2(g.y - y, g.x - x);
      this.twist = 0;
      return true;
    }
    if (side && !this.find('stick')) {
      f.role = 'stick';
      this.stickMax = 0;
    } else if (!side && !this.find('aim')) f.role = 'aim';
    return true;
  }

  move(id: number, x: number, y: number, t: number): void {
    const f = this.fingers.get(id);
    if (!f) return;
    this.lastTouch = t;
    f.x = x;
    f.y = y;
    f.moved = Math.max(f.moved, Math.hypot(x - f.x0, y - f.y0));
    if (f.role === 'stick') {
      // The base trails a thumb that runs past the rim, so turning back answers at once.
      const dx = x - f.ox, dy = y - f.oy, d = Math.hypot(dx, dy), far = this.stickR * 1.4;
      if (d > far) { f.ox = x - (dx / d) * far; f.oy = y - (dy / d) * far; }
      const push = Math.min(1, d / this.stickR);
      if (push >= this.stickMax) { this.stickMax = push; this.stickAngle = Math.atan2(dy, dx); }
    } else if (f.role === 'pinch') {
      let other: Finger | null = null;
      for (const g of this.fingers.values()) if (g !== f && g.role === 'pinch') other = g;
      if (!other) return;
      const d = Math.max(1, Math.hypot(f.x - other.x, f.y - other.y));
      const a = f.id < other.id ? Math.atan2(other.y - f.y, other.x - f.x) : Math.atan2(f.y - other.y, f.x - other.x);
      const a0 = this.pinchA;
      this.zoom *= d / this.pinchD;
      let da = a - a0;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      this.twist += da;
      while (this.twist >= TWIST_STEP) { this.rot++; this.twist -= TWIST_STEP; }
      while (this.twist <= -TWIST_STEP) { this.rot--; this.twist += TWIST_STEP; }
      this.pinchD = d;
      this.pinchA = a;
    }
  }

  up(id: number, x: number, y: number, t: number): void {
    const f = this.fingers.get(id);
    if (!f) return;
    this.move(id, x, y, t);
    this.fingers.delete(id);
    const dur = t - f.t0;
    if (f.role === 'stick') {
      // (On the deck a quick tap on the stick's side is a shot at that spot, as on the other side.)
      if (this.deck) { if (dur <= TAP_TIME && f.moved < this.stickR * 0.35) this.spots.push({ x: f.x0, y: f.y0 }); }
      else if (dur <= FLICK_TIME && this.stickMax >= 0.7) this.flick = this.stickAngle;
      else {
        // (Where a quick, still tap landed: main.ts answers a hail's reply drawn there, as quick as a mouse's tap.)
        if (dur <= REPLY_TAP && f.moved < this.stickR * 0.35) this.stickTap = { x: f.x0, y: f.y0 };
        if (dur <= TAP_TIME && f.moved < this.stickR * 0.35) {
          if (t - this.lastStickTap <= DOUBLE_GAP) { this.dbl = true; this.lastStickTap = -Infinity; this.pageAt = -1; }
          else {
            this.lastStickTap = t;
            const sc = this.screenOf(f.x0, f.y0);
            if (sc >= 0) { this.pageAt = sc; this.pageT = t; }
          }
        }
      }
    } else if (f.role === 'aim') {
      if (dur <= TAP_TIME && f.moved < 4) {
        const sc = this.deck ? -1 : this.screenOf(f.x0, f.y0);
        if (sc >= 0) { this.pageAt = sc; this.pageT = t; }
        else {
          this.select = this.aimOf(f);
          if (this.deck) this.spots.push(this.select);
        }
      }
    } else if (f.role === 'pinch') {
      // The other finger of the pair is done too, until it lifts.
      for (const g of this.fingers.values()) if (g.role === 'pinch') g.role = 'spent';
    }
  }

  /** Which cockpit screen is at a point (-1: none). */
  private screenOf(x: number, y: number): number {
    const r = this.screens;
    if (!r) return -1;
    for (let s = 0; s < 2; s++) if (r[s * 4 + 2] > 0 && x >= r[s * 4] && y >= r[s * 4 + 1] && x < r[s * 4] + r[s * 4 + 2] && y < r[s * 4 + 1] + r[s * 4 + 3]) return s;
    return -1;
  }

  /** Let go of everything (the controls left the screen, or the page lost focus). */
  cancel(): void {
    this.fingers.clear();
    this.taps.length = 0;
    this.spots.length = 0;
    this.stickTap = null;
  }

  private aimOf(f: Finger): { x: number; y: number } {
    // (On the deck the aim is under the finger: the deck is close, and a crewman is where he is seen.)
    const g = this.deck ? 1 : AIM_GAIN;
    const x = f.x0 + (f.x - f.x0) * g, y = f.y0 + (f.y - f.y0) * g;
    return { x: Math.max(0, Math.min(this.W - 1, x)), y: Math.max(0, Math.min(this.H - 1, y)) };
  }

  /** What the fingers ask for this frame (the one-off parts are used up). `now`: seconds, as the touches were stamped (a screen's tap turns its page once no second tap can come). */
  frame(now = Infinity): TouchFrame {
    let stick: TouchFrame['stick'] = null, stickBase: TouchFrame['stickBase'] = null, aim: TouchFrame['aim'] = null;
    const held = new Set<TouchButton>();
    for (const f of this.fingers.values()) {
      if (f.role === 'stick') {
        const dx = f.x - f.ox, dy = f.y - f.oy, d = Math.hypot(dx, dy), push = Math.min(1, d / this.stickR);
        // A small dead zone: a resting thumb is not a command.
        if (push > 0.15) stick = { x: dx / d, y: dy / d, push: (push - 0.15) / 0.85 };
        stickBase = { x: f.ox, y: f.oy, tx: f.x, ty: f.y };
      } else if (f.role === 'aim') aim = this.aimOf(f);
      else if (f.role === 'button' && f.btn) {
        const b = this.buttons.find((q) => q.id === f.btn);
        // (USE is a tap for most things, but a charging point wants it held: the deck reads both.)
        if (b && (b.hold || b.id === 'use')) held.add(f.btn);
      }
    }
    const out: TouchFrame = {
      stick, stickBase, aim, fire: aim !== null, held, taps: this.taps.slice(), flick: this.flick, double: this.dbl,
      zoom: this.zoom, rotate: this.rot, select: this.select, spots: this.spots.slice(), page: -1, tap: this.stickTap,
    };
    this.stickTap = null;
    if (this.pageAt >= 0 && now - this.pageT > DOUBLE_GAP) { out.page = this.pageAt; this.pageAt = -1; }
    this.spots.length = 0;
    this.taps.length = 0;
    this.flick = null;
    this.dbl = false;
    this.zoom = 1;
    this.rot = 0;
    this.select = null;
    return out;
  }
}

/**
 * The touch buttons and the keys they stand for (the game already reads those keys everywhere). The
 * deck's FIRE and USE are none: the deck reads them itself (FIRE aims for the shot, which Space cannot).
 */
export const TOUCH_KEYS: Record<TouchButton, string> = {
  boost: 'ShiftLeft', missile: 'KeyF', special: 'KeyZ', wing: 'KeyL', context: 'Enter', view: 'KeyC', map: 'KeyM', journal: 'KeyJ', chat: 'KeyY', mute: 'KeyU', pause: 'Escape',
  fire: '', use: '',
};

/** Press the keys a frame's buttons stand for (null: none). `held` keeps the keys held down from frame to frame. */
export function touchKeys(f: TouchFrame | null, keys: KeySink, held: Set<string>): void {
  const want = new Set<string>();
  if (f) {
    for (const b of f.taps) if (TOUCH_KEYS[b]) keys.tapKey(TOUCH_KEYS[b]);
    for (const b of f.held) if (TOUCH_KEYS[b]) want.add(TOUCH_KEYS[b]);
  }
  for (const c of held) if (!want.has(c)) { keys.holdKey(c, false); held.delete(c); }
  for (const c of want) if (!held.has(c)) { keys.holdKey(c, true); held.add(c); }
}

/** The deck's stick is pushed this far (0..1, past the dead zone) to run. */
export const DECK_RUN = 0.9;

/**
 * The on-foot buttons: FIRE in the thumb's corner (larger, it is held most), USE above it, both clear of
 * the feed and the prompt along the foot and of the minimap at the top right; VIEW (top-down or
 * isometric), MENU (and CHAT in a session) along the top between the status panel and the minimap.
 */
function deckButtons(W: number, H: number, r: number, o: TouchLayout): Btn[] {
  const b: Btn[] = [];
  const rf = Math.round(r * 1.3);
  const x = o.lefty ? 6 + rf : W - 6 - rf, fy = H - 6 - rf;
  b.push({ id: 'fire', label: 'FIRE', x: x - rf, y: fy - rf, w: rf * 2, h: rf * 2, round: true, hold: true });
  const uy = fy - rf - 6 - r;
  b.push({ id: 'use', label: 'USE', x: x - r, y: uy - r, w: r * 2, h: r * 2, round: true, hold: false });
  const tabs: [TouchButton, string][] = [...(o.chat ? [['chat', 'CHAT'] as [TouchButton, string]] : []), ['view', 'VIEW'], ['pause', 'MENU']];
  const width = tabs.reduce((s, [, l]) => s + l.length * 4 + 7, 0) + (tabs.length - 1) * 3;
  let tx = Math.round((W - width) / 2);
  for (const [id, label] of tabs) {
    const w = label.length * 4 + 7;
    b.push({ id, label, x: tx, y: 2, w, h: 11, round: false, hold: false });
    tx += w + 3;
  }
  return b;
}

/** How wide a column the deck's buttons take at the screen's edge (the chat and the feed keep out of it). */
export function deckColumn(pad: TouchPad): number {
  let w = 0;
  for (const q of pad.buttons) if (q.round) w = Math.max(w, pad.lefty ? q.x + q.w : pad.W - q.x);
  return w + 4;
}

/** A touch frame as the deck's controls (game/boarding.ts): the stick walks, a finger on the deck aims and fires, FIRE aims for itself. */
export function deckTouch(f: TouchFrame): FootDevice {
  const fire = f.held.has('fire');
  return {
    stick: f.stick, run: !!f.stick && f.stick.push >= DECK_RUN, aimAt: f.aim, aimDir: null,
    fire: fire || f.fire, assist: fire && !f.aim, use: f.taps.includes('use'), useHeld: f.held.has('use'), key: -1, back: false, taps: f.spots,
  };
}
