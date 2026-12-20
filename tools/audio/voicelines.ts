/**
 * The story's spoken lines as JSON, for tools/audio/make_voices.py: every script a beat can put on the comm
 * channel (its lines, its replies, its READY questions and answers), each line with its speaker as the game
 * works it out (a line's own `who`, else the beat's contact), its condition and whether it is a recording.
 * The words keep their {fullname} / {razz} / {crew} tokens; make_voices.py fills them in as the game does.
 *
 *   npx rolldown tools/audio/voicelines.ts --file .gallery/voicelines.mjs --platform node && node .gallery/voicelines.mjs
 */
import { BEATS, CONTACTS, type Line } from '../../src/game/story';

interface Spoken { who: string; say: string; if?: unknown; rec?: boolean }
interface Script { beat: string; path: string; lines: Spoken[] }

/** The fields that hold a script (the journal's summaries, `epilogue` and `proof`, are read, not spoken). */
const SCRIPT = /^(lines|reply|ask|again|\w+Reply)$/;

const out: Script[] = [];

function spoken(l: Line, contact: string): Spoken {
  if (typeof l === 'string') return { who: contact, say: l };
  const who = l.who && Object.prototype.hasOwnProperty.call(CONTACTS, l.who) ? l.who : contact;
  return { who, say: l.say, if: l.if, rec: l.rec };
}

function walk(v: unknown, path: string, beat: string, contact: string): void {
  if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, beat, contact));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      const at = path ? `${path}.${k}` : k;
      if (SCRIPT.test(k) && Array.isArray(x)) out.push({ beat, path: at, lines: (x as Line[]).map((l) => spoken(l, contact)) });
      else walk(x, at, beat, contact);
    }
  }
}

for (const b of BEATS) walk(b, '', b.id, b.contact);
console.log(JSON.stringify(out));
