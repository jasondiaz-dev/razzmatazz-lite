import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { fight, type Fight, type Finale } from '../balance/fight';
import { scenario, storySetup } from '../balance/storyfights';
import { DIFFICULTIES, D_EASY, D_HARD, D_NORMAL } from '../../src/game/difficulty';
import { GATE_BARS, GATE_RUNGS, gateBar, type GateId } from '../../src/game/gateBars';
import { ALLY_FLAGS, GATE_FIGHTS, allyCounts, buyableHulls, purchaseLadder, runTrial, storyScenario, type Rung } from './calibrate';
import { generateMissions } from '../../src/game/economy';
import { MAX_TIER, UPGRADE_NAMES, stockAt } from '../../src/game/outfit';
import { C_BATTLECRUISER, C_CARRIER, C_DESTROYER, C_FIGHTER, C_FREIGHTER, C_FRIGATE, C_SHUTTLE, C_TRANSPORT, CLASSES } from '../../src/game/races';
import { loadoutOf, rating, type Loadout } from '../../src/game/rating';
import { scenarioByKey, upgrade, type Scenario, type Staged } from '../../src/game/scenarios';
import { TRENCH_SURFACE, surfaceDefOf, surfaceIndexOf } from '../../src/world/surface';
import { K_SPITTER } from '../../src/game/bugs';
import { PARTY_HULL, type Pilot, type Ship, type Station, type World } from '../../src/game/world';
import { ALLIES, BEAT, BEATS, INTERLUDES, INTERLUDE_MIN, Story, spawnTag, storyAllies, type Outcome, type StoryHost } from '../../src/game/story';
import { W_LASER } from '../../src/game/weapons';
import { KEYS, KEY_IDS, type KeyId } from '../../src/game/keys';
import { CoopStory } from '../../src/game/coopStory';
import { SECTORS } from '../../src/world/sector';

