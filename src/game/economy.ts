/**
 * Merchants: station markets and mission boards, ported from the original
 * StationMarket / QuestGenerator. Six commodities, seven station archetypes with
 * their own price profiles (buy cheap at the source, sell where it's scarce),
 * stations pay 70% of their asking price, and smuggling contraband into a
 * military outpost costs standing with its race.
 */
import { mulberry32 } from '../core/noise';
import { layoutScale } from '../world/sector';

export const GOODS = ['FUEL', 'MINERALS', 'WEAPONS', 'MEDICINE', 'CONTRABAND', 'TECH PARTS', 'XENO RESIN'];
export const G_FUEL = 0, G_MINERALS = 1, G_WEAPONS = 2, G_MEDICINE = 3, G_CONTRABAND = 4, G_TECH = 5;
/** Resin from the bugs of LUMEN SHARD (bugs.ts): only ever dropped by them, never sold by a market; the labs pay best for it. */
export const G_RESIN = 6;

export const ST_TRADING = 0, ST_MILITARY = 1, ST_RESEARCH = 2, ST_SHIPYARD = 3, ST_REFINERY = 4, ST_SENSOR = 5, ST_MINING = 6, ST_DEN = 7;
export const STATION_TYPE_NAMES = ['TRADING POST', 'MILITARY OUTPOST', 'RESEARCH STATION', 'SHIPYARD', 'REFINERY', 'SENSOR ARRAY', 'MINING PLATFORM', 'PIRATE DEN'];

// Base credits/unit [stationType][good] from the original game (Fuel, Minerals, Weapons, Medicine, Contraband, Tech),
// then this game's own XENO RESIN.
const BASE: number[][] = [
  [4, 10, 20, 14, 35, 16, 15], // trading post
  [8, 12, 12, 18, 2, 14, 10], // military outpost
  [6, 18, 22, 8, 30, 10, 26], // research station
  [5, 8, 18, 12, 28, 8, 12], // shipyard
  [2, 6, 16, 15, 26, 12, 14], // refinery
  [9, 20, 24, 22, 24, 7, 18], // sensor array
  [7, 3, 21, 20, 30, 15, 9], // mining platform
];
/** Credit scale for this game's economy (ship prices run 1.2k-56k). */
export const PRICE_SCALE = 6;
export const SELL_FACTOR = 0.7;

export class Market {
  readonly price: number[] = [];
  readonly stock: number[] = [];
  private readonly target: number[] = [];

  constructor(readonly type: number, seed: number) {
    const rnd = mulberry32(seed);
    const row = BASE[Math.min(type, BASE.length - 1)];
    for (let i = 0; i < GOODS.length; i++) {
      this.price.push(Math.max(2, Math.round(row[i] * PRICE_SCALE * (0.85 + rnd() * 0.3))));
      const cheap = row[i] <= 6;
      // (Nobody makes resin: a market only buys it.)
      const s = (i === G_CONTRABAND && type === ST_MILITARY) || i === G_RESIN ? 0 : Math.round((cheap ? 90 : 30) + rnd() * 60);
      this.stock.push(s);
      this.target.push(s);
    }
  }

  /** What the player pays per unit; friends get a discount (standing -100..100 -> +-20%). */
  buyPrice(good: number, standing: number): number {
    return Math.max(1, Math.round(this.price[good] * (1 - standing / 500)));
  }

  /** What the station pays per unit. */
  sellPrice(good: number, standing: number): number {
    return Math.max(1, Math.round(this.price[good] * SELL_FACTOR * (1 + standing / 500)));
  }

  /**
   * A surface city's own trade: what it makes is cheap and plentiful here; what its sister cities
   * make is not sold here at all, and fetches a good price (city-to-city runs pay).
   */
  specialise(makes: number[], lacks: number[]): void {
    for (const g of makes) {
      this.price[g] = Math.max(2, Math.round(this.price[g] * 0.55));
      this.stock[g] = this.target[g] = 140;
    }
    for (const g of lacks) {
      this.price[g] = Math.round(this.price[g] * 1.45);
      this.stock[g] = this.target[g] = 0;
    }
  }

