/**
 * The story inside a real (headless) World: the starter hull, the opening's flags, choices with
 * consequences, a mission that fails on its clock, ships sent in and dismissed, an escort that
 * makes port, the flagship captured, and saves (new and old) loading back onto the graph; and the hive
 * detour on LUMEN SHARD (the broodmother only once Razz is down, a death in the hive a retry, Corwin's
 * recorder settling the beat and echoing into chapter 5).
 *
 *   npm run test:story
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World, type Pilot, type Ship } from '../../src/game/world';
import { BEAT } from '../../src/game/story';
import type { SaveData } from '../../src/game/save';
import { surfaceIndexOf, SURFACES } from '../../src/world/surface';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };

const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
type Hidden = { kill(s: Ship, by: Ship | null): void; capture(pilot: Pilot, s: Ship): void };

// (This suite walks the beats: it steps over the interludes between chapters. tools/pacing/test.ts tests those.)
function tick(w: World, sec = 0.1): void { for (let i = 0; i < Math.max(1, Math.round(sec * 60)); i++) { w.local.ship.hull = w.local.ship.hullMax; w.update(1 / 60); } w.story.skipInterlude(); }
/** Hear the contact out and answer with the reply whose text starts with `pick` (or the first); on a decisive beat, then answer `ready` (READY by default). */
function talk(w: World, pick = '', ready = 'READY.'): void {
  const s = w.story;
  for (let i = 0; i < 100 && s.talking && !s.choosing; i++) s.advance();
  if (s.choosing) {
    const i = Math.max(0, s.choices.findIndex((c) => c.text.startsWith(pick)));
    w.chooseReply(i);
  }
  for (let i = 0; i < 100 && s.talking && !s.choosing; i++) s.advance();
  // A decisive beat asks whether Razz is ready (story.ts Decisive).
  if (s.choosing && s.waiting) {
    w.chooseReply(Math.max(0, s.choices.findIndex((c) => c.text === ready)));
    for (let i = 0; i < 100 && s.talking; i++) s.advance();
  }
  tick(w);
}
/** Fight Halvarn's enforcers through their waves (one fighter at a time on NORMAL, then the frigate). */
function beatEnforcers(w: World): number {
  let waves = 0;
  for (let k = 0; k < 6 && w.story.current?.spawn === 'enforcers'; k++) {
    for (let i = 0; i < 20 && !tagged(w, 'enforcer').length && w.story.current?.spawn === 'enforcers'; i++) tick(w, 1);
    const now = tagged(w, 'enforcer');
    if (!now.length) break;
    waves++;
    for (const q of now) (w as unknown as Hidden).kill(q, w.local.ship);
    tick(w);
  }
  return waves;
}
function goTo(w: World, name: string): void {
  // The contact has their say first; arriving counts once the channel closes.
  if (w.story.talking) talk(w);
  const st = w.stations.find((q) => q.def.name === name)!;
  w.local.ship.x = st.x + st.dockRange + 60;
  w.local.ship.y = st.y;
  w.local.ship.vx = w.local.ship.vy = 0;
  tick(w, 0.2);
}
const tagged = (w: World, tag: string): Ship[] => w.ships.filter((s) => s.alive && s.tag === tag);

