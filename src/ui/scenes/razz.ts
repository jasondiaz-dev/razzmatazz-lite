/**
 * Razz, the pilot: the one figure used wherever Razz is seen (asleep in the cabin in the opening,
 * at the sim cabinet in the arcade, standing about in the port scenes), so Razz looks the same
 * everywhere: the dark crop with its teal streak, the orange jacket over the grey tee, dark
 * trousers and boots. A new game picks one of two looks (setRazzLook): that one, or hair tied
 * back in a tail, a teal top under the open jacket and a slighter build.
 *
 * Razz is drawn in profile facing right at full size (RAZZ_H pixels, the cabin's size) or scaled
 * down for a room; below about twenty pixels the limbs would blur into each other, so a small
 * hand-placed sprite of the same colours (the size of the concourse crowd) takes over.
 *
 * A pen paints the figure into a scratch surface around an anchor and copies it out with an ink
 * outline, mirrored when Razz faces left.
 */
import { hex, mix, shade } from '../../render/color';
import { INK, Sp, type Rect, type Surf } from './kit';
import type { Stage } from './stage';
import { CONTACT_LOOKS } from '../portraits';

const H_ = hex;

/** Razz's colours (and the flight case's). */
export const RAZZ = {
  skin: H_(0xb07a52), hair: H_(0x2a1e2a), streak: H_(0x3ad8c8), tee: H_(0x8a909c), jacket: H_(0xd8742c), jacketLo: H_(0xa0541e),
  pants: H_(0x3a4050), boots: H_(0x24242c), case: H_(0x3a3e4a), caseTrim: H_(0xb08a3a),
};

/** Razz's look, picked at the start of a new game: 'm' (today's look, and every old save's) or 'f'. */
export type RazzLookId = 'm' | 'f';
export let razzLook: RazzLookId = 'm';

/**
 * Dress Razz in a look everywhere Razz is drawn: the figure's colours, its build and hair (read
 * by the pen as it draws), and the comms portrait. Both looks keep the orange jacket and the teal
 * streak, so Razz reads as Razz either way.
 */
export function setRazzLook(look: RazzLookId | undefined): void {
  razzLook = look === 'f' ? 'f' : 'm';
  const f = razzLook === 'f';
  // A teal top under the jacket to match the streak, and a warmer cut of the same orange jacket.
  RAZZ.tee = f ? H_(0x3f9c96) : H_(0x8a909c);
  RAZZ.jacket = f ? H_(0xe0702e) : H_(0xd8742c);
  RAZZ.jacketLo = f ? H_(0xa44c22) : H_(0xa0541e);
  const p = CONTACT_LOOKS.razz;
  p.hairStyle = f ? 'long' : 'short';
  p.trim = f ? 0x3f9c96 : 0x5a3a24;
}

/**
 * The skin tones Razz can have, light to deep, each a warm natural brown-pink (never grey or
 * orange). The shade and highlight are worked out from the base wherever it is drawn. Index 3 is
 * the tone Razz always had, so it is the default and old saves, which have no tone, keep it.
 */
export const RAZZ_TONES = [0xedcaa8, 0xdba97f, 0xc48d62, 0xb07a52, 0x8a5a3c, 0x5e3c2a];
export const RAZZ_TONE_DEFAULT = 3;
export let razzTone = RAZZ_TONE_DEFAULT;

/** Give Razz a skin tone everywhere Razz is drawn: the figure, and the comms portrait. */
export function setRazzTone(i: number | undefined): void {
  razzTone = i !== undefined && Number.isInteger(i) && i >= 0 && i < RAZZ_TONES.length ? i : RAZZ_TONE_DEFAULT;
  RAZZ.skin = H_(RAZZ_TONES[razzTone]);
  CONTACT_LOOKS.razz.skin = RAZZ_TONES[razzTone];
}

/** Feet to the top of the hair at full size, in pixels. */
export const RAZZ_H = 53;

export type RazzArm = 'rest' | 'face' | 'prop' | 'stretch' | 'up' | 'down' | 'carry' | 'swing' | 'yoke';

/** How the upper body looks: eyes 0 shut, 1 half, 2 open; look 2 is a glance down. */
export interface RazzLook { eyes: number; mouth: number; arm: RazzArm; jacket: boolean; breath: number; look: number; swing?: number }

