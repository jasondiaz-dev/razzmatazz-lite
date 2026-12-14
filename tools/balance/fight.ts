/** Run a balance scenario headless without invoking the balance CLI. */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World, ROLE_PIRATE, type Controls, type Pilot, type Ship } from '../../src/game/world';
import { openSpace, sideOf, stageScenario, stageStoryFight, upgrade, type Scenario, type Staged, type StoryScenario } from '../../src/game/scenarios';
import { mulberry32 } from '../../src/core/noise';
import { C_FIGHTER, C_FRIGATE, R_HELIOS } from '../../src/game/races';
import { DIFFICULTIES, D_NORMAL } from '../../src/game/difficulty';

const DT = 1 / 60;
/** Out of the fight: this far from where it was staged. */
const OUT = 4500;

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
function buildAssets() {
  (globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
  for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));
  const fb = new FrameBuffer();
  fb.resize(320, 180);
  const models = buildModels();
  const stacks = new StackRenderer(fb, new Camera());
  return { models, stacks };
}

let assets: ReturnType<typeof buildAssets> | undefined;

interface FightOptions {
  diff?: number;
  /** Fit each staged pilot ship before restoring its hull and shields to full. */
  fit?: (s: Ship) => void;
  /** Adjust the staged world and teams before the fight starts. */
  setup?: (w: World, st: Staged) => void;
  storyFlags?: readonly string[];
}

export function fight(sc: Scenario, seed: number, opts?: FightOptions): Fight {
  assets ??= buildAssets();
  const random = Math.random;
  try {
    return runFight(sc, seed, assets, opts);
  } finally {
    Math.random = random;
  }
}

type Any = Record<string, any>;
const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

function talk(w: World): void {
  const s = w.story;
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 100 && s.talking && !s.choosing; i++) s.advance();
    if (s.choosing) w.chooseReply(0);
  }
}

// ---- the player bot -------------------------------------------------------------------------

