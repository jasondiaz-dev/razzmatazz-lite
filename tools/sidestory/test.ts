/**
 * Side episodes inside chapter-gate interludes (src/game/sidestory.ts, docs/pacing.md):
 *   - static validation of EPISODES and SIDE_BEATS (ids, stages, triggers, routes, contacts, text limits);
 *   - bare-Story lifecycle: INTERLUDE_MIN & flying guards, unlock & goalsMet offers before busy calls,
 *     LATER deferral & re-offer after a job, TAKE IT preserving story.id / interlude / stage / current === null,
 *     pay once + 1 job + side:<ep>, failure paying nothing & re-offering after a job, continueStory & skipInterlude guards,
 *     and main-beat payoff lines;
 *   - save/load mid-episode, byte-identical no-episode snapshot shape, and legacy save compatibility;
 *   - real World dock & pirates triggers, cross-sector objectivePos, single-entry journal lines, HUD second line, Pell's portrait;
 *   - co-op over MemoryNet: sameCall on offers & side beats, guest TAKE IT vote & CONTINUE ask clearing,
 *     party scaling, once-per-campaign payout for every pilot, and a guest joining mid-episode.
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Camera } from '../../src/render/camera';
import { FrameBuffer } from '../../src/render/framebuffer';
import { StackRenderer } from '../../src/render/stack';
import { D_NORMAL } from '../../src/game/difficulty';
import { GATE_BARS, gateBar, type GateId } from '../../src/game/gateBars';
import type { StoredPilot } from '../../src/game/keep';
import { buildModels } from '../../src/game/models';
import { interludeLine, journalEntries } from '../../src/game/quests';
import { C_FIGHTER, R_HELIOS } from '../../src/game/races';
import type { SaveData } from '../../src/game/save';
import { addVoxelFile } from '../../src/game/shipModels';
import { EPISODE, EPISODES, SIDE, SIDE_BEATS, SIDE_EPISODE } from '../../src/game/sidestory';
import { BEAT, BEATS, CONTACTS, INTERLUDES, INTERLUDE_MIN, LEGACY, Story, type Line, type Outcome, type StoryHost, type StorySave } from '../../src/game/story';
import { PARTY_TAG, World, type Controls, type Pilot, type Ship } from '../../src/game/world';
import { MemoryNet } from '../../src/net/memory';
import { BEAT_MS } from '../../src/net/protocol';
import { GuestSession, HostSession } from '../../src/net/session';
import { drawObjective } from '../../src/ui/menus';
import { CONTACT_LOOKS, contactPortrait } from '../../src/ui/portraits';
import { SECTORS } from '../../src/world/sector';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

for (const gate of Object.keys(GATE_BARS) as GateId[]) {
  const rows = GATE_BARS[gate].bars;
  if (!rows[D_NORMAL].length) rows[D_NORMAL] = [gateBar('deacon_price', D_NORMAL, 0)];
}

let failures = 0;
function test(name: string, fn: () => void): void {
  try { fn(); console.log(`  ok  ${name}`); }
  catch (err) { failures++; console.error(`FAIL: ${name}`, err); }
}

const routeTargets = (r: unknown): string[] =>
  r === undefined ? [] : typeof r === 'string' ? [r] : (r as { to: string }[]).map((x) => x.to);
const lineStrings = (ls: Line[]): string[] => ls.map((l) => (typeof l === 'string' ? l : l.say));

// ---- 1. Static validation ------------------------------------------------------------------------
console.log('Static checks:');

test('static_side_tables', () => {
  const mainIds = new Set(BEATS.map((b) => b.id));
  const sideIds = new Set<string>();
  const epIds = new Set<string>();

  for (const ep of EPISODES) {
    ok(!epIds.has(ep.id), `duplicate episode id ${ep.id}`);
    epIds.add(ep.id);
    equal(EPISODE[ep.id], ep);
    ok(!!INTERLUDES[ep.interlude], `${ep.id}: unknown interlude ${ep.interlude}`);
    ok(!!CONTACTS[ep.contact] && !!CONTACT_LOOKS[ep.contact], `${ep.id}: missing contact/look ${ep.contact}`);
    ok(!!SIDE[ep.first], `${ep.id}: unknown first beat ${ep.first}`);
    ok(ep.unlock >= 1, `${ep.id}: unlock must be >= 1`);
    for (const s of [...lineStrings(ep.offer), ...lineStrings(ep.take.reply), ...lineStrings(ep.later.reply)]) {
      ok(s.length <= 116, `${ep.id}: line exceeds 116 chars (${s.length}): ${s}`);
    }
    for (const choiceText of [ep.take.text, ep.later.text]) {
      ok(choiceText.length <= 44, `${ep.id}: offer choice exceeds 44 chars: ${choiceText}`);
    }
  }

  for (const b of SIDE_BEATS) {
    ok(b.id.startsWith('ep_'), `${b.id}: side beat id must start with ep_`);
    ok(!sideIds.has(b.id), `duplicate side beat id ${b.id}`);
    ok(!mainIds.has(b.id) && !BEAT[b.id], `${b.id}: collides with main BEAT`);
    sideIds.add(b.id);
    equal(SIDE[b.id], b);
    const epId = SIDE_EPISODE[b.id];
    ok(!!epId && !!EPISODE[epId], `${b.id}: not reachable from any episode`);
    const ep = EPISODE[epId];
    equal(b.stage, BEAT[ep.interlude].stage, `${b.id}: stage must match ${ep.interlude}`);
    ok(b.pay !== undefined && b.pay >= 0, `${b.id}: explicit pay required`);
    ok(!b.ending && !b.decisive && b.fail === undefined && b.captured === undefined, `${b.id}: forbidden main-beat fields`);
    ok(['talk', 'dock', 'station', 'pirates'].includes(b.trigger), `${b.id}: disallowed trigger ${b.trigger}`);
    ok(!!CONTACTS[b.contact] && !!CONTACT_LOOKS[b.contact], `${b.id}: missing contact/look ${b.contact}`);
    if (b.trigger === 'pirates') {
      ok(b.spawn === 'pirates' && (b.amount ?? 0) >= 1 && !!b.foe && !!b.target && b.sector !== undefined, `${b.id}: incomplete pirates beat`);
      ok(SECTORS[b.sector!].stations.some((s) => s.name === b.target), `${b.id}: target ${b.target} not in sector ${b.sector}`);
    }
    if (b.trigger === 'dock' || b.trigger === 'station') {
      ok(!!b.target, `${b.id}: missing target`);
      const sec = b.sector ?? 0;
      ok(SECTORS[sec].stations.some((s) => s.name === b.target), `${b.id}: target ${b.target} not in sector ${sec}`);
    }
    for (const s of [...lineStrings(b.lines), ...(b.choices ?? []).flatMap((c) => lineStrings(c.reply))]) {
      ok(s.length <= 116, `${b.id}: line exceeds 116 chars (${s.length}): ${s}`);
    }
    for (const c of b.choices ?? []) {
      ok(c.text.length <= 44, `${b.id}: choice exceeds 44 chars (${c.text.length}): ${c.text}`);
    }
  }

  // Every route inside each episode stays inside SIDE, is acyclic, and ends back in the interlude.
  for (const ep of EPISODES) {
    const walk = (id: string, path: string[]): void => {
      ok(!path.includes(id), `cycle in ${ep.id}: ${[...path, id].join(' -> ')}`);
      const b = SIDE[id];
      ok(!!b && SIDE_EPISODE[id] === ep.id, `${ep.id}: route leaves episode to ${id}`);
      const targets = new Set<string>([
        ...routeTargets(b.next),
        ...(b.choices ?? []).map((c) => c.go).filter((g): g is string => !!g),
      ]);
      for (const t of targets) walk(t, [...path, id]);
      // Must have at least one path that either ends (undefined) or moves forward.
      const endsHere = b.next === undefined && (!(b.choices?.length) || b.choices.some((c) => !c.go));
      ok(endsHere || targets.size > 0, `${id}: dead end`);
    };
    walk(ep.first, []);
  }
});

// ---- 2. Bare-Story lifecycle ---------------------------------------------------------------------
console.log('Bare-Story lifecycle:');

const kit = { upgrades: 0, repaired: true };
let shipRating = 0;
let funds = 1000;
let flying = true;
let dockedAt = '';
const dismissed: string[] = [];
const barred = new Set<string>();
let spawnOk = true;
const failed: string[] = [];
const rewards: { credits: number; text: string; key?: string }[] = [];

const hostStub: StoryHost = {
  spawnStoryShips: () => spawnOk,
  storyBarred: (name) => barred.has(name),
  distanceTo: (name) => (dockedAt === name ? 0 : Infinity),
  storyDocked: (name) => dockedAt === name,
  storyReward: (credits, text, key) => { funds += credits; rewards.push({ credits, text, key }); },
  storyFailed: (text) => { failed.push(text); },
  storyDismiss: (tag) => { dismissed.push(tag); },
  storyClock: () => flying,
  storyFlying: () => flying,
  funds: () => funds,
  storyKit: () => ({ ...kit }),
  storyRating: () => shipRating,
};

function resetStub(): void {
  kit.upgrades = 0;
  kit.repaired = true;
  shipRating = 0;
  funds = 1000;
  flying = true;
  dockedAt = '';
  dismissed.length = 0;
  rewards.length = 0;
  barred.clear();
  spawnOk = true;
  failed.length = 0;
}

function enterGate(id: string, flags: string[] = [], earned = 0, jobs = 0): Story {
  const st = new Story(hostStub);
  st.resume({
    id, keys: 1, flags, timer: -1, log: [], complete: false, ending: '',
    interlude: { by: INTERLUDES[id].contact, t: 0, next: INTERLUDES[id].checkIn, earned, jobs },
  });
  return st;
}

function hearLines(st: Story): void {
  for (let i = 0; i < 100 && st.talking && !st.choosing; i++) { st.chars = 999; st.advance(); }
}

function pickChoice(st: Story, prefix: string): void {
  hearLines(st);
  ok(st.choosing, `expected choices (for "${prefix}")`);
  const idx = st.choices.findIndex((c) => c.text.startsWith(prefix));
  ok(idx >= 0, `choice "${prefix}" not in [${st.choices.map((c) => c.text).join(', ')}]`);
  st.choose(idx);
  // Step once out of the reply, stopping if a new beat opens its own lines.
  while (st.replying) { st.chars = 999; st.advance(); }
}

function runSec(st: Story, sec: number): void {
  for (let t = 0; t < sec; t += 0.5) st.update(0.5);
}

test('offer_timing_and_ground_guard', () => {
  resetStub();
  const st = enterGate('archivist', ['key:skimmer'], 0, 1);
  // First INTERLUDE_MIN seconds: never ring even when unlocked.
  runSec(st, INTERLUDE_MIN - 1);
  equal(st.talking, false);
  equal(st.side, null);

  // On the ground / docked: never ring even past INTERLUDE_MIN.
  flying = false;
  runSec(st, 10);
  equal(st.talking, false);

  // Before unlock (jobs = 0, goals unmet): quiet in flight past INTERLUDE_MIN.
  const locked = enterGate('archivist', ['key:skimmer'], 0, 0);
  flying = true;
  runSec(locked, INTERLUDE_MIN + 5);
  equal(locked.talking, false);

  // Unlocked and in flight past INTERLUDE_MIN: Jax rings Strand's Bounty.
  st.update(0.5);
  equal(st.talking, true);
  equal(st.speaker, 'jax');
  hearLines(st);
  deepEqual(st.choices.map((c) => [c.text, c.act]), [["I'M IN.", 'take'], ['NOT NOW, STRAND.', 'later']]);
});

test('later_defers_until_next_job', () => {
  resetStub();
  const st = enterGate('archivist', ['key:skimmer'], 0, 1);
  runSec(st, INTERLUDE_MIN + 1);
  equal(st.speaker, 'jax');
  pickChoice(st, 'NOT NOW');
  equal(st.talking, false);
  equal(st.side, null);
  equal(st.snapshot().interlude?.hush ?? false, true);

  // Stays quiet until another job finishes.
  runSec(st, 30);
  equal(st.talking, false);

  st.noteJob();
  st.update(0.5);
  equal(st.talking, true);
  equal(st.speaker, 'jax');
});

test('offer_rings_before_busy_call', () => {
  resetStub();
  shipRating = 1e6;
  const st = enterGate('archivist', ['key:skimmer'], 5000, 1);
  equal(st.goalsMet, true);
  // Still waits for INTERLUDE_MIN.
  runSec(st, INTERLUDE_MIN - 1);
  equal(st.talking, false);

  // At INTERLUDE_MIN: Strand rings before Locke's busy call.
  runSec(st, 2);
  equal(st.talking, true);
  equal(st.speaker, 'jax');
  pickChoice(st, 'NOT NOW');

  // Goals are met, so Locker (unlock 5, or goalsMet) also rings before Locke's busy call.
  st.update(0.5);
  equal(st.talking, true);
  equal(st.speaker, 'mara');
  pickChoice(st, 'NOT RIGHT NOW');

  // Both deferred with the goals met: the busy call does NOT end the interlude (that would lose both episodes).
  runSec(st, 120);
  equal(st.talking, false);
  equal(st.current, null);
  equal(st.snapshot().interlude?.hush, true);

  // Only the check-in calls, and it offers READY / NOT YET.
  runSec(st, INTERLUDES.archivist.checkIn);
  equal(st.talking, true);
  equal(st.speaker, 'locke');
  hearLines(st);
  deepEqual(st.choices.map((c) => c.act), ['ready', 'wait']);
  pickChoice(st, 'NOT YET');
  equal(st.current, null);
  equal(st.talking, false);

  // After the next job the deferred episode is offered again, before any check-in.
  st.noteJob();
  st.update(0.5);
  equal(st.talking, true);
  equal(st.speaker, 'jax');
  pickChoice(st, 'NOT NOW');
  st.update(0.5);
  equal(st.speaker, 'mara');
  pickChoice(st, 'NOT RIGHT NOW');

  // READY at the next check-in starts the chapter.
  runSec(st, INTERLUDES.archivist.checkIn + 5);
  equal(st.speaker, 'locke');
  hearLines(st);
  pickChoice(st, 'READY');
  for (let i = 0; i < 30 && st.interlude; i++) { hearLines(st); runSec(st, 1); }
  equal(st.interlude, null);
  equal(st.current?.id, 'archivist');

  // And in hive_descent, Ida Pell rings before Locke's busy call unless skipped.
  resetStub();
  shipRating = 1e6;
  const hd = enterGate('hive_descent', [], 3000, 1);
  equal(hd.goalsMet, true);
  runSec(hd, INTERLUDE_MIN + 1);
  equal(hd.speaker, 'pell');

  resetStub();
  shipRating = 1e6;
  const skipped = enterGate('hive_descent', [], 3000, 1);
  skipped.skipEpisodes();
  runSec(skipped, INTERLUDE_MIN + 1);
  equal(skipped.speaker, 'locke');
});

test('take_it_preserves_main_state_and_pays_once', () => {
  resetStub();
  shipRating = 1e6;
  const st = enterGate('archivist', ['key:skimmer'], 500, 1);
  runSec(st, INTERLUDE_MIN + 1);
  pickChoice(st, "I'M IN.");

  // Main story slot, interlude, stage and current === null remain untouched.
  const checkMainUnchanged = (): void => {
    equal(st.id, 'archivist');
    equal(st.interlude, INTERLUDES.archivist);
    equal(st.stage, 6);
    equal(st.current, null);
  };
  checkMainUnchanged();
  deepEqual(st.side, { ep: 'strand', beat: 'ep_strand_fight' });
  equal(st.sideBeat?.id, 'ep_strand_fight');
  equal(st.playing?.id, 'ep_strand_fight');
  equal(st.speaker, 'jax');

  // continueStory refused mid-episode (while talking and while flying).
  equal(st.continueStory(), false);
  pickChoice(st, 'TRY TO KEEP UP');
  equal(st.lean.jax, 1);
  equal(st.talking, false);
  st.update(0.5);
  equal(st.fighting, true);
  equal(st.continueStory(), false);
  checkMainUnchanged();

  // 3 pirate kills advance to ep_strand_split.
  st.onKill('pirates', 'destroyed');
  st.onKill('pirates', 'destroyed');
  st.onKill('pirates', 'destroyed');
  st.update(0.5);
  checkMainUnchanged();
  deepEqual(st.side, { ep: 'strand', beat: 'ep_strand_split' });
  equal(st.speaker, 'jax');
  equal(rewards.length, 0);

  // Finish ep_strand_split: pays 3000 once under side:ep_strand_split, +1 job, side:strand set, back to quiet interlude.
  const fundsBefore = funds;
  pickChoice(st, 'SAME TIME');
  equal(st.lean.jax, 2);
  checkMainUnchanged();
  equal(st.side, null);
  equal(st.sideBeat, null);
  equal(st.talking, false);
  equal(st.speaker, 'locke');
  equal(st.flags.has('side:strand'), true);
  equal(st.flags.has('ep_strand_fight:ok') && st.flags.has('ep_strand_split:ok'), true);
  equal(funds - fundsBefore, 3000);
  deepEqual(rewards, [{ credits: 3000, text: "OBJECTIVE COMPLETE: STRAND'S BOUNTY", key: 'side:ep_strand_split' }]);
  const snap = st.snapshot();
  equal(snap.interlude?.jobs, 2);
  equal(snap.interlude?.earned, 3500);
  ok(st.log.includes("FLEW JAX STRAND'S WING AGAINST A BRIGHTLINE PAYMASTER."));
});

test('fail_returns_to_interlude_pays_nothing_and_reoffers', () => {
  resetStub();
  const st = enterGate('archivist', ['key:skimmer'], 0, 1);
  runSec(st, INTERLUDE_MIN + 1);
  pickChoice(st, "I'M IN.");
  pickChoice(st, 'WHO PAYS');
  st.update(0.5);
  equal(st.fighting, true);

  st.onEvent('died');
  equal(st.side, null);
  equal(st.talking, false);
  equal(st.id, 'archivist');
  equal(st.interlude, INTERLUDES.archivist);
  equal(st.flags.has('side:strand'), false);
  equal(st.flags.has('ep_strand_fight:fail'), true);
  equal(rewards.length, 0);
  equal(st.snapshot().interlude?.jobs, 1);
  ok(dismissed.includes('pirates'));
  ok(st.log.includes("THE PAYMASTER'S ESCORT DROVE YOU OFF. JAX GOT AWAY CLEAN."));

  // Does not immediately re-offer on the same job count, then re-offers after the next job.
  runSec(st, 20);
  equal(st.talking, false);
  st.noteJob();
  st.update(0.5);
  equal(st.talking, true);
  equal(st.speaker, 'jax');
});

test('skip_interlude_aborts_and_dismisses', () => {
  resetStub();
  const st = enterGate('archivist', ['key:skimmer'], 0, 1);
  runSec(st, INTERLUDE_MIN + 1);
  pickChoice(st, "I'M IN.");
  pickChoice(st, 'WHO PAYS');
  st.update(0.5);
  dismissed.length = 0;

  st.skipInterlude();
  equal(st.interlude, null);
  equal(st.side, null);
  equal(st.current?.id, 'archivist');
  ok(dismissed.includes('pirates'));
  const first = BEAT.archivist.lines[0];
  equal(st.text, typeof first === 'string' ? first : first.say);
});

/** Take Strand's Bounty and hear the first beat out: the fight is on, its ships sent in. */
function takeStrand(st: Story): void {
  runSec(st, INTERLUDE_MIN + 1);
  equal(st.speaker, 'jax');
  pickChoice(st, "I'M IN.");
  pickChoice(st, 'WHO PAYS');
  st.update(0.5);
  equal(st.fighting, true);
}

