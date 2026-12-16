/**
 * The stage a set is built on: the three cached layers (backdrop, glass,
 * foreground), the registered animations, walking lanes, blinking lamps, and
 * the hotspots and ship rect the set lays out. Sets fill it in once; the scene
 * replays it every frame.
 */
import { hex } from '../../render/color';
import { Kit, rng, type BlinkFn, type Pal, type Rect, type Surf } from './kit';

/** 'armory': the weapons shop (personal gear for boarding: gear.ts), at military outposts, shipyards and pirate dens (gear.ts sellsArms). */
export type ServiceId = 'market' | 'shipyard' | 'contracts' | 'repair' | 'bar' | 'armory' | 'arcade' | 'launch';

export interface SceneContext {
  kind: 'station' | 'planet';
  /** Station type: 0 trading post, 1 military outpost, 2 research station, 3 shipyard, 4 refinery, 5 sensor array, 6 mining platform, 7 pirate den. */
  type: number;
  /** Owning race 0..8: 0 Helios, 1 Nadir, 2 Vex, 3 Ossar, 4 Thyren, 5 Kaelos, 6 Morvak, 7 Dreyne, 8 Ixara. */
  race: number;
  /** Planets only: 'ocean' | 'desert' | 'inhabited' | 'industrial' | 'ice' | 'rock' | 'toxic' | 'crystal' | 'lava' | 'gas'; and the atmosphere color 0xRRGGBB (or -1 for none). */
  planetKind?: string;
  atmo?: number;
  seed: number;
  name: string;
  /** Services this base offers; only these get hotspots. 'launch' is always present. */
  services: ServiceId[];
  /** The pilot's ship (who built it and its class), for the repair bay. */
  hull?: { race: number; cls: number };
}

export interface Hotspot { id: ServiceId; x: number; y: number; w: number; h: number; label: string }

export const LABELS: Record<ServiceId, string> = { market: 'MARKET', shipyard: 'SHIPYARD', contracts: 'CONTRACTS', repair: 'REPAIR BAY', bar: 'BAR', armory: 'ARMS', arcade: 'ARCADE', launch: 'LAUNCH' };

/** Sign colour per service, shared by every set so a colour means the same thing everywhere. */
export const SIGN_C: Record<ServiceId, number> = {
  market: hex(0xf2d36b),
  shipyard: hex(0x6ff3ff),
  contracts: hex(0xb8ff9a),
  repair: hex(0xffa040),
  bar: hex(0xff6ad0),
  armory: hex(0xff6a4a),
  arcade: hex(0xff4fa8),
  launch: hex(0x6aff8a),
};

/**
 * How the pilot's ship is drawn into a scene: centred in `spot` with its keel on the spot's
 * bottom at `zoom` (0: fitted to the spot, as on the concourse), clipped to `clip` when it is
 * seen through a window.
 */
export interface ShipView {
  spot: Rect; zoom: number; clip: Rect | null;
  /** Inside the clip, 1 where the window's glass is (screen-sized). */ mask?: Uint8Array;
  /** In place of zoom: scaled so her drawn outline fills this share of the spot (whichever of across or tall is tighter). */ fit?: number;
}

export interface Blink { x: number; y: number; w: number; h: number; c: number; rate: number; ph: number; duty: number }

/** An animation: z 0 under the glass layer, 1 among the actors (sorted by y), 2 over the foreground. */
export interface Anim { z: 0 | 1 | 2; y: number; draw: (s: Surf, t: number) => void }

/** A strip of floor people walk along (feet on row y); `t` picks the far (0) or near (1) figure size. */
export interface Lane { y: number; x0: number; x1: number; t: number }

export interface Person { lane: Lane; race: number; speed: number; ph: number; skin: number; garb: number; idle: boolean; x: number }

