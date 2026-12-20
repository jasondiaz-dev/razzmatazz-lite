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

const CREW_CALL_GREETING: Line[] = [
  { if: 'crew', say: "{crew}, you've heard all of this as well, I'm afraid." },
  { if: 'crew', say: "I'd be grateful if it went no further than this ship." },
];

export const BEATS: Beat[] = [
  // ---- Chapter 1 --------------------------------------------------------------------------
  {
    id: 'crew_call', chapter: 1, chapterTitle: CH1, title: 'THE ESTATE CALL', contact: 'telk', stage: 0,
    objective: 'Hear the call from the estate.', trigger: 'talk',
    lines: [
      "Good morning. I do apologise for the hour, and for calling a ship in flight, which I'm told is bad manners.",
      "My name is Ambrose Telk. I'm a lawyer with Telk and Marrow, and we look after wills and estates.",
      "I'm trying to reach a courier, {fullname} Vann, licence four-four-nine. I do hope I have the right ship.",
      { say: "You have. But it's Razz, just Razz, and whoever gave you the long version owes me an apology.", who: 'razz' },
      "Razz. Yes, of course, I'll make a note. The long version is only what is written on the form, I assure you.",
      "I'm afraid I'm calling with bad news about your family, Razz.",
      "It's your uncle, Corwin Vann. He died nine days ago at Outpost Korrex. I'm so very sorry.",
      "The station's report calls it a docking accident. A clamp failed while his ship was coming in to berth,",
      "and that is very nearly all the report says. I've read it several times over, hoping there was more.",
      "Now, the will. He owed a good deal of money to a good many people, so please don't picture a fortune.",
      "What is left after his debts is a small sum, and one sealed case that he kept aboard his ship. Both are yours.",
      "The bonded courier's receipt says the case was put aboard your ship this morning, with a card under the strap.",
      "So it is with you now. Your uncle asked that it stay sealed, and he said you wouldn't need telling twice.",
      "I'd ask one thing more, if I may. Please don't say on this channel where you are taking it.",
      "Not to me, and not to anyone else who calls. You'll forgive a lawyer his caution, I hope.",
    ],
    choices: [
      { text: 'WE BARELY SPOKE.', reply: [
        "Yes, so he told me, and I don't think he was proud of it. He never stopped asking after you, though.",
        "Every year he had me check that your licence was still current, and every year he left his will just as it stood.",
        "He crossed out a good many names in the time I knew him. Yours is the only one he never touched.",
        ...CREW_CALL_GREETING,
      ], set: ['cold'] },
      { text: 'I WILL MISS CORWIN.', reply: [
        "I'm so very sorry. I wish I could tell you more than I can. The report is half a page, and most of that is the date.",
        "I did ask them whether it was quick, because it seemed to me that somebody in the family would want to know.",
        "Nobody at Korrex could tell me. Or perhaps nobody there cared to tell a lawyer. I couldn't say which.",
        ...CREW_CALL_GREETING,
      ], set: ['warm'] },
      { text: 'A DOCKING ACCIDENT?', reply: [
        "I thought much the same, if I'm honest. Thirty years a pilot, and he is killed bringing his own ship in to dock?",
        "So I called Korrex and asked for the full report. They read me the same two lines over again,",
        "and then they asked for my name and where I was calling from. I, ah. I said I would call back, and I haven't.",
        ...CREW_CALL_GREETING,
      ], set: ['doubt'] },
    ],
    next: 'call',
  },
  {
    id: 'call', chapter: 1, chapterTitle: CH1, title: 'A VOICE FROM THE ESTATE', contact: 'mara', stage: 0,
    objective: "Answer Mara Jane's transmission.", trigger: 'talk',
    lines: [
      "Courier four-four-nine, this is the Lantern. Please don't cut the channel. I'm not selling anything,",
      "and I'm not collecting for anybody either. I need five minutes of your time, that's all.",
      { say: "Two calls before breakfast. That's a record for this ship. Go on, Lantern, I'm listening.", who: 'razz' },
      "My name's Mara Jane. I was your uncle Corwin's co-pilot. Six years in the seat next to his, right up to the end.",
      "And you're {fullname} Vann, the one he left the case to. I'll be honest, I had to ask the lawyer who you were.",
      "In six years I could count on one hand the times he mentioned family. Forgive me if I'm still getting used to you.",
      { say: "It's Razz. And if it helps, he never mentioned you to me either. He never mentioned much of anything to me.", who: 'razz' },
      "Razz, then. Do something for me before we go any further. There's a brass stud beside the handle of that case.",
      "Press it. He left you a message, and I think you should hear it from him before you hear anything else from me.",
      { say: "Hey, kid. It's your uncle Corwin. If you're hearing this, then Telk got the case to you,", who: 'corwin', rec: true },
      { say: "which means that man has finally done one thing right, and I'll have to stop saying he never does.", who: 'corwin', rec: true },
      { say: "I know, I know. Years of nothing, and then a box turns up at your hatch. I always meant to call.", who: 'corwin', rec: true },
      { say: "I was going to call you next month. I've been going to call you next month for about eleven years now.", who: 'corwin', rec: true },
      { say: "Here's the thing. There's something locked inside this case, and I need you to carry it for me.", who: 'corwin', rec: true },
      { say: "Just carry it. Don't open it, not even on a dare, and don't let anybody talk you round.", who: 'corwin', rec: true },
      { say: "You never once opened a thing that wasn't yours. I used to tease you about it and call you the customs officer.", who: 'corwin', rec: true },
      { say: "It turns out that's exactly why it has to be you, and nobody else I know.", who: 'corwin', rec: true },
      { say: "So look after it, and look after yourself while you're at it.", who: 'corwin', rec: true },
      { say: "I'm sorry it's a box that turned up at your door and not me.", who: 'corwin', rec: true },
      "That's all there is. He recorded it at the galley table, with me sitting right across from him,",
      "and he wouldn't tell me who it was for. I asked, of course.",
      "He said it was for somebody who'd do it right, and then he changed the subject.",
      { if: 'cold', say: "Telk tells me the two of you hadn't spoken in years. Well, now he's spoken." },
      { if: 'cold', say: "I'd give a lot to hear him say anything new, so I hope you were listening." },
      { if: 'warm', say: "Telk said you took the news hard. Take a minute if you need one, I'm not going anywhere." },
      { if: 'warm', say: "I heard that voice every day for six years, and I needed a minute myself." },
      { if: 'doubt', say: "Telk said you didn't swallow the accident story. Good. Neither did I," },
      { if: 'doubt', say: "and after nine days of people nodding kindly at me, I'd started to think I was the only one." },
      "The card under the strap is his as well. It's an old birthday card with a little ship drawn on it,",
      "and one of the fins is bent. I don't know what that's about. I never asked him, and now I can't.",
      "I suppose you'd know better than I would.",
      "What matters is what's locked inside. It's a data shard. He carried it on him day and night,",
      "slept with it under his pillow like a boy with a tooth, and never once told me what's on it.",
      "And somebody wants it. All week I've had strangers asking after Corwin's things, every one of them very polite,",
      "and not one of them has said they're sorry he's dead.",
      "Then there's Korrex. They say a docking clamp killed him. Corwin checked every clamp by hand before every berth,",
      "and he had me write it in the log each time. Six years of that, and I never saw him skip one.",
      "So no, I don't believe in the accident. I think somebody killed him for the thing you're carrying.",
      "I can't prove it yet, and I can't do much about it on my own. Will you hear me out?",
    ],
    choices: [
      { text: 'WHAT WAS CORWIN LIKE?', reply: [
        { if: 'cold', say: "You really don't know, do you. He was loud before he'd had his coffee, and worse after it." },
        { if: 'cold', say: "He sang on the long hauls, badly. And he never once left me behind anywhere, which is more than I can say for most." },
        { if: 'cold', say: "You'd have found all that out for yourself, if either one of you had ever picked up a comm." },
        { if: 'warm', say: "Loud. Stubborn as a stuck hatch. He sang on the long hauls, and he couldn't have carried a tune in a cargo net." },
        { if: 'warm', say: "He was also the first to notice when I'd had a bad day, and he'd fix it with terrible coffee and no questions." },
        { if: 'warm', say: "I still set out two cups on the early watch. Don't read anything into that." },
        { if: '!cold&!warm', say: "Careful. That's the word for him, whatever the report says. The most careful pilot I ever sat beside." },
        { if: '!cold&!warm', say: "He had me practise landing at Korrex with the lights off, over and over, in case I ever had to do it for real." },
        { if: '!cold&!warm', say: "That's the man they say was killed by a docking clamp. So you keep asking questions, courier." },
      ] },
      { text: "WHAT'S ON THE SHARD?", reply: [
        "I don't know, and I flew with him for six years. All he ever let me see of it was the lock.",
        "It's an old smuggler's cipher, the kind Corwin could read upside down and half asleep. I can't read it at all.",
        "But a smuggler's lock wants a smuggler, and I know one he used to fly with.",
      ] },
      { if: 'suspicious', text: 'TELK WAS HIDING SOMETHING.', reply: [
        "You noticed that too? He's frightened of something, I'll give you that much.",
        "When I asked him for a copy of the accident report, he wanted to meet me in a laundry. A laundry. I didn't go.",
        "Leave Telk to me, and I'll find out what's got into him. You've got one job, and it's sitting in that case.",
      ] },
      { if: '!suspicious', text: "I DELIVER. THAT'S THE WHOLE JOB.", reply: [
        "Then I suppose he picked the right person. I'd have chosen somebody else, believe me. Somebody I'd met, for a start.",
        "But Corwin had six years to hand that case to me, and he sent it to a courier. So a courier it is.",
        "Do what you do, then. Keep it shut, keep it with you, and hear me out.",
      ] },
    ],
    next: 'deacon_meet',
  },
  {
    id: 'deacon_meet', chapter: 1, chapterTitle: CH1, title: "THE ONLY MAN WHO'LL TALK", contact: 'mara', stage: 1,
    objective: 'Fly to TradingPost Alpha to meet Deacon.', trigger: 'station', target: 'TRADINGPOST ALPHA',
    lines: [
      "Here's what I've got, and it isn't much. That lock wants a smuggler to open it,",
      "and before I ever came aboard, Corwin flew with one. A man called Deacon.",
      "They ran cargo together for years, the kind of cargo nobody writes down.",
      "If anyone alive knows what that shard opens, it's him.",
      "He works out of TradingPost Alpha. I've marked it on your map. Dock there and ask for him by name.",
      "You ought to know how I found him. I called everyone Corwin ever flew with, one after another.",
      "Most of them hung up the second I said his name. A couple were kind enough to tell me not to call again.",
      "Deacon didn't hang up. He said to send the courier over and he'd pull up a chair, friendly as you like.",
      "And in that whole call he never asked me how Corwin died. Maybe that's nothing. Go carefully with him all the same.",
    ],
    choices: [
      { text: 'WHY WOULD DEACON HELP ME?', reply: [
        "Because he owes Corwin his life. Twice over, to hear Corwin tell it, and Corwin told it often.",
        "One of those times was something they both just called the Korrex run. Neither of them would ever tell me the story.",
        "So if Deacon goes vague on you, say \"Korrex run\" and watch his face. I'd like to know what it does to him.",
      ], set: ['knows_korrex'] },
      { text: 'ANY ADVICE?', reply: [
        "Two things. This channel is scrambled and his isn't, so don't say the word \"shard\" anywhere near him.",
        "And he'll try to sell you something, because he tries to sell everybody something.",
        "He offered me a chair, at a price, before he'd even said hello. Don't buy the chair.",
      ] },
    ],
    next: 'deacon_price',
  },

  // ---- Chapter 2 --------------------------------------------------------------------------
  {
    id: 'deacon_price', chapter: 2, chapterTitle: CH2, title: "DEACON'S PRICE", contact: 'deacon', stage: 2,
    objective: 'Hear Deacon out over the channel.', trigger: 'talk',
    lines: [
      "First a piece of advice, and this one I won't charge for. You're Corwin's kin,",
      "and word is already going round that Corwin's kin is asking questions about him.",
      "Out here that's how people end up as debris. From now on you ask me, and you ask nobody else.",
      { say: "I haven't asked anybody anything. I hauled freight for a week and waited for you to call.", who: 'razz' },
      'So you did, and I was grateful for it. All right. Your uncle.',
      'Corwin is... was. Was a careful man. Thirty years of hauling, and he never lost a cargo or a partner.',
      'I ought to know. I was the partner for a good many of those years.',
      "Then on his last run he took a sealed load for somebody dangerous. I can't give you a name.",
      'What I do know is that he kept a manifest of that run, everything he carried and where he took it.',
      "That thing in your case, and don't tell me what it is, because I can guess.",
      "It's the only key there is to that manifest. So somebody else wants it very badly,",
      "and they aren't the sort to call ahead and then wait a week for an answer.",
      "Now, here's where I stand. I've got a quiet berth on this station,",
      'and there are people who would pay well to learn where it is. The Brightline Combine would pay best.',
      "I've stayed alive this long by not sticking my neck out for strangers,",
      "and you're a stranger who happens to have his surname. So give me one good reason, kid.",
    ],
    choices: [
      { if: 'knows_korrex', text: 'REMEMBER THE KORREX RUN?', reply: [
          '...Now who told you about that? The co-pilot. Of course she did.',
          "That's a low blow, kid, and it landed. My ship came apart on that run,",
          'and Corwin went into the wreck after me and hauled me out with his own two hands.',
          'He never once asked me to pay that back. I used to wish he would.',
          "All right. You'll have my help. For Corwin.",
      ], set: ['deacon_trust'], log: 'REMINDED DEACON OF THE KORREX RUN.' },
      { if: '!knows_korrex', text: 'CORWIN WOULD HAVE HELPED YOU.', reply: [
          'He would have. He did, more than once, and he never sent me a bill for any of it.',
          "I was getting along nicely without thinking about that, and I'd thank you not to make me feel it.",
          "All right, kid. You'll have my help. For Corwin.",
      ], set: ['deacon_trust'], log: "APPEALED TO DEACON FOR CORWIN'S SAKE." },
      { text: 'TALK, OR THE COMBINE HEARS.', reply: [
          "...Well. You're colder than he ever was.",
          'Corwin would have bought me a drink first and saved the threat for afterwards.',
          "Fine. You'll get your help, and it's the same help you'd have had for asking nicely.",
          "I'll remember how I got asked, though.",
      ], set: ['deacon_threat'], log: 'THREATENED TO SELL DEACON OUT.' },
      { text: "WHAT'S IN IT FOR ME?", reply: [
          "Ha! I ask you for a reason and you ask me for a fee. You're Corwin's kin after all.",
          "I can work with that. A courier who's been paid tends to stay hired.",
          "Here's three hundred, as an advance on the trouble you're about to have.",
          'Spend it on something useful before it spends you.',
      ], credits: 300, set: ['deacon_paid'], log: 'TOOK AN ADVANCE FROM DEACON.' },
    ],
    next: 'tail',
  },
  {
    id: 'tail', chapter: 2, chapterTitle: CH2, title: 'SHAKE THE TAIL', contact: 'deacon', stage: 3,
    objective: 'Destroy the ship shadowing you before it reports in.', trigger: 'pirates', amount: 1, spawn: 'tail',
    limit: 100, failOnDeath: true, failText: 'THE SHADOW GOT AWAY',
    lines: [
      'Hold on. Stay on the channel, kid, and take a look at your scope.',
      'So much for nobody following you.',
      "There's a ship sitting out on the trade lane with its running lights off.",
      "It didn't follow you from Kestrel Haven. I checked for that all week, and I'd have seen it.",
      'It picked you up at my door, so it was watching me, and you flew straight into its view.',
      "If that pilot gets home and reports in, somebody learns that Corwin's kin",
      "and Corwin's old partner have been talking, and then we're both finished.",
      "So it doesn't get home. Burn it out of the sky before it can jump.",
      "You've got about a minute and a half.",
      { if: 'hull:fighter', say: "It's a good thing you fly something with teeth. Go and use them." },
      { if: 'hull:transport', say: "You'll be chasing it in that brick, will you?" },
      { if: 'hull:transport', say: "Then turn early, because you won't turn twice, and shoot straight when you get there." },
      { if: 'hull:shuttle', say: "In a shuttle? Then whatever you do, don't let it get its nose round on you." },
      { if: 'hull:shuttle', say: "Get behind it and stay on its tail until it's finished." },
      { if: 'hull:warship', say: 'In a warship? Then this ought to be short.' },
      { if: 'hull:warship', say: "Your only trouble is catching it before it jumps, so don't stop to admire your own guns." },
    ],
    choices: [
      { text: "WHO'S FLYING IT?", reply: [
          "I can't tell you, and that tells me plenty. It has no transponder and no colours,",
          "and there's nothing painted on the hull. Pirates like you to know who robbed you.",
          'A ship that hides its name that carefully is on a respectable payroll.',
          "If I had to bet, and I usually do, I'd say Brightline money.",
      ] },
      { text: 'CONSIDER IT DONE.', reply: [
          "Good. I like a courier who doesn't argue. Whatever else you do, though, don't let it run.",
          'Once that ship jumps, my face goes on a desk at the Combine, and yours goes on the desk beside it.',
      ] },
    ],
    next: 'jax_intro', fail: 'deacon_burned',
    log: 'BURNED THE TAIL BEFORE IT REPORTED IN.', logFail: 'THE TAIL GOT AWAY. DEACON WAS EXPOSED AND FLED.',
  },
  {
    id: 'jax_intro', chapter: 2, chapterTitle: CH2, title: 'THE CORSAIR', contact: 'jax', stage: 3,
    objective: 'Hear Captain Jax Strand out.', trigger: 'talk',
    lines: [
      'Courier! Yes, you, the one sitting in the middle of that lovely debris cloud.',
      "Do you have any idea what you've just done? That ship was mine.",
      "I've stalked it for three days, sleeping in my seat and eating out of tins,",
      'and you come along and swat it in ninety seconds.',
      { say: 'It was following me. Nobody told me there was a queue for it.', who: 'razz' },
      "There's always a queue. Captain Jax Strand. I'm a corsair, I fly out of Sunbreaker Den,",
      "and I hunt the Brightline Combine's ships for a living. You'll know the Combine.",
      "Half of what's in your hold has their stamp on the crate.",
      "What they don't stamp is ships like that one. No name and no colours, paid in cash to follow people.",
      'Whoever was flying it worked for them, and there was a bounty on it for the pilot who brought it down.',
      'I looked up your licence while you were shooting. Four-four-nine, registered to one {fullname} Vann.',
      'That is a magnificent name, and I intend to use every letter of it.',
      { say: "It's Razz.", who: 'razz' },
      { if: 'crew', say: 'And your crew is grinning, {fullname}. I can hear it from here.' },
      { if: 'crew', say: "I like them already. Don't tell them I said so." },
      "So here's how I see it, {fullname}. That was four thousand credits of bounty you just burned.",
      "I'm a reasonable man, so I won't ask for the four thousand.",
      "You owe me a drink. One drink at the very least, and you're the one buying.",
    ],
    choices: [
      { text: 'WANT TO FLY TOGETHER?', reply: [
          "Together? Careful, {fullname}. I should tell you now that I'm unreliable.",
          "I say so up front to everyone, and anyone at the Den will tell you it's true.",
          "They'll also tell you I'm very good company.",
          { if: 'crew', say: "Your crew voted for that line, didn't they? I thought so. Good crew." },
          'Ask me again some day when nobody is shooting at either of us.',
          "I'd like to hear how you say it when you aren't out of breath.",
      ], set: ['met_jax'], lean: 'jax' },
      { text: 'WHO PAID FOR THE TAIL?', reply: [
          'Brightline. They never sign for it, but they always pay.',
          "That ship had engines worth more than everything you're flying,",
          'and nobody fits engines like that just to watch a courier haul freight.',
          "Somebody over there has decided you matter. I'd find out why, if I were you.",
          "I hunt them for the bounty and for spite, and if I'm honest it's mostly the spite.",
          'I learned to fly in the Helios Guard, which is a story for that drink you owe me.',
          "You'll find me at Sunbreaker Den. Mother Tallow runs the bar there and keeps my tab.",
      ], set: ['met_jax'] },
    ],
    next: 'manifest_lead',
  },
  {
    id: 'manifest_lead', chapter: 2, chapterTitle: CH2, title: 'THE IMPOUNDED MANIFEST', contact: 'deacon', stage: 4,
    objective: 'Take the trail to Outpost Korrex.', trigger: 'station', target: 'OUTPOST KORREX',
    lines: [
      "You can breathe out, kid. It's gone, and it never got a word off. I was listening for one.",
      'That was better flying than I expected from somebody who hauls parcels.',
      "I heard Strand on the channel as well. He's harmless enough, so long as you never lend him money.",
      "All right. You've earned what I know, so here it is. That manifest I told you about,",
      "the one from Corwin's last run. The Navy impounded it at Outpost Korrex, not long before he died,",
      'and it has been sitting in a locked file there ever since.',
      "What you're carrying is the key to it, and a key is no use until you've got the lock.",
      "There's only one man who can pull that file for you. His name is Commander Reyes, and he runs the outpost.",
      'Fair warning: Reyes hates smugglers, and he has a particular page in his book for me.',
      'So leave my name out of it. Put in a request like any honest citizen who has lost an uncle,',
      "and wait your turn. He'll hear that.",
      'One more piece of business. The gate to Ember Reach is locked, and I hold jump codes for it.',
      "You'll want them before this is over. Dock at Korrex and I'll send them to you. Not before.",
      'Call it insurance. I want to see you get there before I hand you anything else worth stealing.',
      'And before you ask, because sooner or later somebody will.',
      'I was nowhere near Korrex the night Corwin died. I want that said plainly between the two of us.',
      { say: "I didn't ask.", who: 'razz' },
      "No. Well, now you won't have to. Here, I've got something of his that you ought to hear.",
      'He sent me this a good few years back, and I never could bring myself to wipe it.',
      { say: "Deke. It's me. I'm on the Korrex run again,", who: 'corwin', rec: true },
      { say: "and I've just gone past the spot where I hauled you out of that wreck. I waved. Nobody waved back.", who: 'corwin', rec: true },
      { say: "Listen, here's a strange thing. The gate hummed the whole way through.", who: 'corwin', rec: true },
      { say: "It's a low note, down underneath the engines, and I feel it in my teeth before I hear it.", who: 'corwin', rec: true },
      { say: 'They all do it now. Every gate I cross.', who: 'corwin', rec: true },
      { say: "Nobody else hears it. I've asked around,", who: 'corwin', rec: true },
      { say: "and they look at me as if I've been flying on my own too long. Maybe I have. Maybe I'm just getting old.", who: 'corwin', rec: true },
      { say: "I still haven't called the kid. I know, I know, you needn't say it.", who: 'corwin', rec: true },
      { say: "Have one for me tonight, Deke. The cheap stuff. Don't go opening the good bottle on my account.", who: 'corwin', rec: true },
      "That's him all over. He tells me the gates are humming at him,",
      'and in the same breath he tells me which bottle to open.',
      "I've played that more often this past month than in all the years before it.",
      { if: 'deacon_threat', say: 'And kid? One more thing.' },
      { if: 'deacon_threat', say: 'The next time you want to threaten me, come and do it to my face.' },
      { if: 'deacon_threat', say: 'Corwin always did, and I thought the better of him for it.' },
      { if: 'deacon_trust', say: "He'd have been glad it was you carrying that case." },
      { if: 'deacon_trust', say: "He never could say a thing like that out loud, not to anybody. So I'm saying it for him." },
    ],
    choices: [
      { text: 'WILL REYES ARREST ME?', reply: [
          "Not if you're polite and your hold is clean. Reyes goes by the book,",
          'and the book says a courier with a clean hold is a citizen in good standing.',
          "So before you dock, dump anything you wouldn't want scanned. I don't need to know what it is.",
      ] },
      { text: 'YOU COMING WITH ME?', reply: [
          "To a Navy outpost? Me? I'd rather kiss a reactor, kid.",
          "There are officers on that station who know my face, and I'd like them to go on not seeing it.",
          "You're on your own for this one. I'll be on the channel when you're done.",
      ] },
    ],
    next: 'reyes',
  },
  {
    id: 'deacon_burned', chapter: 2, chapterTitle: CH2, title: 'BURNED', contact: 'deacon', stage: 4,
    objective: 'Find the data broker at Sunbreaker Den.', trigger: 'station', target: 'SUNBREAKER DEN',
    lines: [
      "It's gone, kid. It jumped, and it was sending the whole way out. I heard the burst go.",
      "So that's that. By tonight the Combine will have my face, my ship and the number of my berth,",
      "and I've got about an hour to stop being findable. I'm gone.",
      "This is the last call you'll get from me for a good while.",
      { if: 'deacon_threat', say: "There's a joke in this somewhere. You threatened to sell me to the Combine," },
      { if: 'deacon_threat', say: 'and before you could get round to it, somebody went and did it for nothing.' },
      "Here's what you need before I go. That manifest of Corwin's last run.",
      'The Navy impounded it at Outpost Korrex, not long before he died, and the thing in your case is the key to it.',
      'I meant to send you to the commander there. His name is Reyes,',
      "and he's honest enough to be a nuisance. That's no good now.",
      "You've been seen at my door, and Reyes won't touch anyone who has been seen with me.",
      'So the manifest will have to come out by the back door, and the back door is Mother Tallow.',
      'She keeps a bar at Sunbreaker Den and deals in information from the room behind it.',
      "Whatever is locked up at Korrex, she'll have a copy of it. She has a copy of everything.",
      'She buys anything and she sells it back worse, at twice the price.',
      "Watch your purse while you're in there, and count your change on the way out.",
      'One more thing, and then I really do have to go.',
      'I was nowhere near Korrex the night Corwin died. Whatever you hear about me after today,',
      "and you'll hear plenty, remember that I told you so.",
      { say: "I didn't ask where you were.", who: 'razz' },
      "No. You didn't. Here, take this with you. He sent it to me a good few years back,",
      "and I'd sooner you had it than whoever goes through my berth tonight.",
      { say: "Deke. It's me. I'm on the Korrex run again,", who: 'corwin', rec: true },
      { say: "and I've just gone past the spot where I hauled you out of that wreck. I waved. Nobody waved back.", who: 'corwin', rec: true },
      { say: "Listen, here's a strange thing. The gate hummed the whole way through.", who: 'corwin', rec: true },
      { say: "It's a low note, down underneath the engines, and I feel it in my teeth before I hear it.", who: 'corwin', rec: true },
      { say: 'They all do it now. Every gate I cross.', who: 'corwin', rec: true },
      { say: "Nobody else hears it. I've asked around,", who: 'corwin', rec: true },
      { say: "and they look at me as if I've been flying on my own too long. Maybe I have. Maybe I'm just getting old.", who: 'corwin', rec: true },
      { say: "I still haven't called the kid. I know, I know, you needn't say it.", who: 'corwin', rec: true },
      { say: "Have one for me tonight, Deke. The cheap stuff. Don't go opening the good bottle on my account.", who: 'corwin', rec: true },
      "That's all I have of him. I've played it more often this past month than in all the years before it.",
      'Keep it somewhere safe.',
    ],
    choices: [
      { text: "I'M SORRY, DEACON.", reply: [
          "Don't be. I've run before, more than once, and it turns out I'm good at it.",
          "That was a fast ship, and a minute and a half isn't long.",
          "You stay alive, kid. Corwin would want that, and I'd hate to find myself agreeing with him.",
      ] },
      { text: 'WHERE WILL YOU GO?', reply: [
          "If I told you, it wouldn't be much of a hiding place, would it?",
          "And you'd have one more thing that somebody could ask you about, a lot less kindly than I would.",
          "It's better if you can say you don't know and mean it.",
      ] },
    ],
    next: 'broker',
  },

  // ---- Chapter 3: Commander Reyes, or the back door ---------------------------------------
  {
    id: 'reyes', chapter: 3, chapterTitle: CH3, title: "REYES' TERMS", contact: 'reyes', stage: 5,
    objective: 'Convince Commander Reyes to release the file.', trigger: 'talk',
    lines: [
      "I'll tell you where I stand, courier, since you've waited long enough to hear it.",
      "When your request came in, I sent for your uncle's file, as I would for anyone's.",
      'It came back classified above my rank. On my own station, about a death at my own docks.',
      'I resent that. So I read it anyway. I have read it twice now, which I had no right to do,',
      "and I expect I'll read it again.",
      'The seal on it belongs to a liaison officer of the Guard.',
      'The money that paid for the sealing came from the Brightline Combine.',
      'The payment is noted in the margin, as plainly as a docking fee.',
      "Thirty years I've worn this uniform, and I had never seen that written down before.",
      'There is one page in it you should hear about from me.',
      "It's the Korrex docking log for the night your uncle died. His ship was at berth nine.",
      'At berth ten, right alongside, was a freighter registered to a smuggler called Deacon.',
      "Your own record puts you at TradingPost Alpha this month, and that is Deacon's port.",
      "So I'll assume the two of you have met.",
      { say: "We have. He told me he was nowhere near Korrex that night. I hadn't even asked him.", who: 'razz' },
      'Did he. Then he has had that answer ready for some time.',
      "I won't tell you what it means, because I don't know. I know what the log says, and the log says berth ten.",
      { if: 'race:helios', say: "You're Helios yourself, I see. Then you grew up under the Guard, as I did," },
      { if: 'race:helios', say: "and I needn't tell you what the Guard does with a problem it can't sell." },
      'Now. You are his kin, and that gives you a claim. A claim is not the same as a reason.',
      'Tell me why I should hand a file like that to a courier.',
      "And tell me honestly, if you can. I've had my fill of the other thing this week.",
    ],
    choices: [
      { text: 'I WANT JUSTICE FOR CORWIN.', reply: [
          "Justice. That is the word on my commission, and I'm paid to mean it.",
          "You'd be surprised how seldom anyone says it in this office and keeps a straight face. I believe you.",
          'Most of the file is in a cipher nobody here can read. One piece of it came open,',
          "and it's a set of coordinates near the planet Graxis. That fragment is yours. It's on your board now.",
          "I've also stamped you a NAVY CLEARANCE. Glasswake Archive will open its dock to you on the strength of it.",
          "The rest of the file I'm sending to a Dr Locke at Research Station Helix, who can read what my clerks can't.",
          'And if anyone has told you a different story about that night, go and ask them why.',
          'Politely, if you can manage it.',
      ], standing: [R_HELIOS, 5], set: ['reyes_honest'], log: 'TOLD COMMANDER REYES THE TRUTH.' },
      { text: 'I CAN MAKE IT WORTH YOUR WHILE.', reply: [
          'Bribing a Hegemony officer is a crime, courier. I could have you in a cell before your engines cooled.',
          '...Leave it on the console. If my service is being sold by the page,',
          "I'd be a fool to be the only man in it still giving his away.",
          'One piece of the file came open: coordinates near the planet Graxis. That fragment is yours.',
          'A NAVY CLEARANCE is logged against your licence, and it will get you into Glasswake Archive.',
          'The rest goes to a Dr Locke at Research Station Helix, who reads ciphers. We never spoke.',
          'The berth log you had from me for nothing, before any money changed hands.',
          "Remember that. There are some things I won't sell.",
      ], credits: -500, standing: [R_HELIOS, -3], set: ['reyes_bribed'], log: 'BRIBED COMMANDER REYES (500 CR).' },
      { text: 'WHAT WILL YOU DO ABOUT IT?', reply: [
          "What I'm able to, which isn't much. I'll file a complaint against my own service,",
          "and then I'll watch it vanish the way the file did. I used to think a Navy seal meant something.",
          "Paperwork is how honest men fight, courier, and I've been losing for years.",
          "So somebody else has to go and look, and it can't be me.",
          'One piece of the file came open: coordinates near the planet Graxis. That fragment is yours.',
          'Your NAVY CLEARANCE is logged as well, and it opens the dock at Glasswake Archive.',
          'The rest of the file is going to a Dr Locke at Research Station Helix, who can read it.',
          "As for the berth log, you heard it. Deacon's ship, beside your uncle's.",
          "I won't draw the conclusion for you. I'd only ask you to reach it by evidence, as I would have to.",
      ], set: ['reyes_asked'], log: 'LEARNED THE COMBINE BURIED THE FILE.' },
    ],
    next: 'glasswake',
  },
  {
    id: 'broker', chapter: 3, chapterTitle: CH3B, title: 'MOTHER TALLOW', contact: 'tallow', stage: 5,
    objective: 'Deal with Mother Tallow for the manifest.', trigger: 'talk',
    lines: [
      "There you are. Corwin Vann's little courier. Sit down, dear, you look worn through.",
      "I'm sorry I kept you waiting out there. I like to be sure of a person before I let them past my bar,",
      "and I'm sure of you now.",
      { if: 'crew', say: "And you've brought {crew}. Sit, all of you. The chairs are free." },
      'I knew your uncle. He drank here now and then, paid late and tipped well,',
      "and I was sorry to hear about Korrex. That much is free. Most of what I say next isn't.",
      'I have his manifest, the one the Navy locked away.',
      "There's Guard wax on the seal and Brightline Combine money under the wax,",
      'and it was meant to stay shut for good. But wax melts, dear, for anyone who knows where to hold the candle.',
      'The manifest, the codes that go with it, a back door or two: all of it is for sale.',
      "First, a free sample, since you're family. One of the berth clerks from Korrex drinks here",
      "when he's on leave, and he talks once he's had three. He says that on the night your uncle died,",
      "Corwin's ship was on one berth and Deacon's freighter was on the very next one.",
      "Now, did Deacon tell you he was nowhere near Korrex that night? He did, didn't he.",
      'People tell family all sorts of things, dear. It costs them so much less than the truth.',
      'And one warning before you buy anything. The Hegemony keeps a list of who drinks at my den,',
      'and doing business with me will cost you some standing with them.',
      "I'd rather you heard that from me than from a patrol.",
      { if: 'tail:fail', say: 'Oh, and you have an admirer.' },
      { if: 'tail:fail', say: "The man in the corner pretending not to listen is Captain Jax Strand. He's a corsair," },
      { if: 'tail:fail', say: "he hunts Brightline's ships for the bounty, and he owes me for six rounds." },
      { if: 'tail:fail', say: "Five, Tallow. And I'm not pretending. I'm listening quite openly.", who: 'jax' },
      { if: 'tail:fail', say: "So you're the courier. That ship with no markings, the one you let fly home?", who: 'jax' },
      { if: 'tail:fail', say: "I'd stalked it for three days. It was worth four thousand credits to me.", who: 'jax' },
      { if: 'tail:fail', say: "He's been sulking into my good rum ever since. Pay him no mind, dear." },
      { if: 'tail:fail', say: 'Now, how would you like to settle up?' },
    ],
    choices: [
      { text: 'NAME YOUR PRICE.', reply: [
          "Six hundred credits, dear, and a little of the Hegemony's goodwill, which you weren't using anyway.",
          '...Thank you. I do like a customer who pays at the table.',
          'That buys you the manifest, a NAVY CLEARANCE through my back door,',
          "and the JUMP CODES for the Ember Reach gate. They're on your board now.",
          'One piece of the manifest is already open, and it points at the planet Graxis.',
          "I couldn't tell you why. I've sold a copy to a clever doctor at Research Station Helix as well,",
          "and she'll be calling you. Don't look at me like that, dear. I never said yours was the only one.",
          "And don't tell a soul where you bought it.",
      ], credits: -600, standing: [R_HELIOS, -5], set: ['tallow_paid', 'met_jax'], log: 'BOUGHT THE MANIFEST FROM MOTHER TALLOW.' },
      { text: "PUT IT ON CORWIN'S TAB.", reply: [
          "Corwin's tab? Oh, my dear. Corwin's tab died with Corwin, and it was a long one.",
          "But you're family, and family inherits. You'll carry it for him, then.",
          "You get the same goods as if you'd paid: the manifest, a NAVY CLEARANCE by my back door,",
          'and the JUMP CODES for the Ember Reach gate. One piece of the manifest is open already,',
          "and it points at the planet Graxis. A doctor at Research Station Helix bought a copy. She'll call you.",
          "And one day soon I'll send word, and call in what you owe me.",
          "It won't be money I ask for, dear. It never is.",
      ], standing: [R_HELIOS, -10], set: ['tallow_debt', 'met_jax'], log: 'OWE MOTHER TALLOW A FAVOUR.' },
      { if: 'tail:fail', text: 'THE DRINK IS ON ME, CAPTAIN.', reply: [
          { say: 'Now that is the first sensible thing anyone has said to me all week.', who: 'jax' },
          { say: "You'll pay it in person, though, courier, and not through Tallow's book.", who: 'jax' },
          { say: "I'm unreliable about most things, and I'll tell you so for nothing. I'm very punctual about drinks.", who: 'jax' },
          "That's quite enough, Jax. The courier is here on business.",
          "I'll put the pair of you on credit, dear, his rum and your manifest both.",
          'You get the NAVY CLEARANCE, the JUMP CODES for the Ember Reach gate, and the manifest itself.',
          'One piece of it is open, and it points at the planet Graxis.',
          "A doctor at Research Station Helix bought a copy, and she'll call you.",
          "As for what you owe me, I'll send word when I want a favour. I always do.",
      ], standing: [R_HELIOS, -10], set: ['tallow_debt', 'met_jax'], lean: 'jax', log: 'OWE MOTHER TALLOW A FAVOUR.' },
    ],
    next: 'glasswake',
  },

  {
    id: 'glasswake', chapter: 3, chapterTitle: CH3, title: 'THE GLASSWAKE ARCHIVE', contact: 'locke', stage: 5,
    objective: 'Visit Glasswake Archive.', trigger: 'station', target: 'GLASSWAKE ARCHIVE',
    lines: [
      "Hello? Hello, is that the courier? Razz Vann? Oh, good. I wasn't sure this was the right channel.",
      "My name is Sena Locke. Dr Locke, if we're being formal, which I never manage for long.",
      "I'm an archivist at Research Station Helix. I read old signals and dead ciphers for a living.",
      "Corwin Vann's file reached me this morning, and I haven't put it down since.",
      { if: 'reyes:ok', say: 'Commander Reyes sent it to me himself.' },
      { if: 'reyes:ok', say: 'He said nobody in uniform could be seen reading it a third time.' },
      { if: 'reyes:ok', say: 'Then he asked me, very stiffly, to be careful. I think he meant it kindly.' },
      { if: 'broker:ok', say: 'Mother Tallow sold it to me. She called me dear four times' },
      { if: 'broker:ok', say: "and charged me double, and I've decided to take that as affection." },
      "Most of it will take me days. But there's one entry I could read straight away, and it's about you.",
      "Your uncle made a deposit at Glasswake Archive, here in Origin Reach. It's sealed,",
      "and the seal says it is to be released to his kin and to nobody else. That's you!",
      "Glasswake won't open its dock to anyone without a NAVY CLEARANCE,",
      'which is why nobody has been able to go and look. But you have one now.',
      "So please go, as soon as you can. I'm thrilled, and I'm terrified, and I can't tell which is winning.",
      'Oh, and a pilot called Mara Jane called me, wanting to know whether I could be trusted with you.',
      'I said I hoped so. She asked me to tell you to fly straight, and then she said it again before she hung up.',
      "From her, I gather that's practically a hug.",
    ],
    choices: [
      { text: 'WHAT DID CORWIN LEAVE?', reply: [
          "I don't know yet, and it's driving me up the wall. All I have is the archive's index.",
          'It shows eleven years of entries, one every month, and each one sealed on the day he made it.',
          'Nobody keeps a habit going that long by accident.',
          "I want to know what's in there so badly that it's frankly unprofessional.",
      ] },
      { text: 'WHO KEEPS THE ARCHIVE?', reply: [
          'A Deep Cantor called Ninefold. The Cantors are Kaelos, and Ninefold logs everything',
          'that happens on that station. When you claim a deposit, it sings the contents back to you.',
          'It sings them exactly once, and never again.',
          "So do listen properly the first time. And be polite to it, won't you? It logs manners as well.",
      ] },
    ],
    next: 'archivist',
  },

  // ---- Chapter 4 --------------------------------------------------------------------------
  {
    id: 'archivist', chapter: 4, chapterTitle: CH4, title: 'THE ARCHIVIST', contact: 'locke', stage: 6,
    objective: 'Bring the fragment to Research Station Helix.', trigger: 'station', target: 'RESEARCH STATION HELIX',
    lines: [
        "Right. Your fragment is mostly read, and Corwin's readings fit it like a key fits a lock.",
        "I've checked that four times, because the first three times I didn't believe it.",
        "Now I need the fragment itself. What I've been working from is a copy of a copy,",
        'and it lost something on the way to me. The one on your board is cleaner.',
        "Bring it to Research Station Helix, as quickly as you can. I've marked us on your map.",
        { if: 'tail:fail', say: "Mother Tallow sent me a note this morning, and I'm passing it on just as it came." },
        { if: 'tail:fail', say: 'The ship that got away from you made its report. The Brightline Combine has your face now,' },
        { if: 'tail:fail', say: 'and your licence number. So please keep an eye behind you on the way here.' },
        "I'm not going to tell you what I've found on an open channel. Come to Helix, and I'll say it to your face.",
        "It's rather large, and I'd like there to be somebody else in the room the first time I say it out loud.",
        { say: "You're not making this sound like good news, Doctor.", who: 'razz' },
        "It isn't. It's true, though, and I've always liked that better. I haven't slept since Glasswake.",
        "This is wonderful. It's terrible, but it's wonderful. No, mostly it's terrible.",
      ],
    choices: [
      { text: 'WHAT DID YOU FIND?', reply: [
          "Not on this channel! I'm sorry. I'll tell you this much and no more.",
          "Corwin's counts and your fragment agree with each other. They agree so exactly",
          'that I got up and locked the lab door, and nobody has ever wanted to break into my lab before.',
        ] },
      { text: 'CAN I TRUST YOU?', reply: [
          "I'd wonder the same, in your place. I'm a stranger who rang you up and started asking for things.",
          "Here's what you can trust. The Combine wants this buried, and I want it understood,",
          'and those are not the same thing at all. Nobody has ever paid me enough to keep a secret.',
        ] },
    ],
    next: 'graxis_run',
  },
  {
    id: 'graxis_run', chapter: 4, chapterTitle: CH4, title: 'THE RACE TO GRAXIS', contact: 'locke', stage: 7,
    objective: 'Reach Graxis before the Combine survey ship does.', trigger: 'planet', target: 'GRAXIS',
    // (A race across the sector: its clock spreads with the layout, so the run is as tight as it was.)
    limit: 180 * SPREAD, failText: 'THE COMBINE REACHED GRAXIS FIRST',
    lines: [
        "You're here! Good. Sit down. No, you're in a cockpit, you are sitting down. Listen, then.",
        'This is what I thought at first. I thought the gates must throw off some kind of haze when a ship goes through,',
        "and that we've all been looking at the sun through it, like a lamp through smoke.",
        'The sun would only look dimmer, you see. Nothing would really be wrong with it.',
        "I had it the wrong way round. There's no haze. The sun really is dimmer, and the gates are the reason.",
        "A gate doesn't leak anything, Razz. It takes. Every crossing draws its power out of a star,",
        'and here in the Reach the star it draws on is the Helios sun.',
        "Ninefold's notes and Corwin's counts agree to the last decimal place. The gates are eating the sun.",
        'The more we all fly, the faster it goes. Somebody worked that out long before I did,',
        'and then paid to have it buried in a Navy file.',
        { say: "I've been through those gates four times a week since the day I got my licence.", who: 'razz' },
        'So has everybody. I came out to Helix through one myself.',
        'Nobody alive built them, so nobody alive ever thought to ask what they run on.',
        "There's more, and this part is urgent. The fragment gives a place.",
        "There's a cache hidden in the cloud tops of Graxis, the gas giant, and Corwin found it before anybody else did.",
        "That's what the cloud-skimmer was for.",
        'And the Combine launched a survey ship for Graxis a few minutes ago. I watched it leave on my own array.',
        "They're racing you there, Razz. Go now, and warp if you have to.",
      ],
    choices: [
      { text: 'WHAT KIND OF CACHE?', reply: [
          'Pre-collapse. It was left by the people who built the gates. They were called the Iskel,',
          'and that name is very nearly all we have of them. Anything they made is worth more than this whole station.',
          'Somebody will kill for it. I think somebody already has.',
        ] },
      { text: 'ON MY WAY.', reply: [
          "Good! One warning before you go. Don't trust your sensors once you're in the cloud tops.",
          'They lie when the storms are up, and Graxis always has storms. Go by your eyes.',
        ] },
    ],
    next: 'cache_found', fail: 'cache_lost',
    log: "REACHED CORWIN'S CACHE AT GRAXIS FIRST.", logFail: 'THE COMBINE REACHED GRAXIS FIRST.',
  },
  {
    id: 'cache_found', chapter: 4, chapterTitle: CH4, title: "CORWIN'S CACHE", contact: 'locke', stage: 7,
    objective: "Hear Dr. Locke's findings.", trigger: 'talk',
    lines: [
        'You beat them! You actually beat them there.',
        "I've been holding my breath since you left Helix, and I'd like you to know that.",
        "I'm looking at it through your scope. The cache is real, Razz. That's Iskel work.",
        "It's older than any record I have, and I keep records that were old before the Kaelos began keeping theirs.",
        "And look there, on the side of it. That little box is a courier's beacon, and it's still running. It's Corwin's.",
        'Somebody has scratched a picture on the housing, a little ship with one of its fins bent.',
        'The survey ship has turned back. They came close enough to see that the vault is sealed,',
        'and your shard is the only key to it. While you hold the shard, that vault stays shut.',
        'Which makes you the most valuable person in this sector.',
        "I'm so sorry. I don't think that's a compliment.",
        "Now, the next thing. There's a wreck in Ember Reach called the Hollow Queen,",
        "and a Morvak crew has been stripping it for years. I'm told they know why it died.",
        "I think it may have died of the very thing we've just found. Would you go and ask them?",
        "You'll need your JUMP CODES for the gate. ...Yes. I know. The gate.",
        "I haven't worked out how to feel about that either.",
      ],
    choices: [
      { text: 'WHAT DID CORWIN WANT WITH IT?', reply: [
          'To give it away, I think. He pinged my array from Graxis not long before he died,',
          "and it wasn't a distress call, or a message to anybody. It was a request to open a public archive entry.",
          'You only file one of those when you want everybody to be able to read something.',
        ] },
      { text: "WHAT'S IT WORTH?", reply: [
          "To science, everything. I'd give ten years of my life for an hour inside it.",
          "To the Combine, I'd guess it's a monopoly on jump drives for the next hundred years.",
          'Whatever the Iskel knew about crossing space is in that vault, and nobody else alive has it.',
        ] },
    ],
    next: 'wreck',
  },
  {
    id: 'cache_lost', chapter: 4, chapterTitle: CH4, title: 'THE HAULER', contact: 'locke', stage: 7,
    objective: 'Stop the Combine hauler before it jumps out with the core.', trigger: 'pirates', amount: 1, spawn: 'hauler',
    limit: 120, failOnDeath: true, failText: 'THE HAULER JUMPED OUT',
    lines: [
        'Oh, no. No, no. Razz, their survey ship got there ahead of you.',
        "I watched it go in on my array, and there wasn't a thing I could do about it.",
        "They couldn't open the vault without your shard, so they've done the next worst thing.",
        "They've cut the core out of the cache and loaded it on a hauler, and the hauler is climbing out of the clouds now.",
        "It's coming your way, and it means to jump out as soon as it's clear of the planet.",
        "That core is the cache's memory, and it's the only copy there is. Without it the vault is a dead stone.",
        'Stop it, Razz. Please. You have about two minutes.',
      ],
    choices: [
      { text: 'WHAT IS IN THE CORE?', reply: [
          'Iskel records. The people who built the gates, setting down in their own hand how they did it.',
          'Nobody has ever read a word of theirs. If that hauler jumps, nobody ever will, except the Combine.',
        ] },
      { text: 'HOW BIG IS THIS HAULER?', reply: [
          "It's a Combine freighter. It's armoured, it's armed, and it's in a great hurry.",
          "Aim for the engines, I suppose? I'm an archivist, Razz. Aim for all of it.",
        ] },
    ],
    next: 'wreck', fail: 'wreck',
    log: 'TOOK THE CACHE CORE BACK FROM THE COMBINE HAULER.', logFail: 'THE COMBINE GOT THE CACHE CORE AWAY.',
  },

  {
    id: 'wreck', chapter: 4, chapterTitle: CH4, title: 'THE HOLLOW QUEEN', contact: 'tallow', stage: 7,
    objective: 'Approach the Hollow Queen in Ember Reach.', trigger: 'station', target: 'HOLLOW QUEEN', sector: 1,
    lines: [
        { if: '!broker:ok', say: 'Good evening, dear.' },
        { if: '!broker:ok', say: "This is Mother Tallow, at Sunbreaker Den. We haven't met, but I knew your uncle," },
        { if: '!broker:ok', say: 'and Jax Strand tells me you owe him a drink. He tells everybody. I keep the bar there, and I sell what I hear.' },
        { if: 'broker:ok', say: "It's Mother Tallow again, dear." },
        { if: 'broker:ok', say: "Don't clutch your purse like that. I'm not calling about money." },
        { if: 'tallow_debt', say: "And this isn't the favour, either. You'll know the favour when it comes." },
        'Your Dr Locke wants you at the Hollow Queen, and she has been asking all over Ember Reach',
        "who knows the Morvak crew that's stripping her. The answer is me, dear.",
        "Their boss owes me for a great deal of rum, so I've put him on this channel.",
        { if: 'cache_lost:fail', say: 'I hear the Combine got away with the heart of that cache of yours.' },
        { if: 'cache_lost:fail', say: "It's a pity, but crying won't mend it, dear. Salvage might, and you're about to meet the best salvagers alive." },
        { if: 'cache_lost:ok', say: 'I hear you took something back off a Combine hauler today.' },
        { if: 'cache_lost:ok', say: "Took it, for nothing! I'd have sold it back to them at a price, dear. But you're young yet." },
        "Go on, Orm. Say hello to the courier, and don't shout.",
        { say: 'ORM TCHAKK! Boss of the Third Spanner, the finest wrecking crew in Ember Reach!', who: 'orm' },
        { say: 'And I do not shout, Tallow. This is how I talk.', who: 'orm' },
        { say: 'You come to see the Queen, courier? Good! Everybody should see her once.', who: 'orm' },
        { say: 'The Hollow Queen was the great ship of the Morvak. We built her to fly between the stars without gates.', who: 'orm' },
        { say: 'No gates at all! She did not.', who: 'orm' },
        { say: 'Fifteen years my crew strips her, and still she is not finished.', who: 'orm' },
        { say: 'The Wreck Barons come every season and wave their claims at us. We wave back.', who: 'orm' },
        { say: 'A claim is paper, friend, and paper never shot anybody.', who: 'orm' },
        { say: 'Tallow says the people hunting you fly very big ships. So fly in close to the Queen,', who: 'orm' },
        { say: 'and my crew will fit you a BOARDING CLAMP off her own docks.', who: 'orm' },
        { say: 'With a clamp, a small ship can bite onto a big one and go aboard.', who: 'orm' },
        { say: 'Free! No charge! I am a philosopher, and a philosopher can afford one free thing every ten years.', who: 'orm' },
        'Free, he says. Count your fingers afterwards, dear, and then count your hull plates.',
      ],
    choices: [
      { text: 'WHAT WAS THE SHIP FOR?', reply: [
          { say: 'No toll! No queue at the gate! No Helios clerk asking what is in your hold! That was the dream.', who: 'orm' },
          { say: 'Some Morvak did sums on a tablecloth in a bar, and the sums said a hull could drink from a star by itself,', who: 'orm' },
          { say: 'with no gate in between.', who: 'orm' },
          { say: 'A brave idea! It is the same brave idea as a man who jumps off a roof to learn about the ground.', who: 'orm' },
        ] },
      { text: 'WHAT WENT WRONG?', reply: [
          { say: 'Everything, friend! They lit the drive, and the drive pulled on the sun, and then the sun pulled back.', who: 'orm' },
          { say: 'She split open like a dropped plate, with her whole crew inside. We still find their boots.', who: 'orm' },
          { say: 'A hull is not a gate, and optimism is not armour. Put that on my tomb, and spell it right.', who: 'orm' },
          "He has that carved on three tombs already, dear, and he isn't in any of them.",
          "Morvak wisdom comes cheap. It's Morvak salvage you pay for.",
        ] },
    ],
    next: 'hive_call',
  },

  // ---- Chapter 4, the detour: the hive under LUMEN SHARD (optional; docs/planet-plan.md 4.3) ------
  {
    id: 'hive_call', chapter: 4, chapterTitle: CH4, title: 'THE FIRST PING', contact: 'locke', stage: 7,
    objective: "Hear Dr. Locke out about Corwin's first ping.", trigger: 'talk',
    lines: [
        { if: 'wreck:ok', say: "You're at the Queen! Orm Tchakk has just called to tell me your BOARDING CLAMP is fitted." },
        { if: 'wreck:ok', say: "He asked me to remind you that it was free. He asked twice, and then he asked whether I'd written it down." },
        { if: 'wreck:ok', say: 'A ship that tried to drink from a star with no gate, and it tore her in half.' },
        { if: 'wreck:ok', say: "So the Morvak learned what Corwin learned, the hard way round. I've written that down as well." },
        { if: 'cache_lost:ok', say: "And your core is safe. I've had it carried back down to Graxis and set in its cradle." },
        { if: 'cache_lost:ok', say: 'The vault is whole again, and shut, and it will stay shut for as long as you keep the shard.' },
        { if: 'cache_lost:fail', say: "I keep thinking about that core. There's nothing to be done about it today," },
        { if: 'cache_lost:fail', say: "so I'm trying to think about something I can do. Which brings me to this." },
        "Before the Combine makes its next move, there's a thing I should have noticed sooner.",
        'I went back through the logs of my array. Corwin pinged it twice in the weeks before he died,',
        'and until last night I had only ever looked at the second one.',
        'The second came from Graxis, and you know now what he found there.',
        'The first came three days earlier, from a world called LUMEN SHARD, out in the Azure Spur.',
        'It came from the ground, Razz. He had landed.',
        'Nobody lives on the Shard, and nobody has for a very long time. Something nests there now.',
        'I think Corwin left something of his underneath it, and pinged me so that somebody would know where to look.',
        { if: 'recorder', say: "...Wait. Your log says you've been down to the Shard already." },
        { if: 'recorder', say: 'You went down there by yourself, and you came back out with his flight recorder?' },
        { if: 'recorder', say: 'Razz! Play it for me. Please. Right now.' },
      ],
    choices: [
      { if: 'recorder', text: "I ALREADY WENT DOWN. LISTEN.", reply: [
          "I'm patching it through to my array now. Don't touch anything.",
          'No, do touch the thing that plays it. Go on.',
        ], go: 'hive_found' },
      { if: '!recorder', text: "I'LL GO DOWN.", reply: [
          "Thank you. I didn't like to ask. It's LUMEN SHARD, in the Azure Spur,",
          "through the gate your NAVY CLEARANCE opens. I won't send you down blind, though.",
          'A Kaelos survey team has been reading that sky, and I want their readings in my hands first.',
        ], go: 'hive_descent', log: "WENT DOWN TO LUMEN SHARD AFTER CORWIN'S FIRST PING." },
      { if: '!recorder', text: "WHAT'S DOWN THERE?", reply: [
          'I can do better than tell you. Let me show you what the Kaelos survey saw.',
          "I ought to warn you that it isn't restful.",
        ], go: 'hive_wings' },
      { if: '!recorder', text: 'NOT NOW.', reply: [
          "Then it waits. It has waited this long already, and whatever he left there isn't going anywhere.",
          "I'll keep the coordinates for you.",
        ], set: ['hive:skipped'], go: 'offer', log: "LEFT CORWIN'S FIRST PING FOR ANOTHER DAY." },
    ],
    next: 'offer',
  },
  {
    id: 'hive_wings', chapter: 4, chapterTitle: CH4, title: 'SOMETHING WITH WINGS', contact: 'locke', stage: 7,
    objective: 'Decide whether to go down to LUMEN SHARD.', trigger: 'talk',
    lines: [
        'The Kaelos keep a survey team in the Azure Spur. Last month they sent a drone down to the Shard to map it.',
        "I'm putting its last frame on your screen. It only ever sent the one.",
        'There. Do you see the wings? Something with wings, coming up from under the cloud,',
        "and by the scale bar it's the size of your ship. It took the drone in a single pass.",
        "The Kaelos logged the loss, and they haven't sent another.",
        "This is what the drone mapped before that. Under the violet flats there's a cave,",
        "and in the cave there's a waystone. That's a pre-collapse marker, Iskel work again.",
        'The hive has grown over the cave and the stone, both.',
        'Corwin flew down through all of that and landed anyway.',
        'I never met the man, and I already know he was like that.',
      ],
    choices: [
      { text: "I'LL GO DOWN.", reply: [
          "Of course you will. You're his kin. LUMEN SHARD, then, in the Azure Spur.",
          "Give me a little time first, would you? I want the survey team's sky readings before you go anywhere near it.",
        ], go: 'hive_descent', log: "WENT DOWN TO LUMEN SHARD AFTER CORWIN'S FIRST PING." },
      { text: 'NOT NOW.', reply: [
          "I don't blame you in the least. I've looked at that frame six times, and I wouldn't go either.",
          "The Shard isn't going anywhere. Neither, I think, is what's under it.",
        ], set: ['hive:skipped'], go: 'offer', log: "LEFT CORWIN'S FIRST PING FOR ANOTHER DAY." },
    ],
    next: 'offer',
  },
  {
    id: 'hive_descent', chapter: 4, chapterTitle: CH4, title: 'CLEAR THE SKY', contact: 'locke', stage: 7, sector: 2,
    objective: 'Fly down to LUMEN SHARD and bring down the broodmother over the hive.', trigger: 'pirates', amount: 1, spawn: 'brood',
    target: 'LUMEN SHARD', failOnDeath: true, failText: 'SHOT DOWN OVER LUMEN SHARD',
    lines: [
        "Here's what the Kaelos readings tell me. Corwin's ping came from a cave mouth on the Shard's violet flats,",
        'and the sky above it belongs to the hive. There are hundreds of the small ones in the air at any hour.',
        "They aren't the real trouble. Something very big nests right above the cave.",
        "The Kaelos call it the broodmother, and until it's brought down, nobody lands there.",
        'Not you, and not anybody else.',
        "So that's the job, and I'm sorry it isn't a nicer one. Bring down the broodmother, and the sky should clear.",
        "I'll be on the channel the whole way down. I'll probably be talking.",
        'It helps me, and I hope it helps you.',
      ],
    choices: [
      { text: 'HOW DO I GET DOWN?', reply: [
          "Fly straight into the Shard's atmosphere and ride the cloud down. Your skimmer field will hold.",
          "It held for Corwin. The cave mouth will come up on your scope once you're underneath the cloud.",
        ] },
      { text: 'ANY ADVICE?', reply: [
          'Keep moving, and never stop to aim. The Kaelos telemetry says the small ones can bite',
          'straight through a shield if you sit still for them. The drone sat still.',
        ] },
    ],
    next: [{ if: 'recorder', to: 'hive_found' }, { to: 'hive_cave' }], fail: 'hive_lost',
    log: 'CLEARED THE SKY OVER THE HIVE ON LUMEN SHARD.', logFail: 'SHOT DOWN IN THE SKY OVER LUMEN SHARD.',
  },
  {
    id: 'hive_cave', chapter: 4, chapterTitle: CH4, title: 'WHAT CORWIN LEFT', contact: 'locke', stage: 7, sector: 2,
    objective: 'Land at the hive on LUMEN SHARD, go in on foot and find what Corwin left.', trigger: 'hive', target: 'LUMEN SHARD',
    failOnDeath: true, failText: 'SHOT DOWN OVER THE HIVE',
    lines: [
        "It's down! I saw it fall on the Kaelos feed. The sky has gone quiet, Razz, and the small ones are scattering.",
        'I may have shouted. There was nobody here to hear it.',
        'Set down at the cave mouth, and go in on foot. Take a lamp with you. Take two lamps.',
        { if: 'crew', say: "{crew}, go in together, would you? I'd feel a good deal better." },
        'His ping came from deep inside, well past anything the drone could see.',
        'Whatever he left has been down there for weeks, and the hive will have grown over it by now.',
        'You may have to cut it out.',
        "I'll stay on the channel. If it goes quiet while you're down there,",
        'that will be the rock getting in the way, and not me. Probably.',
      ],
    choices: [
      { text: 'WHAT AM I LOOKING FOR?', reply: [
          'His flight recorder, if he was the man I think he was. Thirty years a courier,',
          'and by every account he never went anywhere without keeping a record of it.',
          "He'd have put it somewhere dry, where his own kin would think to look.",
        ] },
      { text: "WHAT IF I DON'T COME OUT?", reply: [
          'Then your beacon lifts you out, you wake up in orbit with a headache,',
          "and you go back in when you're ready. Corwin's things are patient. They've had to be.",
        ] },
    ],
    next: 'hive_found', fail: 'hive_lost',
    log: "CUT CORWIN'S RECORDER OUT OF THE HIVE ON LUMEN SHARD.", logFail: 'SHOT DOWN OVER THE HIVE BEFORE FINDING WHAT CORWIN LEFT.',
  },
  {
    id: 'hive_found', chapter: 4, chapterTitle: CH4, title: "CORWIN'S RECORDER", contact: 'locke', stage: 7,
    objective: "Hear what Corwin's recorder says.", trigger: 'talk',
    lines: [
        "It's his flight recorder. I can read the serial plate from here.",
        "The hive's resin sealed it in and kept it bone dry, which is the first kind thing that hive has done for anybody.",
        'Give me a moment with the audio. ...There.',
        { say: "Vann, logging. I'm on the ground at Lumen Shard, underneath a hive,", who: 'corwin', rec: true },
        { say: 'which was not the plan when I got up this morning.', who: 'corwin', rec: true },
        { say: "There's a waystone down here. It's pre-collapse, the same make as the gates,", who: 'corwin', rec: true },
        { say: 'and its markings point at Graxis. Of course they do. Nothing I want is ever anywhere pleasant.', who: 'corwin', rec: true },
        { say: 'Second item. I lifted a Brightline packet off a relay at Thalassa on my way out here.', who: 'corwin', rec: true },
        { say: 'It carries Halvarn\'s seal, and there\'s one line in it. "Vann. No witnesses."', who: 'corwin', rec: true },
        { say: "Well. It's nice to be noticed.", who: 'corwin', rec: true },
        { say: "A hired pilot has the job. The fee has been paid already, in full, to a smuggler's account.", who: 'corwin', rec: true },
        { say: "Don't ask me whose.", who: 'corwin', rec: true },
        { say: "I'm leaving this here in case the Shard turns out to be as far as I get.", who: 'corwin', rec: true },
        { say: "If you've dug it out, then I didn't finish what I started. So somebody finish it for me.", who: 'corwin', rec: true },
        { say: "I'm going on to Graxis. Vann out.", who: 'corwin', rec: true },
        "A hired pilot. A fee paid into a smuggler's account. And a man called Halvarn, who put his seal on the order.",
        "That isn't a rumour any more, Razz. That's proof that the Combine ordered your uncle killed.",
      ],
    choices: [
      { text: 'WHO IS HALVARN?', reply: [
          "He's the Brightline Combine's fixer. He signs the things nobody else there will put a name to.",
          'He has never been charged with anything, because until today nobody had his seal on an order.',
          "You have it now. I expect you'll be hearing from him.",
        ], set: ['hive:proof'] },
      { text: 'SEND IT TO EVERY NEWS FEED.', reply: [
          "Not yet! Please, not yet. Proof is worth the most while they don't know you have it.",
          "The moment it's on the feeds they'll call it a forgery, and then they'll come looking for the recorder.",
          "I'll make copies tonight, and put them in places even I would have trouble finding.",
        ], set: ['hive:proof', 'proof:copies'] },
      { text: 'PLAY HIS VOICE AGAIN.', reply: [
          { say: "...So somebody finish it for me. I'm going on to Graxis. Vann out.", who: 'corwin', rec: true },
          "He sounds tired. And he sounds very sure of himself, doesn't he?",
          "I never met him, but everybody I've asked tells me that was always Corwin.",
        ], set: ['hive:proof'] },
    ],
    next: 'hive_mara',
    log: "CORWIN'S RECORDER: THE COMBINE ORDERED HIS DEATH, UNDER HALVARN'S SEAL.",
  },
  {
    id: 'hive_mara', chapter: 4, chapterTitle: CH4, title: 'HIS VOICE', contact: 'mara', stage: 7,
    objective: 'Hear Mara out.', trigger: 'talk',
    lines: [
        "Razz, it's Mara. Dr Locke patched me in for that. She warned me first, and it didn't help.",
        "That was his voice. I'd stopped expecting to hear it say anything new.",
        { if: 'cold', say: 'You never heard him like that, did you?' },
        { if: 'cold', say: 'Tired and stubborn, and making jokes about the people who wanted him dead.' },
        { if: 'cold', say: "That was Corwin on any day that was going badly. I wish you'd had more of them with him." },
        'Keep that recorder close. If Halvarn learns it has come up out of that hive,',
        "he'll want it back even more than he wants the shard.",
        "Now think about what he said. Paid in full, to a smuggler's account.",
        'And Deacon told you, without your even asking, that he was nowhere near Korrex that night.',
        { if: 'reyes:ok', say: "The Navy's own docking log has his freighter at berth ten." },
        { if: 'reyes:ok', say: "Corwin's ship was at berth nine." },
        { if: 'broker:ok', say: "Tallow's berth clerk has his freighter on the very next berth to Corwin's." },
        { if: 'broker:ok', say: "I don't like trusting that woman, but she doesn't sell things that aren't true." },
        "So he lied about where he was, his ship was sitting right beside Corwin's,",
        "and somebody paid a smuggler. I'm done guessing, Razz. It was Deacon.",
        { if: 'side:korrex', say: 'And you heard Ida Pell. He walked the whole night shift down to the bar' },
        { if: 'side:korrex', say: "and paid them to forget what they'd seen, before the medics had even come." },
        { if: 'side:korrex', say: "A grieving friend doesn't do that, Razz. A man cleaning up after himself does." },
        'When I called him that first time, he never asked me how Corwin died. I told you so the day we met,',
        "and I told you it might be nothing. He didn't ask because he didn't need to.",
        'Six years I sat in the next seat, and I... Sorry. Give me a second.',
        "I'm fine. I'm always fine.",
      ],
    choices: [
      { text: "I'M HERE. TAKE YOUR TIME.", reply: [
          "...I know you are. That helps more than I'm going to admit, so don't ask me to.",
          "When Corwin left you the shard, I thought he'd lost his mind.",
          "I can trust you with his voice. Don't make a thing of it, {fullname}.",
        ], lean: 'mara' },
      { text: 'HALVARN IS GOING TO PAY.', reply: [
          "Good. Make it cost him, Razz, and do it out in the open, where the Combine can't pay to have it sealed.",
          "Just don't let it cost you what it cost Corwin. I can't go through this a second time.",
        ] },
      { text: 'DEACON DID THIS.', reply: [
          "Yes. I'd give a lot to be able to tell you you're wrong.",
          'He called you kid and pulled up a chair for you, and all that time he knew.',
          "We'll find him, Razz, and he can say it to our faces. Together.",
        ], set: ['blame_deacon'] },
      { text: 'NOT DEACON.', reply: [
          "Then tell me why he lied about that night. Give me one good reason, and I'll listen to it. I promise you that.",
          "Corwin called that man his friend for longer than I've been flying.",
          "I'd like to be wrong about Deacon. I'd like that more than you know.",
        ], set: ['defend_deacon'] },
    ],
    next: 'offer',
  },
  {
    id: 'hive_lost', chapter: 4, chapterTitle: CH4, title: 'THE HIVE KEEPS IT', contact: 'locke', stage: 7,
    objective: "Hear Dr. Locke out.", trigger: 'talk',
    lines: [
        { if: 'hive_descent:fail', say: "Razz? Razz, can you hear me? Your beacon's up, thank goodness." },
        { if: 'hive_descent:fail', say: 'The sky over the Shard took you down before you ever got near the cave.' },
        { if: 'hive_cave:fail', say: "Razz? Razz, can you hear me? Your beacon's up, thank goodness." },
        { if: 'hive_cave:fail', say: 'They brought you down right over the cave mouth, with the way in underneath you.' },
        "You're alive, and that's the part that matters. I mean it. I talked you into going down there,",
        "and I've spent the last ten minutes wishing I hadn't.",
        'The hive keeps what Corwin left, for now. It has kept it this long.',
        "And I'm sorry to say I don't think we'll get a second try soon,",
        "because something tells me the Combine isn't going to wait for us.",
      ],
    choices: [
      { text: 'I WAS CLOSE.', reply: [
          "You were. Close counts for nothing with a hive, I'm afraid, and it counts for less with the Combine.",
          'Go and get your ship patched, and let me do the worrying about the Shard for a while.',
        ], set: ['hive:fail'] },
      { text: "IT'S STILL DOWN THERE.", reply: [
          "It is, and it will keep. Corwin put it there to wait for somebody, and it's good at waiting.",
          "The Combine's people aren't. They'll make their move before we can go back.",
        ], set: ['hive:fail'] },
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
      "Huh. There's a message on my board from the Kestrel Haven dock office,",
      "and for once it isn't about berth fees.",
      '"Courier 449: a parcel is being held for you at the desk. Please collect it."',
      "That's all it says. A parcel, for me.",
      "I carry parcels. I don't get them. In my whole life the only thing anybody ever sent me",
      "was Corwin's case, and look how that turned out.",
      "There's no sender on the slip, only the date it was handed in. I've read that date three times now,",
      'and it still says this parcel was posted weeks after Corwin died.',
      "So it isn't from him. And I can't think of one other person alive who'd post me anything.",
      { if: '!crew', say: "It's probably nothing. A catalogue, or somebody's idea of a joke." },
      { if: '!crew', say: "With my luck it never is. Home, then, and we'll see what I've been sent." },
      { if: 'crew', say: "It's probably nothing, {crew}." },
      { if: 'crew', say: "A catalogue, or somebody's idea of a joke. With my luck it never is." },
      { if: 'crew', say: "Home, then, all of us, and we'll see what I've been sent." },
    ],
    next: 'ghost_found',
  },
  {
    id: 'ghost_found', chapter: 6, chapterTitle: CH6, title: 'A PARCEL FOR 449', contact: 'razz', stage: 11,
    objective: 'Open the parcel.', trigger: 'talk', pay: 0,
    lines: [
      'So here it is. One flat parcel, about the size of a chart folder, wrapped in brown paper.',
      "The clerk says a courier handed it in weeks ago and didn't wait for a receipt.",
      "There's no return address. It says \"Courier 449\" on the front, and nothing else.",
      "I've stood here holding it for a full minute. All these years of never opening anything,",
      "and I've got the habit so badly that I checked the slip again to be sure it was mine.",
      "It is mine. It's the first parcel I've ever been allowed to open. ...All right. Here goes.",
      "It's a star chart, drawn by hand, in ink. One route is marked on it in red.",
      'It runs out through the gate to the Maw, right to the edge of the black hole,',
      'and it stops at a station called Event Horizon Watch.',
      "There's no letter with it, and no name anywhere.",
      "There's only a little drawing down in the corner, where a signature would go.",
      "It's a ship with one of its fins bent.",
      "The same little ship that's on the birthday card in Corwin's case.",
      "He never once signed his name to anything he gave me. When I was small he'd leave things at our hatch,",
      'wrapped up in old flight charts, and all they ever had on them was that ship.',
      'I asked him once why he drew the fin bent. He said it was bent on the real one,',
      'and a signature ought to be honest about the dents.',
      { if: 'cache_found:ok', say: 'I saw that ship again at Graxis, scratched into the housing of his beacon.' },
      { if: 'cache_found:ok', say: "Locke read it out to me, and I thought, well, there's the last one he ever drew." },
      { if: 'trench_run:ok|trench_run:fail', say: 'It was at the mouth of the Seam as well. Locke described it to me, and I let it go by.' },
      { if: 'trench_run:ok|trench_run:fail', say: "A dead man's old mark, I thought, like initials cut into a wall." },
      'But a scratch in metal could be any age. This is fresh ink on new paper,',
      "and the dock office's own slip says it was posted weeks after Korrex.",
      'And nobody else knows what that ship means. Mara flew under the real fin for six years,',
      'and she had to ask me about the one on the card.',
      'So either a ghost has learned to use the post, or my uncle is not dead.',
      "Corwin's alive. He's alive, and he's sitting on the edge of a black hole,",
      'and he owes me a great many birthday cards.',
      { if: 'crew', say: '{crew} have watched me work all that out,' },
      { if: 'crew', say: 'standing at a parcel desk with my mouth open.' },
      { if: 'crew', say: 'Nobody has said a word. Thank you for that.' },
    ],
    choices: [
      { text: 'FIND CORWIN', reply: [
        'Not on my own, though. Somebody else ought to hear this',
        'before I go flying off to the Maw after a drawing.',
        { if: '!mara_cuts:ok', say: 'Mara. It has to be Mara first.' },
        { if: '!mara_cuts:ok', say: 'Six years in the seat next to his, and she thinks she buried him.' },
        { if: 'mara_cuts:ok&met_jax', say: "Mara won't take my calls, and I earned that." },
        { if: 'mara_cuts:ok&met_jax', say: 'Strand will. He has never yet told me I was imagining things.' },
        { if: 'mara_cuts:ok&!met_jax', say: "Mara won't take my calls, and I earned that." },
        { if: 'mara_cuts:ok&!met_jax', say: "Dr Locke still does. She'll want to see the chart, at the very least." },
      ] },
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
      { say: "Mara, it's Razz. Are you sitting down? I'm at Kestrel Haven. There was a parcel waiting for me at the desk,", who: 'razz' },
      { say: 'with no sender on it, and it was posted weeks after Korrex.', who: 'razz' },
      { say: "I think Corwin sent it. I think he's alive.", who: 'razz' },
      'Say that again, {fullname}. Slowly.',
      "And hold whatever you've got up to the screen, where I can see it.",
      { say: "It's a star chart, drawn by hand, with a route marked out to the Maw. And it's signed. Look at the corner.", who: 'razz' },
      'The little ship with the bent fin. The one on your birthday card.',
      "Razz, that's a doodle. Anybody who had ever seen his ship could have drawn it.",
      { say: "Nobody else ever did. It's how he signed things to me when I was small, in place of his name.", who: 'razz' },
      { say: "I never told anyone that, and I'd bet you every credit I've got that he never did either.", who: 'razz' },
      { if: 'side:locker', say: "...In that locker room I told you that you didn't have to explain the fin to me." },
      { if: 'side:locker', say: 'Six years I wondered about it. And all along it was his name, and he only ever wrote it to you.' },
      "No. I'm sorry, Razz, but no. I went to Korrex. They walked me down to berth nine and showed me where it happened.",
      'I stood up at his funeral and said things about him in front of strangers.',
      'He is on the Korrex log as dead. I have read that page forty times.',
      { say: "And ever since the first day we spoke, you've told me that Corwin Vann was never killed by a docking clamp.", who: 'razz' },
      "I said somebody murdered him! I've spent weeks saying it, to you, to Locke, to anyone who would stand still.",
      'I was so sure that clamp never killed him.',
      'And I was right. I was right the whole time, and it never once crossed my mind what else that could mean.',
      "...Hold it closer. That's his hand. I copied out his logs for six years,",
      "and nobody else alive makes a seven like that. That's his ink. That's his stupid fin.",
      { if: 'hive_mara:ok', say: 'I sat and listened to his voice on that recorder,' },
      { if: 'hive_mara:ok', say: 'and I thought it was the last new thing I would ever hear him say.' },
      { if: 'hive_mara:ok', say: 'I very nearly cried in front of Dr Locke, Razz. On an open channel.' },
      'He let me do all of it. He let me stand at that berth, and read that log,',
      "and tell a courier I'd never met that he had been murdered.",
      "I'm going to kill him. I mean that. I'm going to hug him first, and then I'm going to do it properly.",
      "And then there's Deacon, whose freighter was on the next berth that night.",
      "If Corwin walked off that dock, I don't know what that makes Deacon any more.",
      "I'm not doing that sum until I've seen Corwin breathing.",
      { if: 'blame_deacon', say: "We named him for it, you and I. I'm not taking that back yet." },
      { if: 'blame_deacon', say: "I'm only putting it down for a while." },
      { if: 'defend_deacon', say: "You told me it wasn't him, and I asked you for one good reason." },
      { if: 'defend_deacon', say: "This isn't one yet. It might be the start of one." },
      "Event Horizon Watch. That's the Ixara post on the lip of the Maw.",
      'The cell out there went silent years ago, and nobody calls on it.',
      "It's quiet, it's a long way from anywhere, and nobody would think to look. That's him all over.",
      "Locke rang me this morning, as it happens. She has a bearing at last on that signal she can't place,",
      "and it runs out into the Maw. I told her that was no use to anybody. Don't tell her I said so.",
      "No, I'm not coming with you. He sent that chart to courier four-four-nine.",
      'He had six years to send one to me, and he knows perfectly well where to find me.',
      'So you go, and you find him.',
    ],
    choices: [
      { text: 'FOLLOW THE CHART', reply: [
        'Go. And when you find him, leave the first shout for me.',
        "I've earned it, and I've already started on what I'm going to say.",
        "And fly straight, Razz. If this is true, I've only just got him back.",
        "I'd like not to lose anybody else on the way.",
      ] },
    ],
    next: 'event_horizon',
  },
  {
    id: 'ghost_tell_jax', chapter: 6, chapterTitle: CH6, title: 'GHOST TELL', contact: 'jax', stage: 11,
    objective: 'Show Jax the chart.', trigger: 'talk',
    lines: [
      { say: "Strand, it's Razz. I need somebody to tell me whether I've lost my mind,", who: 'razz' },
      { say: "and Mara isn't taking my calls.", who: 'razz' },
      "{fullname} Vann, calling me of your own free will! I'll mark the day.",
      "And Mara Jane isn't speaking to you? I can't think why.",
      "Go on, then. I've a drink in my hand and nowhere to be.",
      { if: 'sold_out', say: "I did hear about the five thousand. Halvarn's money, for a dead man's box!" },
      { if: 'sold_out', say: "I ought to be shocked, and I find I'm very nearly proud." },
      { if: 'sold_out', say: 'Do me one kindness, and spend it somewhere I can watch.' },
      { say: "My uncle's alive. Somebody posted me a star chart weeks after he died,", who: 'razz' },
      { say: "and it's signed with a drawing that only he and I know.", who: 'razz' },
      "Well, of course he's alive. Dead men don't post star charts, courier.",
      "They've no reason to, and the rates are terrible.",
      'I never met Corwin Vann, but half the Den has a story about him,',
      "and not one of them is about a man who'd let a docking clamp have the last word. He'd have sued it.",
      "You see how easy that was? I'll believe anything about anybody,",
      "so long as it's inconvenient for Brightline. It saves a great deal of time.",
      { if: 'side:strand', say: "Besides, I've flown with you. You don't see things that aren't there." },
      { if: 'side:strand', say: "You saw three escorts at the Slagworks, and a few minutes later there weren't any." },
      { if: 'end_pawn:ok', say: 'One thing you ought to know, since you left the Exchange in such a hurry.' },
      { if: 'end_pawn:ok', say: "My friend in Brightline's flight office says that cache is a ship's drive record." },
      { if: 'end_pawn:ok', say: "There's an old hull called the Spindle in the ring at Graxis, and it flies without gates." },
      { if: 'end_pawn:ok', say: "That's what you sold him, {fullname}. I thought somebody should tell you." },
      'Now, your chart. Event Horizon Watch. I flew patrols in the Maw when I was with the Guard, and I know the place.',
      "It's an Ixara post. One little cell that fell out with its hive, and hasn't said a word to anybody in years.",
      'You could hide a brass band out there. Nobody goes near it,',
      'because nobody enjoys being stared at in silence.',
      "Tell Mara Jane, when she's speaking to you again.",
      "And tell me before you do, because I'd pay good money to be in the room.",
    ],
    choices: [
      { text: 'FOLLOW THE CHART', reply: [
        "Go on, then. If it's a trap, remember that I'm unreliable, and I'll very likely be late.",
        "If it isn't, I'm right behind you. I want to meet the man who got one past Halvarn.",
        { if: 'lean:jax', say: 'And come back in one piece, {fullname}.' },
        { if: 'lean:jax', say: "I've put far too much work into flirting with you to start again on a wreck." },
      ] },
    ],
    next: 'event_horizon',
  },
  {
    id: 'ghost_tell_locke', chapter: 6, chapterTitle: CH6, title: 'GHOST TELL', contact: 'locke', stage: 11,
    objective: 'Show Dr. Locke the chart.', trigger: 'talk',
    lines: [
      { say: "Dr Locke, it's Razz. I know I'm not who you'd choose to hear from.", who: 'razz' },
      { say: "I've something to show you, and there's nobody else who'll pick up.", who: 'razz' },
      'Razz. Well. I said I would keep answering, and I meant it.',
      'What is it? ...Is that a chart? Hold it up. No, closer than that.',
      "Hand-inked, on survey stock. And there's a drawing in the corner, a little ship with one fin bent.",
      { if: 'cache_found:ok', say: "But that's the mark on his beacon at Graxis! I read it out to you myself," },
      { if: 'cache_found:ok', say: "and then I filed it as a maker's mark and thought no more about it." },
      { say: "It's how he signed things to me, and to nobody else.", who: 'razz' },
      { say: 'And the parcel it came in was posted weeks after Korrex.', who: 'razz' },
      "Weeks after. But then he... oh. Oh! He's alive. He's alive, isn't he?",
      'Of course he is. Nobody keeps eleven years of readings, and hides a cache in a gas giant,',
      'and then simply dies of a docking clamp. I should have seen it.',
      "I've been wrong about nearly everything else, and I never once thought to be wrong about that.",
      "And nobody has told Mara. Oh, dear. It's the best news I've had all year,",
      "and I can't think of anyone who is going to take it well.",
      { if: 'end_pawn:ok', say: "Razz, you ought to know what it was you sold. The cache is a drive record. A ship's." },
      { if: 'end_pawn:ok', say: "She's called the Spindle, she lies in the ring at Graxis, and she is the one gate-free ship that ever worked." },
      { if: 'end_pawn:ok', say: "I'm not telling you that to hurt you. Well. Not only for that." },
      'Now look where the red line ends. Event Horizon Watch.',
      "It's an Ixara listening post, right on the lip of the Maw, and nobody ever goes there.",
      "Razz, that signal I couldn't place. I got a bearing on it last night,",
      'and the bearing runs straight out into the Maw.',
      "So it's that station. Something out there started talking, after years of saying nothing at all,",
      'and I think your uncle is sitting right beside it.',
      'And if I can take a bearing on it, so can the Combine. They have better arrays than mine, and more of them.',
      'So go soon, and go quietly. Please.',
    ],
    choices: [
      { text: 'FOLLOW THE CHART', reply: [
        "Go. I'll keep my array on the Maw, and I'll shout if anything follows you in.",
        'When you find him, tell him I have about a hundred questions.',
        "Then ask him to answer just one of them, and I'll choose which.",
      ] },
    ],
    next: 'event_horizon',
  },
  {
    id: 'event_horizon', chapter: 6, chapterTitle: CH6, title: 'EVENT HORIZON', contact: 'razz', stage: 11, sector: 4,
    objective: 'Follow the chart to Event Horizon Watch.', trigger: 'station', target: 'EVENT HORIZON WATCH',
    lines: [
      "Right. The chart. I've got it spread out across the console, and I've been over that red line twice.",
      'The gate out to the Maw has been locked to me all year.',
      "With CORWIN'S CHART on my board, it opens.",
      'I know the Maw by reputation. One black hole, one Vex garrison, and no law of any kind.',
      "I've turned down runs out there at three times the rate.",
      "Event Horizon Watch sits on the very lip of it. It's an Ixara post.",
      'The bar talk says the cell there went silent years ago,',
      'and that on the right band you can still hear it humming to itself, all alone.',
      "There's a hailing code written on the back of the chart, in the same hand as the rest. So I've sent it.",
      "I don't expect anything to...",
      "...Huh. Something's answered. No voice. Only words, coming up on my board.",
      { say: 'Unit may approach. We have been expecting the fin.', who: 'fragment' },
      'Expecting the fin. Not me, and not courier four-four-nine. The fin.',
      { if: 'crew', say: "{crew}: it's a black hole," },
      { if: 'crew', say: "and a hive that doesn't talk. I'd understand anybody who stayed home." },
      { if: 'crew', say: '...No? Good.' },
      "All right, Corwin. I'm coming. Try to still be there.",
    ],
    next: 'corwin',
  },
  {
    id: 'corwin', chapter: 6, chapterTitle: CH6, title: 'CORWIN VANN', contact: 'corwin', stage: 11,
    objective: 'Hear Corwin out.', trigger: 'talk',
    lines: [
      { say: "The fin's kin is on our scope. Unit may dock.", who: 'fragment' },
      { say: 'We went quiet because we heard the gates. All of them, at once, at every hour.', who: 'fragment' },
      { say: 'They hum. The hum hurt the whole. The whole chose to stop listening, and we did not.', who: 'fragment' },
      { say: 'When the Spindle stirred at Graxis, we cried out. It was the first sound we had made in years.', who: 'fragment' },
      { say: 'It was heard. It was not heard only by you.', who: 'fragment' },
      { say: 'Since Korrex we have hidden one man. He hears the hum as we do.', who: 'fragment' },
      { say: 'He also sings, and he is not on the note. We allow it.', who: 'fragment' },
      { say: 'He has asked this unit nine times whether you are near. You are near.', who: 'fragment' },
      "Kid. ...Look at you. You came. I've been up and down this dock for an hour, working out what to say,",
      "and I can't remember one word of it.",
      "I'll start with the parcel, then. You opened it. I did wonder whether you would.",
      'It had your number on it, so by your own rules you were allowed,',
      "and I'd bet you still checked the slip twice.",
      { say: 'Three times. You were dead, Corwin. A lawyer rang me at six in the morning to tell me so.', who: 'razz' },
      "I know. I picked the lawyer. I'm sorry, kid.",
      "I'm going to be saying that a good deal today, so I'd better tell you what it's for.",
      'You know by now what the gates do to the sun. I spent eleven years proving it,',
      'and then I found the way out, at Graxis, and I meant to hand it to everybody at once.',
      'Halvarn offered me a fortune to hand it to him instead, and he was very polite about it. I said no.',
      'A few days later I lifted an order off a Brightline relay, with his seal on it. "Vann. No witnesses."',
      "A man like that doesn't stop, kid. He'd have gone on sending people until one of them got lucky,",
      'and Mara was in the next seat the whole time.',
      'The only Corwin Vann he was ever going to leave alone was a dead one. So I arranged one.',
      'A docking accident, at Korrex. I know. Nobody who had ever flown with me believed it for a minute.',
      'Thirty years of checking every clamp with my own two hands, and the Navy has me down as the man one fell on.',
      'I think I mind that more than I mind being dead.',
      { if: 'doubt', say: "You didn't believe it either, did you? I can see it on your face." },
      { if: 'doubt', say: 'I could dock blind drunk in a solar storm, and you knew it, even after all those years.' },
      { if: 'doubt', say: "You've no idea what that's worth to me. Thank you." },
      "Then there was the shard. A dead man can't carry it, and anybody close to me would have been searched.",
      'So I asked myself who I knew that could be handed a sealed case, and told to leave it shut, and would.',
      'I only ever knew one.',
      "When you were seven you wouldn't open your own birthday present until the day itself,",
      'because the label said so. I called you the customs officer for it.',
      'It turned out to be the most useful thing I ever knew about anybody.',
      "And nobody would think to look at you. We hadn't spoken in years.",
      "What I didn't allow for was Telk. It never crossed my mind that anybody would pay good money for that man.",
      'So they had your address before the case had reached your hatch,',
      "and you've been shot at ever since on my account. That's the part I can't make a joke of.",
      { if: '!sold_out', say: 'Halvarn offered you what he offered me, and you told him no.' },
      { if: '!sold_out', say: 'The cell heard it happen. I asked it to tell me twice.' },
      { if: 'sold_out', say: 'I heard what Halvarn paid you for it. The cell hears everything,' },
      { if: 'sold_out', say: "and it doesn't soften any of it." },
      { if: 'sold_out', say: "I'm not going to shout. I put a box at your door and a price on your head," },
      { if: 'sold_out', say: "and I never asked you first. We'll have it out later, you and I." },
      'I meant to stay dead until the whole thing was finished. I lasted about three weeks.',
      "Deke got word to me that they'd put a tail on you, and I sat down that same night and drew you a map.",
      "And then you didn't come, week after week. I'd forgotten the one trouble with posting things to a courier,",
      "which is that they're never at home.",
      'One good thing has come of all this. For eleven years I told people that the gates hum,',
      "and they told me I'd been flying on my own too long. These people heard it long before I did.",
      'I have never been so pleased to be believed.',
      'Now, Mara. Six years in the seat next to mine, and I let her stand up at my funeral.',
      "I had a reason, and it isn't good enough.",
      "Halvarn's people were always going to come round and take a look at her, and Mara can't act.",
      "She can't even pretend to like my coffee. Her grief had to be real, so I let it be real.",
      "I'll say all of that to her face, and then I'll stand still while she answers.",
      { if: 'side:locker', say: "Mara and I cleared out your locker at Korrex. She's wearing the jacket.", who: 'razz' },
      { if: 'side:locker', say: 'There were two cups in there, Corwin.', who: 'razz' },
      { if: 'side:locker', say: "...The second one was yours. I'd a notion that you'd come out to Korrex one day," },
      { if: 'side:locker', say: "and we'd sit down and have a drink like two grown people." },
      { if: 'side:locker', say: 'I kept that cup eleven years, and I never once sent the invitation.' },
      { if: 'side:locker', say: 'Tell her to keep the jacket. It was never lucky. It was only stubborn.' },
      { if: 'lean:mara', say: "Ah. It's like that, is it? You went pink when I said her name." },
      { if: 'lean:mara', say: "Well. You've better taste than I'd have guessed." },
      { if: 'lean:mara', say: "She's going to hit me before she says a word to me, kid." },
      { if: 'lean:mara', say: "Stand well back, and don't try to stop her." },
      { if: 'lean:jax', say: "And the cell tells me there's a Sunbreaker corsair forever on your channel." },
      { if: 'lean:jax', say: 'Unreliable, by his own advertising, and very charming with it.' },
      { if: 'lean:jax', say: "I'm told the charm is meant as a warning." },
      { if: 'lean:jax', say: "I was a charming young man once myself, so I'd take it as one." },
      { if: 'cold', say: "Years without a word. That's my doing and nobody else's." },
      { if: 'cold', say: 'I had your licence number by heart, you know. Four-four-nine.' },
      { if: 'cold', say: 'I had Telk check it every year, to see that you were still flying,' },
      { if: 'cold', say: "and I called that keeping in touch. I'm sorry, kid." },
      { if: 'warm', say: "If you took it hard, I'm sorry for that most of all." },
      { if: 'warm', say: 'It was a cheap trick to play on the one relative I had who would mind.' },
      { if: 'warm', say: "I'd do it again, I think. I'd only feel worse about it." },
      "There's one more thing you're owed, and it isn't mine to tell.",
      "It's about Deke, and what his freighter was doing on berth ten that night.",
      "I know what you've heard about him, and I know how it looks. I helped to make it look that way.",
      "So hear him out before you hit him. He's the reason I'm standing here.",
      'And we had better be quick about it. When the cell cried out, every listening post in five sectors caught it,',
      "and I doubt you're the only one who has worked out where it came from.",
    ],
    choices: [
      { text: 'CALL DEACON', reply: [
        { if: 'crew', say: "And you've brought {crew}." },
        { if: 'crew', say: 'Good. Nobody ought to hear this next part on their own.' },
        "Deke? It's time. The kid's here, on my dock, and looking at me just the way you said.",
        'Tell the rest of it, and tell it plain. In the right order, for once in your life.',
        "It ought to come from you, and not from me. I'll be right here.",
      ] },
    ],
    next: 'confession',
  },
  {
    id: 'confession', chapter: 6, chapterTitle: CH6, title: 'CONFESSION', contact: 'deacon', stage: 11,
    objective: 'Hear Deacon out.', trigger: 'talk',
    lines: [
      "Kid. It's Deacon. Corwin says I'm to tell it plain and in order.",
      "I'm badly out of practice at both, so bear with me.",
      "The Brightline Combine hired me to kill your uncle. It was Halvarn's order and Halvarn's money,",
      'and the money was paid in full, into my account, before I had so much as said yes.',
      "That's how sure of me they were. I've thought about that a good deal since.",
      'I took it. Every credit. Then I flew straight to Corwin, put the whole fee down on his galley table,',
      'and asked him what he would like to spend it on.',
      { say: "I'd seen the order by then, and I knew whose account that was. Three days I'd wondered about him.", who: 'corwin' },
      { say: 'Then he walked in and emptied his pockets on my table. I was never so glad to see anybody.', who: 'corwin' },
      'It was the best money I ever took. It bought him a new life,',
      "and it bought me a bad night's sleep that hasn't ended yet.",
      'This is how we did it. He brought his ship in to berth nine at Korrex.',
      'My freighter was on berth ten, and it had been sitting there since the afternoon.',
      "He went over nine's clamp by hand, the way he always does.",
      'Only this once he was making sure that it would fall.',
      'Then he went out by the service door at the back, and I dropped it through an empty cockpit.',
      'I stood at the lock and kept the night shift back,',
      'and I told them there was nothing in there that anybody could help. That much was true.',
      'Then I walked all six of them down to the bar and bought their memories. I needed that dock empty for ten minutes,',
      'while a dead man in my coat walked round to my hatch.',
      { if: 'side:korrex', say: 'Ida Pell saw him go. She told you so: a long coat with the hood up, and in no hurry.' },
      { if: 'side:korrex', say: 'She took him for one of my crew.' },
      { if: 'side:korrex', say: 'She had the rest right as well. I paid that shift to forget.' },
      { if: 'side:korrex', say: 'It was a man walking away that they were forgetting, and not a man dying.' },
      { if: 'side:korrex', say: 'Brightline went after her all the same, for what she might have seen.' },
      { if: 'side:korrex', say: "That's my doing. I'm glad it was you who went to her." },
      { if: 'ep_korrex_deacon:ok', say: 'When you rang me about her, I said that everything I did on that dock I would do again tomorrow.' },
      { if: 'ep_korrex_deacon:ok', say: 'Well. Now you know what it was.' },
      'I was off berth ten before any of it was in the log, with Corwin in my hold, complaining about the bunk.',
      'So much for "nowhere near Korrex". I told you that one before you had even asked me.',
      'And "Corwin is... was." I said that to you the first time we talked,',
      'and I heard it go wrong as it left my mouth.',
      "It's hard to keep a man in the past tense when you had supper with him that week.",
      "Mara Jane noticed that I never asked her how he died. I couldn't think how to ask it.",
      'He was sitting six feet from me at the time, eating my rations.',
      "Every credit of it came out of Halvarn's fee: the shift, the passage out here, all of it.",
      'He paid for the whole disappearance himself, and then sent me a note to say he was satisfied.',
      'Corwin pulled me out of a wreck once, on the Korrex run, and he never sent me a bill for it.',
      "I've waited half my life for a way to pay that back.",
      'It turned out the way was to kill him. He is never going to let me forget it.',
      { if: 'blame_deacon', say: "I hear you named me for it. That's fair, kid." },
      { if: 'blame_deacon', say: 'I built that case against myself, one brick at a time. It had to hold for Halvarn, so it had to hold for you.' },
      { if: 'defend_deacon', say: 'I hear you stood up for me, when I had given you no reason on earth to do it.' },
      { if: 'defend_deacon', say: "That's harder to bear than being accused would have been. I'd got myself ready for accused." },
      { if: 'tail:fail', say: 'And when that tail got away from you, I ran,' },
      { if: 'tail:fail', say: "and I left you to it with an old recording and a broker's name." },
      { if: 'tail:fail', say: "If they had taken me, they'd have had the road to this dock out of me inside a week." },
      { if: 'tail:fail', say: "I'd do it again. I'd hate it again, too." },
      'I let you grieve for a man who was alive. I let Mara do it. I looked the pair of you in the eye, and I let you.',
      "I'm sorry. That's the whole of it. I'm sorry, kid.",
    ],
    choices: [
      { text: 'I HEARD YOU', reply: [
        "Good. That's more than I had any right to. ...Hold on. Corwin, are you seeing this?",
        "Somebody had better get to a ship. There's a Brightline hull coming up on my scope, and it's a big one,",
        "and I don't like the way it's looking at that station.",
      ] },
      { text: 'WHY NOT TELL ME SOONER?', reply: [
        "Because you'd have told Mara. You're the sort who would have had to.",
        "Mara can't hide a thing, and Halvarn's people were watching her every day.",
        "It only worked while everybody who loved him believed it. I'm sorry, kid. I'm done lying to you. Mostly.",
        "...And that's a Brightline hull coming up on my scope. A big one. Somebody had better get to a ship.",
      ] },
    ],
    next: 'last_stand',
  },
  {
    id: 'last_stand', chapter: 6, chapterTitle: CH6, title: 'LAST STAND', contact: 'halvarn', stage: 11, sector: 4,
    objective: "Defend Corwin off TITAN'S MAW.", trigger: 'boss', spawn: 'boss',
    target: "TITAN'S MAW", failOnDeath: true,
    lines: [
      'Event Horizon Watch, this is Halvarn, speaking for the Brightline Combine. Good evening to you.',
      'I understand there is a dead man on your dock, and I should very much like a word with him.',
      'Mr Vann. You have been dead for some weeks, officially. I paid for that in full,',
      'and I sent a note to say that I was satisfied. I find I was sold a docking accident with nobody in it.',
      'I have come to arrange the matter properly.',
      { say: "Halvarn. You're looking well. I'd say the same of myself, only I'm told a clamp fell on me.", who: 'corwin' },
      'My people logged a signal that nobody could place, and I do dislike a thing I cannot place.',
      'It led here. A hive that has kept silent for years ought not to cry out quite so loudly.',
      { if: 'ashgrave:ok', say: 'You will have noticed that this is not the Ashgrave.' },
      { if: 'ashgrave:ok', say: 'I left her in a launch, Razz, while she was still burning,' },
      { if: 'ashgrave:ok', say: 'and the Combine has found me a larger ship to make up for the inconvenience.' },
      { if: 'ashgrave:captured', say: 'You will have noticed that this is not the Ashgrave.' },
      { if: 'ashgrave:captured', say: 'Commander Reyes held me for a time, until the Combine bought me out, as it buys most things.' },
      { if: 'ashgrave:captured', say: 'It has given me a larger ship than the one you took.' },
      { if: '!ashgrave:ok&!ashgrave:captured', say: 'I have brought the Ashgrave.' },
      { if: '!ashgrave:ok&!ashgrave:captured', say: 'She has never yet lost to a courier, and I would rather she did not begin tonight.' },
      { if: 'end_pawn:ok', say: 'I told you that I would much rather not take an interest in you a second time, Razz.' },
      { if: 'end_pawn:ok', say: 'You have obliged me to, and I do resent it.' },
      { if: 'sold_out', say: 'I would offer you money for him, as I did for the shard.' },
      { if: 'sold_out', say: 'But you have seen for yourself what my transfers are worth, and I would sooner not insult the two of us twice.' },
      { if: 'crew', say: 'And you have brought {crew}.' },
      { if: 'crew', say: 'You may leave, all of you, and you have my word that nobody will follow.' },
      { if: 'crew', say: 'I have no quarrel with people who walk away.' },
      'Here is what I propose. Mr Vann comes aboard my ship, and brings whatever he has drawn since Korrex.',
      "The Spindle's design goes into a vault. When the gates begin to fail, the Combine sells the way out, in good order,",
      'and nobody is trampled on a quay.',
      { say: 'Go on, then. Give me the rest of it. I walked out halfway through your reasons the last time,', who: 'corwin' },
      { say: "and I've wondered ever since how they ended.", who: 'corwin' },
      'They end where they began, Mr Vann. Give the design to everyone,',
      'and every yard builds a drive it does not understand, and every captain with a family',
      'runs the gates night and day to be gone before his neighbour.',
      'The sun fails all the sooner for it. More people die of the panic than the dark would ever have taken.',
      { say: "I know. I've had weeks on this dock to think about very little else, and you're right about the panic.", who: 'corwin' },
      { say: "I never said you weren't. It's what makes you so hard to argue with.", who: 'corwin' },
      { say: "But put a price on the seats, and Orrin's Rest can't meet it. You grew up there, so you know what they earn.", who: 'corwin' },
      { say: "You'd get your sister aboard, I don't doubt. And she'd spend the whole voyage looking back at a quay full of people", who: 'corwin' },
      { say: 'she has lit that lamp for all her life.', who: 'corwin' },
      '...She would be alive to look back. I have never claimed that my way was kind, Mr Vann. I have said that it works.',
      'And we will leave my sister where she is, if you please.',
      'So. Send Mr Vann out to me, Razz, and you fly home tonight with every ship you brought.',
      'I should count that a civil end to it.',
      { say: "Kid, hear me before you answer him. He'd let you go. It's a real offer, and that is a very big ship.", who: 'corwin' },
      { say: "I've been dead once already, and it wasn't so bad. Nobody would think the less of you, and I'd be the last.", who: 'corwin' },
    ],
    choices: [{ text: 'CORWIN STAYS HERE', reply: [
      { say: "...Well. I did offer. You're as stubborn as a stuck hatch, kid, and I can't think where you get it.", who: 'corwin' },
      'Then I shall come and collect him. Courteously, for as long as you allow it.',
      'Do try to be brief, Razz. I have a great deal to sell, and rather less time to sell it in than I had hoped.',
      { if: 'mara_run:ok&!sold_out', say: "It's Mara. I said I wasn't coming,", who: 'mara' },
      { if: 'mara_run:ok&!sold_out', say: "and I held out for about an hour after you'd gone through the gate. The Lantern is coming up behind you now.", who: 'mara' },
      { if: 'mara_run:ok&!sold_out', say: "Corwin Vann, don't you say one word to me. Not until that ship is dealt with.", who: 'mara' },
      { if: 'mara_run:ok&!sold_out', say: 'I want your full attention when I start.', who: 'mara' },
      { if: 'deacon_trust&!tail:fail|deacon_paid&!tail:fail', say: "I'm off the dock already, kid,", who: 'deacon' },
      { if: 'deacon_trust&!tail:fail|deacon_paid&!tail:fail', say: 'with my guns warm. That man paid me in full to see a Vann dead,', who: 'deacon' },
      { if: 'deacon_trust&!tail:fail|deacon_paid&!tail:fail', say: "and I've owed him an answer ever since. He can have it now.", who: 'deacon' },
      { if: 'reyes_honest', say: 'Courier. Commander Reyes, with the Korrex patrol.', who: 'reyes' },
      { if: 'reyes_honest', say: 'I have not logged it as an exercise this time. A man was reported dead on my docks who is standing on yours,', who: 'reyes' },
      { if: 'reyes_honest', say: 'and I have logged exactly that.', who: 'reyes' },
      { if: 'reyes_asked', say: 'Courier. Commander Reyes. You have the same pilot on your wing as at Graxis,', who: 'reyes' },
      { if: 'reyes_asked', say: 'and still off the books. I shall want a word with your uncle afterwards, about a false entry in my docking log.', who: 'reyes' },
      { if: 'tallow_paid', say: "It's Mother Tallow, dear. I've sent you my two fighters again.", who: 'tallow' },
      { if: 'tallow_paid', say: "I hear Corwin Vann isn't dead after all, and a customer who comes back to life comes back with his tab.", who: 'tallow' },
      { if: 'tallow_paid', say: "I won't have Brightline closing that account for me.", who: 'tallow' },
      { if: 'jax:trust', say: "{fullname}! It's Jax. I told you to keep your beacon lit, and you did,", who: 'jax' },
      { if: 'jax:trust', say: "so here I am, very nearly on time. And Halvarn himself is aboard? I've hunted that man's ships for years.", who: 'jax' },
      { if: 'jax:trust', say: 'It will be a pleasure to meet the management.', who: 'jax' },
      { if: 'side:strand&jax:trust', say: 'The same arrangement as the Slagworks, courier.', who: 'jax' },
      { if: 'side:strand&jax:trust', say: "You go in first, and loud, and I'll do something clever behind you.", who: 'jax' },
      { say: "Go on, then, kid. I'll be here on the dock, where he can see me.", who: 'corwin' },
      { say: "Keep your nerve out there, and I'll keep most of mine.", who: 'corwin' },
    ] }],
    decisive: {
      rec: 'RECOMMENDED: A DESTROYER OR BETTER, MK III UPGRADES, AND ALLIES',
      ask: [
        "My ship is holding off Titan's Maw, and my gunners have been told to wait.",
        'Say your goodbyes to him, Razz, and take what time you need over them.',
        'After that it is simple. Beat this ship, and Mr Vann stays with you, with everything he knows.',
        'Send him out to me instead, and the Spindle goes into a vault, and you go home.',
        'Tell me when you are ready, or tell me that you have thought better of it.',
      ],
      again: [
        "Up again? You do take after him. My ship has drawn back to Titan's Maw,",
        'and nothing out here is in any hurry, least of all me.',
        'Mend your hull, Razz, and tell me when you would like to try again.',
      ],
      waiting: "BRIGHTLINE HOLDS OFF TITAN'S MAW",
      readyReply: [
        'Then we begin. I shall be as brief as you let me.',
      ],
      waitReply: [
        "Make your arrangements. For once I can afford to be patient, and Titan's Maw is a patient place to wait.",
      ],
      concede: 'LET THEM TAKE HIM',
      concedeReply: [
        "Thank you, Razz. I know what that cost you, and I shan't pretend otherwise.",
        'Mr Vann, if you would. My launch is at the lock.',
        { say: "All right, kid. All right. It was the sensible thing, and I'm the one who told you so.", who: 'corwin' },
        { say: "It isn't your fault. Remember that I said that.", who: 'corwin' },
        'Do forget these coordinates, Razz. I shall see to it that everybody else does.',
      ],
      concedeLog: 'LET BRIGHTLINE TAKE CORWIN.',
    },
    next: 'the_choice', captured: 'the_choice', fail: 'end_quiet',
  },
  {
    id: 'the_choice', chapter: 6, chapterTitle: CH6, title: 'THE CHOICE', contact: 'corwin', stage: 11,
    objective: 'Decide what happens to the gate plans.', trigger: 'talk',
    lines: [
      "It's over, kid. The cell says there's nothing left on its scope but us and the black hole,",
      "and I've never been so glad of dull company.",
      { if: 'last_stand:captured', say: 'And you took him alive.' },
      { if: 'last_stand:captured', say: "Halvarn, in a courier's hold, sitting on a crate with his hands folded." },
      { if: 'last_stand:captured', say: "I didn't think there was a pilot living who could have done that." },
      { if: 'last_stand:ok', say: "Halvarn went down with his ship. I've wanted that since the day I read his order," },
      { if: 'last_stand:ok', say: "and now that I have it, I find I've no idea what to do with it." },
      "The cell has opened this channel to everybody who had a hand in getting us here. They've each earned a say.",
      "One of them has earned the first word, and I've been dreading it for weeks.",
      { if: '!sold_out', say: "Corwin Vann. No. Don't you say my name in that voice,", who: 'mara' },
      { if: '!sold_out', say: "as if you'd been gone a week to fetch parts.", who: 'mara' },
      { if: '!sold_out', say: 'I stood up at your funeral.', who: 'mara' },
      { if: '!sold_out', say: 'I told a room full of strangers that you were the most careful pilot I ever sat beside,', who: 'mara' },
      { if: '!sold_out', say: "and I meant every word of it, and you weren't even there to be embarrassed.", who: 'mara' },
      { if: '!sold_out', say: "I know. I'm sorry, Mara. I had a reason, and the kid has heard it, and you'll hear it too." },
      { if: '!sold_out', say: "It isn't good enough. I knew that when I did it, and I'm not asking to be let off." },
      { if: '!sold_out', say: "Good, because you aren't. And Razz tells me your reason is that I can't act.", who: 'mara' },
      { if: '!sold_out', say: 'Six years in the next seat, Corwin, and you never once asked me to try.', who: 'mara' },
      { if: '!sold_out', say: "...You look terrible. You're thin, and you want a haircut, and you're alive.", who: 'mara' },
      { if: '!sold_out', say: "You stubborn, impossible man, you're alive.", who: 'mara' },
      { if: '!sold_out', say: "That was the hug. It's the best I can manage over a channel.", who: 'mara' },
      { if: '!sold_out', say: "The rest of what I've got planned for you can wait until there's a dock under us both.", who: 'mara' },
      { if: 'side:locker&!sold_out', say: "And I'm keeping your jacket.", who: 'mara' },
      { if: 'side:locker&!sold_out', say: "I've worn it since Korrex, through everything the Combine sent, and I'm still here.", who: 'mara' },
      { if: 'side:locker&!sold_out', say: "Then it's luckier on you than it ever was on me." },
      { if: 'side:locker&!sold_out', say: 'It was only stubborn when I had it. Keep it.' },
      { if: 'sold_out', say: "Mara isn't on this channel, kid. I called her myself, while the cell was finding everybody else," },
      { if: 'sold_out', say: 'because she ought to have it from me. She heard me out, and then she told me what she thought of me, at some length.' },
      { if: 'sold_out', say: 'When I got as far as your name, she rang off.' },
      { if: '!sold_out', say: "Deacon, I know you're on here, keeping quiet. I was sure it was you.", who: 'mara' },
      { if: '!sold_out', say: 'I had the berth, and the money, and the question you never asked me, and I added them up.', who: 'mara' },
      { if: 'blame_deacon&!sold_out', say: 'Razz and I named you for it, out loud.', who: 'mara' },
      { if: 'blame_deacon&!sold_out', say: "I'd do the same again, on what we knew. I'm sorry for it all the same.", who: 'mara' },
      { if: 'defend_deacon&!sold_out', say: "Razz told me it wasn't you, and couldn't give me one good reason.", who: 'mara' },
      { if: 'defend_deacon&!sold_out', say: "I'd like it on the record that the courier was right.", who: 'mara' },
      { if: '!sold_out', say: 'You took their money and you kept him alive,', who: 'mara' },
      { if: '!sold_out', say: 'and then you let me hate you so that the story would hold.', who: 'mara' },
      { if: '!sold_out', say: "I don't know what to do with that yet. Thank you will have to do for now.", who: 'mara' },
      { if: '!sold_out', say: "It'll do, Mara Jane. It's a good deal more than I'd budgeted for.", who: 'deacon' },
      { if: NO_SHARD, say: 'Now, kid. The case.' },
      { if: NO_SHARD, say: "You've had it with you since the morning Telk rang, and I haven't so much as asked after it." },
      { if: NO_SHARD, say: "It's right here. One sealed case, sender Corwin Vann, never opened.", who: 'razz' },
      { if: NO_SHARD, say: "I've been shot at over it in most of the Reach.", who: 'razz' },
      { if: NO_SHARD, say: "You'll have to sign for it, though.", who: 'razz' },
      { if: NO_SHARD, say: "I don't hand anything over without a signature. That's the job.", who: 'razz' },
      { if: NO_SHARD, say: '...Give me the slip, then. And your pencil. There. Will that do you?' },
      { if: NO_SHARD, say: "A little ship with one fin bent. That'll do. Delivered.", who: 'razz' },
      { if: 'hunted:fail', say: 'I know the case never got this far.' },
      { if: 'hunted:fail', say: "You gave it up with three ships on you, and I'd have told you to." },
      { if: 'hunted:fail', say: "A courier who dies holding the parcel hasn't delivered it either." },
      { if: 'sold_out', say: 'And you and I were going to have it out, about the five thousand.' },
      { if: 'sold_out', say: "Here it is, then, and it won't take long." },
      { if: 'sold_out', say: 'I left a box at your door with a price already on your head, and I never asked you first.' },
      { if: 'sold_out', say: "You named a price of your own. I don't like it, kid." },
      { if: 'sold_out', say: "But I started that sum, so I'm in no position to check your arithmetic." },
      "Here's what matters now. I flew the Spindle once,",
      "and I've had weeks on this dock with nothing to do but draw her.",
      "Every frame of her is on that table, from memory. Cache or no cache, there's enough there to build from.",
      'So there are three things we can do with those drawings, and every one of them costs somebody.',
      "I'll give them to you straight.",
      'The first is to release them. They go out on every channel at once, to every world that has a yard.',
      "Most people get clear before the sun goes, and so do the ones you'd rather didn't.",
      "And Halvarn wasn't lying about the panic. Somebody will build her wrong,",
      "and there'll be another Hollow Queen before there's a second Spindle.",
      { say: "If it's to be released, I'd ask that it be the whole record, with every failure left in it.", who: 'locke' },
      { say: "I want the Hollow Queen on the first page, where nobody can say they weren't told.", who: 'locke' },
      'The second is to shut the gates. That was my plan for ten of the eleven years, before I ever saw Graxis.',
      "The cell can sing a gate to sleep. I'd go round with it, one gate at a time, over the next twenty years.",
      'The sun lives, and nobody has to leave.',
      'Five sectors lose their trade, and a good many small worlds lose their neighbours with it.',
      { if: 'sold_out', say: 'The third is to sell them.' },
      { if: 'sold_out', say: 'Brightline is still buying, and you already know the way to their desk.' },
      { if: '!sold_out', say: 'The third is to sell them.' },
      { if: '!sold_out', say: 'The Guard would pay a fortune, quietly, and keep the seats for the inner worlds.' },
      'Whoever buys, it comes to one hand on the list of who boards.',
      "That's Halvarn's orderly evacuation, with a different signature at the bottom.",
      { if: 'met_jax&!sold_out', say: "A word about the Guard, since they've come up.", who: 'jax' },
      { if: 'met_jax&!sold_out', say: 'I carried a sealed order for them once, between two admirals,', who: 'jax' },
      { if: 'met_jax&!sold_out', say: 'and I did the thing you never do, courier. I opened it. It was their plan for the outer worlds.', who: 'jax' },
      { if: 'met_jax&!sold_out', say: 'It fitted on one page, and I stopped saluting the same week.', who: 'jax' },
      { if: 'met_jax&sold_out', say: 'Brightline, twice over? I hunt those people for a living, {fullname},', who: 'jax' },
      { if: 'met_jax&sold_out', say: "and I can't decide whether to be appalled or to ask you for lessons.", who: 'jax' },
      { if: 'last_stand:captured', say: 'If a prisoner may speak. I ask nothing for myself, and I expect nothing.', who: 'halvarn' },
      { if: 'last_stand:captured', say: 'But whichever of these you choose, Razz, somebody will keep a list, of who is told first or who is reached last.', who: 'halvarn' },
      { if: 'last_stand:captured', say: "Put Orrin's Rest near the top of it. That is the whole of my request.", who: 'halvarn' },
      'Everybody on this channel bled for it, and every one of them has a view. Mine is that we release it.',
      "I'll say that the once and then hold my tongue, which will be a novelty for all of us.",
      { if: '!crew', say: "But you're the one I sent it to, kid, and in all that time you never once looked inside." },
      { if: '!crew', say: "I can't think of anybody I'd sooner have decide what becomes of it. It's your name on the licence. Your call." },
      { if: 'crew', say: "But you're the one I sent it to, kid, and you brought {crew}." },
      { if: 'crew', say: "So it goes to a vote. Most hands wins it, and if it comes out level, the licence decides. That's you." },
    ],
    choices: [
      { text: 'RELEASE IT', reply: [
        "Then it goes out. Locke, you heard. Use every channel you have, and the ones you aren't supposed to have.",
        '...Eleven years I meant to do that, and in the end it took somebody else to say the word. Thank you, kid.',
      ], go: 'end_open' },
      { text: 'SHUT THE GATES', reply: [
        "My old plan, then. I never thought I'd hear anybody choose it.",
        "I'll see to the first gate myself, with the cell to sing for me.",
        { say: 'We know the note. We will begin with the gate that is used least.', who: 'fragment' },
      ], go: 'end_dark' },
      { text: 'SELL IT', reply: [
        { if: 'sold_out', say: "Brightline, then. They'll be pleased to see you again." },
        { if: 'sold_out', say: "I said I'd hold my tongue, and I will. I'll write out the invoice." },
        { if: '!sold_out', say: 'The Guard, then. Brightline would only have buried it deeper, I suppose.' },
        { if: '!sold_out', say: "I said I'd hold my tongue, and I will. I'll write out the invoice." },
      ], go: 'end_sold' },
    ],
    next: 'end_open',
  },
  {
    id: 'end_open', chapter: 6, chapterTitle: CH6, title: 'OPEN', contact: 'corwin', stage: 11,
    objective: 'Hear Corwin out.', trigger: 'talk', ending: 'THE OPEN SKY',
    epilogue: [
      "Corwin's drawings went out on every channel at once.",
      'Within a season a hundred yards were cutting hulls that needed no gate.',
      'Not all of them flew. The Hollow Queen was on the first page of the record, and most yards read that far.',
      { if: NO_SHARD_CORE, say: "Razz's shard turned the cache's lock, and Dr Locke put the Iskel's own record out beside the drawings." },
      { if: CORE_LOST, say: 'Brightline kept the cache core and Razz kept the shard, and neither opened without the other.' },
      { if: CORE_LOST, say: "Corwin's drawings were enough." },
      { if: SHARD_BACK, say: 'Halvarn held the shard for a while. It came back to Dr Locke, and she opened the cache for everyone.' },
      { if: SHARD_KEPT, say: 'Brightline kept the shard and the cache. It made no difference.' },
      { if: SHARD_KEPT, say: 'Corwin had flown the Spindle, and he drew her from memory.' },
      { if: 'last_stand:captured', say: "Halvarn is in Razz's keeping, and everything he knows is part of the public record now." },
      { if: 'last_stand:ok', say: "Halvarn's ship went down off Titan's Maw. Brightline's next fixer will find fewer secrets left to sell." },
      { if: 'ashgrave:captured', say: "The Ashgrave flies under Razz's colours, and Brightline has not dared to ask for her back." },
      "The first copy went to Orrin's Rest. Somebody there lit a lamp on the quay for the first ship out.",
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: 'Mother Tallow sold copies of the drawings "at cost", and did very well out of it.' },
      { if: 'choice:split', say: 'The crew did not vote as one. They flew on together all the same, and that was the part Corwin remembered.' },
      'The first hull off the slip at Shipyard Delta has one fin bent. Nobody at the yard will say who asked for it.',
    ],
    proof: [
      "Halvarn's kill order went out with the drawings, read aloud by the man it was written to kill.",
    ],
    lines: [
      "It's out, kid. Locke started sending before I had finished my sentence, and she hasn't stopped since.",
      "It's in every yard in the Reach by now, and on every kitchen table with a welder on it.",
      'The Spindle belongs to anybody who can read a drawing.',
      { say: 'He opened a public entry on my array, Razz, the week he went to Korrex, and it has sat there empty ever since.', who: 'locke' },
      { say: "I've just filled it. Every page, with the Hollow Queen on the first one.", who: 'locke' },
      { say: "It's wonderful. It's terrible. No, do you know, for once I think it's mostly wonderful.", who: 'locke' },
      { if: NO_SHARD_CORE, say: 'The shard you delivered turned the lock on the cache,' },
      { if: NO_SHARD_CORE, say: "and Locke has put the Iskel's own record out beside my drawings. She hasn't held back a page." },
      { if: CORE_LOST, say: 'Brightline still has the core it cut out of the cache,' },
      { if: CORE_LOST, say: 'and we have the key, and neither is any use without the other.' },
      { if: CORE_LOST, say: "It doesn't matter now. My drawings are enough to build from." },
      { if: SHARD_BACK, say: 'Halvarn had your shard for a while.' },
      { if: SHARD_BACK, say: 'Locke got it back, and it turned the lock on the cache for her.' },
      { if: SHARD_BACK, say: "The Iskel's own record went out beside my drawings." },
      { if: SHARD_KEPT, say: 'Brightline still has your shard, and the cache along with it. Let them keep both.' },
      { if: SHARD_KEPT, say: "A vault isn't worth much when what's inside it is pinned up in every yard there is." },
      "I had Locke send the very first copy to Orrin's Rest,",
      "marked for the woman who keeps the lamp on the quay. She won't know why she was first.",
      { if: 'last_stand:captured', say: 'Halvarn knows. I told him through the door of your hold.' },
      { if: 'last_stand:captured', say: 'He was a long time answering, and then he thanked me, and it sounded as if it cost him something.' },
      { if: 'last_stand:captured', say: "He's still in there, mind, and still very polite. I'd keep the key on you." },
      { if: 'last_stand:ok', say: 'Halvarn would have known.' },
      { if: 'last_stand:ok', say: "His ship is a field of sparks off Titan's Maw, and I take no pleasure in that. ...A little. I'm not proud of it." },
      { if: 'last_stand:ok', say: 'He wanted her to have a seat, and now she can have one without owing anybody for it.' },
      { if: '!sold_out', say: "Mara's on my other line." },
      { if: '!sold_out', say: "She says she'll have forgiven me by spring, and she said it with a spanner in her hand. I could hear it." },
      { if: 'sold_out', say: "Mara still isn't on the line. Give her time, kid. I'm having to." },
      { if: 'reyes:ok', say: 'Courier. I have filed a complaint against my own service,', who: 'reyes' },
      { if: 'reyes:ok', say: 'with the order to kill your uncle attached, and your uncle alive to swear to it.', who: 'reyes' },
      { if: 'reyes:ok', say: 'The file it concerns is in a great many hands tonight. I do not think this complaint will vanish.', who: 'reyes' },
      { if: 'side:korrex', say: "One for you, kid. I've sent the harbourmaster at Korrex a full account", who: 'deacon' },
      { if: 'side:korrex', say: 'of what I bought on that dock, and why, with my name signed to it. Ida Pell gets her shift back.', who: 'deacon' },
      { if: 'side:korrex', say: 'And somebody has finally recounted her fuel. She had it right.', who: 'deacon' },
      'Telk has written to me. Four pages of apology,',
      'and on the fifth he asks whether the estate still exists, seeing that the deceased appears not to be.',
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "It's Mother Tallow, dear.", who: 'tallow' },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "I'm selling copies of the drawings at the den. At cost! ...Well. At cost, and a little for the binding.", who: 'tallow' },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "They're free, Tallow. They're free everywhere." },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: 'I have never been so proud of anything, or so thoroughly robbed.' },
      { if: 'tallow:refused', say: "It's Mother Tallow, dear. I'm selling copies of the drawings at the den,", who: 'tallow' },
      { if: 'tallow:refused', say: "to everybody but you. For you it's double. I did say that I remember things.", who: 'tallow' },
      { if: 'choice:split', say: "Your crew didn't all vote the same way. I noticed." },
      { if: 'choice:split', say: "Good. I'd worry about anybody who found that one easy." },
      "The Ossar foreman at Shipyard Delta wants to lay down the first hull, and he's asked me what to call her.",
      'I told him the name was his business, so long as he bends one fin.',
    ],
    choices: [{ text: 'LET THEM BUILD', reply: [
      'Go on, then, kid. Go and deliver something. Anything at all.',
      "It's what you're good at, and there's about to be a great deal that wants carrying.",
      "There'll be a parcel waiting at the Kestrel Haven desk when you get in. Eleven birthday cards.",
      "I've owed you every one of them. They're numbered, one to a year, and you needn't open them all at once.",
      "I've put my name on them this time. It's underneath the ship.",
      { if: 'side:locker', say: 'And Mara is bringing those two cups out from Korrex.' },
      { if: 'side:locker', say: 'One of them has been yours for eleven years. Come and use it.' },
      { if: 'lean:mara&!sold_out', say: 'Razz. Before you go.', who: 'mara' },
      { if: 'lean:mara&!sold_out', say: "There's a thing I keep starting to say to you, and something always turns up first. It's usually the Combine.", who: 'mara' },
      { if: 'lean:mara&!sold_out', say: "It'll keep. Another time, {fullname}.", who: 'mara' },
      { if: 'lean:jax', say: "{fullname}! Don't go without hearing this.", who: 'jax' },
      { if: 'lean:jax', say: "You still owe me that drink, and I've decided I'm in no hurry to collect. A man likes to have something owing.", who: 'jax' },
      { if: 'lean:jax', say: 'Another time, courier.', who: 'jax' },
      { if: 'lean:none|lean:mara&sold_out', say: 'Fly safe, kid.' },
      { if: 'lean:none|lean:mara&sold_out', say: "And come out and see an old man now and then. Bring pie. I've had nothing but hive rations for weeks." },
    ] }],
  },
  {
    id: 'end_dark', chapter: 6, chapterTitle: CH6, title: 'DARK', contact: 'corwin', stage: 11,
    objective: 'Hear Corwin out.', trigger: 'talk', ending: 'THE SLOW DARK',
    epilogue: [
      'Over the next twenty years Corwin and the Ixara cell closed the gates, one at a time, and the Helios sun held.',
      'The outer worlds learned to live closer together. Couriers have never had so much work.',
      'When the last gate went quiet, the hive at the Maw began to listen again.',
      { if: NO_SHARD, say: 'The case stayed sealed and the cache stayed shut. Nobody flies the Spindle, and that was the point.' },
      { if: SHARD_BACK, say: 'The shard came back to Dr Locke, and she kept the cache shut. The Spindle sleeps in her ring.' },
      { if: SHARD_KEPT, say: 'Brightline kept the shard and the cache record in a vault, to sell a way out of a dark that never came.' },
      { if: 'last_stand:captured', say: "Halvarn is in Razz's keeping." },
      { if: 'last_stand:captured', say: "On Orrin's Rest his sister still lights her lamp, under a sun that is not going anywhere." },
      { if: 'last_stand:ok', say: "Halvarn's flagship is wreckage off Titan's Maw, and the Combine has nothing left to sell." },
      { if: 'choice:split', say: 'The crew did not vote as one. They stayed on the same wing through the long quiet that followed.' },
    ],
    proof: [
      "Corwin read Halvarn's kill order into the record himself. \"Vann. No witnesses.\" He was the witness.",
    ],
    lines: [
      "The first one's asleep, kid. It's a spur gate out beyond the garrison,",
      "and it hasn't seen a ship since before you were born.",
      "The cell sang to it, and the hum went down and down, and then it wasn't there at all.",
      "I've had that note in my teeth for eleven years. I didn't know how tired I was of it until it stopped.",
      { say: 'One is quiet. We count those that remain. When the last is quiet, the whole may listen again.', who: 'fragment' },
      "We'll go one at a time, over the next twenty years. The gates nobody uses go first and the trade lanes go last,",
      'so that people have time to move in closer together.',
      'Five sectors lose their trade in the end. Their grandchildren will curse my name,',
      "and they'll have a sun to stand under while they do it.",
      { if: NO_SHARD, say: "The case stays sealed, kid. I signed for it, and I'm not opening it either." },
      { if: NO_SHARD, say: 'The cache stays shut, and nobody flies the Spindle. That was the point.' },
      { if: SHARD_BACK, say: 'Locke has your shard back,' },
      { if: SHARD_BACK, say: "and she has agreed to keep the cache shut, though it's costing her. The Spindle can sleep on in her ring." },
      { if: SHARD_KEPT, say: 'Brightline keeps your shard, and what it took from the cache. Let it.' },
      { if: SHARD_KEPT, say: 'Once the sun is safe, nobody needs to buy a way out, and that vault is only a very expensive cupboard.' },
      { say: "I'm going to be the archivist who knew where the Spindle was and left her alone.", who: 'locke' },
      { say: "I think that's right, Razz. I do. Ask me again in twenty years.", who: 'locke' },
      'My drawings are going to Glasswake, under seal.',
      'If the sun ever does fail, Ninefold can sing them to whoever is left to listen. It will only sing them the once.',
      { if: 'last_stand:captured', say: "Halvarn's still in your hold." },
      { if: 'last_stand:captured', say: 'He asked whether he might watch the first gate go quiet, and I said yes.' },
      { if: 'last_stand:captured', say: "Afterwards he asked me whether this meant Orrin's Rest would keep its sun." },
      { if: 'last_stand:captured', say: "I told him it did. He didn't say anything else." },
      { if: 'last_stand:ok', say: "Orrin's Rest keeps its sun. Somebody ought to tell the woman with the lamp" },
      { if: 'last_stand:ok', say: 'that her brother wanted that for her, whatever else he wanted.' },
      { if: 'jax:trust', say: "I'll say it, since nobody else will. The Guard meant to leave the outer worlds behind.", who: 'jax' },
      { if: 'jax:trust', say: 'You mean to leave them where they are and take up the roads.', who: 'jax' },
      { if: 'jax:trust', say: "Seen from Orrin's Rest, I'm not sure anybody could tell the difference.", who: 'jax' },
      { if: 'jax:trust', say: "He's right, kid, and he was polite about it, which is worse." },
      { if: 'deacon_trust|deacon_paid', say: 'Twenty years, and then no gates.', who: 'deacon' },
      { if: 'deacon_trust|deacon_paid', say: "What's a smuggler meant to do, Corwin, with no gates to run a cargo through?", who: 'deacon' },
      { if: 'deacon_trust|deacon_paid', say: 'Learn to row, Deke.' },
      { if: 'side:korrex', say: "One for you, kid. I've sent the harbourmaster at Korrex a full account", who: 'deacon' },
      { if: 'side:korrex', say: 'of what I bought on that dock, and why, with my name signed to it. Ida Pell gets her shift back.', who: 'deacon' },
      { if: 'side:korrex', say: 'And somebody has finally recounted her fuel. She had it right.', who: 'deacon' },
      { if: 'choice:split', say: "Your crew didn't all vote the same way." },
      { if: 'choice:split', say: 'Good. Nobody ought to shut a door like this one without somebody arguing.' },
    ],
    choices: [{ text: 'CLOSE THEM', reply: [
      "Go home, kid. There'll be more work for couriers, and not less.",
      'Everything that used to jump will have to be carried by lane, slowly and honestly, and you were always good at both.',
      "There's a parcel on its way to the Kestrel Haven desk. Eleven birthday cards. I've owed you every one of them.",
      "I sent it by lane, so it'll be late. Everything of mine is.",
      "I've put my name on them this time. It's underneath the ship.",
      { if: 'side:locker', say: 'And Mara is bringing those two cups out from Korrex.' },
      { if: 'side:locker', say: 'One of them has been yours for eleven years. Come and use it.' },
      { if: 'lean:mara&!sold_out', say: 'Razz. Before you go.', who: 'mara' },
      { if: 'lean:mara&!sold_out', say: "There's a thing I keep starting to say to you, and something always turns up first.", who: 'mara' },
      { if: 'lean:mara&!sold_out', say: 'Everything is going to take longer now, by the sound of it. So this can too. Another time, {fullname}.', who: 'mara' },
      { if: 'lean:jax', say: "{fullname}! Gates or no gates, I'll find you.", who: 'jax' },
      { if: 'lean:jax', say: "It will take me longer, that's all, and I'm told I'm worth the wait. Another time, courier.", who: 'jax' },
      { if: 'lean:none|lean:mara&sold_out', say: 'Fly safe, kid.' },
      { if: 'lean:none|lean:mara&sold_out', say: "Come and see an old man sometimes. It'll be a longer trip every year, so start early." },
    ] }],
  },
  {
    id: 'end_sold', chapter: 6, chapterTitle: CH6, title: 'SOLD', contact: 'corwin', stage: 11,
    objective: 'Hear Corwin out.', trigger: 'talk', ending: 'THE PRICE OF A WAY OUT',
    epilogue: [
      { if: 'sold_out', say: 'Brightline bought the Spindle and put a price on every seat off the dying worlds.' },
      { if: 'sold_out', say: "It was Razz's second sale to them." },
      { if: '!sold_out', say: 'The Guard bought the Spindle in a plain envelope.' },
      { if: '!sold_out', say: 'The seats went to the inner worlds, and nobody told the outer ones.' },
      { if: NO_SHARD_CORE, say: 'The sealed case went with the drawings, and the Guard paid extra for the key.' },
      { if: CORE_LOST, say: "Brightline kept the cache core. The Guard bought Razz's shard and Corwin's drawings, and locked both away." },
      { if: SHARD_BACK, say: 'Dr Locke had the shard back. The buyer took it from her, and the cache with it.' },
      { if: all(SHARD_KEPT, 'sold_out'), say: 'Brightline already held the shard and the cache. Now it had the drawings as well, all in the one vault.' },
      { if: all(SHARD_KEPT, '!sold_out'), say: 'Brightline still held the shard and the cache, and the Guard held the drawings.' },
      { if: all(SHARD_KEPT, '!sold_out'), say: 'Two vaults kept one secret.' },
      { if: 'last_stand:captured', say: "Halvarn was part of the price. He went out of Razz's hold and into a quiet room." },
      { if: 'last_stand:ok', say: "Halvarn's name was not on the papers, and nobody at the signing said it aloud." },
      "On Orrin's Rest the lamp is still lit every evening. No ship has been promised.",
      { if: 'choice:split', say: 'The crew did not vote as one. Some of them still will not look at the money.' },
    ],
    proof: [
      "Halvarn's kill order went into the same vault as the drawings. The buyer insisted on it.",
    ],
    lines: [
      "It's done. I said my piece once, and I won't say it again.",
      "The money is in your account, kid, and it's more than the two of us could spend in our lives.",
      "I wouldn't look at the figure tonight.",
      { if: 'sold_out', say: 'Brightline bought it.' },
      { if: 'sold_out', say: 'That makes you the first courier I ever heard of who sold the same people the same thing twice.' },
      { if: 'sold_out', say: 'This time the transfer cleared. I checked.' },
      { if: '!sold_out', say: 'The Guard bought it, through three liaison officers who would all like to forget your name.' },
      { if: '!sold_out', say: "They had the plain envelope ready before I'd finished asking." },
      { if: NO_SHARD_CORE, say: 'The case went with the drawings.' },
      { if: NO_SHARD_CORE, say: 'The Guard wanted the key to the cache as well, and paid extra for it.' },
      { if: NO_SHARD_CORE, say: "It's still sealed. Nobody on our side ever did open it." },
      { if: CORE_LOST, say: 'Brightline still has the core it cut out of the cache.' },
      { if: CORE_LOST, say: 'The Guard has bought your shard and my drawings, and locked the pair of them away.' },
      { if: SHARD_BACK, say: 'Locke had your shard back, so the buyer took that too, and the cache with it.' },
      { if: SHARD_BACK, say: "She handed it over herself, and she didn't say a word while she did it." },
      { if: all(SHARD_KEPT, 'sold_out'), say: 'Brightline already had your shard and the cache.' },
      { if: all(SHARD_KEPT, 'sold_out'), say: 'Now it has my drawings as well, and the whole way out is in the one vault.' },
      { if: all(SHARD_KEPT, '!sold_out'), say: 'Brightline still has your shard and the cache,' },
      { if: all(SHARD_KEPT, '!sold_out'), say: "and now the Guard has my drawings. That's two vaults, kid, with one secret between them." },
      { if: 'last_stand:captured', say: 'Halvarn was part of the price.' },
      { if: 'last_stand:captured', say: 'They took him out of your hold and into a quiet room, and he bowed to me on the way past.' },
      { if: 'last_stand:captured', say: "He asked them one thing as he went, which was whether Orrin's Rest was on their list. Nobody answered him." },
      { if: 'last_stand:ok', say: "Halvarn's dead, and nobody at the signing said his name." },
      { if: 'last_stand:ok', say: "They've done very nearly what he wanted, and I think they would rather not owe it to him." },
      'Telk and Marrow drew up the papers. Of course they did.',
      'That man has now sold everything of mine that there is to sell.',
      { say: "I'm still here, Razz. I haven't anything kind to say,", who: 'locke' },
      { say: "so I'm saying nothing at all, and you'll know how unlike me that is.", who: 'locke' },
      { if: '!sold_out', say: "Mara rang off before I had finished telling her. I don't blame her." },
      { if: '!sold_out', say: "I'd had her back for about an hour, and I should have liked to say sorry properly." },
      { if: 'sold_out', say: "Deke won't take a cut. He says he took Brightline's money once, for a good reason," },
      { if: 'sold_out', say: "and he'd never sleep again if he took it a second time for a bad one." },
      { if: 'side:korrex', say: "One thing I can still put right, kid. I've sent the harbourmaster at Korrex a full account", who: 'deacon' },
      { if: 'side:korrex', say: 'of what I bought on that dock, and why, with my name signed to it. Ida Pell gets her shift back.', who: 'deacon' },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "It's Mother Tallow, dear.", who: 'tallow' },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "I'll be taking five percent, for the introductions.", who: 'tallow' },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: 'What introductions? Nobody asked you for an introduction.' },
      { if: 'tallow_paid|tallow:settled&ashgrave:ok', say: "No, dear. That's why it's only five.", who: 'tallow' },
      { if: 'choice:split', say: "Your crew didn't all vote for this. I noticed." },
      { if: 'choice:split', say: "I'd remember which of them it was, kid. You'll want them near you." },
    ],
    choices: [{ text: 'THE DEAL IS DONE', reply: [
      'Go on, kid. Spend it somewhere honest, if you can find such a place,',
      'and write and tell me where it is.',
      "I'll send you a card on your birthday. I've missed eleven of them,",
      "and I don't mean to miss another, whatever I think of today.",
      { if: 'lean:mara&!sold_out', say: "It's Mara. I rang off on Corwin, and I very nearly didn't ring you at all.", who: 'mara' },
      { if: 'lean:mara&!sold_out', say: "There was a thing I was going to say to you, Razz, and I can't say it today.", who: 'mara' },
      { if: 'lean:mara&!sold_out', say: 'Another time, {fullname}. Perhaps.', who: 'mara' },
      { if: 'lean:jax', say: "{fullname}! You're rich, and I'm not, and you still owe me a drink.", who: 'jax' },
      { if: 'lean:jax', say: "I'd call that the most promising position I've been in all year. Another time, courier.", who: 'jax' },
      { if: 'lean:none|lean:mara&sold_out', say: 'Fly safe, kid.' },
      { if: 'lean:none|lean:mara&sold_out', say: "I'll try not to be a stranger. I've had the practice at it, and I didn't care for it." },
    ] }],
  },
  {
    id: 'end_quiet', chapter: 6, chapterTitle: CH6, title: 'QUIET', contact: 'razz', stage: 11,
    objective: 'Mark what happened.', trigger: 'talk', ending: 'QUIET AS A VAULT',
    epilogue: [
      'Brightline took Corwin without a shot fired and buried the Spindle.',
      'The gates hum on, the sun dims, and seats are for sale.',
      { if: OPENED, say: 'Halvarn had opened the cache already. Now he had the one man who could read it.' },
      { if: SHARD_HELD, say: 'Halvarn had held the shard all along. All he lacked was the man.' },
      { if: SHARD_BACK, say: 'Dr Locke had the shard back. It made no difference. They did not need it. They had Corwin.' },
      { if: NO_SHARD, say: 'Razz still held the sealed case. It made no difference. They did not need it. They had Corwin.' },
      "The seats will be sold in good order. Orrin's Rest will be the last world offered one.",
      'At Event Horizon Watch, the cell has gone silent again.',
    ],
    proof: [
      "Halvarn's kill order was never read out. The one man who could swear to it is in a Brightline room.",
    ],
    lines: [
      'They took him without a shot fired. A launch came across from that ship, as neat as a harbour tug,',
      'and he walked out to it with his hands in his pockets.',
      'Halvarn thanked me, and he meant it. I think that was the worst part of the whole business.',
      "Corwin stopped at the lock and told me it wasn't my fault. He said it twice, in case I'd missed it.",
      "It was a lie, and a kind one, and it's the last thing he has said to me.",
      "The cell went quiet as the launch pulled away, and it hasn't made a sound since.",
      "I think that's the nearest it comes to having an opinion.",
      { if: OPENED, say: 'Halvarn had the cache open already.' },
      { if: OPENED, say: 'All he was short of was somebody who could read it, and now he has the one man who ever flew her.' },
      { if: NO_SHARD, say: "I've still got the case. They never even asked for it, and why would they?" },
      { if: NO_SHARD, say: "They have the man who flew her. It's on the seat beside me, still sealed," },
      { if: NO_SHARD, say: "and there's nobody left to deliver it to." },
      { if: SHARD_HELD, say: 'Halvarn had held the shard all along. The only thing he was short of was the man.' },
      { if: SHARD_BACK, say: "Locke has the shard back, safe at Helix. It doesn't matter." },
      { if: SHARD_BACK, say: "They never needed it. They've got Corwin." },
      { if: 'deacon_trust|deacon_paid', say: 'Deacon sat off the dock with his engines cold for a full hour.' },
      { if: 'deacon_trust|deacon_paid', say: "When he did speak, all he said was that he'd spent Halvarn's whole fee on hiding one man," },
      { if: 'deacon_trust|deacon_paid', say: "and Halvarn had got his money's worth out of it after all." },
      { if: '!sold_out', say: "Mara said she wasn't angry with me." },
      { if: '!sold_out', say: 'She said it three times, and a little more carefully each time.' },
      { if: 'sold_out', say: "Mara didn't call. I didn't expect her to." },
      { if: 'jax:trust', say: "Strand said he'd have fought for him, if I had let it come to that." },
      { if: 'jax:trust', say: 'I told him I knew. For an unreliable man, he is very hard to shake off.' },
      { if: 'crew', say: "{crew} haven't said a word the whole way home." },
      { if: 'crew', say: "It's the kind sort of silence. I know the other sort." },
      "I've put the birthday card up over the console, the one with the bent fin on it.",
      "It's the only thing of his that nobody thought to take.",
    ],
    choices: [{ text: 'GO HOME', reply: [
      "Home, then. There'll be parcels waiting at the Kestrel Haven desk.",
      'None of them will be for me, and every one of them still needs delivering.',
      { if: 'lean:mara&!sold_out', say: 'There was a message from Mara on my board when I came through the gate.' },
      { if: 'lean:mara&!sold_out', say: "\"Another time, {fullname}.\" That was all of it. I wouldn't call it a promise." },
      { if: 'lean:mara&!sold_out', say: "It read more like a light she'd left on." },
      { if: 'lean:jax', say: 'Strand sent a bottle round to my berth, with a note tied to the neck.' },
      { if: 'lean:jax', say: "\"Another time, courier.\" I've kept the note. I've kept the bottle as well, and I haven't opened it." },
      { if: 'lean:none|lean:mara&sold_out', say: 'The lane home has never been as quiet as this,' },
      { if: 'lean:none|lean:mara&sold_out', say: "and I've flown it on my own for years." },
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
    why: "DEACON WON'T TALK UNTIL HE IS SURE NOBODY FOLLOWED YOU TO TRADINGPOST ALPHA. TAKE ORDINARY COURIER WORK WHILE HE WATCHES, AND FIT A BETTER GUN OR SHIELD BEFORE HE CALLS.",
    close: [
      "You're docked. Good, that's the easy part done. Now the bad news.",
      "Deacon knows you're there, and he has decided he isn't coming out to say hello just yet.",
      "He says he wants to be sure nobody followed you from Kestrel Haven. Maybe that's him being careful.",
      "Maybe it's him buying time while he works out what you're worth. With Deacon I honestly couldn't tell you.",
      "Either way you've got a few days to fill, and you may as well fill them usefully.",
      "Take some courier work, earn a little, and put a better gun or shield on that ship while you wait.",
      "He'll call you when he's ready. I'll be listening out. And keep that case where you can see it.",
    ],
    goals: [earn(600), jobs(1), kit(1), ratingGoal('deacon_price')],
    gate: ["It's Deacon, and not yet, kid. I'm not stalling, I'm... making arrangements. You've still got: {missing}."],
    busy: [
      "So you're Corwin's courier. I'm Deacon. I flew with your uncle a long time ago, before he turned respectable.",
      "I've watched you haul freight around this station all week. Honest work, and you paid your way,",
      "and nobody else was watching you do it. I checked. I checked twice, which isn't like me.",
      "That'll do for me. Let's talk.",
    ],
    call: [
      "You don't wait to be asked, do you? Corwin was exactly the same. He'd knock on a door while he was opening it.",
      "I'm Deacon, as you've worked out. Nobody followed you here that I can see. All right, let's talk.",
    ],
    check: [
      "It's Deacon. Corwin's old partner, the one who's kept you waiting out here with nothing but freight to haul.",
      "I've seen enough to be going on with. Do you want to talk now, or have you got deliveries to finish?",
    ],
    goReply: [
      "Good. Pull up a chair, then.",
      "And listen close, because I don't like saying things twice on a channel like this one.",
    ],
    waitReply: [
      "Suit yourself, kid. I've waited this long, and I'm not going anywhere.",
      "Call me when you're done earning a living.",
    ],
    offer: {
      who: 'DEACON', deliver: "A FRIEND OF DEACON'S NEEDS THIS MOVED, QUIET AND QUICK. PAYS OVER THE RATE.",
      bounty: "RAIDERS HAVE BEEN SNIFFING ROUND TRADINGPOST ALPHA. DEACON'S FRIENDS PAY OVER THE BOUNTY TO SEE THEM GONE.",
      bar: "LOOKING FOR WORK? THE CONTRACT BOARD HAS A RUN FROM DEACON'S PEOPLE. THEY PAY OVER THE RATE.",
    },
  },
  // Chapter 2 to 3 (the front door): Reyes's office is slow.
  reyes: {
    contact: 'reyes', checkIn: 360,
    why: "YOUR REQUEST TO SEE COMMANDER REYES IS IN THE NAVY'S QUEUE AT KORREX. WHILE IT CLEARS, LET THE HEAT FROM THE TAIL DIE DOWN, REPAIR YOUR HULL AND FLY HONEST CONTRACTS. REYES READS RECORDS.",
    close: [
      "You made Korrex. Good. I said the codes were yours once you docked, and that's a promise I keep.",
      'The JUMP CODES for the Ember Reach gate are on your board now. Look after them.',
      "Your request is on Reyes's desk, underneath a good many others,",
      'and the Navy has never hurried for a courier in its life. Give it some days.',
      'Use them, though. Let the heat from that tail die down, and get your hull patched.',
      'Fly some honest work where the Navy can watch you doing it.',
      "Reyes reads a person's record long before he looks at their face.",
    ],
    goals: [earn(1000), jobs(1), GOAL_REPAIR, keyGoal('codes')],
    gate: [
      'Commander Reyes, Outpost Korrex. Your request is open, courier, and I go by records. Outstanding: {missing}.',
    ],
    busy: [
      'This is Commander Reyes of the Helios Navy. I command Outpost Korrex,',
      'and your request to see me has reached the top of my desk.',
      'I read your record before I called. Clean contracts, debts paid, a hull kept in good repair.',
      "I don't often read that under the name Vann. Your uncle's record is a good deal longer and much less restful.",
      "I'll see you now, courier.",
    ],
    call: [
      'This is Commander Reyes of the Helios Navy, Outpost Korrex.',
      'My office tells me a courier has been asking after me by name.',
      'Most people who want my attention wait until they are sent for. Very well. You have it.',
    ],
    check: [
      'Commander Reyes, Outpost Korrex. Your request about the Vann file cleared my desk some time ago,',
      'and it is still open. Shall we talk now, or do you have business elsewhere?',
    ],
    goReply: [
      "Then let's begin. What I have to say is not for the dockside, so keep this channel closed.",
    ], waitReply: [
      "As you like. I'll keep the file open for you, courier. I can't promise to keep it open forever.",
    ],
    offer: {
      who: 'KORREX NAVY', deliver: 'THE NAVY QUARTERMASTER AT KORREX NEEDS THIS MOVED. IT LOOKS GOOD ON A RECORD, AND PAYS OVER THE RATE.',
      bounty: 'THE KORREX PATROL IS STRETCHED THIN. A BOUNTY FLOWN FOR THEM IS NOTED, AND PAID OVER THE RATE.',
      bar: 'THE NAVY IS POSTING WORK ON THE CONTRACT BOARD. IF YOU WANT A CLEAN RECORD, THAT IS WHERE YOU GET ONE.',
    },
  },
  // Chapter 2 to 3 (the back door): Tallow never sees anyone the week they were shot at.
  broker: {
    contact: 'tallow', checkIn: 360,
    why: "MOTHER TALLOW WILL NOT SEE ANYONE THE SAME WEEK THEY WERE SHOT AT. LET THE HEAT DIE DOWN, REPAIR YOUR HULL AND EARN WHAT YOU CAN. SHE HAS A COPY OF CORWIN'S MANIFEST, AND SHE IS NOT CHEAP.",
    close: [
      "You found the Den. Good. One last thing before I go dark, and after this you won't hear from me.",
      "Don't go knocking on Tallow's door today. She won't see anybody the same week they've been shot at.",
      "She says it's bad for business when customers bring their trouble in with them.",
      'So let the heat die down. Get your hull mended, take some work and put money by,',
      "because nothing that woman sells is cheap. She'll send for you when she's ready. Good luck, kid.",
    ],
    goals: [earn(1200), jobs(1), GOAL_REPAIR],
    gate: [
      "It's Mother Tallow, dear, and not yet. The gossip's free and the rest isn't. Before I see you: {missing}.",
    ],
    busy: [
      'Good evening, dear. This is Mother Tallow, at Sunbreaker Den.',
      "We haven't met, but I knew your uncle, and I've been expecting you.",
      "My little birds tell me you've had a busy week. Working, paying what you owe,",
      "and nobody shooting at you for days. That's just the kind of customer I like.",
      "Come in, come in. I'll have a chair pulled out for you.",
    ],
    call: [
      "Mother Tallow speaking, dear. Yes, I know who you are. You're Corwin Vann's courier,",
      "and you've been pacing up and down my dock. Impatient, aren't you? Good.",
      "Impatient people don't haggle, and that pays my rent. Come in.",
    ],
    check: [
      "It's Mother Tallow, dear, from Sunbreaker Den. The heat's off you. I've had people look.",
      'So shall we do business, you and I, or are you still counting your coin?',
    ],
    goReply: [
      'Lovely. Mind the step on your way in, dear, and bring your purse.',
    ], waitReply: [
      "Take all the time you like, dear. I'll be here.",
      "My prices only ever go one way, mind, and it isn't down.",
    ],
    offer: {
      who: 'TALLOW', deliver: "ONE OF MOTHER TALLOW'S BUYERS WANTS THIS DELIVERED. NO QUESTIONS, A LITTLE EXTRA.",
      bounty: "RAIDERS ARE CUTTING INTO TALLOW'S TRADE. SHE PAYS OVER THE BOUNTY TO SEE THEM GONE.",
      bar: "MOTHER TALLOW HAS WORK ON THE CONTRACT BOARD. SHE PAYS OVER THE RATE, AND REMEMBERS WHO TOOK IT.",
    },
  },
  // Chapter 3 to 4: Locke needs days to decode the manifest.
  archivist: {
    contact: 'locke', checkIn: 420,
    why: "DR LOCKE HAS YOUR FRAGMENT AND CORWIN'S ELEVEN YEARS OF READINGS. READING ONE AGAINST THE OTHER WILL TAKE HER DAYS. THE COMBINE IS WATCHING: EARN WHAT YOU CAN AND FLY A SHIP THAT CAN TAKE A HIT.",
    close: [
        { if: 'glasswake:ok', say: "You're there!" },
        { if: 'glasswake:ok', say: "I've got the archive's public channel open at my end, so I can hear everything you hear." },
        { if: 'glasswake:ok', say: "Hush, now. I think that's Ninefold starting." },
        { if: 'glasswake:ok', say: 'Claimant Vann, kin of Depositor Vann. Your clearance is logged. Your arrival is logged.', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'We are Ninefold, Deep Cantor of Glasswake. We sing a deposit once, and we do not sing it again. Attend.', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'Depositor Corwin Vann. Eleven years of entries, one in each month, each sealed on its day.', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'Every entry holds two figures. The first is the light of the Helios sun, as measured from his ship.', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'The second is the count of jump gate crossings logged in that month.', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'We have sung the two columns side by side. In each month that the crossings rise, the light falls.', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'The sun of Helios dims, and each dimming sits beside a crossing, as a note sits beside a breath.', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'The depositor offers no cause for this. We log none.', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'Did you hear that? The sun dims in step with the gate traffic, month for month, for eleven years.' },
        { if: 'glasswake:ok', say: "I don't know why yet. I've only just heard it, the same as you. Oh, wait, it hasn't finished." },
        { if: 'glasswake:ok', say: 'One entry is a voice, and it is addressed to the claimant. We give it as it was left.', who: 'ninefold' },
        { if: 'glasswake:ok', say: "Kid. It's your uncle again. If Ninefold is singing this at you, then you got as far as Glasswake,", who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: 'and I hope you were polite to it. It logs everything. It has my bar tab from year three in there somewhere.', who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: 'So here it is, the eleventh year of this. Every month I write down how bright the sun looks from my own cockpit,', who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: 'and next to it I write down how many ships went through the gates. I hate sums. You know I hate sums.', who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: 'But every time the crossings go up, the sun comes down by a hair.', who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: "Eleven years I've kept at it, kid, and it has never once gone the other way.", who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: 'I took it to people who ought to care. Nobody wants to be told the lights are going out.', who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: "They'd much sooner be told that old Vann has been flying on his own too long.", who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: "I meant to call you about it. I've always been better at jumps than I am at calls.", who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: 'Listen to the bird, and mind your manners.', who: 'corwin', rec: true },
        { if: 'glasswake:ok', say: 'The deposit also holds one device, a CLOUD-SKIMMER FIELD. It is released to the claimant,', who: 'ninefold' },
        { if: 'glasswake:ok', say: 'and it is fitted to your shields now. The deposit is sung. The claimant listened. That is logged as well.', who: 'ninefold' },
        { if: 'glasswake:ok', say: "A cloud-skimmer! That's for diving into a gas giant's atmosphere without being crushed flat." },
        { if: 'glasswake:ok', say: 'Why would a courier keep one of those in a vault? Oh, I have so much reading to do.' },
        { if: 'glasswake:ok', say: 'Razz, I have the fragment from his file, and now I have eleven years of his readings.' },
        { if: 'glasswake:ok', say: "I need to read the one against the other, and that will take me days, even if I don't sleep," },
        { if: 'glasswake:ok', say: "which I'm not planning to." },
        'While I read, do something for me, please. Whatever this turns out to be,',
        'the Combine paid to have it buried, and people have died for it already.',
        'Earn what you can, and get yourself a ship that can take a hit before I call you.',
      ],
    goals: [earn(2000), jobs(1), keyGoal('skimmer'), ratingGoal('archivist')],
    gate: [
        "It's Locke, and I'm still reading! His sums against your fragment, line by line. Before I call: {missing}.",
      ],
    busy: [
        "Razz? It's Sena Locke, at Helix. I hear you've been busy, and that you're flying something with teeth now.",
        "Good. I'm glad of it. I think you may want it.",
        "I haven't finished the readings. I've finished enough of them, though,",
        "and I can't sit here knowing this by myself any longer.",
      ],
    call: [
        'Razz! I was going to call you an hour ago, and then I found one more page, and another one after that.',
        "I'm not done with the readings, but I'm done enough. Stay on the channel, please.",
      ],
    check: [
        "Razz, it's Locke. I've read enough of this now to frighten myself properly.",
        'Will you come and hear it, or do you need a little longer out there?',
      ],
    goReply: [
        'Oh, thank goodness. Quickly, then, before I lose my nerve and start checking it all over again.',
      ], waitReply: [
        'Of course. It has waited eleven years, so it can wait a little longer.',
        "I'm not sure that I can, but that's my problem and not yours. Fly safely.",
      ],
    offer: {
      who: 'HELIX', deliver: 'THE LAB AT RESEARCH STATION HELIX NEEDS SUPPLIES. THE RESEARCH GRANT PAYS OVER THE RATE.',
      bounty: 'RAIDERS HAVE BEEN SHADOWING SURVEY SHIPS. THE LAB AT HELIX PAYS OVER THE BOUNTY TO SEE THEM GONE.',
      bar: 'THE LAB AT HELIX IS POSTING WORK ON THE CONTRACT BOARD. GRANT MONEY: IT PAYS OVER THE RATE.',
    },
  },
  // Chapter 4, before the hive: Locke pulls the Kaelos survey's sky readings before Razz rides the cloud down.
  hive_descent: {
    contact: 'locke', checkIn: 300,
    why: "DR LOCKE WANTS THE KAELOS SURVEY'S SKY READINGS BEFORE YOU RIDE THE CLOUD DOWN TO LUMEN SHARD. THE SWARM OVER THE HIVE IS THICK. REPAIR YOUR HULL AND BRING A SHIP THAT CAN TAKE IT.",
    close: [
        "A day or two, that's all I need. The Kaelos team will send me what they've read of that sky,",
        "and then I'll know what is flying in it.",
        'Use the time, Razz. Mend your hull and earn something.',
        'Everything over that Shard bites, so bring a ship that bites back.',
      ],
    goals: [earn(1500), jobs(1), GOAL_REPAIR, ratingGoal('hive_descent')],
    gate: [
        "It's Locke. The survey's still coming in, and you aren't ready either. Before you go: {missing}.",
      ],
    busy: [
        "Razz? It's Locke. I have the sky readings at last, and I hear your ship has teeth now.",
        "I'm glad of it. Having read these, I think it's going to need every one of them.",
      ],
    call: [
        "Razz! Yes, I've got them. The readings are rough, and half of them are in Kaelos notation, but they'll do.",
        "Corwin left something down there for somebody to find, and I don't want to keep him waiting any longer.",
      ],
    check: [
        "Razz, it's Locke. The survey is in, and I've been all the way through it.",
        'Are you ready to go down, or would you like a little longer? I would, in your place.',
      ],
    goReply: [
        "Good. Ride the cloud down, then, and mind the sky. I'll be right here.",
      ], waitReply: [
        "Of course. The Shard isn't going anywhere, and I'd sooner you went ready than went today.",
      ],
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
    why: 'THE FIGHT AT GRAXIS IS OVER, BUT A SIGNAL NOBODY CAN PLACE IS STILL OUT THERE. YOU HAVE NOT BEEN HOME IN WEEKS. MEND AND ARM THE SHIP, EARN SOMETHING, AND GO HOME TO KESTREL HAVEN.',
    whyAlt: [
      { if: 'end_escape:ok', why: 'HALVARN GOT AWAY, AND A SIGNAL NOBODY CAN PLACE IS STILL OUT THERE. THERE IS NOTHING MORE TO DO AT GRAXIS. MEND AND ARM THE SHIP, EARN SOMETHING, AND GO HOME TO KESTREL HAVEN.' },
      { if: 'end_pawn:ok', why: 'HALVARN HAS THE SHARD AND THE CACHE, AND YOU HAVE HIS FIVE THOUSAND. ALL THAT IS LEFT IS A SIGNAL NOBODY CAN PLACE. MEND AND ARM THE SHIP, EARN SOMETHING, AND GO HOME TO KESTREL HAVEN.' },
    ],
    close: [
      { if: 'end_legacy:ok', say: 'Now go home, Razz. I mean it. Kestrel Haven, your own berth and your own bunk.' },
      { if: 'end_legacy:ok', say: "You've been living in that cockpit since the morning the lawyer rang you." },
      { if: 'end_legacy:ok', say: "Get the hull mended first, and take a job or two, so there's money put by." },
      { if: 'end_legacy:ok', say: 'Whatever Locke is hearing on that array has kept this long. It can keep another week.' },
      { if: 'end_captain:ok', say: "That is all I have from Korrex, courier. You may have an officer's advice with it, at no charge." },
      { if: 'end_captain:ok', say: "See to your hull, take some honest work, and then go home. I'm told you have not seen Kestrel Haven in weeks." },
      { if: 'end_captain:ok', say: 'The signal will keep. Dr Locke will not let go of it,' },
      { if: 'end_captain:ok', say: 'and I expect she will call you about it long before she calls me.' },
      { if: 'end_ashes:ok', say: "So go home, Razz, and rest. Mend the ship, and earn something that didn't come from Brightline." },
      { if: 'end_ashes:ok', say: 'I think it would do you good to be paid for an ordinary delivery again.' },
      { if: 'end_ashes:ok', say: "I'll keep my array on that signal. If the sky does anything odd, I'll call you," },
      { if: 'end_ashes:ok', say: "and I'd like you to do the same for me." },
      { if: 'end_escape:ok', say: 'Mend the ship before anything else, Razz, and take a job or two.' },
      { if: 'end_escape:ok', say: "You'll want money put by, whatever comes next." },
      { if: 'end_escape:ok', say: "Then go home to Kestrel Haven. That signal will still be there when you've slept," },
      { if: 'end_escape:ok', say: 'and so will I.' },
      { if: '!end_legacy:ok&!end_captain:ok&!end_ashes:ok&!end_escape:ok', say: 'Go home, Razz.' },
      { if: '!end_legacy:ok&!end_captain:ok&!end_ashes:ok&!end_escape:ok', say: 'Mend your ship, carry your parcels, and grow old at it.' },
      { if: '!end_legacy:ok&!end_captain:ok&!end_ashes:ok&!end_escape:ok', say: 'I would much rather not have to take an interest in you a second time.' },
    ],
    goals: [GOAL_REPAIR, earn(1000), jobs(1), ratingGoal('ghost_signal')],
    gate: [
      "Not yet. I'm not limping home to Kestrel Haven in this state. Still on my list: {missing}.",
    ],
    busy: [
      "The hull's sound, and there's money in the account that I earned the ordinary way.",
      "I'd forgotten what that felt like.",
      "I haven't seen my own bunk since the morning Telk rang. Kestrel Haven, then. Home.",
    ],
    call: [
      "Right, that's everything seen to. Kestrel Haven: my own berth, my own bunk,",
      'and with any luck nobody shooting at either of them.',
    ],
    check: [
      "The hull's mended and the account's fed.",
      'Is it time to go home, or is there one more run in me first?',
    ],
    goReply: [
      "Home, then. I only hope the dock office hasn't let my berth to somebody else.",
    ],
    waitReply: [
      "One more run, then. Home has been there all this time, and it isn't going anywhere.",
    ],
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
    return this.speakerAt(this.line);
  }

  private speakerAt(line: number): string {
    const own = this.scriptWho[line];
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

  /** The next line in the current script, when it is known before the player advances. */
  get nextComm(): { who: string; text: string } | undefined {
    const next = this.line + 1;
    if (this.line >= 0 && next < this.script.length)
      return { who: this.speakerAt(next), text: this.script[next] };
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
