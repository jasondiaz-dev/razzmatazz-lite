/**
 * The weapons keep time with the music, headless: on a made-up audio clock that moves in 10 ms blocks
 * (as the browser's does on Windows) under frames that wobble, every kind of shot is asked for at its
 * grid line's own audio time, and that time is still to come when it is asked for (a sound asked for
 * after its moment plays late). Then the notes the shots play against the chords (MUSICAL WEAPONS).
 *
 *   npm run test:musical
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { setWorldBeat, worldBeat } from '../../src/render/worldBeat';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { C_DESTROYER, C_FIGHTER, C_TRANSPORT } from '../../src/game/races';
import { Boarding } from '../../src/game/boarding';
import { World, seatOf, type Controls, type Pilot, type Ship } from '../../src/game/world';
import { BPM, chordOf, lookAhead } from '../../src/audio/music';
import { notePlan, sound, type SfxName, type SfxOpts } from '../../src/audio/sound';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };

const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
type Hidden = {
  raidTimer: number;
  distressTimer: number;
  spawnPirates(n: number, x: number, y: number, prey: Ship | null, classes?: number[]): Ship[];
  doorBeat(): number | null | undefined;
};
const hid = (w: World): Hidden => w as unknown as Hidden;

// ---- the clocks ---------------------------------------------------------------------------------------
const SPB = 60 / BPM, T0 = 0.12, BLOCK = 0.01;
/** On a line of `per` beats (0.5: every half beat; 2: every other beat; 1: the beat). */
const onLine = (t: number, per: number): boolean => { const k = (t - T0) / SPB / per; return Math.abs(k - Math.round(k)) < 1e-9; };

let frameT = 0, frameAhead = 1 / 60, seed = 1;
const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** The audio clock as the page reads it: the start of the block being played. */
const audioNow = (): number => Math.floor(frameT / BLOCK) * BLOCK;
/** The window the world reads: as main.ts does now, or (for the audit) as it did, one frame and no slack. */
let ahead = (fa: number): number => lookAhead(fa);

interface Heard { name: SfxName; at: number | undefined; asked: number; o: SfxOpts }
const heard: Heard[] = [];
sound.tap = (name, o) => heard.push({ name, at: o.at, asked: audioNow(), o });

function makeWorld(multiplayer = false): World {
  const w = new World(models, stacks, multiplayer ? { multiplayer: true } : undefined);
  hid(w).raidTimer = hid(w).distressTimer = 1e9;
  for (const s of w.ships) if (s.role >= 3 && !s.pilot) s.alive = false;
  w.beatClock = () => (audioNow() + ahead(frameAhead) - T0) / SPB;
  w.beatTime = (b: number) => T0 + b * SPB;
  return w;
}
const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
/** Frames as a browser gives them: 60 a second, a few milliseconds either way, and now and then one dropped. */
function run(w: World, n: number, fly: (p: Pilot) => Partial<Controls> | null, each?: () => void, steps = 1): void {
  for (let i = 0; i < n; i++) {
    const dt = rnd() < 0.04 ? 2 / 60 : 1 / 60 + (rnd() - 0.5) * 0.006;
    frameT += dt;
    frameAhead = Math.min(0.04, frameAhead * 0.9 + dt * 0.1);
    w.beginFrame();
    for (const p of w.pilots) if (!p.auto) w.control(p, { ...IDLE, ...(fly(p) ?? {}) });
    each?.();
    for (let j = 0; j < steps; j++) w.update(dt / steps);
  }
}
function put(s: Ship, x: number, y: number): void { s.x = x; s.y = y; s.heading = 0; s.vx = s.vy = 0; s.angVel = 0; }
function openSpace(w: World): [number, number] {
  for (let y = 1500; y < 15000; y += 500)
    for (let x = 1500; x < 15000; x += 500) {
      if (w.sector.nebulaAt(x, y) > 20 || Math.hypot(x - w.gate.x, y - w.gate.y) < 3000) continue;
      if (w.stations.some((s) => Math.hypot(x - s.x, y - s.y) < 3000) || w.rocks.some((r) => Math.hypot(x - r.x, y - r.y) < 900)) continue;
      return [x, y];
    }
  throw new Error('no open space');
}
const give = (w: World, p: Pilot, cls: number): void => { const c = p.credits; p.credits = 1e8; w.buyShip(p, p.ship.race, cls); p.credits = c; };
const near = (h: Heard, s: Ship, r: number): boolean => h.o.x !== undefined && Math.hypot(h.o.x - s.x, h.o.y! - s.y) < r;
const ms = (s: number): string => (s * 1000).toFixed(1);

