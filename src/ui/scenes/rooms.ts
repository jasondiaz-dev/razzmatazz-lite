/**
 * Room scenes: the inside of the bar, the market, the mission room, the repair
 * bay and the shipyard office behind a port's doors. Every room is a shell in
 * the owning race's kit (back wall, ceiling, floor, side walls, lamps), dressed
 * with the port's character (what kind of station it is, or on a planet the
 * local building material and a window onto that world's landscape and
 * weather), then furnished for its trade, with a room-scale keeper of that
 * race at the counter and customers about.
 */
import { hex, mix, shade } from '../../render/color';
import {
  GOODS, HAZ, INK, Sp, TAU, WHITE, arc, bayer, box3, dgrad, disc, ell, glow, hash2, line, poly, put, rect, spike, textWidth, tint, txt, type Rect, type Surf,
} from './kit';
import { drawFigure, figureBox, type Pose, type Role } from './figures';
import { Garb, walkerSprite } from './actors';
import { FIRST_CAPITAL, hullExtent } from './hull';
import { standRazz, type Floor } from './razz';
import { bottles, counter, crates, pipeH, screen, spaceView, sparks, steam } from './props';
import type { Stage } from './stage';
import { CAB, NEON, attractArt, cabinetArt } from './arcadeArt';
import { SIM_NAME } from '../../game/tutorial';

export type RoomId = 'market' | 'shipyard' | 'contracts' | 'repair' | 'bar' | 'armory' | 'arcade';
export interface RoomLayout { use: Rect; exit: Rect; useLabel: string }


/** Sign words per station type (or planet port type): market, bar, contracts. */
const WORDS: [string, string, string][] = [
  ['MARKET', 'CANTINA', 'JOBS'], ['SUPPLY', 'MESS', 'BRIEFING'], ['STORES', 'CAFE', 'CONTRACTS'], ['CHANDLER', 'CANTEEN', 'HIRING'],
  ['EXCHANGE', 'BAR', 'JOBS'], ['STORES', 'GALLEY', 'CONTRACTS'], ['STORE', 'CANTEEN', 'SHIFTS'], ['FENCE', 'DIVE', 'BOUNTIES'],
];

const MATERIAL: Record<string, number> = {
  desert: 0xc89a68, ocean: 0x8a6a48, inhabited: 0xb8a080, industrial: 0x7a7a80, ice: 0x9aa8b8,
  rock: 0x8890a0, toxic: 0x8a9a80, crystal: 0x8a80b0, lava: 0x4a4448, gas: 0xb0a8a0,
};
const STATION_LIGHT = [0xffd8a0, 0xd0e0ff, 0xe8f8ff, 0xffe0a0, 0xff9a50, 0x6aff8a, 0xffc080, 0xff6050];
const STATION_MOOD = [0.95, 0.85, 1.0, 0.85, 0.72, 0.58, 0.72, 0.68];

interface Shell { fy: number; ceilY: number; sw: number; K: number; light: number; planet: boolean; kind: string; exitSide: number }

/** What lies outside the window: space with traffic for a station, or this world's sky, land and weather for a planet. */
function outsideView(st: Stage, kind: string): (s: Surf, r: Rect) => void {
  if (st.ctx.kind !== 'planet') return spaceView(st, true, true);
  const atmo = st.ctx.atmo === undefined || st.ctx.atmo < 0 ? -1 : st.ctx.atmo;
  const seed = st.ctx.seed | 0;
  return (s: Surf, r: Rect): void => {
    const hy = r.y + Math.round(r.h * 0.58);
    const sky = atmo < 0 ? hex(0x05060f) : hex(atmo), skyH = atmo < 0 ? hex(0x14182a) : mix(hex(atmo), WHITE, 0.45);
    dgrad(s, r.x, r.y, r.w, hy - r.y, atmo < 0 ? sky : shade(sky, 0.6), skyH, 3);
    if (atmo < 0) for (let i = 0; i < r.w * r.h / 40; i++) put(s, r.x + ((hash2(i, 1, seed) * r.w) | 0), r.y + ((hash2(i, 2, seed) * (hy - r.y)) | 0), WHITE);
    const g = hex(MATERIAL[kind] ?? 0x8890a0);
    const ground = kind === 'desert' ? hex(0xd8b070) : kind === 'ocean' ? hex(0x2a6aaa) : kind === 'inhabited' ? hex(0x5a9a40) : kind === 'ice' ? hex(0xe0ecf8) : kind === 'lava' ? hex(0x2a2022) : kind === 'toxic' ? hex(0x5a6230) : kind === 'crystal' ? hex(0x4a3a6a) : kind === 'gas' ? mix(skyH, WHITE, 0.4) : shade(g, 0.8);
    for (let x = r.x; x < r.x + r.w; x++) {
      const ridge = Math.round(4 + 5 * Math.abs(Math.sin(x * 0.05 + seed)) + (kind === 'desert' ? 6 * Math.abs(Math.sin(x * 0.015)) : 0));
      for (let y = hy - ridge; y < hy; y++) put(s, x, y, mix(kind === 'ocean' ? hex(0x5a6a5a) : shade(ground, 0.85), skyH, 0.45));
    }
    dgrad(s, r.x, hy, r.w, r.y + r.h - hy, mix(ground, skyH, 0.35), ground, 3);
    for (let y = hy; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const v = Math.sin((y - hy) * 1.2 + x * 0.12 + seed);
      if (kind === 'ocean' && v > 0.85) put(s, x, y, mix(ground, WHITE, 0.4));
      else if (kind === 'desert' && v > 0.9) put(s, x, y, shade(ground, 0.85));
      else if (kind === 'lava' && Math.abs(x - (r.x + r.w * 0.6 + Math.sin(y * 0.3) * 6)) < 1 + (y - hy) * 0.2) put(s, x, y, hex(0xff8a20));
      else if (kind === 'crystal' && hash2(x, y, seed) < 0.02) put(s, x, y, hex(0x60e0ff));
      else if (kind === 'inhabited' && hash2(x >> 2, y >> 1, seed) < 0.1) put(s, x, y, hex(0x3a7a2a));
    }
    if (kind === 'crystal') for (let i = 0; i < 4; i++) { const cx = r.x + ((hash2(i, 5, seed) * r.w) | 0), h = 6 + ((hash2(i, 6, seed) * 12) | 0); spike(s, cx, hy + 2, 2, h, [hex(0xc060e0), hex(0x60e0ff), hex(0xff90d0)][i % 3]); }
    if (kind === 'industrial') for (let i = 0; i < 3; i++) { const cx = r.x + ((hash2(i, 7, seed) * r.w) | 0); rect(s, cx, hy - 16, 3, 16, hex(0x5a5a60)); }
    if (kind === 'inhabited') for (let i = 0; i < 5; i++) { const cx = r.x + ((hash2(i, 8, seed) * r.w) | 0); disc(s, cx, hy - 3, 2, hex(0x2a6a2a)); }
  };
}

/** Weather blowing past the window (sand, snow, ash, spray, cloud). */
function weather(st: Stage, r: Rect, kind: string): void {
  if (st.ctx.kind !== 'planet') return;
  const cfg: Record<string, [number, number, number, number]> = { desert: [0xe8d0a0, 50, 4, 18], ice: [0xffffff, 10, 18, 30], lava: [0x8a8480, 4, 10, 20], ocean: [0xd8e8f8, 20, 1, 6], gas: [0xffffff, 8, 0, 10], toxic: [0xc8e060, 3, -4, 8] };
  const c = cfg[kind];
  if (!c) return;
  const ph = st.rnd() * 50;
  st.anim(0, (o, t) => {
    for (let i = 0; i < c[3]; i++) {
      const x = r.x + ((((hash2(i, 1, ph | 0) * r.w + t * c[1]) % r.w) + r.w) % r.w), y = r.y + ((((hash2(i, 2, ph | 0) * r.h + t * c[2]) % r.h) + r.h) % r.h);
      put(o, Math.round(x), Math.round(y), hex(c[0]));
    }
  });
}

