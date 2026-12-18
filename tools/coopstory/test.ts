/**
 * The story in co-op (docs/coop-story.md): the host's campaign, played by the party, in MemoryNet sessions with a
 * host and two guests (a third joins mid-call):
 *   - a NEW session opens at Telk's call; the same call (contact, line, replies), objective and journal on every
 *     machine; ENTER from any pilot moves it on, once per line;
 *   - votes: each pilot's mark and the clock on every screen, the majority, the host's tie-break, the timer, a
 *     pilot who never picks;
 *   - the ready check: NOT YET by the majority; everyone READY; the host's READY and the timeout;
 *   - every pilot paid (a beat's pay, a contact's advance), standing per pilot, a costly reply on the host's purse;
 *   - story spawns scaled to the party (tail, enforcers, hauler, Ashgrave) and the party's extra fighters;
 *   - the retry only when the whole party is down at once (a pilot shot down alone respawns and rejoins);
 *   - each trigger met by the party: talk, station (a guest arriving; a guest docked), planet, pirates and boss (a
 *     guest's kill), escort (a guest's convoy with Mara), hive (a guest carrying the recorder out), the Spindle (a
 *     guest's shot through the Bellows);
 *   - interludes: the party's goals and CONTINUE THE STORY by vote;
 *   - a guest joining mid-beat and mid-call; a session save loaded resumes the story (mid-beat, and in an
 *     interlude); a guest's own single-player save untouched;
 *   - single player and the sandbox session as before.
 *
 *   npx rolldown tools/coopstory/test.ts --file .gallery/coopstory.mjs --platform node && node .gallery/coopstory.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { FrameBuffer } from '../../src/render/framebuffer';
import { Camera } from '../../src/render/camera';
import { StackRenderer } from '../../src/render/stack';
import { addVoxelFile } from '../../src/game/shipModels';
import { buildModels } from '../../src/game/models';
import { MARA_TO, PARTY_HULL, PARTY_TAG, World, storyMark, type Controls, type Pilot, type Ship } from '../../src/game/world';
import { BEAT, storyPay, type CoopVotes, type StorySave } from '../../src/game/story';
import { CoopStory, READY_WAIT, REVOTE_GAP, VOTE_SECONDS } from '../../src/game/coopStory';
import { coopStatus } from '../../src/ui/menus';
import { SKIMMER_SHIELD } from '../../src/game/keys';
import { stockAt } from '../../src/game/outfit';
import { journalEntries } from '../../src/game/quests';
import { readSave, saveWorld, type SessionSave } from '../../src/game/save';
import type { StoredPilot } from '../../src/game/keep';
import { C_FIGHTER, R_HELIOS } from '../../src/game/races';
import { SURFACES, TRENCH_SURFACE, surfaceIndexOf } from '../../src/world/surface';
import { TRENCH_X, TR_RUN, TR_WON, VENT_R, WELL_Y } from '../../src/game/trench';
import { MemoryNet } from '../../src/net/memory';
import { GuestSession, HostSession } from '../../src/net/session';
import { BEAT_MS, PROTOCOL } from '../../src/net/protocol';

class NodeImageData { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData;
for (const f of readdirSync('public/models')) if (f.endsWith('.json')) addVoxelFile(readFileSync(`public/models/${f}`, 'utf8'));
{
  let s = 4242;
  Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
// A browser's storage, for the guest's own single-player save.
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
};

let failures = 0;
const check = (ok: boolean, msg: string): void => { if (!ok) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`  ok  ${msg}`); };
const note = (msg: string): void => console.log(`      ${msg}`);
/* eslint-disable @typescript-eslint/no-explicit-any */

const fb = new FrameBuffer();
fb.resize(320, 180);
const models = buildModels();
const stacks = new StackRenderer(fb, new Camera());
const DT = 1 / 60;
const IDLE: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const put = (s: Ship, x: number, y: number): void => { s.x = x; s.y = y; s.vx = s.vy = 0; s.angVel = 0; };
const kill = (w: World, s: Ship, by: Ship | null): void => { (w as any).kill(s, by); };
const noHull = (flags: Iterable<string>): string => [...flags].filter((f) => !f.startsWith('hull:')).sort().join(',');
const save0 = (id: string, flags: string[] = [], log: string[] = []) => ({ id, keys: 1 as const, flags, timer: -1, log, complete: false, ending: '' });

// ---- the rig: a host World and its HostSession, guests' mirror Worlds, one network, true time -----------

let T = 0;
interface G { name: string; w: World; s: GuestSession; fly: Partial<Controls>; keep: StoredPilot | null; key: string }
interface Rig {
  hw: World; host: HostSession; guests: G[]; keepHulls: boolean;
  /** A guest joins (offering the pilot their machine kept, and their key for it, if given). */
  join(name: string, kept?: StoredPilot | null, key?: string): G;
  run(sec: number, until?: () => boolean, each?: () => void): number;
  pilot(g: G): Pilot;
}
function quiet(w: World): void {
  const h = w as any;
  h.raidTimer = h.distressTimer = h.trafficTimer = 1e9;
  w.bugs.ambient = false;
}
/** Nobody but the party: every other ship gone. */
function calm(w: World): void {
  for (const s of w.ships) if (!s.pilot) s.alive = false;
}
function rig(code: string, save?: SessionSave): Rig {
  const net = new MemoryNet({ latency: 40, jitter: 15, loss: 0.03 });
  const hw = new World(models, stacks, { multiplayer: true, story: true });
  if (save) hw.loadSession(save);
  else hw.chooseStarter(hw.host, R_HELIOS, C_FIGHTER);
  hw.npcSpecials = false;
  hw.host.name = save?.hostName ?? 'HOSTESS';
  hw.beatClock = () => (T + 5000) / BEAT_MS;
  if (hw.host.docked || hw.host.berthed) hw.undock(hw.host);
  quiet(hw);
  const host = new HostSession(hw, net.host(code), { now: () => T + 5000, epoch: () => 0, hulls: [{ race: R_HELIOS, cls: C_FIGHTER }] });
  const r: Rig = {
    hw, host, guests: [], keepHulls: true,
    join(name, kept = null, key = '') {
      const w = new World(models, stacks, { mirror: true });
      const clock = 777 + r.guests.length * 1111;
      const g: G = { name, w, fly: {}, keep: kept, key, s: null as unknown as GuestSession };
      g.s = new GuestSession(w, net.join(), { name, hull: 0, now: () => T + clock, kept, key, onKeep: (s, k) => { g.keep = s; if (k) g.key = k; } });
      w.beatClock = () => { const b = g.s.hostBeatAt(T + clock); return Number.isFinite(b) ? b : null; };
      r.guests.push(g);
      return g;
    },
    run(sec, until, each) {
      let n = 0;
      for (; n < Math.round(sec * 60); n++) {
        for (let k = 0; k < 4; k++) { T += (DT * 1000) / 4; net.pump(T); }
        quiet(hw);
        each?.();
        hw.beginFrame();
        host.before();
        hw.control(hw.host, IDLE);
        if (r.keepHulls) for (const s of hw.ships) if (s.alive && (s.pilot || s.tag === 'vip')) { s.hull = s.hullMax; s.shield = s.shieldMax; }
        hw.update(DT / 2);
        hw.update(DT / 2);
        host.after(DT);
        for (const g of r.guests) {
          if (g.s.state === 'ended') continue;
          g.w.beginFrame();
          g.s.before();
          g.s.control({ ...IDLE, ...g.fly }, DT);
          g.w.update(DT / 2);
          g.w.update(DT / 2);
        }
        if (until?.()) { n++; break; }
      }
      return n / 60;
    },
    pilot: (g) => hw.pilots.find((q) => q.name === g.name)!,
  };
  return r;
}

