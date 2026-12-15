/**
 * Razz's look and the walks between the port and the ship: the look picked on the opening's first
 * page dresses Razz everywhere and goes into the save (old saves keep today's look); the walks are
 * pictures only, so docking and launching with one end exactly where they do without it.
 *
 *   npm run test:story
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World, type Ship } from '../../src/game/world';
import type { SaveData } from '../../src/game/save';
import { Opening } from '../../src/ui/opening';
import { RACES } from '../../src/game/races';
import { RACE_LORE } from '../../src/game/raceLore';
import { RAZZ, RAZZ_TONES, razzLook, razzTone, setRazzLook, setRazzTone } from '../../src/ui/scenes/razz';
import { CONTACT_LOOKS } from '../../src/ui/portraits';
import { HUMAN_TONES, humanTone } from '../../src/ui/skinTones';
import { PortWalk, WALK_AGAIN, WALK_FIRST } from '../../src/ui/walkScene';
import { beginUi, hitAt } from '../../src/ui/menus';
import type { SceneContext } from '../../src/ui/baseScene';
import { INK } from '../../src/ui/scenes/kit';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };

const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
const DT = 1 / 60;
/** A key held down for one frame. */
const keys = (...k: string[]) => ({ pressed: (c: string) => k.includes(c) });
const none = keys();

// ---- the look ---------------------------------------------------------------------------------
console.log('The look:');
const today = { razz: { ...RAZZ }, portrait: { ...CONTACT_LOOKS.razz, extras: [...CONTACT_LOOKS.razz.extras] } };
check(razzLook === 'm', "a fresh start is today's look");
setRazzLook('f');
check(razzLook === 'f' && RAZZ.tee !== today.razz.tee && CONTACT_LOOKS.razz.hairStyle === 'long', 'the female look changes the figure and the portrait');
check(RAZZ.streak === today.razz.streak && RAZZ.hair === today.razz.hair, 'and keeps the teal streak and the hair colour (still Razz)');
setRazzLook(undefined);
check(razzLook === 'm' && JSON.stringify(RAZZ) === JSON.stringify(today.razz) && JSON.stringify(CONTACT_LOOKS.razz) === JSON.stringify(today.portrait), "no look (an old save) is exactly today's look");

// The skin tone: six to pick from, the old one the default, and it reaches the figure and the portrait.
check(razzTone === 3 && RAZZ_TONES[3] === 0xb07a52, "a fresh start has the old skin tone");
setRazzTone(5);
check(razzTone === 5 && RAZZ.skin !== today.razz.skin && CONTACT_LOOKS.razz.skin === RAZZ_TONES[5], 'a tone changes the figure and the portrait');
setRazzTone(99); check(razzTone === 3, 'a tone out of range falls back to the default');
setRazzTone(undefined);
check(RAZZ.skin === today.razz.skin && CONTACT_LOOKS.razz.skin === today.portrait.skin, 'no tone (an old save) is exactly the old skin');
{ const a = Array.from({ length: 200 }, (_, i) => humanTone(i)); check(new Set(a).size === HUMAN_TONES.length && a.every((t, i) => t === humanTone(i)), 'the humans in a crowd get every tone, and each keeps theirs'); }

// ---- the opening's first page -----------------------------------------------------------------
console.log("The opening's first page:");
{
  const op = new Opening();
  check(op.phase === 'look' && op.look === 'm', "a new game opens on the look page, today's look picked");
  op.draw(fb, stacks, DT);
  check(razzLook === 'm', 'drawing both cards leaves the look as it was');
  op.handle(keys('ArrowRight'), null);
  check(op.look === 'f' && op.phase === 'look', 'the arrow keys pick');
  op.handle(keys('ArrowLeft'), null); op.handle(keys('Digit2'), null);
  check(op.look === 'f', 'and so do the number keys');
  op.handle(none, 'op:look:m');
  check(op.look === 'm' && op.phase === 'look', 'a tap on the other card picks it');
  op.handle(keys('ArrowDown'), null);
  check(op.tone === 4 && razzTone === 4, 'down picks the next skin tone, and Razz wears it');
  op.handle(keys('KeyW'), null); op.handle(none, 'op:tone:1');
  check(op.tone === 1, 'up and a tap on a swatch pick too');
  op.pickTone(3);
  op.handle(none, 'op:look:m');
  check(op.phase === 'sleep' && razzLook === 'm', 'a tap on the picked card goes on into the cabin');
  const op2 = new Opening();
  op2.handle(keys('KeyD'), null);
  op2.handle(keys('Enter'), null);
  check(op2.phase === 'sleep' && razzLook === 'f', 'Enter goes on, as the picked look');
  const op3 = new Opening();
  op3.handle(keys('Escape'), null);
  check(op3.phase === 'ship' && razzLook === 'm', 'Esc skips to the ship page, as the picked look');
}

