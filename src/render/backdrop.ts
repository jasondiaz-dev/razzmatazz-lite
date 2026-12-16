/**
 * Deep-space backdrop: a procedural nebula skybox, a starfield in depth, and
 * world-anchored space dust. The sector's star is drawn by sun.ts.
 *
 * The sky is drawn with a "background camera" that shares the real camera's
 * orientation but never goes narrower than a 40-degree field of view. In
 * perspective views it matches the scene exactly; in orthographic views (where
 * every pixel's ray points the same way and a skybox could not exist) it still
 * shows a patch of sky. Because it follows yaw and pitch, the sky sweeps
 * continuously during view transitions. The sky fills only pixels nothing else
 * covered, and never writes depth.
 *
 * The stars come in two kinds. A sparse far field sits on the celestial sphere,
 * evenly over the whole sky, and never moves. In front of it are three layers of
 * nearer stars, each a cloud wrapped around the camera with its own depth scale:
 * flying across the sector slides the near layer quickly, the middle one slowly
 * and the far one barely, which is what gives the sky its depth.
 */
import type { Camera } from './camera';
import type { FrameBuffer } from './framebuffer';
import { CubeMap } from './cubemap';
import { Noise3D, mulberry32 } from '../core/noise';
import { DEG } from '../core/math';
import { hex, mix } from './color';
import { worldBeat } from './worldBeat';
import { look, skyDither } from './look';

/** Steps of sky hue and of sky brightness in the colour table. */
const HUES = 16, LEVELS = 64;

const MIN_FOV = 40 * DEG;

/**
 * Perspective factor of the background camera: the real one in wide perspective
 * views, a virtual 40-degree lens in narrow or orthographic ones.
 */
export function backgroundK(cam: Camera): number {
  return (2 * cam.zoom * Math.tan(Math.max(cam.fov, MIN_FOV) / 2)) / cam.H;
}

/**
 * The drifting star layers: `cell` is the world distance over which a layer's cloud
 * repeats (stars in it sit up to half that far from the camera), `count` how many
 * stars the whole cloud holds (a few dozen of them are on screen at a time).
 */
const STAR_LAYERS = [
  { cell: 5200, count: 2000 },
  { cell: 15000, count: 2300 },
  { cell: 46000, count: 2600 },
];
/** Stars closer than this fraction of a layer's cell are not drawn (nothing whips past the canopy). */
const STAR_NEAR = 0.07;

export class Backdrop {
  private dens: CubeMap;
  private hue: CubeMap;
  /**
   * Sky colours: HUES steps of hue (blended between the sector's palettes, not dithered between
   * them) by LEVELS steps of brightness, fine enough that the dither only has to hide small steps.
   */
  private lut = new Uint32Array(HUES * LEVELS);
  /** One row's cloud density and hue, read every few pixels (drawSky). */
  private rowD = new Float32Array(0);
  private rowH = new Float32Array(0);
  private starDir: Float32Array;
  private starCol: Uint32Array;
  private starMag: Uint8Array;
  /** Drifting stars: position in the layer's unit cube, its layer, and its tint. */
  private nearPos: Float32Array;
  private nearLayer: Uint8Array;
  private nearCol: Uint32Array;
  // Per-frame background camera.
  private kbg = 0;

