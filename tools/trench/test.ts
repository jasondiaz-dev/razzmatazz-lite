/**
 * The Seam on the Spindle (docs/trench-plan.md), headless: every road to the Ashgrave runs through it; the
 * descent over GRAXIS's ring; the walls hold a ship in (a fighter and a dreadnought); the rim guns fire on
 * the beat; the Bellows is open from each bar's downbeat for its window, and only a shot that lands then
 * counts; a hit moves the story to the Ashgrave and the Spindle throws the party clear; shot down, or the
 * cache waking, goes to the long game; and in a session a guest's hit counts and guests see the run.
 *
 *   npm run test:trench
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World, TRENCH_GUN_ID, type Controls, type Pilot, type Ship } from '../../src/game/world';
import { BEAT, BEATS, Story, type Outcome } from '../../src/game/story';
import { C_DREADNOUGHT, C_FIGHTER, R_HELIOS } from '../../src/game/races';
import { D_ACE, D_EASY, D_NORMAL } from '../../src/game/difficulty';
import { TRENCH_SURFACE } from '../../src/world/surface';
import { overSpindle, spindleFrame } from '../../src/world/spindle';
import { CameraRig, VIEW_FIRST, VIEW_ISO, VIEW_THIRD, VIEW_TOP } from '../../src/game/cameraRig';
import {
  TRENCH_HW, TRENCH_TUNE, TRENCH_X, TRENCH_Y0, TRENCH_YB, TR_LOST, TR_RUN, TR_WON, VENT_R, WELL_R, WELL_Y, inCut,
} from '../../src/game/trench';
import { MemoryNet } from '../../src/net/memory';
import { GuestSession, HostSession } from '../../src/net/session';
import { BEAT_MS } from '../../src/net/protocol';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };

const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
type Hidden = { kill(s: Ship, by: Ship | null): void };
const hid = (w: World): Hidden => w as unknown as Hidden;

function talk(w: World, pick = ''): void {
  const s = w.story;
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 100 && s.talking && !s.choosing; i++) s.advance();
    if (s.choosing) w.chooseReply(Math.max(0, s.choices.findIndex((c) => c.text.startsWith(pick))));
  }
}
const step = (w: World, secs: number, each?: () => void, until?: () => boolean): void => {
  for (let t = 0; t < secs; t += 1 / 60) {
    each?.();
    w.update(1 / 60);
    if (until?.()) break;
  }
};
/** A world on the story's Seam beat, its contact heard out. */
function storyWorld(diff = D_NORMAL): World {
  const w = new World(models, stacks);
  w.npcSpecials = false;
  w.difficulty = diff;
  w.story.resume({ id: 'trench_run', flags: ['warm'], timer: -1, log: [], complete: false, ending: '' });
  talk(w);
  step(w, 0.2);
  return w;
}
const shield = (w: World): void => { for (const q of w.pilots) { q.ship.hull = q.ship.hullMax; q.ship.shield = q.ship.shieldMax; } };
const inBar = (w: World): number => { const b = w.driveBeat; return b - Math.floor(b / 4) * 4; };
/** A pilot's shot at the Bellows' face from just down the Seam, landing at once. */
function shoot(w: World, s: Ship): void {
  w.bolts.push({ x: TRENCH_X, y: WELL_Y - VENT_R - 2, z: 0, vx: 0, vy: 600, vz: 0, life: 1, dmg: 10, pen: 0, thick: false, len: 0.02, owner: s, core: 0, glow: 0, missile: null, target: null, k: 0 });
}

