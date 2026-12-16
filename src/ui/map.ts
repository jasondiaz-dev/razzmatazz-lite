/**
 * The sector map (M): a chart of the whole sector that is also the nav computer. The
 * nebulae, planets, asteroid fields and belt come from a cached image; over it go the
 * grid (A-D across, 1-4 down), every station, the gate, wrecks, ships, the pilot's arrow,
 * the objective and tracked job with lines to them, and the selected warp destination.
 * Beside it (under it on a narrow screen) the destination list, the drive's state, the
 * selected destination in full with its WARP button, and a legend. Everything on the chart
 * is a click target and shows a tooltip when hovered. Space stands still while it is open.
 */
import type { FrameBuffer } from '../render/framebuffer';
import type { Input } from '../core/input';
import type { Ship, Station, WarpTarget, World } from '../game/world';
import { ROLE_MERCHANT, ROLE_PATROL, ROLE_PIRATE, storyMark } from '../game/world';
import { SECTOR, type PlanetKind } from '../world/sector';
import { surfaceDefOf, surfaceIndexOf } from '../world/surface';
import { PLANET_MAP_COLOR, buildSectorImage } from '../render/sectorImage';
import { buildSurfaceImage } from '../render/terrain';
import { STATION_TYPE_NAMES } from '../game/economy';
import { RACES } from '../game/races';
import { compass, jobPos } from '../game/quests';
import { sfx } from '../audio/sound';
import { hex, mix, PAL } from '../render/color';
import { fillRect, textWidth } from './font';
import { keys } from './prompts';
import { border, button, region, text, wrap, type Pointer } from './menus';

const INK = hex(PAL.ink), GOLD = hex(PAL.gold), WHITE = hex(PAL.white), CYAN = hex(PAL.cyan), ALERT = hex(PAL.alert);
const DIM = hex(0x6b7288), BODY = hex(0xb8c0d8), SEL = hex(0x2a3150), HOVER = hex(0x222842), GREEN = hex(0x8fe08a), ORANGE = hex(0xff9a4a);
const GATE = hex(0xc890ff), WRECK = hex(0x8a7ac8), PIRATE = hex(0xff4a4a), PATROL = hex(0x5aa0ff), TRADER = hex(0xc8ccd8), PANEL_BG = hex(0x0f111c);
/** The chart is a 4 x 4 grid of cells. */
const CELLS = 4;
/** The side of the space charted (a sector's, or a planet surface's smaller square): set from the world as the map is used. */
let SPAN = SECTOR;

const KIND_NAMES: Record<PlanetKind, string> = {
  gas: 'GAS GIANT', ocean: 'OCEAN WORLD', lava: 'LAVA WORLD', ice: 'ICE WORLD', rock: 'ROCKY WORLD', desert: 'DESERT WORLD',
  toxic: 'TOXIC WORLD', crystal: 'CRYSTAL WORLD', industrial: 'INDUSTRIAL WORLD', inhabited: 'INHABITED WORLD', blackhole: 'BLACK HOLE',
};

type Icon = readonly string[];
/** Station icons by type: trading post, military outpost, research station, shipyard, refinery, sensor array, mining platform, pirate den. */
const STATION_ICONS: Icon[] = [
  ['XXXXX', 'X...X', 'X.X.X', 'X...X', 'XXXXX'],
  ['XXXXX', 'XXXXX', 'XXXXX', '.XXX.', '..X..'],
  ['..X..', '.X.X.', '.X.X.', 'X...X', 'XXXXX'],
  ['XXXXX', '..X..', '..X..', '.XXX.', 'XXXXX'],
  ['X.X..', 'X.X..', 'XXXXX', 'XXXXX', 'XXXXX'],
  ['X...X', '.X.X.', '..X..', '..X..', '.XXX.'],
  ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..'],
  ['X...X', '.X.X.', '..X..', '.X.X.', 'X...X'],
];
const GATE_ICON: Icon = ['..XXX..', '.X...X.', 'X.....X', 'X..X..X', 'X.....X', '.X...X.', '..XXX..'];
const WRECK_ICON: Icon = ['XX...', 'XXX..', '..X.X', '...XX', '....X'];
const PAD_ICON: Icon = ['X...X', 'X...X', 'XXXXX', 'X...X', 'X...X'];
/** A titan (titans.ts): a crown, for a faction's flagship. */
const TITAN_ICON: Icon = ['X.X.X', 'XXXXX', 'XXXXX', '.XXX.', 'XXXXX'];
const DISC_ICON: Icon = ['.XXX.', 'XXXXX', 'XXXXX', 'XXXXX', '.XXX.'];
const DIAMOND_ICON: Icon = ['..X..', '.X.X.', 'X...X', '.X.X.', '..X..'];
const CROSS_ICON: Icon = ['..X..', '..X..', 'XX.XX', '..X..', '..X..'];
const ARROW_ICON: Icon = ['..X..', '.XXX.', 'XXXXX', '..X..', '..X..'];
const BLIP_ICON: Icon = ['XX', 'XX'];

interface Rect { x: number; y: number; w: number; h: number }

interface Layout {
  px: number; py: number; pw: number; ph: number;
  /** The chart's top-left pixel and its side. */
  cx: number; cy: number; s: number;
  head: Rect; list: Rect; detail: Rect; legend: Rect;
  wide: boolean;
}

/** Something on the chart you can hover and click. */
interface Mark {
  key: string;
  kind: 'planet' | 'wreck' | 'station' | 'gate' | 'job' | 'objective' | 'titan';
  x: number; y: number;
  /** Half the side of its click box. */
  hw: number;
  icon: Icon | null;
  color: number;
  name: string;
  /** A second label line (PORT) and its colour. */
  sub: string;
  subColor: number;
  /** Index into the label obstacles of the thing's own footprint (so its label may sit on it), or -1. */
  own: number;
}

const LEGEND: { icon: Icon; color: number; word: string; outline: boolean }[] = [
  { icon: STATION_ICONS[0], color: TRADER, word: 'TRADING POST', outline: true },
  { icon: STATION_ICONS[1], color: TRADER, word: 'MILITARY', outline: true },
  { icon: STATION_ICONS[2], color: TRADER, word: 'RESEARCH', outline: true },
  { icon: STATION_ICONS[3], color: TRADER, word: 'SHIPYARD', outline: true },
  { icon: STATION_ICONS[4], color: TRADER, word: 'REFINERY', outline: true },
  { icon: STATION_ICONS[5], color: TRADER, word: 'SENSORS', outline: true },
  { icon: STATION_ICONS[6], color: TRADER, word: 'MINING', outline: true },
  { icon: STATION_ICONS[7], color: PIRATE, word: 'PIRATE DEN', outline: true },
  { icon: PAD_ICON, color: GOLD, word: 'PORT', outline: true },
  { icon: GATE_ICON, color: GATE, word: 'GATE', outline: true },
  { icon: WRECK_ICON, color: WRECK, word: 'WRECK', outline: true },
  { icon: TITAN_ICON, color: PIRATE, word: 'TITAN', outline: true },
  { icon: ARROW_ICON, color: WHITE, word: 'YOU', outline: true },
  { icon: DIAMOND_ICON, color: GOLD, word: 'OBJECTIVE', outline: false },
  { icon: DIAMOND_ICON, color: CYAN, word: 'JOB', outline: false },
  { icon: BLIP_ICON, color: TRADER, word: 'TRADER', outline: false },
  { icon: BLIP_ICON, color: PATROL, word: 'PATROL', outline: false },
  { icon: BLIP_ICON, color: PIRATE, word: 'PIRATE', outline: false },
];

