# Auto turrets: design (approved 2026-12-14)

**The ask (user):** "To help balance the freighter and larger ships, we can add auto turrets (which are upgrades that
cost)." Then, on the draft: "I do worry about auto turrets being OP, can we add autoturret levels, with the lower
levels being pretty poor at aiming, and the higher levels being expensive." Approved: "Yes, build them".

## Why

In the game's own fight sims (NORMAL difficulty):
- Frigates win 0 of 4 against a single tail fighter, and 0% of enforcer waves at every difficulty, because the
  frigate bot cannot hit fighters with its turrets.
- A stock transport wins 0 of 4.
- So the chapter gates sometimes want a destroyer, or a battlecruiser-class rating, where a player in a freighter or
  frigate should have a chance.

## Goals, non-goals, anti-goals

- **Goal:** a paid upgrade that lets transports, freighters and warships deal with small fast attackers.
- **Goal:** levels that matter: MK I aims poorly, MK III aims well and costs a lot.
- **Non-goal:** NPCs with auto turrets (not now).
- **Non-goal:** a first-person view from an auto turret (it has no gunner).
- **Anti-goal:** turrets that win fights on their own, make the fighter pointless, or cost the player standing by
  shooting traders and patrols without the trigger being pulled.

## Approaches considered

1. **A fifth system upgrade line, with the turrets in their own list on the ship** (picked). It gets purchase, price,
   resale, saves, co-op sync, story `upgrade` goals and the debug menu from the existing upgrade path, and keeps the
   turrets out of `Ship.mounts`, whose length means "warship" in about 45 places.
2. **A new gun you fit in a hardpoint.** Rejected: transports and freighters have only two LIGHT nose hardpoints, FLAK
   needs a MEDIUM one, and nose guns have no target selection.
3. **Only let warships fit FLAK for point defence (exists today).** Rejected: costs a main gun, does nothing for
   transports and freighters, and is not an upgrade that costs.

## What the player sees

- A fifth line in the shipyard's UPGRADES tab: **AUTO TURRETS**, MK I to MK III, sold where SHIELDS, ENGINES,
  THRUSTERS and BOOST are.
  - Transports and anything bigger. On a fighter or shuttle the row reads "TRANSPORT AND UP" and cannot be bought.
- Small ball turrets with twin barrels appear on the hull, aft of the cockpit. They swing round and fire by
  themselves. Cruisers and bigger get twice as many.
- **The levels are about aim:**

  | Level | Turrets (cruiser and up) | Aim | Swing speed | Rough hit rate on a fighter crossing at mid range |
  |---|---|---|---|---|
  | MK I | 1, aft and on top (2) | shoots where the target *is*, not where it is going; wobbles about 10 degrees | slow | about 1 shot in 6: mostly a deterrent, fine against slow bugs |
  | MK II | 2 (4) | leads the target halfway; wobbles about 5 degrees | medium | about 1 in 3 |
  | MK III | 2 (4), 20% more reach | leads the target fully; wobbles about 2 degrees | fast | about 1 in 2 |

- **Who they shoot:** only ships already fighting you or your friends, never anything else.
  - Pirates, story enemies and other non-lawful hostiles, but only once they are going after a pilot's ship or a
    pilot's wing. A pirate that is passing by or stalking is left alone, so turrets never start a fight.
  - Bugs and other fauna that can be hit.
  - Never traders, patrols or other lawful ships, even when standing is bad or they attack you (*my call*: firing
    back at the law only makes things worse; that stays the pilot's choice).
  - Never other pilots or their wings.
  - They hold fire when anything they may not shoot is in the line of fire, and their shots pass harmlessly through
    such ships anyway, so they can never cost standing.
  - They hold fire while docked, docking, boarding, warping, jumping, cloaked, silent, or in the tutorial.
- **Not overpowered.** They fix "can't hit fighters"; they don't win fights for you.
  - Short-range, flak-like single shots at about half the damage a crewed gun does, the same at every level. Better
    levels hit more often; they don't hit harder.
  - They prefer small craft and bugs, and only fire on capital ships at MK III, when nothing smaller is in reach.
  - Their hits make no hit-tick sound in the pilot's ears. They fire on the music grid like every other gun.

## Price: cheap to start, MK III expensive

The other upgrades cost 12%, 23% and 37% of the hull price. Turrets climb much steeper: **10%, 30% and 70%**, rounded
to 10 CR. Floor: each level costs at least its turrets' price as flak guns of that Mk (count x `gunPrice(W_FLAK, mk)`),
so a cheap transport's turrets are never a bargain.

| Hull (price) | MK I | MK II | MK III | All three |
|---|---|---|---|---|
| Transport (2,600) | 300 | 1,320 | 2,400 | 4,020 |
| Freighter (4,600) | 460 | 1,380 | 3,220 | 5,060 |
| Frigate (7,000) | 700 | 2,100 | 4,900 | 7,700 |
| Destroyer (14,000) | 1,400 | 4,200 | 9,800 | 15,400 |
| Cruiser (26,000) | 2,600 | 7,800 | 18,200 | 28,600 |

(*My call:* the approved draft said 310 for the transport's MK I; that was the old 12% ladder. On the 10% ladder the
flak floor gives 300.) Bigger hulls follow the formula. Selling a ship pays half back, as for every other upgrade.

## Balance targets (the build must meet these)

All rows on NORMAL. The tail rows use the real chapter 1 gate fight, `story-tail` (100 s), run through the gate
calibration's `runTrial`; tuning uses seeds 1-96 and is confirmed on seeds 1-32 (the calibration's) and 33-64.

