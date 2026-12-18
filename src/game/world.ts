/**
 * Gameplay: a frontier sector of nine races. The pilot, Razz, flies a small
 * courier, trades between race-owned stations, takes missions, upgrades to
 * bigger hulls at shipyards, and follows Corwin Vann's trail ("The Inheritance").
 *
 * Every ship has a race, a hull class and a role:
 *   merchants haul between stations and flee pirates; patrols guard their
 *   station and punish anyone who provokes them; pirates prey on everyone; the
 *   story sends a tail, enforcers, a Combine hauler and the Ashgrave after Razz,
 *   and Mara Jane's ship for Razz to escort.
 * Standing with each race (-100..100) moves with what the pilot does and sets
 * prices and how patrols treat them. The simulation is 2D on the ecliptic, so
 * every camera view plays the same game.
 *
 * A world holds one pilot or several (pilot.ts): what is a player's own lives on
 * their Pilot, and the methods here that act for a player take one. Pilot 0 is
 * the host, the single player's; the story is theirs.
 *
 * Hulls follow the original game's size ladder (a 20-unit fighter up to a 560-unit
 * dreadnought). Warships fight with turret batteries (weapons.ts), carriers launch
 * fighter wings, capital hulls are solid and shove asteroids aside, and an
 * in-sector warp drive (the original's WarpSystem) crosses the large sectors.
 */
import type { DebugEnemy } from './debug';
import { ROCK_SCALE, SECTOR, SECTORS, SPREAD, STATION_MODEL, Sector, type PlanetDef, type StationDef } from '../world/sector';
import { BAND_Z, CITY_BAND, Surface, TRENCH_SURFACE, isTrench, parentSector, sectorDef, sectorName, surfaceDefOf, surfaceIndexOf, validSector, type CityDef } from '../world/surface';
import { TRENCH_X, TR_RUN, Trench, WELL_Y, type TrenchWire } from './trench';
import { overSpindle, spindleFrame } from '../world/spindle';
import { TOWER_SCALE, cityScenery, towerModel, towerPoints } from './cityModels';
import { AUTO_TURRET_SIZE, LAYOUTS, TURRET_SIZE, WEAPONS, W_CANNON, W_FLAK, W_LASER, W_MISSILE, W_RAIL, autoLayout, autoTurretFor, mountPoints, titanLayout, turretFor, type Hardpoint, type WeaponSpec } from './weapons';
import { MASSIVE_KEY, MASSIVE_WRECKS, TITAN, TITAN_NAMES, WING, massiveWreckSpot, titanLawful, titanRoll, wingSize } from './titans';
import { ROCK_CRYSTAL, type Models, type RockModel } from './models';
import { makeInstance, type StackInstance, type StackModel, type StackRenderer } from '../render/stack';
import { Particles } from '../render/particles';
import { ShieldFx, shellAxes } from '../render/shieldFx';
import { hex, shade } from '../render/color';
import { mulberry32 } from '../core/noise';
import { TAU, clamp, damp, wrapAngle } from '../core/math';
import {
  C_DESTROYER, C_FIGHTER, C_FREIGHTER, C_FRIGATE, C_SHUTTLE, C_TRANSPORT, C_CRUISER, C_DREADNOUGHT, C_BATTLECRUISER, C_CARRIER,
  CAPITAL_LEN, CLASSES, RACES, R_HELIOS, R_MORVAK, R_OSSAR, factionName, modelId, topSpeed, type ClassDef,
} from './races';
import { voxelEngines, voxelModel, voxelModelFinish, voxelModelTinted, voxelModelWreck, voxelSize } from './shipModels';
import { FINISH_NAMES, FIN_CHROME, FIN_GOLD, FIN_STOCK } from '../render/metal';
import { berthAxes, berthClearance, berthGlide, dockColumns, dockPartBounds, type BerthPose, type DockBounds } from './berth';
import { dockPointsOf, emitParts, makeParts, poseParts, type DockPointDef, type StationPart } from './stationParts';
import { GOODS, G_CONTRABAND, G_FUEL, G_MINERALS, G_TECH, G_WEAPONS, Market, ST_DEN, ST_MILITARY, ST_MINING, ST_REFINERY, ST_RESEARCH, ST_SENSOR, ST_SHIPYARD, ST_TRADING, generateMissions, type Mission } from './economy';
import { SKIMMER_SHIELD, keyFlag, type KeyId } from './keys';
import { INTERLUDE_PAY, Story, newCampaign, spawnTag, storyAllies, type Spawn, type StoryChannel, type StoryHost, type StoryRecord } from './story';
import { CoopStory } from './coopStory';
import { Tutorial, type Lesson } from './tutorial';
import { MANEUVER_COST, MANEUVER_DUR, MANEUVER_NAME, type ManeuverKind } from './maneuvers';
import { SPECIALS, Specials, makeDrone, specialOf, type SpecialDef } from './specials';
import { ARMORY_MAX, FIXED, MAX_TIER, SIZE_NAMES, SZ_MEDIUM, AUTO_CAPITAL_REACH, autoTurrets, type AutoLevel, TIER_DMG, arcOf, fits, gunName, gunPrice, mountSize, paintPrice, resale, stockAt, type Fit } from './outfit';
import { BOOST_PULSE, TIER_NAMES, UPGRADE_NAMES, cleanUpgrades, shieldRegenOf, upgradeFits, upgradePrice, upgradeStats, U_TURRETS, type Upgrades } from './outfit';
import { loadoutOf, rating } from './rating';
import { battCap, cleanGear, isDefault, rechargeGear, sellsArms, shopGear, type Gear } from './gear';
import { PILOT_COLORS, Pilot, SCAN_TIME, noseArcFor, type Controls, type Maneuver } from './pilot';
import { SAVE_VERSION, STORY_PAID_MAX, loadedHull, spreadPilot, type ArcadeScores, type PilotSave, type SaveData, type SessionPilot, type SessionSave } from './save';
import type { ResumeMotion } from './resume';
import type { PortActions, PortResult, PortVerb } from './port';
import { Boarding, type BoardWire, type BoardingSetup, type ShipSystem, type Tally } from './boarding';
import { sfx, type SfxName, type SfxOpts } from '../audio/sound';
import { BPM } from '../audio/music';
import { DIFFICULTIES, D_NORMAL, cleanDifficulty, type Difficulty } from './difficulty';
import { ACID_CORE, ACID_GLOW, BUG_KINDS, Bugs, K_ACID, K_BROOD, ROLE_FAUNA, bugsScale, dressBug, type BugState } from './bugs';
import { PATROL_PASS, WRECK_LOGS, WRECK_NAMES, bearingText, compass, jobPos, rollJobs, surfacePatrol } from './quests';

export { Pilot, type Controls } from './pilot';

export const ROLE_PLAYER = 0, ROLE_MERCHANT = 1, ROLE_PATROL = 2, ROLE_PIRATE = 3, ROLE_BOSS = 4;
/** Seconds between the story enforcers' waves (keepStoryFight; the balance sim waits as long). */
export const ENFORCER_GAP = 10;
/** Story ships sent in for the pilots beyond the first in a session (docs/coop-story.md): they withdraw with the beat's own. */
export const PARTY_TAG = 'party';
/** How far from its haunt a side episode's pirate pack goes after prey (units). */
export const SIDE_PACK_LEASH = 3000;
/** A ship the story marks for the pilot (gold on the radar and map, bracketed on the HUD): tagged, and not one of the party's extra fighters. */
export const storyMark = (s: { tag: string }): boolean => !!s.tag && s.tag !== PARTY_TAG;
/** How much more of a story ship there is for each pilot beyond the first in a session (hull and shield). */
export const PARTY_HULL = 0.4;
/** Mara's run (story.ts mara_run): where her LANTERN waits, and where she is bound. */
export const MARA_FROM = 'KESTREL HAVEN', MARA_TO = 'SHIPYARD DELTA';
/** The patched Ashgrave: her hull and shields as shares of the Chapter 5 fight's (patchAshgrave). */
export const ASH_PATCHED = 0.7;
const SOVEREIGN_DAWN = 'SOVEREIGN DAWN';
const bossName = (s: Ship): string => s.label === SOVEREIGN_DAWN ? SOVEREIGN_DAWN : 'THE ASHGRAVE';
/** A bug (bugs.ts): hostile to every hull, at peace with its own kind, nobody's to talk to or take. */
export { ROLE_FAUNA };

/** One turret on a warship. */
export interface Mount {
  hp: Hardpoint;
  /** The gun fitted here (-1: an empty hardpoint) and its Mk (1-3). The layout's gun is only the default. */
  weapon: number;
  tier: number;
  /** The hardpoint's size (outfit.ts: light, medium, heavy, spinal). */
  size: number;
  /** Where it sits, in hull-model texels. */
  lx: number; ly: number; lz: number;
  /** Turret bearing relative to the nose (radians, + = starboard). */
  yaw: number;
  cd: number;
  target: Ship | null;
  retarget: number;
  inst: StackInstance | null;
  /** On a mirror: the bearing the host last said this turret has (it eases onto it). */
  want?: number;
}

/** A warship's batteries: who works a mount. The helm is the owner's; the rest are gunners' seats, filled in this order. */
export const B_HELM = 0, B_PORT = 1, B_STARBOARD = 2, B_PD = 3;
export const BATTERY_NAMES = ['HELM', 'PORT BATTERY', 'STARBOARD BATTERY', 'POINT DEFENCE AND LAUNCHERS'];
export const BATTERY_SHORT = ['HELM', 'PORT', 'STBD', 'PD'];
/** Gunners' seats by hull class (none below a frigate). */
export const CREW_SEATS = [0, 0, 0, 0, 1, 2, 2, 3, 3, 3];

/**
 * The battery a mount belongs to: flak and launchers are point defence; the spinal rail, anything on
 * the centreline and anything that bears within 45 degrees of the bow are the helm's forward guns;
 * the rest go by the side of the hull they sit on.
 */
export function mountBattery(m: Mount): number {
  if (m.weapon === W_FLAK || m.weapon === W_MISSILE) return B_PD;
  if (m.weapon === W_RAIL || Math.abs(m.hp.side) < 0.05 || Math.abs(m.hp.arc) <= Math.PI / 4 + 1e-6) return B_HELM;
  return m.hp.side < 0 ? B_PORT : B_STARBOARD;
}

/** The batteries a gunner can work aboard a warship: those with a gun in them, port, starboard, then point defence (never the helm's forward guns). */
export function gunBatteries(s: Ship): number[] {
  const out: number[] = [];
  for (const b of [B_PORT, B_STARBOARD, B_PD]) if (s.mounts.some((m) => m.weapon >= 0 && mountBattery(m) === b)) out.push(b);
  return out;
}

/** How many gunners a warship seats: one to a battery with a gun in it, as many as her class carries. */
export function crewSeats(s: Ship): number {
  return Math.min(CREW_SEATS[s.cls] ?? 0, gunBatteries(s).length);
}

/** The battery a crewing pilot works (B_HELM if they are not at a gunner's seat). */
export function seatOf(pilot: Pilot): number {
  return pilot.crewOf ? pilot.battery : B_HELM;
}

/** The gunner at a mount's battery, or null (the helm has it, or it is on automatic). */
export function gunnerOf(s: Ship, m: Mount): Pilot | null {
  if (!s.crew.length) return null;
  const b = mountBattery(m);
  return b === B_HELM ? null : s.crew.find((q) => q.battery === b) ?? null;
}

export class Ship {
  inst: StackInstance;
  def: ClassDef;
  label: string;
  /** World units per model texel (capitals are drawn larger than their voxel models). */
  scale: number;
  /** Hull length in model texels. */
  texLen: number;
  /** Turret battery (frigates and up). */
  mounts: Mount[];
  /** The paid auto turrets (the AUTO TURRETS upgrade): never in `mounts`, whose length means a warship. Empty at level 0. */
  autos: Mount[] = [];
  /** Seconds since this ship last took damage (shows its health bar). */
  hitT = 99;
  /**
   * The last four hits that reached her hull (World.damage, host and mirror alike): bearing off her nose
   * (radians, + to starboard) and the world time, in pairs; `hullHitN` counts every one (the cockpit's
   * damage page, the flinch and the sparks read it: ui/cockpit/fx.ts).
   */
  readonly hullHits = new Float32Array(8);
  hullHitN = 0;
  /** The carrier that launched this fighter, or null. */
  mother: Ship | null = null;
  /** Turret reach multiplier: the biggest hulls carry the longest guns. */
  rangeMul = 1;
  launchCd = 5;
  /** Hull geometry (world units): capsule half-length and radius; hardpoints in texels. */
  half: number;
  rad: number;
  length: number;
  /** Her full width (world units), wingtip to wingtip as the model has it. */
  beam: number;
  /** She docks at a station's berths, not its pads: a capital hull, or one too wide for a pad. */
  takesBerth: boolean;
  guns: number[];
  engines: number[];
  /** Retro nozzles near the nose (local x, y, z triples), fired forward to slow or reverse. */
  retros: number[] = [];
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0;
  heading = 0;
  angVel = 0;
  /** Roll and pitch an evasive maneuver added to the model last frame (taken off again before the bank eases). */
  mRoll = 0;
  mPitch = 0;
  /** The maneuver shown at a remote ship's interpolated position. */
  remoteManeuver: Pick<Maneuver, 'kind' | 't' | 'dur' | 'dir' | 'accent'> | null = null;
  throttle = 0;
  hull: number;
  hullMax: number;
  shield: number;
  shieldMax: number;
  shieldDelay = 0;
  cd1 = 0;
  cd2 = 0;
  gunSide = 0;
  /** Light hulls: what is fitted in each nose hardpoint (null: empty). Only the pilot's are used; others fire their class guns. */
  fixed: (Fit | null)[] = [];
  alive = true;
  upgrades: Upgrades = [0, 0, 0, 0, 0];
  boostMax = 1;
  boostPulse = BOOST_PULSE;
  private fittedShieldRegen = 0;
  boost = 1;
  /** An override for the built-in light-hull rack, written only when fitted in DEBUG. */
  debugRack?: Fit | null;
  boosting = false;
  // AI
  target: Ship | null = null;
  home: Station | null = null;
  dest: Station | null = null;
  /** Putting in at a station, in port there, or lifting off (World.updateVisits): null the rest of the time. */
  visit: DockSeq | null = null;
  /** How long she stays in port (seconds). */
  visitStay = 0;
  aiTimer = 0;
  orbit = 1;
  /** A nose-gunned hull breaking off after a pass: she runs out until well clear, then turns in again. */
  extending = false;
  /** A light hull jinking out of her foe's arc (seconds left); opening out from point blank for another pass. */
  jinkT = 0;
  opening = 0;
  fleeing = 0;
  aiSteer = 0;
  aiThrust = 0;
  /** The pilot who flies this ship (null: the AI does). */
  pilot: Pilot | null = null;
  /** Friends aboard as gunners, in the order they came aboard (each works the battery in their Pilot.battery). */
  crew: Pilot[] = [];
  /** Her pilot is crewing a friend's warship and she is stowed aboard: in the world's list still, but not in space (not drawn, flown, shot at or shoved). */
  stowed = false;
  /** Seconds this lawful ship stays angry after a pilot shot at it, and at which pilot. */
  provoked = 0;
  provokedBy: Pilot | null = null;
  /** Pilots she is fighting besides provokedBy (the one she is after now): each provoked her too, or told her to die. */
  foes: Pilot[] = [];
  /** Seconds each of those foes has been far off (over 2500), as farT is for provokedBy: her hits reset it. */
  foeFar = new Map<Pilot, number>();
  /** Seconds since the pilot she runs from (fleeFrom) last landed a hit on her: far off, she has got away only once they stop. */
  fleeHitT = 99;
  /** When (world time) each pilot last landed a hit on her: a flight from one of them starts its fleeHitT from there. */
  hitBy = new Map<Pilot, number>();
  /** Mirror only: the pilots she lets a shot through (pilotBit; World.spares), as the host last said (SF_SPARES). */
  spareMask = 0;
  /** Grudge toward one pilot (aggro at 2.5), seconds since their last hit, world time of the last warning, seconds the provoker has been far off. */
  grudge = 0;
  grudgeBy: Pilot | null = null;
  grudgeT = 99;
  warnAt = -99;
  farT = 0;
  /** Running from this ship (a lawful ship that judged the fight lost, or a pirate that met something far stronger), seconds left, and whether she said so. */
  fleeFrom: Ship | null = null;
  fleeT = 0;
  fleeSaid = false;
  /** A pirate keeping her distance from a pilot too strong to charge. */
  stalk: Ship | null = null;
  /** Where a raider with nothing to chase lurks, in a sector with no den: where she came in (NaN: not set yet). */
  hauntX = NaN;
  hauntY = NaN;
  /** Story tag: 'tail' | 'enforcer' | 'escort' (rides with the enforcers' frigate) | 'boss' | 'hauler' | 'vip' (a ship Razz escorts) | 'ally' (Razz's, in the finale) | ''. */
  tag = '';
  /** A combat-test ship (scenarios.ts): she fights to the end, never stalking or breaking off from a pilot she cannot beat. */
  committed = false;
  /** The escort contract this freighter flies under (null = none). */
  escortOf: Mission | null = null;
  /** Systems knocked out by a boarding party. */
  down: ShipSystem[] = [];
  /** Her bridge was taken: she has struck her colours and drifts, a threat to no one. */
  captured = false;
  prizeCrew: number[] = [];
  /** Seconds until a breached reactor takes the ship apart (-1 = it is sound), and whose boarding party breached it. */
  overloadT = -1;
  saboteur: Pilot | null = null;
  /** A capital shot to zero hull goes up after her countdown (overload): whose shot it was (the kill and the bounty are theirs). */
  sunkBy: Ship | null = null;
  sunkGun: Pilot | null = null;
  /** Who answers for her loss to the law, decided as she was shot down (World.answersFor); undefined: decided as she goes up. */
  sunkPays: Pilot | null | undefined = undefined;
  /**
   * In a session: her interior while a boarding party is aboard, one for everyone who boards her
   * (the host's world steps it; space does not stop). Null in single player, where the interior is
   * the boarding pilot's own.
   */
  raid: Boarding | null = null;
  /** Escort freighter: holding off the station until the pilot comes alongside. */
  holding = false;
  /** Escort freighter: stopped to wait because the pilot fell behind. */
  lagging = false;
  /** Escort freighter: ambushes already sprung on her. */
  ambushes = 0;
  /** A dead hull adrift (World.wrecks): the key for what has been taken from it, and its tumble. */
  derelict = false;
  wreckKey = '';
  spin = 0;
  /** The side job this ship is part of: a hunted raider and her friends, a ship in distress and her attackers, a wreck with a black box. */
  job: Mission | null = null;
  /** The ship that job is about (the quarry, the ship calling for help). */
  lead = false;
  /** On a guest's mirror world: the id this ship has on the host (0: a ship of this world's own). */
  netId = 0;
  /** On a mirror: the roll and pitch the host says a maneuver is adding to this ship's model. */
  xRoll = 0;
  xPitch = 0;
  /**
   * Her race's special (specials.ts): seconds until it is ready again, seconds it is still in use, and
   * how far its charge or an NPC's wind-up has got (-1: none). On a mirror they are the host's word.
   */
  spCd = 0;
  spT = 0;
  spCharge = -1;
  /** Seconds until an NPC next weighs using it. */
  spLook = 0;
  /** A swarm drone her `mother` called, and the seconds until she leaves. */
  drone = false;
  droneT = 0;
  /** Her finish (metal.ts): stock paint, GOLD or CHROME. Cosmetic by itself; World.elite makes a metal NPC tougher too. */
  finish = FIN_STOCK;
  /** How much larger than her class she is drawn (Ship.grow): 1 for all but titans and massive derelicts. */
  grown = 1;
  /** A titan (titans.ts): a faction flagship on a slow loop of `route` (x, y pairs), making for waypoint `routeK`. */
  titan = false;
  route: number[] | null = null;
  routeK = 0;
  /** A fighter of the wing a pilot's carrier or dreadnought launched on command: out for `droneT` seconds, like a drone. */
  wing = false;
  /** A massive derelict (titans.ts): a dead capital hull, with a deck and a haul to match. */
  massive = false;
  /** A pilot's hull: seconds until her fighter wing can launch again (on a mirror, the host's word). */
  wingCd = 0;
  /** A bug (bugs.ts): its kind, brain and wings. Null for every ship with a crew. */
  fauna: BugState | null = null;

  constructor(public race: number, public cls: number, public role: number, model: StackModel, id: number) {
    this.def = CLASSES[cls];
    this.inst = makeInstance(model, id);
    this.label = `${RACES[race].name} ${this.def.name}`;
    const mid = modelId(race, cls);
    const [w, l, h] = voxelSize(mid) ?? [16, 46, 10];
    this.texLen = l;
    this.scale = this.def.length / l;
    this.inst.scale = this.scale;
    this.length = this.def.length;
    this.half = this.length * 0.42;
    this.rad = Math.max(4, w * this.scale * 0.36);
    this.beam = w * this.scale;
    this.takesBerth = this.length >= CAPITAL_LEN || this.beam > PAD_BEAM;
    this.rangeMul = 1 + Math.max(0, this.length - 150) / 1600;
    this.guns = [];
    const n = this.def.guns;
    for (let k = 0; k < n; k++) {
      const side = n === 1 ? 0 : k % 2 === 0 ? -1 : 1;
      const row = Math.floor(k / 2), rows = Math.max(1, Math.ceil(n / 2) - 1);
      this.guns.push(side * w * 0.28, l * (0.34 - (0.4 * row) / rows), h * 0.2);
    }
    const e = voxelEngines(mid);
    this.engines = e.length ? e : [0, -l * 0.48, 0];
    // As in the original: a pair of retro nozzles either side of the nose, firing forward.
    this.retros = [-w * 0.2, l * 0.4, h * 0.15, w * 0.2, l * 0.4, h * 0.15];
    this.hullMax = this.hull = this.def.hull;
    this.shieldMax = this.shield = this.def.shield;
    // Light hulls carry two light hardpoints in the nose, with Mk I lasers to start.
    this.fixed = cls < C_FRIGATE ? [{ weapon: W_LASER, tier: 1 }, { weapon: W_LASER, tier: 1 }] : [];
    // Turret battery, sitting on the hull's top surface.
    this.mounts = [];
    const layout = LAYOUTS[cls];
    if (layout) this.arm(layout);
  }

  /** Seat a turret battery on the hull's top surface (a titan's is longer than her class's). */
  arm(layout: Hardpoint[]): void {
    this.mounts = [];
    const pts = mountPoints(this.inst.model, layout);
    layout.forEach((hp, k) => {
      const tm = turretFor(WEAPONS[hp.weapon].turret);
      // Turrets share the hull's id, so the outline pass treats them as one silhouette.
      const inst = tm ? makeInstance(tm, this.inst.id) : null;
      if (inst) inst.scale = this.scale * TURRET_SIZE[this.cls];
      this.mounts.push({ hp, weapon: hp.weapon, tier: 1, size: mountSize(hp.weapon), lx: pts[k * 3], ly: pts[k * 3 + 1], lz: pts[k * 3 + 2], yaw: hp.arc, cd: k * 0.37, target: null, retarget: 0, inst });
    });
  }

  /**
   * Draw her `k` times her class's size (a titan, or a massive derelict). Only her scale changes, never
   * her voxel model: her guns, engines and hardpoints are in model texels, so they grow with her.
   */
  grow(k: number): void {
    this.grown *= k;
    this.scale *= k;
    this.inst.scale = this.scale;
    this.length *= k;
    this.half *= k;
    this.rad *= k;
    for (const m of this.mounts) if (m.inst) m.inst.scale = this.scale * TURRET_SIZE[this.cls];
    for (const m of this.autos) if (m.inst) m.inst.scale = this.scale * AUTO_TURRET_SIZE[this.cls];
  }

  /** Seat the auto turrets for the fitted level (none at level 0), aft of the helm on the hull's top surface. */
  private buildAutos(): void {
    const level = this.upgrades[U_TURRETS], t = autoTurrets(this.cls, level);
    this.autos = [];
    if (!t) return;
    const layout = autoLayout(t.count), pts = mountPoints(this.inst.model, layout, 'auto:');
    layout.forEach((hp, k) => {
      const inst = makeInstance(autoTurretFor(), this.inst.id);
      inst.scale = this.scale * AUTO_TURRET_SIZE[this.cls];
      this.autos.push({ hp, weapon: W_FLAK, tier: level, size: SZ_MEDIUM, lx: pts[k * 3], ly: pts[k * 3 + 1], lz: pts[k * 3 + 2], yaw: hp.arc, cd: k * 0.37, target: null, retarget: 0, inst });
    });
  }

  /** Rebuild from stock so a saved fitting or repeated host update never compounds a bonus. */
  setUpgrades(levels: unknown): void {
    const next = cleanUpgrades(levels);
    if (!upgradeFits(this.cls, U_TURRETS)) next[U_TURRETS] = 0;
    if (next.every((v, i) => v === this.upgrades[i])) return;
    const stats = upgradeStats(this.cls, next), stock = CLASSES[this.cls];
    this.upgrades = next;
    this.def = next.some(Boolean) ? { ...stock, shield: stats.shield, accel: stats.accel, turn: stats.turn, turnResp: stats.turnResp } : stock;
    const shieldTop = stats.shield * this.shieldK;
    this.shield = clamp(this.shield + (shieldTop - this.shieldMax), 0, shieldTop);
    this.shieldMax = shieldTop;
    this.fittedShieldRegen = stats.shieldRegen;
    this.boost = clamp(this.boost + (stats.boostMax - this.boostMax), 0, stats.boostMax);
    this.boostMax = stats.boostMax;
    this.boostPulse = stats.boostPulse;
    this.buildAutos();
  }

  /** A multiplier on the fitted shield (the story's cloud-skimmer field); 1 for every other ship. */
  shieldK = 1;

  /** Set `shieldK`, keeping what the shield holds in step with its new capacity. */
  setShieldK(k: number): void {
    if (k === this.shieldK) return;
    const top = this.shieldMax / this.shieldK * k;
    this.shield = clamp(this.shield + (top - this.shieldMax), 0, top);
    this.shieldMax = top;
    this.shieldK = k;
  }

  get shieldRegen(): number {
    // Elites and mission ships can have their own shield capacity.
    return this.upgrades[0] ? this.fittedShieldRegen : shieldRegenOf(this.shieldMax / this.shieldK);
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }

  /** Her race's special. */
  get special(): SpecialDef {
    return specialOf(this.race);
  }

  /** Under a Solar Veil: nothing can see her or lock on to her. */
  get cloaked(): boolean {
    return this.spT > 0 && this.special.key === 'veil';
  }

  /** Inside a Prism Ward: bolts that hit her go back where they came from. */
  get warded(): boolean {
    return this.spT > 0 && this.special.key === 'ward';
  }

  /** Just out of an Ambush Lunge: her guns hit harder. */
  get buffed(): boolean {
    return this.spT > 0 && this.special.key === 'lunge';
  }
}

/** Starbases are drawn (and dock) at this multiple of their voxel models. */
export const STATION_SCALE = 2.25;
/** Station models voxelized finer than the rest (by this factor), so drawn at that much less scale: the small pirate den. */
const STATION_DETAIL: Record<string, number> = { station_den: 2 };
/** How small the ship is drawn once it is down on a planet (it shrinks with the dive). */
const LAND_SIZE = 0.3;
/** How near the hive's mouth a pilot must be to land there, and how far apart the party's ships are set down round it. */
const HIVE_LAND_R = 260, HIVE_PARK_R = 70;
/** What bringing a hive's relic out pays (credits; with the clutches' resin and the bounties). */
const RELIC_PAY = 1200;
/** What is sealed in the hive's heart: on LUMEN SHARD, Corwin's flight recorder (with the Combine's kill order by it). */
const relicOf = (planet: string): string => (planet === 'LUMEN SHARD' ? "CORWIN'S RECORDER" : 'RELIC');
/** Feed line when the pilot's fire collapses a warship's shields. */
const T_SHIELDS = (label: string): string => `${label}: SHIELDS DOWN - CLOSE IN TO BOARD`;

export class Station {
  readonly inst: StackInstance;
  readonly market: Market;
  missions: Mission[] = [];
  missionClock = -1;
  /** Side jobs the barkeep can pass on (rolled when the pilot comes in). */
  jobs: Mission[] = [];
  jobClock = -1;
  patrolTimer = 0;
  /** Docking range (world units). */
  dockRange: number;
  /** A surface port on this planet (landed on, not docked with; nothing is drawn). */
  planet: PlanetDef | null = null;
  hidden = false;
  /** A city on a planet surface: its plan, the buildings round its landing tower, and (the main port) the orbit port it is the same port as ([sector, station index]). */
  city: CityDef | null = null;
  scenery: StackInstance[] = [];
  alias: [number, number] | null = null;
  /** Its voxel model's id (null for the code-built fallbacks), and the model's moving parts (stationParts.ts). */
  modelId: string | null = null;
  parts: StationPart[] = [];
  /** Where ships dock (World.dockPoints, built on first use), and who has each: one ship a point. */
  dockPts: DockPointDef[] | null = null;
  taken: (Pilot | Ship | null)[] = [];

  constructor(readonly def: StationDef, readonly index: number, model: StackModel, id: number, seed: number) {
    this.inst = makeInstance(model, id);
    // Voxelized stations at STATION_SCALE (finer ones at less); the code-built fallbacks for the
    // refinery, mining platform and den (no voxel file) at half the scales they were drawn at (as the voxel ones, 2026-11-21).
    const name = model.name.split('#')[0];
    const scale = name.startsWith('station_') ? STATION_SCALE / (STATION_DETAIL[name] ?? 1)
      : def.type === ST_DEN ? 1.5 : def.type === ST_REFINERY || def.type === ST_MINING ? 2.75 : STATION_SCALE;
    this.inst.scale = scale;
    this.inst.x = def.x;
    this.inst.y = def.y;
    // The station's top sits just under the flight plane, so ships fly over it to dock.
    this.inst.z = -(model.height * scale + 14);
    this.market = new Market(def.type, seed);
    this.dockRange = Math.max(120, model.radius * scale * 0.7);
  }

  get x(): number { return this.def.x; }
  get y(): number { return this.def.y; }
  get lawful(): boolean { return this.def.type !== ST_DEN; }
}

/** A jump gate: an upright ring you fly through, linking sectors. */
export interface Gate {
  /** The frame (fixed). */
  inst: StackInstance;
  /** The inner emitter ring, turning inside the frame (null if its model is missing). */
  ring: StackInstance | null;
  /** How far the ring has turned (radians). */
  spin: number;
  x: number;
  y: number;
  /** Unit vector of the ring's through-axis (ships pass along it). */
  nx: number;
  ny: number;
  links: number[];
}

/** Jump sequence: 0 idle, 1 charging at the gate, 2 transit (screen flash), 3 arriving. */
export interface JumpState {
  phase: number;
  t: number;
  dest: number;
  /** Destination menu open at a hub gate, and its selection. */
  menu: boolean;
  sel: number;
}

/**
 * Docking / landing, flown on autopilot: approach, settle (onto a pad on the station's deck or
 * into a berth alongside it for capital ships, at one of its docking points; or down through a
 * planet's atmosphere), clamp; and on leaving, lift off and depart. Visiting NPCs fly the same.
 */
export interface DockSeq {
  /** 0 none; 1 approach, 2 settle, 3 clamp; -1 lift off, -2 depart (4: a visitor in port). */
  phase: number;
  t: number;
  dur: number;
  st: Station | null;
  /** Planet landings: the spot on the surface (world). */
  pad: [number, number, number];
  /** The station's docking point (World.dockPoints) she is flying to, sitting at, or leaving (-1: none). */
  pt: number;
  fromX: number;
  fromY: number;
  fromH: number;
  /** The ship's velocity when the autopilot took over (the glide starts from it, not from rest). */
  vx: number;
  vy: number;
  /** Planet landings: the heading of the dive (and of the climb back out). */
  course: number;
  mode: 'pad' | 'berth' | 'planet';
}

/** Boarding, flown on autopilot: 1 come alongside, 2 cut in, 3 aboard, -1 cast off (see Pilot.boardSeq). */
export interface BoardSeq {
  phase: number;
  t: number;
  dur: number;
  ship: Ship | null;
  side: number;
  along: number;
  fromX: number;
  fromY: number;
  fromH: number;
}

/** A place the in-sector warp drive can take you. */
export interface WarpTarget {
  label: string;
  x: number;
  y: number;
  /** Where to stop short of it (world units). */
  stop: number;
  kind: 'objective' | 'station' | 'gate' | 'planet';
}

/** Warp sequence (the original's WarpSystem): 0 idle, 1 align, 2 charge, 3 jump, 4 arrive. */
export interface WarpState {
  phase: number;
  t: number;
  dur: number;
  target: WarpTarget | null;
  /** Nav menu open, and its selection. */
  menu: boolean;
  sel: number;
  /** Hostiles were near while the drive charged, so it is spooling the long way (WARP_HOT). */
  hot?: boolean;
  /** The helm has been let go since the drive started: a fresh push on it breaks the charge off. */
  free?: boolean;
  /** The bar index the run-up is aiming for. */
  exitBar?: number;
  /** A convoy jump (docs/convoy.md): the escorted ship that jumps with the pilot, on her drive (host side). */
  convoy?: Ship | null;
  /** This convoy jump was pulled out of warp short of the target (an ambush on the route). */
  interdicted?: boolean;
}

export interface Rock {
  inst: StackInstance;
  rm: RockModel;
  x: number; y: number; z: number;
  vx: number; vy: number;
  r: number;
  hp: number;
  size: number;
  spinY: number; spinP: number; spinR: number;
  alive: boolean;
}

/** An auto turret's shot (Bolt.k): it passes through everything but ships the turrets may shoot. */
export const K_AUTO = 8;

/** A friendly ship's hail over a pilot's stray shot (World.strayAt): her line, and the pilot's two replies (World.answerStray). */
export const STRAY_LINE = 'WATCH YOUR FIRE';
export const STRAY_REPLIES = ['OH, I AM SORRY', 'DIE, VILE SCUM!'] as const;
/** How long such a hail waits for an answer (s), and how long after sorry the same ship keeps quiet (s). */
const STRAY_ASK = 8, STRAY_QUIET = 30, STRAY_LATE = 2;
/** A pilot's bit in a ship's mask of the pilots she lets a shot through (Ship.spareMask, ShipRec SF_SPARES). */
export const pilotBit = (p: Pilot): number => 1 << (p.id % 30);

export interface Bolt {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  dmg: number;
  /** Fraction of damage that ignores shields. */
  pen: number;
  thick: boolean;
  /** Streak length as a fraction of velocity. */
  len: number;
  owner: Ship;
  core: number;
  glow: number;
  missile: StackInstance | null;
  target: Ship | null;
  /** What fired it: 0 a class gun, 1 a nose laser, 2 a nose cannon, 3 a turret, 4 a turret's further pellets (silent), 5 a missile, 6 a shot a prism ward turned back, 7 an acid glob (bugs.ts), 8 an auto turret's shot (K_AUTO: it can only hurt a valid auto target). */
  k: number;
  /** A shot turned back by a prism ward: the ship that first fired it (it can hit her whatever she is to the ward's ship), and how often it has bounced. */
  back?: Ship | null;
  bounce?: number;
  /** A session's guests have been told of it (see takeBolts). */
  sent?: boolean;
  /** The gunner who fired it from a friend's warship: the hit, the kill and its bounty are theirs, not her owner's. */
  by?: Pilot | null;
  /** An acid glob (bugs.ts): its whole flight in seconds, which its arc is drawn over. */
  arc?: number;
}

export interface Pickup {
  x: number; y: number; z: number;
  vx: number; vy: number;
  value: number;
  /** Commodity granted (-1 = credits only). */
  good: number;
  qty: number;
  t: number;
  inst: StackInstance;
  /** A side job's cargo pod: it counts toward the job, not the hold, and does not drift away. */
  job?: Mission;
  /** A weapon crate: the gun goes into the armory. */
  gun?: Fit;
}

export interface Message {
  text: string;
  color: number;
  age: number;
  /** Who said it, when someone did (a hostile's hail, a teammate): the cockpit's COM screen shows them (ui/cockpit/screens.ts). */
  from?: Ship | string;
}

const ramp = (...c: number[]) => Uint32Array.from(c.map(hex));
const FIRE = ramp(0xffffff, 0xfff3b0, 0xffd04a, 0xff8a2e, 0xd8432b, 0x7a3a33, 0x4a4040);
const SMOKE = ramp(0x8a8a9a, 0x6a6a7c, 0x4e4e60, 0x383848);
const SPARK = ramp(0xffffff, 0xfff0a0, 0xffb040);
/** A hit taken on a shield: blue sparks; and the shards of one that breaks. */
const SHIELD_SPARK = ramp(0xd8f2ff, 0x9fdcff, 0x5ab0ff);
const SHIELD_SHARD = ramp(0xcfefff, 0x8fd4ff, 0x5aa8ff, 0x3a76e8, 0x2a4fb0);
const DUST = ramp(0xb0a898, 0x8a8276, 0x625c54, 0x46423e);
const SALVAGE = ramp(0xffffff, 0x9ff8ff, 0x6ff3ff, 0x2a8aa0);
const MISSILE_SMOKE = ramp(0xffe8a0, 0xc8c8d0, 0x9a9aa8, 0x6c6c7c);
/** The music's tempo (src/audio/music.ts): beats a second, and a sixteenth in seconds. */
export const BEAT_HZ = BPM / 60;
const SIXTEENTH = 1 / (BEAT_HZ * 4);
const EIGHTH = SIXTEENTH * 2;
/**
 * A warship's guns a pilot works (the helm's, or a friend's at a battery) that fire on the music's
 * beat: cannons on every half beat, launchers on every other beat. Each shot carries the damage its old reload
 * gave it over that time, so the guns hit as hard a second as ever, only in step with the song.
 */
/**
 * Which way a warship's launcher throws a missile, for a target at bearing `rel` off the nose: straight
 * ahead if she is within 45 degrees of it, else out of the side she is on; the missile turns for her.
 */
const launchBearing = (rel: number): number => (Math.abs(rel) < Math.PI / 4 ? 0 : rel > 0 ? Math.PI / 2 : -Math.PI / 2);
/** How long a launch order (F) waits for the beat its missiles may leave on: past every other beat at 116 BPM. */
const MISSILE_ASK = 1.25;
/**
 * A light hull's nose guns as the AI flies them (third balance pass): her reload is the class's times LIGHT_CD
 * (a pirate fighter fires about three times a second), her shell the class's gun times LIGHT_DMG, and her missile
 * comes every LIGHT_MIS seconds, from LIGHT_MIS_MIN out. The same against any target. Warships keep 2.6 / 0.8 / 4.5.
 */
const LIGHT_CD = 1.6, LIGHT_DMG = 1.1, LIGHT_MIS = 3.0, LIGHT_MIS_MIN = 60;
/** A pilot's light-hull rack: each missile does this share of a missile's 45 (balance on the redesigned fleet). */
const PILOT_RACK = 0.65;
const BEAT_GUNS: Partial<Record<number, number>> = { [W_LASER]: 0.5, [W_CANNON]: 0.5, [W_MISSILE]: 2 };
/** Spacing of the grid lines a player-worked mount may fire on, in beats. */
export function mountFireBeats(m: Mount): number {
  return BEAT_GUNS[m.weapon] ?? 0.25;
}
/** A light hull's nose cannon fires on every beat (its shells lighter to match: the same damage a second). */
const FIXED_PACE: Partial<Record<number, number>> = { [W_LASER]: 2, [W_CANNON]: 4 };
/**
 * A nose gun's pace in sixteenths: its own (FIXED_PACE), else its reload held to a line of the beat (a
 * sixteenth, an eighth, a beat or two). Never three or six: a pace that does not divide the bar drifts
 * across it, on the beat in one bar and off it in the next.
 */
export function fixedPace(weapon: number): number {
  return FIXED_PACE[weapon] ?? 2 ** clamp(Math.round(Math.log2(FIXED[weapon].cd / SIXTEENTH)), 0, 3);
}
/** A light hull's missile rack, held: a missile every this many beats (its reload, to the nearest whole beat: 4 for one rack). */
export function rackBeats(missiles: number): number {
  return Math.max(1, Math.round((2.1 / missiles) * BEAT_HZ));
}
/**
 * A warship's laser turret fires a beam, not bolts: each pulse reaches at once to the first thing in its
 * way and shows for this long (a pilot's pulse on every half beat, so it flickers to the music). It goes
 * in the shot list as a bolt that never moves, from its end back to the muzzle (`len` 1: see isBeam).
 */
export const BEAM_LIFE = 0.18;
/** A laser turret's beam pulse, among the shots (it neither flies nor hits anything: it hit as it fired). */
export const isBeam = (b: { len: number }): boolean => b.len >= 1;
/** A friend at a battery lays the guns by hand: their shots hit twice as hard as the automatics'. */
export const CREW_DMG = 2;
/** A player-worked mount's reload, as the world sets it once it fires (main.ts draws it filling). */
export function mountReload(m: Mount): number {
  const beats = BEAT_GUNS[m.weapon];
  return beats ? beats / BEAT_HZ / 2 : WEAPONS[m.weapon].cd;
}
/** What a beat gun's shot carries, against its weapon's own damage. */
function beatShare(weapon: number): number {
  const beats = BEAT_GUNS[weapon];
  return beats ? beats / BEAT_HZ / WEAPONS[weapon].cd : 1;
}
const EXHAUST_COOL = ramp(0xffffff, 0xaef8ff, 0x6fd8ff, 0x3a8fd8, 0x2a4f8a);
const EXHAUST_WARM = ramp(0xffffff, 0xffd080, 0xff7a3a, 0xc23a2a, 0x5a2a2a);
/** Manoeuvring thrusters: cold gas, a pale puff rather than a flame (the original's "wind puff"). */
const RETRO_PUFF = ramp(0xffffff, 0xe8f4ff, 0xb8d0e8, 0x7f96b4, 0x46546c);

const LASER_PLAYER = [hex(0xfff6c8), hex(0xffb23f)];
const LASER_LAWFUL = [hex(0xd8f4ff), hex(0x3a9aff)];
const LASER_PIRATE = [hex(0xffd0d0), hex(0xff3b3b)];

const ROCK_HP = [22, 60, 130];
/**
 * The jump gate is drawn at GATE_SCALE. In the flight plane its opening is ~232 units in
 * radius (wide enough for a dreadnought) and its frame runs out to ~408 and is ~231 thick
 * (measured from the model).
 */
const GATE_SCALE = 2.9;
const GATE_OPEN = 205, GATE_POST = 320, GATE_POST_R = 88, GATE_DEPTH = 166, GATE_EXIT = 620;
/** A hostile ship this close stops the warp drive from spooling. */
const MASS_LOCK = 2600;
/**
 * Seconds a warp charge takes on top of the usual with a hostile inside MASS_LOCK: the drive can
 * still get away from a fight, but not quickly. (Hits while it charges do not set it back.)
 */
const WARP_HOT = 12;
/**
 * The drive drops a ship out with no more speed than her own drag sheds over this far, so she comes to rest about
 * this far on from where it put her: at a station, with her bow well inside its dock range. The light hulls shed the
 * drive's 260 inside it and come out as fast as ever; a heavy hull, which would have coasted on a thousand units and
 * more, past the station (or into the gate's posts), comes out slower and stops there.
 */
const WARP_GLIDE = 330;
/** World units one unit of warp fuel carries a ship (spread with the layout: a trip costs what it did). */
const FUEL_RANGE = 3200 * SPREAD;
/**
 * Convoy jump (docs/convoy.md): a pilot who warps with the ship they escort this close (world units, hull edge to
 * hull edge) takes her along on her drive: no fuel, no cooldown. Further off, the warp is the pilot's own.
 */
export const CONVOY_RANGE = 1500;
/**
 * A distress call holds this long (seconds), plus the time the spread layout adds to the run out to
 * it, at DISTRESS_RUN units a second (about a light hull's cruise): the call comes from as far, for
 * the layout, as it did, so the run there is no shorter in time than the call allows.
 */
const DISTRESS_TIME = 170, DISTRESS_RUN = 100;
/**
 * The widest hull a station's pad takes (world units): the pads were laid out for a frigate of beam 0.4
 * of her 90 (tools/models/stations/check.mjs). A wider light hull (a crescent, a sickle, a fork) would
 * clip the station there, so she takes a berth alongside like a capital ship.
 */
const PAD_BEAM = 36;
/** The share of elite NPCs (big pirate hulls, Helios warships, merchants' freighters, wanted aces) that fly in GOLD or CHROME. */
export const ELITE_ODDS = 0.06;
/** A metal elite's hull and shields against a stock one's, and her bounty. */
const ELITE_HULL = 1.3, ELITE_SHIELD = 1.2, ELITE_BOUNTY = 3;
/** A number in 0..1 from a ship's id or a name: an elite's metal is decided without rolling the world's dice (which the story's tests replay). */
function roll01(key: number | string): number {
  let h = 0x9e3779b9;
  const s = String(key);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** The stations each kind of ship now and then puts in at (World.startVisit). */
const VISIT_PORTS: Record<number, number[]> = {
  [ROLE_MERCHANT]: [ST_TRADING, ST_REFINERY, ST_MINING, ST_RESEARCH, ST_SHIPYARD],
  [ROLE_PATROL]: [ST_MILITARY, ST_SENSOR],
  [ROLE_PIRATE]: [ST_DEN],
};
const smooth = (k: number): number => k * k * (3 - 2 * k);
const lerpAngle = (a: number, b: number, k: number): number => a + wrapAngle(b - a) * k;

/** A ship at a docking point, in the world (World.pointPose). */
export interface DockPose extends BerthPose { cx: number; cy: number; cz: number; ax: number; ay: number; eh: number; fly: number }
export { berthGlide } from './berth';

const stationColumns = new WeakMap<StackModel, DockBounds[]>();
const berthLayouts = new WeakMap<StackInstance, Map<string, ReturnType<typeof berthClearance>>>();
const stationBounds = new WeakMap<StackInstance, DockBounds[]>();

function dockVoxels(m: StackModel, add: (x: number, y: number, z: number) => void): void {
  for (let i = 0; i < m.count; i++) add(m.vx[i], m.vy[i], m.vz[i]);
}

function berthLayout(inst: StackInstance, q: DockPointDef, s: Ship, parts: readonly StationPart[]) {
  let layouts = berthLayouts.get(inst);
  if (!layouts) berthLayouts.set(inst, layouts = new Map());
  const key = `${q.name}:${s.race}:${s.cls}`;
  let layout = layouts.get(key);
  if (layout) return layout;
  let bounds = stationBounds.get(inst);
  if (!bounds) {
    let columns = stationColumns.get(inst.model);
    if (!columns) {
      columns = dockColumns((add) => dockVoxels(inst.model, add));
      stationColumns.set(inst.model, columns);
    }
    bounds = [...columns];
    for (const p of parts) {
      const d = p.def;
      bounds.push(dockPartBounds(d.at, d.pivot, d.yaw, d.motion, (add) => dockVoxels(p.inst.model, add)));
    }
    stationBounds.set(inst, bounds);
  }
  const scale = inst.scale;
  const hh = (voxelSize(modelId(s.race, s.cls))?.[2] ?? 8) * s.scale * 0.5;
  layout = berthClearance(bounds, q.at, berthAxes(q.at, q.yaw),
    s.length / (2 * scale), s.beam / (2 * scale), hh / scale, -inst.z / scale, scale);
  layouts.set(key, layout);
  return layout;
}

/**
 * A ship at a docking point (World.pointPose; the gallery too), in the world as the station stands
 * now: where she rests and the way she faces (x, y, z, h), the collar or pad spot itself (cx, cy,
 * cz), the line she flies in along (ax, ay) from its gate (gx, gy), and the gate she leaves by (ex,
 * ey) and her heading out (eh). The gates are up at the flight plane. A pad's ship goes back out the way she came, nose first (she turned round
 * as she settled); a berthed one pulls ahead along the rim.
 */
export function dockPose(stacks: StackRenderer, inst: StackInstance, q: DockPointDef, s: Ship, out: DockPose, parts: readonly StationPart[] = []): void {
  const w = poseTmp;
  const [qx, qy, qz] = q.at;
  stacks.localToWorld(inst, qx, qy, qz, w);
  const px = w.x, py = w.y, pz = w.z;
  stacks.localToWorld(inst, qx + Math.cos(q.yaw), qy - Math.sin(q.yaw), qz, w);
  let fx = w.x - px, fy = w.y - py, l = Math.hypot(fx, fy) || 1;
  fx /= l; fy /= l;
  stacks.localToWorld(inst, qx + Math.cos(q.app), qy - Math.sin(q.app), qz, w);
  let ax = w.x - px, ay = w.y - py;
  l = Math.hypot(ax, ay) || 1;
  ax /= l; ay /= l;
  out.cx = px; out.cy = py; out.cz = pz;
  out.h = Math.atan2(fx, fy);
  out.ax = ax; out.ay = ay; out.fly = 0;
  if (q.cap) {
    // Keep the approach parallel to the berthed hull, out past any arms or moving parts.
    const [, , ox, oy] = berthAxes(q.at, q.yaw);
    const { rest, lane, run, fly } = berthLayout(inst, q, s, parts);
    stacks.localToWorld(inst, qx + ox * rest, qy + oy * rest, qz, w);
    out.x = w.x; out.y = w.y; out.z = w.z;
    stacks.localToWorld(inst, qx + ox * lane, qy + oy * lane, qz, w);
    out.bx = w.x; out.by = w.y;
    out.gx = w.x - fx * run * inst.scale; out.gy = w.y - fy * run * inst.scale;
    out.ex = w.x + fx * run * inst.scale; out.ey = w.y + fy * run * inst.scale;
    out.ax = fx; out.ay = fy; out.eh = out.h; out.fly = fly * inst.scale;
    return;
  } else {
    // On the pad: her keel on the deck plates (whose top face is half a station texel over the point).
    const hh = (voxelSize(modelId(s.race, s.cls))?.[2] ?? 8) * s.scale * 0.5;
    out.x = px; out.y = py; out.z = pz + inst.scale * 0.5 + hh + 1;
  }
  const run = s.half + 80;
  out.gx = out.x - ax * run; out.gy = out.y - ay * run;
  const ex = -ax, ey = -ay;
  out.ex = out.x + ex * run; out.ey = out.y + ey * run;
  out.eh = Math.atan2(ex, ey);
}
/**
 * A contract as a save keeps it. A patrol's raiders are not saved, so one flown to its last marker
 * keeps that marker to fly again, rather than paying out the moment the save loads.
 */
function savedMission(m: Mission): Mission {
  const c = { ...m };
  if (m.points) c.points = m.points.map((q) => ({ ...q }));
  if (c.kind === 'patrol' && c.points && c.points.every((q) => q.done)) {
    const last = c.points[c.points.length - 1];
    last.done = false;
    c.progress = Math.max(0, c.progress - 1);
    c.x = last.x; c.y = last.y;
  }
  return c;
}

/** How long each phase of the descent (1..3) and the climb (-1, -2) runs, in seconds (a mirror times its own from these). */
const DESCENT_DUR: Record<number, number> = { 1: 1.1, 2: 2.6, 3: 2, [-1]: 2.6, [-2]: 1.6 };
const poseTmp = { x: 0, y: 0, z: 0 };
const GRID = 128;
const GN = SECTOR / GRID;
const C = { gold: hex(0xf2d36b), cyan: hex(0x6ff3ff), red: hex(0xff5d5d), orange: hex(0xff7a3a), white: hex(0xeef2f6), green: hex(0x8fe08a) };

// ---- what a host tells a guest's mirror world (see "The mirror" at the foot of the World) ------------

/** What a hosted session hears from its world the moment it happens (the rest it reads off the world as it goes). */
export interface WorldTap {
  /** A line went onto a pilot's feed. */
  told(pilot: Pilot, text: string, color: number): void;
  chatted(name: string, color: number, text: string): void;
  /** A sound of a pilot's own ship or interface, for a pilot who is not at this machine. */
  heard(pilot: Pilot, name: SfxName, o?: SfxOpts): void;
  /** A ship was destroyed. */
  killed(s: Ship): void;
  /** A special's effect to show and sound (Specials.show): its kind and a few numbers. */
  effect(kind: string, args: number[]): void;
}
/** Sounds a mirror works out for itself as its pilot flies, so the host does not send them. */
export const PREDICTED_SFX: ReadonlySet<SfxName> = new Set<SfxName>(['boost', 'lockTick', 'lockOn', 'lockLost']);
/** The longest name, label or line a mirror takes from its host (a host could send any length: the feed and the labels would choke). */
export const LABEL_MAX = 120;

/** A ship: id, race, class, role, pilot id (-1), mother's id (0), hull, hull max, shield, shield max, x, y, heading x100, label; then 1 if she is a swarm drone (2 a fighter of a pilot's wing), her finish (metal.ts), and how much larger than her class she is drawn x100 (a titan); then a bug's kind + 1 (bugs.ts BUG_KINDS). */
export type ShipWire = [number, number, number, number, number, number, number, number, number, number, number, number, number, string, number?, number?, number?, number?];
/** A rock: id, x, y, z, vx x10, vy x10, size, model, scale x1000. */
export type RockWire = number[];
/** A pickup: id, kind (0 crate, 1 ore, 2 weapon crate, 3 a job's pod), x, y, vx, vy. */
export type PickupWire = number[];
/** A shot: owner's id, what fired it (Bolt.k), x, y, z, vx, vy, vz, life x100, streak x1000, thick, core and glow (BOLT_COLORS), target's id, and the id + 1 of the gunner who fired it from a friend's warship (0: her own pilot, or nobody). */
export type BoltWire = number[];
/** The sector as it stands: which, the world's clock and wave, how the stations and wrecks are turned, wrecks on sensors, the gate jump. */
export interface SectorWire { i: number; t: number; wave: number; yaws: number[]; wrecks: number[]; found: string[]; jump: [number, number]; desc?: [number, number]; diff?: number; tr?: TrenchWire }
/** The id the Spindle's rim guns' shots carry as their owner (trench.ts): the same on every machine. */
export const TRENCH_GUN_ID = 2000000001;
/**
 * A pilot: id, name, colour, their ship's id, the id of the friend's warship they crew (0: none) and
 * their place among her gunners; then their boarding as it stands: the phase (BoardSeq), the ship
 * (World.shipRef; 0: none), the flank they are latched to and where along her keel; and the battery
 * they work aboard the warship they crew. Their own hull's upgrade levels follow, then the hive landing's phase
 * (Pilot.hiveSeq) and the host's maximum shield capacity.
 */
export type PilotWire = [number, string, number, number, number, number, number, number, number, number, number, Upgrades, number?, number?];
/**
 * What is a pilot's own and changes now and then (their purse, hold, standing, guns), and the hail a friendly ship is
 * making them over a stray shot (Pilot.strayHail: her id, 1 if they may answer it with either reply; null: none).
 */
export interface OwnWire { credits: number; kills: number; fuel: number; warpCool: number; cargo: number[]; cargoCost: number[]; standing: number[]; armory: Fit[]; fits: (Fit | null)[]; paint: number; gear: Gear; stray?: [number, number] | null }
/**
 * A pilot's docking or landing as it stands: pilot id, the station docked at (-1), the sequence's
 * phase, t x100 and length x100, its station (-1), the pad x100 (three numbers), where it began
 * (x, y, heading x1000), the speed carried in (vx, vy), the dive's course x1000, the mode (0 pad,
 * 1 berth, 2 planet), how that station is turned (x1000), and its docking point (World.dockPoints,
 * -1 for none). Sent when the phase changes; a mirror flies the phase itself from there.
 */
export type DockWire = number[];
/**
 * One of a pilot's contracts or side jobs: its number (World.missionId), the job itself, and what
 * it hangs on in the sector: the escorted freighter's id (0: none) and whether she is holding (1)
 * or lagging (2), the quarry's or the caller's id (0), and its cargo pods' ids.
 */
export type MissionWire = [number, Mission, number, number, number, number[]];
/** A pilot's own books: every job on them, and the one the HUD's waypoint is on (0: none). */
export interface MissionsWire { tracked: number; list: MissionWire[] }
/** The port a guest is docked at: which station, every station's stock (prices come from the definitions), its contract board and its barkeep's jobs, each with its number. */
export interface PortWire { st: number; stock: number[][]; missions: [number, Mission][]; jobs: [number, Mission][] }
/** Where the host has a guest's ship, as of the last of their controls it had applied. */
export interface OwnState { x: number; y: number; vx: number; vy: number; heading: number; angVel: number }
/** Controls a guest has flown on that the host had not yet seen: they are flown again from the host's state. */
export interface MirrorInput { seq: number; steer: number; thrust: number; boosting: boolean; dt: number }

/** Every colour a shot can be, so one travels as a small number. */
const BOLT_COLORS: number[] = [0];
for (const c of [...LASER_PLAYER, ...LASER_LAWFUL, ...LASER_PIRATE, ACID_CORE, ACID_GLOW, ...WEAPONS.flatMap((w) => [w.core, w.glow]).filter((v): v is number => v !== null).map(hex)])
  if (!BOLT_COLORS.includes(c)) BOLT_COLORS.push(c);
/** An auto turret's bolt: pale teal, appended after the rest so every older colour keeps its wire number. */
const AUTO_CORE = hex(0xdafff6), AUTO_GLOW = hex(0x38e0c8);
for (const c of [AUTO_CORE, AUTO_GLOW]) if (!BOLT_COLORS.includes(c)) BOLT_COLORS.push(c);

export class World implements StoryHost {
  readonly rnd = mulberry32(1234);
  readonly ships: Ship[] = [];
  readonly rocks: Rock[] = [];
  readonly bolts: Bolt[] = [];
  readonly pickups: Pickup[] = [];
  readonly stations: Station[] = [];
  readonly particles = new Particles(9000);
  /**
   * Everyone flying in this world (pilot.ts). Pilot 0 is the host: the single player's pilot, the
   * one the story follows and the one who takes the party through a gate.
   */
  readonly pilots: Pilot[] = [];
  /** A copy of the last contacts lost, so a reused pilot slot cannot rename an old contact. */
  readonly disconnected: { pilot: Pick<Pilot, 'name' | 'color' | 'ship'>; time: number }[] = [];
  /** Session chat, oldest first. Times are seconds on this world's clock. */
  readonly chatLog: { name: string; color: number; text: string; time: number }[] = [];
  /** The pilot this machine shows (camera, HUD, menus, the sounds of their own ship): the host, unless told otherwise. */
  local!: Pilot;
  /**
   * Several players in one session (phase 2 sets it): no story unless it is the host's campaign
   * (`coopStory`, docs/coop-story.md), and nothing stops space for one pilot's
   * pause, journal, map or boarding (see `stopped`).
   */
  readonly multiplayer: boolean;
  /**
   * A guest's picture of the host's world (see "The mirror" at the foot of this file): it is told
   * what is in it and where, flies only its own pilot's ship ahead of the host's word, and decides
   * nothing (no AI, damage, kills, traffic, economy or contracts). Every path that differs for a
   * mirror is behind this one flag.
   */
  readonly mirror: boolean;
  /** A hosted session listening in: told of what guests must hear about (see WorldTap). Null in single player. */
  tap: WorldTap | null = null;
  /** The race specials: what is in use, tethered, latched or showing (specials.ts). */
  readonly specials: Specials;
  /** The Seam on the Spindle's hull, while the party flies it (game/trench.ts, docs/trench-plan.md). */
  readonly trench: Trench;
  /** The bugs over a hive world: their brains, acid, splats and spawner (bugs.ts). */
  readonly bugs: Bugs;
  /** Shields shown where they are hit (render/shieldFx.ts): a shell round the hull, a ripple from each hit. */
  readonly shields: ShieldFx;
  /** The shards' own dice (the world's are the simulation's). */
  private shardRnd = mulberry32(77);
  /** Whether NPC ships use their specials (tests of other things turn them off). */
  npcSpecials = true;
  /** A combat test's throwaway world (scenarios.ts): no traffic, patrols, distress calls or raids, and it is never saved. */
  combatTest = false;
  /** How hard the world fights (difficulty.ts): the host's, saved with the game, told to guests. */
  difficulty = D_NORMAL;
  get diff(): Difficulty { return DIFFICULTIES[this.difficulty] ?? DIFFICULTIES[D_NORMAL]; }
  /**
   * What the menus do for the local pilot at a port and in the journal (port.ts): carried out here
   * at once. A guest's session puts its own in, which asks the host.
   */
  port: PortActions = { do: (verb, args, then) => { const r = this.portDo(this.local, verb, args); then?.(r); } };
  /**
   * A hosted session: pilots who have been in it and are not now (from the save it was loaded
   * from, or having left), by name. A friend who joins under one of these names gets that pilot
   * back (rejoin), and a saved session keeps them.
   */
  readonly benched = new Map<string, SessionPilot>();
  /**
   * The key the host gave each friend's pilot in this session, by name (net/session.ts: sent to their
   * machine with the pilot it keeps, offered back on joining). A name with a key is only had back with it.
   */
  readonly pilotKeys = new Map<string, string>();
  private missionIds = new WeakMap<Mission, number>();
  private missionSeq = 0;
  readonly story: Story;
  /** A session whose story is the host's campaign, played by the party (docs/coop-story.md); its votes. */
  readonly coopStory: boolean;
  readonly coop: CoopStory | null = null;
  /** A new game's flight school while it runs (tutorial.ts): this world is then a simulation, thrown away when it ends. */
  tutorial: Tutorial | null = null;
  arcadeScores: ArcadeScores = {};
  wave = 1;
  waveKills = 0;
  time = 0;
  /** Which story comms line was last announced (beat, line, reply), for the transmission sound. */
  private commKey = -1;
  // Sectors and jump gates.
  sector!: Sector;
  sectorIndex = 0;
  gate!: Gate;
  /** The gate jump: the host's, and the whole party goes with it. */
  readonly jump: JumpState = { phase: 0, t: 0, dest: 0, menu: false, sel: 0 };
  /** The planet surface being flown (docs/planet-plan.md; null in space), and the flight box's side (this.span in space). */
  surface: Surface | null = null;
  /**
   * In a session: the one hive interior under this surface, shared by every pilot who lands at its mouth
   * (the first to land makes it, as a boarded ship's `raid`); null when nobody is in it. Single player keeps
   * the pilot's own in `boarding`.
   */
  hiveRaid: Boarding | null = null;
  /**
   * The hive worlds whose relic has been cut free and brought out (by planet name): their hives have none left.
   * (Not saved: LUMEN SHARD's is gone for good once the story holds Corwin's recorder, see hasRelic.)
   */
  readonly hiveRelics = new Set<string>();
  /** A pilot has come out of a hive with its relic (the story hears of it as 'uncovered' first). */
  onHiveRelic: ((pilot: Pilot, planet: string) => void) | null = null;
  span = SECTOR;
  /** How far this place's layout is spread (sector.ts SPREAD; a planet's surface is never spread): layout distances (not ranges) are multiplied by it. */
  get layout(): number { return this.surface ? 1 : SPREAD; }
  /**
   * The party's descent to a surface or climb back to orbit, the host's like the gate jump: 1 line up,
   * 2 the dive (the surface loads at its end), 3 out of the cloud deck; -1 the climb (orbit loads at
   * its end), -2 level off over the planet. `dest`: where it goes (a surface's pseudo-sector or the parent).
   */
  readonly descent = { phase: 0, t: 0, dur: 0, dest: -1 };
  /** Dead hulls adrift in this sector: boardable, but not in `ships` (nothing flies them or shoots them). */
  readonly wrecks: Ship[] = [];
  /** How much has been taken from each wreck (0..1), and which have shown up on sensors: kept across jumps. */
  private wreckLoot = new Map<string, number>();
  private wreckFound = new Set<string>();
  private distressTimer = 70;
  /** Seconds until an autosave is written (negative: none due). */
  private autosaveSoon = -1;
  /** Top-surface height maps of station models (pads are found on them). */
  private tops = new Map<StackModel, { x0: number; y0: number; w: number; h: number; top: Float32Array }>();
  /** Delayed secondary blasts from dying capital ships. */
  private booms: { x: number; y: number; z: number; t: number; size: number }[] = [];
  private sectorCache = new Map<number, Sector>();
  private routesOpen = SECTORS.map((d) => d.unlockBeat === 0);
  private nextId = 1;
  private tmp = { x: 0, y: 0, z: 0 };
  private grid: number[][] = [];
  /** The cells holding rocks since the last rebuild (a spread sector has 100k cells, nearly all empty: only these are cleared). */
  private gridUsed: number[] = [];
  private trafficTimer = 2;
  private raidTimer = 35;
  /** Mirror: its own guesses are in progress (control, lock, flight), so tell() and hear() keep quiet. */
  private hush = false;
  /** Mirror: flying the local ship forward again from the host's state (no effects, no sounds). */
  private replaying = false;

  constructor(
    readonly models: Models,
    private stacks: StackRenderer,
    opts: { multiplayer?: boolean; mirror?: boolean; story?: boolean } = {},
  ) {
    this.mirror = !!opts.mirror;
    this.multiplayer = !!opts.multiplayer || this.mirror;
    this.coopStory = this.multiplayer && !this.mirror && !!opts.story;
    for (let i = 0; i < GN * GN; i++) this.grid.push([]);
    this.shields = new ShieldFx(stacks, (s) => this.shieldShards(s));
    this.bugs = new Bugs(this, {
      damage: (s, dmg, x, y, z, attacker, pen) => this.damage(s, dmg, x, y, z, attacker, pen),
      leech: (s, amount, by) => this.leech(s, amount, by),
      canHit: (owner, s) => this.canHit(owner, s),
      hullDist: (s, x, y) => this.hullDist(s, x, y),
      hear: (pilot, name, o) => this.hear(pilot, name, o),
      toWorld: (s, lx, ly, lz, out) => this.stacks.localToWorld(s.inst, lx, ly, lz, out),
      drop: (x, y, vx, vy, good, qty, value) => this.dropPickup(x, y, vx, vy, good, qty, value),
      debris: (inst, x, y, z, count, vx, vy) => this.debris(inst, x, y, z, count, vx, vy),
      id: () => this.id(),
    });
    this.trench = new Trench(this, {
      damage: (s, dmg, x, y, z, attacker, pen) => this.damage(s, dmg, x, y, z, attacker, pen),
      hear: (pilot, name, o) => this.hear(pilot, name, o),
      sparks: (x, y, z, n, kind) => this.sparks(x, y, z, n, kind === 'dust' ? DUST : SPARK),
      explode: (x, y, z, size) => this.explode(x, y, z, size, null),
      beat: () => this.beatNow,
      gunner: () => this.gunnerShip(),
      climb: () => { if (this.surface && this.descent.phase === 0) { this.say('THE SPINDLE THROWS YOU CLEAR', C.cyan); this.startClimb(); } },
    });
    this.specials = new Specials(this, {
      damage: (s, dmg, x, y, z, attacker, pen) => this.damage(s, dmg, x, y, z, attacker, pen),
      damageRock: (r, dmg, byPilot) => this.damageRock(r, dmg, byPilot),
      leech: (s, amount, by) => this.leech(s, amount, by),
      grief: (s, by, dmg) => this.grief(s, by, dmg),
      sheltered: (s) => this.sheltered(s),
      canHit: (owner, s) => this.canHit(owner, s),
      hullDist: (s, x, y) => this.hullDist(s, x, y),
      nearestHostile: (s, range) => this.nearestHostile(s, range),
      hear: (pilot, name, o) => this.hear(pilot, name, o),
      toWorld: (s, lx, ly, lz, out) => this.stacks.localToWorld(s.inst, lx, ly, lz, out),
      drone: (owner, k, n) => this.launchDrone(owner, k, n),
      posts: () => {
        const g = this.gate;
        return [g.x - g.ny * GATE_POST, g.y + g.nx * GATE_POST, GATE_POST_R, g.x + g.ny * GATE_POST, g.y - g.nx * GATE_POST, GATE_POST_R];
      },
    });
    // Razz's courier: a Helios shuttle out of Kestrel Haven in Origin Reach (a new game's opening may pick another light hull: chooseStarter).
    const host = new Pilot(0, 'RAZZ', PILOT_COLORS[0], this.makeShip(R_HELIOS, C_SHUTTLE, ROLE_PLAYER));
    this.pilots.push(host);
    this.local = host;
    this.story = new Story(this);
    if (this.multiplayer) {
      // A sandbox: no story (unless it is the host's campaign, played by the party: docs/coop-story.md), and every
      // route open either way. A guest's copy of the host's story waits for the host's word (net 'st').
      // (A new campaign's id: a loaded session's save brings its own. Guests' story payouts are kept under it.)
      if (this.coopStory) { this.coop = new CoopStory(this); this.story.campaign = newCampaign(); }
      else this.story.off();
      if (this.mirror) this.story.relay = (what, i) => this.ask?.('story', what, i ?? 0);
      this.routesOpen.fill(true);
    }
    this.loadSector(0, false);
    host.lastDock = this.stations[0];
    this.respawnPilot(host, false);
    this.say('RAZZMATAZZ - THE INHERITANCE', C.gold);
    if (this.story.active) this.story.start(this.coopStory ? 'crew_call' : undefined);
  }

  /** Pilot 0: the single player, or whoever hosts the session. */
  get host(): Pilot {
    return this.pilots[0];
  }

  // ------------------------------------------------------------------------------------------
  // Pilots
  // ------------------------------------------------------------------------------------------

  /**
   * Another pilot in this world, in a ship of their own beside the host (or wherever a respawn
   * would put them). `auto: 'wingman'` has the world fly them: they follow the host and fight.
   */
  addPilot(opts: { name?: string; race?: number; cls?: number; auto?: 'wingman' | null } = {}): Pilot {
    const id = this.pilots.reduce((m, q) => Math.max(m, q.id), -1) + 1;
    const pilot = new Pilot(id, opts.name ?? `PILOT ${id + 1}`, PILOT_COLORS[id % PILOT_COLORS.length], this.makeShip(opts.race ?? R_HELIOS, opts.cls ?? C_FIGHTER, ROLE_PLAYER));
    pilot.auto = opts.auto ?? null;
    this.pilots.push(pilot);
    const host = this.host;
    pilot.lastDock = host.lastDock;
    pilot.lastDockSector = host.lastDockSector;
    this.respawnPilot(pilot, false);
    this.besideHost(pilot);
    this.say(`${pilot.name} HAS JOINED`, C.cyan);
    return pilot;
  }

  /** Put a pilot off the host's wing, going the same way (left where they are if the host is in port or down). */
  private besideHost(pilot: Pilot): void {
    const host = this.host, h = host.ship;
    if (!h.alive || host.berthed) return;
    const p = pilot.ship, off = h.rad + p.rad + 60 + (this.pilots.length - 2) * 50;
    p.x = clamp(h.x + Math.cos(h.heading) * off, 150, this.span - 150);
    p.y = clamp(h.y - Math.sin(h.heading) * off, 150, this.span - 150);
    p.heading = h.heading;
    p.vx = h.vx;
    p.vy = h.vy;
  }

  /** A pilot leaves the world (never the host): their contracts lapse and their ship goes with them. */
  removePilot(pilot: Pilot): void {
    const i = this.pilots.indexOf(pilot);
    if (i <= 0) return;
    for (const m of pilot.missions) m.failed = true;
    this.pruneMissions(pilot);
    // Out of a friend's crew, and their own gunners back in their own ships.
    if (pilot.crewOf) this.unseat(pilot);
    this.clearCrew(pilot.ship, 'launch', `${pilot.name} HAS LEFT - YOU ARE LAUNCHED`);
    // Off the deck of a ship they were boarding.
    if (pilot.boarding) { pilot.boarding.remove(pilot.id); pilot.boarding = null; }
    pilot.hiveSeq.phase = 0;
    pilot.boardSeq.phase = 0;
    pilot.boardSeq.ship = null;
    this.pilots.splice(i, 1);
    const s = pilot.ship;
    s.alive = false;
    s.pilot = null;
    this.forget(s);
    if (this.local === pilot) this.local = this.host;
    this.say(`${pilot.name} HAS LEFT`, C.cyan);
  }

  /** A ship is gone from the world without being destroyed: nothing goes on chasing, locking or homing on it. */
  private forget(s: Ship): void {
    const idx = this.ships.indexOf(s);
    if (idx >= 0) this.ships.splice(idx, 1);
    for (const o of this.ships) {
      if (o.target === s) o.target = null;
      if (o.mother === s) o.mother = null;
      for (const m of o.mounts) if (m.target === s) m.target = null;
      for (const m of o.autos) if (m.target === s) m.target = null;
    }
    for (const b of this.bolts) if (b.target === s) b.target = null;
    for (const q of this.pilots) {
      if (q.lock === s) q.lock = null;
      if (q.lockOn === s) { q.lockOn = null; q.lockT = 0; }
    }
    this.specials.forget(s);
  }

  /** Whose contract or side job this is. */
  ownerOf(m: Mission): Pilot | null {
    for (const q of this.pilots) if (q.missions.includes(m)) return q;
    return null;
  }

  /** One of the pilots that pass `ok`, at random (no dice are rolled when there is only one to pick). */
  private pickPilot(ok: (q: Pilot) => boolean): Pilot | null {
    let only: Pilot | null = null, n = 0;
    for (const q of this.pilots) if (ok(q)) { only = q; n++; }
    if (n <= 1) return only;
    let k = Math.floor(this.rnd() * n);
    for (const q of this.pilots) if (ok(q) && k-- === 0) return q;
    return only;
  }

  /** A pilot's ship nobody may shoot at, chase or shove: docked, on an autopilot, or its pilot aboard another ship. */
  private sheltered(s: Ship): boolean {
    return s.pilot !== null && s.pilot.berthed && !this.latched(s.pilot);
  }

  /**
   * In a session: this pilot is aboard a boarded ship, and their own ship rides latched to her flank
   * in a space that has not stopped. She can be shot at and destroyed there (which strands her pilot
   * aboard), so friends outside have something to defend.
   */
  latched(pilot: Pilot): boolean {
    return this.multiplayer && pilot.boardSeq.phase === 3;
  }

  /** In a session: a boarding tube is on this ship (a pilot cutting in, or aboard): her engines are dead while it is. */
  grappled(s: Ship): boolean {
    if (!this.multiplayer) return false;
    for (const q of this.pilots) if (q.boardSeq.ship === s && (q.boardSeq.phase === 2 || q.boardSeq.phase === 3)) return true;
    return false;
  }

  /** The gate has this pilot: the host from the moment the drive charges, everyone else once the party is in transit. */
  jumping(pilot: Pilot): boolean {
    // (The descent to a surface and the climb back take the whole party at once.)
    return (this.jump.phase > 0 && (pilot === this.host || this.jump.phase >= 2)) || this.descent.phase !== 0;
  }

  /** How much fight the whole party has in it (a lone fighter is 1): rates risk and sizes what comes for a convoy. */
  get partyRating(): number {
    let r = 0;
    for (const q of this.pilots) r += q.combatRating;
    return r;
  }

  /** Raiders an encounter adds for the pilots beyond the strongest: one each, two for a warship (none in single player). */
  private get partyExtra(): number {
    let sum = 0, top = 0;
    for (const q of this.pilots) {
      const k = q.combatRating >= 2.5 ? 2 : 1;
      sum += k;
      top = Math.max(top, k);
    }
    return sum - top;
  }

  // ------------------------------------------------------------------------------------------
  // What stops space
  // ------------------------------------------------------------------------------------------

  /**
   * Whether space stands still for something that takes one pilot's attention: the pause, the
   * journal, the map, being aboard a boarded ship. It does in single player; with several pilots
   * nothing may stop the world for one of them, so phase 2 has only this and `commsHold` to change.
   */
  stopped(overlay: boolean): boolean {
    return overlay && !this.multiplayer;
  }

  /** A story contact is talking: raids and distress calls hold off until they have finished (single player only). */
  private get commsHold(): boolean {
    return !this.multiplayer && this.story.talking;
  }

  // ------------------------------------------------------------------------------------------
  // The beat: guns and the boost refill keep time with the music
  // ------------------------------------------------------------------------------------------

  /**
   * Where the music is in beats, on its scheduling clock a frame ahead (main sets this; without it
   * the game keeps its own time at the same tempo), and the audio time of a beat, for sounds that
   * must land exactly on the grid.
   */
  beatClock: (() => number | null) | null = null;
  beatTime: ((beats: number) => number) | null = null;
  /** When set, gun and launch sounds are scheduled for this audio time (the grid line they fire on). */
  private sfxAt: number | undefined = undefined;
  /** The audio time of grid line `line` (div lines a beat), if the music is running. */
  private lineTime(line: number, div: number): number | undefined {
    return line >= 0 && this.beatTime && this.hasBeatClock ? this.beatTime(line / div) : undefined;
  }
  private hasBeatClock = false;
  private beatPrev = 0;
  private beatNow = 0;
  private beatOffset = 0;
  /** Transport sample for the drive and its renderer, even with music off. */
  get driveBeat(): number { return this.beatNow; }
  /** The frame (its beat reading) the world last flew its own pilots on: their controls are set once a frame, like anyone's. */
  private autoBeat = NaN;

  /**
   * Start a frame: read the music's clock once, so the controls (read before the update) and the
   * update's substeps all see the same window of the beat grid, and catch each line a frame early.
   */
  beginFrame(): void {
    this.tickBeat();
  }

  /** Read the clock once a frame. */
  private tickBeat(): void {
    const musicBeat = this.beatClock?.();
    this.hasBeatClock = musicBeat != null;
    // Carry the transport's position into the silent clock when music stops.
    if (musicBeat != null) this.beatOffset = Math.max(this.beatNow, musicBeat) - this.time * BEAT_HZ;
    const b = musicBeat ?? (this.time * BEAT_HZ + this.beatOffset);
    if (b <= this.beatNow) {
      // The reading can step back a hair (the audio clock moves in blocks while the look-ahead is
      // smoothed): never move the window backwards, or lines would be crossed twice. Only a big jump
      // back is a new transport (back to the title, a fresh game), which starts the grid again.
      if (this.beatNow - b > 4) {
        this.beatPrev = this.beatNow = b;
        for (const pilot of this.pilots) pilot.slotNext.length = 0;
      }
      return;
    }
    this.beatPrev = this.beatNow;
    this.beatNow = b;
    // After a stall (a hidden tab), skip ahead rather than firing everything that fell in the gap.
    if (this.beatNow - this.beatPrev > 2) this.beatPrev = this.beatNow;
  }

  /** Did this frame cross a grid line, `div` per beat (4 = sixteenths, 2 = eighths, 1 = beats)? Its index, or -1. */
  private onGrid(div: number): number {
    const a = Math.floor(this.beatPrev * div), b = Math.floor(this.beatNow * div);
    return b > a ? b : -1;
  }

  private doorBeat = (): number | null | undefined => {
    const line = this.onGrid(2);
    return line < 0 ? null : this.lineTime(line, 2);
  };

  private gridCache: { beat: number; shot: { line: number; at: number | undefined } | null } = { beat: NaN, shot: null };

  /**
   * The sixteenth line this frame's weapons fire on, and its own audio time, or null if the frame crosses
   * none. Worked out once a frame and shared by every ship. (Shots keep to the beat grid itself, not the
   * song's hi-hats: the hats thin out, swing and drop away from bar to bar, and guns that waited for
   * them sped up and slowed down with the pattern.)
   */
  private gridShot(): { line: number; at: number | undefined } | null {
    if (this.gridCache.beat === this.beatNow) return this.gridCache.shot;
    const line = this.onGrid(4);
    const shot = line >= 0 ? { line, at: this.lineTime(line, 4) } : null;
    this.gridCache = { beat: this.beatNow, shot };
    return shot;
  }

  // ------------------------------------------------------------------------------------------
  // Saved games
  // ------------------------------------------------------------------------------------------

  /** Called with every autosave-worthy moment (docking, arriving in a sector); main writes the slot. */
  onAutosave: (() => void) | null = null;

  /**
   * Everything that is one pilot's own, as plain data: hull and its damage, fittings, armory, purse,
   * hold, standing, contracts and side jobs, where they are and where they last docked. A saved game
   * is the host's, with the world's own state beside it (saveState).
   */
  pilotState(pilot: Pilot): PilotSave {
    const p = pilot.ship;
    // Crewing a friend's warship is not kept: they are saved in their own ship, alongside her.
    const at = pilot.crewOf ? this.alongside(pilot.crewOf, p, pilot.crewOf.crew.indexOf(pilot)) : p;
    return {
      name: pilot.name,
      ...(pilot.razzLook ? { razzLook: pilot.razzLook } : {}),
      ...(pilot.razzTone !== undefined ? { razzTone: pilot.razzTone } : {}),
      race: p.race,
      cls: p.cls,
      hull: Math.max(1, Math.round(p.hull)), hullMax: p.hullMax,
      credits: pilot.credits,
      kills: pilot.kills,
      standing: [...pilot.standing],
      cargo: [...pilot.cargo],
      cargoCost: [...pilot.cargoCost],
      fuel: pilot.fuel,
      x: at.x,
      y: at.y,
      heading: p.heading,
      dockedAt: pilot.docked ? pilot.docked.index : -1,
      lastDock: pilot.lastDock ? pilot.lastDock.index : -1,
      lastDockSector: pilot.lastDockSector,
      // Escorts and distress calls hang on ships that only exist while they fly: they are not kept.
      missions: pilot.missions.filter((m) => !m.done && !m.failed && m.kind !== 'escort' && m.kind !== 'distress').map((m) => savedMission(m)),
      fits: pilot.fitsState(),
      ...(p.debugRack !== undefined || pilot.hardpoints().some((h) => h.fit && !fits(h.fit.weapon, h.size)) ? { debugFits: true } : {}),
      armory: pilot.armory.map((f) => ({ ...f })),
      // (Stock paint is not written: a save from before paint shops saves again as it was.)
      ...(p.finish ? { paint: p.finish } : {}),
      ...(p.upgrades.some(Boolean) ? { upgrades: [...p.upgrades] as Upgrades } : {}),
      // (Nor is the default gear: a save from before the weapons shop saves again as it was.)
      ...(isDefault(pilot.gear) ? {} : { gear: { ...pilot.gear } }),
      // The layout its positions are at (save.ts spreadPilot moves them on if it is ever spread again).
      layout: SPREAD,
      // (A guest's story payouts go with their purse: none is not written.)
      ...(pilot.storyPaid.length ? { storyPaid: pilot.storyPaid.slice(-STORY_PAID_MAX) } : {}),
    };
  }

  /**
   * Bring a saved pilot into this world as it stands, in the sector that is loaded: into `pilot`, or
   * as a new pilot (a friend rejoining a hosted session gets theirs back this way). Their side jobs
   * here get their ships and pods again.
   */
  loadPilot(d: PilotSave, pilot?: Pilot): Pilot {
    const q = pilot ?? this.addPilot({ name: d.name, race: d.race, cls: d.cls });
    this.restorePilot(q, d);
    for (const m of q.missions) if (m.side && !m.done && !m.failed && m.sector === this.sectorIndex) this.spawnJob(m);
    this.enterPilot(q, d);
    return q;
  }

  /** The part of a saved pilot that does not need the sector: contracts, purse, hold, standing and the hull they fly. */
  private restorePilot(pilot: Pilot, d: PilotSave): void {
    if (d.name) pilot.name = d.name;
    pilot.razzLook = d.razzLook;
    pilot.razzTone = d.razzTone;
    pilot.missions.length = 0;
    for (const m of d.missions as Mission[]) pilot.missions.push(m);
    pilot.tracked = null;
    pilot.credits = d.credits;
    pilot.kills = d.kills;
    pilot.storyPaid = Array.isArray(d.storyPaid) ? d.storyPaid.filter((k) => typeof k === 'string').slice(-STORY_PAID_MAX) : [];
    d.standing.forEach((v, i) => { pilot.standing[i] = v; });
    d.cargo.forEach((v, i) => { pilot.cargo[i] = v; });
    d.cargoCost.forEach((v, i) => { pilot.cargoCost[i] = v; });
    if (pilot.ship.race !== d.race || pilot.ship.cls !== d.cls) this.setPilotShip(pilot, d.race, d.cls);
    // (Saves from before paint shops: stock paint.)
    const paint = d.paint === FIN_GOLD || d.paint === FIN_CHROME ? d.paint : FIN_STOCK;
    if (pilot.ship.finish !== paint) this.paintShip(pilot.ship, paint);
    pilot.ship.setUpgrades(d.upgrades);
    pilot.gear = cleanGear(d.gear);
  }

  /** The rest, once their sector is loaded: where they were (or the base they were docked at), hull damage, fittings, armory, fuel. */
  private enterPilot(pilot: Pilot, d: PilotSave): void {
    pilot.lastDockSector = d.lastDockSector;
    pilot.lastDock = d.lastDockSector === this.sectorIndex && d.lastDock >= 0 ? this.stations[d.lastDock] ?? null : null;
    this.respawnPilot(pilot, false);
    const p = pilot.ship;
    p.hull = loadedHull(d.hull, d.hullMax, p.cls, p.hullMax);
    p.debugRack = undefined;
    if (d.fits) this.loadFits(pilot, d.fits, d.debugFits === true);
    pilot.armory = (d.armory ?? []).filter((f) => f && f.weapon >= 0 && f.weapon <= 5 && f.tier >= 1 && f.tier <= MAX_TIER).slice(0, ARMORY_MAX).map((f) => ({ ...f }));
    pilot.fuel = Math.min(pilot.fuelMax, d.fuel);
    if (d.dockedAt < 0) {
      p.x = d.x; p.y = d.y; p.heading = d.heading;
      this.clearOfBodies(p);
    }
  }

  /**
   * A save remembers where the ship was, but stations and planets have moved since some saves
   * were written: one that would now come back inside a base or over a planet's disk is set
   * down just outside it instead, on the side it was already on. A station's dock range is
   * the line (launches put you just beyond it), and over a port is where you land, so it stays.
   */
  private clearOfBodies(p: Ship): void {
    const out = (x: number, y: number, r: number): boolean => {
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy);
      if (d >= r) return false;
      const ux = d > 1 ? dx / d : 0, uy = d > 1 ? dy / d : -1;
      p.x = Math.max(300, Math.min(this.span - 300, x + ux * r));
      p.y = Math.max(300, Math.min(this.span - 300, y + uy * r));
      return true;
    };
    // Twice round, in case stepping out of one put the ship inside its neighbour.
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      for (const pl of this.sector.planets) if (!pl.port) moved = out(pl.x, pl.y, pl.r + 300) || moved;
      for (const st of this.stations) if (!st.planet) moved = out(st.x, st.y, st.dockRange) || moved;
      if (!moved) break;
    }
  }

  /** A saved game as plain data (see save.ts): the host's own state, and the world's (the sector, the story, open routes, wrecks). */
  saveState(): SaveData {
    // During the flight sim a save is the clean start of the real game (Mara's call at the launch position).
    if (this.tutorial) return { ...this.tutorial.checkpoint, at: Date.now() };
    // The host's name is not part of a single-player save.
    const { name: _name, ...own } = this.pilotState(this.host);
    return {
      v: SAVE_VERSION,
      ...(Object.keys(this.arcadeScores).length ? { arcadeScores: { ...this.arcadeScores } } : {}),
      at: Date.now(),
      ...own,
      sector: this.sectorIndex,
      beat: this.story.stage,
      complete: this.story.complete,
      story: this.story.snapshot(),
      routes: [...this.routesOpen],
      wreckLoot: [...this.wreckLoot.entries()],
      wreckFound: [...this.wreckFound],
      chapter: this.story.label,
      // (Written only when it is not NORMAL: a save keeps the fields it always had.)
      difficulty: this.difficulty !== D_NORMAL ? this.difficulty : undefined,
    };
  }

  /** Restore a saved game into this (freshly made) world. */
  loadState(d: SaveData, motion?: ResumeMotion): void {
    // (Written before the sectors were spread, or at another spread: its positions are moved to this layout.)
    d = spreadPilot(d, d.sector);
    this.arcadeScores = { ...d.arcadeScores };
    this.difficulty = cleanDifficulty(d.difficulty);
    const host = this.host;
    host.messages.length = 0;
    this.restorePilot(host, d);
    d.routes.forEach((v, i) => { this.routesOpen[i] = v; });
    this.wreckLoot = new Map(d.wreckLoot);
    this.wreckFound = new Set(d.wreckFound);
    if (this.story.active) this.story.resume(d.story ?? null, d.beat, d.complete, this.multiplayer);
    if (!this.story.active || this.multiplayer) this.routesOpen.fill(true);
    // Loading the sector puts the host's side jobs back into it (their contracts are already on the books).
    this.loadSector(d.sector, false);
    this.enterPilot(host, d);
    if (motion) this.resumePosition(d, motion);
    else this.tell(host, `GAME LOADED - ${sectorName(d.sector)}`, C.cyan);
  }

  /** A browser reload can reopen the port, or put the pilot back at the controls. */
  private resumePosition(d: SaveData, motion: ResumeMotion): void {
    const me = this.host, p = me.ship;
    const st = this.stations[d.dockedAt];
    if (st) {
      const seq = me.dockSeq;
      seq.st = st;
      if (st.planet) {
        seq.mode = 'planet';
        seq.pad = [d.x, d.y, motion.z];
        seq.course = d.heading;
      } else {
        const pt = this.pickPoint(st, p);
        seq.pt = Math.max(0, pt);
        seq.mode = this.dockPoints(st)[seq.pt].cap ? 'berth' : 'pad';
        st.taken[seq.pt] = me;
      }
      this.dock(me, st, undefined, true);
      this.updateDock(me, 0);
    } else {
      if (d.dockedAt >= 0) {
        p.x = d.x; p.y = d.y; p.heading = d.heading;
        this.clearOfBodies(p);
      }
      p.vx = motion.vx; p.vy = motion.vy; p.angVel = motion.angVel;
      p.z = motion.z;
      p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = p.heading;
    }
  }

  /** One pilot's state for a saved session: theirs by name, with the sector they were in. */
  benchState(pilot: Pilot): SessionPilot {
    const secret = this.pilotKeys.get(pilot.name);
    return { ...this.pilotState(pilot), name: pilot.name, sector: this.sectorIndex, at: Date.now(), ...(secret ? { secret } : {}) };
  }

  /**
   * A hosted session as plain data: a saved game (the world and the host's own pilot) with every
   * friend's pilot beside it, by name: those flying now, and those who have been in the session
   * and are not (see `benched`).
   */
  sessionState(): SessionSave {
    const pilots = this.pilots.filter((q) => q !== this.host && !q.auto).map((q) => this.benchState(q));
    for (const [name, d] of this.benched) if (!pilots.some((q) => q.name === name)) {
      const secret = this.pilotKeys.get(name);
      pilots.push(secret ? { ...d, secret } : d);
    }
    return { ...this.saveState(), session: true, hostName: this.host.name, pilots };
  }

  /** Restore a saved session into this (freshly made, multiplayer) world: the world and the host now, each friend as they join again (rejoin). */
  loadSession(d: SessionSave): void {
    this.loadState(d);
    this.benched.clear();
    this.pilotKeys.clear();
    // (Each as of the save, unless it says when it was itself: older saves do not.)
    for (const q of d.pilots) if (q && typeof q.name === 'string' && q.name) {
      this.benched.set(q.name, { ...spreadPilot(q, q.sector), at: Math.min(q.at ?? d.at, Date.now()) });
      // Their key in this session, so they (and only they) have their pilot back as they rejoin.
      if (typeof q.secret === 'string' && /^[0-9a-f]{32}$/.test(q.secret)) this.pilotKeys.set(q.name, q.secret);
    }
  }

  /**
   * A friend joining offers their own copy of their pilot (kept on their machine as a host last sent
   * it: save.ts, game/keep.ts). It is taken if this session has never seen that name, or has an older
   * copy (`at`, ms since 1970): then they rejoin as one who had been here, beside the host. Otherwise
   * the session's own copy stands. Returns whether the offer was taken.
   */
  welcome(name: string, d: PilotSave, at: number): boolean {
    at = Math.min(at, Date.now());
    const known = this.benched.get(name);
    if (known && (known.at ?? 0) >= at) return false;
    this.benched.set(name, { ...spreadPilot(d, -1), name, sector: -1, at });
    return true;
  }

  /**
   * A pilot who has been in this session joins it again under their name: the same ship, purse,
   * hold, guns, standing and contracts, where they were (beside the host if the party has changed
   * sector since). Null if nobody of that name has been here.
   */
  rejoin(name: string): Pilot | null {
    const d = this.benched.get(name);
    if (!d) return null;
    this.benched.delete(name);
    if (d.sector === this.sectorIndex) return this.loadPilot(d);
    const q = this.loadPilot({ ...d, dockedAt: 0 });
    this.besideHost(q);
    return q;
  }

  // ------------------------------------------------------------------------------------------
  // Sectors + jump gates
  // ------------------------------------------------------------------------------------------

  /** Sector data is baked once and kept (nebula fields, asteroid layouts). */
  sectorAt(i: number): Sector {
    let s = this.sectorCache.get(i);
    if (!s) {
      s = new Sector(sectorDef(i));
      this.sectorCache.set(i, s);
    }
    return s;
  }

  private surfaceCache = new Map<number, Surface>();
  /** A surface's baked heightfield (kept: the renderer and every visit share it). */
  surfaceAt(i: number): Surface {
    let s = this.surfaceCache.get(i);
    if (!s) {
      s = new Surface(surfaceDefOf(i)!);
      this.surfaceCache.set(i, s);
    }
    return s;
  }

  /** Whether the jump route to a sector is open (story progress, as in the original; every route where there is no story). */
  unlocked(i: number): boolean {
    // (The flight sim holds the story, but its routes are the real game's.)
    if (i === 0 || (!this.campaignRuns() && !this.tutorial) || this.story.complete) return true;
    // (A route with a key opens with the key; the rest open by the story's stage.)
    const key = SECTORS[i].key;
    return key ? this.story.hasKey(key) : this.story.stage >= SECTORS[i].unlockBeat;
  }

  /** Whether a story campaign is running here (not free play, an arena, the flight sim or a finished story). */
  campaignRuns(): boolean {
    return this.story.active && !this.story.complete && (!this.multiplayer || this.coopStory || this.story.mirror) && !this.tutorial;
  }

  /** Whether a story key opens its door: always, unless a campaign is running (then, once its beat has handed it over). */
  keyHeld(id: KeyId): boolean {
    return !this.campaignRuns() || this.story.hasKey(id);
  }

  /** The party's ships carry the cloud-skimmer field's shield bonus while the key is held. */
  private syncSkimmer(): void {
    const k = this.storySkimmer() ? SKIMMER_SHIELD : 1;
    const party = k === 1 ? null : this.storyParty();
    for (const q of this.pilots) q.ship.setShieldK(party?.includes(q) ? k : 1);
  }

  /**
   * Swap the live sector. The pilots keep their ships, credits, cargo, standing, contracts and
   * the story, and all arrive together; everything else (stations, traffic, rocks, shots) is rebuilt.
   */
  loadSector(i: number, viaGate: boolean, debug = false): void {
    const def = sectorDef(i);
    this.sectorIndex = i;
    this.sector = this.sectorAt(i);
    this.stations.length = 0;
    this.bugs.reset();
    // A planet surface (a pseudo-sector): its heightfield, and its cities in place of the stations.
    const sd0 = surfaceDefOf(i);
    this.surface = sd0 ? this.surfaceAt(i) : null;
    this.span = sd0 ? sd0.span : SECTOR;
    if (sd0) this.buildCities(sd0);
    else def.stations.forEach((sd, k) => {
      const stationModel = STATION_MODEL[sd.type];
      const model = sd.type === ST_DEN ? this.models.den
        : sd.type === ST_REFINERY ? this.models.refinery(sd.race)
        : sd.type === ST_MINING ? this.models.mining(sd.race)
        : (stationModel ? voxelModelTinted(stationModel, RACES[sd.race].color) : null) ?? this.models.station;
      const st = new Station(sd, k, model, this.id(), def.seed + 9100 + k * 37);
      if (sd.type === ST_DEN) st.inst.z = -14;
      st.inst.yaw = (k * 1.7) % TAU;
      if (stationModel && model.name.startsWith('station_')) {
        st.modelId = stationModel;
        st.parts = makeParts(stationModel, st.inst, (id) => (sd.type === ST_DEN ? voxelModel(id) : voxelModelTinted(id, RACES[sd.race].color)));
      }
      this.stations.push(st);
    });
    // Surface ports on landable planets work like stations (nothing is drawn: you land).
    for (const pl of this.sector.planets) {
      if (!pl.port) continue;
      const sd: StationDef = { name: pl.name, type: pl.port.type, race: pl.port.race, x: pl.x, y: pl.y, yard: pl.port.yard };
      const st = new Station(sd, this.stations.length, this.models.station, this.id(), def.seed + 9900 + this.stations.length * 41);
      st.planet = pl;
      st.hidden = true;
      st.dockRange = pl.r * 0.45;
      this.stations.push(st);
    }
    this.rocks.length = 0;
    for (const s of this.sector.rocks) this.addRock(s.x, s.y, s.size, null);
    // The rest of this frame's update still queries rocks: index the new ones now.
    this.rebuildGrid();
    // Escorted freighters cannot follow you through the gate.
    for (const s of this.ships) if (s.escortOf && !this.mirror) {
      const owner = this.ownerOf(s.escortOf);
      s.escortOf.failed = true;
      if (!owner) continue;
      this.hear(owner, 'missionFail');
      this.tell(owner, 'ESCORT LEFT BEHIND - CONTRACT FAILED', C.red);
    }
    // Story hunters (the tail, enforcers, the hauler, the Ashgrave) follow the pilot through the gate;
    // a ship Razz is escorting cannot, and is left behind.
    if (!debug && this.ships.some((s) => s.alive && s.tag === 'vip')) this.story.onEvent('abandoned');
    const followers = viaGate ? this.ships.filter((s) => s.alive && s.tag && s.tag !== 'vip' && s.tag !== 'pirates' && !(s.tag === PARTY_TAG && this.story.sideBeat?.spawn === 'pirates') && !s.pilot) : [];
    this.ships.length = 0;
    for (const pilot of this.pilots) {
      this.ships.push(pilot.ship);
      pilot.docked = null;
      pilot.dockPrompt = pilot.dockRefused = pilot.dockTooFast = null;
      pilot.strayHail = pilot.strayLate = null;
      pilot.lock = null;
      pilot.jammed = false;
    }
    this.bolts.length = 0;
    this.pickups.length = 0;
    this.particles.clear();
    // The gate, standing upright across the flight plane: a fixed frame (tools/models/jump_gate.py),
    // and inside it an emitter ring that turns about the through-axis (pitch, in the model's frame).
    const g = def.gate;
    const inst = makeInstance(voxelModel('jump_gate') ?? this.models.station, this.id());
    inst.x = g.x; inst.y = g.y; inst.z = 0; inst.yaw = g.yaw;
    inst.scale = GATE_SCALE;
    const ringModel = voxelModel('jump_gate_ring');
    const ring = ringModel ? makeInstance(ringModel, this.id()) : null;
    if (ring) { ring.x = g.x; ring.y = g.y; ring.z = 0; ring.yaw = g.yaw; ring.scale = GATE_SCALE; }
    this.gate = { inst, ring, spin: 0, x: g.x, y: g.y, nx: Math.cos(g.yaw), ny: -Math.sin(g.yaw), links: g.links };
    this.stacks.setSun(def.sun.travel[0], def.sun.travel[1], def.sun.travel[2]);
    this.stacks.light = def.sun.light;
    // Dead hulls adrift: the same ones, in the same places, every visit.
    this.wrecks.length = 0;
    const wr = mulberry32(def.seed * 31 + 7);
    // (No wrecks lie on a planet's surface.)
    const nWrecks = sd0 ? 0 : 2 + Math.floor(wr() * 2) + (def.threat >= 3 ? 1 : 0);
    for (let k = 0; k < nWrecks; k++) {
      let x = 0, y = 0;
      for (let tries = 0; tries < 40; tries++) {
        // (Drawn on the layout as first laid out, then spread: the same hulls lie in the same places, spread.)
        x = (900 + wr() * (this.span / this.layout - 1800)) * this.layout;
        y = (900 + wr() * (this.span / this.layout - 1800)) * this.layout;
        // Somewhere quiet: clear of the gate and of every base.
        if (Math.hypot(x - g.x, y - g.y) > 2200 * this.layout && !this.stations.some((st) => Math.hypot(x - st.x, y - st.y) < 2200 * this.layout)) break;
      }
      const cls = [C_FREIGHTER, C_FRIGATE, C_FRIGATE, C_DESTROYER, C_DESTROYER, C_CRUISER][Math.floor(wr() * 6)];
      this.addWreck(k, Math.floor(wr() * RACES.length), cls, x, y, wr);
    }
    this.addMassiveWreck(i);
    // Fresh traffic.
    this.trafficTimer = 2;
    this.raidTimer = viaGate ? 30 - def.threat * 4 : 35;
    for (const st of this.stations) st.patrolTimer = 0.5 + this.rnd() * 3;
    // (A mirror is told what flies here.)
    if (!this.mirror) {
      for (let k = 0; k < Math.min(5, this.merchantLimit); k++) this.spawnMerchant(true);
      this.stockPorts();
    }
    // Side jobs in this sector get their ships and cargo pods back; a distress call does not wait.
    for (const pilot of this.pilots) {
      // (A mirror is told how its pilot's jobs stand.)
      if (!this.mirror) {
        for (const m of pilot.missions) {
          if (!m.side || m.done || m.failed) continue;
          if (m.kind === 'distress') m.failed = true;
          else if (m.sector === i) this.spawnJob(m);
        }
        this.pruneMissions(pilot);
      }
      pilot.warp.phase = 0;
      pilot.warp.menu = false;
      pilot.dockSeq.phase = 0;
      pilot.dockSeq.st = null;
      pilot.boardSeq.phase = 0;
      pilot.boardSeq.ship = null;
      pilot.boarding = null;
      pilot.hiveSeq.phase = 0;
      pilot.hivePrompt = false;
    }
    // (A hive belongs to the surface it is under: it is left behind with it.)
    this.hiveRaid = null;
    this.booms.length = 0;
    this.specials.reset();
    if (viaGate) {
      // The host comes out of the ring's mouth; the rest of the party fans out either side, a little behind.
      this.pilots.forEach((pilot, k) => {
        const q = pilot.ship, row = Math.ceil(k / 2), side = k === 0 ? 0 : (k % 2 ? 1 : -1) * row * 110;
        q.x = g.x + this.gate.nx * (GATE_EXIT + q.half - row * 70) - this.gate.ny * side;
        q.y = g.y + this.gate.ny * (GATE_EXIT + q.half - row * 70) + this.gate.nx * side;
        q.heading = Math.atan2(this.gate.nx, this.gate.ny);
        q.vx = this.gate.nx * 60;
        q.vy = this.gate.ny * 60;
        q.angVel = 0;
      });
      const p = this.host.ship;
      this.say(`ENTERING ${def.name}  -  THREAT ${def.threat}`, def.threat >= 3 ? C.red : C.cyan);
      this.autosaveSoon = 2;
      // They come out of the ring a little behind you.
      followers.forEach((s, k) => {
        const side = (k - (followers.length - 1) / 2) * 160;
        const back = GATE_EXIT + 500 + s.half + k * 160;
        s.x = g.x - this.gate.nx * back - this.gate.ny * side;
        s.y = g.y - this.gate.ny * back + this.gate.nx * side;
        s.vx = s.vy = 0;
        s.heading = p.heading;
        s.target = p;
        this.ships.push(s);
      });
      if (followers.length) {
        const boss = followers.find((s) => s.tag === 'boss');
        this.say(`${boss ? bossName(boss) : 'HOSTILES'} FOLLOWED YOU THROUGH THE GATE`, C.red);
      }
      this.maybeTitan();
    }
    // The Seam starts its run as the party comes down into it (a guest is told the host's: mirrorTrench).
    if (isTrench(i)) { if (!this.mirror) this.trench.begin(this.difficulty); }
    else this.trench.end();
  }

  /**
   * A surface's cities, as stations: each a landing tower (its deck's pads are the docking points)
   * with its buildings round it, and a market of its own. What a city makes is cheap there and sold
   * nowhere else on the planet; the main port's market is the orbit port's (the same seed).
   */
  private buildCities(sd: NonNullable<ReturnType<typeof surfaceDefOf>>): void {
    const par = SECTORS[sd.sector];
    const ported = par.planets.filter((p) => p.port);
    const portK = ported.findIndex((p) => p.name === sd.planet);
    const made = sd.cities.map((c) => c.makes).filter((g) => g >= 0);
    sd.cities.forEach((c, k) => {
      const tint = RACES[c.race].color;
      const sdef: StationDef = { name: c.name, type: c.type, race: c.race, x: c.x, y: c.y, yard: c.yard };
      const orbitIndex = par.stations.length + portK;
      const seed = c.main ? par.seed + 9900 + orbitIndex * 41 : sd.seed + 300 + k * 53;
      const st = new Station(sdef, k, towerModel(tint), this.id(), seed);
      st.city = c;
      st.inst.scale = TOWER_SCALE;
      st.inst.z = BAND_Z[CITY_BAND];
      st.inst.yaw = 0;
      st.dockRange = Math.max(160, st.inst.model.radius * TOWER_SCALE * 0.6);
      st.dockPts = towerPoints();
      st.taken = st.dockPts.map(() => null);
      st.scenery = cityScenery(c, tint, sd.seed + k * 977, () => this.id());
      if (c.main) st.alias = [sd.sector, orbitIndex];
      else st.market.specialise(c.makes >= 0 ? [c.makes] : [], made.filter((g) => g !== c.makes));
      this.stations.push(st);
    });
  }

  /** Ask to jump through the current gate (opens the route menu at hubs). The host leads: the whole party goes with them. */
  requestJump(pilot: Pilot): void {
    if (this.jump.phase !== 0 || !pilot.gatePrompt) return;
    if (this.tutorial) { this.tell(pilot, 'SIMULATOR: THE GATE IS OUT OF BOUNDS', C.orange); return; }
    if (pilot !== this.host) {
      this.tell(pilot, `${this.host.name} TAKES THE PARTY THROUGH`, hex(0xc890ff));
      return;
    }
    const links = this.gate.links;
    if (links.length > 1) {
      this.jump.menu = true;
      this.jump.sel = Math.max(0, links.findIndex((l) => this.unlocked(l)));
      return;
    }
    this.startJump(pilot, links[0]);
  }

  startJump(pilot: Pilot, dest: number): void {
    if (pilot !== this.host) return;
    this.jump.menu = false;
    if (!this.unlocked(dest)) {
      this.tell(pilot, `ROUTE TO ${SECTORS[dest].name} LOCKED`, C.red);
      return;
    }
    this.jump.phase = 1;
    this.jump.t = 0;
    this.jump.dest = dest;
    // The gate takes everyone: they all hear it spin up.
    sfx('warpCharge');
    this.say(`JUMP DRIVE CHARGING - ${SECTORS[dest].name}`, C.cyan);
    for (const q of this.pilots) if (q !== pilot && q.berthed && !q.docked) this.tell(q, `${pilot.name} IS TAKING THE PARTY THROUGH THE GATE - YOU GO WITH THEM`, C.orange);
  }

  // ---- planet surfaces: the descent and the climb (docs/planet-plan.md 1.2) ----------------------

  /** Where the host went down from (the climb comes back out over the planet on that side). */
  private orbitFrom: { x: number; y: number } | null = null;

  /** Ask to take the party down to the surface below (the host leads, as through a gate). */
  requestDescend(pilot: Pilot): void {
    const dest = pilot.descendPrompt;
    if (dest < 0 || this.descent.phase !== 0 || this.jump.phase !== 0) return;
    if (pilot !== this.host) { this.tell(pilot, `${this.host.name} TAKES THE PARTY DOWN`, C.cyan); return; }
    // (The dive through GRAXIS's cloud tops onto the Spindle, and down into LUMEN SHARD's storms, need the skimmer field.)
    const sd = surfaceDefOf(dest);
    if ((sd?.trench || sd?.planet === 'LUMEN SHARD') && !this.keyHeld('skimmer')) { this.tell(pilot, 'CLOUD-SKIMMER FIELD NEEDED TO DIVE', C.red); return; }
    this.startDescent(dest);
  }

  /** Ask to climb back to orbit (the host leads; not with a hostile close by). */
  requestClimb(pilot: Pilot): void {
    if (!this.surface || this.descent.phase !== 0) return;
    if (pilot !== this.host) { this.tell(pilot, `${this.host.name} TAKES THE PARTY UP`, C.cyan); return; }
    if (!pilot.climbPrompt) { this.tell(pilot, 'HOSTILES CLOSE - SHAKE THEM BEFORE YOU CLIMB', C.red); return; }
    this.startClimb();
  }

  /** The whole party starts down to a surface (a pseudo-sector index). */
  startDescent(dest: number): void {
    const sd = surfaceDefOf(dest);
    if (!sd || this.surface) return;
    const d = this.descent;
    d.phase = 1; d.t = 0; d.dur = 1.1; d.dest = dest;
    this.orbitFrom = { x: this.host.ship.x, y: this.host.ship.y };
    this.say(`DESCENDING TO ${sd.planet}`, C.cyan);
    for (const q of this.pilots) {
      if (q.docked && q !== this.host) { this.tell(q, `${this.host.name} IS TAKING THE PARTY DOWN TO ${sd.planet} - LAUNCHING`, C.orange); this.undock(q); }
      this.seqFrom(q);
    }
  }

  /** The whole party starts the climb back to orbit. */
  startClimb(): void {
    const d = this.descent;
    if (!this.surface || d.phase !== 0) return;
    d.phase = -1; d.t = 0; d.dur = 2.6; d.dest = parentSector(this.sectorIndex);
    this.say('CLIMBING TO ORBIT', C.cyan);
    for (const q of this.pilots) {
      if (q.docked && q !== this.host) { this.tell(q, `${this.host.name} IS TAKING THE PARTY UP TO ORBIT - LAUNCHING`, C.orange); this.undock(q); }
      this.seqFrom(q);
      this.hear(q, 'reentry');
    }
  }

  private seqFrom(q: Pilot): void {
    const p = q.crewOf ?? q.ship, s = q.surfaceSeq;
    s.fromX = p.x; s.fromY = p.y; s.fromH = p.heading; s.course = p.heading;
  }

  /** Load a surface and set the party down out of the cloud deck in formation, flying toward the main port. */
  private enterSurface(i: number): void {
    const sd = surfaceDefOf(i)!;
    this.loadSector(i, false);
    const h = sd.descent.heading, fx = Math.sin(h), fy = Math.cos(h);
    this.pilots.forEach((q, k) => {
      const p = q.ship, row = Math.ceil(k / 2), side = k === 0 ? 0 : (k % 2 ? 1 : -1) * row * 120;
      p.x = sd.descent.x - fx * row * 90 + fy * side;
      p.y = sd.descent.y - fy * row * 90 - fx * side;
      p.heading = h; p.vx = p.vy = 0; p.angVel = 0;
      this.seqFrom(q);
    });
    const n = sd.cities.length;
    this.sayOnBeat(n ? `${sd.planet} - ${n} CITIES ON THE CHART` : `${sd.planet} - NO SETTLEMENTS`, C.cyan);
    // (The party comes down flying at the main city: the planet's port, where the orbit's trade and contracts are.)
    const port = sd.cities.find((c) => c.main);
    if (port) this.sayOnBeat(`${port.name}, ${sd.planet}'S PORT, DEAD AHEAD`, C.cyan);
    this.autosaveSoon = 2.5;
  }

  /** Back to the sector the surface hangs in, the party coming up off the planet's disc and flying outward. */
  private leaveSurface(): void {
    const sd = surfaceDefOf(this.sectorIndex);
    if (!sd) return;
    this.loadSector(sd.sector, false);
    const pl = this.sector.planets[sd.planetIndex];
    const from = this.orbitFrom ?? this.gate;
    let ux = from.x - pl.x, uy = from.y - pl.y;
    const l = Math.hypot(ux, uy) || 1;
    ux /= l; uy /= l;
    const h = Math.atan2(ux, uy);
    this.pilots.forEach((q, k) => {
      const p = q.ship, row = Math.ceil(k / 2), side = k === 0 ? 0 : (k % 2 ? 1 : -1) * row * 120;
      const r = pl.r + 340 - row * 90;
      p.x = clamp(pl.x + ux * r + uy * side, 300, this.span - 300);
      p.y = clamp(pl.y + uy * r - ux * side, 300, this.span - 300);
      p.heading = h; p.vx = p.vy = 0; p.angVel = 0;
      this.seqFrom(q);
    });
    this.sayOnBeat(`IN ORBIT OVER ${sd.planet}`, C.cyan);
    this.orbitFrom = null;
    this.autosaveSoon = 2.5;
  }

  /** Scratch for flyDive's pose. */
  private dive = { pitch: 0, size: 1 };

  /**
   * The dive from orbit into the air, nose down along her course, shrinking as she falls away,
   * a sheath of re-entry flame streaming past the hull where there is air to burn in. The planet
   * landing (updateLanding) and the descent to a surface both fly it.
   */
  private flyDive(p: Ship, fromX: number, fromY: number, tx: number, ty: number, tz: number, course: number, k: number, air: boolean, sizeTo: number): void {
    const e = k * k * (3 - 2 * k);
    p.x = fromX + (tx - fromX) * e;
    p.y = fromY + (ty - fromY) * e;
    p.z = tz * e;
    p.heading = course;
    this.dive.pitch = -1.0 * Math.sin(Math.PI * Math.pow(k, 0.8));
    this.dive.size = 1 - (1 - sizeTo) * k * k;
    if (air && k > 0.2 && k < 0.85 && this.rnd() < 0.5 && this.particles.count < 8000) {
      const a = this.rnd() * TAU, r = p.rad * this.dive.size;
      this.particles.spawn(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.z, -Math.sin(course) * 60, -Math.cos(course) * 60, 70 + this.rnd() * 50, 0.2 + this.rnd() * 0.2, (1 + p.length / 60) * this.dive.size, FIRE, 0, 1.5);
    }
  }

  /** The descent or climb as it stands: each pilot's ship posed, and (the host) the next phase, the surface or orbit loaded. */
  private updateDescent(dt: number): void {
    const d = this.descent;
    if (d.phase === 0) return;
    d.t += dt;
    const k = clamp(d.t / Math.max(0.01, d.dur), 0, 1), e = k * k * (3 - 2 * k);
    for (const q of this.pilots) {
      const p = q.ship, s = q.surfaceSeq;
      if (!p.alive || p.stowed || q.dockSeq.phase !== 0 || q.docked) continue;
      // (A mirror poses the others where the host says they are; only its own ship is flown here.)
      const own = !this.mirror || q === this.local;
      const sx = p.x, sy = p.y;
      p.vx = p.vy = 0; p.angVel = 0;
      let pitch = 0, size = 1;
      const fx = Math.sin(s.course), fy = Math.cos(s.course);
      if (d.phase === 1) {
        // Lining up: easing off, the nose starting to drop.
        p.x = s.fromX + fx * 120 * e; p.y = s.fromY + fy * 120 * e; p.z = 0;
        pitch = -0.3 * e;
      } else if (d.phase === 2) {
        // (No re-entry flame diving onto the Spindle: it has no air.)
        this.flyDive(p, s.fromX, s.fromY, s.fromX + fx * 700, s.fromY + fy * 700, -650, s.course, k, !isTrench(d.dest), 0.5);
        pitch = this.dive.pitch; size = this.dive.size;
      } else if (d.phase === 3) {
        // Out of the cloud deck: down from above it, levelling off.
        p.x = s.fromX + fx * 260 * e; p.y = s.fromY + fy * 260 * e; p.z = 160 * (1 - e);
        pitch = -0.35 * (1 - e); size = 1 + 0.25 * (1 - e);
      } else if (d.phase === -1) {
        // The climb: nose high, up toward the eye, the flame sheath again.
        p.x = s.fromX + fx * 520 * e; p.y = s.fromY + fy * 520 * e; p.z = 420 * e;
        pitch = 0.85 * Math.sin(Math.PI * Math.pow(k, 0.8) * 0.6); size = 1 + 0.5 * k * k;
        if (k > 0.15 && this.rnd() < 0.5 && this.particles.count < 8000) {
          const a = this.rnd() * TAU, r = p.rad * size;
          this.particles.spawn(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.z - 10, -fx * 60, -fy * 60, -70 - this.rnd() * 50, 0.2 + this.rnd() * 0.2, (1 + p.length / 60) * size, FIRE, 0, 1.5);
        }
      } else {
        // Up off the planet's disc and away from it.
        p.x = s.fromX + fx * 240 * e; p.y = s.fromY + fy * 240 * e; p.z = -300 * (1 - e);
        pitch = 0.4 * (1 - e); size = 0.6 + 0.4 * e;
      }
      p.heading = s.course;
      if (!own) { p.x = sx; p.y = sy; }
      p.inst.scale = p.scale * size;
      p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = p.heading;
      p.inst.pitch = pitch;
      p.inst.roll = 0;
    }
    if (this.mirror) return;
    if (d.phase === 1 && k >= 1) {
      d.phase = 2; d.t = 0; d.dur = 2.6;
      for (const q of this.pilots) { this.seqFrom(q); this.hear(q, 'reentry'); }
    } else if (d.phase === 2 && k >= 0.8) {
      this.enterSurface(d.dest);
      d.phase = 3; d.t = 0; d.dur = 2;
    } else if (d.phase === -1 && k >= 0.8) {
      this.leaveSurface();
      d.phase = -2; d.t = 0; d.dur = 1.6;
    } else if ((d.phase === 3 || d.phase === -2) && k >= 1) {
      d.phase = 0; d.t = 0;
      for (const q of this.pilots) {
        const p = q.ship;
        p.z = 0;
        p.inst.scale = p.scale;
        p.vx = Math.sin(p.heading) * 80; p.vy = Math.cos(p.heading) * 80;
      }
    }
  }

  /**
   * Stations' moving parts follow the world clock (cosmetic, the same on every machine); their
   * flames, sparks and dust are only made while a pilot is close enough to see them.
   */
  private animateStations(dt: number): void {
    for (const st of this.stations) {
      if (!st.modelId || st.hidden) continue;
      if (st.parts.length) poseParts(st.parts, st.inst, this.time, this.stacks);
      const reach = st.inst.model.radius * st.inst.scale + 1600;
      if (this.pilots.some((q) => q.ship.alive && Math.abs(q.ship.x - st.x) < reach && Math.abs(q.ship.y - st.y) < reach))
        emitParts(st.modelId, st.inst, dt, this.particles, this.stacks);
    }
  }

  /**
   * The gate's frame faces the way the sector has it; its inner ring turns about the through-axis,
   * slowly at rest and winding up while a jump spools, and its lights swell a little on each beat.
   */
  private spinGate(dt: number): void {
    const g = this.gate;
    g.inst.yaw = sectorDef(this.sectorIndex).gate.yaw;
    const r = g.ring;
    if (!r) return;
    r.yaw = g.inst.yaw;
    const j = this.jump;
    const spool = j.phase === 1 ? Math.min(1, j.t / 2.2) : 0;
    g.spin = (g.spin + dt * (0.18 + 2.8 * spool * spool)) % TAU;
    r.pitch = g.spin;
    r.bright = g.inst.bright;
  }

  private updateJump(dt: number): void {
    const j = this.jump;
    const host = this.host, p = host.ship;
    const gate = this.gate;
    // Inside the ring and slow: offer the jump.
    let near = false;
    for (const pilot of this.pilots) {
      const q = pilot.ship;
      const dx = q.x - gate.x, dy = q.y - gate.y;
      const along = dx * gate.nx + dy * gate.ny;
      const across = Math.abs(dx * -gate.ny + dy * gate.nx);
      const inRing = q.alive && !pilot.berthed && j.phase === 0 && pilot.warp.phase === 0 && Math.abs(along) < GATE_DEPTH && across < GATE_OPEN;
      pilot.gatePrompt = inRing && q.speed < 90;
      pilot.gateTooFast = inRing && q.speed >= 90;
      if (Math.abs(dx) + Math.abs(dy) < 4000) near = true;
    }
    if (!host.gatePrompt) j.menu = false;
    // Choosing a route: the gate's tractor field holds the ship in the ring.
    if (j.menu) {
      p.vx *= Math.exp(-3 * dt);
      p.vy *= Math.exp(-3 * dt);
    }
    // The ring's field shimmers whenever a pilot is near enough to see it.
    if (near && this.rnd() < dt * (j.phase === 1 ? 0 : 50)) {
      const a = this.rnd() * TAU, r = 192 + this.rnd() * 30;
      const ox = -gate.ny * Math.cos(a) * r, oy = gate.nx * Math.cos(a) * r, oz = Math.sin(a) * r;
      this.particles.spawn(gate.x + ox, gate.y + oy, oz, -ox * 0.5, -oy * 0.5, -oz * 0.5, 1.1, 3, SALVAGE, 0, 0.8);
    }
    gate.inst.bright = j.phase === 1 ? 1 + Math.min(1, j.t / 2.2) * 0.35 : 1;
    // New routes open as the story advances (announced once).
    for (let i = 0; i < SECTORS.length; i++)
      if (!this.routesOpen[i] && this.unlocked(i)) {
        this.routesOpen[i] = true;
        this.sayOnBeat(`JUMP ROUTE OPEN: ${SECTORS[i].name}`, C.gold);
      }
    if (j.phase === 0) return;
    // On a mirror the host says how the jump stands; only its clock runs here, for the picture.
    if (this.mirror) { j.t += dt; return; }
    // Destroyed while the gate spun up: no jump.
    if (!p.alive && j.phase < 3) {
      j.phase = 0;
      j.t = 0;
      return;
    }
    j.t += dt;
    if (j.phase === 1) {
      // A pilot in port is warned and launched, to come along with the rest.
      for (const q of this.pilots) {
        if (q === host || !q.docked) continue;
        this.tell(q, `${host.name} IS TAKING THE PARTY TO ${SECTORS[j.dest].name} - LAUNCHING`, C.orange);
        this.undock(q);
      }
      // Charging: hold the ship in the ring while the gate spins up.
      p.x += (gate.x - p.x) * Math.min(1, dt * 3);
      p.y += (gate.y - p.y) * Math.min(1, dt * 3);
      p.vx *= Math.exp(-4 * dt);
      p.vy *= Math.exp(-4 * dt);
      if (this.particles.count < 8500)
        for (let k = 0; k < 10; k++) {
          const a = this.rnd() * TAU, r = 200 + this.rnd() * 28;
          // Sparks spiral in along the ring plane (vertical, across the through-axis).
          const ox = -gate.ny * Math.cos(a) * r, oy = gate.nx * Math.cos(a) * r, oz = Math.sin(a) * r;
          this.particles.spawn(gate.x + ox, gate.y + oy, oz, -ox * 1.6, -oy * 1.6, -oz * 1.6, 0.6, 3.6, SALVAGE, 0, 0.5);
        }
      const bar = this.onGrid(0.25);
      if (j.t >= 2.2 && (bar >= 0 || j.t >= 2.2 + 4 / BEAT_HZ)) {
        j.phase = 2;
        j.t = 0;
        sfx('gateJump', { at: this.lineTime(bar, 0.25) });
      }
    } else if (j.phase === 2) {
      if (j.t > 0.55) {
        this.loadSector(j.dest, true);
        j.phase = 3;
        j.t = 0;
      }
    } else if (j.t > 1.1) {
      j.phase = 0;
    }
  }

  // ------------------------------------------------------------------------------------------
  // In-sector warp drive (the original's WarpSystem: align, charge, jump, arrive)
  // ------------------------------------------------------------------------------------------

  /** Where a pilot's nav computer can warp to: the objective, their tracked job, the gate, stations, planets. */
  warpTargets(pilot: Pilot): WarpTarget[] {
    const out: WarpTarget[] = [];
    const stationStop = (st: Station) => st.dockRange + 140;
    const atGate = (q: { x: number; y: number }) => !this.surface && q.x === this.gate.x && q.y === this.gate.y;
    const planetStop = (r: number) => r * 0.6;
    // Escorting: her destination comes first (in convoy range it is a convoy jump; any other target takes her too).
    const esc = this.escortOfPilot(pilot), cd = esc ? this.convoyDest(esc) : null;
    if (cd) out.push({ label: `CONVOY TO ${cd.def.name}`, x: cd.x, y: cd.y, stop: stationStop(cd), kind: 'station' });
    const obj = this.objectivePos();
    if (obj) {
      // (A planet is the planet, not the hidden port at its middle: the drive stops over its disc.)
      const st = this.stations.find((q) => q.def.name === obj.label && !q.planet);
      const pl = this.sector.planets.find((q) => q.name === obj.label);
      const stop = st ? stationStop(st) : pl ? planetStop(pl.r) : atGate(obj) ? this.gateStop(pilot) : 900;
      out.push({ label: `OBJECTIVE: ${obj.label}`, x: obj.x, y: obj.y, stop, kind: 'objective' });
    }
    const job = pilot.tracked ? jobPos(this, pilot, pilot.tracked) : null;
    if (job) out.push({ label: `JOB: ${job.label}`, x: job.x, y: job.y, stop: 650, kind: 'objective' });
    // (On a planet's surface there is no gate; its cities are the stations. The drive will not fold air, but the list is the chart's.)
    if (!this.surface) out.push({ label: 'JUMP GATE', x: this.gate.x, y: this.gate.y, stop: this.gateStop(pilot), kind: 'gate' });
    for (const st of this.stations) if (st.lawful && !st.planet) out.push({ label: st.city ? `${st.def.name} (CITY)` : st.def.name, x: st.x, y: st.y, stop: stationStop(st), kind: 'station' });
    for (const pl of this.sector.planets) out.push(this.planetTarget(pilot, pl));
    for (const w of this.wrecks) if (this.wreckKnown(w)) out.push({ label: w.label, x: w.x, y: w.y, stop: w.half + 450, kind: 'planet' });
    // A titan: the drive drops out well short of her (her guns reach a long way; a hostile one's mass lock stops it anyway).
    const ti = this.titanHere();
    if (ti) out.push({ label: ti.label, x: ti.x, y: ti.y, stop: ti.half + 2600, kind: 'planet' });
    return out;
  }

  /**
   * How far short of the jump gate the drive stops a pilot (the nav list's entry, a story objective at the gate, the
   * sector map's): short of it by her width as well, so a broad hull coming at it edge-on rests clear of its posts.
   */
  gateStop(pilot: Pilot): number {
    return 900 + pilot.ship.rad;
  }

  /**
   * Whether this pilot takes the party down to a planet rather than landing at its port from orbit: a planet with
   * a surface is flown over, and its port is its main city down there (buildCities: the same port, market and
   * contracts). The host leads the descent; a guest, who cannot, still lands at the orbit port; the flight sim
   * has no descent. A planet with a port and no surface is landed on from orbit by everyone.
   */
  descendsTo(pilot: Pilot, pl: PlanetDef): boolean {
    return pilot === this.host && !this.tutorial && !this.surface && surfaceIndexOf(this.sectorIndex, pl.name) >= 0;
  }

  /**
   * A planet on the nav list (and the sector map). One the pilot goes down to: "(SURFACE)", stopping well over its
   * disc, where the descent is offered once she has slowed. One landed on from orbit: "(PORT)", stopping inside the
   * landing circle. Any other: over it.
   */
  planetTarget(pilot: Pilot, pl: PlanetDef): WarpTarget {
    const land = !!pl.port && !this.descendsTo(pilot, pl);
    const down = !land && surfaceIndexOf(this.sectorIndex, pl.name) >= 0;
    return { label: land ? `${pl.name} (PORT)` : down ? `${pl.name} (SURFACE)` : pl.name, x: pl.x, y: pl.y, stop: land ? pl.r * 0.25 : pl.r * 0.6, kind: 'planet' };
  }

  /** A hostile ship close enough to stop the drive from spooling (close to the pilot, or to the convoy she jumps with). */
  massLocked(pilot: Pilot): boolean {
    const p = pilot.ship, c = this.convoyWarp(pilot);
    for (const o of this.ships)
      if (o !== p && o.alive && this.hostile(p, o) && (Math.hypot(o.x - p.x, o.y - p.y) < MASS_LOCK + o.half
        || (c && o !== c && Math.hypot(o.x - c.x, o.y - c.y) < MASS_LOCK + o.half))) return true;
    return false;
  }

  /** The ship this pilot escorts, while she flies: their contract's freighter, or (the host's) Mara's LANTERN. */
  escortOfPilot(pilot: Pilot): Ship | null {
    let mara: Ship | null = null;
    for (const s of this.ships) {
      if (!s.alive || s.captured || !this.convoyDest(s)) continue;
      // (A pilot's own contract comes first.)
      if (s.escortOf) { if (this.ownerOf(s.escortOf) === pilot) return s; }
      // (Mara's LANTERN, in a session: any pilot of the party flies her escort, and may take her to port on a convoy jump.)
      else if (!mara && s.tag === 'vip' && (pilot === this.host || this.multiplayer)) mara = s;
    }
    return mara;
  }

  /** Where an escorted ship is bound (a guest's copy has no `dest` on the wire: the contract names it). */
  convoyDest(s: Ship): Station | null {
    return s.dest ?? (s.escortOf ? this.stations[s.escortOf.target] ?? null : null);
  }

  /**
   * The escorted ship in convoy range of the pilot: a warp now would take her along (docs/convoy.md). Never
   * while another pilot's convoy jump holds her (one convoy at a time: docs/coop-story.md).
   */
  convoyShip(pilot: Pilot): Ship | null {
    const s = this.escortOfPilot(pilot), p = pilot.ship;
    if (!s || !p.alive || pilot.berthed || this.convoyHeld(s, pilot)) return null;
    return Math.hypot(s.x - p.x, s.y - p.y) <= CONVOY_RANGE + p.half + s.half ? s : null;
  }

  /**
   * The ship a warp to `t` takes along: the convoy ship (convoyShip), but in a session Mara's LANTERN only on a
   * jump to where she is bound (her CONVOY TO entry): a pilot of the party warping elsewhere near her leaves
   * her to her run. Alone, any warp target takes her, as docs/convoy.md has it.
   */
  convoyFor(pilot: Pilot, t: { x: number; y: number } | null): Ship | null {
    const s = this.convoyShip(pilot);
    if (!s || !this.multiplayer || s.tag !== 'vip') return s;
    const d = this.convoyDest(s);
    return d && t && Math.hypot(t.x - d.x, t.y - d.y) < 5 ? s : null;
  }

  /** The ship jumping with this pilot's warp, if it is a convoy jump. (A guest's own copy works it out: the host decides.) */
  convoyWarp(pilot: Pilot): Ship | null {
    const w = pilot.warp;
    if (w.phase === 0) return null;
    if (!this.mirror) return w.convoy?.alive ? w.convoy : null;
    return w.phase <= 2 ? this.convoyFor(pilot, w.target) : null;
  }

  /** The escorted ship is held by a convoy jump's align, charge or run-up (another pilot's than `but`): her own helm waits. */
  private convoyHeld(s: Ship, but: Pilot | null = null): boolean {
    for (const q of this.pilots) if (q !== but && q.warp.convoy === s && q.warp.phase >= 1 && q.warp.phase <= 3) return true;
    return false;
  }

  /** Open or close the nav (warp) menu. */
  toggleNav(pilot: Pilot): void {
    const w = pilot.warp;
    if (w.menu) { w.menu = false; return; }
    if (!pilot.ship.alive || pilot.berthed || this.jumping(pilot) || w.phase > 0) return;
    w.menu = true;
    w.sel = 0;
  }

  startWarp(pilot: Pilot, t: WarpTarget): void {
    const w = pilot.warp, p = pilot.ship;
    w.menu = false;
    if (!p.alive || pilot.berthed || this.jumping(pilot) || w.phase > 0) return;
    // A guest asks the host, whose drive it is.
    if (this.mirror) { w.target = t; this.ask?.('warp', t.label, Math.round(t.x), Math.round(t.y), Math.round(t.stop), t.kind); return; }
    const why = this.warpBlock(pilot, t);
    if (why) { this.hear(pilot, 'warpFail'); this.tell(pilot, why, C.orange); return; }
    w.target = t;
    w.phase = 1;
    w.t = 0;
    w.hot = false;
    w.free = false;
    w.interdicted = false;
    // Her in convoy range: she jumps with the pilot, on her drive (the client pays).
    const c = this.convoyFor(pilot, t);
    w.convoy = c;
    this.hear(pilot, 'warpCharge');
    if (c) {
      if (c.holding) {
        c.holding = false;
        this.tell(pilot, `${c.label}: UNDER WAY TO ${this.convoyDest(c)?.def.name ?? 'PORT'}. STAY CLOSE.`, C.cyan);
      }
      c.lagging = false;
      this.tell(pilot, `CONVOY JUMP - THE CLIENT'S DRIVE - ${t.label}`, C.cyan);
    } else this.tell(pilot, `WARP DRIVE ALIGNING - ${t.label}  (${this.warpFuel(pilot, t)} FUEL)`, C.cyan);
  }

  /** The pilot takes the helm back while the drive aligns or charges: the warp is off (no fuel was burned yet). */
  breakWarp(pilot: Pilot): void {
    const w = pilot.warp;
    if (w.phase !== 1 && w.phase !== 2) return;
    w.phase = 0;
    w.t = 0;
    w.target = null;
    w.hot = false;
    w.free = false;
    w.convoy = null;
    this.hear(pilot, 'warpFail');
    this.tell(pilot, 'WARP CHARGE BROKEN OFF', C.orange);
  }

  /** Units of fuel a jump to this place burns (none on a convoy jump: the client's drive). */
  warpFuel(pilot: Pilot, t: { x: number; y: number }): number {
    if (this.convoyFor(pilot, t)) return 0;
    return this.fuelTo(pilot.ship, t);
  }

  /** Units of fuel the pilot's own drive burns to a place. */
  private fuelTo(p: Ship, t: { x: number; y: number }): number {
    return Math.max(1, Math.ceil(Math.hypot(t.x - p.x, t.y - p.y) / FUEL_RANGE));
  }

  /** Why the drive cannot jump there right now ('' if it can). */
  warpBlock(pilot: Pilot, t: WarpTarget): string {
    const p = pilot.ship;
    if (this.tutorial) return 'SIMULATOR: WARP DRIVE OFFLINE';
    // Down on a planet the air is too thick to fold: city to city is flown.
    if (this.trench.active) return 'NO ROOM TO WARP IN THE SEAM';
    if (this.surface) return 'TOO MUCH AIR - NO WARP ON A PLANET';
    if (Math.hypot(t.x - p.x, t.y - p.y) < t.stop + p.half + 700) return `ALREADY AT ${t.label}`;
    // A convoy jump is on the client's drive: the pilot's cooldown and fuel do not come into it.
    if (this.convoyFor(pilot, t)) return '';
    if (pilot.warpCool > 0) return `WARP DRIVE COOLING - ${Math.ceil(pilot.warpCool)}S`;
    const need = this.warpFuel(pilot, t);
    if (!pilot.debugInfinite && pilot.fuel < need) return `NOT ENOUGH FUEL - ${need} NEEDED, ${pilot.fuel} ABOARD`;
    return '';
  }

  /** Credits to fill the tank at the base the pilot is docked at (its fuel price, per unit). */
  refuelCost(pilot: Pilot): number {
    const st = pilot.docked;
    if (!st) return 0;
    return (pilot.fuelMax - pilot.fuel) * st.market.buyPrice(G_FUEL, pilot.standing[st.def.race]);
  }

  /** Fill the tank as far as the pilot's credits go. */
  refuel(pilot: Pilot): string {
    const st = pilot.docked;
    if (!st) return '';
    if (pilot.fuel >= pilot.fuelMax) return 'TANK IS FULL';
    const each = st.market.buyPrice(G_FUEL, pilot.standing[st.def.race]);
    const n = Math.min(pilot.fuelMax - pilot.fuel, Math.floor(pilot.credits / each));
    if (n <= 0) return 'NOT ENOUGH CREDITS FOR FUEL';
    pilot.credits -= n * each;
    pilot.fuel += n;
    return `TOOK ON ${n} FUEL FOR ${n * each} CR`;
  }

  private updateWarp(pilot: Pilot, dt: number): void {
    const w = pilot.warp, p = pilot.ship, t = w.target;
    if (w.phase === 0 || !t) return;
    if (!p.alive || pilot.berthed || this.jumping(pilot)) { w.phase = 0; w.convoy = null; return; }
    w.t += dt;
    const want = Math.atan2(t.x - p.x, t.y - p.y);
    const c = w.convoy;
    if (c && w.phase <= 3) {
      if (!c.alive || c.captured) {
        // She is gone before the jump: there is no convoy, and the drive she was paying for with it.
        w.phase = 0; w.t = 0; w.target = null; w.convoy = null;
        this.hear(pilot, 'warpFail');
        this.tell(pilot, 'CONVOY LOST - WARP BROKEN OFF', C.orange);
        return;
      }
      // She aligns and charges with the pilot (her helm waits: convoyHeld), and runs up beside them.
      const err = wrapAngle(want - c.heading);
      const step = Math.max(c.def.turn, 1.1) * dt;
      c.heading = wrapAngle(c.heading + clamp(err, -step, step));
      c.angVel = 0;
      if (w.phase === 3) { c.vx = p.vx; c.vy = p.vy; } else { c.vx *= Math.exp(-1.5 * dt); c.vy *= Math.exp(-1.5 * dt); }
    }
    if (w.phase === 1) {
      // ALIGN: the drive's gyros swing even a dreadnought onto the bearing.
      const err = wrapAngle(want - p.heading);
      const step = Math.max(p.def.turn, 1.1) * dt;
      p.heading = wrapAngle(p.heading + clamp(err, -step, step));
      p.angVel = 0;
      p.vx *= Math.exp(-1.5 * dt);
      p.vy *= Math.exp(-1.5 * dt);
      if (Math.abs(err) < 0.02 || w.t > 3) { w.phase = 2; w.t = 0; w.dur = 2.6 + p.cls * 0.4; }
    } else if (w.phase === 2) {
      // CHARGE: heavier hulls spool longer.
      p.heading = want;
      p.angVel = 0;
      p.vx *= Math.exp(-1.5 * dt);
      p.vy *= Math.exp(-1.5 * dt);
      // Hostiles near (now, or once while it charges): the field forms slowly, so warp is no quick escape.
      if (!w.hot && this.massLocked(pilot)) {
        w.hot = true;
        w.dur += WARP_HOT;
        this.tell(pilot, `HOSTILES NEARBY - WARP CHARGE ${Math.ceil(w.dur - w.t)}S - STEER TO BREAK OFF`, C.orange);
      }
      // (Hits do not set the charge back: once it is spooling it runs to the end, under fire or not.)
      // Pick the last bar no more than one beat after the old exit time. Use up
      // the run-up first before cutting into the charge.
      const ideal = this.beatNow + (w.dur - w.t + 1.1) * BEAT_HZ;
      const bar = Math.ceil(Math.max(ideal - 3, this.beatNow + 0.4 * BEAT_HZ) / 4);
      const run = (bar * 4 - this.beatNow) / BEAT_HZ;
      if (run <= 1.1 && (w.t >= w.dur || run <= 0.5)) {
        w.phase = 3;
        w.t = 0;
        w.dur = run;
        w.exitBar = bar;
        this.hear(pilot, 'warpJump');
      }
    } else if (w.phase === 3) {
      // JUMP: the ship runs up along its heading, faster and faster, then the flash covers the move.
      const run = Math.min(1, w.t / w.dur) ** 2 * 1400;
      p.vx = Math.sin(want) * (60 + run);
      p.vy = Math.cos(want) * (60 + run);
      p.throttle = 1.5;
      const bar = this.onGrid(0.25);
      if ((bar >= 0 && bar >= (w.exitBar ?? bar)) || w.t >= w.dur + 1 / BEAT_HZ) {
        // A convoy jump is on the client's drive: the pilot's fuel and cooldown are untouched.
        if (!c) {
          // (A jump that did not take her is the pilot's own, even if she has come into range since it began.)
          if (!pilot.debugInfinite) pilot.fuel = Math.max(0, pilot.fuel - this.fuelTo(p, t));
          pilot.warpCool = 18 + p.cls * 3;
        }
        const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1;
        const stop = t.stop + p.half;
        const x0 = p.x, y0 = p.y;
        let ax = clamp(t.x - (dx / d) * stop, 200, this.span - 200), ay = clamp(t.y - (dy / d) * stop, 200, this.span - 200);
        // An ambush waiting on her route pulls the convoy out of warp partway (docs/convoy.md).
        const cut = c ? this.interdictAt(c, x0, y0, ax, ay) : -1;
        if (cut >= 0) { ax = x0 + (ax - x0) * cut; ay = y0 + (ay - y0) * cut; }
        p.x = ax;
        p.y = ay;
        p.heading = want;
        // She drops out still carrying speed, and bleeds it off over the arrival: no more than her drag sheds over WARP_GLIDE.
        const v = Math.min(Math.max(topSpeed(p.def), 260), p.def.drag * WARP_GLIDE);
        p.vx = Math.sin(want) * v;
        p.vy = Math.cos(want) * v;
        if (c) {
          // She comes out beside the pilot, in formation: off the right side, a little astern.
          const side = p.half + c.half + 140, back = 60;
          c.x = clamp(p.x + Math.cos(want) * side - Math.sin(want) * back, 200, this.span - 200);
          c.y = clamp(p.y - Math.sin(want) * side - Math.cos(want) * back, 200, this.span - 200);
          c.heading = want;
          const cv = Math.min(v, Math.max(topSpeed(c.def), 200), c.def.drag * WARP_GLIDE);
          c.vx = Math.sin(want) * cv;
          c.vy = Math.cos(want) * cv;
          c.lagging = false;
          c.holding = false;
          if (cut >= 0) {
            w.interdicted = true;
            this.ambushConvoy(c, pilot, true);
          }
        }
        // The pilot's carrier wing comes along.
        for (const o of this.ships)
          if (o.mother === p && o.alive) {
            const a = this.rnd() * TAU;
            o.x = p.x + Math.sin(a) * (p.half + 220);
            o.y = p.y + Math.cos(a) * (p.half + 220);
            o.vx = p.vx;
            o.vy = p.vy;
          }
        pilot.lock = null;
        this.hear(pilot, 'warpArrive', { at: this.lineTime(bar, 0.25) });
        w.phase = 4;
        w.t = 0;
        w.dur = 0.9;
      }
    } else if (w.t >= w.dur) {
      w.phase = 0;
      w.convoy = null;
      if (w.interdicted) {
        w.interdicted = false;
        this.tell(pilot, 'CONVOY INTERDICTED - CLEAR THEM, THEN JUMP ON', C.orange);
      } else this.tell(pilot, `ARRIVED: ${t.label}`, C.cyan);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Warship batteries, carrier wings, capital hulls
  // ------------------------------------------------------------------------------------------

  /** How far a mount's gun can swing either side of the mount's bearing: the narrower of the mount's arc and the gun's. */
  private mountHalf(m: Mount): number {
    // (A launcher throws its missile out and the missile turns for its target: it bears all round. Held to
    // the mount's arc, a warship's stern launchers could never answer F at a target ahead.)
    if (m.weapon === W_MISSILE) return Math.PI;
    return m.weapon < 0 ? m.hp.half : Math.min(m.hp.half, arcOf(m.weapon));
  }

  private inArc(s: Ship, m: Mount, x: number, y: number, mx: number, my: number): boolean {
    const rel = wrapAngle(Math.atan2(x - mx, y - my) - s.heading);
    return Math.abs(wrapAngle(rel - m.hp.arc)) <= this.mountHalf(m) + 0.02;
  }

  /** The best target for one mount: the ship's own target (or the pilot's lock), else the nearest hostile it can bear on. */
  private mountTarget(s: Ship, m: Mount, mx: number, my: number, spec: WeaponSpec): Ship | null {
    const ok = (o: Ship | null): o is Ship =>
      !!o && o.alive && o !== s && !o.cloaked && this.hostile(s, o) && !this.sheltered(o) &&
      // (A ship latched to her own flank is under her guns: they cannot bear on it.)
      !(o.pilot !== null && o.pilot.boardSeq.ship === s && this.latched(o.pilot)) &&
      Math.hypot(o.x - mx, o.y - my) - o.rad < spec.range * s.rangeMul && this.inArc(s, m, o.x, o.y, mx, my);
    // (The Ashgrave's batteries engage whatever is nearest of Razz's side, so Razz's allies draw some of her fire.)
    const pref = s.pilot ? s.pilot.lock : s.tag === 'boss' ? null : s.target;
    if (ok(pref) && !(m.weapon === W_FLAK && pref.length >= CAPITAL_LEN)) return pref;
    let best: Ship | null = null, bd = Infinity;
    for (const o of this.ships) {
      if (!ok(o)) continue;
      // Point defence prefers small craft.
      const d = Math.hypot(o.x - mx, o.y - my) + (m.weapon === W_FLAK && o.length >= CAPITAL_LEN ? 4000 : 0);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  private updateMounts(s: Ship, dt: number): void {
    const pilot = s.pilot, isPlayer = pilot !== null;
    const busy = isPlayer && (pilot.berthed || this.jumping(pilot) || (pilot.warp.phase > 0 && pilot.warp.phase < 4));
    // Boarders took out fire control (or the whole ship): the turrets still ride the hull, silent.
    const silent = s.captured || s.overloadT >= 0 || s.down.includes('weapons') || (!!this.tutorial && s === this.tutorial.drone)
      || ((s.fleeFrom !== null || s.fleeing > 0) && s.target !== null && this.hullGap(s, s.target) > 150);
    // Friends aboard work their batteries; the rest is the helm's or on automatic, as ever.
    for (const m of s.mounts) {
      if (m.weapon < 0) continue; // an empty hardpoint
      const spec = WEAPONS[m.weapon], half = this.mountHalf(m);
      m.cd -= dt;
      this.stacks.localToWorld(s.inst, m.lx, m.ly, m.lz, this.tmp);
      const mx = this.tmp.x, my = this.tmp.y, mz = this.tmp.z;
      let tx = 0, ty = 0, aiming = false, want = false;
      let tgt: Ship | null = null;
      const gunner = gunnerOf(s, m);
      if (gunner && this.mirror && gunner !== this.local) {
        // A mirror flying this ship: a friend's battery turns as the host says it does.
        this.mirrorMount(s, m, dt);
        continue;
      }
      if (gunner && m.weapon === W_MISSILE) {
        // A gunner's launchers fire at the gunner's own lock, when they give the word.
        tgt = m.target = gunner.lock && gunner.lock.alive ? gunner.lock : null;
        if (tgt) {
          const lead = Math.hypot(tgt.x - mx, tgt.y - my) / spec.speed;
          tx = tgt.x + tgt.vx * lead;
          ty = tgt.y + tgt.vy * lead;
          aiming = true;
          want = !busy && gunner.crewMissile > 0;
        }
      } else if (gunner) {
        // A gunner's battery follows the gunner's aim and fires on their trigger (at rest it looks along its arc).
        if (gunner.paimValid) { tx = gunner.paimX; ty = gunner.paimY; }
        else { tx = mx + Math.sin(s.heading + m.hp.arc) * 1000; ty = my + Math.cos(s.heading + m.hp.arc) * 1000; }
        aiming = true;
        want = gunner.pfire && !busy;
      } else if (isPlayer && m.weapon !== W_FLAK && m.weapon !== W_MISSILE) {
        // The main battery follows the pilot's aim and fires on the trigger.
        if (pilot.paimValid) { tx = pilot.paimX; ty = pilot.paimY; }
        else { tx = mx + Math.sin(s.heading) * 1000; ty = my + Math.cos(s.heading) * 1000; }
        aiming = true;
        want = pilot.pfire && !busy;
      } else {
        // Point defence and launchers (and every NPC mount) choose their own targets.
        m.retarget -= dt;
        if (m.retarget <= 0 || (m.target && (!m.target.alive || m.target.cloaked))) {
          m.retarget = 0.35 + this.rnd() * 0.3;
          m.target = busy ? null : this.mountTarget(s, m, mx, my, spec);
        }
        tgt = m.target;
        if (tgt) {
          // (A laser is a beam: it lands the instant it fires, so it is laid on her, not ahead of her.)
          // (The difficulty: an easy world's gunners lag a quick target, laying where she was a moment ago.)
          const lag = isPlayer ? 0 : Math.max(0, this.diff.turret - 1) * 0.12;
          const lead = (m.weapon === W_LASER ? 0 : Math.hypot(tgt.x - mx, tgt.y - my) / spec.speed) - lag;
          tx = tgt.x + tgt.vx * lead;
          ty = tgt.y + tgt.vy * lead;
          aiming = true;
          want = !busy && (!isPlayer || m.weapon === W_FLAK || pilot.pmissile);
        }
      }
      // Slew toward the aim point, held inside the gun's arc on this mount (rest at the arc centre).
      const rel = aiming ? wrapAngle(Math.atan2(tx - mx, ty - my) - s.heading) : m.hp.arc;
      const off = wrapAngle(rel - m.hp.arc);
      if (spec.traverse > 0) {
        const goal = m.hp.arc + clamp(off, -half, half);
        const step = spec.traverse * dt;
        m.yaw += clamp(wrapAngle(goal - m.yaw), -step, step);
      } else m.yaw = m.hp.arc;
      const mshot = this.gridShot();
      // (A beat gun fires as the beat line passes, and sounds at that line's own time on the music's clock;
      // its short reload keeps a frame's substeps to one shot. The rest fire and sound on a sixteenth.)
      const beats = gunner || isPlayer ? BEAT_GUNS[m.weapon] ?? 0 : 0;
      const line = beats ? this.onGrid(1 / beats) : -1;
      this.sfxAt = beats ? this.lineTime(line, 1 / beats) : mshot?.at;
      const ready = m.cd <= 0 && (beats ? line >= 0 : !!mshot);
      if (want && !silent && ready && Math.abs(off) <= half) {
        // (A launcher need not be laid on the target: its missile goes out ahead or abeam and turns.)
        const onTarget = m.weapon === W_MISSILE || Math.abs(wrapAngle(rel - m.yaw)) < 0.05;
        const inRange = isPlayer || Math.hypot(tx - mx, ty - my) < spec.range * s.rangeMul;
        if (onTarget && inRange) {
          m.cd = beats ? mountReload(m) : spec.cd * (isPlayer ? 1 : (s.role === ROLE_BOSS ? 1.1 : 1.5) * (s.pilot || s.crew.length ? 1 : this.diff.reload)) * (0.85 + this.rnd() * 0.3);
          const mul = (beats ? beatShare(m.weapon) : 1) * (gunner ? CREW_DMG : 1);
          if (m.weapon === W_MISSILE) {
            m.yaw = launchBearing(rel);
            this.fireMissile(s, tgt, m, gunner, mul, s.heading + m.yaw);
            // (Every launcher on this beat line goes: the order was read for the frame before the update.)
            if (gunner) gunner.crewMissile = 0; else if (pilot) pilot.missileAsk = 0;
          }
          else this.fireMount(s, m, spec, mx, my, mz, gunner, mul);
          if (pilot && this.tutorial) this.tutorial.gunFired(pilot, mountBattery(m));
        }
      }
    }
  }

  /**
   * Whether an auto turret on `owner` may shoot `o`: only a ship already fighting a pilot (or a pilot's wing),
   * and so not a merchant or patrol, however angry (firing back at the law is the pilot's own choice: DIE, VILE SCUM!
   * to a friendly ship's hail over a stray shot, World.answerStray), nor a
   * pilot, a wing, or a pirate that is only passing by or stalking. Fauna that can be hit is always fair game.
   */
  private autoValid(owner: Ship, o: Ship): boolean {
    if (o === owner || !o.alive || o.cloaked || this.sheltered(o)) return false;
    // (Below MK III a capital is off limits altogether: never a target, and its hull stops the shot, so a stray never lands on one.)
    if (o.length >= CAPITAL_LEN && owner.upgrades[U_TURRETS] < MAX_TIER) return false;
    if (o.fauna) return this.bugs.hittable(o) && this.hostile(owner, o);
    if (o.role < ROLE_PIRATE || o.pilot || o.wing || o.drone || o.captured) return false;
    // (A mirror does not know whom a pirate is hunting, only that it is one: it shows the host's shots landing.)
    if (this.mirror) return this.hostile(owner, o);
    const t = o.target;
    return !!t && t.alive && (t.pilot !== null || !!t.mother?.pilot) && this.hostile(owner, o);
  }

  /** The best target for one auto turret: what is fighting a pilot, nearest first; capitals only at MK III, and only if nothing smaller is in reach. */
  private autoTarget(s: Ship, m: Mount, mx: number, my: number, reach: number, capitals: boolean): Ship | null {
    let best: Ship | null = null, bs = Infinity;
    for (const o of this.ships) {
      if (!this.autoValid(s, o)) continue;
      const big = o.length >= CAPITAL_LEN;
      if (big && !capitals) continue;
      const d = Math.hypot(o.x - mx, o.y - my) - o.rad;
      if (d >= (big ? reach * AUTO_CAPITAL_REACH.v : reach)) continue;
      if (Math.abs(wrapAngle(Math.atan2(o.x - mx, o.y - my) - s.heading - m.hp.arc)) > m.hp.half + 0.02) continue;
      // (Ranked: whoever is on a pilot's ship or wing first, else the nearest small craft; a capital last.)
      const score = (big ? 2e5 : o.target && (o.target.pilot || o.target.mother?.pilot) ? 0 : 1e5) + d;
      if (score < bs) { bs = score; best = o; }
    }
    return best;
  }

  /** Whether something the turrets may not shoot stands in the line of fire from (x0, y0) to (x1, y1), nearer than the target. */
  private autoBlocked(s: Ship, tgt: Ship, x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy;
    if (len2 < 1) return false;
    for (const o of this.ships) {
      if (o === s || o === tgt || !o.alive || this.autoValid(s, o)) continue;
      const t = ((o.x - x0) * dx + (o.y - y0) * dy) / len2;
      if (t < 0 || t > 1) continue;
      const px = x0 + dx * t - o.x, py = y0 + dy * t - o.y, r = o.rad + 14;
      if (px * px + py * py < r * r) return true;
    }
    return false;
  }

  /**
   * A ship's auto turrets (the AUTO TURRETS upgrade): each picks its own target among the ships already
   * fighting a pilot, swings round at its level's rate and fires single flak-like bolts (K_AUTO) on the music's
   * sixteenths. Aim improves by level: it leads the target by a fraction of the travel time and wobbles by a
   * level's angle (drawn only when it fires, so a ship with no turrets draws no random numbers).
   */
  private updateAutos(s: Ship, dt: number): void {
    const pilot = s.pilot;
    if (!pilot) return;
    const level = s.upgrades[U_TURRETS], t = autoTurrets(s.cls, level);
    if (!t) return;
    const hold = this.autosHeld(s);
    const spec = WEAPONS[W_FLAK], reach = t.reach * s.rangeMul;
    let fired = false;
    for (let k = 0; k < s.autos.length; k++) {
      const m = s.autos[k];
      m.cd -= dt;
      this.stacks.localToWorld(s.inst, m.lx, m.ly, m.lz, this.tmp);
      const mx = this.tmp.x, my = this.tmp.y, mz = this.tmp.z;
      m.retarget -= dt;
      if (m.retarget <= 0 || (m.target && !this.autoValid(s, m.target))) {
        m.retarget = 0.4 + k * 0.07;
        m.target = hold ? null : this.autoTarget(s, m, mx, my, reach, level >= MAX_TIER);
      }
      const tgt = hold ? null : m.target;
      let ax = 0, ay = 0, rel = m.hp.arc;
      if (tgt) {
        // Laid ahead of the target by a fraction (this level's lead) of the bolt's flight, on its motion against the ship's own.
        const lead = (Math.hypot(tgt.x - mx, tgt.y - my) / spec.speed) * t.lead;
        ax = tgt.x + (tgt.vx - s.vx) * lead;
        ay = tgt.y + (tgt.vy - s.vy) * lead;
        rel = wrapAngle(Math.atan2(ax - mx, ay - my) - s.heading);
      }
      const off = wrapAngle(rel - m.hp.arc), half = m.hp.half;
      const step = t.traverse * dt;
      m.yaw += clamp(wrapAngle(m.hp.arc + clamp(off, -half, half) - m.yaw), -step, step);
      if (!tgt || m.cd > 0 || Math.abs(off) > half) continue;
      const mshot = this.gridShot();
      if (!mshot || Math.abs(wrapAngle(rel - m.yaw)) >= 0.06) continue;
      if (Math.hypot(tgt.x - mx, tgt.y - my) - tgt.rad >= (tgt.length >= CAPITAL_LEN ? reach * AUTO_CAPITAL_REACH.v : reach)) continue;
      if (this.autoBlocked(s, tgt, mx, my, ax, ay)) continue;
      m.cd = t.interval;
      this.sfxAt = mshot.at;
      this.fireAuto(s, m, t, mx, my, mz);
      fired = true;
    }
    if (fired) this.sfxAt = undefined;
  }

  /** Whether a pilot ship's auto turrets hold fire now: in port, jumping, warping, cloaked, silenced or fleeing, or in the tutorial (the HUD greys their line by this too). */
  autosHeld(s: Ship): boolean {
    const pilot = s.pilot;
    if (!pilot) return true;
    const busy = pilot.berthed || this.jumping(pilot) || (pilot.warp.phase > 0 && pilot.warp.phase < 4);
    const silent = s.captured || s.overloadT >= 0 || s.down.includes('weapons')
      || ((s.fleeFrom !== null || s.fleeing > 0) && s.target !== null && this.hullGap(s, s.target) > 150);
    return busy || s.cloaked || silent || this.tutorial !== null;
  }

  /** One auto-turret shot: a single bolt along the turret's bearing, off by a wobble drawn now. */
  private fireAuto(s: Ship, m: Mount, t: AutoLevel, mx: number, my: number, mz: number): void {
    const spec = WEAPONS[W_FLAK];
    sfx('cannon', { x: mx, y: my, size: s.length, at: this.sfxAt });
    const a = s.heading + m.yaw + (this.rnd() - 0.5) * 2 * t.wobble;
    const muzzle = 5 * (m.inst ? m.inst.scale : s.scale);
    const x0 = mx + Math.sin(a) * muzzle, y0 = my + Math.cos(a) * muzzle;
    this.bolts.push({
      x: x0, y: y0, z: mz, vx: Math.sin(a) * spec.speed + s.vx, vy: Math.cos(a) * spec.speed + s.vy, vz: -mz * 0.8,
      life: (t.reach * s.rangeMul) / spec.speed, dmg: t.dmg * this.gunMul(s), pen: spec.pen, thick: false, len: spec.len,
      owner: s, core: AUTO_CORE, glow: AUTO_GLOW, missile: null, target: null, k: K_AUTO,
    });
    this.particles.spawn(x0, y0, mz, Math.sin(a) * 40, Math.cos(a) * 40, 0, 0.15, 2 + s.scale, SPARK, 0, 6);
  }

  /** Seat the models after flight, docking and sector transitions have finished posing the hull. */
  private poseTurrets(s: Ship): void {
    this.poseList(s, s.mounts, TURRET_SIZE[s.cls]);
    if (s.autos.length) this.poseList(s, s.autos, AUTO_TURRET_SIZE[s.cls]);
  }

  private poseList(s: Ship, list: Mount[], size: number): void {
    const hull = s.inst;
    for (const m of list) {
      const inst = m.inst;
      if (!inst) continue;
      this.stacks.localToWorld(hull, m.lx, m.ly, m.lz, inst);
      inst.yaw = hull.yaw;
      inst.roll = hull.roll;
      inst.pitch = hull.pitch;
      inst.localYaw = m.yaw;
      inst.scale = hull.scale * size;
      inst.flash = hull.flash;
    }
  }

  private fireMount(s: Ship, m: Mount, spec: WeaponSpec, mx: number, my: number, mz: number, by: Pilot | null = null, mul = 1): void {
    const laser = m.weapon === W_LASER;
    sfx(laser ? 'laser' : 'cannon', { x: mx, y: my, size: s.length, at: this.sfxAt, beam: laser });
    const a0 = s.heading + m.yaw;
    const muzzle = 5 * (m.inst ? m.inst.scale : s.scale);
    const faction = s.role === ROLE_PLAYER ? LASER_PLAYER : s.role >= ROLE_PIRATE ? LASER_PIRATE : LASER_LAWFUL;
    const core = spec.core === null ? faction[0] : hex(spec.core);
    const glow = spec.glow === null ? faction[1] : hex(spec.glow);
    const x0 = mx + Math.sin(a0) * muzzle, y0 = my + Math.cos(a0) * muzzle;
    if (laser) { this.fireBeam(s, m, spec, x0, y0, mz, a0, core, glow, spec.dmg * TIER_DMG[m.tier] * this.gunMul(s) * mul, by); return; }
    for (let k = 0; k < spec.pellets; k++) {
      const a = a0 + (this.rnd() - 0.5) * 2 * spec.spread;
      const sp = spec.speed * (spec.pellets > 1 ? 0.85 + this.rnd() * 0.3 : 1);
      this.bolts.push({
        x: x0, y: y0, z: mz, vx: Math.sin(a) * sp + s.vx, vy: Math.cos(a) * sp + s.vy, vz: -mz * 0.8,
        life: (spec.range * s.rangeMul) / spec.speed, dmg: spec.dmg * TIER_DMG[m.tier] * this.gunMul(s) * mul, pen: spec.pen, thick: spec.thick, len: spec.len,
        owner: s, core, glow, missile: null, target: null, k: k === 0 ? 3 : 4,
      });
      if (by) this.bolts[this.bolts.length - 1].by = by;
    }
    for (let i = 0; i < (spec.thick ? 6 : 3); i++)
      this.particles.spawn(x0, y0, mz, Math.sin(a0) * 40 + (this.rnd() - 0.5) * 30, Math.cos(a0) * 40 + (this.rnd() - 0.5) * 30, (this.rnd() - 0.5) * 20, 0.15, 2 + s.scale, SPARK, 0, 6);
  }

  /**
   * One pulse of a laser turret's beam from (x0, y0) along bearing a: it stops at the first hull or rock
   * in its way (a prism ward only drinks it) and does its damage there and then.
   */
  private fireBeam(s: Ship, m: Mount, spec: WeaponSpec, x0: number, y0: number, z: number, a: number, core: number, glow: number, dmg: number, by: Pilot | null): void {
    const fx = Math.sin(a), fy = Math.cos(a);
    let reach = spec.range * s.rangeMul, hit: Ship | null = null, rock: Rock | null = null;
    for (const r of this.rocks) {
      // Where the beam first meets the rock's circle, if it does before what it meets already.
      const dx = r.x - x0, dy = r.y - y0, t = dx * fx + dy * fy;
      if (t + r.r < 0 || t - r.r > reach) continue;
      const d2 = dx * dx + dy * dy - t * t;
      if (d2 > r.r * r.r) continue;
      const at = Math.max(0, t - Math.sqrt(r.r * r.r - d2));
      if (at < reach) { reach = at; rock = r; }
    }
    // (A friendly lawful ship the beam passes through on its way: the nearest is the one that hails, strayAt.)
    let friend: Ship | null = null, friendAt = Infinity, friendBy: Pilot | null = null;
    for (const o of this.ships) {
      const may = this.canHit(s, o, null, 0, by), q = may ? null : this.spared;
      if (!may && !q) continue;
      const dx = o.x - x0, dy = o.y - y0, t = dx * fx + dy * fy, span = o.half + o.rad;
      if (t + span < 0 || t - span > reach || Math.abs(dx * fy - dy * fx) > span) continue;
      // In along the beam through her bounds until it meets her hull.
      for (let u = Math.max(0, t - span), end = Math.min(reach, t + span); u <= end; u += 3) {
        if (this.hullDist(o, x0 + fx * u, y0 + fy * u) > 0) continue;
        if (!q) { reach = u; hit = o; rock = null; } else if (u < friendAt) { friendAt = u; friend = o; friendBy = q; }
        break;
      }
    }
    if (friend && friendBy && friendAt <= reach) this.strayAt(friendBy, friend);
    const ex = x0 + fx * reach, ey = y0 + fy * reach;
    if (hit && hit.warded) this.sparks(ex, ey, z, 4, SPARK);
    else if (hit) this.damage(hit, dmg, ex, ey, z, s, spec.pen, by);
    else if (rock) { this.damageRock(rock, dmg, s.pilot !== null); this.sparks(ex, ey, z, 3, DUST); }
    this.bolts.push({
      x: ex, y: ey, z, vx: ex - x0, vy: ey - y0, vz: 0, life: BEAM_LIFE, dmg, pen: spec.pen, thick: m.tier >= 3, len: 1,
      owner: s, core, glow, missile: null, target: hit, k: 3,
    });
    if (by) this.bolts[this.bolts.length - 1].by = by;
    for (let i = 0; i < 2; i++)
      this.particles.spawn(x0, y0, z, fx * 30 + (this.rnd() - 0.5) * 20, fy * 30 + (this.rnd() - 0.5) * 20, (this.rnd() - 0.5) * 10, 0.12, 1.6 + s.scale, SPARK, 0, 6);
  }

  /**
   * NPC carriers (and titans) launch fighters whenever they are in a fight: up to four in the air, a
   * titan six. A pilot's carrier launches hers on command instead (launchWing).
   */
  private carrierWing(s: Ship, dt: number): void {
    // (A burning capital is silent: no more wings.)
    if (s.captured || s.overloadT >= 0 || s.down.includes('weapons')) return;
    s.launchCd -= dt;
    if (s.launchCd > 0) return;
    s.launchCd = (s.titan ? 4 : 6) + this.rnd() * 3;
    if (!s.target) return;
    let wing = 0;
    // (A titan's escorts fly with her too; only fighters count against the wing.)
    for (const o of this.ships) if (o.mother === s && o.alive && !o.drone && o.cls === C_FIGHTER) wing++;
    if (wing >= (s.titan ? TITAN.wing : 4)) return;
    const f = this.launchFighter(s, wing, s.role === ROLE_BOSS ? ROLE_PIRATE : s.role);
    f.home = s.home;
    f.target = s.target;
    f.label = `${RACES[s.race].name} FIGHTER (${s.titan ? 'TITAN' : 'CARRIER'} WING)`;
  }

  /** A fighter out of a ship's launch bay, the `k`th of her wing (they come out either side in turn). */
  private launchFighter(s: Ship, k: number, role: number): Ship {
    const f = this.makeShip(s.race, C_FIGHTER, role);
    const side = k % 2 ? 1 : -1;
    this.stacks.localToWorld(s.inst, side * s.inst.model.radius * 0.3, s.texLen * (0.25 - 0.06 * (k >> 1)), 0, this.tmp);
    this.placeShip(f, this.tmp.x, this.tmp.y, s.heading + side * 0.5);
    f.vx = s.vx + Math.sin(f.heading) * 90;
    f.vy = s.vy + Math.cos(f.heading) * 90;
    f.mother = s;
    return f;
  }

  /**
   * Why a pilot's ship cannot launch her fighter wing now ('' if she can). Carriers and dreadnoughts
   * carry one; it launches on command (L), then the bay recharges (WING.cd).
   */
  wingBlock(pilot: Pilot): string {
    const s = pilot.ship;
    if (!wingSize(s.cls)) return 'NO LAUNCH BAY ON THIS HULL';
    if (!s.alive || pilot.crewOf || pilot.berthed || pilot.boarding || this.jumping(pilot)) return 'NOT NOW';
    if (s.down.includes('weapons')) return 'LAUNCH BAY DOWN';
    if (s.wingCd > 0) return `LAUNCH BAY RECHARGING - ${Math.ceil(s.wingCd)}S`;
    return '';
  }

  /**
   * A pilot's carrier or dreadnought puts her fighter wing out (the carrier's is the bigger): they fight
   * for her, going for what she has selected or locked, for WING.dur seconds, then come home. In a
   * session the host decides; a guest's mirror only asks, and sees the fighters as the host's ships.
   */
  launchWing(pilot: Pilot): boolean {
    if (this.mirror) { this.ask?.('wing'); return false; }
    const why = this.wingBlock(pilot);
    if (why) { this.tell(pilot, why, C.red); return false; }
    const s = pilot.ship, n = wingSize(s.cls);
    for (let k = 0; k < n; k++) {
      const f = this.launchFighter(s, k, ROLE_PATROL);
      f.wing = true;
      f.droneT = WING.dur;
      f.label = `${RACES[s.race].name} FIGHTER (${pilot.name}'S WING)`;
    }
    s.wingCd = WING.cd;
    this.hear(pilot, 'launch');
    this.tell(pilot, `FIGHTER WING LAUNCHED: ${n} FIGHTERS FOR ${WING.dur}S`, C.cyan);
    return true;
  }

  /** One of a ship's swarm drones (specials.ts): a small fighter of her own wing, out for a short while. */
  private launchDrone(s: Ship, k: number, n: number): Ship {
    const f = this.makeShip(s.race, C_FIGHTER, s.role >= ROLE_PIRATE ? ROLE_PIRATE : ROLE_PATROL);
    makeDrone(f);
    // Fanned out ahead of her.
    const a = s.heading + ((k + 0.5) / n - 0.5) * 2.6, out = s.rad + f.half + 12;
    this.placeShip(f, s.x + Math.sin(a) * out, s.y + Math.cos(a) * out, a);
    f.vx = s.vx + Math.sin(a) * 110;
    f.vy = s.vy + Math.cos(a) * 110;
    f.mother = s;
    f.target = s.pilot ? null : s.target;
    f.droneT = SPECIALS.swarm.dur;
    f.label = `${RACES[s.race].name} DRONE (${s.pilot ? `${s.pilot.name}'S SWARM` : 'SWARM'})`;
    return f;
  }

  /** Capital hulls are solid: smaller craft are pushed out of them. */
  private capitalCollisions(): void {
    for (const c of this.ships) if (c.alive && c.length >= CAPITAL_LEN && !c.stowed) this.shoveOff(c);
    // Dead hulls are just as solid.
    for (const c of this.wrecks) this.shoveOff(c);
  }

  /** Push every smaller ship out of this hull's capsule. */
  private shoveOff(c: Ship): void {
    const fx = Math.sin(c.heading), fy = Math.cos(c.heading);
    const reach = c.half + c.rad;
    for (const o of this.ships) {
      if (o === c || !o.alive || o.length > c.length || (o.length === c.length && o.inst.id <= c.inst.id)) continue;
      if (this.sheltered(o)) continue;
      if (Math.abs(o.x - c.x) > reach + o.half || Math.abs(o.y - c.y) > reach + o.half) continue;
      // A merchant making port passes under a big hull lying over the station's docking ring (one waiting there for
      // the dock, or the escort that brought her): pushed off, she would sit against her side and never get in. (Near
      // enough to her port to be pressed against the far side of a hull lying across the ring.)
      const port = o.role === ROLE_MERCHANT ? this.convoyDest(o) : null;
      if (port && this.keelDist(c, port.x, port.y) < port.dockRange + c.rad
        && Math.hypot(port.x - o.x, port.y - o.y) < port.dockRange + 2 * c.rad + o.rad) continue;
      const t = clamp((o.x - c.x) * fx + (o.y - c.y) * fy, -c.half, c.half);
      let nx = o.x - (c.x + fx * t), ny = o.y - (c.y + fy * t);
      const l = Math.hypot(nx, ny) || 1;
      const d = l - c.rad - o.rad * 0.7;
      if (d >= 0) continue;
      nx /= l;
      ny /= l;
      o.x -= nx * d;
      o.y -= ny * d;
      const vn = (o.vx - c.vx) * nx + (o.vy - c.vy) * ny;
      if (vn < 0) { o.vx -= 1.3 * vn * nx; o.vy -= 1.3 * vn * ny; }
    }
  }

  private updateBooms(dt: number): void {
    for (let i = this.booms.length - 1; i >= 0; i--) {
      const b = this.booms[i];
      b.t -= dt;
      if (b.t > 0) continue;
      this.explode(b.x, b.y, b.z, b.size, null);
      this.booms.splice(i, 1);
    }
  }

  private id(): number {
    return this.nextId++;
  }

  /** A line on one pilot's feed. */
  tell(pilot: Pilot, text: string, color: number, from?: Ship | string): void {
    // A mirror's own guesses say nothing: the host's line is on its way.
    if (this.hush) return;
    pilot.messages.push(from === undefined ? { text, color, age: 0 } : { text, color, age: 0, from });
    if (pilot.messages.length > 6) pilot.messages.shift();
    this.tap?.told(pilot, text, color);
    // In a session the world's news reaches a pilot aboard a boarded ship too.
    if (this.multiplayer && pilot === this.local && pilot.boarding) pilot.boarding.note(text, color);
  }

  /** A line on everyone's feed: news of the world rather than of one pilot. */
  say(text: string, color: number): void {
    for (const pilot of this.pilots) this.tell(pilot, text, color);
  }

  private beatNews: { text: string; color: number; time: number }[] = [];

  /** Routine news can wait for the next eighth. Warnings and input feedback use say/tell. */
  private sayOnBeat(text: string, color: number): void {
    this.beatNews.push({ text, color, time: this.time });
  }

  private showBeatNews(): void {
    while (this.beatNews.length) {
      const news = this.beatNews[0];
      if (this.onGrid(2) < 0 && this.time - news.time < EIGHTH) break;
      this.beatNews.shift();
      this.say(news.text, news.color);
    }
  }

  /**
   * A sound in one pilot's own ship or interface (a lock tone, the warp drive, a contract paid):
   * only that pilot hears it. Sounds out in space are placed there with sfx() for whoever is near.
   */
  private hear(pilot: Pilot, name: SfxName, o?: SfxOpts): void {
    // A mirror plays only what it works out itself, ahead of the host (the boost, the lock tones); the rest arrives.
    if (this.hush) { if (pilot === this.local && PREDICTED_SFX.has(name)) sfx(name, o); return; }
    if (pilot === this.local) sfx(name, o);
    else this.tap?.heard(pilot, name, o);
  }

  // ------------------------------------------------------------------------------------------
  // Ships
  // ------------------------------------------------------------------------------------------

  makeShip(race: number, cls: number, role: number): Ship {
    const model = voxelModel(modelId(race, cls)) ?? (role >= ROLE_PIRATE ? this.models.corsair : this.models.player);
    return new Ship(race, cls, role, model, this.id());
  }

  /** Dress a ship in a finish: only her model changes (the variant is built once and kept). */
  paintShip(s: Ship, finish: number): void {
    s.finish = finish;
    s.inst.model = voxelModelFinish(modelId(s.race, s.cls), finish) ?? s.inst.model;
  }

  /**
   * Now and then an elite flies in metal: GOLD or CHROME in her name, a tougher hull, a fatter
   * bounty. Call once her label is set. `key` decides it (her id, or a wanted ace's name, so she
   * is the same each time she turns up).
   */
  private elite(s: Ship, finish: number, key: number | string = s.inst.id): void {
    if (roll01(key) >= ELITE_ODDS) return;
    this.paintShip(s, finish);
    s.hullMax = s.hull = Math.round(s.hullMax * ELITE_HULL);
    s.shieldMax = s.shield = Math.round(s.shieldMax * ELITE_SHIELD);
    s.label = `${FINISH_NAMES[finish]} ${s.label}`;
  }

  placeShip(s: Ship, x: number, y: number, heading: number): Ship {
    s.x = clamp(x, 150, this.span - 150);
    s.y = clamp(y, 150, this.span - 150);
    s.heading = heading;
    s.orbit = this.rnd() < 0.5 ? -1 : 1;
    s.aiTimer = this.rnd() * 2;
    s.inst.x = s.x; s.inst.y = s.y; s.inst.yaw = heading;
    this.ships.push(s);
    return s;
  }

  hostile(a: Ship, b: Ship): boolean {
    if (a === b || a.mother === b || b.mother === a) return false;
    if (a.captured || b.captured) return false;
    // (A bug is at war with every hull and at peace with every bug: no standing, no grudge, no law.)
    if (a.fauna || b.fauna) return !a.fauna || !b.fauna;
    if (a.mother && a.mother === b.mother) return false;
    // A carrier's wing shares its carrier's loyalties.
    if (a.mother) return this.hostile(a.mother, b);
    if (b.mother) return this.hostile(a, b.mother);
    const pa = a.role >= ROLE_PIRATE, pb = b.role >= ROLE_PIRATE;
    if (pa && pb) return false;
    if (pa || pb) return true;
    // Pilots never fight each other; the law treats each as they have treated it.
    if (a.pilot) return !b.pilot && this.angryAt(b, a.pilot);
    if (b.pilot) return this.angryAt(a, b.pilot);
    return false;
  }

  /** A lawful ship has it in for this pilot: they shot at it lately, or its people are hostile to them. */
  private angryAt(s: Ship, pilot: Pilot): boolean {
    return (s.provoked > 0 && (s.provokedBy === null || s.provokedBy === pilot || s.foes.includes(pilot))) || pilot.standing[s.race] <= -50;
  }

  /** How far ship `p`'s centre is from ship `s`'s hull. */
  hullGap(s: Ship, p: Ship): number {
    return this.hullDist(s, p.x, p.y);
  }

  /** Distance from a point to the ship's hull capsule (negative = inside). */
  private hullDist(s: Ship, px: number, py: number): number {
    return this.keelDist(s, px, py) - s.rad;
  }

  /**
   * Distance from a point to the ship's keel, the line from her stern to her bow: her length counts, her beam does
   * not. A station's dock range is measured from it, so a dreadnought with her bow over a station is in range as a
   * shuttle is (from her middle, 400 back, she was not).
   */
  keelDist(s: Ship, px: number, py: number): number {
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    const dx = px - s.x, dy = py - s.y;
    const t = clamp(dx * fx + dy * fy, -s.half, s.half);
    return Math.hypot(dx - fx * t, dy - fy * t);
  }

  /** Put a pilot back in a sound ship (after being destroyed, with `lose`: at a cost). */
  respawnPilot(pilot: Pilot, lose: boolean): void {
    // Recover at the last station docked in this sector, else at the sector's gate. (Last in port at a city on a
    // planet of this sector: over that planet, at its port, as when its port was landed on from orbit.)
    const sdL = surfaceDefOf(pilot.lastDockSector);
    const over = sdL && sdL.sector === this.sectorIndex && !this.surface ? this.stations.find((s) => s.planet?.name === sdL.planet) ?? null : null;
    const at = pilot.lastDock && pilot.lastDockSector === this.sectorIndex ? pilot.lastDock : over ?? (this.surface ? this.stations[0] ?? null : null);
    const sdR = surfaceDefOf(this.sectorIndex);
    const name = at ? at.def.name : sdR ? `${sdR.planet} LANDING ZONE` : `${this.sector.name} GATE`;
    if (lose) {
      const lost = Math.floor(pilot.credits * 0.1);
      pilot.credits -= lost;
      pilot.cargo.fill(0);
      pilot.cargoCost.fill(0);
      this.tell(pilot, `RECOVERED AT ${name}  -${lost} CR, CARGO LOST`, C.red);
    }
    const p = pilot.ship;
    p.alive = true;
    p.hull = p.hullMax;
    p.shield = p.shieldMax;
    p.boost = p.boostMax;
    pilot.fuel = pilot.fuelMax;
    pilot.warpCool = 0;
    // Each pilot has a place of their own there (the host's is where the single player's always was).
    const slot = Math.max(0, this.pilots.indexOf(pilot)) * 80;
    if (at) {
      p.x = at.x + at.dockRange + 40;
      p.y = at.y + slot;
      p.heading = Math.PI / 2;
    } else if (sdR) {
      p.x = sdR.descent.x + slot;
      p.y = sdR.descent.y;
      p.heading = sdR.descent.heading;
    } else {
      p.x = this.gate.x + this.gate.nx * (GATE_EXIT + p.half) - this.gate.ny * slot;
      p.y = this.gate.y + this.gate.ny * (GATE_EXIT + p.half) + this.gate.nx * slot;
      p.heading = Math.atan2(this.gate.nx, this.gate.ny);
    }
    p.vx = p.vy = 0;
    p.angVel = 0;
    p.z = 0;
    p.inst.scale = p.scale;
    // (A stunt she was shot down in is over: a half loop flown on would set the new ship's heading and speed from the old.)
    pilot.maneuver = null;
    if (!this.ships.includes(p)) this.ships.unshift(p);
  }

  /** Debug actions use the same ships and interiors as the rest of the host's world. */
  canDebug(pilot: Pilot): boolean {
    return !this.mirror && pilot === this.host;
  }

  debugPaused = false;

  private debugLaunch(pilot: Pilot): void {
    const d = pilot.dockSeq, st = d.st ?? pilot.docked, p = pilot.ship;
    if (st && d.pt >= 0 && st.taken[d.pt] === pilot) st.taken[d.pt] = null;
    if (pilot.crewOf) this.unseat(pilot, 'launch');
    pilot.docked = pilot.dockedEvent = pilot.dockPrompt = pilot.dockHold = null;
    d.phase = 0; d.st = null; d.pt = -1;
    pilot.warp.phase = 0; pilot.warp.menu = false; pilot.warp.target = null; pilot.warp.convoy = null;
    pilot.boardPrompt = pilot.commandPrompt = pilot.crewPrompt = null;
    pilot.selected = pilot.lock = pilot.lockOn = null;
    pilot.lockT = 0;
    pilot.maneuver = null;
    pilot.boostSpent = false;
    pilot.slotNext.length = 0;
    pilot.pfire = pilot.pmissile = false;
    pilot.missileAsk = 0;
    p.vx = p.vy = p.angVel = 0;
    p.inst.pitch = p.inst.roll = 0;
    p.inst.scale = p.scale;
  }

  private debugPosition(p: Ship, x: number, y: number, heading: number): void {
    p.x = x; p.y = y; p.heading = heading;
    this.clearOfBodies(p);
    p.z = this.surface ? BAND_Z[CITY_BAND] : 0;
    p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = heading;
  }

  private debugFlight(pilot: Pilot): void {
    const st = pilot.docked ?? pilot.dockSeq.st;
    this.debugLaunch(pilot);
    const p = pilot.ship;
    if (st) {
      const reach = st.planet ? st.planet.r : Math.max(st.dockRange, st.inst.model.radius * st.inst.scale);
      this.debugPosition(p, st.x + reach + p.half + 350, st.y, Math.PI / 2);
    } else this.debugPosition(p, p.x, p.y, p.heading);
  }

  debugShip(pilot: Pilot, race: number, cls: number): boolean {
    if (!this.canDebug(pilot) || !RACES[race] || !CLASSES[cls]) return false;
    const old = pilot.ship;
    this.setPilotShip(pilot, race, cls);
    pilot.deadTimer = 0;
    pilot.warpCool = 0;
    pilot.gear.charge = battCap(pilot.gear);
    this.debugFlight(pilot);
    // A raid still hunting the old hull can turn on the new one.
    for (const s of this.ships) if (s.target === old) s.target = pilot.ship;
    return true;
  }

  debugSector(pilot: Pilot, i: number): boolean {
    if (!this.canDebug(pilot) || !validSector(i)) return false;
    this.jump.menu = false;
    for (const q of this.pilots) {
      if (q.boarding) q.boarding.remove(q.id);
      q.boarding = null;
      q.boardSeq.phase = 0; q.boardSeq.ship = null;
      q.hiveSeq.phase = 0;
      q.stranded = false;
      this.debugLaunch(q);
    }
    if (i !== this.sectorIndex) {
      for (const q of this.pilots) q.lastDock = null;
      this.loadSector(i, false, true);
    }
    const st = this.stations.find((s) => s.city?.main) ?? this.stations[0];
    this.pilots.forEach((q, k) => {
      const p = q.ship, g = this.gate;
      const sd = surfaceDefOf(i);
      const reach = st ? st.planet ? st.planet.r : Math.max(st.dockRange, st.inst.model.radius * st.inst.scale) : 0;
      const off = reach + p.half + 550 + k * 350;
      if (st) this.debugPosition(p, st.x + off, st.y + k * 140, Math.PI / 2);
      else if (sd) this.debugPosition(p, sd.descent.x + k * 350, sd.descent.y, sd.descent.heading);
      else this.debugPosition(p, g.x + g.nx * off, g.y + g.ny * off, Math.atan2(g.nx, g.ny));
    });
    return true;
  }

  debugFit(pilot: Pilot, slot: number, fit: Fit | null): boolean {
    if (!this.canDebug(pilot) || (fit && (!WEAPONS[fit.weapon] || !TIER_NAMES[fit.tier]))) return false;
    const p = pilot.ship, count = pilot.hardpoints().length;
    if (slot === count && !p.mounts.length && p.def.missiles > 0) p.debugRack = fit;
    else {
      if (!pilot.hardpoints()[slot]) return false;
      this.setFit(pilot, slot, fit);
    }
    return true;
  }

  debugUpgrade(pilot: Pilot, line: number, level: number): boolean {
    if (!this.canDebug(pilot) || !UPGRADE_NAMES[line] || !Number.isInteger(level) || level < 0 || level > MAX_TIER) return false;
    const levels: Upgrades = [...pilot.ship.upgrades];
    levels[line] = level;
    pilot.ship.setUpgrades(levels);
    return true;
  }

  debugSpawn(pilot: Pilot, kind: DebugEnemy, count: number): Ship[] {
    if (!this.canDebug(pilot) || pilot.boarding || !Number.isInteger(count) || count < 1 || count > 8) return [];
    if (pilot.berthed) this.debugFlight(pilot);
    const p = pilot.ship, fx = Math.sin(p.heading), fy = Math.cos(p.heading);
    const group: Ship[] = [];
    for (let k = 0; k < count; k++) {
      const side = (k - (count - 1) / 2) * (kind.type === 'titan' ? 1250 : 500);
      const reach = p.half + (kind.type === 'titan' ? 1500 : 800);
      const x = p.x + fx * reach + fy * side, y = p.y + fy * reach - fx * side;
      let s: Ship;
      if (kind.type === 'titan') {
        const from = this.ships.length;
        s = this.spawnTitan(false, kind.cls);
        const dx = x - s.x, dy = y - s.y, route = s.route!;
        // Shift the formation together and keep the flagship's usual patrol loop nearby.
        for (const q of this.ships.slice(from)) {
          q.inst.x = q.x = clamp(q.x + dx, 150, this.span - 150);
          q.inst.y = q.y = clamp(q.y + dy, 150, this.span - 150);
        }
        for (let j = 0; j < route.length; j += 2) {
          route[j] = clamp(route[j] + dx, 150, this.span - 150);
          route[j + 1] = clamp(route[j + 1] + dy, 150, this.span - 150);
        }
      } else if (kind.type === 'derelict') {
        s = this.makeDebugWreck(R_HELIOS, C_CRUISER);
        this.placeShip(s, x, y, p.heading);
      } else if (kind.type === 'pirate') {
        [s] = this.spawnPirates(1, x, y, p, [kind.cls]);
      } else {
        const race = kind.type === 'wing' ? p.race : kind.race;
        const cls = kind.type === 'wing' ? C_FIGHTER : kind.cls;
        s = this.placeShip(this.makeShip(race, cls, ROLE_PIRATE), x, y, p.heading + Math.PI);
        s.label = `${RACES[race].name} ${kind.type === 'wing' ? 'FIGHTER WING' : s.def.name}`;
        s.wing = kind.type === 'wing';
      }
      if (!s.derelict) s.target = p;
      group.push(s);
    }
    return group;
  }

  private makeDebugWreck(race: number, cls: number): Ship {
    const id = modelId(race, cls), model = voxelModelWreck(id) ?? voxelModel(id) ?? this.models.corsair;
    const s = new Ship(race, cls, ROLE_MERCHANT, model, this.id());
    s.derelict = s.captured = true;
    s.wreckKey = `${this.sectorIndex}:${-s.inst.id}`;
    s.label = `WRECK OF THE ${RACES[race].name} ${s.def.name}`;
    s.down.push('engines', 'weapons', 'shields');
    s.shieldMax = s.shield = 0;
    s.hull = Math.round(s.hullMax * 0.15);
    return s;
  }

  debugBoard(pilot: Pilot, kind: DebugEnemy | Ship): boolean {
    if (!this.canDebug(pilot) || !pilot.ship.alive || pilot.boarding) return false;
    this.debugFlight(pilot);
    const s = kind instanceof Ship ? kind
      : kind.type === 'pirate' ? this.spawnPrey(pilot, kind.cls)
      : this.debugSpawn(pilot, kind, 1)[0];
    if (!s || !s.alive) return false;
    s.shield = s.shieldMax = 0;
    if (!s.derelict) {
      if (!s.down.includes('engines')) s.down.push('engines');
      if (!s.down.includes('weapons')) s.down.push('weapons');
    }
    this.beginBoard(pilot, s, true);
    if (pilot.boardSeq.phase !== 1) return false;
    this.updateBoard(pilot, pilot.boardSeq.dur);
    this.updateBoard(pilot, pilot.boardSeq.dur);
    return pilot.boarding !== null;
  }

  debugToggle(pilot: Pilot, flag: 'debugGod' | 'debugInfinite'): boolean {
    if (!this.canDebug(pilot)) return false;
    pilot[flag] = !pilot[flag];
    if (flag === 'debugInfinite' && pilot.debugInfinite) {
      pilot.fuel = pilot.fuelMax;
      pilot.ship.boost = pilot.ship.boostMax;
      pilot.gear.charge = battCap(pilot.gear);
    }
    if (pilot.boarding) pilot.boarding.debugSuit(pilot.id, pilot.debugGod, pilot.debugInfinite);
    return true;
  }

  debugCredits(pilot: Pilot): boolean {
    if (!this.canDebug(pilot)) return false;
    pilot.credits += 100000;
    return true;
  }

  /** Swap a pilot into a new hull, keeping position. */
  private setPilotShip(pilot: Pilot, race: number, cls: number): void {
    const old = pilot.ship;
    // (Gunners aboard the old hull are back in their own ships.)
    this.clearCrew(old, 'launch', `${pilot.name} IS CHANGING SHIPS - YOU ARE LAUNCHED`);
    const n = this.makeShip(race, cls, ROLE_PLAYER);
    n.x = old.x; n.y = old.y; n.heading = old.heading;
    // The paint was paid for: it goes onto the new hull.
    if (old.finish) this.paintShip(n, old.finish);
    this.ships[this.ships.indexOf(old)] = n;
    old.pilot = null;
    n.pilot = pilot;
    pilot.ship = n;
    pilot.fuel = pilot.fuelMax;
  }

  /**
   * The light hull a pilot starts in (a new game's opening: Razz's), with its class's standard guns
   * and a full tank (credits are not touched). Saves pick it up like any other hull.
   */
  chooseStarter(pilot: Pilot, race: number, cls: number): void {
    const p = pilot.ship;
    if (p.race === race && p.cls === cls) return;
    this.setPilotShip(pilot, race, cls);
    pilot.ship.vx = p.vx;
    pilot.ship.vy = p.vy;
  }

  /**
   * Load the cabinet in a fresh single-player world. Hold Mara's call and clear the range of traffic.
   * The opening plays the whole course. Port cabinets can start and finish at a lesson boundary.
   */
  startSim(race: number, cls: number, flags: string[], log: string[], lesson: Lesson = 'all'): void {
    // A warship starter: the cabinet flies her race's fighter (its lessons are a light hull's); the real game begins in her.
    const real = cls >= C_FRIGATE ? { race, cls } : null;
    if (real) cls = C_FIGHTER;
    const host = this.host;
    this.chooseStarter(host, race, cls);
    this.story.begin(flags, log);
    const checkpoint = this.saveState();
    this.story.off();
    for (const s of [...this.ships]) if (!s.pilot) this.forget(s);
    host.messages.length = 0;
    const drone = (): Ship => {
      const s = this.makeShip(R_HELIOS, C_FIGHTER, ROLE_PIRATE);
      s.label = 'PRACTICE DRONE';
      this.ships.push(s);
      return s;
    };
    // The warship lessons' target: a hologram frigate of Razz's own race (the smallest deck there is to board).
    const target = (): Ship => {
      const s = this.makeShip(race, C_FRIGATE, ROLE_PIRATE);
      s.label = 'HOLO FRIGATE';
      this.ships.push(s);
      return s;
    };
    // The sim's warship: swapped in for Razz's hull for the warship lessons (this world is thrown away after).
    const hull = (r: number, c: number): void => this.setPilotShip(host, r, c);
    this.tutorial = new Tutorial(this, { race, cls }, flags, log, checkpoint, { drone, target, hull }, lesson);
    this.tutorial.real = real;
  }

  // ------------------------------------------------------------------------------------------
  // Asteroids
  // ------------------------------------------------------------------------------------------

  private addRock(x: number, y: number, size: number, from: Rock | null): Rock {
    const all = this.models.rocks[size];
    // A crystal world's air holds crystal shards, nothing else.
    const shards = this.surface?.def.kind === 'crystal' ? all.filter((m) => m.kind === ROCK_CRYSTAL) : [];
    const list = shards.length ? shards : all;
    const rm = list[Math.floor(this.rnd() * list.length)];
    const inst = makeInstance(rm.model, this.id());
    const scale = (0.85 + this.rnd() * 0.3) * ROCK_SCALE;
    inst.scale = scale;
    inst.yaw = this.rnd() * TAU;
    inst.pitch = this.rnd() * TAU;
    inst.roll = this.rnd() * TAU;
    const drift = from ? 22 : 5;
    const rock: Rock = {
      inst, rm, x, y, z: (this.rnd() - 0.5) * 24,
      vx: (from ? from.vx : 0) + (this.rnd() - 0.5) * drift,
      vy: (from ? from.vy : 0) + (this.rnd() - 0.5) * drift,
      r: rm.radius * scale,
      hp: ROCK_HP[size] * scale * ROCK_SCALE,
      size,
      spinY: (this.rnd() - 0.5) * 0.5, spinP: (this.rnd() - 0.5) * 0.4, spinR: (this.rnd() - 0.5) * 0.4,
      alive: true,
    };
    this.rocks.push(rock);
    return rock;
  }

  private rebuildGrid(): void {
    for (const c of this.gridUsed) this.grid[c].length = 0;
    this.gridUsed.length = 0;
    for (let i = 0; i < this.rocks.length; i++) {
      const r = this.rocks[i];
      const gi = clamp(Math.floor(r.x / GRID), 0, GN - 1), gj = clamp(Math.floor(r.y / GRID), 0, GN - 1);
      const cell = this.grid[gj * GN + gi];
      if (!cell.length) this.gridUsed.push(gj * GN + gi);
      cell.push(i);
    }
  }

  private nearRocks(x: number, y: number, fn: (r: Rock) => boolean | void): void {
    const gi = Math.floor(x / GRID), gj = Math.floor(y / GRID);
    for (let j = gj - 1; j <= gj + 1; j++) {
      if (j < 0 || j >= GN) continue;
      for (let i = gi - 1; i <= gi + 1; i++) {
        if (i < 0 || i >= GN) continue;
        for (const ri of this.grid[j * GN + i]) {
          const r = this.rocks[ri];
          if (r.alive && fn(r) === true) return;
        }
      }
    }
  }

  private updateRocks(dt: number): void {
    for (const r of this.rocks) {
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      if (r.x < 60 || r.x > this.span - 60) r.vx = -r.vx * 0.8;
      if (r.y < 60 || r.y > this.span - 60) r.vy = -r.vy * 0.8;
      r.x = clamp(r.x, 60, this.span - 60);
      r.y = clamp(r.y, 60, this.span - 60);
      const i = r.inst;
      i.yaw += r.spinY * dt;
      i.pitch += r.spinP * dt;
      i.roll += r.spinR * dt;
      i.x = r.x; i.y = r.y; i.z = r.z;
      i.flash = Math.max(0, i.flash - dt * 5);
    }
  }

  private damageRock(r: Rock, dmg: number, byPlayer: boolean): void {
    // (In the flight sim the rocks only show the hit: no ore to pick up.)
    if (this.mirror || (byPlayer && this.tutorial)) {
      // The host breaks rocks; here a hit only shows.
      if (this.replaying) return;
      r.inst.flash = 0.5;
      sfx('rockHit', { x: r.x, y: r.y, size: r.r });
      return;
    }
    r.hp -= dmg;
    r.inst.flash = 0.5;
    if (r.alive) sfx(r.hp > 0 ? 'rockHit' : 'rockBreak', { x: r.x, y: r.y, size: r.r });
    if (r.hp > 0 || !r.alive) return;
    r.alive = false;
    this.debris(r.inst, r.x, r.y, r.z, 26 + r.size * 22, r.vx, r.vy);
    for (let i = 0; i < 14 + r.size * 10; i++) {
      const a = this.rnd() * TAU, sp = 10 + this.rnd() * 40;
      this.particles.spawn(r.x, r.y, r.z, Math.cos(a) * sp, Math.sin(a) * sp, (this.rnd() - 0.5) * 20, 0.9 + this.rnd() * 1.2, 2 + r.size, DUST, 0, 1.4);
    }
    if (r.size > 0) {
      for (let k = 0; k < 2; k++) {
        const a = this.rnd() * TAU;
        this.addRock(r.x + Math.cos(a) * r.r * 0.4, r.y + Math.sin(a) * r.r * 0.4, r.size - 1, r);
      }
    }
    if (!byPlayer) return;
    const crystal = r.rm.kind === ROCK_CRYSTAL;
    const drops = crystal ? 2 : this.rnd() < 0.35 + r.size * 0.15 ? 1 : 0;
    if (drops > 0) sfx('mine', { x: r.x, y: r.y, size: r.r });
    for (let k = 0; k < drops; k++) this.dropPickup(r.x, r.y, r.vx, r.vy, G_MINERALS, crystal ? 3 : 1 + r.size, crystal ? 40 : 0);
  }

  // ------------------------------------------------------------------------------------------
  // Pilot input
  // ------------------------------------------------------------------------------------------

  /**
   * What a pilot's missile lock would build on, from ship `p` (their own, or the warship they are a
   * gunner aboard): the selected ship if it is hostile and in reach, else the hostile nearest the cursor.
   */
  /** Whether a pilot may lock `e` from ship `p`: hostile to it, or, a gunner, hostile to her (canHit's rule for her shots). */
  private lockable(pilot: Pilot, p: Ship, e: Ship): boolean {
    return this.hostile(p, e) || (p !== pilot.ship && this.hostile(pilot.ship, e));
  }

  private lockCandidate(pilot: Pilot, p: Ship, aimX: number, aimY: number, aimValid: boolean): Ship | null {
    let cand: Ship | null = null;
    if (!pilot.jammed) {
      const sel = pilot.selected;
      // (A lock that holds keeps a while further out than it takes to make one.)
      const reach = (2200 + p.length) * (sel && sel === pilot.lock ? 1.5 : 1);
      if (sel && sel.alive && !sel.cloaked && this.lockable(pilot, p, sel) && Math.hypot(sel.x - p.x, sel.y - p.y) < reach && this.sector.nebulaAt(sel.x, sel.y) <= 70) cand = sel;
      else {
        let best = 160 + p.length * 0.5;
        for (const e of this.ships) {
          if (e === p || e.cloaked || !this.lockable(pilot, p, e) || this.sector.nebulaAt(e.x, e.y) > 70) continue;
          // Distance from the cursor to the target's hull, so big ships are easy to pick.
          const d = (aimValid ? Math.hypot(e.x - aimX, e.y - aimY) : Math.hypot(e.x - p.x, e.y - p.y) * 0.4) - e.rad;
          if (d < best && Math.hypot(e.x - p.x, e.y - p.y) < reach) { best = d; cand = e; }
        }
      }
    }
    return cand;
  }

  /** A pilot's flight controls for this frame (once a frame, before the update). */
  control(pilot: Pilot, c: Controls): void {
    const { steer, thrust, boost, fire, missile, aimX, aimY, aimValid } = c;
    const p = pilot.ship;
    pilot.pfire = pilot.pmissile = false;
    // Aligning or charging, the drive has the helm. Let it go and push it again (steer, thrust or brake)
    // and the charge breaks off, so a pilot caught by pirates can still fight or run. (The host decides.)
    const w = pilot.warp;
    if (!this.mirror && (w.phase === 1 || w.phase === 2) && p.alive && !pilot.berthed && !this.jumping(pilot)) {
      if (Math.abs(steer) < 0.3 && Math.abs(thrust) < 0.3) w.free = true;
      else if (w.free) this.breakWarp(pilot);
    }
    if (!p.alive || pilot.berthed || this.jumping(pilot) || (pilot.warp.phase > 0 && pilot.warp.phase < 4)) {
      pilot.steerCmd.steer = 0;
      pilot.steerCmd.thrust = 0;
      pilot.spWant = pilot.spHeld = false;
      // (Nor does a boost lit before the autopilot or the port took over burn on: it would drain the meter in port.)
      p.boosting = false;
      pilot.boostSpent = false;
      // At a gunner's seat aboard a friend's warship: the aim, the trigger and the lock are still theirs.
      if (pilot.crewOf && this.gunnerControl(pilot, c)) return;
      pilot.lock = null;
      pilot.lockOn = null;
      pilot.lockT = 0;
      return;
    }
    const wasBoosting = p.boosting;
    // The boost keeps time with the music. Held down, it loops a bar at a time: it burns until the
    // meter is dry and cuts out on the next beat, the meter refills a pulse a beat, and on the second
    // pulse it lights again. A fresh press lights on the next sixteenth.
    const wantBoost = boost && thrust > 0, beatLine = this.onGrid(1);
    if (!wantBoost) {
      p.boosting = false;
      pilot.boostSpent = false;
    } else if (wasBoosting) {
      if (p.boost <= 0.005 && beatLine >= 0) { p.boosting = false; pilot.boostSpent = true; }
    } else if (pilot.boostSpent) {
      if (beatLine >= 0 && p.boost >= BOOST_PULSE * 2 - 0.005) { p.boosting = true; pilot.boostSpent = false; }
    } else if (p.boost > 0.02 && this.onGrid(4) >= 0) p.boosting = true;
    if (p.boosting && !wasBoosting) this.hear(pilot, 'boost', { at: this.lineTime(beatLine >= 0 ? beatLine : this.onGrid(4), beatLine >= 0 ? 1 : 4) });
    pilot.steerCmd.steer = steer;
    pilot.steerCmd.thrust = thrust;
    // Z: the ship's special (specials.ts). The host carries it out; a mirror only passes the key on.
    pilot.spWant = c.special === true;
    if (pilot.spWant && !pilot.spHeld && !this.mirror) this.specials.press(pilot);
    pilot.spHeld = pilot.spWant;
    // Missile lock candidate: the selected ship if it is hostile and in reach, else the
    // hostile nearest the cursor. Nebulae jam it. The lock itself builds up in update().
    // (Only with something to fire a missile from: no launcher, no lock.)
    const cand = this.missileArmed(pilot) ? this.lockCandidate(pilot, p, aimX, aimY, aimValid) : null;
    if (cand !== pilot.lockOn) {
      if (pilot.lock) this.hear(pilot, 'lockLost');
      pilot.lockOn = cand;
      pilot.lockT = 0;
      pilot.lock = null;
    }
    let ax = Math.sin(p.heading), ay = Math.cos(p.heading);
    if (aimValid) {
      const dx = aimX - p.x, dy = aimY - p.y, l = Math.hypot(dx, dy);
      if (l > 8) { ax = dx / l; ay = dy / l; }
    }
    // Fixed guns bear only so far off the nose: past that they fire along the edge of their arc.
    pilot.aimInArc = true;
    if (!p.mounts.length && pilot.gunArc > 0) {
      const arc = pilot.gunArc;
      const off = wrapAngle(Math.atan2(ax, ay) - p.heading);
      if (Math.abs(off) > arc) {
        pilot.aimInArc = false;
        const a = p.heading + Math.sign(off) * arc;
        ax = Math.sin(a);
        ay = Math.cos(a);
      }
    }
    // Warships: the batteries read these in updateMounts (launchers only with a lock).
    pilot.pfire = fire;
    if (missile && pilot.lock) pilot.missileAsk = MISSILE_ASK;
    pilot.pmissile = pilot.missileAsk > 0 && !!pilot.lock;
    if (missile && !pilot.lock && p.mounts.some((m) => m.weapon === W_MISSILE) && p.cd2 <= 0) {
      p.cd2 = 0.6;
      this.tell(pilot, pilot.lockOn ? 'NO MISSILE LOCK YET' : 'NO TARGET TO LOCK', C.orange);
    }
    pilot.paimX = aimX;
    pilot.paimY = aimY;
    pilot.paimValid = aimValid;
    if (p.mounts.length) return;
    pilot.gunHeld = fire;
    if ((fire || pilot.pmissile) && p.fixed.length) {
      // The nose guns converge where the pilot aims (or on the lock, or 250 out): see converge().
      const tgt = pilot.lockOn ?? pilot.selected;
      const conv = clamp(aimValid ? Math.hypot(aimX - p.x, aimY - p.y) : tgt ? Math.hypot(tgt.x - p.x, tgt.y - p.y) : 250, 40, 900);
      // Each nose hardpoint fires its own gun on its own line of the beat grid, at that line's exact time
      // (lasers on every eighth, cannons on every beat): the same steady pace in every bar of every song.
      const rack = p.debugRack;
      const guns = rack && rack.weapon !== W_MISSILE ? [...p.fixed, rack] : p.fixed;
      guns.forEach((f, i) => {
        if (!f || (f.weapon === W_MISSILE ? !pilot.pmissile : !fire)) return;
        const spec = FIXED[f.weapon], k = f.weapon === W_MISSILE ? 8 : fixedPace(f.weapon);
        const step = this.onGrid(4 / k);
        if (step < 0) return;
        const line = step * k;
        if (line < (pilot.slotNext[i] ?? -1e9)) return;
        pilot.slotNext[i] = line + k;
        // Each gun bears only as far as its own arc: past that it fires along the arc's edge.
        let gx = ax, gy = ay;
        const ga = noseArcFor(p.cls, f.weapon), goff = wrapAngle(Math.atan2(ax, ay) - p.heading);
        if (Math.abs(goff) > ga) { const a = p.heading + Math.sign(goff) * ga; gx = Math.sin(a); gy = Math.cos(a); }
        this.sfxAt = this.lineTime(line, 4);
        // (Each shot carries the damage of its gun's reload over the time to its next: the same damage per second.)
        if (f.weapon === W_MISSILE) this.fireMissile(p, pilot.lock, undefined, null, PILOT_RACK * TIER_DMG[f.tier]);
        else this.fireFixed(p, i, f, gx, gy, spec.dmg * TIER_DMG[f.tier] * (k * SIXTEENTH) / spec.cd, conv);
        this.sfxAt = undefined;
      });
    }
    // (A rack fires on the beat: a fresh order on the next one, a held one every rackBeats beats.)
    const mline = this.onGrid(1);
    // (The flight sim lends a hull without missiles a training launcher for its launch step.)
    const mis = p.debugRack !== undefined ? (p.debugRack?.weapon === W_MISSILE ? p.def.missiles : 0)
      : p.def.missiles > 0 ? p.def.missiles : this.tutorial?.launcher && pilot === this.host ? 1 : 0;
    if (missile && mis > 0 && pilot.lock) pilot.missileAsk = MISSILE_ASK;
    const asked = missile || (pilot.missileAsk > 0 && mis > 0 && !!pilot.lock);
    if (asked && p.cd2 <= 0 && (mline >= 0 || mis <= 0 || !pilot.lock)) {
      this.sfxAt = this.lineTime(mline, 1);
      if (mis > 0 && !pilot.lock) {
        p.cd2 = 0.6;
        this.tell(pilot, pilot.lockOn ? 'NO MISSILE LOCK YET' : 'NO TARGET TO LOCK', C.orange);
      } else if (mis > 0) {
        // (Half a beat short of the next launch, so a held rack takes every rackBeats-th beat line and no other.)
        p.cd2 = (rackBeats(mis) - 0.5) / BEAT_HZ;
        pilot.missileAsk = 0;
        this.fireMissile(p, pilot.lock, undefined, null, PILOT_RACK * (p.debugRack ? TIER_DMG[p.debugRack.tier] : 1));
      } else if (!p.fixed.some((f) => f?.weapon === W_MISSILE)) {
        p.cd2 = 1;
        this.tell(pilot, 'NO MISSILE LAUNCHER ON THIS HULL', C.orange);
      }
      this.sfxAt = undefined;
    }
  }

  // ------------------------------------------------------------------------------------------
  // Crewing a friend's warship
  // ------------------------------------------------------------------------------------------
  //
  // A pilot alongside a friend's frigate or bigger joins her crew: their own ship is stowed aboard
  // (it stays in `ships`, flagged `stowed` and carried with her, so every list of pilots and ships
  // holds as it was) and they take the next gunner's seat. The owner keeps the helm and every gun
  // no gunner has. Launching puts the gunner's ship back alongside.

  /** Whether a pilot could join this ship's crew now (alongside or not): a friend's warship in flight, bigger than their own, with a seat free. */
  crewable(pilot: Pilot, s: Ship): boolean {
    const o = s.pilot;
    if (!o || o === pilot || o.auto || !s.alive || s.stowed || s.cls < C_FRIGATE || pilot.ship.length >= s.length) return false;
    if (o.berthed || this.jumping(o) || o.warp.phase !== 0) return false;
    return s.crew.length < crewSeats(s);
  }

  /** Join a friend's crew (Enter at the prompt): the pilot's ship is stowed aboard her and they take the next free seat. */
  joinCrew(pilot: Pilot, s: Ship): void {
    const p = pilot.ship;
    if (pilot.crewOf || pilot.berthed || !p.alive || this.jumping(pilot) || pilot.warp.phase !== 0 || !this.crewable(pilot, s)) return;
    // A mirror asks; the host seats the pilot and tells everyone.
    if (this.mirror) { this.ask?.('crew', s.netId); return; }
    // Gunners of the pilot's own go back to their ships first.
    this.clearCrew(p, 'launch', `${pilot.name} IS JOINING A CREW - YOU ARE LAUNCHED`);
    const owner = s.pilot!;
    // The first battery nobody is working (they can change it with the flight keys).
    pilot.battery = gunBatteries(s).find((b) => !s.crew.some((q) => q.battery === b)) ?? B_HELM;
    pilot.crewOf = s;
    s.crew.push(pilot);
    p.stowed = true;
    p.boosting = false;
    p.throttle = 0;
    pilot.maneuver = null;
    pilot.lock = pilot.lockOn = null;
    pilot.lockT = 0;
    pilot.pfire = pilot.pmissile = false;
    pilot.crewMissile = 0;
    pilot.dockPrompt = pilot.dockRefused = pilot.dockTooFast = pilot.boardPrompt = pilot.commandPrompt = pilot.crewPrompt = null;
    pilot.strayHail = null;
    pilot.strayLate = null;
    this.stow(pilot);
    const seat = BATTERY_NAMES[seatOf(pilot)];
    this.hear(pilot, 'dockClamp');
    this.hear(owner, 'comm');
    this.tell(pilot, `ABOARD ${owner.name}'S ${s.def.name}: GUNNER - ${seat}`, C.cyan);
    this.tell(owner, `${pilot.name} JOINS YOUR CREW: ${seat}`, C.cyan);
  }

  /** Launch from a friend's warship (Enter, or the pause menu): the pilot's own ship is back alongside her, going her way. */
  leaveCrew(pilot: Pilot): void {
    const s = pilot.crewOf;
    if (!s) return;
    if (this.mirror) { this.ask?.('launch'); return; }
    // (In the gate's transit there is nowhere to launch into.)
    if (this.jump.phase >= 2) return;
    this.unseat(pilot, 'launch');
    this.hear(pilot, 'launch');
    this.tell(pilot, `LAUNCHED FROM ${s.pilot ? `${s.pilot.name}'S ` : ''}${s.def.name}`, C.cyan);
    if (s.pilot) this.tell(s.pilot, `${pilot.name} HAS LAUNCHED`, C.cyan);
  }

  /**
   * A pilot is out of their gunner's seat. `how`: 'launch' puts their ship alongside her, 'thrown'
   * throws it clear of her wreck, damaged; with neither it stays where it is (the pilot is leaving the
   * world). The gunners behind them move up a seat.
   */
  private unseat(pilot: Pilot, how?: 'launch' | 'thrown'): void {
    const s = pilot.crewOf;
    if (!s) return;
    const k = s.crew.indexOf(pilot), p = pilot.ship;
    if (how) {
      const at = this.alongside(s, p, Math.max(0, k));
      p.x = clamp(at.x, 150, this.span - 150);
      p.y = clamp(at.y, 150, this.span - 150);
      p.heading = s.heading;
      p.vx = s.vx;
      p.vy = s.vy;
      p.angVel = 0;
      p.z = 0;
      p.inst.scale = p.scale;
      if (how === 'thrown') {
        // Blown out of her as she goes: shields gone, the hull scorched, tumbling away from the blast.
        const dx = p.x - s.x, dy = p.y - s.y, l = Math.hypot(dx, dy) || 1;
        p.vx += (dx / l) * 140;
        p.vy += (dy / l) * 140;
        p.angVel = (k % 2 ? -1 : 1) * 1.5;
        p.shield = 0;
        p.shieldDelay = 3;
        p.hull = Math.max(1, Math.min(p.hull, p.hullMax * 0.65));
        p.hitT = 0;
      }
    }
    if (k >= 0) s.crew.splice(k, 1);
    pilot.crewOf = null;
    p.stowed = false;
    pilot.lock = pilot.lockOn = null;
    pilot.lockT = 0;
    pilot.pfire = pilot.pmissile = false;
    pilot.crewMissile = 0;
    // (The others keep the batteries they chose; theirs goes back to the helm or to automatic.)
    pilot.battery = B_HELM;
  }

  /** Every gunner out of a ship: launched alongside (she is docking, boarding, changing hands) or thrown clear (she is destroyed). */
  private clearCrew(s: Ship, how: 'launch' | 'thrown', why = ''): void {
    if (!s.crew.length) return;
    const crew = [...s.crew];
    // (Each comes out where their seat was: nobody on top of anybody.)
    for (let k = crew.length - 1; k >= 0; k--) {
      const q = crew[k];
      this.unseat(q, how);
      if (how === 'thrown') { this.hear(q, 'shieldDown'); this.tell(q, `${s.label} IS LOST - YOU ARE THROWN CLEAR`, C.red); }
      else { this.hear(q, 'launch'); this.tell(q, why || 'LAUNCHED', C.cyan); }
    }
  }

  private readonly sidePos = { x: 0, y: 0 };
  /** Where gunner `k`'s own ship comes out beside a warship: off her beam, starboard and port in turn, further aft for each pair. */
  private alongside(s: Ship, p: Ship, k: number): { x: number; y: number } {
    const side = k % 2 ? -1 : 1, row = k >> 1;
    const off = s.rad + p.rad + 45, back = row * (p.length + 40);
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    this.sidePos.x = s.x + fy * side * off - fx * back;
    this.sidePos.y = s.y - fx * side * off - fy * back;
    return this.sidePos;
  }

  /** A stowed ship rides in the warship her pilot crews. */
  private stow(pilot: Pilot): void {
    const s = pilot.crewOf, p = pilot.ship;
    if (!s) return;
    p.x = s.x; p.y = s.y; p.z = s.z;
    p.vx = s.vx; p.vy = s.vy;
    p.heading = s.heading;
    p.angVel = 0;
    p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = p.heading;
  }

  /**
   * A gunner's controls for the frame: where their battery aims, the trigger, the word to the
   * launchers and the lock those fire at. False if they have no say just now (she is in the gate or
   * in warp).
   */
  private gunnerControl(pilot: Pilot, c: Controls): boolean {
    const s = pilot.crewOf!, owner = s.pilot;
    pilot.pfire = pilot.pmissile = false;
    if (!s.alive || !owner || this.jumping(owner) || (owner.warp.phase > 0 && owner.warp.phase < 4)) return false;
    const cand = this.missileArmed(pilot) ? this.lockCandidate(pilot, s, c.aimX, c.aimY, c.aimValid) : null;
    if (cand !== pilot.lockOn) {
      if (pilot.lock) this.hear(pilot, 'lockLost');
      pilot.lockOn = cand;
      pilot.lockT = 0;
      pilot.lock = null;
    }
    pilot.pfire = c.fire;
    pilot.pmissile = c.missile && !!pilot.lock;
    // The word to the launchers stands until their next beat (every other beat: about a second).
    if (pilot.pmissile) pilot.crewMissile = MISSILE_ASK;
    else if (c.missile && seatOf(pilot) === B_PD && s.mounts.some((m) => m.weapon === W_MISSILE) && this.time - pilot.maneuverSaid > 0.6) {
      pilot.maneuverSaid = this.time;
      this.tell(pilot, pilot.lockOn ? 'NO MISSILE LOCK YET' : 'NO TARGET TO LOCK', C.orange);
    }
    pilot.paimX = c.aimX;
    pilot.paimY = c.aimY;
    pilot.paimValid = c.aimValid;
    // The flight keys a gunner has no use for pick their battery: A (or the stick to port) the port
    // guns, D starboard, S point defence and launchers. (The host decides; a mirror hears of it.)
    const want = c.steer < -0.5 ? B_PORT : c.steer > 0.5 ? B_STARBOARD : c.thrust < -0.3 ? B_PD : -1;
    if (want >= 0 && want !== pilot.battery && !this.mirror) this.changeBattery(pilot, want);
    return true;
  }

  /** A gunner moves to another of her batteries, if it has guns and nobody else is working it. The helm keeps her forward guns. */
  private changeBattery(pilot: Pilot, b: number): void {
    const s = pilot.crewOf!;
    const other = s.crew.find((q) => q !== pilot && q.battery === b);
    if (!gunBatteries(s).includes(b) || other) {
      // (Said once while the key is held, not every frame.)
      if (this.time - pilot.maneuverSaid > 1.5) {
        pilot.maneuverSaid = this.time;
        this.tell(pilot, other ? `${other.name} HAS THE ${BATTERY_NAMES[b]}` : `NO ${BATTERY_NAMES[b]} ON HER`, C.orange);
      }
      return;
    }
    pilot.battery = b;
    this.hear(pilot, 'lockTick');
    this.tell(pilot, `GUNNER - ${BATTERY_NAMES[b]}`, C.cyan);
  }

  // ------------------------------------------------------------------------------------------
  // Docking, trading, shipyard, missions
  // ------------------------------------------------------------------------------------------

  dock(pilot: Pilot, st: Station, at?: number, restoring = false): void {
    const p = pilot.ship;
    this.clearCrew(p, 'launch', `${pilot.name} IS IN PORT - YOU ARE LAUNCHED`);
    pilot.docked = st;
    pilot.lastDock = st;
    pilot.lastDockSector = this.sectorIndex;
    if (!restoring) this.autosaveSoon = 0.3;
    p.vx = p.vy = 0;
    // Shields and boost recharge while docked; hull repairs are a paid service (repair()).
    p.shield = p.shieldMax;
    p.boost = p.boostMax;
    if (st.missionClock < 0 || this.time - st.missionClock > 90 || st.missions.some((m) => this.missionTargetBarred(m))) {
      // Keep station indexes intact: contracts store them as port IDs.
      const list = this.stations.map((q) => ({ name: q.def.name, x: q.x, y: q.y, type: q.def.type, barred: this.dockBarred(q) }));
      st.missions = generateMissions(st.index, list, 777 + st.index * 13 + Math.floor(this.time) + this.sectorIndex * 1000, this.sectorIndex);
      // Over a planet's cities the bounty board is a patrol: a beat flown over the country between them.
      if (this.surface) {
        const rnd = mulberry32(913 + st.index * 31 + Math.floor(this.time));
        for (const m of st.missions) if (m.kind === 'bounty') surfacePatrol(this, st, m, rnd);
      }
      st.missionClock = this.time;
    }
    // Refresh restores the port and its boards without awarding another arrival.
    if (!restoring) {
      this.interludeOffers(st.missions);
      // Deliveries due here (short ones are told what they lack: it can be bought at the counter, and then counts at once).
      this.deliverDue(pilot, st, true);
      // Side jobs that end here: the black box or the cargo pods handed over.
      for (const m of pilot.missions) {
        if (!m.side || m.done || m.failed || (m.stage ?? 0) < 1 || !this.portIs(st, m.sector, m.giver)) continue;
        this.completeMission(m);
      }
      this.pruneMissions(pilot);
    }
    if (st.jobClock < 0 || this.time - st.jobClock > 150) {
      st.jobs = rollJobs(this, st, mulberry32(4421 + st.index * 17 + Math.floor(this.time) + this.sectorIndex * 991));
      st.jobClock = this.time;
    }
    if (!restoring) {
      this.hear(pilot, 'dockClamp', { at });
      this.tell(pilot, st.planet ? `LANDED ON ${st.def.name}` : `DOCKED AT ${st.def.name}`, C.cyan);
    }
  }

  /** Whether a station here is the port a contract names (sector, station index): itself, or the orbit port its city stands for. */
  portIs(st: Station, sector: number, index: number): boolean {
    if (sector === this.sectorIndex && index === st.index) return true;
    return st.alias !== null && st.alias[0] === sector && st.alias[1] === index;
  }

  /** Credits to repair the hull fully at the current base (military outposts charge less). */
  repairCost(pilot: Pilot): number {
    const p = pilot.ship;
    const per = p.def.repair * (pilot.docked?.def.type === ST_MILITARY ? 1 : 1.5);
    return Math.ceil(Math.max(0, p.hullMax - p.hull) * per);
  }

  /** Repair as much of the hull as the pilot can afford. */
  repair(pilot: Pilot): string {
    const p = pilot.ship;
    if (p.hull >= p.hullMax) return 'HULL ALREADY AT 100%';
    const cost = this.repairCost(pilot);
    if (cost <= pilot.credits) {
      pilot.credits -= cost;
      p.hull = p.hullMax;
      return `HULL REPAIRED FOR ${cost} CR`;
    }
    const per = cost / Math.max(1, p.hullMax - p.hull);
    const pts = Math.floor(pilot.credits / per);
    if (pts <= 0) return 'NOT ENOUGH CREDITS FOR REPAIRS';
    pilot.credits -= Math.ceil(pts * per);
    p.hull += pts;
    return `PARTIAL REPAIR: +${pts} HULL`;
  }

  /** Stand the bar a round: a little goodwill with the people who run the place. */
  buyRound(pilot: Pilot, cost: number): boolean {
    const st = pilot.docked;
    if (!st || pilot.credits < cost) return false;
    pilot.credits -= cost;
    this.adjustStanding(pilot, st.def.race, 2, '');
    return true;
  }

  /** Leave the base: lift off (or climb out of the atmosphere), then fly clear. */
  undock(pilot: Pilot): void {
    const st = pilot.docked;
    if (!st) return;
    // A mirror asks the host, and starts the lift-off itself meanwhile (quietly: the host's word and sound are on their way).
    const hushed = this.hush;
    if (this.mirror) { this.port.do('undock', []); this.hush = true; }
    pilot.docked = null;
    const d = pilot.dockSeq, p = pilot.ship;
    d.st = st;
    // A hull bought here may need a berth where the old one had a pad (or the reverse).
    if (d.mode !== 'planet') {
      const cap = p.takesBerth;
      if ((d.mode === 'berth') !== cap) {
        d.mode = cap ? 'berth' : 'pad';
        // (A mirror waits for the host's word on which: it holds the claims.)
        const i = this.mirror ? -1 : this.pickPoint(st, p);
        if (i >= 0) { d.pt = i; st.taken[i] = pilot; }
      }
    }
    if (d.mode === 'planet') { d.phase = -1; d.t = 0; d.dur = 2.6; }
    else this.liftOff(d);
    this.hear(pilot, 'launch');
    this.tell(pilot, d.mode === 'planet' ? `LIFTING OFF FROM ${st.def.name}` : `DEPARTING ${st.def.name}`, C.cyan);
    this.hush = hushed;
    // (In a session another pilot may have been flying all along, so the party's flying never stopped: a decisive
    // beat waiting for READY asks again anyway. With nobody else up, the story sees the party take off, as alone.)
    if (this.coopStory && this.storyParty().includes(pilot) && this.storyFlying()) this.story.relaunched();
  }

  /** GLASSWAKE ARCHIVE is closed to a pilot without the story's Navy clearance. */
  dockBarred(st: Station): boolean {
    return st.def.name === 'GLASSWAKE ARCHIVE' && !this.keyHeld('clearance');
  }

  /** Begin the docking / landing approach to a station or planet port. */
  beginDock(pilot: Pilot, st: Station): void {
    if (this.dockBarred(st)) { this.tell(pilot, 'GLASSWAKE ARCHIVE: NAVY CLEARANCE REQUIRED', C.red); return; }
    const p = pilot.ship, d = pilot.dockSeq;
    if (d.phase !== 0 || pilot.docked || !p.alive) return;
    // In the flight sim a docking request is its last goal, never a real docking.
    if (this.tutorial) { this.tutorial.dockAsked(); return; }
    // A mirror asks: the host docks the pilot, and says how the approach goes.
    if (this.mirror) { this.ask?.('dock', st.index); return; }
    // A station's points are one ship each: with every one that fits her taken, she holds off for the next.
    let pt = -1;
    if (!st.planet) {
      pt = this.pickPoint(st, p);
      if (pt < 0) {
        if (pilot.dockHold !== st) { pilot.dockHold = st; pilot.holdSince = this.time; }
        this.hear(pilot, 'lockTick');
        this.tell(pilot, 'BERTHS FULL - HOLDING', C.orange);
        return;
      }
      st.taken[pt] = pilot;
    }
    pilot.dockHold = null;
    d.pt = pt;
    // Her gunners launch before she docks: each makes port (or not) in their own ship.
    this.clearCrew(p, 'launch', `${pilot.name} IS ${st.planet ? 'LANDING' : 'DOCKING'} - YOU ARE LAUNCHED`);
    d.st = st;
    d.phase = 1;
    d.t = 0;
    d.fromX = p.x;
    d.fromY = p.y;
    d.fromH = p.heading;
    d.vx = p.vx;
    d.vy = p.vy;
    d.mode = st.planet ? 'planet' : this.dockPoints(st)[pt].cap ? 'berth' : 'pad';
    if (st.planet) {
      // The dive ends ahead along her course, on the face of the planet (pulled in if it would miss).
      const pl = st.planet;
      const run = clamp(Math.abs(pl.z + pl.r) * 0.8, 260, 900);
      let tx = p.x + Math.sin(p.heading) * run, ty = p.y + Math.cos(p.heading) * run;
      const ox = tx - pl.x, oy = ty - pl.y, od = Math.hypot(ox, oy), lim = pl.r * 0.6;
      if (od > lim) { tx = pl.x + (ox / od) * lim; ty = pl.y + (oy / od) * lim; }
      const h2 = (tx - pl.x) ** 2 + (ty - pl.y) ** 2;
      d.pad = [tx, ty, pl.z + Math.sqrt(Math.max(0, pl.r * pl.r - h2)) + 6];
      d.course = Math.atan2(tx - p.x, ty - p.y);
      d.dur = 0.9;
    } else {
      // The run to the gate takes as long as the distance asks for.
      d.dur = this.approachTime(p, d);
    }
    pilot.lock = pilot.lockOn = null;
    pilot.lockT = 0;
    this.hear(pilot, 'dockStart');
    this.tell(pilot, st.planet ? `LANDING ON ${st.def.name}` : `DOCKING WITH ${st.def.name} - ${this.pointName(st, pt)}`, C.cyan);
  }

  /**
   * A station's docking points: drawn with its model (the sidecar's, see stationParts.ts), or for a
   * model without any (the code-built fallbacks), found on it: the deck's best pad from four sides
   * and a berth off each. Its claims (`taken`) start empty.
   */
  dockPoints(st: Station): DockPointDef[] {
    if (st.dockPts) return st.dockPts;
    let pts = dockPointsOf(st.inst.model.name.split('#')[0]);
    if (!pts) {
      pts = [];
      const reach = Math.max(2, Math.round((56 * 0.42 * 0.7) / st.inst.scale));
      for (let i = 0; i < 4; i++) {
        // Bearing a (clockwise from above, as the points' yaws): out along (cos a, -sin a).
        const a = (i / 4) * TAU, lx = Math.cos(a), ly = -Math.sin(a);
        const p = this.findPad(st, reach, lx, ly);
        if (!pts.some((q) => !q.cap && Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < reach * 3))
          pts.push({ name: `pad${pts.length + 1}`, at: p, cap: false, yaw: a, app: a + Math.PI });
        const r = this.findBerth(st, lx, ly);
        pts.push({ name: `berth${i + 1}`, at: [lx * r, ly * r, st.inst.model.height - 2], cap: true, yaw: a - Math.PI / 2, app: a - Math.PI / 2 });
      }
    }
    st.dockPts = pts;
    st.taken = pts.map(() => null);
    return pts;
  }

  /** Who holds point i of a station, if they still do: a pilot gone, a ship lost or one that has flown on frees it. */
  pointHolder(st: Station, i: number): Pilot | Ship | null {
    const c = st.taken[i] ?? null;
    if (!c) return null;
    let ok: boolean;
    if (c instanceof Ship) ok = c.alive && c.visit !== null && c.visit.st === st && c.visit.pt === i;
    else {
      const d = c.dockSeq;
      ok = this.pilots.includes(c) && d.st === st && d.pt === i && (c.docked === st || d.phase !== 0);
    }
    if (!ok) st.taken[i] = null;
    return ok ? c : null;
  }

  /** The free point of a station that fits this hull, nearest where she comes in from (-1: every one taken). */
  private pickPoint(st: Station, s: Ship): number {
    const pts = this.dockPoints(st), cap = s.takesBerth, P = this.poseT;
    let best = -1, bd = Infinity;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].cap !== cap || this.pointHolder(st, i)) continue;
      this.pointPose(s, st, i, P);
      const dd = Math.hypot(P.gx - s.x, P.gy - s.y);
      if (dd < bd) { bd = dd; best = i; }
    }
    return best;
  }

  /** What the game calls a point: PAD 2, BERTH 1. */
  pointName(st: Station, i: number): string {
    const n = this.dockPoints(st)[i]?.name ?? '';
    return n.replace(/^([a-z]+)(\d*)$/, (_, w: string, d: string) => (d ? `${w} ${d}` : w)).toUpperCase();
  }

  /** See dockPose. */
  private pointPose(s: Ship, st: Station, i: number, out: DockPose): void {
    dockPose(this.stacks, st.inst, this.dockPoints(st)[i], s, out, st.parts);
  }

  /** Scratch for where a boarding ship sits (boardTarget). */
  private dockT = { x: 0, y: 0, z: 0, h: 0 };
  /** Visiting ships: seconds to the next patrol or raider putting in, and the visits' own dice. */
  private visitClock = 8;
  private visitSeed = 0x2545f491;
  private readonly poseT: DockPose = { x: 0, y: 0, z: 0, h: 0, cx: 0, cy: 0, cz: 0, ax: 0, ay: 0, gx: 0, gy: 0, ex: 0, ey: 0, eh: 0, bx: 0, by: 0, fly: 0 };

  /** How long the run from where she is to the gate takes (phase 1). */
  private approachTime(s: Ship, d: DockSeq): number {
    const P = this.poseT;
    this.pointPose(s, d.st!, d.pt, P);
    const dist = Math.hypot(P.gx - s.x, P.gy - s.y);
    return d.mode === 'berth' ? clamp(dist / 110, 1.5, 5) : clamp(dist / 150, 0.8, 3);
  }

  /** Height map of a model's top surface (max z per x,y column, texels from the pivot). */
  private topMap(m: StackModel): { x0: number; y0: number; w: number; h: number; top: Float32Array } {
    let t = this.tops.get(m);
    if (t) return t;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < m.count; i++) {
      x0 = Math.min(x0, Math.floor(m.vx[i])); x1 = Math.max(x1, Math.ceil(m.vx[i]));
      y0 = Math.min(y0, Math.floor(m.vy[i])); y1 = Math.max(y1, Math.ceil(m.vy[i]));
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const top = new Float32Array(w * h).fill(-Infinity);
    for (let i = 0; i < m.count; i++) {
      const k = (Math.round(m.vy[i]) - y0) * w + (Math.round(m.vx[i]) - x0);
      if (m.vz[i] > top[k]) top[k] = m.vz[i];
    }
    t = { x0, y0, w, h, top };
    this.tops.set(m, t);
    return t;
  }

  /**
   * A pad for a model with no points drawn: the highest flat deck on its top with room for `reach`
   * texels either way, leaning toward the bearing (lx, ly) (model texels).
   */
  private findPad(st: Station, reach: number, lx: number, ly: number): [number, number, number] {
    const T = this.topMap(st.inst.model);
    const at = (x: number, y: number) => {
      const ix = Math.round(x) - T.x0, iy = Math.round(y) - T.y0;
      return ix < 0 || iy < 0 || ix >= T.w || iy >= T.h ? -Infinity : T.top[iy * T.w + ix];
    };
    const R = Math.max(T.w, T.h) / 2;
    let best: [number, number, number] | null = null, bestScore = -Infinity;
    for (let y = T.y0 + reach; y <= T.y0 + T.h - 1 - reach; y += 2)
      for (let x = T.x0 + reach; x <= T.x0 + T.w - 1 - reach; x += 2) {
        const zc = at(x, y);
        if (zc === -Infinity) continue;
        // The ship rests on the highest thing under it; how far the rest falls away is how rough the spot is.
        let hi = zc, lo = zc, gaps = 0;
        for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
          const q = at(x + ox * reach, y + oy * reach);
          if (q === -Infinity) { gaps++; continue; }
          if (q > hi) hi = q;
          if (q < lo) lo = q;
        }
        if (gaps > 3) continue;
        // Height first (a short drop from the flight plane), level decks over broken ones, then the bearing.
        const score = hi - (hi - lo) * 1.4 - gaps * 4 + ((x * lx + y * ly) / R) * 5;
        if (score > bestScore) { bestScore = score; best = [x, y, hi]; }
      }
    if (best) return best;
    // Nothing level enough (a spire, a dish): set down on its highest point.
    let top = -Infinity, tx = 0, ty = 0;
    for (let i = 0; i < T.top.length; i++) if (T.top[i] > top) { top = T.top[i]; tx = T.x0 + (i % T.w); ty = T.y0 + Math.floor(i / T.w); }
    return [tx, ty, top === -Infinity ? 0 : top];
  }

  /** How far out along the bearing (lx, ly) a model's rim is (texels): where a fallback berth's collar goes. */
  private findBerth(st: Station, lx: number, ly: number): number {
    const T = this.topMap(st.inst.model);
    let r = Math.max(T.w, T.h) / 2 + 2;
    for (; r > 4; r -= 1) {
      const ix = Math.round(lx * r) - T.x0, iy = Math.round(ly * r) - T.y0;
      if (ix >= 0 && iy >= 0 && ix < T.w && iy < T.h && T.top[iy * T.w + ix] !== -Infinity) break;
    }
    return r + 2;
  }

  /**
   * Fly one step of a docking (a pilot's or a visiting ship's) at point d.pt of d.st; true once the
   * phase has run its course. The path is held in the station's frame, so it turns with the station:
   * 1 in to the gate at flight height, lining up on the approach; 2 down the line to the point,
   * slowing all the way and turning to the point's facing at the end; 3 clamps; -1 up and out along
   * the way out to its gate; -2 away under her own power.
   */
  private flyDock(p: Ship, d: DockSeq, dt: number): boolean {
    const st = d.st!, P = this.poseT;
    const point = this.dockPoints(st)[d.pt];
    dockPose(this.stacks, st.inst, point, p, P, st.parts);
    p.vx = p.vy = 0;
    p.angVel = 0;
    if (point.cap) p.inst.roll = p.inst.pitch = p.mRoll = p.mPitch = 0;
    d.t = this.mirror ? Math.min(d.dur, d.t + dt) : d.t + dt;
    const k = Math.min(1, d.t / d.dur), e = smooth(k), appH = Math.atan2(P.ax, P.ay);
    if (d.phase === 1) {
      // To the gate, carrying the speed she came with as the autopilot takes over: nose toward the
      // gate, then round onto the line in.
      // A tall hull can reach below the flight plane. Climb before crossing the station and
      // descend over the outer gate, with the nose already lined up.
      const leg = P.fly > 0 ? clamp((k - 0.2) / 0.6, 0, 1) : k;
      const travel = smooth(leg);
      const carry = Math.min(d.t, 0.8) * (1 - travel) * (P.fly > 0 ? Math.sin(Math.PI * leg) : 1);
      p.x = d.fromX + d.vx * carry + (P.gx - d.fromX) * travel;
      p.y = d.fromY + d.vy * carry + (P.gy - d.fromY) * travel;
      const far = Math.hypot(P.gx - d.fromX, P.gy - d.fromY) > 40;
      const toward = far ? Math.atan2(P.gx - d.fromX, P.gy - d.fromY) : appH;
      const turn = P.fly > 0 ? clamp(k / 0.8, 0, 1) : k;
      p.heading = lerpAngle(lerpAngle(d.fromH, toward, Math.min(1, smooth(turn) * 2.5)), appH, smooth(clamp((turn - 0.5) / 0.5, 0, 1)));
      p.z = P.fly * smooth(clamp(Math.min(k, 1 - k) / 0.2, 0, 1));
    } else if (point.cap && (d.phase === 2 || d.phase === -1)) {
      berthGlide(P, k, d.phase === -1, this.dockT);
      p.x = this.dockT.x; p.y = this.dockT.y; p.z = this.dockT.z; p.heading = this.dockT.h;
    } else if (d.phase === 2) {
      // Down the line, slowing to a stop on the point; she swings to its facing over the last half.
      const g = 1 - (1 - k) * (1 - k);
      p.x = P.gx + (P.x - P.gx) * g;
      p.y = P.gy + (P.y - P.gy) * g;
      p.z = P.z * g;
      p.heading = lerpAngle(appH, P.h, smooth(clamp((k - 0.45) / 0.55, 0, 1)));
    } else if (d.phase === 3) {
      // Hold the ship in place for the clamps.
      p.x = P.x; p.y = P.y; p.z = P.z; p.heading = P.h;
    } else if (d.phase === -1) {
      // Lift off: up off the point first, then gathering way out along the line to the gate.
      const g = k * k;
      p.x = P.x + (P.ex - P.x) * g;
      p.y = P.y + (P.ey - P.y) * g;
      p.z = P.z * (1 - e);
      p.heading = lerpAngle(P.h, P.eh, e);
    } else if (d.phase === -2) {
      // Away from the gate under her own power.
      const run = Math.max(120, p.half + 100);
      p.x = d.fromX + Math.sin(d.fromH) * run * e;
      p.y = d.fromY + Math.cos(d.fromH) * run * e;
      p.z = 0;
      p.heading = d.fromH;
      p.throttle = 0.8;
    }
    p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = p.heading;
    return k >= 1;
  }

  /**
   * The host moves a finished phase on (flyDock said it ran its course): 'in' once the clamps are on,
   * 'clear' once she is away; null otherwise.
   */
  private nextDockPhase(p: Ship, d: DockSeq): 'in' | 'clear' | null {
    const P = this.poseT;
    if (d.phase === 1) {
      // The run down the line takes as long as its length asks for.
      this.pointPose(p, d.st!, d.pt, P);
      const len = d.mode === 'berth'
        ? Math.hypot(P.bx - P.gx, P.by - P.gy, P.z) + Math.hypot(P.x - P.bx, P.y - P.by)
        : Math.hypot(P.x - P.gx, P.y - P.gy, P.z);
      d.phase = 2; d.t = 0;
      d.dur = d.mode === 'berth' ? clamp(len / 75, 2.5, 5.5) : clamp(len / 70, 1.6, 3.4);
    } else if (d.phase === 2) {
      d.phase = 3; d.t = 0; d.dur = 0.9;
    } else if (d.phase === 3) {
      return 'in';
    } else if (d.phase === -1) {
      d.phase = -2; d.t = 0; d.dur = 1.5;
      d.fromX = p.x; d.fromY = p.y; d.fromH = p.heading;
      p.z = 0;
    } else if (d.phase === -2) {
      p.vx = Math.sin(p.heading) * 40;
      p.vy = Math.cos(p.heading) * 40;
      return 'clear';
    }
    return null;
  }

  /** Start the lift-off from a docking point (pilot or visitor). */
  private liftOff(d: DockSeq): void {
    d.phase = -1;
    d.t = 0;
    d.dur = d.mode === 'berth' ? 2.6 : 1.8;
  }

  /** Fly the docking / landing / lift-off sequence, and hold the ship in place while docked. */
  private updateDock(pilot: Pilot, dt: number): void {
    const d = pilot.dockSeq, p = pilot.ship, st = d.st;
    if (!st || (d.phase === 0 && !pilot.docked)) return;
    if (st.planet) { this.updateLanding(pilot, dt, st); return; }
    if (d.pt < 0 || d.pt >= this.dockPoints(st).length) {
      // (No point of her own, somehow: the free one that fits, else the first.)
      const i = this.mirror ? -1 : this.pickPoint(st, p);
      d.pt = Math.max(0, i);
      if (i >= 0) st.taken[i] = pilot;
    }
    if (pilot.docked) {
      // Docked: on the pad or in the berth, turning with the station.
      const P = this.poseT;
      this.pointPose(p, st, d.pt, P);
      p.x = P.x; p.y = P.y; p.z = P.z; p.heading = P.h;
      p.vx = p.vy = 0;
      p.angVel = 0;
      if (d.mode === 'berth') p.inst.roll = p.inst.pitch = p.mRoll = p.mPitch = 0;
      p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = p.heading;
      return;
    }
    if (!this.flyDock(p, d, dt) || this.mirror) return;
    const clampLine = this.onGrid(2);
    if (d.phase === 3 && clampLine < 0 && d.t - d.dur < EIGHTH) return;
    const next = this.nextDockPhase(p, d);
    if (next === 'in') {
      d.phase = 0;
      this.dock(pilot, st, this.lineTime(clampLine, 2));
      pilot.dockedEvent = st;
    } else if (next === 'clear') {
      d.phase = 0;
      d.st = null;
    }
  }

  // ------------------------------------------------------------------------------------------
  // Holding and visiting ships

  /**
   * Pilots holding off a full station: the longest held gets the next point that fits. The hold lapses
   * if she flies off, docks somewhere, is lost, or the sector changes.
   */
  private updateHolds(): void {
    let list: Pilot[] | null = null;
    for (const q of this.pilots) {
      const st = q.dockHold;
      if (!st) continue;
      // (Nor does a port that has come to count her hostile take her in from its queue.)
      if (!q.ship.alive || q.docked || q.dockSeq.phase !== 0 || q.boarding || q.crewOf || !this.stations.includes(st)
        || Math.hypot(st.x - q.ship.x, st.y - q.ship.y) > st.dockRange + 900 || q.standing[st.def.race] <= -50) { q.dockHold = null; continue; }
      (list ??= []).push(q);
    }
    if (!list) return;
    list.sort((a, b) => a.holdSince - b.holdSince || a.id - b.id);
    for (const q of list) {
      const st = q.dockHold!;
      if (this.pickPoint(st, q.ship) >= 0) this.beginDock(q, st);
      else this.makeRoom(st, q.ship.takesBerth);
    }
  }

  /** The visits' own dice: seeded, and apart from the world's so they shift nothing else. */
  private vrnd(): number {
    this.visitSeed = (Math.imul(this.visitSeed, 1664525) + 1013904223) >>> 0;
    return this.visitSeed / 4294967296;
  }

  /** Whether a station is the kind a ship of this role puts in at. */
  private visits(role: number, st: Station): boolean {
    return !st.planet && !st.hidden && (VISIT_PORTS[role]?.includes(st.def.type) ?? false);
  }

  /** Spare pads or berths after allowing for pilots who can land here, including those already in port. */
  private sparePoints(st: Station, cap: boolean, leaving = false): number {
    let free = 0;
    const pts = this.dockPoints(st);
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].cap !== cap) continue;
      const holder = this.pointHolder(st, i);
      if (!holder || (leaving && holder instanceof Ship && holder.visit!.phase < 0)) free++;
    }
    for (const q of this.pilots) {
      if (q.ship.takesBerth !== cap || !(q.dockHold === st || (st.lawful && q.standing[st.def.race] > -50))) continue;
      const d = q.dockSeq;
      if (d.st !== st || pts[d.pt]?.cap !== cap || this.pointHolder(st, d.pt) !== q) free--;
    }
    return free;
  }

  /** New pilots or a change of hull or standing can leave too few points. Longest stay leaves first. */
  private makeRoom(st: Station, cap: boolean): void {
    let short = -this.sparePoints(st, cap, true);
    if (short <= 0) return;
    const guests = st.taken.filter((s): s is Ship => s instanceof Ship && s.alive && s.visit?.st === st
      && s.visit.phase === 4 && s.takesBerth === cap);
    guests.sort((a, b) => b.visit!.t - a.visit!.t);
    for (const s of guests) {
      this.liftOff(s.visit!);
      if (--short === 0) break;
    }
  }

  /** Start with the traffic already in this sector. Give each port a turn before filling more points. */
  private stockPorts(): void {
    const merchants = this.ships.filter((s) => s.role === ROLE_MERCHANT);
    let traders = merchants.length;
    for (let round = 0; round < 3; round++) for (const st of this.stations) {
      const role = [ROLE_MERCHANT, ROLE_PATROL, ROLE_PIRATE].find((r) => this.visits(r, st));
      if (role === undefined) continue;
      if (role === ROLE_PATROL && round >= (st.def.type === ST_MILITARY ? 2 : 1)) continue;
      if (role === ROLE_PIRATE && round >= 2) continue;
      let cls: number;
      if (role === ROLE_MERCHANT) {
        if ((!merchants.length && traders >= this.merchantLimit) || this.sparePoints(st, false) <= 0) continue;
        cls = this.vrnd() < 0.5 ? C_TRANSPORT : C_FREIGHTER;
      } else {
        const light = this.sparePoints(st, false) > 0, heavy = this.sparePoints(st, true) > 0;
        if (!light && !heavy) continue;
        cls = heavy && (!light || (round === 0 && st.def.type === ST_MILITARY)) ? C_DESTROYER : C_FRIGATE;
      }
      const existing = role === ROLE_MERCHANT ? merchants.pop() : null;
      const s = existing ?? this.makeShip(st.def.race, cls, role);
      if (!existing) {
        if (role === ROLE_MERCHANT) traders++;
        this.ships.push(s);
        const group = role === ROLE_PATROL ? 'military' : role === ROLE_PIRATE ? 'pirate' : 'civilian';
        s.label += ` (${factionName(s.race, group).toUpperCase()})`;
        s.home = st;
        s.orbit = this.vrnd() < 0.5 ? -1 : 1;
        s.x = st.x; s.y = st.y;
      }
      this.startVisit(s, st, true);
    }
  }

  private startVisit(s: Ship, st: Station, inPort = false): boolean {
    if (!this.visits(s.role, st) || s.visit) return false;
    const pts = this.dockPoints(st);
    if (this.sparePoints(st, s.takesBerth) <= 0) return false;
    const i = this.pickPoint(st, s);
    if (i < 0) return false;
    const d: DockSeq = {
      phase: 1, t: 0, dur: 1, st, pad: [0, 0, 0], pt: i, fromX: s.x, fromY: s.y, fromH: s.heading, vx: s.vx, vy: s.vy,
      course: 0, mode: pts[i].cap ? 'berth' : 'pad',
    };
    s.visit = d;
    st.taken[i] = s;
    s.visitStay = 45 + this.vrnd() * 75;
    if (inPort) {
      d.phase = 4;
      d.t = this.vrnd() * s.visitStay;
      this.restAtPoint(s, st, i);
    } else d.dur = this.approachTime(s, d);
    s.target = null;
    s.boosting = false;
    return true;
  }

  /** Now and then a patrol puts in at its outpost, or an idle raider at the den (merchants: as they make port, think()). */
  private updateVisitClock(dt: number): void {
    this.visitClock -= dt;
    if (this.visitClock > 0) return;
    this.visitClock = 6 + this.vrnd() * 6;
    for (const st of this.stations) if (st.taken.some((s) => s instanceof Ship)) {
      this.makeRoom(st, false);
      this.makeRoom(st, true);
    }
    const den = this.sector.denIndex >= 0 ? this.stations[this.sector.denIndex] : null;
    const pick: [Ship, Station][] = [];
    for (const s of this.ships) {
      if (!s.alive || s.pilot || s.visit || s.target || s.fleeFrom || s.captured || s.mother || s.titan || s.job || s.tag || s.escortOf || s.provoked > 0) continue;
      const st = s.role === ROLE_MERCHANT ? s.dest : s.role === ROLE_PATROL ? s.home : s.role === ROLE_PIRATE && !s.stalk ? den : null;
      if (st && this.visits(s.role, st) && Math.hypot(st.x - s.x, st.y - s.y) < st.dockRange + 1500
        && this.sparePoints(st, s.takesBerth) > 0) pick.push([s, st]);
    }
    if (pick.length) {
      const [s, st] = pick[Math.floor(this.vrnd() * pick.length)];
      this.startVisit(s, st);
    }
  }

  private restAtPoint(s: Ship, st: Station, i: number): void {
    const P = this.poseT;
    this.pointPose(s, st, i, P);
    s.inst.x = s.x = P.x; s.inst.y = s.y = P.y; s.inst.z = s.z = P.z; s.inst.yaw = s.heading = P.h;
    s.vx = s.vy = 0;
    if (this.dockPoints(st)[i].cap) s.inst.roll = s.inst.pitch = s.mRoll = s.mPitch = 0;
  }

  /** Visiting ships: in, a while in port, and out; then back to what they were doing. */
  private updateVisits(dt: number): void {
    for (const s of this.ships) {
      const d = s.visit;
      if (!d) continue;
      const st = d.st;
      if (!s.alive || !st || !this.stations.includes(st)) { s.visit = null; continue; }
      if (d.phase === 4) {
        // In port: she sits there turning with the station until her stay is up (or someone shoots at her).
        d.t += dt;
        this.restAtPoint(s, st, d.pt);
        if (d.t >= s.visitStay || s.provoked > 0) this.liftOff(d);
        continue;
      }
      if (!this.flyDock(s, d, dt)) continue;
      const next = this.nextDockPhase(s, d);
      if (next === 'in') { d.phase = 4; d.t = 0; }
      else if (next === 'clear') {
        s.visit = null;
        s.aiTimer = 0;
        // A merchant goes on to another port.
        if (s.role === ROLE_MERCHANT) {
          let others = this.stations.filter((o) => o !== st && this.visits(s.role, o));
          if (!others.length) others = this.lawfulStations().filter((o) => o !== st);
          if (others.length) s.dest = others[Math.floor(this.vrnd() * others.length)];
        }
      }
    }
  }

  // ------------------------------------------------------------------------------------------
  // Boarding
  // ------------------------------------------------------------------------------------------

  /** A hostile warship (frigate and up) with her shields down and her bridge still fighting. */
  boardable(pilot: Pilot, s: Ship): boolean {
    // (The story's capital ships need the boarding clamp.)
    if ((s.tag === 'boss' || s.tag === 'flagship') && !this.keyHeld('clamp')) return false;
    if (s.derelict) return s.alive;
    // (A bug has no airlock and no bridge.)
    if (s.fauna) return false;
    // In a session a ship a friend is aboard can always be boarded to join them, whoever she is angry
    // with (anger is per pilot) and even once she has struck her colours: their way in is still open.
    // Not once her reactor is breached, though: then everyone aboard is running for the airlock.
    if (s.overloadT < 0 && this.friendAboard(pilot, s)) return true;
    return s.alive && !s.pilot && s.cls >= C_FRIGATE && !s.captured && s.shield <= 0 && s.overloadT < 0 && this.hostile(pilot.ship, s);
  }

  /**
   * Near the Ashgrave without a way aboard yet: what boarding her still needs, for the prompt line (null when
   * she is far, or boardable now). Her shields must be down (the Bellows' window, or shot down), Razz within
   * 90 of her hull, and moving with her (under 90 apart).
   */
  boardHint(pilot: Pilot): string | null {
    const p = pilot.ship;
    if (!p.alive || pilot.boardPrompt || pilot.docked) return null;
    const s = this.ships.find((q) => q.alive && q.tag === 'boss' && !q.captured);
    if (!s) return null;
    const gap = this.hullDist(s, p.x, p.y);
    if (gap > 1200) return null;
    const need: string[] = [];
    if (s.shield > 0) need.push(`HER SHIELDS DOWN (${Math.round((100 * s.shield) / Math.max(1, s.shieldMax))}% LEFT)`);
    else if (this.bellowsT > 0 && this.bellowsShip === s) need.push(`SHIELDS OUT ${Math.ceil(this.bellowsT)}S`);
    if (gap >= p.half + 90) need.push(`CLOSE IN (${Math.round(gap)})`);
    const rel = Math.hypot(p.vx - s.vx, p.vy - s.vy);
    if (rel >= 90) need.push(`MATCH HER SPEED (${Math.round(rel)}/90)`);
    return need.length ? `TO BOARD ${bossName(s)}: ${need.join(', ')}` : null;
  }

  /** Another pilot of the session is aboard this ship now (their boarding tube is latched to her). */
  friendAboard(pilot: Pilot, s: Ship): boolean {
    return this.multiplayer && s.alive && this.pilots.some((o) => o !== pilot && o.boardSeq.ship === s && o.boardSeq.phase === 3);
  }

  /**
   * Start an evasive maneuver (see maneuvers.ts) if the hull, the boost meter and the moment allow:
   * light hulls only, not while docking, jumping, warping or boarding. Returns whether it started.
   */
  startManeuver(pilot: Pilot, kind: ManeuverKind, dir: number): boolean {
    const p = pilot.ship;
    if (!p.alive || pilot.berthed || pilot.docked || this.jumping(pilot) || pilot.warp.phase > 0 || pilot.dockSeq.phase > 0 || pilot.boardSeq.phase !== 0 || pilot.boarding) return false;
    if (pilot.maneuver || pilot.maneuverCool > 0) return false;
    const note = (text: string): void => {
      if (this.time - pilot.maneuverSaid > 3) { pilot.maneuverSaid = this.time; this.tell(pilot, text, C.orange); }
    };
    if (p.cls >= C_FRIGATE) {
      if (!pilot.toldHeavy) { pilot.toldHeavy = true; note('TOO HEAVY FOR STUNTS - WARSHIPS DO NOT ROLL'); }
      this.tutorial?.tooHeavy(pilot);
      return false;
    }
    if (kind === 'jink' && pilot.flareCool > 0) { note(`FLARES RELOADING (${Math.ceil(pilot.flareCool)} S)`); return false; }
    const cost = MANEUVER_COST[kind];
    if (!pilot.debugInfinite && p.boost < cost) { note('NOT ENOUGH BOOST FOR THAT'); return false; }
    if (!pilot.debugInfinite) p.boost -= cost;
    // Heavier light hulls are slower and push less hard.
    const heavy = [1, 1.1, 1.25, 1.6][p.cls] ?? 1.6;
    if (kind === 'flip') dir = p.angVel < -0.05 ? -1 : 1;
    const dur = MANEUVER_DUR[kind] * heavy;
    // Keep the dodge immediate. Snap its lighting accent forward to the next sixteenth.
    const cue = kind === 'flip' ? dur * 0.47 : kind === 'roll' ? dur * 0.25 : 0;
    const line = Math.ceil((this.beatNow + cue * BEAT_HZ) * 4);
    const accent = (line / 4 - this.beatNow) / BEAT_HZ;
    pilot.maneuver = { kind, t: 0, dur, accent, dir, h0: p.heading, v0x: p.vx, v0y: p.vy };
    const fx = Math.sin(p.heading), fy = Math.cos(p.heading), rx = Math.cos(p.heading), ry = -Math.sin(p.heading);
    if (kind === 'roll') { p.vx += rx * dir * (340 / Math.sqrt(heavy)); p.vy += ry * dir * (340 / Math.sqrt(heavy)); }
    if (kind === 'kick') { p.vx -= fx * (270 / Math.sqrt(heavy)); p.vy -= fy * (270 / Math.sqrt(heavy)); }
    if (kind === 'jink') {
      pilot.flareCool = 4.5;
      this.dropFlares(p);
    }
    this.hear(pilot, 'boost', { at: this.lineTime(line, 4) });
    this.tell(pilot, MANEUVER_NAME[kind], hex(0x9ad8ff));
    return true;
  }

  /** The renderer shows the flares on every peer; only the host decides which seekers lose track. */
  private dropFlares(p: Ship): void {
    if (this.mirror) return;
    let fooled = 0;
    for (const b of this.bolts) if (b.missile && b.target === p && this.rnd() < 0.8) { b.target = null; fooled++; }
    if (fooled && p.pilot) this.tell(p.pilot, `${fooled} MISSILE${fooled > 1 ? 'S' : ''} DECOYED`, C.cyan);
    // (Leech spores still on their way are seekers too.)
    this.specials.shake(p);
  }

  /** A prize a pilot can take the helm of: captured, still whole, her reactor not counting down. */
  commandable(s: Ship, pilot?: Pilot): boolean {
    if (pilot && this.multiplayer && !s.prizeCrew.includes(pilot.id)) return false;
    if (s.fauna) return false;
    // (Not a titan: a save keeps a hull by her class, and could not keep her size or her battery.)
    return s.alive && !s.pilot && s.captured && !s.derelict && !s.titan && s.overloadT < 0 && !s.raid;
  }

  /** A living boarder who was there when the prize struck her colours. */
  canTakeCommandAboard(pilot: Pilot, s: Ship): boolean {
    const b = pilot.boarding;
    if (!b || pilot.boardSeq.ship !== s || pilot.boardSeq.phase !== 3 || this.tutorial ||
        !pilot.ship.alive || !s.alive || s.pilot || s.derelict || s.titan ||
        s.overloadT >= 0 || b.result.overload || !b.result.captured) return false;
    const av = b.avatar(this.multiplayer ? pilot.id : 0);
    return !!av && !av.dead && !av.out && (!this.multiplayer || s.prizeCrew.includes(pilot.id));
  }

  /**
   * Take the helm of a captured ship. The prize crew patches her systems and restarts her shields;
   * her hull stays as the fight left it, her battery as she carried it. The pilot's own ship is towed
   * off and sold at trade-in, her guns going into the armory where there is room, and whatever cargo
   * the prize's hold cannot take is sold at what it cost.
   */
  takeCommand(pilot: Pilot, s: Ship, confirmed = false): void {
    const p = pilot.ship;
    if (!confirmed || !p.alive) return;
    const aboard = this.canTakeCommandAboard(pilot, s);
    if (!aboard && (pilot.berthed || !this.commandable(s, pilot))) return;
    // (A guest asks the host.)
    if (this.mirror) { this.ask?.('command', this.shipRef(s), 1); return; }
    if (aboard) {
      this.endBoarding(pilot);
      pilot.boardSeq.phase = 0;
      pilot.boardSeq.ship = null;
      const raid = s.raid;
      if (raid) {
        for (const q of this.pilots) {
          if (q.boarding === raid) this.endBoarding(q);
          else if (q.boardSeq.ship === s && q.boardSeq.phase > 0) {
            // Anyone still cutting in casts off with the rest of the party.
            q.boardSeq.phase = -1;
            q.boardSeq.t = 0;
            q.boardSeq.dur = 1.3;
          }
        }
        s.raid = null;
      }
    }
    const oldName = `${RACES[p.race].name} ${p.def.name}`, oldFuel = pilot.fuel;
    // (As hullSale: the hull at trade-in and its systems at half; the guns go to the armory while it has room.)
    let paid = Math.round(p.def.price * 0.6) + pilot.systemsResale();
    for (const h of pilot.hardpoints()) {
      if (!h.fit) continue;
      if (pilot.armory.length < ARMORY_MAX) pilot.armory.push(h.fit);
      else paid += resale(h.fit.weapon, h.fit.tier);
    }
    const battery = s.mounts.map((m) => (m.weapon >= 0 ? { weapon: m.weapon, tier: m.tier } : null));
    const hullFrac = s.hullMax > 0 ? s.hull / s.hullMax : 1;
    const { x, y, heading, vx, vy } = s;
    const name = s.label.replace(/ \(PRIZE\)$/, '');
    // Out of the world first: nothing should go on chasing or locking her.
    this.forget(s);
    // Aboard her.
    this.setPilotShip(pilot, s.race, s.cls);
    const n = pilot.ship;
    n.x = x; n.y = y; n.heading = heading; n.vx = vx; n.vy = vy;
    n.hull = Math.max(1, Math.round(n.hullMax * hullFrac));
    n.shield = 0;
    if (battery.length === n.mounts.length) battery.forEach((f, i) => this.setFit(pilot, i, f));
    pilot.fuel = Math.min(pilot.fuelMax, Math.max(oldFuel, Math.ceil(pilot.fuelMax / 2)));
    // A smaller hold: the overflow goes with the old hull, at what it cost.
    let over = pilot.cargoUsed() - n.def.cargo;
    for (let g = GOODS.length - 1; g >= 0 && over > 0; g--) {
      const k = Math.min(pilot.cargo[g], over);
      if (k <= 0) continue;
      paid += Math.round(pilot.paidFor(g) * k);
      pilot.cargoCost[g] -= pilot.paidFor(g) * k;
      pilot.cargo[g] -= k;
      over -= k;
    }
    pilot.credits += paid;
    this.hear(pilot, 'castOff');
    this.hear(pilot, 'credits');
    this.tell(pilot, `YOU HAVE THE HELM OF THE ${name}`, C.gold);
    this.tell(pilot, `YOUR ${oldName} IS TOWED OFF AND SOLD  +${paid} CR`, C.gold);
    this.autosaveSoon = 1;
  }

  // ---- the hive (docs/planet-plan.md 3.1-3.3) -------------------------------------------------

  /** Where this pilot's ship is set down at the hive's mouth (the party round the clearing, apart). */
  private hiveSpot(pilot: Pilot): [number, number] {
    const site = this.surface?.def.hive ?? { x: 0, y: 0 };
    const k = Math.max(0, this.pilots.indexOf(pilot)), a = k * 1.9 + 0.6;
    return [site.x + Math.sin(a) * HIVE_PARK_R * (k ? 1 : 0.4), site.y + Math.cos(a) * HIVE_PARK_R * (k ? 1 : 0.4)];
  }

  /** Land at the hive's mouth and go in on foot (Enter at the LAND AT THE HIVE prompt). */
  beginHive(pilot: Pilot): void {
    const p = pilot.ship, q = pilot.hiveSeq;
    if (!p.alive || !pilot.hivePrompt || q.phase !== 0) return;
    // (A guest asks the host.)
    if (this.mirror) { this.ask?.('hive'); return; }
    // (Her gunners do not come down into a cave: they launch.)
    this.clearCrew(p, 'launch', `${pilot.name} IS LANDING AT THE HIVE - YOU ARE LAUNCHED`);
    q.phase = 1;
    q.t = 0;
    q.dur = 2.2;
    q.fromX = p.x;
    q.fromY = p.y;
    const [lx, ly] = this.hiveSpot(pilot);
    q.course = Math.hypot(lx - p.x, ly - p.y) > 20 ? Math.atan2(lx - p.x, ly - p.y) : p.heading;
    pilot.lock = pilot.lockOn = null;
    pilot.lockT = 0;
    pilot.hivePrompt = false;
    this.hear(pilot, 'reentry');
    this.tell(pilot, 'LANDING AT THE HIVE', C.orange);
  }

  /** Whether a hive world's relic is out of it: brought out this session, or (Corwin's recorder) held by the story. */
  relicTaken(planet: string): boolean {
    return this.hiveRelics.has(planet) || (planet === 'LUMEN SHARD' && this.story.flags.has('recorder'));
  }

  /** The hive interior's setup: the cave from the planet's seed, the brood mustered to difficulty, threat and party. */
  private hiveSetup(): BoardingSetup {
    const sd = this.surface!.def, party = this.multiplayer ? clamp(this.pilots.length, 1, 4) : 1;
    const sc = bugsScale(this.difficulty, this.sector.def.threat, party);
    return {
      race: 0, cls: 6, label: `THE HIVE UNDER ${sd.planet}`, seed: (Math.imul(sd.seed, 7919) + 4242) >>> 0, down: [], damage: 0, party,
      hive: { kind: sd.kind, item: this.relicTaken(sd.planet) ? undefined : relicOf(sd.planet), brood: true, count: Math.round(sc.count * 100) / 100, hp: Math.round(sc.hp * 100) / 100 },
    };
  }

  /** Down at the mouth: in on foot (in a session, into the one hive the party shares). */
  private enterHive(pilot: Pilot): void {
    const q = pilot.hiveSeq;
    q.phase = 2;
    q.t = 0;
    if (this.multiplayer) {
      const raid = (this.hiveRaid ??= new Boarding(this.hiveSetup(), { shared: true, doorBeat: this.doorBeat }));
      for (const o of this.pilots) if (o.boarding === raid) this.tell(o, `${pilot.name} IS IN THE HIVE WITH YOU`, C.cyan);
      pilot.boarding = raid;
      raid.join(pilot.id, pilot.name, pilot.color, pilot === this.local, pilot.gear);
    } else pilot.boarding = new Boarding({ ...this.hiveSetup(), gear: { ...pilot.gear } }, { doorBeat: this.doorBeat });
    if (pilot.debugGod || pilot.debugInfinite) pilot.boarding.debugSuit(pilot.id, pilot.debugGod, pilot.debugInfinite);
  }

  /**
   * The hive landing as it stands: 1 the flare down to the clearing (the boarding's dive, short), 2 parked
   * there while the pilot is inside (untargetable: Pilot.berthed), -1 the lift back up to the flight plane.
   * A mirror flies its own copy from the phase the host sends.
   */
  private updateHiveSeq(pilot: Pilot, dt: number): void {
    const q = pilot.hiveSeq, p = pilot.ship;
    if (q.phase === 0) return;
    if (!this.surface?.def.hive) { q.phase = 0; return; }
    const [lx, ly] = this.hiveSpot(pilot), lz = this.surface.groundZ(lx, ly);
    p.vx = p.vy = 0;
    p.angVel = 0;
    q.t = this.mirror ? Math.min(q.dur || 1, q.t + dt) : q.t + dt;
    const k = Math.min(1, q.t / (q.dur || 1)), e = k * k * (3 - 2 * k);
    let pitch = 0, size = LAND_SIZE;
    if (q.phase === 1) {
      this.flyDive(p, q.fromX, q.fromY, lx, ly, lz, q.course, k, false, LAND_SIZE);
      pitch = this.dive.pitch;
      size = this.dive.size;
      if (k >= 1 && !this.mirror) this.enterHive(pilot);
    } else if (q.phase === 2) {
      p.x = lx; p.y = ly; p.z = lz;
      p.heading = q.course;
    } else {
      // Lift-off: nose high, out along the way she came in, up to the flight plane.
      p.x = lx + Math.sin(q.course) * 260 * e;
      p.y = ly + Math.cos(q.course) * 260 * e;
      p.z = lz * (1 - e);
      p.heading = q.course;
      pitch = 0.85 * Math.sin(Math.PI * Math.pow(k, 0.8));
      size = LAND_SIZE + (1 - LAND_SIZE) * (1 - (1 - k) * (1 - k));
      p.throttle = 1.2;
      if (k >= 1 && !this.mirror) {
        q.phase = 0;
        p.z = 0;
        p.vx = Math.sin(p.heading) * 60;
        p.vy = Math.cos(p.heading) * 60;
        size = 1;
      }
    }
    p.inst.scale = p.scale * size;
    p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = p.heading;
    p.inst.pitch = pitch;
    p.inst.roll = 0;
  }

  /**
   * Out of the hive (3.3): by the mouth with what was found (the bounties and cocoons' credits, the clutches'
   * XENO RESIN, and the relic, worth RELIC_PAY), then the lift-off. Dying in it is a retry (the user's decision
   * 6): nothing found is kept and the relic stays in its resin; in single player Razz wakes in orbit (the climb),
   * in a session the pilot comes to in their ship at the mouth (the party shares one sky and cannot split).
   */
  private endHive(pilot: Pilot): void {
    const b = pilot.boarding, q = pilot.hiveSeq, p = pilot.ship, planet = this.surface?.def.planet ?? '';
    pilot.boarding = null;
    if (!b) { q.phase = 0; return; }
    const shared = this.hiveRaid === b;
    const av = shared ? b.avatar(pilot.id) : null;
    if (shared) b.remove(pilot.id);
    const r: Tally = av ? av.tally : shared ? { kills: 0, loot: 0, item: false, cargo: [] } : b.result;
    const died = shared ? av !== null && (av.dead || av.out === 'died') : b.result.died;
    const was = shared ? av : b.avatar(0);
    if (was) pilot.gear.charge = Math.max(0, Math.min(was.cap, was.charge));
    q.t = 0;
    q.dur = 2.4;
    if (died) {
      this.tell(pilot, 'DRAGGED OUT OF THE HIVE - WHAT YOU FOUND IS LOST', C.red);
      if (!this.multiplayer) {
        q.phase = 0;
        p.z = 0;
        p.inst.scale = p.scale;
        this.startClimb();
        this.tell(pilot, 'YOU WAKE IN ORBIT - THE HIVE IS STILL THERE TO TRY AGAIN', C.cyan);
      } else {
        q.phase = -1;
        this.tell(pilot, 'YOU COME TO IN YOUR SHIP AT THE MOUTH', C.cyan);
      }
      return;
    }
    if (r.loot > 0) {
      pilot.credits += r.loot;
      this.tell(pilot, `${r.loot} CR IN BOUNTIES AND LOOT FROM THE HIVE`, C.gold);
    }
    let left = 0;
    for (const [good, qty] of r.cargo) {
      const n = Math.max(0, Math.min(qty, p.def.cargo - pilot.cargoUsed()));
      pilot.cargo[good] += n;
      left += qty - n;
      if (n > 0) this.tell(pilot, `BROUGHT OUT ${n} ${GOODS[good]}`, C.gold);
    }
    if (left > 0) this.tell(pilot, `HOLD FULL - ${left} UNITS LEFT BEHIND`, C.orange);
    if (r.item && planet && !this.relicTaken(planet)) {
      this.hiveRelics.add(planet);
      pilot.credits += RELIC_PAY;
      this.tell(pilot, `${relicOf(planet)} IS ABOARD - ${RELIC_PAY} CR FROM THE SURVEY OFFICE`, C.gold);
      // (The story follows the host, whoever carried it out: docs/planet-plan.md 5.1. In a session it is off.)
      if (planet === 'LUMEN SHARD') this.story.onEvent('uncovered');
      this.onHiveRelic?.(this.host, planet);
    }
    q.phase = -1;
    this.hear(pilot, 'launch');
  }

  /** Come alongside a warship whose shields are down and cut a way in. */
  beginBoard(pilot: Pilot, s: Ship, debug = false): void {
    const p = pilot.ship, q = pilot.boardSeq;
    if (pilot.berthed || !p.alive || !this.boardable(pilot, s)) return;
    if (!debug && this.tutorial && !this.tutorial.mayBoard(s)) { this.tell(pilot, 'SIMULATOR: NO BOARDING IN THIS EXERCISE', C.orange); return; }
    // (A guest asks the host.)
    if (this.mirror) { this.ask?.('board', this.shipRef(s)); return; }
    // One pilot's interior in single player; in a session friends board the same ship together and share hers.
    if (!this.multiplayer && this.pilots.some((o) => o !== pilot && o.boardSeq.ship === s)) {
      this.tell(pilot, `${s.label}: ANOTHER PARTY IS ALREADY ABOARD`, C.orange);
      return;
    }
    // (Her gunners do not ride a boarding: they launch.)
    this.clearCrew(p, 'launch', `${pilot.name} IS BOARDING - YOU ARE LAUNCHED`);
    q.ship = s;
    q.phase = 1;
    q.t = 0;
    q.fromX = p.x;
    q.fromY = p.y;
    q.fromH = p.heading;
    // Latch on to the flank the pilot is on, somewhere along her middle.
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    const dx = p.x - s.x, dy = p.y - s.y;
    q.along = clamp(dx * fx + dy * fy, -s.half * 0.55, s.half * 0.55);
    q.side = dx * fy - dy * fx >= 0 ? 1 : -1;
    this.boardTarget(pilot, this.dockT);
    q.dur = clamp(Math.hypot(this.dockT.x - p.x, this.dockT.y - p.y) / 120, 1.1, 3);
    pilot.lock = pilot.lockOn = null;
    pilot.lockT = 0;
    this.tell(pilot, `BOARDING ${s.label}`, C.orange);
  }

  /** Where the pilot's ship rides while latched on: against the target's flank, nose to her bow. */
  private boardTarget(pilot: Pilot, out: { x: number; y: number; z: number; h: number }): void {
    const q = pilot.boardSeq, s = q.ship!, p = pilot.ship;
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    const off = (s.rad + p.rad + 5) * q.side;
    out.x = s.x + fx * q.along + fy * off;
    out.y = s.y + fy * q.along - fx * off;
    out.z = s.z;
    out.h = s.heading;
  }

  /** Fly the boarding approach, hold on while the tube cuts in, and cast off afterwards. */
  private updateBoard(pilot: Pilot, dt: number): void {
    const q = pilot.boardSeq, s = q.ship, p = pilot.ship;
    if (q.phase === 0 || !s) return;
    if (!s.alive || !p.alive) {
      if (this.multiplayer && pilot.boarding) {
        // In a session space runs on while they are aboard. She blew up with them still in her: lost with her.
        if (!s.alive) { this.endBoarding(pilot, true); return; }
        // Their own ship was shot away from her flank: stranded aboard. They can finish, and leave by escape pod.
        if (!pilot.stranded) {
          pilot.stranded = true;
          this.tell(pilot, 'YOUR SHIP IS LOST - FINISH ABOARD, THEN TAKE THE ESCAPE POD AT THE AIRLOCK', C.red);
          for (const o of this.pilots) if (o !== pilot) this.tell(o, `${pilot.name} IS STRANDED ABOARD ${s.label}`, C.orange);
        }
        s.shield = 0;
        s.shieldDelay = Math.max(s.shieldDelay, 3);
        return;
      }
      // She blew up under the boarders (or took them with her).
      q.phase = 0;
      q.ship = null;
      return;
    }
    const tg = this.dockT;
    this.boardTarget(pilot, tg);
    // Her shields stay down while there are boarders on her hull.
    s.shield = 0;
    s.shieldDelay = Math.max(s.shieldDelay, 3);
    p.vx = s.vx;
    p.vy = s.vy;
    p.angVel = 0;
    q.t += dt;
    const k = Math.min(1, q.t / q.dur), e = k * k * (3 - 2 * k);
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    if (q.phase === 1) {
      p.x = q.fromX + (tg.x - q.fromX) * e;
      p.y = q.fromY + (tg.y - q.fromY) * e;
      p.heading = q.fromH + wrapAngle(tg.h - q.fromH) * e;
      if (k >= 1) { q.phase = 2; q.t = 0; q.dur = 1.2; this.hear(pilot, 'boardCut'); }
    } else if (q.phase === 2) {
      // Latched on: the cutting torch throws sparks where the boarding tube meets her hull.
      p.x = tg.x; p.y = tg.y; p.heading = tg.h;
      if (this.rnd() < dt * 40) {
        const reach = p.rad + 4;
        this.sparks(p.x - fy * q.side * reach, p.y + fx * q.side * reach, p.z, 3, SPARK);
      }
      if (k >= 1) {
        q.phase = 3;
        if (this.multiplayer) {
          // One interior for everyone who boards her: the first aboard makes it, the rest come in at the same airlock.
          const raid = (s.raid ??= new Boarding(this.boardingSetup(s), { shared: true, doorBeat: this.doorBeat }));
          for (const o of this.pilots) if (o.boarding === raid) this.tell(o, `${pilot.name} IS ABOARD WITH YOU`, C.cyan);
          pilot.boarding = raid;
          pilot.stranded = false;
          raid.join(pilot.id, pilot.name, pilot.color, pilot === this.local, pilot.gear);
        } else pilot.boarding = new Boarding({ ...this.boardingSetup(s), gear: { ...pilot.gear }, sim: !!this.tutorial }, { doorBeat: this.doorBeat });
        if (pilot.debugGod || pilot.debugInfinite) pilot.boarding.debugSuit(pilot.id, pilot.debugGod, pilot.debugInfinite);
      }
    } else if (q.phase === 3) {
      p.x = tg.x; p.y = tg.y; p.heading = tg.h;
    } else {
      // Cast off: drift clear of her flank.
      const out = (70 + p.rad) * e * q.side;
      p.x = tg.x + fy * out;
      p.y = tg.y - fx * out;
      p.heading = tg.h;
      if (k >= 1) {
        q.phase = 0;
        q.ship = null;
        p.vx = s.vx + fy * 30 * q.side;
        p.vy = s.vy - fx * 30 * q.side;
      }
    }
    p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = p.heading;
  }

  /** What the interior needs to know about the ship being boarded. */
  private boardingSetup(s: Ship): BoardingSetup {
    if (!s.derelict) {
      // In a session her crew musters to the party she sees: every friend's ship near her, or on its way aboard.
      const party = this.multiplayer ? clamp(this.pilots.filter((o) => o.boardSeq.ship === s || (o.ship.alive && Math.hypot(o.ship.x - s.x, o.ship.y - s.y) < 2500)).length, 1, 4) : 1;
      return { race: s.race, cls: s.cls, label: s.label, seed: s.inst.id * 7919 + this.sectorIndex * 131 + 17, down: [...s.down], damage: clamp(1 - s.hull / s.hullMax, 0, 1), party, massive: s.titan || undefined };
    }
    // A wreck is the same wreck every visit: its deck comes from where it lies, not from this session's ids.
    const [sec, k] = s.wreckKey.split(':').map(Number);
    const seed = 50000 + sec * 977 + k * 131;
    const all: ShipSystem[] = ['engines', 'shields', 'weapons', 'reactor', 'bridge'];
    return {
      race: s.race, cls: Math.max(C_FRIGATE, s.cls), label: s.label.replace('WRECK OF THE ', ''), seed, down: all, damage: 1,
      derelict: true,
      item: s.job && s.job.kind === 'salvage' && (s.job.stage ?? 0) === 0 ? 'BLACK BOX' : undefined,
      log: WRECK_LOGS[seed % WRECK_LOGS.length],
      stripped: this.wreckLoot.get(s.wreckKey) ?? 0,
      massive: s.massive || undefined,
    };
  }

  /**
   * In a session space does not stop for a boarding: every shared interior is stepped here, whoever
   * is aboard, and what the party does to the ship counts as it happens: a system wrecked, the
   * bridge taken (the prize money shared among those aboard), a breached reactor counting down
   * inside and out. Boarders who leave or die are taken off the deck; the last one closes it.
   */
  private updateRaids(dt: number): void {
    // The hive under this surface, whoever is in it: those who have come out (or fallen) are taken off it.
    const h = this.hiveRaid;
    if (h) {
      h.step(dt);
      for (const q of this.pilots) {
        if (q.boarding !== h) continue;
        const av = h.avatar(q.id);
        if (!av || av.out) this.endBoarding(q);
      }
      if (!h.avatars.length) this.hiveRaid = null;
    }
    for (const list of [this.ships, this.wrecks])
      for (const s of list) {
        const b = s.raid;
        if (!b) continue;
        if (!s.alive) { s.raid = null; continue; }
        b.step(dt);
        const aboard = this.pilots.filter((q) => q.boarding === b);
        const onFeet = aboard.filter((q) => { const av = b.avatar(q.id); return av !== null && !av.dead && !av.out; });
        for (const sys of b.result.destroyed) this.knockOut(s, sys, aboard);
        if (b.result.captured && !s.captured && !s.derelict) {
          const by = aboard.find((q) => q.id === b.capturedBy) ?? onFeet[0] ?? aboard[0];
          if (by) {
            this.capture(by, s, onFeet.includes(by) ? onFeet : [by, ...onFeet]);
            for (const q of this.pilots) if (!aboard.includes(q)) this.tell(q, `${by.name}'S PARTY HAS TAKEN ${s.label}`, C.gold);
          }
        }
        if (b.result.overload) {
          if (s.overloadT < 0) {
            s.saboteur = this.pilots.find((q) => q.id === b.reactorBy) ?? aboard[0] ?? null;
            for (const q of this.pilots) this.tell(q, aboard.includes(q) ? 'REACTOR CRITICAL - EVERYONE TO THE AIRLOCK' : `${s.label}: REACTOR BREACHED - STAND CLEAR OF HER`, C.red);
            s.overloadT = b.overTime + 2.5;
          }
          // Out in space she goes up a moment after the countdown aboard runs out.
          if (b.overTime > 0) s.overloadT = b.overTime + 2.5;
        }
        for (const q of aboard) {
          const av = b.avatar(q.id);
          if (!av || av.out) this.endBoarding(q);
        }
        if (!b.avatars.length) {
          s.raid = null;
          // Nobody left aboard: she has as long as she would in single player.
          if (s.overloadT >= 0) s.overloadT = Math.min(s.overloadT, 9);
        }
      }
  }

  /** A system of hers is wrecked for good: the boarders are told. */
  private knockOut(s: Ship, sys: ShipSystem, who: Pilot[]): void {
    if (s.down.includes(sys)) return;
    s.down.push(sys);
    if (sys === 'shields') { s.shieldMax = 0; s.shield = 0; }
    const what = sys === 'engines' ? 'ENGINES DEAD' : sys === 'shields' ? 'SHIELDS GONE FOR GOOD' : sys === 'weapons' ? 'GUNS SILENT' : sys === 'reactor' ? 'REACTOR BREACHED' : 'BRIDGE WRECKED';
    for (const q of who) this.tell(q, `${s.label}: ${what}`, C.orange);
  }

  /**
   * The raid is over for this pilot: apply what was done aboard, then cast off (or be lost with her).
   * In a session (a shared interior) it is this boarder's own kills, loot and cargo; what the party
   * did to the ship has been applied as it happened (updateRaids), and `lost` says she blew up with
   * them aboard. A boarder whose own ship was shot away outside leaves in an escape pod.
   */
  endBoarding(pilot: Pilot, lost = false): void {
    if (pilot.hiveSeq.phase === 2) { this.endHive(pilot); return; }
    const b = pilot.boarding, q = pilot.boardSeq, s = q.ship, p = pilot.ship;
    pilot.boarding = null;
    if (!b || !s) { q.phase = 0; q.ship = null; return; }
    if (this.tutorial) {
      // The training deck: nothing aboard counts (no loot, no prize, no wrecked systems), and nobody is
      // lost on it. Back out through the airlock, the lesson is done.
      this.tutorial.offDeck();
      q.phase = -1;
      q.t = 0;
      q.dur = 1.3;
      this.hear(pilot, 'castOff');
      return;
    }
    const shared = s.raid === b;
    const av = shared ? b.avatar(pilot.id) : null;
    if (shared) b.remove(pilot.id);
    const r: Tally = av ? av.tally : shared ? { kills: 0, loot: 0, item: false, cargo: [] } : b.result;
    const died = shared ? lost || (av !== null && (av.dead || av.out === 'died')) : b.result.died;
    // The battery comes back as spent as it is (a port tops it up).
    const was = shared ? av : b.avatar(0);
    if (was) pilot.gear.charge = Math.max(0, Math.min(was.cap, was.charge));
    if (r.loot > 0) {
      pilot.credits += r.loot;
      this.tell(pilot, `LOOTED ${r.loot} CR ABOARD`, C.gold);
    }
    // Trade goods found in cargo pods go into the hold, as far as it has room.
    let left = 0;
    for (const [good, qty] of r.cargo) {
      const n = Math.max(0, Math.min(qty, p.def.cargo - pilot.cargoUsed()));
      pilot.cargo[good] += n;
      left += qty - n;
      if (n > 0) this.tell(pilot, `BROUGHT BACK ${n} ${GOODS[good]}`, C.gold);
    }
    if (left > 0) this.tell(pilot, `HOLD FULL - ${left} UNITS LEFT BEHIND`, C.orange);
    if (s.derelict) {
      // Each visit that finds anything leaves her half as rich.
      if (r.loot > 0 || r.cargo.length > 0) this.wreckLoot.set(s.wreckKey, Math.min(1, (this.wreckLoot.get(s.wreckKey) ?? 0) + 0.5));
      if (r.item && s.job && s.job.kind === 'salvage') {
        s.job.stage = 1;
        const giver = this.stations[s.job.giver];
        this.tell(pilot, `BLACK BOX ABOARD - TAKE IT BACK TO ${giver ? giver.def.name : 'THE BAR'}`, C.gold);
        s.job = null;
      }
    }
    if (!shared) {
      for (const sys of b.result.destroyed) this.knockOut(s, sys, [pilot]);
      if (b.result.captured) this.capture(pilot, s);
      if (b.result.overload && s.overloadT < 0) {
        s.overloadT = 9;
        s.saboteur = pilot;
        this.tell(pilot, 'REACTOR CRITICAL - GET CLEAR OF HER', C.red);
      }
    }
    if (died) {
      // The pilot never made it back to the airlock.
      q.phase = 0;
      q.ship = null;
      pilot.stranded = false;
      // (Stranded, their ship was gone already: they wait out the same recovery.)
      if (p.alive) this.kill(p, s);
      else pilot.deadTimer = 3.5;
      this.tell(pilot, `LOST ABOARD ${s.label}`, C.red);
      return;
    }
    if (!p.alive) {
      // Stranded (a session): no ship at the airlock, so an escape pod takes them to where a lost ship would be recovered, at the usual price.
      q.phase = 0;
      q.ship = null;
      pilot.stranded = false;
      this.tell(pilot, `ESCAPE POD AWAY FROM ${s.label}`, C.cyan);
      this.respawnPilot(pilot, true);
      return;
    }
    q.phase = -1;
    q.t = 0;
    q.dur = 1.3;
    this.hear(pilot, 'castOff');
  }

  /** Her bridge is ours: she strikes her colours. Prize money, and one raider fewer. */
  private capture(pilot: Pilot, s: Ship, share: Pilot[] = [pilot]): void {
    if (s.captured || s.fauna) return;
    const raider = s.role >= ROLE_PIRATE;
    s.captured = true;
    s.prizeCrew = share.map((q) => q.id);
    s.target = null;
    s.provoked = 0;
    if (!s.down.includes('bridge')) s.down.push('bridge');
    // (A titan taken whole is worth twice the price on her head.)
    const prize = Math.round((s.def.price * 0.2) / 10) * 10 + (s.titan && raider ? TITAN.bounty * 2 : 0);
    if (share.length <= 1) {
      pilot.credits += prize;
      this.hear(pilot, 'credits');
      this.tell(pilot, `${s.label} CAPTURED  PRIZE +${prize} CR`, C.gold);
    } else {
      // A boarding party: the prize money is split evenly among those aboard (the kill and the locals' thanks are the pilot's who took the bridge).
      const each = Math.round(prize / share.length / 10) * 10;
      for (const o of share) {
        o.credits += each;
        this.hear(o, 'credits');
        this.tell(o, `${s.label} CAPTURED  PRIZE +${each} CR (A ${share.length}-WAY SPLIT)`, C.gold);
      }
    }
    if (raider) {
      pilot.kills++;
      this.waveKills++;
      for (const m of pilot.missions) if (m.kind === 'bounty' && !m.done) m.progress++;
      this.story.onKill(s.tag, 'captured');
      let near: Station | null = null, nd = Infinity;
      for (const st of this.stations) {
        if (!st.lawful) continue;
        const d = Math.hypot(st.x - s.x, st.y - s.y);
        if (d < nd) { nd = d; near = st; }
      }
      if (near) this.adjustStanding(pilot, near.def.race, 4, '');
      // A hunted captain brought in with her ship whole is worth twice the price on her head.
      const hunt = s.job;
      if (hunt && s.lead && hunt.kind === 'hunt' && !hunt.done && !hunt.failed) {
        hunt.reward *= 2;
        this.tell(pilot, `${hunt.name ?? 'THE QUARRY'} TAKEN ALIVE - DOUBLE BOUNTY`, C.gold);
        this.completeMission(hunt);
        s.job = null;
      }
    } else this.adjustStanding(pilot, s.race, -15, `SEIZED A ${RACES[s.race].name} SHIP`);
    s.tag = '';
    s.label = `${s.label} (PRIZE)`;
    // Her wing has no one left to fly for.
    for (const o of this.ships) if (o.mother === s) o.mother = null;
  }

  /** Fires breaking out along a dying ship's hull (a big ship burns in more places at once). */
  private burn(s: Ship, dt: number): void {
    if (this.rnd() < dt * (5 + s.cls * 1.5)) {
      const m = s.inst.model;
      const vi = Math.floor(this.rnd() * m.count);
      this.stacks.localToWorld(s.inst, m.vx[vi], m.vy[vi], m.vz[vi], this.tmp);
      this.booms.push({ x: this.tmp.x, y: this.tmp.y, z: this.tmp.z, t: 0.02, size: 0.5 + this.rnd() * 0.7 });
    }
  }

  /** A breached reactor: fires break out along the hull, then she goes up. */
  private overload(s: Ship, dt: number): void {
    s.overloadT -= dt;
    this.burn(s, dt);
    if (s.overloadT <= 0) {
      s.overloadT = -1;
      // The kill is the boarders'.
      this.kill(s, s.saboteur ? s.saboteur.ship : s.sunkBy, s.saboteur ? null : s.sunkGun, s.saboteur ? undefined : s.sunkPays);
    }
  }

  /** The boarding tube between the pilot's ship and the hull she is latched to (appends x0,y0,z0,x1,y1,z1 per line). */
  boardTube(pilot: Pilot, out: number[]): void {
    const q = pilot.boardSeq, s = q.ship, p = pilot.ship;
    // (In a session the tube shows from outside for as long as the boarder is aboard.)
    if (!s || !p.alive || (q.phase !== 2 && q.phase !== -1 && !(q.phase === 3 && this.multiplayer))) return;
    const on = q.phase === 2 ? Math.min(1, q.t / (q.dur * 0.4)) : q.phase === 3 ? 1 : 1 - Math.min(1, (q.t / q.dur) * 3);
    if (on <= 0) return;
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    // From the pilot's flank across to her hull.
    const nx = -fy * q.side, ny = fx * q.side;
    const gap = Math.max(4, Math.hypot(p.x - (s.x + fx * q.along), p.y - (s.y + fy * q.along)) - s.rad * 0.7);
    for (const o of [-1.5, 1.5]) {
      const ax = p.x + fx * o, ay = p.y + fy * o;
      out.push(ax, ay, p.z, ax + nx * gap * on, ay + ny * gap * on, p.z);
    }
  }

  /**
   * Landing on a planet and lifting off again. The ship does not sink flat onto a world:
   * she lines up, noses over and dives along her own course all the way down to the
   * surface, flaring at the last, and climbs back out nose-high the same way.
   */
  private updateLanding(pilot: Pilot, dt: number, st: Station): void {
    const d = pilot.dockSeq, p = pilot.ship;
    const [lx, ly, lz] = d.pad;
    p.vx = p.vy = 0;
    p.angVel = 0;
    let pitch = 0, size = 1;
    if (pilot.docked) {
      p.x = lx; p.y = ly; p.z = lz;
      p.heading = d.course;
      size = LAND_SIZE;
    } else {
      d.t = this.mirror ? Math.min(d.dur, d.t + dt) : d.t + dt;
      const k = Math.min(1, d.t / d.dur), e = k * k * (3 - 2 * k);
      const air = st.planet !== null && st.planet.atmo >= 0;
      if (d.phase === 1) {
        // Lining up, still carrying some of her speed.
        const carry = d.t * (1 - k * 0.5);
        p.x = d.fromX + d.vx * carry;
        p.y = d.fromY + d.vy * carry;
        p.heading = d.fromH + wrapAngle(d.course - d.fromH) * e;
        p.z = 0;
        if (k >= 1 && !this.mirror) {
          d.phase = 2; d.t = 0;
          this.hear(pilot, 'reentry');
          d.fromX = p.x; d.fromY = p.y;
          d.dur = clamp(Math.abs(lz) / 230, 2.6, 4.6);
        }
      } else if (d.phase === 2) {
        // The dive: nose down along her course, all the way to the ground, flaring at the last.
        this.flyDive(p, d.fromX, d.fromY, lx, ly, lz, d.course, k, air, LAND_SIZE);
        pitch = this.dive.pitch;
        size = this.dive.size;
        if (k >= 1 && !this.mirror) { d.phase = 3; d.t = 0; d.dur = 0.5; }
      } else if (d.phase === 3) {
        p.x = lx; p.y = ly; p.z = lz;
        p.heading = d.course;
        size = LAND_SIZE;
        const clampLine = this.onGrid(2);
        if (k >= 1 && !this.mirror && (clampLine >= 0 || d.t - d.dur >= EIGHTH)) {
          d.phase = 0;
          this.dock(pilot, st, this.lineTime(clampLine, 2));
          pilot.dockedEvent = st;
        }
      } else if (d.phase === -1) {
        // Lift-off: climbing out nose-high, along the course she came in on.
        const run = clamp(Math.abs(lz) * 0.6, 200, 700);
        p.x = lx + Math.sin(d.course) * run * e;
        p.y = ly + Math.cos(d.course) * run * e;
        p.z = lz * (1 - e);
        p.heading = d.course;
        pitch = 0.85 * Math.sin(Math.PI * Math.pow(k, 0.8));
        size = LAND_SIZE + (1 - LAND_SIZE) * (1 - (1 - k) * (1 - k));
        p.throttle = 1.2;
        if (k >= 1 && !this.mirror) {
          d.phase = -2; d.t = 0; d.dur = 1.2;
          d.fromX = p.x; d.fromY = p.y; d.fromH = p.heading;
        }
      } else {
        // Level off and carry on.
        p.x = d.fromX + Math.sin(d.fromH) * 220 * e;
        p.y = d.fromY + Math.cos(d.fromH) * 220 * e;
        p.z = 0;
        p.throttle = 0.8;
        if (k >= 1 && !this.mirror) {
          d.phase = 0;
          d.st = null;
          p.vx = Math.sin(p.heading) * 60;
          p.vy = Math.cos(p.heading) * 60;
        }
      }
    }
    p.inst.scale = p.scale * size;
    p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z; p.inst.yaw = p.heading;
    p.inst.pitch = pitch;
    p.inst.roll = 0;
  }

  /** Docking tethers between a berthed capital ship and the station rim (x0,y0,z0,x1,y1,z1 per line). */
  dockTethers(pilot: Pilot, out: number[]): void {
    out.length = 0;
    const d = pilot.dockSeq, st = pilot.docked ?? d.st, p = pilot.ship;
    if (!st || d.mode !== 'berth' || st.planet) return;
    const on = pilot.docked ? 1 : d.phase === 3 ? Math.min(1, d.t / d.dur) : d.phase === -1 ? 1 - Math.min(1, (d.t / d.dur) * 2) : 0;
    if (on <= 0) return;
    if (d.pt < 0 || d.pt >= this.dockPoints(st).length) return;
    const P = this.poseT;
    this.pointPose(p, st, d.pt, P);
    const rx = P.cx, ry = P.cy, rz = P.cz;
    // From the hull's middle in toward the collar.
    const ux = rx - P.x, uy = ry - P.y, ul = Math.hypot(ux, uy) || 1;
    const fx = Math.sin(p.heading), fy = Math.cos(p.heading);
    const span = Math.min(p.half * 0.6, 160);
    for (const t of [-1, 0, 1]) {
      // From the collar out to the near flank of the hull.
      const ax = rx + fx * span * t * 0.4, ay = ry + fy * span * t * 0.4;
      const sx = p.x + fx * span * t + (ux / ul) * p.rad * 0.8, sy = p.y + fy * span * t + (uy / ul) * p.rad * 0.8;
      out.push(ax, ay, rz, ax + (sx - ax) * on, ay + (sy - ay) * on, rz + (p.z - rz) * on);
    }
  }

  buy(pilot: Pilot, good: number, qty: number): string {
    const st = pilot.docked;
    if (!st) return '';
    const price = st.market.buyPrice(good, pilot.standing[st.def.race]);
    const room = pilot.ship.def.cargo - pilot.cargoUsed();
    const n = Math.min(qty, st.market.stock[good], room, Math.floor(pilot.credits / price));
    if (n <= 0) return room <= 0 ? 'HOLD FULL' : st.market.stock[good] <= 0 ? 'SOLD OUT' : 'NOT ENOUGH CREDITS';
    pilot.credits -= n * price;
    pilot.cargo[good] += n;
    pilot.cargoCost[good] += n * price;
    st.market.stock[good] -= n;
    // What a delivery here was short of, bought at this counter, completes it at once.
    this.deliverDue(pilot, st, false);
    return `BOUGHT ${n} ${GOODS[good]} FOR ${n * price} CR`;
  }

  /**
   * Hand over the deliveries due at this port that the hold can cover. `tell`: a delivery still short is told
   * what it lacks (on docking), so a contract whose goods were lost (shot down, or a prize's smaller hold) is
   * not silently stuck.
   */
  private deliverDue(pilot: Pilot, st: Station, tell: boolean): void {
    for (const m of pilot.missions) {
      if (m.kind !== 'deliver' || m.done || m.failed || !this.portIs(st, m.sector, m.target)) continue;
      if (pilot.cargo[m.good] >= m.qty) {
        pilot.cargoCost[m.good] -= (pilot.cargoCost[m.good] * m.qty) / pilot.cargo[m.good];
        pilot.cargo[m.good] -= m.qty;
        this.completeMission(m);
      } else if (tell) {
        const short = m.qty - pilot.cargo[m.good];
        this.tell(pilot, `DELIVERY: ${short} MORE ${GOODS[m.good]} NEEDED - ${st.market.stock[m.good] > 0 ? 'BUY IT HERE OR BRING IT' : 'BRING IT HERE'}`, C.orange);
      }
    }
  }

  /** How much of a good in the pilot's hold their delivery contracts still need (it is kept back from the market). */
  promised(pilot: Pilot, good: number): number {
    return pilot.missions.filter((m) => m.kind === 'deliver' && !m.done && !m.failed && m.good === good).reduce((a, m) => a + m.qty, 0);
  }

  sell(pilot: Pilot, good: number, qty: number): string {
    const st = pilot.docked;
    if (!st) return '';
    if (pilot.cargo[good] <= 0) return `NO ${GOODS[good]} ABOARD`;
    // What a contract needs stays aboard; the rest can go.
    const kept = this.promised(pilot, good), n = Math.min(qty, Math.max(0, pilot.cargo[good] - kept));
    if (n <= 0) return `THAT ${GOODS[good]} IS PROMISED TO A CONTRACT`;
    const price = st.market.sellPrice(good, pilot.standing[st.def.race]);
    pilot.credits += n * price;
    pilot.cargoCost[good] -= (pilot.cargoCost[good] * n) / pilot.cargo[good];
    pilot.cargo[good] -= n;
    st.market.stock[good] += n;
    if (good === G_CONTRABAND && st.def.type === ST_MILITARY) {
      this.adjustStanding(pilot, st.def.race, -20, 'CONTRABAND SEIZED');
      return 'CONTRABAND! THE GARRISON TAKES NOTE';
    }
    return `SOLD ${n} ${GOODS[good]} FOR ${n * price} CR${n < qty && kept > 0 ? ` (${kept} KEPT FOR A CONTRACT)` : ''}`;
  }

  /**
   * What a good goes for around this sector: the average price to buy and to sell, who sells
   * it cheapest and who pays most (other than the base the pilot is at).
   */
  priceStats(pilot: Pilot, good: number): { avgBuy: number; avgSell: number; cheapest: { name: string; price: number } | null; best: { name: string; price: number } | null } {
    let buy = 0, sell = 0, n = 0;
    let cheapest: { name: string; price: number } | null = null, best: { name: string; price: number } | null = null;
    for (const st of this.stations) {
      if (!st.lawful) continue;
      const s = pilot.standing[st.def.race];
      const b = st.market.buyPrice(good, s), v = st.market.sellPrice(good, s);
      buy += b;
      sell += v;
      n++;
      if (st === pilot.docked) continue;
      if (st.market.stock[good] > 0 && (!cheapest || b < cheapest.price)) cheapest = { name: st.def.name, price: b };
      if (!best || v > best.price) best = { name: st.def.name, price: v };
    }
    return { avgBuy: n ? buy / n : 0, avgSell: n ? sell / n : 0, cheapest, best };
  }

  /** Buy a gun and fit it to hardpoint `i`; whatever was there is sold back at half price. */
  fitGun(pilot: Pilot, i: number, f: Fit): string {
    const h = pilot.hardpoints()[i];
    if (!h) return '';
    if (!fits(f.weapon, h.size)) return f.weapon === W_RAIL ? 'THE RAIL NEEDS A SPINAL MOUNT' : `TOO BIG FOR A ${SIZE_NAMES[h.size]} HARDPOINT`;
    if (h.fit && h.fit.weapon === f.weapon && h.fit.tier === f.tier) return 'ALREADY FITTED';
    const cost = gunPrice(f.weapon, f.tier) - (h.fit ? resale(h.fit.weapon, h.fit.tier) : 0);
    if (pilot.credits < cost) return `NEED ${cost - pilot.credits} MORE CR`;
    pilot.credits -= cost;
    this.setFit(pilot, i, f);
    return `FITTED ${gunName(f)}`;
  }

  /** Buy a gun into the armory as a spare. */
  buySpare(pilot: Pilot, f: Fit): string {
    if (pilot.armory.length >= ARMORY_MAX) return `THE ARMORY IS FULL (${ARMORY_MAX} GUNS)`;
    const cost = gunPrice(f.weapon, f.tier);
    if (pilot.credits < cost) return `NEED ${cost - pilot.credits} MORE CR`;
    pilot.credits -= cost;
    pilot.armory.push({ ...f });
    return `${gunName(f)} TO THE ARMORY`;
  }

  /** Fit spare `k` from the armory to hardpoint `i`; whatever was there goes into the armory in its place. */
  fitSpare(pilot: Pilot, i: number, k: number): string {
    const h = pilot.hardpoints()[i], g = pilot.armory[k];
    if (!h || !g) return '';
    if (!fits(g.weapon, h.size)) return g.weapon === W_RAIL ? 'THE RAIL NEEDS A SPINAL MOUNT' : `TOO BIG FOR A ${SIZE_NAMES[h.size]} HARDPOINT`;
    pilot.armory.splice(k, 1);
    if (h.fit) pilot.armory.splice(k, 0, h.fit);
    this.setFit(pilot, i, g);
    return `FITTED ${gunName(g)}${h.fit ? `  - ${gunName(h.fit)} TO THE ARMORY` : ''}`;
  }

  /** Take the gun out of hardpoint `i` and keep it in the armory. */
  storeGun(pilot: Pilot, i: number): string {
    const h = pilot.hardpoints()[i];
    if (!h || !h.fit) return 'NOTHING FITTED THERE';
    if (pilot.armory.length >= ARMORY_MAX) return `THE ARMORY IS FULL (${ARMORY_MAX} GUNS)`;
    pilot.armory.push(h.fit);
    this.setFit(pilot, i, null);
    return `${gunName(h.fit)} TO THE ARMORY`;
  }

  /** Sell spare `k` at half its price. */
  sellSpare(pilot: Pilot, k: number): string {
    const g = pilot.armory[k];
    if (!g) return '';
    const back = resale(g.weapon, g.tier);
    pilot.armory.splice(k, 1);
    pilot.credits += back;
    return `SOLD ${gunName(g)} FOR ${back} CR`;
  }

  /** What upgrading a gun to the next Mk costs: the difference in price (0 if it is already Mk III). */
  upgradeCost(f: Fit): number {
    return f.tier >= MAX_TIER ? 0 : gunPrice(f.weapon, f.tier + 1) - gunPrice(f.weapon, f.tier);
  }

  /** Upgrade the gun on hardpoint `i` to the next Mk, if the port (selling `stock`) has it. */
  upgradeGun(pilot: Pilot, i: number, stock: Fit[]): string {
    const h = pilot.hardpoints()[i];
    if (!h || !h.fit) return 'NOTHING FITTED THERE';
    const f = h.fit;
    if (f.tier >= MAX_TIER) return `${gunName(f)} IS AS GOOD AS THEY COME`;
    const next = { weapon: f.weapon, tier: f.tier + 1 };
    if (!stock.some((g) => g.weapon === next.weapon && g.tier === next.tier)) return `NO ${gunName(next)} PARTS HERE`;
    const cost = this.upgradeCost(f);
    if (pilot.credits < cost) return `NEED ${cost - pilot.credits} MORE CR`;
    pilot.credits -= cost;
    this.setFit(pilot, i, next);
    return `UPGRADED TO ${gunName(next)}`;
  }

  /** Take the gun out of hardpoint `i` and sell it at half price. */
  stripGun(pilot: Pilot, i: number): string {
    const h = pilot.hardpoints()[i];
    if (!h || !h.fit) return 'NOTHING FITTED THERE';
    const back = resale(h.fit.weapon, h.fit.tier);
    pilot.credits += back;
    this.setFit(pilot, i, null);
    return `SOLD ${gunName(h.fit)} FOR ${back} CR`;
  }

  /** Put a gun (or nothing) in hardpoint `i` of the pilot's ship, turret model and all. */
  private setFit(pilot: Pilot, i: number, f: Fit | null): void {
    this.setShipFit(pilot.ship, i, f);
  }

  private setShipFit(p: Ship, i: number, f: Fit | null): void {
    if (p.mounts.length) {
      const m = p.mounts[i];
      if (!m) return;
      m.weapon = f ? f.weapon : -1;
      m.tier = f ? f.tier : 1;
      m.cd = 0.5;
      const tm = f ? turretFor(WEAPONS[f.weapon].turret) : null;
      m.inst = tm ? makeInstance(tm, p.inst.id) : null;
      if (m.inst) m.inst.scale = p.scale * TURRET_SIZE[p.cls];
    } else if (i < p.fixed.length) p.fixed[i] = f ? { ...f } : null;
  }

  /** Restore fittings from a saved game (those that still fit the hull). */
  loadFits(pilot: Pilot, list: (Fit | null)[], debug = false): void {
    const hs = pilot.hardpoints(), p = pilot.ship;
    if (debug && list.length <= hs.length && p.debugRack !== undefined) p.debugRack = undefined;
    list.forEach((f, i) => {
      if (f !== null && (!f || !WEAPONS[f.weapon] || !TIER_NAMES[f.tier])) return;
      if (i < hs.length && (!f || debug || fits(f.weapon, hs[i].size))) this.setFit(pilot, i, f);
      else if (debug && i === hs.length && !p.mounts.length && p.def.missiles > 0) p.debugRack = f;
    });
  }

  buyShip(pilot: Pilot, race: number, cls: number): string {
    const def = CLASSES[cls];
    const p = pilot.ship;
    if (race === p.race && cls === p.cls) return 'YOU ALREADY FLY THAT HULL';
    const cost = def.price - pilot.tradeIn();
    if (pilot.credits < cost) return `NEED ${cost - pilot.credits} MORE CR`;
    if (pilot.cargoUsed() > def.cargo) return 'CLEAR YOUR HOLD FIRST';
    pilot.credits -= cost;
    this.setPilotShip(pilot, race, cls);
    this.tell(pilot, `NEW HULL: ${RACES[race].name} ${def.name}`, C.gold);
    return `PURCHASED ${RACES[race].name} ${def.name}`;
  }

  /** The shipyard's paint shop: the pilot's hull in GOLD or CHROME (dear), or back in stock paint. It follows them into new hulls. */
  paintHull(pilot: Pilot, finish: number): string {
    const p = pilot.ship;
    if (finish === p.finish) return finish ? `YOUR HULL IS ALREADY ${FINISH_NAMES[finish]}` : 'YOUR HULL IS ALREADY IN STOCK PAINT';
    const cost = paintPrice(finish, p.cls);
    if (pilot.credits < cost) return `NEED ${cost - pilot.credits} MORE CR`;
    pilot.credits -= cost;
    this.paintShip(p, finish);
    this.tell(pilot, finish ? `YOUR HULL GLEAMS ${FINISH_NAMES[finish]}` : 'YOUR HULL IS BACK IN STOCK PAINT', C.gold);
    return finish ? `PAINTED ${FINISH_NAMES[finish]}` : 'STOCK PAINT';
  }

  private upgradeHull(pilot: Pilot, line: number, next: number): string {
    const p = pilot.ship, name = UPGRADE_NAMES[line];
    if (!name) return '';
    if (!upgradeFits(p.cls, line)) return `NO TURRET RING ON A ${CLASSES[p.cls].name}`;
    if (p.upgrades[line] === MAX_TIER) return `${name} ALREADY AT ${TIER_NAMES[MAX_TIER]}`;
    if (next !== p.upgrades[line] + 1) return 'PLEASE CHECK THE CURRENT FITTING';
    const cost = upgradePrice(p.cls, next, line);
    if (pilot.credits < cost) return `NEED ${cost - pilot.credits} MORE CR`;
    const levels: Upgrades = [...p.upgrades];
    levels[line] = next;
    p.setUpgrades(levels);
    pilot.credits -= cost;
    return `${name} ${TIER_NAMES[next]} FITTED`;
  }

  private missionTargetBarred(m: Mission): boolean {
    const target = this.stations[m.target];
    return !!target && this.dockBarred(target);
  }

  acceptMission(pilot: Pilot, st: Station, i: number): string {
    const m = st.missions[i];
    if (!m || this.missionTargetBarred(m)) return '';
    if (pilot.contracts.length >= 3) return 'CONTRACT LIMIT REACHED (3)';
    if (m.kind === 'deliver') {
      if (pilot.ship.def.cargo - pilot.cargoUsed() < m.qty) return 'NOT ENOUGH HOLD SPACE';
      pilot.cargo[m.good] += m.qty;
    }
    if (m.kind === 'escort') {
      const target = this.stations[m.target];
      // She holds just clear of the station, on the side she will leave by, until the pilot joins her.
      const a = Math.atan2(target.x - st.x, target.y - st.y);
      const off = (st.planet ? st.dockRange : st.inst.model.radius * st.inst.scale) + 170;
      const f = this.placeShip(this.makeShip(st.def.race, C_FREIGHTER, ROLE_MERCHANT), st.x + Math.sin(a) * off, st.y + Math.cos(a) * off, a);
      f.home = st;
      f.dest = target;
      f.escortOf = m;
      f.holding = true;
      // Laden and braced for the run: she can take a beating while her escort works.
      f.hullMax = f.hull = Math.round(f.hullMax * 1.8);
      f.shieldMax = f.shield = Math.round(f.shieldMax * 1.8);
      f.label = `ESCORT: ${f.label}`;
    }
    st.missions.splice(i, 1);
    m.race = st.def.race;
    pilot.missions.push(m);
    pilot.tracked = m;
    this.hear(pilot, 'missionAccept');
    return `ACCEPTED: ${m.title}`;
  }

  /** Take a side job the barkeep offered. */
  takeJob(pilot: Pilot, st: Station, m: Mission): string {
    if (pilot.sideJobs.length >= 3) return 'THREE SIDE JOBS IS PLENTY';
    const i = st.jobs.indexOf(m);
    if (i >= 0) st.jobs.splice(i, 1);
    pilot.missions.push(m);
    this.spawnJob(m);
    pilot.tracked = m;
    this.hear(pilot, 'missionAccept');
    return `JOB TAKEN: ${m.title}`;
  }

  /** Give a contract or a side job up (the giver remembers). */
  abandon(pilot: Pilot, m: Mission): string {
    if (m.done || m.failed || !pilot.missions.includes(m)) return '';
    m.failed = true;
    this.hear(pilot, 'missionFail');
    if (m.race !== undefined && m.kind !== 'distress') this.adjustStanding(pilot, m.race, -2, '');
    // The goods carried for a delivery go back to their owner.
    if (m.kind === 'deliver') {
      const n = Math.min(m.qty, pilot.cargo[m.good]);
      if (n > 0) pilot.cargoCost[m.good] -= (pilot.cargoCost[m.good] * n) / pilot.cargo[m.good];
      pilot.cargo[m.good] -= n;
    }
    this.pruneMissions(pilot);
    return `GAVE UP: ${m.title}`;
  }

  /**
   * The number a contract or side job goes by between a host and its guests, and in port actions:
   * given the first time it is asked for; on a mirror, the one the host gave (0: not one of the host's).
   */
  missionId(m: Mission): number {
    let id = this.missionIds.get(m);
    if (!id && !this.mirror) { id = ++this.missionSeq; this.missionIds.set(m, id); }
    return id ?? 0;
  }

  /**
   * Carry out a port action (port.ts) for a pilot with the methods above, checking what it asks for
   * (a guest's request arrives through here): the line for the menu, and whether it went through
   * (credits moved or a job was taken, as the menus have always judged it).
   */
  portDo(pilot: Pilot, verb: PortVerb, a: number[]): PortResult {
    const n = (i: number): number => { const v = a[i]; return typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : -1; };
    const own = (id: number): Mission | null => (id > 0 ? pilot.missions.find((m) => this.missionId(m) === id) ?? null : null);
    if (verb === 'track') { this.track(pilot, own(n(0))); return { text: '', ok: true }; }
    if (verb === 'abandon') {
      const m = own(n(0)), text = m ? this.abandon(pilot, m) : '';
      return { text, ok: text !== '' };
    }
    const st = pilot.docked;
    if (!st) return { text: '', ok: false };
    if (verb === 'undock') { this.undock(pilot); return { text: '', ok: true }; }
    const credits = pilot.credits, active = pilot.missions.length;
    const good = n(0) >= 0 && n(0) < GOODS.length;
    const sells = (w: number, t: number): boolean => stockAt(st.def.type, this.keyHeld('clearance')).some((g) => g.weapon === w && g.tier === t);
    let text = '';
    switch (verb) {
      case 'buy': if (good) text = this.buy(pilot, n(0), clamp(n(1), 1, 100)); break;
      case 'sell': if (good) text = this.sell(pilot, n(0), clamp(n(1), 1, 100)); break;
      case 'buyShip': if (st.def.yard.includes(n(0)) && CLASSES[n(1)]) text = this.buyShip(pilot, n(0), n(1)); break;
      // (Equipping what the pilot owns is free, and goes through anywhere; buying needs a weapons shop.)
      case 'gear': return shopGear(pilot, n(0), n(1), sellsArms(st));
      case 'recharge': text = rechargeGear(pilot).text; break;
      case 'paint': if (st.def.yard.length && n(0) >= FIN_STOCK && n(0) <= FIN_CHROME) text = this.paintHull(pilot, n(0)); break;
      case 'upgradeHull':
        if (st.def.yard.length) text = n(2) === pilot.ship.cls ? this.upgradeHull(pilot, n(0), n(1)) : 'PLEASE CHECK THE NEW HULL PRICE';
        break;
      case 'fitGun': if (sells(n(1), n(2))) text = this.fitGun(pilot, n(0), { weapon: n(1), tier: n(2) }); break;
      case 'buySpare': if (sells(n(0), n(1))) text = this.buySpare(pilot, { weapon: n(0), tier: n(1) }); break;
      case 'fitSpare': text = this.fitSpare(pilot, n(0), n(1)); break;
      case 'storeGun': text = this.storeGun(pilot, n(0)); break;
      case 'sellSpare': text = this.sellSpare(pilot, n(0)); break;
      case 'upgradeGun': text = this.upgradeGun(pilot, n(0), stockAt(st.def.type, this.keyHeld('clearance'))); break;
      case 'stripGun': text = this.stripGun(pilot, n(0)); break;
      case 'acceptMission': {
        const i = st.missions.findIndex((m) => this.missionId(m) === n(0));
        text = i >= 0 ? this.acceptMission(pilot, st, i) : n(0) > 0 ? 'THAT CONTRACT HAS GONE' : '';
        break;
      }
      case 'takeJob': {
        const m = st.jobs.find((q) => this.missionId(q) === n(0));
        text = m ? this.takeJob(pilot, st, m) : 'SOMEONE ELSE TOOK IT';
        break;
      }
      case 'repair': text = this.repair(pilot); break;
      case 'refuel': text = this.refuel(pilot); break;
      case 'buyRound': return { text: '', ok: this.buyRound(pilot, Math.max(1, n(0))) };
    }
    return { text, ok: pilot.credits !== credits || pilot.missions.length !== active };
  }

  /** A mirror waits for the host's echo, so two pilots speaking together see the same order. */
  chat(pilot: Pilot, text: string): void {
    const t = text.toUpperCase().replace(/[^A-Z0-9 .,:;!?'+()\/-]/g, '').trim().slice(0, 48);
    if (!t) return;
    if (this.mirror) { this.ask?.('chat', t); return; }
    this.addChat(pilot.name, pilot.color, t);
  }

  addChat(name: string, color: number, text: string, time = this.time): void {
    this.chatLog.push({ name, color, text, time });
    if (this.chatLog.length > 50) this.chatLog.shift();
    this.tap?.chatted(name, color, text);
  }

  /** Put a side job's ships and cargo pods into the sector: when it is taken, and again on coming back to its sector. */
  private spawnJob(m: Mission): void {
    if (m.kind === 'salvage') {
      const w = this.wrecks.find((q) => q.wreckKey === m.key);
      if (w && (m.stage ?? 0) === 0) w.job = m;
    } else if (m.kind === 'hunt' && m.hull && m.x !== undefined && m.y !== undefined) {
      const [race, cls] = m.hull;
      const q = this.placeShip(this.makeShip(race, cls, ROLE_PIRATE), m.x, m.y, this.rnd() * TAU);
      q.label = `${m.name} (${RACES[race].name} ${q.def.name})`;
      q.hullMax = q.hull = Math.round(q.hullMax * 1.2);
      q.job = m;
      q.lead = true;
      // A wanted ace: some fly chrome (the same ones every time they are met).
      this.elite(q, FIN_CHROME, m.name);
      // She never flies alone.
      for (let k = 0; k < 2; k++) {
        const e = this.placeShip(this.makeShip(race, k === 0 && cls >= C_DESTROYER ? C_FRIGATE : C_FIGHTER, ROLE_PIRATE), m.x + 130 + k * 90, m.y - 110 + k * 170, 0);
        e.label = `${m.name}'S ${e.def.name}`;
        e.job = m;
      }
    } else if (m.kind === 'recover' && m.x !== undefined && m.y !== undefined && (m.stage ?? 0) === 0) {
      for (let k = m.progress; k < m.count; k++) {
        const a = this.rnd() * TAU, d = 40 + this.rnd() * 220;
        const inst = makeInstance(this.models.crate, this.id());
        inst.scale = 2;
        this.pickups.push({ x: m.x + Math.sin(a) * d, y: m.y + Math.cos(a) * d, z: 0, vx: 0, vy: 0, value: 0, good: -1, qty: 0, t: this.rnd() * 5, inst, job: m });
      }
      // And somebody else found them first.
      for (const r of this.spawnPirates(2, m.x + 200, m.y + 150, null)) r.job = m;
    }
  }

  // ------------------------------------------------------------------------------------------
  // Titans (titans.ts)
  // ------------------------------------------------------------------------------------------

  /** Gate jumps since the last titan: one never follows close on another (nor turns up in the first few jumps). */
  private titanJumps = 0;

  /** A ship made a titan: drawn `k` times her class's size, with a titan's battery (the host on spawning her, a mirror on being told of her). */
  private makeTitan(s: Ship, k: number): void {
    s.titan = true;
    s.def = { ...s.def, accel: s.def.accel * TITAN.pace, turn: s.def.turn * TITAN.pace, turnResp: s.def.turnResp * TITAN.pace };
    s.grow(k);
    s.arm(titanLayout(s.cls));
  }

  /** The titan in this sector, if one flies here. */
  titanHere(): Ship | null {
    return this.ships.find((s) => s.titan && s.alive) ?? null;
  }

  /** On coming through the gate: now and then the sector holds a titan for this visit. */
  private maybeTitan(): void {
    this.titanJumps++;
    if (this.mirror || this.tutorial || this.ships.some((s) => s.alive && s.tag)) return;
    if (this.titanJumps < TITAN.gap || !titanRoll(this.sector.def.threat, this.titanJumps, this.rnd())) return;
    this.spawnTitan();
  }

  /**
   * A titan and her escorts, on a slow loop through open space well clear of the gate and the bases.
   * She flies for the law in home space and for a gang in the deep lanes; the comms announce her and
   * the sector map marks her. (Public for the tests and the galleries.)
   */
  spawnTitan(lawful = titanLawful(this.sector.def.threat, this.rnd()), cls = this.rnd() < 0.35 ? C_CARRIER : C_DREADNOUGHT): Ship {
    this.titanJumps = 0;
    const def = this.sector.def, g = this.gate, threat = def.threat;
    const bases = this.stations.filter((st) => st.lawful && !st.planet);
    if (!bases.length) lawful = false;
    const race = lawful ? bases[Math.floor(this.rnd() * bases.length)].def.race : def.pirates[Math.floor(this.rnd() * def.pirates.length)];
    const role = lawful ? ROLE_PATROL : ROLE_PIRATE;
    const s = this.makeShip(race, cls, role);
    this.makeTitan(s, TITAN.grow[cls] ?? 1.7);
    s.hullMax = s.hull = Math.round(s.def.hull * TITAN.hull);
    s.shieldMax = s.shield = Math.round(s.def.shield * TITAN.shield);
    // Her guns are a grade better than a stock hull's in all but home space.
    for (const m of s.mounts) m.tier = threat >= 2 ? 2 : 1;
    const name = TITAN_NAMES[Math.floor(this.rnd() * TITAN_NAMES.length)];
    const who = lawful ? RACES[race].name : factionName(race, 'pirate').toUpperCase();
    s.label = `${who} TITAN ${name}`;
    // Her loop: a ring of waypoints about a point in open space.
    let cx = SECTOR / 2, cy = SECTOR / 2;
    for (let tries = 0; tries < 60; tries++) {
      cx = 3600 * SPREAD + this.rnd() * (SECTOR - 7200 * SPREAD);
      cy = 3600 * SPREAD + this.rnd() * (SECTOR - 7200 * SPREAD);
      if (Math.hypot(cx - g.x, cy - g.y) > 5200 * SPREAD && !this.stations.some((st) => Math.hypot(cx - st.x, cy - st.y) < 3800 * SPREAD)) break;
    }
    const route: number[] = [], a0 = this.rnd() * TAU, dir = this.rnd() < 0.5 ? -1 : 1;
    for (let k = 0; k < TITAN.waypoints; k++) {
      const a = a0 + (dir * k * TAU) / TITAN.waypoints, r = TITAN.loop * SPREAD * (0.8 + this.rnd() * 0.4);
      route.push(clamp(cx + Math.sin(a) * r, 2000 * SPREAD, SECTOR - 2000 * SPREAD), clamp(cy + Math.cos(a) * r, 2000 * SPREAD, SECTOR - 2000 * SPREAD));
    }
    s.route = route;
    s.routeK = 1;
    this.placeShip(s, route[0], route[1], Math.atan2(route[2] - route[0], route[3] - route[1]));
    s.hauntX = cx;
    s.hauntY = cy;
    // Her escorts keep station off her flanks.
    const n = Math.min(TITAN.escorts.length, 2 + (threat >= 2 ? 1 : 0) + (threat >= 4 ? 1 : 0));
    for (let k = 0; k < n; k++) {
      const e = this.makeShip(race, TITAN.escorts[k], role);
      const side = k % 2 ? 1 : -1, off = s.heading + side * (1.2 + 0.5 * (k >> 1)), d = s.half + 380 + e.half;
      this.placeShip(e, s.x + Math.sin(off) * d, s.y + Math.cos(off) * d, s.heading);
      e.mother = s;
      e.label = `${who} ${e.def.name} (${name} ESCORT)`;
      if (!lawful && e.cls >= C_DESTROYER) this.elite(e, FIN_CHROME);
    }
    const color = lawful ? hex(RACES[race].color) : C.red;
    this.say(`TITAN SIGHTED: THE ${name}`, color);
    this.say(`${lawful ? `A ${who} FLAGSHIP` : `${who} FLAGSHIP - HOSTILE`}, ${n} ESCORTS AND A FIGHTER WING. MARKED ON THE MAP`, color);
    return s;
  }

  /** A titan's helm: round and round her loop, slowly, whatever comes at her (her batteries see to that). */
  private titanCourse(s: Ship): [number, number] {
    const r = s.route!;
    let k = s.routeK % (r.length / 2);
    if (Math.hypot(r[k * 2] - s.x, r[k * 2 + 1] - s.y) < TITAN.reach + s.half * 0.5) k = s.routeK = (k + 1) % (r.length / 2);
    return [r[k * 2], r[k * 2 + 1]];
  }

  /** A titan's escort keeps station off her flank (she is too slow to circle, and too big to circle close). */
  private escortStation(s: Ship, t: Ship): [number, number] {
    const side = s.inst.id % 2 ? 1 : -1, off = t.heading + side * (1.2 + 0.5 * ((s.inst.id >> 1) % 2)), d = t.half + 380 + s.half;
    return [t.x + Math.sin(off) * d, t.y + Math.cos(off) * d];
  }

  // ------------------------------------------------------------------------------------------
  // Wrecks
  // ------------------------------------------------------------------------------------------

  /** A sector's great dead hull, if it has one (titans.ts): the same one in the same place every visit. */
  private addMassiveWreck(i: number): void {
    const mw = MASSIVE_WRECKS.find((m) => m.sector === i);
    if (!mw) return;
    const g = this.gate, def = SECTORS[i];
    const [x, y] = massiveWreckSpot(def.seed, SECTOR, (px, py) => Math.hypot(px - g.x, py - g.y) > 4500 * SPREAD
      && !this.stations.some((st) => Math.hypot(px - st.x, py - st.y) < 3500 * SPREAD) && !this.wrecks.some((w) => Math.hypot(px - w.x, py - w.y) < 2500 * SPREAD)
      // (Out of the rock fields too: she should stand alone against the stars.)
      && !this.rocks.some((q) => Math.hypot(px - q.x, py - q.y) < 1600));
    const r = mulberry32(def.seed * 97 + 5);
    this.addWreck(MASSIVE_KEY, mw.race, mw.cls, x, y, r);
    const s = this.wrecks[this.wrecks.length - 1];
    s.grow(mw.grow);
    s.massive = true;
    s.label = `WRECK OF THE ${mw.name}`;
    // A slower tumble than the small ones, all her lights out.
    s.spin = (r() < 0.5 ? -1 : 1) * (0.006 + r() * 0.006);
    s.inst.bright = 0.62;
    for (const m of s.mounts) if (m.inst) m.inst.bright = 0.4;
  }

  /** A dead hull adrift: dark, tumbling slowly, boardable by anyone who comes alongside. */
  private addWreck(k: number, race: number, cls: number, x: number, y: number, r: () => number): void {
    const id = modelId(race, cls);
    const model = voxelModelWreck(id) ?? voxelModel(id) ?? this.models.corsair;
    const s = new Ship(race, cls, ROLE_MERCHANT, model, this.id());
    s.derelict = true;
    s.captured = true;
    s.wreckKey = `${this.sectorIndex}:${k}`;
    s.x = x;
    s.y = y;
    s.heading = r() * TAU;
    s.spin = (r() - 0.5) * 0.05;
    s.inst.roll = (r() - 0.5) * 0.9;
    s.inst.pitch = (r() - 0.5) * 0.5;
    s.shieldMax = s.shield = 0;
    s.hull = Math.round(s.hullMax * 0.15);
    s.label = `WRECK OF THE ${WRECK_NAMES[(this.sector.def.seed + k * 7 + race) % WRECK_NAMES.length]}`;
    for (const m of s.mounts) if (m.inst) m.inst.bright = 0.55;
    this.wrecks.push(s);
  }

  /** One piece of a dead hull's plating, drifting slowly off her in her own colours. */
  private shed(s: Ship): void {
    const m = s.inst.model, r = this.rnd;
    const vi = Math.floor(r() * m.count);
    this.stacks.localToWorld(s.inst, m.vx[vi], m.vy[vi], m.vz[vi], this.tmp);
    const c = shade(m.shades[m.col[vi] * 6 + 3], 0.75);
    const ramp = Uint32Array.of(c, c, c, c, shade(c, 0.7), shade(c, 0.45));
    const dx = this.tmp.x - s.x, dy = this.tmp.y - s.y, dd = Math.hypot(dx, dy) || 1, out = 10 + r() * 22;
    this.particles.spawn(this.tmp.x, this.tmp.y, this.tmp.z, (dx / dd) * out + (r() - 0.5) * 8, (dy / dd) * out + (r() - 0.5) * 8, (r() - 0.5) * 10, 12 + r() * 8, 6 + r() * 9, ramp, 0, 0);
  }

  /** How much is still worth taking from a wreck (1 = untouched, 0 = stripped bare). */
  wreckLeft(w: Ship): number {
    return 1 - (this.wreckLoot.get(w.wreckKey) ?? 0);
  }

  /** Sensors have picked this wreck up, or a job points at it: it shows on the map and the nav computer. */
  wreckKnown(w: Ship): boolean {
    return this.wreckFound.has(w.wreckKey) || w.job !== null;
  }

  /** Wrecks tumble, spit the odd spark, and show up on sensors when a pilot comes near. */
  private updateWrecks(dt: number): void {
    for (const s of this.wrecks) {
      s.heading = wrapAngle(s.heading + s.spin * dt);
      s.inst.x = s.x; s.inst.y = s.y; s.inst.z = s.z; s.inst.yaw = s.heading;
      if (s.mounts.length) {
        this.updateMounts(s, dt);
        this.poseTurrets(s);
      }
      // Sparks for whoever is near enough to see them.
      let d = Infinity;
      for (const pilot of this.pilots) d = Math.min(d, Math.hypot(pilot.ship.x - s.x, pilot.ship.y - s.y));
      if (d < 2600 && this.rnd() < dt * 0.7) {
        const m = s.inst.model;
        const vi = Math.floor(this.rnd() * m.count);
        this.stacks.localToWorld(s.inst, m.vx[vi], m.vy[vi], m.vz[vi], this.tmp);
        this.sparks(this.tmp.x, this.tmp.y, this.tmp.z, 3, SPARK);
      }
      // A massive derelict sheds her hull: slow plates drifting off her, for whoever is near enough to see (a few dozen at most).
      if (s.massive && d < 4500 && this.rnd() < dt * 6) this.shed(s);
      // One pilot's sensors finding her puts her on everyone's chart.
      if (this.wreckFound.has(s.wreckKey) || this.mirror) continue;
      for (const pilot of this.pilots) {
        const p = pilot.ship;
        if (!p.alive || Math.hypot(p.x - s.x, p.y - s.y) >= (pilot.jammed ? 700 : 1700) + s.half) continue;
        this.wreckFound.add(s.wreckKey);
        this.sayOnBeat(`${s.massive ? 'MASSIVE DERELICT' : 'DERELICT'} ON SENSORS: ${s.label}`, hex(0xb0a0ff));
        break;
      }
    }
  }

  // ------------------------------------------------------------------------------------------
  // Side jobs
  // ------------------------------------------------------------------------------------------

  /** Side jobs that tick: survey scans, and distress calls running out or being answered. */
  private updateJobs(pilot: Pilot, dt: number): void {
    const p = pilot.ship;
    for (const m of pilot.missions) {
      if ((!m.side && m.kind !== 'patrol') || m.done || m.failed || m.sector !== this.sectorIndex) continue;
      if (m.kind === 'patrol' && m.points) {
        const k = m.points.findIndex((q) => !q.done);
        if (k < 0) {
          // The beat is flown: paid once the pack waiting on it is down.
          if (!this.ships.some((s) => s.alive && s.job === m)) this.completeMission(m);
          continue;
        }
        const pt = m.points[k];
        if (this.rnd() < dt * 3) this.particles.spawn(pt.x, pt.y, 0, 0, 0, 14, 0.5, 2.6, SALVAGE, 0, 0);
        if (!p.alive || pilot.berthed || Math.hypot(p.x - pt.x, p.y - pt.y) > PATROL_PASS) continue;
        pt.done = true;
        m.progress++;
        this.hear(pilot, 'scan');
        const next = m.points[k + 1];
        if (next) { m.x = next.x; m.y = next.y; }
        this.tell(pilot, `MARKER ${m.progress}/${m.count} FLOWN`, C.cyan);
        // Passing the second marker flushes the raiders out at the third.
        if (k === 1 && next) {
          const n = 2 + Math.min(2, Math.floor(this.sector.def.threat / 2)) + this.partyExtra;
          for (const r of this.spawnPirates(n, next.x, next.y, p)) r.job = m;
          this.tell(pilot, 'RAIDERS RISING AT THE NEXT MARKER', C.orange);
        }
        continue;
      }
      if (m.kind === 'survey' && m.points) {
        const pt = m.points.find((q) => !q.done);
        if (!pt) continue;
        // A blinking buoy marks the point.
        if (this.rnd() < dt * 3) this.particles.spawn(pt.x, pt.y, 0, 0, 0, 14, 0.5, 2.4, SALVAGE, 0, 0);
        const close = p.alive && !pilot.berthed && Math.hypot(p.x - pt.x, p.y - pt.y) < 160 && p.speed < 45;
        m.scan = close ? (m.scan ?? 0) + dt : 0;
        if (close && m.scan >= SCAN_TIME) {
          pt.done = true;
          this.hear(pilot, 'scan');
          m.scan = 0;
          m.progress++;
          const next = m.points.find((q) => !q.done);
          if (next) {
            m.x = next.x;
            m.y = next.y;
            this.tell(pilot, `SCAN ${m.progress}/3 COMPLETE`, C.cyan);
          } else this.completeMission(m);
        }
      } else if (m.kind === 'distress') {
        m.timer = (m.timer ?? 0) - dt;
        const victim = this.ships.find((s) => s.job === m && s.lead && s.alive);
        if (victim) { m.x = victim.x; m.y = victim.y; }
        const raiders = this.ships.some((s) => s.job === m && !s.lead && s.alive);
        if (victim && !raiders) {
          this.hear(pilot, 'comm');
          this.tell(pilot, `${victim.label}: WE OWE YOU OUR LIVES`, C.green);
          victim.job = null;
          this.completeMission(m);
        } else if (m.timer <= 0) {
          m.failed = true;
          this.hear(pilot, 'missionFail');
          this.tell(pilot, 'THE DISTRESS CALL WENT QUIET', C.orange);
        }
      }
    }
  }

  /** A merchant a few thousand units off one of the pilots is jumped by raiders and calls for help: the call is theirs to answer. */
  private distressCall(): void {
    const pilot = this.pickPilot((q) => q.ship.alive && !q.berthed);
    if (!pilot) return;
    const p = pilot.ship;
    const far = (s: Ship) => Math.hypot(s.x - p.x, s.y - p.y);
    const cands = this.ships.filter((s) => s.alive && s.role === ROLE_MERCHANT && !s.escortOf && !s.job && far(s) > 1800 && far(s) < 6500 * this.layout
      && !this.stations.some((st) => st.lawful && Math.hypot(st.x - s.x, st.y - s.y) < 1700));
    if (!cands.length) return;
    const v = cands[Math.floor(this.rnd() * cands.length)];
    const threat = this.sector.def.threat;
    const n = 2 + Math.floor(this.rnd() * Math.min(2, 1 + threat * 0.5));
    const m: Mission = {
      kind: 'distress', title: `DISTRESS: ${v.label}`, sector: this.sectorIndex, giver: -1, target: -1, good: 0, qty: 0, count: n, progress: 0,
      reward: 220 + threat * 90 + n * 60, standing: 4, done: false, failed: false, side: true, race: v.race, x: v.x, y: v.y, timer: DISTRESS_TIME + Math.round((far(v) / this.layout) * (this.layout - 1) / DISTRESS_RUN),
      brief: `${v.label} IS UNDER ATTACK BY ${n} RAIDERS AND CALLING FOR HELP ON EVERY CHANNEL.`,
    };
    const a = this.rnd() * TAU;
    for (const r of this.spawnPirates(n, v.x + Math.sin(a) * 500, v.y + Math.cos(a) * 500, v)) r.job = m;
    v.job = m;
    v.lead = true;
    pilot.missions.push(m);
    if (!pilot.tracked) pilot.tracked = m;
    this.hear(pilot, 'distress');
    this.tell(pilot, `DISTRESS CALL: ${v.label}  ${bearingText(v.x - p.x, v.y - p.y)}`, C.orange);
  }

  /**
   * A ship that belonged to a side job is gone: the quarry (paid if a pilot got her, anyone in the
   * party; lost to someone else otherwise), or the ship that was calling for help.
   */
  private jobShipLost(s: Ship, byPilot: boolean): void {
    const m = s.job;
    s.job = null;
    if (!m || !s.lead || m.done || m.failed) return;
    const pilot = this.ownerOf(m);
    if (m.kind === 'hunt') {
      if (byPilot) this.completeMission(m);
      else {
        m.failed = true;
        if (!pilot) return;
        this.hear(pilot, 'missionFail');
        this.tell(pilot, `${m.name ?? 'THE QUARRY'} DIED BY ANOTHER HAND - NO BOUNTY`, C.orange);
      }
    } else if (m.kind === 'distress') {
      m.failed = true;
      if (!pilot) return;
      this.hear(pilot, 'missionFail');
      this.tell(pilot, `${s.label} WAS LOST`, C.red);
    }
  }

  /** An escorted freighter waits for her escort (the pilot who signed for her; Mara's ship for the host): off the station at the start, and whenever they fall behind. */
  private escortHolds(s: Ship, dest: Station): boolean {
    // (Mara's, in a session: whichever pilot of the party is nearest her.)
    const pilot = (s.escortOf ? this.ownerOf(s.escortOf) : null) ?? (this.coopStory && s.tag === 'vip' ? this.nearestOfParty(s) : null) ?? this.host;
    const p = pilot.ship;
    const d = p.alive && !pilot.berthed ? Math.hypot(p.x - s.x, p.y - s.y) : Infinity;
    if (s.holding) {
      if (d > 700 + p.half) return true;
      s.holding = false;
      this.hear(pilot, 'comm');
      this.tell(pilot, `${s.label}: UNDER WAY TO ${dest.def.name}. STAY CLOSE.`, C.cyan);
    }
    if (s.lagging ? d > 1500 : d > 2200) {
      if (!s.lagging) this.tell(pilot, `${s.label} IS WAITING FOR YOU`, C.orange);
      s.lagging = true;
      return true;
    }
    s.lagging = false;
    // Raiders hunt convoys: one ambush on a short run (half way), two on a long one (a third and two thirds).
    // (A convoy jump meets the same ambushes as interdictions: interdictAt. Each one springs once either way.)
    const at = this.ambushAt(s);
    if (at >= 0 && this.routeGone(s, s.x, s.y) > at) this.ambushConvoy(s, pilot, false);
    return false;
  }

  /** How far along her route (0..1) the next ambush waits for an escorted ship (-1: none left). */
  private ambushAt(s: Ship): number {
    const home = s.home, dest = s.dest;
    if (!home || !dest) return -1;
    const plan = this.escortPlan(Math.hypot(dest.x - home.x, dest.y - home.y) || 1);
    if (s.ambushes >= plan.ambushes) return -1;
    return plan.ambushes === 1 ? 0.5 : s.ambushes === 0 ? 0.33 : 0.66;
  }

  /** How far along her route an escorted ship at (x, y) would be (0 at her home, 1 at her destination). */
  private routeGone(s: Ship, x: number, y: number): number {
    const home = s.home!, dest = s.dest!;
    const total = Math.hypot(dest.x - home.x, dest.y - home.y) || 1;
    return 1 - Math.hypot(dest.x - x, dest.y - y) / total;
  }

  /** Where along a convoy jump (0..1 of the way) the next ambush pulls it out of warp (-1: it goes through clean). */
  private interdictAt(s: Ship, x0: number, y0: number, x1: number, y1: number): number {
    const at = this.ambushAt(s);
    if (at < 0) return -1;
    const N = 64;
    for (let k = 1; k <= N; k++) {
      const f = k / N;
      if (this.routeGone(s, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f) > at) return f;
    }
    return -1;
  }

  /**
   * The next ambush on an escorted ship's route springs (once: s.ambushes). Flying, the raiders come in from ahead;
   * on a convoy jump it is an interdiction: the convoy is pulled out of warp with them arriving round it.
   * Half of them go for the escort, as ever.
   */
  private ambushConvoy(s: Ship, pilot: Pilot, interdict: boolean): void {
    const home = s.home, dest = s.dest;
    if (!home || !dest) return;
    const plan = this.escortPlan(Math.hypot(dest.x - home.x, dest.y - home.y) || 1);
    s.ambushes++;
    const p = pilot.ship;
    const a = Math.atan2(dest.x - s.x, dest.y - s.y) + (this.rnd() - 0.5) * 1.2;
    // The Combine wants Mara Jane more than any raider wants a cargo: one more of them.
    const vip = s.tag === 'vip', size = plan.size + (vip ? 1 : 0);
    const classes = Array.from({ length: size }, (_, i) => (plan.heavy && i === 0 ? C_FRIGATE : C_FIGHTER));
    const gang = this.spawnPirates(size, s.x + Math.sin(a) * 1300, s.y + Math.cos(a) * 1300, s, classes);
    gang.forEach((r, i) => {
      if (i % 2 === 1) r.target = p;
      if (vip) r.label = `COMBINE INTERCEPTOR (${r.def.name})`;
      if (interdict) {
        // Dropped out of warp round the convoy, spread about her, inside the drive's mass lock.
        const b = a + (i / size) * TAU + (this.rnd() - 0.5) * 0.5, rr = 900 + this.rnd() * 300;
        r.x = clamp(s.x + Math.sin(b) * rr, 200, this.span - 200);
        r.y = clamp(s.y + Math.cos(b) * rr, 200, this.span - 200);
        r.vx = r.vy = 0;
        r.heading = Math.atan2(s.x - r.x, s.y - r.y);
      }
    });
    const who = vip ? 'COMBINE INTERCEPTORS' : 'RAIDERS';
    if (interdict) {
      this.hear(pilot, 'comm');
      this.tell(pilot, `CONVOY INTERDICTED - ${size} ${who} CLOSING`, C.red);
    } else this.tell(pilot, `${who} INBOUND: ${size} FROM THE ${compass(Math.sin(a), Math.cos(a))}`, C.red);
  }

  /** What a convoy run of this length should expect here, against the ships the party flies now. */
  escortPlan(route: number): { ambushes: number; size: number; heavy: boolean } {
    const threat = this.sector.def.threat, r = this.partyRating;
    return {
      ambushes: route > 7000 * this.layout ? 2 : 1,
      size: 1 + (threat >= 2 ? 1 : 0) + (threat >= 4 ? 1 : 0) + (r >= 2.5 ? 1 : 0) + this.partyExtra,
      heavy: threat >= 3 && r >= 2.5,
    };
  }

  /** A contract or side job is done: its owner is paid, whoever in the party did the work. */
  private completeMission(m: Mission): void {
    if (m.done) return;
    m.done = true;
    const pilot = this.ownerOf(m);
    if (!pilot) return;
    pilot.credits += m.reward;
    // (An interlude between chapters counts the jobs Razz finishes.)
    if (this.storyParty().includes(pilot)) this.story.noteJob();
    const race = m.race ?? this.stations[m.giver]?.def.race;
    if (race !== undefined) this.adjustStanding(pilot, race, m.standing, '');
    this.hear(pilot, 'missionDone');
    this.tell(pilot, `${m.side ? 'JOB DONE' : 'CONTRACT COMPLETE'}  +${m.reward} CR`, C.gold);
  }

  private pruneMissions(pilot: Pilot): void {
    for (let i = pilot.missions.length - 1; i >= 0; i--) {
      const gone = pilot.missions[i];
      if (!gone.done && !gone.failed) continue;
      pilot.missions.splice(i, 1);
      // Whatever belonged to it is on its own now.
      for (const s of this.ships) {
        if (s.escortOf === gone) s.escortOf = null;
        if (s.job === gone) s.job = null;
      }
      for (const w of this.wrecks) if (w.job === gone) w.job = null;
      for (let k = this.pickups.length - 1; k >= 0; k--) if (this.pickups[k].job === gone) this.pickups.splice(k, 1);
    }
    // The HUD moves on to the next thing on the books.
    if (pilot.tracked && !pilot.missions.includes(pilot.tracked)) pilot.tracked = pilot.missions.find((q) => !q.done && !q.failed) ?? null;
  }

  /** Put the HUD's second waypoint on one of a pilot's jobs (or take it off). */
  track(pilot: Pilot, m: Mission | null): void {
    pilot.tracked = m && pilot.missions.includes(m) ? m : null;
  }

  adjustStanding(pilot: Pilot, race: number, delta: number, reason: string): void {
    const before = pilot.standing[race];
    const after = clamp(before + delta, -100, 100);
    pilot.standing[race] = after;
    if (before > -50 && after <= -50) this.tell(pilot, `${RACES[race].name} NOW HOSTILE${reason ? '  ' + reason : ''}`, C.red);
    else if (before <= -50 && after > -50) this.tell(pilot, `${RACES[race].name} NO LONGER HOSTILE`, C.green);
    else if (before < 50 && after >= 50) this.tell(pilot, `${RACES[race].name} NOW ALLIED`, C.green);
  }

  /** Right mouse button: select the ship nearest the cursor (or clear the selection). */
  selectAt(pilot: Pilot, x: number, y: number): void {
    let best: Ship | null = null, bd = Infinity;
    for (const list of [this.ships, this.wrecks])
      for (const s of list) {
        if (s === pilot.ship || !s.alive || s.stowed || this.veiled(s) === 2) continue;
        const d = this.hullDist(s, x, y);
        if (d < bd) { bd = d; best = s; }
      }
    this.pick(pilot, best && bd < 70 + pilot.ship.length * 0.2 ? best : null);
  }

  /** T: the next ship in reach to target, nearest first (hostile ones before the rest), and round again after the last. */
  cycleTarget(pilot: Pilot): void {
    const p = pilot.crewOf ?? pilot.ship, reach = 3000 + p.length;
    const near = (s: Ship): number => Math.hypot(s.x - p.x, s.y - p.y);
    const list = this.ships.filter((s) => s !== pilot.ship && s !== p && s.alive && !s.stowed && this.veiled(s) !== 2 && near(s) < reach);
    const order = (s: Ship): number => near(s) + (this.hostile(p, s) ? 0 : 1e6);
    list.sort((a, b) => order(a) - order(b));
    const i = pilot.selected ? list.indexOf(pilot.selected) : -1;
    this.pick(pilot, list.length ? list[(i + 1) % list.length] : null);
  }

  /** A pilot's target is now this ship (or none): a lock they held on another lets go (a guest's pick comes this way too). */
  pick(pilot: Pilot, s: Ship | null): void {
    pilot.selected = s;
    this.tutorial?.picked(pilot, s);
    if (pilot.lock && s !== pilot.lock) { this.hear(pilot, 'lockLost'); pilot.lock = pilot.lockOn = null; pilot.lockT = 0; }
  }

  /** Razz (the host) answered a contact on the comms channel; some replies carry consequences. */
  chooseReply(i: number): void {
    const c = this.story.choose(i);
    if (!c) return;
    const pilot = this.host;
    // (In a session the party answered together: every pilot is paid and every pilot's standing moves, a
    // guest once per campaign: storyPayees.)
    const beatId = this.story.playing?.id ?? this.story.id;
    const payees = (c.credits ?? 0) > 0 || c.standing ? this.storyPayees(`${beatId}:${c.text}`) : [];
    if (c.credits && c.credits > 0) this.payStory(payees, c.credits, c.credits >= 1000 ? 'PAYMENT FROM THE CONTACT' : 'ADVANCE FROM THE CONTACT');
    else if (c.credits) {
      // A payment (the reply is offered only when Razz can make it).
      pilot.credits = Math.max(0, pilot.credits + c.credits);
      this.hear(pilot, 'credits');
      this.tell(pilot, `PAID ${-c.credits} CR`, C.orange);
    }
    if (c.standing) {
      const [race, delta] = c.standing;
      for (const q of payees) {
        this.adjustStanding(q, race, delta, '');
        this.tell(q, `${RACES[race].name} STANDING ${delta > 0 ? '+' : ''}${delta}`, delta > 0 ? C.green : C.orange);
      }
    }
  }

  // ---- the story in a session (docs/coop-story.md; game/coopStory.ts counts the votes)

  /** The pilot of the party in flight nearest a ship (null: none in flight). */
  nearestOfParty(s: Ship): Pilot | null {
    let best: Pilot | null = null, bd = Infinity;
    for (const q of this.storyParty()) {
      if (!q.ship.alive || q.berthed) continue;
      const d = Math.hypot(q.ship.x - s.x, q.ship.y - s.y);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  /**
   * Every pilot of the party is shot down (waiting to respawn) at once. (A pilot aboard a boarded ship, or down
   * in the hive, is still in the fight on foot, their own ship shot away or not.)
   */
  partyDown(): boolean {
    return this.storyParty().every((q) => !q.boarding && (!q.ship.alive || q.deadTimer > 0));
  }

  /**
   * Who a story payout goes to: the party. In a session a guest is paid each payout of the campaign once (by
   * `key`, kept with their purse: PilotSave.storyPaid). The host's purse is the session save's, so a loaded save
   * that replays a beat pays the host again, as alone; a guest who came back with a newer purse of their own
   * (World.welcome: the copy their machine kept) already has it, and one who came back as the save had them has not.
   */
  storyPayees(key?: string): Pilot[] {
    const party = this.storyParty();
    if (!this.coopStory || !key) return party;
    const k = `${this.story.campaign}:${key}`;
    return party.filter((q) => {
      if (q === this.host) return true;
      if (q.storyPaid.includes(k)) return false;
      q.storyPaid.push(k);
      if (q.storyPaid.length > STORY_PAID_MAX) q.storyPaid.splice(0, q.storyPaid.length - STORY_PAID_MAX);
      return true;
    });
  }

  /** The pilots the story's party is: everyone flying in the session (Razz alone in single player). */
  storyParty(): Pilot[] {
    return this.coopStory ? this.pilots.filter((q) => !q.auto) : [this.host];
  }

  /** Whether the campaign's cloud-skimmer field contributes to ship rating. */
  storySkimmer(): boolean {
    return this.campaignRuns() ? this.story.hasKey('skimmer')
      : this.story.complete && this.story.flags.has(keyFlag('skimmer'));
  }

  storyRating(): number {
    const skimmer = this.storySkimmer();
    return this.storyParty().reduce((sum, pilot) => sum + rating(loadoutOf(pilot.ship, skimmer)), 0);
  }

  storyCrew(): string[] {
    return this.storyParty().filter((q) => q !== this.host).map((q) => q.name);
  }

  storyLook(): 'm' | 'f' {
    return this.host.razzLook ?? 'm';
  }

  storyRace(): number {
    return this.host.ship.race;
  }

  /** A pilot picks a reply on the channel: in a session a vote (a guest's goes to the host), else Razz's answer. */
  storyPick(pilot: Pilot, i: number): void {
    if (this.mirror) this.story.choose(i);
    else if (this.coop) this.coop.vote(pilot, i);
    else this.chooseReply(i);
  }

  /** In a session: this pilot has picked a reply in the vote on the channel now (a guest's screen knows its own pick at once). */
  storyVoted(pilot: Pilot): boolean {
    const st = this.story;
    if (!this.multiplayer || !st.choosing) return false;
    if (this.mirror && pilot === this.local && st.votedOn === st.serial) return true;
    return !!st.coop?.votes.some((v) => v[0] === pilot.id);
  }

  /**
   * The comms has this pilot's helm and keys: a reply to pick. Alone, until it is said; in a session only until
   * they have picked (the party's count can take a while, and nothing stops for it).
   */
  storyPicking(pilot: Pilot): boolean {
    return this.story.choosing && !this.storyVoted(pilot);
  }

  /**
   * A pilot moves the channel on (ENTER): any pilot of the party may. A guest's own screen finishes the line
   * first and then asks for the next, naming the line it saw (`serial`): one already moved on is not moved again.
   */
  storyNext(pilot: Pilot, remote = false, serial = -1): void {
    const st = this.story;
    if (this.mirror) { st.advance(); return; }
    if (!this.storyParty().includes(pilot)) return;
    if (remote) {
      // (A guest's ask names the line they saw: one that names no line, or another, moves nothing.)
      if (st.line < 0 || !Number.isInteger(serial) || serial !== st.serial) return;
      st.chars = Math.max(st.chars, st.text.length);
    }
    st.advance();
  }

  /** A pilot hails the contact of a decisive beat that waits (ENTER in flight): the ready check comes again. */
  storyHail(pilot: Pilot): boolean {
    if (!this.mirror && !this.storyParty().includes(pilot)) return false;
    return pilot.ship.alive && this.story.hail();
  }

  /** CONTINUE THE STORY (the journal, in an interlude): in a session, a vote of the party. */
  storyContinue(pilot: Pilot): boolean {
    if (this.coop) return this.coop.goOn(pilot);
    return this.story.side ? this.story.leaveSide() : this.story.continueStory();
  }

  /** Whether the host pilot cannot dock at a named station of a sector now (a side episode that ends there is not offered). */
  storyBarred(name: string, sector = 0): boolean {
    const st = this.stations.find((q) => q.def.name === name);
    if (st && this.sectorIndex === sector) return this.dockBarred(st) || (st.lawful && this.host.standing[st.def.race] <= -50);
    const def = SECTORS[sector]?.stations.find((q) => q.name === name);
    if (!def) return false;
    if (def.name === 'GLASSWAKE ARCHIVE' && !this.keyHeld('clearance')) return true;
    return def.type !== ST_DEN && this.host.standing[def.race] <= -50;
  }

  /** The story as a session's host tells its guests: its record, and its channel with the story's ships' tags. Null: no story. */
  storyWire(): { rec: StoryRecord; chan: StoryChannel } | null {
    if (!this.coopStory || !this.story.active) return null;
    const tags: [number, string][] = [];
    for (const s of this.ships) if (s.alive && s.tag && !s.pilot) tags.push([s.inst.id, s.tag]);
    return { rec: this.story.record(), chan: this.story.channel(tags) };
  }

  /**
   * A guest, each frame and as the host's channel comes: the story's ships here take their tags (the HUD's
   * markers and Mara's convoy read them). Mara's LANTERN is bound where the host's is (her `dest` is not on the
   * wire): the guest's own nav menu then offers the convoy jump, as it does for a contract's freighter.
   */
  mirrorStoryTags(): void {
    const tags = new Map(this.story.wiredTags);
    for (const s of this.ships) {
      if (s.pilot) continue;
      s.tag = tags.get(s.netId) ?? '';
      if (s.tag === 'vip' && !s.dest) s.dest = this.stations.find((q) => q.def.name === MARA_TO) ?? null;
    }
  }

  // ------------------------------------------------------------------------------------------
  // StoryHost
  // ------------------------------------------------------------------------------------------

  /** How much more of a story ship there is for the party (1 alone: PARTY_HULL more for each pilot beyond the first). */
  get storyScale(): number {
    return 1 + PARTY_HULL * Math.max(0, this.storyParty().length - 1);
  }

  /** A story ship made tougher for the party (hull and shield, as they stand: a shield that is out stays out; nothing alone). */
  private scaleStoryShip(s: Ship): void {
    const k = this.storyScale;
    if (k === 1) return;
    s.hull = Math.round(s.hull * k);
    s.hullMax = Math.round(s.hullMax * k);
    s.shield = Math.round(s.shield * k);
    s.shieldMax = Math.round(s.shieldMax * k);
  }

  /**
   * A beat's ships come for the host (the story is theirs); in a session they are tougher for the party
   * (storyScale), and as many fighters again as an encounter adds for the pilots beyond the first
   * (partyExtra) come with them, after the other pilots (tagged PARTY_TAG: they withdraw with the beat's own).
   */
  spawnStoryShips(kind: Spawn): boolean {
    const ok = this.spawnStoryKind(kind);
    if (ok && this.coopStory && (kind === 'tail' || kind === 'enforcers' || kind === 'hauler' || kind === 'pirates' || spawnTag(kind) === 'boss')) {
      const others = this.storyParty().filter((q) => q !== this.host && q.ship.alive);
      // (Those still about from the last wave count: never more than partyExtra at once.)
      const h = this.host.ship, n = this.partyExtra - this.ships.filter((s) => s.alive && s.tag === PARTY_TAG).length;
      if (kind === 'pirates' && n > 0) {
        const foe = this.story.playing?.foe;
        const anchor = this.ships.find((s) => s.alive && s.tag === 'pirates') ?? h;
        this.spawnPirates(n, anchor.x, anchor.y, h).forEach((s, i) => {
          s.tag = PARTY_TAG;
          // (Named apart: only the counted ships carry the beat's foe label.)
          if (foe) s.label = `${foe} WING`;
          s.committed = true;
          s.target = others.length ? others[i % others.length].ship : h;
        });
      } else for (let i = 0; i < n; i++) {
        const a = this.rnd() * TAU, d = 1300 + i * 140;
        const s = this.placeShip(this.makeShip(R_HELIOS, C_FIGHTER, ROLE_PIRATE), h.x + Math.sin(a) * d, h.y + Math.cos(a) * d, 0);
        // (Not the beat's own: named apart from the shadow, and no objective's colour on the radar, map or HUD: storyMark.)
        s.tag = PARTY_TAG;
        s.label = kind === 'tail' ? 'SHADOW ESCORT (FIGHTER)' : 'COMBINE ESCORT (FIGHTER)';
        s.committed = true;
        s.target = others.length ? others[i % others.length].ship : h;
      }
    }
    return ok;
  }

  private spawnStoryKind(kind: Spawn): boolean {
    const p = this.host.ship;
    const at = (d: number) => {
      const a = this.rnd() * TAU;
      return [p.x + Math.sin(a) * d, p.y + Math.cos(a) * d];
    };
    if (kind === 'tail') {
      const [x, y] = at(1100);
      const s = this.placeShip(this.makeShip(R_HELIOS, C_FIGHTER, ROLE_PIRATE), x, y, 0);
      s.tag = 'tail';
      s.label = 'SHADOW (UNKNOWN)';
      s.target = p;
      this.scaleStoryShip(s);
    } else if (kind === 'enforcers') {
      // In waves: the two fighters (one at a time on EASY and NORMAL, together on HARD and ACE: difficulty.ts
      // pack), then (once they are down) the frigate; on ACE a fighter rides with her (untagged: she does not
      // count toward the three). Sent in again where a wave left off (keepStoryFight).
      if (this.surface || this.trench.active) return false;
      const k = this.story.kills;
      const wave: number[] = k < 2 ? Array(Math.min(2 - k, Math.max(1, this.diff.pack))).fill(C_FIGHTER) : [C_FRIGATE];
      wave.forEach((cls, i) => {
        const [x, y] = at(1200 + i * 160);
        const s = this.placeShip(this.makeShip(R_HELIOS, cls, ROLE_PIRATE), x, y, 0);
        s.tag = 'enforcer';
        s.label = `COMBINE ENFORCER (${s.def.name})`;
        s.target = p;
        // (Cheap enforcers, as Halvarn says: lighter than their class on the easier levels, difficulty.ts enfHull.)
        s.hullMax = s.hull = Math.round(s.hullMax * this.diff.enfHull);
        s.shieldMax = s.shield = Math.round(s.shieldMax * this.diff.enfHull);
        this.scaleStoryShip(s);
      });
      if (k >= 2 && this.diff.escort) {
        const [x, y] = at(1400);
        const e = this.placeShip(this.makeShip(R_HELIOS, C_FIGHTER, ROLE_PIRATE), x, y, 0);
        e.label = 'COMBINE ESCORT (FIGHTER)';
        // (Tagged so she withdraws with the rest on a retry and leaves once the fight is over; not an enforcer: she does not count.)
        e.tag = 'escort';
        e.committed = true;
        e.target = p;
      }
      this.say(k < 2 ? `WARNING: COMBINE ENFORCERS INBOUND - ${wave.length} FIGHTER${wave.length > 1 ? 'S' : ''}` : 'SECOND WAVE: COMBINE FRIGATE INBOUND', C.red);
    } else if (kind === 'hauler') {
      // The Combine's hauler with the cache core aboard, and a fighter riding shotgun.
      const [x, y] = at(1500);
      const s = this.placeShip(this.makeShip(R_HELIOS, C_FREIGHTER, ROLE_PIRATE), x, y, 0);
      s.tag = 'hauler';
      s.label = 'BRIGHTLINE HAULER';
      s.hullMax = s.hull = Math.round(s.hullMax * 1.5);
      s.target = p;
      this.scaleStoryShip(s);
      const [ex, ey] = at(1300);
      const e = this.placeShip(this.makeShip(R_HELIOS, C_FIGHTER, ROLE_PIRATE), ex, ey, 0);
      e.label = 'COMBINE ESCORT (FIGHTER)';
      e.target = p;
    } else if (kind === 'swarm' || kind === 'brood') {
      // Bugs, on a hive world only: a swarm coming for Razz, or the broodmother out of the cloud at the hive's mouth.
      const hive = this.surface?.def.hive;
      if (!hive) return false;
      if (kind === 'swarm') {
        const [x, y] = at(1300);
        for (const s of this.bugs.spawnSwarm(Math.round(10 * Math.min(1.4, this.bugs.scale.count)), x, y, false, p).members) s.tag = 'swarm';
      } else {
        // (She may be up already, risen over the hive as Razz flew near: then she is the one.)
        const up = this.ships.find((s) => s.alive && s.fauna?.kind === K_BROOD);
        if (up) up.tag = 'brood';
        else this.bugs.spawnBrood(hive.x, hive.y).tag = 'brood';
      }
    } else if (kind === 'pirates') {
      // A side episode's pirate pack: generated like the sector's bounty raiders, placed off the target station.
      const b = this.story.playing;
      if (!b || this.surface || this.trench.active || (b.sector !== undefined && this.sectorIndex !== b.sector)) return false;
      const have = this.ships.filter((s) => s.alive && s.tag === 'pirates').length;
      const need = Math.max(0, (b.amount ?? 1) - this.story.kills - have);
      const st = b.target ? this.stations.find((q) => q.def.name === b.target) : undefined;
      const base = st ? (() => {
        const a = Math.atan2(p.x - st.x, p.y - st.y), d = st.dockRange + 1750;
        return { x: clamp(st.x + Math.sin(a) * d, 1500, this.span - 1500), y: clamp(st.y + Math.cos(a) * d, 1500, this.span - 1500) };
      })() : (() => { const [x, y] = at(1300); return { x, y }; })();
      for (const s of this.spawnPirates(need, base.x, base.y, p)) {
        s.tag = 'pirates';
        if (b.foe) s.label = b.foe;
      }
    } else if (kind === 'vip') {
      // Mara Jane's ship holds off Kestrel Haven until her escort joins her, then runs for Shipyard Delta.
      const from = this.stations.find((q) => q.def.name === MARA_FROM), to = this.stations.find((q) => q.def.name === MARA_TO);
      if (this.sectorIndex !== 0 || !from || !to) return false;
      const a = Math.atan2(to.x - from.x, to.y - from.y);
      const off = from.inst.model.radius * from.inst.scale + 170;
      const f = this.placeShip(this.makeShip(R_HELIOS, C_FREIGHTER, ROLE_MERCHANT), from.x + Math.sin(a) * off, from.y + Math.cos(a) * off, a);
      f.tag = 'vip';
      f.label = 'LANTERN (MARA JANE)';
      f.home = from;
      f.dest = to;
      f.holding = true;
      f.hullMax = f.hull = Math.round(f.hullMax * 1.8);
      f.shieldMax = f.shield = Math.round(f.shieldMax * 1.8);
    } else {
      // (Not while the party is still in the Seam: the Ashgrave comes out once the Spindle has thrown them clear.)
      // (Nor down on a planet; and in Last Stand, only in the Maw.)
      if (this.trench.active || this.surface) return false;
      const b = this.story.playing;
      if (b?.sector !== undefined && this.sectorIndex !== b.sector) return false;
      const [x, y] = at(3600);
      // The Seam's Bellows hit burned her shield generators: they are out as she comes (the boarding window),
      // unless she is coming back to a fight she left (a surface trip: keepStoryFight), hurt as she was.
      const kept = this.bossKept;
      const s = this.placeAshgrave(x, y, 0, kind === 'boss' && !kept && this.story.flags.has('trench_run:ok') && b?.id === 'ashgrave');
      // Both Last Stand ships use the old reckoning's tuning, even when returning to a fight.
      if (b?.id !== 'ashgrave' || kind === 'flagship') this.patchAshgrave(s);
      if (kind === 'flagship') s.label = SOVEREIGN_DAWN;
      this.scaleStoryShip(s);
      if (kept) { s.hull = Math.max(1, Math.round(s.hullMax * kept.hull)); s.shield = Math.round(s.shieldMax * kept.shield); }
      s.target = p;
      this.say(kept ? `${bossName(s)} HAS FOUND YOU AGAIN` : `WARNING: CAPITAL SHIP INBOUND - ${kind === 'flagship' ? SOVEREIGN_DAWN : 'ASHGRAVE'}`, C.red);
      if (this.bellowsT > 0) this.say(`HER SHIELDS ARE OUT FOR ${Math.round(this.bellowsT)} SECONDS - BOARD HER: CLOSE, SLOW, ALONGSIDE`, C.orange);
      this.spawnAllies(s);
    }
    return true;
  }

  /** Seconds until a story fight's missing ships are sent in (-1: not counting), and the beat attempt it counts for. */
  private keepT = -1;
  private keepKey = '';
  /** Seconds Razz's allies have had nothing left to fight for (they head home at 20). */
  private alliesT = 0;

  /**
   * A story fight under way stays a fight. Whatever cleared its ships without settling it (a trip down to a
   * planet's surface and back, a jump that left them behind) they are sent in again a few seconds after Razz
   * is back in open space; the enforcers' next wave comes the same way once the last is down. The Ashgrave
   * comes back as hurt as she left. (Gates already bring pursuers along: loadSector.) Also runs the Bellows'
   * window: the Ashgrave's shields held down until it closes.
   */
  private keepStoryFight(dt: number): void {
    const st = this.story, b = st.playing;
    const key = b ? `${b.id}:${st.retries}` : '';
    if (key !== this.keepKey) {
      this.keepKey = key; this.bossKept = null; this.keepT = -1;
      // (A new beat, or a retry: a window still open on a living Ashgrave is the one she just came out with.)
      if (!this.bellowsShip?.alive) { this.bellowsT = 0; this.bellowsShip = null; }
    }
    if (this.bellowsT > 0) {
      this.bellowsT -= dt;
      const s = this.bellowsShip;
      if (s?.alive) { s.shield = 0; s.shieldDelay = Math.max(s.shieldDelay, this.bellowsT); }
      if (this.bellowsT <= 0) {
        this.bellowsShip = null;
        if (s?.alive) this.say("THE ASHGRAVE'S SHIELD GENERATORS ARE BACK UP", C.orange);
      }
    }
    // The fight they came for is over (won, given up, or the story moved on): allies head home after a while,
    // and the enforcers' escort fighter leaves with the rest of Halvarn's people.
    if (b?.trigger !== 'boss' && this.ships.some((s) => s.alive && s.tag === 'ally')) {
      this.alliesT += dt;
      if (this.alliesT > 20) { this.alliesT = 0; this.storyDismiss('ally'); this.say('YOUR ALLIES HEAD HOME', C.green); }
    } else this.alliesT = 0;
    if (b?.spawn !== 'enforcers' && this.ships.some((s) => s.alive && s.tag === 'escort')) this.storyDismiss('escort');
    // (The party's extra fighters go with the fight they came for: won, lost, retried or moved on.)
    if (!st.fighting && this.ships.some((s) => s.alive && s.tag === PARTY_TAG)) this.storyDismiss(PARTY_TAG);
    // (A side episode's pack stays in its own sector, and so do its extras: they never fight where the party has gone on.)
    const sb = st.sideBeat;
    if (sb?.spawn === 'pirates' && sb.sector !== undefined && this.sectorIndex !== sb.sector && this.ships.some((s) => s.alive && s.tag === PARTY_TAG)) this.storyDismiss(PARTY_TAG);
    const kind = st.currentSpawn;
    if (!kind || !st.fighting) return;
    const tag = spawnTag(kind);
    if (kind !== 'tail' && kind !== 'enforcers' && kind !== 'hauler' && kind !== 'pirates' && tag !== 'boss') return;
    if (kind === 'pirates' && (st.kills >= (b?.amount ?? 1) || (b?.sector !== undefined && this.sectorIndex !== b.sector))) return;
    const here = this.ships.find((s) => s.alive && s.tag === tag);
    if (here) {
      if (tag === 'boss') this.bossKept = { hull: here.hull / here.hullMax, shield: here.shieldMax ? here.shield / here.shieldMax : 0 };
      this.keepT = -1;
      return;
    }
    // (They come for the host, the story's own pilot, in a session too: once the host is in open space.)
    if (this.surface || this.trench.active || !this.storyInFlight(this.host)) return;
    // (The enforcers' next wave gives Razz ten seconds' breath: the shields come back.)
    if (this.keepT < 0) this.keepT = kind === 'enforcers' && st.kills > 0 ? ENFORCER_GAP : 4;
    this.keepT -= dt;
    if (this.keepT < 0 && this.spawnStoryShips(kind)) this.keepT = -1;
  }

  /** The boss's hull and shields (shares) when last seen in this beat. */
  private bossKept: { hull: number; shield: number } | null = null;

  /**
   * Razz's allies (story.ts ALLIES, by the flags the route earned) come in with the Ashgrave, unless they are
   * here already: lawful ships, after her, tagged 'ally' (they withdraw when Razz is shot down: storyRetry).
   */
  private spawnAllies(boss: Ship): void {
    if (this.ships.some((s) => s.alive && s.tag === 'ally')) return;
    const p = this.host.ship;
    const race: Record<string, number> = { reyes: R_HELIOS, reyes_one: R_HELIOS, mara: R_OSSAR, deacon: R_MORVAK, tallow: R_MORVAK };
    let n = 0;
    for (const a of storyAllies(this.story.flags).allies) {
      for (const kind of a.ships) {
        const ang = this.rnd() * TAU, d = 500 + n * 90;
        const s = this.placeShip(this.makeShip(race[a.id] ?? R_HELIOS, kind === 'frigate' ? C_FRIGATE : C_FIGHTER, ROLE_PATROL), p.x + Math.sin(ang) * d, p.y + Math.cos(ang) * d, p.heading);
        s.tag = 'ally';
        s.label = a.ships.length > 1 ? `${a.name} ${kind.toUpperCase()}` : a.name;
        s.committed = true;
        s.target = boss;
        n++;
      }
      this.say(`${a.name} IS WITH YOU`, C.green);
    }
  }

  storyDocked(name: string): boolean {
    return this.storyParty().some((q) => q.docked?.def.name === name);
  }

  distanceTo(name: string, kind: 'station' | 'planet'): number {
    // In a session the party meets an arrival: the nearest pilot in flight counts (a pilot docked there is there).
    if (this.coopStory) {
      let best = Infinity;
      for (const q of this.storyParty()) {
        if (kind === 'station' && q.docked?.def.name === name) return 0;
        if (q.ship.alive && q.deadTimer <= 0) best = Math.min(best, this.distanceFrom(q.ship, name, kind));
      }
      return best;
    }
    if (kind === 'station' && this.host.docked?.def.name === name) return 0;
    return this.distanceFrom(this.host.ship, name, kind);
  }

  private massiveWreckTarget(name: string): Ship | undefined {
    const sector = this.story.playing?.sector ?? 0;
    if (this.sectorIndex !== sector || !MASSIVE_WRECKS.some((m) => m.sector === sector && m.name === name)) return;
    return this.wrecks.find((w) => w.massive && w.label === `WRECK OF THE ${name}`);
  }

  /**
   * Distance from a ship to a station's docking ring (from her keel, as the dock range is: a big hull is there once
   * her bow is), a wreck or a planet's approach.
   */
  private distanceFrom(p: Ship, name: string, kind: 'station' | 'planet'): number {
    if (kind === 'station') {
      const st = this.stations.find((s) => s.def.name === name);
      if (st) return Math.max(0, this.keelDist(p, st.x, st.y) - st.dockRange);
      const wreck = this.massiveWreckTarget(name);
      return wreck ? this.hullDist(wreck, p.x, p.y) : Infinity;
    }
    // (From a beat played elsewhere, the planet is in its own sector: from any other, it is out of reach.)
    const b = this.story.playing;
    if (b?.sector !== undefined && b.target === name && parentSector(this.sectorIndex) !== b.sector) return Infinity;
    // On the planet's own surface, Razz is as near as can be.
    if (surfaceDefOf(this.sectorIndex)?.planet === name) return -1;
    const pl = this.sector.planets.find((q) => q.name === name);
    return pl ? Math.hypot(pl.x - p.x, pl.y - p.y) - (pl.r + 380) : Infinity;
  }

  /** A beat's pay (or a contact's): every pilot of the party gets all of it (a guest once per payout: storyPayees). */
  storyReward(credits: number, text: string, key?: string): void {
    this.payStory(this.storyPayees(key), credits, text);
  }

  private payStory(payees: Pilot[], credits: number, text: string): void {
    for (const pilot of payees) {
      pilot.credits += credits;
      this.hear(pilot, text.startsWith('OBJECTIVE') ? 'objective' : 'credits');
      this.tell(pilot, `${text}  +${credits} CR`, C.gold);
    }
  }

  storyFailed(text: string): void {
    for (const q of this.storyParty()) {
      this.hear(q, 'missionFail');
      this.tell(q, text, C.red);
    }
  }

  /** A failed beat's ships leave: they jump out in a flash (a tail that got away, a flagship that ran). */
  storyDismiss(tag: string): void {
    for (const s of this.ships) {
      if (!s.alive || s.pilot || s.tag !== tag) continue;
      // (A bug does not jump out: it just stops being the story's.)
      if (s.fauna) { s.tag = ''; continue; }
      s.alive = false;
      for (const pilot of this.pilots) if (pilot.lock === s) pilot.lock = null;
      for (let k = 0; k < 30; k++) {
        const a = this.rnd() * TAU, v = 40 + this.rnd() * 160;
        this.particles.spawn(s.x, s.y, s.z, Math.sin(a) * v, Math.cos(a) * v, (this.rnd() - 0.5) * 60, 0.5 + this.rnd() * 0.6, 3 + s.length / 40, SALVAGE, 0, 1.2);
      }
      sfx('warpJump', { x: s.x, y: s.y, size: s.length });
    }
  }

  /** A decisive beat goes back to waiting for Razz: its ships have withdrawn (storyDismiss), and so do Razz's allies. */
  storyRetry(text: string): void {
    for (const q of this.storyParty()) {
      this.hear(q, 'missionFail');
      this.tell(q, text, C.orange);
    }
    this.storyDismiss('ally');
    this.storyDismiss('escort');
    this.storyDismiss(PARTY_TAG);
  }

  /**
   * Razz is alive and in flight (not in port, not docking, not boarding, not dead): the contact calls then. In a
   * session, any pilot of the party in flight (the party back in flight after a retry is asked again).
   */
  storyFlying(): boolean {
    return this.storyParty().some((q) => this.storyInFlight(q));
  }

  private storyInFlight(pilot: Pilot): boolean {
    return pilot.ship.alive && pilot.deadTimer <= 0 && !pilot.docked && !pilot.boarding && pilot.dockSeq.phase === 0;
  }

  /** The kind of hull Razz flies now (for lines that mention it). */
  storyHull(): 'shuttle' | 'fighter' | 'transport' | 'warship' {
    const c = this.host.ship.cls;
    return c >= C_FRIGATE ? 'warship' : c === C_FIGHTER ? 'fighter' : c === C_SHUTTLE ? 'shuttle' : 'transport';
  }

  /** Story clocks run while the host is in flight, not in port or aboard a boarded ship (in a session: while any pilot of the party is). */
  storyClock(): boolean {
    return this.storyParty().some((pilot) => !pilot.docked && !pilot.boarding && pilot.dockSeq.phase === 0);
  }

  funds(): number {
    return this.host.credits;
  }

  /** Fitted upgrade levels and full repairs, measured for the least equipped pilot in the story party. */
  storyKit(): { upgrades: number; repaired: boolean } {
    let upgrades = Infinity, repaired = true;
    for (const q of this.storyParty()) {
      const p = q.ship;
      const systems = p.upgrades.reduce((a, b) => a + b, 0);
      const guns = q.hardpoints().reduce((n, h) => n + Math.max(0, (h.fit?.tier ?? 1) - 1), 0);
      upgrades = Math.min(upgrades, systems + guns);
      repaired &&= p.hull >= p.hullMax;
    }
    return { upgrades, repaired };
  }

  /** What an interlude counts as earned: the party's credits together (in single player, Razz's). */
  partyFunds(): number {
    let sum = 0;
    for (const q of this.storyParty()) sum += q.credits;
    return sum;
  }

  /**
   * In an interlude between chapters, the contract board leans toward the story: one delivery and one bounty
   * (the existing kinds, as generated) are put up by the next contact's people, and pay half again. Only
   * offers not yet taken; a board is marked once per interlude (its words name who put them up).
   */
  interludeOffers(missions: Mission[]): void {
    const d = this.story.interlude;
    if (!d || this.mirror) return;
    const tag = `${d.offer.who}: `;
    if (missions.some((m) => m.title.startsWith(tag))) return;
    for (const kind of ['deliver', 'bounty'] as const) {
      const m = missions.find((q) => q.kind === kind && !q.brief && !this.missionTargetBarred(q));
      if (!m) continue;
      m.reward = Math.round((m.reward * INTERLUDE_PAY) / 10) * 10;
      m.title = tag + m.title;
      m.brief = kind === 'deliver' ? d.offer.deliver : d.offer.bounty;
    }
  }

  /** Whether the Spindle's ward is up (drawn as a shimmer over the hull in space): until the Bellows is hit. */
  spindleWardUp(): boolean {
    return !this.trench.wardDown && !this.story.flags.has('trench_run:ok');
  }

  /**
   * Whether the Spindle takes visitors: while the story's beat is the Seam, or in a world without a story
   * (a session's sandbox) where it is always there to fly. (The flight sim's page and the console drop a
   * pilot straight in: practiceTrench.)
   */
  spindleWanted(): boolean {
    if (this.tutorial) return false;
    // (A decisive beat: once Razz has told Locke READY.)
    return !this.story.active || (this.story.current?.trigger === 'trench' && this.story.ready);
  }

  /**
   * Into the Seam at once, without the descent (the flight sim's page, the console's `razz.trench()`): the
   * party at its mouth, the run started. A practice run settles no story unless the story is at the Seam.
   */
  practiceTrench(): void {
    if (this.mirror) return;
    this.descent.phase = 0;
    this.loadSector(TRENCH_SURFACE, false);
    const sd = surfaceDefOf(TRENCH_SURFACE)!;
    this.pilots.forEach((q, k) => {
      const p = q.ship, row = Math.ceil(k / 2), side = k === 0 ? 0 : (k % 2 ? 1 : -1) * row * 90;
      p.alive = true;
      p.x = sd.descent.x + side; p.y = sd.descent.y - row * 120;
      p.heading = 0; p.vx = 0; p.vy = 60; p.angVel = 0; p.z = 0;
      p.inst.scale = p.scale;
    });
    this.trench.practice = this.story.current?.trigger !== 'trench';
  }

  /** The Spindle's rim guns' shots belong to this (never in the world's list, so nothing can hit it). */
  private trenchGun: Ship | null = null;
  private gunnerShip(): Ship {
    if (!this.trenchGun) {
      const g = this.makeShip(R_HELIOS, C_FIGHTER, ROLE_PIRATE);
      g.inst.id = TRENCH_GUN_ID;
      g.label = "THE SPINDLE'S RIM GUNS";
      g.alive = true;
      this.trenchGun = g;
    }
    return this.trenchGun;
  }

  /** Where the current objective points (for the HUD waypoint), or null. */
  objectivePos(): { x: number; y: number; label: string } | null {
    if (this.tutorial) return this.tutorial.target();
    // In the Seam: down it to the Bellows.
    if (this.trench.active && this.trench.phase === TR_RUN) {
      // With Corwin's recorder aboard, the nav marks his line: the way through the next barrier, then the Bellows.
      if (this.story.flags.has('hive:proof') && this.story.current?.trigger === 'trench') {
        // (The next barrier ahead of the pilot this machine shows: a guest's own, in a session.)
        const p = this.local.ship;
        const next = this.trench.layout.barriers.filter((q) => q.y > p.y + 40 && q.kind === 'plate').sort((a, c) => a.y - c.y)[0];
        if (next) return { x: (next.gap[0] + next.gap[1]) / 2, y: next.y, label: "CORWIN'S LINE" };
      }
      return { x: TRENCH_X, y: WELL_Y, label: 'THE BELLOWS' };
    }
    const b = this.story.playing;
    if (!b) return null;
    if (b.trigger === 'trench') {
      // The Spindle, lying in GRAXIS's ring (from any other sector, by the gate home).
      if (this.sectorIndex === 0) {
        const f = spindleFrame();
        return f ? { x: f.cx, y: f.cy, label: 'THE SPINDLE (GRAXIS RING)' } : null;
      }
      return this.surface ? null : { x: this.gate.x, y: this.gate.y, label: 'GATE TO ORIGIN REACH' };
    }
    if (b.sector !== undefined && b.target) {
      const here = this.sectorIndex, sd = surfaceDefOf(here);
      if (sd) {
        // On the planet: the beat's bugs, else the hive's mouth. On another surface: up and out first.
        if (sd.planet !== b.target) return null;
        if (b.spawn) {
          const s = this.ships.find((q) => q.alive && q.tag === spawnTag(b.spawn!)) ?? this.ships.find((q) => q.alive && q.fauna?.kind === K_BROOD);
          if (s) return { x: s.x, y: s.y, label: s.label };
        }
        return sd.hive ? { x: sd.hive.x, y: sd.hive.y, label: 'THE HIVE' } : null;
      }
      if (here === b.sector) {
        // (Last Stand / side fights: on the nearest tagged foe once it is out; a station's beat: the station.)
        let foe: Ship | undefined;
        if (b.spawn) {
          const tag = spawnTag(b.spawn), lp = this.local.ship;
          let bd = Infinity;
          for (const q of this.ships) {
            if (!q.alive || q.tag !== tag) continue;
            const d = Math.hypot(q.x - lp.x, q.y - lp.y);
            if (d < bd) { bd = d; foe = q; }
          }
        }
        if (foe) return { x: foe.x, y: foe.y, label: foe.label };
        const st = this.stations.find((q) => q.def.name === b.target);
        if (st) return { x: st.x, y: st.y, label: st.def.name };
        const wreck = b.trigger === 'station' ? this.massiveWreckTarget(b.target) : undefined;
        if (wreck) return { x: wreck.x, y: wreck.y, label: b.target };
        const pl = this.sector.planets.find((q) => q.name === b.target);
        return pl ? { x: pl.x, y: pl.y, label: pl.name } : null;
      }
      // Elsewhere: by the gates (every route runs through ORIGIN REACH).
      return { x: this.gate.x, y: this.gate.y, label: `GATE TO ${sectorName(here === 0 ? b.sector : 0)}` };
    }
    if (b.trigger === 'station' || b.trigger === 'dock') {
      const st = this.stations.find((s) => s.def.name === b.target);
      if (st) return { x: st.x, y: st.y, label: st.def.name };
    }
    if (b.trigger === 'planet') {
      const pl = this.sector.planets.find((q) => q.name === b.target);
      if (pl) return { x: pl.x, y: pl.y, label: pl.name };
    }
    // (A surface's gate is a dead one outside its bounds: from a planet's surface the way is up, not to it.)
    if (b.trigger === 'station' || b.trigger === 'dock' || b.trigger === 'planet') {
      // The story lives in Origin Reach: from anywhere else, head for the gate home.
      return this.surface ? null : { x: this.gate.x, y: this.gate.y, label: 'GATE TO ORIGIN REACH' };
    }
    if (b.spawn) {
      const tag = spawnTag(b.spawn);
      const s = this.ships.find((q) => q.tag === tag && q.alive);
      if (s) return { x: s.x, y: s.y, label: s.label };
    }
    if (b.trigger === 'escort' && b.target) {
      // Not under way yet: she waits off her station (from another sector, head for the gate home).
      const st = this.stations.find((q) => q.def.name === b.target);
      return st ? { x: st.x, y: st.y, label: st.def.name } : this.surface ? null : { x: this.gate.x, y: this.gate.y, label: 'GATE TO ORIGIN REACH' };
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------
  // Simulation
  // ------------------------------------------------------------------------------------------

  update(dt: number): void {
    if (this.debugPaused) return;
    // The game reads the beat once a frame (beginFrame); headless runs without a clock read it here.
    if (!this.beatClock) this.tickBeat();
    if (this.mirror) { this.updateMirror(dt); return; }
    this.syncSkimmer();
    if (this.autosaveSoon >= 0) {
      this.autosaveSoon -= dt;
      if (this.autosaveSoon < 0 && this.host.ship.alive && !this.host.boarding) this.onAutosave?.();
    }
    this.time += dt;
    this.shields.observe(this.time);
    this.showBeatNews();
    for (const pilot of this.pilots) {
      for (const m of pilot.messages) m.age += dt;
      while (pilot.messages.length && pilot.messages[0].age > 4) pilot.messages.shift();
    }
    for (const st of this.stations) {
      // (A city's landing tower stands still among its buildings.)
      if (!st.city) st.inst.yaw += (st.def.type === ST_DEN ? 0.01 : 0.03) * dt;
      st.market.restock(dt);
    }

    this.rebuildGrid();
    this.flyAuto();
    for (const pilot of this.pilots) this.updatePrompts(pilot, dt);
    for (const pilot of this.pilots) this.updateStray(pilot);
    this.updateJump(dt);
    for (const pilot of this.pilots) {
      this.updateWarp(pilot, dt);
      pilot.warpCool = Math.max(0, pilot.warpCool - dt);
      pilot.ship.wingCd = Math.max(0, pilot.ship.wingCd - dt);
      this.updateLock(pilot, dt);
      if (pilot.selected && (!pilot.selected.alive || this.veiled(pilot.selected) === 2)) pilot.selected = null;
    }
    this.spinGate(dt);
    this.animateStations(dt);

    for (const s of this.ships) {
      const pilot = s.pilot;
      // (Stowed aboard a friend's warship: she is carried, below.)
      if (s.stowed) continue;
      if (pilot) {
        if (s.alive) this.fly(s, pilot.steerCmd.steer, pilot.steerCmd.thrust, dt);
      } else if (s.visit) {
        // Putting in at a station or lifting off: flown in updateVisits, below.
        // (Shot down at her berth: she still burns and goes up, rather than waiting out her stay at 0 hull.)
        if (s.overloadT >= 0) this.overload(s, dt);
        if (s.visit.phase === 4) continue;
      } else {
        // (The flight sim's drone just hangs there: no AI, no guns.)
        if (s !== this.tutorial?.drone) this.think(s, dt);
        // No engines (or no crew): she drifts.
        const adrift = s.captured || s.overloadT >= 0 || s.down.includes('engines') || this.grappled(s);
        this.fly(s, adrift ? 0 : s.aiSteer, adrift ? 0 : s.aiThrust, dt);
        if (s.overloadT >= 0) this.overload(s, dt);
      }
      if (s.alive && s.mounts.length) this.updateMounts(s, dt);
      if (s.alive && s.autos.length) this.updateAutos(s, dt);
      // (A pilot's carrier launches her wing on command: launchWing.)
      if (s.alive && !pilot && (s.cls === C_CARRIER || s.titan)) this.carrierWing(s, dt);
    }
    for (const pilot of this.pilots) {
      if (pilot.crewOf) { this.stow(pilot); pilot.crewMissile -= dt; }
      if (pilot.missileAsk > 0) pilot.missileAsk -= dt;
    }
    this.specials.update(dt);
    this.capitalCollisions();
    this.updateBooms(dt);
    for (const pilot of this.pilots) this.updateDock(pilot, dt);
    this.updateDescent(dt);
    this.updateVisits(dt);
    this.updateHolds();
    this.updateVisitClock(dt);
    for (const pilot of this.pilots) this.updateBoard(pilot, dt);
    for (const pilot of this.pilots) this.updateHiveSeq(pilot, dt);
    if (this.multiplayer) this.updateRaids(dt);
    this.updateWrecks(dt);
    // (A job that throws, from data no check foresaw, fails on its own: it must not stop the world, and
    // with it every guest's game, frame after frame.)
    for (const pilot of this.pilots) {
      try { this.updateJobs(pilot, dt); } catch (e) {
        for (const m of pilot.missions) if (!m.done && !m.failed) { m.failed = true; break; }
        console.warn('a job failed', e);
      }
    }
    this.updateRocks(dt);
    this.updateBolts(dt);
    // The Seam (game/trench.ts): its walls and barriers, the rim guns, the fighters, the Bellows, the clock.
    this.trench.update(dt);
    this.updatePickups(dt);
    this.traffic(dt);
    this.bugs.update(dt);
    // A pilot's ship stays in the world while they wait to respawn.
    for (let i = this.ships.length - 1; i >= 0; i--) if (!this.ships[i].alive && !this.ships[i].pilot) this.ships.splice(i, 1);
    for (let i = this.rocks.length - 1; i >= 0; i--) if (!this.rocks[i].alive) this.rocks.splice(i, 1);
    this.particles.update(dt, () => -1e9);
    // (The party's votes first: a pilot who just joined has not earned their purse.)
    this.coop?.update(dt);
    this.story.update(dt);
    if (this.story.active) this.keepStoryFight(dt);
    this.tutorial?.update(dt);
    // A new line on the story channel (or an answer to Razz) is a transmission.
    const ck = this.story.line >= 0 ? this.story.serial : -1;
    if (ck >= 0 && ck !== this.commKey) this.hear(this.host, 'comm');
    this.commKey = ck;
    for (const pilot of this.pilots) {
      for (const m of pilot.missions) if (m.kind === 'bounty' && !m.done && m.progress >= m.count) this.completeMission(m);
      this.pruneMissions(pilot);
    }
    for (const s of this.ships) if (s.mounts.length || s.autos.length) this.poseTurrets(s);
  }

  /** What one pilot is offered this frame (dock, board, take command) and whether a nebula jams them; or, shot down, the wait to respawn. */
  private updatePrompts(pilot: Pilot, dt: number): void {
    const p = pilot.ship;
    if (p.alive) {
      const jam = this.sector.nebulaAt(p.x, p.y) > 70;
      if (jam && !pilot.jammed) this.tell(pilot, 'NEBULA - SENSORS JAMMED', hex(0xe0607a));
      pilot.jammed = jam;
      pilot.dockPrompt = pilot.dockRefused = pilot.dockTooFast = null;
      // (Why there is no offer is said only to a pilot flying her own ship: not one in a boarding party's hands.)
      const flying = !pilot.berthed;
      if (!pilot.docked && !this.jumping(pilot) && pilot.dockSeq.phase === 0) {
        for (const st of this.stations) {
          if (!st.lawful) continue;
          // (In range by her keel, not her middle: a big hull's bow is well ahead of it.)
          const near = this.keelDist(p, st.x, st.y) < st.dockRange;
          // (A planet the pilot takes the party down to is not landed on from orbit: its port is its main city down there.)
          if (st.planet && this.descendsTo(pilot, st.planet)) continue;
          // A port whose people count her hostile will not take her. In range, the HUD says so: no prompt, and no
          // wondering why there is none.
          if (pilot.standing[st.def.race] <= -50) {
            if (near && flying) pilot.dockRefused = st;
            continue;
          }
          if (this.dockBarred(st)) {
            // (Told once per approach.)
            if (near) {
              if (!pilot.clearanceTold) { pilot.clearanceTold = true; this.tell(pilot, 'GLASSWAKE ARCHIVE: NAVY CLEARANCE REQUIRED', C.red); }
            } else pilot.clearanceTold = false;
            continue;
          }
          if (near) {
            if (p.speed < 70) pilot.dockPrompt = st;
            // Too fast to dock: told to slow, as at the gate. Only coming in to it, though: not flying past its
            // middle, nor pulling away from it (just undocked, say).
            else if (flying && (st.x - p.x) * p.vx + (st.y - p.y) * p.vy > Math.SQRT1_2 * Math.hypot(st.x - p.x, st.y - p.y) * p.speed)
              pilot.dockTooFast = st;
          }
        }
      }
      // Over a planet that has a surface (for the host, anywhere over its disc; for a guest, outside the orbit port's
      // landing circle): take the party down. On one: climb out, once no hostile is close (no escaping a fight with
      // one key), or by holding into the storm wall for two seconds.
      pilot.descendPrompt = -1;
      pilot.descendTooFast = false;
      pilot.climbPrompt = false;
      if (!pilot.berthed && !this.jumping(pilot) && pilot.warp.phase === 0 && !this.tutorial) {
        if (this.surface && this.trench.active) {
          // (No way out of the Seam mid-run: the Spindle throws the party clear when the run is over.)
        } else if (this.surface) {
          // (Nobody climbs while a friend is down in the hive: the party goes up together.)
          pilot.climbPrompt = !this.ships.some((s) => s.alive && s !== p && !s.pilot && this.hostile(s, p) && Math.hypot(s.x - p.x, s.y - p.y) < 900) && !this.pilots.some((q) => q.hiveSeq.phase !== 0);
          const into = pilot.edgeTouching && p.speed > 15;
          pilot.wallHold = into ? pilot.wallHold + dt : 0;
          if (pilot === this.host && !this.mirror && pilot.wallHold > 2 && pilot.climbPrompt) { pilot.wallHold = 0; this.startClimb(); }
        } else if (!pilot.dockPrompt) {
          for (const pl of this.sector.planets) {
            if (Math.hypot(pl.x - p.x, pl.y - p.y) > pl.r * 0.9) continue;
            const k = surfaceIndexOf(this.sectorIndex, pl.name);
            if (k < 0) continue;
            // (Too fast to go down: told to slow, as at the gate.)
            if (p.speed > 90) pilot.descendTooFast = true;
            else pilot.descendPrompt = k;
          }
          // Over the Spindle's hull in GRAXIS's ring, while the Seam is wanted: down onto it.
          if (this.spindleWanted() && this.sectorIndex === 0 && p.speed <= 90 && overSpindle(p.x, p.y)) pilot.descendPrompt = TRENCH_SURFACE;
        }
      }
      // Over the clearing at a hive's mouth, slow, with no bug within 600: Enter lands there (docs/planet-plan.md 3.1).
      pilot.hivePrompt = false;
      const site = this.surface?.def.hive;
      if (site && !pilot.berthed && !this.jumping(pilot) && pilot.warp.phase === 0 && this.descent.phase === 0 && !this.tutorial &&
          Math.hypot(p.x - site.x, p.y - site.y) < HIVE_LAND_R && p.speed < 140)
        pilot.hivePrompt = !this.ships.some((s) => s.alive && s.fauna && Math.hypot(s.x - p.x, s.y - p.y) < 600);
      pilot.boardPrompt = null;
      if (!pilot.berthed && !this.jumping(pilot) && pilot.warp.phase === 0) {
        for (const s of this.ships) {
          if (!this.boardable(pilot, s)) continue;
          if (this.hullDist(s, p.x, p.y) < p.half + 90 && Math.hypot(p.vx - s.vx, p.vy - s.vy) < 90) pilot.boardPrompt = s;
        }
        for (const s of this.wrecks) if (this.hullDist(s, p.x, p.y) < p.half + 90 && p.speed < 90) pilot.boardPrompt = s;
      }
      pilot.commandPrompt = null;
      if (!pilot.berthed && !this.jumping(pilot) && pilot.warp.phase === 0 && pilot.boardSeq.phase === 0) {
        for (const s of this.ships) {
          if (!this.commandable(s, pilot)) continue;
          if (this.hullDist(s, p.x, p.y) < p.half + 90 && Math.hypot(p.vx - s.vx, p.vy - s.vy) < 90) pilot.commandPrompt = s;
        }
      }
      // A friend's warship close alongside, going the same way, with a gunner's seat free.
      pilot.crewPrompt = null;
      if (this.pilots.length > 1 && !pilot.berthed && !this.jumping(pilot) && pilot.warp.phase === 0) {
        for (const o of this.pilots) {
          const s = o.ship;
          if (o === pilot || !this.crewable(pilot, s)) continue;
          if (this.hullDist(s, p.x, p.y) < p.half + 90 && Math.hypot(p.vx - s.vx, p.vy - s.vy) < 90) pilot.crewPrompt = s;
        }
      }
      // Aboard a friend's warship there is nothing to dock at.
      if (pilot.crewOf) pilot.dockPrompt = pilot.dockRefused = pilot.dockTooFast = null;
    } else {
      pilot.boardPrompt = null;
      pilot.hivePrompt = false;
      pilot.commandPrompt = null;
      pilot.crewPrompt = null;
      pilot.deadTimer -= dt;
      // (Stranded aboard a boarded ship, their own shot away outside: they are still in the fight, and leave by escape pod.)
      if (pilot.deadTimer <= 0 && !this.mirror && !pilot.boarding) this.respawnPilot(pilot, true);
    }
  }

  /**
   * Whether a pilot has a missile to lock for: a light hull's own launchers (or the flight sim's training
   * one), a launcher fitted in a gun's place, a warship's launchers at her helm, or at a gunner's seat the
   * launchers in their battery. (A launcher a friend is working is theirs to lock for, not the helm's.)
   */
  missileArmed(pilot: Pilot): boolean {
    const s = pilot.crewOf;
    if (s) return s.mounts.some((m) => m.weapon === W_MISSILE && gunnerOf(s, m) === pilot);
    const p = pilot.ship;
    if (p.mounts.length) return p.mounts.some((m) => m.weapon === W_MISSILE && !gunnerOf(p, m));
    const rack = p.debugRack === undefined ? p.def.missiles > 0 : p.debugRack?.weapon === W_MISSILE;
    return rack || (!!this.tutorial?.launcher && pilot === this.host) || p.fixed.some((f) => f?.weapon === W_MISSILE);
  }

  /** A pilot's missile lock builds on its candidate (chosen in control), ticking, until it holds. */
  private updateLock(pilot: Pilot, dt: number): void {
    const lc = pilot.lockOn;
    if (lc && (!lc.alive || !pilot.ship.alive || lc.cloaked)) { this.hear(pilot, 'lockLost'); pilot.lockOn = null; pilot.lockT = 0; pilot.lock = null; }
    else if (lc && pilot.lock !== lc) {
      const need = lc.length >= CAPITAL_LEN ? 1.2 : lc.cls === C_FIGHTER ? 2.6 : lc.cls <= C_TRANSPORT ? 2.2 : 1.8;
      const before = pilot.lockT;
      pilot.lockT = Math.min(1, pilot.lockT + dt / need);
      if (pilot.lockT < 1) pilot.lockWait = 0;
      else if (before < 1) pilot.lockWait = Math.max(0, dt - (1 - before) * need);
      else pilot.lockWait += dt;
      const beat = this.onGrid(1);
      // A lock can finish on either side of its usual charge time, within half a beat.
      if ((beat >= 0 && pilot.lockT * need >= need - EIGHTH) || pilot.lockWait >= EIGHTH) {
        pilot.lockT = 1;
        pilot.lockWait = 0;
        pilot.lock = lc;
        // A lock made by pointing becomes the pilot's target, so it holds wherever the cursor goes next:
        // it lets go when they pick another ship, or clear their pick (selectAt).
        if (!pilot.selected) pilot.selected = lc;
        this.hear(pilot, 'lockOn', { at: this.lineTime(beat, 1) });
        this.tell(pilot, `MISSILE LOCK: ${lc.label}`, C.red);
      } else {
        const line = this.onGrid(4);
        if (line >= 0 && line !== pilot.lockTickLine) {
          pilot.lockTickLine = line;
          this.hear(pilot, 'lockTick', { at: this.lineTime(line, 4) });
        }
      }
    }
  }

  // ------------------------------------------------------------------------------------------
  // Pilots the world flies itself
  // ------------------------------------------------------------------------------------------

  /** Set the controls of the pilots the world flies, once a frame, as a player's would be. */
  private flyAuto(): void {
    if (this.autoBeat === this.beatNow) return;
    this.autoBeat = this.beatNow;
    for (const pilot of this.pilots) if (pilot.auto === 'wingman' && pilot !== this.host) this.control(pilot, this.wingman(pilot));
  }

  private readonly autoCtl: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };

  /**
   * A wingman's controls: hold station off the host's quarter, and fight whatever is hostile near
   * either of them (what is after the host first), through the same controls a player has.
   */
  private wingman(pilot: Pilot): Controls {
    const c = this.autoCtl, p = pilot.ship, lead = this.host.ship;
    c.steer = c.thrust = 0;
    c.boost = c.fire = c.missile = c.aimValid = false;
    if (!p.alive || pilot.berthed) return c;
    // Who to fight: what hunts the host, else the nearest hostile to the wingman, while the host is not far off.
    let foe: Ship | null = null, fd = Infinity;
    const leash = Math.hypot(lead.x - p.x, lead.y - p.y) < 2600 || !lead.alive;
    if (leash)
      for (const o of this.ships) {
        if (!o.alive || o.captured || o.cloaked || !this.hostile(p, o)) continue;
        const d = Math.hypot(o.x - p.x, o.y - p.y) - (o.target === lead || o.target === p ? 500 : 0);
        if (d < 1500 && d < fd) { fd = d; foe = o; }
      }
    // Left far behind (the host warped off): follow on its own drive. A stand-in never runs dry.
    if (!foe && lead.alive && !this.host.berthed && Math.hypot(lead.x - p.x, lead.y - p.y) > 3500 && pilot.warp.phase === 0 && pilot.warpCool <= 0 && !this.massLocked(pilot)) {
      pilot.fuel = pilot.fuelMax;
      this.startWarp(pilot, { label: this.host.name, x: lead.x, y: lead.y, stop: lead.rad + 260, kind: 'objective' });
    }
    let tx: number, ty: number, slow = false;
    if (foe) {
      // Lead the shot; keep outside her hull.
      const dist = Math.hypot(foe.x - p.x, foe.y - p.y), lt = dist / 420;
      c.aimX = foe.x + (foe.vx - p.vx * 0.5) * lt;
      c.aimY = foe.y + (foe.vy - p.vy * 0.5) * lt;
      c.aimValid = true;
      pilot.selected = foe;
      tx = c.aimX; ty = c.aimY;
      const standoff = foe.rad + (p.mounts.length ? 420 : 150 + p.length);
      slow = dist < standoff;
      const off = Math.abs(wrapAngle(Math.atan2(tx - p.x, ty - p.y) - p.heading));
      c.fire = dist < 380 + p.length + foe.rad && (p.mounts.length > 0 || off < Math.max(0.12, pilot.gunArc));
      c.missile = pilot.lock === foe && dist > 160;
      if (slow) {
        // Too close: swing out past her rather than ram.
        const a = Math.atan2(foe.x - p.x, foe.y - p.y) + 1.1;
        tx = p.x + Math.sin(a) * 300; ty = p.y + Math.cos(a) * 300;
      }
    } else {
      // Formation: off the host's starboard quarter (a loose circle round where they are while they are docked or down).
      const a = lead.heading + 2.2 + (pilot.id - 1) * 0.5, r = lead.rad + p.rad + 90;
      tx = lead.x + Math.sin(a) * r + lead.vx * 0.6;
      ty = lead.y + Math.cos(a) * r + lead.vy * 0.6;
    }
    const dx = tx - p.x, dy = ty - p.y, dist = Math.hypot(dx, dy);
    const err = wrapAngle(Math.atan2(dx, dy) - p.heading);
    if (foe || dist > 40) c.steer = clamp(err * 2.5, -1, 1);
    if (foe) c.thrust = slow ? 0.5 : 1;
    else if (dist > 60) {
      // Close the gap, then match the host's speed.
      const want = Math.min(topSpeed(p.def) * 1.6, dist * 0.9 + lead.speed), fwd = p.vx * Math.sin(p.heading) + p.vy * Math.cos(p.heading);
      c.thrust = Math.abs(err) > 1.2 ? 0 : fwd < want ? 1 : fwd > want + 25 ? -0.6 : 0;
      c.boost = dist > 700 && Math.abs(err) < 0.5;
    } else if (p.speed > lead.speed + 15) c.thrust = -0.6;
    return c;
  }

  /** The pilot in the edge's push-back zone: a ripple on the barrier where she meets it (again every half second she leans on it). */
  private edgeContact(pilot: Pilot, s: Ship, m: number, into: number): void {
    const touching = s.x < m || s.y < m || s.x > this.span - m || s.y > this.span - m;
    if (touching && (!pilot.edgeTouching || this.time - (pilot.edgeHit?.t ?? -1e9) > 0.5)) {
      const hx = s.x < m ? 0 : s.x > this.span - m ? this.span : s.x;
      const hy = s.y < m ? 0 : s.y > this.span - m ? this.span : s.y;
      // In a corner, the wall she is pressing into harder.
      const cornerX = (s.x < m || s.x > this.span - m) && (s.y < m || s.y > this.span - m);
      const pickX = cornerX ? Math.min(s.x, this.span - s.x) < Math.min(s.y, this.span - s.y) : hx !== s.x;
      pilot.edgeHit = { x: pickX ? hx : s.x, y: pickX ? s.y : hy, t: this.time, power: clamp(0.35 + into / 400, 0.35, 1) };
      if (!pilot.edgeTouching && into > 60) sfx('shieldHit', { x: s.x, y: s.y, size: s.length * 2 });
      if (this.time - pilot.edgeSaid > 10) { pilot.edgeSaid = this.time; this.tell(pilot, this.surface ? 'THE STORM WALL TURNS YOU BACK - HOLD INTO IT TO CLIMB TO ORBIT' : 'EDGE OF THE SECTOR - THE BARRIER TURNS YOU BACK', C.cyan); }
    }
    pilot.edgeTouching = touching;
  }

  private fly(s: Ship, steer: number, thrust: number, dt: number): void {
    const pilot = s.pilot;
    const c = s.def;
    s.cd1 -= dt;
    s.cd2 -= dt;
    // An evasive maneuver steers for the pilot while it runs.
    const man = pilot ? pilot.maneuver : null;
    const me = man ? Math.min(1, (man.t + dt) / man.dur) : 0, ms = me * me * (3 - 2 * me);
    if (man) {
      if (man.kind === 'flip') { steer = 0; thrust = 0; }
      else if (man.kind === 'kick') { steer *= 0.3; thrust = -1; }
      else steer *= 0.5;
    }
    s.angVel = damp(s.angVel, steer * c.turn, c.turnResp, dt);
    s.heading = wrapAngle(s.heading + s.angVel * dt);
    if (man && man.kind === 'flip') {
      // A half loop: the nose comes round through 180 degrees.
      s.heading = wrapAngle(man.h0 + man.dir * Math.PI * ms);
      s.angVel = 0;
    }
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    let accel = c.accel;
    if (s.boosting) {
      accel *= 1.8;
      if (!pilot?.debugInfinite) s.boost = Math.max(0, s.boost - 0.4 * dt);
    } else if (pilot) {
      // The pilot's meter fills in pulses, one on every beat.
      const line = this.onGrid(1);
      if (line >= 0 && line !== pilot.boostPaidLine) {
        pilot.boostPaidLine = line;
        if (s.boost < s.boostMax) pilot.boostPulse = this.time;
        s.boost = Math.min(s.boostMax, s.boost + s.boostPulse);
      }
    } else {
      s.boost = Math.min(1, s.boost + 0.18 * dt);
    }
    const a = thrust >= 0 ? thrust * accel : thrust * accel * 0.55;
    s.vx += fx * a * dt;
    s.vy += fy * a * dt;
    const fwd = s.vx * fx + s.vy * fy;
    let lx = s.vx - fwd * fx, ly = s.vy - fwd * fy;
    const fd = Math.exp(-c.drag * dt), ld = Math.exp(-(c.drag + c.latDrag) * dt);
    lx *= ld; ly *= ld;
    s.vx = fwd * fd * fx + lx;
    s.vy = fwd * fd * fy + ly;
    if (man) {
      if (man.kind === 'flip') {
        // The way she was going turns with her, losing a little speed over the top.
        const a = man.dir * Math.PI * ms, ca = Math.cos(a), sa = Math.sin(a), keep = 1 - 0.15 * ms;
        s.vx = (man.v0x * ca + man.v0y * sa) * keep;
        s.vy = (-man.v0x * sa + man.v0y * ca) * keep;
      } else if (man.kind === 'jink') {
        // A quick weave: out to one side and back across.
        const push = man.dir * 1500 * Math.cos(2 * Math.PI * me) * dt;
        s.vx += Math.cos(s.heading) * push;
        s.vy -= Math.sin(s.heading) * push;
        if (me > 0.45 && (man.t / man.dur) <= 0.45) this.dropFlares(s);
      }
      man.t += dt;
      if (man.t >= man.dur && pilot) {
        pilot.maneuver = null;
        pilot.maneuverCool = 0.3;
      }
    } else if (pilot) {
      pilot.maneuverCool = Math.max(0, pilot.maneuverCool - dt);
    }
    if (pilot) pilot.flareCool = Math.max(0, pilot.flareCool - dt);
    // A harpoon's tether holds her back, or reels her in.
    if (this.specials.links.length) this.specials.pull(s, dt);
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    // The sector's edge: a soft push back over the last stretch, then a wall nothing gets past.
    const m = 120;
    const into = pilot ? Math.max(s.x < m ? -s.vx : 0, s.y < m ? -s.vy : 0, s.x > this.span - m ? s.vx : 0, s.y > this.span - m ? s.vy : 0) : 0;
    if (s.x < m) s.vx += (m - s.x) * 3 * dt;
    if (s.y < m) s.vy += (m - s.y) * 3 * dt;
    if (s.x > this.span - m) s.vx -= (s.x - this.span + m) * 3 * dt;
    if (s.y > this.span - m) s.vy -= (s.y - this.span + m) * 3 * dt;
    const pad = 20;
    if (s.x < pad) { s.x = pad; if (s.vx < 0) s.vx *= -0.3; }
    if (s.y < pad) { s.y = pad; if (s.vy < 0) s.vy *= -0.3; }
    if (s.x > this.span - pad) { s.x = this.span - pad; if (s.vx > 0) s.vx *= -0.3; }
    if (s.y > this.span - pad) { s.y = this.span - pad; if (s.vy > 0) s.vy *= -0.3; }
    if (pilot && !this.replaying) this.edgeContact(pilot, s, m, into);

    if (s.length >= CAPITAL_LEN) {
      // A capital hull's capsule is longer than one grid cell: check along the keel.
      const fx2 = Math.sin(s.heading), fy2 = Math.cos(s.heading);
      const n = Math.max(2, Math.ceil((s.half * 2) / 220));
      for (let k = 0; k <= n; k++) {
        const t = s.half * (-1 + (2 * k) / n);
        this.nearRocks(s.x + fx2 * t, s.y + fy2 * t, (r) => this.collide(s, r));
      }
    } else this.nearRocks(s.x, s.y, (r) => this.collide(s, r));
    if (this.sector.denIndex >= 0) {
      const den = this.stations[this.sector.denIndex];
      this.collideStatic(s, den.x, den.y, 52);
    }
    // The gate ring's two sides, where its frame crosses the flight plane. A hull lined up
    // with the opening is never blocked (carriers are wider than the gap between the posts);
    // one off to the side is pushed out, or funnelled into the opening if it is close.
    const g = this.gate;
    const gdx = s.x - g.x, gdy = s.y - g.y;
    if (Math.abs(gdx) + Math.abs(gdy) < 1700 && Math.abs(gdx * -g.ny + gdy * g.nx) > GATE_OPEN) {
      this.collideStatic(s, g.x - g.ny * GATE_POST, g.y + g.nx * GATE_POST, GATE_POST_R);
      this.collideStatic(s, g.x + g.ny * GATE_POST, g.y - g.nx * GATE_POST, GATE_POST_R);
    }

    // A mirror working out where its ship should be by now: the flight only, none of what shows.
    if (this.replaying) return;
    s.throttle = damp(s.throttle, Math.max(0, thrust) * (s.boosting ? 1.5 : 1), 6, dt);
    const shieldWas = s.shield;
    if (s.shieldDelay > 0) s.shieldDelay -= dt;
    else if (!this.mirror && s.shield < s.shieldMax) s.shield = Math.min(s.shieldMax, s.shield + s.shieldRegen * dt);
    if (pilot && shieldWas <= 0 && s.shield > 0) this.hear(pilot, 'shieldUp');
    s.hitT += dt;
    this.shipFx(s, steer, thrust, dt);
  }

  /** What a flying ship shows: the model's place and attitude, thruster puffs and the engine trail. */
  private shipFx(s: Ship, steer: number, thrust: number, dt: number): void {
    const pilot = s.pilot, c = s.def;
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    const inst = s.inst;
    inst.x = s.x; inst.y = s.y; inst.z = s.z + Math.sin(this.time * 1.7 + inst.id) * 0.8;
    inst.yaw = s.heading;
    let xRoll = 0, xPitch = 0;
    const mm = pilot ? pilot.maneuver : null;
    if (mm) {
      const e = Math.min(1, mm.t / mm.dur), es = e * e * (3 - 2 * e);
      if (mm.kind === 'roll') xRoll = mm.dir * Math.PI * 2 * es;
      else if (mm.kind === 'flip') { xPitch = -Math.sin(Math.PI * e) * 1.15; xRoll = mm.dir * Math.sin(Math.PI * e) * 0.9; }
      else if (mm.kind === 'kick') xPitch = -Math.sin(Math.PI * e) * 0.5;
      else xRoll = mm.dir * Math.sin(2 * Math.PI * e) * 0.9;
    }
    inst.roll = damp(inst.roll - s.mRoll, clamp(s.angVel / c.turn, -1, 1) * c.bankMax, 6, dt) + xRoll;
    inst.pitch = damp(inst.pitch - s.mPitch, thrust * 0.05 - (s.boosting ? 0.04 : 0), 4, dt) + xPitch;
    s.mRoll = xRoll;
    s.mPitch = xPitch;
    inst.flash = Math.max(0, inst.flash - dt * 4);
    // A bug's wings beat (its model is swapped pose by pose) and the broodmother's sacs ride on her back.
    if (s.fauna) this.bugs.show(s, dt);
    this.specials.shipFx(s);
    // Cloaked, she leaves no trail to follow.
    if (s.cloaked) return;

    // Retro thrusters: reversing (or braking hard), the nose nozzles fire forward in short bursts.
    if (thrust < -0.1 && this.particles.count < 8000) {
      const r = s.retros, size = 0.9 + Math.min(6, s.length / 60);
      const sp = (55 + 25 * -thrust) * Math.max(1, s.scale * 0.6);
      for (let i = 0; i < r.length; i += 3) {
        if (this.rnd() > 0.55) continue;
        this.stacks.localToWorld(inst, r[i], r[i + 1], r[i + 2], this.tmp);
        // Splayed a little outward from each side of the nose.
        const side = r[i] < 0 ? -1 : 1, ox = fy * side * 0.25, oy = -fx * side * 0.25;
        this.particles.spawn(
          this.tmp.x, this.tmp.y, this.tmp.z,
          s.vx * 0.5 + (fx + ox) * sp + (this.rnd() - 0.5) * 6, s.vy * 0.5 + (fy + oy) * sp + (this.rnd() - 0.5) * 6, (this.rnd() - 0.5) * 3,
          0.16 + this.rnd() * 0.12, size, RETRO_PUFF, 0, 3.2,
        );
      }
    }
    // Turning: a puff from the nose on the outside of the turn.
    if (Math.abs(steer) > 0.3 && Math.abs(s.angVel) < c.turn * 0.95 && this.rnd() < 0.35 && this.particles.count < 8000) {
      const r = s.retros, out = steer > 0 ? -1 : 1, k = out < 0 ? 0 : 3;
      if (r.length >= 6) {
        this.stacks.localToWorld(inst, r[k], r[k + 1], r[k + 2], this.tmp);
        const sp = 45 * Math.max(1, s.scale * 0.5), dx = fy * out, dy = -fx * out;
        this.particles.spawn(this.tmp.x, this.tmp.y, this.tmp.z, s.vx * 0.6 + dx * sp, s.vy * 0.6 + dy * sp, 0, 0.14 + this.rnd() * 0.08, 0.8 + Math.min(5, s.length / 70), RETRO_PUFF, 0, 3.5);
      }
    }

    if (s.throttle > 0.15 && this.particles.count < 8000) {
      const e = s.engines;
      const rampC = s.role >= ROLE_PIRATE ? EXHAUST_WARM : EXHAUST_COOL;
      const size = 1.1 + Math.min(10, s.length / 40);
      for (let i = 0; i < e.length; i += 3) {
        if (this.rnd() > 0.3 + s.throttle * 0.5) continue;
        this.stacks.localToWorld(inst, e[i], e[i + 1], e[i + 2], this.tmp);
        const sp = (30 + 40 * s.throttle) * Math.max(1, s.scale);
        this.particles.spawn(
          this.tmp.x, this.tmp.y, this.tmp.z,
          s.vx * 0.4 - fx * sp + (this.rnd() - 0.5) * 8, s.vy * 0.4 - fy * sp + (this.rnd() - 0.5) * 8, (this.rnd() - 0.5) * 4,
          0.25 + this.rnd() * 0.25 * s.throttle, size + s.throttle * 0.6, rampC, 0, 2, true,
        );
      }
    }
  }

  private collide(s: Ship, r: Rock): boolean {
    // A ship in warp (aligning, charging, running up, arriving) is held in the drive's field: rocks pass by her.
    if (s.pilot && s.pilot.warp.phase > 0) return false;
    const d = this.hullDist(s, r.x, r.y) - r.r;
    if (d >= 0) return false;
    if (s.length >= CAPITAL_LEN) {
      if (this.mirror) return false;
      // A capital ship ploughs through: the rock is shoved aside and ground down.
      const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
      const t = clamp((r.x - s.x) * fx + (r.y - s.y) * fy, -s.half, s.half);
      let nx = r.x - (s.x + fx * t), ny = r.y - (s.y + fy * t);
      const l = Math.hypot(nx, ny) || 1;
      nx /= l; ny /= l;
      r.x -= nx * d;
      r.y -= ny * d;
      const vn = (r.vx - s.vx) * nx + (r.vy - s.vy) * ny;
      if (vn < 0) { r.vx -= 1.4 * vn * nx; r.vy -= 1.4 * vn * ny; }
      if (-vn > 3) this.damageRock(r, -vn * 0.8 * (s.length / CAPITAL_LEN), s.pilot !== null);
      return false;
    }
    // Push the ship out along the line from the rock centre.
    const dx = s.x - r.x, dy = s.y - r.y, l = Math.hypot(dx, dy) || 1;
    const nx = dx / l, ny = dy / l;
    s.x -= nx * d;
    s.y -= ny * d;
    const vn = (s.vx - r.vx) * nx + (s.vy - r.vy) * ny;
    if (vn < 0) {
      s.vx -= 1.5 * vn * nx;
      s.vy -= 1.5 * vn * ny;
      if (!this.mirror) {
        r.vx += vn * nx * 0.08 * (40 / Math.max(40, s.length));
        r.vy += vn * ny * 0.08 * (40 / Math.max(40, s.length));
      }
      const hit = -vn - 28;
      if (hit > 0) {
        this.damage(s, hit * 0.35, s.x - nx * s.rad, s.y - ny * s.rad, s.z, null);
        this.damageRock(r, hit * 0.2 * (1 + s.length / 40), s.pilot !== null);
      }
    }
    return false;
  }

  private collideStatic(s: Ship, ox: number, oy: number, or: number): void {
    const d = this.hullDist(s, ox, oy) - or;
    if (d >= 0) return;
    const dx = s.x - ox, dy = s.y - oy, l = Math.hypot(dx, dy) || 1;
    s.x -= (dx / l) * d;
    s.y -= (dy / l) * d;
    const vn = s.vx * (dx / l) + s.vy * (dy / l);
    if (vn < 0) { s.vx -= 1.5 * vn * (dx / l); s.vy -= 1.5 * vn * (dy / l); }
  }

  // ------------------------------------------------------------------------------------------
  // Traffic director: merchants, patrols, pirate raids
  // ------------------------------------------------------------------------------------------

  private lawfulStations(): Station[] {
    return this.stations.filter((s) => s.lawful);
  }

  private get merchantLimit(): number { return 8 - this.sector.def.threat; }

  private spawnMerchant(anywhere: boolean): void {
    const ls = this.lawfulStations();
    if (ls.length < 2) return;
    const from = ls[Math.floor(this.rnd() * ls.length)];
    let to = from;
    while (to === from) to = ls[Math.floor(this.rnd() * ls.length)];
    const mix = this.sector.def.traffic;
    const race = this.rnd() < 0.55 ? from.def.race : mix[Math.floor(this.rnd() * mix.length)];
    const cls = this.surface ? [C_SHUTTLE, C_SHUTTLE, C_SHUTTLE, C_TRANSPORT, C_TRANSPORT, C_FREIGHTER][Math.floor(this.rnd() * 6)]
      : [C_SHUTTLE, C_TRANSPORT, C_TRANSPORT, C_FREIGHTER, C_FREIGHTER][Math.floor(this.rnd() * 5)];
    const s = this.makeShip(race, cls, ROLE_MERCHANT);
    const t = anywhere ? 0.15 + this.rnd() * 0.7 : 0;
    const ang = Math.atan2(to.x - from.x, to.y - from.y);
    const sx = from.x + (to.x - from.x) * t + Math.sin(ang) * (anywhere ? 0 : from.dockRange + 60);
    const sy = from.y + (to.y - from.y) * t + Math.cos(ang) * (anywhere ? 0 : from.dockRange + 60);
    this.placeShip(s, sx, sy, ang);
    s.home = from;
    s.dest = to;
    s.label = this.surface ? `${from.def.name} ${s.def.name} TO ${to.def.name}` : `${RACES[race].name} ${s.def.name} (${factionName(race, 'civilian').toUpperCase()})`;
    // A rich house's flagship.
    if (cls === C_FREIGHTER) this.elite(s, FIN_GOLD);
  }

  /**
   * For trying boarding out (the console's `razz.prey()`): a raider warship dead in space off a pilot's
   * beam with her shields down for good, her guns silent unless `armed`. Not on a mirror: the host makes her.
   */
  spawnPrey(pilot: Pilot, cls = C_FRIGATE, armed = false): Ship | null {
    if (this.mirror) return null;
    const p = pilot.ship;
    const [s] = this.spawnPirates(1, p.x, p.y, null, [clamp(Math.round(cls), C_FRIGATE, 9)]);
    s.heading = p.heading;
    s.x = p.x + Math.cos(p.heading) * (s.rad + p.rad + 140);
    s.y = p.y - Math.sin(p.heading) * (s.rad + p.rad + 140);
    s.vx = s.vy = 0;
    s.angVel = 0;
    s.shield = 0;
    s.shieldMax = 0;
    if (!armed) s.down.push('weapons');
    s.down.push('engines');
    s.inst.x = s.x; s.inst.y = s.y; s.inst.yaw = s.heading;
    return s;
  }

  private spawnPirates(n: number, x: number, y: number, prey: Ship | null, classes?: number[]): Ship[] {
    const out: Ship[] = [];
    const gangs = this.sector.def.pirates;
    const race = gangs[Math.floor(this.rnd() * gangs.length)];
    const fname = factionName(race, 'pirate').toUpperCase();
    const threat = this.sector.def.threat;
    for (let i = 0; i < n; i++) {
      // Deeper, more lawless sectors field heavier pirate hulls.
      let cls = this.rnd() < 0.6 - threat * 0.08 ? C_FIGHTER : C_FRIGATE;
      if (this.rnd() < 0.06 + threat * 0.1 + Math.max(0, this.wave - 2) * 0.05) cls = C_DESTROYER;
      if (threat >= 2 && this.rnd() < threat * 0.05) cls = C_CRUISER;
      if (threat >= 4 && this.rnd() < 0.06) cls = C_BATTLECRUISER;
      if (classes) cls = classes[i] ?? C_FIGHTER;
      const s = this.makeShip(race, cls, ROLE_PIRATE);
      const a = this.rnd() * TAU;
      this.placeShip(s, x + Math.sin(a) * (80 + i * 60), y + Math.cos(a) * (80 + i * 60), this.rnd() * TAU);
      s.label = `${fname} ${s.def.name}`;
      // A captain's hull.
      if (cls >= C_DESTROYER) this.elite(s, FIN_CHROME);
      s.target = prey;
      // (Their haunt, once there is nothing to chase: where the raid came in, not the middle of the map.)
      s.hauntX = clamp(x, 1500, this.span - 1500);
      s.hauntY = clamp(y, 1500, this.span - 1500);
      out.push(s);
    }
    return out;
  }

  private traffic(dt: number): void {
    // The flight sim's range stays empty: no merchants, patrols, distress calls or raids.
    if (this.tutorial || this.combatTest) return;
    // (Nothing flies the Seam but the party and the Combine's interceptors: trench.ts sends those.)
    if (this.trench.active) return;
    let merchants = 0, pirates = 0;
    for (const s of this.ships) {
      if (s.role === ROLE_MERCHANT && !s.escortOf) merchants++;
      if (s.role === ROLE_PIRATE && s.tag === '' && !s.drone) pirates++;
    }
    this.trafficTimer -= dt;
    if (this.trafficTimer <= 0) {
      this.trafficTimer = 4 + this.rnd() * 4;
      if (merchants < this.merchantLimit) this.spawnMerchant(false);
    }
    // Station patrols.
    for (const st of this.stations) {
      if (!st.lawful) continue;
      st.patrolTimer -= dt;
      if (st.patrolTimer > 0) continue;
      st.patrolTimer = 25 + this.rnd() * 15;
      const want = st.def.type === ST_MILITARY ? (this.surface ? 2 : 3) : 1;
      const have = this.ships.filter((s) => s.role === ROLE_PATROL && s.home === st).length;
      if (have >= want) continue;
      // (Over a planet's cities the patrols are light hulls: the capital ships keep to orbit.)
      const cls = this.surface ? (this.rnd() < 0.4 ? C_FRIGATE : C_FIGHTER)
        : st.def.type === ST_MILITARY ? (this.rnd() < 0.3 ? C_CRUISER : C_DESTROYER) : this.rnd() < 0.5 ? C_FRIGATE : C_FIGHTER;
      const s = this.makeShip(st.def.race, cls, ROLE_PATROL);
      const a = this.rnd() * TAU;
      this.placeShip(s, st.x + Math.sin(a) * (st.dockRange + 250 + s.half), st.y + Math.cos(a) * (st.dockRange + 250 + s.half), a + Math.PI / 2);
      s.home = st;
      s.label = `${RACES[st.def.race].name} ${s.def.name} (${factionName(st.def.race, 'military').toUpperCase()})`;
      // The Helios crown's own escorts.
      if (st.def.race === R_HELIOS && cls >= C_DESTROYER) this.elite(s, FIN_GOLD);
    }
    // Distress calls: now and then a merchant out in the lanes is jumped and calls for help.
    const flying = (q: Pilot): boolean => q.ship.alive && !q.berthed;
    if (this.pilots.some(flying) && !this.commsHold && !this.surface) this.distressTimer -= dt;
    if (this.distressTimer <= 0) {
      this.distressTimer = 120 + this.rnd() * 100;
      if (!this.pilots.some((q) => q.missions.some((m) => m.kind === 'distress'))) this.distressCall();
    }
    // Pirate raids: on a pilot out in the open, or on a merchant in the lanes.
    // Nor while a convoy is under way: its ambushes are the raids.
    const convoy = this.ships.some((s) => s.alive && (s.escortOf || s.tag === 'vip') && !s.holding);
    if (!this.commsHold && !convoy) this.raidTimer -= dt;
    const threat = this.sector.def.threat;
    // A party draws more of them than a lone pilot.
    const extra = this.partyExtra;
    if (this.raidTimer <= 0 && pirates < 3 + threat * 2 + this.wave + extra) {
      this.raidTimer = 26 - threat * 3 + this.rnd() * 16 - Math.min(8, this.wave * 1.5) + (this.surface ? 30 : 0);
      const n = 1 + Math.floor(this.rnd() * Math.min(4, 1 + threat * 0.6 + this.wave * 0.4)) + extra;
      const open = this.pickPilot((q) => flying(q) && !this.stations.some((st) => st.lawful && Math.hypot(st.x - q.ship.x, st.y - q.ship.y) < 1600));
      if (open && this.rnd() < 0.6) {
        const p = open.ship, a = this.rnd() * TAU;
        this.spawnPirates(n, p.x + Math.sin(a) * 1300, p.y + Math.cos(a) * 1300, p);
      } else {
        const prey = this.ships.filter((s) => s.role === ROLE_MERCHANT && !s.escortOf);
        const m = prey[Math.floor(this.rnd() * prey.length)];
        if (m) this.spawnPirates(n, m.x + 800, m.y + 800, m);
      }
    }
  }

  // ------------------------------------------------------------------------------------------
  // AI
  // ------------------------------------------------------------------------------------------

  /** Damage per second of the guns she can work (the AI's own guns: a class-based estimate). */
  firepower(s: Ship): number {
    if (s.captured || s.overloadT >= 0 || s.down.includes('weapons')) return 0;
    let dps = 0;
    if (s.mounts.length) {
      for (const m of s.mounts) if (m.weapon >= 0) { const w = WEAPONS[m.weapon]; dps += (w.dmg * TIER_DMG[m.tier] * w.pellets) / w.cd; }
    } else if (s.pilot) {
      for (const f of s.fixed) if (f) { const w = WEAPONS[f.weapon]; dps += (w.dmg * TIER_DMG[f.tier] * w.pellets) / w.cd; }
    } else {
      if (s.def.guns > 0) dps += s.def.gunDmg / s.def.gunCd;
      dps += s.def.missiles * 10;
    }
    return dps;
  }

  /** Roughly how much fight a ship has in her: what she can take times what she can give. */
  power(s: Ship): number {
    return (s.hull + s.shield) * (1 + this.firepower(s));
  }

  /** A pilot's weight in a fight: their ship, and the party's ships flying within 1,500 units of them. */
  private pilotPower(by: Pilot): number {
    let p = this.power(by.ship);
    for (const o of this.pilots)
      if (o !== by && o.ship.alive && !o.berthed && Math.hypot(o.ship.x - by.ship.x, o.ship.y - by.ship.y) < 1500) p += this.power(o.ship);
    return p;
  }

  /** The raiders around a pirate (herself included), added up. */
  private gangPower(s: Ship): number {
    let p = this.power(s);
    for (const o of this.ships)
      if (o !== s && o.alive && !o.captured && o.role === ROLE_PIRATE && Math.hypot(o.x - s.x, o.y - s.y) < 1200) p += this.power(o);
    return p;
  }

  /** A raider (not a boss or a story ship) judges this pilot too strong to charge. */
  private tooStrong(s: Ship, o: Ship, gang: number): boolean {
    return s.role === ROLE_PIRATE && !s.tag && !s.committed && !!o.pilot && this.pilotPower(o.pilot) > 2 * gang;
  }

  /** A lawful ship's anger runs down; it ends when the pilot has been gone a while, or is out of the sector's reach. */
  private cool(s: Ship, dt: number): void {
    s.grudgeT += dt;
    if (s.grudge > 0 && s.grudgeT > 3) s.grudge = Math.max(0, s.grudge - 0.3 * dt);
    if (s.fleeing > 0) s.fleeing -= dt;
    if (s.fleeFrom) {
      s.fleeT -= dt;
      // (A lawful ship far off but still being hit by the one she runs from, from long range, has not got away: keepUp.)
      s.fleeHitT += dt;
      const far = Math.hypot(s.fleeFrom.x - s.x, s.fleeFrom.y - s.y) > 2500 && (s.role === ROLE_PIRATE || s.fleeHitT > 6);
      if (s.fleeT <= 0 || !s.fleeFrom.alive || s.fleeFrom.cloaked || far) {
        // She got away: back to her business, and her quarrel with the one she ran from is over. (One with another
        // pilot she was fighting goes on.)
        const fled = s.fleeFrom;
        s.fleeFrom = null;
        s.fleeSaid = false;
        if (s.role === ROLE_PIRATE) s.fleeing = 0;
        else {
          s.grudge = 0;
          if (!s.provokedBy || s.provokedBy.ship === fled) this.nextFoe(s, s.provokedBy);
          else { const k = s.foes.findIndex((q) => q.ship === fled); if (k >= 0) s.foes.splice(k, 1); }
        }
      }
    }
    if (s.provoked <= 0) return;
    s.provoked -= dt;
    // (Another pilot she is fighting drops out of it on her own: at once when she is gone or docked, and after the
    // same 6 s far off that ends the quarrel with the one she is after, every hit of hers starting it again.)
    for (let i = s.foes.length - 1; i >= 0; i--) {
      const q = s.foes[i];
      if (!this.inFight(s, q, Infinity)) { s.foes.splice(i, 1); continue; }
      const t = Math.hypot(q.ship.x - s.x, q.ship.y - s.y) > 2500 ? (s.foeFar.get(q) ?? 0) + dt : 0;
      s.foeFar.set(q, t);
      if (t > 6) { s.foes.splice(i, 1); this.tell(q, `${s.label} STANDS DOWN`, C.orange); }
    }
    const by = s.provokedBy;
    let over = s.provoked <= 0;
    if (by) {
      const ps = by.ship;
      s.farT = ps.alive && Math.hypot(ps.x - s.x, ps.y - s.y) > 2500 ? s.farT + dt : 0;
      if (s.farT > 6 || !this.inFight(s, by, Infinity)) over = true;
    }
    if (!over) return;
    if (by && this.pilots.includes(by)) this.tell(by, `${s.label} STANDS DOWN`, C.orange);
    this.nextFoe(s, by);
  }

  /**
   * Is pilot `q` still in a fight with her: in the session, her ship alive and within `reach`, and not docked (a
   * gunner at a warship's battery counts as aboard: Pilot.berthed), landed or jumping out?
   */
  private inFight(s: Ship, q: Pilot, reach: number): boolean {
    return this.pilots.includes(q) && q.ship.alive && !q.berthed && !q.landed && !this.jumping(q)
      && Math.hypot(q.ship.x - s.x, q.ship.y - s.y) <= reach;
  }

  /** Her quarrel with `by` is over: she goes after the next pilot she is still fighting (Ship.foes) while its time lasts, or is done. */
  private nextFoe(s: Ship, by: Pilot | null): void {
    while (s.provoked > 0 && s.foes.length) {
      const q = s.foes.shift()!;
      if (q !== by && this.inFight(s, q, Infinity)) { s.provokedBy = q; s.farT = s.foeFar.get(q) ?? 0; return; }
    }
    s.provoked = 0;
    s.farT = 0;
    s.foes.length = 0;
    s.foeFar.clear();
    s.hitBy.clear();
  }

  /**
   * A hit in her quarrel with pilot `q` keeps it going (20 s more), and she is not away from `q` while she takes them:
   * running from `q`, she has not got away yet. (Another pilot's hits do not keep her running from `q`.)
   */
  private keepUp(r: Ship, q: Pilot): void {
    r.provoked = 20;
    r.grudgeT = 0;
    r.hitBy.set(q, this.time);
    if (r.provokedBy === q) r.farT = 0;
    else r.foeFar.set(q, 0);
    if (r.fleeFrom && r.fleeFrom === q.ship) { r.fleeT = Math.max(r.fleeT, 15); r.fleeHitT = 0; }
  }

  /** Is she an enemy to this pilot: hostile to her own ship, or (a gunner) to the warship she works aboard? */
  private atWar(by: Pilot, s: Ship): boolean {
    return this.hostile(by.ship, s) || (!!by.crewOf && this.hostile(by.crewOf, s));
  }

  /** Every patrol of her race near her takes her side against this pilot. */
  private callPatrols(s: Ship, by: Pilot): void {
    for (const o of this.ships)
      if (o.role === ROLE_PATROL && o.race === s.race && o !== s && o.alive && Math.hypot(o.x - s.x, o.y - s.y) < 800
        && !(o.provoked > 0 && (o.provokedBy === by || o.foes.includes(by)))) this.turnOn(o, by);
  }

  /** A lawful ship that has a pilot in her sights: fight, or run if the odds are bad (unarmed ships always run). */
  private lawStance(s: Ship): void {
    if (s.fleeFrom || s.provoked <= 0 || !s.provokedBy || s.tag || s.escortOf || s.mother || s.captured) return;
    const by = s.provokedBy, foe = by.ship;
    if (!foe.alive) return;
    let flee = this.firepower(s) <= 0;
    if (!flee) {
      let mine = this.power(s);
      for (const o of this.ships)
        if (o !== s && o.alive && !o.pilot && o.race === s.race && (o.role === ROLE_PATROL || o.role === ROLE_MERCHANT) && !o.fleeFrom
          && o.provoked > 0 && o.provokedBy === by && Math.hypot(o.x - s.x, o.y - s.y) < 1200 && this.firepower(o) > 0) mine += this.power(o);
      flee = mine < 0.5 * this.pilotPower(by);
    }
    if (!flee) return;
    s.fleeFrom = foe;
    s.fleeT = 15;
    // (Her flight's clock starts at that pilot's last hit on her, from however far: once far off, she has got away when
    // those hits have stopped for a while, and not while they go on landing.)
    s.fleeHitT = this.time - (s.hitBy.get(by) ?? -Infinity);
    if (!s.fleeSaid) { s.fleeSaid = true; this.tell(by, `${s.label}: BREAKING OFF`, C.orange); }
    this.callPatrols(s, by);
  }

  /** A raider picks her prey: pilots she cannot hope to beat are stalked from a distance instead. */
  private pirateTarget(s: Ship, range: number): Ship | null {
    const gang = s.tag || s.role === ROLE_BOSS ? 0 : this.gangPower(s);
    let best: Ship | null = null, bd = range, stalk: Ship | null = null, sd = range;
    // (A side episode's pack waits at her haunt for the party: she takes no prey that is far from it.)
    const keepHaunt = s.tag === 'pirates' && s.hauntX === s.hauntX;
    for (const o of this.ships) {
      if (!o.alive || o === s || o.cloaked || !this.hostile(s, o) || this.sheltered(o)) continue;
      if (keepHaunt && Math.hypot(o.x - s.hauntX, o.y - s.hauntY) > SIDE_PACK_LEASH) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y);
      if (gang > 0 && this.tooStrong(s, o, gang)) { if (d < sd) { sd = d; stalk = o; } continue; }
      if (d < bd) { bd = d; best = o; }
    }
    s.stalk = best ? null : stalk;
    return best;
  }

  private nearestHostile(s: Ship, range: number): Ship | null {
    let best: Ship | null = null, bd = range;
    for (const o of this.ships) {
      if (!o.alive || o === s || o.cloaked || !this.hostile(s, o)) continue;
      if (this.sheltered(o)) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  private think(s: Ship, dt: number): void {
    // (A bug thinks like a bug: it never cools off, judges a fight lost, flees, visits or uses a race's special.)
    if (s.fauna) { this.bugs.think(s, dt); return; }
    s.aiTimer -= dt;
    this.cool(s, dt);
    // What she cannot see she cannot chase.
    if (s.target && s.target.cloaked) s.target = null;
    if (s.stalk && s.stalk.cloaked) s.stalk = null;
    if (s.aiTimer <= 0) {
      s.aiTimer = (0.5 + this.rnd() * 0.5) * this.diff.think;
      if (this.rnd() < 0.15) s.orbit = -s.orbit;
      if (s.titan) {
        // A titan takes on whatever hostile comes in reach (her wing goes for it too); she never leaves her loop for it.
        s.target = this.nearestHostile(s, 2600 + s.length);
      } else if ((s.drone || s.wing) && s.mother) {
        // A swarm drone (or a fighter of a pilot's wing): what the ship that called her is after, else whatever is hostile near that ship.
        if (!s.mother.alive) s.mother = null;
        else {
          const want = this.specials.droneTarget(s.mother);
          if (want) s.target = want;
          else if (!s.target || !s.target.alive) s.target = this.nearestHostile(s.mother, 1500 + s.mother.length);
        }
      } else if (s.role === ROLE_PIRATE || s.role === ROLE_BOSS) {
        const keep = s.target && s.target.alive && Math.hypot(s.target.x - s.x, s.target.y - s.y) < 2000 + s.length && !this.sheltered(s.target)
          && !(s.target.pilot && this.tooStrong(s, s.target, this.gangPower(s)));
        if (keep) s.stalk = null;
        else s.target = this.pirateTarget(s, s.tag === 'pirates' ? SIDE_PACK_LEASH : s.tag ? 9000 * this.layout : 1500 + s.length);
      } else if (s.mother) {
        // Carrier wing: fight what threatens the carrier, otherwise fly escort.
        if (!s.mother.alive) s.mother = null;
        else if (!s.target || !s.target.alive) s.target = this.nearestHostile(s.mother, 1800 + s.mother.length);
      } else if (s.tag === 'ally') {
        // Razz's allies in the finale: the Ashgrave first, else whatever is hostile near Razz.
        const boss = this.ships.find((q) => q.alive && q.tag === 'boss');
        s.target = boss ?? this.nearestHostile(this.host.ship, 2500);
      } else if (s.role === ROLE_PATROL) {
        const t = this.nearestHostile(s, 1300 + s.length);
        s.target = t && s.home && Math.hypot(t.x - s.home.x, t.y - s.home.y) < 2600 ? t : null;
      } else if (s.role === ROLE_MERCHANT) {
        // She goes for the pilot who shot at her.
        const foe = s.provoked > 0 ? (s.provokedBy ?? this.host).ship : null;
        s.target = foe && foe.alive && !foe.cloaked ? foe : this.nearestHostile(s, 600);
      }
      if (s.role === ROLE_PATROL || s.role === ROLE_MERCHANT) this.lawStance(s);
    }
    // Running: her eyes stay on what she is running from.
    if (s.fleeFrom && s.fleeFrom.alive) s.target = s.fleeFrom;
    if (s.target && !s.target.alive) s.target = null;

    let tx: number, ty: number, mode: 'go' | 'fight' | 'flee' = 'go';
    if (s.titan && s.route) {
      [tx, ty] = this.titanCourse(s);
    } else if (s.role === ROLE_MERCHANT) {
      const dest = s.dest ?? this.stations[0];
      tx = dest.x; ty = dest.y;
      if (s.fleeFrom || (s.target && s.target.role >= ROLE_PIRATE)) mode = 'flee';
      if (Math.hypot(dest.x - s.x, dest.y - s.y) < dest.dockRange) {
        // Now and then a free trader puts in at a free point for a while, then goes on elsewhere.
        if (!s.escortOf && !s.job && !s.tag && !s.mother && !s.captured && mode !== 'flee' && s.provoked <= 0
          && this.visits(s.role, dest) && this.startVisit(s, dest)) return;
        s.alive = false; // docked at its destination
        if (s.escortOf) this.completeMission(s.escortOf);
        if (s.tag === 'vip') { for (const q of this.storyParty()) this.tell(q, `${s.label} HAS MADE PORT`, C.cyan); this.story.onEvent('arrived'); }
        if (s.job && s.lead && !s.job.done && !s.job.failed) {
          s.job.failed = true;
          const owner = this.ownerOf(s.job);
          if (owner) {
            this.hear(owner, 'missionFail');
            this.tell(owner, 'THE SHIP IN DISTRESS MADE PORT', C.cyan);
          }
        }
        return;
      }
      if ((s.escortOf || s.tag === 'vip') && (this.convoyHeld(s) || (mode !== 'flee' && this.escortHolds(s, dest)))) {
        s.aiSteer = 0;
        s.aiThrust = 0;
        s.boosting = false;
        return;
      }
    } else if (s.target) {
      tx = s.target.x; ty = s.target.y; mode = s.fleeFrom && s.role !== ROLE_PIRATE ? 'flee' : 'fight';
    } else if (s.stalk && s.stalk.alive && s.role === ROLE_PIRATE) {
      // Prey too strong to charge: circle her at a respectful distance.
      const a = this.time * 0.15 * s.orbit + s.inst.id;
      tx = s.stalk.x + Math.sin(a) * 1300;
      ty = s.stalk.y + Math.cos(a) * 1300;
    } else if (s.mother && s.mother.titan && s.cls !== C_FIGHTER) {
      [tx, ty] = this.escortStation(s, s.mother);
    } else if (s.mother) {
      const a = this.time * 0.4 * s.orbit + s.inst.id;
      const r = s.mother.half + 160;
      tx = s.mother.x + Math.sin(a) * r;
      ty = s.mother.y + Math.cos(a) * r;
    } else if (s.tag === 'ally') {
      // Nothing to fight: keep station on Razz.
      const h = this.host.ship, a = this.time * 0.1 * s.orbit + s.inst.id;
      tx = h.x + Math.sin(a) * (300 + s.half); ty = h.y + Math.cos(a) * (300 + s.half);
    } else if (s.role === ROLE_PATROL && s.home) {
      const a = this.time * (s.length >= CAPITAL_LEN ? 0.03 : 0.12) * s.orbit + s.inst.id;
      tx = s.home.x + Math.sin(a) * (s.home.dockRange + 350 + s.half);
      ty = s.home.y + Math.cos(a) * (s.home.dockRange + 350 + s.half);
    } else if (s.job && s.job.x !== undefined && s.job.y !== undefined && (s.job.kind === 'hunt' || s.job.kind === 'recover')) {
      // A hunted raider keeps to her haunt; scavengers stay with what they found.
      const a = this.time * 0.05 * s.orbit + s.inst.id;
      tx = s.job.x + Math.sin(a) * 320;
      ty = s.job.y + Math.cos(a) * 320;
    } else {
      // Idle pirates drift back toward the den. Where there is none (or for side-episode pirate packs), each keeps
      // to her own haunt, where she came in: they used to make for the middle of the map, every raider in one brawl.
      const den = s.tag !== 'pirates' && this.sector.denIndex >= 0 ? this.stations[this.sector.denIndex] : null;
      if (!den && s.hauntX !== s.hauntX) { s.hauntX = clamp(s.x, 1500, this.span - 1500); s.hauntY = clamp(s.y, 1500, this.span - 1500); }
      const hx = den ? den.x : s.hauntX, hy = den ? den.y : s.hauntY;
      tx = hx + Math.sin(s.inst.id) * 700; ty = hy + Math.cos(s.inst.id) * 700;
    }

    const dx = tx - s.x, dy = ty - s.y;
    const dist = Math.hypot(dx, dy);
    const toT = Math.atan2(dx, dy);
    const big = s.length >= CAPITAL_LEN;
    // Warships hold their batteries' range and turn broadside; small craft close in.
    const standoff = big ? 400 + s.length * 0.75 : s.mounts.length ? 420 : 120 + s.length * 1.2;
    let desired = toT, thrust = -1, steer = 2.2;
    if (mode === 'flee') {
      const fx = s.target!.x - s.x, fy = s.target!.y - s.y;
      // A merchant bends her run toward port; everyone else just gets away. (Bent round the short way:
      // averaging the two angles as plain numbers turned her the wrong way where they straddle due south.)
      const away = Math.atan2(-fx, -fy);
      desired = s.role === ROLE_MERCHANT ? away + wrapAngle(toT - away) * 0.4 : away;
      s.boosting = s.boost > 0.2;
    } else if (mode === 'fight') {
      if (s.hull < s.hullMax * 0.2 && s.role === ROLE_PIRATE && !s.tag && s.fleeing <= 0) s.fleeing = 3;
      if (s.fleeing > 0) {
        desired = toT + Math.PI;
      } else if (s.mounts.length) {
        // A warship holds her batteries' range off her foe's hull: inside it she opens out, at it she
        // circles broadside on, beyond it she closes. (Steering only part way off her foe inside the
        // range still closed it, and two warships ended hull to hull where few turrets could bear.)
        const off = dist - (s.target?.rad ?? 0);
        if (off < standoff * 0.75) desired = toT + s.orbit * 1.95;
        else if (off < standoff * 1.4) desired = toT + s.orbit * 1.4;
        else if (off < standoff * 2) desired = toT + s.orbit * 0.35;
      } else {
        // A nose-gunned hull turns and fights (the difficulty pass, 2026-11): she holds her nose on her foe's
        // lead, eases off inside a few hundred units to turn inside him rather than overshoot, slides past
        // rather than ram, burns to close, jinks out of his arc when he is on her tail, and breaks off to get
        // her shields back when she is hurt. A gang splits: the first in draws him, the others swing round to
        // his flank and tail first. (Before, she made a pass and ran out to three times her standoff, and had
        // a pilot in her arc on under one frame in ten.)
        const D = this.diff, t = s.target!;
        const gap = dist - t.rad - s.rad;
        let boost = false;
        if (s.shield <= 0 && s.hull < s.hullMax * D.breakAt && gap < 700) s.extending = true;
        else if (s.extending && (s.shield > s.shieldMax * 0.5 || gap > 1100)) s.extending = false;
        if (s.extending) {
          desired = toT + Math.PI + s.orbit * 0.5;
          thrust = 1;
          boost = D.boost && s.boost > 0.2;
        } else {
          const lt = (D.lead * dist) / 420;
          let ax = t.x + (t.vx - s.vx * 0.5) * lt, ay = t.y + (t.vy - s.vy * 0.5) * lt;
          const slot = D.team && gap > 240 ? this.gangSlot(s, t) : 0;
          if (slot > 0) {
            // Her flank (alternate sides) and tail, a few hundred units off.
            const side = slot & 1 ? 1 : -1, hx = Math.sin(t.heading), hy = Math.cos(t.heading);
            ax = t.x - hx * 200 + hy * side * 260;
            ay = t.y - hy * 200 - hx * side * 260;
          }
          desired = Math.atan2(ax - s.x, ay - s.y);
          const closing = -((t.vx - s.vx) * dx + (t.vy - s.vy) * dy) / Math.max(1, dist);
          // Point blank: the two would circle nose to tail, neither bearing. She opens out a couple of hundred
          // units at a burn and turns in again (her foe may get a shot at her back as she goes).
          // (Then a moment before she will open out again: positive, opening; negative, the wait.)
          if (s.opening > 0) { s.opening -= dt; if (gap > 200 || s.opening <= 0) s.opening = -1.2; }
          else if (s.opening < 0) s.opening = Math.min(0, s.opening + dt);
          else if (gap < 25 + s.length && Math.abs(wrapAngle(toT - s.heading)) > 0.6) s.opening = 0.9;
          if (s.opening > 0) { desired = toT + s.orbit * 1.9; thrust = 1; }
          // In her guns' reach with her nose on him: she holds the range and trades fire, edging round.
          else if (gap < 280 && Math.abs(wrapAngle(toT - s.heading)) < 0.5) { thrust = closing > 25 ? -0.4 : 0.25; desired += s.orbit * 0.1; }
          else if (gap < 260) thrust = closing > 70 ? 0.15 : 0.65;
          else thrust = 1;
          boost = D.boost && gap > 650 && s.boost > 0.5 && Math.abs(wrapAngle(desired - s.heading)) < 0.35;
          // On her tail: a foe close behind with her in his arc. She jinks out of it, burning.
          const foeAim = Math.abs(wrapAngle(Math.atan2(s.x - t.x, s.y - t.y) - t.heading));
          if (s.jinkT <= 0 && foeAim < 0.3 && gap < 450 && Math.abs(wrapAngle(toT - s.heading)) > 1.6 && this.rnd() < D.evade * dt * 4) {
            s.jinkT = 0.5 + this.rnd() * 0.6;
            s.orbit = this.rnd() < 0.5 ? -1 : 1;
          }
          if (s.jinkT > 0) {
            s.jinkT -= dt;
            desired = s.heading + s.orbit * 1.3;
            thrust = 1;
            boost = D.boost && s.boost > 0.2;
          }
        }
        steer = D.steer;
        s.boosting = boost;
      }
      if (s.mounts.length || s.fleeing > 0) s.boosting = false;
    } else {
      s.boosting = false;
    }
    // Avoid rocks ahead.
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    let avoid = 0;
    if (!big) this.nearRocks(s.x + fx * 60, s.y + fy * 60, (r) => {
      const rx = r.x - s.x, ry = r.y - s.y;
      const ahead = rx * fx + ry * fy;
      if (ahead < 0 || ahead > 140 + s.length) return;
      const side = rx * fy - ry * fx;
      if (Math.abs(side) < r.r + s.rad + 12) avoid += side > 0 ? -1.2 : 1.2;
    });
    s.aiSteer = clamp(wrapAngle(desired - s.heading) * steer + avoid, -1, 1);
    s.aiThrust = thrust >= 0 ? thrust : mode === 'go' ? (dist > 200 ? 1 : 0.5) : dist > standoff || mode === 'flee' || (mode === 'fight' && !s.mounts.length) ? 1 : 0.55;
    // Her race's special, if this is the moment for it.
    if (this.npcSpecials) this.specials.npc(s, mode, dt);

    // Weapons (warships fire their batteries in updateMounts).
    const t = s.target;
    if (s.mounts.length || !t || mode === 'flee' && s.role !== ROLE_MERCHANT) return;
    const tdist = Math.hypot(t.x - s.x, t.y - s.y);
    const range = 340 + s.length;
    if (tdist > range) return;
    // Running ships hold their fire unless the foe is on top of them.
    if ((s.fleeFrom || s.fleeing > 0) && tdist - t.rad - s.rad > 150) return;
    const aimErr = Math.abs(wrapAngle(toT - s.heading));
    const turreted = s.def.guns >= 3;
    const colors = s.role >= ROLE_PIRATE ? LASER_PIRATE : LASER_LAWFUL;
    const nshot = this.gridShot();
    this.sfxAt = nshot?.at;
    const D = this.diff;
    if (s.cd1 <= 0 && (turreted || aimErr < D.arc) && nshot) {
      s.cd1 = s.def.gunCd * (s.role === ROLE_BOSS ? 1.6 : s.def.guns < 3 ? LIGHT_CD : 2.6) * D.reload * (0.8 + this.rnd() * 0.4);
      const lead = tdist / 420;
      const ax = t.x + t.vx * lead - s.x, ay = t.y + t.vy * lead - s.y;
      const ang = Math.atan2(ax, ay) + (this.rnd() - 0.5) * D.spread;
      this.fireGun(s, Math.sin(ang), Math.cos(ang), 420, s.def.gunDmg * (s.role === ROLE_BOSS ? 1.2 : s.def.guns < 3 ? LIGHT_DMG : 0.8), colors, 0, Math.hypot(ax, ay));
    }
    if (s.def.missiles > 0 && s.cd2 <= 0 && tdist > (s.def.guns < 3 ? LIGHT_MIS_MIN : 160) && nshot && this.rnd() < 0.5) {
      s.cd2 = ((s.role === ROLE_BOSS ? 2.2 : s.def.guns < 3 ? LIGHT_MIS : 4.5) * D.missile) / s.def.missiles;
      this.fireMissile(s, t);
    }
    this.sfxAt = undefined;
  }

  // ------------------------------------------------------------------------------------------
  // Weapons
  // ------------------------------------------------------------------------------------------

  /**
   * The story's last boss, Halvarn's flagship: a Helios dreadnought (also staged by the combat tests), her hull
   * and shields set by the difficulty (difficulty.ts ashHull, ashShield; tuned with the balance sim). With
   * `bellows`, her shields are out for the difficulty's window (the Bellows hit at the Seam burned her generators).
   */
  placeAshgrave(x: number, y: number, heading: number, bellows = false): Ship {
    const s = this.placeShip(this.makeShip(R_HELIOS, C_DREADNOUGHT, ROLE_BOSS), x, y, heading);
    const D = this.diff;
    s.tag = 'boss';
    s.label = 'ASHGRAVE (HALVARN)';
    s.hullMax = s.hull = Math.round(s.def.hull * D.ashHull);
    s.shieldMax = s.shield = Math.round(s.def.shield * D.ashShield);
    if (bellows) this.bellowsOut(s, D.bellows);
    return s;
  }

  /**
   * The patched Ashgrave in Last Stand: her hull
   * and shields at ASH_PATCHED of the finale's; no Bellows this time, so her shields are up (balance sim, rk-*).
   */
  patchAshgrave(s: Ship): void {
    s.label = 'ASHGRAVE (HALVARN, PATCHED)';
    s.hullMax = s.hull = Math.round(s.hullMax * ASH_PATCHED);
    s.shieldMax = s.shield = Math.round(s.shieldMax * ASH_PATCHED);
  }

  /** Seconds the Ashgrave's shields stay out (the Bellows), and the ship it holds them down on. */
  bellowsT = 0;
  private bellowsShip: Ship | null = null;
  private bellowsOut(s: Ship, sec: number): void {
    s.shield = 0;
    s.shieldDelay = Math.max(s.shieldDelay, sec);
    this.bellowsShip = s;
    this.bellowsT = sec;
  }

  /** A ship on the pilots' side: flown or crewed by one, or a wing or drone one called out. */
  private pilotSide(s: Ship): boolean {
    return !!s.pilot || s.crew.length > 0 || (!!s.mother && (!!s.mother.pilot || s.mother.crew.length > 0));
  }

  /**
   * Her place in a gang on the same foe (0: she draws him head on; 1, 2...: she swings round his flank first).
   * The gang: nose-gunned hulls of her side after him within 1500 units, in the order they were made.
   */
  private gangSlot(s: Ship, t: Ship): number {
    let k = 0;
    for (const o of this.ships)
      if (o !== s && o.alive && o.target === t && !o.mounts.length && !o.pilot && o.inst.id < s.inst.id
        && (o.role >= ROLE_PIRATE) === (s.role >= ROLE_PIRATE) && !o.extending && Math.abs(o.x - t.x) + Math.abs(o.y - t.y) < 1500) k++;
    return k;
  }

  /** What a ship's guns do just now, against the usual: more for a few seconds after an Ambush Lunge. */
  private gunMul(s: Ship): number {
    return s.buffed ? SPECIALS.lunge.mul : 1;
  }

  /**
   * The bearing from the muzzle at this.tmp that meets the aim line (ax, ay from the ship's centre) `conv` units out.
   * Nose guns sit out on the hull's width, a quarter of it either side: fired parallel to the aim line they pass
   * either side of a hull narrower than the shooter's (the redesigned fleet's wide hulls, 2026-11). 0: parallel.
   */
  private converge(s: Ship, ax: number, ay: number, conv: number): number {
    if (conv <= 0) return Math.atan2(ax, ay);
    return Math.atan2(s.x + ax * conv - this.tmp.x, s.y + ay * conv - this.tmp.y);
  }

  private fireGun(s: Ship, ax: number, ay: number, speed: number, dmg: number, col: number[], jitter: number, conv = 0): void {
    const g = s.guns;
    const n = g.length / 3;
    const gi = (s.gunSide = (s.gunSide + 1) % n);
    sfx('laser', { x: s.x, y: s.y, size: s.length, at: this.sfxAt });
    this.stacks.localToWorld(s.inst, g[gi * 3], g[gi * 3 + 1], g[gi * 3 + 2], this.tmp);
    const a = this.converge(s, ax, ay, conv) + (this.rnd() - 0.5) * jitter;
    const vx = Math.sin(a) * speed + s.vx * 0.5, vy = Math.cos(a) * speed + s.vy * 0.5;
    this.bolts.push({
      x: this.tmp.x, y: this.tmp.y, z: this.tmp.z, vx, vy, vz: -this.tmp.z * 2,
      life: 0.95, dmg: dmg * this.gunMul(s), pen: 0, thick: true, len: 0.028, owner: s, core: col[0], glow: col[1], missile: null, target: null, k: 0,
    });
    for (let i = 0; i < 3; i++)
      this.particles.spawn(this.tmp.x, this.tmp.y, this.tmp.z, vx * 0.05 + (this.rnd() - 0.5) * 20, vy * 0.05 + (this.rnd() - 0.5) * 20, (this.rnd() - 0.5) * 10, 0.12, 1.6, SPARK, 0, 6);
  }

  /** One shot from a light hull's nose hardpoint `i`, with the gun fitted there. */
  private fireFixed(s: Ship, i: number, f: Fit, ax: number, ay: number, dmg: number, conv = 0): void {
    const spec = WEAPONS[f.weapon], fx = FIXED[f.weapon], g = s.guns, n = Math.max(1, g.length / 3), gi = i % n;
    sfx(f.weapon === W_LASER ? 'laser' : 'cannon', { x: s.x, y: s.y, size: f.weapon === W_LASER ? s.length : s.length * 6, at: this.sfxAt });
    this.stacks.localToWorld(s.inst, g[gi * 3], g[gi * 3 + 1], g[gi * 3 + 2], this.tmp);
    const a = this.converge(s, ax, ay, conv) + (this.rnd() - 0.5) * (0.02 + spec.spread);
    const vx = Math.sin(a) * fx.speed + s.vx * 0.5, vy = Math.cos(a) * fx.speed + s.vy * 0.5;
    const core = spec.core === null ? LASER_PLAYER[0] : hex(spec.core), glow = spec.glow === null ? LASER_PLAYER[1] : hex(spec.glow);
    this.bolts.push({
      x: this.tmp.x, y: this.tmp.y, z: this.tmp.z, vx, vy, vz: -this.tmp.z * 2,
      life: 0.95, dmg: dmg * this.gunMul(s), pen: spec.pen, thick: f.weapon !== W_LASER || f.tier >= 3, len: f.weapon === W_LASER ? 0.028 : 0.02, owner: s, core, glow, missile: null, target: null, k: f.weapon === W_LASER ? 1 : 2,
    });
    for (let k = 0; k < (f.weapon === W_LASER ? 3 : 6); k++)
      this.particles.spawn(this.tmp.x, this.tmp.y, this.tmp.z, vx * 0.05 + (this.rnd() - 0.5) * 20, vy * 0.05 + (this.rnd() - 0.5) * 20, (this.rnd() - 0.5) * 10, 0.12, 1.6, SPARK, 0, 6);
  }

  private fireMissile(s: Ship, target: Ship | null, from?: Mount, by: Pilot | null = null, mul = 1, dir?: number): void {
    sfx('missile', { x: s.x, y: s.y, size: s.length, at: this.sfxAt });
    if (from) this.stacks.localToWorld(s.inst, from.lx, from.ly, from.lz + 2, this.tmp);
    else this.stacks.localToWorld(s.inst, 0, s.texLen * 0.1, -2, this.tmp);
    const inst = makeInstance(this.models.missile, this.id());
    inst.scale = from ? Math.min(3, 1 + s.scale * 0.6) : 1;
    // A light hull's rack throws the missile out of the nose, a warship's launcher out along its bearing
    // (`dir`: ahead or abeam, launchBearing); either way the missile then turns for its target.
    const a = dir ?? (from ? s.heading + from.yaw : s.heading);
    const fx = Math.sin(a), fy = Math.cos(a);
    this.bolts.push({
      x: this.tmp.x, y: this.tmp.y, z: this.tmp.z,
      vx: fx * 160 + s.vx, vy: fy * 160 + s.vy, vz: 0,
      life: from ? 6 : 3.6, dmg: 45 * mul, pen: 0.04, thick: false, len: 0, owner: s, core: 0, glow: 0, missile: inst, target, k: 5,
    });
    if (by) this.bolts[this.bolts.length - 1].by = by;
  }

  /**
   * Whether a shot `owner` fired may hit `s` (`by`: the pilot whose shot it is, a gunner aboard a friend's warship; else
   * the owner's pilot). When it may not only because `s` is a friendly lawful ship her pilot's shot goes through, it
   * leaves that pilot in `spared` (strayAt: the ship hails her), else `spared` is null.
   */
  private canHit(owner: Ship, s: Ship, back: Ship | null = null, kind = 0, by: Pilot | null = null): boolean {
    this.spared = null;
    if (s === owner || !s.alive) return false;
    // (A lancer circling high, the broodmother sunk in the cloud: out of reach.)
    if (s.fauna && !this.bugs.hittable(s)) return false;
    if (s.pilot && ((s.pilot.berthed && !this.latched(s.pilot)) || s.pilot.dodging)) return false;
    // (Nor do a boarded ship's own shots hit the ships latched to her.)
    if (s.pilot && s.pilot.boardSeq.ship === owner && this.latched(s.pilot)) return false;
    // (A mirror knows a friend's maneuver only by the roll or the loop the host says it adds.)
    if (this.mirror && s.pilot && s.pilot !== this.local && (Math.abs(s.xRoll) > 0.5 || Math.abs(s.xPitch) > 0.5)) return false;
    // (A shot a prism ward turned back can always hit whoever fired it.)
    if (back === s) return true;
    // (An auto turret's shot goes through everything it may not shoot.)
    if (kind === K_AUTO) return this.autoValid(owner, s);
    if (owner.pilot) {
      // A pilot hits no other pilot nor another pilot's wing: no friendly fire.
      const theirs = s.pilot ?? s.mother?.pilot ?? null;
      // (Nor their own swarm drones, which fly in among what they are shooting at.)
      if (theirs !== null) return theirs === owner.pilot && !s.drone && !s.wing;
      // Nor a friendly lawful ship: the shot goes on through her, and she asks what that was (strayAt). It is judged by
      // whose shot it is: a gunner's aboard a friend's warship by the gunner's own standing and quarrels, though it
      // also lands on a ship fighting the warship. (A shot a prism ward turned back goes through without a word.)
      const shooter = by ?? owner.pilot;
      if (this.spares(shooter, s) && (shooter === owner.pilot || this.spares(owner.pilot, s))) { this.spared = back ? null : shooter; return false; }
      return true;
    }
    return this.hostile(owner, s);
  }

  private updateBolts(dt: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      // (A beam pulse hit as it fired: it only shows until it fades.)
      if (isBeam(b)) { if (b.life <= 0) this.bolts.splice(i, 1); continue; }
      if (b.missile) {
        const sp = Math.hypot(b.vx, b.vy);
        let ang = Math.atan2(b.vx, b.vy);
        // (A pilot's missile whose quarry is a friendly ship again, no longer hers to hit, flies on blind.)
        if (b.target && (b.by || b.owner.pilot) && !this.canHit(b.owner, b.target, b.back ?? null, b.k, b.by ?? null) && this.spared) b.target = null;
        if (b.target && b.target.alive && !b.target.cloaked && this.sector.nebulaAt(b.x, b.y) <= 70) {
          const want = Math.atan2(b.target.x - b.x, b.target.y - b.y);
          ang += clamp(wrapAngle(want - ang), -3.6 * dt, 3.6 * dt);
          b.vz = (b.target.z - b.z) * 2;
        }
        const ns = Math.min(330, sp + 260 * dt);
        b.vx = Math.sin(ang) * ns;
        b.vy = Math.cos(ang) * ns;
        b.missile.yaw = ang;
        if (this.rnd() < 0.8)
          this.particles.spawn(b.x, b.y, b.z, (this.rnd() - 0.5) * 6, (this.rnd() - 0.5) * 6, (this.rnd() - 0.5) * 3, 0.7, 1.8, MISSILE_SMOKE, 0, 1.5);
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (Math.abs(b.z) < 0.5) b.vz = 0;
      if (b.missile) { b.missile.x = b.x; b.missile.y = b.y; b.missile.z = b.z; }

      let dead = b.life <= 0;
      if (dead && b.missile) this.explode(b.x, b.y, b.z, 0.6, null);
      // (An acid glob that comes down on nothing still splashes where it lands.)
      if (dead && b.k === K_ACID) this.bugs.splash(b, null);
      if (!dead && b.k !== K_AUTO) {
        this.nearRocks(b.x, b.y, (r) => {
          const dx = b.x - r.x, dy = b.y - r.y;
          if (dx * dx + dy * dy > r.r * r.r) return false;
          this.damageRock(r, b.dmg, b.owner.pilot !== null);
          this.sparks(b.x, b.y, b.z, 5, DUST);
          if (b.missile) this.explode(b.x, b.y, b.z, 0.7, null);
          if (b.k === K_ACID) this.bugs.splash(b, null);
          dead = true;
          return true;
        });
      }
      if (!dead) {
        for (const s of this.ships) {
          if (!this.canHit(b.owner, s, b.back ?? null, b.k, b.by ?? null)) {
            // (A pilot's shot meeting a friendly lawful ship goes on through her: she hails the pilot instead, strayAt.)
            const q = this.spared;
            if (q && Math.abs(b.x - s.x) <= s.half + s.rad && Math.abs(b.y - s.y) <= s.half + s.rad && this.hullDist(s, b.x, b.y) <= 0) this.strayAt(q, s);
            continue;
          }
          if (Math.abs(b.x - s.x) > s.half + s.rad || Math.abs(b.y - s.y) > s.half + s.rad) continue;
          if (this.hullDist(s, b.x, b.y) > 0) continue;
          // A prism ward sends a bolt back where it came from (missiles get through).
          if (s.warded && !b.missile) { this.specials.reflect(b, s); dead = true; break; }
          this.damage(s, b.dmg, b.x, b.y, b.z, b.owner, b.pen, b.by ?? null, b.k);
          dead = true;
          if (b.missile) this.explode(b.x, b.y, b.z, 0.7, null);
          if (b.k === K_ACID) this.bugs.splash(b, s);
          break;
        }
      }
      if (dead) this.bolts.splice(i, 1);
    }
  }

  /** A hit that reached her hull, into her ring of the last four (Ship.hullHits): its bearing off her nose and when. */
  private hullHit(s: Ship, x: number, y: number): void {
    const k = (s.hullHitN & 3) * 2;
    s.hullHits[k] = wrapAngle(Math.atan2(x - s.x, y - s.y) - s.heading);
    s.hullHits[k + 1] = this.time;
    s.hullHitN++;
  }

  private damage(s: Ship, dmg: number, x: number, y: number, z: number, attacker: Ship | null, pen = 0, gunner: Pilot | null = null, kind = 0): void {
    if (this.mirror) {
      // The host keeps the score; a hit here only shows and sounds.
      if (this.replaying) return;
      s.hitT = 0;
      sfx(s.shield > 0 ? 'shieldHit' : 'hullHit', { x: s.x, y: s.y, size: s.length });
      // (The host's word says whether this one breaks it: shields.observe sees it go.)
      if (s.shield > 0 && s.shieldMax > 0) this.shields.hit(s, x, y, z, this.time, s.shield / s.shieldMax, false);
      else { s.inst.flash = s.length >= CAPITAL_LEN ? 0.35 : 1; this.hullHit(s, x, y); }
      this.sparks(x, y, z, s.shield > 0 ? 4 : 8, s.shield > 0 ? SHIELD_SPARK : SPARK);
      return;
    }
    if (s.pilot?.debugGod) return;
    // The flight sim: a hit only shows (nothing is hurt, so nothing is killed, looted or held against Razz).
    if (this.tutorial?.absorb(s, attacker, dmg)) {
      const up = s.shield > 0 && s.shieldMax > 0;
      if (up) this.shields.hit(s, x, y, z, this.time, s.shield / s.shieldMax, false);
      else s.inst.flash = 1;
      sfx('shieldHit', { x: s.x, y: s.y, size: s.length });
      this.sparks(x, y, z, 4, up ? SHIELD_SPARK : SPARK);
      return;
    }
    // The difficulty: how hard the world hits a pilot's side, and how much it takes from one (NPC on NPC is as it is).
    // A warship's armour: what gets through her shields from a light hull's guns is cut down. Warship on warship
    // is scaled by `cap` (1 on NORMAL: the capital-ship balance stands).
    let armour = 1;
    if (attacker && attacker !== s) {
      // (Razz's allies in the finale count as Razz's side: the world hits them as it hits a pilot.)
      const D = this.diff, mine = this.pilotSide(s) || s.tag === 'ally', theirs = this.pilotSide(attacker) || attacker.tag === 'ally';
      if (mine && !theirs) {
        dmg *= s.mounts.length ? D.cap : attacker.mounts.length ? D.wdmg : D.dmg;
        // (The Ashgrave's guns, on Razz's side: the finale's tuning, difficulty.ts ashDmg.)
        if (attacker.tag === 'boss') dmg *= D.ashDmg;
      } else if (theirs && !mine) {
        if (!s.mounts.length) dmg *= D.taken;
        else if (!attacker.mounts.length) armour = D.armour;
        else dmg /= D.cap;
      }
    }
    // The broodmother's hide takes half; her gland sacs are her weak points.
    if (s.fauna && s.fauna.kind === K_BROOD) dmg = this.bugs.hitBrood(s, dmg, x, y);
    s.shieldDelay = Math.max(s.shieldDelay, 2.5);
    s.hitT = 0;
    /** The pilot whose shot this was, if it was one's (a gunner's own, from a friend's warship). */
    const by = gunner ?? (attacker ? attacker.pilot : null);
    // Penetrating weapons put part of every hit straight into the hull.
    let rest = dmg * (1 - pen);
    const hadShield = s.shield > 0;
    if (s.shield > 0) {
      const absorbed = Math.min(s.shield, rest);
      s.shield -= absorbed;
      rest -= absorbed;
      if (s.shield <= 0) {
        if (s.pilot) { this.hear(s.pilot, 'shieldDown'); this.tell(s.pilot, 'SHIELDS DOWN', C.red); }
        else if (s.cls >= C_FRIGATE && s.shieldMax > 0) {
          // A warship's collapsed shields take a while to restart: the window for boarders.
          s.shieldDelay = 8;
          if (by && !s.captured && this.atWar(by, s)) { this.hear(by, 'comm'); this.tell(by, T_SHIELDS(s.label), C.orange); }
        }
      }
    }
    rest = (rest + dmg * pen) * armour;
    sfx(hadShield && rest <= 0 ? 'shieldHit' : 'hullHit', { x: s.x, y: s.y, size: s.length });
    // The shield shows where it took the hit (and shatters if this one took it down); the hull flashes white only when it is hurt.
    if (hadShield && s.shieldMax > 0) this.shields.hit(s, x, y, z, this.time, s.shield / s.shieldMax, s.shield <= 0);
    // (The breaking hit's flash is held down: the shield's shatter is what shows.)
    if (!hadShield || rest > 0) s.inst.flash = s.length >= CAPITAL_LEN || hadShield ? 0.35 : 1;
    if (rest > 0) this.hullHit(s, x, y);
    s.hull -= rest;
    // With a boarding party aboard she cannot be shot out from under them: she holds together until they are off (or the reactor goes).
    if (s.raid && s.hull < 1) s.hull = 1;
    this.sparks(x, y, z, rest > 0 ? 8 : 4, rest > 0 ? SPARK : SHIELD_SPARK);
    // Shooting lawful ships has consequences. (A pilot's shot never gets here on a friendly one: canHit lets it through
    // and she hails instead, World.strayAt. What lands here is on a ship already hostile to her, or a captured one.)
    // (An auto turret's hits hold no grudge and make no tick: it only ever shoots at ships already fighting the pilot.)
    if (by && kind !== K_AUTO) this.grief(s, by, dmg);
    // The pilot's own shot landing on an enemy: a quiet tick in her ship, a few times a second at most (and not on a wreck already going up).
    if (by && kind !== K_AUTO && by.ship !== s && s.overloadT < 0 && this.time - by.tickAt > 0.07 && this.atWar(by, s)) { by.tickAt = this.time; this.hear(by, 'hitTick'); }
    // A raider meeting something far stronger than her gang breaks off, and keeps away from it for a while.
    if (by && s.role === ROLE_PIRATE && !s.tag && !s.committed && !s.captured && s.fleeing <= 0 && !by.ship.cloaked && this.pilotPower(by) > 3 * this.gangPower(s)) {
      s.fleeing = 12;
      s.fleeT = 12;
      s.fleeFrom = by.ship;
      s.target = by.ship;
    }
    if (s.target === null && attacker && attacker !== s && !attacker.cloaked && s.role !== ROLE_PLAYER && this.hostile(s, attacker)) s.target = attacker;
    // (The broodmother cannot be shot through one of her phases.)
    if (s.fauna) this.bugs.guard(s);
    if (s.hull <= 0 && s.alive) this.shotDown(s, attacker, gunner);
  }

  /**
   * Whether a pilot's shot goes through `s` without harm: a friendly lawful ship (a merchant or a patrol, not a pilot's
   * own nor a pilot's wing or drone, not a prize or a wreck) that is not hostile to her (World.hostile: not fighting
   * her, her people's standing with her above -50; a carrier's fighters as their carrier). She hails the pilot instead
   * (strayAt), and the pilot's answer decides whether they fight (answerStray).
   */
  spares(pilot: Pilot, s: Ship): boolean {
    if (s.role !== ROLE_MERCHANT && s.role !== ROLE_PATROL) return false;
    if (s.pilot || s.mother?.pilot || s.captured) return false;
    // (A guest's screen has the host's word for it, for every pilot: it knows too little to judge another's.)
    if (this.mirror) return (s.spareMask & pilotBit(pilot)) !== 0;
    return !this.hostile(pilot.ship, s);
  }

  /** The pilots `s` lets a shot through (spares), as a mask of pilotBit for the guests' screens; null: not a lawful ship. */
  spareMaskOf(s: Ship): number | null {
    if ((s.role !== ROLE_MERCHANT && s.role !== ROLE_PATROL) || s.pilot || s.mother?.pilot || s.captured) return null;
    let m = 0;
    for (const q of this.pilots) if (this.spares(q, s)) m |= pilotBit(q);
    return m;
  }

  /**
   * A pilot's shot went through a friendly lawful ship (spares): she hails the pilot, WATCH YOUR FIRE, with the two
   * replies (answerStray); a story ship (Mara's LANTERN, the finale's allies) only warns, so the story cannot be broken,
   * and so does any ship a gunner's shot went through: a gunner does not start a war for the warship she rides in.
   * One hail at a time, and not again from a ship she was sorry to lately (STRAY_QUIET). The host's to decide.
   */
  strayAt(pilot: Pilot, s: Ship): void {
    // (A swarm drone has no voice of her own: the ship that sent her out hails.)
    if (s.drone && s.mother && s.mother.alive && !s.mother.pilot) s = s.mother;
    if (this.mirror || pilot.strayHail || !s.alive || !pilot.ship.alive) return;
    if ((pilot.strayQuiet.get(s) ?? -Infinity) > this.time) return;
    pilot.strayHail = { ship: s, replies: !storyMark(s) && !pilot.crewOf, t: this.time };
    this.hear(pilot, 'comm');
  }

  /**
   * The pilot answers a ship's hail over her stray shot (Pilot.strayHail): 0 OH, I AM SORRY, and nothing comes of it
   * (the ship does not ask again for STRAY_QUIET s); 1 DIE, VILE SCUM!, and she turns on the pilot as a provoked ship
   * does (declare), and the pilot's shots hit her while the fight lasts. A story ship's hail takes no answer but sorry.
   * On a guest's screen the answer goes to the host with the ship it is for (`ref`, World.shipRef): the host takes it
   * for that ship's hail only, though one that closed unanswered a moment ago (STRAY_LATE) still counts.
   */
  answerStray(pilot: Pilot, i: number, ref: number | null = null): void {
    let h = pilot.strayHail;
    if (ref !== null && !this.mirror) {
      if (h && this.shipRef(h.ship) !== ref) h = null;
      const late = pilot.strayLate;
      if (!h && late && this.shipRef(late.ship) === ref && this.time - late.t < STRAY_LATE) h = late;
    }
    if (!h) return;
    if (h === pilot.strayHail) pilot.strayHail = null;
    pilot.strayLate = null;
    if (this.mirror) {
      this.strayAnswered = { id: this.shipRef(h.ship), t: this.time };
      this.ask?.('stray', i === 1 ? 1 : 0, this.shipRef(h.ship));
      return;
    }
    const s = h.ship;
    if (i === 1 && h.replies && s.alive && this.ships.includes(s) && this.spares(pilot, s)) this.declare(s, pilot);
    else pilot.strayQuiet.set(s, this.time + STRAY_QUIET);
  }

  /**
   * DIE, VILE SCUM!: she turns on the pilot (provoke): a carrier's fighter or a titan's escort as her mother does, the
   * whole group together (World.hostile goes by the mother). A contract she was part of, an escort or a call for help, fails.
   */
  private declare(s: Ship, by: Pilot): void {
    let lead = s;
    while (lead.mother && lead.mother.alive && !lead.mother.pilot) lead = lead.mother;
    this.provoke(lead, by);
    const m = s.escortOf ?? (s.job && s.lead && s.job.kind === 'distress' ? s.job : null);
    if (s.escortOf) s.escortOf = null;
    if (!m || m.done || m.failed) return;
    m.failed = true;
    const owner = this.ownerOf(m);
    if (!owner) return;
    this.hear(owner, 'missionFail');
    this.tell(owner, 'CONTRACT FAILED', C.red);
  }

  /** A hail over a stray shot closes unanswered after STRAY_ASK s (as sorry), or once there is nothing left to ask. */
  private updateStray(pilot: Pilot): void {
    const h = pilot.strayHail;
    if (!h) return;
    const s = h.ship;
    if (!s.alive || !this.ships.includes(s) || !pilot.ship.alive || pilot.docked || !this.spares(pilot, s)) pilot.strayHail = null;
    else if (this.time - h.t > STRAY_ASK) {
      pilot.strayHail = null;
      pilot.strayLate = { ship: s, replies: h.replies, t: this.time };
      pilot.strayQuiet.set(s, this.time + STRAY_QUIET);
    }
  }

  /** A lawful ship takes it personally: she fights the pilot (20 s, kept going by every hit), says so, and calls her patrols in. */
  private provoke(s: Ship, by: Pilot): void {
    s.grudge = 0;
    this.tell(by, `${s.label} RETURNS FIRE`, C.orange, s);
    this.turnOn(s, by);
    this.adjustStanding(by, s.race, -0.6, '');
    this.callPatrols(s, by);
  }

  /** She goes after `by` now (20 s, kept going by every hit), still fighting any other pilot she was (Ship.foes). */
  private turnOn(s: Ship, by: Pilot): void {
    if (s.provoked <= 0) { s.foes.length = 0; s.foeFar.clear(); }
    else if (s.provokedBy && s.provokedBy !== by && !s.foes.includes(s.provokedBy)) { s.foes.push(s.provokedBy); s.foeFar.set(s.provokedBy, s.farT); }
    const k = s.foes.indexOf(by);
    if (k >= 0) s.foes.splice(k, 1);
    s.provoked = 20;
    s.provokedBy = by;
    s.farT = 0;
    // (Turned on, by DIE or by a patrol's call, is where a flight's clock starts when no hit of that pilot's has landed.)
    s.hitBy.set(by, this.time);
  }

  /**
   * A pilot's shot landing on a lawful ship (or a special that counts as one: a null pulse, a harpoon): a ship already
   * hostile to her, since a friendly one lets her shots through (spares). One stray shot is a warning; the grudge has to
   * build before she fights, and then every hit keeps it going.
   */
  private grief(s: Ship, by: Pilot, dmg: number): void {
    // (A swarm drone holds no grudges of her own.)
    if ((s.role !== ROLE_MERCHANT && s.role !== ROLE_PATROL) || s.drone || s.wing) return;
    // (A carrier's fighter or a titan's escort fights as her mother does: the quarrel is the mother's.)
    let r = s;
    while (r.mother && r.mother.alive && !r.mother.pilot) r = r.mother;
    if (r.provoked > 0 && (r.provokedBy === by || r.foes.includes(by))) {
      // Already fighting: every hit keeps it going, and costs. (One running from her is still under fire: not away yet.)
      this.keepUp(r, by);
      this.adjustStanding(by, s.race, -0.6, '');
      return;
    }
    // (A gunner's hit on a ship fighting the warship she works aboard is the helm's quarrel, not hers: it keeps that
    // quarrel going as the helm's own hits do, and costs nobody.)
    if (by.crewOf && this.hostile(by.crewOf, s)) {
      const helm = by.crewOf.pilot;
      if (helm && r.provoked > 0 && (r.provokedBy === helm || r.foes.includes(helm))) this.keepUp(r, helm);
      return;
    }
    // One stray shot is not a quarrel: the grudge has to build (a big hit counts for more).
    if (r.grudgeBy !== by) { r.grudgeBy = by; r.grudge = 0; r.grudgeT = 99; }
    // (Hits landing together, a flak shell's pellets or a twin mount's pair, are one shot: their damage still adds up.)
    r.grudge += (r.grudgeT < 0.15 ? 0 : 1) + (4 * dmg) / (s.hullMax + s.shieldMax);
    r.grudgeT = 0;
    r.hitBy.set(by, this.time);
    if (r.grudge >= 2.5) this.provoke(r, by);
    else {
      // (Not from a ship already hostile to her: that one is shooting at her as it is.)
      if (this.time - s.warnAt > 10 && !this.hostile(by.ship, s)) { s.warnAt = this.time; this.tell(by, `${s.label}: WATCH YOUR FIRE`, C.orange, s); }
      this.adjustStanding(by, s.race, -0.1, '');
    }
  }

  /** Hull taken straight off a ship, whatever her shields (leech spores): how much was taken. The kill, if it is one, is `by`'s. */
  private leech(s: Ship, amount: number, by: Ship): number {
    if (s.pilot?.debugGod) return 0;
    // (With a boarding party aboard she holds together, as under fire.)
    const took = Math.max(0, Math.min(amount, s.hull - (s.raid ? 1 : 0)));
    s.hull -= took;
    s.hitT = 0;
    if (s.hull <= 0 && s.alive) this.shotDown(s, by, null);
    return took;
  }

  /**
   * A ship's hull has reached zero. A fighter to a frigate goes up at once. A CAPITAL does not: she goes adrift
   * with fires along her hull (overload, the breached reactor's death: silent, no longer a threat) and goes up
   * with her secondary blasts a few seconds later, the kill and its bounty credited to whoever shot her down
   * (as a boarder's sabotage is). A pilot's own ship, a swarm's drones and bugs die as before.
   */
  private shotDown(s: Ship, attacker: Ship | null, gunner: Pilot | null): void {
    if (s.length < CAPITAL_LEN || s.pilot || s.fauna || s.drone || s.wing) { this.kill(s, attacker, gunner); return; }
    // (Already going up, from the boarders' sabotage or an earlier shot: the countdown stands, and the first shot's credit.)
    if (s.overloadT >= 0) return;
    s.hull = 0;
    s.overloadT = 3 + clamp((s.length - CAPITAL_LEN) / 240, 0, 1);
    s.sunkBy = attacker;
    s.sunkGun = gunner;
    s.sunkPays = this.answersFor(s, this.shooterOf(attacker, gunner), gunner);
    // She hunts no one while she burns.
    s.target = null;
  }

  /** The pilot whose shot it was: a gunner's, the ship's pilot's, or (a swarm drone's) the pilot who called her. */
  private shooterOf(killer: Ship | null, gunner: Pilot | null): Pilot | null {
    return gunner ?? (killer ? killer.pilot ?? (killer.drone || killer.wing ? killer.mother?.pilot ?? null : null) : null);
  }

  /**
   * Who answers to the law for killing lawful `s`: the pilot whose shot it was, except that a gunner's kill of a ship
   * fighting the warship she works aboard, and not her, is the helm's quarrel and the helm's to answer for (grief).
   */
  private answersFor(s: Ship, pilot: Pilot | null, gunner: Pilot | null): Pilot | null {
    return gunner?.crewOf && !this.hostile(gunner.ship, s) && this.hostile(gunner.crewOf, s) ? gunner.crewOf.pilot : pilot;
  }

  /** `pays`: who answers to the law for her, if that was decided as she was shot down (Ship.sunkPays). */
  private kill(s: Ship, killer: Ship | null, gunner: Pilot | null = null, pays?: Pilot | null): void {
    s.alive = false;
    this.tap?.killed(s);
    // A bug dies as a bug: chitin and acid, its bounty, no standing, no grudge, no capture (bugs.ts).
    if (s.fauna) {
      this.bugs.killed(s, gunner ?? (killer ? killer.pilot ?? (killer.drone || killer.wing ? killer.mother?.pilot ?? null : null) : null));
      return;
    }
    // Her gunners are thrown clear in their own ships rather than dying with her.
    this.clearCrew(s, 'thrown');
    const size = clamp(0.7 + s.length / 70, 0.8, 8);
    this.explode(s.x, s.y, s.z, size, s);
    if (s.length >= CAPITAL_LEN) {
      // The wreck keeps going up for a second or two: secondary blasts along the hull.
      const m = s.inst.model;
      for (let k = 0; k < 3 + s.cls; k++) {
        const vi = Math.floor(this.rnd() * m.count);
        this.stacks.localToWorld(s.inst, m.vx[vi], m.vy[vi], m.vz[vi], this.tmp);
        this.booms.push({ x: this.tmp.x, y: this.tmp.y, z: this.tmp.z, t: 0.15 + this.rnd() * 1.6, size: 0.9 + this.rnd() * 1.2 });
      }
    }
    const dead = s.pilot;
    if (dead) {
      // That pilot waits to respawn; everyone else plays on.
      dead.deadTimer = 3.5;
      dead.docked = null;
      dead.dockSeq.phase = 0;
      dead.dockSeq.st = null;
      s.inst.scale = s.scale;
      this.tell(dead, 'YOUR SHIP WAS DESTROYED', C.red);
      // The host shot down in a story fight: that mission is lost (a decisive one, retried). In a session, only
      // when the whole party is down at once: a pilot shot down alone respawns and rejoins the fight.
      if (this.coopStory ? this.partyDown() : dead === this.host) this.story.onEvent('died');
      return;
    }
    // A swarm drone is nobody's prize: no bounty, no grudge, no tally.
    if (s.drone || s.wing) return;
    // The kill, its bounty and what the locals think of it belong to the pilot whose shot it was.
    // (A swarm drone's kill is the pilot's who called her.)
    const pilot = this.shooterOf(killer, gunner);
    const byPlayer = pilot !== null;
    const hostileShip = s.role >= ROLE_PIRATE;
    if (hostileShip && (byPlayer || s.tag)) this.story.onKill(s.tag, 'destroyed');
    if (s.tag === 'vip') { for (const q of this.storyParty()) this.tell(q, `${s.label} WAS LOST`, C.red); this.story.onEvent('lost'); }
    if (s.escortOf) {
      const owner = this.ownerOf(s.escortOf);
      s.escortOf.failed = true;
      if (owner) {
        this.hear(owner, 'missionFail');
        this.tell(owner, 'ESCORT LOST - CONTRACT FAILED', C.red);
      }
    }
    if (s.job) this.jobShipLost(s, byPlayer);
    if (!pilot) return;
    // Her own kill, in her own ears: the confirm cue (not the credits chime), a heavier one for a capital. Her sight flashes and her pad and phone kick on it (main.ts).
    this.hear(pilot, s.length >= CAPITAL_LEN ? 'killBig' : 'killConfirm');
    if (hostileShip) {
      const bounty = (s.role === ROLE_BOSS ? 4000 : 30 + s.cls * 25 + (s.length >= CAPITAL_LEN ? Math.round(s.def.hull * s.def.repair * 0.15) : 0)) * (s.finish ? ELITE_BOUNTY : 1) + (s.titan ? TITAN.bounty : 0);
      pilot.kills++;
      this.waveKills++;
      pilot.credits += bounty;
      this.hear(pilot, 'credits');
      this.tell(pilot, `${s.label} DESTROYED  +${bounty} CR`, C.gold);
      // A titan takes a party: the rest of it near her share the price on her head.
      if (s.titan) for (const o of this.pilots) if (o !== pilot && o.ship.alive && Math.hypot(o.ship.x - s.x, o.ship.y - s.y) < 6000) {
        const share = Math.round(TITAN.bounty / 2);
        o.credits += share;
        this.hear(o, 'credits');
        this.tell(o, `A SHARE OF THE TITAN BOUNTY  +${share} CR`, C.gold);
      }
      for (const m of pilot.missions) if (m.kind === 'bounty' && !m.done) m.progress++;
      // Grateful locals.
      let near: Station | null = null, nd = Infinity;
      for (const st of this.stations) {
        if (!st.lawful) continue;
        const d = Math.hypot(st.x - s.x, st.y - s.y);
        if (d < nd) { nd = d; near = st; }
      }
      if (near) this.adjustStanding(pilot, near.def.race, 3, '');
      const drops = s.titan ? 8 : s.cls >= C_DESTROYER ? 3 : this.rnd() < 0.6 ? 1 : 0;
      for (let i = 0; i < drops; i++) {
        const g = this.rnd() < 0.5 ? -1 : this.rnd() < 0.5 ? G_WEAPONS : this.rnd() < 0.5 ? G_TECH : G_CONTRABAND;
        this.dropPickup(s.x, s.y, s.vx, s.vy, g, 2 + Math.floor(this.rnd() * 3), 15 + Math.floor(this.rnd() * 30));
      }
      // Now and then a gun survives the wreck in one piece: a weapon crate, more often from warships.
      const gunOdds = s.role === ROLE_BOSS || s.finish ? 1 : s.length >= CAPITAL_LEN ? 0.5 : s.cls >= C_FRIGATE ? 0.3 : 0.08 + this.sector.def.threat * 0.02;
      if (this.rnd() < gunOdds) this.dropGun(s);
      if (this.waveKills >= 4 + this.wave) {
        this.wave++;
        this.waveKills = 0;
        this.say(`PIRATE ACTIVITY RISING (THREAT ${this.wave})`, C.orange);
      }
    } else {
      // (A gunner's kill of a ship fighting the warship, not her, is the helm's to answer for: answersFor.)
      const helm = pays !== undefined ? pays : this.answersFor(s, pilot, gunner);
      if (!helm || !this.pilots.includes(helm)) return;
      this.adjustStanding(helm, s.race, -15, `KILLED A ${RACES[s.race].name} SHIP`);
      this.tell(helm, `YOU DESTROYED A ${s.label}`, C.red);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Pickups + FX
  // ------------------------------------------------------------------------------------------

  private dropPickup(x: number, y: number, vx: number, vy: number, good: number, qty: number, value: number): void {
    const inst = makeInstance(good === G_MINERALS ? this.models.ore : this.models.crate, this.id());
    const a = this.rnd() * TAU, sp = 10 + this.rnd() * 25;
    this.pickups.push({
      x: x + Math.cos(a) * 8, y: y + Math.sin(a) * 8, z: 0,
      vx: vx * 0.3 + Math.cos(a) * sp, vy: vy * 0.3 + Math.sin(a) * sp,
      value, good, qty, t: 0, inst,
    });
  }

  /** A weapon crate from a wreck: one of her own guns, the Mk rising with the sector's threat. */
  private dropGun(s: Ship): void {
    const own = s.mounts.filter((m) => m.weapon >= 0).map((m) => m.weapon);
    const weapon = own.length ? own[Math.floor(this.rnd() * own.length)] : this.rnd() < 0.65 ? W_LASER : W_CANNON;
    const threat = this.sector.def.threat, boss = s.role === ROLE_BOSS ? 1 : 0;
    const p3 = 0.02 + threat * 0.05 + boss * 0.6, p2 = 0.18 + threat * 0.08 + boss * 0.4, r = this.rnd();
    const tier = r < p3 ? 3 : r < p3 + p2 ? 2 : 1;
    const inst = makeInstance(this.models.gunCrate, this.id());
    const a = this.rnd() * TAU, sp = 8 + this.rnd() * 18;
    this.pickups.push({
      x: s.x + Math.cos(a) * 10, y: s.y + Math.sin(a) * 10, z: 0,
      vx: s.vx * 0.3 + Math.cos(a) * sp, vy: s.vy * 0.3 + Math.sin(a) * sp,
      value: 0, good: -1, qty: 0, t: 0, inst, gun: { weapon, tier },
    });
  }

  private updatePickups(dt: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const c = this.pickups[i];
      c.t += dt;
      c.vx *= Math.exp(-0.8 * dt);
      c.vy *= Math.exp(-0.8 * dt);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z = Math.sin(c.t * 2.2) * 2;
      // Whoever flies over it first has it.
      let taken = false;
      for (const pilot of this.pilots) if (this.reachPickup(pilot, c, dt)) { taken = true; break; }
      if (taken) { this.pickups.splice(i, 1); continue; }
      if (c.t > (c.gun ? 90 : 60) && !c.job) { this.pickups.splice(i, 1); continue; }
      // A job's pod (and a weapon crate) blinks so it can be found.
      if ((c.job || c.gun) && this.rnd() < dt * 2.5) this.particles.spawn(c.x, c.y, c.z + 4, 0, 0, 10, 0.4, 2, SALVAGE, 0, 0);
      c.inst.x = c.x; c.inst.y = c.y; c.inst.z = c.z;
      c.inst.yaw = c.t * 1.4;
      c.inst.roll = Math.sin(c.t * 0.9) * 0.4;
    }
  }

  /** A pickup near one pilot's ship: drawn in, and taken aboard on contact (true: it is gone). */
  private reachPickup(pilot: Pilot, c: Pickup, dt: number): boolean {
    const p = pilot.ship;
    if (!p.alive || pilot.berthed) return false;
    const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy);
    if (d < 90 + p.rad + p.half * 0.5 && d > 0.1) {
      const pull = (1 - d / (90 + p.rad + p.half * 0.5)) * 240 * dt;
      c.x += (dx / d) * pull;
      c.y += (dy / d) * pull;
    }
    if (c.job && this.hullDist(p, c.x, c.y) < 8 + p.scale * 4) {
      // A side job's pod: it counts toward the job (whoever in the party brings it in), not the hold.
      const m = c.job, owner = this.ownerOf(m) ?? pilot;
      m.progress++;
      if (m.progress >= m.count) {
        m.stage = 1;
        const giver = this.stations[m.giver];
        this.tell(owner, `ALL ${m.count} PODS ABOARD - TAKE THEM BACK TO ${giver ? giver.def.name : 'THE BAR'}`, C.gold);
      } else this.tell(owner, `CARGO POD ${m.progress}/${m.count} ABOARD`, C.cyan);
      this.hear(pilot, 'pickup');
      return true;
    }
    if (!c.job && this.hullDist(p, c.x, c.y) < 6 + p.scale * 4) {
      let text = '';
      if (c.gun) {
        if (pilot.armory.length < ARMORY_MAX) {
          pilot.armory.push({ ...c.gun });
          text = `${gunName(c.gun)} SALVAGED - IN THE ARMORY`;
        } else {
          const v = Math.round(resale(c.gun.weapon, c.gun.tier) / 2);
          pilot.credits += v;
          text = `ARMORY FULL - ${gunName(c.gun)} SCRAPPED FOR ${v} CR`;
        }
      }
      if (c.value > 0) { pilot.credits += c.value; text = `+${c.value} CR`; }
      if (c.good >= 0) {
        const room = p.def.cargo - pilot.cargoUsed();
        const n = Math.min(c.qty, room);
        if (n > 0) { pilot.cargo[c.good] += n; text += `${text ? '  ' : ''}+${n} ${GOODS[c.good]}`; }
        else if (!c.value) { pilot.credits += c.qty * 8; text = `HOLD FULL  +${c.qty * 8} CR`; }
      }
      this.hear(pilot, 'pickup');
      this.tell(pilot, text || 'SALVAGE', c.gun ? C.gold : hex(0x6ff3ff));
      for (let k = 0; k < 14; k++)
        this.particles.spawn(c.x, c.y, c.z, (this.rnd() - 0.5) * 60, (this.rnd() - 0.5) * 60, (this.rnd() - 0.5) * 40, 0.6, 1.4, SALVAGE, 0, 2);
      return true;
    }
    return false;
  }

  /** A shield breaking: blue shards thrown off the shell, all round her. */
  private shieldShards(s: Ship): void {
    if (this.particles.count > 8000) return;
    const r = this.shardRnd, a = this.stacks.axes(s.inst, this.shardAxes), e = shellAxes(s, this.shardSemi);
    const n = Math.round(clamp(14 + s.length / 10, 14, 48));
    for (let i = 0; i < n; i++) {
      // A point on the shell, and out from it.
      const u = r() * 2 - 1, t = r() * TAU, q = Math.sqrt(1 - u * u);
      const lx = q * Math.cos(t), ly = q * Math.sin(t), lz = u;
      const ox = a[0] * lx * e[0] + a[3] * ly * e[1] + a[6] * lz * e[2];
      const oy = a[1] * lx * e[0] + a[4] * ly * e[1] + a[7] * lz * e[2];
      const oz = a[2] * lx * e[0] + a[5] * ly * e[1] + a[8] * lz * e[2];
      const l = Math.hypot(ox, oy, oz) || 1, sp = 40 + r() * 80;
      this.particles.spawn(s.inst.x + ox, s.inst.y + oy, s.inst.z + oz, s.vx + (ox / l) * sp, s.vy + (oy / l) * sp, (oz / l) * sp,
        0.3 + r() * 0.4, 0.9 + r() * 0.9 + s.length / 300, SHIELD_SHARD, 0, 2.2);
    }
  }
  private shardAxes = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  private shardSemi = [0, 0, 0];

  private sparks(x: number, y: number, z: number, n: number, rampC: Uint32Array): void {
    if (this.particles.count > 8000) return;
    for (let i = 0; i < n; i++)
      this.particles.spawn(x, y, z, (this.rnd() - 0.5) * 90, (this.rnd() - 0.5) * 90, (this.rnd() - 0.5) * 60, 0.2 + this.rnd() * 0.25, 1.2, rampC, 0, 3);
  }

  /** Voxel debris made from the object's own colored texels, flung outward in zero-g. */
  private debris(inst: StackInstance, x: number, y: number, z: number, count: number, vx: number, vy: number): void {
    const m = inst.model, r = this.rnd;
    for (let i = 0; i < count; i++) {
      const vi = Math.floor(r() * m.count);
      this.stacks.localToWorld(inst, m.vx[vi], m.vy[vi], m.vz[vi], this.tmp);
      const c = m.shades[m.col[vi] * 6 + 3];
      const deb = Uint32Array.of(c, c, c, shade(c, 0.7), shade(c, 0.45));
      const dx = this.tmp.x - x, dy = this.tmp.y - y, dz = this.tmp.z - z;
      this.particles.spawn(this.tmp.x, this.tmp.y, this.tmp.z, dx * 3 + vx * 0.5 + (r() - 0.5) * 40, dy * 3 + vy * 0.5 + (r() - 0.5) * 40, dz * 3 + (r() - 0.5) * 40, 2 + r() * 2, 1.1, deb, 0, 0.5);
    }
  }

  private explode(x: number, y: number, z: number, size: number, ship: Ship | null): void {
    sfx('explode', { x, y, size: ship ? ship.length : 10 });
    const r = this.rnd;
    for (let i = 0; i < 46 * size; i++) {
      const a = r() * TAU, e = (r() - 0.5) * Math.PI, sp = (25 + r() * 75) * size;
      this.particles.spawn(x, y, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(a) * Math.cos(e) * sp, Math.sin(e) * sp, 0.35 + r() * 0.7, (2 + r() * 2.5) * size, FIRE, 0, 2.6);
    }
    for (let i = 0; i < 18 * size; i++) {
      const a = r() * TAU, sp = r() * 25 * size;
      this.particles.spawn(x, y, z, Math.cos(a) * sp, Math.sin(a) * sp, (r() - 0.5) * 14, 1.4 + r() * 1.4, (3 + r() * 3) * size, SMOKE, 0, 1.2);
    }
    if (ship) this.debris(ship.inst, x, y, z, Math.floor(60 * size), ship.vx, ship.vy);
  }

  // ------------------------------------------------------------------------------------------
  // The mirror: a guest's picture of the host's world
  // ------------------------------------------------------------------------------------------
  //
  // A session's host runs its World as ever, with a WorldTap listening and the session reading
  // ships, rocks, pickups and new shots off it (the *Wire methods). Each guest runs a World made
  // with { mirror: true }: the same sector, built from the same definitions, holding what the host
  // says is in it (the mirror* methods). The session puts the ships where the host has them; the
  // mirror flies only its own pilot's ship, on that pilot's controls, ahead of the host's word,
  // and is put right as the word arrives. Shots fly here from where they were fired; what they hit
  // only shows. Particles, sounds and the HUD are this machine's own.

  /** Mirror: asks the host to act for the local pilot (set by the guest's session). */
  ask: ((name: string, ...args: (number | string)[]) => void) | null = null;
  /** Mirror: the hail the local pilot just answered (its ship's id, when), not to be put back up by the host's word on its way. */
  private strayAnswered: { id: number; t: number } | null = null;
  /** Whom canHit's last refusal spared a friendly lawful ship for (her shot goes through: strayAt), else null. */
  private spared: Pilot | null = null;
  /** Mirror: the local pilot's ship is in the host's hands (shot down, warping, in the gate): it follows the host's word, not the controls. */
  mirrorAuto = false;
  private mShips = new Map<number, Ship>();
  private mRocks = new Map<number, Rock>();
  private mPickups = new Map<number, Pickup>();
  private mPilots = new Map<number, Pilot>();
  /** Mirror: the host's contracts and side jobs by their numbers (the pilot's own, and the boards of the port they are in). */
  private mMissions = new Map<number, Mission>();
  /** Mirror: what is left of the host's last correction to the local ship, eased in over about 150 ms. */
  private corr = { x: 0, y: 0, h: 0 };

  /** The sixteenth line this frame's shots fire on (the beat grid's index), for stamping them. */
  get beatLine(): number {
    return Math.floor(this.beatNow * 4);
  }

  // ---- the host's side: what it tells

  shipWire(s: Ship): ShipWire {
    const w: ShipWire = [s.inst.id, s.race, s.cls, s.role, s.pilot ? s.pilot.id : -1, s.mother ? s.mother.inst.id : 0, Math.round(s.hull), s.hullMax, Math.round(s.shield), s.shieldMax, Math.round(s.x), Math.round(s.y), Math.round(s.heading * 100), s.label];
    const big = s.titan ? Math.round(s.grown * 100) : 0;
    const bug = s.fauna ? s.fauna.kind + 1 : 0;
    if (s.derelict || s.drone || s.wing || s.finish || big || bug) w.push(s.derelict ? 3 : s.drone ? 1 : s.wing ? 2 : 0);
    if (s.finish || big || bug) w.push(s.finish);
    if (big || bug) w.push(big);
    if (bug) w.push(bug);
    return w;
  }

  /**
   * How the local pilot sees a ship: 0 plainly; 1 a cloaked friend (their own ship, or another
   * pilot's), drawn as a faint ghost so the party can find each other; 2 cloaked and not theirs to
   * see: no blip, no bars, no lock, only a heat shimmer close to.
   */
  veiled(s: Ship): number {
    if (!s.cloaked) return 0;
    return s.pilot ?? s.mother?.pilot ? 1 : 2;
  }

  rockWire(r: Rock): RockWire {
    return [r.inst.id, Math.round(r.x), Math.round(r.y), Math.round(r.z), Math.round(r.vx * 10), Math.round(r.vy * 10), r.size, this.models.rocks[r.size].indexOf(r.rm), Math.round(r.inst.scale * 1000)];
  }

  pickupWire(c: Pickup): PickupWire {
    return [c.inst.id, c.job ? 3 : c.gun ? 2 : c.good === G_MINERALS ? 1 : 0, Math.round(c.x), Math.round(c.y), Math.round(c.vx), Math.round(c.vy)];
  }

  sectorWire(): SectorWire {
    return {
      i: this.sectorIndex, t: Math.round(this.time * 100) / 100, wave: this.wave,
      yaws: this.stations.map((st) => Math.round(st.inst.yaw * 1000) / 1000),
      wrecks: this.wrecks.map((w) => Math.round(w.heading * 1000) / 1000),
      found: [...this.wreckFound],
      jump: [this.jump.phase, this.jump.dest],
      desc: [this.descent.phase, this.descent.dest],
      diff: this.difficulty,
      tr: this.trench.wire(),
    };
  }

  pilotWire(): PilotWire[] {
    return this.pilots.map((q) => [
      q.id, q.name, q.color, q.ship.inst.id, q.crewOf ? q.crewOf.inst.id : 0, q.crewOf ? q.crewOf.crew.indexOf(q) : 0,
      q.boardSeq.ship ? q.boardSeq.phase : 0, q.boardSeq.ship ? this.shipRef(q.boardSeq.ship) : 0, q.boardSeq.side, Math.round(q.boardSeq.along),
      q.crewOf ? q.battery : B_HELM, [...q.ship.upgrades], q.hiveSeq.phase, q.ship.shieldMax,
    ]);
  }

  /** A ship or a wreck as a number both ends of a session know her by: a ship's id, or minus (1 + its place among the sector's wrecks). */
  shipRef(s: Ship): number {
    const k = this.wrecks.indexOf(s);
    return k >= 0 ? -(k + 1) : this.mirror ? s.netId : s.inst.id;
  }

  shipByRef(n: number): Ship | null {
    if (n < 0) return this.wrecks[-n - 1] ?? null;
    if (this.mirror) return this.mShips.get(n) ?? null;
    return this.ships.find((s) => s.inst.id === n) ?? null;
  }

  /** Mirror: the local pilot is aboard a boarded ship (the host's interior as it stands), or off her (null). */
  mirrorBoard(w: BoardWire | null): void {
    const me = this.local;
    if (!w) { me.boarding = null; return; }
    const b = new Boarding(w.setup, { mirror: true, doorBeat: this.doorBeat });
    b.mirrorState(w, me.id);
    me.boarding = b;
  }

  ownWire(pilot: Pilot): OwnWire {
    return {
      credits: pilot.credits, kills: pilot.kills, fuel: pilot.fuel, warpCool: Math.ceil(pilot.warpCool),
      cargo: [...pilot.cargo], cargoCost: pilot.cargoCost.map((v) => Math.round(v)), standing: pilot.standing.map((v) => Math.round(v * 10) / 10),
      armory: pilot.armory.map((g) => ({ ...g })), fits: pilot.fitsState(), paint: pilot.ship.finish, gear: { ...pilot.gear },
      stray: pilot.strayHail ? [pilot.strayHail.ship.inst.id, pilot.strayHail.replies ? 1 : 0] : null,
    };
  }

  /** A pilot's docking or landing as it stands (see DockWire). */
  dockWire(pilot: Pilot): DockWire {
    const d = pilot.dockSeq, st = pilot.docked ?? d.st;
    return [
      pilot.id, pilot.docked ? pilot.docked.index : -1, d.phase, Math.round(d.t * 100), Math.round(d.dur * 100), st ? st.index : -1,
      Math.round(d.pad[0] * 100), Math.round(d.pad[1] * 100), Math.round(d.pad[2] * 100),
      Math.round(d.fromX), Math.round(d.fromY), Math.round(d.fromH * 1000), Math.round(d.vx), Math.round(d.vy), Math.round(d.course * 1000),
      d.mode === 'pad' ? 0 : d.mode === 'berth' ? 1 : 2, st ? Math.round(st.inst.yaw * 1000) : 0, d.pt,
    ];
  }

  /** A pilot's contracts and side jobs with their progress, and the ships and pods each hangs on (see MissionWire). */
  missionsWire(pilot: Pilot): MissionsWire {
    const list: MissionWire[] = [];
    for (const m of pilot.missions) {
      if (m.done || m.failed) continue;
      let esc = 0, flags = 0, lead = 0;
      for (const s of this.ships) {
        if (!s.alive) continue;
        if (s.escortOf === m) { esc = s.inst.id; flags = (s.holding ? 1 : 0) | (s.lagging ? 2 : 0); }
        if (s.job === m && s.lead) lead = s.inst.id;
      }
      const pods: number[] = [];
      for (const c of this.pickups) if (c.job === m) pods.push(c.inst.id);
      // Clocks that run every frame go coarsely: the job is sent whenever it changes.
      const data: Mission = { ...m };
      if (data.scan !== undefined) data.scan = Math.round(data.scan * 20) / 20;
      if (data.timer !== undefined) data.timer = Math.ceil(data.timer);
      if (m.kind === 'distress' && data.x !== undefined && data.y !== undefined) { data.x = Math.round(data.x / 100) * 100; data.y = Math.round(data.y / 100) * 100; }
      list.push([this.missionId(m), data, esc, flags, lead, pods]);
    }
    return { tracked: pilot.tracked ? this.missionId(pilot.tracked) : 0, list };
  }

  /** The port a pilot is docked at, for their mirror: stock everywhere, and this station's contracts and side jobs (null in flight). */
  portWire(pilot: Pilot): PortWire | null {
    const st = pilot.docked;
    if (!st) return null;
    return {
      st: st.index, stock: this.stations.map((s) => [...s.market.stock]),
      missions: st.missions.map((m): [number, Mission] => [this.missionId(m), m]),
      jobs: st.jobs.map((m): [number, Mission] => [this.missionId(m), m]),
    };
  }

  /**
   * What may change about a ship after guests have been told of her: her label (a prize), the systems
   * boarders knocked out and, for a pilot's warship, the guns on her mounts (her gunners' batteries
   * and their arcs hang on them).
   */
  shipState(s: Ship): string {
    if (s.prizeCrew.length) return `${s.label}|${s.down.join(',')}||${s.prizeCrew.join(',')}`;
    const fit = s.pilot && s.mounts.length ? `|${s.mounts.map((m) => (m.weapon < 0 ? '-' : `${m.weapon}.${m.tier}`)).join(',')}` : '';
    return s.down.length || fit ? `${s.label}|${s.down.join(',')}${fit}` : s.label;
  }

  /** The shots fired since this was last asked, each once. */
  takeBolts(out: BoltWire[]): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      // New shots are at the end of the list.
      if (b.sent) break;
      b.sent = true;
      out.push([
        b.owner.inst.id, b.k, Math.round(b.x), Math.round(b.y), Math.round(b.z), Math.round(b.vx), Math.round(b.vy), Math.round(b.vz),
        Math.round(b.life * 100), Math.round(b.len * 1000), b.thick ? 1 : 0, Math.max(0, BOLT_COLORS.indexOf(b.core)), Math.max(0, BOLT_COLORS.indexOf(b.glow)),
        b.target ? b.target.inst.id : 0, b.by ? b.by.id + 1 : 0,
      ]);
    }
  }

  /** A ship leaves without being destroyed (a pilot who has left the session): she jumps out in a flash. */
  departFx(s: Ship): void {
    for (let k = 0; k < 30; k++) {
      const a = this.rnd() * TAU, v = 40 + this.rnd() * 160;
      this.particles.spawn(s.x, s.y, s.z, Math.sin(a) * v, Math.cos(a) * v, (this.rnd() - 0.5) * 60, 0.5 + this.rnd() * 0.6, 3 + s.length / 40, SALVAGE, 0, 1.2);
    }
    sfx('warpJump', { x: s.x, y: s.y, size: s.length });
  }

  // ---- the mirror's side: what it is told

  /** The sector as the host has it: everything in it is forgotten and told again (ships and pilots here, rocks and pickups after). */
  mirrorSector(w: SectorWire, ships: ShipWire[], pilots: PilotWire[], localId: number): void {
    if (w.i !== this.sectorIndex) this.loadSector(w.i, false);
    this.time = w.t;
    this.wave = w.wave;
    this.difficulty = cleanDifficulty(w.diff);
    w.yaws.forEach((y, i) => { if (this.stations[i]) this.stations[i].inst.yaw = y; });
    w.wrecks.forEach((h, i) => { if (this.wrecks[i]) this.wrecks[i].heading = h; });
    this.wreckFound = new Set(w.found);
    this.jump.phase = w.jump[0];
    this.jump.dest = w.jump[1];
    this.jump.t = 0;
    this.jump.menu = false;
    this.mirrorDescent(w.desc);
    this.trench.mirror(w.tr, isTrench(w.i));
    this.ships.length = 0;
    this.mShips.clear();
    this.rocks.length = 0;
    this.mRocks.clear();
    this.pickups.length = 0;
    this.mPickups.clear();
    this.bolts.length = 0;
    this.booms.length = 0;
    this.specials.reset();
    this.corr.x = this.corr.y = this.corr.h = 0;
    for (const sw of ships) this.mirrorShip(sw);
    this.mirrorPilots(pilots, localId);
    // Nobody is in port until the host says so (the stations may be new ones).
    for (const q of this.pilots) {
      q.docked = null;
      q.dockedEvent = null;
      q.dockSeq.phase = 0;
      q.dockSeq.st = null;
      q.boarding = null;
    }
    const me = this.local;
    me.selected = me.lock = me.lockOn = null;
    me.warp.phase = 0;
    me.warp.menu = false;
  }

  /** The world's own news: the pirate wave, wrecks on sensors, how the gate jump stands. */
  mirrorWorld(w: SectorWire): void {
    this.wave = w.wave;
    this.difficulty = cleanDifficulty(w.diff);
    this.wreckFound = new Set(w.found);
    if (this.jump.phase !== w.jump[0]) {
      this.jump.phase = w.jump[0];
      this.jump.t = 0;
      if (w.jump[0] === 1) sfx('warpCharge');
      if (w.jump[0] === 2) sfx('gateJump');
    }
    this.jump.dest = w.jump[1];
    this.mirrorDescent(w.desc);
    this.trench.mirror(w.tr, isTrench(this.sectorIndex));
  }

  /** The host's descent or climb: a new phase starts here too, from where each ship is (the pose is flown locally). */
  private mirrorDescent(w: [number, number] | undefined): void {
    const d = this.descent, phase = w ? w[0] : 0;
    if (w) d.dest = w[1];
    if (phase === d.phase) return;
    d.phase = phase;
    d.t = 0;
    d.dur = DESCENT_DUR[phase] ?? 1;
    for (const q of this.pilots) this.seqFrom(q);
    if (phase === 2 || phase === -1) sfx('reentry');
    if (phase === 0) for (const q of this.pilots) { q.ship.z = 0; q.ship.inst.scale = q.ship.scale; q.ship.inst.pitch = 0; }
  }

  /** Who is in the session, the host first; `localId` is the pilot at this machine. */
  mirrorPilots(list: PilotWire[], localId: number): void {
    const next: Pilot[] = [];
    for (const entry of [...list].sort((a, b) => a[0] - b[0])) {
      const [id, name, color, shipId] = entry;
      const ship = this.mShips.get(shipId);
      let q = this.mPilots.get(id);
      if (!q) {
        if (!ship) continue;
        q = new Pilot(id, String(name).slice(0, LABEL_MAX), color, ship);
        q.lastDockSector = -1;
        this.mPilots.set(id, q);
      }
      q.name = String(name).slice(0, LABEL_MAX);
      q.color = color;
      if (ship && q.ship !== ship) {
        if (q.ship.pilot === q) q.ship.pilot = null;
        q.ship = ship;
        ship.pilot = q;
      }
      // Refitting can clamp the charge from ShipWire before the authoritative maximum is restored.
      const shield = ship?.shield;
      ship?.setUpgrades(entry[11]);
      const shieldMax = entry[13];
      if (ship && shield !== undefined && typeof shieldMax === 'number' && Number.isFinite(shieldMax)) {
        ship.shieldMax = shieldMax;
        ship.shield = Math.min(shield, shieldMax);
      }
      next.push(q);
    }
    for (const [id, q] of this.mPilots) if (!next.includes(q)) { this.mPilots.delete(id); if (q.ship.pilot === q) q.ship.pilot = null; q.crewOf = null; }
    // Who crews whose warship, each ship's gunners in the order of their seats.
    for (const sh of this.ships) { sh.crew.length = 0; sh.stowed = false; }
    for (const q of next) { q.ship.stowed = false; q.crewOf = null; }
    for (const [id, , , , cid, , , , , , battery] of [...list].sort((a, b) => (a[5] ?? 0) - (b[5] ?? 0))) {
      const q = this.mPilots.get(id), sh = cid ? this.mShips.get(cid) : undefined;
      if (!q || !sh || !next.includes(q) || sh === q.ship) continue;
      q.battery = battery ?? B_HELM;
      q.crewOf = sh;
      sh.crew.push(q);
      q.ship.stowed = true;
    }
    // Who is boarding what: coming alongside, cutting in, aboard (their ship latched to her flank) or casting off.
    for (const w of list) {
      const q = this.mPilots.get(w[0]);
      if (!q || !next.includes(q)) continue;
      const bq = q.boardSeq, ship = w[6] ? this.shipByRef(w[7] ?? 0) : null, phase = ship ? w[6] : 0;
      if (bq.phase !== phase || bq.ship !== ship) { bq.t = 0; bq.dur = phase === 2 ? 1.2 : 1.3; }
      bq.phase = phase;
      bq.ship = ship;
      bq.side = w[8] ?? 1;
      bq.along = w[9] ?? 0;
      // The hive landing: a mirror flies its own copy of the flare down and the lift-off from the phase.
      const hq = q.hiveSeq, hp = w[12] ?? 0;
      if (hq.phase !== hp) {
        hq.t = 0;
        hq.dur = 2.2;
        if (hp === 1) { hq.fromX = q.ship.x; hq.fromY = q.ship.y; }
        hq.course = q.ship.heading;
        hq.phase = hp;
      }
    }
    if (!next.length) return;
    this.pilots.length = 0;
    for (const q of next) this.pilots.push(q);
    this.local = this.mPilots.get(localId) ?? this.pilots[0];
  }

  mirrorShip(w: ShipWire): Ship {
    const [id, race, cls, role, pid, mid, hull, hullMax, shield, shieldMax, x, y, h, label] = w;
    const had = this.mShips.get(id);
    if (had) return had;
    const s = w[14] === 3 ? this.makeDebugWreck(race, cls) : this.makeShip(race, cls, role);
    if (w[14] === 1) makeDrone(s);
    if (w[14] === 2) s.wing = true;
    if (w[15]) this.paintShip(s, w[15]);
    if (w[16]) this.makeTitan(s, w[16] / 100);
    // A bug: its kind, model and wings (the host says its hull).
    if (w[17] && BUG_KINDS[w[17] - 1]) dressBug(s, w[17] - 1, 1);
    s.netId = id;
    s.label = String(label).slice(0, LABEL_MAX);
    s.hullMax = hullMax;
    s.hull = hull;
    s.shieldMax = shieldMax;
    s.shield = shield;
    s.x = x;
    s.y = y;
    s.heading = h / 100;
    s.alive = hull > 0;
    s.inst.x = x; s.inst.y = y; s.inst.yaw = s.heading;
    s.mother = this.mShips.get(mid) ?? null;
    this.ships.push(s);
    this.mShips.set(id, s);
    // A pilot in a new hull.
    const q = this.mPilots.get(pid);
    if (q) {
      if (q.ship.pilot === q) q.ship.pilot = null;
      q.ship = s;
      s.pilot = q;
      if (q === this.local) this.corr.x = this.corr.y = this.corr.h = 0;
    }
    return s;
  }

  /** The ship the host knows by this id (null if this mirror has not been told of her). */
  mirrorShipOf(id: number): Ship | null {
    return this.mShips.get(id) ?? null;
  }

  /** A ship is gone: destroyed (she blows up here too; a pilot's stays, to come back in), or simply no longer there. */
  mirrorDropShip(id: number, destroyed: boolean): void {
    const s = this.mShips.get(id);
    if (!s) return;
    if (destroyed) {
      if (!s.alive) return;
      s.alive = false;
      if (s.fauna) this.bugs.burst(s);
      else this.explode(s.x, s.y, s.z, clamp(0.7 + s.length / 70, 0.8, 8), s);
      if (s.length >= CAPITAL_LEN && !s.fauna) {
        const m = s.inst.model;
        for (let k = 0; k < 3 + s.cls; k++) {
          const vi = Math.floor(this.rnd() * m.count);
          this.stacks.localToWorld(s.inst, m.vx[vi], m.vy[vi], m.vz[vi], this.tmp);
          this.booms.push({ x: this.tmp.x, y: this.tmp.y, z: this.tmp.z, t: 0.15 + this.rnd() * 1.6, size: 0.9 + this.rnd() * 1.2 });
        }
      }
      if (s.pilot) { s.pilot.deadTimer = 3.5; return; }
    } else if (s.pilot && s.alive) this.departFx(s);
    this.mShips.delete(id);
    if (s.pilot && s.pilot.ship === s) return;
    s.alive = false;
    this.forget(s);
  }

  mirrorRock(w: RockWire): void {
    const [id, x, y, z, vx, vy, size, mi, scale] = w;
    if (this.mRocks.has(id)) return;
    const list = this.models.rocks[size] ?? this.models.rocks[0];
    const rm = list[mi] ?? list[0];
    const inst = makeInstance(rm.model, this.id());
    inst.scale = scale / 1000;
    // How she is turned is this machine's own business.
    inst.yaw = Math.random() * TAU;
    inst.pitch = Math.random() * TAU;
    inst.roll = Math.random() * TAU;
    inst.x = x; inst.y = y; inst.z = z;
    const rock: Rock = {
      inst, rm, x, y, z, vx: vx / 10, vy: vy / 10, r: rm.radius * inst.scale, hp: 1, size,
      spinY: (Math.random() - 0.5) * 0.5, spinP: (Math.random() - 0.5) * 0.4, spinR: (Math.random() - 0.5) * 0.4, alive: true,
    };
    this.rocks.push(rock);
    this.mRocks.set(id, rock);
  }

  /** A rock is gone; `broke`: shot or ground to pieces (the pieces are told of separately). */
  mirrorDropRock(id: number, broke: boolean): void {
    const r = this.mRocks.get(id);
    if (!r) return;
    this.mRocks.delete(id);
    r.alive = false;
    if (!broke) return;
    sfx('rockBreak', { x: r.x, y: r.y, size: r.r });
    this.debris(r.inst, r.x, r.y, r.z, 26 + r.size * 22, r.vx, r.vy);
    for (let i = 0; i < 14 + r.size * 10; i++) {
      const a = this.rnd() * TAU, sp = 10 + this.rnd() * 40;
      this.particles.spawn(r.x, r.y, r.z, Math.cos(a) * sp, Math.sin(a) * sp, (this.rnd() - 0.5) * 20, 0.9 + this.rnd() * 1.2, 2 + r.size, DUST, 0, 1.4);
    }
  }

  /** A rock something shoved: where the host has it, and how it drifts now. */
  mirrorMoveRock(id: number, x: number, y: number, vx: number, vy: number): void {
    const r = this.mRocks.get(id);
    if (!r) return;
    r.x = x; r.y = y; r.vx = vx; r.vy = vy;
  }

  mirrorPickup(w: PickupWire): void {
    const [id, kind, x, y, vx, vy] = w;
    if (this.mPickups.has(id)) return;
    const inst = makeInstance(kind === 2 ? this.models.gunCrate : kind === 1 ? this.models.ore : this.models.crate, this.id());
    if (kind === 3) inst.scale = 2;
    inst.x = x; inst.y = y;
    const c: Pickup = { x, y, z: 0, vx, vy, value: 0, good: -1, qty: 0, t: 0, inst };
    if (kind === 2) c.gun = { weapon: W_LASER, tier: 1 };
    this.pickups.push(c);
    this.mPickups.set(id, c);
  }

  /** A pickup is gone: taken (a sparkle, if a pilot is on it) or drifted off. */
  mirrorDropPickup(id: number): void {
    const c = this.mPickups.get(id);
    if (!c) return;
    this.mPickups.delete(id);
    const i = this.pickups.indexOf(c);
    if (i >= 0) this.pickups.splice(i, 1);
    if (!this.pilots.some((q) => q.ship.alive && Math.hypot(q.ship.x - c.x, q.ship.y - c.y) < 140 + q.ship.half)) return;
    for (let k = 0; k < 14; k++)
      this.particles.spawn(c.x, c.y, c.z, (this.rnd() - 0.5) * 60, (this.rnd() - 0.5) * 60, (this.rnd() - 0.5) * 40, 0.6, 1.4, SALVAGE, 0, 2);
  }

  /**
   * A shot the host says was fired: it flies here from where it was, and sounds at audio time `at`
   * (this machine's hi-hat for the line it was fired on). The local pilot's own shots are not taken:
   * the mirror fired those itself, on its own controls.
   */
  mirrorBolt(w: BoltWire, at: number | undefined): void {
    const [oid, k, x, y, z, vx, vy, vz, life, len, thick, ci, gi, tid, by] = w;
    // (The Spindle's rim guns are no ship in the list: their shots carry the phantom gunner's id.)
    const s = this.mShips.get(oid) ?? (oid === TRENCH_GUN_ID ? this.gunnerShip() : undefined);
    if (s && oid === TRENCH_GUN_ID) { s.x = x; s.y = y; }
    // (A gunner's shot from the local pilot's own warship is not one the mirror fired.)
    // (Nor is one its prism ward turned back.)
    if (!s || (s === this.local.ship && !by && k !== 6 && k !== K_AUTO)) return;
    // (A beam pulse comes as its far end and the way back to the muzzle: isBeam.)
    const beam = len >= 1000, ox = beam ? x - vx : x, oy = beam ? y - vy : y;
    // The mount it came from: reloading now, and (if the host does not say how it is turned) swung onto the shot.
    // (An auto turret's shot turns the nearest of her auto turrets onto it; they are never her mounts.)
    if (k === K_AUTO && s.autos.length) {
      let best: Mount | null = null, bd = Infinity;
      for (const m of s.autos) {
        this.stacks.localToWorld(s.inst, m.lx, m.ly, m.lz, this.tmp);
        const d = Math.hypot(this.tmp.x - ox, this.tmp.y - oy);
        if (d < bd) { bd = d; best = m; }
      }
      if (best && best.want === undefined) best.yaw = wrapAngle(Math.atan2(vx - s.vx, vy - s.vy) - s.heading);
    }
    if (k >= 3 && k !== 6 && k !== K_AUTO && s.mounts.length) {
      let best: Mount | null = null, bd = Infinity;
      for (const m of s.mounts) {
        if (m.weapon < 0 || (m.weapon === W_MISSILE) !== (k === 5) || (beam && m.weapon !== W_LASER)) continue;
        this.stacks.localToWorld(s.inst, m.lx, m.ly, m.lz, this.tmp);
        const d = Math.hypot(this.tmp.x - ox, this.tmp.y - oy);
        if (d < bd) { bd = d; best = m; }
      }
      if (best) {
        if (k === 3 || k === 5) best.cd = s.pilot ? mountReload(best) : WEAPONS[best.weapon].cd;
        if (k !== 5 && best.want === undefined) best.yaw = wrapAngle(Math.atan2(beam ? vx : vx - s.vx, beam ? vy : vy - s.vy) - s.heading);
      }
    }
    let missile: StackInstance | null = null;
    if (k === 5) {
      missile = makeInstance(this.models.missile, this.id());
      missile.scale = s.mounts.length ? Math.min(3, 1 + s.scale * 0.6) : 1;
      missile.x = x; missile.y = y; missile.z = z;
      sfx('missile', { x: s.x, y: s.y, size: s.length, at });
    } else if (k !== 6) {
      if (k !== 4) sfx(k === 0 || k === 1 || beam ? 'laser' : 'cannon', { x: s.x, y: s.y, size: k === 2 ? s.length * 6 : s.length, at, beam });
      const ux = beam ? vx / (Math.hypot(vx, vy) || 1) * 30 : vx * 0.05, uy = beam ? vy / (Math.hypot(vx, vy) || 1) * 30 : vy * 0.05;
      for (let i = 0; i < 3; i++)
        this.particles.spawn(ox, oy, z, ux + (this.rnd() - 0.5) * 20, uy + (this.rnd() - 0.5) * 20, (this.rnd() - 0.5) * 10, 0.12, 1.6, SPARK, 0, 6);
      // A beam that met a hull: the hit shows where it ends (the host keeps the score).
      const hit = beam ? this.mShips.get(tid) : undefined;
      if (hit) {
        hit.inst.flash = hit.length >= CAPITAL_LEN ? 0.35 : 1;
        this.sparks(x, y, z, 4, SPARK);
        // (Into her ring of hull hits, as a bolt's does in damage(): a guest's cockpit flinches and scars from beams too.)
        if (hit.shield <= 0) this.hullHit(hit, x, y);
      }
    }
    this.bolts.push({
      // (Whose shot it was, a gunner's: canHit judges it here as the host does, by her and not the helm.)
      by: by ? this.mPilots.get(by - 1) ?? null : null,
      x, y, z, vx, vy, vz, life: life / 100, dmg: 0, pen: 0, thick: thick === 1, len: len / 1000, owner: s,
      core: BOLT_COLORS[ci] ?? 0, glow: BOLT_COLORS[gi] ?? 0, missile, target: this.mShips.get(tid) ?? null, k,
      arc: k === K_ACID ? life / 100 : undefined,
    });
  }

  /** The local pilot's purse, hold, standing and guns, as the host has them. */
  mirrorMe(d: OwnWire): void {
    const me = this.local;
    me.credits = d.credits;
    me.kills = d.kills;
    me.fuel = d.fuel;
    me.warpCool = d.warpCool;
    d.cargo.forEach((v, i) => { if (i < me.cargo.length) me.cargo[i] = v; });
    d.cargoCost.forEach((v, i) => { if (i < me.cargoCost.length) me.cargoCost[i] = v; });
    d.standing.forEach((v, i) => { if (i < me.standing.length) me.standing[i] = v; });
    me.armory = d.armory.map((g) => ({ ...g }));
    const now = me.fitsState();
    if (JSON.stringify(now) !== JSON.stringify(d.fits)) this.loadFits(me, d.fits, true);
    if (me.ship.finish !== d.paint) this.paintShip(me.ship, d.paint);
    if (d.gear) me.gear = cleanGear(d.gear);
    // A friendly ship's hail over a stray shot, as the host has it (not one this pilot has just answered, the host's word
    // on that still on its way).
    const st = d.stray ?? null, ans = this.strayAnswered;
    if (ans && (!st || st[0] !== ans.id || this.time - ans.t > 2)) this.strayAnswered = null;
    const sh = st && !this.strayAnswered ? this.shipByRef(st[0]) : null;
    if (!sh) me.strayHail = null;
    else if (me.strayHail?.ship !== sh) me.strayHail = { ship: sh, replies: st![1] === 1, t: this.time };
  }

  /**
   * How a pilot's docking or landing stands on the host. The mirror flies each phase itself from
   * here (updateDock, the same code) and waits at its end for the host's next word; docked, the
   * local pilot's base opens (`dockedEvent`, as on the host).
   */
  mirrorDock(w: DockWire): void {
    const q = this.mPilots.get(w[0]);
    if (!q) return;
    const d = q.dockSeq, st = this.stations[w[5]] ?? null, was = q.docked;
    d.phase = w[2];
    d.t = w[3] / 100;
    d.dur = w[4] / 100;
    d.st = st;
    d.pad = [w[6] / 100, w[7] / 100, w[8] / 100];
    d.fromX = w[9]; d.fromY = w[10]; d.fromH = w[11] / 1000;
    d.vx = w[12]; d.vy = w[13];
    d.course = w[14] / 1000;
    d.mode = w[15] === 0 ? 'pad' : w[15] === 1 ? 'berth' : 'planet';
    d.pt = w[17] ?? -1;
    // The host's claim, mirrored: everyone sees who has which point.
    if (st && d.pt >= 0 && !st.planet && d.pt < this.dockPoints(st).length) st.taken[d.pt] = q;
    // The pad turns with the station: both ends must have it turned alike.
    if (st) st.inst.yaw = w[16] / 1000;
    q.docked = w[1] >= 0 ? this.stations[w[1]] ?? null : null;
    if (q.docked) {
      q.lastDock = q.docked;
      q.lastDockSector = this.sectorIndex;
      if (q === this.local && was !== q.docked) q.dockedEvent = q.docked;
    } else if (d.phase === 0) {
      // Clear of the base (or pulled out of it): back on the flight plane, full size.
      const p = q.ship;
      p.z = 0;
      p.inst.z = 0;
      p.inst.scale = p.scale;
      p.inst.pitch = 0;
    }
  }

  /** One of the host's contracts or side jobs, by its number: the same object every time it is told of. */
  private mirrorMission(id: number, data: Mission): Mission {
    let m = this.mMissions.get(id);
    if (m) Object.assign(m, data);
    else {
      m = { ...data };
      this.mMissions.set(id, m);
      this.missionIds.set(m, id);
    }
    return m;
  }

  /** The local pilot's contracts and side jobs as the host has them, tied to the ships, pods and wrecks they hang on here. */
  mirrorMissions(w: MissionsWire): void {
    const me = this.local;
    me.missions.length = 0;
    for (const s of this.ships) { s.escortOf = null; s.job = null; s.lead = false; }
    for (const c of this.pickups) c.job = undefined;
    for (const k of this.wrecks) k.job = null;
    for (const [id, data, esc, flags, lead, pods] of w.list) {
      const m = this.mirrorMission(id, data);
      me.missions.push(m);
      const f = this.mShips.get(esc);
      if (f) { f.escortOf = m; f.holding = (flags & 1) !== 0; f.lagging = (flags & 2) !== 0; }
      const q = this.mShips.get(lead);
      if (q) { q.job = m; q.lead = true; }
      for (const pid of pods) {
        const c = this.mPickups.get(pid);
        if (c) c.job = m;
      }
      if (m.kind === 'salvage' && (m.stage ?? 0) === 0) {
        const k = this.wrecks.find((x) => x.wreckKey === m.key);
        if (k) k.job = m;
      }
    }
    const t = this.mMissions.get(w.tracked);
    me.tracked = t && me.missions.includes(t) ? t : null;
  }

  /** The port the local pilot is in, as the host has it: the stock on every shelf in the sector, this base's contracts and its barkeep's jobs. */
  mirrorPort(w: PortWire): void {
    w.stock.forEach((row, i) => {
      const st = this.stations[i];
      if (st) row.forEach((v, k) => { if (k < st.market.stock.length) st.market.stock[k] = v; });
    });
    const st = this.stations[w.st];
    if (!st) return;
    st.missions = w.missions.map(([id, m]) => this.mirrorMission(id, m));
    st.jobs = w.jobs.map(([id, m]) => this.mirrorMission(id, m));
  }

  /** A ship's label (she is a prize now) and the systems a boarding party knocked out. */
  mirrorShipState(id: number, state: string): void {
    const s = this.mShips.get(id);
    if (!s) return;
    const [label, down, fit, prizeCrew] = String(state).split('|');
    s.prizeCrew = prizeCrew ? prizeCrew.split(',').map(Number) : [];
    s.label = label.slice(0, LABEL_MAX);
    s.down = down ? (down.split(',') as ShipSystem[]) : [];
    // (A breached reactor: she is not to be boarded or taken, as on the host.)
    s.overloadT = s.down.includes('reactor') ? Math.max(s.overloadT, 1) : -1;
    // A friend's warship refitted: her mounts carry what the host says they do.
    if (fit) fit.split(',').forEach((t, i) => {
      const m = s.mounts[i];
      if (!m) return;
      const [wp, tier] = t === '-' ? [-1, 1] : t.split('.').map(Number);
      if (!(wp >= -1 && wp < WEAPONS.length) || (m.weapon === wp && m.tier === tier)) return;
      this.setShipFit(s, i, wp < 0 ? null : { weapon: wp, tier: tier || 1 });
    });
  }

  /** How the host has a pilot's warship's turrets turned (hundredths of a radian, mount by mount): they ease onto it. */
  mirrorYaws(id: number, yaws: number[]): void {
    const s = this.mShips.get(id);
    if (!s) return;
    for (let i = 0; i < s.mounts.length && i < yaws.length; i++) s.mounts[i].want = yaws[i] / 100;
    // (Her auto turrets follow her mounts in the record.)
    for (let i = 0; i < s.autos.length && s.mounts.length + i < yaws.length; i++) s.autos[i].want = yaws[s.mounts.length + i] / 100;
  }

  /**
   * One turret on a mirror: the local gunner's own battery follows their aim at once (the host fires
   * it); any other turns to where the host last had it.
   */
  private mirrorMount(s: Ship, m: Mount, dt: number): void {
    this.stacks.localToWorld(s.inst, m.lx, m.ly, m.lz, this.tmp);
    const mx = this.tmp.x, my = this.tmp.y, me = this.local;
    if (m.weapon >= 0 && m.weapon !== W_MISSILE && me.crewOf === s && gunnerOf(s, m) === me) {
      const spec = WEAPONS[m.weapon], half = this.mountHalf(m);
      if (spec.traverse > 0) {
        const rel = me.paimValid ? wrapAngle(Math.atan2(me.paimX - mx, me.paimY - my) - s.heading) : m.hp.arc;
        const goal = m.hp.arc + clamp(wrapAngle(rel - m.hp.arc), -half, half);
        const step = spec.traverse * dt;
        m.yaw += clamp(wrapAngle(goal - m.yaw), -step, step);
      }
    } else if (m.want !== undefined) m.yaw += wrapAngle(m.want - m.yaw) * (1 - Math.exp(-dt / 0.06));
  }

  /** A special's effect, as the host showed it (Specials.show). */
  mirrorFx(kind: string, args: number[]): void {
    this.specials.show(kind, args);
  }

  /** Whether the host says a ship's reactor is going (she burns here; the host's word ends her). */
  mirrorOverload(s: Ship, on: boolean): void {
    if (on !== s.overloadT >= 0) s.overloadT = on ? 1 : -1;
  }

  /** Whether the host has a ship's special in use, and charging or winding up (the mirror counts the charge on from there). */
  mirrorSpecial(s: Ship, on: boolean, charging: boolean): void {
    if (on !== s.spT > 0) s.spT = on ? 1 : 0;
    if (!charging) s.spCharge = -1;
    else if (s.spCharge < 0) s.spCharge = 0;
  }

  /** A line from the host for the local pilot's feed. */
  mirrorTell(text: string, color: number): void {
    const me = this.local;
    text = String(text).slice(0, LABEL_MAX);
    me.messages.push({ text, color, age: 0 });
    if (me.messages.length > 6) me.messages.shift();
    me.boarding?.note(text, color);
  }

  /** The local pilot's controls for this frame: the mirror flies and fires on them at once, ahead of the host. */
  mirrorControl(c: Controls): void {
    this.hush = true;
    this.control(this.local, c);
    this.hush = false;
  }

  /** The local pilot calls a maneuver: started here at once if it looks allowed (the host has the last word). */
  mirrorManeuver(kind: ManeuverKind, dir: number): boolean {
    this.hush = true;
    const ok = this.startManeuver(this.local, kind, dir);
    this.hush = false;
    return ok;
  }

  /**
   * The host's word on the local pilot's ship. `st` is where the host had her when it had flown
   * the controls up to some point; `inputs` are the controls flown here since, which the host has
   * yet to see. She is flown again from the host's state through those controls, and whatever that
   * differs by from where she is shown is eased in over the next 150 ms or so (a big difference,
   * a respawn or the end of a warp, at once). With `auto` the host is flying her: she goes where
   * the host has her.
   */
  mirrorOwn(st: OwnState, inputs: MirrorInput[], auto: boolean): void {
    const me = this.local, s = me.ship;
    this.mirrorAuto = auto;
    // A maneuver flies itself: it is put right when it is over.
    if (!auto && me.maneuver) return;
    const wx = s.x, wy = s.y, wh = s.heading;
    s.x = st.x; s.y = st.y; s.vx = st.vx; s.vy = st.vy; s.heading = st.heading; s.angVel = st.angVel;
    if (!auto && inputs.length) {
      const keep = { cd1: s.cd1, cd2: s.cd2, provoked: s.provoked, boost: s.boost, boosting: s.boosting, line: me.boostPaidLine, pulse: me.boostPulse, mc: me.maneuverCool, fc: me.flareCool };
      this.replaying = true;
      for (const i of inputs) {
        s.boosting = i.boosting;
        const n = Math.max(1, Math.ceil(i.dt / (1 / 120)));
        for (let k = 0; k < n; k++) this.fly(s, i.steer, i.thrust, i.dt / n);
      }
      this.replaying = false;
      s.cd1 = keep.cd1; s.cd2 = keep.cd2; s.provoked = keep.provoked; s.boost = keep.boost; s.boosting = keep.boosting;
      me.boostPaidLine = keep.line; me.boostPulse = keep.pulse; me.maneuverCool = keep.mc; me.flareCool = keep.fc;
    }
    const ex = s.x - wx, ey = s.y - wy, eh = wrapAngle(s.heading - wh);
    if (Math.hypot(ex, ey) > 220) {
      this.corr.x = this.corr.y = this.corr.h = 0;
      return;
    }
    s.x = wx; s.y = wy; s.heading = wh;
    this.corr.x = ex; this.corr.y = ey; this.corr.h = eh;
  }

  /** How far the local ship is shown from where the host's word puts her (what is still to ease in). */
  get mirrorError(): number {
    return Math.hypot(this.corr.x, this.corr.y);
  }

  /** One step of a mirror: the local ship flies, the rest is shown where the session has put it, shots and rocks carry on. */
  private updateMirror(dt: number): void {
    this.hush = true;
    this.time += dt;
    this.shields.observe(this.time);
    const me = this.local, own = me.ship;
    for (const m of me.messages) m.age += dt;
    while (me.messages.length && me.messages[0].age > 4) me.messages.shift();
    for (const st of this.stations) if (!st.city) st.inst.yaw += (st.def.type === ST_DEN ? 0.01 : 0.03) * dt;
    this.rebuildGrid();
    // A capital the host has set burning (shot to zero, or sabotaged) burns here too, until the host's word that she is gone.
    for (const s of this.ships) if (s.alive && s.overloadT >= 0) this.burn(s, dt);
    // (The host's story ships, by the tags its channel gave: a ship that came after the channel has its tag too.)
    if (this.story.active) this.mirrorStoryTags();
    this.updatePrompts(me, dt);
    this.updateJump(dt);
    me.warpCool = Math.max(0, me.warpCool - dt);
    if (me.warp.phase > 0) me.warp.t += dt;
    const crewWarp = me.crewOf?.pilot?.warp;
    if (crewWarp?.phase) crewWarp.t += dt;
    this.updateLock(me, dt);
    if (me.selected && (!me.selected.alive || this.veiled(me.selected) === 2)) me.selected = null;
    this.spinGate(dt);
    this.animateStations(dt);
    // The host's story (a session's campaign): the line types out here, and a new one is a transmission.
    if (this.story.active) {
      this.story.mirrorTick(dt);
      const ck = this.story.line >= 0 ? this.story.serial : -1;
      if (ck >= 0 && ck !== this.commKey) sfx('comm');
      this.commKey = ck;
    }
    // What is left of the host's last correction eases in.
    const c = this.corr, k = 1 - Math.exp(-dt / 0.05);
    own.x += c.x * k; own.y += c.y * k; own.heading = wrapAngle(own.heading + c.h * k);
    c.x -= c.x * k; c.y -= c.y * k; c.h -= c.h * k;
    // Ships stowed aboard a friend's warship ride in her.
    for (const q of this.pilots) if (q.crewOf) this.stow(q);
    if (me.crewOf) c.x = c.y = c.h = 0;
    // (The boarding tubes' clocks.)
    for (const q of this.pilots) if (q.boardSeq.phase !== 0) q.boardSeq.t += dt;
    for (const s of this.ships) {
      if (s.stowed) continue;
      if (s === own && s.alive && !this.mirrorAuto) {
        this.fly(s, me.steerCmd.steer, me.steerCmd.thrust, dt);
        if (s.mounts.length) this.updateMounts(s, dt);
        // (Her own auto turrets only turn here: the host fires them.)
        for (const m of s.autos) this.mirrorMount(s, m, dt);
        continue;
      }
      if (!s.alive) continue;
      // In the host's hands: she carries on as she was going until its next word.
      if (s === own) { s.x += s.vx * dt; s.y += s.vy * dt; }
      s.hitT += dt;
      this.shipFx(s, clamp(s.angVel / s.def.turn, -1, 1), s.throttle > 0.1 ? 1 : 0, dt);
      if (s.xRoll || s.xPitch || s.mRoll || s.mPitch) {
        s.inst.roll += s.xRoll; s.inst.pitch += s.xPitch;
        s.mRoll = s.xRoll; s.mPitch = s.xPitch;
      }
      for (const m of s.mounts) {
        m.cd -= dt;
        this.mirrorMount(s, m, dt);
      }
      for (const m of s.autos) this.mirrorMount(s, m, dt);
    }
    this.updateBooms(dt);
    // Pilots docking, landing, in port or lifting off: each phase flown here as the host flies it.
    for (const q of this.pilots) this.updateDock(q, dt);
    for (const q of this.pilots) this.updateHiveSeq(q, dt);
    this.updateDescent(dt);
    this.updateWrecks(dt);
    this.updateRocks(dt);
    this.updateBolts(dt);
    this.bugs.tick(dt);
    // The Seam: the walls hold the local ship as the host's do, and the guns turn and the count is said here too.
    if (this.trench.active) { this.trench.containOwn(own, dt); this.trench.update(dt); }
    for (const p of this.pickups) {
      p.t += dt;
      p.vx *= Math.exp(-0.8 * dt);
      p.vy *= Math.exp(-0.8 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.sin(p.t * 2.2) * 2;
      // Drawn in by a pilot's ship, as on the host (which says when it is taken).
      for (const q of this.pilots) {
        const s = q.ship;
        if (!s.alive || s.stowed) continue;
        const dx = s.x - p.x, dy = s.y - p.y, d = Math.hypot(dx, dy), reach = 90 + s.rad + s.half * 0.5;
        if (d < reach && d > 0.1) { const pull = (1 - d / reach) * 240 * dt; p.x += (dx / d) * pull; p.y += (dy / d) * pull; }
      }
      p.inst.x = p.x; p.inst.y = p.y; p.inst.z = p.z;
      p.inst.yaw = p.t * 1.4;
      p.inst.roll = Math.sin(p.t * 0.9) * 0.4;
    }
    for (let i = this.rocks.length - 1; i >= 0; i--) if (!this.rocks[i].alive) this.rocks.splice(i, 1);
    this.specials.mirrorUpdate(dt);
    this.particles.update(dt, () => -1e9);
    for (const s of this.ships) if (s.mounts.length || s.autos.length) this.poseTurrets(s);
    this.hush = false;
  }
}