interface BotState { jinkT: number; jink: number; missileT: number; out: boolean; pass: boolean; manT: number }
export function bot(w: World, pilot: Pilot, foes: Ship[], b: BotState): Controls {
  const p = pilot.ship, c: Controls = { ...IDLE };
  let t: Ship | null = null, td = Infinity;
  const cur = pilot.selected as Ship | null;
  for (const o of foes) {
    if (!o.alive) continue;
    // Stick with a target unless another is much closer (a person does not flick between them).
    const d = Math.hypot(o.x - p.x, o.y - p.y) - o.rad * 0.5 - (o === cur ? 400 : 0);
    if (d < td) { td = d; t = o; }
  }
  if (!t) return c;
  pilot.selected = t;
  const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy);
  const warship = p.mounts.length > 0;
  // (FIN: a warship leads with her main battery's own shot speed, on the whole of the closing speed.)
  const fin = !!process.env.FIN && warship;
  const lt = d / (fin ? 700 : warship ? 800 : 600);
  c.aimX = t.x + (t.vx - p.vx * (fin ? 1 : 0.5)) * lt;
  c.aimY = t.y + (t.vy - p.vy * (fin ? 1 : 0.5)) * lt;
  c.aimValid = true;
  const toAim = Math.atan2(c.aimX - p.x, c.aimY - p.y), toT = Math.atan2(dx, dy);
  const side = (p.inst.id & 1) ? 1 : -1;
  let desired = toAim, thrust = 1;
  if (warship) {
    const standoff = t.rad + 520 + p.length * 0.6;
    if (d > standoff * 1.3) desired = toT;
    else if (d < standoff * 0.7) desired = toT + side * 2.2;
    else { desired = toT + side * Math.PI / 2; thrust = 0.6; }
    c.fire = d < 1050 * p.rangeMul + t.rad;
    c.boost = d > standoff * 2 && Math.abs(wrap(desired - p.heading)) < 0.4;
  } else {
    // A decent pilot (the difficulty pass): nose on her lead, and kept there. Against a fighter she turns with
    // her, easing off inside a few hundred units to turn inside her rather than overshoot, and slides past rather
    // than ram. Against a warship she makes runs: in at a burn, fire, past her, and out of her guns' reach with
    // her shields gone until they are back. Flares when a seeker closes; a fast 180 (or a roll, short of boost)
    // when a fighter sits on her tail. Missiles on a lock (against a warship, when her shields are down).
    const gap = d - t.rad - p.rad;
    const vsWar = t.mounts.length > 0;
    const closing = -((t.vx - p.vx) * dx + (t.vy - p.vy) * dy) / Math.max(1, d);
    if (vsWar) {
      const reach = 1000;
      // Out when her own shields are gone, unless the warship's are down too (that is the window: press it,
      // short of her hull running low); back in when they are up again.
      if (!b.out && p.shield <= p.shieldMax * 0.1 && (t.shield > 0 || p.hull < p.hullMax * 0.45)) b.out = true;
      if (b.out && p.shield >= p.shieldMax * 0.9) b.out = false;
      if (b.out) {
        desired = gap < reach ? toT + Math.PI + side * 0.35 : toT + side * Math.PI / 2;
        thrust = gap < reach ? 1 : 0.4;
        c.boost = gap < reach;
      } else if (b.pass || gap < 60) {
        // Too close: past her and out a little, then round again (a fast 180 once clear).
        b.pass = gap < 200;
        desired = toT + side * 1.7;
      } else {
        // In her reach: hold a couple of hundred units off with the nose on her, edging round her (a moving target).
        if (gap < 300) { thrust = closing > 20 ? -0.5 : closing < -20 ? 0.6 : 0.1; desired += side * 0.12; }
        else thrust = closing > (gap - 200) * 0.9 ? 0.2 : 1;
        c.boost = gap > 700 && Math.abs(wrap(toAim - p.heading)) < 0.4;
      }
    } else {
      if (gap < 30 + p.length) { desired = toT + side * 1.1; thrust = 0.7; }
      else if (gap < 280 && Math.abs(wrap(toT - p.heading)) < 0.5) thrust = closing > 25 ? -0.4 : 0.2;
      else if (gap < 260) thrust = closing > 70 ? 0.1 : 0.6;
      c.boost = gap > 600 && Math.abs(wrap(toAim - p.heading)) < 0.4;
    }
    const off = Math.abs(wrap(toAim - p.heading));
    c.fire = !b.out && d < 560 + t.rad && off < Math.max(0.12, pilot.gunArc) + 0.05;
    // Maneuvers.
    b.manT -= DT;
    if (b.manT <= 0 && !pilot.maneuver) {
      const seeker = w.bolts.some((m) => m.missile && m.target === p && Math.hypot(m.x - p.x, m.y - p.y) < 220);
      const tail = foes.find((o) => o.alive && !o.mounts.length && Math.hypot(o.x - p.x, o.y - p.y) < 350
        && Math.abs(wrap(Math.atan2(p.x - o.x, p.y - o.y) - o.heading)) < 0.3 && Math.abs(wrap(Math.atan2(o.x - p.x, o.y - p.y) - p.heading)) > 2.2);
      // Overshot her (she is behind, close): a fast 180 brings the nose straight round onto her.
      const behind = (vsWar ? !b.out && gap > 120 && gap < 400 : gap < 420) && Math.abs(wrap(toT - p.heading)) > 2.0;
      if (seeker && pilot.flareCool <= 0 && p.boost >= 0.2) { w.startManeuver(pilot, 'jink', side); b.manT = 1; }
      else if (behind && p.boost >= 0.2) { w.startManeuver(pilot, 'flip', side); b.manT = 1.2; }
      else if (tail && p.boost >= 0.2) { w.startManeuver(pilot, 'flip', side); b.manT = 1.5; }
      else if (tail && p.boost >= 0.15) { w.startManeuver(pilot, 'roll', side); b.manT = 1.5; }
    }
  }
  c.steer = clamp(wrap(desired - p.heading) * 2.6, -1, 1);
  c.thrust = thrust;
  b.missileT -= DT;
  if (pilot.lock === t && d > 120 && b.missileT <= 0 && !b.out && (!t.mounts.length || t.shield < t.shieldMax * 0.15 || warship)) { c.missile = true; b.missileT = 0.8; }
  return c;
}

