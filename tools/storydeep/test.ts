import { equal, deepEqual } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Camera } from '../../src/render/camera';
import { FrameBuffer } from '../../src/render/framebuffer';
import { StackRenderer } from '../../src/render/stack';
import { buildModels } from '../../src/game/models';
import { DIFFICULTIES } from '../../src/game/difficulty';
import { C_DREADNOUGHT, C_FIGHTER, R_HELIOS, R_KAELOS } from '../../src/game/races';
import { addVoxelFile } from '../../src/game/shipModels';
import { interludeLine, journalEntries } from '../../src/game/quests';
import { EPISODES, SIDE_BEATS } from '../../src/game/sidestory';
import { ALLIES, BEAT, BEATS, CONTACTS, INTERLUDES, type Choice, type Line } from '../../src/game/story';
import { ASH_PATCHED, PARTY_TAG, World, type Pilot, type Ship } from '../../src/game/world';
import { MemoryNet } from '../../src/net/memory';
import { GuestSession, HostSession } from '../../src/net/session';
import { isEditableText, lineFields, openingDialogue, storyStructure } from './structure';

export const WRITTEN_CHAPTERS: number[] = [0, 1, 2, 3, 4, 5, 6];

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

function firstDifference(expected: unknown, actual: unknown, path = '$'): { path: string; expected: unknown; actual: unknown } | undefined {
  if (Object.is(expected, actual)) return undefined;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
      const diff = firstDifference(expected[i], actual[i], `${path}[${i}]`);
      if (diff) return diff;
    }
    return undefined;
  }
  if (!Array.isArray(expected) && !Array.isArray(actual) &&
      expected !== null && typeof expected === 'object' && actual !== null && typeof actual === 'object') {
    const before = expected as Record<string, unknown>;
    const after = actual as Record<string, unknown>;
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const nestedPath = /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
      const previous = Object.hasOwn(before, key) ? before[key] : undefined;
      const current = Object.hasOwn(after, key) ? after[key] : undefined;
      const diff = firstDifference(previous, current, nestedPath);
      if (diff) return diff;
    }
    return undefined;
  }
  return { path, expected, actual };
}

check('text_only', () => {
  const snapshot: unknown = JSON.parse(readFileSync('tools/storydeep/structure.json', 'utf8'));
  const diff = firstDifference(snapshot, storyStructure());
  if (diff) {
    const expected = JSON.stringify(diff.expected) ?? '<missing>';
    const actual = JSON.stringify(diff.actual) ?? '<missing>';
    throw new Error(`${diff.path}: snapshot ${expected}, current ${actual}`);
  }
});

interface StoryText {
  path: string;
  text: string;
  chapter: number;
  prose?: boolean;
  reply?: boolean;
  spoken?: boolean;
  gate?: boolean;
}

const tokens = new Set(['razz', 'fullname', 'FULLNAME', 'crew', 'missing']);
const forbiddenReplyTokens = new Set(['crew', 'razz', 'fullname']);

/** Problems with the shape of one object-form line: only say/if/who/rec; who a CONTACTS key; rec a boolean. */
function lineShapeErrors(line: object, label: string): string[] {
  const errors: string[] = [];
  const l = line as Record<string, unknown>;
  for (const key of Object.keys(l)) {
    if (!['say', 'if', 'who', 'rec'].includes(key)) errors.push(`${label}: unknown line field "${key}"`);
  }
  if (typeof l.say !== 'string') errors.push(`${label}: say must be a string`);
  if (l.if !== undefined && typeof l.if !== 'string') errors.push(`${label}: if must be a string`);
  if (l.who !== undefined && (typeof l.who !== 'string' || !Object.hasOwn(CONTACTS, l.who))) {
    errors.push(`${label}: who "${String(l.who)}" is not a CONTACTS key`);
  }
  if (l.rec !== undefined && typeof l.rec !== 'boolean') errors.push(`${label}: rec must be true or false`);
  return errors;
}
/** Filled by textEntries as it meets object-form lines; textLimitErrors reports them. */
const shapeErrors: string[] = [];

