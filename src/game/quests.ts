/**
 * Side jobs, derelicts and the journal.
 *
 * Besides the story and the three kinds of station contract, a pilot can pick up work
 * at the bar (bring back a wreck's black box, hunt a named raider, survey an anomaly,
 * recover dumped cargo) and answer distress calls heard in flight. This file holds the
 * words and the dice: wreck names and their last log entries, raider captains, the
 * barkeep's pitch for each job, and the journal that lists everything the pilot has on
 * with where to go next. The state itself (missions, wrecks, tracked job) lives on World.
 */
import type { Mission } from './economy';
import { GOODS } from './economy';
import type { Pilot, Ship, Station, World } from './world';
import { CLASSES, RACES } from './races';
import { SECTORS, layoutScale } from '../world/sector';
import { sectorDef, sectorName as nameOfSector, surfaceDefOf } from '../world/surface';
import { CONTACTS, clockText } from './story';
import { KEYS, KEY_IDS } from './keys';

/** Hulls found adrift: "WRECK OF THE <name>". */
export const WRECK_NAMES = [
  'COLD COMFORT', 'LONG PATIENCE', 'QUIET HARVEST', 'UNPAID DEBT', 'THIRD SISTER', 'HOLLOW CROWN',
  'LAST LAUGH', 'SMALL MERCY', 'WINTER COUNT', 'KIND STRANGER', 'NO REFUNDS', 'EVENING STAR',
  'FAIR WARNING', 'BORROWED TIME', 'DEAD RECKONING', 'OPEN SECRET', 'PALE HORSE', 'SECOND WIND',
  'MARROW', 'PERDITA', 'TALLOW', 'SALT OF THE EARTH', 'GRACE UNDER', 'ASH WEDNESDAY',
];

/** The last entries of a dead ship's log, read at her bridge console. */
export const WRECK_LOGS: string[][] = [
  ['DAY 41. THE REACTOR COUGHS. THE ENGINEER SAYS IT IS NOTHING.', 'DAY 44. THE ENGINEER IS DEAD. IT WAS NOT NOTHING.', 'DAY 45. VENTING THE AFT DECKS. IF YOU READ THIS, TAKE WHAT YOU NEED.'],
  ['RAIDERS OFF THE BOW. THREE HULLS, NO COLOURS.', 'SHIELDS GONE. THEY ARE CUTTING IN AMIDSHIPS.', 'I HAVE LOCKED THE HOLD. LET THEM EARN IT.'],
  ['WE TOOK THE SHORT WAY THROUGH THE NEBULA. THE CHARTS WERE WRONG.', 'NO STARS FOR NINE DAYS. THE CREW HAS STOPPED ASKING.', 'SOMETHING IS KNOCKING ON THE HULL. IT IS PROBABLY ICE.'],
  ['PAYROLL RUN. FOURTEEN THOUSAND IN THE STRONGBOX.', 'THE FIRST MATE HAS BEEN COUNTING IT TOO OFTEN.', 'IF I AM FOUND IN THE AIRLOCK, IT WAS NOT AN ACCIDENT.'],
  ['MEDICAL RELIEF FOR THE OUTER SETTLERS. WE WERE ON TIME.', 'THE QUARANTINE BEACON WAS OURS. WE SET IT TOO LATE.', 'DO NOT OPEN THE BLUE CRATES.'],
  ['ENGINES DEAD. WE DRIFT.', 'THE COMPANY SAYS A TUG IS COMING. THE COMPANY SAID THAT LAST MONTH.', 'WE HAVE VOTED. WE TAKE THE BOATS AT DAWN.'],
  ['CONTACT ON THE SCOPES. VERY LARGE. VERY SLOW.', 'IT DID NOT ANSWER HAILS. IT DID NOT NEED TO.', 'ALL HANDS TO THE BOATS. LEAVE THE CARGO.'],
  ['THIS IS THE LAST ENTRY OF A SHORT COMMAND.', 'THEY MUTINIED OVER THE WATER RATION. THEY WERE RIGHT.', 'I AM SEALING THE BRIDGE. TELL MY HOUSE I KEPT THE LOG.'],
];

