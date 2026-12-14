/**
 * Combat tests: set matchups in open space, for the balance simulator (tools/balance/sim.ts) and for
 * feeling them in the game (`?scenario=<key>`, or OPTIONS > COMBAT TESTS on the title), which starts a
 * throwaway world that is never saved.
 *
 * Side A is the lawful side (and the pilots'); side B are raiders. Every ship in a test fights to the
 * end (`committed`): raiders do not stalk or break off from a pilot they cannot beat.
 */
import { C_BATTLECRUISER, C_CRUISER, C_DESTROYER, C_DREADNOUGHT, C_FIGHTER, C_FRIGATE, C_SHUTTLE, CLASSES, R_HELIOS, R_MORVAK } from './races';
import { ROLE_PATROL, ROLE_PIRATE, type Pilot, type Ship, type World } from './world';
import { hex } from '../render/color';
import { SECTOR, SPREAD } from '../world/sector';
import { surfaceDefOf, surfaceIndexOf } from '../world/surface';
import { BEATS } from './story';

export interface Scenario {
  key: string;
  name: string;
  /** Side A: classes, and which of them pilots fly (in the simulator, the scripted player bot). */
  a: { cls: number; pilot?: boolean; up?: boolean; turrets?: number }[];
  /** Side B (raiders): classes; or a titan of this class with her escorts and wing; or the Ashgrave (the story's last boss). */
  b: number[];
  titan?: number;
  ashgrave?: boolean;
  /** Not a fight in open space: a practice run down the Seam on the Spindle (game/trench.ts), in side A's first hull. */
  trench?: boolean;
  /** Seconds before the simulator calls it a draw. */
  limit: number;
}

const F = C_FIGHTER;
export const SCENARIOS: Scenario[] = [
  { key: 'player-duel', name: 'PLAYER FIGHTER V PIRATE FIGHTER', a: [{ cls: F, pilot: true }], b: [F], limit: 300 },
  { key: 'fighter-shuttle', name: 'FIGHTER V SHUTTLE', a: [{ cls: F }], b: [C_SHUTTLE], limit: 300 },
  { key: 'fighter-duel', name: 'FIGHTER V FIGHTER', a: [{ cls: F }], b: [F], limit: 300 },
  { key: 'shuttle-pirate', name: 'PLAYER SHUTTLE V PIRATE FIGHTER', a: [{ cls: C_SHUTTLE, pilot: true }], b: [F], limit: 300 },
  { key: '2fighters-frigate', name: '2 FIGHTERS V FRIGATE', a: [{ cls: F }, { cls: F }], b: [C_FRIGATE], limit: 400 },
  { key: '3fighters-frigate', name: '3 FIGHTERS V FRIGATE', a: [{ cls: F }, { cls: F }, { cls: F }], b: [C_FRIGATE], limit: 400 },
  { key: 'player-2pirates', name: 'PLAYER FIGHTER V 2 PIRATES', a: [{ cls: F, pilot: true }], b: [F, F], limit: 300 },
  { key: 'coop-frigate', name: '3 PLAYER FIGHTERS V FRIGATE', a: [{ cls: F, pilot: true }, { cls: F, pilot: true }, { cls: F, pilot: true }], b: [C_FRIGATE], limit: 400 },
  { key: 'frigate-destroyer', name: 'FRIGATE V DESTROYER', a: [{ cls: C_FRIGATE }], b: [C_DESTROYER], limit: 500 },
  { key: '2frigates-destroyer', name: '2 FRIGATES V DESTROYER', a: [{ cls: C_FRIGATE }, { cls: C_FRIGATE }], b: [C_DESTROYER], limit: 500 },
  { key: '3frigates-cruiser', name: '3 FRIGATES V CRUISER', a: [{ cls: C_FRIGATE }, { cls: C_FRIGATE }, { cls: C_FRIGATE }], b: [C_CRUISER], limit: 600 },
  { key: 'cruiser-battlecruiser', name: 'CRUISER V BATTLECRUISER', a: [{ cls: C_CRUISER }], b: [C_BATTLECRUISER], limit: 700 },
  { key: 'player-cruiser-gang', name: 'PLAYER CRUISER V PIRATE GANG', a: [{ cls: C_CRUISER, pilot: true }], b: [C_FRIGATE, C_FRIGATE, F, F, F], limit: 600 },
  // The difficulty pass: a lone pilot against a frigate, stock and upgraded (`up`: Mk III guns; shields Mk III,
  // engines Mk II, thrusters Mk III, boost Mk II), and the story's last boss.
  { key: 'player-frigate', name: 'PLAYER FIGHTER V FRIGATE', a: [{ cls: F, pilot: true }], b: [C_FRIGATE], limit: 400 },
  { key: 'ace-frigate', name: 'UPGRADED FIGHTER V FRIGATE', a: [{ cls: F, pilot: true, up: true }], b: [C_FRIGATE], limit: 400 },
  { key: 'ace-duel', name: 'UPGRADED FIGHTER V PIRATE FIGHTER', a: [{ cls: F, pilot: true, up: true }], b: [F], limit: 300 },
  { key: 'fighter-ashgrave', name: 'UPGRADED FIGHTER V ASHGRAVE', a: [{ cls: F, pilot: true, up: true }], b: [], ashgrave: true, limit: 600 },
  { key: 'dread-ashgrave', name: 'UPGRADED DREADNOUGHT V ASHGRAVE', a: [{ cls: C_DREADNOUGHT, pilot: true, up: true }], b: [], ashgrave: true, limit: 900 },
  { key: 'party-ashgrave', name: '3 UPGRADED CRUISERS V ASHGRAVE', a: [{ cls: C_CRUISER, pilot: true, up: true }, { cls: C_CRUISER, pilot: true, up: true }, { cls: C_CRUISER, pilot: true, up: true }], b: [], ashgrave: true, limit: 900 },
  { key: 'player-dread-titan', name: 'PLAYER DREADNOUGHT V TITAN', a: [{ cls: C_DREADNOUGHT, pilot: true }], b: [], titan: C_DREADNOUGHT, limit: 900 },
  // The auto turrets' controls (docs/turrets.md): a pilot's frigate, and two, against an NPC destroyer, which the turrets must not change much.
  { key: 'player-frigate-destroyer', name: 'PLAYER FRIGATE V DESTROYER', a: [{ cls: C_FRIGATE, pilot: true }], b: [C_DESTROYER], limit: 500 },
  { key: 'player-2frigates-destroyer', name: '2 PLAYER FRIGATES V DESTROYER', a: [{ cls: C_FRIGATE, pilot: true }, { cls: C_FRIGATE, pilot: true }], b: [C_DESTROYER], limit: 500 },
  // (The balance simulator skips it: it is a run, not a matchup.)
  { key: 'trench', name: 'THE SEAM: TRENCH RUN PRACTICE', a: [{ cls: F, pilot: true }], b: [], trench: true, limit: 600 },
];

