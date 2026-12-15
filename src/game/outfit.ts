/**
 * Outfitting: the modular weapons, slimmed down from the original's (seven guns in five Mk tiers,
 * one per hardpoint, FTL/Privateer style) to six guns in three tiers.
 *
 * Every hull has hardpoints, each with a size. Light hulls have two light hardpoints in the nose
 * (fixed guns that bear within the nose arc); warships have their battery's turret mounts (light,
 * medium and heavy, from what the class carries by default) and the biggest have a spinal mount for
 * the rail. A gun fits a hardpoint its size or bigger; the rail fits only a spinal mount, and a
 * spinal mount takes only the rail. Each gun comes in Mk I to Mk III: a higher Mk hits harder for
 * the same handling, and costs a good deal more. Ports sell what their trade suggests.
 */
import { W_CANNON, W_FLAK, W_LASER, W_MISSILE, W_PLASMA, W_RAIL, WEAPONS } from './weapons';
import { C_CRUISER, C_TRANSPORT, CLASSES, topSpeed } from './races';
import { FIN_GOLD, FIN_STOCK } from '../render/metal';

export const SZ_LIGHT = 0, SZ_MEDIUM = 1, SZ_HEAVY = 2, SZ_SPINAL = 3;
export const SIZE_NAMES = ['LIGHT', 'MEDIUM', 'HEAVY', 'SPINAL'];

/** The smallest hardpoint each gun needs (by weapon id). */
export const GUN_SIZE = [SZ_LIGHT, SZ_LIGHT, SZ_MEDIUM, SZ_HEAVY, SZ_SPINAL, SZ_MEDIUM];

/** The hardpoint a warship mount is, from the gun the class carries there by default. */
export function mountSize(defaultWeapon: number): number {
  return defaultWeapon === W_LASER ? SZ_LIGHT : defaultWeapon === W_RAIL ? SZ_SPINAL : defaultWeapon === W_PLASMA ? SZ_HEAVY : SZ_MEDIUM;
}

export function fits(weapon: number, size: number): boolean {
  if (weapon === W_RAIL || size === SZ_SPINAL) return weapon === W_RAIL && size === SZ_SPINAL;
  return GUN_SIZE[weapon] <= size;
}

/**
 * How far each gun swings either side of its hardpoint's bearing, in degrees (by weapon id). A
 * turret's arc is the narrower of this and its mount's; a nose gun's is its hull's laser arc scaled
 * by this against the laser's, so a cannon in the nose bears two thirds as far off it.
 */
export const GUN_ARC_DEG = [60, 40, 110, 35, 4, 120];

/** A gun's half-arc in radians. */
export function arcOf(weapon: number): number {
  return (GUN_ARC_DEG[weapon] * Math.PI) / 180;
}

/** A nose gun's half-arc on a light hull whose lasers bear `laserArc` either side of the nose. */
export function noseArc(weapon: number, laserArc: number): number {
  return (laserArc * GUN_ARC_DEG[weapon]) / GUN_ARC_DEG[W_LASER];
}

/** Spare guns the pilot can carry (salvaged or bought), on top of what is fitted. */
export const ARMORY_MAX = 6;

export const MAX_TIER = 3;
export const TIER_NAMES = ['', 'MK I', 'MK II', 'MK III'];
export const UPGRADE_NAMES = ['SHIELDS', 'ENGINES', 'THRUSTERS', 'BOOST', 'AUTO TURRETS'] as const;
/** The index of the AUTO TURRETS line in an upgrade array. */
export const U_TURRETS = 4;
export type Upgrades = [number, number, number, number, number];
export type SavedUpgrades = Upgrades | [number, number, number, number] | [number, number, number];

/**
 * Engines used to cover turning as well as thrust. Keep both fittings on older hulls. Older arrays
 * (3 or 4 lines) load with no turrets.
 */
export function cleanUpgrades(raw: unknown): Upgrades {
  if (!Array.isArray(raw) || raw.length < 3 || raw.length > 5) return [0, 0, 0, 0, 0];
  const level = (i: number): number => Number.isInteger(raw[i]) ? Math.max(0, Math.min(MAX_TIER, raw[i])) : 0;
  const engines = level(1);
  return raw.length === 3 ? [level(0), engines, engines, level(2), 0] : [level(0), engines, level(2), level(3), raw.length === 5 ? level(4) : 0];
}

/** Only transports and bigger have room for a turret ring. */
export function upgradeFits(cls: number, line: number): boolean {
  return line !== U_TURRETS || cls >= C_TRANSPORT;
}

/**
 * The price of fitting the next Mk in one line: a share of the hull's own price, so a big hull's parts
 * cost what a big hull does. The four system lines to MK III cost about three hulls' worth; the turret
 * ring climbs much steeper (10%, 30%, 70%) and never costs less than its turrets would as flak guns.
 */
