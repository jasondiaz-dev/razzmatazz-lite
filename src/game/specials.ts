/**
 * Race specials (docs/specials.md). Every race builds one device into its ships, and a ship has her
 * race's: a pilot uses it with Z (a captured ship of another race brings that race's), and NPC ships
 * use theirs by simple rules, always with a tell first.
 *
 * The numbers are all in SPECIALS. The Specials object beside a World carries them out: what a ship
 * has in use or recharging is on the Ship (spCd, spT, spCharge); what joins two ships (a harpoon's
 * tether, latched spores) is a Link here; what only shows (rings, beams, afterimages) is here too.
 *
 * In a session the host runs every special. Whatever has to be seen or heard goes through `emit`:
 * the host shows it at once and sends the same few numbers to its guests, whose mirrors show it with
 * the same code (`show`). Who is cloaked, warded or charging travels with each ship's snapshot, and
 * drones are ordinary ships.
 */
import { CLASSES, C_FIGHTER, C_FRIGATE, RACES, R_DREYNE, R_HELIOS, R_IXARA, R_KAELOS, R_MORVAK, R_NADIR, R_OSSAR, R_THYREN, R_VEX, topSpeed, type ClassDef } from './races';
import { makeInstance, type StackInstance } from '../render/stack';
import { hex } from '../render/color';
import { TAU, wrapAngle } from '../core/math';
import { sfx, type SfxName, type SfxOpts } from '../audio/sound';
import type { Bolt, Pilot, Rock, Ship, World } from './world';

const DEG = Math.PI / 180;

/**
 * Every special's numbers, by its key. `dur` is how long it lasts once used (0: it is over at once)
 * and `cd` the recharge, which starts when it ends; `heavy` ones NPCs only carry on frigates and up.
 */
export const SPECIALS = {
  veil: {
    race: R_HELIOS, name: 'SOLAR VEIL', line: 'CLOAK FOR 10 S: NOTHING CAN SEE OR LOCK YOU', dur: 10, cd: 45, heavy: false,
    /** Others see a heat shimmer inside this distance. An NPC cloaks below this share of her hull. */
    shimmer: 160, npcHull: 0.35,
  },
  pulse: {
    race: R_NADIR, name: 'NULL PULSE', line: 'EMP: SHIPS WITHIN 650 LOSE THEIR SHIELDS FOR 5 S', dur: 0, cd: 40, heavy: true,
    /** The blast's radius, and the seconds a ship caught in it cannot recharge her shields. */
    radius: 650, down: 5,
  },
  driver: {
    race: R_OSSAR, name: 'MASS DRIVER', line: 'HOLD Z TO CHARGE: A RAIL SLUG ALONG THE NOSE', dur: 0, cd: 25, heavy: true,
    /** Seconds of charge, the slug's reach, its damage (plus so much a hull class) and the share of it that ignores shields. */
    charge: 0.8, range: 3000, dmg: 180, perClass: 60, pen: 0.5,
    /** An NPC fires with her target this close to the nose and inside this range; her slug does at most this share of the target's full health. */
    npcAngle: 3 * DEG, npcRange: 2500, npcCap: 0.6,
  },
  aegis: {
    race: R_DREYNE, name: 'GILDED AEGIS', line: 'SHIELDS FULL AT ONCE, AND 25% OVER FOR A WHILE', dur: 0, cd: 30, heavy: false,
    /** The overcharge (a share of full shields), the seconds it takes to bleed away, and the shield level an NPC uses it below. */
    over: 0.25, bleed: 5, npcShield: 0.25,
  },
  lunge: {
    race: R_VEX, name: 'AMBUSH LUNGE', line: 'BLINK 500 AHEAD, THEN DOUBLE GUN DAMAGE FOR 3 S', dur: 0, cd: 20, heavy: false,
    /** How far the blink goes, how long the guns hit harder after it and by how much; an NPC blinks to close a gap this wide. */
    dist: 500, buff: 3, mul: 2, npcGap: 900,
  },
  spores: {
    race: R_THYREN, name: 'LEECH SPORES', line: 'SIX SEEKERS DRAIN HOSTILE HULLS AND MEND YOURS', dur: 6, cd: 35, heavy: false,
    /** Spores a pilot launches, over how many targets, how far out. */
    count: 6, targets: 3, range: 900,
    /** Spores an NPC launches from a light hull, and from a frigate up (six on one pilot would be 288 hull straight through her shields). */
    npcCount: 1, npcHeavyCount: 2,
    /** Hull a second each drains, the share of it that mends the launcher, how fast they fly, and the hull an NPC launches below. */
    drain: 8, heal: 0.5, speed: 320, npcHull: 0.7,
  },
  ward: {
    race: R_KAELOS, name: 'PRISM WARD', line: 'FOR 4 S BOLTS BOUNCE BACK AT WHOEVER FIRED THEM', dur: 4, cd: 30, heavy: false,
    /** An NPC raises it with this many bolts about to hit; a bolt bounces between wards this often at most. */
    npcBolts: 3, bounces: 3,
  },
  harpoon: {
    race: R_MORVAK, name: 'SALVAGE HARPOON', line: 'TETHER A SHIP: SHE SLOWS, THE LIGHTER IS REELED IN', dur: 6, cd: 30, heavy: false,
    /** Reach, the cone ahead a target is looked for in, the cut to the target's top speed, the reel's speed, the gap it stops at, and the length it snaps at. */
    range: 1200, cone: 30 * DEG, slow: 0.7, reel: 150, rest: 30, snap: 1900,
  },
  swarm: {
    race: R_IXARA, name: 'SWARM CALL', line: 'DRONE FIGHTERS LAUNCH AND FIGHT FOR YOU FOR 25 S', dur: 25, cd: 60, heavy: true,
    /** Drones launched (from a frigate up), and what a drone is: a fighter at this scale, with this hull and shield. */
    drones: 3, heavyDrones: 5, size: 0.62, hull: 14, shield: 6,
  },
};
/** NPC ships recharge this much slower, and show their tell for this long before the special goes off. */
export const NPC_RECHARGE = 1.5, NPC_TELL = 0.6;

export type SpecialKey = keyof typeof SPECIALS;
export interface SpecialDef { key: SpecialKey; race: number; name: string; line: string; dur: number; cd: number; heavy: boolean }

const BY_RACE: SpecialDef[] = [];
for (const key of Object.keys(SPECIALS) as SpecialKey[]) BY_RACE[SPECIALS[key].race] = Object.assign(SPECIALS[key], { key });

/** A race's special (the table's own entry, so a tuned number is the one used). */
export function specialOf(race: number): SpecialDef {
  return BY_RACE[race] ?? BY_RACE[R_HELIOS];
}

/** A swarm drone's handling: a fighter's, lighter and quicker, with no launcher. */
const DRONE_DEF: ClassDef = { ...CLASSES[C_FIGHTER], name: 'DRONE', accel: 235, turn: 3.8, hull: SPECIALS.swarm.hull, shield: SPECIALS.swarm.shield, gunDmg: 5, missiles: 0, cargo: 0 };