// ---- a new game: the starter hull and the opening's answers --------------------------------------
console.log('New game, the fighter, cold and suspicious; then the back-door route and the mercenary ending:');
let w = new World(models, stacks);
const credits0 = w.local.credits;
w.chooseStarter(w.local, 6, 0);
check(w.local.ship.race === 6 && w.local.ship.cls === 0, 'chooseStarter puts Razz in a Morvak fighter');
check(w.local.credits === credits0 && w.local.fuel === w.local.fuelMax && w.local.ship.hull === w.local.ship.hullMax, 'credits untouched, a full tank, a sound hull');
w.story.begin(['cold', 'suspicious', 'ship_fighter'], ["CORWIN AND RAZZ HADN'T SPOKEN IN YEARS."]);
check(w.story.id === 'call' && w.story.speaker === 'mara', "Mara's first call opens the story");
{
  // Whatever the wording, the line written for a cold Razz is one Mara says.
  const cold = (BEAT.call.lines.find((l) => typeof l !== 'string' && l.if === 'cold') as { say: string }).say;
  const re = new RegExp('^' + cold.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[a-zA-Z]+\}/g, '.*') + '$');
  const seen: string[] = [];
  for (let i = 0; i < 90 && w.story.talking && !w.story.choosing; i++) { seen.push(w.story.text); w.story.advance(); }
  check(seen.some((t) => re.test(t)), "Mara echoes the opening (Razz was cold about Corwin)");
}
talk(w, 'TELK');
check(w.story.id === 'deacon_meet', 'the call leads to the trip to Deacon');
goTo(w, 'TRADINGPOST ALPHA');
check(w.story.id === 'deacon_price', 'arriving at TradingPost Alpha moves on');
const c1 = w.local.credits;
talk(w, "WHAT'S IN IT");
check(w.local.credits === c1 + 300 + 1000 && w.story.flags.has('deacon_paid'), "Deacon's advance is paid (+300, and +1000 for the objective)");
check(w.story.id === 'tail', 'then the tail');
check(w.story.flags.has('hull:fighter'), "the hull Razz flies now is a story flag (Deacon's line reads it: test:storyfix)");
talk(w);
check(tagged(w, 'tail').length === 1, 'the tail is sent in once Deacon has finished');
check(w.story.timer > 0 && w.objectivePos()?.label === 'SHADOW (UNKNOWN)', 'its clock runs and the waypoint is on it');
w.story.timer = 0.05;
tick(w, 0.2);
check(w.story.id === 'deacon_burned' && w.story.flags.has('tail:fail'), 'the clock runs out: the tail got away, Deacon is burned');
check(tagged(w, 'tail').length === 0, 'the tail leaves');
check(!w.story.flashOk && w.story.flashText === 'THE SHADOW GOT AWAY', 'the HUD says OBJECTIVE FAILED: THE SHADOW GOT AWAY');

// ---- save and load (and an old save) --------------------------------------------------------------
const saved = JSON.parse(JSON.stringify(w.saveState())) as SaveData;
let w2 = new World(models, stacks);
w2.loadState(saved);
check(w2.story.id === 'deacon_burned' && w2.story.flags.has('tail:fail') && w2.story.flags.has('cold') && w2.story.log.length === w.story.log.length, 'a save keeps the beat, the flags and the record');
check(w2.local.ship.race === 6 && w2.local.ship.cls === 0, 'and the starter hull');
const old = { ...saved, story: undefined, beat: 5, complete: false } as SaveData;
w2 = new World(models, stacks);
w2.loadState(old);
check(w2.story.id === 'reyes', 'an old save at beat 5 resumes at Commander Reyes');
w2 = new World(models, stacks);
w2.loadState({ ...old, beat: 11, complete: true });
check(!w2.story.complete && w2.story.id === 'ghost_signal' && !!w2.story.interlude, 'an old finished save loads into the Chapter 6 interlude');

