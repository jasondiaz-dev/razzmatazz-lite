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
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { DockMenu } from '../../src/ui/menus';
import { drawText, textWidth } from '../../src/ui/font';
import { hex, PAL } from '../../src/render/color';
import { loadoutOf, rating } from '../../src/game/rating';
import { C_FIGHTER, C_SHUTTLE, CLASSES, starterCredits } from '../../src/game/races';
import { gunPrice, resale, stockAt, upgradeResale } from '../../src/game/outfit';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World } from '../../src/game/world';
import type { SaveData } from '../../src/game/save';
import { BEAT, BEATS, CONTACTS, INTERLUDES, INTERLUDE_MIN, INTERLUDE_PAY, START, Story, type Outcome, type StoryHost } from '../../src/game/story';
import { interludeLine, journalEntries } from '../../src/game/quests';
import { D_HARD, D_NORMAL, DIFFICULTY_NAMES } from '../../src/game/difficulty';
import { GATE_BARS, GATE_RUNGS, gateBar, type GateId } from '../../src/game/gateBars';
import { generateMissions } from '../../src/game/economy';
import { SECTORS } from '../../src/world/sector';
import { purchaseLadder, type Rung } from '../gate/calibrate';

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
  const firstLine = BEAT.archivist.lines[0];
  check(st.talking && st.text === (typeof firstLine === 'string' ? firstLine : firstLine.say), "  with the beat's own lines");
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
  check(st.talking && st.speaker === 'deacon' && st.text === (typeof INTERLUDES.deacon_price.busy[0] === 'string' ? INTERLUDES.deacon_price.busy[0] : INTERLUDES.deacon_price.busy[0].say), `in flight Deacon calls: "${st.text}"`);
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
  const keepsFlag = (id: string, flag: string): boolean =>
    BEAT[id].chapter < 6 || ((id === 'ghost_signal' || id === 'ghost_found') && (flag === 'mara_cuts:ok' || flag === 'met_jax'));
  for (const b of BEATS.filter((b) => b.chapter === 6)) {
    const branches = [b.next, b.fail, b.captured].flatMap((r) => Array.isArray(r) ? r : []);
    for (const { if: cond } of [...branches, ...(b.choices ?? [])]) {
      for (const token of cond?.split(/[&|]/) ?? []) {
        const flag = token.trim().replace(/^!/, '');
        if (!keepsFlag(b.id, flag)) check(false, `${b.id}: route memo key omits condition flag '${flag}'`);
      }
    }
  }
  while (queue.length) {
    const s = queue.pop()!;
    // After Chapter 5, only the witness route depends on flags.
    const flags = s.flags.filter((f) => keepsFlag(s.id, f));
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
  check(e.lines.includes(INTERLUDES.deacon_price.why) && w.story.missing()[0].startsWith('EARN 600 CR'), '  the first unmet goal and why there is time');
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
  check(w.story.talking && w.story.speaker === 'deacon', 'back in flight: Deacon calls in');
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
  check(Object.keys(INTERLUDES).length === 8, `${Object.keys(INTERLUDES).length} interludes, each before a beat with a known contact`);
  check(INTERLUDES.archivist.goals.some((x) => x.kind === 'rating' && x.gate === 'archivist'), 'a rating required before chapter 4');
  check(INTERLUDES.trench_run.goals.some((x) => x.kind === 'rating' && x.gate === 'trench_run'), 'a rating required before the Ashgrave arc');
  check(START === 'call', '(the story starts where it did)');
}


