/**
 * The race specials (docs/specials.md, src/game/specials.ts): each does what the design says on the
 * host, a guest's Z works through the host and shows on their mirror, and NPC ships use theirs with
 * a tell first.
 *
 *   npm run test:specials
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { ROLE_MERCHANT, ROLE_PIRATE, World, type Controls, type Pilot, type Ship, type WorldTap } from '../../src/game/world';
import { NPC_RECHARGE, NPC_TELL, SPECIALS } from '../../src/game/specials';
import { CLASSES, topSpeed } from '../../src/game/races';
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
type Hidden = {
  damage(s: Ship, dmg: number, x: number, y: number, z: number, attacker: Ship | null, pen?: number): void;
  placeShip(s: Ship, x: number, y: number, heading: number): Ship;
  setPilotShip(pilot: Pilot, race: number, cls: number): void;
  fireGun(s: Ship, ax: number, ay: number, speed: number, dmg: number, col: number[], jitter: number): void;
  fireMissile(s: Ship, target: Ship | null): void;
  raidTimer: number; distressTimer: number; trafficTimer: number;
};
const hid = (w: World): Hidden => w as unknown as Hidden;
const R_HELIOS = 0, R_NADIR = 1, R_VEX = 2, R_OSSAR = 3, R_THYREN = 4, R_KAELOS = 5, R_MORVAK = 6, R_DREYNE = 7, R_IXARA = 8;
const C_FIGHTER = 0, C_SHUTTLE = 1, C_FRIGATE = 4, C_DESTROYER = 5;
const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
const Z: Partial<Controls> = { special: true };

function quiet(w: World): void {
  hid(w).raidTimer = 1e9;
  hid(w).distressTimer = 1e9;
  hid(w).trafficTimer = 1e9;
  for (const s of w.ships) if (!s.pilot) s.alive = false;
  for (const st of w.stations) st.patrolTimer = 1e9;
}
function openSpace(w: World, lane = 3800): [number, number] {
  // Clear all round, and a clear lane north as long as the mass driver's reach.
  for (let y = 2000; y < 11500; y += 250)
    for (let x = 2000; x < 14000; x += 250) {
      if (w.sector.nebulaAt(x, y) > 20) continue;
      if (Math.hypot(x - w.gate.x, y - w.gate.y) < 3000) continue;
      if (w.stations.some((s) => Math.hypot(x - s.x, y - s.y) < 3000)) continue;
      if (w.rocks.some((r) => Math.hypot(x - r.x, y - r.y) < 1050 || (Math.abs(r.x - x) < 300 && r.y > y && r.y < y + lane))) continue;
      return [x, y];
    }
  throw new Error('no open space in this sector');
}
function put(s: Ship, x: number, y: number, heading = 0): void {
  s.x = x; s.y = y; s.heading = heading; s.vx = s.vy = 0; s.angVel = 0;
  s.inst.x = x; s.inst.y = y; s.inst.yaw = heading;
}

// ---- the host's world: two pilots (a party), no traffic ------------------------------------------------

const w = new World(models, stacks, { multiplayer: true });
w.npcSpecials = false;
quiet(w);
const me = w.host, pal = w.addPilot({ name: 'BEA' });
const told: { p: Pilot; text: string }[] = [], shown: string[] = [];
const tap: WorldTap = { told: (p, text) => { told.push({ p, text }); }, chatted: () => {}, heard: () => {}, killed: () => {}, effect: (kind) => { shown.push(kind); } };
w.tap = tap;
const said = (p: Pilot, text: string): boolean => told.some((m) => m.p === p && m.text.includes(text));
const [ox, oy] = openSpace(w);

/** What each pilot holds down, frame by frame (rest otherwise), and something to do before every frame. */
const hold = new Map<Pilot, Partial<Controls>>();
let each: (() => void) | null = null;
function run(seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    each?.();
    for (const p of w.pilots) w.control(p, { ...IDLE, ...(hold.get(p) ?? {}) });
    w.update(1 / 120);
    w.update(1 / 120);
  }
}
/** A tap of Z. */
function press(p: Pilot = me): void {
  hold.set(p, Z);
  run(2 / 60);
  hold.delete(p);
  run(1 / 60);
}
/** A fresh ship for a pilot, in open space, heading north, everything else cleared away. */
function fly(pilot: Pilot, race: number, cls: number, dx = 0, dy = 0): Ship {
  for (const s of w.ships) if (!s.pilot) s.alive = false;
  w.bolts.length = 0;
  w.specials.reset();
  hid(w).setPilotShip(pilot, race, cls);
  put(pilot.ship, ox + dx, oy + dy);
  pilot.spHeld = pilot.spWant = false;
  pilot.spSaid = -1e9;
  pilot.selected = pilot.lock = pilot.lockOn = null;
  return pilot.ship;
}
/** An NPC ship put somewhere. `still`: her engines and guns are dead, so she stays where she is put and shoots at nobody. */
function npc(race: number, cls: number, role: number, dx: number, dy: number, still = true, heading = 0): Ship {
  const s = w.makeShip(race, cls, role);
  hid(w).placeShip(s, ox + dx, oy + dy, heading);
  put(s, ox + dx, oy + dy, heading);
  if (still) { s.down.push('engines'); s.cd1 = s.cd2 = 1e9; for (const m of s.mounts) m.cd = 1e9; }
  if (role === ROLE_MERCHANT) { s.home = w.stations[0]; s.dest = w.stations[w.stations.length - 1]; }
  return s;
}
const hp = (s: Ship): number => s.hull + s.shield;
const gap = (a: Ship, b: Ship): number => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;