/** Story scenarios start the actual beat so its spawns, waves and outcome stay in sync with the campaign. */
export interface StoryScenario extends Scenario {
  beat: string;
  sector: number;
  flags?: readonly string[];
}

function storyScenario(key: string, beat: string, sector: number, cap: number, flags?: readonly string[]): StoryScenario {
  const entry = BEATS.find((b) => b.id === beat)!;
  return { key: `story-${key}`, name: entry.title, beat, sector, flags, a: [{ cls: F, pilot: true }], b: [], limit: entry.limit ?? cap };
}

export const STORY_SCENARIOS: StoryScenario[] = [
  storyScenario('tail', 'tail', 0, 100),
  storyScenario('hauler', 'cache_lost', 0, 120),
  storyScenario('brood', 'hive_descent', surfaceIndexOf(2, 'LUMEN SHARD'), 600),
  storyScenario('hunted', 'hunted', 0, 600),
  storyScenario('double-cross', 'double_cross', 0, 600, ['sold_out']),
  storyScenario('escort', 'mara_run', 0, 900, ['hunted:ok']),
  storyScenario('ashgrave', 'ashgrave', 0, 900, ['trench_run:ok']),
  storyScenario('last-stand', 'last_stand', 4, 900, ['ashgrave:ok']),
];

export function scenarioByKey(key: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.key === key) ?? STORY_SCENARIOS.find((s) => s.key === key);
}

