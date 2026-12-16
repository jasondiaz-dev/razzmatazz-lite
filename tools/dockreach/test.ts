/**
 * Docking by hull size: a station's dock range is measured from the ship's keel (the line from her stern to her bow),
 * not from her middle, so a dreadnought with her bow over a station is offered the dock as a shuttle is.
 *   - every hull class, warped in from the gate to each station in ORIGIN REACH (the nav list's entry), at rest where
 *     the drive drops her out and eased ahead, is offered the dock by the time her bow is over the station's middle,
 *     and Enter docks her;
 *   - a dreadnought lying alongside a station is offered it once her keel is in range, and not before;
 *   - every hull class, warped in to each of those stations and left alone, comes to rest there offered the dock (the
 *     drive lets her out no faster than her own drag sheds over WARP_GLIDE: a heavy hull no longer coasts on past it),
 *     and the light hulls still come out at the drive's 260; at rest she has arrived for a story beat that asks her to
 *     fly there (and docked there, wherever her berth, she is there);
 *   - a dreadnought warped to the jump gate (or to a story objective there) from every 15 degrees round it comes to
 *     rest short of it, never knocked back off its posts;
 *   - escorting a freighter in a battlecruiser, carrier or dreadnought, the convoy jump to its port: the freighter makes
 *     port past her (a merchant making port slips under a big hull lying over the docking ring), and with a dreadnought
 *     lying broadside across the ring just out of dock range, the freighter coming from her far side gets in past her;
 *   - (co-op: the host takes a guest's dock request from as far out: tools/mp/net.ts, "Docking points".)
 *
 *   npm run test:dockreach
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World, type Pilot, type Ship, type Station } from '../../src/game/world';
import { C_BATTLECRUISER, C_CARRIER, C_DREADNOUGHT, CLASSES, R_HELIOS } from '../../src/game/races';
import type { Mission } from '../../src/game/economy';
import { landPrompt } from '../../src/ui/landPrompt';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));
{
  let s = 4242;
  Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };
/* eslint-disable @typescript-eslint/no-explicit-any */

const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
const DT = 1 / 60;

/** No traffic, raids, distress calls or ambient bugs: these runs are about reaching the dock, not a fight. */
function quiet(w: World): void {
  const h = w as any;
  h.raidTimer = h.distressTimer = h.trafficTimer = 1e9;
  w.bugs.ambient = false;
  for (const q of w.ships) if (!q.pilot) q.alive = false;
}
function tick(w: World, sec: number, until?: () => boolean, each?: () => void): number {
  let t = 0;
  for (let i = 0; i < Math.round(sec * 60); i++) {
    for (const q of w.pilots) if (q.ship.alive) { q.ship.hull = q.ship.hullMax; q.ship.shield = q.ship.shieldMax; }
    each?.();
    w.update(DT);
    t += DT;
    if (until?.()) break;
  }
  return t;
}
/** A fresh world in ORIGIN REACH, Razz free in space in a Helios hull of class `cls`, the story out of the way. */
function world(cls: number): World {
  const w = new World(models, stacks);
  w.npcSpecials = false;
  w.story.off();
  w.story.complete = true;
  if (w.sectorIndex !== 0) w.loadSector(0, false);
  if (w.host.docked || w.host.berthed) w.undock(w.host);
  w.update(DT);
  quiet(w);
  if (w.host.ship.cls !== cls) w.chooseStarter(w.host, R_HELIOS, cls);
  w.host.fuel = w.host.fuelMax;
  w.host.warpCool = 0;
  return w;
}
const put = (s: Ship, x: number, y: number, heading: number): void => {
  s.x = x; s.y = y; s.heading = heading; s.vx = s.vy = 0; s.angVel = 0;
};
/** How far the bow is short of the station's middle, along her heading (negative: past it). */
const bowShort = (p: Ship, st: Station): number => (st.x - p.x) * Math.sin(p.heading) + (st.y - p.y) * Math.cos(p.heading) - p.half;
/** The stations a pilot may dock at in space (lawful, in good standing, not barred). */
const dockable = (w: World, me: Pilot): Station[] =>
  w.stations.filter((st) => st.lawful && !st.planet && me.standing[st.def.race] > -50 && !(w as any).dockBarred(st));

