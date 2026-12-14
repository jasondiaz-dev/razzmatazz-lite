/**
 * Walks every route through "The Inheritance" (src/game/story.ts) with the game's own Story class:
 * from the first beat, under every combination of the opening's flags and starter ship, it takes
 * every reply Razz can give and every way each mission can turn out (done, failed, the flagship
 * captured), and checks that
 *   - every beat the routes name exists, and every beat is reached by some route;
 *   - every route ends in an ending, with no dead ends and no loops;
 *   - every conversation offers at least one reply Razz can afford, and no reply list grows beyond its expected size;
 *   - lines fit the comms box;
 *   - the hive detour on LUMEN SHARD goes each of its ways (skipped, done, failed in the air, failed in the
 *     hive, the recorder found before Locke asked) and chapter 5 and the endings remember the proof;
 * then prints the graph, the endings and how many routes reach each.
 *
 *   npm run test:story
 */
import { BEAT, BEATS, START, LEGACY, Story, type Outcome, type StoryHost } from '../../src/game/story';

let failures = 0;
const fail = (msg: string): void => { failures++; console.error(`FAIL: ${msg}`); };

// ---- static checks ----------------------------------------------------------------------------
const ids = new Set(BEATS.map((b) => b.id));
if (ids.size !== BEATS.length) fail('duplicate beat ids');
const routeTargets = (r: unknown): string[] => (r === undefined ? [] : typeof r === 'string' ? [r] : (r as { to: string }[]).map((x) => x.to));
for (const b of BEATS) {
  for (const t of [...routeTargets(b.next), ...routeTargets(b.fail), ...routeTargets(b.captured), ...(b.choices ?? []).map((c) => c.go).filter((g): g is string => !!g)])
    if (!ids.has(t)) fail(`${b.id}: route to unknown beat '${t}'`);
  if (!b.ending && b.next === undefined && !(b.choices ?? []).every((c) => c.go)) fail(`${b.id}: no next beat and not an ending`);
  const canFail = !!b.limit || !!b.failOnDeath || b.trigger === 'escort';
  if (canFail && b.fail === undefined) fail(`${b.id}: can fail but has no failure route`);
  if (!canFail && b.fail !== undefined) fail(`${b.id}: has a failure route but nothing that can fail it`);
  if (b.trigger !== 'talk' && (b.choices ?? []).some((c) => c.go)) fail(`${b.id}: only talk beats may route by reply`);
  if (b.ending && (b.next !== undefined || b.fail !== undefined)) fail(`${b.id}: an ending with somewhere to go`);
  if ((b.trigger === 'station' || b.trigger === 'dock' || b.trigger === 'planet' || b.trigger === 'hive') && !b.target) fail(`${b.id}: no target`);
  if ((b.trigger === 'pirates' || b.trigger === 'boss' || b.trigger === 'escort') && !b.spawn) fail(`${b.id}: nothing spawned to fight or escort`);
  const all = [...b.lines, ...(b.choices ?? []).flatMap((c) => c.reply)].map((l) => (typeof l === 'string' ? l : l.say));
  for (const l of all) if (l.length > 116) fail(`${b.id}: line too long for the comms box (${l.length}): ${l}`);
  for (const c of b.choices ?? []) if (c.text.length > 44) fail(`${b.id}: reply too long (${c.text.length}): ${c.text}`);
}
for (const id of LEGACY) if (!ids.has(id)) fail(`legacy map names unknown beat '${id}'`);

// ---- every route --------------------------------------------------------------------------------
let funds = 1e9;
const host: StoryHost = {
  spawnStoryShips: () => true,
  distanceTo: () => Infinity,
  storyReward: () => {},
  storyFailed: () => {},
  storyDismiss: () => {},
  storyClock: () => true,
  funds: () => funds,
};

interface State { id: string; flags: string[] }
const keepsWitnessFlag = (id: string, flag: string): boolean =>
  (id === 'ghost_signal' || id === 'ghost_found') && (flag === 'mara_cuts:ok' || flag === 'met_jax');
// These replies are walked, but their two flags have no effect on later routes or offers.
const key = (s: State): string => BEAT[s.id].chapter === 6
  ? `${s.id}|${s.flags.filter((f) => keepsWitnessFlag(s.id, f)).sort().join(',')}`
  : `${s.id}|${s.flags.filter((f) => f !== 'blame_deacon' && f !== 'defend_deacon').sort().join(',')}`;

