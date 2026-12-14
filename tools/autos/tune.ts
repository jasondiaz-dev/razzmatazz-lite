/**
 * Tune the auto turrets against the spec's balance-target table (docs/superpowers/specs/2026-12-14-auto-turrets-design.md).
 * Every row on NORMAL (DIFF=easy|normal|hard|ace for the others, which are measured and never retuned), seeds 1-96 by
 * default (SEEDS=1-32), on worker threads (WORKERS, default 12). Prints, per row: win %, median fight length, the turrets'
 * share of the damage they were in, and its band; then per level the K_AUTO hit rate on the fixed crossing fighter
 * (these are HIT[1..3] for the rating). AL overrides AUTO_LEVELS without editing the source, MK I to III in order, e.g.
 *   AL='[{"dmg":3},{"dmg":3,"wobbleDeg":5},{"dmg":3,"reach":700}]'
 * CR overrides AUTO_CAPITAL_REACH. CD overrides AUTO_CLASS_DMG (a number per hull class, e.g. CD='[0,0,0.5,0.5,1,1,1,1,1,1]'). ROWS=<regexp> picks rows. Only the numbers in AUTO_LEVELS ever move: never prices or enemy stats.
 *
 *   npm run tune:autos
 */
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { fight, type Fight, type Finale } from '../balance/fight';
import { scenario, storySetup } from '../balance/storyfights';
import { runTrialFight } from '../gate/calibrate';
import { DIFFICULTY_NAMES, D_NORMAL } from '../../src/game/difficulty';
import { AUTO_CAPITAL_REACH, AUTO_CLASS_DMG, AUTO_LEVELS } from '../../src/game/outfit';
import { C_DESTROYER, C_FIGHTER, C_FREIGHTER, C_FRIGATE, C_TRANSPORT, CLASSES } from '../../src/game/races';
import { loadoutOf, rating, type Loadout } from '../../src/game/rating';
import { scenarioByKey, upgrade, type Scenario } from '../../src/game/scenarios';
import { crossing } from './rig';

AUTO_LEVELS.forEach((lv, i) => {
  const o = (process.env.AL ? JSON.parse(process.env.AL) : [])[i] as Record<string, number> | undefined;
  if (!o) return;
  for (const [k, v] of Object.entries(o)) { if (k === 'wobbleDeg') lv.wobble = (v * Math.PI) / 180; else (lv as unknown as Record<string, number>)[k] = v; }
});
if (process.env.CD) (JSON.parse(process.env.CD) as number[]).forEach((v, i) => { AUTO_CLASS_DMG[i] = v; });
if (process.env.CR) AUTO_CAPITAL_REACH.v = Number(process.env.CR);
const DIFF = Math.max(0, DIFFICULTY_NAMES.indexOf((process.env.DIFF ?? 'normal').toUpperCase())) || (process.env.DIFF?.toLowerCase() === 'easy' ? 0 : D_NORMAL);

interface Out { win: number; len: number; auto: number; total: number; hullDmg: number; shots?: number; hits?: number; aShots?: number; aHits?: number; err?: string; ratings?: number[]; term?: number }
const toOut = (f: Fight): Out => ({ win: f.winner === 'A' ? 1 : 0, len: f.len, auto: f.autoDmg[0], total: f.dmgS[1] + f.dmgH[1], hullDmg: f.dmgH[1], aShots: f.autoShots[0], aHits: f.autoHits[0] });

