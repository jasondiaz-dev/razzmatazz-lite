import { FIXED, TIER_DMG, upgradeStats, type Upgrades } from './outfit';
import { CLASSES, modelId } from './races';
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

export function rating(l: Loadout): number {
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
  return Math.max(1, Math.round(hullPoints + shield / 18 + guns + agility + 3 * hull.missiles));
}