/** Start a fresh fight attempt, advancing the briefing and choosing READY where the beat asks for it. */
export function stageStoryFight(w: World, sc: StoryScenario, flags: readonly string[] = sc.flags ?? []): void {
  const story = w.story;
  story.resume({ id: sc.beat, flags: [...flags], timer: -1, log: [], complete: false, ending: '' });
  for (let i = 0; story.talking && i < 200; i++) {
    if (story.choosing) {
      const ready = story.choices.findIndex((c) => c.act === 'ready');
      w.storyPick(w.host, Math.max(0, ready));
    } else {
      story.chars = 999;
      story.advance();
    }
  }
  story.update(0);
  if (story.id !== sc.beat || !story.fighting) throw new Error(`Could not start ${sc.key} in sector ${w.sectorIndex}`);
  const vip = w.ships.find((s) => s.alive && s.tag === 'vip');
  if (vip) {
    const p = w.host.ship;
    const angle = vip.heading + Math.PI * 0.3;
    p.x = vip.x + Math.sin(angle) * 500;
    p.y = vip.y + Math.cos(angle) * 500;
    p.heading = vip.heading;
  }
  // The brood fight starts where the party comes down (world.ts enterSurface), 2,800-3,600 from the hive,
  // so the hive's guard swarm and spitters spawn as they do in the game.
  const sd = surfaceDefOf(w.sectorIndex);
  if (sd?.hive) {
    const p = w.host.ship;
    p.x = sd.descent.x; p.y = sd.descent.y; p.heading = sd.descent.heading;
    p.vx = p.vy = 0; p.angVel = 0;
  }
}

export interface Staged {
  /** The ships each side started with (a titan's wing joins side B as she launches it: see `sideOf`). */
  a: Ship[];
  b: Ship[];
  /** The pilots seated on side A, in order. */
  pilots: Pilot[];
}

/** Which side a ship fights for in a staged test (0 = A, 1 = B, -1 = neither): a wing fighter goes with her mother. */
export function sideOf(st: Staged, s: Ship): number {
  for (let o: Ship | null = s, k = 0; o && k < 4; o = o.mother, k++) {
    if (st.a.includes(o)) return 0;
    if (st.b.includes(o)) return 1;
  }
  return -1;
}

const RACE_A = R_HELIOS, RACE_B = R_MORVAK;

/**
 * Stage a test about (cx, cy): side A to the west facing east, side B to the east facing west.
 * `pilots` take side A's pilot slots in order (their ships are changed to the slot's class, hull and
 * shields full); slots past the pilots given are flown by the world. With `fly`, the first pilot takes
 * side A's first ship even where the test has the world fly it. Returns the ships of each side.
 */
export function stageScenario(w: World, sc: Scenario, cx: number, cy: number, pilots: Pilot[], fly = false): Staged {
  const big = (cls: number): number => CLASSES[cls].length;
  const widest = Math.max(...sc.a.map((e) => big(e.cls)), ...sc.b.map(big), sc.titan !== undefined ? big(sc.titan) * 2 : 0, sc.ashgrave ? big(C_DREADNOUGHT) : 0);
  const gap = 900 + widest * 0.8;
  const st: Staged = { a: [], b: [], pilots: [] };
  // A patrol fights only near her home: give side A's lawful ships a home here (the nearest base, moved).
  const base = w.stations.reduce((m, s) => (Math.hypot(s.x - cx, s.y - cy) < Math.hypot(m.x - cx, m.y - cy) ? s : m), w.stations[0]);
  const home = base ? Object.create(base, { x: { value: cx }, y: { value: cy } }) as typeof base : null;
  const spot = (k: number, n: number, cls: number): number => (k - (n - 1) / 2) * (big(cls) + 90);
  let seat = 0;
  sc.a.forEach((e, k) => {
    const x = cx - gap / 2, y = cy + spot(k, sc.a.length, e.cls);
    const pilot = e.pilot || (fly && k === 0) ? pilots[seat++] : undefined;
    let s: Ship;
    if (pilot) {
      w.chooseStarter(pilot, RACE_A, e.cls);
      s = pilot.ship;
      s.x = x; s.y = y; s.heading = Math.PI / 2; s.vx = s.vy = 0; s.angVel = 0;
      // (`turrets`: the AUTO TURRETS level; `up` fits everything else.)
      if (e.up) upgrade(s, e.turrets ?? 0);
      else if (e.turrets) s.setUpgrades([0, 0, 0, 0, e.turrets]);
      s.hull = s.hullMax; s.shield = s.shieldMax;
      st.pilots.push(pilot);
    } else {
      s = w.placeShip(w.makeShip(RACE_A, e.cls, ROLE_PATROL), x, y, Math.PI / 2);
      s.home = home;
      s.committed = true;
    }
    st.a.push(s);
  });
  if (sc.titan !== undefined) {
    const t = w.spawnTitan(false, sc.titan);
    const dx = cx + gap / 2 + t.half - t.x, dy = cy - t.y;
    for (const s of w.ships) if (s === t || s.mother === t) {
      s.x += dx; s.y += dy;
      s.committed = true;
      st.b.push(s);
    }
    // Her loop: a tight ring about the test, so she stays in the fight.
    const ox = cx + gap / 2, n = 5;
    t.route = [];
    for (let k = 0; k < n; k++) t.route.push(ox + Math.sin((k * 2 * Math.PI) / n) * 500, cy + Math.cos((k * 2 * Math.PI) / n) * 500);
    t.routeK = 0;
    t.hauntX = ox; t.hauntY = cy;
  }
  if (sc.ashgrave) {
    const s = w.placeAshgrave(cx + gap / 2, cy, -Math.PI / 2);
    s.committed = true;
    s.hauntX = cx; s.hauntY = cy;
    st.b.push(s);
  }
  sc.b.forEach((cls, k) => {
    const s = w.placeShip(w.makeShip(RACE_B, cls, ROLE_PIRATE), cx + gap / 2, cy + spot(k, sc.b.length, cls), -Math.PI / 2);
    s.committed = true;
    s.hauntX = cx; s.hauntY = cy;
    st.b.push(s);
  });
  for (const s of [...st.a, ...st.b]) { s.inst.x = s.x; s.inst.y = s.y; s.inst.yaw = s.heading; }
  return st;
}

