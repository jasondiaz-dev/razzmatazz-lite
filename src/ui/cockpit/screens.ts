/**
 * The live dash's screens (docs/dashboards.md), drawn every frame into the glass the painter left for them:
 *
 * - the left screen: SHIP (her plan in a twelve-segment shield ring, hull in big digits, shield, boost and
 *   fuel bars with a ghost of what was just lost), DMG (the plan scarred where she was hit, the newest
 *   pulsing, the systems that are down), WPN (each nose gun's beat bar, the rack, the special; a warship's
 *   batteries and wing); a bridge's TAC (the scope) in place of SHIP;
 * - the right screen: TGT (her picture, live, in the race's way of showing it; her range in big rolling
 *   digits, closing or opening; her shield's four arcs flashing where shots land; brackets stepping in as
 *   the lock builds), COM (the speaker's face and voice; idle, the feed), CRG (the hold); a bridge's NAV;
 * - the speed strip over the right screen, the annunciator under the left, and the master caution on the
 *   left screen's corner.
 *
 * Each race's screens have their own phosphor, glass and shape; the colours of what matters are the same on
 * every dash (cockpit/sig.ts): red danger, amber caution, green ready, cyan shields, violet jam, gold boost.
 */
import type { FrameBuffer } from '../../render/framebuffer';
import { hex, mix } from '../../render/color';
import { BPM } from '../../audio/music';
import { drawText, drawTextScaled, textWidth } from '../font';
import { contactPortrait, PH, PW } from '../portraits';
import { REC_TAG_W, drawRecTag, recordingFx } from '../recordingFx';
import type { CockpitView } from '../cockpit';
import { h32, type Style, type Widget } from './kit';
import { PAGE_CODE, PAGE_ICON, P_COM, P_CRG, P_DMG, P_NAV, P_SHIP, P_TAC, P_TGT, P_WPN, dash, pageOf } from './pages';
import { fx, since, thumpBack } from './fx';
import { footprint } from './outline';
import { PIC_H, PIC_W, picture, planPicture } from './picture';
import { M_BLINK, M_OFF, S_COM, S_FUEL, S_HUL, S_LOCK, S_MSL, S_SHD, sigCol, sigLevel, sigMode } from './sig';

/** A white flash lasts no more than three frames. */
export const FLASH = 0.05;
export const RED = hex(0xff4a3a), AMBER = hex(0xffb030), GREEN = hex(0x58f070), CYAN = hex(0x6ff3ff), VIOLET = hex(0xc890ff), GOLD = hex(0xf2d36b), WHITE = hex(0xf0f0e0);
/** A lamp's colour by its signal's colour index (cockpit/sig.ts). */
export const LAMP_COL = [0, GREEN, RED, AMBER, CYAN, WHITE, VIOLET, GOLD];

/** Each race's phosphor (the right screen of a Morvak dash is a green mono monitor), glass, glass shape and way of showing a picture. */
const INK = [0xffb850, 0xcfe4ff, 0xff7a3a, 0x4ad8e0, 0x58e8b0, 0xa8f4ff, 0xff9a40, 0xf0e2c0, 0x5af0d0];
/** 0 a plain rectangle, 1 an octagon, 2 rounded, 3 a hexagon's ends, 4 frosted corners. */
const SHAPE = [0, 4, 0, 0, 2, 1, 2, 0, 3];
/** Picture modes: 0 engraved hatching, 1 lines, 2 thermal, 3 raster, 4 a breathing glow, 5 CRT snow, 6 a sepia oval, 7 mosaic. */
const PIC = [0, 1, 2, 3, 4, 1, 5, 6, 7];

interface Look { ink: number; dim: number; faint: number; glass: number; glass2: number; shape: number; pic: number; ramp: Uint32Array }
const looks: (Look | undefined)[] = [];
function lookOf(race: number, side: number, st: Style): Look {
  const k = race * 2 + side;
  let l = looks[k];
  if (l) return l;
  const morvakMono = race === 6 && side === 1;
  const ink = hex(morvakMono ? 0x7af070 : INK[race] ?? INK[0]);
  const glass = race === 7 ? hex(0x2a1030) : morvakMono ? hex(0x061008) : mix(hex(st.screen), 0xff000000, 0.25);
  const ramp = new Uint32Array(16);
  const pic = PIC[race] ?? 0;
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    ramp[i] = pic === 2
      ? (t < 0.33 ? mix(glass, hex(0x9a1010), t / 0.33) : t < 0.7 ? mix(hex(0x9a1010), hex(0xffa020), (t - 0.33) / 0.37) : mix(hex(0xffa020), hex(0xfff4d0), (t - 0.7) / 0.3))
      : pic === 6 ? mix(glass, mix(hex(0x6a4020), hex(0xf8e4b8), t), 0.25 + 0.75 * t)
      : mix(glass, ink, 0.12 + 0.88 * t);
  }
  l = { ink, dim: mix(glass, ink, 0.5), faint: mix(glass, ink, 0.2), glass, glass2: mix(glass, ink, 0.06), shape: morvakMono ? 0 : SHAPE[race] ?? 0, pic, ramp };
  looks[k] = l;
  return l;
}

/**
 * A screen's dark glass and its grain (game/cockpit3d.ts fills the glass round a picture laid on a 3D face with
 * them): texel (x, y) is `glass2` where (x + y) % 4 is 0, else `glass`, as the picture's own glass is drawn.
 */
export function screenGlass(race: number, side: number, st: Style): { glass: number; glass2: number; rows: boolean } {
  const L = lookOf(race, side, st);
  return { glass: L.glass, glass2: L.glass2, rows: L.pic === 3 };
}

// ---- drawing, clipped to the glass ---------------------------------------------------------------------

let O = new Uint32Array(0), OW = 0, OH = 0;
let FB: FrameBuffer;
/** The clip: the glass's box, its shape's row insets, and a further box inside it. */
let GX = 0, GY = 0, GW = 0, GH = 0, SHP = 0;
let X0 = 0, Y0 = 0, X1 = 0, Y1 = 0;
let T = 0, BEAT = 0;

