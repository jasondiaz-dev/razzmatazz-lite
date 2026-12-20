/**
 * What the cockpit's live dash is told each frame (docs/dashboards.md): main.ts used to build a CockpitView
 * by hand; now this fills one kept object from the world, its arrays reused (nothing is allocated once it is
 * warm, but for a string now and then). It reads the pilot's ship (or the warship they crew), her guns and
 * rack, the lock, the missiles coming in, the hits on her shield and hull, her target and how she is seen,
 * the nearest hostile, the comm (the story's contact, a teammate's line, a hostile's hail), the hold, the
 * drives and the special, and sets the lamps' signals (cockpit/sig.ts).
 */
import type { CockpitView } from '../cockpit';
import { hex } from '../../render/color';
import { SHIELD_FX, type ShieldFx } from '../../render/shieldFx';
import { BEAT_HZ, ROLE_MERCHANT, ROLE_PATROL, fixedPace, gunnerOf, mountBattery, mountReload, rackBeats, storyMark, type Ship, type World } from '../../game/world';
import type { Pilot } from '../../game/pilot';
import { RACES, topSpeed } from '../../game/races';
import { W_MISSILE } from '../../game/weapons';
import { wingSize } from '../../game/titans';
import { jobPos } from '../../game/quests';
import { CONTACTS } from '../../game/story';
import {
  L_AMBER, L_CYAN, L_GOLD, L_GREEN, L_RED, L_VIOLET, L_WHITE, M_BEAT, M_BLINK, M_ON, S_ARC, S_AUTO, S_BST, S_COM, S_ENG, S_FUEL,
  S_HUL, S_JAM, S_LOCK, S_MSL, S_PROMPT, S_PWR, S_SHD, S_SPC, S_WNG, S_WRP, sig,
} from './sig';

type Blip = CockpitView['blips'][number];
type Target = NonNullable<CockpitView['target']>;

export interface FeedColors { merchant: number; patrol: number; pirate: number; gate: number; wreck: number; objective: number }

const live = (s: Ship | null): Ship | null => (s && s.alive && !s.stowed ? s : null);

export class CockpitFeed {
  readonly v: CockpitView = { race: 0, cls: 0, speed: 0, top: 1, hull: 1, hullMax: 1, shield: 0, shieldMax: 0, boost: 0, time: 0, target: null, blips: [], range: 3000, map: null };
  private pool: Blip[] = [];
  private tgt: Target = { label: '', dist: 0, hull: 0, shield: 0, aspect: 0, roll: 0, closing: 0, colour: 0, state: '', ripples: { n: 0, at: new Float32Array(SHIELD_FX.ripples * 2) } };
  private guns: { weapon: number; pace: number; next: number }[] = [];
  private rack = { n: 0, reload: 0, queued: false };
  private lock = { t: 0, on: false, done: false };
  private incoming = { n: 0, at: new Float32Array(32) };
  private shieldHits = { n: 0, at: new Float32Array(SHIELD_FX.ripples * 2) };
  private hullHits = { ring: new Float32Array(8), n: 0, now: 0 };
  private nearest = { b: 0, d: 0 };
  private mounts: { battery: number; reload: number; colour: number; down: boolean }[] = [];
  private wing = { out: 0, size: 0, cd: 0, down: false };
  private comm = { face: '', name: '', color: 0, text: '', chars: 0, rec: false, hide: false };
  /** The enemy pilot shouting now (main.ts sets both each frame; null: none) and how long ago it began (s). */
  shout: { text: string; name: string; color: number; race: number } | null = null;
  shoutAge = 0;
  private cargo = { units: [] as readonly number[], cap: 0, dest: '' };
  private fuel = { n: 0, max: 0 };
  private warp = { phase: 0, f: 0, massLock: false };
  private sig = new Uint8Array(16);
  /** The last frame's target and range (the closing speed), and the missiles counted coming in (the warning's edge). */
  private lastRef: Ship | null = null;
  private lastDist = 0;
  /** The clock when it was last filled. */
  private filledAt = -99;
  /** Missiles coming in last frame (main.ts sounds the warning on the rise). */
  incomingWas = 0;
  /** The tracked job's place, looked up when it changes and now and then (its label is a string a lookup). */
  private destOf: unknown = undefined;
  private destAt = -99;

