/**
 * A pilot: one player in a World. Everything that is a player's own lives here (the ship they fly,
 * purse, hold, standing, contracts, armory, and the state of their controls, autopilots, prompts
 * and feed), so one world can hold several pilots in the same sector. What they share (ships,
 * shots, stations, the sector, the beat) stays on World, whose methods act for a pilot by taking
 * one: `world.control(pilot, controls)`, `world.dock(pilot, station)`, `world.buy(pilot, ...)`.
 *
 * Pilot 0 is the host: the single player's pilot, and the one the story follows.
 */
import { clamp } from '../core/math';
import { GOODS, type Mission } from './economy';
import { ARMORY_MAX, SZ_LIGHT, arcOf, noseArc, resale, upgradeResale, type Fit } from './outfit';
import { RACES, R_HELIOS } from './races';
import type { ManeuverKind } from './maneuvers';
import type { Boarding } from './boarding';
import type { BoardSeq, DockSeq, Message, Ship, Station, WarpState } from './world';
import { defaultGear, type Gear } from './gear';

/** How far off the nose a light hull's fixed guns can bear (radians either side), by class: fighter, shuttle, transport, freighter. */
export const GUN_ARC = [0.5, 0.6, 0.75, 1.05];
/** How much fight a hull has in it, by class (a fighter is 1): sizes ambushes and rates a job's risk. */
export const COMBAT_RATING = [1, 0.8, 0.9, 1, 2.5, 4, 7, 10, 12, 16];
/** Seconds a survey point takes to scan. */
export const SCAN_TIME = 3.5;
/** Pilots' colours on the minimap and (later) over their ships: the host gold, then cyan, magenta, green. */
export const PILOT_COLORS = [0xf2d36b, 0x6ff3ff, 0xff7ad8, 0x8fe08a];

/** Half-angle a nose gun bears off the nose on a light hull of this class. */
export function noseArcFor(cls: number, weapon: number): number {
  return noseArc(weapon, GUN_ARC[Math.min(cls, GUN_ARC.length - 1)]);
}

/** One frame of a pilot's flight controls (what a guest sends the host). */
export interface Controls {
  steer: number;
  thrust: number;
  boost: boolean;
  fire: boolean;
  missile: boolean;
  /** Where the guns are aimed on the flight plane; without a valid aim they fire straight ahead. */
  aimX: number;
  aimY: number;
  aimValid: boolean;
  /** Z is held: the ship's special (specials.ts). A press uses it; the mass driver charges while it is held. */
  special?: boolean;
}

/** An evasive maneuver in progress (see maneuvers.ts): time into it, length, side, and where it started. */
export interface Maneuver { kind: ManeuverKind; t: number; dur: number; accent: number; dir: number; h0: number; v0x: number; v0y: number }

export class Pilot {
  /** Flown by the world rather than by controls: a wingman who follows the host and fights (a debug stand-in for a second player). */
  auto: 'wingman' | null = null;
  /** How Razz looks (picked at the start of a new game; none is today's look). Saved with the pilot. */
  razzLook?: 'm' | 'f';
  /** Razz's skin tone, an index into razz.ts RAZZ_TONES (none is the default tone). Saved with the pilot. */
  razzTone?: number;
  credits = 1500;
  debugGod = false;
  debugInfinite = false;
  kills = 0;
  /** A guest's story payouts in hosted campaigns, saved with the pilot (save.ts PilotSave.storyPaid; World.storyPayees). */
  storyPaid: string[] = [];
  /** Standing with each race, -100..100 (hostile at -50). */
  readonly standing: number[] = RACES.map((_, i) => (i === R_HELIOS ? 20 : 0));
  /** Cargo hold, units per commodity. */
  readonly cargo: number[] = GOODS.map(() => 0);
  /** What was paid in total for the units of each good now in the hold (found or looted cargo cost nothing). */
  readonly cargoCost: number[] = GOODS.map(() => 0);
  /** Active contracts (max 3) and side jobs. */
  readonly missions: Mission[] = [];
  /** The contract or side job the HUD's second waypoint is on. */
  tracked: Mission | null = null;
  /** Spare guns carried (salvaged from wrecks or bought), up to ARMORY_MAX; fitted from the OUTFIT tab. */
  armory: Fit[] = [];
  /** Personal gear for boarding: gun, armour, battery and its charge (gear.ts; the weapons shop). */
  gear: Gear = defaultGear();
  /** Warp fuel in the tank: each jump burns some, and any base refills it for credits. */
  fuel = 7;
  /** Seconds until the warp drive has cooled enough to jump again. */
  warpCool = 0;
  /** The feed: what the world has told this pilot lately. */
  readonly messages: Message[] = [];