console.log('Ship rating on port screens:');
{
  const w = worldAt('deacon_meet');
  wTalk(w);
  goTo(w, 'TRADINGPOST ALPHA');
  const bar = w.story.goals.find((g) => g.n !== undefined)?.n;
  check(bar !== undefined, 'rating_shown: the live gate supplies a bar');
  const st = w.stations.find((s) => s.def.yard.length)!;
  const menu = new DockMenu();
  const target = new FrameBuffer(), mask = new FrameBuffer();
  target.resize(320, 220);
  mask.resize(target.width, target.height);
  const gold = hex(PAL.gold);
  function shows(label: string, x: number, y: number, color = gold): boolean {
    mask.color.fill(0);
    drawText(mask, label, x, y, color);
    return mask.color.every((pixel, i) => !pixel || target.color[i] === pixel);
  }
  const score = (w: World, pilot = w.local): number => rating(loadoutOf(pilot.ship, w.storySkimmer()));
  const delta = (before: number, after: number): string => `${after >= before ? '+' : ''}${after - before}`;
  const label = `SHIP RATING ${w.storyRating()} / ${bar}`;
  const x = 304 - textWidth(label);
  const tabs = [
    () => menu['drawYard'](target, w, st, 4, 12, 308, 210, stacks),
    () => menu['drawUpgrades'](target, w, 4, 12, 308, 210),
    () => menu['drawOutfit'](target, w, st, 4, 12, 308, 210),
    () => menu['drawRepair'](target, w, st, 4, 12, 308, 210, stacks),
  ];
  for (const [i, draw] of tabs.entries()) {
    target.color.fill(0);
    draw();
    check(shows(label, i === 2 ? 12 : x, 12), `rating_shown: ${['yard', 'upgrades', 'outfit', 'repair bay'][i]} shows the pilot rating and live bar`);
  }
  const startingKit = loadoutOf(w.local.ship, false);
  check(startingKit.cls === C_SHUTTLE && startingKit.upgrades.every((level) => level === 0), 'rating_shown: the system preview starts from a stock shuttle');
  target.color.fill(0);
  tabs[1]();
  w.host.credits += 20000;
  const shield = w['upgradeHull'](w.host, 0, 1);
  const shieldChange = delta(rating(startingKit), score(w));
  check(shield.endsWith('FITTED') && shows(shieldChange, 298 - textWidth(shieldChange), 33), 'rating_shown: SHIELDS Mk I shows the actual rating delta');

  const hw = new World(models, stacks, { multiplayer: true, story: true });
  hw.difficulty = D_HARD;
  hw.story.resume(w.story.snapshot());
  const pilot = hw.addPilot({ cls: C_FIGHTER });
  hw.host.credits += 20000;
  hw.buyShip(hw.host, hw.host.ship.race, C_FIGHTER);
  pilot.ship.setUpgrades([1, 0, 0, 0]);
  const wire = hw.storyWire()!;
  const guest = new World(models, stacks, { mirror: true });
  guest.story.fromRecord(wire.rec);
  guest.story.fromChannel(JSON.parse(JSON.stringify(wire.chan)));
  guest.chooseStarter(guest.local, pilot.ship.race, pilot.ship.cls);
  guest.local.ship.setUpgrades([...pilot.ship.upgrades]);
  const coopBar = gateBar('deacon_price', D_HARD, 0);
  const have = score(hw) + score(hw, pilot), crewTarget = Math.ceil(coopBar * hw.storyScale);
  check(score(hw) < coopBar && score(hw, pilot) < coopBar && have >= crewTarget, 'rating_shown: both pilots need the crew to pass the gate');
  for (const [side, world] of [['host', hw], ['guest', guest]] as const) {
    const crewLabel = `SHIP RATING ${score(world)}  CREW ${have} / ${crewTarget}`;
    target.color.fill(0);
    menu['drawUpgrades'](target, world, 4, 12, 308, 210);
    const journal = journalEntries(world, world.local)[0];
    check(shows(crewLabel, 304 - textWidth(crewLabel), 12) && journal.lines.includes(`[X] SHIP RATING ${have} / ${crewTarget}`),
      `rating_shown: the co-op ${side} shows the crew passing the same bar as the journal`);
  }

  const free = new World(models, stacks);
  free.story.off();
  const freeLabel = `SHIP RATING ${score(free)}`;
  target.color.fill(0);
  menu['drawUpgrades'](target, free, 4, 12, 308, 210);
  check(shows(freeLabel, 304 - textWidth(freeLabel), 12), 'rating_shown: the free-play rating ends without a gate bar');

  const yard = free.stations.find((s) => s.def.yard.some((r) => r !== free.local.ship.race))!;
  menu.yardRace = yard.def.yard.findIndex((r) => r !== free.local.ship.race);
  const race = yard.def.yard[menu.yardRace];
  free.local.credits = 1e9;
  for (const [cls, hull] of CLASSES.entries()) {
    const before = score(free);
    menu.sel = cls;
    target.color.fill(0);
    menu['drawYard'](target, free, yard, 4, 12, 308, 210, stacks);
    const bought = free.buyShip(free.host, race, cls);
    const row = `${hull.price}  ${delta(before, score(free))}`;
    check(bought.startsWith('PURCHASED') && shows(row, 4 + Math.floor(308 * 0.52) - textWidth(row), 23 + cls * 8, hex(PAL.white)),
      `rating_shown: the ${hull.name} yard row matches buying the hull`);
  }

  free.chooseStarter(free.host, free.host.ship.race, C_SHUTTLE);
  menu.sel = 0;
  const port = free.stations.find((s) => s.def.name === 'TRADINGPOST ALPHA')!;
  const stock = menu['outfitStock'](free, port);
  const fitted = free.host.hardpoints()[0].fit!;
  const next = stock.find((f) => f.weapon === fitted.weapon && f.tier === fitted.tier + 1)!;
  const beforeGun = score(free);
  target.color.fill(0);
  menu['drawOutfit'](target, free, port, 4, 12, 308, 210);
  const bought = free.fitGun(free.host, 0, next);
  const gunChange = delta(beforeGun, score(free));
  const gunRow = `${gunPrice(next.weapon, next.tier)} CR  ${gunChange}`;
  check(bought.startsWith('FITTED') && shows(gunRow, 300 - textWidth(gunRow), 21 + stock.indexOf(next) * 9),
    'rating_shown: the gun row matches fitting the gun');
  free.fitGun(free.host, 0, fitted);
  target.color.fill(0);
  menu['drawOutfit'](target, free, port, 4, 12, 308, 210);
  const upgraded = free.upgradeGun(free.host, 0, stockAt(port.def.type));
  const upgradeLabel = `SHIP RATING ${delta(beforeGun, score(free))}`;
  check(upgraded.startsWith('UPGRADED') && Array.from({ length: 80 }, (_, y) => y + 30).some((y) => shows(upgradeLabel, 12, y)),
    'rating_shown: the U upgrade preview matches upgrading the fitted gun');
}

