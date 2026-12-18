/**
 * Touch, pads and phone screens (docs/mobile-plan.md, phases 0-2), headless: synthesized pointer
 * events go through the real Input (core/input.ts) into the touch flight controls (core/touch.ts),
 * and are checked against the Controls and actions they should produce: the stick's heading and
 * throttle, braking, aim and fire, the buttons as keys, gestures to maneuvers, pinch and twist;
 * then game controllers, the phone keyboard, the turn-your-phone rule, and a fold or unfold; then on
 * foot aboard a ship, by touch and by pad: walking and running, aim and fire, USE and the hacking pads, MENU.
 *
 *   npm run test:touch
 */
import { Input } from '../../src/core/input';
import { readdirSync, readFileSync } from 'node:fs';
import { AIM_GAIN, TOUCH_KEYS, TouchPad, deckColumn, deckTouch, touchKeys, type TouchFrame } from '../../src/core/touch';
import { PAD_HOLD, PAD_RUN, PadReader, deckPad, type PadFrame, type PadLike } from '../../src/core/gamepad';
import { Boarding, FOOT_REST } from '../../src/game/boarding';
import { TILE } from '../../src/game/boardingDeck';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { World } from '../../src/game/world';
import { D_ACE, D_HARD } from '../../src/game/difficulty';
import { saveWorld } from '../../src/game/save';
import { SCENARIOS, scenarioByKey, startCombatTest } from '../../src/game/scenarios';
import { GameMenu, type MenuOptions } from '../../src/ui/gameMenu';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { BRAKE_ANGLE, DOUBLE_GAP, askToTurn, assistAim, fitScale, flickManeuver, noseError, pointToFly } from '../../src/core/controls';

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };
const near = (a: number, b: number, eps = 1e-3): boolean => Math.abs(a - b) <= eps;

// ---- a page, as far as Input needs one ------------------------------------------------------
type Fn = (e: unknown) => void;
class Target {
  ls = new Map<string, Fn[]>();
  style: Record<string, string> = {};
  value = '';
  addEventListener(t: string, f: Fn): void { this.ls.set(t, [...(this.ls.get(t) ?? []), f]); }
  removeEventListener(): void { /* not needed */ }
  emit(t: string, e: unknown): void { for (const f of this.ls.get(t) ?? []) f(e); }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } { return { left: 0, top: 0, width: 800, height: 400 }; }
  focus(): void { doc.activeElement = this; }
  blur(): void { if (doc.activeElement === this) doc.activeElement = null; }
  setAttribute(): void { /* not needed */ }
  remove(): void { /* not needed */ }
}
const win = new Target();
const doc = { activeElement: null as Target | null, body: { appendChild: (_: unknown): void => { /* the field */ } }, createElement: (): Target => field };
const field = new Target();
Object.assign(win, { innerHeight: 400, visualViewport: { height: 200 } });
(globalThis as unknown as Record<string, unknown>).window = win;
(globalThis as unknown as Record<string, unknown>).document = doc;

const canvas = new Target();
const input = new Input(canvas as unknown as HTMLElement);
// The framebuffer is half the CSS size here (800 x 400 CSS pixels, 400 x 200 game pixels).
input.fbScale = 0.5;
const pad = new TouchPad();
pad.live = true;
// (The cockpit's screens: none on the frame until a case puts some there.)
pad.screens = new Int16Array(8);
input.touch = pad;
let hitBand = -1;
pad.hit = (_x, y) => hitBand >= 0 && y >= hitBand;
pad.layout(400, 200, { lefty: false, chat: true, context: 'DOCK', contextY: 148 });

/** A finger, in game pixels and milliseconds. */
const finger = (kind: 'down' | 'move' | 'up', id: number, x: number, y: number, ms: number): void => {
  const target = kind === 'down' ? canvas : win;
  target.emit(`pointer${kind}`, { pointerType: 'touch', pointerId: id, clientX: x / 0.5, clientY: y / 0.5, timeStamp: ms, preventDefault: () => {} });
};
const R = pad.stickR;
/** The frame's Controls part that comes from the stick, with the ship's nose straight up the screen. */
const fly = (f: TouchFrame): { steer: number; thrust: number } | null => f.stick && pointToFly(noseError(f.stick.x, f.stick.y, -Math.PI / 2, -Math.PI / 2 + 0.3), f.stick.push);

console.log('the stick: point to fly');
finger('down', 1, 60, 120, 0);
finger('move', 1, 60, 120 - R, 400);
let f = pad.frame();
let c = fly(f);
check(!!c && near(c.steer, 0) && near(c.thrust, 1), `pushed full up (the nose's way): straight ahead, full throttle (${JSON.stringify(c)})`);
finger('move', 1, 60 + R, 120, 500);
c = fly(pad.frame());
check(!!c && c.steer === 1 && c.thrust > 0 && c.thrust < 1, `pushed right: hard to starboard, easing the throttle (${JSON.stringify(c)})`);
finger('move', 1, 60 - R * 0.5, 120, 600);
f = pad.frame();
c = fly(f);
check(!!f.stick && near(f.stick.push, (0.5 - 0.15) / 0.85) && !!c && c.steer === -1, 'half pushed left: to port, at part throttle');
finger('move', 1, 60, 120 + R, 700);
c = fly(pad.frame());
check(!!c && c.steer === 0 && near(c.thrust, -0.6), `pulled back behind the nose: brakes, no turn (${JSON.stringify(c)})`);
finger('move', 1, 62, 121, 800);
check(pad.frame().stick === null, 'a thumb resting near the centre is no command (dead zone)');
finger('up', 1, 62, 121, 900);
f = pad.frame();
check(f.stick === null && f.stickBase === null && f.flick === null, 'let go: the stick is gone, and a slow release is no flick');
check(near(pointToFly(BRAKE_ANGLE - 0.05, 1).steer, 1) && pointToFly(BRAKE_ANGLE + 0.05, 1).thrust < 0, 'the brake starts past the brake angle');
// The screen's handedness: a camera that mirrors the turn flips the steer.
check(noseError(1, 0, -Math.PI / 2, -Math.PI / 2 - 0.3) < 0 && noseError(1, 0, -Math.PI / 2, -Math.PI / 2 + 0.3) > 0, 'steering follows the screen\'s handedness');
check(noseError(1, 0, null, null) > 0 && Math.abs(noseError(0, 1, null, null)) > 3, 'from the cockpit: right turns right, down is behind');

