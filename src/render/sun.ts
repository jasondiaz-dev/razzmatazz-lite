/**
 * The sector's star, after the original game's SunDisc: a churning disc with a
 * limb, a breathing corona, a long anamorphic streak, a four-point glint and a
 * chain of lens ghosts thrown back through the middle of the frame. In The Maw it
 * is a black hole instead: a pure black horizon, a thin photon ring, a tilted,
 * swirling accretion disc whose far side is lensed up over the top of the hole and
 * down under it, and a sky bent into arcs around it.
 *
 * The star is a real place. It sits a fixed distance from the middle of the
 * sector, on the bearing the sector's sunlight comes from, and the direction to it
 * is measured from the camera every frame: crossing the sector slides it a few
 * degrees against the fixed starfield, and its size follows 1/distance damped by a
 * square root (a sixth to a third bigger from one end of the sector to the other).
 * It is projected with the backdrop's background camera, so it stays locked to
 * the stars around it in every view.
 *
 * Elevation is the one thing not taken from the light. Sunlight in every sector
 * arrives from 33 to 56 degrees overhead, where no view in the game ever looks
 * (the original hit the same wall and moved its star to the plane). The star keeps
 * the light's compass bearing, which is the half a pilot can read off the lit side
 * of a hull, and sits a little below the flight plane among the planets, where the
 * isometric, third-person and cockpit views can all see it.
 *
 * Two passes. The body is part of the sky and appears only where nothing nearer
 * was drawn. The glare (corona, streak, glint, ghosts) is lens light, so it goes
 * over the finished picture without a depth test, and its strength follows how
 * much of the body is actually in view: slip behind a station and it dies away.
 * HDR bloom becomes additive colour in a few ordered-dither bands.
 */
import type { Camera } from './camera';
import type { FrameBuffer } from './framebuffer';
import { backgroundK, type Backdrop } from './backdrop';
import { CubeMap } from './cubemap';
import { Noise3D } from '../core/noise';
import { BAYER4, DEG, TAU } from '../core/math';
import { hex } from './color';
import { look } from './look';
import { SECTOR, SECTORS, SPREAD } from '../world/sector';

/**
 * One sector's star, ported from the original SectorCatalog. Sizes are in the original's
 * flare-plane units (1 unit = 1/392 radian, a frame about 204 units tall); colours are the
 * additive colour at full strength (0xRRGGBB), taken from the original's HDR values.
 */
interface StarSpec {
  /** Distance from the middle of the sector (the original's, scaled to the smaller sectors). */
  dist: number;
  /** Elevation above the flight plane in degrees (negative: below it). */
  elev: number;
  disc: number;
  corona: number;
  streak: number;
  streakThick: number;
  glint: number;
  glintThick: number;
  /** Surface ramp, darkest limb to white-hot centre. */
  ramp: number[];
  coronaCol: number;
  streakCol: number;
  glintCol: number;
  /** Corona strength at the limb (the original's HDR corona peak). */
  coronaGain: number;
  /** Surface: limb darkening, granulation scale, contrast and churn speed, starspot cover (0 = none). */
  limb: number;
  cells: number;
  contrast: number;
  churn: number;
  spots: number;
  hole?: boolean;
}

/** World distances are the original's times 0.512: its 16,000-unit play radius against this game's 8,192. */
const SPECS: StarSpec[] = [
  // Origin Reach: the yellow reference star.
  {
    dist: 46000, elev: -11, disc: 26, corona: 210, streak: 700, streakThick: 22, glint: 210, glintThick: 15,
    ramp: [0xa8400e, 0xd8681a, 0xf49a30, 0xffc45a, 0xffe090, 0xfff2c8, 0xfffcf0],
    coronaCol: 0xffa04c, streakCol: 0xcc995c, glintCol: 0x9e8056, coronaGain: 1.45,
    limb: 0.62, cells: 5.5, contrast: 0.5, churn: 0.05, spots: 0.1,
  },
  // Ember Reach: a red giant, huge and soft; the corona does the work.
  {
    dist: 31700, elev: -9, disc: 74, corona: 430, streak: 520, streakThick: 30, glint: 150, glintThick: 18,
    ramp: [0x4a0a08, 0x7a160c, 0xa82a10, 0xd24818, 0xf06e24, 0xff9a40, 0xffc070],
    coronaCol: 0xff5220, streakCol: 0xb84721, glintCol: 0x80331a, coronaGain: 1.3,
    limb: 0.78, cells: 2.6, contrast: 0.9, churn: 0.025, spots: 0,
  },
  // Azure Spur: blue-white, small, hard, the brightest sky in the game, the longest streak.
  {
    dist: 65500, elev: -5, disc: 16, corona: 150, streak: 980, streakThick: 17, glint: 320, glintThick: 12,
    ramp: [0x5a7ad8, 0x88a8f4, 0xb4ccff, 0xd8e6ff, 0xeef5ff, 0xfafcff, 0xffffff],
    coronaCol: 0x7ca8ff, streakCol: 0x85b8ff, glintCol: 0x7099db, coronaGain: 1.6,
    limb: 0.38, cells: 9, contrast: 0.25, churn: 0.08, spots: 0,
  },
  // Cinder Veil: a red dwarf, small and dim, spotted and restless.
  {
    dist: 53200, elev: -10, disc: 13, corona: 96, streak: 300, streakThick: 14, glint: 96, glintThick: 10,
    ramp: [0x400a0a, 0x6e1610, 0x9a2816, 0xc8401e, 0xec622a, 0xff8c48, 0xffb478],
    coronaCol: 0xb83d1f, streakCol: 0x7a3018, glintCol: 0x5a2414, coronaGain: 1.1,
    limb: 0.7, cells: 4, contrast: 0.6, churn: 0.07, spots: 0.22,
  },
  // The Maw: a black hole. `disc` is the horizon's diameter, the ramp the accretion disc from
  // cool rim to white-hot inner edge, the corona its faint scattered glow. Its light is spread
  // over the whole disc rather than a point, so it throws no streak or glint.
  {
    dist: 37900, elev: -11, disc: 34, corona: 230, streak: 0, streakThick: 0, glint: 0, glintThick: 0,
    ramp: [0x4a140c, 0x8a2c14, 0xc8501e, 0xf07c30, 0xffa850, 0xffcc80, 0xffe8b8, 0xfff6e4, 0xffffff],
    coronaCol: 0xb08a5c, streakCol: 0, glintCol: 0, coronaGain: 1,
    limb: 0, cells: 0, contrast: 0, churn: 0, spots: 0, hole: true,
  },
];