// --------------------------------------------------------------------------------------------
// Pixel helpers
// --------------------------------------------------------------------------------------------

let clipX0 = 0, clipY0 = 0, clipX1 = 0, clipY1 = 0;

/** Limit pixel drawing to a rectangle (the chart, or the whole screen for the panel). */
function setClip(x: number, y: number, w: number, h: number): void {
  clipX0 = x; clipY0 = y; clipX1 = x + w; clipY1 = y + h;
}

/** One pixel, inside the clip. */
function put(fb: FrameBuffer, x: number, y: number, c: number): void {
  if (x < clipX0 || y < clipY0 || x >= clipX1 || y >= clipY1) return;
  fb.color[y * fb.width + x] = c;
}

/** A small icon centred on (cx, cy), with an ink outline so it reads over nebulae. */
function glyph(fb: FrameBuffer, rows: Icon, cx: number, cy: number, color: number, outline = true): void {
  const h = rows.length, w = rows[0].length, x0 = Math.round(cx) - (w >> 1), y0 = Math.round(cy) - (h >> 1);
  if (outline)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        if (rows[j][i] === 'X') {
          put(fb, x0 + i - 1, y0 + j, INK); put(fb, x0 + i + 1, y0 + j, INK);
          put(fb, x0 + i, y0 + j - 1, INK); put(fb, x0 + i, y0 + j + 1, INK);
        }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (rows[j][i] === 'X') put(fb, x0 + i, y0 + j, color);
}

/** A line of dashes (`on` pixels drawn, `off` skipped; `phase` slides the pattern). */
function dashLine(fb: FrameBuffer, ax: number, ay: number, bx: number, by: number, on: number, off: number, phase: number, color: number): void {
  let x = Math.round(ax), y = Math.round(ay);
  const x1 = Math.round(bx), y1 = Math.round(by);
  if (!Number.isFinite(x + y + x1 + y1)) return;
  const dx = Math.abs(x1 - x), dy = -Math.abs(y1 - y), sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1;
  const period = on + off;
  let err = dx + dy, k = phase;
  for (;;) {
    if ((((k % period) + period) % period) < on) put(fb, x, y, color);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
    k++;
  }
}

/** Four corner brackets around a point. */
function brackets(fb: FrameBuffer, x: number, y: number, half: number, len: number, color: number): void {
  for (let a = 0; a < 4; a++) {
    const sx = a & 1 ? 1 : -1, sy = a & 2 ? 1 : -1, cx = Math.round(x) + sx * half, cy = Math.round(y) + sy * half;
    for (let i = 0; i < len; i++) {
      put(fb, cx - sx * i, cy, color);
      put(fb, cx, cy - sy * i, color);
    }
  }
}

/** A hollow diamond of the given radius (|dx| + |dy| = r), with an ink halo. */
function diamond(fb: FrameBuffer, x: number, y: number, r: number, color: number): void {
  const cx = Math.round(x), cy = Math.round(y);
  for (const [rr, c] of [[r + 1, INK], [r - 1, INK], [r, color]] as const)
    for (let i = 0; i < rr; i++) {
      const j = rr - i;
      put(fb, cx + i, cy + j, c); put(fb, cx - j, cy + i, c); put(fb, cx - i, cy - j, c); put(fb, cx + j, cy - i, c);
    }
}

/** A fixed pseudo-random 0..99 for a pixel (the asteroid stipple does not shimmer). */
function noise(x: number, y: number): number {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) % 100;
}

/** Blend dots over an annulus of the chart image. */
function stipple(img: Uint32Array, s: number, cx: number, cy: number, r0: number, r1: number, color: number, pct: number, amount: number): void {
  const x0 = Math.max(0, Math.floor(cx - r1)), x1 = Math.min(s - 1, Math.ceil(cx + r1));
  const y0 = Math.max(0, Math.floor(cy - r1)), y1 = Math.min(s - 1, Math.ceil(cy + r1));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const d2 = (x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy);
      if (d2 < r0 * r0 || d2 > r1 * r1 || noise(x, y) >= pct) continue;
      img[y * s + x] = mix(img[y * s + x], color, amount);
    }
}

/** A dotted circle on the chart image. */
function dotRing(img: Uint32Array, s: number, cx: number, cy: number, r: number, color: number, spacing: number): void {
  const n = Math.max(8, Math.round((Math.PI * 2 * r) / spacing));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, x = Math.round(cx + Math.cos(a) * r), y = Math.round(cy + Math.sin(a) * r);
    if (x >= 0 && y >= 0 && x < s && y < s) img[y * s + x] = mix(img[y * s + x], color, 0.7);
  }
}

// --------------------------------------------------------------------------------------------
// Small helpers
// --------------------------------------------------------------------------------------------

/** "2.4K" for a distance or coordinate in world units. */
function kilo(v: number): string {
  return `${(v / 1000).toFixed(1)}K`;
}

/** The grid cell a world position lies in: A-D from the west, 1-4 from the north. */
function gridRef(x: number, y: number): string {
  const CELL = SPAN / CELLS;
  const c = Math.max(0, Math.min(CELLS - 1, Math.floor(x / CELL))), r = Math.max(0, Math.min(CELLS - 1, Math.floor((SPAN - y) / CELL)));
  return `${'ABCD'[c]}${r + 1}`;
}

/** Text cut to a pixel width, ending in ".." when shortened. */
function fit(t: string, width: number): string {
  const max = Math.floor((width + 1) / 4);
  return t.length <= max ? t : `${t.slice(0, Math.max(1, max - 2))}..`;
}

/** A titan's mark: her people's colour, or pirate red. */
function titanColor(s: Ship): number {
  return s.role >= ROLE_PIRATE ? PIRATE : hex(RACES[s.race].color);
}

function stationColor(st: Station): number {
  return st.lawful ? hex(RACES[st.def.race].color) : PIRATE;
}

