# Writer's guide: The Inheritance, deepened

You are writing the dialogue for one chapter of Razzmatazz, a free browser space game in the spirit of Privateer and
Wing Commander, with a little King's Quest whimsy and Daft Punk music. The full design is
`docs/superpowers/specs/2026-12-13-story-deepening-design.md`; this guide is what you need to write well. The game
already plays: every fight, route and flag exists. Your job is the words.

## What you may change

In `src/game/story.ts` (and `src/ui/opening.ts` for the opening), for the beats and interludes of your chapter only:

- Any string a character says: `lines`, a choice's `reply`, a decisive beat's `ask` / `again` / `readyReply` /
  `waitReply` / `concedeReply`, an ending's `epilogue` / `proof`, an interlude's lines.
- A choice's `text` (what Razz says), `log` and the beat's `log*` / `failText` / `objective` / `title` /
  `waiting` / `concede` / `concedeLog` / `rec` wording (keep `rec`'s meaning).
- The `chapterTitle`, nonempty ending titles, an interlude's `why` (and each `whyAlt` entry's `why`: a route's own version, shown instead when its `if` holds), and `offer.deliver` / `offer.bounty` / `offer.bar`.
  Keep `offer.who` fixed.
- Add `{ if: <condition>, say: '...' }` lines. You may add or remove a talk-only reply (no `set`, `credits`,
  `standing`, or `go`) only when another talk-only reply on that beat has the same condition. Two unconditional
  replies count as having the same condition. To add a flirt without a matching reply, put `lean: 'mara'`
  or `lean: 'jax'` on an existing reply (see Romance).

Never change: beat ids, `trigger`, `target`, `sector`, `stage`, `spawn`, `amount`, `limit`, `next` / `fail` /
`captured` / `go`, a reply's `set` / `credits` / `standing` / `if` that is already there, `ALLIES`, or any code.
Every existing reply that sets a flag or moves money must stay, with the same effect (you may reword it). A checker
compares the structure before and after your edit with all text blanked.

## Format rules

- A line is at most 116 characters, what the comms box fits (aim for 60-100). An interlude's `why` (and a `whyAlt` `why`) can run up to 200 characters.
- Reply labels, including a decisive beat's `concede`, are ALL CAPS and at most 32 characters. Keep reply
  labels unique within each beat.
- ASCII only: straight quotes, `...` for an ellipsis, no em-dashes, no curly quotes, no emoji.
- 3 to 7 lines per beat before the replies; 1 to 3 lines per reply. Short, spoken sentences.
  Every beat's `lines` and each spoken array in an interlude need at least one unconditional string, or lines whose conditions cover every case (e.g. `sold_out` and `!sold_out`).
- Use tokens only in spoken lines and reply labels. The opening has no tokens.
  `{razz}` resolves to Razz, `{fullname}` to Rasputin or Rasputina, and `{crew}` to the co-op crew's names.
  Use `{FULLNAME}` for the name in all caps. Keep `{crew}`, `{razz}`, and `{fullname}` out of reply labels.
  Include `{missing}` in every gate check-in line. It lists the unmet goals and their progress, separated by commas.
- Replace every placeholder, including `[CH...]`, `[GATE ...]`, `[INTERLUDE ...]`, and other bracketed
  placeholders that start with an uppercase word. An interlude belongs to the chapter of the beat it precedes.
- Never give Razz a pronoun (no he/she/him/her for Razz). Razz can be either. The name is the only fixed thing.

## Conditions you can use

A condition is a flag, `!flag`, terms joined by `&`, alternatives by `|`. Besides the flags the beats set (read them
in `story.ts`), these always exist:

- Opening: `cold`, `warm`, `doubt` (how Razz took the news), `suspicious`, `trusting` (about Telk).
- Ship and person: `hull:fighter`, `hull:shuttle`, `hull:transport`, `hull:warship`; `race:helios`, `race:nadir`,
  `race:vex`, `race:ossar`, `race:thyren`, `race:kaelos`, `race:morvak`, `race:dreyne`, `race:ixara`; `look:f`.
- Co-op: `crew` (the party has guests).
- Romance: `lean:mara`, `lean:jax`, `lean:none` (who Razz has flirted with more so far).
- Outcomes: every finished beat sets `<beat id>:ok`, `:fail` or `:captured` (e.g. `tail:fail`, `ashgrave:captured`).

Use them for flavour: a contact reacts to Razz's race or ship once or twice a chapter, not every line.

## The five keys (chapter gates)

While a story campaign runs, five keys gate the world. In co-op story, the whole crew shares them and jump routes follow
those keys. A beat hands each key over when it finishes (any outcome). Free
play, arenas and finished campaigns ignore them, and a save past a key's stage counts as holding it. Lines may mention a
key by name; never have a contact hand over or take back a key in a way the beat does not.

| Key | Handed over by | What it opens |
|---|---|---|
| JUMP CODES | `manifest_lead` (Deacon's lead) or `broker` (Tallow) | The gate to EMBER REACH |
| NAVY CLEARANCE | `reyes` (Reyes' terms) or `broker` (Tallow's back door) | GLASSWAKE ARCHIVE's dock, the military outpost's full stock, the gate to AZURE SPUR |
| CLOUD-SKIMMER FIELD | `glasswake` | Diving to GRAXIS and LUMEN SHARD (and +15% shield for the party's ships) |
| BOARDING CLAMP | `wreck` (the Hollow Queen, any outcome) | Boarding the story's capital ships (the Ashgrave, SOVEREIGN DAWN) |
| CORWIN'S CHART | `ghost_signal` | The gate to THE MAW |

Refusals the player sees: `LOCKED - NEEDS <KEY NAME>` at the jump gate, `GLASSWAKE ARCHIVE: NAVY CLEARANCE REQUIRED`,
`CLOUD-SKIMMER FIELD NEEDED TO DIVE`. The journal lists the keys held.

## The story in one breath

Nobody alive built the jump gates; the "pre-collapse" people did (name them; one short, strange name). The gates run
by drawing on stars, and gate traffic is why the Helios sun is dimming far faster than the Solaris Order admits. The
Helios Guard knows and plans to abandon the outer worlds. Brightline knows and wants to own the way out: the Spindle,
a pre-collapse hull in Graxis's ring, is the one gate-free design that ever worked, and the cache is its drive record.
Three races tried to build gate-free ships and failed; their wrecks are the Hollow Queen, the Silent Vigil and the
Drowned Emperor. Corwin Vann, a courier for thirty years, carried the proof, faked his death at Korrex with Deacon's
help, and sent the shard to the one person he knew would never open a sealed case: his estranged courier nephew or
niece, Razz.

Deacon's secret: Brightline paid Deacon to kill Corwin at Korrex (Halvarn's order: "Vann. No witnesses."). Deacon took
the money, told Corwin, and the two of them staged the docking accident; the Brightline fee paid for the
disappearance. Until chapter 6 the player should suspect Deacon of the murder, so plant the clues fairly and never
clear him early.

### What each chapter reveals (do not reveal more than this)

| Chapter | The player learns | Corwin's recording |
|---|---|---|
| Opening + 1 | Corwin is dead, "a docking accident" nobody believes; the case holds a shard, the birthday card with the crooked-fin ship, and a message | 1, in the case: why Razz ("you never opened anything that wasn't yours"), a joke, "don't open it" |
| 2 | Someone is hunting the shard; Deacon is hiding something (a present-tense slip about Corwin, corrected) and says he was nowhere near Korrex when Corwin died (a lie); Jax exists and hunts Brightline | 2, via Deacon: an old message about the Korrex run, the gates "humming" |
| 3 | The file was buried by Guard liaisons and Brightline money; its Korrex docking log puts Deacon's ship beside Corwin's that night (Tallow sells the same rumour on the broker route); at Glasswake, the Helios sun dims in step with gate traffic | 3, in Corwin's archive deposit: him counting jumps against sun readings |
| 4 | The gates draw on stars; the cache at Graxis is pre-collapse; the Hollow Queen was a failed gate-free ship; the hive recorder and Halvarn's kill order, carried out by a hired pilot "paid in full" to a smuggler's account; in `hive_mara` Mara is sure it was Deacon, and Razz can blame him (`blame_deacon`) or defend him (`defend_deacon`) | 4, the hive recorder (exists; rewrite to fit) |
| 5 | Deacon still flies to help if he is an ally, and Mara finds that suspicious; Halvarn's reason; Telk sold Razz's address; the Spindle is the working gate-free ship | 5, in the Seam: Corwin flew it |
| 6 | Corwin is alive; why he did it; Deacon took Brightline's money for the kill and saved Corwin instead (`confession`); the choice | Corwin in person |

### The crooked-fin ship

Corwin always signed things to young Rasputin with a doodle: a little ship with one bent fin (his own ship had one).
It is the private joke only Razz knows. It appears: on the birthday card in the case (opening), scratched at the
mouth of the Seam (`trench_run`, one line, no fuss), on the cache's beacon housing (`cache_found`, one line), and on
the parcel in chapter 6 (`ghost_found`, on arrival at Kestrel Haven after the trip home, `ghost_signal`), where Razz finally understands. Never explain it before chapter 6.

## The cast and their voices

**Razz (Rasputin / Rasputina Vann).** A small-time courier, licence 449. Dry, wry, deflects with jokes, secretly
decent. Hates the full name. Speaks in the replies (short, punchy) and now and then a line of their own.
- "Six in the morning. Whoever this is, they'd better be dying."
- "It's Razz. Just Razz. My mother had a sense of humour and no mercy."
- "I deliver things. I don't open them. That's the whole job."

**Mara Jane** (love interest). Corwin's co-pilot for six years, flies the Lantern. Guarded, competent, sardonic,
grieving. Resents that a stranger got the case; warms slowly. Calls Razz "Rasputin" (or "Rasputina") when annoyed.
- "Six years I flew with him. You got the case. Life's funny like that, {fullname}."
- "Don't thank me. Fly straight."
- "That was almost a compliment. Don't get used to it."

**Captain Jax Strand** (love interest). Sunbreaker corsair, ex-Helios Guard who deserted when he learned the Guard's
plan for the dying sun. Roguish, flirts openly, unreliable and honest about it, hunts Brightline for money and spite.
Needles Mara; she needles back.
- "That tail was worth four thousand to me, courier. You owe me a drink and a bounty."
- "The Guard taught me to fly. I taught myself to stop saluting."
- "Relax. If I wanted you dead, you'd be very surprised about it."

**Corwin Vann.** Tired, funny, stubborn, regretful. Talks to Razz like someone he failed and still believes in.
- "Kid. If you're hearing this, Telk managed one thing right. Don't open it. You never opened anything that wasn't
  yours. That's why it's you."
- "I've flown every gate there is. Lately they hum. Nobody else hears it. Nobody else is listening."

**Halvarn.** Brightline's fixer, Helios-born on an outer world the Guard will abandon. Cold, courteous, precise; never
raises his voice. Believes only a monopoly on the way out can make the evacuation orderly. Wrong about the price, not
the danger. One human moment in chapter 5 or 6.
- "I'm told you never open what you carry. A rare discipline. Let me pay you to keep it."
- "Somebody has to decide who gets on the boats. I volunteered."

**Deacon.** Smuggler, Corwin's old partner, and the prime suspect. Brightline hired him to kill Corwin; he took the
money and helped fake the death instead. Evasive, gallows humour, says two things meaning a third. In chapters 2-5
he is hiding it, and everything he says should read two ways: guilt over a murder, or guilt over a secret. In
chapter 6 he confesses (`confession`): proud, ashamed and relieved at once.
- "Corwin? Corwin is... was. Was a lot of things."
- "I don't lie, kid. I just tell the truth in the wrong order."
- (chapter 6) "They paid me to kill him. Best money I ever took. Bought him a new life and me a bad night's sleep."

**Cmdr Reyes.** Helios Navy, Outpost Korrex. Stern, honest, dry. Shaken in chapter 3 when the file points at the Guard.
- "Paperwork is how honest men fight. I've been losing for years."

**Dr Sena Locke.** Archivist, Research Station Helix. Excitable, earnest, talks fast when she is onto something. A
friend, not a love interest.
- "Oh, this is wonderful. Terrible, but wonderful."

**Mother Tallow.** Broker at Sunbreaker Den. Warm, mercenary, calls everyone "dear". Jax drinks at her den.
- "Everything's for sale, dear. Even sympathy. Especially sympathy."

**Ambrose Telk.** Estate counsel, fussy and frightened; he sold Razz's address to Brightline. Reads the full name off
the form. Never use Mr / Ms for Razz.

**Race witnesses** (one per chapter; name them): a Deep Cantor at Glasswake (Kaelos: clinical, logs everything,
sings the names of the lost), a Morvak salvage boss at the Hollow Queen (loud, funny, a scavenger philosopher), the
silent Ixara cell at Event Horizon Watch (speaks as "we", "this unit"). Their voices are in `src/game/raceLore.ts` and
`src/ui/barTalk.ts`.

## Tone

Warm space opera with grit and jokes. Each character sounds like themselves: if you cover the name, you should still
know who is talking. Humour comes from character (Razz's deflection, Jax's nerve, Tallow's prices, the Morvak), never
from winking at the player. Keep the stakes real: people died for this.

Avoid: lore dumps (one new fact per scene, delivered by someone who cares about it), everyone speaking in the same
clipped noir register, contacts who only give directions (each scene should have a want, a feeling or a turn), and
repeating the same joke twice.

## Romance (hints only, never resolved)

- Two interests: Mara Jane (a woman) and Jax Strand (a man), the same whichever Razz is played.
- Hints: teasing, a reply that lets Razz flirt a little (`lean: 'mara'` or `lean: 'jax'` on that reply), almost-
  moments interrupted (a call, an ambush, Tallow), and the two noticing each other ("Is that him again?").
- At most one flirt reply per scene with that character, and always alongside non-flirt replies.
- Nothing resolves: no kiss, no confession, no "we're together". PG.
- Near-moments to write: Jax's introduction (`jax_intro`, or in `broker` on the lost-tail route), Mara on the escort
  run (`mara_run`, interrupted by the interceptors), Jax before the enforcers (`jax_warning`), Corwin teasing Razz in
  chapter 6 about whoever leads (`lean:mara` / `lean:jax`), and the last line or two of each ending: a nod to whoever
  leads, unresolved ("Another time, {fullname}."). `lean:none` gets a neutral close.
- If Razz sold out (`sold_out`), Mara goes cold (as `mara_cuts` already has it); Jax is amused.

## Co-op: the crew

In a co-op session the other players are Razz's crew. Lines that assume one person need a crew-aware variant:

```ts
{ if: '!crew', say: 'Come alone.' },
{ if: 'crew', say: 'Come alone. Leave {crew} at home.' },
```

A contact may address or tease the crew by name a few times per chapter, never more (e.g. Jax: "Your crew is
grinning, {fullname}. I like them already."). Everyone votes on replies in co-op, so a flirt reply chosen by the crew
can be noticed ("Your crew voted for that line, didn't they?"). Never write lines for the crew to say.

## Your deliverable for a chapter

Edit the chapter's beats and interludes in place. Replace every placeholder in the chapter. Then list, at the end of
your report: each new character name you invented, each flirt reply you added (beat and text), and any line you were
unsure fits a condition.
