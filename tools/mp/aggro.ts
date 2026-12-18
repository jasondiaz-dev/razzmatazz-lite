/**
 * How ships get angry: one stray shot is a warning, not a fight; three shots (or one huge one) are;
 * the anger ends after a time, or when the pilot is far off or gone; the weak run from the strong
 * (unarmed ships always); raiders do not charge a pilot they cannot beat.
 *
 *   npm run test:aggro
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { ROLE_MERCHANT, ROLE_PATROL, World, type Controls, type Pilot, type Ship } from '../../src/game/world';
import { SECTOR, SECTORS } from '../../src/world/sector';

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
  damage(s: Ship, dmg: number, x: number, y: number, z: number, attacker: Ship | null, pen?: number, gunner?: Pilot | null): void;
  placeShip(s: Ship, x: number, y: number, heading: number): Ship;
  spawnPirates(n: number, x: number, y: number, prey: Ship | null, classes?: number[]): Ship[];
  raidTimer: number; distressTimer: number; trafficTimer: number;
};
const hid = (w: World): Hidden => w as unknown as Hidden;

const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
function run(w: World, n: number, each?: () => void): void {
  for (let i = 0; i < n; i++) {
    for (const p of w.pilots) if (!p.auto) w.control(p, IDLE);
    each?.();
    w.update(1 / 60);
  }
}
function talk(w: World): void {
  const s = w.story;
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 100 && s.talking && !s.choosing; i++) s.advance();
    if (s.choosing) w.chooseReply(0);
  }
}
/**
 * A patch of open space for the scenes: away from nebulae, the gate, stations, rocks and
 * wrecks; of those, the one farthest in from the sector's edge (a ship fleeing the pilot needs room
 * to run: near the edge she has to turn back).
 */
function openSpace(w: World): [number, number] {
  let best: [number, number] | null = null, bestIn = -1;
  for (let y = 1500; y < 15000; y += 250)
    for (let x = 1500; x < 15000; x += 250) {
      const inward = Math.min(x, y, 16384 - x, 16384 - y);
      if (inward <= bestIn) continue;
      if (w.sector.nebulaAt(x, y) > 20) continue;
      if (Math.hypot(x - w.gate.x, y - w.gate.y) < 3000) continue;
      if (w.stations.some((s) => Math.hypot(x - s.x, y - s.y) < 3500)) continue;
      if (w.rocks.some((r) => Math.hypot(x - r.x, y - r.y) < 900)) continue;
      if (w.wrecks.some((r) => Math.hypot(x - r.x, y - r.y) < 2500)) continue;
      best = [x, y];
      bestIn = inward;
    }
  if (!best) throw new Error('no open space in this sector');
  return best;
}
function put(s: Ship, x: number, y: number, heading = 0): void {
  s.x = x; s.y = y; s.heading = heading; s.vx = s.vy = 0; s.angVel = 0;
}
const said = (p: Pilot, text: string): boolean => p.messages.some((m) => m.text.includes(text));
const C_FIGHTER = 0, C_TRANSPORT = 2, C_FRIGATE = 4, C_CRUISER = 6, C_DREADNOUGHT = 9;

const w = new World(models, stacks);
talk(w);
hid(w).raidTimer = 1e9;
hid(w).distressTimer = 1e9;
hid(w).trafficTimer = 1e9;
for (const s of w.ships) if (s.role >= 3 && !s.pilot) s.alive = false;
const me = w.host;
const [ox, oy] = openSpace(w);
const far = w.stations.reduce((a, b) => (Math.hypot(b.x - ox, b.y - oy) > Math.hypot(a.x - ox, a.y - oy) ? b : a));
/** One shot from the pilot, and a fifth of a second (hits closer together than 0.15 s are one shot: a flak shell's pellets). */
const hurt = (s: Ship, dmg = 3): void => { hid(w).damage(s, dmg, s.x, s.y, 0, me.ship); run(w, 12); };
/** A lawful ship of the given class and role, in open space, with her hull full. */
function lawful(cls: number, role: number, dx = 500): Ship {
  const s = w.makeShip(0, cls, role);
  hid(w).placeShip(s, ox + dx, oy, 0);
  s.home = far; s.dest = far;
  return s;
}
const keepWell = (): void => { me.ship.hull = me.ship.hullMax; me.ship.shield = me.ship.shieldMax; };
const retire = (...ss: Ship[]): void => { for (const s of ss) s.alive = false; run(w, 2); };