/** The host presses ENTER through the channel until replies are up or it closes. */
function talk(r: Rig): void {
  const st = r.hw.story;
  for (let i = 0; i < 120 && st.talking && !st.choosing; i++) r.hw.storyNext(r.hw.host);
}
/** A pilot picks the reply that reads `text` on their own screen (null: the host). */
function vote(r: Rig, who: G | null, text: string): void {
  const w = who ? who.w : r.hw, me = who ? who.w.local : r.hw.host;
  const i = w.story.choices.findIndex((c) => c.text === text);
  if (i < 0) { check(false, `${who?.name ?? 'the host'} has "${text}" to pick (has ${w.story.choices.map((c) => c.text).join(' | ')})`); return; }
  w.storyPick(me, i);
}
/** Everyone picks the same reply (the first, or `text`), and the count is taken. */
function allVote(r: Rig, text = ''): void {
  r.run(0.5);
  const t = text || r.hw.story.choices[0]?.text || '';
  vote(r, null, t);
  for (const g of r.guests) if (g.s.state !== 'ended') vote(r, g, t);
  r.run(0.6, () => !r.hw.story.choosing);
}
/** Play a beat's call through: its lines, everyone's reply (`text` or the first), the answer; stops at a READY prompt. */
function through(r: Rig, text = ''): void {
  talk(r);
  if (r.hw.story.choosing && !r.hw.story.readyCheck) { allVote(r, text); talk(r); }
  r.run(0.5);
}
/** Every guest's screen shows the host's call as it is now. */
function sameCall(r: Rig, what: string): void {
  const h = r.hw.story;
  const bad = r.guests.filter((g) => {
    if (g.s.state === 'ended') return false;
    const s = g.w.story;
    return !(s.mirror && s.active && s.id === h.id && s.line === h.line && s.text === h.text && s.speaker === h.speaker
      && s.choosing === h.choosing && s.choices.map((c) => c.text).join('|') === h.choices.map((c) => c.text).join('|')
      && !!s.interlude === !!h.interlude && (s.current?.objective ?? '') === (h.current?.objective ?? ''));
  });
  check(bad.length === 0, `${what}${bad.length ? ` (differs on ${bad.map((g) => g.name).join(', ')}: "${bad[0].w.story.text}" line ${bad[0].w.story.line} vs "${h.text}" line ${h.line})` : ''}`);
}
const credits = (ps: Pilot[]): number[] => ps.map((q) => q.credits);
/** The extra fighters a party of these hulls is sent (World.partyExtra: one per pilot beyond the strongest, two for a warship). */
const extraFor = (ps: Pilot[]): number => { const k = ps.map((q) => (q.combatRating >= 2.5 ? 2 : 1)); return k.reduce((a, b) => a + b, 0) - Math.max(...k); };
/** A single-player world at a beat (to compare a story ship against). */
function solo(id: string, flags: string[], diff: number): World {
  const w = new World(models, stacks);
  w.npcSpecials = false;
  w.difficulty = diff;
  w.story.resume(save0(id, flags));
  if (w.host.docked || w.host.berthed) w.undock(w.host);
  calm(w);
  return w;
}
const tagged = (w: World, tag: string): Ship[] => w.ships.filter((s) => s.alive && s.tag === tag);

// ---- 0. Single player and the sandbox, as before ---------------------------------------------------------
console.log('Single player and the sandbox, as before:');
{
  const sp = new World(models, stacks);
  check(sp.coop === null && !sp.coopStory && sp.storyParty().length === 1 && sp.storyScale === 1 && sp.storyWire() === null && !sp.story.mirror,
    'single player: no party vote, Razz alone, nothing scaled, nothing on a wire');
  const sb = new World(models, stacks, { multiplayer: true });
  check(!sb.story.active && sb.coop === null && sb.storyWire() === null, 'a session world without the story (the tests\' sandbox) has none');
  check(PROTOCOL === 30, `PROTOCOL is ${PROTOCOL} (30: friendly-fire hails; 29 auto turrets; 28 was the expanded campaign in a session)`);
}

// The same campaign keys govern the host and the guest's menus.
{
  const { hw, host, join, run, pilot } = rig('STORYK');
  const guest = join('PILOT');
  run(1.5);
  host.launch();
  run(2);
  const party = [hw.host, pilot(guest)];
  const base = party.map((p) => p.ship.shieldMax);
  const checkClearance = (held: boolean): void => {
    for (const w of [hw, guest.w]) {
      const archive = w.stations.find((st) => st.def.name === 'GLASSWAKE ARCHIVE')!;
      const stock = stockAt(1, w.keyHeld('clearance'));
      check(!!archive && w.dockBarred(archive) === !held && w.unlocked(2) === held &&
        stock.length === stockAt(held ? 1 : 0).length, `${w.mirror ? 'guest' : 'host'} dock, route and stock follow clearance (${held})`);
    }
  };
  checkClearance(false);
  hw.story.resume(save0('glasswake', ['key:clearance']));
  run(1);
  checkClearance(true);
  check(party.every((p) => p.ship.shieldK === 1), 'the party has no skimmer before finishing Glasswake');
  hw.story.resume(save0('archivist', ['key:clearance', 'key:skimmer', 'glasswake:ok']));
  run(1);
  check(guest.w.keyHeld('skimmer') && party.every((p, i) =>
    p.ship.shieldK === SKIMMER_SHIELD && Math.abs(p.ship.shieldMax - base[i] * SKIMMER_SHIELD) < 1e-6),
    'after Glasswake, the guest sees the key and both party ships have the skimmer field');
  const mirrorsShields = (): boolean => party.every((p) => guest.w.mirrorShipOf(p.ship.inst.id)?.shieldMax === p.ship.shieldMax);
  check(mirrorsShields(), 'the connected guest sees both party shield maxima after Glasswake');

  const yard = hw.stations.find((st) => st.def.yard.length)!;
  hw.dock(hw.host, yard);
  hw.host.credits = 1e6;
  const beforeRefit = hw.host.ship.shieldMax;
  const refit = hw.portDo(hw.host, 'upgradeHull', [0, 1, hw.host.ship.cls]);
  check(refit.ok && hw.host.ship.shieldMax > beforeRefit, 'the host refits a shield upgrade');
  run(1);
  check(mirrorsShields(), 'the connected guest sees both party shield maxima after the refit');
  const ships = party.map((p) => hw.shipWire(p.ship));
  guest.w.mirrorSector(hw.sectorWire(), ships, hw.pilotWire(), guest.w.local.id);
  check(ships.every((wire) => {
    const ship = guest.w.mirrorShipOf(wire[0]);
    return ship?.shield === Math.min(wire[8], wire[9]) && ship.shieldMax === wire[9];
  }), 'a sector sync preserves both shield charge and capacity for the refitted party');
}

// The guest's machine has a single-player game of its own (chapter 3), saved.
const mine = solo('reyes', ['deacon_trust', 'warm'], 1);
mine.story.log.push('REMINDED DEACON OF THE KORREX RUN.');
check(saveWorld('1', mine), "the guest's machine has its own single-player save (CH 3)");
const mineBefore = JSON.stringify(readSave('1')?.story);

// ---- 1. A new session: Telk's call, the same on every machine -------------------------------------------------
console.log('A new session opens at the first beat; the same call everywhere:');
const r = rig('STORYA');
const hw = r.hw;
check(hw.coopStory && hw.story.active && !!hw.coop && hw.story.id === 'crew_call' && hw.story.talking && hw.story.line === 0,
  "a NEW session skips the opening: the story begins at Telk's call, on the channel");
check(noHull(hw.story.flags) === '' && hw.story.log.length === 0, 'with defaults: no flags from the attorney\'s call, an empty record');
check([1, 2, 3, 4].every((i) => !hw.unlocked(i)), 'the campaign starts with only the home sector open');
const ada = r.join('ADA'), ben = r.join('BEN');
r.run(1.5);
r.host.launch();
r.run(2);
const H = hw.host, A = r.pilot(ada), B = r.pilot(ben);
check(!!A && !!B && ada.s.state === 'playing' && ben.s.state === 'playing', 'two guests are in');
for (const q of [A, B]) if (q.docked || q.berthed) hw.undock(q);
calm(hw);
const kh = hw.stations.find((s) => s.def.name === 'KESTREL HAVEN')!;
const home = { x: kh.x + 2600, y: kh.y + 400 };
const gather = (): void => { put(H.ship, home.x, home.y); put(A.ship, home.x + 300, home.y); put(B.ship, home.x, home.y + 300); };
gather();
r.run(1);
sameCall(r, "every machine shows Telk's call: the same contact (portrait), the same line, the same objective");
check(journalEntries(ada.w, ada.w.local)[0].title === journalEntries(hw, H)[0].title && journalEntries(ben.w, ben.w.local)[0].group === 'STORY',
  `and the same journal STORY entry (${journalEntries(hw, H)[0].title})`);
{
  const l0 = hw.story.line;
  ada.w.storyNext(ada.w.local);
  check(hw.story.line === l0 && ada.w.story.chars >= ada.w.story.text.length, "a guest's first ENTER finishes the line on their own screen");
  ada.w.storyNext(ada.w.local);
  ben.w.storyNext(ben.w.local);
  ben.w.storyNext(ben.w.local);
  r.run(0.6);
  check(hw.story.line === l0 + 1, `ENTER from two guests on the same line moves the call on once (line ${l0} -> ${hw.story.line})`);
  r.run(0.3);
  sameCall(r, 'and everyone is on the next line');
  // (net-4) A guest's ask that names no line (a negative or broken serial) moves nothing: one guest cannot blow through a call.
  const l1 = hw.story.line;
  for (const bad of [-1, -5, 0.5, NaN, hw.story.serial + 1]) hw.storyNext(A, true, bad);
  check(hw.story.line === l1, `a guest's ask naming no line, or another, moves nothing (line ${l1} -> ${hw.story.line})`);
}

