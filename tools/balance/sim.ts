/**
 * The battle simulator: every combat test in src/game/scenarios.ts, fought headless in open space over
 * many seeds, with the world's own AI flying the NPCs and a scripted player bot flying the pilots
 * (closing, circling, leading its shots, missiles on a lock, boost to close and to break a tail).
 *
 *   npm run balance                  all tests, prints a table and writes docs/balance.md
 *   npm run balance -- --before      ... and keeps these numbers as the "before" column
 *   SEEDS=20 SCEN=fighter-duel,player-duel npm run balance    more seeds, some tests (TRACE=1 / DEBUG=1: every 10 s / every fight)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { SCENARIOS, type Scenario } from '../../src/game/scenarios';
import { C_DESTROYER, C_DREADNOUGHT, C_FIGHTER, C_FRIGATE } from '../../src/game/races';
import { DIFFICULTIES, DIFFICULTY_NAMES } from '../../src/game/difficulty';
import { fight, type Fight, type Finale } from './fight';

const SEEDS = Number(process.env.SEEDS ?? 12);
/** The difficulty the world fights at (difficulty.ts: 0 EASY, 1 NORMAL, 2 HARD, 3 ACE). */
const DIFF = Number(process.env.DIFF ?? 1);
const ONLY = process.env.SCEN ?? '';
/** Tuning: DOVR='{"dmg":1.5}' overrides fields of the difficulty under test. */
if (process.env.DOVR) Object.assign(DIFFICULTIES[DIFF], JSON.parse(process.env.DOVR));
/** The difficulty the fights now being run are at (the main table: DIFF; then each level, for the Difficulty tables). */
let diffNow = DIFF;
/** The difficulty pass's tests, run at every level for the docs' Difficulty tables. */
const DIFF_TESTS = ['player-duel', 'ace-duel', 'player-frigate', 'ace-frigate', 'fighter-ashgrave', 'dread-ashgrave', 'party-ashgrave'];
const SAVE_BEFORE = process.argv.includes('--before');
const BEFORE_FILE = 'tools/balance/before.json';

// ---- the story's finale (docs/storyfix.md item 4) -----------------------------------------------
/**
 * The finale's fights as the story stages them: Halvarn's enforcers in waves (two fighters, then the frigate,
 * with an escort fighter on HARD and ACE), and the Ashgrave out of the Seam with her shields out for the
 * Bellows' window and Razz's allies (world-flown, after her). A fight counts as won only if Razz's own ship
 * comes through it (shot down, Razz recovers at a dock and tries again: that attempt is lost).
 * Hulls: 'mk1' a first system upgrade (shields Mk I), 'up' a well-kept ship (scenarios.ts upgrade: Mk III).
 */
