/**
 * The endgame made fair, warned and winnable (docs/storyfix.md), in a real headless World:
 *   - a death in each decisive fight sends Razz back to the dock with the beat open, and the fight comes back;
 *   - the Seam's clock running out is a retry too;
 *   - every decisive beat warns, waits for READY (NOT YET, ENTER and launching bring the question back) and can be
 *     given up by choice (the routes that used to need a death);
 *   - story hunters come back after a trip down to a planet's surface;
 *   - Halvarn's enforcers come in waves (by difficulty);
 *   - allies by flag; the Bellows' boarding window and the boarding hint;
 *   - ending texts by who holds the shard, the core and whether the cache opened; the proof's copies;
 *   - recorder finds saved at once; the escort's and the hive's true records; Deacon's line reads the hull;
 *   - the Chapter 6 arc, from a Chapter 5 close and from an old ended save;
 *   - payouts. (Every ending's reachability is walked by npm run test:story: tools/story/routes.ts.)
 *
 *   npx rolldown tools/storyfix/test.ts --file .gallery/storyfix.mjs --platform node && node .gallery/storyfix.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World, type Pilot, type Ship } from '../../src/game/world';
import type { SaveData } from '../../src/game/save';
import { BEAT, BEATS, INTERLUDES, STORY_PAY, Story, storyPay, type StoryHost } from '../../src/game/story';
import { journalEntries } from '../../src/game/quests';
import { SURFACES, SURFACE_BASE } from '../../src/world/surface';
import { C_FIGHTER, C_FRIGATE } from '../../src/game/races';
import { DIFFICULTIES } from '../../src/game/difficulty';
import { gateBar } from '../../src/game/gateBars';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };

const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
type Hidden = { kill(s: Ship, by: Ship | null): void; bellowsT: number };
const H = (w: World): Hidden => w as unknown as Hidden;

/** Run the world, keeping Razz's hull full (fights must not end by accident), and the sector quiet. */
// (Steps over the interludes between chapters, but not Chapter 6's: that one is tested below. tools/pacing/test.ts tests the rest.)
function tick(w: World, sec = 0.1, keep = true): void {
  for (let i = 0; i < Math.max(1, Math.round(sec * 60)); i++) {
    if (keep && w.local.ship.alive) w.local.ship.hull = w.local.ship.hullMax;
    w.update(1 / 60);
  }
  if (w.story.id !== 'ghost_signal') w.story.skipInterlude();
}
function quiet(w: World): void {
  const h = w as any;
  h.raidTimer = h.distressTimer = h.trafficTimer = 1e9;
  for (const q of w.ships) if (!q.pilot && !q.tag) q.alive = false;
}
/** Play the channel out: answer `pick` (or the first), then on a READY prompt answer `ready` ('' leaves it open). */
// (300: the 2026-12-15 dialogue runs to about 70 boxes before a choice in `corwin` and `the_choice`.)
function talk(w: World, pick = '', ready = 'READY.'): void {
  const s = w.story;
  for (let i = 0; i < 300 && s.talking && !s.choosing; i++) s.advance();
  const asking = (): boolean => s.choosing && s.choices.some((c) => !!c.act);
  if (s.choosing && !asking()) w.chooseReply(Math.max(0, s.choices.findIndex((c) => c.text.startsWith(pick))));
  for (let i = 0; i < 300 && s.talking && !s.choosing; i++) s.advance();
  if (asking() && ready) {
    w.chooseReply(Math.max(0, s.choices.findIndex((c) => c.text === ready)));
    for (let i = 0; i < 300 && s.talking && !s.choosing; i++) s.advance();
  }
  tick(w);
}
/** Lines said by a story at the start of beat `id` with `flags` (Razz's hull per `hull`). */
function linesOf(id: string, flags: string[], hull?: 'shuttle' | 'fighter' | 'transport' | 'warship'): string[] {
  const host: StoryHost = { spawnStoryShips: () => true, distanceTo: () => Infinity, storyReward: () => {}, storyHull: hull ? () => hull : undefined };
  const q = new Story(host);
  q.resume({ id, flags, timer: -1, log: [], complete: false, ending: '' });
  const out: string[] = [];
  for (let i = 0; i < 60 && q.line >= 0 && !q.choosing; i++) { out.push(q.text); q.chars = 999; q.advance(); }
  return out;
}
function epilogue(id: string, flags: string[]): string {
  const host: StoryHost = { spawnStoryShips: () => true, distanceTo: () => Infinity, storyReward: () => {} };
  const q = new Story(host);
  q.resume({ id, flags, timer: -1, log: [], complete: true, ending: id });
  return q.epilogue;
}
const tagged = (w: World, tag: string): Ship[] => w.ships.filter((s) => s.alive && s.tag === tag);