console.log('Grudge before aggro:');
put(me.ship, ox, oy);
let m = lawful(C_TRANSPORT, ROLE_MERCHANT);
const st0 = me.standing[m.race];
hurt(m);
check(m.provoked === 0 && !w.hostile(me.ship, m) && !w.hostile(m, me.ship), 'one accidental hit on a merchant does not provoke her');
check(said(me, 'WATCH YOUR FIRE'), 'she warns the pilot');
check(me.standing[m.race] < st0 && me.standing[m.race] > st0 - 0.5, 'and a small standing cost is taken');
hurt(m);
check(m.provoked === 0, 'two hits in a row are still a warning');
hurt(m);
check(m.provoked > 19 && m.provokedBy === me && w.hostile(me.ship, m) && said(me, 'RETURNS FIRE'), 'three quick hits provoke her: she returns fire');
retire(m);

m = lawful(C_TRANSPORT, ROLE_MERCHANT);
hurt(m);
run(w, 60 * 12);
check(m.grudge < 0.9, `the grudge drains when the pilot stops (${m.grudge.toFixed(2)})`);
hurt(m); hurt(m);
check(m.provoked === 0, 'so scattered hits do not add up to a fight');
retire(m);

m = lawful(C_TRANSPORT, ROLE_MERCHANT);
hurt(m, (m.hullMax + m.shieldMax) * 0.4);
check(m.provoked > 0, 'one hit worth 40% of her health is enough');
retire(m);

m = lawful(C_TRANSPORT, ROLE_MERCHANT);
for (let k = 0; k < 6; k++) hid(w).damage(m, 2, m.x, m.y, 0, me.ship);
check(m.provoked === 0 && m.grudge < 1.5, `one flak shell (six pellets at once) is one stray shot, not six (grudge ${m.grudge.toFixed(2)})`);
retire(m);

const patrol = lawful(C_FRIGATE, ROLE_PATROL, 700);
m = lawful(C_TRANSPORT, ROLE_MERCHANT, 400);
patrol.race = m.race;
hurt(m); hurt(m); hurt(m);
check(patrol.provoked > 0 && patrol.provokedBy === me, 'a patrol of her race nearby takes her side');
retire(m, patrol);

console.log('Aggro ends:');
m = lawful(C_FRIGATE, ROLE_PATROL);
hurt(m); hurt(m); hurt(m);
const hold = (s: Ship, x: number, y: number): (() => void) => () => { put(s, x, y); keepWell(); };
run(w, 60 * 10, () => { put(m, ox + 500, oy); keepWell(); });
check(m.provoked > 8 && m.provoked < 11, `her anger runs down on a clock (${m.provoked.toFixed(1)} s left after ten)`);
hurt(m);
check(m.provoked > 19, 'a new hit resets it');
run(w, 60 * 21, () => { put(m, ox + 500, oy); keepWell(); });
check(m.provoked === 0 && !w.hostile(me.ship, m), 'twenty seconds without a hit and it is over');
check(said(me, 'STANDS DOWN'), 'she says so');
retire(m);

put(me.ship, ox, oy);
m = lawful(C_FRIGATE, ROLE_PATROL);
hurt(m); hurt(m); hurt(m);
me.messages.length = 0;
run(w, 60 * 7, () => { put(m, ox + 500, oy); put(me.ship, ox + 500 + 3000 > 15500 ? ox + 500 - 3000 : ox + 500 + 3000, oy); keepWell(); });
check(m.provoked === 0 && said(me, 'STANDS DOWN'), 'she gives up when the pilot has been more than 2,500 units away for six seconds');
retire(m);

