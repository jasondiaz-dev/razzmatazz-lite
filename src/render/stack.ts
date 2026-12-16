/**
 * Sprite stacking.
 *
 * Every object (ships, trees, rocks, buildings, crates) is authored as a stack of
 * 2D pixel layers: layer 0 is the bottom slice, layer N-1 the top. Classic sprite
 * stacking draws those layers bottom-up with a one-pixel vertical offset, which
 * only works for one fixed oblique camera. Here each texel of each layer is
 * projected through the shared camera and splatted as a small depth-tested
 * rectangle, so the same stacks hold up in top-down, isometric and third-person
 * views (and while the camera morphs between them), can bank and pitch, and
 * occlude correctly against the terrain via the z-buffer.
 *
 * Only surface texels are kept (interior ones can never be seen), each with a
 * normal estimated from its neighbourhood for per-texel lighting.
 */
import { NEAR_DIST, type Camera } from './camera';
import type { FrameBuffer } from './framebuffer';
import { buildShadeTable, hex, mix, shade, SHADE_LEVELS } from './color';
import { BAYER4 } from '../core/math';
import { worldBeat } from './worldBeat';
import { FLAT_LEVEL, shading, smoothNormals } from './look';

// --------------------------------------------------------------------------------------------
// Authoring: paint a stack of layers.
// --------------------------------------------------------------------------------------------

/** A voxel grid that is painted layer by layer (value = palette index + 1, 0 = empty). */
export class StackCanvas {
  readonly data: Uint8Array;
  constructor(
    readonly sx: number,
    readonly sy: number,
    readonly sz: number,
  ) {
    this.data = new Uint8Array(sx * sy * sz);
  }

  inside(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  get(x: number, y: number, z: number): number {
    if (!this.inside(x, y, z)) return 0;
    return this.data[(z * this.sy + y) * this.sx + x];
  }

  /** Set a texel to palette index `c` (or clear it with c < 0). */
  set(x: number, y: number, z: number, c: number): void {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    if (!this.inside(x, y, z)) return;
    this.data[(z * this.sy + y) * this.sx + x] = c < 0 ? 0 : c + 1;
  }

  /** Paint one layer (slice) with a function returning a palette index, or -1 to leave it. */
  layer(z: number, fn: (x: number, y: number) => number): void {
    for (let y = 0; y < this.sy; y++)
      for (let x = 0; x < this.sx; x++) {
        const c = fn(x, y);
        if (c >= 0) this.set(x, y, z, c);
      }
  }

  /** Paint every layer with a function of (x, y, z). */
  fill(fn: (x: number, y: number, z: number) => number): void {
    for (let z = 0; z < this.sz; z++) this.layer(z, (x, y) => fn(x, y, z));
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number): void {
    for (let z = Math.round(z0); z <= Math.round(z1); z++)
      for (let y = Math.round(y0); y <= Math.round(y1); y++)
        for (let x = Math.round(x0); x <= Math.round(x1); x++) this.set(x, y, z, c);
  }

  ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, c: number | ((x: number, y: number, z: number) => number)): void {
    for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++)
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
          const dx = (x - cx) / rx, dy = (y - cy) / ry, dz = (z - cz) / rz;
          if (dx * dx + dy * dy + dz * dz <= 1) this.set(x, y, z, typeof c === 'number' ? c : c(x, y, z));
        }
  }

  /** Vertical cylinder/cone frustum from z0 (radius r0) to z1 (radius r1). */
  cone(cx: number, cy: number, z0: number, z1: number, r0: number, r1: number, c: number | ((x: number, y: number, z: number) => number)): void {
    for (let z = Math.round(z0); z <= Math.round(z1); z++) {
      const t = z1 === z0 ? 0 : (z - z0) / (z1 - z0);
      const r = r0 + (r1 - r0) * t;
      for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
        for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
          const dx = x - cx, dy = y - cy;
          if (dx * dx + dy * dy <= r * r + 0.25) this.set(x, y, z, typeof c === 'number' ? c : c(x, y, z));
        }
    }
  }

  /** Fill a 2D polygon (x,y pairs) extruded through layers z0..z1. */
  poly(pts: number[], z0: number, z1: number, c: number): void {
    for (let z = z0; z <= z1; z++)
      this.layer(z, (x, y) => (pointInPoly(x + 0.5, y + 0.5, pts) ? c : -1));
  }

  /** Mirror the left half onto the right half (x -> sx-1-x). */
  mirrorX(): void {
    const half = Math.floor(this.sx / 2);
    for (let z = 0; z < this.sz; z++)
      for (let y = 0; y < this.sy; y++)
        for (let x = 0; x < half; x++) {
          const v = this.data[(z * this.sy + y) * this.sx + x];
          this.data[(z * this.sy + y) * this.sx + (this.sx - 1 - x)] = v;
        }
  }
}