/** Turn a new fighter into a swarm drone: smaller, fragile, quick (the host on launching one, a mirror on being told of one). */
export function makeDrone(s: Ship): void {
  const k = SPECIALS.swarm.size;
  s.drone = true;
  s.def = DRONE_DEF;
  s.scale *= k;
  s.inst.scale = s.scale;
  s.length *= k;
  s.half *= k;
  s.rad = Math.max(3, s.rad * k);
  s.hullMax = s.hull = DRONE_DEF.hull;
  s.shieldMax = s.shield = DRONE_DEF.shield;
}

/** What joins two ships for a while: a harpoon's tether from `a` to `b`, or `n` of `a`'s spores on `b` (in flight for `fly` more seconds, then draining for `t`). */
export interface Link { kind: 'tether' | 'spore'; a: Ship; b: Ship; t: number; n: number; fly: number; flyDur: number }
/** A ring on the flight plane growing (or closing) from r0 to r1. */
export interface Ring { x: number; y: number; r0: number; r1: number; t: number; dur: number; color: number }
/** A line that fades: the mass driver's slug. */
export interface Beam { x0: number; y0: number; x1: number; y1: number; t: number; dur: number; core: number; glow: number }
/** A blink's afterimage: a see-through copy of the hull where it was. */
export interface Ghost { inst: StackInstance; t: number; dur: number; a: number }

/** What the specials need of a World that is not its public face. */
export interface SpecialHooks {
  damage(s: Ship, dmg: number, x: number, y: number, z: number, attacker: Ship | null, pen?: number): void;
  damageRock(r: Rock, dmg: number, byPilot: boolean): void;
  /** Take hull straight off a ship (no shields in the way); returns what was taken. */
  leech(s: Ship, amount: number, by: Ship): number;
  /** One hit's worth of a lawful ship's grudge against a pilot. */
  grief(s: Ship, by: Pilot, dmg: number): void;
  sheltered(s: Ship): boolean;
  canHit(owner: Ship, s: Ship): boolean;
  hullDist(s: Ship, x: number, y: number): number;
  nearestHostile(s: Ship, range: number): Ship | null;
  hear(pilot: Pilot, name: SfxName, o?: SfxOpts): void;
  toWorld(s: Ship, lx: number, ly: number, lz: number, out: { x: number; y: number; z: number }): void;
  /** Launch drone `k` of `n` from a ship. */
  drone(owner: Ship, k: number, n: number): Ship;
  /** The gate's posts where they cross the flight plane: x, y, radius for each. */
  posts(): number[];
}

const ramp = (...c: number[]): Uint32Array => Uint32Array.from(c.map(hex));
const HEAT = ramp(0xffffff, 0xfff0c0, 0xf2c14e, 0xb0803a, 0x5a4a3a);
const NULL = ramp(0xffffff, 0xe8e4ff, 0xb8b4cc, 0x7a70b0, 0x40386a);
const RAIL = ramp(0xffffff, 0xc8fbff, 0x4ad8e0, 0x2a8aa0, 0x1a4a5a);
const GILT = ramp(0xffffff, 0xfff6c8, 0xf0e2c0, 0xf2c14e, 0x8a6a2a);
const FANG = ramp(0xffffff, 0xffc0c8, 0xff5f6e, 0xb03048, 0x5a2030);
const SPORE = ramp(0xf0ffe0, 0xb8ff8a, 0x6fe05a, 0x3a9a3a, 0x1f5a2a);
const PRISM = ramp(0xffffff, 0xd8e8ff, 0x8ab4ff, 0x5a7ad8, 0x30408a);
const RUST = ramp(0xffffff, 0xffd0a0, 0xe0743a, 0x9a4a2a, 0x50302a);
const HIVE = ramp(0xffffff, 0xd8fff4, 0x9ae8d8, 0x4aa898, 0x2a5a58);
const RAMPS: Record<SpecialKey, Uint32Array> = { veil: HEAT, pulse: NULL, driver: RAIL, aegis: GILT, lunge: FANG, spores: SPORE, ward: PRISM, harpoon: RUST, swarm: HIVE };
const ORANGE = hex(0xff7a3a), RED = hex(0xff5d5d);

export class Specials {
  readonly links: Link[] = [];
  readonly rings: Ring[] = [];
  readonly beams: Beam[] = [];
  readonly ghosts: Ghost[] = [];
  private tmp = { x: 0, y: 0, z: 0 };

  constructor(private w: World, private h: SpecialHooks) {}

  /** A new sector: nothing of the old one's is left. */
  reset(): void {
    this.links.length = 0;
    this.rings.length = 0;
    this.beams.length = 0;
    this.ghosts.length = 0;
  }

  /** A ship is gone from the world: nothing stays tied to her. */
  forget(s: Ship): void {
    for (let i = this.links.length - 1; i >= 0; i--) if (this.links[i].a === s || this.links[i].b === s) this.links.splice(i, 1);
  }

  // ---- using one ---------------------------------------------------------------------------

  /** Whether a pilot is where a special can be used: in flight, not docked, landed, boarding, warping or jumping. */
  private free(pilot: Pilot): boolean {
    const s = pilot.ship;
    return s.alive && !s.stowed && !pilot.berthed && !this.w.jumping(pilot) && pilot.warp.phase === 0;
  }

  private note(pilot: Pilot, text: string): void {
    if (this.w.time - pilot.spSaid < 2) return;
    pilot.spSaid = this.w.time;
    this.w.tell(pilot, text, ORANGE);
  }

  /** A pilot pressed Z. The mass driver starts to charge (letting go early drops it); the rest go off at once. */
  press(pilot: Pilot): void {
    const s = pilot.ship, def = specialOf(s.race);
    if (!this.free(pilot) || s.spCharge >= 0 || (s.spT > 0 && def.dur > 0)) return;
    if (s.spCd > 0) { this.note(pilot, `${def.name} RECHARGING (${Math.ceil(s.spCd)} S)`); return; }
    if (def.key === 'driver') {
      s.spCharge = 0;
      this.emit('charge', s.inst.id);
      return;
    }
    this.fire(s);
  }

  /** Set a ship's special off, if it has something to act on. The recharge is spent only if it did. */
  fire(s: Ship): boolean {
    const def = specialOf(s.race);
    let ok = false;
    switch (def.key) {
      case 'veil': ok = this.veil(s); break;
      case 'pulse': ok = this.pulse(s); break;
      case 'driver': ok = this.drive(s); break;
      case 'aegis': ok = this.aegis(s); break;
      case 'lunge': ok = this.lunge(s); break;
      case 'spores': ok = this.spores(s); break;
      case 'ward': ok = this.ward(s); break;
      case 'harpoon': ok = this.harpoon(s); break;
      case 'swarm': ok = this.swarm(s); break;
    }
    if (ok) s.spCd = def.cd * (s.pilot ? 1 : NPC_RECHARGE);
    return ok;
  }

  /**
   * Whether a special used by `owner` leaves ship `o` alone: a pilot's never touches the party nor a friendly lawful
   * ship (World.spares: her shots go through those too), an NPC's touches only what it is hostile to.
   */
  private spared(owner: Ship, o: Ship): boolean {
    if (o === owner || this.h.sheltered(o)) return true;
    const p = owner.pilot ?? owner.mother?.pilot;
    if (p) return !!(o.pilot ?? o.mother?.pilot) || this.w.spares(p, o);
    return !this.w.hostile(owner, o);
  }