test('leave_side_story_is_a_quiet_failure', () => {
  resetStub();
  shipRating = 1e6;
  barred.add('OUTPOST KORREX'); // (Only Strand's Bounty can ring here.)
  const st = enterGate('archivist', ['key:skimmer'], 5000, 1);
  takeStrand(st);
  dismissed.length = 0;
  const logBefore = st.log.length;
  const jobsBefore = st.snapshot().interlude?.jobs;

  equal(st.leaveSide(), true);
  equal(st.side, null);
  equal(st.talking, false);
  equal(st.interlude, INTERLUDES.archivist);
  equal(st.current, null);
  equal(rewards.length, 0);
  equal(failed.length, 0, 'no failure message');
  equal(st.log.length, logBefore, 'no log line');
  equal(st.flags.has('ep_strand_fight:fail'), false);
  equal(st.flags.has('side:strand'), false);
  equal(st.snapshot().interlude?.jobs, jobsBefore);
  ok(dismissed.includes('pirates'));
  equal(st.leaveSide(), false, 'nothing to leave');

  // The goals are met, yet the busy call stays quiet: the episode comes back after the next job, before a check-in.
  runSec(st, 60);
  equal(st.talking, false);
  st.noteJob();
  st.update(0.5);
  equal(st.talking, true);
  equal(st.speaker, 'jax');
});

