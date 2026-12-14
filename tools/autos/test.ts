/**
 * Auto turrets (docs/turrets.md), each in a real World: they kill what attacks the pilot with no trigger
 * pulled, never touch a lawful ship, never start a fight, hold fire when they should, keep off capitals
 * until MK III, aim better by level, make no hit tick, and count one shot per bolt in the balance harness.
 *
 *   npm run test:autos
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { C_DESTROYER, C_FIGHTER, C_FREIGHTER, C_FRIGATE, C_TRANSPORT, R_HELIOS } from '../../src/game/races';
import { K_AUTO, ROLE_MERCHANT, ROLE_PATROL, ROLE_PIRATE, World, seatOf, type Controls, type Pilot, type Ship } from '../../src/game/world';
import { fight } from '../balance/fight';
import type { Scenario } from '../../src/game/scenarios';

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
  raidTimer: number; distressTimer: number;
  spawnPirates(n: number, x: number, y: number, prey: Ship | null, classes?: number[]): Ship[];
  makeShip(race: number, cls: number, role: number): Ship;
  placeShip(s: Ship, x: number, y: number, heading: number): Ship;
  fireAuto(...a: unknown[]): void;
  damage(s: Ship, dmg: number, x: number, y: number, z: number, attacker: Ship | null, pen?: number, gunner?: Pilot | null, kind?: number): void;
  hear(pilot: Pilot, name: string, o?: unknown): void;
  tell(pilot: Pilot, text: string, color: number, from?: unknown): void;
};
const hid = (w: World): Hidden => w as unknown as Hidden;
const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
const DT = 1 / 60;

function openSpace(w: World): [number, number] {
  for (let y = 1500; y < 15000; y += 500)
    for (let x = 1500; x < 15000; x += 500) {
      if (w.sector.nebulaAt(x, y) > 20 || Math.hypot(x - w.gate.x, y - w.gate.y) < 3000) continue;
      if (w.stations.some((s) => Math.hypot(x - s.x, y - s.y) < 3000) || w.rocks.some((r) => Math.hypot(x - r.x, y - r.y) < 900)) continue;
      return [x, y];
    }
  throw new Error('no open space');
}
const put = (s: Ship, x: number, y: number): void => { s.x = x; s.y = y; s.vx = s.vy = 0; s.angVel = 0; };

/** A pilot in a hull with auto turrets at a level, in open space, with every hook counting. */
class Rig {
  readonly w = new World(models, stacks);
  readonly p: Pilot;
  readonly x: number; readonly y: number;
  shots = 0; ticks = 0;
  hits: { to: Ship; kind: number; by: Ship | null }[] = [];
  told: string[] = [];
  constructor(cls: number, level: number, public fixedPlayer = true) {
    const w = this.w, h = hid(w);
    h.raidTimer = h.distressTimer = 1e9;
    for (const s of w.ships) if (!s.pilot) s.alive = false;
    this.p = w.host;
    this.p.credits = 1e9;
    w.buyShip(this.p, this.p.ship.race, cls);
    [this.x, this.y] = openSpace(w);
    this.s.heading = 0;
    put(this.s, this.x, this.y);
    this.s.setUpgrades([0, 0, 0, 0, level]);
    const fire = h.fireAuto, dmg = h.damage, hear = h.hear, tell = h.tell;
    h.fireAuto = (...a) => { this.shots++; return fire.apply(w, a); };
    h.damage = (s, d, x, y, z, att, pen, g, kind) => { this.hits.push({ to: s, kind: kind ?? 0, by: att }); return dmg.call(w, s, d, x, y, z, att, pen, g, kind); };
    h.hear = (pilot, name, o) => { if (name === 'hitTick') this.ticks++; return hear.call(w, pilot, name, o); };
    h.tell = (pilot, text, c, from) => { this.told.push(text); return tell.call(w, pilot, text, c, from); };
  }
  get s(): Ship { return this.p.ship; }
  autoHits(): number { return this.hits.filter((e) => e.kind === K_AUTO).length; }
  /** Run `seconds`, the player healed and held where they were, and `each` called before every step. */
  run(seconds: number, each?: (t: number) => void, fly: Partial<Controls> = {}, until?: () => boolean): void {
    const w = this.w;
    for (let i = 0; i < seconds * 60; i++) {
      w.beginFrame();
      if (this.fixedPlayer) { this.s.hull = this.s.hullMax; this.s.shield = this.s.shieldMax; put(this.s, this.x, this.y); }
      each?.(i * DT);
      for (const p of w.pilots) if (!p.auto) w.control(p, { ...IDLE, ...fly });
      w.update(DT);
      if (until?.()) return;
    }
  }
  /** An enemy of the pilot: a pirate of this class, fighting them, held at (dx, dy) from the ship. */
  foe(cls: number, dx: number, dy: number, race = R_HELIOS): Ship {
    const f = hid(this.w).makeShip(race, cls, ROLE_PIRATE);
    hid(this.w).placeShip(f, this.x + dx, this.y + dy, 0);
    f.target = this.s;
    return f;
  }
}
const heal = (f: Ship): void => { f.hull = f.hullMax; f.shield = f.shieldMax; };
const hold = (f: Ship, x: number, y: number): void => { put(f, x, y); heal(f); };