/** Report a set of heard shots: how many are off their grid, and how many were asked for after their moment. */
function judge(what: string, hs: Heard[], grid: (t: number) => boolean, min = 3): void {
  const off = hs.filter((h) => h.at === undefined || !grid(h.at));
  const late = hs.filter((h) => h.at !== undefined && h.at < h.asked);
  check(hs.length >= min, `${what}: ${hs.length} heard`);
  check(off.length === 0, `${what}: every one at its line's own time (${off.length} off${off.length ? `, e.g. at ${off[0].at}` : ''})`);
  check(late.length === 0, `${what}: none asked for after its time (${late.length} late${late.length ? `, by up to ${ms(Math.max(...late.map((h) => h.asked - h.at!)))} ms` : ''})`);
}
const GUN = new Set<SfxName>(['laser', 'cannon', 'missile']);
/**
 * Steady: the shots' distinct times (two guns on one line are one) keep one spacing, `per` beats, all the
 * way through. (Guns that followed the song's hi-hats sped up and slowed down as the hat pattern changed.)
 */
function steady(what: string, hs: Heard[], per: number): void {
  const ts = [...new Set(hs.filter((h) => h.at !== undefined).map((h) => Math.round(h.at! * 1e6)))].sort((x, y) => x - y);
  const gaps = ts.slice(1).map((t, i) => (t - ts[i]) / 1e6 / SPB);
  const odd = gaps.filter((g) => Math.abs(g - per) > 1e-3);
  check(gaps.length >= 1 && odd.length === 0, `${what}: a steady ${per} beat apart (${odd.length} of ${gaps.length} gaps off${odd.length ? `, e.g. ${odd[0].toFixed(3)} beats` : ''})`);
}

// ---- a light hull: the nose guns on the eighths, the rack on the beat, steady; the boost on the beat ---------
console.log('A light hull, at the helm:');
const w = makeWorld();
const a = w.host;
const [ox, oy] = openSpace(w);
give(w, a, C_FIGHTER);
put(a.ship, ox, oy);
const [mark] = hid(w).spawnPirates(1, ox, oy + 300, null, [0]);
const keep = (): void => { put(mark, a.ship.x, a.ship.y + 300); mark.hull = mark.hullMax; mark.shield = mark.shieldMax; a.ship.hull = a.ship.hullMax; a.ship.shield = a.ship.shieldMax; a.ship.x = ox; a.ship.y = oy; };
w.selectAt(a, mark.x, mark.y);
run(w, 200, () => null, keep);
heard.length = 0;
run(w, 400, () => ({ fire: true, missile: true }), keep);
const mine = heard.filter((h) => GUN.has(h.name) && near(h, a.ship, 40));
judge('its guns', mine.filter((h) => h.name !== 'missile'), (t) => onLine(t, 0.5), 20);
steady('its guns, held', mine.filter((h) => h.name !== 'missile'), 0.5);
judge('its missiles', mine.filter((h) => h.name === 'missile'), (t) => onLine(t, 1), 2);
steady('its missiles, held', mine.filter((h) => h.name === 'missile'), 4);
heard.length = 0;
for (let k = 0; k < 6; k++) { run(w, 70, () => ({ thrust: 1, boost: true }), keep); run(w, 90, () => null, keep); }
// (A fresh press lights on the next sixteenth; held, the boost loops and lights again on the beat.)
judge('the boost, pressed', heard.filter((h) => h.name === 'boost'), (t) => onLine(t, 0.25), 3);
heard.length = 0;
run(w, 600, () => ({ thrust: 1, boost: true }), keep);
judge('the boost, held: each relight', heard.filter((h) => h.name === 'boost').slice(1), (t) => onLine(t, 1), 1);