/** How far in from each side the glass starts on row j of h (its shape). */
function inset(j: number, h: number, shape: number): number {
  const dy = Math.min(j, h - 1 - j);
  switch (shape) {
    case 1: return Math.max(0, 3 - dy);
    case 2: return dy === 0 ? 2 : dy === 1 ? 1 : 0;
    case 3: return Math.round((Math.abs(j - (h - 1) / 2) / Math.max(1, (h - 1) / 2)) * 4);
    case 4: return Math.max(0, 4 - dy);
    default: return 0;
  }
}
const inGlass = (x: number, y: number): boolean => {
  if (x < X0 || y < Y0 || x >= X1 || y >= Y1 || x < 0 || y < 0 || x >= OW || y >= OH) return false;
  const k = inset(y - GY, GH, SHP);
  return x >= GX + k && x < GX + GW - k;
};
const put = (x: number, y: number, c: number): void => {
  x |= 0; y |= 0;
  if (inGlass(x, y)) O[y * OW + x] = c;
};
const box = (x: number, y: number, w: number, h: number, c: number): void => {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy, c);
};
/** Text cut to what fits before the clip's right edge (whole letters). */
const txt = (s: string, x: number, y: number, c: number): number => {
  x = Math.round(x); y = Math.round(y);
  if (y < Y0 || y + 5 > Y1 || x < X0) return 0;
  const n = Math.min(s.length, Math.floor((X1 - x + 1) / 4));
  if (n <= 0) return 0;
  drawText(FB, n < s.length ? s.slice(0, n) : s, x, y, c);
  return n * 4 - 1;
};
const big = (s: string, x: number, y: number, c: number): number => {
  x = Math.round(x); y = Math.round(y);
  if (y < Y0 || y + 10 > Y1 || x < X0 || x + s.length * 8 - 2 > X1) return 0;
  drawTextScaled(FB, s, x, y, c, 2);
  return s.length * 8 - 2;
};
const ln = (x0: number, y0: number, x1: number, y1: number, c: number): void => {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let n = 0; n < 300; n++) {
    put(x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
};
const icon = (bits: number, x: number, y: number, c: number): void => {
  for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if ((bits >> (24 - r * 5 - q)) & 1) put(x + q, y + r, c);
};
const bar = (x: number, y: number, w: number, h: number, f: number, on: number, off: number, ghost = -1, ghostC = 0): void => {
  f = Math.max(0, Math.min(1, f));
  const n = Math.round(w * f), g = ghost > f ? Math.round(w * Math.min(1, ghost)) : n;
  for (let i = 0; i < w; i++) box(x + i, y, 1, h, i < n ? on : i < g ? ghostC : off);
};
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

let PULSE_ON = true;
function begin(fb: FrameBuffer, v: CockpitView): void {
  FB = fb; O = fb.color; OW = fb.width; OH = fb.height; T = v.time;
  BEAT = v.beat ?? v.time * (BPM / 60);
  PULSE_ON = v.pulse !== false;
}
function clipGlass(x: number, y: number, w: number, h: number, shape: number): void {
  GX = x; GY = y; GW = w; GH = h; SHP = shape;
  X0 = x; Y0 = y; X1 = x + w; Y1 = y + h;
}
function clipIn(x0: number, y0: number, x1: number, y1: number): void {
  X0 = Math.max(GX, x0); Y0 = Math.max(GY, y0); X1 = Math.min(GX + GW, x1); Y1 = Math.min(GY + GH, y1);
}

/** The glass, dark, with the race's faint grain; snow where `snow` (0..1). */
function glass(L: Look, snow: number): void {
  for (let y = GY; y < GY + GH; y++) {
    if (y < 0 || y >= OH) continue;
    const k = inset(y - GY, GH, SHP);
    for (let x = GX + k; x < GX + GW - k; x++) {
      if (x < 0 || x >= OW) continue;
      let c = (y & 1) === 0 && L.pic === 3 ? L.glass2 : ((x + y) & 3) === 0 ? L.glass2 : L.glass;
      if (snow > 0 && h32(x * 7 + Math.floor(T * 30), y) < snow) c = h32(x, y + Math.floor(T * 40)) > 0.5 ? L.dim : L.faint;
      O[y * OW + x] = c;
    }
    // Nadir's frost in the corners.
    if (SHP === 4) for (let x = GX; x < GX + k && x < OW; x++) if (x >= 0) { O[y * OW + x] = mix(L.glass, hex(0xc8d8f0), 0.3); O[y * OW + GX + GW - 1 - (x - GX)] = mix(L.glass, hex(0xc8d8f0), 0.3); }
  }
}

/** The tab row along the bottom of a screen: each page's icon and code, the shown one lit. */
function tabs(L: Look, side: number, x: number, y: number, w: number): void {
  const list = dash.pages[side], n = list.length, at = dash.at[side];
  // (Each tab its icon and code where every one has room for both; else icons alone, all of them, so none runs into the next.)
  const tw = Math.floor(w / n), words = tw >= 19;
  for (let i = 0; i < n; i++) {
    const tx = x + i * tw, on = i === at, p = list[i];
    if (on) box(tx, y - 1, tw - 1, 7, L.faint);
    icon(PAGE_ICON[p], words ? tx + 1 : tx + Math.floor((tw - 6) / 2), y, on ? L.ink : L.dim);
    if (words) txt(PAGE_CODE[p], tx + 7, y, on ? L.ink : L.dim);
  }
}

// ---- the two screens ------------------------------------------------------------------------------------

/**
 * A screen widget: `side` 0 the left, 1 the right. (ox, oy): the layer's offset this frame. Its place goes in
 * dash.rects for the mouse and the touch layer.
 */
export function drawScreen(fb: FrameBuffer, s: Widget, v: CockpitView, st: Style, side: number, ox: number, oy: number, bridge: boolean, register = true): void {
  begin(fb, v);
  const L = lookOf(v.race, side, st);
  const x = s.x + ox, y = s.y + oy, w = s.w, h = s.h;
  if (register) {
    dash.rects[side * 4] = x; dash.rects[side * 4 + 1] = y; dash.rects[side * 4 + 2] = w; dash.rects[side * 4 + 3] = h;
  }
  clipGlass(x, y, w, h, L.shape);
  let page = pageOf(side);
  // (A narrow dash's right screen has no COM page: a call shows on TGT, unless a hostile is locked.)
  if (page === P_TGT && v.comm && !v.lock?.done && !dash.pages[side].includes(P_COM)) page = P_COM;
  // Out: snow, until it comes back (a Morvak pilot thumps it); the hull stays readable through it.
  if (fx.drop[side] > 0) {
    glass(L, 0.55);
    if (v.race === 6) thumpBack(side);
    if (fx.drop[side] > 0) {
      const hullF = clamp01(v.hull / Math.max(1, v.hullMax)), s = hullText(Math.round(hullF * 100), true);
      const tx = x + Math.floor((w - textWidth(s)) / 2), ty = y + Math.floor(h / 2) - 3;
      box(tx - 2, ty - 2, textWidth(s) + 4, 9, L.glass);
      txt(s, tx, ty, hullF > 0.3 ? AMBER : RED);
      if (v.race === 6 && fx.thump >= 0 && fx.thumpSide === side) thump(x + w * 0.5, y + 2);
      // (The master caution on its corner stays lit while the screen is out: it is red then.)
      if (side === 0 && !bridge) caution(v, x, y, w);
      return;
    }
    glass(L, 0);
  } else glass(L, 0);
  const hasTabs = dash.pages[side].length > 1 && h >= 22;
  const th = hasTabs ? 7 : 0;
  const cx = x + 2, cy = y + 2, cw = w - 4, ch = h - 4 - th;
  clipIn(cx, cy, cx + cw, cy + ch);
  switch (page) {
    case P_SHIP: pageShip(L, v, cx, cy, cw, ch); break;
    case P_DMG: pageDmg(L, v, cx, cy, cw, ch); break;
    case P_WPN: pageWpn(L, v, cx, cy, cw, ch); break;
    // (A bridge's scope as big as the glass allows, in the phosphor's full colour.)
    case P_TAC: { const r = Math.floor(Math.min(cw, ch + 2) / 2); scope(v, cx + Math.floor(cw / 2), cy + Math.floor(ch / 2), r, L.ink, mix(L.ink, WHITE, 0.45), L.dim, bridge); break; }
    case P_TGT: pageTgt(L, v, cx, cy, cw, ch); break;
    case P_COM: pageCom(L, v, cx, cy, cw, ch); break;
    case P_CRG: pageCrg(L, v, cx, cy, cw, ch); break;
    case P_NAV: navMap(L, v, cx, cy, cw, ch); break;
  }
  clipGlass(x, y, w, h, L.shape);
  if (hasTabs) tabs(L, side, x + 2, y + h - 7, w - 4);
  // A new page wipes in from the top through a band of static.
  const tw = dash.turned[side];
  if (tw < 0.2) {
    const wy = y + Math.floor((h * tw) / 0.2);
    for (let yy = wy; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (yy === wy) put(xx, yy, L.ink); else if (h32(xx + Math.floor(T * 60), yy) < 0.5) put(xx, yy, h32(yy, xx) > 0.6 ? L.dim : L.faint);
  }
  // A hit on this side: the picture tears for two frames.
  if (fx.tear[side] > 0) tear(x, y, w, h, side);
  // (A Morvak pilot's fist bounces back up off the screen it just thumped back on.)
  if (v.race === 6 && fx.thump >= 0 && fx.thumpSide === side) thump(x + w * 0.5, y + 2);
  if (side === 0 && !bridge) caution(v, x, y, w);
}

/** The hull as words: "HUL 72" (with `pct` a percent sign), cached by value (nothing is built each frame). */
const HULL_TEXT: string[] = [], HULL_PCT: string[] = [];
function hullText(n: number, pct = false): string {
  n = Math.max(0, Math.min(999, n | 0));
  const a = pct ? HULL_PCT : HULL_TEXT;
  return a[n] ??= pct ? `HULL ${n}%` : `HUL ${n}`;
}
/** A number as digits, cached by value. */
const DIGITS: string[] = [];
const digits = (n: number): string => { n = Math.max(0, Math.min(99999, Math.round(n))); return DIGITS[n] ??= `${n}`; };

// Words cut to fit: whole words only, a dot where some were left off; the last few kept (nothing is built each frame).
const FIT_S: string[] = [], FIT_K = new Int32Array(24), FIT_R: string[] = [];
let fitAt = 0;
function fitted(s: string, key: number): string | undefined {
  for (let i = 0; i < FIT_S.length; i++) if (FIT_K[i] === key && FIT_S[i] === s) return FIT_R[i];
  return undefined;
}
function remember(s: string, key: number, r: string): string {
  const i = fitAt++ % FIT_K.length;
  FIT_S[i] = s; FIT_K[i] = key; FIT_R[i] = r;
  return r;
}
/** `s` in at most `cols` letters: whole words, and a dot where it stops short (a first word too long for it is cut, with the dot). */
export function fitWords(s: string, cols: number): string {
  if (s.length <= cols) return s;
  if (cols <= 1) return '';
  const hit = fitted(s, cols);
  if (hit !== undefined) return hit;
  const end = s.lastIndexOf(' ', cols - 1);
  const r = end > 0 ? `${s.slice(0, end).replace(/[ :,(-]+$/, '')}.` : `${s.slice(0, cols - 1)}.`;
  return remember(s, cols, r);
}
const CLASS_NAME = ['FIGHTER', 'SHUTTLE', 'TRANSPORT', 'FREIGHTER', 'FRIGATE', 'DESTROYER', 'CRUISER', 'BATTLECRUISER', 'CARRIER', 'DREADNOUGHT'];
const CLASS_CODE = ['FTR', 'SHT', 'TRN', 'FRT', 'FRG', 'DST', 'CRU', 'BCR', 'CAR', 'DRD'];
/**
 * Her name in `cols` letters, what she is first: her class (or its three letters) and then the words of the rest of
 * her name that fit whole (ROGUE CLUTCH FIGHTER: FIGHTER ROGUE CLUTCH, FTR ROGUE). Without a class, her name cut to words.
 */
function targetName(label: string, cls: number | undefined, cols: number): string {
  if (cls === undefined || !CLASS_NAME[cls]) return fitWords(label, cols);
  const key = 100000 + cls * 1000 + cols;
  const hit = fitted(label, key);
  if (hit !== undefined) return hit;
  const name = CLASS_NAME[cls], at = label.indexOf(name);
  const rest = (at >= 0 ? `${label.slice(0, at)} ${label.slice(at + name.length)}` : label).replace(/[():]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = rest.split(' ');
  const build = (head: string): string => {
    let s = head;
    for (const w of words) { if (!w) continue; if (s.length + 1 + w.length > cols) break; s += ` ${w}`; }
    return s;
  };
  // (The full class with a word of the rest, else its code with as many as fit, else the class or its code alone.)
  let r = build(name);
  if (r === name && words[0] && name.length < cols) { const c = build(CLASS_CODE[cls]); if (c !== CLASS_CODE[cls]) r = c; }
  if (r.length > cols) r = CLASS_CODE[cls].length <= cols ? build(CLASS_CODE[cls]) : CLASS_CODE[cls].slice(0, cols);
  return remember(label, key, r);
}

/** Rows of the glass shifted sideways (a hit's tear). */
function tear(x: number, y: number, w: number, h: number, side: number): void {
  for (let b = 0; b < 3; b++) {
    const ry = y + Math.floor(h32(fx.scarN * 3 + b, side + Math.floor(fx.t * 50)) * (h - 2)), sh = 2 + Math.floor(h32(b, fx.scarN) * 4);
    for (let yy = ry; yy < ry + 2 && yy < y + h; yy++) {
      if (yy < 0 || yy >= OH) continue;
      const row = yy * OW;
      for (let xx = x + w - 1; xx >= x + sh; xx--) if (xx < OW && xx - sh >= 0 && inGlass(xx, yy)) O[row + xx] = O[row + xx - sh];
    }
  }
}

/**
 * A gloved fist coming down on a screen's top (a Morvak pilot's fix), the sleeve down from above: it falls for a
 * quarter second, lands (a burst of white), and bounces back up out of the way over the rest of the thump.
 */
const FIST_INK = hex(0x140c06), FIST = hex(0xd0a874), FIST_SHADE = hex(0x8c6840), FIST_LIT = hex(0xf4dcb0), FIST_CUFF = hex(0xe0743a), FIST_SLEEVE = hex(0x5a3e24);
function thump(x: number, y: number): void {
  const t = fx.thump;
  const dy = t < 0.25 ? -18 + (t / 0.25) * 18 : -Math.sin(Math.min(1, (t - 0.25) / 0.45) * Math.PI * 0.5) * 16;
  X0 = 0; Y0 = 0; X1 = OW; Y1 = OH; SHP = 0; GX = 0; GY = 0; GW = OW; GH = OH;
  x = Math.round(x);
  const fy = Math.round(y + dy);
  // The sleeve and its cuff, from above; then the fist, outlined dark so it stands off any wall.
  box(x - 4, fy - 30, 9, 22, FIST_INK);
  box(x - 3, fy - 30, 7, 22, FIST_SLEEVE);
  box(x - 1, fy - 30, 1, 22, mix(FIST_SLEEVE, FIST_LIT, 0.2));
  box(x - 5, fy - 10, 11, 4, FIST_INK);
  box(x - 4, fy - 9, 9, 2, FIST_CUFF);
  for (let j = -7; j <= 5; j++) for (let i = -7; i <= 7; i++) {
    const inside = (Math.abs(i) <= 6 && Math.abs(j) <= 4) || (Math.abs(i) <= 5 && Math.abs(j) <= 5);
    if (!inside) continue;
    const edge = Math.abs(i) === 6 || j === -5 || j === 5 || (Math.abs(i) === 5 && Math.abs(j) === 5);
    put(x + i, fy + j, edge ? FIST_INK : j >= 3 ? FIST_SHADE : j <= -3 && i < 0 ? FIST_LIT : FIST);
  }
  // The knuckles along its foot, and the thumb across the front.
  for (let k = -1; k <= 2; k++) put(x - 4 + k * 3, fy + 2, FIST_INK);
  box(x - 4, fy - 1, 6, 1, FIST_SHADE);
  if (t > 0.2 && t < 0.4) for (let k = 0; k < 7; k++) { put(x - 10 + k * 3, fy + 7, WHITE); put(x - 9 + k * 3, fy + 8, mix(WHITE, AMBER, 0.5)); }
}

/** The master caution: a small lamp on the left screen's corner, the race's shape. Red with a missile in or the hull under 30%, amber with the shields down; a page press acknowledges it. */
const CAUTION_SHAPE = [0b0110111111110110, 0b1111100110011111, 0b0110111111100100, 0b1111111111111111, 0b0110111111110110, 0b0110111111110110, 0b1111111111111111, 0b0110100110010110, 0b0110111111110110];
let cautionWas = 0;
function caution(v: CockpitView, x: number, y: number, w: number): void {
  const sig = v.sig;
  const red = sig ? sigMode(sig[S_MSL]) !== M_OFF || (sigMode(sig[S_HUL]) === M_BLINK) : v.hull < v.hullMax * 0.3;
  const amber = !red && (sig ? sigCol(sig[S_SHD]) === 3 && sigMode(sig[S_SHD]) !== M_OFF : false);
  const now = red ? 2 : amber ? 1 : 0;
  // (Something new, or worse, takes the acknowledgement back.)
  if (now > cautionWas) dash.ack = false;
  cautionWas = now;
  const lit = now > 0 && !dash.ack && Math.floor(T * 4) % 2 === 0;
  const c = lit ? (now === 2 ? RED : AMBER) : mix(hex(0x101014), now === 2 ? RED : now === 1 ? AMBER : hex(0x606060), 0.25);
  const bits = CAUTION_SHAPE[v.race] ?? CAUTION_SHAPE[0];
  const px = x + w - 1, py = y - 3;
  X0 = 0; Y0 = 0; X1 = OW; Y1 = OH; SHP = 0; GX = 0; GY = 0; GW = OW; GH = OH;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if ((bits >> (15 - j * 4 - i)) & 1) put(px + i, py + j, i === 0 && j <= 1 && lit ? mix(c, WHITE, 0.5) : c);
}

// ---- SHIP -------------------------------------------------------------------------------------------------

function pageShip(L: Look, v: CockpitView, cx: number, cy: number, cw: number, ch: number): void {
  const S = Math.min(ch, Math.round(cw * 0.6)), R = Math.floor(S / 2) - 1, rcx = cx + Math.floor(S / 2), rcy = cy + Math.floor(ch / 2);
  const sf = v.shieldMax > 0 ? clamp01(v.shield / v.shieldMax) : 0;
  ring(L, v, rcx, rcy, R, sf);
  plan(L, v, rcx, rcy, Math.max(4, R - 4), false);
  // Hull in big digits, and the bars under it, each with a ghost of what was just lost.
  const rx = cx + S + 2, rw = cx + cw - rx;
  const hullF = clamp01(v.hull / Math.max(1, v.hullMax));
  const hc = hullF > 0.6 ? GREEN : hullF > 0.3 ? AMBER : Math.floor(T * 4) % 2 ? RED : mix(RED, L.glass, 0.4);
  const n = Math.round(hullF * 100), pct = digits(n);
  let y = cy;
  if (ch >= 26 && rw >= pct.length * 8 + 2) { big(pct, rx, y, hc); txt('%', rx + pct.length * 8, y + 5, L.dim); y += 12; }
  else { txt(hullText(n), rx, y, hc); y += 7; }
  const rows = Math.max(1, Math.min(3, Math.floor((cy + ch - y) / 5)));
  const step = Math.floor((cy + ch - y) / rows);
  // (Rows closer than six pixels: no letters, the bars' fixed colours say which is which.)
  const lab = step >= 6, bx = lab ? rx + 5 : rx, bw = rx + rw - bx;
  for (let r = 0; r < rows; r++) {
    const f = r === 0 ? sf : r === 1 ? v.boost : v.fuel ? v.fuel.n / Math.max(1, v.fuel.max) : 0, col = r === 0 ? CYAN : r === 1 ? GOLD : L.ink;
    if (lab) txt(r === 0 ? 'S' : r === 1 ? 'B' : 'F', rx, y, L.dim);
    bar(bx, y + 1, bw, 3, f, col, L.faint, fx.ghost[r + 1], mix(col, L.glass, 0.55));
    y += step;
  }
}

/** Her plan points right (cockpit/picture.ts): on the shield ring her nose is at three o'clock, her starboard at six. */
const NOSE_RIGHT = Math.PI / 2;
/** The shield ring round her plan: twelve segments lit as strong as the shield; the one facing each live ripple flashes; a red tick for each hull hit. */
function ring(L: Look, v: CockpitView, cx: number, cy: number, R: number, sf: number): void {
  const down = v.shieldMax > 0 && sf <= 0.01;
  for (let k = 0; k < 12; k++) {
    let c = down ? (k % 2 === 0 ? mix(L.glass, AMBER, 0.55) : L.faint) : v.shieldMax > 0 ? mix(L.glass, CYAN, 0.25 + 0.75 * sf) : L.faint;
    const sh = v.shieldHits;
    if (sh) for (let i = 0; i < sh.n; i++) {
      const b = sh.at[i * 2], age = sh.at[i * 2 + 1];
      const seg = ((Math.round((b + NOSE_RIGHT) / (Math.PI / 6)) % 12) + 12) % 12;
      if (seg === k) c = age < FLASH ? WHITE : mix(c, CYAN, 0.8);
    }
    for (let a = -11; a <= 11; a += 2) {
      const ang = (k * 30 + a) * (Math.PI / 180);
      put(cx + Math.sin(ang) * R, cy - Math.cos(ang) * R, c);
      put(cx + Math.sin(ang) * (R - 1), cy - Math.cos(ang) * (R - 1), c);
    }
  }
  const hh = v.hullHits;
  if (hh) for (let i = 0; i < 4 && i < hh.n; i++) {
    const age = hh.now - hh.ring[i * 2 + 1];
    if (age < 0 || age > 1.6) continue;
    const b = hh.ring[i * 2] + NOSE_RIGHT, c = age < FLASH ? WHITE : RED;
    for (let d = -1; d <= 2; d++) put(cx + Math.sin(b) * (R - d), cy - Math.cos(b) * (R - d), c);
  }
}

/**
 * `crisp`: her plan at a whole-number scale on whole pixels (each pixel a whole k x k block of her picture), so her
 * outline holds still and sharp; game/cockpit3d.ts sets it for the Helios mesh's screens. Off, every other seat as before.
 * (Written with the local coding model, qwen3-coder-next.)
 */
export const planOpts = { crisp: false };
/** Which pixels of the last plan drawn are her (the scars stay on her): its box and a mask, kept. */
const PLAN_MASK = new Uint8Array(96 * 96);
/**
 * Her own ship (her picture from above and behind, nose up: cockpit/picture.ts) fitted to the box round (cx, cy),
 * half-size r tall and rw wide, shaded in the screen's ink; on DMG in the hull's colour, scarred where hit, the
 * newest scar pulsing. Each pixel averages the picture's pixels under it, so her outline stays clean at any size.
 */
function plan(L: Look, v: CockpitView, cx: number, cy: number, r: number, scarred: boolean, rw = r): void {
  const hullF = clamp01(v.hull / Math.max(1, v.hullMax));
  const tone = scarred ? (hullF > 0.6 ? GREEN : hullF > 0.3 ? AMBER : RED) : L.ink;
  const edge = mix(L.glass, tone, 0.9);
  const w = Math.min(96, rw * 2), h = Math.min(96, r * 2), x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2);
  const pic = v.model ? planPicture(v.model) : null;
  if (!pic) {
    // (No model, or her picture not drawn yet: a chevron stands in.)
    if (!v.model) for (let j = 0; j < h; j++) { const half = Math.round((j / h) * rw * 0.8); put(cx - half, y0 + j, edge); put(cx + half, y0 + j, edge); }
    return;
  }
  const bw = pic.x1 - pic.x0, bh = pic.y1 - pic.y0;
  const k = planOpts.crisp ? Math.max(1, Math.ceil(Math.max(bw / w, bh / h))) : Math.max(bw / w, bh / h, 0.5);
  const ox = x0 + (planOpts.crisp ? Math.round((w - bw / k) / 2) : (w - bw / k) / 2), oy = y0 + (planOpts.crisp ? Math.round((h - bh / k) / 2) : (h - bh / k) / 2);
  const lum = pic.lum;
  PLAN_MASK.fill(0, 0, w * h);
  for (let j = 0; j < h; j++) {
    const sy0 = pic.y0 + (y0 + j - oy) * k, sy1 = sy0 + k;
    if (sy1 <= pic.y0 || sy0 >= pic.y1) continue;
    for (let i = 0; i < w; i++) {
      const sx0 = pic.x0 + (x0 + i - ox) * k, sx1 = sx0 + k;
      if (sx1 <= pic.x0 || sx0 >= pic.x1) continue;
      // (The picture's pixels under this one: how much of it is her, and how bright.)
      let n = 0, hit = 0, sum = 0;
      for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
        if (sy < 0 || sy >= PIC_H) continue;
        for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
          if (sx < 0 || sx >= PIC_W) continue;
          n++;
          const l = lum[sy * PIC_W + sx];
          if (l) { hit++; sum += l; }
        }
      }
      if (!n || hit * 2 < n) continue;
      PLAN_MASK[j * w + i] = 1;
      const f = sum / hit / 255;
      put(x0 + i, y0 + j, mix(L.glass, tone, scarred ? 0.3 + 0.55 * f : 0.22 + 0.78 * f));
    }
  }
  // Her outline, lit: a clean edge where she meets the glass.
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!PLAN_MASK[j * w + i]) continue;
    if (i === 0 || j === 0 || i === w - 1 || j === h - 1 || !PLAN_MASK[j * w + i - 1] || !PLAN_MASK[j * w + i + 1] || !PLAN_MASK[(j - 1) * w + i] || !PLAN_MASK[(j + 1) * w + i]) put(x0 + i, y0 + j, edge);
  }
  if (!scarred) return;
  const n = Math.min(12, fx.scarN);
  for (let s = 0; s < n; s++) {
    const o = ((fx.scarN - 1 - s) % 12) * 2, b = fx.scars[o], d = fx.scars[o + 1];
    // (Her nose to the right: a hit from ahead scars her right end, one from starboard her lower side.)
    const sx = cx + Math.cos(b) * (w / 2) * (1 - d * 0.6), sy = cy + Math.sin(b) * (h / 2) * (1 - d * 0.6);
    const newest = s === 0 && since(fx.hitT) < 3;
    const c = newest ? (Math.floor(T * 4) % 2 ? RED : WHITE) : mix(L.glass, hex(0x401008), 0.8);
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      if (i * i + j * j > 4 + (h32(i + s * 5, j) > 0.5 ? 1 : 0)) continue;
      const fx0 = Math.round(sx + i - x0), fy0 = Math.round(sy + j - y0);
      if (fx0 >= 0 && fy0 >= 0 && fx0 < w && fy0 < h && PLAN_MASK[fy0 * w + fx0]) put(sx + i, sy + j, i === 0 && j === 0 ? mix(c, RED, 0.5) : c);
    }
  }
}

