/**
 * Several pilots in one (headless) World: each flies and fires on the one beat grid, their purses,
 * holds and contracts stay their own, a kill goes to the pilot whose shot it was, they cannot hurt
 * each other, one docks or dies while the others play on, and maneuvers and locks are per pilot.
 * Then the things that must not have moved: a single-pilot save round-trips, and a save written
 * before there were pilots loads as it did.
 *
 * Boarding together (phase 5): two pilots board one ship and share her interior while space runs
 * on (her engines dead, her guns still firing at whoever is outside); the crew go for the nearest
 * boarder; kills, credits and medkits are each boarder's own; the bridge's prize is split; a reactor
 * breach with one out and one lost; a latched ship shot away and the escape pod; dying aboard.
 *
 *   npm run test:mp
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { drawManeuverEcho, drawManeuverFx, maneuverFx } from '../../src/render/maneuverFx';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { C_CRUISER, C_DESTROYER, C_FIGHTER, C_SHUTTLE, R_HELIOS, R_VEX } from '../../src/game/races';
import { ST_DEN, ST_MILITARY, ST_SENSOR } from '../../src/game/economy';
import { B_PD, B_PORT, B_STARBOARD, B_HELM, ROLE_MERCHANT, ROLE_PATROL, ROLE_PIRATE, World, berthGlide, dockPose, crewSeats, gunBatteries, gunnerOf, mountBattery, seatOf, type Controls, type DockPose, type Pilot, type Ship } from '../../src/game/world';
import { journalEntries } from '../../src/game/quests';
import { Boarding, FOOT_REST, type Avatar, type FootCommand, type FootControls } from '../../src/game/boarding';
import { spots, standBy } from './boardbot';
import { generateDeck } from '../../src/game/boardingDeck';
import type { BoardingSetup } from '../../src/game/boarding';
import { LEGACY_HULL, SAVE_VERSION, spreadPilot, type SaveData } from '../../src/game/save';
import { ELITE_ODDS } from '../../src/game/world';
import { TIER_DMG, U_TURRETS, cleanUpgrades, paintPrice, upgradePrice, upgradeResale } from '../../src/game/outfit';
import { cleanPilot } from '../../src/game/keep';
import { WEAPONS, W_CANNON } from '../../src/game/weapons';
import { CLASSES, C_FREIGHTER, C_FRIGATE, C_TRANSPORT } from '../../src/game/races';
import { FIN_CHROME, FIN_GOLD, FIN_STOCK } from '../../src/render/metal';
import { SECTORS } from '../../src/world/sector';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };

const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
/** The world's private parts the test reaches for. */
type Hidden = {
  kill(s: Ship, by: Ship | null): void;
  spawnPirates(n: number, x: number, y: number, prey: Ship | null, classes?: number[]): Ship[];
  raidTimer: number; distressTimer: number; beatNow: number;
  boardingSetup(s: Ship): BoardingSetup;
  placeShip(s: Ship, x: number, y: number, heading: number): Ship;
  startVisit(s: Ship, st: World['stations'][number]): boolean;
  visitClock: number;
};
const hid = (w: World): Hidden => w as unknown as Hidden;

const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
type Fly = (p: Pilot) => Partial<Controls> | null;
/** Run the world for `n` frames: every pilot who is not flown by the world gets controls (idle unless `fly` says otherwise). */
function run(w: World, n: number, fly: Fly = () => null, each?: () => void): void {
  for (let i = 0; i < n; i++) {
    for (const p of w.pilots) if (!p.auto) w.control(p, { ...IDLE, ...(fly(p) ?? {}) });
    each?.();
    w.update(1 / 60);
  }
}
/** No raids, no distress calls, no raiders: the test brings its own trouble. */
function quiet(w: World): void {
  hid(w).raidTimer = 1e9;
  hid(w).distressTimer = 1e9;
  for (const s of w.ships) if (s.role >= 3 && !s.pilot) s.alive = false;
}
/** Hear the story's contact out, so nothing waits on the comms channel. */
function talk(w: World): void {
  const s = w.story;
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 100 && s.talking && !s.choosing; i++) s.advance();
    if (s.choosing) w.chooseReply(0);
  }
}
/** A stretch of empty space: no rocks, bases, gate or nebula near. */
function openSpace(w: World): [number, number] {
  for (let y = 1500; y < 15000; y += 500)
    for (let x = 1500; x < 15000; x += 500) {
      if (w.sector.nebulaAt(x, y) > 20) continue;
      if (Math.hypot(x - w.gate.x, y - w.gate.y) < 3000) continue;
      if (w.stations.some((s) => Math.hypot(x - s.x, y - s.y) < 3000)) continue;
      if (w.rocks.some((r) => Math.hypot(x - r.x, y - r.y) < 900)) continue;
      if (w.wrecks.some((r) => Math.hypot(x - r.x, y - r.y) < 2500)) continue;
      return [x, y];
    }
  throw new Error('no open space in this sector');
}
function put(s: Ship, x: number, y: number, heading = 0): void {
  s.x = x; s.y = y; s.heading = heading; s.vx = s.vy = 0; s.angVel = 0;
}
const said = (p: Pilot, text: string): boolean => p.messages.some((m) => m.text.includes(text));
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

// ---- two pilots, one world ---------------------------------------------------------------------------
console.log('Two pilots in one world:');
const w = new World(models, stacks);
talk(w);
const a = w.host;
const b = w.addPilot({ name: 'BEE' });
check(w.pilots.length === 2 && w.pilots[0] === a && w.local === a, 'pilot 0 is the host and the local pilot; a second pilot joins');
check(a.ship.pilot === a && b.ship.pilot === b && w.ships.includes(a.ship) && w.ships.includes(b.ship), 'each ship knows its pilot, and both are in the world');
check(a.id !== b.id && a.color !== b.color && b.name === 'BEE', 'pilots have an id, a name and a colour of their own');
check(said(a, 'BEE HAS JOINED') && said(b, 'BEE HAS JOINED'), 'news of the world reaches every pilot');
w.tell(b, 'ONLY FOR BEE', 0);
check(said(b, 'ONLY FOR BEE') && !said(a, 'ONLY FOR BEE'), 'a message for one pilot reaches only that pilot');
quiet(w);
const [ox, oy] = openSpace(w);

// Both fly, on their own controls.
put(a.ship, ox, oy);
put(b.ship, ox + 400, oy);
run(w, 90, (p) => (p === a ? { thrust: 1 } : { steer: 1 }));
check(a.ship.y > oy + 60 && Math.abs(a.ship.heading) < 0.01, 'pilot 1 flies straight ahead under thrust');
check(Math.abs(b.ship.heading) > 0.5 && Math.hypot(b.ship.x - ox - 400, b.ship.y - oy) < 20, 'while pilot 2 turns on the spot: each ship answers its own controls');

// Both fire, and every shot of either falls on the one sixteenth grid.
put(a.ship, ox, oy);
put(b.ship, ox + 400, oy);
w.chooseStarter(a, b.ship.race, b.ship.cls); // the same hull and guns, so the same rhythm
put(a.ship, ox, oy);
const lines = new Map<Pilot, number[]>([[a, []], [b, []]]);
let offGrid = 0, lastLine = Math.floor(hid(w).beatNow * 4);
for (let i = 0; i < 200; i++) {
  const line = Math.floor(hid(w).beatNow * 4), crossed = line > lastLine;
  lastLine = line;
  for (const p of w.pilots) {
    const before = w.bolts.filter((q) => q.owner === p.ship).length;
    w.control(p, { ...IDLE, fire: true });
    if (w.bolts.filter((q) => q.owner === p.ship).length > before) {
      if (!crossed) offGrid++;
      const l = lines.get(p)!;
      if (l[l.length - 1] !== line) l.push(line);
    }
  }
  w.update(1 / 60);
}
const la = lines.get(a)!, lb = lines.get(b)!;
const steps = (l: number[]): Set<number> => new Set(l.slice(1).map((v, i) => v - l[i]));
check(la.length >= 5 && lb.length >= 5, `both fire (${la.length} and ${lb.length} volleys in 3.3 s)`);
check(offGrid === 0, 'every shot leaves on a frame that crosses a sixteenth line');
check(steps(la).size === 1 && steps(lb).size === 1 && [...steps(la)][0] >= 1, `each keeps its guns' own even spacing (every ${[...steps(la)][0]} sixteenths)`);
check(same(la, lb), 'and the two pilots fire on the same lines: one grid for everybody');
run(w, 90);

// ---- one docks while the other flies; purses, holds and contracts stay separate ----------------------
console.log('One docks while the other flies:');
const st = w.stations[0];
put(b.ship, st.x + st.dockRange - 30, st.y);
put(a.ship, ox, oy);
run(w, 3);
check(b.dockPrompt === st && a.dockPrompt === null, 'the dock prompt is the pilot\'s who is at the station');
w.beginDock(b, st);
for (let i = 0; i < 1500 && !b.docked; i++) run(w, 1, (p) => (p === a ? { thrust: 1 } : null));
check(b.docked === st && b.dockedEvent === st, 'pilot 2 docks (and is told to open the base)');
check(a.docked === null && a.dockedEvent === null && !a.berthed && b.berthed, 'pilot 1 is still out in space');
check(Math.hypot(a.ship.x - ox, a.ship.y - oy) > 200, 'and flew on all the while');
const ca = a.credits, cb = b.credits;
const bought = w.buy(b, 0, 2);
check(bought.startsWith('BOUGHT 2') && b.cargo[0] === 2 && a.cargo[0] === 0, 'pilot 2 buys fuel: it is in their hold, not pilot 1\'s');
check(b.credits < cb && a.credits === ca, 'and paid for from their purse alone');
// Cargo a delivery contract needs stays aboard: the rest sells, and the counter says why the rest cannot.
{
  const job = { ...st.missions[0], kind: 'deliver' as const, good: 0, qty: 2, done: false, failed: false, side: undefined, target: (st.index + 1) % w.stations.length };
  b.missions.push(job);
  w.buy(b, 0, 1);
  check(w.promised(b, 0) === 2 && w.sell(b, 0, 5) === `SOLD 1 FUEL FOR ${st.market.sellPrice(0, b.standing[st.def.race])} CR (2 KEPT FOR A CONTRACT)` && b.cargo[0] === 2,
    'with 3 fuel aboard and 2 promised to a contract, only the free 1 sells');
  check(w.sell(b, 0, 1) === 'THAT FUEL IS PROMISED TO A CONTRACT' && b.cargo[0] === 2, 'the rest is refused, and says why');
  b.missions.splice(b.missions.indexOf(job), 1);
}
// A delivery short of its goods (lost when shot down, say) completes the moment the rest is bought at its own counter.
{
  const job = { ...st.missions[0], kind: 'deliver' as const, good: 0, qty: 3, done: false, failed: false, side: undefined, target: st.index };
  b.missions.push(job);
  w.buy(b, 0, 1);
  check(job.done && b.cargo[0] === 0, 'two aboard of three: buying the third at the port it is bound for completes it at once');
  b.missions.splice(b.missions.indexOf(job), 1);
  w.buy(b, 0, 2);
}
// In warp a ship is held in the drive's field: a rock in her way neither hits nor shoves her.
{
  const rock = w.rocks[0], s = b.ship, hull = s.hull, x = s.x, y = s.y;
  const was = { x: rock.x, y: rock.y };
  rock.x = s.x + 2; rock.y = s.y; s.vx = -400; s.vy = 0;
  b.warp.phase = 3;
  (hid(w) as unknown as { collide(s: Ship, r: typeof rock): boolean }).collide(s, rock);
  check(s.hull === hull && s.x === x && s.y === y && s.vx === -400, 'a rock passes a ship in warp without a scratch');
  b.warp.phase = 0;
  (hid(w) as unknown as { collide(s: Ship, r: typeof rock): boolean }).collide(s, rock);
  check(s.hull < hull || s.x !== x || s.vx !== -400, 'and out of warp the same rock does hit');
  rock.x = was.x; rock.y = was.y; s.vx = 0; s.hull = hull; put(s, x, y);
}
check(w.buy(a, 0, 1) === '', 'pilot 1 cannot trade: they are not docked');
const mi = Math.max(0, st.missions.findIndex((m) => m.kind === 'bounty'));
const offered = st.missions[mi];
w.acceptMission(b, st, mi);
check(b.missions.length === 1 && b.missions[0] === offered && a.missions.length === 0, 'a contract pilot 2 signs is on their books only');
check(b.tracked === offered && a.tracked === null, 'and it is their HUD that tracks it');
w.adjustStanding(b, 3, 5, '');
check(b.standing[3] === 5 && a.standing[3] === 0, 'standing is each pilot\'s own');
check(w.partyRating === a.combatRating + b.combatRating && w.escortPlan(3000).size > new World(models, stacks).escortPlan(3000).size, 'encounters are sized for the party: a convoy with two pilots draws more raiders than one');
w.undock(b);
run(w, 240);
check(!b.berthed && b.docked === null, 'pilot 2 launches again');

// ---- kills, bounties and the law follow the pilot whose shot it was ----------------------------------
console.log('Kill credit and consequences:');
quiet(w);
run(w, 2);
put(a.ship, ox, oy);
put(b.ship, ox + 2500, oy);
a.ship.hull = a.ship.hullMax; b.ship.hull = b.ship.hullMax;
const [raider] = hid(w).spawnPirates(1, b.ship.x, b.ship.y + 140, null, [0]);
raider.hull = 1; raider.shield = 0; raider.shieldMax = 0;
const k0 = { ak: a.kills, bk: b.kills, ac: a.credits, bc: b.credits, prog: offered.progress, as: [...a.standing], wk: w.waveKills };
let paid = -1;
for (let i = 0; i < 600 && raider.alive; i++) {
  put(raider, b.ship.x, b.ship.y + 140);
  put(b.ship, ox + 2500, oy);
  run(w, 1, (p) => (p === b ? { fire: true, aimX: raider.x, aimY: raider.y, aimValid: true } : null));
  if (!raider.alive) paid = b.credits - k0.bc;
}
check(!raider.alive, 'pilot 2 shoots a raider down');
check(b.kills === k0.bk + 1 && a.kills === k0.ak, 'the kill is pilot 2\'s');
check(paid === 30 && a.credits === k0.ac, 'and so is the bounty (+30 CR)');
check(offered.kind !== 'bounty' || offered.progress === k0.prog + 1, 'it counts toward pilot 2\'s bounty contract');
check(same(a.standing, k0.as), 'pilot 1\'s standing does not move for it');
check(w.waveKills === k0.wk + 1, 'pirate pressure is the world\'s: the kill counts toward the shared wave');
check(said(b, 'DESTROYED') && !said(a, 'DESTROYED'), 'only pilot 2 is told');