// ---- Helios: Solar Veil ------------------------------------------------------------------------------

console.log('Solar Veil (Helios):');
{
  const s = fly(me, R_HELIOS, C_SHUTTLE);
  fly(pal, R_HELIOS, C_FIGHTER, -200, 0);
  put(s, ox, oy);
  const pir = npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 0, 500, false);
  pir.cd1 = pir.cd2 = 1e9;
  // She looks round on the first frame (a new ship's first look is up to two seconds off, by the dice).
  pir.aiTimer = 0;
  run(1.5);
  check(pir.target === s || pir.target === pal.ship, 'a raider goes for a pilot she can see');
  pir.target = s;
  hid(w).fireMissile(pir, s);
  check(w.bolts.some((b) => b.missile && b.target === s), 'and her missile homes on them');
  check(s.spCd === 0 && s.special.name === 'SOLAR VEIL', 'the special starts ready');
  press();
  check(s.cloaked && near(s.spT, SPECIALS.veil.dur, 0.1), `Z cloaks the ship for ${SPECIALS.veil.dur} s`);
  check(pir.target !== s && !w.bolts.some((b) => b.target === s), 'the raider loses her as a target and the missile loses its track');
  check(w.veiled(s) === 1 && shown.includes('veil'), 'her own pilot and the party see a ghost, and the effect is shown');
  pal.ship.alive = false;
  run(2);
  pal.ship.alive = true;
  check(pir.target !== s, 'nothing picks a cloaked ship as a target');
  const before = hp(s);
  hid(w).damage(s, 5, s.x, s.y, 0, pir);
  check(hp(s) < before && s.cloaked, 'being hit does not break the cloak');
  press();
  check(s.cloaked && s.spCd > 0, 'pressing Z again while it runs does nothing');
  run(SPECIALS.veil.dur - 2);
  check(!s.cloaked && near(s.spCd, SPECIALS.veil.cd, 0.6), `it ends after ${SPECIALS.veil.dur} s and the ${SPECIALS.veil.cd} s recharge starts`);
  press();
  check(!s.cloaked && said(me, 'SOLAR VEIL RECHARGING'), 'recharging, it will not go (and says so)');
  s.spCd = 0;
  press();
  me.docked = w.stations[0];
  run(0.1);
  check(!s.cloaked, 'docking ends it');
  me.docked = null;
  run(0.1);

  // A raider who cloaks: a pilot's lock on her breaks, and she is neither on sensors nor selectable.
  // (A lock needs a launcher: into a fighter, which carries missiles.)
  fly(me, R_HELIOS, C_FIGHTER);
  const raider = npc(R_HELIOS, C_FIGHTER, ROLE_PIRATE, 0, 400);
  me.selected = raider;
  run(4);
  check(me.lock === raider, 'a pilot locks a raider');
  w.specials.fire(raider);
  run(0.2);
  check(raider.cloaked && me.lock === null && me.lockOn === null && me.selected === null, 'she cloaks: the lock breaks and the selection drops');
  check(w.veiled(raider) === 2, 'to a pilot she is hidden (a shimmer close to)');
  w.selectAt(me, raider.x, raider.y);
  check(me.selected === null, 'and cannot be picked out');
}

// ---- Nadir: Null Pulse -------------------------------------------------------------------------------

console.log('Null Pulse (Nadir):');
{
  const s = fly(me, R_NADIR, C_FIGHTER);
  const friend = fly(pal, R_HELIOS, C_FIGHTER, 200, 0);
  put(s, ox, oy);
  const a = npc(R_VEX, C_FRIGATE, ROLE_PIRATE, 0, 350), far = npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 0, SPECIALS.pulse.radius + 250);
  const m = npc(R_HELIOS, C_SHUTTLE, ROLE_MERCHANT, -300, 0);
  hid(w).fireMissile(a, s);
  press();
  check(a.shield === 0, 'every other ship in the blast loses its shields');
  check(friend.shield === friend.shieldMax, 'a party member is spared');
  check(m.shield === m.shieldMax && m.grudge === 0 && !said(me, 'WATCH YOUR FIRE'), 'and so is a friendly lawful ship: her shields kept, no grudge (her shots would go through her too)');
  check(far.shield === far.shieldMax, `a ship beyond ${SPECIALS.pulse.radius} is untouched`);
  check(!w.bolts.some((b) => b.missile), 'a missile in the blast fizzles');
  run(SPECIALS.pulse.down - 1);
  check(a.shield === 0, 'their shields do not recharge for five seconds');
  run(3);
  check(a.shield > 0, 'then they come back');
  check(near(s.spCd, SPECIALS.pulse.cd - SPECIALS.pulse.down - 2, 0.6), `the recharge (${SPECIALS.pulse.cd} s) started at once`);
}

// ---- Ossar: Mass Driver ------------------------------------------------------------------------------

