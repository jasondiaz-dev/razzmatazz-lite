/**
 * Animated pixel-art portraits for the people you talk to.
 *
 * Every portrait is generated procedurally (the original game had no portrait
 * art): a head-and-shoulders bust drawn from simple shapes, pre-rendered into
 * nine frames (3 eye states x 3 mouth states). At runtime the eyes blink on a
 * random timer, the mouth follows the letters being typed (vowels open wide,
 * consonants half, spaces and punctuation close it), the head bobs a pixel, and
 * the comms feed gets scanlines, signal tears and a burst of static on each new
 * line. Story contacts are human; station traders take their race's alien look.
 */
import { sound } from '../audio/sound';
import { voiceMouth } from '../audio/voice';
import type { FrameBuffer } from '../render/framebuffer';
import { hex, mix, shade } from '../render/color';
import { BAYER4 } from '../core/math';
import { humanTone } from './skinTones';

export const PW = 26;
export const PH = 30;

type Hair = 'short' | 'long' | 'bun' | 'slick' | 'cropped' | 'none';
type Extra = 'glasses' | 'cap' | 'beard' | 'earpiece' | 'implant' | 'goggles' | 'scar' | 'streak' | 'bowtie' | 'sweat';
type Species = 'human' | 'nadir' | 'vex' | 'ossar' | 'thyren' | 'kaelos' | 'morvak' | 'dreyne' | 'ixara';

export interface Look {
  species: Species;
  skin: number;
  hair: number;
  hairStyle: Hair;
  eyes: number;
  coat: number;
  trim: number;
  extras: Extra[];
}

class Pix {
  readonly px: Uint32Array;
  constructor(readonly w: number, readonly h: number) {
    this.px = new Uint32Array(w * h);
  }
  set(x: number, y: number, c: number): void {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }
  get(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x] : 0;
  }
  rect(x0: number, y0: number, x1: number, y1: number, c: number): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, c);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: number | ((x: number, y: number) => number)): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, typeof c === 'number' ? c : c(x, y));
      }
  }
  /** One-pixel ink outline around everything drawn so far. */
  outline(c: number): void {
    const copy = this.px.slice();
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (copy[y * this.w + x]) continue;
        const n = (xx: number, yy: number) => (xx >= 0 && yy >= 0 && xx < this.w && yy < this.h ? copy[yy * this.w + xx] : 0);
        if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) this.px[y * this.w + x] = c;
      }
  }
}

const INK = hex(0x0b0c16);