const F = C_FIGHTER, FR = C_FRIGATE, DE = C_DESTROYER;
const ALLY2 = [{ cls: FR }, { cls: F }];
const ALLY4 = [{ cls: FR }, { cls: F }, { cls: FR }, { cls: F }];
const FINALE: Finale[] = [
  { key: 'enf-fighter-mk1', name: 'FIGHTER (SHIELDS MK I) V ENFORCER WAVES', a: [{ cls: F, pilot: true }], b: [], enforcers: true, fit: 'mk1', mustLive: true, limit: 600 },
  { key: 'enf-fighter-up', name: 'UPGRADED FIGHTER V ENFORCER WAVES', a: [{ cls: F, pilot: true }], b: [], enforcers: true, fit: 'up', mustLive: true, limit: 600 },
  { key: 'enf-frigate-mk1', name: 'FRIGATE (SHIELDS MK I) V ENFORCER WAVES', a: [{ cls: FR, pilot: true }], b: [], enforcers: true, fit: 'mk1', mustLive: true, limit: 600 },
  { key: 'enf-frigate-up', name: 'UPGRADED FRIGATE V ENFORCER WAVES', a: [{ cls: FR, pilot: true }], b: [], enforcers: true, fit: 'up', mustLive: true, limit: 600 },
  { key: 'enf-dest-mk1', name: 'DESTROYER (SHIELDS MK I) V ENFORCER WAVES', a: [{ cls: DE, pilot: true }], b: [], enforcers: true, fit: 'mk1', mustLive: true, limit: 600 },
  { key: 'ash-dest-mk1-2', name: 'DESTROYER (SHIELDS MK I) + 2 ALLIES V ASHGRAVE', a: [{ cls: DE, pilot: true }, ...ALLY2], b: [], ashgrave: true, bellows: true, fit: 'mk1', mustLive: true, limit: 900 },
  { key: 'ash-dest-up-2', name: 'UPGRADED DESTROYER + 2 ALLIES V ASHGRAVE', a: [{ cls: DE, pilot: true }, ...ALLY2], b: [], ashgrave: true, bellows: true, fit: 'up', mustLive: true, limit: 900 },
  { key: 'ash-dest-up-0', name: 'UPGRADED DESTROYER ALONE V ASHGRAVE', a: [{ cls: DE, pilot: true }], b: [], ashgrave: true, bellows: true, fit: 'up', mustLive: true, limit: 900 },
  { key: 'ash-frig-up-2', name: 'UPGRADED FRIGATE + 2 ALLIES V ASHGRAVE', a: [{ cls: FR, pilot: true }, ...ALLY2], b: [], ashgrave: true, bellows: true, fit: 'up', mustLive: true, limit: 900 },
  { key: 'ash-dread-up-2', name: 'UPGRADED DREADNOUGHT + 2 ALLIES V ASHGRAVE', a: [{ cls: C_DREADNOUGHT, pilot: true }, ...ALLY2], b: [], ashgrave: true, bellows: true, fit: 'up', mustLive: true, limit: 900 },
  // The reckoning after THE LONG GAME: the Ashgrave patched, her shields up (no Bellows), with the allies.
  { key: 'rk-dest-mk1-2', name: 'RECKONING: DESTROYER (SHIELDS MK I) + 2 ALLIES', a: [{ cls: DE, pilot: true }, ...ALLY2], b: [], ashgrave: true, fit: 'mk1', mustLive: true, limit: 900 },
  { key: 'rk-dest-up-2', name: 'RECKONING: UPGRADED DESTROYER + 2 ALLIES', a: [{ cls: DE, pilot: true }, ...ALLY2], b: [], ashgrave: true, fit: 'up', mustLive: true, limit: 900 },
  { key: 'ash-frig-up-4', name: 'UPGRADED FRIGATE + 4 ALLIES V ASHGRAVE', a: [{ cls: FR, pilot: true }, ...ALLY4], b: [], ashgrave: true, bellows: true, fit: 'up', mustLive: true, limit: 900 },
];

// ---- the table ------------------------------------------------------------------------------

interface Row {
  key: string; name: string; n: number; len: number; lenLo: number; lenHi: number;
  winA: number; winB: number; draw: number; surv: number; hull: number; shield: number;
  accA: number; accB: number; shieldShare: number; down: number; dpsA: number; dpsB: number;
}
const median = (v: number[]): number => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
function summarize(sc: Scenario, fs: Fight[]): Row {
  const lens = fs.map((f) => f.len).sort((a, b) => a - b);
  const won = fs.filter((f) => f.winner !== '-');
  const sum = (g: (f: Fight) => number): number => fs.reduce((a, f) => a + g(f), 0);
  const dmgAll = sum((f) => f.dmgS[0] + f.dmgS[1] + f.dmgH[0] + f.dmgH[1]);
  const downs = fs.map((f) => f.down).filter((d) => d >= 0);
  return {
    key: sc.key, name: sc.name, n: fs.length, len: median(lens), lenLo: lens[Math.floor(lens.length * 0.2)], lenHi: lens[Math.ceil(lens.length * 0.8) - 1],
    winA: fs.filter((f) => f.winner === 'A').length / fs.length, winB: fs.filter((f) => f.winner === 'B').length / fs.length,
    draw: fs.filter((f) => f.winner === '-').length / fs.length,
    surv: won.length ? won.reduce((a, f) => a + f.survivors, 0) / won.length : 0,
    hull: won.length ? won.reduce((a, f) => a + f.hullLeft, 0) / won.length : 0,
    shield: won.length ? won.reduce((a, f) => a + f.shieldLeft, 0) / won.length : 0,
    accA: sum((f) => f.hits[0]) / Math.max(1, sum((f) => f.shots[0])), accB: sum((f) => f.hits[1]) / Math.max(1, sum((f) => f.shots[1])),
    shieldShare: sum((f) => f.dmgS[0] + f.dmgS[1]) / Math.max(1, dmgAll), down: downs.length ? median(downs) : -1,
    dpsA: sum((f) => f.dmgS[1] + f.dmgH[1]) / Math.max(1, sum((f) => f.len)), dpsB: sum((f) => f.dmgS[0] + f.dmgH[0]) / Math.max(1, sum((f) => f.len)),
  };
}
const pc = (v: number): string => `${Math.round(v * 100)}%`;
const sec = (v: number): string => `${Math.round(v)}s`;

