import { ALLIES, BEATS, CONTACTS, INTERLUDES, INTERLUDE_MIN, INTERLUDE_PAY, START } from '../../src/game/story';
import { EPISODES, SIDE_BEATS } from '../../src/game/sidestory';
import { ANSWER, CALL, CLASS_LINES, CLASS_ROLES, GRUMBLE, STARTERS, THINK } from '../../src/ui/opening';

export const lineFields = new Set([
  'lines', 'reply', 'ask', 'again', 'readyReply', 'waitReply', 'concedeReply', 'epilogue', 'proof',
  'close', 'busy', 'call', 'gate', 'check', 'goReply', 'offer',
]);
const textFields = new Set([
  'text', 'title', 'objective', 'failText', 'log', 'logFail', 'logCaptured', 'logAlone',
  'rec', 'waiting', 'concede', 'concedeLog', 'chapterTitle', 'ending', 'why', 'deliver', 'bounty', 'bar', 'role', 'blurb',
]);

export function isEditableText(key: string, owner: object): boolean {
  // Goal descriptions and offer.who are part of the mission data.
  return textFields.has(key) && !(key === 'text' && Object.hasOwn(owner, 'kind'));
}

export function openingDialogue() {
  return { CALL: { m: CALL('m'), f: CALL('f') }, GRUMBLE, ANSWER, THINK, STARTERS, CLASS_ROLES, CLASS_LINES };
}

function hasEffect(choice: object): boolean {
  return ['set', 'credits', 'standing', 'go'].some((key) => Object.hasOwn(choice, key));
}

function normalise(value: unknown): unknown {
  if (typeof value === 'function') return '<fn>';
  if (Array.isArray(value)) return value.map(normalise);
  if (value === null || typeof value !== 'object') return value;

  const result: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (key === 'choices' && Array.isArray(field)) {
      // Keep when talk-only replies are available without freezing their wording or count.
      const conditions = [...new Set(field.filter((choice) => !hasEffect(choice)).map((choice) => choice.if ?? ''))];
      if (conditions.length) result.talkOnlyConditions = conditions.sort();
      const choices = field.filter(hasEffect);
      if (choices.length) result[key] = choices.map(normalise);
    } else if (key === 'lean' && Object.hasOwn(value, 'reply')) {
      continue;
    } else if (Array.isArray(field) && lineFields.has(key)) {
      result[key] = '<lines>';
    } else if (typeof field === 'string' && isEditableText(key, value)) {
      result[key] = key === 'ending' && field ? '<text>' : '';
    } else {
      result[key] = normalise(field);
    }
  }
  return result;
}

export function storyStructure(): unknown {
  const opening = openingDialogue();
  const call = (items: ReturnType<typeof CALL>) => items.map((item) =>
    'ask' in item ? { ask: item.ask.filter(hasEffect).map(normalise) } : normalise(item));
  return {
    BEATS: normalise(BEATS),
    INTERLUDES: normalise(INTERLUDES),
    EPISODES: normalise(EPISODES),
    SIDE_BEATS: normalise(SIDE_BEATS),
    ALLIES: structuredClone(ALLIES),
    CONTACTS: structuredClone(CONTACTS),
    START,
    INTERLUDE_MIN,
    INTERLUDE_PAY,
    opening: {
      CALL: { m: call(opening.CALL.m), f: call(opening.CALL.f) },
      GRUMBLE: normalise(opening.GRUMBLE),
      ANSWER: normalise(opening.ANSWER),
      THINK: Object.fromEntries(Object.keys(opening.THINK).map((key) => [key, ''])),
      STARTERS: normalise(opening.STARTERS),
      CLASS_ROLES: opening.CLASS_ROLES.map(() => ''),
      CLASS_LINES: opening.CLASS_LINES.map(() => ''),
    },
  };
}