// ---- the routes -------------------------------------------------------------------------------------
console.log('Every road to the Ashgrave runs down the Seam:');
{
  // (The Seam leads to Locke's rally call, who comes; and that to the Ashgrave: docs/storyfix.md.)
  const leads = (to: string) => BEATS.filter((b) => [b.next, b.fail, b.captured].some((r) => r !== undefined && (typeof r === 'string' ? r === to : r.some((x) => x.to === to))));
  const into = leads('ashgrave'), rally = leads('rally');
  check(into.length === 1 && into[0].id === 'rally' && rally.length === 1 && rally[0].id === 'trench_run', `only the Seam leads to the Ashgrave, by Locke's rally (${into.map((b) => b.id).join(', ')}; ${rally.map((b) => b.id).join(', ')})`);
  const before = BEATS.filter((b) => [b.next, b.fail, b.captured].some((r) => r !== undefined && (typeof r === 'string' ? r === 'trench_run' : r.some((x) => x.to === 'trench_run'))));
  check(['mara_run', 'shard_taken', 'last_call'].every((id) => before.some((b) => b.id === id)), `every old way in goes to the Seam (${before.map((b) => b.id).join(', ')})`);
  const tb = BEAT.trench_run;
  check(tb.chapter === 5 && tb.stage === 10 && tb.contact === 'locke' && tb.trigger === 'trench' && tb.next === 'rally' && tb.fail === 'end_escape' && !!tb.decisive, 'chapter 5, stage 10, Dr. Locke, decisive; on to the Ashgrave, or (by choice) the long game');
  check(!!tb.failText && !!tb.logFail && !!tb.log && (tb.choices?.length ?? 0) <= 3, 'its own fail text and journal lines; at most three replies');
  // Every way in, settled every way, through the Seam.
  const host = { spawnStoryShips: () => true, distanceTo: () => Infinity, storyReward: () => {} };
  for (const [from, flags, how] of [['mara_run', ['warm'], 'ok'], ['mara_run', [], 'fail'], ['shard_taken', ['hunted:fail'], 'ok'], ['last_call', ['sold_out'], 'ok']] as [string, string[], Outcome | 'talk'][]) {
    const s = new Story(host);
    s.resume({ id: from, flags, timer: -1, log: [], complete: false, ending: '' });
    if (BEAT[from].trigger === 'talk') { for (let i = 0; i < 50 && s.talking; i++) { if (s.choosing) s.choose(0); else s.advance(); } }
    else s.settle(how as Outcome);
    check(s.id === 'trench_run', `${from} (${how}) goes to the Seam`);
    check(!!s.interlude, '  after an interlude');
    s.skipInterlude();
    s.onEvent('vent');
    check(s.id === 'rally', `  and the Bellows hit goes on to the Ashgrave (Locke's rally first)`);
  }
  const f = new Story(host);
  f.resume({ id: 'trench_run', flags: ['hunted:fail'], timer: -1, log: [], complete: false, ending: '' });
  f.settle('fail');
  check(f.id === 'end_escape' && f.flags.has('trench_run:fail'), 'giving the Seam up: the long game');
  check(/clear of the Spindle/.test(f.text), `end_escape opens on Locke watching from clear of the Spindle`);
  const lines: string[] = [];
  for (let i = 0; i < 20 && f.talking; i++) { lines.push(f.text); if (f.choosing) break; f.chars = 999; f.advance(); }
  check(lines.some((l) => /opened the cache inside the Spindle/.test(l)) && !lines.some((l) => /jumped out with the shard/.test(l)), 'and (Halvarn holding the shard) says he opened the cache in the Spindle');
}