put(me.ship, ox, oy);
m = lawful(C_FRIGATE, ROLE_PATROL);
hurt(m); hurt(m); hurt(m);
me.docked = w.stations[0];
run(w, 3, hold(m, ox + 500, oy));
check(m.provoked === 0, 'she lets it go when the pilot docks');
me.docked = null;
retire(m);

console.log('Flee or fight:');
put(me.ship, ox, oy);
m = lawful(C_TRANSPORT, ROLE_MERCHANT);
m.down.push('weapons');
hurt(m); hurt(m); hurt(m);
run(w, 100, keepWell);
check(m.fleeFrom === me.ship && said(me, 'BREAKING OFF'), 'an unarmed merchant runs from the pilot she is angry at');
const d0 = Math.hypot(m.x - me.ship.x, m.y - me.ship.y);
run(w, 180, keepWell);
check(Math.hypot(m.x - me.ship.x, m.y - me.ship.y) > d0 + 100, 'and boosts away');
put(m, me.ship.x + 3000 > 15500 ? me.ship.x - 3000 : me.ship.x + 3000, me.ship.y);
// (She has got away once she is beyond 2,500 units and the pilot's shots have stopped landing for 6 s: the last
// landed some 4.7 s ago.)
run(w, 2, keepWell);
check(m.fleeFrom === me.ship, 'not yet: those shots landed within 6 s');
run(w, 2 * 60, keepWell);
check(m.fleeFrom === null && m.provoked === 0, 'she stops running once she is beyond 2,500 units and the shots have stopped');
retire(m);

// A frigate and a light fighter: an even enough fight.
put(me.ship, ox, oy);
let fr = lawful(C_FRIGATE, ROLE_PATROL);
hurt(fr); hurt(fr); hurt(fr);
run(w, 150, keepWell);
check(w.power(fr) > 0.5 * w.power(me.ship) && fr.fleeFrom === null && fr.provoked > 0, `a frigate fights a light fighter (power ${Math.round(w.power(fr))} against ${Math.round(w.power(me.ship))})`);
retire(fr);

// The same frigate against a dreadnought.
me.credits = 1e8;
w.buyShip(me, 0, C_DREADNOUGHT);
put(me.ship, ox, oy);
keepWell();
fr = lawful(C_FRIGATE, ROLE_PATROL);
me.messages.length = 0;
hurt(fr); hurt(fr); hurt(fr);
run(w, 150, keepWell);
check(fr.fleeFrom === me.ship && said(me, 'BREAKING OFF'), `a frigate flees a dreadnought-class pilot (power ${Math.round(w.power(fr))} against ${Math.round(w.power(me.ship))})`);
const gap0 = Math.hypot(fr.x - me.ship.x, fr.y - me.ship.y);
run(w, 240, keepWell);
check(Math.hypot(fr.x - me.ship.x, fr.y - me.ship.y) > gap0, 'she opens the distance');
check(!w.bolts.some((b) => b.owner === fr), 'and holds her fire while running');
retire(fr);

// A story-tagged ship stays as she is.
const vip = lawful(C_FRIGATE, ROLE_PATROL);
vip.tag = 'enforcer';
hurt(vip); hurt(vip); hurt(vip);
run(w, 150, keepWell);
check(vip.fleeFrom === null && vip.provoked > 0, 'story ships do not flee');
retire(vip);