  docked: Station | null = null;
  dockPrompt: Station | null = null;
  /** In dock range of a port that will not take her, her standing with its race being hostile: the HUD says so. */
  dockRefused: Station | null = null;
  /** Coming in to a port that would take her, in its dock range, too fast to dock: the HUD says to slow, as gateTooFast does. */
  dockTooFast: Station | null = null;
  /**
   * A friendly lawful ship her stray shot went through (World.strayAt) hails her: WATCH YOUR FIRE, and she answers
   * (World.answerStray: 0 OH, I AM SORRY, 1 DIE, VILE SCUM!; a story ship's hail has no replies, `replies` false). Open
   * since `t` (World time); unanswered it closes after STRAY_ASK s, as sorry. A guest's copy is the host's (OwnWire.stray).
   */
  strayHail: { ship: Ship; replies: boolean; t: number } | null = null;
  /** The hail that closed unanswered last, and when (World time): a guest's answer on its way may still be for it (STRAY_LATE). */
  strayLate: { ship: Ship; replies: boolean; t: number } | null = null;
  /** When each ship she was sorry to (or did not answer) may hail her again (World time). */
  readonly strayQuiet = new WeakMap<Ship, number>();
  /** Set when a docking or landing completes; the caller opens the base screen and clears it. */
  dockedEvent: Station | null = null;
  /** Where the pilot last docked (sector index + station), for respawns. */
  lastDock: Station | null = null;
  lastDockSector = 0;
  deadTimer = 0;
  /** Inside a nebula: sensors and missile locks are jammed. */
  jammed = false;

  /** Ship picked with the right mouse button (its details panel is shown). */
  selected: Ship | null = null;
  /** Missile lock: the ship being locked on to and how far along (0..1); `lock` once complete. */
  lockOn: Ship | null = null;
  lockT = 0;
  lock: Ship | null = null;
  /** Seconds to the next lock-building tick sound. */
  lockWait = 0;
  lockTickLine = -1;

  /** The boost ran dry and has not recovered enough to fire again. */
  /** World time of the last hit tick sent to this pilot (a few a second at most: world.ts damage). */
  tickAt = -9;
  boostSpent = false;
  /** The beat line the boost refill was last paid on (one pulse a beat). */
  boostPaidLine = -1;
  /** When the last beat paid into the boost meter (the HUD flashes it). */
  boostPulse = -9;

  /** True while the pilot is inside the current gate's ring and slow enough to jump. */
  gatePrompt = false;
  /** Inside the ring but moving too fast for the gate to lock on. */
  gateTooFast = false;
  /** Over a planet with a surface: its pseudo-sector (World.startDescent; -1: none). On a surface: whether they may climb out (no hostile close). */
  descendPrompt = -1;
  /** Over a planet with a surface but moving too fast to go down (the HUD says to slow, as gateTooFast does). */
  descendTooFast = false;
  /** GLASSWAKE ARCHIVE's missing clearance has been called out on this approach. */
  clearanceTold = false;
  climbPrompt = false;
  /** Seconds the pilot has held into the storm wall (two climb the party out). */
  wallHold = 0;
  /** The descent or climb, flown on autopilot (World.descent): where she started and the course she dives on. */
  surfaceSeq = { fromX: 0, fromY: 0, fromH: 0, course: 0 };
  readonly warp: WarpState = { phase: 0, t: 0, dur: 0, target: null, menu: false, sel: 0 };
  readonly dockSeq: DockSeq = { phase: 0, t: 0, dur: 0, st: null, pad: [0, 0, 0], pt: -1, fromX: 0, fromY: 0, fromH: 0, vx: 0, vy: 0, course: 0, mode: 'pad' };
  /** Asked to dock with every fitting point taken: holding off this station for the next one (World.updateHolds). */
  dockHold: Station | null = null;
  /** When the hold began (World.time): the longest held gets the next free point. */
  holdSince = 0;
  /** A hostile warship with her shields down, close enough to board. */
  boardPrompt: Ship | null = null;
  /** On a hive world, over the clearing at the hive's mouth with no bug close: Enter lands there and goes in on foot (World.beginHive). */
  hivePrompt = false;
  /**
   * The hive (docs/planet-plan.md 3.1): 1 the flare down to the site, 2 down (the pilot is in the hive on foot,
   * `boarding` has the controls), -1 the climb back up to the flight plane. `course`: the heading she lands on.
   */
  readonly hiveSeq = { phase: 0, t: 0, dur: 0, fromX: 0, fromY: 0, course: 0 };
  /** A captured ship close alongside: Enter takes her helm. */
  commandPrompt: Ship | null = null;
  /**
   * Boarding: 1 come alongside, 2 cut in, 3 aboard (the interior has the controls), -1 cast off.
   * `side` is the flank of the target the pilot's ship latches on to, `along` where on her keel.
   */
  readonly boardSeq: BoardSeq = { phase: 0, t: 0, dur: 0, ship: null, side: 1, along: 0, fromX: 0, fromY: 0, fromH: 0 };
  /** The fight inside a boarded ship, while this pilot is aboard her (in a session: the ship's one interior, shared with whoever else boards her; on a guest, their mirror of it). */
  boarding: Boarding | null = null;
  /** In a session: aboard a boarded ship with their own ship shot away from her flank (they leave by escape pod). */
  stranded = false;
  /**
   * Crewing a friend's warship: the ship this pilot is a gunner aboard (their own is stowed in her,
   * out of space, until they launch).
   */
  crewOf: Ship | null = null;
  /** Gunner: the battery they work aboard her (world.ts B_PORT, B_STARBOARD or B_PD; 0, the helm, when not crewing). */
  battery = 0;
  /** A friend's warship close alongside with a free gunner's seat: Enter joins her crew. */
  crewPrompt: Ship | null = null;
  /** Gunner: seconds a launch order still stands (the launchers fire on the next beat they may, inside it). */
  crewMissile = 0;
  /**
   * Seconds a pilot's own launch order (F) still stands. Missiles leave on the music (a light hull's on a
   * hi-hat, a warship's launchers on every other beat), so a press waits for the next one it may go on
   * rather than counting only if that very frame fell on it (it seldom did: F seemed not to work).
   */
  missileAsk = 0;