const stocks = new Map<number, Loadout>();
function stockLoadout(cls: number): Loadout {
  let l = stocks.get(cls);
  if (!l) { fight(scenario(cls, 'stock', 0), 1, { fit: (s) => { l = loadoutOf(s, false); } }); stocks.set(cls, l!); }
  return l!;
}
/** The chapter 1 gate fight (story-tail, 100 s), through the gate calibration's own trial. */
const tail = (cls: number, up: [number, number, number, number, number], fin = false) => (seed: number): Out => {
  if (fin) process.env.FIN = '1';
  try { return toOut(runTrialFight({ key: 'story-tail', loadout: { ...stockLoadout(cls), upgrades: up }, diff: DIFF, allies: 0, seed })); }
  finally { if (fin) delete process.env.FIN; }
};
const packs = (cls: number, turrets: number, n: number) => (seed: number): Out =>
  toOut(fight({ key: 'tune-pack', name: 'PACK', a: [{ cls, pilot: true, turrets }], b: Array(n).fill(C_FIGHTER), limit: 300 }, seed, { diff: DIFF }));
/** The enforcer waves (as rating_rank stages them): the story's first fighter, then the waves, the pilot must live. */
const enforcers = (turrets: number, alone = false) => (seed: number): Out => {
  const sc: Finale = { ...scenario(C_FRIGATE, 'enforcers', 600), waves: alone ? [[C_FRIGATE]] : [[C_FIGHTER], [C_FRIGATE]], mustLive: true };
  return toOut(fight(sc, seed, { diff: DIFF, fit: (s) => upgrade(s, turrets), ...(alone ? {} : { setup: storySetup('enforcers') }) }));
};
const destroyer = (key: string, turrets: number) => (seed: number): Out => {
  const sc = scenarioByKey(key)!;
  return toOut(fight({ ...sc, a: sc.a.map((e) => ({ ...e, turrets })) } as Scenario, seed, { diff: DIFF }));
};
const hit = (level: number) => (seed: number): Out => { const c = crossing(level, 1, 24, seed); return { win: 0, len: 0, auto: 0, total: 0, hullDmg: 0, shots: c.shots, hits: c.hits }; };

