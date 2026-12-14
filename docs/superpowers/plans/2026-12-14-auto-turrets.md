# Auto Turrets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A paid AUTO TURRETS upgrade (MK I-III, transport and up) whose turrets fire by themselves at ships already
fighting a pilot, with aim that improves by level and prices that climb steeply.

**Architecture:** A fifth line in the existing system-upgrade tuple carries the level through purchase, saves, co-op
and the story kit. `Ship.setUpgrades` builds a separate `Ship.autos: Mount[]` list (never `Ship.mounts`). A new
`World.updateAutos` copies `updateMounts`' slew-and-fire logic with its own target filter, aim error and a new bolt
kind that can only hurt valid targets. Rating and gate calibration learn the turret term last, then the gates are
fully recalibrated.

**Tech Stack:** TypeScript and Vite; tests are rolldown-bundled node scripts (`npm run test:*`).

**Spec:** `docs/superpowers/specs/2026-12-14-auto-turrets-design.md` (binding, including its balance-target table and
rulings). Code map with file:line references and hazards (line numbers may have drifted):
`docs/superpowers/plans/2026-12-14-auto-turrets-map.txt`.

## Global Constraints

- Work in `C:\Users\jason\Desktop\LLM Projects\Razzmatazz-worktrees\auto-turrets`, branch `auto-turrets` (base
  07e73cc). Do not push, merge, deploy, touch master or run `npm install`. Do the whole job yourself: no subagents.
- Another job is changing the story (`src/game/story.ts`, a new `src/game/sidestory.ts`, story tests) on another
  branch. Do not edit story files, except: the generated `src/game/gateBars.ts` and `docs/pacing.md`, the
  `story:snapshot` output if it changes, and the one-line `PROTOCOL` assertion in `tools/coopstory/test.ts`.
- Never put auto turrets in `Ship.mounts`.
- A ship with no turrets must draw no new random numbers and change no order of operations: `test:gate`'s
  `harness_same` and every existing fight result stay identical until Task 7 adds turret rungs. Call `updateAutos`
  only when `s.alive && s.autos.length`, copy (or lightly parameterise) the slew-and-fire code rather than
  restructuring `updateMounts`, and draw `rnd` only inside the fire branch.
- Prices exactly as the spec's table: ladder 10% / 30% / 70% of hull price rounded to 10 CR, floor
  count x `gunPrice(W_FLAK, mk)` with the count at that Mk. Transport 300 / 1,320 / 2,400; freighter 460 / 1,380 /
  3,220; frigate 700 / 2,100 / 4,900; destroyer 1,400 / 4,200 / 9,800; cruiser 2,600 / 7,800 / 18,200.
- Levels: lead fraction 0 / 0.5 / 1, wobble 10 / 5 / 2 degrees, MK III reach +20%; turret count 1 / 2 / 2, doubled
  for `cls >= C_CRUISER`; the same damage per shot at every level.
- `K_AUTO = 8` (bugs.ts already uses 7 for acid). `PROTOCOL` 28 -> 29 (`src/net/protocol.ts`).
- "Capital" means `length >= CAPITAL_LEN`.
- Leave `firepower()` unchanged. No changelog entry (added at deploy).
- Player-visible text in capitals. Row text on ineligible hulls: `TRANSPORT AND UP`. Refusal:
  `NO TURRET RING ON A <CLASSES[cls].name>`.
- Run npm scripts that need environment variables with `node tools/agent/envrun.cjs VAR=value -- <script>`; inline
  `VAR=x npm ...` does not work in this shell. Run long jobs (`npm run gates`, 96-seed sims) in the background with a
  log file and wait for them to exit.
- Commits: stage explicit paths only (never `git add -A`; never `.agents/` or `tools/scratch/`). Use
  `git -c user.name=Jason -c user.email=7318563+tacomaboy@users.noreply.github.com commit -m "<message>" -- <paths>`;
  end each message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and a body line
  `Built in Antigravity (<the model that did the work>).`