| Check | Target |
|---|---|
| Frigate (stock) + MK I against the tail fight | wins at most 25% |
| Frigate + MK II against the tail fight | wins 30-65% |
| Frigate + MK III against the tail fight | wins 50-85% |
| Freighter + MK III against the tail fight | wins 20-50% |
| Freighter + SHIELDS III + MK III against the tail fight | wins at least 40% |
| Transport or freighter + MK III against the tail fight | wins at most 60% (keeps the fighter's early role) |
| Stock frigate + MK III against three fighters at once | wins at most 35%, median fight at least 25 s (a pack still beats a lone ship) |
| Upgraded frigate + MK III against the enforcer waves | measured; aim for at least 35%, about what an upgraded frigate scores against the enforcers' frigate alone (2026-12-14: 85% against 78% on NORMAL, accepted by the author: the turrets clear the fighter waves, which leaves that same duel) |
| Pilot frigate, and two pilot frigates, against an NPC destroyer | turrets deal at most 20% of the damage the ship's own battery does to the destroyer; destroyer hull left within 10 points of no turrets |

*Rulings after a check against the code (2026-12-14):*
- The earlier "freighter + MK III wins at least 40%" could not hold together with "frigate + MK III at most 80%":
  the freighter dies faster with the same turrets. Freighters get there with shields as well.
- "Frigate + MK III against three fighters wins 40-80% and lasts 40 s" was impossible both ways; it is now an
  upper bound, which also guards against turrets being overpowered.
- Win rates jump steeply once turrets kill fast enough, so the bands are a little wider, and MK III's edge over MK II
  comes mostly from lead, wobble and reach rather than fire rate.
- EASY, HARD and ACE are measured and reported, with no targets: on ACE fighters jink out of the aim, and on EASY
  MK I may pass 25%. Neither is retuned per difficulty.
- The fighter keeps its early role: checked in the gate calibration (deacon_price on EASY and NORMAL still picks
  fighter rungs) and by the existing determinism checks, not tuned here.

If a row is out of band, the turret numbers move, never prices or enemy stats. If the rows cannot all be met
together, the builder stops and reports.

## How it is built (decided)

- **Slot:** a 5th line in `Upgrades` (`U_TURRETS = 4`, shown as AUTO TURRETS). `cleanUpgrades` accepts saves with 3,
  4 or 5 lines (older saves get MK 0). `upgradeFits(cls, line)` keeps fighters and shuttles out, checked in
  `upgradeHull`, the menu and `setUpgrades` (which clamps, so saves, co-op, keep.ts imports and debug can't give a
  fighter turrets). `upgradePrice` and `upgradeResale` take the line.
- **Turrets:** their own `Ship.autos: Mount[]`, built and removed in `setUpgrades`; never in `Ship.mounts`.
- **One table** (`AUTO_LEVELS`) holds per level: count (light and warship / cruiser and up), lead fraction (0, 0.5,
  1), wobble (10, 5, 2 degrees), swing rate, reach, fire interval and damage. Numbers start from the targets above and
  are tuned in the sims.
- **Firing:** a new `updateAutos` reuses `updateMounts`' slew-and-fire code with its own target filter and arcs (not
  `mountHalf`, which caps lasers at 60 degrees). One bolt per shot with a new bolt kind `K_AUTO` (the next free
  `Bolt.k`) and its own colour appended to `BOLT_COLORS`. `K_AUTO` bolts can only damage valid auto targets; damage
  from them plays no hit tick and never counts a grudge; kills and bounty still go to the pilot.
- **Determinism:** a ship with no turrets draws no new random numbers and changes no order of operations, so every
  existing fight sim and gate test result stays identical. Wobble is drawn only when a turret fires.
- **Rendering:** a small ball turret model with twin barrels, its own size per class (transports' `TURRET_SIZE` is 0)
  and its own `mountPoints` cache key, posed with the hull, drawn in the chase view and from the helm (aft of it).
- **Capital ships** means `length >= CAPITAL_LEN` (destroyer and up), so an enemy frigate or freighter counts as
  small and is shot at every level.
- **Co-op:** the host decides every shot; guests learn the level through the existing pilot sync and aim their copies
  for looks. `mirrorBolt` routes `K_AUTO` shots to the nearest auto turret, not to a mount. `PROTOCOL` goes up by one.
- **HUD and menus:** the UPGRADES row shows turrets, damage, reach and an aim word (POOR, FAIR, SHARP). BOOST becomes
  an explicit case in `drawUpgrades` first. The HUD weapons list gains an "AUTO MK II" line.
- **Rating:** a turret term, weighted by each level's measured hit rate, with the weight fitted from the sims (not
  guessed). `firepower()` (which pirates use to decide whether to flee) stays as it is. Level 0 adds exactly 0, so every existing rating stays unchanged.
- **Gates:** turret rungs join the calibration ladder (a branch after `guns` for eligible hulls), the gates are fully
  recalibrated, and an over-bar audit checks that no cheap turret ship rated over a bar loses that gate's fights.
- **Order:** builds on the story branch (it needs the hive_descent gate); ships after the story work, as its own
  deploy, with its own full recalibration.

## Left to the builder

Turret placements per hull, the exact model, colours, the sound, the tuned numbers in `AUTO_LEVELS` and the rating
weight (all within the targets above), test names, and the HUD wording beyond what is fixed here.