export class Stage {
  readonly top = 22;
  readonly bot: number;
  readonly bg: Surf;
  readonly glass: Surf;
  readonly fore: Surf;
  readonly kit: Kit;
  readonly p: Pal;
  readonly race: number;
  /** Build-time random source (layout, props). */
  readonly rnd: () => number;
  /** Actor random source (kept separate so layout changes do not reshuffle the crowd). */
  readonly ar: () => number;
  /** Seeded arrangement: mirrored layout and which of the set's variants (0..2) runs. */
  readonly mirror: boolean;
  readonly variant: number;
  readonly has: Set<ServiceId>;
  blinks: Blink[] = [];
  anims: Anim[] = [];
  lanes: Lane[] = [];
  people: Person[] = [];
  hot: Hotspot[] = [];
  ship: Rect | null = null;
  /** Repair bay: how the caller draws the pilot's ship there (scale, and the window it is seen through). */
  shipView: ShipView | null = null;
  /** The hotspot under the pointer while the player chooses (Razz turns to it). */
  focus: Rect | null = null;
  /** Where Razz stands, once placed. */
  razz: Rect | null = null;

  constructor(readonly ctx: SceneContext, readonly W: number, readonly H: number) {
    this.bot = H - 13;
    const mk = (): Surf => ({ width: W, height: H, color: new Uint32Array(W * H) });
    this.bg = mk();
    this.glass = mk();
    this.fore = mk();
    this.race = ((ctx.race % 9) + 9) % 9;
    this.kit = new Kit(this.race);
    this.p = this.kit.p;
    const station = ctx.kind === 'station';
    this.rnd = rng((ctx.seed ^ 0x5bd1e995) + (station ? 17 : 91) + ctx.type * 131);
    this.ar = rng((ctx.seed ^ 0x2c1b3c6d) + 7);
    const h = (Math.imul(ctx.seed | 0, 2654435761) >>> 0) ^ (ctx.type * 40503);
    this.mirror = ((h >>> 7) & 1) === 1;
    this.variant = (h >>> 11) % 3;
    this.has = new Set<ServiceId>(ctx.services);
    this.has.add('launch');
  }

  /** Register a blinking lamp; its dim (off) state is painted into the backdrop now. */
  blink: BlinkFn = (x, y, c, rate, ph, duty, w = 1, h = 1) => {
    this.blinks.push({ x, y, w, h, c, rate, ph, duty });
  };

  /** Mirror an x coordinate (of something `w` wide) when the seed flips the layout. */
  mx(x: number, w = 0): number {
    return this.mirror ? this.W - x - w : x;
  }

  /** Lay out a hotspot for `id` if this base offers it (at least 26 x 22). Returns whether it exists. */
  spot(id: ServiceId, x: number, y: number, w: number, h: number): boolean {
    if (!this.has.has(id)) return false;
    w = Math.max(26, Math.round(w)); h = Math.max(22, Math.round(h));
    x = Math.round(x); y = Math.round(y);
    x = Math.max(0, Math.min(this.W - w, x));
    if (y < this.top + 1) { h -= this.top + 1 - y; y = this.top + 1; }
    if (y + h > this.bot - 1) h = Math.max(22, this.bot - 1 - y);
    y = Math.max(this.top + 1, Math.min(this.bot - h - 1, y));
    this.hot.push({ id, x, y, w, h, label: LABELS[id] });
    return true;
  }

  anim(z: 0 | 1 | 2, draw: (s: Surf, t: number) => void, y = 0): void {
    this.anims.push({ z, y, draw });
  }

  /** Add a lane with `n` people: a share `own` of the owning race, `idle` of them standing about. */
  lane(y: number, x0: number, x1: number, t: number, n: number, garb = 0, idle = 0.2, own = 0.5): Lane {
    const ln: Lane = { y: Math.round(y), x0: Math.round(Math.min(x0, x1)), x1: Math.round(Math.max(x0, x1)), t };
    this.lanes.push(ln);
    const ar = this.ar;
    for (let i = 0; i < n; i++) {
      const g = typeof garb === 'number' ? garb : 0;
      const isIdle = ar() < idle;
      this.people.push({
        lane: ln, race: ar() < own ? this.race : Math.floor(ar() * 9), speed: isIdle ? 0 : 5 + ar() * 8, ph: ar() * 1000,
        skin: Math.floor(ar() * 30), garb: g, idle: isIdle, x: ln.x0 + ar() * (ln.x1 - ln.x0),
      });
    }
    return ln;
  }

  /** Clamp a rect inside the playable band (below the header, above the button row). */
  band(r: Rect): Rect {
    const y = Math.max(this.top + 1, r.y), y1 = Math.min(this.bot - 1, r.y + r.h);
    return { x: r.x, y, w: r.w, h: Math.max(1, y1 - y) };
  }
}