/** Paint the room shell: ceiling, back wall, floor, side walls, port character, lamps. */
function shell(st: Stage): Shell {
  const { W, H, kit: k, p } = st;
  const s = st.bg, T = st.top, B = st.bot, U = B - T;
  const planet = st.ctx.kind === 'planet', kind = st.ctx.planetKind ?? 'rock';
  const type = Math.max(0, Math.min(7, st.ctx.type | 0));
  const fy = Math.round(T + U * 0.64), ceilY = Math.round(T + U * 0.07), sw = Math.round(W * 0.07);
  const mood = planet ? 0.92 : STATION_MOOD[type], light = planet ? (kind === 'lava' ? hex(0xff9a50) : kind === 'ice' ? hex(0xffd890) : p.light) : hex(STATION_LIGHT[type]);
  const mat = planet ? hex(MATERIAL[kind] ?? 0x9098a0) : 0;
  k.ceiling(s, 0, W, 0, ceilY, W / 2, ceilY + U, 1.2);
  rect(s, 0, ceilY, W, 2, INK);
  k.wall(s, 0, ceilY + 2, W, fy - ceilY - 2, 0.45, mood * 0.92);
  if (planet) for (let y = ceilY + 2; y < fy; y++) for (let x = 0; x < W; x++) s.color[y * W + x] = mix(s.color[y * W + x], mat, bayer(x, y) < 0.5 ? 0.5 : 0.38);
  k.floor(s, 0, W, fy, H, W / 2, fy - Math.round((H - fy) * 1.1), 1.4, 0.25);
  if (planet) for (let y = fy; y < H; y++) for (let x = 0; x < W; x++) if (bayer(x, y) < 0.4) s.color[y * W + x] = mix(s.color[y * W + x], shade(mat, 0.8), 0.5);
  tint(s, 0, fy, W, H - fy, mood);
  rect(s, 0, fy, W, 1, INK);
  k.beam(s, 0, W, fy - 4, 4);
  for (const side of [-1, 1]) { // side walls receding to the back wall
    for (let i = 0; i < sw; i++) {
      const x = side < 0 ? i : W - 1 - i, d = sw - i;
      const y0 = Math.max(0, Math.round(ceilY - d * 0.7)), y1 = Math.round(fy + d * 1.0);
      for (let y = y0; y < y1; y++) s.color[y * W + x] = shade(k.wallPix(i * 3 + (side > 0 ? 400 : 0), y), mood * 0.6);
      put(s, x, y0, INK); put(s, x, y1, INK);
    }
  }
  glow(s, W / 2, ceilY + 6, W * 0.5, U * 0.35, light, 0.15);
  // the port's character
  if (!planet) switch (type) {
    case 1: for (let x = sw; x < W - sw; x++) for (let y = fy - 8; y < fy - 4; y++) put(s, x, y, ((x + y) >> 1) & 1 ? HAZ : INK); break;
    case 3: for (let x = 0; x < W; x += 24) { line(s, x, 0, x + 12, ceilY, shade(p.metal, 0.7)); line(s, x + 24, 0, x + 12, ceilY, shade(p.metal, 0.7)); } break;
    case 4: pipeH(s, 0, W, ceilY + 3, 5, mix(p.metal, hex(0xd08030), 0.4), 36); for (let y = ceilY; y < fy; y++) for (let x = 0; x < W; x++) if (hash2(x >> 2, y >> 2, 31) < 0.15 && bayer(x, y) < 0.5) s.color[y * W + x] = shade(s.color[y * W + x], 0.75); break;
    case 5: pipeH(s, 0, W, ceilY + 3, 4, shade(p.metal, 0.5), 30); for (let i = 0; i < 4; i++) { const xa = st.rnd() * W, xb = xa + 30 + st.rnd() * 50; for (let x = Math.round(xa); x < xb; x++) put(s, x, Math.round(ceilY + 8 + Math.sin(((x - xa) / (xb - xa)) * Math.PI) * 8), hex(0x1a1a20)); } break;
    case 6: case 7:
      for (let y = ceilY; y < fy; y++) for (let x = 0; x < W; x++) { const n = hash2(x >> 3, y >> 3, 9); if (n < 0.25) s.color[y * W + x] = shade(mix(hex(0x6a5a4a), s.color[y * W + x], 0.3), 0.7 + ((x * 7 + y * 3) % 5) * 0.06); }
      rect(s, 0, ceilY + 2, W, 5, INK); for (let x = 0; x < W; x++) rect(s, x, ceilY + 3, 1, 3, x % 9 < 2 ? hex(0x5a3a1c) : hex(0x8a5a2c));
      if (type === 7) for (let y = 0; y < fy; y++) for (let x = 0; x < W; x++) if (bayer(x, y) < 0.15) s.color[y * W + x] = mix(s.color[y * W + x], hex(0x801010), 0.5);
      break;
    case 2: for (let x = sw + 6; x < W - sw - 6; x += 40) { rect(s, x, ceilY + 2, 24, 2, mix(light, WHITE, 0.5)); } break;
    default: for (let i = 0; i < 3; i++) k.banner(s, Math.round(W * (0.2 + i * 0.3)), ceilY + 2, 8, Math.round((fy - ceilY) * 0.28), i & 1 ? p.accent : shade(p.trim, 0.9)); break;
  } else switch (kind) {
    case 'desert': { const cx = Math.round(W * 0.5); for (let y = 0; y < ceilY; y++) rect(s, cx - 6, y, 13, 1, hex(0xfff0c0)); for (let y = ceilY; y < fy + 30; y++) { const w = 6 + (y - ceilY) * 0.25; for (let x = Math.round(cx - w); x <= cx + w; x++) if (bayer(x, y) < 0.18) put(s, x, y, mix(s.color[y * W + x] ?? 0, hex(0xfff0c0), 0.5)); } break; }
    case 'ocean': for (let i = 0; i < 2; i++) { const x0 = Math.round(W * (0.15 + i * 0.55)); for (let y = ceilY + 2; y < ceilY + 30; y++) for (let x = x0; x < x0 + 40; x++) if (((x + y) % 6 === 0 || (x - y + 600) % 6 === 0) && y < ceilY + 2 + 28 * Math.sin(((x - x0) / 40) * Math.PI)) put(s, x, y, hex(0x8a7a5a)); } break;
    case 'rock': case 'gas': for (let i = 1; i < 6; i++) arc(s, W / 2, fy + Math.round(U * 0.2), Math.round(W * (0.3 + i * 0.07)), Math.round(U * (0.45 + i * 0.03)), shade(p.trim, 0.8), Math.PI, TAU); break;
    case 'ice': for (let x = 0; x < W; x += 3) rect(s, x, ceilY + 2, 1, 2 + ((x * 7) % 5), hex(0xe8f4ff)); break;
    case 'lava': for (let x = sw + 4; x < W - sw - 4; x += 22) { rect(s, x, ceilY + 10, 10, 2, hex(0xff8a30)); glow(s, x + 5, ceilY + 11, 14, 6, hex(0xff6a20), 0.4); } break;
    case 'toxic': for (let x = sw + 10; x < W - sw; x += Math.round(W * 0.3)) { disc(s, x, ceilY + 8, 3, INK); st.blink(x - 1, ceilY + 7, hex(0xb8ff40), 0.7, x * 0.01, 0.5, 3, 3); } break;
    case 'crystal': for (const cx of [sw + 2, W - sw - 3]) for (let i = 0; i < 3; i++) spike(s, cx + (i - 1) * 3, fy - 2, 2, 10 + i * 5, [hex(0xc060e0), hex(0x60e0ff), hex(0xff90d0)][i]); break;
    default: for (let x = 0; x < W; x += Math.round(W / 6)) { rect(s, x, ceilY + 2, 5, fy - ceilY - 2, hex(0x5a3a1c)); rect(s, x + 1, ceilY + 2, 1, fy - ceilY - 2, hex(0x8a5a2c)); } break;
  }
  for (const lx of [0.3, 0.7]) st.kit.lamp(s, Math.round(W * lx), ceilY + 1, st.blink, 4);
  const K = U > 200 ? 4 : 3;
  return { fy, ceilY, sw, K, light, planet, kind, exitSide: st.mirror ? 1 : -1 };
}

/** The way back out: a door in the back wall near one corner, with an EXIT sign; `m` (pixels a metre) sizes a hangar's door to its people. */
function exitDoor(st: Stage, g: Shell, m = 0): Rect {
  const dw = m ? Math.max(22, Math.round(m * 4.5)) : Math.max(32, Math.round(st.W * 0.1));
  const dh = m ? Math.max(26, Math.round(m * 5.5)) : Math.max(38, Math.round((g.fy - g.ceilY) * 0.62));
  const x = g.exitSide < 0 ? g.sw + 6 : st.W - g.sw - 6 - dw, y = g.fy - 4 - dh;
  const r: Rect = { x, y, w: dw, h: dh };
  if (g.planet) { // ajar onto the landscape
    st.kit.opening(st.bg, r, (o, q) => { outsideView(st, g.kind)(o, q); rect(o, q.x + Math.round(q.w * 0.55), q.y, Math.round(q.w * 0.45), q.h, shade(st.p.metal, 0.6)); }, 2, true, true);
    weather(st, { x: r.x + 2, y: r.y + 2, w: Math.round(dw * 0.5), h: dh - 2 }, g.kind);
  } else st.kit.door(st.bg, r);
  const sg = st.kit.sign(st.bg, x + dw / 2, y - 11, 'EXIT', hex(0x6aff8a));
  return { x: Math.min(x, sg.x), y: sg.y - 1, w: Math.max(dw, sg.w), h: g.fy - 4 - sg.y + 1 };
}

/** A window in the back wall onto space or the planet outside. */
function windowOut(st: Stage, g: Shell, r: Rect): void {
  st.kit.window(st.bg, st.glass, r, outsideView(st, g.kind), null, 3);
  if (g.planet) weather(st, { x: r.x + 3, y: r.y + 3, w: r.w - 6, h: r.h - 6 }, g.kind);
}

/** Someone standing in the room, painted once: seen from behind unless `view` says otherwise. */
function person(s: Surf, x: number, by: number, race: number, tone: number, role: Role, k: number, dir: number, view: 'front' | 'back' | 'side' = 'back', pose: Pose = 'idle', sit = false): void {
  drawFigure(s, x, by, { race, role, h: 13 * k, view, dir, tone, pose, sit, t: tone * 1.7 });
  // (Seated figures are anchored at the seat: their box reaches lower.)
  const b = figureBox(x, by, 13 * k);
  keepers.push(sit ? { ...b, h: b.h + 3 * k } : b);
}

/** The keeper of the room, facing the pilot and at work: drawn every frame among the actors. */
function keeper(st: Stage, x: number, by: number, role: Role, k: number, dir: number, pose: Pose): void {
  const ph = st.rnd() * 10, race = st.race;
  st.anim(1, (o, t) => drawFigure(o, x, by, { race, role, h: 13 * k, view: 'front', dir, pose, t: t + ph }), by);
  keepers.push(figureBox(x, by, 13 * k));
}

/** Someone walking across the room at its very front: over the foreground, and over Razz when nearer. */
function passerby(st: Stage, y: number, k: number): void {
  const ph = st.rnd() * 400, race = st.ar() < 0.5 ? st.race : Math.floor(st.ar() * 9), W = st.W;
  const role: Role = st.ar() < 0.5 ? 'spacer' : 'civilian', tone = Math.floor(st.ar() * 7);
  st.anim(2, (o, t) => {
    const span = W + 80, q = (ph + t * 14) % (2 * span), dir = q < span ? 1 : -1, x = (q < span ? q : 2 * span - q) - 40;
    drawFigure(o, x, y, { race, role, h: 13 * k, view: 'side', dir, pose: 'walk', tone, t });
  }, y);
}

/** A helmet's three flat tones: shadow, base, highlight. */
const HELMET: Record<'gold' | 'chrome', [number, number, number]> = {
  gold: [0x8a5e1a, 0xd9a637, 0xffe58c],
  chrome: [0x5e6474, 0xb9bfcc, 0xffffff],
};

/**
 * One robot DJ behind the decks, seen from the front: a smooth helmet (gold with a black visor, or
 * chrome with an LED visor showing a little equalizer), a black jacket, gloved hands on the gear,
 * and the head dropping on every beat. `beat` counts beats of the bar's music.
 */
export function robotDJ(o: Surf, x: number, by: number, K: number, gold: boolean, beat: number): void {
  const f = beat - Math.floor(beat);
  const nod = Math.round((f < 0.3 ? 1 - f / 0.3 : 0) * K * 0.6);
  const sway = gold ? 0 : Math.round(Math.sin(beat * Math.PI) * K * 0.45);
  const rx = Math.round(2.1 * K), ry = Math.round(2.4 * K);
  const hx = x + sway, hy = Math.round(by - 10.6 * K) + nod;
  const [sh, base, hi] = HELMET[gold ? 'gold' : 'chrome'].map(hex);
  const JK = hex(0x16161e), SHEEN = hex(0x3a3a48), GLOVE = hex(0x0b0b10);
  // Jacket from the shoulders down behind the desk, with a sheen down each side and the zip.
  const shY = hy + ry + Math.round(0.7 * K), sw = Math.round(2.7 * K);
  for (let y = shY; y < by; y++) {
    const w = y === shY ? sw - 1 : sw;
    rect(o, x - w, y, 2 * w + 1, 1, JK);
  }
  rect(o, x - sw, shY + 1, 1, by - shY - 1, SHEEN);
  rect(o, x + sw, shY + 1, 1, by - shY - 1, SHEEN);
  line(o, x, shY + 1, x, by - 1, SHEEN);
  rect(o, hx - Math.round(0.6 * K), hy + ry - 1, Math.round(1.2 * K) + 1, shY - hy - ry + 2, JK);
  // Arms down to the decks: the left hand rides a fader, the right works the platter.
  const handY = by - Math.round(4.7 * K), reach = Math.round(1.2 * K);
  const fader = Math.round(Math.sin(beat * Math.PI * 0.5) * K * 0.7);
  const lh = x - sw - reach + fader, rh = x + sw + reach - Math.round(Math.abs(Math.sin(beat * Math.PI)) * K * 0.5);
  for (const [sx, hxx] of [[x - sw, lh], [x + sw, rh]]) {
    line(o, sx, shY + 2, hxx, handY - 1, JK);
    line(o, sx + (hxx < sx ? -1 : 1), shY + 2, hxx + (hxx < sx ? -1 : 1), handY - 1, JK);
    disc(o, hxx, handY, Math.max(1, Math.round(0.45 * K)), GLOVE);
  }
  // The helmet: an outline, flat tones for shade and shine (no dithering).
  ell(o, hx, hy, rx + 1, ry + 1, INK);
  for (let yy = -ry; yy <= ry; yy++)
    for (let xx = -rx; xx <= rx; xx++) {
      const nx = xx / rx, ny = yy / ry;
      if (nx * nx + ny * ny > 1) continue;
      let c = base;
      if (nx * 0.55 + ny * 0.75 > 0.52) c = sh;
      else if ((nx + 0.42) * (nx + 0.42) + (ny + 0.5) * (ny + 0.5) < 0.06) c = hi;
      put(o, hx + xx, hy + yy, c);
    }
  // Small dark panels at the sides of the head.
  rect(o, hx - rx - 1, hy - Math.round(0.4 * K), 2, Math.round(1.2 * K), INK);
  rect(o, hx + rx, hy - Math.round(0.4 * K), 2, Math.round(1.2 * K), INK);
  // The visor.
  const VIS = hex(0x0a0a12);
  const vTop = hy - Math.round(ry * (gold ? 0.3 : 0.2)), vBot = hy + Math.round(ry * (gold ? 0.55 : 0.45));
  for (let yy = vTop; yy <= vBot; yy++) {
    const ny = (yy - hy) / ry, half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - ny * ny)) * (gold ? 0.92 : 0.8));
    rect(o, hx - half, yy, 2 * half + 1, 1, VIS);
  }
  if (gold) {
    // A long glint across the black glass.
    line(o, hx - Math.round(rx * 0.6), vTop + 1, hx - Math.round(rx * 0.1), vTop + 1, hex(0x5a6a9a));
    put(o, hx + Math.round(rx * 0.45), vBot - 1, hex(0x3a4a6a));
  } else {
    // An equalizer running across the LED visor, red at the foot to yellow at the top.
    const mid = Math.round((vTop + vBot) / 2) + 1, step = Math.floor(beat * 4);
    for (let cx = hx - Math.round(rx * 0.6); cx <= hx + Math.round(rx * 0.6); cx += 2) {
      const h = 1 + Math.floor(hash2(cx - hx, step, 31) * Math.max(2, Math.round(0.9 * K)));
      for (let k = 0; k < h; k++) put(o, cx, mid - k, hex(k === 0 ? 0xff3a2a : k === 1 ? 0xff8a2a : 0xffe04a));
    }
  }
}