console.log('Mass Driver (Ossar):');
{
  const s = fly(me, R_OSSAR, C_FIGHTER);
  fly(pal, R_HELIOS, C_FIGHTER, 2500, 0);
  put(s, ox, oy);
  const D = SPECIALS.driver;
  const ahead = npc(R_VEX, C_FRIGATE, ROLE_PIRATE, 0, 1500), behind = npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 0, -300), beyond = npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 0, 1900);
  const h0 = ahead.hull, s0 = ahead.shield;
  hold.set(me, Z);
  run(D.charge - 0.3);
  check(s.spCharge > 0 && shown.includes('charge'), 'holding Z charges it');
  hold.delete(me);
  run(0.5);
  check(s.spCharge < 0 && s.spCd === 0 && ahead.hull === h0, 'letting go early cancels the charge, with no recharge spent');
  hold.set(me, Z);
  run(D.charge + 0.1);
  const dmg = D.dmg + D.perClass * s.cls;
  // (What gets through to a warship's hull from a light hull is cut by her armour: difficulty.ts.)
  check(near(ahead.hull, h0 - dmg * D.pen * w.diff.armour, 2) && near(ahead.shield, s0 - dmg * (1 - D.pen), 2), `held for ${D.charge} s it fires: ${dmg} damage, half of it straight through her shields (hull ${Math.round(ahead.hull)}/${h0}, shield ${Math.round(ahead.shield)}/${s0})`);
  check(hp(behind) === behind.hullMax + behind.shieldMax, 'it fires along the nose only: a ship astern is untouched');
  check(hp(beyond) === beyond.hullMax + beyond.shieldMax, 'and it stops at the first ship on the line');
  check(near(s.spCd, D.cd, 0.3) && s.spCharge < 0, `the recharge is ${D.cd} s`);
  run(1);
  check(s.spCharge < 0, 'still holding Z does not charge it again');
  hold.delete(me);
  run(0.1);
  // Out of reach.
  ahead.alive = beyond.alive = false;
  const distant = npc(R_VEX, C_FRIGATE, ROLE_PIRATE, 0, D.range + 400);
  put(s, ox, oy);
  s.spCd = 0;
  hold.set(me, Z);
  run(D.charge + 0.1);
  hold.delete(me);
  check(hp(distant) === distant.hullMax + distant.shieldMax && s.spCd > 0, `a ship beyond ${D.range} is out of its reach`);
}

// ---- Dreyne: Gilded Aegis ----------------------------------------------------------------------------

console.log('Gilded Aegis (Dreyne):');
{
  const s = fly(me, R_DREYNE, C_FRIGATE), A = SPECIALS.aegis;
  s.shield = 5;
  s.shieldDelay = 9;
  press();
  check(s.shield > s.shieldMax * (1 + A.over) - 3, `shields are full at once, and ${A.over * 100}% over (${Math.round(s.shield)}/${s.shieldMax})`);
  run(A.bleed / 2);
  check(s.shield > s.shieldMax + 2 && s.shield < s.shieldMax * (1 + A.over * 0.6), `the overcharge bleeds away (${Math.round(s.shield)} half way)`);
  run(A.bleed / 2 + 0.2);
  check(s.shield === s.shieldMax, `and is gone after ${A.bleed} s`);
  check(near(s.spCd, A.cd - A.bleed - 0.2, 0.6), `the recharge is ${A.cd} s`);
}

// ---- Vex: Ambush Lunge -------------------------------------------------------------------------------

console.log('Ambush Lunge (Vex):');
{
  const s = fly(me, R_VEX, C_FIGHTER), L = SPECIALS.lunge;
  fly(pal, R_HELIOS, C_FIGHTER, 2500, 0);
  put(s, ox, oy);
  /** The damage of the first bolt of a fresh trigger pull. */
  const shot = (): number => {
    w.bolts.length = 0;
    hold.set(me, { fire: true });
    for (let i = 0; i < 40 && !w.bolts.some((b) => b.owner === s); i++) run(1 / 60);
    hold.delete(me);
    const b = w.bolts.find((q) => q.owner === s);
    // (A gun's first shot is worth the time since its last: leave the same long gap before every one.)
    run(1);
    return b ? b.dmg : 0;
  };
  shot();
  const base = shot();
  put(s, ox, oy);
  press();
  check(near(Math.hypot(s.x - ox, s.y - oy), L.dist, 3) && near(s.x, ox, 2), `Z blinks the ship ${L.dist} units straight ahead (${Math.round(Math.hypot(s.x - ox, s.y - oy))})`);
  check(w.specials.ghosts.length > 0 || shown.includes('lunge'), 'leaving an afterimage');
  const hot = shot();
  check(base > 0 && near(hot, base * L.mul, 0.01), `for ${L.buff} s her guns do double damage (${hot.toFixed(1)} against ${base.toFixed(1)})`);
  run(L.buff - 1);
  check(near(shot(), base, 0.01), 'then they are as they were');
  // Never into a hull: a destroyer lying across where the blink would end.
  put(s, ox, oy);
  s.spCd = 0;
  const big = npc(R_VEX, C_DESTROYER, ROLE_PIRATE, 0, L.dist, true, Math.PI / 2);
  press();
  const d1 = Math.hypot(s.x - ox, s.y - oy);
  check(d1 > 40 && d1 < L.dist && w.hullGap(big, s) >= s.half, `the blink is shortened so she is never inside a hull (${Math.round(d1)} units, ${Math.round(w.hullGap(big, s))} clear of it)`);
  big.alive = false;
  run(0.1);
  // Nor a rock, a gate post or a station.
  const rock = w.rocks.reduce((a, b) => (b.r > a.r ? b : a));
  put(s, rock.x, rock.y - L.dist + 20);
  s.spCd = 0;
  press();
  check(w.rocks.every((r) => Math.hypot(r.x - s.x, r.y - s.y) >= r.r + s.half), 'nor inside a rock');
  const g = w.gate, px = g.x - g.ny * 320, py = g.y + g.nx * 320;
  put(s, px, py - L.dist);
  s.spCd = 0;
  press();
  check(Math.hypot(px - s.x, py - s.y) >= 88 + s.half, `nor in a gate post (${Math.round(Math.hypot(px - s.x, py - s.y))} from its middle)`);
  const st = w.stations.find((q) => !q.hidden)!;
  put(s, st.x, st.y - L.dist);
  s.spCd = 0;
  press();
  check(Math.hypot(st.x - s.x, st.y - s.y) >= st.inst.model.radius * st.inst.scale * 0.55, `nor in a station (${Math.round(Math.hypot(st.x - s.x, st.y - s.y))} from its middle)`);
  put(s, ox, oy);
  s.spCd = SPECIALS.lunge.cd;
  s.spT = 0;
  run(SPECIALS.lunge.cd - 1);
  press();
  check(near(Math.hypot(s.x - ox, s.y - oy), 0, 30), 'a second before the recharge is done it will not go');
  run(1.2);
  press();
  check(Math.hypot(s.x - ox, s.y - oy) > L.dist - 40, `after ${SPECIALS.lunge.cd} s it is ready again`);
}