const base = JSON.parse(JSON.stringify(new World(models, stacks).saveState())) as SaveData;
/** A world loaded at the start of beat `id` with `flags`, in a destroyer (the recommended hull), at a difficulty. */
function at(id: string, flags: string[], diff = 1): World {
  const w = new World(models, stacks);
  w.loadState({ ...base, story: { id, flags, timer: -1, log: [], complete: false, ending: '' } });
  w.difficulty = diff;
  w.npcSpecials = false;
  quiet(w);
  return w;
}
const dockOf = (w: World): { x: number; y: number; dockRange: number } => w.host.lastDock!;
const nearDock = (w: World): boolean => { const d = dockOf(w), p = w.host.ship; return Math.hypot(p.x - d.x, p.y - d.y) < d.dockRange + 400; };
/** Fly Razz out into open space well away from the dock. */
function away(w: World): void { const p = w.host.ship, d = dockOf(w); p.x = d.x + 3000; p.y = d.y + 1500; p.vx = p.vy = 0; }
/** Shoot Razz down and wait for the recovery and the contact's call (the question comes back in flight). */
function shotDown(w: World): void {
  H(w).kill(w.host.ship, null);
  tick(w, 0.2, false);
}

// ---- 1, 2: decisive beats: warned, waited for, retried, given up --------------------------------------
console.log('Decisive fights: warned, READY, a death is a retry, the fight comes back:');
const decisive = BEATS.filter((b) => b.decisive).map((b) => b.id);
check(['hunted', 'double_cross', 'trench_run', 'ashgrave', 'last_stand'].every((id) => decisive.includes(id)), `the decisive beats: ${decisive.join(', ')}`);
for (const b of BEATS.filter((q) => q.decisive)) {
  check(!!b.fail && !!b.decisive!.concede && /RECOMMENDED: /.test(b.decisive!.rec), `${b.id}: a recommendation, and a concession that takes its fail way (${b.fail})`);
  const said = linesOf(b.id, b.id === 'ashgrave' ? ['hunted:fail', 'trench_run:ok'] : []);
  check(said.some((l) => (b.id === 'last_stand' ? /Mr Vann comes aboard my ship/ : /Lose|lose|ward is up|only way to him|take the shard from you|come and object|only way to reach him/).test(l)), `${b.id}: the contact says plainly what is at stake`);
}
for (const [id, flags, kind] of [
  ['hunted', ['reyes_honest'], 'enforcer'],
  ['double_cross', ['sold_out'], 'enforcer'],
  ['ashgrave', ['trench_run:ok', 'hunted:fail'], 'boss'],
] as [string, string[], string][]) {
  const w = at(id, flags);
  away(w);
  talk(w, '', '');
  check(w.story.waiting && w.story.choosing && w.story.choices.map((c) => c.text).join('/').startsWith('READY./NOT YET.'), `${id}: after the talk, the contact asks READY / NOT YET / give up`);
  w.chooseReply(1);
  for (let i = 0; i < 20 && w.story.talking; i++) w.story.advance();
  tick(w, 3);
  check(w.story.waiting && !tagged(w, kind).length && !w.story.talking, `${id}: NOT YET: nothing comes, the channel closes, the other side waits`);
  check(w.story.decisive?.waiting === BEAT[id].decisive!.waiting, `${id}: the HUD and journal say who waits (${BEAT[id].decisive!.waiting})`);
  check(w.story.hail() && w.story.talking, `${id}: ENTER in flight calls the contact back`);
  talk(w, '', 'READY.');
  tick(w, 0.5);
  check(!w.story.waiting && tagged(w, kind).length > 0, `${id}: READY: the fight starts`);
  shotDown(w);
  check(w.story.id === id && w.story.waiting && !tagged(w, kind).length && !tagged(w, 'ally').length, `${id}: shot down: the beat stays open, its ships (and allies) withdraw`);
  check(!w.story.flags.has(`${id}:fail`), `${id}: and nothing is decided`);
  tick(w, 4.5, false);
  check(w.host.ship.alive && nearDock(w), `${id}: Razz recovers at the last dock`);
  tick(w, 7);
  check(w.story.talking, `${id}: back in flight, the contact asks again`);
  talk(w, '', 'READY.');
  tick(w, 0.5);
  check(tagged(w, kind).length > 0, `${id}: READY again: the fight comes back`);
}
{
  // Launching from a dock while a decisive beat waits brings the question back.
  const w = at('hunted', []);
  talk(w, '', '');
  w.chooseReply(1);
  for (let i = 0; i < 20 && w.story.talking; i++) w.story.advance();
  const st = dockOf(w) as any;
  w.host.docked = st;
  tick(w, 1);
  check(!w.story.talking, 'docked: the contact waits');
  w.undock(w.host);
  tick(w, 6);
  check(w.story.talking && w.story.waiting, 'launching: the contact asks for READY again');
}
{
  // The Seam: shot down on the way, and its clock running out, are both retries.
  const w = at('trench_run', ['hunted:fail']);
  away(w);
  talk(w, '', '');
  check(!w.spindleWanted(), 'the Seam: the Spindle takes nobody before READY');
  w.chooseReply(0);
  for (let i = 0; i < 20 && w.story.talking; i++) w.story.advance();
  tick(w);
  check(w.spindleWanted(), 'READY: the Spindle takes Razz down');
  shotDown(w);
  check(w.story.id === 'trench_run' && w.story.waiting && !w.story.flags.has('trench_run:fail'), 'shot down on the way to the Spindle: a retry, not an ending');
  tick(w, 12);
  talk(w, '', 'READY.');
  w.story.onEvent('woke');
  tick(w);
  check(w.story.id === 'trench_run' && w.story.waiting && !w.story.complete && !w.story.flags.has('trench:woke'), "the cache wakes: the ward holds, Razz can go down again");
  tick(w, 7);
  check(w.story.talking && /ward held/.test(w.story.text), 'and Locke says so');
}
{
  // Giving up is a choice, and takes the ways a death used to.
  for (const [id, flags, to] of [['hunted', [], 'shard_taken'], ['double_cross', ['sold_out'], 'end_pawn'], ['trench_run', ['hunted:fail'], 'end_escape'], ['ashgrave', ['trench_run:ok'], 'end_escape'], ['last_stand', [], 'end_quiet']] as [string, string[], string][]) {
    const w = at(id, flags);
    talk(w, '', BEAT[id].decisive!.concede);
    check(w.story.id === to || w.story.ending === to, `${id}: ${BEAT[id].decisive!.concede} goes to ${to} (${w.story.id}) and the record says so`);
    check(w.story.log.includes(BEAT[id].decisive!.concedeLog) && w.story.flags.has(`${id}:conceded`), `${id}: the journal records the choice`);
  }
}
{
  // A save made in the middle of a decisive beat loads back to its warning.
  const w = at('ashgrave', ['trench_run:ok']);
  talk(w, '', 'READY.');
  const back = new World(models, stacks);
  back.loadState(JSON.parse(JSON.stringify(w.saveState())) as SaveData);
  check(back.story.id === 'ashgrave' && back.story.talking && back.story.waiting, 'a save mid-fight loads back to the warning and READY');
}