/** Paints Razz into a scratch surface in screen coordinates around an anchor, then copies it out. */
export class RazzPen {
  /** Scale against full size. */
  u = 1;
  private s: Surf;
  private ax = 0;
  private ay = 0;
  private x0 = 0; private y0 = 0; private x1 = 0; private y1 = 0;

  constructor(private readonly ox = 96, private readonly oy = 140, w = 192, h = 192) {
    this.s = { width: w, height: h, color: new Uint32Array(w * h) };
  }

  /** Start a figure anchored at (ax, ay) on screen (the hip or the feet), at scale u. */
  begin(ax: number, ay: number, u = 1): void {
    this.ax = Math.round(ax); this.ay = Math.round(ay); this.u = u;
    this.x0 = 1e9; this.y0 = 1e9; this.x1 = -1e9; this.y1 = -1e9;
  }

  put(x: number, y: number, c: number): void {
    const f = this.s;
    x = Math.round(x) - this.ax + this.ox; y = Math.round(y) - this.ay + this.oy;
    if (x < 1 || y < 1 || x >= f.width - 1 || y >= f.height - 1) return;
    f.color[y * f.width + x] = c;
    if (x < this.x0) this.x0 = x; if (y < this.y0) this.y0 = y; if (x > this.x1) this.x1 = x; if (y > this.y1) this.y1 = y;
  }

  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, c);
  }

  /** A limb: a thick stroke, darker down one side. */
  limb(x0: number, y0: number, x1: number, y1: number, w: number, c: number, sh: number): void {
    const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const a = -(w >> 1);
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n);
      this.rect(x + a, y + a, w, w, c);
      this.put(x + a + w - 1, y + a + w - 1, sh);
    }
  }

  /**
   * Copy the figure out with an ink outline: clipped to `clip`, mirrored about the anchor when
   * `flip`, and with `rim` (a neon's colour) catching the top and back edges.
   */
  end(out: Surf, o: { clip?: Rect; flip?: boolean; rim?: number } = {}): void {
    if (this.x1 < this.x0) return;
    const f = this.s, W = f.width, src = f.color, OW = out.width, OH = out.height;
    const x0 = Math.max(1, this.x0 - 1), x1 = Math.min(W - 2, this.x1 + 1), y0 = Math.max(1, this.y0 - 1), y1 = Math.min(f.height - 2, this.y1 + 1);
    const clip = o.clip, flip = !!o.flip;
    for (let pass = 0; pass < 2; pass++)
      for (let y = y0; y <= y1; y++) {
        const Y = y - this.oy + this.ay;
        if (Y < 0 || Y >= OH || (clip && (Y < clip.y || Y >= clip.y + clip.h))) continue;
        for (let x = x0; x <= x1; x++) {
          const X = flip ? this.ax - (x - this.ox) : x - this.ox + this.ax;
          if (X < 0 || X >= OW || (clip && (X < clip.x || X >= clip.x + clip.w))) continue;
          const i = y * W + x, v = src[i];
          if (pass === 0) { if (!v && (src[i - 1] || src[i + 1] || src[i - W] || src[i + W])) out.color[Y * OW + X] = INK; }
          else if (v) out.color[Y * OW + X] = o.rim !== undefined && (!src[i - W] || !src[i - 1]) ? mix(v, o.rim, 0.3) : v;
        }
      }
    for (let y = y0; y <= y1; y++) src.fill(0, y * W + x0, y * W + x1 + 1);
  }

  /**
   * The upper body, hip at (hx, hy), drawn upright facing right and turned by `ang` about the hip
   * (-90 degrees: lying on the back, head to the left, face up; a little positive: leaning in).
   */
  upper(hx: number, hy: number, ang: number, o: RazzLook): void {
    const u = this.u, q = (v: number): number => Math.round(v * u), one = (v: number): number => Math.max(1, q(v));
    const lw = Math.max(2, q(3));
    const ca = Math.cos(ang), sa = Math.sin(ang);
    // Local (x right/forward, y down) to the screen, rotated about the hip.
    const P = (lx: number, ly: number): [number, number] => [hx + lx * ca - ly * sa, hy + lx * sa + ly * ca];
    const pts: [number, number, number][] = [];
    const put2 = (lx: number, ly: number, c: number): void => { pts.push([lx, ly, c]); };
    const rectL = (x: number, y: number, w: number, h: number, c: number): void => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put2(x + i, y + j, c); };
    const limbL = (x0: number, y0: number, x1: number, y1: number, w: number, c: number, sh: number): void => {
      const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      const a = -(w >> 1);
      for (let i = 0; i <= n; i++) {
        const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n);
        rectL(x + a, y + a, w, w, c);
        put2(x + a + w - 1, y + a, sh);
      }
    };
    const top = o.jacket ? RAZZ.jacket : RAZZ.tee, topD = shade(top, 0.7);
    const skinD = shade(RAZZ.skin, 0.74);
    const sw = o.swing ?? 0;
    // Far arm, behind the body (both hands forward on a yoke).
    const far = o.arm === 'swing' ? [q(-sw * 3), q(-6), q(-sw * 5), q(1)] : o.arm === 'yoke' ? [q(6), q(-10), q(14), q(-11)] : [q(-1), q(-6), 0, q(1)];
    limbL(q(-1), q(-14), far[0], far[1], lw, shade(top, 0.6), shade(top, 0.5));
    limbL(far[0], far[1], far[2], far[3], lw, shade(top, 0.6), shade(top, 0.5));
    rectL(far[2] - 1, far[3], one(2), one(2), skinD);
    // Torso: back to chest, hips to shoulders; the chest rises as Razz breathes. The 'f' look is
    // narrower across the back and in at the waist.
    const fem = razzLook === 'f';
    for (let y = q(-16); y <= 0; y++) {
      const w0 = y < q(-12) ? q(fem ? -3.5 : -4) : q(-3);
      const w1 = (y < q(-6) ? q(4) : fem && y < q(-2) ? q(2.5) : q(3)) + (y < q(-8) && y > q(-14) ? o.breath : 0);
      for (let x = w0; x <= w1; x++) put2(x, y, x <= w0 + 1 ? topD : top);
    }
    if (o.jacket) { rectL(q(-4), q(-16), q(9), one(2), shade(top, 1.15)); rectL(q(3), q(-15), 1, q(13), H_(0x2a2a30)); rectL(q(-2), q(-10), one(2), one(2), H_(0x3a6a9a)); if (fem) rectL(q(3), q(-15), one(2), q(8), RAZZ.tee); }
    else rectL(q(1), q(-16), q(3), 1, RAZZ.skin);
    rectL(q(-3), q(-1), q(7), one(2), RAZZ.pants);
    // Neck and head, facing right.
    rectL(0, q(-18), one(2), q(3), skinD);
    const hc = [q(1), q(-23)], rx = 5.3 * u, ry = 6.3 * u;
    for (let y = -Math.ceil(ry); y <= Math.ceil(ry); y++) for (let x = -Math.ceil(rx); x <= Math.ceil(rx); x++) {
      if ((x / rx) ** 2 + (y / ry) ** 2 > 1) continue;
      put2(hc[0] + x, hc[1] + y, x < q(-2) ? skinD : RAZZ.skin);
    }
    // Hair: a messy crop over the top and the back of the head, a dyed streak through it.
    for (let y = q(-7); y <= q(1); y++) for (let x = q(-6); x <= q(5); x++) {
      if ((x / (5.8 * u)) ** 2 + ((y + u) / (6.5 * u)) ** 2 > 1) continue;
      const back = x <= q(-2) && y <= q(1);
      const crown = y <= q(-3) && x <= q(4) - (y + q(3) < 0 ? 0 : 1);
      if (back || crown) put2(hc[0] + x, hc[1] + y, RAZZ.hair);
    }
    if (fem) {
      // Hair to the nape, tied back in a tail (a teal tie to match the streak), a fringe swept forward.
      for (let y = q(1); y <= q(5); y++) for (let x = q(-5) + (y > q(3) ? 1 : 0); x <= q(-2) - (y > q(2) ? 1 : 0); x++) put2(hc[0] + x, hc[1] + y, RAZZ.hair);
      put2(hc[0] + q(-6), hc[1] + q(-3), RAZZ.streak); put2(hc[0] + q(-6), hc[1] + q(-2), RAZZ.streak);
      limbL(hc[0] + q(-7), hc[1] + q(-3), hc[0] + q(-9), hc[1] + q(3), Math.max(2, q(2.4)), RAZZ.hair, shade(RAZZ.hair, 0.7));
      put2(hc[0] + q(4), hc[1] + q(-3), RAZZ.hair); put2(hc[0] + q(5), hc[1] + q(-3), RAZZ.hair);
    }
    for (const [x, y] of [[-4, -8], [-1, -8], [2, -8], [-6, -5], [4, -7]]) put2(hc[0] + q(x), hc[1] + q(y), RAZZ.hair);
    for (const [x, y] of [[1, -7], [2, -6], [3, -5], [3, -4]]) put2(hc[0] + q(x), hc[1] + q(y), RAZZ.streak);
    put2(hc[0] - 1, hc[1], skinD); put2(hc[0] - 1, hc[1] + 1, skinD);
    // Face: eye (shut, half, open), brow, nose, mouth.
    const ex = hc[0] + q(3), ey = hc[1] - q(1) + (o.look === 2 ? 1 : 0);
    if (o.eyes === 0) { put2(ex, ey + 1, H_(0x5a3a2a)); put2(ex + 1, ey + 1, H_(0x5a3a2a)); }
    else if (o.eyes === 1) { put2(ex, ey + 1, H_(0x1a1418)); put2(ex + 1, ey + 1, skinD); }
    else { put2(ex, ey, H_(0x1a1418)); put2(ex, ey + 1, H_(0x1a1418)); put2(ex + 1, ey, H_(0xf0ece0)); if (fem) put2(ex + 2, ey - 1, H_(0x1a1418)); }
    const by = ey - Math.max(2, q(2));
    put2(ex - 1, by, RAZZ.hair); put2(ex, by, RAZZ.hair); put2(ex + 1, by, RAZZ.hair);
    put2(hc[0] + q(6), hc[1], RAZZ.skin); put2(hc[0] + q(6), hc[1] + 1, skinD);
    put2(hc[0] + q(4), hc[1] + q(4), fem ? H_(0xa84a44) : H_(0x6a3a2a));
    if (o.mouth) put2(hc[0] + q(4), hc[1] + q(5), H_(0x3a1018));
    // The near arm, by what it is doing.
    const sh: [number, number] = [q(1), q(-14)];
    let el: [number, number], hd: [number, number];
    switch (o.arm) {
      case 'face': el = [6, -12]; hd = [4, -22]; break;
      case 'prop': el = [-3, -8]; hd = [-7, -1]; break;
      case 'stretch': el = [3, -26]; hd = [5, -33]; break;
      case 'up': el = [6, -22]; hd = [8, -30]; break;
      case 'down': el = [5, -8]; hd = [8, 0]; break;
      case 'carry': el = [2, -7]; hd = [2, 0]; break;
      case 'yoke': el = [8, -10]; hd = [16, -10]; break;
      case 'swing': el = [sw * 3, -7]; hd = [sw * 5, 0]; break;
      default: el = [2, -7]; hd = [3, 0];
    }
    el = [q(el[0]), q(el[1])]; hd = [q(hd[0]), q(hd[1])];
    limbL(sh[0], sh[1], el[0], el[1], lw, top, topD);
    limbL(el[0], el[1], hd[0], hd[1], lw, o.jacket ? top : RAZZ.skin, o.jacket ? topD : skinD);
    rectL(hd[0] - 1, hd[1] - 1, Math.max(2, q(3)), Math.max(2, q(3)), RAZZ.skin);
    // Onto the screen, rotated.
    if (Math.abs(ang) < 1e-3) { for (const [x, y, c] of pts) this.put(hx + x, hy + y, c); return; }
    // Turned: fill by sampling backwards so the rotated figure has no holes.
    const map = new Map<number, number>();
    for (const [x, y, c] of pts) map.set((y + 64) * 256 + (x + 128), c);
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (const [x, y] of pts) { const p = P(x, y); minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    for (let Y = Math.floor(minY) - 1; Y <= Math.ceil(maxY) + 1; Y++)
      for (let X = Math.floor(minX) - 1; X <= Math.ceil(maxX) + 1; X++) {
        const dx = X - hx, dy = Y - hy;
        const lx = Math.round(dx * ca + dy * sa), ly = Math.round(-dx * sa + dy * ca);
        const c = map.get((ly + 64) * 256 + (lx + 128));
        if (c !== undefined) this.put(X, Y, c);
      }
  }

  /**
   * Legs standing (feet at by), walking (phase ph >= 0), or bending to pick something up (crouch
   * 0..1). `shift` moves the hips over one foot (weight on it) while the feet stay put.
   */
  legs(x: number, by: number, ph: number, crouch: number, shift = 0): void {
    const q = (v: number): number => Math.round(v * this.u);
    const hip = by - q(22) + q(crouch * 6), lw = Math.max(2, q(4));
    const pc = RAZZ.pants, pd = shade(RAZZ.pants, 0.7);
    const walking = ph >= 0;
    const sw = walking ? Math.sin(ph) : 0;
    const leg = (s: number, c: number, d: number): void => {
      const fx = x + q(s * sw * 6) + (crouch ? s * q(2) : 0);
      const lift = walking && s * Math.cos(ph) > 0.3 ? q(2) : 0;
      const hx = x + shift;
      const kx = crouch ? x + q(6) + s : Math.round((hx + fx) / 2) + (walking ? 1 : 0);
      const ky = crouch ? hip + q(7) : Math.round((hip + by) / 2);
      this.limb(hx, hip, kx, ky, lw, c, d);
      this.limb(kx, ky, fx, by - q(2) - lift, lw, c, d);
      this.rect(fx - q(2), by - q(3) - lift, q(6), Math.max(2, q(3)), RAZZ.boots);
    };
    leg(-1, shade(pc, 0.8), shade(pd, 0.8));
    leg(1, pc, pd);
  }

  /** Seated side on, hips at (x, hy), thigh forward `reach` (full-size pixels) and feet down on row footY. */
  seat(x: number, hy: number, footY: number, o: RazzLook, lean = 0, reach = 9): void {
    const q = (v: number): number => Math.round(v * this.u), lw = Math.max(2, q(4));
    const pc = RAZZ.pants, pd = shade(RAZZ.pants, 0.7);
    for (const s of [0, 1]) {
      const c = s ? pc : shade(pc, 0.8);
      this.limb(x, hy, x + q(reach), hy + 1 - s, lw, c, pd);
      this.limb(x + q(reach), hy + 1 - s, x + q(reach + 1), footY - s, lw, c, pd);
      this.rect(x + q(reach - 1), footY - q(2) - s, q(6), Math.max(2, q(3)), RAZZ.boots);
    }
    this.upper(x, hy, lean, o);
  }

  /** The flight case, its handle on (x + 9, by - 13) at full size; `lamp` lights its status lamp. */
  carryCase(x: number, by: number, lamp = false): void {
    paintCase((xx, yy, w, h, c) => this.rect(xx, yy, w, h, c), x, by, lamp, this.u);
  }
}