// ---- DMG --------------------------------------------------------------------------------------------------

const SYS = ['engines', 'shields', 'weapons', 'reactor', 'bridge'], SYS_CODE = ['ENG', 'SHD', 'WPN', 'RCT', 'BRG'];
function pageDmg(L: Look, v: CockpitView, cx: number, cy: number, cw: number, ch: number): void {
  const colW = cw >= 50 ? 16 : 0;
  const pw = cw - colW - 1, r = Math.floor(ch / 2) - 1, rw = Math.floor(pw / 2) - 1;
  plan(L, v, cx + Math.floor(pw / 2), cy + Math.floor(ch / 2), r, true, rw);
  const hullF = clamp01(v.hull / Math.max(1, v.hullMax));
  { const n = digits(hullF * 100), c = hullF > 0.6 ? GREEN : hullF > 0.3 ? AMBER : RED; txt(n, cx, cy, c); txt('%', cx + n.length * 4, cy, c); }
  if (!colW) return;
  const x = cx + cw - colW + 1, rows = Math.min(5, Math.floor(ch / 6));
  for (let i = 0; i < rows; i++) {
    const down = v.down?.includes(SYS[i]) ?? false;
    if (down) box(x - 1, cy + i * 6 - 1, colW - 1, 7, Math.floor(T * 4) % 2 ? mix(RED, L.glass, 0.3) : mix(RED, L.glass, 0.6));
    txt(SYS_CODE[i], x, cy + i * 6, down ? WHITE : L.dim);
  }
}

