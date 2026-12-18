/**
 * What a host and its guests say to each other. Every message is a JSON array whose first element
 * names it; per-ship and per-shot records are arrays of numbers, rounded or scaled to whole numbers,
 * so a snapshot stays small.
 *
 * Guest to host
 *   ['h', PROTOCOL, name, hull, kept, key]     reliable    hello: the pilot's name, the light hull picked, the pilot this
 *                                                          machine kept from a session before ({at, pilot}: game/keep.ts) or 0,
 *                                                          and the key this host gave that pilot (with 'pv'), or ''
 *   ['c', seq, steer, thrust, flags, aimX, aimY, mseq, mkind, mdir]
 *                                              unreliable  the frame's controls (about 35 bytes, every frame); at a gunner's
 *                                                          seat aboard a friend's warship the aim, the trigger and the missile
 *                                                          key in them work that gunner's battery. Z (the ship's special) is one
 *                                                          of the flags: the host uses the special, as it does everything
 *   ['f', seq, ix, iy, flags, aimX, aimY]      unreliable  aboard a boarded ship: the frame's controls on foot (walk x and y x100,
 *                                                          flags 1 run, 2 fire, 4 aiming, 8 at a lock; the aim point x10)
 *   ['r', name, ...args]                       reliable    a request: 'warp' (a nav target), 'sel' (a ship id), 'dock' (a station),
 *                                                          'port' (a number for the answer, a port action and its arguments: game/port.ts),
 *                                                          'chat' (a line), 'crew' (a friend's warship's id: join her crew),
 *                                                          'launch' (leave it, in one's own ship), 'board' (a ship to board:
 *                                                          World.shipRef), 'command' (prize ref, confirmation flag), 'bd' (aboard:
 *                                                          'use' with what and which, 'hackOk' or 'hackFail' with the lock),
 *                                                          'wing' (L: a carrier or dreadnought launches her fighter wing),
 *                                                          'hive' (Enter over a hive's mouth: land there and go in on foot),
 *                                                          'story' ('adv' the next line, 'vote' and a reply's number, 'hail' a
 *                                                          decisive beat's contact, 'go' CONTINUE THE STORY in an interlude)
 *                                                          'stray' (their answer to a friendly ship's hail over a stray shot:
 *                                                          0 sorry, 1 DIE, VILE SCUM!, and the ship's ref; World.answerStray)
 *   {t:'ping', c}                              unreliable  clock sync (clock.ts)
 *
 * Host to guest
 *   ['no', reason]                             reliable    refused (full, or a different version)
 *   ['l', names, launched]                     reliable    the lobby: who is in, and whether the host has launched
 *   ['S', sector, ships, pilots, yourId]       reliable    the sector as it stands (on joining, and when the party jumps)
 *   ['R', ...rocks]                            reliable    its rocks, some 150 to a message
 *   ['e', hostMs, ...events]                   reliable    what happened since the last (see Event), about 20 a second at most
 *   ['s', seq, hostMs, own, ships, fired, yaws, deck] unreliable a snapshot, 20 a second: the guest's own ship, the ships near
 *                                                          them (the far ones in turn, twice a second), shots fired, how
 *                                                          the turrets of pilots' warships are turned and, aboard a boarded
 *                                                          ship, her deck (Boarding.snapWire; 0 otherwise)
 *   {t:'pong', c, h, e}                        unreliable  clock sync, with the host's beat epoch
 *
 * Reliable messages arrive in order; a snapshot or a frame of controls that is lost is simply
 * replaced by the next.
 */
import type { Controls } from '../game/pilot';
import type { ManeuverKind } from '../game/maneuvers';
import type { BoardEvent, BoardWire } from '../game/boarding';
import type { PilotSave } from '../game/save';
import type { StoryChannel, StoryRecord } from '../game/story';
import type { BoltWire, DockWire, MissionsWire, OwnWire, PickupWire, PilotWire, PortWire, RockWire, SectorWire, ShipWire } from '../game/world';

