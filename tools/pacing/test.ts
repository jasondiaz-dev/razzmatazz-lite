/**
 * Story interludes (docs/pacing.md): the main story pauses between chapters so Razz can trade, take jobs and
 * upgrade.
 *   - each chapter break (and before the Ashgrave arc) starts an
 *     interlude, and the next call waits; including after ONE LAST CALL; none sits inside a timed beat;
 *   - CONTINUE THE STORY requires every goal; meeting them brings the call; the long check-in explains the gate;
 *   - the journal's entry and the HUD's line; goals checked off from real play in a World (credits, a contract
 *     put up for the story, an upgrade, a repair, ship rating); the contract board's nudge;
 *   - the interlude saved and loaded; an old mid-beat save meets the interlude at the next break;
 *   - every beat and ending still reachable, walking the graph through the interludes; no story in co-op.
 *
 *   npx rolldown tools/pacing/test.ts --file .gallery/pacing.mjs --platform node && node .gallery/pacing.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World } from '../../src/game/world';
import type { SaveData } from '../../src/game/save';
import { BEAT, BEATS, CONTACTS, INTERLUDES, INTERLUDE_MIN, INTERLUDE_PAY, START, Story, type Outcome, type StoryHost } from '../../src/game/story';
import { interludeLine, journalEntries } from '../../src/game/quests';
import { D_NORMAL } from '../../src/game/difficulty';
import { GATE_BARS, gateBar, type GateId } from '../../src/game/gateBars';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };

// ---- a story on its own, with a host whose numbers the test sets ---------------------------------
const kit = { upgrades: 0, repaired: false };
let shipRating = 0;
let funds = 1000;
let flying = true;
const host: StoryHost = {
  spawnStoryShips: () => true, distanceTo: () => Infinity, storyReward: (c) => { funds += c; }, storyFailed: () => {}, storyDismiss: () => {},
  storyClock: () => true, storyFlying: () => flying, funds: () => funds, storyKit: () => ({ ...kit }), storyRating: () => shipRating,
};
function reset(): void { kit.upgrades = 0; kit.repaired = false; shipRating = 0; funds = 1000; flying = true; }

// The QUICK calibration omits some gates. Supply a test-only row there so the pacing suite can play through them.
for (const gate of Object.keys(GATE_BARS) as GateId[]) {
  const rows = GATE_BARS[gate].bars;
  if (!rows[D_NORMAL].length) rows[D_NORMAL] = [gateBar('deacon_price', D_NORMAL, 0)];
}

function finishGoals(st: Story): void {
  funds += 2500;
  kit.upgrades = 1;
  kit.repaired = true;
  shipRating = 1e6;
  st.noteJob();
  st.update(0.25);
}
function at(id: string, flags: string[] = []): Story {
  const st = new Story(host);
  st.resume({ id, flags, timer: -1, log: [], complete: false, ending: '' });
  return st;
}
/** Hear the channel out (no replies), stopping where the story pauses or a pause ends (the next speaker is then on). */
function hear(st: Story): void {
  const il = st.interlude;
  for (let i = 0; i < 200 && st.line >= 0 && !st.choosing && st.interlude === il; i++) { st.chars = 999; st.advance(); }
}
/** Hear the contact out, answer `pick` (or the first), hear the answer. */
function talk(st: Story, pick = ''): void {
  hear(st);
  if (st.choosing) { st.choose(Math.max(0, st.choices.findIndex((c) => c.text.startsWith(pick)))); hear(st); }
}
function run(st: Story, sec: number): void { for (let t = 0; t < sec; t += 0.25) st.update(0.25); }
/** Play a beat to its end: talk it out, then settle its mission (talk beats settle themselves). */
function finish(st: Story, o: Outcome = 'ok', pick = ''): void {
  const b = st.current!;
  talk(st, pick);
  if (b.trigger !== 'talk' && st.current === b) st.settle(o);
}