function pointInPoly(x: number, y: number, pts: number[]): boolean {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// --------------------------------------------------------------------------------------------
// Compiled model.
// --------------------------------------------------------------------------------------------

/** Exposed-face bits. */
const F_PX = 1, F_NX = 2, F_PY = 4, F_NY = 8, F_PZ = 16, F_NZ = 32;
const CLIP_BLOCK = 128;

export interface ModelOptions {
  /** Base colors as 0xRRGGBB. */
  colors: number[];
  /** Palette indices drawn unlit (lights, engine glow, glass). */
  emissive?: number[];
  /** Pivot in texel units; defaults to the footprint center at the bottom layer. */
  pivot?: [number, number, number];
  /** A metal finish (metal.ts): its shade table, used instead of one built from `colors`, and each colour's glint. */
  metal?: { shades: Uint32Array; glint: Uint32Array };
}

export class StackModel {
  readonly rhythm: 'kick' | 'ore' | 'pickup' | 'city' | 'gate' | null;
  readonly ringSector: Uint8Array | null;
  readonly ringShades: Uint32Array | null;
  readonly pulseShades: Uint32Array | null;
  pulseLevel = -1;
  readonly count: number;
  readonly clipBounds: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly nx: Float32Array;
  readonly ny: Float32Array;
  readonly nz: Float32Array;
  readonly ao: Float32Array;
  readonly col: Uint8Array;
  readonly faces: Uint8Array;
  readonly shades: Uint32Array;
  readonly emissive: Uint8Array;
  /** Polished metal: each colour's glint (null: paint, drawn with no mirror or sweep). */
  readonly glint: Uint32Array | null;
  /** Bounding radius and height in texel units (relative to the pivot). */
  readonly radius: number;
  readonly height: number;

  constructor(
    readonly name: string,
    canvas: StackCanvas,
    opts: ModelOptions,
  ) {
    const { sx, sy, sz } = canvas;
    const px = opts.pivot ? opts.pivot[0] : sx / 2;
    const py = opts.pivot ? opts.pivot[1] : sy / 2;
    const pz = opts.pivot ? opts.pivot[2] : 0;
    const occ = (x: number, y: number, z: number) => canvas.get(x, y, z) !== 0;

    const list: number[] = [];
    for (let z = 0; z < sz; z++)
      for (let y = 0; y < sy; y++)
        for (let x = 0; x < sx; x++) {
          if (!occ(x, y, z)) continue;
          let f = 0;
          if (!occ(x + 1, y, z)) f |= F_PX;
          if (!occ(x - 1, y, z)) f |= F_NX;
          if (!occ(x, y + 1, z)) f |= F_PY;
          if (!occ(x, y - 1, z)) f |= F_NY;
          if (!occ(x, y, z + 1)) f |= F_PZ;
          if (!occ(x, y, z - 1)) f |= F_NZ;
          if (f) list.push(x, y, z, f);
        }

    const n = list.length / 4;
    this.count = n;
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.nx = new Float32Array(n);
    this.ny = new Float32Array(n);
    this.nz = new Float32Array(n);
    this.ao = new Float32Array(n);
    this.col = new Uint8Array(n);
    this.faces = new Uint8Array(n);
    let r2 = 0, hMax = 0;

    for (let i = 0; i < n; i++) {
      const x = list[i * 4], y = list[i * 4 + 1], z = list[i * 4 + 2], f = list[i * 4 + 3];
      this.vx[i] = x + 0.5 - px;
      this.vy[i] = y + 0.5 - py;
      this.vz[i] = z + 0.5 - pz;
      this.col[i] = canvas.get(x, y, z) - 1;
      this.faces[i] = f;
      // Normal: points from occupied toward empty space over the 3x3x3 neighbourhood.
      let gx = 0, gy = 0, gz = 0, solid = 0;
      for (let dz = -1; dz <= 1; dz++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy && !dz) continue;
            if (occ(x + dx, y + dy, z + dz)) {
              gx -= dx; gy -= dy; gz -= dz;
              solid++;
            }
          }
      let len = Math.hypot(gx, gy, gz);
      if (len < 0.5) {
        gx = (f & F_PX ? 1 : 0) - (f & F_NX ? 1 : 0);
        gy = (f & F_PY ? 1 : 0) - (f & F_NY ? 1 : 0);
        gz = (f & F_PZ ? 1 : 0) - (f & F_NZ ? 1 : 0);
        len = Math.hypot(gx, gy, gz) || 1;
      }
      this.nx[i] = gx / len;
      this.ny[i] = gy / len;
      this.nz[i] = gz / len;
      // Ambient occlusion from how buried the texel is (a flat surface has ~17 solid
      // neighbours; convex edges get a slight rim highlight, creases darken).
      this.ao[i] = Math.min(1.1, 1 - (solid - 16) * 0.045);
      const d2 = this.vx[i] ** 2 + this.vy[i] ** 2 + this.vz[i] ** 2;
      if (d2 > r2) r2 = d2;
      if (this.vz[i] > hMax) hMax = this.vz[i];
    }
    this.radius = Math.sqrt(r2) + 1;
    // Large stacks often hang off a screen edge. Bounds for runs of texels let
    // the orthographic draw skip those runs without sampling fewer texels.
    this.clipBounds = new Float32Array(n >= 4096 ? Math.ceil(n / CLIP_BLOCK) * 6 : 0);
    for (let i = 0, b = 0; b < this.clipBounds.length; i += CLIP_BLOCK, b += 6) {
      let x0 = this.vx[i], x1 = x0, y0 = this.vy[i], y1 = y0, z0 = this.vz[i], z1 = z0;
      const end = Math.min(i + CLIP_BLOCK, n);
      for (let j = i + 1; j < end; j++) {
        x0 = Math.min(x0, this.vx[j]); x1 = Math.max(x1, this.vx[j]);
        y0 = Math.min(y0, this.vy[j]); y1 = Math.max(y1, this.vy[j]);
        z0 = Math.min(z0, this.vz[j]); z1 = Math.max(z1, this.vz[j]);
      }
      this.clipBounds.set([x0, y0, z0, x1, y1, z1], b);
    }
    this.height = hMax + 0.5;

    const emissive = new Uint8Array(opts.colors.length);
    for (const e of opts.emissive ?? []) emissive[e] = 1;
    this.emissive = emissive;
    this.shades = opts.metal?.shades ?? buildShadeTable(
      opts.colors.map(hex),
      Array.from(emissive, (e) => e === 1),
    );
    this.glint = opts.metal?.glint ?? null;
    const kind = name.split('#', 1)[0];
    this.rhythm = kind === 'jump_gate_ring' ? 'gate'
      : kind === 'asteroid' ? 'ore'
      : /^(crate|gunCrate|ore|credits|credits-heap|medkit|cell|item-case)$/.test(kind) ? 'pickup'
      : kind.startsWith('city_') ? 'city'
      : /^(station|refinery|den|mining|jump_gate|deck-|em-lamp|door-lamp|console-live)/.test(kind) ? 'kick' : null;
    this.pulseShades = this.rhythm && this.rhythm !== 'gate' && emissive.some((e) => e) ? this.shades.slice() : null;
    this.ringSector = this.rhythm === 'gate'
      ? Uint8Array.from(this.col, (c, i) => emissive[c] ? (Math.floor((Math.atan2(this.vz[i], this.vy[i]) / (2 * Math.PI) + 1) * 16) & 15) : 255)
      : null;
    this.ringShades = this.ringSector
      ? Uint32Array.from({ length: emissive.length * 5 }, (_, i) => shade(this.shades[Math.floor(i / 5) * SHADE_LEVELS], 1 - 0.045 * (i % 5)))
      : null;
  }

  /** Tint just the emissive entries, once for all instances of a model at this beat. */
  beatShades(): Uint32Array {
    const out = this.pulseShades;
    if (!out || !worldBeat.enabled) return this.shades;
    const pulse = this.rhythm === 'ore' ? worldBeat.offbeat : worldBeat.kick;
    if (pulse !== this.pulseLevel) {
      this.pulseLevel = pulse;
      for (let k = 0; k < this.emissive.length; k++) if (this.emissive[k]) {
        const row = k * SHADE_LEVELS, base = this.shades[row];
        const strength = this.rhythm === 'city' && k === 4 ? 0.18 : this.rhythm === 'ore' ? 0.19 : 0.13;
        out.fill(shade(base, 1 - strength * (1 - pulse)), row, row + SHADE_LEVELS);
      }
    }
    return out;
  }
}