  /**
   * @param seed  sky noise seed
   * @param _sun  the sector's sun (drawn by SunFx in sun.ts; the parameter stays so callers need not change)
   * @param hues  four [dark, mid, bright] nebula ramps (0xRRGGBB) for this sector's sky
   */
  constructor(seed: number, _sun: { travel: [number, number, number]; disc: number; corona: number; blackHole?: boolean }, hues: number[][]) {
    const n = new Noise3D(seed);
    const n2 = new Noise3D(seed + 9);
    // Galactic plane: stars and gas concentrate in a band across the sky.
    const gl = Math.hypot(0.62, -0.74, 0.25);
    const gx = 0.62 / gl, gy = -0.74 / gl, gz = 0.25 / gl;
    this.dens = new CubeMap(128, (x, y, z) => {
      const p = x * gx + y * gy + z * gz;
      const band = Math.exp(-(p * p) / 0.05);
      const f = n.fbm(x * 2.1, y * 2.1, z * 2.1, 5) * 0.5 + 0.5;
      const w = n.fbm(x * 6 + 7, y * 6 - 3, z * 6 + 1, 3) * 0.5 + 0.5;
      return Math.max(0, Math.min(1, ((f * 0.85 + w * 0.3) * (0.42 + 0.9 * band) - 0.24) * 1.3));
    });
    this.hue = new CubeMap(48, (x, y, z) => n2.fbm(x * 1.4 + 20, y * 1.4, z * 1.4, 3) * 0.75 + 0.5);

    const voidC = hex(0x05060f);
    const ramp = (p: number, i: number): number => {
      const stops = [voidC, ...hues[p % hues.length].map(hex)];
      const t = (i / (LEVELS - 1)) * (stops.length - 1);
      const s = Math.min(stops.length - 2, Math.floor(t));
      return mix(stops[s], stops[s + 1], t - s);
    };
    for (let h = 0; h < HUES; h++) {
      const q = (h / (HUES - 1)) * 3, p = Math.min(2, Math.floor(q));
      for (let i = 0; i < LEVELS; i++) this.lut[h * LEVELS + i] = mix(ramp(p, i), ramp(p + 1, i), q - p);
    }

    // The far field: evenly over the whole sphere, mostly faint.
    const N = 3600;
    const rnd = mulberry32(seed + 3);
    this.starDir = new Float32Array(N * 3);
    this.starCol = new Uint32Array(N);
    this.starMag = new Uint8Array(N);
    const tints = [0xffffff, 0xffffff, 0xcfe0ff, 0xfff1c8, 0xffcf9a, 0xff9e86, 0xa8c4ff].map(hex);
    for (let i = 0; i < N; i++) {
      let x: number, y: number, z: number, l: number;
      for (;;) {
        x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1;
        l = Math.hypot(x, y, z);
        if (l > 0.05 && l <= 1) break;
      }
      this.starDir[i * 3] = x / l;
      this.starDir[i * 3 + 1] = y / l;
      this.starDir[i * 3 + 2] = z / l;
      const r = rnd();
      this.starMag[i] = r < 0.012 ? 0 : r < 0.12 ? 1 : 2;
      const base = tints[Math.floor(rnd() * tints.length)];
      this.starCol[i] = this.starMag[i] === 2 ? mix(base, voidC, 0.5 + rnd() * 0.3) : base;
    }
    // The drifting layers: each star a point in its layer's unit cube.
    const M = STAR_LAYERS.reduce((n, l) => n + l.count, 0);
    this.nearPos = new Float32Array(M * 3);
    this.nearLayer = new Uint8Array(M);
    this.nearCol = new Uint32Array(M);
    let k = 0;
    STAR_LAYERS.forEach((layer, li) => {
      for (let i = 0; i < layer.count; i++, k++) {
        this.nearPos[k * 3] = rnd();
        this.nearPos[k * 3 + 1] = rnd();
        this.nearPos[k * 3 + 2] = rnd();
        this.nearLayer[k] = li;
        this.nearCol[k] = tints[Math.floor(rnd() * tints.length)];
      }
    });
  }

  /** Set up the background camera for this frame. */
  begin(cam: Camera): void {
    this.kbg = backgroundK(cam);
  }