/** 19: the sector wire carries the host's difficulty (difficulty.ts; guests see it in OPTIONS, the host's rules); 18: ship state carries prize eligibility and command requests carry confirmation (take command from aboard); 17: a light hull too wide for a pad takes a berth (a mirror decides it again on undock), and a hull's boarding deck is held to 1.4x the plain one, so both sides must build them alike; the pilot wire carries a separate thruster level alongside engines; 16: ship snapshots carry an active maneuver's effect timing, including the kick and jink; 15: a boarder's own place on the deck comes in hundredths (it was tenths); 14: a pilot's key (sent with 'pv', offered in the hello) is needed to have a benched pilot back; 13: the sector wire carries the descent (desc), and sectors past 99 are surfaces. */
// 20: hosts and guests reconstruct the same hull-specific berth glide and phase timing.
// 22: a new guest's hull is an index into every race's fighter, shuttle and transport (it was three fixed starters),
// and capital hulls move faster (the class table both sides read).
// 21: the bugs (bugs.ts): a ship record can carry a bug's kind, a snapshot a bug's state word (SF_FAUNA), and a
// bolt can be an acid glob (k 7); XENO RESIN is a seventh good in markets and holds.
// 23: the hive (planets phase 3): the pilot wire carries the hive landing's phase, a guest asks 'hive' to land at its mouth,
// and a boarding's wire, snapshots and events carry a hive's membranes, clutches, eggs, acid and the relic's cut.
// 24: drive timing for crew seats and a fallback host beat epoch when music is off.
// 25: the Seam on the Spindle (game/trench.ts): the sector wire carries the trench run (tr: phase, bars left, difficulty,
// gap, rim guns and girders standing, who hit the Bellows, the run's number, its bars in all), a surface index past the
// planets is the Seam, and the rim guns' shots carry a fixed owner id (TRENCH_GUN_ID) no ship in the list has.
// 26: the sectors spread out (world/sector.ts SPREAD = 2.5): every station, planet, gate, field and nebula is 2.5 times as far
// apart and the barrier 2.5 times as far out, so a host and a guest must agree on the layout (and on warp fuel per unit).
//     Also in 26: charging points on boarded decks and in the hive (game/charge.ts: new furniture both sides must build
//     alike), and a guest holding USE at one rides as foot-control flag 16.
// 27: the story in a session (docs/coop-story.md, game/coopStory.ts): the host's campaign is the party's. Its record ('st': beat,
// flags, journal, interlude) and its channel ('sc': lines, replies, the party's votes and ready check, clock, goals, the story's
// ships' tags) go to every guest; a guest asks 'story' with 'adv' (next line), 'vote' (a reply), 'hail' (READY again) or 'go' (CONTINUE).
// 28: the expanded campaign adds beat IDs (crew_call, jax_intro, glasswake, wreck, jax_warning, ghost_*, last_stand,
// the_choice), contacts (jax, corwin and pell), key-based route locks, interlude gates and side episodes (StoryRecord.side,
// ilPhase 'offer'/'side'). PilotWire[13] carries shieldMax, and story channel goals carry n, have and target.
// 29: auto turrets (docs/turrets.md): a fifth line in the upgrade array (PilotWire[11], 5 levels; older arrays of 3 or 4 load with
// turrets 0), shots of kind K_AUTO (8), and a ship's yaw record carries her auto turrets' bearings after her mounts'.
// 30: friendly fire asks before it hurts (docs/superpowers/specs/2026-12-17-friendly-fire-design.md): a pilot's shots go
// through friendly lawful ships, OwnWire.stray carries a guest's hail over a stray shot, and a guest answers with 'stray'.
// A ship record's SF_SPARES says which pilots a lawful ship lets through, so a guest shows every pilot's shots as the host has them.
export const PROTOCOL = 30;
export const MAX_PILOTS = 4;
/** Snapshots a second. */
export const SNAP_HZ = 20;
/** How far in the past a guest shows everything but its own ship, so there are two snapshots to draw between. */
export const INTERP_MS = 100;
/** A guest's last controls are held this long after they stop arriving, then let go. */
export const HOLD_MS = 250;
/** Ships within this of a guest (on either axis) are in every snapshot; the rest take turns. */
export const NEAR = 3200;
/** A far ship is in one snapshot in this many (twice a second). */
export const FAR_EVERY = 10;
/** Shots further than this from a guest are not sent to them. */
export const SHOT_RANGE = 3000;
/** The music's beat, in milliseconds (116 BPM: music.ts). */
export const BEAT_MS = 60000 / 116;