/** Flare-plane units to radians. */
const UNIT = 1 / 392;
/** On-screen scale of the star's own parts against the original's (its frame was half as tall in degrees). */
const BODY_SCALE = 1.45;
/** The black hole is drawn bigger still: it is the sector's centrepiece. */
const HOLE_SCALE = 2.6;
/** Lens ghosts and streaks: the same plane units, scaled like the body. */
const FLARE_SCALE = 1.3;
/** Beyond this cosine off the view axis nothing is drawn (the original's ~76 degrees). */
const MIN_AXIS = 0.25;

/** One element of the ghost chain: `along` runs from the screen centre (0) to the star (1). */
interface Ghost {
  along: number;
  size: number;
  rgb: [number, number, number];
  shape: 0 | 1 | 2;
}
const DISC = 0, RING = 1, HEX = 2;
/** The original's chain, warm and cool alternating, discs mixed with rings and a couple of six-bladed iris shapes. */
const GHOSTS: Ghost[] = [
  { along: 1.3, size: 46, rgb: [0.045, 0.058, 0.085], shape: RING },
  { along: 0.62, size: 13, rgb: [0.13, 0.085, 0.035], shape: DISC },
  { along: 0.26, size: 25, rgb: [0.035, 0.065, 0.08], shape: RING },
  { along: -0.3, size: 9, rgb: [0.1, 0.04, 0.085], shape: HEX },
  { along: -0.58, size: 32, rgb: [0.03, 0.06, 0.075], shape: RING },
  { along: -0.94, size: 17, rgb: [0.12, 0.075, 0.03], shape: HEX },
  { along: -1.4, size: 55, rgb: [0.055, 0.035, 0.02], shape: RING },
];
/** Ghosts are faint additive glass reflections; this lifts the original's tints into what eight bits can show. */
const GHOST_GAIN = 3.4;

/** Black hole shape, in horizon radii: accretion disc edges, lensing strength, how far the sky bends. */
const DISC_IN = 1.55;
const DISC_OUT = 4.7;
const DISC_LENS = 0.72;
const SKY_EINSTEIN = 2.6;
const SKY_FULL = 2.9;
const SKY_LENS = 5.6;
/** The bent patch of sky is never wider than this many pixels across its radius (the wide views draw the hole big). */
const SKY_LENS_PX = 150;
/** The accretion disc's plane in the world: nearly the flight plane, tipped a little. */
const HOLE_AXIS = (() => {
  const x = 0.16, y = -0.09, z = 1, l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
})();

/** Polynomial atan2, good to a few thousandths of a radian. */
function atan2f(y: number, x: number): number {
  const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
  const a = (ax < ay ? ax : ay) / ((ax > ay ? ax : ay) + 1e-12);
  const s = a * a;
  let r = ((-0.0464964749 * s + 0.15931422) * s - 0.327622764) * s * a + a;
  if (ay > ax) r = 1.5707963 - r;
  if (x < 0) r = 3.1415927 - r;
  return y < 0 ? -r : r;
}

/** Add an RGB triple to a packed pixel, saturating each channel (the look of light piling up). */
function addPx(color: Uint32Array, i: number, r: number, g: number, b: number): void {
  const c = color[i];
  let R = (c & 255) + r, G = ((c >> 8) & 255) + g, B = ((c >> 16) & 255) + b;
  if (R > 255) R = 255;
  if (G > 255) G = 255;
  if (B > 255) B = 255;
  color[i] = (0xff000000 | (B << 16) | (G << 8) | R) >>> 0;
}