  /** Fill every still-empty pixel with the nebula sky. */
  drawSky(fb: FrameBuffer, cam: Camera): void {
    const W = fb.width, H = fb.height;
    const color = fb.color, depth = fb.depth;
    const kb = this.kbg, zoom = cam.zoom;
    const dens = this.dens, hue = this.hue, lut = this.lut, dither = skyDither();
    const sx = (kb * cam.rx) / zoom, sy = (kb * cam.ry) / zoom, sz = (kb * cam.rz) / zoom;
    // The clouds change slowly across the screen: read them every STEP pixels along a row and
    // interpolate between (a quarter of the lookups, and no visible difference).
    const STEP = 4, nk = Math.ceil(W / STEP) + 1;
    if (this.rowD.length < nk) { this.rowD = new Float32Array(nk); this.rowH = new Float32Array(nk); }
    const rowD = this.rowD, rowH = this.rowH;
    const dScale = (LEVELS - 1) / 255 * (1 + worldBeat.bar * 0.045), hScale = (HUES - 1) / 255;
    for (let py = 0; py < H; py++) {
      const b = -(py + 0.5 - cam.cy) / zoom;
      const a0 = (0.5 - cam.cx) / zoom;
      const dx0 = cam.fx + kb * (a0 * cam.rx + b * cam.ux);
      const dy0 = cam.fy + kb * (a0 * cam.ry + b * cam.uy);
      const dz0 = cam.fz + kb * b * cam.uz + kb * a0 * cam.rz;
      const brow = (py & 3) << 2;
      const row = py * W;
      // Skip the lookups for rows the scene covers completely.
      let open = false;
      for (let px = 0; px < W; px += 3) if (depth[row + px] === Infinity) { open = true; break; }
      if (!open) for (let px = 1; px < W; px += 3) if (depth[row + px] === Infinity) { open = true; break; }
      if (!open) for (let px = 2; px < W; px += 3) if (depth[row + px] === Infinity) { open = true; break; }
      if (!open) continue;
      for (let k = 0; k < nk; k++) {
        const t = Math.min(k * STEP, W - 1);
        const ddx = dx0 + t * sx, ddy = dy0 + t * sy, ddz = dz0 + t * sz;
        rowD[k] = dens.sampleSmooth(ddx, ddy, ddz) * dScale;
        rowH[k] = hue.sample(ddx, ddy, ddz) * hScale;
      }
      let idx = row;
      for (let px = 0; px < W; px++, idx++) {
        if (depth[idx] !== Infinity) continue;
        const k = (px / STEP) | 0, f = (px - k * STEP) / STEP;
        const th = dither[brow | (px & 3)];
        const hv = rowH[k] + (rowH[k + 1] - rowH[k]) * f + (th - 0.5) * 0.5;
        const hp = hv < 0 ? 0 : hv > HUES - 1 ? HUES - 1 : hv | 0;
        let lv = rowD[k] + (rowD[k + 1] - rowD[k]) * f + th - 0.5;
        lv = lv < 0 ? 0 : lv > LEVELS - 1 ? LEVELS - 1 : lv | 0;
        color[idx] = lut[hp * LEVELS + lv];
      }
    }
  }

  /**
   * The nebula's dithered color in direction (dx, dy, dz), as drawSky would put it at pixel
   * (px, py), without stars. The black hole's lens (sun.ts) reads bent sky from here when the
   * light it needs comes from off the screen or from behind something.
   */
  sample(dx: number, dy: number, dz: number, px: number, py: number): number {
    const th = skyDither()[((py & 3) << 2) | (px & 3)];
    const hv = this.hue.sample(dx, dy, dz) * ((HUES - 1) / 255) + (th - 0.5) * 0.5;
    const hp = hv < 0 ? 0 : hv > HUES - 1 ? HUES - 1 : hv | 0;
    let lv = this.dens.sampleSmooth(dx, dy, dz) * ((LEVELS - 1) / 255) * (1 + worldBeat.bar * 0.045) + th - 0.5;
    lv = lv < 0 ? 0 : lv > LEVELS - 1 ? LEVELS - 1 : lv | 0;
    return this.lut[hp * LEVELS + lv];
  }