/** Draw one frame: eye 0 open / 1 half / 2 shut, mouth 0 shut / 1 half / 2 open. */
function paint(look: Look, eye: number, mouth: number): Pix {
  const p = new Pix(PW, PH);
  const skin = hex(look.skin), skinLo = shade(skin, 0.72), skinHi = shade(skin, 1.08);
  const hair = hex(look.hair), hairLo = shade(hair, 0.7);
  const coat = hex(look.coat), coatLo = shade(coat, 0.7), trim = hex(look.trim);
  const iris = hex(look.eyes);
  const cx = 12.5;

  // Shoulders and torso.
  for (let y = 21; y < PH; y++) {
    const hw = 5 + (y - 21) * 1.4;
    for (let x = Math.floor(cx - hw); x <= Math.ceil(cx + hw); x++) p.set(x, y, x > cx + 2 ? coatLo : coat);
  }
  // Collar / lapels.
  for (let y = 21; y < PH; y++) {
    const off = (y - 21) * 0.7;
    p.set(cx - 2 - off, y, trim);
    p.set(cx + 2 + off, y, trim);
  }
  const sp = look.species;
  if (sp === 'human' || sp === 'dreyne' || sp === 'nadir') {
    // Neck + head.
    p.rect(11, 18, 14, 22, skinLo);
    p.ellipse(cx, 11.5, 6.5, 8, (x) => (x > cx + 3 ? skinLo : x < cx - 4 ? skinHi : skin));
    // Ears.
    p.set(5, 12, skinLo); p.set(5, 13, skinLo); p.set(20, 12, skinLo); p.set(20, 13, skinLo);
    // Hair.
    const style = look.hairStyle;
    if (style !== 'none') {
      const cap = style === 'cropped' ? 4.2 : 5.2;
      p.ellipse(cx, 6.5, 7, cap, (x, y) => (y <= 7 || x < 7 || x > 18 ? (x > cx + 3 ? hairLo : hair) : p.get(x, y)));
      if (style === 'long') {
        p.rect(5, 7, 6, 21, hair); p.rect(19, 7, 20, 21, hairLo);
        p.rect(7, 7, 7, 10, hair);
      }
      if (style === 'bun') p.ellipse(cx, 1.8, 2.6, 2, hair);
      if (style === 'slick') { p.rect(8, 4, 17, 5, hair); p.set(9, 4, shade(hair, 1.25)); p.set(10, 4, shade(hair, 1.25)); }
      if (style === 'short') { p.set(7, 8, hair); p.set(18, 8, hairLo); }
    }
    if (sp === 'dreyne') {
      // Ornate high collar and a gilded circlet.
      for (let y = 18; y < 24; y++) { p.set(cx - 5 - (y - 18) * 0.3, y, trim); p.set(cx + 5 + (y - 18) * 0.3, y, trim); }
      p.rect(7, 5, 18, 5, hex(0xf2c14e));
      p.set(cx, 4, hex(0xff6ad0));
    }
    if (sp === 'nadir') {
      // Hood framing a pale face.
      p.ellipse(cx, 9, 8.5, 9.5, (x, y) => (Math.hypot((x - cx) / 8.5, (y - 9) / 9.5) > 0.82 ? coatLo : p.get(x, y)));
    }
    // Brows.
    p.rect(8, 9, 10, 9, hairLo); p.rect(15, 9, 17, 9, hairLo);
    // Eyes.
    const big = sp === 'nadir';
    for (const ex of [9, 15]) {
      if (eye === 2) { p.rect(ex - 1, 11, ex + 1, 11, skinLo); continue; }
      if (eye === 1) { p.rect(ex - 1, 11, ex + 1, 11, skinLo); p.set(ex, 12, big ? hex(0x101018) : iris); continue; }
      p.rect(ex - 1, 11, ex + 1, big ? 12 : 11, big ? hex(0x101018) : hex(0xf4f4f0));
      p.set(ex, 11, big ? hex(0x6a7aa8) : iris);
      if (!big) p.set(ex + 1, 11, INK);
    }
    // Nose + mouth.
    p.set(cx, 13, skinLo); p.set(cx + 0.5, 14, skinLo);
    const lip = shade(skin, 0.55);
    if (mouth === 0) p.rect(11, 16, 14, 16, lip);
    else if (mouth === 1) { p.rect(11, 16, 14, 16, lip); p.rect(12, 17, 13, 17, hex(0x3a1018)); }
    else { p.rect(11, 16, 14, 18, hex(0x3a1018)); p.rect(12, 16, 13, 16, hex(0xf0ece0)); p.rect(11, 18, 14, 18, lip); }
  } else if (sp === 'vex') {
    // Insectoid: carapace dome, compound eyes, mandibles.
    const shell = hex(0x8a1e2a), shellLo = hex(0x4a1018), sheen = hex(0xd8504a);
    p.rect(11, 18, 14, 22, shellLo);
    p.ellipse(cx, 11, 7, 8.5, (x, y) => (y < 7 ? sheen : x > cx + 2 ? shellLo : shell));
    p.set(8, 2, shell); p.set(7, 1, shell); p.set(17, 2, shell); p.set(18, 1, shell); // antennae
    for (const [ex, side] of [[8.5, -1], [16.5, 1]] as const) {
      p.ellipse(ex, 10.5, 2.4, eye === 2 ? 0.6 : eye === 1 ? 1.2 : 2, hex(0xffb030));
      if (eye === 0) { p.set(ex + side * 0.5, 9.5, hex(0xfff0a0)); p.set(ex - 0.5, 11, hex(0xc06a10)); }
    }
    const open = mouth * 1.2;
    for (let k = 0; k < 4; k++) {
      p.set(cx - 2 - open - k * 0.2, 15 + k, hex(0x2a0a10));
      p.set(cx + 2 + open + k * 0.2, 15 + k, hex(0x2a0a10));
    }
    if (mouth) p.rect(11, 16, 14, 16 + mouth, hex(0x1a0408));
  } else if (sp === 'ossar') {
    // Stone-skinned engineer with welding goggles.
    const stone = hex(0x7a6e62), stoneLo = hex(0x544a42), crack = hex(0x3a322c);
    p.rect(10, 18, 15, 22, stoneLo);
    p.ellipse(cx, 11.5, 7.5, 8.2, (x, y) => ((x * 7 + y * 3) % 11 === 0 ? crack : x > cx + 3 ? stoneLo : stone));
    p.rect(6, 9, 19, 9, crack); // heavy brow
    p.rect(7, 10, 18, 12, hex(0x2a2a30));
    for (const ex of [10, 15]) p.ellipse(ex, 11, 1.8, eye === 2 ? 0.4 : 1.4, eye === 2 ? hex(0x2a2a30) : hex(0x4ad8e0));
    p.rect(11, 16, 14, 16 + mouth, mouth ? hex(0x2a1810) : crack);
  } else if (sp === 'thyren') {
    // Biomechanical: bark-violet skin, glowing veins, tendril crown.
    const bark = hex(0x5a3a7a), barkLo = hex(0x3a2450), vein = hex(0x58e8b0);
    p.rect(11, 18, 14, 22, barkLo);
    p.ellipse(cx, 11.5, 6.8, 8.4, (x, y) => (x === Math.round(cx) && y > 5 && y < 15 ? vein : x > cx + 3 ? barkLo : bark));
    for (let k = 0; k < 5; k++) {
      const tx = 7 + k * 2.6;
      for (let y = 0; y < 5; y++) p.set(tx + Math.sin(y + k) * 0.8, 4 - y, k % 2 ? bark : barkLo);
    }
    for (const ex of [9, 16]) {
      if (eye === 2) p.rect(ex - 1, 11, ex + 1, 11, barkLo);
      else { p.rect(ex - 1, 11, ex + 1, eye === 1 ? 11 : 12, vein); p.set(ex, 11, hex(0xd8fff0)); }
    }
    p.rect(11, 16, 14, 16, mouth ? vein : barkLo);
    if (mouth === 2) p.rect(11, 17, 14, 17, vein);
  } else if (sp === 'kaelos') {
    // Crystalline: faceted ice-blue head, light where a mouth would be.
    const ice = hex(0x8ab4ff), iceLo = hex(0x4a6ab0), iceHi = hex(0xd8ecff);
    p.rect(11, 18, 14, 22, iceLo);
    for (let y = 2; y < 20; y++) {
      const hw = y < 11 ? 2 + (y - 2) * 0.62 : 7.6 - (y - 11) * 0.6;
      for (let x = Math.floor(cx - hw); x <= Math.ceil(cx + hw); x++) p.set(x, y, (x + y) % 5 === 0 ? iceHi : x > cx + 1 ? iceLo : ice);
    }
    for (const ex of [10, 15]) {
      if (eye !== 2) { p.set(ex, 10, hex(0xffffff)); if (eye === 0) { p.set(ex, 11, hex(0x6ff3ff)); p.set(ex + 1, 10, hex(0x6ff3ff)); } }
      else p.set(ex, 10, iceLo);
    }
    const glow = mouth === 0 ? iceLo : mouth === 1 ? hex(0x6ff3ff) : hex(0xe8ffff);
    p.rect(11, 15, 14, 15, glow);
    if (mouth === 2) { p.set(10, 15, hex(0x6ff3ff)); p.set(15, 15, hex(0x6ff3ff)); }
  } else if (sp === 'morvak') {
    // Scavenger: patched hood, goggles and a respirator whose vents glow when talking.
    const hood = hex(0x6a4a30), hoodLo = hex(0x4a3020), metal = hex(0x7a7a84);
    p.rect(11, 18, 14, 22, hoodLo);
    p.ellipse(cx, 11, 8, 9, (x) => (x > cx + 3 ? hoodLo : hood));
    p.ellipse(cx, 12, 5.5, 6.5, hex(0x8a6a50));
    for (const ex of [10, 15]) {
      p.ellipse(ex, 10.5, 2, 1.8, metal);
      p.set(ex, 10.5, eye === 2 ? hex(0x3a3a40) : hex(0xffb040));
    }
    p.rect(9, 14, 16, 18, metal);
    p.rect(10, 15, 15, 17, hex(0x3a3a40));
    const vent = mouth === 0 ? hex(0x5a3a20) : mouth === 1 ? hex(0xff8a3a) : hex(0xffd080);
    for (let x = 10; x <= 15; x += 2) p.rect(x, 15, x, 17, vent);
    p.set(7, 6, hex(0xb0a080)); p.set(17, 5, hex(0xb0a080)); // patches
  } else {
    // Ixara: featureless hive mask with a glowing sensor band; speech pulses through it.
    const shell = hex(0xd0dad8), shellLo = hex(0x8a9898);
    p.rect(11, 18, 14, 22, shellLo);
    p.ellipse(cx, 11, 6.8, 8.8, (x) => (x > cx + 2 ? shellLo : shell));
    const band = eye === 2 ? hex(0x2a4a48) : hex(0x5af0d0);
    p.rect(6, 10, 19, 11, hex(0x1a2a2a));
    for (let x = 7; x <= 18; x++) if (eye !== 1 || x % 2 === 0) p.set(x, 10.5, band);
    for (let k = 0; k <= mouth * 2; k++) { p.set(cx - k, 16, hex(0x5af0d0)); p.set(cx + k, 16, hex(0x5af0d0)); }
  }
  // Accessories (humans).
  for (const e of look.extras) {
    if (e === 'glasses') {
      // Thin half-rim frames, so the eyes stay visible through the lenses.
      const rim = hex(0x3a3448);
      for (const ex of [9, 15]) { p.rect(ex - 2, 12, ex + 2, 12, rim); p.set(ex - 2, 11, rim); p.set(ex + 2, 11, rim); p.set(ex - 2, 10, rim); p.set(ex + 2, 10, rim); }
      p.rect(12, 11, 13, 11, rim);
    } else if (e === 'cap') {
      p.rect(5, 4, 20, 6, coat); p.rect(4, 7, 21, 7, coatLo); p.set(cx, 5, hex(0xf2c14e)); p.set(cx + 1, 5, hex(0xf2c14e));
    } else if (e === 'beard') {
      for (let y = 15; y <= 20; y++) for (let x = 7; x <= 18; x++) {
        const inside = Math.hypot((x - cx) / 6.5, (y - 11.5) / 8) <= 1;
        const mouthHole = y >= 16 && y <= 18 && x >= 11 && x <= 14;
        if (inside && !mouthHole && (x + y) % 3 !== 0) p.set(x, y, x > cx + 2 ? hairLo : hair);
      }
    } else if (e === 'earpiece') {
      p.set(5, 13, hex(0x6ff3ff)); p.set(6, 14, hex(0x4a5060)); p.set(7, 15, hex(0x4a5060)); p.set(8, 16, hex(0x6ff3ff));
    } else if (e === 'implant') {
      p.ellipse(15, 11, 2.4, 2, (x, y) => (Math.hypot((x - 15) / 2.4, (y - 11) / 2) > 0.6 ? hex(0x5a5a64) : p.get(x, y)));
      if (eye !== 2) p.set(15, 11, hex(0xff3a3a));
    } else if (e === 'goggles') {
      p.rect(6, 5, 19, 6, hex(0x3a3028)); p.ellipse(9.5, 5.5, 1.8, 1.3, hex(0x8ad8ff)); p.ellipse(15.5, 5.5, 1.8, 1.3, hex(0x8ad8ff));
    } else if (e === 'scar') {
      p.set(16, 13, hex(0xe8b8a8)); p.set(17, 14, hex(0xe8b8a8)); p.set(17, 15, hex(0xe8b8a8));
    } else if (e === 'streak') {
      // A dyed streak through the fringe.
      const teal = hex(0x3ad8c8);
      p.set(14, 2, teal); p.set(15, 3, teal); p.set(15, 4, teal); p.set(16, 5, teal); p.set(16, 6, shade(teal, 0.8)); p.set(17, 7, shade(teal, 0.8));
    } else if (e === 'bowtie') {
      const bow = hex(0x9a2838), knot = hex(0x6a1828);
      p.rect(9, 22, 11, 24, bow); p.rect(14, 22, 16, 24, bow); p.rect(12, 22, 13, 23, knot);
    } else if (e === 'sweat') {
      p.set(6, 7, hex(0xd8f4ff)); p.set(6, 8, hex(0x9ad0f0));
    }
  }
  p.outline(INK);
  return p;
}