// No friendly fire.
put(a.ship, ox, oy + 140);
put(b.ship, ox, oy);
a.ship.shield = a.ship.shieldMax; a.ship.hull = a.ship.hullMax; a.ship.hitT = 99;
const shots0 = w.bolts.length;
let fired = 0;
run(w, 150, (p) => (p === b ? { fire: true, aimX: a.ship.x, aimY: a.ship.y, aimValid: true } : null), () => {
  fired = Math.max(fired, w.bolts.length - shots0);
  put(a.ship, ox, oy + 140);
  put(b.ship, ox, oy);
});
check(fired > 0, 'pilot 2 fires straight at pilot 1');
check(a.ship.hitT >= 99 && a.ship.hull === a.ship.hullMax && a.ship.shield === a.ship.shieldMax, 'and nothing touches them: no friendly fire');
check(!w.hostile(a.ship, b.ship) && !w.hostile(b.ship, a.ship) && b.lockOn !== a.ship, 'pilots are never hostile to each other, and cannot be locked');
// Nor on a friendly merchant: pilot 2's shots go through her, and she asks pilot 2 (only) what that was. Told to die,
// she turns on pilot 2 alone, and from then on pilot 2's shots hit her (docs/superpowers/specs/2026-12-17-friendly-fire-design.md).
const merchant = w.ships.find((s) => s.alive && s.role === ROLE_MERCHANT && !s.escortOf)!;
const sb = b.standing[merchant.race], sa = a.standing[merchant.race];
put(a.ship, ox - 3000 < 200 ? ox + 3000 : ox - 3000, oy);
merchant.hitT = 99;
const pinM = (): void => { put(merchant, ox, oy + 140); put(b.ship, ox, oy); };
for (let i = 0; i < 90; i++) { pinM(); run(w, 1, (p) => (p === b ? { fire: true, aimX: merchant.x, aimY: merchant.y, aimValid: true } : null)); }
check(merchant.hitT >= 99 && merchant.provoked === 0 && b.standing[merchant.race] === sb, 'a friendly merchant pilot 2 shoots at takes no harm, and no standing is lost');
check(b.strayHail?.ship === merchant && a.strayHail === null, 'she hails pilot 2, and only pilot 2');
w.answerStray(b, 1);
for (let i = 0; i < 600 && merchant.hitT >= 1; i++) { pinM(); run(w, 1, (p) => (p === b ? { fire: true, aimX: merchant.x, aimY: merchant.y, aimValid: true } : null)); }
check(merchant.hitT < 1 && merchant.provokedBy === b, 'told DIE, VILE SCUM!, she is pilot 2\'s to hit, and knows who did it');
check(w.hostile(b.ship, merchant) && !w.hostile(a.ship, merchant), 'she turns on pilot 2, not on pilot 1');
check(b.standing[merchant.race] < sb && a.standing[merchant.race] === sa, 'and it is pilot 2\'s standing that suffers');
for (const s of w.ships) s.provoked = 0;
merchant.hull = merchant.hullMax;

// ---- one dies and respawns while the other plays on --------------------------------------------------
console.log('One is shot down while the other plays on:');
quiet(w);
put(a.ship, ox, oy);
put(b.ship, ox + 1500, oy);
a.credits = 2000;
const bc = b.credits, by = b.ship.y;
hid(w).kill(a.ship, null);
check(!a.ship.alive && a.deadTimer > 3 && b.ship.alive && b.deadTimer === 0, 'pilot 1 is destroyed; pilot 2 is not');
check(said(a, 'YOUR SHIP WAS DESTROYED') && !said(b, 'YOUR SHIP WAS DESTROYED'), 'only pilot 1 is told');
run(w, 120, (p) => (p === b ? { thrust: 1 } : { thrust: 1, fire: true }));
check(!a.ship.alive && b.ship.alive && b.ship.y > by + 60, 'pilot 2 flies on while pilot 1 waits');
check(w.ships.includes(a.ship), 'the lost ship stays on the books until its pilot is back');
run(w, 120, (p) => (p === b ? { thrust: 1 } : null));
check(a.ship.alive && a.ship.hull === a.ship.hullMax, 'pilot 1 respawns');
check(a.credits === 1800 && b.credits === bc, 'at a cost to pilot 1 alone (a tenth of their credits)');

// ---- maneuvers and locks are each pilot's own --------------------------------------------------------
console.log('Maneuvers and locks:');
quiet(w);
put(a.ship, ox, oy);
put(b.ship, ox + 6000 > 15500 ? ox - 6000 : ox + 6000, oy);
a.ship.boost = 1; b.ship.boost = 1;
run(w, 2);
check(w.startManeuver(b, 'roll', 1) && b.maneuver?.kind === 'roll' && a.maneuver === null, 'pilot 2 barrel-rolls; pilot 1 does not');
run(w, 10);
check(b.dodging && !a.dodging, 'shots pass through pilot 2 mid-roll, not through pilot 1');
check(!w.startManeuver(b, 'kick', 0), 'pilot 2 cannot start another while it runs');
check(w.startManeuver(a, 'kick', 0) && a.maneuver?.kind === 'kick' && b.maneuver?.kind === 'roll', 'but pilot 1 can start one of their own');
check(a.ship.boost < 1 && b.ship.boost < 1, 'each paid from their own boost meter');
run(w, 120);
check(a.maneuver === null && b.maneuver === null, 'both finish');
{
  const cam = new Camera(), image = new FrameBuffer();
  image.resize(320, 180);
  const renderer = new StackRenderer(image, cam);
  const flight = new World(models, renderer, { multiplayer: true });
  flight.loadSector(0, false);
  quiet(flight);
  flight.chooseStarter(flight.host, R_HELIOS, C_FIGHTER);
  const ship = flight.host.ship;
  ship.heading = 0;
  ship.vy = 95;
  ship.boost = ship.boostMax;
  run(flight, 1);
  flight.beginFrame();
  check(flight.startManeuver(flight.host, 'jink', 1), 'a fighter starts a jink');
  const start = { ...ship.inst };
  maneuverFx(ship);
  for (let i = 0; i < 12; i++) { run(flight, 1); maneuverFx(ship); }
  const fx = maneuverFx(ship);
  const first = fx?.poses[0].inst;
  check(first?.x === start.x && first.y === start.y && first.x !== ship.inst.x,
    'jink records the actual old pose as the fighter weaves away');
  if (fx) {
    cam.set({ tx: ship.inst.x, ty: ship.inst.y, tz: ship.inst.z, yaw: 0.48, pitch: 0.88, fov: 0, zoom: 60 / ship.length });
    cam.update(image.width, image.height);
    image.beginFrame();
    renderer.draw(ship.inst);
    const color = image.color.slice(), depth = image.depth.slice(), ids = image.ids.slice();
    drawManeuverEcho(renderer, ship, fx);
    check(image.color.some((c, i) => ids[i] === 0 && c !== color[i]), 'jink echoes appear behind the fighter');
    drawManeuverFx(image, cam, ship, fx, renderer);
    check(image.depth.every((d, i) => d === depth[i] && image.ids[i] === ids[i]),
      'jink echoes and sparks leave depth and object IDs available to the scene');
  }
}
const [mark] = hid(w).spawnPirates(1, a.ship.x, a.ship.y + 300, null, [0]);
put(mark, a.ship.x, a.ship.y + 300);
// (Her race special held back: these checks are of the pilot's lock and launcher. The race is the world's dice,
// and a Helios raider, hit by a destroyer far stronger than her, runs and cloaks, which rightly ends the lock.)
mark.spCd = 1e9;
w.selectAt(a, mark.x, mark.y);
check(a.selected === mark && b.selected === null, 'a target pilot 1 selects is their selection only');
// No launcher, no lock: a hull without missiles only marks what it selects.
const hullAs = (cls: number): void => { const c = a.credits; a.credits = 1e8; w.buyShip(a, a.ship.race, cls); a.credits = c; w.selectAt(a, mark.x, mark.y); };
const keepMark = (): void => { put(mark, a.ship.x, a.ship.y + 300); mark.hull = mark.hullMax; a.ship.hull = a.ship.hullMax; a.ship.shield = a.ship.shieldMax; };
hullAs(C_SHUTTLE);
run(w, 200, () => null, keepMark);
check(a.selected === mark && !w.missileArmed(a) && a.lockOn === null && a.lock === null && a.lockT === 0, 'in a shuttle, with no launcher, the selected raider is marked but never locked');
hullAs(C_FIGHTER);
check(w.missileArmed(a), 'a fighter carries missiles');
run(w, 200, () => null, keepMark);
check(a.lock === mark && a.lockT >= 1, 'pilot 1\'s missile lock builds and holds');
check(b.lock === null && b.lockOn === null && b.lockT === 0, 'pilot 2 has no lock');
// A lock made by pointing (nothing selected) holds once made, wherever the cursor goes; picking nothing lets it go.
{
  const at = (dx: number, dy: number) => (p: Pilot): Partial<Controls> | null => (p === a ? { aimX: a.ship.x + dx, aimY: a.ship.y + dy, aimValid: true } : null);
  w.selectAt(a, a.ship.x - 900, a.ship.y - 700);
  check(a.selected === null && a.lock === null && a.lockT === 0, 'clearing the target lets the lock go');
  run(w, 200, at(0, 300), keepMark);
  check(a.lock === mark && a.selected === mark, 'pointing at the raider locks it, and the lock makes it pilot 1\'s target');
  run(w, 120, at(-900, -700), keepMark);
  check(a.lock === mark && a.lockT >= 1, 'the cursor moves well away: the lock holds');
  w.selectAt(a, a.ship.x - 900, a.ship.y - 700);
  run(w, 2, at(-900, -700), keepMark);
  check(a.selected === null && a.lock === null, 'a right click on empty space clears the target, and the lock with it');
  w.selectAt(a, mark.x, mark.y);
  run(w, 200, () => null, keepMark);
  // F waits for the beat: a single frame's press, and the missile leaves on the next beat it may. One
  // press is one missile; the order lapses rather than firing again on the beat after.
  type Mis = { owner: Ship; missile: unknown };
  const seen = new Set<object>();
  const count = (owner: Ship): number => {
    for (const bo of w.bolts as unknown as Mis[]) if (bo.missile && bo.owner === owner) seen.add(bo);
    return seen.size;
  };
  a.ship.cd2 = 0;
  run(w, 1, (p) => (p === a ? { missile: true } : null), () => { keepMark(); count(a.ship); });
  run(w, 100, () => null, () => { keepMark(); count(a.ship); });
  check(a.lock === mark && seen.size === 1, `a fighter's F, pressed for one frame with a lock, sends one missile on the beat (${seen.size})`);
  // A warship's launchers fire on every other beat: the order waits for that too.
  hullAs(C_DESTROYER);
  run(w, 200, () => null, keepMark);
  seen.clear();
  run(w, 1, (p) => (p === a ? { missile: true } : null), () => { keepMark(); count(a.ship); });
  run(w, 100, () => null, () => { keepMark(); count(a.ship); });
  check(a.lock === mark && seen.size === 1, `a destroyer's launcher answers one F press, a beat or two later (${seen.size})`);
  // Held, F keeps the order standing: the launcher fires on each beat it may, about once a second.
  seen.clear();
  run(w, 300, (p) => (p === a ? { missile: true } : null), () => { keepMark(); count(a.ship); });
  check(seen.size >= 4 && seen.size <= 6, `F held for 5 s: the destroyer's launcher fires on every other beat (${seen.size} missiles)`);
  hullAs(C_FIGHTER);
  run(w, 200, () => null, keepMark);
  seen.clear();
  run(w, 300, (p) => (p === a ? { missile: true } : null), () => { keepMark(); count(a.ship); });
  check(seen.size >= 3, `and a fighter's rack, held, as fast as it reloads, on the beat (${seen.size} missiles in 5 s)`);
  run(w, 200, () => null, keepMark);
}
hid(w).kill(mark, a.ship);
run(w, 2);
check(a.lock === null && a.selected === null, 'and it clears when the target is gone');

// ---- a pilot's own state as data; leaving and rejoining ----------------------------------------------
console.log('A pilot as data:');
b.armory.push({ weapon: 1, tier: 2 });
b.credits = 4321;
const kept = JSON.parse(JSON.stringify(w.pilotState(b))) as ReturnType<World['pilotState']>;
check(kept.name === 'BEE' && kept.credits === 4321 && kept.cargo[0] === 2 && kept.missions.length === 1 && kept.armory?.length === 1, 'pilotState holds their name, purse, hold, contracts and armory');
const bShip = b.ship, hostWas = JSON.stringify(w.pilotState(a));
w.removePilot(b);
check(w.pilots.length === 1 && !w.ships.includes(bShip) && bShip.pilot === null, 'a pilot who leaves takes their ship with them');
check(JSON.stringify(w.pilotState(a)) === hostWas, 'the host is untouched');
const b2 = w.loadPilot(kept);
check(w.pilots.length === 2 && b2.name === 'BEE' && b2.credits === 4321 && b2.cargo[0] === 2 && b2.missions.length === 1 && b2.armory.length === 1, 'loadPilot brings them back as they were');
check(b2.ship.race === kept.race && b2.ship.cls === kept.cls && w.ships.includes(b2.ship) && b2.ship.pilot === b2 && b2.ship.alive, 'in their own hull, in the world');
check(same(w.pilotState(b2), { ...kept, x: b2.ship.x, y: b2.ship.y, heading: b2.ship.heading, lastDock: kept.lastDockSector === w.sectorIndex ? kept.lastDock : -1 }), 'and saving them again gives the same data');

// ---- a wingman the world flies -----------------------------------------------------------------------
console.log('A wingman flown by the world:');
{
  const ww = new World(models, stacks);
  talk(ww);
  quiet(ww);
  const lead = ww.host;
  const [x, y] = openSpace(ww);
  put(lead.ship, x, y);
  const wing = ww.addPilot({ auto: 'wingman', name: 'WING' });
  check(wing.auto === 'wingman' && Math.hypot(wing.ship.x - x, wing.ship.y - y) < 400, 'addPilot({ auto: "wingman" }) puts a second ship off the host\'s wing');
  run(ww, 600, (p) => (p === lead ? { thrust: 1, steer: 0.15 } : null));
  const gap = Math.hypot(wing.ship.x - lead.ship.x, wing.ship.y - lead.ship.y);
  check(Math.hypot(lead.ship.x - x, lead.ship.y - y) > 300 && gap < 450, `it follows the host through a long turn (${Math.round(gap)} units off after ten seconds)`);
  const [foe] = hid(ww).spawnPirates(1, lead.ship.x + 500, lead.ship.y + 300, lead.ship, [0]);
  foe.hull = 20; foe.shield = 0; foe.shieldMax = 0;
  const lk = lead.kills;
  for (let i = 0; i < 3600 && foe.alive; i++) run(ww, 1, () => null, () => { lead.ship.hull = lead.ship.hullMax; wing.ship.hull = wing.ship.hullMax; });
  check(!foe.alive, 'it fights what comes for the host');
  check(wing.kills === 1 && lead.kills === lk, 'and the kill is the wingman\'s, not the host\'s');
}