console.log('the right thumb: aim and fire');
finger('down', 2, 300, 80, 1000);
f = pad.frame();
check(!!f.aim && near(f.aim.x, 300) && near(f.aim.y, 80) && f.fire, 'touch and hold on the right: aims there and fires');
finger('move', 2, 310, 80, 1300);
f = pad.frame();
check(!!f.aim && near(f.aim.x, 300 + 10 * AIM_GAIN) && f.fire, 'dragging sweeps the aim further than the thumb');
finger('up', 2, 310, 80, 1400);
f = pad.frame();
check(!f.fire && f.aim === null && f.select === null, 'let go: no fire, and a long hold is no target pick');
finger('down', 3, 250, 60, 2000);
finger('up', 3, 250, 60, 2080);
f = pad.frame();
check(!!f.select && near(f.select.x, 250), 'a quick tap on the right picks the ship there as the target');
const pulled = assistAim(100, 100, [{ x: 112, y: 104 }, { x: 160, y: 100 }], 20);
check(pulled.on && Math.hypot(pulled.x - 112, pulled.y - 104) < 3, 'aim assist pulls onto a hostile near the aim');
check(!assistAim(100, 100, [{ x: 160, y: 100 }], 20).on, 'and leaves the aim alone with none near');

console.log('buttons are keys');
const at = (id: string): { x: number; y: number } => { const b = pad.buttons.find((q) => q.id === id)!; return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
const held = new Set<string>();
const press = (id: string, n: number, ms: number): void => { const p = at(id); finger('down', n, p.x, p.y, ms); };
for (const [id, key] of [['map', 'KeyM'], ['journal', 'KeyJ'], ['pause', 'Escape'], ['context', 'Enter'], ['view', 'KeyC'], ['chat', 'KeyY'], ['missile', 'KeyF']] as const) {
  press(id, 10, 3000);
  finger('up', 10, at(id).x, at(id).y, 3050);
  touchKeys(pad.frame(), input, held);
  check(input.pressed(key) && TOUCH_KEYS[id] === key, `${id.toUpperCase()} presses ${key}`);
  input.endFrame();
}
press('boost', 11, 3100);
press('special', 12, 3100);
touchKeys(pad.frame(), input, held);
check(input.down('ShiftLeft') && input.down('KeyZ') && input.pressed('ShiftLeft'), 'BOOST and SPECIAL hold Shift and Z');
input.endFrame();
touchKeys(pad.frame(), input, held);
check(input.down('ShiftLeft') && !input.pressed('ShiftLeft'), 'and keep them down from frame to frame');
input.endFrame();
finger('up', 11, at('boost').x, at('boost').y, 3500);
finger('up', 12, at('special').x, at('special').y, 3500);
touchKeys(pad.frame(), input, held);
check(!input.down('ShiftLeft') && input.released('ShiftLeft') && !input.down('KeyZ'), 'until the finger lifts');
input.endFrame();
touchKeys(null, input, held);
check(held.size === 0, 'the controls leaving the screen let go of every key');

console.log('gestures');
const flick = (dx: number, dy: number, ms: number): TouchFrame => {
  finger('down', 20, 60, 120, ms);
  finger('move', 20, 60 + dx * R, 120 + dy * R, ms + 80);
  finger('up', 20, 60 + dx * R, 120 + dy * R, ms + 140);
  return pad.frame();
};
const man = (fr: TouchFrame): ReturnType<typeof flickManeuver> => (fr.flick === null ? null : flickManeuver(noseError(Math.cos(fr.flick), Math.sin(fr.flick), -Math.PI / 2, -Math.PI / 2 + 0.3)));
let m = man(flick(1, 0, 5000));
check(m?.kind === 'roll' && m.dir === 1, `a quick flick right: barrel roll to starboard (${JSON.stringify(m)})`);
m = man(flick(-1, 0, 6000));
check(m?.kind === 'roll' && m.dir === -1, 'a quick flick left: barrel roll to port');
m = man(flick(0, 1, 7000));
check(m?.kind === 'flip', 'a quick flick back: fast 180');
check(man(flick(0, -1, 8000)) === null, 'a quick flick forward: nothing');
finger('down', 21, 60, 120, 9000);
finger('up', 21, 60, 120, 9080);
check(!pad.frame().double, 'one tap on the stick: nothing yet');
finger('down', 22, 61, 120, 9250);
finger('up', 22, 61, 120, 9320);
check(pad.frame().double, 'a double tap on the stick: jink (main.ts calls it, with flares)');
// A cockpit screen under the stick's side (docs/dashboards.md): a tap there turns its page once no second tap
// can come; two quick taps are still the jink, and turn nothing.
pad.screens![0] = 40; pad.screens![1] = 110; pad.screens![2] = 40; pad.screens![3] = 20;
finger('down', 23, 60, 120, 9600);
finger('up', 23, 60, 120, 9660);
f = pad.frame(9.7);
check(f.page === -1 && !f.double, 'a tap on a cockpit screen: nothing yet');
f = pad.frame(9.66 + DOUBLE_GAP + 0.02);
check(f.page === 0 && !f.double, 'then that screen turns its page');
finger('down', 24, 60, 120, 10100);
finger('up', 24, 60, 120, 10160);
finger('down', 25, 61, 120, 10250);
finger('up', 25, 61, 120, 10310);
f = pad.frame(10.9);
check(f.double && f.page === -1, 'two quick taps on it: the jink, and no page');
pad.screens!.fill(0);
// A quick tap by the stick's thumb says where it landed (main.ts: a hail's reply drawn there answers); a thumb held
// there, or moved, is the stick's and says nothing.
finger('down', 26, 70, 150, 11000);
finger('up', 26, 70, 150, 11080);
f = pad.frame(11.1);
check(f.tap !== null && f.tap.x === 70 && f.tap.y === 150, 'a quick tap on the stick: where it landed, once');
check(pad.frame(11.2).tap === null, 'and only that frame');
finger('down', 27, 70, 150, 12000);
f = pad.frame(12.3);
check(f.tap === null && f.stickBase !== null, 'a thumb held there is the stick');
finger('up', 27, 70, 150, 12600);
check(pad.frame(12.7).tap === null, 'and lifting it later is no tap');
finger('down', 28, 70, 150, 13000);
finger('move', 28, 70 + R, 150, 13050);
finger('up', 28, 70 + R, 150, 13100);
check(pad.frame(13.2).tap === null, 'nor is a quick push of the stick');
finger('down', 29, 70, 150, 14000);
finger('up', 29, 70, 150, 14300);
f = pad.frame(14.4);
check(f.tap !== null && !f.double, 'a tap as slow as a mouse\'s (0.3 s) still says where it landed (a reply), and is no jink');
finger('down', 32, 70, 150, 15000);
finger('up', 32, 70, 150, 15400);
check(pad.frame(15.5).tap === null, 'a slower one does not');
check(!pad.stickDown(), 'no thumb on the stick');
finger('down', 33, 70, 150, 16000);
check(pad.stickDown(), 'a thumb holds the stick (main.ts: a finger on a reply then taps it)');
finger('up', 33, 70, 150, 16600);
check(!pad.stickDown(), 'and lets go');
finger('down', 34, 70, 150, 17000);
finger('up', 34, 70, 150, 17080);
pad.frame(17.1);
pad.forgetTap();
finger('down', 35, 70, 150, 17200);
finger('up', 35, 70, 150, 17280);
check(!pad.frame(17.3).double, 'a tap that answered a reply is no half of a double tap (no jink)');
pad.screens![4] = 240; pad.screens![5] = 50; pad.screens![6] = 30; pad.screens![7] = 20;
finger('down', 36, 250, 60, 18000);
finger('up', 36, 250, 60, 18060);
finger('down', 37, 70, 150, 18100);
finger('up', 37, 70, 150, 18160);
pad.frame(18.2);
pad.forgetTap();
check(pad.frame(18.6).page === 1, "and it does not cancel the other thumb's tap on a screen: that page still turns");
pad.screens!.fill(0);
// Pinch and twist: two fingers landing together on one side.
finger('down', 30, 60, 100, 10000);
finger('down', 31, 100, 100, 10100);
f = pad.frame();
check(f.stick === null && f.aim === null, 'two fingers together: a camera gesture, not the stick');
finger('move', 31, 140, 100, 10200);
f = pad.frame();
check(near(f.zoom, 2), `spreading them zooms in (factor ${f.zoom.toFixed(3)})`);
finger('move', 31, 60 + 80 * Math.cos(0.6), 100 + 80 * Math.sin(0.6), 10300);
f = pad.frame();
check(f.rotate === 1 && near(f.zoom, 1), `twisting them turns the camera a step (${f.rotate})`);
finger('up', 30, 60, 100, 10400);
finger('up', 31, 120, 140, 10400);
f = pad.frame();
check(f.stick === null && !f.fire && f.zoom === 1, 'and lifting them leaves nothing behind');

console.log('taps that are not the controls\'');
hitBand = 180;
input.tapLeaves = true;
finger('down', 40, 200, 190, 11000);
f = pad.frame();
check(input.mousePressed(0) && near(input.mouseX * 0.5, 200) && near(input.mouseY * 0.5, 190) && !f.aim && !f.stick, 'a tap on one of the game\'s click regions is a click there');
finger('up', 40, 200, 190, 11050);
input.endFrame();
input.endFrame();
check(!input.mouseInside, 'and afterwards the pointer leaves (no hover where the finger was)');
hitBand = -1;
pad.live = false;
finger('down', 41, 60, 120, 12000);
check(input.mousePressed(0) && input.mouseDown(0), 'with the controls off screen (menus, ports) a finger is the mouse');
finger('up', 41, 60, 120, 12050);
check(input.mouseReleased(0) && !input.mouseDown(0), 'and lifting it lets the button go');
input.endFrame();
pad.live = true;
check(input.source === 'touch', 'touch is the last input source');
win.emit('keydown', { code: 'KeyW', key: 'w', repeat: false, target: win, preventDefault: () => {} });
check(input.source === 'keys' && input.pressed('KeyW'), 'a real key takes over (AUTO hides the touch controls)');
win.emit('keyup', { code: 'KeyW', key: 'w', target: win });
input.endFrame();

console.log('the phone\'s keyboard');
input.softKeyboard(true);
check(doc.activeElement === field && field.value === '  ', 'a text field focuses the hidden input (the phone shows its keyboard)');
field.value = '  RA';
field.emit('input', {});
check(input.typed === 'RA', `typing arrives as typed letters (${input.typed})`);
input.endFrame();
field.value = '  R';
field.emit('input', {});
check(input.pressed('Backspace') && input.typed === '', 'deleting presses Backspace');
input.endFrame();
field.value = '  RAZZ';
field.emit('input', {});
field.value = '  RAZ';
field.emit('input', {});
check(input.typed === 'AZ' && !input.pressed('Backspace'), 'a letter typed and deleted in one frame just goes');
input.endFrame();
field.emit('keydown', { key: 'Enter', preventDefault: () => {} });
check(input.pressed('Enter'), 'the keyboard\'s Enter is Enter');
input.endFrame();
input.softKeyboard(false);
check(doc.activeElement !== field && field.value === '  ', 'closing the field puts the keyboard away');

console.log('game controllers');
const pads = new PadReader();
const mk = (axes: number[], pressed: number[] = []): PadLike => ({ connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })) });
let pf = pads.poll([mk([0, -1, 0, 0])], 1, true, input);
check(!!pf.stick && near(pf.stick.y, -1) && near(pf.stick.push, 1) && pf.active, 'left stick up: point to fly, full push');
pf = pads.poll([mk([0.1, 0.05, 0, 0])], 1.5, true, input);
check(pf.stick === null, 'a stick at rest (inside the dead zone) is no command');
pf = pads.poll([mk([0, 0, 1, 0], [7, 6, 2])], 2, true, input);
check(!!pf.aim && near(pf.aim.x, 1) && pf.fire && pf.boost && pf.special, 'right stick aims; RT fires, LT boosts, X holds the special');
pf = pads.poll([mk([0, 0, 0, 0], [1, 0, 3, 12])], 2.1, true, input);
check(pf.missile && input.pressed('Enter') && !input.pressed('KeyC') && !input.pressed('KeyM') && pf.call?.kind === 'flip', 'B fires a missile; A is the prompt (Enter), d-pad up the fast 180 (the map is on BACK)');
input.endFrame();
pf = pads.poll([mk([0, 0, 0, 0], [1, 0, 3, 12])], 2.2, true, input);
check(pf.missile && !input.pressed('Enter'), 'held, B keeps the launch order standing (missiles on the beat); A presses once');
input.endFrame();
pads.poll([mk([0, 0, 0, 0], [1, 0, 12])], 2.3, true, input);
check(input.pressed('KeyC') && !input.pressed('KeyL'), 'Y, let go quickly, changes the view');
input.endFrame();
pads.poll([mk([0, 0, 0, 0], [3])], 3, true, input);
pads.poll([mk([0, 0, 0, 0], [3])], 3 + PAD_HOLD + 0.05, true, input);
check(input.pressed('KeyL') && !input.pressed('KeyC'), 'Y held launches the fighter wing (L)');
input.endFrame();
pads.poll([mk([0, 0, 0, 0], [3])], 3.8, true, input);
pads.poll([mk([0, 0, 0, 0], [])], 3.9, true, input);
check(!input.pressed('KeyL') && !input.pressed('KeyC'), 'and letting go of that hold changes nothing more');
input.endFrame();
pf = pads.poll([mk([0, 0, 0, 0], [4])], 2.3, true, input);
check(pf.call === null && input.pressed('KeyQ'), 'LB turns the camera to port (Q)');
input.endFrame();
pf = pads.poll([mk([0, 0, 0, 0], [13])], 2.4, true, input);
check(pf.call?.kind === 'kick', 'the d-pad down is the reverse kick');
pads.poll([mk([1, 0, 0, 0])], 3, true, input);
pf = pads.poll([mk([0, 0, 0, 0])], 3.1, true, input);
check(pf.flick !== null && near(pf.flick, 0), 'a quick flick of the left stick is a flick (a roll, by the nose)');
input.endFrame();
pf = pads.poll([mk([0, 0, 0, 0], [13])], 4, false, input);
check(input.pressed('ArrowDown') && input.down('ArrowDown') && pf.stick === null, 'in a menu the d-pad is the arrows');
input.endFrame();
pf = pads.poll([mk([0, 0, 0, 0], [0])], 4.1, false, input);
check(!input.down('ArrowDown') && input.released('ArrowDown') && input.pressed('Enter'), 'A chooses (Enter)');
input.endFrame();
pads.poll([mk([0, 0, 0, 0], [1])], 4.2, false, input);
check(input.pressed('Escape'), 'B goes back (Esc)');
input.endFrame();
pads.poll([mk([0, 0.9, 0, 0])], 5, false, input);
check(input.pressed('ArrowDown'), 'the left stick steps through a menu');
input.endFrame();
pads.poll([mk([0, 0.9, 0, 0])], 5.2, false, input);
const early = input.pressed('ArrowDown');
input.endFrame();
pads.poll([mk([0, 0.9, 0, 0])], 5.45, false, input);
check(!early && input.pressed('ArrowDown'), 'and repeats while held, after a pause');
input.endFrame();
pf = pads.poll([null], 6, true, input);
check(!pf.active && pf.stick === null, 'no pad: nothing');
pads.poll([mk([0, 0, 0, 0], [5, 13])], 6.1, false, input, true);
check(input.pressed('KeyE') && input.pressed('ArrowDown') && !input.pressed('ArrowRight'),
  'at a port counter, RB advances the tab and the d-pad still selects rows');