- Before each commit: `npx tsc --noEmit` plus the suites the task names. At the end: every `test:*` script in
  package.json and `npm run build -- --configLoader runner`. First record which suites already fail at 07e73cc, and
  say so in the report; none may newly fail.

## Review Focus

- **Old saves and imports:** a 3- or 4-line upgrade array (old save, keep.ts import, a `P` message handled directly)
  loads with turrets 0 and the other levels kept by the existing rules; a 5-line array on a fighter clamps turrets to
  0. Tests in Task 1 and Task 5.
- **Standing:** at -50 standing with a race, with traders and patrols crossing the line of fire, the turrets never
  hit a lawful ship and never trigger `grief`, `WATCH YOUR FIRE` or `RETURNS FIRE`. Test in Task 4.
- **Starting fights:** a passing or stalking pirate (target not a pilot ship or a pilot's wing) is never shot. Test in
  Task 4.
- **Guest's own ship:** in co-op the guest sees their own turrets turn and fire. Test in Task 5.
- **Rating creep:** a cheap turret ship rated over a gate bar that cannot win that gate's fights. The over-bar audit
  in Task 7 flags it.

---

### Task 1: The upgrade line, prices and the level table

**Files:** Modify `src/game/outfit.ts`; every typed 4-line upgrade literal `npx tsc --noEmit` reports (the `Ship`
default and `setUpgrades` in `src/game/world.ts`, `PilotWire`, `src/game/rating.ts` and `tools/gate/calibrate.ts`
literals, the debug menu); `src/game/scenarios.ts` (`upgrade(s, turrets = 0)` sets the 5th line); Test
`tools/mp/pilots.ts` (`test:mp`) and the 4-line assertions in `tools/mp/net.ts` (compare only lines 0-3 for the light
starter hull).

**Interfaces (produces):**
- `U_TURRETS = 4`; `UPGRADE_NAMES = ['SHIELDS', 'ENGINES', 'THRUSTERS', 'BOOST', 'AUTO TURRETS']`.
- `type Upgrades = [number, number, number, number, number]`; `SavedUpgrades` also accepts 3 and 4 lines.
- `cleanUpgrades(raw: unknown): Upgrades`: the 3-line legacy rule stays (`[shields, engines, boost]`, engines copied to
  thrusters), then turrets 0; 4 lines get turrets 0; 5 lines are clamped per line; anything else is five zeros.
- `upgradeFits(cls: number, line: number): boolean` = `line !== U_TURRETS || cls >= C_TRANSPORT`.
- `upgradePrice(cls: number, nextLevel: number, line = 0): number`; `upgradeResale(cls, levels)` prices each array
  index with its own line's ladder.
- `interface AutoLevel { count: number; lead: number; wobble: number; traverse: number; reach: number; interval: number; dmg: number }`,
  `AUTO_LEVELS` (MK I-III) and `autoTurrets(cls: number, level: number): AutoLevel | null` (null at level 0 or on an
  ineligible hull; `count` already doubled for cruiser and up; `wobble` in radians). Starting numbers: reach =
  `WEAPONS[W_FLAK].range` (x1.2 at MK III), dmg = `WEAPONS[W_FLAK].dmg / CREW_DMG`, interval = flak's cd on the music
  grid, traverse 1.5 / 2.5 / 3.5 rad/s. Task 6 tunes them.

- [ ] Step 1: In `test:mp`, add `auto_turret_prices` (the spec table via `upgradePrice(cls, mk, U_TURRETS)` for
  transport, freighter, frigate, destroyer, cruiser), `auto_turret_resale` (half the sum of all five lines' prices),
  `upgrades_legacy` (`cleanUpgrades([1,2,2])` -> `[1,2,2,2,0]`, `cleanUpgrades([1,2,2,3])` -> `[1,2,2,3,0]`, a 6-line
  array -> five zeros, `[9,9,9,9,9]` -> all clamped to 3), `auto_turret_clamp` (`setUpgrades([0,0,0,0,3])` on a fighter
  leaves line 4 at 0; on a transport it is 3).
- [ ] Step 2: Run `npm run -s test:mp`; the new checks fail.
- [ ] Step 3: Implement. Let `tsc` drive the typed-literal fixes; leave `setUpgrades(unknown)` callers that pass
  4-arrays alone (they clean to turrets 0, keeping every existing result identical). `storyKit` counting a turret Mk
  toward `upgrade` goals is intended; note any pacing or story test change in the report.
- [ ] Step 4: `npx tsc --noEmit`, `test:mp`, `test:net`, `node tools/agent/envrun.cjs GATE_SEEDS=4 GATE_SPOT=0 -- test:gate`
  exit 0 (`harness_same` and `rating_monotonic` unchanged).
- [ ] Step 5: Commit "turrets: the upgrade line and its prices".

### Task 2: Buying them

**Files:** Modify `src/game/world.ts` (`upgradeHull`), `src/ui/menus.ts` (`drawUpgrades` and its ENTER/buy path),
`tools/gallery/metal.ts` (menu shot with turrets on a transport); Test `tools/mp/pilots.ts`.

- [ ] Step 1: Tests: `auto_turret_refused` (a fighter and a shuttle get `NO TURRET RING ON A FIGHTER` / `...SHUTTLE`,
  credits unchanged), `auto_turret_buy` (a transport at a shipyard buys MK I for 300, then MK II for 1,320; the level
  survives save and load; a hull change resets it).
- [ ] Step 2: Run; they fail.
- [ ] Step 3: Make BOOST an explicit `i === 3` case in `drawUpgrades` first, then add the turret row: total DPS
  (count x dmg / interval), reach in K units (e.g. `0.5K`) and `AIM POOR|FAIR|SHARP`; shorten if it meets the
  right-aligned delta. On fighters and shuttles the row reads `TRANSPORT AND UP`, greyed; the ENTER path checks
  `upgradeFits` before sending and plays `uiError`. The row shows no rating gain until Task 7 (expected).
- [ ] Step 4: Render the menu with `rolldown tools/gallery/metal.ts --file .gallery/metal.mjs --platform node && node .gallery/metal.mjs`
  at 640x360 and 1280x720 and look at it: five rows fit, nothing overlaps.
- [ ] Step 5: `npx tsc --noEmit`, `test:mp`, `test:net` pass. Commit "turrets: buy them at the shipyard".

### Task 3: The turrets on the hull

**Files:** Modify `src/game/world.ts` (`Ship.autos`, `setUpgrades`, `poseTurrets` and its `mounts.length` guards,
`grow`, `forget()`), `src/game/weapons.ts` (auto-turret model cached like `turretFor`, `AUTO_TURRET_SIZE` per class,
layouts, cache key `${model.name}:auto:${layout.length}`), `src/main.ts` (draw list, with the cloak ghost),
`src/game/seat.ts` (`drawOwn`: an autos loop beside the mounts loop), `src/game/specials.ts` (walk autos wherever it
walks mounts); Create `tools/gallery/autos.ts` modelled on `tools/gallery/turrets.ts` with npm script `gallery:autos`;
Test `tools/mp/pilots.ts`.

**Interfaces (produces):** `Ship.autos: Mount[]` (empty at level 0); each Mount has `weapon = W_FLAK` and
`tier = level` as labels only, `hp` from the auto layout (all-round `hp.half` for the single dorsal turret), `yaw`.

- [ ] Step 1: Test `auto_turret_build`: level 0 -> `autos.length === 0`; transport MK I -> 1, MK II -> 2; cruiser
  MK II -> 4; `mounts` unchanged in every case; the auto placements differ from a frigate's battery placements.
- [ ] Step 2: Run; it fails.
- [ ] Step 3: Implement. Placements aft of the helm: MK I one dorsal turret on the aft centreline; MK II a pair; four
  turrets = a dorsal pair aft plus a second pair forward of it, still aft of the helm.
- [ ] Step 4: `npm run gallery:autos` writes `.gallery/autos-*.png` (transport, freighter, frigate, cruiser at MK II,
  chase view and helm view). Look at them: visible, sized to the hull, not blocking the cockpit view.
- [ ] Step 5: `npx tsc --noEmit`, `test:mp`, `test:views` pass. Commit "turrets: models on the hull".

### Task 4: Firing

**Files:** Modify `src/game/world.ts` (`updateAutos`, `autoTarget`, line-of-fire check, `canHit` and `damage` for
`K_AUTO`, the `Bolt.k` doc comment, `BOLT_COLORS`), `tools/balance/fight.ts` (count one shot per auto bolt, add the
auto fire path to its `Hidden` type and wrappers), `tools/mp/musical.ts`; Create `tools/autos/test.ts` with npm
script `test:autos` (bundle to `.gallery/` like the other suites).

**Interfaces (produces):** `K_AUTO = 8`; `World.updateAutos(s: Ship, dt: number): void` called beside
`updateMounts` for ships with `s.alive && s.autos.length`.

Rules to implement (from the spec):
- **Valid target:** alive, not cloaked, not sheltered, hittable, in reach and in the turret's own arc (`hp.half`, not
  `mountHalf`), and either fauna, or `role >= ROLE_PIRATE` with a non-null `target` that is a pilot's ship or a pilot's
  wing or drone (`target.pilot` or `target.mother?.pilot`). Never a merchant or patrol, even when `hostile()` is true.
  Ignore `stalk` and `pilot.lock`.
- **Rank:** those targeting a pilot ship or wing; then the nearest other valid small target; capitals only at MK III
  and only when nothing smaller is in reach. Retarget on a fixed interval (about 0.4 s plus a per-turret offset), no
  `rnd`.
- **Aim:** target position + target velocity x (distance / bolt speed) x lead, plus a wobble angle drawn when firing.
- **Line of fire:** before each shot, take the segment from muzzle to aim point; if any alive ship that is not a
  valid target has its radius plus a margin crossing the segment nearer than the target, hold fire. `canHit` also
  lets `K_AUTO` bolts pass through any ship that is not a valid target, so strays never land.
- **Hold fire:** `busy` (as `updateMounts`), `s.cloaked`, the same silent test `updateMounts` uses, or
  `this.tutorial !== null`.
- **Firing:** one bolt per shot from `AutoLevel` numbers (not `WEAPONS[...]`, no `mountReload`, no `B_PD` battery),
  on the music grid like `BEAT_GUNS` (set `sfxAt` from the grid; reset `this.sfxAt = undefined` after the turrets
  fire). Pass the kind into `damage()`: no hit tick and no grudge for `K_AUTO`; kills and bounty still go to the pilot;
  the raider flee/retarget side effects stay. A colour appended to `BOLT_COLORS` after its existing loop.

- [ ] Step 1: Tests in `test:autos`, each in a real `World`:
  - `kills_astern`: a transport with MK II (kept healed), trigger never pulled, kills a weakened pirate fighter attacking
    it from behind within a long limit.
  - `no_lawful`: at -50 standing with the trader's race, a trader and a patrol inside reach take no turret damage over
    60 s; no grief, `WATCH YOUR FIRE` or `RETURNS FIRE`. Include a Helios trader beside a Helios enforcer-role pirate.
  - `line_of_fire`: a trader between the turret and an attacking pirate is never hit.
  - `no_new_fights`: a pirate that targets someone else, stalks, or has no target is never shot.
  - `hold_fire`: no turret shots while docked, warping, jumping, cloaked, silent or in the tutorial.
  - `capitals`: MK I and II never shoot a capital; MK III does only when no small valid target is in reach; an enemy
    frigate is shot at MK I.
  - `aim_by_level`: a fighter on a fixed scripted crossing path at mid range, 32 seeds; count `K_AUTO` bolts spawned
    and hits in the test; assert hit rate MK I < MK II < MK III (no exact numbers).
  - `no_tick`: wrap `world.hear`; no `hitTick` for `K_AUTO` damage while a trigger-fired hit still ticks.
  - `shots_equal_bolts`: `fight()`'s shot count for a turret-only fight equals the `K_AUTO` bolts fired.
  - In `test:musical`: every turret shot lands on the grid.
- [ ] Step 2: Run; they fail.
- [ ] Step 3: Implement.
- [ ] Step 4: `npx tsc --noEmit`, `test:autos`, `test:musical`, `test:mp`, `test:aggro`, `test:specials`,
  `GATE_SEEDS=4 GATE_SPOT=0 test:gate` pass (`harness_same` unchanged).
- [ ] Step 5: Commit "turrets: they fire by themselves".

### Task 5: Co-op

**Files:** Modify `src/net/protocol.ts` (`PROTOCOL = 29` and a `29:` line in its history comment), `src/game/world.ts`
(`mirrorBolt`, the mirror's own-ship branch, cosmetic aim between shots), `src/net/session.ts` (yaws record and
`mirrorYaws` for ships with autos, including `me`), `tools/coopstory/test.ts` and `tools/pads/test.ts` (their
`PROTOCOL === 28` assertions -> 29), `docs/coop-story.md` (protocol mention); Test `tools/mp/net.ts` (`test:net`).

- [ ] Step 1: Tests: a guest on a transport buys MK II; the host, the buyer and a watcher all see `upgrades[4] === 2`
  and two autos; a host turret shot reaches guests as `K_AUTO` and turns the nearest auto turret, not a mount; the guest
  sees their own ship's turrets turn and fire (`K_AUTO` exempt from the own-shot drop; the guest never fires autos
  itself); a crewed frigate with autos and a point-defence gunner keeps its autos under host control; calling the `P`
  handler (or `setUpgrades`) with a 4-line array keeps the other four levels and gives turrets 0.