// ---- the back door, the race, the hauler, the money ---------------------------------------------
goTo(w, 'SUNBREAKER DEN');
check(w.story.id === 'broker', 'Sunbreaker Den: Mother Tallow');
const helios = w.local.standing[0];
talk(w, 'PUT IT');
check(w.local.standing[0] === helios - 10 && w.story.flags.has('tallow_debt'), "the back door costs Hegemony standing (-10)");
goTo(w, 'GLASSWAKE ARCHIVE');
check(w.story.id === 'archivist' && w.story.flags.has('glasswake:ok'), 'Glasswake leads to Research Station Helix');
goTo(w, 'RESEARCH STATION HELIX');
check(w.story.id === 'graxis_run', 'Dr. Locke has decoded it: the race to Graxis');
talk(w);
check(w.story.timer > 170, 'a three-minute clock');
w.story.timer = 0.05;
tick(w, 0.2);
check(w.story.id === 'cache_lost', 'too slow: the Combine reached Graxis first');
talk(w);
const hauler = tagged(w, 'hauler')[0];
check(!!hauler, 'the Combine hauler is sent in');
(w as unknown as Hidden).kill(hauler, w.local.ship);
tick(w);
check(w.story.id === 'wreck' && w.story.flags.has('cache_lost:ok'), 'the hauler destroyed: the core is back and the Hollow Queen is next');
talk(w);
w.loadSector(1, false);
const queen = w.wrecks.find((q) => q.label === 'WRECK OF THE HOLLOW QUEEN')!;
w.local.ship.x = queen.x + Math.cos(queen.heading) * (queen.rad + 100);
w.local.ship.y = queen.y - Math.sin(queen.heading) * (queen.rad + 100);
w.local.ship.vx = w.local.ship.vy = 0;
tick(w);
check(w.story.id === 'hive_call' && w.story.flags.has('wreck:ok'), 'the Hollow Queen leads to the hive detour');
w.loadSector(0, false);
talk(w, 'NOT NOW');
check(w.story.id === 'offer' && w.story.flags.has('hive:skipped'), 'the hive can wait: NOT NOW, and Halvarn calls');
check(w.story.text.length > 0, 'Halvarn speaks');
for (let i = 0; i < 120 && w.story.talking && !w.story.choosing; i++) w.story.advance();
check(w.story.choices.length === 3, 'three answers for Halvarn');
talk(w, 'NAME');
const c2 = w.local.credits;
check(w.story.id === 'offer_terms', 'NAME A NUMBER goes to his terms');
for (let i = 0; i < 20 && w.story.talking && !w.story.choosing; i++) w.story.advance();
w.chooseReply(w.story.choices.findIndex((c) => c.text === 'DEAL.'));
{
  // A save taken in the middle of the answer resumes it without paying its effects twice.
  const mid = JSON.parse(JSON.stringify(w.saveState())) as SaveData;
  const wr = new World(models, stacks);
  wr.loadState(mid);
  check(wr.story.id === 'offer_terms' && wr.story.flags.has('sold_out') && wr.story.replying && wr.story.said === 'DEAL.', 'a save taken mid-answer resumes the answer');
  const cm = wr.local.credits;
  talk(wr);
  check(wr.local.credits === cm + 2500 && wr.story.id === 'mara_cuts', 'and does not pay the same reply twice');
}
for (let i = 0; i < 20 && w.story.talking; i++) w.story.advance();
tick(w);
check(w.local.credits === c2 + 5000 + 2500 && w.story.id === 'mara_cuts', 'DEAL: five thousand (and +2500 for the objective), and Mara cuts ties');
goTo(w, 'HEX EXCHANGE');
check(w.story.id === 'double_cross', 'the double-cross at the Hex Exchange');
talk(w);
check(beatEnforcers(w) === 3, 'the enforcers come in three waves on NORMAL (fighter, fighter, frigate)');
check(w.story.id === 'last_call', 'survived: Dr. Locke calls');
talk(w, "I'LL STOP");
check(w.story.id === 'trench_run', 'the Seam on the Spindle first (test:trench flies it)');
talk(w);
w.story.onEvent('vent');
tick(w);
check(w.story.id === 'rally', 'the Bellows hit: Locke says who comes');
talk(w);
check(w.story.id === 'ashgrave', 'then the Ashgrave');
talk(w);
const boss = tagged(w, 'boss')[0];
check(!!boss, 'the Ashgrave is sent in');
(w as unknown as Hidden).capture(w.local, boss);
tick(w);
check(w.story.id === 'end_captain', 'boarded and captured: the captain ending');
talk(w);
check(!w.story.complete && w.story.id === 'ghost_signal', 'the captain route goes on to Chapter 6');
check(w.saveState().chapter === 'CH 6 THE LIVING', 'the save slot names Chapter 6');