// ---- Thyren: Leech Spores ----------------------------------------------------------------------------

console.log('Leech Spores (Thyren):');
{
  const s = fly(me, R_THYREN, C_FIGHTER), S = SPECIALS.spores;
  fly(pal, R_HELIOS, C_FIGHTER, 150, 0);
  put(s, ox, oy);
  press();
  check(s.spCd === 0 && said(me, 'NO HOSTILE IN SPORE RANGE'), 'with no hostile in range they stay aboard (no recharge spent)');
  const fr = npc(R_VEX, C_FRIGATE, ROLE_PIRATE, 0, 450);
  s.hull = Math.max(5, s.hullMax - 120);  // (a hull the spores can mend to full: half of 288)
  const h0 = fr.hull;
  told.length = 0;
  press();
  check(w.specials.links.length === 1 && w.specials.links[0].n === S.count && w.specials.links[0].b === fr, `${S.count} spores go for the one hostile in range`);
  run(450 / S.speed + 0.3);
  check(fr.hull === h0 || fr.hull > h0 - S.drain * S.count, 'they take a moment to reach her');
  run(S.dur / 2);
  check(fr.shield === fr.shieldMax && fr.hull < h0 - 60, `latched, they drain her hull and leave her shields alone (hull ${Math.round(fr.hull)}/${h0}, shield ${Math.round(fr.shield)})`);
  run(S.dur / 2 + 0.5);
  const took = h0 - fr.hull;
  check(near(took, S.drain * S.count * S.dur, 12), `${S.drain} hull a second each for ${S.dur} s: ${Math.round(took)} in all`);
  check(s.hull === s.hullMax && pal.ship.hull === pal.ship.hullMax, 'half of it mends the launcher (to full, here); the party is never touched');
  check(w.specials.links.length === 0 && near(s.spCd, S.cd, 1.5), `then they are spent, and the recharge is ${S.cd} s`);
  // Spread over three.
  for (const o of w.ships) if (!o.pilot) o.alive = false;
  run(0.1);
  const three = [npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 0, 300), npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 300, 0), npc(R_VEX, C_FIGHTER, ROLE_PIRATE, -300, 0), npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 0, -600)];
  for (const o of three) o.hull = Math.min(o.hull, 90);  // (the hull a fighter had when this was written: the drain is 96 each)
  s.spCd = 0;
  s.spT = 0;
  press();
  check(w.specials.links.length === S.targets && w.specials.links.every((l) => l.n === S.count / S.targets) && !w.specials.links.some((l) => l.b === three[3]), `with more about, they spread over the nearest ${S.targets}`);
  run(1.5 + S.dur);
  check(three.slice(0, 3).every((o) => !o.alive) && me.kills >= 3, 'and what they kill is the launcher\'s kill');
}

// ---- Kaelos: Prism Ward ------------------------------------------------------------------------------

console.log('Prism Ward (Kaelos):');
{
  // (A frigate: broad enough that a fighter's guns, either side of its nose, both bear on her.)
  const s = fly(me, R_KAELOS, C_FRIGATE);
  fly(pal, R_HELIOS, C_FIGHTER, 2500, 0);
  put(s, ox, oy);
  const pir = npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 0, 300);
  const shoot = (): void => hid(w).fireGun(pir, 0, -1, 420, 6, [0, 0], 0);
  press();
  check(s.warded, 'Z raises the ward');
  const mine = hp(s), hers = hp(pir);
  shoot();
  run(0.75);
  check(w.bolts.some((b) => b.owner === s && b.k === 6 && b.back === pir), 'a bolt that hits it is turned back at whoever fired it');
  run(1);
  check(hp(s) === mine && near(hp(pir), hers - 6 * w.diff.taken, 0.01), `the ship is unhurt, and the bolt's damage lands on the one who fired it (${hers - hp(pir)})`);
  hid(w).fireMissile(pir, s);
  run(2);
  check(hp(s) < mine - 20 && s.warded, 'a missile goes through it');
  run(SPECIALS.ward.dur - 3.2);
  check(!s.warded && near(s.spCd, SPECIALS.ward.cd, 0.6), `it lasts ${SPECIALS.ward.dur} s, and the recharge is ${SPECIALS.ward.cd} s`);
  const now = hp(s);
  shoot();
  run(1.5);
  check(hp(s) < now, 'without it, bolts hit');
}