/** Stay on the freighter's wing when there is no attacker for the combat bot to engage. */
function followConvoy(pilot: Pilot, vip: Ship): Controls {
  const p = pilot.ship;
  const heading = vip.dest ? Math.atan2(vip.dest.x - vip.x, vip.dest.y - vip.y) : vip.heading;
  const ahead = 360, across = Math.max(260, p.half + vip.half + 60);
  const dx = vip.x + Math.sin(heading) * ahead + Math.cos(heading) * across - p.x;
  const dy = vip.y + Math.cos(heading) * ahead - Math.sin(heading) * across - p.y;
  const vx = vip.vx + dx * 0.2, vy = vip.vy + dy * 0.2;
  const desired = Math.hypot(vx, vy);
  const off = wrap(Math.atan2(vx, vy) - p.heading);
  const speed = p.vx * Math.sin(p.heading) + p.vy * Math.cos(p.heading);
  const thrust = Math.abs(off) < 0.7 ? clamp((desired - speed) / 25, -1, 1) : 0;
  return { ...IDLE, steer: clamp(off * 2.6, -1, 1), thrust };
}

// ---- one fight ------------------------------------------------------------------------------

export interface Fight {
  len: number; winner: 'A' | 'B' | '-'; survivors: number; hullLeft: number; shieldLeft: number;
  shots: [number, number]; hits: [number, number];
  /** Damage each side took, to shields and to hull. */
  dmgS: [number, number]; dmgH: [number, number];
  /** Seconds the ships that died spent with their shields down (median over them), -1 = none died. */
  down: number;
  /** What the auto turrets did, per side: shots fired (also counted in `shots`) and shield + hull damage dealt to the other side. */
  autoShots: [number, number]; autoHits: [number, number]; autoDmg: [number, number];
}

/** Extra staging used by the story finale matchups. */
export interface Finale extends Scenario { enforcers?: boolean; waves?: number[][]; bellows?: boolean; mustLive?: boolean; fit?: 'mk1' | 'up' }
const F = C_FIGHTER;