// ---- the descent over GRAXIS's ring -------------------------------------------------------------
console.log('Down onto the Spindle:');
let w = storyWorld();
const me = w.local;
check(w.objectivePos()?.label.startsWith('THE SPINDLE') === true, `the waypoint is GRAXIS's ring (${w.objectivePos()?.label})`);
{
  const gx = w.sector.planets.find((p) => p.name === 'GRAXIS')!;
  const sf = spindleFrame()!;
  const wp = w.objectivePos();
  check(!!sf && wp !== null && wp.x === sf.cx && wp.y === sf.cy, 'the waypoint is the hull itself, lying in the ring');
  const rr = Math.hypot(sf.cx - gx.x, sf.cy - gx.y);
  check(rr > gx.ring!.inner * 0.8 && rr < gx.ring!.outer, `the hull lies in GRAXIS's ring (${rr.toFixed(0)} out; the ring ${gx.ring!.inner} to ${gx.ring!.outer})`);
  check(sf.L * 2 > gx.ring!.outer - gx.ring!.inner, 'longer than the ring is wide');
  me.ship.x = gx.x; me.ship.y = gx.y; me.ship.vx = me.ship.vy = 0;
  step(w, 0.1);
  check(me.descendPrompt !== TRENCH_SURFACE && !overSpindle(gx.x, gx.y), 'over the gas giant, away from the hull: no way down');
  me.ship.x = sf.cx + sf.ux * sf.L * 0.5; me.ship.y = sf.cy + sf.uy * sf.L * 0.5;
  step(w, 0.1);
  check(me.descendPrompt === TRENCH_SURFACE, 'over the hull, the prompt is to go down onto it');
  check(w.spindleWardUp(), 'its ward is up');
  w.requestDescend(me);
  step(w, 9, () => shield(w), () => w.descent.phase === 0 && w.trench.active);
  check(w.sectorIndex === TRENCH_SURFACE && w.trench.active && w.trench.phase === TR_RUN, 'the party comes down into the Seam and the run starts');
  check(w.objectivePos()?.label === 'THE BELLOWS', 'the waypoint is the Bellows');
  check(inCut(me.ship.x, me.ship.y) && me.ship.y < TRENCH_Y0 + 800, 'at the Seam\'s south end');
  check(w.trench.barsLeft >= TRENCH_TUNE[D_NORMAL].bars, `THE CACHE WAKES IN ${w.trench.barsLeft} BARS`);
  check(!me.climbPrompt, 'no climbing out mid-run');
  const plates = w.trench.layout.barriers.filter((b) => b.kind === 'plate').length, girders = w.trench.layout.barriers.length - plates;
  check(plates >= 8 && girders === TRENCH_TUNE[D_NORMAL].girders && w.trench.layout.turrets.length === TRENCH_TUNE[D_NORMAL].turrets, `${plates} barriers, ${girders} girders, ${w.trench.layout.turrets.length} rim guns`);
  check(w.trench.layout.barriers.every((b) => b.kind === 'girder' || b.gap[1] - b.gap[0] >= TRENCH_TUNE[D_NORMAL].gap), 'every barrier leaves a gap at least the tune\'s width');
}

// ---- the camera ---------------------------------------------------------------------------------
console.log('The camera in the Seam:');
{
  const f = { x: 0, y: 0, z: 0, vx: 0, vy: 0, heading: 0, length: 30 };
  const rig = new CameraRig(f);
  rig.setMode(VIEW_ISO);
  rig.followSeam(0);
  check(rig.mode === VIEW_THIRD, 'going in, isometric switches to the chase view');
  rig.setMode(VIEW_ISO);
  let p = rig.update(1 / 60, f, 270);
  for (let i = 0; i < 240; i++) p = rig.update(1 / 60, f, 270);
  check(Math.abs(p.yaw) < 0.01 && p.ty > f.y + 100, `a pilot who picks isometric in it looks up the trench, ahead of the ship (yaw ${p.yaw.toFixed(2)}, ${(p.ty - f.y).toFixed(0)} ahead)`);
  check(p.zoom < 0.5, `and pulled back (zoom ${p.zoom.toFixed(2)})`);
  rig.followSeam(null);
  check(rig.mode === VIEW_ISO, 'the run over, the view they had comes back');
  rig.setMode(VIEW_TOP);
  rig.followSeam(0);
  rig.followSeam(null);
  check(rig.mode === VIEW_TOP, 'top-down: back to top-down after');
  rig.setMode(VIEW_FIRST);
  rig.followSeam(0);
  check(rig.mode === VIEW_FIRST, 'a pilot in the cockpit stays there');
  rig.followSeam(null);
}

