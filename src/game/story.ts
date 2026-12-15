/**
 * The storyline: "The Inheritance".
 *
 * Razz, a small-time courier who scrapes by hauling other people's cargo, is woken by a call
 * from an estate attorney (the opening scenes, src/ui/opening.ts): Razz's estranged uncle,
 * Corwin Vann, has died in a "docking accident" nobody believes, and has left Razz a modest sum
 * and a sealed personal case from his ship. Inside the case is an encrypted data shard, and the
 * story turns on it.
 *
 * The story is a graph of beats over five chapters, each driven by a contact on the comms
 * channel. A beat names what comes next, and where the story goes can depend on its flags (set
 * by Razz's replies, by the opening, and by how earlier beats turned out) and on whether the
 * beat's mission succeeded or failed. Missions can fail without ending the game: a tail gets
 * away, the Combine wins a race, someone Razz is escorting is shot down, Razz is shot down in a
 * story fight. Failure leads somewhere else, never to a retry. Every route ends in one of five
 * endings. Each outcome sets a flag of its own ('tail:fail', 'ashgrave:captured', ...) that later
 * lines can echo.
 *
 * After a contact has spoken, Razz can answer with one of a few replies. Each draws its own
 * response; some carry consequences (credits paid or received, standing, flags that later lines
 * remember) and some change the route.
 *
 * Between chapters the story pauses (INTERLUDES, docs/pacing.md): the last contact says why there is
 * time, the journal lists what would help (credits, a job, a better hull, upgrades, repairs), and the
 * next contact calls when Razz chooses, when the goals are met, or (asking) after a long while.
 */
import { SPREAD } from '../world/sector';
import { KEYS, KEY_IDS, keyFlag, type KeyId } from './keys';
import { RACES } from './races';
import { D_NORMAL } from './difficulty';
import { GATE_BARS, type GateId } from './gateBars';
import { EPISODE, EPISODES, SIDE, SIDE_BEATS, SIDE_EPISODE, type EpisodeDef } from './sidestory';

/** ('hive': go down into a planet's hive on foot and carry out what is sealed in its heart; the world reports 'uncovered'.) */
/** ('trench': fly the Seam on the Spindle and hit the Bellows while it is open (game/trench.ts); the world reports 'vent' or 'woke'.) */
export type Trigger = 'talk' | 'station' | 'dock' | 'pirates' | 'planet' | 'boss' | 'escort' | 'hive' | 'trench';
/** Who a beat sends in once its contact has finished talking. */
/** ('swarm' and 'brood': bugs over a hive world, bugs.ts; they come only once Razz is down on its surface.) */
export type Spawn = 'tail' | 'enforcers' | 'boss' | 'flagship' | 'hauler' | 'vip' | 'swarm' | 'brood' | 'pirates';
/** A condition on the story's flags: 'flag', '!flag', terms joined with '&', alternatives with '|'. */
export type Cond = string;
/** A line on the channel, said only when its condition holds. */
/**
 * One spoken line: the words, or the words with a condition and/or a speaker. `who` (a CONTACTS key) puts another
 * contact on the channel for that line; `rec` marks it a recording (the portrait shows as a fuzzy recording).
 */
export type Line = string | { say: string; if?: Cond; who?: string; rec?: boolean };
/** Where the story goes: a beat id, or the first branch whose condition holds (the last should have none). */
export type Route = string | { if?: Cond; to: string }[];
export type Outcome = 'ok' | 'fail' | 'captured';

export interface Contact {
  name: string;
  color: number;
}

export const CONTACTS: Record<string, Contact> = {
  mara: { name: 'MARA JANE', color: 0xf2d36b },
  deacon: { name: 'DEACON', color: 0x8fe08a },
  reyes: { name: 'CMDR REYES', color: 0x8ab4ff },
  locke: { name: 'DR SENA LOCKE', color: 0x6ff3ff },
  halvarn: { name: 'HALVARN', color: 0xff6a5a },
  tallow: { name: 'MOTHER TALLOW', color: 0xe0943a },
  corwin: { name: 'CORWIN VANN', color: 0xc5aa82 },
  jax: { name: 'CAPT JAX STRAND', color: 0xe7b958 },
  pell: { name: 'IDA PELL', color: 0x9fc6a8 },
  // The opening's two speakers.
  // Speakers met along the way: the Glasswake archive's Deep Cantor, the Morvak scavenger at the wreck, the Ixara cell near the black hole.
  ninefold: { name: 'NINEFOLD', color: 0x9ac8ff },
  orm: { name: 'ORM TCHAKK', color: 0xe0843a },
  fragment: { name: 'THE FRAGMENT', color: 0x5af0d0 },
  telk: { name: 'AMBROSE TELK', color: 0xd8c890 },
  razz: { name: 'RAZZ', color: 0xffa860 },
};

/** Something Razz can say back, and how the contact answers. */
export interface Choice {
  text: string;
  reply: Line[];
  /** Offered only when this holds. */
  if?: Cond;
  /** Credits received, or (negative) paid: a payment is offered only when Razz can make it. */
  credits?: number;
  /** [race id, standing change]. */
  standing?: [number, number];
  /** Romance lean counted once when this answer is said. */
  lean?: 'mara' | 'jax';
  /** Flags this answer sets. */
  set?: string[];
  /** On a 'talk' beat: where the story goes after this answer, instead of the beat's own `next`. */
  go?: string;
  /** What the journal's record keeps of it. */
  log?: string;
  /** On a decisive beat's READY prompt or a side offer (made by the story, not written in a beat): what answering does. */
  act?: 'ready' | 'wait' | 'concede' | 'take' | 'later';
}

/**
 * A fight that decides a branch or an ending. Its contact says what is at stake (in the beat's own lines);
 * then, once the talk is over, asks whether Razz is ready. Nothing comes and no clock runs until READY, so
 * Razz can repair, upgrade and rearm first (NOT YET closes the channel: the question comes again on launching
 * from a dock, or on ENTER in flight). Being shot down is no ending: the other side withdraws, Razz recovers
 * as usual, and the question comes again. Giving up is a choice: the concession takes the beat's `fail` route.
 */
export interface Decisive {
  /** What the HUD and the journal recommend (from the balance sim: docs/balance.md, "The finale"). */
  rec: string;
  /** The question, the first time. */
  ask: Line[];
  /** The question after Razz was shot down (or the Seam's clock ran out). */
  again: Line[];
  /** What the HUD and journal say while the other side waits for Razz. */
  waiting: string;
  readyReply: Line[];
  waitReply: Line[];
  /** Giving up (taking the beat's `fail` route), its answer and the record it leaves. */
  concede: string;
  concedeReply: Line[];
  concedeLog: string;
}

export interface Beat {
  id: string;
  chapter: number;
  chapterTitle: string;
  title: string;
  contact: string;
  objective: string;
  trigger: Trigger;
  /** Station, wreck or planet for 'station' / 'dock' / 'planet' / 'hive' (for 'escort', where the escorted ship waits). */
  target?: string;
  /** The sector the beat is played in, when it is not ORIGIN REACH (the waypoint leads there by the gates). */
  sector?: number;
  /** Kills needed for 'pirates' (of the ships the beat sends in). */
  amount?: number;
  spawn?: Spawn;
  /** Label given to generic 'pirates' ships sent in by a side episode beat. */
  foe?: string;
  /** How far along the story this is, on the original twelve-beat scale (jump routes open by it). */
  stage: number;
  lines: Line[];
  /** Replies offered once the contact has finished speaking. */
  choices?: Choice[];
  /** Where it goes on success (a 'talk' beat: once the conversation is over). */
  next?: Route;
  /** Where it goes on failure. */
  fail?: Route;
  /** Where it goes when the boss is captured rather than destroyed (default: `next`). */
  captured?: Route;
  /** Seconds of flight time to do it in, counted once the contact has finished. */
  limit?: number;
  /** Being shot down while the mission is under way fails it (on a `decisive` beat: Razz tries again instead). */
  failOnDeath?: boolean;
  /** A fight that decides a branch or an ending: warned, waited for, retried (see Decisive). */
  decisive?: Decisive;
  /** What the HUD says when it fails on its own terms (the clock ran out, the ship you guard was lost). */
  failText?: string;
  /** What it pays on resolving, when not the chapter's usual (storyPay). 0: a second half of a beat that already paid. */
  pay?: number;
  /** The journal's record of how it went. */
  log?: string;
  logFail?: string;
  logCaptured?: string;
  /** An escort's record when Razz left her (or was shot down) and she made her own way. */
  logAlone?: string;
  /** An ending: its title. The story is over once this beat is. */
  ending?: string;
  /** For an ending: the journal's summary of how things stand (its lines, by who holds the shard, the core, the cache). */
  epilogue?: Line[];
  /** For an ending: what the summary adds when Corwin's recorder came out of the hive ('hive:proof'). */
  proof?: Line[];
}

const R_HELIOS = 0;

/**
 * Who joins Razz against the Ashgrave and in Last Stand, and the flags that earn them:
 * Locke says who on the channel ('rally'), and the world sends them in (spawnAllies).
 * `ships`: what each brings.
 */
export interface Ally { id: string; name: string; if: Cond; ships: ('frigate' | 'fighter')[] }
export const ALLIES: Ally[] = [
  { id: 'reyes', name: 'KORREX PATROL (CMDR REYES)', if: 'reyes_honest', ships: ['frigate', 'fighter'] },
  { id: 'reyes_one', name: 'KORREX FIGHTER (OFF THE BOOKS)', if: 'reyes_asked', ships: ['fighter'] },
  { id: 'mara', name: 'LANTERN (MARA JANE)', if: 'mara_run:ok&!sold_out', ships: ['frigate'] },
  { id: 'deacon', name: 'DEACON', if: 'deacon_trust&!tail:fail|deacon_paid&!tail:fail', ships: ['fighter'] },
  { id: 'tallow', name: "TALLOW'S DEN FIGHTER", if: 'tallow_paid', ships: ['fighter', 'fighter'] },
  { id: 'jax', name: "JAX STRAND'S CORSAIR", if: 'jax:trust', ships: ['fighter'] },
];
/** The allies and number of ships a route brings to a capital fight. */
export function storyAllies(flags: ReadonlySet<string>): { allies: Ally[]; count: number } {
  const allies = ALLIES.filter((a) => matches(a.if, (k) => flags.has(k)));
  return { allies, count: allies.reduce((n, a) => n + a.ships.length, 0) };
}

/** Match a choice, line, or ally's condition. */
function matches(cond: Cond, has: (flag: string) => boolean): boolean {
  return cond.split('|').some((alt) => alt.split('&').every((t) => {
    const k = t.trim();
    return k.startsWith('!') ? !has(k.slice(1)) : has(k);
  }));
}

/** Both conditions (each may have alternatives): the alternatives multiplied out, as Cond has no brackets. */
function all(a: Cond, b: Cond): Cond {
  return a.split('|').flatMap((x) => b.split('|').map((y) => `${x}&${y}`)).join('|');
}
/** Halvarn holds the shard (his enforcers took it, or Razz sold it to him); nobody but Razz does; he opened the cache. */
const HAS_SHARD = 'hunted:fail|sold_out';
const NO_SHARD = '!hunted:fail&!sold_out';
const OPENED = all('trench_run:fail', HAS_SHARD);
/** Halvarn took the shard, and it came back to Razz's side from the Ashgrave (wreck or brig). */
const SHARD_BACK = all(HAS_SHARD, 'ashgrave:ok|ashgrave:captured');
/** Halvarn took the shard and kept it: he opened the cache, jumped out with it, or won the double-cross. */
const SHARD_KEPT = all(HAS_SHARD, 'trench_run:fail|ashgrave:fail|end_pawn:ok');
/** SHARD_KEPT without the opened cache. */
const SHARD_HELD = all(HAS_SHARD, 'ashgrave:fail|end_pawn:ok');
/** Razz kept the shard, and the cache core too (never lost at Graxis, or won back from the Ashgrave). */
const NO_SHARD_CORE = all(NO_SHARD, '!cache_lost:fail|ashgrave:ok|ashgrave:captured');
/** Razz kept the shard, but Brightline kept the cache core it took at Graxis: neither opens the cache alone. */
const CORE_LOST = all(`${NO_SHARD}&cache_lost:fail`, 'trench_run:fail|ashgrave:fail');
/** None of ALLIES comes (the same conditions, negated, as alternatives of terms). */
const NO_ALLIES = ['!mara_run:ok&tail:fail', '!mara_run:ok&!deacon_trust&!deacon_paid', 'sold_out&tail:fail', 'sold_out&!deacon_trust&!deacon_paid']
  .map((t) => `!reyes_honest&!reyes_asked&!tallow_paid&!jax:trust&${t}`).join('|');

const CH1 = 'THE INHERITANCE', CH2 = 'OLD DEBTS', CH3 = 'THE OFFICER', CH3B = 'THE BROKER', CH4 = 'THE DISCOVERY', CH5 = 'THE RECKONING';
const CH6 = 'THE LIVING';

const CREW_CALL_GREETING: Line = { if: 'crew', say: 'For the record, also on the line: {crew}. You are all witnesses now. I am sorry about that.' };