// ---- a long session with a wingman: raids, warps, a death each, a gate, a hull bought ----------------
console.log('Two minutes of everything, with a wingman:');
{
  const ww = new World(models, stacks);
  talk(ww);
  const lead = ww.host, wing = ww.addPilot({ auto: 'wingman', name: 'WING' });
  let bad = '';
  const sound = (): void => {
    for (const p of ww.pilots) {
      const s = p.ship;
      if (ww.ships.filter((q) => q === s).length !== 1) bad ||= `${p.name}'s ship is in the world ${ww.ships.filter((q) => q === s).length} times`;
      if (s.pilot !== p) bad ||= `${p.name}'s ship does not know its pilot`;
      if (![s.x, s.y, s.vx, s.vy, s.heading, s.hull, p.credits, p.fuel].every(Number.isFinite)) bad ||= `${p.name} has a number that is not one`;
    }
    if (ww.ships.some((q) => q.pilot && !ww.pilots.includes(q.pilot))) bad ||= 'a ship is flown by a pilot who is not in the world';
  };
  // (The chaser keeps her foe until it is dead or well away. Turning on whatever was nearest each frame, she
  // spread her fire over fighters and frigates alike and, with the redesigned fleet's tougher fighters, killed none.)
  const prey = new Map<Ship, Ship>();
  const chase: Fly = (p) => {
    const s = p.ship;
    let foe: Ship | null = prey.get(s) ?? null, fd = foe ? Math.hypot(foe.x - s.x, foe.y - s.y) : 1e9;
    if (!foe || !foe.alive || !ww.hostile(s, foe) || fd > 900) {
      foe = null; fd = 1e9;
      for (const o of ww.ships) {
        if (!o.alive || !ww.hostile(s, o)) continue;
        // (A raider fighter first: a frigate's hull outlasts any one pass of a light hull's guns.)
        const d = Math.hypot(o.x - s.x, o.y - s.y) + (o.cls >= C_FRIGATE ? 2000 : 0);
        if (d < fd) { fd = d; foe = o; }
      }
      if (foe) { prey.set(s, foe); fd = Math.hypot(foe.x - s.x, foe.y - s.y); }
    }
    if (!foe) return { thrust: 1, steer: 0.1 };
    let err = Math.atan2(foe.x - s.x, foe.y - s.y) - s.heading;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    return { steer: Math.max(-1, Math.min(1, err * 2)), thrust: fd > 200 ? 1 : 0.3, fire: fd < 500, missile: true, aimX: foe.x, aimY: foe.y, aimValid: true };
  };
  for (let i = 0; i < 7200; i++) {
    // (The raiders come already hurt: this is about every pilot keeping one ship through it all, and a kill or two on
    // the way; the chase bot only points and shoots, and a pirate fighter that makes passes and breaks away outlasts it.)
    if (i % 300 === 0) for (const r of hid(ww).spawnPirates(2, lead.ship.x + 600, lead.ship.y + 300, i % 600 ? lead.ship : wing.ship)) { r.hull = Math.min(r.hull, 30); r.shield = 0; }
    if (i % 40 === 0 && lead.ship.alive && i !== 3000) lead.ship.hull = lead.ship.hullMax;
    if (i === 1500) { const t = ww.warpTargets(lead).find((q) => q.kind === 'station' && Math.hypot(q.x - lead.ship.x, q.y - lead.ship.y) > 4000); for (const o of ww.ships) if (o.role >= 3) o.alive = false; if (t) ww.startWarp(lead, t); }
    if (i === 3000) hid(ww).kill(lead.ship, null);
    if (i === 3600) hid(ww).kill(wing.ship, lead.ship);
    if (i === 4200) { lead.credits += 50000; ww.buyShip(lead, 0, 4); }
    if (i === 5000) ww.loadSector(1, true);
    run(ww, 1, chase);
    if (i % 200 === 0) sound();
  }
  sound();
  check(bad === '', bad || 'every pilot keeps one ship in the world, and it knows them, through all of it');
  check(lead.ship.cls === 4 && ww.sectorIndex === 1 && ww.ships.includes(wing.ship), 'the host changed hulls and took the gate; the wingman came through with them');
  check(lead.kills + wing.kills > 0, `raiders were shot down along the way (${lead.kills} by the host, ${wing.kills} by the wingman)`);
}

// ---- a multiplayer world: no story, open routes, nothing stops, the party jumps together -------------
console.log('A multiplayer world:');
{
  const sp = new World(models, stacks);
  const mp = new World(models, stacks, { multiplayer: true });
  check(sp.story.active && !mp.story.active && mp.story.current === null && !mp.story.talking, 'the story runs in single player and is off in multiplayer');
  check(mp.objectivePos() === null && journalEntries(mp, mp.host)[0].title === 'OPEN SPACE', 'no objective, and the journal says so');
  check([1, 2, 3, 4].every((i) => mp.unlocked(i)) && ![1, 2, 3, 4].some((i) => sp.unlocked(i)), 'every jump route is open (in a new single-player game none is)');
  check(sp.stopped(true) && !sp.stopped(false) && !mp.stopped(true), 'an open journal, map or pause stops space in single player, never in multiplayer');
  const host = mp.host, guest = mp.addPilot({ name: 'GUEST' });
  quiet(mp);
  run(mp, 600);
  check(mp.ships.every((s) => !s.tag), 'no story ships arrive');
  put(host.ship, mp.gate.x, mp.gate.y);
  put(guest.ship, mp.gate.x, mp.gate.y);
  run(mp, 3);
  check(host.gatePrompt && guest.gatePrompt, 'both are offered the gate');
  mp.requestJump(guest);
  check(mp.jump.phase === 0 && !mp.jump.menu && said(guest, 'TAKES THE PARTY THROUGH'), 'a guest cannot jump: the host takes the party through');
  put(guest.ship, mp.gate.x + 3000, mp.gate.y + 500);
  mp.startJump(host, mp.gate.links[0]);
  check(mp.jump.phase === 1 && mp.jumping(host) && !mp.jumping(guest), 'the host charges the gate; a guest elsewhere keeps flying meanwhile');
  const dest = mp.gate.links[0];
  run(mp, 365, (p) => (p === guest ? { thrust: 1 } : null));
  check(mp.sectorIndex === dest && mp.jump.phase === 0, `the jump lands in sector ${dest}`);
  check(mp.ships.includes(host.ship) && mp.ships.includes(guest.ship), 'and the whole party arrives');
  check(Math.hypot(guest.ship.x - mp.gate.x, guest.ship.y - mp.gate.y) < 1500 && Math.hypot(host.ship.x - guest.ship.x, host.ship.y - guest.ship.y) > 20, 'together at the far gate, not on top of each other');
}