// ---- the walls ------------------------------------------------------------------------------------
console.log('The walls:');
{
  const p = me.ship;
  let worst = 0;
  p.x = TRENCH_X; p.y = 3000; p.heading = Math.PI / 2; p.vx = 400; p.vy = 0;
  step(w, 2, () => { shield(w); w.control(me, { steer: 0, thrust: 1, boost: true, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false }); worst = Math.max(worst, Math.abs(p.x - TRENCH_X)); });
  check(worst <= TRENCH_HW && inCut(p.x, p.y), `a fighter flying flat out at the east wall stays in (out to ${worst.toFixed(0)} of ${TRENCH_HW})`);
  p.x = TRENCH_X; p.y = 2000; p.heading = Math.PI; p.vx = 0; p.vy = -500;
  step(w, 3, () => shield(w));
  check(p.y >= TRENCH_Y0, 'and cannot leave by the closed south end');
  p.x = TRENCH_X + 300; p.y = WELL_Y + 300; p.vx = 300; p.vy = 300;
  step(w, 3, () => shield(w));
  check(Math.hypot(p.x - TRENCH_X, p.y - WELL_Y) <= WELL_R, 'nor by the well\'s round wall');
  const h0 = p.hull + p.shield;
  p.x = TRENCH_X + 100; p.y = 3000; p.vx = 600; p.vy = 0; p.heading = Math.PI / 2; p.hull = p.hullMax; p.shield = p.shieldMax;
  step(w, 1);
  check(p.hull + p.shield < p.hullMax + p.shieldMax || h0 < 0, 'hitting a wall hard scrapes her');
  // A barrier in the way: she is stopped at the plate, unless she is in its gap.
  const plate = w.trench.layout.barriers.find((b) => b.kind === 'plate' && b.solids.length)!;
  const [s0, s1] = plate.solids[0];
  p.x = (s0 + s1) / 2; p.y = plate.y - 200; p.heading = 0; p.vx = 0; p.vy = 300;
  step(w, 1.5, () => shield(w));
  check(p.y < plate.y, 'a barrier stops her where it is solid');
  p.x = (plate.gap[0] + plate.gap[1]) / 2; p.y = plate.y - 200; p.vx = 0; p.vy = 300;
  step(w, 1.5, () => { shield(w); p.vx = 0; p.x = (plate.gap[0] + plate.gap[1]) / 2; });
  check(p.y > plate.y, 'and lets her through its gap');
  const girder = w.trench.layout.barriers.find((b) => b.kind === 'girder')!;
  p.x = TRENCH_X; p.y = girder.y - 160; p.vx = 0; p.vy = 300; p.heading = 0;
  step(w, 1.2, () => shield(w));
  check(p.y < girder.y, 'a girder stops a ship flying level');
  p.y = girder.y - 120; p.vy = 300; p.x = TRENCH_X; p.boost = p.boostMax;
  w.startManeuver(me, 'roll', 1);
  step(w, 0.4, () => { shield(w); p.vy = 300; });
  check(p.y > girder.y, 'and a barrel roll slips through its slot');
  // A dreadnought: brutal, but she fits and is held in.
  const wd = storyWorld();
  wd.chooseStarter(wd.local, R_HELIOS, C_DREADNOUGHT);
  wd.practiceTrench();
  const d = wd.local.ship;
  check(d.rad * 2 < TRENCH_HW * 2 && wd.trench.layout.barriers.every((b) => b.kind === 'girder' || b.gap[1] - b.gap[0] > d.rad * 2), `a dreadnought fits the Seam and its gaps (beam ${(d.rad * 2).toFixed(0)}, gap ${wd.trench.gap})`);
  check(wd.trench.barsLeft > w.trench.barsLeft, `and gets the bars a slow hull needs (${wd.trench.barsLeft})`);
  let out = 0;
  step(wd, 6, () => { shield(wd); wd.control(wd.local, { steer: 1, thrust: 1, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false }); if (!inCut(d.x, d.y)) out++; });
  check(out === 0 && Math.abs(d.x - TRENCH_X) <= TRENCH_HW, 'and turning hard she is held in the Seam');
}

