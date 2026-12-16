/**
 * The game's look: the settings behind the calmer third-person picture (Jason chose it on 2026-12-16
 * from a side-by-side review of variants, "tidy + clean4": every clean-up below, and the scene one
 * step finer than the HUD). Each knob turns off one source of noise; `classic` is the look before.
 *
 * Dev build only, to compare:
 *   ?look=classic                   a preset (LOOK_PRESETS below)
 *   ?look=classic,flat,fill         or knobs, on top of the shipped look (`classic` first: on the old one)
 *   razz.look('px:3')               the same at runtime, from the console; F8 cycles the presets
 *
 * Knobs:
 *   fine   the scene one step finer than the HUD (about 340-400 rows instead of 270) on a desktop; the
 *          HUD stays at the game's size: it is drawn on the scene scaled down, and only what it changed
 *          is laid over the finer scene (a second canvas, see SceneRes). Off on touch screens, and it
 *          gives way for the session on a machine too slow for it (main.ts).
 *   px     (dev) the scene's pixel size in display pixels, whatever the screen (0: by `fine`).
 *   smooth no ordered dither in the sky's glow, the sun's glare and the HUD's panels (fades, gas clouds, port
 *          art and cockpits keep theirs: there it does the work of transparency or texture).
 *   flat   voxel normals and occlusion smoothed over their neighbours, and three light bands, not six.
 *   ink    a dark outline round every object at every size (the old pass leaves small ones bare).
 *   fill   pinholes in a hull filled from the texels round them (the outline pass inks them black otherwise).
 *   dust   the share of space dust drawn; rocks: asteroids smaller than this many pixels are skipped.
 *   fog    the open sky (stars, nebulae, glow) dimmed toward the void by this much; planets and the sun keep
 *          their light.
 *   arcs   the share of the gun-arc dots drawn.
 *   ghosts the sun's lens-flare ghosts (the rings and hexagons strung across the view), 0..1.
 *   crease (dev) ink also where an object folds over itself; it strokes the hull plates, so it stays off.
 * (smooth also blends the sun's glare instead of banding it: render/sun.ts.)
 */
import type { Camera } from './camera';
import { FrameBuffer } from './framebuffer';
import { BAYER4 } from '../core/math';
import { PAL, hex } from './color';

export interface Look {
  name: string;
  fine: boolean;
  px: number;
  smooth: boolean;
  flat: boolean;
  ink: boolean;
  dust: number;
  rocks: number;
  fog: number;
  arcs: number;
  ghosts: number;
  fill: boolean;
  crease: boolean;
}

/** The look before the review: every knob off. */
const CLASSIC: Look = { name: 'classic', fine: false, px: 0, smooth: false, flat: false, ink: false, dust: 1, rocks: 0, fog: 0, arcs: 1, ghosts: 1, fill: false, crease: false };
/** The look the game ships with. */
const SHIPPED: Look = { name: 'shipped', fine: true, px: 0, smooth: true, flat: true, ink: true, dust: 0.3, rocks: 3, fog: 0.45, arcs: 0.5, ghosts: 0, fill: true, crease: false };

/** Presets for comparing in the dev build (F8 cycles them). */
export const LOOK_PRESETS: Record<string, string> = {
  shipped: '',
  classic: 'classic',
  coarse: 'fine:0',
  px3: 'px:3',
};

/** The look in force (read everywhere it matters; change it with setLook). */
export const look: Look = { ...SHIPPED };

/**
 * What the sprite stacks draw with right now: `flat` only while the flight scene is drawn (SceneRes.begin
 * to end), so port scenes and boarding decks keep the shading they were painted for.
 */
export const shading = { flat: false };

/** Bumped on every change, so callers holding derived state (buffers, layouts) know to rebuild it. */
export let lookStamp = 0;

/** Every threshold at the middle: a dithered gradient steps once per level instead of speckling. */
const FLAT4 = new Float32Array(16).fill(0.5);

/** The ordered-dither table for the sky (render/backdrop.ts): none with `smooth`. */
export function skyDither(): Float32Array {
  return look.smooth ? FLAT4 : BAYER4;
}