/** Raiders with a price on their heads. */
export const CAPTAINS = [
  'KESH VARROW', 'MAD ILSA', 'ORRIN THE QUIET', 'THREE-EYED DAL', 'CAPTAIN SORREL', 'OLD GANTRY', 'THE WIDOW MARCH', 'RUSK',
  'SILAS NINE-LIVES', 'HATCHET PRU', 'BARON TOLLO', 'THE MAGPIE', 'GREY ANNIKA', 'COUNT NOTHING', 'LUCKY VESK', 'MOTHER CINDER',
];

const COMPASS = ['NORTH', 'NORTH-EAST', 'EAST', 'SOUTH-EAST', 'SOUTH', 'SOUTH-WEST', 'WEST', 'NORTH-WEST'];

/** Compass word for an offset (+y is north, +x east). */
export function compass(dx: number, dy: number): string {
  return COMPASS[((Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) % 8) + 8) % 8];
}

/** "2.4K NORTH-EAST" for an offset in world units. */
export function bearingText(dx: number, dy: number): string {
  return `${(Math.hypot(dx, dy) / 1000).toFixed(1)}K ${compass(dx, dy)}`;
}

const round10 = (v: number): number => Math.round(v / 10) * 10;

function blank(world: World, st: Station): Mission {
  return {
    kind: 'salvage', title: '', sector: world.sectorIndex, giver: st.index, target: st.index, good: 0, qty: 0, count: 0, progress: 0,
    reward: 0, standing: 5, done: false, failed: false, side: true, race: st.def.race, stage: 0,
  };
}

/** A quiet spot a few thousand units out from a station (at the layout's first scale: spread with it), clear of the other bases and the gate. */
function spotNear(world: World, st: Station, rnd: () => number, min: number, max: number): [number, number] {
  let x = st.x, y = st.y;
  const L = world.layout;
  for (let tries = 0; tries < 30; tries++) {
    const a = rnd() * Math.PI * 2, d = (min + rnd() * (max - min)) * L;
    x = Math.max(700, Math.min(world.span - 700, st.x + Math.sin(a) * d));
    y = Math.max(700, Math.min(world.span - 700, st.y + Math.cos(a) * d));
    if (Math.hypot(x - world.gate.x, y - world.gate.y) < 1800 * L) continue;
    if (world.stations.some((q) => Math.hypot(x - q.x, y - q.y) < 1900 * L)) continue;
    break;
  }
  return [Math.round(x), Math.round(y)];
}

/**
 * The jobs a barkeep can pass on tonight (up to two, of different kinds). Nothing is
 * spawned here: World.takeJob does that when the pilot says yes.
 */
