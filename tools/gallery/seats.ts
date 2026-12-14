/**
 * Gallery: the first-person seats over a real scene (docs/views-3d.md). A fighter's cockpit, a cruiser's
 * bridge and a gunner's turret, drawn the way the game draws them: the world through the shared camera,
 * the ship the eye is aboard from inside, the interior over it. Each seat is shown at rest and with the
 * head leaning (a turn, the aim off to one side), which is where depth shows; the turret is shown
 * panning, firing, and from a frigate. The other three views are rendered too and compared, pixel for
 * pixel, before and after a first-person frame; and every seat is timed at desktop and phone sizes.
 * Part of `npm run gallery:cockpits` (it writes gallery/cockpits/seat_*.png). With SHEET=1 it also writes
 * gallery/cockpits/sheet_*.png: every race's bridge, cockpit and turrets, small, nine to a sheet.
 */
import { readFileSync } from 'node:fs';
import { savePng, type Shot } from './common';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { Backdrop } from '../../src/render/backdrop';
import type { PlanetRenderer } from '../../src/render/planets';
import { SunFx } from '../../src/render/sun';
import { StackRenderer, makeInstance } from '../../src/render/stack';
import { drawBeam, projectPoint } from '../../src/render/particles';
import { addVoxelFile, voxelModelTinted } from '../../src/game/shipModels';
import { B_PORT, Ship, mountReload, type Bolt, type Pilot } from '../../src/game/world';
import { CameraRig, VIEW_FIRST, VIEW_ISO, VIEW_THIRD, VIEW_TOP } from '../../src/game/cameraRig';
import { RACES } from '../../src/game/races';
import { SECTORS } from '../../src/world/sector';
import { outlinePass } from '../../src/render/post';
import { drawCockpit, drawTurretSight, turretSightStatus, type CockpitView } from '../../src/ui/cockpit';
import { SeatView, type SeatAim } from '../../src/game/seat';
import { hex } from '../../src/render/color';
import type { Vec } from '../../src/render/mesh';
import { drawGlassRipple, ShieldFx } from '../../src/render/shieldFx';
import { Cockpit3d } from '../../src/game/cockpit3d';
import { cockpitDesign } from '../../src/game/cockpits';
import { sheetPose } from './dash';

const need = ['helios_fighter', 'helios_shuttle', 'helios_transport', 'helios_cruiser', 'helios_frigate', 'helios_dreadnought', 'vex_cruiser', 'ossar_fighter', 'ossar_freighter', 'ossar_cruiser', 'vex_fighter', 'station_trading'];
for (const m of need) addVoxelFile(readFileSync(`public/models/${m}.json`, 'utf8'));

const fb = new FrameBuffer();
const cam = new Camera();
const stacks = new StackRenderer(fb, cam);
const cockpit = new Cockpit3d(fb, cam);
const shields = new ShieldFx(stacks);
const def = SECTORS[0];
const sky = new Backdrop(def.sky.seed, def.sun, def.sky.hues);
const sun = new SunFx(0, sky);
const poseSuns = new Map<Vec, SunFx>();
let viewSun = sun;
stacks.setSun(def.sun.travel[0], def.sun.travel[1], def.sun.travel[2]);
stacks.light = def.sun.light;

export const mk = (race: number, cls: number, m: string, id: number) => new Ship(race, cls, 1, voxelModelTinted(m, RACES[race].color)!, id);
/** Put a ship in the scene and seat her turrets on her, as the world's own step does. */
export function place(s: Ship, x: number, y: number, yaw: number, roll = 0, pitch = 0): Ship {
  Object.assign(s.inst, { x, y, z: 0, yaw, roll, pitch });
  Object.assign(s, { x, y, z: 0, heading: yaw });
  const t = { x: 0, y: 0, z: 0 };
  for (const m of [...s.mounts, ...s.autos]) {
    if (!m.inst) continue;
    stacks.localToWorld(s.inst, m.lx, m.ly, m.lz, t);
    // (As World.poseTurrets: the hull's attitude, the mount's own traverse about her up.)
    Object.assign(m.inst, { x: t.x, y: t.y, z: t.z, yaw, roll, pitch, localYaw: m.yaw });
  }
  return s;
}
export const others = [
  place(mk(3, 0, 'ossar_fighter', 2), 22, 95, 2.4), place(mk(2, 0, 'vex_fighter', 3), -60, 170, 1.2),
  place(mk(3, 3, 'ossar_freighter', 4), 90, 260, -0.9), place(mk(3, 6, 'ossar_cruiser', 5), -230, 560, 1.3),
];
const station = makeInstance(voxelModelTinted('station_trading', RACES[3].color)!, 9);
station.scale = 4.5; station.x = 420; station.y = 1250; station.z = -60;