// ---- crewing a friend's warship ------------------------------------------------------------------------
console.log('Crewing a friend\'s warship:');
{
  type Shot = { owner: Ship; by?: Pilot | null; missile: unknown; target: Ship | null; x: number; y: number; vx: number; vy: number };
  const cw = new World(models, stacks, { multiplayer: true });
  quiet(cw);
  const shots = (): Shot[] => cw.bolts as unknown as Shot[];
  const cap = cw.host, ann = cw.addPilot({ name: 'ANN' }), ben = cw.addPilot({ name: 'BEN' }), cyd = cw.addPilot({ name: 'CYD' });
  const [x, y] = openSpace(cw);
  /** A hull from the yard, free of charge. */
  const give = (p: Pilot, cls: number): void => { const c = p.credits; p.credits = 1e8; cw.buyShip(p, 0, cls); p.credits = c; };
  const beside = (p: Pilot, s: Ship, side = 1, back = 0): void => put(p.ship, s.x + side * (s.rad + p.ship.rad + 30), s.y - back);
  const away = (...ps: Pilot[]): void => ps.forEach((p, k) => put(p.ship, x + 2500 + k * 300, y + 2500));
  const state = (p: Pilot): string => { const d = cw.pilotState(p); return JSON.stringify([d.race, d.cls, d.hull, d.cargo, d.cargoCost, d.fits, d.armory, d.fuel, d.missions]); };
  const tell = (p: Pilot, t: string): boolean => said(p, t);

  // A light hull offers no seat; a frigate offers one.
  put(cap.ship, x, y);
  beside(ann, cap.ship);
  away(ben, cyd);
  run(cw, 3);
  check(ann.crewPrompt === null && cap.crewPrompt === null, 'alongside a friend\'s light hull there is no crew to join');
  give(cap, 4);
  put(cap.ship, x, y);
  beside(ann, cap.ship);
  ann.ship.hull -= 7;
  ann.cargo[0] = 3;
  run(cw, 3);
  check(ann.crewPrompt === cap.ship && cap.crewPrompt === null, 'alongside a friend\'s frigate, slow: the pilot is offered her crew (the owner is offered nothing)');
  put(ann.ship, cap.ship.x + 600, y);
  run(cw, 3);
  check(ann.crewPrompt === null, 'not from a distance');
  beside(ann, cap.ship);
  run(cw, 3);
  const annBefore = state(ann);
  cw.joinCrew(ann, cap.ship);
  check(ann.crewOf === cap.ship && cap.ship.crew.length === 1 && cap.ship.crew[0] === ann && ann.ship.stowed && ann.berthed, 'Enter: the pilot is aboard, their own ship stowed');
  check(cw.ships.includes(ann.ship) && ann.ship.alive && ann.ship.pilot === ann, 'the stowed ship is still theirs');
  check(seatOf(ann) === B_PORT && crewSeats(cap.ship) === 1 && tell(ann, 'GUNNER - PORT BATTERY') && tell(cap, 'ANN JOINS YOUR CREW'), 'a frigate has one gunner\'s seat, the port battery; both are told');
  beside(ben, cap.ship, -1);
  run(cw, 3);
  cw.joinCrew(ben, cap.ship);
  check(ben.crewPrompt === null && ben.crewOf === null && cap.ship.crew.length === 1, 'with her one seat taken nobody else is offered it');
  away(ben);
  // She carries the stowed ship; the gunner has no helm.
  run(cw, 120, (p) => (p === cap ? { thrust: 1 } : p === ann ? { thrust: 1, steer: 1 } : null));
  check(cap.ship.y > y + 60 && ann.ship.x === cap.ship.x && ann.ship.y === cap.ship.y && Math.abs(cap.ship.heading) < 0.01, 'the owner flies; the gunner\'s ship rides aboard and their flight keys do not fly her');
  check(seatOf(ann) === B_STARBOARD && tell(ann, 'GUNNER - STARBOARD BATTERY'), 'D (steering to starboard) moves the gunner to her free starboard battery instead');
  check(ann.dockPrompt === null && ann.gatePrompt === false && ann.crewPrompt === null, 'the gunner is offered no dock, gate or other crew');
  put(cap.ship, x, y);
  run(cw, 2, (p) => (p === ann ? { steer: -1 } : null));
  check(seatOf(ann) === B_PORT, 'and A takes them back to port');

  // The port battery: the gunner's aim, the gunner's trigger, the gunner's kill.
  const portMounts = cap.ship.mounts.filter((m) => mountBattery(m) === B_PORT), stbdMounts = cap.ship.mounts.filter((m) => mountBattery(m) === B_STARBOARD), helmMounts = cap.ship.mounts.filter((m) => mountBattery(m) === B_HELM);
  check(portMounts.length === 1 && stbdMounts.length === 1 && helmMounts.length === 1 && gunnerOf(cap.ship, portMounts[0]) === ann && gunnerOf(cap.ship, stbdMounts[0]) === null && gunnerOf(cap.ship, helmMounts[0]) === null,
    'the frigate\'s port laser is the gunner\'s; her bow cannon and starboard laser stay the helm\'s');
  const prey = hid(cw).spawnPirates(1, x - 420, y, null, [0])[0];
  prey.captured = true; // adrift: a target that holds still
  const purse = { ann: ann.credits, cap: cap.credits, annKills: ann.kills, capKills: cap.kills };
  let byAnn = 0, byHelm = 0, wrongMount = 0;
  const count = (): void => {
    for (const b of shots()) {
      if (b.owner !== cap.ship || (b as { seen?: boolean }).seen) continue;
      (b as { seen?: boolean }).seen = true;
      if (b.by === ann) { byAnn++; if (b.vx - cap.ship.vx > 0) wrongMount++; } else byHelm++;
    }
  };
  for (let i = 0; i < 1500 && prey.alive; i++) {
    put(prey, x - 420, y);
    run(cw, 1, (p) => (p === ann ? { fire: true, aimX: prey.x, aimY: prey.y, aimValid: true } : null), count);
  }
  check(!prey.alive && byAnn > 3 && byHelm === 0 && wrongMount === 0, `the gunner fires the port battery at a target to port and destroys it (${byAnn} shots, none from the helm's guns)`);
  check(ann.kills === purse.annKills + 1 && ann.credits > purse.ann && cap.kills === purse.capKills && cap.credits === purse.cap && tell(ann, 'DESTROYED'), `the kill and its bounty are the gunner's (+${ann.credits - purse.ann} cr), not the owner's`);
  // Each mount follows whoever has it; the gunner's cannot bear to starboard.
  byAnn = byHelm = 0;
  run(cw, 150, (p) => (p === ann ? { fire: true, aimX: x - 400, aimY: y - 150, aimValid: true } : p === cap ? { fire: true, aimX: x + 400, aimY: y + 150, aimValid: true } : null), count);
  const yawTo = (m: typeof portMounts[0], tx: number, ty: number): number => Math.abs(Math.atan2(Math.sin(Math.atan2(tx - (m.inst?.x ?? x), ty - (m.inst?.y ?? y)) - cap.ship.heading - m.yaw), Math.cos(Math.atan2(tx - (m.inst?.x ?? x), ty - (m.inst?.y ?? y)) - cap.ship.heading - m.yaw)));
  check(yawTo(portMounts[0], x - 400, y - 150) < 0.05 && yawTo(stbdMounts[0], x + 400, y + 150) < 0.05, 'the port turret points where the gunner aims while the starboard one follows the helm');
  check(byAnn > 2 && byHelm > 2, `both fire, each on their own trigger (${byAnn} from the gunner, ${byHelm} from the helm)`);
  byAnn = 0;
  run(cw, 120, (p) => (p === ann ? { fire: true, aimX: x + 500, aimY: y, aimValid: true } : null), count);
  check(byAnn === 0, 'aimed to starboard, outside its arc, the port battery holds its fire');
  // On the beat: the helm's bow cannon fires every half beat, as hard a second as its old reload; a friend at a
  // battery lays their gun by hand and hits twice as hard as the same gun at the helm.
  {
    type Hit = Shot & { dmg: number; thick: boolean };
    const seen = new Set<object>();
    let cannon = 0, cannonDmg = 0, annDmg = 0, helmLaser = 0;
    const tally = (): void => {
      for (const b of shots() as Hit[]) {
        if (b.owner !== cap.ship || seen.has(b)) continue;
        seen.add(b);
        if (b.by === ann) annDmg = Math.max(annDmg, b.dmg);
        else if (b.thick) { cannon++; cannonDmg = b.dmg; }
        else helmLaser = Math.max(helmLaser, b.dmg);
      }
    };
    run(cw, 150, (p) => (p === ann ? { fire: true, aimX: x - 400, aimY: y - 150, aimValid: true } : p === cap ? { fire: true, aimX: x + 400, aimY: y + 150, aimValid: true } : null), tally);
    check(helmLaser > 0 && Math.abs(annDmg - helmLaser * 2) < 1e-6, `a friend's port laser hits twice as hard as the helm's starboard one (${annDmg.toFixed(1)} against ${helmLaser.toFixed(1)})`);
    cannon = 0;
    const h = cap.ship.heading, ahead = (): Partial<Controls> => ({ fire: true, aimX: cap.ship.x + Math.sin(h) * 900, aimY: cap.ship.y + Math.cos(h) * 900, aimValid: true });
    run(cw, 30, (p) => (p === cap ? ahead() : null)); // (the turret swings round)
    for (const b of shots()) seen.add(b);
    run(cw, 300, (p) => (p === cap ? ahead() : null), tally);
    const halves = 5 * 116 / 60 * 2, cannonSpec = WEAPONS[W_CANNON];
    check(Math.abs(cannon - halves) <= 2, `the bow cannon fires on every half beat: ${cannon} shots in 5 s (${halves.toFixed(1)} half beats; it used to fire 5)`);
    const old = cannonSpec.dmg * TIER_DMG[helmMounts[0].tier];
    check(Math.abs(cannonDmg - old * (30 / 116) / cannonSpec.cd) < 1e-6, `each shot weighs what half a beat of the old reload did (${cannonDmg.toFixed(1)} a shot, ${old} once a second before)`);
  }

  // Launching: the ship is back alongside, going her way, as it was.
  run(cw, 90, (p) => (p === cap ? { thrust: 1 } : null));
  cw.leaveCrew(ann);
  const gap = Math.hypot(ann.ship.x - cap.ship.x, ann.ship.y - cap.ship.y);
  check(ann.crewOf === null && !ann.ship.stowed && cap.ship.crew.length === 0 && !ann.berthed && tell(ann, 'LAUNCHED FROM') && tell(cap, 'ANN HAS LAUNCHED'), 'LAUNCH: the gunner is back in their own ship');
  check(gap > cap.ship.rad + ann.ship.rad && gap < cap.ship.rad + ann.ship.rad + 120 && ann.ship.vx === cap.ship.vx && ann.ship.vy === cap.ship.vy && ann.ship.heading === cap.ship.heading && cap.ship.speed > 20,
    `alongside (${Math.round(gap)} units off her beam), matching her speed and heading`);
  check(state(ann) === annBefore && ann.ship.hull === ann.ship.hullMax - 7 && ann.cargo[0] === 3, 'in the state it was stowed in: hull damage, cargo, guns, fuel');
  const ax = ann.ship.x;
  run(cw, 60, (p) => (p === ann ? { steer: 1 } : null));
  check(Math.abs(ann.ship.heading - cap.ship.heading) > 0.3 && Math.abs(ann.ship.x - ax) < 200, 'and it answers its own helm again');

  // A dreadnought: three seats, filled in order; each gunner keeps their battery, or changes it with the flight keys.
  give(cap, 9);
  put(cap.ship, x, y);
  check(crewSeats(cap.ship) === 3 && gunBatteries(cap.ship).join() === `${B_PORT},${B_STARBOARD},${B_PD}`, 'a dreadnought seats three gunners: port, starboard, point defence and launchers');
  [ann, ben, cyd].forEach((p, k) => beside(p, cap.ship, k % 2 ? -1 : 1, k * 40));
  run(cw, 3);
  check(ann.crewPrompt === cap.ship && ben.crewPrompt === cap.ship && cyd.crewPrompt === cap.ship, 'three friends alongside are all offered her crew');
  for (const p of [ann, ben, cyd]) cw.joinCrew(p, cap.ship);
  check(seatOf(ann) === B_PORT && seatOf(ben) === B_STARBOARD && seatOf(cyd) === B_PD && cap.ship.crew.length === 3, 'the seats fill in order: port, starboard, point defence');
  const dm = cap.ship.mounts;
  check(dm.filter((m) => gunnerOf(cap.ship, m) === ann).length === 4 && dm.filter((m) => gunnerOf(cap.ship, m) === ben).length === 4 && dm.filter((m) => gunnerOf(cap.ship, m) === cyd).length === 3 && dm.filter((m) => gunnerOf(cap.ship, m) === null).length === 1,
    'four guns to port, four to starboard, two launchers and the flak to point defence; the spinal rail is the helm\'s');
  cw.leaveCrew(ann);
  check(seatOf(ben) === B_STARBOARD && seatOf(cyd) === B_PD && dm.filter((m) => mountBattery(m) === B_PORT).every((m) => gunnerOf(cap.ship, m) === null), 'one launches: the others keep their batteries, and the port guns are the helm\'s again');
  run(cw, 3, (p) => (p === cyd ? { steer: -1 } : null));
  check(seatOf(cyd) === B_PORT && tell(cyd, 'GUNNER - PORT BATTERY') && dm.filter((m) => mountBattery(m) === B_PORT).every((m) => gunnerOf(cap.ship, m) === cyd), 'a gunner steers to port (A): they move to the free port battery');
  check(dm.filter((m) => mountBattery(m) === B_PD).every((m) => gunnerOf(cap.ship, m) === null), 'the point defence they left is back on automatic');
  run(cw, 30, (p) => (p === ben ? { steer: -1 } : null));
  check(seatOf(ben) === B_STARBOARD && tell(ben, 'CYD HAS THE PORT BATTERY') && seatOf(cyd) === B_PORT, 'another steers to port too: it is manned, they are told so and keep their own');
  check(dm.filter((m) => gunnerOf(cap.ship, m) === null && m.weapon >= 0).every((m) => mountBattery(m) === B_HELM || mountBattery(m) === B_PD), 'the forward rail is still the helm\'s throughout');
  run(cw, 3);
  cw.joinCrew(ann, cap.ship);
  check(seatOf(ann) === B_PD && cap.ship.crew.join() === [ben, cyd, ann].join() && cap.ship.crew[2] === ann, 'coming back aboard they take the free seat');

  // Point defence and launchers: the gunner's own lock.
  const raider = hid(cw).spawnPirates(1, x + 900, y - 300, null, [3])[0];
  let lockedAt = -1, missiles = 0, flak = 0;
  for (let i = 0; i < 900 && missiles < 2; i++) {
    put(raider, x + 900, y - 300);
    raider.hull = raider.hullMax;
    run(cw, 1, (p) => (p === ann ? { aimX: raider.x, aimY: raider.y, aimValid: true, missile: ann.lock === raider } : null), () => {
      if (ann.lock === raider && lockedAt < 0) lockedAt = i;
      for (const b of shots()) {
        if ((b as { seen?: boolean }).seen || b.owner !== cap.ship) continue;
        (b as { seen?: boolean }).seen = true;
        if (b.missile && b.by === ann && b.target === raider) missiles++;
        else if (b.by === ann) flak++;
      }
    });
  }
  check(lockedAt > 0 && missiles >= 2 && flak === 0 && !shots().some((b) => b.missile && b.owner === cap.ship && b.by !== ann), `the gunner locks a raider and the launchers fire at that lock on their word (locked after ${lockedAt} frames, ${missiles} missiles, the flak silent without the trigger)`);
  raider.alive = false;
  run(cw, 5);

  // The owner warps: the crew ride along.
  cap.fuel = cap.fuelMax;
  cw.startWarp(cap, { label: 'A POINT', x: x + 3500, y, stop: 200, kind: 'objective' });
  check(cap.warp.phase === 1, 'the owner spools the warp drive with a full crew');
  for (let i = 0; i < 3000 && cap.warp.phase !== 0; i++) run(cw, 1, (p) => (p !== cap ? { fire: true, aimX: x, aimY: y - 500, aimValid: true } : null));
  check(cap.warp.phase === 0 && Math.hypot(cap.ship.x - x - 3500, cap.ship.y - y) < 900 && [ann, ben, cyd].every((p) => p.crewOf === cap.ship && p.ship.x === cap.ship.x && p.ship.y === cap.ship.y), 'and arrives with all three still aboard');

  // A hostile nearby no longer blocks the drive: it spools the long way. A hit does not set it back.
  {
    const tgt = { label: 'B POINT', x: cap.ship.x - 3500, y: cap.ship.y, stop: 200, kind: 'objective' as const };
    const at = { x: cap.ship.x + 1500, y: cap.ship.y };
    const foe = hid(cw).spawnPirates(1, at.x, at.y, null, [0])[0];
    // (Held there with its guns cold: near, not shooting.)
    let toldHot = false, toldHit = false;
    const hold = (): void => { put(foe, at.x, at.y); foe.cd1 = foe.cd2 = 99; toldHot ||= said(cap, 'HOSTILES NEARBY - WARP CHARGE'); toldHit ||= said(cap, 'WARP FIELD WAVERING'); };
    hold();
    cap.fuel = cap.fuelMax;
    cap.warpCool = 0;
    check(cw.massLocked(cap) && cw.warpBlock(cap, tgt) === '', 'a hostile nearby no longer blocks the warp drive');
    cw.startWarp(cap, tgt);
    let charged = 0, knocked = false, back = 0;
    for (let i = 0; i < 3600 && cap.warp.phase > 0 && cap.warp.phase < 3; i++) {
      run(cw, 1, () => null, hold);
      if (cap.warp.phase === 2) charged += 1 / 60;
      // One hit, part-way through the charge.
      if (!knocked && cap.warp.phase === 2 && cap.warp.t > 6) {
        knocked = true;
        const t0 = cap.warp.t;
        cap.ship.hitT = 0;
        run(cw, 1, () => null, hold);
        back = t0 - cap.warp.t;
      }
    }
    const usual = 2.6 + cap.ship.cls * 0.4;
    check(toldHot && cap.warp.phase >= 3 && charged > usual + 11.5, `it charges ${charged.toFixed(1)} s, not the usual ${usual.toFixed(1)}, and goes`);
    check(back < 0.05 && !toldHit, `a hit while it charges does not set it back (${back.toFixed(2)} s)`);
    for (let i = 0; i < 600 && cap.warp.phase !== 0; i++) run(cw, 1);
    check(Math.hypot(cap.ship.x - tgt.x, cap.ship.y - tgt.y) < 900 && cap.ship.crew.length === 3, 'and arrives, the crew with her');
    foe.alive = false;
  }

  // Caught charging: let the helm go and push it again, and the charge breaks off (no fuel burned).
  {
    cap.warpCool = 0;
    cap.fuel = cap.fuelMax;
    const tgt = { label: 'C POINT', x: cap.ship.x + 3500, y: cap.ship.y, stop: 200, kind: 'objective' as const };
    cw.startWarp(cap, tgt);
    // Steering held from the moment it started is not a break-off (the helm was never let go).
    run(cw, 20, (p) => (p === cap ? { steer: 1 } : null));
    check(cap.warp.phase === 1 || cap.warp.phase === 2, 'the helm held through the start does not break the charge');
    run(cw, 5);
    run(cw, 2, (p) => (p === cap ? { thrust: 1 } : null));
    check(cap.warp.phase === 0 && cap.warp.target === null && said(cap, 'WARP CHARGE BROKEN OFF') && cap.fuel === cap.fuelMax,
      'let go and pushed again: the charge breaks off, and no fuel is burned');
    run(cw, 30, (p) => (p === cap ? { thrust: 1 } : null));
    check(Math.hypot(cap.ship.vx, cap.ship.vy) > 5, 'and the ship flies again at once');
  }

  // Saved as they are: each in their own ship, alongside.
  const ss = cw.sessionState();
  const sa = ss.pilots.find((q) => q.name === 'ANN')!, sb = ss.pilots.find((q) => q.name === 'BEN')!;
  const off = (q: { x: number; y: number }): number => Math.hypot(q.x - cap.ship.x, q.y - cap.ship.y);
  check(off(sa) > cap.ship.rad && off(sa) < cap.ship.rad + 400 && off(sb) > cap.ship.rad && Math.hypot(sa.x - sb.x, sa.y - sb.y) > 40, 'a session saved with a crew aboard keeps each gunner in their own ship beside her');
  {
    const lw = new World(models, stacks, { multiplayer: true });
    lw.loadSession(JSON.parse(JSON.stringify(ss)) as typeof ss);
    const ra = lw.rejoin('ANN')!;
    check(ra.crewOf === null && !ra.ship.stowed && lw.host.ship.crew.length === 0 && Math.hypot(ra.ship.x - sa.x, ra.ship.y - sa.y) < 1 && ra.cargo[0] === 3, 'loaded, the crew are back in their own ships alongside (seats are not kept)');
  }

  // Docking: her gunners launch first.
  const stn = cw.stations.find((s) => s.lawful && !s.planet)!;
  put(cap.ship, stn.x + stn.dockRange - 40, stn.y);
  run(cw, 3);
  cw.beginDock(cap, stn);
  check(cap.dockSeq.phase === 1 && cap.ship.crew.length === 0 && [ann, ben, cyd].every((p) => p.crewOf === null && !p.ship.stowed && !p.berthed) && tell(ann, 'DOCKING - YOU ARE LAUNCHED'), 'the owner docks: every gunner is launched first, in their own ship');
  const spread = [ann, ben, cyd].map((p) => p.ship);
  check(Math.hypot(spread[0].x - spread[1].x, spread[0].y - spread[1].y) > 30 && Math.hypot(spread[1].x - spread[2].x, spread[1].y - spread[2].y) > 30 && Math.hypot(spread[0].x - spread[2].x, spread[0].y - spread[2].y) > 30, 'not on top of each other');
  for (let i = 0; i < 1500 && !cap.docked; i++) run(cw, 1);
  cw.undock(cap);
  for (let i = 0; i < 600 && cap.berthed; i++) run(cw, 1);

  // Destroyed: the crew are thrown clear.
  put(cap.ship, x, y);
  [ann, ben, cyd].forEach((p, k) => beside(p, cap.ship, k % 2 ? -1 : 1, k * 40));
  run(cw, 3);
  for (const p of [ann, ben, cyd]) { p.ship.hull = p.ship.hullMax; p.ship.shield = p.ship.shieldMax; cw.joinCrew(p, cap.ship); }
  check(cap.ship.crew.length === 3, 'three aboard again');
  const wreckAt = { x: cap.ship.x, y: cap.ship.y };
  hid(cw).kill(cap.ship, null);
  check(!cap.ship.alive && cap.deadTimer > 0 && [ann, ben, cyd].every((p) => p.crewOf === null && !p.ship.stowed && p.ship.alive && cw.ships.includes(p.ship)), 'the warship is destroyed: her owner is down, her gunners are alive in their own ships');
  check([ann, ben, cyd].every((p) => p.ship.shield === 0 && p.ship.hull <= p.ship.hullMax * 0.65 + 1e-6 && p.ship.hull >= 1 && Math.hypot(p.ship.x - wreckAt.x, p.ship.y - wreckAt.y) > 60 && p.ship.speed > 100 && said(p, 'THROWN CLEAR')),
    'thrown clear of her: shields gone, hulls scorched, tumbling away');
  run(cw, 300);
  check(cap.ship.alive && [ann, ben, cyd].every((p) => p.ship.alive && p.deadTimer <= 0), 'the owner comes back as anyone does; the crew were never down');

  // The party's jump with a crew aboard.
  put(cap.ship, cw.gate.x, cw.gate.y);
  beside(ann, cap.ship);
  away(ben, cyd);
  run(cw, 5);
  cw.joinCrew(ann, cap.ship);
  run(cw, 2);
  check(ann.crewOf === cap.ship && cap.gatePrompt && !ann.gatePrompt, 'in the gate\'s ring with a gunner aboard');
  const dest = cw.gate.links[0];
  cw.startJump(cap, dest);
  // The charge can hold through one bar before it releases.
  run(cw, 365);
  check(cw.sectorIndex === dest && cw.jump.phase === 0 && ann.crewOf === cap.ship && ann.ship.stowed && ann.ship.x === cap.ship.x && ann.ship.y === cap.ship.y && cw.ships.includes(ann.ship), 'the host jumps and the gunner arrives aboard, in the next sector');
  check(!ben.ship.stowed && Math.hypot(ben.ship.x - cap.ship.x, ben.ship.y - cap.ship.y) > 20, 'the others come through in their own ships');

  // A guest's warship, a gunner aboard, and the owner leaves the session.
  cw.leaveCrew(ann);
  give(ben, 4);
  put(ben.ship, cap.ship.x + 1500, cap.ship.y);
  beside(ann, ben.ship);
  put(cap.ship, ben.ship.x - 60 - cap.ship.rad - ben.ship.rad, ben.ship.y);
  run(cw, 3);
  check(cap.crewPrompt === null, 'a bigger ship cannot be stowed aboard a smaller one');
  cw.joinCrew(ann, ben.ship);
  check(ann.crewOf === ben.ship && seatOf(ann) === B_PORT, 'any pilot\'s warship can be crewed, not only the host\'s');
  cw.removePilot(ben);
  check(ann.crewOf === null && !ann.ship.stowed && ann.ship.alive && cw.ships.includes(ann.ship) && !cw.ships.includes(ben.ship), 'her owner leaves the session: the gunner is launched and flies on');
  give(cyd, 4);
  beside(ann, cyd.ship);
  run(cw, 3);
  cw.joinCrew(ann, cyd.ship);
  cw.removePilot(ann);
  check(cyd.ship.crew.length === 0 && !cw.pilots.includes(ann) && !cw.ships.includes(ann.ship), 'a gunner leaves the session: their seat is free and their ship goes with them');

  // Single player: the debug wingman's warship is not one to crew.
  const sp = new World(models, stacks);
  talk(sp);
  quiet(sp);
  const wing = sp.addPilot({ auto: 'wingman', cls: 4 });
  put(sp.host.ship, wing.ship.x + wing.ship.rad + sp.host.ship.rad + 30, wing.ship.y);
  wing.ship.vx = wing.ship.vy = 0;
  sp.control(sp.host, IDLE);
  sp.update(1 / 60);
  check(wing.ship.cls === 4 && sp.host.crewPrompt === null, 'single player: the wingman\'s frigate offers no crew prompt');
}

