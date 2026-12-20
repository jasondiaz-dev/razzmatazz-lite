/**
 * First-person interiors: a cockpit for small craft and a bridge for a frigate and up, each race's own and
 * scaled to the hull (the glass, the dash's pods and the bridge's stations: cockpit/design.ts).
 *
 * The frame is painted once per (race, class, screen size) onto a transparent layer:
 * the whole screen is plated, the windows are cut out of it, the race's materials and
 * details go on top (see `cockpit/`), the surfaces catch light from the glass, and a
 * handful of faint glass effects are recorded for the draw. Every design keeps its dash or
 * sill lowest in the middle, where the ship's own bow and forward turrets are. Each race
 * brings its own motifs: Helios ivory and gold sunbursts, Nadir bare bolted plate and pipes,
 * Vex chitin ribs and amber sacs, Ossar riveted stone with hazard stripes, Thyren vines with
 * glowing veins, Kaelos crystal facets, Morvak patched scrap and dangling cables, Dreyne
 * gilded art-deco on plum velvet, Ixara white honeycomb. Live instruments and animated
 * props are drawn every frame by `cockpit/live.ts`.
 */
import type { FrameBuffer } from '../render/framebuffer';
import type { StackModel } from '../render/stack';
import { hex, mix } from '../render/color';
import { BPM } from '../audio/music';
import { mountFireBeats, mountReload, type Mount } from '../game/world';
import { Built, Ctx, DepthLayer, Layer, MARGIN, Style, WindowShape, h32 } from './cockpit/kit';
import { chamfer, glassTints, paintBase, scatterDetail, shadeAll } from './cockpit/surface';
import { dashFar, dashGeom, dashMid, dashNear } from './cockpit/dash';
import { bridgeGlazing, cockpitGlazing, dashPlan, deckPlan, glassTest, horizon, isBridge, scopeRight } from './cockpit/design';
import { deckFar, deckGeom, deckMid, deckNear } from './cockpit/deck';
import { haze, nose, pillarFaces } from './cockpit/persp';
import { wallFlair } from './cockpit/races';
import { buildFrame3d, consoleSides, drawConsolePlane, drawFrame3d, placed, shell, type Frame3d } from './cockpit/frame3d';

/** A live instrument follows its face, preserving the size of its pixel lettering. */
interface Rider { it: { x: number; y: number; layer: number }; x: number; y: number; g: number; dx?: number; dy?: number }
interface Console { base: DepthLayer; sides: Frame3d; nearSides: Frame3d | null }
type Built3 = Built & { frame: Frame3d | null; console: Console | null; riders: Rider[] };
const BASE_DEPTH = 0.96, CONSOLE_DEPTH = 0.73, NEAR_DEPTH = 0.56;
import { drawLive } from './cockpit/live';
import { BAYER4 } from '../core/math';
import { clearScreens, dashSeat, tickPages } from './cockpit/pages';
import { fx, trackFx } from './cockpit/fx';
import { pictureFrame } from './cockpit/picture';

export const HELIOS_STYLE: Style = { ramp: [0x5a4a34, 0x9a8a68, 0xcfc3a4, 0xf2eadb], trim: 0xf2c14e,
  glow: 0xffb850, screen: 0x24180a, motif: 'sun', head: 'round' };
const STYLES: Style[] = [
  HELIOS_STYLE,
  { ramp: [0x101018, 0x1e1e28, 0x30303e, 0x4c4c5e], trim: 0x8a8aa6, glow: 0xb8d4f0, screen: 0x080a12, motif: 'slit', head: 'round' }, // Nadir
  { ramp: [0x24080c, 0x461018, 0x701c26, 0xa83434], trim: 0xff8a3a, glow: 0xffb030, screen: 0x180406, motif: 'chitin', head: 'antenna' }, // Vex
  { ramp: [0x34302a, 0x544c42, 0x786c5e, 0x9a8e7e], trim: 0xc89a4a, glow: 0x4ad8e0, screen: 0x08181a, motif: 'rivet', head: 'square' }, // Ossar
  { ramp: [0x1e1028, 0x341e48, 0x52366e, 0x74558e], trim: 0x58e8b0, glow: 0x58e8b0, screen: 0x08180f, motif: 'vine', head: 'tendril' }, // Thyren
  { ramp: [0x142240, 0x23406e, 0x3e64a6, 0x7eaaf4], trim: 0xd8ecff, glow: 0x6ff3ff, screen: 0x061226, motif: 'facet', head: 'diamond' }, // Kaelos
  { ramp: [0x281c12, 0x46301e, 0x664628, 0x886640], trim: 0xe0743a, glow: 0xffb040, screen: 0x120a04, motif: 'patch', head: 'hood' }, // Morvak
  { ramp: [0x200c1a, 0x38182e, 0x582844, 0x7a3a5a], trim: 0xf0d080, glow: 0xf0e2c0, screen: 0x160c16, motif: 'deco', head: 'round' }, // Dreyne
  { ramp: [0x5e6c6c, 0x92a2a2, 0xc4d2d0, 0xecf4f2], trim: 0x5af0d0, glow: 0x5af0d0, screen: 0x08201c, motif: 'hex', head: 'dome' }, // Ixara
];