if (process.env.FIN) {
  const levels = process.env.FIN_DIFF ? process.env.FIN_DIFF.split(',').map(Number) : [0, 1, 2, 3];
  const md: string[] = [];
  for (const d of levels) {
    diffNow = d;
    console.log(`-- FINALE ${DIFFICULTY_NAMES[d]} (${SEEDS} seeds)`);
    md.push(`### ${DIFFICULTY_NAMES[d]}`, '', '| fight | Razz wins | length | winner left |', '|---|---|---|---|');
    for (const sc of FINALE) {
      if (ONLY && !ONLY.split(',').includes(sc.key)) continue;
      const t = Date.now();
      const fs: Fight[] = [];
      for (let k = 0; k < SEEDS; k++) fs.push(fight(sc, k + 1, { diff: diffNow }));
      const row = summarize(sc, fs);
      console.log(`${sc.key.padEnd(18)} win ${pc(row.winA).padStart(5)}  lose ${pc(row.winB).padStart(5)}  draw ${pc(row.draw).padStart(4)}  len ${sec(row.len)}  hull ${pc(row.hull)}   [${((Date.now() - t) / 1000).toFixed(0)}s]`);
      md.push(`| ${sc.name} | ${pc(row.winA)} | ${sec(row.len)} | ${pc(row.hull)} hull |`);
    }
    md.push('');
  }
  writeFileSync('.gallery/finale.md', md.join(String.fromCharCode(10)));
  console.log('wrote .gallery/finale.md');
  process.exit(0);
}

const rows: Row[] = [];
console.log(`${SEEDS} seeds a test`);
console.log('test                      len (20-80%)      A win  B win  draw  surv hull  shld  accA  accB  shld-dmg  down  dpsA dpsB');
for (const sc of SCENARIOS) {
  if (ONLY && !ONLY.split(',').includes(sc.key)) continue;
  // (The Seam is a run, not a matchup: test:trench flies it.)
  if (sc.trench) continue;
  const t = Date.now();
  const fs: Fight[] = [];
  for (let k = 0; k < SEEDS; k++) fs.push(fight(sc, k + 1, { diff: diffNow }));
  const row = summarize(sc, fs);
  rows.push(row);
  console.log(`${sc.key.padEnd(24)} ${sec(row.len).padStart(5)} (${sec(row.lenLo)}-${sec(row.lenHi)})`.padEnd(43)
    + ` ${pc(row.winA).padStart(5)}  ${pc(row.winB).padStart(5)}  ${pc(row.draw).padStart(4)}  ${row.surv.toFixed(1).padStart(4)} ${pc(row.hull).padStart(4)}  ${pc(row.shield).padStart(4)}  ${pc(row.accA).padStart(4)}  ${pc(row.accB).padStart(4)}  ${pc(row.shieldShare).padStart(8)}  ${row.down < 0 ? '  -' : sec(row.down).padStart(4)}  ${row.dpsA.toFixed(0).padStart(4)} ${row.dpsB.toFixed(0).padStart(4)}`
    + `   [${((Date.now() - t) / 1000).toFixed(0)}s]`);
}