// ---- boarding together (phase 5): one interior for the party, in a space that does not stop ----------

{
  /* eslint-disable @typescript-eslint/no-explicit-any */
  console.log('Boarding together:');
  const bw = new World(models, stacks, { multiplayer: true });
  quiet(bw);
  const cap = bw.host, ann = bw.addPilot({ name: 'ANN' }), ben = bw.addPilot({ name: 'BEN' });
  const [x, y] = openSpace(bw);
  const deep = (w: World): any => w;
  let frameNo = 0, tough = true;
  /** Each frame: what the local boarder (the host) does, and what the others' controls are. */
  let hostCmd: () => FootCommand = () => FOOT_REST;
  const foot = new Map<Pilot, () => FootControls>();
  function runB(seconds: number, each?: () => void): void {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      frameNo++;
      for (const p of bw.pilots) bw.control(p, { ...IDLE, ...(fly.get(p)?.() ?? {}) });
      if (cap.boarding) cap.boarding.frame(1 / 60, hostCmd());
      for (const [p, f] of foot) if (p.boarding) p.boarding.control(p.id, f(), frameNo);
      // (Boarders who cannot be shot down, unless a scene wants them mortal.)
      if (tough) for (const p of bw.pilots) { const av = p.boarding?.avatar(p.id); if (av && !av.dead) av.hp = 100; }
      each?.();
      bw.update(1 / 120);
      bw.update(1 / 120);
    }
  }
  const fly = new Map<Pilot, () => Partial<Controls>>();
  const prey = (cls: number): Ship => {
    const [s] = hid(bw).spawnPirates(1, x, y, null, [cls]);
    put(s, x, y);
    s.vx = s.vy = 0; s.shield = 0; s.shieldDelay = 600;
    return s;
  };
  const beside = (p: Pilot, s: Ship, side: number): void => { put(p.ship, s.x + side * (s.rad + p.ship.rad + 30), s.y); p.ship.vx = p.ship.vy = 0; };
  const away = (p: Pilot, k = 0): void => { put(p.ship, x + 4000 + k * 300, y + 3000); p.ship.vx = p.ship.vy = 0; };
  const board = (s: Ship, ...ps: Pilot[]): void => {
    ps.forEach((p, k) => beside(p, s, k % 2 ? -1 : 1));
    runB(0.1);
    for (const p of ps) bw.beginBoard(p, s);
    for (let i = 0; i < 600 && ps.some((p) => !p.boarding); i++) runB(1 / 60);
  };
  const avOf = (p: Pilot): Avatar => p.boarding!.avatar(p.id)!;
  /** Stand a boarder somewhere on the deck. */
  const stand = (p: Pilot, at: [number, number]): void => { const av = avOf(p); av.x = at[0]; av.y = at[1]; };
  const leave = (p: Pilot): void => {
    const b = p.boarding!, sp = spots(b);
    stand(p, standBy(b, sp.hatch.x, sp.hatch.y));
    b.act(p.id, 'use', 1, 0);
  };

  check(!bw.stopped(true), 'a session: nothing stops space, not a boarding either');
  ben.ship.hullMax = ben.ship.hull = 1e6;

  // Two pilots board the same frigate.
  const f1 = prey(4);
  away(ben);
  board(f1, cap, ann);
  const raid = f1.raid!;
  check(!!raid && cap.boarding === raid && ann.boarding === raid && raid.avatars.length === 2, 'two pilots board the same frigate: one interior, both on its deck');
  check(!said(ann, 'ANOTHER PARTY') && (said(cap, 'ANN IS ABOARD WITH YOU') || said(ann, `${cap.name} IS ABOARD WITH YOU`)), 'the second comes in at the same airlock, and the first is told');
  check(avOf(cap).name === cap.name && avOf(ann).color === ann.color && Math.hypot(avOf(cap).x - avOf(ann).x, avOf(cap).y - avOf(ann).y) < 12, 'each has an avatar of their own, in their name and colour, at the airlock');
  check(cap.boardSeq.phase === 3 && ann.boardSeq.phase === 3 && cap.berthed && bw.latched(cap) && bw.grappled(f1), 'their ships ride latched to her flanks; she is grappled');
  const tubes: number[] = [];
  for (const q of bw.pilots) bw.boardTube(q, tubes);
  check(tubes.length === 24, 'a boarding tube shows from each latched ship while its pilot is aboard');

  // Space runs on: a third pilot flies, she cannot follow, and her guns go on firing at him, not at the ships on her own flank.
  put(ben.ship, f1.x + 380, f1.y + 260);
  const t0 = bw.time, at0 = { x: f1.x, y: f1.y }, benY = ben.ship.y;
  const hp0 = [cap, ann].map((p) => p.ship.hull + p.ship.shield);
  let hers = 0;
  const seenShots = new Set<unknown>();
  fly.set(ben, () => ({ thrust: 0.3 }));
  runB(6, () => { for (const b of deep(bw).bolts) if (b.owner === f1 && !seenShots.has(b)) { seenShots.add(b); hers++; } });
  check(bw.time - t0 > 5.9 && ben.ship.y > benY + 20, 'space keeps running while the party is aboard: the pilot outside flies on');
  check(Math.hypot(f1.x - at0.x, f1.y - at0.y) < 60 && f1.throttle < 0.05, `grappled, her engines are dead: she has not gone after him (${Math.hypot(f1.x - at0.x, f1.y - at0.y).toFixed(1)} units of drift)`);
  check(hers > 0, `her turrets keep firing at the pilot outside (${hers} shots in six seconds)`);
  check([cap, ann].every((p, k) => p.ship.hull + p.ship.shield >= hp0[k] - 0.01), 'but cannot bear on the ships latched to her own flanks');
  // Until the party wrecks her fire control: that counts at once, out in space.
  (raid as any).hitMachine(2, 999, avOf(cap));
  runB(0.1);
  // (Bolts already in flight, some from the last frame before the wreck, are not new shots.)
  for (const q of deep(bw).bolts) if (q.owner === f1) seenShots.add(q);
  hers = 0;
  runB(4, () => { for (const b of deep(bw).bolts) if (b.owner === f1 && !seenShots.has(b)) { seenShots.add(b); hers++; } });
  check(f1.down.includes('weapons') && hers === 0, 'the party wrecks her fire control from inside: her guns fall silent there and then');
  fly.delete(ben);

  // Inside: the crew go for the nearest boarder, and for one who shoots them.
  const R: any = raid;
  const free = (cx: number, cy: number, near: boolean): [number, number] | null => {
    let best: [number, number] | null = null, bd = near ? Infinity : -1;
    for (let oy = -5; oy <= 5; oy++)
      for (let ox = -5; ox <= 5; ox++) {
        const px = cx + ox * 6, py = cy + oy * 6, i = R.tileAt(px, py);
        if (i < 0 || R.solidInset(i) >= 0 || R.deck.tile[i] !== 2 || !R.los(cx, cy, px, py)) continue;
        const d = Math.hypot(px - cx, py - cy);
        if (d < 10 || d > 60) continue;
        if (near ? d < bd : d > bd) { bd = d; best = [px, py]; }
      }
    return best;
  };
  let guard: any = null, nearSpot: [number, number] | null = null, farSpot: [number, number] | null = null;
  for (const c of R.crew) {
    const a = free(c.x, c.y, true), b = free(c.x, c.y, false);
    if (a && b && Math.hypot(b[0] - c.x, b[1] - c.y) > Math.hypot(a[0] - c.x, a[1] - c.y) + 10) { guard = c; nearSpot = a; farSpot = b; break; }
  }
  check(!!guard, 'a crewman with room around him to test on');
  if (guard && nearSpot && farSpot) {
    const gx = guard.x, gy = guard.y;
    guard.tgt = null;
    guard.think = 0;
    runB(0.6, () => { guard.x = gx; guard.y = gy; stand(ann, nearSpot!); stand(cap, farSpot!); });
    check(guard.tgt === avOf(ann) && guard.state === 1, 'a crewman goes for the nearest boarder he can see');
    R.hitCrew(guard, 5, avOf(cap));
    check(guard.tgt === avOf(cap), 'and turns on the one who shoots him');
    R.hitCrew(guard, 999, avOf(ann));
    check(avOf(ann).tally.kills === 1 && avOf(cap).tally.kills === 0 && guard.state === 4, 'a kill is the boarder\'s whose shot it was');
  }
  // Shots are heard, whoever fires them.
  const idle = R.crew.filter((c: any) => c.state === 0);
  for (const c of idle) { c.alert = 0; }
  const sp1 = spots(raid);
  stand(ann, standBy(raid, sp1.hatch.x, sp1.hatch.y));
  stand(cap, standBy(raid, sp1.hatch.x, sp1.hatch.y));
  foot.set(ann, () => ({ ...FOOT_REST, fire: true }));
  runB(0.5);
  foot.delete(ann);
  const inEar = idle.filter((c: any) => Math.hypot(c.x - avOf(ann).x, c.y - avOf(ann).y) < 100);
  check(inEar.length === 0 || inEar.some((c: any) => c.alert > 0 || c.state !== 0), `the crew hear a shot from any of them (${inEar.length} in earshot of the second boarder's gun)`);

  // Pickups: credits to whoever picks them up, a medkit to whoever needs it.
  for (const c of R.crew) if (c.state !== 4) R.hitCrew(c, 999, null);
  R.pickups.length = 0;
  const lootA = avOf(ann).tally.loot, lootC = avOf(cap).tally.loot;
  const sA = standBy(raid, sp1.hatch.x, sp1.hatch.y), sC = standBy(raid, sp1.console.x, sp1.console.y);
  stand(ann, sA);
  stand(cap, sC);
  R.addPickup(0, 50, sA[0], sA[1]);
  tough = false;
  avOf(ann).hp = 100;
  avOf(cap).hp = 55;
  R.addPickup(1, 40, sA[0], sA[1]);
  R.addPickup(1, 40, sC[0], sC[1]);
  runB(0.6);
  tough = true;
  check(avOf(ann).tally.loot === lootA + 50 && avOf(cap).tally.loot === lootC, 'credits on the deck go to the boarder who walks over them');
  check(avOf(cap).hp === 95 && R.pickups.length === 1 && R.pickups[0].kind === 1, 'a medkit heals the hurt boarder who reaches it; the unhurt one leaves theirs lying');

  // A locker opened by one, a door hacked by the other: the same doors and lockers for both.
  const lockedBefore = sp1.lockedDoors.length;
  if (sp1.lockedDoors.length) {
    const dr = sp1.lockedDoors[0];
    stand(ann, standBy(raid, dr.x, dr.y));
    raid.act(ann.id, 'hackOk', dr.i, 0);
    check(spots(raid).lockedDoors.length === lockedBefore - 1, 'one boarder hacks a door: it is open for the whole party');
    stand(ann, sA);
    const far = spots(raid).lockedDoors.sort((a, b) => Math.hypot(b.x - sA[0], b.y - sA[1]) - Math.hypot(a.x - sA[0], a.y - sA[1]))[0];
    if (far && Math.hypot(far.x - sA[0], far.y - sA[1]) > 40) {
      raid.act(ann.id, 'hackOk', far.i, 0);
      check(spots(raid).lockedDoors.length === lockedBefore - 1, 'but not from the far end of the ship (the host checks the boarder is at the lock)');
    }
  }

  // The bridge: any boarder may take her; the prize is split among those aboard.
  const c0 = [cap.credits, ann.credits], kills0 = ann.kills;
  const prize = Math.round((f1.def.price * 0.2) / 10) * 10, each = Math.round(prize / 2 / 10) * 10;
  stand(ann, standBy(raid, sp1.console.x, sp1.console.y));
  raid.act(ann.id, 'hackOk', -1, 0);
  runB(0.1);
  check(f1.captured && f1.label.endsWith('(PRIZE)') && raid.result.captured, 'a boarder hacks the bridge console: she strikes her colours, there and then');
  check(cap.credits === c0[0] + each && ann.credits === c0[1] + each && said(ann, 'A 2-WAY SPLIT'), `the prize money is split between the two aboard (${each} CR each of ${prize})`);
  check(ann.kills === kills0 + 1 && cap.kills === 0, 'the capture counts for the pilot who took the bridge');
  check(!bw.commandable(f1), 'nobody takes her helm while the party is still aboard');
  // Out through the airlock: each keeps what they picked up.
  const lootAnn = avOf(ann).tally.loot, annC = ann.credits;
  leave(ann);
  runB(0.1);
  check(ann.boarding === null && ann.boardSeq.phase === -1 && cap.boarding === raid && raid.avatars.length === 1 && ann.credits === annC + lootAnn, 'one leaves by the airlock and casts off with their loot; the other is still aboard');
  hostCmd = () => ({ ...FOOT_REST, use: true });
  stand(cap, standBy(raid, sp1.hatch.x, sp1.hatch.y));
  runB(0.2);
  hostCmd = () => FOOT_REST;
  check(cap.boarding === null && f1.raid === null, 'the last one out closes the interior');
  runB(2);
  check(cap.boardSeq.phase === 0 && ann.boardSeq.phase === 0 && !cap.berthed && cap.ship.alive && ann.ship.alive, 'both cast off and fly again');
  check(bw.commandable(f1), 'and now she can be taken');
  beside(ben, f1, 1);
  runB(0.1);
  check(ben.commandPrompt === null, 'a pilot who was never aboard is not offered her helm');
  bw.takeCommand(ben, f1, true);
  check(bw.ships.includes(f1), 'an ineligible pilot cannot take the prize');
  beside(ann, f1, 1);
  runB(0.1);
  check(ann.commandPrompt === f1, 'an eligible pilot can still take her helm from alongside');
  bw.takeCommand(ann, f1);
  check(bw.ships.includes(f1), 'the outside offer requires confirmation');
  bw.takeCommand(ann, f1, true);
  check(ann.ship.cls === 4 && !bw.ships.includes(f1), 'the confirmed outside offer gives her helm to the boarder');
  ann.ship.hullMax = ann.ship.hull = 1e6;

  // A cruiser's crew musters to the party alongside her: two boarders face far more than one would.
  {
    const down = [false, false, false, false, false];
    const solo = generateDeck(6, 4242, 0, down).crew, two = generateDeck(6, 4242, 0, down, false, null, 2).crew;
    const heavies = (c: { type: number }[]): number => c.filter((q) => q.type === 1).length;
    check(solo.length >= 14 && two.length >= solo.length * 1.4 && heavies(two) > heavies(solo), `a cruiser holds ${solo.length} crew against one boarder, ${two.length} (${heavies(two)} heavies) against two`);
    away(cap);
    const cr = prey(6);
    put(cr, x + 6000, y + 6000);
    beside(ann, cr, 1);
    beside(ben, cr, -1);
    const party = hid(bw).boardingSetup(cr).party;
    check(party === 2, `in a session she counts the friends alongside her: a party of ${party}`);
    cr.alive = false;
    away(ann);
    away(ben, 1);
    runB(0.1);
  }

  // A reactor breach: everyone runs; one makes the airlock, one does not.
  away(cap);
  const d1 = prey(5);
  board(d1, ann, ben);
  const raid2 = d1.raid!, R2: any = raid2;
  check(ann.boarding === raid2 && ben.boarding === raid2, 'two more board a destroyer');
  for (const c of R2.crew) R2.hitCrew(c, 999, null);
  R2.hitMachine(3, 999, avOf(ann));
  runB(0.1);
  check(d1.overloadT > 20 && d1.down.includes('reactor') && said(ann, 'EVERYONE TO THE AIRLOCK') && said(ben, 'EVERYONE TO THE AIRLOCK') && said(cap, 'REACTOR BREACHED - STAND CLEAR'), 'the reactor is breached: the countdown runs in space too, and everyone is told');
  check(!bw.boardable(cap, d1), 'nobody else boards her now');
  leave(ben);
  runB(2);
  check(ben.boarding === null && ben.ship.alive && ben.boardSeq.phase === 0 && ann.boarding === raid2, 'one reaches the airlock and casts off; the other is still aboard');
  put(ben.ship, d1.x + 3000, d1.y);
  const annKills = ann.kills, annCr = ann.credits;
  R2.overT = 0.5;
  runB(1);
  check(avOf(ann).dead && avOf(ann).blast && ann.boarding === raid2, 'the countdown runs out: the boarder still aboard is caught in the blast');
  runB(2.2);
  check(ann.boarding === null && !ann.ship.alive && said(ann, 'LOST ABOARD'), 'and is lost with their ship, like dying in space');
  runB(1.5);
  check(!d1.alive && ann.kills === annKills + 1 && ann.credits > annCr, 'she blows up moments later; the kill and its bounty are the saboteur\'s');
  check(ben.ship.alive, 'the one who got clear is unhurt');
  runB(4);
  check(ann.ship.alive && said(ann, 'RECOVERED AT'), 'the lost boarder comes back at their last dock, as from any death');

  // A boarder's own ship shot away while they are aboard: stranded, then out by escape pod.
  away(ann); away(ben, 1);
  const f2 = prey(4);
  board(f2, cap);
  const raid3 = f2.raid!, R3: any = raid3;
  for (const c of R3.crew) R3.hitCrew(c, 999, null);
  const [raider] = hid(bw).spawnPirates(1, f2.x + 260, f2.y - 200, cap.ship, [0]);
  const h0 = cap.ship.hull + cap.ship.shield;
  for (let i = 0; i < 40 && cap.ship.hull + cap.ship.shield >= h0 && raider.alive; i++) runB(0.5);
  check(cap.ship.hull + cap.ship.shield < h0, 'a latched ship can be shot at: a raider outside hits the boarder\'s ship');
  raider.alive = false;
  const before = bw.time;
  hid(bw).kill(cap.ship, null);
  runB(0.2);
  check(cap.stranded && said(cap, 'YOUR SHIP IS LOST') && said(ann, `${cap.name} IS STRANDED ABOARD`), 'her ship is destroyed outside: she is stranded aboard, and the others are told');
  runB(5);
  check(bw.time - before > 4.9 && cap.boarding === raid3 && !cap.ship.alive && !avOf(cap).dead, 'not sent home: still on her feet aboard five seconds on, with no ship');
  // She can still finish what she came for.
  const sp3 = spots(raid3);
  let opened = false;
  // (A locker well away from the airlock, so E is the locker's.)
  const li = sp3.lockers.findIndex((l) => Math.hypot(l.x - sp3.hatch.x, l.y - sp3.hatch.y) > 36);
  if (li >= 0) {
    stand(cap, standBy(raid3, sp3.lockers[li].x, sp3.lockers[li].y));
    hostCmd = () => ({ ...FOOT_REST, use: true });
    runB(0.2);
    hostCmd = () => FOOT_REST;
    opened = R3.lockers[li].open;
    runB(1.5);
  }
  check(li < 0 || opened, 'she can go on looting');
  const loot3 = avOf(cap).tally.loot, cr3 = cap.credits;
  stand(cap, standBy(raid3, sp3.hatch.x, sp3.hatch.y));
  hostCmd = () => ({ ...FOOT_REST, use: true });
  runB(0.2);
  hostCmd = () => FOOT_REST;
  const st = cap.lastDock && cap.lastDockSector === bw.sectorIndex ? cap.lastDock : null;
  const home = st ? { x: st.x, y: st.y, r: st.dockRange + 400 } : { x: bw.gate.x, y: bw.gate.y, r: 1200 };
  check(cap.boarding === null && !cap.stranded && cap.ship.alive && cap.boardSeq.phase === 0 && said(cap, 'ESCAPE POD AWAY'), 'out through the airlock in an escape pod');
  check(Math.hypot(cap.ship.x - home.x, cap.ship.y - home.y) < home.r && cap.credits === cr3 + loot3 - Math.floor((cr3 + loot3) * 0.1), 'which drops her at her last dock in a recovered ship, at the price of any lost ship, with what she looted');

  // Dying aboard: that boarder is lost; the other carries on. And she cannot be shot out from under a party.
  board(f2, ann, ben);
  const raid4 = f2.raid!, R4: any = raid4;
  check(raid4 !== raid3 && ann.boarding === raid4 && ben.boarding === raid4, 'boarded again, she has a new interior');
  for (const c of R4.crew) R4.hitCrew(c, 999, null);
  R4.hitPlayer(avOf(ann), 999);
  check(avOf(ann).dead, 'a boarder is shot down aboard');
  runB(2.3);
  check(ann.boarding === null && !ann.ship.alive && said(ann, 'LOST ABOARD') && ben.boarding === raid4 && raid4.avatars.length === 1, 'they are lost (their ship with them); the other boarder carries on');
  deep(bw).damage(f2, 1e7, f2.x, f2.y, 0, null);
  check(f2.alive && f2.hull === 1, 'with a party aboard she cannot be destroyed from outside: her hull holds at 1');
  runB(4);
  check(ann.ship.alive, 'the lost boarder is back at their dock');
  // A pilot who leaves the session while aboard is off the deck.
  bw.removePilot(ben);
  runB(0.1);
  check(f2.raid === null && !bw.pilots.includes(ben), 'a pilot who leaves the session while aboard is taken off the deck, and the empty interior closes');

  // Single player: the interior is the pilot's own, and space stops for it.
  const sw = new World(models, stacks);
  talk(sw);
  quiet(sw);
  const [sx, sy] = openSpace(sw);
  const [sprey] = hid(sw).spawnPirates(1, sx, sy, null, [4]);
  put(sprey, sx, sy);
  sprey.vx = sprey.vy = 0; sprey.shield = 0; sprey.shieldDelay = 600;
  put(sw.host.ship, sx + sprey.rad + sw.host.ship.rad + 30, sy);
  run(sw, 5);
  sw.beginBoard(sw.host, sprey);
  for (let i = 0; i < 600 && !sw.host.boarding; i++) run(sw, 1);
  const sb: any = sw.host.boarding;
  check(!!sb && sprey.raid === null && sb.mode === 0 && sb.avatars.length === 1 && sb.avatars[0].tally === sb.result && sw.stopped(true) && !sw.grappled(sprey) && !sw.latched(sw.host), 'single player: the interior is the pilot\'s own, space stops for it, and nothing is grappled or latched');
}