export function rollJobs(world: World, st: Station, rnd: () => number): Mission[] {
  const out: Mission[] = [];
  const threat = world.sector.def.threat;
  const kinds: Mission['kind'][] = ['salvage', 'hunt', 'survey', 'recover'];
  // A different pair each visit.
  const first = Math.floor(rnd() * kinds.length);
  for (let k = 0; k < kinds.length && out.length < 2; k++) {
    const kind = kinds[(first + k) % kinds.length];
    const m = blank(world, st);
    m.kind = kind;
    if (kind === 'salvage') {
      // A wreck nobody has claimed (or stripped) yet.
      const free = world.wrecks.filter((w) => !w.job && world.wreckLeft(w) > 0);
      if (!free.length) continue;
      const w = free[Math.floor(rnd() * free.length)];
      const name = w.label.replace('WRECK OF THE ', '');
      m.key = w.wreckKey;
      m.name = name;
      m.x = Math.round(w.x);
      m.y = Math.round(w.y);
      m.reward = round10(480 + (Math.hypot(w.x - st.x, w.y - st.y) / world.layout) * 0.07 + w.cls * 110);
      m.title = `BLACK BOX OF THE ${name}`;
      m.brief = `THE ${name} WENT DARK ${bearingText(w.x - st.x, w.y - st.y)} OF HERE. HER OWNERS WANT THE BLACK BOX, NO QUESTIONS ASKED. ${m.reward} CR WHEN IT IS ON THIS BAR.`;
    } else if (kind === 'hunt') {
      const gangs = world.sector.def.pirates;
      if (!gangs.length) continue;
      const race = gangs[Math.floor(rnd() * gangs.length)];
      // Bigger game in the lawless sectors.
      const cls = threat <= 1 ? 4 : threat === 2 ? (rnd() < 0.5 ? 4 : 5) : threat === 3 ? (rnd() < 0.5 ? 5 : 6) : rnd() < 0.5 ? 6 : 7;
      const captain = CAPTAINS[Math.floor(rnd() * CAPTAINS.length)];
      const [x, y] = spotNear(world, st, rnd, 3200, 6500);
      m.x = x;
      m.y = y;
      m.name = captain;
      m.hull = [race, cls];
      m.standing = 7;
      m.reward = [700, 1300, 2400, 4000][cls - 4] + threat * 60;
      m.title = `HUNT: ${captain}`;
      m.brief = `${captain} FLIES A ${RACES[race].name} ${CLASSES[cls].name} OUT ${bearingText(x - st.x, y - st.y)} OF HERE, WITH FRIENDS. THE LANES PAY ${m.reward} CR FOR THE HULL. DOUBLE IF YOU TAKE THE BRIDGE AND BRING THE SHIP IN WHOLE.`;
    } else if (kind === 'survey') {
      // Readings from three points around something worth reading: a nebula, a rock field, or just the dark.
      const def = world.sector.def;
      const places: { x: number; y: number; r: number; what: string }[] = [
        ...def.regions.map((r) => ({ x: r.x, y: r.y, r: r.r, what: 'THE NEBULA' })),
        ...def.fields.map((f) => ({ x: f.x, y: f.y, r: f.r, what: 'THE ROCK FIELD' })),
      ];
      const pl = places.length ? places[Math.floor(rnd() * places.length)] : null;
      const [cx, cy] = pl ? [pl.x, pl.y] : spotNear(world, st, rnd, 3000, 6000);
      const rr = pl ? pl.r * 0.7 : 900 * world.layout;
      const a0 = rnd() * Math.PI * 2;
      m.points = [0, 1, 2].map((i) => {
        const a = a0 + (i * Math.PI * 2) / 3;
        return { x: Math.round(Math.max(500, Math.min(world.span - 500, cx + Math.sin(a) * rr))), y: Math.round(Math.max(500, Math.min(world.span - 500, cy + Math.cos(a) * rr))), done: false };
      });
      m.count = 3;
      m.scan = 0;
      m.x = m.points[0].x;
      m.y = m.points[0].y;
      m.reward = round10(320 + (Math.hypot(cx - st.x, cy - st.y) / world.layout) * 0.05 + threat * 50);
      m.title = `SURVEY ${pl ? pl.what : 'THE DEEP'}`;
      m.brief = `SOMEONE WITH MORE CREDITS THAN SENSE WANTS READINGS FROM THREE POINTS AROUND ${pl ? pl.what : 'A PATCH OF NOTHING'}, ${bearingText(cx - st.x, cy - st.y)} OF HERE. SIT STILL AT EACH UNTIL THE SCAN IS DONE. ${m.reward} CR, PAID BY BEAM.`;
    } else {
      const [x, y] = spotNear(world, st, rnd, 2600, 5600);
      const n = 3 + Math.floor(rnd() * 3);
      m.x = x;
      m.y = y;
      m.count = n;
      m.reward = round10(280 + n * 90 + (Math.hypot(x - st.x, y - st.y) / world.layout) * 0.05);
      m.title = `RECOVER ${n} CARGO PODS`;
      m.brief = `A FREIGHTER DUMPED ${n} PODS ${bearingText(x - st.x, y - st.y)} OF HERE TO OUTRUN RAIDERS. THE OWNER WANTS THEM BACK, AND SO DO THE RAIDERS. ${m.reward} CR FOR THE LOT, BROUGHT HERE.`;
    }
    out.push(m);
  }
  return out;
}

/** How close a patrol must pass over each of its markers (any speed: it is a fly-over, not a scan). */
export const PATROL_PASS = 320;

/**
 * A city's patrol over a planet's surface (it replaces the bounty on a city's board): four markers
 * on a loop out over the country, past the sister cities' outskirts, with raiders waiting at the
 * third. Paid when the loop is flown and the raiders there are down.
 */
