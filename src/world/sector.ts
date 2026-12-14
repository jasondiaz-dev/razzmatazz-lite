/**
 * Sectors: five square regions (SECTOR wide) of space linked by jump gates, after the
 * original game's SectorCatalog (Origin Reach, Ember Reach, Azure Spur, Cinder
 * Veil, The Maw). Each has its own star (one is a black hole), planets, race-owned
 * stations, nebulae, asteroid fields, traffic mix and threat tier. Origin Reach
 * holds the story's stations and the hub gate that reaches the other four; they
 * open as the story progresses, exactly as in the original.
 *
 * Ships fly on the ecliptic plane (z = 0). Planets hang far below it, asteroids
 * drift in the plane, stations sit just under it, and nebula gas pools in regions
 * whose density is baked into a texture used by the renderer, minimap and
 * gameplay (nebulae jam missile locks).
 */
import { Noise2D, mulberry32, smoothstep } from '../core/noise';
import type { KeyId } from '../game/keys';

/**
 * How far every sector's layout is spread out from the one it was first laid out at (docs/spread.md):
 * the distances between things (stations, planets, the gate, fields, nebulae, the star, the edge) are
 * this many times what they were; the things themselves (hulls, stations, planets, rocks) keep their
 * size, as do weapon and dock ranges and the ships' speeds. SECTORS below holds the layout at its
 * first scale and is spread once, in one place (spreadSector). Planet surfaces are their own boxes
 * and are not spread. Saves remember the spread they were written at (save.ts: layout) and are moved
 * to this one as they load.
 */
export const SPREAD = 2.5;
/** A sector's width at the layout's first scale. */
export const BASE_SECTOR = 16384;
/** A sector's width (the barrier is at its edges). */
export const SECTOR = Math.round(BASE_SECTOR * SPREAD);

/** Origin Reach's sun direction (light travel), kept for code that predates sectors. */
export const SUN: [number, number, number] = [0.55, -0.5, -0.67];

export type PlanetKind = 'gas' | 'ocean' | 'lava' | 'ice' | 'rock' | 'desert' | 'toxic' | 'crystal' | 'industrial' | 'inhabited' | 'blackhole';

export interface PlanetDef {
  /** A surface port you can land at (works like a station): owner race, station type, hulls sold. */
  port?: { race: number; type: number; yard: number[] };
  name: string;
  x: number;
  y: number;
  z: number;
  r: number;
  kind: PlanetKind;
  /** Atmosphere rim color (0xRRGGBB) or -1 for none. */
  atmo: number;
  /** Spin rate (rad/s) and axial tilt (rad). */
  spin: number;
  tilt: number;
  seed: number;
  ring?: { inner: number; outer: number };
}

export interface NebulaRegion {
  x: number;
  y: number;
  r: number;
  /** Palette index (see NEBULA_PALETTES). */
  pal: number;
}

/** Dim -> bright emissive gas ramps. */
export const NEBULA_PALETTES: number[][] = [
  [0x2a1240, 0x4a1856, 0x7a2068, 0xb0306e, 0xe0607a, 0xffa8a8], // crimson
  [0x0e2a3a, 0x12404e, 0x1a6466, 0x2a9486, 0x5cc8a8, 0xb8f4dc], // teal
  [0x2e1a12, 0x4e2a16, 0x7a3e18, 0xb05a1e, 0xe08a30, 0xffd080], // amber
  [0x1c1238, 0x2e1a5a, 0x4a2a86, 0x7040b0, 0x9a6ad8, 0xd4b8ff], // violet
  [0x0a1e38, 0x123a62, 0x1a5a90, 0x2a86c0, 0x58b8e8, 0xb8ecff], // cyan
  [0x2a1028, 0x4a1a40, 0x7a2a5a, 0xb04a7a, 0xe07aa0, 0xffc0d8], // rose
];

export interface RockSpawn {
  x: number;
  y: number;
  /** 0 = small, 1 = medium, 2 = large. */
  size: number;
}