export const BEATS: Beat[] = [
  // ---- Chapter 1 --------------------------------------------------------------------------
  {
    id: 'crew_call', chapter: 1, chapterTitle: CH1, title: 'THE ESTATE CALL', contact: 'telk', stage: 0,
    objective: 'Hear the call from the estate.', trigger: 'talk',
    lines: [
      'Ambrose Telk, estate counsel. Is this the crew of courier {fullname} Vann? Please stay on the line.',
      'Corwin Vann died nine days ago. The Korrex report gives the cause as a docking accident.',
      'The estate has sent a small sum and a sealed case. Kindly leave the delivery address off this channel.',
    ],
    choices: [
      { text: 'WE BARELY SPOKE.', reply: ['Corwin supplied the licence number from memory. I assure you the case went where he wanted.', CREW_CALL_GREETING], set: ['cold'] },
      { text: 'I WILL MISS CORWIN.', reply: ['My condolences. There was room on the form for last wishes. I rather wish he had filled it.', CREW_CALL_GREETING], set: ['warm'] },
      { text: 'A DOCKING ACCIDENT?', reply: ['Clamp failure. Two words. I asked Korrex for a third, and they asked where I was calling from.', CREW_CALL_GREETING], set: ['doubt'] },
    ],
    next: 'call',
  },
  {
    id: 'call', chapter: 1, chapterTitle: CH1, title: 'A VOICE FROM THE ESTATE', contact: 'mara', stage: 0,
    objective: "Answer Mara Jane's transmission.", trigger: 'talk',
    lines: [
      "Mara Jane. I flew with Corwin. {fullname}, is it? Press the brass stud on the case. He left a message.",
      { who: 'corwin', rec: true, say: "Kid. If you're hearing this, Telk managed one thing right. Don't open it. Not even on a dare." },
      { who: 'corwin', rec: true, say: "You never opened anything that wasn't yours. That's why it's you. Sorry it's a box and not me." },
      { if: 'cold', say: "Years without a word, Telk tells me. There's the voice you missed." },
      { if: 'warm', say: 'Telk said you took it hard. Take a minute. I needed one the first time.' },
      { if: 'doubt', say: "Telk says you questioned the report. First sensible thing I've heard all morning." },
      "There's an old birthday card under the strap. A little ship on it, one fin drawn bent. I never asked.",
      "There's a locked shard in there. He made me sign for it every watch. You get to take it home.",
      "Korrex says a clamp failed. Which one? He made us log all four. Nobody there will give me a number.",
    ],
    choices: [
      { text: 'WHO ARE YOU TO CORWIN?', reply: [
        { if: 'cold', say: "His co-pilot. Six years in the next seat. Funny to have to introduce myself now." },
        { if: 'warm', say: "His co-pilot for six years. I still pour two coffees on the early watch. Don't make anything of it." },
        { if: '!cold&!warm', say: "His co-pilot for six years. I could land at Korrex in the dark, and guess who taught me. Keep asking questions." },
      ] },
      { text: "WHAT'S ON THE SHARD?", reply: ["All I ever saw was the lock. Old smuggler's cipher. Corwin could read it upside down.", "A smuggler's lock wants a smuggler. I know one Corwin used to fly with."] },
      { if: 'suspicious', text: 'TELK WAS HIDING SOMETHING.', reply: ['When I asked Telk for a copy of the report, he wanted to meet me in a laundry.', "I'll deal with Telk. Try to keep track of the one thing Corwin asked you to carry."] },
      { if: '!suspicious', text: "I DELIVER. THAT'S THE WHOLE JOB.", reply: ["Believe me, I'd have picked somebody else. Corwin put your name on the case.", "So do the job. Keep it sealed and hear me out."] },
    ],
    next: 'deacon_meet',
  },
  {
    id: 'deacon_meet', chapter: 1, chapterTitle: CH1, title: "THE ONLY MAN WHO'LL TALK", contact: 'mara', stage: 1,
    objective: 'Fly to TradingPost Alpha to meet Deacon.', trigger: 'station', target: 'TRADINGPOST ALPHA',
    lines: [
      "TradingPost Alpha. Ask for Deacon. He and Corwin smuggled cargo together before I signed on.",
      "The others hung up when I mentioned Corwin. Deacon said to send the courier over. He'd pull up a chair.",
      "He's the only man who'll talk, and the only one left who knows what that shard unlocks.",
    ],
    choices: [
      { text: 'WHY WOULD DEACON HELP ME?', reply: ['Corwin saved his life twice. If his memory gives out, say the words \'Korrex run\' and let him sweat.'], set: ['knows_korrex'] },
      { text: 'ANY ADVICE?', reply: ["This channel's scrambled. Deacon's won't be, so don't say 'shard' on it. And check his chairs for price tags."] },
    ],
    next: 'deacon_price',
  },

  // ---- Chapter 2 --------------------------------------------------------------------------
  {
    id: 'deacon_price', chapter: 2, chapterTitle: CH2, title: "DEACON'S PRICE", contact: 'deacon', stage: 2,
    objective: 'Hear Deacon out over the channel.', trigger: 'talk',
    lines: [
      "Corwin's kin, asking questions. That's how people end up as debris.",
      'Corwin is... was. Was a careful man, until the last run. He hauled sealed cargo for someone dangerous.',
      "That thing in your case is the only key to his manifest. Somebody else wants it, and they won't ask nicely.",
      "I don't stick my neck out for strangers, Razz. Give me a reason.",
    ],
    choices: [
      { if: 'knows_korrex', text: 'REMEMBER THE KORREX RUN?', reply: ['...Low blow, kid. He hauled me out of that wreck with his own two hands.', 'Alright. For Corwin.'], set: ['deacon_trust'], log: 'REMINDED DEACON OF THE KORREX RUN.' },
      { if: '!knows_korrex', text: 'CORWIN WOULD HAVE HELPED YOU.', reply: ["He would have. He did, more than once. Don't make me feel it.", 'Alright. For Corwin.'], set: ['deacon_trust'], log: "APPEALED TO DEACON FOR CORWIN'S SAKE." },
      { text: 'TALK, OR THE COMBINE HEARS.', reply: ["...You're colder than he ever was.", "Fine. You'll get your help. And I'll remember how I got asked."], set: ['deacon_threat'], log: 'THREATENED TO SELL DEACON OUT.' },
      { text: "WHAT'S IN IT FOR ME?", reply: ["Ha. Corwin's kin after all. Here's an advance on the trouble. Spend it before it spends you."], credits: 300, set: ['deacon_paid'], log: 'TOOK AN ADVANCE FROM DEACON.' },
    ],
    next: 'tail',
  },
  {
    id: 'tail', chapter: 2, chapterTitle: CH2, title: 'SHAKE THE TAIL', contact: 'deacon', stage: 3,
    objective: 'Destroy the ship shadowing you before it reports in.', trigger: 'pirates', amount: 1, spawn: 'tail',
    limit: 100, failOnDeath: true, failText: 'THE SHADOW GOT AWAY',
    lines: [
      "So much for nobody following you. A ship's shadowing the trade lane, and it picked you up at my door.",
      "If it reports in, we're both finished. Burn it out of the sky. You've got about a minute and a half.",
      { if: 'hull:fighter', say: 'Good thing you fly something with teeth.' },
      { if: 'hull:transport', say: 'In that brick? Turn early and shoot straight.' },
      { if: 'hull:shuttle', say: "In a shuttle? Then don't let it get its nose round. Stay on its tail." },
      { if: 'hull:warship', say: 'In a warship? Then this will be short. Just catch it before it jumps.' },
    ],
    choices: [
      { text: "WHO'S FLYING IT?", reply: ['No transponder, no colors. That means money, not pirates. Brightline money, if I had to bet.'] },
      { text: 'CONSIDER IT DONE.', reply: ["Good. Don't let it run. Once it jumps, my face is on a Combine desk."] },
    ],
    next: 'jax_intro', fail: 'deacon_burned',
    log: 'BURNED THE TAIL BEFORE IT REPORTED IN.', logFail: 'THE TAIL GOT AWAY. DEACON WAS EXPOSED AND FLED.',
  },
  {
    id: 'jax_intro', chapter: 2, chapterTitle: CH2, title: 'THE CORSAIR', contact: 'jax', stage: 3,
    objective: 'Hear Captain Jax Strand out.', trigger: 'talk',
    lines: [
      'Well, well. That was my tail, courier. I spent three days stalking it, and you swatted it in ninety seconds.',
      'Captain Jax Strand, Sunbreaker corsair. I hunt Brightline. Whoever flew that wreck was one of theirs.',
      { if: 'crew', say: "Your crew is grinning, {fullname}. I like them already. Don't tell them I said so." },
      'That was four thousand credits of bounty you just burned. You owe me a drink. At least a drink.',
    ],
    choices: [
      { text: 'WANT TO FLY TOGETHER?', reply: ["Together? Careful, {fullname}. I'm unreliable, and I say so up front. Ask anyone.", 'Ask me again when nobody is shooting.'], set: ['met_jax'], lean: 'jax' },
      { text: 'WHO PAID FOR THE TAIL?', reply: ['Brightline. They never sign for it, but they always pay. That ship had engines worth more than yours.', 'I hunt them for the bounty and for spite. Mostly spite. Find me at Sunbreaker Den. Mother Tallow keeps my tab.'], set: ['met_jax'] },
    ],
    next: 'manifest_lead',
  },
  {
    id: 'manifest_lead', chapter: 2, chapterTitle: CH2, title: 'THE IMPOUNDED MANIFEST', contact: 'deacon', stage: 4,
    objective: 'Take the trail to Outpost Korrex.', trigger: 'station', target: 'OUTPOST KORREX',
    lines: [
      "Alright, you've earned it. The Navy impounded Corwin's last manifest before he died.",
      'Only Commander Reyes at Outpost Korrex can pull it. Fair warning: Reyes hates smugglers.',
      "Dock at Korrex and I'll send jump codes for the Ember Reach gate. Not before. Call it insurance.",
      'Before you ask: I was nowhere near Korrex the night Corwin died. Here. He sent me this, years back.',
      "'Deke. Korrex run again, past where I hauled you out. The gate hummed the whole way through. They all do now.'",
      "'Nobody else hears it. Maybe I'm getting old. Still haven't called the kid. Pour one for me. The cheap stuff.'",
      { if: 'deacon_threat', say: 'And kid? Next time you threaten me, do it to my face. Corwin always did.' },
      { if: 'deacon_trust', say: 'Corwin would have been glad it was you. He never said things like that, so I am saying it for him.' },
    ],
    choices: [
      { text: 'WILL REYES ARREST ME?', reply: ["Not if you're polite and your hold is clean. Dump anything you wouldn't want scanned."] },
      { text: 'YOU COMING WITH ME?', reply: ["To a Navy outpost? I'd rather kiss a reactor. You're on your own, kid."] },
    ],
    next: 'reyes',
  },
  {
    id: 'deacon_burned', chapter: 2, chapterTitle: CH2, title: 'BURNED', contact: 'deacon', stage: 4,
    objective: 'Find the data broker at Sunbreaker Den.', trigger: 'station', target: 'SUNBREAKER DEN',
    lines: [
      "That tail made it home. They've got my face, my ship and my berth. I'm gone, kid.",
      { if: 'deacon_threat', say: 'Funny. You threatened to sell me out, and somebody beat you to it.' },
      "Reyes won't touch you now you've been seen with me. The manifest will have to come in the back door.",
      'Mother Tallow, at Sunbreaker Den. She buys everything and sells it back worse. Watch your purse.',
      'One more thing. I was nowhere near Korrex the night Corwin died. Remember that. He sent me this, years back.',
      "'Deke. Korrex run again, past where I hauled you out. The gate hummed the whole way through. They all do now.'",
      "'Nobody else hears it. Maybe I'm getting old. Still haven't called the kid. Pour one for me. The cheap stuff.'",
    ],
    choices: [
      { text: "I'M SORRY, DEACON.", reply: ["Don't be. I've run before. I'm good at it.", "Stay alive. Corwin would want that, and I'd hate to agree with him."] },
      { text: 'WHERE WILL YOU GO?', reply: ["If I told you, it wouldn't be a hiding place."] },
    ],
    next: 'broker',
  },

  // ---- Chapter 3: Commander Reyes, or the back door ---------------------------------------
  {
    id: 'reyes', chapter: 3, chapterTitle: CH3, title: "REYES' TERMS", contact: 'reyes', stage: 5,
    objective: 'Convince Commander Reyes to release the file.', trigger: 'talk',
    lines: [
      "Corwin Vann's file. Classified over my head, and I resent that. I have read it twice.",
      "The seal is a Guard liaison's. The money behind it is Brightline's. Thirty years in uniform, and I never saw that.",
      "The Korrex docking log, that night. Corwin's ship at berth nine. At berth ten, a freighter registered to Deacon.",
      "Your record puts you at TradingPost Alpha, Deacon's port. Whatever he told you about that night: berth ten.",
      { if: 'race:helios', say: "You're Helios, courier. Then you know what the Guard does with a problem it cannot sell." },
      "So you're the kin. Tell me why a courier should be handed that file. Honestly, if you can.",
    ],
    choices: [
      { text: 'I WANT JUSTICE FOR CORWIN.', reply: ["Justice is what I'm paid for. An honest answer. That's rare in this office.", "Fragment: coordinates near Graxis. Your NAVY CLEARANCE is stamped; Glasswake will open its dock.", 'If anyone told you a different story about that night, ask them why. Politely, if you can.'], standing: [R_HELIOS, 5], set: ['reyes_honest'], log: 'TOLD COMMANDER REYES THE TRUTH.' },
      { text: 'I CAN MAKE IT WORTH YOUR WHILE.', reply: ['Bribing a Hegemony officer is a crime, courier.', '...Leave it on the console. Fragment: Graxis. NAVY CLEARANCE logged. We never spoke.', "The berth log you got for free. Some things I won't sell."], credits: -500, standing: [R_HELIOS, -3], set: ['reyes_bribed'], log: 'BRIBED COMMANDER REYES (500 CR).' },
      { text: 'WHAT WILL YOU DO ABOUT IT?', reply: ['File a complaint against my own service, and watch it vanish. I used to think Navy seals meant something.', "Fragment: Graxis. Your NAVY CLEARANCE is logged. Somebody should look, and it can't be me.", "And the berth log: Deacon beside Corwin. I won't draw your conclusion for you."], set: ['reyes_asked'], log: 'LEARNED THE COMBINE BURIED THE FILE.' },
    ],
    next: 'glasswake',
  },
  {
    id: 'broker', chapter: 3, chapterTitle: CH3B, title: 'MOTHER TALLOW', contact: 'tallow', stage: 5,
    objective: 'Deal with Mother Tallow for the manifest.', trigger: 'talk',
    lines: [
      "Corwin Vann's little courier. Sit, dear. I kept you waiting long enough to be sure of you.",
      'I have his manifest. Guard wax on the seal, Brightline money under it. Wax melts. Codes, back doors: all for sale.',
      "A free sample, family. A berth clerk drinks here. Corwin's ship, that night, and Deacon's right beside it.",
      'He told you he was nowhere near Korrex? Family is told all sorts, dear. It costs less than the truth.',
      'The Hegemony watches who drinks at my den, mind. Doing business here will cost you with them.',
      { if: 'tail:fail', say: "That's Captain Jax Strand in the corner, dear. Sunbreaker corsair. He hunts Brightline and owes me six rounds." },
      { if: 'tail:fail', say: "He says that tail was worth four thousand to him, and you let it fly home. He's sulking into my good rum." },
    ],
    choices: [
      { text: 'NAME YOUR PRICE.', reply: ["Six hundred, and a little of the Hegemony's goodwill. Pleasure doing business, dear.", 'That buys the manifest, a NAVY CLEARANCE through my back door, and the JUMP CODES for Ember Reach.', "The fragment points at Graxis. Don't say where you bought it."], credits: -600, standing: [R_HELIOS, -5], set: ['tallow_paid', 'met_jax'], log: 'BOUGHT THE MANIFEST FROM MOTHER TALLOW.' },
      { text: "PUT IT ON CORWIN'S TAB.", reply: ["Corwin's tab died with him. You'll carry it, then, dear.", 'Same goods: the NAVY CLEARANCE, the JUMP CODES, and a fragment pointing at Graxis.', "And one day soon, I'll call in what you owe me."], standing: [R_HELIOS, -10], set: ['tallow_debt', 'met_jax'], log: 'OWE MOTHER TALLOW A FAVOUR.' },
      { if: 'tail:fail', text: 'THE DRINK IS ON ME, CAPTAIN.', reply: ["Ha! He heard that, dear. He says: 'Pay in person, courier. I'm unreliable, but I'm very punctual about drinks.'", 'I put you both on credit. NAVY CLEARANCE, JUMP CODES, a fragment pointing at Graxis. And my favour, later.'], standing: [R_HELIOS, -10], set: ['tallow_debt', 'met_jax'], lean: 'jax', log: 'OWE MOTHER TALLOW A FAVOUR.' },
    ],
    next: 'glasswake',
  },

  {
    id: 'glasswake', chapter: 3, chapterTitle: CH3, title: 'THE GLASSWAKE ARCHIVE', contact: 'locke', stage: 5,
    objective: 'Visit Glasswake Archive.', trigger: 'station', target: 'GLASSWAKE ARCHIVE',
    lines: [
      "Dr Sena Locke, Research Station Helix. I read old signals for a living, and Corwin Vann's file just reached me.",
      { if: 'reyes:ok', say: 'Commander Reyes sent it. He said nobody in uniform could be seen reading it a third time.' },
      { if: 'broker:ok', say: 'Mother Tallow sold it to me. She called me dear and charged me double. I think that was affection.' },
      "It lists a deposit Corwin made at Glasswake Archive, in Origin Reach. Sealed, for his kin. That's you!",
      "Glasswake won't open its dock without NAVY CLEARANCE. You have it now, so go. I'm thrilled and terrified.",
      "Mara Jane called too. She said to tell you to fly straight. Twice. From her, I gather that's practically a hug.",
    ],
    choices: [
      { text: 'WHAT DID CORWIN LEAVE?', reply: ['The index says eleven years of entries, one a month, all sealed. Nobody keeps a habit that long by accident.', "I don't know what's in it. I want to know so badly it's unprofessional."] },
      { text: 'WHO KEEPS THE ARCHIVE?', reply: ['A Deep Cantor called Ninefold. Kaelos. It logs everything and sings each deposit back exactly once.', 'So listen the first time. And be polite. It logs that too.'] },
    ],
    next: 'archivist',
  },

  // ---- Chapter 4 --------------------------------------------------------------------------
  {
    id: 'archivist', chapter: 4, chapterTitle: CH4, title: 'THE ARCHIVIST', contact: 'locke', stage: 6,
    objective: 'Bring the fragment to Research Station Helix.', trigger: 'station', target: 'RESEARCH STATION HELIX',
    lines: [
      "The fragment is mostly read, and Corwin's readings fit it like a glove. Bring me the original. Hurry.",
      { if: 'tail:fail', say: "Tallow says the tail you lost made its report. Brightline knows your face. Mind your back." },
      "I won't say it down an open channel. Come to Helix and I'll say it to your face. It's rather large.",
      "I haven't slept since Glasswake. This is wonderful. Terrible, but wonderful. Mostly terrible.",
    ],
    choices: [
      { text: 'WHAT DID YOU FIND?', reply: ["Not on this channel! Corwin's counts and your fragment agree. They agree so well that I'm frightened."] },
      { text: 'CAN I TRUST YOU?', reply: ['You can trust that the Combine wants this buried, and I want it understood. Those are not the same.'] },
    ],
    next: 'graxis_run',
  },
  {
    id: 'graxis_run', chapter: 4, chapterTitle: CH4, title: 'THE RACE TO GRAXIS', contact: 'locke', stage: 7,
    objective: 'Reach Graxis before the Combine survey ship does.', trigger: 'planet', target: 'GRAXIS',
    // (A race across the sector: its clock spreads with the layout, so the run is as tight as it was.)
    limit: 180 * SPREAD, failText: 'THE COMBINE REACHED GRAXIS FIRST',
    lines: [
      "Right! The gates throw off a haze, and we've been reading the sun through smoke! That's the dimming!",
      "No, wrong way round! The sun really dims. Gates don't leak, they take. Every crossing is drawn from a star.",
      "Ninefold's notes and Corwin's counts agree to the decimal. The gates are eating the sun. Someone buried that.",
      "And the fragment gives a place: a cache in the cloud tops of the gas giant Graxis. Corwin found it first.",
      "The Combine just launched a survey ship. They're racing you there, Razz. Warp if you have to.",
    ],
    choices: [
      { text: 'WHAT KIND OF CACHE?', reply: ['Pre-collapse: the Iskel, who built the gates. Their name is all we have. Somebody will kill for it.'] },
      { text: 'ON MY WAY.', reply: ['Watch the cloud tops. The sensors there lie when the storms are up.'] },
    ],
    next: 'cache_found', fail: 'cache_lost',
    log: "REACHED CORWIN'S CACHE AT GRAXIS FIRST.", logFail: 'THE COMBINE REACHED GRAXIS FIRST.',
  },
  {
    id: 'cache_found', chapter: 4, chapterTitle: CH4, title: "CORWIN'S CACHE", contact: 'locke', stage: 7,
    objective: "Hear Dr. Locke's findings.", trigger: 'talk',
    lines: [
      "You beat them there! The cache is real, Razz. Iskel work, pre-collapse, older than any record I have.",
      "Corwin's beacon is still on it. Scratched on the housing: a little ship with one bent fin.",
      'The survey ship turned back. The shard is the only key, so the vault stays shut while you hold it.',
      "Which makes you the most valuable person in this sector. I'm sorry. I don't think that's a compliment.",
      "Next, Ember Reach. A Morvak crew is stripping the Hollow Queen, and I'm told they know why it died.",
    ],
    choices: [
      { text: 'WHAT DID CORWIN WANT WITH IT?', reply: ['To give it away, I think. His last ping to my array was a public archive request.'] },
      { text: "WHAT'S IT WORTH?", reply: ['To science, everything. To the Combine, a monopoly on jump drives for a century.'] },
    ],
    next: 'wreck',
  },
  {
    id: 'cache_lost', chapter: 4, chapterTitle: CH4, title: 'THE HAULER', contact: 'locke', stage: 7,
    objective: 'Stop the Combine hauler before it jumps out with the core.', trigger: 'pirates', amount: 1, spawn: 'hauler',
    limit: 120, failOnDeath: true, failText: 'THE HAULER JUMPED OUT',
    lines: [
      "Their survey ship beat you there. They've cut the cache's core loose and loaded it on a hauler.",
      "It's coming your way, and it means to jump out with the core. Stop it, Razz. Please.",
      "That core is the cache's memory, and the only copy. Without it the vault is a dead stone.",
    ],
    choices: [
      { text: 'WHAT IS IN THE CORE?', reply: ['Iskel records. The gate-builders, in their own hand. Lose the core and we lose the only copy.'] },
      { text: 'HOW BIG IS THIS HAULER?', reply: ['A Combine freighter. Armoured, armed and in a hurry. Aim for the engines. Or all of it.'] },
    ],
    next: 'wreck', fail: 'wreck',
    log: 'TOOK THE CACHE CORE BACK FROM THE COMBINE HAULER.', logFail: 'THE COMBINE GOT THE CACHE CORE AWAY.',
  },

  {
    id: 'wreck', chapter: 4, chapterTitle: CH4, title: 'THE HOLLOW QUEEN', contact: 'tallow', stage: 7,
    objective: 'Approach the Hollow Queen in Ember Reach.', trigger: 'station', target: 'HOLLOW QUEEN', sector: 1,
    lines: [
      { if: '!broker:ok', say: "Mother Tallow, Sunbreaker Den. We've not met, dear, but Jax says you owe him a drink." },
      "Locke wants you at the Hollow Queen, dear. The Morvak stripping her owe me, so I've patched their boss in.",
      { if: 'cache_lost:fail', say: "And the Combine took the cache core, I hear. Crying won't fix it, dear. Salvage might." },
      { if: 'cache_lost:ok', say: "And you took the core back off a Combine hauler, I hear. I'd have charged them for it, dear." },
      '"ORM TCHAKK, boss of the Third Spanner! The Queen was the Morvak ship to fly without gates. She did not."',
      '"Fifteen years we strip her! Wreck Barons wave claims at us. We wave back. Paper never shot anybody."',
      '"Fly in close and I hand you a BOARDING CLAMP. Free! A philosopher can afford one free thing a decade."',
      "Free, he says. Count your fingers after, dear. And your hull plates.",
    ],
    choices: [
      { text: 'WHAT WAS THE SHIP FOR?', reply: [
        '"No toll, no queue! Morvak sums on a tablecloth: a hull that drinks a star itself, no gate between."',
        '"Brave idea! Same brave idea as a man jumping off a roof to learn about the ground."',
      ] },
      { text: 'WHAT WENT WRONG?', reply: [
        '"Everything, friend! The drive pulled on the sun, and the sun pulled back. She split like a dropped plate."',
        '"A hull is not a gate, and optimism is not armour. Put that on my tomb. Spelled right."',
        "He has that on three tombs already, dear. Morvak wisdom is cheap. Morvak salvage isn't.",
      ] },
    ],
    next: 'hive_call',
  },

  // ---- Chapter 4, the detour: the hive under LUMEN SHARD (optional; docs/planet-plan.md 4.3) ------
  {
    id: 'hive_call', chapter: 4, chapterTitle: CH4, title: 'THE FIRST PING', contact: 'locke', stage: 7,
    objective: "Hear Dr. Locke out about Corwin's first ping.", trigger: 'talk',
    lines: [
      { if: 'wreck:ok', say: "You're at the Queen! Orm says your BOARDING CLAMP is fitted. He asked me to say it was free. Twice." },
      { if: 'cache_lost:ok', say: "I've had your core put back in its cradle at Graxis. The vault is whole again, and shut." },
      'Now, before the Combine moves again: I went back through my array. Corwin pinged it twice before he died.',
      "The first came three days before Graxis, from LUMEN SHARD in the Azure Spur. From the ground.",
      "Nobody lives on the Shard. Something nests there now, and Corwin left something of his under it.",
      { if: 'recorder', say: "...You've already been down there? And you came back out with his recorder. Play it for me." },
    ],
    choices: [
      { if: 'recorder', text: "I ALREADY WENT DOWN. LISTEN.", reply: ["Patching it through to my array now."], go: 'hive_found' },
      { if: '!recorder', text: "I'LL GO DOWN.", reply: ["Thank you. LUMEN SHARD, in the Azure Spur. But not blind: let me pull the Kaelos survey's sky readings first."], go: 'hive_descent', log: "WENT DOWN TO LUMEN SHARD AFTER CORWIN'S FIRST PING." },
      { if: '!recorder', text: "WHAT'S DOWN THERE?", reply: ['Let me show you what the Kaelos survey saw.'], go: 'hive_wings' },
      { if: '!recorder', text: 'NOT NOW.', reply: ['Then it waits. It has waited this long already.'], set: ['hive:skipped'], go: 'offer', log: "LEFT CORWIN'S FIRST PING FOR ANOTHER DAY." },
    ],
    next: 'offer',
  },
  {
    id: 'hive_wings', chapter: 4, chapterTitle: CH4, title: 'SOMETHING WITH WINGS', contact: 'locke', stage: 7,
    objective: 'Decide whether to go down to LUMEN SHARD.', trigger: 'talk',
    lines: [
      'A Kaelos survey drone went down to the Shard last month. This is its last frame.',
      "Wings. Something with wings, under the cloud, the size of your ship. It took the drone in one pass.",
      "There's a cave under the violet flats, and a pre-collapse waystone in it. The hive has grown around both.",
      "Corwin landed there anyway. He was like that.",
    ],
    choices: [
      { text: "I'LL GO DOWN.", reply: ["Of course you will. You're his kin. LUMEN SHARD, Azure Spur. Let me pull the survey's sky readings first."], go: 'hive_descent', log: "WENT DOWN TO LUMEN SHARD AFTER CORWIN'S FIRST PING." },
      { text: 'NOT NOW.', reply: ["I don't blame you. The Shard isn't going anywhere. Neither, I think, is what's under it."], set: ['hive:skipped'], go: 'offer', log: "LEFT CORWIN'S FIRST PING FOR ANOTHER DAY." },
    ],
    next: 'offer',
  },
  {
    id: 'hive_descent', chapter: 4, chapterTitle: CH4, title: 'CLEAR THE SKY', contact: 'locke', stage: 7, sector: 2,
    objective: 'Fly down to LUMEN SHARD and bring down the broodmother over the hive.', trigger: 'pirates', amount: 1, spawn: 'brood',
    target: 'LUMEN SHARD', failOnDeath: true, failText: 'SHOT DOWN OVER LUMEN SHARD',
    lines: [
      "Corwin's ping came from a cave mouth on the Shard's violet flats. The sky over it belongs to the bugs.",
      "Something big nests above the cave. Until it's down, nobody lands there. Not you, not anyone.",
      "I'll be on the channel the whole way down. Talking, probably. It helps me. I hope it helps you.",
    ],
    choices: [
      { text: 'HOW DO I GET DOWN?', reply: ["Fly into the Shard's atmosphere and ride the cloud down. The cave mouth will be on your scope."] },
      { text: 'ANY ADVICE?', reply: ['Keep moving. Kaelos telemetry says the small ones bite through shields.'] },
    ],
    next: [{ if: 'recorder', to: 'hive_found' }, { to: 'hive_cave' }], fail: 'hive_lost',
    log: 'CLEARED THE SKY OVER THE HIVE ON LUMEN SHARD.', logFail: 'SHOT DOWN IN THE SKY OVER LUMEN SHARD.',
  },
  {
    id: 'hive_cave', chapter: 4, chapterTitle: CH4, title: 'WHAT CORWIN LEFT', contact: 'locke', stage: 7, sector: 2,
    objective: 'Land at the hive on LUMEN SHARD, go in on foot and find what Corwin left.', trigger: 'hive', target: 'LUMEN SHARD',
    failOnDeath: true, failText: 'SHOT DOWN OVER THE HIVE',
    lines: [
      "The sky's quiet. Set down at the cave mouth and go in on foot. Take a lamp. Take two.",
      "His ping came from deep inside. Whatever he left, the hive has grown over it.",
      "I'll stay on the channel. If it goes quiet down there, that's the rock, not me. Probably.",
    ],
    choices: [
      { text: 'WHAT AM I LOOKING FOR?', reply: ["His flight recorder, if he was the man I think. Corwin never went anywhere without a record."] },
      { text: "WHAT IF I DON'T COME OUT?", reply: ["Then you come to in orbit with a headache, and you go back in. Corwin's things are patient."] },
    ],
    next: 'hive_found', fail: 'hive_lost',
    log: "CUT CORWIN'S RECORDER OUT OF THE HIVE ON LUMEN SHARD.", logFail: 'SHOT DOWN OVER THE HIVE BEFORE FINDING WHAT CORWIN LEFT.',
  },
  {
    id: 'hive_found', chapter: 4, chapterTitle: CH4, title: "CORWIN'S RECORDER", contact: 'locke', stage: 7,
    objective: "Hear what Corwin's recorder says.", trigger: 'talk',
    lines: [
      "It's his flight recorder. The resin kept it dry. Give me a moment with the audio... there.",
      "'Vann, logging. Waystone under the hive, pre-collapse, same make as the gates. Points at Graxis. Of course.'",
      "'Lifted a Brightline packet at Thalassa. Halvarn's seal, one line: Vann. No witnesses. Nice to be noticed.'",
      "'A hired pilot has the job, paid in full to a smuggler's account. Don't ask me whose. Somebody finish it for me.'",
      "A hired pilot, a smuggler's account, and a man named Halvarn who signed it. That is proof, Razz.",
    ],
    choices: [
      { text: 'WHO IS HALVARN?', reply: ["Brightline's fixer. The one who signs what nobody else will. I expect you'll hear from him."], set: ['hive:proof'] },
      { text: 'SEND IT TO EVERY NEWS FEED.', reply: ["Not yet. Proof is worth most while they don't know you have it. I'll keep copies."], set: ['hive:proof', 'proof:copies'] },
      { text: 'PLAY HIS VOICE AGAIN.', reply: ["'...somebody finish it for me.' He sounds tired. And very sure. That was always Corwin."], set: ['hive:proof'] },
    ],
    next: 'hive_mara',
    log: "CORWIN'S RECORDER: THE COMBINE ORDERED HIS DEATH, UNDER HALVARN'S SEAL.",
  },
  {
    id: 'hive_mara', chapter: 4, chapterTitle: CH4, title: 'HIS VOICE', contact: 'mara', stage: 7,
    objective: 'Hear Mara out.', trigger: 'talk',
    lines: [
      "Razz, it's Mara. Locke patched me in. That was his voice. I'd stopped expecting to hear it.",
      { if: 'cold', say: "You never heard him like that, did you? Tired, and stubborn, and right. That was Corwin." },
      "Keep that recorder close. Whoever signed that order will know by now that you have it.",
      "Paid in full, to a smuggler's account. And Deacon swore to you he was nowhere near Korrex that night.",
      "His freighter was berthed right beside Corwin's. Lie, log, payment. I'm done guessing. It was Deacon.",
      { if: 'side:korrex', say: "And Ida Pell says he paid the whole night shift to forget. That isn't grief, Razz. That's cleanup." },
      "Six years in the next seat, and I... Sorry. Give me a second. I'm fine. I'm always fine.",
    ],
    choices: [
      { text: "I'M HERE. TAKE YOUR TIME.", reply: ["I know. That helps more than I'll admit. Corwin trusted you with the shard. I can trust you with his voice."], lean: 'mara' },
      { text: 'HALVARN IS GOING TO PAY.', reply: ["Make it cost him, Razz. Just don't let it cost you what it cost Corwin."] },
      { text: 'DEACON DID THIS.', reply: ["Yes. I wish I could say you were wrong. We find him, and we'll hear it from him. Together."], set: ['blame_deacon'] },
      { text: 'NOT DEACON.', reply: ["Then why lie about that night? Tell me, and I'll listen. I'd like to be wrong about him. I'd like that a lot."], set: ['defend_deacon'] },
    ],
    next: 'offer',
  },
  {
    id: 'hive_lost', chapter: 4, chapterTitle: CH4, title: 'THE HIVE KEEPS IT', contact: 'locke', stage: 7,
    objective: "Hear Dr. Locke out.", trigger: 'talk',
    lines: [
      { if: 'hive_descent:fail', say: "Razz? Your beacon's up. The Shard's sky took you down before you ever reached the cave." },
      { if: 'hive_cave:fail', say: "Razz? Your beacon's up. They brought you down right over the cave mouth." },
      "You're alive. That's the part that matters. The rest can wait for a better day.",
      "The hive keeps what Corwin left, for now. And something tells me the Combine won't wait for us to try again.",
    ],
    choices: [
      { text: 'I WAS CLOSE.', reply: ['Close counts for nothing with bugs. Or with the Combine. Patch your ship.'], set: ['hive:fail'] },
      { text: "IT'S STILL DOWN THERE.", reply: ["And it will keep. Corwin built it to wait. The Combine's people won't."], set: ['hive:fail'] },
    ],
    next: 'offer',
  },

  // ---- Chapter 5 --------------------------------------------------------------------------
  {
    id: 'offer', chapter: 5, chapterTitle: CH5, title: "HALVARN'S OFFER", contact: 'halvarn', stage: 8,
    objective: "Hear Halvarn's offer.", trigger: 'talk',
    lines: [
      'My name is Halvarn. I work for the Brightline Combine,',
      'where I attend to the matters that nobody else there cares to sign.',
      'You have been busy these past weeks, Razz, and I have read every page of it.',
      'I thought it time the two of us spoke directly, and not through ships.',
      { say: "Brightline. You're the people who've had somebody behind me ever since I left Kestrel Haven.", who: 'razz' },
      "We are. I'd apologise for it, but I gave the instructions myself.",
      "Hear me out regardless. I'm told it costs a courier nothing to listen.",
      { if: 'cache_lost:fail', say: 'Let us begin with where we stand.' },
      { if: 'cache_lost:fail', say: "My people hold the core of your uncle's cache. You watched the hauler leave with it." },
      { if: 'cache_lost:fail', say: 'All it lacks is the key, and you are carrying the key.' },
      { if: '!cache_lost:fail', say: 'Let us begin with business.' },
      { if: '!cache_lost:fail', say: 'You carry a data shard that belonged to your uncle. I should like to buy it, and your silence with it,' },
      { if: '!cache_lost:fail', say: 'for a sum generous enough to embarrass us both.' },
      { if: 'hive:proof', say: 'I know, too, that you have been digging where it bites.' },
      { if: 'hive:proof', say: 'A flight recorder, cut out of a hive on Lumen Shard. The Kaelos log everything they see,' },
      { if: 'hive:proof', say: 'and a log can be read by anyone who pays the reading fee. Corwin did love to keep a record.' },
      'You may have wondered how the Combine knew where that case had gone',
      'before you had so much as carried it in from your hatch. Ambrose Telk told us.',
      "He sold me your uncle's will and your address in one afternoon. He was frightened, and I was prompt.",
      { if: 'trusting', say: 'You thanked him, I believe. He mentioned it, and it seemed to trouble him.' },
      { if: 'trusting', say: "Don't think too badly of the man. He was frightened, and he had a price." },
      { if: 'trusting', say: 'So have most of us, once somebody takes the trouble to find out what it is.' },
      { if: 'suspicious', say: 'You told him he seemed nervous. He mentioned that as well, at some length.' },
      { if: 'suspicious', say: 'You were right to doubt him, and it changed nothing at all.' },
      { if: 'suspicious', say: 'I find that is the usual reward for being right.' },
      'Now let me tell you why I want it. I think you are owed a reason,',
      'and your uncle never let me finish giving him one.',
      'You know by now what the gates feed on. The Helios sun is failing, and it fails faster every year we fly.',
      'The Guard knows it too, and the Guard has a plan. I have read it.',
      'It moves the inner worlds, and it leaves the outer ones to the dark.',
      "I was born on one of the outer ones, a place called Orrin's Rest. My sister lives there still.",
      'Every evening she lights a lamp on the quay, as our mother did, for ships that stopped calling years ago.',
      "In the Guard's plan, Orrin's Rest is one line in an appendix.",
      'What lies behind that vault is a way out that needs no gate.',
      'Your uncle meant to give it to everyone, all at once. Think what follows from that.',
      "Every yard in the Reach begins building a drive it doesn't understand. You've seen the Hollow Queen.",
      'Every captain with a family runs the gates day and night to get clear ahead of his neighbour,',
      'and the sun goes all the sooner for it. The panic would kill more people than the dark ever will.',
      'One hand on the way out keeps it orderly.',
      'Somebody has to decide who boards, and in what order. I volunteered.',
      'I put all of this to Corwin, and I made him the same offer. He refused me.',
      'You know how that ended for him. I would much prefer a different ending for you.',
    ],
    choices: [
      { text: 'NAME A NUMBER.', reply: [
        'Twenty thousand credits when the shard is in my hand.',
        'Five thousand the moment you agree, as a courtesy, before you have done anything at all.',
        'Brightline pays well for quiet. It has always come cheaper than a panic.',
      ], go: 'offer_terms' },
      { text: 'YOU KILLED HIM.', reply: [
        { if: '!hive:proof', say: 'I offered him a fortune, Razz, and more than once.' },
        { if: '!hive:proof', say: 'He chose a docking clamp at Korrex instead. Choices have weight.' },
        { if: '!hive:proof', say: 'I see you have made yours. A pity.' },
        { if: 'hive:proof', say: 'Signed and sealed, yes. You have heard the order read out in his own voice,' },
        { if: 'hive:proof', say: "so I shan't insult you by denying it. Then you know, too, that I do not leave witnesses." },
        { if: 'hive:proof', say: 'You have just told me that you are one. A pity.' },
      ], go: 'jax_warning', log: 'REFUSED HALVARN.' },
      { text: 'GO TO HELL, HALVARN.', reply: [
        'Then I shall meet you there, and sooner than you would like.',
        'I have already arranged the transport, for both of us.',
        'It was a fair offer, Razz. Do remember, afterwards, that I made it first.',
      ], go: 'jax_warning', log: 'TOLD HALVARN WHERE TO GO.' },
    ],
    next: 'jax_warning',
  },
  {
    id: 'offer_terms', chapter: 5, chapterTitle: CH5, title: 'THE PRICE OF A KEY', contact: 'halvarn', stage: 8,
    objective: 'Give Halvarn your answer.', trigger: 'talk',
    lines: [
      { if: '!crew', say: 'The terms are simple. Bring the shard to the Hex Exchange, and come alone.' },
      { if: '!crew', say: 'The five thousand is in your account the moment you say yes.' },
      { if: '!crew', say: 'The twenty thousand is paid across the table when I have the shard.' },
      { if: 'crew', say: 'The terms are simple. Bring the shard to the Hex Exchange.' },
      { if: 'crew', say: "{crew} may wait at the dock. This needn't concern them." },
      { if: 'crew', say: 'The five thousand is yours the moment you say yes, and the twenty when I have the shard.' },
      "Leave the case sealed, as you always have. I'm told you never open what you carry.",
      'It is a rare discipline, and I am paying you to keep it for one more day.',
      'I would like my sister to have a seat when it counts.',
      'I suspect there are people you would like to see seated as well. A seller in good standing may ask such things.',
      'Mara Jane will be disappointed in you, of course.',
      'She will also be alive to be disappointed, and that is rather the point.',
    ],
    choices: [
      { text: 'DEAL.', reply: [
        "A sensible courier. How refreshing. I had begun to think the Vanns didn't make them.",
        'The five thousand is in your account now. The Hex Exchange, Razz. Do not be late.',
      ], credits: 5000, set: ['sold_out'], go: 'mara_cuts', log: "TOOK HALVARN'S MONEY." },
      { text: 'NO DEAL.', reply: [
        'A pity. I did so want this to be civilised, and I have gone to some trouble to keep it so.',
        'Very well. We shall do it the way your uncle preferred.',
      ], go: 'jax_warning', log: "TURNED DOWN HALVARN'S MONEY." },
      { if: 'hive:proof', text: 'I HAVE YOUR KILL ORDER.', reply: [
        '...Blackmail. How very like a Vann.',
        'Your uncle tried much the same, with a good deal less in his hand than you have.',
        "Keep your recorder, then. A dead man's voice carries a long way from a newsroom.",
        'Let us see how far it carries from a wreck.',
      ], set: ['hive:threat'], go: 'jax_warning', log: "THREW HALVARN'S KILL ORDER BACK AT HIM." },
    ],
    next: 'jax_warning',
  },
  {
    id: 'jax_warning', chapter: 5, chapterTitle: CH5, title: 'A CORSAIR\'S WARNING', contact: 'jax', stage: 8,
    objective: 'Hear Jax\'s warning.', trigger: 'talk',
    lines: [
      "{fullname}! It's Jax Strand. Don't talk, and for once I mean it.",
      "Listen, because this cost me a bottle of Tallow's good rum.",
      "I've a friend in Brightline's flight office who owes me. Three ships have just been logged out of there,",
      "and the order they're flying under has your licence number on it.",
      "They're enforcers. Two fighters, and a frigate coming up behind them.",
      'Halvarn is sending them to the edge of your trade lane to take that shard off your wreck.',
      'Nobody has told them to be gentle about making the wreck.',
      { if: 'hive:threat', say: "And is it true that you waved a dead man's voice in Halvarn's face?" },
      { if: 'hive:threat', say: "My friend says he sat quite still for a full minute afterwards. That's bold, {fullname}." },
      { if: 'hive:threat', say: "I'd buy you a drink for it. I might even buy you two, and I don't say that to people." },
      { if: 'side:strand', say: 'You kept three escorts off my back at the Slagworks, and I told you I owed you one.' },
      { if: 'side:strand', say: 'Well, this is the one. Consider the favour paid. I did say that I pay them.' },
      'Do something for me. Tell Mara Jane that Jax Strand did this for nothing,',
      "out of the goodness of his heart. It'll ruin her whole week.",
      { if: 'crew', say: 'Is that {crew} on the line as well?' },
      { if: 'crew', say: "Lovely. Hello. Try not to die, any of you. I've only just learned your names." },
      "And don't go thinking I've turned noble. My bounties on Brightline pay better",
      'with you alive and annoying them, courier. Call it self-interest. Most of it is.',
    ],
    choices: [
      { if: '!sold_out', text: 'I TRUST YOUR INTEL.', reply: [
        "Trust! Nobody has tried that on me in years. I'm not sure I know where to put it.",
        "Keep your beacon lit, then. If I'm anywhere near when it matters, I'll come.",
        "Don't go reading anything into that.",
      ], set: ['jax:trust'] },
      { text: 'YOU WORRY ABOUT ME?', reply: [
        "Constantly. It's ruining my sleep and it's doing nothing for my looks, and I blame you for both.",
        "Listen, {fullname}. If I had one quiet minute, there's a thing I'd say to you,",
        'and it would be a good deal better than this...',
        "...and there's the frigate, coming up on my scope, right on time.",
        'Brightline never does let a man finish. Later, courier. Fly pretty.',
      ], lean: 'jax' },
    ],
    next: 'hunted',
  },
  {
    id: 'hunted', chapter: 5, chapterTitle: CH5, title: 'NO CLEAN EXIT', contact: 'halvarn', stage: 9,
    objective: "Destroy 3 of Halvarn's enforcers.", trigger: 'pirates', amount: 3, spawn: 'enforcers',
    failOnDeath: true, failText: "HALVARN'S ENFORCERS TOOK THE SHARD",
    lines: [
      "I did hope this could be civil, Razz. I'd like you to know that I mean that.",
      'My enforcers are on your lane now, and civility is not what I pay them for.',
      'They will take the shard from whatever is left of your ship.',
      'That case is rated to survive a hull breach. I had it checked. You are not.',
      { if: 'hive:proof', say: "And they will bring me Corwin's recorder along with it." },
      { if: 'hive:proof', say: 'I would hate for anyone else to hear him. He always did talk too much.' },
      { if: 'crew', say: '{crew}: this is not your quarrel.' },
      { if: 'crew', say: "You may leave now, and nobody will follow you. I shan't make that offer a second time." },
      'Understand what is being decided here. If they take the shard from you,',
      'I carry it to the cache and open it, and that is the end of the matter.',
      'Keep it, and you still have a say in what becomes of that vault.',
    ],
    decisive: {
      rec: 'RECOMMENDED: A DESTROYER, OR A FIGHTER WITH MK III GUNS AND SHIELDS',
      ask: [
        'My enforcers are gathering at the edge of the lane: two fighters first, and then a frigate.',
        'Patch your hull beforehand, if you think it will help. Tell me when you are ready to lose.',
      ],
      again: [
        'Still alive? You do take after him. My enforcers have pulled back to the edge of the lane.',
        'I pay them to be patient. Tell me when you are ready to try again.',
      ],
      waiting: "HALVARN'S ENFORCERS WAIT AT THE LANE'S EDGE",
      readyReply: ['Then here they come.'],
      waitReply: ["Take all the time you like. The shard isn't going anywhere, and neither are they."],
      concede: 'HAND OVER THE SHARD.',
      concedeReply: [
        'A sensible courier, at last. Put the case in a drop pod and leave it on the lane.',
        'My people will collect it. You have just bought yourself a long life, Razz.',
        "I'd advise you to spend it a long way from me.",
      ],
      concedeLog: "HANDED THE SHARD TO HALVARN'S ENFORCERS.",
    },
    choices: [
      { text: 'SEND MORE.', reply: [
        'Oh, I intend to. I have always found it cheaper to send too many once than too few twice.',
      ] },
      { text: 'CALL THEM OFF AND WALK AWAY.', reply: [
        'That is generous of you. It is also foolish, and I notice the two often travel together in your family. No.',
      ] },
    ],
    next: 'mara_run', fail: 'shard_taken',
    log: "FOUGHT OFF HALVARN'S ENFORCERS.", logFail: "HALVARN'S ENFORCERS TOOK THE SHARD FROM RAZZ'S WRECK.",
  },
  {
    id: 'mara_run', chapter: 5, chapterTitle: CH5, title: 'RUNNING LIGHTS', contact: 'mara', stage: 10,
    objective: "Escort Mara's ship from Kestrel Haven to Shipyard Delta.", trigger: 'escort', spawn: 'vip', target: 'KESTREL HAVEN',
    failOnDeath: true, failText: "MARA'S SHIP WAS SHOT DOWN",
    lines: [
      "Razz, it's Mara. I heard what you told Halvarn, and I heard what he sent after you.",
      "You're still flying. Good. I had a whole speech ready in case you weren't, and I'd have hated giving it.",
      "Now it's my turn to ask you for something. Halvarn has my face now, as well as yours.",
      'There were men in Brightline grey on the Kestrel Haven dock this morning,',
      "asking which berth the Lantern keeps. So I'm done lying low here.",
      "There's an Ossar yard called Shipyard Delta. The foreman owed Corwin a favour, a big one,",
      "and he says he'll hide the pair of us until this is over.",
      "I can't run that lane by myself with the Combine watching it. Come to Kestrel Haven and fly me over?",
      "Strand called me, by the way. He wanted me to know that he'd warned you for nothing,",
      'out of the goodness of his heart. He said it three times.',
      "It has ruined my week, exactly as he hoped. Don't you dare tell him so.",
      { if: 'side:locker', say: "I'm wearing his jacket. Don't laugh." },
      { if: 'side:locker', say: 'He called it lucky, with a burn on one sleeve and a patch on the other,' },
      { if: 'side:locker', say: "and today I'd like some of whatever he was counting as luck." },
      { if: 'cold', say: "I know he wasn't much of an uncle to you. Years of nothing, and then a box." },
      { if: 'cold', say: 'He was the best partner I ever flew with, though. So do me a favour today, and fly like him.' },
      { if: 'warm', say: 'He talked about you, you know. Not often.' },
      { if: 'warm', say: 'The few times he did, it was always the same thing: the kid who never once asked him for anything.' },
      { if: 'warm', say: "Then he'd go quiet for a while. I think that was what bothered him." },
      { if: 'blame_deacon', say: "One more thing. If Deacon turns up offering to help, don't thank him." },
      { if: 'blame_deacon', say: 'Ask him where he was the night Corwin died, and watch what he does with his hands.' },
      { if: 'defend_deacon', say: "And Deacon. I'm still waiting on that one good reason," },
      { if: 'defend_deacon', say: "but I'm giving him the room you asked for. Don't ask me to like it as well." },
    ],
    choices: [
      { text: 'ON MY WAY.', reply: [
        "Good. I'll keep the station off my back until you're on my wing.",
        "The dockmaster already thinks I'm leaving to get out of the berth fees. Let him think it.",
      ] },
      { text: 'WHY SHIPYARD DELTA?', reply: [
        'Because it has armour, and guns, and a foreman who once owed Corwin his whole yard.',
        'Corwin hauled a reactor core out to him in storm season, when nobody else would take the contract,',
        "and never let the man pay him back. The Ossar don't forget a debt like that. They barely forgive it.",
      ] },
      { text: "I'D FLY YOU ANYWHERE.", reply: [
        "That's big talk for a courier, {fullname}. Careful. There's a lot of anywhere, and I might hold you to it.",
        "...Since you've said it, though. When this is over, I've been thinking that I might...",
        "No. That's a Combine launch on the lane scanner. Interceptors, and early. Of course they're early.",
        'Hold that thought, Razz, and get on my wing.',
      ], lean: 'mara' },
    ],
    next: 'trench_run', fail: 'trench_run',
    log: 'GOT MARA SAFELY TO SHIPYARD DELTA.', logFail: "MARA'S SHIP WAS SHOT OUT FROM UNDER HER. SHE MADE IT TO A POD.",
    logAlone: 'MARA HAD TO MAKE HER OWN WAY TO SHIPYARD DELTA. SHE GOT THERE.',
  },
  {
    id: 'shard_taken', chapter: 5, chapterTitle: CH5, title: 'PULLED FROM THE WRECK', contact: 'mara', stage: 10,
    objective: 'Regroup with Mara at Shipyard Delta.', trigger: 'station', target: 'SHIPYARD DELTA',
    lines: [
      { if: 'hunted:conceded', say: "Razz? It's Mara. I know. You gave them the shard." },
      { if: 'hunted:conceded', say: "Locke watched the pod go on her array. You're alive, and right now that's the only part I care about." },
      { if: 'hunted:conceded', say: "I'll be angry with you later, when there's time for it." },
      { if: '!hunted:conceded&reyes_honest', say: "Razz? It's Mara. Don't try to sit up." },
      { if: '!hunted:conceded&reyes_honest', say: "Commander Reyes pulled you out of that wreck himself. He told me it was owed to Corwin's kin," },
      { if: '!hunted:conceded&reyes_honest', say: 'and then he asked me not to mention it to anybody.' },
      { if: '!hunted:conceded&!reyes_honest', say: "Razz? It's Mara. Don't try to sit up." },
      { if: '!hunted:conceded&!reyes_honest', say: "A Morvak salvage crew pulled you out of the wreck. Orm Tchakk's lot." },
      { if: '!hunted:conceded&!reyes_honest', say: 'He says the rescue was free. The bill he sent me is for the towing.' },
      "Halvarn's people have the shard. It's aboard his flagship by now. She's called the Ashgrave,",
      "and he's taking her to Graxis, to the cache.",
      "So come to Shipyard Delta. It's an Ossar yard, and the foreman there owed Corwin. I'm there already.",
      "If we're going to take that shard back, we'll need a plan. We'll probably need a bigger ship as well.",
    ],
    choices: [
      { text: "I'M SORRY, MARA.", reply: [
        "Don't be sorry. Be ready. Corwin was sorry about things for eleven years,",
        'and it never mended a single one of them. Get to Delta.',
      ] },
      { text: "HE WON'T OPEN IT.", reply: [
        'He will. He has the key now, and every cutter that money can buy.',
        "It'll take him time, though, and time is something. It's about all we have, so let's not waste it.",
      ] },
    ],
    next: 'trench_run',
  },
  {
    id: 'mara_cuts', chapter: 5, chapterTitle: CH5, title: 'BAD COMPANY', contact: 'mara', stage: 9,
    objective: 'Deliver the shard to Halvarn at the Hex Exchange.', trigger: 'station', target: 'HEX EXCHANGE',
    lines: [
      "It's Mara. Don't say anything. You took Halvarn's money.",
      "Dr Locke heard the payment go through on the Combine's own channels, with your licence number on it,",
      "before I'd heard one word about it from you.",
      'Corwin had the same offer. He could have been rich, and alive.',
      "He went under a docking clamp sooner than sell that shard. You've sold it for five thousand credits,",
      'and a promise from the man who had him killed.',
      'I told Dr Locke that you could be trusted. I said it out loud, to another person.',
      "I don't do that, and I won't be doing it again.",
      "Go and make your delivery. And don't call me again, {fullname}.",
    ],
    choices: [
      { text: 'MARA, WAIT.', reply: ['I did wait. I waited all morning for you to call and tell me yourself. Goodbye.'] },
      { text: "IT'S JUST BUSINESS.", reply: [
        "That's what Halvarn told Corwin. He said it right before the docking clamp.",
        'I hope the business goes better for you than it did for him. Goodbye.',
      ] },
    ],
    next: 'double_cross',
    log: 'MARA CUT TIES WITH RAZZ.',
  },
  {
    id: 'double_cross', chapter: 5, chapterTitle: CH5, title: 'THE LOOSE END', contact: 'halvarn', stage: 9,
    objective: 'Survive the double-cross: destroy 3 enforcers.', trigger: 'pirates', amount: 3, spawn: 'enforcers',
    failOnDeath: true, failText: "HALVARN'S DOUBLE-CROSS",
    lines: [
      'The shard, as agreed, and the case still sealed. Thank you, Razz. You were punctual, and I value that.',
      'Now, your twenty thousand. I am sending it across as we speak, and... ah.',
      'How embarrassing. The transfer seems to have bounced.',
      { say: "Twenty thousand credits doesn't bounce, Halvarn.", who: 'razz' },
      "No. It doesn't. Did you really suppose that I would leave Corwin's kin alive,",
      'with the whole story in their head, to grow a conscience at their leisure?',
      'I pay for quiet, as I told you. This is simply the more reliable kind. Goodbye, Razz.',
      { if: 'crew', say: '{crew} will forgive the inconvenience, I hope.' },
      { if: 'crew', say: 'I am a thorough man, and you did bring them.' },
      'I am leaving for Graxis, to open a vault. Should you outlive my enforcers,',
      'you will know where to find me, and you may come and object.',
      "If you don't, the cache is mine, and you go back to being nobody in particular.",
    ],
    decisive: {
      rec: 'RECOMMENDED: A DESTROYER, OR A FIGHTER WITH MK III GUNS AND SHIELDS',
      ask: [
        'My enforcers are forming up off the Exchange: two fighters, and then a frigate. They know their work.',
        "Do say your goodbyes properly, to whoever is still taking your calls. Tell me when you're ready.",
      ],
      again: [
        'Still breathing? My enforcers are holding off the Exchange. They do so dislike a loose end, as I do.',
        'Tell me when you are ready to try again.',
      ],
      waiting: "HALVARN'S ENFORCERS HOLD OFF THE HEX EXCHANGE",
      readyReply: ['Goodbye, Razz.'],
      waitReply: ['As you like. They are paid by the hour, and I can afford a great many hours.'],
      concede: 'RUN FOR IT.',
      concedeReply: [
        'Run, then, and tell anyone you like what happened here.',
        "You are a courier who sold a dead man's case. Nobody will listen to a word of it.",
      ],
      concedeLog: "RAN FROM HALVARN'S DOUBLE-CROSS.",
    },
    choices: [
      { text: 'YOU PLANNED THIS ALL ALONG.', reply: [
        'Of course I did. But you took the five thousand with your eyes open,',
        'so we were both of us being practical. I was simply practical a little further ahead.',
      ] },
      { text: 'BIG MISTAKE, HALVARN.', reply: [
        'I have made one, certainly. I hired these enforcers because they were cheap.',
        'Yours was everything else, Razz, from the moment you said the word deal.',
      ] },
    ],
    next: 'last_call', fail: 'end_pawn',
    log: "SURVIVED HALVARN'S DOUBLE-CROSS.", logFail: "HALVARN'S DOUBLE-CROSS LEFT RAZZ FOR DEAD.",
  },
  {
    id: 'last_call', chapter: 5, chapterTitle: CH5, title: 'ONE LAST CALL', contact: 'locke', stage: 10,
    objective: 'Hear Dr. Locke out.', trigger: 'talk',
    lines: [
      "Razz. It's Sena Locke. I know what you did. I heard the payment go through myself,",
      "and I was the one who had to tell Mara. I'm calling you anyway,",
      "and I would like you to know that it wasn't easy.",
      "Halvarn has the shard. He's taken his flagship, the Ashgrave, to Graxis,",
      "and he's gone to ground there to open the cache.",
      "It's a race now. He has cutters working on the vault, and I'm looking for a way past whatever is guarding him.",
      'We are talking about days, I think, and not hours, on both sides.',
      "I can't fly. Mara won't hear your name. And nobody else knows half of what you know about all this.",
      "So I'm asking you. Stop him, Razz, and I will make sure that Mara hears who did it.",
      "I can't promise you that she'll care.",
    ],
    choices: [
      { text: "I'LL STOP HIM.", reply: [
        "Thank you. Oh, thank you. I didn't think you would say it.",
        'I had a second speech ready, and it was a great deal crosser.',
        "I'll tell her, whatever happens. That's a promise.",
      ], set: ['redeemed'], log: 'TURNED ON HALVARN.' },
      { text: "WHAT'S IN IT FOR ME?", reply: [
        'Honestly, Razz. ...Whatever is left of the Ashgrave, I suppose.',
        "She's a Combine flagship. The scrap alone would buy you a small station.",
        "And Halvarn's head, if that's to your taste. He did just try to have you killed.",
      ], log: 'WENT AFTER THE ASHGRAVE FOR THE SALVAGE.' },
    ],
    next: 'trench_run',
  },
  {
    // The way in (docs/trench-plan.md): every road to the Ashgrave runs down the Seam first.
    id: 'trench_run', chapter: 5, chapterTitle: CH5, title: 'THE SEAM', contact: 'locke', stage: 10, sector: 0,
    objective: 'Fly the Seam on the Spindle at Graxis and hit the Bellows while it is open.', trigger: 'trench', target: 'THE SPINDLE',
    failOnDeath: true, failText: 'THE CACHE WOKE',
    lines: [
      "Right. I had the cache wrong, Razz. I've had most things wrong at least once, as you'll have noticed.",
      'That vault in the cloud tops was never the cache. It was a door, or a signpost,',
      'and what it points to is a ship.',
      "She's lying in the ring of Graxis, and she is Iskel-built, as old as the gates. The charts call her the Spindle.",
      'You saw what became of the Hollow Queen when the Morvak tried to fly without a gate.',
      'The Spindle is the one that worked. The only one, ever.',
      "The real cache is inside her. It's her drive record: how she was built, and how she flew.",
      'With that, anybody could leave a dying star behind and never go near a gate.',
      { say: "So there's a ship that never needed a gate, and it's been parked in a ring all this time.", who: 'razz' },
      "For longer than anyone has been keeping time. And Brightline doesn't want it shared.",
      'They mean to bury the record, build the ships themselves,',
      'and sell seats off the dying worlds, one at a time, for whatever a seat will fetch.',
      { if: 'hunted:fail|sold_out', say: 'Halvarn has docked the Ashgrave inside her, with your shard,' },
      { if: 'hunted:fail|sold_out', say: "and the Spindle's ward has come up around him. It's a kind of shell. Nothing I know of goes through it." },
      { if: '!hunted:fail&!sold_out', say: "Halvarn has docked the Ashgrave inside her. He hasn't your shard," },
      { if: '!hunted:fail&!sold_out', say: "so he's cutting his way in, and the Spindle's ward has come up around him." },
      { if: '!hunted:fail&!sold_out', say: "It's a kind of shell. Nothing I know of goes through it." },
      "There is a way under it, though. Down the Spindle's back runs a long, straight trench called the Seam.",
      'And somebody has scratched a picture at the mouth of it: a little ship, with one fin bent.',
      'Corwin flew it, Razz. He logged the run, and I found the log among his Glasswake entries,',
      'filed under a month with no sums in it. Listen.',
      { say: "Vann, logging. I'm down in the Seam, on the back of the biggest ship I ever saw,", who: 'corwin', rec: true },
      { say: "and no, I didn't ask anybody's leave. The whole trench breathes.", who: 'corwin', rec: true },
      { say: "There's a vent at the far end that opens once a bar, regular as a drummer, and shuts again.", who: 'corwin', rec: true },
      { say: "So here's how you fly it. Hug the wall, shoot the vent while it's open, and keep your nerve.", who: 'corwin', rec: true },
      { say: 'I kept most of mine. Vann out.', who: 'corwin', rec: true },
      'The vent is called the Bellows, and the ward breathes through it.',
      "Put a shot into the Bellows while it's open, and the ward falls.",
      "That is the only way to reach him. I've looked for others, believe me.",
      { if: 'redeemed', say: "I told Mara you'd stop him. She didn't answer me," },
      { if: 'redeemed', say: "but she didn't hang up either. Please don't make a liar of me." },
      { if: 'mara_run:ok', say: 'Mara is at Delta, with half the Lantern on the yard floor' },
      { if: 'mara_run:ok', say: 'and the Ossar bolting guns to the rest. She says to fly it the way Corwin would have. Only straighter.' },
      { if: 'mara:pod', say: "Mara is watching from a borrowed pod, since she hasn't a ship to watch from." },
      { if: 'mara:pod', say: 'She says to fly it the way Corwin would have.' },
      { if: 'mara:alone', say: "Mara made Shipyard Delta on her own, and she's listening in from there." },
      { if: 'mara:alone', say: 'She says to fly it the way Corwin would have.' },
      { if: 'shard_taken:ok', say: 'Mara is listening in from Shipyard Delta.' },
      { if: 'shard_taken:ok', say: "She says to fly it the way Corwin would have, and to bring back what's his." },
    ],
    choices: [
      { text: 'HOW WIDE IS THE SEAM?', reply: [
        "Wide enough to have built the Ashgrave in, going by the survey's numbers.",
        "Not wide enough to turn round in, I'm afraid. Once you're down there, the only way is forward.",
      ] },
      { text: 'AND IF I MISS?', reply: [
        'Then come round and try again. You have until the cache wakes,',
        "and by my count that's about fifty bars of that breathing.",
        'If it does wake, the ward throws you clear and holds, and nothing worse than that.',
        'Then you patch up and go down again.',
      ] },
      { text: 'ON MY WAY.', reply: [
        'Go down onto her hull, over Graxis. The Seam starts where you land.',
        "Hit the Bellows while it's open, Razz. I'll be counting every bar along with you.",
      ] },
    ],
    decisive: {
      rec: 'RECOMMENDED: FULL HULL AND SHIELDS; THE SEAM GIVES A SLOWER HULL MORE BARS',
      ask: [
        "He's still cutting, and the ward holds for as long as he does.",
        "He's slow about it, but he doesn't stop.",
        { if: 'hive:proof', say: "One good thing. Corwin's flight recorder kept his line through the Seam, every turn of it." },
        { if: 'hive:proof', say: "I've sent it to your nav, and it will mark the way for you." },
        "Tell me when you're ready, and then go down onto the Spindle.",
      ],
      again: [
        'The ward held, and so did you, which is the half I was worried about.',
        "He's still cutting. The Spindle hurries for nobody.",
        "Patch up, and tell me when you're ready to go down again.",
      ],
      waiting: 'HALVARN IS STILL CUTTING AT THE CACHE',
      readyReply: ['Go down onto her hull, over Graxis. The Seam starts where you land. Good luck, Razz.'],
      waitReply: [
        "Then make ready, and take the time you need. He isn't quick, and the Spindle isn't kind.",
      ],
      concede: 'LET HIM HAVE IT.',
      concedeReply: [
        { if: 'hunted:fail|sold_out', say: '...Then he opens it, and we all live with that.' },
        { if: 'hunted:fail|sold_out', say: "I won't argue anybody into a trench. Come home, Razz." },
        { if: '!hunted:fail&!sold_out', say: '...Then he cuts out what he can and runs with it.' },
        { if: '!hunted:fail&!sold_out', say: 'Without your shard the rest stays shut, at least. Come home, Razz.' },
      ],
      concedeLog: 'LEFT HALVARN TO THE CACHE BEHIND THE SPINDLE\'S WARD.',
    },
    next: 'rally', fail: 'end_escape',
    log: "PUT A SHOT THROUGH THE BELLOWS. THE SPINDLE'S WARD FELL.", logFail: "THE SPINDLE'S WARD HELD. HALVARN GOT AWAY.",
  },
  {
    // Before the Ashgrave: who comes to help, and why (world.ts spawnAllies reads the same flags: ALLIES).
    id: 'rally', chapter: 5, chapterTitle: CH5, title: 'WHO COMES', contact: 'locke', stage: 10,
    objective: 'Hear Dr. Locke out.', trigger: 'talk',
    lines: [
      { if: '!crew', say: 'You did it! The ward is down. I watched it go out like a lamp.' },
      { if: '!crew', say: 'The Ashgrave is sitting at the cache with her shields smoking, and that was your shot, Razz.' },
      { if: '!crew', say: "Board her if you can get that clamp onto her. Break her if you can't." },
      { if: 'crew', say: 'You did it! The ward is down. I watched it go out like a lamp.' },
      { if: 'crew', say: 'The Ashgrave is sitting at the cache with her shields smoking.' },
      { if: 'crew', say: 'That shot belongs to {crew} as much as to you, Razz.' },
      { if: 'crew', say: "Board her if you can get a clamp onto her. Break her if you can't." },
      { if: 'reyes_honest', say: 'Courier. Commander Reyes. I am bringing the Korrex patrol, a frigate and a fighter,', who: 'reyes' },
      { if: 'reyes_honest', say: 'and I have logged it as an exercise. You gave me an honest answer in my office', who: 'reyes' },
      { if: 'reyes_honest', say: 'when another kind would have been easier. An honest answer earns one. We are on our way.', who: 'reyes' },
      { if: 'reyes_asked', say: 'Courier. Commander Reyes. You asked me once what I would do about it.', who: 'reyes' },
      { if: 'reyes_asked', say: 'I am sending one fighter, off the books, with a pilot I trust.', who: 'reyes' },
      { if: 'reyes_asked', say: 'Somebody has to go and look, as I told you, and it still cannot be me.', who: 'reyes' },
      { if: 'mara_run:ok&!sold_out', say: "It's Mara. I'm coming in the Lantern.", who: 'mara' },
      { if: 'mara_run:ok&!sold_out', say: 'The Ossar have made a frigate of her, guns and all, and she handles like a brick now.', who: 'mara' },
      { if: 'mara_run:ok&!sold_out', say: "I don't care. I've wanted to put a shot into that man's ship since Korrex.", who: 'mara' },
      { if: 'deacon_trust&!tail:fail', say: "Kid. It's Deacon. I'm coming too,", who: 'deacon' },
      { if: 'deacon_trust&!tail:fail', say: "and before anybody asks me why, it's for Corwin.", who: 'deacon' },
      { if: 'deacon_trust&!tail:fail', say: 'I know how that sounds from me, just now. Count my guns afterwards, if you like.', who: 'deacon' },
      { if: 'deacon_trust&!tail:fail', say: 'Mara finds that suspicious. She has told me so twice, on my other channel.' },
      { if: 'deacon_trust&!tail:fail', say: 'I find it complicated.' },
      { if: 'deacon_paid&!deacon_trust&!tail:fail', say: "Kid. It's Deacon. I'm coming too.", who: 'deacon' },
      { if: 'deacon_paid&!deacon_trust&!tail:fail', say: 'I put three hundred credits into you, if you remember, and I like to look after an investment.', who: 'deacon' },
      { if: 'deacon_paid&!deacon_trust&!tail:fail', say: "That's my reason, and I'll thank everybody listening to leave it there.", who: 'deacon' },
      { if: 'deacon_paid&!deacon_trust&!tail:fail', say: 'Mara finds that suspicious.' },
      { if: 'deacon_paid&!deacon_trust&!tail:fail', say: "So do I, and I'm a much more trusting person than she is." },
      { if: 'tallow_paid', say: "It's Mother Tallow, dear. I've sent you two fighters from the den.", who: 'tallow' },
      { if: 'tallow_paid', say: 'You paid me on the nail, and I look after customers who do.', who: 'tallow' },
      { if: 'tallow_paid', say: 'All I ask is a look at the wreck afterwards. Only a look, dear. Looking is free.', who: 'tallow' },
      { if: 'tallow_debt', say: "It's Mother Tallow, dear. I told you I'd send word when I wanted my favour.", who: 'tallow' },
      { if: 'tallow_debt', say: 'Well, here it is. Your debt falls due today.', who: 'tallow' },
      { if: 'tallow_debt', say: "I want first pick of the Ashgrave's wreck, ahead of the Morvak and ahead of the Navy.", who: 'tallow' },
      { if: 'jax:trust', say: "{fullname}! It's Jax. I'm bringing a fighter.", who: 'jax' },
      { if: 'jax:trust', say: "Before you get ideas, I'm only here for the bounty on a Combine flagship.", who: 'jax' },
      { if: 'jax:trust', say: "There is one. There's bound to be one. I'll look it up afterwards.", who: 'jax' },
      { if: 'jax:trust', say: "He's a very poor liar, isn't he?" },
      { if: 'jax:trust&mara_run:ok&!sold_out', say: 'Is that Strand? Who told Strand?', who: 'mara' },
      { if: 'jax:trust&mara_run:ok&!sold_out', say: '...Fine. He can fly on the far side of the Ashgrave from me.', who: 'mara' },
      { if: all('!crew', NO_ALLIES), say: "I've called everyone I could think of, Razz, and nobody else is coming." },
      { if: all('!crew', NO_ALLIES), say: "It's you and that hull. I'm so sorry." },
      { if: all('!crew', NO_ALLIES), say: "I'll be on the channel the whole time, for whatever that's worth." },
      { if: all('crew', NO_ALLIES), say: "I've called everyone I could think of, and nobody else is coming." },
      { if: all('crew', NO_ALLIES), say: 'You have {crew} on your wing, and that is all.' },
      { if: all('crew', NO_ALLIES), say: 'Look after each other out there.' },
    ],
    choices: [
      { if: 'tallow_debt', text: 'TALLOW CAN HAVE THE WRECK.', reply: [
        { say: "There's a good child. That settles us, dear, down to the last credit.", who: 'tallow' },
        { say: 'Now do try to leave me some of the big pieces.', who: 'tallow' },
        "She'll say it was the least you owed her. I think it probably was.",
      ], set: ['tallow:settled'], log: "SETTLED MOTHER TALLOW'S FAVOUR: FIRST PICK OF THE ASHGRAVE'S WRECK." },
      { if: 'tallow_debt', text: 'TALLOW GETS NOTHING.', reply: [
        { say: 'Oh, my dear. That is a pity. I do remember things, you know. I remember them for years.', who: 'tallow' },
        "She will, too. I'm told she always does.",
      ], set: ['tallow:refused'], log: 'REFUSED MOTHER TALLOW HER FAVOUR.' },
      { if: '!tallow_debt', text: 'LET\'S END THIS.', reply: [
        "Then go. I'll be listening, and I won't say a word unless you need one.",
        'That will be a first for me.',
      ] },
      { text: 'HOW LONG ARE HER SHIELDS OUT?', reply: [
        'Under a minute once she starts to move, by my numbers.',
        'So get in close quickly, and then slow right down.',
      ] },
    ],
    next: 'ashgrave',
  },
  {
    id: 'ashgrave', chapter: 5, chapterTitle: CH5, title: 'ASHGRAVE', contact: 'halvarn', stage: 10,
    objective: "Destroy Halvarn's flagship, the Ashgrave, or board her and take her.", trigger: 'boss', spawn: 'boss',
    failOnDeath: true, failText: 'THE ASHGRAVE GOT AWAY',
    lines: [
      { if: 'trench_run:ok', say: 'So you have put out my ward, Razz. Very well.' },
      { if: 'trench_run:ok', say: 'The Ashgrave was never built for hiding behind things.' },
      { if: '!sold_out', say: 'Enough of this. I have run out of people to send after you,' },
      { if: '!sold_out', say: 'so I have come myself. I ought to have done so at the start.' },
      { if: 'sold_out', say: "Still alive? You are persistent. I'll grant Corwin's family that much." },
      { if: 'sold_out', say: 'You sold me the key, and now you have come to ask for the lock back.' },
      { if: 'crew', say: 'And you have brought {crew}.' },
      { if: 'crew', say: 'Do remember, afterwards, that bringing them was your choice and not mine.' },
      "Let me say this once, plainly. Every seat I sell is a life I save, and one of those seats is my sister's.",
      "You are about to cost me a great many of them, for the sake of a dead man's opinion.",
      { if: 'hunted:fail|sold_out', say: 'Beat this ship, and you take your shard back.' },
      { if: 'hunted:fail|sold_out', say: 'Lose, and I jump out with it, and the Combine opens the cache at its leisure.' },
      { if: '!hunted:fail&!sold_out', say: 'Beat this ship, and the cache stays shut.' },
      { if: '!hunted:fail&!sold_out', say: 'Lose, and I jump out, and the Combine comes back for the cache. It comes back for you as well.' },
      { if: 'hive:threat', say: 'You threatened me with a recording, I recall.' },
      { if: 'hive:threat', say: 'Let us hear how you sound without one.' },
    ],
    decisive: {
      rec: 'RECOMMENDED: A DESTROYER OR BETTER, SHIELDS MK I, AND ALLIES',
      ask: [
        'The Ashgrave is waiting at the cache while my crew patch what your shot did to her generators.',
        'Come when you are ready, with whoever is willing to fly beside you.',
      ],
      again: [
        'Back so soon? The Ashgrave is holding at the cache. I have time, Razz.',
        'You have nerve, apparently, and not a great deal else. Come back when you are ready.',
      ],
      waiting: 'THE ASHGRAVE WAITS AT THE CACHE',
      readyReply: ['Then come and die like your uncle.'],
      waitReply: ['Patch your hull, say your prayers, call your friends. I shall be here.'],
      concede: 'LET HIM GO.',
      concedeReply: ['Wise. Stay out of my way from now on, Razz, and you may yet die of old age.'],
      concedeLog: 'LET THE ASHGRAVE GO.',
    },
    choices: [
      { text: "YOU'RE OUT OF PEOPLE.", reply: [
        'I was never short of people, Razz. People are the one thing the Combine can always buy.',
        'I was short of patience, and you have just had the last of it.',
      ] },
      { text: 'THIS ENDS NOW.', reply: ['Yes. It does. On that much, at least, your uncle and I would have agreed.'] },
      { text: "I'LL TAKE THAT SHIP FROM YOU.", reply: [
        "With a Morvak clamp and a courier's nerve? Come aboard and try.",
        'My crew have been shut up at this cache for days. They would enjoy the exercise.',
      ] },
    ],
    next: [{ if: 'sold_out', to: 'end_ashes' }, { to: 'end_legacy' }], captured: 'end_captain', fail: 'end_escape',
    log: 'DESTROYED THE ASHGRAVE.', logCaptured: 'BOARDED AND CAPTURED THE ASHGRAVE.', logFail: 'HALVARN ESCAPED ABOARD THE ASHGRAVE.',
  },

  // ---- Endings ----------------------------------------------------------------------------
  // What each says follows who holds the shard (Halvarn: HAS_SHARD), the cache core (the Combine, if its hauler
  // got away: 'cache_lost:fail') and whether the cache was opened (OPENED), not just which ending it is.
  // Each is a short close of chapter 5; the full epilogues belong to chapter 6.
  {
    id: 'end_legacy', chapter: 5, chapterTitle: CH5, title: "CORWIN'S LEGACY", contact: 'mara', stage: 11,
    objective: 'Hear Mara out.', trigger: 'talk', next: 'ghost_signal',
    lines: [
      "Razz. The Ashgrave's gone. Locke had every scope she owns on her, and watched her break up over Graxis.",
      "I watched too. I've wanted to see that since the day they showed me berth nine.",
      { if: 'hunted:fail&!cache_lost:fail', say: "Locke's drones have been through the wreck." },
      { if: 'hunted:fail&!cache_lost:fail', say: 'They found the shard in what was left of his cabin, still whole. Of course it was.' },
      { if: 'hunted:fail&!cache_lost:fail', say: 'Corwin never trusted anything that could break.' },
      { if: 'hunted:fail&cache_lost:fail', say: "Locke's drones have been through the wreck." },
      { if: 'hunted:fail&cache_lost:fail', say: 'They found the shard, and the stolen cache core as well, and both of them are whole.' },
      { if: '!hunted:fail&!cache_lost:fail', say: "The shard's still with you, and the cache is still shut." },
      { if: '!hunted:fail&!cache_lost:fail', say: "Halvarn never laid a hand on either one. That's a good day. I'd forgotten what they were like." },
      { if: '!hunted:fail&cache_lost:fail', say: "The shard's still with you," },
      { if: '!hunted:fail&cache_lost:fail', say: "and Locke's drones have pulled the stolen core out of the Ashgrave's hold. It's going back to Graxis." },
      { if: 'mara:alone', say: 'For the record, I made Delta on my own in the end.' },
      { if: 'mara:alone', say: 'Next time, stay on my wing, {fullname}.' },
      { if: 'tallow:settled', say: "Mother Tallow's salvagers were on the wreck before the pieces had stopped turning." },
      { if: 'tallow:settled', say: 'Your debt to her is settled, she says. She sent a receipt.' },
      "He'd have been proud of you today. Corwin, I mean.",
      "He'd have made a joke of it, so that he didn't have to say so. But he would have been.",
      { if: 'lean:jax', say: "Strand's alive, before you ask." },
      { if: 'lean:jax', say: 'He has called me twice to find out whether you are. I told him to call you himself.' },
      { if: 'lean:mara', say: 'When that ward came down, I... No. Never mind.' },
      { if: 'lean:mara', say: 'Ask me another time, {fullname}.' },
      'One thing, though. Locke counted a launch leaving the wreck before it broke up,',
      "and there's a signal on her array that she can't place.",
      "So something is still out there. I don't think we're finished.",
    ],
    choices: [
      { text: 'WHAT DO WE DO WITH THE CACHE?', reply: [
        "Study it, and carefully. Dr Locke has ideas. About forty of them, and I've now heard all forty.",
        "Corwin wanted it shared. He was opening a public archive entry the week he died. I'd start there.",
      ] },
      { text: 'I COULD SELL IT.', reply: [
        "You could. Halvarn would have, and he'd have told you he was saving lives.",
        "Think about who you want to be, Razz. You've had a good look at the other thing.",
      ] },
      { text: "HE'D BE PROUD OF YOU TOO.", reply: [
        "...Thank you. He never said so. He'd hand me the hard landings, and then go and make coffee.",
        "Find me at Kestrel Haven some time, Razz. I'm buying.",
      ], standing: [R_HELIOS, 3] },
    ],
  },
  {
    id: 'end_captain', chapter: 5, chapterTitle: CH5, title: 'THE NEW CAPTAIN', contact: 'reyes', stage: 11,
    objective: 'Hear Commander Reyes out.', trigger: 'talk', next: 'ghost_signal',
    lines: [
      { if: 'tail:fail', say: "Courier Vann. We haven't met. I am Commander Reyes, of Outpost Korrex." },
      { if: 'tail:fail', say: 'My scopes tell me the Ashgrave has just struck her colours, and that she struck them to a courier.' },
      { if: '!tail:fail', say: 'Courier. Commander Reyes. My scopes tell me the Ashgrave has just struck her colours.' },
      { if: '!tail:fail', say: "To you. I had it checked twice, as I didn't believe it the first time." },
      { if: 'sold_out', say: 'The word reaching Korrex is that you sold Halvarn the key, and then took his ship from him.' },
      { if: 'sold_out', say: 'I have been trying to decide whether that is justice or piracy, and I find I cannot.' },
      { if: '!sold_out', say: 'Halvarn is in my brig. The Combine is already telling anyone who asks' },
      { if: '!sold_out', say: "that it never heard of him. I have read that sort of statement before. It was in your uncle's file." },
      { if: all(HAS_SHARD, '!cache_lost:fail'), say: 'Your shard was in his cabin safe.' },
      { if: all(HAS_SHARD, '!cache_lost:fail'), say: 'It is on its way to Dr Locke, under my seal.' },
      { if: all(HAS_SHARD, 'cache_lost:fail'), say: 'Your shard and the stolen cache core were both aboard her.' },
      { if: all(HAS_SHARD, 'cache_lost:fail'), say: 'Both are on their way to Dr Locke, under my seal.' },
      { if: `${NO_SHARD}&cache_lost:fail`, say: 'The cache core that the Combine stole was in her hold.' },
      { if: `${NO_SHARD}&cache_lost:fail`, say: 'It is on its way to Dr Locke, under my seal.' },
      'One thing bothers me, courier. Her logs show a signal that nobody on my watch can place.',
      'Dr Locke is chasing it now.',
    ],
    choices: [
      { text: "SHE'S MINE NOW.", reply: [
        'By the law of prize, she is. I looked it up, rather hoping to find otherwise.',
        'Then fly her well, courier, and stay out of my courts.',
      ] },
      { text: 'WHAT ABOUT THE CACHE?', reply: [
        { if: 'sold_out', say: 'Dr Locke has the shard back, and the cache is in her keeping.' },
        { if: 'sold_out', say: "She asked me to tell you that she'll tell Mara Jane what you did here. She said you would understand." },
        { if: '!sold_out', say: 'Dr Locke and Mara Jane are on their way to Graxis as we speak.' },
        { if: '!sold_out', say: 'They asked me to tell you to come too. Miss Jane put it less formally.' },
      ] },
    ],
  },
  {
    id: 'end_ashes', chapter: 5, chapterTitle: CH5, title: 'A FORTUNE IN ASHES', contact: 'locke', stage: 11,
    objective: 'Hear Dr. Locke out.', trigger: 'talk', next: 'ghost_signal',
    lines: [
      { if: 'redeemed', say: 'Razz? The Ashgrave is gone. You stopped him.' },
      { if: 'redeemed', say: "I told Mara, as I promised, the moment I was sure. She hasn't answered. Give her time." },
      { if: 'redeemed', say: 'She read it, though. I can see that she read it.' },
      { if: '!redeemed', say: 'Razz? The Ashgrave is gone. You did it for the salvage, you said,' },
      { if: '!redeemed', say: "and I find that I don't care why. She's gone all the same." },
      { if: 'cache_lost:fail', say: 'My drones found the shard in the wreck, and the stolen core beside it.' },
      { if: 'cache_lost:fail', say: "There's not a scratch on either. Corwin's things do seem to last." },
      { if: '!cache_lost:fail', say: 'My drones found the shard in the wreck.' },
      { if: '!cache_lost:fail', say: "The cache stays shut now, until we've decided between us what it's for." },
      'Keep the five thousand, Razz. I mean that.',
      "I think it's the cheapest that anybody has ever bought a conscience, and Brightline paid for it.",
      "It isn't finished, though. A launch got clear of the wreck before she broke up. I'd bet my array it was Halvarn's.",
      "And there's a signal on that array which I can't place at all.",
    ],
    choices: [
      { text: "TELL MARA I'M SORRY.", reply: [
        "I will, and I'll use those words. Sorry is a start, Razz. It isn't a finish.",
        "She'll tell me so before I've got to the end of the sentence.",
      ] },
      { text: "I'LL TAKE THE SALVAGE RIGHTS.", reply: [
        'Of course you will. Do you know, I think Corwin would have laughed at that?',
        "And then he'd have helped you haul it, from everything I've been told about him.",
      ] },
    ],
  },
  {
    id: 'end_escape', chapter: 5, chapterTitle: CH5, title: 'THE LONG GAME', contact: 'locke', stage: 11,
    objective: 'Hear Dr. Locke out.', trigger: 'talk', next: 'ghost_signal',
    lines: [
      { if: '!trench_run:fail', say: 'Razz? Oh, thank the stars. Your beacon is on my array,' },
      { if: '!trench_run:fail', say: "and the Ashgrave isn't. She has jumped." },
      { if: 'trench_run:fail&!trench_run:conceded', say: "Razz? You're clear of the Spindle. Good." },
      { if: 'trench_run:fail&!trench_run:conceded', say: "I watched its ward flare from here, and for a moment I couldn't find you." },
      { if: 'trench_run:conceded', say: 'Razz? You pulled back in time. Good. I told you to come home, and I meant it.' },
      { if: 'trench_run:conceded', say: 'I would much sooner have you than the Spindle.' },
      { if: OPENED, say: "Here's the bad part, and I shan't dress it up." },
      { if: OPENED, say: 'Halvarn opened the cache inside the Spindle, and took the Ashgrave out past the ward with all of it aboard.' },
      { if: OPENED, say: 'The Combine owns the way out now.' },
      { if: `trench_run:fail&${NO_SHARD}`, say: "He couldn't open the cache without your shard." },
      { if: `trench_run:fail&${NO_SHARD}`, say: 'He cut what he could from the Spindle, loaded it, and ran.' },
      { if: `trench_run:fail&${NO_SHARD}`, say: 'So he has scraps, and you still have the key.' },
      { if: all('!trench_run:fail', HAS_SHARD), say: 'The Ashgrave jumped out with your shard aboard.' },
      { if: all('!trench_run:fail', HAS_SHARD), say: 'The cache is still shut, but he holds the key to it now.' },
      { if: `!trench_run:fail&${NO_SHARD}`, say: 'The Ashgrave jumped out empty-handed.' },
      { if: `!trench_run:fail&${NO_SHARD}`, say: 'The cache is still shut, and the key is still yours. He got away, but he got away with nothing.' },
      { if: '!sold_out', say: 'Mara says Corwin always played a long game,' },
      { if: '!sold_out', say: "and that all we've done is lose one round of it. She said it quite calmly. Then I heard something break." },
      { if: 'sold_out', say: "Mara won't say your name. She did ask me whether you were alive, though," },
      { if: 'sold_out', say: "and she waited for the answer. That's something." },
      'Go home and rest, Razz. One thing before you do.',
      "My array keeps picking up a signal that I can't place, and I don't like it.",
    ],
    choices: [
      { text: "IT'S OVER, THEN.", reply: [
        "For this round. I'll keep listening to that signal.",
        "There's a pattern in it somewhere, and I don't sleep anyway.",
      ] },
      { text: 'IT WAS NEVER MY FIGHT.', reply: [
        "Wasn't it? Then why are you still on this channel, Razz?",
        'You could have hung up on me weeks ago.',
      ] },
    ],
  },
  {
    id: 'end_pawn', chapter: 5, chapterTitle: CH5, title: "THE COMBINE'S PAWN", contact: 'halvarn', stage: 11,
    objective: 'Hear Halvarn out.', trigger: 'talk', next: 'ghost_signal',
    lines: [
      'You ran. That was sensible, and I say so without irony.',
      'Keep the five thousand, Razz. Call it severance.',
      'The cache is mine, and the shard is mine. And you are nobody again:',
      'a courier with a licence number, which is all I ever required you to be.',
      { if: 'hive:proof', say: "Oh, and my people took Corwin's recorder off your ship at the Exchange," },
      { if: 'hive:proof', say: 'while you were waiting on my transfer. I listened to it once, all the way through.' },
      { if: 'hive:proof', say: 'Then I burned it. He was better company than I remembered.' },
      { if: 'hive:proof&proof:copies', say: "Dr Locke kept copies, I'm told. Let her." },
      { if: 'hive:proof&proof:copies', say: 'A copy can be argued with, and I employ people who argue for a living.' },
      'One oddity, before I go. My people are logging a signal out here that is not mine, and is not yours.',
      'I dislike what I cannot place.',
    ],
    choices: [
      { text: "THIS ISN'T OVER.", reply: [
        'It is for you. That is the kindest thing I have done all year. Do enjoy the rest of your life.',
      ] },
      { text: 'ENJOY IT WHILE IT LASTS.', reply: ["I intend to. For a century or so, by the Combine's own projections. Goodbye, Razz."] },
    ],
  },

  // ---- Chapter 6: The Living --------------------------------------------------------------------
  {
    id: 'ghost_signal', chapter: 6, chapterTitle: CH6, title: 'GHOST SIGNAL', contact: 'razz', stage: 11, sector: 0,
    objective: 'Check the parcel at Kestrel Haven.', trigger: 'dock', target: 'KESTREL HAVEN',
    lines: [
      'Kestrel Haven pinged me. A parcel is being held at the desk. For Courier 449. That would be me.',
      "Nobody sends me parcels. I'm the one who carries them. It's practically a rule.",
      'No sender on the slip. Posted weeks after Corwin died, it says. Weeks. I read that twice.',
      { if: '!crew', say: "Could be junk mail. My luck, it never is. Home, then. Let's see what I've been sent." },
      { if: 'crew', say: "Could be junk mail. My luck, it never is. Home, then, {crew}. Let's see what I've been sent." },
    ],
    next: 'ghost_found',
  },
  {
    id: 'ghost_found', chapter: 6, chapterTitle: CH6, title: 'A PARCEL FOR 449', contact: 'razz', stage: 11,
    objective: 'Open the parcel.', trigger: 'talk', pay: 0,
    lines: [
      "One flat parcel, hand-delivered, no return address. The clerk says a courier left it and didn't wait.",
      'Inside: a star chart, hand-inked. One red route, out past the Maw, ending at a place called Event Horizon Watch.',
      'In the corner, a doodle. A little ship with one bent fin. The same one as on the birthday card in the case.',
      { if: 'cache_found:ok', say: 'Scratched on the cache beacon. I thought it was an old mark. A courier did that.' },
      { if: 'trench_run:ok|trench_run:fail', say: 'And at the mouth of the Seam. Locke read it out to me, and I let it go by like graffiti.' },
      { if: 'crew', say: 'I put it together with {crew} watching. Nobody says a word. Nobody has to.' },
      "Only one person ever signed things to me like that. Corwin's alive. And he owes me a lot of birthday cards.",
    ],
    choices: [
      { text: 'FIND CORWIN', reply: ["Right. I'm not doing this alone. Somebody ought to hear it first. Somebody who'll know what to say."] },
    ],
    next: [
      { if: '!mara_cuts:ok', to: 'ghost_tell' },
      { if: 'met_jax', to: 'ghost_tell_jax' },
      { to: 'ghost_tell_locke' },
    ],
  },
  {
    id: 'ghost_tell', chapter: 6, chapterTitle: CH6, title: 'GHOST TELL', contact: 'mara', stage: 11,
    objective: 'Show Mara the chart.', trigger: 'talk',
    lines: [
      'Say that again, {fullname}. Slowly. With the chart on the table.',
      "The bent-fin ship from the birthday card. I never asked what it meant. It's a doodle, Razz. That's all it is.",
      'No. I read the Korrex log forty times. He is on it. He is on it, and I buried him.',
      '...The paper is real. The ink is his. That stupid fin.',
      { if: 'hive_mara:ok', say: "I listened to his voice on that recorder and thought it was the last of him." },
      "He let me stand there. I'm going to kill him, Razz. Properly, once I've hugged him.",
      "Event Horizon Watch. The Maw. Quiet and out of the way, and he always liked quiet. Go.",
    ],
    choices: [{ text: 'FOLLOW THE CHART', reply: ["Go. Save me the first shout. I mean it.", 'And fly straight. I only just got him back.'] }],
    next: 'event_horizon',
  },
  {
    id: 'ghost_tell_jax', chapter: 6, chapterTitle: CH6, title: 'GHOST TELL', contact: 'jax', stage: 11,
    objective: 'Show Jax the chart.', trigger: 'talk',
    lines: [
      'Dead men do not mail star charts, courier. Of course he is alive. He would have sued the clamp.',
      "I believe you. I believe everything about that man that's inconvenient. Saves time.",
      { if: 'sold_out', say: "Five thousand from Halvarn? Ha. I'm almost proud. Spend it somewhere I can watch." },
      { if: 'end_pawn:ok', say: "My friend in Brightline's flight office says that cache is a ship's drive record. The Spindle. Flies without gates." },
      "Event Horizon Watch. I know the Maw from my Guard days. The Ixara keep a quiet cell there. Quiet hides a man well.",
      "Tell Mara when she's speaking to you again. I'd pay to be in the room.",
    ],
    choices: [{ text: 'FOLLOW THE CHART', reply: ["Go. If it's a trap, I'm unreliable and I'll be late. If it isn't, I'm right behind you.", { if: 'lean:jax', say: "And come back pretty, courier. I'd hate to flirt with a wreck." }] }],
    next: 'event_horizon',
  },
  {
    id: 'ghost_tell_locke', chapter: 6, chapterTitle: CH6, title: 'GHOST TELL', contact: 'locke', stage: 11,
    objective: 'Show Dr. Locke the chart.', trigger: 'talk',
    lines: [
      "A chart signed with a bent fin? Show me. Closer. Oh. Oh, this is wonderful. Terrible, but wonderful!",
      "He's alive, isn't he? He's alive. Of course he is. Nobody builds a cache like that and then just dies.",
      { if: 'end_pawn:ok', say: "And Razz? The cache is a drive record. A ship's: the Spindle, in Graxis's ring. Gate-free, and it works." },
      'The red line ends at Event Horizon Watch. An Ixara listening post, right on the lip of the Maw.',
      "Nobody goes there. That's the whole point of it, Razz. That's the point of him.",
      "And if you can read his fin, so can anyone who has read your file. Fly quiet. Please.",
    ],
    choices: [{ text: 'FOLLOW THE CHART', reply: ["Go. I'll keep my array on the Maw and shout if anything follows you.", "Tell him I have a hundred questions. Then ask him to answer one."] }],
    next: 'event_horizon',
  },
  {
    id: 'event_horizon', chapter: 6, chapterTitle: CH6, title: 'EVENT HORIZON', contact: 'razz', stage: 11, sector: 4,
    objective: 'Follow the chart to Event Horizon Watch.', trigger: 'station', target: 'EVENT HORIZON WATCH',
    lines: [
      'Event Horizon Watch, an Ixara post on the lip of the Maw. The chart ends on its dock. I hail it anyway.',
      "The cell here went silent years ago. The bar talk says it hums, alone. Today it answers.",
      '"UNIT MAY DOCK. WE HAVE BEEN EXPECTING THE FIN."',
      '"WE WENT QUIET BECAUSE WE HEARD THE GATES. ALL OF THEM. THEY HUM. IT HURT THE WHOLE."',
      '"WHEN THE SPINDLE STIRRED, WE SPOKE ALOUD. THE FIRST WORDS IN YEARS. OTHERS HEARD."',
      '"SINCE KORREX WE HAVE HIDDEN A MAN. HE HUMS OFF-KEY. WE ALLOW IT."',
    ],
    next: 'corwin',
  },
  {
    id: 'corwin', chapter: 6, chapterTitle: CH6, title: 'CORWIN VANN', contact: 'corwin', stage: 11,
    objective: 'Hear Corwin out.', trigger: 'talk',
    lines: [
      "Kid. You came. You even opened the parcel. It was addressed to you, so I'll allow it.",
      "The gates drink the sun. I could prove it, Brightline found out, and dead men aren't hunted. So I died. Badly.",
      "Why you? You deliver and never open. The shard needed a carrier nobody would think to watch.",
      "Mara I owe more than an apology. Six years at my wing, and I let her bury me. I'll say it to her face.",
      "And Deke. Hear him out before you hit him. He's the reason I'm still breathing.",
      { if: 'cold', say: "I knew your licence number by heart. Always 449. Always you. I'm sorry I never called." },
      { if: 'warm', say: "If you took it hard, I'm sorry. It was a cheap trick, and I'd do it again." },
      { if: 'doubt', say: "'A docking accident'? You never bought it, did you? I could dock blind drunk in a solar storm. Thank you." },
      { if: 'lean:mara', say: "Mara, is it? It's all over your face. Good taste. She'll hit me first, so stand well back." },
      { if: 'lean:jax', say: "The cell hears everything. A Sunbreaker corsair, unreliable by his own advertising? Charming, I hear. As a warning." },
    ],
    choices: [{ text: 'CALL DEACON', reply: [
      { if: 'crew', say: 'You brought {crew}. Good. Nobody should hear this alone.' },
      'Deke? Time. Tell the kid the rest. The plain version.',
      "The kid's owed it from you, not from me. I'll wait.",
    ] }],
    next: 'confession',
  },
  {
    id: 'confession', chapter: 6, chapterTitle: CH6, title: 'CONFESSION', contact: 'deacon', stage: 11,
    objective: 'Hear Deacon out.', trigger: 'talk',
    lines: [
      "Kid. Corwin says I'm to say it plain. I'm out of practice, so bear with me.",
      "They paid me to kill him. Paid in full, to my account. Bought him a new life and me a bad night's sleep.",
      "Berth ten, the one beside his, was mine. I held the clamp while he walked out the back. So much for 'nowhere near.'",
      { if: 'side:korrex', say: 'Ida Pell was right. I paid the night shift to forget. A man walking out the back, not a man dying.' },
      "'Corwin is... was.' I said that to you at the start. I never was much good at the past tense.",
      { if: 'blame_deacon', say: "Mara told me you named me, once. Fair. I'd built the case against myself, brick by brick." },
      { if: 'defend_deacon', say: "Mara says you stood up for me when I'd given you no reason. That hurts worse than the accusation would." },
      { if: 'tail:fail', say: "When that tail got on you, I ran. If they'd followed me home, they'd have found him. I'd do it again, and hate it." },
      "I'm sorry I let you grieve. That's the whole sentence. I'm sorry.",
    ],
    choices: [
      { text: 'I HEARD YOU', reply: ["Good. Now somebody fly. There's a Brightline hull on the scopes, and I don't like how it's looking at us."] },
      { text: 'WHY NOT TELL ME SOONER?', reply: ["Because a lie that saves a man is a lie nobody pays you for. And you'd have told Mara. You'd have had to.", "Sorry, kid. I'm done lying. Mostly."] },
    ],
    next: 'last_stand',
  },
  {
    id: 'last_stand', chapter: 6, chapterTitle: CH6, title: 'LAST STAND', contact: 'halvarn', stage: 11, sector: 4,
    objective: "Defend Corwin off TITAN'S MAW.", trigger: 'boss', spawn: 'boss',
    target: "TITAN'S MAW", failOnDeath: true,
    lines: [
      "Mr Vann has been dead for some weeks, officially. I would like to arrange it properly.",
      "My people logged a signal nobody could place. It led here. A hive that silent should not be that loud.",
      { if: 'ashgrave:ok', say: 'I left the Ashgrave in a launch. Brightline gave me a larger ship for the inconvenience.' },
      { if: 'ashgrave:captured', say: "Commander Reyes held me. Brightline bought me out, and gave me a larger ship than the one you took." },
      { if: '!ashgrave:ok&!ashgrave:captured', say: 'I have brought the Ashgrave. She has never lost to a courier, and I would rather she did not start.' },
      { if: 'crew', say: 'I see {crew}. They may leave too. I have no quarrel with those who walk away.' },
      'I am here to take Corwin. The design goes in a vault, and when the gates fail we sell the way out. Orderly.',
    ],
    choices: [{ text: 'CORWIN STAYS HERE', reply: ['Then I will collect him. Courteously.', 'Do try to make it brief. I have a great deal to sell.'] }],
    decisive: {
      rec: 'RECOMMENDED: A DESTROYER OR BETTER, MK III UPGRADES, AND ALLIES',
      ask: ["My ship holds off Titan's Maw. I will give you time to say your goodbyes.", 'Send Corwin out and I let you go. Or come and stop me.'],
      again: ['Up again? The Maw does not hurry, and tonight neither do I.', 'Mend your ship and tell me when.'],
      waiting: "BRIGHTLINE HOLDS OFF TITAN'S MAW",
      readyReply: ['Then we begin. I shall be brief.'],
      waitReply: ["Make your arrangements. For once I can afford patience, and Titan's Maw is a patient place."],
      concede: 'LET THEM TAKE HIM',
      concedeReply: ['Thank you. Mr Vann, if you would. This will be quiet.', 'Razz. Do forget the coordinates.'],
      concedeLog: 'LET BRIGHTLINE TAKE CORWIN.',
    },
    next: 'the_choice', captured: 'the_choice', fail: 'end_quiet',
  },
  {
    id: 'the_choice', chapter: 6, chapterTitle: CH6, title: 'THE CHOICE', contact: 'corwin', stage: 11,
    objective: 'Decide what happens to the gate plans.', trigger: 'talk',
    lines: [
      "Everyone who bled for this is listening in. Three roads, kid. All of them cost.",
      'Release it: the Spindle goes to every world that wants it. Most will leave. So will the wrong people.',
      'Shut the gates: my plan. Over the next twenty years they go dark. The sun lives. Five sectors lose their trade.',
      { if: 'sold_out', say: 'Sell it: Brightline will ration the seats. You already know the way to their desk.' },
      { if: '!sold_out', say: 'Sell it: the Guard will pay, and ration the seats to themselves.' },
      { if: '!crew', say: "I have a view, and I'll say it once: release it. But it's your name on the licence. Your call." },
      { if: 'crew', say: "I have a view, and I'll say it once: release it. But you and {crew} vote. Most hands wins; a tie is yours." },
    ],
    choices: [
      { text: 'RELEASE IT', reply: ['Done. Brace for the noise.', "It's the first brave thing I've done in years, and I didn't even do it."], go: 'end_open' },
      { text: 'SHUT THE GATES', reply: ['My plan, then. I will see to the first gate myself.'], go: 'end_dark' },
      { text: 'SELL IT', reply: [
        { if: 'sold_out', say: "Brightline, then. They'll be glad to see you again. I'll draw the invoice." },
        { if: '!sold_out', say: "The Guard, then. Brightline would only bury it deeper. I'll draw the invoice." },
      ], go: 'end_sold' },
    ],
    next: 'end_open',
  },
  {
    id: 'end_open', chapter: 6, chapterTitle: CH6, title: 'OPEN', contact: 'corwin', stage: 11,
    objective: 'Hear Corwin out.', trigger: 'talk', ending: 'THE OPEN SKY',
    epilogue: [
      "Corwin's drawings went out on every channel at once. Within a season, a hundred yards were cutting gate-free hulls.",
      { if: NO_SHARD_CORE, say: "Razz's shard turned the cache's lock, and Dr. Locke put every page out with it." },
      { if: CORE_LOST, say: 'Brightline kept the cache core; Razz kept the shard. Neither opened alone. Corwin drew the Spindle from memory.' },
      { if: SHARD_BACK, say: 'Halvarn took the shard once. It came back to Locke, and she opened the cache for everyone.' },
      { if: SHARD_KEPT, say: 'Brightline kept the shard and the cache. It did not matter: Corwin had flown the Spindle, and drew her from memory.' },
      { if: 'last_stand:captured', say: 'Halvarn is in Razz\'s hands, and what he knows is part of the record now.' },
      { if: 'last_stand:ok', say: "Halvarn's ship went down off Titan's Maw, and Brightline's next fixer has fewer secrets to sell." },
      { if: 'ashgrave:captured', say: "The Ashgrave flies under Razz's colours, and Brightline does not dare ask for her back." },
      "At Orrin's Rest, someone lit a lamp on the quay for the first ship out.",
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "Mother Tallow sold copies of the drawings 'at cost'." },
      { if: 'choice:split', say: 'The crew did not vote as one. They flew together all the same, and that was what Corwin remembered.' },
    ],
    proof: ["Halvarn's kill order went out with the drawings, read aloud by the man it was meant to kill."],
    lines: [
      "It's out. Every dock, every yard, every kitchen table with a welder. The Spindle belongs to everyone.",
      { if: NO_SHARD_CORE, say: "Your shard turned the cache's lock, and Locke pushed the whole record out with it. Not a page held back." },
      { if: CORE_LOST, say: 'Brightline kept the cache core, and you kept the key. Neither opens alone. Lucky I drew the Spindle from memory.' },
      { if: SHARD_BACK, say: 'Halvarn took your shard once. Locke got it back and opened the cache with it. Every page is out.' },
      { if: SHARD_KEPT, say: 'Brightline has your shard. Let them keep it. I flew the Spindle once, and I drew her from memory.' },
      { if: 'last_stand:captured', say: "Halvarn's in your hold, courteous even in irons. I'd keep the key." },
      { if: 'last_stand:ok', say: "His ship's a field of sparks over Titan's Maw. I take no pleasure in that. A little." },
      { if: '!sold_out', say: "Mara's on the other line. She says she'll forgive me by spring. She said it holding a spanner." },
      { if: 'sold_out', say: "Mara isn't on the line. Give her time. I had to." },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "Tallow's already selling copies 'at cost, dear'. I have never been so proud, or so robbed." },
      { if: 'tallow:refused', say: "Tallow's selling copies too, and charging you double. She never forgets a slight." },
      { if: 'choice:split', say: "Your crew didn't all vote the same, I noticed. Good. Nobody should agree about a thing like this." },
    ],
    choices: [{ text: 'LET THEM BUILD', reply: [
      "Go on, kid. Go deliver something. Anything. You're good at it.",
      { if: 'lean:mara&!sold_out', say: "Mara asked me to relay a message, then said never mind. Then: 'Another time, {fullname}.' I'm only the switchboard." },
      { if: 'lean:jax', say: "Strand's on the other line. He says: 'Another time, courier. Save me a dance.' I'm only the switchboard." },
      { if: 'lean:none|lean:mara&sold_out', say: 'Everyone says goodbye. Fly safe. Come and see an old man sometimes. Bring pie.' },
    ] }],
  },
  {
    id: 'end_dark', chapter: 6, chapterTitle: CH6, title: 'DARK', contact: 'corwin', stage: 11,
    objective: 'Hear Corwin out.', trigger: 'talk', ending: 'THE SLOW DARK',
    epilogue: [
      "Over the next twenty years Corwin closed the gates, and the sun held. The outer worlds learned to be small.",
      'The Ixara cell at Event Horizon Watch hummed each gate down, one at a time.',
      { if: NO_SHARD, say: "Razz kept the shard, and the cache stays shut. Nobody flies the Spindle. That was the point." },
      { if: SHARD_BACK, say: 'The shard came back to Locke, and the cache stays shut. The Spindle sleeps in its ring.' },
      { if: SHARD_KEPT, say: 'Brightline kept the shard and the cache record, in a vault, waiting for a dark that never came.' },
      { if: 'last_stand:captured', say: "Halvarn is in Razz's hands, and his sister's lamp at Orrin's Rest burns for a gate that does not open." },
      { if: 'last_stand:ok', say: "Halvarn's flagship is wreckage off Titan's Maw. Brightline has nothing left to sell." },
      { if: 'choice:split', say: 'The crew did not vote as one. They stayed on the same wing through the long dark.' },
    ],
    proof: ["Corwin read Halvarn's kill order into the record himself. Vann. No witnesses. He was the witness."],
    lines: [
      'One gate at a time, kid, over the next twenty years. The sun keeps its light.',
      'Five sectors lose their trade. Their grandchildren will curse my name, and they will be warm.',
      { if: NO_SHARD, say: "Your shard stays in your pocket, and the cache stays shut. No one flies the Spindle." },
      { if: SHARD_BACK, say: "Locke has your shard back, and she's keeping the cache shut. Let the Spindle sleep in her ring." },
      { if: SHARD_KEPT, say: 'Brightline keeps your shard and the cache. Once the sun is safe, nobody needs to buy a way out.' },
      { if: 'last_stand:captured', say: "Halvarn's still in your hold. He asked to see the first gate go dark. I said yes." },
      { if: 'jax:trust', say: "Strand's angry. The Guard meant to abandon the outer worlds, and so, slowly, do I. He's right, and polite." },
      { if: 'deacon_trust|deacon_paid', say: "Deke asked what he'd do with no gates to run cargo through. I said, learn to row." },
      { if: 'choice:split', say: "Your crew didn't all vote the same. Good. Nobody should shut a door like this alone." },
    ],
    choices: [{ text: 'CLOSE THEM', reply: [
      'Go home, kid. Make your deliveries by lane, slow and honest. It will be the only way left.',
      { if: 'lean:mara&!sold_out', say: "Mara asked me to say: 'Another time, {fullname}.' She called it a promise, then took it back. I'm the switchboard." },
      { if: 'lean:jax', say: "Strand says: 'Another time, courier. I'll find you, gates or no gates.' He was shouting. I'm the switchboard." },
      { if: 'lean:none|lean:mara&sold_out', say: 'Everyone says goodbye. Fly safe, kid. Come and see an old man sometimes.' },
    ] }],
  },
  {
    id: 'end_sold', chapter: 6, chapterTitle: CH6, title: 'SOLD', contact: 'corwin', stage: 11,
    objective: 'Hear Corwin out.', trigger: 'talk', ending: 'THE PRICE OF A WAY OUT',
    epilogue: [
      { if: 'sold_out', say: 'Brightline bought the Spindle and priced every seat off the dying worlds. Razz had sold them the key once already.' },
      { if: '!sold_out', say: 'The Guard bought the Spindle, in a plain envelope. The seats went to the inner worlds. Nobody told the outer ones.' },
      { if: NO_SHARD_CORE, say: "Razz's shard turned the cache's lock for the buyer, and the Guard paid extra for the key." },
      { if: CORE_LOST, say: "Brightline kept the cache core. The Guard bought Razz's shard and Corwin's drawings, and locked both away." },
      { if: SHARD_BACK, say: 'Locke had the shard back. The buyer took it, and the cache with it.' },
      { if: all(SHARD_KEPT, 'sold_out'), say: 'Brightline already held the shard and the cache. Now it had the drawings too, all in one vault.' },
      { if: all(SHARD_KEPT, '!sold_out'), say: 'Brightline still held the shard and the cache; the Guard held the drawings. Two vaults kept one secret.' },
      { if: 'last_stand:captured', say: "Halvarn was part of the price: out of Razz's hold, into a quiet room." },
      { if: 'last_stand:ok', say: "Halvarn's name was not on the papers. Nobody at the signing said it aloud." },
      { if: 'choice:split', say: 'The crew did not vote as one. Some of them still will not look at the money.' },
    ],
    proof: ["Halvarn's kill order went into the same vault as the drawings. The buyer insisted."],
    lines: [
      "I said my piece once and won't say it again. Sold. The money's in your account. Don't look at it.",
      { if: 'sold_out', say: "Brightline bought it. You're the first courier to sell Brightline the same thing twice." },
      { if: '!sold_out', say: 'The Guard bought it, via three liaisons who would like to forget your name.' },
      { if: NO_SHARD_CORE, say: "Your shard turned the cache's lock for the buyer. The Guard paid extra for the key." },
      { if: CORE_LOST, say: 'Brightline kept the cache core. The Guard bought your shard and my drawings, and locked both away.' },
      { if: SHARD_BACK, say: 'Locke had your shard back. The buyer took it, and the cache with it.' },
      { if: all(SHARD_KEPT, 'sold_out'), say: 'Brightline already had your shard and the cache. Now it has my drawings too. One vault for the lot.' },
      { if: all(SHARD_KEPT, '!sold_out'), say: 'Brightline still has your shard and the cache. The Guard has my drawings. Two vaults, one secret.' },
      { if: 'last_stand:captured', say: 'The price included Halvarn: out of your hold, into a quiet room. He bowed. Courteous to the end.' },
      { if: 'last_stand:ok', say: "Halvarn's dead. Nobody at the signing said his name. That's how they mourn." },
      { if: '!sold_out', say: "Mara hung up before I'd finished. I don't blame her. I'd have liked to say sorry." },
      { if: 'sold_out', say: "Deke wouldn't take his cut. He says taking Brightline's money twice would cost him his sleep." },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "Tallow takes five percent for 'introductions'. I never asked for introductions." },
    ],
    choices: [{ text: 'THE DEAL IS DONE', reply: [
      "Go, kid. Spend it somewhere honest, if that place still exists.",
      { if: 'lean:mara&!sold_out', say: "Mara left a message and hung up on it. Then: 'Another time, {fullname}.' I'm only the switchboard." },
      { if: 'lean:jax', say: "Strand says: 'Another time, courier. Buy me a drink with it.' I'm only the switchboard." },
      { if: 'lean:none|lean:mara&sold_out', say: 'Everyone says goodbye. Fly safe, kid. I will try not to be a stranger.' },
    ] }],
  },
  {
    id: 'end_quiet', chapter: 6, chapterTitle: CH6, title: 'QUIET', contact: 'razz', stage: 11,
    objective: 'Mark what happened.', trigger: 'talk', ending: 'QUIET AS A VAULT',
    epilogue: [
      'Brightline took Corwin without a shot and buried the Spindle. The gates hum on and the sun dims. Seats are for sale.',
      { if: OPENED, say: "Halvarn had opened the cache already. Now he had the man who could read it." },
      { if: SHARD_HELD, say: 'Halvarn had held the shard all along. All he lacked was the man.' },
      { if: SHARD_BACK, say: 'Locke had the shard back. It did not matter: they did not need it. They had Corwin.' },
      { if: NO_SHARD, say: "Razz still held the shard. It did not matter: they did not need it. They had Corwin." },
      "The seats will be sold orderly. Orrin's Rest will be the last world offered one.",
    ],
    proof: ["Halvarn's kill order was never read out. The one man who could swear to it is in a Brightline room."],
    lines: [
      "They took him without a shot. Halvarn thanked me. That was the worst part.",
      'Corwin said, "Not your fault, kid." It was a lie, and a kind one.',
      { if: OPENED, say: "Halvarn had the cache open already. Now he has the man who can read it." },
      { if: NO_SHARD, say: "I still held the shard. It did not matter. They did not need it. They had Corwin." },
      { if: SHARD_HELD, say: 'Halvarn had held the shard all along. All he lacked was the man.' },
      { if: SHARD_BACK, say: 'Locke had the shard back. It did not matter. They did not need it. They had Corwin.' },
      { if: 'deacon_trust|deacon_paid', say: "Deke sat with his engine off for an hour. Then: 'I took their money once. I won't take it twice.'" },
      { if: '!sold_out', say: 'Mara said she was not angry. She said it three times.' },
      { if: 'sold_out', say: "Mara didn't call. I didn't expect her to." },
      { if: 'jax:trust', say: "Strand said he'd have fought for him if I'd let him. I said I know. Unreliable, but honest." },
      { if: 'crew', say: '{crew} said nothing all the way home. It was the good kind of silence.' },
    ],
    choices: [{ text: 'GO HOME', reply: [
      'Home, then. The parcels still need delivering.',
      { if: 'lean:mara&!sold_out', say: "A message from Mara, late, on the way home: 'Another time, {fullname}.' Not a promise. A light left on." },
      { if: 'lean:jax', say: "Strand sent a bottle with a note: 'Another time, courier.' I kept the bottle." },
      { if: 'lean:none|lean:mara&sold_out', say: 'The lane home has never felt this quiet, and I have flown it alone for years.' },
    ] }],
  },
];