function* textEntries(value: unknown, path: string, chapter: number): Generator<StoryText> {
  if (typeof value === 'string') {
    yield { path, text: value, chapter };
  } else if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) yield* textEntries(item, `${path}[${i}]`, chapter);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, field] of Object.entries(value)) {
      const fieldPath = `${path}.${key}`;
      if (typeof field === 'string' && (isEditableText(key, value) ||
          (key === 'text' && Object.hasOwn(value, 'kind')) ||
          (key === 'who' && Object.hasOwn(value, 'deliver')) ||
          (key === 'foe' && Object.hasOwn(value, 'trigger')))) {
        const reply = key === 'concede' || (key === 'text' && Object.hasOwn(value, 'reply'));
        yield { path: fieldPath, text: field, chapter, prose: true, reply };
      } else if (Array.isArray(field) && lineFields.has(key)) {
        const flags = { chapter, prose: true, spoken: true, gate: key === 'gate' };
        for (const [i, line] of field.entries()) {
          const linePath = `${fieldPath}[${i}]`;
          if (typeof line === 'string') yield { path: linePath, text: line, ...flags };
          else if ('say' in line) {
            shapeErrors.push(...lineShapeErrors(line, `CH${chapter} ${linePath}`));
            yield { path: `${linePath}.say`, text: line.say, ...flags };
            if (line.if !== undefined) yield { path: `${linePath}.if`, text: line.if, chapter };
          } else yield* textEntries(line, linePath, chapter);
        }
      } else {
        yield* textEntries(field, fieldPath, chapter);
      }
    }
  }
}

function* storyText(): Generator<StoryText> {
  for (const beat of BEATS) yield* textEntries(beat, `BEATS.${beat.id}`, beat.chapter);
  for (const [id, interlude] of Object.entries(INTERLUDES)) {
    yield* textEntries(interlude, `INTERLUDES.${id}`, BEAT[id].chapter);
  }
  for (const ep of EPISODES) yield* textEntries(ep, `EPISODES.${ep.id}`, BEAT[ep.interlude].chapter);
  for (const beat of SIDE_BEATS) yield* textEntries(beat, `SIDE_BEATS.${beat.id}`, beat.chapter);
  yield* textEntries(ALLIES, 'ALLIES', 0);
  yield* textEntries(CONTACTS, 'CONTACTS', 0);
  const { THINK, CLASS_ROLES, CLASS_LINES, ...opening } = openingDialogue();
  yield* textEntries(opening, 'opening', 0);
  for (const [key, text] of Object.entries(THINK)) {
    yield { path: `opening.THINK.${key}`, text, chapter: 0, prose: true };
  }
  for (const [key, lines] of Object.entries({ CLASS_ROLES, CLASS_LINES })) {
    for (const [i, text] of lines.entries()) {
      yield { path: `opening.${key}[${i}]`, text, chapter: 0, prose: true };
    }
  }
}

/** True if, for every combination of the flags its conditions name, at least one line shows. */
function covers(lines: Line[]): boolean {
  if (lines.some((line) => typeof line === 'string')) return true;
  const conds = lines.map((line) => (line as { if: string }).if);
  if (conds.some((c) => !c)) return true;
  const atoms = [...new Set(conds.flatMap((c) => c.split(/[|&]/).map((t) => t.trim().replace(/^!/, ''))))];
  if (!atoms.length || atoms.length > 12) return false;
  const holds = (c: string, on: Set<string>) => c.split('|').some((alt) => alt.split('&').every((t) => {
    const k = t.trim();
    return k.startsWith('!') ? !on.has(k.slice(1)) : on.has(k);
  }));
  for (let m = 0; m < 1 << atoms.length; m++) {
    const on = new Set(atoms.filter((_, i) => m & (1 << i)));
    if (!conds.some((c) => holds(c, on))) return false;
  }
  return true;
}