/** Faint glass tint at the window edge per race. */
const TINT = [0xffd890, 0xbcd8ff, 0xff9060, 0xb8a888, 0x70f0b0, 0x80d0ff, 0xa89060, 0xf0a0c0, 0x90fff0];

/** Interiors built, by race, hull and screen size: only the last few are kept (a window dragged wider is a new size every frame). */
const cache = new Map<string, Built3>();
const CACHE_MAX = 6;
/** How many interiors are kept (tools/review/screen.ts). */
export function cockpitsCached(): number {
  return cache.size;
}

/** Pixels of a layer with a replicated margin (so it can shift) and its opaque runs. */
function depthLayer(arr: Uint32Array, W: number, H: number): DepthLayer {
  const FW = W + MARGIN * 2, FH = H + MARGIN * 2;
  const px = new Uint32Array(FW * FH);
  for (let y = 0; y < FH; y++) {
    const sy = Math.min(H - 1, Math.max(0, y - MARGIN));
    for (let x = 0; x < FW; x++) px[y * FW + x] = arr[sy * W + Math.min(W - 1, Math.max(0, x - MARGIN))];
  }
  const runs: number[] = [];
  for (let y = 0; y < FH; y++) {
    let x = 0;
    while (x < FW) {
      if (!px[y * FW + x]) { x++; continue; }
      const x0 = x;
      while (x < FW && px[y * FW + x]) x++;
      runs.push(y, x0, x);
    }
  }
  return { px, runs: Int32Array.from(runs) };
}

/**
 * The painted interior for a race and hull class at this screen size, in three depth layers. `real`: for
 * the seat in real 3D, where the window frame is lifted out of the far layer to be drawn in depth
 * (cockpit/frame3d.ts); and with `bow` false the painted bow is left out, the real one being under the glass.
 */