/** Every beat by id. */
export const BEAT: Record<string, Beat> = Object.fromEntries(BEATS.map((b) => [b.id, b]));
export const START = 'call';

// ---- Interludes: the story pauses between chapters (docs/pacing.md) -------------------------------

/**
 * What the story requires before the next chapter. Earnings and jobs count from the start of the pause.
 */
export type Goal =
  | { kind: 'earn' | 'contract' | 'upgrade' | 'repair'; n: number; text: string }
  | { kind: 'rating'; gate: GateId }
  | { kind: 'key'; key: KeyId; n: number; text: string };

/**
 * A pause before a beat (keyed by the beat it waits before). The last beat's contact says why there is time
 * (`close`); the next beat's contact calls when the requirements are met (`call` or `busy`).
 * A check-in while requirements remain uses `gate`.
 */
export interface InterludeDef {
  /** Taken only when this holds (on the flags as the last beat ended). */
  if?: Cond;
  /** Who will call. */
  contact: string;
  /** The journal: why there is time. */
  why: string;
  /** Route variants of `why`: the first whose condition holds is shown instead. */
  whyAlt?: { if: Cond; why: string }[];
  /** Said by the last beat's contact as it ends. */
  close: Line[];
  goals: Goal[];
  /** Seconds until the contact checks in (and again after NOT YET). */
  checkIn: number;
  busy: Line[];
  call: Line[];
  gate: Line[];
  check: Line[];
  goReply: Line[];
  waitReply: Line[];
  /** What the ports in the sector offer meanwhile: whose run it is, and the contract board's words for it. */
  offer: { who: string; deliver: string; bounty: string; bar: string };
}