- [ ] Step 2: Run; they fail.
- [ ] Step 3: Implement. Only the host's damage counts; guest-side targeting is cosmetic.
- [ ] Step 4: `npx tsc --noEmit`, `test:net`, `test:coopstory`, `test:pads`, `test:mp` pass.
- [ ] Step 5: Commit "turrets: co-op".

### Task 6: Tune them against the balance targets

**Files:** Create `tools/balance/storyfights.ts` (move `scenario()`/`storySetup()` out of `tools/gate/test.ts` into
this exported module; `tools/gate/test.ts` imports it unchanged in behaviour), `tools/autos/tune.ts` with npm script
`tune:autos`, `docs/turrets.md`; Modify `src/game/scenarios.ts` (a `turrets?: number` field on the player side,
handled in `stageScenario` and `combatLine`; scenarios `player-frigate-destroyer` and `player-2frigates-destroyer` with
`pilot: true`, added before `trench`), `src/game/outfit.ts` (`AUTO_LEVELS` numbers).

- [ ] Step 1: Write `tools/autos/tune.ts`: it runs every row of the spec's balance-target table. Tail rows through
  `runTrial({ key: 'story-tail', loadout, diff, allies: 0, seed })` with a turret line in the loadout; enforcer and
  three-fighter rows through `fight()` with `storySetup` and `opts.fit`; the destroyer controls through the new
  scenarios with `SCEN` so `docs/balance.md` is not overwritten. It prints win %, median length, turret share of
  damage, and per level the `K_AUTO` hit rate against the fixed crossing fighter (these are `HIT[1..3]` for Task 7).
  Seeds 1-96 by default. Also print the baseline "upgraded frigate vs the enforcers' frigate alone" and, once, the
  stock-frigate tail row with the bot aiming straight (`FIN=1` control), for `docs/turrets.md`.