// --------------------------------------------------------------------------------------------
// Instances + rendering.
// --------------------------------------------------------------------------------------------

export interface StackInstance {
  model: StackModel;
  x: number;
  y: number;
  z: number;
  /** Heading: 0 = model nose (+y) faces north, positive turns clockwise (toward east). */
  yaw: number;
  /** Bank around the nose axis (positive = right side down). */
  roll: number;
  /** Turn within the model plane, e.g. a turret on a banked hull. */
  localYaw?: number;
  /** Nose up. */
  pitch: number;
  /** World units per texel. */
  scale: number;
  /** Object id written to the id buffer (> 0) for outlines. */
  id: number;
  /** Light multiplier (1 = normal). */
  bright: number;
  /** Hit flash 0..1. */
  flash: number;
  /**
   * Above 0, a ghost: only this share of its pixels is drawn (a dither that shifts with the
   * renderer's ghostPhase), paled, with no outline. A cloaked friend, a blink's afterimage, and at
   * a few per cent the heat shimmer of a cloaked ship close by.
   */
  ghost?: number;
}

export function makeInstance(model: StackModel, id: number): StackInstance {
  return { model, x: 0, y: 0, z: 0, yaw: 0, roll: 0, pitch: 0, scale: 1, id, bright: 1, flash: 0 };
}