// ---------------------------------------------------------------------------------------------
console.log('Who they shoot:');
{
  // kills_astern: a weakened fighter (hull at 60%, no shield) holding station 300 astern and attacking a transport from behind dies to turrets alone.
  const r = new Rig(C_TRANSPORT, 2);
  const f = r.foe(C_FIGHTER, 0, -300);
  f.hull = f.hullMax * 0.6; f.shield = f.shieldMax = 0;
  r.run(240, () => { put(f, r.x, r.y - 300); f.target = r.s; }, {}, () => !f.alive);
  check(!f.alive && r.shots > 0 && r.autoHits() > 0, `kills_astern: a transport's MK II kills the fighter on its tail with the trigger never pulled (${r.shots} shots, ${r.autoHits()} hits)`);
}
{
  // no_lawful: at -50 standing, a trader and a patrol crossing the line of fire take nothing, and nothing is said.
  const r = new Rig(C_TRANSPORT, 3);
  r.p.standing[R_HELIOS] = -50;
  const f = r.foe(C_FIGHTER, 0, -260), trader = hid(r.w).makeShip(R_HELIOS, C_FREIGHTER, ROLE_MERCHANT), patrol = hid(r.w).makeShip(R_HELIOS, C_FRIGATE, ROLE_PATROL);
  hid(r.w).placeShip(trader, r.x + 85, r.y - 260, 0);
  hid(r.w).placeShip(patrol, r.x, r.y - 120, 0);
  const keep = (): void => { hold(f, r.x, r.y - 260); hold(trader, r.x + 85, r.y - 260); hold(patrol, r.x - 10, r.y - 120); f.target = r.s; };
  const standing = r.p.standing[R_HELIOS];
  r.run(60, keep);
  const lawful = (s: Ship): boolean => s === trader || s === patrol;
  check(r.hits.every((e) => !(lawful(e.to) && e.kind === K_AUTO)) && r.told.every((t) => !/WATCH YOUR FIRE|RETURNS FIRE/.test(t)) && r.p.standing[R_HELIOS] === standing,
    `no_lawful: at -50 standing a trader and a patrol in the line of fire are never hit, no WATCH YOUR FIRE or RETURNS FIRE, standing unchanged (${r.shots} shots at the pirate)`);
  // (And with the patrol out of the way the turrets do shoot the pirate beside the trader: the test is not vacuous.)
  patrol.alive = false;
  const before = r.shots;
  r.run(20, () => { hold(f, r.x, r.y - 260); hold(trader, r.x + 85, r.y - 260); f.target = r.s; });
  check(r.shots > before && r.hits.every((e) => !(e.to === trader && e.kind === K_AUTO)), `no_lawful: clear of the patrol the turrets fire at the pirate beside a Helios trader and never hit the trader (${r.shots - before} shots)`);
}
{
  // line_of_fire: a trader directly between the turrets and the attacker holds fire; moved aside, they fire.
  const r = new Rig(C_TRANSPORT, 2);
  const f = r.foe(C_FIGHTER, 0, -300), trader = hid(r.w).makeShip(R_HELIOS, C_FREIGHTER, ROLE_MERCHANT);
  hid(r.w).placeShip(trader, r.x, r.y - 150, 0);
  const keep = (): void => { hold(f, r.x, r.y - 300); hold(trader, r.x, r.y - 150); f.target = r.s; };
  r.run(20, keep);
  check(r.shots === 0 && r.hits.every((e) => !(e.to === trader && e.kind === K_AUTO)), `line_of_fire: a trader between the turrets and an attacking pirate is never hit and the turrets hold (${r.shots} shots)`);
  r.run(10, () => { hold(f, r.x, r.y - 300); hold(trader, r.x + 400, r.y + 400); f.target = r.s; });
  check(r.shots > 0, `line_of_fire: with the trader out of the way they fire (${r.shots} shots)`);
}
{
  // no_new_fights: a pirate that targets someone else, stalks, or has no target is never shot.
  const cases: [string, (f: Ship, r: Rig, other: Ship) => void][] = [
    ['has no target', (f) => { f.target = null; f.stalk = null; }],
    ['targets someone else', (f, _r, other) => { f.target = other; f.stalk = null; }],
    ['stalks the pilot', (f, r) => { f.target = null; f.stalk = r.s; }],
  ];
  for (const [what, set] of cases) {
    const r = new Rig(C_TRANSPORT, 3);
    const f = r.foe(C_FIGHTER, 0, -250), other = hid(r.w).makeShip(R_HELIOS, C_FREIGHTER, ROLE_MERCHANT);
    hid(r.w).placeShip(other, r.x + 900, r.y - 900, 0);
    r.run(25, () => { hold(f, r.x, r.y - 250); hold(other, r.x + 900, r.y - 900); set(f, r, other); });
    check(r.shots === 0 && r.hits.every((e) => e.kind !== K_AUTO), `no_new_fights: a pirate that ${what} is never shot (${r.shots} shots)`);
  }
}
{
  // hold_fire: docked, warping, jumping, cloaked, silent or in the tutorial, no turret shots; the control fires.
  const states: [string, (r: Rig) => void][] = [
    ['control (nothing)', () => undefined],
    ['docked', (r) => { r.p.docked = r.w.stations[0]; }],
    ['warping', (r) => { r.p.warp.phase = 2; }],
    ['jumping', (r) => { r.w.jump.phase = 2; }],
    ['cloaked', (r) => { r.s.race = R_HELIOS; r.s.spT = 99; }],
    ['silent', (r) => { r.s.down.push('weapons'); }],
    ['in the tutorial', (r) => { r.w.tutorial = new Proxy({}, { get: (_t, k) => (k === 'absorb' ? () => false : k === 'drone' ? null : () => undefined) }) as never; }],
  ];
  for (const [what, apply] of states) {
    const r = new Rig(C_TRANSPORT, 2);
    const f = r.foe(C_FIGHTER, 0, -250);
    apply(r);
    r.run(6, () => { hold(f, r.x, r.y - 250); f.target = r.s; });
    if (what.startsWith('control')) check(r.shots > 0, `hold_fire: ${what}: they fire (${r.shots} shots)`);
    else check(r.shots === 0, `hold_fire: ${what}: no turret shots (${r.shots})`);
  }
}
{
  // capitals: MK I and II never shoot a capital; MK III does, but only when nothing small is in reach; a frigate is shot at MK I.
  for (const level of [1, 2, 3]) {
    const r = new Rig(C_FREIGHTER, level);
    const d = r.foe(C_DESTROYER, 0, -300);
    r.run(15, () => { hold(d, r.x, r.y - 300); d.target = r.s; });
    check(level < 3 ? r.shots === 0 : r.shots > 0, `capitals: a destroyer alone at MK ${'I'.repeat(level)}: ${level < 3 ? 'never shot' : 'shot'} (${r.shots} shots)`);
  }
  {
    const r = new Rig(C_FREIGHTER, 3);
    const d = r.foe(C_DESTROYER, 0, -300), small = r.foe(C_FIGHTER, 100, -250);
    let capShots = 0;
    r.run(15, () => { hold(d, r.x, r.y - 300); hold(small, r.x + 100, r.y - 250); d.target = small.target = r.s; for (const m of r.s.autos) if (m.target === d) capShots++; });
    check(r.shots > 0 && capShots === 0, `capitals: at MK III a fighter in reach is shot, the destroyer beside it is not aimed at (${r.shots} shots)`);
  }
  {
    const r = new Rig(C_TRANSPORT, 1);
    const fr = r.foe(C_FRIGATE, 0, -250);
    r.run(15, () => { hold(fr, r.x, r.y - 250); fr.target = r.s; });
    check(r.shots > 0, `capitals: an enemy frigate is small and is shot at MK I (${r.shots} shots)`);
  }
}

