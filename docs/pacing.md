# Pacing: story interludes

The brief: the main story felt rushed. At its natural breaks the story now pauses (an interlude) so Razz can
trade, take jobs and upgrade. Never a gate: CONTINUE THE STORY is always there.

## How it works (src/game/story.ts `INTERLUDES`, `Story.pause/leave/ring/updateInterlude`)

- An interlude is keyed by the beat it waits before. When a beat resolves toward that beat (and the interlude's
  `if` holds), the story does not enter it: `id` is already the next beat, `current` is null (no objective, no
  waypoint, no spawns, no clocks), and the last beat's contact says why there is time (`close`).
- It resumes by: CONTINUE THE STORY in the journal (`continueStory`: the contact's `call`, then the beat); the
  goals all met (after at least `INTERLUDE_MIN` 20 s, in flight: the `busy` call); or the check-in after
  `checkIn` seconds in flight (`check`: READY / NOT YET; NOT YET waits another `checkIn`, and from then on only
  check-ins call). `skipInterlude()` for tests and the console.
- Goals (`Goal`): `earn` (credits earned since it began: any rise in funds), `contract` (contracts or side jobs
  finished: world.ts completeMission -> `noteJob`), `hull` (class flown >= n: 4 frigate, 5 destroyer), `upgrade`
  (system upgrade levels fitted), `repair` (hull at 100%). World reads them through `storyKit()`.
- Saves: `StorySave.interlude` (by, t, next, earned, jobs, hush); flags and record as they stand. A save from
  before (mid-beat) replays its beat and meets the interlude at the next break.
- THE LONG GAME's one-minute wait is now the `long_call` interlude (the story stays ended until Razz goes on).
  An old save ended there gets the interlude, with Locke checking in 20 s after loading (`LONG_GAME_LOADED`).
- Something to do: world.ts `interludeOffers` marks one delivery and one bounty on each port's board with the
  contact's people's name, a brief, and 1.5x pay (`INTERLUDE_PAY`); barkeeps point at them (every other trade
  answer). Co-op: the story is off, so nothing changes (no PROTOCOL change).
- UI: journal STORY entry (`INTERLUDE: X WILL CALL`, why, goals with [X] marks and progress, CONTINUE THE STORY
  button); HUD one line `STORY: X WILL CALL WHEN YOU ARE READY - J` (pad glyph / JOURNAL on touch); comms speak
  as `story.speaker`.

## The interludes

| Before | Where | Why (fiction) | Goals | Check-in |
|---|---|---|---|---|
| deacon_price | Ch 1 -> 2 | Deacon watches before he talks (Mara) | earn 600, 1 job, 1 upgrade level, ship rating bar | 240 s |
| reyes | Ch 2 -> 3 (front door) | the Navy's paperwork; heat from the tail dies down (Deacon) | earn 1000, 1 job, repair, jump codes | 360 s |
| broker | Ch 2 -> 3 (back door) | Tallow never sees anyone the week they were shot at (Deacon) | earn 1200, 1 job, repair | 360 s |
| archivist | Ch 3 -> 4 | Locke decodes the fragment and the Glasswake readings | earn 2000, 1 job, cloud-skimmer field, ship rating bar | 420 s |
| hive_descent | Ch 4, after I'LL GO DOWN (hive_call / hive_wings), before the hive | Locke pulls the Kaelos survey's sky readings before Razz rides the cloud down | earn 1500, 1 job, repair, ship rating bar | 300 s |
| offer | Ch 4 -> 5 | the Combine regroups after Graxis (Locke / Mara) | earn 2500, 1 job, repair, ship rating bar | 480 s |
| trench_run | Ch 5, before the Ashgrave arc, including after ONE LAST CALL | Locke works out a way past the Spindle's ward (Mara) | 1 job, repair, ship rating bar | 480 s |
| ghost_signal | Ch 5 -> 6 | Razz prepares to return to Kestrel Haven | repair, earn 1000, 1 job, ship rating bar | 300 s |

## Progress

- [x] Story: INTERLUDES, pause/resume/check-in, goals, save/load, long game
- [x] World: storyKit, noteJob, interludeOffers
- [x] UI: journal entry + CONTINUE, HUD line, comms speaker, contract brief, barkeep nudge
- [x] Existing suites updated where they cross a break: tools/story/world.ts and tools/storyfix/test.ts `tick()`
      step over interludes (storyfix keeps THE LONG GAME's, now asked for with READY); tools/story/routes.ts
      skips the chapter 4-5 interlude before Halvarn speaks
- [x] tools/pacing/test.ts (passes)
- [x] All suites + build run, all OK (test:trench and test:story needed the step-over above; rerun after)

Note: "earned" counts any rise in credits on hand (sales count gross). It is a soft goal: gaming it only
brings the call sooner. Optional side episodes (`src/game/sidestory.ts`) offered during `archivist` and
`hive_descent` count toward the interlude's earn and job goals in play, and are excluded from the baseline
table below.

## Chapter gate pacing

Each difficulty and ally column keeps the highest rating bar and its running maximum calibrated purchase
cost. A bar already covered by an earlier gate needs no new purchase. Ladder hull prices deduct the
stock shuttle trade-in. When a higher bar calls for another hull, the estimate adds the unrecovered
cost of the outgoing fit, using the yard’s 60% hull value and half-price equipment resale.
Credits show the increase in the largest funding shortfall so far after the shuttle’s starting purse
and cumulative story payouts on the Reyes route (go down to the hive, refuse Halvarn). Job equivalents use
mean board pay in the sectors open at the gate, including the interlude boost on the first eligible
delivery and bounty per board. Each interlude can also have its own goals.

| Gate | Difficulty | Allies | Credits | Jobs |
|---|---|---:|---:|---:|
| deacon_price | EASY | 0 | 0 | 0.0 |
| deacon_price | NORMAL | 0 | 0 | 0.0 |
| deacon_price | HARD | 0 | 0 | 0.0 |
| deacon_price | ACE | 0 | 22520 | 15.4 |
| archivist | EASY | 0 | 10000 | 6.8 |
| archivist | NORMAL | 0 | 15520 | 10.5 |
| archivist | HARD | 0 | 25937 | 17.5 |
| archivist | ACE | 0 | 18230 | 12.3 |
| hive_descent | EASY | 0 | 10580 | 7.1 |
| hive_descent | NORMAL | 0 | 15230 | 10.3 |
| hive_descent | HARD | 0 | 24620 | 16.6 |
| hive_descent | ACE | 0 | 29870 | 20.2 |
| offer | EASY | 0 | 0 | 0.0 |
| offer | NORMAL | 0 | 0 | 0.0 |
| offer | HARD | 0 | 0 | 0.0 |
| offer | ACE | 0 | 0 | 0.0 |
| trench_run | EASY | 0 | 0 | 0.0 |
| trench_run | EASY | 5 | 0 | 0.0 |
| trench_run | NORMAL | 0 | 0 | 0.0 |
| trench_run | NORMAL | 5 | 0 | 0.0 |
| trench_run | HARD | 0 | 0 | 0.0 |
| trench_run | HARD | 5 | 0 | 0.0 |
| trench_run | ACE | 0 | 0 | 0.0 |
| trench_run | ACE | 5 | 0 | 0.0 |
| ghost_signal | EASY | 0 | 0 | 0.0 |
| ghost_signal | EASY | 5 | 0 | 0.0 |
| ghost_signal | NORMAL | 0 | 0 | 0.0 |
| ghost_signal | NORMAL | 5 | 0 | 0.0 |
| ghost_signal | HARD | 0 | 0 | 0.0 |
| ghost_signal | HARD | 5 | 0 | 0.0 |
| ghost_signal | ACE | 0 | 0 | 0.0 |
| ghost_signal | ACE | 5 | 0 | 0.0 |
