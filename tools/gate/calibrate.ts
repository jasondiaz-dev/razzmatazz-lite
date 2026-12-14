import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { fight, type Fight } from '../balance/fight';
import { DIFFICULTIES, D_NORMAL } from '../../src/game/difficulty';
import { KEYS } from '../../src/game/keys';
import { BEAT } from '../../src/game/story';
import { GATE_BARS, GATE_RUNGS, type GateId } from '../../src/game/gateBars';
import { gunPrice, MAX_TIER, stockAt, upgradeFits, upgradePrice, U_TURRETS, type Fit } from '../../src/game/outfit';
import { C_SHUTTLE, CLASSES, starterCredits } from '../../src/game/races';
import { loadoutOf, rating, type Loadout } from '../../src/game/rating';
import { STORY_SCENARIOS, type StoryScenario } from '../../src/game/scenarios';
import { W_CANNON, W_LASER } from '../../src/game/weapons';
import { SECTORS } from '../../src/world/sector';
import { STARTER_HULLS } from '../../src/ui/opening';

export const GATE_FIGHTS: Record<GateId, string[]> = {
  deacon_price: ['story-tail'],
  archivist: ['story-hauler'],
  hive_descent: ['story-brood'],
  offer: ['story-hunted', 'story-double-cross', 'story-escort'],
  trench_run: ['story-ashgrave'],
  ghost_signal: ['story-last-stand'],
};

const GATES = Object.keys(GATE_FIGHTS) as GateId[];
const THRESHOLD = 0.70;
const START = starterCredits(C_SHUTTLE);

// Reyes and Tallow are alternative routes. Each row uses a possible ally set with the
// fewest frigates at that ship count. World.spawnAllies interprets the story's ALLIES flags.
export const ALLY_FLAGS: readonly (readonly string[])[] = [
  [],
  ['jax:trust'],
  ['tail:fail', 'tallow_paid'],
  ['tail:fail', 'tallow_paid', 'jax:trust'],
  ['tail:ok', 'reyes_honest', 'deacon_paid', 'jax:trust'],
  ['tail:ok', 'reyes_honest', 'deacon_paid', 'jax:trust', 'mara_run:ok'],
];

export function allyCounts(gate: GateId): number[] {
  return gate === 'trench_run' || gate === 'ghost_signal' ? ALLY_FLAGS.map((_, i) => i) : [0];
}

/** Stations whose yards the player cannot dock at until the Navy clearance, which the story grants after the deacon_price gate. */
export const CLEARANCE_STATIONS: readonly string[] = ['GLASSWAKE ARCHIVE'];

/** The hull classes the player can buy at this gate: Origin Reach's yards, minus the clearance-only stations before the archivist gate. */
export function buyableHulls(gate: GateId): Set<number> {
  const early = gate === 'deacon_price';
  const origin = SECTORS[0];
  const stations = origin.stations.filter((s) => !early || !CLEARANCE_STATIONS.includes(s.name));
  return new Set([C_SHUTTLE, ...stations.flatMap((s) => s.yard), ...origin.planets.flatMap((p) => p.port?.yard ?? [])]);
}

export interface Rung {
  cost: number;
  earned: number;
  score: number;
  step: string;
  loadout: Loadout;
}

let hulls: Map<number, Loadout> | undefined;
let shuttleTradeIn: number;

function stockHulls(): Map<number, Loadout> {
  if (hulls) return hulls;
  hulls = new Map();
  for (const cls of [...buyableHulls('archivist')].sort((a, b) => a - b)) {
    fight({ key: 'stock', name: 'Stock', a: [{ cls, pilot: true }], b: [], limit: 0 }, 1, {
      setup: (w) => {
        hulls!.set(cls, loadoutOf(w.host.ship, false));
        if (cls === C_SHUTTLE) shuttleTradeIn = w.host.tradeIn();
      },
    });
  }
  return hulls;
}