for (const b of BEATS.filter((b) => b.chapter === 6)) {
  const branches = [b.next, b.fail, b.captured].flatMap((r) => Array.isArray(r) ? r : []);
  for (const { if: cond } of [...branches, ...(b.choices ?? [])]) {
    for (const token of cond?.split(/[&|]/) ?? []) {
      const flag = token.trim().replace(/^!/, '');
      if (!keepsWitnessFlag(b.id, flag)) fail(`${b.id}: route memo key omits condition flag '${flag}'`);
    }
  }
}

/** A story placed at the start of a beat with these flags. */
function at(s: State): Story {
  const st = new Story(host);
  st.resume({ id: s.id, flags: s.flags, timer: -1, log: [], complete: false, ending: '' });
  return st;
}

/** Play the contact's lines out; returns true if replies are on offer. */
function talkOut(st: Story): boolean {
  for (let i = 0; i < 200 && st.line >= 0 && !st.choosing; i++) st.advance();
  return st.choosing;
}

/** Where a beat can lead: one result per reply and outcome (the next beat's state, or an ending). */
function successors(s: State): { to: State | null; ending: string; how: string }[] {
  const b = BEAT[s.id];
  const out: { to: State | null; ending: string; how: string }[] = [];
  const probe = at(s);
  const offered = talkOut(probe) ? probe.choices.length : 0;
  if (b.choices?.length) {
    if (offered < 1) fail(`${s.id} with [${s.flags}]: no reply offered`);
    const max = b.id === 'hive_mara' ? 4 : 3;
    if (offered > max) fail(`${s.id} with [${s.flags}]: ${offered} replies offered (expected up to ${max})`);
    // And when Razz is broke, something must still be sayable.
    funds = 0;
    const poor = at(s);
    if (talkOut(poor) && poor.choices.length < 1) fail(`${s.id}: nothing Razz can afford to say`);
    if (!poor.choosing && b.choices.length) fail(`${s.id}: no reply offered when broke`);
    funds = 1e9;
  }
  const outcomes: Outcome[] = b.trigger === 'talk' ? [] : ['ok'];
  if (b.trigger !== 'talk' && (b.limit || b.failOnDeath || b.trigger === 'escort')) outcomes.push('fail');
  if (b.trigger === 'boss') outcomes.push('captured');
  for (let c = 0; c < Math.max(1, offered); c++) {
    const runs: (Outcome | null)[] = b.trigger === 'talk' ? [null] : outcomes;
    for (const o of runs) {
      const st = at(s);
      if (talkOut(st)) {
        const said = st.choices[c]?.text ?? '';
        st.choose(c);
        for (let i = 0; i < 200 && st.line >= 0; i++) st.advance();
        if (o) st.settle(o);
        const how = `${said || '(no reply)'}${o ? ` / ${o}` : ''}`;
        out.push(st.complete ? { to: null, ending: st.ending, how } : { to: { id: st.id, flags: [...st.flags] }, ending: '', how });
      } else {
        for (let i = 0; i < 200 && st.line >= 0; i++) st.advance();
        if (o) st.settle(o);
        out.push(st.complete ? { to: null, ending: st.ending, how: o ?? '' } : { to: { id: st.id, flags: [...st.flags] }, ending: '', how: o ?? '' });
      }
    }
  }
  return out;
}

const reached = new Set<string>();
const endings = new Map<string, number>();
const edges = new Map<string, Set<string>>();
/** Routes from each state to an ending (memoised); a state on the current path is a loop. */
const memo = new Map<string, number>();
const onPath = new Set<string>();
let states = 0;

function walk(s: State, path: string[]): number {
  const k = key(s);
  if (onPath.has(k)) { fail(`loop: ${[...path, s.id].join(' -> ')}`); return 0; }
  const m = memo.get(k);
  if (m !== undefined) return m;
  onPath.add(k);
  states++;
  reached.add(s.id);
  let routes = 0;
  const next = successors(s);
  if (!next.length) fail(`dead end at ${s.id} with [${s.flags}]`);
  for (const n of next) {
    if (!edges.has(s.id)) edges.set(s.id, new Set());
    if (n.to) {
      edges.get(s.id)!.add(n.to.id);
      routes += walk(n.to, [...path, s.id]);
    } else {
      edges.get(s.id)!.add(`[${n.ending}]`);
      reached.add(n.ending);
      endings.set(n.ending, (endings.get(n.ending) ?? 0) + 1);
      routes += 1;
    }
  }
  onPath.delete(k);
  memo.set(k, routes);
  return routes;
}