  /** A line for the pilots an NPC's special is meant for: those she is hostile to or hunting, near enough to care. */
  private warn(s: Ship, text: string): void {
    for (const q of this.w.pilots) {
      const p = q.ship;
      if (!p.alive || q.berthed || Math.hypot(p.x - s.x, p.y - s.y) > 2600) continue;
      if (s.target === p || this.w.hostile(s, p)) this.w.tell(q, text, hex(RACES[s.race].color));
    }
  }

  // ---- Helios: Solar Veil

  private veil(s: Ship): boolean {
    s.spT = SPECIALS.veil.dur;
    if (s.pilot) this.w.tell(s.pilot, 'SOLAR VEIL - NOTHING CAN SEE YOU', hex(RACES[s.race].color));
    else this.warn(s, `${s.label} VANISHES`);
    this.lose(s);
    this.emit('veil', s.inst.id, 1);
    return true;
  }

  /** A ship has cloaked: whatever was chasing her, locked on her or homing on her has lost her. */
  private lose(s: Ship): void {
    const w = this.w;
    for (const o of w.ships) {
      if (o.target === s) o.target = null;
      if (o.stalk === s) o.stalk = null;
      for (const m of o.mounts) if (m.target === s) m.target = null;
      for (const m of o.autos) if (m.target === s) m.target = null;
    }
    for (const b of w.bolts) if (b.target === s) b.target = null;
    for (const q of w.pilots) {
      if (q.ship === s) continue;
      if (q.lock === s) this.h.hear(q, 'lockLost');
      if (q.lockOn === s) { q.lockOn = null; q.lockT = 0; q.lock = null; }
      if (q.selected === s && w.veiled(s) === 2) q.selected = null;
    }
  }

  // ---- Nadir: Null Pulse

  private pulse(s: Ship): boolean {
    const w = this.w, P = SPECIALS.pulse, by = s.pilot;
    let n = 0;
    for (const o of w.ships) {
      if (!o.alive || o.stowed || this.spared(s, o) || this.h.hullDist(o, s.x, s.y) > P.radius) continue;
      if (o.pilot && o.shield > 0) { this.h.hear(o.pilot, 'shieldDown'); w.tell(o.pilot, 'NULL PULSE - SHIELDS DOWN', RED); }
      o.shield = 0;
      o.shieldDelay = Math.max(o.shieldDelay, P.down);
      o.hitT = 0;
      n++;
      // A lawful ship takes it as one shot fired at her.
      if (by && !o.pilot && !o.mother) this.h.grief(o, by, 0);
      if (!o.pilot && o.target === null && !s.cloaked && w.hostile(o, s)) o.target = s;
    }
    if (by) w.tell(by, n ? `NULL PULSE: ${n} SHIP${n > 1 ? 'S' : ''} WITHOUT SHIELDS` : 'NULL PULSE: NOTHING IN THE BLAST', hex(RACES[s.race].color));
    this.emit('pulse', s.inst.id, Math.round(s.x), Math.round(s.y), P.radius);
    return true;
  }

  // ---- Ossar: Mass Driver