/**
 * An easter egg: a duo of helmeted robot musicians playing a set behind their decks, one gold, one
 * chrome, nodding on every beat; the lights on the booth's front chase in time and change colour every
 * bar. They never say a word.
 */
function robotDuo(st: Stage, cx: number, by: number, K: number): void {
  const ph = (st.ctx.seed % 97) / 97;
  const dw = Math.round(7.4 * K), dTop = by - Math.round(4.4 * K), dH = by - dTop;
  const LIGHTS = [0xff3a6a, 0x3ad0ff, 0xffd23a, 0x9a6aff].map(hex), OFF = hex(0x24242e);
  keepers.push({ x: cx - dw - 1 - Math.round(3.5 * K), y: by - Math.round(13 * K), w: 2 * dw + 3 + Math.round(7 * K), h: Math.round(13 * K) });
  st.anim(1, (o, t) => {
    // The bar plays on the game's one tempo (116 beats a minute).
    const beat = t * (116 / 60) + ph;
    robotDJ(o, cx - Math.round(3.5 * K), by - 1, K, true, beat);
    robotDJ(o, cx + Math.round(3.5 * K), by - 1, K, false, beat);
    // The booth: a dark desk, two platters and a mixer on top, a grid of lights on the front.
    rect(o, cx - dw - 1, dTop - 1, 2 * dw + 3, dH + 1, INK);
    rect(o, cx - dw, dTop, 2 * dw + 1, dH, hex(0x15151d));
    rect(o, cx - dw, dTop, 2 * dw + 1, 2, hex(0x30303c));
    for (const side of [-1, 1]) {
      const px = cx + side * Math.round(dw * 0.58), a = beat * Math.PI * 0.6 * side;
      ell(o, px, dTop, Math.round(1.7 * K), Math.max(1, Math.round(0.45 * K)), hex(0x2a2a34));
      put(o, px + Math.round(Math.cos(a) * 1.3 * K), dTop + Math.round(Math.sin(a) * 0.35 * K), hex(0xe8e8f0));
    }
    rect(o, cx - Math.round(1.2 * K), dTop - 1, Math.round(2.4 * K) + 1, 2, hex(0x3a3a48));
    for (let i = 0; i < 4; i++) put(o, cx - Math.round(0.9 * K) + i * Math.round(0.6 * K), dTop - 1, LIGHTS[(i + Math.floor(beat)) % 4]);
    const col = LIGHTS[Math.floor(beat / 4) % 4], col2 = LIGHTS[(Math.floor(beat / 4) + 2) % 4];
    const cols = Math.floor((2 * dw - 4) / 4), rows = Math.max(1, Math.floor((dH - 5) / 4)), b2 = Math.floor(beat * 2);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const on = (c + r + b2) % 4 === 0 || hash2(c * 7 + r, Math.floor(beat), 9) < 0.12;
        rect(o, cx - dw + 3 + c * 4, dTop + 4 + r * 4, 2, 2, on ? ((c + r) & 1 ? col : col2) : OFF);
      }
  }, by);
}

/** Gun shapes side-on, muzzle right, as [dx, dy, w, h, part]: part 0 steel, 1 dark steel, 2 wood or grip, 3 light edge. */
const GUNS: [number, number, number, number, number][][] = [
  [[0, 0, 8, 2, 0], [0, 0, 8, 1, 3], [1, 2, 3, 4, 2], [4, 2, 2, 1, 1]], // pistol
  [[0, 1, 3, 3, 2], [3, 0, 9, 3, 0], [3, 0, 9, 1, 3], [12, 1, 6, 1, 1], [8, 3, 2, 3, 1], [5, 3, 2, 3, 2], [6, -1, 3, 1, 1]], // carbine
  [[0, 1, 6, 2, 2], [0, 2, 3, 2, 2], [6, 0, 5, 3, 0], [11, 0, 10, 2, 1], [11, 0, 10, 1, 3], [13, 2, 5, 2, 2]], // shotgun
  [[0, 1, 4, 4, 1], [4, 0, 19, 4, 0], [4, 0, 19, 1, 3], [23, 1, 5, 2, 1], [8, -2, 10, 2, 1], [10, 4, 3, 3, 1], [15, 4, 2, 3, 2]], // energy rifle
];
const GUN_LEN = [8, 18, 21, 28];

/** One gun for a rack or a counter, outlined. */
function gun(s: Surf, x: number, y: number, kind: number, metal: number): void {
  const cols = [metal, shade(metal, 0.55), hex(0x6a4228), shade(metal, 1.35)];
  for (const [dx, dy, w, h] of GUNS[kind]) rect(s, x + dx - 1, y + dy - 1, w + 2, h + 2, INK);
  for (const [dx, dy, w, h, c] of GUNS[kind]) rect(s, x + dx, y + dy, w, h, cols[c]);
}

/**
 * Armour on a stand against the wall, `u` pixels a unit (the room's figure scale): 0 a light
 * vest on a bare dummy, 1 plate with pauldrons and a helmet, 2 a full heavy suit. Returns the
 * visor's place on the heavy suit (it glows) or null.
 */
function armourStand(s: Surf, x: number, by: number, u: number, kind: number, metal: number, accent: number): { x: number; y: number; w: number } | null {
  const r = (n: number): number => Math.max(1, Math.round(n * u / 4));
  const dummy = hex(0xb8b0a0), cloth = hex(0x4a5a3a);
  // The stand: a foot and a pole.
  rect(s, x - r(6), by - r(2), r(12), r(2) + 1, INK); rect(s, x - r(5), by - r(2), r(10), r(2), shade(metal, 0.7));
  const hip = by - r(20), sho = by - r(36), head = sho - r(6);
  if (kind < 2) { rect(s, x - 1, hip, 3, by - hip - r(2), INK); rect(s, x, hip, 1, by - hip - r(2), shade(metal, 1.1)); }
  const torso = (w: number, c: number): void => {
    rect(s, x - w - 1, sho - 1, 2 * w + 3, hip - sho + 2, INK); rect(s, x - w, sho, 2 * w + 1, hip - sho, c);
  };
  if (kind === 0) {
    torso(r(7), dummy);
    disc(s, x, head, r(4) + 1, INK); disc(s, x, head, r(4), dummy);
    // The vest: olive cloth with pouches, open at the neck.
    rect(s, x - r(7), sho + r(2), 2 * r(7) + 1, hip - sho - r(2), cloth);
    rect(s, x - r(2), sho + r(2), 2 * r(2) + 1, r(3), dummy);
    for (const px of [x - r(6), x + r(2)]) { rect(s, px, hip - r(7), r(4), r(4), shade(cloth, 0.75)); rect(s, px, hip - r(7), r(4), 1, shade(cloth, 1.3)); }
    return null;
  }
  if (kind === 1) {
    torso(r(8), shade(metal, 0.6));
    for (let y = sho + r(2); y < hip - 1; y += r(4)) { rect(s, x - r(8), y, 2 * r(8) + 1, r(3), metal); rect(s, x - r(8), y, 2 * r(8) + 1, 1, shade(metal, 1.35)); }
    for (const sd of [-1, 1]) { const px = x + sd * r(10); ell(s, px, sho + r(2), r(4) + 1, r(3) + 1, INK); ell(s, px, sho + r(2), r(4), r(3), shade(metal, 1.1)); }
    rect(s, x - r(3), sho + r(4), 2 * r(3) + 1, r(5), accent);
    disc(s, x, head, r(5) + 1, INK); disc(s, x, head, r(5), shade(metal, 0.95));
    rect(s, x - r(4), head - 1, 2 * r(4) + 1, r(2), INK);
    return null;
  }
  // The heavy suit stands on its own legs: wide, ribbed, a glowing visor.
  const legW = r(4), gap = r(1);
  for (const sd of [-1, 1]) {
    const lx = sd < 0 ? x - gap - legW : x + gap + 1;
    rect(s, lx - 1, hip - 1, legW + 2, by - r(2) - hip + 2, INK); rect(s, lx, hip, legW, by - r(2) - hip, shade(metal, 0.75));
    rect(s, lx, hip + r(8), legW, r(3), shade(metal, 1.1));
  }
  torso(r(10), shade(metal, 0.8));
  for (let y = sho + r(3); y < hip - 1; y += r(5)) rect(s, x - r(10), y, 2 * r(10) + 1, 1, shade(metal, 0.5));
  for (const sd of [-1, 1]) {
    const ax = sd < 0 ? x - r(10) - r(4) : x + r(10) + 1;
    rect(s, ax - 1, sho - 1, r(4) + 2, hip - sho + r(4) + 2, INK); rect(s, ax, sho, r(4), hip - sho + r(4), shade(metal, 0.7));
    rect(s, ax, sho, r(4), r(3), shade(metal, 1.15));
  }
  rect(s, x - r(4), sho + r(4), 2 * r(4) + 1, r(4), accent);
  const hw = r(6), hy = head - r(2);
  rect(s, x - hw - 1, hy - r(5) - 1, 2 * hw + 3, r(10) + 2, INK); rect(s, x - hw, hy - r(5), 2 * hw + 1, r(10), shade(metal, 0.9));
  rect(s, x - hw, hy - r(5), 2 * hw + 1, 1, shade(metal, 1.4));
  rect(s, x - hw + 1, hy - 1, 2 * hw - 1, r(3), INK);
  return { x: x - hw + 2, y: hy, w: 2 * hw - 3 };
}

/** Clamp a hotspot into the playable band and to at least 30 x 24. */
function band(st: Stage, r: Rect): Rect {
  let { x, y, w, h } = r;
  w = Math.max(30, Math.round(w)); h = Math.max(24, Math.round(h));
  x = Math.max(0, Math.min(st.W - w, Math.round(x)));
  if (y < st.top + 1) { h -= st.top + 1 - y; y = st.top + 1; }
  if (y + h > st.bot - 1) h = st.bot - 1 - y;
  h = Math.max(24, h);
  y = Math.max(st.top + 1, Math.min(st.bot - 1 - h, Math.round(y)));
  return { x, y, w, h };
}

