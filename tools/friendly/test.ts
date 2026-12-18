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
import type { Mission } from '../../src/game/quests';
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
type Private = { canHit(owner: Ship, s: Ship, back?: Ship | null, kind?: number, by?: Pilot | null): boolean; lockable(pilot: Pilot, p: Ship, e: Ship): boolean; spared: Pilot | null };
const priv = (w: World): Private => w as unknown as Private;
/** Some seconds of the world with nobody at the controls, `pin` holding everyone where the scene put them. */
function idle(sec: number, pin: () => void): void {
  for (let i = 0; i < Math.round(sec * 60); i++) { for (const p of w.pilots) if (!p.auto) w.control(p, IDLE); pin(); keepWell(); w.update(1 / 60); }
}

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
  const opened = me.strayHail!.t;
  idle(7.6 - (w.time - opened), pin);
  check(me.strayHail?.ship === m, 'and is still asking at 7.6 s');
  idle(1, pin);
  check(me.strayHail === null, 'after 8 s unanswered the hail closes');
  check(full(m) && m.provoked === 0 && near(me.standing[m.race], st0), 'and that is the same as sorry: nothing happens');
  shoot(m, 60, pin);
  check(me.strayHail === null && full(m), 'she does not ask again within 30 s, and still takes no harm');
  idle(28.5 - (w.time - opened - 8), pin);
  shoot(m, 30, pin);
  check(me.strayHail === null, 'not at 29 s either');
  idle(1.5, pin);
  shoot(m, 30, pin);
  check(me.strayHail?.ship === m && full(m), 'but once the 30 s are up, a stray shot has her asking again');
  w.answerStray(me, 0);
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
  check(full(m) && me.strayHail?.ship === m, 'the shots meet the merchant on their way (she hails), and leave her unhurt');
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

console.log('One hail at a time, and only while there is someone to ask:');
{
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0), n = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(m, ox, oy + 200); put(n, ox + 2000, oy); };
  pin(); fresh(m); fresh(n);
  shoot(m, 40, pin);
  check(me.strayHail?.ship === m, 'the first ship hails');
  const pinN = (): void => { put(me.ship, ox, oy); put(n, ox, oy + 200); put(m, ox + 2000, oy); };
  pinN(); fresh(n);
  shoot(n, 40, pinN);
  check(me.strayHail?.ship === m && full(n), 'a second friendly ship hit meanwhile does not take over the hail, and takes no harm');
  idle(1.5, pinN);
  m.alive = false;
  idle(0.1, pinN);
  check(me.strayHail === null, 'the hail closes when the ship asking is gone');
  shoot(n, 40, pinN);
  check(me.strayHail?.ship === n, 'and the next stray shot has the other one asking');
  w.answerStray(me, 0);
  retire(n);
}

console.log("A carrier's fighter, and a swarm drone:");
{
  const c = lawful(C_FRIGATE, ROLE_PATROL, 4000);
  const f = lawful(C_FIGHTER, ROLE_PATROL, 0);
  f.mother = c;
  const pin = (): void => { put(me.ship, ox, oy); put(f, ox, oy + 200); put(c, ox + 4000, oy); };
  pin(); fresh(f); fresh(c);
  shoot(f, 60, pin);
  check(full(f) && me.strayHail?.ship === f, 'a friendly carrier\'s fighter lets the shots through, and hails');
  me.messages.length = 0;
  w.answerStray(me, 1);
  check(c.provoked > 0 && c.provokedBy === me && w.hostile(me.ship, f), 'DIE, VILE SCUM!: her carrier turns on the pilot, and the fighter with her');
  check(said(me, `${c.label} RETURNS FIRE`), 'and the carrier says so');
  shoot(f, 90, pin);
  check(!full(f) && me.strayHail === null, "the pilot's shots hit the fighter now, with no hail");
  idle(1.5, pin);
  const st = me.standing[c.race];
  me.messages.length = 0;
  hurt(f);
  check(near(me.standing[c.race], st - 0.6) && c.provoked > 19 && !said(me, 'WATCH YOUR FIRE'), 'each hit on her is the quarrel with her carrier: -0.6, kept going, no warning');
  retire(f);

  const c2 = lawful(C_FRIGATE, ROLE_PATROL, 4000);
  const d = lawful(C_FIGHTER, ROLE_PATROL, 0);
  d.mother = c2; d.drone = true; d.droneT = 999;
  const pinD = (): void => { put(me.ship, ox, oy); put(d, ox, oy + 200); put(c2, ox + 4000, oy); };
  pinD(); fresh(d); fresh(c2);
  shoot(d, 60, pinD);
  check(full(d) && me.strayHail?.ship === c2, 'a swarm drone has no voice of her own: the ship that sent her hails');
  w.answerStray(me, 0);
  retire(c, c2, d);

  const c3 = lawful(C_FRIGATE, ROLE_PATROL, 4000);
  const g = lawful(C_FIGHTER, ROLE_PATROL, 0);
  g.mother = c3;
  const pinG = (): void => { put(me.ship, ox, oy); put(g, ox, oy + 200); put(c3, ox + 4000, oy); };
  pinG(); fresh(g); fresh(c3);
  w.strayAt(me, g);
  c3.alive = false;
  w.answerStray(me, 1);
  check(g.provoked > 0 && g.provokedBy === me && c3.provoked <= 0, 'her carrier gone while she asked: DIE, VILE SCUM! turns the fighter herself');
  idle(3, pinG);
  check(g.mother === null && w.hostile(me.ship, g), 'and she still fights the pilot once she flies on her own');
  retire(g);
}