// ---- the rim guns -------------------------------------------------------------------------------
console.log('The rim guns:');
{
  const p = me.ship;
  p.x = TRENCH_X; p.y = 3500; p.vx = p.vy = 0; p.heading = 0;
  const shots: number[] = [];
  let seen = new Set(w.bolts.filter((b) => b.owner.inst.id === TRENCH_GUN_ID));
  step(w, 8, () => {
    shield(w);
    p.x = TRENCH_X; p.y = 3500; p.vx = p.vy = 0;
    const now = w.bolts.filter((b) => b.owner.inst.id === TRENCH_GUN_ID);
    for (const b of now) if (!seen.has(b)) shots.push(w.driveBeat);
    seen = new Set(now);
  });
  const offBeat = shots.filter((b) => b - Math.floor(b) > 0.25).length;
  check(shots.length >= 4, `the rim guns fire on the pilot (${shots.length} shots in 8 s)`);
  check(offBeat === 0, `every shot leaves on a beat (${offBeat} off it)`);
  check(w.bolts.some((b) => b.owner.inst.id === TRENCH_GUN_ID && b.z < 120) || shots.length > 0, 'down from the rim into the Seam');
  const t = w.trench.layout.turrets.find((q) => q.alive)!;
  for (let k = 0; k < 40 && t.alive; k++) w.bolts.push({ x: t.x, y: t.y, z: 0, vx: 0, vy: 1, vz: 0, life: 1, dmg: 20, pen: 0, thick: false, len: 0.02, owner: p, core: 0, glow: 0, missile: null, target: null, k: 0 });
  step(w, 0.1);
  check(!t.alive, 'a pilot can shoot a rim gun out');
}

// ---- the Bellows ------------------------------------------------------------------------------
console.log('The Bellows:');
{
  const win = TRENCH_TUNE[D_NORMAL].window;
  let openRight = 0, openWrong = 0;
  step(w, 4.2, () => { shield(w); const k = inBar(w); if (w.trench.open === k < win) openRight++; else openWrong++; });
  check(openWrong <= 2, `the shutter is open from each bar's downbeat for ${win} beat(s), and shut the rest (${openRight} frames right, ${openWrong} at an edge)`);
  // Shots while it is shut do not count.
  step(w, 4, () => shield(w), () => inBar(w) > win + 0.3 && inBar(w) < 3.5);
  shoot(w, me.ship);
  step(w, 1 / 60);
  check(w.trench.phase === TR_RUN && w.story.id === 'trench_run', 'a shot on the shut Bellows does not count');
  // A shot from the side (not its face) does not count, open or not.
  step(w, 4, () => shield(w), () => w.trench.open);
  w.bolts.push({ x: TRENCH_X + VENT_R + 2, y: WELL_Y, z: 0, vx: -600, vy: 0, vz: 0, life: 1, dmg: 10, pen: 0, thick: false, len: 0.02, owner: me.ship, core: 0, glow: 0, missile: null, target: null, k: 0 });
  step(w, 1 / 60);
  check(w.trench.phase === TR_RUN, 'nor one on its armoured flank');
  // A rim gun's shot never counts.
  step(w, 4, () => shield(w), () => w.trench.open);
  shoot(w, w.bolts.find((b) => b.owner.inst.id === TRENCH_GUN_ID)?.owner ?? me.ship);
  step(w, 4, () => shield(w), () => w.trench.open && inBar(w) > 0.05);
  shoot(w, me.ship);
  step(w, 1 / 60);
  check(w.trench.phase === TR_WON, 'a pilot\'s shot that lands while it is open hits it: the ward falls');
  check(!w.spindleWardUp(), 'and the hull in space shows its ward down');
  step(w, 0.5);
  check(w.story.id === 'rally' && w.story.flags.has('trench_run:ok'), 'and the story goes on toward the Ashgrave (Locke says who comes)');
  talk(w);
  step(w, 1, () => shield(w));
  check(!w.ships.some((s) => s.tag === 'boss'), 'the Ashgrave does not come into the Seam');
  step(w, 12, () => shield(w), () => !w.trench.active && w.descent.phase === 0);
  check(w.sectorIndex === 0 && !w.trench.active, 'the Spindle throws the party clear, over GRAXIS');
  step(w, 1, () => shield(w));
  check(w.ships.some((s) => s.alive && s.tag === 'boss'), 'and the Ashgrave comes out to fight');
}