const PACING_GATES: GateId[] = ['deacon_price', 'archivist', 'hive_descent', 'offer', 'trench_run', 'ghost_signal'];
const PACING_HEADING = '## Chapter gate pacing';
const STARTING_PURSE = starterCredits(C_SHUTTLE);

/** Walk the Reyes route, going down to the hive and refusing Halvarn. Record actual beat rewards at each gate. */
function gatePacing(): { payouts: number; meanPay: number }[] {
  const w = new World(models, stacks);
  let payouts = 0;
  const st = new Story({ ...host, funds: () => Infinity, storyReward: (c) => { payouts += c; } });
  st.start(START);
  const pacing: { payouts: number; meanPay: number }[] = [];
  const replies: Record<string, string> = { reyes: 'I WANT JUSTICE', hive_call: "I'LL GO DOWN.", offer: 'YOU KILLED HIM.' };
  for (let i = 0; i < BEATS.length && !st.complete && pacing.length < PACING_GATES.length; i++) {
    if (st.interlude) {
      if (st.id === PACING_GATES[pacing.length]) {
        w.story.resume(st.snapshot());
        let pay = 0, jobs = 0;
        for (const { id } of SECTORS) {
          if (!w.unlocked(id)) continue;
          w.loadSector(id, false);
          const stations = w.stations.map((q) => ({
            name: q.def.name, x: q.x, y: q.y, type: q.def.type, barred: w.dockBarred(q),
          }));
          for (const [giver, station] of stations.entries()) {
            if (station.barred) continue;
            // Average 32 refreshes of every open board using the seed convention in World.dock.
            for (let sample = 0; sample < 32; sample++) {
              const board = generateMissions(giver, stations, 777 + giver * 13 + sample * 91 + id * 1000, id);
              w.interludeOffers(board);
              for (const { reward } of board) {
                pay += reward;
                jobs++;
              }
            }
          }
        }
        pacing.push({ payouts, meanPay: pay / jobs });
      }
      st.skipInterlude();
    } else finish(st, 'ok', replies[st.id]);
  }
  return pacing;
}

function rungTradeIn({ cls, upgrades, guns }: Rung['loadout']): number {
  return Math.round(CLASSES[cls].price * 0.6) + upgradeResale(cls, upgrades)
    + guns.reduce((total, gun) => total + resale(gun.weapon, gun.tier), 0);
}