const GOAL_REPAIR: Goal = { kind: 'repair', n: 1, text: 'REPAIR YOUR HULL TO 100%' };
const ratingGoal = (gate: GateId): Goal => ({ kind: 'rating', gate });
const keyGoal = (key: KeyId): Goal => ({ kind: 'key', key, n: 1, text: `HOLD ${KEYS[key].name}` });
const earn = (n: number): Goal => ({ kind: 'earn', n, text: `EARN ${n} CR` });
const jobs = (n: number): Goal => ({ kind: 'contract', n, text: n === 1 ? 'FINISH A CONTRACT OR SIDE JOB' : `FINISH ${n} CONTRACTS OR SIDE JOBS` });
const kit = (n: number): Goal => ({ kind: 'upgrade', n, text: n === 1 ? 'FIT A GUN OR SYSTEM UPGRADE' : `FIT ${n} LEVELS OF GUN OR SYSTEM UPGRADES` });

export const INTERLUDES: Record<string, InterludeDef> = {
  // Chapter 1 to 2: Deacon watches before he talks.
  deacon_price: {
    contact: 'deacon', checkIn: 240,
    why: 'DEACON WILL NOT NAME HIS PRICE YET. HE SAYS HE IS CHECKING THAT NOBODY FOLLOWED YOU. HONEST COURIER WORK WILL PASS THE TIME, AND A GUN OR SHIELD UPGRADE WOULD NOT HURT.',
    close: [
      "Deacon's people saw you dock. He won't talk to anyone fresh off an estate call until he's sure nobody followed you.",
      "Give him a few days. Earn a little, fit a gun that can bite back, keep your head down. He'll call you.",
    ],
    goals: [earn(600), jobs(1), kit(1), ratingGoal('deacon_price')],
    gate: ["Patience, kid. I'm not stalling. I'm... arranging. Still needed: {missing}."],
    busy: ["Heard you've been busy. Hauling, paying your way, nobody on your tail. Alright. We can talk."],
    call: ["You're keen, I'll give you that. Nobody followed you that I can see. Alright."],
    check: ["It's Deacon. I've watched you long enough. Want to talk now, or keep working a while?"],
    goReply: ['Good. Listen close.'], waitReply: ["Suit yourself. I'm not going anywhere. Call when you're ready."],
    offer: {
      who: 'DEACON', deliver: "A FRIEND OF DEACON'S NEEDS THIS MOVED, QUIET AND QUICK. PAYS OVER THE RATE.",
      bounty: "RAIDERS HAVE BEEN SNIFFING ROUND TRADINGPOST ALPHA. DEACON'S FRIENDS PAY OVER THE BOUNTY TO SEE THEM GONE.",
      bar: "LOOKING FOR WORK? THE CONTRACT BOARD HAS A RUN FROM DEACON'S PEOPLE. THEY PAY OVER THE RATE.",
    },
  },
  // Chapter 2 to 3 (the front door): Reyes's office is slow.
  reyes: {
    contact: 'reyes', checkIn: 360,
    why: "THE NAVY MOVES AT THE SPEED OF PAPERWORK: REYES WILL SEE YOU WHEN THE REQUEST CLEARS. MEANWHILE THE HEAT FROM THE TAIL DIES DOWN, AND REYES READS RECORDS.",
    close: [
      "You made Korrex, and the JUMP CODES are on your board, as promised. Your request is on Reyes's desk now. Days, kid.",
      'Let the heat from that tail die down. Fly some honest work: Reyes reads records.',
    ],
    goals: [earn(1000), jobs(1), GOAL_REPAIR, keyGoal('codes')],
    gate: ["Commander Reyes. Your request is open, and I check records, not intentions. Still outstanding: {missing}."],
    busy: ['This is Commander Reyes. Your record crossed my desk. Clean contracts, debts paid. Unusual for a Vann. Come in.'],
    call: ["This is Commander Reyes. My office tells me you've been asking after me. Very well."],
    check: ['Commander Reyes. Your request has cleared. Shall we talk now, or do you have business elsewhere?'],
    goReply: ["Then let's begin."], waitReply: ["I'll keep the file open. Not forever."],
    offer: {
      who: 'KORREX NAVY', deliver: 'THE NAVY QUARTERMASTER AT KORREX NEEDS THIS MOVED. IT LOOKS GOOD ON A RECORD, AND PAYS OVER THE RATE.',
      bounty: 'THE KORREX PATROL IS STRETCHED THIN. A BOUNTY FLOWN FOR THEM IS NOTED, AND PAID OVER THE RATE.',
      bar: 'THE NAVY IS POSTING WORK ON THE CONTRACT BOARD. IF YOU WANT A CLEAN RECORD, THAT IS WHERE YOU GET ONE.',
    },
  },
  // Chapter 2 to 3 (the back door): Tallow never sees anyone the week they were shot at.
  broker: {
    contact: 'tallow', checkIn: 360,
    why: 'MOTHER TALLOW NEVER SEES ANYONE THE SAME WEEK THEY WERE SHOT AT. LET THE HEAT DIE DOWN, AND EARN: HER PRICES ARE NOT CHEAP.',
    close: [
      "One last thing before I go dark. Tallow doesn't see anyone the same week they've been shot at. Bad for business.",
      "Let the heat die down and earn some coin, kid. Her prices aren't cheap. She'll send for you.",
    ],
    goals: [earn(1200), jobs(1), GOAL_REPAIR],
    gate: ["Mother Tallow, dear. The gossip is free; the rest is not. Still owing, before I'll see you: {missing}."],
    busy: ["My little birds say you've been busy, dear, and paying your way. Come in, come in."],
    call: ['Impatient, dear? Good. Impatience pays my rent.'],
    check: ["Mother Tallow, dear. The heat's off you. Shall we do business, or are you still counting your coin?"],
    goReply: ['Lovely.'], waitReply: ['Take your time, dear. My prices only go up.'],
    offer: {
      who: 'TALLOW', deliver: "ONE OF MOTHER TALLOW'S BUYERS WANTS THIS DELIVERED. NO QUESTIONS, A LITTLE EXTRA.",
      bounty: "RAIDERS ARE CUTTING INTO TALLOW'S TRADE. SHE PAYS OVER THE BOUNTY TO SEE THEM GONE.",
      bar: "MOTHER TALLOW HAS WORK ON THE CONTRACT BOARD. SHE PAYS OVER THE RATE, AND REMEMBERS WHO TOOK IT.",
    },
  },
  // Chapter 3 to 4: Locke needs days to decode the manifest.
  archivist: {
    contact: 'locke', checkIn: 420,
    why: "LOCKE HAS A COPY OF YOUR FRAGMENT AND CORWIN'S GLASSWAKE READINGS. READING ONE AGAINST THE OTHER TAKES DAYS. THE COMBINE IS WATCHING: A SHIP THAT CAN TAKE A HIT WILL HELP.",
    close: [
      { if: 'glasswake:ok', say: 'Docked! Ninefold, the Deep Cantor, is singing it. Listen: "Depositor Vann. Eleven years of readings. We hold them."' },
      { if: 'glasswake:ok', say: '"The sun of Helios dims. The gates are crossed. Each dimming sits beside a crossing, as a note beside a breath."' },
      { if: 'glasswake:ok', say: "Did you hear that? I don't know why yet! And Corwin left a recording, for you." },
      { if: 'glasswake:ok', say: "'Kid. Jump count against sun readings, eleventh year. Every crossing, the sun drops a hair. I hate sums.'" },
      { if: 'glasswake:ok', say: "'Nobody wants to hear the lights are going out. I meant to call you about it. I'm better at jumps than calls.'" },
      { if: 'glasswake:ok', say: "The Cantor loaded Corwin's CLOUD-SKIMMER FIELD into your shields. I need days to read your fragment against this." },
      'Whatever is in it, people have died for it. Get yourself a ship that can take a hit before it is read.',
    ],
    goals: [earn(2000), jobs(1), keyGoal('skimmer'), ratingGoal('archivist')],
    gate: ["Still reading, Razz! Corwin's sums against the fragment, line by line. Still needed: {missing}."],
    busy: ["Razz? I hear you've been busy, and that you're flying something with teeth now. Good. You may want it."],
    call: ["Razz? I'm not done with the readings, but I'm done enough."],
    check: ["Razz, it's Locke. I've read enough to frighten myself. Come now, or work a while longer?"],
    goReply: ['Good. Quickly, then.'], waitReply: ['Of course. It has waited this long. Fly safe.'],
    offer: {
      who: 'HELIX', deliver: 'THE LAB AT RESEARCH STATION HELIX NEEDS SUPPLIES. THE RESEARCH GRANT PAYS OVER THE RATE.',
      bounty: 'RAIDERS HAVE BEEN SHADOWING SURVEY SHIPS. THE LAB AT HELIX PAYS OVER THE BOUNTY TO SEE THEM GONE.',
      bar: 'THE LAB AT HELIX IS POSTING WORK ON THE CONTRACT BOARD. GRANT MONEY: IT PAYS OVER THE RATE.',
    },
  },
  // Chapter 4, before the hive: Locke pulls the Kaelos survey's sky readings before Razz rides the cloud down.
  hive_descent: {
    contact: 'locke', checkIn: 300,
    why: "LOCKE WANTS THE KAELOS SURVEY'S SKY READINGS BEFORE YOU RIDE THE CLOUD DOWN. THE SWARM OVER LUMEN SHARD IS THICK: BRING A HULL THAT CAN TAKE IT.",
    close: ["A day or two. Use it. Whatever flies over that Shard bites, so bring a ship that bites back."],
    goals: [earn(1500), jobs(1), GOAL_REPAIR, ratingGoal('hive_descent')],
    gate: ["Still pulling the survey together, Razz, and you're not ready either. Still needed: {missing}."],
    busy: ["Razz? I have the sky readings, and I hear your ship has teeth now. Good. It's going to need them."],
    call: ["Razz? The readings are rough, but they'll do. Let's not keep Corwin waiting."],
    check: ["Razz, it's Locke. The survey's in. Ready to go down, or do you want a little longer?"],
    goReply: ['Good. Ride the cloud down, and mind the sky.'], waitReply: ["Of course. The Shard isn't going anywhere."],
    offer: {
      who: 'KAELOS', deliver: 'THE KAELOS SURVEY TEAM NEEDS SUPPLIES BEFORE THE SHARD RUN. THEIR GRANT PAYS OVER THE RATE.',
      bounty: 'RAIDERS HAVE BEEN PICKING OFF SURVEY DRONES. THE KAELOS SURVEY PAYS OVER THE BOUNTY TO SEE THEM GONE.',
      bar: 'THE KAELOS SURVEY IS POSTING WORK ON THE CONTRACT BOARD. IT PAYS OVER THE RATE.',
    },
  },
  // Chapter 4 to 5: the Combine regroups after Graxis.
  offer: {
    contact: 'halvarn', checkIn: 480,
    why: 'THE BRIGHTLINE COMBINE WILL REGROUP BEFORE IT COMES AT YOU AGAIN, AND IT WILL COME. EARN WHAT YOU CAN AND REPAIR YOUR HULL. THE FIGHTS AHEAD RECOMMEND A DESTROYER.',
    close: [
      { if: 'hive_mara:ok&!cache_lost:fail', say: 'One practical thing before I go.' },
      { if: 'hive_mara:ok&!cache_lost:fail', say: "The Combine lost face at Graxis, and now there's a recorder with their fixer's seal on it." },
      { if: 'hive_mara:ok&!cache_lost:fail', say: "They'll pull back and regroup before they come at you again. They will come, though." },
      { if: 'hive_mara:ok&cache_lost:fail', say: 'One practical thing before I go.' },
      { if: 'hive_mara:ok&cache_lost:fail', say: "The Combine has the core of that cache, and it's no use to them without your shard." },
      { if: 'hive_mara:ok&cache_lost:fail', say: "They'll regroup, and then they'll come for the key. That's you." },
      { if: 'hive_mara:ok', say: 'So use the time. Earn what you can, and get a better hull under you, with better shields on it.' },
      { if: 'hive_mara:ok', say: "With these people it's always a call first. When it comes, I want you able to say no and live through it." },
      { if: '!hive_mara:ok&!cache_lost:fail', say: 'In the meantime, please be careful.' },
      { if: '!hive_mara:ok&!cache_lost:fail', say: "The Combine lost face at Graxis, and people like that don't simply go home." },
      { if: '!hive_mara:ok&!cache_lost:fail', say: "They'll regroup before they come at you again, and I'm quite sure they will come." },
      { if: '!hive_mara:ok&cache_lost:fail', say: 'In the meantime, please be careful.' },
      { if: '!hive_mara:ok&cache_lost:fail', say: "The Combine has the core, but it hasn't got your shard, and the one is no use without the other." },
      { if: '!hive_mara:ok&cache_lost:fail', say: "They'll regroup, and then they'll come for the key." },
      { if: '!hive_mara:ok', say: 'So do use the time. A better hull, and better shields, and money put by.' },
      { if: '!hive_mara:ok', say: "I think they'll call you before they do anything else, and I want you able to say no to them." },
    ],
    goals: [earn(2500), jobs(1), GOAL_REPAIR, ratingGoal('offer')],
    gate: [
      "You don't know this voice yet, Razz. You will. I call on people when they are ready for me: {missing}.",
    ],
    busy: [
      'Good evening, Razz. This is not a channel you gave out, I know, and I apologise for the liberty.',
      'I waited until you were in good repair and good funds. I dislike bargaining with desperate people.',
      'Indulge me for a moment.',
    ],
    call: [
      "Ah. You've opened the channel yourself. Then you have been expecting somebody, I think,",
      "even if you couldn't have said who. Good evening, Razz.",
    ],
    check: [
      'Good evening, Razz. A patient man would have waited longer for you to be ready.',
      "I am not one, though I'm told I pass for it. Shall we talk now?",
    ],
    goReply: ['Good. Then let us be civilised about it, for as long as we are able.'], waitReply: ['A few more days, then. I ought to tell you that my price only goes down from here.'],
    offer: {
      who: "MARA'S FRIENDS", deliver: "MARA'S FRIENDS ON THE LANES NEED THIS MOVED BEFORE THE COMBINE NOTICES. THEY PAY WELL.",
      bounty: "COMBINE-PAID RAIDERS ARE TESTING THE LANES. MARA'S FRIENDS PAY OVER THE BOUNTY TO SEE THEM GONE.",
      bar: "FRIENDS OF MARA JANE ARE POSTING WORK ON THE CONTRACT BOARD. GOOD PAY, AND IT KEEPS THE COMBINE HONEST.",
    },
  },
  // Chapter 5, before the Ashgrave arc: Locke works out how to reach Halvarn behind the Spindle's ward.
  trench_run: {
    contact: 'locke', checkIn: 480,
    why: 'HALVARN HAS GONE TO GROUND AT GRAXIS BEHIND SOMETHING DR LOCKE CALLS A WARD. SHE NEEDS DAYS TO FIND A WAY IN. THEN IT IS HIS FLAGSHIP, THE ASHGRAVE: A DESTROYER AND UPGRADES ARE RECOMMENDED.',
    whyAlt: [{ if: 'sold_out', why: "DR LOCKE WILL STILL WORK WITH YOU, BRIGHTLINE'S MONEY AND ALL, BUT WARILY. SHE NEEDS DAYS TO FIND A WAY PAST HALVARN'S WARD. THEN HIS FLAGSHIP, THE ASHGRAVE: A DESTROYER AND UPGRADES ARE RECOMMENDED." }],
    close: [
      { if: 'mara_run:ok&!mara:pod&!mara:alone', say: "We're in. Shipyard Delta, safe and docked." },
      { if: 'mara_run:ok&!mara:pod&!mara:alone', say: "Thank you, Razz. That was good flying, and I don't say so often." },
      { if: 'mara_run:ok&!mara:pod&!mara:alone', say: "The Ossar are already arguing about where to put guns on the Lantern. Nobody has asked me, and she's my ship." },
      { if: 'mara:pod', say: "Razz? I'm in a pod off Delta, and the Lantern is in pieces all round me." },
      { if: 'mara:pod', say: "The Ossar are sending a tug to fish me out. I'm fine. Mostly." },
      { if: 'mara:pod', say: "Don't say anything kind to me. I haven't the room for it just now." },
      { if: 'mara:alone', say: 'I made Delta on my own, {fullname}, through the interceptors, with nobody on my wing.' },
      { if: 'mara:alone', say: "I'm not asking what happened to you back there. I'd rather not do it again, that's all." },
      { if: 'shard_taken:ok', say: 'You made it. Good. The Ossar have a berth for you,' },
      { if: 'shard_taken:ok', say: "and their foreman wants to shake the hand of Corwin's kin. Let him. He has waited years to pay somebody back." },
      { if: '!sold_out', say: "Here's where we stand. Halvarn is at Graxis," },
      { if: '!sold_out', say: 'sitting behind something Locke calls a ward, and nothing she knows of gets through it.' },
      { if: '!sold_out', say: 'She needs days to find a way in. The one piece of luck is that his cutters need just as long.' },
      { if: '!sold_out', say: 'So use the days, Razz. Get into a destroyer if you can afford one,' },
      { if: '!sold_out', say: 'fit what upgrades you can, and get the hull sound.' },
      { if: '!sold_out', say: "When Locke calls, it's his flagship we go up against. The Ashgrave." },
      { if: 'sold_out', say: 'While I look for the way in, please spend the days well.' },
      { if: 'sold_out', say: 'A destroyer, if you can run to one, and upgrades, and a sound hull.' },
      { if: 'sold_out', say: "You have five thousand of Brightline's credits. I can't think of a better use for them." },
    ],
    goals: [jobs(1), GOAL_REPAIR, ratingGoal('trench_run')],
    gate: [
      "It's Locke. His cutters are slow, Razz, and what guards him isn't kind. I'll call when you're ready: {missing}.",
    ],
    busy: [
      { if: '!sold_out', say: "Razz, it's Locke. Mara tells me you've been at the shipyards," },
      { if: '!sold_out', say: "and that the ship looks the better for it. Good. I've found the way in." },
      { if: '!sold_out', say: "It isn't a nice one, so I'm glad you'll be going armed." },
      { if: 'sold_out', say: "Razz, it's Locke. I see Brightline's money has gone into a hull." },
      { if: 'sold_out', say: "It looks better there than it would in a pocket, and I didn't expect that of you." },
      { if: 'sold_out', say: "I've found the way in. Come armed." },
    ],
    call: [
      { if: '!sold_out', say: "Razz! You're ready early. Good, because so am I, very nearly." },
      { if: '!sold_out', say: "I've found the way in, and I've been sitting here wondering how on earth to tell you about it." },
      { if: 'sold_out', say: "Razz. It's Locke. You're ready early, and I'm still deciding what to make of you." },
      { if: 'sold_out', say: 'I do have the way in, though, and there is nobody else I can give it to.' },
    ],
    check: [
      { if: '!sold_out', say: "Razz, it's Locke. I know how to reach him now." },
      { if: '!sold_out', say: 'Do you want to go, or do you need longer? Say so if you do.' },
      { if: 'sold_out', say: "It's Locke. I know how to get past his ward." },
      { if: 'sold_out', say: "Will you go now, or do you want longer? I'll wait. Warily, but I'll wait." },
    ],
    goReply: [
      { if: '!sold_out', say: "Then here's how. Stay on the channel, because it takes some telling." },
      { if: 'sold_out', say: 'Then listen closely, please. I would very much like to be right about you.' },
    ],
    waitReply: [
      { if: '!sold_out', say: "Then I'll keep watching Graxis. His cutters are slow, thank goodness." },
      { if: '!sold_out', say: "Call me the moment you're ready." },
      { if: 'sold_out', say: "Take the time. His cutters are slow, and I'll keep one eye on Graxis." },
      { if: 'sold_out', say: "The other one stays on you, I'm afraid." },
    ],
    offer: {
      who: 'SHIPYARD DELTA', deliver: 'THE OSSAR AT SHIPYARD DELTA OWED CORWIN. THEY PAY OVER THE RATE FOR THIS RUN.',
      bounty: 'COMBINE OUTRIDERS ARE PROBING THE LANES ROUND GRAXIS. THE OSSAR PAY OVER THE BOUNTY TO SEE THEM GONE.',
      bar: 'THE OSSAR AT SHIPYARD DELTA ARE POSTING WORK ON THE CONTRACT BOARD. THEY PAY WELL. THEY REMEMBER CORWIN.',
    },
  },
  // Chapter 5 to 6: a chance to repair and earn some credits before returning home.
  ghost_signal: {
    contact: 'razz', checkIn: 300,
    why: 'THE FIGHT IS OVER, BUT A SIGNAL NOBODY CAN PLACE IS STILL OUT THERE. MEND THE SHIP, ARM IT FOR WHATEVER SENT THAT SIGNAL, EARN SOMETHING, AND GO HOME TO KESTREL HAVEN.',
    close: [
      { if: 'end_legacy:ok', say: "Go home, Razz. Kestrel Haven. Mend the ship and sleep. Whatever Locke heard out there can wait a week." },
      { if: 'end_captain:ok', say: "That is all from Korrex. Patch your hull and go home first, courier. The signal will keep." },
      { if: 'end_ashes:ok', say: "Go home and rest, Razz. I'll keep my array on that signal. Call if the sky does anything odd." },
      { if: 'end_escape:ok', say: "Mend the ship first, Razz. Whatever that signal is, it will still be there when you're home." },
      { if: '!end_legacy:ok&!end_captain:ok&!end_ashes:ok&!end_escape:ok', say: "Go home, Razz. I would rather not have to take an interest in you again." },
    ],
    goals: [GOAL_REPAIR, earn(1000), jobs(1), ratingGoal('ghost_signal')],
    gate: ["Not yet. I'm not flying home in this until I've seen to it: {missing}."],
    busy: ['Hull patched, pockets fuller. Time I slept in my own bunk at Kestrel Haven.'],
    call: ['Right. Kestrel Haven. My own dock, my own bunk, and nobody shooting at either.'],
    check: ['Hull mended and pockets fed. Time to go home, or one more lap first?'],
    goReply: ['Home. Dust the doormat.'],
    waitReply: ["A little longer. Home isn't going anywhere."],
    offer: {
      who: 'KESTREL HAVEN',
      deliver: 'KESTREL HAVEN HAS A RUN FOR A COURIER WHO KNOWS THE DOCKS. IT PAYS OVER THE RATE FOR LOCAL HANDS.',
      bounty: 'PIRATES ARE LOITERING ON THE LANES OFF KESTREL HAVEN. THE DOCKMASTER PAYS OVER THE BOUNTY.',
      bar: 'KESTREL HAVEN POSTS WORK ON THE CONTRACT BOARD. THE OLD HANDS REMEMBER LICENCE 449. THEY PAY ON TIME.',
    },
  },
};
/** Seconds into an interlude before its contact will call because the goals are met (never at once). */
export const INTERLUDE_MIN = 20;
/** What a contract fitted to an interlude pays, times the board's rate. */
export const INTERLUDE_PAY = 1.5;

