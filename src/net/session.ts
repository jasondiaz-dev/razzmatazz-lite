/**
 * A multiplayer session, on top of a transport (transport.ts) and the protocol (protocol.ts).
 *
 * HostSession sits beside the host's World, which runs as it does in single player with one pilot
 * for each player. Before each frame it hands every guest's newest controls to the world; after,
 * it reads off what changed (ships, pickups and rocks that came and went, shots fired) and, twenty
 * times a second, sends each guest the events and a snapshot of what is near them.
 *
 * Ports, contracts and saves (phase 3): a guest asks to dock and the host docks their pilot, telling
 * every mirror how the sequence goes; what a guest does in port is a request the host carries out
 * with World.portDo, answering with the menu's line and the pilot's own state; each guest is sent
 * their contracts and side jobs as they change, and the port they are in. A pilot who leaves is
 * kept on the world's bench, so the same name coming back (in this session, or one loaded from its
 * save) gets them again.
 *
 * Crewing (phase 4): a guest asks to join a friend's warship's crew, or to launch from it, and the
 * host seats or launches their pilot; who crews whom travels with the list of pilots. A gunner's aim,
 * trigger and missile key are the ones in their controls; a shot says which gunner fired it; and each
 * snapshot says how the turrets of every pilot's warship are turned.
 *
 * Boarding together (phase 5): a guest asks to board a ship (or to take a prize's helm) and the host
 * starts their pilot's approach; a boarded ship has one interior on the host (Ship.raid, a shared
 * Boarding) which the host's world steps. A guest aboard is told the interior as it stands on
 * entering, then what happens in it (events) and, with each snapshot, where the party and the
 * crew are; their controls on foot go to the host every frame, their own avatar walking at once on
 * their mirror of it; what changes the ship (a locker, a hacked lock, the airlock) is asked for.
 *
 * GuestSession sits beside a guest's mirror World (World with { mirror: true }): it builds the
 * sector the host describes, keeps the other ships where the host had them a tenth of a second ago
 * (drawn between snapshots), sends the local pilot's controls and lets the mirror fly their ship on
 * them at once, and puts that ship right against each snapshot. It also keeps this machine's clock
 * against the host's, and with it the music's beat.
 *
 * Race specials (game/specials.ts): Z rides in a guest's controls and the host uses the special; what
 * it shows and sounds like goes to every guest as an 'fx' event (shown with the rest of the picture,
 * a tenth of a second back), each ship's snapshot says whether hers is in use or charging, and a
 * guest's own says how its recharge stands.
 *
 * Neither touches the browser: the clock and the beat are handed in, so both run headless in tests.
 */
import type { Host, Link } from './transport';
import { ClockSync, answerPing, type Ping, type Pong } from './clock';
import {
  BEAT_MS, FAR_EVERY, HOLD_MS, INTERP_MS, MANEUVERS, MAX_PILOTS, NEAR, OF_ALIVE, OF_AUTO, OF_BOOST, OF_MANEUVER, PROTOCOL,
  SF_ALIVE, SF_ANGRY, SF_ATT, SF_BOOST, SF_CAPTURED, SF_CHARGE, SF_DOCK_Z, SF_FINISH, SF_HP, SF_FAUNA, SF_HUNTING, SF_MANEUVER, SF_OVERLOAD, SF_SPARES, SF_SPECIAL, SF_THROTTLE, SHOT_RANGE, SNAP_HZ,
  packControls, unpackControls, type ControlMsg, type Event, type FiredRec, type OwnRec, type SectorMsg, type ShipRec, type SnapshotMsg,
} from './protocol';
import { LABEL_MAX, PREDICTED_SFX, type BoltWire, type MirrorInput, type Pilot, type Ship, type World, type WorldTap } from '../game/world';
import { FOOT_REST, type Boarding, type BoardEvent, type BoardWire, type FootControls } from '../game/boarding';
import { PORT_VERBS, type PortResult, type PortVerb } from '../game/port';
import type { Controls } from '../game/pilot';
import type { ManeuverKind } from '../game/maneuvers';
import { bugWord } from '../game/bugs';
import { starterCredits } from '../game/races';
import { sfx, type SfxName } from '../audio/sound';
import { wrapAngle } from '../core/math';
import { FIN_CHROME } from '../render/metal';
import { cleanStored, pilotName, type StoredPilot } from '../game/keep';

const NEUTRAL: Controls = { steer: 0, thrust: 0, boost: false, fire: false, missile: false, aimX: 0, aimY: 0, aimValid: false };
/** Rocks to a message when a sector is described. */
const ROCK_CHUNK = 150;
/** A guest's own copy of their pilot is sent again, when it has changed, at most this often (ms). */
const KEEP_MS = 3000;
/** A batch of events longer than this (characters of JSON) goes in parts, each well under what a link takes in (transport.ts MAX_MESSAGE). */
export const BATCH_SPLIT = 32 * 1024;
/** A link that has not said hello this long after connecting is closed (ms). */
export const HELLO_MS = 15000;
/**
 * What a guest may send, by kind: a rate a second and a burst. Normal play stays far under each:
 * controls go once a frame (a 240 Hz display sends 240 a second), requests a few a second (a menu
 * clicked through, a key held), chat a line now and then, clock pings four a second at most.
 */
