/**
 * Tiny 3x5 bitmap font rendered straight into the framebuffer, so HUD text is
 * made of the same crisp pixels as the world. Lowercase maps to uppercase.
 */
import type { FrameBuffer } from '../render/framebuffer';
import { look } from '../render/look';

// Each glyph: 5 rows of 3 bits, top row first ("1" = ink).
const SRC: Record<string, string> = {
  A: '010 101 111 101 101', B: '110 101 110 101 110', C: '011 100 100 100 011', D: '110 101 101 101 110',
  E: '111 100 110 100 111', F: '111 100 110 100 100', G: '011 100 101 101 011', H: '101 101 111 101 101',
  I: '111 010 010 010 111', J: '001 001 001 101 010', K: '101 101 110 101 101', L: '100 100 100 100 111',
  M: '101 111 111 101 101', N: '110 101 101 101 101', O: '010 101 101 101 010', P: '110 101 110 100 100',
  Q: '010 101 101 110 011', R: '110 101 110 101 101', S: '011 100 010 001 110', T: '111 010 010 010 010',
  U: '101 101 101 101 111', V: '101 101 101 101 010', W: '101 101 111 111 101', X: '101 101 010 101 101',
  Y: '101 101 010 010 010', Z: '111 001 010 100 111',
  '0': '111 101 101 101 111', '1': '010 110 010 010 111', '2': '110 001 010 100 111', '3': '110 001 010 001 110',
  '4': '101 101 111 001 001', '5': '111 100 110 001 110', '6': '011 100 111 101 111', '7': '111 001 010 010 010',
  '8': '111 101 111 101 111', '9': '111 101 111 001 110',
  '.': '000 000 000 000 010', ',': '000 000 000 010 100', ':': '000 010 000 010 000', ';': '000 010 000 010 100',
  '-': '000 000 111 000 000', '+': '000 010 111 010 000', '/': '001 001 010 100 100', '%': '101 001 010 100 101',
  '!': '010 010 010 000 010', '?': '110 001 010 000 010', '(': '010 100 100 100 010', ')': '010 001 001 001 010',
  '[': '110 100 100 100 110', ']': '011 001 001 001 011', "'": '010 010 000 000 000', '=': '000 111 000 111 000',
  '>': '100 010 001 010 100', '<': '001 010 100 010 001', _: '000 000 000 000 111', '#': '101 111 101 111 101',
  '*': '101 010 101 000 000', '"': '101 101 000 000 000', '|': '010 010 010 010 010', '^': '010 101 000 000 000',
  ' ': '000 000 000 000 000',
};

const GLYPH = new Map<string, number>();
for (const [ch, rows] of Object.entries(SRC)) GLYPH.set(ch, parseInt(rows.replace(/ /g, ''), 2));

export const ADVANCE = 4;

/** A letter's 15 bits (5 rows of 3, top row first), for drawing letters elsewhere (ui/glyphs.ts). */
export function glyphBits(ch: string): number {
  return GLYPH.get(ch.toUpperCase()) ?? GLYPH.get('?')!;
}
/**
 * Pad button pictures in text (ui/glyphs.ts): a character from TOKEN_BASE draws an icon there, and
 * TOKEN_FILL characters after it hold the rest of its width (each one letter cell, drawing nothing).
 */
export const TOKEN_BASE = 0xe000, TOKEN_FILL = 0xe0ff;
let tokenDrawer: ((fb: FrameBuffer, code: number, x: number, y: number, s: number) => void) | null = null;
export function setTokenDrawer(fn: typeof tokenDrawer): void { tokenDrawer = fn; }

export function textWidth(text: string): number {
  return text.length > 0 ? text.length * ADVANCE - 1 : 0;
}

/**
 * Draw text with its top-left at (x, y). `shadow` (if given) is drawn one pixel
 * down-right first for legibility over busy terrain.
 */
export function drawText(fb: FrameBuffer, text: string, x: number, y: number, color: number, shadow?: number): void {
  if (shadow !== undefined) drawRaw(fb, text, x + 1, y + 1, shadow, 1, true);
  drawRaw(fb, text, x, y, color, 1);
}

/** Text with every font pixel drawn as a `scale` x `scale` block (title cards). */
export function drawTextScaled(fb: FrameBuffer, text: string, x: number, y: number, color: number, scale: number, shadow?: number): void {
  if (shadow !== undefined) drawRaw(fb, text, x + scale, y + scale, shadow, scale, true);
  drawRaw(fb, text, x, y, color, scale);
}