  /** Stock drifts back toward its usual level over a few minutes. */
  restock(dt: number): void {
    for (let i = 0; i < GOODS.length; i++) {
      const d = this.target[i] - this.stock[i];
      if (Math.abs(d) >= 1 && Math.random() < dt * 0.25) this.stock[i] += Math.sign(d);
    }
  }
}

// --------------------------------------------------------------------------------------------
// Missions
// --------------------------------------------------------------------------------------------

/** Station contracts (deliver, bounty, escort) and side jobs (the rest: see quests.ts). */
export type MissionKind = 'deliver' | 'bounty' | 'escort' | 'salvage' | 'hunt' | 'survey' | 'recover' | 'distress' | 'patrol';

export interface Mission {
  kind: MissionKind;
  title: string;
  /** Sector the giver and target stations are in. */
  sector: number;
  /** Station indices within that sector. */
  giver: number;
  target: number;
  good: number;
  qty: number;
  /** Bounty: pirates to destroy; progress counts them. */
  count: number;
  progress: number;
  reward: number;
  /** Standing gained with the giver's race. */
  standing: number;
  done: boolean;
  failed: boolean;
  /** Race whose standing the job moves (the giver's). */
  race?: number;
  /** A side job (from a barkeep or a distress call) rather than a station contract. */
  side?: boolean;
  /** What the giver said: shown in the journal. */
  brief?: string;
  /** Side jobs: where the job is, in `sector`. */
  x?: number;
  y?: number;
  /** Two-step side jobs: 0 = go and do it, 1 = bring it back to the giver. */
  stage?: number;
  /** Hunt: the captain's name. Salvage: the wreck's. */
  name?: string;
  /** Salvage: which wreck ('sector:index'). */
  key?: string;
  /** Hunt: the quarry's [race, class]. */
  hull?: [number, number];
  /** Survey: the points to scan, and seconds scanned at the current one. Patrol (a city's, over a planet's surface): the markers to overfly. */
  points?: { x: number; y: number; done: boolean }[];
  scan?: number;
  /** Distress: seconds until the call goes quiet. */
  timer?: number;
}

export interface MissionStation {
  name: string;
  x: number;
  y: number;
  type: number;
  barred?: boolean;
}

/** Three offers for a station's mission board. */
export function generateMissions(giver: number, stations: MissionStation[], seed: number, sector: number): Mission[] {
  const rnd = mulberry32(seed);
  const out: Mission[] = [];
  const others = stations.map((_, i) => i).filter((i) => i !== giver && stations[i].type !== ST_DEN && !stations[i].barred);
  if (!others.length) return out;
  const kinds: MissionKind[] = ['deliver', 'bounty', 'escort'];
  const offset = Math.floor(rnd() * 3);
  for (let k = 0; k < 3; k++) {
    const kind = kinds[(k + offset) % 3]; // one of each, in a varying order
    const target = others[Math.floor(rnd() * others.length)];
    // (Paid on the distance as the layout was first drawn: spreading it out does not raise the rates.)
    const dist = Math.hypot(stations[target].x - stations[giver].x, stations[target].y - stations[giver].y) / layoutScale(sector);
    const m: Mission = {
      kind, title: '', sector, giver, target, good: G_TECH, qty: 0, count: 0, progress: 0,
      reward: 0, standing: 6, done: false, failed: false,
    };
    if (kind === 'deliver') {
      m.good = [G_MEDICINE, G_TECH, G_FUEL, G_WEAPONS][Math.floor(rnd() * 4)];
      m.qty = 4 + Math.floor(rnd() * 8);
      m.reward = Math.round((dist * 0.1 + m.qty * 40) / 10) * 10;
      m.title = `DELIVER ${m.qty} ${GOODS[m.good]} TO ${stations[target].name}`;
    } else if (kind === 'bounty') {
      m.count = 2 + Math.floor(rnd() * 4);
      m.reward = m.count * 160;
      m.standing = 8;
      m.target = giver;
      m.title = `BOUNTY: DESTROY ${m.count} PIRATES`;
    } else {
      m.reward = Math.round((dist * 0.16 + 300) / 10) * 10;
      m.standing = 10;
      m.title = `ESCORT FREIGHTER TO ${stations[target].name}`;
    }
    out.push(m);
  }
  return out;
}