export const MANEUVERS: ManeuverKind[] = ['roll', 'flip', 'kick', 'jink'];

/** A frame of controls on the wire. */
export type ControlMsg = ['c', number, number, number, number, number, number, number, number, number];

export function packControls(seq: number, c: Controls, mseq: number, mkind: number, mdir: number): ControlMsg {
  const flags = (c.boost ? 1 : 0) | (c.fire ? 2 : 0) | (c.missile ? 4 : 0) | (c.aimValid ? 8 : 0) | (c.special ? 16 : 0);
  return ['c', seq, Math.round(c.steer * 100), Math.round(c.thrust * 10), flags, Math.round(c.aimX), Math.round(c.aimY), mseq, mkind, mdir];
}

export function unpackControls(m: ControlMsg, out: Controls): void {
  const clampN = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);
  const f = clampN(m[4], 0, 31);
  out.steer = clampN(m[2], -100, 100) / 100;
  out.thrust = clampN(m[3], -10, 10) / 10;
  out.boost = (f & 1) !== 0;
  out.fire = (f & 2) !== 0;
  out.missile = (f & 4) !== 0;
  out.aimValid = (f & 8) !== 0;
  out.special = (f & 16) !== 0;
  out.aimX = clampN(m[5], -1e6, 1e6);
  out.aimY = clampN(m[6], -1e6, 1e6);
}

/**
 * One ship in a snapshot: [id, x*4, y*4, heading*100, flags], then hull and shield if SF_HP, then
 * the roll and pitch (x100) if SF_ATT, height (x4) if SF_DOCK_Z, and the maneuver code (signed
 * for direction), elapsed, duration and accent (ms) if SF_MANEUVER, and last a bug's state word if SF_FAUNA
 * (bugs.ts bugWord: the broodmother's live sacs, a telegraph, dive or sinking, her phase).
 */
export type ShipRec = number[];
export const SF_ALIVE = 1, SF_BOOST = 2, SF_CAPTURED = 4;
/** Angry at the guest this snapshot is for (they shot at her), and hunting them. */
export const SF_ANGRY = 8, SF_HUNTING = 16;
/** The throttle, 0..7 in quarters, in three bits. */
export const SF_THROTTLE = 5;
export const SF_HP = 256, SF_ATT = 512;
/** Her special is in use (which one is her race's: cloaked, warded, guns hitting double...), and charging or winding up. */
export const SF_SPECIAL = 1024, SF_CHARGE = 2048;
/** Her finish (metal.ts: stock, gold, chrome) in two bits from here: a pilot may have their hull painted mid-session. */
export const SF_FINISH = 12;
/** A visiting ship's height (x4) while she docks, sits in port or lifts off: after the hull and attitude fields (bit 14: the finish has 12 and 13). */
export const SF_DOCK_Z = 16384;
export const SF_MANEUVER = 32768;
export const SF_FAUNA = 65536;
/** Her reactor is going (a capital shot to zero or sabotaged): she burns until the host's word that she is gone. */
export const SF_OVERLOAD = 131072;
/**
 * A lawful ship's mask of the pilots she lets a shot through (World.spares, World.pilotBit), after every other field:
 * when it changes (said three times) and now and then. A guest's screen judges every pilot's shots at her by it.
 */