function drawRaw(fb: FrameBuffer, text: string, x: number, y: number, color: number, s: number, isShadow = false): void {
  const W = fb.width, H = fb.height, px = fb.color;
  x = Math.round(x);
  y = Math.round(y);
  const rec = fb === sharp.fb && sharp.on;
  for (let n = 0; n < text.length; n++) {
    const code = text.charCodeAt(n);
    if (code >= TOKEN_BASE && code <= TOKEN_FILL) {
      // A pad button's picture (it brings its own dark rim, so the shadow pass leaves it be).
      if (code < TOKEN_FILL && !isShadow && tokenDrawer) tokenDrawer(fb, code, x + n * ADVANCE * s, y, s);
      continue;
    }
    const ch = text[n].toUpperCase();
    const bits = GLYPH.get(ch) ?? GLYPH.get('?')!;
    const gx = x + n * ADVANCE * s;
    // The sharp layer: one record per letter, with its shadow folded into the same record.
    let g: SharpGlyph | null = null;
    if (rec && ch !== ' ') {
      if (isShadow) {
        g = newGlyph(ch, gx - s, y - s, s, -1, color);
        sharp.open.set((gx - s) + ',' + (y - s), sharp.count - 1);
      } else {
        const key = gx + ',' + y, k = sharp.open.get(key);
        if (k !== undefined && sharp.glyphs[k].ch === ch) { g = sharp.glyphs[k]; g.color = color; sharp.open.delete(key); }
        else g = newGlyph(ch, gx, y, s, color, -1);
      }
    }
    for (let r = 0; r < 5; r++)
      for (let c = 0; c < 3; c++) {
        if (!((bits >> (14 - r * 3 - c)) & 1)) continue;
        for (let dy = 0; dy < s; dy++) {
          const yy = y + r * s + dy;
          if (yy < 0 || yy >= H) continue;
          for (let dx = 0; dx < s; dx++) {
            const xx = gx + c * s + dx;
            if (xx < 0 || xx >= W) continue;
            const i = yy * W + xx;
            if (g) { g.idx.push(i); g.prev.push(px[i]); g.put.push(color); }
            px[i] = color;
          }
        }
      }
  }
}

// ---- the sharp text layer ------------------------------------------------------------------------
//
// Letters drawn into the screen's framebuffer are also recorded. Before the frame is shown,
// every letter that nothing has drawn over since is taken back out of the low-resolution picture
// (its pixels restored to what was under them) and drawn instead at the display's full
// resolution on a transparent layer over the game, in the same cell. Letters that something
// covered (a panel, a fade, the pause veil) stay as pixels, so layering can never go wrong.

interface SharpGlyph { ch: string; x: number; y: number; s: number; color: number; shadow: number; idx: number[]; prev: number[]; put: number[] }

const sharp = {
  fb: null as FrameBuffer | null,
  on: true,
  glyphs: [] as SharpGlyph[],
  count: 0,
  open: new Map<string, number>(),
  shown: [] as SharpGlyph[],
};
try { sharp.on = localStorage.getItem('razz.sharpText') !== '0'; } catch { /* default on */ }

function newGlyph(ch: string, x: number, y: number, s: number, color: number, shadow: number): SharpGlyph {
  let g = sharp.glyphs[sharp.count];
  if (!g) { g = { ch, x, y, s, color, shadow, idx: [], prev: [], put: [] }; sharp.glyphs.push(g); }
  else { g.ch = ch; g.x = x; g.y = y; g.s = s; g.color = color; g.shadow = shadow; g.idx.length = 0; g.prev.length = 0; g.put.length = 0; }
  sharp.count++;
  return g;
}

/** Start recording the letters drawn into `fb` this frame (the screen's framebuffer). */
export function sharpTextBegin(fb: FrameBuffer): void {
  sharp.fb = fb;
  sharp.count = 0;
  sharp.open.clear();
}

/** Is sharp text on? */
export function sharpTextOn(): boolean {
  return sharp.on;
}

/** Sharp text on or off (F2); returns the new state. */
export function sharpTextToggle(): boolean {
  sharp.on = !sharp.on;
  try { localStorage.setItem('razz.sharpText', sharp.on ? '1' : '0'); } catch { /* ignore */ }
  return sharp.on;
}

/**
 * Just before the frame is shown: take every letter still intact back out of the framebuffer.
 * Returns how many letters will be drawn sharp (by `sharpTextDraw`, after the frame is shown).
 */