export function purchaseLadder(gate: GateId): Rung[] {
  const early = gate === 'deacon_price';
  const stock: Fit[] = early
    ? stockAt(0).filter((g) => g.weapon === W_LASER || g.weapon === W_CANNON)
    : Array.from({ length: 8 }, (_, i) => stockAt(i)).flat();
  const top = (g: Fit): number => stock.reduce((tier, f) => f.weapon === g.weapon ? Math.max(tier, f.tier) : tier, g.tier);
  const rungs: Rung[] = [];
  const buyable = buyableHulls(gate);
  for (const [cls, stockLoadout] of stockHulls()) {
    if (!buyable.has(cls)) continue;
    let cost = cls < STARTER_HULLS ? 0 : CLASSES[cls].price - shuttleTradeIn;
    let loadout = { ...stockLoadout, skimmer: BEAT[gate].stage >= KEYS.skimmer.heldFrom };
    const add = (step: string): void => {
      rungs.push({ cost, earned: Math.max(0, cost - START), score: rating(loadout), step, loadout });
    };
    add('stock');
    const guns = loadout.guns.map((g) => {
      const tier = top(g);
      if (tier !== g.tier) cost += gunPrice(g.weapon, tier) - gunPrice(g.weapon, g.tier);
      return { ...g, tier };
    });
    if (guns.some((g, i) => g.tier !== loadout.guns[i].tier)) {
      loadout = { ...loadout, guns };
      add('guns');
    }
    // The auto turrets: a branch off the guns rung (the chain below is untouched, so its rungs keep their cost and score):
    // MK I, MK II, MK III, then MK III with shields I to III.
    if (upgradeFits(cls, U_TURRETS)) {
      const trunk = { cost, loadout };
      for (let mk = 1; mk <= MAX_TIER; mk++) {
        cost += upgradePrice(cls, mk, U_TURRETS);
        const upgrades: Loadout['upgrades'] = [...loadout.upgrades];
        upgrades[U_TURRETS] = mk;
        loadout = { ...loadout, upgrades };
        add(`turrets ${mk}`);
      }
      for (let mk = 1; mk <= MAX_TIER; mk++) {
        cost += upgradePrice(cls, mk);
        const upgrades: Loadout['upgrades'] = [...loadout.upgrades];
        upgrades[0] = mk;
        loadout = { ...loadout, upgrades };
        add(`turrets 3 + shields ${mk}`);
      }
      cost = trunk.cost;
      loadout = trunk.loadout;
    }
    for (const [index, system] of [[0, 'shields'], [2, 'thrusters'], [1, 'engines'], [3, 'boost']] as const) {
      for (let mk = 1; mk <= MAX_TIER; mk++) {
        cost += upgradePrice(cls, mk);
        const upgrades: Loadout['upgrades'] = [...loadout.upgrades];
        upgrades[index] = mk;
        loadout = { ...loadout, upgrades };
        add(`${system} ${mk}`);
      }
    }
  }
  return rungs.sort((a, b) => a.cost - b.cost);
}

export interface Trial {
  key: string;
  loadout: Loadout;
  diff: number;
  allies: number;
  seed: number;
}

export function storyScenario(key: string): StoryScenario {
  const scenario = STORY_SCENARIOS.find((s) => s.key === key);
  if (!scenario) throw new Error(`Unknown story scenario: ${key}`);
  return scenario;
}

/** One trial's fight, in full (the turret tuning reads its length and damage as well as who won). */
export function runTrialFight({ key, loadout, diff, allies, seed }: Trial): Fight {
  const sc = storyScenario(key);
  return fight({ ...sc, a: [{ cls: loadout.cls, pilot: true }] }, seed, {
    diff,
    storyFlags: [...(sc.flags ?? []), ...ALLY_FLAGS[allies]],
    fit: (s) => s.setUpgrades(loadout.upgrades),
    setup: (w) => {
      const pilot = w.host;
      const guns = pilot.fitsState();
      if (loadout.guns.some((g, i) => g.weapon !== guns[i]?.weapon || g.tier !== guns[i]?.tier)) {
        w.loadFits(pilot, loadout.guns);
      }
    },
  });
}

export function runTrial(trial: Trial): boolean {
  return runTrialFight(trial).winner === 'A';
}

interface Pending {
  trial: Trial;
  resolve: (won: boolean) => void;
  reject: (error: Error) => void;
}

function workerPool(count: number) {
  const queue: Pending[] = [];
  let failed: Error | undefined;
  const workers = Array.from({ length: count }, () => {
    const worker = new Worker(new URL(import.meta.url));
    let pending: Pending | undefined;
    const fail = (error: Error): void => {
      failed = error;
      pending?.reject(error);
      for (const job of queue.splice(0)) job.reject(error);
    };
    const next = (): void => {
      if (pending || failed) return;
      pending = queue.shift();
      if (pending) worker.postMessage(pending.trial);
    };
    worker.on('message', (won: boolean) => {
      pending?.resolve(won);
      pending = undefined;
      next();
    });
    worker.on('error', fail);
    worker.on('exit', (code) => { if (pending) fail(new Error(`Gate worker exited with code ${code}`)); });
    return { worker, next };
  });
  return {
    run: (trial: Trial): Promise<boolean> => new Promise((resolve, reject) => {
      if (failed) { reject(failed); return; }
      queue.push({ trial, resolve, reject });
      for (const worker of workers) worker.next();
    }),
    close: () => Promise.all(workers.map(({ worker }) => worker.terminate())),
  };
}