interface Row { rr?: boolean; id: string; label: string; target: string; run: (seed: number) => Out; lo?: number; hi?: number; minLen?: number }
const T = (n: number): [number, number, number, number, number] => [0, 0, 0, 0, n];
const ROWS: Row[] = [
  { id: 'tail-frigate-0', label: 'FRIGATE, no turrets: tail', target: 'reference (0 of 4 before)', run: tail(C_FRIGATE, T(0)) },
  { id: 'tail-frigate-1', label: 'FRIGATE + MK I: tail', target: 'wins at most 25%', hi: 25, run: tail(C_FRIGATE, T(1)) },
  { id: 'tail-frigate-2', label: 'FRIGATE + MK II: tail', target: 'wins 30-65%', lo: 30, hi: 65, run: tail(C_FRIGATE, T(2)) },
  { id: 'tail-frigate-3', label: 'FRIGATE + MK III: tail', target: 'wins 50-85%', lo: 50, hi: 85, run: tail(C_FRIGATE, T(3)) },
  { id: 'tail-freighter-3', label: 'FREIGHTER + MK III: tail', target: 'wins 20-50%', lo: 20, hi: 50, run: tail(C_FREIGHTER, T(3)) },
  { id: 'tail-freighter-s3-3', label: 'FREIGHTER + SHIELDS III + MK III: tail', target: 'wins at least 40%', lo: 40, run: tail(C_FREIGHTER, [3, 0, 0, 0, 3]) },
  { id: 'tail-transport-3', label: 'TRANSPORT + MK III: tail', target: 'wins at most 60%', hi: 60, run: tail(C_TRANSPORT, T(3)) },
  { id: 'tail-freighter-1', label: 'FREIGHTER + MK I: tail', target: 'reference', run: tail(C_FREIGHTER, T(1)) },
  { id: 'tail-freighter-2', label: 'FREIGHTER + MK II: tail', target: 'reference', run: tail(C_FREIGHTER, T(2)) },
  { id: 'tail-transport-1', label: 'TRANSPORT + MK I: tail', target: 'reference', run: tail(C_TRANSPORT, T(1)) },
  { id: 'tail-transport-2', label: 'TRANSPORT + MK II: tail', target: 'reference', run: tail(C_TRANSPORT, T(2)) },
  { id: 'tail-freighter-0', label: 'FREIGHTER, no turrets: tail', target: 'reference', run: tail(C_FREIGHTER, T(0)) },
  { id: 'tail-transport-0', label: 'TRANSPORT, no turrets: tail', target: 'reference', run: tail(C_TRANSPORT, T(0)) },
  { id: 'tail-frigate-0-fin', label: 'FRIGATE, no turrets, bot aims straight (FIN=1): tail', target: 'control (for docs/turrets.md)', run: tail(C_FRIGATE, T(0), true) },
  { id: 'three-frigate-3', label: 'FRIGATE + MK III v 3 FIGHTERS', target: 'wins at most 35%, median >= 25 s', hi: 35, minLen: 25, run: packs(C_FRIGATE, 3, 3) },
  { id: 'three-frigate-0', label: 'FRIGATE v 3 FIGHTERS, no turrets', target: 'reference', run: packs(C_FRIGATE, 0, 3) },
  { id: 'enf-up-3', label: 'UPGRADED FRIGATE + MK III v ENFORCERS', target: 'measured; aim at least 35%, not above enf-alone-0', lo: 35, run: enforcers(3) },
  { id: 'enf-up-0', label: 'UPGRADED FRIGATE v ENFORCERS', target: 'reference', run: enforcers(0) },
  { id: 'enf-alone-3', label: 'UPGRADED FRIGATE + MK III v the enforcers\' FRIGATE alone', target: 'reference', run: enforcers(3, true) },
  { id: 'enf-alone-0', label: 'UPGRADED FRIGATE v the enforcers\' FRIGATE alone', target: 'the cap for enf-up-3 (an upgraded frigate v the frigate alone)', run: enforcers(0, true) },
  { id: 'dest1-0', label: 'PILOT FRIGATE v DESTROYER, no turrets', target: 'control', run: destroyer('player-frigate-destroyer', 0) },
  { id: 'dest1-3', label: 'PILOT FRIGATE + MK III v DESTROYER', target: 'turrets <= 20% of battery damage; destroyer hull within 10 points', run: destroyer('player-frigate-destroyer', 3) },
  { id: 'dest2-0', label: '2 PILOT FRIGATES v DESTROYER, no turrets', target: 'control', run: destroyer('player-2frigates-destroyer', 0) },
  { id: 'dest2-3', label: '2 PILOT FRIGATES + MK III v DESTROYER', target: 'turrets <= 20% of battery damage; destroyer hull within 10 points', run: destroyer('player-2frigates-destroyer', 3) },
  { id: 'hit-1', label: 'MK I: K_AUTO hit rate, crossing fighter', target: 'HIT[1]', run: hit(1) },
  { id: 'hit-2', label: 'MK II: K_AUTO hit rate, crossing fighter', target: 'HIT[2]', run: hit(2) },
  { id: 'hit-3', label: 'MK III: K_AUTO hit rate, crossing fighter', target: 'HIT[3]', run: hit(3) },
];