/** The repair bay's scale: pixels a metre, and the crowd size (walker t) its people are drawn at. */
interface Bay { m: number; t: number; capital: boolean; ext: { across: number; tall: number; mPerTex: number }; zoom: number }

/** The row the lift stands on. */
const liftFloor = (st: Stage, g: Shell): number => Math.round(g.fy + (st.bot - g.fy) * 0.45);

/**
 * How big the bay is drawn. A person is 1.8 m: at crowd size (nine pixels) that makes five pixels
 * a metre, so a fighter on the lift is about eleven people long. A hull too big for the bay at that
 * scale is drawn smaller, with the people at the smaller crowd size. Capital hulls never fit.
 */
function bayScale(st: Stage, g: Shell, hull: { race: number; cls: number }): Bay {
  const ext = hullExtent(hull.race, hull.cls), capital = hull.cls >= FIRST_CAPITAL;
  const acrossM = ext.across * ext.mPerTex, tallM = ext.tall * ext.mPerTex;
  const wide = (st.W - 2 * g.sw - 12) * 0.74, high = liftFloor(st, g) - g.ceilY - 22;
  const fits = (m: number): boolean => acrossM * m <= wide && (tallM + 1.6) * m <= high;
  let m = 9 / 1.8, t = 1;
  if (!fits(m)) { m = 7 / 1.8; t = 0; }
  if (!fits(m)) m = Math.min(wide / acrossM, high / (tallM + 1.6));
  return { m, t, capital, ext, zoom: m * ext.mPerTex };
}

/**
 * A light hull up on the lift at the bay's true scale: a hangar, with the mechanic at a cart by
 * the hull, a welder up a work tower, a crane overhead. Returns the mechanic's spot and where Razz
 * may stand (at the same crowd size).
 */
function liftBay(st: Stage, g: Shell, bay: Bay, X: (fr: number) => number, door: Rect): { use: Rect; razz: Floor; want: { x: number; y: number } } {
  const { W, kit: k, p } = st, s = st.bg, f = st.fore, B = st.bot, m = bay.m;
  const M = (v: number): number => Math.max(1, Math.round(v * m));
  const yF = liftFloor(st, g), deck = yF - M(1.6), th = M(0.6);
  const sw = Math.round(bay.ext.across * bay.zoom), sh = Math.round(bay.ext.tall * bay.zoom);
  // The ship off-centre, away from the door.
  let cx = Math.round(W / 2 - g.exitSide * W * 0.05);
  cx = Math.max(g.sw + 8 + (sw >> 1), Math.min(W - g.sw - 8 - (sw >> 1), cx));
  const ship: Rect = { x: cx - (sw >> 1), y: deck + 1 - sh, w: sw, h: sh };
  st.ship = ship;
  st.shipView = { spot: ship, zoom: bay.zoom, clip: null };
  // Hazard paint along the foot of the wall (a metre high, not across the door) and the bay's floor markings.
  for (let x = g.sw; x < W - g.sw; x++) {
    if (x >= door.x - 2 && x < door.x + door.w + 2) continue;
    rect(s, x, g.fy - 4 - M(0.8), 1, M(0.8), ((x + g.fy) >> 2) & 1 ? HAZ : INK);
  }
  for (let x = Math.max(0, ship.x - M(2)); x < Math.min(W, ship.x + sw + M(2)); x++) {
    if ((x >> 2) % 3 === 0) continue;
    const y1 = yF + M(1.2), y2 = deck - M(3.5);
    put(s, x, y1, mix(HAZ, s.color[y1 * W + x], 0.55));
    if (y2 > g.fy + 1) put(s, x, y2, mix(HAZ, s.color[y2 * W + x], 0.65));
  }
  // The lift: its shadow, scissor legs, a deck with hazard edging.
  glow(s, cx, yF, sw * 0.42, M(1.2), INK, 0.55);
  const lw = Math.max(M(5), Math.round(sw * 0.42)), lx0 = cx - (lw >> 1), leg = Math.max(4, M(2.2));
  rect(s, lx0 + 2, yF - 1, lw - 4, 2, shade(p.metal, 0.45));
  for (const sx of [lx0 + M(0.5), lx0 + lw - M(0.5) - leg]) {
    line(s, sx, deck + th, sx + leg, yF - 1, INK); line(s, sx + leg, deck + th, sx, yF - 1, INK);
    line(s, sx + 1, deck + th, sx + leg + 1, yF - 1, shade(p.metal, 0.8));
  }
  rect(s, lx0 - 1, deck - 1, lw + 2, th + 2, INK); rect(s, lx0, deck, lw, th, shade(p.metal, 0.9));
  for (let x = lx0; x < lx0 + lw; x++) if ((x >> 1) & 1) put(s, x, deck + th - 1, HAZ);
  // The crane overhead, its hook paid out to just above the hull.
  k.beam(s, 0, W, g.ceilY + 8, 4);
  const hookY = Math.max(g.ceilY + 20, ship.y - M(2));
  st.anim(1, (o, t) => {
    const x = Math.round(ship.x + sw * (0.3 + 0.4 * (Math.sin(t * 0.2) + 1) / 2)), tw = M(2.4), y0 = g.ceilY + 12;
    rect(o, x - (tw >> 1) - 1, y0, tw + 2, M(0.8) + 1, INK); rect(o, x - (tw >> 1), y0, tw, M(0.8), HAZ);
    rect(o, x, y0 + M(0.8), 1, hookY - y0 - M(0.8), INK);
    rect(o, x - M(0.5), hookY, M(1) + 1, M(0.6) + 1, INK); put(o, x, hookY + M(0.6) + 1, shade(p.metal, 1.2));
  }, g.ceilY);
  // Tool chests along the back wall, an engine on a stand, oil on the floor.
  for (let i = 0; i < 4; i++) {
    const tx = X(0.03) + i * (M(1) + 2);
    if (tx + M(1) > W - g.sw - 4 || (tx + M(1) > door.x - 2 && tx < door.x + door.w + 2)) break;
    box3(s, tx, g.fy - 4 - M(1.1), M(1), M(1.1), hex(0xc03a30));
  }
  const side = -g.exitSide, ex = side > 0 ? W - g.sw - M(4) : g.sw + M(4), ey = Math.min(B - 3, yF + M(3));
  rect(s, ex - 1, ey - M(0.9), 2, M(0.9), INK); rect(s, ex - M(1.2), ey, M(2.4), 1, INK);
  ell(s, ex, ey - M(1.5), M(1.6) + 1, M(0.7) + 1, INK); ell(s, ex, ey - M(1.5), M(1.6), M(0.7), shade(p.metal, 0.8));
  ell(s, ex + side * M(1.6), ey - M(1.5), 1, M(0.6), hex(0x3a3a48));
  for (let i = 0; i < 3; i++) { const ox = Math.round(W * (0.2 + i * 0.27)), oy = Math.min(B - 2, yF + M(1.5) + i * M(1.2)); ell(s, ox, oy, M(1.4) + i, 1, mix(s.color[oy * W + ox], INK, 0.55)); }
  // A work tower at the far end of the hull, a welder on top at the plating.
  const tx = cx + side * Math.round(sw * 0.3), tTop = Math.min(deck - M(1), ship.y + Math.round(sh * 0.5)), tBot = yF + M(1.2), tw = M(1.8);
  rect(f, tx - 1, tTop - 1, tw + 2, 2, INK); rect(f, tx, tTop - 1, tw, 1, shade(p.metal, 1.1));
  for (const ux of [tx, tx + tw - 1]) { rect(f, ux - 1, tTop, 3, tBot - tTop, INK); rect(f, ux, tTop, 1, tBot - tTop, HAZ); }
  for (let y = tTop + M(1.5); y < tBot - 1; y += M(1.5)) line(f, tx, y - M(1.5) + 1, tx + tw - 1, y, shade(p.metal, 0.7));
  const wsp = new Sp(), wdir = -side, wph = st.rnd() * 9, wx = tx + (tw >> 1);
  st.anim(2, (o, t) => { wsp.clear(); walkerSprite(wsp, (st.race + 4) % 9, 0, bay.t, 3, Garb.HardHat); wsp.flush(o, wx, tTop - 1, ((t * 0.2 + wph) % 1) < 0.85 ? wdir : -wdir, true); }, tTop);
  sparks(st, wx + wdir * (M(0.8) + 1), tTop - M(1.2), M(2.5), hex(0xffd070), 2);
  // The mechanic at a diagnostic cart by the end of the ship nearer the door, a cable to the hull.
  const my = Math.min(B - 2, yF + M(2.6)), mx = Math.max(g.sw + M(3), Math.min(W - g.sw - M(3), cx - side * Math.round(sw * 0.38)));
  const cw = Math.max(5, M(1.1)), ch = Math.max(5, M(1.3)), cartX = side > 0 ? mx + M(0.9) : mx - M(0.9) - cw;
  for (let q = 0; q <= 1; q += 0.02) put(f, Math.round(cartX + cw / 2 + (cx - cartX - cw / 2) * q), Math.round(my - ch + (deck - M(0.5) - my + ch) * q + Math.sin(q * Math.PI) * M(0.8)), q < 0.5 ? hex(0x1a1a22) : hex(0xd08030));
  box3(f, cartX, my - ch, cw, ch, shade(p.metal, 0.7));
  rect(f, cartX + 1, my - ch + 1, cw - 2, Math.max(2, ch >> 1) - 1, hex(0x0a1a10));
  st.blink(cartX + 1, my - ch + 1, hex(0x6aff8a), 1.3, 0.1, 0.6, cw - 2, 1);
  const msp = new Sp(), mph = st.rnd() * 9;
  st.anim(2, (o, t) => {
    // Turning between the hull and the cart's readout.
    const dir = (t * 0.17 + mph) % 1 < 0.6 ? side : -side;
    msp.clear(); walkerSprite(msp, st.race, 0, bay.t, 1, Garb.HardHat); msp.flush(o, mx, my, dir, true);
  }, my);
  keepers.push({ x: mx - 3, y: my - 11, w: 7, h: 12 });
  k.sign(s, X(0.5), g.ceilY + 14, 'REPAIR BAY', hex(0xffa040), 'repair');
  const hgt = bay.t ? 10 : 8, ux0 = Math.min(cartX, mx - 2) - 2, ux1 = Math.max(cartX + cw, mx + 3) + 2;
  return {
    use: { x: ux0, y: my - hgt - 2, w: ux1 - ux0, h: hgt + 4 },
    razz: { y0: Math.min(B - 1, yF + M(1.8)), y1: B - 1, x0: g.sw + 4, x1: W - g.sw - 4, h: bay.t ? 9 : 7 },
    want: { x: mx - side * M(2), y: my },
  };
}

/**
 * A capital hull is far too big for any bay: she lies moored outside, and the bay (at room scale,
 * with its own people) looks out through a great window at all of her, out in space with stars
 * around her, service gantries reaching out to her and work pods (drawn to her scale) at her side.
 */