type Bars = Record<GateId, { fights: string[]; bars: (number | null)[][] }>;
type RungIndexes = Record<GateId, (number | null)[][]>;
type Cell = { gate: GateId; diff: number; allies: number };

/**
 * Gates that are a step toward a later, bigger one, so the grind comes in two smaller stretches with story between:
 * the chapter 4 gate asks for the best rating a player can field for `share` of the purchase cost of the hive gate's
 * bar (never below its own fight's bar, never up to the hive's). Applied to every written table.
 */
export const STEP_TO: Partial<Record<GateId, { to: GateId; share: number }>> = { archivist: { to: 'hive_descent', share: 0.7 } };

export function stepBars(bars: Bars, indexes: RungIndexes, ladders: Map<GateId, Rung[]>): void {
  for (const [gate, step] of Object.entries(STEP_TO) as [GateId, { to: GateId; share: number }][]) {
    const ladder = ladders.get(gate)!, toLadder = ladders.get(step.to)!;
    bars[gate].bars.forEach((row, diff) => row.forEach((own, allies) => {
      const toRow = indexes[step.to][diff] ?? [];
      const target = toLadder[toRow[Math.min(allies, toRow.length - 1)] ?? -1];
      if (own === null || !target || target.score <= own) return;
      let best = -1;
      ladder.forEach((rung, i) => {
        if (rung.cost <= target.cost * step.share && rung.score > own && rung.score < target.score
          && (best < 0 || rung.score > ladder[best].score || (rung.score === ladder[best].score && rung.cost < ladder[best].cost))) best = i;
      });
      if (best >= 0) { row[allies] = ladder[best].score; indexes[gate][diff][allies] = best; }
    }));
  }
}

function writeTable(bars: Bars, rungs: RungIndexes, seeds: number): void {
  const date = new Date().toISOString().slice(0, 10);
  writeFileSync('src/game/gateBars.ts', `// Generated by npm run gates. FULL calibration, ${date}.
// Seeds 1-${seeds}, threshold ${THRESHOLD * 100}% (${Math.ceil(seeds * THRESHOLD)}/${seeds} wins per fight).
export type GateId = 'deacon_price' | 'archivist' | 'hive_descent' | 'offer' | 'trench_run' | 'ghost_signal';

export const GATE_BARS: Record<GateId, { fights: string[]; bars: number[][] }> = ${JSON.stringify(bars, (_, v) => v === null ? 'MISSING' : v, 2).replaceAll('"MISSING"', 'NaN')};

/** Index in the cost-ordered purchase ladder used for each calibrated bar. */
export const GATE_RUNGS: Record<GateId, number[][]> = ${JSON.stringify(rungs, (_, v) => v === null ? 'MISSING' : v, 2).replaceAll('"MISSING"', 'NaN')};

export function gateBar(gate: GateId, difficulty: number, allyCount: number): number {
  const row = GATE_BARS[gate].bars[difficulty];
  const bar = row?.[Math.max(0, Math.min(row.length - 1, Math.floor(allyCount)))];
  if (!Number.isFinite(bar)) throw new Error(\`Missing gate bar: \${gate}, difficulty \${difficulty}, allies \${allyCount}\`);
  return bar;
}
`);
}

/**
 * The over-bar audit (npm run gates -- --audit): for every calibrated bar, every rung in that gate's ladder rated at or above
 * the bar and costing up to 1.5 times the bar's rung, 12 seeds of each of the gate's fights; prints any that win under 50%
 * (a cheap ship rated over the bar that cannot win the gate's fights: the rating's turret term must not let one through).
 */