test('side_episode_end_pushes_the_next_check_in', () => {
  for (const how of ['fail', 'leave'] as const) {
    resetStub();
    const st = enterGate('archivist', ['key:skimmer'], 0, 1);
    takeStrand(st);
    // The episode runs past the check-in's time.
    runSec(st, INTERLUDES.archivist.checkIn + 30);
    equal(st.talking, false);
    if (how === 'fail') st.onEvent('died');
    else st.leaveSide();
    equal(st.side, null);
    // No check-in barges in right after the side contact hangs up...
    runSec(st, INTERLUDE_MIN - 2);
    equal(st.talking, false, how);
    // ...but it does ring once a full pause has gone by.
    runSec(st, 6);
    equal(st.talking, true, how);
    equal(st.speaker, 'locke');
  }
});

test('episode_to_a_barred_dock_is_not_offered', () => {
  resetStub();
  shipRating = 1e6;
  barred.add('OUTPOST KORREX');
  const st = enterGate('archivist', ['key:skimmer'], 5000, 5);
  runSec(st, INTERLUDE_MIN + 1);
  equal(st.speaker, 'jax');
  pickChoice(st, 'NOT NOW');
  // Corwin's Locker ends by docking at Korrex, which this pilot cannot do: it never rings.
  runSec(st, 60);
  equal(st.talking, false);
  equal(st.side, null);
  // The journal does not promise it either.
  ok(st.pendingEpisode?.id !== 'locker', `barred locker is not pending: ${st.pendingEpisode?.id}`);
  // Once it is not barred, it is offered.
  barred.clear();
  st.update(0.5);
  equal(st.speaker, 'mara');
  equal(st.offering, true);
  equal(st.pendingEpisode?.id, 'locker');
});