console.log('Two pilots who both tell her to die:');
{
  const bee = w.addPilot({ name: 'BEE' });
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(bee.ship, ox + 300, oy); put(m, ox, oy + 200); };
  pin(); fresh(m);
  w.strayAt(me, m);
  w.answerStray(me, 1);
  check(w.hostile(me.ship, m) && w.spares(bee, m), 'she fights the pilot who told her to die, and still lets the other through');
  w.strayAt(bee, m);
  check(bee.strayHail?.ship === m, 'the other pilot is hailed in turn');
  w.answerStray(bee, 1);
  check(w.hostile(me.ship, m) && w.hostile(bee.ship, m), 'when she tells her to die too, she fights them both');
  check(!w.spares(me, m) && !w.spares(bee, m), "and both pilots' shots hit her");
  const pinFar = (): void => { put(me.ship, ox, oy); put(bee.ship, ox + 6000, oy + 6000); put(m, ox, oy + 200); };
  idle(7, pinFar);
  check(m.provoked > 0 && m.provokedBy === me && w.hostile(me.ship, m), 'the one she was after gets away: she goes back to the other');
  pin();
  w.strayAt(bee, m);
  w.answerStray(bee, 1);
  check(m.provokedBy === bee && m.foes.includes(me), 'the other comes back and tells her to die again');
  const pinMeFar = (): void => { put(me.ship, ox + 2600, oy); put(bee.ship, ox + 300, oy); put(m, ox, oy + 200); };
  const beeFires = (sec: number): void => {
    for (let i = 0; i < Math.round(sec * 60); i++) {
      for (const p of w.pilots) if (!p.auto) w.control(p, IDLE);
      pinMeFar(); keepWell();
      if (i % 15 === 0) { hid(w).damage(m, 3, m.x, m.y, 0, bee.ship); m.hull = m.hullMax; m.shield = m.shieldMax; }
      w.update(1 / 60);
    }
  };
  me.messages.length = 0;
  beeFires(3);
  check(m.foes.includes(me) && !w.spares(me, m), 'a pilot just out of reach for a moment is still in the fight (as the one she is after would be)');
  hid(w).damage(m, 3, m.x, m.y, 0, me.ship);
  beeFires(5);
  check(m.foes.includes(me), 'and her own long shots keep her in it');
  beeFires(1.5);
  check(!m.foes.includes(me) && w.spares(me, m) && w.hostile(bee.ship, m) && said(me, `${m.label} STANDS DOWN`),
    'a pilot who stays out of the fight 6 s is out of it, and told so, though the other keeps it going');
  pin();
  w.strayAt(me, m);
  w.answerStray(me, 1);
  check(m.provokedBy === me && m.foes.includes(bee), 'both told her to die again, the pilot last');
  m.fleeFrom = me.ship; m.fleeT = 15; m.fleeHitT = 99;
  const pinRun = (): void => { put(me.ship, ox + 6000, oy + 6000); put(bee.ship, ox + 300, oy); put(m, ox, oy + 200); };
  idle(0.2, pinRun);
  check(m.provokedBy === bee && w.hostile(bee.ship, m) && !w.spares(bee, m), 'she gets away from the one she ran from: the fight with the other goes on');
  m.provoked = 0;
  idle(0.1, pin);
  check(!w.hostile(me.ship, m) && !w.hostile(bee.ship, m) && m.foes.length === 0, 'and once it is all over she fights neither');
  retire(m);

  const m3 = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin3 = (): void => { put(me.ship, ox, oy); put(bee.ship, ox + 300, oy); put(m3, ox, oy + 200); };
  pin3(); fresh(m3);
  w.strayAt(bee, m3);
  w.answerStray(bee, 1);
  w.strayAt(me, m3);
  w.answerStray(me, 1);
  m3.fleeFrom = me.ship; m3.fleeT = 15; m3.fleeHitT = 0;
  const pinAway = (): void => { put(me.ship, ox + 2700, oy); put(bee.ship, ox + 300, oy); put(m3, ox, oy + 200); };
  for (let i = 0; i < 8 * 60; i++) {
    for (const p of w.pilots) if (!p.auto) w.control(p, IDLE);
    pinAway(); keepWell();
    if (i % 15 === 0) { hid(w).damage(m3, 3, m3.x, m3.y, 0, bee.ship); m3.hull = m3.hullMax; m3.shield = m3.shieldMax; }
    w.update(1 / 60);
  }
  check(m3.fleeFrom !== me.ship && w.hostile(bee.ship, m3) && m3.provokedBy === bee,
    "running from one pilot, far off now, she gets away from her though the other keeps hitting her, and fights that one");
  retire(m3);

  // She starts to run while the pilot is already far off and still hitting her (a long gun): she has not got away.
  const m4 = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin4 = (): void => { put(me.ship, ox + 2800, oy); put(bee.ship, ox + 2800, oy + 400); put(m4, ox, oy); };
  pin4(); fresh(m4);
  w.strayAt(me, m4);
  w.answerStray(me, 1);
  m4.down.push('weapons');
  let m4Ran = false, m4Lost = false;
  for (let i = 0; i < 5 * 60; i++) {
    for (const p of w.pilots) if (!p.auto) w.control(p, IDLE);
    pin4(); keepWell();
    if (i % 30 === 0) { hid(w).damage(m4, 3, m4.x, m4.y, 0, me.ship); m4.hull = m4.hullMax; m4.shield = m4.shieldMax; }
    w.update(1 / 60);
    if (m4Ran && m4.fleeFrom !== me.ship) m4Lost = true;
    if (m4.fleeFrom === me.ship) m4Ran = true;
  }
  check(m4Ran && !m4Lost && m4.fleeFrom === me.ship && m4.provoked > 0 && w.hostile(me.ship, m4),
    'starting to run with the pilot far off and still hitting her, she has not got away');
  for (let i = 0; i < 8 * 60; i++) { for (const p of w.pilots) if (!p.auto) w.control(p, IDLE); pin4(); keepWell(); w.update(1 / 60); }
  check(m4.fleeFrom === null, 'once those shots stop, she gets away');
  retire(m4);

  // She starts to run just inside 2,500 under the same long gun and is soon past it: still not got away.
  const m5 = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  let m5At = 2450;
  const pin5 = (): void => { put(me.ship, ox + m5At, oy); put(bee.ship, ox + m5At, oy + 400); put(m5, ox, oy); };
  pin5(); fresh(m5);
  w.strayAt(me, m5);
  w.answerStray(me, 1);
  m5.down.push('weapons');
  let m5Ran = false, m5Lost = false;
  for (let i = 0; i < 5 * 60; i++) {
    for (const p of w.pilots) if (!p.auto) w.control(p, IDLE);
    pin5(); keepWell();
    if (i % 30 === 0) { hid(w).damage(m5, 3, m5.x, m5.y, 0, me.ship); m5.hull = m5.hullMax; m5.shield = m5.shieldMax; }
    w.update(1 / 60);
    if (m5Ran && m5.fleeFrom !== me.ship) m5Lost = true;
    if (m5.fleeFrom === me.ship && !m5Ran) { m5Ran = true; m5At = 2600; }
  }
  check(m5Ran && !m5Lost && m5.fleeFrom === me.ship && m5.provoked > 0 && w.hostile(me.ship, m5),
    'starting to run just inside 2,500 under fire and then past it, she has not got away while the shots land');
  for (let i = 0; i < 8 * 60; i++) { for (const p of w.pilots) if (!p.auto) w.control(p, IDLE); pin5(); keepWell(); w.update(1 / 60); }
  check(m5.fleeFrom === null, 'once they stop, she has');
  retire(m5);

  const m2 = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin2 = (): void => { put(me.ship, ox, oy); put(bee.ship, ox + 300, oy); put(m2, ox, oy + 200); };
  pin2(); fresh(m2);
  w.strayAt(bee, m2);
  w.answerStray(bee, 1);
  m2.fleeFrom = bee.ship; m2.fleeT = 15;
  w.strayAt(me, m2);
  w.answerStray(me, 1);
  check(m2.provokedBy === me && m2.foes.includes(bee) && m2.fleeFrom === bee.ship, 'running from one pilot, she is told to die by the other');
  w.removePilot(bee);
  idle(0.2, (): void => { put(me.ship, ox, oy); put(m2, ox, oy + 200); });
  check(m2.provokedBy === me && w.hostile(me.ship, m2) && !m2.foes.includes(bee), 'the one she ran from leaves: her fight with the other goes on');
  retire(m2);
  run(w, 2);
}