// ---- the loyal route: shot down, Mara's run, the flagship destroyed ------------------------------
console.log('Loyal route from Halvarn\'s offer: shot down by the enforcers, then the escort, then the Ashgrave destroyed:');
w = new World(models, stacks);
w.loadState({ ...saved, story: { id: 'hunted', flags: ['warm', 'reyes_honest'], timer: -1, log: [], complete: false, ending: '' } });
talk(w);
check(tagged(w, 'enforcer').length === 1, 'the first enforcer is sent in');
(w as unknown as Hidden).kill(w.local.ship, null);
tick(w);
check(w.story.id === 'hunted' && w.story.waiting && tagged(w, 'enforcer').length === 0, 'shot down in a decisive fight: the beat stays open, the enforcers withdraw');
{
  // Giving up instead (a separate world): HAND OVER THE SHARD takes the shard_taken way.
  const g = new World(models, stacks);
  g.loadState({ ...saved, story: { id: 'hunted', flags: ['warm', 'reyes_honest'], timer: -1, log: [], complete: false, ending: '' } });
  talk(g, '', 'HAND OVER THE SHARD.');
  check(g.story.id === 'shard_taken' && g.story.flags.has('hunted:conceded') && g.story.log.includes("HANDED THE SHARD TO HALVARN'S ENFORCERS."), 'HAND OVER THE SHARD: the shard is taken, and Mara knows how');
}
w = new World(models, stacks);
w.loadState({ ...saved, story: { id: 'mara_run', flags: ['warm'], timer: -1, log: [], complete: false, ending: '' } });
talk(w);
const vip = tagged(w, 'vip')[0];
check(!!vip && vip.holding, "Mara's ship waits off Kestrel Haven for her escort");
check(w.objectivePos()?.label === vip.label, 'the waypoint is on her');
// Bring her to the door of Shipyard Delta with Razz alongside.
const dest = w.stations.find((q) => q.def.name === 'SHIPYARD DELTA')!;
vip.x = dest.x + dest.dockRange + 30; vip.y = dest.y; vip.holding = false;
w.local.ship.x = vip.x + 80; w.local.ship.y = vip.y;
tick(w, 4);
check(w.story.id === 'trench_run' && w.story.flags.has('mara_run:ok'), 'she made port: on to the Seam');
talk(w);
w.story.onEvent('vent');
tick(w);
check(w.story.id === 'rally', 'the ward is down: Locke says who comes');
talk(w);
check(w.story.id === 'ashgrave', 'then the Ashgrave');
talk(w);
const ash = tagged(w, 'boss')[0];
(w as unknown as Hidden).kill(ash, w.local.ship);
tick(w);
check(w.story.id === 'end_legacy', "the Ashgrave destroyed: Corwin's legacy");
talk(w);
check(!w.story.complete && w.story.id === 'ghost_signal', 'the legacy route goes on to Chapter 6');

