import { equal, deepEqual } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Camera } from '../../src/render/camera';
import { FrameBuffer } from '../../src/render/framebuffer';
import { StackRenderer } from '../../src/render/stack';
import { buildModels } from '../../src/game/models';
import { C_FIGHTER, R_HELIOS, R_KAELOS } from '../../src/game/races';
import { addVoxelFile } from '../../src/game/shipModels';
import { ALLIES, BEAT, type Choice, type Line } from '../../src/game/story';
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

function withLeanCall(run: () => void): void {
  const beat = BEAT.call, originalLines = beat.lines, originalChoices = beat.choices;
  beat.lines = ['Which reply?'];
  beat.choices = [
    { text: 'FIRST {FULLNAME}', reply: [{ if: 'lean:mara', say: 'Mara leads.' }], lean: 'mara', go: 'call' },
    { text: 'SECOND MARA', reply: ['Second.'], lean: 'mara', go: 'call' },
    { text: 'JAX', reply: ['Third.'], lean: 'jax', go: 'call' },
  ];
  try { run(); }
  finally { beat.lines = originalLines; beat.choices = originalChoices; }
}

function advanceLine(w: World): void {
  w.story.chars = 999;
  w.story.advance();
}

function sayLeanReply(w: World, i: number): void {
  advanceLine(w);
  equal(w.story.choosing, true);
  w.storyPick(w.host, i);
}

check('lean_counts', () => withLeanCall(() => {
  const w = new World(models, stacks);
  w.story.start();
  sayLeanReply(w, 0);
  deepEqual(w.story.channel([]).script, ['Mara leads.']);
  advanceLine(w);
  sayLeanReply(w, 1);
  advanceLine(w);
  sayLeanReply(w, 2);
  deepEqual(w.story.lean, { mara: 2, jax: 1 });
  equal(w.story.test('lean:mara & !lean:jax & !lean:none'), true);
}));

check('lean_tie', () => withLeanCall(() => {
  const w = new World(models, stacks);
  w.story.start();
  equal(w.story.test('lean:none & !lean:mara & !lean:jax'), true);
  sayLeanReply(w, 2);
  equal(w.story.test('lean:jax & !lean:mara & !lean:none'), true);
  advanceLine(w);
  sayLeanReply(w, 0);
  deepEqual(w.story.lean, { mara: 1, jax: 1 });
  equal(w.story.test('lean:none & !lean:mara & !lean:jax'), true);
}));

check('lean_save', () => withLeanCall(() => {
  const w = new World(models, stacks);
  w.story.start();
  sayLeanReply(w, 2);
  const saved = w.saveState().story!;
  deepEqual(saved.lean, [0, 1]);
  const restored = new World(models, stacks);
  restored.story.resume(saved);
  deepEqual(restored.story.lean, { mara: 0, jax: 1 });
  equal(restored.story.test('lean:jax & !lean:mara & !lean:none'), true);

  restored.story.resume({ ...saved, lean: [100.9, 2.8] });
  deepEqual(restored.story.lean, { mara: 99, jax: 2 });
  restored.story.resume({ ...saved, lean: [-3, NaN] });
  deepEqual(restored.story.lean, { mara: 0, jax: 0 });
  restored.story.resume({ ...saved, lean: undefined });
  equal(restored.story.snapshot().lean, undefined);
  equal(restored.story.test('lean:none & !lean:mara & !lean:jax'), true);
}));

check('lean_replay', () => withLeanCall(() => {
  const w = new World(models, stacks);
  w.story.start();
  sayLeanReply(w, 0);
  equal(w.story.said, 'FIRST RASPUTIN');
  advanceLine(w);
  sayLeanReply(w, 0);
  deepEqual(w.story.lean, { mara: 1, jax: 0 });

  w.host.razzLook = 'f';
  w.story.resume(w.story.snapshot());
  sayLeanReply(w, 0);
  equal(w.story.said, 'FIRST RASPUTINA');
  deepEqual(w.story.lean, { mara: 1, jax: 0 });
  w.story.start();
  sayLeanReply(w, 0);
  deepEqual(w.story.lean, { mara: 1, jax: 0 });

  w.story.resume({ ...w.story.snapshot(), id: 'trench_run' });
  while (w.story.line >= 0 && !w.story.choosing) advanceLine(w);
  w.storyPick(w.host, 0);
  const sayReady = () => {
    while (w.story.line >= 0 && !w.story.choosing) advanceLine(w);
    equal(w.story.readyCheck, true);
    w.story.choices[0].lean = 'jax';
    w.storyPick(w.host, 0);
    while (w.story.line >= 0) advanceLine(w);
  };
  sayReady();
  deepEqual(w.story.lean, { mara: 1, jax: 1 });
  w.story.onEvent('woke');
  equal(w.story.retries, 1);
  equal(w.story.hail(), true);
  sayReady();
  deepEqual(w.story.lean, { mara: 1, jax: 1 });
}));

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
check('lean_vote', () => withLeanCall(() => {
  hw.story.start();
  advanceLine(hw);
  pump();
  equal(hw.storyParty().length, 3);
  equal(guests.every((g) => g.world.story.choosing), true);

  hw.storyPick(hw.host, 2);
  const first = guests[0].world;
  first.storyPick(first.host, 0);
  pump();
  equal(hw.story.choosing, true);
  deepEqual(hw.story.lean, { mara: 0, jax: 0 });

  const second = guests[1].world;
  second.storyPick(second.host, 0);
  pump();
  equal(hw.story.said, 'FIRST RASPUTIN');
  deepEqual(hw.story.lean, { mara: 1, jax: 0 });
  deepEqual(hw.sessionState().story?.lean, [1, 0]);
}));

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