// The Difficulty tables: the difficulty pass's tests at every level (the main table above is at DIFF, NORMAL by default).
const diffRows: Row[][] = [];
if (!ONLY && !process.env.NODIFF) {
  for (let d = 0; d < DIFFICULTIES.length; d++) {
    diffNow = d;
    console.log(`-- ${DIFFICULTY_NAMES[d]}`);
    diffRows.push(SCENARIOS.filter((sc) => DIFF_TESTS.includes(sc.key)).map((sc) => {
      const fs: Fight[] = [];
      for (let k = 0; k < SEEDS; k++) fs.push(fight(sc, k + 1, { diff: diffNow }));
      const row = summarize(sc, fs);
      console.log(`${sc.key.padEnd(24)} ${sec(row.len).padStart(5)}  A ${pc(row.winA).padStart(5)}  B ${pc(row.winB).padStart(5)}`);
      return row;
    }));
  }
  diffNow = DIFF;
}
if (SAVE_BEFORE) writeFileSync(BEFORE_FILE, JSON.stringify(rows, null, 1));
const before: Row[] = existsSync(BEFORE_FILE) ? JSON.parse(readFileSync(BEFORE_FILE, 'utf8')) : [];
if (!ONLY) {
  const line = (r: Row): string => `| ${sec(r.len)} (${sec(r.lenLo)}-${sec(r.lenHi)}) | ${pc(r.winA)} / ${pc(r.winB)} / ${pc(r.draw)} | ${r.surv.toFixed(1)} at ${pc(r.hull)} hull, ${pc(r.shield)} shield | ${pc(r.accA)} / ${pc(r.accB)} | ${pc(r.shieldShare)} | ${r.down < 0 ? '-' : sec(r.down)} | ${r.dpsA === undefined ? '-' : `${r.dpsA.toFixed(0)} / ${r.dpsB.toFixed(0)}`} |`;
  const md = [
    '# Combat balance',
    '',
    `Measured by \`npm run balance\` (tools/balance/sim.ts): every test in src/game/scenarios.ts, ${SEEDS} seeds each, fought headless in open space.`,
    'The world\'s AI flies the NPCs; a scripted player bot flies the pilots (closing, circling, leading its shots, missiles on a lock, boost).',
    'Side A is listed first in each name (lawful, or the pilots); side B are raiders.',
    '',
    '- **length**: first shot to the last kill (median, and the 20th-80th percentile); a draw runs to the test\'s time limit.',
    '- **A / B / draw**: who won (a side wins when the other has nothing left alive within reach).',
    '- **winner left**: the winners\' survivors, and their mean hull and shield left.',
    '- **accuracy**: hits / shots (a flak pellet is a shot), side A / side B.',
    '- **to shields**: the share of all damage dealt that shields soaked up.',
    '- **shields down**: how long a ship that died fought on with her shields down (median): the boarding window.',
    '- **dps A / B**: damage each side dealt a second over the fight (shields and hull).',
    '',
    '| test | length | A / B / draw | winner left | accuracy A / B | to shields | shields down | dps A / B |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.flatMap((r) => {
      const b = before.find((x) => x.key === r.key);
      return SAVE_BEFORE || !b ? [`| **${r.name}** ${line(r)}`] : [`| **${r.name}** (before) ${line(b)}`, `| **${r.name}** (after) ${line(r)}`];
    }),
    '',
    // The Difficulty tables (the hand-written Difficulty section in notes.md says what each level does).
    ...(diffRows.length ? [
      '## Difficulty: the duels at every level',
      '',
      `The difficulty pass's tests at each level (difficulty.ts), ${SEEDS} seeds each. The main table above is at ${DIFFICULTY_NAMES[DIFF]}.`,
      '',
      ...diffRows.flatMap((rs, d) => [
        `### ${DIFFICULTY_NAMES[d]}`,
        '',
        '| test | length | A / B / draw | winner left | accuracy A / B | to shields | shields down | dps A / B |',
        '|---|---|---|---|---|---|---|---|',
        ...rs.map((r) => `| **${r.name}** ${line(r)}`),
        '',
      ]),
    ] : []),
    // The hand-written part: what the pass changed, and why.
    ...(existsSync('tools/balance/notes.md') ? [readFileSync('tools/balance/notes.md', 'utf8').replace(/\r\n/g, '\n')] : []),
  ].join('\n');
  writeFileSync('docs/balance.md', md);
  console.log('wrote docs/balance.md');
}