/** What a destination is, for the list icon, the detail panel and the tooltip. */
function describe(world: World, t: WarpTarget): { icon: Icon; color: number; what: string } {
  if (t.label === 'OPEN SPACE') return { icon: CROSS_ICON, color: WHITE, what: 'DEEP SPACE' };
  if (t.kind === 'objective') return t.label.startsWith('JOB') ? { icon: DIAMOND_ICON, color: CYAN, what: 'TRACKED JOB' } : { icon: DIAMOND_ICON, color: GOLD, what: 'STORY OBJECTIVE' };
  if (t.kind === 'gate') return { icon: GATE_ICON, color: GATE, what: 'JUMP GATE' };
  const at = (x: number, y: number) => Math.abs(x - t.x) < 1 && Math.abs(y - t.y) < 1;
  for (const st of world.stations)
    if (!st.hidden && at(st.x, st.y)) return { icon: STATION_ICONS[st.def.type], color: stationColor(st), what: `${RACES[st.def.race].name} ${STATION_TYPE_NAMES[st.def.type]}` };
  for (const pl of world.sector.planets)
    if (at(pl.x, pl.y)) {
      // A planet with a surface is flown over (its port is one of its cities); one with only a port is landed on from orbit.
      const sd = surfaceDefOf(surfaceIndexOf(world.sectorIndex, pl.name)), kind = KIND_NAMES[pl.kind];
      const what = sd ? (sd.cities.length ? `${kind} - ${sd.cities.length} CITIES` : `${kind} - SURFACE`) : pl.port ? `${kind} - ${RACES[pl.port.race].name} PORT` : kind;
      return { icon: DISC_ICON, color: BODY, what };
    }
  for (const w of world.wrecks) if (at(w.x, w.y)) return { icon: WRECK_ICON, color: WRECK, what: w.massive ? 'MASSIVE DERELICT' : 'DERELICT WRECK' };
  const ti = world.titanHere();
  if (ti && t.label === ti.label) return { icon: TITAN_ICON, color: titanColor(ti), what: ti.role >= ROLE_PIRATE ? 'TITAN - HOSTILE FLAGSHIP' : `TITAN - ${RACES[ti.race].name} FLAGSHIP` };
  return { icon: DISC_ICON, color: BODY, what: 'DESTINATION' };
}

/** Lay the legend out in rows within `r`; returns its height and, given a framebuffer, draws it. */
function legend(fb: FrameBuffer | null, r: Rect): number {
  let x = 0, y = 0;
  for (const it of LEGEND) {
    const w = 8 + textWidth(it.word) + 6;
    if (x > 0 && x + w - 6 > r.w) { x = 0; y += 8; }
    if (fb && y + 7 <= r.h) {
      glyph(fb, it.icon, r.x + x + 3, r.y + y + 3, it.color, it.outline);
      text(fb, it.word, r.x + x + 8, r.y + y + 1, DIM);
    }
    x += w;
  }
  return y + 8;
}

/** A faint grid on a chart, for a sense of distance (each square is a quarter of the side). */
function gridLines(img: Uint32Array, s: number): void {
  const line = hex(0xb8c8e8);
  for (let c = 1; c < CELLS; c++) {
    const p = Math.round((c * s) / CELLS);
    for (let i = 0; i < s; i += 3) {
      img[i * s + p] = mix(img[i * s + p], line, 0.1);
      img[p * s + i + 1] = mix(img[p * s + i + 1], line, 0.1);
    }
  }
}

export class SectorMap {
  /** The chart (nebulae, planets, fields, belt, grid) for one sector at one size. */
  private img: Uint32Array | null = null;
  private imgSector: unknown = null;
  private imgSize = 0;
  private ptr: Pointer = { x: -100, y: -100, click: false };
  /** A destination picked on the chart that is not in the list (open space, a pirate den); used while `world.local.warp.sel` is -1. */
  private custom: WarpTarget | null = null;
  private scroll = 0;
  private marks: Mark[] = [];
  /** Rectangles labels must keep clear of (x, y, w, h each). */
  private ob = new Int16Array(4 * 160);
  private nob = 0;
  private cx = 0;
  private cy = 0;
  private s = 1;
  private listRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** The symbol key is showing over the side panel (K or the KEY button). */
  private showKey = false;

  /** Keys and clicks while the map is open. `clicked` is the id of the click region under this frame's click, or null. */
  handle(input: Input, world: World, ptr: Pointer, clicked: string | null): void {
    this.ptr = ptr;
    SPAN = world.span;
    if (input.pressed('KeyM') || input.pressed('Escape') || input.pressed('Backspace') || clicked === 'map:close') {
      sfx('uiBack');
      world.local.warp.menu = false;
      return;
    }
    // The key to the symbols is on call (K), not always taking room.
    if (input.pressed('KeyK') || clicked === 'map:key') { this.showKey = !this.showKey; sfx('uiMove'); }
    const list = world.warpTargets(world.local);
    const n = list.length;
    const selWas = world.local.warp.sel;
    const move = (d: number) => {
      const sel = world.local.warp.sel;
      world.local.warp.sel = sel < 0 ? (d > 0 ? 0 : n - 1) : (sel + d + n) % n;
    };
    if (input.pressed('KeyW') || input.pressed('ArrowUp')) move(-1);
    if (input.pressed('KeyS') || input.pressed('ArrowDown')) move(1);
    const lr = this.listRect;
    if (input.wheel !== 0 && ptr.x >= lr.x && ptr.x < lr.x + lr.w && ptr.y >= lr.y && ptr.y < lr.y + lr.h) move(input.wheel > 0 ? 1 : -1);
    let go = input.pressed('Enter') || input.pressed('NumpadEnter');
    if (clicked) {
      if (clicked.startsWith('map:row:')) world.local.warp.sel = Math.max(0, Math.min(n - 1, +clicked.slice(8)));
      else if (clicked === 'map:warp') go = true;
      else if (clicked === 'map:chart') {
        const k = SPAN / this.s;
        const x = Math.max(0, Math.min(SPAN, (ptr.x - this.cx) * k)), y = Math.max(0, Math.min(SPAN, (this.cy + this.s - ptr.y) * k));
        this.pick(world, list, { label: 'OPEN SPACE', x, y, stop: 0, kind: 'planet' });
      } else if (clicked.startsWith('map:obj:')) {
        const t = this.targetOf(world, clicked.slice(8));
        if (t) this.pick(world, list, t);
      }
    }
    if (world.local.warp.sel !== selWas) sfx('uiMove');
    if (go) {
      const t = this.current(world, list);
      if (t && !world.warpBlock(world.local, t)) { sfx('uiSelect'); world.startWarp(world.local, t); }
      else sfx('uiError');
    }
  }