let failures = 0;
// (GATE_CHECK=a,b runs only the named checks; a name that matches no check fails the run.)
const only = process.env.GATE_CHECK ? new Set(process.env.GATE_CHECK.split(',').map((n) => n.trim()).filter(Boolean)) : null;
const ran = new Set<string>();
function check(name: string, test: () => void): void {
  if (only && !only.has(name)) return;
  ran.add(name);
  try { test(); console.log(`  ok  ${name}`); }
  catch (error) { failures++; console.error(`FAIL: ${name}`, error); }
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

check('rating_capital_balance', () => {
  // A capital ship's armour wins only the fights its guns can finish. The stock carrier has a carrier's hull and about a
  // destroyer's guns, and loses the last stand on ACE (2 of 12 with no allies) that a battlecruiser with its guns upgraded
  // wins, so it must rate below it (the over-bar audit, 2026-12-15).
  const ladder = purchaseLadder('ghost_signal');
  const at = (cls: number, step: string): number => ladder.find((r) => r.loadout.cls === cls && r.step === step)!.score;
  const carrier = at(C_CARRIER, 'stock'), battlecruiser = at(C_BATTLECRUISER, 'guns');
  ok(carrier < battlecruiser, `stock CARRIER rated ${carrier}, BATTLECRUISER guns ${battlecruiser}`);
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

check('rating_rank', () => {
  const seeds = Number(process.env.GATE_SEEDS ?? 12);
  ok(Number.isInteger(seeds) && seeds > 0, 'GATE_SEEDS must be a positive integer');
  const results: { loadout: string; rating: number; tail: number; enforcers: number }[] = [];
  // Every hull at stock, with shields Mk I and fully upgraded; then the auto turrets: a frigate at MK I, II and III, a freighter
  // and a transport at MK III.
  const loadouts: { cls: number; tier: string }[] = [];
  for (const cls of [C_FIGHTER, C_SHUTTLE, C_TRANSPORT, C_FRIGATE, C_DESTROYER]) for (const tier of ['stock', 'shields Mk I', 'upgraded']) loadouts.push({ cls, tier });
  for (const [cls, mk] of [[C_FRIGATE, 1], [C_FRIGATE, 2], [C_FRIGATE, 3], [C_FREIGHTER, 3], [C_TRANSPORT, 3]]) loadouts.push({ cls, tier: `turrets Mk ${'I'.repeat(mk)}` });
  {
    for (const { cls, tier } of loadouts) {
      let score = 0;
      const fit = (s: Ship): void => {
        if (tier === 'shields Mk I') s.setUpgrades([1, 0, 0, 0]);
        if (tier === 'upgraded') upgrade(s);
        if (tier.startsWith('turrets Mk ')) s.setUpgrades([0, 0, 0, 0, tier.length - 'turrets Mk '.length]);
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

function validateBars(reachable: boolean): void {
  const problems: string[] = [];
  for (const gate of Object.keys(GATE_FIGHTS) as GateId[]) {
    const entry = GATE_BARS[gate];
    deepEqual(entry?.fights, GATE_FIGHTS[gate], gate);
    const ladder = reachable ? purchaseLadder(gate) : [];
    for (const diff of DIFFICULTIES.keys()) {
      for (const allies of allyCounts(gate)) {
        const label = `${gate}, difficulty ${diff}, allies ${allies}`;
        const bar = entry.bars[diff]?.[allies];
        if (reachable) {
          // The soft-lock guard: the player must be able to reach every bar by buying a hull on sale at that gate.
          if (typeof bar !== 'number' || !Number.isFinite(bar)) { problems.push(`bar is not a finite number: ${label}`); continue; }
          const index = GATE_RUNGS[gate][diff]?.[allies];
          const rung = Number.isInteger(index) ? ladder[index] : undefined;
          if (!rung) { problems.push(`no rung of the ${gate} ladder at index ${index}: ${label}`); continue; }
          if (rung.score !== bar) problems.push(`rung ${index} is rated ${rung.score}, not the bar ${bar}: ${label}`);
          if (!buyableHulls(gate).has(rung.loadout.cls)) problems.push(`${CLASSES[rung.loadout.cls].name} cannot be bought at the ${gate} gate: ${label}`);
        } else if (!Number.isInteger(bar) || bar < 1) {
          problems.push(`missing bar: ${label}`);
        } else {
          deepEqual(gateBar(gate, diff, allies), bar, label);
          if (allies === 0) deepEqual(gateBar(gate, diff, -1), bar, label);
          if (allies === allyCounts(gate).length - 1) deepEqual(gateBar(gate, diff, 99), bar, label);
        }
      }
    }
  }
  ok(!problems.length, problems.join('\n'));
}

function spotBars(): void {
  const spots = [
    { gate: 'deacon_price', diff: D_NORMAL, allies: 0 },
    { gate: 'offer', diff: D_NORMAL, allies: 0 },
    { gate: 'ghost_signal', diff: D_HARD, allies: 2 },
  ] as const;
  for (const { gate, diff, allies } of spots) {
    const label = `${gate}, difficulty ${diff}, allies ${allies}`;
    const index = GATE_RUNGS[gate][diff]?.[allies];
    if (!Number.isInteger(index)) {
      console.log(`  skipped uncalibrated spot: ${label}`);
      continue;
    }
    const ladder = purchaseLadder(gate);
    const seeds = 12;
    const wins = (rung: Rung, key: string): number => Array.from({ length: seeds }, (_, i) =>
      runTrial({ key, loadout: rung.loadout, diff, allies, seed: 33 + i })).filter(Boolean).length;
    const fights = GATE_FIGHTS[gate];
    for (const key of fights) {
      const count = wins(ladder[index], key);
      ok(count / seeds >= 0.60, `${label} ${key}: selected rung won ${count}/${seeds}`);
    }
    // A cheaper rung may tie the highest failure's rating and have been skipped.
    const cheaper = ladder.slice(0, index);
    if (cheaper.length) {
      const top = Math.max(...cheaper.map((rung) => rung.score));
      const tied = cheaper.filter((rung) => rung.score === top);
      ok(tied.some((rung) => fights.some((key) => wins(rung, key) / seeds < 0.70)),
        `${label}: all ${tied.length} cheaper rungs rated ${top} won at least 70% of every fight`);
    }
  }
}

function matchStoryScenarios(): void {
  const expected = {
    'story-tail': ['tail', 'tail'],
    'story-hauler': ['cache_lost', 'hauler'],
    'story-brood': ['hive_descent', 'brood'],
    'story-hunted': ['hunted', 'enforcers'],
    'story-double-cross': ['double_cross', 'enforcers'],
    'story-escort': ['mara_run', 'vip'],
    'story-ashgrave': ['ashgrave', 'boss'],
    'story-last-stand': ['last_stand', 'flagship'],
  } as const;
  const roster = (w: World): string[] => w.ships.filter((s) => s.alive && !s.pilot)
    .map((s) => `${s.tag}/${s.cls}`).sort();
  for (const [key, [beat, spawn]] of Object.entries(expected)) {
    const sc = storyScenario(key);
    deepEqual(sc.beat, beat, key);
    for (const diff of DIFFICULTIES.keys()) {
      const allied = spawn === 'boss' || spawn === 'flagship';
      const variants = allied ? ALLY_FLAGS.map((flags, allies) => ({ flags: [...(sc.flags ?? []), ...flags], allies, spawn })) :
        [{ flags: [...(sc.flags ?? [])], allies: 0, spawn }];
      if (spawn === 'flagship') variants.push({ flags: ['ashgrave:fail'], allies: 0, spawn: 'boss' });
      for (const v of variants) {
        const label = `${key}, difficulty ${diff}, allies ${v.allies}, ${v.spawn}`;
        let native: string[] = [];
        fight(scenario(C_FIGHTER, 'spawn-probe', 0), 1, {
          diff,
          setup: (w) => {
            if (w.sectorIndex !== sc.sector) w.loadSector(sc.sector, false);
            for (const s of w.ships) if (!s.pilot) s.alive = false;
            w.story.resume({ id: beat, flags: v.flags, timer: -1, log: [], complete: false, ending: '' });
            const kind = w.story.currentSpawn;
            deepEqual(kind, v.spawn, label);
            ok(kind && w.spawnStoryShips(kind), label);
            native = roster(w);
          },
        });
        fight({ ...sc, limit: 0 }, 1, {
          diff, storyFlags: v.flags,
          setup: (w) => {
            ok(w.story.fighting, label);
            deepEqual(w.story.id, beat, label);
            deepEqual(roster(w), native, label);
            deepEqual(w.ships.filter((s) => s.alive && s.tag === 'ally').length, v.allies, label);
          },
        });
      }
    }
  }
}

check('brood_staging', () => {
  const sc = storyScenario('story-brood'), sd = surfaceDefOf(sc.sector)!;
  ok(sd.hive, 'hive surface');
  const hive = sd.hive!;
  let world!: World;
  let start = 0;
  fight({ ...sc, limit: 8 }, 1, {
    setup: (w) => {
      world = w;
      const p = w.host.ship;
      start = Math.hypot(p.x - hive.x, p.y - hive.y);
      ok(Math.hypot(p.x - sd.descent.x, p.y - sd.descent.y) < 1, 'pilot starts at the descent point');
    },
  });
  console.log(`  pilot starts ${Math.round(start)} from the hive`);
  ok(start >= 2800 && start <= 3600, `pilot is ${start} from the hive`);
  const guard = world.bugs.swarms.find((s) => s.guard);
  ok(guard, 'the hive guard swarm exists');
  ok(Math.hypot(guard.hx - hive.x, guard.hy - hive.y) <= 500, 'the guard swarm is posted at the hive mouth');
  ok(guard.members.filter((m) => m.alive).length >= 8, 'the guard swarm has at least 8 skitters');
  ok(world.ships.some((m) => m.alive && m.fauna?.kind === K_SPITTER), 'a spitter has spawned');
});

check('bars_table', () => validateBars(false));
check('bar_reachable', () => validateBars(true));
check('bars_spot', () => {
  if (process.env.GATE_SPOT === '0') { console.log('  skipped GATE_SPOT=0'); return; }
  spotBars();
});
check('story_scenarios_match', matchStoryScenarios);

// ---- the five story keys (Task 18) -----------------------------------------------------------------------------
const KEY_HOST: StoryHost = {
  spawnStoryShips: () => true, distanceTo: () => Infinity, storyReward: () => {}, storyFailed: () => {}, storyDismiss: () => {},
  storyClock: () => true, funds: () => 1e9,
};

function storyAt(id: string, flags: string[] = [], complete = false): Story {
  const st = new Story(KEY_HOST);
  st.resume({ id, keys: 1, flags, timer: -1, log: [], complete, ending: complete ? id : '' });
  return st;
}

/** Hear a beat out and settle it (a talk beat by its first reply). */
function finishBeat(st: Story, outcome: Outcome): void {
  const b = BEAT[st.id];
  for (let i = 0; i < 200 && st.line >= 0 && !st.choosing; i++) st.advance();
  if (b.trigger === 'talk') {
    if (st.choosing) st.choose(0);
    for (let i = 0; i < 200 && st.line >= 0; i++) st.advance();
  } else {
    for (let i = 0; i < 200 && st.line >= 0; i++) st.advance();
    st.settle(outcome);
  }
}

/** A world with a story placed as given; `told` collects what the pilots were told. */
function inWorld(story: { id: string; flags?: string[]; complete?: boolean; old?: boolean } | 'off', run: (w: World, told: string[]) => void, cls = C_FIGHTER): void {
  fight(scenario(cls, 'keys', 0), 1, {
    setup: (w) => {
      const told: string[] = [];
      const tell = w.tell.bind(w);
      w.tell = (pilot, text, color, from) => { told.push(text); tell(pilot, text, color, from); };
      if (story === 'off') w.story.off();
      else w.story.resume({
        id: story.id, flags: story.flags ?? [], timer: -1, log: [], complete: !!story.complete, ending: story.complete ? story.id : '',
        ...(story.old ? {} : { keys: 1 }),
      });
      run(w, told);
    },
  });
}

check('key_grants', () => {
  const grants: [string, KeyId[]][] = [];
  for (const k of KEY_IDS) for (const g of KEYS[k].grants) {
    const row = grants.find(([id]) => id === g);
    if (row) row[1].push(k); else grants.push([g, [k]]);
  }
  for (const [beat, keys] of grants) {
    for (const outcome of ['ok', 'fail'] as const) {
      const b = BEAT[beat];
      if (outcome === 'fail' && b.trigger === 'talk') continue;
      if (outcome === 'fail' && !(b.limit || b.failOnDeath || b.trigger === 'escort')) continue;
      const st = storyAt(beat);
      for (const k of KEY_IDS) ok(!st.flags.has(`key:${k}`), `${beat}: key:${k} before`);
      finishBeat(st, outcome);
      for (const k of KEY_IDS) equal(st.flags.has(`key:${k}`), keys.includes(k), `${beat} ${outcome}: key:${k}`);
    }
  }
  // The clamp comes with the Hollow Queen on every outcome (its beat cannot fail, so it is the 'ok' one).
  ok(BEAT.wreck.trigger === 'station' && !BEAT.wreck.limit, 'wreck cannot fail');
  deepEqual(grants.map(([id]) => id).sort(), ['broker', 'ghost_signal', 'glasswake', 'manifest_lead', 'reyes', 'wreck']);
  // Each key's text names a real thing.
  for (const k of KEY_IDS) ok(KEYS[k].name === KEYS[k].name.toUpperCase() && KEYS[k].heldFrom >= 6, k);
});

check('key_every_route', () => {
  const needs = new Map<string, Set<KeyId>>();
  for (const beat of BEATS) {
    const keys = new Set<KeyId>();
    const sectorKey = beat.sector === undefined ? undefined : SECTORS[beat.sector].key;
    if (sectorKey) keys.add(sectorKey);
    if (beat.target === 'GLASSWAKE ARCHIVE') keys.add('clearance');
    if (beat.target === 'LUMEN SHARD' || beat.trigger === 'trench') keys.add('skimmer');
    const tag = beat.spawn && spawnTag(beat.spawn);
    if (beat.trigger === 'boss' && (tag === 'boss' || tag === 'flagship')) keys.add('clamp');
    if (keys.size) needs.set(beat.id, keys);
  }
  const problems = new Set<string>();
  const reached = walkRoutes((id, flags) => {
    for (const key of needs.get(id) ?? []) {
      if (!flags.includes('key:' + key)) problems.add(`${id} reached without ${key} via [${flags}]`);
    }
  });
  for (const id of needs.keys()) ok(reached.has(id), `${id} was never reached`);
  ok(!problems.size, [...problems].join('\n'));
});

check('gate_every_fight', () => {
  const fights = new Map<string, GateId>();
  for (const gate of Object.keys(GATE_FIGHTS) as GateId[]) {
    for (const key of GATE_FIGHTS[gate]) fights.set(storyScenario(key).beat, gate);
  }
  const reached = walkRoutes((id, flags, passed) => {
    const gate = fights.get(id);
    if (gate) ok(passed.has(gate), `${id} reached without passing ${gate} via [${flags}]`);
  });
  for (const id of fights.keys()) ok(reached.has(id), `${id} was never reached`);
});

function walkRoutes(visit: (id: string, flags: string[], passed: ReadonlySet<string>) => void): Set<string> {
  let funds = 0;
  const host: StoryHost = {
    ...KEY_HOST, funds: () => funds, storyKit: () => ({ upgrades: 1, repaired: true }), storyRating: () => 1e6,
  };
  let routeEdges = 0;
  interface S { id: string; flags: string[]; passed: ReadonlySet<string> }
  // Keep the flags that affect keys, routes, replies or ally counts, and the gates this route passed.
  const routing = new Set<string>();
  const collect = (cond: string | undefined): void => { for (const t of (cond ?? '').split(/[&|!]/)) if (t.trim()) routing.add(t.trim()); };
  for (const b of BEATS) {
    for (const r of [b.next, b.fail, b.captured]) if (Array.isArray(r)) for (const x of r) collect(x.if);
    for (const c of b.choices ?? []) collect(c.if);
  }
  for (const il of Object.values(INTERLUDES)) collect(il.if);
  for (const ally of ALLIES) collect(ally.if);
  const memoKey = (s: S): string => {
    const flags = s.flags.filter((f) => routing.has(f) || f.startsWith('key:')).sort();
    return `${s.id}|${flags.join(',')}|${[...s.passed].sort().join(',')}`;
  };
  const at = (s: S): Story => {
    const st = new Story(host);
    st.resume({ id: s.id, flags: s.flags, timer: -1, log: [], complete: false, ending: '' });
    return st;
  };
  const talkOut = (st: Story): boolean => {
    for (let i = 0; i < 200 && st.line >= 0 && !st.choosing; i++) st.advance();
    return st.choosing;
  };
  const seen = new Set<string>(), reached = new Set<string>();
  const walk = (s: S): void => {
    const k = memoKey(s);
    if (seen.has(k)) return;
    seen.add(k);
    reached.add(s.id);
    visit(s.id, s.flags, s.passed);
    const b = BEAT[s.id];
    const probe = at(s);
    const offered = talkOut(probe) ? probe.choices.length : 0;
    const outcomes: (Outcome | null)[] = b.trigger === 'talk' ? [null] : ['ok'];
    if (b.trigger !== 'talk' && (b.limit || b.failOnDeath || b.trigger === 'escort')) outcomes.push('fail');
    if (b.trigger === 'boss') outcomes.push('captured');
    for (let c = 0; c < Math.max(1, offered); c++) for (const o of outcomes) {
      const st = at(s);
      if (talkOut(st)) st.choose(c);
      for (let i = 0; i < 200 && st.line >= 0; i++) st.advance();
      if (o) st.settle(o);
      routeEdges++;
      let passed = s.passed;
      if (st.interlude) {
        const gate = st.id;
        hearGate(st);
        ok(!st.continueStory(), `${gate} should wait for its goals`);
        funds += 2500;
        st.noteJob();
        st.update(0);
        ok(st.goalsMet && st.continueStory(), `${gate} should open when its goals are met`);
        hearGate(st);
        equal(st.current?.id, gate);
        passed = new Set([...passed, gate]);
      }
      if (!st.complete) walk({ id: st.id, flags: [...st.flags], passed });
    }
  };
  for (const a of ['', 'cold', 'warm', 'doubt']) for (const t of ['', 'suspicious', 'trusting']) for (const ship of ['ship_fighter', 'ship_shuttle', 'ship_transport']) {
    const st = new Story(host);
    st.begin([a, t, ship].filter(Boolean), []);
    walk({ id: st.id, flags: [...st.flags], passed: new Set() });
  }
  const session = new Story(host);
  session.start('crew_call');
  walk({ id: session.id, flags: [...session.flags], passed: new Set() });
  console.log(`  ${seen.size} states, ${routeEdges} steps`);
  return reached;
}

check('key_sector_lock', () => {
  // Ember Reach (codes), Azure Spur (clearance), the Maw (chart): refused without, open with.
  const cases: [number, KeyId, string][] = [[1, 'codes', 'tail'], [2, 'clearance', 'reyes'], [4, 'chart', 'last_call']];
  for (const [sector, key, beat] of cases) {
    inWorld({ id: beat }, (w) => ok(!w.unlocked(sector), `${SECTORS[sector].name} locked without ${key}`));
    inWorld({ id: beat, flags: [`key:${key}`] }, (w) => ok(w.unlocked(sector), `${SECTORS[sector].name} open with ${key}`));
  }
  // Cinder Veil still opens by the stage.
  inWorld({ id: 'tail' }, (w) => ok(!w.unlocked(3)));
  inWorld({ id: 'hunted' }, (w) => ok(w.unlocked(3)));
  // The menu says what is missing (menus.ts builds its row from the sector's key).
  deepEqual([1, 2, 4].map((i) => KEYS[SECTORS[i].key!].name), ['JUMP CODES', 'NAVY CLEARANCE', "CORWIN'S CHART"]);
  // The announcement fires when the key arrives.
  inWorld({ id: 'tail' }, (w) => {
    const open = (w as unknown as { routesOpen: boolean[] }).routesOpen;
    ok(!open[1]);
    w.story.resume({ id: 'tail', keys: 1, flags: ['key:codes'], timer: -1, log: [], complete: false, ending: '' });
    w.update(0.05);
    ok(open[1], 'JUMP ROUTE OPEN is announced for EMBER REACH');
  });
});

check('key_military_stock', () => {
  const trading = stockAt(0), outpost = stockAt(1);
  ok(outpost.length > trading.length);
  deepEqual(stockAt(1, false), trading);
  deepEqual(stockAt(1, true), outpost);
  for (const type of [0, 2, 3, 4, 5, 6, 7]) deepEqual(stockAt(type, false), stockAt(type), `type ${type}`);
  inWorld({ id: 'tail' }, (w) => ok(!w.keyHeld('clearance')));
  inWorld({ id: 'tail', flags: ['key:clearance'] }, (w) => ok(w.keyHeld('clearance')));
});

check('key_glasswake_dock', () => {
  const approach = (w: World): Station => {
    const st = w.stations.find((s) => s.def.name === 'GLASSWAKE ARCHIVE')!;
    ok(st, 'GLASSWAKE ARCHIVE is in this sector');
    const p = w.host.ship;
    p.x = st.x; p.y = st.y + 40; p.vx = p.vy = 0;
    return st;
  };
  const prompts = (w: World): void => (w as unknown as { updatePrompts(p: Pilot, dt: number): void }).updatePrompts(w.host, 0.016);
  inWorld({ id: 'glasswake' }, (w, told) => {
    const st = approach(w);
    prompts(w); prompts(w); prompts(w);
    ok(w.host.dockPrompt !== st, 'no dock prompt without clearance');
    equal(told.filter((t) => t === 'GLASSWAKE ARCHIVE: NAVY CLEARANCE REQUIRED').length, 1, 'told once per approach');
    w.host.ship.x = st.x + 9000;
    prompts(w);
    w.host.ship.x = st.x; prompts(w);
    equal(told.filter((t) => t === 'GLASSWAKE ARCHIVE: NAVY CLEARANCE REQUIRED').length, 2, 'told again on the next approach');
    w.beginDock(w.host, st);
    ok(w.host.dockSeq.phase === 0 && !w.host.docked, 'docking refused');
  });
  inWorld({ id: 'glasswake', flags: ['key:clearance'] }, (w, told) => {
    const st = approach(w);
    prompts(w);
    equal(w.host.dockPrompt, st, 'dock prompt with clearance');
    ok(!told.some((t) => t.includes('CLEARANCE')), 'not told');
  });
});

check('key_no_barred_contracts', () => {
  const boards = (w: World, barred: boolean): void => {
    const archive = w.stations.find((st) => st.def.name === 'GLASSWAKE ARCHIVE')!;
    const list = w.stations.map((st) => ({ name: st.def.name, x: st.x, y: st.y, type: st.def.type }));
    let deliveries = 0;
    for (const port of w.stations.slice(0, 3)) {
      for (let seed = 0; seed < 24; seed++) {
        port.missionClock = -1;
        w.time = seed;
        w.dock(w.host, port, undefined, true);
        equal(port.missions.length, 3, port.def.name);
        if (!barred) deepEqual(port.missions, generateMissions(port.index, list, 777 + port.index * 13 + seed, w.sectorIndex));
        for (const m of port.missions) {
          if (m.target !== archive.index) continue;
          ok(!barred, `${port.def.name}, seed ${seed}: ${m.title}`);
          if (m.kind === 'deliver') deliveries++;
        }
      }
    }
    if (!barred) ok(deliveries > 0, 'Glasswake can be a delivery target');
  };
  inWorld({ id: 'deacon_price' }, (w) => boards(w, true));
  inWorld({ id: 'deacon_price', flags: ['key:clearance'] }, (w) => boards(w, false));
  inWorld('off', (w) => boards(w, false));
});

check('rating_units_match', () => {
  for (const gate of Object.keys(GATE_FIGHTS) as GateId[]) {
    const { loadout, score } = purchaseLadder(gate).find((rung) => rung.loadout.cls === C_FIGHTER && rung.step === 'shields 2')!;
    const sc = storyScenario(GATE_FIGHTS[gate][0]);
    fight(scenario(loadout.cls, gate, 0), 1, {
      setup: (w) => {
        w.story.resume({ id: gate, flags: [...(sc.flags ?? [])], timer: -1, log: [], complete: false, ending: '' });
        w.host.ship.setUpgrades(loadout.upgrades);
        w.loadFits(w.host, loadout.guns);
        equal(w.storyRating(), score, gate);
      },
    });
  }
});

check('key_descent', () => {
  // (GRAXIS is a gas giant: its dive is onto the Spindle's hull, in its ring.)
  const dive = (w: World, planet: string): void => { w.host.descendPrompt = planet === 'GRAXIS' ? TRENCH_SURFACE : surfaceIndexOf(2, planet); ok(w.host.descendPrompt >= 0, planet); w.requestDescend(w.host); };
  for (const planet of ['GRAXIS', 'LUMEN SHARD']) {
    inWorld({ id: 'tail' }, (w, told) => {
      dive(w, planet);
      equal(w.descent.phase, 0, `${planet} refused`);
      ok(told.includes('CLOUD-SKIMMER FIELD NEEDED TO DIVE'), 'told');
    });
    inWorld({ id: 'tail', flags: ['key:skimmer'] }, (w, told) => {
      dive(w, planet);
      equal(w.descent.phase, 1, `${planet} allowed`);
      ok(!told.includes('CLOUD-SKIMMER FIELD NEEDED TO DIVE'));
    });
  }
});

check('key_clamp_board', () => {
  const capital = (w: World, tag: string): Ship => {
    ok(w.spawnStoryShips(tag === 'boss' ? 'boss' : 'flagship'), tag);
    const s = w.ships.find((q) => q.alive && q.tag === 'boss')!;
    ok(s, 'a boss ship');
    s.shield = 0;
    return s;
  };
  inWorld({ id: 'graxis_run' }, (w) => { const s = capital(w, 'boss'); ok(!w.boardable(w.host, s), 'no boarding without the clamp'); });
  inWorld({ id: 'graxis_run', flags: ['key:clamp'] }, (w) => { const s = capital(w, 'boss'); ok(w.boardable(w.host, s), 'boarding with the clamp'); });
  // An ordinary raider stays boardable.
  inWorld({ id: 'graxis_run' }, (w) => {
    ok(w.spawnStoryShips('boss'));
    const s = w.ships.find((q) => q.alive && q.tag === 'boss')!;
    s.tag = 'test'; s.shield = 0;
    ok(w.boardable(w.host, s), 'a plain hostile warship is boardable');
  });
});

check('key_skimmer_shield', () => {
  const shield = (w: World): number => { w.update(0.02); return w.host.ship.shieldMax; };
  let base = 0, regen = 0, rated = 0;
  inWorld({ id: 'tail' }, (w) => {
    base = shield(w);
    regen = w.host.ship.shieldRegen;
    rated = w.storyRating();
    ok(base > 0);
    equal(w.host.ship.shieldK, 1);
  });
  inWorld({ id: 'tail', flags: ['key:skimmer'] }, (w) => {
    ok(Math.abs(shield(w) - base * 1.15) < 1e-6, `shield ${w.host.ship.shieldMax} is x1.15 of ${base}`);
    ok(Math.abs(w.host.ship.shieldRegen - regen) < 1e-6, 'the field leaves shield regen unchanged');
    ok(w.storyRating() > rated, 'the rating counts the field');
    // Refitting keeps the bonus and never compounds it.
    w.host.ship.setUpgrades([1, 0, 0, 0]);
    const fitted = w.host.ship.shieldMax;
    w.update(0.02); w.update(0.02);
    equal(w.host.ship.shieldMax, fitted);
    w.host.ship.setUpgrades([0, 0, 0, 0]);
    ok(Math.abs(w.host.ship.shieldMax - base * 1.15) < 1e-6);
  });
  inWorld({ id: 'end_open', complete: true, flags: ['key:skimmer'] }, (w) => {
    w.update(0.02);
    equal(w.host.ship.shieldK, 1.15, 'the skimmer stays fitted after the ending');
    // (A guest's mirror reads the same bonus for its rating lines: it never fits shields itself.)
    Object.assign(w, { mirror: true });
    ok(w.storySkimmer(), "a guest's mirror still counts the skimmer after the ending");
  });
});

check('key_old_save', () => {
  // Saves made before keys have no key flags: every place they could reach stays open.
  for (const [id, complete] of [['archivist', false], ['hive_found', false], ['offer', false], ['end_open', true]] as const) {
    inWorld({ id, complete, old: true }, (w, told) => {
      ok(w.unlocked(1) && w.unlocked(2), `${id}: Ember and Azure open`);
      ok(w.keyHeld('clearance'), `${id}: military stock sold`);
      w.host.descendPrompt = TRENCH_SURFACE;
      w.requestDescend(w.host);
      ok(!told.includes('CLOUD-SKIMMER FIELD NEEDED TO DIVE'), `${id}: Graxis divable`);
      equal(w.descent.phase, 1);
    });
  }
  for (const [id, lastOpen] of [['tail', 1], ['manifest_lead', 1], ['broker', 1], ['end_legacy', 4]] as const) {
    const routes = (w: World) => SECTORS.map((_, i) => w.unlocked(i));
    inWorld({ id, old: true }, (w) => {
      const expected = SECTORS.map((_, i) => i <= lastOpen);
      deepEqual(routes(w), expected, `${id}: all the original routes stay open`);
      const save = w.story.snapshot();
      equal(save.keys, 1);
      w.story.resume(save);
      deepEqual(routes(w), expected, `${id}: the original routes survive another save`);
    });
    inWorld({ id }, (w) => {
      const expected = id === 'end_legacy' ? [true, true, true, true, false] : [true, false, false, false, false];
      deepEqual(routes(w), expected, `${id}: the current key locks apply`);
    });
  }
  inWorld({ id: 'offer', old: true }, (w) => ok(w.keyHeld('clamp')));
  inWorld({ id: 'ashgrave', old: true }, (w) => ok(w.keyHeld('clamp')));
  // A session save from before keys: master opened every route in a session, so it keeps the route keys (Cinder Veil has
  // none and opens by stage, as in a new session), but never the skimmer's or the clamp's bonuses early.
  for (const [id, expected] of [['reyes', [true, true, true, false, true]], ['hunted', [true, true, true, true, true]]] as const) {
    inWorld({ id: 'tail' }, (w) => {
      w.story.resume({ id, flags: [], timer: -1, log: [], complete: false, ending: '' }, 0, false, true);
      deepEqual(SECTORS.map((_, i) => w.unlocked(i)), [...expected], `${id}: an old session keeps its routes`);
      if (id === 'reyes') ok(!w.story.flags.has('key:skimmer') && !w.story.flags.has('key:clamp'), 'no early bonuses');
      w.story.resume({ id, keys: 1, flags: [], timer: -1, log: [], complete: false, ending: '' }, 0, false, true);
      equal(w.unlocked(4), false, `${id}: a new session save keeps the chart lock`);
    });
  }
});

check('free_play_unchanged', () => {
  const noKeys = (w: World, label: string): void => {
    for (let i = 0; i < SECTORS.length; i++) ok(w.unlocked(i), `${label}: sector ${i}`);
    for (const k of KEY_IDS) ok(w.keyHeld(k), `${label}: ${k}`);
    equal(w.campaignRuns(), false, label);
    w.update(0.02);
    equal(w.host.ship.shieldK, 1, `${label}: no x1.15`);
  };
  inWorld('off', (w) => noKeys(w, 'no campaign'));
  inWorld({ id: 'end_open', complete: true }, (w) => noKeys(w, 'finished campaign'));
  inWorld({ id: 'call' }, (w) => {
    (w as unknown as { multiplayer: boolean }).multiplayer = true;
    noKeys(w, 'arena');
  });
  // And a running campaign still starts with only the home sector open.
  inWorld({ id: 'call' }, (w) => { ok(w.campaignRuns()); ok(!w.unlocked(1) && !w.unlocked(2) && !w.unlocked(3) && !w.unlocked(4)); });
});

function enterGate(st: Story, id = 'deacon_price', flags: string[] = [], earned = 600, jobs = 1): void {
  st.active = true;
  st.resume({ id, flags, timer: -1, log: [], complete: false, ending: '',
    interlude: { by: INTERLUDES[id].contact, earned, jobs, t: 0, next: INTERLUDES[id].checkIn, hush: false } });
}

function hearGate(st: Story): void {
  for (let i = 0; i < 30 && st.interlude && st.talking && !st.choosing; i++) { st.chars = 999; st.advance(); }
}

function crewGate(w: World): { coop: CoopStory; guest: Pilot } {
  // Use the fight fixture's world with a two-pilot party, as on an authoritative session host.
  const guest = w.addPilot({ cls: w.host.ship.cls });
  Object.assign(w, { coopStory: true });
  return { coop: new CoopStory(w), guest };
}

/** The written gate line of an interlude, up to its {missing} token (what a gate check-in opens with). */
function gateLead(id: string): string {
  const g = INTERLUDES[id].gate[0];
  const t = typeof g === 'string' ? g : g.say;
  return t.slice(0, t.indexOf('{'));
}
check('gate_no_bypass', () => inWorld('off', (w) => {
  const { coop, guest } = crewGate(w);
  enterGate(w.story);
  w.host.ship.setUpgrades([1, 0, 0, 0]);
  guest.ship.setUpgrades([1, 0, 0, 0]);
  const st = w.story;
  let score = 0;
  w.storyRating = () => score;
  ok(!st.continueStory());
  ok(!coop.goOn(w.host) && !coop.goOn(guest));

  score = Math.ceil(gateBar('deacon_price', w.difficulty, 0) * w.storyScale);
  const save = st.snapshot();
  st.resume({ ...save, interlude: { ...save.interlude!, hush: true } });
  st.update(st.interlude!.checkIn);
  hearGate(st);
  ok(st.choosing && st.choices[0].act === 'ready');
  score = 0;
  ok(!coop.vote(w.host, 0) && !coop.vote(guest, 0));
  for (let i = 0; i < 3; i++) {
    w.story.update(w.story.interlude!.checkIn);
    ok(st.text.startsWith(gateLead('deacon_price')));
    ok(st.text.includes(st.missing()[0]), 'the check-in says what is missing');
    const mirror = new Story(KEY_HOST);
    mirror.fromRecord(st.record());
    mirror.fromChannel(st.channel([]));
    equal(mirror.text, st.text, 'the guest sees the resolved check-in');
    hearGate(st);
    ok(st.interlude && !st.choosing && !st.talking);
  }
}));

check('gate_met_calls', () => inWorld('off', (w) => {
  w.difficulty = D_NORMAL;
  enterGate(w.story);
  w.host.ship.setUpgrades([1, 0, 0, 0]);
  w.storyRating = () => gateBar('deacon_price', w.difficulty, 0);
  ok(w.story.goalsMet);
  w.story.update(INTERLUDE_MIN);
  ok(w.story.talking && w.story.speaker === 'deacon' && w.story.text === (typeof INTERLUDES.deacon_price.busy[0] === 'string' ? INTERLUDES.deacon_price.busy[0] : INTERLUDES.deacon_price.busy[0].say));
  hearGate(w.story);
  equal(w.story.current?.id, 'deacon_price');
}));

check('gate_lines_name_missing', () => {
  for (const [id, d] of Object.entries(INTERLUDES)) {
    ok(d.gate.length > 0, id);
    for (const line of d.gate) ok((typeof line === 'string' ? line : line.say).includes('{missing}'), id);
  }
});

check('gate_busy_call_loses_goal', () => inWorld('off', (w) => {
  const st = w.story;
  enterGate(st);
  w.host.ship.setUpgrades([1, 0, 0, 0]);
  w.storyRating = () => gateBar('deacon_price', w.difficulty, 0);
  st.update(INTERLUDE_MIN);
  ok(st.talking && st.text === (typeof INTERLUDES.deacon_price.busy[0] === 'string' ? INTERLUDES.deacon_price.busy[0] : INTERLUDES.deacon_price.busy[0].say));
  w.storyRating = () => 0;
  hearGate(st);
  ok(st.interlude && !st.talking && !st.current);
  st.update(st.interlude.checkIn - INTERLUDE_MIN);
  ok(st.text.startsWith(gateLead('deacon_price')));
}));

check('gate_old_hush_ready', () => inWorld('off', (w) => {
  const { coop, guest } = crewGate(w);
  const st = w.story;
  enterGate(st);
  w.host.ship.setUpgrades([1, 0, 0, 0]);
  guest.ship.setUpgrades([1, 0, 0, 0]);
  const met = Math.ceil(gateBar('deacon_price', w.difficulty, 0) * w.storyScale);
  w.storyRating = () => met;
  const save = st.snapshot();
  st.resume({ ...save, interlude: { ...save.interlude!, hush: true } });
  const checkIn = st.interlude!.checkIn;
  const offer = (): void => {
    st.update(checkIn);
    hearGate(st);
    deepEqual(st.choices.map((c) => c.text), ['READY.', 'NOT YET.']);
  };

  offer();
  w.storyRating = () => 0;
  equal(st.choose(0), null);
  ok(!coop.vote(w.host, 0) && !coop.vote(guest, 0));
  st.update(0);
  ok(st.text.startsWith(gateLead('deacon_price')) && !st.choosing);
  hearGate(st);

  w.storyRating = () => met;
  offer();
  equal(st.choose(1)?.act, 'wait');
  hearGate(st);
  ok(st.interlude && !st.talking);
  equal(st.current, null);

  offer();
  equal(st.choose(0)?.act, 'ready');
  hearGate(st);
  equal(st.current?.id, 'deacon_price');
}));

check('gate_ready_reply_loses_goal', () => inWorld('off', (w) => {
  const st = w.story;
  enterGate(st);
  w.host.ship.setUpgrades([1, 0, 0, 0]);
  w.storyRating = () => gateBar('deacon_price', w.difficulty, 0);
  const save = st.snapshot();
  st.resume({ ...save, interlude: { ...save.interlude!, hush: true } });
  st.update(st.interlude!.checkIn);
  hearGate(st);
  equal(st.choose(0)?.act, 'ready');
  ok(st.replying);
  w.storyRating = () => 0;
  hearGate(st);
  ok(st.interlude && !st.current && !st.talking);
}));

check('gate_first_upgrade', () => inWorld('off', (w) => {
  enterGate(w.story);
  w.host.ship.setUpgrades([0, 0, 0, 0]);
  equal(w.storyKit().upgrades, 0);
  w.loadFits(w.host, [{ weapon: W_LASER, tier: 2 }]);
  equal(w.storyKit().upgrades, 1);
  ok(w.story.goals.find((g) => g.text.startsWith('FIT'))?.done);
}));

check('gate_coop_sum', () => {
  const bar = gateBar('deacon_price', D_NORMAL, 0);
  const rung = purchaseLadder('deacon_price').find(({ score, loadout }) =>
    score < bar && 2 * score > bar * (1 + PARTY_HULL) && loadout.upgrades.some((level) => level > 0));
  ok(rung, 'a loadout below the solo bar but enough for each pilot in a pair');
  inWorld('off', (w) => {
    w.difficulty = D_NORMAL;
    enterGate(w.story);
    const fit = (p: Pilot): void => {
      p.ship.setUpgrades(rung.loadout.upgrades);
      w.loadFits(p, rung.loadout.guns);
      ok(rating(loadoutOf(p.ship, false)) < bar);
    };
    fit(w.host);
    ok(!w.story.goalsMet);
    const { guest } = crewGate(w);
    fit(guest);
    equal(w.storyRating(), 2 * rung.score);
    ok(w.storyRating() > bar * w.storyScale && w.story.goalsMet);
  }, rung.loadout.cls);
});

function ratingTarget(st: Story): number {
  const goal = st.goals.find((g) => g.text.startsWith('SHIP RATING '));
  ok(goal, 'live rating goal');
  ok(goal.n !== undefined, 'calibrated rating bar');
  return goal.n;
}

check('gate_difficulty', () => inWorld('off', (w) => {
  enterGate(w.story);
  for (const difficulty of [D_EASY, D_HARD]) {
    w.difficulty = difficulty;
    equal(ratingTarget(w.story), gateBar('deacon_price', difficulty, 0));
  }
}));

check('gate_allies', () => inWorld('off', (w) => {
  const difficulty = GATE_BARS.trench_run.bars.findIndex((row) =>
    Number.isFinite(row[0]) && Number.isFinite(row[4]) && row[0] !== row[4]);
  ok(difficulty >= 0, 'a calibrated difficulty distinguishes zero and four allies');
  w.difficulty = difficulty;
  const targets = [0, 4].map((k) => {
    enterGate(w.story, 'trench_run', [...ALLY_FLAGS[k]]);
    equal(storyAllies(w.story.flags).count, k);
    const target = ratingTarget(w.story);
    equal(target, gateBar('trench_run', difficulty, k));
    return target;
  });
  notEqual(targets[0], targets[1]);
}));

check('gate_nan_bar', () => inWorld('off', (w) => {
  const rows = GATE_BARS.trench_run.bars;
  const row = rows[D_NORMAL];
  rows[D_NORMAL] = [row[0], NaN];
  try {
    w.difficulty = D_NORMAL;
    enterGate(w.story, 'trench_run', [...ALLY_FLAGS[4]]);
    w.host.ship.hull = w.host.ship.hullMax;
    w.storyRating = () => 1e6;
    deepEqual(w.story.missing(), ['SHIP RATING BAR UNAVAILABLE']);
    ok(!w.story.continueStory());
  } finally {
    rows[D_NORMAL] = row;
  }
}));

check('gate_save', () => inWorld('off', (w) => {
  w.difficulty = D_NORMAL;
  enterGate(w.story);
  w.host.ship.setUpgrades([1, 0, 0, 0]);
  w.storyRating = () => 0;
  const save = JSON.parse(JSON.stringify(w.saveState()));
  w.loadState(save);
  ok(w.story.interlude && !w.story.continueStory());
  w.storyRating = () => gateBar('deacon_price', w.difficulty, 0);
  ok(w.story.continueStory());
  hearGate(w.story);
  equal(w.story.current?.id, 'deacon_price');
}));


for (const name of only ?? []) if (!ran.has(name)) { failures++; console.error(`FAIL: GATE_CHECK names no check called ${name}`); }
console.log(failures ? `${failures} FAILED` : 'OK');
if (failures) process.exitCode = 1;
