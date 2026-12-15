/**
 * The nine races of Razzmatazz and their five sub-factions (ported from the
 * original RaceRegistry), plus the ten hull classes and their handling, scaled
 * for this game. Ship models for every race x class pair are voxelized from
 * the original 3D art (see tools/voxelize.mjs).
 */

export const R_HELIOS = 0, R_NADIR = 1, R_VEX = 2, R_OSSAR = 3, R_THYREN = 4, R_KAELOS = 5, R_MORVAK = 6, R_DREYNE = 7, R_IXARA = 8;

export type FactionType = 'military' | 'civilian' | 'pirate' | 'religious' | 'rebel' | 'megacorp';

export interface RaceDef {
  key: string;
  name: string;
  tagline: string;
  /** Accent color (0xRRGGBB) for HUD, minimap and comms. */
  color: number;
  factions: { name: string; type: FactionType }[];
}

export const RACES: RaceDef[] = [
  {
    key: 'helios', name: 'HELIOS', color: 0xf2c14e,
    tagline: 'A solar empire built on conquest, faith, and the light of a dying star.',
    factions: [
      { name: 'Hegemony Guard', type: 'military' }, { name: 'Solaris Order', type: 'religious' },
      { name: 'Brightline Combine', type: 'megacorp' }, { name: 'Sunbreaker Corsairs', type: 'pirate' },
      { name: 'Outer Settlers', type: 'civilian' },
    ],
  },
  {
    key: 'nadir', name: 'NADIR', color: 0xb8b4cc,
    tagline: 'Void pragmatists; survivalists born in the deep dark between stars.',
    factions: [
      { name: 'Void Compact', type: 'military' }, { name: 'Eclipse Syndicate', type: 'megacorp' },
      { name: 'Pale Assembly', type: 'civilian' }, { name: 'Undertow', type: 'rebel' },
      { name: 'Null Church', type: 'religious' },
    ],
  },
  {
    key: 'vex', name: 'VEX', color: 0xff5f6e,
    tagline: 'Fast, aggressive, asymmetric: born for the intercept and the ambush.',
    factions: [
      { name: 'Swarm Fleet', type: 'military' }, { name: 'Hex Brokers', type: 'megacorp' },
      { name: 'Rogue Clutch', type: 'pirate' }, { name: 'Brood Faithful', type: 'religious' },
      { name: 'Free Hive', type: 'rebel' },
    ],
  },
  {
    key: 'ossar', name: 'OSSAR', color: 0x4ad8e0,
    tagline: 'Heavy-industry engineers who build worlds from the inside out, then arm them.',
    factions: [
      { name: 'Iron Compact', type: 'military' }, { name: 'Deep Forge Cartel', type: 'megacorp' },
      { name: 'Bedrock Assembly', type: 'civilian' }, { name: 'Rust Raiders', type: 'pirate' },
      { name: 'Stone Prophets', type: 'religious' },
    ],
  },
  {
    key: 'thyren', name: 'THYREN', color: 0xa880f0,
    tagline: 'Ancient biomechanical explorers; the ship is not their vessel, it is their body.',
    factions: [
      { name: 'Root Council', type: 'military' }, { name: 'Tendril Markets', type: 'megacorp' },
      { name: 'Blight Sect', type: 'religious' }, { name: 'Wild Offshoots', type: 'pirate' },
      { name: 'Wayfarers', type: 'civilian' },
    ],
  },
  {
    key: 'kaelos', name: 'KAELOS', color: 0x8ab4ff,
    tagline: 'Crystalline archivists. They remember everything. They forgive nothing.',
    factions: [
      { name: 'Resonance Authority', type: 'military' }, { name: 'Facet Consortium', type: 'megacorp' },
      { name: 'Shard Seekers', type: 'civilian' }, { name: 'Fracture Cell', type: 'rebel' },
      { name: 'Deep Cantors', type: 'religious' },
    ],
  },
  {
    key: 'morvak', name: 'MORVAK', color: 0xe0743a,
    tagline: "Scavengers and recyclers who build empires from the wreckage of everyone else's.",
    factions: [
      { name: 'Bonepile Navy', type: 'military' }, { name: 'Wreck Barons', type: 'megacorp' },
      { name: 'Freebooters', type: 'pirate' }, { name: 'Gutterborn', type: 'civilian' },
      { name: 'The Mended', type: 'religious' },
    ],
  },
  {
    key: 'dreyne', name: 'DREYNE', color: 0xf0e2c0,
    tagline: "Elegant aristocrats running the galaxy's oldest banking cartels from gilded hulls.",
    factions: [
      { name: 'Dreyne Admiralty', type: 'military' }, { name: 'House Consortium', type: 'megacorp' },
      { name: 'Open Charter', type: 'civilian' }, { name: 'Velvet Syndicate', type: 'pirate' },
      { name: 'The Refined', type: 'religious' },
    ],
  },
  {
    key: 'ixara', name: 'IXARA', color: 0x9ae8d8,
    tagline: 'Hive-mind collective. Individual identity is a malfunction to be corrected.',
    factions: [
      { name: 'Coherence', type: 'military' }, { name: 'Drift Fragment', type: 'rebel' },
      { name: 'Signal Choir', type: 'religious' }, { name: 'Transit Node', type: 'civilian' },
      { name: 'Deep Locus', type: 'megacorp' },
    ],
  },
];