// ---- 2. Votes --------------------------------------------------------------------------------------------
console.log('Replies by party vote:');
talk(r);
r.run(0.6);
sameCall(r, `the replies are on every screen (${hw.story.choices.map((c) => c.text).join(' | ')})`);
{
  const opts = hw.story.choices.map((c) => c.text);
  vote(r, null, opts[0]);
  vote(r, ada, opts[1]);
  r.run(0.6);
  const cv = ben.w.story.coop;
  check(hw.story.choosing, 'not counted while a pilot has still to pick and the clock runs');
  check(!!cv && cv.party === 3 && cv.votes.length === 2 && cv.votes.some((v) => v[0] === H.id && v[1] === 0) && cv.votes.some((v) => v[0] === A.id && v[1] === 1),
    "every screen has each pilot's mark on the reply they picked (BEN sees the host's and ADA's)");
  check(!!cv && cv.left > VOTE_SECONDS - 2 && cv.left <= VOTE_SECONDS, `and the clock, started by the first pick (${cv?.left} s left of ${VOTE_SECONDS})`);
  // (vote-1) A pilot who has picked has the helm back while the party's count waits; one who has not is still answering.
  check(!hw.storyPicking(H) && !ada.w.storyPicking(ada.w.local) && ben.w.storyPicking(ben.w.local) && ben.w.story.choosing,
    'the host and ADA picked: their helms are back while the vote runs; BEN, still to pick, is answering');
  const c0 = credits([H, A, B]);
  vote(r, ben, opts[1]);
  r.run(0.6);
  check(hw.story.replying && hw.story.said === opts[1] && ada.w.story.said === opts[1] && ben.w.story.said === opts[1],
    `everyone picked: the majority's reply is said (${opts[1]}), on every screen`);
  // The greeting is a line of the reply (where in it is the writer's call); every screen shows the same script.
  const replyScript = hw.story.channel([]).script;
  const crewReply = replyScript.find((l) => l.includes('ADA') && l.includes('BEN')) ?? '';
  const same = (w: World): boolean => JSON.stringify(w.story.channel([]).script) === JSON.stringify(replyScript);
  check(!!crewReply && same(ada.w) && same(ben.w),
    `Telk addresses the crew by name on every screen (${crewReply})`);
  // (Telk's answer only: stop at Mara's call, whose lines are checked below.)
  for (let i = 0; i < 120 && hw.story.id === 'crew_call' && hw.story.talking; i++) hw.storyNext(hw.host);
  r.run(0.5);
  const pay = storyPay(BEAT.crew_call);
  const got = credits([H, A, B]).map((c, i) => c - c0[i]);
  check(hw.story.id === 'call' && hw.story.flags.has('crew_call:ok') && hw.story.flags.has('warm') && got.every((d) => d === pay),
    `Telk's call sets the winning reply's flag, pays ${pay} CR (${got.join(', ')}), and leads to Mara's call`);
  // Mara's call plays Corwin's recording: every guest sees each line's speaker and recording flag as the host does.
  {
    let recs = 0, apart = 0, lines = 0, last = -1;
    r.run(3, () => hw.story.talking);
    for (let i = 0; i < 80 && hw.story.id === 'call' && hw.story.talking && !hw.story.choosing; i++) {
      r.run(0.4);
      const host = `${hw.story.speaker}/${hw.story.recording}/${hw.story.text}`;
      for (const g of [ada, ben]) if (`${g.w.story.speaker}/${g.w.story.recording}/${g.w.story.text}` !== host) apart++;
      if (hw.story.recording) { if (hw.story.speaker !== 'corwin') apart++; } else if (hw.story.speaker !== 'mara' && hw.story.speaker !== 'razz') apart++;
      // (The first press finishes the typing, the next moves on: count each line once.)
      if (hw.story.line !== last) { lines++; if (hw.story.recording) recs++; last = hw.story.line; }
      hw.storyNext(hw.host);
    }
    check(lines > 3 && recs === 10 && apart === 0,
      `Corwin's ten recorded lines show as his recording on every screen, Mara's as hers (${recs} recordings in ${lines} lines, ${apart} differences)`);
    const wire = hw.story.channel([]);
    check(!wire.script.some((t) => t.includes('corwin') || t.startsWith("'")), 'the wire script carries the words only');
    // A guest takes what the wire says, cleaned: unknown contacts and non-boolean flags are dropped, extra entries ignored.
    const bad = { ...wire, line: 0, who: ['nobody', 'toString', 'corwin', ...Array(100).fill('corwin')], rec: ['yes', 1, true] as unknown as boolean[] };
    ada.w.story.fromChannel(bad);
    const s0 = ada.w.story.speaker, r0 = ada.w.story.recording;
    ada.w.story.fromChannel({ ...bad, line: 2 });
    check(s0 === hw.story.speaker && !r0 && ada.w.story.speaker === 'corwin' && ada.w.story.recording,
      'a guest drops unknown contacts and non-boolean recording flags from the wire');
    ada.w.story.fromChannel({ ...wire, who: undefined, rec: undefined });
    check(ada.w.story.speaker === hw.story.speaker && !ada.w.story.recording, 'an older peer (no who/rec on the wire) shows the beat contact');
  }
  allVote(r);
  talk(r);
  r.run(0.5);
}
{
  // Deacon's meeting: a tie, the clock, a pilot who never picks.
  check(hw.story.id === 'deacon_meet' && hw.story.choosing, 'the next beat\'s replies are up (TRADINGPOST ALPHA)');
  r.run(0.5);
  vote(r, ada, 'WHY WOULD DEACON HELP ME?');
  r.run(3);
  vote(r, null, 'ANY ADVICE?');
  r.run(0.5);
  check(hw.story.choosing && (ben.w.story.coop?.left ?? -1) > 0, `one each and BEN silent: it waits for the clock (${ben.w.story.coop?.left} s on BEN's screen)`);
  const t = r.run(VOTE_SECONDS, () => !hw.story.choosing);
  const took = 3.5 + t;
  check(hw.story.said === 'ANY ADVICE?' && took > VOTE_SECONDS - 1 && took < VOTE_SECONDS + 1,
    `a tie, counted when the clock ran out ${took.toFixed(1)} s after the first pick: the host's pick (BEN, who never picked, did not count)`);
  talk(r);
}

// ---- 3. Triggers: a station (a guest arrives) ---------------------------------------------------------------
console.log('A station beat met by a guest:');
{
  const tpa = hw.stations.find((s) => s.def.name === 'TRADINGPOST ALPHA')!;
  r.run(1);
  check(hw.story.id === 'deacon_meet' && !hw.story.talking && hw.story.flags.has('call:ok') && !hw.story.flags.has('deacon_meet:ok'), 'the party is far from TRADINGPOST ALPHA: not yet');
  const c0 = credits([H, A, B]);
  r.run(2, () => hw.story.flags.has('deacon_meet:ok'), () => put(B.ship, tpa.x + tpa.dockRange + 60, tpa.y));
  check(hw.story.flags.has('deacon_meet:ok'), 'BEN (a guest) reaches the station: the beat is met for the party, the host far off');
  const got = credits([H, A, B]).map((c, i) => c - c0[i]);
  check(got.every((d) => d === storyPay(BEAT.deacon_meet)), `every pilot is paid (${got.join(', ')})`);
}