export interface StationDef {
  name: string;
  /** Station archetype (economy.ts ST_*). */
  type: number;
  /** Owning race (races.ts R_*). */
  race: number;
  x: number;
  y: number;
  /** Races whose hulls the shipyard sells (empty = no shipyard). */
  yard: number[];
}

export interface FieldDef {
  x: number;
  y: number;
  r: number;
  count: number;
  /** Share of large rocks. */
  big: number;
}

export interface SunDef {
  /** Direction the light travels (from the star toward the scene). */
  travel: [number, number, number];
  disc: number;
  corona: number;
  /** Overall light level on hulls (1 = Origin Reach). */
  light: number;
  /** The Maw: the "sun" is a black hole (render/sun.ts draws it, with its disc and the sky bent round it). */
  blackHole?: boolean;
}

export interface SectorDef {
  id: number;
  name: string;
  /** One line for the jump-route menu. */
  blurb: string;
  /** 0 = home space ... 4 = lawless. Drives pirate pressure and hull sizes. */
  threat: number;
  /** Story beat index at which the gate to this sector opens (0 = always). */
  unlockBeat: number;
  /** The story key that opens the route while a campaign runs (replaces unlockBeat's stage test). */
  key?: KeyId;
  sun: SunDef;
  /** Skybox: seed and four nebula hue ramps (dark -> bright). */
  sky: { seed: number; hues: number[][] };
  planets: PlanetDef[];
  stations: StationDef[];
  regions: NebulaRegion[];
  fields: FieldDef[];
  /** Asteroid ring around a planet (index into planets). */
  belt?: { planet: number; radius: number; spread: number; count: number };
  gate: { x: number; y: number; yaw: number; links: number[] };
  /** Races whose merchants and visitors fly here, and the pirate gangs that raid. */
  traffic: number[];
  pirates: number[];
  seed: number;
  /** Loose rocks scattered over the whole sector (220 unless said; a planet's surface has none). */
  strays?: number;
}