export function parseLook(spec: string): Look {
  const out: Look = { ...SHIPPED, name: spec || 'shipped' };
  const preset = LOOK_PRESETS[spec];
  const text = preset !== undefined ? preset : spec;
  for (const part of text.split(',')) {
    const [k, v] = part.trim().split(':');
    if (!k) continue;
    const n = v === undefined ? NaN : Number(v);
    if (k === 'classic') Object.assign(out, CLASSIC, { name: out.name });
    else if (k === 'fine') out.fine = v !== '0';
    else if (k === 'px') out.px = Math.max(0, Math.round(n) || 0);
    else if (k === 'smooth') out.smooth = v !== '0';
    else if (k === 'flat') out.flat = v !== '0';
    else if (k === 'ink') out.ink = v !== '0';
    else if (k === 'dust') out.dust = isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
    else if (k === 'rocks') out.rocks = isFinite(n) ? Math.max(0, n) : 0;
    else if (k === 'fog') out.fog = isFinite(n) ? Math.max(0, Math.min(0.9, n)) : 0;
    else if (k === 'arcs') out.arcs = isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
    else if (k === 'ghosts') out.ghosts = isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
    else if (k === 'fill') out.fill = v !== '0';
    else if (k === 'crease') out.crease = v !== '0';
  }
  return out;
}

export function setLook(spec: string): Look {
  Object.assign(look, parseLook(spec));
  lookStamp++;
  return look;
}

/** The look from the page's address (dev build only). */
export function lookFromUrl(): void {
  if (!import.meta.env.DEV) return;
  const spec = new URLSearchParams(location.search).get('look');
  if (spec) setLook(spec);
}

/**
 * The scene's pixel size in device pixels for a screen `devH` rows tall whose HUD pixel is `pixelScale`
 * (0: the scene at the HUD's size). One step finer than the HUD where that step is small (a HUD pixel of
 * 4 device pixels or more), and never past 400 rows: at most about 1.8 times the HUD-sized scene's pixels.
 */
export function sceneScale(devH: number, pixelScale: number, touch: boolean, slow: boolean): number {
  if (look.px > 0) return look.px < pixelScale ? look.px : 0;
  if (!look.fine || touch || slow) return 0;
  if (pixelScale < 4) return 0;
  const s = Math.max(Math.ceil(devH / 400), pixelScale - 1);
  return s < pixelScale ? s : 0;
}

// ---- the finer scene ----------------------------------------------------------------------------

function swapPlanes(a: FrameBuffer, b: FrameBuffer): void {
  const w = a.width, h = a.height, c = a.color, d = a.depth, i = a.ids, im = a.image;
  a.width = b.width; a.height = b.height; a.color = b.color; a.depth = b.depth; a.ids = b.ids; a.image = b.image;
  b.width = w; b.height = h; b.color = c; b.depth = d; b.ids = i; b.image = im;
}

/**
 * The scene at a finer pixel than the HUD's. The game's framebuffer `fb` keeps the HUD's size and every
 * caller keeps using it; for the scene its planes are swapped for a finer set and the camera scaled to
 * match (begin), then the scene is sampled back down into the HUD-sized planes for the HUD to draw on
 * (end). What the HUD changed is laid over the fine scene on a second canvas (present).
 */
export class SceneRes {
  readonly hi = new FrameBuffer();
  /** The scene as sampled down, before the HUD: the HUD layer is what differs from it. */
  private base = new Uint32Array(0);
  private hud: ImageData | null = null;
  private hud32 = new Uint32Array(0);
  /** Scene pixels per HUD pixel (display ratio of the two pixel sizes). */
  r = 1;
  /** The scene's pixel size in device pixels (while on). */
  scale = 0;
  on = false;
  /** This frame's scene went through the fine buffer. */
  active = false;
  private saved = { zoom: 0, cx: 0, cy: 0, W: 0, H: 0 };
  /** Time spent in the scene (begin to end) this frame, ms. */
  sceneMs = 0;
  private t0 = 0;