export function upgradePrice(cls: number, nextLevel: number, line = 0): number {
  if (line === U_TURRETS) {
    const ladder = Math.round((CLASSES[cls].price * [0, 0.1, 0.3, 0.7][nextLevel]) / 10) * 10;
    const t = autoTurrets(cls, nextLevel);
    return Math.max(ladder, t ? t.count * gunPrice(W_FLAK, nextLevel) : 0);
  }
  return Math.round((CLASSES[cls].price * [0, 0.12, 0.23, 0.37][nextLevel]) / 10) * 10;
}

/** What a hull's fitted systems fetch when it changes hands (traded in, or left for a prize): half what their Mks cost, as a gun's resale. */
export function upgradeResale(cls: number, levels: readonly number[]): number {
  let paid = 0;
  levels.forEach((level, line) => { for (let k = 1; k <= level; k++) paid += upgradePrice(cls, k, line); });
  return Math.round(paid / 2);
}

/**
 * One level of auto turrets. `lead` is the fraction of the target's travel the turret leads; `wobble` is
 * the aim error either side, in radians; `traverse` is the swing rate in radians a second; `reach` is in
 * world units; `interval` is the seconds between shots (on the music grid); `dmg` is the damage of one shot
 * (before difficulty), the same at every level.
 */
export interface AutoLevel { count: number; lead: number; wobble: number; traverse: number; reach: number; interval: number; dmg: number }

const DEG = Math.PI / 180;
/** Cruisers and bigger carry twice the turrets. */
export const AUTO_DOUBLE = C_CRUISER;
/**
 * MK I-III (index 0 is level 1), as tuned in tools/autos/tune.ts against the spec's balance table (docs/turrets.md):
 * a single bolt of 8.3 (a flak shell is 6 pellets of 4: this is about a third of one), the same at every level,
 * on the flak's own cooldown. Reach is short (305, MK III +20%): a fighter circles a warship at about 400 and a
 * warship holds well off a capital, so the turrets are for what closes in. MK III's wobble is 4.5 degrees where the
 * design said about 2: at 2 it won the tail fight 98% of the time on a frigate against MK II's 25%.
 */
export const AUTO_LEVELS: readonly AutoLevel[] = [
  { count: 1, lead: 0, wobble: 10 * DEG, traverse: 1.5, reach: 305, interval: WEAPONS[W_FLAK].cd, dmg: 8.3 },
  { count: 2, lead: 0.5, wobble: 5 * DEG, traverse: 2.5, reach: 305, interval: WEAPONS[W_FLAK].cd, dmg: 8.3 },
  { count: 2, lead: 1, wobble: 4.5 * DEG, traverse: 2.5, reach: 366, interval: WEAPONS[W_FLAK].cd, dmg: 8.3 },
];

/**
 * What a hull class's turrets do of a level's damage: the light hulls (transport, freighter) fly like fighters and
 * keep their hunters close, so the same turrets did far more for them than for a frigate (measured, tools/autos/tune.ts);
 * their turrets are lighter. Set by the tuning, like AUTO_LEVELS.
 */
export const AUTO_CLASS_DMG: number[] = [0, 0, 0.25, 0.25, 1, 1, 1, 1, 1, 1];

/**
 * MK III's reach on a capital ship, as a fraction of its reach on small craft: the flak is a short-range gun and a
 * capital's own standoff keeps it out of range, so the turrets only answer one that comes in close. Set by the tuning.
 */
export const AUTO_CAPITAL_REACH = { v: 0.3 };

/** The turret numbers for a hull class at a level; null at level 0 or on a hull with no room for the ring. */
export function autoTurrets(cls: number, level: number): AutoLevel | null {
  if (level < 1 || !upgradeFits(cls, U_TURRETS)) return null;
  const base = AUTO_LEVELS[Math.min(MAX_TIER, level) - 1], dmg = base.dmg * (AUTO_CLASS_DMG[cls] ?? 1);
  return { ...base, dmg, count: cls >= AUTO_DOUBLE ? base.count * 2 : base.count };
}

export const BOOST_PULSE = 0.12;

/**
 * A shield's recharge (points a second, once it has gone a while without a hit): a share of its
 * capacity, capped, so a capital's great shield takes a good while to come back.
 */
export const SHIELD_REGEN = 0.12, SHIELD_REGEN_CAP = 60;
export function shieldRegenOf(max: number): number {
  return Math.min(max * SHIELD_REGEN, SHIELD_REGEN_CAP);
}

/**
 * Keep the yard's figures and the ship under thrust on the same stock-hull baseline. Each Mk is worth
 * feeling: at MK III, capacity and recharge rise by 60% for shields and boost, speed and
 * acceleration by 30%, and turn rate and response by 40%.
 */
export function upgradeStats(cls: number, [shields, engines, thrusters, boost]: Upgrades) {
  const d = CLASSES[cls], drive = 1 + engines * 0.10, steering = 1 + thrusters * (0.4 / MAX_TIER);
  return {
    shield: Math.round(d.shield * (1 + shields * 0.20)),
    shieldRegen: shieldRegenOf(d.shield) * (1 + shields * 0.20),
    accel: d.accel * drive, speed: topSpeed(d) * drive,
    turn: d.turn * steering, turnResp: d.turnResp * steering,
    boostMax: 1 + boost * 0.20, boostPulse: BOOST_PULSE * (1 + boost * 0.20),
  };
}
/** Damage by tier (only damage scales, as in the original). */
export const TIER_DMG = [1, 1, 1.3, 1.6];
const TIER_PRICE = [0, 1, 2.2, 4];
/** Base price of each gun (Mk I). */
const GUN_PRICE = [260, 220, 300, 520, 1400, 420];