export interface Scene {
  name: string; what: string;
  ship: Ship; me: Pilot; mode: number;
  /** The aim, as a bearing off the view (radians) and where the cursor is on screen; and the ship's turn. */
  aimOff?: number; u?: number; v?: number; turn?: number;
  /** Matched reference with today's painter and the same view of the exterior. */
  painted?: boolean;
  /** Sun ray travel and an optional fresh shield hit from starboard. */
  sun?: Vec;
  shieldHit?: boolean;
  planets?: PlanetRenderer;
  /** Frames to run before the picture (the head and the pan settle), and whether the guns fire on the last. */
  frames?: number; fire?: boolean;
  /** Draw the old way: no seat, the painted interior alone (for the before picture and the comparison). */
  old?: boolean;
  cloak?: boolean;
  /** The hull's attitude for the picture (a bank, or a barrel roll part way): radians, as StackInstance. */
  roll?: number; pitch?: number;
  /** Let the camera arrive in the seat first (the pose waits), then call `settled` and play the scripted frames (tools/gallery/dash.ts). */
  settle?: boolean;
  settled?: () => void;
  /** The boost's push on the field of view (radians), as main.ts adds it. */
  fovKick?: number;
}

export const helm = { crewOf: null, battery: 0 } as unknown as Pilot;
export function gunner(ship: Ship): Pilot {
  if (!ship.crew.length) ship.crew = [{ crewOf: ship, battery: B_PORT } as unknown as Pilot];
  return ship.crew[0];
}

const bolts: Bolt[] = [];
/**
 * The live dash's data for a picture (tools/gallery/dash.ts): called on every frame's view before it is drawn, so a
 * scene can play out (a lock building, a hit landing). Null: the old fixed readings.
 */