/** Story contacts (human) and one trader look per race (index = race id). */
export const CONTACT_LOOKS: Record<string, Look> = {
  mara: { species: 'human', skin: 0xe0a882, hair: 0xa0482a, hairStyle: 'long', eyes: 0x4a9a5a, coat: 0x6a5a3a, trim: 0xf2c14e, extras: ['earpiece'] },
  deacon: { species: 'human', skin: 0xb07a52, hair: 0x3a2a20, hairStyle: 'short', eyes: 0x7a5a3a, coat: 0x5a3a28, trim: 0x8a6a4a, extras: ['beard', 'goggles', 'scar'] },
  reyes: { species: 'human', skin: 0x7a4a32, hair: 0x1a1414, hairStyle: 'cropped', eyes: 0x3a2a1a, coat: 0x2a3a5a, trim: 0xf2c14e, extras: ['cap'] },
  locke: { species: 'human', skin: 0xf0d0b8, hair: 0x6a4a3a, hairStyle: 'bun', eyes: 0x3a6aa8, coat: 0xe8ecf0, trim: 0x6ff3ff, extras: ['glasses'] },
  halvarn: { species: 'human', skin: 0xd8c4b4, hair: 0xb8bcc8, hairStyle: 'slick', eyes: 0x5a6a7a, coat: 0x1a1a22, trim: 0xc0303a, extras: ['implant'] },
  // The data broker at Sunbreaker Den, a Morvak in a broker's waxed coat.
  tallow: { species: 'morvak', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x5a2e3a, trim: 0xe0a040, extras: [] },
  corwin: { species: 'human', skin: 0xc49c7c, hair: 0x9b9994, hairStyle: 'cropped', eyes: 0x596b70, coat: 0x5d4938, trim: 0xb68451, extras: ['beard'] },
  jax: { species: 'human', skin: 0xb58161, hair: 0x342724, hairStyle: 'slick', eyes: 0x625a3c, coat: 0x263449, trim: 0xe7b958, extras: ['scar'] },
  pell: { species: 'human', skin: 0xb88664, hair: 0x84827e, hairStyle: 'cropped', eyes: 0x58685a, coat: 0x46584d, trim: 0x9fc6a8, extras: ['scar', 'goggles'] },
  // Ninefold, the Deep Cantor who keeps the Glasswake archive (Kaelos); Orm Tchakk, Morvak scavenger; the Ixara cell.
  ninefold: { species: 'kaelos', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x22304e, trim: 0x9ac8ff, extras: [] },
  orm: { species: 'morvak', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x3e4c36, trim: 0xe0843a, extras: ['goggles', 'scar'] },
  fragment: { species: 'ixara', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x223434, trim: 0x5af0d0, extras: [] },
  // The opening: Razz, and the estate attorney on the vid call.
  razz: { species: 'human', skin: 0xb07a52, hair: 0x2a1e2a, hairStyle: 'short', eyes: 0x5a3a1a, coat: 0xd8742c, trim: 0x5a3a24, extras: ['streak'] },
  telk: { species: 'human', skin: 0xecc8ac, hair: 0x9a9284, hairStyle: 'cropped', eyes: 0x4a5a7a, coat: 0x34304a, trim: 0xe8e4d8, extras: ['glasses', 'bowtie', 'sweat'] },
};