function pacingReport(): string {
  const pacing = gatePacing();
  const ladders = PACING_GATES.map(purchaseLadder);
  const shuttle = ladders[0].find((rung) => rung.loadout.cls === C_SHUTTLE && rung.step === 'stock')!;
  const shuttleTradeIn = rungTradeIn(shuttle.loadout);
  const tracks = DIFFICULTY_NAMES.map(() => [0, 1].map(() => ({
    bar: -Infinity, cost: 0, loss: 0, earned: 0, rung: shuttle,
  })));
  const rows = PACING_GATES.flatMap((gate, i) => DIFFICULTY_NAMES.flatMap((name, diff) => {
    const rungs = GATE_RUNGS[gate][diff];
    const last = rungs.length - 1;
    return tracks[diff].map((track, column) => {
      const allies = column === 0 ? 0 : last;
      const rung = ladders[i][rungs[allies]];
      const bar = gateBar(gate, diff, allies);
      const priorBar = track.bar;
      if (bar > priorBar && rung) {
        if (rung.loadout.cls !== track.rung.loadout.cls) {
          track.loss += Math.max(0, track.rung.cost + shuttleTradeIn - rungTradeIn(track.rung.loadout));
        }
        track.rung = rung;
        track.bar = bar;
        track.cost = Math.max(track.cost, rung.cost);
      }
      const purse = STARTING_PURSE + (pacing[i]?.payouts ?? NaN);
      const earned = Math.max(track.earned, track.cost + track.loss - purse);
      const credits = rung ? earned - track.earned : NaN;
      track.earned = earned;
      const jobs = credits / (pacing[i]?.meanPay ?? NaN);
      return { gate, name, allies, credits, jobs, bar, priorBar };
    }).slice(0, last > 0 ? 2 : 1);
  }));
  const complete = PACING_GATES.every((gate) => DIFFICULTY_NAMES.every((name) =>
    rows.some((row) => row.gate === gate && row.name === name)));
  const finite = pacing.every(({ meanPay }) => Number.isFinite(meanPay) && meanPay > 0)
    && rows.every(({ credits, jobs }) => Number.isFinite(credits) && Number.isFinite(jobs));
  check(complete && finite, 'pacing_report: all six gates and four difficulties have finite credits and jobs');
  check(rows.every(({ bar, priorBar, credits }) => bar > priorBar || credits === 0),
    'pacing_report: bars at or below a previous bar require no new credits');
  if (!complete || !finite) return '';

  return [
    PACING_HEADING,
    '',
    'Each difficulty and ally column keeps the highest rating bar and its running maximum calibrated purchase',
    'cost. A bar already covered by an earlier gate needs no new purchase. Ladder hull prices deduct the',
    'stock shuttle trade-in. When a higher bar calls for another hull, the estimate adds the unrecovered',
    'cost of the outgoing fit, using the yard’s 60% hull value and half-price equipment resale.',
    'Credits show the increase in the largest funding shortfall so far after the shuttle’s starting purse',
    'and cumulative story payouts on the Reyes route (go down to the hive, refuse Halvarn). Job equivalents use',
    'mean board pay in the sectors open at the gate, including the interlude boost on the first eligible',
    'delivery and bounty per board. Each interlude can also have its own goals.',
    '',
    '| Gate | Difficulty | Allies | Credits | Jobs |',
    '|---|---|---:|---:|---:|',
    ...rows.map(({ gate, name, allies, credits, jobs }) => `| ${gate} | ${name} | ${allies} | ${credits} | ${jobs.toFixed(1)} |`),
    '',
  ].join('\n');
}

const report = pacingReport();
if (report) {
  console.log(report);
  if (!failures) {
    const file = 'docs/pacing.md';
    // (Line endings aside: a Windows checkout has the doc with CRLF.)
    const docs = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const existing = docs.indexOf(PACING_HEADING);
    const next = existing < 0 ? -1 : docs.indexOf('\n## ', existing + PACING_HEADING.length);
    const updated = `${(existing < 0 ? docs : docs.slice(0, existing)).trimEnd()}\n\n${report}${next < 0 ? '' : docs.slice(next)}`;
    if (updated !== docs) {
      if (process.env.PACING_WRITE === '1') writeFileSync(file, updated);
      else check(false, 'docs/pacing.md is out of date. Rerun with PACING_WRITE=1 to update it.');
    }
  }
}

if (failures) { console.error(`${failures} check(s) failed.`); process.exit(1); }
console.log('OK: the story waits at chapter gates until the requirements are met.');