  constructor(private hudCanvas: HTMLCanvasElement) {}

  /** Fit to the HUD's framebuffer size and pixel scale; `sceneScale` is the scene's (0 or >= the HUD's: off; see sceneScale()). */
  layout(W: number, H: number, pixelScale: number, sceneScale: number): void {
    this.on = sceneScale > 0 && sceneScale < pixelScale;
    if (!this.on) { this.hudCanvas.style.display = 'none'; return; }
    this.scale = sceneScale;
    this.r = pixelScale / sceneScale;
    this.hi.resize(Math.ceil(W * this.r), Math.ceil(H * this.r));
    if (this.base.length !== W * H) this.base = new Uint32Array(W * H);
    if (!this.hud || this.hud.width !== W || this.hud.height !== H) {
      this.hud = new ImageData(W, H);
      this.hud32 = new Uint32Array(this.hud.data.buffer);
    }
    this.hudCanvas.width = W;
    this.hudCanvas.height = H;
    this.hudCanvas.style.display = '';
  }

  begin(fb: FrameBuffer, cam: Camera): void {
    shading.flat = look.flat;
    this.active = this.on;
    if (!this.active) return;
    this.t0 = performance.now();
    swapPlanes(fb, this.hi);
    fb.beginFrame();
    const s = this.saved, r = this.r;
    s.zoom = cam.zoom; s.cx = cam.cx; s.cy = cam.cy; s.W = cam.W; s.H = cam.H;
    // (The perspective factor k is per world unit: scaling zoom and the screen alike leaves it as it is.)
    cam.zoom *= r; cam.cx *= r; cam.cy *= r; cam.W = fb.width; cam.H = fb.height;
  }

  end(fb: FrameBuffer, cam: Camera): void {
    shading.flat = false;
    if (!this.active) return;
    const s = this.saved;
    cam.zoom = s.zoom; cam.cx = s.cx; cam.cy = s.cy; cam.W = s.W; cam.H = s.H;
    swapPlanes(fb, this.hi);
    // Sample the scene down (nearest) for the HUD to draw on.
    const W = fb.width, H = fb.height, HW = this.hi.width, r = this.r;
    const hc = this.hi.color, hd = this.hi.depth, hi = this.hi.ids, c = fb.color, d = fb.depth, ids = fb.ids;
    for (let y = 0; y < H; y++) {
      const sy = Math.min(this.hi.height - 1, ((y + 0.5) * r) | 0) * HW;
      for (let x = 0, i = y * W; x < W; x++, i++) {
        const j = sy + Math.min(HW - 1, ((x + 0.5) * r) | 0);
        c[i] = hc[j]; d[i] = hd[j]; ids[i] = hi[j];
      }
    }
    this.base.set(c);
    this.sceneMs = performance.now() - this.t0;
  }

  /** Show the frame: the fine scene on `ctx`, and what the HUD drew over it on the HUD canvas. */
  present(fb: FrameBuffer, ctx: CanvasRenderingContext2D, hudCtx: CanvasRenderingContext2D): void {
    const c = fb.color, base = this.base, out = this.hud32;
    for (let i = 0; i < c.length; i++) out[i] = c[i] !== base[i] ? c[i] : 0;
    ctx.putImageData(this.hi.image, 0, 0);
    hudCtx.putImageData(this.hud!, 0, 0);
    this.active = false;
  }
}

// ---- shading ------------------------------------------------------------------------------------

/** Light level (0..5) to the three bands flat shading keeps. */
export const FLAT_LEVEL = new Uint8Array([1, 1, 3, 3, 4, 4]);

interface Smoothable {
  count: number;
  vx: Float32Array; vy: Float32Array; vz: Float32Array;
  nx: Float32Array; ny: Float32Array; nz: Float32Array;
  ao: Float32Array;
}

const smoothCache = new WeakMap<object, { nx: Float32Array; ny: Float32Array; nz: Float32Array; ao: Float32Array }>();