  /**
   * This frame's view. `pl`: the ship the eye is aboard; `time`: the clock the interior animates by; `dt`: the
   * frame's seconds (0 while the world stands still); `beat`: the music's beat; `auto`: an autopilot flies her;
   * `mission`: seconds since she left port.
   */
  fill(world: World, me: Pilot, pl: Ship, time: number, dt: number, beat: number, pulse: boolean, auto: boolean, col: FeedColors,
    special: CockpitView['special'], map: CockpitView['map'], head: CockpitView['head'], mission = 0, hideComm = false): CockpitView {
    const v = this.v;
    // (Not filled for a while, the cockpit was not looked at: the last frame's target and range are not this one's.)
    if (time - this.filledAt > 0.25 || time < this.filledAt) this.lastRef = null;
    this.filledAt = time;
    v.mission = mission;
    const range = pl.length >= 120 ? 6000 : 3000;
    const hs = Math.sin(pl.heading), hc = Math.cos(pl.heading);
    // Contacts round her, in her frame.
    this.n = 0; this.range = range; this.px = pl.x; this.py = pl.y; this.hs = hs; this.hc = hc;
    for (const st of world.stations) this.add(st.x, st.y, st.lawful ? hex(RACES[st.def.race].color) : col.pirate);
    this.add(world.gate.x, world.gate.y, col.gate);
    for (const w of world.wrecks) if (world.wreckKnown(w)) this.add(w.x, w.y, col.wreck);
    let near: Ship | null = null, nearD = Infinity;
    for (const s of world.ships) {
      if (s === pl || !s.alive || s.stowed || world.veiled(s) === 2) continue;
      this.add(s.x, s.y, this.roleColour(s, pl, col));
      if (world.hostile(pl, s) && !s.cloaked) { const d = Math.hypot(s.x - pl.x, s.y - pl.y); if (d < nearD) { nearD = d; near = s; } }
    }
    const blips = v.blips as Blip[];
    blips.length = 0;
    for (let i = 0; i < this.n; i++) blips.push(this.pool[i]);

    v.race = pl.race; v.cls = pl.cls;
    v.speed = pl.speed; v.top = topSpeed(pl.def);
    v.hull = Math.max(0, pl.hull); v.hullMax = pl.hullMax; v.shield = pl.shield; v.shieldMax = pl.shieldMax; v.boost = pl.boost / pl.boostMax;
    v.time = time; v.dt = dt; v.beat = beat; v.pulse = pulse; v.line = world.driveBeat * 4;
    v.range = range; v.map = map; v.head = head;
    v.turn = Math.max(-1, Math.min(1, pl.angVel / Math.max(0.01, pl.def.turn)));
    v.thrust = Math.max(-1, Math.min(1, me.crewOf ? pl.throttle : me.steerCmd.thrust || pl.throttle));
    v.roll = pl.inst.roll;
    v.heading = pl.heading;
    v.steer = me.crewOf ? 0 : me.steerCmd.steer;
    const thrustCmd = me.crewOf ? Math.max(0, pl.throttle) : Math.max(0, me.steerCmd.thrust);
    v.set = v.top * thrustCmd * (pl.boosting ? 1.5 : 1);
    v.firing = me.gunHeld || me.pfire;
    v.inArc = me.aimInArc;
    v.arc = me.crewOf ? 0 : me.gunArc;
    v.model = pl.inst.model;
    v.down = pl.down;
    v.auto = auto;

    // The nose guns: each one's pace and the line it may fire on next.
    const guns = this.guns;
    guns.length = 0;
    if (!pl.mounts.length && !me.crewOf) for (let i = 0; i < pl.fixed.length; i++) {
      const f = pl.fixed[i];
      if (!f) continue;
      const g = this.gunAt(guns.length);
      g.weapon = f.weapon; g.pace = fixedPace(f.weapon); g.next = me.slotNext[i] ?? 0;
      guns.push(g);
    }
    v.guns = guns;
    // The rack: a light hull's, or a warship's launchers.
    const mis = pl.def.missiles;
    if (!me.crewOf && !pl.mounts.length && mis > 0) {
      const full = (rackBeats(mis) - 0.5) / BEAT_HZ;
      this.rack.n = mis; this.rack.reload = Math.max(0, Math.min(1, 1 - pl.cd2 / full)); this.rack.queued = me.missileAsk > 0;
      v.rack = this.rack;
    } else {
      // (A warship's launchers: the rack is as loaded as the slowest of them.)
      let r = 2;
      if (!me.crewOf) for (const m of pl.mounts) if (m.weapon === W_MISSILE) r = Math.min(r, Math.max(0, 1 - m.cd / mountReload(m)));
      if (r <= 1) { this.rack.n = 1; this.rack.reload = r; this.rack.queued = me.missileAsk > 0; v.rack = this.rack; }
      else v.rack = null;
    }
    this.lock.t = me.lockT; this.lock.on = !!me.lockOn && me.lockOn.alive; this.lock.done = !!me.lock && me.lock.alive;
    v.lock = this.lock;

    // Missiles coming for her.
    const inc = this.incoming;
    inc.n = 0;
    for (const b of world.bolts) {
      if (!b.missile || b.target !== pl || b.life <= 0 || inc.n >= 8) continue;
      const dx = b.x - pl.x, dy = b.y - pl.y, o = inc.n * 4;
      inc.at[o] = dx * hc - dy * hs; inc.at[o + 1] = dx * hs + dy * hc;
      inc.at[o + 2] = b.vx * hc - b.vy * hs; inc.at[o + 3] = b.vx * hs + b.vy * hc;
      inc.n++;
    }
    v.incoming = inc;
    // Her shield's ripples (bearing off her nose, age) and her hull's last hits.
    this.ripples(world.shields, pl, world.time, this.shieldHits);
    v.shieldHits = this.shieldHits;
    this.hullHits.ring = pl.hullHits; this.hullHits.n = pl.hullHitN; this.hullHits.now = world.time;
    v.hullHits = this.hullHits;

    // The target: the one picked, else the one being locked, else the lock.
    const tg = live(me.selected) ?? live(me.lockOn) ?? live(me.lock);
    if (tg) {
      const t = this.tgt, dx = tg.x - pl.x, dy = tg.y - pl.y, dist = Math.hypot(dx, dy);
      t.label = tg.label; t.dist = dist; t.hull = Math.max(0, tg.hull / tg.hullMax); t.shield = tg.shieldMax ? Math.max(0, tg.shield / tg.shieldMax) : 0;
      t.ref = tg; t.cls = tg.cls; t.model = tg.inst.model;
      // (Her heading off the line of sight: 0, her tail to the eye.)
      t.aspect = tg.heading - Math.atan2(dx, dy);
      t.roll = tg.inst.roll;
      t.closing = this.lastRef === tg && dt > 0 ? (this.lastDist - dist) / dt : this.lastRef === tg ? t.closing ?? 0 : 0;
      t.colour = this.roleColour(tg, pl, col);
      t.state = me.lock === tg ? 'lock' : me.lockOn === tg ? 'locking' : tg.derelict ? 'derelict' : tg.cls >= 4 && tg.shieldMax > 0 && tg.shield <= 0 && world.hostile(pl, tg) ? 'board' : '';
      this.ripples(world.shields, tg, world.time, t.ripples!);
      this.lastRef = tg; this.lastDist = dist;
      v.target = t;
      v.nearest = null;
    } else {
      this.lastRef = null;
      v.target = null;
      if (near && nearD < range * 2) { this.nearest.b = Math.atan2(near.x - pl.x, near.y - pl.y) - pl.heading; this.nearest.d = nearD; v.nearest = this.nearest; }
      else v.nearest = null;
    }

    // A warship's guns, at the helm.
    const ms = this.mounts;
    ms.length = 0;
    if (!me.crewOf && pl.mounts.length) {
      const down = pl.down.includes('weapons');
      for (const m of pl.mounts) {
        if (m.weapon < 0) continue;
        const e = ms.length < this.mountPool.length ? this.mountPool[ms.length] : (this.mountPool[ms.length] = { battery: 0, reload: 0, colour: 0, down: false });
        const g = gunnerOf(pl, m);
        e.battery = mountBattery(m); e.reload = Math.max(0, Math.min(1, 1 - m.cd / mountReload(m))); e.colour = g ? hex(g.color) : 0; e.down = down;
        ms.push(e);
      }
    }
    v.mounts = ms;
    const ws = wingSize(pl.cls);
    if (ws && !me.crewOf) {
      let out = 0;
      for (const o of world.ships) if (o.wing && o.alive && o.mother === pl) out++;
      this.wing.out = out; this.wing.size = ws; this.wing.cd = pl.wingCd; this.wing.down = pl.down.includes('weapons');
      v.wing = this.wing;
    } else v.wing = null;

    // The comm: the story's contact speaking; else a teammate's line; else a hostile's hail.
    v.comm = this.commLine(world, me, hideComm);
    v.feed = me.messages;
    // The hold and where the tracked job goes.
    if (me.tracked !== this.destOf || time - this.destAt > 1 || time < this.destAt) {
      this.destOf = me.tracked; this.destAt = time;
      const j = me.tracked ? jobPos(world, me, me.tracked) : world.objectivePos();
      this.cargo.dest = j ? j.label.replace(/^(JOB|OBJECTIVE): /, '') : '';
    }
    this.cargo.units = me.cargo; this.cargo.cap = me.ship.def.cargo;
    v.cargo = this.cargo;
    this.fuel.n = me.fuel; this.fuel.max = me.fuelMax;
    v.fuel = this.fuel;
    const w = me.warp;
    if (w.phase > 0) {
      this.warp.phase = w.phase; this.warp.f = w.dur > 0 ? Math.max(0, Math.min(1, w.t / w.dur)) : 1;
      this.warp.massLock = (w.phase === 1 || w.phase === 2) && world.massLocked(me);
      v.warp = this.warp;
    } else v.warp = null;
    v.special = special;
    this.signals(world, me, pl);
    v.sig = this.sig;
    return v;
  }