// ---- 4. An interlude: the party's goals, CONTINUE by vote ------------------------------------------------------
console.log('An interlude, for the party:');
let ilSave: SessionSave | null = null;
{
  gather();
  r.run(0.8);
  check(!!hw.story.interlude && !!ada.w.story.interlude && ada.w.story.speaker === hw.story.speaker, `the interlude on every machine (${hw.story.speaker} says why there is time)`);
  talk(r);
  r.run(0.5);
  const earnOf = (w: World) => w.story.goals.find((g) => g.progress.includes('/600'));
  check(!!earnOf(hw) && earnOf(ben.w)?.progress === earnOf(hw)?.progress && ben.w.story.goals.length === hw.story.goals.length,
    `the goals read the same on every screen (${hw.story.goals.map((g) => `${g.text} ${g.progress}`).join('; ')})`);
  A.credits += 400;
  r.run(1);
  check(earnOf(hw)?.progress === '400/600' && earnOf(ada.w)?.progress === '400/600', `a guest's earnings count for the party (${earnOf(ada.w)?.progress} on ADA's screen)`);
  ilSave = JSON.parse(JSON.stringify(hw.sessionState())) as SessionSave;
  r.keepHulls = false;
  B.ship.hull = Math.round(B.ship.hullMax / 2);
  const kitHurt = hw.storyKit().repaired;
  B.ship.hull = B.ship.hullMax;
  check(!kitHurt && hw.storyKit().repaired, 'hull at 100% reads every pilot\'s hull (BEN\'s half hull keeps it from being met)');
  r.keepHulls = true;
  check(!hw.storyContinue(hw.host) && !ben.w.storyContinue(ben.w.local), 'the gate refuses both host and guest CONTINUE');
  A.credits += 200;
  hw.story.noteJob();
  for (const p of hw.storyParty()) p.ship.setUpgrades([3, 3, 3, 3]);
  r.run(0.5);
  check(hw.story.goalsMet && ben.w.story.goalsMet, 'the host shares the cleared gate with guests');
  // CONTINUE THE STORY: BEN alone is not enough; with ADA it is a majority.
  check(ben.w.storyContinue(ben.w.local), "BEN asks to CONTINUE THE STORY from the journal");
  r.run(0.6);
  check(!hw.story.talking && hw.story.coop?.cont.length === 1 && ada.w.story.coop?.cont.includes(B.id) === true, 'one of three: the call waits (every screen shows 1/3 ASKED)');
  ada.w.storyContinue(ada.w.local);
  r.run(0.6);
  check(hw.story.talking && !!hw.story.interlude, 'ADA asks too: two of three, the contact calls');
  talk(r);
  r.run(0.5);
  check(hw.story.id === 'deacon_price' && !hw.story.interlude && hw.story.choosing, "and the next chapter begins (DEACON'S PRICE)");
}

// ---- 5. Rewards: a contact's advance for everyone; a costly reply on the host's purse; standing per pilot --------
console.log('Rewards:');
{
  const c0 = credits([H, A, B]);
  allVote(r, "WHAT'S IN IT FOR ME?");
  const got = credits([H, A, B]).map((c, i) => c - c0[i]);
  check(got.every((d) => d === 300), `Deacon's advance (300 CR) is paid to every pilot (${got.join(', ')})`);
  talk(r);
  r.run(0.3);
  const got2 = credits([H, A, B]).map((c, i) => c - c0[i] - 300);
  check(got2.every((d) => d === storyPay(BEAT.deacon_price)), `and the beat's pay too (${got2.join(', ')})`);
  calm(hw);
  // Reyes: a bribe is offered only when the host can pay it (the guests' purses do not count).
  H.credits = 100;
  A.credits = B.credits = 5000;
  hw.story.resume(save0('reyes', ['deacon_trust']));
  r.run(0.4);
  talk(r);
  r.run(0.6);
  const bribe = 'I CAN MAKE IT WORTH YOUR WHILE.';
  check(hw.story.choosing && !hw.story.choices.some((c) => c.text === bribe) && !ada.w.story.choices.some((c) => c.text === bribe),
    'the host has 100 CR: the 500 CR bribe is not offered (though the guests have 5000)');
  H.credits = 2000;
  hw.story.resume(save0('reyes', ['deacon_trust']));
  r.run(0.4);
  talk(r);
  r.run(0.6);
  check(ada.w.story.choices.some((c) => c.text === bribe), 'with 2000 CR it is offered on every screen');
  const c1 = credits([H, A, B]), s1 = [H, A, B].map((q) => q.standing[R_HELIOS]);
  allVote(r, bribe);
  const paid = credits([H, A, B]).map((c, i) => c - c1[i]), st = [H, A, B].map((q, i) => q.standing[R_HELIOS] - s1[i]);
  check(paid[0] === -500 && paid[1] === 0 && paid[2] === 0, `the host pays it (the story is the host's): ${paid.join(', ')}`);
  check(st.every((d) => d === -3), `and every pilot's Hegemony standing moves (${st.join(', ')})`);
  talk(r);
}

// ---- 6. A fight: the tail, scaled; extra fighters; a guest's kill; the clock on every screen ---------------------
console.log('The tail, for a party of three:');
{
  calm(hw);
  gather();
  hw.story.resume(save0('tail', ['deacon_trust']));
  r.run(0.4);
  through(r, 'CONSIDER IT DONE.');
  r.run(0.5);
  const tail = tagged(hw, 'tail')[0];
  const sp = solo('tail', ['deacon_trust'], hw.difficulty);
  sp.spawnStoryShips('tail');
  const one = tagged(sp, 'tail')[0];
  const k = 1 + PARTY_HULL * 2;
  check(!!tail && !!one && Math.abs(tail.hullMax - one.hullMax * k) <= 1 && Math.abs(tail.shieldMax - one.shieldMax * k) <= 1,
    `the shadow has ${k}x a lone pilot's hull and shield (${tail?.hullMax}/${tail?.shieldMax} against ${one?.hullMax}/${one?.shieldMax})`);
  const extra = tagged(hw, PARTY_TAG), want = extraFor([H, A, B]);
  check(extra.length === want && extra.every((s) => s.target === A.ship || s.target === B.ship), `and ${want} more fighters come with it, for the guests (${extra.length})`);
  // (play-4) They are not the shadow: named apart, and not marked as the objective (radar, map, HUD brackets).
  check(extra.every((s) => s.label !== tail?.label && !storyMark(s)) && !!tail && storyMark(tail),
    `the extra fighters are told apart from the shadow (${extra[0]?.label} against ${tail?.label}; only the shadow is marked)`);
  r.run(1.5);
  check(tagged(ada.w, 'tail').length === 1 && tagged(ben.w, PARTY_TAG).length === want, "the guests' screens know the story's ships (their tags came with the channel)");
  check(hw.story.timer > 0 && Math.abs(ada.w.story.timer - hw.story.timer) <= 1.01, `the beat's clock is on every screen (${Math.ceil(hw.story.timer)} s)`);
  check(ada.w.objectivePos()?.label === hw.objectivePos()?.label, `the gold marker points the same way (${hw.objectivePos()?.label ?? 'none'})`);
  const c0 = credits([H, A, B]);
  kill(hw, tail, A.ship);
  r.run(0.5);
  check(hw.story.flags.has('tail:ok'), "ADA's kill wins the fight for the party");
  const got = credits([H, A, B]).map((c, i) => c - c0[i]), pay = storyPay(BEAT.tail);
  check(got[0] === pay && got[2] === pay && got[1] >= pay, `every pilot is paid the beat's ${pay} CR (${got.join(', ')}: ADA's own kill bounty on top)`);
  r.run(2);
  check(tagged(hw, PARTY_TAG).length === 0, "the party's extra fighters withdraw with the fight");
}

