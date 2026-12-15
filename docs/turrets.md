# Auto turrets

A paid fifth upgrade line (AUTO TURRETS, MK I to MK III, transports and up) whose turrets swing round and fire by
themselves at ships already fighting a pilot. Design: `docs/superpowers/specs/2026-12-14-auto-turrets-design.md`;
plan: `docs/superpowers/plans/2026-12-14-auto-turrets.md`.

## Where it lives

| What | Where |
|---|---|
| Level table, prices, `AUTO_LEVELS`, `AUTO_CLASS_DMG`, `AUTO_CAPITAL_REACH`, `autoTurrets()` | `src/game/outfit.ts` |
| Turret list, firing (`updateAutos`, `autoTarget`, `autoValid`, `autoBlocked`, `fireAuto`), `K_AUTO` bolts | `src/game/world.ts` |
| Layouts, sizes, model | `src/game/weapons.ts` (`autoLayout`, `AUTO_TURRET_SIZE`, `autoTurretFor`) |
| Tests | `npm run test:autos` (`tools/autos/test.ts`), `test:mp`, `test:net`, `test:musical` |
| Tuning | `npm run tune:autos` (`tools/autos/tune.ts`) |
| Pictures | `npm run gallery:autos` |

Rules, in short: they shoot only a ship already hunting a pilot (or a pilot's wing), or fauna; never a merchant, patrol,
pilot or wing; never a pirate that is passing by or stalking. They hold fire when anything else is in the line of fire, and
their bolts (`K_AUTO`, bolt kind 8) pass through any ship they may not shoot and through rocks. A hit makes no tick
and holds no grudge; kills and bounty go to the pilot. They hold fire while docked, warping, jumping, cloaked, silent or in
the tutorial, and fire on the music's sixteenths.

## The tuned numbers (Task 6)

`AUTO_LEVELS` (damage, reach and the other numbers are the knobs; prices never move):

| | Turrets (cruiser and up) | Lead | Wobble | Swing | Reach | Interval | Damage |
|---|---|---|---|---|---|---|---|
| MK I | 1 (2) | 0 | 10 deg | 1.5 rad/s | 305 | 0.8 s | 8.3 |
| MK II | 2 (4) | 0.5 | 5 deg | 2.5 rad/s | 305 | 0.8 s | 8.3 |
| MK III | 2 (4) | 1 | 4.5 deg | 2.5 rad/s | 366 (+20%) | 0.8 s | 8.3 |

Two further tuned numbers, found necessary (both are in `outfit.ts`):

- `AUTO_CLASS_DMG` = 0.25 for transports and freighters, 1 for frigate and up. In the sim a light hull flies like a
  fighter, keeps its hunter close and dodges, so the same turrets did far more for it than for a frigate: with equal
  damage a freighter + MK III won 100% of the tail fight against a frigate + MK III's 84%, and the table needs the
  frigate stronger. So a light hull's turrets do a quarter of the damage per shot (about 2.1 against a frigate's 8.3).
- `AUTO_CAPITAL_REACH` = 0.3: MK III's reach on a capital (destroyer and up) is 30% of its reach on small craft (110
  units). A warship holds well off a capital, so the turrets only answer one that closes right in. Without it the
  pilot frigate's turrets did 25-55% of its battery's damage to a destroyer.

MK III's wobble is 4.5 degrees where the design said about 2. At 2 degrees a frigate + MK III won the tail fight 98% of
the time against MK II's 25%: the win rate is a steep function of effective damage (the frigate dies at about 46 s, so
only a kill before then wins), and MK III's accuracy had to come down for both rows to sit inside their bands. Lead barely
matters in the fights (a fighter holds off a warship and circles slowly), so the levels differ in the fights mostly by
turret count and wobble.

`HIT` (the K_AUTO hit rate against a fighter on a fixed crossing path: 190 units astern of a freighter, out and back along a
line 300 wide at 90 units a second, 24 s a seed, seeds 1-96, `rig.ts` `crossing`):

| MK I | MK II | MK III |
|---|---|---|
| 0.177 | 0.307 | 0.379 |

(Design: about 1 in 6, 1 in 3 and 1 in 2. MK III is below its 1 in 2 because of the wobble above.)

## Balance table (NORMAL, seeds 1-96)

| Check | Target | Measured |
|---|---|---|
| Frigate + MK I against the tail fight | wins at most 25% | 0% |
| Frigate + MK II | wins 30-65% | 40% |
| Frigate + MK III | wins 50-85% | 71% |
| Freighter + MK III | wins 20-50% | 29% |
| Freighter + SHIELDS III + MK III | wins at least 40% | 49% |
| Transport + MK III (and freighter, above) | wins at most 60% | 49% (freighter 29%) |
| Stock frigate + MK III against three fighters | wins at most 35%, median at least 25 s | 0%, 27 s |
| Upgraded frigate + MK III against the enforcer waves | measured; aim at least 35%, not above the frigate alone | 89% on seeds 1-96, 80% on 97-192 (85% on 192): see below |
| Pilot frigate + MK III against an NPC destroyer | turrets at most 20% of the battery's damage; destroyer hull within 10 points | 6.5% of the battery; hull taken 3.3% -> 3.3% |
| Two pilot frigates + MK III against an NPC destroyer | the same | 3.9% of the battery; hull taken 77.8% -> 84.4% (+6.6) |

Confirmed on seeds 1-32 and 33-64 (the bands all hold, but at 32 seeds the win rates move by about 10 points: frigate + MK II
44% and 34%, frigate + MK III 75% and 66%, freighter + MK III 31% and 22%, transport + MK III 44% and 59%).