input.endFrame();
pads.poll([mk([0, 0, 0, 0], [4, 0])], 6.2, false, input, true);
check(input.pressed('KeyQ') && input.pressed('Enter'), 'LB goes back a tab and A activates the selection');
input.endFrame();

console.log('screens: phones, foldables, turning');
check(askToTurn(390, 844), 'a phone held upright asks to be turned');
check(!askToTurn(844, 390), 'a phone held sideways plays');
check(!askToTurn(904, 387), 'a foldable\'s cover screen sideways (about 21:9) plays');
check(!askToTurn(840, 757) && !askToTurn(757, 840), 'a foldable\'s inner screen (near square) plays either way up');
check(askToTurn(387, 904), 'the cover screen upright asks to be turned');
check(fitScale(1920, 1080, 1080, false) === 4 && fitScale(2560, 1440, 1440, false) === 5, 'with a mouse: about 270 rows, as before');
const phone = fitScale(2400, 1080, 412, true);
check(phone === 5 && 1080 / phone === 216, `a phone sideways: 216 rows, text readable (x${phone})`);
const cover = fitScale(2520, 1080, 387, true), inner = fitScale(2184, 1968, 757, true);
check(2520 / cover >= 280 && 1080 / cover >= 200 && 1968 / inner >= 250 && 2184 / inner >= 280, `the Fold's cover (${Math.ceil(2520 / cover)}x${Math.ceil(1080 / cover)}) and inner (${Math.ceil(2184 / inner)}x${Math.ceil(1968 / inner)}) screens both fit the HUD`);