/** Glow bands: band n of an additive element adds n/BANDS of its full colour. */
const BANDS = 6;
/** The corona's bands are finer, so its faint outer reaches are a tint rather than a screen of dots. */
const CORONA_BANDS = 10;
/** The corona never reaches further than this many pixels (the red giant's would swamp the narrow views). */
const CORONA_PX = 150;

/**
 * One per sector. In the frame:
 *
 *   backdrop.drawSky(fb, cam); backdrop.drawStars(fb, cam, t);
 *   sun.drawBody(fb, cam, t);   // the sky's last word: disc / black hole, empty pixels only
 *   sun.drawGlare(fb, cam, t);  // after everything 3D, before the warp effect and the HUD
 */
export class SunFx {
  private spec: StarSpec;
  private sky: Backdrop | null;
  /** The star's world position. */
  private px: number;
  private py: number;
  private pz: number;
  private surface: CubeMap | null = null;
  private ramp: Uint32Array;
  /** Additive colours per element: [r, g, b] at full strength. */
  private corona: number[];
  private streak: number[];
  private glint: number[];
  /** Accretion disc swirl texture: [radius 0..31][angle 0..255] -> 0..1. */
  private swirl: Float32Array | null = null;
  /** Corona streamers for the current frame, by pseudo-angle bin. */
  private rays = new Float32Array(64);
  /** Pixels the black hole's lens reads from (the sky as it was before the hole bent it). */
  private copy = new Uint32Array(0);

  // Where the star is this frame (filled by `locate`).
  private sx = 0;
  private sy = 0;
  /** Cosine of the star's angle off the view axis. */
  private axis = 0;
  /** Pixels per flare-plane unit for the parts that swell with distance, and for the lens flare. */
  private bodyPx = 0;
  private flarePx = 0;
  /** Direction to the star (unit). */
  private dx = 0;
  private dy = 0;
  private dz = 0;
  // Visibility of the body, smoothed over time.
  private vis = 1;
  private visTime = -1e9;

  /**
   * @param sectorIndex  which sector's star (index into SECTORS)
   * @param sky          the sector's backdrop: the black hole's lens samples it for sky it cannot read off the screen
   * @param travel       optional ray direction for a posed gallery scene
   */
  constructor(sectorIndex: number, sky?: Backdrop, travel?: readonly [number, number, number]) {
    const si = Math.max(0, Math.min(SPECS.length - 1, sectorIndex | 0));
    const sun = SECTORS[Math.min(SECTORS.length - 1, si)].sun; // (a surface asks for its parent sector's star)
    this.spec = SPECS[si];
    if (sun.blackHole && !this.spec.hole) this.spec = SPECS[4];
    this.sky = sky ?? null;
    const s = this.spec;
    // Bearing from the light (the star is where the light comes from), elevation from the table.
    const ray = travel ?? sun.travel;
    const lx = -ray[0], ly = -ray[1];
    const hl = Math.hypot(lx, ly) || 1;
    const elev = travel ? Math.atan2(-ray[2], hl) : s.elev * DEG;
    const ce = Math.cos(elev), se = Math.sin(elev);
    // (The star stands off the spread layout as far, for its size, as it did off the first one.)
    const dist = s.dist * SPREAD;
    const center = travel ? 0 : SECTOR / 2;
    this.px = center + (lx / hl) * ce * dist;
    this.py = center + (ly / hl) * ce * dist;
    this.pz = se * dist;
    this.ramp = Uint32Array.from(s.ramp.map(hex));
    const rgb = (h: number) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
    this.corona = rgb(s.coronaCol);
    this.streak = rgb(s.streakCol);
    this.glint = rgb(s.glintCol);
    if (s.hole) this.swirl = buildSwirl(sectorIndex + 991);
    else {
      const n = new Noise3D(4242 + si * 17);
      const f = s.cells;
      this.surface = new CubeMap(64, (x, y, z) => {
        const g = n.fbm(x * f, y * f, z * f, 3, 0.55) * 0.5 + 0.5;
        if (s.spots <= 0) return g;
        const sp = n.fbm(x * 1.3 + 9, y * 1.3, z * 1.3 - 4, 2) * 0.5 + 0.5;
        return sp < s.spots ? g * 0.25 : g;
      });
    }
  }