// ---- 7. Triggers: a station by docking, a planet ------------------------------------------------------------------
console.log('Arrivals: a guest docked at the station; a guest at the planet:');
{
  check(hw.story.id === 'jax_intro', 'winning the tail brings Jax on the channel');
  talk(r);
  allVote(r);
  talk(r);
  check(hw.story.id === 'manifest_lead' && hw.story.flags.has('met_jax'), 'after meeting Jax, the trail leads to OUTPOST KORREX');
  talk(r);
  if (hw.story.choosing) { allVote(r); talk(r); }
  r.run(0.5);
  const korrex = hw.stations.find((s) => s.def.name === 'OUTPOST KORREX')!;
  check(!hw.story.flags.has('manifest_lead:ok'), 'not yet');
  hw.dock(A, korrex);
  r.run(1, () => hw.story.flags.has('manifest_lead:ok'));
  check(hw.story.flags.has('manifest_lead:ok'), 'ADA docks at OUTPOST KORREX: the party is there');
  hw.undock(A);
  calm(hw);
  hw.story.resume(save0('graxis_run', ['deacon_trust', 'reyes_honest']));
  r.run(0.4);
  through(r, 'ON MY WAY.');
  const gx = hw.sector.planets.find((p) => p.name === 'GRAXIS')!;
  r.run(1);
  check(hw.story.id === 'graxis_run' && hw.story.timer > 0, 'the race to GRAXIS is on');
  r.run(2, () => hw.story.id !== 'graxis_run', () => put(B.ship, gx.x + gx.r + 250, gx.y));
  check(hw.story.flags.has('graxis_run:ok'), "BEN reaches GRAXIS's approach first: the race is the party's");
}

// ---- 8. The ready check, scaling, and the party's retry: Halvarn's enforcers --------------------------------
console.log('A decisive fight: the ready check, the enforcers for three, the party retry:');
{
  calm(hw);
  gather();
  hw.story.resume(save0('hunted', ['deacon_trust', 'reyes_honest', 'graxis_run:ok']));
  r.run(0.4);
  through(r, 'SEND MORE.');
  sameCall(r, 'the READY prompt is on every machine');
  check(hw.story.readyCheck && ada.w.story.readyCheck, 'and it is a ready check');
  // NOT YET by the majority (the host said READY).
  vote(r, null, 'READY.');
  vote(r, ada, 'NOT YET.');
  r.run(0.4);
  vote(r, ben, 'NOT YET.');
  r.run(0.6, () => !hw.story.choosing);
  check(hw.story.said === 'NOT YET.', 'NOT YET from two of three (the host READY): not yet');
  talk(r);
  r.run(1);
  check(hw.story.waiting && !hw.story.talking && tagged(hw, 'enforcer').length === 0, 'the fight waits; nothing comes');
  check(ada.w.story.waiting && journalEntries(ben.w, ben.w.local)[0].status === 'DECISIVE', 'every screen shows the beat DECISIVE and who waits');
  // (vote-6) The host docks to rearm while the guests wait in flight, and launches: the question comes again,
  // as the journal promises, though the party was never all out of flight.
  hw.dock(H, kh);
  r.run(2);
  check(!hw.story.talking, 'the host docks (the guests fly on): nothing is asked');
  hw.undock(H);
  const asked = r.run(12, () => hw.story.talking);
  check(hw.story.talking && hw.story.waiting, `the host launches: the contact asks again (${asked.toFixed(1)} s)`);
  talk(r);
  allVote(r, 'NOT YET.');
  talk(r);
  r.run(1);
  gather();
  check(hw.story.waiting && !hw.story.talking, 'NOT YET again: it waits');
  // A guest's ENTER in flight hails; everyone READY starts it at once.
  ben.w.storyHail(ben.w.local);
  r.run(0.6);
  check(hw.story.talking, "BEN's ENTER in flight hails the contact: the question comes again");
  talk(r);
  r.run(0.5);
  vote(r, null, 'READY.');
  vote(r, ada, 'READY.');
  vote(r, ben, 'READY.');
  r.run(0.6, () => !hw.story.choosing);
  check(hw.story.said === 'READY.', 'everyone READY: at once');
  talk(r);
  r.run(0.8);
  check(hw.story.ready && hw.story.fighting && tagged(hw, 'enforcer').length > 0, `the fight starts (${tagged(hw, 'enforcer').length} enforcers)`);
  const sp = solo('hunted', [], hw.difficulty);
  sp.spawnStoryShips('enforcers');
  const one = tagged(sp, 'enforcer')[0], k = 1 + PARTY_HULL * 2;
  check(!!one && tagged(hw, 'enforcer').every((s) => s.cls !== one.cls || Math.abs(s.hullMax - one.hullMax * k) <= 1),
    `each enforcer has ${k}x a lone pilot's (${tagged(hw, 'enforcer').map((s) => s.hullMax).join(', ')} against ${one?.hullMax})`);
  check(tagged(hw, PARTY_TAG).length === extraFor([H, A, B]), `and ${extraFor([H, A, B])} extra fighters ride with the wave`);
  // One pilot down: the fight goes on; they come back.
  kill(hw, A.ship, null);
  r.run(0.5);
  check(hw.story.retries === 0 && hw.story.fighting, 'ADA shot down alone: the fight goes on');
  r.run(4.5);
  check(A.ship.alive && hw.story.fighting, 'and ADA respawns and rejoins it');
  kill(hw, H.ship, null);
  r.run(0.5);
  check(hw.story.retries === 0 && hw.story.fighting, 'the host shot down alone: the fight goes on');
  r.run(4.5);
  // The whole party down at once: a retry.
  kill(hw, H.ship, null);
  kill(hw, A.ship, null);
  kill(hw, B.ship, null);
  r.run(0.5);
  check(hw.story.retries === 1 && hw.story.waiting && !hw.story.fighting && hw.story.id === 'hunted', 'all three down at once: the fight is lost and retried (the beat waits again)');
  r.run(1);
  check(tagged(hw, 'enforcer').length === 0 && tagged(hw, PARTY_TAG).length === 0, 'the enforcers and the extra fighters withdraw');
  const back = r.run(14, () => hw.story.talking);
  check(hw.story.talking && [H, A, B].every((q) => q.ship.alive), `the party back in flight, the contact asks again (${back.toFixed(1)} s)`);
  talk(r);
  r.run(0.5);
  // The host READY, the others silent: the host goes after READY_WAIT.
  vote(r, null, 'READY.');
  r.run(READY_WAIT - 2);
  const hr = ada.w.story.coop?.hostReady ?? -1;
  check(hw.story.choosing && hr > 0 && hr <= 3, `the host READY alone: everyone sees the countdown (${hr} s on ADA's screen)`);
  const t = r.run(4, () => !hw.story.choosing);
  check(hw.story.said === 'READY.', `${READY_WAIT} s after the host's READY, the fight starts without the rest (${(READY_WAIT - 2 + t).toFixed(1)} s)`);
  talk(r);
  r.run(0.5);
  check(hw.story.fighting && tagged(hw, 'enforcer').length > 0, 'the enforcers are back');
  // The guests finish them.
  r.run(40, () => hw.story.id !== 'hunted', () => { for (const s of tagged(hw, 'enforcer')) kill(hw, s, B.ship); });
  check(hw.story.flags.has('hunted:ok'), "the guests' kills win it: NO CLEAN EXIT done");
}

