/**
 * The first-person seat (docs/views-3d.md): where the eye is, which way it looks, how the head moves,
 * and the near things only that seat sees (the ship it is aboard, rebuilt finer round the eye, and a
 * gunner's own turret).
 *
 * Two seats. The helm's is the pilot's station on the hull's real top surface, looking down the nose.
 * A gunner's is on the axis of their battery's first turret, above its breech: the view pans toward
 * where they aim and stops at the mount's arc, while the barrels follow the aim at the gun's own
 * traverse, in view. It is all read from what a mirror already has (the ship, her mounts, the local
 * pilot's aim), so a guest sees exactly what a host does and nothing new crosses the wire.
 */
import { DEG, clamp, damp, wrapAngle } from '../core/math';
import { StackRenderer, makeInstance, type StackInstance, type StackModel } from '../render/stack';
import { NEAR_DIST, type Camera } from '../render/camera';
import { detailModel } from '../render/detail';
import { BRIDGE_LEN, seatOffset } from './cameraRig';
import { C_CARRIER, C_FREIGHTER, RACES } from './races';
import { EYE_BACK, EYE_UP, FINE, muzzles, seatTurret, type SeatTurret } from './seatTurret';
import { voxelSource } from './shipModels';
import { TURRET_SIZE, WEAPONS, W_MISSILE } from './weapons';
import { gunnerOf, isBeam, type Bolt, type Mount, type Pilot, type Ship } from './world';
import type { FrameBuffer } from '../render/framebuffer';
import { drawBeam } from '../render/particles';
import { horizon, isBridge } from '../ui/cockpit/design';

/**
 * How far under the horizon (degrees) everything of the hull ahead of the helm is kept: the eye rises until
 * it is. Enough that the foredeck and the forward turrets fill the lower glass, framed by the window, and the
 * bow stands well clear of the fight above it.
 */
const HELM_DIP_LIGHT = 7, HELM_DIP = 9, CARRIER_DIP = 24;
/** And a forward turret at least this far under it: seen from above, turning on its deck. */
const TURRET_DIP = 13;

/** Where the first-person camera is and looks: the camera rig takes it as the view's preset. */
/** The eye: where it is, and its view as the camera takes it (yaw, pitch and roll: the hull's attitude and the seat's tip). */
export interface SeatEye { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; fov: number }

/** What moves the seat this frame, besides the ship: the aim, and where the cursor is on screen. */
export interface SeatAim {
  /** The aim point on the flight plane, if there is one. */
  x: number; y: number; valid: boolean;
  /** The cursor from the screen's centre, -1..1 across and down. */
  u: number; v: number;
}

/** The helm's eye on a hull, in the model's texels from its pivot, and the cabin glass round it (a box of the model's cells: x0, y0, x1, y1; or none). */
interface HelmSeat { y: number; z: number; glass: number[] | null }
const helmSeats = new Map<string, HelmSeat>();

/** How far the helm's own frame stands from the eye (world units): a cockpit's canopy, a bridge's window wall. */
function helmReach(ship: Ship): number {
  return ship.length >= BRIDGE_LEN ? 6 + ship.length * 0.005 : 1.3 + ship.length * 0.012;
}

/**
 * How much of the hull round the helm's eye is the cabin the pilot sits in, and so not drawn (world
 * units along the view): a cockpit's canopy; on a capital ship the bridge tower the eye is inside.
 */
function helmCabin(ship: Ship): number {
  return ship.length >= BRIDGE_LEN ? ship.length * 0.1 : helmReach(ship) * 1.25;
}

// Stock canopy swatches from the ship liveries. Some are paint in the exterior voxel palette.
const CANOPY: Readonly<Record<string, number>> = {
  helios: 0x249cac, nadir: 0xd3a1ff, vex: 0x8be6e3, ossar: 0xb6fff1, morvak: 0x9bffe3,
  dreyne: 0x59c5cb, ixara: 0xbaf8aa,
};

