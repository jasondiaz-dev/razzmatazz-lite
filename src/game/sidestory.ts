/**
 * Optional side episodes played inside chapter-gate interludes (docs/pacing.md).
 * Kept separate from BEATS/BEAT so main-story routes, stage locks, saves and co-op stay untouched.
 */
import type { Beat, Line } from './story';

export interface EpisodeDef {
  id: string;
  interlude: string;
  contact: string;
  title: string;
  unlock: number;
  offer: Line[];
  take: { text: string; reply: Line[] };
  later: { text: string; reply: Line[] };
  first: string;
}

const CH4 = 'THE DISCOVERY';

export const EPISODES: EpisodeDef[] = [
  {
    id: 'strand',
    interlude: 'archivist',
    contact: 'jax',
    title: "STRAND'S BOUNTY",
    unlock: 1,
    first: 'ep_strand_fight',
    offer: [
      "Courier! Jax. Don't hang up. I have a proposition, and only half of it is indecent.",
      "A Brightline paymaster runs wages out to the Combine's tail ships, through Ember Reach, under escort.",
      'I can take the paymaster. Not the paymaster and the escort. Fly my wing, and the bounty splits down the middle.',
      { if: 'crew', say: 'Bring {crew} as well. The split gets thinner, but I do like an audience.' },
    ],
    take: { text: "I'M IN.", reply: ["Knew you'd say yes. Ember Reach, out by the Slagworks. Try to keep up."] },
    later: { text: 'NOT NOW, STRAND.', reply: ["Your loss, courier. The Combine pays its people every week. I'll call again."] },
  },
  {
    id: 'locker',
    interlude: 'archivist',
    contact: 'mara',
    title: "CORWIN'S LOCKER",
    unlock: 5,
    first: 'ep_locker_dock',
    offer: [
      "Razz. It's Mara. Outpost Korrex is clearing out dead pilots' lockers. Corwin's is on the list.",
      "Someone has to sign for what's in it. I could. I'd rather not do it alone. Don't make it a thing.",
    ],
    take: { text: "I'LL MEET YOU THERE.", reply: ["Thank you. Korrex, then. I'll be the one pretending she's fine."] },
    later: { text: 'NOT RIGHT NOW.', reply: ["Fine. They'll hold it a few more days. I'll ask again."] },
  },
  {
    id: 'korrex',
    interlude: 'hive_descent',
    contact: 'pell',
    title: 'THE NIGHT AT KORREX',
    unlock: 3,
    first: 'ep_korrex_watch',
    offer: [
      "Is this Vann? Corwin Vann's kin? I'm Ida Pell. I worked Korrex's night shift the night he died.",
      'They let me go a week later. Now I load crates at Tradingpost Alpha, and men in Brightline grey keep asking for me.',
      "Get them off my back, and I'll tell you what I saw. And what I was paid not to see.",
    ],
    take: { text: "I'M ON MY WAY.", reply: ["Tradingpost Alpha. Two ships with no markings, sitting off the docks. You'll know them."] },
    later: { text: 'NOT YET.', reply: ["Then I'll keep my head down. Don't take long. They're getting bolder."] },
  },
];