// Race ids (see races.ts): 0 Helios, 1 Nadir, 2 Vex, 3 Ossar, 4 Thyren, 5 Kaelos, 6 Morvak, 7 Dreyne, 8 Ixara.
// Station types (see economy.ts): 0 trading, 1 military, 2 research, 3 shipyard, 4 refinery, 5 sensor, 6 mining, 7 den.
export const SECTORS: SectorDef[] = [
  {
    id: 0, name: 'ORIGIN REACH', blurb: 'HELIOS HOME SPACE. TRADE LANES AND PATROLS.', threat: 0, unlockBeat: 0, seed: 20261119,
    sun: { travel: [0.55, -0.5, -0.67], disc: 0xfffbe8, corona: 0xffb050, light: 1 },
    sky: { seed: 4711, hues: [[0x12123a, 0x2c2470, 0x5e4aa8], [0x220e34, 0x5a1a58, 0xa04480], [0x08202c, 0x154a56, 0x34867e], [0x24161c, 0x523024, 0x92603c]] },
    planets: [
      { name: 'GRAXIS', x: 13200, y: 11600, z: -1300, r: 620, kind: 'gas', atmo: 0xf8d8a0, spin: 0.018, tilt: 0.22, seed: 11, ring: { inner: 790, outer: 1220 } },
      { name: 'VELLARA PRIME', x: 3040, y: 13200, z: -760, r: 330, kind: 'inhabited', atmo: 0x8fd0ff, spin: 0.035, tilt: 0.4, seed: 22, port: { race: 0, type: 0, yard: [0, 1] } },
      { name: 'VELLARA B', x: 5900, y: 14600, z: -520, r: 72, kind: 'rock', atmo: -1, spin: 0.01, tilt: 0.1, seed: 33 },
      { name: 'KORREX IV', x: 14000, y: 2480, z: -1050, r: 430, kind: 'industrial', atmo: 0xffa060, spin: 0.012, tilt: 0.3, seed: 44, port: { race: 3, type: 4, yard: [] } },
    ],
    stations: [
      { name: 'KESTREL HAVEN', type: 0, race: 0, x: 5200, y: 8000, yard: [] },
      { name: 'TRADINGPOST ALPHA', type: 0, race: 1, x: 8400, y: 3400, yard: [1] },
      { name: 'OUTPOST KORREX', type: 1, race: 0, x: 13800, y: 5500, yard: [] },
      { name: 'RESEARCH STATION HELIX', type: 2, race: 5, x: 5200, y: 11400, yard: [] },
      { name: 'SHIPYARD DELTA', type: 3, race: 3, x: 8600, y: 14800, yard: [3, 0, 7] },
      { name: 'BLOOMROOT DEPOT', type: 6, race: 4, x: 13200, y: 7520, yard: [4] },
      { name: 'HEX EXCHANGE', type: 4, race: 2, x: 15120, y: 15280, yard: [2, 6] },
      { name: 'GLASSWAKE ARCHIVE', type: 5, race: 5, x: 1200, y: 9400, yard: [5, 8] },
      { name: 'SUNBREAKER DEN', type: 7, race: 0, x: 3280, y: 3520, yard: [] },
    ],
    regions: [
      { x: 3520, y: 4000, r: 1800, pal: 3 }, // Veil of Ash (hides the den)
      { x: 13680, y: 13680, r: 1600, pal: 1 },
      { x: 10800, y: 4200, r: 1050, pal: 2 },
    ],
    fields: [
      { x: 3280, y: 3520, r: 1250, count: 112, big: 0.2 }, // around the den
    ],
    belt: { planet: 0, radius: 1030, spread: 150, count: 520 },
    gate: { x: 8400, y: 12600, yaw: 2.05, links: [1, 2, 3, 4] },
    traffic: [0, 0, 1, 3, 4, 5, 2],
    pirates: [0, 2, 3, 4, 6, 7],
  },
  {
    id: 1, name: 'EMBER REACH', blurb: 'OSSAR FORGES AND MORVAK SALVAGE YARDS.', threat: 1, unlockBeat: 3, key: 'codes', seed: 7101,
    sun: { travel: [-0.62, -0.25, -0.55], disc: 0xffd6a0, corona: 0xff6a2a, light: 0.8 },
    sky: { seed: 5101, hues: [[0x2a1010, 0x6a2214, 0xc0582a], [0x24140c, 0x5a3016, 0xa8642a], [0x1c0c10, 0x4a1a22, 0x8a3a3a], [0x201410, 0x4a2a18, 0x8a5428]] },
    planets: [
      { name: 'CINDERFALL', x: 13200, y: 13400, z: -900, r: 380, kind: 'lava', atmo: 0xff7040, spin: 0.014, tilt: 0.3, seed: 109 },
      { name: 'SAHRN EXPANSE', x: 3600, y: 2800, z: -1300, r: 420, kind: 'desert', atmo: 0xf0b070, spin: 0.012, tilt: 0.2, seed: 113, port: { race: 6, type: 0, yard: [6] } },
      { name: 'OLD THUNDER', x: 14400, y: 2000, z: -1700, r: 640, kind: 'gas', atmo: 0xffc080, spin: 0.016, tilt: 0.35, seed: 118, ring: { inner: 820, outer: 1100 } },
    ],
    stations: [
      { name: 'FORGEYARD OMEGA', type: 3, race: 3, x: 13200, y: 6000, yard: [3, 6] },
      { name: 'WAYSTATION EMBER', type: 0, race: 6, x: 3600, y: 11600, yard: [] },
      { name: 'SLAGWORKS', type: 4, race: 3, x: 9200, y: 15000, yard: [] },
    ],
    regions: [{ x: 3200, y: 3600, r: 1900, pal: 2 }], // Emberfog
    fields: [{ x: 11600, y: 9800, r: 1550, count: 192, big: 0.15 }], // Ember Drift
    gate: { x: 11000, y: 4600, yaw: 2.2, links: [0] },
    traffic: [3, 3, 6, 6, 2, 0],
    pirates: [3, 6],
  },
  {
    id: 2, name: 'AZURE SPUR', blurb: 'KAELOS, NADIR AND DREYNE OCEAN WORLDS.', threat: 2, unlockBeat: 6, key: 'clearance', seed: 7201,
    sun: { travel: [0.35, 0.6, -0.72], disc: 0xf0f8ff, corona: 0x8ab8ff, light: 1.2 },
    sky: { seed: 5201, hues: [[0x08183a, 0x163a7a, 0x3a72c8], [0x0a2030, 0x14506a, 0x2a90b0], [0x101438, 0x26306e, 0x5060b0], [0x0c1a2a, 0x1e4060, 0x4a80a8]] },
    planets: [
      { name: 'THALASSA', x: 12800, y: 13200, z: -1000, r: 420, kind: 'ocean', atmo: 0x8fd0ff, spin: 0.03, tilt: 0.3, seed: 105, port: { race: 5, type: 2, yard: [] } },
      { name: 'LUMEN SHARD', x: 14000, y: 2800, z: -900, r: 260, kind: 'crystal', atmo: 0xb8a0ff, spin: 0.04, tilt: 0.7, seed: 115 },
      { name: 'NEW HALCYON', x: 3000, y: 3000, z: -1200, r: 450, kind: 'inhabited', atmo: 0x9ad8ff, spin: 0.03, tilt: 0.25, seed: 119, port: { race: 1, type: 0, yard: [1, 7] } },
    ],
    stations: [
      { name: 'OBSERVATORY CETI', type: 2, race: 5, x: 8600, y: 14200, yard: [] },
      { name: 'FREEPORT NADIR', type: 0, race: 1, x: 14000, y: 8400, yard: [1, 7] },
      { name: 'BLUEWATCH ARRAY', type: 5, race: 7, x: 2400, y: 6800, yard: [] },
    ],
    regions: [{ x: 5000, y: 9800, r: 2000, pal: 4 }], // The Cyan Reach
    fields: [{ x: 11200, y: 3600, r: 1750, count: 224, big: 0.12 }], // Outer Scatter
    gate: { x: 6000, y: 14600, yaw: 2.64, links: [0] },
    traffic: [5, 5, 1, 1, 7, 7, 0],
    pirates: [7, 2],
  },
  {
    id: 3, name: 'CINDER VEIL', blurb: 'THYREN BASTION, IXARA MINES. PIRATE LANES.', threat: 3, unlockBeat: 9, seed: 7301,
    sun: { travel: [0.2, -0.75, -0.5], disc: 0xffb090, corona: 0xc0402a, light: 0.58 },
    sky: { seed: 5301, hues: [[0x200c18, 0x501a34, 0x8a2a50], [0x180c1c, 0x3a1a40, 0x6a2a6a], [0x1c1010, 0x401c1c, 0x7a3030], [0x120e1c, 0x2a2040, 0x4a3a6a]] },
    planets: [
      { name: 'HOARFROST', x: 13200, y: 3600, z: -1100, r: 380, kind: 'ice', atmo: 0xc8f0ff, spin: 0.02, tilt: 0.6, seed: 107 },
      { name: 'MIREBLOOM', x: 2600, y: 13400, z: -1000, r: 420, kind: 'toxic', atmo: 0xb8e060, spin: 0.022, tilt: 0.4, seed: 112 },
      { name: 'REDOUBT', x: 13800, y: 13800, z: -1500, r: 330, kind: 'desert', atmo: 0xe0a070, spin: 0.015, tilt: 0.3, seed: 114, port: { race: 4, type: 1, yard: [4] } },
    ],
    stations: [
      { name: 'BASTION KRYLL', type: 1, race: 4, x: 13600, y: 9600, yard: [4] },
      { name: 'DEEPHOLD', type: 6, race: 8, x: 4000, y: 3600, yard: [8] },
    ],
    regions: [{ x: 12600, y: 13200, r: 1750, pal: 5 }], // Rosewake
    fields: [{ x: 4800, y: 8000, r: 1625, count: 176, big: 0.18 }], // Graxis Trailing Rocks
    gate: { x: 14200, y: 6800, yaw: 2.6, links: [0] },
    traffic: [4, 4, 8, 8, 6],
    pirates: [4, 6, 2],
  },
  {
    id: 4, name: 'THE MAW', blurb: 'A BLACK HOLE. VEX GARRISON. NO LAW AT ALL.', threat: 4, unlockBeat: 11, key: 'chart', seed: 7401,
    sun: { travel: [-0.1, 0.55, -0.82], disc: 0x101018, corona: 0xfff0d0, light: 0.5, blackHole: true },
    sky: { seed: 5401, hues: [[0x08080e, 0x181820, 0x30303c], [0x0c0a10, 0x201a24, 0x403440], [0x0a0c10, 0x1a2028, 0x343c48], [0x100c0c, 0x281e1c, 0x483634]] },
    planets: [
      { name: 'VERIDIA SUMP', x: 13600, y: 14000, z: -1000, r: 380, kind: 'toxic', atmo: 0xa0d050, spin: 0.02, tilt: 0.3, seed: 111 },
      { name: "TITAN'S MAW", x: 14400, y: 2000, z: -1500, r: 600, kind: 'gas', atmo: 0xc0d0e0, spin: 0.014, tilt: 0.2, seed: 117 },
      { name: 'ASHPORT', x: 3000, y: 3000, z: -1200, r: 340, kind: 'industrial', atmo: 0xff9050, spin: 0.02, tilt: 0.25, seed: 120, port: { race: 6, type: 0, yard: [6, 2] } },
    ],
    stations: [
      { name: 'GARRISON THORN', type: 1, race: 2, x: 13200, y: 7600, yard: [2, 8] },
      { name: 'EVENT HORIZON WATCH', type: 5, race: 8, x: 5600, y: 13200, yard: [] },
    ],
    regions: [],
    fields: [
      { x: 10400, y: 13600, r: 1625, count: 208, big: 0.2 }, // Cinder Belt
      { x: 2800, y: 6800, r: 1750, count: 240, big: 0.2 }, // Maw Scatter
    ],
    gate: { x: 12400, y: 5200, yaw: 2.74, links: [0] },
    traffic: [2, 2, 8, 8, 7],
    pirates: [2, 0, 6, 7, 4, 3],
  },
];

