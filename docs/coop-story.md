# Co-op story: the host's campaign, played by the party

The brief: "Now, lets work on story for multiplayer (co-op)". The user chose: the story is the **host's campaign**
(everyone joins the host's Inheritance where it stands; progress lives in the host's session save; a guest's own
single-player story is untouched), **choices by party vote** (majority wins, a tie goes to the host, a short timer
keeps it moving; decisive fights start when everyone says READY, or the host after a timeout), and **full rewards for
everyone** (credits, and standing per pilot). This is phase 6 of docs/multiplayer-plan.md.

## Design as built

### Mirrored story state (phase 1)

- A hosted session's World is made with `{ multiplayer: true, story: true }` (main.ts `hostGame`): `World.coopStory`
  is true, the Story runs on the host as in single player, and `World.coop` (game/coopStory.ts `CoopStory`) counts the
  party's say. The party shares the campaign's keys, and jump routes follow the same campaign rules as in solo play
  (`unlocked`). A world made with `{ multiplayer: true }` alone (the tests' sandboxes) has every route open.
- The host tells the guests two things (net/session.ts `diffStory`, sent when their JSON changes; both on joining in
  `sendSector`):
  - `['st', StoryRecord]`: beat id, flags, journal record, complete/ending, interlude (its `t` zeroed so it does not
    change every frame), retries.
  - `['sc', StoryChannel]`: the channel (line index, the script, mode, what Razz said, the replies' words, serial,
    ready/asking/live, interlude phase), the beat clock in whole seconds, kills, the objective flash (a sequence number,
    ok, text), the interlude goals as the host reads them for the party, the party's votes (`CoopVotes`), and the story
    ships' tags (`[host ship id, tag]`).
- A guest's Story becomes a `mirror` on the first `st` (story.ts `fromRecord` / `fromChannel`, both cleaned: ids must
  be known beats/contacts, lengths capped). It decides nothing: `update`, `onKill`, `onEvent`, `settle`, `noteJob`,
  `skipInterlude` and `pickUpLongGame` do nothing on a mirror. `mirrorTick` types the line out locally from its start
  and fades the flash; a new serial plays the comm sound (world.ts `updateMirror`). The guest's World puts the tags on
  its copies of the ships every frame (`mirrorStoryTags`), so the HUD's gold marker, the objective and the journal
  read as on the host. A flash from before the guest joined is not shown.
- So every pilot sees the same contact, portrait, line, replies, objective, journal STORY entry, DECISIVE status,
  clock, interlude line and goals.

### Talking, votes and the ready check (phase 2)

- ENTER on the channel: any pilot of the party moves the call on (`World.storyNext`). A guest's screen finishes the
  typewriter first, then asks the host (`['r','story','adv', serial]`); the host moves the call on only for an ask
  that names the line on the channel now (a whole number equal to its serial), so two pilots pressing ENTER on one
  line move it once, and an ask naming no line (a negative or broken serial) moves nothing.
- Replies (`World.storyPick` -> `CoopStory.vote`; a guest's goes as `['r','story','vote', i]`): every pilot picks;
  picking again changes the pick, but a change within `REVOTE_GAP` = 0.25 s of the pilot's last is not taken (each
  change resends the channel to every guest). The count is taken when everyone has picked, or `VOTE_SECONDS` =
  **20 s** after the first pick (if every pilot who had picked leaves, the clock waits for the next first pick and
  starts afresh). The reply most picked wins; a tie goes to the host's pick if the host is in the tie, else to the first
  of the tied replies on the list. A pilot who has not picked does not count. Everyone sees a mark in each pilot's
  colour on the reply they picked.
- **The helm while the party votes** (`World.storyPicking`): alone the comms holds the helm until the reply is said
  (one key), as before. In a session nothing stops, so the comms holds a pilot's helm, guns, touch stick and keys only
  until **that pilot** has picked (`World.storyVoted`: the host's count, or at once on the guest's own screen,
  `Story.votedOn`); then they fly and fight while the rest decide, and ENTER is the flight's again. While picking in
  flight in a session SPACE (the guns) does not say a reply (ENTER, 1-3, a click or a tap, a pad's A in its menu mode
  do), and ESC opens the menu. In port nothing changes.