// Every layout from ultra-wide to square, either hand: buttons on screen, clear of each other and of the HUD's corners.
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
for (const [W, H] of [[504, 216], [480, 216], [384, 216], [312, 281], [281, 312], [300, 300]]) {
  for (const lefty of [false, true]) {
    const p = new TouchPad();
    p.layout(W, H, { lefty, chat: true, context: 'TAKE COMMAND', contextY: H - 52 });
    const bad: string[] = [];
    for (const b of p.buttons) {
      if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + b.h > H) bad.push(`${b.id} off screen`);
      for (const q of p.buttons) if (q !== b && overlap(b, q)) bad.push(`${b.id}/${q.id}`);
      if (b.round && overlap(b, { x: W - 80, y: H - 80, w: 80, h: 80 })) bad.push(`${b.id} on the minimap`);
      if (b.round && overlap(b, { x: 0, y: H - 63, w: 102, h: 63 })) bad.push(`${b.id} on the ship panel`);
      if (!b.round && b.id !== 'context' && (b.x < 76 || b.x + b.w > W - 44)) bad.push(`${b.id} on the view tabs or stats`);
    }
    check(bad.length === 0, `${W}x${H} ${lefty ? 'left-handed' : 'right-handed'}: the controls fit${bad.length ? ` (${[...new Set(bad)].join(', ')})` : ''}`);
  }
}