function resumeBeat(w: World, id: string, flags: string[] = []): void {
  w.story.resume({ id, flags, timer: -1, log: [], complete: false, ending: '' });
  equal(w.story.id, id);
}

function chooseReply(w: World, match: (c: Choice) => boolean): void {
  while (w.story.talking && !w.story.choosing) advanceLine(w);
  const i = w.story.choices.findIndex(match);
  equal(i >= 0, true);
  w.storyPick(w.host, i);
  while (w.story.replying) advanceLine(w);
}

check('wreck_trigger', () => {
  const w = new World(models, stacks);
  w.loadSector(1, false);
  const wreck = w.wrecks.find((s) => s.label === 'WRECK OF THE HOLLOW QUEEN')!;
  const { x, y } = wreck;
  w.loadSector(0, false);
  resumeBeat(w, 'wreck');
  chooseReply(w, () => true);
  const pilot = w.host.ship;
  pilot.x = x;
  pilot.y = y;
  w.story.update(0.1);
  equal(w.story.id, 'wreck');

  w.loadSector(1, false);
  equal(w.objectivePos()?.label, 'HOLLOW QUEEN');
  const target = w.wrecks.find((s) => s.label === wreck.label)!;
  pilot.vx = pilot.vy = 0;
  const alongside = (gap: number): void => {
    pilot.x = x + Math.cos(target.heading) * (target.rad + gap);
    pilot.y = y - Math.sin(target.heading) * (target.rad + gap);
    w.update(1 / 60);
  };
  alongside(161);
  equal(w.story.id, 'wreck');
  alongside(159);
  equal(w.story.id, 'hive_call');
  equal(w.story.flags.has('wreck:ok'), true);
});

check('jax_ally', () => {
  for (const trust of [false, true]) {
    const w = new World(models, stacks);
    resumeBeat(w, 'jax_warning');
    chooseReply(w, (c) => !!c.set?.includes('jax:trust') === trust);
    equal(w.story.id, 'hunted');
    equal(w.story.flags.has('jax:trust'), trust);
    resumeBeat(w, 'ashgrave', [...w.story.flags]);
    chooseReply(w, () => true);
    chooseReply(w, (c) => c.act === 'ready');
    w.story.update(0.1);
    equal(w.ships.some((s) => s.alive && s.tag === 'boss'), true);
    const allies = w.ships.filter((s) => s.alive && s.tag === 'ally');
    deepEqual(allies.map((s) => [s.label, s.cls]), trust ? [["JAX STRAND'S CORSAIR", C_FIGHTER]] : []);
  }
  const soldOut = new World(models, stacks);
  resumeBeat(soldOut, 'jax_warning', ['sold_out']);
  while (soldOut.story.talking && !soldOut.story.choosing) advanceLine(soldOut);
  equal(soldOut.story.choosing, true);
  equal(soldOut.story.choices.some((c) => c.set?.includes('jax:trust')), false);
});

check('crew_call_session_only', () => {
  const w = new World(models, stacks, { multiplayer: true, story: true });
  equal(w.story.id, 'crew_call');
  equal(new World(models, stacks).story.id, 'call');
});

check('stages_unchanged', () => {
  for (const [id, predecessors] of [
    ['crew_call', ['call']],
    ['jax_intro', ['tail']],
    ['glasswake', ['reyes', 'broker']],
    ['wreck', ['cache_found', 'cache_lost']],
    ['jax_warning', ['offer', 'offer_terms']],
  ] as const) {
    for (const predecessor of predecessors) equal(BEAT[id]?.stage, BEAT[predecessor].stage, id);
  }
  equal(BEAT.jax_warning.stage, 8);
});

check('deacon_side', () => {
  const w = new World(models, stacks);
  const flags = ['deacon_trust', 'jax:trust'];
  const allies = () => ALLIES.filter((a) => w.story.test(a.if)).map((a) => a.id);
  resumeBeat(w, 'hunted', flags);
  const baseline = allies();
  for (const side of ['blame_deacon', 'defend_deacon']) {
    resumeBeat(w, 'hive_mara', flags);
    chooseReply(w, (c) => {
      if (!c.set?.includes(side)) return false;
      equal(c.go, undefined);
      equal(c.credits, undefined);
      equal(c.standing, undefined);
      return true;
    });
    equal(w.story.flags.has(side), true);
    equal(w.story.id, 'offer');
    w.story.skipInterlude();
    chooseReply(w, (c) => c.go === 'jax_warning');
    chooseReply(w, (c) => !c.set?.includes('jax:trust'));
    equal(w.story.id, 'hunted');
    deepEqual(allies(), baseline);
  }
});

console.log(failures ? `${failures} FAILED` : 'OK');
if (failures) process.exitCode = 1;