async function audit(): Promise<void> {
  const seeds = 12, count = Number(process.env.GATE_WORKERS ?? 12);
  const ladders = new Map(GATES.map((gate) => [gate, purchaseLadder(gate)]));
  interface Cell { gate: GateId; diff: number; allies: number; bar: number; rungs: number[] }
  const cells: Cell[] = [];
  for (const gate of GATES) {
    const ladder = ladders.get(gate)!;
    GATE_RUNGS[gate].forEach((row, diff) => row.forEach((at, allies) => {
      const bar = ladder[at];
      if (!bar) return;
      const rungs = ladder.flatMap((r, i) => (i !== at && r.score >= bar.score && r.cost <= bar.cost * 1.5 ? [i] : []));
      if (rungs.length) cells.push({ gate, diff, allies, bar: at, rungs });
    }));
  }
  const total = cells.reduce((n, c) => n + c.rungs.length * GATE_FIGHTS[c.gate].length * seeds, 0);
  console.log(`AUDIT: ${cells.length} bars, ${total} trials, ${count} workers`);
  const pool = workerPool(count);
  const flagged: string[] = [];
  let done = 0;
  try {
    await Promise.all(cells.flatMap((c) => c.rungs.map(async (i) => {
      const rung = ladders.get(c.gate)![i], bar = ladders.get(c.gate)![c.bar];
      let worst = 1, worstKey = '';
      for (const key of GATE_FIGHTS[c.gate]) {
        const wins = (await Promise.all(Array.from({ length: seeds }, (_, k) => pool.run({ key, loadout: rung.loadout, diff: c.diff, allies: c.allies, seed: k + 1 })))).filter(Boolean).length;
        if (wins / seeds < worst) { worst = wins / seeds; worstKey = key; }
      }
      done++;
      if (worst < 0.5) {
        const line = `${c.gate}, difficulty ${c.diff}, allies ${c.allies}: bar ${CLASSES[bar.loadout.cls].name} ${bar.step} (rating ${bar.score}, ${bar.cost} CR); ${CLASSES[rung.loadout.cls].name} ${rung.step} (rating ${rung.score}, ${rung.cost} CR) wins ${Math.round(worst * seeds)}/${seeds} of ${worstKey}`;
        flagged.push(line);
        console.log('FLAG ' + line);
      }
    })));
  } finally { await pool.close(); }
  console.log(`AUDIT done: ${done} rungs checked, ${flagged.length} flagged`);
  if (flagged.length) process.exitCode = 1;
}