// ---- boarding readability: the way out is pointed at when it matters, and drawing changes nothing ----
console.log('Boarding readability:');
{
  type Inner = { titleT: number; result: { overload: boolean }; captured: boolean; crew: { x: number; y: number; hp: number }[]; crewRings: unknown[]; deck: { tile: Uint8Array; hatch: number; hatchDir: number; W: number } };
  const setup: BoardingSetup = { race: 2, cls: 6, label: 'TEST CRUISER', seed: 4242, down: [], damage: 0.2 };
  const a = new Boarding(setup), b = new Boarding(setup);
  const ai = a as unknown as Inner, bi = b as unknown as Inner;
  check(a.airlockCue() === 1, 'on coming aboard the airlock is pointed out (arrival cue)');
  ai.titleT = 8;
  check(a.airlockCue() === 0, 'once settled aboard the airlock pointer stands down');
  ai.result.overload = true;
  check(a.airlockCue() === 2, 'with the reactor going the way out is pointed at');
  ai.result.overload = false;
  ai.captured = true;
  check(a.airlockCue() === 2, 'with the bridge taken the way out is pointed at');
  ai.captured = false;
  check(ai.crewRings.length === ai.crew.length && ai.crew.length > 0, 'every crewman stands in a ring of his own');
  const d = ai.deck;
  check(d.tile[d.hatch + d.hatchDir] === 0, 'the hatch opens onto space, where the boarding tube is drawn');
  // Draw one of two identical interiors many times over: the other must not drift from it.
  const bfb = new FrameBuffer();
  bfb.resize(480, 270);
  const bst = new StackRenderer(bfb, new Camera());
  for (let i = 0; i < 30; i++) {
    bfb.beginFrame();
    a.draw(bfb, bst, i * 0.25);
  }
  const sig = (q: Inner) => q.crew.map((c) => `${c.x.toFixed(3)},${c.y.toFixed(3)},${c.hp}`).join(';') + Array.from(q.deck.tile).join('');
  check(sig(ai) === sig(bi), 'drawing the dock, labels and rings leaves the shared interior as it was');
}

// ---- single player has not moved: saves ----------------------------------------------------------------
console.log('Single-player saves:');
{
  const s1 = new World(models, stacks);
  talk(s1);
  const p = s1.host;
  put(p.ship, st.x + st.dockRange - 30, st.y);
  run(s1, 3);
  s1.beginDock(p, s1.stations[0]);
  for (let i = 0; i < 1500 && !p.docked; i++) run(s1, 1);
  p.credits += 5000;
  s1.buy(p, 0, 2);
  s1.buy(p, 1, 1);
  s1.fitGun(p, 0, { weapon: 1, tier: 1 });
  s1.buySpare(p, { weapon: 0, tier: 2 });
  s1.acceptMission(p, s1.stations[0], Math.max(0, s1.stations[0].missions.findIndex((m) => m.kind === 'bounty')));
  for (const j of [...s1.stations[0].jobs]) s1.takeJob(p, s1.stations[0], j);
  s1.adjustStanding(p, 2, -7.5, '');
  p.ship.hull -= 11;
  const d1 = JSON.parse(JSON.stringify(s1.saveState())) as SaveData;
  // (Plus the layout spread its positions are at: docs/spread.md.)
  const legacyKeys = ['armory', 'at', 'beat', 'cargo', 'cargoCost', 'chapter', 'cls', 'complete', 'credits', 'dockedAt', 'fits', 'fuel', 'heading', 'hull', 'hullMax', 'kills', 'lastDock', 'lastDockSector',
    'layout', 'missions', 'race', 'routes', 'sector', 'standing', 'story', 'v', 'wreckFound', 'wreckLoot', 'x', 'y'];
  check(same(Object.keys(d1).sort(), legacyKeys), 'a save has exactly the fields it always had, and what its hull is out of (no pilot list, no name)');
  check(d1.credits === p.credits && d1.cargo[0] === 2 && d1.dockedAt === 0 && d1.missions.length === p.missions.length && d1.missions.length >= 1 && d1.armory?.length === 1 && d1.fits?.[0]?.weapon === 1, 'holding the host\'s purse, hold, contracts, armory and fittings');
  const s2 = new World(models, stacks);
  s2.loadState(JSON.parse(JSON.stringify(d1)) as SaveData);
  const d2 = JSON.parse(JSON.stringify(s2.saveState())) as SaveData;
  d2.at = d1.at;
  // Loading puts a docked pilot just off the station they were at, in flight.
  check(same({ ...d2, x: 0, y: 0, heading: 0, dockedAt: 0 }, { ...d1, x: 0, y: 0, heading: 0, dockedAt: 0 }) && d2.dockedAt === -1, 'saved, loaded into a fresh world and saved again: the same game');
  check(s2.pilots.length === 1 && s2.host.credits === p.credits && s2.host.missions.length === p.missions.length && s2.host.ship.hull === Math.round(p.ship.hull), 'one pilot, with their credits, contracts and hull damage');

  // A save written by the game before there were pilots (taken from it in flight, in a carrier, with side jobs on).
  const old = JSON.parse(readFileSync('tools/mp/save-before-pilots.json', 'utf8')) as SaveData;
  const s3 = new World(models, stacks);
  s3.loadState(JSON.parse(JSON.stringify(old)) as SaveData);
  const h = s3.host;
  check(h.ship.race === old.race && h.ship.cls === old.cls && h.credits === old.credits && h.kills === old.kills && h.fuel === old.fuel && same(h.standing, old.standing), 'a save from before there were pilots loads: hull, credits, kills, fuel, standing');
  // Its place is now over OLD THUNDER (Ember Reach was spread out after it was written): it comes back just off the planet's rim.
  // (Written before the sectors were spread 2.5x as well, docs/spread.md: its place, and its jobs' spots, are where the spread put them.)
  const thunder = SECTORS[old.sector].planets.find((q) => q.name === 'OLD THUNDER')!;
  const off = Math.hypot(h.ship.x - thunder.x, h.ship.y - thunder.y) - thunder.r;
  check(s3.sectorIndex === old.sector && off > 0 && off < 400 && Math.hypot(h.ship.x - spreadPilot(old, old.sector).x, h.ship.y - spreadPilot(old, old.sector).y) < 1000 && s3.story.id === old.story?.id, 'in its sector, by its place (clear of the planet now there), at its story beat');
  // (Her class carries more guns now: the old fittings are on the hardpoints they were made for, the new ones stock.)
  const oldN = old.fits?.length ?? 0;
  check(h.missions.length === old.missions.length && same(h.armory, old.armory) && same(h.fitsState().slice(0, oldN), old.fits) && h.fitsState().length >= oldN, 'with its side jobs, armory and fittings');
  const d3 = JSON.parse(JSON.stringify(s3.saveState())) as SaveData;
  // What the old game itself wrote on saving this again: the last dock is forgotten, being in another sector.
  // (Hulls were made tougher in the balance pass: an old save's hull keeps its share of the whole, and now says what it is out of.)
  // (And the hold has a slot for XENO RESIN, the bugs' good, which an old save never had: empty.)
  const oldG = old.cargo.length;
  // (The old save is given the keys its stage had earned, as flags.)
  const migratedFlags = d3.story?.flags ?? [];
  check((old.story?.flags ?? []).every((f) => migratedFlags.includes(f)) && migratedFlags.every((f) => f.startsWith('key:') || old.story?.flags?.includes(f)), 'its story flags gain only the keys its stage had earned');
  const migratedStory = { ...old.story, keys: 1, flags: migratedFlags };
  check(same({ ...d3, at: 0, x: 0, y: 0, fits: d3.fits?.slice(0, oldN), hull: 0, hullMax: 0, cargo: d3.cargo.slice(0, oldG), cargoCost: d3.cargoCost.slice(0, oldG) }, { ...spreadPilot(old, old.sector), story: migratedStory, v: SAVE_VERSION, at: 0, lastDock: -1, x: 0, y: 0, hull: 0, hullMax: 0 })
    && d3.cargo.slice(oldG).every((v) => v === 0), 'and saves again with the current story format, hull and hold');
  check(d3.hullMax === CLASSES[old.cls].hull && Math.abs(d3.hull / d3.hullMax - old.hull / LEGACY_HULL[old.cls]) < 0.01, `its hull is as whole as it was (${old.hull} of ${LEGACY_HULL[old.cls]}, now ${d3.hull} of ${d3.hullMax})`);

  // A save in flight from where a station or planet stands now (they were moved apart once) comes back clear of it.
  const sec0 = SECTORS[0];
  for (const at of [sec0.stations.find((q) => q.name === 'OUTPOST KORREX')!, sec0.planets.find((q) => q.name === 'GRAXIS')!]) {
    const s4 = new World(models, stacks);
    s4.loadState({ ...(JSON.parse(JSON.stringify(d1)) as SaveData), sector: 0, dockedAt: -1, x: at.x + 40, y: at.y - 25 });
    const q = s4.host.ship;
    const inside = s4.sector.planets.some((pl) => Math.hypot(q.x - pl.x, q.y - pl.y) < pl.r) || s4.stations.some((st) => !st.planet && Math.hypot(q.x - st.x, q.y - st.y) < st.dockRange - 1);
    check(!inside && Math.hypot(q.x - at.x, q.y - at.y) < 3000, `a save from inside ${at.name} is set down just outside it`);
  }
}

