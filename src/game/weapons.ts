/**
 * Warship batteries, ported from the original game's WeaponCatalog and
 * HardpointLayout. Every hull from the frigate up carries a set of mounts, each
 * with its own weapon, firing arc (so a port turret never fires through its own
 * hull) and traverse speed. Mounts sit on the hull's top surface, found from the
 * voxel model, and turn toward their target; a mount fires only when its target
 * is inside its arc and the barrel is on it.
 *
 * Ranges and speeds are in this game's units (a dreadnought is 560 long); the
 * relative character of each weapon follows the original: lasers fast and light,
 * cannons the steady middle, flak a short-range shotgun for point defence, plasma
 * a slow shield-breaker, the spinal rail one huge slug aimed by turning the ship,
 * and homing missiles.
 */
import { StackCanvas, StackModel } from '../render/stack';

export const W_LASER = 0, W_CANNON = 1, W_FLAK = 2, W_PLASMA = 3, W_RAIL = 4, W_MISSILE = 5;

export interface WeaponSpec {
  name: string;
  dmg: number;
  speed: number;
  range: number;
  /** Seconds between shots from one mount. */
  cd: number;
  /** Random cone half-angle (radians) and shots per trigger pull (damage is per pellet). */
  spread: number;
  pellets: number;
  /** Fraction of damage that ignores shields. */
  pen: number;
  /** Turret traverse, radians per second (0 = fixed spinal mount). */
  traverse: number;
  /** Bolt colors (0xRRGGBB); null = the shooter's faction laser colors. */
  core: number | null;
  glow: number | null;
  thick: boolean;
  /** Streak length as a fraction of the bolt's speed. */
  len: number;
  /** Which turret model sits on the mount. */
  turret: 'gun' | 'twin' | 'heavy' | 'launcher' | 'none';
}

export const WEAPONS: WeaponSpec[] = [
  { name: 'LASER', dmg: 8, speed: 950, range: 950, cd: 0.45, spread: 0.012, pellets: 1, pen: 0.08, traverse: 3.5, core: null, glow: null, thick: false, len: 0.03, turret: 'twin' },
  { name: 'CANNON', dmg: 16, speed: 700, range: 1150, cd: 1.0, spread: 0.02, pellets: 1, pen: 0.15, traverse: 1.9, core: 0xfff0c0, glow: 0xff9a3a, thick: true, len: 0.02, turret: 'gun' },
  { name: 'FLAK', dmg: 4, speed: 620, range: 480, cd: 0.8, spread: 0.1, pellets: 6, pen: 0, traverse: 4.2, core: 0xfff4c8, glow: 0xffc040, thick: false, len: 0.012, turret: 'twin' },
  { name: 'PLASMA', dmg: 48, speed: 420, range: 1000, cd: 2.6, spread: 0.01, pellets: 1, pen: 0.38, traverse: 1.4, core: 0xe8fff4, glow: 0x3affb0, thick: true, len: 0.05, turret: 'heavy' },
  { name: 'RAIL', dmg: 170, speed: 2600, range: 2400, cd: 6.5, spread: 0, pellets: 1, pen: 0.2, traverse: 0, core: 0xffffff, glow: 0xa0b8ff, thick: true, len: 0.06, turret: 'none' },
  { name: 'MISSILE', dmg: 45, speed: 330, range: 2000, cd: 3.2, spread: 0, pellets: 1, pen: 0.04, traverse: 2.4, core: null, glow: null, thick: false, len: 0, turret: 'launcher' },
];

export interface Hardpoint {
  weapon: number;
  /** Position on the hull: along = -1 (stern) .. 1 (bow), side = -1 (port) .. 1 (starboard). */
  along: number;
  side: number;
  /** Firing arc centre relative to the nose (radians, + = starboard) and half-width. */
  arc: number;
  half: number;
}

const D = Math.PI / 180;
const hp = (weapon: number, along: number, side: number, arcDeg: number, halfDeg: number): Hardpoint =>
  ({ weapon, along, side, arc: arcDeg * D, half: halfDeg * D });
/** A starboard mount and its mirror to port. */
const pair = (weapon: number, along: number, side: number, arcDeg: number, halfDeg: number): Hardpoint[] =>
  [hp(weapon, along, side, arcDeg, halfDeg), hp(weapon, along, -side, -arcDeg, halfDeg)];