// ---- 9. Mara's run: a guest's convoy -------------------------------------------------------------------------
console.log("Mara's run, by a guest's convoy:");
{
  calm(hw);
  gather();
  check(hw.story.id === 'mara_run', "on to Mara's run");
  through(r, 'ON MY WAY.');
  r.run(0.5);
  const vip = tagged(hw, 'vip')[0];
  check(!!vip && vip.holding, 'her LANTERN holds off KESTREL HAVEN until one of the party is with her');
  if (vip) {
    vip.ambushes = 9; // (no interceptors on this one: the drive and the trigger alone)
    put(H.ship, vip.x + 6000, vip.y + 6000);
    put(B.ship, vip.x - 6000, vip.y + 6000);
    put(A.ship, vip.x + 400, vip.y);
    A.fuel = A.fuelMax;
    A.warpCool = 0;
    r.run(2.5);
    check(!vip.holding, 'ADA (a guest) comes alongside, the host far off: she is under way');
    const gt = ada.w.warpTargets(ada.w.local)[0];
    check(gt?.label === `CONVOY TO ${MARA_TO}` && ada.w.warpFuel(ada.w.local, gt) === 0, `ADA's own nav menu offers ${gt?.label}, no fuel`);
    {
      // (play-3) In a session she jumps only to her port: ADA warping to the gate beside her leaves her, on ADA's own fuel.
      const gate = hw.warpTargets(A).find((q) => q.kind === 'gate')!;
      const dest = hw.warpTargets(A)[0];
      A.fuel = 1e4;
      check(hw.warpFuel(A, gate) > 0 && hw.warpFuel(A, dest) === 0, `beside her, a jump to the gate is ADA's own (${hw.warpFuel(A, gate)} fuel); to ${MARA_TO} it is hers (0)`);
      hw.startWarp(A, gate);
      check(A.warp.phase === 1 && A.warp.convoy === null, "ADA's warp to the gate does not take Mara along");
      hw.breakWarp(A);
      // (net-1) One convoy at a time: the host takes her first; ADA's jump beside them is ADA's own, and cannot claim her.
      put(H.ship, vip.x - 400, vip.y);
      hw.startWarp(H, hw.warpTargets(H)[0]);
      const fuelA = A.fuel;
      hw.startWarp(A, dest);
      check(H.warp.convoy === vip && A.warp.phase === 1 && A.warp.convoy === null && hw.warpFuel(A, dest) > 0,
        `the host's convoy jump holds her: ADA's, begun after it, is ADA's own (${hw.warpFuel(A, dest)} fuel, not hers)`);
      hw.breakWarp(A);
      hw.breakWarp(H);
      check(A.fuel === fuelA && hw.warpFuel(A, dest) === 0, 'both broken off: she is free for a convoy again');
      put(H.ship, vip.x + 6000, vip.y + 6000);
      A.warpCool = 0;
      A.fuel = A.fuelMax;
      r.run(0.5);
    }
    const c0 = credits([H, A, B]);
    if (gt) ada.w.startWarp(ada.w.local, gt);
    r.run(3, () => A.warp.phase > 0);
    check(A.warp.convoy === vip, "the host takes ADA's warp as a convoy jump with Mara");
    r.run(40, () => A.warp.phase === 0);
    r.run(0.2);
    check(dist(vip, A.ship) < A.ship.half + vip.half + 500 || hw.story.flags.has('mara_run:ok'), 'she arrives beside ADA');
    r.run(60, () => hw.story.flags.has('mara_run:ok') || hw.story.flags.has('mara_run:fail'));
    check(hw.story.flags.has('mara_run:ok'), "she makes port: RUNNING LIGHTS is the party's");
    const got = credits([H, A, B]).map((c, i) => c - c0[i]);
    check(got.every((d) => d === storyPay(BEAT.mara_run)), `every pilot is paid (${got.join(', ')})`);
  }
}

// ---- 10. Scaling: the hauler and the Ashgrave; a boss kill by a guest -----------------------------------------
console.log('The hauler and the Ashgrave for three; the boss:');
{
  calm(hw);
  gather();
  hw.story.resume(save0('cache_lost', ['deacon_trust']));
  hw.spawnStoryShips('hauler');
  const sp = solo('cache_lost', ['deacon_trust'], hw.difficulty);
  sp.spawnStoryShips('hauler');
  const h3 = tagged(hw, 'hauler')[0], h1 = tagged(sp, 'hauler')[0], k = 1 + PARTY_HULL * 2;
  check(!!h3 && !!h1 && Math.abs(h3.hullMax - h1.hullMax * k) <= 1, `the hauler: ${h3?.hullMax} against ${h1?.hullMax}`);
  calm(hw);
  const fl = ['deacon_trust', 'trench_run:ok'];
  hw.story.resume(save0('ashgrave', fl));
  r.run(0.4);
  through(r, 'THIS ENDS NOW.');
  check(hw.story.readyCheck, 'the Ashgrave waits for READY');
  allVote(r, 'READY.');
  talk(r);
  r.run(1);
  const boss = tagged(hw, 'boss')[0];
  const sb = solo('ashgrave', fl, hw.difficulty);
  sb.spawnStoryShips('boss');
  const b1 = tagged(sb, 'boss')[0];
  check(!!boss && !!b1 && Math.abs(boss.hullMax - b1.hullMax * k) <= 1 && Math.abs(boss.shieldMax - b1.shieldMax * k) <= 1,
    `the Ashgrave: ${boss?.hullMax}/${boss?.shieldMax} against ${b1?.hullMax}/${b1?.shieldMax}`);
  check(!!boss && boss.shield === 0, "and the Bellows' window still has her shields out");
  if (boss) kill(hw, boss, B.ship);
  r.run(0.5);
  check(hw.story.flags.has('ashgrave:ok'), "BEN's kill brings her down: ASHGRAVE done");
}

// ---- 11. The Spindle: the party in the Seam, a guest's shot ---------------------------------------------------------
console.log('The Spindle: the Seam for the party:');
{
  calm(hw);
  gather();
  hw.story.resume(save0('trench_run', ['warm']));
  r.run(0.4);
  through(r, 'ON MY WAY.');
  check(!hw.spindleWanted(), 'before READY the Spindle takes nobody');
  allVote(r, 'READY.');
  talk(r);
  r.run(0.3);
  check(hw.spindleWanted(), 'READY: the Spindle takes the party');
  hw.practiceTrench();
  r.run(2);
  check(!hw.trench.practice && hw.trench.phase === TR_RUN && ada.w.sectorIndex === TRENCH_SURFACE && ben.w.sectorIndex === TRENCH_SURFACE,
    "the party is down in the Seam together, on the story's run");
  {
    // (play-5) With Corwin's recorder aboard his line is in the nav: on a guest's screen, the next barrier ahead of the guest.
    hw.story.flags.add('hive:proof');
    r.run(0.3);
    const me = ada.w.local.ship, hy = ada.w.host.ship.y;
    const plates = ada.w.trench.layout.barriers.filter((q) => q.kind === 'plate' && q.y > hy + 40).sort((a, c) => a.y - c.y);
    const ahead = plates[2];
    const y0 = me.y;
    if (ahead) me.y = ahead.y - 30;
    const o = ada.w.objectivePos();
    check(!!ahead && ada.w.story.flags.has('hive:proof') && o?.label === "CORWIN'S LINE" && o.y === plates[3]?.y,
      `ADA's waypoint is the gap past ADA's own position (${o?.y} for ${plates[3]?.y}; the host's next is ${plates[0]?.y})`);
    me.y = y0;
    hw.story.flags.delete('hive:proof');
    r.run(0.3);
  }
  const shoot = (s: Ship): void => {
    hw.bolts.push({ x: TRENCH_X, y: WELL_Y - VENT_R - 2, z: 0, vx: 0, vy: 600, vz: 0, life: 1, dmg: 10, pen: 0, thick: false, len: 0.02, owner: s, core: 0, glow: 0, missile: null, target: null, k: 0 } as any);
  };
  r.run(12, () => hw.trench.phase !== TR_RUN, () => { if (hw.trench.open && hw.trench.phase === TR_RUN) shoot(A.ship); });
  check(hw.trench.phase === TR_WON && hw.trench.hitBy === A, `a guest's shot through the open Bellows (${hw.trench.hitBy?.name ?? 'nobody'})`);
  r.run(0.5);
  check(hw.story.flags.has('trench_run:ok'), 'settles the Seam for the party');
  r.run(14, () => hw.sectorIndex === 0 && hw.descent.phase === 0);
  check(hw.sectorIndex === 0, 'and the party is thrown clear together');
}