export function sharpTextResolve(fb: FrameBuffer): number {
  sharp.shown.length = 0;
  if (!sharp.on || sharp.fb !== fb) return 0;
  const px = fb.color;
  // Latest letters first, so restoring one never uncovers another's stale pixels.
  for (let k = sharp.count - 1; k >= 0; k--) {
    const g = sharp.glyphs[k];
    if (g.color < 0 || !g.idx.length) continue;
    let intact = true;
    for (let i = 0; i < g.idx.length && intact; i++) {
      // Only the last write to a pixel within the letter has to have survived.
      let later = false;
      for (let j = i + 1; j < g.idx.length; j++) if (g.idx[j] === g.idx[i]) { later = true; break; }
      if (!later && px[g.idx[i]] !== g.put[i]) intact = false;
    }
    if (!intact) continue;
    for (let i = g.idx.length - 1; i >= 0; i--) px[g.idx[i]] = g.prev[i];
    sharp.shown.push(g);
  }
  return sharp.shown.length;
}

const atlas = new Map<string, HTMLCanvasElement>();

function css(c: number): string {
  return 'rgb(' + (c & 255) + ',' + ((c >>> 8) & 255) + ',' + ((c >>> 16) & 255) + ')';
}

/** One letter at full resolution, `k` display pixels per game pixel, with its shadow if it has one. Cached. */
function letter(ch: string, color: number, shadow: number, s: number, k: number): HTMLCanvasElement {
  const key = ch + '|' + color + '|' + shadow + '|' + s + '|' + k;
  let c = atlas.get(key);
  if (c) return c;
  if (atlas.size > 4000) atlas.clear();
  const u = s * k;                               // display pixels per pixel of the 3x5 cell
  c = document.createElement('canvas');
  c.width = Math.ceil(5 * u);
  c.height = Math.ceil(7 * u);
  const g = c.getContext('2d')!;
  // The capital height fills the 5-pixel cell; a bold monospace face keeps the letters in their columns.
  const size = (5 * u) / 0.71;
  g.font = 'bold ' + size.toFixed(1) + "px Consolas, 'Cascadia Mono', 'DejaVu Sans Mono', ui-monospace, monospace";
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const fit = Math.min(1, (3.8 * u) / Math.max(1, g.measureText(ch).width));
  const draw = (d: number, col: number): void => {
    g.save();
    g.translate(1.5 * u + d, 5 * u + d);
    g.scale(fit, 1);
    g.fillStyle = css(col);
    g.fillText(ch, 0, 0);
    g.restore();
  };
  if (shadow >= 0) draw(u, shadow);
  draw(0, color);
  atlas.set(key, c);
  return c;
}

/** Draw the sharp letters on the overlay canvas `ctx` (`k` display pixels per game pixel). */
export function sharpTextDraw(ctx: CanvasRenderingContext2D, k: number): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = sharp.shown.length - 1; i >= 0; i--) {
    const g = sharp.shown[i];
    ctx.drawImage(letter(g.ch, g.color, g.shadow, g.s, k), g.x * k, g.y * k);
  }
}

/** Filled rectangle (screen space, no depth). */
export function fillRect(fb: FrameBuffer, x: number, y: number, w: number, h: number, color: number): void {
  const W = fb.width, H = fb.height, px = fb.color;
  let x0 = Math.round(x), y0 = Math.round(y);
  let x1 = x0 + Math.round(w), y1 = y0 + Math.round(h);
  if (x0 < 0) x0 = 0;
  if (y0 < 0) y0 = 0;
  if (x1 > W) x1 = W;
  if (y1 > H) y1 = H;
  for (let yy = y0; yy < y1; yy++) px.fill(color, yy * W + x0, yy * W + x1);
}

/** Darken a rectangle (50% ordered checker toward `color`) for translucent panels. */
export function shadeRect(fb: FrameBuffer, x: number, y: number, w: number, h: number, color: number): void {
  const W = fb.width, H = fb.height, px = fb.color;
  let x0 = Math.round(x), y0 = Math.round(y);
  let x1 = x0 + Math.round(w), y1 = y0 + Math.round(h);
  if (x0 < 0) x0 = 0;
  if (y0 < 0) y0 = 0;
  if (x1 > W) x1 = W;
  if (y1 > H) y1 = H;
  if (look.smooth) {
    // (The smooth look, render/look.ts: an even 62% blend instead of the checker.)
    const cr = (color & 255) * 159, cg = ((color >> 8) & 255) * 159, cb = ((color >> 16) & 255) * 159;
    for (let yy = y0; yy < y1; yy++)
      for (let i = yy * W + x0, e = yy * W + x1; i < e; i++) {
        const c = px[i];
        px[i] = 0xff000000 | ((((c >> 16) & 255) * 97 + cb) >> 8) << 16 | ((((c >> 8) & 255) * 97 + cg) >> 8) << 8 | (((c & 255) * 97 + cr) >> 8);
      }
    return;
  }
  for (let yy = y0; yy < y1; yy++)
    for (let xx = x0 + ((yy + x0) & 1); xx < x1; xx += 2) px[yy * W + xx] = color;
}