// ---- 3: story fights stay put ------------------------------------------------------------------
console.log('Story hunters after a trip to a planet surface:');
{
  const w = at('hunted', []);
  away(w);
  talk(w);
  check(tagged(w, 'enforcer').length === 1, 'an enforcer is out');
  const surf = SURFACE_BASE + SURFACES.findIndex((s) => s.sector === 0 && !s.trench);
  w.loadSector(surf, false);
  tick(w, 6);
  check(!tagged(w, 'enforcer').length && w.story.id === 'hunted', 'down on the surface: they cannot follow, the beat is still open');
  w.loadSector(0, false);
  away(w);
  tick(w, 5);
  check(tagged(w, 'enforcer').length === 1, 'back up: the enforcer has found Razz again');
  const boss = at('ashgrave', ['trench_run:ok']);
  away(boss);
  talk(boss);
  const a = tagged(boss, 'boss')[0];
  a.hull = a.hullMax * 0.4;
  tick(boss, 0.2);
  boss.loadSector(surf, false);
  tick(boss, 1);
  boss.loadSector(0, false);
  away(boss);
  tick(boss, 5);
  const b2 = tagged(boss, 'boss')[0];
  check(!!b2 && Math.abs(b2.hull / b2.hullMax - 0.4) < 0.02, 'the Ashgrave comes back as hurt as she left');
}