console.log("The opening's call:");
{
  const cases = [['m', 'Rasputin Vann?'], ['f', 'Rasputina Vann?']] as const;
  for (const [look, name] of cases) {
    const op = new Opening();
    op.pickLook(look);
    op.confirmLook();
    for (let i = 0; i < 15 * 60 && op.phase !== 'call'; i++) {
      op.update(DT);
      if (op.phase !== 'call' && op.waiting) op.advance();
    }
    op.advance();
    op.advance();
    // The call is longer than it was: step on until Telk reads the name, then until Razz answers.
    const step = (): void => { op.update(DT); op.advance(); };
    for (let i = 0; i < 400 && op['cur']?.text !== name; i++) step();
    const telk = op['cur'];
    for (let i = 0; i < 400 && !(op['cur']?.who === 'razz' && op['cur'] !== telk); i++) step();
    const razz = op['cur'];
    check(telk?.who === 'telk' && telk.text === name && razz?.who === 'razz' && razz.text.startsWith('Razz.'),
      'fullname_in_call: Telk reads ' + name + ' and Razz answers with look ' + look);
  }
  setRazzLook('m');
}

console.log('The race pages:');
{
  check(RACES.every((race, i) => {
    const lore = RACE_LORE[i];
    return !!lore?.background && !!lore.ships && !!lore.play && !!lore.tip
      && lore.factions.length === race.factions.length && lore.factions.every(Boolean);
  }), 'every race and faction has selection-screen copy');
  const op = new Opening();
  op.handle(keys('Escape'), null);
  beginUi({ x: -1, y: -1, click: false });
  op.draw(fb, stacks, DT);
  op.handle(keys('ArrowRight'), null);
  check(op.racePage === 1 && op.raceSel === 0, 'keyboard and gamepad right page within a race');
  op.handle({ ...none, wheel: -1 }, null);
  check(op.racePage === 0, 'the wheel pages backward');
  const more = hitAt(fb.width - 20, fb.height - 33);
  op.handle(none, more);
  check(more === 'op:lore:next' && op.racePage === 1, 'the next page is a touch and mouse hit region');
  op.handle(keys('ArrowDown'), null);
  check(op.racePage === 0 && op.raceSel === 1, 'choosing another race starts at the background');
  op.handle(keys('Enter'), null);
  check(op.step === 'hull', 'Enter still goes to the hull step');
}

// ---- in the save ------------------------------------------------------------------------------
console.log('In the save:');
{
  const w = new World(models, stacks);
  w.local.razzLook = 'f';
  const saved = JSON.parse(JSON.stringify(w.saveState())) as SaveData;
  check(saved.razzLook === 'f', 'the save holds the look');
  const w2 = new World(models, stacks);
  w2.loadState(saved);
  check(w2.local.razzLook === 'f', 'and loads it back');
  const old = { ...saved };
  delete old.razzLook;
  const w3 = new World(models, stacks);
  w3.loadState(old);
  check(w3.local.razzLook === undefined, "an old save has no look (today's)");
  check(!('razzLook' in new World(models, stacks).saveState()), "a game in today's look saves as it always did");
  check(!('razzTone' in new World(models, stacks).saveState()), "and in the default skin tone");
  w.local.razzTone = 5;
  const st = JSON.parse(JSON.stringify(w.saveState())) as SaveData;
  const w4 = new World(models, stacks);
  w4.loadState(st);
  check(st.razzTone === 5 && w4.local.razzTone === 5, 'the save holds the skin tone and loads it back');
  const old2 = { ...st };
  delete old2.razzTone;
  const w5 = new World(models, stacks);
  w5.loadState(old2);
  check(w5.local.razzTone === undefined, 'an old save has no tone (the default)');
}