export function surfacePatrol(world: World, st: Station, m: Mission, rnd: () => number): void {
  const S = world.span, others = world.stations.filter((q) => q !== st);
  const a0 = rnd() * Math.PI * 2, r = 1700 + rnd() * 900;
  m.kind = 'patrol';
  m.points = [0, 1, 2, 3].map((i) => {
    // Every other marker leans toward a sister city, so the beat covers the lanes between them.
    const a = a0 + (i * Math.PI) / 2;
    let x = st.x + Math.sin(a) * r, y = st.y + Math.cos(a) * r;
    const sis = others[i % Math.max(1, others.length)];
    if (sis && i % 2 === 1) { x = (x + sis.x) / 2; y = (y + sis.y) / 2; }
    return { x: Math.round(Math.max(700, Math.min(S - 700, x))), y: Math.round(Math.max(700, Math.min(S - 700, y))), done: false };
  });
  m.count = 4;
  m.progress = 0;
  m.target = st.index;
  m.x = m.points[0].x;
  m.y = m.points[0].y;
  m.standing = 8;
  m.reward = round10(520 + world.sector.def.threat * 90 + r * 0.12);
  const planet = surfaceDefOf(world.sectorIndex)?.planet ?? 'THE PLANET';
  m.title = `PATROL OVER ${planet}`;
  m.brief = `FLY THE ${st.def.name} BEAT: OVER FOUR MARKERS IN TURN. RAIDERS HAVE BEEN SEEN NEAR THE THIRD. ${m.reward} CR WHEN THE SKY IS CLEAR.`;
}

// --------------------------------------------------------------------------------------------
// Where a job points, and what the journal says about it
// --------------------------------------------------------------------------------------------

/** The freighter an escort contract is about, if she is still flying. */
export function escortShip(world: World, m: Mission): Ship | null {
  return world.ships.find((s) => s.alive && s.escortOf === m) ?? null;
}

/** The ship a hunt or a distress call is about, if she is still flying. */
export function jobShip(world: World, m: Mission): Ship | null {
  return world.ships.find((s) => s.alive && s.job === m && s.lead) ?? null;
}

/** Where the pilot should head for this job of theirs right now, in this sector (null: nowhere to point). */
export function jobPos(world: World, pilot: Pilot, m: Mission): { x: number; y: number; label: string } | null {
  // A delivery to a planet's port, flown down to its surface: the city that is that port.
  if (m.kind === 'deliver' && !m.done && !m.failed && m.sector !== world.sectorIndex) {
    const st = world.stations.find((q) => world.portIs(q, m.sector, m.target));
    return st ? { x: st.x, y: st.y, label: st.def.name } : null;
  }
  if (m.done || m.failed || m.sector !== world.sectorIndex) return null;
  const giver = world.stations[m.giver];
  const back = giver ? { x: giver.x, y: giver.y, label: giver.def.name } : null;
  if (m.kind === 'deliver') {
    const st = world.stations[m.target];
    return st ? { x: st.x, y: st.y, label: st.def.name } : null;
  }
  if (m.kind === 'escort') {
    const f = escortShip(world, m);
    return f ? { x: f.x, y: f.y, label: f.holding ? 'ESCORT (WAITING)' : 'ESCORT' } : null;
  }
  if (m.kind === 'bounty') {
    // The nearest raider on the scopes.
    const p = pilot.ship;
    let best: Ship | null = null, bd = Infinity;
    for (const s of world.ships) {
      if (!s.alive || s.role < 3 || s.captured) continue;
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bd) { bd = d; best = s; }
    }
    return best ? { x: best.x, y: best.y, label: 'RAIDER' } : null;
  }
  if ((m.stage ?? 0) >= 1) return back;
  if (m.kind === 'salvage') {
    const w = world.wrecks.find((q) => q.wreckKey === m.key);
    return w ? { x: w.x, y: w.y, label: 'WRECK' } : null;
  }
  if (m.kind === 'hunt' || m.kind === 'distress') {
    const s = jobShip(world, m);
    if (s) return { x: s.x, y: s.y, label: m.kind === 'hunt' ? m.name ?? 'QUARRY' : 'DISTRESS' };
    return m.x !== undefined && m.y !== undefined ? { x: m.x, y: m.y, label: 'LAST SEEN' } : null;
  }
  if (m.kind === 'survey' || m.kind === 'patrol') {
    const pt = m.points?.find((q) => !q.done);
    if (pt) return { x: pt.x, y: pt.y, label: m.kind === 'patrol' ? `MARKER ${m.progress + 1}` : 'SURVEY POINT' };
    const r = m.kind === 'patrol' ? world.ships.find((s) => s.alive && s.job === m) : null;
    return r ? { x: r.x, y: r.y, label: 'RAIDERS' } : null;
  }
  if (m.kind === 'recover') {
    const pod = world.pickups.find((q) => q.job === m);
    if (pod) return { x: pod.x, y: pod.y, label: 'CARGO POD' };
    return m.x !== undefined && m.y !== undefined ? { x: m.x, y: m.y, label: 'CARGO PODS' } : null;
  }
  return null;
}