// ---- NPC fire: on the sixteenths ----------------------------------------------------------------------------
console.log('NPC fire:');
heard.length = 0;
const raiders = hid(w).spawnPirates(3, ox + 250, oy + 250, a.ship, [0]);
run(w, 400, () => null, () => { a.ship.hull = a.ship.hullMax; a.ship.shield = a.ship.shieldMax; a.ship.x = ox; a.ship.y = oy; for (const r of raiders) r.hull = r.hullMax; });
judge('raiders\' guns', heard.filter((h) => GUN.has(h.name) && !near(h, a.ship, 40)), (t) => onLine(t, 0.25), 3);

// ---- auto turrets: on the sixteenths, like every other gun ----------------------------------------------------
console.log('Auto turrets:');
{
  const aw = makeWorld();
  const ap = aw.host;
  const [ax, ay] = openSpace(aw);
  give(aw, ap, C_TRANSPORT);
  put(ap.ship, ax, ay);
  ap.ship.setUpgrades([0, 0, 0, 0, 3]);
  const [attacker] = hid(aw).spawnPirates(1, ax, ay - 250, ap.ship, [0]);
  const station = (): void => { put(ap.ship, ax, ay); put(attacker, ax, ay - 250); attacker.target = ap.ship; attacker.hull = attacker.hullMax; attacker.shield = attacker.shieldMax; ap.ship.hull = ap.ship.hullMax; ap.ship.shield = ap.ship.shieldMax; };
  run(aw, 120, () => null, station);
  heard.length = 0;
  run(aw, 900, () => null, station);
  judge('her auto turrets', heard.filter((h) => h.name === 'cannon' && near(h, ap.ship, ap.ship.rad + 30)), (t) => onLine(t, 0.25), 10);
}

// ---- a warship at the helm, and a friend at a battery: the beat lines ---------------------------------------
console.log('A warship: the helm and a gunner:');
const cw = makeWorld(true);
const cap = cw.host, ann = cw.addPilot({ name: 'ANN' });
const [cx, cy] = openSpace(cw);
give(cw, cap, C_DESTROYER);
put(cap.ship, cx, cy);
put(ann.ship, cx + cap.ship.rad + ann.ship.rad + 30, cy);
run(cw, 3, () => null);
cw.joinCrew(ann, cap.ship);
check(seatOf(ann) !== null, 'a friend takes a gunner\'s seat');
const [foe] = hid(cw).spawnPirates(1, cx, cy + 400, null, [0]);
const hold = (): void => { put(cap.ship, cx, cy); put(foe, cx, cy + 400); foe.hull = foe.hullMax; foe.shield = foe.shieldMax; cap.ship.hull = cap.ship.hullMax; cap.ship.shield = cap.ship.shieldMax; };
cw.selectAt(cap, foe.x, foe.y);
run(cw, 200, () => null, hold);
heard.length = 0;
const aimAt = { aimX: cx, aimY: cy + 400, aimValid: true };
run(cw, 400, (p) => (p === cap ? { fire: true, missile: true, ...aimAt } : p === ann ? { fire: true, ...aimAt } : null), hold);
const ship = heard.filter((h) => near(h, cap.ship, cap.ship.rad + 60));
const beams = ship.filter((h) => h.name === 'laser');
judge('her guns (lasers and cannons)', ship.filter((h) => h.name === 'laser' || h.name === 'cannon'), (t) => onLine(t, 0.5), 10);
check(beams.length === 0 || beams.every((h) => h.o.beam === true), 'her laser turrets\' pulses are marked as beams');
judge('her launchers', ship.filter((h) => h.name === 'missile'), (t) => onLine(t, 2), 1);

// The dodge starts immediately while its accent waits for the grid.
for (const kind of ['roll', 'flip', 'kick', 'jink'] as const) {
  const stunt = makeWorld();
  frameT += 0.037;
  stunt.beginFrame();
  heard.length = 0;
  const beat = stunt.beatClock!()!;
  const started = stunt.startManeuver(stunt.host, kind, 1);
  const m = stunt.host.maneuver;
  const cue = heard.find((h) => h.name === 'boost');
  check(started && m?.t === 0, `${kind} starts without waiting for the music`);
  check(!!m && m.accent >= 0 && m.accent < m.dur && cue?.at !== undefined &&
    Math.abs(cue.at - (T0 + beat * SPB + m.accent)) < 1e-9 &&
    onLine(cue.at, 0.25) && cue.at >= cue.asked, `${kind} light and sound share a sixteenth-note accent`);
}