/**
 * A station's look comes from its TYPE, as in the original (Resources/Stations/"Station_" +
 * type), dressed in its owner's colors: trading post, military outpost, research station,
 * shipyard, refinery, sensor array, mining platform, pirate den. All eight are this game's own
 * Blender models (tools/models/stations/), voxelized; the den is never tinted (models.ts).
 */
export const STATION_MODEL: (string | null)[] = ['station_trading', 'station_military', 'station_research', 'station_shipyard', 'station_refinery', 'station_sensor', 'station_mining', 'station_den'];

/** Loose rocks over a whole sector at the first scale. */
const STRAYS = 220;

/**
 * Spread a sector's layout (as written above, at the first scale) by `k`: positions, the gate, and the
 * nebulae's and rock fields' extents. A field keeps its density (rocks per area), so it covers k times
 * the span with k squared the rocks and still reads as a field up close; the loose rocks scattered over
 * the whole sector likewise. Sizes (planets, rings, the belt round a planet) do not change. Run once,
 * here, before the planets are grown and the stations stood off them.
 */
export function spreadSector(sec: SectorDef, k = SPREAD): void {
  const at = (q: { x: number; y: number }) => { q.x = Math.round(q.x * k); q.y = Math.round(q.y * k); };
  for (const pl of sec.planets) at(pl);
  for (const st of sec.stations) at(st);
  for (const r of sec.regions) { at(r); r.r = Math.round(r.r * k); }
  for (const f of sec.fields) { at(f); f.r = Math.round(f.r * k); f.count = Math.round(f.count * k * k); }
  at(sec.gate);
  sec.strays = Math.round((sec.strays ?? STRAYS) * k * k);
}
for (const sec of SECTORS) spreadSector(sec);