/** A few characters of progress for the journal row and the HUD tracker. */
export function jobStatus(world: World, pilot: Pilot, m: Mission): string {
  if (m.kind === 'bounty') return `${m.progress}/${m.count}`;
  if (m.kind === 'deliver') return `${Math.min(m.qty, pilot.cargo[m.good])}/${m.qty}`;
  if (m.kind === 'escort') {
    const f = escortShip(world, m);
    return f ? (f.holding ? 'WAITING' : `HULL ${Math.round((100 * Math.max(0, f.hull)) / f.hullMax)}%`) : '';
  }
  if (m.kind === 'survey') return `${m.points?.filter((q) => q.done).length ?? 0}/3`;
  if (m.kind === 'patrol') return m.points?.every((q) => q.done) ? 'RAIDERS' : `${m.progress}/${m.count}`;
  if (m.kind === 'recover') return (m.stage ?? 0) >= 1 ? 'ABOARD' : `${m.progress}/${m.count}`;
  if (m.kind === 'salvage') return (m.stage ?? 0) >= 1 ? 'ABOARD' : '';
  if (m.kind === 'distress') return `${Math.max(0, Math.ceil(m.timer ?? 0))}S`;
  return '';
}

/** What to do about a job, in full sentences. */
function jobLines(world: World, pilot: Pilot, m: Mission): string[] {
  const sectorName = m.sector === world.sectorIndex || SECTORS[m.sector] || surfaceDefOf(m.sector) ? nameOfSector(m.sector) : '';
  const here = m.sector === world.sectorIndex;
  const giver = here ? world.stations[m.giver]?.def.name ?? '' : '';
  const dest = here ? world.stations[m.target]?.def.name ?? '' : '';
  const from = giver || sectorName;
  const lines: string[] = [];
  if (m.kind === 'deliver') {
    lines.push(`CARRY ${m.qty} ${GOODS[m.good]} FROM ${from} TO ${dest || 'A STATION IN ' + sectorName}.`);
    lines.push(`IN YOUR HOLD: ${pilot.cargo[m.good]}. PAID WHEN YOU DOCK THERE WITH THE FULL LOAD.`);
  } else if (m.kind === 'bounty') {
    lines.push(`DESTROY ${m.count} PIRATES, ANYWHERE. ${m.progress} DOWN SO FAR. PAID ON THE LAST KILL.`);
    lines.push('TAKING A RAIDER\'S BRIDGE COUNTS AS A KILL.');
  } else if (m.kind === 'patrol') {
    if (m.brief) lines.push(m.brief);
    lines.push(`PASS WITHIN ${PATROL_PASS} OF EACH MARKER IN TURN. ${m.progress} OF ${m.count} FLOWN.`);
    if (m.points?.every((q) => q.done)) lines.push('THE BEAT IS FLOWN. DOWN THE RAIDERS THERE AND YOU ARE PAID.');
  } else if (m.kind === 'escort') {
    const f = escortShip(world, m);
    lines.push(`SEE THE FREIGHTER SAFELY FROM ${from} TO ${dest || 'HER DESTINATION'}. PAID WHEN SHE DOCKS.`);
    if (f?.holding) lines.push(`SHE IS HOLDING OFF ${from}. COME WITHIN 700 OF HER AND SHE WILL GET UNDER WAY.`);
    else if (f?.lagging) lines.push('SHE HAS STOPPED TO WAIT FOR YOU. CLOSE TO WITHIN 1500.');
    else if (f) lines.push('SHE IS UNDER WAY. STAY WITHIN 2200 OR SHE STOPS TO WAIT. RAIDERS HUNT CONVOYS: EXPECT AN AMBUSH OR TWO.');
    else if (here) lines.push('THE FREIGHTER IS NOT ON THE SCOPES.');
  } else {
    if (m.brief) lines.push(m.brief);
    if (m.kind === 'salvage') lines.push((m.stage ?? 0) >= 1 ? `THE BLACK BOX IS ABOARD. TAKE IT BACK TO ${from}.` : 'FLY TO THE WRECK, COME ALONGSIDE SLOWLY, AND BOARD HER (ENTER). THE BOX WILL BE DEEP INSIDE.');
    if (m.kind === 'hunt') lines.push('DESTROY THE SHIP, OR KNOCK HER SHIELDS DOWN, BOARD HER AND TAKE THE BRIDGE FOR DOUBLE.');
    if (m.kind === 'survey') lines.push('AT EACH POINT, STOP WITHIN 160 AND HOLD STILL FOR A FEW SECONDS.');
    if (m.kind === 'recover') lines.push((m.stage ?? 0) >= 1 ? `ALL PODS ABOARD. TAKE THEM BACK TO ${from}.` : `${m.progress} OF ${m.count} PODS ABOARD. FLY THROUGH A POD TO TAKE IT IN.`);
    if (m.kind === 'distress') lines.push('DESTROY HER ATTACKERS BEFORE SHE IS LOST. THE CALL WILL NOT LAST.');
  }
  const risk = jobRisk(world, m);
  lines.push(`RISK IN YOUR ${pilot.ship.def.name}: ${risk.word}. ${risk.why}`);
  return lines;
}