// Each start retains its opening, starter ship or prologue flags. Release its memo before walking the next.
let total = 0;
for (const a of ['', 'cold', 'warm', 'doubt'])
  for (const t of ['', 'suspicious', 'trusting'])
    for (const ship of ['ship_fighter', 'ship_shuttle', 'ship_transport']) {
      const flags = [a, t, ship].filter(Boolean);
      const st = new Story(host);
      st.begin(flags, []);
      if (st.id !== START) fail('begin() did not start at the first beat');
      memo.clear();
      total += walk({ id: st.id, flags: [...st.flags] }, []);
    }

// A legacy save can have lost Mara before the campaign tracked meeting Jax.
const migrated = new Story(host);
migrated.resume({ id: 'long_trail', flags: ['mara_cuts:ok'], timer: -1, log: [], complete: false, ending: '' });
migrated.skipInterlude();
memo.clear();
walk({ id: migrated.id, flags: [...migrated.flags] }, []);

// Sessions skip the opening and vote on Telk's call instead.
const session = new Story(host);
session.start('crew_call');
memo.clear();
total += walk({ id: session.id, flags: [...session.flags] }, []);

for (const b of BEATS) if (!reached.has(b.id)) fail(`beat '${b.id}' is never reached`);
const endingIds = BEATS.filter((b) => b.ending).map((b) => b.id);
for (const e of endingIds) if (!endings.has(e)) fail(`ending '${e}' is never reached`);
for (const id of ['end_open', 'end_dark', 'end_sold', 'end_quiet']) if (!endings.has(id)) fail(`missing Chapter 6 ending: ${id}`);

// Old saves: every place on the original line resumes onto a beat of the graph.
for (let i = 0; i < LEGACY.length; i++) {
  const st = new Story(host);
  st.resume(null, i, false);
  if (st.id !== LEGACY[i] || st.complete) fail(`legacy beat ${i} resumed at ${st.id}`);
}
{
  const st = new Story(host);
  st.resume(null, 11, true);
  if (st.complete || st.id !== 'ghost_signal' || !st.interlude) fail('a completed legacy save did not resume at the Chapter 6 interlude');
}

