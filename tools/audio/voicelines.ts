/**
 * The story's spoken lines as JSON, for tools/audio/make_voices.py: every script the story can put on the comm
 * channel, each line with its speaker as the game works it out (src/game/story.ts, `get speaker`): a line's own
 * `who`, else
 *   - a beat's lines, replies and READY questions and answers: the beat's contact;
 *   - an interlude's `close` (said as the beat before it ends): the contact of each beat that can lead into it
 *     (Story.finish pauses with that beat's contact), so one close may be said by more than one character; each
 *     speaker's copy leaves out the lines whose condition cannot hold after their beats' outcomes (the game skips
 *     those lines too, so what is left runs together as it does on the comm);
 *   - an interlude's other calls (busy, call, gate, check and the answers to them): the interlude's contact;
 *   - a side episode's offer and its answers: the episode's contact; a side beat's scripts: its contact.
 * The words keep their {fullname} / {razz} / {crew} tokens; make_voices.py fills them in as the game does.
 *
 *   npx rolldown tools/audio/voicelines.ts --file .gallery/voicelines.mjs --platform node && node .gallery/voicelines.mjs
 */
import { ANSWER, call, GRUMBLE, THINK } from '../../src/ui/openingLines';
import { BEAT, BEATS, CONTACTS, INTERLUDES, type Line, type Route } from '../../src/game/story';
import { EPISODES, SIDE_BEATS } from '../../src/game/sidestory';

interface Spoken { who: string; say: string; if?: unknown; rec?: boolean }
interface Script { beat: string; path: string; lines: Spoken[] }

/** A beat's fields that hold a script (the journal's summaries, `epilogue` and `proof`, are read, not spoken). */
const SCRIPT = /^(lines|reply|ask|again|\w+Reply)$/;
/** An interlude's scripts said by its own contact (its `close` is said by whoever ended the beat before it). */
const IL_SCRIPTS = ['busy', 'call', 'gate', 'check', 'goReply', 'waitReply'] as const;

const openingScript: Script = {
  beat: 'opening',
  path: 'opening',
  lines: [
    GRUMBLE, ANSWER,
    ...call('{fullname}').flatMap((item) => 'ask' in item
      ? item.ask.flatMap((option) => option.reply.map((text) => ({ who: 'telk', text })))
      : [item]),
    ...Object.values(THINK).map((text) => ({ who: 'razz', text })),
  ].map(({ who, text }) => ({ who, say: text })),
};

const out: Script[] = [openingScript];

function spoken(l: Line, contact: string): Spoken {
  if (typeof l === 'string') return { who: contact, say: l };
  const who = l.who && Object.prototype.hasOwnProperty.call(CONTACTS, l.who) ? l.who : contact;
  return { who, say: l.say, if: l.if, rec: l.rec };
}

function script(beat: string, path: string, ls: Line[], contact: string): void {
  out.push({ beat, path, lines: ls.map((l) => spoken(l, contact)) });
}

function walk(v: unknown, path: string, beat: string, contact: string): void {
  if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, beat, contact));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      const at = path ? `${path}.${k}` : k;
      if (SCRIPT.test(k) && Array.isArray(x)) script(beat, at, x as Line[], contact);
      else walk(x, at, beat, contact);
    }
  }
}

const targets = (r: Route | undefined): string[] => (r === undefined ? [] : typeof r === 'string' ? [r] : r.map((b) => b.to));

/** How a beat can end (each sets the flag `<beat>:<outcome>`, and a beat ends once). */
const OUTCOMES = ['ok', 'fail', 'captured'] as const;
type Ending = { id: string; o: (typeof OUTCOMES)[number] };

/**
 * Whether a line's condition can hold once beat `id` has ended with outcome `o`, every other flag unknown
 * (story.ts `matches`: alternatives split by |, terms by &, a ! term must not hold).
 */
function possible(cond: unknown, { id, o }: Ending): boolean {
  if (typeof cond !== 'string' || !cond) return true;
  const known = (flag: string): boolean | undefined =>
    flag === `${id}:${o}` ? true : OUTCOMES.some((x) => x !== o && flag === `${id}:${x}`) ? false : undefined;
  return cond.split('|').some((alt) => alt.split('&').every((t) => {
    const k = t.trim(), not = k.startsWith('!'), v = known(not ? k.slice(1) : k);
    return v === undefined || v !== not;
  }));
}

// The story's beats.
for (const b of BEATS) walk(b, '', b.id, b.contact);

// The interludes: who can close each, after which endings (a beat whose way on for that outcome, by its routes or
// an answer's, is that interlude's beat; a capture goes on by the beat's `next` when it has no `captured`).
const closers = new Map<string, Map<string, Ending[]>>();
for (const b of BEATS) {
  if (b.ending) continue;
  const ways: [Ending['o'], string[]][] = [
    ['ok', [...targets(b.next), ...(b.choices ?? []).map((c) => c.go ?? '')]],
    ['fail', targets(b.fail)],
    ['captured', targets(b.captured ?? (b.trigger === 'boss' ? b.next : undefined))],
  ];
  for (const [o, to] of ways) for (const t of to) {
    if (!t || !INTERLUDES[t] || !BEAT[t]) continue;
    if (!closers.has(t)) closers.set(t, new Map());
    const by = closers.get(t)!;
    if (!by.has(b.contact)) by.set(b.contact, []);
    by.get(b.contact)!.push({ id: b.id, o });
  }
}
for (const [id, d] of Object.entries(INTERLUDES)) {
  for (const [by, ends] of closers.get(id) ?? []) {
    const said = d.close.filter((l) => typeof l === 'string' || l.who || ends.some((e) => possible(l.if, e)));
    script(`il:${id}`, `close(${by})`, said, by);
  }
  for (const k of IL_SCRIPTS) script(`il:${id}`, k, d[k], d.contact);
}

// The side episodes (their offers and answers) and their beats.
for (const e of EPISODES) {
  script(`ep:${e.id}`, 'offer', e.offer, e.contact);
  script(`ep:${e.id}`, 'take.reply', e.take.reply, e.contact);
  script(`ep:${e.id}`, 'later.reply', e.later.reply, e.contact);
}
for (const b of SIDE_BEATS) walk(b, '', `side:${b.id}`, b.contact);

console.log(JSON.stringify(out));