test('death_before_the_side_ships_come_is_no_failure', () => {
  resetStub();
  const st = enterGate('archivist', ['key:skimmer'], 0, 1);
  spawnOk = false;
  runSec(st, INTERLUDE_MIN + 1);
  pickChoice(st, "I'M IN.");
  pickChoice(st, 'WHO PAYS');
  st.update(0.5);
  // Razz is in another sector: the ships are still pending, and nothing has been fought.
  st.onEvent('died');
  deepEqual(st.side, { ep: 'strand', beat: 'ep_strand_fight' });
  equal(failed.length, 0);
  equal(st.flags.has('ep_strand_fight:fail'), false);
  ok(!st.log.some((l) => l.includes('DROVE YOU OFF')));
  // Once the ships come, dying fails it.
  spawnOk = true;
  st.update(0.5);
  st.onEvent('died');
  equal(st.side, null);
  equal(st.flags.has('ep_strand_fight:fail'), true);
  equal(failed.length, 1);
});

test('quiet_while_an_episode_runs_and_never_offered_twice', () => {
  resetStub();
  shipRating = 1e6;
  const st = enterGate('archivist', ['key:skimmer'], 5000, 1);
  takeStrand(st);
  const side = st.side;
  // Goals are met, yet 120 s ring nothing: no busy call, no check-in.
  runSec(st, 120);
  equal(st.talking, false);
  equal(st.speaker, 'jax');
  deepEqual(st.side, side);
  equal(st.current, null);

  for (let i = 0; i < 3; i++) st.onKill('pirates', 'destroyed');
  st.update(0.5);
  equal(st.side?.beat, 'ep_strand_split');
  pickChoice(st, 'SAME TIME');
  equal(st.side, null);
  equal(st.flags.has('side:strand'), true);

  // A long idle plus a job never re-offers it.
  const jax = (): boolean => st.talking && st.speaker === 'jax';
  for (let n = 0; n < 4; n++) {
    runSec(st, 600);
    st.noteJob();
    runSec(st, 30);
    while (st.talking) { ok(!jax(), 'strand offered again'); hearLines(st); if (st.choosing) pickChoice(st, st.choices[st.choices.length - 1].text.slice(0, 5)); else break; }
  }
  equal(st.flags.has('side:strand'), true);
  ok(st.side === null || st.side.ep !== 'strand');
});

test('korrex_both_routes_and_main_payoffs', () => {
  for (const callDeacon of [false, true]) {
    resetStub();
    const st = enterGate('hive_descent', ['tail:fail'], 0, 3);
    runSec(st, INTERLUDE_MIN + 1);
    equal(st.speaker, 'pell');
    pickChoice(st, "I'M ON MY WAY.");
    pickChoice(st, 'STAY INSIDE.');
    st.update(0.5);
    st.onKill('pirates', 'destroyed');
    st.onKill('pirates', 'destroyed');
    st.update(0.5);
    equal(st.side?.beat, 'ep_korrex_story');
    equal(st.speaker, 'pell');

    if (callDeacon) {
      pickChoice(st, 'CALL DEACON.');
      equal(st.side?.beat, 'ep_korrex_deacon');
      equal(st.speaker, 'razz');
      const spoken: string[] = [];
      while (st.talking && !st.choosing) { spoken.push(st.text); st.chars = 999; st.advance(); }
      ok(spoken.some((l) => l.includes('until the heat is off me')), 'tail:fail line spoken by Deacon');
      st.choose(0);
      while (st.replying) { st.chars = 999; st.advance(); }
      ok(st.log.includes('DEACON DODGED THE QUESTION ABOUT KORREX.'));
    } else {
      pickChoice(st, 'KEEP IT QUIET.');
    }

    equal(st.side, null);
    equal(st.flags.has('side:korrex'), true);
    equal(rewards.length, 1);
    equal(rewards[0].credits, 3000);
    equal(rewards[0].key, 'side:ep_korrex_story');
    equal(st.snapshot().interlude?.jobs, 4);
  }

  // Main-beat payoff lines appear iff side:<ep> is set.
  const linesOf = (id: string, flags: string[]): string[] => {
    const st = new Story(hostStub);
    st.resume({ id, keys: 1, flags, timer: -1, log: [], complete: false, ending: '' });
    const out: string[] = [];
    while (st.talking && !st.choosing) { out.push(st.text); st.chars = 999; st.advance(); }
    return out;
  };
  ok(!linesOf('jax_warning', []).some((l) => l.includes('paymaster')));
  ok(linesOf('jax_warning', ['side:strand']).some((l) => l.includes('You kept three escorts off my back at the Slagworks')));
  ok(!linesOf('mara_run', []).some((l) => l.includes('wearing his jacket')));
  ok(linesOf('mara_run', ['side:locker']).some((l) => l.includes("I'm wearing his jacket")));
  ok(!linesOf('hive_mara', []).some((l) => l.includes('Ida Pell')));
  ok(linesOf('hive_mara', ['side:korrex']).some((l) => l.includes('And you heard Ida Pell. He walked the whole night shift')));
  ok(!linesOf('confession', []).some((l) => l.includes('Ida Pell')));
  ok(linesOf('confession', ['side:korrex']).some((l) => l.includes('Ida Pell saw him go. She told you so: a long coat with the hood up, and in no hurry.')));
});

// ---- 3. Saves & backwards compatibility ----------------------------------------------------------
console.log('Save/load and backwards compatibility:');

test('snapshot_shape_and_legacy_saves', () => {
  resetStub();
  const st = enterGate('archivist', ['glasswake:ok', 'key:skimmer'], 400, 1);
  const snap = st.snapshot();
  equal('side' in snap, false, 'no-episode snapshot must omit side');
  deepEqual(snap, {
    id: 'archivist', keys: 1, flags: ['glasswake:ok', 'key:skimmer'], timer: -1, log: [],
    complete: false, ending: '', paid: [], lean: undefined,
    interlude: { by: 'locke', t: 0, next: INTERLUDES.archivist.checkIn, earned: 400, jobs: 1, hush: false },
  });

  // Legacy indices and pre-side saves load identically.
  for (let i = 0; i < LEGACY.length; i++) {
    const leg = new Story(hostStub);
    leg.resume(null, i, false);
    equal(leg.id, LEGACY[i]);
    equal(leg.side, null);
    equal('side' in leg.snapshot(), false);
  }
});