// ---- the walks ----------------------------------------------------------------------------------
console.log('The walks:');
{
  const ctx: SceneContext = { kind: 'station', type: 0, race: 0, seed: 5, name: 'TEST', services: ['launch'], hull: { race: 0, cls: 1 } };
  const planet: SceneContext = { ...ctx, kind: 'planet', planetKind: 'ocean', atmo: 0x6ab0ff };
  for (const c of [ctx, planet]) for (const dir of ['arrive', 'depart', 'starter'] as const) {
    const w = new PortWalk(c, dir, WALK_FIRST);
    fb.color.fill(0xff336699);
    let frames = 0;
    for (; frames < 600 && !w.done; frames++) { beginUi({ x: -100, y: -100, click: false }); w.handle(none, null); w.update(DT); w.draw(fb, stacks); }
    const dark = fb.color.reduce((n, v) => n + (v === INK ? 1 : 0), 0) / fb.color.length;
    check(w.done && Math.abs(frames * DT - WALK_FIRST) < 0.05, `${c.kind} ${dir}: plays for its ${WALK_FIRST} seconds and ends`);
    check(dir === 'arrive' ? dark < 0.5 : dark > 0.6, `${c.kind} ${dir}: ${dir === 'arrive' ? 'ends on the dock for the concourse to dissolve over' : 'ends dark for the flight view to dissolve in'}`);
  }
  check(WALK_AGAIN < WALK_FIRST, 'quicker on a repeat visit');
  for (const k of ['Enter', 'Escape', 'Space']) {
    const w = new PortWalk(ctx, 'arrive', WALK_FIRST);
    w.update(DT); w.handle(keys(k), null);
    check(w.done, `${k} skips the walk`);
  }
  const w = new PortWalk(ctx, 'depart', WALK_FIRST);
  w.handle(none, 'walk');
  check(w.done, 'so does a tap');
}

// ---- docking and launching end where they always did -------------------------------------------
console.log('Docking and launching with a walk:');
{
  const put = (s: Ship, x: number, y: number): void => { s.x = x; s.y = y; s.heading = 0; s.vx = s.vy = 0; s.angVel = 0; };
  /** Two worlds alike; in one, Razz walks (the world running on under it) before the next step. */
  const pair = (): World[] => [new World(models, stacks), new World(models, stacks)];
  const tick = (w: World, n: number): void => { for (let i = 0; i < n; i++) { w.control(w.local, { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false }); w.update(DT); } };
  const same = (a: World, b: World, what: string): void => {
    const p = a.local, q = b.local;
    check(p.docked?.index === q.docked?.index && p.dockSeq.phase === q.dockSeq.phase && p.berthed === q.berthed
      && Math.hypot(p.ship.x - q.ship.x, p.ship.y - q.ship.y) < 1, what);
  };
  const [a, b] = pair();
  const st = a.stations.find((s) => !s.planet && !s.hidden)!;
  for (const w of [a, b]) {
    const s = w.stations[a.stations.indexOf(st)];
    put(w.local.ship, s.x + s.dockRange - 30, s.y);
    tick(w, 10);
    w.beginDock(w.local, s);
    for (let i = 0; i < 3000 && !w.local.dockedEvent; i++) tick(w, 1);
  }
  check(!!a.local.docked && !!a.local.dockedEvent && !!b.local.docked, 'both dock (the base would open)');
  // World a: the arrive walk plays over the opening base while the world runs on.
  a.local.dockedEvent = null; b.local.dockedEvent = null;
  const ctx: SceneContext = { kind: 'station', type: st.def.type, race: st.def.race, seed: 5, name: st.def.name, services: ['launch'], hull: { race: a.local.ship.race, cls: a.local.ship.cls } };
  const walkIn = new PortWalk(ctx, 'arrive', WALK_FIRST);
  let n = 0;
  for (; !walkIn.done; n++) { walkIn.update(DT); tick(a, 1); }
  tick(b, n);
  same(a, b, 'after the walk in, Razz is docked exactly as without it');
  // LAUNCH: a walks out and then undocks; b undocks at once and waits out the same time after.
  const walkOut = new PortWalk(ctx, 'depart', WALK_AGAIN);
  for (n = 0; !walkOut.done; n++) { walkOut.update(DT); tick(a, 1); }
  check(!!a.local.docked, 'walking out, the ship is still clamped');
  tick(b, n);
  a.undock(a.local); b.undock(b.local);
  same(a, b, 'then the launch starts exactly as without the walk');
  tick(a, 240); tick(b, 240);
  same(a, b, 'and lifts off the same way');
  check(!a.local.docked && !a.local.berthed, 'and is out in space');
}

setRazzLook('m');
if (failures) { console.error(`${failures} FAILED`); process.exit(1); }
console.log("OK: Razz's look and the walks.");