/** The pause in progress, as saved. */
export interface InterludeSave {
  /** Who said why (the last beat's contact). */
  by: string;
  /** Seconds since it began; seconds at which the contact checks in next. */
  t: number;
  next: number;
  /** Credits earned and jobs finished since it began. */
  earned: number;
  jobs: number;
  /** Razz said NOT YET: from then on only the check-ins call (not the goals). */
  hush?: boolean;
}
/** The original twelve-beat line, for saves made before the story branched. */
export const LEGACY = ['call', 'deacon_meet', 'deacon_price', 'tail', 'manifest_lead', 'reyes', 'archivist', 'graxis_run', 'offer', 'hunted', 'ashgrave', 'end_legacy'];
const STAGE_CHAPTER = [1, 1, 2, 2, 2, 3, 4, 4, 5, 5, 5, 5];

/** The chapter a story stage belongs to (the jump menu says which chapter opens a route). */
export function chapterOfStage(stage: number): number {
  return STAGE_CHAPTER[Math.max(0, Math.min(STAGE_CHAPTER.length - 1, Math.floor(stage)))];
}

/** The tag the world gives ships a beat sends in. */
export function spawnTag(s: Spawn): string {
  return s === 'enforcers' ? 'enforcer' : s === 'flagship' ? 'boss' : s;
}