console.log('Raiders:');
// Control: a raider charges a light pilot. (A fresh world, so the pilot flies the starter ship.)
{
  const w2 = new World(models, stacks);
  talk(w2);
  hid(w2).raidTimer = 1e9; hid(w2).distressTimer = 1e9; hid(w2).trafficTimer = 1e9;
  for (const s of w2.ships) if (s.role >= 3 && !s.pilot) s.alive = false;
  const [x, y] = openSpace(w2);
  const p = w2.host;
  put(p.ship, x, y);
  const [pir] = hid(w2).spawnPirates(1, x + 600, y, null, [C_FIGHTER]);
  pir.target = null;
  run(w2, 120, () => { p.ship.hull = p.ship.hullMax; });
  check(pir.target === p.ship, `a raider charges a pilot she can beat (power ${Math.round(w2.power(pir))} against ${Math.round(w2.power(p.ship))})`);
}
put(me.ship, ox, oy);
keepWell();
w.buyShip(me, 0, C_CRUISER);
put(me.ship, ox, oy);
keepWell();
const [pir] = hid(w).spawnPirates(1, ox + 700, oy, null, [C_FIGHTER]);
put(pir, ox + 700, oy);
pir.target = me.ship; // she starts out after the pilot
run(w, 180, () => { keepWell(); });
check(pir.target !== me.ship && w.power(me.ship) > 2 * w.power(pir), 'a raider does not charge a pilot flying a much stronger ship');
check(pir.stalk === me.ship, 'she stalks instead');
const before = me.ship.hull + me.ship.shield;
run(w, 600, () => { me.ship.hullMax = me.ship.hullMax; });
check(me.ship.hull + me.ship.shield >= before - 1, 'and does not shoot at her');
// Hit by something far stronger, she runs.
hurt(pir, 2);
check(pir.fleeFrom === me.ship && pir.fleeing > 10, 'a raider hit by something far stronger breaks off');
pir.alive = false;

console.log('Haunts:');
{
  // In a sector with no pirate den, raiders with nothing to chase keep to where they came in: they used to
  // all make for the middle of the map, every raider in the sector in one brawl there (a player's report).
  const sec = SECTORS.findIndex((d) => !d.stations.some((t) => t.type === 7) && d.pirates.length > 0);
  const w4 = new World(models, stacks);
  if (sec > 0) w4.loadSector(sec, true);
  hid(w4).raidTimer = 1e9; hid(w4).distressTimer = 1e9;
  for (const q of w4.ships) if (q.role >= 3 && !q.pilot) q.alive = false;
  const me4 = w4.host;
  me4.ship.x = 400; me4.ship.y = 400; // out of the way, in a corner
  const mid = SECTOR / 2, corners = [[3000, 3000], [SECTOR - 3000, 3000], [3000, SECTOR - 3000], [SECTOR - 3000, SECTOR - 3000]];
  const raiders = corners.flatMap(([x, y]) => hid(w4).spawnPirates(2, x, y, null, [0, 0]));
  // (A raider that found something to chase, a passing merchant or a patrol, is not idle: she is left out of the haunt check.)
  const engaged = new Set<Ship>();
  run(w4, 60 * 60, () => { me4.ship.hull = me4.ship.hullMax; me4.ship.x = 400; me4.ship.y = 400; me4.ship.vx = me4.ship.vy = 0; for (const r of raiders) if (r.target) engaged.add(r); });
  const alive = raiders.filter((r) => r.alive);
  const nearMid = alive.filter((r) => Math.hypot(r.x - mid, r.y - mid) < 2500).length;
  // (Each against her own corner: a raider a patrol shot down drops out of the count, not out of step.)
  const spread = raiders.flatMap((r, i) => (r.alive && !engaged.has(r) ? [Math.hypot(r.x - corners[Math.floor(i / 2)][0], r.y - corners[Math.floor(i / 2)][1])] : []));
  check(sec >= 0 && w4.sector.denIndex < 0, `sector ${sec} (${w4.sector.name}) has no den`);
  check(alive.length >= 6 && nearMid === 0, `after a minute idle the raiders are not gathered in the middle (${nearMid} of ${alive.length} near it)`);
  check(spread.length >= 4 && spread.every((d) => d < 1800), `each idle one keeps near where she came in (at most ${Math.round(Math.max(...spread))} away; ${engaged.size} went after something)`);
}

console.log(failures === 0 ? 'OK' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