// ---- 4: the finale -----------------------------------------------------------------------------
console.log('Enforcer waves, allies, the Bellows, payouts:');
for (const diff of [1, 2]) {
  const w = at('hunted', [], diff);
  away(w);
  talk(w);
  const waves: string[] = [];
  for (let k = 0; k < 5 && w.story.id === 'hunted'; k++) {
    for (let i = 0; i < 30 && !tagged(w, 'enforcer').length; i++) tick(w, 1);
    const now = tagged(w, 'enforcer');
    waves.push(now.map((s) => (s.cls === C_FIGHTER ? 'F' : s.cls === C_FRIGATE ? 'FRIGATE' : String(s.cls))).join('+'));
    for (const q of now) H(w).kill(q, w.local.ship);
    tick(w);
  }
  const want = DIFFICULTIES[diff].pack > 1 ? 'F+F / FRIGATE' : 'F / F / FRIGATE';
  check(waves.join(' / ') === want && w.story.id === 'mara_run', `${['EASY', 'NORMAL', 'HARD'][diff]}: waves ${waves.join(' / ')} (want ${want}), then on to Mara`);
}
for (const [flags, want] of [
  [['reyes_honest', 'mara_run:ok', 'deacon_trust'], 4],
  [['tallow_paid', 'mara_run:ok', 'sold_out'], 2],
  [['reyes_asked', 'deacon_paid', 'tail:fail'], 1],
  [['tail:fail'], 0],
] as [string[], number][]) {
  const w = at('ashgrave', ['trench_run:ok', ...flags]);
  away(w);
  talk(w);
  const allies = tagged(w, 'ally');
  check(allies.length === want && allies.every((s) => s.target?.tag === 'boss'), `allies for [${flags.join(', ')}]: ${allies.length} (${allies.map((s) => s.label).join('; ') || 'nobody'}), after the Ashgrave`);
}
{
  const rally = linesOf('rally', ['reyes_honest', 'mara_run:ok', 'deacon_paid', 'tallow_debt']).join(' ');
  check(/Reyes/.test(rally) && /Mara/.test(rally) && /investment/.test(rally) && /favour/.test(rally), 'Locke says who comes and why (Reyes, Mara, Deacon for his advance), and Tallow calls in her favour');
  check(/nobody else is coming/.test(linesOf('rally', ['tail:fail']).join(' ')), 'and says so when nobody does');
  const w = at('ashgrave', ['trench_run:ok']);
  away(w);
  talk(w);
  const a = tagged(w, 'boss')[0], D = DIFFICULTIES[w.difficulty];
  check(a.shield === 0 && H(w).bellowsT > D.bellows - 2, `the Ashgrave comes out with her shields out (${Math.round(H(w).bellowsT)} s window on NORMAL)`);
  check(Math.abs(a.hullMax - Math.round(a.def.hull * D.ashHull)) <= 1, `her hull tuned by difficulty (${a.hullMax})`);
  const p = w.host.ship;
  p.x = a.x + Math.sin(a.heading + Math.PI / 2) * (a.rad + 400); p.y = a.y + Math.cos(a.heading + Math.PI / 2) * (a.rad + 400);
  tick(w, 0.1);
  const hint = w.boardHint(w.host) ?? '';
  check(/TO BOARD THE ASHGRAVE/.test(hint) && /CLOSE IN/.test(hint), `near her, the prompt says what boarding needs: ${hint}`);
  for (let i = 0; i < 30 && !w.host.boardPrompt; i++) {
    p.x = a.x + Math.sin(a.heading + Math.PI / 2) * (a.rad + p.half + 40); p.y = a.y + Math.cos(a.heading + Math.PI / 2) * (a.rad + p.half + 40);
    p.vx = a.vx; p.vy = a.vy;
    tick(w, 1 / 60);
  }
  check(!!w.host.boardPrompt && w.host.boardPrompt === a, 'alongside, slow, shields out: ENTER boards her');
  p.x = a.x + 3000; p.y = a.y; p.vx = p.vy = 0;
  tick(w, D.bellows + 4);
  check(a.alive && a.shield > 0, 'the window closes: her shields come back');
  const route = ['call', 'deacon_meet', 'deacon_price', 'tail', 'manifest_lead', 'reyes', 'archivist', 'graxis_run', 'cache_found', 'hive_call', 'offer'];
  const pay = route.reduce((s, id) => s + storyPay(BEAT[id]), 0);
  check(STORY_PAY === 500 && pay >= 14000 + 840, `payouts: the review's run earns ${pay} from the story by Halvarn's offer (a destroyer 14000 + a first upgrade 840)`);
}