References (NORMAL, 96 seeds): the frigate with no turrets, and the stock frigate with the bot aiming straight (`FIN=1`
control), both win 0% of the tail fight and 0% of three fighters; freighter no turrets 1%, transport 4%; freighter + MK I
0%, MK II 26%; transport + MK I 10%, MK II 40%; the upgraded frigate with no turrets wins 0% of the full enforcer waves,
and 77% against the enforcers' frigate alone (79% with MK III turrets). So aiming straight does not rescue the frigate bot:
what it cannot do is hit a fighter, which the turrets fix.

The enforcer row: with MK III turrets the full waves are won 85% of the time (192 seeds), the same upgraded frigate against
their frigate alone 82% (with turrets) and 78% (without). The turrets kill the fighters, leaving the frigate fight, so
the waves cannot score clearly under "the frigate alone"; they sit about 3 to 7 points above it, which is inside the
sampling error of 96 seeds (89% on seeds 1-96, 80% on 97-192). It was not tuned lower: that would have broken the frigate
rows.

### Other difficulties (measured, never retuned; seeds 1-96)

| | EASY | HARD | ACE |
|---|---|---|---|
| Frigate + MK I / II / III, tail | 0 / 43 / 69% | 0 / 2 / 11% | 0 / 0 / 0% |
| Freighter + MK III, tail | 4% | 3% | 0% |
| Freighter + SHIELDS III + MK III | 3% | 13% | 3% |
| Transport + MK III, tail | 84% | 14% | 0% |
| Stock frigate + MK III v three fighters | 0% | 0% | 0% |
| Upgraded frigate + MK III v the enforcer waves | 100% | not staged | not staged |
| Upgraded frigate v the enforcers' frigate alone, no turrets / MK III | 100 / 100% | 29 / 27% | 0 / 0% |
| Turrets' share of the pilot frigate's damage to a destroyer | 7.0% | 7.7% | 9.6% |

(On HARD and ACE the enforcers send two fighters at once, which the gate test's staging does not take, so that row is not
run. On EASY the tail fight often runs out its 100 s with nobody dead, which is why the freighter's EASY rows are low.)

## Rating and gates

**The rating term** (`AUTO_RATING` in `src/game/rating.ts`): +10, +30 and +50 for MK I, II and III on a hull that fits the ring; 0 at level
0 and on a fighter or shuttle, so every existing rating is unchanged. `firepower()` is untouched. On a capital ship
(destroyer and up) the term is scaled by `AUTO_CAPITAL_RATING` (0.15): the first full recalibration's over-bar audit found a
destroyer with MK III and shields III rated level with a cruiser bar while losing every trench run and last stand at
difficulty 2, and a destroyer with MK II or III rated over a shields II bar it beat only 5 times in 12 (0.3 fixed those).
On 2026-12-15 a capital's armour and guns began to combine as `CAPITAL_CORE` x 2√(armour x guns), which counts shields for
less on a capital, and at 0.3 a destroyer with MK II sat a point under a shields I bar on NORMAL whose trench run it loses
8 times in 12: halved to 0.15.

It is a constant per Mk because the damage-proportional term the plan began with (`AUTO_W x count x dmg / interval x HIT[level]`)
failed both fitting rules for every weight tried (0.25, 0.5, 1, 2, 4, 8; `npm run tune:autos` with `ROWS='^rr:'`, 24 seeds). Best
lowest Spearman 0.77 (tail 0.78, enforcers 0.77 at weights 2 and 4, over the 20 loadouts plus two extra turret rows), under the 0.8 floor,
and four pairwise breaches at every weight (a stock frigate with MK I, rated 49 to 63 because the frigate hull alone rates 48,
over a freighter or transport with MK III that beats it by 29 to 58 points in the tail fight). A damage term cannot tell them
apart: a light hull's turrets do a quarter of the damage, yet win more, because a light hull dodges. Constants per Mk, chosen
from `CANDIDATES` in `tools/autos/tune.ts` over the same fights (32 seeds, NORMAL):

| MK I / II / III | tail Spearman | enforcers Spearman | pairwise breaches |
|---|---|---|---|
| **10 / 30 / 50** | **0.915** | **0.825** | **0** |
| 10 / 25 / 40 | 0.893 | 0.801 | 0 |
| 15 / 35 / 55 | 0.911 | 0.823 | 0 |
| 5 / 20 / 40 | 0.894 | 0.777 | 0 |
| 10 / 40 / 60 | 0.913 | 0.804 | 1 |

`rating_rank` (tools/gate/test.ts) now has the five turret rows (frigate MK I, II, III, freighter MK III, transport MK III). With 12 seeds:
tail 0.905, enforcers 0.804 (the enforcers' figure is close to the 0.8 floor; with 4 seeds it falls to 0.79, which is noise).

**The ladder** (`purchaseLadder` in tools/gate/calibrate.ts): the existing chain is untouched; for every hull that fits the ring, a branch
off the guns rung adds `turrets 1`, `turrets 2`, `turrets 3`, then `turrets 3 + shields 1` to `3`. `npm run gates -- --audit` checks every
rung rated at or above a calibrated bar and costing up to 1.5 times the bar's rung (12 seeds of each of the gate's fights) and prints any
that win under 50%.

Calibration (the full `npm run gates`, `--audit`, `PACING_WRITE=1 test:pacing`, `story:snapshot`) is not part of this change's first commit:
`GATE_RUNGS` indexes the ladder, which has new rungs in it, so `bar_reachable` fails until it is regenerated.