  /** One contact into the pool, in her frame (this.px, py, hs, hc), if it is in range. */
  private n = 0; private range = 0; private px = 0; private py = 0; private hs = 0; private hc = 1;
  private add(x: number, y: number, c: number): void {
    const dx = x - this.px, dy = y - this.py;
    if (Math.abs(dx) > this.range || Math.abs(dy) > this.range) return;
    const b = this.pool[this.n] ?? (this.pool[this.n] = { r: 0, f: 0, c: 0 });
    b.r = dx * this.hc - dy * this.hs; b.f = dx * this.hs + dy * this.hc; b.c = c;
    this.n++;
  }

  private gunPool: { weapon: number; pace: number; next: number }[] = [];
  private gunAt(i: number): { weapon: number; pace: number; next: number } {
    return this.gunPool[i] ?? (this.gunPool[i] = { weapon: 0, pace: 1, next: 0 });
  }
  private mountPool: { battery: number; reload: number; colour: number; down: boolean }[] = [];

  /** A ship's colour on the scope by what she is to the pilot (a pilot's own colour, the objective's, a merchant, a patrol, a raider). */
  private roleColour(s: Ship, pl: Ship, col: FeedColors): number {
    return s.pilot ? hex(s.pilot.color) : storyMark(s) ? col.objective : s.mother === pl ? hex(0x6ff3ff) : s.role === ROLE_MERCHANT ? col.merchant : s.role === ROLE_PATROL ? col.patrol : col.pirate;
  }

