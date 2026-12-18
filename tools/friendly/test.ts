/**
 * Friendly fire asks before it hurts (docs/superpowers/specs/2026-12-17-friendly-fire-design.md): a pilot's shot that
 * meets a friendly lawful ship (a merchant or a patrol not fighting her, her race's standing above -50) does no harm and
 * flies on through; the ship hails her (WATCH YOUR FIRE) with two replies, OH, I AM SORRY and DIE, VILE SCUM!. Sorry, or
 * no answer within 8 s, and nothing happens; the same ship does not ask again for 30 s. DIE, VILE SCUM! and she turns
 * on the pilot as a provoked ship does, and the pilot's shots hit her from then on. A ship already hostile takes hits
 * as before, without the warning; a story ship only warns.
 *
 *   npm run test:friendly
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
type Bolt = { missile: unknown; target: Ship | null; owner: Ship };
const hid2 = (w: World): { fireMissile(s: Ship, target: Ship | null, from?: unknown, by?: Pilot | null, mul?: number): void; bolts: Bolt[] } =>
  w as unknown as { fireMissile(s: Ship, target: Ship | null, from?: unknown, by?: Pilot | null, mul?: number): void; bolts: Bolt[] };

/** The pilot at (ox, oy) facing +y, firing at `t` for `n` frames; `pin` keeps everyone where the scene put them. */
function shoot(t: Ship, n: number, pin: () => void): number {
  const b0 = w.bolts.length;
  let fired = 0;
  for (let i = 0; i < n; i++) {
    for (const p of w.pilots) if (!p.auto) w.control(p, p === me ? { ...IDLE, fire: true, aimX: t.x, aimY: t.y, aimValid: true } : IDLE);
    pin();
    keepWell();
    w.update(1 / 60);
    fired = Math.max(fired, w.bolts.length - b0);
  }
  return fired;
}
const full = (s: Ship): boolean => s.hull === s.hullMax && s.shield === s.shieldMax && s.hitT >= 99;
const fresh = (s: Ship): void => { s.hull = s.hullMax; s.shield = s.shieldMax; s.hitT = 99; s.provoked = 0; s.grudge = 0; };
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.05;

console.log('A stray shot at a friendly merchant:');
{
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(m, ox, oy + 200); };
  pin(); fresh(m);
  const st0 = me.standing[m.race];
  me.messages.length = 0;
  const fired = shoot(m, 90, pin);
  check(fired > 0, 'the pilot fires straight at her');
  check(full(m), 'and nothing touches her: no hull, no shields, no hit');
  check(near(me.standing[m.race], st0) && m.provoked === 0 && m.grudge === 0, 'no standing lost, no grudge, no quarrel');
  check(me.strayHail?.ship === m && me.strayHail.replies, 'she hails the pilot, with the two replies');
  check(!w.hostile(me.ship, m) && !said(me, 'RETURNS FIRE'), 'and she does not turn on her');

  w.answerStray(me, 0);
  check(me.strayHail === null, 'OH, I AM SORRY: the hail closes');
  shoot(m, 90, pin);
  check(full(m) && me.strayHail === null, 'and shooting on through her: no harm, and she does not ask again so soon');
  check(near(me.standing[m.race], st0) && !w.hostile(me.ship, m), 'still friends, standing untouched');
  retire(m);
}

console.log('No answer at all:');
{
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(m, ox, oy + 200); };
  pin(); fresh(m);
  const st0 = me.standing[m.race];
  shoot(m, 40, pin);
  check(me.strayHail?.ship === m, 'she hails');
  for (let i = 0; i < 60 * 8.6; i++) { for (const p of w.pilots) if (!p.auto) w.control(p, IDLE); pin(); w.update(1 / 60); }
  check(me.strayHail === null, 'after 8 s unanswered the hail closes');
  check(full(m) && m.provoked === 0 && near(me.standing[m.race], st0), 'and that is the same as sorry: nothing happens');
  shoot(m, 60, pin);
  check(me.strayHail === null && full(m), 'she does not ask again within 30 s, and still takes no harm');
  retire(m);
}

