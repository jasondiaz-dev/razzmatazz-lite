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
      { if: '!ep_strand_fight:fail', say: "{fullname} Vann! It's Jax Strand. Don't hang up, I've a proposition for you," },
      { if: '!ep_strand_fight:fail', say: "and only half of it is indecent. The other half is business, so I'll start there." },
      { if: '!ep_strand_fight:fail', say: 'The Brightline Combine keeps ships like the one that followed you. No names, no colours, paid in cash.' },
      { if: '!ep_strand_fight:fail', say: 'Cash has to be carried, so once a week a paymaster runs their wages out through Ember Reach,' },
      { if: '!ep_strand_fight:fail', say: 'with three escorts round him, and the Sunbreaker board pays a bounty to whoever stops him.' },
      { if: '!ep_strand_fight:fail', say: "I can take the paymaster. I can't take the paymaster and three escorts," },
      { if: '!ep_strand_fight:fail', say: 'and I know that because I tried it last month. So fly my wing. You keep the escorts busy,' },
      { if: '!ep_strand_fight:fail', say: 'I crack the paymaster, and we split the bounty down the middle.' },
      { if: 'ep_strand_fight:fail', say: "{fullname}! It's Jax. You're alive, then. Good. I got away clean myself, thank you for asking." },
      { if: 'ep_strand_fight:fail', say: "That escort had the better of us, and I've decided not to hold it against you." },
      { if: 'ep_strand_fight:fail', say: "The Combine pays its people every week, so there's a new paymaster on the same lane," },
      { if: 'ep_strand_fight:fail', say: 'with three new escorts round him. Same terms as before. You take the escorts, I take the paymaster,' },
      { if: 'ep_strand_fight:fail', say: 'and the bounty splits down the middle.' },
      { if: 'crew', say: 'Bring {crew} along as well.' },
      { if: 'crew', say: "It cuts the shares thinner, but I've always flown better in front of an audience." },
    ],
    take: { text: "I'M IN.", reply: [
      "I knew you would be. You've the voice of somebody who has hauled one crate too many this month.",
      "Ember Reach, out by the Slagworks. I'll be there ahead of you, so try to keep up.",
    ] },
    later: { text: 'NOT NOW, STRAND.', reply: [
      'Your loss, courier, and mine as well, which is the part that stings.',
      "Never mind. The Combine pays its people every week, as regular as rent. I'll call again.",
    ] },
  },
  {
    id: 'locker',
    interlude: 'archivist',
    contact: 'mara',
    title: "CORWIN'S LOCKER",
    unlock: 5,
    first: 'ep_locker_dock',
    offer: [
      "Razz, it's Mara. Have you got a minute? It isn't the shard, and nobody is shooting at me.",
      "It's about Corwin's things.",
      "The harbourmaster's office at Outpost Korrex has been on to me. They're clearing out the lockers",
      "of pilots who won't be coming back for them, and his is on the list. They found my name on his old crew papers.",
      "Somebody has to go and sign for what's inside. By their rules it ought to be his kin, and that's you.",
      "They'd let me do it as his co-pilot. I told them I would, and then I sat here for an hour and didn't leave.",
      "I'd rather not open it on my own. That's all this is, so don't make it into a thing. Will you come?",
    ],
    take: { text: "I'LL MEET YOU THERE.", reply: [
      "Thank you. Korrex, then, at the pilots' lockers behind the berths.",
      "I'll be the one standing about pretending she's fine. You'll know me.",
    ] },
    later: { text: 'NOT RIGHT NOW.', reply: [
      "Fine. You've got work, I know. They say they'll hold it a few more days before they clear it.",
      "I'll ask you again. I'm not going in there without you, as it turns out.",
    ] },
  },
  {
    id: 'korrex',
    interlude: 'hive_descent',
    contact: 'pell',
    title: 'THE NIGHT AT KORREX',
    unlock: 3,
    first: 'ep_korrex_watch',
    offer: [
      { if: '!ep_korrex_watch:fail', say: "Is that courier four-four-nine? Razz Vann, Corwin Vann's kin? Please don't cut me off." },
      { if: '!ep_korrex_watch:fail', say: "My name is Ida Pell. You don't know me. I got your number off a freight docket at Tradingpost Alpha." },
      { if: '!ep_korrex_watch:fail', say: 'I worked the docks at Outpost Korrex until a few weeks back, on the night shift.' },
      { if: '!ep_korrex_watch:fail', say: 'I was on duty the night your uncle died. A week after it they let me go,' },
      { if: '!ep_korrex_watch:fail', say: "over a fuel count that I'd swear to this day was right." },
      { if: '!ep_korrex_watch:fail', say: 'I load crates at Tradingpost Alpha now. For the last four days there have been men in Brightline grey' },
      { if: '!ep_korrex_watch:fail', say: "on the dockside, asking for me by name, and two ships sitting off my bay that won't answer a hail." },
      { if: '!ep_korrex_watch:fail', say: "I can't pay you. What I've got is that night. Get those ships off my back," },
      { if: '!ep_korrex_watch:fail', say: "and I'll tell you what I saw at Korrex, and after that I'll tell you what I was paid not to see." },
      { if: 'ep_korrex_watch:fail', say: "Vann? It's Ida Pell again. I watched them chase you off from my hatch window, and I'm glad you got clear." },
      { if: 'ep_korrex_watch:fail', say: "They're still out there, the same two, and they're sitting closer in than they were." },
      { if: 'ep_korrex_watch:fail', say: "I'm not too proud to ask twice. It's the same bargain as before. Get them off my back," },
      { if: 'ep_korrex_watch:fail', say: "and you'll have what I saw at Korrex that night, and what I was paid not to see." },
    ],
    take: { text: "I'M ON MY WAY.", reply: [
      'Thank you. Tradingpost Alpha, on the freight side. Two ships with no markings, sitting off the docks.',
      "You won't need me to point them out. Nobody else out here parks that neatly.",
    ] },
    later: { text: 'NOT YET.', reply: [
      "Then I'll keep my head down and my hatch shut, and hope that's enough.",
      "Don't leave it too long, Vann. They come in a little closer every day.",
    ] },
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
      "I'm sitting in the slag haze off the Slagworks with my engines cold, and I can see them from here.",
      "There's one paymaster, fat and slow, and three escorts round him,",
      "all polished up as if nobody had ever shot at them. We're going to fix that.",
      "Here's the whole plan, and I'm proud of how little there is of it.",
      'When you get here, you go in first, and you go in loud. The escorts will come off him to deal with you,',
      "and while they're looking your way I go after the paymaster.",
      "All three of them have to go down, mind. If even one gets back to him, I'm the one who has to run,",
      "and I'd hate for you to see that. Don't make me come back and rescue you, either. I charge for rescues.",
    ],
    choices: [
      { text: 'WHO PAYS THE BOUNTY?', reply: [
        "The Sunbreaker board. That's every corsair captain at the Den, sitting round one table",
        'and agreeing on one thing, which is that we hate Brightline more than we hate each other.',
        "It's the only vote that has ever passed.",
        "They pay on proof, and the proof is the paymaster's strongbox.",
        "What's inside the strongbox is a separate matter, and I'd take it kindly if you didn't ask.",
      ] },
      { text: 'TRY TO KEEP UP, STRAND.', lean: 'jax', reply: [
        "Oh, I like that. That was my line, {fullname}. You've stolen it, and it sounds better from you.",
        "Well, now you've said it, you have to get here first. I'll be watching the lane, and I'll be timing you.",
      ] },
    ],
  },
  {
    id: 'ep_strand_split', chapter: 4, chapterTitle: CH4, title: "STRAND'S BOUNTY", contact: 'jax', stage: 6,
    trigger: 'talk', objective: 'Hear Jax out.', pay: 3000,
    lines: [
      "Ha! Did you see that? Did you see the paymaster's face?",
      "No, of course you didn't, he was hiding behind his strongbox.",
      "I saw it, though, and I'll describe it to you at length some evening. It was tremendous.",
      'And you! Three escorts, and not one of them so much as looked my way.',
      "I flew with wings in the Guard who couldn't have held three off me for that long, and they had medals for it.",
      'Your half is on its way to your account. Three thousand, straight from the board,',
      "with nothing taken off, because I've decided to waive my usual fee for being charming.",
      "That squares the bounty. It doesn't square the rest. You kept them off my tail the whole way in,",
      'and that makes it a favour, so I owe you one. I do pay my favours, courier.',
      'Ask anybody at the Den, except Tallow.',
      { if: 'crew', say: 'And {crew} fly a good deal better than they look.' },
      { if: 'crew', say: 'That was a compliment. Most of it was.' },
      "One more thing. Don't tell Mara Jane that you flew with me. She'll say I'm a bad influence on you,",
      "and the trouble with Mara Jane is that she's usually right.",
    ],
    choices: [
      { text: 'SAME TIME NEXT WEEK?', lean: 'jax', reply: [
        "Careful, {fullname}. Talk like that, and I'll start turning up where I haven't been invited.",
        '...More often than I already do, I mean. Next week, then.',
        "I'll bring the paymaster, and you can bring that drink you owe me.",
      ] },
      { text: 'WHY HUNT BRIGHTLINE?', reply: [
        "That's a story for the drink you owe me, and you still haven't bought it, so you get the short one.",
        'I flew for the Helios Guard, and one night they had me carry a sealed order from one admiral to another.',
        'I did the thing you never do, courier. I opened it.',
        'I left the Guard that same week, and I took the ship with me,',
        "since they'd gone to the trouble of teaching me to fly it. What the order said can wait for the drink.",
        "Brightline's name was in it, though, and I've been taking that out of their hides ever since.",
        'The bounty only means I can afford to.',
      ] },
      { text: "WE'RE EVEN NOW.", reply: [
        "Even? You cost me four thousand credits the week we met, and today you've earned me back three.",
        "I can count, courier. And then there's the drink, which has been gathering interest the whole time.",
        "I keep a tab on you, and I mean to keep it open for as long as I can. Don't go trying to settle it.",
      ] },
    ],
  },
  {
    id: 'ep_locker_dock', chapter: 4, chapterTitle: CH4, title: "CORWIN'S LOCKER", contact: 'mara', stage: 6, pay: 0,
    trigger: 'dock', target: 'OUTPOST KORREX', sector: 0,
    objective: 'Meet Mara at Outpost Korrex.', next: 'ep_locker_open',
    lines: [
      "I'm at Korrex already. I was closer than I let on.",
      "There's still tape across berth nine. All these weeks, and nobody has troubled to take it down.",
      "They've fitted a new clamp, though. It still has the yard paint on it. I went over and put my hand on it,",
      "the way he used to before every berth, and I couldn't tell you what I thought I'd find.",
      { if: 'crew', say: 'Bring {crew} in with you, if they want to come.' },
      { if: 'crew', say: "He'd have liked a crowd." },
      "Dock when you get in, and I'll meet you at the lockers. Don't hurry on my account. I'm good at waiting.",
      'I had six years of practice, sitting outside one bar or another with the engines warm.',
    ],
  },
  {
    id: 'ep_locker_open', chapter: 4, chapterTitle: CH4, title: "CORWIN'S LOCKER", contact: 'mara', stage: 6,
    trigger: 'talk', objective: "Open Corwin's locker with Mara.", pay: 3000,
    log: "SIGNED FOR CORWIN'S LOCKER AT KORREX, WITH MARA.",
    lines: [
      "So that's you, in person. All this time on a channel, and it takes Corwin's old locker to put us in the same room.",
      "Come on. The harbourmaster gave me the key, and I've been holding it for twenty minutes.",
      "...Well. There isn't much. His flight jacket. A tin of mints that I think is older than I am.",
      'And a bottle of the cheap stuff, half gone. He always said the good bottle was for company,',
      'and he never had any company.',
      "And this. It's a holo of his ship, from the year I came aboard. Look at the fin, there. It was bent even then.",
      "Every yard we ever put in at offered to straighten it for him, and he wouldn't hear of it.",
      "He said a straight fin was for pilots who had never hit anything, and he'd hit plenty.",
      'Buoys, dock lights, a customs launch once. Never anything that mattered, and he was proud of every dent.',
      "It's the same fin he drew on that card of yours, isn't it? I flew under it for six years,",
      "and I never asked him why he was so fond of it. You don't have to tell me.",
      { if: 'side:strand', say: 'While I think of it. Jax Strand is telling the whole Den that you flew his wing against a Brightline paymaster.' },
      { if: 'side:strand', say: "I'm not going to say a word about it. Strand tells everybody everything, and one day it'll get the pair of you shot." },
      "I've put the jacket on. Don't look at me like that, it's cold in here. He called it his lucky jacket.",
      "It has a burn on one sleeve and a patch on the other, so I don't know what he was counting as luck.",
      "One more thing, and this one is yours. He'd paid the rent on this locker ten years ahead. Of course he had.",
      "The harbourmaster says what's left of it goes back to his kin, so you'll find it in your account.",
      "Here. There are two cups at the back, and I'm not going to ask why he kept two. He'd want you to pour one.",
      "After that the bottle is mine, and whatever I do with it, you didn't see.",
    ],
    choices: [
      { text: 'TO CORWIN.', reply: [
        'To Corwin. The most stubborn, impossible man I ever shared a galley with.',
        "...Oh, that's awful. That really is the cheap stuff. He drank this on purpose.",
        "Thank you for coming, Razz. You didn't have to, and I know it wasn't on your way.",
        "I'm glad it was you standing here.",
      ] },
      { text: 'STAY. HAVE ONE WITH ME.', lean: 'mara', reply: [
        '...One. Just the one, {fullname}, and if you ever tell anybody that I sat on a locker room floor with you,',
        "I'll say you made it up. Pour it, then. There was something I was going to say to you, and I...",
        "And that's the harbourmaster at the hatch, wanting his key back and his form signed.",
        "His timing is worse than Corwin's ever was. Go on, Razz. Sign the man's form.",
      ] },
      { text: 'KEEP THE JACKET.', reply: [
        "I wasn't going to ask. It doesn't fit me, and it never fitted him either, and he wore it every day regardless.",
        "Thank you, Razz. I mean that. I'll look after it.",
      ] },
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
      "I can see the pair of them from my hatch window. They've no markings and no running lights,",
      "and they've parked just where they can watch my door and the dock gate both at once.",
      "They haven't done anything yet. They sit there, and the men in grey go round asking their questions,",
      "and every morning there's one person fewer on this dock who'll stand next to me in the meal line.",
      "I've seen your name on the dockets, so I know you can haul freight.",
      "I'm hoping you can do the other thing as well. Please be good at this.",
    ],
    choices: [
      { text: 'WHY DO THEY WANT YOU?', reply: [
        "There were six of us on that shift. Two got moved to stations so far out that I can't raise them.",
        'Two came into money and stopped answering, and one had a fall in a cargo bay that nobody saw.',
        "I'm the last one who hasn't moved, died or got rich. I expect somebody is tidying up.",
      ] },
      { text: 'STAY INSIDE.', reply: [
        "I wasn't planning a stroll, Vann. I've got the hatch dogged, and I've got a crate hook in my hand,",
        "for all the good a crate hook is against a ship. Go on. I'll be at the window.",
      ] },
    ],
  },
  {
    id: 'ep_korrex_story', chapter: 4, chapterTitle: CH4, title: 'THE NIGHT AT KORREX', contact: 'pell', stage: 7,
    trigger: 'talk', objective: 'Hear Ida Pell out.', pay: 3000,
    log: "IDA PELL SAID DEACON PAID KORREX'S NIGHT SHIFT TO FORGET.",
    lines: [
      "They're gone. Both of them. I watched it from the window, and I think I may have cheered.",
      "You don't know what that's worth to me. Four days I haven't sat down properly.",
      "Well. You've earned it. This is that night, the way I saw it.",
      "Your uncle's ship was due in at berth nine. Berth ten, right beside it, had a freighter on it",
      "that had been sitting there since the afternoon. Everybody on the Korrex docks knew that freighter. It was Deacon's.",
      'A little after two, the clamp alarm went off on nine. I was at the far end of the ring with a fuel cart,',
      "and by the time I'd run round, Deacon was standing at nine's lock with his arms out, keeping all of us back.",
      'He said the hull was open, and there was nothing in there that anybody could help.',
      'Then, before the medics had even come, he walked the whole night shift down to the bar. All six of us.',
      "He put cash on the counter, more than a month's wages apiece, and he said we'd had a terrible night",
      "and there was no call for any of us to remember it in detail. I took mine. I'm not proud of that.",
      'This is the part I was paid for. On the way to the bar I looked back, and somebody was coming out',
      "of nine's service door, the one at the back. A long coat with the hood up, and in no hurry at all.",
      "I took it for one of Deacon's crew and didn't look twice. I've wished since that I had.",
      'His freighter was off berth ten and gone before the accident had even been written in the log.',
      "I've had weeks to think about what all that adds up to, Vann, and I don't like where I get to.",
      'One last thing. Korrex pays salvage on hulls with no markings, and I still know the clerk there.',
      "I've had those two logged in your name. It isn't much against what I owe you, but it's yours.",
    ],
    choices: [
      { text: 'CALL DEACON.', go: 'ep_korrex_deacon', reply: [
        "That's your right, and I won't tell you not to. I'm not staying on this line when he picks up, though.",
        "He was always civil to me, and that's the thing about him that frightens me. Goodbye, Vann. Thank you.",
      ] },
      { text: 'KEEP IT QUIET.', reply: [
        "I think that's wise. Whoever paid for that round is still paying people,",
        'or those two ships would never have found me. Keep it close, and fly careful, Vann.',
      ] },
      { text: 'WHY TELL ME NOW?', reply: [
        'Because I kept quiet and took the money, and they came for me all the same.',
        "If they'll come for a dock hand over what she might remember, they'll come for his kin.",
        "I'd sooner you knew what you were up against than found it out the way I did.",
      ] },
    ],
  },
  {
    id: 'ep_korrex_deacon', chapter: 4, chapterTitle: CH4, title: 'THE NIGHT AT KORREX', contact: 'deacon', stage: 7, pay: 0,
    trigger: 'talk', objective: 'Hear Deacon out.',
    log: 'DEACON DODGED THE QUESTION ABOUT KORREX.',
    lines: [
      { say: 'Deacon. Ida Pell says hello. She says you bought her whole shift a very expensive round, the night Corwin died.', who: 'razz' },
      { if: 'tail:fail', say: "...Kid. I told you that you wouldn't be hearing from me, and I notice it's you who rang." },
      { if: 'tail:fail', say: "This channel is supposed to be dead. Say what you've got to say, and say it quickly." },
      { if: '!tail:fail', say: "...Kid. It's been a while. I wondered which of us would call first," },
      { if: '!tail:fail', say: "and I'd have put money on it not being about this." },
      'Ida Pell. Fuel cart, far end of the ring, and she never forgot a face in her life.',
      'I paid good money for that memory of hers, and it seems I ought to have paid more.',
      "All right. I bought a round for a shift that had had a bad night. Where I come from, that's manners.",
      "And I was gone before morning because I can't abide a funeral, and I'd have liked that one least of all.",
      "I told you I was nowhere near Korrex, and you've known for a while now what that was worth.",
      "I won't insult you by saying it again.",
      "Here's what I'll give you, and it's all you're getting. Everything I did on that dock, I'd do again tomorrow.",
      'Hear that however you like, kid. I know which way it sounds.',
      { if: 'tail:fail', say: "And don't call this channel again until the heat is off me. That's for your sake as much as mine." },
      { if: 'tail:fail', say: 'Anybody who can find me through you will be glad to do it.' },
    ],
    choices: [
      { text: "THAT'S NOT AN ANSWER.", reply: [
        "No, it isn't. It's the answer I can afford, and I've counted the cost of it more carefully than you'd think.",
        "Ask me again when this is over, kid. I'll tell you then, whatever it costs me.",
      ] },
      { text: "I'LL FIND OUT, DEACON.", reply: [
        "I know you will. You've got Corwin's blood in you, and he never once let a thing lie.",
        'Just... find out slowly, would you? The quick way has cost this family one Vann already.',
      ] },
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