  /** Make `t` the selected destination: its row in the list if it has one, else a custom pick. */
  private pick(world: World, list: WarpTarget[], t: WarpTarget): void {
    const i = list.findIndex((q) => q.kind === t.kind && Math.abs(q.x - t.x) < 1 && Math.abs(q.y - t.y) < 1 && (t.kind !== 'objective' || q.label.slice(0, 3) === t.label.slice(0, 3)));
    if (i >= 0) world.local.warp.sel = i;
    else {
      this.custom = t;
      world.local.warp.sel = -1;
    }
  }

  /** The selected destination. */
  private current(world: World, list: WarpTarget[]): WarpTarget | null {
    if (world.local.warp.sel < 0 && this.custom) return this.custom;
    if (!list.length) return null;
    return list[Math.max(0, Math.min(list.length - 1, world.local.warp.sel))];
  }

  /** The warp target for a click id's tail ("station:2", "planet:1", "gate", "wreck:0", "objective", "job"). */
  private targetOf(world: World, key: string): WarpTarget | null {
    const [kind, arg] = key.split(':');
    const i = +arg;
    if (kind === 'gate') return { label: 'JUMP GATE', x: world.gate.x, y: world.gate.y, stop: world.gateStop(world.local), kind: 'gate' };
    if (kind === 'station') {
      const st = world.stations[i];
      return st ? { label: st.def.name, x: st.x, y: st.y, stop: st.dockRange + 140, kind: 'station' } : null;
    }
    if (kind === 'planet') {
      const pl = world.sector.planets[i];
      // (The nav list's own entry: over a planet to go down to, or into a port planet's landing circle.)
      return pl ? world.planetTarget(world.local, pl) : null;
    }
    if (kind === 'wreck') {
      const w = world.wrecks[i];
      return w ? { label: w.label, x: w.x, y: w.y, stop: w.half + 450, kind: 'planet' } : null;
    }
    if (kind === 'titan') {
      // (Warping in, she stops well short: a titan's guns reach a long way.)
      const ti = world.titanHere();
      return ti ? { label: ti.label, x: ti.x, y: ti.y, stop: ti.half + 2600, kind: 'planet' } : null;
    }
    if (kind === 'objective') {
      const o = world.objectivePos();
      const gate = o && o.x === world.gate.x && o.y === world.gate.y;
      return o ? { label: `OBJECTIVE: ${o.label}`, x: o.x, y: o.y, stop: gate ? world.gateStop(world.local) : 900, kind: 'objective' } : null;
    }
    if (kind === 'job') {
      const o = world.local.tracked ? jobPos(world, world.local, world.local.tracked) : null;
      return o ? { label: `JOB: ${o.label}`, x: o.x, y: o.y, stop: 650, kind: 'objective' } : null;
    }
    return null;
  }

  /** Where everything goes: the panel, the chart, and the four blocks of the side panel. */
  private layout(W: number, H: number): Layout {
    const wide = W >= 380;
    const ph = H - 6, top = 16;
    if (wide) {
      // The chart as big as the screen allows; a slim side panel (the symbol key is on call, not in it).
      let s = Math.min(ph - top - 5, 380, W - 6 - 165 - 14);
      s = Math.max(40, s - (s % 4));
      const side = Math.min(205, W - 6 - s - 14);
      const pw = s + side + 14, px = Math.floor((W - pw) / 2), py = Math.floor((H - ph) / 2);
      const sx = px + s + 12, sw = px + pw - 4 - sx, sh = ph - top - 4;
      const head = { x: sx, y: py + top, w: sw, h: 17 };
      const detail = { x: sx, y: py + top + sh - 62, w: sw, h: 62 };
      const list = { x: sx, y: head.y + head.h + 3, w: sw, h: detail.y - 4 - (head.y + head.h + 3) };
      return { px, py, pw, ph, cx: px + 5, cy: py + top, s, head, list, detail, legend: { x: sx, y: list.y, w: sw, h: py + top + sh - list.y }, wide };
    }
    const pw = W - 6, px = 3, py = Math.floor((H - ph) / 2);
    let s = Math.min(ph - top - 5 - 92 - 4, pw - 10 - 6 - 100);
    s = Math.max(40, s - (s % 4));
    const cx = px + 5, cy = py + top, rx = cx + s + 8, rw = px + pw - 4 - rx;
    const y0 = cy + s + 6, uh = py + ph - 4 - y0;
    // Beside the chart: where you are, then the destination picked; under it, the list across the
    // whole width. The symbol key is on call (K), over the list.
    return {
      px, py, pw, ph, cx, cy, s, wide,
      head: { x: rx, y: cy, w: rw, h: 26 },
      detail: { x: rx, y: cy + 29, w: rw, h: s - 29 },
      list: { x: px + 5, y: y0, w: pw - 10, h: uh },
      legend: { x: px + 5, y: y0, w: pw - 10, h: uh },
    };
  }

  /** Build (once per sector and size) the chart image with the fields, belt and grid baked in. */
  private bake(world: World, s: number): Uint32Array {
    const sector = world.sector;
    if (this.img && this.imgSector === sector && this.imgSize === s) return this.img;
    const k = s / SPAN, rock = hex(0xb4a68c), voidC = hex(0x070914);
    if (world.surface) {
      // A planet's surface: its ground chart, a little darkened so the marks stand out, and the grid.
      const img = buildSurfaceImage(world.surface, s);
      for (let i = 0; i < img.length; i++) img[i] = mix(voidC, img[i], 0.8);
      gridLines(img, s);
      this.img = img;
      this.imgSector = sector;
      this.imgSize = s;
      return img;
    }
    const img = buildSectorImage(sector, s);
    // Calm ground: the nebulae softened (they still show where sensors jam), the planets redrawn flat.
    for (let i = 0; i < img.length; i++) img[i] = mix(voidC, img[i], 0.55);
    for (const p of sector.planets) {
      const cx = p.x * k, cy = s - p.y * k, r = Math.max(2, p.r * k);
      const c = hex(PLANET_MAP_COLOR[p.kind] ?? 0x8e877e), body = mix(c, voidC, 0.35), lit = mix(c, hex(0xffffff), 0.25);
      for (let y = Math.floor(cy - r); y <= cy + r; y++)
        for (let x = Math.floor(cx - r); x <= cx + r; x++) {
          if (x < 0 || y < 0 || x >= s || y >= s) continue;
          const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
          if (d > r) continue;
          // A rim, a body, and the side toward the light a shade brighter.
          img[y * s + x] = p.kind === 'blackhole' ? (d > r - 1 ? c : hex(0x000000)) : d > r - 1 ? c : dx + dy < -r * 0.5 ? lit : body;
        }
    }
    // Asteroid fields and belts: a faint dotted edge and a light scatter, not a speckled mass.
    for (const f of sector.def.fields) {
      const cx = f.x * k, cy = s - f.y * k, r = f.r * k;
      stipple(img, s, cx, cy, 0, r, rock, 5, 0.35);
      dotRing(img, s, cx, cy, r, mix(rock, voidC, 0.35), 4);
    }
    const belt = sector.def.belt;
    if (belt) {
      const pl = sector.planets[belt.planet];
      const r0 = Math.max(0, (belt.radius - belt.spread) * k), r1 = Math.max(r0 + 2, (belt.radius + belt.spread) * k);
      stipple(img, s, pl.x * k, s - pl.y * k, r0, r1, rock, 12, 0.4);
    }
    gridLines(img, s);
    this.img = img;
    this.imgSector = sector;
    this.imgSize = s;
    return img;
  }