  /** Measure where the star is from this camera; false when it is too far off the view axis to draw anything. */
  private locate(cam: Camera): boolean {
    let dx = this.px - cam.tx, dy = this.py - cam.ty, dz = this.pz - cam.tz;
    const dist = Math.hypot(dx, dy, dz);
    dx /= dist; dy /= dist; dz /= dist;
    this.dx = dx; this.dy = dy; this.dz = dz;
    const zc = dx * cam.fx + dy * cam.fy + dz * cam.fz;
    this.axis = zc;
    if (zc <= MIN_AXIS) return false;
    const F = cam.zoom / backgroundK(cam);
    let ox = (F * (dx * cam.rx + dy * cam.ry + dz * cam.rz)) / zc;
    let oy = (-F * (dx * cam.ux + dy * cam.uy + dz * cam.uz)) / zc;
    const ol = Math.hypot(ox, oy), max = 4 * F;
    if (ol > max) { ox *= max / ol; oy *= max / ol; }
    this.sx = cam.cx + ox;
    this.sy = cam.cy + oy;
    this.bodyPx = F * UNIT * Math.sqrt((this.spec.dist * SPREAD) / dist) * (this.spec.hole ? HOLE_SCALE : BODY_SCALE);
    this.flarePx = F * UNIT * FLARE_SCALE;
    return true;
  }

  /**
   * Sky pass: the star's disc, or the black hole with its accretion disc and bent sky.
   * Draws only on pixels nothing else covers. Call right after `Backdrop.drawStars`.
   */
  drawBody(fb: FrameBuffer, cam: Camera, time: number): void {
    if (!this.locate(cam)) return;
    if (this.spec.hole) this.drawHole(fb, cam, time);
    else this.drawDisc(fb, time);
  }