const RISK_WORDS = ['LOW', 'MODERATE', 'HIGH', 'SEVERE'];

/**
 * How dangerous a job is in the ship the pilot flies now (with friends, in the ships they all
 * fly): 0 low .. 3 severe, the word for it, and a sentence on what to expect. Shown before a job
 * is taken, and in the journal.
 */
export function jobRisk(world: World, m: Mission): { level: number; word: string; why: string } {
  const r = world.partyRating;
  const threat = SECTORS[m.sector] || surfaceDefOf(m.sector) ? sectorDef(m.sector).threat : 0;
  /** Opposition, in fighters' worth, against what the pilot's hull can handle. */
  const grade = (enemy: number): number => {
    const k = enemy / r;
    return k < 1.3 ? 0 : k < 2.4 ? 1 : k < 4 ? 2 : 3;
  };
  let level = 0, why = '';
  if (m.kind === 'escort') {
    const giver = world.stations[m.giver], dest = world.stations[m.target];
    const route = giver && dest && m.sector === world.sectorIndex ? Math.hypot(dest.x - giver.x, dest.y - giver.y) : 6000 * layoutScale(m.sector);
    const plan = world.escortPlan(route);
    level = grade((plan.size + (plan.heavy ? 1.5 : 0)) * (plan.ambushes === 2 ? 1.3 : 1));
    const who = plan.heavy ? `${plan.size} RAIDERS, ONE OF THEM A FRIGATE` : plan.size === 1 ? 'A SINGLE FIGHTER' : `${plan.size} FIGHTERS`;
    why = `A ${(route / 1000).toFixed(1)}K RUN. EXPECT ${plan.ambushes === 1 ? 'ONE AMBUSH' : 'TWO AMBUSHES'} BY ${who}. THE FREIGHTER IS ARMOURED AND WAITS FOR YOU.`;
  } else if (m.kind === 'bounty') {
    level = grade(1 + threat * 0.7 + m.count * 0.15);
    why = `${m.count} KILLS, ANY RAIDERS, NO TIME LIMIT. YOU PICK THE FIGHTS.`;
  } else if (m.kind === 'deliver') {
    level = grade(0.6 + threat * 0.5);
    why = 'A CARGO RUN. ONLY THE USUAL RAIDERS IN THE LANES.';
  } else if (m.kind === 'hunt') {
    const cls = m.hull?.[1] ?? 4;
    level = grade(([2.5, 4, 7, 10][cls - 4] ?? 2.5) + 1.2);
    why = `A ${CLASSES[cls].name} WITH TWO ESCORTS. BRING ENOUGH SHIP.`;
  } else if (m.kind === 'salvage') {
    level = grade(1.2);
    why = 'A DEAD SHIP. WHOEVER IS PICKING HER OVER MAY NOT WANT COMPANY.';
  } else if (m.kind === 'patrol') {
    level = grade(1.6 + threat * 0.5);
    why = 'A BEAT OVER THE COUNTRY. A RAIDER PACK WAITS ON IT.';
  } else if (m.kind === 'survey') {
    level = grade(0.4 + threat * 0.4);
    why = 'NOBODY TO FIGHT UNLESS RAIDERS HAPPEN BY.';
  } else if (m.kind === 'recover') {
    level = grade(2);
    why = 'TWO RAIDERS ARE ALREADY PICKING THROUGH THE PODS.';
  } else {
    level = grade(m.count);
    why = `${m.count} RAIDERS ON HER.`;
  }
  return { level, word: RISK_WORDS[level], why };
}