function cabinCut(ship: Ship, palette: readonly number[], width: number): (x: number, y: number, z: number, v: number) => boolean {
  const race = RACES[ship.race].key;
  const wide = ship.cls === C_FREIGHTER && race === 'dreyne';
  const color = palette.indexOf(CANOPY[race]) + 1;
  const rim = race === 'morvak' && ship.cls === C_FREIGHTER ? palette.indexOf(0x42bdac) + 1 : 0;
  return (x, y, z, v) => {
    // The Dreyne's painted glazing spans the cabin. The Morvak's teal maw rim sits just
    // outside the windshield; cut only its two rows, leaving the matching teeth and paint.
    if (v === rim && x >= 8 && x <= 14 && y >= 44 && y <= 45 && z >= 5 && z <= 6) return true;
    return v === color && (wide || (ship.texLen < SMALL_HULL_TEXELS && Math.abs(x + 0.5 - width / 2) < width * 0.16));
  };
}

/**
 * The pilot's station along the keel (where cameraRig.seatOffset has it; a frigate's bridge farther aft), as
 * low as keeps everything ahead HELM_DIP under the horizon and her forward turrets TURRET_DIP under it: the
 * bow, the foredeck and the turrets on it fill the bottom of the glass, seen from above, and never
 * the view ahead.
 *
 * The coarse canopy and nearby trim can look like slabs across the windshield. Read them as
 * empty both when placing the eye and when rebuilding the hull: the eye sits where the glass was
 * and looks out along the nose.
 */
function helmSeat(ship: Ship): HelmSeat {
  const model = ship.inst.model, s = ship.inst.scale;
  const light = ship.length < BRIDGE_LEN;
  const key = `${model.name}:${light ? 0 : 1}:${ship.mounts.length}`;
  const hit = helmSeats.get(key);
  if (hit) return hit;
  const small = ship.texLen < SMALL_HULL_TEXELS;
  // (A frigate has a bridge, aft of her forward turret, not a cockpit over it.)
  const ys = (light && isBridge(ship.cls) ? ship.length * 0.15 : seatOffset(ship.length).fwd) / s - (small ? 1 : 0);
  // (A carrier's flight-control bridge stands high over her flight deck, which fills the well of glass at its foot.)
  const slope = Math.tan((light ? HELM_DIP_LIGHT : ship.cls === C_CARRIER ? CARRIER_DIP : HELM_DIP) * DEG), cabin = helmCabin(ship) / s;
  // (Never deeper in the hull than a seat's height under its top at the station.)
  const sink = (light ? 1.1 : 4) / s;
  let seat: HelmSeat;
  const src = voxelSource(model);
  if (src) {
    const { canvas, pivot } = src, { sx, sy, sz, data } = canvas;
    const cut = cabinCut(ship, src.palette, sx);
    // The cabin's glass: within half a light hull's length (an eighth of a capital's, at most the detail's reach) of the station, and not far behind it.
    const R = Math.min(DETAIL_REACH - 4, ship.length * (light ? 0.5 : 0.12)) / s, cy = pivot[1] + ys;
    const glass = [Math.floor(pivot[0] - R), Math.floor(cy - R * 0.3), Math.ceil(pivot[0] + R), Math.ceil(cy + R)];
    let top = -Infinity, need = -Infinity;
    for (let y = 0; y < sy; y++)
      for (let x = 0; x < sx; x++) {
        const dy = y + 0.5 - cy, ax = Math.abs(x + 0.5 - pivot[0]);
        const here = Math.abs(dy) < 1.6 && ax < 1.6, ahead = dy > cabin && ax < dy + 2;
        if (!here && !ahead) continue;
        const inGlass = x >= glass[0] && x < glass[2] && y >= glass[1] && y < glass[3];
        // The top of this column, the cabin's glass not counted.
        let z = sz - 1;
        for (; z >= 0; z--) { const v = data[(z * sy + y) * sx + x]; if (v && !(inGlass && (model.emissive[v - 1] || cut(x, y, z, v)))) break; }
        if (z < 0) continue;
        const zt = z + 1 - pivot[2];
        if (here && zt > top) top = zt;
        if (ahead && zt + dy * slope > need) need = zt + dy * slope;
      }
    if (top === -Infinity) top = 0;
    // Her forward turrets stand on the hull: over them too (five and a half of a turret's own texels, pivot to top).
    for (const m of ship.mounts) {
      const dy = m.ly - ys;
      if (m.inst && dy > 0.5 && Math.abs(m.lx) < dy + 2) need = Math.max(need, m.lz + 5.5 * TURRET_SIZE[ship.cls] + dy * Math.tan(TURRET_DIP * DEG));
    }
    seat = { y: ys, z: Math.max(need, top - sink) + 0.3 / s, glass };
  } else {
    // (A hull that did not come from a voxel file: over its own top, as far as its texels say.)
    const { vx, vy, vz, count } = model;
    let need = 0;
    for (let i = 0; i < count; i++) { const dy = vy[i] - ys; if (dy > -1.6 && Math.abs(vx[i]) < dy + 2) need = Math.max(need, vz[i] + 0.5 + Math.max(0, dy) * slope); }
    seat = { y: ys, z: need + 0.5 / s, glass: null };
  }
  helmSeats.set(key, seat);
  return seat;
}

