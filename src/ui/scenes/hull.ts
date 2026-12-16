/**
 * The pilot's own ship in a port scene: parked on the concourse's pad (fitted to it), up on the
 * repair bay's lift at true scale beside the people, or a capital hull moored outside the bay's
 * window. One fixed three-quarter view, so the scenes can size and place the hull before drawing.
 */
import type { FrameBuffer } from '../../render/framebuffer';
import type { Camera } from '../../render/camera';
import { makeInstance, type StackRenderer } from '../../render/stack';
import { outlinePass } from '../../render/post';
import { CLASSES, modelId } from '../../game/races';
import { voxelModel, voxelSize } from '../../game/shipModels';
import type { ShipView } from './stage';

const YAW = 1.12, PITCH = 0.36;

/** Classes from this one up are capital ships: too big for any room. */
export const FIRST_CAPITAL = CLASSES.findIndex((c) => c.key === 'frigate');

/**
 * How big the hull looks in the fixed view: across and tall in model texels, and metres per
 * texel (the class length over the model's length). Estimated from the class when the model
 * is not loaded.
 */
export function hullExtent(race: number, cls: number): { across: number; tall: number; mPerTex: number } {
  const len = CLASSES[cls]?.length ?? 20;
  const size = voxelSize(modelId(race, cls));
  const [wd, l, ht] = size ?? [len * 0.45, len, len * 0.25];
  const across = l * Math.sin(YAW) + wd * Math.cos(YAW);
  const tall = ht * Math.cos(PITCH) + (l * Math.cos(YAW) + wd * Math.sin(YAW)) * Math.sin(PITCH);
  return { across, tall, mPerTex: len / l };
}

/** What lay under a hull seen through a window (kept between frames, not reallocated). */
let under = new Uint32Array(0);

/** Per model: where its drawn box lies against the camera centre, per unit of zoom (x middle, y middle, y bottom), and its size (across, tall). */
const boxes = new Map<string, [number, number, number, number, number]>();

/**
 * Measure a model's drawn box once, at a zoom where all of it is on screen, and leave the
 * frame as it was. The view is orthographic, so the offsets scale with the zoom.
 */
function measure(fb: FrameBuffer, stacks: StackRenderer, cam: Camera, id: string, across: number, tall: number): [number, number, number, number, number] {
  const got = boxes.get(id);
  if (got) return got;
  const model = voxelModel(id)!;
  const W = fb.width, H = fb.height;
  const z = Math.min(1, (W * 0.6) / across, (H * 0.6) / tall);
  cam.set({ tx: 0, ty: 0, tz: 0, yaw: YAW, pitch: PITCH, fov: 0, zoom: z });
  cam.update(W, H);
  cam.cx = W >> 1; cam.cy = H >> 1;
  const c0 = fb.color.slice(), d0 = fb.depth.slice(), i0 = fb.ids.slice();
  fb.ids.fill(0);
  const inst = makeInstance(model, 65001), saved = stacks.camera;
  stacks.camera = cam;
  stacks.draw(inst);
  stacks.camera = saved;
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fb.ids[y * W + x] === 65001) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  fb.color.set(c0); fb.depth.set(d0); fb.ids.set(i0);
  const box: [number, number, number, number, number] = x1 < 0 ? [0, 0, tall / 2, across, tall]
    : [((x0 + x1) / 2 - (W >> 1)) / z, ((y0 + y1) / 2 - (H >> 1)) / z, (y1 + 1 - (H >> 1)) / z, (x1 + 1 - x0) / z, (y1 + 1 - y0) / z];
  boxes.set(id, box);
  return box;
}

/** Draw the hull of class `cls` built by `race` as `v` says. */
export function drawHull(fb: FrameBuffer, stacks: StackRenderer, cam: Camera, race: number, cls: number, v: ShipView): void {
  const id = modelId(race, cls);
  const model = voxelModel(id);
  if (!model) return;
  const { across, tall } = hullExtent(race, cls);
  const spot = v.spot;
  // At a set scale (or fitted to a window) the drawn hull is placed by its measured box: centred over the lift with
  // its keel on the spot's foot, or centred in the window.
  const box = v.zoom > 0 || v.fit ? measure(fb, stacks, cam, id, across, tall) : null;
  // Fitted to a window by her drawn outline; else at the set scale; else (the concourse) no bigger than three texels
  // a pixel, the keel a little up the pad.
  const zoom = v.fit && box ? v.fit * Math.min(spot.w / box[3], spot.h / box[4])
    : v.zoom > 0 ? v.zoom : Math.min(3, (spot.w * 0.92) / across, (spot.h * 1.7) / tall);
  cam.set({ tx: 0, ty: 0, tz: 0, yaw: YAW, pitch: PITCH, fov: 0, zoom });
  cam.update(fb.width, fb.height);
  cam.cx = Math.round(spot.x + spot.w / 2 - (box ? box[0] * zoom : 0));
  cam.cy = Math.round(box ? (v.clip ? spot.y + spot.h / 2 - box[1] * zoom : spot.y + spot.h - box[2] * zoom) : spot.y + spot.h * 0.6 - (tall * zoom) / 2);
  // Seen through a window: keep what lies outside it.
  const clip = v.clip;
  let keep: Uint32Array | null = null;
  if (clip) {
    if (under.length !== fb.color.length) under = new Uint32Array(fb.color.length);
    under.set(fb.color);
    keep = under;
  }
  const inst = makeInstance(model, 65001);
  inst.z = 0;
  const saved = stacks.camera;
  stacks.camera = cam;
  stacks.draw(inst);
  stacks.camera = saved;
  // Inked like everything else in the game, so the hull stands out from the bay.
  outlinePass(fb, cam);
  if (clip && keep) {
    const W = fb.width, H = fb.height, c = fb.color;
    const x0 = Math.max(0, clip.x), x1 = Math.min(W, clip.x + clip.w), y0 = Math.max(0, clip.y), y1 = Math.min(H, clip.y + clip.h);
    for (let y = 0; y < H; y++) {
      if (y < y0 || y >= y1) { c.set(keep.subarray(y * W, y * W + W), y * W); continue; }
      if (x0 > 0) c.set(keep.subarray(y * W, y * W + x0), y * W);
      if (x1 < W) c.set(keep.subarray(y * W + x1, y * W + W), y * W + x1);
      // An arched or shaped window: only through the glass.
      const m = v.mask;
      if (m && m.length === W * H) for (let i = y * W + x0; i < y * W + x1; i++) if (!m[i]) c[i] = keep[i];
    }
  }
}