  /** The far stars and the drifting layers, on sky pixels only. */
  drawStars(fb: FrameBuffer, cam: Camera, time: number): void {
    const W = fb.width, H = fb.height;
    const color = fb.color, depth = fb.depth;
    const f = cam.zoom / this.kbg;
    const dirs = this.starDir, cols = this.starCol, mags = this.starMag;
    const N = cols.length;
    // A wide lens packs more sky into each pixel at the middle of the picture than at its
    // edges, which makes the stars look bunched in the centre. Each star has a fixed rank;
    // one is shown only where the lens leaves room for it (cos^3 of its angle off the view
    // axis, relative to the screen's edge), fading in as it gets there, so the stars are
    // spread evenly over the screen.
    const edge = 1 / Math.sqrt(1 + ((W * 0.5) / f) ** 2);
    const edge3 = edge * edge * edge;
    const dimTo = 0xff0a0a14;
    const downbeat = worldBeat.bar;
    /** 0..1: how much of star `i` shows at cosine `ct` off the view axis. */
    const share = (i: number, ct: number): number => {
      const room = Math.min(1, edge3 / (ct * ct * ct));
      const rank = (i * 0.6180339887) % 1;
      return Math.min(1, (room - rank) * 8);
    };
    const put = (x: number, y: number, c: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = y * W + x;
      if (depth[i] === Infinity) color[i] = c;
    };
    for (let i = 0; i < N; i++) {
      const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2];
      const zc = x * cam.fx + y * cam.fy + z * cam.fz;
      if (zc <= 0.05) continue;
      const px = Math.floor(cam.cx + (f * (x * cam.rx + y * cam.ry + z * cam.rz)) / zc);
      const py = Math.floor(cam.cy - (f * (x * cam.ux + y * cam.uy + z * cam.uz)) / zc);
      if (px < -2 || py < -2 || px > W + 1 || py > H + 1) continue;
      const a = share(i, zc);
      if (a <= 0) continue;
      const m = mags[i];
      const star = downbeat > 0 && m < 2 ? mix(cols[i], 0xffffffff, downbeat * (m === 0 ? 0.18 : 0.1)) : cols[i];
      const c = a < 1 ? mix(star, dimTo, 1 - a) : star;
      if (m === 0) {
        // Bright star: a crisp plus with a twinkling halo.
        put(px, py, c);
        const tw = Math.sin(time * 3 + i) > -0.2;
        const g = mix(c, dimTo, 0.5 - downbeat * 0.12);
        if (tw) { put(px - 1, py, g); put(px + 1, py, g); put(px, py - 1, g); put(px, py + 1, g); }
      } else if (m === 1) {
        put(px, py, Math.sin(time * 2.3 + i * 1.7) > 0.85 ? mix(c, 0xff0a0a14, 0.4) : c);
      } else {
        put(px, py, c);
      }
    }
    // The drifting layers: each star sits where its cloud, wrapped around the camera, puts it.
    const np = this.nearPos, nl = this.nearLayer, nc = this.nearCol;
    const dim = dimTo;
    for (let i = 0; i < nc.length; i++) {
      const inv = 1 / STAR_LAYERS[nl[i]].cell;
      // Offset from the camera in cells, wrapped into [-0.5, 0.5).
      let x = np[i * 3] - cam.tx * inv, y = np[i * 3 + 1] - cam.ty * inv, z = np[i * 3 + 2] - cam.tz * inv;
      x -= Math.floor(x + 0.5); y -= Math.floor(y + 0.5); z -= Math.floor(z + 0.5);
      const zc = x * cam.fx + y * cam.fy + z * cam.fz;
      if (zc <= 0.01) continue;
      const d2 = x * x + y * y + z * z;
      // Only the ball inside the cube, so the cloud is equally thick in every direction.
      if (d2 > 0.25 || d2 < STAR_NEAR * STAR_NEAR) continue;
      const px = Math.floor(cam.cx + (f * (x * cam.rx + y * cam.ry + z * cam.rz)) / zc);
      const py = Math.floor(cam.cy - (f * (x * cam.ux + y * cam.uy + z * cam.uz)) / zc);
      if (px < -2 || py < -2 || px > W + 1 || py > H + 1) continue;
      const d = Math.sqrt(d2);
      const a = share(i, zc / d);
      if (a <= 0) continue;
      const c = a < 1 ? mix(nc[i], dimTo, 1 - a) : nc[i];
      if (d > 0.4) {
        // Fading out toward the edge of the cloud, where stars wrap round to the other side.
        put(px, py, mix(c, dim, 0.35 + (d - 0.4) * 6));
      } else if (d < 0.17) {
        // The nearest ones are the brightest: a plus with a soft halo.
        put(px, py, c);
        const g = mix(c, dim, 0.55);
        put(px - 1, py, g); put(px + 1, py, g); put(px, py - 1, g); put(px, py + 1, g);
      } else {
        put(px, py, d < 0.28 ? c : mix(c, dim, 0.3));
      }
    }
  }
}