console.log('a fold or unfold mid-game');
const fold = new TouchPad();
fold.live = true;
fold.layout(504, 216, { lefty: false, chat: false, context: '', contextY: 160 });
fold.down(50, 80, 130, 20);
fold.move(50, 80 + fold.stickR, 130, 20.2);
const boost = fold.buttons.find((b) => b.id === 'boost')!;
fold.down(51, boost.x + boost.w / 2, boost.y + boost.h / 2, 20.1);
const before = fold.frame();
// Unfolded: the page jumps to the inner screen, and the framebuffer with it.
fold.layout(312, 281, { lefty: false, chat: false, context: '', contextY: 225 });
const after = fold.frame();
check(!!before.stick && !!after.stick && near(after.stick.x, 1, 0.05) && after.held.has('boost'), 'unfolding keeps the held stick (still to the right) and BOOST held');
check(!!after.stickBase && after.stickBase.x < 312 && after.stickBase.y < 281, 'the stick\'s base moves with the new screen');
const newBoost = fold.buttons.find((b) => b.id === 'boost')!;
check(newBoost.x + newBoost.w <= 312 && newBoost.y + newBoost.h <= 281, 'the buttons are laid out again for the inner screen');
fold.layout(504, 216, { lefty: false, chat: false, context: '', contextY: 160 });
fold.up(50, 400, 100, 21);
fold.up(51, 0, 0, 21);
const folded = fold.frame();
check(folded.stick === null && folded.held.size === 0, 'folded back, the fingers lift cleanly');

console.log('mute');
{
  const p = new TouchPad();
  p.layout(480, 216, { lefty: false, chat: false, context: '', contextY: 150 });
  const m = p.buttons.find((b) => b.id === 'mute');
  check(!!m && m.label === 'MUTE' && TOUCH_KEYS.mute === 'KeyU', 'a MUTE button in the top row: everything off (U)');
  p.layout(480, 216, { lefty: false, chat: false, context: '', contextY: 150, muted: true });
  check(p.buttons.find((b) => b.id === 'mute')?.label === 'SOUND', 'muted, it reads SOUND: everything back on');
}

// ---- on foot aboard a ship: the deck's touch and pad controls -----------------------------------
console.log('on foot aboard: the touch layout');
const DW = 480, DH = 216;
type Rect = { x: number; y: number; w: number; h: number };
const hits = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
for (const lefty of [false, true]) {
  const p = new TouchPad();
  p.layout(DW, DH, { lefty, chat: true, context: '', contextY: 0, deck: true });
  const flight = new TouchPad();
  flight.layout(DW, DH, { lefty, chat: true, context: '', contextY: 0 });
  const ids = p.buttons.map((b) => b.id).sort().join();
  check(ids === 'chat,fire,pause,use,view', `${lefty ? 'left-handed' : 'right-handed'}: FIRE, USE, VIEW, MENU and CHAT, and no flight buttons (${ids})`);
  const view = p.buttons.find((b) => b.id === 'view')!;
  check(view.label === 'VIEW' && view.y === 2 && !view.round, 'VIEW (top-down or isometric) along the top beside MENU');
  const fire = p.buttons.find((b) => b.id === 'fire')!, use = p.buttons.find((b) => b.id === 'use')!, menu = p.buttons.find((b) => b.id === 'pause')!;
  const boost = flight.buttons.find((b) => b.id === 'boost')!;
  check(use.w === boost.w && fire.w > use.w && p.stickR === flight.stickR, 'sized as in flight (FIRE, held most, a little larger)');
  const edge = lefty ? fire.x : DW - fire.x - fire.w;
  check(edge === 6 && Math.abs(use.x + use.w / 2 - (fire.x + fire.w / 2)) < 1 && use.y + use.h <= fire.y, 'FIRE in the thumb\'s corner, USE above it, down the edge');
  check(menu.label === 'MENU' && menu.y === 2 && !menu.round, 'MENU along the top, as flight\'s PAUSE');
  // The deck's HUD: the status panel (top left), the minimap (top right), the prompt (foot, centre).
  const hud: [string, Rect][] = [['status panel', { x: 0, y: 0, w: 110, h: 100 }], ['minimap', { x: DW - Math.ceil(DW * 0.2) - 5, y: 0, w: Math.ceil(DW * 0.2) + 5, h: Math.ceil(DH * 0.32) + 5 }],
    ['prompt', { x: DW / 2 - 70, y: DH - 41, w: 140, h: 8 }]];
  for (const b of p.buttons) for (const [name, r] of hud) check(!hits(b, r), `${b.label} is clear of the ${name}`);
  for (const a of p.buttons) for (const b of p.buttons) if (a !== b && hits(a, b)) check(false, `${a.label} overlaps ${b.label}`);
  for (const b of p.buttons) check(b.x >= 0 && b.y >= 0 && b.x + b.w <= DW && b.y + b.h <= DH, `${b.label} on screen`);
  const col = deckColumn(p);
  check(lefty ? col >= fire.x + fire.w && col < 60 : col >= DW - fire.x && col < 60, `the chat (or the left-handed feed) keeps a ${col}-pixel column clear`);
}