// ---- 12. The hive: a guest carries Corwin's recorder out ---------------------------------------------------------
console.log("The hive: a guest brings the recorder out:");
{
  const LUMEN = surfaceIndexOf(2, 'LUMEN SHARD'), site = SURFACES.find((d) => d.planet === 'LUMEN SHARD')!.hive!;
  hw.loadSector(LUMEN, false);
  calm(hw);
  // (Over the clearing, clear of the storm wall: holding into it takes the party up.)
  put(H.ship, site.x + 700, site.y + 300);
  put(A.ship, site.x + 800, site.y - 300);
  put(B.ship, site.x + 900, site.y);
  r.run(2);
  calm(hw);
  check(ada.w.sectorIndex === LUMEN && ben.w.sectorIndex === LUMEN, 'the party is on LUMEN SHARD');
  hw.story.resume(save0('hive_cave', ['deacon_trust', 'hive_descent:ok']));
  r.run(0.4);
  through(r);
  r.run(0.5, undefined, () => put(B.ship, site.x + 120, site.y));
  B.hivePrompt = true;
  hw.beginHive(B);
  r.run(5, () => B.boarding !== null);
  const bd = B.boarding as any;
  check(!!bd && bd.hive, 'BEN lands at the mouth and goes in');
  if (bd) {
    const av = bd.avatar(B.id);
    if (av) av.tally.item = true;
    if (bd.item) bd.item.taken = true;
    if (!av) bd.result.item = true;
    hw.endBoarding(B);
  }
  r.run(0.6);
  check(hw.story.flags.has('recorder') && hw.story.flags.has('hive_cave:ok'), "BEN carries Corwin's recorder out: WHAT CORWIN LEFT is met for the party");
  r.run(1);
  check(ada.w.story.flags.has('recorder') && ada.w.story.log.join('|') === hw.story.log.join('|'), "and every guest's journal has it");
  hw.loadSector(0, false);
  calm(hw);
  r.run(2);
  gather();
}

// ---- 13. A guest joining mid-beat and mid-call ---------------------------------------------------------------------
console.log('A guest joining mid-call:');
let cy: G | null = null;
{
  calm(hw);
  hw.story.resume(save0('offer', ['deacon_trust', 'reyes_honest'], ['BURNED THE TAIL BEFORE IT REPORTED IN.', 'TOLD COMMANDER REYES THE TRUTH.']));
  r.run(0.4);
  hw.storyNext(H);
  hw.storyNext(H);
  r.run(0.3);
  check(hw.story.line === 1, 'the call is on its second line');
  cy = r.join('CY');
  r.run(3, () => cy!.s.state === 'playing' && cy!.w.story.active);
  r.run(0.6);
  const C = r.pilot(cy);
  check(!!C && cy.w.story.id === 'offer' && cy.w.story.line === hw.story.line && cy.w.story.text === hw.story.text, `CY joins mid-call and hears the rest of it (line ${cy.w.story.line}: "${cy.w.story.text.slice(0, 40)}...")`);
  check(cy.w.story.log.join('|') === hw.story.log.join('|') && journalEntries(cy.w, cy.w.local)[0].lines.some((l) => l.startsWith('SO FAR:')),
    "with the journal's record so far");
  talk(r);
  r.run(0.5);
  const [first, second] = hw.story.choices.map((c) => c.text);
  vote(r, null, first);
  r.run(0.6);
  check(cy.w.story.choosing && cy.w.story.coop?.party === 4 && cy.w.story.coop.votes.some((v) => v[0] === H.id), "the replies, the host's mark and a party of four on CY's screen");
  vote(r, ada, first);
  vote(r, ben, first);
  r.run(0.6);
  check(hw.story.choosing, 'three of four have picked: it waits for CY (or the clock)');
  vote(r, cy, second);
  r.run(0.6, () => !hw.story.choosing);
  check(!hw.story.choosing && hw.story.said === first, `CY's pick counts: four picked, the majority's reply is said (${first})`);
}

// ---- 14. Saves: the guest's own; the host's session, loaded ------------------------------------------------------
console.log('Saves:');
{
  check(JSON.stringify(readSave('1')?.story) === mineBefore, "the guest's own single-player save is untouched");
  check(!saveWorld('1', ada.w) && !saveWorld('auto', ada.w) && JSON.stringify(readSave('1')?.story) === mineBefore, "a guest's copy of the host's story can never be saved over it");
  check(!!ada.keep && !('story' in (ada.keep as any)) && !('story' in (ada.keep.pilot as any)), "what a guest's machine keeps of the session is its pilot, never the story");
  // A session saved mid-beat, loaded: the story picks up from the beat's start, for everyone.
  hw.story.resume(save0('event_horizon', ['deacon_trust', 'reyes_honest', 'ghost_signal:ok', 'ghost_found:ok'], ["FOUND CORWIN'S CHART."]));
  r.run(0.5);
  const save = JSON.parse(JSON.stringify(hw.sessionState())) as SessionSave;
  const r2 = rig('STORYB', save);
  check(r2.hw.story.id === 'event_horizon' && noHull(r2.hw.story.flags) === noHull(hw.story.flags) && r2.hw.story.log.join('|') === hw.story.log.join('|') && r2.hw.story.talking,
    'a session save loaded: the host has the story where it was (the beat replays its call)');
  const eve = r2.join('EVE');
  r2.run(1.5);
  r2.host.launch();
  r2.run(2);
  sameCall(r2, "and a guest joining the loaded session hears it");
  // A session saved in an interlude: it goes on where it was, the party's earnings kept.
  const r3 = rig('STORYC', ilSave!);
  r3.run(0.5);
  const e3 = r3.hw.story.goals.find((g) => g.progress.includes('/600'));
  check(!!r3.hw.story.interlude && r3.hw.story.id === 'deacon_price' && e3?.progress === '400/600', `an interlude's session save resumes the interlude (${e3?.progress})`);
  void eve;
}

// ---- 15. The review's fixes --------------------------------------------------------------------------------------
console.log('A guest stranded aboard is still in the fight (play-2):');
{
  const party = hw.storyParty();
  const was = party.map((q) => ({ alive: q.ship.alive, dead: q.deadTimer, boarding: q.boarding }));
  for (const q of party) if (q !== A) q.deadTimer = 3;
  A.ship.alive = false;
  (A as any).boarding = { hive: false };
  check(party.length === 4 && !hw.partyDown(), "ADA aboard a boarded ship, ADA's own ship shot away: with the rest of the party down, the party is not down (no retry)");
  (A as any).boarding = null;
  check(hw.partyDown(), 'ADA not aboard: everyone down is the party down');
  party.forEach((q, i) => { q.ship.alive = was[i].alive; q.deadTimer = was[i].dead; (q as any).boarding = was[i].boarding; });
}

console.log("Corwin's recorder carried out between chapters (play-1):");
{
  const w = new World(models, stacks);
  w.story.resume(JSON.parse(JSON.stringify(ilSave!.story)) as StorySave);
  check(!!w.story.interlude && !w.story.flags.has('recorder'), `an interlude, before ${w.story.id}`);
  w.story.onEvent('uncovered');
  const line = "CUT CORWIN'S RECORDER OUT OF THE HIVE ON LUMEN SHARD.";
  check(w.story.flags.has('recorder') && w.story.flags.has('hive:proof') && w.story.log.includes(line) && w.story.snapshot().flags.includes('recorder'),
    'the recorder is aboard, in the record, and saved');
  w.story.skipInterlude();
  const snap = w.story.snapshot();
  check(!w.story.interlude && w.story.flags.has('recorder') && snap.flags.includes('recorder') && snap.log.includes(line),
    `the next chapter (${w.story.id}) begins with it: the hive's beat can still be met`);
}