console.log('Each break starts an interlude, and the next call waits:');
const BREAKS: [string, string[], string, Outcome, string][] = [
  // [beat, flags, the beat the interlude waits before, outcome, reply]
  ['deacon_meet', [], 'deacon_price', 'ok', ''],
  ['manifest_lead', [], 'reyes', 'ok', ''],
  ['deacon_burned', ['tail:fail'], 'broker', 'ok', ''],
  ['glasswake', ['reyes:ok'], 'archivist', 'ok', ''],
  ['glasswake', ['tail:fail', 'broker:ok'], 'archivist', 'ok', ''],
  ['hive_lost', ['hive:fail'], 'offer', 'ok', ''],
  ['hive_mara', ['hive:proof', 'recorder'], 'offer', 'ok', ''],
  ['mara_run', [], 'trench_run', 'ok', ''],
  ['shard_taken', ['hunted:fail'], 'trench_run', 'ok', ''],
  ['end_escape', [], 'ghost_signal', 'ok', ''],
];
for (const [from, flags, to, o, pick] of BREAKS) {
  reset();
  const st = at(from, flags);
  const by = BEAT[from].contact;
  finish(st, o, pick);
  const d = INTERLUDES[to];
  check(!!d && st.interlude === d && st.id === to && st.current === null, `${from} -> interlude before ${to}`);
  check(st.talking && st.speaker === by, `  ${CONTACTS[by].name} says why there is time ("${st.text.slice(0, 60)}...")`);
  hear(st);
  run(st, 10);
  check(!st.talking && st.current === null && st.timer < 0 && !st.fighting, '  and the next call waits (no objective, no clock, nobody sent in)');
}
{
  // The sold-out route also has to prepare for the Ashgrave.
  reset();
  const st = at('last_call', ['sold_out', 'double_cross:ok']);
  finish(st);
  check(st.interlude === INTERLUDES.trench_run && st.current === null, 'after ONE LAST CALL: the gate holds before the Seam');
  hear(st);
  check(!st.continueStory(), '  the sold-out route must meet the goals');
  finishGoals(st);
  check(st.continueStory(), '  the sold-out route can call once ready');
  hear(st);
  check(st.current?.id === 'trench_run' && !st.interlude, '  then the Seam begins');
  // Inside chapters: no interlude.
  for (const [from, o] of [['call', 'ok'], ['deacon_price', 'ok'], ['tail', 'fail'], ['reyes', 'ok'], ['broker', 'ok'], ['archivist', 'ok'], ['graxis_run', 'fail'], ['cache_lost', 'ok'], ['hunted', 'ok'], ['trench_run', 'ok'], ['rally', 'ok'], ['ghost_signal', 'ok'], ['event_horizon', 'ok']] as [string, Outcome][]) {
    const q = at(from);
    finish(q, o);
    if (q.interlude) check(false, `no interlude after ${from} (mid-chapter)`);
  }
  check(true, 'no interlude after a beat in the middle of a chapter');
  // No interlude ever sits inside a timed beat: clocks run out without one, and every interlude waits before
  // its beat begins (its clock starts only once the beat is entered).
  for (const id of ['tail', 'graxis_run', 'cache_lost']) {
    const q = at(id);
    talk(q);
    q.update(0.1);
    const t0 = q.timer;
    run(q, 5);
    if (!(t0 > 0 && q.timer < t0 && !q.interlude && q.current?.id === id)) check(false, `${id}: its clock runs, no interlude`);
  }
  for (const id of Object.keys(INTERLUDES)) {
    reset();
    const q = new Story(host);
    q.resume({ id, flags: [], timer: -1, log: [], complete: false, ending: '' });
    if (q.interlude) check(false, `${id}: a save at the start of the beat replays the beat, not an interlude`);
  }
  check(true, 'timed beats run their clocks with no interlude inside them');
}

console.log('CONTINUE THE STORY requires every goal:');
{
  reset();
  const st = at('reyes');
  finish(st);
  check(st.current?.id === 'glasswake', 'Reyes released the file: Glasswake Archive is next');
  finish(st);
  check(st.interlude === INTERLUDES.archivist, 'after Glasswake: an interlude before the archivist');
  check(!st.continueStory(), 'CONTINUE waits for missing goals');
  finishGoals(st);
  check(st.continueStory(), 'CONTINUE works once the goals are met');
  check(st.talking && st.speaker === 'locke', '  Dr. Locke calls');
  hear(st);
  check(st.current?.id === 'archivist' && !st.interlude, '  and the archivist beat begins');
  check(st.talking && st.text.startsWith('Forgive the intrusion'), "  with the beat's own lines");
  check(!st.continueStory(), 'CONTINUE with no interlude does nothing');
}