export const RACE_LOOKS: Look[] = [
  { species: 'human', skin: 0xe8b88a, hair: 0xf2c14e, hairStyle: 'short', eyes: 0xd8a040, coat: 0xece8dc, trim: 0xf2c14e, extras: ['earpiece'] }, // Helios
  { species: 'nadir', skin: 0xb8c0d0, hair: 0x2a2a34, hairStyle: 'none', eyes: 0x101018, coat: 0x4a4a58, trim: 0x8a8aa0, extras: [] },
  { species: 'vex', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x2a2a30, trim: 0xd8504a, extras: [] },
  { species: 'ossar', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x3a4a52, trim: 0x4ad8e0, extras: [] },
  { species: 'thyren', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x2a1a3a, trim: 0x58e8b0, extras: [] },
  { species: 'kaelos', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x1a2a4a, trim: 0x8ab4ff, extras: [] },
  { species: 'morvak', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x4a3828, trim: 0xe0743a, extras: [] },
  { species: 'dreyne', skin: 0xf4e8dc, hair: 0x3a2a40, hairStyle: 'slick', eyes: 0x8a4ab0, coat: 0x3a1a3a, trim: 0xf0e2c0, extras: [] },
  { species: 'ixara', skin: 0, hair: 0, hairStyle: 'none', eyes: 0, coat: 0x2a3a3a, trim: 0x5af0d0, extras: [] },
];