/** Name of a race's faction of the given type (falls back to the first faction). */
export function factionName(race: number, type: FactionType): string {
  const r = RACES[race];
  return (r.factions.find((f) => f.type === type) ?? r.factions[0]).name;
}

// --------------------------------------------------------------------------------------------
// Hull classes
// --------------------------------------------------------------------------------------------

/** Hulls at least this long are capital ships (destroyer and up): solid to smaller craft, shove rocks aside. */
export const CAPITAL_LEN = 120;
export const C_FIGHTER = 0, C_SHUTTLE = 1, C_TRANSPORT = 2, C_FREIGHTER = 3, C_FRIGATE = 4, C_DESTROYER = 5, C_CRUISER = 6, C_BATTLECRUISER = 7, C_CARRIER = 8, C_DREADNOUGHT = 9;
/**
 * What a new game's pilot starts with, by her starting hull's class (the opening lets her start in any): Corwin's
 * modest sum in a light hull, less in a freighter, and next to nothing in a warship (her running costs are hers).
 */
export const STARTER_CREDITS = [1500, 1500, 1500, 1000, 600, 400, 250, 150, 150, 100];
export function starterCredits(cls: number): number { return STARTER_CREDITS[cls] ?? 1500; }

export interface ClassDef {
  key: string;
  name: string;
  /** Hull length in world units (the voxel model is scaled to it). */
  length: number;
  /** Thrust (u/s^2), linear drag (1/s), lateral damping, peak turn (rad/s), turn response, max bank (rad). */
  accel: number;
  drag: number;
  latDrag: number;
  turn: number;
  turnResp: number;
  bankMax: number;
  hull: number;
  shield: number;
  /** Fixed forward guns (light hulls), damage per bolt, cooldown, missile launchers. Warships
   * from the frigate up fight with turret batteries instead (weapons.ts). */
  guns: number;
  gunDmg: number;
  gunCd: number;
  missiles: number;
  cargo: number;
  price: number;
  /** Credits a point of hull costs to repair at a military outpost (half again elsewhere); a capital's hull adds to her bounty at the same worth. */
  repair: number;
}