console.log('A ship running from the pilot is still under fire:');
{
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(m, ox, oy + 300); };
  pin(); fresh(m);
  w.strayAt(me, m);
  w.answerStray(me, 1);
  m.fleeFrom = me.ship; m.fleeT = 1;
  let lapsed = false;
  for (let i = 0; i < 180; i++) {
    for (const p of w.pilots) if (!p.auto) w.control(p, IDLE);
    pin(); keepWell();
    if (i % 15 === 0) { hid(w).damage(m, 3, m.x, m.y, 0, me.ship); m.hull = m.hullMax; m.shield = m.shieldMax; }
    w.update(1 / 60);
    if (m.provoked <= 0) lapsed = true;
  }
  check(!lapsed && w.hostile(me.ship, m), 'chased and shot at, she has not got away: the fight goes on past her running time');
  const pinFar = (): void => { put(me.ship, ox, oy); put(m, ox, oy + 2700); };
  m.fleeFrom = me.ship; m.fleeT = 15;
  let gone = false;
  for (let i = 0; i < 480; i++) {
    for (const p of w.pilots) if (!p.auto) w.control(p, IDLE);
    pinFar(); keepWell();
    if (i % 15 === 0) { hid(w).damage(m, 3, m.x, m.y, 0, me.ship); m.hull = m.hullMax; m.shield = m.shieldMax; }
    w.update(1 / 60);
    if (m.provoked <= 0 || !m.fleeFrom) gone = true;
  }
  check(!gone && w.hostile(me.ship, m), 'past 2500 but still hit from long range, she has not got away either');
  idle(7, pinFar);
  check(!m.fleeFrom && !w.hostile(me.ship, m), 'once the shots stop, far off, she has');
  retire(m);
}