  /** Does a label rectangle collide with an obstacle (other than `own`)? */
  private blocked(x: number, y: number, w: number, h: number, own: number): boolean {
    const ob = this.ob;
    for (let i = 0; i < this.nob; i++) {
      if (i === own) continue;
      const o = i * 4;
      if (x < ob[o] + ob[o + 2] + 1 && x + w + 1 > ob[o] && y < ob[o + 1] + ob[o + 3] + 1 && y + h + 1 > ob[o + 1]) return true;
    }
    return false;
  }

  /** Remember a rectangle labels must avoid; returns its index (or -1 if the table is full). */
  private obstacle(x: number, y: number, w: number, h: number): number {
    if (this.nob >= this.ob.length / 4) return -1;
    const o = this.nob * 4;
    this.ob[o] = x; this.ob[o + 1] = y; this.ob[o + 2] = w; this.ob[o + 3] = h;
    return this.nob++;
  }

  /**
   * Put a name beside an icon (a port's pad mark after it): right, left, above, below, then the
   * diagonals (and on top of big discs as a last resort). Whole or not at all: a name that does
   * not fit clear of everything else is left off (the list and the tooltip still name it), so no
   * label is ever cut short or laid over another.
   */
  private label(fb: FrameBuffer, name: string, color: number, sub: string, subColor: number, ax: number, ay: number, hw: number, own: number, order: number[]): void {
    const x0 = this.cx + 1, x1 = this.cx + this.s - 1, y0 = this.cy + 1, y1 = this.cy + this.s - 1;
    const h = 6;
    {
      const shown = name;
      const w = textWidth(shown) + (sub ? 8 : 0) + 1;
      for (const k of order) {
        let x = 0, y = 0, clampX = false;
        if (k === 0) { x = ax + hw + 2; y = ay - 3; }
        else if (k === 1) { x = ax - hw - 2 - w; y = ay - 3; }
        else if (k === 2) { x = ax - w / 2; y = ay - hw - 2 - h; clampX = true; }
        else if (k === 3) { x = ax - w / 2; y = ay + hw + 2; clampX = true; }
        else if (k === 4) { x = ax + hw + 1; y = ay - hw - h; }
        else if (k === 5) { x = ax + hw + 1; y = ay + hw; }
        else if (k === 6) { x = ax - hw - 1 - w; y = ay - hw - h; }
        else if (k === 7) { x = ax - hw - 1 - w; y = ay + hw; }
        else { x = ax - w / 2; y = ay - h / 2; clampX = true; }
        x = Math.round(x);
        y = Math.round(y);
        if (clampX) x = Math.max(x0, Math.min(x1 - w, x));
        if (x < x0 || x + w > x1 || y < y0 || y + h > y1) continue;
        if (this.blocked(x, y, w, h, own)) continue;
        this.obstacle(x, y, w, h);
        text(fb, shown, x, y, color);
        if (sub) glyph(fb, PAD_ICON, x + textWidth(shown) + 4, y + 2, subColor, false);
        return;
      }
    }
  }