console.log('Meeting the goals brings the call:');
{
  reset();
  const st = at('deacon_meet');
  finish(st);
  hear(st);
  check(st.goals.length === 4 && st.goals.every((g) => !g.done), `goals: ${st.goals.map((g) => g.text).join('; ')}`);
  funds += 400;
  run(st, 1);
  check(st.goals[0].progress === '400/600' && !st.goals[0].done, 'credits earned count (400/600)');
  funds -= 300;
  run(st, 1);
  funds += 250;
  run(st, 1);
  check(st.goals[0].done, 'spending does not undo what was earned (650/600)');
  st.noteJob();
  check(st.goals[1].done && !st.goalsMet, 'a finished job checks off the contract goal');
  kit.upgrades = 1;
  shipRating = gateBar('deacon_price', D_NORMAL, 0);
  check(st.goalsMet, 'the upgrade and rating complete the gate');
  flying = false;
  run(st, INTERLUDE_MIN + 5);
  check(!st.talking, 'no call while Razz is docked');
  flying = true;
  run(st, 0.5);
  check(st.talking && st.speaker === 'deacon' && /busy/i.test(st.text), `in flight Deacon calls: "${st.text}"`);
  hear(st);
  check(st.current?.id === 'deacon_price' && st.talking, "  and Deacon's beat begins");
  // A newly completed gate still waits for the usual minimum before calling.
  reset();
  const q = at('mara_run');
  finish(q);
  hear(q);
  finishGoals(q);
  check(q.goalsMet && !q.talking, 'all goals met, but no call at once');
  run(q, INTERLUDE_MIN + 1);
  check(q.talking && q.speaker === 'locke', '  Dr. Locke calls a little later');
}

console.log('The long check-in explains what is required:');
{
  reset();
  const st = at('mara_run');
  finish(st);
  hear(st);
  const d = st.interlude!;
  run(st, d.checkIn - 5);
  check(!st.talking, `no check-in before ${d.checkIn} s`);
  run(st, 6);
  check(st.talking && st.speaker === 'locke', 'then Dr. Locke checks in');
  hear(st);
  check(!st.choosing && !st.talking && st.interlude === d, 'the gate closes the channel without a READY choice');
  finishGoals(st);
  check(st.talking, 'meeting the goals brings the call after a check-in');
  hear(st);
  check(st.current?.id === 'trench_run', 'after the call: on to the Seam');
}

console.log('The Chapter 6 interlude waits the same way:');
{
  reset();
  const st = at('end_escape', ['hunted:fail', 'trench_run:fail']);
  talk(st);
  check(!st.complete && st.interlude === INTERLUDES.ghost_signal, 'the Chapter 5 close starts an interlude');
  check(st.label === 'CH 6 THE LIVING', '  the save slot shows Chapter 6');
  hear(st);
  finishGoals(st);
  st.continueStory();
  hear(st);
  check(!st.complete && st.current?.id === 'ghost_signal', 'CONTINUE: chapter 6 begins');
}