// ---- WPN --------------------------------------------------------------------------------------------------

const GUN_CODE = ['LAS', 'CAN', 'FLK', 'PLS', 'RAL', 'MSL'];
const BAT_CODE = ['HLM', 'PRT', 'STB', 'PD'];
function pageWpn(L: Look, v: CockpitView, cx: number, cy: number, cw: number, ch: number): void {
  const step = ch >= 30 ? 7 : 6;
  let y = cy;
  const rowsLeft = (): number => Math.floor((cy + ch - y) / step);
  const bx = cx + 13, bw = cw - 13;
  if (v.mounts && v.mounts.length) {
    // A warship's batteries: a dot a gun, filling as it reloads, in the colour of the friend who works it.
    for (let b = 0; b < 4 && rowsLeft() > (v.wing ? 1 : 0); b++) {
      let any = false, k = 0;
      for (const m of v.mounts) {
        if (m.battery !== b) continue;
        if (!any) { txt(BAT_CODE[b], cx, y, L.dim); any = true; }
        const dx = bx + k * 5;
        if (dx + 4 > cx + cw) break;
        const fill = Math.round(clamp01(m.reload) * 4);
        const c = m.down ? RED : m.colour ? m.colour : m.reload >= 1 ? GREEN : L.ink;
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) put(dx + i, y + j, 4 - j <= fill ? c : i === 0 || i === 3 || j === 0 || j === 3 ? L.faint : L.glass);
        k++;
      }
      if (any) y += step;
    }
    if (v.wing && rowsLeft() > 0) {
      const wg = v.wing;
      txt('WNG', cx, y, L.dim);
      if (wg.down) txt('BAY DOWN', bx, y, RED);
      else if (wg.out) { for (let i = 0; i < wg.size; i++) box(bx + i * 4, y + 1, 3, 3, i < wg.out ? CYAN : L.faint); }
      else if (wg.cd > 0) { const n = digits(Math.ceil(wg.cd)); txt(n, bx, y, L.ink); txt('S', bx + n.length * 4, y, L.ink); }
      else txt('READY', bx, y, Math.floor(BEAT) % 2 ? GREEN : mix(GREEN, L.glass, 0.4));
      y += step;
    }
  } else if (v.guns) {
    // Each nose gun's beat: the beat in four sixteenths, the ones it fires on marked, the playhead lit, a shot flashing white.
    const line = v.line ?? BEAT * 4, cur = Math.floor(line), start = Math.floor(line / 4) * 4;
    const cellW = Math.max(3, Math.min(7, Math.floor((bw - 18) / 4)));
    for (let i = 0; i < v.guns.length && rowsLeft() > 2; i++) {
      const g = v.guns[i];
      txt(GUN_CODE[g.weapon] ?? 'GUN', cx, y, L.dim);
      for (let c = 0; c < 4; c++) {
        // (A beat in four sixteenths: the gun's lines filled, ready green, still loading dim; a shot white; the playhead underlined.)
        const l = start + c, fires = l % Math.max(1, g.pace) === 0, ready = l >= g.next, here = l === cur;
        const flash = here && since(fx.shotT[i]) < FLASH;
        const col = flash ? WHITE : fires ? (ready ? (v.inArc === false ? AMBER : GREEN) : mix(L.glass, L.ink, 0.35)) : L.faint;
        const x = bx + c * (cellW + 2);
        if (fires || flash) box(x, y, cellW, 4, col); else box(x + (cellW >> 1), y + 2, 1, 1, col);
        if (here) box(x, y + 5, cellW, 1, PULSE_ON ? L.ink : L.dim);
      }
      const note = g.pace >= 8 ? '1/2' : g.pace >= 4 ? '1/4' : g.pace >= 2 ? '1/8' : '1/16';
      txt(note, bx + 4 * (cellW + 2) + 1, y, L.faint);
      y += step;
    }
  }
  // The rack: dark, amber as the lock builds, red when it is done; QUEUED while a launch order stands; its reload.
  if (v.rack && rowsLeft() > 1) {
    const lk = v.lock;
    txt('MSL', cx, y, L.dim);
    const lc = lk?.done ? RED : lk?.on ? AMBER : L.faint;
    box(bx, y, 5, 5, lk?.done ? (Math.floor(T * 4) % 2 ? RED : mix(RED, WHITE, 0.3)) : mix(L.glass, lc, 0.4));
    if (lk?.on && !lk.done) box(bx, y + 5 - Math.round(lk.t * 5), 5, Math.round(lk.t * 5), AMBER);
    if (v.rack.queued) txt('QUE', bx + 7, y, Math.floor(BEAT * 2) % 2 ? WHITE : L.ink);
    else bar(bx + 7, y + 1, bw - 7, 3, v.rack.reload, v.rack.reload >= 1 ? GREEN : L.ink, L.faint);
    y += step;
  }
  // The special: its bar, and READY flashing in on the beat when it comes back.
  const sp = v.special;
  if (sp && rowsLeft() > 0) {
    txt('SPC', cx, y, L.dim);
    const c = sp.state === 'active' ? GOLD : sp.state === 'charge' ? WHITE : sp.state === 'ready' ? GREEN : L.ink;
    if (sp.state === 'ready') {
      const lit = sp.flash > 0 || (v.pulse !== false ? BEAT - Math.floor(BEAT) < 0.5 : true);
      txt('READY', bx, y, lit ? GREEN : mix(GREEN, L.glass, 0.5));
    } else bar(bx, y + 1, bw, 3, sp.frac, c, L.faint);
  }
}

