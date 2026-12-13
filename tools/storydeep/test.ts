import { equal, deepEqual } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Camera } from '../../src/render/camera';
import { FrameBuffer } from '../../src/render/framebuffer';
import { StackRenderer } from '../../src/render/stack';
import { buildModels } from '../../src/game/models';
import { C_FIGHTER, R_HELIOS, R_KAELOS } from '../../src/game/races';
import { addVoxelFile } from '../../src/game/shipModels';
import { BEAT, type Line } from '../../src/game/story';
import { World } from '../../src/game/world';
import { MemoryNet } from '../../src/net/memory';
import { GuestSession, HostSession } from '../../src/net/session';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));
const models = buildModels();
const fb = new FrameBuffer();
fb.resize(320, 180);
const stacks = new StackRenderer(fb, new Camera());

// Give the existing call a fixture script, then open it through the normal story entry point.
function openCall(w: World, lines: Line[], choices = BEAT.call.choices): string[] {
  const beat = BEAT.call, originalLines = beat.lines, originalChoices = beat.choices;
  beat.lines = lines;
  beat.choices = choices;
  try {
    w.story.start();
    return w.story.channel([]).script;
  } finally {
    beat.lines = originalLines;
    beat.choices = originalChoices;
  }
}

let failures = 0;
function check(name: string, test: () => void): void {
  try { test(); console.log(`  ok  ${name}`); }
  catch (error) { failures++; console.error(`FAIL: ${name}`, error); }
}

const solo = new World(models, stacks);
check('race_flag', () => {
  solo.chooseStarter(solo.host, R_KAELOS, C_FIGHTER);
  equal(solo.story.test('race:kaelos'), true);
  equal(solo.story.test('race:helios'), false);
});
check('subst_solo', () => {
  solo.host.razzLook = 'f';
  deepEqual(openCall(solo, ['{fullname}, is it?', { if: 'look:f', say: '{razz}: {FULLNAME}' }]),
    ['Rasputina, is it?', 'Razz: RASPUTINA']);
  solo.host.razzLook = 'm';
  deepEqual(openCall(solo, ['{fullname}, is it?', { if: 'look:f', say: 'Female.' }]), ['Rasputin, is it?']);
});

const net = new MemoryNet();
const hw = new World(models, stacks, { multiplayer: true, story: true });
let time = 5000;
const host = new HostSession(hw, net.host('STDEEP'), { now: () => time, epoch: () => 0, hulls: [{ race: R_HELIOS, cls: C_FIGHTER }] });
const guests: GuestSession[] = [];
function join(name: string): GuestSession {
  const guest = new GuestSession(new World(models, stacks, { mirror: true }), net.join(), { name, hull: 0, now: () => time });
  guests.push(guest);
  pump();
  const pilot = hw.pilots.find((q) => q.name === name.toUpperCase());
  // The lobby uppercases names. Set the fixture's actual pilot name to exercise case preservation.
  if (pilot) pilot.name = name;
  return guest;
}
function pump(): void {
  for (let i = 0; i < 60; i++) {
    net.pump(time += 1000 / 60);
    host.before();
    host.after(1 / 60);
    for (const guest of guests) guest.before();
  }
}

const crewLines: Line[] = [{ if: 'crew', say: 'You and {crew}.' }, { if: '!crew', say: 'You alone.' }];
check('crew_empty_session', () => {
  const wingman = hw.addPilot({ name: 'Wingman', auto: 'wingman' });
  try {
    equal(hw.story.test('crew'), false);
    deepEqual(openCall(hw, crewLines), ['You alone.']);
  } finally {
    hw.removePilot(wingman);
  }
});
join('Ana');
host.launch();
pump();
check('crew_single_guest', () => {
  deepEqual(openCall(hw, ['{crew}']), ['Ana']);
});
join('Bo');
check('crew_condition', () => {
  equal(hw.story.test('crew'), true);
  deepEqual(openCall(hw, crewLines), ['You and Ana and Bo.']);
});
check('mirror_text', () => {
  const expected = openCall(hw, ['{razz}.', ...crewLines]);
  hw.story.chars = 999;
  hw.story.advance();
  equal(hw.story.line, 1);
  const cy = join('Cy');
  equal(cy.state, 'playing');
  equal(cy.world.story.line, 1);
  deepEqual(cy.world.story.channel([]).script, expected);
  deepEqual(expected, ['Razz.', 'You and Ana and Bo.']);
  deepEqual(openCall(hw, ['{crew}']), ['Ana, Bo and Cy']);
});
check('reply_text', () => {
  const original = BEAT.call.choices;
  BEAT.call.choices = [{ text: '{FULLNAME} AND {crew}', reply: ['{fullname} thanks {crew}.'], credits: 1 }];
  try {
    openCall(hw, ['{razz}.']);
    hw.story.chars = 999;
    hw.story.advance();
    equal(hw.story.choices[0]?.text, 'RASPUTIN AND ANA, BO AND CY');
    pump();
    equal(guests[0].world.story.choices[0]?.text, 'RASPUTIN AND ANA, BO AND CY');
    const choice = hw.story.choose(0);
    equal(choice?.text, '{FULLNAME} AND {crew}');
    equal(hw.story.channel([]).said, 'RASPUTIN AND ANA, BO AND CY');
    deepEqual(hw.story.channel([]).script, ['Rasputin thanks Ana, Bo and Cy.']);
  } finally {
    BEAT.call.choices = original;
  }
});
check('odd_names', () => {
  const w = new World(models, stacks, { multiplayer: true, story: true });
  w.addPilot({ name: '{crew}' });
  w.addPilot({ name: '' });
  w.addPilot({ name: 'A'.repeat(40) });
  const [text] = openCall(w, ['{razz}: {fullname} and {crew}.']);
  equal(/\{(?:razz|fullname|crew)\}/.test(text), false);
  equal(text, 'Razz: Rasputin and crew and AAAAAAAAAAAAAAAA.');
});

console.log(failures ? `${failures} FAILED` : 'OK');
if (failures) process.exitCode = 1;