  /** Draws the map over the frame. Called every frame while `world.local.warp.menu` is true. */
  draw(fb: FrameBuffer, world: World, time: number): void {
    const W = fb.width, H = fb.height;
    const L = this.layout(W, H);
    const { px, py, pw, ph, cx, cy, s } = L;
    this.cx = cx; this.cy = cy; this.s = s;
    this.listRect = L.list;
    SPAN = world.span;
    const pl = world.local.ship;
    const k = s / SPAN;
    const mx = (x: number) => cx + Math.floor(x * k), my = (y: number) => cy + s - 1 - Math.floor(y * k);
    const list = world.warpTargets(world.local);
    const sel = this.current(world, list);

    // Dim the game, then the panel.
    setClip(0, 0, W, H);
    for (let y = 0; y < H; y++) for (let x = y & 1; x < W; x += 2) fb.color[y * W + x] = INK;
    fillRect(fb, px, py, pw, ph, PANEL_BG);
    border(fb, px, py, pw, ph, GOLD);
    region(px, py, pw, ph, 'map:panel');
    text(fb, world.surface ? 'SURFACE MAP' : 'SECTOR MAP', px + 6, py + 5, GOLD);
    text(fb, world.surface ? world.surface.def.planet : world.sector.name, px + 6 + (world.surface ? 48 : 44), py + 5, WHITE);
    const cl = keys('CLOSE (M)');
    const cw = button(fb, cl, px + pw - 5 - (textWidth(cl) + 6), py + 2, 'map:close', GOLD);
    // KEY (K): the symbols, on call.
    const kl = keys(this.showKey ? 'LIST (K)' : 'KEY (K)');
    const kw = button(fb, kl, px + pw - 5 - cw - 4 - (textWidth(kl) + 6), py + 2, 'map:key', CYAN) + 4;
    const hint = keys('W/S SELECT  ENTER WARP');
    if (pw >= 340) text(fb, hint, px + pw - 10 - cw - kw - textWidth(hint), py + 5, DIM);
    fillRect(fb, px + 4, py + 13, pw - 8, 1, DIM);

    // The chart: image, then everything that is on it.
    const img = this.bake(world, s);
    const copyW = Math.min(s, W - cx);
    for (let y = 0; y < s && cy + y < H; y++) if (copyW > 0) fb.color.set(img.subarray(y * s, y * s + copyW), (cy + y) * W + cx);
    border(fb, cx - 1, cy - 1, s + 2, s + 2, DIM);
    region(cx, cy, s, s, 'map:chart');
    setClip(cx, cy, s, s);
    this.nob = 0;
    this.marks.length = 0;

    // The scale bar (labels keep off it).
    const cell = s / CELLS;
    const bar = Math.round(cell), bx = cx + 8, by = cy + s - 7;
    fillRect(fb, bx, by + 1, bar, 1, INK);
    fillRect(fb, bx, by, bar, 1, WHITE);
    for (const tx of [bx, bx + bar - 1]) { fillRect(fb, tx, by - 2, 1, 5, INK); fillRect(fb, tx, by - 2, 1, 4, WHITE); }
    // (A grid cell's side: 10K in a spread sector, 2.6K over a planet's surface.)
    const cellK = SPAN / CELLS / 1000;
    text(fb, `${cellK >= 9.95 ? Math.round(cellK) : Number(cellK.toFixed(1))}K`, bx + bar + 3, by - 3, WHITE);
    this.obstacle(bx, by - 3, bar + 18, 9);

    // Ships.
    for (const sh of world.ships) {
      if (sh === pl || !sh.alive || sh.stowed || world.veiled(sh) === 2) continue;
      const c = sh.pilot ? hex(sh.pilot.color) : storyMark(sh) ? GOLD : sh.mother === pl ? CYAN : sh.role === ROLE_MERCHANT ? TRADER : sh.role === ROLE_PATROL ? PATROL : PIRATE;
      const x = mx(sh.x), y = my(sh.y);
      // Friends and marked ships as crosses, pirates as clear red blips; the busy traffic (traders,
      // patrols) as faint single dots, so it does not crowd the chart.
      if (storyMark(sh) || sh.mother === pl || sh.pilot) { put(fb, x, y - 1, c); put(fb, x - 1, y, c); put(fb, x, y, c); put(fb, x + 1, y, c); put(fb, x, y + 1, c); }
      else if (c === PIRATE) { put(fb, x, y, c); put(fb, x + 1, y, c); put(fb, x, y + 1, c); put(fb, x + 1, y + 1, c); }
      else put(fb, x, y, mix(PANEL_BG, c, 0.7));
    }

    // Lines to where you are going.
    const obj = world.objectivePos();
    const job = world.local.tracked ? jobPos(world, world.local, world.local.tracked) : null;
    const ppx = mx(pl.x) + 0.5, ppy = my(pl.y) + 0.5;
    if (job) dashLine(fb, ppx, ppy, mx(job.x), my(job.y), 3, 3, 3, CYAN);
    if (obj) dashLine(fb, ppx, ppy, mx(obj.x), my(obj.y), 3, 3, 0, GOLD);
    const tgt = sel ? { x: mx(sel.x), y: my(sel.y) } : null;
    if (tgt) dashLine(fb, ppx, ppy, tgt.x, tgt.y, 1, 2, -Math.floor(time * 8), WHITE);

    // Marks, bottom to top: planets, wrecks, stations, gate, job, objective.
    const planets = world.sector.planets;
    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      const hw = Math.max(3, Math.round(p.r * k));
      const x = mx(p.x), y = my(p.y);
      const own = this.obstacle(x - hw, y - hw, hw * 2 + 1, hw * 2 + 1);
      this.marks.push({ key: `planet:${i}`, kind: 'planet', x, y, hw, icon: null, color: BODY, name: p.name, sub: p.port ? 'PORT' : '', subColor: p.port ? hex(RACES[p.port.race].color) : BODY, own });
    }
    for (let i = 0; i < world.wrecks.length; i++) {
      const w = world.wrecks[i];
      if (!world.wreckKnown(w)) continue;
      const x = mx(w.x), y = my(w.y);
      this.obstacle(x - 3, y - 3, 7, 7);
      this.marks.push({ key: `wreck:${i}`, kind: 'wreck', x, y, hw: 4, icon: WRECK_ICON, color: WRECK, name: '', sub: '', subColor: 0, own: -1 });
    }
    {
      // A titan in the sector is an event: she is on the chart wherever she is, her mark blinking.
      const ti = world.titanHere();
      if (ti) {
        const x = mx(ti.x), y = my(ti.y);
        this.obstacle(x - 3, y - 3, 7, 7);
        this.marks.push({ key: 'titan', kind: 'titan', x, y, hw: 4, icon: TITAN_ICON, color: Math.floor(time * 2) & 1 ? titanColor(ti) : hex(0xffffff), name: 'TITAN', sub: '', subColor: 0, own: -1 });
      }
    }
    for (const st of world.stations) {
      if (st.hidden) continue;
      const x = mx(st.x), y = my(st.y);
      this.obstacle(x - 3, y - 3, 7, 7);
      this.marks.push({ key: `station:${st.index}`, kind: 'station', x, y, hw: 4, icon: STATION_ICONS[st.def.type], color: stationColor(st), name: st.def.name, sub: '', subColor: 0, own: -1 });
    }
    // (A planet's surface has no gate.)
    if (!world.surface) {
      const x = mx(world.gate.x), y = my(world.gate.y);
      this.obstacle(x - 4, y - 4, 9, 9);
      this.marks.push({ key: 'gate', kind: 'gate', x, y, hw: 5, icon: GATE_ICON, color: Math.floor(time * 2) & 1 ? hex(0xe0a8ff) : GATE, name: 'GATE', sub: '', subColor: 0, own: -1 });
    }
    for (const [key, at, r, color] of [['job', job, 9, CYAN], ['objective', obj, 7, GOLD]] as const) {
      if (!at) continue;
      const x = mx(at.x), y = my(at.y);
      // Over a station, planet or the gate it widens that thing's footprint (its label moves out); alone it is an obstacle.
      const under = this.marks.find((m) => (m.kind === 'station' || m.kind === 'planet' || m.kind === 'gate') && Math.abs(m.x - x) <= 2 && Math.abs(m.y - y) <= 2);
      if (under) under.hw = Math.max(under.hw, r + 2);
      else this.obstacle(x - r - 1, y - r - 1, 2 * r + 3, 2 * r + 3);
      this.marks.push({ key, kind: key, x, y, hw: r, icon: null, color, name: '', sub: '', subColor: 0, own: -1 });
    }
    // The pilot's own footprint, so no label hides the arrow.
    const mex = mx(pl.x), mey = my(pl.y);
    this.obstacle(mex - 7, mey - 7, 15, 15);

    // Click targets (topmost last), icons, and which one the pointer is on.
    let hover: Mark | null = null;
    const ptrIn = this.ptr.x >= cx && this.ptr.x < cx + s && this.ptr.y >= cy && this.ptr.y < cy + s;
    for (const m of this.marks) {
      if (region(m.x - m.hw, m.y - m.hw, m.hw * 2 + 1, m.hw * 2 + 1, `map:obj:${m.key}`)) hover = m;
      if (m.kind === 'job') diamond(fb, m.x, m.y, 9, Math.floor(time * 3) & 1 ? CYAN : hex(0x2aa0b0));
      else if (m.kind === 'objective') diamond(fb, m.x, m.y, 7, Math.floor(time * 3) & 1 ? GOLD : hex(0xb09040));
      else if (m.icon) glyph(fb, m.icon, m.x, m.y, m.color);
    }