test('save_and_resume_mid_episode', () => {
  resetStub();
  const st = enterGate('archivist', ['glasswake:ok', 'key:skimmer'], 750, 1);
  st.log.push('READ CORWIN\'S SUMS AT GLASSWAKE.');
  runSec(st, INTERLUDE_MIN + 2);
  pickChoice(st, "I'M IN.");
  pickChoice(st, 'TRY TO KEEP UP');
  st.update(0.5);
  st.onKill('pirates', 'destroyed');
  equal(st.kills, 1);

  const raw = JSON.parse(JSON.stringify(st.snapshot())) as StorySave;
  deepEqual(raw.side, { ep: 'strand', beat: 'ep_strand_fight' });
  deepEqual(raw.log, ['READ CORWIN\'S SUMS AT GLASSWAKE.']);

  const loaded = new Story(hostStub);
  loaded.resume(raw);
  equal(loaded.id, 'archivist');
  equal(loaded.interlude, INTERLUDES.archivist);
  equal(loaded.current, null);
  deepEqual(loaded.side, { ep: 'strand', beat: 'ep_strand_fight' });
  equal(loaded.kills, 0);
  equal(loaded.talking, true);
  equal(loaded.speaker, 'jax');
  // Re-choosing the same flirt reply does not double-count lean.
  pickChoice(loaded, 'TRY TO KEEP UP');
  equal(loaded.lean.jax, 1);

  // Mid-episode save on ep_korrex_deacon (after ep_korrex_story already paid) does not pay twice on load.
  resetStub();
  const k = enterGate('hive_descent', [], 200, 3);
  runSec(k, INTERLUDE_MIN + 1);
  pickChoice(k, "I'M ON MY WAY.");
  pickChoice(k, 'STAY INSIDE.');
  k.update(0.5);
  k.onKill('pirates', 'destroyed');
  k.onKill('pirates', 'destroyed');
  k.update(0.5);
  pickChoice(k, 'CALL DEACON.');
  equal(k.side?.beat, 'ep_korrex_deacon');
  equal(rewards.length, 1);

  const kSave = JSON.parse(JSON.stringify(k.snapshot())) as StorySave;
  const k2 = new Story(hostStub);
  k2.resume(kSave);
  equal(k2.side?.beat, 'ep_korrex_deacon');
  pickChoice(k2, "THAT'S NOT AN ANSWER.");
  equal(k2.side, null);
  equal(k2.flags.has('side:korrex'), true);
  equal(rewards.length, 1, 'ep_korrex_story payout not repeated after loading ep_korrex_deacon');
  equal(k2.snapshot().interlude?.jobs, 4);
});

test('deferrals_survive_a_save_and_a_retry_does_not_double_up', () => {
  // LATER, save, reload: still put off until the next job.
  resetStub();
  const st = enterGate('archivist', ['key:skimmer'], 0, 1);
  runSec(st, INTERLUDE_MIN + 1);
  pickChoice(st, 'NOT NOW');
  const raw = JSON.parse(JSON.stringify(st.snapshot())) as StorySave;
  ok(Array.isArray(raw.deferred) && raw.deferred.length === 1, 'the deferral is saved');
  const ld = new Story(hostStub);
  ld.resume(raw);
  runSec(ld, 60);
  equal(ld.talking, false, 'not re-offered without a job');
  ld.noteJob();
  ld.update(0.5);
  equal(ld.talking, true, 'offered after the next job');

  // Flags and log lines the world adds during an episode survive a mid-episode save.
  resetStub();
  const k = enterGate('hive_descent', [], 200, 3);
  runSec(k, INTERLUDE_MIN + 1);
  pickChoice(k, "I'M ON MY WAY.");
  k.flags.add('world:event');
  k.log.push('A WORLD EVENT.');
  const ks = JSON.parse(JSON.stringify(k.snapshot())) as StorySave;
  ok(ks.flags.includes('world:event'), 'flag kept');
  ok(ks.log.includes('A WORLD EVENT.'), 'log line kept');

  // Leave after the first beat paid, take it again: its line is logged once, its pay is not repeated.
  pickChoice(k, 'STAY INSIDE.');
  k.update(0.5);
  k.onKill('pirates', 'destroyed');
  k.onKill('pirates', 'destroyed');
  k.update(0.5);
  pickChoice(k, 'CALL DEACON.');
  equal(rewards.length, 1);
  ok(k.leaveSide());
  k.noteJob();
  runSec(k, 1);
  k.update(0.5);
  pickChoice(k, "I'M ON MY WAY.");
  pickChoice(k, 'STAY INSIDE.');
  k.update(0.5);
  k.onKill('pirates', 'destroyed');
  k.onKill('pirates', 'destroyed');
  k.update(0.5);
  pickChoice(k, 'CALL DEACON.');
  equal(rewards.length, 1, 'no second payout');
  for (const line of k.log) equal(k.log.filter((l) => l === line).length, 1, `logged once: ${line}`);
});

// ---- 4. Real World: dock, pirates, objectivePos, journal, HUD ------------------------------------
console.log('Real World triggers and UI:');

const fb = new FrameBuffer();
fb.resize(320, 180);
const cam = new Camera();
const models = buildModels();
const stacks = new StackRenderer(fb, cam);

function quietWorld(w: World): void {
  const h = w as unknown as { raidTimer: number; distressTimer: number; trafficTimer: number };
  h.raidTimer = h.distressTimer = h.trafficTimer = 1e9;
  w.bugs.ambient = false;
  for (const s of w.ships) if (!s.pilot && !s.tag) s.alive = false;
}

function tickWorld(w: World, sec: number): void {
  for (let i = 0; i < Math.max(1, Math.round(sec * 30)); i++) {
    quietWorld(w);
    w.host.ship.hull = w.host.ship.hullMax;
    w.update(1 / 30);
  }
}

function worldPick(w: World, prefix: string): void {
  for (let i = 0; i < 100 && w.story.talking && !w.story.choosing; i++) {
    w.story.chars = 999;
    w.storyNext(w.host);
  }
  const idx = w.story.choices.findIndex((c) => c.text.startsWith(prefix));
  ok(idx >= 0, `world choice "${prefix}" not in [${w.story.choices.map((c) => c.text).join(', ')}]`);
  w.storyPick(w.host, idx);
  while (w.story.replying) { w.story.chars = 999; w.storyNext(w.host); }
}

