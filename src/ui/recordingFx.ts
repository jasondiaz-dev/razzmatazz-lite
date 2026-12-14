/**
 * The "old recording" look for a portrait: a recorded message (a story line marked `rec`) shows its speaker as a
 * fuzzy, distorted playback. Applied in place over the portrait's PW x PH rectangle after Portrait.draw, so the
 * face still blinks and lip-syncs underneath. One function for both places that draw a portrait (the HUD comms
 * panel and the cockpit's COM screen). About 800 pixels a frame, no allocation.
 *
 * What it does: colours washed out toward a cold grey-blue with the blacks lifted; scanlines; fine static; a few
 * horizontal bands that slip sideways (one a tracking bar that rolls slowly down the picture); a slow dim hum bar;
 * and now and then a brief flicker that brightens the picture and tears it harder.
 */
import type { FrameBuffer } from '../render/framebuffer';
import { hex } from '../render/color';
import { drawText, fillRect, textWidth } from './font';
import { PH, PW } from './portraits';

const row = new Uint32Array(PW);

/** A cheap integer hash, 0..255. */
function noise(a: number, b: number, c: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) & 255;
}

/** 0..1: how hard the picture is flickering at this moment (zero most of the time; ~0.15 s bursts every few seconds). */
export function recordingFlicker(time: number): number {
  const p = time % 3.7;
  return p > 3.45 ? Math.sin(((p - 3.45) / 0.25) * Math.PI) : 0;
}

/** Distort the portrait whose top-left (inside its border) is at x, y. Only inside the clip box. */
export function recordingFx(fb: FrameBuffer, x: number, y: number, time: number,
  cx0 = 0, cy0 = 0, cx1 = Infinity, cy1 = Infinity): void {
  const W = fb.width, H = fb.height, px = fb.color;
  const f = Math.floor(time * 16);
  const fl = recordingFlicker(time);
  // The tracking bar: rolls down the picture every ~5 s, tearing hard.
  const roll = ((time * 6.5) % (PH + 12)) - 6;
  // Two lesser bands slipping around it.
  const b1 = ((time * 3.1 + 9) % (PH + 8)) - 4, b2 = ((time * 2.3 + 20) % (PH + 8)) - 4;
  const hum = ((time * 9) % (PH + 16)) - 8;
  const x0 = Math.max(x, 0, cx0), x1 = Math.min(x + PW, W, cx1);
  for (let j = 0; j < PH; j++) {
    const yy = y + j;
    if (yy < 0 || yy >= H || yy < cy0 || yy >= cy1) continue;
    const dRoll = Math.abs(j - roll), d1 = Math.abs(j - b1), d2 = Math.abs(j - b2);
    let slip = 0, grit = 0;
    if (dRoll < 3) { slip = Math.round(Math.sin(f * 1.3 + j) * 4 + 3); grit = 1; }
    else if (d1 < 2) slip = Math.round(Math.sin(f * 0.9) * 3);
    else if (d2 < 1.5) slip = Math.round(Math.sin(f * 0.6 + 2) * -3 - 1);
    else if (noise(j, f >> 1, 7) < 5) slip = (noise(j, f, 3) & 1) ? 1 : -1;
    if (fl > 0.2) slip += Math.round((noise(j, f, 11) / 255 - 0.5) * 6 * fl);
    const o = yy * W;
    for (let i = 0; i < PW; i++) { const xx = x + i; row[i] = xx >= 0 && xx < W ? px[o + xx] : 0; }
    const hd = Math.abs(j - hum);
    const humDim = hd < 4 ? 1 - 0.2 * (1 - hd / 4) : 1;
    const scan = (j & 1) === 0 ? 1.04 : 0.8;
    const amp = grit ? 46 : fl > 0.2 ? 26 : 13;
    for (let xx = x0; xx < x1; xx++) {
      const i = xx - x;
      let s = i - slip;
      s = ((s % PW) + PW) % PW;
      const c = row[s];
      const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
      const l = (r * 77 + g * 150 + b * 29) >> 8;
      // Wash out toward a cold grey-blue, then lift the blacks and flatten the contrast.
      let rr = r * 0.3 + l * 0.7 * 0.84, gg = g * 0.3 + l * 0.7 * 1.0, bb = b * 0.3 + l * 0.7 * 1.22;
      rr = 14 + rr * 0.94; gg = 20 + gg * 0.94; bb = 34 + bb * 0.94;
      const m = scan * humDim;
      const n = noise(i, j, f) - 128;
      const add = (n * amp) / 128 + fl * 46 + (grit ? 24 : 0);
      rr = rr * m + add; gg = gg * m + add; bb = bb * m + add * 1.05;
      // Specks of dropout.
      if (noise(i * 3 + 1, j, f + 91) < 2) { rr = 205; gg = 214; bb = 230; }
      px[yy * W + xx] = (0xff000000 | ((bb < 0 ? 0 : bb > 255 ? 255 : bb | 0) << 16) |
        ((gg < 0 ? 0 : gg > 255 ? 255 : gg | 0) << 8) | (rr < 0 ? 0 : rr > 255 ? 255 : rr | 0)) >>> 0;
    }
  }
}

const TAG = 'RECORDING';
/** Width of the RECORDING tag (a small box, 1 px margin each side). */
export const REC_TAG_W = textWidth(TAG) + 4;

/** The small RECORDING tag with its top-left at x, y (7 px tall; the caller checks it fits: REC_TAG_W wide). */
export function drawRecTag(fb: FrameBuffer, x: number, y: number): void {
  fillRect(fb, x, y, REC_TAG_W, 7, hex(0x5a2630));
  drawText(fb, TAG, x + 2, y + 1, hex(0xffb4aa));
}
