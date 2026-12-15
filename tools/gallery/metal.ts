/**
 * Gallery: ships in stock paint, GOLD and CHROME side by side, in flight against a sector's sky:
 * every race's fighter and a few capital classes, in the isometric and chase views, once as the
 * glint sweeps the hulls and once between sweeps.
 *
 *   npx rolldown tools/gallery/metal.ts --file .gallery/metal.mjs --platform node && node .gallery/metal.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { saveManifest, savePng, type Shot } from './common';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { Backdrop } from '../../src/render/backdrop';
import { SunFx } from '../../src/render/sun';
import { StackRenderer, makeInstance } from '../../src/render/stack';
import { addVoxelFile, voxelModelFinish, voxelSize } from '../../src/game/shipModels';
import { CameraRig, type Followed } from '../../src/game/cameraRig';
import { CLASSES, C_CRUISER, C_DESTROYER, C_DREADNOUGHT, C_FIGHTER, C_FREIGHTER, C_TRANSPORT, RACES, modelId } from '../../src/game/races';
import { FINISH_NAMES } from '../../src/render/metal';
import { SECTORS } from '../../src/world/sector';
import { World } from '../../src/game/world';
import { buildModels } from '../../src/game/models';
import { DockMenu, beginUi } from '../../src/ui/menus';
import { FIN_GOLD } from '../../src/render/metal';

const W = 480, H = 270;
const fb = new FrameBuffer();
fb.resize(W, H);
const cam = new Camera();
const stacks = new StackRenderer(fb, cam);
const shots: Shot[] = [];

const ONLY = process.argv[2] ?? '';
const SETS: [number, number][] = [
  ...RACES.map((_, r) => [r, C_FIGHTER] as [number, number]),
  [0, C_FREIGHTER], [0, C_DREADNOUGHT], [2, C_CRUISER], [3, C_DESTROYER], [6, C_DREADNOUGHT],
];
/** World clock moments: as the sweep crosses the hulls (all three share a phase), and between sweeps. */
const MOMENTS: [number, string][] = [[0.45, 'sweep'], [2.6, 'still']];