test('world_pirates_dock_journal_and_hud', () => {
  const w = new World(models, stacks);
  if (w.host.docked || w.host.berthed) w.undock(w.host);
  w.story.resume({
    id: 'archivist', keys: 1, flags: ['key:codes', 'key:clearance', 'key:skimmer', 'glasswake:ok'],
    timer: -1, log: [], complete: false, ending: '',
    interlude: { by: 'locke', t: 0, next: INTERLUDES.archivist.checkIn, earned: 0, jobs: 1 },
  });
  quietWorld(w);

  // Before offer rings: journal index 0 is the single STORY entry and shows JAX WILL CALL.
  const preEntries = journalEntries(w, w.host);
  equal(preEntries.length, 1);
  ok(preEntries[0].lines.includes("SIDE STORY: STRAND'S BOUNTY"));
  ok(preEntries[0].lines.includes('CAPT JAX STRAND WILL CALL'));

  tickWorld(w, INTERLUDE_MIN + 1);
  equal(w.story.speaker, 'jax');
  worldPick(w, "I'M IN.");
  worldPick(w, 'WHO PAYS');

  // In Origin Reach (sector 0), objectivePos leads through the gate to Ember Reach.
  equal(w.objectivePos()?.label, 'GATE TO EMBER REACH');
  equal(interludeLine(w), 'STORY: DR SENA LOCKE WILL CALL WHEN YOU ARE READY - J');
  const midEntries = journalEntries(w, w.host);
  equal(midEntries.length, 1);
  ok(midEntries[0].lines.includes("SIDE STORY: STRAND'S BOUNTY"));
  ok(midEntries[0].lines.includes("DESTROY THE PAYMASTER'S ESCORT NEAR THE SLAGWORKS. (0/3)"));
  drawObjective(fb, w, cam, 1);

  // Jump to Ember Reach (sector 1): 3 BRIGHTLINE ESCORT ships spawn near SLAGWORKS.
  w.loadSector(1, false);
  tickWorld(w, 0.5);
  const slag = w.stations.find((s) => s.def.name === 'SLAGWORKS')!;
  const escorts = w.ships.filter((s) => s.alive && s.tag === 'pirates');
  equal(escorts.length, 3);
  ok(escorts.every((s) => s.label === 'BRIGHTLINE ESCORT' && Math.hypot(s.x - slag.x, s.y - slag.y) < 3500));
  equal(w.objectivePos()?.label, 'BRIGHTLINE ESCORT');

  const killShip = (s: Ship): void => { (w as unknown as { kill(s: Ship, by: Ship): void }).kill(s, w.host.ship); };
  killShip(escorts[0]);
  ok(journalEntries(w, w.host)[0].lines.includes("DESTROY THE PAYMASTER'S ESCORT NEAR THE SLAGWORKS. (1/3)"));
  killShip(escorts[1]);
  killShip(escorts[2]);
  tickWorld(w, 0.2);

  equal(w.story.side?.beat, 'ep_strand_split');
  const creditsBefore = w.host.credits;
  worldPick(w, "WE'RE EVEN");
  equal(w.host.credits - creditsBefore, 3000);
  equal(w.story.side, null);
  equal(w.story.flags.has('side:strand'), true);
  equal(w.ships.filter((s) => s.alive && s.tag === 'pirates').length, 0);

  // Unlock Corwin's Locker at 5 jobs in Origin Reach and complete its dock trigger at Outpost Korrex.
  w.loadSector(0, false);
  while ((w.story.snapshot().interlude?.jobs ?? 0) < 5) w.story.noteJob();
  ok(journalEntries(w, w.host)[0].lines.includes("SIDE STORY: CORWIN'S LOCKER"));
  ok(journalEntries(w, w.host)[0].lines.includes('MARA JANE WILL CALL'));
  tickWorld(w, 0.5);
  equal(w.story.speaker, 'mara');
  worldPick(w, "I'LL MEET YOU");
  for (let i = 0; i < 50 && w.story.talking; i++) { w.story.chars = 999; w.storyNext(w.host); }
  equal(w.objectivePos()?.label, 'OUTPOST KORREX');
  const korrex = w.stations.find((s) => s.def.name === 'OUTPOST KORREX')!;
  // Flying close without docking does not trigger 'dock'.
  w.host.ship.x = korrex.x + korrex.dockRange + 40;
  w.host.ship.y = korrex.y;
  tickWorld(w, 0.2);
  equal(w.story.side?.beat, 'ep_locker_dock');
  // Docking triggers ep_locker_open.
  w.dock(w.host, korrex);
  tickWorld(w, 0.1);
  equal(w.story.side?.beat, 'ep_locker_open');
  const lockerLines: string[] = [];
  while (w.story.talking && !w.story.choosing) { lockerLines.push(w.story.text); w.story.chars = 999; w.storyNext(w.host); }
  ok(lockerLines.some((l) => l.includes('Jax Strand is telling the whole Den')), 'Mara echoes side:strand');
  const beforeLockerPay = w.host.credits;
  w.storyPick(w.host, 0);
  while (w.story.replying) { w.story.chars = 999; w.storyNext(w.host); }
  equal(w.host.credits - beforeLockerPay, 3000);
  equal(w.story.flags.has('side:locker'), true);
  equal(w.story.side, null);

  // Ida Pell's portrait renders and skipInterlude in World dismisses spawned watchers.
  ok(!!contactPortrait('pell'));
  w.undock(w.host);
  w.host.dockSeq.phase = 0;
  w.story.resume({
    id: 'hive_descent', keys: 1, flags: ['key:codes', 'key:clearance', 'key:skimmer'],
    timer: -1, log: [], complete: false, ending: '',
    interlude: { by: 'locke', t: INTERLUDE_MIN + 1, next: INTERLUDES.hive_descent.checkIn, earned: 0, jobs: 3 },
  });
  tickWorld(w, 0.5);
  equal(w.story.speaker, 'pell');
  worldPick(w, "I'M ON MY WAY.");
  worldPick(w, 'WHY DO THEY');
  tickWorld(w, 0.5);
  const watchers = w.ships.filter((s) => s.alive && s.tag === 'pirates');
  equal(watchers.length, 2);
  ok(watchers.every((s) => s.label === 'UNMARKED WATCHER'));
  w.story.skipInterlude();
  equal(w.ships.filter((s) => s.alive && s.tag === 'pirates').length, 0);
  equal(w.story.current?.id, 'hive_descent');
});

test('world_side_pack_waits_at_its_haunt', () => {
  const w = new World(models, stacks);
  if (w.host.docked || w.host.berthed) w.undock(w.host);
  w.story.resume({
    id: 'archivist', keys: 1, flags: ['key:codes', 'key:clearance', 'key:skimmer', 'glasswake:ok'],
    timer: -1, log: [], complete: false, ending: '',
    interlude: { by: 'locke', t: 0, next: INTERLUDES.archivist.checkIn, earned: 0, jobs: 1 },
  });
  quietWorld(w);
  tickWorld(w, INTERLUDE_MIN + 1);
  equal(w.story.speaker, 'jax');
  worldPick(w, "I'M IN.");
  worldPick(w, 'WHO PAYS');
  w.loadSector(1, false);
  tickWorld(w, 0.5);
  const pack = w.ships.filter((s) => s.alive && s.tag === 'pirates');
  equal(pack.length, 3);
  const haunt = { x: pack[0].hauntX, y: pack[0].hauntY };
  ok(pack.every((s) => Number.isFinite(s.hauntX)));
  // Nobody of the party near: Razz is far off, and the pack keeps to its haunt (it used to hunt 9000 units out).
  w.host.ship.x = haunt.x + (haunt.x < 9000 ? 7500 : -7500);
  w.host.ship.y = haunt.y;
  w.host.ship.vx = w.host.ship.vy = 0;
  for (let t = 0; t < 60; t++) {
    tickWorld(w, 1);
    w.host.ship.x = haunt.x + (haunt.x < 9000 ? 7500 : -7500);
    w.host.ship.y = haunt.y;
    w.host.ship.vx = w.host.ship.vy = 0;
    for (const s of pack) ok(!s.alive || Math.hypot(s.x - haunt.x, s.y - haunt.y) < 2500, `pack strayed to ${Math.round(Math.hypot(s.x - haunt.x, s.y - haunt.y))} at ${t}s`);
  }
  ok(pack.some((s) => s.alive));
});

// ---- 5. Co-op mirroring, votes, payouts and mid-episode join -------------------------------------
console.log('Co-op side episodes:');

const store = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

const DT = 1 / 60;
const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
let T = 0;

interface GuestHandle { name: string; w: World; s: GuestSession; keep: StoredPilot | null; key: string }

