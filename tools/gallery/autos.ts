/**
 * Gallery: the auto turrets (docs/turrets.md) on a transport, a freighter, a frigate and a cruiser at MK II
 * (LEVEL=1..3 for another), in a close chase view from astern and above, and from the helm.
 * Writes gallery/autos/<hull>_<view>.png. `npm run gallery:autos`.
 */
import { readFileSync } from 'node:fs';
import { savePng } from './common';
import { addVoxelFile } from '../../src/game/shipModels';
import { VIEW_FIRST } from '../../src/game/cameraRig';
import { helm, mk, place, run, seatCam, seatFb, seatStacks } from './seats';

const W = 480, H = 270;
const HULLS: [string, number, number, string][] = [
  ['transport', 0, 2, 'helios_transport'], ['freighter', 0, 3, 'helios_freighter'],
  ['frigate', 0, 4, 'helios_frigate'], ['cruiser', 0, 6, 'helios_cruiser'],
];
for (const [, , , m] of HULLS) { try { addVoxelFile(readFileSync(`public/models/${m}.json`, 'utf8')); } catch { /* already loaded */ } }
const level = +(process.env.LEVEL ?? 2);
for (const [name, race, cls, model] of HULLS) {
  const ship = mk(race, cls, model, 1);
  ship.setUpgrades([0, 0, 0, 0, level]);
  place(ship, 0, 0, 0);
  // Chase: the hull filling the frame, seen from astern and above.
  const i = ship.inst;
  seatCam.set({ tx: i.x, ty: i.y, tz: i.z, yaw: i.yaw + Math.PI * 0.85, pitch: 0.7, fov: 0, zoom: 235 / ship.length });
  seatCam.update(W, H);
  seatFb.resize(W, H);
  seatFb.beginFrame();
  seatFb.color.fill(0xff211a15);
  seatStacks.draw(i);
  for (const m of [...ship.mounts, ...ship.autos]) if (m.inst) seatStacks.draw(m.inst);
  savePng('autos', `${name}_chase`, seatFb.color, W, H, 2);
  run({ name: `${name}_helm`, what: '', ship, me: helm, mode: VIEW_FIRST }, W, H);
  savePng('autos', `${name}_helm`, seatFb.color, W, H, 2);
}
console.log(`gallery/autos: ${HULLS.length * 2} pictures (MK ${level})`);