/**
 * A story contact's portrait, built on first use and shared: the comm panel (ui/menus.ts) and the cockpit's
 * COM screen (cockpit/screens.ts) draw the same one, so the face blinks and talks once, wherever it shows.
 */
const contactPortraits = new Map<string, Portrait>();
export function contactPortrait(key: string): Portrait {
  let p = contactPortraits.get(key);
  if (!p) {
    // ("race3": an enemy pilot of that race shouting at Razz, game/juice.ts.)
    p = new Portrait(CONTACT_LOOKS[key] ?? (key.startsWith('race') ? RACE_LOOKS[Number(key.slice(4))] : undefined) ?? CONTACT_LOOKS.mara);
    contactPortraits.set(key, p);
  }
  return p;
}

/** A race's face for one person: the Helios get a skin tone of their own from `seed`, the other races keep theirs. */
export function personLook(look: Look, seed: number): Look {
  return look.species === 'human' ? { ...look, skin: humanTone(seed) } : look;
}

const VOWELS = new Set('AEIOUY'.split(''));

/** Voice pitch by species (1 = a human middle voice): small and quick species higher, big ones lower. */
const VOICE: Record<string, number> = { human: 1, nadir: 0.86, vex: 1.45, ossar: 0.68, thyren: 0.9, kaelos: 1.28, morvak: 0.95, dreyne: 1.08, ixara: 1.18 };