// ---- 1. warped in and eased ahead: the prompt is up by the time the bow is over the station ---------------------
console.log('Warped in from the gate (the nav list\'s entry), at rest where she drops out, eased ahead, then Enter:');
const w0 = world(0), names = dockable(w0, w0.host).map((st) => st.def.name);
for (let cls = 0; cls < CLASSES.length; cls++) {
  const bad: string[] = [];
  let shortest = Infinity;
  for (const name of names) {
    const w = world(cls), me = w.host, p = me.ship;
    const st = w.stations.find((q) => q.def.name === name)!;
    const g = w.gate;
    put(p, g.x + g.nx * 1600, g.y + g.ny * 1600, Math.atan2(g.nx, g.ny));
    w.update(DT);
    const t = w.warpTargets(me).find((q) => q.kind === 'station' && q.label === name);
    if (!t) { bad.push(`${name}: not on the nav list`); continue; }
    w.startWarp(me, t);
    if (me.warp.phase === 0) { bad.push(`${name}: no warp (${w.warpBlock(me, t)})`); continue; }
    // Where the drive drops her out, facing the station. (She comes out at speed and coasts on: a big hull far past it.
    // A pilot brakes; here she is brought to rest at that point.)
    let arr: { x: number; y: number; h: number } | null = null;
    tick(w, 90, () => {
      if (me.warp.phase === 4 && !arr) arr = { x: p.x, y: p.y, h: p.heading };
      return me.warp.phase === 0;
    }, () => quiet(w));
    if (!arr) { bad.push(`${name}: never dropped out of warp`); continue; }
    const a = arr as { x: number; y: number; h: number };
    put(p, a.x, a.y, a.h);
    // Ahead at an easy crawl, straight on, until the prompt is up or the bow is past.
    let at = NaN;
    tick(w, 60, () => {
      if (me.dockPrompt === st) { at = bowShort(p, st); return true; }
      return bowShort(p, st) < -10;
    }, () => { quiet(w); me.steerCmd.steer = 0; me.steerCmd.thrust = p.speed > 30 ? 0 : 0.5; });
    me.steerCmd.thrust = 0;
    if (Number.isNaN(at)) { bad.push(`${name}: no prompt (bow ${bowShort(p, st).toFixed(0)} short of the middle, dock range ${st.dockRange.toFixed(0)})`); continue; }
    shortest = Math.min(shortest, at);
    w.beginDock(me, st);
    tick(w, 60, () => me.docked === st, () => quiet(w));
    if (me.docked !== st) bad.push(`${name}: offered the dock, but Enter did not dock her (${me.messages.slice(-1).map((m) => m.text).join('')})`);
    // (Docked there, she is there for a story beat that asks her to fly to it: wherever her berth is.)
    else if (w.distanceTo(name, 'station') !== 0) bad.push(`${name}: docked, but ${w.distanceTo(name, 'station').toFixed(0)} from it for the story`);
  }
  check(bad.length === 0, `${CLASSES[cls].name} (${(world(cls).host.ship.half * 2).toFixed(0)} long): offered the dock at all ${names.length} stations with her bow short of the middle, and docks${bad.length ? `: ${bad.join('; ')}` : ` (prompt at least ${shortest.toFixed(0)} out)`}`);
}

// ---- 2. alongside: her keel in range, not her middle -------------------------------------------------------------
console.log('\nA dreadnought alongside OUTPOST KORREX:');
{
  const w = world(C_DREADNOUGHT), me = w.host, p = me.ship;
  const st = w.stations.find((q) => q.def.name === 'OUTPOST KORREX')!;
  const r = st.dockRange;
  const offered = (x: number, y: number, heading: number): boolean => { put(p, x, y, heading); tick(w, 0.2, undefined, () => { quiet(w); put(p, x, y, heading); }); return me.dockPrompt === st; };
  // Lying north-south, her keel a little inside the dock range to the east of the middle: offered, and not just outside.
  check(offered(st.x + r - 30, st.y, 0), `broadside, keel ${(r - 30).toFixed(0)} from the middle: offered`);
  check(!offered(st.x + r + 30, st.y, 0), `broadside, keel ${(r + 30).toFixed(0)} from the middle: not offered`);
  // Her stern over the station, her middle most of her half-length ahead of it: offered.
  check(offered(st.x, st.y + p.half - 20, 0), `stern over the station (her middle ${(p.half - 20).toFixed(0)} away): offered`);
  // In line, her bow ${(r + 30).toFixed(0)} short: not offered (her length does not reach past her bow).
  check(!offered(st.x, st.y - p.half - r - 30, 0), `in line, bow ${(r + 30).toFixed(0)} short of the middle: not offered`);
  check(offered(st.x, st.y - p.half - r + 30, 0), `in line, bow ${(r - 30).toFixed(0)} short of the middle: offered`);
}