export const RATES = { ctl: [500, 500], req: [30, 60], chat: [2, 6], ping: [10, 20] } as const;
/** A guest whose messages are being dropped (over the rates) for this long without a second's break is disconnected (ms). */
export const FLOOD_MS = 5000;
type Rate = keyof typeof RATES;
/** A pilot's key in a session: what has them back by their name (random, 128 bits, hex). */
export function makeKey(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
const isKey = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/**
 * The most a guest takes in one message from its host: events in a batch, ships in a sector or a
 * snapshot, rocks in a chunk, names in the lobby (far above what a sector holds: a host's message
 * that claims more is dropped, not worked through).
 */
const MAX_ITEMS = 4000;
const fewer = (v: unknown, n = MAX_ITEMS): v is unknown[] => Array.isArray(v) && v.length <= n;

// --------------------------------------------------------------------------------------------
// The host
// --------------------------------------------------------------------------------------------

export interface HostOptions {
  /** This machine's clock, in milliseconds (performance.now()). */
  now(): number;
  /** When beat 0 of the host's music sounded on that clock (null: no music is running). */
  epoch(): number | null;
  /** The hulls a new guest may start in (every race's fighter, shuttle and transport, race by race); the second is the default. */
  hulls: { race: number; cls: number }[];
  /** How long a link may go without saying hello (ms; HELLO_MS unless a test says otherwise). */
  helloMs?: number;
}

interface Guest {
  link: Link;
  pilot: Pilot | null;
  /** The newest controls received, their sequence number and when they came. */
  ctl: Controls;
  seq: number;
  at: number;
  fresh: boolean;
  /** The controls the world is flying on, and for how long it has (seconds of flight). */
  ack: number;
  held: number;
  /** A missile asked for in controls the world has not yet flown on; and Z, likewise (a tap can fall between two frames). */
  missile: boolean;
  special: boolean;
  /** Maneuvers called and started. */
  mseq: number;
  mdone: number;
  mkind: number;
  mdir: number;
  /** Events waiting for the next send. */
  out: Event[];
  /** What this guest was last told of each ship's hull and shield, and how many more snapshots repeat it. */
  hp: Map<number, [number, number, number]>;
  /** What this guest was last told of each lawful ship's mask of the pilots she lets through, and how many more snapshots repeat it. */
  spare: Map<number, [number, number]>;
  /** What this guest was last told of each pilot's warship's turrets, and how many more snapshots repeat it. */
  yaws: Map<number, [string, number]>;
  /** What this guest was last told of their own state, their contracts and the port they are in. */
  own: string;
  mine: string;
  port: string;
  snap: number;
  /** Their pilot as last sent for their machine to keep (without where they are), and when (host ms). */
  kept: string;
  keptAt: number;
  /** The interior this guest's mirror has (the boarded ship's they are aboard), and their newest controls on foot. */
  raid: Boarding | null;
  foot: FootControls;
  fseq: number;
  fat: number;
  ffresh: boolean;
  fheld: boolean;
  /** What is left of each of the guest's rates (RATES), and when it was last topped up (ms). */
  allow: Record<Rate, number>;
  allowAt: number;
  /** Since when their messages have been dropped without a second's break, and the last dropped (ms). */
  floodFrom: number;
  dropAt: number;
  /** Waiting for their hello (cleared when it comes). */
  helloTimer: ReturnType<typeof setTimeout> | undefined;
}

/** A pilot nowhere near a port, as a docking signature. */
const NO_DOCK = '-1|0|-1';
const dockSig = (p: Pilot): string => `${p.docked ? p.docked.index : -1}|${p.dockSeq.phase}|${p.dockSeq.st ? p.dockSeq.st.index : -1}`;
const flightState = (p: Pilot): number => p.ship.alive ? p.warp.phase : -Math.max(0, Math.ceil(p.deadTimer));

function lostContact(w: World, p: Pilot): void {
  const prev = w.disconnected.findIndex((r) => r.pilot.name === p.name);
  if (prev >= 0) w.disconnected.splice(prev, 1);
  w.disconnected.push({ pilot: { name: p.name, color: p.color, ship: p.ship }, time: w.time });
  if (w.disconnected.length >= MAX_PILOTS) w.disconnected.shift();
}

export class HostSession implements WorldTap {
  launched = false;
  /** The lobby changed (someone joined or left). */
  onLobby: (() => void) | null = null;
  private guests: Guest[] = [];
  private knownShips = new Map<number, Ship>();
  private knownPickups = new Set<number>();
  /** Rocks the guests know of, and the drift they were last told. */
  private knownRocks = new Map<number, [number, number]>();
  private sector = -1;
  private fired: { line: number; w: BoltWire }[] = [];
  private lastSnap = -1e9;
  private tick = 0;
  private pilotsSig = '';
  private worldSig = '';
  private jumpPhase = 0;
  /** What the guests were last told of each pilot's docking, and of each ship's label and systems. */
  private docks = new Map<number, string>();
  private flight = new WeakMap<Pilot, number>();
  private states = new Map<number, string>();
  /** The shots fired aboard each interior since the last snapshot. */
  private raidShots = new Map<Boarding, number[][]>();
  /** What the guests were last told of the story (its record and its channel, as JSON). */
  private storyRec = '';
  private storyChan = '';
  private closed = false;

  constructor(readonly world: World, private host: Host, private opts: HostOptions) {
    world.tap = this;
    this.learn();
    host.onJoin = (link) => this.joined(link);
    // A full session does not answer offers at all (transport.ts).
    host.full = () => this.world.pilots.length >= MAX_PILOTS;
  }

  get code(): string { return this.host.code; }
  /** The signaling service's secret for the code ('' if none), kept so a reloaded host can take the code back. */
  get token(): string { return this.host.token ?? ''; }

  /** The pilots in the session, the host first. */
  names(): string[] {
    return this.world.pilots.map((p) => p.name);
  }

  /** How many guests are connected. */
  get guestCount(): number {
    return this.guests.filter((g) => g.pilot).length;
  }

  /** Into the game: guests in the lobby follow. */
  launch(): void {
    if (this.launched) return;
    this.launched = true;
    // Friends still drop in, but nobody is waiting on the lobby screen now: look for them less often
    // (the signaling service is called once per look, for as long as the session runs).
    this.host.pace?.(3000);
    for (const g of this.guests) if (g.pilot) { g.out.push(['go']); this.sendLobby(g); }
    this.flush();
  }

  /** The session is over: guests go back to their titles. */
  close(reason = 'THE HOST CLOSED THE SESSION'): void {
    if (this.closed) return;
    this.closed = true;
    for (const g of this.guests) if (g.link.open) g.link.send(['e', this.opts.now(), ['end', reason]]);
    if (this.world.tap === this) this.world.tap = null;
    const host = this.host;
    host.onJoin = null;
    // Let the last message out before the lines drop.
    setTimeout(() => host.close(), 250);
  }

  // ---- WorldTap: what the world says as it happens

  told(pilot: Pilot, text: string, color: number): void {
    const g = this.guestOf(pilot);
    if (g) g.out.push(['m', text, color]);
  }

  heard(pilot: Pilot, name: SfxName): void {
    if (PREDICTED_SFX.has(name)) return;
    const g = this.guestOf(pilot);
    if (g) g.out.push(['a', name]);
  }

  killed(s: Ship): void {
    for (const g of this.guests) if (g.pilot) g.out.push(['x', s.inst.id]);
  }

  effect(kind: string, args: number[]): void {
    this.all(['fx', kind, ...args]);
  }

  chatted(name: string, color: number, text: string): void {
    // Send as soon as the host accepts it: a gate jump clears each guest's pending sector events.
    const packet = ['e', Math.round(this.opts.now()), ['c', name, color, text]];
    for (const g of this.guests) if (g.pilot && g.link.open) g.link.send(packet);
  }

  private guestOf(pilot: Pilot): Guest | null {
    for (const g of this.guests) if (g.pilot === pilot) return g;
    return null;
  }

  // ---- guests arriving, talking and leaving

  private joined(link: Link): void {
    const g: Guest = {
      link, pilot: null, ctl: { ...NEUTRAL }, seq: -1, at: -1e9, fresh: false, ack: -1, held: 0, missile: false, special: false,
      mseq: 0, mdone: 0, mkind: 0, mdir: 1, out: [], hp: new Map(), spare: new Map(), yaws: new Map(), own: '', mine: '', port: '', snap: 0, kept: '', keptAt: -1e9,
      raid: null, foot: { ...FOOT_REST }, fseq: -1, fat: -1e9, ffresh: false, fheld: false,
      allow: { ctl: RATES.ctl[1], req: RATES.req[1], chat: RATES.chat[1], ping: RATES.ping[1] }, allowAt: this.opts.now(), floodFrom: 0, dropAt: -1e9,
      helloTimer: undefined,
    };
    this.guests.push(g);
    link.onMessage = (m) => this.receive(g, m);
    link.onClose = () => { clearTimeout(g.helloTimer); this.left(g); };
    // A connection that never says hello does not hold its place.
    g.helloTimer = setTimeout(() => { if (!g.pilot && link.open) link.close(); }, this.opts.helloMs ?? HELLO_MS);
    (g.helloTimer as { unref?: () => void }).unref?.();
  }

  /**
   * Whether a guest's message of this kind is within their rates (each refills as the seconds go,
   * up to its burst). One that is not is dropped; a guest who goes on sending too much for FLOOD_MS
   * without a second's break is disconnected.
   */
  private allowed(g: Guest, kind: Rate): boolean {
    const now = this.opts.now(), dt = Math.max(0, now - g.allowAt) / 1000;
    g.allowAt = now;
    for (const k of Object.keys(RATES) as Rate[]) g.allow[k] = Math.min(RATES[k][1], g.allow[k] + RATES[k][0] * dt);
    if (g.allow[kind] >= 1) { g.allow[kind]--; return true; }
    if (now - g.dropAt > 1000) g.floodFrom = now;
    g.dropAt = now;
    if (now - g.floodFrom >= FLOOD_MS && g.link.open) {
      g.link.send(['no', 'DISCONNECTED: TOO MANY MESSAGES']);
      const link = g.link;
      setTimeout(() => link.close(), 300);
      g.floodFrom = Infinity;
    }
    return false;
  }

  private receive(g: Guest, m: unknown): void {
    if (this.closed) return;
    const kind: Rate = !Array.isArray(m) ? 'ping' : m[0] === 'c' || m[0] === 'f' ? 'ctl' : m[0] === 'r' && m[1] === 'chat' ? 'chat' : 'req';
    if (!this.allowed(g, kind)) return;
    if (!Array.isArray(m)) {
      const p = m as Ping | null;
      if (p && p.t === 'ping' && typeof p.c === 'number') {
        const now = this.opts.now();
        g.link.send({ ...answerPing(p, now), e: this.opts.epoch() ?? now - this.world.driveBeat * BEAT_MS }, false);
      }
      return;
    }
    if (m[0] === 'c') {
      const seq = m[1] as number;
      if (!g.pilot || typeof seq !== 'number' || seq <= g.seq) return;
      g.seq = seq;
      g.at = this.opts.now();
      g.fresh = true;
      unpackControls(m as ControlMsg, g.ctl);
      if (g.ctl.missile) g.missile = true;
      if (g.ctl.special) g.special = true;
      const mseq = m[7] as number;
      if (typeof mseq === 'number' && mseq > g.mseq) { g.mseq = mseq; g.mkind = (m[8] as number) | 0; g.mdir = (m[9] as number) < 0 ? -1 : 1; }
    } else if (m[0] === 'f') {
      // On foot aboard a boarded ship: [seq, walk x and y x100, flags (1 run, 2 fire, 4 aiming, 8 at a lock, 16 USE held), aim x and y x10].
      const seq = m[1] as number, n = (v: unknown, lim: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
      if (!g.pilot || typeof seq !== 'number' || seq <= g.fseq) return;
      const fl = n(m[4], 31);
      g.fseq = seq;
      g.fat = this.opts.now();
      g.ffresh = true;
      g.foot = { ix: n(m[2], 100) / 100, iy: n(m[3], 100) / 100, sprint: (fl & 1) !== 0, fire: (fl & 2) !== 0, aim: (fl & 4) !== 0, aimX: n(m[5], 1e6) / 10, aimY: n(m[6], 1e6) / 10, busy: (fl & 8) !== 0, hold: (fl & 16) !== 0 };
    } else if (m[0] === 'h') this.hello(g, m);
    else if (m[0] === 'r' && g.pilot) this.request(g, g.pilot, m);
  }

  private hello(g: Guest, m: unknown[]): void {
    if (g.pilot) return;
    const refuse = (why: string): void => {
      g.link.send(['no', why]);
      setTimeout(() => g.link.close(), 300);
    };
    if (m[1] !== PROTOCOL) { refuse('THE HOST RUNS A DIFFERENT VERSION OF THE GAME'); return; }
    if (this.world.pilots.length >= MAX_PILOTS) { refuse(`THE SESSION IS FULL (${MAX_PILOTS} PILOTS)`); return; }
    clearTimeout(g.helloTimer);
    const w = this.world, keys = w.pilotKeys, offered = isKey(m[5]) ? m[5] : '';
    // A name is this guest's to take if nobody flies under it now, and either no key has been given
    // for it (a new name, or a pilot from a save before keys) or theirs is that key: an absent
    // friend's pilot is not anyone's who types the name. Otherwise they are told apart (NAME 2).
    const base = pilotName(m[2]);
    const free = (n: string): boolean => !w.pilots.some((p) => p.name === n) && (!keys.has(n) || keys.get(n) === offered);
    let name = base;
    for (let k = 2; !free(name); k++) name = `${base.replace(/ \d+$/, '')} ${k}`;
    const hull = this.opts.hulls[(m[3] as number) | 0] ?? this.opts.hulls[1] ?? this.opts.hulls[0];
    // The first guest: what they are about to be told is what guests know.
    if (!this.guests.some((o) => o.pilot)) this.learn();
    // The pilot their machine kept (from a session before, this one's or another host's) comes in as
    // it was, if this session has not seen them or has an older copy (World.welcome).
    const kept = cleanStored(m[4]);
    const before = new Set(w.pilots), minted = !keys.has(name);
    try {
      if (kept) w.welcome(name, kept.pilot, kept.at);
      // Someone who has flown in this session before (or in the save it was loaded from) gets their pilot back.
      const back = w.rejoin(name);
      g.pilot = back ?? w.addPilot({ name, race: hull.race, cls: hull.cls });
      // (New to the session, in any hull of any race: a bigger hull, a thinner purse, as a new game gives.)
      if (!back && !kept) g.pilot.credits = starterCredits(hull.cls);
      // Their key in this session (sent with their pilot to keep: diffOwn), to have them back by.
      if (minted) keys.set(name, makeKey());
    } catch (e) {
      // (A join that throws partway leaves no ghost: whoever it added goes, and the guest is refused.)
      for (const p of [...w.pilots]) if (!before.has(p)) w.removePilot(p);
      w.benched.delete(name);
      if (minted) keys.delete(name);
      console.warn('a join failed', e);
      refuse('YOUR PILOT COULD NOT BE LOADED');
      return;
    }
    this.sendLobby(g);
    this.sendSector(g);
    // Only a new connection needs the backlog. A sector change keeps the same chat.
    for (const line of this.world.chatLog) g.out.push(['c', line.name, line.color, line.text, line.time]);
    this.flushOne(g);
    this.world.addChat('', g.pilot.color, `${name} JOINED`);
    for (const o of this.guests) if (o !== g && o.pilot) this.sendLobby(o);
    this.onLobby?.();
  }

  private left(g: Guest): void {
    const i = this.guests.indexOf(g);
    if (i >= 0) this.guests.splice(i, 1);
    if (!g.pilot || this.closed) return;
    const w = this.world;
    // Kept as they are, should they come back (and for the session's save).
    w.benched.set(g.pilot.name, w.benchState(g.pilot));
    lostContact(w, g.pilot);
    w.addChat('', g.pilot.color, `${g.pilot.name} LEFT`);
    // Their ship jumps out (unless it is stowed aboard a friend's).
    if (g.pilot.ship.alive && !g.pilot.crewOf) w.departFx(g.pilot.ship);
    w.removePilot(g.pilot);
    for (const o of this.guests) if (o.pilot) this.sendLobby(o);
    this.onLobby?.();
  }

  /** Something a guest asks the host to do for their pilot. */
  private request(g: Guest, pilot: Pilot, m: unknown[]): void {
    const w = this.world, num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    if (w.debugPaused && m[1] !== 'chat') {
      if (m[1] === 'port') {
        g.out.push(['pr', num(m[2]), 'GAME PAUSED', 0]);
        this.flushOne(g);
      }
      return;
    }
    if (m[1] === 'warp') {
      const kind = m[6] === 'station' || m[6] === 'gate' || m[6] === 'planet' ? m[6] : 'objective';
      w.startWarp(pilot, { label: String(m[2] ?? '').slice(0, 40), x: num(m[3]), y: num(m[4]), stop: Math.max(100, num(m[5])), kind });
    } else if (m[1] === 'sel') {
      const id = num(m[2]);
      w.pick(pilot, id ? this.knownShips.get(id) ?? w.wrecks.find((s) => s.inst.id === id) ?? null : null);
    } else if (m[1] === 'dock') {
      // Enter at a station: the host docks the pilot, if they are where they say (the mirror runs a little ahead).
      // (Measured from her keel, as her mirror's prompt is: a big hull's middle is well back from her bow.)
      const st = w.stations[num(m[2])], s = pilot.ship;
      if (st && st.lawful && pilot.standing[st.def.race] > -50 && s.alive && !pilot.berthed && w.jump.phase === 0 && pilot.warp.phase === 0
        && w.keelDist(s, st.x, st.y) < st.dockRange + 120 && s.speed < 140) w.beginDock(pilot, st);
      this.diffDocks();
    } else if (m[1] === 'port') {
      const id = num(m[2]), verb = m[3] as PortVerb;
      if (!PORT_VERBS.includes(verb)) return;
      const r = w.portDo(pilot, verb, m.slice(4).map(num));
      // What it changed goes back ahead of the answer: a hull bought or a job's ships and pods, then the pilot's own state.
      this.diffShips();
      this.diffPickups();
      this.diffDocks();
      this.diffOwn(g, true);
      g.out.push(['pr', id, r.text, r.ok ? 1 : 0]);
      this.flushOne(g);
    } else if (m[1] === 'crew') {
      // Enter alongside a friend's warship: the host seats the pilot, if they are where they say (with room for the line's delay).
      const cap = this.knownShips.get(num(m[2])), s = pilot.ship;
      if (cap && w.crewable(pilot, cap) && w.hullGap(cap, s) < s.half + 220 && Math.hypot(s.vx - cap.vx, s.vy - cap.vy) < 150) w.joinCrew(pilot, cap);
      this.diffShips();
      this.flushOne(g);
    } else if (m[1] === 'wing') {
      // L: the pilot's carrier or dreadnought puts her fighter wing out, if the host agrees she can.
      w.launchWing(pilot);
      this.diffShips();
      this.flushOne(g);
    } else if (m[1] === 'launch') {
      w.leaveCrew(pilot);
      this.diffShips();
      this.flushOne(g);
    } else if (m[1] === 'hive') {
      // Enter over a hive's mouth: the host lands them there if its own reckoning offers it (no bug close, near enough, slow).
      w.beginHive(pilot);
      this.flushOne(g);
    } else if (m[1] === 'board') {
      // Enter alongside a ship to board: the host starts the approach, if the pilot is where they say (with room for the line's delay).
      const t = w.shipByRef(num(m[2])), s = pilot.ship;
      if (t && s.alive && w.boardable(pilot, t) && w.hullGap(t, s) < s.half + 240 && Math.hypot(s.vx - t.vx, s.vy - t.vy) < 170) w.beginBoard(pilot, t);
      this.diffShips();
      this.flushOne(g);
    } else if (m[1] === 'command') {
      // A confirmed request from aboard or alongside. Account for line delay outside.
      const t = w.shipByRef(num(m[2])), s = pilot.ship;
      if (m[3] === 1 && t && (w.canTakeCommandAboard(pilot, t) ||
          (w.hullGap(t, s) < s.half + 240 && Math.hypot(s.vx - t.vx, s.vy - t.vy) < 170))) {
        w.takeCommand(pilot, t, true);
      }
      this.diffShips();
      this.diffOwn(g, true);
      this.flushOne(g);
    } else if (m[1] === 'bd') {
      // Aboard: E at something, or how a hack came out (the interior checks the boarder is really there).
      if (pilot.boarding && pilot.boarding === g.raid) pilot.boarding.act(pilot.id, String(m[2] ?? ''), num(m[3]), num(m[4]));
    } else if (m[1] === 'story') {
      // The host's campaign, played by the party (docs/coop-story.md): the next line (after the one the guest saw:
      // its serial), a vote, READY again, CONTINUE.
      const what = m[2], i = num(m[3]);
      if (what === 'adv') w.storyNext(pilot, true, i);
      else if (what === 'vote') w.storyPick(pilot, i);
      else if (what === 'hail') w.storyHail(pilot);
      else if (what === 'go') w.storyContinue(pilot);
      this.diffStory();
      this.flushOne(g);
    } else if (m[1] === 'stray') {
      // Their answer to a friendly ship's hail over a stray shot: 0 sorry, 1 DIE, VILE SCUM! (World.answerStray).
      w.answerStray(pilot, num(m[2]), num(m[3]));
      this.diffOwn(g, true);
      this.flushOne(g);
    } else if (m[1] === 'chat') w.chat(pilot, String(m[2] ?? ''));
  }

  private sendLobby(g: Guest): void {
    g.link.send(['l', this.names(), this.launched]);
  }

  /** Describe the sector to one guest from scratch. */
  private sendSector(g: Guest): void {
    const w = this.world, p = g.pilot;
    if (!p) return;
    g.hp.clear();
    g.spare.clear();
    g.yaws.clear();
    g.out.length = 0;
    g.raid = null;
    const msg: SectorMsg = ['S', w.sectorWire(), w.ships.filter((s) => s.alive || s.pilot).map((s) => w.shipWire(s)), w.pilotWire(), p.id];
    g.link.send(msg);
    for (let i = 0; i < w.rocks.length; i += ROCK_CHUNK) g.link.send(['R', ...w.rocks.slice(i, i + ROCK_CHUNK).map((r) => w.rockWire(r))]);
    for (const c of w.pickups) g.out.push(['p+', w.pickupWire(c)]);
    // Ships that have changed since they were made, pilots in port, and what is this pilot's own.
    for (const s of w.ships) if ((s.alive || s.pilot) && w.shipState(s) !== s.label) g.out.push(['s~', s.inst.id, w.shipState(s)]);
    for (const q of w.pilots) if (dockSig(q) !== NO_DOCK) g.out.push(['d', w.dockWire(q)]);
    for (const q of w.pilots) if (q !== p) g.out.push(['v', q.id, flightState(q)]);
    // Tethers and spores that are holding now.
    for (const e of w.specials.wire()) g.out.push(['fx', ...e]);
    // The host's story as it stands, and the call on the channel now (a guest joining mid-call hears the rest of it).
    const sw = w.storyWire();
    if (sw) g.out.push(['st', sw.rec], ['sc', sw.chan]);
    g.own = g.mine = g.port = '';
    this.diffOwn(g, true);
    this.flushOne(g);
  }

  /** Take the world as it stands for what the guests know (they have just been told all of it). */
  private learn(): void {
    const w = this.world;
    this.sector = w.sectorIndex;
    this.knownShips.clear();
    this.states.clear();
    for (const s of w.ships) if (s.alive || s.pilot) { this.knownShips.set(s.inst.id, s); this.states.set(s.inst.id, w.shipState(s)); }
    this.docks.clear();
    for (const q of w.pilots) this.docks.set(q.id, dockSig(q));
    this.knownPickups.clear();
    for (const c of w.pickups) this.knownPickups.add(c.inst.id);
    this.knownRocks.clear();
    for (const r of w.rocks) this.knownRocks.set(r.inst.id, [r.vx, r.vy]);
    this.pilotsSig = JSON.stringify(w.pilotWire());
    this.worldSig = JSON.stringify({ ...w.sectorWire(), t: 0, yaws: 0, wrecks: 0 });
  }

  // ---- every frame

  /** Before the world's frame: each guest's newest controls go to their pilot (held a moment if none came, then let go). */
  before(): void {
    if (this.closed) return;
    const now = this.opts.now(), w = this.world;
    for (const g of this.guests) {
      const p = g.pilot;
      if (!p) continue;
      if (g.fresh) {
        g.fresh = false;
        g.ack = g.seq;
        g.held = 0;
        if (g.mseq !== g.mdone) { g.mdone = g.mseq; w.startManeuver(p, MANEUVERS[g.mkind] ?? 'roll', g.mdir); }
      }
      const c = now - g.at > HOLD_MS ? NEUTRAL : g.ctl;
      const missile = g.missile && c !== NEUTRAL, special = (g.special || c.special === true) && c !== NEUTRAL;
      g.missile = g.special = false;
      w.control(p, missile === c.missile && special === (c.special === true) ? c : { ...c, missile, special });
      // Aboard a boarded ship: their avatar walks on the newest controls on foot (and stands still if none come).
      const b = p.boarding;
      if (b && b === g.raid) {
        if (now - g.fat > HOLD_MS) { if (!g.fheld) { g.fheld = true; b.control(p.id, FOOT_REST, g.fseq); } }
        else if (g.ffresh) { g.ffresh = false; g.fheld = false; b.control(p.id, g.foot, g.fseq); }
      }
    }
  }

  /** After the world's frame (`dt` seconds of it): note the shots fired, and when a snapshot is due, tell every guest. */
  after(dt: number): void {
    if (this.closed) return;
    const w = this.world;
    for (const g of this.guests) g.held += dt;
    const bolts: BoltWire[] = [];
    w.takeBolts(bolts);
    if (!this.guests.some((g) => g.pilot)) return;
    for (const b of bolts) this.fired.push({ line: w.beatLine, w: b });
    const now = this.opts.now();
    if (now - this.lastSnap < 1000 / SNAP_HZ - 2) return;
    this.lastSnap = now;
    this.tick++;
    if (w.sectorIndex !== this.sector) {
      // The party jumped: everything is new.
      this.learn();
      for (const g of this.guests) this.sendSector(g);
    }
    this.diff();
    this.flush();
    this.raidShots.clear();
    for (const g of this.guests) if (g.raid && !this.raidShots.has(g.raid)) this.raidShots.set(g.raid, g.raid.takeShots());
    for (const g of this.guests) if (g.pilot && g.link.open) g.link.send(this.snapshot(g, g.pilot, now), false);
    this.fired.length = 0;
  }

  /** What came and went since the last look, as events for everyone. */
  private all(e: Event): void {
    for (const g of this.guests) if (g.pilot) g.out.push(e);
  }

  /** Ships that came or went, a ship whose label or systems changed, and who flies what. */
  private diffShips(): void {
    const w = this.world;
    const seen = new Set<number>();
    for (const s of w.ships) {
      if (!s.alive && !s.pilot) continue;
      const id = s.inst.id;
      seen.add(id);
      const state = w.shipState(s);
      if (!this.knownShips.has(id)) {
        this.knownShips.set(id, s);
        this.all(['+', w.shipWire(s)]);
        // (Her label goes with her; systems already down do not.)
        this.states.set(id, s.label);
      }
      if (this.states.get(id) !== state) { this.states.set(id, state); this.all(['s~', id, state]); }
    }
    for (const id of this.knownShips.keys()) if (!seen.has(id)) {
      this.knownShips.delete(id);
      this.states.delete(id);
      this.all(['-', id]);
      for (const g of this.guests) { g.hp.delete(id); g.yaws.delete(id); g.spare.delete(id); }
    }
    const ps = JSON.stringify(w.pilotWire());
    if (ps !== this.pilotsSig) { this.pilotsSig = ps; this.all(['P', w.pilotWire()]); }
  }

  private diffPickups(): void {
    const w = this.world;
    const got = new Set<number>();
    for (const c of w.pickups) {
      got.add(c.inst.id);
      if (!this.knownPickups.has(c.inst.id)) { this.knownPickups.add(c.inst.id); this.all(['p+', w.pickupWire(c)]); }
    }
    for (const id of this.knownPickups) if (!got.has(id)) { this.knownPickups.delete(id); this.all(['p-', id]); }
  }

  /** Pilots docking, landing, in port and lifting off: every mirror is told each phase as it begins. */
  private diffDocks(): void {
    const w = this.world;
    for (const q of w.pilots) {
      const sig = dockSig(q);
      if (sig === (this.docks.get(q.id) ?? NO_DOCK)) continue;
      this.docks.set(q.id, sig);
      this.all(['d', w.dockWire(q)]);
      // In port (or out of it): the pilot's guest has its shelves, board and purse with the news.
      const g = this.guestOf(q);
      if (g) this.diffOwn(g, true);
    }
  }

  /**
   * What is one guest's own, when it has changed: their contracts and side jobs (every time: a scan
   * or a count moves as they fly) and, with `slow` (four times a second, and with the answer to a
   * port action), their purse, hold and guns and the port they are in.
   */
  private diffOwn(g: Guest, slow: boolean): void {
    const w = this.world, p = g.pilot;
    if (!p) return;
    if (slow) {
      const own = JSON.stringify(w.ownWire(p));
      if (own !== g.own) { g.own = own; g.out.push(['me', JSON.parse(own)]); }
      const pw = w.portWire(p), port = pw ? JSON.stringify(pw) : '';
      if (port !== g.port) { g.port = port; if (pw) g.out.push(['pt', JSON.parse(port)]); }
    }
    const mine = JSON.stringify(w.missionsWire(p));
    if (mine !== g.mine) { g.mine = mine; g.out.push(['mi', JSON.parse(mine)]); }
    // Their pilot as a save keeps it, for their own machine to hold should this session be lost (a
    // deploy, the host's browser): when it changes, every few seconds at most. Flying about alone is
    // not a change worth sending; where they are rides along with the next one.
    const now = this.opts.now();
    if (slow && now - g.keptAt >= KEEP_MS) {
      const d = w.pilotState(p), sig = JSON.stringify({ ...d, x: 0, y: 0, heading: 0 });
      if (sig !== g.kept) { g.kept = sig; g.keptAt = now; g.out.push(['pv', Date.now(), d, w.pilotKeys.get(p.name) ?? '']); }
    }
  }

  /**
   * Boarded ships' interiors: what happened aboard each since the last look goes to the guests who
   * were already aboard her; then a guest who has come aboard is told the interior as it stands, and
   * one who is off her that they are.
   */
  private diffRaids(): void {
    const seen = new Set<Boarding>();
    for (const g of this.guests) {
      const b = g.raid;
      if (!b || seen.has(b)) continue;
      seen.add(b);
      const evs = b.takeEvents();
      for (const o of this.guests) {
        if (o.raid !== b || !o.pilot) continue;
        for (const { to, e } of evs) if (to < 0 || to === o.pilot.id) o.out.push(['b', ...e] as Event);
      }
    }
    for (const g of this.guests) {
      const p = g.pilot;
      if (!p || p.boarding === g.raid) continue;
      if (g.raid) g.out.push(['b-']);
      const b = (g.raid = p.boarding);
      g.fseq = -1;
      g.ffresh = false;
      g.fat = -1e9;
      if (!b) continue;
      // (What happened aboard before now is in the state they are told.)
      if (!seen.has(b)) { seen.add(b); b.takeEvents(); b.takeShots(); }
      g.out.push(['b+', b.stateWire()]);
    }
  }

  /** The host's story, when it has changed: its record, then its channel (every guest hears the same call at once). */
  private diffStory(): void {
    const sw = this.world.storyWire();
    if (!sw) return;
    const rec = JSON.stringify(sw.rec), chan = JSON.stringify(sw.chan);
    if (rec !== this.storyRec) { this.storyRec = rec; this.all(['st', sw.rec]); }
    if (chan !== this.storyChan) { this.storyChan = chan; this.all(['sc', sw.chan]); }
  }

  private diff(): void {
    const w = this.world, t = this.tick;
    const all = (e: Event): void => this.all(e);
    this.diffShips();
    this.diffStory();
    this.diffPickups();
    this.diffDocks();
    this.diffRaids();
    // Position and damage already ride with the ship. Other pilots only need the drive phase
    // or remaining whole seconds of recovery when it changes.
    for (const p of w.pilots) {
      const state = flightState(p);
      if (state === (this.flight.get(p) ?? 0)) continue;
      this.flight.set(p, state);
      for (const g of this.guests) if (g.pilot && g.pilot !== p) g.out.push(['v', p.id, state]);
    }
    // Rocks, five times a second: broken ones and their pieces; twice a second, the ones something shoved.
    if (t % 4 === 0) {
      const shoved = t % 12 === 0;
      const rocks = new Set<number>();
      for (const r of w.rocks) {
        if (!r.alive) continue;
        const id = r.inst.id;
        rocks.add(id);
        const k = this.knownRocks.get(id);
        if (!k) { this.knownRocks.set(id, [r.vx, r.vy]); all(['r+', w.rockWire(r)]); }
        else if (shoved && (Math.abs(k[0] - r.vx) > 0.4 || Math.abs(k[1] - r.vy) > 0.4)) {
          k[0] = r.vx; k[1] = r.vy;
          all(['r~', id, Math.round(r.x), Math.round(r.y), Math.round(r.vx * 10), Math.round(r.vy * 10)]);
        }
      }
      for (const id of this.knownRocks.keys()) if (!rocks.has(id)) { this.knownRocks.delete(id); all(['r-', id]); }
    }
    // The world's news and each pilot's own state, four times a second, when they have changed.
    if (t % 5 === 0 || w.jump.phase !== this.jumpPhase) {
      this.jumpPhase = w.jump.phase;
      const sw = w.sectorWire();
      const sig = JSON.stringify({ ...sw, t: 0, yaws: 0, wrecks: 0 });
      if (sig !== this.worldSig) { this.worldSig = sig; all(['W', { ...sw, yaws: [], wrecks: [] }]); }
    }
    for (const g of this.guests) this.diffOwn(g, t % 5 === 0);
  }

  private flush(): void {
    for (const g of this.guests) this.flushOne(g);
  }

  private flushOne(g: Guest): void {
    if (!g.out.length || !g.link.open) return;
    // Taken off the guest before it goes: a send that fails is not tried again on every tick.
    const out = g.out, at = Math.round(this.opts.now());
    g.out = [];
    // (A long batch, such as a sector's worth of news on joining, goes in parts: one too long for the link would be lost.)
    if (JSON.stringify(out).length <= BATCH_SPLIT) { g.link.send(['e', at, ...out]); return; }
    let part: Event[] = [], size = 0;
    for (const e of out) {
      const n = JSON.stringify(e).length + 1;
      if (part.length && size + n > BATCH_SPLIT) { g.link.send(['e', at, ...part]); part = []; size = 0; }
      part.push(e);
      size += n;
    }
    if (part.length) g.link.send(['e', at, ...part]);
  }

  private snapshot(g: Guest, pilot: Pilot, now: number): SnapshotMsg {
    const w = this.world, me = pilot.ship, t = this.tick;
    const crewWarp = pilot.crewOf?.pilot?.warp;
    const auto = !me.alive || pilot.berthed || w.jumping(pilot) || (pilot.warp.phase > 0 && pilot.warp.phase < 4);
    const own: OwnRec = [
      g.ack, Math.round(g.held * 1000), Math.round(me.x * 100), Math.round(me.y * 100), Math.round(me.vx * 10), Math.round(me.vy * 10),
      Math.round(me.heading * 10000), Math.round(me.angVel * 1000), Math.round(me.boost * 1000),
      (me.alive ? OF_ALIVE : 0) | (me.boosting ? OF_BOOST : 0) | (auto ? OF_AUTO : 0) | (pilot.maneuver ? OF_MANEUVER : 0),
      Math.max(0, Math.round(me.hull)), Math.round(me.shield),
      pilot.warp.phase, Math.round(pilot.warp.t * 100), Math.round(pilot.warp.dur * 100),
      Math.ceil(me.spCd * 10), Math.ceil(me.spT * 10), me.spCharge < 0 ? -1 : Math.round(me.spCharge * 100),
      Math.ceil(me.wingCd * 10),
    ];
    if (crewWarp) own.push(crewWarp.phase, Math.round(crewWarp.t * 100), Math.round(crewWarp.dur * 100));
    const ships: ShipRec[] = [];
    const yaws: number[][] = [];
    // Aboard a boarded ship the guest is not looking at space: it is told of it a quarter as often, and of the deck instead.
    const raid = g.raid && pilot.boarding === g.raid ? g.raid : null;
    const thin = raid !== null && t % 4 !== 0;
    for (const s of w.ships) {
      // (A ship stowed aboard a friend's warship is wherever she is.)
      if (s.stowed) continue;
      // How a pilot's warship's turrets are turned, when it changes (said three times) and once a second: the
      // guest's own only while friends work some of them (the rest it turns itself).
      // (A ship with auto turrets sends their bearings after her mounts', herself included: the host fires them, a guest's own turrets only turn.)
      if (s.pilot && s.alive && (s.mounts.length || s.autos.length) && (s !== me || s.crew.length || s.autos.length)) {
        const rec = [s.inst.id, ...s.mounts.map((m) => Math.round(wrapAngle(m.yaw) * 100)), ...s.autos.map((m) => Math.round(wrapAngle(m.yaw) * 100))], sig = rec.join();
        let e = g.yaws.get(s.inst.id);
        if (!e) { e = ['', 0]; g.yaws.set(s.inst.id, e); }
        if (e[0] !== sig) { e[0] = sig; e[1] = 3; }
        if (e[1] > 0 || (s.inst.id + t) % 20 === 0) { yaws.push(rec); if (e[1] > 0) e[1]--; }
      }
      if (s === me || thin || (!s.alive && !s.pilot)) continue;
      const id = s.inst.id;
      const near = s.pilot !== null || (Math.abs(s.x - me.x) < NEAR + s.half && Math.abs(s.y - me.y) < NEAR + s.half);
      if (!near && (id + t) % FAR_EVERY !== 0) continue;
      let f = (s.alive ? SF_ALIVE : 0) | (s.boosting ? SF_BOOST : 0) | (s.captured ? SF_CAPTURED : 0)
        | (s.provoked > 0 && (s.provokedBy === null || s.provokedBy === pilot || s.foes.includes(pilot)) ? SF_ANGRY : 0) | (s.target === me ? SF_HUNTING : 0)
        | (Math.min(7, Math.round(s.throttle * 4)) << SF_THROTTLE) | (s.spT > 0 ? SF_SPECIAL : 0) | (s.spCharge >= 0 ? SF_CHARGE : 0) | (s.finish << SF_FINISH) | (s.overloadT >= 0 ? SF_OVERLOAD : 0);
      const rec: ShipRec = [id, Math.round(s.x * 4), Math.round(s.y * 4), Math.round(wrapAngle(s.heading) * 100), 0];
      // Hull and shield when they change (said three times, since a snapshot may be lost), and now and then regardless.
      const hull = Math.max(0, Math.round(s.hull)), shield = Math.round(s.shield);
      let e = g.hp.get(id);
      if (!e) { e = [hull, shield, 2]; g.hp.set(id, e); }
      if (e[0] !== hull || e[1] !== shield) { e[0] = hull; e[1] = shield; e[2] = 3; }
      if (e[2] > 0 || (id + t) % 20 === 0) { f |= SF_HP; rec.push(hull, shield); if (e[2] > 0) e[2]--; }
      if (s.mRoll || s.mPitch) { f |= SF_ATT; rec.push(Math.round(s.mRoll * 100), Math.round(s.mPitch * 100)); }
      // A visiting ship down on a pad or in a berth (a pilot's own height comes with her docking).
      if (!s.pilot && s.z !== 0) { f |= SF_DOCK_Z; rec.push(Math.round(s.z * 4)); }
      const man = s.pilot?.maneuver;
      if (man && s.alive) {
        f |= SF_MANEUVER;
        rec.push((MANEUVERS.indexOf(man.kind) + 1) * (man.dir < 0 ? -1 : 1),
          Math.round(man.t * 1000), Math.round(man.dur * 1000), Math.round(man.accent * 1000));
      }
      // A bug's state (only when it has something to show: most of a swarm sends nothing extra).
      const word = s.fauna ? bugWord(s.fauna) : 0;
      if (word) { f |= SF_FAUNA; rec.push(word); }
      // Which pilots a lawful ship lets a shot through, when it changes (said three times) and now and then: a guest
      // shows everyone's shots at her as they land here (World.spares).
      const sm = w.spareMaskOf(s);
      if (sm !== null) {
        let se = g.spare.get(id);
        if (!se) { se = [sm, 3]; g.spare.set(id, se); }
        if (se[0] !== sm) { se[0] = sm; se[1] = 3; }
        if (se[1] > 0 || (id + t) % 20 === 0) { f |= SF_SPARES; rec.push(sm); if (se[1] > 0) se[1]--; }
      }
      rec[4] = f;
      ships.push(rec);
    }
    // Shots near this guest, by the line of the beat they were fired on.
    const fired: FiredRec[] = [];
    const epoch = this.opts.epoch();
    for (const b of this.fired) {
      if (raid) break;
      if (Math.abs(b.w[2] - me.x) > SHOT_RANGE || Math.abs(b.w[3] - me.y) > SHOT_RANGE) continue;
      const at = Math.round(epoch === null ? now : epoch + (b.line / 4) * BEAT_MS);
      let rec = fired[fired.length - 1];
      if (!rec || rec[0] !== at) { rec = [at]; fired.push(rec); }
      rec.push(b.w);
    }
    return ['s', ++g.snap, Math.round(now * 10) / 10, own, ships, fired, yaws, raid ? raid.snapWire(pilot.id, this.raidShots.get(raid) ?? [], t) : 0];
  }
}

// --------------------------------------------------------------------------------------------
// A guest
// --------------------------------------------------------------------------------------------

/** This machine's music, as a guest's session needs it (without one, the beat is worked out from the host's clock alone). */
export interface GuestBeat {
  /** The transport, in beats, at a time on this machine's clock (ms). */
  beatAt(ms: number): number;
  /** When a beat of it sounds, on this machine's clock (ms). */
  msOf(beat: number): number;
  /** The audio time for a sound on that beat: the song's hi-hat there, if it has one. */
  soundAt(beat: number): number | undefined;
}

export interface GuestOptions {
  name: string;
  /** Which of the host's starter hulls to fly. */
  hull: number;
  now(): number;
  beat?: GuestBeat;
  /** The host's beat 0, on this machine's clock (ms): called as the clocks settle, to bring the music's grid onto it. */
  onEpoch?: (ms: number) => void;
  /** The pilot this machine kept from a session before, offered to the host on joining. */
  kept?: StoredPilot | null;
  /** The key this host gave the pilot before (with 'pv'), offered so the host gives them their pilot back; '' if none. */
  key?: string;
  /** The host sent this pilot as a save keeps it (cleaned, and no later than now), and their key in the session: this machine keeps both (game/keep.ts). */
  onKeep?: (s: StoredPilot, key: string) => void;
}

interface Sample { t: number; x: number; y: number; h: number; man: Ship['remoteManeuver'] }
type Pending = MirrorInput;

export class GuestSession {
  state: 'hello' | 'lobby' | 'playing' | 'ended' = 'hello';
  /** Who is in the session (the host first). */
  names: string[] = [];
  /** Why the session ended or would not have us. */
  reason = '';
  readonly clock = new ClockSync();
  onLobby: (() => void) | null = null;
  /** The host launched (or we joined a session already under way). */
  onLaunch: (() => void) | null = null;
  onEnd: ((reason: string) => void) | null = null;
  /** The sector was described afresh (on joining, and when the party jumps): the picture cuts. */
  onSector: (() => void) | null = null;
  /** The host's beat 0 on the host's clock (ms), once known. */
  hostEpoch: number | null = null;
  /** How far the local ship was from the host's word at the last snapshot (world units), for the debug line and tests. */
  lastError = 0;

  private seq = 0;
  private pending: Pending[] = [];
  private samples = new WeakMap<Ship, Sample[]>();
  private lastSnap = 0;
  /** Events that wait for the moment they show (the rest of the world is shown a little in the past). */
  private later: { at: number; e: Event }[] = [];
  private bolts: { due: number; at: number | undefined; w: BoltWire }[] = [];
  private mseq = 0;
  private mkind = 0;
  private mdir = 1;
  private selected: Ship | null = null;
  private ready = false;
  /** Port actions the host has yet to answer, by their numbers. */
  private asked = new Map<number, (r: PortResult) => void>();
  private askSeq = 0;

  constructor(readonly world: World, private link: Link, private opts: GuestOptions) {
    link.onMessage = (m) => this.receive(m);
    link.onClose = () => this.end('THE CONNECTION TO THE HOST WAS LOST');
    world.ask = (name, ...args) => { if (this.link.open) this.link.send(['r', name, ...args]); };
    // What the menus do in port and in the journal: the host does it for this pilot, and answers.
    world.port = {
      do: (verb, args, then) => {
        if (!this.link.open) return;
        const id = ++this.askSeq;
        if (then) this.asked.set(id, then);
        // The HUD's waypoint moves at once (the host's books follow).
        if (verb === 'track') { const me = world.local; me.tracked = me.missions.find((q) => world.missionId(q) === args[0]) ?? null; }
        this.link.send(['r', 'port', id, verb, ...args]);
      },
    };
    // (Only the pilot and when it was: never the keys other hosts gave it.)
    const kept = opts.kept ? { at: opts.kept.at, pilot: opts.kept.pilot } : 0;
    link.send(['h', PROTOCOL, opts.name, opts.hull, kept, isKey(opts.key) ? opts.key : '']);
  }

  /** Leave the session. */
  leave(): void {
    if (this.state === 'ended') return;
    this.state = 'ended';
    this.world.ask = null;
    this.link.onClose = null;
    this.link.close();
  }

  private end(reason: string): void {
    if (this.state === 'ended') return;
    this.state = 'ended';
    this.reason = reason;
    this.world.ask = null;
    this.link.onClose = null;
    if (this.link.open) this.link.close();
    this.onEnd?.(reason);
  }

  /** Host time now, by this machine's clock. */
  hostNow(): number {
    return this.clock.hostNow(this.opts.now());
  }

  /** The shared beat at a time on this machine's clock, counted from the host's beat 0 (NaN until the clocks have met). */
  hostBeatAt(ms: number): number {
    return this.hostEpoch === null ? NaN : (ms + this.clock.offset - this.hostEpoch) / BEAT_MS;
  }

  /** This machine's transport: its music if it has one, else the host's beat by the clock. */
  private beatAt(ms: number): number {
    return this.opts.beat ? this.opts.beat.beatAt(ms) : this.hostBeatAt(ms);
  }
  private msOf(beat: number): number {
    if (this.opts.beat) return this.opts.beat.msOf(beat);
    return this.hostEpoch === null ? this.opts.now() : this.hostEpoch + beat * BEAT_MS - this.clock.offset;
  }

  // ---- what the host says

  private receive(m: unknown): void {
    if (this.state === 'ended') return;
    if (!Array.isArray(m)) {
      const p = m as (Pong & { e?: number | null }) | null;
      // (The clock and the beat are set from these: a time that is not a number would stop every event that waits on it.)
      if (p && p.t === 'pong' && finite(p.c) && finite(p.h)) {
        this.clock.pong(p, this.opts.now());
        if (finite(p.e)) this.hostEpoch = p.e;
        if (this.clock.synced && this.hostEpoch !== null) this.opts.onEpoch?.(this.hostEpoch - this.clock.offset);
      }
      return;
    }
    switch (m[0]) {
      case 's': {
        const [, seq, at, own, ships, fired, yaws] = m as SnapshotMsg;
        if (this.ready && finite(seq) && finite(at) && fewer(own, 64) && fewer(ships) && fewer(fired) && (!yaws || fewer(yaws))) this.snapshot(m as SnapshotMsg);
        break;
      }
      case 'e': {
        const at = m[1] as number;
        if (!finite(at) || m.length > MAX_ITEMS) break;
        for (let i = 2; i < m.length; i++) if (Array.isArray(m[i])) this.event(m[i] as Event, at);
        break;
      }
      case 'S': {
        const [, sector, ships, pilots, id] = m as SectorMsg;
        if (!sector || typeof sector !== 'object' || !fewer(ships) || !fewer(pilots, 64)) break;
        this.world.mirrorSector(sector, ships, pilots, id);
        this.pending.length = 0;
        this.later.length = 0;
        this.bolts.length = 0;
        this.selected = null;
        this.ready = true;
        this.onSector?.();
        break;
      }
      case 'R': if (m.length <= MAX_ITEMS) for (let i = 1; i < m.length; i++) this.world.mirrorRock(m[i] as number[]); break;
      case 'l': {
        if (!fewer(m[1], 16)) break;
        const names = m[1].map((n) => String(n).slice(0, LABEL_MAX));
        if (this.ready) for (const p of this.world.pilots)
          if (this.names.includes(p.name) && !names.includes(p.name)) lostContact(this.world, p);
        this.names = names;
        const launched = !!m[2];
        if (this.state === 'hello') this.state = 'lobby';
        this.onLobby?.();
        if (launched && this.state === 'lobby') { this.state = 'playing'; this.onLaunch?.(); }
        break;
      }
      case 'no': this.end(String(m[1] ?? 'THE HOST REFUSED').slice(0, LABEL_MAX)); break;
    }
  }

  private event(e: Event, at: number): void {
    const w = this.world;
    switch (e[0]) {
      // What appears, and what is this pilot's own, is taken at once.
      case '+': w.mirrorShip(e[1]); break;
      case 'p+': w.mirrorPickup(e[1]); break;
      case 'r+': w.mirrorRock(e[1]); break;
      case 'r~': w.mirrorMoveRock(e[1], e[2], e[3], e[4] / 10, e[5] / 10); break;
      case 'm': w.mirrorTell(e[1], e[2]); break;
      case 'c': {
        // As the host takes a line from its pilots (World.chat), and no longer than a label.
        const line = (v: unknown, chars: RegExp): string => String(v ?? '').toUpperCase().replace(chars, '').slice(0, LABEL_MAX);
        w.addChat(line(e[1], /[^A-Z0-9 -]/g), (e[2] as number) | 0, line(e[3], /[^A-Z0-9 .,:;!?'+()/-]/g), finite(e[4]) ? e[4] : undefined);
        break;
      }
      case 'v': {
        const p = w.pilots.find((q) => q.id === e[1]);
        if (p && p !== w.local) { p.warp.phase = Math.max(0, e[2]); p.deadTimer = Math.max(0, -e[2]); }
        break;
      }
      case 'a': sfx(e[1] as SfxName); break;
      case 'P': w.mirrorPilots(e[1], w.local.id); break;
      case 'me': w.mirrorMe(e[1]); break;
      case 'mi': w.mirrorMissions(e[1]); break;
      case 'pv': {
        // Cleaned, and its time held to now, before this machine keeps it: a host could otherwise plant
        // a pilot here that it carried into the guest's next session, and that no later copy replaced.
        const s = cleanStored({ at: e[1], pilot: e[2] });
        if (s) this.opts.onKeep?.(s, isKey(e[3]) ? e[3] : '');
        break;
      }
      case 'pt': w.mirrorPort(e[1]); break;
      case 'pr': {
        const then = this.asked.get(e[1]);
        this.asked.delete(e[1]);
        then?.({ text: e[2], ok: e[3] === 1 });
        break;
      }
      case 'd': w.mirrorDock(e[1]); break;
      // Aboard a boarded ship: the interior as it stands, what happens in it, and off her again.
      case 'b+': w.mirrorBoard(e[1] as BoardWire); break;
      case 'b-': w.mirrorBoard(null); break;
      case 'b': w.local.boarding?.mirrorEvent(e.slice(1) as BoardEvent); break;
      case 's~': w.mirrorShipState(e[1], e[2]); break;
      case 'W': w.mirrorWorld(e[1]); break;
      // The host's story (docs/coop-story.md): shown as it is, at once.
      case 'st': w.story.fromRecord(e[1]); break;
      case 'sc': w.story.fromChannel(e[1]); w.mirrorStoryTags(); break;
      case 'go': if (this.state !== 'playing') { this.state = 'playing'; this.onLaunch?.(); } break;
      case 'end': this.end(String(e[1]).slice(0, LABEL_MAX)); break;
      // What goes away waits until the picture, a tenth of a second behind, has caught up with it.
      default: this.later.push({ at: at + INTERP_MS, e });
    }
  }

  private gone(e: Event): void {
    const w = this.world;
    if (e[0] === '-') w.mirrorDropShip(e[1], false);
    else if (e[0] === 'x') w.mirrorDropShip(e[1], true);
    else if (e[0] === 'p-') w.mirrorDropPickup(e[1]);
    else if (e[0] === 'r-') w.mirrorDropRock(e[1], true);
    else if (e[0] === 'fx') w.mirrorFx(e[1], e.slice(2) as number[]);
  }

  private snapshot(m: SnapshotMsg): void {
    const [, seq, at, own, ships, fired, yaws, deck] = m;
    if (seq <= this.lastSnap && this.lastSnap - seq < 1000) return;
    this.lastSnap = seq;
    const w = this.world, me = w.local, mine = me.ship;
    // The deck of the ship the pilot is aboard.
    if (Array.isArray(deck)) me.boarding?.mirrorSnap(deck, at);
    // The local pilot's ship: the host's word, and our own controls since flown again on top of it.
    const [ack, held, x, y, vx, vy, h, av, boost, f, hull, shield, wp, wt, wd, scd, sst, sch, wcd, cp, ct, cd] = own;
    const auto = (f & OF_AUTO) !== 0, alive = (f & OF_ALIVE) !== 0;
    // (Shot down, she blows up when that event's moment comes; here she only comes back.)
    if (alive && !mine.alive && !this.later.some((l) => l.e[0] === 'x' && l.e[1] === mine.netId)) { mine.alive = true; mine.inst.scale = mine.scale; }
    if (hull < mine.hull - 0.5 || shield < mine.shield - 0.5) { mine.hitT = 0; mine.inst.flash = 1; }
    mine.hull = hull;
    mine.shield = shield;
    // The special: how its recharge stands, whether it is in use, how far a charge has got.
    if (sch !== undefined) { mine.spCd = scd / 10; mine.spT = sst / 10; mine.spCharge = sch < 0 ? -1 : sch / 100; }
    // The fighter wing's launch bay: how its recharge stands.
    if (wcd !== undefined) mine.wingCd = wcd / 10;
    me.warp.phase = wp;
    if (wp > 0) {
      me.warp.t = wt / 100;
      me.warp.dur = wd / 100;
      me.warp.target ??= { label: 'WARP', x: mine.x, y: mine.y, stop: 0, kind: 'objective' };
    }
    const crewWarp = me.crewOf?.pilot?.warp;
    if (crewWarp && cp !== undefined) Object.assign(crewWarp, { phase: cp, t: ct / 100, dur: cd / 100 });
    while (this.pending.length && this.pending[0].seq < ack) this.pending.shift();
    const inputs: MirrorInput[] = [];
    for (const p of this.pending) {
      // The host had flown the controls it acknowledges for `held`: what is left of that frame, then the frames after.
      const dt = p.seq === ack ? p.dt - held / 1000 : p.dt;
      if (dt > 0.0005) inputs.push(dt === p.dt ? p : { ...p, dt });
    }
    if (auto || !(f & OF_MANEUVER)) {
      w.mirrorOwn({ x: x / 100, y: y / 100, vx: vx / 10, vy: vy / 10, heading: h / 10000, angVel: av / 1000 }, inputs, auto);
      this.lastError = w.mirrorError;
    }
    if (auto) mine.boosting = (f & OF_BOOST) !== 0;
    if (auto || Math.abs(mine.boost - boost / 1000) > 0.2) mine.boost = boost / 1000;

    // Everyone else: a sample for each, to be drawn between.
    for (const r of ships) {
      const s = w.mirrorShipOf(r[0]);
      if (!s || s === mine) continue;
      const fl = r[4];
      let i = 5;
      if (fl & SF_HP) {
        const hu = r[i++], sh = r[i++];
        if (hu < s.hull - 0.5 || sh < s.shield - 0.5) s.hitT = 0;
        s.hull = hu;
        s.shield = sh;
      }
      if (fl & SF_ATT) { s.xRoll = r[i++] / 100; s.xPitch = r[i++] / 100; } else s.xRoll = s.xPitch = 0;
      const height = fl & SF_DOCK_Z ? r[i++] / 4 : 0;
      if (!s.pilot) s.z = height;
      let man: Ship['remoteManeuver'] = null;
      if (fl & SF_MANEUVER) {
        const code = r[i++], kind = MANEUVERS[Math.abs(code) - 1];
        const t = r[i++] / 1000, dur = r[i++] / 1000, accent = r[i++] / 1000;
        if (kind && t >= 0 && t < dur && dur <= 2 && Number.isFinite(accent)) {
          man = { kind, t, dur, accent, dir: kind === 'kick' ? 0 : Math.sign(code) };
        }
      }
      if (s.fauna) s.fauna.word = fl & SF_FAUNA ? r[i++] : 0;
      if (fl & SF_SPARES) s.spareMask = r[i++];
      const live = (fl & SF_ALIVE) !== 0;
      let list = this.samples.get(s);
      if (!list) { list = []; this.samples.set(s, list); }
      // A pilot back from the dead is somewhere else: nothing to draw between.
      if (live && !s.alive && s.pilot && !this.later.some((l) => l.e[0] === 'x' && l.e[1] === s.netId)) { list.length = 0; s.alive = true; }
      s.boosting = (fl & SF_BOOST) !== 0;
      s.captured = (fl & SF_CAPTURED) !== 0;
      s.provoked = fl & SF_ANGRY ? 5 : 0;
      s.provokedBy = null;
      if (fl & SF_HUNTING) s.target = mine;
      else if (s.target === mine) s.target = null;
      s.throttle = ((fl >> SF_THROTTLE) & 7) / 4;
      w.mirrorSpecial(s, (fl & SF_SPECIAL) !== 0, (fl & SF_CHARGE) !== 0);
      w.mirrorOverload(s, (fl & SF_OVERLOAD) !== 0);
      const fin = (fl >> SF_FINISH) & 3;
      if (fin !== s.finish && fin <= FIN_CHROME) w.paintShip(s, fin);
      const smp: Sample = { t: at, x: r[1] / 4, y: r[2] / 4, h: r[3] / 100, man };
      const last = list[list.length - 1];
      if (last) {
        if (smp.t <= last.t) continue;
        // Faster than anything flies: she warped or was put somewhere. Start again from there.
        if (Math.hypot(smp.x - last.x, smp.y - last.y) / (smp.t - last.t) > 3) list.length = 0;
      }
      list.push(smp);
      if (list.length > 6) list.shift();
    }

    // The turrets of pilots' warships.
    if (Array.isArray(yaws)) for (const r of yaws) w.mirrorYaws(r[0], r.slice(1));

    // Shots: each sounds on this machine's own grid, the first line of it still to come: a turret's or a
    // launcher's on the eighths its beat lines fall on (a pilot's warship fires on the half beat, and a
    // sixteenth would put it off its line half the time), the rest on the sixteenths (the hi-hat, if the
    // song has one there).
    const now = this.opts.now();
    for (const rec of fired) {
      const beat = this.beatAt((rec[0] as number) - this.clock.offset);
      for (let i = 1; i < rec.length; i++) {
        const w = rec[i] as BoltWire, div = w[1] >= 3 && w[1] <= 5 ? 2 : 4;
        let line = Math.round(beat * div) + 1;
        if (!Number.isFinite(line)) line = 0;
        let due = this.msOf(line / div);
        for (let k = 0; k < 4 && due < now; k++) due = this.msOf(++line / div);
        if (due < now || due > now + 1000) due = now;
        const snd = due >= now ? this.opts.beat?.soundAt(line / div) : undefined;
        this.bolts.push({ due, at: snd, w });
      }
    }
  }

  // ---- every frame

  /** Before the mirror's frame: pings, what was waiting to show, and every other ship put where the host had it a moment ago. */
  before(): void {
    if (this.state === 'ended') return;
    const now = this.opts.now(), w = this.world;
    const ping = this.clock.ping(now);
    if (ping && this.link.open) this.link.send(ping, false);
    if (!this.ready) return;
    const hostNow = this.clock.hostNow(now);
    w.local.boarding?.mirrorNow(hostNow);
    // Events whose moment has come.
    let n = 0;
    while (n < this.later.length && this.later[n].at <= hostNow) this.gone(this.later[n++].e);
    if (n) this.later.splice(0, n);
    // Shots, a frame before their line so they are in flight as it sounds.
    for (let i = 0; i < this.bolts.length;) {
      const b = this.bolts[i];
      if (b.due > now + 17) { i++; continue; }
      w.mirrorBolt(b.w, b.at);
      this.bolts.splice(i, 1);
    }
    // Ships, between the two snapshots either side of a tenth of a second ago.
    const t = hostNow - INTERP_MS, mine = w.local.ship;
    for (const s of w.ships) {
      if (s === mine) continue;
      const list = this.samples.get(s);
      if (!list || !list.length) continue;
      let b = list.length - 1;
      while (b > 0 && list[b - 1].t >= t) b--;
      const B = list[b], A = b > 0 ? list[b - 1] : null;
      // Age the effect on the same clock as the ship's position. The next sample can reveal
      // a maneuver's start between packets, and the duration lets it expire through packet loss.
      const from = t < B.t && A?.man ? A : B;
      const man = from.man;
      const age = man ? man.t + (t - from.t) / 1000 : -1;
      s.remoteManeuver = man && age >= 0 && age < man.dur ? { ...man, t: age } : null;
      if (!A) { s.x = B.x; s.y = B.y; s.heading = B.h; s.vx = s.vy = 0; s.angVel = 0; continue; }
      const span = B.t - A.t;
      // Past the newest sample (a far ship, or a late snapshot): carry on along the last leg, for a second at most.
      const k = Math.min((t - A.t) / span, 1 + 1000 / span);
      const dh = wrapAngle(B.h - A.h);
      s.x = A.x + (B.x - A.x) * k;
      s.y = A.y + (B.y - A.y) * k;
      s.heading = wrapAngle(A.h + dh * Math.min(k, 1.5));
      s.vx = ((B.x - A.x) / span) * 1000;
      s.vy = ((B.y - A.y) / span) * 1000;
      s.angVel = (dh / span) * 1000;
    }
    // The ship the pilot has picked out.
    const sel = w.local.selected;
    if (sel !== this.selected) {
      this.selected = sel;
      if (this.link.open) this.link.send(['r', 'sel', sel ? sel.netId : 0]);
    }
  }

  /** The local pilot's controls for a frame of `dt` seconds: sent to the host, and flown here at once. */
  control(c: Controls, dt: number): void {
    if (this.state === 'ended' || !this.ready) return;
    const w = this.world, s = w.local.ship;
    const b = w.local.boarding;
    if (b) {
      // Aboard a boarded ship: what the interior asks of the host, and this frame's controls on foot (the ship's own are at rest).
      if (this.link.open) {
        for (const r of b.takeRequests()) this.link.send(['r', 'bd', ...r]);
        const f = b.takeControls();
        if (f) this.link.send(['f', ...f], false);
      }
      w.mirrorControl(c);
      return;
    }
    const seq = ++this.seq;
    if (this.link.open) this.link.send(packControls(seq, c, this.mseq, this.mkind, this.mdir), false);
    w.mirrorControl(c);
    // What the mirror flies this frame on, to fly again from the host's next word (thrust and steer as the wire carries them).
    this.pending.push({ seq, steer: Math.round(c.steer * 100) / 100, thrust: Math.round(c.thrust * 10) / 10, boosting: s.boosting, dt });
    if (this.pending.length > 120) this.pending.shift();
  }

  /** The local pilot calls a maneuver: it goes out with the controls (again and again, so one lost frame does not lose it). */
  maneuver(kind: ManeuverKind, dir: number): void {
    if (this.state === 'ended' || !this.ready) return;
    if (!this.world.mirrorManeuver(kind, dir)) return;
    this.mseq++;
    this.mkind = Math.max(0, MANEUVERS.indexOf(kind));
    this.mdir = dir < 0 ? -1 : 1;
  }
}
