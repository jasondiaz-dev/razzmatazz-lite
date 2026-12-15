import { FIXED, TIER_DMG, U_TURRETS, upgradeFits, upgradeStats, type Upgrades } from './outfit';
import { CAPITAL_LEN, CLASSES, modelId } from './races';
import { voxelModel } from './shipModels';
import type { StackModel } from '../render/stack';
import { WEAPONS } from './weapons';
import { ROLE_PLAYER, Ship } from './world';

export interface Loadout {
  cls: number;
  upgrades: Upgrades;
  /** Fitted guns; `fixed` marks a light hull's nose gun, which fires with the FIXED table's figures. */
  guns: { weapon: number; tier: number; fixed?: boolean }[];
  skimmer: boolean;
}

/** Copy the fitted equipment so damage and temporary effects don't change the rating. */
export function loadoutOf(s: Ship, skimmer: boolean): Loadout {
  const guns: Loadout['guns'] = [];
  for (const g of s.fixed) if (g && g.weapon >= 0) guns.push({ weapon: g.weapon, tier: g.tier, fixed: true });
  for (const g of s.mounts) if (g && g.weapon >= 0) guns.push({ weapon: g.weapon, tier: g.tier });
  return { cls: s.cls, upgrades: [...s.upgrades], guns, skimmer };
}

const stockCache = new Map<string, Loadout>();

/** The equipment supplied with a new hull from the yard (built once per race and class, on that hull's own model). */
export function stockLoadout(race: number, cls: number, model: StackModel, skimmer: boolean): Loadout {
  const key = `${race}:${cls}`;
  let stock = stockCache.get(key);
  if (!stock) {
    stock = loadoutOf(new Ship(race, cls, ROLE_PLAYER, voxelModel(modelId(race, cls)) ?? model, 0), false);
    stockCache.set(key, stock);
  }
  return { ...stock, upgrades: [...stock.upgrades] as Loadout['upgrades'], guns: stock.guns.map((g) => ({ ...g })), skimmer };
}

/**
 * What a turret level adds to the rating: a constant per Mk (docs/turrets.md). A term proportional to the turrets' damage
 * a second times their hit rate was tried first (AUTO_W over 0.25 to 8) and failed both fitting rules: it rated a stock
 * frigate's cheap MK I above a freighter with MK III that beats it in the tail fight, because the frigate's hull alone is
 * rated 48 and its turrets cannot be told from a light hull's by their damage (a light hull's turrets do a quarter of it).
 * Level 0, and a hull with no room for the ring, add exactly 0.
 */
export const AUTO_RATING: readonly number[] = [0, 10, 30, 50];

/**
 * On a capital ship (destroyer and up) the turrets count for less: the gates that want one are capital fights, where
 * the turrets do a few percent of the damage. At the full term a destroyer with MK III and shields III rated level with
 * a cruiser and lost every trench run and last stand at difficulty 2 (the over-bar audit, 2026-12-14). At 0.3, once
 * shields counted through CAPITAL_CORE below, a destroyer with MK II rated a point under a shields I bar on NORMAL whose
 * trench run it loses 8 times in 12 (MK III likewise under shields II on HARD): halved (2026-12-15).
 */
export const AUTO_CAPITAL_RATING = 0.15;

/**
 * A capital ship's armour (hull and shields) and guns combine as CAPITAL_CORE x 2√(armour × guns) rather than adding (see
 * rating()). The 4/3 keeps the stock destroyer, the lightest capital, at the 144 she rated on the sum: at 2√ alone she fell
 * to 108, under a frigate with MK III turrets (110 to 122) that loses the trench run, the last stand and Mara's escort her
 * bars are set by.
 */
export const CAPITAL_CORE = 4 / 3;

export function rating(l: Loadout, perMk: readonly number[] = AUTO_RATING): number {
  const hull = CLASSES[l.cls];
  const stats = upgradeStats(l.cls, l.upgrades);
  const shield = stats.shield * (l.skimmer ? 1.15 : 1);
  // Damage per second as the outfit screen reckons it (gunLine): a nose gun fires with FIXED's figures, a mount
  // with its turret's. A nose gun counts double: the agile hull that carries it keeps it on target. (This also
  // makes every Mk on every gun worth at least a point.)
  const guns = l.guns.reduce((total, { weapon, tier, fixed }) => {
    const gun = WEAPONS[weapon];
    return total + (fixed
      ? FIXED[weapon].dmg * TIER_DMG[tier] / FIXED[weapon].cd / 2
      : gun.dmg * gun.pellets * TIER_DMG[tier] / gun.cd / 4);
  }, 0);
  // A thick hull can absorb sustained fire. Lighter ships rely more on their regenerating shields.
  const hullPoints = hull.hull ** 2 / (6 * (hull.hull + 15_000));
  // Speed and turn rate work together in a dogfight. Once a ship can keep its guns on target
  // and shake pursuit, further agility adds less.
  const mobility = (stats.turn * stats.speed / 189) ** 7 * stats.boostMax;
  const agility = 75 * mobility / (1 + mobility);
  // (Auto turrets fire by themselves; level 0 adds exactly 0.)
  const level = l.upgrades[U_TURRETS] ?? 0;
  const turrets = upgradeFits(l.cls, U_TURRETS) && level > 0
    ? perMk[Math.min(level, perMk.length - 1)] * (hull.length >= CAPITAL_LEN ? AUTO_CAPITAL_RATING : 1) : 0;
  // On a capital ship the armour (hull and shields) and the guns combine as 2√(armour × guns) rather than adding (times
  // CAPITAL_CORE): it ranks a ship as well armed as it is armoured above one that is mostly armour. Armour only wins the
  // fights its guns can finish, and a capital fight lasts as long as its guns take. On the sum the stock carrier (a
  // carrier's hull, about a destroyer's guns) rated 771, over a battlecruiser with its guns upgraded at 527, and lost the
  // last stand on ACE that the battlecruiser wins (the over-bar audit, 2026-12-15); now 451 against 473. A capital with
  // no guns rates on its turrets alone: it cannot finish a fight. Lighter hulls keep the sum: agility decides theirs.
  const armour = hullPoints + shield / 18;
  const core = hull.length >= CAPITAL_LEN ? CAPITAL_CORE * 2 * Math.sqrt(armour * guns) : armour + guns;
  return Math.max(1, Math.round(core + agility + 3 * hull.missiles + turrets));
}