// ---------------------------------------------------------------------------------------------
console.log('Aim and sound:');
{
  // aim_by_level: a fighter on a fixed crossing path at mid range; the hit rate rises with the level.
  const rate: number[] = [];
  for (const level of [1, 2, 3]) {
    let shots = 0, hits = 0;
    for (let seed = 1; seed <= 32; seed++) {
      const r = new Rig(C_FREIGHTER, level);
      for (let i = 0; i < seed * 7; i++) r.w.rnd();
      const f = r.foe(C_FIGHTER, -250, -300);
      const SPEED = 140;
      r.run(24, (t) => {
        // (Out and back along a line 300 astern, 500 wide, at a steady 140 a second: the same path every seed.)
        const span = 500 / SPEED, u = (t % (2 * span)) / span, k = u < 1 ? u : 2 - u, dir = u < 1 ? 1 : -1;
        put(f, r.x - 250 + 500 * k, r.y - 300); f.vx = dir * SPEED; f.vy = 0; heal(f); f.target = r.s;
      });
      shots += r.shots; hits += r.autoHits();
    }
    rate.push(hits / Math.max(1, shots));
    console.log(`      MK ${level}: ${hits} of ${shots} bolts hit (${(100 * hits / Math.max(1, shots)).toFixed(1)}%)`);
  }
  check(rate[0] < rate[1] && rate[1] < rate[2], `aim_by_level: the hit rate rises MK I ${(rate[0] * 100).toFixed(1)}% < MK II ${(rate[1] * 100).toFixed(1)}% < MK III ${(rate[2] * 100).toFixed(1)}%`);
}
{
  // no_tick: an auto turret's hits make no hit tick; the trigger's still do.
  const r = new Rig(C_TRANSPORT, 3);
  const f = r.foe(C_FIGHTER, 0, -250);
  r.run(20, () => { hold(f, r.x, r.y - 250); f.target = r.s; });
  check(r.autoHits() > 0 && r.ticks === 0, `no_tick: ${r.autoHits()} turret hits, ${r.ticks} hit ticks`);
  const g = new Rig(C_FIGHTER, 0);
  const t = g.foe(C_FIGHTER, 0, 250);
  g.run(10, () => { hold(t, g.x, g.y + 250); t.target = g.s; g.p.selected = t; }, { fire: true, aimX: g.x, aimY: g.y + 250, aimValid: true });
  check(g.hits.some((e) => e.kind !== K_AUTO && e.to === t) && g.ticks > 0, `no_tick: a trigger-fired hit still ticks (${g.ticks} ticks)`);
}
{
  // shots_equal_bolts: the balance harness counts one shot per auto bolt.
  const sc: Scenario = { key: 'autos-test', name: 'AUTOS TEST', a: [{ cls: C_TRANSPORT, pilot: true }], b: [C_FIGHTER], limit: 60 };
  let pushed = 0;
  const f = fight(sc, 3, {
    fit: (s) => s.setUpgrades([0, 0, 0, 0, 2]),
    setup: (w) => { const push = w.bolts.push.bind(w.bolts); w.bolts.push = (...b) => { pushed += b.filter((x) => x.k === K_AUTO).length; return push(...b); }; },
  });
  check(pushed > 0 && f.autoShots[0] === pushed && f.shots[0] >= f.autoShots[0], `shots_equal_bolts: fight() counts ${f.autoShots[0]} auto shots for ${pushed} K_AUTO bolts (${f.shots[0]} shots in all)`);
}

