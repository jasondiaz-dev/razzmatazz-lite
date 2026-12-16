/**
 * Docking by hull size: a station's dock range is measured from the ship's keel (the line from her stern to her bow),
 * not from her middle, so a dreadnought with her bow over a station is offered the dock as a shuttle is.
 *   - every hull class, warped in from the gate to each station in ORIGIN REACH (the nav list's entry), at rest where
 *     the drive drops her out and eased ahead, is offered the dock by the time her bow is over the station's middle,
 *     and Enter docks her;
 *   - a dreadnought lying alongside a station is offered it once her keel is in range, and not before;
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
import { C_DREADNOUGHT, CLASSES, R_HELIOS } from '../../src/game/races';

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

if (failures) { console.error(`\n${failures} FAILED`); process.exit(1); }
console.log('\ndockreach OK');