/** A metal hull's glint: a band of light sweeps it once every GLINT_EVERY seconds, taking GLINT_RUN to cross. */
const GLINT_EVERY = 4.5, GLINT_RUN = 0.9;

/** What a ghost's colours are paled toward. */
const GHOST_TINT = hex(0xcfeaff);

/** Brief light on the hull, optionally concentrated in a band across its width. */
export interface StackLight {
  color: number;
  flash: number;
  band?: number;
  sweep?: number;
  echo?: number;
}

/** Per-frame lighting / stats shared by all draws. */
export const stackStats = { instances: 0, splats: 0 };

export class StackRenderer {
  /** Unit vector pointing toward the sun (world space). */
  lx = 0;
  ly = 0;
  lz = 1;
  /** Direction sunlight travels (world space). */
  sunX = 0;
  sunY = 0;
  sunZ = -1;
  /** Sector light level (1 = Origin Reach; dim red suns and black holes are lower). */
  light = 1;
  /** Shifts the dither ghosts are drawn with: step it a few times a second and they flicker. */
  ghostPhase = 0;
  /** The world clock (s): metal hulls' glints sweep by it, so everyone sees them alike with nothing sent. */
  time = 0;
  /**
   * The near field, for the first-person seat (docs/views-3d.md): how close to the eye a texel may be and
   * still be drawn (world units), how big half a splat may grow (pixels), and whether the eye is inside the
   * model's bounds (then each texel is culled by its own normal: the whole model's facing means nothing).
   * Every other draw leaves these alone, so every other view is drawn exactly as it always was.
   */
  near = NEAR_DIST;
  splatMax = 24;
  inside = false;
  /** With `inside`: a box of the model (texels from its pivot: x0, y0, z0, x1, y1, z1) left undrawn, because something finer is drawn there. */
  skip: number[] | null = null;
  /**
   * A big model drawn over several frames into the same buffer (ui/cockpit/picture.ts): this draw visits only
   * every `slices`-th of the texels a whole draw would, from the `slice`-th on; `slices` draws, one with each
   * `slice`, make the whole draw. Every other draw leaves these at 1 and 0.
   */
  slices = 1;
  slice = 0;

  private echoMarks = new Uint32Array(0);
  private echoStamp = 0;

  // Rotation matrix columns of the current instance (world space).
  private m00 = 1; private m10 = 0; private m20 = 0;
  private m01 = 0; private m11 = 1; private m21 = 0;
  private m02 = 0; private m12 = 0; private m22 = 1;

  constructor(
    private fb: FrameBuffer,
    private cam: Camera,
  ) {}

  /** The camera used for projection (the shipyard preview swaps in its own). */
  get camera(): Camera {
    return this.cam;
  }
  set camera(c: Camera) {
    this.cam = c;
  }

  setSun(dx: number, dy: number, dz: number): void {
    const l = Math.hypot(dx, dy, dz);
    this.sunX = dx / l;
    this.sunY = dy / l;
    this.sunZ = dz / l;
    this.lx = -this.sunX;
    this.ly = -this.sunY;
    this.lz = -this.sunZ;
  }

  private setRotation(inst: StackInstance): void {
    const ch = Math.cos(inst.yaw), sh = Math.sin(inst.yaw);
    const cb = Math.cos(inst.roll), sb = Math.sin(inst.roll);
    const ca = Math.cos(inst.pitch), sa = Math.sin(inst.pitch);
    // Columns: model x (right), y (nose), z (up) expressed in world space.
    this.m00 = cb * ch; this.m10 = -cb * sh; this.m20 = -sb;
    this.m01 = sa * sb * ch + ca * sh; this.m11 = -sa * sb * sh + ca * ch; this.m21 = sa * cb;
    this.m02 = ca * sb * ch - sa * sh; this.m12 = -ca * sb * sh - sa * ch; this.m22 = ca * cb;
    if (inst.localYaw) {
      // Rotate the right and nose axes about the already tilted up axis.
      const c = Math.cos(inst.localYaw), s = Math.sin(inst.localYaw);
      const x = this.m00, y = this.m10, z = this.m20;
      this.m00 = x * c - this.m01 * s; this.m01 = x * s + this.m01 * c;
      this.m10 = y * c - this.m11 * s; this.m11 = y * s + this.m11 * c;
      this.m20 = z * c - this.m21 * s; this.m21 = z * s + this.m21 * c;
    }
  }

