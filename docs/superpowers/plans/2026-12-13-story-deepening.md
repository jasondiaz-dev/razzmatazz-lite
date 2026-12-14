# The Inheritance, deepened: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the campaign's story around the approved design: plumbing first (substitutions, crew, romance lean, new beats, a new chapter 6, save migration), then all dialogue rewritten chapter by chapter by Astra.

**Architecture:** All story data stays in `src/game/story.ts` (BEATS, CONTACTS, ALLIES, INTERLUDES, the `Story` class). Plumbing tasks add fields and beats with placeholder lines (`'[CH2 jax_intro 1]'`) so every route works and is tested before any dialogue exists; dialogue tasks then replace only text. The host resolves conditions and substitutions; guests receive finished text (`StoryChannel.script: string[]`), so the wire format only changes if a task says so.

**Tech Stack:** TypeScript, Vite, headless suites built with rolldown (`npm run test:*`), Codex CLI for Astra.

**Spec:** `docs/superpowers/specs/2026-12-13-story-deepening-design.md` (read it with this plan).

## Global Constraints

- Work in a job worktree: `LLM Projects/Razzmatazz-worktrees/story-deep` on branch `story-deep`, with a `node_modules` junction to `Razzmatazz-Lite/node_modules` (unlink the junction before removing the worktree).
- Commit with explicit paths (`git commit -- <files>`); author Jason <7318563+tacomaboy@users.noreply.github.com>; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Chapters 1-5 keep their beat ids, triggers, fights, flags and routes, except where a task says otherwise. Inserted beats take their neighbours' `stage` (sector unlocks 0/3/6/9/11 must not move).
- Lines at most 120 characters (the longest existing is 128, the median 85); replies ALL CAPS, at most 32 characters.
- No pronouns for Razz in any line. Full name: Rasputin (male look), Rasputina (female look).
- Romance: hints only, never resolved, never gates rewards or allies (Jax's ally comes from `jax:trust`, which is not a romance flag).
- Creative text is never written by the local model. Dialogue: Astra (Codex, `-m gpt-6.2-astra -c model_reasoning_effort="medium"`), one chapter per call; if Astra stops on a usage limit, Claude writes the rest from the same guide.
- `tsc --noEmit` and these suites pass after every task: `test:story`, `test:storyfix`, `test:coopstory`, `test:trench`, `test:hive`, `test:pacing`, `test:mp`, `test:net`, plus the new `test:storydeep`.

## Review Focus

- A save made today on any beat, ending or interlude loads into a sensible place (chapters 1-5 in place; old chapter 6 and every old ending into the new chapter 6's interlude). Pinned in Task 4.
- A co-op guest who joins mid-call sees the same finished text as the host, with the crew's names in it. Pinned in Task 1.
- A party of one in a hosted session (nobody joined) gets the solo lines, not the crew lines. Pinned in Task 1.
- A pilot name with odd characters (`{`, very long, empty) cannot break a line or the substitution. Pinned in Task 1.
- Being shot down in `last_stand` retries; only the concession reaches `end_quiet`. Pinned in Task 5.

---

### Task 1: Substitutions and the crew condition

**Files:**
- Modify: `src/game/story.ts` (`StoryHost`, `test`, `resolveLines`, the `offered` reply texts)
- Modify: `src/game/world.ts` (implements the two host methods)
- Create: `tools/storydeep/test.ts`; Modify: `package.json` (script `test:storydeep`, same rolldown pattern as `test:storyfix`)

**Interfaces:**
- Produces: `StoryHost.storyCrew?(): string[]` (guests' pilot names in join order; `[]` alone or in a session nobody joined), `StoryHost.storyLook?(): 'm' | 'f'` (the host pilot's `razzLook`).
- Produces: `StoryHost.storyRace?(): number` (the host pilot's race id).
- Produces: in `Story.test`, pseudo-flags `crew` (storyCrew().length > 0), `look:f`, and `race:<name>` (lower-case race name from `races.ts`, e.g. `race:kaelos`), so contacts can react to Razz's race as they already react to `hull:*`.
- Produces: tokens in any line, reply or reply text: `{razz}` -> `Razz`; `{fullname}` -> `Rasputin` / `Rasputina`; `{FULLNAME}` upper-case; `{crew}` -> names joined (`Ana`, `Ana and Bo`, `Ana, Bo and Cy`), upper-cased inside reply texts.

- [ ] **Step 1: Write failing tests** in `tools/storydeep/test.ts`:
  - `race_flag`: a solo World whose pilot is Kaelos holds `race:kaelos` and not `race:helios`.
  - `subst_solo`: a solo World with look `'f'` resolving `'{fullname}, is it?'` gives `'Rasputina, is it?'`; look `'m'` gives `'Rasputin, is it?'`.
  - `crew_condition`: a hosted session with two guests named `Ana`, `Bo` (MemoryNet, as `tools/coopstory/test.ts` builds one): `{ if: 'crew', say: 'You and {crew}.' }` resolves to `'You and Ana and Bo.'`; with `{ if: '!crew', ... }` the line is dropped.
  - `crew_empty_session`: a hosted session with no guests: `crew` is false.
  - `mirror_text`: a guest joining mid-call receives `sc.script` already substituted (no `{` in any line).
  - `odd_names`: guest names `'{crew}'`, `''`, and 40 characters long: output contains no unresolved `{razz}`/`{fullname}`/`{crew}` token, an empty name is skipped, a name is cut to 16 characters.
- [ ] **Step 2: Run** `npm run test:storydeep` — expected FAIL (no substitution).
- [ ] **Step 3: Implement** the host methods in `world.ts` and the substitution inside `resolveLines` and wherever reply texts are offered; substitution is a single pass (a substituted name is never re-scanned).
- [ ] **Step 4: Run** `npm run test:storydeep` and the global suites — expected PASS.
- [ ] **Step 5: Commit** `story: {razz}/{fullname}/{crew} substitutions and the crew condition`.

### Task 2: Romance lean

**Files:** Modify `src/game/story.ts` (`Choice`, `Story`, `StorySave`, `saveState`/`resume`, `test`); Test `tools/storydeep/test.ts`.

**Interfaces:**
- Produces: `Choice.lean?: 'mara' | 'jax'`; `Story.lean: { mara: number; jax: number }`; `StorySave.lean?: [number, number]`.
- Produces: pseudo-flags `lean:mara` (mara > jax), `lean:jax` (jax > mara), `lean:none` (equal, including 0-0).

- [ ] **Step 1: Failing tests:** `lean_counts` (saying two `lean:'mara'` replies and one `lean:'jax'` gives `lean:mara`), `lean_tie` (one each gives `lean:none`), `lean_save` (save, `resume`, same counts and flags), `lean_vote` (in a session, three pilots vote, the winning reply's lean counts once; the losing picks count nothing), `lean_replay` (a beat replayed after a retry does not count its reply twice: key it like `paid`).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; counts are whole numbers clamped 0..99 on load; session saves carry them through `saveState().story` as today.
- [ ] **Step 4: Run** — PASS, global suites PASS.
- [ ] **Step 5: Commit** `story: romance lean (counted per reply said, saved)`.

### Task 3: Cast and new beats in chapters 1-5 (placeholder text)

**Files:** Modify `src/game/story.ts` (CONTACTS, BEATS, ALLIES, NO_ALLIES), `src/ui/portraits.ts` (looks for `corwin`, `jax`), `src/game/world.ts` (station trigger aimed at a massive wreck; `crew_call` start in sessions), `tools/story/routes.ts` (new beats in its expectations), `tools/coopstory/test.ts` (session starts at `crew_call`).

**Interfaces:**
- Produces contacts: `corwin` (`CORWIN VANN`), `jax` (`CAPT JAX STRAND`); `mara` renamed `MARA JANE`; the ally name `LANTERN (MARA JANE)`.
- Produces beats (all `trigger: 'talk'` unless stated, placeholder lines and two placeholder replies each):
  - `crew_call` (ch 1, stage 0, contact `telk`, sessions only; replies set `cold` / `warm` / `doubt`; next `call`).
  - `jax_intro` (ch 2, stage 3, contact `jax`, after a won `tail`: `tail.next` becomes `jax_intro`, whose next is `manifest_lead`; one reply has `lean: 'jax'`; sets `met_jax`).
  - In `broker`: one added reply set and line block for the lost-tail route that sets `met_jax` (Jax is at the den).
  - `glasswake` (ch 3, stage 5, `trigger: 'station'`, target `GLASSWAKE ARCHIVE`; `reyes.next` and `broker.next` become `glasswake`, whose next is `archivist`).
  - `wreck` (ch 4, stage 7, `trigger: 'station'`, target `HOLLOW QUEEN`, `sector: 1`; `cache_found.next` and `cache_lost`'s onward route go to `wreck`, whose next is `hive_call`).
  - `jax_warning` (ch 5, stage 9, contact `jax`, before `hunted`: `offer`'s refusal route goes to `jax_warning`, whose next is `hunted`; one reply sets `jax:trust`, offered only if `!sold_out`; one reply has `lean: 'jax'`).
  - In `hive_mara` (existing, ch 4): two added placeholder replies, one with `set: ['blame_deacon']`, one with `set: ['defend_deacon']`; no `go`, `credits` or `standing`; the existing replies unchanged. These flags change no ally, route or payout.
- Produces ally: `{ id: 'jax', name: "JAX STRAND'S CORSAIR", if: 'jax:trust', ships: ['fighter'] }`, and `NO_ALLIES` extended with `!jax:trust`.
- Produces: `Story.start(first = 'call')`; a World made for a hosted story session calls `start('crew_call')`.

- [ ] **Step 1: Failing tests** in `tools/storydeep/test.ts`: `wreck_trigger` (a pilot flown within 160 of the Hollow Queen in Ember Reach completes `wreck`; elsewhere it does not), `jax_ally` (with `jax:trust` the Ashgrave fight spawns one extra ally fighter tagged 'ally'; without it none), `crew_call_session_only` (a new hosted session's story begins at `crew_call`; single player begins at `call`), `stages_unchanged` (each new beat's `stage` equals its predecessor's), `deacon_side` (each new `hive_mara` reply sets its flag and the beat still goes to `offer`; the allies offered at `hunted` are the same with either flag).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** The wreck target resolves in the same distance function the station trigger uses, against `MASSIVE_WRECKS` in the beat's sector. Portrait looks follow the existing contact looks in `portraits.ts`: Corwin older, grey stubble, courier's jacket; Jax ex-Helios Guard, a scar, a gold-trimmed coat.
- [ ] **Step 4: Run** `test:story` (every beat reachable, no dead ends), `test:storydeep`, global suites — PASS.
- [ ] **Step 5: Commit** `story: new beats for Jax, the Glasswake archive, the Hollow Queen and the crew's call (placeholder text)`.

### Task 4: Chapter 5 closes, the new chapter 6 graph, and save migration

**Files:** Modify `src/game/story.ts` (BEATS, INTERLUDES, `finish`, `resume`, the LONG GAME logic: `RECKONING`, `LONG_GAME_LOADED`, `longGame`, `pickUpLongGame`), `src/game/coopStory.ts` if it names those, `tools/storyfix/test.ts`, `tools/story/routes.ts`.

**Interfaces:**
- Consumes: Task 3's contacts.
- Produces beats (chapter 6, stage 11, title `THE LIVING`): `ghost_signal` (`trigger: 'station'`, target `KESTREL HAVEN`, contact `razz`), `ghost_tell` (talk; contact by route: `mara` unless `mara_cuts:ok` holds, else `jax` if `met_jax`, else `locke`; implement as three beats or as a route from `ghost_signal`), `event_horizon` (station, `EVENT HORIZON WATCH`, `sector: 4`), `corwin` (talk, contact `corwin`), `confession` (talk, contact `deacon`, after `corwin`; talk-only replies), `last_stand` (Task 5), `the_choice` (talk, contact `corwin`; replies `RELEASE IT` -> `end_open`, `SHUT THE GATES` -> `end_dark`, `SELL IT` -> `end_sold`), endings `end_open`, `end_dark`, `end_sold`, `end_quiet` (each with `ending`, `epilogue`, `proof`).
- Changes: `end_legacy`, `end_captain`, `end_ashes`, `end_escape`, `end_pawn` lose `ending`, `epilogue` and `proof` (moved, as placeholders, to the new endings) and get `next: 'ghost_signal'`; `INTERLUDES.ghost_signal` exists (goals: repair, 1,000 CR earned; contact `razz`; CONTINUE skips as every interlude).
- Produces: flag `choice:split`, set when `the_choice` is decided by a party vote that was not unanimous (from `CoopStory`'s votes at the count), so endings can mention the crew's split.
- Removes beats `long_call`, `long_trail`, `long_found`, `reckoning`, `end_reckoning`, `end_loose`, and the LONG GAME reopening.
- Produces: `RETIRED_BEATS = ['long_call','long_trail','long_found','reckoning','end_reckoning','end_loose']` and the rule in `resume`: a save whose `id` is retired, or whose `complete` is true with any old ending (`end_legacy`, `end_captain`, `end_ashes`, `end_escape`, `end_pawn`, `end_reckoning`, `end_loose`), resumes in the interlude before `ghost_signal`, its check-in due 20 s after loading (the old `LONG_GAME_LOADED` behaviour).

- [ ] **Step 1: Failing tests** (`tools/storydeep/test.ts`): `ch5_not_complete` (reaching each of the five chapter 5 closes leaves `complete` false and pauses before `ghost_signal`), `ch6_complete` (each of `end_open`, `end_dark`, `end_sold`, `end_quiet` sets `complete`), `migrate_mid` (a save on `reyes` resumes on `reyes`), `migrate_retired` (saves on `long_trail` and on a completed `end_reckoning` resume paused before `ghost_signal` with the check-in 20 s away), `migrate_old_ending` (a completed `end_legacy` save does the same), `migrate_session` (the same for a session save, guests told on joining), `choice_split` (three pilots vote 2-1 on `the_choice`: `choice:split` holds; 3-0: it does not; solo: never).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; update `tools/storyfix/test.ts` and `tools/story/routes.ts` where they assert the old LONG GAME behaviour (the routes walk must reach every new ending).
- [ ] **Step 4: Run** global suites and `test:storydeep` — PASS.
- [ ] **Step 5: Commit** `story: chapter 5 closes lead into a new chapter 6; old endings and saves move to it`.

### Task 5: `last_stand`, the chapter 6 fight

**Files:** Modify `src/game/story.ts` (the beat, `Spawn`), `src/game/world.ts` (spawn and keep-fight handling), `src/game/difficulty.ts` (numbers if a new spawn needs them).

**Interfaces:**
- Produces: beat `last_stand` (`trigger: 'boss'`, decisive, contact `halvarn`; `next: 'the_choice'`, `captured: 'the_choice'`, `fail: 'end_quiet'`; concession text placeholder `LET THEM TAKE HIM`). Outcome flags come from the existing automatic `last_stand:ok` / `last_stand:captured` (these are the spec's `halvarn:dead` / `halvarn:taken`; no extra flags).
- Produces: `Spawn` `'flagship'`: if `ashgrave:fail` holds (the Ashgrave escaped in chapter 5), the beat spawns `'boss'` (the Ashgrave, the old reckoning's numbers and `ASH_PATCHED`); otherwise `'flagship'`: a Helios dreadnought named `SOVEREIGN DAWN`, tagged as the story boss, with the reckoning's hull, shield and damage numbers per difficulty, boardable exactly as the Ashgrave is.

- [ ] **Step 1: Failing tests:** `stand_ashgrave` (with `ashgrave:fail`, the boss is the Ashgrave), `stand_flagship` (with `ashgrave:ok`, the boss is SOVEREIGN DAWN with the reckoning's numbers), `stand_retry` (shot down: retry, not `end_quiet`), `stand_concede` (the concession reaches `end_quiet`), `stand_board` (capturing the boss goes to `the_choice` with `last_stand:captured`), `stand_party` (in a session the boss scales by `storyScale` like the Ashgrave).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**, reusing the reckoning's placement, `keepStoryFight` and ally code paths.
- [ ] **Step 4: Run** — PASS, global suites PASS.
- [ ] **Step 5: Commit** `story: chapter 6's last stand (the Ashgrave if she escaped, else SOVEREIGN DAWN)`.

### Task 6: The opening's keepsake and name

**Files:** Modify `src/ui/opening.ts` (`CALL` items: Telk reads the full name, Razz answers), `src/ui/scenes/razz.ts` (`drawCase`: an old birthday card with the crooked-fin ship doodle visible when the case opens). Test: `tools/story/razz.ts` (existing opening checks).

- [ ] **Step 1: Failing test** in `tools/story/razz.ts`: `fullname_in_call` (the call's script contains `Rasputin Vann?` with look `m` and `Rasputina Vann?` with look `f`).
- [ ] **Step 2: Run** `npm run test:story` — FAIL.
- [ ] **Step 3: Implement** with placeholder wording for everything but the name lines; draw the card (a few pixels: a folded card, the little ship with one bent fin).
- [ ] **Step 4: Run** — PASS; render the opening in the browser (dev server, port 5181) and check the card shows.
- [ ] **Step 5: Commit** `opening: Rasputin/Rasputina and Corwin's card in the case`.

### Task 7: The writer's guide

**Files:** Create `docs/story/WRITERS-GUIDE.md`.

The guide Astra receives with every chapter: the design's story bible (secret, cast with voices, romance rules, crew rules), the format rules (edit only string literals, `{ if, say }` lines, reply objects' `text`/`reply`/`log` and `lean`; never ids, triggers, routes, `set` flags, credits or standing, except adding `lean`), the length limits, the substitution tokens, the conditions available per chapter (list the flags each beat can read), what each recording must reveal, where the crooked-fin doodle appears (chapter 1 card; a scratch in the Seam's lines in `trench_run`; the cache's beacon in `cache_found`), and three sample lines per main character in their voice (written by Claude, from the design).

- [ ] **Step 1:** Write the guide.
- [ ] **Step 2:** Check every flag it lists exists in `story.ts` (`grep` each).
- [ ] **Step 3: Commit** `docs: writer's guide for the story rewrite`.

### Tasks 8-14: Dialogue, one chapter per task

One task each: **8** opening + `crew_call` + chapter 1; **9** chapter 2; **10** chapter 3; **11** chapter 4 (incl. the hive beats); **12** chapter 5 (incl. the five closes and their interludes); **13** chapter 6 and its endings, epilogues and proofs; **14** every interlude's text not covered above.

**Files per task:** `src/game/story.ts` (that chapter's beats and interludes; the opening task also `src/ui/opening.ts`).

- [ ] **Step 1: Brief Astra:** `docs/story/WRITERS-GUIDE.md`, the design, the chapter's beat ids, the previous chapters as already written (for continuity). Run Codex in the worktree: `codex.exe exec -m gpt-6.2-astra -c model_reasoning_effort="medium" -C <worktree> -s workspace-write -o <scratch>/astra-chN.txt - < <scratch>/brief-chN.md`. If it stops on a usage limit, Claude writes this and every later chapter from the same brief.
- [ ] **Step 2: Check the diff touches only text:** `git diff` shows no change to ids, `trigger`, `next`/`fail`/`captured`/`go`, `set`, `credits`, `standing`, `stage`, `spawn`, `limit` (a small script in `tools/storydeep/textonly.ts` compares the BEATS structure before and after with all strings blanked; run it).
- [ ] **Step 3: Check limits and tokens:** `test:storydeep` gains `text_limits` (every line <= 120 chars, every reply text <= 32 and upper-case, no `[CH` placeholder left in this chapter's beats, no unknown `{token}`, no he/she/him/her referring to Razz in lines that name Razz; flag for review, not fail, if a pronoun appears near "Razz").
- [ ] **Step 4: Review** the chapter for voice, continuity, romance rules and crew lines; fix or send back to Astra once with notes.
- [ ] **Step 5: Run** all suites — PASS.
- [ ] **Step 6: Commit** `story: chapter N dialogue (Astra)` (or `(Claude)`).

### Task 15: Play it, ship it

- [ ] **Step 1:** Run every suite, `npm run build` (with `--configLoader runner` if the default loader hits the shared-dependency write restriction).
- [ ] **Step 2:** Play in the browser (dev server, port 5181): the opening with each look, chapter 1 through `jax_intro`, a save/load across the chapter 5 close, the `ghost_signal` parcel scene, and a two-tab co-op session at `?net=local` through `crew_call` and one vote.
- [ ] **Step 3:** Update `CHANGELOG`/in-game changelog as the project does (`test:changelog`).
- [ ] **Step 4:** Merge `story-deep` into master (fast-forward if possible), push, then deploy as the hosting notes require: build from a clean `git archive` export of the commit, check `npx wrangler deployments list` and the live index asset first, `npx wrangler deploy`, confirm the live hash.
- [ ] **Step 5:** Remove the worktree (unlink the `node_modules` junction first).

---

## Chapter gates (spec section 11): Tasks 16-20

**Order:** run Tasks 16-20 after Task 6 and before Tasks 8-14 (the dialogue mentions the keys), in the order 16, 17, 18, 19, 20.
Recon of the interfaces these tasks touch (signatures, line numbers, quoted code) is in the controller's workspace as
`gating-interfaces.md`; the controller passes its path to each implementer.

**Gate constraints (bind Tasks 16-20):**
- Target: at a gate's bar, the sim's player bot wins the gated fight at least **70%** of **32** seeds, at that difficulty.
- Keys and bars apply only while a story campaign is running (`story.active && !story.complete`, not a multiplayer arena, not the tutorial). Free play, arenas and finished campaigns behave exactly as today: same stock, same sectors, same shields.
- No payout, price or enemy stat changes (the user chose longer earning over rebalancing).
- A key counts as held if its flag `key:<id>` is set, OR the story's stage is past `KEYS[id].heldFrom`, OR the campaign is complete.

**Gate review focus:**
- A route on which a bar is unreachable with gear buyable at that point (soft-lock): `bar_reachable` in Task 17.
- A key needed before every route has granted it: `key_every_route` in Task 18.
- An old save mid-campaign locked out of a region it could reach before: `key_old_save` in Task 18.
- A gate that CONTINUE, READY, a co-op vote or a check-in can still slip past: `gate_no_bypass` in Task 19.
- Free play quietly changed by a key rule (stock, sectors, the skimmer's shield bonus): `free_play_unchanged` in Task 18.

### Task 16: The ship rating and a reusable fight harness

**Files:** Create `src/game/rating.ts`, `tools/balance/fight.ts`, `tools/gate/test.ts`; modify `tools/balance/sim.ts` (import from fight.ts), `package.json` (`test:gate`), `src/game/world.ts` (`storyRating`).

**Interfaces:**
- Produces in `src/game/rating.ts`: `export interface Loadout { cls: number; upgrades: Upgrades; guns: { weapon: number; tier: number }[]; skimmer: boolean }`; `export function loadoutOf(s: Ship, skimmer: boolean): Loadout`; `export function rating(l: Loadout): number` (a whole number >= 1). Inputs: max hull, max shield (with SHIELDS Mk and x1.15 when `skimmer`), gun DPS (WEAPONS dmg x TIER_DMG x pellets / cd per gun or mount), missiles, agility (engines, thrusters, boost, hull turn). Formula is the implementer's; it must pass the tests below.
- Produces in `tools/balance/fight.ts`: `export function fight(sc: Scenario, seed: number, opts?: { diff?: number; fit?: (s: Ship) => void; setup?: (w: World, st: Staged) => void }): Fight` and the bot, moved out of sim.ts unchanged; `sim.ts` imports them, and `SEEDS=2 npm run balance` produces the same table rows as before the move.
- Produces on World (and optional on `StoryHost`): `storyRating(): number`, the sum of `rating(loadoutOf(...))` over `storyParty()`, with `skimmer` = the campaign's skimmer key held.

- [ ] **Step 1: Failing tests** in `tools/gate/test.ts`: `rating_monotonic` (from each hull's stock loadout, raising any one upgrade line by one Mk or any one gun by one Mk never lowers `rating`, and raises it for SHIELDS and guns); `rating_skimmer` (skimmer true > false for the same loadout); `rating_rank` (loadouts: fighter, shuttle, transport, frigate, destroyer, each stock, shields-Mk-I-only, and `upgrade()`; 12 seeds each against the 'tail' fight and the chapter 5 enforcer fight; Spearman rank correlation between rating and win rate >= 0.8 for each fight); `harness_same` (fight.ts and the old sim agree on three SCENARIOS keys at 2 seeds).
- [ ] **Step 2: Run** `npm run test:gate` — FAIL.
- [ ] **Step 3: Implement.** Move first (harness_same), then the rating.
- [ ] **Step 4: Run** `test:gate`, `typecheck`, the global suites — PASS.
- [ ] **Step 5: Commit** `gates: a ship rating and a fight harness other tools can call`.

### Task 17: Story fight scenarios and the bar table

**Files:** Create `tools/gate/calibrate.ts`, `src/game/gateBars.ts` (generated, committed); modify `src/game/scenarios.ts` (story scenarios), `package.json` (`"gates": "rolldown tools/gate/calibrate.ts --file .gallery/gates.mjs --platform node && node .gallery/gates.mjs"`), `tools/gate/test.ts`.

**Interfaces:**
- Consumes: Task 16's `fight`, `rating`, `Loadout`.
- Produces scenarios built by calling the World's own story spawns (`spawnStoryKind` for 'tail', 'hauler', 'brood', 'enforcers', 'vip', 'boss', and Task 5's 'flagship'), so they match the game: keys `story-tail`, `story-hauler`, `story-brood`, `story-hunted`, `story-double-cross`, `story-escort`, `story-ashgrave`, `story-last-stand`. Allies are added the way the fights add them (`ALLIES`), so each scenario runs per ally set.
- Produces the purchase ladder: loadouts ordered by total credit cost from the opening's 1,500 CR start, using only gear buyable before the gate (trading-post stock, Mk II lasers and cannons, before the `archivist` gate; all stock from it on), hulls from Origin Reach yards.
- Produces `src/game/gateBars.ts`: `export type GateId = 'deacon_price' | 'archivist' | 'offer' | 'trench_run' | 'ghost_signal'`; `export const GATE_BARS: Record<GateId, { fights: string[]; bars: number[][] }>` where `bars[difficulty][allyCount]` is the rating of the cheapest ladder rung that wins >= 70% of 32 seeds of every one of the gate's fights; `export function gateBar(gate: GateId, difficulty: number, allyCount: number): number` (allyCount clamped to the table). The fights per gate are spec section 11's table (`deacon_price`: tail; `archivist`: hauler, brood; `offer`: hunted, double-cross, escort; `trench_run`: ashgrave; `ghost_signal`: last-stand).

- [ ] **Step 1: Failing tests** in `tools/gate/test.ts`: `bars_table` (every gate, difficulty 0-3 and ally count has a bar); `bar_reachable` (for every cell, the ladder has a rung at or above the bar: fail loudly naming the gate, difficulty and allies, which is the soft-lock guard); `bars_spot` (3 cells re-run at 12 seeds: the rung at the bar wins >= 60%, the rung below it < 70%); `story_scenarios_match` (each story scenario spawns the same classes and counts as the beat does in a World at that beat).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; run `npm run gates` to write `gateBars.ts` (it may take a long time: run it in the background, and record its run time in the report).
- [ ] **Step 4: Run** `test:gate`, global suites — PASS.
- [ ] **Step 5: Commit** `gates: story fight scenarios and the bar table`.

### Task 18: The keys

**Files:** Create `src/game/keys.ts`; modify `src/game/story.ts` (grant on beat finish; `hasKey`), `src/world/sector.ts` (`SectorDef.key?`), `src/game/world.ts` (`unlocked`, the jump menu text, dock prompt, descent, `boardable`, `stockAt` callers, shield bonus), `src/game/outfit.ts` (`stockAt` takes a `military` flag), `src/ui/menus.ts` (stock callers, LOCKED text), `src/game/quests.ts` and the journal (KEYS list), `docs/story/WRITERS-GUIDE.md` (the keys and the beats that hand them over), `tools/gate/test.ts`.

**Interfaces:**
- Produces in `src/game/keys.ts`: `export type KeyId = 'codes' | 'clearance' | 'skimmer' | 'clamp' | 'chart'`; `export const KEYS: Record<KeyId, { name: string; grants: string[]; heldFrom: number }>` with names `JUMP CODES`, `NAVY CLEARANCE`, `CLOUD-SKIMMER FIELD`, `BOARDING CLAMP`, `CORWIN'S CHART`; grants (beat ids whose finish sets `key:<id>`): codes `manifest_lead`, `broker`; clearance `reyes`, `broker`; skimmer `glasswake`; clamp `wreck` (any outcome); chart `ghost_signal`; heldFrom (held by stage when `stage >= heldFrom`): codes 6, clearance 6, skimmer 6, clamp 8, chart 12 (never by stage: only by flag or completion).
- Produces: `Story.hasKey(id: KeyId): boolean` (the rule in the gate constraints); `World.keyHeld(id: KeyId): boolean` = true unless a campaign is running, else `story.hasKey(id)`.
- Changes: `SectorDef.key?: KeyId`: Ember Reach `codes`, Azure Spur `clearance`, The Maw `chart`; `unlocked(i)` uses the key instead of `unlockBeat` when the sector has one; the jump menu says `LOCKED - NEEDS <KEY NAME>`. `stockAt(stationType, military = true)`: type 1 sells type 0's stock when `military` is false; callers pass `world.keyHeld('clearance')`. GLASSWAKE ARCHIVE gives no dock prompt without the clearance, and a pilot inside its dock range is told once per approach `GLASSWAKE ARCHIVE: NAVY CLEARANCE REQUIRED` (C.red). Descent into GRAXIS or LUMEN SHARD is refused with `CLOUD-SKIMMER FIELD NEEDED TO DIVE` (C.red) without the skimmer. `boardable()` is false for the story's capital ships (tags 'boss' and 'flagship') without the clamp. While the campaign runs and the skimmer is held, every party ship's max shield is x1.15 (applied where upgrades set `shieldMax`).

- [ ] **Step 1: Failing tests**: `key_grants` (finishing each grant beat sets its flag; `wreck` sets the clamp on every outcome); `key_every_route` (walking every route as `tools/story/routes.ts` does, each key is held at the first beat or interlude that needs it: codes before `wreck` and before the `reyes` gate, clearance before `glasswake`, skimmer before `archivist`, chart before `event_horizon`); `key_old_save` (saves on `archivist`, `hive_found`, `offer` and a completed save, without any key flags: Ember, Azure open, military stock sold, Graxis divable); `key_sector_lock`, `key_military_stock`, `key_glasswake_dock`, `key_descent`, `key_clamp_board`, `key_skimmer_shield` (each: refused without, allowed with); `free_play_unchanged` (no campaign, an arena and a finished campaign: all sectors per today's rule, full stock, no x1.15).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; add the keys to the writer's guide (what each key is, who hands it over, in which beat).
- [ ] **Step 4: Run** `test:gate`, `test:story`, global suites — PASS.
- [ ] **Step 5: Commit** `gates: five story keys open routes, stock, a dive and a boarding`.

### Task 19: Interludes become gates

**Files:** Modify `src/game/story.ts` (Goal kinds, INTERLUDES goals, `goals`, `continueStory`, `updateInterlude`, the `ready` act), `src/game/coopStory.ts` (ready check and `goOn`), `src/game/world.ts` (`storyKit` counts guns above Mk I as upgrades), `src/game/quests.ts` and `src/ui/journal.ts` (required goals, what is missing), `tools/pacing/test.ts`, `tools/gate/test.ts`.

**Interfaces:**
- Consumes: Task 16 `storyRating()`, Task 17 `gateBar`, Task 18 `hasKey`.
- Changes `Goal.kind` to add `'rating'` (n = the bar, read live from `gateBar(gate, difficulty, allies)` where `allies` is the count of ally ships the gated fight would bring on this route by `ALLIES`) and `'key'` (the `KeyId` in a new field `key`); removes `GOAL_FRIGATE` and `GOAL_DESTROYER`. Every goal is required. Gate goals (with existing earn/jobs amounts kept): `deacon_price` earn(600), jobs(1), kit(1), rating; `reyes` its earn, jobs(1), repair, key codes; `broker` its earn, jobs(1), repair, no key (on that route Tallow hands the codes over in `broker` itself); `archivist` earn(2000), jobs(1), key skimmer, rating; `offer` earn(2500), jobs(1), repair, rating; `trench_run` jobs(1), repair, rating; `ghost_signal` (Task 4's goals) plus jobs(1), rating. Crew rating vs bar: `storyRating() >= bar * storyScale`.
- Produces `Story.missing(): string[]` (the unmet goals' texts, e.g. `SHIP RATING 42 / 60`); `continueStory()` returns false while anything is missing; a check-in while missing rings a new `InterludeDef.gate: Line[]` (placeholder `[GATE <id>] <contact> says what is still needed`), with no READY reply; co-op READY votes are not offered while missing; when nothing is missing the contact calls as today (`busy`).
- The journal lists every goal with its progress under the interlude, marks the gate `REQUIRED`, and the CONTINUE THE STORY row shows the first missing goal instead of calling; the text `NONE IS REQUIRED` goes.

- [ ] **Step 1: Failing tests** (`tools/gate/test.ts`): `gate_no_bypass` (with the bar unmet: CONTINUE, a check-in, a co-op `goOn` from host and guest, and waiting 3 check-ins all leave the interlude in place); `gate_met_calls` (meeting every goal: the contact calls within the usual time); `gate_first_upgrade` (a Mk II laser alone meets kit(1)); `gate_coop_sum` (two pilots below the bar alone but above `bar * storyScale` together pass); `gate_difficulty` (switching EASY/HARD moves the bar live); `gate_allies` (the `offer` bar is lower with `reyes_honest` set than with no allies); `gate_save` (a save inside a gate loads still gated, and passes once met). Update `tools/pacing/test.ts`: its "never a gate" assertions become gate assertions, its hull goals become rating goals.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `test:gate`, `test:pacing`, `test:story`, global suites — PASS.
- [ ] **Step 5: Commit** `gates: the chapter breaks are gates (rating, keys, earning) for every route`.

### Task 20: Show the rating; report the grind

**Files:** Modify `src/ui/menus.ts` (yard, upgrades and outfit tabs), the hangar view, `tools/pacing/test.ts` (report), `docs/pacing.md`.

**Interfaces:**
- Consumes: Task 16 `rating`, `loadoutOf`; Task 17 `gateBar`.
- Produces: a `SHIP RATING n` line on the yard, upgrades and outfit tabs and the hangar; each buyable row (hull, upgrade, gun) shows the rating change it would make (`+6`; a hull row shows the change for the stock hull after trade-in); while a gate is open, the line reads `SHIP RATING n / bar`.
- Produces a pacing report printed by `test:pacing` and written to `docs/pacing.md`: per gate and difficulty, the credits needed from the previous gate to the cheapest ladder rung at the bar (minus story payouts on the way), and the jobs that takes at the job pay of the sectors open then.

- [ ] **Step 1: Failing tests**: `rating_shown` (the menu draw functions put `SHIP RATING` on each of the three tabs; the delta for SHIELDS Mk I on a stock shuttle equals `rating(after) - rating(before)`); `pacing_report` (the report lists all five gates at four difficulties and every figure is finite).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** global suites; play it in the browser: the yard, upgrades and outfit tabs show the rating and deltas, and a gate's journal entry shows what is missing.
- [ ] **Step 5: Commit** `gates: the rating on the port screens; the grind per gate, reported`.