// ---- 3. warped in and left alone: the drive brings her to rest at the station ------------------------------------
console.log('\nWarped in from the gate and left alone (no thrust, no steering):');
/** Warp `me` to nav-list target `t` and leave her be: her speed coming out, and once at rest (or after a minute) where she lies. */
function coastIn(w: World, me: Pilot, label: string, kind: string): { exit: number; rest: boolean; jumped: boolean; back: number } | string {
  const p = me.ship, sector = w.sectorIndex;
  const t = w.warpTargets(me).find((q) => q.kind === kind && q.label === label);
  if (!t) return `${label}: not on the nav list`;
  w.startWarp(me, t);
  if (me.warp.phase === 0) return `${label}: no warp (${w.warpBlock(me, t)})`;
  let exit = NaN;
  const hands = (): void => { quiet(w); me.steerCmd.steer = 0; me.steerCmd.thrust = 0; };
  tick(w, 90, () => {
    if (me.warp.phase === 4 && Number.isNaN(exit)) exit = p.speed;
    return me.warp.phase === 0;
  }, hands);
  if (Number.isNaN(exit)) return `${label}: never dropped out of warp`;
  // (back: the most she was ever going astern, along her heading: knocked back off something in her way.)
  let back = 0;
  tick(w, 60, () => {
    back = Math.max(back, -(p.vx * Math.sin(p.heading) + p.vy * Math.cos(p.heading)));
    return p.speed < 3 || w.sectorIndex !== sector || w.jump.phase !== 0;
  }, hands);
  return { exit, rest: p.speed < 3, jumped: w.sectorIndex !== sector || w.jump.phase !== 0, back };
}
/** The hulls whose own drag already sheds the drive's 260 well inside the station's dock range: they come out as fast as ever. */
const LIGHT = new Set(['fighter', 'shuttle', 'transport', 'frigate']);
for (let cls = 0; cls < CLASSES.length; cls++) {
  const bad: string[] = [];
  let slowest = Infinity, fastest = 0, past = -Infinity;
  for (const name of names) {
    const w = world(cls), me = w.host, p = me.ship;
    const st = w.stations.find((q) => q.def.name === name)!;
    const g = w.gate;
    put(p, g.x + g.nx * 1600, g.y + g.ny * 1600, Math.atan2(g.nx, g.ny));
    w.update(DT);
    const r = coastIn(w, me, name, 'station');
    if (typeof r === 'string') { bad.push(r); continue; }
    slowest = Math.min(slowest, r.exit);
    fastest = Math.max(fastest, r.exit);
    past = Math.max(past, -bowShort(p, st));
    if (!r.rest) bad.push(`${name}: still under way after a minute (${p.speed.toFixed(0)})`);
    // At rest, the station is in her dock range and she is offered it: she did not sail on past.
    else if (me.dockPrompt !== st) bad.push(`${name}: at rest ${w.keelDist(p, st.x, st.y).toFixed(0)} from the station by her keel (dock range ${st.dockRange.toFixed(0)}), bow ${(-bowShort(p, st)).toFixed(0)} past its middle, not offered the dock`);
    // A story beat that asks her to fly there counts her arrived inside 160 of the ring (story.ts, trigger 'station').
    else if (w.distanceTo(name, 'station') >= 160) bad.push(`${name}: at rest, but ${w.distanceTo(name, 'station').toFixed(0)} from the ring for the story (arrived inside 160)`);
    if (LIGHT.has(CLASSES[cls].key) && r.exit < 250) bad.push(`${name}: a light hull, came out at ${r.exit.toFixed(0)}, not the drive's 260`);
  }
  check(bad.length === 0, `${CLASSES[cls].name}: came out at ${slowest.toFixed(0)}${fastest - slowest > 1 ? `-${fastest.toFixed(0)}` : ''}, and at each of the ${names.length} stations came to rest offered the dock and arrived for the story${Number.isFinite(past) ? ` (bow at most ${past.toFixed(0)} past a station's middle)` : ''}${bad.length ? `: ${bad.join('; ')}` : ''}`);
}

// ---- 4. the gate: a heavy hull stops short of it, clear of its posts, from every side ------------------------------
// (Its posts stand either side of the opening: a broad hull coming at it edge-on, 90 degrees off its axis, is the one
// they could catch.)
console.log('\nA dreadnought warped to the jump gate from every 15 degrees round it, and left alone:');
// (By the nav list's JUMP GATE, and by a story objective at the gate: a beat played in another sector points there.)
for (const entry of ['JUMP GATE', 'OBJECTIVE: GATE TO THE NEXT SECTOR']) {
  const bad: string[] = [];
  let nearest = Infinity;
  for (let deg = -180; deg < 180; deg += 15) {
    const w = world(C_DREADNOUGHT), me = w.host, p = me.ship, g = w.gate;
    if (entry !== 'JUMP GATE') (w as any).objectivePos = () => ({ label: 'GATE TO THE NEXT SECTOR', x: g.x, y: g.y });
    const a = (deg * Math.PI) / 180, dx = g.nx * Math.cos(a) - g.ny * Math.sin(a), dy = g.nx * Math.sin(a) + g.ny * Math.cos(a);
    put(p, g.x + dx * 3200, g.y + dy * 3200, Math.atan2(-dx, -dy));
    w.update(DT);
    const r = coastIn(w, me, entry, entry === 'JUMP GATE' ? 'gate' : 'objective');
    if (typeof r === 'string') { bad.push(`${deg} deg: ${r}`); continue; }
    // (Her bow along her heading, short of the gate's middle: positive.)
    const short = (g.x - p.x) * Math.sin(p.heading) + (g.y - p.y) * Math.cos(p.heading) - p.half;
    nearest = Math.min(nearest, short);
    if (r.jumped) bad.push(`${deg} deg: drifted into the gate and jumped`);
    else if (r.back > 1) bad.push(`${deg} deg: knocked back at ${r.back.toFixed(1)} (into a post)`);
    else if (!r.rest || short <= 0) bad.push(`${deg} deg: ${r.rest ? 'at rest' : 'still under way'}, bow ${short.toFixed(0)} short of the gate's middle`);
  }
  check(bad.length === 0, `by ${entry}: came to rest short of the gate from all 24 bearings, never knocked back (bow at least ${nearest.toFixed(0)} short)${bad.length ? `: ${bad.join('; ')}` : ''}`);
}

// ---- 5. a convoy jump: the freighter she brought makes port past her ----------------------------------------------
console.log('\nEscorting a freighter in a heavy hull, the convoy jump to her port, then left alone:');
for (const cls of [C_BATTLECRUISER, C_CARRIER, C_DREADNOUGHT]) {
  const bad: string[] = [];
  let slowest = 0;
  // (From one station to another: each of ORIGIN REACH's ports is someone's destination.)
  const routes = [[1, 0], [0, 1], [3, 2], [1, 2], [2, 3], [2, 4], [4, 5], [5, 6], [6, 7], [7, 0]];
  for (const [ai, bi] of routes) {
    const w = world(cls), me = w.host, p = me.ship;
    const ports = w.stations.filter((q) => q.lawful && !q.planet);
    const a = ports[ai], b = ports[bi];
    if (!a || !b) { bad.push(`route ${ai}-${bi}: no such ports`); continue; }
    const m: Mission = { kind: 'escort', title: 'ESCORT', sector: w.sectorIndex, giver: w.stations.indexOf(a), target: w.stations.indexOf(b), good: 0, qty: 0, count: 0, progress: 0, reward: 500, standing: 2, done: false, failed: false };
    a.missions.push(m);
    w.acceptMission(me, a, a.missions.length - 1);
    const f = w.ships.find((q) => q.alive && q.escortOf === m);
    if (!f) { bad.push(`${a.def.name} to ${b.def.name}: no freighter`); continue; }
    f.ambushes = 9; // (no ambush on the way: this is about the arrival)
    put(p, f.x - 400 - p.half, f.y, Math.atan2(b.x - f.x, b.y - f.y));
    const calm = (): void => {
      const h = w as any;
      h.raidTimer = h.distressTimer = h.trafficTimer = 1e9;
      w.bugs.ambient = false;
      for (const q of w.ships) if (!q.pilot && q !== f) q.alive = false;
      for (const q of [p, f]) if (q.alive) { q.hull = q.hullMax; q.shield = q.shieldMax; }
      me.steerCmd.steer = 0; me.steerCmd.thrust = 0;
    };
    w.update(DT);
    const t = w.warpTargets(me).find((q) => q.label === `CONVOY TO ${b.def.name}`);
    if (!t) { bad.push(`${a.def.name} to ${b.def.name}: no convoy jump on the nav list`); continue; }
    w.startWarp(me, t);
    if (me.warp.phase === 0) { bad.push(`${a.def.name} to ${b.def.name}: no warp (${w.warpBlock(me, t)})`); continue; }
    tick(w, 90, () => me.warp.phase === 4, calm);
    const took = tick(w, 60, () => m.done || m.failed, calm);
    if (!m.done) bad.push(`${a.def.name} to ${b.def.name}: ${m.failed ? 'failed' : `not in port after a minute (freighter ${f.alive ? Math.hypot(f.x - b.x, f.y - b.y).toFixed(0) : 'gone'} from it, dock range ${b.dockRange.toFixed(0)})`}`);
    else slowest = Math.max(slowest, took);
  }
  check(bad.length === 0, `${CLASSES[cls].name}: on all ${routes.length} routes the freighter made port${bad.length ? `: ${bad.join('; ')}` : ` (within ${slowest.toFixed(0)} s of the drop)`}`);
}

// ---- 6. lying across the ring: the freighter she is escorting gets in past her ------------------------------------
// (An escorted freighter makes for the docking ring itself: a free trader might put in at one of the outer pads instead.)
console.log('\nA dreadnought lying broadside across KESTREL HAVEN\'s docking ring, her keel just outside its dock range:');
{
  const bad: string[] = [];
  let made = 0, tried = 0;
  // (Coming in from out on the far side of her, where she lies between the freighter and the station.)
  for (const deg of [45, 90, 135]) for (const keel of [0, 20, 60]) {
    const w = world(C_DREADNOUGHT), me = w.host, p = me.ship;
    const ports = w.stations.filter((q) => q.lawful && !q.planet);
    const st = ports.find((q) => q.def.name === 'KESTREL HAVEN')!, from = ports.find((q) => q !== st)!;
    const m: Mission = { kind: 'escort', title: 'ESCORT', sector: w.sectorIndex, giver: w.stations.indexOf(from), target: w.stations.indexOf(st), good: 0, qty: 0, count: 0, progress: 0, reward: 500, standing: 2, done: false, failed: false };
    from.missions.push(m);
    w.acceptMission(me, from, from.missions.length - 1);
    const f = w.ships.find((q) => q.alive && q.escortOf === m);
    if (!f) { bad.push(`${deg} deg: no freighter`); continue; }
    f.ambushes = 9;
    const at = { x: st.x + st.dockRange + keel, y: st.y };
    const b = (deg * Math.PI) / 180, R = 1100;
    put(f, st.x + Math.sin(b) * R, st.y + Math.cos(b) * R, b + Math.PI);
    tried++;
    let nearest = Infinity;
    const t = tick(w, 60, () => m.done || m.failed, () => {
      const h = w as any;
      h.raidTimer = h.distressTimer = h.trafficTimer = 1e9;
      w.bugs.ambient = false;
      for (const q of w.ships) if (!q.pilot && q !== f) q.alive = false;
      put(p, at.x, at.y, 0);
      me.steerCmd.steer = 0; me.steerCmd.thrust = 0;
      if (f.alive) nearest = Math.min(nearest, Math.hypot(f.x - st.x, f.y - st.y));
    });
    if (m.done) made++;
    else bad.push(`keel ${(st.dockRange + keel).toFixed(0)} out, freighter from ${deg} deg: ${m.failed ? 'failed' : `not in after ${t.toFixed(0)} s`} (nearest ${nearest.toFixed(0)}, dock range ${st.dockRange.toFixed(0)}${f.holding || f.lagging ? ', waiting for her escort' : ''})`);
  }
  check(bad.length === 0, `${made} of ${tried} escorted freighters from her far side made port past her${bad.length ? `: ${bad.join('; ')}` : ''}`);
}

// ---- 7. no dock prompt, and why: refused for her standing, or too fast --------------------------------------------
console.log('\nA dreadnought in dock range of OUTPOST KORREX: HELIOS hostile, then welcome but fast, then slow:');
{
  const w = world(C_DREADNOUGHT), me = w.host, p = me.ship;
  const st = w.stations.find((q) => q.def.name === 'OUTPOST KORREX')!;
  // (Bow at the station's middle: well inside its dock range by the keel.)
  const sit = (speed: number): string => {
    put(p, st.x, st.y - p.half, 0);
    p.vy = speed;
    w.update(DT);
    const lp = landPrompt(me, me);
    return lp ? `${lp.line}${lp.hint ? ' (hint)' : ''}${lp.button ? ` [${lp.button}]` : ''}` : 'nothing';
  };
  me.standing[R_HELIOS] = -100;
  const hostile = sit(0);
  check(!me.dockPrompt && hostile === 'OUTPOST KORREX: DOCKING REFUSED - HELIOS HOSTILE (hint)', `hostile, at rest: no prompt, and the HUD says why (${hostile})`);
  me.standing[R_HELIOS] = 0;
  const fast = sit(150);
  check(!me.dockPrompt && fast === 'SLOW DOWN TO DOCK (hint)', `welcome, coming in at 150: no prompt, and the HUD says to slow (${fast})`);
  // (Pulling away, just undocked say, or flying on past its middle: nothing to nag about.)
  const away = sit(-150);
  check(away === 'nothing', `welcome, pulling away at 150: nothing said (${away})`);
  const slow = sit(0);
  check(me.dockPrompt === st && slow === 'ENTER - DOCK AT OUTPOST KORREX [DOCK]', `welcome, at rest: the dock prompt (${slow})`);
  // (Out of range, hostile: nothing to say.)
  me.standing[R_HELIOS] = -100;
  put(p, st.x, st.y - p.half - st.dockRange - 400, 0);
  w.update(DT);
  check(!me.dockRefused && !landPrompt(me, me), 'hostile, out of range: no refusal shown');
  // Waiting in a full port's queue when HELIOS turns hostile: dropped from it, not docked (the HUD says she is refused).
  me.standing[R_HELIOS] = 0;
  put(p, st.x, st.y - p.half, 0);
  const pick = (w as any).pickPoint;
  (w as any).pickPoint = () => -1;
  w.update(DT);
  w.beginDock(me, st);
  const held = me.dockHold === st;
  me.standing[R_HELIOS] = -100;
  tick(w, 2, undefined, () => put(p, st.x, st.y - p.half, 0));
  (w as any).pickPoint = pick;
  tick(w, 2, undefined, () => put(p, st.x, st.y - p.half, 0));
  check(held && !me.dockHold && !me.docked && me.dockSeq.phase === 0, `hostile while in the queue: dropped from it and not docked (held ${held}, hold ${me.dockHold?.def.name ?? 'none'}, docking ${me.dockSeq.phase})`);
  // A port planet she lands on from orbit (as a guest does: only the host takes the party down) says LAND, as its prompt does.
  me.standing[R_HELIOS] = 0;
  (w as any).descendsTo = () => false;
  const port = w.stations.find((q) => q.planet);
  if (port) {
    me.standing[port.def.race] = 0;
    put(p, port.x, port.y - p.half - port.dockRange * 0.5, 0);
    p.vy = 150;
    w.update(DT);
    const lp = landPrompt(me, me);
    check(lp?.line === 'SLOW DOWN TO LAND', `coming in to ${port.def.name} from orbit at 150: ${lp?.line ?? 'nothing'}`);
  } else console.log('  (no port planet here is landed on from orbit: LAND wording not checked)');
}

if (failures) { console.error(`\n${failures} FAILED`); process.exit(1); }
console.log('\ndockreach OK');
