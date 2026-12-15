import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { R_HELIOS } from '../../src/game/races';
import { K_AUTO, ROLE_PIRATE, World, type Controls, type Pilot, type Ship } from '../../src/game/world';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

export const fb = new FrameBuffer();
fb.resize(320, 180);
export const models = buildModels();
export const stacks = new StackRenderer(fb, new Camera());
export type Hidden = {
  raidTimer: number; distressTimer: number;
  spawnPirates(n: number, x: number, y: number, prey: Ship | null, classes?: number[]): Ship[];
  makeShip(race: number, cls: number, role: number): Ship;
  placeShip(s: Ship, x: number, y: number, heading: number): Ship;
  fireAuto(...a: unknown[]): void;
  damage(s: Ship, dmg: number, x: number, y: number, z: number, attacker: Ship | null, pen?: number, gunner?: Pilot | null, kind?: number): void;
  hear(pilot: Pilot, name: string, o?: unknown): void;
  tell(pilot: Pilot, text: string, color: number, from?: unknown): void;
};
export const hid = (w: World): Hidden => w as unknown as Hidden;
export const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
export const DT = 1 / 60;

export function openSpace(w: World): [number, number] {
  for (let y = 1500; y < 15000; y += 500)
    for (let x = 1500; x < 15000; x += 500) {
      if (w.sector.nebulaAt(x, y) > 20 || Math.hypot(x - w.gate.x, y - w.gate.y) < 3000) continue;
      if (w.stations.some((s) => Math.hypot(x - s.x, y - s.y) < 3000) || w.rocks.some((r) => Math.hypot(x - r.x, y - r.y) < 900)) continue;
      return [x, y];
    }
  throw new Error('no open space');
}
export const put = (s: Ship, x: number, y: number): void => { s.x = x; s.y = y; s.vx = s.vy = 0; s.angVel = 0; };

/** A pilot in a hull with auto turrets at a level, in open space, with every hook counting. */
export class Rig {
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
export const heal = (f: Ship): void => { f.hull = f.hullMax; f.shield = f.shieldMax; };
export const hold = (f: Ship, x: number, y: number): void => { put(f, x, y); heal(f); };


/**
 * A fighter on a fixed crossing path 190 astern of a freighter with auto turrets at `level` (mid range for turrets of
 * this reach): out and back along a line 300 wide at `speed` a second, the same path every seed. Over `seeds` seeds of
 * `seconds`: bolts fired and bolts that hit. (CROSS_SPEED sets the speed, for the tuning.)
 */
export function crossing(level: number, seeds: number, seconds = 24, first = 1, speed = Number(process.env.CROSS_SPEED ?? 90)): { shots: number; hits: number } {
  let shots = 0, hits = 0;
  for (let seed = first; seed < first + seeds; seed++) {
    const r = new Rig(3, level);
    for (let i = 0; i < seed * 7; i++) r.w.rnd();
    const f = r.foe(0, -150, -190);
    r.run(seconds, (t) => {
      const span = 300 / speed, u = (t % (2 * span)) / span, k = u < 1 ? u : 2 - u, dir = u < 1 ? 1 : -1;
      put(f, r.x - 150 + 300 * k, r.y - 190); f.vx = dir * speed; f.vy = 0; heal(f); f.target = r.s;
    });
    shots += r.shots; hits += r.autoHits();
  }
  return { shots, hits };
}