export type Pose = (v: CockpitView, ship: Ship, frame: number) => void;
let pose: Pose | null = null, poseFrame = 0;
export function setPose(p: Pose | null): void { pose = p; poseFrame = 0; }
type WarpOverlay = (fb: FrameBuffer, view: {
  hx: number; hy: number; ax: number; ay: number; cx: number; cy: number; foreground: ReadonlySet<number>;
}) => void;
function render(sc: Scene, W: number, H: number, seat: SeatView, rig: CameraRig, step: boolean, overlay?: WarpOverlay): void {
  const { ship, me } = sc;
  const first = sc.mode === VIEW_FIRST && !sc.old;
  const aim: SeatAim = { x: 0, y: 0, valid: false, u: sc.u ?? 0, v: sc.v ?? 0 };
  if (first) {
    if (sc.aimOff !== undefined) {
      const a = seat.eye.yaw + sc.aimOff;
      aim.x = seat.eye.x + Math.sin(a) * 900; aim.y = seat.eye.y + Math.cos(a) * 900; aim.valid = true;
    }
    ship.angVel = (sc.turn ?? 0) * ship.def.turn;
    if (step) seat.update(1 / 60, ship, me, aim, stacks, bolts, NaN,
      sc.painted ? undefined : cockpitDesign(ship.race, ship.cls)?.headReach);
    rig.seat = seat.eye;
    // (The gunner's turret follows the aim at once here: the world's own step slews it at the gun's traverse.)
    if (seat.mount && aim.valid && step) {
      const m = seat.mount;
      m.yaw = Math.atan2(aim.x - m.inst!.x, aim.y - m.inst!.y) - ship.heading;
      m.inst!.localYaw = m.yaw;
    }
  } else rig.seat = null;
  cam.set(rig.update(1 / 60, ship, H));
  if (sc.fovKick) cam.widen(sc.fovKick, H, sc.mode === VIEW_FIRST);
  cam.update(W, H);
  fb.beginFrame();
  sky.begin(cam);
  for (const s of others) { if (stacks.visible(s.inst)) stacks.draw(s.inst); for (const m of s.mounts) if (m.inst && stacks.visible(m.inst)) stacks.draw(m.inst); }
  if (stacks.visible(station)) stacks.draw(station);
  if (first) {
    ship.spT = sc.cloak ? 1 : 0;
    stacks.ghostPhase = sc.cloak ? 2 : 0;
    // (The scripted dash's clock, tools/gallery/dash.ts: a fresh shield hit this frame lights the bow too.)
    const poseTime = 12.3 + (pose ? poseFrame / 60 : 0);
    if (sc.shieldHit) { shields.shells.clear(); shields.hit(ship, ship.x + 20, ship.y + 2, ship.z + 3, poseTime - .037, .62, false); }
    const fineBow = !sc.painted && seat.kind === 'helm' ? cockpitDesign(ship.race, ship.cls) : undefined;
    seat.drawOwn(stacks, ship, fineBow?.bowCut ?? null);
    if (fineBow) cockpit.drawBow(fineBow, seat, ship, stacks, shields, poseTime);
    ship.spT = 0;
  } else if (sc.mode !== VIEW_FIRST) { stacks.draw(ship.inst); for (const m of ship.mounts) if (m.inst) stacks.draw(m.inst); }
  outlinePass(fb, cam);
  for (const b of bolts) drawBeam(fb, cam, b.x, b.y, b.z, b.x - b.vx * b.len, b.y - b.vy * b.len, b.z - b.vz * b.len, b.core, b.glow, b.thick);
  if (first) seat.drawShots(fb, cam, ship, stacks);
  sky.drawSky(fb, cam);
  sky.drawStars(fb, cam, 1.5);
  sc.planets?.draw(fb, cam);
  viewSun.drawBody(fb, cam, 1.5);
  viewSun.drawGlare(fb, cam, 1.5);
  if (overlay) {
    // Match flight's old projected origins and its new first-person vanishing point.
    const v = { sx: 0, sy: 0, zc: 0, scale: 0 };
    const hull = projectPoint(cam, ship.x, ship.y, ship.z, v);
    const hx = hull ? v.sx : W / 2, hy = hull ? v.sy : H / 2;
    const ahead = projectPoint(cam, ship.x + Math.sin(ship.heading) * 30000, ship.y + Math.cos(ship.heading) * 30000, ship.z, v);
    const foreground = new Set([ship.inst.id]);
    for (const mount of ship.mounts) if (mount.inst) foreground.add(mount.inst.id);
    overlay(fb, { hx, hy, ax: ahead ? v.sx : hx, ay: ahead ? v.sy : hy, cx: cam.cx, cy: cam.cy, foreground });
  }
  if (sc.mode !== VIEW_FIRST) return;
  if (first && seat.kind === 'turret') {
    const m = seat.mount;
    if (m) m.cd = sc.fire ? 0.55 * mountReload(m) : 0;
    drawTurretSight(fb, hex(RACES[ship.race].color), sc.u ?? 0, 0, seat.recoil, turretSightStatus(m, 12.8));
    return;
  }
  const c = ship.def;
  const view: CockpitView = {
    race: ship.race, cls: ship.cls, speed: 60, top: 100, hull: c.hull * 0.82, hullMax: c.hull, shield: c.shield * 0.6, shieldMax: c.shield, boost: 0.7, time: 12.3,
    target: { label: 'ROGUE CLUTCH FRIGATE', dist: 840, hull: 0.6, shield: 0.3 }, blips: [], range: 3000, map: null,
    turn: sc.turn ?? 0, thrust: 0, roll: 0,
  };
  if (first) view.head = { x: seat.hx / seat.reach, y: seat.hy / seat.reach, z: seat.hz / seat.reach, fov: seat.eye.fov, sun: stacks.lx * cam.rx + stacks.ly * cam.ry + stacks.lz * cam.rz, bow: false };
  if (pose) pose(view, ship, poseFrame++);
  const now = view.time;
  if (first && sc.shieldHit) {
    shields.shells.clear();
    shields.hit(ship, ship.x + 20, ship.y + 2, ship.z + 3, now - .037, .62, false);
    drawGlassRipple(fb, cam, stacks, shields, ship, now);
  }
  const design = first && !sc.painted ? cockpitDesign(ship.race, ship.cls) : undefined;
  if (design) cockpit.draw(design, view, seat, ship, stacks, shields, now);
  else drawCockpit(fb, view, 1);
}