/** What a shipyard charges to paint a hull of this class in a finish (metal.ts); FIN_STOCK strips it back to stock paint. Steep: it is for show. */
export function paintPrice(finish: number, cls: number): number {
  if (finish === FIN_STOCK) return 300;
  return Math.round(((finish === FIN_GOLD ? 12000 : 9000) + CLASSES[cls].price * 0.25) / 50) * 50;
}

export function gunPrice(weapon: number, tier: number): number {
  return Math.round(GUN_PRICE[weapon] * TIER_PRICE[tier]);
}

/** What fitting a gun back out of a hardpoint pays: half its price. */
export function resale(weapon: number, tier: number): number {
  return Math.round(gunPrice(weapon, tier) / 2);
}

/** One hardpoint's fitting: a gun and its Mk, or nothing. */
export interface Fit { weapon: number; tier: number }

/**
 * Light hulls' fixed guns: how a gun behaves in the nose (its turret stats are for warship mounts).
 * Damage per shot and seconds between shots for one hardpoint; the bolt is the gun's own.
 */
export const FIXED = [
  { dmg: 3, cd: 0.34, speed: 600 },   // laser: quick and light (third balance pass: was 6)
  { dmg: 7.5, cd: 0.78, speed: 520 },  // cannon: slow, heavy shells (was 15)
  { dmg: 3, cd: 0.8, speed: 520 },    // flak (does not fit a light hardpoint)
  { dmg: 40, cd: 2.4, speed: 400 },   // plasma (does not fit)
  { dmg: 120, cd: 6, speed: 1800 },   // rail (does not fit)
  { dmg: 30, cd: 2.4, speed: 330 },   // missile (does not fit)
];

/** What a port sells: [weapon, highest Mk] by station type (trading, military, research, shipyard, refinery, sensor, mining, pirate den). */
const STOCK: [number, number][][] = [
  [[W_LASER, 2], [W_CANNON, 2], [W_FLAK, 1], [W_MISSILE, 1]],                                          // trading post
  [[W_LASER, 3], [W_CANNON, 3], [W_FLAK, 3], [W_MISSILE, 3], [W_PLASMA, 2], [W_RAIL, 1]],               // military outpost
  [[W_LASER, 3], [W_PLASMA, 3], [W_RAIL, 2]],                                                          // research station
  [[W_LASER, 3], [W_CANNON, 3], [W_FLAK, 2], [W_MISSILE, 2], [W_PLASMA, 2], [W_RAIL, 2]],               // shipyard
  [[W_LASER, 1], [W_CANNON, 2], [W_FLAK, 1]],                                                          // refinery
  [[W_LASER, 2], [W_MISSILE, 2]],                                                                      // sensor array
  [[W_LASER, 1], [W_CANNON, 2], [W_FLAK, 2]],                                                          // mining platform
  [[W_CANNON, 3], [W_FLAK, 3], [W_PLASMA, 3], [W_MISSILE, 2]],                                          // pirate den (black market)
];

/**
 * Every gun-and-Mk a port of this type sells, cheapest first within each gun. A military outpost (type 1) sells only
 * a trading post's stock without Navy clearance (`military` false: the story's NAVY CLEARANCE key).
 */
export function stockAt(stationType: number, military = true): Fit[] {
  const out: Fit[] = [];
  for (const [weapon, top] of STOCK[stationType === 1 && !military ? 0 : stationType] ?? STOCK[0]) for (let t = 1; t <= top; t++) out.push({ weapon, tier: t });
  return out;
}

/** One line of figures for a gun at a Mk, as fitted to a hardpoint of the given kind (with its half-arc there, in radians). */
export function gunLine(f: Fit, fixed: boolean, arc?: number): string {
  const w = WEAPONS[f.weapon], m = TIER_DMG[f.tier];
  const dmg = fixed ? FIXED[f.weapon].dmg : w.dmg * w.pellets;
  const cd = fixed ? FIXED[f.weapon].cd : w.cd;
  const dps = Math.round((dmg * m) / cd);
  const range = Math.round((fixed ? 0.95 * FIXED[f.weapon].speed : w.range) / 100) / 10;
  const arcText = arc === undefined ? '' : `  ${Math.round((arc * 360) / Math.PI)} DEG ARC`;
  return `${dps} DPS  ${range}K RANGE${arcText}${w.pen >= 0.2 ? '  PIERCES SHIELDS' : ''}${f.weapon === W_MISSILE ? '  NEEDS A LOCK' : ''}`;
}

export function gunName(f: Fit): string {
  return `${WEAPONS[f.weapon].name} ${TIER_NAMES[f.tier]}`;
}

export { W_CANNON, W_FLAK, W_LASER, W_MISSILE, W_PLASMA, W_RAIL };