- [ ] Step 2: Run it; adjust only `AUTO_LEVELS` (damage first, as the main knob; then wobble, reach, interval, swing
  rate) until every NORMAL row is inside its band on seeds 1-96, then confirm on seeds 1-32 and 33-64. Keep MK II and
  III's fire interval and swing rate equal; MK III differs in lead, wobble and reach. Never change enemy stats or
  prices. Record EASY, HARD and ACE as measured only. If the rows cannot all be met together, stop and write that up
  in the report.
- [ ] Step 3: Write the final table, the chosen numbers and `HIT[1..3]` to `docs/turrets.md`.
- [ ] Step 4: `test:autos` (its `aim_by_level` order holds), `GATE_SEEDS=4 GATE_SPOT=0 test:gate`, `test:mp`,
  `test:touch` pass. Commit "turrets: tuned".

### Task 7: Rating and gates

**Files:** Modify `src/game/rating.ts` (turret term), `tools/gate/calibrate.ts` (turret rungs, `runTrial` applies
the level, `--audit`), `tools/gate/test.ts` (`rating_rank` gains frigate MK I/II/III, freighter MK III and transport
MK III rows); regenerate `src/game/gateBars.ts`, `docs/pacing.md`.

- [ ] Step 1: Add `turrets = upgradeFits(cls, U_TURRETS) && level ? AUTO_W * count * dmg / interval * HIT[level] : 0`
  (level 0 adds exactly 0). Fit `AUTO_W` over {0.25, 0.5, 1, 2, 4, 8}, guided by a regression on the measured rows:
  keep the value with the highest lowest Spearman across the `rating_rank` fights, each at least 0.8, and no turret
  loadout rated more than 10 above a loadout that beats it by 25+ win-rate points. If no value passes both, use a
  constant per Mk instead of the DPS-proportional term, and say so.