export const SF_SPARES = 262144;

/**
 * The guest's own ship in a snapshot: [ack, held ms, x*100, y*100, vx*10, vy*10, heading*10000,
 * angVel*1000, boost*1000, flags, hull, shield, warp phase, warp t*100, warp dur*100, the special's
 * recharge*10, time in use*10 and charge*100 (-1: not charging), the fighter wing's launch bay recharge*10,
 * optional crew ship warp phase, warp t*100 and warp dur*100]. `ack` is
 * the last frame of controls the host had applied and `held` how long it had flown on them, so the
 * guest can fly the rest again from here.
 */
export type OwnRec = number[];
export const OF_ALIVE = 1, OF_BOOST = 2;
/** The host is flying her (shot down, warping, in the gate): the guest's controls are not in it. */
export const OF_AUTO = 4;
export const OF_MANEUVER = 8;

/** Shots fired on one line of the beat grid: when that line sounds on the host's clock (ms), then the shots. */
export type FiredRec = [number, ...BoltWire[]];

/** A pilot's warship's turrets: her id, then each mount's bearing off the nose, x100. */
export type YawRec = number[];

export type SnapshotMsg = ['s', number, number, OwnRec, ShipRec[], FiredRec[], YawRec[], unknown[] | 0];

/** Something that happened, in an 'e' message. */
export type Event =
  | ['+', ShipWire]                       // a ship is here
  | ['-', number]                         // a ship is gone (made port, left)
  | ['x', number]                         // a ship was destroyed
  | ['p+', PickupWire] | ['p-', number]   // a pickup appeared, was taken or drifted off
  | ['r+', RockWire] | ['r-', number]     // a rock (a piece of one that broke), a rock broken
  | ['r~', number, number, number, number, number] // a rock that was shoved: id, x, y, vx*10, vy*10
  | ['m', string, number]                 // a line for this pilot's feed
  | ['c', string, number, string, number?] // chat: sender (empty for session news), RGB, text; original world time on joining
  | ['v', number, number]                 // teammate id, warp phase or negative whole seconds until respawn
  | ['a', string]                         // a sound for this pilot (their own ship or interface)
  | ['P', PilotWire[]]                    // who is in the session, their ships and hull upgrades
  | ['me', OwnWire]                       // this pilot's purse, hold, standing and guns
  | ['mi', MissionsWire]                  // this pilot's contracts and side jobs, with their progress
  | ['pv', number, PilotSave, string]     // this pilot as a save keeps it, and when (host's ms since 1970), for the guest's machine to keep; and the pilot's key in this session (to have them back by)
  | ['pt', PortWire]                      // the port this pilot is in: stock, contracts on offer, the barkeep's jobs
  | ['pr', number, string, number]        // the answer to a port action: its number, the line for the menu, whether it went through
  | ['d', DockWire]                       // a pilot's docking, landing or lift-off (anyone's: everybody sees it)
  | ['s~', number, string]                // a ship's label and knocked-out systems changed
  | ['b+', BoardWire]                     // this pilot is aboard a boarded ship: her interior as it stands
  | ['b-']                                // and off her again (left, lost, or pulled out)
  | ['b', ...BoardEvent]                  // something happened aboard (Boarding.mirrorEvent)
  | ['fx', string, ...number[]]           // a special's effect to show and sound (Specials.show): its kind and a few numbers
  | ['W', SectorWire]                     // the world's news: wave, wrecks found, the gate jump
  | ['st', StoryRecord]                   // the host's story: its beat, flags, journal and interlude (when they change)
  | ['sc', StoryChannel]                  // and its channel: what is said, the replies and the party's votes, the clock, the goals
  | ['go']                                // the host launched
  | ['end', string];                      // the session is over

export type SectorMsg = ['S', SectorWire, ShipWire[], PilotWire[], number];