test('coop_offer_vote_payout_and_mid_join', () => {
  const net = new MemoryNet({ latency: 30, jitter: 10, loss: 0.02 });
  const hw = new World(models, stacks, { multiplayer: true, story: true });
  hw.chooseStarter(hw.host, R_HELIOS, C_FIGHTER);
  hw.npcSpecials = false;
  hw.host.name = 'RAZZ';
  hw.beatClock = () => (T + 5000) / BEAT_MS;
  if (hw.host.docked || hw.host.berthed) hw.undock(hw.host);
  quietWorld(hw);
  const host = new HostSession(hw, net.host('SIDECP'), { now: () => T + 5000, epoch: () => 0, hulls: [{ race: R_HELIOS, cls: C_FIGHTER }] });
  const guests: GuestHandle[] = [];

  const joinGuest = (name: string, kept: StoredPilot | null = null, key = ''): GuestHandle => {
    const gw = new World(models, stacks, { mirror: true });
    const clock = 900 + guests.length * 700;
    const g: GuestHandle = { name, w: gw, keep: kept, key, s: null as unknown as GuestSession };
    g.s = new GuestSession(gw, net.join(), {
      name, hull: 0, now: () => T + clock, kept, key,
      onKeep: (saved, k) => { g.keep = saved; if (k) g.key = k; },
    });
    gw.beatClock = () => { const b = g.s.hostBeatAt(T + clock); return Number.isFinite(b) ? b : null; };
    guests.push(g);
    return g;
  };

  const pump = (sec: number, until?: () => boolean): void => {
    for (let n = 0; n < Math.round(sec * 60); n++) {
      for (let k = 0; k < 4; k++) { T += (DT * 1000) / 4; net.pump(T); }
      quietWorld(hw);
      hw.beginFrame();
      host.before();
      hw.control(hw.host, IDLE);
      for (const s of hw.ships) if (s.alive && s.pilot) { s.hull = s.hullMax; s.shield = s.shieldMax; }
      hw.update(DT / 2);
      hw.update(DT / 2);
      host.after(DT);
      for (const g of guests) {
        if (g.s.state === 'ended') continue;
        g.w.beginFrame();
        g.s.before();
        g.s.control(IDLE, DT);
        g.w.update(DT / 2);
        g.w.update(DT / 2);
      }
      if (until?.()) break;
    }
  };

  const ada = joinGuest('ADA');
  const ben = joinGuest('BEN');
  pump(1.5);
  host.launch();
  pump(2);
  const A = hw.pilots.find((p) => p.name === 'ADA')!;
  const B = hw.pilots.find((p) => p.name === 'BEN')!;
  ok(!!A && !!B);
  for (const p of [A, B]) if (p.docked || p.berthed) hw.undock(p);

  // Resume into archivist interlude with 1 job, goals NOT yet met (shipRating = 0), t near INTERLUDE_MIN.
  hw.storyRating = () => 0;
  hw.story.resume({
    id: 'archivist', keys: 1, flags: ['key:codes', 'key:clearance', 'key:skimmer', 'glasswake:ok'],
    timer: -1, log: [], complete: false, ending: '', campaign: hw.story.campaign,
    interlude: { by: 'locke', t: INTERLUDE_MIN - 0.5, next: INTERLUDES.archivist.checkIn, earned: 2000, jobs: 1 },
  });
  pump(1.2, () => hw.story.talking);
  equal(hw.story.speaker, 'jax');

  // Same call on host and both guests during the offer, including {crew} substitution.
  const offerLines: string[] = [];
  for (let step = 0; step < 10 && hw.story.talking && !hw.story.choosing; step++) {
    pump(0.4);
    offerLines.push(hw.story.text);
    for (const g of [ada, ben]) {
      equal(g.w.story.speaker, hw.story.speaker);
      equal(g.w.story.text, hw.story.text);
      equal(g.w.story.id, 'archivist');
    }
    hw.story.chars = 999;
    hw.storyNext(hw.host);
  }
  ok(offerLines.some((l) => l.includes('ADA') && l.includes('BEN')), `crew offer line names guests: ${JSON.stringify(offerLines)}`);
  pump(0.5);
  equal(hw.story.choosing, true);
  for (const g of [ada, ben]) {
    deepEqual(g.w.story.choices.map((c) => c.text), ["I'M IN.", 'NOT NOW, STRAND.']);
  }

  // CONTINUE waits while the offer is on the line, even with the goals met (as in single player); guests see it ringing.
  hw.storyRating = () => 1e6;
  equal(hw.story.offering, true);
  for (const g of [ada, ben]) equal(g.w.story.offering, true);
  equal(hw.coop!.goOn(A), false);
  equal(hw.story.coop?.cont.includes(A.id) ?? false, false);

  // Guests vote TAKE IT ("I'M IN."), host votes LATER -> guest majority wins TAKE IT!
  ada.w.storyPick(ada.w.local, 0);
  ben.w.storyPick(ben.w.local, 0);
  hw.storyPick(hw.host, 1);
  pump(0.8, () => !hw.story.choosing);
  equal(hw.story.said, "I'M IN.");
  equal(hw.story.coop?.cont.length, 0, 'TAKE IT clears pending CONTINUE asks');
  while (hw.story.replying) { hw.story.chars = 999; hw.storyNext(hw.host); }
  pump(0.6);

  // Episode is running: host and guests show ep_strand_fight, and CONTINUE is blocked for everyone.
  deepEqual(hw.story.side, { ep: 'strand', beat: 'ep_strand_fight' });
  for (const g of [ada, ben]) {
    deepEqual(g.w.story.side, { ep: 'strand', beat: 'ep_strand_fight' });
    equal(g.w.story.speaker, 'jax');
    equal(g.w.story.sideBeat?.objective, hw.story.sideBeat?.objective);
    ok(journalEntries(g.w, g.w.local)[0].lines.includes("SIDE STORY: STRAND'S BOUNTY"));
  }
  equal(hw.story.continueStory(), false);

  // A third guest joining mid-episode immediately mirrors it.
  const cy = joinGuest('CY');
  pump(3, () => cy.s.state === 'playing' && cy.w.story.side !== null);
  const C = hw.pilots.find((p) => p.name === 'CY')!;
  if (C.docked || C.berthed) hw.undock(C);
  pump(0.5);
  deepEqual(cy.w.story.side, { ep: 'strand', beat: 'ep_strand_fight' });
  equal(cy.w.story.speaker, 'jax');
  ok(journalEntries(cy.w, cy.w.local)[0].lines.includes("SIDE STORY: STRAND'S BOUNTY"));

  // Finish ep_strand_fight talk and jump to Ember Reach: 3 escorts + partyExtra spawn.
  while (hw.story.talking && !hw.story.choosing) { hw.story.chars = 999; hw.storyNext(hw.host); }
  pump(0.4);
  for (const g of [ada, ben, cy]) g.w.storyPick(g.w.local, 0);
  hw.storyPick(hw.host, 0);
  pump(0.8, () => !hw.story.choosing);
  while (hw.story.replying) { hw.story.chars = 999; hw.storyNext(hw.host); }

  hw.loadSector(1, false);
  pump(1);
  const sideFoes = hw.ships.filter((s) => s.alive && s.tag === 'pirates');
  const partyExtras = hw.ships.filter((s) => s.alive && s.tag === PARTY_TAG);
  equal(sideFoes.length, 3);
  ok(partyExtras.length >= 2, 'partyExtra ships spawned for co-op side fight');

  // Guests' kills count toward the side beat.
  const killShip = (s: Ship, by: Ship): void => { (hw as unknown as { kill(s: Ship, by: Ship): void }).kill(s, by); };
  killShip(sideFoes[0], A.ship);
  killShip(sideFoes[1], B.ship);
  killShip(sideFoes[2], C.ship);
  pump(0.8);
  equal(hw.story.side?.beat, 'ep_strand_split');
  equal(hw.ships.filter((s) => s.alive && s.tag === PARTY_TAG).length, 0, 'partyExtra withdraws once fight ends');

  // Finish ep_strand_split: every pilot in the party is paid +3000 CR once.
  const party = [hw.host, A, B, C];
  const pursesBefore = party.map((p) => p.credits);
  while (hw.story.talking && !hw.story.choosing) { hw.story.chars = 999; hw.storyNext(hw.host); }
  pump(0.4);
  for (const g of [ada, ben, cy]) g.w.storyPick(g.w.local, 0);
  hw.storyPick(hw.host, 0);
  pump(0.8, () => !hw.story.choosing);
  while (hw.story.replying) { hw.story.chars = 999; hw.storyNext(hw.host); }
  pump(1);

  equal(hw.story.side, null);
  equal(hw.story.flags.has('side:strand'), true);
  party.forEach((p, idx) => equal(p.credits - pursesBefore[idx], 3000, `${p.name} paid 3000 CR`));
  ok(A.storyPaid.some((k) => k.endsWith(':side:ep_strand_split')));

  // Rejoining with ADA's kept pilot after reloading an earlier save does not pay ADA twice.
  ok(!!ada.keep, 'ADA kept her pilot');
  ada.s.leave();
  pump(0.5);
  hw.story.resume({
    id: 'archivist', keys: 1, flags: ['key:codes', 'key:clearance', 'key:skimmer'],
    timer: -1, log: [], complete: false, ending: '', campaign: hw.story.campaign,
    interlude: { by: 'locke', t: 60, next: INTERLUDES.archivist.checkIn, earned: 0, jobs: 1 },
    side: { ep: 'strand', beat: 'ep_strand_split' },
  });
  const ada2 = joinGuest('ADA', ada.keep, ada.key);
  pump(2.5, () => ada2.s.state === 'playing');
  const A2 = hw.pilots.find((p) => p.name === 'ADA')!;
  const adaCreditsBefore = A2.credits;
  const hostCreditsBefore = hw.host.credits;
  while (hw.story.talking && !hw.story.choosing) { hw.story.chars = 999; hw.storyNext(hw.host); }
  pump(0.4);
  for (const g of [ben, cy, ada2]) g.w.storyPick(g.w.local, 0);
  hw.storyPick(hw.host, 0);
  pump(0.8, () => !hw.story.choosing);
  while (hw.story.replying) { hw.story.chars = 999; hw.storyNext(hw.host); }
  pump(0.6);
  equal(hw.host.credits - hostCreditsBefore, 3000, 'host replaying save is paid');
  equal(A2.credits - adaCreditsBefore, 0, 'returning guest with kept pilot is not paid twice');

  // ---- Leaving, failing and the party's extras (a fresh run of Strand's Bounty) ----
  {
    const crew = [ben, cy, ada2];
    const decideAll = (i: number): void => {
      while (hw.story.talking && !hw.story.choosing) { hw.story.chars = 999; hw.storyNext(hw.host); }
      pump(0.4);
      for (const g of crew) g.w.storyPick(g.w.local, i);
      hw.storyPick(hw.host, i);
      pump(0.8, () => !hw.story.choosing);
      while (hw.story.replying) { hw.story.chars = 999; hw.storyNext(hw.host); }
      pump(0.6);
    };
    const mirrors = (f: (w: World) => void): void => { for (const g of crew) f(g.w); };
    const party2 = [hw.host, ...hw.pilots.filter((p) => ['BEN', 'CY', 'ADA'].includes(p.name))];
    hw.storyRating = () => 0;
    hw.story.resume({
      id: 'archivist', keys: 1, flags: ['key:codes', 'key:clearance', 'key:skimmer', 'glasswake:ok'],
      timer: -1, log: [], complete: false, ending: '', campaign: hw.story.campaign,
      interlude: { by: 'locke', t: INTERLUDE_MIN - 0.5, next: INTERLUDES.archivist.checkIn, earned: 0, jobs: 1 },
    });
    pump(1.5, () => hw.story.talking);
    equal(hw.story.speaker, 'jax');
    decideAll(0);
    decideAll(0);
    deepEqual(hw.story.side, { ep: 'strand', beat: 'ep_strand_fight' });
    if (hw.sectorIndex !== 1) hw.loadSector(1, false);
    pump(1);
    const foes = hw.ships.filter((s) => s.alive && s.tag === 'pirates');
    const extras = hw.ships.filter((s) => s.alive && s.tag === PARTY_TAG);
    equal(foes.length, 3);
    ok(extras.length >= 2);
    ok(foes.every((s) => s.label === 'BRIGHTLINE ESCORT'), 'counted ships carry the foe label');
    ok(extras.every((s) => s.label === 'BRIGHTLINE ESCORT WING'), `extras named apart: ${extras.map((s) => s.label)}`);

    // Through a gate: the extras do not follow the party into another sector (nor does the pack).
    hw.loadSector(0, true);
    pump(1);
    equal(hw.ships.filter((s) => s.alive && (s.tag === PARTY_TAG || s.tag === 'pirates')).length, 0, 'no side ships followed the gate');
    deepEqual(hw.story.side, { ep: 'strand', beat: 'ep_strand_fight' });

    // LEAVE THE SIDE STORY: the party settles it as it settles CONTINUE (a majority, or half with the host).
    const purses = party2.map((p) => p.credits);
    equal(ben.w.storyContinue(ben.w.local), true);
    pump(0.5);
    equal(hw.story.coop?.cont.length, 1);
    deepEqual(hw.story.side, { ep: 'strand', beat: 'ep_strand_fight' });
    equal(cy.w.storyContinue(cy.w.local), true);
    pump(0.5);
    deepEqual(hw.story.side, { ep: 'strand', beat: 'ep_strand_fight' }, 'two of four without the host is not a majority');
    equal(hw.storyContinue(hw.host), true);
    pump(0.8);
    equal(hw.story.side, null);
    mirrors((w) => equal(w.story.side, null));
    equal(hw.story.flags.has('ep_strand_fight:fail'), false);
    equal(hw.story.flags.has('side:strand'), false);
    party2.forEach((p, i) => equal(p.credits, purses[i], `${p.name} not paid for leaving`));

    // Offered again after the next job, on every screen.
    pump(2);
    equal(hw.story.talking, false);
    hw.story.noteJob();
    pump(2, () => hw.story.talking);
    equal(hw.story.speaker, 'jax');
    pump(0.6);
    mirrors((w) => equal(w.story.speaker, 'jax'));

    // Take it again and lose the fight: everyone returns to the interlude, nobody is paid, and it is offered again.
    decideAll(0);
    decideAll(0);
    deepEqual(hw.story.side, { ep: 'strand', beat: 'ep_strand_fight' });
    hw.loadSector(1, false);
    pump(1);
    equal(hw.ships.filter((s) => s.alive && s.tag === 'pirates').length, 3);
    hw.story.onEvent('died');
    pump(0.8);
    equal(hw.story.side, null);
    mirrors((w) => { equal(w.story.side, null); equal(w.story.id, 'archivist'); });
    equal(hw.story.id, 'archivist');
    equal(hw.story.flags.has('ep_strand_fight:fail'), true);
    equal(hw.ships.filter((s) => s.alive && (s.tag === 'pirates' || s.tag === PARTY_TAG)).length, 0);
    party2.forEach((p, i) => equal(p.credits, purses[i], `${p.name} not paid for a lost fight`));
    pump(2);
    equal(hw.story.talking, false);
    hw.story.noteJob();
    pump(2, () => hw.story.talking);
    equal(hw.story.speaker, 'jax');
    pump(0.6);
    mirrors((w) => equal(w.story.speaker, 'jax'));
  }

  for (const g of guests) if (g.s.state !== 'ended') g.s.leave();
  host.close();
});

if (failures) {
  console.error(`${failures} test(s) failed.`);
  process.exit(1);
}
console.log('OK: side episodes pass all static, lifecycle, save, world and co-op checks.');