// Sizes follow the original game's hull ladder (its ModelScale runs 0.5 to 24, a 48x span):
// a 20-unit fighter up to a 960-unit dreadnought. Handling follows its weight curve: light hulls are nimble, and
// capitals turn only a few degrees a second.
// Cruise speeds (accel / drag): fighter 135, shuttle 115, transport 92, freighter 65,
// frigate 90, destroyer 58, cruiser 57, battlecruiser 56, carrier 55, dreadnought 54.
// The ships bigger than a destroyer reach nearly her speed but take longer to get there (1 / drag is the time to 63% of it:
// destroyer 2.9 s, cruiser 3.6, battlecruiser 4.2, carrier 5, dreadnought 5.9). With their old handling (cruise 42 to 55, the
// cruiser 13.75 accel) they could not cover Mara's escort from the interceptors: a stock cruiser saved her 0 times in 4 on HARD,
// 7 in 12 at these figures. Acceleration decided it, not turning: turning as fast as a destroyer, 2 in 8; accelerating like
// one, 6 in 8; accelerating slower than before (11.4, 1 / drag 5 s), 2 in 6. (2026-12-15)
export const CLASSES: ClassDef[] = [
  { key: 'fighter', name: 'FIGHTER', length: 20, accel: 175, drag: 1.3, latDrag: 3.8, turn: 3.1, turnResp: 9, bankMax: 0.85, hull: 225, shield: 125, guns: 2, gunDmg: 6, gunCd: 0.17, missiles: 1, cargo: 4, price: 1400, repair: 0.2 },
  { key: 'shuttle', name: 'SHUTTLE', length: 22, accel: 135, drag: 1.17, latDrag: 3.4, turn: 2.5, turnResp: 8, bankMax: 0.7, hull: 300, shield: 150, guns: 2, gunDmg: 5, gunCd: 0.22, missiles: 0, cargo: 12, price: 1200, repair: 0.2 },
  { key: 'transport', name: 'TRANSPORT', length: 32, accel: 90, drag: 0.98, latDrag: 3.0, turn: 1.6, turnResp: 6, bankMax: 0.55, hull: 380, shield: 160, guns: 2, gunDmg: 6, gunCd: 0.24, missiles: 0, cargo: 30, price: 2600, repair: 0.25 },
  { key: 'freighter', name: 'FREIGHTER', length: 56, accel: 40, drag: 0.62, latDrag: 2.2, turn: 0.75, turnResp: 3, bankMax: 0.35, hull: 800, shield: 240, guns: 2, gunDmg: 7, gunCd: 0.28, missiles: 0, cargo: 70, price: 4600, repair: 0.25 },
  { key: 'frigate', name: 'FRIGATE', length: 90, accel: 72, drag: 0.8, latDrag: 2.6, turn: 1.0, turnResp: 4, bankMax: 0.42, hull: 900, shield: 480, guns: 0, gunDmg: 0, gunCd: 1, missiles: 0, cargo: 16, price: 7000, repair: 0.33 },
  { key: 'destroyer', name: 'DESTROYER', length: 150, accel: 20.3, drag: 0.35, latDrag: 1.2, turn: 0.5, turnResp: 2.5, bankMax: 0.3, hull: 2240, shield: 1120, guns: 0, gunDmg: 0, gunCd: 1, missiles: 0, cargo: 20, price: 14000, repair: 0.25 },
  { key: 'cruiser', name: 'CRUISER', length: 250, accel: 16, drag: 0.28, latDrag: 0.9, turn: 0.47, turnResp: 1.8, bankMax: 0.22, hull: 3300, shield: 1560, guns: 0, gunDmg: 0, gunCd: 1, missiles: 0, cargo: 30, price: 26000, repair: 0.33 },
  { key: 'battlecruiser', name: 'BATTLECRUISER', length: 400, accel: 13.4, drag: 0.24, latDrag: 0.8, turn: 0.4, turnResp: 1.5, bankMax: 0.16, hull: 6000, shield: 2700, guns: 0, gunDmg: 0, gunCd: 1, missiles: 0, cargo: 36, price: 42000, repair: 0.33 },
  { key: 'carrier', name: 'CARRIER', length: 640, accel: 11, drag: 0.2, latDrag: 0.7, turn: 0.33, turnResp: 1.2, bankMax: 0.12, hull: 8400, shield: 3600, guns: 0, gunDmg: 0, gunCd: 1, missiles: 0, cargo: 50, price: 60000, repair: 0.33 },
  { key: 'dreadnought', name: 'DREADNOUGHT', length: 960, accel: 9.2, drag: 0.17, latDrag: 0.6, turn: 0.28, turnResp: 1, bankMax: 0.08, hull: 12600, shield: 5400, guns: 0, gunDmg: 0, gunCd: 1, missiles: 0, cargo: 40, price: 85000, repair: 0.33 },
];

/** Cruise speed (u/s) a hull settles at under full thrust. */
export function topSpeed(c: ClassDef): number {
  return c.accel / c.drag;
}

export function modelId(race: number, cls: number): string {
  return `${RACES[race].key}_${CLASSES[cls].key}`;
}