/** One line of the journal. */
export interface JournalEntry {
  group: 'STORY' | 'CONTRACTS' | 'SIDE JOBS';
  title: string;
  /** Short progress shown on the row ('2/5', 'HULL 87%', ...), or ''. */
  status: string;
  /** '650 CR', or '' for the story. */
  reward: string;
  /** What to do, in full sentences (the journal wraps them). */
  lines: string[];
  /** Where to go now: '2.4K NORTH-EAST: KESTREL HAVEN', 'IN EMBER REACH', or ''. */
  where: string;
  /** The contract or side job behind the entry (null for the story). */
  mission: Mission | null;
  /** The HUD's second waypoint is on this one. */
  tracked: boolean;
}

/** The HUD's line in an interlude (before the device's words: ui/menus.ts drawObjective), or ''. */
export function interludeLine(world: World): string {
  const il = world.story.interlude;
  if (!il) return '';
  if (il.contact === 'razz') return 'STORY: HEAD HOME TO KESTREL HAVEN WHEN YOU ARE READY - J';
  return `STORY: ${CONTACTS[il.contact]?.name ?? 'YOUR CONTACT'} WILL CALL WHEN YOU ARE READY - J`;
}

/** The journal's KEYS line while a campaign runs: what the story has handed over so far. */
export function keyLines(world: World): string[] {
  if (!world.campaignRuns()) return [];
  const held = KEY_IDS.filter((k) => world.story.hasKey(k)).map((k) => KEYS[k].name);
  return [`KEYS: ${held.length ? held.join(', ') : 'NONE YET'}.`];
}