/** Specks of dust around the camera target: world-anchored, so they stream past and show speed. */
export class SpaceDust {
  private pts: Float32Array;
  private readonly bx = 760;
  private readonly by = 760;
  private readonly bz = 300;

  constructor(seed: number, count = 420) {
    const rnd = mulberry32(seed);
    this.pts = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.pts[i * 3] = rnd() * this.bx;
      this.pts[i * 3 + 1] = rnd() * this.by;
      this.pts[i * 3 + 2] = rnd() * this.bz;
    }
  }

  /**
   * `streak` (0..1) and the ship's velocity (world units a second) draw each speck as a short line trailing back
   * along the motion: the boost's speed lines (main.ts). 0 draws plain specks, exactly as before.
   */
  draw(fb: FrameBuffer, cam: Camera, streak = 0, vx = 0, vy = 0): void {
    const W = fb.width, H = fb.height;
    const color = fb.color, depth = fb.depth;
    const { bx, by, bz } = this;
    const lines = streak > 0.02;
    const c0 = lines ? mix(hex(0x8a93b8), hex(0xffffff), 0.5 * streak) : hex(0x8a93b8), c1 = hex(0x4a5070);
    // (How far back a trail reaches: a fraction of a second of the ship's own travel, in world units.)
    const tx = -vx * 0.075 * streak, ty = -vy * 0.075 * streak;
    const ox = cam.tx - bx / 2, oy = cam.ty - by / 2, oz = -bz / 2;
    for (let i = 0; i < this.pts.length; i += 3) {
      // (Only a share of the specks: render/look.ts.)
      if (look.dust < 1 && ((i / 3) * 0.6180339887) % 1 >= look.dust) continue;
      const x = ox + ((((this.pts[i] - ox) % bx) + bx) % bx);
      const y = oy + ((((this.pts[i + 1] - oy) % by) + by) % by);
      const z = oz + this.pts[i + 2];
      const dx = x - cam.tx, dy = y - cam.ty, dz = z - cam.tz;
      const zc = dx * cam.fx + dy * cam.fy + dz * cam.fz;
      const w = 1 + cam.k * zc;
      if (w < cam.nearW * 4) continue;
      const iw = 1 / w;
      const px = Math.floor(cam.cx + cam.zoom * (dx * cam.rx + dy * cam.ry + dz * cam.rz) * iw);
      const py = Math.floor(cam.cy - cam.zoom * (dx * cam.ux + dy * cam.uy + dz * cam.uz) * iw);
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      const idx = py * W + px;
      if (zc < depth[idx]) {
        color[idx] = iw > 1.4 ? c0 : c1;
        depth[idx] = zc;
      }
      if (!lines) continue;
      // The trail: the speck's place a moment ago, joined to it, dimming toward the tail.
      const w2 = 1 + cam.k * (zc + tx * cam.fx + ty * cam.fy);
      if (w2 < cam.nearW * 4) continue;
      const i2 = 1 / w2;
      const qx = cam.cx + cam.zoom * ((dx + tx) * cam.rx + (dy + ty) * cam.ry + dz * cam.rz) * i2;
      const qy = cam.cy - cam.zoom * ((dx + tx) * cam.ux + (dy + ty) * cam.uy + dz * cam.uz) * i2;
      const hx = cam.cx + cam.zoom * (dx * cam.rx + dy * cam.ry + dz * cam.rz) * iw, hy = cam.cy - cam.zoom * (dx * cam.ux + dy * cam.uy + dz * cam.uz) * iw;
      const n = Math.min(16, Math.ceil(Math.max(Math.abs(qx - hx), Math.abs(qy - hy))));
      for (let k = 1; k <= n; k++) {
        const f = k / n, lx = Math.floor(hx + (qx - hx) * f), ly = Math.floor(hy + (qy - hy) * f);
        if (lx < 0 || ly < 0 || lx >= W || ly >= H) break;
        const li = ly * W + lx;
        if (zc < depth[li]) { color[li] = mix(c0, c1, f); depth[li] = zc; }
      }
    }
  }
}