- **The comms** (menus.ts `drawComms`): until this pilot has picked, the hint `REPLY: 1-3, W/S + ENTER OR CLICK` (keys
  or pad glyphs) at the bottom and the party's count on the contact's row (if it fits); once picked, the count at the
  bottom (`coopStatus`): `PARTY VOTE - n/N - 12S`, `READY CHECK - n/N READY - 12S`, or `READY CHECK - THE HOST GOES IN
  9S` once the host has said READY (the sooner of the 15 s wait and the vote's own clock, so the number is when it goes).
- The decisive READY / NOT YET / concession prompt is a **ready check** (`Story.readyCheck`): READY when every pilot
  has said READY, or once the host has said READY and `READY_WAIT` = **15 s** have passed (or the 20 s vote clock ran
  out first); NOT YET (or the concession) when a majority of the party picks it (exactly half counts if the host is in
  that half). If everyone has answered, or the clock runs out, without the host's READY and without a READY from
  everyone, the party is not ready: NOT YET.
- The interlude check-in's READY / NOT YET is an ordinary vote.
- Replies that cost credits (the bribe to Reyes, Tallow's price) are offered only when **the host** can pay
  (`World.funds` is the host's purse), and the host pays: the story is the host's. They are checked again when the vote
  is counted: picks for a payment the host can no longer make (shot down and fined since it was offered) do not count,
  and the most-picked reply the host can pay is said.
- Hailing a waiting decisive beat (ENTER in flight) works for any pilot (`World.storyHail`; a guest's goes to the host).
  After NOT YET, any pilot of the party launching from a dock brings the question back `RELAUNCH_ASK` = 4 s later
  (`World.undock` -> `Story.relaunched`), as launching does alone, though another pilot may have been flying all along.

### Rewards and scaling (phase 3)

- `storyReward` pays every pilot of the party the beat's (or a contact's) credits in full; a reply's standing moves
  every pilot's standing (`chooseReply`). Failures and retries are told to every pilot.
- **A guest is paid each payout of a campaign once** (`World.storyPayees`). A session's story has a campaign id
  (`Story.campaign`, made when a session starts its story, kept in the story's save). Each payout has a key
  (`beat:<id>` for a beat's pay, `<beat>:<reply>` for a reply's credits and standing); a guest's pilot keeps the keys it
  has been paid (`Pilot.storyPaid`, `<campaign>:<key>`, the last 200, saved as `PilotSave.storyPaid` and kept on the
  guest's machine with the purse: keep.ts cleans it). The host is always paid (the host's purse is the session save's).
  So a host who loads an older session save replays a beat and is paid again, as alone; a guest who comes back with the
  newer pilot their machine kept (`World.welcome`, keep.ts newer-copy-wins) already has the payout and is not paid
  again; a guest who comes back as the save had them (no newer copy) has neither the credits nor the record, and is.
- Story fights scale with the party (`storyParty()`: every pilot in the session not flown by the world):
  - hull and shield of the tail, each enforcer, the hauler and the Ashgrave (both arcs, the reckoning too) x
    `storyScale` = 1 + `PARTY_HULL` (0.4) per pilot beyond the first (1.4 for two, 1.8 for three, 2.2 for four);
    scaled as they stand, so a Bellows window's dead shield stays dead and a returning Ashgrave keeps her damage;
  - and `partyExtra` more fighters (one per extra pilot, two for a warship pilot: the same rule as escorts and
    ambushes) come with each tail / enforcer wave / hauler / Ashgrave, tagged `PARTY_TAG` ('party'), going for the
    other pilots, never more than `partyExtra` alive at once. They do not count toward a beat's kills, follow through
    the gate like the beat's own, and withdraw when the fight is no longer under way (won, lost, retried, moved on).
    They are not marked as the objective (`storyMark`: no gold blip on the radar or map, no HUD bracket for that
    alone), and on the tail beat they are `SHADOW ESCORT (FIGHTER)`, not the shadow itself.
  - Mara's COMBINE INTERCEPTORS already scale with the party (`escortPlan`: `partyRating`, `partyExtra`); allies come
    by the route's flags as before. Bugs (the swarm, the broodmother) already scale (bugs.ts `scale`).

### Triggers and the retry (phase 4)

- **Retry**: a story fight is lost (a decisive one retried from the dock, as in single player; a `failOnDeath` one
  failed; Mara's run failed as 'shot down') only when every pilot of the party is down at once (`partyDown`). A pilot
  shot down alone respawns and rejoins the fight as co-op already does. A pilot aboard a boarded ship or in the hive
  (`boarding`) is never down, their own ship shot away or not: a boarder stranded aboard the Ashgrave keeps the fight
  (and her) going when the rest are shot down.
- **talk**: the channel, as above.
- **station**: any pilot of the party within 160 of the station's docking ring, or docked there (`distanceTo` takes
  the nearest pilot in flight).
- **planet**: any pilot reaching the planet's approach (Graxis).
- **pirates / boss** (a fight): kills by anyone count (as before: a story-tagged ship destroyed or captured by anyone).
- **escort** (Mara's run): any pilot of the party flies her escort: she holds off Kestrel Haven until the nearest
  pilot is with her (`escortHolds` -> `nearestOfParty`), and any pilot in convoy range can take her along on a convoy
  jump (`escortOfPilot`; a pilot's own contract freighter comes first). In a session she jumps **only to her port**
  (`convoyFor`: the `CONVOY TO SHIPYARD DELTA` entry, or any target at Delta): a pilot warping elsewhere near her
  warps alone, on their own fuel and cooldown (the nav says `SHE JUMPS ONLY TO SHIPYARD DELTA`). **One convoy at a
  time**: while one pilot's convoy jump holds her (align, charge, run-up), she is no other pilot's convoy
  (`convoyShip` skips her: `convoyHeld`), so a second jump is that pilot's own. (Alone, any warp target takes her, as
  docs/convoy.md has it.) The guest's own nav menu offers `CONVOY TO SHIPYARD DELTA` (`mirrorStoryTags` gives her copy
  her destination). She makes port: done for everyone. A warp that did not take her burns the pilot's fuel at the
  jump even if she came into range meanwhile.
- **hive**: any pilot who carries Corwin's recorder out of the hive on LUMEN SHARD (world.ts `endHive`). The recorder
  counts whenever it comes out, between chapters too (`Story.uncover`: in an interlude its flags and the record line
  are kept as they stand, and the next chapter begins with them), so the party can go down early (every route is open
  in a session) and `hive_cave` can still be met later.
- **trench** (the Spindle): the host takes the party down (the existing rule for descents); the run is a story run on
  the host (`trench.ts storyRun`: not on a mirror, the story active), and any pilot's shot through the open Bellows
  settles it. With Corwin's recorder aboard, each screen's `CORWIN'S LINE` waypoint is the next barrier ahead of that
  screen's own pilot (`objectivePos` reads `local`).
- Gates and descents: the party travels together as co-op already does (the host leads).
- Story clocks run while any pilot of the party is in flight; the contact asks again (after a retry, or an interlude's
  check-in) once any pilot of the party is in flight. The beat's ships come for the host and are sent in again
  (`keepStoryFight`) once the host is back in open space.

### Interludes

- Goals are read for the party (`storyKit`): the class of hull is the smallest any pilot flies, upgrade levels the
  fewest any pilot has fitted, "repaired" every pilot's hull at 100%. Earned: any rise in the party's credits together
  (`partyFunds`); a pilot joining (with their own purse) resets the count's base (`CoopStory.update` ->
  `Story.resetFunds`), so what they bring is not counted. Jobs: any pilot's finished contract or side job counts.
- CONTINUE THE STORY (journal) is a vote: it goes on when a majority of the party has asked (half, with the host)
  (`CoopStory.goOn`; a guest's goes as `['r','story','go']`). The journal shows `n/N ASKED`. The majority is checked
  whenever a pilot asks and every frame after (`settleCont`): a majority reached while a check-in is on the channel
  calls once the channel is free, and one reached as a pilot leaves calls then. A pilot who answers a check-in NOT YET
  no longer asks (their latest word); one who answered READY still does.

### Joining, the opening, saves (phase 5)

- A guest who joins mid-campaign is sent `st` and `sc` with the sector (`sendSector`): the current beat, the journal
  record so far, and the call on the channel now (they hear the rest of it, the votes as they stand).
- **A NEW session skips the opening**: the World starts the story at its first beat, Mara's call (`story.start()` in
  the constructor), with defaults: no flags from the attorney's call (lines that hang on them are not said), the hull
  the host picked in HOST GAME. The attorney, the look, the race and starter scenes and the flight sim are single
  player only.
- **Saves**: the host's session save already carries `saveState().story`; `loadSession` resumes it (`story.resume`)
  and the guests are told on joining. An older session save (a sandbox: its story was off at Mara's call) begins the
  story at Mara's call. A guest's machine keeps only its pilot (game/keep.ts), never a story; mirror and session worlds
  never write single-player slots (`saveWorld`).
- **Protocol**: `PROTOCOL` 29 (comment in net/protocol.ts; 29 added auto turrets: a fifth upgrade line, `K_AUTO` shots and their bearings in the yaw record; 28 added the expanded campaign's beat ids, the jax, corwin and pell contacts, key route locks, interlude gates, side episodes via `StoryRecord.side` and `ilPhase` `'offer'`/`'side'`, PilotWire[13] shieldMax and goal n/have/target): events `st`, `sc`; request `story` with `adv` (serial),
  `vote` (i), `hail`, `go`.

## Progress

- [x] Phase 1 mirrored story state (story.ts record/channel/mirror, session.ts st/sc, world.ts storyWire, mirror tags)
- [x] Phase 2 votes and ready checks (coopStory.ts, main.ts/journal.ts/menus.ts input and display)
- [x] Phase 3 rewards and scaling (storyReward, chooseReply standing, storyScale, PARTY_TAG)
- [x] Phase 4 triggers and retry (partyDown, distanceTo, escortOfPilot/escortHolds, storyFlying/storyClock)
- [x] Phase 5 joining and saves (sendSector, loadSession; new sessions start at Mara's call)
- [x] tools/coopstory/test.ts (host + two guests over MemoryNet, a third joining mid-call): OK. Covers the same call
      everywhere, ENTER once per line, votes (marks, clock, majority, host tie-break, non-voter, 20 s), the ready check
      (NOT YET majority, all READY, host + 15 s), every pilot paid, the host's purse for a bribe, standing per pilot,
      scaling (tail, enforcers, hauler, Ashgrave x1.8 for three, 2 extra fighters), the party retry, every trigger kind
      by a guest, interlude goals and CONTINUE by vote, a mid-call join, session saves (mid-beat, interlude), a guest's
      own save untouched, single player and the sandbox unchanged.
- [x] All suites run, each OK: tsc; test:story, mp, tutorial, touch, pads, specials, aggro, signal, gear, titans,
      surface, musical, changelog, guard, views, bugs, audio, hive, trench, review, spread, shield, charge, storyfix,
      convoy, pacing; the co-op story test; test:net; NET_SEEDS=6 test:net (6/6); npm run build.
      (tools/pads/test.ts pins PROTOCOL: moved from 26 to 27, as the spread layout's bump did; pads add nothing to the wire.)
- [x] Review fixes: one convoy at a time and Mara only to her port in a session (net-1, play-3); CONTINUE's majority
      re-checked every frame (net-2, vote-2); the helm back once a pilot has picked, no SPACE pick, ESC while picking
      (vote-1); guests paid each campaign payout once (solo-1); the recorder between chapters (play-1); a boarder is not
      down (play-2); LOW: the vote clock reset when its voters leave (net-3, vote-5), a strict serial on 'adv' (net-4),
      re-votes no faster than 0.25 s (net-5), the ready check's countdown and the key hint (vote-4), the re-ask on any
      pilot's launch (vote-6), payments re-checked at the count (vote-7), the party's fighters not the shadow (play-4),
      Corwin's line from the guest's own ship (play-5). Each has a check in tools/coopstory/test.ts.