/**
 * What a beat pays when it is done: 500 credits a chapter (twice what it was). A run that wins its fights,
 * bribes Reyes, skips the hive and refuses Halvarn has about 14,000 credits on reaching chapter 5 and about
 * 16,500 once Halvarn's offer is heard: a destroyer (14,000) and a first system upgrade (840), with some over
 * for repairs. (docs/story-review.md had it at about 9,000: a frigate and nothing more.)
 */
export const STORY_PAY = 500;
export function storyPay(b: Beat): number {
  return b.pay ?? STORY_PAY * b.chapter;
}

export const RETIRED_BEATS = ['long_call', 'long_trail', 'long_found', 'reckoning', 'end_reckoning', 'end_loose'];
const OLD_ENDINGS = ['end_legacy', 'end_captain', 'end_ashes', 'end_escape', 'end_pawn', 'end_reckoning', 'end_loose'];
const MIGRATED_CHECK_IN = 20;
/** In a session: seconds after a pilot of the party launches before a decisive beat that waits asks again (the lift-off). */
export const RELAUNCH_ASK = 4;
/** A session's campaign id (Story.campaign): lower-case letters and digits. */
export const CAMPAIGN_ID = /^[a-z0-9]{1,16}$/;
/** A new campaign's id. */
export function newCampaign(): string {
  return Math.floor(Math.random() * 36 ** 8).toString(36).padStart(8, '0');
}

