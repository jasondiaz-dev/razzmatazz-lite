// Checks that a dialogue draft (docs/story/drafts/*.md) is in the game word for word.
//
//   node tools/storydeep/draftcheck.mjs <draft.md> [--json]
//
// Run from the repository root. Every spoken row of the draft (each **SPEAKER:** paragraph, split into comms boxes at
// lines that end in two spaces) and every reply label (> **WORDS.**) must be one string in src/game/story.ts,
// src/game/sidestory.ts or src/ui/opening.ts. Notes in the draft written *(like this)* are not spoken and are dropped.
// It reports:
//   missing   a draft row that is no string in the game (or only part of one: "partial")
//   speaker   a row the game gives to somebody else (its `who`, else the beat's contact)
//   order     two rows of one speech that the game has out of order
//   extra     a dialogue string in a beat this draft covers that is no row of the draft (old text left behind?)
// Exit code 1 if anything is missing or misspoken; extras and order are reported for a person to judge.
import fs from 'node:fs';
import path from 'node:path';
import { parseAst } from 'rolldown/parseAst';


const SOURCES = ['src/game/story.ts', 'src/game/sidestory.ts', 'src/ui/opening.ts'];
const SPEAKERS = {
  LOCKE: 'locke', MARA: 'mara', CORWIN: 'corwin', HALVARN: 'halvarn', DEACON: 'deacon', RAZZ: 'razz', JAX: 'jax',
  REYES: 'reyes', TALLOW: 'tallow', TELK: 'telk', PELL: 'pell', 'ORM TCHAKK': 'orm', ORM: 'orm',
  'THE FRAGMENT': 'fragment', FRAGMENT: 'fragment', NINEFOLD: 'ninefold',
};
// Fields that hold what is said on the channel (a Choice's `text` is the reply label).
const SPOKEN = new Set(['lines', 'reply', 'text', 'concede', 'ask', 'again', 'readyReply', 'waitReply', 'concedeReply', 'close',
  'offer', 'epilogue', 'proof']);

const norm = (s) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...')
  .replace(/\s+/g, ' ').trim();