  /** False while the cursor is outside the arc the fixed guns can bear on (they fire along its edge). */
  aimInArc = true;
  /** Where (and when, on the world clock) the pilot last ran into the sector's edge, for the barrier grid. */
  edgeHit: { x: number; y: number; t: number; power: number } | null = null;
  edgeTouching = false;
  edgeSaid = -1e9;
  maneuver: Maneuver | null = null;
  maneuverCool = 0;
  flareCool = 0;
  maneuverSaid = -1e9;
  /** They have been told once that warships do not do stunts: once is enough (a helm double-taps all the time). */
  toldHeavy = false;
  /** Z this frame and last (a press is the change), and when the pilot was last told why the special would not go. */
  spWant = false;
  spHeld = false;
  spSaid = -1e9;

  /** The weapon inputs this frame (turret batteries read them). */
  pfire = false;
  pmissile = false;
  paimX = 0;
  paimY = 0;
  paimValid = false;
  /** Whether the trigger was held last frame. */
  gunHeld = false;
  /** Per nose hardpoint: the first sixteenth line it may fire on again. */
  slotNext: number[] = [];
  readonly steerCmd = { steer: 0, thrust: 0 };

  constructor(
    readonly id: number,
    public name: string,
    /** 0xRRGGBB. */
    public color: number,
    /** The ship this pilot flies (World swaps it when they change hulls). */
    public ship: Ship,
  ) {
    ship.pilot = this;
  }

  /** Docked, in the hands of the docking / landing / boarding autopilot, aboard another ship, in the hive, or crewing a friend's: nobody shoots at the pilot. */
  get berthed(): boolean {
    return this.docked !== null || this.dockSeq.phase !== 0 || this.boardSeq.phase !== 0 || this.hiveSeq.phase !== 0 || this.boarding !== null || this.crewOf !== null;
  }

  /** True while the pilot's ship is down on a planet (it is not drawn). */
  get landed(): boolean {
    const d = this.dockSeq;
    return d.mode === 'planet' && (this.docked !== null || d.phase === 3);
  }

  /** 0..1: how far the view is lost in a planet's atmosphere (landing and lift-off). */
  get landFade(): number {
    const d = this.dockSeq;
    if (d.mode !== 'planet') return 0;
    if (this.docked || d.phase === 3) return 1;
    const k = d.dur > 0 ? Math.min(1, d.t / d.dur) : 1;
    if (d.phase === 2) return clamp((k - 0.5) / 0.45, 0, 1);
    if (d.phase === -1) return clamp(1 - k / 0.5, 0, 1);
    return 0;
  }