/** A sector index's layout scale: SPREAD for a real sector, 1 for a planet's surface (its own box, never spread). */
export function layoutScale(i: number): number {
  return i >= 0 && i < SECTORS.length ? SPREAD : 1;
}

// Planets are worlds, not props. Each body is drawn several times the size it was first
// laid out at (gas giants, already the biggest, a little less), with its rings and any
// asteroid belt around it, and sunk so its top still lies well under the flight plane.
// The black hole keeps its own size: it is drawn as the sector's sun.
for (const sec of SECTORS) {
  sec.planets.forEach((pl, i) => {
    if (pl.kind === 'blackhole') return;
    const k = pl.r >= 600 ? 2.6 : 3.5;
    pl.r = Math.round(pl.r * k);
    if (pl.ring) {
      pl.ring.inner = Math.round(pl.ring.inner * k);
      pl.ring.outer = Math.round(pl.ring.outer * k);
    }
    pl.z = -Math.round(pl.r * 1.18 + 420);
    if (sec.belt && sec.belt.planet === i) {
      sec.belt.radius = Math.round(sec.belt.radius * k);
      sec.belt.spread = Math.round(sec.belt.spread * k * 0.6);
    }
  });
}

/** Roughly how far a station of each type reaches from its centre (world units, at the scale it is drawn). */
const STATION_REACH = [580, 640, 610, 600, 420, 610, 420, 150];