// ---- Morvak: Salvage Harpoon -------------------------------------------------------------------------

console.log('Salvage Harpoon (Morvak):');
{
  const H = SPECIALS.harpoon;
  let s = fly(me, R_MORVAK, C_FRIGATE);
  const friend = fly(pal, R_HELIOS, C_FIGHTER, 0, 200);
  put(s, ox, oy);
  me.selected = friend;
  press();
  check(s.spCd === 0 && w.specials.links.length === 0, 'it will not take a party member\'s ship');
  me.selected = null;
  put(friend, ox + 2500, oy);
  const off = npc(R_VEX, C_FIGHTER, ROLE_PIRATE, 500, 500);
  press();
  check(s.spCd === 0 && said(me, 'NO TARGET FOR THE HARPOON'), 'nor a hostile outside the 30-degree cone ahead (unless it is selected)');
  off.alive = false;
  // A merchant under way, selected: she is slowed, and (lighter than a frigate) reeled in.
  const m = npc(R_HELIOS, C_SHUTTLE, ROLE_MERCHANT, 300, 600, false, 0);
  m.dest = w.stations.reduce((a, b) => (b.y > a.y ? b : a));
  m.vy = topSpeed(m.def);
  // (A friendly one, selected, is not held: she asks the pilot what that was, as a stray shot's would.)
  me.selected = m;
  press();
  check(w.specials.links.length === 0 && s.spCd === 0 && me.strayHail?.ship === m, 'a friendly merchant, selected, is not held: she hails the pilot instead');
  w.answerStray(me, 0);
  // (One whose people count the pilot hostile is.)
  const helios = me.standing[R_HELIOS];
  me.standing[R_HELIOS] = -60;
  m.vy = topSpeed(m.def);
  run(1);
  const v0 = m.speed, g0 = gap(m, s);
  press();
  check(w.specials.links.length === 1 && w.specials.links[0].b === m && s.spT > 0, 'the harpoon holds the selected ship');
  check(m.grudge > 0.9 && m.provoked === 0, 'a lawful ship already hostile counts it as one hit toward her grudge');
  run(2);
  check(m.speed <= topSpeed(m.def) * (1 - H.slow) + 3 && v0 > topSpeed(m.def) * 0.7, `her top speed is cut ${H.slow * 100}% (${Math.round(v0)} to ${Math.round(m.speed)})`);
  run(2);
  check(gap(m, s) < g0 - 150, `and she, the lighter ship, is reeled toward the heavier (${Math.round(g0)} to ${Math.round(gap(m, s))})`);
  run(H.dur - 3.8);
  check(w.specials.links.length === 0 && near(s.spCd, H.cd, 0.6), `the tether lets go after ${H.dur} s; the recharge is ${H.cd} s`);
  run(4);
  check(m.speed > topSpeed(m.def) * 0.6, 'and she picks up speed again');
  me.standing[R_HELIOS] = helios;
  // From a fighter on a capital ship: the fighter is pulled in.
  for (const o of w.ships) if (!o.pilot) o.alive = false;
  s = fly(me, R_MORVAK, C_FIGHTER);
  put(s, ox, oy);
  const cap = npc(R_VEX, C_DESTROYER, ROLE_PIRATE, 60, 800, true, Math.PI / 2);
  const c0 = w.hullGap(cap, s), cx = cap.x, cy = cap.y;
  press();
  check(w.specials.links.length === 1 && w.specials.links[0].b === cap, 'with nothing selected it takes the nearest hostile in the cone ahead');
  run(H.dur - 0.5);
  check(w.hullGap(cap, s) < 120 && near(cap.x, cx, 5) && near(cap.y, cy, 5), `on a capital ship it is the fighter that is pulled in, close enough to board (${Math.round(c0)} to ${Math.round(w.hullGap(cap, s))})`);
}

// ---- Ixara: Swarm Call -------------------------------------------------------------------------------