- [ ] Step 2: In `purchaseLadder`, leave the existing chain untouched and add, for each eligible hull, a branch after
  `guns`: `turrets 1`, `turrets 2`, `turrets 3`, then `turrets 3 + shields 1..3`, with distinct step names.
- [ ] Step 3: Add `npm run gates -- --audit`: for every bar, every rung rated at or above it costing up to 1.5x the
  bar rung, 12 seeds each; print any that win under 50%.
- [ ] Step 4: `npm run gates -- --quick` and inspect the ladders; then the full `npm run gates` in the background (hours;
  it applies `STEP_TO` itself); then `--audit`. Then `node tools/agent/envrun.cjs PACING_WRITE=1 -- test:pacing` and
  `story:snapshot` if its output changed.
- [ ] Step 5: If deacon_price on EASY or NORMAL no longer picks a fighter rung, or the audit flags a turret rung, lower
  turret aim within Task 6's bands, rerun Task 6 and this task, and report both runs. Never move bars by hand.
- [ ] Step 6: `GATE_SEEDS=4 GATE_SPOT=0 test:gate`, `test:pacing`, `test:story`, `test:storydeep`, `test:mp` pass.
  Record in the report which hull and step each bar picks before and after, and the audit output. Commit "turrets:
  rating and recalibrated gates".

### Task 8: HUD and the final run

**Files:** Modify `src/main.ts` (weapons list `AUTO MK II` line), optionally `src/ui/cockpit/feed.ts`.

- [ ] Step 1: Add the HUD line; check it in a screenshot.
- [ ] Step 2: Run every `test:*` script and the build; compare with the base failures.
- [ ] Step 3: Commit "turrets: HUD".
- [ ] Step 4: Write the report to `.superpowers/sdd/2026-12-14-auto-turrets/report.md` (git-ignored): commits,
  per-file changes, the tuned `AUTO_LEVELS`, the balance table (all difficulties), `HIT`, `AUTO_W`, bar changes,
  audit output, test results, and every decision you made yourself. Print a five-line summary.