// ---- the rating fit (Task 7): rating_rank's fights over more loadouts, with the rating at each candidate AUTO_W ----
// (The rating's turret term, fitted over rating_rank's fights: a constant per Mk, MK I / II / III. A term proportional to the
// turrets' damage was tried first, AUTO_W 0.25 to 8, and failed: see docs/turrets.md.)
const CANDIDATES: number[][] = [[10, 30, 50], [10, 25, 40], [15, 35, 55], [5, 20, 40], [10, 40, 60], [20, 40, 60], [10, 30, 60]];
type Tier = 'stock' | 'shields Mk I' | 'upgraded' | number | 'upgraded + MK III' | 'shields III + MK III';
const rrRun = (cls: number, tier: Tier, kind: 'tail' | 'enforcers') => (seed: number): Out => {
  let ratings: number[] = [], term = 0;
  const fit = (s: import('../../src/game/world').Ship): void => {
    if (tier === 'shields Mk I') s.setUpgrades([1, 0, 0, 0]);
    else if (tier === 'upgraded') upgrade(s);
    else if (tier === 'upgraded + MK III') upgrade(s, 3);
    else if (tier === 'shields III + MK III') s.setUpgrades([3, 0, 0, 0, 3]);
    else if (typeof tier === 'number') s.setUpgrades([0, 0, 0, 0, tier]);
    const l = loadoutOf(s, false);
    ratings = CANDIDATES.map((c) => rating(l, [0, ...c]));
    term = l.upgrades[4] && l.cls >= 2 ? 1 : 0;
  };
  const sc: Scenario = kind === 'tail' ? scenario(cls, 'tail', 300) : { ...scenario(cls, 'enforcers', 600), waves: [[C_FIGHTER], [C_FRIGATE]], mustLive: true } as Finale;
  return { ...toOut(fight(sc, seed, { diff: DIFF, fit, setup: storySetup(kind) })), ratings, term };
};
const RR: [string, number, Tier][] = [];
for (const [name, cls] of [['FIGHTER', C_FIGHTER], ['SHUTTLE', 1], ['TRANSPORT', C_TRANSPORT], ['FRIGATE', C_FRIGATE], ['DESTROYER', C_DESTROYER]] as const)
  for (const tier of ['stock', 'shields Mk I', 'upgraded'] as const) RR.push([`${name} ${tier}`, cls, tier]);
for (const lv of [1, 2, 3]) RR.push([`FRIGATE MK ${'I'.repeat(lv)}`, C_FRIGATE, lv]);
RR.push(['FREIGHTER MK III', C_FREIGHTER, 3], ['TRANSPORT MK III', C_TRANSPORT, 3], ['FRIGATE upgraded + MK III', C_FRIGATE, 'upgraded + MK III'], ['FREIGHTER shields III + MK III', C_FREIGHTER, 'shields III + MK III']);
for (const [label, cls, tier] of RR) for (const kind of ['tail', 'enforcers'] as const)
  ROWS.push({ rr: true, id: `rr:${label}:${kind}`, label, target: 'rating fit', run: rrRun(cls, tier, kind) });