async function calibrate(): Promise<void> {
  const quick = process.argv.includes('--quick');
  const seeds = quick ? 8 : 32;
  const threshold = Math.ceil(seeds * THRESHOLD);
  const count = quick ? 4 : Number(process.env.GATE_WORKERS ?? 12);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('GATE_WORKERS must be a positive integer');
  const difficulties = quick ? [D_NORMAL] : DIFFICULTIES.map((_, i) => i);
  const gates = quick ? GATES.slice(0, 1) : GATES;
  const cells: Cell[] = gates.flatMap((gate) => difficulties.flatMap((diff) => allyCounts(gate).map((allies) => ({ gate, diff, allies }))));
  const bars = {} as Bars, indexes = {} as RungIndexes;
  for (const gate of GATES) {
    bars[gate] = { fights: GATE_FIGHTS[gate], bars: DIFFICULTIES.map(() => []) };
    indexes[gate] = DIFFICULTIES.map(() => []);
  }
  const ladders = new Map(GATES.map((gate) => [gate, purchaseLadder(gate)]));
  if (quick) {
    for (const [label, ladder] of [['early', ladders.get('deacon_price')!], ['later', ladders.get('archivist')!]] as const) {
      for (const cls of new Set(ladder.map((r) => r.loadout.cls))) {
        const steps = ladder.filter((r) => r.loadout.cls === cls).map((r) => `${r.step}=${r.cost}/${r.score}`);
        console.log(`Ladder ${label} ${CLASSES[cls].name} (CR/rating): ${steps.join(', ')}`);
      }
    }
  }
  console.log(`${quick ? 'QUICK' : 'FULL'}: ${cells.length} cells, ${count} workers, ${threshold}/${seeds} wins required per fight`);
  if (!quick) {
    const trials = cells.reduce((total, { gate }) => total + GATE_FIGHTS[gate].length *
      ladders.get(gate)!.length * seeds, 0);
    console.log(`Without early stops, ${trials} trials would take ~${(trials * 1.4 / count / 3600).toFixed(1)}h at 1.4 CPU seconds per trial.`);
  }
  const start = performance.now();
  const pool = workerPool(count);
  let done = 0, trials = 0;
  const elapsed = (): number => (performance.now() - start) / 1000;

  async function search({ gate, diff, allies }: Cell): Promise<void> {
    const ladder = ladders.get(gate)!;
    const label = `${gate}, difficulty ${diff}, allies ${allies}`;
    let winner = -1, skipped = 0, maxFail = -Infinity;
    for (const [index, rung] of ladder.entries()) {
      // (A rung rated no higher than a cheaper one that failed can never be the bar, pass or fail: not fought.)
      if (rung.score <= maxFail) {
        skipped++;
        if (quick) console.log(`  SKIP ${label}: ${CLASSES[rung.loadout.cls].name} ${rung.step}, rating ${rung.score} <= maxFail ${maxFail}`);
        continue;
      }
      let passes = true;
      for (const key of GATE_FIGHTS[gate]) {
        let wins = 0, tested = 0;
        // Full mode shares the workers across cells. Quick mode has only one cell, so batch seeds.
        while (wins < threshold && wins + seeds - tested >= threshold) {
          const batch = quick ? Math.min(count, threshold - wins, wins + seeds - tested - threshold + 1) : 1;
          const results = await Promise.all(Array.from({ length: batch }, (_, i) =>
            pool.run({ key, loadout: rung.loadout, diff, allies, seed: tested + i + 1 })));
          wins += results.filter(Boolean).length;
          tested += batch;
          trials += batch;
        }
        if (quick) console.log(`  ${label}, ${CLASSES[rung.loadout.cls].name} ${rung.step}: ${wins}/${tested} wins`);
        if (wins < threshold) { passes = false; break; }
      }
      if (!passes) { maxFail = Math.max(maxFail, rung.score); continue; }
      winner = index;
      break;
    }
    const rung = ladder[winner];
    (bars[gate].bars[diff] ??= [])[allies] = rung?.score ?? null;
    (indexes[gate][diff] ??= [])[allies] = rung ? winner : null;
    done++;
    console.log(`[${done}/${cells.length}] ${label}: ${rung ? `rating ${rung.score}, ${rung.cost} CR` : 'NO QUALIFYING RUNG'}, ${skipped} rungs skipped (rated at or below a cheaper loser)`);
  }

  const progress = setInterval(() => {
    const estimate = done ? `, ~${Math.round(elapsed() * (cells.length - done) / done)}s remaining` : '';
    console.log(`${done}/${cells.length} cells, ${trials} trials, ${Math.round(elapsed())}s elapsed${estimate}`);
  }, 15_000);
  try {
    await Promise.all(cells.map(search));
    const missing = cells.filter(({ gate, diff, allies }) =>
      !Number.isFinite(bars[gate].bars[diff][allies]) || !Number.isFinite(indexes[gate][diff][allies]));
    if (missing.length) {
      console.error(`${missing.length} calibration cell(s) without a finite result. Gate table was preserved.`);
      process.exitCode = 1;
    } else if (quick) {
      console.log(`Quick report finished in ${elapsed().toFixed(1)}s (${trials} trials)`);
    } else {
      stepBars(bars, indexes, ladders);
      writeTable(bars, indexes, seeds);
      console.log(`Wrote src/game/gateBars.ts in ${elapsed().toFixed(1)}s (${trials} trials)`);
    }
  } finally {
    clearInterval(progress);
    await pool.close();
  }
}

// (The turret tuning, tools/autos/tune.ts, imports this module for its trials and runs workers of its own.)
if (!isMainThread && !(workerData as { tune?: boolean } | null)?.tune) {
  parentPort!.on('message', (trial: Trial) => parentPort!.postMessage(runTrial(trial)));
} else if (basename(process.argv[1] ?? '') === 'gates.mjs' && process.argv.includes('--restep')) {
  // Re-apply STEP_TO to the current table without fighting (after changing a share or a ladder's costs).
  const bars = structuredClone(GATE_BARS) as Bars, indexes = structuredClone(GATE_RUNGS) as RungIndexes;
  stepBars(bars, indexes, new Map(GATES.map((gate) => [gate, purchaseLadder(gate)])));
  writeTable(bars, indexes, 32);
  console.log('Re-stepped src/game/gateBars.ts');
} else if (basename(process.argv[1] ?? '') === 'gates.mjs' && process.argv.includes('--audit')) {
  audit().catch((error) => { console.error(error); process.exitCode = 1; });
} else if (basename(process.argv[1] ?? '') === 'gates.mjs') {
  calibrate().catch((error) => { console.error(error); process.exitCode = 1; });
}