// A frigate's deck, drawn once a frame as the game does (the aim on screen needs its camera).
class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));
const dfb = new FrameBuffer();
dfb.resize(DW, DH);
const dstacks = new StackRenderer(dfb, new Camera());
type Deck = {
  me: { x: number; y: number; dead: boolean; hp: number; inst: { x: number; y: number } }; camX: number; camY: number; titleT: number; prompt: string;
  crew: { x: number; y: number; state: number; hp: number }[]; doors: { x: number; y: number; locked: boolean }[];
  hack: { seq: number[]; idx: number } | null; pads: Int16Array; padS: number; blife: Float32Array; bown: Uint8Array;
  deck: { rooms: { cx: number; cy: number; kind: number }[] }; los(x0: number, y0: number, x1: number, y1: number): boolean;
};
const newDeck = (): [Boarding, Deck] => {
  const b = new Boarding({ race: 1, cls: 4, label: 'TEST FRIGATE', seed: 4321, down: [], damage: 0 });
  const d = b as unknown as Deck;
  d.titleT = 9;
  return [b, d];
};
const draw = (b: Boarding): void => { dfb.beginFrame(); b.draw(dfb, dstacks, 0); };
const place = (b: Boarding, d: Deck, x: number, y: number): void => {
  d.me.x = d.camX = d.me.inst.x = x;
  d.me.y = d.camY = d.me.inst.y = y;
  draw(b);
};
const away = (d: Deck): void => { for (const c of d.crew) { c.x = -9999; c.y = -9999; } };
/** A room with a crewman 14 to the right of the boarder and another 30 to the left, both in sight. */
const standoff = (b: Boarding, d: Deck): { near: Deck['crew'][number]; far: Deck['crew'][number] } | null => {
  const [near, far] = [d.crew[0], d.crew[1]];
  for (const r of d.deck.rooms) {
    const x = r.cx * TILE + TILE / 2, y = r.cy * TILE + TILE / 2;
    if (!d.los(x, y, x + 14, y) || !d.los(x, y, x - 30, y)) continue;
    away(d);
    near.x = x + 14; near.y = y; far.x = x - 30; far.y = y;
    place(b, d, x, y);
    return { near, far };
  }
  return null;
};
const lockedDoor = (b: Boarding, d: Deck): Deck['doors'][number] | undefined => {
  const door = d.doors.find((q) => q.locked);
  away(d);
  if (door) place(b, d, door.x + 4, door.y);
  return door;
};
const touchDeck = new TouchPad();
touchDeck.live = true;
touchDeck.hit = () => false;
touchDeck.layout(DW, DH, { lefty: false, chat: false, context: '', contextY: 0, deck: true });
input.touch = touchDeck;
// (Input's page is 800 x 400 CSS pixels: the deck's framebuffer is 480 x 216 of them, near enough a phone's.)
input.fbScale = DH / 400;
const dfinger = (kind: 'down' | 'move' | 'up', id: number, x: number, y: number, ms: number): void => {
  const target = kind === 'down' ? canvas : win;
  target.emit(`pointer${kind}`, { pointerType: 'touch', pointerId: id, clientX: x / input.fbScale, clientY: y / input.fbScale, timeStamp: ms, preventDefault: () => {} });
};
const centre = (id: string): { x: number; y: number } => { const q = touchDeck.buttons.find((b) => b.id === id)!; return { x: q.x + q.w / 2, y: q.y + q.h / 2 }; };
const tHeld = new Set<string>();
/** One frame of the game on foot by touch: the touch frame, its keys, the deck's update and a draw. */
const touchStep = (b: Boarding): TouchFrame => {
  touchDeck.panel = b.busy;
  const tf = touchDeck.frame();
  touchKeys(tf, input, tHeld);
  b.controls = 'touch';
  b.update(1 / 60, input as never, -100, -100, false, deckTouch(tf));
  draw(b);
  input.endFrame();
  return tf;
};
const tap = (b: Boarding, id: number, x: number, y: number): void => {
  dfinger('down', id, x, y, (ms += 300));
  touchStep(b);
  dfinger('up', id, x, y, (ms += 60));
  touchStep(b);
};
let ms = 100000;

console.log('on foot aboard: by touch');
{
  const [b, d] = newDeck();
  const r0 = d.deck.rooms[0];
  away(d);
  place(b, d, r0.cx * TILE + TILE / 2, r0.cy * TILE + TILE / 2);
  const SR = touchDeck.stickR;
  // The stick: a part push walks up the screen, all the way runs.
  dfinger('down', 1, 80, 140, ms);
  dfinger('move', 1, 80, 140 - SR * 0.6, (ms += 50));
  let tf = touchDeck.frame();
  let cmd = b.withDevice(FOOT_REST, deckTouch(tf));
  check(near(cmd.ix, 0) && near(cmd.iy, 1) && !cmd.sprint && !cmd.fire, `a part push up the screen walks up the deck, not running (${cmd.ix.toFixed(2)}, ${cmd.iy.toFixed(2)})`);
  dfinger('move', 1, 80 + SR * 1.2, 140, (ms += 50));
  tf = touchDeck.frame();
  cmd = b.withDevice(FOOT_REST, deckTouch(tf));
  check(near(cmd.ix, 1) && near(cmd.iy, 0) && cmd.sprint, 'pushed all the way right: runs to starboard');
  const x0 = d.me.x, y0 = d.me.y;
  for (let i = 0; i < 30; i++) touchStep(b);
  const moved = Math.hypot(d.me.x - x0, d.me.y - y0);
  check(moved > 3, `the boarder walks on the stick (${moved.toFixed(1)} moved)`);
  dfinger('up', 1, 80 + SR * 1.2, 140, (ms += 50));
  touchStep(b);
  // A quick tap on the deck: one shot at that spot.
  dfinger('down', 2, 350, 90, (ms += 500));
  dfinger('up', 2, 350, 90, (ms += 60));
  tf = touchDeck.frame();
  cmd = b.withDevice(FOOT_REST, deckTouch(tf));
  check(tf.spots.length === 1 && cmd.fire && cmd.aim && cmd.aimX > d.me.x, `a tap on the deck fires at that spot (aim ${cmd.aimX.toFixed(0)}, ${cmd.aimY.toFixed(0)}; the boarder at ${d.me.x.toFixed(0)})`);
  // A tap on the stick's side, too.
  dfinger('down', 3, 60, 100, (ms += 500));
  dfinger('up', 3, 60, 100, (ms += 60));
  tf = touchDeck.frame();
  cmd = b.withDevice(FOOT_REST, deckTouch(tf));
  check(tf.spots.length === 1 && cmd.fire && cmd.aimX < d.me.x && tf.stick === null, 'a quick tap on the stick\'s side fires there too (and does not walk)');
  // A finger held on the deck: aims under it (no sweep gain aboard) and fires.
  dfinger('down', 4, 400, 108, (ms += 500));
  dfinger('move', 4, 410, 108, (ms += 300));
  tf = touchDeck.frame();
  check(!!tf.aim && near(tf.aim.x, 410) && tf.fire && b.withDevice(FOOT_REST, deckTouch(tf)).fire, 'a held finger aims right under itself and fires');
  dfinger('up', 4, 410, 108, (ms += 50));
  touchDeck.frame();

  // FIRE: at the nearest crewman in sight.
  const s = standoff(b, d);
  check(s !== null, 'a room to stand off two crewmen in');
  if (s) {
    const f = centre('fire');
    dfinger('down', 5, f.x, f.y, (ms += 500));
    tf = touchDeck.frame();
    cmd = b.withDevice(FOOT_REST, deckTouch(tf));
    check(tf.held.has('fire') && cmd.fire && near(cmd.aimX, s.near.x) && near(cmd.aimY, s.near.y), 'FIRE held aims at the nearest crewman in sight, not the farther one');
    b.drill.fired = false;
    for (let i = 0; i < 3; i++) touchStep(b);
    check(b.drill.fired, 'and the boarder fires');
    s.near.x = s.near.y = -9999;
    cmd = b.withDevice(FOOT_REST, deckTouch(touchDeck.frame()));
    check(near(cmd.aimX, s.far.x), 'with him gone, FIRE takes the other');
    s.far.x = s.far.y = -9999;
    cmd = b.withDevice(FOOT_REST, deckTouch(touchDeck.frame()));
    check(cmd.fire && !cmd.aim, 'with nobody in sight it fires straight ahead');
    dfinger('up', 5, f.x, f.y, (ms += 50));
    touchStep(b);
  }

  // USE at a locked door: the hacking panel; its pads by fingertip; the door opens.
  const door = lockedDoor(b, d);
  check(!!door, 'a locked door aboard');
  const u = centre('use'), m = centre('pause');
  if (door) {
    touchStep(b);
    check(b.usable && d.prompt === 'USE - HACK DOOR', `the prompt names the USE button (${d.prompt})`);
    tap(b, 6, u.x, u.y);
    check(d.hack !== null && b.busy, 'USE opens the lock\'s hacking panel');
    for (let n = 0; n < 12 && d.hack; n++) {
      const k = d.hack.seq[d.hack.idx];
      // (Just off the pad's outer edge: a fingertip is wider than the pad.)
      const S = d.padS, x = d.pads[k * 2], y = d.pads[k * 2 + 1];
      const [px, py] = [[x + S / 2, y - 3], [x + S + 2, y + S / 2], [x + S / 2, y + S + 2], [x - 3, y + S / 2]][k];
      tap(b, 7, px, py);
    }
    check(d.hack === null && !door.locked, 'tapping the arrows shown works the lock: the door opens');
  }

  // MENU: Esc, which backs out of a panel and otherwise opens the pause menu (main.ts).
  dfinger('down', 8, m.x, m.y, (ms += 500));
  touchDeck.panel = false;
  tf = touchDeck.frame();
  touchKeys(tf, input, tHeld);
  check(input.pressed('Escape') && TOUCH_KEYS.pause === 'Escape', 'MENU presses Esc (main.ts: the pause menu, single player too)');
  input.endFrame();
  dfinger('up', 8, m.x, m.y, (ms += 50));
  touchDeck.frame();
  const [b2, d2] = newDeck();
  const door2 = lockedDoor(b2, d2);
  if (door2) {
    touchStep(b2);
    tap(b2, 9, u.x, u.y);
    const opened = d2.hack !== null;
    tap(b2, 10, m.x, m.y);
    check(opened && d2.hack === null && door2.locked, 'MENU backs out of a hacking panel (the door stays locked)');
  }
}