{
  // A crewed frigate: a friend takes the point-defence seat; the auto turrets stay the host's, never a gunner's.
  const r = new Rig(C_FRIGATE, 2);
  const ann = r.w.addPilot({ name: 'ANN', race: r.s.race });
  put(ann.ship, r.x + r.s.rad + ann.ship.rad + 30, r.y);
  r.run(0.2);
  r.w.joinCrew(ann, r.s);
  const f = r.foe(C_FIGHTER, 0, -250);
  r.run(10, () => { hold(f, r.x, r.y - 250); f.target = r.s; put(ann.ship, r.x, r.y); });
  check(seatOf(ann) !== null && r.s.autos.length === 2 && r.shots > 0 && r.s.mounts.length === 3, `a crewed frigate keeps firing her auto turrets under the host's control (${r.shots} shots, a gunner aboard)`);
}
{
  // An old 4-line array (a save, a keep.ts import, a P message) keeps the other four levels and gives turrets 0; a 5-line array on a fighter clamps to 0.
  const r = new Rig(C_TRANSPORT, 2);
  r.s.setUpgrades([1, 2, 3, 2]);
  check(JSON.stringify(r.s.upgrades) === '[1,2,3,2,0]' && r.s.autos.length === 0, 'a 4-line upgrade array keeps its other four levels and gives turrets 0');
  const g = new Rig(C_FIGHTER, 3);
  check(g.s.upgrades[4] === 0 && g.s.autos.length === 0, 'a fighter given turrets MK III clamps to 0');
}

console.log(failures ? `\n${failures} FAILED` : '\nOK: auto turrets shoot what fights the pilot, only that, and keep time.');
process.exit(failures ? 1 : 0);