// ---- The draft ----
function readDraft(file) {
  const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const rows = [];
  const owners = new Set();
  let ids = [];
  let speech = null;          // the paragraph being read: { speaker, rows: [{text, line}], buf, bufLine }
  let speechNo = 0;
  let ctx = '';
  const notesOf = (t) => [...t.matchAll(/\*\((.*?)\)\*/g)].map((m) => m[1]).join('; ');
  const flush = () => {
    if (!speech) return;
    if (speech.buf.trim()) speech.rows.push({ text: speech.buf, line: speech.bufLine });
    const first = speech.rows.length ? notesOf(speech.rows[0].text) : '';
    for (const r of speech.rows) {
      const text = norm(r.text.replace(/\*\(.*?\)\*/g, ' ').replace(/\*/g, ''));
      const own = notesOf(r.text), note = own || first;
      if (text) rows.push({ speaker: speech.speaker, rec: speech.rec, text, line: r.line, speech: speech.no, ids, note, ownNote: own, ctx });
    }
    speech = null;
  };
  for (let i = 0; i < src.length; i++) {
    const raw = src[i];
    if (/^## (Implementation notes|Voice note|Changed from)/.test(raw)) { flush(); ids = null; continue; }
    if (/^#{2,4} /.test(raw)) {
      flush();
      ctx = '';
      if (/^## /.test(raw) && !/\(`/.test(raw)) { if (ids === null) ids = []; continue; }
      ids = [...raw.matchAll(/`([a-z_][a-z0-9_]*)`/gi)].map((m) => m[1]).filter((t) => t !== 'EPISODES' && t !== 'INTERLUDES');
      ids.forEach((t) => owners.add(t));
      continue;
    }
    if (ids === null) continue;
    const quoted = raw.startsWith('>');
    const line = quoted ? raw.replace(/^>\s?/, '') : raw;
    if (!line.trim()) { flush(); continue; }
    // A speaker, perhaps with a note: **CORWIN (recording):**
    const who = line.match(/^\*\*([A-Z][A-Z .'’-]*?)(?:\s*\(([a-z ]+)\))?:\*\*\s*(.*)$/);
    // A bold heading line that names no speaker sets the context: **As chapter 5 ends (Reyes, if ...):**
    if (!who) { const head = line.match(/^\*\*([^*]+):\*\*\s*$/); if (head) { flush(); ctx = head[1]; continue; } }
    if (who) {
      flush();
      speech = { speaker: SPEAKERS[who[1].trim()] ?? `?${who[1]}`, rec: /recording/.test(who[2] ?? ''), rows: [], buf: '', bufLine: i + 1, no: ++speechNo };
      speech.buf = who[3];
      if (/ {2}$/.test(raw)) { speech.rows.push({ text: speech.buf, line: i + 1 }); speech.buf = ''; speech.bufLine = i + 2; }
      continue;
    }
    const label = quoted && line.match(/^\*\*(.+?)\*\*(.*)$/);
    if (label && !/:$/.test(label[1])) {
      flush();
      const text = norm(label[1]);
      // (ready), (not yet): the game's own buttons, named but not worded.
      if (text && !/^\(.*\)$/.test(text)) rows.push({ speaker: 'reply', text, line: i + 1, speech: ++speechNo, ids, note: notesOf(label[2]), ctx });
      continue;
    }
    // A quoted paragraph with no speaker is the journal: an ending's summary, a gate's "why".
    if (!speech && quoted && !/^\*[^(].*\*$/.test(line.trim())) {
      speech = { speaker: 'journal', rec: false, rows: [], buf: '', bufLine: i + 1, no: ++speechNo };
    }
    if (speech) {
      if (/^\*.*\*$/.test(line.trim()) && !speech.buf) { flush(); continue; }   // a stage direction after a row break
      speech.buf = speech.buf ? `${speech.buf} ${line}` : line;
      if (/ {2}$/.test(raw)) { speech.rows.push({ text: speech.buf, line: speech.bufLine }); speech.buf = ''; speech.bufLine = i + 2; }
    }
  }
  flush();
  return { rows, owners };
}

// ---- The game ----
// Every string value in the sources, with where it is said (parsed with rolldown's oxc parser).
function readGame() {
  const out = [];
  for (const file of SOURCES) {
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const starts = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
    const lineOf = (at) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= at) lo = m; else hi = m - 1; } return lo + 1; };
    const ast = parseAst(text, { lang: 'ts' }, file);
    const stack = [];
    const walk = (node) => {
      if (!node || typeof node.type !== 'string') return;
      if (/^TS/.test(node.type)) return;                       // types say nothing on the channel
      const str = strOf(node);
      if (str !== undefined) { const d = describe(node, str, stack, file, lineOf, text); if (d) out.push(d); }
      stack.push(node);
      for (const k in node) {
        if (k === 'type' || k === 'start' || k === 'end') continue;
        const v = node[k];
        if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v);
      }
      stack.pop();
    };
    walk(ast);
  }
  return out;
}

const strOf = (n) => n?.type === 'Literal' && typeof n.value === 'string' ? n.value
  : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis.map((q) => q.value.cooked).join('') : undefined;
const keyOf = (p) => p?.type === 'Property' ? (p.key.type === 'Identifier' ? p.key.name : strOf(p.key) ?? '') : '';
const strProp = (obj, name) => {
  for (const p of obj.properties) if (keyOf(p) === name && strOf(p.value) !== undefined) return strOf(p.value);
  return undefined;
};

function describe(node, str, stack, file, lineOf, src) {
  const parent = stack[stack.length - 1];
  if (parent?.type === 'Property' && parent.key === node) return null;          // a key, not a value
  if (parent && /Import|Export/.test(parent.type)) return null;
  // field: the property the string is said under (skipping a line's own `say`).
  // owner: the nearest object above it with an `id` (a beat, a side beat), else the key under the top-level record
  // (INTERLUDES.deacon_price, EPISODES.strand). contact: that beat's contact.
  let field = '', owner, contact;
  const chain = [];
  for (let i = stack.length - 1; i >= 0; i--) {
    const p = stack[i];
    if (p.type === 'Property') { const name = keyOf(p); if (!field && name !== 'say') field = name; chain.push(name); }
    if (owner === undefined && p.type === 'ObjectExpression') {
      const id = strProp(p, 'id');
      if (id !== undefined) { owner = id; contact = strProp(p, 'contact'); }
    }
    if (owner === undefined && p.type === 'VariableDeclarator') owner = chain[chain.length - 1];
  }
  // The object the string sits in directly: { say, who } or { text, who }.
  // (Looking through `look === 'f' ? 'a' : 'b'` and the like.)
  let k = stack.length - 1;
  while (k > 0 && /^(ConditionalExpression|LogicalExpression|ParenthesizedExpression)$/.test(stack[k].type)) k--;
  const holder = stack[k]?.type === 'Property' ? stack[k - 1] : null;
  const who = holder?.type === 'ObjectExpression' ? strProp(holder, 'who') : undefined;
  const rec = holder?.type === 'ObjectExpression'
    && holder.properties.some((p) => keyOf(p) === 'rec' && p.value?.type === 'Literal' && p.value.value === true);
  // cond: the `if` it is said under (a string, or a named constant such as SHARD_BACK).
  const ifP = holder?.type === 'ObjectExpression' ? holder.properties.find((p) => keyOf(p) === 'if') : undefined;
  const cond = ifP ? (strOf(ifP.value) ?? src.slice(ifP.value.start, ifP.value.end)) : '';
  if (file.endsWith('opening.ts')) owner = 'opening';
  return { text: norm(str), file, line: lineOf(node.start), at: node.start, field, owner, contact, who, rec, cond };
}

// ---- Compare ----
const file = process.argv[2];
if (!file) { console.error('usage: node tools/storydeep/draftcheck.mjs <draft.md> [--json]'); process.exit(2); }
const { rows, owners } = readDraft(file);
const game = readGame();
const byText = new Map();
for (const g of game) { if (!byText.has(g.text)) byText.set(g.text, []); byText.get(g.text).push(g); }

const missing = [], partial = [], speaker = [], order = [], conds = [];
const used = new Set();
let lastSpeech = -1, lastAt = -1, lastFile = '';
for (const r of rows) {
  const hits = byText.get(r.text) ?? [];
  // Prefer a hit in a beat this row's scene names.
  // A line said on several routes is in the game once per route: take the first copy not yet matched,
  // in a beat this row's scene names if there is one.
  const free = hits.filter((h) => !used.has(h));
  const hit = free.find((h) => r.ids.includes(h.owner)) ?? free[0] ?? hits.find((h) => r.ids.includes(h.owner)) ?? hits[0];
  if (!hit) {
    const part = game.find((g) => g.text.length > 8 && (g.text.includes(r.text) || r.text.includes(g.text)));
    (part ? partial : missing).push({ line: r.line, speaker: r.speaker, text: r.text, near: part ? `${part.file}:${part.line}` : undefined });
    lastSpeech = -1;
    continue;
  }
  used.add(hit);
  conds.push({ line: r.line, speech: r.speech, own: !!r.ownNote, speaker: r.speaker, text: r.text.slice(0, 90), note: r.note, ctx: r.ctx, cond: hit.cond, at: `${hit.file}:${hit.line}` });
  if (r.speaker === 'reply') {
    if (hit.field !== 'text' && hit.field !== 'concede') speaker.push({ line: r.line, text: r.text, want: 'a reply label', got: `${hit.field} at ${hit.file}:${hit.line}` });
  } else if (r.speaker !== 'journal') {
    // Corwin played back (CORWIN (recording)) carries rec: true; Corwin live does not.
    if (r.speaker === 'corwin' && r.rec !== hit.rec) {
      speaker.push({ line: r.line, text: r.text, want: r.rec ? 'corwin, a recording' : 'corwin, live', got: `${hit.rec ? 'rec: true' : 'no rec'} at ${hit.file}:${hit.line}` });
    }
    const got = hit.who ?? (hit.field === 'text' || hit.field === 'concede' ? 'a reply label' : hit.contact);
    if (got !== undefined && got !== r.speaker) speaker.push({ line: r.line, text: r.text, want: r.speaker, got: `${got} at ${hit.file}:${hit.line}` });
  }
  if (r.speech === lastSpeech && hit.file === lastFile && hit.at < lastAt) order.push({ line: r.line, text: r.text, at: `${hit.file}:${hit.line}` });
  lastSpeech = r.speech; lastAt = hit.at; lastFile = hit.file;
}
const rowTexts = new Set(rows.map((r) => r.text));
const extra = game.filter((g) => owners.has(g.owner) && SPOKEN.has(g.field) && !rowTexts.has(g.text) && !/^[a-z_:!&|]*$/.test(g.text))
  .map((g) => ({ at: `${g.file}:${g.line}`, owner: g.owner, field: g.field, text: g.text }));

const report = { draft: path.basename(file), rows: rows.length, found: rows.length - missing.length - partial.length,
  missing, partial, speaker, order, extra, conds };
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`${report.draft}: ${report.found} of ${report.rows} rows found word for word`);
  const show = (title, list, f) => { if (list.length) { console.log(`\n${title} (${list.length}):`); for (const x of list) console.log('  ' + f(x)); } };
  show('MISSING', missing, (x) => `draft line ${x.line} ${x.speaker}: ${x.text}`);
  show('PARTIAL (split or merged differently)', partial, (x) => `draft line ${x.line} ${x.speaker}: ${x.text}  [near ${x.near}]`);
  show('WRONG SPEAKER', speaker, (x) => `draft line ${x.line}: wants ${x.want}, game has ${x.got}: ${x.text}`);
  show('OUT OF ORDER', order, (x) => `draft line ${x.line} at ${x.at}: ${x.text}`);
  show('EXTRA (in a covered beat, not in the draft)', extra, (x) => `${x.at} ${x.owner}.${x.field}: ${x.text}`);
}
process.exit(missing.length || partial.length || speaker.length ? 1 : 0);