// Stations are huge next to the planets seen far below them: one that keeps a planet company
// stands off to its side, so the planet (and its landing zone, if it has a port) stays clear.
for (const sec of SECTORS)
  for (const st of sec.stations)
    for (const pl of sec.planets) {
      const dx = st.x - pl.x, dy = st.y - pl.y, d = Math.hypot(dx, dy) || 1;
      const min = STATION_REACH[st.type] + pl.r * 0.4;
      if (d < min) {
        st.x = Math.round(pl.x + (dx / d) * min);
        st.y = Math.round(pl.y + (dy / d) * min);
      }
    }

/** World units per nebula texel: spread with the layout, so the baked gas is the same picture (and the same texture), larger. */
export const NEB_RES = 8 * SPREAD;
/** Asteroids are drawn and collide at this multiple of their model size (big ships, big rocks). */
export const ROCK_SCALE = 1.5;
export const NEB_W = Math.round(SECTOR / NEB_RES);

export class Sector {
  readonly def: SectorDef;
  readonly stations: StationDef[];
  readonly planets: PlanetDef[];
  readonly regions: NebulaRegion[];
  /** Index of the pirate den in `stations` (-1 if none). */
  readonly denIndex: number;

  /** Nebula density 0..255 and palette index per texel. */
  readonly nebDensity = new Uint8Array(NEB_W * NEB_W);
  readonly nebPal = new Uint8Array(NEB_W * NEB_W);
  readonly rocks: RockSpawn[] = [];

  constructor(def: SectorDef) {
    this.def = def;
    this.stations = def.stations;
    this.planets = def.planets;
    this.regions = def.regions;
    this.denIndex = def.stations.findIndex((s) => s.type === 7);
    this.bakeNebulae();
    this.placeRocks();
  }

  get name(): string {
    return this.def.name;
  }