/** The flight case: on a surface directly, or (through `r`) into Razz's scratch. */
function paintCase(r: (x: number, y: number, w: number, h: number, c: number) => void, x: number, by: number, lamp: boolean, u: number, card = false): void {
  const q = (v: number): number => Math.max(1, Math.round(v * u));
  r(x - 1, by - q(12), q(20), q(13), INK);
  r(x, by - q(11), q(18), q(11), RAZZ.case);
  r(x, by - q(11), q(18), 1, shade(RAZZ.case, 1.4));
  r(x, by - q(6), q(18), 1, RAZZ.caseTrim);
  r(x + q(7), by - q(14), q(4), q(3), INK); r(x + q(8), by - q(13), q(2), q(2), shade(RAZZ.case, 1.3));
  r(x + q(13), by - q(9), q(3), q(2), lamp ? H_(0x5af05a) : H_(0x2a5a2a));
  r(x + q(2), by - q(9), q(6), q(2), H_(0xd84a3a));

  if (card) {
    // Corwin's folded birthday card, with the ship's right fin bent at the tip.
    const cx = x + q(21), cy = by - q(10), pen = H_(0x485873);
    r(cx - 1, cy + 1, q(12), q(10), H_(0xb9a680));
    r(cx, cy, q(11), q(10), H_(0xe6d5a9));
    r(cx, cy, 1, q(10), H_(0xf8e9c0));
    r(cx + q(5), cy + q(2), 1, 1, pen);
    r(cx + q(4), cy + q(3), q(3), q(4), pen);
    r(cx + q(2), cy + q(6), q(2), 1, pen);
    r(cx + q(7), cy + q(6), q(2), 1, pen);
    r(cx + q(8), cy + q(5), 1, 1, pen);
  }
}