// ---- TGT --------------------------------------------------------------------------------------------------

function pageTgt(L: Look, v: CockpitView, cx: number, cy: number, cw: number, ch: number): void {
  const pw = Math.min(Math.round(ch * 1.35), Math.round(cw * 0.5)), ph = ch;
  const t = v.target;
  const rx = cx + pw + 3, rw = cx + cw - rx;
  if (!t) {
    // Her death: what is left of her scatters under KILL.
    const k = since(fx.killT);
    const cols = Math.floor((rw + 1) / 4);
    if (k < 1.4) { kill(L, cx, cy, pw, ph, k); txt('KILL', rx, cy, RED); if (fx.killName) txt(targetName(fx.killName, fx.killCls, cols), rx, cy + 7, L.dim); return; }
    // Nothing targeted: an arrow to the nearest hostile, and its range.
    const n = v.nearest;
    if (n) {
      const ax = cx + pw / 2, ay = cy + ph / 2, r = Math.min(pw, ph) / 2 - 2;
      const tx = ax + Math.sin(n.b) * r, ty = ay - Math.cos(n.b) * r;
      ln(ax, ay, tx, ty, L.dim);
      for (let s = -1; s <= 1; s += 2) ln(tx, ty, tx - Math.sin(n.b + s * 0.5) * 4, ty + Math.cos(n.b + s * 0.5) * 4, RED);
      txt(cols >= 7 ? 'NEAREST' : 'NEAR', rx, cy, L.dim);
      range(L, n.d, rx, cy + 7, rw, ch, 0);
    } else txt(cols >= 9 ? 'NO TARGET' : 'NO TGT', rx, cy, Math.floor(T * 1.5) % 2 ? L.dim : L.faint);
    return;
  }
  // The picture: hers, live; her footprint until it is rendered.
  const pic = t.model ? picture(t.model, t.aspect ?? 0, t.roll ?? 0) : null;
  if (pic) drawPicture(L, pic.lum, cx, cy, pw, ph);
  else if (t.model) {
    const fp = footprint(t.model, Math.max(4, pw - 6), Math.max(4, ph - 6));
    for (let j = 0; j < fp.h; j++) for (let i = 0; i < fp.w; i++) if (fp.px[j * fp.w + i] === 2) put(cx + 3 + i, cy + 3 + j, L.dim);
  }
  // A new target wipes in through static.
  const nt = since(fx.newT);
  if (nt < 0.3) {
    const wy = cy + Math.floor((ph * nt) / 0.3);
    for (let yy = wy; yy < cy + ph; yy++) for (let xx = cx; xx < cx + pw; xx++) put(xx, yy, h32(xx + Math.floor(T * 60), yy) < 0.5 ? L.dim : L.glass);
  }
  shieldArcs(L, t, cx, cy, pw, ph);
  brackets(v, cx, cy, pw, ph, L);
  // What she is and her name in her role's colour (whole words), her range, how her hull stands, and what can be done with her.
  txt(targetName(t.label, t.cls, Math.floor((rw + 1) / 4)), rx, cy, t.colour ?? RED);
  let y = cy + 7;
  y += range(L, t.dist, rx, y, rw, ch, t.closing ?? 0);
  if (y + 3 <= cy + ch) { bar(rx, y, rw, 2, t.hull, L.ink, L.faint); if (t.shield > 0) bar(rx, y + 3, rw, 1, t.shield, CYAN, L.glass); y += 5; }
  const st = t.state ?? '';
  if (st && (st !== 'locking' || Math.floor(T * 4) % 2 === 0)) {
    const c = st === 'locking' ? AMBER : st === 'lock' ? RED : st === 'board' ? GREEN : L.dim;
    if (cy + ch - 5 >= y) txt(st === 'locking' ? 'LOCKING' : st === 'lock' ? 'LOCK' : st === 'board' ? (rw >= 4 * 20 ? 'SHIELDS DOWN - BOARD' : 'BOARD') : 'DERELICT', rx, cy + ch - 5, c);
    else {
      // (No room left in the column: over the picture's foot, on a strip of glass.)
      const label = st === 'locking' ? 'LOCKING' : st === 'lock' ? 'LOCK' : st === 'board' ? 'BOARD' : 'DERELICT';
      const lx = cx + Math.max(1, Math.floor((pw - textWidth(label)) / 2)), ly = cy + ph - 6;
      box(lx - 1, ly - 1, textWidth(label) + 2, 7, L.glass);
      txt(label, lx, ly, c);
    }
  }
}