function mooringBay(st: Stage, g: Shell, bay: Bay, X: (fr: number) => number): { use: Rect; razz: Floor | null; want: null } {
  const { W, H, kit: k, p } = st, s = st.bg, B = st.bot, K = g.K;
  const r: Rect = { x: X(0.02), y: g.ceilY + 18, w: X(0.98) - X(0.02), h: g.fy - 12 - (g.ceilY + 18) };
  windowOut(st, g, r);
  const before = s.color.slice();
  const t = 3, inner: Rect = { x: r.x + t, y: r.y + t, w: r.w - 2 * t, h: r.h - 2 * t };
  // All of her, with space around her: she is outside, not in here. (The bigger she is, the farther off she lies,
  // and the work pods by her, a few metres long, show how big.) She is fitted to the window by her drawn outline;
  // `zoom` is the estimate from her model's box (a little small), for the pods.
  const FIT = 0.78, zoom = FIT * Math.min(inner.w / bay.ext.across, inner.h / bay.ext.tall);
  const pxPerM = zoom / bay.ext.mPerTex;
  const cx = inner.x + inner.w / 2, cy = inner.y + inner.h / 2;
  const mask = new Uint8Array(W * H);
  st.ship = inner;
  st.shipView = { spot: inner, zoom, clip: inner, mask, fit: FIT };
  // Gantries reaching out to her from the window's foot, lamps at their ends; work pods along her side.
  const gc = shade(p.metal, 0.45), gl = shade(p.metal, 0.7);
  const truss = (x0: number, y0: number, x1: number, y1: number): void => {
    const n = Math.max(1, Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n);
      for (let dy = 0; dy < 4; dy++) {
        const c = dy === 0 || dy === 3 ? gc : (i % 4 < 2) === (dy === 1) ? gl : 0;
        if (c && k.inside(x - inner.x, y + dy - inner.y, inner.w, inner.h)) put(st.glass, x, y + dy, c);
      }
    }
  };
  const footY = inner.y + inner.h - 4, a = inner.x + Math.round(inner.w * 0.12), b = inner.x + Math.round(inner.w * 0.84);
  // (Out to her hull, either side of her middle.)
  const ta = [Math.round(cx - inner.w * 0.1), Math.round(cy + inner.h * 0.06)], tb = [Math.round(cx + inner.w * 0.09), Math.round(cy + inner.h * 0.1)];
  truss(a, footY, ta[0], ta[1]);
  truss(b, footY, tb[0], tb[1]);
  st.blink(ta[0], ta[1] - 1, hex(0xff4a3a), 0.8, 0, 0.5);
  st.blink(tb[0], tb[1] - 1, hex(0x6aff8a), 0.6, 0.4, 0.5);
  // Work pods eight metres long, to her scale: at a dreadnought's distance hardly more than a light.
  const pw = Math.max(1, Math.min(3, Math.round(8 * pxPerM))), ph = Math.max(1, Math.round(pw * 0.6));
  const pods = [0, 1].map(() => ({ y: Math.round(cy + inner.h * (st.rnd() * 0.5 - 0.25)), ph: st.rnd() * 100, v: 3 + st.rnd() * 3 }));
  st.anim(1, (o, tt) => {
    for (const q of pods) {
      const x = inner.x + Math.round(((tt * q.v + q.ph) % (inner.w + 20)) - 10), y = q.y + Math.round(Math.sin(tt * 0.5 + q.ph) * 2);
      if (!k.inside(x - 1 - inner.x, y - 1 - inner.y, inner.w, inner.h) || !k.inside(x + pw - inner.x, y + ph - inner.y, inner.w, inner.h)) continue;
      rect(o, x - 1, y, pw, ph, shade(p.metal, 1.2));
      if (((tt * 2 + q.ph) | 0) & 1) put(o, x, y - 1, hex(0xffe9a0));
    }
  }, inner.y);
  // The bay floor at room scale: the mechanic at the diagnostic rig, a cable out to her, tool chests.
  for (let i = 0; i < 3; i++) { const tx = X(0.05) + i * 20; box3(s, tx, g.fy - 30, 16, 26, hex(0xc03a30)); for (let y = g.fy - 26; y < g.fy - 6; y += 5) rect(s, tx + 2, y, 12, 1, shade(hex(0xc03a30), 0.6)); }
  const ex = g.exitSide < 0 ? W - g.sw - 30 : g.sw + 30, ey = g.fy + 20;
  rect(s, ex - 1, ey, 3, 14, INK); rect(s, ex - 10, ey + 13, 21, 2, INK);
  ell(s, ex, ey - 6, 11, 7, INK); ell(s, ex, ey - 6, 10, 6, shade(p.metal, 0.8)); for (let i = -8; i <= 8; i += 3) rect(s, ex + i, ey - 11, 1, 10, shade(p.metal, 0.55)); ell(s, ex + 10, ey - 6, 3, 5, hex(0x3a3a48));
  for (let i = 0; i < 4; i++) { const ox = Math.round(W * (0.15 + i * 0.22)), oy = Math.round(g.fy + (B - g.fy) * (0.5 + (i & 1) * 0.3)); ell(s, ox, oy, 8 + i * 2, 2, mix(s.color[oy * W + ox], INK, 0.6)); }
  const mx = X(g.exitSide < 0 ? 0.62 : 0.38), my = Math.round(g.fy + (B - g.fy) * 0.6);
  const rigx = mx + (g.exitSide < 0 ? -2 : -14);
  box3(s, rigx, my - 22, 16, 20, shade(p.metal, 0.7)); screen(st, { x: rigx + 2, y: my - 20, w: 12, h: 8 }, 'trace', hex(0x6aff8a));
  const hx = inner.x + Math.round(inner.w * 0.5);
  for (let c = 0; c < 2; c++) for (let q = 0; q <= 1; q += 0.02) put(s, Math.round(rigx + 8 + (hx - rigx - 8) * q), Math.round(my - 10 + (inner.y + inner.h - my + 10) * q + Math.sin(q * Math.PI) * (8 + c * 4)), c ? hex(0xd08030) : hex(0x1a1a22));
  keeper(st, mx + (g.exitSide < 0 ? 10 : -10), my, 'mechanic', K, -g.exitSide, 'wrench');
  k.sign(s, X(0.5), g.ceilY + 5, 'REPAIR BAY', hex(0xffa040), 'repair');
  // She shows only through the glass: not where the bay's furniture stands in front of it.
  for (let y = inner.y; y < inner.y + inner.h; y++)
    for (let x = inner.x; x < inner.x + inner.w; x++) {
      const i = y * W + x;
      if (s.color[i] === before[i] && k.inside(x - inner.x, y - inner.y, inner.w, inner.h)) mask[i] = 1;
    }
  return { use: { x: Math.min(rigx, mx - 16) - 2, y: my - 13 * K, w: 34, h: 13 * K + 2 }, razz: null, want: null };
}

/** People Razz should not stand over (the keepers), gathered while a room is built. */
let keepers: Rect[] = [];