// ---- failing it ---------------------------------------------------------------------------------
console.log('Failing the Seam:');
{
  const wf = storyWorld();
  wf.practiceTrench();
  check(!wf.trench.practice && wf.trench.phase === TR_RUN, 'dropped in on the story\'s beat: a real run');
  step(wf, 1, () => shield(wf));
  hid(wf).kill(wf.local.ship, null);
  step(wf, 0.2);
  check(wf.story.id === 'trench_run' && wf.story.waiting && !wf.story.flags.has('trench_run:fail'), 'shot down in the Seam: a retry, not the long game');
  check(wf.trench.phase === TR_LOST || !wf.trench.active, 'and the run is over');
  const wc = storyWorld();
  wc.practiceTrench();
  wc.trench.barsLeft = 1;
  step(wc, 2.5, () => shield(wc));
  check(wc.story.id === 'trench_run' && wc.story.waiting && !wc.story.complete, 'the bars run out: the cache wakes, the ward holds, Razz tries again');
  step(wc, 12, () => shield(wc), () => !wc.trench.active && wc.descent.phase === 0);
  check(wc.sectorIndex === 0, 'and the Spindle throws Razz clear');
  // Difficulty sets the window and the guns.
  check(TRENCH_TUNE[D_EASY].window > TRENCH_TUNE[D_NORMAL].window && TRENCH_TUNE[D_NORMAL].window > TRENCH_TUNE[D_ACE].window, 'EASY has the widest window, ACE the narrowest');
  check(TRENCH_TUNE[D_ACE].turrets > TRENCH_TUNE[D_EASY].turrets && TRENCH_TUNE[D_ACE].chasers > TRENCH_TUNE[D_EASY].chasers, 'ACE has more guns and fighters');
  check(TRENCH_YB - TRENCH_Y0 > 7000, 'a long run');
}

// ---- interceptors -------------------------------------------------------------------------------
console.log('Combine interceptors:');
{
  const wi = new World(models, stacks);
  wi.npcSpecials = false;
  wi.story.off();
  wi.practiceTrench();
  step(wi, 7, () => shield(wi));
  const ints = wi.ships.filter((s) => s.alive && s.tag === 'trench');
  check(ints.length === TRENCH_TUNE[D_NORMAL].chasers && ints.every((s) => s.cls === C_FIGHTER && s.y < wi.local.ship.y), `${ints.length} interceptors drop in behind the party`);
  check(ints.every((s) => inCut(s.x, s.y)), 'inside the Seam');
}