  /** The model's right, nose and up axes in world space (unit length), as she is drawn: out = [right, nose, up], xyz each. */
  axes(inst: StackInstance, out: number[]): number[] {
    this.setRotation(inst);
    out[0] = this.m00; out[1] = this.m10; out[2] = this.m20;
    out[3] = this.m01; out[4] = this.m11; out[5] = this.m21;
    out[6] = this.m02; out[7] = this.m12; out[8] = this.m22;
    return out;
  }

  /** Model-space point -> world (for muzzles, engine sockets, debris). */
  localToWorld(inst: StackInstance, lx: number, ly: number, lz: number, out: { x: number; y: number; z: number }): void {
    this.setRotation(inst);
    const s = inst.scale;
    out.x = inst.x + (this.m00 * lx + this.m01 * ly + this.m02 * lz) * s;
    out.y = inst.y + (this.m10 * lx + this.m11 * ly + this.m12 * lz) * s;
    out.z = inst.z + (this.m20 * lx + this.m21 * ly + this.m22 * lz) * s;
  }

  /** Returns false if the instance is entirely off screen. */
  visible(inst: StackInstance): boolean {
    const c = this.cam;
    const r = inst.model.radius * inst.scale;
    // `radius` bounds the model around its pivot, so the pivot is the sphere's centre.
    const cz = inst.z;
    const dx = inst.x - c.tx, dy = inst.y - c.ty, dz = cz - c.tz;
    const zc = dx * c.fx + dy * c.fy + dz * c.fz;
    const w = 1 + c.k * (zc - r), wf = 1 + c.k * (zc + r);
    if (w <= c.nearW && wf <= c.nearW) return false;
    // The sphere's screen bounds, taken at its near side and its far side alike: in perspective a big hull
    // close to the camera spreads from where its near side lands to where its far side does, and the near
    // side's scale alone threw a hull hanging off the screen's edge right off the screen.
    const wn = Math.max(w, c.nearW + 1e-3), wb = Math.max(wf, c.nearW + 1e-3);
    const xc = dx * c.rx + dy * c.ry + dz * c.rz;
    const yc = dx * c.ux + dy * c.uy + dz * c.uz;
    const x0 = Math.min((xc - r) / wn, (xc - r) / wb), x1 = Math.max((xc + r) / wn, (xc + r) / wb);
    const y0 = Math.min((yc - r) / wn, (yc - r) / wb), y1 = Math.max((yc + r) / wn, (yc + r) / wb);
    return c.cx + c.zoom * x1 + 2 >= 0 && c.cx + c.zoom * x0 - 2 <= c.W && c.cy - c.zoom * y0 + 2 >= 0 && c.cy - c.zoom * y1 - 2 <= c.H;
  }