/**
 * Time the same full frame path without PNG encoding, after the camera has settled. `turning`: her hull swings a
 * little every frame (the world, the sun on the cockpit and its light all move), else she holds still.
 */
export function timeSeat(sc: Scene, w: number, h: number, turning = false): number {
  const { seat, rig } = run(sc, w, h);
  const s = sc.ship, heading = s.heading, x = s.x, y = s.y;
  const start = performance.now();
  for (let i = 0; i < 60; i++) {
    if (turning) place(s, x, y, heading + (i + 1) * 0.012, sc.roll ?? 0, sc.pitch ?? 0);
    render(sc, w, h, seat, rig, true);
  }
  const ms = (performance.now() - start) / 60;
  if (turning) place(s, x, y, heading, sc.roll ?? 0, sc.pitch ?? 0);
  return ms;
}

/** Run a scene to its last frame. */
export function run(sc: Scene, W: number, H: number, overlay?: WarpOverlay): { seat: SeatView; rig: CameraRig } {
  fb.resize(W, H);
  stacks.setSun(...(sc.sun ?? def.sun.travel));
  viewSun = sun;
  if (sc.sun) {
    let light = poseSuns.get(sc.sun);
    if (!light) poseSuns.set(sc.sun, light = new SunFx(0, sky, sc.sun));
    viewSun = light;
  }
  shields.shells.clear();
  const seat = new SeatView(), rig = new CameraRig(sc.ship);
  rig.setMode(sc.mode);
  bolts.length = 0;
  place(sc.ship, sc.ship.x, sc.ship.y, sc.ship.heading, sc.roll ?? 0, sc.pitch ?? 0);
  const n = sc.frames ?? 90;
  if (sc.settle) {
    // (The glide into the seat first, with the old fixed readings; the scripted frames are then the last ones.)
    const held = pose;
    pose = null;
    for (let i = 0; i < 400 && (i < 3 || rig.blending); i++) render(sc, W, H, seat, rig, true);
    pose = held; poseFrame = 0;
    sc.settled?.();
  }
  for (let i = 0; i < n; i++) {
    if (sc.fire && i === n - 2 && seat.mount?.inst) {
      // Two shots just out of the muzzle, as World.fireMount starts them.
      const m = seat.mount, ts = m.inst!.scale, a = sc.ship.heading + m.yaw;
      for (const d of [0.012, 0.05])
        bolts.push({ x: m.inst!.x + Math.sin(a) * (5 * ts + 700 * d), y: m.inst!.y + Math.cos(a) * (5 * ts + 700 * d), z: m.inst!.z * (1 - 0.8 * d), vx: Math.sin(a) * 700, vy: Math.cos(a) * 700, vz: -m.inst!.z * 0.8,
          life: 1, dmg: 1, pen: 0, thick: true, len: 0.02, owner: sc.ship, core: hex(0xfff0c0), glow: hex(0xff9a3a), missile: null, target: null, k: 3 } as unknown as Bolt);
    }
    // (The camera has to arrive: the rig glides between views.)
    render(sc, W, H, seat, rig, true);
  }
  for (let i = 0; i < 200 && rig.blending; i++) render(sc, W, H, seat, rig, false);
  render(sc, W, H, seat, rig, false, overlay);
  return { seat, rig };
}

export function warpSeat(kind: 'cockpit' | 'bridge' | 'turret', overlay: WarpOverlay): FrameBuffer {
  const ship = kind === 'cockpit' ? mk(0, 0, 'helios_fighter', 1) : mk(0, 6, 'helios_cruiser', 1);
  place(ship, 0, 0, 0);
  const me = kind === 'turret' ? gunner(ship) : helm;
  run({ name: '', what: '', ship, me, mode: VIEW_FIRST }, 480, 270, overlay);
  return fb;
}