console.log('Auto turret prices and fittings:');
{
  const table: Array<[number, string, number[]]> = [
    [C_TRANSPORT, 'transport', [300, 1320, 2400]], [C_FREIGHTER, 'freighter', [460, 1380, 3220]],
    [C_FRIGATE, 'frigate', [700, 2100, 4900]], [C_DESTROYER, 'destroyer', [1400, 4200, 9800]], [C_CRUISER, 'cruiser', [2600, 7800, 18200]],
  ];
  for (const [cls, name, prices] of table)
    check([1, 2, 3].every((mk) => upgradePrice(cls, mk, U_TURRETS) === prices[mk - 1]), `auto_turret_prices: a ${name}'s turrets cost ${prices.join(' / ')}`);
  const hull = C_DESTROYER;
  const lines = [3, 2, 1, 0, 2] as const;
  const paid = lines.reduce((t, level, line) => { let sum = 0; for (let k = 1; k <= level; k++) sum += upgradePrice(hull, k, line); return t + sum; }, 0);
  check(upgradeResale(hull, [...lines]) === Math.round(paid / 2) && paid > 0
    && upgradeResale(hull, [0, 0, 0, 0, 2]) === Math.round((upgradePrice(hull, 1, U_TURRETS) + upgradePrice(hull, 2, U_TURRETS)) / 2),
    'auto_turret_resale: half the sum of all five lines, each at its own ladder');
  const exact = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  check(exact(cleanUpgrades([1, 2, 2]), [1, 2, 2, 2, 0]) && exact(cleanUpgrades([1, 2, 2, 3]), [1, 2, 2, 3, 0]),
    'upgrades_legacy: 3- and 4-line arrays load with turrets 0');
  check(exact(cleanUpgrades([1, 2, 3, 0, 1, 1]), [0, 0, 0, 0, 0]) && exact(cleanUpgrades([9, 9, 9, 9, 9]), [3, 3, 3, 3, 3]) && exact(cleanUpgrades('x'), [0, 0, 0, 0, 0]),
    'upgrades_legacy: a 6-line array is five zeros and five lines clamp to MK III');
  const w = new World(models, stacks);
  quiet(w);
  const fighter = w.host.ship, trans = w.addPilot({ name: 'HAULER', race: fighter.race, cls: C_TRANSPORT }).ship;
  fighter.setUpgrades([0, 0, 0, 0, 3]);
  trans.setUpgrades([0, 0, 0, 0, 3]);
  check(fighter.upgrades[U_TURRETS] === 0 && trans.upgrades[U_TURRETS] === 3, 'auto_turret_clamp: a fighter keeps no turrets, a transport keeps MK III');
}

console.log('Auto turrets at the shipyard:');
{
  const yard = new World(models, stacks);
  quiet(yard);
  talk(yard);
  const p = yard.host;
  const station = yard.stations.find((s) => s.def.yard.length)!;
  const hullAs = (cls: number): void => { const c = p.credits; p.credits = 1e8; yard.buyShip(p, p.ship.race, cls); p.credits = c; };
  const buy = (level: number) => yard.portDo(p, 'upgradeHull', [U_TURRETS, level, p.ship.cls]);
  p.docked = station;
  for (const [cls, name] of [[C_FIGHTER, 'FIGHTER'], [C_SHUTTLE, 'SHUTTLE']] as const) {
    hullAs(cls);
    p.credits = 1e6;
    const r = buy(1);
    check(!r.ok && r.text === `NO TURRET RING ON A ${name}` && p.credits === 1e6 && p.ship.upgrades[U_TURRETS] === 0,
      `auto_turret_refused: a ${name.toLowerCase()} gets "${r.text}" and keeps its credits`);
  }
  hullAs(C_TRANSPORT);
  p.credits = 1e6;
  const one = buy(1), two = buy(2);
  check(one.ok && two.ok && p.ship.upgrades[U_TURRETS] === 2 && p.credits === 1e6 - 300 - 1320, 'auto_turret_buy: a transport buys MK I for 300 then MK II for 1,320');
  const saved = JSON.parse(JSON.stringify(yard.saveState())) as SaveData;
  const loaded = new World(models, stacks);
  loaded.loadState(saved);
  check(loaded.host.ship.cls === C_TRANSPORT && loaded.host.ship.upgrades[U_TURRETS] === 2, 'auto_turret_buy: the level survives save and load');
  hullAs(C_FREIGHTER);
  check(p.ship.upgrades[U_TURRETS] === 0, 'auto_turret_buy: a hull change resets the turret level');
}

console.log('Auto turrets on the hull:');
{
  const w = new World(models, stacks);
  quiet(w);
  const mine = (cls: number, level: number): Ship => {
    const sh = w.addPilot({ name: 'T' + cls + level, race: w.host.ship.race, cls }).ship;
    sh.setUpgrades([0, 0, 0, 0, level]);
    return sh;
  };
  const t0 = mine(C_TRANSPORT, 0), t1 = mine(C_TRANSPORT, 1), t2 = mine(C_TRANSPORT, 2), c2 = mine(C_CRUISER, 2), f2 = mine(C_FRIGATE, 2);
  check(t0.autos.length === 0 && t1.autos.length === 1 && t2.autos.length === 2 && c2.autos.length === 4,
    'auto_turret_build: none at level 0, one at MK I, two at MK II, four on a cruiser at MK II');
  check(t2.mounts.length === 0 && c2.mounts.length > 0
    && t2.autos.every((m) => m.inst && m.weapon === 2 && m.tier === 2),
    'auto_turret_build: the turrets are labelled W_FLAK at their level and never join the mounts');
  const key = (list: Ship['mounts']) => list.map((m) => `${m.lx.toFixed(2)},${m.ly.toFixed(2)}`).join('|');
  check(f2.autos.length === 2 && f2.mounts.length === 3 && key(f2.autos) !== key(f2.mounts) && f2.autos.every((m) => f2.mounts.every((q) => q.lx !== m.lx || q.ly !== m.ly)),
    "auto_turret_build: a frigate's auto placements differ from its battery's");
  t2.setUpgrades([0, 0, 0, 0, 0]);
  check(t2.autos.length === 0, 'auto_turret_build: removing the level removes the turrets');
}

console.log('Hull upgrades:');
{
  const yard = new World(models, stacks);
  quiet(yard);
  talk(yard);
  const p = yard.host, ship = p.ship;
  const other = yard.addPilot({ name: 'STOCK', race: ship.race, cls: ship.cls });
  const stock = other.ship;
  const station = yard.stations.find((s) => s.def.yard.length)!;
  const buy = (line: number, level: number) => yard.portDo(p, 'upgradeHull', [line, level, ship.cls]);
  check(!buy(0, 1).ok, 'hardware must be fitted in port');
  p.docked = station;
  p.credits = upgradePrice(ship.cls, 1) - 1;
  const broke = p.credits;
  const refusal = buy(0, 1);
  check(!refusal.ok && !!refusal.text && p.credits === broke && same(ship.upgrades, [0, 0, 0, 0, 0]), 'one credit short gets a refusal and keeps the purse and hull untouched');
  p.credits = 1e6;
  check(!yard.portDo(p, 'upgradeHull', [0, 1, C_DESTROYER]).ok && p.credits === 1e6, 'a quote for another hull class cannot charge the pilot');
  for (let level = 1; level <= 3; level++) {
    const price = upgradePrice(ship.cls, level);
    check(price > 0 && (level === 1 || price > upgradePrice(ship.cls, level - 1))
      && upgradePrice(C_DESTROYER, level) > upgradePrice(C_FIGHTER, level), `MK ${level} scales with hull and level`);
    for (let line = 0; line < 4; line++) {
      const purse = p.credits;
      check(buy(line, level).ok && ship.upgrades[line] === level && p.credits === purse - price,
        `system ${line} fits MK ${level} at the quoted price`);
      check(!buy(line, level).ok && p.credits === purse - price, 'a repeated order cannot charge for the following level');
    }
  }
  check(!buy(1, 4).ok && same(ship.upgrades, [3, 3, 3, 3, 0]), 'MK III is the last fitting');
  const scales = (a: number, b: number, factor: number) => Math.abs(a - b * factor) < 1e-8;
  check(ship.shieldMax === Math.round(stock.shieldMax * 1.6) && scales(ship.shieldRegen, stock.shieldRegen, 1.6),
    'MK III shields have 60% more capacity and recharge');
  check(scales(ship.def.accel, stock.def.accel, 1.3) && scales(ship.def.accel / ship.def.drag, stock.def.accel / stock.def.drag, 1.3),
    'MK III engines add 30% acceleration and top speed');
  check(scales(ship.def.turn, stock.def.turn, 1.4) && scales(ship.def.turnResp, stock.def.turnResp, 1.4),
    'MK III thrusters add 40% turn rate and response');
  check(scales(ship.boostMax, stock.boostMax, 1.6) && scales(ship.boostPulse, stock.boostPulse, 1.6),
    'MK III boost adds 60% tank and refill');
  const saved = JSON.parse(JSON.stringify(yard.saveState())) as SaveData;
  const loaded = new World(models, stacks);
  loaded.loadState(saved);
  const restored = loaded.host.ship;
  check(same(restored.upgrades, ship.upgrades) && restored.shieldMax === ship.shieldMax && restored.boostMax === ship.boostMax
    && restored.def.accel === ship.def.accel && restored.def.turn === ship.def.turn
    && restored.def.turnResp === ship.def.turnResp, 'all four installed systems fly again after a save and load');
  // The systems are paid back at half on a trade-in, as guns are, and the shipyard counts them in its offer.
  {
    const lp = loaded.host, spent = [1, 2, 3].reduce((t, k) => t + upgradePrice(restored.cls, k), 0) * 4;
    const back = upgradeResale(restored.cls, restored.upgrades), offer = lp.tradeIn(), purse = lp.credits;
    check(back === Math.round(spent / 2) && lp.systemsResale() === back && offer >= Math.round(restored.def.price * 0.6) + back,
      `four MK III systems (${spent} CR) count ${back} CR towards the trade-in, half what they cost`);
    check(lp.hullSale() >= Math.round(restored.def.price * 0.6) + back, 'and towards what the hull fetches when its pilot takes command of a prize');
    loaded.buyShip(lp, restored.race, C_FRIGATE);
    check(lp.credits === purse - (CLASSES[C_FRIGATE].price - offer), 'the new hull costs its price less that whole offer');
  }
  check(loaded.host.ship.cls === C_FRIGATE && same(loaded.host.ship.upgrades, [0, 0, 0, 0, 0]) && !('upgrades' in loaded.saveState()),
    'trading the hull leaves the new one stock and omits upgrades from its save');
  loaded.loadState({ ...saved, upgrades: [1, 2, 3] });
  check(loaded.host.ship.cls === ship.cls && loaded.host.ship.race === ship.race && same(loaded.host.ship.upgrades, [1, 2, 2, 3, 0]),
    'a legacy save keeps its hull and copies its engine level into thrusters');
  check(same(cleanPilot({ ...saved, upgrades: [-2, 9, 2] })?.upgrades, [0, 3, 3, 2, 0]),
    'a legacy guest fitting clamps levels and shares the engine Mk with thrusters');
  check(same(cleanPilot({ ...saved, upgrades: [9, -2, 1, 9] })?.upgrades, [3, 0, 1, 3, 0]),
    'a current guest fitting clamps all four levels independently');
  p.docked = null;
  const [x, y] = openSpace(yard);
  put(ship, x, y);
  put(stock, x + 500, y);
  ship.shield = stock.shield = ship.boost = stock.boost = 0;
  run(yard, 60, () => ({ thrust: 1 }));
  check(ship.shield > stock.shield && ship.boost > stock.boost && stock.boost > 0,
    'the upgraded shields and boost recover faster in flight');
  run(yard, 300, () => ({ thrust: 1 }));
  check(Math.hypot(ship.vx, ship.vy) > Math.hypot(stock.vx, stock.vy), 'at full throttle the upgraded hull pulls ahead');
  run(yard, 30, () => ({ steer: 1 }));
  check(ship.angVel > stock.angVel && stock.angVel > 0, 'the upgraded hull turns faster on the same helm input');
}