  /** The star's disc: limb-darkened, with granulation that churns as two layers turn against each other. */
  private drawDisc(fb: FrameBuffer, time: number): void {
    const s = this.spec, W = fb.width, H = fb.height;
    const R = s.disc * 0.5 * 0.86 * this.bodyPx;
    const cx = this.sx, cy = this.sy;
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(H - 1, Math.ceil(cy + R));
    if (x1 < x0 || y1 < y0) return;
    const color = fb.color, depth = fb.depth, ramp = this.ramp, tex = this.surface!;
    const N = ramp.length - 1;
    const a1 = time * s.churn, a2 = -time * s.churn * 1.7 + 1.3;
    const c1 = Math.cos(a1), s1 = Math.sin(a1), c2 = Math.cos(a2), s2 = Math.sin(a2);
    const iR = 1 / Math.max(R, 0.5);
    const limb = s.limb, con = s.contrast / 255;
    for (let y = y0; y <= y1; y++) {
      const ny = (y + 0.5 - cy) * iR;
      const brow = (y & 3) << 2;
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5 - cx) * iR;
        const r2 = nx * nx + ny * ny;
        if (r2 > 1) continue;
        const i = y * W + x;
        if (depth[i] !== Infinity) continue;
        const mu = Math.sqrt(1 - r2);
        // Two copies of the surface, turning about different axes, summed: it boils rather than spins.
        const g1 = tex.sample(nx * c1 + mu * s1, ny, mu * c1 - nx * s1);
        const g2 = tex.sample(nx, ny * c2 + mu * s2, mu * c2 - ny * s2);
        const lum = (1 - limb * (1 - mu)) * (1 + (g1 + g2 - 255) * con);
        let k = (lum * N + BAYER4[brow | (x & 3)] - 0.35) | 0;
        if (k < 0) k = 0; else if (k > N) k = N;
        color[i] = ramp[k];
      }
    }
  }

  /**
   * The black hole: horizon, photon ring and accretion disc, worked out per pixel around
   * it, and the sky behind it bent by the point-lens law: each sky pixel near the hole shows
   * the sky from a little nearer the hole (from its far side, inside the Einstein ring), so
   * stars smear into arcs around it.
   *
   * The disc is the trick. Its near half is seen directly, a thin band crossing in front of
   * the hole low down; its far half is seen through the lens, which lifts it into an arch
   * over the top and folds a thinner copy under the bottom. Both come from one formula:
   * a pixel at offset t from the centre sees the disc point at t / (1 + c * t.y / |t|^2),
   * with c growing as the disc is seen more edge-on.
   */
  private drawHole(fb: FrameBuffer, cam: Camera, time: number): void {
    const W = fb.width, H = fb.height;
    const Rh = this.spec.disc * 0.5 * this.bodyPx;
    const cx = this.sx, cy = this.sy;
    // How the disc lies on screen: its far side is toward the projection of the face we see.
    const [ax, ay, az] = HOLE_AXIS;
    let nd = ax * this.dx + ay * this.dy + az * this.dz;
    const fl = nd > 0 ? -1 : 1;
    nd = nd < 0 ? -nd : nd;
    let mx = fl * (ax * cam.rx + ay * cam.ry + az * cam.rz), my = fl * (ax * cam.ux + ay * cam.uy + az * cam.uz);
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = 0; my = 1; } else { mx /= ml; my /= ml; }
    const sinE = Math.max(0.09, nd), cosE = Math.sqrt(1 - sinE * sinE);
    const lensC = (DISC_LENS * cosE) / sinE;
    const is = 1 / sinE;

    // How far out the sky bends, in horizon radii, and where the bending starts to ease off.
    const lens = Math.max(SKY_EINSTEIN * 1.15, Math.min(SKY_LENS, SKY_LENS_PX / Rh));
    const full = SKY_FULL * (lens / SKY_LENS);
    const ext = Math.max(DISC_OUT, lens) * Rh;
    const x0 = Math.max(0, Math.floor(cx - ext)), x1 = Math.min(W - 1, Math.ceil(cx + ext));
    const y0 = Math.max(0, Math.floor(cy - ext)), y1 = Math.min(H - 1, Math.ceil(cy + ext));
    if (x1 < x0 || y1 < y0) return;
    const color = fb.color, depth = fb.depth;
    if (this.copy.length !== W * H) this.copy = new Uint32Array(W * H);
    const copy = this.copy;
    // The lens reads the unbent sky from inside its own circle (light reaches a pixel from nearer the hole), but
    // just outside the photon ring from the far side as far out as (E^2/b - b) horizon radii, up to E^2 - 1: the
    // copy reaches that too, else those pixels read a copy of an earlier frame's sky (a dark smear round the ring).
    const reach = Math.max(lens, SKY_EINSTEIN * SKY_EINSTEIN - 1) * Rh;
    const lx0 = Math.max(0, Math.floor(cx - reach)), lx1 = Math.min(W - 1, Math.ceil(cx + reach));
    const ly0 = Math.max(0, Math.floor(cy - reach)), ly1 = Math.min(H - 1, Math.ceil(cy + reach));
    if (lx1 >= lx0) for (let y = ly0; y <= ly1; y++) copy.set(color.subarray(y * W + lx0, y * W + lx1 + 1), y * W + lx0);

    const ramp = this.ramp, N = ramp.length - 1, swirl = this.swirl!;
    const iRh = 1 / Rh;
    const ring = 1 + Math.max(0.035, 1.25 * iRh), ring2 = ring * ring;
    const sky2 = lens * lens, full2 = full * full, e2 = SKY_EINSTEIN * SKY_EINSTEIN;
    const in2 = DISC_IN * DISC_IN, out2 = DISC_OUT * DISC_OUT;
    // Outside these the disc never shows: the arch tops out near 2.4 horizon radii, the band is thin.
    const arch2 = (DISC_OUT * sinE + 2.4) ** 2, bandY = DISC_OUT * sinE * 1.25 + 0.3;
    const spin = time * 0.9;
    const black = 0xff000000 >>> 0;
    const fade = 1 / (DISC_OUT * 0.28), taper = 1 / (sky2 - full2);
    const tap = 0.4 * iRh, squeeze2 = (full + 0.8) * (full + 0.8);

    for (let py = y0; py <= y1; py++) {
      const vy = -(py + 0.5 - cy) * iRh;
      const brow = (py & 3) << 2;
      for (let px = x0; px <= x1; px++) {
        const i = py * W + px;
        if (depth[i] !== Infinity) continue;
        const vx = (px + 0.5 - cx) * iRh;
        const b2 = vx * vx + vy * vy;
        // Disc frame: y toward the far side, x along the disc.
        const y = vx * mx + vy * my;
        const inBand = y < bandY && y > -bandY;
        if (b2 >= sky2 && !inBand) continue;
        const th = BAYER4[brow | (px & 3)];
        if (b2 < arch2 || inBand) {
          const x = vx * my - vy * mx;
          // The disc point this pixel sees: the near side directly, else the far side through the lens.
          let sx = 0, sy = 0, rho2 = -1, far = false;
          if (y < 0) {
            const yy = y * is;
            const r2 = x * x + yy * yy;
            if (r2 >= in2 && r2 <= out2) { sx = x; sy = yy; rho2 = r2; }
          }
          if (rho2 < 0 && b2 >= 1) {
            const den = 1 + (lensC * y) / b2;
            if (den > 1e-4 || den < -1e-4) {
              const bx = x / den, by = y / den;
              if (by > 0) {
                const yy = by * is;
                const r2 = bx * bx + yy * yy;
                if (r2 >= in2 && r2 <= out2) { sx = bx; sy = yy; rho2 = r2; far = true; }
              }
            }
          }
          if (rho2 >= 0) {
            const rho = Math.sqrt(rho2);
            // The cool outer edge thins out into the sky.
            if ((DISC_OUT - rho) * fade >= th) {
              const q = DISC_IN / rho, sq = Math.sqrt(q);
              // Material orbits faster inside (Kepler); the side swinging toward us is brighter.
              const ang = atan2f(sy, sx) - spin * q * sq;
              const ai = ((ang * (256 / TAU) + 4096) | 0) & 255;
              let ri = ((rho - DISC_IN) * (31 / (DISC_OUT - DISC_IN))) | 0;
              if (ri > 31) ri = 31;
              const lum = sq * Math.sqrt(sq) * (1 - 0.55 * (sx / rho)) * (0.55 + 0.75 * swirl[(ri << 8) | ai]) * (far ? (y > 0 ? 0.92 : 0.74) : 1);
              let k = (lum * N * 1.05 + th - 0.3) | 0;
              if (k < 0) k = 0; else if (k > N) k = N;
              color[i] = ramp[k];
              continue;
            }
          }
          if (b2 < 1) { color[i] = black; continue; }
          if (b2 < ring2) {
            // Photon ring: light that went once around the hole, hottest on the approaching side.
            color[i] = ramp[x > 0.3 && th > 0.6 ? N - 1 : N];
            continue;
          }
        }
        if (b2 >= sky2) continue;
        // Bent sky: full strength near the hole, easing off so the edge of the lens leaves no seam.
        let w = 1;
        if (b2 > full2) { const t = (sky2 - b2) * taper; w = t * t * (3 - 2 * t); }
        const f = 1 - (e2 / b2) * w;
        // Near the hole, where the lens squeezes the sky radially, two taps a fraction of a pixel
        // apart, keeping the brighter, so a star squeezed thinner than a pixel still draws an
        // unbroken arc. Further out one tap will do.
        const ux = vx * Rh, uy = vy * Rh;
        if (b2 > squeeze2) {
          const qx = cx + ux * f, qy = cy - uy * f;
          const j = qx >= 0 && qy >= 0 && qx < W && qy < H ? (qy | 0) * W + (qx | 0) : -1;
          color[i] = j >= 0 && depth[j] === Infinity ? copy[j] : this.skyAt(cam, qx, qy, px, py, copy[i]);
          continue;
        }
        const d = tap / Math.sqrt(b2);
        let qx = cx + ux * (f + d), qy = cy - uy * (f + d);
        let j = qx >= 0 && qy >= 0 && qx < W && qy < H ? (qy | 0) * W + (qx | 0) : -1;
        if (j < 0 || depth[j] !== Infinity) {
          color[i] = this.skyAt(cam, qx, qy, px, py, copy[i]);
          continue;
        }
        const c1 = copy[j];
        qx = cx + ux * (f - d); qy = cy - uy * (f - d);
        j = qx >= 0 && qy >= 0 && qx < W && qy < H ? (qy | 0) * W + (qx | 0) : -1;
        const c2 = j >= 0 && depth[j] === Infinity ? copy[j] : c1;
        color[i] = (c1 & 255) + ((c1 >> 8) & 255) + ((c1 >> 16) & 255) >= (c2 & 255) + ((c2 >> 8) & 255) + ((c2 >> 16) & 255) ? c1 : c2;
      }
    }
  }

  /** Unbent sky the screen cannot give (off its edge, or behind something): the backdrop's nebula there, or the pixel as it was. */
  private skyAt(cam: Camera, qx: number, qy: number, px: number, py: number, fallback: number): number {
    if (!this.sky) return fallback;
    const kb = backgroundK(cam), zoom = cam.zoom;
    const a = (qx - cam.cx) / zoom, b = -(qy - cam.cy) / zoom;
    return this.sky.sample(cam.fx + kb * (a * cam.rx + b * cam.ux), cam.fy + kb * (a * cam.ry + b * cam.uy), cam.fz + kb * b * cam.uz + kb * a * cam.rz, px, py);
  }

  /** 0..1: how much of the body is in view (sky, or off the screen edge, rather than covered). */
  private visibility(fb: FrameBuffer): number {
    const W = fb.width, H = fb.height, depth = fb.depth;
    const R = this.spec.disc * 0.5 * this.bodyPx * (this.spec.hole ? 1.6 : 0.86);
    let seen = 0, all = 0;
    for (let j = -4; j <= 4; j++)
      for (let i = -4; i <= 4; i++) {
        if (i * i + j * j > 18) continue;
        all++;
        const x = Math.floor(this.sx + (i * R) / 4), y = Math.floor(this.sy + (j * R) / 4);
        if (x < 0 || y < 0 || x >= W || y >= H || depth[y * W + x] === Infinity) seen++;
      }
    return seen / all;
  }

  /**
   * Glare pass: corona, anamorphic streak, glint and the ghost chain, added over the
   * finished picture (no depth test: this is light inside the lens). Call after the 3D
   * scene, the sky and `drawBody`, before the HUD.
   */
  drawGlare(fb: FrameBuffer, cam: Camera, time: number): void {
    if (!this.locate(cam)) { this.visTime = -1e9; return; }
    const v = this.visibility(fb);
    const dt = time - this.visTime;
    this.vis = dt > 0 && dt < 0.5 ? this.vis + (v - this.vis) * (1 - Math.exp(-dt * 12)) : v;
    this.visTime = time;
    // Gentle powers, as in the original: the streak persists well off-axis and the ghosts further still.
    const edge = Math.min(1, (this.axis - MIN_AXIS) / 0.2);
    const fade = edge * edge * (3 - 2 * edge) * this.vis;
    if (fade <= 0.01) return;
    const s = this.spec;
    const streakFade = Math.pow(this.axis, 2.5) * fade;
    const ghostFade = Math.pow(this.axis, 1.5) * fade;
    const hole = !!s.hole;
    const coreR = s.disc * 0.5 * (hole ? 1.02 : 0.86) * this.bodyPx;
    // The corona breathes slowly and flickers a little.
    const breathe = 1 + 0.05 * Math.sin(time * 0.8) + 0.025 * Math.sin(time * 2.3 + 1);
    const flicker = 1 + 0.06 * Math.sin(time * 13.1) * Math.sin(time * 4.7);
    const coronaR = Math.min(CORONA_PX, s.corona * 0.5 * this.bodyPx * (hole ? BODY_SCALE / HOLE_SCALE : 1)) * breathe;
    this.drawCorona(fb, coronaR, coreR, hole ? 0.4 * fade * (0.6 + 0.4 * streakFade) : s.coronaGain * fade * flicker, time, hole);
    if (!hole) {
      this.drawStreak(fb, s.streak * 0.5 * this.flarePx, s.streakThick * 0.5 * this.flarePx, coreR, this.streak, 1.15 * streakFade, 0);
      this.drawStreak(fb, s.glint * 0.5 * this.flarePx, s.glintThick * 0.5 * this.flarePx, coreR, this.glint, 1.15 * streakFade, 1);
    }
    this.drawGhosts(fb, ghostFade * (hole ? 0.5 : 1), coreR);
  }

  /** The corona (or the black hole's scattered glow): a long faint falloff with streamers that drift and flicker. */
  private drawCorona(fb: FrameBuffer, Rc: number, coreR: number, gain: number, time: number, hole: boolean): void {
    const W = fb.width, H = fb.height;
    // Past (1-r)^3.2 * gain (times the brightest streamer) < 1/(16*CORONA_BANDS) not one pixel lights up, so stop there.
    const reach = 1 - Math.pow(1 / (16 * CORONA_BANDS * Math.max(gain * (hole ? 1 : 2.2), 1e-3)), 1 / 3.2);
    if (reach <= 0) return;
    const R = Rc * reach;
    const cx = this.sx, cy = this.sy;
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(H - 1, Math.ceil(cy + R));
    if (x1 < x0 || y1 < y0) return;
    const rays = this.rays;
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * TAU;
      rays[k] = hole ? 0 : 0.5 * Math.sin(a * 5 + time * 0.31) * Math.sin(a * 3 - time * 0.17 + 2) + 0.35 * Math.sin(a * 11 + time * 0.53);
    }
    const color = fb.color, depth = fb.depth;
    const [cr, cg, cb] = this.corona;
    const iRc = 1 / Rc, R2 = R * R, core2 = coreR * coreR;
    const g = gain * CORONA_BANDS, inv = 1 / CORONA_BANDS;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      const brow = (y & 3) << 2;
      // Only the row's span inside the circle.
      const half = Math.sqrt(Math.max(0, R2 - dy * dy));
      const xa = Math.max(x0, Math.floor(cx - half)), xb = Math.min(x1, Math.ceil(cx + half));
      for (let x = xa; x <= xb; x++) {
        const dx = x + 0.5 - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 > R2) continue;
        const i = y * W + x;
        if (d2 < core2 && depth[i] === Infinity) continue;
        const r = Math.sqrt(d2) * iRc;
        const t = 1 - r;
        // Diamond angle: a cheap stand-in for atan2, plenty for streamers.
        const ady = dy < 0 ? -dy : dy, adx = dx < 0 ? -dx : dx;
        const q = dy / (adx + ady + 1e-9);
        const p = dx >= 0 ? 1 - q : 3 + q;
        const ray = rays[((p * 16) | 0) & 63];
        const lum = t * t * t * (0.75 + 0.25 * t) * (1 + ray * r * 1.6) * g;
        const n = look.smooth ? lum : (lum + BAYER4[brow | (x & 3)]) | 0;
        if (n <= 0) continue;
        const m = n * inv;
        addPx(color, i, (cr * m) | 0, (cg * m) | 0, (cb * m) | 0);
      }
    }
  }

  /** A streak through the star, horizontal (axis 0, the anamorphic flare) or vertical (axis 1, the glint). */
  private drawStreak(fb: FrameBuffer, half: number, thick: number, coreR: number, rgb: number[], gain: number, axis: number): void {
    if (half < 2 || gain <= 0.01) return;
    const W = fb.width, H = fb.height, color = fb.color, depth = fb.depth;
    const cx = this.sx, cy = this.sy;
    const th = Math.max(1, thick);
    const g = gain * BANDS, inv = 1 / BANDS;
    const [r0, g0, b0] = rgb;
    const along0 = axis === 0 ? Math.max(0, Math.floor(cx - half)) : Math.max(0, Math.floor(cy - half));
    const along1 = axis === 0 ? Math.min(W - 1, Math.ceil(cx + half)) : Math.min(H - 1, Math.ceil(cy + half));
    const c = axis === 0 ? cy : cx;
    const a0 = axis === 0 ? cx : cy;
    const across0 = Math.max(0, Math.floor(c - th)), across1 = Math.min((axis === 0 ? H : W) - 1, Math.ceil(c + th));
    const core2 = coreR * coreR;
    for (let a = along0; a <= along1; a++) {
      const u = Math.abs(a + 0.5 - a0) / half;
      if (u >= 1) continue;
      const fu = Math.pow(1 - u, 2.4) * g;
      for (let b = across0; b <= across1; b++) {
        const v = Math.abs(b + 0.5 - c) / th;
        if (v >= 1) continue;
        const w = 1 - v;
        const lum = fu * w * w * w * w * w * w;
        const x = axis === 0 ? a : b, y = axis === 0 ? b : a;
        const n = look.smooth ? lum : (lum + BAYER4[((y & 3) << 2) | (x & 3)]) | 0;
        if (n <= 0) continue;
        const i = y * W + x;
        const ddx = x + 0.5 - cx, ddy = y + 0.5 - cy;
        if (ddx * ddx + ddy * ddy < core2 && depth[i] === Infinity) continue;
        const m = n * inv;
        addPx(color, i, (r0 * m) | 0, (g0 * m) | 0, (b0 * m) | 0);
      }
    }
  }

  /** The ghost chain, strung along the line from the star through the middle of the frame (never over the star's own face). */
  private drawGhosts(fb: FrameBuffer, fade: number, coreR: number): void {
    if (look.ghosts <= 0) return;
    if (fade <= 0.02) return;
    const W = fb.width, H = fb.height, color = fb.color, depth = fb.depth;
    const core2 = coreR * coreR;
    const ox = W / 2, oy = H / 2;
    const [cr, cg, cb] = this.corona;
    const cmax = Math.max(cr, cg, cb, 1);
    for (const gh of GHOSTS) {
      const gx = ox + (this.sx - ox) * gh.along, gy = oy + (this.sy - oy) * gh.along;
      const R = gh.size * 0.5 * this.flarePx;
      if (R < 1) continue;
      const x0 = Math.max(0, Math.floor(gx - R)), x1 = Math.min(W - 1, Math.ceil(gx + R));
      const y0 = Math.max(0, Math.floor(gy - R)), y1 = Math.min(H - 1, Math.ceil(gy + R));
      if (x1 < x0 || y1 < y0) continue;
      // Each ghost takes a little of the star's colour on top of its own coating tint.
      const k = 255 * GHOST_GAIN * fade;
      const r = k * gh.rgb[0] * (0.7 + 0.3 * (cr / cmax)), g = k * gh.rgb[1] * (0.7 + 0.3 * (cg / cmax)), b = k * gh.rgb[2] * (0.7 + 0.3 * (cb / cmax));
      const peak = Math.max(r, g, b);
      if (peak < 4) continue;
      // As many bands as the colour can show in visible steps.
      const bands = Math.max(1, Math.min(4, Math.round(peak / 14)));
      const ir = r / bands, ig = g / bands, ib = b / bands;
      const iR = 1 / R;
      for (let y = y0; y <= y1; y++) {
        const dy = (y + 0.5 - gy) * iR;
        const brow = (y & 3) << 2;
        for (let x = x0; x <= x1; x++) {
          const dx = (x + 0.5 - gx) * iR;
          let rr: number;
          if (gh.shape === HEX) {
            // Six-bladed iris: the distance to the nearest of three edge directions.
            const ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy;
            rr = Math.max(ay * 1.1547, ax * 0.866 * 1.1547 + ay * 0.5 * 1.1547) * 1.0;
          } else rr = Math.sqrt(dx * dx + dy * dy);
          if (rr >= 1) continue;
          let a: number;
          if (gh.shape === RING) {
            const d = (rr - 0.8) / 0.13;
            a = Math.exp(-d * d);
          } else {
            const body = 0.42 + 0.58 * Math.min(1, Math.max(0, (rr - 0.3) / 0.6));
            a = rr > 0.9 ? body * (1 - rr) * 10 : body;
          }
          const n = look.smooth ? a * bands * look.ghosts : (a * bands * look.ghosts + BAYER4[brow | (x & 3)] - 0.25) | 0;
          if (n <= 0) continue;
          const i = y * W + x;
          const ex = x + 0.5 - this.sx, ey = y + 0.5 - this.sy;
          if (ex * ex + ey * ey < core2 && depth[i] === Infinity) continue;
          addPx(color, i, (ir * n) | 0, (ig * n) | 0, (ib * n) | 0);
        }
      }
    }
  }
}

/** The accretion disc's texture: streaky turbulence, wrapped around in angle, stretched along the orbit. */
function buildSwirl(seed: number): Float32Array {
  const n = new Noise3D(seed);
  const out = new Float32Array(32 * 256);
  for (let r = 0; r < 32; r++)
    for (let a = 0; a < 256; a++) {
      const ang = (a / 256) * TAU;
      const ca = Math.cos(ang) * 2.2, sa = Math.sin(ang) * 2.2;
      const v = n.fbm(ca, sa, r * 0.42, 4, 0.55) * 0.5 + 0.5;
      const lanes = 0.5 + 0.5 * Math.sin(r * 1.9 + v * 5);
      out[r * 256 + a] = Math.max(0, Math.min(1, v * 0.65 + lanes * 0.45 - 0.1));
    }
  return out;
}