// ---- the hive detour on LUMEN SHARD ---------------------------------------------------------------
console.log('The hive detour on LUMEN SHARD:');
{
  const LUMEN = surfaceIndexOf(2, 'LUMEN SHARD');
  const site = SURFACES.find((d) => d.planet === 'LUMEN SHARD')!.hive!;
  const hw = new World(models, stacks);
  hw.npcSpecials = false;
  const quiet = (): void => {
    const h = hw as any;
    h.raidTimer = h.distressTimer = h.trafficTimer = 1e9;
    hw.bugs.ambient = false;
    for (const q of hw.ships) if (!q.pilot && q.tag !== 'brood') q.alive = false;
    hw.bolts.length = 0;
    hw.bugs.swarms.length = 0;
  };
  const me = hw.host, p = me.ship;
  hw.story.resume({ id: 'hive_call', flags: ['warm', 'ship_shuttle'], timer: -1, log: [], complete: false, ending: '' });
  talk(hw, "I'LL GO DOWN");
  check(hw.story.id === 'hive_descent', "I'LL GO DOWN: clear the sky over the hive");
  talk(hw);
  tick(hw, 0.5);
  check(tagged(hw, 'brood').length === 0, 'no broodmother in Origin Reach');
  check(hw.objectivePos()?.label === 'GATE TO AZURE SPUR', `from Origin Reach the waypoint is the gate (${hw.objectivePos()?.label})`);
  hw.loadSector(2, false);
  tick(hw, 0.5);
  check(tagged(hw, 'brood').length === 0, 'none in orbit either');
  check(hw.objectivePos()?.label === 'LUMEN SHARD' && hw.distanceTo('LUMEN SHARD', 'planet') < Infinity, 'in the Azure Spur it points at LUMEN SHARD');
  hw.loadSector(LUMEN, false);
  quiet();
  tick(hw, 0.3);
  const brood = tagged(hw, 'brood')[0];
  check(!!brood, 'down on the surface: the broodmother rises over the hive');
  check(hw.objectivePos()?.label === brood?.label, 'and the waypoint is on her');
  (hw as unknown as Hidden).kill(brood, p);
  tick(hw, 0.2);
  check(hw.story.id === 'hive_cave' && hw.story.flags.has('hive_descent:ok'), 'she is down: into the cave');
  talk(hw);
  check(hw.objectivePos()?.label === 'THE HIVE', 'the waypoint is the cave mouth');
  const land = (): any => {
    quiet();
    for (let i = 0; i < 30 && !me.hivePrompt; i++) { p.x = site.x + 120; p.y = site.y; p.vx = p.vy = 0; hw.update(1 / 60); }
    hw.beginHive(me);
    for (let i = 0; i < 300 && !me.boarding; i++) hw.update(1 / 60);
    return me.boarding;
  };
  const b1 = land();
  check(!!b1 && b1.setup.hive.item === "CORWIN'S RECORDER", "in the hive: Corwin's recorder is in its heart");
  b1.result.died = true;
  b1.done = true;
  hw.endBoarding(me);
  for (let i = 0; i < 300; i++) hw.update(1 / 60);
  check(hw.story.id === 'hive_cave' && !hw.story.flags.has('hive_cave:fail'), 'dragged out of the hive: a retry, the beat still open');
  check(hw.sectorIndex === 2 && p.alive, 'Razz wakes in orbit over the Shard');
  hw.loadSector(LUMEN, false);
  const b2 = land();
  check(!!b2 && !!b2.item, 'back down: the recorder is still there');
  b2.item.taken = true;
  b2.result.item = true;
  b2.done = true;
  hw.endBoarding(me);
  tick(hw, 0.2);
  check(hw.story.id === 'hive_found' && hw.story.flags.has('hive_cave:ok') && hw.story.flags.has('recorder'), 'out with the recorder: Locke plays it');
  check(hw.story.log.some((l) => l.includes('RECORDER')), 'the journal records it');
  talk(hw, 'WHO IS');
  check(hw.story.id === 'hive_mara' && hw.story.flags.has('hive:proof'), 'the kill order is proof; Mara hears his voice');
  talk(hw);
  check(hw.story.id === 'offer', 'then Halvarn calls');
  // (After the chapter 4-5 interlude, stepped over by tick(): hear him out.)
  for (let i = 0; i < 60 && hw.story.talking && !hw.story.choosing; i++) { hw.story.chars = 999; hw.story.advance(); }
  check(hw.story.choosing && hw.story.choices.some((c) => c.text === 'YOU KILLED HIM.'), "his offer, with Razz holding the proof");
  // A save made now loads with the recorder out of the hive for good.
  const hr = new World(models, stacks);
  hr.loadState(JSON.parse(JSON.stringify(hw.saveState())) as SaveData);
  check(hr.relicTaken('LUMEN SHARD') && hr.story.flags.has('hive:proof'), 'a save keeps the proof, and the hive stays empty');
}

if (failures) { console.error(`${failures} check(s) failed.`); process.exit(1); }
console.log('OK: the story runs in the world.');