const KM_TENTHS: string[] = [];
/** The range: in big digits where there is room, its tenths rolling; an arrow for closing (down) or opening (up). Returns the rows used. */
function range(L: Look, d: number, x: number, y: number, w: number, ch: number, closing: number): number {
  const km = d >= 1000;
  const v = km ? d / 1000 : d;
  const s = km && v < 10 ? (KM_TENTHS[Math.round(v * 10)] ??= (Math.round(v * 10) / 10).toFixed(1)) : digits(v);
  const unit = km ? 'K' : 'M';
  const bigOk = ch >= 24 && w >= s.length * 8 + 6;
  let used: number;
  if (bigOk) {
    big(s, x, y, L.ink);
    // (The last digit rolls: a sliver of the next one shows as the range runs.)
    const roll = (v * (km && v < 10 ? 10 : 1)) % 1;
    if (Math.abs(closing) > 1 && roll > 0.15 && roll < 0.85) box(x + (s.length - 1) * 8, y + (closing > 0 ? 0 : 9), 6, 1, L.dim);
    txt(unit, x + s.length * 8, y + 5, L.dim);
    used = 12;
  } else { txt(s, x, y, L.ink); txt(unit, x + s.length * 4, y, L.ink); used = 7; }
  if (Math.abs(closing) > 1) {
    const ax = x + (bigOk ? s.length * 8 + 5 : (s.length + 1) * 4 + 2), ay = y + 1;
    const c = closing > 0 ? AMBER : L.dim;
    for (let j = 0; j < 3; j++) for (let i = -j; i <= j; i++) put(ax + 2 + i, closing > 0 ? ay + 3 - j + 1 : ay + j, c);
  }
  return used;
}

/** Her shield in four arcs round the picture (her bow up): lit as strong as it is, flashing where shots land. */
function shieldArcs(L: Look, t: NonNullable<CockpitView['target']>, x: number, y: number, w: number, h: number): void {
  const cx = x + w / 2, cy = y + h / 2, rx = w / 2 - 1, ry = h / 2 - 1;
  for (let q = 0; q < 4; q++) {
    let c = t.shield > 0.01 ? mix(L.glass, CYAN, 0.2 + 0.6 * t.shield) : L.faint;
    const rp = t.ripples;
    if (rp) for (let i = 0; i < rp.n; i++) {
      const b = rp.at[i * 2], age = rp.at[i * 2 + 1];
      const qq = ((Math.round(b / (Math.PI / 2)) % 4) + 4) % 4;
      if (qq === q) c = age < FLASH ? WHITE : CYAN;
    }
    for (let a = -30; a <= 30; a += 4) {
      const ang = (q * 90 + a) * (Math.PI / 180);
      put(cx + Math.sin(ang) * rx, cy - Math.cos(ang) * ry, c);
    }
  }
}

/** Corner brackets round the picture: they step in as the lock builds (one step a tick) and close solid red when it holds. */
function brackets(v: CockpitView, x: number, y: number, w: number, h: number, L: Look): void {
  const lk = v.lock;
  if (!lk || (!lk.on && !lk.done)) return;
  const step = lk.done ? 4 : Math.floor(lk.t * 4);
  const ins = (4 - step) * 1 + 1, c = lk.done ? RED : AMBER, arm = lk.done ? 6 : 4;
  const x0 = x + ins - 1, y0 = y + ins - 1, x1 = x + w - ins, y1 = y + h - ins;
  for (let q = 0; q < 4; q++) {
    const px = q & 1 ? x1 : x0, py = q & 2 ? y1 : y0, sx = q & 1 ? -1 : 1, sy = q & 2 ? -1 : 1;
    for (let k = 0; k < arm; k++) { put(px + sx * k, py, c); put(px, py + sy * k, c); }
  }
  if (lk.done) box(x + w / 2 - 1, y + h / 2 - 1, 2, 2, L.ink === RED ? WHITE : RED);
}

/** The picture into the box, in the race's way: brightness through its ramp, then its own touch. */
function drawPicture(L: Look, lum: Uint8Array, x: number, y: number, w: number, h: number): void {
  // Fit 64 x 48 in the box, nearest sampling, centred.
  const k = Math.max(PIC_W / w, PIC_H / h), ox = x + (w - PIC_W / k) / 2, oy = y + (h - PIC_H / k) / 2;
  const breath = L.pic === 4 ? 0.62 + 0.38 * Math.sin(T * 1.6) : 1;
  const ocx = x + w / 2, ocy = y + h / 2;
  // The cameo's oval frame first (a Dreyne's sepia picture sits in it), then the picture in it.
  if (L.pic === 6) for (let a = 0; a < 64; a++) { const t = (a / 64) * 6.283; put(ocx + Math.cos(t) * (w / 2 - 0.5), ocy + Math.sin(t) * (h / 2 - 0.5), L.ramp[a & 1 ? 9 : 12]); }
  const roll = Math.floor(T * 10) % Math.max(1, h);
  for (let j = 0; j < h; j++) {
    const sy = Math.floor((y + j - oy) * k);
    if (sy < 0 || sy >= PIC_H) continue;
    for (let i = 0; i < w; i++) {
      const sx = Math.floor((x + i - ox) * k);
      if (sx < 0 || sx >= PIC_W) continue;
      const px = x + i, py = y + j;
      let l = lum[sy * PIC_W + sx];
      switch (L.pic) {
        case 1: {
          // Lines: only the edges of her shape and of its big changes in light.
          if (!l) continue;
          const e = (sx > 0 ? lum[sy * PIC_W + sx - 1] : 0), n = (sy > 0 ? lum[(sy - 1) * PIC_W + sx] : 0);
          const r = (sx < PIC_W - 1 ? lum[sy * PIC_W + sx + 1] : 0), s = (sy < PIC_H - 1 ? lum[(sy + 1) * PIC_W + sx] : 0);
          if (e && n && r && s && Math.abs(e - r) + Math.abs(n - s) < 70) continue;
          l = 255;
          break;
        }
        case 7: {
          // Mosaic: her picture in 3 x 3 tiles, each one colour (its corner's), a dark grout between.
          const gx = (px - x) % 3, gy = (py - y) % 3;
          if (gx === 2 || gy === 2) { if (l) put(px, py, L.glass); continue; }
          const tx = Math.floor((x + (px - x - gx) - ox) * k), ty = Math.floor((y + (py - y - gy) - oy) * k);
          if (tx >= 0 && ty >= 0 && tx < PIC_W && ty < PIC_H) l = lum[ty * PIC_W + tx];
          break;
        }
        default: break;
      }
      if (!l) continue;
      let f = (l / 255) * breath;
      if (L.pic === 0) { if ((px + py) % 3 === 0 && f < 0.85) f *= 0.25; else if (f < 0.3 && ((px - py) & 1)) continue; } // engraved: diagonal hatching, cross-hatched in the dark
      if (L.pic === 3) f *= (py & 1) ? 0.35 : 1.15; // raster lines
      if (L.pic === 5 && (h32(px + Math.floor(T * 24) * 13, py) < 0.2 || py - y === roll)) { put(px, py, L.dim); continue; } // the CRT's snow and its rolling bar
      if (L.pic === 6 && ((px - ocx) / (w / 2 - 2)) ** 2 + ((py - ocy) / (h / 2 - 2)) ** 2 > 1) continue; // inside the cameo's oval
      put(px, py, L.ramp[Math.max(1, Math.min(15, Math.round(f * 15)))]);
    }
  }
}

/** Her last picture's pixels scattering outward (`k` seconds since she died). */
function kill(L: Look, x: number, y: number, w: number, h: number, k: number): void {
  const cx = x + w / 2, cy = y + h / 2;
  for (let n = 0; n < 60; n++) {
    const a = h32(n, 1) * 6.283, r = (2 + h32(n, 2) * 6) + k * (12 + h32(n, 3) * 30);
    const c = k < FLASH ? WHITE : h32(n, 4) > 0.6 ? AMBER : L.ink;
    if (h32(n, 5) < k / 1.4) continue;
    put(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.75, c);
  }
}

// ---- COM --------------------------------------------------------------------------------------------------

