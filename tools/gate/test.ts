import { deepEqual, ok } from 'node:assert/strict';
import { fight, type Fight, type Finale } from '../balance/fight';
import { D_NORMAL } from '../../src/game/difficulty';
import { MAX_TIER, UPGRADE_NAMES } from '../../src/game/outfit';
import { C_DESTROYER, C_FIGHTER, C_FRIGATE, C_SHUTTLE, C_TRANSPORT, CLASSES } from '../../src/game/races';
import { loadoutOf, rating, type Loadout } from '../../src/game/rating';
import { scenarioByKey, upgrade, type Scenario, type Staged } from '../../src/game/scenarios';
import type { Ship, World } from '../../src/game/world';

let failures = 0;
function check(name: string, test: () => void): void {
  try { test(); console.log(`  ok  ${name}`); }
  catch (error) { failures++; console.error(`FAIL: ${name}`, error); }
}

function scenario(cls: number, key: string, limit: number): Scenario {
  return { key, name: key, a: [{ cls, pilot: true }], b: [], limit };
}

function stock(cls: number): Loadout {
  let loadout!: Loadout;
  fight(scenario(cls, 'stock', 0), 1, { fit: (s) => { loadout = loadoutOf(s, false); } });
  return loadout;
}

// Legacy sim.ts results for seeds 1 and 2 at NORMAL, rounded to six decimals.
function fightStats(f: Fight): (number | string)[] {
  return [f.winner, ...[f.len, f.survivors, f.hullLeft, f.shieldLeft, ...f.shots, ...f.hits, ...f.dmgS, ...f.dmgH, f.down]
    .map((n) => Number(n.toFixed(6)))];
}

check('harness_same', () => {
  const legacy = {
    'player-duel': [
      ['A', 19.816667, 1, 0.361422, 0.364, 121, 24, 76, 14, 135.5, 125, 143.68, 225, 14.166667],
      ['B', 20.816667, 1, 0.438095, 0, 89, 31, 80, 21, 126.5, 125, 225, 126.4286, 13.583333],
    ],
    'fighter-duel': [
      ['A', 25.75, 1, 0.010444, 0, 35, 33, 27, 26, 217.75, 218.75, 222.65, 225, 22.083333],
      ['B', 36.95, 1, 0.190222, 0.19, 41, 43, 29, 35, 301.75, 278, 225, 182.2, 33.1],
    ],
    'player-frigate': [
      ['B', 173.283333, 1, 0.95968, 0.527637, 672, 148, 668, 118, 694.866, 1433.123732, 225, 36.288286, 137.333333],
      ['B', 188.933333, 1, 0.937609, 0.405172, 655, 176, 645, 135, 802.0676, 1328.154158, 225, 56.151496, 167.983333],
    ],
  };
  for (const [key, expected] of Object.entries(legacy)) {
    const sc = scenarioByKey(key)!;
    deepEqual([1, 2].map((seed) => fightStats(fight(sc, seed))), expected, key);
  }
});

check('rating_monotonic', () => {
  for (let cls = 0; cls < CLASSES.length; cls++) {
    const live = stock(cls), base = rating(live), name = CLASSES[cls].name;
    ok(Number.isInteger(base) && base >= 1, name);
    for (const [i, system] of UPGRADE_NAMES.entries()) {
      const upgrades: Loadout['upgrades'] = [...live.upgrades];
      upgrades[i]++;
      const improved = rating({ ...live, upgrades });
      ok(i === 0 ? improved > base : improved >= base, `${name}: ${system}`);
    }
    for (const [i, gun] of live.guns.entries()) {
      ok(gun.tier < MAX_TIER, `${name}: stock gun ${i + 1} can be upgraded`);
      const guns = [...live.guns];
      guns[i] = { ...gun, tier: gun.tier + 1 };
      ok(rating({ ...live, guns }) > base, `${name}: gun ${i + 1}`);
    }
  }
});

check('rating_skimmer', () => {
  const live = stock(C_FIGHTER);
  ok(rating({ ...live, skimmer: true }) > rating(live));
});

function ranks(values: number[]): number[] {
  // Spearman is Pearson on ranks, with tied values sharing their average rank.
  return values.map((v) => {
    const below = values.filter((x) => x < v).length;
    const tied = values.filter((x) => x === v).length;
    return below + (tied + 1) / 2;
  });
}

function spearman(a: number[], b: number[]): number {
  const center = (r: number[]): number[] => r.map((v) => v - (r.length + 1) / 2);
  const x = center(ranks(a)), y = center(ranks(b));
  const covariance = x.reduce((sum, v, i) => sum + v * y[i], 0);
  const norm = (r: number[]): number => Math.hypot(...r);
  return covariance / (norm(x) * norm(y));
}

function storySetup(kind: 'tail' | 'enforcers'): (w: World, st: Staged) => void {
  return (w, st) => {
    const first = w.ships.length;
    ok(w.spawnStoryShips(kind), kind);
    const enemies = w.ships.slice(first);
    deepEqual(enemies.map((s) => s.cls), [C_FIGHTER], kind);
    st.b.push(...enemies);
  };
}

check('rating_rank', () => {
  const seeds = Number(process.env.GATE_SEEDS ?? 12);
  ok(Number.isInteger(seeds) && seeds > 0, 'GATE_SEEDS must be a positive integer');
  const results: { loadout: string; rating: number; tail: number; enforcers: number }[] = [];
  for (const cls of [C_FIGHTER, C_SHUTTLE, C_TRANSPORT, C_FRIGATE, C_DESTROYER]) {
    for (const tier of ['stock', 'shields Mk I', 'upgraded']) {
      let score = 0;
      const fit = (s: Ship): void => {
        if (tier === 'shields Mk I') s.setUpgrades([1, 0, 0, 0]);
        if (tier === 'upgraded') upgrade(s);
        score = rating(loadoutOf(s, false));
      };
      const tail = scenario(cls, 'tail', 300);
      // NORMAL sends two separate Helios fighter waves, then the Helios frigate.
      const enforcers: Finale = {
        ...scenario(cls, 'enforcers', 600), waves: [[C_FIGHTER], [C_FRIGATE]], mustLive: true,
      };
      const wins = (sc: Scenario, kind: 'tail' | 'enforcers'): number => {
        let n = 0;
        for (let seed = 1; seed <= seeds; seed++) {
          if (fight(sc, seed, { diff: D_NORMAL, fit, setup: storySetup(kind) }).winner === 'A') n++;
        }
        return n / seeds;
      };
      const tailWins = wins(tail, 'tail'), enforcerWins = wins(enforcers, 'enforcers');
      const result = { loadout: `${CLASSES[cls].name} ${tier}`, rating: score, tail: tailWins, enforcers: enforcerWins };
      results.push(result);
      console.log(`  ${result.loadout}: ${score}, tail ${tailWins * seeds}/${seeds}, enforcers ${enforcerWins * seeds}/${seeds}`);
    }
  }
  const scores = results.map((r) => r.rating);
  const tail = spearman(scores, results.map((r) => r.tail));
  const enforcers = spearman(scores, results.map((r) => r.enforcers));
  console.log(`  Spearman: tail ${tail.toFixed(4)}, enforcers ${enforcers.toFixed(4)}`);
  ok(tail >= 0.8 && enforcers >= 0.8, 'Spearman must be at least 0.8 in both fights');
});

console.log(failures ? `${failures} FAILED` : 'OK');
if (failures) process.exitCode = 1;