    // Labels, most useful first, each only where it fits whole: the gate, the stations, planets with
    // a port, then the other planets (dimmer: they are landmarks, not places to go).
    const away = [0, 1, 2, 3, 4, 5, 6, 7], round = [3, 2, 0, 1, 4, 5, 6, 7, 8];
    for (const m of this.marks) if (m.kind === 'gate') this.label(fb, m.name, GATE, '', 0, m.x, m.y, m.hw, -1, away);
    for (const m of this.marks) if (m.kind === 'titan') this.label(fb, m.name, m.color, '', 0, m.x, m.y, m.hw, -1, away);
    for (const m of this.marks) if (m.kind === 'station') this.label(fb, m.name, m.color, '', 0, m.x, m.y, m.hw, -1, away);
    for (const m of this.marks) if (m.kind === 'planet' && m.sub) this.label(fb, m.name, BODY, m.sub, m.subColor, m.x, m.y, m.hw, m.own, round);
    for (const m of this.marks) if (m.kind === 'planet' && !m.sub) this.label(fb, m.name, mix(PANEL_BG, BODY, 0.6), '', 0, m.x, m.y, m.hw, m.own, round);

    // Distance along the selected route.
    if (sel && tgt) {
      const len = Math.hypot(tgt.x - mex, tgt.y - mey);
      if (len > 30) this.label(fb, kilo(Math.hypot(sel.x - pl.x, sel.y - pl.y)), WHITE, '', 0, (tgt.x + mex) / 2, (tgt.y + mey) / 2, 2, -1, [2, 3, 0, 1]);
    }

    // The selected destination: blinking brackets.
    if (tgt) {
      const big = this.marks.find((m) => m.kind === 'planet' && Math.abs(m.x - tgt.x) <= 1 && Math.abs(m.y - tgt.y) <= 1);
      const half = Math.max(8, big ? big.hw + 3 : 0) + (Math.floor(time * 4) & 1);
      brackets(fb, tgt.x, tgt.y, half, 3, INK);
      brackets(fb, tgt.x, tgt.y, half - 1, 3, Math.floor(time * 4) & 1 ? WHITE : GOLD);
    }
    if (hover) brackets(fb, hover.x, hover.y, hover.hw + 2, 2, WHITE);

    // The pilot: a ring and ticks to find it by, and a blinking arrow.
    this.drawYou(fb, mex, mey, pl.heading, time);

    // Bare chart under the pointer: a faint crosshair.
    if (ptrIn && !hover) {
      const x = Math.round(this.ptr.x), y = Math.round(this.ptr.y);
      for (const d of [3, 4, 5]) { put(fb, x - d, y, WHITE); put(fb, x + d, y, WHITE); put(fb, x, y - d, WHITE); put(fb, x, y + d, WHITE); }
    }

    // The side panel.
    setClip(0, 0, W, H);
    this.drawHead(fb, world, L.head, sel);
    // The symbol key, on call (K): over the list (and, on a wide screen, the detail under it).
    this.drawDetail(fb, world, sel, L.detail);
    if (this.showKey) {
      fillRect(fb, L.legend.x - 2, L.legend.y - 2, L.legend.w + 4, L.legend.h + 4, PANEL_BG);
      text(fb, 'KEY', L.legend.x, L.legend.y, GOLD);
      legend(fb, { x: L.legend.x, y: L.legend.y + 10, w: L.legend.w, h: L.legend.h - 10 });
    } else this.drawList(fb, world, list, L.list);