  private drive(s: Ship): boolean {
    const w = this.w, D = SPECIALS.driver;
    const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    const x0 = s.x + fx * (s.half + s.rad), y0 = s.y + fy * (s.half + s.rad);
    // The first thing on the line: a ship the slug may hit, or a rock in the way.
    let best = D.range, hit: Ship | null = null, rock: Rock | null = null;
    // (A pilot's slug goes through a friendly lawful ship, as her shots do: the nearest one on the line hails her.)
    let friend: Ship | null = null, friendAt = Infinity;
    for (const o of w.ships) {
      if (o.stowed) continue;
      const may = this.h.canHit(s, o), mate = !may && o.alive && !!s.pilot && w.spares(s.pilot, o);
      if (!may && !mate) continue;
      const dx = o.x - x0, dy = o.y - y0, along = dx * fx + dy * fy, reach = o.half + o.rad;
      if (along < -reach || along - reach > best || Math.abs(dx * fy - dy * fx) > reach) continue;
      for (let t = Math.max(0, along - reach); t <= Math.min(best, along + reach); t += 2) {
        if (this.h.hullDist(o, x0 + fx * t, y0 + fy * t) > 0) continue;
        if (may) { best = t; hit = o; } else if (t < friendAt) { friendAt = t; friend = o; }
        break;
      }
    }
    for (const r of w.rocks) {
      if (!r.alive) continue;
      const dx = r.x - x0, dy = r.y - y0, along = dx * fx + dy * fy, off = Math.abs(dx * fy - dy * fx);
      if (off >= r.r || along < 0) continue;
      const t = Math.max(0, along - Math.sqrt(r.r * r.r - off * off));
      if (t < best) { best = t; hit = null; rock = r; }
    }
    if (friend && s.pilot && friendAt <= best) w.strayAt(s.pilot, friend);
    const x1 = x0 + fx * best, y1 = y0 + fy * best;
    // (Shown first: the hit may be the end of her.)
    this.emit('drive', s.inst.id, Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), hit || rock ? 1 : 0);
    let dmg = D.dmg + D.perClass * s.cls;
    // An NPC's slug never takes a ship from full health in one shot (a frigate's would kill any light
    // hull outright): it hurts, and the pilot gets to answer. A pilot's own slug is not held back.
    if (hit && !s.pilot) dmg = Math.min(dmg, D.npcCap * (hit.hullMax + hit.shieldMax));
    if (hit) this.h.damage(hit, dmg, x1, y1, hit.z, s, D.pen);
    else if (rock) this.h.damageRock(rock, dmg, s.pilot !== null);
    // The gun kicks.
    const kick = Math.min(60, 2400 / Math.max(20, s.length));
    s.vx -= fx * kick;
    s.vy -= fy * kick;
    return true;
  }

  // ---- Dreyne: Gilded Aegis

  private aegis(s: Ship): boolean {
    const A = SPECIALS.aegis;
    if (s.shieldMax <= 0) {
      if (s.pilot) this.note(s.pilot, 'NO SHIELD GENERATOR LEFT TO CHARGE');
      return false;
    }
    s.shield = s.shieldMax * (1 + A.over);
    s.shieldDelay = 0;
    s.spT = A.bleed;
    if (s.pilot) this.w.tell(s.pilot, 'GILDED AEGIS - SHIELDS OVERCHARGED', hex(RACES[s.race].color));
    this.emit('aegis', s.inst.id);
    return true;
  }

  // ---- Vex: Ambush Lunge

  /** Whether a ship could sit at (x, y): clear of every hull, rock, station and gate post, and inside the sector. */
  private clear(s: Ship, x: number, y: number): boolean {
    const w = this.w, pad = s.half + 6;
    if (x < 150 || y < 150 || x > w.span - 150 || y > w.span - 150) return false;
    for (const list of [w.ships, w.wrecks])
      for (const o of list) if (o !== s && o.alive && !o.stowed && this.h.hullDist(o, x, y) < pad) return false;
    for (const r of w.rocks) if (r.alive && Math.hypot(r.x - x, r.y - y) < r.r + pad) return false;
    for (const st of w.stations) {
      if (st.hidden) continue;
      // (A ship already in among a station's arms may blink out of them, not further in.)
      const d = Math.hypot(st.x - x, st.y - y);
      if (d < st.inst.model.radius * st.inst.scale * 0.55 + pad && d < Math.hypot(st.x - s.x, st.y - s.y)) return false;
    }
    const g = this.h.posts();
    for (let i = 0; i < g.length; i += 3) if (Math.hypot(g[i] - x, g[i + 1] - y) < g[i + 2] + pad) return false;
    return true;
  }

  private lunge(s: Ship): boolean {
    const L = SPECIALS.lunge, fx = Math.sin(s.heading), fy = Math.cos(s.heading);
    // The full distance if there is room at the end of it, else the furthest clear spot short of it.
    let d = L.dist;
    while (d >= 40 && !this.clear(s, s.x + fx * d, s.y + fy * d)) d -= 10;
    if (d < 40) {
      if (s.pilot) this.note(s.pilot, 'NO ROOM AHEAD TO LUNGE');
      return false;
    }
    const x0 = s.x, y0 = s.y;
    s.x += fx * d;
    s.y += fy * d;
    s.inst.x = s.x;
    s.inst.y = s.y;
    s.spT = L.buff;
    if (s.pilot) this.w.tell(s.pilot, 'AMBUSH LUNGE - GUNS HIT DOUBLE', hex(RACES[s.race].color));
    this.emit('lunge', s.inst.id, Math.round(x0), Math.round(y0), Math.round(s.x), Math.round(s.y));
    return true;
  }

  // ---- Thyren: Leech Spores

  private spores(s: Ship): boolean {
    const w = this.w, S = SPECIALS.spores;
    const near: { o: Ship; d: number }[] = [];
    for (const o of w.ships) {
      if (!o.alive || o.stowed || o.cloaked || !w.hostile(s, o) || this.h.sheltered(o)) continue;
      const d = this.h.hullDist(o, s.x, s.y);
      if (d < S.range) near.push({ o, d });
    }
    if (!near.length) {
      if (s.pilot) this.note(s.pilot, 'NO HOSTILE IN SPORE RANGE');
      return false;
    }
    near.sort((a, b) => a.d - b.d);
    const total = s.pilot ? S.count : s.cls >= C_FRIGATE ? S.npcHeavyCount : S.npcCount, k = Math.min(S.targets, near.length, total);
    let fly = 0;
    for (let i = 0; i < k; i++) {
      // The nearest take what does not divide evenly.
      const n = Math.floor(total / k) + (i < total % k ? 1 : 0), t = Math.max(0.15, near[i].d / S.speed);
      fly = Math.max(fly, t);
      this.emit('spore', s.inst.id, near[i].o.inst.id, n, Math.round(t * 100), Math.round(S.dur * 100));
    }
    s.spT = S.dur + fly;
    if (s.pilot) w.tell(s.pilot, `LEECH SPORES AWAY: ${k} TARGET${k > 1 ? 'S' : ''}`, hex(RACES[s.race].color));
    return true;
  }

  /** Flares thrown out by a jink: spores still in flight toward the ship may lose her. */
  shake(p: Ship): void {
    let lost = 0;
    for (let i = this.links.length - 1; i >= 0; i--) {
      const l = this.links[i];
      if (l.kind !== 'spore' || l.b !== p || l.fly <= 0 || this.w.rnd() >= 0.8) continue;
      lost += l.n;
      this.emit('unlink', l.a.inst.id, l.b.inst.id, 1);
    }
    if (lost && p.pilot) this.w.tell(p.pilot, `${lost} SPORE${lost > 1 ? 'S' : ''} DECOYED`, hex(0x6ff3ff));
  }

  // ---- Kaelos: Prism Ward

  private ward(s: Ship): boolean {
    s.spT = SPECIALS.ward.dur;
    if (s.pilot) this.w.tell(s.pilot, 'PRISM WARD - BOLTS BOUNCE BACK', hex(RACES[s.race].color));
    this.emit('ward', s.inst.id);
    return true;
  }

  /**
   * A bolt has struck a warded ship (the caller removes it): it goes back at whoever fired it, with
   * its damage, as a shot of the warded ship's. A mirror only shows the flash: the host sends the shot.
   */
  reflect(b: Bolt, s: Ship): void {
    const w = this.w;
    this.show('reflect', [b.x, b.y]);
    if (w.mirror || (b.bounce ?? 0) >= SPECIALS.ward.bounces) return;
    const from = b.owner, sp = Math.hypot(b.vx, b.vy) || 1;
    let ax = -b.vx / sp, ay = -b.vy / sp, far = sp * 0.9;
    if (from.alive) {
      const dx = from.x - b.x, dy = from.y - b.y, d = Math.hypot(dx, dy) || 1;
      ax = dx / d;
      ay = dy / d;
      far = d + from.half + 60;
    }
    w.bolts.push({
      x: b.x, y: b.y, z: b.z, vx: ax * sp, vy: ay * sp, vz: 0, life: Math.min(3, far / sp), dmg: b.dmg, pen: b.pen, thick: b.thick, len: b.len,
      owner: s, core: b.core, glow: b.glow, missile: null, target: null, k: 6, back: from, bounce: (b.bounce ?? 0) + 1,
    });
  }

  // ---- Morvak: Salvage Harpoon

  private harpoon(s: Ship): boolean {
    const w = this.w, H = SPECIALS.harpoon, pilot = s.pilot;
    const ok = (o: Ship | null): o is Ship =>
      !!o && o !== s && o.alive && !o.stowed && !o.cloaked && w.ships.includes(o) && !this.h.sheltered(o) && !(pilot && (o.pilot ?? o.mother?.pilot))
      && this.h.hullDist(o, s.x, s.y) < H.range && !this.links.some((l) => l.kind === 'tether' && l.a === s && l.b === o)
      && !(pilot && w.spares(pilot, o));
    // The selected ship (an NPC: her target), else the nearest hostile in the cone ahead.
    let t: Ship | null = pilot ? pilot.selected : s.target;
    // (A pilot's harpoon holds no friendly lawful ship: one she has selected, in reach, asks her what that was instead, as
    // a stray shot's would.)
    if (pilot && t && t.alive && w.spares(pilot, t) && this.h.hullDist(t, s.x, s.y) < H.range) w.strayAt(pilot, t);
    if (!ok(t)) {
      t = null;
      let bd = Infinity;
      for (const o of w.ships) {
        if (!ok(o) || !w.hostile(s, o)) continue;
        if (Math.abs(wrapAngle(Math.atan2(o.x - s.x, o.y - s.y) - s.heading)) > H.cone / 2) continue;
        const d = this.h.hullDist(o, s.x, s.y);
        if (d < bd) { bd = d; t = o; }
      }
    }
    if (!t) {
      if (pilot) this.note(pilot, 'NO TARGET FOR THE HARPOON - SELECT ONE, OR PUT A HOSTILE AHEAD');
      return false;
    }
    s.spT = H.dur;
    if (pilot) {
      w.tell(pilot, `HARPOON HOLDS: ${t.label}`, hex(RACES[s.race].color));
      // A lawful ship takes it as one shot fired at her.
      if (!t.pilot) this.h.grief(t, pilot, 0);
    }
    if (t.pilot) w.tell(t.pilot, `HARPOONED BY ${s.label}`, RED);
    else if (t.target === null && !s.cloaked && w.hostile(t, s)) t.target = s;
    this.emit('tether', s.inst.id, t.inst.id, Math.round(H.dur * 100));
    return true;
  }

  /**
   * What a tether does to a ship's flight this step (called as she flies, on a mirror too, so a held
   * ship is predicted held): the harpooned ship's speed is cut, and the lighter of the two is reeled in.
   */
  pull(s: Ship, dt: number): void {
    const H = SPECIALS.harpoon;
    for (const l of this.links) {
      if (l.kind !== 'tether' || (l.a !== s && l.b !== s)) continue;
      if (l.b === s) {
        const cap = topSpeed(s.def) * (1 - H.slow), sp = Math.hypot(s.vx, s.vy);
        if (sp > cap) {
          const k = Math.max(cap / sp, Math.exp(-5 * dt));
          s.vx *= k;
          s.vy *= k;
        }
      }
      const light = l.a.length < l.b.length ? l.a : l.b;
      if (s !== light) continue;
      const heavy = light === l.a ? l.b : l.a;
      const gap = this.h.hullDist(heavy, s.x, s.y) - s.rad;
      if (gap <= H.rest) continue;
      const dx = heavy.x - s.x, dy = heavy.y - s.y, d = Math.hypot(dx, dy) || 1, step = Math.min(H.reel * dt, gap - H.rest);
      s.x += (dx / d) * step;
      s.y += (dy / d) * step;
    }
  }

  // ---- Ixara: Swarm Call

  private swarm(s: Ship): boolean {
    const W = SPECIALS.swarm, n = s.cls >= C_FRIGATE ? W.heavyDrones : W.drones;
    for (let k = 0; k < n; k++) this.h.drone(s, k, n);
    s.spT = W.dur;
    if (s.pilot) this.w.tell(s.pilot, `SWARM CALL: ${n} DRONES OUT`, hex(RACES[s.race].color));
    this.emit('swarm', s.inst.id);
    return true;
  }

  /** What a ship's drones go for: her pilot's selected ship or lock (an NPC: her target) if it is hostile and near, else nothing in particular. */
  droneTarget(m: Ship): Ship | null {
    const q = m.pilot;
    for (const t of q ? [q.selected, q.lock] : [m.target])
      if (t && t.alive && !t.cloaked && this.w.hostile(m, t) && Math.hypot(t.x - m.x, t.y - m.y) < 2600) return t;
    return null;
  }

  // ---- NPCs --------------------------------------------------------------------------------

  /** Bolts about to hit a ship: hostile shots within half a second of her hull. */
  private incoming(s: Ship): number {
    let n = 0;
    for (const b of this.w.bolts) {
      // (Nor a laser turret's beam pulse, len 1: it hit, or missed, as it fired.)
      if (b.missile || b.owner === s || b.len >= 1) continue;
      const dx = s.x - b.x, dy = s.y - b.y;
      if (Math.abs(dx) > 280 || Math.abs(dy) > 280 || !this.h.canHit(b.owner, s)) continue;
      const t = (dx * b.vx + dy * b.vy) / (b.vx * b.vx + b.vy * b.vy || 1);
      if (t < 0 || t > 0.5) continue;
      if (Math.hypot(dx - b.vx * t, dy - b.vy * t) < s.rad + s.half * 0.6) n++;
    }
    return n;
  }

  /**
   * An NPC weighs using her special (called as she thinks, with what she is doing). If the moment
   * is right she starts the wind-up: a glow, a sound and a line to the pilots it is meant for; the
   * special goes off when it is done. The strongest are for frigates and up.
   */
  npc(s: Ship, mode: 'go' | 'fight' | 'flee', dt: number): void {
    const def = specialOf(s.race);
    // She holds her nose steady while the driver charges: the line it will fire along can be read.
    if (s.spCharge >= 0) { if (def.key === 'driver') s.aiSteer = 0; return; }
    if (s.spCd > 0 || s.spT > 0 || s.drone || s.wing || s.derelict || s.captured || s.overloadT >= 0 || s.down.includes('weapons')) return;
    if (def.heavy && s.cls < C_FRIGATE) return;
    // (Bolts are quick: the ward is weighed every step, the rest a few times a second.)
    s.spLook -= dt;
    if (def.key !== 'ward') {
      if (s.spLook > 0) return;
      s.spLook = 0.3;
    }
    const w = this.w, t = s.target;
    const foe = t !== null && t.alive && !t.cloaked && w.hostile(s, t);
    const gap = foe ? this.h.hullDist(t, s.x, s.y) : Infinity;
    const off = foe ? Math.abs(wrapAngle(Math.atan2(t.x - s.x, t.y - s.y) - s.heading)) : Math.PI;
    const fighting = foe && mode === 'fight' && s.fleeing <= 0 && !s.fleeFrom;
    const running = foe && (mode === 'flee' || s.fleeing > 0 || s.fleeFrom !== null);
    let go = false;
    switch (def.key) {
      case 'veil':
        // To escape, when badly hurt, or (one Helios captain in three: the ambushers) to close on a target unseen.
        // (A ship under escort stays where her escort can see her.)
        go = !s.escortOf && s.tag !== 'vip' && ((running && gap < 2000) || (s.hull < s.hullMax * SPECIALS.veil.npcHull && s.hitT < 4)
          || (fighting && gap > 900 && gap < 1800 && s.inst.id % 3 === 0));
        break;
      case 'pulse': {
        let n = 0;
        for (const o of w.ships) if (o.alive && !o.stowed && o.shield > 0 && !this.spared(s, o) && this.h.hullDist(o, s.x, s.y) < SPECIALS.pulse.radius) n++;
        go = n >= 2 || (foe && gap < SPECIALS.pulse.radius && t.shield > t.shieldMax * 0.5);
        break;
      }
      case 'driver': go = fighting && off < SPECIALS.driver.npcAngle && gap < SPECIALS.driver.npcRange; break;
      case 'aegis': go = s.shieldMax > 0 && s.shield < s.shieldMax * SPECIALS.aegis.npcShield && s.hitT < 6; break;
      case 'lunge': go = fighting && gap >= SPECIALS.lunge.npcGap && gap < 2400 && off < 0.3; break;
      case 'spores': go = s.hull < s.hullMax * SPECIALS.spores.npcHull && this.h.nearestHostile(s, SPECIALS.spores.range) !== null; break;
      case 'ward': go = this.incoming(s) >= SPECIALS.ward.npcBolts; break;
      case 'harpoon': {
        if (!foe || !fighting || gap > SPECIALS.harpoon.range || off > SPECIALS.harpoon.cone / 2) break;
        const d = Math.hypot(t.x - s.x, t.y - s.y) || 1, away = ((t.vx - s.vx) * (t.x - s.x) + (t.vy - s.vy) * (t.y - s.y)) / d;
        go = away > 30 || t.speed > topSpeed(s.def);
        break;
      }
      case 'swarm': go = fighting && gap < 1800; break;
    }
    if (!go) return;
    s.spCharge = 0;
    if (def.key === 'driver') {
      this.warn(s, `${s.label}: MASS DRIVER CHARGING`);
      this.emit('charge', s.inst.id);
    } else {
      this.warn(s, `${s.label}: ${def.name}`);
      this.emit('tell', s.inst.id);
    }
  }

  // ---- every step --------------------------------------------------------------------------

  /** The host's step: every ship's device runs down or recharges, drones time out, tethers and spores do their work. */
  update(dt: number): void {
    for (const s of this.w.ships) {
      if (!s.alive) {
        // (The recharge runs whether or not she flies.)
        s.spCharge = -1;
        s.spT = 0;
        if (s.spCd > 0) s.spCd = Math.max(0, s.spCd - dt);
        continue;
      }
      this.tick(s, dt);
      if (s.drone || s.wing) this.droneStep(s, dt);
    }
    this.linkStep(dt, true);
    this.effects(dt);
  }

  /** A mirror's step: the local pilot's own clocks run on between the host's words, and what shows carries on. */
  mirrorUpdate(dt: number): void {
    const own = this.w.local.ship;
    for (const s of this.w.ships) {
      if (s.spCharge >= 0) s.spCharge += dt;
      if (s !== own) continue;
      const def = specialOf(s.race);
      if (s.spT > 0) s.spT = Math.max(0.01, s.spT - dt);
      if (s.spCd > 0 && (s.spT <= 0 || def.dur === 0)) s.spCd = Math.max(0, s.spCd - dt);
    }
    this.linkStep(dt, false);
    this.effects(dt);
  }

  private tick(s: Ship, dt: number): void {
    const def = specialOf(s.race), pilot = s.pilot;
    if (s.spT > 0) {
      s.spT -= dt;
      let over = s.spT <= 0;
      // Docking, boarding or jumping drops the cloak; a swarm is over when its last drone is gone.
      if (def.key === 'veil' && (s.captured || (pilot !== null && (pilot.berthed || this.w.jumping(pilot))))) over = true;
      if (def.key === 'swarm' && !this.w.ships.some((o) => o.drone && o.alive && o.mother === s)) over = true;
      if (over) {
        s.spT = 0;
        if (def.key === 'veil') {
          this.emit('veil', s.inst.id, 0);
          if (pilot) this.w.tell(pilot, 'SOLAR VEIL DOWN', ORANGE);
        }
      }
    }
    // The recharge starts when the special is over (at once, for those that are over at once).
    if (s.spCd > 0 && (s.spT <= 0 || def.dur === 0)) s.spCd = Math.max(0, s.spCd - dt);
    // An overcharged shield bleeds back to full.
    if (s.shield > s.shieldMax) s.shield = Math.max(s.shieldMax, s.shield - ((s.shieldMax * SPECIALS.aegis.over) / SPECIALS.aegis.bleed) * dt);
    if (s.spCharge >= 0) this.wind(s, def, dt);
  }

  /** A charge (a pilot's mass driver) or an NPC's wind-up running; at its end the special goes off. */
  private wind(s: Ship, def: SpecialDef, dt: number): void {
    const pilot = s.pilot;
    if (pilot) {
      // Letting go of Z early drops the charge, with nothing spent.
      if (!pilot.spWant || !this.free(pilot)) { s.spCharge = -1; return; }
    } else if (s.captured || s.overloadT >= 0) { s.spCharge = -1; return; }
    s.spCharge += dt;
    if (s.spCharge < (def.key === 'driver' ? SPECIALS.driver.charge : NPC_TELL)) return;
    s.spCharge = -1;
    // (An NPC whose moment has passed waits a little before trying again.)
    if (!this.fire(s) && !pilot) s.spCd = 3;
  }

  private droneStep(s: Ship, dt: number): void {
    s.droneT -= dt;
    const m = s.mother, q = m ? m.pilot : null;
    // Her time is up, or the ship that called her is gone, docked or in the gate.
    if (s.droneT > 0 && m && m.alive && this.w.ships.includes(m) && !(q && (q.berthed || this.w.jumping(q)))) return;
    s.alive = false;
    this.emit('gone', Math.round(s.x), Math.round(s.y));
  }

  private linkStep(dt: number, host: boolean): void {
    const S = SPECIALS.spores, H = SPECIALS.harpoon;
    for (let i = this.links.length - 1; i >= 0; i--) {
      const l = this.links[i], a = l.a, b = l.b;
      let gone = !a.alive || !b.alive;
      if (!gone && l.kind === 'tether') {
        l.t -= dt;
        gone = l.t <= 0;
        // It parts early if either ship is docked or stowed, or it is stretched too far (a warp).
        if (!gone && host && (a.stowed || b.stowed || this.h.sheltered(a) || this.h.sheltered(b) || Math.hypot(a.x - b.x, a.y - b.y) > H.snap + a.half + b.half)) {
          this.emit('unlink', a.inst.id, b.inst.id, 0);
          continue;
        }
      } else if (!gone && l.fly > 0) {
        l.fly -= dt;
        if (l.fly <= 0 && host) {
          if (b.pilot) this.w.tell(b.pilot, `LEECH SPORES ON YOUR HULL (${l.n})`, RED);
          else if (b.target === null && !a.cloaked && this.w.hostile(b, a)) b.target = a;
        }
      } else if (!gone) {
        l.t -= dt;
        // (Spores a pilot set on a ship that is a friend again let go of her.)
        const mate = host && !!a.pilot && this.w.spares(a.pilot, b);
        gone = l.t <= 0 || mate;
        // (Said, so the guests' let go of her too: theirs would hold on until their time ran out. Showing it takes them off.)
        if (mate) { this.emit('unlink', a.inst.id, b.inst.id, 2); continue; }
        if (host) {
          const took = this.h.leech(b, S.drain * l.n * dt, a);
          if (a.alive) a.hull = Math.min(a.hullMax, a.hull + took * S.heal);
        }
      }
      if (!gone) continue;
      this.links.splice(i, 1);
      // (The harpoon's recharge starts when its tether is gone, however that came about.)
      if (host && l.kind === 'tether') a.spT = 0;
    }
  }

  // ---- what shows --------------------------------------------------------------------------

  /** Show an effect here and, hosting, tell the guests to show it too. */
  private emit(kind: string, ...args: number[]): void {
    this.show(kind, args);
    this.w.tap?.effect(kind, args);
  }

  /** The links as they stand, as the effects that made them (for a guest who has just arrived). */
  wire(): [string, ...number[]][] {
    return this.links.map((l): [string, ...number[]] => l.kind === 'tether'
      ? ['tether', l.a.inst.id, l.b.inst.id, Math.round(l.t * 100)]
      : ['spore', l.a.inst.id, l.b.inst.id, l.n, Math.round(Math.max(0, l.fly) * 100), Math.round(l.t * 100)]);
  }

  private burst(x: number, y: number, z: number, n: number, speed: number, rampC: Uint32Array, life = 0.5, size = 1.6): void {
    const p = this.w.particles, r = this.w.rnd;
    if (p.count > 8000) return;
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, v = speed * (0.35 + r() * 0.65);
      p.spawn(x, y, z, Math.sin(a) * v, Math.cos(a) * v, (r() - 0.5) * speed * 0.3, life * (0.6 + r() * 0.7), size, rampC, 0, 2);
    }
  }

  /**
   * One effect, as its kind and a few numbers (ships by the ids both ends of a session know them
   * by): what it looks and sounds like, and the links it makes or breaks. The same on the host and
   * on every mirror.
   */
  show(kind: string, a: number[]): void {
    const w = this.w;
    const s = kind === 'reflect' || kind === 'gone' ? null : w.shipByRef(a[0]);
    const at = (o: { x: number; y: number; length?: number }, extra: SfxOpts = {}): SfxOpts => ({ x: o.x, y: o.y, size: o.length ?? 20, ...extra });
    switch (kind) {
      case 'tell':
        // An NPC is about to use her special.
        if (!s) break;
        sfx('scan', at(s, { pitch: 1.5, gain: 0.7 }));
        this.rings.push({ x: s.x, y: s.y, r0: s.half + s.rad + 40, r1: s.half * 0.5, t: 0, dur: NPC_TELL, color: RAMPS[specialOf(s.race).key][2] });
        break;
      case 'charge':
        if (s) sfx('warpCharge', at(s, { pitch: 2, gain: 0.7 }));
        break;
      case 'veil':
        if (!s) break;
        sfx(a[1] ? 'warpArrive' : 'shieldUp', at(s, { pitch: a[1] ? 1.7 : 0.7, gain: 0.6 }));
        this.burst(s.x, s.y, s.z, 18, 50 + s.length * 0.4, HEAT, 0.5, 1.4);
        break;
      case 'pulse': {
        const [, x, y, r] = a;
        sfx('shieldDown', { x, y, size: 200, pitch: 0.6, gain: 1.2 });
        sfx('explode', { x, y, size: 20, pitch: 1.7, gain: 0.45 });
        this.rings.push({ x, y, r0: 20, r1: r, t: 0, dur: 0.55, color: NULL[1] }, { x, y, r0: 10, r1: r * 0.8, t: 0, dur: 0.7, color: NULL[3] });
        this.burst(x, y, 0, 40, 380, NULL, 0.45, 1.8);
        // Missiles in the blast fizzle (not the pulsing ship's own, nor her friends').
        if (s) for (let i = w.bolts.length - 1; i >= 0; i--) {
          const b = w.bolts[i];
          if (!b.missile || this.spared(s, b.owner) || Math.hypot(b.x - x, b.y - y) > r) continue;
          this.burst(b.x, b.y, b.z, 8, 40, NULL, 0.4, 1.4);
          w.bolts.splice(i, 1);
        }
        break;
      }
      case 'drive': {
        const [, x0, y0, x1, y1, hit] = a;
        sfx('cannon', { x: x0, y: y0, size: 400, pitch: 0.5, gain: 1.4 });
        sfx('warpJump', { x: x0, y: y0, size: 20, pitch: 2.1, gain: 0.45 });
        this.beams.push({ x0, y0, x1, y1, t: 0, dur: 0.22, core: RAIL[0], glow: RAIL[2] });
        this.rings.push({ x: x0, y: y0, r0: 6, r1: 70, t: 0, dur: 0.3, color: RAIL[1] });
        // A trail of ionised dust along the slug's path.
        const len = Math.hypot(x1 - x0, y1 - y0), n = Math.min(160, Math.floor(len / 16));
        if (w.particles.count < 8000) for (let i = 0; i < n; i++) {
          const k = (i + w.rnd()) / n;
          w.particles.spawn(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, 0, (w.rnd() - 0.5) * 14, (w.rnd() - 0.5) * 14, (w.rnd() - 0.5) * 8, 0.35 + w.rnd() * 0.5, 1.6, RAIL, 0, 1.5);
        }
        if (hit) {
          sfx('rockBreak', { x: x1, y: y1, size: 60, pitch: 0.7 });
          this.rings.push({ x: x1, y: y1, r0: 4, r1: 90, t: 0, dur: 0.35, color: RAIL[0] });
          this.burst(x1, y1, 0, 26, 160, RAIL, 0.5, 2);
        }
        break;
      }
      case 'aegis':
        if (!s) break;
        sfx('shieldUp', at(s, { pitch: 0.8, gain: 1.2 }));
        sfx('credits', at(s, { pitch: 0.6, gain: 0.5 }));
        s.inst.flash = Math.max(s.inst.flash, 0.5);
        this.rings.push({ x: s.x, y: s.y, r0: s.half + s.rad + 90, r1: s.half + s.rad, t: 0, dur: 0.35, color: GILT[1] }, { x: s.x, y: s.y, r0: s.half + s.rad, r1: s.half + s.rad + 30, t: 0, dur: 0.6, color: GILT[3] });
        this.burst(s.x, s.y, s.z, 30, 60 + s.length * 0.5, GILT, 0.7, 1.6);
        break;
      case 'lunge': {
        if (!s) break;
        const [, x0, y0, x1, y1] = a;
        sfx('boost', { x: x0, y: y0, size: s.length, pitch: 1.4 });
        sfx('warpJump', { x: x1, y: y1, size: s.length, pitch: 2.2, gain: 0.55 });
        // Afterimages where she was and along the way, the nearest to her fading last.
        for (let i = 0; i < 3; i++) {
          const inst = makeInstance(s.inst.model, 0), k = i / 3;
          inst.x = x0 + (x1 - x0) * k; inst.y = y0 + (y1 - y0) * k; inst.z = s.z;
          inst.yaw = s.heading; inst.roll = s.inst.roll; inst.pitch = s.inst.pitch; inst.scale = s.inst.scale;
          this.ghosts.push({ inst, t: 0, dur: 0.45 + i * 0.18, a: 0.6 - i * 0.12 });
        }
        const len = Math.hypot(x1 - x0, y1 - y0), n = Math.min(60, Math.floor(len / 10));
        if (w.particles.count < 8000) for (let i = 0; i < n; i++) {
          const k = (i + w.rnd()) / n;
          w.particles.spawn(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, s.z, (w.rnd() - 0.5) * 20, (w.rnd() - 0.5) * 20, (w.rnd() - 0.5) * 10, 0.25 + w.rnd() * 0.3, 1.5, FANG, 0, 2);
        }
        this.burst(x1, y1, s.z, 16, 90, FANG, 0.35, 1.6);
        break;
      }
      case 'spore': {
        const b = w.shipByRef(a[1]);
        if (!s || !b) break;
        const fly = a[3] / 100;
        // (A guest arriving is told of spores already latched: nothing to launch.)
        if (fly > 0) sfx('missile', at(s, { pitch: 1.8, gain: 0.5 }));
        this.links.push({ kind: 'spore', a: s, b, t: a[4] / 100, n: a[2], fly, flyDur: Math.max(0.05, fly) });
        break;
      }
      case 'ward':
        if (!s) break;
        sfx('shieldUp', at(s, { pitch: 1.6 }));
        this.rings.push({ x: s.x, y: s.y, r0: s.rad, r1: s.half + s.rad + 12, t: 0, dur: 0.3, color: PRISM[1] });
        break;
      case 'reflect':
        sfx('shieldHit', { x: a[0], y: a[1], size: 20, pitch: 1.9, gain: 0.8 });
        this.burst(a[0], a[1], 0, 6, 70, PRISM, 0.3, 1.4);
        break;
      case 'tether': {
        const b = w.shipByRef(a[1]);
        if (!s || !b) break;
        sfx('cannon', at(s, { pitch: 0.8, gain: 0.7 }));
        sfx('dockClamp', at(b, { gain: 0.8 }));
        this.burst(b.x, b.y, b.z, 12, 80, RUST, 0.4, 1.6);
        this.links.push({ kind: 'tether', a: s, b, t: a[2] / 100, n: 0, fly: 0, flyDur: 0 });
        break;
      }
      case 'unlink': {
        // A tether parted early, spores were shaken off in flight (1), or let go of a ship that is a friend again (2).
        // (A guest's spores may still be a frame short of landing when the host's let go: they go all the same.)
        const b = w.shipByRef(a[1]), kind2 = a[2] ? 'spore' : 'tether';
        const i = this.links.findIndex((l) => l.kind === kind2 && l.a === s && l.b === b && (kind2 === 'tether' || (a[2] === 2 ? w.mirror || l.fly <= 0 : l.fly > 0)));
        if (i < 0) break;
        const l = this.links[i];
        this.links.splice(i, 1);
        if (kind2 === 'tether') {
          sfx('castOff', { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2, size: 20, gain: 0.6 });
          if (!w.mirror && l.a.spT > 0) l.a.spT = 0;
        } else this.burst(l.b.x, l.b.y, l.b.z, 6 * l.n, 60, SPORE, 0.5, 1.4);
        break;
      }
      case 'swarm':
        if (!s) break;
        sfx('launch', at(s, { pitch: 1.3 }));
        this.burst(s.x, s.y, s.z, 20, 110, HIVE, 0.45, 1.6);
        break;
      case 'gone':
        // A drone's time is up: she winks out.
        sfx('pickup', { x: a[0], y: a[1], size: 20, pitch: 0.6, gain: 0.4 });
        this.burst(a[0], a[1], 0, 10, 60, HIVE, 0.4, 1.4);
        break;
    }
  }

  /** A ship's own glow while her special charges or runs (called as she is drawn each step, here and on mirrors). */
  shipFx(s: Ship): void {
    const w = this.w, p = w.particles, r = w.rnd;
    if (p.count > 8000 || s.cloaked) return;
    const def = specialOf(s.race), rampC = RAMPS[def.key];
    if (s.spCharge >= 0) {
      // A growing glow at the bow (the mass driver's charge), or about the hull (an NPC's tell).
      const k = Math.min(1, s.spCharge / (def.key === 'driver' ? SPECIALS.driver.charge : NPC_TELL));
      if (def.key === 'driver') {
        this.h.toWorld(s, 0, s.texLen * 0.5, 0, this.tmp);
        for (let i = 0; i < 2; i++) {
          const a = r() * TAU, d = (10 + s.rad) * (1 - k * 0.7);
          p.spawn(this.tmp.x + Math.sin(a) * d, this.tmp.y + Math.cos(a) * d, this.tmp.z, s.vx - Math.sin(a) * d * 6, s.vy - Math.cos(a) * d * 6, 0, 0.14, (1.4 + 3.2 * k) * Math.max(1, s.scale * 0.6), rampC, 0, 0);
        }
        p.spawn(this.tmp.x, this.tmp.y, this.tmp.z, s.vx, s.vy, 0, 0.06, (2 + 5 * k) * Math.max(1, s.scale * 0.6), rampC, 0, 0);
      } else if (r() < 0.7) {
        const a = r() * TAU, d = s.half * 0.6 + s.rad;
        p.spawn(s.x + Math.sin(a) * d, s.y + Math.cos(a) * d, s.z, s.vx - Math.sin(a) * d * 2, s.vy - Math.cos(a) * d * 2, 0, 0.3, 1.4 + 2 * k, rampC, 0, 0);
      }
    }
    if (s.spT <= 0 || (def.key !== 'lunge' && def.key !== 'aegis')) return;
    // The lunge's edge on her guns: red sparks off the hull. An overcharged shield: gold motes round it.
    if (r() < 0.5) {
      const a = r() * TAU, d = def.key === 'aegis' ? s.half * 0.7 + s.rad + 6 : s.rad;
      p.spawn(s.x + Math.sin(a) * d, s.y + Math.cos(a) * d, s.z + (r() - 0.5) * 6, s.vx * 0.8 + (r() - 0.5) * 30, s.vy * 0.8 + (r() - 0.5) * 30, (r() - 0.5) * 20, 0.3 + r() * 0.2, 1.3, rampC, 0, 1);
    }
  }

  /** What only shows, a step on: rings, beams and afterimages age; spores trail to their targets and glow on them. */
  private effects(dt: number): void {
    const w = this.w, p = w.particles, r = w.rnd;
    for (const list of [this.rings, this.beams, this.ghosts] as { t: number; dur: number }[][])
      for (let i = list.length - 1; i >= 0; i--) {
        list[i].t += dt;
        if (list[i].t >= list[i].dur) list.splice(i, 1);
      }
    for (const g of this.ghosts) g.inst.ghost = g.a * (1 - g.t / g.dur);
    if (p.count > 8000) return;
    for (const l of this.links) {
      if (l.kind !== 'spore') continue;
      const a = l.a, b = l.b;
      if (l.fly > 0) {
        // In flight: each spore weaves its own way across, leaving a green trail.
        const k = 1 - l.fly / l.flyDur, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        for (let i = 0; i < l.n; i++) {
          const side = (i - (l.n - 1) / 2) * 16 * Math.sin(Math.PI * k) + Math.sin(k * 9 + i * 2.1) * 5;
          p.spawn(a.x + dx * k + (dy / d) * side, a.y + dy * k - (dx / d) * side, a.z + (b.z - a.z) * k, (r() - 0.5) * 8, (r() - 0.5) * 8, (r() - 0.5) * 6, 0.3 + r() * 0.25, 1.8, SPORE, 0, 1);
        }
      } else if (r() < dt * 9 * l.n) {
        // Latched: a green glow creeping over her hull.
        const t = (r() - 0.5) * 2 * b.half, o = (r() - 0.5) * 2 * b.rad, fx = Math.sin(b.heading), fy = Math.cos(b.heading);
        p.spawn(b.x + fx * t + fy * o, b.y + fy * t - fx * o, b.z + 2, b.vx, b.vy, 6 + r() * 10, 0.45 + r() * 0.3, 1.6, SPORE, 0, 0);
      }
    }
  }
}