/** A well-kept ship: Mk III guns; shields Mk III, engines Mk II, thrusters Mk III, boost Mk II; auto turrets as asked (none by default). */
export function upgrade(s: Ship, turrets = 0): void {
  s.setUpgrades([3, 2, 3, 2, turrets]);
  for (const f of s.fixed) if (f) f.tier = 3;
  for (const m of s.mounts) m.tier = 3;
}

/** A patch of open space, away from the gate, the bases, rocks and nebulae, as far in from the sector's edge as can be. */
export function openSpace(w: World): [number, number] {
  // (Searched over the spread layout on the same grid of points as before it was spread.)
  const S = SPREAD;
  let best: [number, number] = [SECTOR / 2, SECTOR / 2], bestIn = -1;
  for (let y = 2500 * S; y < 14000 * S; y += 500 * S)
    for (let x = 2500 * S; x < 14000 * S; x += 500 * S) {
      const inward = Math.min(x, y, SECTOR - x, SECTOR - y);
      if (inward <= bestIn) continue;
      if (w.sector.nebulaAt(x, y) > 20) continue;
      if (Math.hypot(x - w.gate.x, y - w.gate.y) < 4000) continue;
      if (w.stations.some((s) => Math.hypot(x - s.x, y - s.y) < 4500)) continue;
      if (w.rocks.some((r) => Math.hypot(x - r.x, y - r.y) < 1500)) continue;
      best = [x, y]; bestIn = inward;
    }
  return best;
}

/**
 * A new world as a combat test: past the story's opening talk, with no traffic, patrols or raids (it
 * is never saved), and the test staged in open space with the host flying side A's first ship.
 */
export function startCombatTest(w: World, sc: Scenario): Staged {
  const story = w.story;
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 100 && story.talking && !story.choosing; i++) story.advance();
    if (story.choosing) w.chooseReply(0);
  }
  w.combatTest = true;
  const storyFight = 'beat' in sc ? sc as StoryScenario : undefined;
  if (storyFight && w.sectorIndex !== storyFight.sector) w.loadSector(storyFight.sector, false);
  for (const s of w.ships) if (!s.pilot) s.alive = false;
  if (sc.trench) {
    // The Seam: side A's first hull, straight down at its mouth (the run's own clock, guns and fighters).
    w.chooseStarter(w.host, RACE_A, sc.a[0].cls);
    if (sc.a[0].up) upgrade(w.host.ship);
    w.practiceTrench();
    w.trench.practice = true;
    w.host.messages.length = 0;
    w.say(`COMBAT TEST - ${sc.name}`, hex(0xf2d36b));
    return { a: [w.host.ship], b: [], pilots: [w.host] };
  }
  const [cx, cy] = openSpace(w);
  const st = stageScenario(w, sc, cx, cy, [w.host], true);
  if (storyFight) {
    stageStoryFight(w, storyFight);
    for (const s of w.ships) {
      if (!s.alive || s.pilot || s.tag === 'vip') continue;
      (s.tag === 'ally' ? st.a : st.b).push(s);
    }
  }
  // The opening story is advanced to put the pilot in flight. Its messages belong to the campaign.
  w.host.messages.length = 0;
  w.say(`COMBAT TEST - ${sc.name}`, hex(0xf2d36b));
  return st;
}