/**
 * A model's normals and occlusion averaged over the surface texels round each (two passes of 3x3x3),
 * so a voxelized slope reads as one slope and not a staircase of light levels. Built on first use.
 */
export function smoothNormals(m: Smoothable): { nx: Float32Array; ny: Float32Array; nz: Float32Array; ao: Float32Array } {
  let s = smoothCache.get(m);
  if (s) return s;
  const n = m.count;
  // Texel coordinates: integers from the model's lowest corner, with a cell of margin all round.
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = m.vx[i], y = m.vy[i], z = m.vz[i];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const X = Math.round(x1 - x0) + 3, Y = Math.round(y1 - y0) + 3, Z = Math.round(z1 - z0) + 3, plane = X * Y;
  const cell = new Int32Array(n), zi = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    cell[i] = (Math.round(m.vy[i] - y0) + 1) * X + Math.round(m.vx[i] - x0) + 1;
    zi[i] = Math.round(m.vz[i] - z0) + 1;
  }
  // The texels slice by slice (a counting sort on z), and an index of three slices at a time: a whole
  // grid would be tens of megabytes for a station, a hash table is several times slower.
  const zs = new Int32Array(Z + 1), order = new Int32Array(n);
  for (let i = 0; i < n; i++) zs[zi[i] + 1]++;
  for (let z = 0; z < Z; z++) zs[z + 1] += zs[z];
  const at = zs.slice(0, Z);
  for (let i = 0; i < n; i++) order[at[zi[i]]++] = i;
  const maps = [new Int32Array(plane).fill(-1), new Int32Array(plane).fill(-1), new Int32Array(plane).fill(-1)];
  const mark = (z: number, on: boolean): void => {
    if (z < 0 || z >= Z) return;
    const mp = maps[z % 3];
    for (let q = zs[z]; q < zs[z + 1]; q++) { const i = order[q]; mp[cell[i]] = on ? i : -1; }
  };
  let ax = m.nx.slice(), ay = m.ny.slice(), az = m.nz.slice(), ao = m.ao.slice();
  for (let pass = 0; pass < 2; pass++) {
    const bx = new Float32Array(n), by = new Float32Array(n), bz = new Float32Array(n), bo = new Float32Array(n);
    mark(0, true);
    mark(1, true);
    for (let z = 1; z < Z - 1; z++) {
      mark(z - 2, false);
      mark(z + 1, true);
      const below = maps[(z - 1) % 3], mid = maps[z % 3], above = maps[(z + 1) % 3];
      for (let q = zs[z]; q < zs[z + 1]; q++) {
        const i = order[q], c0 = cell[i], ix = ax[i], iy = ay[i], iz = az[i];
        let sx = 0, sy = 0, sz = 0, so = 0, c = 0;
        for (let k = 0; k < 3; k++) {
          const mp = k === 0 ? below : k === 1 ? mid : above;
          for (let dy = -X; dy <= X; dy += X) for (let dx = -1; dx <= 1; dx++) {
            const j = mp[c0 + dy + dx];
            // (Only neighbours facing much the same way: a sharp edge stays sharp.)
            if (j < 0 || ix * ax[j] + iy * ay[j] + iz * az[j] < 0.2) continue;
            sx += ax[j]; sy += ay[j]; sz += az[j]; so += ao[j]; c++;
          }
        }
        const l = Math.hypot(sx, sy, sz) || 1;
        bx[i] = sx / l; by[i] = sy / l; bz[i] = sz / l; bo[i] = c ? so / c : ao[i];
      }
    }
    for (const mp of maps) mp.fill(-1);
    ax = bx; ay = by; az = bz; ao = bo;
  }
  s = { nx: ax, ny: ay, nz: az, ao };
  smoothCache.set(m, s);
  return s;
}

// ---- passes -------------------------------------------------------------------------------------

const INK = hex(PAL.ink);

/**
 * Ink: the outline pass at every size (the shipped one leaves small and distant objects bare), plus a
 * crease wherever an object's own surface jumps in depth (one spike in front of another, a deck over a
 * hull), so a large model reads as shapes and not a field of texels.
 */