console.log("The party's count, on a stand-in world (net-2, net-3, net-5, vote-2, vote-4, vote-5, vote-7):");
{
  type Opt = { text: string; credits?: number; act?: string };
  const P = (id: number): Pilot => ({ id }) as unknown as Pilot;
  const host = P(1), g1 = P(2), g2 = P(3), g3 = P(4);
  let party = [host, g1, g2], funds = 5000, said = -1, busy = false, rang = 0;
  const st = {
    choosing: false, readyCheck: false, goalsMet: true, serial: 10, id: 'il0', interlude: null as unknown, coop: null as CoopVotes | null, choices: [] as Opt[],
    resetFunds(): void { /* */ }, continueStory(): boolean { if (busy) return false; rang++; return true; },
  };
  const fw = { story: st, host, storyParty: () => party, funds: () => funds, chooseReply: (i: number) => { said = i; st.choosing = false; } } as unknown as World;
  const fresh = (choices: Opt[], ready = false): void => { st.choosing = true; st.readyCheck = ready; st.serial++; st.choices = choices; said = -1; };
  const cs = new CoopStory(fw);
  const tick = (sec: number): void => { for (let i = 0; i < Math.round(sec * 4); i++) cs.update(0.25); };
  // The only pilot who had picked leaves: the next first pick starts the clock afresh.
  fresh([{ text: 'A' }, { text: 'B' }]);
  cs.vote(g1, 0);
  tick(17);
  party = [host, g2];
  tick(40);
  cs.vote(host, 1);
  tick(5);
  check(said === -1 && st.coop?.left === VOTE_SECONDS - 5, `the only pilot who had picked left: the host's pick, 40 s on, has a whole ${VOTE_SECONDS} s (${st.coop?.left} s left after 5)`);
  tick(VOTE_SECONDS - 5);
  check(said === 1, 'and is counted when that clock runs out');
  // A changed pick comes no faster than REVOTE_GAP.
  party = [host, g1, g2];
  fresh([{ text: 'A' }, { text: 'B' }, { text: 'C' }]);
  const first = cs.vote(g1, 0), again = cs.vote(g1, 1);
  check(first && !again && !!st.coop?.votes.some((v) => v[0] === g1.id && v[1] === 0), 'a pick changed at once is not taken (each change resends the channel)');
  tick(REVOTE_GAP + 0.25);
  check(cs.vote(g1, 1) && !!st.coop?.votes.some((v) => v[0] === g1.id && v[1] === 1), `one changed ${REVOTE_GAP} s later is`);
  // A payment the host can no longer make is not counted.
  fresh([{ text: 'BRIBE', credits: -2000 }, { text: 'NO.' }]);
  funds = 2050;
  cs.vote(host, 0);
  cs.vote(g1, 0);
  funds = 1845;
  cs.vote(g2, 1);
  check(said === 1, `two pick a 2000 CR bribe the host could pay, but the host has ${funds} CR when it is counted: the free reply is said`);
  funds = 5000;
  // The ready check's countdown: the vote's clock before the host's READY, then the sooner of the host's wait and that clock.
  fresh([{ text: 'READY.', act: 'ready' }, { text: 'NOT YET.', act: 'wait' }], true);
  cs.vote(g1, 1);
  tick(1);
  const before = coopStatus(true, st.coop!);
  check(before === `READY CHECK - 0/3 READY - ${VOTE_SECONDS - 1}S`, `before the host's READY every screen has the vote's clock (${before})`);
  tick(11);
  cs.vote(host, 0);
  const hr = st.coop?.hostReady ?? -1;
  check(hr === VOTE_SECONDS - 12, `the host says READY 12 s in: the screens count ${VOTE_SECONDS - 12} s (the vote's clock), not ${READY_WAIT} (${hr})`);
  tick(VOTE_SECONDS - 12);
  check(said === 0, 'and the fight starts when they reach 0');
  // CONTINUE THE STORY: a majority that comes as the party shrinks, or while the channel is busy, still calls.
  st.choosing = false;
  st.readyCheck = false;
  st.interlude = { contact: 'deacon' };
  st.id = 'il1';
  party = [host, g1, g2, g3];
  cs.goOn(g1);
  cs.goOn(g2);
  tick(0.5);
  check(rang === 0 && st.coop?.cont.length === 2, 'two of four ask (the host not among them): not yet');
  party = [host, g1, g2];
  tick(0.5);
  check(rang === 1 && st.coop?.cont.length === 0, 'a pilot leaves: two of three is a majority, and the contact calls');
  st.id = 'il2';
  busy = true;
  cs.goOn(host);
  cs.goOn(g1);
  tick(0.5);
  check(rang === 1 && st.coop?.cont.length === 2, 'two of three ask while a check-in is on the channel: the call waits for it');
  busy = false;
  tick(0.5);
  check(rang === 2, 'the check-in over, the call comes');
  // (Asks a pilot then answers NOT YET to a check-in are taken back: their latest word.)
  st.id = 'il3';
  busy = true;
  cs.goOn(host);
  cs.goOn(g1);
  fresh([{ text: 'READY.', act: 'ready' }, { text: 'NOT YET.', act: 'wait' }]);
  cs.vote(host, 1);
  cs.vote(g1, 1);
  cs.vote(g2, 0);
  busy = false;
  tick(0.5);
  check(said === 1 && rang === 2 && st.coop?.cont.length === 0, 'the two who asked answer the check-in NOT YET: their asks are dropped, and nothing calls');
}

console.log("A host's older save and a guest's newer purse (solo-1):");
{
  const r6 = rig('STORYF');
  const dot = r6.join('DOT'), gus = r6.join('GUS');
  r6.run(1.5);
  r6.host.launch();
  r6.run(2);
  const D = r6.pilot(dot), Gp = r6.pilot(gus);
  for (const q of [D, Gp]) if (q.docked || q.berthed) r6.hw.undock(q);
  calm(r6.hw);
  r6.run(0.5);
  check(r6.hw.story.id === 'crew_call' && r6.hw.story.talking && !!r6.hw.story.campaign, `a new session, its campaign ${r6.hw.story.campaign}: Telk's call`);
  const s0 = JSON.parse(JSON.stringify(r6.hw.sessionState())) as SessionSave;
  const d0 = D.credits, pay = storyPay(BEAT.crew_call);
  talk(r6);
  allVote(r6);
  talk(r6);
  r6.run(0.5);
  check(r6.hw.story.flags.has('crew_call:ok') && D.credits === d0 + pay, `the call is done; DOT is paid ${pay} CR`);
  r6.run(5, () => dot.keep?.pilot.credits === D.credits);
  const key = `${r6.hw.story.campaign}:beat:crew_call`;
  check(dot.keep?.pilot.credits === D.credits && !!dot.keep?.pilot.storyPaid?.includes(key), "DOT's machine keeps the pilot, the payout in its record");
  // The host's session is lost; the host loads the older save (before the call was done); both guests come back.
  const r7 = rig('STORYF', s0);
  check(r7.hw.story.campaign === r6.hw.story.campaign && r7.hw.story.id === 'crew_call', 'the older save: the same campaign, the call to play again');
  const dot2 = r7.join('DOT', dot.keep, dot.key), gus2 = r7.join('GUS', null, gus.key);
  r7.run(1.5);
  r7.host.launch();
  r7.run(2);
  const D2 = r7.pilot(dot2), G2 = r7.pilot(gus2), gusSaved = s0.pilots.find((q) => q.name === 'GUS')?.credits;
  check(!!D2 && D2.credits === D.credits && !!G2 && G2.credits === gusSaved,
    `DOT comes back with the purse DOT's machine kept (${D2?.credits}); GUS, who offers none, as the save had them (${G2?.credits})`);
  calm(r7.hw);
  const c0 = credits([r7.hw.host, D2, G2]);
  talk(r7);
  allVote(r7);
  talk(r7);
  r7.run(0.5);
  const got = credits([r7.hw.host, D2, G2]).map((c, i) => c - c0[i]);
  check(r7.hw.story.flags.has('crew_call:ok') && got[0] === pay && got[1] === 0 && got[2] === pay,
    `the call replayed: the host and GUS are paid again (their purses went back with the save), DOT is not (${got.join(', ')})`);
}

console.log('The comms and the helm (vote-1):');
{
  const sp2 = new World(models, stacks);
  sp2.story.resume(save0('deacon_meet'));
  for (let i = 0; i < 40 && !sp2.story.choosing; i++) { sp2.story.chars = 999; sp2.story.advance(); }
  check(sp2.story.choosing && sp2.storyPicking(sp2.host) && !sp2.storyVoted(sp2.host), 'alone, the comms keeps the helm until the reply is said');
  const src = readFileSync('src/main.ts', 'utf8');
  check(/const menuOpen = jump\.menu \|\| warp\.menu \|\| world\.storyPicking\(me\);/.test(src) && /const touchLive = [^;]*!world\.storyPicking\(me\);/.test(src),
    'main.ts: the helm, guns and touch stick are held only while this pilot is still picking (World.storyPicking)');
  check(/pickFrom\(story\.choices\.length, story\.choiceSel, 'choice:', !world\.multiplayer\)/.test(src) && /else if \(world\.multiplayer && !commandConfirm && input\.pressed\('Escape'\)\) flightPause\(\);/.test(src),
    'main.ts: in a session SPACE (the guns) does not say a reply in flight, and ESC opens the menu while picking');
}

console.log(failures ? `${failures} FAILED` : 'OK');
if (failures) process.exitCode = 1;