// ---- 4b: an interlude's why can differ by route -------------------------------------------------------
console.log("The trench_run interlude's why, by route:");
{
  const il = INTERLUDES.trench_run, alt = il.whyAlt?.find((a) => a.if === 'sold_out');
  check(!!alt && alt.why !== il.why, 'trench_run has a sold-out why');
  for (const sold of [false, true]) {
    const w = at('last_call', sold ? ['sold_out', 'hunted:ok'] : ['hunted:fail']);
    // By hand: talk() ticks, and tick() steps over interludes.
    for (let i = 0; i < 100 && w.story.talking && !w.story.choosing; i++) w.story.advance();
    w.chooseReply(0);
    for (let i = 0; i < 100 && w.story.talking && !w.story.interlude; i++) w.story.advance();
    const want = sold ? alt?.why : il.why;
    check(w.story.interlude === il && w.story.interludeWhy() === want, `${sold ? 'sold out' : 'held out'}: the story gives the ${sold ? 'sold-out' : 'usual'} why`);
    const story = journalEntries(w, w.host).find((e) => e.group === 'STORY');
    check(!!story && story.lines.includes(want ?? '') && (sold ? !story.lines.includes(il.why) : true), `${sold ? 'sold out' : 'held out'}: the journal shows it`);
  }
}