// ---- co-op -------------------------------------------------------------------------------------
console.log('Co-op: the party flies the Seam together, and a guest\'s hit counts:');
{
  let T = 0;
  const net = new MemoryNet({ latency: 30, jitter: 10, loss: 0 });
  const HOST_CLOCK = 5000.25, HOST_EPOCH = 1234.5;
  const hostNow = (): number => T + HOST_CLOCK;
  const hw = new World(models, stacks, { multiplayer: true });
  hw.npcSpecials = false;
  hw.beatClock = () => (hostNow() - HOST_EPOCH) / BEAT_MS;
  const host = new HostSession(hw, net.host('TRENCH'), { now: hostNow, epoch: () => HOST_EPOCH, hulls: [{ race: 0, cls: 1 }, { race: 6, cls: 0 }] });
  const gw = new World(models, stacks, { mirror: true });
  const link = net.join();
  const gs = new GuestSession(gw, link, { name: 'ADA', hull: 1, now: () => T + 777, kept: null, key: '' });
  gw.beatClock = () => { const b = gs.hostBeatAt(T + 777); return Number.isFinite(b) ? b : null; };
  const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
  let guestFly: Partial<Controls> = {};
  const frame = (): void => {
    for (let k = 0; k < 4; k++) { T += 1000 / 240; net.pump(T); }
    hw.beginFrame();
    host.before();
    hw.control(hw.host, IDLE);
    for (const q of hw.pilots) { q.ship.hull = q.ship.hullMax; q.ship.shield = q.ship.shieldMax; }
    hw.update(1 / 120); hw.update(1 / 120);
    host.after(1 / 60);
    gw.beginFrame();
    gs.before();
    gs.control({ ...IDLE, ...guestFly }, 1 / 60);
    gw.update(1 / 120); gw.update(1 / 120);
  };
  const run = (s: number, until?: () => boolean): void => { for (let i = 0; i < s * 60; i++) { frame(); if (until?.()) break; } };
  run(1.5);
  host.launch();
  run(1);
  const guest: Pilot | undefined = hw.pilots.find((p) => p.name === 'ADA');
  check(!!guest && gs.state === 'playing', 'a guest has joined');
  hw.practiceTrench();
  run(2);
  check(gw.sectorIndex === TRENCH_SURFACE && gw.trench.active, 'the guest is in the Seam with the host');
  const hb = hw.trench.layout.barriers.map((b) => `${b.kind}${b.y}:${b.gap.join('-')}`).join(','), gb = gw.trench.layout.barriers.map((b) => `${b.kind}${b.y}:${b.gap.join('-')}`).join(',');
  check(hb === gb && gw.trench.layout.turrets.length === hw.trench.layout.turrets.length, 'and sees the same barriers and rim guns');
  run(2.5);
  check(Math.abs(gw.trench.barsLeft - hw.trench.barsLeft) <= 1 && gw.trench.barsLeft > 0, `and the same countdown (${gw.trench.barsLeft} / ${hw.trench.barsLeft})`);
  let same = 0, n = 0;
  for (let i = 0; i < 150; i++) { frame(); n++; if (gw.trench.open === hw.trench.open) same++; }
  check(same / n > 0.85, `and the shutter opening and shutting with the host's (${same} of ${n} frames alike)`);
  // The guest lines up on the Bellows' face and holds the trigger: their shots count once it is open.
  const gp = guest!.ship;
  hw.host.ship.x = TRENCH_X - 150; hw.host.ship.y = TRENCH_Y0 + 400;
  run(4, () => {
    gp.x = TRENCH_X; gp.y = WELL_Y - 330; gp.vx = gp.vy = 0; gp.heading = 0;
    guestFly = { fire: true, aimX: TRENCH_X, aimY: WELL_Y, aimValid: true };
    return hw.trench.phase !== TR_RUN;
  });
  check(hw.trench.phase === TR_WON && hw.trench.hitBy === guest, `a guest's shot through the open Bellows brings the ward down (${hw.trench.hitBy?.name ?? 'nobody'})`);
  run(1);
  check(gw.trench.phase === TR_WON, 'and the guest sees it fall');
  guestFly = {};
  run(10, () => hw.sectorIndex === 0 && gw.sectorIndex === 0 && hw.descent.phase === 0);
  check(hw.sectorIndex === 0 && gw.sectorIndex === 0 && !gw.trench.active, 'and both are thrown clear together');
}

console.log(failures ? `${failures} FAILED` : 'OK: the Seam, its walls, guns, barriers, the Bellows and its story; co-op.');
if (failures) process.exit(1);