/** Everything a pilot has on: the story first (where there is one), then station contracts, then side jobs. */
export function journalEntries(world: World, pilot: Pilot): JournalEntry[] {
  const out: JournalEntry[] = [];
  const p = pilot.ship;
  const whereOf = (pos: { x: number; y: number; label: string } | null, sector: number): string => {
    if (sector !== world.sectorIndex) {
      // A planet's surface is reached by descending to it; its sector, from the surface, by climbing out.
      const there = surfaceDefOf(sector), here = surfaceDefOf(world.sectorIndex);
      if (there) return there.sector === world.sectorIndex ? `ON ${there.planet}'S SURFACE (DESCEND OVER IT)` : `ON ${there.planet}'S SURFACE, IN ${SECTORS[there.sector].name}`;
      if (here && here.sector === sector) return 'IN ORBIT (CLIMB OUT)';
      return `IN ${SECTORS[sector]?.name ?? 'ANOTHER SECTOR'} (THROUGH THE GATE)`;
    }
    return pos ? `${bearingText(pos.x - p.x, pos.y - p.y)}: ${pos.label}` : '';
  };
  const story = world.story;
  const b = story.current;
  // The record of what Razz has decided and how it went (the last few).
  const record = story.log.length ? [`SO FAR: ${story.log.slice(-5).join(' ')}`] : [];
  const sim = world.tutorial;
  if (sim) {
    // A new game's flight sim: the journal keeps its orders.
    const o = sim.objective;
    out.push({
      group: 'STORY', title: 'FLIGHT SIM - PRACTICE RUN', status: o.head, reward: '',
      lines: [`${o.title}: ${o.hint}.`, 'NOTHING IN THE SIM IS REAL: NO DAMAGE, NO CREDITS, NO GRUDGES. THE REAL GAME BEGINS WHEN IT ENDS.'],
      where: '', mission: null, tracked: false,
    });
  } else if (!story.active) {
    out.push({
      group: 'STORY', title: 'OPEN SPACE', status: '', reward: '',
      lines: ['NO STORY IN THIS SESSION. EVERY JUMP ROUTE IS OPEN. TRADE, HUNT, SALVAGE.'], where: '', mission: null, tracked: false,
    });
  } else if (story.interlude) {
    // Between chapters: who will call, why there is time, and what the gate requires.
    const il = story.interlude, who = CONTACTS[il.contact]?.name ?? 'YOUR CONTACT';
    const goals = story.goals;
    const ep = story.episode, sb = story.sideBeat, pending = story.pendingEpisode;
    const sideLines = ep && sb ? [
      `SIDE STORY: ${ep.title}`,
      `${sb.objective.toUpperCase()}${sb.trigger === 'pirates' ? ` (${story.kills}/${sb.amount ?? 1})` : ''}`,
    ] : pending ? [
      `SIDE STORY: ${pending.title}`,
      `${CONTACTS[pending.contact]?.name ?? 'YOUR CONTACT'} WILL CALL${story.pendingDeferred ? ' AFTER YOUR NEXT JOB' : ''}`,
    ] : [];
    const pos = sb ? world.objectivePos() : null;
    out.push({
      group: 'STORY', title: il.contact === 'razz' ? 'INTERLUDE: TIME TO GO HOME' : `INTERLUDE: ${who} WILL CALL`,
      status: `REQUIRED ${goals.filter((g) => g.done).length}/${goals.length}`, reward: '',
      lines: [
        ...goals.map((g) => `[${g.done ? 'X' : ' '}] ${g.text}${g.progress ? ` (${g.progress})` : ''}`),
        ...sideLines,
        story.interludeWhy(),
        `CONTRACT BOARDS IN PORT HAVE WORK FROM ${il.offer.who}, AND PAY OVER THE RATE.`,
        ...keyLines(world),
        ...record,
      ],
      where: pos ? `${bearingText(pos.x - p.x, pos.y - p.y)}: ${pos.label}` : '', mission: null, tracked: false,
    });
  } else if (b) {
    let obj = b.objective.toUpperCase();
    if (b.trigger === 'pirates') obj += ` (${story.kills}/${b.amount ?? 1})`;
    if (story.timer >= 0) obj += ` TIME LEFT: ${clockText(story.timer)}.`;
    const failed = story.flash > 0 && !story.flashOk ? [`OBJECTIVE FAILED: ${story.flashText}.`] : [];
    const pos = world.objectivePos();
    // A fight that decides a branch or an ending: said so, with the recommendation, and how to start it.
    const d = b.decisive;
    const decisive = d ? [
      `DECISIVE: THIS FIGHT DECIDES WHERE THE STORY GOES. ${d.rec}.`,
      story.waiting ? `${d.waiting}. REPAIR, UPGRADE AND REARM FIRST; THEN PRESS ENTER IN FLIGHT (OR LAUNCH) AND ANSWER READY.` : 'UNDER WAY. SHOT DOWN, YOU RECOVER AT YOUR LAST DOCK AND CAN TRY AGAIN.',
    ] : [];
    out.push({
      group: 'STORY', title: `CH ${b.chapter} ${b.chapterTitle}: ${b.title}`, status: d ? 'DECISIVE' : story.timer >= 0 ? clockText(story.timer) : '', reward: '',
      lines: [obj, ...decisive, ...failed, 'THE GOLD MARKER ON THE HUD AND THE MAP ALWAYS POINTS AT THIS.', ...keyLines(world), ...record],
      where: pos ? `${bearingText(pos.x - p.x, pos.y - p.y)}: ${pos.label}` : '', mission: null, tracked: false,
    });
  } else {
    out.push({
      group: 'STORY', title: `THE INHERITANCE: ${story.endingTitle || 'COMPLETE'}`, status: 'ENDED', reward: '',
      lines: [story.epilogue || 'THE STORY IS OVER.', ...record, 'THE SECTOR IS YOURS. TRADE, HUNT, SALVAGE.'], where: '', mission: null, tracked: false,
    });
  }
  for (const side of [false, true]) {
    for (const m of pilot.missions) {
      if (!!m.side !== side || m.done || m.failed) continue;
      out.push({
        group: side ? 'SIDE JOBS' : 'CONTRACTS', title: m.title, status: jobStatus(world, pilot, m), reward: `${m.reward} CR`,
        lines: jobLines(world, pilot, m), where: whereOf(jobPos(world, pilot, m), m.sector), mission: m, tracked: pilot.tracked === m,
      });
    }
  }
  return out;
}
