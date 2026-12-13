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