  private bakeNebulae(): void {
    const seed = this.def.seed;
    const warp = new Noise2D(seed + 1);
    const body = new Noise2D(seed + 2);
    const fil = new Noise2D(seed + 3);
    for (const reg of this.regions) {
      const t0 = Math.max(0, Math.floor((reg.x - reg.r) / NEB_RES)), t1 = Math.min(NEB_W - 1, Math.ceil((reg.x + reg.r) / NEB_RES));
      const s0 = Math.max(0, Math.floor((reg.y - reg.r) / NEB_RES)), s1 = Math.min(NEB_W - 1, Math.ceil((reg.y + reg.r) / NEB_RES));
      for (let v = s0; v <= s1; v++)
        for (let u = t0; u <= t1; u++) {
          const x = (u + 0.5) * NEB_RES, y = (v + 0.5) * NEB_RES;
          // (The noise is read at the layout's first scale, so a spread cloud keeps its shape.)
          const x0 = x / SPREAD, y0 = y / SPREAD;
          const wx = x0 + 230 * warp.fbm(x0 * 0.0013, y0 * 0.0013, 3);
          const wy = y0 + 230 * warp.fbm(x0 * 0.0013 + 9.1, y0 * 0.0013 - 3.7, 3);
          const d = Math.hypot(wx * SPREAD - reg.x, wy * SPREAD - reg.y) / reg.r;
          const fall = 1 - smoothstep(0.3, 1, d);
          if (fall <= 0) continue;
          const b = body.fbm(wx * 0.0025, wy * 0.0025, 4) * 0.5 + 0.5;
          const f = fil.ridged(wx * 0.0034, wy * 0.0034, 4);
          const dens = Math.max(0, Math.min(1, (b * 0.75 + f * f * 0.8) * fall * 1.35 - 0.35));
          const idx = v * NEB_W + u;
          const val = Math.round(dens * 255);
          if (val > this.nebDensity[idx]) {
            this.nebDensity[idx] = val;
            this.nebPal[idx] = reg.pal;
          }
        }
    }
  }

  private placeRocks(): void {
    const def = this.def;
    const rnd = mulberry32(def.seed + 7);
    const gate = def.gate;
    const clear = (x: number, y: number) =>
      x > 200 && y > 200 && x < SECTOR - 200 && y < SECTOR - 200 &&
      Math.hypot(x - gate.x, y - gate.y) > 1200 &&
      this.stations.every((s, i) => Math.hypot(x - s.x, y - s.y) > (i === this.denIndex ? 200 : STATION_REACH[s.type] + 420));
    const add = (x: number, y: number, size: number) => {
      if (!clear(x, y)) return;
      for (const r of this.rocks) if (Math.hypot(r.x - x, r.y - y) < (26 + size * 14 + r.size * 14) * ROCK_SCALE) return;
      this.rocks.push({ x, y, size });
    };
    const sizeRoll = (big: number) => {
      const r = rnd();
      return r < big ? 2 : r < big + 0.35 ? 1 : 0;
    };
    if (def.belt) {
      const p = this.planets[def.belt.planet];
      for (let i = 0; i < def.belt.count; i++) {
        const a = rnd() * Math.PI * 2;
        const rad = def.belt.radius + (rnd() + rnd() - 1) * def.belt.spread;
        const clump = 0.5 + 0.5 * Math.sin(a * 5 + 1.3);
        if (rnd() > 0.25 + clump * 0.6) continue;
        add(p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad, sizeRoll(0.14));
      }
    }
    for (const f of def.fields)
      for (let i = 0; i < f.count; i++) {
        const a = rnd() * Math.PI * 2, rad = Math.sqrt(rnd()) * f.r;
        add(f.x + Math.cos(a) * rad, f.y + Math.sin(a) * rad, sizeRoll(f.big));
      }
    // Strays.
    for (let i = 0; i < (def.strays ?? STRAYS); i++) add(300 + rnd() * (SECTOR - 600), 300 + rnd() * (SECTOR - 600), sizeRoll(0.1));
  }

  /** Nebula density (0..255) under a world position. */
  nebulaAt(x: number, y: number): number {
    const u = Math.floor(x / NEB_RES), v = Math.floor(y / NEB_RES);
    if (u < 0 || v < 0 || u >= NEB_W || v >= NEB_W) return 0;
    return this.nebDensity[v * NEB_W + u];
  }
}