console.log('World lights:');
setWorldBeat(8);
check(worldBeat.kick === 1 && worldBeat.bar === 1 && worldBeat.offbeat === 0, 'the downbeat lights share the kick');
setWorldBeat(8.5);
check(worldBeat.kick === 0 && worldBeat.bar === 0 && worldBeat.offbeat === 1, 'ore glints on the offbeat');
setWorldBeat(9.125);
const guestPhase = { ...worldBeat };
setWorldBeat(29.125);
check(worldBeat.eighth === guestPhase.eighth && worldBeat.sixteenth === guestPhase.sixteenth &&
  worldBeat.kick === guestPhase.kick, 'different bar counts share the same chase and pulse');
setWorldBeat(8, false);
check(!worldBeat.enabled && worldBeat.kick === 0 && worldBeat.bar === 0 && worldBeat.offbeat === 0, 'the video option leaves the lights steady');

console.log('Doors, docking, gates and locks:');
const EIGHTH = SPB / 2, FRAME = 2 / 60 + 1e-9;
{
  const world = makeWorld();
  const deck = new Boarding({
    race: world.host.ship.race, cls: C_DESTROYER, label: 'TEST DECK', seed: 13, down: [], damage: 0,
  }, { doorBeat: () => hid(world).doorBeat() });
  const inside = deck as unknown as {
    doors: { x: number; y: number; open: number; locked: boolean }[];
    updateDoors(dt: number): void;
  };
  const door = inside.doors[0];
  door.locked = false;
  deck.avatars[0].x = door.x;
  deck.avatars[0].y = door.y;
  run(world, 3, () => null);
  heard.length = 0;
  const start = frameT;
  for (let i = 0; i < 30 && door.open === 0; i++) {
    const prev = frameT;
    run(world, 1, () => null, () => inside.updateDoors(frameT - prev));
  }
  check(door.open > 0 && frameT - start <= EIGHTH + FRAME, 'an automatic door starts opening within one eighth');
  judge('the door cue', heard.filter((h) => h.name === 'bDoor'), (t) => onLine(t, 0.5), 1);
}
{
  const world = makeWorld();
  const p = world.host, station = world.stations[0];
  put(p.ship, station.x + station.dockRange, station.y);
  world.beginDock(p, station);
  heard.length = 0;
  let ready = NaN;
  for (let i = 0; i < 800 && !p.docked; i++) {
    run(world, 1, () => null);
    if (p.dockSeq.phase === 3 && Number.isNaN(ready)) ready = world.time + p.dockSeq.dur - p.dockSeq.t;
  }
  const wait = world.time - ready;
  check(p.docked === station && wait >= 0 && wait <= EIGHTH + FRAME, 'the docking clamp locks within one eighth of settling');
  judge('the clamp and welcome cue', heard.filter((h) => h.name === 'dockClamp'), (t) => onLine(t, 0.5), 1);
}
{
  const world = makeWorld(true);
  const p = world.host;
  put(p.ship, world.gate.x, world.gate.y);
  run(world, 2, () => null);
  heard.length = 0;
  world.startJump(p, world.gate.links[0]);
  const start = world.time;
  for (let i = 0; i < 330 && world.jump.phase === 1; i++) run(world, 1, () => null);
  const wait = world.time - start - 2.2;
  check(world.jump.phase === 2 && wait >= 0 && wait <= 4 * SPB + FRAME, 'the gate releases within one bar of charging');
  judge('the gate release', heard.filter((h) => h.name === 'gateJump'), (t) => onLine(t, 4), 1);
}
{
  const world = makeWorld();
  const p = world.host;
  const [x, y] = openSpace(world);
  give(world, p, C_FIGHTER);
  put(p.ship, x, y);
  const [target] = hid(world).spawnPirates(1, x, y + 300, null, [C_FIGHTER]);
  world.selectAt(p, target.x, target.y);
  heard.length = 0;
  const start = world.time;
  for (let i = 0; i < 240 && !p.lock; i++) {
    run(world, 1, () => null, () => { put(p.ship, x, y); put(target, x, y + 300); }, 2);
  }
  check(p.lock === target && Math.abs(world.time - start - 2.6) <= EIGHTH + FRAME, 'the lock completes within one eighth of its usual charge time');
  const ticks = heard.filter((h) => h.name === 'lockTick');
  judge('missile-lock ticks', ticks, (t) => onLine(t, 0.25), 3);
  check(new Set(ticks.map((h) => h.at)).size === ticks.length, 'two physics steps never double a tick');
  steady('missile-lock ticks', ticks, 0.25);
  judge('the completed lock', heard.filter((h) => h.name === 'lockOn'), (t) => onLine(t, 1), 1);
}