  /** A ship's live shield ripples: bearing off her nose and age, in pairs. */
  private ripples(fx: ShieldFx, s: Ship, now: number, out: { n: number; at: Float32Array }): void {
    out.n = 0;
    const sh = fx.live(s, now);
    if (!sh) return;
    for (const r of sh.ripples) {
      const age = now - r.t0;
      if (age < 0 || age > SHIELD_FX.life || out.n * 2 >= out.at.length) continue;
      out.at[out.n * 2] = Math.atan2(r.x, r.y);
      out.at[out.n * 2 + 1] = age;
      out.n++;
    }
  }

  private commLine(world: World, me: Pilot, hide: boolean): CockpitView['comm'] {
    const c = this.comm, story = world.story, who = CONTACTS[story.speaker];
    if (who && story.line >= 0 && story.text) {
      c.hide = hide;
      c.face = story.speaker; c.name = who.name; c.color = hex(who.color); c.text = story.text; c.chars = story.chars; c.rec = story.recording;
      return c;
    }
    c.hide = false;
    // An enemy pilot's shout (game/juice.ts): the speaker's race face on the COM screen. Story is above it, chat and calls below.
    const sh = this.shout;
    if (sh) {
      c.rec = false; c.face = `race${sh.race}`; c.name = sh.name; c.color = hex(sh.color); c.text = sh.text; c.chars = Math.max(0, this.shoutAge) * 60;
      return c;
    }
    const last = world.chatLog.at(-1);
    if (last && last.name !== me.name && world.time - last.time >= 0 && world.time - last.time < 5) {
      c.rec = false; c.face = 'razz'; c.name = last.name; c.color = hex(last.color); c.text = last.text; c.chars = (world.time - last.time) * 40;
      return c;
    }
    for (let i = me.messages.length - 1; i >= 0; i--) {
      const m = me.messages[i];
      if (m.age > 3.5) break;
      const from = m.from;
      if (from && typeof from === 'object') {
        c.rec = false; c.face = ''; c.name = from.label; c.color = m.color; c.text = m.text; c.chars = m.age * 40;
        return c;
      }
    }
    return null;
  }