// ---- the hive detour, way by way ---------------------------------------------------------------
{
  /** Hear the contact out, answer with the reply starting `pick`, hear the answer, settle the mission. */
  const play = (st: Story, pick: string | null, o: Outcome | null = null): void => {
    if (talkOut(st) && pick !== null) {
      const i = st.choices.findIndex((c) => c.text.startsWith(pick));
      if (i < 0) fail(`${st.id}: no reply '${pick}' (offered: ${st.choices.map((c) => c.text).join(' / ')})`);
      st.choose(Math.max(0, i));
    }
    for (let i = 0; i < 200 && st.line >= 0; i++) st.advance();
    if (o) st.settle(o);
  };
  const way = (name: string, steps: [string | null, Outcome | null][], ids: string[], end: string, flags: string[]): Story => {
    const st = at({ id: 'hive_call', flags: [] });
    const seen = [st.id];
    let gate = false;
    for (const [pick, o] of steps) {
      play(st, pick, o);
      // (Going down meets the hive_descent gate first: docs/pacing.md. The descent starts once it is over.)
      if (st.id === 'hive_descent' && st.interlude) { gate = true; st.skipInterlude(); }
      seen.push(st.id);
    }
    if (ids.includes('hive_descent') && !gate) fail(`hive, ${name}: no gate before the descent`);
    if (seen.join('>') !== ids.join('>')) fail(`hive, ${name}: went ${seen.join(' > ')}, not ${ids.join(' > ')}`);
    if (st.id !== end) fail(`hive, ${name}: ended at ${st.id}, not ${end}`);
    for (const f of flags) if (f.startsWith('!') ? st.flags.has(f.slice(1)) : !st.flags.has(f)) fail(`hive, ${name}: flag ${f}`);
    return st;
  };
  way('skipped', [['NOT NOW', null]], ['hive_call', 'offer'], 'offer', ['hive:skipped', '!hive:proof']);
  way('skipped after asking', [["WHAT'S DOWN", null], ['NOT NOW', null]], ['hive_call', 'hive_wings', 'offer'], 'offer', ['hive:skipped']);
  const done = way('done', [["I'LL GO DOWN", null], [null, 'ok'], [null, 'ok'], ['WHO IS', null], ["I'M HERE", null]],
    ['hive_call', 'hive_descent', 'hive_cave', 'hive_found', 'hive_mara', 'offer'], 'offer', ['hive:proof', 'hive_cave:ok']);
  way('failed in the air', [["I'LL GO DOWN", null], [null, 'fail'], ['I WAS CLOSE', null]],
    ['hive_call', 'hive_descent', 'hive_lost', 'offer'], 'offer', ['hive_descent:fail', 'hive:fail', '!hive:proof']);
  way('failed in the hive', [["I'LL GO DOWN", null], [null, 'ok'], [null, 'fail'], ["IT'S STILL", null]],
    ['hive_call', 'hive_descent', 'hive_cave', 'hive_lost', 'offer'], 'offer', ['hive_cave:fail', 'hive:fail', '!hive:proof']);
  // Halvarn knows, and a new answer to his terms; the endings say the order went public.
  // (Chapter 4 to 5 has an interlude first: docs/pacing.md. Halvarn speaks once it is over.)
  if (!done.interlude) fail('hive: no interlude before Halvarn');
  done.skipInterlude();
  talkOut(done);
  if (!done.text && !done.choosing) fail('hive: Halvarn says nothing');
  const st = at({ id: 'offer_terms', flags: ['hive:proof'] });
  talkOut(st);
  if (!st.choices.some((c) => c.text.includes('KILL ORDER'))) fail("hive: no kill-order answer to Halvarn's terms");
  const lines = (id: string, flags: string[]): string[] => { const q = at({ id, flags }); const out: string[] = []; for (let i = 0; i < 50 && q.line >= 0 && !q.choosing; i++) { out.push(q.text); q.advance(); q.chars = 999; } return out; };
  if (!lines('offer', ['hive:proof']).some((l) => /recorder/i.test(l))) fail('hive: Halvarn does not mention the recorder');
  if (lines('offer', []).some((l) => /recorder/i.test(l))) fail('hive: Halvarn mentions a recorder nobody found');
  for (const e of BEATS.filter((b) => b.ending)) {
    if (!e.proof) fail(`${e.id}: no epilogue for the proof`);
    const q = new Story(host);
    q.resume({ id: e.id, flags: ['hive:proof'], timer: -1, log: [], complete: true, ending: e.id });
    if (!q.proofText || !q.epilogue.endsWith(q.proofText)) fail(`${e.id}: the epilogue leaves out the proof`);
  }
  // Found before Locke asked (on free flight): the call goes straight to the playback.
  const early = at({ id: 'graxis_run', flags: [] });
  early.onEvent('uncovered');
  if (!early.flags.has('hive:proof') || !early.log.length) fail('hive: an early find is not recorded');
  const q = at({ id: 'hive_call', flags: ['recorder', 'hive:proof'] });
  talkOut(q);
  if (q.choices.length !== 1) fail('hive: with the recorder aboard, Locke should only ask to hear it');
  play(q, 'I ALREADY');
  if (q.id !== 'hive_found') fail(`hive: an early find went to ${q.id}`);
  // In the hive before the sky was cleared: the recorder settles both.
  const slip = at({ id: 'hive_descent', flags: [] });
  play(slip, 'ANY');
  slip.onEvent('uncovered');
  slip.update(0.1);
  if (slip.id !== 'hive_found') fail(`hive: the recorder found past the broodmother went to ${slip.id}`);
  console.log('Hive detour: skipped, done, failed in the air, failed in the hive, found early, found past the broodmother.');
}

// ---- the report -----------------------------------------------------------------------------
console.log(`${BEATS.length} beats, ${endingIds.length} endings, ${states} distinct story states, ${total} routes from 36 solo starts and one session start.`);
for (const b of BEATS) console.log(`  ${b.id.padEnd(14)} ch${b.chapter} ${b.trigger.padEnd(7)} -> ${[...(edges.get(b.id) ?? [])].join(', ')}`);
console.log('Routes ending in each ending (counted once per distinct last state):');
for (const [e, n] of endings) console.log(`  ${e.padEnd(12)} ${BEAT[e].ending}: ${n}`);
if (failures) { console.error(`${failures} problem(s).`); process.exit(1); }
console.log('OK: every beat reachable, every route ends, no loops.');