/** Seconds as M:SS. */
export function clockText(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** What the world needs from the story, and what the story asks of the world. */
export interface StoryHost {
  /** Send in a beat's ships. False: not now (try again next frame), e.g. not in the sector they fly in. */
  spawnStoryShips(kind: Spawn): boolean | void;
  /** Distance from the player to a named station or planet (Infinity if unknown). */
  distanceTo(name: string, kind: 'station' | 'planet'): number;
  /** Whether a pilot of the party is docked at the named station. */
  storyDocked?(name: string): boolean;
  /** Whether the host pilot cannot dock at the named station (of `sector`, default 0) now: hostile standing, or no clearance. */
  storyBarred?(name: string, sector?: number): boolean;
  /**
   * Pay the beat's credits (or a contact's). `key` names the payout ('beat:<id>', or '<beat>:<reply>'): in a
   * session a guest is paid each payout of the campaign once (World.storyPayees).
   */
  storyReward(credits: number, text: string, key?: string): void;
  /** An objective failed: say so. */
  storyFailed?(text: string): void;
  /** A failed beat's ships leave (a tail that got away, a flagship that ran); a retried beat's withdraw. */
  storyDismiss?(tag: string): void;
  /** A decisive beat goes back to waiting for Razz (shot down, or the Seam's clock ran out): say so. */
  storyRetry?(text: string): void;
  /** Whether Razz is in flight and alive (the contact asks for READY again only then). */
  storyFlying?(): boolean;
  /** The class of hull Razz flies now (lines that mention the ship read it as the beat begins). */
  storyHull?(): 'shuttle' | 'fighter' | 'transport' | 'warship';
  /** Guests' pilot names in join order. */
  storyCrew?(): string[];
  storyLook?(): 'm' | 'f';
  storyRace?(): number;
  /** Whether story clocks run now (in flight; not in port or aboard a boarded ship). */
  storyClock?(): boolean;
  /** Credits on hand: a reply that costs money is offered only when Razz can pay. */
  funds?(): number;
  /** What an interlude counts as earned: in a session, the whole party's credits (any rise in them); else `funds`. */
  partyFunds?(): number;
  /** Fitted upgrade levels and whether the hull is at 100%. */
  storyKit?(): { upgrades: number; repaired: boolean };
  readonly difficulty?: number;
  readonly storyScale?: number;
  /** The party's summed ship rating (rating.ts), read by the chapter gates. */
  storyRating?(): number;
}

/**
 * The story as a session's host tells its guests (net/session.ts 'st' and 'sc'; docs/coop-story.md): the
 * record (beat, flags, journal, interlude) when it changes, and the channel (what is said, the replies, the
 * votes, the clock, the goals, the story's ships' tags) as it goes. A guest's Story takes them as they are.
 */
export interface StoryRecord {
  id: string;
  flags: string[];
  log: string[];
  complete: boolean;
  ending: string;
  il: InterludeSave | null;
  retries: number;
  /** Running side episode (`beat` in SIDE), or offering episode (`beat` === '') during `ilPhase === 'offer'`. */
  side?: { ep: string; beat: string };
}
export interface StoryChannel {
  line: number;
  script: string[];
  /** Each line's own speaker (a CONTACTS key; '' = the beat's contact) and recording flag, parallel to `script`. Optional: an older peer sends none. */
  who?: string[];
  rec?: boolean[];
  mode: 'lines' | 'choice' | 'reply';
  said: string;
  /** The replies on offer (their words). */
  offered: string[];
  serial: number;
  ready: boolean;
  asking: boolean;
  live: boolean;
  ilPhase: 'wait' | 'close' | 'call' | 'check' | 'offer' | 'side';
  /** Whole seconds on the beat's clock (-1: none), and the kills counted. */
  timer: number;
  kills: number;
  /** The objective flash: its count (a new one shows), whether it was a success, what it says. */
  flash: [number, number, string];
  goals: { text: string; done: boolean; progress: string; n?: number; have?: number; target?: number }[];
  /** The party's votes (game/coopStory.ts). */
  vote: CoopVotes | null;
  /** The story's ships here: [ship id on the host, tag]. */
  tags: [number, string][];
}
/** A session's votes as every pilot sees them (game/coopStory.ts). */
export interface CoopVotes {
  /** [pilot id, reply index] for each pilot who has picked. */
  votes: [number, number][];
  /** Seconds left before the vote is counted (-1: nobody has voted yet). */
  left: number;
  /** On a ready check: seconds until the host's READY starts the fight anyway (-1: the host has not said READY). */
  hostReady: number;
  /** Pilots who have asked to CONTINUE THE STORY (an interlude), and how many pilots are in the party. */
  cont: number[];
  party: number;
}

/** The story in a saved game. */
export interface StorySave {
  id: string;
  /** Present on saves written with key-based locks. */
  keys?: 1;
  flags: string[];
  /** Seconds left on the beat's clock (-1: none). */
  timer: number;
  log: string[];
  complete: boolean;
  /** The ending reached (its beat id), or ''. */
  ending: string;
  /** Once-per-campaign reply keys for payments ('beat:reply') and lean ('lean:beat:reply'). */
  paid?: string[];
  /** Romance counts in Mara, Jax order. */
  lean?: [number, number];
  /** The authored text of the committed answer whose reply is still playing. */
  reply?: string;
  /** An interlude before beat `id` (its flags and record are as they stand, not as a beat began). */
  interlude?: InterludeSave;
  /** A side episode beat running inside `interlude`, replayed from its start on load. */
  side?: { ep: string; beat: string };
  /** Side episodes put off (LATER, a failure, LEAVE THE SIDE STORY) with the job count they were put off at: offered again after the next job. */
  deferred?: [string, number][];
  /** A session's campaign: its id, under which a guest's record of story payouts is kept (World.storyPayees). */
  campaign?: string;
}

export class Story {
  /** The current beat's id (once complete: the ending's). */
  id = START;
  /** Index of the comms line being shown; -1 when the channel is closed. */
  line = -1;
  /** What is being said: the beat's own lines, or the contact's answer to a reply. */
  private script: string[] = [];
  /** Per line of the script: its own speaker ('' = the beat's contact) and whether it is a recording. */
  private scriptWho: string[] = [];
  private scriptRec: boolean[] = [];
  private mode: 'lines' | 'choice' | 'reply' = 'lines';
  /** Highlighted reply while choosing, and the reply Razz gave (shown above the answer). */
  choiceSel = 0;
  said = '';
  private offered: (Choice & { source?: Choice })[] = [];
  private replyChoice: Choice | null = null;
  private pendingSpawn: Spawn | null = null;
  /** Typewriter progress (characters shown). */
  chars = 0;
  kills = 0;
  complete = false;
  /** The ending reached (its beat id), once complete. */
  ending = '';
  /** Seconds the objective flash stays up, and what it says. */
  flash = 0;
  flashOk = true;
  flashText = '';
  readonly flags = new Set<string>();
  lean = { mara: 0, jax: 0 };
  /** The journal's record of key decisions and outcomes, oldest first. */
  readonly log: string[] = [];
  /** Seconds left on the beat's clock (-1: none). */
  timer = -1;
  /** Counts each new line on the channel (the world plays a transmission sound on each). */
  serial = 0;
  /** The mission is under way: the contact has finished (clocks run, being shot down counts). */
  private live = false;
  /** Where a reply on a 'talk' beat chose to go. */
  private go: string | null = null;
  /** The flags and the length of the record as the beat began: a save replays the beat from there. */
  private entryFlags: string[] = [];
  private entryLog = 0;
  /** Once-per-campaign reply keys for payments and lean. */
  private readonly paid = new Set<string>();
  /** A decisive beat: Razz has answered READY (always true on any other beat). */
  ready = true;
  /** Times Razz has been sent back to try a decisive beat again (the Seam watches it: trench.ts). */
  retries = 0;
  /** The READY prompt is what is on the channel now. */
  private asking = false;
  /** What the READY prompt's answer does, once its reply has been heard. */
  private act: Choice['act'] | null = null;
  /** Seconds until the contact asks again after a retry (-1: not waiting to). */
  private askIn = -1;
  /** The record the next outcome leaves instead of the beat's own (the escort's true end, a concession...). */
  private logNext: string | null = null;
  /** Whether Razz was in flight last frame (launching while a decisive beat waits brings the question back). */
  private wasFlying = true;
  /** An interlude: the story waits before beat `id` (INTERLUDES), with what Razz has done meanwhile. */
  private il: InterludeSave | null = null;
  /** A side episode running inside the current interlude (`id` and `il` stay unchanged). */
  side: { ep: string; beat: string } | null = null;
  /** Episode currently ringing an offer call on the channel. */
  private offerEp: string | null = null;
  /** `il.jobs` count when an episode of this interlude was declined or failed (re-offered once `il.jobs` rises). */
  private readonly sideDeferred = new Map<string, number>();
  /** What an interlude has on the channel: why there is time ('close'), the contact's call, the check-in, or a side episode. */
  private ilPhase: StoryChannel['ilPhase'] | 'gate' = 'wait';
  /** What the check-in's or side offer's answer does, once its reply has been heard. */
  private ilAct: 'ready' | 'wait' | 'take' | 'later' | null = null;
  /** Credits on hand last frame (-1: not read yet): what an interlude counts as earned. */
  private lastFunds = -1;

  /** False in a world that has no story (a multiplayer sandbox): no beat, no contact, nothing to wait for. */
  active = true;
  /** Counts objective flashes (a guest shows a new one when it changes). */
  flashSeq = 0;
  /**
   * A guest's copy of the host's story (net 'st'/'sc'): it decides nothing. Talking, picking, hailing and
   * CONTINUE go to the host through `relay`; what is shown is the host's word.
   */
  mirror = false;
  relay: ((what: 'adv' | 'vote' | 'hail' | 'go', i?: number) => void) | null = null;
  /** In a session: the party's votes on the replies, the ready check and CONTINUE (null in single player). */
  coop: CoopVotes | null = null;
  /** A guest's: the goals as the host reads them for the party, and the story's ships' tags. */
  private wiredGoals: StoryChannel['goals'] = [];
  wiredTags: [number, string][] = [];
  /** A guest's copy has had the host's channel at least once. */
  private heard = false;
  /** A guest's copy: the replies (by their serial) this machine's pilot has picked one of (World.storyVoted). */
  votedOn = -1;
  /**
   * A session's campaign (docs/coop-story.md): an id made when a session starts its story, kept in its save.
   * A guest is paid each of its payouts once, whatever save the host loads (World.storyPayees). '' alone.
   */
  campaign = '';

  constructor(private host: StoryHost) {}

  /** Switch the story off for good: this world plays without one. */
  off(): void {
    this.abortSide();
    this.sideDeferred.clear();
    this.active = false;
    this.line = -1;
    this.mode = 'lines';
    this.timer = -1;
    this.pendingSpawn = null;
  }

  /** The beat under way (null at an ending, in an interlude, or with no story). */
  get current(): Beat | null {
    return this.complete || !this.active || this.il ? null : BEAT[this.id] ?? null;
  }

  /** The side episode beat running inside the current interlude, or null. */
  get sideBeat(): Beat | null {
    return this.active && this.il && this.side ? SIDE[this.side.beat] ?? null : null;
  }

  /** The side episode running inside the current interlude, or null. */
  get episode(): EpisodeDef | null {
    return this.active && this.il && this.side ? EPISODE[this.side.ep] ?? null : null;
  }

  /** Unlocked or offering episode in this interlude when none is currently running (for the journal). */
  get pendingEpisode(): EpisodeDef | null {
    if (!this.active || !this.il || this.side) return null;
    if (this.ilPhase === 'offer' && this.offerEp) return EPISODE[this.offerEp] ?? null;
    const met = this.goalsMet;
    for (const ep of EPISODES) {
      // (An episode that could not be finished, its dock barred to the host, is not promised: nextEpisode skips it too.)
      if (ep.interlude === this.id && !this.flags.has(`side:${ep.id}`) && !this.episodeBarred(ep) && (this.il.jobs >= ep.unlock || met)) return ep;
    }
    return null;
  }

  /** A side episode's contact is on the line offering it (TAKE IT or LATER): CONTINUE waits until it is answered. */
  get offering(): boolean {
    return this.ilPhase === 'offer';
  }

  /** Whether the episode `pendingEpisode` names was put off: its contact calls again after the next job. */
  get pendingDeferred(): boolean {
    const ep = this.pendingEpisode, def = ep ? this.sideDeferred.get(ep.id) : undefined;
    return def !== undefined && !!this.il && this.il.jobs <= def;
  }

  /** The beat actually being played: the active side beat in an interlude, else `current`. */
  get playing(): Beat | null {
    return this.sideBeat ?? this.current;
  }

  /** Last Stand uses Brightline's flagship if the Ashgrave was destroyed or taken. */
  get currentSpawn(): Spawn | undefined {
    const b = this.playing;
    if (b?.id === 'last_stand' && this.test('ashgrave:ok|ashgrave:captured')) return 'flagship';
    return b?.spawn;
  }

  /** The interlude the story is in (it waits before beat `id`), or null. */
  get interlude(): InterludeDef | null {
    return this.active && this.il ? INTERLUDES[this.id] ?? null : null;
  }

  /** Who is on the channel (or would be): the beat's contact; in an interlude, the side contact, who says why, or who calls. */
  get speaker(): string {
    const own = this.line >= 0 ? this.scriptWho[this.line] : '';
    if (own && Object.prototype.hasOwnProperty.call(CONTACTS, own)) return own;
    if (this.il) {
      if (this.sideBeat) return this.sideBeat.contact;
      if (this.ilPhase === 'offer' && this.offerEp) return EPISODE[this.offerEp]?.contact ?? '';
      return this.ilPhase === 'close' ? this.il.by : INTERLUDES[this.id]?.contact ?? '';
    }
    return this.current?.contact ?? '';
  }

  /** An interlude's goals, live: what each asks, whether it is done, and how far along ('420/600', or ''). */
  get goals(): StoryChannel['goals'] {
    if (this.mirror) return this.interlude ? this.wiredGoals : [];
    const d = this.interlude, il = this.il;
    if (!d || !il) return [];
    const k = this.host.storyKit?.();
    const of = (have: number, n: number) => ({ done: have >= n, progress: `${Math.min(Math.floor(have), n)}/${n}` });
    return d.goals.map((g) => {
      if (g.kind === 'rating') {
        const difficulty = this.host.difficulty ?? D_NORMAL;
        const allies = g.gate === 'trench_run' || g.gate === 'ghost_signal' ? storyAllies(this.flags).count : 0;
        const row = GATE_BARS[g.gate].bars[difficulty];
        const n = row?.[Math.max(0, Math.min(row.length - 1, Math.floor(allies)))];
        if (!Number.isFinite(n)) {
          return { text: 'SHIP RATING BAR UNAVAILABLE', done: false, progress: '' };
        }
        const target = Math.ceil(n * (this.host.storyScale ?? 1));
        const have = this.host.storyRating?.() ?? 0;
        return { n, have, target, text: `SHIP RATING ${have} / ${target}`, done: have >= target, progress: '' };
      }
      const r = g.kind === 'earn' ? of(il.earned, g.n) : g.kind === 'contract' ? of(il.jobs, g.n) : g.kind === 'upgrade' ? of(k?.upgrades ?? 0, g.n)
        : { done: g.kind === 'key' ? this.hasKey(g.key) : !!k?.repaired, progress: '' };
      return { text: g.text, ...r };
    });
  }

  /** What still keeps this chapter from opening. */
  missing(): string[] {
    return this.goals.filter((g) => !g.done).map((g) => g.progress ? `${g.text} (${g.progress})` : g.text);
  }

  /** Every goal of the interlude is met. */
  get goalsMet(): boolean {
    const g = this.goals;
    return g.length > 0 && g.every((x) => x.done);
  }

  /** The party changed (a pilot joined a session, with their own purse): what they brought is not earned. */
  resetFunds(): void {
    this.lastFunds = -1;
  }

  /** A contract or side job was finished (an interlude counts them). */
  noteJob(): void {
    if (this.il && !this.mirror) this.il.jobs++;
  }

  /**
   * Razz chooses to go on (the journal's CONTINUE THE STORY): the contact calls now, and the next beat follows.
   * False if the chapter is gated, there is no interlude, or a call is already on the channel.
   */
  continueStory(): boolean {
    const d = this.interlude;
    if (!d || !this.goalsMet || this.side || this.ilPhase === 'offer') return false;
    if (this.mirror) { this.relay?.('go'); return true; }
    if (this.line >= 0 && this.ilPhase !== 'close') return false;
    this.ring(d.call, 'call');
    return true;
  }

  /**
   * Razz gives up the side episode that is running (the journal's LEAVE THE SIDE STORY): a quiet failure. No pay,
   * no log line, its ships go home, and it is offered again after the next job. A guest's copy asks the host.
   */
  leaveSide(): boolean {
    if (!this.side || !this.il) return false;
    if (this.mirror) { this.relay?.('go'); return true; }
    const ep = this.side.ep;
    this.dismissSideSpawns(ep);
    this.sideDeferred.set(ep, this.il.jobs);
    this.il.hush = true;
    this.failReason = '';
    this.endSide();
    return true;
  }

  /** End the interlude at once and begin the beat it waits before (the tests and the debug console). */
  skipInterlude(): void {
    if (this.il && !this.mirror) this.leave();
  }

  /** Defer every side episode of the current interlude (and abort any active/offering one) for tests and the debug console. */
  skipEpisodes(): void {
    if (!this.il || this.mirror) return;
    this.abortSide();
    if (this.ilPhase === 'offer') { this.hangUp(); this.ilPhase = 'wait'; }
    for (const ep of EPISODES) if (ep.interlude === this.id) this.sideDeferred.set(ep.id, Infinity);
  }

  get talking(): boolean {
    return this.line >= 0;
  }

  /** The beat's ships have been sent in and its mission is under way (the world keeps that fight going). */
  get fighting(): boolean {
    return !this.complete && this.live && this.ready && !this.pendingSpawn;
  }

  /** A decisive beat whose other side is waiting for Razz to say READY. */
  get waiting(): boolean {
    const b = this.current;
    return !!b?.decisive && !this.ready;
  }

  /** The current beat decides a branch or an ending. */
  get decisive(): Decisive | null {
    return this.current?.decisive ?? null;
  }

  /**
   * Razz calls the contact of a decisive beat that is waiting (ENTER in flight, or launching from a dock):
   * the READY question comes again. False if there is nothing to answer.
   */
  hail(): boolean {
    if (!this.waiting || this.line >= 0) return false;
    if (this.mirror) { this.relay?.('hail'); return true; }
    this.openReady();
    return true;
  }

  /** Razz is picking a reply. */
  get choosing(): boolean {
    return this.mode === 'choice';
  }

  get choices(): Choice[] {
    return this.mode === 'choice' ? this.offered : [];
  }

  /** The replies on offer are a decisive beat's READY prompt (in a session: a ready check, not a plain vote). */
  get readyCheck(): boolean {
    return this.mode === 'choice' && this.asking && !this.il;
  }

  /** True while the line on the channel is a recording (the portrait then shows as a fuzzy recording). */
  get recording(): boolean {
    return this.line >= 0 && !!this.scriptRec[this.line];
  }

  /** The line on the channel right now ('' when closed). */
  get text(): string {
    return this.line >= 0 ? this.script[this.line] ?? '' : '';
  }

  /** True while the contact is answering one of Razz's replies. */
  get replying(): boolean {
    return this.mode === 'reply';
  }

  /** How far along the story is, on the original twelve-beat scale (11 once it is over). */
  get stage(): number {
    return this.complete ? 11 : BEAT[this.id]?.stage ?? 0;
  }

  /**
   * Whether the party holds a key: its flag is set (a grant beat finished), a grant beat's outcome flag is (a save
   * from before keys), the story is past `heldFrom`, or the campaign is over. (Whether keys apply at all: World.keyHeld.)
   */
  hasKey(id: KeyId): boolean {
    const k = KEYS[id];
    return this.complete || this.flags.has(keyFlag(id)) || this.stage >= k.heldFrom ||
      k.grants.some((g) => ['ok', 'fail', 'captured'].some((o) => this.flags.has(`${g}:${o}`)));
  }

  /** The ending's title, once there is one. */
  get endingTitle(): string {
    return BEAT[this.ending]?.ending ?? '';
  }

  get epilogue(): string {
    const b = BEAT[this.ending];
    if (!b?.epilogue) return '';
    const text = this.resolveLines(b.epilogue).join(' ');
    return this.flags.has('hive:proof') && this.proofText ? `${text} ${this.proofText}` : text;
  }

  /** What the ending's summary adds about Corwin's recorder (said only with 'hive:proof'). */
  get proofText(): string {
    const b = BEAT[this.ending];
    return b?.proof ? this.resolveLines(b.proof).join(' ') : '';
  }

  /** For the save slot list: "CH 2 OLD DEBTS", or the ending. */
  get label(): string {
    const b = this.current ?? (this.il && !this.complete ? BEAT[this.id] ?? null : null);
    return b ? `CH ${b.chapter} ${b.chapterTitle}` : `THE INHERITANCE - ${this.endingTitle || 'COMPLETE'}`;
  }

  /** Whether a condition holds on the story's flags, romance lean, or the host's pilot and crew. */
  test(cond?: Cond): boolean {
    return !cond || matches(cond, (k) => this.hasFlag(k));
  }

  private hasFlag(k: string): boolean {
    if (k === 'crew') return (this.host.storyCrew?.().length ?? 0) > 0;
    if (k === 'look:f') return this.host.storyLook?.() === 'f';
    if (k.startsWith('race:')) {
      const race = this.host.storyRace?.();
      return race !== undefined && RACES[race]?.key === k.slice(5);
    }
    if (k === 'lean:mara') return this.lean.mara > this.lean.jax;
    if (k === 'lean:jax') return this.lean.jax > this.lean.mara;
    if (k === 'lean:none') return this.lean.mara === this.lean.jax;
    return this.flags.has(k);
  }

  /** A fresh story from its first beat. */
  start(first = 'call'): void {
    this.abortSide();
    this.sideDeferred.clear();
    this.il = null;
    this.flags.clear();
    this.log.length = 0;
    this.paid.clear();
    this.lean = { mara: 0, jax: 0 };
    this.complete = false;
    this.ending = '';
    this.flash = 0;
    this.enter(first);
  }

  /** A new game after its opening: what Razz said on the attorney's call (flags and the record), then the first beat. */
  begin(flags: string[], log: string[]): void {
    this.start();
    for (const f of flags) this.flags.add(f);
    this.log.push(...log);
    this.enter(START);
  }

  /** The journal's reason for the current interlude's wait, for this route ('' outside an interlude). */
  interludeWhy(): string {
    const il = this.interlude;
    if (!il) return '';
    return il.whyAlt?.find((w) => this.test(w.if))?.why ?? il.why;
  }

  private resolveLines(ls: Line[]): string[] {
    const out: string[] = [];
    for (const l of ls) {
      if (typeof l === 'string') out.push(this.substitute(l));
      else if (!l.if || this.test(l.if)) out.push(this.substitute(l.say));
    }
    return out;
  }

  /** Make these lines the script, keeping each line's own speaker and recording flag alongside its words. */
  private setScript(ls: Line[]): void {
    const text: string[] = [], who: string[] = [], rec: boolean[] = [];
    for (const l of ls) {
      if (typeof l === 'string') { text.push(this.substitute(l)); who.push(''); rec.push(false); }
      else if (!l.if || this.test(l.if)) {
        text.push(this.substitute(l.say));
        who.push(l.who && Object.prototype.hasOwnProperty.call(CONTACTS, l.who) ? l.who : '');
        rec.push(!!l.rec);
      }
    }
    this.script = text;
    this.scriptWho = who;
    this.scriptRec = rec;
  }

  private substitute(text: string, reply = false): string {
    return text.replace(/\{(razz|fullname|FULLNAME|crew|missing)\}/g, (_, token: string) => {
      if (token === 'razz') return 'Razz';
      if (token === 'missing') return this.missing().join(', ');
      if (token === 'crew') {
        const names = (this.host.storyCrew?.() ?? []).map((name) =>
          Array.from(name.replace(/[{}\u0000-\u001f\u007f]/g, '').trim()).slice(0, 16).join('')).filter(Boolean);
        const last = names.pop() ?? '';
        const crew = names.length ? `${names.join(', ')} and ${last}` : last;
        return reply ? crew.toUpperCase() : crew;
      }
      const name = this.host.storyLook?.() === 'f' ? 'Rasputina' : 'Rasputin';
      return token === 'FULLNAME' ? name.toUpperCase() : name;
    });
  }

  private offer(choices: Choice[]): void {
    this.offered = choices.map((c) => {
      const text = this.substitute(c.text, true);
      // Keep the authored reply for once-per-campaign payment and lean keys.
      return text === c.text ? c : { ...c, text, source: c };
    });
  }

  private pick(r: Route | undefined): string | undefined {
    if (r === undefined) return undefined;
    if (typeof r === 'string') return r;
    for (const b of r) if (this.test(b.if)) return b.to;
    return undefined;
  }

  private enter(id: string): void {
    const b = BEAT[id];
    this.id = id;
    this.kills = 0;
    this.chars = 0;
    this.timer = b.limit ?? -1;
    this.live = false;
    this.go = null;
    // Lines about Razz's ship read the hull flown now, not the one the opening started in.
    const hull = this.host.storyHull?.();
    if (hull) {
      for (const k of ['shuttle', 'fighter', 'transport', 'warship']) this.flags.delete(`hull:${k}`);
      this.flags.add(`hull:${hull}`);
    }
    this.setScript(b.lines);
    this.mode = 'lines';
    this.said = '';
    this.offered = [];
    this.line = this.script.length ? 0 : -1;
    this.serial++;
    // Whoever the beat sends in arrives once the contact has finished talking (a decisive beat's: once Razz is ready).
    this.pendingSpawn = this.currentSpawn ?? null;
    this.ready = !b.decisive;
    this.retries = 0;
    this.asking = false;
    this.act = null;
    this.askIn = -1;
    this.logNext = null;
    // (The hull flags are read afresh as each beat begins: they are never saved.)
    this.entryFlags = [...this.flags].filter((f) => !f.startsWith('hull:'));
    this.entryLog = this.log.length;
  }

  private enterSide(epId: string, beatId: string): void {
    const b = SIDE[beatId];
    if (!b || !this.il) return;
    this.side = { ep: epId, beat: beatId };
    this.offerEp = null;
    this.ilPhase = 'side';
    this.ilAct = null;
    this.kills = 0;
    this.chars = 0;
    this.timer = b.limit ?? -1;
    this.live = false;
    this.go = null;
    const hull = this.host.storyHull?.();
    if (hull) {
      for (const k of ['shuttle', 'fighter', 'transport', 'warship']) this.flags.delete(`hull:${k}`);
      this.flags.add(`hull:${hull}`);
    }
    this.setScript(b.lines);
    this.mode = 'lines';
    this.said = '';
    this.offered = [];
    this.line = this.script.length ? 0 : -1;
    this.serial++;
    this.pendingSpawn = b.spawn ?? null;
    this.ready = true;
    this.retries = 0;
    this.asking = false;
    this.act = null;
    this.askIn = -1;
    this.logNext = null;
    this.entryFlags = [...this.flags].filter((f) => !f.startsWith('hull:'));
    this.entryLog = this.log.length;
  }

  /** A taken episode starts from its first beat: what an earlier try left (outcome flags, log lines) is cleared, so a retry logs nothing twice. Pay is kept in `paid`, so it is never paid twice. */
  private freshEpisode(epId: string): void {
    for (const b of SIDE_BEATS) {
      if (SIDE_EPISODE[b.id] !== epId) continue;
      this.flags.delete(`${b.id}:ok`);
      this.flags.delete(`${b.id}:fail`);
      for (const rec of [b.log, b.logFail]) {
        if (!rec) continue;
        for (let i = this.log.length - 1; i >= 0; i--) if (this.log[i] === rec) this.log.splice(i, 1);
      }
    }
  }

  private dismissSideSpawns(epId?: string): void {
    const tags = new Set<string>();
    if (this.sideBeat?.spawn) tags.add(spawnTag(this.sideBeat.spawn));
    if (epId) {
      for (const b of SIDE_BEATS) if (b.spawn && SIDE_EPISODE[b.id] === epId) tags.add(spawnTag(b.spawn));
    }
    for (const tag of tags) this.host.storyDismiss?.(tag);
    if (tags.size) this.host.storyDismiss?.('party');
  }

  private endSide(): void {
    // (An episode's end is not a check-in's cue: the next one is a full pause away.)
    if (this.il) this.il.next = Math.max(this.il.next, this.il.t + INTERLUDE_MIN);
    this.side = null;
    this.offerEp = null;
    this.ilAct = null;
    this.ilPhase = 'wait';
    this.kills = 0;
    this.timer = -1;
    this.live = false;
    this.go = null;
    this.pendingSpawn = null;
    this.ready = true;
    this.retries = 0;
    this.asking = false;
    this.act = null;
    this.askIn = -1;
    this.logNext = null;
    this.hangUp();
  }

  private abortSide(): void {
    if (this.side) {
      this.dismissSideSpawns(this.side.ep);
      this.endSide();
    } else {
      this.offerEp = null;
      this.ilAct = null;
    }
  }

  /** Put a decisive beat's READY question on the channel. */
  private openReady(): void {
    const d = BEAT[this.id]?.decisive;
    if (!d) return;
    this.setScript(this.retries > 0 ? d.again : d.ask);
    if (!this.script.length) this.script = ['...'];
    this.mode = 'lines';
    this.asking = true;
    this.said = '';
    this.line = 0;
    this.chars = 0;
    this.askIn = -1;
    this.serial++;
  }

  /** The READY prompt's replies. */
  private readyChoices(d: Decisive): Choice[] {
    return [
      { text: 'READY.', reply: d.readyReply, act: 'ready' },
      { text: 'NOT YET.', reply: d.waitReply, act: 'wait' },
      { text: d.concede, reply: d.concedeReply, act: 'concede' },
    ];
  }

  /** Close the channel. */
  private hangUp(): void {
    this.line = -1;
    this.mode = 'lines';
    this.asking = false;
  }

  /** Player pressed the talk key: finish the typewriter, or move to the next line. */
  advance(): void {
    // A guest finishes the line on their own screen, then asks the host for the next (naming the line it saw:
    // two pilots pressing ENTER on one line move the call on once).
    if (this.mirror) {
      if (this.line < 0 || this.mode === 'choice') return;
      const t = this.script[this.line] ?? '';
      if (this.chars < t.length) this.chars = t.length;
      else this.relay?.('adv', this.serial);
      return;
    }
    if (this.il && !this.side) { this.advanceInterlude(); return; }
    const b = this.playing;
    if (!b || this.line < 0 || this.mode === 'choice') return;
    const text = this.script[this.line];
    if (this.chars < text.length) {
      this.chars = text.length;
      return;
    }
    if (this.line + 1 < this.script.length) {
      this.line++;
      this.chars = 0;
      this.serial++;
      return;
    }
    // The READY question has been asked: its three answers.
    if (this.mode === 'lines' && this.asking && b.decisive) {
      this.offer(this.readyChoices(b.decisive));
      this.mode = 'choice';
      this.choiceSel = 0;
      return;
    }
    // The answer to READY has been heard: do what it said.
    if (this.mode === 'reply' && this.act) {
      const act = this.act;
      this.act = null;
      this.hangUp();
      if (act === 'ready') this.ready = true;
      else if (act === 'concede') this.concede();
      return;
    }
    // The contact has finished: offer replies once, then close the channel.
    if (this.mode === 'lines' && b.choices?.length) {
      const funds = this.host.funds?.() ?? Infinity;
      this.offer(b.choices.filter((c) => this.test(c.if) && !(c.credits && c.credits < 0 && funds < -c.credits)));
      if (this.offered.length) {
        this.mode = 'choice';
        this.choiceSel = 0;
        return;
      }
    }
    // A decisive beat: the talk is over, and the contact asks whether Razz is ready.
    if (b.decisive && !this.ready) { this.openReady(); return; }
    this.hangUp();
    if (b.trigger === 'talk') this.resolve('ok');
  }

  /** Razz gives up a decisive fight: the beat goes its `fail` way, by choice. */
  private concede(): void {
    const b = this.current;
    if (!b?.decisive) return;
    this.flags.add(`${b.id}:conceded`);
    this.logNext = b.decisive.concedeLog;
    this.fail(b.decisive.concede.replace(/\.$/, ''));
  }

  /** Razz answers; returns the choice so the world can apply its credits and standing. */
  choose(i: number): Choice | null {
    if (this.mirror) {
      if (this.mode === 'choice' && this.offered[i]) { this.relay?.('vote', i); this.votedOn = this.serial; }
      return null;
    }
    if (this.il && !this.side) return this.chooseInterlude(i);
    const b = this.playing;
    const offered = this.offered[i];
    if (!b || this.mode !== 'choice' || !offered) return null;
    const c = offered.source ?? offered;
    // A beat replayed from a save never pays the same reply twice.
    const key = `${b.id}:${c.text}`, again = this.paid.has(key);
    if (c.credits || c.standing) this.paid.add(key);
    const leanKey = `lean:${key}`;
    if (c.lean && !this.paid.has(leanKey)) {
      this.paid.add(leanKey);
      this.lean[c.lean]++;
    }
    for (const f of c.set ?? []) this.flags.add(f);
    if (c.log) this.log.push(c.log);
    this.playReply(c, offered.text);
    return again ? { ...c, credits: undefined, standing: undefined } : c;
  }

  private playReply(c: Choice, text: string): void {
    this.replyChoice = c;
    if (c.go) this.go = c.go;
    this.act = c.act ?? null;
    this.asking = false;
    this.mode = 'reply';
    this.said = text;
    this.setScript(c.reply);
    if (!this.script.length) this.script = ['...'];
    this.line = 0;
    this.chars = 0;
    this.serial++;
  }

  /** A hostile ship went: destroyed, or captured by boarders. `tag` is its story tag ('' for anyone else). */
  onKill(tag: string, how: 'destroyed' | 'captured'): void {
    // (A guest's copy only shows the host's story: the host's World decides what happened.)
    const b = this.mirror ? null : this.playing;
    if (!b) return;
    if (b.trigger === 'pirates' && b.spawn && tag === spawnTag(b.spawn)) this.kills++;
    if (b.trigger === 'boss' && tag === 'boss') this.resolve(how === 'captured' ? 'captured' : 'ok');
  }

  /**
   * Something happened that a mission may hang on: the ship Razz escorts made port, was lost, or was
   * left behind in another sector; or Razz was shot down; or Corwin's recorder was carried out of the
   * hive on LUMEN SHARD ('uncovered'). Once out, it is aboard for good: the 'hive' beat resolves (now, or
   * on reaching it), and chapter 5 knows what it says. Dying in the hive is no event at all: a retry.
   */
  onEvent(e: 'arrived' | 'lost' | 'abandoned' | 'died' | 'uncovered' | 'vent' | 'woke'): void {
    // (A guest's copy only shows the host's story: the host's World decides what happened.)
    if (this.mirror || !this.active) return;
    // (The recorder counts whenever it comes out, between chapters too: else the hive's beat could never be met.)
    if (e === 'uncovered') { this.uncover(); return; }
    const b = this.playing;
    if (!b) return;
    // The Seam (game/trench.ts): the Bellows was hit while it was open, or the cache woke first.
    // (The cache waking is no ending: the ward holds, and Razz can go down again.)
    if (e === 'vent' || e === 'woke') {
      if (b.trigger !== 'trench') return;
      if (e === 'vent') this.resolve('ok');
      else if (b.decisive) this.retry(b.failText ?? 'THE CACHE WOKE');
      else { this.flags.add('trench:woke'); this.fail(b.failText ?? 'THE CACHE WOKE'); }
      return;
    }
    // (The escort's record says how she was really lost: shot down, or left behind.)
    if (b.trigger === 'escort' && this.live) {
      if (e === 'arrived') this.resolve('ok');
      else if (e === 'lost') { this.flags.add('mara:pod'); this.fail(b.failText ?? 'THE SHIP WAS LOST'); }
      else if (e === 'abandoned') { this.flags.add('mara:alone'); this.logNext = b.logAlone ?? null; this.fail('YOU LEFT HER BEHIND'); }
      else if (e === 'died') { this.flags.add('mara:alone'); this.logNext = b.logAlone ?? null; this.fail('YOU WERE SHOT DOWN'); }
      return;
    }
    // (A side fight whose ships have not come yet, Razz being in another sector, was never begun: dying is no loss.)
    if (e === 'died' && b.failOnDeath && this.live && !this.complete && this.playing === b && !(this.side && this.pendingSpawn)) {
      // A decisive fight is never lost by dying: the other side withdraws, and Razz tries again.
      if (b.decisive) this.retry('YOU WERE SHOT DOWN');
      else this.fail(this.side ? (b.failText ?? 'YOU WERE SHOT DOWN') : 'YOU WERE SHOT DOWN');
    }
  }

  /**
   * Corwin's recorder was carried out of the hive. The order with it is proof however it was found. (On the
   * detour, update() settles its beat; off it, before Locke asked or after it was skipped or lost, or between
   * chapters, the journal records the find.) After an ending with no interlude to follow, nothing.
   */
  private uncover(): void {
    const b = this.playing;
    if (this.flags.has('recorder') || (!b && !this.il)) return;
    this.flags.add('recorder');
    this.flags.add('hive:proof');
    const rec = "CUT CORWIN'S RECORDER OUT OF THE HIVE ON LUMEN SHARD.";
    // (Between chapters the flags and record are saved as they stand, and the next beat begins with them.)
    if (!b) { this.log.push(rec); return; }
    // Saved at once: a save replays the beat from its start, and the recorder is aboard from now on.
    for (const f of ['recorder', 'hive:proof']) if (!this.entryFlags.includes(f)) this.entryFlags.push(f);
    if (!['hive_call', 'hive_wings', 'hive_descent', 'hive_cave'].includes(b.id)) {
      this.log.splice(this.entryLog, 0, rec);
      this.entryLog++;
    }
  }

  /**
   * In a session: a pilot of the party launched (World.undock). A decisive beat waiting for READY asks again
   * shortly, as it does when Razz launches alone (another pilot may have been in flight all along, so the
   * party's flying never stopped).
   */
  relaunched(): void {
    if (this.mirror || !this.active || this.il) return;
    if (this.waiting && this.line < 0 && this.askIn < 0) this.askIn = RELAUNCH_ASK;
  }

  /**
   * Razz was shot down in a decisive fight (or the Seam's clock ran out): the beat stays open. Its ships
   * withdraw, its clock is reset, and once Razz is back in flight the contact asks for READY again.
   */
  private retry(why: string): void {
    const b = this.current;
    if (!b?.decisive) return;
    this.retries++;
    this.ready = false;
    this.live = false;
    this.kills = 0;
    this.timer = b.limit ?? -1;
    if (b.spawn) this.host.storyDismiss?.(spawnTag(b.spawn));
    this.pendingSpawn = this.currentSpawn ?? null;
    this.flash = 3.5;
    this.flashSeq++;
    this.flashOk = false;
    this.flashText = `${why} - ${b.decisive.waiting}`;
    this.host.storyRetry?.(`${why} - ${b.decisive.waiting}`);
    this.askIn = 6;
  }

  update(dt: number): void {
    if (!this.active || this.mirror) return;
    this.flash = Math.max(0, this.flash - dt);
    // Between chapters: the story waits for Razz (unless a side episode is running inside the interlude).
    if (this.il && !this.side) { this.updateInterlude(dt); return; }
    if (this.il && this.side) {
      this.syncEarned();
      this.il.t += dt;
    }
    if (this.complete) return;
    // (A decisive beat is under way only once Razz has said READY.)
    if (this.line < 0 && this.ready) {
      this.live = true;
      if (this.pendingSpawn && this.host.spawnStoryShips(this.pendingSpawn) !== false) this.pendingSpawn = null;
    }
    const b = this.playing;
    if (!b) return;
    // Shot down in a decisive fight, or launching from a dock while the other side waits: once Razz is
    // (back) in flight, the contact asks again.
    const flying = this.host.storyFlying?.() !== false;
    if (this.waiting && this.line < 0 && flying && !this.wasFlying && this.askIn < 0) this.askIn = 1.5;
    this.wasFlying = flying;
    if (this.askIn >= 0 && this.line < 0 && flying) {
      this.askIn -= dt;
      if (this.askIn < 0) this.hail();
    }
    if (this.line >= 0) this.chars = Math.min(this.script[this.line].length, this.chars + dt * 55);
    if (this.live && this.timer > 0 && this.host.storyClock?.() !== false) {
      this.timer = Math.max(0, this.timer - dt);
      if (this.timer <= 0) { this.fail(b.failText ?? 'OUT OF TIME'); return; }
    }
    // Arrivals count once the contact has had their say.
    if (this.line < 0 && b.trigger === 'station' && this.host.distanceTo(b.target!, 'station') < 160) this.resolve('ok');
    else if (this.line < 0 && b.trigger === 'dock' && this.host.storyDocked?.(b.target!)) this.resolve('ok');
    else if (this.line < 0 && b.trigger === 'planet' && this.host.distanceTo(b.target!, 'planet') < 0) this.resolve('ok');
    else if (b.trigger === 'pirates' && this.kills >= (b.amount ?? 1)) this.resolve('ok');
    // The recorder is aboard: the hive's beat is done (and the sky's, if Razz slipped down past the broodmother).
    else if (this.line < 0 && this.flags.has('recorder') && (b.trigger === 'hive' || b.id === 'hive_descent')) {
      // (Slipping past the broodmother is not clearing the sky: the record says what happened.)
      if (b.id === 'hive_descent') { this.flags.add('hive:slipped'); this.logNext = "SLIPPED PAST THE BROODMOTHER AND CUT CORWIN'S RECORDER OUT OF THE HIVE."; }
      this.resolve('ok');
    }
  }

  /**
   * Begin an interlude before beat `next` (if it has one, and its condition holds): `by` (the last beat's
   * contact) says why there is time, unless `quiet`. False: no interlude here.
   */
  private pause(next: string, by: string, quiet = false): boolean {
    const d = INTERLUDES[next];
    if (!d || !BEAT[next] || !this.test(d.if)) return false;
    this.abortSide();
    this.sideDeferred.clear();
    this.id = next;
    this.il = { by, t: 0, next: d.checkIn, earned: 0, jobs: 0 };
    this.lastFunds = this.host.partyFunds?.() ?? this.host.funds?.() ?? -1;
    this.kills = 0;
    this.timer = -1;
    this.live = false;
    this.go = null;
    this.pendingSpawn = null;
    this.ready = true;
    this.retries = 0;
    this.asking = false;
    this.act = null;
    this.askIn = -1;
    this.logNext = null;
    this.ilAct = null;
    this.setScript(quiet ? [] : d.close);
    this.mode = 'lines';
    this.said = '';
    this.offered = [];
    this.chars = 0;
    this.line = this.script.length ? 0 : -1;
    this.ilPhase = this.line >= 0 ? 'close' : 'wait';
    if (this.line >= 0) this.serial++;
    return true;
  }

  /** The interlude is over: the beat it waited before begins. */
  private leave(): void {
    this.abortSide();
    this.sideDeferred.clear();
    this.il = null;
    this.ilPhase = 'wait';
    this.ilAct = null;
    this.enter(this.id);
  }

  /** The interlude's contact comes on the channel: a call that goes on to the next beat, the check-in, or a side offer. */
  private ring(ls: Line[], phase: 'call' | 'check' | 'gate' | 'offer'): void {
    this.setScript(ls);
    if (!this.script.length) this.script = ['...'];
    this.ilPhase = phase;
    this.mode = 'lines';
    this.said = '';
    this.offered = [];
    this.line = 0;
    this.chars = 0;
    this.serial++;
  }

  private advanceInterlude(): void {
    const d = INTERLUDES[this.id];
    if (!this.il || !d || this.line < 0 || this.mode === 'choice') return;
    const text = this.script[this.line];
    if (this.chars < text.length) { this.chars = text.length; return; }
    if (this.line + 1 < this.script.length) {
      this.line++;
      this.chars = 0;
      this.serial++;
      return;
    }
    // The answer to the check-in or side offer has been heard: go on, enter the side beat, or wait.
    if (this.mode === 'reply') {
      const a = this.ilAct;
      this.ilAct = null;
      if (a === 'take') {
        const ep = this.offerEp ? EPISODE[this.offerEp] : null;
        this.offerEp = null;
        if (ep) { this.freshEpisode(ep.id); this.enterSide(ep.id, ep.first); return; }
        this.hangUp();
        this.ilPhase = 'wait';
        return;
      }
      if (a === 'later') {
        this.offerEp = null;
        this.hangUp();
        this.ilPhase = 'wait';
        return;
      }
      if (a === 'ready' && this.goalsMet) { this.leave(); return; }
      this.il.hush = a === 'wait';
      this.il.next = this.il.t + d.checkIn;
      if (a === 'ready') { this.ring(d.gate, 'gate'); return; }
      this.hangUp();
      this.ilPhase = 'wait';
      return;
    }
    if (this.ilPhase === 'offer') {
      const ep = this.offerEp ? EPISODE[this.offerEp] : null;
      if (ep) {
        this.offer([
          { text: ep.take.text, reply: ep.take.reply, act: 'take' },
          { text: ep.later.text, reply: ep.later.reply, act: 'later' },
        ]);
        this.mode = 'choice';
        this.choiceSel = 0;
        return;
      }
      this.offerEp = null;
    }
    if (this.ilPhase === 'check' && this.goalsMet) {
      this.offered = [{ text: 'READY.', reply: d.goReply, act: 'ready' }, { text: 'NOT YET.', reply: d.waitReply, act: 'wait' }];
      this.mode = 'choice';
      this.choiceSel = 0;
      return;
    }
    if (this.ilPhase === 'call' && this.goalsMet) { this.leave(); return; }
    this.hangUp();
    this.ilPhase = 'wait';
  }

  private chooseInterlude(i: number): Choice | null {
    const c = this.offered[i];
    if (this.mode !== 'choice' || !c || (c.act === 'ready' && !this.goalsMet)) return null;
    this.ilAct = c.act === 'take' || c.act === 'later' || c.act === 'ready' ? c.act : 'wait';
    if (this.ilAct === 'later' && this.offerEp && this.il) {
      this.sideDeferred.set(this.offerEp, this.il.jobs);
      // (With the goals met the busy call would end the interlude and lose the episode: only check-ins call now.)
      this.il.hush = true;
    }
    this.mode = 'reply';
    this.said = c.text;
    this.setScript(c.reply);
    if (!this.script.length) this.script = ['...'];
    this.line = 0;
    this.chars = 0;
    this.serial++;
    return c;
  }

  private syncEarned(): void {
    if (!this.il) return;
    const f = this.host.partyFunds?.() ?? this.host.funds?.();
    if (f !== undefined && Number.isFinite(f)) {
      if (this.lastFunds >= 0 && f > this.lastFunds) this.il.earned += f - this.lastFunds;
      this.lastFunds = f;
    }
  }

  private episodeBarred(ep: EpisodeDef): boolean {
    for (const b of SIDE_BEATS) {
      if (SIDE_EPISODE[b.id] === ep.id && b.trigger === 'dock' && b.target && this.host.storyBarred?.(b.target, b.sector)) return true;
    }
    return false;
  }

  private nextEpisode(): EpisodeDef | null {
    const il = this.il;
    if (!il || this.side) return null;
    const met = this.goalsMet;
    for (const ep of EPISODES) {
      if (ep.interlude !== this.id || this.flags.has(`side:${ep.id}`)) continue;
      // (An episode that ends at a station the host cannot dock at is not offered: it could not be finished.)
      if (this.episodeBarred(ep)) continue;
      const def = this.sideDeferred.get(ep.id);
      if (def !== undefined && il.jobs <= def) continue;
      if (il.jobs >= ep.unlock || met) return ep;
    }
    return null;
  }

  /**
   * An interlude's time: credits earned are counted (any rise in what Razz holds), and once Razz is in flight
   * a side episode or the interlude's contact calls: available episodes come before the busy ("goals met") call.
   */
  private updateInterlude(dt: number): void {
    const il = this.il!, d = INTERLUDES[this.id];
    if (!d) { this.leave(); return; }
    if (this.line >= 0) this.chars = Math.min(this.script[this.line].length, this.chars + dt * 55);
    this.syncEarned();
    il.t += dt;
    if (this.ilPhase === 'check' && this.choosing && !this.goalsMet) {
      this.ring(d.gate, 'gate');
      il.next = il.t + d.checkIn;
    }
    if (this.line >= 0 || this.host.storyFlying?.() === false) return;
    if (il.t >= INTERLUDE_MIN) {
      const ep = this.nextEpisode();
      if (ep) {
        this.offerEp = ep.id;
        this.ring(ep.offer, 'offer');
        return;
      }
    }
    if (!il.hush && il.t >= INTERLUDE_MIN && this.goalsMet) this.ring(d.busy, 'call');
    else if (il.t >= il.next) {
      if (this.goalsMet) this.ring(d.check, 'check');
      else {
        this.ring(d.gate, 'gate');
        il.next = il.t + d.checkIn;
      }
    }
  }

  /** Settle the current beat as if its mission had gone this way (the route tests and the debug console). */
  settle(o: Outcome): void {
    const b = this.playing;
    if (!b || this.mirror) return;
    this.line = -1;
    this.mode = 'lines';
    if (o === 'fail') this.fail(b.failText ?? 'FAILED');
    else this.resolve(o);
  }

  private fail(reason: string): void {
    this.failReason = reason;
    this.resolve('fail');
  }

  private failReason = '';

  private resolveSide(o: Outcome): void {
    if (!this.side || !this.il) return;
    const { ep, beat } = this.side, b = SIDE[beat];
    if (!b) { this.abortSide(); return; }
    const out: 'ok' | 'fail' = o === 'fail' ? 'fail' : 'ok';
    this.flags.add(`${b.id}:${out}`);
    const rec = this.logNext ?? (out === 'fail' ? b.logFail : b.log);
    this.logNext = null;
    if (rec) this.log.push(rec);
    this.flash = 3.5;
    this.flashSeq++;
    if (out === 'fail') {
      this.flashOk = false;
      this.flashText = this.failReason || b.failText || b.title;
      this.failReason = '';
      this.dismissSideSpawns(ep);
      this.host.storyFailed?.(`OBJECTIVE FAILED: ${this.flashText}`);
      this.sideDeferred.set(ep, this.il.jobs);
      this.il.hush = true;
      this.endSide();
      return;
    }
    this.flashOk = true;
    this.flashText = b.title;
    const pay = b.pay ?? 0;
    const payKey = `side:${b.id}`;
    if (pay > 0 && !this.paid.has(payKey)) {
      this.paid.add(payKey);
      this.syncEarned();
      this.host.storyReward(pay, `OBJECTIVE COMPLETE: ${b.title}`, payKey);
      this.syncEarned();
    }
    this.failReason = '';
    const next = this.pick(this.go ?? b.next);
    if (next && SIDE[next] && SIDE_EPISODE[next] === ep) {
      if (b.spawn) this.host.storyDismiss?.(spawnTag(b.spawn));
      this.enterSide(ep, next);
      return;
    }
    this.flags.add(`side:${ep}`);
    this.noteJob();
    this.dismissSideSpawns(ep);
    this.endSide();
  }

  private resolve(o: Outcome): void {
    if (this.side) { this.resolveSide(o); return; }
    const b = BEAT[this.id];
    if (!b || this.complete) return;
    this.flags.add(`${b.id}:${o}`);
    // (A beat that hands over a key does it on any outcome.)
    for (const k of KEY_IDS) if (KEYS[k].grants.includes(b.id)) this.flags.add(keyFlag(k));
    const rec = this.logNext ?? (o === 'fail' ? b.logFail : o === 'captured' ? b.logCaptured ?? b.log : b.log);
    this.logNext = null;
    if (rec) this.log.push(rec);
    this.flash = 3.5;
    this.flashSeq++;
    if (o === 'fail') {
      this.flashOk = false;
      this.flashText = this.failReason || b.title;
      if (b.spawn) this.host.storyDismiss?.(spawnTag(b.spawn));
      this.host.storyFailed?.(`OBJECTIVE FAILED: ${this.flashText}`);
    } else {
      this.flashOk = true;
      this.flashText = b.title;
      if (storyPay(b) > 0) this.host.storyReward(storyPay(b), `OBJECTIVE COMPLETE: ${b.title}`, `beat:${b.id}`);
    }
    this.failReason = '';
    const next = b.ending ? undefined : this.pick(o === 'fail' ? b.fail : o === 'captured' ? b.captured ?? b.next : this.go ?? b.next);
    if (!next || !BEAT[next]) {
      this.complete = true;
      this.ending = b.id;
      this.line = -1;
      this.mode = 'lines';
      this.timer = -1;
      this.pendingSpawn = null;
      return;
    }
    // A chapter's break: the story waits (an interlude sits only between beats, never inside one).
    if (this.pause(next, b.contact)) return;
    this.enter(next);
  }

  /** The record, as a session's host tells its guests. */
  record(): StoryRecord {
    const side = this.side ? { ...this.side }
      : this.il && this.ilPhase === 'offer' && this.offerEp ? { ep: this.offerEp, beat: '' }
      : undefined;
    return {
      id: this.id, flags: [...this.flags], log: [...this.log], complete: this.complete, ending: this.ending,
      il: this.il ? { ...this.il, t: 0 } : null, retries: this.retries,
      ...(side ? { side } : {}),
    };
  }

  /** The channel and what goes with it, as a session's host tells its guests (`tags`: the story's ships here). */
  channel(tags: [number, string][]): StoryChannel {
    return {
      line: this.line, script: this.line >= 0 ? this.script.slice() : [],
      ...(this.line >= 0 && (this.scriptWho.some(Boolean) || this.scriptRec.some(Boolean))
        ? { who: this.script.map((_, i) => this.scriptWho[i] ?? ''), rec: this.script.map((_, i) => !!this.scriptRec[i]) } : {}),
      mode: this.mode, said: this.said, offered: this.offered.map((c) => c.text),
      serial: this.serial, ready: this.ready, asking: this.asking, live: this.live, ilPhase: this.ilPhase === 'gate' ? 'check' : this.ilPhase,
      timer: this.timer < 0 ? -1 : Math.ceil(this.timer), kills: this.kills, flash: [this.flashSeq, this.flashOk ? 1 : 0, this.flashText],
      goals: this.goals, vote: this.coop, tags,
    };
  }

  /** A guest's copy takes the host's record (cleaned: it is only shown). */
  fromRecord(r: StoryRecord): void {
    if (!r || typeof r !== 'object') return;
    const strs = (v: unknown, n: number, len: number): string[] => (Array.isArray(v) ? v.slice(0, n).map((x) => String(x).slice(0, len)) : []);
    this.mirror = true;
    this.active = true;
    this.id = BEAT[String(r.id)] ? String(r.id) : START;
    this.flags.clear();
    for (const f of strs(r.flags, 400, 60)) this.flags.add(f);
    this.log.length = 0;
    this.log.push(...strs(r.log, 200, 400));
    this.complete = !!r.complete;
    this.ending = BEAT[String(r.ending)] ? String(r.ending) : '';
    const il = r.il && typeof r.il === 'object' && INTERLUDES[this.id] ? r.il : null;
    const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    this.il = il ? { by: CONTACTS[String(il.by)] ? String(il.by) : INTERLUDES[this.id].contact, t: n(il.t), next: n(il.next), earned: n(il.earned), jobs: n(il.jobs), hush: !!il.hush } : null;
    this.retries = Math.max(0, n(r.retries));
    this.side = null;
    this.offerEp = null;
    if (this.il && r.side && typeof r.side === 'object') {
      const ep = EPISODE[String(r.side.ep)];
      if (ep && ep.interlude === this.id) {
        const beat = String(r.side.beat ?? '');
        if (beat && SIDE[beat] && SIDE_EPISODE[beat] === ep.id) this.side = { ep: ep.id, beat };
        else if (!beat) this.offerEp = ep.id;
      }
    }
  }

  /** A guest's copy takes the host's channel: a new line types out here from its start. */
  fromChannel(c: StoryChannel): void {
    if (!c || typeof c !== 'object' || !this.mirror) return;
    const str = (v: unknown, len = 400): string => String(v ?? '').slice(0, len);
    const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    const script = Array.isArray(c.script) ? c.script.slice(0, 64).map((x) => str(x)) : [];
    const line = Number.isInteger(c.line) && c.line >= 0 && c.line < script.length ? c.line : -1;
    const serial = num(c.serial);
    if (serial !== this.serial || line !== this.line) this.chars = 0;
    this.serial = serial;
    this.script = script;
    this.scriptWho = script.map((_, i) => {
      const w = Array.isArray(c.who) ? c.who[i] : '';
      return typeof w === 'string' && Object.prototype.hasOwnProperty.call(CONTACTS, w) ? w : '';
    });
    this.scriptRec = script.map((_, i) => Array.isArray(c.rec) && c.rec[i] === true);
    this.line = line;
    const mode = c.mode === 'choice' || c.mode === 'reply' ? c.mode : 'lines';
    if (mode === 'choice' && this.mode !== 'choice') this.choiceSel = 0;
    this.mode = mode;
    this.said = str(c.said, 80);
    this.offered = Array.isArray(c.offered) ? c.offered.slice(0, 8).map((t) => ({ text: str(t, 80), reply: [] })) : [];
    if (this.choiceSel >= this.offered.length) this.choiceSel = 0;
    this.ready = !!c.ready;
    this.asking = !!c.asking;
    this.live = !!c.live;
    this.ilPhase = c.ilPhase === 'close' || c.ilPhase === 'call' || c.ilPhase === 'check' || c.ilPhase === 'offer' || c.ilPhase === 'side' ? c.ilPhase : 'wait';
    this.timer = num(c.timer, -1) >= 0 ? num(c.timer) : -1;
    this.kills = Math.max(0, num(c.kills));
    if (Array.isArray(c.flash)) {
      // (A new objective flash shows here as it does on the host's screen; one from before this guest joined does not.)
      const seq = num(c.flash[0]);
      if (seq !== this.flashSeq && this.heard) this.flash = 3.5;
      this.flashSeq = seq;
      this.flashOk = c.flash[1] === 1;
      this.flashText = str(c.flash[2], 80);
    }
    this.wiredGoals = Array.isArray(c.goals) ? c.goals.slice(0, 8).map((g) => ({
      text: str(g?.text, 80), done: !!g?.done, progress: str(g?.progress, 20),
      n: Number.isFinite(g?.n) ? g.n : undefined,
      have: Number.isFinite(g?.have) ? g.have : undefined,
      target: Number.isFinite(g?.target) ? g.target : undefined,
    })) : [];
    const v = c.vote;
    this.coop = v && typeof v === 'object' && Array.isArray(v.votes) ? {
      votes: v.votes.slice(0, 8).filter((x) => Array.isArray(x)).map((x) => [num(x[0]) | 0, num(x[1]) | 0] as [number, number]),
      left: num(v.left, -1), hostReady: num(v.hostReady, -1),
      cont: Array.isArray(v.cont) ? v.cont.slice(0, 8).map((x) => num(x) | 0) : [], party: Math.max(1, num(v.party, 1)),
    } : null;
    this.wiredTags = Array.isArray(c.tags) ? c.tags.slice(0, 64).filter((x) => Array.isArray(x)).map((x) => [num(x[0]) | 0, str(x[1], 12)] as [number, string]) : [];
    this.heard = true;
  }

  /** A guest's copy, each frame: the line types out, the flash fades. */
  mirrorTick(dt: number): void {
    if (!this.active) return;
    this.flash = Math.max(0, this.flash - dt);
    if (this.line >= 0) this.chars = Math.min((this.script[this.line] ?? '').length, this.chars + dt * 55);
  }

  /** The story for a saved game, with the current clock and any authored answer still on the channel. */
  snapshot(): StorySave {
    const lean: StorySave['lean'] = this.lean.mara || this.lean.jax ? [this.lean.mara, this.lean.jax] : undefined;
    // An interlude keeps the flags and record as they stand (or from the side beat's entry if one is running), and what was done meanwhile.
    if (this.il) {
      return {
        id: this.id, keys: 1,
        // (A running episode beat is replayed from its start: what the world and the other story systems added meanwhile stays.)
        flags: [...this.flags].filter((f) => !f.startsWith('hull:') && !(this.side && f.startsWith(`${this.side.beat}:`))),
        timer: -1,
        log: [...this.log],
        complete: this.complete, ending: this.ending, paid: [...this.paid], lean, interlude: { ...this.il },
        ...(this.side ? { side: { ...this.side } } : {}),
        ...(this.sideDeferred.size ? { deferred: [...this.sideDeferred].filter(([, n]) => Number.isFinite(n)) } : {}),
        ...(this.campaign ? { campaign: this.campaign } : {}),
      };
    }
    const choice = this.mode === 'reply' ? this.replyChoice : null;
    const reply = choice && BEAT[this.id]?.choices?.includes(choice) ? choice.text : undefined;
    const keep = this.complete || reply !== undefined;
    return {
      id: this.id, keys: 1, flags: keep ? [...this.flags].filter((f) => !f.startsWith('hull:')) : this.entryFlags.slice(), timer: this.timer,
      log: keep ? [...this.log] : this.log.slice(0, this.entryLog), complete: this.complete, ending: this.ending, paid: [...this.paid], lean, reply,
      ...(this.campaign ? { campaign: this.campaign } : {}),
    };
  }

  /**
   * Pick the story up again from a saved game: the beat is entered afresh, resuming a committed reply
   * if one was playing. Its ships come again, with what was left on its clock. A save from before the story branched has
   * only its place on the original twelve-beat line.
   */
  resume(save: StorySave | null, legacyBeat = 0, legacyComplete = false, session = false): void {
    this.abortSide();
    this.sideDeferred.clear();
    this.il = null;
    this.ilPhase = 'wait';
    this.lastFunds = -1;
    this.flags.clear();
    this.log.length = 0;
    this.paid.clear();
    this.lean = { mara: 0, jax: 0 };
    this.flash = 0;
    // (A session's campaign goes on under its id; a save without one leaves the id this story has.)
    if (typeof save?.campaign === 'string' && CAMPAIGN_ID.test(save.campaign)) this.campaign = save.campaign;
    const migrate = save && (RETIRED_BEATS.includes(save.id) ||
      (save.complete && (OLD_ENDINGS.includes(save.id) || OLD_ENDINGS.includes(save.ending))));
    if (save && (BEAT[save.id] || migrate)) {
      for (const f of save.flags ?? []) this.flags.add(f);
      if (save.keys === undefined) {
        const stage = RETIRED_BEATS.includes(save.id) ? 11 : BEAT[save.id]?.stage ?? 0;
        this.restoreLegacyKeys(stage, save.complete, session);
      }
      for (const k of save.paid ?? []) this.paid.add(k);
      const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(99, Math.floor(v))) : 0;
      this.lean = { mara: count(save.lean?.[0]), jax: count(save.lean?.[1]) };
      this.log.push(...(save.log ?? []));
      if (migrate) {
        this.resumeLiving();
        return;
      }
      // In an interlude: it goes on where it was (its goals and progress), the channel quiet.
      const il = save.interlude;
      if (il && INTERLUDES[save.id] && !save.complete) {
        this.complete = false;
        this.ending = '';
        if (this.pause(save.id, CONTACTS[il.by] ? il.by : INTERLUDES[save.id].contact, true) && this.il) {
          const n = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : d);
          Object.assign(this.il, { t: n(il.t), next: n(il.next, INTERLUDES[save.id].checkIn), earned: n(il.earned), jobs: Math.floor(n(il.jobs)), hush: !!il.hush });
          this.lastFunds = -1;
          for (const d of Array.isArray(save.deferred) ? save.deferred.slice(0, 16) : []) {
            if (Array.isArray(d) && typeof d[0] === 'string' && EPISODE[d[0]]?.interlude === save.id && typeof d[1] === 'number' && Number.isFinite(d[1])) {
              this.sideDeferred.set(d[0], Math.max(0, Math.floor(d[1])));
            }
          }
          const s = save.side;
          if (s && typeof s === 'object') {
            const ep = EPISODE[String(s.ep)], b = SIDE[String(s.beat)];
            if (ep && b && ep.interlude === save.id && SIDE_EPISODE[b.id] === ep.id && !this.flags.has(`side:${ep.id}`)) {
              this.enterSide(ep.id, b.id);
            }
          }
          return;
        }
      }
      if (save.complete) {
        const ending = BEAT[save.ending]?.ending ? save.ending : BEAT[save.id]?.ending ? save.id : '';
        if (!ending) {
          this.resumeLiving();
          return;
        }
        this.complete = true;
        this.ending = ending;
        this.id = ending;
        this.line = -1;
        this.timer = -1;
        this.pendingSpawn = null;
        return;
      }
      this.complete = false;
      this.ending = '';
      this.enter(save.id);
      const choice = BEAT[save.id].choices?.find((c) => c.text === save.reply);
      if (choice) this.playReply(choice, this.substitute(choice.text, true));
      // Never less than half a minute: the beat's ships have to find you again.
      if (this.timer > 0 && save.timer > 0) this.timer = Math.min(this.timer, Math.max(30, save.timer));
      return;
    }
    const id = LEGACY[Math.max(0, Math.min(LEGACY.length - 1, Math.floor(legacyBeat) || 0))];
    this.restoreLegacyKeys(BEAT[id].stage, legacyComplete);
    if (legacyComplete) {
      this.resumeLiving();
      return;
    }
    this.complete = false;
    this.ending = '';
    this.enter(id);
  }

  /** Keep the access an old campaign had before key grants were recorded. */
  private restoreLegacyKeys(stage: number, complete: boolean, session = false): void {
    for (const key of KEY_IDS) {
      // (Ember Reach opened at stage 3 in master; the others by their heldFrom. The skimmer dive and the clamp only matter in
      // beats from those stages on, and the skimmer's shield bonus must not reach an early save.)
      const from = key === 'codes' ? 3 : key === 'chart' ? 11 : KEYS[key].heldFrom;
      // (Master opened every route in a session at any stage: an old session save keeps the route keys, never the bonuses.)
      const route = key === 'codes' || key === 'clearance' || key === 'chart';
      if (complete || stage >= from || (session && route)) this.flags.add(keyFlag(key));
    }
  }

  /** The new chapter is offered shortly after loading retired story progress. */
  private resumeLiving(): void {
    this.complete = false;
    this.ending = '';
    this.pause('ghost_signal', 'razz', true);
    if (this.il) this.il.next = MIGRATED_CHECK_IN;
  }
}