function pageCom(L: Look, v: CockpitView, cx: number, cy: number, cw: number, ch: number): void {
  const c = v.comm;
  if (!c) {
    // Idle: the feed's last four lines.
    const f = v.feed;
    if (!f || !f.length) { txt('NO TRAFFIC', cx, cy, L.faint); return; }
    const rows = Math.min(4, Math.floor((ch + 1) / 6), f.length), cols = Math.floor((cw + 1) / 4);
    for (let i = 0; i < rows; i++) {
      const m = f[f.length - rows + i];
      txt(fitWords(m.text, cols), cx, cy + i * 6, m.age < 3 ? mix(m.color, L.ink, 0.3) : L.dim);
    }
    return;
  }
  // The speaker, live (1:1, the HUD's own portrait: one face, one blink); a voice only for a hail.
  let tx = cx;
  if (c.face) {
    const p = contactPortrait(c.face);
    const fy = cy + Math.max(1, Math.floor((ch - PH) / 2));
    p.draw(FB, cx + 1, fy, c.color, v.dt ?? 0, T, c.text, c.chars, X0, Y0, X1, Y1);
    if (c.rec) recordingFx(FB, cx + 1, fy, T, X0, Y0, X1, Y1);
    tx = cx + PW + 4;
  } else {
    // (No face for a hail: the voice's static.)
    const bw = Math.min(PW, Math.floor(cw * 0.3));
    for (let j = 0; j < ch; j++) for (let i = 0; i < bw; i++) put(cx + i, cy + j, h32(i + Math.floor(T * 30), j) < 0.4 ? mix(L.glass, c.color, 0.4) : L.glass2);
    tx = cx + bw + 3;
  }
  const savedX0 = X0;
  X0 = tx;
  // (On a narrow screen a long name gives up its first name's letters: "C. VANN".)
  let name = c.name;
  const room = Math.floor((X1 - tx + 1) / 4), sp = name.indexOf(' ');
  if (name.length > room && sp > 1) name = `${name[0]}.${name.slice(sp)}`;
  txt(name, tx, cy, c.color);
  // A recording says so beside the name; on a narrow screen as plain red text where the voice line goes.
  let tagUnder = false;
  if (c.rec) {
    const nameW = name.length * 4 + 3;
    if (tx + nameW + REC_TAG_W <= X1) drawRecTag(FB, tx + nameW, cy - 1);
    else { txt('RECORDING', tx, cy + 7, hex(0xffb4aa)); tagUnder = true; }
  }
  // A voice line under the name while the words come out (not under a narrow screen's tag).
  const talking = c.chars < c.text.length;
  const wy = cy + 8, ww = cx + cw - tx;
  for (let i = 0; i < ww && !tagUnder; i++) {
    const a = talking ? Math.sin(i * 0.9 + T * 23) * Math.sin(i * 0.23 - T * 5) * 2.5 : 0;
    put(tx + i, wy + Math.round(a), talking ? L.ink : L.faint);
  }
  if (c.hide) { X0 = savedX0; return; }
  // The line so far, wrapped; the last rows that fit.
  const cols = Math.max(4, Math.floor((ww + 1) / 4)), shown = Math.min(c.text.length, Math.floor(c.chars));
  const rows = Math.max(1, Math.floor((cy + ch - (wy + 4)) / 6));
  let lines = 0, start = 0;
  const ends = WRAP;
  while (start < shown && lines < WRAP.length) {
    let end = Math.min(shown, start + cols);
    if (end < shown) { const sp = c.text.lastIndexOf(' ', end); if (sp > start) end = sp; }
    ends[lines++] = end;
    start = end + (c.text[end] === ' ' ? 1 : 0);
  }
  const first = Math.max(0, lines - rows);
  let s0 = first === 0 ? 0 : ends[first - 1] + (c.text[ends[first - 1]] === ' ' ? 1 : 0);
  for (let i = first; i < lines; i++) {
    txt(c.text.slice(s0, ends[i]), tx, wy + 4 + (i - first) * 6, WHITE);
    s0 = ends[i] + (c.text[ends[i]] === ' ' ? 1 : 0);
  }
  X0 = savedX0;
}
const WRAP = new Int32Array(24);

// ---- CRG --------------------------------------------------------------------------------------------------

const GOOD_CODE = ['FUL', 'MIN', 'WPN', 'MED', 'CTB', 'TEC', 'RES'];
function pageCrg(L: Look, v: CockpitView, cx: number, cy: number, cw: number, ch: number): void {
  const c = v.cargo;
  if (!c) { txt('NO HOLD', cx, cy, L.faint); return; }
  let used = 0, kinds = 0;
  for (const u of c.units) { used += u; if (u) kinds++; }
  txt('HOLD', cx, cy, L.dim);
  const un = digits(used), cn = digits(c.cap), hc = used >= c.cap ? AMBER : L.ink;
  txt(un, cx + 18, cy, hc); txt('/', cx + 18 + un.length * 4, cy, hc); txt(cn, cx + 22 + un.length * 4, cy, hc);
  let y = cy + 7;
  const last = c.dest ? cy + ch - 6 : cy + ch;
  // A row a good while they fit; the goods left over in one more row (+2 MORE: 3), so the rows add up to the hold.
  const fit = Math.max(0, Math.floor((last - y + 1) / 6)), shown = kinds <= fit ? kinds : Math.max(0, fit - 1);
  let k = 0, rest = 0, restKinds = 0;
  for (let g = 0; g < c.units.length; g++) {
    if (!c.units[g]) continue;
    if (k++ >= shown) { rest += c.units[g]; restKinds++; continue; }
    txt(GOOD_CODE[g] ?? '???', cx, y, L.dim);
    bar(cx + 13, y + 1, cw - 26, 3, c.units[g] / Math.max(1, c.cap), g === 4 ? AMBER : L.ink, L.faint);
    txt(digits(c.units[g]), cx + cw - 11, y, L.ink);
    y += 6;
  }
  if (restKinds && y + 5 <= last) {
    const rk = digits(restKinds);
    txt('+', cx, y, L.dim); txt(rk, cx + 4, y, L.dim); txt('MORE', cx + 8 + rk.length * 4, y, L.dim);
    txt(digits(rest), cx + cw - 11, y, L.ink);
  }
  if (!kinds) txt('EMPTY', cx, y, L.faint);
  if (c.dest) { txt('>', cx, cy + ch - 5, GREEN); txt(fitWords(c.dest, Math.floor((cw + 1) / 4) - 1), cx + 4, cy + ch - 5, GREEN); }
}

// ---- the scope (the round radar, and a bridge's TAC page) ------------------------------------------------

/**
 * The scope: its ring and range marks, a sweep that goes round once a bar, contacts glowing as it passes and
 * fading after, the nose guns' arc, missiles coming in with their trails, the rim flashing where she is hit,
 * and snow when she is jammed. Clipped to whatever the caller set (the glass, or the whole frame).
 */
export function scope(v: CockpitView, cx: number, cy: number, r: number, dim: number, glow: number, dark: number, framed = false): void {
  if (r < 3) return;
  const jam = v.sig ? sigMode(v.sig[6]) !== M_OFF : false;
  for (let a = 0; a < 40; a++) put(cx + Math.cos((a / 40) * 6.283) * (r - 1), cy + Math.sin((a / 40) * 6.283) * (r - 1), dim);
  for (let t = -r + 2; t < r - 2; t += 2) { put(cx + t, cy, dark); put(cx, cy + t, dark); }
  if (framed) for (let a = 0; a < 24; a++) put(cx + Math.cos((a / 24) * 6.283) * (r * 0.5), cy + Math.sin((a / 24) * 6.283) * (r * 0.5), dark);
  // The sweep: one turn a bar (four beats), clockwise from the nose.
  const sw = ((BEAT / 4) % 1) * 6.283;
  for (let k = 4; k >= 0; k--) {
    const ang = sw - k * 0.12, c = k === 0 ? mix(glow, dim, 0.3) : mix(dim, dark, k * 0.2);
    for (let t = 1; t < r - 1; t++) put(cx + Math.sin(ang) * t, cy - Math.cos(ang) * t, c);
  }
  // The nose guns' arc: a wedge either side of the nose.
  if (v.arc && v.arc > 0) for (let s = -1; s <= 1; s += 2) for (let t = 3; t < r - 2; t += 2) put(cx + Math.sin(s * v.arc) * t, cy - Math.cos(s * v.arc) * t, v.inArc === false ? mix(AMBER, dark, 0.3) : mix(GREEN, dark, 0.45));
  // Contacts: bright as the sweep passes them, fading over the bar.
  const R = r - 2;
  for (let i = 0; i < v.blips.length; i++) {
    const bl = v.blips[i];
    const bx = cx + (bl.r / v.range) * R, by = cy - (bl.f / v.range) * R;
    if ((bx - cx) ** 2 + (by - cy) ** 2 > R * R) continue;
    const ang = Math.atan2(bl.r, bl.f);
    const behind = (((sw - ang) % 6.283) + 6.283) % 6.283;
    const glowT = 1 - behind / 6.283;
    const c = mix(dark, bl.c, 0.35 + 0.65 * glowT * glowT);
    put(bx, by, glowT > 0.85 ? WHITE : c); put(bx + 1, by, c); put(bx, by + 1, c); put(bx - 1, by, c); put(bx, by - 1, c);
  }
  // Missiles coming in: red, blinking, a trail behind each.
  const inc = v.incoming;
  if (inc) for (let i = 0; i < inc.n; i++) {
    const o = i * 4, mr = inc.at[o], mf = inc.at[o + 1], vr = inc.at[o + 2], vf = inc.at[o + 3];
    const mx = cx + (mr / v.range) * R, my = cy - (mf / v.range) * R;
    if ((mx - cx) ** 2 + (my - cy) ** 2 > R * R) continue;
    const sp = Math.hypot(vr, vf) || 1;
    for (let k = 1; k <= 3; k++) put(mx - (vr / sp) * k * 2, my + (vf / sp) * k * 2, mix(RED, dark, 0.25 * k));
    if (Math.floor(T * 8) % 2 === 0) { put(mx, my, RED); put(mx + 1, my, RED); put(mx, my + 1, RED); put(mx + 1, my + 1, RED); }
  }
  // The rim flashes where she is hit.
  const hh = v.hullHits;
  if (hh) for (let i = 0; i < 4 && i < hh.n; i++) {
    const age = hh.now - hh.ring[i * 2 + 1];
    if (age < 0 || age > 0.5) continue;
    const b = hh.ring[i * 2];
    for (let d = -3; d <= 3; d++) { const a = b + d * 0.06; put(cx + Math.sin(a) * (r - 1), cy - Math.cos(a) * (r - 1), age < FLASH ? WHITE : RED); }
  }
  if (jam) for (let k = 0; k < r * 3; k++) {
    const a = h32(k, Math.floor(T * 20)) * 6.283, d = Math.sqrt(h32(k + 7, Math.floor(T * 20))) * (r - 2);
    put(cx + Math.cos(a) * d, cy + Math.sin(a) * d, h32(k, 3) > 0.5 ? VIOLET : mix(VIOLET, dark, 0.5));
  }
  put(cx, cy, WHITE);
}