interface Job { row: string; seed: number }
if (!isMainThread) {
  parentPort!.on('message', (j: Job) => {
    const row = ROWS.find((r) => r.id === j.row)!;
    let out: Out;
    try { out = row.run(j.seed); } catch (e) { out = { win: 0, len: 0, auto: 0, total: 0, hullDmg: 0, err: String((e as Error).message ?? e).slice(0, 60) }; }
    parentPort!.postMessage({ ...j, out });
  });
} else {
  const [a, b] = (process.env.SEEDS ?? '1-96').split('-').map(Number);
  const seeds = Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
  const pick = process.env.ROWS ? new RegExp(process.env.ROWS) : null;
  const rows = ROWS.filter((r) => (pick ? pick.test(r.id) : !r.rr));
  const jobs: Job[] = rows.flatMap((r) => seeds.map((seed) => ({ row: r.id, seed })));
  const results = new Map<string, Out[]>();
  const total = jobs.length;
  let done = 0;
  const n = Math.min(Number(process.env.WORKERS ?? 12), total);
  const finish = (): void => {
    const med = (v: number[]): number => { const s = [...v].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
    const stat = new Map<string, { win: number; len: number; share: number; ratio: number; hull: number; rate: number }>();
    const pct = (x: number): string => `${x.toFixed(0)}%`;
    console.log(`\nDIFFICULTY ${DIFFICULTY_NAMES[DIFF]}, seeds ${seeds[0]}-${seeds[seeds.length - 1]}`);
    console.log(`AUTO_LEVELS ${JSON.stringify(AUTO_LEVELS.map((l) => ({ ...l, wobbleDeg: +((l.wobble * 180) / Math.PI).toFixed(2) })))}`);
    for (const r of rows.filter((q) => !q.rr)) {
      const o = results.get(r.id) ?? [];
      if (o.length && o.every((x) => x.err)) { console.log(`${r.id.padEnd(20)} not staged on this difficulty (${o[0].err})`); continue; }
      const win = (100 * o.reduce((s, x) => s + x.win, 0)) / Math.max(1, o.length);
      const auto = o.reduce((s, x) => s + x.auto, 0), total = o.reduce((s, x) => s + x.total, 0);
      const shots = o.reduce((s, x) => s + (x.shots ?? 0), 0), hits = o.reduce((s, x) => s + (x.hits ?? 0), 0);
      const aS = o.reduce((s, x) => s + (x.aShots ?? 0), 0), aH = o.reduce((s, x) => s + (x.aHits ?? 0), 0);
      const hullPct = (100 * o.reduce((s, x) => s + x.hullDmg, 0)) / Math.max(1, o.length) / CLASSES[C_DESTROYER].hull;
      const s = { win, len: med(o.map((x) => x.len)), share: total ? (100 * auto) / total : 0, ratio: total - auto > 0 ? (100 * auto) / (total - auto) : 0, hull: hullPct, rate: shots ? (100 * hits) / shots : 0 };
      stat.set(r.id, s);
      let verdict = '';
      if (r.id.startsWith('hit-')) verdict = `${hits} of ${shots} bolts`;
      else {
        const bad = (r.lo !== undefined && win < r.lo) || (r.hi !== undefined && win > r.hi) || (r.minLen !== undefined && s.len < r.minLen);
        verdict = r.lo !== undefined || r.hi !== undefined ? (bad ? 'OUT OF BAND' : 'ok') : '';
      }
      const hitCol = r.id.startsWith('hit-') ? `hit ${s.rate.toFixed(1)}%` : `win ${pct(win)}  median ${s.len.toFixed(0)}s  turret share ${s.share.toFixed(0)}% acc ${aS ? ((100 * aH) / aS).toFixed(0) : '-'}%`;
      console.log(`${r.id.padEnd(20)} ${hitCol.padEnd(64)} ${verdict.padEnd(12)} [${r.target}]`);
    }
    // The cross-row rules.
    const g = (id: string) => stat.get(id);
    if (g('enf-up-3') && g('enf-alone-0')) console.log(`enforcers rule: ${g('enf-up-3')!.win.toFixed(0)}% against the full waves; the upgraded frigate (no turrets) scores ${g('enf-alone-0')!.win.toFixed(0)}% against their frigate alone: ${g('enf-up-3')!.win <= g('enf-alone-0')!.win ? 'ok (not above)' : 'ABOVE THE CAP'}; aim at least 35%: ${g('enf-up-3')!.win >= 35 ? 'ok' : 'below'}`);
    for (const [c, t] of [['dest1-0', 'dest1-3'], ['dest2-0', 'dest2-3']] as const) {
      if (g(c) && g(t)) console.log(`${t}: turrets ${g(t)!.ratio.toFixed(1)}% of the battery's damage (max 20); destroyer hull taken ${g(c)!.hull.toFixed(1)}% -> ${g(t)!.hull.toFixed(1)}% (within 10 points: ${Math.abs(g(c)!.hull - g(t)!.hull) <= 10 ? 'ok' : 'NO'}); ${g(t)!.ratio <= 20 ? 'ok' : 'TURRETS TOO STRONG'}`);
    }
    if (rows.some((r) => r.rr)) fitWeight(rows.filter((r) => r.rr), results);
    process.exit(0);
  };
  const workers = Array.from({ length: n }, () => {
    const w = new Worker(new URL(import.meta.url), { workerData: { tune: true } });
    const next = (): void => { const j = jobs.shift(); if (j) w.postMessage(j); };
    w.on('message', (m: Job & { out: Out }) => {
      const list = results.get(m.row) ?? []; list.push(m.out); results.set(m.row, list);
      if (++done % 25 === 0) console.error(`  ${done}/${total}`);
      if (done === total) finish(); else next();
    });
    w.on('error', (e) => { console.error(e); process.exit(1); });
    return next;
  });
  for (const next of workers) next();
  if (!total) finish();
}

// ---- AUTO_W: the weight that ranks the loadouts best against what the fights say (Spearman) -----------------------------------
function ranks(v: number[]): number[] { return v.map((x) => v.filter((y) => y < x).length + (v.filter((y) => y === x).length + 1) / 2); }
function spearman(a: number[], b: number[]): number {
  const c = (r: number[]): number[] => r.map((x) => x - (r.length + 1) / 2), x = c(ranks(a)), y = c(ranks(b));
  return x.reduce((t, v, i) => t + v * y[i], 0) / (Math.hypot(...x) * Math.hypot(...y));
}
function fitWeight(rows: Row[], results: Map<string, Out[]>): void {
  const labels = [...new Set(rows.map((r) => r.label))];
  const get = (label: string, kind: string): { win: number; ratings: number[]; term: number } | null => {
    const o = results.get(`rr:${label}:${kind}`);
    return o?.length ? { win: o.reduce((t, x) => t + x.win, 0) / o.length, ratings: o[0].ratings!, term: o[0].term! } : null;
  };
  const data = labels.map((l) => ({ label: l, tail: get(l, 'tail'), enf: get(l, 'enforcers') })).filter((d) => d.tail && d.enf);
  console.log('RATING FIT: loadout, tail win, enforcers win, rating at per-Mk constants ' + CANDIDATES.map((c) => c.join('/')).join('  '));
  for (const d of data) console.log(`  ${d.label.padEnd(32)} tail ${(100 * d.tail!.win).toFixed(0).padStart(3)}%  enf ${(100 * d.enf!.win).toFixed(0).padStart(3)}%  ${d.tail!.ratings.join(' / ')}`);
  // (The original 15 loadouts are the Spearman set, as rating_rank has them; the turret ones are the extra rows the pairwise rule polices.)
  const base = data.filter((d) => !d.label.includes('MK') && !d.label.includes('FREIGHTER'));
  let best = -1, bestMin = -2;
  CANDIDATES.forEach((cand, k) => {
    const set = data.filter((d) => !d.label.includes('+ MK III'));
    const rt = spearman(set.map((d) => d.tail!.ratings[k]), set.map((d) => d.tail!.win)), re = spearman(set.map((d) => d.enf!.ratings[k]), set.map((d) => d.enf!.win));
    const rt0 = spearman(base.map((d) => d.tail!.ratings[k]), base.map((d) => d.tail!.win)), re0 = spearman(base.map((d) => d.enf!.ratings[k]), base.map((d) => d.enf!.win));
    // The pairwise rule: no turret loadout rated more than 10 above one that beats it by 25+ win-rate points.
    const bad: string[] = [];
    for (const a of data.filter((d) => d.tail!.term > 0)) for (const b of data) for (const kind of ['tail', 'enf'] as const)
      if (b[kind]!.win - a[kind]!.win >= 0.25 && a[kind]!.ratings[k] > b[kind]!.ratings[k] + 10) bad.push(`${a.label} (${a[kind]!.ratings[k]}) over ${b.label} (${b[kind]!.ratings[k]}) in ${kind}`);
    const lowest = Math.min(rt, re);
    console.log(`  MK ${cand.join('/').padEnd(9)} Spearman (all loadouts) tail ${rt.toFixed(3)} enf ${re.toFixed(3)}; (the 15 originals) tail ${rt0.toFixed(3)} enf ${re0.toFixed(3)}; pairwise breaches ${bad.length}${bad.length ? ': ' + bad.slice(0, 3).join('; ') : ''}`);
    if (rt >= 0.8 && re >= 0.8 && !bad.length && lowest > bestMin) { bestMin = lowest; best = k; }
  });
  console.log(best >= 0 ? `  => per-Mk constants ${CANDIDATES[best].join(' / ')} (lowest Spearman ${bestMin.toFixed(3)})` : '  => no candidate passes both rules');
}