console.log('Swarm Call (Ixara):');
{
  const W = SPECIALS.swarm;
  let s = fly(me, R_IXARA, C_FIGHTER);
  const friend = fly(pal, R_HELIOS, C_FIGHTER, 200, 0);
  put(s, ox, oy);
  const pir = npc(R_VEX, C_FRIGATE, ROLE_PIRATE, 0, 500), other = npc(R_VEX, C_FRIGATE, ROLE_PIRATE, 300, -300);
  const drones = (): Ship[] => w.ships.filter((o) => o.drone && o.alive && o.mother === me.ship);
  me.selected = pir;
  press();
  check(drones().length === W.drones, `a fighter launches ${W.drones} drones`);
  check(drones().every((d) => d.length < CLASSES[0].length && d.hullMax < CLASSES[0].hull && topSpeed(d.def) > topSpeed(CLASSES[0])), 'small, fragile and fast');
  const h0 = hp(pir), o0 = hp(other), f0 = hp(friend);
  // (The lowest she falls, not where she is at 8 s: the drones make a pass and break off to come round again,
  // and a frigate's shield is back by the time they do. Which moment of that the clock lands on is chance.)
  let low = h0;
  each = () => { low = Math.min(low, hp(pir)); };
  run(8);
  each = null;
  check(drones().every((d) => d.target === pir) && low < h0, `they fight the pilot's selected ship (it is down ${Math.round(h0 - low)} at the most)`);
  check(hp(other) === o0, 'and leave the other alone while it lives');
  check(hp(friend) === f0 && !w.hostile(drones()[0], friend) && !w.hostile(friend, drones()[0]), 'they are the party\'s own: no fire between them and a friend');
  me.selected = null;
  pir.alive = false;
  run(6);
  check(hp(other) < o0, 'with that gone, they turn on the nearest hostile');
  run(W.dur - 14.5);
  check(drones().length > 0, `they stay for ${W.dur} s`);
  run(1);
  check(drones().length === 0 && near(s.spCd, W.cd, 0.6) && shown.includes('gone'), `then they leave, and the recharge is ${W.cd} s`);
  // From a frigate, five; and docking sends them home.
  s = fly(me, R_IXARA, C_FRIGATE);
  put(s, ox, oy);
  press();
  check(drones().length === W.heavyDrones, `a frigate launches ${W.heavyDrones}`);
  me.docked = w.stations[0];
  run(0.1);
  check(drones().length === 0, 'they leave when their pilot docks');
  me.docked = null;
  run(0.1);
}

// ---- NPCs use theirs, with a tell first ----------------------------------------------------------------

console.log('NPC ships:');
{
  w.npcSpecials = true;
  const s = fly(me, R_HELIOS, C_FRIGATE);
  fly(pal, R_HELIOS, C_FIGHTER, 2500, 2500);
  put(s, ox, oy);
  const keep = (): void => { s.hull = s.hullMax; s.shield = s.shieldMax; };
  // (Her own point defence holds its fire: what happens to the raiders here is their own doing.)
  for (const m of s.mounts) m.cd = 1e9;
  // A Dreyne raider with her shields nearly gone.
  told.length = 0;
  shown.length = 0;
  const dr = npc(R_DREYNE, C_FRIGATE, ROLE_PIRATE, 0, 600, false);
  let tellAt = -1, fireAt = -1, t = 0;
  each = () => {
    keep();
    put(dr, ox, oy + 600);
    t += 1 / 60;
    if (tellAt < 0 && dr.spCharge >= 0) tellAt = t;
    if (fireAt < 0 && tellAt >= 0 && dr.spCharge < 0) fireAt = t;
    if (fireAt < 0) { dr.shield = Math.min(dr.shield, dr.shieldMax * 0.1); dr.hitT = 0; }
  };
  run(3);
  check(tellAt >= 0 && shown.includes('tell') && said(me, 'GILDED AEGIS'), 'a Dreyne raider low on shields winds up her aegis: a glow, a sound and a line to the pilot she is fighting');
  check(fireAt > tellAt && near(fireAt - tellAt, NPC_TELL, 0.1) && shown.indexOf('tell') < shown.indexOf('aegis'), `the tell comes first, ${NPC_TELL} s before it goes off`);
  check(dr.shield > dr.shieldMax * 0.9 && near(dr.spCd, SPECIALS.aegis.cd * NPC_RECHARGE - (t - fireAt), 0.3), `her shields are back (${Math.round(dr.shield)}/${dr.shieldMax}), and her recharge is ${NPC_RECHARGE}x a pilot's (${dr.spCd.toFixed(1)} s, ${(t - fireAt).toFixed(1)} s on)`);
  dr.alive = false;
  // An Ossar frigate with the pilot on her nose; an Ossar fighter never has the gun.
  told.length = 0;
  const of = npc(R_OSSAR, C_FIGHTER, ROLE_PIRATE, 0, 700, true, Math.PI);
  let charged = false;
  each = () => { keep(); put(s, ox, oy); of.target = s; if (of.spCharge >= 0) charged = true; };
  run(3);
  check(!charged, 'the strongest specials are not for light hulls: an Ossar fighter never charges a mass driver');
  of.alive = false;
  const og = npc(R_OSSAR, C_FRIGATE, ROLE_PIRATE, 0, 1400, true, Math.PI);
  let worst = 0, last = hp(s), chargeAt = -1, shotAt = -1;
  // (An NPC's slug is held to a share of its target's full health: it never kills from full.)
  const want = Math.min(SPECIALS.driver.dmg + SPECIALS.driver.perClass * og.cls, SPECIALS.driver.npcCap * (s.hullMax + s.shieldMax));
  t = 0;
  each = () => {
    worst = Math.max(worst, last - hp(s));
    if (shotAt < 0 && last - hp(s) > want * 0.6) shotAt = t;
    keep();
    put(s, ox, oy);
    last = hp(s);
    og.target = s;
    t += 1 / 60;
    if (chargeAt < 0 && og.spCharge >= 0) chargeAt = t;
  };
  run(4);
  check(chargeAt >= 0 && said(me, 'MASS DRIVER CHARGING'), 'an Ossar frigate with her target on her nose charges it, and says so');
  check(shotAt > chargeAt && near(shotAt - chargeAt, SPECIALS.driver.charge, 0.1) && near(worst, want, 3) && worst < hp(s), `${SPECIALS.driver.charge} s later the slug lands (${Math.round(worst)} damage: hard, but not a kill from full)`);
  og.alive = false;
  // A Helios raider closing on a pilot (one in a light hull: a raider keeps her distance from a frigate).
  told.length = 0;
  each = null;
  const lt = fly(me, R_HELIOS, C_FIGHTER);
  // One Helios captain in three is an ambusher who cloaks to close; the rest come on in plain sight.
  const raiders = [0, 1, 2].map(() => npc(R_HELIOS, C_FIGHTER, ROLE_PIRATE, 0, 1300, false, Math.PI));
  const hr = raiders.find((r) => r.inst.id % 3 === 0)!, plain = raiders.find((r) => r.inst.id % 3 !== 0)!;
  for (const r of raiders) if (r !== hr && r !== plain) r.alive = false;
  for (const r of [hr, plain]) r.cd1 = r.cd2 = 1e9;
  let seen = false, plainSeen = false;
  each = () => { lt.hull = lt.hullMax; put(lt, ox, oy); if (hr.cloaked) seen = true; if (plain.cloaked && plain.hull >= plain.hullMax * 0.35) plainSeen = true; };
  run(3);
  check(seen && said(me, 'VANISHES'), 'an ambusher among Helios raiders cloaks to close on her target, and the pilot is told she vanished');
  check(!plainSeen, 'the other raiders close in plain sight (one captain in three cloaks to close)');
  hr.alive = false;
  plain.alive = false;
  each = null;
  w.npcSpecials = false;
}