export function buildRoom(st: Stage, room: RoomId): RoomLayout {
  keepers = [];
  const g = shell(st);
  const { W, H, kit: k, p, rnd } = st;
  const s = st.bg, f = st.fore, T = st.top, B = st.bot, U = B - T, K = g.K;
  const type = st.ctx.kind === 'planet' ? ([0, 1, 2, 4, 6].includes(st.ctx.type) ? st.ctx.type : 0) : Math.max(0, Math.min(7, st.ctx.type | 0));
  const words = WORDS[type];
  // The repair bay is drawn at its ship's scale (a hangar for a light hull).
  const hull = st.ctx.hull ?? { race: st.race, cls: 0 };
  const bay = room === 'repair' ? bayScale(st, g, hull) : null;
  const exit = exitDoor(st, g, bay && !bay.capital ? bay.m : 0);
  let razzFloor: Floor | null = null, razzWant: { x: number; y: number } | null = null;
  const far = g.exitSide < 0 ? exit.x + exit.w + 8 : g.sw + 6; // free back wall starts here
  const farEnd = g.exitSide < 0 ? W - g.sw - 6 : exit.x - 8;
  const X = (fr: number): number => Math.round(far + (farEnd - far) * fr);
  let use: Rect, useLabel: string;
  // A rug in the race's floor pattern breaks the open floor (not in the bay or the bar).
  if (room === 'market' || room === 'contracts' || room === 'shipyard') {
    const rx0 = Math.round(W * 0.22), rx1 = Math.round(W * 0.78), ry0 = Math.round(g.fy + (B - g.fy) * 0.35), ry1 = B + 6;
    for (let y = ry0; y < ry1; y++) { const t = (y - ry0) / (ry1 - ry0), a = rx0 - t * W * 0.08, b = rx1 + t * W * 0.08; for (let x = Math.round(a); x < b; x++) put(s, x, y, x < a + 2 || x > b - 3 || y < ry0 + 2 ? shade(p.trim, 0.8) : mix(k.floorPix(Math.round((x - W / 2) * 3), y * 6), shade(p.accent, 0.5), 0.35)); }
  }

  switch (room) {
    case 'bar': {
      const winW = Math.max(36, Math.round(W * 0.15));
      const win: Rect = { x: g.exitSide < 0 ? far : farEnd - winW, y: g.ceilY + 10, w: winW, h: Math.round((g.fy - g.ceilY) * 0.5) };
      windowOut(st, g, win);
      const b0 = g.exitSide < 0 ? win.x + winW + 8 : far, b1 = g.exitSide < 0 ? farEnd : win.x - 8;
      // back bar: mirror strip, shelves of glowing bottles, the bar's name in neon
      const sy0 = g.ceilY + 18;
      rect(s, b0 - 1, sy0 - 3, b1 - b0 + 2, g.fy - sy0 - 2, INK);
      dgrad(s, b0, sy0 - 2, b1 - b0, g.fy - sy0 - 4, mix(INK, g.light, 0.18), mix(INK, g.light, 0.32), 3);
      for (let y = sy0 + 2; y < g.fy - 8; y += 4) for (let x = b0; x < b1; x++) if (((x + y) & 7) === 0) put(s, x, y, mix(g.light, WHITE, 0.5));
      for (let i = 0; i < 3; i++) bottles(s, b0 + 2, sy0 + 10 + i * Math.round((g.fy - sy0 - 14) / 3.2), b1 - b0 - 4, rnd, shade(p.trim, 0.7));
      glow(s, (b0 + b1) / 2, sy0 + 16, (b1 - b0) * 0.5, 18, g.light, 0.35);
      const word = words[1], bs = k.sign(s, (b0 + b1) / 2, g.ceilY + 5, word, hex(0xff6ad0), 'bar');
      st.blink(bs.x, bs.y, hex(0xff6ad0), 1.7, 0.2, 0.9, bs.w, 1);
      // the bar counter at mid height, the barkeep behind it
      const cy = Math.round(T + (H - T) * 0.5);
      const kx = Math.round((b0 + b1) / 2 + (st.variant - 1) * (b1 - b0) * 0.15);
      keeper(st, kx, cy + 4, 'barkeep', K, g.exitSide, 'polish');
      counter(f, Math.min(b0, far) - 4, cy, Math.max(b1, farEnd) - Math.min(b0, far) + 8, 14, hex(0x9a6a3a), hex(0x4a2a18));
      for (let x = Math.min(b0, far); x < Math.max(b1, farEnd); x += 30) { rect(f, x, cy - 3, 2, 3, hex(0xc8f0ff)); put(f, x, cy - 4, hex(0xffd060)); }
      // An easter egg in about one bar in three: a robot duo playing a set on the side away from the door
      // (the stool in front of their booth is left empty).
      const duo = hash2(st.ctx.seed, 41, 7) < 0.34, duoX = g.exitSide < 0 ? Math.round(W * 0.8) : Math.round(W * 0.2);
      // patrons on stools, backs to us; a table to one side
      for (let i = 0; i < 3; i++) {
        const px = Math.round(b0 + (b1 - b0) * (0.15 + i * 0.35));
        if (Math.abs(px - kx) < 10 || (duo && Math.abs(px - duoX) < 10 * K)) continue;
        rect(f, px - 1, cy + 28, 3, 14, INK); rect(f, px - 4, cy + 26, 9, 3, hex(0xc08040));
        person(f, px, cy + 26, (st.race + i * 3 + 1) % 9, i + 2, i === 1 ? 'spacer' : i ? 'merc' : 'civilian', K, 1, 'back', 'idle', true);
      }
      const tx = g.exitSide < 0 ? Math.round(W * 0.2) : Math.round(W * 0.8), ty = Math.round(g.fy + (B - g.fy) * 0.75);
      ell(f, tx, ty - 6, 16, 4, INK); ell(f, tx, ty - 6, 15, 3, hex(0x7a4a2a)); rect(f, tx - 1, ty - 3, 3, 10, INK);
      { const sx = tx - 26, sy = ty + 6; rect(f, sx - K - 2, sy - 3 * K + 2, 2 * K + 4, 3, INK); rect(f, sx - K - 1, sy - 3 * K + 3, 2 * K + 2, 1, hex(0xc08040)); rect(f, sx - 1, sy - 3 * K + 5, 3, 3 * K - 5, INK); person(f, tx - 26, ty + 6, (st.race + 5) % 9, 4, 'civilian', K, 1, 'side', 'idle', true); }
      steam(st, tx + 4, ty - 10, 10, hex(0xc8c8d0), 0.5, 2);
      for (const fx2 of [0.45, 0.72]) { const x = Math.round(W * fx2), y = B - 4; ell(f, x, y, 22, 5, INK); ell(f, x, y, 21, 4, hex(0x6a3a20)); rect(f, x - 1, y - 7, 3, 4, hex(0xffd080)); glow(f, x, y - 5, 12, 6, hex(0xffb060), 0.6); }
      if (duo) robotDuo(st, duoX, Math.round(g.fy + (B - g.fy) * 0.64), K);
      // a slow ceiling fan
      const fx = Math.round(W / 2), fyy = g.ceilY + 4;
      st.anim(2, (o, t) => { const a = t * 1.3; for (let i = 0; i < 2; i++) { const c = Math.cos(a + i * Math.PI / 2) * 14; line(o, fx - c, fyy, fx + c, fyy, hex(0x3a2a20)); } disc(o, fx, fyy, 1, INK); });
      passerby(st, B - 2, K);
      use = { x: kx - 6 * K, y: cy + 4 - 13 * K, w: 12 * K, h: 13 * K };
      useLabel = 'BARKEEP';
      break;
    }
    case 'market': {
      // price board across the top
      const bx0 = X(0.05), bx1 = X(0.95), by0 = g.ceilY + 5, bh = Math.max(26, Math.round(U * 0.15));
      rect(s, bx0 - 2, by0 - 2, bx1 - bx0 + 4, bh + 4, INK); rect(s, bx0 - 1, by0 - 1, bx1 - bx0 + 2, bh + 2, p.trim);
      rect(s, bx0, by0, bx1 - bx0, bh, hex(0x0a0c08));
      const names = ['ORE', 'FOOD', 'FUEL', 'TECH', 'MEDS', 'ARMS'];
      const rows = Math.max(2, Math.floor((bh - 2) / 7)), cols = (bx1 - bx0) > 150 ? 2 : 1, cw = Math.floor((bx1 - bx0) / cols);
      for (let i = 0; i < rows * cols; i++) txt(s, names[i % 6], bx0 + 3 + Math.floor(i / rows) * cw, by0 + 2 + (i % rows) * 7, hex(0xf2d36b));
      const ph = rnd() * 50;
      st.anim(0, (o, t) => {
        const tick = Math.floor(t * 0.8 + ph);
        for (let i = 0; i < rows * cols; i++) {
          const v = 20 + ((hash2(i, tick, 3) * 980) | 0), up = hash2(i, tick, 4) < 0.5, x = bx0 + Math.floor(i / rows) * cw + cw - 26, y = by0 + 2 + (i % rows) * 7;
          rect(o, x, y, 24, 5, hex(0x0a0c08));
          txt(o, String(v), x, y, up ? hex(0x6aff8a) : hex(0xff6a4a));
          put(o, x + 20, y + (up ? 1 : 3), up ? hex(0x6aff8a) : hex(0xff6a4a)); put(o, x + 21, y + 2, up ? hex(0x6aff8a) : hex(0xff6a4a));
        }
      });
      // racks of goods down both sides, sacks and crates on the floor
      for (const side of [0, 1]) {
        const rx = side ? X(0.72) : X(0.02), rw = Math.round((farEnd - far) * 0.26), ry0 = by0 + bh + 8;
        rect(s, rx - 1, ry0 - 1, rw + 2, g.fy - 4 - ry0 + 2, INK); rect(s, rx, ry0, rw, g.fy - 4 - ry0, shade(p.metal, 0.4));
        for (let y = ry0 + 10; y < g.fy - 4; y += 11) { rect(s, rx, y, rw, 2, shade(p.trim, 0.8)); for (let x = rx + 1; x < rx + rw - 7; x += 8) box3(s, x, y - 7, 6, 6, GOODS[(hash2(x, y, 2) * 6) | 0]); }
      }
      crates(f, X(0.08), B - 2, 4, hex(0x9a6a3a), rnd);
      for (let i = 0; i < 3; i++) { const sx = X(0.85) + i * 9; ell(f, sx, B - 8, 5, 6, INK); ell(f, sx, B - 8, 4, 5, hex(0xc8a868)); put(f, sx, B - 14, hex(0x8a6a3a)); }
      // the trader at the counter, with scales and a terminal
      const cy = g.fy + 6, cx = X(0.5), cw2 = Math.max(70, Math.round((farEnd - far) * 0.4));
      keeper(st, cx, cy + 2, 'trader', K, g.exitSide, 'tap');
      counter(f, cx - (cw2 >> 1), cy, cw2, 16, hex(0x9a6a3a), hex(0x5a3a20));
      const scx = cx - (cw2 >> 1) + 12;
      rect(f, scx, cy - 12, 1, 12, INK);
      st.anim(2, (o, t) => { const tl = Math.round(Math.sin(t * 1.2) * 2); line(o, scx - 7, cy - 11 + tl, scx + 7, cy - 11 - tl, INK); rect(o, scx - 9, cy - 9 + tl, 5, 1, HAZ); rect(o, scx + 5, cy - 9 - tl, 5, 1, HAZ); });
      screen(st, { x: cx + (cw2 >> 1) - 18, y: cy - 12, w: 14, h: 9 }, 'bars', hex(0xf2d36b));
      rect(s, cx + (cw2 >> 1) - 12, cy - 3, 2, 3, INK);
      person(f, X(0.3), B - 4, (st.race + 2) % 9, 5, 'spacer', K, 1);
      { const cx2 = X(0.62), cyy = B - 6; rect(f, cx2 - 16, cyy - 10, 32, 8, INK); rect(f, cx2 - 15, cyy - 9, 30, 6, hex(0x8a6a40)); for (let i = 0; i < 5; i++) box3(f, cx2 - 13 + i * 6, cyy - 15, 4, 4, GOODS[i]); disc(f, cx2 - 10, cyy, 3, INK); disc(f, cx2 + 10, cyy, 3, INK); }
      person(s, X(0.78), g.fy + 10, (st.race + 6) % 9, 8, 'civilian', K - 1 || 1, -1);
      k.sign(s, cx, g.fy - 16, words[0], hex(0xf2d36b), 'market');
      use = { x: cx - (cw2 >> 1), y: cy + 2 - 13 * K, w: cw2, h: 13 * K + 14 };
      useLabel = 'TRADER';
      break;
    }
    case 'contracts': {
      // the mission board: notices, wanted posters, string
      const bx = X(0.02), bw = Math.round((farEnd - far) * 0.56), by = g.ceilY + 8, bh = g.fy - 12 - by;
      k.opening(s, { x: bx, y: by, w: bw, h: bh }, (o, r) => {
        dgrad(o, r.x, r.y, r.w, r.h, hex(0x6a4a2a), hex(0x5a3a20), 2);
        const pins: [number, number][] = [];
        for (let i = 0; i < Math.round(r.w * r.h / 160); i++) {
          const nx = r.x + 4 + ((hash2(i, 1, 7) * (r.w - 16)) | 0), ny = r.y + 6 + ((hash2(i, 2, 7) * (r.h - 18)) | 0), wanted = i % 5 === 0;
          const nw = wanted ? 11 : 8, nh = wanted ? 13 : 9;
          rect(o, nx - 1, ny - 1, nw + 2, nh + 2, INK); rect(o, nx, ny, nw, nh, wanted ? hex(0xe8d8a8) : i & 1 ? WHITE : hex(0xe8e0c0));
          if (wanted) { rect(o, nx + 3, ny + 2, 5, 3, INK); rect(o, nx + 2, ny + 5, 7, 4, INK); rect(o, nx + 1, ny + 10, 9, 1, hex(0xd04a3a)); }
          else for (let l = ny + 2; l < ny + nh - 1; l += 2) rect(o, nx + 1, l, nw - 2 - ((l * 3) % 3), 1, hex(0x5a5a5a));
          put(o, nx + (nw >> 1), ny, hex(0xd04a3a)); pins.push([nx + (nw >> 1), ny]);
        }
        for (let i = 0; i + 1 < pins.length; i += 3) line(o, pins[i][0], pins[i][1], pins[i + 1][0], pins[i + 1][1], hex(0xc03030));
      }, 3, false, true);
      k.sign(s, bx + bw / 2, by - 10 < g.ceilY + 2 ? by + 2 : by - 10, words[2], hex(0xb8ff9a), 'contracts');
      // two mercenaries reading it
      person(s, bx + Math.round(bw * 0.3), g.fy + 14, (st.race + 4) % 9, 3, 'merc', K, 1);
      person(s, bx + Math.round(bw * 0.62), g.fy + 18, (st.race + 7) % 9, 6, 'spacer', K, -1);
      // the agent at a desk with a terminal (or a holo-table)
      const ax = X(0.82), dy = g.fy + 10;
      keeper(st, ax, dy, type === 1 ? 'officer' : 'agent', K, -g.exitSide, st.variant === 2 ? 'point' : 'tap');
      counter(f, ax - 22, dy, 44, 14, shade(p.metal, 1.0), shade(p.metal, 0.55));
      screen(st, { x: ax - 18, y: dy - 13, w: 16, h: 11 }, st.variant === 1 ? 'map' : 'text', hex(0xb8ff9a));
      rect(s, ax - 11, dy - 2, 2, 2, INK);
      if (st.variant !== 0) {
        const hx = X(0.55), hy = Math.round(g.fy + (B - g.fy) * 0.55);
        ell(f, hx, hy, 18, 4, INK); ell(f, hx, hy, 17, 3, p.trim); rect(f, hx - 3, hy + 3, 7, 10, INK);
        st.anim(2, (o, t) => { for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU + t; put(o, Math.round(hx + Math.cos(a) * 9), Math.round(hy - 10 + Math.sin(a * 2) * 3 + Math.sin(a) * 5), hex(0xb8ff9a)); } });
      }
      { const bx2 = X(0.12), by2 = B - 4, sh = Math.round(K * 2.4); rect(f, bx2, by2 - sh - 3, 44, 4, INK); rect(f, bx2 + 1, by2 - sh - 2, 42, 2, hex(0x7a5a3a)); rect(f, bx2 + 3, by2 - sh + 1, 2, sh, INK); rect(f, bx2 + 39, by2 - sh + 1, 2, sh, INK); person(f, bx2 + 14, by2 + 1, (st.race + 5) % 9, 1, 'merc', K, 1, 'side', 'idle', true); }
      passerby(st, B - 2, K);
      use = { x: ax - 24, y: dy - 13 * K, w: 48, h: 13 * K + 14 };
      useLabel = 'AGENT';
      break;
    }
    case 'repair': {
      const r = bay && !bay.capital ? liftBay(st, g, bay, X, exit) : mooringBay(st, g, bay ?? bayScale(st, g, hull), X);
      use = r.use;
      useLabel = 'MECHANIC';
      if (r.razz) razzFloor = r.razz;
      if (r.want) razzWant = r.want;
      break;
    }
    case 'armory': {
      // The gun wall: a pegboard of personal weapons, the big energy rifle on its own lit plate at the top.
      const steel = mix(p.metal, hex(0x6a7080), 0.6), red = hex(0xff6a4a);
      const px0 = X(0.02), px1 = X(0.47), py0 = g.ceilY + 16, py1 = g.fy - 8, pw = px1 - px0;
      rect(s, px0 - 2, py0 - 2, pw + 4, py1 - py0 + 4, INK); rect(s, px0 - 1, py0 - 1, pw + 2, py1 - py0 + 2, p.trim);
      rect(s, px0, py0, pw, py1 - py0, hex(0x23262a));
      for (let y = py0 + 2; y < py1; y += 4) for (let x = px0 + 2 + ((y >> 2) & 1) * 2; x < px1 - 1; x += 4) put(s, x, y, hex(0x15171a));
      const hero = Math.round(px0 + pw / 2 - GUN_LEN[3] / 2), hy0 = py0 + 6;
      rect(s, hero - 4, hy0 - 4, GUN_LEN[3] + 8, 11, hex(0x2e1a18)); glow(s, hero + 14, hy0 + 1, 24, 8, red, 0.3);
      gun(s, hero, hy0, 3, shade(steel, 1.1));
      const coil = [hero + 9, hy0 - 2]; // the coil housing: rings that charge along it
      const ph = rnd() * 10;
      st.anim(0, (o, t) => { for (let i = 0; i < 4; i++) { const q = (Math.sin(t * 3 + ph - i * 0.9) + 1) / 2; rect(o, coil[0] + i * 2 + 1, coil[1], 1, 2, mix(hex(0x2a8a9a), hex(0xbaffff), q)); } });
      // Rows below it: carbines, shotguns, then pistols, as many as fit.
      const order = [1, 2, 0, 1, 0, 2, 0];
      let ri = 0;
      for (let y = hy0 + 12; y + 7 < py1; y += 10, ri++) {
        const kind = order[ri % order.length], len = GUN_LEN[kind], gap = kind === 0 ? 5 : 6;
        const n = Math.max(1, Math.floor((pw - 6 + gap) / (len + gap))), x0 = px0 + Math.round((pw - n * (len + gap) + gap) / 2);
        for (let i = 0; i < n; i++) gun(s, x0 + i * (len + gap), y, kind, hash2(i, ri, 5) < 0.3 ? shade(steel, 0.75) : steel);
        rect(s, px0 + 1, y + 7, pw - 2, 1, shade(p.trim, 0.6));
      }
      const word = type === 1 ? 'ARMOURY' : type === 7 ? 'GUNS' : 'ARMS';
      k.sign(s, px0 + pw / 2, py0 - 13 < g.ceilY + 2 ? py0 + 2 : py0 - 13, word, red, 'armory');
      // The charging rack: power cells in their cradles, each light running up to full, then a green blink.
      const cx0 = X(0.5), cw0 = Math.max(18, Math.round((farEnd - far) * 0.07)), cy0 = Math.round(g.fy - (g.fy - g.ceilY) * 0.5), cbot = g.fy + 2;
      rect(s, cx0 - 1, cy0 - 1, cw0 + 2, cbot - cy0 + 2, INK); rect(s, cx0, cy0, cw0, cbot - cy0, shade(p.metal, 0.45));
      rect(s, cx0, cy0, cw0, 2, shade(p.metal, 0.9)); rect(s, cx0 + 2, cy0 + 3, cw0 - 4, 5, hex(0x0a0c08));
      txt(s, 'CHG', cx0 + Math.round((cw0 - textWidth('CHG')) / 2), cy0 + 3, hex(0x6aff8a));
      const cells: [number, number][] = [];
      for (let y = cy0 + 11; y + 9 < cbot; y += 10) for (let x = cx0 + 2; x + 4 < cx0 + cw0; x += 6) { box3(s, x, y, 4, 6, hex(0x3a4048)); rect(s, x + 1, y - 1, 2, 1, shade(steel, 1.2)); cells.push([x, y]); }
      st.anim(0, (o, t) => {
        cells.forEach(([x, y], i) => {
          const q = (t * 0.25 + hash2(i, 3, 9)) % 1.3, lvl = Math.min(4, Math.floor(q * 5));
          for (let j = 0; j < 4; j++) put(o, x + 1 + (j & 1), y + 4 - (j >> 1) * 2, j < lvl ? (lvl === 4 ? (((t * 4) | 0) & 1 ? hex(0x6aff8a) : hex(0x1a4a2a)) : hex(0xf2d36b)) : hex(0x20242a));
          put(o, x + 2, y + 7, lvl === 4 ? hex(0x6aff8a) : hex(0xff9a2a));
        });
      });
      // Armour on stands: a light vest, plate, and a heavy suit whose visor glows.
      const armC = mix(p.metal, hex(0x5a6a5a), 0.5);
      let visor: { x: number; y: number; w: number } | null = null;
      for (const [i, fr] of [[0, 0.63], [1, 0.77], [2, 0.92]] as [number, number][]) {
        const v = armourStand(s, X(fr), g.fy + 3, K, i, armC, p.accent);
        if (v) visor = v;
        rect(s, X(fr) - 3, g.fy - 1, 7, 4, WHITE); rect(s, X(fr) - 2, g.fy, 4, 1, red); // the price tag
      }
      if (visor) { const vz = visor; st.anim(0, (o, t) => rect(o, vz.x, vz.y, vz.w, 1, mix(hex(0x6a1a10), red, (Math.sin(t * 1.7) + 1) / 2))); }
      // The gunsmith behind a glass case of pistols, a carbine stripped on the mat, a terminal.
      const cy = g.fy + 8, cx = X(0.27), cw2 = Math.max(64, Math.round((farEnd - far) * 0.34));
      keeper(st, cx, cy + 2, 'merc', K, g.exitSide, 'polish');
      counter(f, cx - (cw2 >> 1), cy, cw2, 16, shade(p.metal, 0.9), shade(p.metal, 0.5));
      rect(f, cx - (cw2 >> 1) + 3, cy + 4, cw2 - 6, 9, hex(0x182026)); rect(f, cx - (cw2 >> 1) + 3, cy + 4, cw2 - 6, 1, hex(0x5a7080));
      for (let x = cx - (cw2 >> 1) + 6; x + 9 < cx + (cw2 >> 1) - 3; x += 12) gun(f, x, cy + 7, 0, hash2(x, 1, 2) < 0.5 ? steel : hex(0xc8a050));
      line(f, cx - (cw2 >> 1) + 5, cy + 12, cx - (cw2 >> 1) + 12, cy + 5, hex(0x8aa8b8));
      rect(f, cx - (cw2 >> 1) + 4, cy - 2, 22, 2, hex(0x3a5a3a));
      gun(f, cx - (cw2 >> 1) + 6, cy - 5, 1, steel);
      screen(st, { x: cx + (cw2 >> 1) - 17, y: cy - 12, w: 13, h: 9 }, 'scan', red);
      rect(s, cx + (cw2 >> 1) - 12, cy - 3, 2, 3, INK);
      // Ammunition crates by the door, and a customer studying the wall.
      crates(f, X(0.04), B - 2, 3, hex(0x4a5a32), rnd);
      person(s, X(0.5) - 2, g.fy + 16, (st.race + 4) % 9, 3, type === 7 ? 'merc' : 'spacer', K, -1);
      // A holo target over a floor projector: a figure outline, rings, and a hit now and then.
      {
        const hx = X(0.86), hy = Math.round(g.fy + (B - g.fy) * 0.62), hc = hex(0xff8a6a);
        ell(f, hx, hy, 9, 3, INK); ell(f, hx, hy, 8, 2, shade(p.metal, 0.8)); rect(f, hx - 2, hy - 1, 5, 1, hc);
        keepers.push({ x: hx - 12, y: hy - 30, w: 24, h: 34 });
        st.anim(2, (o, t) => {
          if (((t * 9) | 0) % 13 === 0) return; // it flickers
          const top = hy - 26;
          arc(o, hx, top + 3, 3, 3, hc); line(o, hx - 5, top + 8, hx + 5, top + 8, hc);
          line(o, hx - 5, top + 8, hx - 4, top + 20, hc); line(o, hx + 5, top + 8, hx + 4, top + 20, hc); line(o, hx - 4, top + 20, hx + 4, top + 20, hc);
          arc(o, hx, top + 13, 3, 3, mix(hc, WHITE, 0.4));
          for (let y = top; y < hy - 3; y += 3) put(o, hx + ((y * 7) % 9) - 4, y, shade(hc, 0.6));
          const hit = (t * 0.7) % 1;
          if (hit < 0.12) { const sx = hx + Math.round(hash2((t * 0.7) | 0, 1, 4) * 6 - 3), sy = top + 10 + Math.round(hash2((t * 0.7) | 0, 2, 4) * 6); put(o, sx, sy, WHITE); put(o, sx - 1, sy, hc); put(o, sx + 1, sy, hc); put(o, sx, sy - 1, hc); put(o, sx, sy + 1, hc); }
        });
      }
      passerby(st, B - 2, K);
      use = { x: cx - (cw2 >> 1), y: cy + 2 - 13 * K, w: cw2, h: 13 * K + 14 };
      useLabel = 'GUNSMITH';
      break;
    }
    case 'arcade': {
      // A dark room of neon cabinets, the robot duo off duty at a table, and STARHAND DELUXE: the sit-down cabinet is the 'use'.
      const pink = NEON[0], gold = hex(0xf2d36b);
      // The room goes dark (the cabinets are the light): the race's walls and floor, dimmed and tinted, except round the way out.
      {
        const ex0 = exit.x - 3, ex1 = exit.x + exit.w + 3, ey0 = exit.y - 3;
        for (let y = g.ceilY; y < B + 6; y++) for (let x = g.sw; x < W - g.sw; x++) {
          if (x >= ex0 && x < ex1 && y >= ey0 && y < exit.y + exit.h + 1) continue;
          const i = y * W + x;
          s.color[i] = y < g.fy ? mix(s.color[i], hex(0x110d20), 0.82) : mix(s.color[i], hex(0x0c0d26), 0.85);
        }
      }
      for (let y = g.fy + 1; y < B + 6; y++) for (let x = g.sw; x < W - g.sw; x++) { const h = hash2(x >> 1, y >> 1, 7); if (h < 0.02) put(s, x, y, shade(NEON[Math.floor(h * 1000) % NEON.length], 0.55)); }
      for (let x = g.sw; x < W - g.sw; x++) { put(s, x, g.ceilY + 4, (x >> 3) % 2 ? pink : shade(pink, 0.8)); if ((x & 3) !== 0) put(s, x, g.ceilY + 7, shade(NEON[1], 0.7)); }
      glow(s, W / 2, g.ceilY + 5, W * 0.4, 8, pink, 0.3);
      const fl0 = g.fy + 3, cabs: { x: number; k: number }[] = [];
      for (const [i, fr] of [0.0, 0.11, 0.22, 0.45, 0.56].entries()) {
        const x = X(fr);
        if (x + 26 > farEnd - 4) continue;
        cabs.push({ x, k: i });
        cabinetArt(s, x, fl0, i);
        glow(s, x + 13, fl0 + 4, 22, 6, NEON[i % NEON.length], 0.35);
        keepers.push({ x, y: fl0 - 56, w: 26, h: 56 });
      }
      st.anim(0, (o, t) => { for (const c of cabs) { glow(o, c.x + 13, fl0 - 36, 16, 12, NEON[c.k % NEON.length], 0.15); attractArt(o, c.x + 3, fl0 - 44, c.k, t + c.k * 1.7); } });
      // STARHAND DELUXE, wide and deep blue, a gold star on its flank and a marquee over the screen.
      const sw2 = Math.max(46, Math.round((farEnd - far) * 0.2)), sx = X(0.76) - (sw2 >> 1), sh = 62, stop = fl0 - sh;
      rect(s, sx - 1, stop - 1, sw2 + 2, sh + 1, INK); rect(s, sx, stop, sw2, sh, hex(0x1c2a6a));
      rect(s, sx, stop, 3, sh, hex(0x121c4a)); rect(s, sx + sw2 - 3, stop, 3, sh, hex(0x3a52b0));
      const mt = SIM_NAME, mw = textWidth(mt) + 6;
      rect(s, sx + ((sw2 - mw) >> 1) - 1, stop + 2, mw + 2, 11, INK); rect(s, sx + ((sw2 - mw) >> 1), stop + 3, mw, 9, hex(0x120a24));
      txt(s, mt, sx + ((sw2 - mw) >> 1) + 3, stop + 5, gold);
      st.blink(sx + ((sw2 - mw) >> 1), stop + 3, pink, 1.4, 0, 0.7, mw, 1);
      const scr: Rect = { x: sx + 5, y: stop + 17, w: sw2 - 10, h: 22 };
      rect(s, scr.x - 1, scr.y - 1, scr.w + 2, scr.h + 2, INK); rect(s, scr.x, scr.y, scr.w, scr.h, CAB.glass);
      st.anim(0, (o, t) => {
        glow(o, scr.x + scr.w / 2, scr.y + scr.h / 2, scr.w, scr.h, NEON[1], 0.3);
        rect(o, scr.x, scr.y, scr.w, scr.h, CAB.glass);
        for (let i = 0; i < 14; i++) put(o, scr.x + ((i * 11 + Math.floor(t * 20) * (1 + (i % 3))) % scr.w), scr.y + ((i * 7) % scr.h), hex(0x8a92b0));
        const ax = scr.x + (scr.w >> 1) + Math.round(Math.sin(t * 1.3) * (scr.w * 0.3)), ay = scr.y + scr.h - 5 + Math.round(Math.cos(t * 1.9) * 2);
        rect(o, ax - 1, ay, 3, 1, NEON[1]); put(o, ax, ay - 1, hex(0xeef2f6));
        if (((t * 3) | 0) % 2) rect(o, scr.x + ((scr.w - textWidth('PLAY')) >> 1), scr.y + 4, textWidth('PLAY'), 1, gold);
        for (let y = scr.y + 1; y < scr.y + scr.h; y += 2) for (let x = scr.x; x < scr.x + scr.w; x++) o.color[y * o.width + x] = shade(o.color[y * o.width + x], 0.75);
      });
      // The yoke deck and the star.
      rect(s, sx - 3, stop + 41, sw2 + 6, 5, hex(0x3a52b0)); rect(s, sx - 3, stop + 46, sw2 + 6, 1, INK);
      for (const bx of [-1, 1]) { rect(s, sx + (sw2 >> 1) + bx * 8 - 1, stop + 36, 2, 5, CAB.metal); disc(s, sx + (sw2 >> 1) + bx * 8, stop + 35, 2, hex(0xd04040)); }
      const star: number[] = [];
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 2.5 : 6; star.push(sx + (sw2 >> 1) + Math.cos(a) * r, stop + 54 + Math.sin(a) * r); }
      poly(s, star, gold);
      glow(s, sx + (sw2 >> 1), fl0 + 3, sw2, 7, NEON[1], 0.4);
      // Its bucket seat, in front.
      ell(f, sx + (sw2 >> 1), fl0 + 12, 9, 3, INK); rect(f, sx + (sw2 >> 1) - 8, fl0 + 7, 16, 5, hex(0x2a2a34)); rect(f, sx + (sw2 >> 1) - 8, fl0 + 7, 16, 1, hex(0x44444f));
      // The robot duo at a table cabinet between the rows, nodding on the beat.
      const tx = X(0.35) + 6, tb = Math.round(g.fy + (B - g.fy) * 0.5), RK = Math.max(2, K * 0.8);
      glow(s, tx, tb - 20, 36, 20, mix(pink, NEON[1], 0.5), 0.45);
      const ph = (st.ctx.seed % 97) / 97;
      st.anim(1, (o, t) => {
        const beat = t * (116 / 60) + ph;
        robotDJ(o, tx - 12, tb, RK, true, beat); robotDJ(o, tx + 12, tb, RK, false, beat + 0.5);
        const tw = 54, tt2 = tb - Math.round(4.4 * RK);
        rect(o, tx - (tw >> 1) - 1, tt2 - 1, tw + 2, tb - tt2 + 2, INK); rect(o, tx - (tw >> 1), tt2, tw, tb - tt2, CAB.cab);
        rect(o, tx - (tw >> 1), tt2, tw, 2, mix(NEON[1], hex(0xeef2f6), (Math.floor(t * 10) % 3) * 0.2));
        for (let i = 0; i < 8; i++) put(o, tx - 21 + i * 6, tt2 + 5, NEON[(i + Math.floor(beat)) % NEON.length]);
      }, tb);
      keepers.push({ x: tx - 27, y: tb - Math.round(13 * RK), w: 54, h: Math.round(13 * RK) + 2 });
      // A regular at a cabinet, back to us.
      if (cabs.length > 1) person(s, cabs[1].x + 13, fl0 + 9, 2, 1, 'spacer', K, 1, 'back', 'tap');
      person(s, X(0.62) - 8, B - 4, (st.race + 2) % 9, 2, 'civilian', K, -1, 'back', 'tap');
      passerby(st, B - 2, K);
      use = { x: sx - 3, y: stop - 2, w: sw2 + 6, h: sh + 18 };
      useLabel = 'STARHAND DELUXE';
      break;
    }
    default: { // shipyard sales office over the slips
      const ww = Math.round((farEnd - far) * 0.7), wx = X(0.15), wy = g.ceilY + 8, wh = g.fy - 14 - wy;
      const hullC = mix(st.p.metal, hex(0x8a92a0), 0.5);
      k.window(s, st.glass, { x: wx, y: wy, w: ww, h: wh }, (o, r) => {
        dgrad(o, r.x, r.y, r.w, r.h, hex(0x07080e), hex(0x1a2030), 3);
        for (let y = r.y + 4; y < r.y + r.h; y += 9) for (let x = r.x; x < r.x + r.w; x += 7) put(o, x + ((y >> 2) & 3), y, shade(p.light, 0.4));
        const cy = r.y + Math.round(r.h * 0.62), L = Math.round(r.w * 0.8), x0 = r.x + Math.round(r.w * 0.1);
        for (let i = 0; i < L; i++) { const t = i / L, hh = Math.round(r.h * 0.18 * (t > 0.75 ? 1 - (t - 0.75) * 3 : 1)), plated = t < 0.5; for (let j = -hh; j <= hh; j++) put(o, x0 + i, cy + j, plated ? (j < 0 ? shade(hullC, 1.2) : shade(hullC, 0.7)) : (i % 6 < 2 ? hullC : hex(0x101018))); put(o, x0 + i, cy - hh - 1, INK); }
        for (let x = x0; x < x0 + L; x += 20) rect(o, x, r.y, 1, cy - r.y - Math.round(r.h * 0.2), shade(p.metal, 0.5));
        rect(o, r.x, r.y + 3, r.w, 2, HAZ);
      }, null, 3);
      sparks(st, wx + Math.round(ww * 0.65), wy + Math.round(wh * 0.55), 14, hex(0xffd070), 0);
      sparks(st, wx + Math.round(ww * 0.4), wy + Math.round(wh * 0.45), 10, hex(0xffd070), 0);
      st.anim(0, (o, t) => { const x = Math.round(wx + 10 + ((t * 5) % (ww - 20))); rect(o, x - 4, wy + 6, 9, 3, HAZ); rect(o, x, wy + 9, 1, 12, INK); rect(o, x - 6, wy + 21, 13, 3, shade(hullC, 0.9)); });
      k.sign(s, wx + ww / 2, wy - 11 < g.ceilY + 2 ? wy + 4 : wy - 11, 'SHIPYARD', hex(0x6ff3ff), 'shipyard');
      // hull models on pedestals, one a flickering hologram
      for (const [i, mx] of [[0, X(0.08)], [1, X(0.92)]] as [number, number][]) {
        const my = Math.round(g.fy + (B - g.fy) * 0.5);
        rect(f, mx - 7, my, 15, B - my, INK); rect(f, mx - 6, my, 13, B - my, shade(p.trim, 0.8)); rect(f, mx - 6, my, 13, 1, shade(p.trim, 1.3));
        if (i === 0) { for (let j = 0; j < 22; j++) { const hh = Math.round(4 * (j > 16 ? 1 - (j - 16) / 6 : 1)); rect(f, mx - 11 + j, my - 8 - hh, 1, hh * 2, j < 2 ? hex(0x5a8ad8) : shade(hullC, 1 + (j % 4 === 0 ? 0.2 : 0))); } }
        else st.anim(2, (o, t) => { if (((t * 7) | 0) % 9 === 0) return; const hl = hex(0x6ff3ff), yy = my - 12; line(o, mx - 12, yy, mx + 8, yy - 4, hl); line(o, mx - 12, yy, mx + 8, yy + 4, hl); line(o, mx + 8, yy - 4, mx + 12, yy, hl); line(o, mx + 8, yy + 4, mx + 12, yy, hl); for (let k2 = 0; k2 < 4; k2++) put(o, mx - 3 + k2 * 3, my - 2, mix(hl, WHITE, 0.5)); });
      }
      // the yard master's desk
      const dx = X(0.55), dy = Math.round(g.fy + (B - g.fy) * 0.4);
      keeper(st, dx, dy, 'yardmaster', K, g.exitSide, 'point');
      counter(f, dx - 30, dy, 60, 14, hex(0x6a4a30), hex(0x3a2418));
      rect(f, dx - 24, dy - 3, 16, 3, hex(0x2a5a9a)); rect(f, dx - 23, dy - 3, 14, 1, hex(0x8fe8ff));
      person(f, X(0.3), B - 3, (st.race + 3) % 9, 2, 'civilian', K, 1);
      use = { x: dx - 31, y: dy - 13 * K, w: 62, h: 13 * K + 14 };
      useLabel = 'YARD MASTER';
      break;
    }
  }
  const useR = band(st, use), exitR = band(st, exit);
  // Razz, come to see the keeper: on the floor near them, at the room's scale, clear of the
  // hotspots, the keeper and the signs.
  const fl = razzFloor ?? { y0: g.fy + 6, y1: B - 1, x0: g.sw + 4, x1: W - g.sw - 4, h: 13 * K };
  const ux = useR.x + useR.w / 2;
  const wy = Math.min(B - 1, useR.y + useR.h + fl.h * 0.3), off = useR.w / 2 + fl.h * 0.3;
  standRazz(st, [fl], razzWant ?? [{ x: ux - off, y: wy }, { x: ux + off, y: wy }], ux, [useR, exitR, ...keepers, ...(st.ship && !st.shipView?.clip ? [st.ship] : [])], 2);
  return { use: useR, exit: exitR, useLabel };
}