/** The flight case set down on a surface, optionally with Corwin's card beside it. */
export function drawCase(s: Surf, x: number, by: number, lamp: boolean, u = 1, card = false): void {
  paintCase((xx, yy, w, h, c) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const X = xx + i, Y = yy + j;
      if (X >= 0 && Y >= 0 && X < s.width && Y < s.height) s.color[Y * s.width + X] = c;
    }
  }, x, by, lamp, u, card);
}

/**
 * Razz at crowd size, `t` 0 (7 pixels tall) or 1 (9): the same colours placed by hand, facing +x.
 * `look` turns the face to the back for a glance over the shoulder.
 */
export function razzSmall(sp: Sp, t: number, shift: number, look: boolean): void {
  const lh = 2 + t, th = 3, hh = 2 + t;
  // Legs and boots, the hips moved over one foot when Razz shifts weight.
  for (let i = 0; i < lh; i++) { sp.add(-1, -i, i === 0 ? RAZZ.boots : shade(RAZZ.pants, 0.8)); sp.add(1, -i, i === 0 ? RAZZ.boots : RAZZ.pants); }
  // The jacket, open over the tee at the front.
  for (let j = 0; j < th; j++) for (let x = -1; x <= 1; x++) {
    const y = -(lh + j);
    sp.add(x + (j ? shift : 0), y, x === 1 && j > 0 && j < th ? RAZZ.tee : x === -1 ? RAZZ.jacketLo : RAZZ.jacket);
  }
  // Head: skin, the crop over the top and the back, the teal streak, an eye.
  const hy = -(lh + th), f = look ? -1 : 1;
  for (let j = 0; j < hh; j++) for (let x = -1; x <= 1; x++) sp.add(x + shift, hy - j, RAZZ.skin);
  for (let x = -1; x <= 1; x++) sp.add(x + shift, hy - hh, RAZZ.hair);
  sp.add(-f + shift, hy - hh + 1, RAZZ.hair);
  if (t) sp.add(-f + shift, hy - hh + 2, RAZZ.hair);
  sp.add(shift, hy - hh, RAZZ.streak);
  sp.add(f + shift, hy - hh + 1 + t, H_(0x1a1418));
  // The 'f' look's tail, at the back of the head.
  if (razzLook === 'f') { sp.add(-2 * f + shift, hy - hh + 1, RAZZ.hair); sp.add(-2 * f + shift, hy - hh + 2, RAZZ.hair); }
}