/** Per-class battery (index = class id); light hulls keep their fixed forward guns. */
export const LAYOUTS: (Hardpoint[] | null)[] = [
  null, // fighter
  null, // shuttle
  null, // transport
  null, // freighter
  [hp(W_CANNON, 0.7, 0, 0, 130), ...pair(W_LASER, 0.1, 0.6, 75, 115)], // frigate
  [hp(W_CANNON, 0.75, 0, 0, 130), ...pair(W_CANNON, 0.25, 0.6, 80, 110), hp(W_MISSILE, -0.6, 0, 180, 130),
    ...pair(W_LASER, -0.2, 0.6, 100, 115)], // destroyer (her lasers came later: a saved fitting keeps its hardpoints)
  // (Cruisers and up carry a real broadside: more guns a side, and launchers aft. Added guns come after
  // the old ones, so a saved fitting still finds the hardpoint it was made for.)
  [hp(W_PLASMA, 0.75, 0, 0, 125), ...pair(W_CANNON, 0.3, 0.6, 80, 110), ...pair(W_LASER, -0.3, 0.6, 105, 110),
    ...pair(W_CANNON, 0.02, 0.65, 90, 110), hp(W_MISSILE, -0.65, 0, 180, 130)], // cruiser
  [hp(W_RAIL, 0.9, 0, 0, 4), ...pair(W_PLASMA, 0.35, 0.6, 75, 110), ...pair(W_CANNON, -0.25, 0.6, 105, 110), hp(W_MISSILE, -0.62, 0, 180, 130),
    ...pair(W_CANNON, 0.05, 0.65, 90, 110), ...pair(W_LASER, -0.45, 0.6, 110, 110)], // battlecruiser
  [...pair(W_FLAK, 0.4, 0.65, 70, 115), ...pair(W_MISSILE, -0.4, 0.65, 110, 115),
    ...pair(W_LASER, 0.1, 0.7, 85, 110), ...pair(W_CANNON, -0.15, 0.7, 95, 110)], // carrier (and its fighter wing)
  [hp(W_RAIL, 0.9, 0, 0, 4), ...pair(W_PLASMA, 0.45, 0.6, 70, 110), ...pair(W_CANNON, 0, 0.65, 90, 115), ...pair(W_MISSILE, -0.45, 0.6, 115, 110), hp(W_FLAK, -0.75, 0, 180, 130),
    ...pair(W_CANNON, 0.25, 0.65, 80, 115), ...pair(W_LASER, -0.22, 0.65, 100, 115)], // dreadnought
];

/**
 * A titan's battery (titans.ts): her class's, and as many again down her flanks: a second spinal rail,
 * heavy plasma forward, flak along the waist for the fighters that swarm her, and more cannon aft.
 */
export function titanLayout(cls: number): Hardpoint[] {
  return [...(LAYOUTS[cls] ?? []),
    hp(W_RAIL, 0.8, 0, 0, 6), ...pair(W_PLASMA, 0.62, 0.5, 60, 110), ...pair(W_FLAK, 0.15, 0.72, 90, 120), ...pair(W_FLAK, -0.55, 0.62, 120, 120),
    ...pair(W_CANNON, -0.35, 0.7, 100, 115), ...pair(W_LASER, 0.38, 0.68, 80, 115), hp(W_MISSILE, -0.85, 0, 180, 130)];
}

/** Turret size (in the hull model's texels) per class: bigger ships, bigger guns. */
// (A third of what they first were: with cruisers and up carrying more guns, big turrets crowded the hulls.)
export const TURRET_SIZE = [0, 0, 0, 0, 0.24, 0.27, 0.31, 0.36, 0.38, 0.43];

/**
 * Auto-turret size per class (model texels): smaller than the battery's turrets, and present on transports
 * and freighters, whose battery turrets are scaled to nothing.
 */
export const AUTO_TURRET_SIZE = [0, 0, 0.26, 0.28, 0.2, 0.23, 0.27, 0.3, 0.32, 0.36];

/**
 * Where an auto-turret ring sits: always aft of the helm. One turret is a dorsal gun on the aft centreline;
 * a pair sits either side aft; four are a pair aft and a second pair forward of it, nearer the keel. They
 * turn all round (the half-arc is the whole circle bar a sliver), resting pointing outward and astern.
 */
export function autoLayout(count: number): Hardpoint[] {
  const W = W_FLAK;
  if (count <= 1) return [hp(W, -0.35, 0, 180, 180)];
  if (count === 2) return pair(W, -0.3, 0.5, 110, 170);
  return [...pair(W, -0.5, 0.32, 130, 170), ...pair(W, -0.15, 0.36, 90, 170)];
}

/** Number of mounts a class carries (0 = fixed guns). */
export function mountCount(cls: number): number {
  return LAYOUTS[cls]?.length ?? 0;
}

/**
 * Where each hardpoint sits on a hull, in model texels relative to the pivot: the
 * hull's top surface at that station along the keel, part-way out to the side.
 * Cached per model.
 */