function build(race: number, cls: number, W: number, H: number, real = false, bow = true): Built3 {
  const key = `${race}:${cls}:${W}x${H}${real ? (bow ? ':3d' : ':3dh') : ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const st = STYLES[race] ?? STYLES[0];
  const ctx = new Ctx(st, race, cls, W, H);
  const { L } = ctx;
  const bridge = isBridge(cls);
  if (bridge) ctx.deck = deckPlan(race, cls, W, H);
  else ctx.dash = dashPlan(race, cls, W, H, ctx.narrow);

  // FAR: plated walls, the windows cut out, the ship's own bow beyond the glass, roof and sill.
  ctx.cur = 0;
  const plates = paintBase(ctx);
  ctx.win = bridge ? bridgeWindow(ctx) : cockpitWindow(ctx);
  L.fill(ctx.win.inside, 0);
  const glass = new Uint8Array(W * H);
  for (let i = 0; i < glass.length; i++) glass[i] = L.px[i] ? 0 : 1;
  ctx.dist = chamfer(glass, W, H);
  const preBow = L.px.slice();
  if (!real || bow) nose(ctx, bridge ? 0.25 : cls === 0 ? 0.2 : 0.17, bridge ? 0.1 : 0.065, bridge ? 0 : Math.round(ctx.dash!.lip(W / 2) - 2));
  // (Which pixels are the bow: in real 3D they stand out beyond the frame.)
  const bowMask = new Uint8Array(W * H);
  for (let i = 0; i < bowMask.length; i++) if (L.px[i] !== preBow[i]) bowMask[i] = 1;
  scatterDetail(ctx, plates);
  motifs(L, st, cls, W, H, ctx.R, ctx.TRIM, ctx.win);
  wallFlair(ctx);
  const dg = bridge ? null : dashGeom(ctx);
  const kg = bridge ? deckGeom(ctx) : null;
  if (dg) dashFar(ctx, dg);
  if (kg) deckFar(ctx, kg);
  if (cls === 0) hudRing(ctx);
  const farSnap = L.px.slice();

  // MIDDLE: consoles, binnacle, instruments, crew. NEAR: seat, knees, chair, controls.
  ctx.cur = 1;
  let baseSnap: Uint32Array | null = null;
  const saveBase = real ? () => { baseSnap = L.px.slice(); } : undefined;
  if (dg) dashMid(ctx, dg, saveBase);
  if (kg) deckMid(ctx, kg, saveBase);
  const midSnap = L.px.slice();
  ctx.cur = 2;
  if (dg) dashNear(ctx, dg);
  else deckNear(ctx);
  const nearSnap = L.px.slice();

  // Live parts that something later covered are dropped.
  const glows = ctx.glows.filter((g) => L.get(g.x, g.y) === g.c);
  const lamps = ctx.lamps.filter((l) => L.get(l.x, l.y) !== 0);

  // Split into layers: a pixel belongs to the layer that last painted it; each layer keeps what it covered.
  const far = farSnap.slice(), mid = new Uint32Array(W * H), near = new Uint32Array(W * H);
  const base = real ? new Uint32Array(W * H) : null;
  for (let i = 0; i < mid.length; i++) {
    if (midSnap[i] !== farSnap[i]) mid[i] = midSnap[i];
    if (nearSnap[i] !== midSnap[i]) near[i] = nearSnap[i];
    if (base && baseSnap && baseSnap[i] !== farSnap[i]) base[i] = baseSnap[i];
  }
  pillarFaces(ctx, far);
  const hz = hex(0xa0b0c8);
  shadeAll(ctx, far, 1);
  shadeAll(ctx, mid, 1.15);
  shadeAll(ctx, near, 1.4);
  haze(far, 0.07, hz);
  haze(mid, 0.04, hz);
  haze(near, 0.2, hex(0x04050a));
  if (base) { shadeAll(ctx, base, 1.15); haze(base, 0.04, hz); }

  // Crisp edges: an ink rim where the frame meets the view, a highlight on top edges.
  const arrs = [far, mid, near], flat = new Uint32Array(W * H), owner = new Uint8Array(W * H);
  for (let i = 0; i < flat.length; i++) {
    const o = near[i] ? 2 : mid[i] ? 1 : 0;
    owner[i] = o;
    flat[i] = arrs[o][i];
  }
  const hi = mix(ctx.R[3], ctx.TRIM, 0.25);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!flat[i]) continue;
      const up = y > 0 ? flat[i - W] : 1, dn = y < H - 1 ? flat[i + W] : 1;
      const lf = x > 0 ? flat[i - 1] : 1, rt = x < W - 1 ? flat[i + 1] : 1;
      if (!up || !dn || !lf || !rt) arrs[owner[i]][i] = ctx.INK;
      else if (y > 1 && !flat[i - 2 * W]) arrs[owner[i]][i] = hi;
    }
  for (let i = 0; i < flat.length; i++) flat[i] = arrs[owner[i]][i];

  // In real 3D the frame between the roof and the foot of the glass leaves the picture.
  let frame: Frame3d | null = null;
  let console: Console | null = null;
  const riders: Rider[] = [];
  if (real) {
    const lip = dg ? (x: number) => dg.lip(x) - 2 : ctx.deck!.foot;
    frame = buildFrame3d(far, W, H, ctx.win.roof, lip, bridge, ctx.INK, bow ? bowMask : null);
    const was = far.slice();
    const gone = (x: number, y: number): boolean => x >= 0 && x < W && y > ctx.win.roof && y < lip(x) && was[y * W + x] !== 0 && !mid[y * W + x] && !near[y * W + x];
    for (let y = Math.max(0, Math.ceil(ctx.win.roof + 0.001)); y < H; y++)
      for (let x = 0; x < W; x++) {
        if (y >= lip(x)) continue;
        const i = y * W + x;
        far[i] = 0;
        flat[i] = near[i] || mid[i];
      }
    // The deck stays behind the console, so there is something behind its sides as the eye leans.
    if (base && baseSnap) {
      for (let i = 0; i < mid.length; i++) {
        if (!mid[i]) base[i] = 0;
        else if (base[i] && baseSnap[i] === midSnap[i]) {
          base[i] = mid[i];
          mid[i] = 0;
        }
      }
      const pods = ctx.dash?.pods ?? [];
      const mainSolid = (x: number, y: number): boolean => {
        if (ctx.deck) return ctx.deck.solid(x, y);
        for (const p of pods) if (x >= p.x0 - 1 && x <= p.x1 + 1 && y >= p.y0 - 1 && y <= p.y1 && p.inside(x, y)) return true;
        return false;
      };
      const sideSolid = (x: number, y: number): boolean => {
        const f = Math.min(x, W - x) / W;
        return f < 0.3 && y > H * (0.76 - (0.3 - f) * 0.18);
      };
      console = {
        base: depthLayer(base, W, H),
        sides: consoleSides(mid, W, H, CONSOLE_DEPTH, BASE_DEPTH, ctx.INK, mainSolid),
        nearSides: bridge ? consoleSides(near, W, H, NEAR_DEPTH, CONSOLE_DEPTH, ctx.INK, sideSolid) : null,
      };
    }
    for (const it of [...lamps, ...glows, ...ctx.widgets]) {
      const x = it.x, y = it.y;
      const dx = 'kind' in it && it.kind !== 'throttle' ? Math.round(it.w / 2) : 0;
      const dy = 'kind' in it && it.kind !== 'throttle' ? Math.round(it.h / 2) : 0;
      if (it.layer === 1 || it.layer === 2) {
        const g = it.layer === 1 || ('kind' in it && it.kind === 'throttle') ? CONSOLE_DEPTH : NEAR_DEPTH;
        riders.push({ it, x: x + dx, y: y + dy, g, dx, dy });
      } else if (gone(x, y)) riders.push({ it, x, y, g: shell(x, y, W, ctx.win.roof, lip(x), bridge) });
    }
  }

  // Glass: edge tint, glare streak, hairlines (old races), frost (Nadir).
  glassTints(ctx, hex(TINT[race] ?? TINT[0]), st.motif === 'patch' ? 1 : st.motif === 'rivet' ? 0.7 : 0, st.motif === 'slit');

  const built = {
    px: flat, layers: arrs.map((a) => depthLayer(a, W, H)), widgets: ctx.widgets, lamps, glows, tints: ctx.tints, frame, console, riders,
  };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, built);
  return built;
}

/** A thin sight ring and tick marks floating in the canopy (blended, not opaque). */
function hudRing(ctx: Ctx): void {
  const { W, H, GLOW } = ctx;
  const cx = Math.round(W / 2), cy = Math.round(H * horizon(ctx.cls)), r = Math.round(H * 0.095);
  const put = (x: number, y: number, a: number) => {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < W && y < H && !ctx.L.px[y * W + x]) ctx.tint(x, y, GLOW, a);
  };
  for (let k = 0; k < 72; k++) { const a = (k / 72) * 6.283; put(cx + Math.cos(a) * r, cy + Math.sin(a) * r, k % 6 < 4 ? 8 : 4); }
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let t = r + 2; t < r + 6; t++) put(cx + dx * t, cy + dy * t, 8);
  put(cx, cy, 11); put(cx - 1, cy, 8); put(cx + 1, cy, 8); put(cx, cy - 1, 8); put(cx, cy + 1, 8);
}

/** Canopy: the race's own glass (cockpit/design.ts) down to the foot of its dash. */
function cockpitWindow(ctx: Ctx): WindowShape {
  const { race, cls, W, H } = ctx;
  const plan = ctx.dash!, g = cockpitGlazing(race, cls, W, H);
  const struts: number[] = [];
  for (let i = 0; i < g.bars.length; i += 5) struts.push(g.bars[i], Math.min(g.bars[i + 1], H), g.bars[i + 2], Math.min(g.bars[i + 3], H));
  return { inside: glassTest(g, plan.lip), sill: plan.lip(W / 2), struts, roof: Math.max(0, g.roof) };
}

/** Bridge: the race's own window wall (cockpit/design.ts) down to the sill. */
function bridgeWindow(ctx: Ctx): WindowShape {
  const { race, cls, W, H } = ctx;
  const sill = ctx.deck!.sill, g = bridgeGlazing(race, cls, W, H, sill);
  const struts: number[] = [];
  for (let i = 0; i < g.bars.length; i += 5) struts.push(g.bars[i], Math.max(g.roof, Math.min(g.bars[i + 1], sill)), g.bars[i + 2], Math.max(g.roof, Math.min(g.bars[i + 3], sill)));
  return { inside: glassTest(g, ctx.deck!.foot), sill, struts, roof: Math.max(0, g.roof) };
}


/** Race details on the structure. */
function motifs(L: Layer, st: Style, cls: number, W: number, H: number, R: number[], TRIM: number, win: WindowShape): void {
  const bridge = isBridge(cls);
  const solid = (x: number, y: number) => L.get(x, y) !== 0;
  const cx = W / 2;
  switch (st.motif) {
    case 'sun': {
      // A gold sunburst crowning the window, and gold beading along the struts.
      const sy = Math.max(6, win.roof - (bridge ? 2 : 1));
      const r = bridge ? H * 0.06 : H * 0.045;
      for (let a = 0; a < 13; a++) {
        const ang = Math.PI + (a / 12) * Math.PI;
        L.line(cx + Math.cos(ang) * r * 0.6, sy + Math.sin(ang) * r * 0.6, cx + Math.cos(ang) * r * 1.6, sy + Math.sin(ang) * r * 1.6, a % 2 ? 1.2 : 2, TRIM);
      }
      L.disc(cx, sy, r * 0.55, (_x, y) => (y < sy - r * 0.2 ? hex(0xfff0b0) : TRIM));
      for (let i = 0; i < win.struts.length; i += 4) L.line(win.struts[i], win.struts[i + 1], win.struts[i + 2], win.struts[i + 3], 1, (x, y) => (solid(x, y) ? TRIM : 0));
      break;
    }
    case 'slit': {
      // Bare dark metal; only thin pale edge lights.
      for (let i = 0; i < win.struts.length; i += 4) L.line(win.struts[i], win.struts[i + 1], win.struts[i + 2], win.struts[i + 3], 1, (x, y) => (solid(x, y) && (y & 3) === 0 ? hex(st.glow) : solid(x, y) ? R[0] : 0));
      break;
    }
    case 'chitin': {
      // Curved rib bands over the walls and ceiling, darker between.
      L.fill((x, y) => solid(x, y) && Math.floor((Math.hypot(x - cx, (y - H * 1.4) * 1.3) / (H * 0.05))) % 2 === 0, (x, y) => mix(L.get(x, y), R[0], 0.45));
      // Spikes reaching up from the console corners.
      for (const s of [-1, 1]) {
        const bx = cx + s * W * 0.43, by = (bridge ? win.sill : H * 0.62) + 4;
        for (let k = 0; k < 3; k++) L.line(bx + s * k * 6, by, bx + s * (k * 6 - 4), by - H * (0.08 - k * 0.02), 3 - k * 0.6, R[3]);
      }
      break;
    }
    case 'rivet': {
      // Rivets along every edge of the structure.
      for (let y = 2; y < H; y += 6)
        for (let x = 2; x < W; x += 6) {
          if (!solid(x, y)) continue;
          const nearEdge = !solid(x - 4, y) || !solid(x + 4, y) || !solid(x, y - 4) || !solid(x, y + 4);
          if (nearEdge) { L.set(x, y, R[3]); L.set(x + 1, y + 1, R[0]); }
        }
      break;
    }
    case 'vine': {
      // Vines with leaves creeping over the frame, veins glowing in them.
      for (let v = 0; v < 6; v++) {
        let x = (v + 0.5) * (W / 6), y = 0;
        for (let s = 0; s < 70; s++) {
          const nx = x + Math.sin(s * 0.35 + v * 1.7) * 2.2, ny = y + 2;
          if (solid(nx | 0, ny | 0)) {
            L.line(x, y, nx, ny, 2, R[3]);
            if (s % 3 === 0) L.set(nx, ny, TRIM);
            if (s % 9 === 4) L.disc(nx + (s % 2 ? 3 : -3), ny, 2, mix(R[2], TRIM, 0.4));
          }
          x = nx; y = ny;
        }
      }
      break;
    }
    case 'facet': {
      // The polished spine catches light along each crystal post.
      for (let i = 0; i < win.struts.length; i += 4) L.line(win.struts[i], win.struts[i + 1], win.struts[i + 2], win.struts[i + 3], 1, (x, y) => (solid(x, y) ? hex(st.glow) : 0));
      break;
    }
    case 'patch': {
      // Mismatched patch plates with bolts, and cables sagging across the top of the view.
      for (let k = 0; k < 26; k++) {
        const px = h32(k, 7) * W, py = h32(k, 11) * H, pw = 10 + h32(k, 13) * 22, ph = 6 + h32(k, 17) * 14;
        const tone = [R[2], mix(R[1], hex(0x4a5a3c), 0.3), mix(R[2], hex(st.trim), 0.25)][k % 3];
        L.rect(px, py, px + pw, py + ph, (x, y) => (solid(x, y) ? (x === Math.round(px) || y === Math.round(py) ? R[0] : tone) : 0));
        for (const [bx, by] of [[px + 1, py + 1], [px + pw - 2, py + 1], [px + 1, py + ph - 2], [px + pw - 2, py + ph - 2]]) if (solid(bx | 0, by | 0)) L.set(bx, by, R[3]);
      }
      for (let k = 0; k < 2; k++) {
        const xa = W * (0.18 + k * 0.5), xb = W * (0.34 + k * 0.48), top = Math.max(1, win.roof + 1);
        for (let s = 0; s <= 40; s++) {
          const t = s / 40, x = xa + (xb - xa) * t, y = top + Math.sin(t * Math.PI) * H * 0.07;
          L.set(x, y, R[0]);
          L.set(x, y + 1, hex(0x14100c));
        }
      }
      break;
    }
    case 'deco': {
      // Gilded fluting on the struts and stepped gold bands under the ceiling.
      for (let i = 0; i < win.struts.length; i += 4) {
        for (const off of [-2, 0, 2]) L.line(win.struts[i] + off, win.struts[i + 1], win.struts[i + 2] + off, win.struts[i + 3], 0.8, (x, y) => (solid(x, y) ? TRIM : 0));
      }
      const ry = Math.max(3, win.roof - 3);
      for (let s = 0; s < 3; s++) L.rect(cx - W * (0.1 + s * 0.08), ry - s * 2, cx + W * (0.1 + s * 0.08), ry - s * 2 + 1, (x, y) => (solid(x, y) ? TRIM : 0));
      break;
    }
    case 'hex': {
      // The wall already has hexagonal cells. Keep the frames in smooth white enamel.
      for (let i = 0; i < win.struts.length; i += 4)
        L.line(win.struts[i], win.struts[i + 1], win.struts[i + 2], win.struts[i + 3], 2, R[3], true);
      break;
    }
  }
}


export interface CockpitView {
  race: number;
  cls: number;
  speed: number;
  top: number;
  hull: number;
  hullMax: number;
  shield: number;
  shieldMax: number;
  boost: number;
  time: number;
  /**
   * The target. Past the label, range and her hull and shield (0..1): the ship herself (a new one wipes the TGT
   * page in; her death is a KILL), her class (the TGT page names it first), her model and how she is seen (aspect: her heading off the line of sight, 0
   * her tail to the eye; her bank), how fast the range closes, her role's colour, what can be done with her,
   * and her shield's live ripples (bearing off her nose, age, in pairs).
   */
  target: {
    label: string; dist: number; hull: number; shield: number;
    ref?: { alive: boolean }; cls?: number; model?: StackModel; aspect?: number; roll?: number; closing?: number; colour?: number;
    state?: 'locking' | 'lock' | 'board' | 'derelict' | ''; ripples?: { n: number; at: Float32Array };
  } | null;
  /** Nearby contacts in the ship's frame: r = metres to starboard, f = metres ahead. */
  blips: { r: number; f: number; c: number }[];
  /** Radar range (world units). */
  range: number;
  /** The sector map for the nav screen (the HUD minimap's image, blips and pilot). */
  map: { img: Uint32Array; size: number; px: number; py: number; blips: { x: number; y: number; color: number }[] } | null;
  /** Current turning rate, -1..1 (positive = turning right). Drives the parallax between depth layers and the stick. */
  turn?: number;
  /** Current thrust, -1..1. Nudges the throttle and settles the near layers back under hard thrust. */
  thrust?: number;
  /** Bank angle in radians. The painted interior sways a pixel or two with it; from the 3D seat (`head`) it does not: the view itself banks with the hull, and the frame is fixed to her. */
  roll?: number;
  /**
   * The seat in real 3D (game/seat.ts, docs/views-3d.md): the head off its rest along the view's right, up
   * and forward, as fractions of the distance to the window frame; the view's field of view; and how far
   * round to the right the sun stands (-1..1), which lights one side of every strut. With it the struts
   * are drawn in depth. `bow`: keep the painted bow, out beyond the frame (a hull too small for its real
   * one to be worth drawing: SeatView.ownHull); otherwise it is left out, the real one being under the glass.
   */
  head?: { x: number; y: number; z: number; fov: number; sun: number; bow: boolean };

  // ---- the live dash (docs/dashboards.md). Everything below may be left out: a still with none of it draws quiet screens.
  /** Seconds since the last frame (0 or missing: a still, and nothing that keeps time moves on: cockpit/fx.ts). */
  dt?: number;
  /** The music's beat now, and whether WORLD PULSE is on (off, beat lamps are simply lit). */
  beat?: number;
  pulse?: boolean;
  /** Her compass heading (radians, 0 north, clockwise). */
  heading?: number;
  /** The speed commanded: top speed x forward thrust x the boost's push. */
  set?: number;
  /** The turn asked for, -1..1. */
  steer?: number;
  /** The trigger is held; the aim lies inside the nose guns' arc; that arc's half-angle (radians, 0 on a warship). */
  firing?: boolean;
  inArc?: boolean;
  arc?: number;
  /** Each nose gun: its weapon, its pace (sixteenths between shots, world.ts fixedPace) and the first line it may fire on again (Pilot.slotNext). */
  guns?: { weapon: number; pace: number; next: number }[];
  /** The music's sixteenth now (beat x 4), the grid the guns' lines are on. */
  line?: number;
  /** The missile rack: missiles a launch, reload done (0..1), a launch order standing (null: no rack). */
  rack?: { n: number; reload: number; queued: boolean } | null;
  /** The lock: how far it has built (0..1), whether something is being locked, whether it is complete. */
  lock?: { t: number; on: boolean; done: boolean };
  /** Missiles coming for her: how many, and each one's place and way in her frame (right, ahead, and their speeds), four to a missile. */
  incoming?: { n: number; at: Float32Array };
  /** Her shield's live ripples: bearing off the nose (radians) and age (s), in pairs. */
  shieldHits?: { n: number; at: Float32Array };
  /** Her hull's last four hits (Ship.hullHits: bearing, world time), how many in all, and the world time now. */
  hullHits?: { ring: Float32Array; n: number; now: number };
  /** Her systems that are down (Ship.down). */
  down?: readonly string[];
  /** Her own model (the SHIP and DMG pages draw its footprint). */
  model?: StackModel;
  /** The nearest hostile when nothing is targeted: its bearing off the nose (radians) and range. */
  nearest?: { b: number; d: number } | null;
  /** A warship's guns, at the helm: battery, reload (0..1), the colour of the friend working it (0: the helm's), out of action. */
  mounts?: { battery: number; reload: number; colour: number; down: boolean }[];
  /** A carrier's or dreadnought's fighter wing: how many are out of how many, seconds to the next launch, the bay down. */
  wing?: { out: number; size: number; cd: number; down: boolean } | null;
  /** A voice on the comm: the portrait's key (portraits.ts CONTACT_LOOKS; '' for none), the name and colour, the line, how much of it is out. */
  comm?: { face: string; name: string; color: number; text: string; chars: number; hide?: boolean; /** A recording: the face shows fuzzy, with a RECORDING tag (ui/recordingFx.ts). */ rec?: boolean } | null;
  /** The feed's last lines (the idle COM page). */
  feed?: readonly { text: string; color: number; age: number }[];
  /** The hold: units of each good, its size, where the tracked job goes. */
  cargo?: { units: readonly number[]; cap: number; dest: string } | null;
  /** Warp fuel. */
  fuel?: { n: number; max: number };
  /** The warp drive at work: its phase (1 aligning, 2 charging, 3 in warp, 4 arriving), how far through (0..1), and a hostile holding it. */
  warp?: { phase: number; f: number; massLock: boolean } | null;
  /** The race's special: what it is doing and how far (hud.ts). */
  special?: { name: string; state: 'charge' | 'active' | 'recharge' | 'ready'; frac: number; flash: number } | null;
  /** An autopilot has the helm (docking, boarding, the drives, a descent). */
  auto?: boolean;
  /** Seconds since she last left port (or came back from a loss): a Dreyne dash's mission clock. */
  mission?: number;
  /** The lamps' signals (cockpit/sig.ts), one byte each. */
  sig?: Uint8Array;
}

interface TurretSightStatus { reload: number; phase: number }

/** Show the first firing line the mount can reach once its reload is up. */
export function turretSightStatus(m: Mount | null, beat: number): TurretSightStatus | undefined {
  if (!m) return undefined;
  const cd = Math.max(0, m.cd), spacing = mountFireBeats(m);
  const reload = Math.max(0, 1 - cd / mountReload(m));
  const next = Math.ceil((beat + cd * BPM / 60) / spacing) * spacing;
  const phase = Math.max(0, 1 - (next - beat) / spacing);
  return { reload, phase };
}

/**
 * A gunner's sight, over the view from their turret: a thin ring on the view's axis with four ticks (it
 * opens a little as the guns kick), and a dot where the aim is. Blended, so the target shows through.
 */
export function drawTurretSight(fb: FrameBuffer, color: number, u: number, v: number, recoil: number, status?: TurretSightStatus): void {
  const W = fb.width, H = fb.height, out = fb.color;
  const cx = W >> 1, cy = H >> 1, r = Math.round(H * (0.055 + 0.012 * recoil));
  const put = (x: number, y: number, a: number, c = color): void => {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < W && y < H) out[y * W + x] = mix(out[y * W + x], c, a);
  };
  for (let k = 0; k < 96; k++) { const a = (k / 96) * 6.2832; if (k % 12 > 1) put(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.55); }
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let t = r + 2; t < r + 7; t++) put(cx + dx * t, cy + dy * t, 0.7);
  const ax = cx + u * W * 0.5, ay = cy + v * H * 0.5;
  put(ax, ay, 0.9); put(ax - 1, ay, 0.5); put(ax + 1, ay, 0.5); put(ax, ay - 1, 0.5); put(ax, ay + 1, 0.5);
  if (status) {
    const half = Math.max(6, Math.round(r * 0.65)), y = cy + r + 10, ink = hex(0x091019);
    const fill = Math.round((2 * half + 1) * status.reload);
    for (let x = -half; x <= half; x++) {
      put(cx + x, y, 0.7, ink);
      put(cx + x, y + 1, 0.55, ink);
      put(cx + x, y, x + half < fill ? 0.9 : 0.18);
    }
    // Four pips count into the next firing line while the bar shows the cooldown itself.
    for (let i = 0; i < 4; i++) {
      const x = cx + 4 * i - 7;
      for (let k = 0; k < 2; k++) {
        put(x + k, y + 4, 0.7, ink);
        put(x + k, y + 4, status.phase >= (i + 1) * 0.24 ? 0.9 : 0.2);
      }
    }
  }
}

const OFF_X = new Int32Array(3), OFF_Y = new Int32Array(3);

/**
 * Draw the interior over the finished frame. `alpha` (0..1) fades it in with an
 * ordered dither as the camera settles into the seat. The three depth layers are
 * composited with small integer offsets so the far frame, the consoles and the near
 * seat and controls shift against each other (parallax).
 */
export function drawCockpit(fb: FrameBuffer, v: CockpitView, alpha: number): void {
  clearScreens();
  if (alpha <= 0) return;
  const W = fb.width, H = fb.height, out = fb.color;
  const b = build(v.race, v.cls, W, H, !!v.head, v.head ? v.head.bow : true);
  // The live dash (docs/dashboards.md): this seat's pages, what changed since the last frame, one more picture
  // may be rendered; the glass's cracks go under the frame.
  dashSeat(v.cls, isBridge(v.cls), W < 340, isBridge(v.cls) && scopeRight(v.race));
  if (alpha >= 1) {
    tickPages(v.dt ?? 0);
    trackFx(v, W, H);
    pictureFrame();
    if (fx.crackN) cracks(fb);
  }
  if (b.frame && v.head) drawFrame3d(fb, b.frame, v.head.x, v.head.y, v.head.z, v.head.fov, v.head.sun, alpha);
  if (alpha < 1 && !v.head) {
    const px = b.px;
    for (let y = 0; y < H; y++) {
      const row = (y & 3) << 2;
      for (let x = 0, i = y * W; x < W; x++, i++) if (px[i] && BAYER4[row | (x & 3)] < alpha) out[i] = px[i];
    }
    return; // instruments come on once the frame is solid
  }
  const turn = Math.max(-1, Math.min(1, v.turn ?? 0)), thrust = Math.max(-1, Math.min(1, v.thrust ?? 0)), roll = v.head ? 0 : Math.max(-0.4, Math.min(0.4, v.roll ?? 0));
  const breath = Math.sin(v.time * 0.6) > 0.4 ? 1 : 0;
  OFF_X[0] = Math.round(-turn * 1.5 + roll * 1.5); OFF_Y[0] = 0;
  OFF_X[1] = Math.round(turn * 0.7 + roll * 3); OFF_Y[1] = Math.round(thrust * 0.5);
  OFF_X[2] = Math.round(turn * 2.5 + roll * 4.5); OFF_Y[2] = Math.round(thrust * 1.2 + breath);
  const FW = W + MARGIN * 2;
  const console = b.console, head = v.head;
  if (head && console) {
    OFF_X[0] = OFF_Y[0] = 0;
    // Animated bridge crew still clip behind the near furniture.
    placed(W / 2, H * 0.85, NEAR_DEPTH, W, H, head.x, head.y, head.z, head.fov, PLACE);
    OFF_X[2] = PLACE.x - Math.round(W / 2);
    OFF_Y[2] = PLACE.y - Math.round(H * 0.85) + breath;
  }
  for (let l = 0; l < (console ? 1 : 3); l++) {
    const px = b.layers[l].px, runs = b.layers[l].runs, ox = OFF_X[l], oy = OFF_Y[l];
    for (let r = 0; r < runs.length; r += 3) {
      const y = runs[r] - MARGIN + oy;
      if (y < 0 || y >= H) continue;
      const d0 = Math.max(0, runs[r + 1] - MARGIN + ox), d1 = Math.min(W, runs[r + 2] - MARGIN + ox);
      for (let x = d0, src = runs[r] * FW + (d0 - ox + MARGIN), dst = y * W + d0; x < d1; x++, dst++, src++) {
        if (alpha === 1 || BAYER4[((y & 3) << 2) | (x & 3)] < alpha) out[dst] = px[src];
      }
    }
  }
  if (head && console) {
    const { x, y, z, fov, sun } = head;
    if (x === 0 && y === 0 && z === 0) {
      drawConsolePlane(fb, console.base, BASE_DEPTH, x, y, z, fov, alpha);
      drawConsolePlane(fb, b.layers[1], CONSOLE_DEPTH, x, y, z, fov, alpha);
      drawConsolePlane(fb, b.layers[2], NEAR_DEPTH, x, y, z, fov, alpha, breath);
    } else {
      // Put the nearer surfaces down first so hidden deck pixels and console sides do less work.
      drawConsolePlane(fb, b.layers[2], NEAR_DEPTH, x, y, z, fov, alpha, breath);
      if (console.nearSides) drawFrame3d(fb, console.nearSides, x, y, z, fov, sun, alpha);
      drawConsolePlane(fb, b.layers[1], CONSOLE_DEPTH, x, y, z, fov, alpha);
      drawFrame3d(fb, console.sides, x, y, z, fov, sun, alpha);
      drawConsolePlane(fb, console.base, BASE_DEPTH, x, y, z, fov, alpha);
    }
  }
  if (alpha < 1) return;
  // Keep the glyphs at their native pixel size while their centres follow the console face.
  if (head) for (const r of b.riders) {
    placed(r.x, r.y, r.g, W, H, head.x, head.y, head.z, head.fov, PLACE);
    r.it.x = PLACE.x - (r.dx ?? 0) - OFF_X[r.it.layer];
    r.it.y = PLACE.y - (r.dy ?? 0) - OFF_Y[r.it.layer] + (r.it.layer === 2 ? breath : 0);
  }
  drawLive(fb, v, b, STYLES[v.race] ?? STYLES[0], OFF_X, OFF_Y);
}
const PLACE = { x: 0, y: 0 };

/** Cracks across the glass (cockpit/fx.ts): each a star of thin pale lines, a kink in each; drawn before the frame, which covers them. */
export function cracks(fb: FrameBuffer): void {
  const W = fb.width, H = fb.height, out = fb.color, pale = hex(0xe8f0ff);
  const blend = (x: number, y: number, t: number): void => {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < W && y < H) out[y * W + x] = mix(out[y * W + x], pale, t);
  };
  for (let c = 0; c < fx.crackN; c++) {
    const cx = fx.cracks[c * 3] * W, cy = fx.cracks[c * 3 + 1] * H, seed = fx.cracks[c * 3 + 2];
    const arms = 4 + Math.floor(h32(seed, 1) * 3);
    for (let a = 0; a < arms; a++) {
      let ang = (a / arms) * 6.283 + h32(seed, a + 2) * 0.8, x = cx, y = cy;
      const len = H * (0.03 + 0.05 * h32(seed, a + 9)), kink = 0.3 + 0.4 * h32(seed, a + 17);
      for (let d = 0; d < len; d++) {
        if (d === Math.round(len * kink)) ang += (h32(seed, a + 23) - 0.5) * 1.2;
        x += Math.cos(ang); y += Math.sin(ang);
        blend(x, y, 0.45 * (1 - d / len) + 0.1);
      }
    }
    blend(cx, cy, 0.7); blend(cx + 1, cy, 0.4); blend(cx, cy + 1, 0.4);
  }
}