const pen = new RazzPen();
const sp = new Sp();

/**
 * Razz standing about, feet at (x, by), `h` pixels tall, facing `dir`, idling at time t:
 * breathing, a blink, now and then a glance down or back, the weight shifted from foot to foot.
 */
export function drawRazz(s: Surf, x: number, by: number, h: number, dir: number, t: number, clip?: Rect): void {
  const glance = (t * 0.11) % 1, shiftOn = (t * 0.07 + 0.3) % 1 < 0.45;
  if (h < 20) {
    const tt = h >= 9 ? 1 : 0;
    sp.clear();
    razzSmall(sp, tt, shiftOn ? -1 : 0, glance > 0.9);
    sp.flush(s, x, by, dir, true, clip);
    return;
  }
  const u = h / RAZZ_H;
  pen.begin(x, by, u);
  const shift = shiftOn ? -Math.max(1, Math.round(u * 1.5)) : 0;
  pen.legs(x, by, -1, 0, shift);
  const eyes = (t * 0.29) % 1 > 0.965 ? 1 : 2;
  const breath = u >= 0.6 && Math.sin(t * 1.6) > 0.3 ? 1 : 0;
  pen.upper(x + shift, by - Math.round(22 * u), 0, { eyes, mouth: 0, arm: 'rest', jacket: true, breath, look: glance > 0.55 && glance < 0.7 ? 2 : 0 });
  pen.end(s, { clip, flip: dir < 0 });
}