/** The round radar widget (the dash's scope): the whole frame is its clip. */
export function drawRadar(fb: FrameBuffer, v: CockpitView, cx: number, cy: number, r: number, dim: number, glow: number, dark: number): void {
  begin(fb, v);
  clipGlass(0, 0, fb.width, fb.height, 0);
  // (Clipped to its own disc, so the jam's snow and the trails stay on the glass.)
  X0 = Math.floor(cx - r); Y0 = Math.floor(cy - r); X1 = Math.ceil(cx + r); Y1 = Math.ceil(cy + r);
  scope(v, cx, cy, r, dim, glow, dark);
}

// ---- NAV (a bridge's) -------------------------------------------------------------------------------------

function navMap(L: Look, v: CockpitView, cx: number, cy: number, cw: number, ch: number): void {
  const s = Math.min(cw, ch), x = cx + Math.floor((cw - s) / 2), y = cy;
  const m = v.map;
  if (m) {
    const k = m.size / s;
    for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) put(x + xx, y + yy, mix(m.img[Math.min(m.size - 1, Math.floor(yy * k)) * m.size + Math.min(m.size - 1, Math.floor(xx * k))], L.ink, 0.12));
    for (const b of m.blips) put(x + b.x / k, y + b.y / k, b.color);
    if (Math.floor(T * 3) % 2) { const px = x + m.px / k, py = y + m.py / k; put(px, py, L.ink); put(px - 1, py, L.ink); put(px + 1, py, L.ink); put(px, py - 1, L.ink); put(px, py + 1, L.ink); }
  }
  warpRings(FB, v, x, y, s, s, L.ink, L.glass);
  if (cw - s >= 14) { txt('NAV', x + s + 2, cy, L.dim); if (v.heading !== undefined) txt(digits((((v.heading * 180) / Math.PI) % 360 + 360) % 360), x + s + 2, cy + 7, L.ink); }
}

/** The warp drive over a map: rings closing on the middle as it charges, a charge bar, and MASS LOCK in red while a hostile holds it. */
export function warpRings(fb: FrameBuffer, v: CockpitView, x: number, y: number, w: number, h: number, ink: number, glassC: number): void {
  const wp = v.warp;
  if (!wp) return;
  begin(fb, v);
  clipGlass(Math.round(x), Math.round(y), Math.round(w), Math.round(h), 0);
  const cx = x + w / 2, cy = y + h / 2, R = Math.min(w, h) / 2;
  if (wp.phase <= 2) {
    for (let k = 0; k < 3; k++) {
      const r = R * (1 - (((T * 0.8 + k / 3) % 1) * (0.4 + 0.6 * wp.f)));
      for (let a = 0; a < 36; a++) put(cx + Math.cos(a * 0.1745) * r, cy + Math.sin(a * 0.1745) * r, mix(glassC, CYAN, 0.6));
    }
    box(x + 1, y + h - 3, Math.round((w - 2) * clamp01(wp.f)), 2, wp.massLock ? RED : CYAN);
  } else {
    for (let k = 0; k < 10; k++) { const a = h32(k, 3) * 6.283, d = ((T * 2 + h32(k, 5)) % 1) * R; ln(cx + Math.cos(a) * d * 0.5, cy + Math.sin(a) * d * 0.5, cx + Math.cos(a) * d, cy + Math.sin(a) * d, mix(glassC, ink, 0.7)); }
  }
  if (wp.massLock && Math.floor(T * 4) % 2 === 0) {
    // (Never LOCK alone: that is the target lock's word.)
    const s = w >= 40 ? 'MASS LOCK' : 'MASS';
    const tx = Math.round(cx - textWidth(s) / 2), ty = Math.round(cy - 2);
    box(tx - 1, ty - 1, textWidth(s) + 2, 7, glassC);
    txt(s, tx, ty, RED);
  }
}

// ---- the speed strip ---------------------------------------------------------------------------------------

/**
 * Over the right screen: the speed now as a bar, a caret at the speed commanded (gold while the boost pushes it
 * past the top), the retro zone at its left end (lit amber while she backs), the boost's pips at its right end
 * (refilling a pip a beat), AUTO while an autopilot flies her.
 */
export function drawStrip(fb: FrameBuffer, s: Widget, v: CockpitView, st: Style, ox: number, oy: number): void {
  begin(fb, v);
  const L = lookOf(v.race, 1, st);
  const x = s.x + ox, y = s.y + oy, w = s.w, h = s.h;
  clipGlass(x, y, w, h, 0);
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy, L.glass);
  const pips = 4, pw = pips * 3 + 1, retro = Math.max(4, Math.round(w * 0.12));
  // (The speed in digits between the bar and the pips, where the strip is tall enough for them.)
  const num = h >= 5 ? 13 : 0;
  const x0 = x + retro + 1, sw = w - retro - pw - 3 - num;
  if (num) { const s = digits(v.speed); txt(s, x0 + sw + num - s.length * 4, y + Math.floor((h - 5) / 2), v.speed > v.top * 1.01 ? GOLD : L.ink); }
  const top = Math.max(1, v.top), f = clamp01(v.speed / top);
  const back = (v.thrust ?? 0) < -0.05;
  // Retro: hatched, lit while she backs.
  for (let xx = x; xx < x + retro; xx++) for (let yy = y + 1; yy < y + h - 1; yy++) if (((xx + yy) & 1) === 0) put(xx, yy, back ? AMBER : L.faint);
  // The bar, its quarter marks, and the caret.
  const n = Math.round(sw * f);
  for (let i = 0; i < sw; i++) box(x0 + i, y + 1, 1, h - 2, i < n ? (f > 0.98 ? mix(L.ink, WHITE, 0.3) : L.ink) : (i % Math.max(2, Math.round(sw / 4)) === 0 ? L.dim : L.faint));
  if (v.set !== undefined) {
    const sf = v.set / top, cx = x0 + Math.min(sw - 1, Math.round((sw - 1) * clamp01(sf)));
    const c = sf > 1.01 ? GOLD : WHITE;
    box(cx, y, 1, h, c);
    put(cx - 1, y, c); put(cx + 1, y, c);
  }
  // The boost: a pip a quarter of the meter.
  const bx = x + w - pw;
  for (let i = 0; i < pips; i++) {
    const full = v.boost >= (i + 1) / pips - 0.01, part = !full && v.boost > i / pips;
    box(bx + i * 3, y + 1, 2, h - 2, full ? GOLD : part ? mix(L.glass, GOLD, 0.45) : L.faint);
  }
  if (v.auto) {
    const tx = x0 + Math.floor((sw - 15) / 2);
    if (h >= 5) { box(tx - 1, y, 17, h, L.glass); txt('AUTO', tx, y + Math.floor((h - 5) / 2), GREEN); }
    else box(x0, y, sw, 1, GREEN);
  }
}

// ---- the annunciator ----------------------------------------------------------------------------------------

const ANN_SIG = [S_HUL, S_SHD, S_FUEL, S_MSL, S_LOCK, S_COM];
const ANN_LABEL = ['HUL', 'SHD', 'FUL', 'MSL', 'LCK', 'COM'];
const ANN_NARROW = [0, 1, 3, 4];
/** The annunciator's cells (b: columns), each lit whole in its signal's colour, its label dark on it; dark with a dim label when quiet. */
export function drawAnn(fb: FrameBuffer, s: Widget, v: CockpitView, st: Style, ox: number, oy: number): void {
  begin(fb, v);
  const L = lookOf(v.race, 0, st);
  clipGlass(0, 0, fb.width, fb.height, 0);
  const cols = Math.max(1, s.b), cw = 17, chh = 8, narrow = s.a === 4;
  const n = narrow ? 4 : 6;
  for (let i = 0; i < n; i++) {
    const k = narrow ? ANN_NARROW[i] : i;
    const x = s.x + ox + (i % cols) * cw, y = s.y + oy + Math.floor(i / cols) * chh;
    const sv = v.sig ? v.sig[ANN_SIG[k]] : 0;
    const lvl = sigLevel(sv, T, BEAT, v.pulse !== false);
    const lit = lvl > 0.01, c = LAMP_COL[sigCol(sv)] || L.ink;
    const face = lit ? mix(mix(L.glass, c, 0.35), c, lvl * 0.65) : mix(L.glass, hex(0x000000), 0.2);
    box(x, y, cw - 1, chh - 1, face);
    txt(ANN_LABEL[k], x + 2, y + 1, lit ? mix(c, hex(0x000000), 0.75) : mix(L.glass, L.ink, 0.3));
  }
}