// ---- a guest's Z goes through the host, and the mirror shows it ------------------------------------------

console.log('In a session:');
{
  const DT = 1 / 60;
  let T = 0;
  const net = new MemoryNet({ latency: 40, jitter: 10, loss: 0.03 });
  const hostNow = (): number => T + 5000.25, EPOCH = 1234.5;
  const hw = new World(models, stacks, { multiplayer: true });
  hw.npcSpecials = false;
  hw.beatClock = () => (hostNow() - EPOCH) / BEAT_MS;
  const session = new HostSession(hw, net.host('SPECIAL'), { now: hostNow, epoch: () => EPOCH, hulls: [{ race: R_VEX, cls: C_FIGHTER }] });
  const gw = new World(models, stacks, { mirror: true });
  const gs = new GuestSession(gw, net.join(), { name: 'ADA', hull: 0, now: () => T + 777.5 });
  gw.beatClock = () => { const b = gs.hostBeatAt(T + 777.5); return Number.isFinite(b) ? b : null; };
  let gz = false, hz = false, sawGhost = false, sawBeam = false, sawRing = false, sawTether = false;
  let before: (() => void) | null = null;
  const step = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      for (let k = 0; k < 4; k++) { T += (DT * 1000) / 4; net.pump(T); }
      before?.();
      hw.beginFrame();
      session.before();
      hw.control(hw.host, { ...IDLE, special: hz });
      hw.update(DT / 2);
      hw.update(DT / 2);
      session.after(DT);
      gw.beginFrame();
      gs.before();
      gs.control({ ...IDLE, special: gz }, DT);
      gw.update(DT / 2);
      gw.update(DT / 2);
      if (gw.specials.ghosts.length) sawGhost = true;
      if (gw.specials.beams.length) sawBeam = true;
      if (gw.specials.rings.length) sawRing = true;
      if (gw.specials.links.some((l) => l.kind === 'tether')) sawTether = true;
    }
  };
  quiet(hw);
  step(1.5);
  session.launch();
  step(1);
  const ada = hw.pilots[1], hs = hw.host.ship;
  check(ada !== undefined && ada.ship.special.name === 'AMBUSH LUNGE' && gw.local.ship.special.name === 'AMBUSH LUNGE', 'a guest flies a Vex fighter');
  const [sx, sy] = openSpace(hw, 1500);
  put(hs, sx, sy);
  put(ada.ship, sx + 300, sy);
  before = () => { hs.hull = hs.hullMax; ada.ship.hull = ada.ship.hullMax; };
  step(1);
  // The guest taps Z.
  const x0 = ada.ship.x, y0 = ada.ship.y;
  gz = true;
  step(0.1);
  gz = false;
  step(0.6);
  const moved = Math.hypot(ada.ship.x - x0, ada.ship.y - y0);
  check(near(moved, SPECIALS.lunge.dist, 25), `the guest's Z is carried out by the host: their ship blinks ${Math.round(moved)} units`);
  check(gap(gw.local.ship, ada.ship) < 20 && sawGhost, `their mirror has the ship where the host does (${gap(gw.local.ship, ada.ship).toFixed(1)} off) and shows the afterimage`);
  check(near(gw.local.ship.spCd, ada.ship.spCd, 0.3) && gw.local.ship.spCd > SPECIALS.lunge.cd - 2, `and the recharge on their HUD is the host's (${gw.local.ship.spCd.toFixed(1)} s)`);
  // The host cloaks: the guest sees a friend's ghost. A raider cloaks: the guest sees nothing of her.
  hz = true;
  step(0.1);
  hz = false;
  step(0.5);
  const mh = gw.pilots[0].ship;
  check(hs.cloaked && mh.cloaked && gw.veiled(mh) === 1, 'the host cloaks, and the guest\'s mirror has them cloaked: a friend, drawn as a ghost');
  const raider = hw.makeShip(R_HELIOS, C_FIGHTER, ROLE_PIRATE);
  hid(hw).placeShip(raider, sx + 300, sy + 500, 0);
  raider.down.push('engines');
  raider.cd1 = raider.cd2 = 1e9;
  step(0.5);
  const mr = gw.shipByRef(raider.inst.id);
  check(mr !== null && gw.veiled(mr) === 0, 'a raider appears on the mirror');
  hw.specials.fire(raider);
  step(0.5);
  check(mr !== null && mr.cloaked && gw.veiled(mr) === 2, 'she cloaks, and the mirror hides her');
  raider.alive = false;
  // The guest in an Ossar fighter: holding Z charges and fires on the host; the mirror shows the beam.
  hid(hw).setPilotShip(ada, R_OSSAR, C_FIGHTER);
  put(ada.ship, sx + 300, sy);
  const prey = hw.makeShip(R_VEX, C_FRIGATE, ROLE_PIRATE);
  hid(hw).placeShip(prey, sx + 300, sy + 900, 0);
  put(prey, sx + 300, sy + 900);
  prey.down.push('engines');
  for (const m of prey.mounts) m.cd = 1e9;
  step(1);
  check(gw.local.ship.special.name === 'MASS DRIVER', 'the guest changes to an Ossar fighter, and the mirror has its special');
  const p0 = hp(prey);
  gz = true;
  step(0.5);
  check(ada.ship.spCharge > 0 && gw.local.ship.spCharge > 0, 'holding Z, the charge builds on the host and shows on the mirror');
  step(0.7);
  gz = false;
  step(0.4);
  check(hp(prey) < p0 - 100 && sawBeam, `the host fires it (${Math.round(p0 - hp(prey))} damage) and the mirror shows the slug`);
  // A harpoon and a pulse seen from the mirror.
  hid(hw).setPilotShip(hw.host, R_MORVAK, C_FRIGATE);
  put(hw.host.ship, sx, sy);
  hw.host.ship.heading = Math.atan2(prey.x - sx, prey.y - sy);
  step(0.5);
  hz = true;
  step(0.1);
  hz = false;
  step(0.5);
  check(hw.specials.links.some((l) => l.kind === 'tether') && sawTether, 'the host\'s harpoon tethers a raider, and the mirror has the tether between the same two ships');
  hid(hw).setPilotShip(hw.host, R_NADIR, C_FRIGATE);
  put(hw.host.ship, sx + 100, sy + 500);
  step(0.5);
  sawRing = false;
  const a0 = ada.ship.shield;
  hz = true;
  step(0.1);
  hz = false;
  step(0.5);
  check(sawRing && prey.shield === 0 && ada.ship.shield >= a0, 'the host\'s null pulse shows as a ring on the mirror, and spares the guest');
  // The rest, as the guest's mirror has them: a ward, an overcharged shield, spores on their target, drones.
  const hostAs = (race: number, cls: number): Ship => {
    hid(hw).setPilotShip(hw.host, race, cls);
    put(hw.host.ship, sx + 100, sy + 500);
    step(0.5);
    return hw.host.ship;
  };
  const tapHost = (): void => { hz = true; step(0.1); hz = false; step(0.5); };
  hostAs(R_KAELOS, C_FRIGATE);
  tapHost();
  check(hw.host.ship.warded && gw.pilots[0].ship.warded, 'the prism ward the host raises is up on the mirror');
  const dre = hostAs(R_DREYNE, C_FRIGATE);
  dre.shield = 5;
  tapHost();
  check(gw.pilots[0].ship.shield > gw.pilots[0].ship.shieldMax, `the aegis shows the host overcharged on the mirror (${gw.pilots[0].ship.shield}/${gw.pilots[0].ship.shieldMax})`);
  hostAs(R_THYREN, C_FIGHTER);
  tapHost();
  const mp = gw.shipByRef(prey.inst.id);
  check(hw.specials.links.some((l) => l.kind === 'spore' && l.b === prey) && gw.specials.links.some((l) => l.kind === 'spore' && l.b === mp && l.a === gw.pilots[0].ship), 'spores the host launches are on the same raider on the mirror');
  hostAs(R_IXARA, C_FRIGATE);
  tapHost();
  const md = gw.ships.filter((o) => o.drone && o.alive && o.mother === gw.pilots[0].ship);
  check(md.length === SPECIALS.swarm.heavyDrones && md.every((d) => d.length < CLASSES[0].length && d.hullMax === SPECIALS.swarm.hull), `the ${SPECIALS.swarm.heavyDrones} drones the host calls are ships on the mirror, drone-sized`);
  hw.host.docked = hw.stations[0];
  step(0.6);
  check(!gw.ships.some((o) => o.drone && o.alive), 'and are gone from it when the host docks');
  hw.host.docked = null;
  session.close();
}

console.log(failures === 0 ? 'OK: the specials do what the design says.' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