console.log('Saves:');
{
  reset();
  const st = at('broker', ['tail:fail']);
  finish(st);
  finish(st);
  hear(st);
  funds += 500;
  run(st, 30);
  st.noteJob();
  const save = JSON.parse(JSON.stringify(st.snapshot()));
  check(save.id === 'archivist' && !!save.interlude && save.flags.includes('broker:ok'), 'the save holds the interlude and the flags as they stand');
  const q = new Story(host);
  q.resume(save);
  check(q.interlude === INTERLUDES.archivist && q.current === null && !q.talking, 'loaded: still in the interlude, the channel quiet');
  check(q.goals[0].progress === '500/2000' && q.goals[1].done, `  its progress kept (${q.goals.map((g) => `${g.text} ${g.done ? 'X' : g.progress}`).join('; ')})`);
  run(q, 1);
  funds += 100;
  run(q, 1);
  check(q.goals[0].progress === '600/2000', '  and goes on counting from there');
  check(q.label === 'CH 4 THE DISCOVERY', `  the slot says ${q.label}`);
  // An old save, in the middle of a beat: it replays the beat and meets the interlude at the next break.
  const old = new Story(host);
  old.resume({ id: 'manifest_lead', flags: ['deacon_trust', 'tail:ok'], timer: -1, log: [], complete: false, ending: '' });
  check(old.current?.id === 'manifest_lead' && !old.interlude, 'an old mid-beat save carries on with its beat');
  finish(old);
  check(old.interlude === INTERLUDES.reyes, '  and meets the interlude at the next break');
  // An old ending loads into the Chapter 6 interlude with an early check-in.
  const ended = new Story(host);
  ended.resume({ id: 'end_escape', flags: ['hunted:fail'], timer: -1, log: [], complete: true, ending: 'end_escape' });
  check(!ended.complete && ended.interlude === INTERLUDES.ghost_signal, 'an old ending loads into the Chapter 6 interlude');
  run(ended, 21);
  check(ended.talking && ended.speaker === 'razz', '  and Razz checks in about twenty seconds after loading');
}

console.log('Every beat and ending reachable through the interludes:');
{
  reset();
  funds = 1e9;
  const seen = new Set<string>(), reached = new Set<string>(), endings = new Set<string>();
  let pauses = 0, bad = 0;
  const queue: { id: string; flags: string[] }[] = [];
  for (const a of ['', 'cold']) for (const t of ['', 'trusting']) {
    const st = new Story(host);
    st.begin([a, t, 'ship_fighter'].filter(Boolean), []);
    queue.push({ id: st.id, flags: [...st.flags] });
  }
  const session = new Story(host);
  session.start('crew_call');
  queue.push({ id: session.id, flags: [...session.flags] });
  // Locke is the fallback for saves from before Jax was introduced.
  const migrated = new Story(host);
  migrated.resume({ id: 'long_trail', flags: ['mara_cuts:ok'], timer: -1, log: [], complete: false, ending: '' });
  migrated.skipInterlude();
  queue.push({ id: migrated.id, flags: [...migrated.flags] });
  const outcomes = (id: string): Outcome[] => {
    const b = BEAT[id];
    if (b.trigger === 'talk') return ['ok'];
    const o: Outcome[] = ['ok'];
    if (b.limit || b.failOnDeath || b.trigger === 'escort' || b.decisive) o.push('fail');
    if (b.trigger === 'boss') o.push('captured');
    return o;
  };
  while (queue.length) {
    const s = queue.pop()!;
    // After Chapter 5, only the witness route depends on flags.
    const flags = BEAT[s.id].chapter < 6 ? s.flags : s.flags.filter((f) => s.id === 'ghost_signal' && (f === 'mara_cuts:ok' || f === 'met_jax'));
    const k = `${s.id}|${[...flags].sort().join(',')}`;
    if (seen.has(k)) continue;
    seen.add(k);
    reached.add(s.id);
    const probe = at(s.id, s.flags);
    hear(probe);
    const replies = probe.choosing ? probe.choices.length : 1;
    for (let c = 0; c < replies; c++) for (const o of outcomes(s.id)) {
      const st = at(s.id, s.flags);
      hear(st);
      if (st.choosing) { st.choose(c); hear(st); }
      if (BEAT[s.id].trigger !== 'talk' && st.current?.id === s.id) st.settle(o);
      if (st.interlude) {
        pauses++;
        if (st.timer >= 0 || st.fighting) bad++;
        hear(st);
        finishGoals(st);
        if (!st.continueStory()) bad++;
        hear(st);
      }
      if (st.complete) { endings.add(st.ending); continue; }
      if (st.current) queue.push({ id: st.id, flags: [...st.flags] });
    }
  }
  for (const b of BEATS) if (!reached.has(b.id) && !b.ending) check(false, `beat ${b.id} never reached`);
  const endIds = BEATS.filter((b) => b.ending).map((b) => b.id);
  const missing = endIds.filter((e) => !endings.has(e));
  check(!missing.length, `every ending reached (${endings.size} of ${endIds.length})${missing.length ? `: missing ${missing}` : ''}`);
  check(pauses > 0 && bad === 0, `${pauses} interludes met on the way, none with a clock running or a fight on (${seen.size} states)`);
}