console.log('Gold and chrome:');
{
  const s1 = new World(models, stacks);
  talk(s1);
  const p = s1.host;
  p.credits = 100000;
  const stockModel = p.ship.inst.model, purse = p.credits;
  check(s1.paintHull(p, FIN_GOLD) === 'PAINTED GOLD' && p.ship.finish === FIN_GOLD && p.credits === purse - paintPrice(FIN_GOLD, p.ship.cls), 'the paint shop paints the hull GOLD, for its price');
  check(p.ship.inst.model !== stockModel && p.ship.inst.model.glint !== null && p.ship.inst.model.count === stockModel.count, 'a metal model of the same voxels, with a glint');
  s1.paintHull(p, FIN_CHROME);
  const chrome = p.ship.inst.model;
  s1.paintHull(p, FIN_GOLD);
  s1.paintHull(p, FIN_CHROME);
  check(p.ship.inst.model === chrome, 'each finish is built once and kept');
  check(!s1.portDo(p, 'paint', FIN_GOLD).ok, 'not sold to a pilot who is not docked');
  const d1 = JSON.parse(JSON.stringify(s1.saveState())) as SaveData;
  check(d1.paint === FIN_CHROME, 'the save holds the finish');
  const s2 = new World(models, stacks);
  s2.loadState(JSON.parse(JSON.stringify(d1)) as SaveData);
  check(s2.host.ship.finish === FIN_CHROME && s2.host.ship.inst.model === chrome, 'and a loaded game flies chrome again');
  s2.host.credits = 1e6;
  s2.buyShip(s2.host, s2.host.ship.race, C_FRIGATE);
  check(s2.host.ship.cls === C_FRIGATE && s2.host.ship.finish === FIN_CHROME, 'the paint goes onto a new hull');
  const old = JSON.parse(readFileSync('tools/mp/save-before-pilots.json', 'utf8')) as SaveData;
  s2.loadState(old);
  check(s2.host.ship.finish === FIN_STOCK, 'a save from before paint shops keeps stock paint');
  s1.paintHull(p, FIN_STOCK);
  check(p.ship.finish === FIN_STOCK && p.ship.inst.model === stockModel && !('paint' in s1.saveState()), 'STOCK PAINT takes it back (and stock is not written)');

  // Elites: about one in ELITE_ODDS of the big ones flies in metal, tougher, with it in her name; the small never do.
  const w = s1 as unknown as { spawnPirates(n: number, x: number, y: number, prey: Ship | null, classes?: number[]): Ship[]; spawnMerchant(anywhere: boolean): void };
  const tally = (list: Ship[], fin: number): number => list.filter((s) => s.finish === fin).length;
  const drop = (list: Ship[]): void => { s1.ships = s1.ships.filter((s) => !list.includes(s)); };
  const big: Ship[] = [], small: Ship[] = [];
  for (let i = 0; i < 400; i++) {
    const got = w.spawnPirates(6, 8000, 8000, null, [C_DESTROYER, C_DESTROYER, C_DESTROYER, C_FIGHTER, C_FIGHTER, C_FIGHTER]);
    big.push(...got.slice(0, 3)); small.push(...got.slice(3));
    drop(got);
  }
  const rate = tally(big, FIN_CHROME) / big.length;
  check(Math.abs(rate - ELITE_ODDS) < 0.015 && tally(big, FIN_GOLD) === 0, `pirate captains fly chrome at the intended rarity (${(rate * 100).toFixed(1)}% of ${big.length}, meant ${ELITE_ODDS * 100}%)`);
  check(tally(small, FIN_CHROME) + tally(small, FIN_GOLD) === 0, 'pirate fighters never do');
  const ace = big.find((s) => s.finish === FIN_CHROME)!, plain = big.find((s) => s.finish === FIN_STOCK)!;
  check(ace.label.startsWith('CHROME ') && ace.hullMax > plain.hullMax && ace.shieldMax >= plain.shieldMax, `a chrome captain is tougher, and says so: "${ace.label}"`);
  const merchants: Ship[] = [];
  for (let i = 0; i < 3000; i++) {
    const was = s1.ships.length;
    w.spawnMerchant(true);
    merchants.push(...s1.ships.slice(was));
  }
  drop(merchants);
  const freighters = merchants.filter((s) => s.cls === C_FREIGHTER), others = merchants.filter((s) => s.cls !== C_FREIGHTER);
  const fr = tally(freighters, FIN_GOLD) / freighters.length;
  check(Math.abs(fr - ELITE_ODDS) < 0.02 && tally(others, FIN_GOLD) + tally(merchants, FIN_CHROME) === 0, `merchants' freighters fly gold at the intended rarity (${(fr * 100).toFixed(1)}% of ${freighters.length}), smaller hulls never`);
}

// ---- docking points: one ship a point, holding for the next, NPCs putting in ------------------------
console.log('Docking points:');
{
  const w = new World(models, stacks);
  quiet(w);
  const h = hid(w);
  // Nobody else about: the test brings its own visitors.
  for (const s of w.ships) if (!s.pilot) s.alive = false;
  h.visitClock = 1e9;
  const st = w.stations.filter((s) => !s.planet && !s.hidden).sort((p, q) => w.dockPoints(q).filter((x) => !x.cap).length - w.dockPoints(p).filter((x) => !x.cap).length)[0];
  const pts = w.dockPoints(st);
  const pads = pts.map((p, i) => (p.cap ? -1 : i)).filter((i) => i >= 0), berths = pts.map((p, i) => (p.cap ? i : -1)).filter((i) => i >= 0);
  check(pads.length >= 2 && berths.length >= 1 && pts.every((p) => p.name && Number.isFinite(p.yaw) && Number.isFinite(p.app)),
    `${st.def.name} brings its docking points with its model: ${pads.length} pads, ${berths.length} berths, each facing and approach`);
  // Who holds what, every frame: never two on one point.
  let shared = 0;
  const claims = (): void => {
    const seen = new Set<number>();
    const mine = (pt: number) => { if (seen.has(pt)) shared++; seen.add(pt); };
    for (const q of w.pilots) if (q.dockSeq.st === st && (q.docked === st || q.dockSeq.phase !== 0)) mine(q.dockSeq.pt);
    for (const s of w.ships) if (s.alive && s.visit && s.visit.st === st) mine(s.visit.pt);
  };
  const a = w.host, b = w.addPilot({ name: 'BEE' }), c = w.addPilot({ name: 'CAY' });
  const r = st.dockRange - 30;
  put(a.ship, st.x + r, st.y, -Math.PI / 2);
  put(b.ship, st.x - r, st.y, Math.PI / 2);
  put(c.ship, st.x, st.y + r, Math.PI);
  w.beginDock(a, st);
  w.beginDock(b, st);
  check(a.dockSeq.phase === 1 && b.dockSeq.phase === 1 && a.dockSeq.pt !== b.dockSeq.pt && !pts[a.dockSeq.pt].cap && !pts[b.dockSeq.pt].cap,
    `two pilots asking at once get a pad each (${w.pointName(st, a.dockSeq.pt)}, ${w.pointName(st, b.dockSeq.pt)})`);
  check(said(a, `DOCKING WITH ${st.def.name} - PAD`), 'and are told which');
  // Merchants put in at the rest of the pads, but one stays free for each pilot who could dock here (CAY).
  const visitors: Ship[] = [];
  const bring = (i: number): boolean => {
    const s = h.placeShip(w.makeShip(R_HELIOS, C_FIGHTER, ROLE_MERCHANT), st.x + (i % 2 ? -1 : 1) * 300, st.y - r, 0);
    // (Staying till the test sends them on.)
    if (!h.startVisit(s, st)) return false;
    visitors.push(s); s.visitStay = 1e9;
    return true;
  };
  for (let i = 0; i < pads.length; i++) if (!bring(i)) break;
  const free = pads.filter((i) => !w.pointHolder(st, i));
  check(visitors.length === Math.max(0, pads.length - 3) && free.length === Math.min(1, pads.length - 2) && visitors.every((s) => s.visit && !pts[s.visit.pt].cap),
    `${visitors.length} merchant(s) put in at the other pads, one pad left free for the third pilot`);
  // Where the pilot is not counted (a bad name here), the pads fill; then she asks, and is told to hold.
  const race = st.def.race, standing = c.standing[race];
  c.standing[race] = -100;
  while (bring(visitors.length));
  c.standing[race] = standing;
  check(pads.every((i) => w.pointHolder(st, i)), 'every pad taken');
  w.beginDock(c, st);
  check(c.dockSeq.phase === 0 && c.dockHold === st && said(c, 'BERTHS FULL - HOLDING'), 'a third pilot finds every pad taken: BERTHS FULL - HOLDING');
  // The flight in: smooth, and down along the approach, not dropped onto the top.
  const pa = a.dockSeq.pt;
  let jump = 0, turn = 0, lastX = a.ship.x, lastY = a.ship.y, lastH = a.ship.heading, downAt = -1;
  for (let i = 0; i < 1500 && !(a.docked && b.docked); i++) {
    run(w, 1, () => null, claims);
    jump = Math.max(jump, Math.hypot(a.ship.x - lastX, a.ship.y - lastY));
    turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(a.ship.heading - lastH), Math.cos(a.ship.heading - lastH))));
    lastX = a.ship.x; lastY = a.ship.y; lastH = a.ship.heading;
    if (downAt < 0 && a.ship.z < -3) downAt = i;
    if (downAt === i) {
      // Where she starts down, she is still well out along the line from her pad.
      const rest = { x: 0, y: 0, z: 0 };
      stacks.localToWorld(st.inst, pts[pa].at[0], pts[pa].at[1], pts[pa].at[2], rest);
      check(Math.hypot(a.ship.x - rest.x, a.ship.y - rest.y) > a.ship.half + 30, 'she starts down well out along the approach, not over the pad');
    }
  }
  check(a.docked === st && b.docked === st && a.ship.z < -3 && b.ship.z < -3, 'both settle onto their pads, down on the deck');
  check(jump < 12 && turn < 0.2, `the flight in is smooth (at most ${jump.toFixed(1)} a frame, ${turn.toFixed(2)} rad of turn)`);
  check(Math.hypot(a.ship.x - b.ship.x, a.ship.y - b.ship.y) > (a.ship.half + b.ship.half) * 0.6, 'on pads apart from each other');
  // The station turns with them on it.
  const ax0 = a.ship.x, ay0 = a.ship.y;
  run(w, 120, () => null, claims);
  check(a.docked === st && Math.hypot(a.ship.x - ax0, a.ship.y - ay0) > 0.5, 'the station turns with them on it');
  // A capital ship gets a berth.
  const d = w.addPilot({ name: 'DEE', race: R_VEX, cls: C_CRUISER });
  put(d.ship, st.x, st.y - r - 200, 0);
  w.beginDock(d, st);
  check(d.dockSeq.phase === 1 && pts[d.dockSeq.pt]?.cap === true, `a wide cruiser gets a berth (${w.pointName(st, d.dockSeq.pt)})`);
  // The holder gets in within seconds of the visitors reaching port: the one longest there leaves at once.
  let inPort = -1, gotIn = -1;
  for (let i = 0; i < 1500 && gotIn < 0; i++) {
    run(w, 1, () => null, claims);
    if (inPort < 0 && visitors.some((s) => s.visit?.phase === 4)) inPort = i;
    if (c.dockSeq.phase !== 0) gotIn = i;
  }
  check(gotIn >= 0 && inPort >= 0 && c.dockHold === null && gotIn - inPort < 400, `the pilot holding is cleared to dock ${((gotIn - inPort) / 60).toFixed(1)} s after the visitors reach port`);
  // Visitors stay a while, then lift off and go about their business.
  for (const s of visitors) s.visitStay = 2;
  for (let i = 0; i < 1500 && visitors.some((s) => s.visit); i++) run(w, 1, () => null, claims);
  check(visitors.every((s) => s.alive && !s.visit && s.z === 0), 'the merchants stay a while, lift off and fly on');
  check(visitors.every((s) => s.dest !== st), 'each bound for another port');
  for (let i = 0; i < 1500 && !(c.docked && d.docked); i++) run(w, 1, () => null, claims);
  check(c.docked === st && d.docked === st, 'the held pilot and the wide cruiser dock too');
  const berthPt = d.dockSeq.pt;
  const pose = {} as DockPose, sample = { x: 0, y: 0, z: 0, h: 0 };
  dockPose(stacks, st.inst, pts[berthPt], d.ship, pose, st.parts);
  check(d.ship.beam > d.ship.length * 0.6 && Math.hypot(d.ship.x - pose.x, d.ship.y - pose.y) < 0.1 && Math.abs(d.ship.z - pose.z) < 0.1,
    'the wide cruiser rests at her hull-specific berth pose');
  w.undock(d);
  let glideFrames = 0, matched = true;
  for (let i = 0; i < 600 && d.dockSeq.phase !== 0; i++) {
    run(w, 1, () => null, claims);
    const seq = d.dockSeq;
    if (seq.phase !== -1) continue;
    glideFrames++;
    dockPose(stacks, st.inst, pts[berthPt], d.ship, pose, st.parts);
    berthGlide(pose, seq.t / seq.dur, true, sample);
    matched &&= Math.hypot(d.ship.x - sample.x, d.ship.y - sample.y, d.ship.z - sample.z) < 0.1;
  }
  check(glideFrames > 30 && matched && d.dockSeq.phase === 0 && d.ship.z === 0,
    'the cruiser follows the outward glide to the gate and returns to flight');

  check(shared === 0, 'and no point ever had two ships on it');
  // Patrols put in at military outposts, raiders at the den, now and then (the host's clock, its own dice).
  const role = (t: number) => (t === ST_DEN ? ROLE_PIRATE : t === ST_MILITARY || t === ST_SENSOR ? ROLE_PATROL : -1);
  const port = w.stations.find((s) => !s.planet && !s.hidden && role(s.def.type) >= 0 && s !== st);
  if (port) {
    const s = h.placeShip(w.makeShip(R_HELIOS, C_FIGHTER, role(port.def.type)), port.x + port.dockRange + 300, port.y, 0);
    s.home = port;
    // (The only one about: the world's own patrols would be in the draw too.)
    for (const o of w.ships) if (!o.pilot && o !== s) o.alive = false;
    h.visitClock = 0;
    run(w, 1);
    check(s.visit !== null && s.visit.st === port, `a ${s.role === ROLE_PIRATE ? 'raider' : 'patrol'} puts in at ${port.def.name} when the clock comes round`);
    check(h.visitClock > 5, 'and the next is a while off');
  } else console.log('  --  no military outpost or den in this sector to visit');
}

// ---- busy docks: ports start with ships in them and keep a point free for each pilot -----------------
console.log('Busy docks:');
{
  for (const k of [0, 1, 3]) {
    const w = new World(models, stacks);
    quiet(w);
    if (k) w.loadSector(k, true);
    const ports = w.stations.filter((s) => !s.planet && !s.hidden && w.dockPoints(s).length);
    const inPort = (st: World['stations'][number]) => w.ships.filter((s) => s.alive && s.visit?.st === st && s.visit.phase === 4);
    check(ports.length > 0 && ports.every((st) => inPort(st).every((s) => s.z !== 0 && s.vx === 0 && s.visit!.pt >= 0)),
      `${SECTORS[k].name}: ${ports.length} port(s) have ships already docked when the sector loads (${ports.map((st) => inPort(st).length).join(', ')})`);
    // Over four minutes: a point is never shared, and a pilot always has a free point of her own kind.
    let shared = 0, tight = 0, most = 0;
    for (let t = 0; t < 240 * 60; t++) {
      w.update(1 / 60);
      if (t % 30) continue;
      for (const st of w.stations) {
        const seen = new Set<number>();
        for (const s of w.ships) if (s.alive && s.visit?.st === st) { if (seen.has(s.visit.pt)) shared++; seen.add(s.visit.pt); }
        const pts = w.dockPoints(st);
        if (!st.planet && pts.length && st.lawful && w.pilots.every((q) => q.dockSeq.st !== st)) {
          const cap = w.host.ship.length >= 100;
          if (!pts.some((q, i) => q.cap === cap && !w.pointHolder(st, i))) tight++;
        }
        most = Math.max(most, inPort(st).length);
      }
    }
    check(shared === 0 && tight === 0 && most > 0, `${SECTORS[k].name}: over four minutes no point is shared (${shared}) and a free one is always left for the pilot (${tight} times short; most in port ${most})`);
  }
  // A visitor who is shot at lifts off.
  const w = new World(models, stacks);
  quiet(w);
  const st = w.stations.find((s) => !s.planet && !s.hidden && s.taken.some((t) => t))!;
  const g = w.ships.find((s) => s.alive && s.visit?.st === st && s.visit.phase === 4)!;
  g.provoked = 5;
  run(w, 3);
  check(g.visit === null || g.visit.phase < 0, 'a visitor in port who is shot at lifts off');
}

if (failures) { console.error(`${failures} check(s) failed.`); process.exit(1); }
console.log('OK: several pilots share a world, and single player has not moved.');