console.log('on foot aboard: by pad');
{
  const [b, d] = newDeck();
  const pr = new PadReader();
  let t = 50;
  const poll = (axes: number[], pressed: number[] = []): PadFrame => pr.poll([mk(axes, pressed)], (t += 1 / 60), 'deck', input);
  const padStep = (axes: number[], pressed: number[] = []): void => {
    const f = poll(axes, pressed);
    b.controls = 'pad';
    b.update(1 / 60, input as never, -100, -100, false, deckPad(f));
    draw(b);
    input.endFrame();
  };
  away(d);
  draw(b);
  let f = poll([0, -0.6, 0, 0]);
  input.endFrame();
  let cmd = b.withDevice(FOOT_REST, deckPad(f));
  check(near(cmd.iy, 1) && !cmd.sprint, 'left stick part up: walks up the deck');
  f = poll([0, -1, 0, 0]);
  check(b.withDevice(FOOT_REST, deckPad(f)).sprint && PAD_RUN < 1, 'pushed all the way: runs');
  poll([0, -0.6, 0, 0], [10]);
  f = poll([0, -0.6, 0, 0]);
  check(f.run, 'L3 clicked: runs on at a part push');
  poll([0, 0, 0, 0]);
  f = poll([0, -0.6, 0, 0]);
  check(!f.run, 'until the stick is let go');
  input.endFrame();
  f = poll([0, 0, 0, 0], [12]);
  check(f.key === 0 && !input.down('ArrowUp') && !input.pressed('ArrowUp'), 'the d-pad is the hacking arrows, not walking keys');
  input.endFrame();
  poll([0, 0, 0, 0], [9]);
  check(input.pressed('Escape'), 'START presses Esc (the pause menu)');
  input.endFrame();
  poll([0, 0, 0, 0]);
  input.endFrame();

  const s = standoff(b, d);
  if (s) {
    f = poll([0, 0, 0, 0], [7]);
    cmd = b.withDevice(FOOT_REST, deckPad(f));
    check(cmd.fire && near(cmd.aimX, s.near.x), 'RT with no aim: at the nearest crewman in sight');
    f = poll([0, 0, 0, 0], [0]);
    check(b.withDevice(FOOT_REST, deckPad(f)).fire, 'A fires too');
    // The right stick: left, toward the farther one (a little off the line still finds him).
    f = poll([0, 0, -0.95, -0.12], [7]);
    cmd = b.withDevice(FOOT_REST, deckPad(f));
    check(cmd.fire && near(cmd.aimX, s.far.x) && near(cmd.aimY, s.far.y), 'the right stick aims; pointed near a crewman, the shot goes at him');
    f = poll([0, 0, 0, 0.95]);
    cmd = b.withDevice(FOOT_REST, deckPad(f));
    check(cmd.aim && cmd.aimY < d.me.y - 10 && Math.abs(cmd.aimX - d.me.x) < 3 && !cmd.fire, `down the screen with nobody there: aims down the deck, holding fire (${(cmd.aimX - d.me.x).toFixed(1)}, ${(cmd.aimY - d.me.y).toFixed(1)})`);
    poll([0, 0, 0, 0]);
    input.endFrame();
  }
  const door = lockedDoor(b, d);
  if (door) {
    padStep([0, 0, 0, 0]);
    check(d.prompt === 'X - HACK DOOR', `the prompt names X (${d.prompt})`);
    padStep([0, 0, 0, 0], [2]);
    padStep([0, 0, 0, 0]);
    check(d.hack !== null, 'X opens the lock\'s hacking panel');
    const DPAD = [12, 15, 13, 14];
    for (let n = 0; n < 12 && d.hack; n++) { padStep([0, 0, 0, 0], [DPAD[d.hack.seq[d.hack.idx]]]); padStep([0, 0, 0, 0]); }
    check(d.hack === null && !door.locked, 'the d-pad works the lock: the door opens');
  }
  const [b2, d2] = newDeck();
  const door2 = lockedDoor(b2, d2);
  if (door2) {
    for (const p of [[], [2], []]) { const q = poll([0, 0, 0, 0], p); b2.update(1 / 60, input as never, -100, -100, false, deckPad(q)); draw(b2); input.endFrame(); }
    const opened = d2.hack !== null;
    const f2 = poll([0, 0, 0, 0], [1]);
    b2.update(1 / 60, input as never, -100, -100, false, deckPad(f2));
    check(opened && d2.hack === null && door2.locked && !input.pressed('Escape'), 'B backs out of the panel (and is not Esc: no pause menu)');
    input.endFrame();
  }
}