  draw(inst: StackInstance, light?: StackLight): void {
    const model = inst.model;
    const cam = this.cam, fb = this.fb;
    const W = fb.width, H = fb.height;
    this.setRotation(inst);
    const s = inst.scale;

    // Model axes (scaled) in camera space.
    const ax = (this.m00 * cam.rx + this.m10 * cam.ry + this.m20 * cam.rz) * s;
    const ay = (this.m00 * cam.ux + this.m10 * cam.uy + this.m20 * cam.uz) * s;
    const az = (this.m00 * cam.fx + this.m10 * cam.fy + this.m20 * cam.fz) * s;
    const bx = (this.m01 * cam.rx + this.m11 * cam.ry + this.m21 * cam.rz) * s;
    const by = (this.m01 * cam.ux + this.m11 * cam.uy + this.m21 * cam.uz) * s;
    const bz = (this.m01 * cam.fx + this.m11 * cam.fy + this.m21 * cam.fz) * s;
    const cxv = (this.m02 * cam.rx + this.m12 * cam.ry + this.m22 * cam.rz) * s;
    const cyv = (this.m02 * cam.ux + this.m12 * cam.uy + this.m22 * cam.uz) * s;
    const czv = (this.m02 * cam.fx + this.m12 * cam.fy + this.m22 * cam.fz) * s;
    const bob = model.rhythm === 'pickup' ? 0.8 * worldBeat.kick : 0;
    const dx = inst.x - cam.tx, dy = inst.y - cam.ty, dz = inst.z - cam.tz + bob;
    const ox = dx * cam.rx + dy * cam.ry + dz * cam.rz;
    const oy = dx * cam.ux + dy * cam.uy + dz * cam.uz;
    const oz = dx * cam.fx + dy * cam.fy + dz * cam.fz;

    // Light direction in model space.
    const lmx = this.m00 * this.lx + this.m10 * this.ly + this.m20 * this.lz;
    const lmy = this.m01 * this.lx + this.m11 * this.ly + this.m21 * this.lz;
    const lmz = this.m02 * this.lx + this.m12 * this.ly + this.m22 * this.lz;

    // Direction to the eye in model space -> which exposed faces can be seen.
    let ex: number, ey: number, ez: number;
    if (cam.k > 0) {
      ex = cam.eyeX - inst.x; ey = cam.eyeY - inst.y; ez = cam.eyeZ - inst.z;
    } else {
      ex = -cam.fx; ey = -cam.fy; ez = -cam.fz;
    }
    const el = Math.hypot(ex, ey, ez) || 1;
    const emx = (this.m00 * ex + this.m10 * ey + this.m20 * ez) / el;
    const emy = (this.m01 * ex + this.m11 * ey + this.m21 * ez) / el;
    const emz = (this.m02 * ex + this.m12 * ey + this.m22 * ez) / el;
    // From inside: the eye in model texels, to cull each texel by its own normal.
    const inside = this.inside && cam.k > 0;
    const eyx = (emx * el) / s, eyy = (emy * el) / s, eyz = (emz * el) / s;
    const skip = inside ? this.skip : null;
    const bias = -0.15 - (model.radius * s * cam.k) * 0.5; // perspective: faces near the silhouette
    let vis = 0;
    if (emx > bias) vis |= F_PX;
    if (-emx > bias) vis |= F_NX;
    if (emy > bias) vis |= F_PY;
    if (-emy > bias) vis |= F_NY;
    if (emz > bias) vis |= F_PZ;
    if (-emz > bias) vis |= F_NZ;

    // Screen-space half extents of one texel cube (at w = 1).
    const zoom = cam.zoom;
    const halfW = 0.5 * zoom * (Math.abs(ax) + Math.abs(bx) + Math.abs(cxv));
    const halfH = 0.5 * zoom * (Math.abs(ay) + Math.abs(by) + Math.abs(cyv));
    const k = cam.k, nearW = k * this.near, ccx = cam.cx, ccy = cam.cy, cap = this.splatMax;

    const color = fb.color, depth = fb.depth, ids = fb.ids;
    const { vx, vy, vz, col, faces, count } = model;
    // (The flight scene's look, render/look.ts: smoothed normals and occlusion, in three light bands.)
    const flat = shading.flat;
    const sm = flat ? smoothNormals(model) : model;
    const nx = sm.nx, ny = sm.ny, nz = sm.nz, ao = sm.ao;
    const shades = model.beatShades();
    const ring = worldBeat.enabled ? model.ringSector : null;
    const ringShades = model.ringShades;
    const chase = Math.floor(worldBeat.sixteenth) & 15;
    const id = inst.id;
    const bright = inst.bright * this.light;
    const flash = inst.flash;
    const echo = light?.echo ?? 0;
    const echoColor = light && echo > 0 ? mix(light.color, 0xffffffff, 0.45) : 0;
    if (echo > 0) {
      if (this.echoMarks.length !== depth.length) this.echoMarks = new Uint32Array(depth.length);
      // Each copy blends once per pixel, regardless of how many voxels overlap.
      this.echoStamp = (this.echoStamp + 1) >>> 0;
      if (this.echoStamp === 0) { this.echoMarks.fill(0); this.echoStamp = 1; }
    }
    const sweep = light?.sweep ?? 0;
    const sweepAt = light?.band ?? 0;
    const hullTint = light && !echo ? mix(light.color, 0xffffffff, 0.48) : 0;
    const ghost = inst.ghost ?? 0, gx = (this.ghostPhase * 5) & 3, gy = (this.ghostPhase * 3) & 3;
    const sparse = ghost < 0.25, gseed = Math.imul(this.ghostPhase + 1, 83492791);
    // Polished metal: where along the hull the sweeping band of light is (off it most of the time),
    // offset by the ship's id so a squadron does not flash in step.
    const glint = model.glint;
    let band = 9;
    const invR = 1 / model.radius;
    // Halfway between the sun and the eye (model space): a texel facing it mirrors the sun straight at the eye.
    let hx = 0, hy = 0, hz = 0;
    if (glint) {
      hx = lmx + emx; hy = lmy + emy; hz = lmz + emz;
      const hl = Math.hypot(hx, hy, hz) || 1;
      hx /= hl; hy /= hl; hz /= hl;
      const t = (this.time + (id % 89) * 0.537) % GLINT_EVERY;
      if (t < GLINT_RUN) band = -1.25 + (2.5 * t) / GLINT_RUN;
    }
    let splats = 0;
    // Level of detail: when several texels share a pixel (a distant capital in the
    // third-person view), splat every 2nd-4th one; the 1-pixel minimum splat fills in.
    const ppt = zoom * s / Math.max(1 + k * oz, nearW);
    const lod = inside || ppt >= 0.8 ? 1 : ppt >= 0.45 ? 2 : ppt >= 0.24 ? 3 : 4;
    // Skipped texels leave gaps along the scan order: widen the kept splats to close them.
    const grow = lod > 1 ? 0.5 + 0.5 * lod : 1;
    // (A slice of a draw spread over frames visits every slices-th of the texels the whole one would.)
    const stride = lod * this.slices;

    const ortho = k === 0;
    const hw0 = Math.min(halfW * grow, cap), hh0 = Math.min(halfH * grow, cap);
    const bounds = model.clipBounds;
    const reach = model.radius * Math.abs(s) * zoom + Math.max(hw0, hh0) + 1;
    const centerX = ccx + zoom * ox, centerY = ccy - zoom * oy;
    const clip = ortho && zoom > 0 && bounds.length > 0 &&
      (centerX < reach || centerX > W - reach || centerY < reach || centerY > H - reach);
    const bx0 = ax < 0 ? 3 : 0, bx1 = bx < 0 ? 4 : 1, bx2 = cxv < 0 ? 5 : 2;
    const by0 = ay < 0 ? 3 : 0, by1 = by < 0 ? 4 : 1, by2 = cyv < 0 ? 5 : 2;
    const bx3 = 3 - bx0, bx4 = 5 - bx1, bx5 = 7 - bx2;
    const by3 = 3 - by0, by4 = 5 - by1, by5 = 7 - by2;
    let until = clip ? 0 : count;
    texels: for (let i = this.slice * lod; i < count; i += stride) {
      if (i >= until) {
        const b = Math.floor(i / CLIP_BLOCK) * 6;
        until = (b / 6 + 1) * CLIP_BLOCK;
        const left = ccx + zoom * (ox + bounds[b + bx0] * ax + bounds[b + bx1] * bx + bounds[b + bx2] * cxv);
        const right = ccx + zoom * (ox + bounds[b + bx3] * ax + bounds[b + bx4] * bx + bounds[b + bx5] * cxv);
        const bottom = ccy - zoom * (oy + bounds[b + by0] * ay + bounds[b + by1] * by + bounds[b + by2] * cyv);
        const top = ccy - zoom * (oy + bounds[b + by3] * ay + bounds[b + by4] * by + bounds[b + by5] * cyv);
        // Leave a pixel of slack for rounding and the one-pixel minimum splat.
        if (right + hw0 < -1 || left - hw0 > W + 1 || bottom + hh0 < -1 || top - hh0 > H + 1) {
          // Keep the same stride phase as a draw that visited the whole model.
          i += (Math.ceil((until - i) / stride) - 1) * stride;
          continue;
        }
      }
      if (!inside && (faces[i] & vis) === 0) continue;
      const mx = vx[i], my = vy[i], mz = vz[i];
      if (inside) {
        // (Half a texel of slack: the normals are estimates.)
        if (nx[i] * (eyx - mx) + ny[i] * (eyy - my) + nz[i] * (eyz - mz) < -0.5) continue;
        if (skip !== null && mx > skip[0] && mx < skip[3] && my > skip[1] && my < skip[4] && mz > skip[2] && mz < skip[5]) continue;
      }
      const zc = oz + mx * az + my * bz + mz * czv;
      let iw = 1;
      if (!ortho) {
        const w = 1 + k * zc;
        if (w < nearW) continue;
        iw = 1 / w;
      }
      const xc = ox + mx * ax + my * bx + mz * cxv;
      const yc = oy + mx * ay + my * by + mz * cyv;
      const sx = ccx + zoom * xc * iw;
      const sy = ccy - zoom * yc * iw;
      const hw = ortho ? hw0 : Math.min(halfW * iw * grow, cap);
      const hh = ortho ? hh0 : Math.min(halfH * iw * grow, cap);
      let x0 = Math.floor(sx - hw + 0.5), x1 = Math.floor(sx + hw + 0.5);
      let y0 = Math.floor(sy - hh + 0.5), y1 = Math.floor(sy + hh + 0.5);
      if (x1 <= x0) x1 = x0 + 1;
      if (y1 <= y0) y1 = y0 + 1;
      if (x1 <= 0 || y1 <= 0 || x0 >= W || y0 >= H) continue;
      if (x0 < 0) x0 = 0;
      if (y0 < 0) y0 = 0;
      if (x1 > W) x1 = W;
      if (y1 > H) y1 = H;

      splats++;
      if (echo > 0) {
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const idx = y * W + x;
            if (ids[idx] === id || zc >= depth[idx] || this.echoMarks[idx] === this.echoStamp) continue;
            this.echoMarks[idx] = this.echoStamp;
            color[idx] = mix(color[idx], echoColor, echo);
          }
        continue;
      }

      // Find the first pixel that can take this splat before shading the texel.
      // Continue writing from there so depth tests for hidden pixels aren't repeated.
      let row = y0 * W;
      let first = row + x0;
      if (!(zc < depth[first])) {
        for (;;) {
          first++;
          if (first === row + x1) {
            y0++;
            if (y0 === y1) continue texels;
            row += W;
            first = row + x0;
          }
          if (zc < depth[first]) break;
        }
      }

      // Lighting: lambert on the texel normal, ambient occlusion, quantized to ramp levels.
      let ndl = nx[i] * lmx + ny[i] * lmy + nz[i] * lmz;
      if (ndl < 0) ndl = 0;
      const lv = (0.25 + 0.75 * ndl) * ao[i] * bright * 5.5;
      let level = lv | 0;
      let c: number;
      if (glint !== null) {
        // A mirror: follow the eye's ray off the texel. Bounced up it sees the bright sky, flat out the
        // dark horizon, down the dim ground: on a curved hull that is the hard light-dark-light of chrome.
        const nde = nx[i] * emx + ny[i] * emy + nz[i] * emz;
        const rz = 2 * nde * nz[i] - emz;
        // (It shines even under a dim sun: the sun sets less of its light than it does for paint.)
        level = (lv * 0.55 + 2.6) | 0;
        level += rz > 0.8 ? 1 : rz > 0.3 ? 0 : rz > -0.2 ? -2 : -1;
        // The band runs diagonally across the hull: at its heart it flares, and so does wherever the sun is mirrored at the eye.
        const u = (my + mx * 0.45 - mz * 0.3) * invR - band;
        const spec = nx[i] * hx + ny[i] * hy + nz[i] * hz;
        if ((u > -0.07 && u < 0.07) || spec > 0.985) level = 99;
        else if ((u > -0.17 && u < 0.17) || spec > 0.95) level += 2;
        c = level > SHADE_LEVELS ? glint[col[i]] : shades[col[i] * SHADE_LEVELS + (level < 0 ? 0 : level >= SHADE_LEVELS ? SHADE_LEVELS - 1 : level)];
      } else {
        if (level > SHADE_LEVELS - 1) level = SHADE_LEVELS - 1;
        if (flat) level = FLAT_LEVEL[level];
        c = shades[col[i] * SHADE_LEVELS + level];
      }
      if (ring && ringShades && ring[i] < 16) {
        const tail = (chase - ring[i]) & 15;
        c = ringShades[col[i] * 5 + Math.min(4, tail)];
      }
      if (light && !echo) {
        const stripe = Math.max(0, 1 - Math.abs(mx * invR - sweepAt) * 4);
        c = mix(c, hullTint, light.flash + sweep * stripe);
      }
      if (flash > 0 && (flash > 0.55 || ((i + (sx | 0)) & 1) === 0)) c = 0xffffffff;

      if (ghost > 0) {
        // A ghost: some of its pixels only, paled; the sky shows between them, and no id means no outline.
        const gc = mix(c, GHOST_TINT, 0.55);
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            // (A faint one is scattered sparkles; a fuller one an even dither.)
            if ((sparse ? (Math.imul(x * 73856093 ^ y * 19349663 ^ gseed, 0x9e3779b1) >>> 20) / 4096 : BAYER4[(((y + gy) & 3) << 2) | ((x + gx) & 3)]) >= ghost) continue;
            const idx = y * W + x;
            if (zc < depth[idx]) { depth[idx] = zc; color[idx] = gc; }
          }
        continue;
      }
      depth[first] = zc;
      color[first] = c;
      ids[first] = id;
      let idx = first + 1;
      for (; y0 < y1; y0++, row += W, idx = row + x0) {
        const end = row + x1;
        for (; idx < end; idx++) {
          if (zc < depth[idx]) {
            depth[idx] = zc;
            color[idx] = c;
            ids[idx] = id;
          }
        }
      }
    }
    stackStats.instances++;
    stackStats.splats += splats;
  }
}