console.log('DIE, VILE SCUM!:');
{
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(m, ox, oy + 200); };
  pin(); fresh(m);
  const st0 = me.standing[m.race];
  shoot(m, 40, pin);
  check(me.strayHail?.ship === m && full(m), 'she hails, unhurt');
  me.messages.length = 0;
  w.answerStray(me, 1);
  check(me.strayHail === null, 'the hail closes');
  check(m.provoked > 0 && m.provokedBy === me && w.hostile(me.ship, m), 'she turns on the pilot');
  check(said(me, `${m.label} RETURNS FIRE`), 'and says so');
  check(near(me.standing[m.race], st0 - 0.6), 'at the cost a quarrel has always had (-0.6)');
  shoot(m, 90, pin);
  check(!full(m), "and now the pilot's shots hit her");
  retire(m);
}

console.log('The shot carries on through her:');
{
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const [pr] = hid(w).spawnPirates(1, ox, oy + 360, null, [C_FIGHTER]);
  const pin = (): void => { put(me.ship, ox, oy); put(m, ox, oy + 170); put(pr, ox, oy + 360, Math.PI / 2); };
  pin(); fresh(m); fresh(pr);
  shoot(pr, 120, pin);
  check(pr.hull + pr.shield < pr.hullMax + pr.shieldMax, 'a pirate behind the merchant is hit by the shots that went through her');
  retire(m, pr);
  w.answerStray(me, 0);
}

console.log('A ship already hostile:');
{
  const p = lawful(C_FRIGATE, ROLE_PATROL, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(p, ox, oy + 220); };
  pin(); fresh(p);
  const keep = me.standing[p.race];
  me.standing[p.race] = -60;
  me.messages.length = 0;
  shoot(p, 120, pin);
  check(!full(p), 'a patrol whose people hate the pilot is hit, as before');
  check(me.strayHail === null, 'with no hail');
  check(!said(me, 'WATCH YOUR FIRE'), 'and no WATCH YOUR FIRE from a ship that is already shooting at her');
  me.standing[p.race] = keep;
  retire(p);
}

console.log('A friendly patrol, and a story ship:');
{
  const p = lawful(C_FRIGATE, ROLE_PATROL, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(p, ox, oy + 220); };
  pin(); fresh(p);
  shoot(p, 60, pin);
  check(full(p) && me.strayHail?.ship === p && me.strayHail.replies, 'a friendly patrol: no harm, and the hail with its replies');
  w.answerStray(me, 0);
  retire(p);

  const v = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  v.tag = 'ally';
  const pinV = (): void => { put(me.ship, ox, oy); put(v, ox, oy + 200); };
  pinV(); fresh(v);
  shoot(v, 60, pinV);
  check(full(v) && me.strayHail?.ship === v && !me.strayHail.replies, 'a story ally only warns: no replies');
  w.answerStray(me, 1);
  check(v.provoked === 0 && !w.hostile(me.ship, v), 'and there is no turning on her');
  w.answerStray(me, 0);
  v.tag = '';
  retire(v);
}

console.log('A missile at a ship no longer hers to hit:');
{
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(m, ox + 600, oy + 600); };
  pin(); fresh(m);
  hid2(w).fireMissile(me.ship, m, undefined, null, 1);
  const mis = hid2(w).bolts.filter((b) => b.missile && b.owner === me.ship).pop()!;
  check(!!mis && mis.target === m, 'a missile fired at her (as at a ship that was fighting the pilot)');
  for (let i = 0; i < 3; i++) { for (const p of w.pilots) if (!p.auto) w.control(p, IDLE); pin(); w.update(1 / 60); }
  check(mis.target === null, 'stops homing on a friendly ship');
  retire(m);
}

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nOK: a stray shot at a friendly ship asks before it hurts.');