/** One animated character: frames are rendered once, then blink / lip-sync / bob at runtime. */
export class Portrait {
  private frames: Uint32Array[] = [];
  private blinkIn = 1 + Math.random() * 3;
  private blinkT = -1;
  private staticT = 0;
  private lastLine = '';
  private drawnAt = NaN;
  /** This character's voice: the species' pitch, nudged by their colouring so no two sound quite alike. */
  private readonly voice: number;

  constructor(look: Look) {
    const h = ((look.skin * 31 + look.hair * 17 + look.coat * 7 + look.trim) >>> 0) % 1000;
    this.voice = (VOICE[look.species] ?? 1) * (0.9 + (h / 1000) * 0.2);
    for (let e = 0; e < 3; e++) for (let m = 0; m < 3; m++) this.frames.push(paint(look, e, m).px);
  }

  /**
   * @param line   the text being spoken (empty when idle)
   * @param chars  how many characters have been typed so far
   */
  draw(fb: FrameBuffer, x: number, y: number, border: number, dt: number, time: number, line: string, chars: number,
    /** Only inside this box (a cockpit screen too short for the whole bust shows its middle). */
    cx0 = 0, cy0 = 0, cx1 = Infinity, cy1 = Infinity): void {
    // (Drawn twice in a frame, the comm panel and the cockpit's COM screen, it lives once: the second draw is dt 0.)
    if (time === this.drawnAt) dt = 0;
    this.drawnAt = time;
    // Blink: half-shut, shut, half-shut.
    this.blinkIn -= dt;
    if (this.blinkIn <= 0 && this.blinkT < 0) { this.blinkT = 0; this.blinkIn = 2 + Math.random() * 4; }
    let eye = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      eye = this.blinkT < 0.05 ? 1 : this.blinkT < 0.12 ? 2 : this.blinkT < 0.17 ? 1 : 0;
      if (this.blinkT >= 0.17) this.blinkT = -1;
    }
    // Lip-sync: to the recording while the line is spoken aloud (the babble then keeps quiet), else to
    // the character being typed.
    let mouth = 0;
    const spoken = voiceMouth(line);
    if (spoken >= 0) {
      const flap = Math.floor(time * 14) % 2;
      mouth = spoken > 0.45 ? 2 - flap : spoken > 0.18 ? 1 : 0;
    } else if (line && chars < line.length) {
      const ch = line[Math.max(0, Math.floor(chars) - 1)]?.toUpperCase() ?? ' ';
      const flap = Math.floor(time * 14) % 3;
      mouth = VOWELS.has(ch) ? (flap === 0 ? 1 : 2) : /[A-Z0-9]/.test(ch) ? (flap === 2 ? 0 : 1) : 0;
      // Chatter while the mouth moves (quiet between words).
      sound.chatter(this, this.voice, /[A-Z0-9]/.test(ch));
    }
    if (line !== this.lastLine) { this.staticT = 0.3; this.lastLine = line; }
    this.staticT = Math.max(0, this.staticT - dt);
    const frame = this.frames[eye * 3 + mouth];
    const bob = Math.sin(time * 1.7) > 0.6 ? 1 : 0;