// ---- 5: endings that match the route -----------------------------------------------------------------
console.log('Chapter 6 endings:');
for (const id of ['end_open', 'end_dark', 'end_sold', 'end_quiet']) {
  const text = epilogue(id, ['hive:proof']);
  check(!text.includes('[CH6') && BEAT[id].proof?.some((line) => typeof line === 'string' && text.includes(line)) === true,
    `${id}: the epilogue includes the recorder's proof`);
}
check(linesOf('end_legacy', ['mara:alone']).some((l) => /on my own/.test(l)) && !linesOf('end_legacy', ['mara:alone']).some((l) => /\bpod\b/i.test(l)), 'Mara left behind is not in a pod');
check(linesOf('tail', [], 'warship').some((l) => /warship/i.test(l)) && linesOf('tail', [], 'shuttle').some((l) => /shuttle/i.test(l)), "Deacon's line reads the hull Razz flies now");
check(/settled|paid/i.test(linesOf('end_legacy', ['tallow:settled']).join(' ')), "Tallow's favour is settled in the ending");
{
  // The recorder found off the detour is saved at once.
  const w = at('graxis_run', []);
  w.story.onEvent('uncovered');
  const back = new World(models, stacks);
  back.loadState(JSON.parse(JSON.stringify(w.saveState())) as SaveData);
  check(back.story.flags.has('hive:proof') && back.story.log.some((l) => l.includes('RECORDER')), 'a recorder found mid-beat survives a save and load, record and all');
  // The escort's true end, and slipping past the broodmother.
  const e = at('mara_run', []);
  talk(e);
  e.story.onEvent('abandoned');
  check(e.story.flags.has('mara:alone') && e.story.log.some((l) => /OWN WAY/.test(l)) && linesOf('trench_run', [...e.story.flags]).some((l) => /on her own/.test(l)), 'left behind, Mara made her own way: the journal and Locke say so');
  const host: StoryHost = { spawnStoryShips: () => true, distanceTo: () => Infinity, storyReward: () => {} };
  const s = new Story(host);
  s.resume({ id: 'hive_descent', flags: [], timer: -1, log: [], complete: false, ending: '' });
  for (let i = 0; i < 50 && s.talking; i++) { s.chars = 999; if (s.choosing) s.choose(0); else s.advance(); }
  s.onEvent('uncovered');
  s.update(0.1);
  check(s.log.some((l) => /SLIPPED PAST THE BROODMOTHER/.test(l)) && !s.log.some((l) => /CLEARED THE SKY/.test(l)), 'slipping past the broodmother is recorded as such');
}
{
  // Corwin's line through the Seam.
  const w = at('trench_run', ['hive:proof']);
  talk(w);
  w.practiceTrench();
  tick(w, 0.2);
  const pos = w.objectivePos();
  const plain = at('trench_run', []);
  talk(plain);
  plain.practiceTrench();
  check(pos?.label === "CORWIN'S LINE" && w.trench.barsTotal === plain.trench.barsTotal + 8, `with the recorder, the nav marks Corwin's line (${pos?.label}) and the Seam gives 8 bars more`);
}