// ---- in a real World -------------------------------------------------------------------------------
console.log('In a World: journal, HUD, contracts, goals from real play, saves:');
const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
const base = JSON.parse(JSON.stringify(new World(models, stacks).saveState())) as SaveData;
function tick(w: World, sec = 0.1): void { for (let i = 0; i < Math.max(1, Math.round(sec * 60)); i++) w.update(1 / 60); }
function quiet(w: World): void {
  const h = w as unknown as Record<string, number>;
  h.raidTimer = h.distressTimer = h.trafficTimer = 1e9;
  for (const q of w.ships) if (!q.pilot && !q.tag) q.alive = false;
}
function worldAt(id: string, flags: string[] = []): World {
  const w = new World(models, stacks);
  w.loadState({ ...base, story: { id, flags, timer: -1, log: [], complete: false, ending: '' } });
  quiet(w);
  return w;
}
function wTalk(w: World): void { for (let i = 0; i < 100 && w.story.talking; i++) { w.story.chars = 999; if (w.story.choosing) w.chooseReply(0); else w.story.advance(); } }
function goTo(w: World, name: string): void {
  const st = w.stations.find((q) => q.def.name === name)!;
  w.local.ship.x = st.x + st.dockRange + 60;
  w.local.ship.y = st.y;
  w.local.ship.vx = w.local.ship.vy = 0;
  tick(w, 0.2);
}
/** Undock and wait until Razz is back in flight. */
function launch(w: World): void {
  w.undock(w.host);
  for (let i = 0; i < 1200 && !w.storyFlying(); i++) w.update(1 / 60);
}
{
  const w = worldAt('deacon_meet');
  wTalk(w);
  goTo(w, 'TRADINGPOST ALPHA');
  check(w.story.interlude === INTERLUDES.deacon_price && w.story.id === 'deacon_price', 'arriving at TradingPost Alpha: an interlude before Deacon');
  check(w.objectivePos() === null, '  no gold waypoint meanwhile');
  check(interludeLine(w) === 'STORY: DEACON WILL CALL WHEN YOU ARE READY - J', `  the HUD: ${interludeLine(w)}`);
  wTalk(w);
  const e = journalEntries(w, w.local)[0];
  check(e.group === 'STORY' && e.title === 'INTERLUDE: DEACON WILL CALL' && e.status === 'REQUIRED 0/4', `  the journal: ${e.title} ${e.status}`);
  check(e.lines.some((l) => l.startsWith('[ ] EARN 600 CR')) && e.lines.some((l) => l.startsWith('[ ] FINISH A CONTRACT')), `  goals listed: ${e.lines.filter((l) => l.startsWith('[')).join(' | ')}`);
  check(e.lines.some((l) => /DEACON WANTS TO BE SURE/.test(l)) && w.story.missing()[0].startsWith('EARN 600 CR'), '  the first unmet goal and why there is time');
  // Something to do: the board leans toward the story.
  const alpha = w.stations.find((q) => q.def.name === 'TRADINGPOST ALPHA')!;
  w.dock(w.host, alpha);
  const nudged = alpha.missions.filter((m) => m.title.startsWith('DEACON: '));
  check(nudged.length >= 1 && nudged.every((m) => !!m.brief), `  the contract board has work from Deacon's people: ${nudged.map((m) => `${m.title} ${m.reward} CR`).join('; ')}`);
  const deliver = alpha.missions.findIndex((m) => m.kind === 'deliver' && m.title.startsWith('DEACON: '));
  check(deliver >= 0, '  a delivery among them');
  const plain = alpha.missions.find((m) => m.kind === 'escort');
  check(!plain || !plain.title.startsWith('DEACON: '), '  (the rest of the board as it was)');
  // Real play: take the delivery, carry it, get paid; the earnings and the job check off.
  const m = alpha.missions[deliver];
  const before = w.local.credits;
  check(w.acceptMission(w.host, alpha, deliver).length > 0 && w.host.contracts.includes(m), `  took it: ${m.title}`);
  launch(w);
  const target = w.stations[m.target];
  w.dock(w.host, target);
  check(m.done && w.local.credits === before + m.reward, `  delivered to ${target.def.name}: +${m.reward} CR`);
  tick(w, 0.1);
  const g = w.story.goals;
  check(g[1].done && (g[0].done === m.reward >= 600), `  goals from real play: ${g.map((x) => `${x.text} ${x.done ? 'X' : x.progress}`).join('; ')}`);
  w.local.credits += 600;
  w.host.ship.setUpgrades([3, 3, 3, 3]);
  tick(w, 0.2);
  check(w.story.goalsMet && journalEntries(w, w.local)[0].status === 'REQUIRED 4/4', '  more credits and a refit: every goal checked');
  check(!w.story.talking, '  no call while docked');
  // A save in the interlude keeps it.
  const saved = JSON.parse(JSON.stringify(w.saveState())) as SaveData;
  const w2 = new World(models, stacks);
  w2.loadState(saved);
  check(w2.story.interlude === INTERLUDES.deacon_price && w2.story.goals[1].done && w2.story.goals[0].done, 'saved and loaded: the interlude and its progress');
  launch(w);
  tick(w, INTERLUDE_MIN);
  check(w.story.talking && w.story.speaker === 'deacon', 'back in flight: Deacon calls ("heard you have been busy")');
  wTalk(w);
  check(w.story.current?.id === 'tail' || w.story.current?.id === 'deacon_price', `  and the story goes on (${w.story.current?.id})`);
}
{
  // Before chapter 4: a live rating; before chapter 5: a hull repaired.
  const w = worldAt('reyes');
  wTalk(w);
  wTalk(w);
  goTo(w, 'GLASSWAKE ARCHIVE');
  check(w.story.interlude === INTERLUDES.archivist, 'Glasswake: the interlude before the archivist');
  const ratingGoal = () => w.story.goals.find((x) => x.text.startsWith('SHIP RATING'))!;
  const bar = gateBar('archivist', w.difficulty, 0);
  check(ratingGoal().text === `SHIP RATING ${w.storyRating()} / ${bar}`, '  the rating reads the current ship and calibrated bar');
  w.host.ship.setUpgrades([3, 3, 3, 3]);
  check(ratingGoal().done === (w.storyRating() >= bar), '  the rating goal follows a refit');
  const v = worldAt('hive_lost', ['hive:fail']);
  wTalk(v);
  check(v.story.interlude === INTERLUDES.offer, 'Locke: the interlude before Halvarn calls');
  const rep = (): boolean => v.story.goals.find((x) => x.text.startsWith('REPAIR'))!.done;
  v.host.ship.hull = v.host.ship.hullMax * 0.5;
  check(!rep(), '  the hull is damaged');
  const vy = v.stations.find((q) => q.def.yard.length)!;
  v.dock(v.host, vy);
  v.local.credits += 20000;
  const rr = v.repair(v.host);
  check(rep(), `  ${rr}: repaired`);
  check(v.stations.some((q) => q.missions.some((m) => m.title.startsWith("MARA'S FRIENDS: "))) && Math.abs(INTERLUDE_PAY - 1.5) < 1e-9, "  the board has work from Mara's friends");
}
{
  // Co-op: the story is off, so there is no interlude and nothing new.
  const w = worldAt('deacon_meet');
  w.story.off();
  check(w.story.interlude === null && interludeLine(w) === '', 'no story (a co-op session): no interlude, no HUD line');
  // The HUD line names each contact.
  for (const [id, d] of Object.entries(INTERLUDES)) if (!CONTACTS[d.contact] || !BEAT[id]) check(false, `${id}: unknown contact or beat`);
  check(Object.keys(INTERLUDES).length === 7, `${Object.keys(INTERLUDES).length} interludes, each before a beat with a known contact`);
  check(INTERLUDES.archivist.goals.some((x) => x.kind === 'rating' && x.gate === 'archivist'), 'a rating required before chapter 4');
  check(INTERLUDES.trench_run.goals.some((x) => x.kind === 'rating' && x.gate === 'trench_run'), 'a rating required before the Ashgrave arc');
  check(START === 'call', '(the story starts where it did)');
}

if (failures) { console.error(`${failures} check(s) failed.`); process.exit(1); }
console.log('OK: the story waits at chapter gates until the requirements are met.');