for (const [race, cls] of SETS) {
  const id = modelId(race, cls);
  if (ONLY && !id.includes(ONLY)) continue;
  addVoxelFile(readFileSync(`public/models/${id}.json`, 'utf8'));
  const def = SECTORS[race % 5];
  const sky = new Backdrop(def.sky.seed, def.sun, def.sky.hues);
  const sun = new SunFx(race % 5, sky);
  stacks.setSun(def.sun.travel[0], def.sun.travel[1], def.sun.travel[2]);
  stacks.light = def.sun.light;
  const len = CLASSES[cls].length, [, l] = voxelSize(id)!;
  const heading = 0.6, gap = Math.max(26, len * 0.6);
  // Stock, gold and chrome abreast, flying the same way; ids 89 apart so the glint is in step on all three.
  const ships = [0, 1, 2].map((fin) => {
    const inst = makeInstance(voxelModelFinish(id, fin)!, 89 * (fin + 1));
    inst.scale = len / l;
    inst.yaw = heading;
    const side = (fin - 1) * gap;
    inst.x = 8000 + Math.cos(heading) * side;
    inst.y = 8000 - Math.sin(heading) * side;
    return inst;
  });
  // (The chase view cannot fit three dreadnoughts abreast: the long hulls are shown from above only.)
  for (const [mode, view] of ([[1, 'iso'], [2, 'third']] as [number, string][]).filter(([m]) => m === 1 || len <= 250)) {
    // Framed as for a pilot flying the middle ship (the rig pulls back for a bigger one).
    const lead: Followed = { x: 8000, y: 8000, z: 0, vx: Math.sin(heading) * 60, vy: Math.cos(heading) * 60, heading, length: len * (mode === 2 ? 1 : 1.6) };
    const rig = new CameraRig(lead);
    rig.setMode(mode);
    for (let i = 0; i < 240; i++) cam.set(rig.update(1 / 60, lead, H));
    cam.update(W, H);
    for (const [t, moment] of MOMENTS) {
      stacks.time = t;
      fb.beginFrame();
      sky.begin(cam);
      sky.drawSky(fb, cam);
      sky.drawStars(fb, cam, 1.5);
      sun.drawBody(fb, cam, 1.5);
      for (const s of ships) if (stacks.visible(s)) stacks.draw(s);
      sun.drawGlare(fb, cam, 1.5);
      const name = `${id}_${view}_${moment}`;
      savePng('metal', name, fb.color, W, H, 2);
      // A close crop of the middle of the frame, for looking at the metal pixel by pixel (not judged).
      const cw = 160, ch = 90, crop = new Uint32Array(cw * ch);
      let n = 0, mx = 0, my = 0;
      fb.ids.forEach((v, i) => { if (v === ships[1].id) { n++; mx += i % W; my += (i / W) | 0; } });
      const x0 = Math.max(0, Math.min(W - cw, Math.round(n ? mx / n - cw / 2 : 0))), y0 = Math.max(0, Math.min(H - ch, Math.round(n ? my / n - ch / 2 : 0)));
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) crop[y * cw + x] = fb.color[(y + y0) * W + x + x0];
      savePng('metal/close', name, crop, cw, ch, 5);
      shots.push({
        name,
        what: `Three ${RACES[race].name.toLowerCase()} ${CLASSES[cls].name.toLowerCase()} spaceships flying abreast in a pixel-art space game: ${FINISH_NAMES.map((f) => f.toLowerCase()).join(', ')} (left to right as they fly). The gold one must look like polished gold metal and the chrome one like polished chrome, not flat yellow or grey paint${moment === 'sweep' ? '; a band of light is sweeping across the metal hulls' : ''}.`,
        tags: { race: RACES[race].key, cls: CLASSES[cls].key, view, moment },
      });
    }
  }
}
// The shipyard office's counter, the pilot's hull painted gold: the PAINT row under BUY HULL.
if (!ONLY || ONLY === 'yard') {
  for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));
  const world = new World(buildModels(), stacks);
  const st = world.stations.find((s) => s.def.yard.length)!;
  world.local.credits = 90000;
  world.paintHull(world.local, FIN_GOLD);
  const menu = new DockMenu();
  menu.view = 'panel';
  menu.tab = 1;
  menu.sel = 4;
  const drawPanel = () => {
    for (let i = 0; i < 20; i++) {
      stacks.time = i / 30;
      fb.beginFrame();
      beginUi({ x: -100, y: -100, click: false });
      menu.draw(fb, world, st, stacks, 1 / 30);
    }
  };
  drawPanel();
  savePng('metal', 'yard_panel', fb.color, W, H, 2);
  shots.push({ name: 'yard_panel', what: 'A shipyard counter in a pixel-art space game: hulls for sale, a turntable preview of a gold-plated hull, and PAINT buttons (GOLD, CHROME, STOCK PAINT) with prices.', tags: { race: 'ui', cls: 'yard', view: 'menu', moment: 'still' } });
  menu.tab = 7;
  menu.sel = 2;
  world.local.ship.setUpgrades([1, 2, 0, 3]);
  drawPanel();
  savePng('metal', 'upgrades_panel', fb.color, W, H, 2);
  shots.push({ name: 'upgrades_panel', what: 'A shipyard upgrades counter with four systems, current and next stats, and prices for the next Mk.', tags: { race: 'ui', cls: 'upgrades', view: 'menu', moment: 'still' } });
  world.buyShip(world.local, world.local.ship.race, C_TRANSPORT);
  world.local.ship.setUpgrades([1, 0, 0, 0, 2]);
  menu.sel = 4;
  drawPanel();
  savePng('metal', 'upgrades_turrets', fb.color, W, H, 2);
  shots.push({ name: 'upgrades_turrets', what: 'A shipyard upgrades counter on a transport with five systems, the fifth AUTO TURRETS at MK II with its guns, damage, reach and aim.', tags: { race: 'ui', cls: 'upgrades', view: 'menu', moment: 'still' } });
}
saveManifest('metal', shots);
console.log(`gallery/metal: ${shots.length} pictures`);