// ---- 6: The Living -----------------------------------------------------------------------------
console.log('Chapter 6:');
function finishChapterSixGate(w: World): void {
  w.storyRating = () => gateBar('ghost_signal', w.difficulty, 0);
  w.host.ship.hull = w.host.ship.hullMax;
  w.host.credits += 1000;
  w.story.noteJob();
  w.story.update(0.1);
}
{
  const w = at('end_escape', ['trench_run:ok', 'hunted:fail', 'reyes_honest']);
  talk(w);
  check(!w.story.complete && w.story.id === 'ghost_signal' && !!w.story.interlude, 'the Chapter 5 close starts an interlude');
  check(!w.storyContinue(w.host), 'the Chapter 6 interlude requires its goals');
  finishChapterSixGate(w);
  w.storyContinue(w.host);
  while (w.story.interlude && w.story.talking) {
    w.story.chars = 999;
    w.story.advance();
  }
  check(w.story.current?.id === 'ghost_signal' && w.story.label === 'CH 6 THE LIVING', 'CONTINUE opens Chapter 6');

  const old = new World(models, stacks);
  old.loadState({ ...base, story: { id: 'end_escape', flags: ['hunted:fail', 'end_escape:ok'], timer: -1, log: [], complete: true, ending: 'end_escape' } });
  quiet(old);
  tick(old, 10);
  check(!old.story.complete && !!old.story.interlude && !old.story.talking, 'an old ending loads into a quiet interlude');
  tick(old, 12);
  check(old.story.talking && old.story.speaker === 'razz', 'twenty seconds later Razz checks in');
  talk(old);
  check(!!old.story.interlude && !old.story.choosing, 'the old ending check-in keeps the gate in place');
  finishChapterSixGate(old);
  check(old.story.id === 'ghost_signal' && !BEAT.ghost_signal.choices, 'ghost_signal is the trip home: no reply to give');
  check(!/chart/i.test(JSON.stringify(BEAT.ghost_signal.lines)) && BEAT.ghost_signal.next === 'ghost_found', 'ghost_signal does not mention the chart and goes on to ghost_found');
  talk(old);
  const approach = (name: string): void => {
    const st = old.stations.find((q) => q.def.name === name)!;
    old.host.ship.x = st.x + st.dockRange + 60;
    old.host.ship.y = st.y;
    old.host.ship.vx = old.host.ship.vy = 0;
    tick(old, 0.3);
  };
  old.dock(old.host, old.stations.find((q) => q.def.name === 'KESTREL HAVEN')!);
  tick(old, 0.3);
  check(old.story.id === 'ghost_found' && old.story.speaker === 'razz' && old.story.talking, 'docking at Kestrel Haven starts ghost_found, and its lines play then');
  const found0 = BEAT.ghost_found.lines[0];
  check(old.story.text === (typeof found0 === 'string' ? found0 : found0.say), 'the discovery plays after docking');
  talk(old, 'FIND CORWIN');
  check(old.story.id === 'ghost_tell' && old.story.speaker === 'mara', 'FIND CORWIN: Razz tells Mara about Corwin');
  talk(old);
  check(old.story.id === 'event_horizon' && old.objectivePos()?.label.startsWith('GATE TO') === true, 'the chart leads to Event Horizon Watch by the gates');
  talk(old);
  old.loadSector(4, false);
  quiet(old);
  check(old.objectivePos()?.label === 'EVENT HORIZON WATCH', 'in the Maw the waypoint is Event Horizon Watch');
  approach('EVENT HORIZON WATCH');
  check(old.story.id === 'corwin', 'Event Horizon Watch: Corwin answers');
  talk(old);
  check(old.story.id === 'confession', 'Deacon speaks after Corwin');
  talk(old);
  check(old.story.id === 'last_stand' && !!old.story.decisive, 'Brightline arrives for the decisive fight');
  old.loadSector(3, false);
  quiet(old);
  talk(old, '', 'READY.');
  tick(old, 1);
  check(!tagged(old, 'boss').length, 'READY outside the Maw: the boss waits');
  old.loadSector(4, false);
  quiet(old);
  away(old);
  tick(old, 1);
  const ash = tagged(old, 'boss')[0];
  check(!!ash && ash.shield > 0 && old.objectivePos()?.label === ash.label, 'in the Maw: the boss arrives and the waypoint marks it');
  H(old).kill(ash, old.host.ship);
  tick(old);
  check(old.story.id === 'the_choice', 'defeating the boss leads to the final choice');
  talk(old, 'RELEASE IT');
  talk(old);
  talk(old);
  check(old.story.complete && old.story.ending === 'end_open', 'releasing the plans completes the story');
}

if (failures) { console.error(`${failures} check(s) failed.`); process.exit(1); }
console.log('OK: the decisive fights and the Chapter 6 route pass.');