function textLimitErrors(): string[] {
  const errors: string[] = [];
  const requireLine = (lines: Line[], path: string) => {
    if (!covers(lines)) errors.push(`${path}: some players would see no line (add an unconditional line, or cover every case)`);
  };
  for (const [table, list] of [['BEATS', BEATS], ['SIDE_BEATS', SIDE_BEATS]] as const) {
    for (const beat of list) {
      const label = `CH${beat.chapter} ${table}.${beat.id}`;
      requireLine(beat.lines, `${label}.lines`);
      const labels = new Set<string>();
      for (const [i, choice] of (beat.choices ?? []).entries()) {
        if (labels.has(choice.text)) {
          errors.push(`${label}.choices[${i}].text: duplicate reply label (${JSON.stringify(choice.text)})`);
        }
        labels.add(choice.text);
      }
      if (beat.decisive && labels.has(beat.decisive.concede)) {
        errors.push(`${label}.decisive.concede: duplicate reply label (${JSON.stringify(beat.decisive.concede)})`);
      }
    }
  }
  for (const ep of EPISODES) {
    const ch = BEAT[ep.interlude].chapter, label = `CH${ch} EPISODES.${ep.id}`;
    requireLine(ep.offer, `${label}.offer`);
    requireLine(ep.take.reply, `${label}.take.reply`);
    requireLine(ep.later.reply, `${label}.later.reply`);
    if (ep.take.text === ep.later.text) {
      errors.push(`${label}.later.text: duplicate reply label (${JSON.stringify(ep.later.text)})`);
    }
  }
  for (const [id, interlude] of Object.entries(INTERLUDES)) {
    for (const [key, lines] of Object.entries(interlude)) {
      if (Array.isArray(lines) && lineFields.has(key)) requireLine(lines, `CH${BEAT[id].chapter} INTERLUDES.${id}.${key}`);
    }
  }
  for (const { path, text, chapter, prose, reply, spoken, gate } of storyText()) {
    const label = `CH${chapter} ${path}`;
    const describe = (message: string) => `${label}: ${message} (${JSON.stringify(text)})`;
    if (path.startsWith('opening.') || !(reply || spoken)) {
      if (/[{}]/.test(text)) errors.push(describe('braces are allowed only in story lines and story reply labels'));
    } else {
      const bare = text.replace(/\{([^{}]*)\}/g, (token, name: string) => {
        if (!tokens.has(name)) errors.push(describe(`unknown token ${token}`));
        if (reply && forbiddenReplyTokens.has(name)) errors.push(describe(`token ${token} is forbidden in reply labels`));
        return '';
      });
      if (/[{}]/.test(bare)) errors.push(describe('unmatched token brace'));
    }
    if (!prose) continue;
    // A journal paragraph (an interlude's why) is wrapped by the journal, so it may run longer than a spoken line.
    // 116 is what the comms box fits (tools/story/routes.ts checks the same).
    // The opening's own talking box (OpeningScene.drawPanel) wraps and grows to fit, so its lines may run to 220.
    const limit = reply ? 32 : path.endsWith('.why') ? 200 : path.startsWith('opening.') ? 220 : 116;
    // The existing story exceeds both length limits in chapters awaiting a rewrite.
    if (WRITTEN_CHAPTERS.includes(chapter) && text.length > limit) {
      errors.push(describe(`${text.length} characters, limit ${limit}`));
    }
    if (reply) {
      const caps = text.replace(/\{(?:FULLNAME|crew|razz|fullname)\}/g, '');
      if (caps !== caps.toUpperCase()) errors.push(describe('reply label is not uppercase'));
    }
    if (/[^\x20-\x7e]/.test(text)) errors.push(describe('non-ASCII character'));
    if (gate && !text.includes('{missing}')) errors.push(describe('gate line needs {missing}'));
    for (const [placeholder, chapterNumber] of text.matchAll(/\[CH(\d+)|\[[A-Z][A-Z0-9_]*(?=\s|\])/g)) {
      const owner = chapterNumber === undefined ? chapter : Number(chapterNumber);
      if (WRITTEN_CHAPTERS.includes(owner)) errors.push(describe(`remaining ${placeholder} placeholder`));
    }
    const namesRazz = text.includes('{razz}') || text.includes('{fullname}') || /\bRazz\b/i.test(text);
    if (namesRazz && /\b(?:he|she|him|her|his|hers)\b/i.test(text)) {
      console.warn(`  warn  ${describe('Razz and a pronoun appear together')}`);
    }
  }
  errors.push(...shapeErrors);
  return errors;
}

check('line_shape', () => {
  const ok = { say: 'Kid.', who: 'corwin', rec: true };
  deepEqual(lineShapeErrors(ok, 'x'), []);
  deepEqual(lineShapeErrors({ say: 'Hi.', if: 'a' }, 'x'), []);
  deepEqual(lineShapeErrors({ say: 'Hi.', who: 'mara' }, 'x'), []);
  equal(lineShapeErrors({ say: 'Hi.', who: 'nobody' }, 'x').length, 1);
  equal(lineShapeErrors({ say: 'Hi.', who: 'toString' }, 'x').length, 1);
  equal(lineShapeErrors({ say: 'Hi.', rec: 'yes' }, 'x').length, 1);
  equal(lineShapeErrors({ say: 'Hi.', speaker: 'mara' }, 'x').length, 1);
  // The 116-character limit still applies to a line with a speaker.
  const long = BEAT.call.lines.slice();
  BEAT.call.lines = [...long, { who: 'corwin', rec: true, say: 'x'.repeat(117) }];
  shapeErrors.length = 0;
  try {
    const errors = textLimitErrors();
    equal(errors.some((e) => e.includes('117') || e.includes('x'.repeat(117))), true, 'long recording line is rejected');
    BEAT.call.lines = [...long, { who: 'nobody', say: 'Hello.' }];
    shapeErrors.length = 0;
    equal(textLimitErrors().some((e) => e.includes('"nobody" is not a CONTACTS key')), true, 'bad who is rejected');
  } finally { BEAT.call.lines = long; shapeErrors.length = 0; }
});

check('speaker_lines', () => {
  const w = new World(models, stacks);
  openCall(w, [
    'Mara one.',
    { who: 'corwin', rec: true, say: 'Kid, {razz}.' },
    { who: 'jax', say: 'Jax, live.' },
    { if: 'look:f', who: 'corwin', say: 'Only for her.' },
    { if: '!look:f', who: 'jax', rec: true, say: 'Only for him.' },
    'Mara again.',
  ]);
  const s = w.story;
  equal(s.speaker, 'mara'); equal(s.recording, false); equal(s.text, 'Mara one.');
  advanceLine(w);
  equal(s.speaker, 'corwin'); equal(s.recording, true); equal(s.text, 'Kid, Razz.');
  advanceLine(w);
  equal(s.speaker, 'jax'); equal(s.recording, false); equal(s.text, 'Jax, live.');
  advanceLine(w);
  equal(s.speaker, 'jax'); equal(s.recording, true); equal(s.text, 'Only for him.');
  advanceLine(w);
  equal(s.speaker, 'mara'); equal(s.recording, false); equal(s.text, 'Mara again.');
  // Nothing but the words reaches the journal, the typewriter or the channel.
  for (const entry of s.log) equal(/corwin|"say"|"rec"/.test(entry), false, entry);
});

check('speaker_conditional_lines', () => {
  const w = new World(models, stacks);
  openCall(w, ['Hi.', { if: 'look:f', who: 'corwin', rec: true, say: 'Her.' }, 'Bye.']);
  deepEqual(w.story.channel([]).script, ['Hi.', 'Bye.']);
  equal(w.story.channel([]).who, undefined, 'no speakers: the channel stays as before');
});

check('speaker_replies_and_epilogue', () => {
  const w = new World(models, stacks);
  const beat = BEAT.call, originalLines = beat.lines, originalChoices = beat.choices;
  beat.lines = ['Q?'];
  beat.choices = [{ text: 'Why?', reply: [{ who: 'corwin', rec: true, say: 'Because.' }, 'And so.'] }];
  try {
  w.story.start();
  advanceLine(w);
  equal(w.story.choosing, true);
  w.storyPick(w.host, 0);
  equal(w.story.speaker, 'corwin'); equal(w.story.recording, true); equal(w.story.text, 'Because.');
  const ch = w.story.channel([]);
  deepEqual(ch.who, ['corwin', '']); deepEqual(ch.rec, [true, false]);
  advanceLine(w);
  equal(w.story.speaker, 'mara'); equal(w.story.recording, false); equal(w.story.text, 'And so.');
  } finally { beat.lines = originalLines; beat.choices = originalChoices; }
});
check('text_limits', () => {
  const errors = textLimitErrors();
  if (errors.length) throw new Error(`\n${errors.join('\n')}`);
});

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
  equal(w.story.replying, true);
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
  w.story.resume({ id, keys: 1, flags, timer: -1, log: [], complete: false, ending: '' });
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

check('saved_reply_is_committed', () => {
  for (const trust of [false, true]) {
    const original = new World(models, stacks);
    resumeBeat(original, 'jax_warning');
    while (original.story.talking && !original.story.choosing) advanceLine(original);
    const choices = original.story.choices;
    const trustIndex = choices.findIndex((c) => c.set?.includes('jax:trust'));
    const worryIndex = choices.findIndex((c) => c.lean === 'jax');
    original.storyPick(original.host, trust ? trustIndex : worryIndex);
    equal(original.story.replying, true);
    const saved = JSON.parse(JSON.stringify(original.saveState()));

    const restored = new World(models, stacks);
    restored.loadState(saved);
    equal(restored.story.replying, true);
    equal(restored.story.said, original.story.said);
    restored.storyPick(restored.host, trust ? worryIndex : trustIndex);
    while (restored.story.replying) advanceLine(restored);
    equal(restored.story.id, 'hunted');
    equal(restored.story.flags.has('jax:trust'), trust);
    equal(restored.story.lean.jax, trust ? 0 : 1);
  }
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

const ch5Closes = ['end_legacy', 'end_captain', 'end_ashes', 'end_escape', 'end_pawn'];

check('ch5_not_complete', () => {
  const w = new World(models, stacks);
  for (const id of ch5Closes) {
    resumeBeat(w, id);
    chooseReply(w, () => true);
    equal(w.story.complete, false, id);
    equal(w.story.id, 'ghost_signal', id);
    equal(w.story.interlude?.contact, 'razz', id);
    deepEqual(w.story.interlude?.goals.map((g) => [g.kind, g.kind === 'rating' ? g.gate : g.n]),
      [['repair', 1], ['earn', 1000], ['contract', 1], ['rating', 'ghost_signal']], id);
    w.story.skipInterlude();
    equal(w.story.current?.target, 'KESTREL HAVEN', id);
  }
});

check('saved_reply_pays_once', () => {
  const w = new World(models, stacks);
  resumeBeat(w, 'offer_terms');
  while (w.story.talking && !w.story.choosing) advanceLine(w);
  const base = w.host.credits;
  w.storyPick(w.host, w.story.choices.findIndex((c) => c.text === 'DEAL.'));
  const paid = w.host.credits - base;
  equal(paid, 5000);
  equal(w.story.replying, true);
  const saved = JSON.parse(JSON.stringify(w.saveState()));
  const r = new World(models, stacks);
  r.loadState(saved);
  equal(r.story.replying, true);
  equal(r.story.flags.has('sold_out'), true);
  while (r.story.replying) advanceLine(r);
  while (w.story.replying) advanceLine(w);
  equal(r.story.id, 'mara_cuts');
  equal(w.story.id, 'mara_cuts');
  equal(r.host.credits, w.host.credits, 'finishing the resumed reply pays what the unsaved run paid, no more');
  equal(r.story.flags.has('sold_out'), true);
});

check('interlude_ready_goal_lapses', () => {
  const w = new World(models, stacks);
  w.story.resume(oldSave('end_legacy', true));
  const saved = w.story.snapshot();
  const il = saved.interlude!;
  // Razz previously deferred, so the goals can be met at a check-in without an automatic call.
  w.story.resume({ ...saved, interlude: { ...il, t: il.next - 1, earned: 1000, jobs: 1, hush: true } });
  w.storyRating = () => 10000;
  const ship = w.host.ship;
  ship.hull = ship.hullMax;
  w.story.update(1);
  equal(w.story.goalsMet, true);
  while (w.story.talking && !w.story.choosing) advanceLine(w);
  const ready = w.story.choices.findIndex((c) => c.act === 'ready');
  equal(ready >= 0, true);
  w.storyPick(w.host, ready);
  equal(w.story.replying, true);

  ship.hull--;
  while (w.story.replying) advanceLine(w);
  equal(w.story.goalsMet, false);
  equal(w.story.text.includes(w.story.missing()[0]), true);
  const missed = w.story.snapshot().interlude!;
  equal(missed.hush, false);
  equal(missed.next, missed.t + INTERLUDES.ghost_signal.checkIn);
  while (w.story.talking) advanceLine(w);

  ship.hull = ship.hullMax;
  w.story.update(1);
  equal(w.story.talking, true);
  while (w.story.interlude && w.story.talking) advanceLine(w);
  equal(w.story.current?.id, 'ghost_signal');
});

check('ghost_signal_requires_docking', () => {
  const w = new World(models, stacks);
  resumeBeat(w, 'ghost_signal');
  while (w.story.talking) advanceLine(w);
  const home = w.stations.find((st) => st.def.name === 'KESTREL HAVEN')!;
  w.host.ship.x = home.x + home.dockRange + 100;
  w.host.ship.y = home.y;
  w.story.update(0.1);
  equal(w.story.id, 'ghost_signal');
  equal(w.story.hasKey('chart'), false);
  equal(w.unlocked(4), false);

  w.dock(w.host, home);
  w.story.update(0.1);
  equal(w.story.id, 'ghost_found');
  equal(w.story.hasKey('chart'), true);
  equal(w.unlocked(4), true);
});

check('ghost_signal_interlude_text', () => {
  const w = new World(models, stacks);
  resumeBeat(w, 'end_legacy');
  chooseReply(w, () => true);
  equal(interludeLine(w), 'STORY: HEAD HOME TO KESTREL HAVEN WHEN YOU ARE READY - J');
  equal(journalEntries(w, w.host)[0]?.title, 'INTERLUDE: TIME TO GO HOME');
});

check('ch6_complete', () => {
  const w = new World(models, stacks);
  for (const id of ['end_open', 'end_dark', 'end_sold', 'end_quiet']) {
    resumeBeat(w, id);
    chooseReply(w, () => true);
    equal(w.story.complete, true, id);
    equal(w.story.ending, id);
    equal(w.story.endingTitle, BEAT[id].ending);
    // The epilogue is written (no placeholder) and says something on a plain route.
    equal(w.story.epilogue.length > 0 && !w.story.epilogue.includes('[CH6'), true, `${id} epilogue`);
    w.story.resume(w.story.snapshot());
    equal(w.story.complete, true);
    equal(w.story.id, id);
  }
});

check('ch6_shard_lines', () => {
  // Every way chapters 4-5 can end leaves the shard and the cache core somewhere: each ending says where, exactly once.
  // (The shard travels in Corwin's sealed case: "The sealed case went with the drawings" and "I've still got the case"
  // say where it went.)
  const SHARD = /shard|cache|sealed case|the case\b/i;
  const routes: string[][] = [];
  for (const took of [[], ['hunted:fail'], ['sold_out']]) {
    for (const end of [['ashgrave:ok'], ['ashgrave:captured'], ['ashgrave:fail'], ['trench_run:fail']]) routes.push([...took, ...end]);
  }
  routes.push(['sold_out', 'double_cross:fail', 'end_pawn:ok']);
  // Brightline took the cache core at Graxis (chapter 4): every route again, with the core lost.
  for (const r of [...routes]) routes.push([...r, 'cache_lost:fail']);
  for (const id of ['end_open', 'end_dark', 'end_sold', 'end_quiet']) {
    for (const field of ['lines', 'epilogue'] as const) {
      for (const flags of routes) {
        const w = new World(models, stacks);
        for (const f of flags) w.story.flags.add(f);
        // One statement: the rows that say it share one condition and sit together, as one speech that may run over
        // several comms boxes (the 2026-12-15 dialogue says it in two or three rows).
        const ls = BEAT[id][field] ?? [];
        const said = ls.map((l, i) => ({ l, i }))
          .filter(({ l }) => typeof l !== 'string' && SHARD.test(l.say) && w.story.test(l.if));
        const conds = new Set(said.map(({ l }) => (typeof l === 'string' ? '' : l.if ?? '')));
        const cond = [...conds][0];
        const together = said.length > 0 && ls.slice(said[0].i, said[said.length - 1].i + 1)
          .every((l) => typeof l !== 'string' && (l.if ?? '') === cond);
        equal(conds.size === 1 && together && cond !== '', true,
          `${id}.${field} with ${flags.join(' ')}: ${said.map(({ l }) => typeof l === 'string' ? l : `[${l.if ?? ''}] ${l.say}`).join(' | ')}`);
      }
    }
  }
});

check('migrate_mid', () => {
  const w = new World(models, stacks);
  resumeBeat(w, 'reyes');
  equal(w.story.interlude, null);
  equal(w.story.talking, true);
});

function oldSave(id: string, complete = false) {
  return { id, flags: ['deacon_trust'], timer: -1, log: ['PROOF FOUND.'], complete, ending: complete ? id : '' };
}

function checkMigration(w: World): void {
  equal(w.story.complete, false);
  equal(w.unlocked(4), true, 'the old route to the Maw stays open');
  equal(w.story.id, 'ghost_signal');
  equal(w.story.speaker, 'razz');
  equal(w.story.talking, false);
  const il = w.story.snapshot().interlude!;
  equal(il.next - il.t, 20);
  equal(w.story.flags.has('deacon_trust'), true);
  deepEqual(w.story.log, ['PROOF FOUND.']);
}

check('migrate_retired', () => {
  const w = new World(models, stacks);
  for (const id of ['long_call', 'long_trail', 'long_found', 'reckoning', 'end_reckoning', 'end_loose']) {
    w.story.resume(oldSave(id, id.startsWith('end_')));
    checkMigration(w);
  }
});

check('migrate_old_ending', () => {
  const w = new World(models, stacks);
  for (const id of ch5Closes) {
    w.story.resume(oldSave(id, true));
    checkMigration(w);
  }
});

check('migrate_session', () => {
  const w = new World(models, stacks, { multiplayer: true, story: true });
  w.loadSession({ ...w.sessionState(), story: oldSave('long_trail') });
  checkMigration(w);
  const network = new MemoryNet();
  let now = 5000;
  const h = new HostSession(w, network.host('MIGRATE'), { now: () => now, epoch: () => 0, hulls: [{ race: R_HELIOS, cls: C_FIGHTER }] });
  const g = new GuestSession(new World(models, stacks, { mirror: true }), network.join(), { name: 'New pilot', hull: 0, now: () => now });
  const tick = () => {
    network.pump(now += 1000 / 60);
    h.before();
    h.after(1 / 60);
    g.before();
  };
  for (let i = 0; i < 60; i++) tick();
  h.launch();
  for (let i = 0; i < 60; i++) tick();
  equal(g.state, 'playing');
  equal(g.world.story.id, 'ghost_signal');
  equal(g.world.story.interlude?.contact, 'razz');
  equal(g.world.story.complete, false);
  deepEqual(g.world.story.log, w.story.log);
});

check('choice_split', () => {
  for (const picks of [[0, 1, 0], [1, 1, 1], [2]]) {
    const party = picks.length > 1;
    const w = new World(models, stacks, { multiplayer: party, story: true });
    const voters = [w.host];
    if (party) voters.push(w.addPilot({ name: 'Ana' }), w.addPilot({ name: 'Bo' }));
    resumeBeat(w, 'the_choice');
    while (w.story.talking && !w.story.choosing) advanceLine(w);
    deepEqual(w.story.choices.map((c) => c.text), ['RELEASE IT', 'SHUT THE GATES', 'SELL IT']);
    for (let i = 0; i < picks.length; i++) w.storyPick(voters[i], picks[i]);
    equal(w.story.test('choice:split'), party && picks.some((pick) => pick !== picks[0]));
    while (w.story.replying) advanceLine(w);
    equal(w.story.id, ['end_open', 'end_dark', 'end_sold'][picks[0]]);
  }
});

type StandWorld = {
  damage(s: Ship, dmg: number, x: number, y: number, z: number, attacker: Ship): void;
  kill(s: Ship, killer: Ship): void;
  capture(pilot: Pilot, s: Ship): void;
  keepStoryFight(dt: number): void;
};
const standWorld = (w: World): StandWorld => w as unknown as StandWorld;
const standBoss = (w: World): Ship | undefined => w.ships.find((s) => s.alive && s.tag === 'boss');

function chooseStandReply(w: World, act?: Choice['act']): void {
  while (w.story.talking && !w.story.choosing) advanceLine(w);
  const i = w.story.choices.findIndex((c) => c.act === act);
  equal(i >= 0, true);
  for (const pilot of w.storyParty()) w.storyPick(pilot, i);
  while (w.story.replying) advanceLine(w);
}

function atStand(flags: string[], difficulty = 1, party = false, sector = 4): World {
  const w = new World(models, stacks, { multiplayer: party, story: true });
  w.difficulty = difficulty;
  if (party) w.addPilot({ name: 'Ana' });
  w.loadSector(sector, false);
  resumeBeat(w, 'last_stand', flags);
  chooseStandReply(w);
  equal(standBoss(w), undefined);
  return w;
}

function readyStand(w: World): void {
  chooseStandReply(w, 'ready');
  w.story.update(0.1);
}

check('stand_ashgrave', () => {
  for (const flags of [[], ['ashgrave:fail', 'trench_run:ok']]) {
    const w = atStand(flags);
    readyStand(w);
    const boss = standBoss(w)!;
    equal(boss.label, 'ASHGRAVE (HALVARN, PATCHED)');
    equal(boss.shield, boss.shieldMax);
    equal(w.bellowsT, 0);
    standWorld(w).kill(boss, w.host.ship);
    equal(w.story.id, 'the_choice');
    equal(w.story.flags.has('last_stand:ok'), true);
  }
});

check('stand_flagship', () => {
  for (const flag of ['ashgrave:ok', 'ashgrave:captured']) {
    for (let i = 0; i < DIFFICULTIES.length; i++) {
      const w = atStand([flag], i);
      readyStand(w);
      const boss = standBoss(w)!;
      equal(boss.label, 'SOVEREIGN DAWN');
      equal(boss.race, R_HELIOS);
      equal(boss.cls, C_DREADNOUGHT);
      equal(boss.hull, Math.round(Math.round(boss.def.hull * w.diff.ashHull) * ASH_PATCHED));
      equal(boss.shield, Math.round(Math.round(boss.def.shield * w.diff.ashShield) * ASH_PATCHED));
      equal(w.bellowsT, 0);
      const p = w.host.ship;
      p.shield = 100;
      standWorld(w).damage(p, 10, p.x, p.y, p.z, boss);
      const damage = 10 * (p.mounts.length ? w.diff.cap : w.diff.wdmg) * w.diff.ashDmg;
      equal(p.shield, 100 - damage);
    }
  }
});

check('stand_retry', () => {
  const w = atStand(['ashgrave:ok', 'jax:trust']);
  readyStand(w);
  const boss = standBoss(w)!;
  equal(w.ships.some((s) => s.alive && s.tag === 'ally' && s.target === boss), true);
  standWorld(w).kill(w.host.ship, boss);
  equal(w.story.id, 'last_stand');
  equal(w.story.waiting, true);
  equal(w.story.retries, 1);
  equal(w.story.complete, false);
  equal(w.story.flags.has('last_stand:fail'), false);
  equal(standBoss(w), undefined);
  equal(w.ships.some((s) => s.alive && s.tag === 'ally'), false);
  w.loadSector(4, false);
  w.host.ship.alive = true;
  w.host.deadTimer = 0;
  w.story.update(7);
  readyStand(w);
  equal(standBoss(w)?.label, 'SOVEREIGN DAWN');
});

check('stand_concede', () => {
  const w = atStand([]);
  chooseReply(w, (c) => c.act === 'concede' && c.text === 'LET THEM TAKE HIM');
  equal(w.story.id, 'end_quiet');
  equal(w.story.flags.has('last_stand:conceded'), true);
  equal(w.story.flags.has('last_stand:fail'), true);
  equal(standBoss(w), undefined);
  chooseReply(w, () => true);
  equal(w.story.ending, 'end_quiet');
});

check('stand_board', () => {
  for (const flags of [[], ['ashgrave:captured']]) {
    const w = atStand(flags);
    readyStand(w);
    const boss = standBoss(w)!;
    equal(w.boardable(w.host, boss), false);
    boss.shield = 0;
    equal(w.boardable(w.host, boss), true);
    standWorld(w).capture(w.host, boss);
    equal(w.story.id, 'the_choice');
    equal(w.story.flags.has('last_stand:captured'), true);
    equal(w.story.flags.has('last_stand:ok'), false);
  }
});

check('stand_party', () => {
  for (const flags of [['ashgrave:fail'], ['ashgrave:ok']]) {
    const solo = atStand(flags);
    readyStand(solo);
    const base = standBoss(solo)!;
    const w = atStand(flags, 1, true);
    readyStand(w);
    const boss = standBoss(w)!;
    equal(w.storyScale > 1, true);
    equal(boss.hullMax, Math.round(base.hullMax * w.storyScale));
    equal(boss.shieldMax, Math.round(base.shieldMax * w.storyScale));
    equal(w.ships.some((s) => s.alive && s.tag === PARTY_TAG), true);
  }
});

check('stand_keep_fight', () => {
  for (const flags of [['ashgrave:fail'], ['ashgrave:ok']]) {
    const w = atStand(flags, 1, false, 3);
    readyStand(w);
    equal(standBoss(w), undefined);
    w.loadSector(4, false);
    equal(w.objectivePos()?.label, "TITAN'S MAW");
    w.story.update(0.1);
    const boss = standBoss(w)!;
    equal(Math.round(Math.hypot(boss.x - w.host.ship.x, boss.y - w.host.ship.y)), 3600);
    boss.hull = Math.round(boss.hullMax * 0.4);
    boss.shield = Math.round(boss.shieldMax * 0.3);
    standWorld(w).keepStoryFight(0.1);
    w.loadSector(3, false);
    standWorld(w).keepStoryFight(5);
    equal(standBoss(w), undefined);
    w.loadSector(4, false);
    standWorld(w).keepStoryFight(5);
    const back = standBoss(w)!;
    deepEqual([back.label, back.hullMax, back.shieldMax, back.hull, back.shield],
      [boss.label, boss.hullMax, boss.shieldMax, boss.hull, boss.shield]);
  }
});

check('choice_settle', () => {
  const w = new World(models, stacks);
  resumeBeat(w, 'the_choice');
  w.story.settle('ok');
  equal(w.story.id, 'end_open');
  equal(w.story.complete, false);
  w.story.settle('ok');
  equal(w.story.ending, 'end_open');
});

console.log(failures ? `${failures} FAILED` : 'OK');
if (failures) process.exitCode = 1;