export function inkPass(fb: FrameBuffer, cam: Camera): void {
  const W = fb.width, H = fb.height, color = fb.color, depth = fb.depth, ids = fb.ids;
  // A crease is a jump of more than a few texels' worth at that depth (scale: world units per pixel there).
  const k = cam.k, iz = 1 / cam.zoom, crease = look.crease;
  /** Should this pixel be inked against neighbour n? */
  const test = (n: number, my: number, md: number): boolean => {
    const nid = ids[n];
    if (nid === 0) return false;
    const nd = depth[n];
    if (nid !== my) return nd < md - 2;
    // The same object: a crease where this pixel is the far side of a real overlap (many pixels' worth of
    // depth: the layers of a sprite stack step by a texel, and inking those strokes every flat plate).
    return crease && md - nd > 30 * (1 + k * nd) * iz + 0.08 * (nd > 0 ? nd : -nd);
  };
  for (let y = 1; y < H - 1; y++) {
    let idx = y * W + 1;
    for (let x = 1; x < W - 1; x++, idx++) {
      const my = ids[idx], md = depth[idx];
      let n = -1;
      if (test(idx - 1, my, md)) n = idx - 1;
      else if (test(idx + 1, my, md)) n = idx + 1;
      else if (test(idx - W, my, md)) n = idx - W;
      else if (test(idx + W, my, md)) n = idx + W;
      if (n < 0) continue;
      color[idx] = INK;
      // (Mark it drawn so the sky pass leaves the outline alone.)
      if (md === Infinity) depth[idx] = depth[n] + 1;
    }
  }
}

/**
 * Pinholes: splatted texels leave the odd pixel of a hull uncovered (rounding, and the level of detail that
 * skips texels on a distant hull), the sky shows through, and the outline pass then inks it black: a
 * speckle of dark dots over big ships. A background pixel with the same object on both sides (left and
 * right, or above and below) takes the nearer side's colour, depth and id. Run after the sprite stacks,
 * before anything else is drawn.
 */
export function fillPass(fb: FrameBuffer): void {
  const W = fb.width, H = fb.height, color = fb.color, depth = fb.depth, ids = fb.ids;
  for (let y = 1; y < H - 1; y++) {
    let i = y * W + 1;
    for (let x = 1; x < W - 1; x++, i++) {
      if (ids[i] !== 0) continue;
      const l = ids[i - 1];
      let from = -1;
      if (l !== 0 && l === ids[i + 1]) from = depth[i - 1] <= depth[i + 1] ? i - 1 : i + 1;
      else {
        const u = ids[i - W];
        if (u !== 0 && u === ids[i + W]) from = depth[i - W] <= depth[i + W] ? i - W : i + W;
      }
      if (from < 0 || depth[from] >= depth[i]) continue;
      color[i] = color[from]; depth[i] = depth[from]; ids[i] = ids[from];
    }
  }
}

const VOID = PAL.void;

/**
 * The open sky (stars, nebulae, glow: whatever left the depth at its clear value) dimmed toward the void, so
 * the objects in front stand out. Planets (drawn at PlanetRenderer.BG_DEPTH) keep their light: dimmed
 * with the sky, they went grey. Run after the sky and stars and before the sun: the star and its glare
 * keep their strength.
 */
export function fogPass(fb: FrameBuffer, amount: number): void {
  if (amount <= 0) return;
  const color = fb.color, depth = fb.depth, ids = fb.ids;
  const k = Math.round((1 - amount) * 256);
  const vr = ((VOID >> 16) & 255) * (256 - k), vg = ((VOID >> 8) & 255) * (256 - k), vb = (VOID & 255) * (256 - k);
  for (let i = 0; i < color.length; i++) {
    if (ids[i] !== 0 || depth[i] !== Infinity) continue;
    const c = color[i];
    color[i] = 0xff000000 | ((((c >> 16) & 255) * k + vb) >> 8) << 16 | ((((c >> 8) & 255) * k + vg) >> 8) << 8 | (((c & 255) * k + vr) >> 8);
  }
}