console.log('combat tests from the title');
{
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  } });
  const models = buildModels();
  const campaign = new World(models, dstacks);
  check(saveWorld('auto', campaign) && saveWorld('1', campaign), 'this browser already has an autosave and a manual save');
  const saved = JSON.stringify([...store]);

  const rows: { label: string; x: number; y: number }[] = [];
  const noop = (): void => {};
  const ctx = {
    canvas: { width: 800, height: 400 },
    font: '',
    fillText(label: string, x: number, y: number) { rows.push({ label, x, y }); },
    measureText(label: string) { return { width: label.length * (Number(this.font.match(/(\d+)px/)?.[1]) || 16) * 0.55 }; },
    createLinearGradient: () => ({ addColorStop: noop }),
    fillRect: noop, strokeText: noop, save: noop, restore: noop, translate: noop, transform: noop,
  };
  const drawMenu = (m: GameMenu): void => {
    for (const bar of [0, 2]) {
      rows.length = 0;
      m.draw(ctx as unknown as CanvasRenderingContext2D, { bars: bar, bar, beat: 0, frac: 0 }, 0, m.mode === 'title' ? 0.6 : 0.4);
    }
  };
  input.touch = null;
  input.endFrame();
  const clickRow = (m: GameMenu, label: string, touch = false) => {
    drawMenu(m);
    const row = rows.filter((r) => r.label === label).at(-1);
    if (!row) { check(false, `${label} has a visible row`); return null; }
    const { x, y } = row;
    if (touch) finger('down', 800, x * 0.5, y * 0.5, 100000);
    else canvas.emit('mousedown', { button: 0, clientX: x, clientY: y });
    const action = m.handle(input, input.mouseX, input.mouseY, input.mousePressed(0));
    if (touch) finger('up', 800, x * 0.5, y * 0.5, 100030);
    else win.emit('mouseup', { button: 0 });
    input.endFrame();
    return action;
  };
  const opts = { difficulty: () => D_HARD } as MenuOptions;
  const title = new GameMenu('title', opts);
  title.touch = true;
  clickRow(title, 'OPTIONS');
  clickRow(title, 'COMBAT TESTS', true);
  drawMenu(title);
  check(title.page === 'combat' && rows.some((r) => r.label.startsWith('DIFFICULTY') && r.label.includes('HARD')), 'the test list starts at the game difficulty');
  const key = { code: 'ArrowRight', key: 'ArrowRight', preventDefault: noop };
  win.emit('keydown', key);
  title.handle(input, -1, -1, false);
  win.emit('keyup', key);
  input.endFrame();
  drawMenu(title);
  check(rows.some((r) => r.label.startsWith('DIFFICULTY') && r.label.includes('ACE')), 'the test difficulty changes with the keyboard');

  const names = new Set(SCENARIOS.map((s) => s.name));
  const shown: string[] = [];
  for (let page = 0; page < Math.ceil(SCENARIOS.length / 5); page++) {
    drawMenu(title);
    for (const [i, row] of rows.entries()) {
      if (!names.has(row.label)) continue;
      shown.push(row.label);
      const detail = rows[i + 1];
      check(!!detail && detail.x === row.x && detail.y > row.y && !names.has(detail.label) && detail.label.length > 0, `${row.label} has a description underneath`);
    }
    if (shown.length < SCENARIOS.length) clickRow(title, 'NEXT PAGE', true);
  }
  check(shown.join('|') === SCENARIOS.map((s) => s.name).join('|'), 'the catalog displays every scenario once in order');
  const last = SCENARIOS[SCENARIOS.length - 1];
  const action = clickRow(title, last.name, true);
  check(action?.type === 'combat-test' && action.key === last.key && action.difficulty === D_ACE, 'a tap launches the selected scenario with the chosen difficulty');
  if (action?.type === 'combat-test') {
    const world = new World(models, dstacks);
    world.difficulty = action.difficulty;
    const scenario = scenarioByKey(action.key);
    check(!!scenario, 'the chosen key resolves through the URL scenario catalog');
    if (scenario) startCombatTest(world, scenario);
    const auto = saveWorld('auto', world), manual = saveWorld('1', world);
    check(world.combatTest && !auto && !manual, 'the combat test rejects both autosaves and manual saves');
  }

  const pause = new GameMenu('pause', opts);
  pause.combatTest = true;
  drawMenu(pause);
  check(!rows.some((r) => r.label === 'SAVE GAME'), 'the combat test pause menu hides saving');
  clickRow(pause, 'QUIT TO TITLE');
  check(clickRow(pause, 'QUIT TO TITLE')?.type === 'quit', 'the combat test can quit from the pause menu');
  check(JSON.stringify([...store]) === saved, 'starting and leaving a combat test keeps existing saves byte for byte');

  const menuPad = new PadReader();
  menuPad.poll([mk([0, 0, 0, 0], [1])], 101, false, input);
  title.handle(input, -1, -1, false);
  input.endFrame();
  check(title.page === 'options', 'gamepad B backs out of combat tests');

  title.reset();
  title.lobby.role = 'host';
  clickRow(title, 'OPTIONS');
  drawMenu(title);
  check(title.page === 'options' && !rows.some((r) => r.label === 'COMBAT TESTS'), 'combat tests are hidden during a session');
}

console.log(failures === 0 ? 'OK: touch, pads and phone screens give the controls they should.' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