// ---- the audit: the same light-hull burst on the old window (one frame, no slack for the audio clock) --------
console.log('Audit: the old look-ahead window (one frame, no slack):');
ahead = (fa) => fa;
heard.length = 0;
run(w, 600, () => ({ fire: true }), keep);
const old = heard.filter((h) => GUN.has(h.name) && near(h, a.ship, 40) && h.at !== undefined);
const lateOld = old.filter((h) => h.at! < h.asked);
console.log(`  ${lateOld.length} of ${old.length} shots were asked for after their time, by up to ${lateOld.length ? ms(Math.max(...lateOld.map((h) => h.asked - h.at!))) : 0} ms (mean ${lateOld.length ? ms(lateOld.reduce((s, h) => s + h.asked - h.at!, 0) / lateOld.length) : 0} ms): they played that late`);
check(lateOld.length > 0, 'the old window let shots fall late on a block-stepped clock (what the slack fixes)');
ahead = (fa) => lookAhead(fa);

// ---- the notes ------------------------------------------------------------------------------------------
console.log('MUSICAL WEAPONS: the notes against the chords:');
const am = chordOf('combat', 0), bb = chordOf('combat', 2), e = chordOf('combat', 6);
check(am.root === 33 && bb.root === 34 && e.root === 28, 'the combat song\'s chords are read bar by bar (Am, Bb, E)');
const lz = notePlan('laser', { chord: am, step: 0 }, 20, 3, false);
check(lz.midi === am.tones[0] + 24 && lz.accent > 1.2, 'a laser on the downbeat sounds the root, accented');
const arp = [0, 1, 2, 3].map((n) => notePlan('laser', { chord: am, step: 2 }, 20, n, false).midi);
check(arp.every((m, i) => i === 0 || m > arp[i - 1]) && arp.every((m) => am.tones.includes(((m - am.tones[0]) % 12) + am.tones[0]) || am.tones.some((t) => (m - t) % 12 === 0)), `a held burst climbs the chord tones (${arp.join(' ')})`);
check(notePlan('laser', { chord: am, step: 4 }, 20, 0, false).accent > 1 && notePlan('laser', { chord: am, step: 6 }, 20, 0, false).accent === 1, 'the snare\'s beat is accented too, the rest not');
check(notePlan('cannon', { chord: e, step: 2 }, 300, 0, false).midi === 28 + 12, 'a cannon hits the root, low (E under the E chord)');
check(notePlan('missile', { chord: bb, step: 8 }, 300, 0, false).midi === 34 + 24, 'a missile starts on the root (and swells to the fifth)');
const bm = notePlan('laser', { chord: bb, step: 2 }, 300, 1, true);
check(bb.tones.some((t) => (bm.midi - t) % 12 === 0) && bm.gate > 0, 'a beam pulse rings a chord tone');
check(notePlan('explode', { chord: e, step: 5.4 }, 100, 0, false).midi % 12 === 28 % 12 && notePlan('shieldHit', { chord: e, step: 5.4 }, 20, 0, false).midi % 12 === 28 % 12, 'hits and explosions sit on the root');
check(Math.abs(notePlan('laser', { chord: e, step: 2 }, 20, 0, false).rate - 2 ** (-5 / 12)) < 1e-9, 'a laser take moves down with the bass to E (five semitones)');

if (failures) { console.error(`\n${failures} FAILED`); process.exit(1); }
console.log('\nMUSICAL: OK');