const placements = new Map<string, number[]>();
export function mountPoints(model: StackModel, layout: Hardpoint[], tag = ''): number[] {
  const key = `${model.name}:${tag}${layout.length}`;
  const hit = placements.get(key);
  if (hit) return hit;
  const { vx, vy, vz, count } = model;
  let minY = 0, maxY = 0;
  for (let i = 0; i < count; i++) {
    if (vy[i] < minY) minY = vy[i];
    if (vy[i] > maxY) maxY = vy[i];
  }
  const out: number[] = [];
  for (const h of layout) {
    const y = h.along >= 0 ? h.along * maxY : -h.along * minY;
    // Half-width of the hull at this station.
    let halfW = 0;
    for (let i = 0; i < count; i++) if (Math.abs(vy[i] - y) < 1.5 && Math.abs(vx[i]) > halfW) halfW = Math.abs(vx[i]);
    let x = h.side * halfW * 0.7;
    // Top of the hull there; walk inward if this spot is open space.
    let top = -Infinity;
    for (let tries = 0; tries < 6 && top === -Infinity; tries++) {
      for (let i = 0; i < count; i++)
        if (Math.abs(vy[i] - y) < 1.5 && Math.abs(vx[i] - x) < 1.5 && vz[i] > top) top = vz[i];
      if (top === -Infinity) x *= 0.6;
    }
    out.push(x, y, top === -Infinity ? 0 : top + 0.5);
  }
  placements.set(key, out);
  return out;
}

// ------------------------------------------------------------------------------------------
// Turret models (tiny sprite stacks; barrel along +y, pivot on the base)
// ------------------------------------------------------------------------------------------

const METAL = [0x9aa0ac, 0x6a707c, 0x3a3e48, 0x23262e];

function turretModel(kind: 'gun' | 'twin' | 'heavy' | 'launcher'): StackModel {
  const c = new StackCanvas(9, 13, 5);
  if (kind === 'launcher') {
    c.box(1, 3, 0, 7, 9, 2, 1);
    c.box(2, 4, 3, 6, 8, 3, 0);
    for (const [x, y] of [[3, 5], [5, 5], [3, 7], [5, 7]]) c.set(x, y, 3, 4);
    return new StackModel('launcher', c, { colors: [...METAL, 0xff5a3a], emissive: [4], pivot: [4.5, 6.5, 0] });
  }
  // Rotating base and housing.
  c.cone(4.5, 6.5, 0, 0, 3.6, 3.6, 2);
  c.ellipsoid(4.5, 6.5, 1.5, 3.2, 3.2, 1.6, (_x, _y, z) => (z >= 2 ? 0 : 1));
  if (kind === 'heavy') {
    c.box(3, 7, 1, 6, 12, 2, 2);
    c.box(4, 12, 1, 5, 12, 2, 4);
    return new StackModel('turret_heavy', c, { colors: [...METAL, 0x3affb0], emissive: [4], pivot: [4.5, 6.5, 0] });
  }
  if (kind === 'twin') {
    c.box(2, 8, 2, 2, 12, 2, 3);
    c.box(6, 8, 2, 6, 12, 2, 3);
    return new StackModel('turret_twin', c, { colors: METAL, pivot: [4.5, 6.5, 0] });
  }
  c.box(4, 8, 2, 4, 12, 2, 3);
  c.box(4, 8, 1, 4, 10, 1, 2);
  return new StackModel('turret_gun', c, { colors: METAL, pivot: [4.5, 6.5, 0] });
}

/** An auto turret: a squat ball on a short stem with twin stub barrels and teal muzzles (barrel along +y). */
function autoTurretModel(): StackModel {
  const c = new StackCanvas(9, 11, 5);
  c.cone(4.5, 4.5, 0, 0, 3, 3, 3);
  c.ellipsoid(4.5, 4.5, 2, 3.2, 3.2, 2.2, (_x, _y, z) => (z >= 3 ? 0 : 1));
  c.box(2, 6, 2, 2, 9, 2, 2);
  c.box(6, 6, 2, 6, 9, 2, 2);
  c.set(2, 10, 2, 4);
  c.set(6, 10, 2, 4);
  return new StackModel('turret_auto', c, { colors: [...METAL, 0x6ff3ff], emissive: [4], pivot: [4.5, 4.5, 0] });
}

let autoModel: StackModel | null = null;
export function autoTurretFor(): StackModel {
  return (autoModel ??= autoTurretModel());
}

let turretModels: Record<string, StackModel> | null = null;
export function turretFor(kind: WeaponSpec['turret']): StackModel | null {
  if (kind === 'none') return null;
  turretModels ??= { gun: turretModel('gun'), twin: turretModel('twin'), heavy: turretModel('heavy'), launcher: turretModel('launcher') };
  return turretModels[kind];
}