export { fb as seatFb, cam as seatCam, cockpit as seatCockpit, stacks as seatStacks };

/** Whether a scene's seat is a gunner's turret (no dash there to pose). */
const seatKind = (sc: Scene): string => (SeatView.mountOf(sc.ship, sc.me) ? 'turret' : 'helm');

export function seatShots(shots: Shot[]): void {
  const W = 480, H = 270;
  const fighter = place(mk(0, 0, 'helios_fighter', 1), 0, 0, 0), cruiser = place(mk(0, 6, 'helios_cruiser', 1), 0, 0, 0);
  const frigate = place(mk(0, 4, 'helios_frigate', 1), 0, 0, 0), dread = place(mk(0, 9, 'helios_dreadnought', 1), 0, 0, 0);
  const vex = place(mk(2, 6, 'vex_cruiser', 1), 0, 0, 0);
  const scenes: Scene[] = [
    { name: 'seat_before_cockpit', what: 'BEFORE: the fighter cockpit as it was, a flat painted frame and no ship under it', ship: fighter, me: helm, mode: VIEW_FIRST, old: true },
    { name: 'seat_before_bridge', what: 'BEFORE: the cruiser bridge as it was', ship: cruiser, me: helm, mode: VIEW_FIRST, old: true },
    { name: 'seat_cockpit', what: 'a fighter cockpit at rest: the real nose under the glass', ship: fighter, me: helm, mode: VIEW_FIRST },
    { name: 'seat_cockpit_lean', what: 'the same cockpit in a hard right turn with the aim to the right: the struts have slid against the stars and show their sides', ship: fighter, me: helm, mode: VIEW_FIRST, turn: 1, u: 0.8 },
    { name: 'seat_cockpit_lean_left', what: 'the same cockpit in a hard left turn', ship: fighter, me: helm, mode: VIEW_FIRST, turn: -1, u: -0.8 },
    { name: 'seat_bridge', what: 'a cruiser bridge at rest: her own foredeck and forward turret under the window', ship: cruiser, me: helm, mode: VIEW_FIRST },
    { name: 'seat_bridge_lean', what: 'the same bridge with the head leaning right: the window posts slide against the stars', ship: cruiser, me: helm, mode: VIEW_FIRST, turn: 1, u: 0.8 },
    { name: 'seat_bridge_dreadnought', what: 'a dreadnought bridge at rest', ship: dread, me: helm, mode: VIEW_FIRST },
    { name: 'seat_frigate_cockpit', what: 'a frigate cockpit with the head leaning left: her own bow under the glass', ship: frigate, me: helm, mode: VIEW_FIRST, turn: -1, u: -0.6 },
    { name: 'seat_turret', what: 'the gunner of a cruiser port battery, at rest along the arc: turret house, barrel and foresight below, the hull and the rest of the battery around, the azimuth ring overhead', ship: cruiser, me: gunner(cruiser), mode: VIEW_FIRST },
    { name: 'seat_turret_aim', what: 'the same gunner with the aim 25 degrees to the right: the barrel has swung onto the aim ahead of the view, which is panning after it', ship: cruiser, me: gunner(cruiser), mode: VIEW_FIRST, aimOff: 0.44, u: 0.6, frames: 8 },
    { name: 'seat_turret_fire', what: 'the same gunner firing forward of the beam: the shots leaving the barrel, which is back in recoil', ship: cruiser, me: gunner(cruiser), mode: VIEW_FIRST, aimOff: -0.02, frames: 120, fire: true },
    { name: 'seat_turret_frigate', what: 'the gunner of a frigate port battery (twin lasers)', ship: frigate, me: gunner(frigate), mode: VIEW_FIRST },
    { name: 'seat_turret_vex', what: 'the gunner of a Vex cruiser port battery', ship: vex, me: gunner(vex), mode: VIEW_FIRST },
    { name: 'seat_turret_dreadnought', what: 'the gunner of a dreadnought port battery (plasma)', ship: dread, me: gunner(dread), mode: VIEW_FIRST },
    { name: 'seat_shuttle_lean', what: 'the shuttle nose from the helm in a left turn', ship: place(mk(0, 1, 'helios_shuttle', 1), 0, 0, 0), me: helm, mode: VIEW_FIRST, turn: -1 },
    { name: 'seat_transport_lean', what: 'the transport nose from the helm in a right turn', ship: place(mk(0, 2, 'helios_transport', 1), 0, 0, 0), me: helm, mode: VIEW_FIRST, turn: 1 },
    { name: 'seat_bridge_cloak', what: 'Solar Veil seen from the bridge', ship: cruiser, me: helm, mode: VIEW_FIRST, cloak: true },
    { name: 'seat_turret_cloak', what: 'Solar Veil seen from a gunnerâ€™s seat', ship: cruiser, me: gunner(cruiser), mode: VIEW_FIRST, cloak: true },
  ];
  if (process.env.SHEET) {
    // Every race's seat in one hull, nine to a sheet, at the desktop framebuffer's size. SHEET=fighter,bridge picks sheets.
    const w = W, h = H, pick = process.env.SHEET.split(',');
    const seats = [
      ['bridge', 6, 'cruiser', false], ['frigate', 4, 'frigate', false], ['turret', 6, 'cruiser', true],
      ['turretf', 4, 'frigate', true], ['bridged', 9, 'dreadnought', false], ['freighter', 3, 'freighter', false],
      ['fighter', 0, 'fighter', false], ['shuttle', 1, 'shuttle', false], ['transport', 2, 'transport', false],
      ['destroyer', 5, 'destroyer', false], ['battlecruiser', 7, 'battlecruiser', false], ['carrier', 8, 'carrier', false],
    ] as const;
    // (SHEET_POSE=calm|fight|hurt|warp poses the live dash for every seat, tools/gallery/dash.ts; none, the old readings.)
    const posed = process.env.SHEET_POSE;
    for (const [label, cls, key, crew] of seats) {
      if (pick[0] !== '1' && !pick.includes(label)) continue;
      const sheet = new Uint32Array(w * 3 * h * 3);
      RACES.forEach((r, race) => {
        addVoxelFile(readFileSync(`public/models/${r.key}_${key}.json`, 'utf8'));
        const ship = place(mk(race, cls, `${r.key}_${key}`, 1), 0, 0, 0);
        if (posed && posed !== 'none') sheetPose(posed, ship);
        run({ name: '', what: '', ship, me: crew ? gunner(ship) : helm, mode: VIEW_FIRST, turn: 0.6, u: 0.4, aimOff: crew ? 0.2 : undefined, frames: 30 }, w, h);
        setPose(null);
        for (let y = 0; y < h; y++) sheet.set(fb.color.subarray(y * w, y * w + w), ((Math.floor(race / 3) * h + y) * 3 + (race % 3)) * w);
      });
      savePng('cockpits', `sheet_${label}${posed && posed !== 'fight' && posed !== 'none' ? `_${posed}` : ''}`, sheet, w * 3, h * 3, 1);
    }
  }
  // Fixed to the hull: the bow, turrets and frame hold still while space turns round them.
  const freighter = place(mk(3, 3, 'ossar_freighter', 1), 0, 0, 0);
  for (const [tag, ship] of [['cockpit', fighter], ['freighter', freighter], ['dreadnought', dread], ['turret', cruiser]] as const)
    for (const [pose, roll, pitch] of [['rest', 0, 0], ['bank', 0.85, 0], ['roll25', Math.PI / 2, 0], ['roll50', Math.PI, 0], ['roll75', Math.PI * 1.5, 0], ['flip', 0.45, -1.0]] as const)
      scenes.push({ name: `seat_hull_${tag}_${pose}`, what: `the ${tag === 'turret' ? 'cruiser gunner' : `${tag} helm`}, the hull ${pose === 'rest' ? 'level' : pose === 'bank' ? 'banked 0.85 rad' : pose === 'flip' ? 'half way through a flip' : `${pose.slice(4)}% through a barrel roll`}: bow and frame where they were, space turned`, ship, me: tag === 'turret' ? gunner(cruiser) : helm, mode: VIEW_FIRST, roll, pitch });
  if (process.env.SHEETS_ONLY) return;
  const only = process.env.SEATS ? new RegExp(process.env.SEATS) : null;
  for (const sc of scenes) {
    if (only && !only.test(sc.name)) continue;
    run(sc, W, H);
    savePng('cockpits', sc.name, fb.color, W, H);
    shots.push({ name: sc.name, what: `First person over a real scene: ${sc.what}.`, tags: { seat: sc.name } });
  }
  if (only) return;

  // The other three views must not change: with the seat's code in place and never asked for, each is
  // drawn twice from scratch and the frames compared; and the near-field knobs are back at rest.
  for (const [mode, label] of [[VIEW_TOP, 'top-down'], [VIEW_ISO, 'isometric'], [VIEW_THIRD, 'third-person']] as const) {
    run({ name: '', what: '', ship: cruiser, me: helm, mode }, W, H);
    const a = fb.color.slice();
    run({ name: '', what: '', ship: cruiser, me: gunner(cruiser), mode: VIEW_FIRST }, W, H);
    run({ name: '', what: '', ship: cruiser, me: helm, mode }, W, H);
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== fb.color[i]) diff++;
    console.log(`${label}: ${diff} pixels differ after a first-person frame was drawn in between (near ${stacks.near}, cap ${stacks.splatMax}, inside ${stacks.inside})`);
  }

  // Frame time: the old first person against each seat, at a desktop's framebuffer and a phone's.
  const timed: [string, Scene][] = [
    ['cockpit, old', scenes[0]], ['cockpit, 3D', scenes[3]], ['bridge, old', scenes[1]], ['bridge, 3D', scenes[6]],
    ['turret (cruiser)', scenes[10]], ['turret (dreadnought)', scenes[14]], ['bridge (dreadnought)', scenes[7]],
    // (Rolled with the hull: the same scenes, the view banked or a quarter through a barrel roll.)
    ['cockpit, banked', scenes.find((s) => s.name === 'seat_hull_cockpit_bank')!],
    ['bridge (dreadnought), rolled', scenes.find((s) => s.name === 'seat_hull_dreadnought_roll25')!],
  ];
  // (A 1080p desktop's framebuffer, and a phone's held sideways: 844 x 390 at 3x, by core/controls.fitScale.
  // The best of five runs of sixty frames: other work on the machine only ever adds.)
  for (const [w, h] of [[480, 270], [507, 234]]) {
    const out: string[] = [];
    for (const [label, sc] of timed) {
      // (TIME_POSE=fight: the live dash in a fight while it is timed, tools/gallery/dash.ts; else the old fixed readings.)
      if (process.env.TIME_POSE && !sc.old && seatKind(sc) !== 'turret') sheetPose(process.env.TIME_POSE, sc.ship);
      const { seat, rig } = run(sc, w, h);
      for (let i = 0; i < 20; i++) render(sc, w, h, seat, rig, true);
      let best = Infinity;
      for (let k = 0; k < 5; k++) {
        const t0 = performance.now(), N = 60;
        for (let i = 0; i < N; i++) render(sc, w, h, seat, rig, true);
        best = Math.min(best, (performance.now() - t0) / N);
      }
      out.push(`${label} ${best.toFixed(2)}`);
      setPose(null);
    }
    console.log(`${w}x${h} ms/frame: ${out.join(' | ')}`);
  }
  // The one-off cost of taking a seat: the hull round it is rebuilt finer the first time.
  for (const [label, sc] of [['cruiser bridge', scenes[5]], ['cruiser turret', scenes[9]], ['dreadnought turret', scenes[14]], ['frigate cockpit', scenes[8]]] as const) {
    fb.resize(W, H);
    const seat = new SeatView(), rig = new CameraRig(sc.ship);
    rig.setMode(VIEW_FIRST);
    const t0 = performance.now();
    render(sc, W, H, seat, rig, true);
    console.log(`first frame in a new seat (${label}): ${(performance.now() - t0).toFixed(0)} ms`);
  }
}