    // The tooltip, over everything.
    if (hover) {
      const t = this.targetOf(world, hover.key);
      if (t) this.tooltip(fb, world, L, t.label.replace(/^(OBJECTIVE|JOB): /, ''), describe(world, t), t);
    } else if (ptrIn) {
      const k2 = SPAN / s;
      const wx = Math.max(0, Math.min(SPAN, (this.ptr.x - cx) * k2)), wy = Math.max(0, Math.min(SPAN, (cy + s - this.ptr.y) * k2));
      const t: WarpTarget = { label: 'OPEN SPACE', x: wx, y: wy, stop: 0, kind: 'planet' };
      this.tooltip(fb, world, L, `${kilo(wx)}, ${kilo(wy)}`, describe(world, t), t);
    }
  }

  /** The pilot's arrow (blinking), a dotted ring and compass ticks around it, and a pulse. */
  private drawYou(fb: FrameBuffer, x: number, y: number, heading: number, time: number): void {
    const ring = hex(0x6ff3ff), faint = mix(hex(0x0f111c), ring, 0.55);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      put(fb, Math.round(x + Math.cos(a) * 10), Math.round(y + Math.sin(a) * 10), i & 1 ? faint : ring);
    }
    const pulse = (time * 9) % 16;
    if (pulse > 8) {
      const c = mix(faint, hex(0x0f111c), (pulse - 8) / 8);
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        put(fb, Math.round(x + Math.cos(a) * pulse), Math.round(y + Math.sin(a) * pulse), c);
      }
    }
    for (let d = 12; d <= 14; d++) { put(fb, x, y - d, ring); put(fb, x, y + d, ring); put(fb, x - d, y, ring); put(fb, x + d, y, ring); }
    const fx = Math.sin(heading), fy = -Math.cos(heading), rx = Math.cos(heading), ry = Math.sin(heading);
    const body = Math.floor(time * 3) & 1 ? WHITE : GOLD;
    for (let pass = 0; pass < 2; pass++) {
      const m = pass === 0 ? 1 : 0;
      for (let j = -9; j <= 9; j++)
        for (let i = -9; i <= 9; i++) {
          const f = i * fx + j * fy, r = i * rx + j * ry;
          if (f < -4 - m || f > 6 + m || Math.abs(r) > (6 - f) * 0.42 + m) continue;
          put(fb, x + i, y + j, pass === 0 ? INK : body);
        }
    }
  }

  /** "YOU C2 9.4K, 6.1K", then the drive: fuel pips (the ones the selected jump burns glow), COOLING or MASS LOCKED. */
  private drawHead(fb: FrameBuffer, world: World, r: Rect, sel: WarpTarget | null): void {
    const p = world.local.ship;
    text(fb, 'YOU', r.x, r.y, CYAN);
    text(fb, `${gridRef(p.x, p.y)}  ${kilo(p.x)}, ${kilo(p.y)}`, r.x + 16, r.y, WHITE);
    let y = r.y + 9;
    text(fb, 'FUEL', r.x, y, DIM);
    const fuel = Math.floor(world.local.fuel), max = world.local.fuelMax, burn = sel ? world.warpFuel(world.local, sel) : 0;
    const px0 = r.x + 20;
    for (let i = 0; i < max; i++) {
      const on = i < fuel, burning = on && burn > 0 && burn <= fuel && i >= fuel - burn;
      fillRect(fb, px0 + i * 4, y, 3, 5, burning ? (Math.floor(performance.now() / 250) & 1 ? ORANGE : hex(0x9a5a2a)) : on ? GATE : SEL);
    }
    const count = `${fuel}/${max}`;
    let x = px0 + max * 4 + 3;
    text(fb, count, x, y, BODY);
    x += textWidth(count) + 8;
    const status = world.local.warpCool > 0 ? `COOLING ${Math.ceil(world.local.warpCool)}S` : world.massLocked(world.local) ? 'HOSTILES NEAR - SLOW CHARGE' : 'DRIVE READY';
    const sc = world.local.warpCool > 0 ? ORANGE : world.massLocked(world.local) ? ALERT : GREEN;
    if (x + textWidth(status) > r.x + r.w) { x = r.x; y += 8; }
    text(fb, status, x, y, sc);
  }

  /** The destination list: icon, name, distance and the fuel the jump burns; scrolls to keep the selection in view. */
  private drawList(fb: FrameBuffer, world: World, list: WarpTarget[], r: Rect): void {
    const p = world.local.ship;
    text(fb, 'DESTINATIONS', r.x + 1, r.y, DIM);
    const fuelX = r.x + r.w - 16, distX = fuelX - 28;
    text(fb, 'DIST', distX + 4, r.y, DIM);
    text(fb, 'FUEL', fuelX - 2, r.y, DIM);
    const rows = Math.max(1, Math.floor((r.h - 9) / 8));
    const n = list.length;
    const sel = world.local.warp.sel;
    if (sel >= 0) {
      if (sel < this.scroll) this.scroll = sel;
      if (sel >= this.scroll + rows) this.scroll = sel - rows + 1;
    }
    this.scroll = Math.max(0, Math.min(Math.max(0, n - rows), this.scroll));
    for (let row = 0; row < rows && this.scroll + row < n; row++) {
      const i = this.scroll + row, t = list[i], y = r.y + 9 + row * 8;
      const hot = region(r.x, y - 1, r.w, 8, `map:row:${i}`);
      if (i === sel || hot) fillRect(fb, r.x, y - 1, r.w, 8, i === sel ? SEL : HOVER);
      const th = describe(world, t);
      glyph(fb, th.icon, r.x + 4, y + 2, th.color, false);
      const d = Math.hypot(t.x - p.x, t.y - p.y), need = world.warpFuel(world.local, t);
      text(fb, fit(t.label, distX - r.x - 12), r.x + 10, y, i === sel ? WHITE : BODY);
      const ds = kilo(d);
      text(fb, ds, distX + 22 - textWidth(ds), y, i === sel ? WHITE : BODY);
      text(fb, `${need}`, fuelX + 5, y, need > world.local.fuel ? ALERT : BODY);
    }
    if (this.scroll > 0) text(fb, '^', r.x + 54, r.y, GOLD);
    if (this.scroll + rows < n) text(fb, 'V', r.x + 60, r.y, GOLD);
  }

  /** The selected destination in full, and the WARP button or the reason the drive cannot go. */
  private drawDetail(fb: FrameBuffer, world: World, t: WarpTarget | null, r: Rect): void {
    fillRect(fb, r.x, r.y - 2, r.w, 1, DIM);
    if (!t) return;
    const p = world.local.ship;
    const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy);
    const th = describe(world, t);
    glyph(fb, th.icon, r.x + 4, r.y + 4, th.color, false);
    text(fb, fit(t.label, r.w - 10), r.x + 10, r.y + 2, WHITE);
    text(fb, fit(th.what, r.w), r.x, r.y + 10, th.color === BODY ? DIM : th.color);
    const dist = `DIST ${kilo(d)}  BEARING ${compass(dx, dy)}`;
    text(fb, textWidth(dist) <= r.w ? dist : `${kilo(d)} ${compass(dx, dy)}`, r.x, r.y + 18, BODY);
    const need = world.warpFuel(world.local, t), short = need > world.local.fuel;
    // Escorting: in convoy range she jumps too, on her drive; out of it the warp is the pilot's own and she is left.
    const esc = world.escortOfPilot(world.local);
    if (esc && world.convoyFor(world.local, t)) text(fb, fit("CONVOY JUMP - THE CLIENT'S DRIVE (NO FUEL)", r.w), r.x, r.y + 26, GREEN);
    // (In a session Mara jumps only to her port: elsewhere the warp is the pilot's own.)
    else if (esc && world.convoyShip(world.local)) text(fb, fit(`SHE JUMPS ONLY TO ${world.convoyDest(esc)?.def.name ?? 'HER PORT'} - FUEL ${need}`, r.w), r.x, r.y + 26, ORANGE);
    else if (esc) text(fb, fit(`SHE IS OUT OF CONVOY RANGE - FUEL ${need}`, r.w), r.x, r.y + 26, ORANGE);
    else text(fb, fit(`FUEL NEEDED ${need}  ABOARD ${Math.floor(world.local.fuel)}/${world.local.fuelMax}`, r.w), r.x, r.y + 26, short ? ALERT : BODY);
    const why = world.warpBlock(world.local, t);
    const by = r.y + r.h - 9;
    if (why) {
      const lines = wrap(why, r.w).slice(0, Math.max(1, Math.floor((by - (r.y + 35)) / 7)));
      lines.forEach((l, i) => text(fb, l, r.x, r.y + 35 + i * 7, ORANGE));
    }
    button(fb, keys('WARP (ENTER)'), r.x, by, 'map:warp', GREEN, !why);
  }

  /** What the pointer is on: name, what it is, distance and bearing, fuel; kept inside the panel. */
  private tooltip(fb: FrameBuffer, world: World, L: Layout, name: string, th: { what: string; color: number }, t: WarpTarget): void {
    const p = world.local.ship;
    const dx = t.x - p.x, dy = t.y - p.y;
    const l2 = th.what, l3 = `${kilo(Math.hypot(dx, dy))} ${compass(dx, dy)}`, l4 = `FUEL ${world.warpFuel(world.local, t)}  CLICK TO SELECT`;
    const w = Math.max(textWidth(name), textWidth(l2), textWidth(l3), textWidth(l4)) + 8, h = 4 * 7 + 5;
    let x = Math.round(this.ptr.x) + 10, y = Math.round(this.ptr.y) + 12;
    const rx = L.px + L.pw - 3, ry = L.py + L.ph - 3;
    if (x + w > rx) x = Math.round(this.ptr.x) - w - 6;
    if (y + h > ry) y = Math.round(this.ptr.y) - h - 6;
    x = Math.max(L.px + 3, x);
    y = Math.max(L.py + 3, y);
    fillRect(fb, x, y, w, h, hex(0x0c0e18));
    border(fb, x, y, w, h, th.color);
    text(fb, name, x + 4, y + 3, WHITE);
    text(fb, l2, x + 4, y + 10, th.color === BODY ? DIM : th.color);
    text(fb, l3, x + 4, y + 17, BODY);
    text(fb, l4, x + 4, y + 24, DIM);
  }
}