/** The hull round a seat, rebuilt finer (render/detail.ts). */
interface Detail { model: StackModel; n: number; skip: number[] | null }

/** Detail reaches this far from the eye (world units); past it the hull's own voxels are small enough. */
const DETAIL_REACH = 42;
/** The seat's hull has a plating seam every this many world units. */
const SEAM = 2;
/** The finest a hull is rebuilt (world units per texel), the most times finer, and the most cells one build may fill. */
const SMALL_HULL_TEXELS = 40, SMALL_HULL_DETAIL = 6;
const DETAIL_TEXEL = 0.28, DETAIL_MAX = 4, DETAIL_CELLS = 4e6;

export class SeatView {
  kind: 'helm' | 'turret' = 'helm';
  readonly eye: SeatEye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 80 * DEG };
  /** The view's right, up and forward in world space this frame (the hull's axes turned to the seat's bearing and tip). */
  readonly basis = [1, 0, 0, 0, 0, 1, 0, 1, 0];
  /** The turret the gunner sits in (null at the helm). */
  mount: Mount | null = null;
  /** The head off its rest, along the view's right, up and forward (world units). Translation is what gives parallax. */
  hx = 0; hy = 0; hz = 0;
  /** How far the seat's own frame stands from the eye (world units): sets how far the head moves. */
  reach = 1.6;
  /** 0..1 after a shot, fading: the barrels are back by this much. */
  recoil = 0;
  /** The hull hits seen (Ship.hullHits): a new one throws the head away from the side it came from (docs/dashboards.md). */
  private hitSeen = -1;
  private hitShip: Ship | null = null;
  /** The eye in the hull's texels from its pivot (what the detail is built round), and the cabin glass read as empty there. */
  private ex = 0; private ey = 0;
  private glass: number[] | null = null;
  /** The gunner's own shots just fired, and how long ago: each is drawn leaving the seat's barrels. */
  private shots: { b: Bolt; age: number; k: number }[] = [];
  private fired = 0;
  /** A gunner's view bearing off the mount's arc centre, and which seat it belongs to. */
  private pan = 0;
  private key = '';
  private seen = new WeakSet<Bolt>();
  private details = new Map<string, Detail | null>();
  private hull: StackInstance | null = null;
  private parts: { t: SeatTurret; tub: StackInstance; house: StackInstance; barrels: StackInstance | null } | null = null;
  private tmp = { x: 0, y: 0, z: 0 };
  /** The hull's right, nose and up (StackRenderer.axes). */
  private ax: number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  /** The gunner's own turret aboard `ship`: the first of their battery that turns (a launcher only if that is all there is). */
  static mountOf(ship: Ship, me: Pilot): Mount | null {
    if (me.crewOf !== ship) return null;
    let any: Mount | null = null;
    for (const m of ship.mounts) {
      if (m.weapon < 0 || !m.inst || gunnerOf(ship, m) !== me) continue;
      if (m.weapon !== W_MISSILE && WEAPONS[m.weapon].traverse > 0) return m;
      any ??= m;
    }
    return any;
  }

  /**
   * Place the eye for this frame: on the ship as she is now, the gunner's view panned toward the aim, the head moved by
   * how she is flown. `now`: the world's time (a hull hit older than half a second when the seat first sees it, the
   * seat not having been sat in meanwhile, throws the head nowhere).
   */
  update(dt: number, ship: Ship, me: Pilot, aim: SeatAim, stacks: StackRenderer, bolts: readonly Bolt[], now = NaN, headReach?: number): void {
    const m = SeatView.mountOf(ship, me);
    const key = `${ship.inst.id}:${m ? ship.mounts.indexOf(m) : -1}`;
    if (key !== this.key) { this.key = key; this.pan = 0; this.hx = this.hy = this.hz = 0; this.recoil = 0; }
    this.mount = m;
    this.kind = m ? 'turret' : 'helm';
    const eye = this.eye;
    let bx: number, by: number, bz: number, turn: number;
    // The eye is fixed to the hull: its view is the hull's own axes, turned to the seat's bearing (`bear`, from the
    // nose, clockwise) and tipped down by `tip` about the hull's right. Banks, rolls, flips and kicks all carry it.
    const H = stacks.axes(ship.inst, this.ax);
    let bear: number, tip: number;
    if (m && m.inst) {
      const ts = m.inst.scale, half = m.hp.half;
      // Pan toward the aim, faster the farther off it is, and not at all while it is near the middle:
      // a cursor held still is then a steady shot, and the barrels can be seen swinging onto it.
      let rate = 0;
      if (aim.valid) {
        const err = wrapAngle(Math.atan2(aim.x - m.inst.x, aim.y - m.inst.y) - ship.heading - m.hp.arc - this.pan);
        rate = Math.sign(err) * Math.min(2.4, Math.max(0, Math.abs(err) - 0.06) * 3.2);
      }
      const was = this.pan;
      this.pan = clamp(this.pan + rate * dt, -half, half);
      turn = dt > 0 ? clamp((this.pan - was) / dt / 2.4, -1, 1) : 0;
      bear = m.hp.arc + this.pan;
      // (Behind the turret's axis, along the view, and up off the deck: as the view pans the eye swings round the gun house.)
      const sb = Math.sin(bear) * EYE_BACK * ts, cb = Math.cos(bear) * EYE_BACK * ts, up = EYE_UP * ts;
      bx = m.inst.x - sb * H[0] - cb * H[3] + up * H[6];
      by = m.inst.y - sb * H[1] - cb * H[4] + up * H[7];
      bz = m.inst.z - sb * H[2] - cb * H[5] + up * H[8];
      tip = 12 * DEG;
      eye.fov = 80 * DEG;
      this.reach = 3 * ts;
      this.ex = m.lx; this.ey = m.ly; this.glass = null;
      // A shot of ours leaving the muzzle kicks the barrels back, and is drawn out of them for a moment
      // (seen once each: the host's shot list, or a mirror's). The world starts it at the stock turret's
      // muzzle, down on the deck under the seat's longer barrels.
      // Ours is the one whose path runs back through our muzzle (the next turret of the battery is tens of
      // units along the hull) and which left it within the last third of a second: a mirror may first see
      // a shot some way out. A laser's pulse does not fly: it starts at the muzzle.
      const a = ship.heading + m.yaw, mx = m.inst.x + Math.sin(a) * 5 * ts, my = m.inst.y + Math.cos(a) * 5 * ts, near = 3 * ts + 3;
      for (const b of bolts) {
        if (b.owner !== ship || b.missile || this.seen.has(b)) continue;
        this.seen.add(b);
        let ours: boolean;
        if (isBeam(b)) ours = Math.hypot(b.x - b.vx * b.len - mx, b.y - b.vy * b.len - my) < near;
        else {
          const sp = Math.hypot(b.vx, b.vy) || 1, dx = b.x - mx, dy = b.y - my;
          const along = (dx * b.vx + dy * b.vy) / sp, off = Math.abs(dx * b.vy - dy * b.vx) / sp;
          ours = off < near && along > -near && along < sp * 0.33;
        }
        if (ours) { this.recoil = 1; this.shots.push({ b, age: 0, k: this.fired++ }); }
      }
      for (const q of this.shots) q.age += dt;
      this.shots = this.shots.filter((q) => q.age < (isBeam(q.b) ? 0.3 : 0.09) && q.b.life > 0 && bolts.includes(q.b));
    } else {
      const seat = helmSeat(ship), capital = ship.length >= BRIDGE_LEN;
      stacks.localToWorld(ship.inst, 0, seat.y, seat.z, this.tmp);
      bx = this.tmp.x; by = this.tmp.y; bz = this.tmp.z;
      bear = 0;
      eye.fov = (capital ? 72 : 80) * DEG;
      // The view is tipped down until the horizon stands where the interior was painted to have it (the
      // point its struts and seams run to, a third of the way down: cockpit/design.ts horizon): the fight
      // is in the middle of the window, and the ship's own bow fills the glass under it.
      // (The hull's own pitch, bank and roll are in its axes: the view moves with her, all of it.)
      tip = Math.atan((0.5 - horizon(ship.cls)) * 2 * Math.tan(eye.fov / 2));
      this.reach = helmReach(ship);
      this.ex = 0; this.ey = seat.y; this.glass = seat.glass;
      this.shots.length = 0;
      turn = clamp(ship.angVel / Math.max(0.01, ship.def.turn), -1, 1);
    }
    this.recoil = Math.max(0, this.recoil - dt * 5);
    // The head: into the turn and toward the aim, down a little in a hard turn, back under thrust and recoil.
    const r = m ? this.reach : headReach ?? this.reach, thrust = clamp(ship.throttle, -1, 1);
    this.hx = damp(this.hx, (turn * 0.08 + clamp(aim.u, -1, 1) * 0.05) * r, 6, dt);
    this.hy = damp(this.hy, (-Math.abs(turn) * 0.02 - clamp(aim.v, -1, 1) * 0.03) * r, 6, dt);
    this.hz = damp(this.hz, (m ? 0 : -thrust * 0.05) * r, 6, dt);
    // A hit on her hull throws the head away from the side it came from, and a little down; it comes back as above.
    if (this.hitShip !== ship) { this.hitShip = ship; this.hitSeen = ship.hullHitN; }
    if (ship.hullHitN > this.hitSeen) {
      const k = ((ship.hullHitN - 1) & 3) * 2, b = ship.hullHits[k];
      if (!(now - ship.hullHits[k + 1] > 0.5)) { this.hx -= Math.sin(b) * 0.12 * r; this.hy -= 0.03 * r; }
      this.hitSeen = ship.hullHitN;
    }
    const B = this.orient(ship.heading + bear, bear, tip);
    const hz = this.hz - this.recoil * 0.04 * r;
    eye.x = bx + B[0] * this.hx + B[3] * this.hy + B[6] * hz;
    eye.y = by + B[1] * this.hx + B[4] * this.hy + B[7] * hz;
    eye.z = bz + B[2] * this.hx + B[5] * this.hy + B[8] * hz;
  }

  /**
   * The view's basis from the hull's axes (this.ax), turned `bear` clockwise from the nose about her up and tipped
   * `tip` down about the view's right; then the camera's yaw, pitch and roll that give exactly that basis
   * (render/camera.ts: r = c r0 - s u0, u = s r0 + c u0). The yaw is kept next to `ref` (the bearing on a level
   * hull), so a level hull gives the yaw, pitch and roll of old and the rig's blends never take the long way round.
   */
  private orient(ref: number, bear: number, tip: number): number[] {
    const H = this.ax, B = this.basis, eye = this.eye;
    const sa = Math.sin(bear), ca = Math.cos(bear), st = Math.sin(tip), ct = Math.cos(tip);
    for (let i = 0; i < 3; i++) {
      const d = sa * H[i] + ca * H[3 + i], u = H[6 + i];
      B[i] = ca * H[i] - sa * H[3 + i];
      B[3 + i] = st * d + ct * u;
      B[6 + i] = ct * d - st * u;
    }
    const fx = B[6], fy = B[7], fz = B[8];
    let pitch = Math.asin(clamp(-fz, -1, 1));
    let yaw = Math.hypot(fx, fy) > 1e-9 ? Math.atan2(fx, fy) : ref;
    if (Math.abs(wrapAngle(yaw - ref)) > Math.PI / 2) { yaw += Math.PI; pitch = Math.PI - pitch; }
    yaw = ref + wrapAngle(yaw - ref);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // r . r0 = cos(roll), r . u0 = -sin(roll).
    const rr = B[0] * cy - B[1] * sy, ru = B[0] * sp * sy + B[1] * sp * cy + B[2] * cp;
    const roll = Math.atan2(-ru, rr);
    eye.yaw = yaw;
    eye.pitch = pitch;
    eye.roll = Math.abs(roll) < 1e-12 ? 0 : roll;
    return B;
  }

  /** The hull round the eye, finer: built the first time this seat is taken, kept for the last few seats. */
  private detail(ship: Ship): Detail | null {
    const model = ship.inst.model, s = ship.inst.scale;
    const key = `${model.name}:${Math.round(this.ex)},${Math.round(this.ey)}${this.glass ? 'g' : ''}`;
    const hit = this.details.get(key);
    if (hit !== undefined) return hit;
    let d: Detail | null = null;
    const src = voxelSource(model);
    if (src) {
      const { canvas, pivot } = src, B = Math.ceil(DETAIL_REACH / s);
      const cx = pivot[0] + this.ex, cy = pivot[1] + this.ey;
      const small = this.glass !== null && ship.texLen < SMALL_HULL_TEXELS;
      // Small craft need finer texels across their short foredeck. The near plane hides the cut under the seat.
      const x0 = Math.max(0, Math.floor(cx - B)), x1 = Math.min(canvas.sx, Math.ceil(cx + B));
      const y0 = Math.max(0, Math.floor(small ? cy - 2 : cy - B)), y1 = Math.min(canvas.sy, Math.ceil(cy + B));
      let n = small ? SMALL_HULL_DETAIL : clamp(Math.round(s / DETAIL_TEXEL), 1, DETAIL_MAX);
      while (n > 1 && (x1 - x0) * (y1 - y0) * canvas.sz * n * n * n > DETAIL_CELLS) n--;
      if (n > 1 && x1 > x0 && y1 > y0) {
        const whole = x0 === 0 && y0 === 0 && x1 === canvas.sx && y1 === canvas.sy;
        const g = this.glass, em = model.emissive, cut = cabinCut(ship, src.palette, canvas.sx);
        const gone = g ? (x: number, y: number, z: number, v: number): boolean => x >= g[0] && x < g[2] && y >= g[1] && y < g[3] && (em[v - 1] === 1 || cut(x, y, z, v)) : undefined;
        d = {
          model: detailModel(`${key}#seat`, canvas, model, pivot, [x0, y0, 0, x1, y1, canvas.sz], n, gone, Math.max(2, Math.round((SEAM * n) / s))), n,
          skip: whole || small ? null : [x0 - pivot[0], y0 - pivot[1], -pivot[2], x1 - pivot[0], y1 - pivot[1], canvas.sz - pivot[2]],
        };
      }
    }
    if (this.details.size >= 3) this.details.delete(this.details.keys().next().value as string);
    this.details.set(key, d);
    return d;
  }

  /**
   * Draw what only this seat sees, in place of the ship's own instance: her hull from on board (finer
   * round the eye), her turrets, and for a gunner their own turret in its three pieces. `cut`: a box of
   * her hull (texels from her pivot) left undrawn, because something finer is drawn in its place (the
   * registered cockpit design's bow: game/cockpit3d.ts drawBow).
   */
  drawOwn(stacks: StackRenderer, ship: Ship, cut: readonly number[] | null = null): void {
    const keep = { near: stacks.near, cap: stacks.splatMax };
    const m = this.mount, ts = m?.inst ? m.inst.scale : 0;
    // The crew sees the same shifting dither as other ships, with more of the hull visible for orientation.
    const ghost = ship.cloaked ? 0.78 : 0;
    const draw = (inst: StackInstance): void => {
      const was = inst.ghost;
      inst.ghost = ghost;
      stacks.draw(inst);
      inst.ghost = was;
    };
    stacks.inside = true;
    stacks.splatMax = 96;
    // Nothing of the hull is drawn nearer than the seat's own frame (the voxels the eye sits among).
    stacks.near = m ? 0.9 * ts : ship.texLen < SMALL_HULL_TEXELS ? 0.65 * helmCabin(ship) : helmCabin(ship);
    const d = this.detail(ship);
    if (d) {
      const h = (this.hull ??= makeInstance(d.model, ship.inst.id));
      Object.assign(h, ship.inst, { model: d.model, scale: ship.inst.scale / d.n, flash: 0, ghost: 0 });
      // (The detail's texels are the hull's, d.n to one.)
      stacks.skip = cut && cut.map((c) => c * d.n);
      draw(h);
      stacks.skip = null;
      if (d.skip) { stacks.skip = d.skip; draw(ship.inst); stacks.skip = null; }
    } else { stacks.skip = cut ? cut.slice() : null; draw(ship.inst); stacks.skip = null; }
    if (m && m.inst) {
      const spec = WEAPONS[m.weapon];
      const t = seatTurret(spec.turret, RACES[ship.race].color, spec.glow ?? 0x6ff3ff);
      if (t) {
        if (!this.parts || this.parts.t !== t) {
          const id = ship.inst.id;
          this.parts = { t, tub: makeInstance(t.tub, id), house: makeInstance(t.house, id), barrels: t.barrels ? makeInstance(t.barrels, id) : null };
        }
        const p = this.parts, back = this.recoil * 0.9 * ts;
        // The barrels' axis on the (banked) hull: her nose turned by the mount's traverse about her up.
        const H = stacks.axes(ship.inst, this.ax), sy = Math.sin(m.yaw), cy = Math.cos(m.yaw);
        stacks.near = 0.25 * ts;
        for (const inst of [p.tub, p.house, p.barrels]) {
          if (!inst) continue;
          Object.assign(inst, m.inst, { model: inst.model, scale: ts / FINE, flash: 0, ghost: 0 });
          // The tub is bolted to the deck facing the arc's middle; the house and barrels turn with the mount.
          if (inst === p.tub) inst.localYaw = m.hp.arc;
          if (inst === p.barrels) {
            inst.x -= (sy * H[0] + cy * H[3]) * back; inst.y -= (sy * H[1] + cy * H[4]) * back; inst.z -= (sy * H[2] + cy * H[5]) * back;
          }
          draw(inst);
        }
      }
    }
    stacks.inside = false;
    stacks.near = NEAR_DIST;
    stacks.splatMax = keep.cap;
    // Her other turrets, as anyone sees them.
    for (const q of ship.mounts) if (q.inst && q !== m && stacks.visible(q.inst)) draw(q.inst);
    for (const q of ship.autos) if (q.inst && stacks.visible(q.inst)) draw(q.inst);
    stacks.near = keep.near;
  }

  /**
   * The gunner's shots leaving the barrels: for a moment after each, a streak from the seat's muzzle out to
   * the shot itself (a laser's pulse: to where it ends, for as long as it shows). Drawn with the world's shots.
   */
  drawShots(fb: FrameBuffer, cam: Camera, ship: Ship, stacks: StackRenderer): void {
    const m = this.mount;
    if (!m || !m.inst || !this.shots.length) return;
    const ts = m.inst.scale, sa = Math.sin(m.yaw), ca = Math.cos(m.yaw);
    // The mount's right, nose and up on the (banked) hull.
    const H = stacks.axes(ship.inst, this.ax);
    const Rx = ca * H[0] - sa * H[3], Ry = ca * H[1] - sa * H[4], Rz = ca * H[2] - sa * H[5];
    const Nx = sa * H[0] + ca * H[3], Ny = sa * H[1] + ca * H[4], Nz = sa * H[2] + ca * H[5];
    const mz = muzzles(WEAPONS[m.weapon].turret);
    for (const q of this.shots) {
      const [u, v, w] = mz[q.k % mz.length], b = q.b, back = this.recoil * 0.9;
      const x = m.inst.x + (Rx * u + Nx * (v - back) + H[6] * w) * ts;
      const y = m.inst.y + (Ry * u + Ny * (v - back) + H[7] * w) * ts;
      const z = m.inst.z + (Rz * u + Nz * (v - back) + H[8] * w) * ts;
      drawBeam(fb, cam, x, y, z, b.x, b.y, b.z, b.core, b.glow, b.thick || isBeam(b));
      // The flash at the muzzle, for the first instant.
      if (q.age < 0.05) drawBeam(fb, cam, x, y, z, x + Nx * ts * 0.8, y + Ny * ts * 0.8, z + Nz * ts * 0.8, 0xffffffff, b.glow, true);
    }
  }
}