console.log('A contract ship:');
{
  const m = lawful(C_TRANSPORT, ROLE_MERCHANT, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(m, ox, oy + 200); };
  pin(); fresh(m);
  const job = { kind: 'escort', name: 'TEST CARGO', done: false, failed: false } as unknown as Mission;
  me.missions.push(job);
  m.escortOf = job;
  shoot(m, 40, pin);
  check(full(m) && me.strayHail?.ship === m && me.strayHail.replies, 'an escorted freighter lets the shots through, and hails with both replies');
  me.messages.length = 0;
  w.answerStray(me, 1);
  check(job.failed && m.escortOf === null && said(me, 'CONTRACT FAILED'), 'told to die, she is no longer escorted: the contract fails');
  check(w.hostile(me.ship, m), 'and she turns on the pilot');
  me.missions.splice(me.missions.indexOf(job), 1);
  retire(m);
}

console.log("A gunner aboard a friend's warship:");
{
  const ann = w.addPilot({ name: 'ANN' });
  const c = me.credits; me.credits = 1e8; w.buyShip(me, me.ship.race, 5); me.credits = c;
  put(me.ship, ox, oy); put(ann.ship, ox + me.ship.rad + ann.ship.rad + 30, oy);
  run(w, 3);
  w.joinCrew(ann, me.ship);
  check(ann.crewOf === me.ship, 'a friend takes a seat at a battery');
  const p = lawful(C_FRIGATE, ROLE_PATROL, 0);
  const pin = (): void => { put(me.ship, ox, oy); put(p, ox, oy + 600); };
  pin(); fresh(p);
  const keep = me.standing[p.race], annSt = ann.standing[p.race];
  me.standing[p.race] = -60;
  check(priv(w).canHit(me.ship, p, null, 0, ann), "a ship fighting the warship: the gunner's shots land on her");
  check(priv(w).lockable(ann, me.ship, p), 'and she can lock her');
  ann.messages.length = 0;
  hid(w).damage(p, 3, p.x, p.y, 0, me.ship, 0, ann);
  run(w, 12);
  check(near(ann.standing[p.race], annSt) && !said(ann, 'WATCH YOUR FIRE'), "that is the helm's quarrel: no cost to the gunner, no warning");
  me.standing[p.race] = keep;
  fresh(p);
  check(!priv(w).canHit(me.ship, p, null, 0, ann) && priv(w).spared === ann, "friendly to both: the gunner's shots go through her, and it is the gunner she asks");
  w.strayAt(ann, p);
  check(ann.strayHail?.ship === p && !ann.strayHail.replies, 'a gunner is only warned: she does not start a war for the warship she rides in');
  w.answerStray(ann, 1);
  check(p.provoked <= 0 && !w.hostile(ann.ship, p) && !w.hostile(me.ship, p), 'so DIE, VILE SCUM! from her does nothing');
  me.standing[p.race] = -60;
  const tick = ann.tickAt;
  hid(w).damage(p, 3, p.x, p.y, 0, me.ship, 0, ann);
  check(ann.tickAt !== tick, "her hit on a ship fighting the warship ticks in her ears as any hit on an enemy does");
  const helmSt = me.standing[p.race], gunSt = ann.standing[p.race];
  me.messages.length = 0;
  hid(w).damage(p, 1e6, p.x, p.y, 0, me.ship, 0, ann);
  run(w, 2);
  check(!p.alive && near(ann.standing[p.race], gunSt) && near(me.standing[p.race], helmSt - 15) && said(me, 'YOU DESTROYED A'),
    "her kill of that ship is the helm's to answer for, not hers");
  me.standing[p.race] = keep;
  retire(p);

  const q = lawful(C_FRIGATE, ROLE_PATROL, 0);
  const pinQ = (): void => { put(me.ship, ox, oy); put(q, ox, oy + 600); };
  pinQ(); fresh(q);
  w.strayAt(me, q);
  w.answerStray(me, 1);
  check(q.provokedBy === me, 'the helm tells a patrol to die');
  let ended = false;
  for (let i = 0; i < 25 * 60; i++) {
    for (const o of w.pilots) if (!o.auto) w.control(o, IDLE);
    pinQ(); keepWell();
    if (i % 30 === 0) { hid(w).damage(q, 3, q.x, q.y, 0, me.ship, 0, ann); q.hull = q.hullMax; q.shield = q.shieldMax; }
    w.update(1 / 60);
    if (q.provoked <= 0) ended = true;
  }
  check(!ended && w.hostile(me.ship, q), "only the gunner firing, 25 s on: her hits keep the helm's fight going");
  retire(q);

  const cr = lawful(C_CRUISER, ROLE_PATROL, 0);
  const pinC = (): void => { put(me.ship, ox, oy); put(cr, ox, oy + 900); };
  pinC(); fresh(cr);
  check(cr.length >= 120, 'a lawful cruiser is a capital: she burns before she goes up');
  me.standing[cr.race] = -60;
  const helm0 = me.standing[cr.race], gun0 = ann.standing[cr.race];
  me.messages.length = 0;
  hid(w).damage(cr, 1e7, cr.x, cr.y, 0, me.ship, 0, ann);
  check(cr.alive && cr.overloadT >= 0, "the gunner's shot sinks her");
  w.leaveCrew(ann);
  idle(6, pinC);
  check(!cr.alive && near(ann.standing[cr.race], gun0) && near(me.standing[cr.race], helm0 - 15) && said(me, 'YOU DESTROYED A'),
    "the gunner gone from the battery as she goes up: her loss is still the helm's to answer for");
  me.standing[cr.race] = keep;
  retire(cr);
}

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nOK: a stray shot at a friendly ship asks before it hurts.');