    const W = fb.width, H = fb.height, px = fb.color;
    const bg0 = mix(border, 0xff100c0a, 0.82), bg1 = mix(border, 0xff100c0a, 0.9);
    const tear = Math.floor(time * 7) % 23 === 0 ? Math.floor((time * 113) % PH) : -1;
    // (Clipped short, the shoulders go first: the face is at the top.)
    for (let j = -1; j <= PH; j++) {
      const yy = y + j;
      if (yy < 0 || yy >= H || yy < cy0 || yy >= cy1) continue;
      for (let i = -1; i <= PW; i++) {
        const xx = x + i;
        if (xx < 0 || xx >= W || xx < cx0 || xx >= cx1) continue;
        const o = yy * W + xx;
        if (i === -1 || j === -1 || i === PW || j === PH) { px[o] = border; continue; }
        // Background: tinted feed with scanlines.
        let c = (j & 1) === 0 ? bg0 : bg1;
        const sj = j - bob, si = i + (j === tear ? 2 : 0);
        if (sj >= 0 && sj < PH && si >= 0 && si < PW) {
          const f = frame[sj * PW + si];
          if (f) c = (j & 1) === 1 ? shade(f, 0.9) : f;
        }
        // Static burst when a new line starts.
        if (this.staticT > 0 && BAYER4[((j & 3) << 2) | (i & 3)] < this.staticT * 2.2 && ((i * 7 + j * 13 + Math.floor(time * 60)) % 5) < 2)
          c = (i + j + Math.floor(time * 50)) & 1 ? 0xffd8dce8 : 0xff2a2a34;
        px[o] = c;
      }
    }
  }
}