export const SIDE_BEATS: Beat[] = [
  {
    id: 'ep_strand_fight', chapter: 4, chapterTitle: CH4, title: "STRAND'S BOUNTY", contact: 'jax', stage: 6, pay: 0,
    trigger: 'pirates', spawn: 'pirates', amount: 3, target: 'SLAGWORKS', sector: 1, foe: 'BRIGHTLINE ESCORT',
    failOnDeath: true, failText: "THE PAYMASTER'S ESCORT DROVE YOU OFF",
    objective: "Destroy the paymaster's escort near the Slagworks.",
    next: 'ep_strand_split',
    log: "FLEW JAX STRAND'S WING AGAINST A BRIGHTLINE PAYMASTER.",
    logFail: "THE PAYMASTER'S ESCORT DROVE YOU OFF. JAX GOT AWAY CLEAN.",
    lines: [
      "There's the escort. Three of them, polished like they've never been shot at. Let's fix that.",
      "I'm on the paymaster. Keep those three off my tail. Don't make me come back and rescue you.",
    ],
    choices: [
      { text: 'WHO PAYS THE BOUNTY?', reply: ['The Sunbreaker board. We corsairs hate Brightline more than we hate each other.'] },
      { text: 'TRY TO KEEP UP, STRAND.', lean: 'jax', reply: ["Oh, I like that. Say it again when nobody's shooting at us."] },
    ],
  },
  {
    id: 'ep_strand_split', chapter: 4, chapterTitle: CH4, title: "STRAND'S BOUNTY", contact: 'jax', stage: 6,
    trigger: 'talk', objective: 'Hear Jax out.', pay: 3000,
    lines: [
      "Ha! Did you see the paymaster's face? No, he was in a strongbox. I saw it. Tremendous.",
      "Your half is on its way. Brightline's payroll, minus my fee for being charming.",
      "Don't tell Mara Jane you flew with me. She'll say I'm a bad influence. She'll be right.",
      { if: 'crew', say: "And your crew fly better than they look. That's a compliment. Mostly." },
    ],
    choices: [
      { text: 'SAME TIME NEXT WEEK?', lean: 'jax', reply: ["Careful, {fullname}. Talk like that and I'll start turning up uninvited.", '...More than I already do.'] },
      { text: 'WHY HUNT BRIGHTLINE?', reply: ["I flew for the Helios Guard once. Then I read something I wasn't meant to. Now I fly for spite."] },
      { text: "WE'RE EVEN NOW.", reply: ["Even? Courier, I keep a tab. You'll never see the bottom of it."] },
    ],
  },
  {
    id: 'ep_locker_dock', chapter: 4, chapterTitle: CH4, title: "CORWIN'S LOCKER", contact: 'mara', stage: 6, pay: 0,
    trigger: 'dock', target: 'OUTPOST KORREX', sector: 0,
    objective: 'Meet Mara at Outpost Korrex.', next: 'ep_locker_open',
    lines: [
      "I'm already at Korrex. There's still tape across his old berth. Weeks, and nobody's taken it down.",
      "Dock when you're in. I'll wait. I've had practice.",
    ],
  },
  {
    id: 'ep_locker_open', chapter: 4, chapterTitle: CH4, title: "CORWIN'S LOCKER", contact: 'mara', stage: 6,
    trigger: 'talk', objective: "Open Corwin's locker with Mara.", pay: 3000,
    log: "SIGNED FOR CORWIN'S LOCKER AT KORREX, WITH MARA.",
    lines: [
      "There's not much. His flight jacket. A tin of mints older than me. A bottle of the cheap stuff, half gone.",
      "And this. A holo of his ship, the year we met. See the fin? Bent. He'd never let anyone straighten it.",
      'He said a straight fin was for pilots who\'d never hit anything. He hit everything.',
      { if: 'side:strand', say: 'Strand tells everyone at the Den you flew his wing. Strand tells everyone everything.' },
      'The rent was paid ten years ahead. Of course it was. It comes back to you, as his kin.',
      "Here. He'd want you to pour one. Then the bottle's mine, and you never saw me cry into it.",
    ],
    choices: [
      { text: 'TO CORWIN.', reply: ['To Corwin. Stubborn, impossible man.', "Thanks for coming, Razz. You didn't have to. I'm glad it was you."] },
      { text: 'STAY. HAVE ONE WITH ME.', lean: 'mara', reply: ['One. Just one, {fullname}, and if you ever tell anyone...', "...That's the harbourmaster at the hatch. His timing is worse than Corwin's ever was."] },
      { text: 'KEEP THE JACKET.', reply: ['It never fit him either. He wore it anyway. Thank you, Razz. I mean it.'] },
    ],
  },
  {
    id: 'ep_korrex_watch', chapter: 4, chapterTitle: CH4, title: 'THE NIGHT AT KORREX', contact: 'pell', stage: 7, pay: 0,
    trigger: 'pirates', spawn: 'pirates', amount: 2, target: 'TRADINGPOST ALPHA', sector: 0, foe: 'UNMARKED WATCHER',
    failOnDeath: true, failText: 'THE WATCHERS DROVE YOU OFF',
    objective: 'Drive off the watchers at Tradingpost Alpha.',
    next: 'ep_korrex_story',
    log: 'SAW OFF THE BRIGHTLINE WATCHERS AT TRADINGPOST ALPHA.',
    logFail: 'THE WATCHERS DROVE YOU OFF. IDA PELL WENT TO GROUND.',
    lines: [
      "That's them. Two ships, no markings, parked where they can watch my hatch. Please be good at this.",
    ],
    choices: [
      { text: 'WHY DO THEY WANT YOU?', reply: ["I'm the last one from that shift who hasn't moved, died or got rich."] },
      { text: 'STAY INSIDE.', reply: ["I wasn't planning a stroll, Vann."] },
    ],
  },
  {
    id: 'ep_korrex_story', chapter: 4, chapterTitle: CH4, title: 'THE NIGHT AT KORREX', contact: 'pell', stage: 7,
    trigger: 'talk', objective: 'Hear Ida Pell out.', pay: 3000,
    log: "IDA PELL SAID DEACON PAID KORREX'S NIGHT SHIFT TO FORGET.",
    lines: [
      "They're gone. You don't know what that's worth to me. Ask me what you came to ask.",
      "That night Deacon's freighter sat in berth ten, right beside your uncle's. Then the clamp alarm went off.",
      'Before the medics came, Deacon walked the whole night shift to the bar and bought our memories. Cash.',
      "His ship was gone before the accident went on the log. I've had years to think about it. I don't like what I think.",
      "Korrex pays salvage on unmarked hulls. I logged those two in your name. It's the least I owe you.",
    ],
    choices: [
      { text: 'CALL DEACON.', reply: ["Your call. I'm not staying on this line when he picks up."], go: 'ep_korrex_deacon' },
      { text: 'KEEP IT QUIET.', reply: ['Smart. Whoever paid him is still paying people. Fly careful, Vann.'] },
      { text: 'WHY TELL ME NOW?', reply: ["Because they came for me, and they'll come for you. Better you know what you're up against."] },
    ],
  },
  {
    id: 'ep_korrex_deacon', chapter: 4, chapterTitle: CH4, title: 'THE NIGHT AT KORREX', contact: 'deacon', stage: 7, pay: 0,
    trigger: 'talk', objective: 'Hear Deacon out.',
    log: 'DEACON DODGED THE QUESTION ABOUT KORREX.',
    lines: [
      'Kid. You found Ida Pell. Huh. She always did have a memory on her, even the parts I paid for.',
      "I bought a round for a shift that had a bad night. That's a kindness where I come from.",
      'And I left early because I hate funerals. Fill in the rest however you like. You will anyway.',
      { if: 'tail:fail', say: "And don't call this channel again until the heat's off. For both our sakes." },
    ],
    choices: [
      { text: "THAT'S NOT AN ANSWER.", reply: ["No. It's the answer I can afford. Ask me again when this is over."] },
      { text: "I'LL FIND OUT, DEACON.", reply: ["I know you will. Corwin's blood. Just... find out slowly."] },
    ],
  },
];

export const EPISODE: Record<string, EpisodeDef> = Object.fromEntries(EPISODES.map((e) => [e.id, e]));
export const SIDE: Record<string, Beat> = Object.fromEntries(SIDE_BEATS.map((b) => [b.id, b]));

/** Owning episode id for every side beat. */
export const SIDE_EPISODE: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const ep of EPISODES) {
    const queue = [ep.first];
    while (queue.length) {
      const id = queue.pop()!;
      if (out[id] || !SIDE[id]) continue;
      out[id] = ep.id;
      const b = SIDE[id];
      const nexts = typeof b.next === 'string' ? [b.next] : Array.isArray(b.next) ? b.next.map((x) => x.to) : [];
      for (const t of [...nexts, ...(b.choices ?? []).map((c) => c.go).filter((g): g is string => !!g)]) queue.push(t);
    }
  }
  return out;
})();