/** Razz's box standing with feet at (x, by): for keeping Razz off hotspots and signs. */
export function razzBox(x: number, by: number, h: number): Rect {
  const w = Math.max(5, Math.round(h * 0.46));
  return { x: Math.round(x - w / 2), y: Math.round(by - h - 2), w, h: h + 3 };
}

const hit = (a: Rect, b: Rect, pad: number): boolean =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

/** Where Razz may stand: feet rows y0..y1 between x0 and x1, at height h. */
export interface Floor { y0: number; y1: number; x0: number; x1: number; h: number }

/**
 * Put Razz in a built scene: the free spot nearest one of the `want` points on one of the floors that keeps clear of
 * the hotspots, the keeper, signs and anything in the foreground layer that would hide Razz.
 * Razz faces `face` (an x), or the spot under the pointer while the player is choosing.
 * `z` 1 sorts Razz among the crowd (the concourse); 2 stands Razz in front of the room's
 * furniture, with only what is at Razz's feet counted as in the way.
 */
export function standRazz(st: Stage, floors: Floor[], want: { x: number; y: number } | { x: number; y: number }[], face: number, avoid: Rect[], z: 1 | 2): void {
  const wants = Array.isArray(want) ? want : [want];
  const W = st.W, fore = st.fore.color;
  // Summed counts of foreground pixels, so any box can be checked at once.
  const SW = W + 1, sum = new Int32Array(SW * (st.H + 1));
  for (let y = 0; y < st.H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += fore[y * W + x] ? 1 : 0; sum[(y + 1) * SW + x + 1] = sum[y * SW + x + 1] + row; }
  }
  const count = (r: Rect): number => {
    const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y), x1 = Math.min(W, r.x + r.w), y1 = Math.min(st.H, r.y + r.h);
    if (x1 <= x0 || y1 <= y0) return 0;
    return sum[y1 * SW + x1] - sum[y0 * SW + x1] - sum[y1 * SW + x0] + sum[y0 * SW + x0];
  };
  const blocks = [...avoid, ...st.hot, ...st.kit.signs];
  let best: { x: number; by: number; h: number; s: number } | null = null;
  for (const fl of floors) {
    const step = fl.h < 20 ? 1 : 2;
    for (let by = fl.y0; by <= fl.y1; by += step)
      for (let x = Math.round(fl.x0); x <= fl.x1; x += step) {
        const b = razzBox(x, by, fl.h);
        if (b.x < 2 || b.x + b.w > W - 2 || b.y < st.top + 2 || by > st.bot - 1) continue;
        if (blocks.some((r) => hit(b, r, 2))) continue;
        const feet = { x: b.x, y: by - Math.max(2, Math.round(fl.h * 0.3)), w: b.w, h: Math.max(2, Math.round(fl.h * 0.3)) + 1 };
        const inWay = z === 1 ? count(b) : count(feet) * 8 + count(b) * 0.05;
        if (z === 1 && inWay > 0) continue;
        let s = 1e9;
        for (const w of wants) s = Math.min(s, Math.abs(x - w.x) + Math.abs(by - w.y) * 1.5);
        // Bigger is nearer: on the concourse, the walkway nearest the viewer reads best.
        s += inWay * 4 - fl.h * 2;
        if (!best || s < best.s) best = { x, by, h: fl.h, s };
      }
  }
  if (!best) return;
  const { x, by, h } = best;
  const ph = st.rnd() * 30;
  const dir0 = face >= x ? 1 : -1;
  st.anim(z, (o, t) => {
    const f = st.focus;
    const dir = f ? (f.x + f.w / 2 >= x ? 1 : -1) : dir0;
    drawRazz(o, x, by, h, dir, t + ph);
  }, by + 0.5);
  st.razz = { ...razzBox(x, by, h) };
}