  /** The lamps' signals (cockpit/sig.ts). */
  private signals(world: World, me: Pilot, pl: Ship): void {
    const S = this.sig, v = this.v;
    S.fill(0);
    if (v.lock?.done) S[S_LOCK] = sig(M_ON, L_RED); else if (v.lock?.on) S[S_LOCK] = sig(M_BEAT, L_AMBER);
    if (this.incoming.n) S[S_MSL] = sig(M_BLINK, L_RED);
    if (pl.shieldMax > 0) S[S_SHD] = pl.shield <= pl.shieldMax * 0.01 ? sig(M_BLINK, L_AMBER) : pl.shield < pl.shieldMax * 0.3 ? sig(M_BEAT, L_CYAN) : sig(M_ON, L_CYAN);
    const hf = pl.hull / Math.max(1, pl.hullMax);
    if (hf < 0.3) S[S_HUL] = sig(M_BLINK, L_RED); else if (hf < 0.6) S[S_HUL] = sig(M_ON, L_AMBER);
    if (!pl.mounts.length && !me.crewOf) S[S_ARC] = me.aimInArc ? sig(M_ON, L_GREEN) : sig(M_ON, L_AMBER);
    S[S_BST] = pl.boosting ? sig(M_ON, L_GOLD) : me.boostSpent ? sig(M_BLINK, L_AMBER) : pl.boost < pl.boostMax - 0.01 ? sig(M_BEAT, L_GOLD) : 0;
    if (me.jammed) S[S_JAM] = sig(M_BLINK, L_VIOLET);
    if (me.fuel <= 1) S[S_FUEL] = sig(M_BLINK, L_AMBER); else if (me.fuel < 3) S[S_FUEL] = sig(M_ON, L_AMBER);
    const w = me.warp;
    if (w.phase === 1 || w.phase === 2) S[S_WRP] = this.warp.massLock ? sig(M_BLINK, L_RED) : sig(M_BEAT, L_AMBER);
    else if (w.phase >= 3) S[S_WRP] = sig(M_ON, L_GREEN);
    if (me.dockPrompt || me.gatePrompt || me.boardPrompt || me.crewPrompt || me.commandPrompt || me.hivePrompt || me.descendPrompt >= 0) S[S_PROMPT] = sig(M_BEAT, L_GREEN);
    const sp = v.special;
    if (sp) S[S_SPC] = sp.state === 'ready' ? sig(M_BEAT, L_GREEN) : sp.state === 'active' ? sig(M_ON, L_GOLD) : sp.state === 'charge' ? sig(M_BLINK, L_WHITE) : 0;
    const wg = v.wing;
    if (wg) S[S_WNG] = wg.down ? sig(M_BLINK, L_RED) : wg.out ? sig(M_ON, L_CYAN) : wg.cd <= 0 ? sig(M_BEAT, L_GREEN) : 0;
    if (v.comm) S[S_COM] = sig(M_BEAT, L_GREEN);
    if (v.auto) S[S_AUTO] = sig(M_ON, L_GREEN);
    S[S_PWR] = pl.down.includes('reactor') ? sig(M_BLINK, L_RED) : sig(M_ON, L_GREEN);
    S[S_ENG] = pl.down.includes('engines') ? sig(M_BLINK, L_RED) : pl.boosting ? sig(M_ON, L_GOLD) : (v.thrust ?? 0) > 0.05 ? sig(M_ON, L_GREEN) : 0;
    void world;
  }
}