  /** Mid-roll or over the top of a fast 180: shots pass through. */
  get dodging(): boolean {
    const m = this.maneuver;
    if (!m) return false;
    const e = m.t / m.dur;
    return (m.kind === 'roll' && e > 0.1 && e < 0.8) || (m.kind === 'flip' && e > 0.2 && e < 0.7);
  }

  /** How much warp fuel the pilot's hull carries. */
  get fuelMax(): number {
    return 6 + this.ship.cls;
  }

  /** How much fight the pilot's ship has in it (a fighter is 1). */
  get combatRating(): number {
    return COMBAT_RATING[this.ship.cls] ?? 1;
  }

  /** The different arcs the pilot's nose guns bear on, widest first (none for a warship: its turrets have arcs of their own). */
  get gunArcs(): number[] {
    const p = this.ship;
    if (p.mounts.length) return [];
    const out: number[] = [];
    for (const f of p.fixed) {
      if (!f) continue;
      const a = noseArcFor(p.cls, f.weapon);
      if (!out.some((b) => Math.abs(b - a) < 1e-4)) out.push(a);
    }
    return out.sort((a, b) => b - a);
  }

  /** Half-angle of the pilot's widest gun arc, in radians (0 for a warship). */
  get gunArc(): number {
    return this.gunArcs[0] ?? 0;
  }

  /** The half-arc (radians) gun `weapon` would cover on the pilot's hardpoint `i`. */
  arcOn(i: number, weapon: number): number {
    const p = this.ship;
    if (p.mounts.length) {
      const m = p.mounts[i];
      return m ? Math.min(m.hp.half, arcOf(weapon)) : 0;
    }
    return noseArcFor(p.cls, weapon);
  }

  cargoUsed(): number {
    return this.cargo.reduce((a, b) => a + b, 0);
  }

  /** What each unit of a good in the hold cost on average (0 if there is none, or it was found). */
  paidFor(good: number): number {
    return this.cargo[good] > 0 ? this.cargoCost[good] / this.cargo[good] : 0;
  }

  /** The pilot's hardpoints: their size, whether they are fixed nose guns, and what is fitted. */
  hardpoints(): { size: number; fixed: boolean; fit: Fit | null }[] {
    const p = this.ship;
    if (p.mounts.length) return p.mounts.map((m) => ({ size: m.size, fixed: false, fit: m.weapon >= 0 ? { weapon: m.weapon, tier: m.tier } : null }));
    return p.fixed.map((f) => ({ size: SZ_LIGHT, fixed: true, fit: f ? { ...f } : null }));
  }

  /** Every hardpoint's fitting, for a saved game. */
  fitsState(): (Fit | null)[] {
    const out = this.hardpoints().map((h) => h.fit);
    if (this.ship.debugRack !== undefined) out.push(this.ship.debugRack);
    return out;
  }

  /** Current hull's trade-in value: the hull at sixty per cent, and whatever guns and systems are fitted to it at half their price. */
  tradeIn(): number {
    return Math.round(this.ship.def.price * 0.6) + this.systemsResale() + this.hardpoints().reduce((a, h) => a + (h.fit ? resale(h.fit.weapon, h.fit.tier) : 0), 0);
  }

  /** The part of a trade-in that is the hull's fitted systems (shields, engines, thrusters, boost): half what their Mks cost. */
  systemsResale(): number {
    return upgradeResale(this.ship.cls, this.ship.upgrades);
  }

  /** What the pilot's own hull fetches when they move to a prize: the hull at trade-in, its systems at half, and the guns the armory has no room for. */
  hullSale(): number {
    let room = ARMORY_MAX - this.armory.length, paid = Math.round(this.ship.def.price * 0.6) + this.systemsResale();
    for (const h of this.hardpoints()) if (h.fit) { if (room > 0) room--; else paid += resale(h.fit.weapon, h.fit.tier); }
    return paid;
  }

  /** Station contracts on the books (three at most). */
  get contracts(): Mission[] {
    return this.missions.filter((m) => !m.side);
  }

  /** Side jobs taken from barkeeps (three at most; a distress call does not count). */
  get sideJobs(): Mission[] {
    return this.missions.filter((m) => m.side && m.kind !== 'distress');
  }

  /** How far along the current survey scan is, 0..1 (0 when not scanning), for the HUD. */
  get scanning(): number {
    for (const m of this.missions) if (m.kind === 'survey' && !m.done && !m.failed && (m.scan ?? 0) > 0) return (m.scan ?? 0) / SCAN_TIME;
    return 0;
  }
}