function runFight(sc: Scenario, seed: number, assets: ReturnType<typeof buildAssets>, opts?: FightOptions): Fight {
  const diff = opts?.diff ?? D_NORMAL;
  const story = 'beat' in sc ? sc as StoryScenario : undefined;
  // The enforcers' waves at this level (world.ts spawnStoryShips): the fighters one or two at a time, then the frigate.
  if ((sc as Finale).enforcers) {
    const pack = DIFFICULTIES[diff].pack;
    sc = { ...sc, b: pack > 1 ? [C_FIGHTER, C_FIGHTER] : [C_FIGHTER], waves: pack > 1 ? [[C_FRIGATE]] : [[C_FIGHTER], [C_FRIGATE]] } as Finale;
  }
  const r = mulberry32(seed * 7919 + 17);
  Math.random = r;
  const w = new World(assets.models, assets.stacks);
  talk(w);
  const h = w as unknown as Any;
  w.combatTest = true;
  w.difficulty = diff;
  h.rnd = mulberry32(seed * 104729 + 3);
  // Light hulls fight without their race specials: the player bot never uses its own, and with them on, a duel
  // measured Helios's Solar Veil (a hurt Helios cloaks and her foe loses her) more than the numbers being tuned:
  // the AI v AI mirror match went to side A (Helios) 11 seeds in 12, and 6 in 12 without. Warships keep theirs.
  if (story && story.sector !== w.sectorIndex) w.loadSector(story.sector, false);
  const npcSpecial = w.specials.npc.bind(w.specials);
  if (!story) w.specials.npc = (s: Ship, mode: 'go' | 'fight' | 'flee', dt: number): void => { if (s.cls >= C_FRIGATE) npcSpecial(s, mode, dt); };
  for (const s of w.ships) if (!s.pilot) s.alive = false;
  w.update(DT);
  const [cx, cy] = openSpace(w);
  const players: Pilot[] = [w.host];
  const need = sc.a.filter((e) => e.pilot).length;
  while (players.length < need) players.push(w.addPilot({ cls: sc.a[0].cls }));
  if (!need) {
    // The host watches from far off.
    const hs = w.host.ship;
    hs.x = cx > 8192 ? 900 : 15400; hs.y = cy > 8192 ? 900 : 15400; hs.vx = hs.vy = 0;
  }
  const st: Staged = stageScenario(w, sc, cx + (r() - 0.5) * 200, cy + (r() - 0.5) * 200, players);
  for (const s of [...st.a, ...st.b]) s.heading += (r() - 0.5) * 0.4;
  const fin = sc as Finale;
  if (fin.fit) for (const p of st.pilots) {
    if (fin.fit === 'up') upgrade(p.ship);
    else p.ship.setUpgrades([1, 0, 0, 0]);
    p.ship.hull = p.ship.hullMax; p.ship.shield = p.ship.shieldMax;
  }
  if (opts?.fit) for (const p of st.pilots) {
    const s = p.ship;
    opts.fit(s);
    s.hull = s.hullMax; s.shield = s.shieldMax;
  }
  // The finale's allies fly as the story's do (world.ts: tag 'ally', after the Ashgrave).
  if (fin.ashgrave && fin.mustLive) for (const s of st.a) if (!s.pilot) { s.tag = 'ally'; s.home = null; }
  if (fin.bellows) for (const s of st.b) if (s.tag === 'boss') h.bellowsOut(s, w.diff.bellows);
  if (fin.key.startsWith('rk-')) for (const s of st.b) if (s.tag === 'boss') w.patchAshgrave(s);
  let waveK = 0, pilotDown = false, waveAt = -1;
  const toughen = (s: Ship): void => { const k = DIFFICULTIES[diff].enfHull; s.hullMax = s.hull = Math.round(s.hullMax * k); s.shieldMax = s.shield = Math.round(s.shieldMax * k); };
  if (fin.enforcers) for (const s of st.b) { s.tag = 'enforcer'; toughen(s); }
  // A light-hull test the world flies on both sides is a mirror match but for the roles: side A is a patrol, side B
  // a pirate, and a pirate below a fifth of her hull turns tail and holds her fire (`think`) for good, so her foe
  // shot her in the back. Here she fights on as a patrol does (a tagged pirate never runs). With a pilot on side A
  // she runs, as she would in the game.
  if (!st.pilots.length && [...st.a, ...st.b].every((s) => s.cls < C_FRIGATE)) for (const s of st.b) s.tag = 'test';

  if (story) stageStoryFight(w, story, opts?.storyFlags);
  const addStoryShips = (): void => {
    for (const s of w.ships) {
      if (!s.alive || s.pilot || s.mother || s.tag === 'vip') continue;
      const team = s.tag === 'ally' ? st.a : st.b;
      if (!team.includes(s)) team.push(s);
    }
  };
  if (story) addStoryShips();
  opts?.setup?.(w, st);

  const f: Fight = { len: 0, winner: '-', survivors: 0, hullLeft: 0, shieldLeft: 0, shots: [0, 0], hits: [0, 0], dmgS: [0, 0], dmgH: [0, 0], down: -1, autoShots: [0, 0], autoHits: [0, 0], autoDmg: [0, 0] };
  let first = -1, lastKill = -1;
  const downAt = new Map<Ship, number>(), downs: number[] = [];
  const side = (s: Ship | null): number => (s ? sideOf(st, s) : -1);
  const count = (s: Ship, n: number): void => { const k = side(s); if (k >= 0) { f.shots[k] += n; if (first < 0) first = w.time; } };
  const orig = { damage: h.damage, fireMount: h.fireMount, fireFixed: h.fireFixed, fireGun: h.fireGun, fireMissile: h.fireMissile, fireAuto: h.fireAuto };
  h.fireMount = function (s: Ship, m: unknown, spec: { pellets: number }, ...rest: unknown[]) { count(s, spec.pellets); return orig.fireMount.call(w, s, m, spec, ...rest); };
  h.fireAuto = function (s: Ship, ...rest: unknown[]) { count(s, 1); const k = side(s); if (k >= 0) f.autoShots[k]++; return orig.fireAuto.call(w, s, ...rest); };
  h.fireFixed = function (s: Ship, ...rest: unknown[]) { count(s, 1); return orig.fireFixed.call(w, s, ...rest); };
  h.fireGun = function (s: Ship, ...rest: unknown[]) { count(s, 1); return orig.fireGun.call(w, s, ...rest); };
  h.fireMissile = function (s: Ship, ...rest: unknown[]) { count(s, 1); return orig.fireMissile.call(w, s, ...rest); };
  h.damage = function (s: Ship, dmg: number, x: number, y: number, z: number, attacker: Ship | null, ...rest: unknown[]) {
    const vs = side(s), as = side(attacker);
    const sh = s.shield, hu = s.hull;
    const out = orig.damage.call(w, s, dmg, x, y, z, attacker, ...rest);
    if (vs >= 0) {
      f.dmgS[vs] += Math.max(0, sh - s.shield);
      f.dmgH[vs] += Math.max(0, hu - Math.max(0, s.hull));
      // (An auto turret's hit: its damage is credited to the turret's own side.)
      if (rest[2] === 8 && as >= 0 && as !== vs) f.autoHits[as]++;
      if (rest[2] === 8 && as >= 0 && as !== vs) f.autoDmg[as] += Math.max(0, sh - s.shield) + Math.max(0, hu - Math.max(0, s.hull));
      if (s.shield <= 0 && !downAt.has(s)) downAt.set(s, w.time);
      if (!s.alive || s.hull <= 0) { if (downAt.has(s)) downs.push(w.time - downAt.get(s)!); }
    }
    if (as >= 0 && vs >= 0 && as !== vs) f.hits[as]++;
    return out;
  };

  const bots = new Map<Pilot, BotState>();
  const bear = { n: 0, a: 0, b: 0, o: 0, e: 0, j: 0 };
  for (const p of st.pilots) bots.set(p, { jinkT: 0, jink: 1, missileT: 0, out: false, pass: false, manT: 0 });
  const alive = (k: number): Ship[] => (k ? st.b : st.a).filter((s) => s.alive && (story || Math.hypot(s.x - cx, s.y - cy) < OUT));
  const t0 = w.time;
  let wasA = alive(0).length, wasB = alive(1).length;
  let storyWinner: Fight['winner'] = '-';
  while (w.time - t0 < sc.limit) {
    const foes = w.ships.filter((s) => s.alive && side(s) === 1);
    const vip = story?.beat === 'mara_run' ? w.ships.find((s) => s.alive && s.tag === 'vip') : undefined;
    const priority = vip ? foes.filter((s) => s.target === vip)
      : story?.beat === 'hive_descent' ? foes.filter((s) => s.tag === 'brood') : [];
    for (const p of w.pilots) {
      const mine = st.pilots.includes(p) && st.a.includes(p.ship) && p.ship.alive;
      const controls = mine ? bot(w, p, priority.length ? priority : foes, bots.get(p)!) : IDLE;
      if (mine && vip && (!foes.length || p.ship.mounts.length)) {
        // Turrets can keep firing at the attackers while the helm keeps station on the convoy.
        const nav = followConvoy(p, vip);
        controls.steer = nav.steer; controls.thrust = nav.thrust; controls.boost = false;
      }
      w.control(p, controls);
    }
    w.update(DT);
    if (story) {
      addStoryShips();
      if (w.story.flags.has(`${story.beat}:ok`) || w.story.flags.has(`${story.beat}:captured`)) {
        storyWinner = 'A'; break;
      }
      if (!w.host.ship.alive || w.story.retries || w.story.id !== story.beat) { storyWinner = 'B'; break; }
      continue;
    }
    if (process.env.BEAR && st.a[0]?.alive && st.b[0]?.alive) { const a = st.a[0], q = st.b[0], dd = Math.hypot(a.x - q.x, a.y - q.y); const ang = (s: Ship, o: Ship): number => Math.abs(wrap(Math.atan2(o.x - s.x, o.y - s.y) - s.heading)); bear.n++; if (dd < 400 && ang(a, q) < 0.3) bear.a++; if (dd < 400 && ang(q, a) < 0.3) bear.b++; if (q.opening > 0) bear.o++; if (q.extending) bear.e++; if (q.jinkT > 0) bear.j++; }
    if (process.env.TRACE2 && Math.floor(w.time * 60) % 30 === 0 && st.a[0] && st.b[0]) { const a = st.a[0], q = st.b[0]; const ang = (s: Ship, o: Ship): number => Math.abs(wrap(Math.atan2(o.x - s.x, o.y - s.y) - s.heading)); console.log((w.time - t0).toFixed(1), 'd', Math.round(Math.hypot(a.x - q.x, a.y - q.y)), 'offA', ang(a, q).toFixed(2), 'offB', ang(q, a).toFixed(2), 'vA', Math.round(a.speed), 'vB', Math.round(q.speed), 'hp', a.hull | 0, a.shield | 0, q.hull | 0, q.shield | 0, q.extending ? 'EXT' : '', q.jinkT > 0 ? 'J' : ''); }
    if (process.env.TRACE && Math.floor(w.time * 60) % 600 === 0) console.log((w.time - t0).toFixed(0), [...st.a, ...st.b].map((s) => `${s.alive ? "" : "X"}${s.hull | 0}/${s.shield | 0} d${Math.round(Math.hypot(s.x - cx, s.y - cy))} t${s.target ? sideOf(st, s.target) : "-"} fl${s.fleeing > 0 ? 1 : 0}${s.fleeFrom ? "F" : ""}`).join("  "), f.shots.join(","), f.hits.join(","));
    const na = alive(0).length, nb = alive(1).length;
    if (na < wasA || nb < wasB) lastKill = w.time;
    wasA = na; wasB = nb;
    if (fin.mustLive && st.pilots.some((p) => !p.ship.alive)) { pilotDown = true; break; }
    if (!nb && na && fin.waves && waveK < fin.waves.length) {
      // (The next wave ten seconds after the last ship of this one: ENFORCER_GAP.)
      if (waveAt < 0) waveAt = w.time + 10;
      if (w.time < waveAt) continue;
      waveAt = -1;
      // The next wave comes in on the pilot, as the story sends it (with an escort on HARD and ACE).
      const p = st.pilots[0].ship, last = waveK === fin.waves.length - 1, wave = [...fin.waves[waveK++], ...(last && DIFFICULTIES[diff].escort ? [F] : [])];
      wave.forEach((cls, k) => {
        const a = r() * Math.PI * 2, d = 1200 + k * 160;
        const s = w.placeShip(w.makeShip(R_HELIOS, cls, ROLE_PIRATE), p.x + Math.sin(a) * d, p.y + Math.cos(a) * d, 0);
        s.tag = 'enforcer'; s.committed = true; s.target = p; s.hauntX = cx; s.hauntY = cy;
        if (cls !== F || k < fin.waves![waveK - 1].length) toughen(s);
        st.b.push(s);
      });
      wasB = alive(1).length;
      continue;
    }
    if (!na || !nb) break;
  }
  const na = alive(0), nb = alive(1);
  if (process.env.BEAR) console.log('bear A', (bear.a / bear.n).toFixed(2), 'B', (bear.b / bear.n).toFixed(2), 'open', (bear.o / bear.n).toFixed(2), 'ext', (bear.e / bear.n).toFixed(2), 'jink', (bear.j / bear.n).toFixed(2));
  if (process.env.DEBUG) console.log(sc.key, seed, (w.time - t0).toFixed(1), st.a.map((s) => `${s.alive} ${Math.round(Math.hypot(s.x - cx, s.y - cy))} ${s.hull | 0}`).join(" "), "/", st.b.map((s) => `${s.alive} ${Math.round(Math.hypot(s.x - cx, s.y - cy))} ${s.hull | 0}`).join(" "));
  f.winner = story ? storyWinner : pilotDown ? 'B' : !nb.length && na.length ? 'A' : !na.length && nb.length ? 'B' : '-';
  const win = f.winner === 'A' ? na : f.winner === 'B' ? nb : [];
  f.survivors = win.length;
  f.hullLeft = win.length ? win.reduce((a, s) => a + s.hull / s.hullMax, 0) / win.length : 0;
  f.shieldLeft = win.length ? win.reduce((a, s) => a + (s.shieldMax ? s.shield / s.shieldMax : 0), 0) / win.length : 0;
  f.len = story ? w.time - t0 : first < 0 ? 0 : (f.winner === '-' ? w.time : lastKill) - first;
  downs.sort((a, b) => a - b);
  f.down = downs.length ? downs[downs.length >> 1] : -1;
  return f;
}
