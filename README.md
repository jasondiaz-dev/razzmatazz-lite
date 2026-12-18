# Razzmatazz

A browser-based 2.5D pixel-art space game set in five large sectors of the Razzmatazz universe, linked by jump gates and crossed with a warp drive. Ships follow the original game's size ladder, from a 20-unit fighter to a 960-unit dreadnought with eight turrets, and you can fly any of them from the cockpit or the bridge. You play Razz, a small-time courier woken one morning by an estate attorney's call: Razz's estranged uncle, Corwin Vann, is dead, and what he left behind starts a branching five-chapter story ("The Inheritance") whose missions can fail and whose choices change where it goes and how it ends. Between its beats you trade between race-owned stations and planet-side ports, take contracts, mine asteroids and upgrade to bigger hulls. You dock and land through animated approaches, walk the port in a Privateer-style scene, and can board a warship whose shields are down and fight through her decks. Barkeeps pass on side jobs, derelict hulls drift in the dark waiting to be boarded and stripped, merchants call for help, and a journal keeps track of all of it. Nebulae jam missile locks.

TypeScript and HTML Canvas only: no 3D engine and no WebGL.

## Run it

Install dependencies and start the development server (http://localhost:5181):

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

Type-check only:

```bash
npm run typecheck
```

## Controls

| Action                          | Key(s)                             |
|---------------------------------|------------------------------------|
| Thrust / reverse                | W / S                              |
| Turn                            | A / D                              |
| Boost                           | Shift                              |
| Barrel roll left / right        | A A / D D (quick double tap)       |
| Fast 180                        | W W S (quick taps)                 |
| Reverse kick                    | S S (quick double tap)             |
| Jink and flares                 | A D A / D A D (quick taps)         |
| Aim                             | Mouse                              |
| Fire lasers                     | Left mouse / Space (inside the gun arc) |
| Select a target (details panel) | Right mouse                        |
| Fire homing missile             | Middle mouse / F (needs a lock)    |
| Use the ship's race special     | Z (hold it to charge the Ossar mass driver) |
| Talk (story comms) / dock       | Enter (slow down near a station)   |
| Land on a planet                | Enter (slowly, over a planet port) |
| Board a warship                 | Enter (close and slow, shields down) |
| In a session: join a friend's warship crew | Enter (close alongside, slow) |
| As a gunner: aim / fire / missiles / launch | Mouse / left mouse / F / Enter |
| Jump through a gate             | Enter (slowly, inside the ring)    |
| Gate menu: select / jump / exit | W S (or 1-4) / Enter / Esc         |
| Sector map and warp drive       | M, then W S or click / Enter       |
| Journal (story, contracts, jobs) | J, then W S / T track / X give up |
| Reply to a contact              | 1-3, or W S + Enter                |
| New game opening: next / skip   | Enter or click / Esc               |
| Opening: pick Razz's ship       | A D or 1-3, Enter (or click)       |
| Menus, replies, comms           | Mouse: click rows and buttons      |
| In port: go through a door      | Click it, or 1-6 (A D + Enter)     |
| In port: switch service tabs    | Q / E (or 1-5)                     |
| In port: select / buy / sell    | W S / D / A (Shift = x10)          |
| In port: repair / refuel        | Enter / F on the REPAIR tab        |
| In port: back / launch          | Esc                                |
| Aboard: move / sprint           | W A S D / Shift                    |
| Aboard: aim / fire              | Mouse / left mouse (or Space)      |
| Aboard: use, hack, leave        | E                                  |
| Aboard: hack sequence           | Arrow keys or W A S D (or click)   |
| View: top / iso / 3rd / cockpit | 1 / 2 / 3 / 4                      |
| Cycle views                     | C                                  |
| Rotate view                     | Q / E                              |
| Zoom (in past 3rd: cockpit)     | Mouse wheel                        |
| Help                            | H                                  |
| Toggle outlines                 | O                                  |
| Sound on / off, volume          | N, - / =                           |
| Sharp or pixel text             | F2                                 |
| Debug stats                     | F3                                 |
| Pause menu (resume, save, load, options, quit) | Esc in flight                 |
| Pause (no menu)                 | P                                  |
| Music on / off                  | B                                  |
| In a session: a line of chat    | T, type, Enter (Esc drops it)      |

## Game systems

### Title, saving and loading

The game opens on its titles. After the first key or click (browsers only start sound then), the title music builds for two bars over a neon horizon whose grid scrolls one line per beat, and RAZZMATAZZ flies in from the right across the last beat of the build, landing exactly on the drop with a flash, a shockwave and the colours splitting; it then pulses on every kick. Stars stream out from behind the sun, and from the drop on, ships appear one at a time on the beat (on the downbeat of every other bar, a random race and class): each swooshes in big from above and curves gently in toward the sun, its nose angled into the distance along its path (turning as it arcs), banked a little into the turn, and flies on and on, shrinking until it is a pinpoint far away in the sun, leaving a glowing magenta-to-cyan trail that fades slowly and is gone as the next one appears. The menu slides in an item a beat: CONTINUE (the newest save, with its chapter, hull, credits and sector), NEW GAME, LOAD GAME and OPTIONS (sound and music volume, sharp or pixel text, ship outlines). Starting a game leaves on the next bar line as the music crosses into the next song: a new game opens in Razz's cabin (see The Inheritance), a saved one goes straight back to flight.

Esc in flight opens the pause menu: resume, save to one of three slots, load, options, or quit to the titles (which play again on the beat). The game also autosaves whenever you dock or arrive in a sector. A save keeps what is yours: your hull and its damage, credits, kills, standing with every race, cargo and what it cost you, fuel, the open jump routes, your contracts and side jobs, the wrecks you have found and stripped, the story (its beat, the flags your choices have set, any mission clock and the record of what you have done), the sector and where you were. Escort and distress contracts are not kept (their ships only exist while they fly), and loading replays the current story beat from its start, with what was left on its clock (never less than half a minute). Saves from before the story branched load at the same point of the new one. Saves live in the browser's local storage.


### Multiplayer

Up to four pilots fly in one sector together: one hosts, the others join with a six-character code. It is a sandbox (no story, every jump route open), and nothing stops space for one pilot's menu.

- **Host:** MULTIPLAYER, HOST GAME, type a pilot name, pick a ship (A/D), NEW SESSION. The lobby shows the code to read out and the pilots as they arrive; LAUNCH starts the session for everyone. Friends can also join after launch and drop in beside the host.
- **Join:** MULTIPLAYER, JOIN GAME, type (or paste) the code, a name, pick a ship, CONNECT. You wait in the lobby until the host launches.
- **In flight:** friends show under their names in their own colours, on the minimap too. You fly, fight, mine, pick things up, warp and die on your own; kills, bounties, salvage and standing go to the pilot who earned them, and pilots cannot hurt each other. Everyone's music runs on the host's beat, so shots land on the hi-hats for all. Esc opens a menu over the game without stopping it, with LEAVE SESSION (a guest) or SAVE GAME and CLOSE SESSION (the host; closing ends it for everyone). The host's game keeps running while its tab is in the background. T opens a line of chat: Enter sends it to everyone's feed in your colour.
- **Ports:** every pilot docks and lands for themselves (Enter at a station or a planet, as in single player) and has the whole port: market, shipyard, outfitter, contracts, repairs and fuel, the bar and its side jobs. Money, cargo, guns, armory, standing and contracts are each pilot's own; the shelves are shared, so a friend's purchase is gone from yours. In port a pilot is safe, and the others see the ship set down on the pad (or dive out of sight to a planet). Contracts and side jobs belong to the pilot who took them, with their own journal, waypoint and progress; anyone in the party may do the work, and the owner is paid.
- **Gates:** the host takes the party through. A guest in the ring reads "THE HOST TAKES THE PARTY THROUGH"; when the host jumps, everyone goes, wherever they are: a pilot in port is warned and launched while the gate charges, and all arrive together out of the far gate with everything they had.
- **Saving:** the host's SAVE GAME (three slots) writes the whole session: the world and every pilot in it, by name, with their ship, damage, guns, armory, credits, cargo, standing, contracts and side jobs, and where they were. It autosaves too, when anyone docks, when the party arrives in a sector and when the session closes. HOST GAME then offers LOAD SESSION beside NEW SESSION, listing each saved session with its sector, its pilots and the date; loading one hosts it again under a new code, and a friend who joins under the name they had gets their pilot back where they left it (anyone else starts fresh, and friends who have not come back yet stay in the save). The same goes for a friend who drops out and joins again while the session runs. Session saves have slots of their own: single-player saves and CONTINUE are never touched. Guests keep no save.
- **Crewing a friend's warship:** fly a smaller ship close alongside a friend's frigate or bigger, matching her speed, and the prompt reads ENTER - JOIN <NAME>'S CREW. Enter stows your ship aboard her (it is out of space, as it was, until you launch) and seats you as a gunner. The owner keeps the helm: they fly her and fire the forward guns (the spinal rail, anything on the centreline, anything that bears within 45 degrees of the bow) and every gun no gunner has. Gunners' seats: a frigate has 1, a destroyer and a cruiser 2, a battlecruiser and a dreadnought 3, filled in the order PORT BATTERY (the guns on her left side), STARBOARD BATTERY, POINT DEFENCE AND LAUNCHERS (flak and missiles); a ship only has seats for batteries she has guns in, so a destroyer's stern launcher stays with the helm and a carrier, all flak and launchers, seats one. A gunner aims their battery with their own mouse inside each mount's arc and fires on their own trigger, on the hi-hats like every gun; the launchers fire at the gunner's own lock on F. Your view rides her, the ship panel shows her hull and shields, your seat and the crew are listed top left with each of your mounts' reload, and each mount's arc is drawn from its turret as dotted lines (orange while the cursor is outside it) with a line along the barrel that grows as it reloads. The owner sees YOUR CREW with the names at each seat. A kill, its bounty and the standing it earns go to the gunner whose shot it was. Enter (or LAUNCH on the Esc menu) puts your ship back off her beam, at her speed; when one gunner leaves, those behind move up a seat. The crew ride along when she warps and when the party jumps. They are launched automatically, each in their own ship, when she docks, lands or boards, when her owner changes hulls or leaves the session; if she is destroyed they are thrown clear in their own ships with shields down and scorched hulls. A saved session does not keep seats: it puts each gunner back in their own ship beside her. It works for anyone's warship (a guest's with the host at her guns too); the debug wingman's cannot be crewed.
- **Boarding together:** any pilot, host or guest, boards a ship as in single player (Enter alongside a warship with her shields down, or a wreck), and anyone else who boards the same ship joins the same interior at the same airlock: one deck, one crew, the same doors, lockers and pickups, up to the four pilots a session holds. Each boarder has their own figure in their pilot's colour under their name, their own camera, health and suit, and their own hacking panel. The crew go for the nearest boarder they can see, or the one who just shot them, and hear a shot from any of them. Space does not stop:
  - While a boarding tube is on her the ship is grappled: her engines are dead and she drifts with the boarders' ships latched to her flanks. Her turrets keep firing at whoever is outside until the party wrecks her fire control (which, like every system wrecked aboard, counts at once out in space). They cannot bear on the ships latched to her own hull, but her escorts and any other raider can shoot those, so friends outside have something to defend. Pilots in space see <NAME> IS ABOARD <SHIP> over her, flashing with SHIP UNDER FIRE while that boarder's ship is being hit; the boarder sees their own ship's hull and shields under the party list (names and health, top left).
  - If a boarder's latched ship is destroyed they are stranded (everyone is told): they carry on aboard, and the airlock then offers an escape pod, which drops them where a lost ship is recovered (their last dock) in a sound ship, at the usual price of a lost ship (a tenth of their credits and the cargo), keeping what they looted.
  - With a party aboard she cannot be destroyed from outside: her hull holds at 1 until they are off. The reactor is another matter.
  - Credits on the deck go to whoever walks over them, a medkit to the first hurt boarder to reach it, a cargo pod's goods to whoever opens it, a kill to whoever's shot it was. Each boarder takes their own loot off with them.
  - Any boarder may hack the bridge console once the bridge is clear. She strikes her colours there and then; the prize money is split evenly among the boarders on their feet, the capture counts for the one who took the bridge, and once the party has left any pilot alongside may take her helm (first to press Enter).
  - A breached reactor starts the countdown for everyone aboard and in space (pilots outside are told to stand clear). Anyone still aboard at zero is lost with their ship, as if shot down, and comes back at their last dock; she blows up a moment later, the kill going to the boarder who breached her.
  - A boarder who dies aboard is lost the same way; the others carry on. The last one out closes the interior, and boarding her again finds a fresh crew, as in single player.
  - T still opens chat aboard and Esc the session menu (when no hacking panel is up); the world's messages and friends' chat show on the boarder's feed.

The host's browser is the server and players connect to it directly (WebRTC), so they see each other's IP addresses. A small signaling service turns the code into a connection: the dev server has one built in (`/__signal`), which is enough for two browsers that can both reach it; play over the internet needs the deployed one (`tools/signal`, `VITE_SIGNAL_URL`). For testing on one machine, open two tabs with `?net=local`: they talk over a BroadcastChannel with no network at all.

### Sectors and jump gates

Five sectors, each with its own sun, skybox, planets, nebulae, asteroid fields, stations and traffic: Origin Reach (threat 0, Helios home space and the hub), Ember Reach (threat 1, Ossar forges and Morvak salvage yards), Azure Spur (threat 2, Kaelos, Nadir and Dreyne ocean worlds), Cinder Veil (threat 3, a Thyren bastion and Ixara mines) and The Maw (threat 4, a black hole, a Vex garrison and no law). Threat sets pirate pressure: how many raiders spawn, how often they raid and how big their hulls are (up to battlecruisers).

Each sector has one jump gate, the original game's JumpGateRing standing upright across the flight plane. Origin Reach's gate is a hub linking the other four; theirs lead back to Origin Reach. Fly slowly (below 90) into the ring and press Enter; at the hub a route menu lists each sector with its threat level. Routes open as the story advances (Ember Reach in chapter 2, Azure Spur in chapter 4, Cinder Veil and The Maw in chapter 5), and a locked route says which chapter opens it. The drive charges for 2.2 seconds while the gate holds the ship in the ring, then a warp tunnel and a white-out cover the sector swap and a title card names the new sector. Being destroyed while the drive charges cancels the jump.

You keep your ship, credits, cargo, standing, contracts and story progress between sectors. Escort contracts fail if you jump away from the freighter. If you are destroyed you recover at the last station you docked at in that sector, or at its gate.

Each sector is 16,384 units across, with planets, stations and the gate thousands of units apart. M opens the sector map, which is also the nav computer (space stands still while it is open). It is a chart of the whole sector: nebula clouds, planets as discs with their names and ports, asteroid fields, every station as an icon for its type in its owners' colour, the jump gate, wrecks sensors have found, ships as blips, and you as a blinking arrow with a grid reference. A gold dashed line runs to the story objective and a cyan one to the tracked job. Beside it are the destinations with distance and fuel cost; pick one from the list, by clicking it on the chart, or click empty space for a point in the open, and the panel says what it is, the bearing, the fuel needed and either WARP or why the drive cannot jump there.

The sector's edge is a barrier. Come within a few hundred units and a patch of glowing grid shows on it near you (on the wall itself, or, seen from above, on the plane beyond the edge), brighter the closer you get; hit it and a ring of light runs out across the grid from where you struck. It pushes you back and nothing gets past it.

The warp drive (the original game's WarpSystem) crosses a sector quickly, at a price. Pick a destination on the map (M) and the drive swings the ship onto the bearing, charges for 2.6 seconds on a fighter up to 6.2 on a dreadnought, runs the ship up along her course with the stars streaming past (seen from above they stream astern along her course; seen from behind they open out of the point she is flying at), jumps in a flash and drops out just short of the destination still carrying speed. Every jump burns fuel from the tank (one unit per 3,200 units of distance; a hull carries six units plus one per class, shown on the HUD), and the drive has to cool afterwards (18 seconds, plus 3 per hull class). A hostile ship within about 2,600 units mass-locks the drive, and any hit while it is charging collapses the field. Any base refills the tank at its fuel price (REPAIR tab, F).

### Races and ships

All nine races of the original game (Helios, Nadir, Vex, Ossar, Thyren, Kaelos, Morvak, Dreyne, Ixara), each with its five factions, and the ten hull classes from fighter to dreadnought, each with its own handling, hull, shields, guns, missiles and cargo. Ships of every race fly the sectors as merchants hauling between stations, patrols guarding them, and pirates preying on both.

Hull sizes follow the original game's ladder (its model scale spans 48x, fighter to dreadnought): a fighter is 20 units long, a freighter 56, a frigate 90, a destroyer 150, a cruiser 250, a battlecruiser 400, a carrier 640 and a dreadnought 960. Stations and the jump gate are sized to match: the shipyards are big enough to build a dreadnought, and its hull fits through a gate ring. Handling follows its weight curve:

| Hull          | Cruise speed | Time to cruise | 90-degree turn |
|---------------|--------------|----------------|----------------|
| Fighter       | 135          | 2.5 s          | 0.6 s          |
| Freighter     | 65           | 5 s            | 2.4 s          |
| Frigate       | 90           | 4 s            | 1.8 s          |
| Destroyer     | 58           | 9 s            | 3.5 s          |
| Cruiser       | 42           | 14 s           | 6 s            |
| Battlecruiser | 32           | 20 s           | 9 s            |
| Carrier       | 24           | 27 s           | 12.5 s         |
| Dreadnought   | 18           | 38 s           | 17 s           |

### Weapons and outfitting

Weapons are modular, as in the original (slimmed down to six guns in three tiers). Every hull has hardpoints: a light hull two in the nose (fixed guns that bear within the nose arc), a warship its battery's turret mounts, which are light, medium or heavy, plus a spinal mount on a battlecruiser or dreadnought. A gun fits a hardpoint its size or bigger; the rail fits only the spinal mount, and the spinal mount takes only the rail.

| Gun | Hardpoint | Character |
|-----|-----------|-----------|
| Laser | Light | Quick and accurate, light hits |
| Cannon | Light | Slow, heavy shells |
| Flak | Medium | A short-range shotgun; turrets use it against fighters and missiles |
| Missile | Medium | Homing; fires only with a lock |
| Plasma | Heavy | A big slow bolt that pierces shields |
| Rail | Spinal | One devastating slug; aim it with the ship |

Each comes as Mk I, II or III: the higher Mk hits harder (30% and 60%) for the same handling and costs a good deal more.

Every gun also has a firing arc, how far it swings either side of its hardpoint's bearing: a laser 60 degrees, a cannon 40, plasma 35, flak 110, a launcher 120, and the rail 4 (aim it with the ship). On a warship a turret's arc is the narrower of its gun's and its mount's, so a heavy gun on a broadside mount covers only that broadside. In the nose of a light hull the laser keeps the hull's own arc and a cannon bears two thirds as far.

Besides what is fitted you can carry six spare guns in the armory. Destroyed enemies sometimes leave a weapon crate (an olive case with red bands, blinking so you can find it): a warship about one time in three, a capital ship one in two, a boss always, a fighter more rarely. It holds one of her own guns, its Mk better the more dangerous the sector. Fly over it to stow the gun in the armory (with the armory full it is scrapped for a quarter of its price).

In port the OUTFIT tab lists your hardpoints on the left and, on the right, what the port sells that fits the chosen hardpoint (a trading post basic guns, a military outpost or shipyard everything, a research station plasma and rails, the pirate den the heavy stuff at black-market Mk III), then the spares in your armory. A/D picks the hardpoint and W/S a gun; everything is also a button.

- ENTER on a gun for sale buys and fits it, the old gun sold back at half price (the button shows the difference). G buys it as a spare into the armory instead.
- ENTER on a spare fits it, and the gun it replaces goes into the armory. DEL sells the spare at half price.
- U upgrades the fitted gun to the next Mk for the difference in price, if the port sells that Mk.
- R moves the fitted gun into the armory and X sells it, either way leaving the hardpoint empty.

A new hull comes with its class's standard guns, and the guns on the old one go towards it at half price; the armory comes with you. Fittings and the armory are kept in saved games. Every gun, whatever it is, fires on the music's hi-hats.

### Warships and combat

Light hulls fire their fixed guns toward the cursor, but only within an arc off the nose (about 29 degrees either side on a fighter, 34 on a shuttle, 43 on a transport, 60 on a freighter): two dotted lines show its edges, turning orange when the cursor is outside them, and the guns then fire along the nearer edge. Those are the lasers' arcs; a cannon bears two thirds as far, and with one of each fitted a fainter, sparser pair of lines shows the cannon's. To shoot at something abeam or astern you turn the ship. From the frigate up, warships carry turret batteries ported from the original game's hardpoint layouts: three mounts on a frigate up to eight on a dreadnought, each with its own weapon and firing arc, so a port turret never fires through its own hull; the gun narrows the arc further (see Weapons and outfitting). Lasers are fast and light, cannons steady, flak is short-range point defence, plasma is a slow shield-breaker, the battlecruiser's and dreadnought's spinal rail gun fires one heavy slug straight off the bow, and launchers fire homing missiles. Part of each plasma, cannon or rail hit goes straight through shields. The turrets sit on the hull's top surface and turn toward their targets, and the bigger the hull the further they reach (half again as far on a dreadnought).

Light hulls (fighter to freighter) can fly evasive maneuvers, called with quick taps on the flight keys (holding a key to steer or thrust never calls one). Each burns some of the boost meter, takes half a second or so (longer on heavier hulls), and the stick goes light while it runs:

- **Barrel roll** (A A or D D): a full roll with a hard sideways dodge; shots pass through the ship through the middle of it.
- **Fast 180** (W W S): a half loop that brings the nose round in a moment, keeping most of the speed, so the ship heads back the way it came; shots pass through over the top.
- **Reverse kick** (S S): a burst of the retros straight back, out of the line of fire ahead.
- **Jink** (A D A or D A D): a quick weave that throws out flares twice; each missile locked on the ship has a four-in-five chance of losing its track. The flares take a few seconds to reload.

Warships are too heavy for any of them.

Flying a warship, the main battery follows the cursor and fires on the trigger, flak defends the ship on its own, and launchers fire at the locked target (F or middle mouse). Carriers launch a wing of up to four fighters when a fight starts, yours included. Capital hulls are solid to smaller craft and shove asteroids aside, and a dying capital goes up in a chain of secondary blasts.

Health and shield bars float over the locked target, ships you have hit, anything hunting you, and story ships. While your own shields are down the screen's borders glow red, fading inward and throbbing every other beat, until they come back.

### Race specials

Every race builds one device into its ships, and a ship has her race's, so a captured ship of another race brings that race's with her. **Z** uses it, in flight (not docked, landed, boarding, warping or jumping). The full design is in [docs/specials.md](docs/specials.md); every number is in one table, `SPECIALS` in `src/game/specials.ts`.

| Race | Special | What it does | Lasts | Recharge |
|---|---|---|---|---|
| Helios | SOLAR VEIL | Cloak: AI ships lose you, missile locks break, missiles lose their track. Your shots still show, and a heat shimmer within 160 units | 10 s | 45 s |
| Nadir | NULL PULSE | Every other ship within 650 units loses its shields and cannot recharge them for 5 s; missiles in the blast fizzle | at once | 40 s |
| Ossar | MASS DRIVER | Hold Z for 0.8 s (letting go early cancels): a slug along the nose hits the first ship within 3,000 units for 180 + 60 a hull class, half of it through shields | 0.8 s charge | 25 s |
| Dreyne | GILDED AEGIS | Shields full at once, plus 25% that bleeds away over 5 s | at once | 30 s |
| Vex | AMBUSH LUNGE | Blink 500 units ahead (never into a hull, rock, station or gate post), then double gun damage for 3 s | at once | 20 s |
| Thyren | LEECH SPORES | Six seekers latch on to up to three hostiles within 900 units and drain 8 hull a second each, through shields; half of it mends you | 6 s | 35 s |
| Kaelos | PRISM WARD | Bolts that hit you go back at whoever fired them, with their damage (missiles and the mass driver get through) | 4 s | 30 s |
| Morvak | SALVAGE HARPOON | Tethers the selected ship, or the nearest hostile in a 30-degree cone ahead, within 1,200 units: her top speed drops 70% and the lighter of the two ships is reeled toward the heavier | 6 s | 30 s |
| Ixara | SWARM CALL | Three drone fighters (five from a frigate up) fight your selected ship, else the nearest hostile, until their time is up or you dock or jump | 25 s | 60 s |

The ship panel has a line for it: `Z` and its name, then a bar that drains while it is in use and fills as it recharges (the recharge starts when the special is over), then `READY`, which flashes in on the beat after it comes back. The shipyard names each maker's special under its hulls, and the target panel names the selected ship's. Nothing a pilot's special does touches another pilot's ship.

NPC ships use theirs too, at one and a half times the recharge, and only frigates and larger carry the mass driver, the null pulse and the swarm. There is always a tell first: a ring closing on the ship, a glow and a line from her (`OSSAR FRIGATE: MASS DRIVER CHARGING`), six tenths of a second before it goes off (the mass driver's own charge, for that one, during which she holds her nose still, so the line of fire can be read and left). A cloaked ship that is not of your party is off the minimap, the map and the target panel, and cannot be selected or locked; a cloaked friend is drawn as a faint ghost. Flares from a jink shake off leech spores that are still in flight, as they do missiles.

In a session the host runs every special. Z travels in a guest's controls; what a special shows and sounds like goes to every guest as one small `fx` event (`Specials.show` draws it, on the host and on every mirror alike); each ship's snapshot says whether her special is in use or charging, and a guest's own says how its recharge stands; drones are ordinary ships.

### Targeting and missiles

Right-click a ship to select it: cyan corner marks frame it and a panel under the top-right stats shows its name, race and role, hull and shield bars, class and length, speed, armament, your standing with its owners, range, any systems boarders have knocked out, and the state of the missile lock. Right-click empty space to clear the selection.

Missiles need a lock, and a lock takes time. The fire-control computer works on the selected ship if it is hostile and in reach (otherwise on the hostile nearest the cursor): brackets close in on it while the lock builds and turn red with LOCK when it holds, 1.2 seconds on a capital ship up to 2.6 on a fighter. Changing target starts over. The middle mouse button (or F) fires only with a completed lock. Nebulae still jam it.

### Docking, landing and ports

Docking is flown by an autopilot you can watch. Near a station (below speed 70) press Enter: a small ship glides in over the station, lines up with a pad on its upper hull between blinking beacons, settles onto it and is clamped; a capital ship comes alongside and is moored with tethers. Leaving plays it in reverse: lift off (or cast off) and fly clear. Nobody can shoot at you while the autopilot has the ship.

Planets are worlds: the rocky ones are 900 to 1,500 units in radius and the gas giants over 1,600, hanging below the flight plane, so one fills the view as you fly over it. Each sector is laid out like a small solar system, with three worlds (and in Origin Reach a moon) several thousand units apart rather than a crowd of them. Seven have surface ports (Vellara Prime and Korrex IV in Origin Reach, Sahrn Expanse, Thalassa, New Halcyon, Redoubt and Ashport in the others; the nav computer marks them PORT and drops you inside the landing zone). Fly slowly over one and press Enter to land: the ship lines up, noses over and dives along her own course all the way down to the surface, trailing re-entry flame, while the chase camera tips down to look where she is going and the haze closes in. Lifting off is the same climb in reverse, nose high. A port works like a station (market, contracts, repairs, some with a shipyard), with its own prices, and merchants fly to and from it.

Stations are drawn at 4.5 world units per texel, so a trading post is more than a thousand units across; one that keeps a planet company stands off to its side. The sensor array, whose thin spires broke up into blocky columns up close at that size, is voxelized at twice the resolution and drawn at half the scale (2.25 units per texel), the same size in the world.

In port you stand in a Privateer-style scene instead of a menu: a station concourse built in its owners' style (gold-trimmed Helios halls, Vex chitin ribs, Ixara honeycomb and so on, with props for the station's trade: stalls, armoury racks, lab benches, hull sections on cradles, pipes and ore carts) under a window onto space, or a planet-side landing field under that world's sky (cities, smokestacks, dunes, seas) with buildings in the owners' architecture. People of the local race walk past, loaders haul crates, a drone hovers, craft cross the window or the sky, and animals wander the planet-side fields. Your own ship is parked in the bay or on the pad. Click a door (or press its number) to go in.

Every door leads into a room of its own, in the same port's architecture and character (a pirate den's bar is grimier than a trading post's; on a planet the door stands ajar onto the landscape): the bar with its barkeep behind a long counter under shelves of glowing bottles, the market with a ticking price board, racks of goods and the trader at the counter, the mission room with a board of notices and wanted posters strung together and an agent at a desk, the repair bay with your ship up on a lift, a crane overhead and a mechanic at the diagnostic rig, and the shipyard office looking out on a hull under construction. In the bar the barkeep starts talking as you walk in; in the others click the keeper (or press Enter) to do business and the door (or Esc) to step back out. The service tabs still let you move between desks without walking round.

The people in the rooms are drawn at their own size, about fifty pixels tall, each species with its own head and build: Helios with sun-bleached hair and a gold circlet, visored Nadir, Vex with antennae, mandibles and a second pair of arms folded at the waist, stone-grey Ossar with a brass-ringed beard, Thyren with swaying tendrils and lit eyes, crystal-headed Kaelos, hooded Morvak behind two goggle lenses, Dreyne with high dressed hair and a monocle, and white-domed Ixara with a band of teal light. Clothes follow the job (the barkeep's waistcoat and apron, the trader's long coat and sash, a buttoned uniform, overalls and a hard hat, a high-visibility vest, body armour, a flight suit), the keepers work with their hands (polishing a glass, tapping down a slate, turning a spanner, pointing something out), look about and blink, customers stand at the counters or sit at the bar with their backs to you, and now and then someone walks through.

- MARKET, SHIPYARD, OUTFIT and CONTRACTS open the quartermaster's panels.
- REPAIR is the repair bay. Repairs are no longer free: 1.5 credits per hull point (1 at a military outpost), and with too few credits the yard patches what you can afford. Shields recharge free while docked.
- BAR is a conversation with the barkeep of that race: ask what is worth hauling (a tip worked out from the sector's live prices), whether there is trouble (the threat level, raiders on the scopes right now, and where the pirate den lies), what they have heard (their people's gossip, and spacers' advice that is true of the game), or stand the house a round (25 credits, +2 standing, once a visit). In some bars (about one in three, always the same ones) a duo of helmeted robot musicians, one gold, one chrome, plays a set from a DJ booth in the corner, nodding on every beat. They never say a word.
- LAUNCH takes you back out.

If a story contact calls while you are in port, the conversation plays out over the scene.

### Boarding

A hostile warship (frigate and up) can be boarded while her shields are down. A warship's collapsed shields take eight seconds to restart, and the feed calls it out when your fire brings them down. Get within about 90 units of her hull at a matching speed and press Enter: the autopilot brings you alongside her flank, a boarding tube cuts in, and the game switches to the inside of the ship while space stands still (in single player; in a session space runs on and friends can board with you: see Multiplayer).

Each ship's deck is laid out inside her own hull: the top-down outline of her voxel model, scaled onto the tile grid, so the deck is the shape of the ship you saw outside (and the minimap shows that silhouette). A keel corridor runs from the engine room at the stern to the bridge at the bow, side corridors run out to the flanks (the airlock at the end of one), and the space left over becomes the reactor, shield generator, fire control, crew quarters, cargo and an armoury, more of them and better crewed the bigger the hull. Hulls too slim to walk are thickened along the keel; thin fins and struts show as low plating you cannot walk on. Derelicts use the same hulls. You walk it on foot (W A S D, aim with the mouse, left button to fire, E to use things) with a health bar and a recharging suit shield, against guards, heavies and bridge officers who patrol, hear shots, hunt you by line of sight and telegraph their fire (never from off screen, and only within eleven tiles). The crew are drawn at twice the deck's resolution with big readable heads for each race (crested Helios, visored Nadir, Vex antennae and amber eyes, stone Ossar, Thyren tendrils, Kaelos crystal, hooded and goggled Morvak, Dreyne monocles and coats, domed Ixara), guards with rifles, heavies bulkier with bigger guns, officers with pistols, shoulder pads and capes, all walking on an eight-frame cycle.

The view is a fixed two screen pixels per voxel on every ship; past her hull you see open space and the stars, and her plating has a lit rim and ports along it. The decks are lit from one side, so walls, machines and furniture throw dithered shadows, each room has a pool of light, and the reactor, the shield emitter, consoles and door lamps glow onto what stands near them. Each kind of room has its own floor (grating and cable trenches in the engine room, containment rings round the reactor, a range grid in fire control, loading bays in the hold, rugs in the quarters) and each race furnishes its ships its own way (Helios braziers and sun standards, Vex resin sacs and brood comb, Ossar anvils and steam valves, Morvak junk piles and tarps, Dreyne strongboxes and velvet seats, and so on).

- Locked doors (the bridge and the reactor always, others at random) are hacked: press E, then enter the arrow sequence before the timer runs out. A failed hack trips the alarm.
- Shoot a system's machinery to destroy it. ENGINES leave her dead in space, SHIELDS never come back, WEAPONS silence her turrets and her fighter bays.
- Destroying the REACTOR starts a countdown: reach the airlock before it ends. She blows up a few seconds after you cast off.
- Clear the BRIDGE and hack the command console to capture her: she strikes her colours, the prize money is a fifth of her hull price, and it counts as a kill for bounties and the story.
- A captured ship is yours to fly. Back in your own ship, pull alongside her (within about 90 units, at a matching speed) and press Enter to take command. The prompt shows what your old hull fetches. Her prize crew patches her systems and restarts her shields, but her hull stays as the fight left it, and she keeps the guns she carried. Your old ship is towed off and sold at trade-in (60%), her guns going into the armory where there is room and sold otherwise; cargo her hold cannot take is sold at what you paid for it. A prize whose reactor is counting down cannot be taken.
- Lockers spill credit chips (and sometimes a medkit) onto the floor, downed crew drop credits and now and then a medkit, and some rooms have medkits lying about. Walk over credits to pick them up (they drift to you once they land); a medkit heals only if you are hurt, otherwise it stays where it is.
- E at the airlock leaves at any time; what you did stays done, and you can board her again.

Dying aboard loses the ship like dying in space.

### Journal, tracking and escorts

J opens the journal (in flight or in port; space stands still while it is open). It lists the story objective (with the time left, if the mission has a clock, and a short record of what Razz has decided and how the missions went), your station contracts (three at most) and your side jobs (three at most, plus any distress call), each with its progress and reward. Select one to read what to do, where it is from here ("2.4K NORTH-EAST: KESTREL HAVEN", or which sector it is in) and what state it is in. TRACK puts the HUD's second waypoint on it: a cyan diamond or edge arrow with the distance, a cyan line under the story objective, a blinking mark on the minimap and a JOB entry at the top of the nav computer, next to the story's gold one. The newest job is tracked automatically. GIVE UP drops a job for a small loss of standing.

An escorted freighter no longer leaves without you. She holds just clear of the station until you come within 700 units, says so when she gets under way, and stops to wait if you fall more than 2,200 behind. Her health bar is always shown, she is armoured for the run (nearly twice a normal freighter's hull and shields), and nothing else raids the convoy while it is under way. Raiders ambush it once on a short run and twice on one longer than 7,000 units, and the ambush is sized to the sector and to what you fly: a single fighter in home space against a light hull, up to four raiders (one of them a frigate) in the lawless sectors against a warship. Half of them go for you rather than the freighter.

Every contract and side job shows its risk before you take it, rated for the ship you are flying: LOW, MODERATE, HIGH or SEVERE on each row of the contracts list, a sentence under the list on what to expect from the selected one ("A 4.2K RUN. EXPECT ONE AMBUSH BY A SINGLE FIGHTER."), the same from the barkeep with a side job, and again in the journal.

### Side jobs and distress calls

Ask a barkeep whether there is any work going. They pitch one job at a time, in their own voice, and you take it or pass:

- **Black box**: a named wreck went dark somewhere in the sector. Find her, board her, bring the box back to the bar.
- **Hunt**: a named raider captain flies a warship with two escorts near a haunt. The lanes pay for the hull, and double if you take her bridge instead and bring the ship in whole.
- **Survey**: hold still at three points around a nebula or a rock field while the scan runs. Paid by beam on the last one.
- **Recover cargo**: a freighter dumped its pods to outrun raiders, who have found them first. Fly through each pod and bring the lot back.

Jobs survive a jump: their ships and pods are there again when you come back to their sector.

Every couple of minutes in flight a merchant somewhere a few thousand units off is jumped and calls for help. The call appears in the journal with a countdown; destroy her attackers before she is lost (or before it runs out) and her people pay you.

### Derelicts

Each sector has two to four dead hulls adrift, from freighters to cruisers: dark, tumbling slowly, throwing the odd spark. They show on sensors (and then on the minimap and in the nav computer) when you pass within about 1,700 units, less inside a nebula. Come alongside slowly and press Enter to board. Inside she is the same kind of deck as a live ship of her class and race, but dead: the lights are out and you explore by helmet lamp, with emergency lamps flickering, fires, breaches open to space and doors stuck half open. About four in ten are empty and silent; the rest have scavengers aboard. Lockers hold credits and medkits, cargo pods hold trade goods that go into your hold as far as it has room, and the bridge console still holds the last entries of her log. Each visit that finds anything leaves her half as rich; the right-click panel says whether a wreck is untouched, picked over or stripped bare.

### Merchants and contracts

Nineteen stations across the five sectors: trading posts, military outposts, research stations, shipyards, mining platforms, refineries, sensor arrays and a pirate den. As in the original, a station's model comes from its type, dressed in the colors of the race that owns it: the trading post, military outpost, research station, shipyard and sensor array are the original's station models, and the refinery (cracking tower, storage tanks, flare stack) and mining platform (a drill gantry over captured rocks) are built in code after the original's blockouts, since it has no models for them either. Dock (or land at a port) to trade six commodities (fuel, minerals, weapons, medicine, contraband, tech parts) at prices from the original game's tables, buy hulls where there is a shipyard (your current hull trades in at 60%), and take delivery, bounty and escort contracts (three at a time; side jobs are counted separately). Delivery contracts stay inside the sector they were taken in. The market shows what a trade is worth: each price is followed by how far it is from the sector's average and coloured for the pilot (green is a good price to buy at, or to sell at; red a bad one), and under the table the selected good is spelled out: the sector's average, who sells it cheapest, who pays most, what the units in your hold cost you and what selling them here would make or lose. Selling contraband at a military outpost costs standing. Asteroid ore sells as minerals. Each station's quartermaster greets you on the service panels with an animated portrait of their race and a line that depends on your standing with that race, and reacts to each deal. The panels work with the mouse as well as the keyboard: click the tabs, rows, and the BUY, SELL, BUY HULL, ACCEPT, REPAIR and BACK buttons.

### Standing

Standing with each race runs from -100 to +100. It moves prices by up to 20%, drops when you fight or kill that race's ships, and rises when you complete their contracts or clear pirates near their stations. At -50 that race's patrols attack you on sight and its stations refuse docking.

Your guns never hurt a friendly merchant or patrol by accident: a stray shot goes straight through her, and she hails you (WATCH YOUR FIRE) with two replies. OH, I AM SORRY, or no answer, and nothing comes of it. DIE, VILE SCUM! and she turns on you (or runs), and your shots hit her while the fight lasts, at the usual cost to your standing; turning on a ship you were paid to escort or rescue fails that contract. Ships already fighting you, or whose race counts you hostile, take hits as before. Story ships only warn.

### The Inheritance

You play Razz, a small-time courier who scrapes by hauling other people's cargo out of Kestrel Haven.

A new game opens in Razz's cabin, before any flying: Razz asleep in a cramped bunk under the night lights, the alarm blinking unanswered, until a call comes in. Razz grumbles, sits up as the lights flicker on, and the wall screen shows Ambrose Telk of Telk and Marrow, estate counsel, nervous about something he never names. Razz's estranged uncle, Corwin Vann, has died in a "docking accident"; Razz is named in the will; the estate is mostly debts, but leaves a modest sum and a sealed personal case from Corwin's ship, left at Razz's hatch by a courier. Razz answers Telk twice (cold, warm or doubtful about Corwin; suspicious or trusting of Telk), and the story remembers both. Razz pulls on a jacket, picks up the case and heads for the flight deck, and the last page asks which ship Razz has been scraping by in: a Morvak fighter (quick, with missiles, almost no hold), the Helios shuttle (the all-rounder) or an Ossar transport (slow and tough, thirty units of hold), each on a turntable with its numbers. Then the picture dissolves into flight and Mara Vann's first call. Enter or a click moves the scenes on and Esc skips straight to the ship; continuing or loading a game never plays them.

The story grew from the original game's twelve-beat campaign (whose contacts' lines a local LLM wrote; here they are scripted) into a graph of 26 beats over five chapters. The contacts are Mara Vann (Corwin's niece, the cousin Razz has never met), his old smuggling partner Deacon, Commander Reyes of the Hegemony Navy, Dr. Sena Locke, an archivist of deep-space signals, and Halvarn of the Brightline Combine, with Mother Tallow, a data broker at the pirate den, on one route. The case holds an encrypted shard, the key to Corwin's last manifest, and the manifest points at a pre-collapse cache in the cloud tops of the gas giant Graxis that the Combine wants for itself. Where it goes depends on what Razz says and on how the missions turn out:

- Missions can fail without ending the game, and failing leads somewhere else, never to a retry. The tail Deacon sends you after warps out if it is not destroyed within a minute and a half. The race to Graxis is lost if the Combine's survey ship gets there first (three minutes of flight). The Combine hauler jumps out with the cache's core after two minutes. Mara's ship can be shot down on the run you escort her on. Being shot down in a story fight loses that fight: the enforcers take the shard from your wreck, the Ashgrave gets away. Clocks count only in flight and show under the objective; a failure flashes OBJECTIVE FAILED and why, and goes into the journal's record.
- Lose the tail and Deacon is exposed and flees. Commander Reyes will not touch you after that, so the manifest has to come in the back door, from Mother Tallow, at a cost in Hegemony standing.
- Deacon can be reminded of what he owed Corwin, threatened, or asked for money; Commander Reyes can be told the truth, asked who buried the file, or bribed (with 500 credits, if you have them).
- Halvarn makes an offer. Refuse it and his enforcers come for you, then you escort Mara from Kestrel Haven to Shipyard Delta before the Ashgrave comes. Take his money and Mara cuts ties, Halvarn double-crosses you at the Hex Exchange anyway, and only Dr. Locke still answers.
- At the end the Ashgrave can be destroyed, or boarded once her shields are down and captured, after which you can take command of her.
- Early choices come back later: Mara knows how Razz took the news, Halvarn knows whether Telk was a friend or a leak, Deacon remembers how he was treated, a bribed Reyes ends up under inquiry and an honest one pulls you out of a wreck, and the ship Razz flies gets remarked on.

There are five endings: Corwin's Legacy (the Ashgrave destroyed, the cache to be shared), Captain of the Ashgrave (she strikes her colours to Razz), A Fortune in Ashes (sold out, betrayed, and burned her anyway), The Long Game (Halvarn gets away with the shard) and The Combine's Pawn (sold out and left for dead). `npm run test:story` walks every route through the graph and checks that every beat is reachable and every route ends.

The HUD shows the current objective with a waypoint (or an edge arrow when it is off screen). The story lives in Origin Reach; from any other sector the waypoint points to the gate home. Story hunters (the tail, Halvarn's enforcers, the Combine hauler, the Ashgrave) follow you through a gate, keeping their damage; Mara's ship cannot, so jumping away during her run leaves her behind.

Contacts talk through animated pixel portraits on a comms panel along the bottom of the screen: they blink, their mouths move with the typed text, their heads bob, and each new line arrives with a burst of comms static. Whoever a story beat sends in (the tail, the enforcers, the hauler, Mara's ship, the Ashgrave) arrives only once the contact has finished speaking, and pirate raids hold off while a contact is talking.

When a contact finishes speaking you answer with one of a few replies (number keys, W/S and Enter, or a click). Each draws its own response; some carry consequences (credits paid or received, standing with the Hegemony), some set what later lines remember, and some change where the story goes.

## How it works

### Software renderer

Everything is drawn by custom code into a low-resolution framebuffer (Uint32 color, Float32 depth, object ids), shown with `putImageData` and an integer nearest-neighbour upscale (about 270 rows of game pixels), so pixels stay crisp.

Frames are paced to the display. A frame that takes 12 ms on a 240 Hz monitor would otherwise land on a different refresh each time (8, 13, 17 ms apart), which reads as judder however high the average rate, so the game measures the refresh period and what a frame costs and draws on every k-th refresh, with k the smallest the machine reliably makes: an even 120, 80 or 60 frames a second. It slows down at once when frames stop fitting and speeds up again after two seconds of clear headroom. The nebula gas pass steps over empty space a block at a time, and planets only trace the pixels they can reach, which keeps a frame at about 5 ms in open space.

Frame pipeline order:

1. Sprite stacks
2. Planets
3. Nebula gas
4. Space dust
5. Ink outlines
6. Particles and laser beams
7. Skybox and stars (fill whatever pixels are still empty)
8. Jump warp (star streaks and a dithered white-out)
9. HUD, story comms and menus

In port the base scene replaces steps 1 to 8 (a cached backdrop plus animated actors, with your ship drawn into it as a sprite stack), and aboard a boarded ship the interior does (deck chunks, props and figures as sprite stacks through its own camera).

### Sprite stacking

Ships, starbases, asteroids, ore and crates are stacks of 2D pixel layers. Each texel of each layer is projected through the camera and splatted with a depth test and per-texel lighting, so the stacks hold up in every camera view and can bank, pitch and tumble. A model can be drawn larger than its voxel grid (capitals, stations, the gate), and when several texels land on one pixel, as with a distant capital in the third-person view, only every second to fourth texel is drawn.

### Camera

Uses a single projection blending orthographic and perspective via a depth-dependent factor. Four live presets (top-down, isometric, third-person, first-person) blend smoothly using critically damped springs, and the framing scales with the length of the hull you fly. Third-person zooms in only as far as just behind the hull; scrolling in past that glides the camera into the pilot's seat (near the bow of a small craft, high on a capital ship's superstructure, so small ships pass below the bridge), and scrolling out climbs back out. The picture is snapped to whole pixels only while the view holds still (it has not moved, turned or zoomed for a few frames); while the camera travels, turns, zooms or blends between presets it moves freely, so the ship you follow never shudders against the snapped world.

### Cockpits and bridges

In first-person you sit inside the ship. Small craft have a cockpit: a fighter's bubble canopy opens wide, a shuttle or transport has a framed windshield with side glass, a freighter a three-pane flight deck under an overhead panel, a frigate a three-pane combat cockpit. Capital ships have a bridge: a panoramic window of three to six panes, a console row with crew at their stations, side consoles and the captain's chair, more of everything on bigger hulls. Each race has its own materials and motifs:

| Race   | Interior                                                        |
|--------|-----------------------------------------------------------------|
| Helios | Ivory panels, gold trim, a sunburst crest, arched bridge panes   |
| Nadir  | Dark bare metal, pale edge lights, narrow slit windows          |
| Vex    | Red chitin ribs, an asymmetric frame, spikes, pointed panes      |
| Ossar  | Riveted stone and brass, hazard stripes                         |
| Thyren | Violet structure grown over with glowing vines                   |
| Kaelos | Faceted blue crystal with cyan edge light                        |
| Morvak | Patched scrap plates, bolts, sagging cables                      |
| Dreyne | Plum velvet with gilded fluting and stepped gold bands           |
| Ixara  | White honeycomb with glowing teal cells, chamfered panes         |

The interior is drawn in one-point perspective with real depth. The dash or console row runs away from you to the glass, the pillars and the roof show their inner faces, the side walls converge on the point you are flying at, and through the glass you see your own ship's nose. It is built in three layers at different distances (the pilot's own space, the frame, the far end by the glass) that slide against each other as the ship turns, lean with her roll and settle back under hard thrust, with the far layers hazed by the light from outside.

Every surface is plated in the race's own way (ashlar with gilt inlay, bolted plate, riveted stone with brass bands, patchwork scrap, quilted velvet, grown cells, crystal facets, hex modules) with seams, fasteners, vents, hatches, stencils and wear, shaded by the light from the glass. Cockpits have the pilot's own space in the foreground: gloved hands on the stick or yoke, a throttle lever that follows your speed, an overhead panel on the bigger ones, a sight ring on fighters, and something personal (a taped note, a mug, a brood token, a decanter). Bridges have stations with their own screens and keyboards, crew who turn their heads and reach for their consoles, railings and steps, and on the big hulls a holographic table with the radar picture and a crewman who walks the deck. Besides the main instruments there are annunciator panels, breaker banks, gauges, a compass strip and small screens that run (waveforms, a turning wireframe, a system schematic); below 30% hull the master caution flashes and the panels go red. The glass carries a faint glare streak, frost on Nadir ships and scratches on Morvak and Ossar ones.

Bridge crew are drawn after their species (antennae for the Vex, crystal heads for the Kaelos, tendrils for the Thyren, hoods for the Morvak, domes for the Ixara). The dashboard or consoles carry live instruments: a radar with the sweep and nearby contacts, hull/shield/boost, speed, the locked target, and a NAV screen with the sector map, which replaces the HUD minimap in this view. In the cockpit your guns fire toward wherever the cursor points.

### Pilots

A `World` holds a list of pilots (`world.pilots`); pilot 0 is the host, and in single player the only one. Everything that is one player's own lives on a `Pilot`: the ship they fly, credits, cargo, standing with each race, contracts and side jobs, the armory, fuel, their message feed, and the state of their controls, missile lock, maneuvers, prompts and the docking, boarding and warp autopilots. Ships, shots, pickups, stations, wrecks, the sector and its gate, pirate pressure and the beat clock exist once and are shared. World methods that act for a player take the pilot first, as in `world.control(pilot, controls)`, `world.dock(pilot, station)` or `world.buy(pilot, good, qty)`. A kill, its bounty and what the locals think of it go to the pilot whose shot it was, and pilots cannot damage each other. The camera, HUD, menus, music and the sounds of one's own ship follow `world.local`. The story follows the host and runs only in a single-player world; a world made with `multiplayer` set has no story, every jump route open, and never stops space for one pilot's journal, map or pause. `razz.addPilot()` in the console adds a second pilot whom the world flies as a wingman.

A boarder on foot is an `Avatar` in a `Boarding` (`src/game/boarding.ts`). Single player's interior has one and runs itself from `update`. In a session a boarded ship has one shared interior on the host (`Ship.raid`, made with `{ shared: true }`): the world steps it every frame (`World.updateRaids` calls `step`), each avatar walking on its own pilot's controls on foot (`control`), and applies what the party does to the ship as it happens. A guest aboard has a mirror of it (`{ mirror: true }`), built from the same setup so the deck comes out the same (a checksum travels with it), told the state on entering, then events and a part of each snapshot; it walks its own avatar at once and replays unacknowledged frames from the host's word, shows the crew and the other boarders a tenth of a second in the past, runs its own hacking panel, and asks the host for anything that changes the ship.

### Sessions

In a session (`src/net/`, `docs/multiplayer-plan.md`) the host's `World` is the game, with a pilot for each player, and runs exactly as in single player. Each guest runs a mirror: a `World` made with `{ mirror: true }` that builds the same sector from the same definitions, is told by the host what is in it (ships, rocks and pickups as they come and go; twenty snapshots a second of the ships near that guest, the far ones in turn), draws everyone else a tenth of a second in the past between two snapshots, and decides nothing: no AI, damage, kills, traffic or contracts run there. The one thing a mirror flies is its own pilot's ship, on that pilot's controls, at once; the controls also go to the host every frame, and each snapshot says where the host had the ship and which controls it had flown, so the mirror flies the rest again from there and eases any difference in over about 150 ms. Shots fly on the mirror from where the host says they were fired (a guest's own from its own guns, at once), and what they hit only shows; particles, sounds and the HUD are each machine's own. Guests keep their clock against the host's (a ping every few seconds, the quickest answer wins) and move their music's bar lines onto the host's, and a shot fired on a line of the beat on the host sounds on the guest's own next sixteenth. A busy fight costs the host about 12 KB/s per guest; joining takes about 18 KB once.

What a guest does that changes the world is a request. Enter at a station asks the host to dock that pilot; the host tells every mirror each phase of the docking (or landing, or lift-off) as it begins, and the mirrors fly the phase with the same code, so everyone sees the ship come down on its pad. In port, the menus go through one small interface, `world.port` (`src/game/port.ts`): in a world of this machine's it calls `World.portDo`, which carries the action out with the per-pilot methods (`buy`, `fitGun`, `acceptMission`, ...); on a guest it sends the action to the host, who runs the same `portDo` for that guest's pilot and answers with the menu's line and the pilot's own state, the stock on the shelves and the contract board. Contracts and side jobs go by numbers the host gives them, and each guest is sent their own with its progress and the ships and cargo pods it hangs on, so the journal and waypoints read the mirror as they read the host's world. Crewing is a request too (`'crew'`, `'launch'`): the host's `World.joinCrew` puts the pilot in the warship's `crew` list (their seat is their place in it: `crewSeats`, `mountBattery`, `gunnerOf`) and flags their own ship `stowed`, which stays in `world.ships` and is carried with her but is not flown, drawn, shot at or sent in snapshots. `updateMounts` gives a manned mount its gunner's aim and trigger instead of the helm's, and a shot remembers its gunner (`Bolt.by`) for the kill. Nothing new travels in the controls: the aim point, trigger and missile key a gunner sends are the ones every pilot sends. The list of pilots says who crews whom, each shot which gunner fired it, each snapshot how the turrets of pilots' warships are turned (so every mirror shows them), and a warship's fitted guns go with her label. A mirror turns its own gunner's turrets at once and waits for the host's shots. A saved session (`SessionSave` in `save.ts`) is a single-player save of the host's world with `hostName` and `pilots`, one `PilotSave` per friend with their name and sector, under `razz.session.auto|1|2|3`; pilots who have left wait on the world's `benched` list, which is where a joining name is looked up.

### Sound

The effects are recorded sounds at 48 kHz, not synthesized beeps. They were made for this game with ElevenLabs' sound-effects model on a paid plan, so they may be used commercially (see `docs/hosting.md`), and chosen by a judge that runs locally (see Tools): every effect was generated several times, each take was scored, sounds that scored badly were taken again with a firmer prompt, and the best take won. The sounds heard many times a second (guns, hits, explosions, rocks) keep their two or three best takes and play them in turn, with a little pitch wander, so a long burst never repeats the same shot.

Sound is placed in 3D. Everything that happens out in space goes through the browser's HRTF panner, placed around your ship in the frame of the view: what is on the left of the screen is heard on the left, what is ahead is heard in front and what is behind sounds behind you, even on headphones. Sounds fade with distance and lose their top end the further away they are, so a distant battle is a muffled rumble, and big events (explosions, cannons, warp jumps, the gate, everything aboard a boarded warship) ring on in a reverb tail. Guns, hits and explosions are pitched by the size of what makes them, so a dreadnought's battery is deeper than a fighter's lasers.

Your own ship has its engine (a recorded loop whose pitch and brightness follow the throttle and sit lower on bigger hulls), the missile lock (ticks while it builds, a steady tone when it holds), the boost, shields collapsing and coming back, a warning when the hull falls below 30%, the warp drive charging, jumping, arriving and failing, gate jumps, docking clamps, re-entry and lift-off, and the boarding tube cutting in. Transmissions chirp, objectives and contracts have their own short phrases, the port menus click, trades ring like coin, doors hiss, and ports, bars and boarded warships each have a recorded bed of ambience (space itself is left quiet). Aboard a warship there are the guns, doors, hacking keys, the alarm, lockers and the reactor countdown.

Everyone you talk to chatters while their mouth moves: made-up syllables, like a chipmunk, never words, cut at random from recordings of squeaky cartoon babble so no two lines sound the same. Each species has its own register (Vex chitter high and fast, Ossar rumble low, Kaelos ring bright) and every character is nudged a little off it, so two quartermasters of the same race still sound like two people. The chatter pauses between words and stops when the line has finished typing.

N turns sound on or off and - / = change the volume; both are remembered. Browsers only allow sound after the first key or click.

### Music

The music is electro-funk in the French-house vein, sequenced and synthesized live in the browser: a score played by the game's own instruments (a four-on-the-floor kick with sidechain pump, layered claps, chopped filter-disco chord stabs, a funk synth bass with a sine sub, a growling detuned "reese" bass, an FM electric piano, clavinet, mallet plucks, brass, toms and bongos, and a robot "vocoder" lead that slides between notes). Every song runs on one clock at 116 beats a minute, so any song can follow any other on a bar line: when the scene changes, the song playing finishes its bar and the new one starts on the next downbeat, a clean swap with no fade.

Each scene has its own song, with its own chords, bass lines, rhythms and melodies, its own drum kit (a punchy kick for the titles, a soft round one in flight, a tight disco kick and tambourine in port, a soft kick and brushes in the bar, a clicky one and metal ticks aboard, a deep distorted one in a fight) and its own bass and chord sound (growling, round, snappy, upright, hollow, reese), laid out in sections over a long cycle (32 to 48 bars, with fills into every section and variations the second time round), so minutes go by before anything repeats:

| Scene | Song |
|-------|------|
| Titles | An anthem: a filtered two-bar build into the drop, then the hook, a breakdown, a build and a second, higher hook |
| Flight | Mellow and floating: Dm9 to G13 to Cmaj9 to Am11, rim-shot groove, mallet arpeggios, the melody on a glassy FM bell, a spacey breakdown |
| Under attack | Low and heavy: A Phrygian, a reese bass with a clean sub, low dark stabs, a half-step brass motif an octave down, toms, a siege of rolling sixteenths and a breakdown into a charge |
| Port | Disco: octave bass, clavinet riffs, brass stabs and a brass hook, a strings section, a bongo breakdown and the hook again an octave up |
| Bar | A swung half-time lounge: walking bass, electric piano comping and solos |
| Boarding | A story in six parts: stalking (sparse and ticking), creeping (a dark sequence opening up), the alarm (a two-note siren wail over a driving beat), the chase (four on the floor, a reese pulse, the half-step motif), a drift (a drone and distant knocks) and the way back in |

Opening the map or the journal, or pausing, closes a filter over the music. You count as under attack while an enemy that has you as its target is within 2,200 units or you were hit in the last second, and the combat song holds for six seconds after that.

The game keeps time with it. Your fixed guns fire on the music's hi-hats: a shot goes off only where the song plays a hat, at the hat's exact time (swung hats in the bar included), never closer together than the hull allows (a fighter every sixteenth, a shuttle, transport or freighter every eighth), and with the damage of each shot set by the time since the last so the damage per second is what it was. Where a song has no hats for a while, they fire on the plain sixteenth grid. Every other weapon keeps the same time: warship batteries, turrets, enemy guns and every missile launcher, yours and theirs, fire on the next hi-hat once reloaded, their sounds scheduled for the hat itself, so a battle plays as part of the music. Your boost meter refills in a pulse on every beat, and held down it loops a bar at a time: it burns until the meter is dry and cuts out on the next beat, refills for two beats and lights again on the second. Gun and boost sounds are scheduled on the music's own clock for the exact moment of their grid line, so they land with the drums whatever the audio latency.

Ships show their manoeuvring thrusters as the original did: reversing, two retro nozzles either side of the nose fire forward in short pale bursts of cold gas, and turning puffs gas from the nose on the outside of the turn.

### Text

Text is drawn at your display's own resolution. Every letter is laid out on the game's pixel grid like everything else, but just before each frame is shown, the letters nothing has drawn over are lifted out of the low-resolution picture and drawn crisp on a transparent layer over it, in the same place. Anything that covers text (a panel, a fade, the pause veil) still covers it. F2 switches back to the original 3x5 pixel font.

### Space

The stars are spread evenly over the screen in every view: a wide lens would otherwise bunch them in the middle of the picture, so each star is shown only where the lens leaves room for it.

Everything else is procedural: noise-deformed, cratered asteroids (rock, iron, ice and glowing crystal), a cube-mapped nebula skybox with a galactic band, a starfield in depth (a sparse far field spread evenly over the celestial sphere, and in front of it three layers of nearer stars that slide past at different rates as you fly, the nearest quickest), in-plane nebula gas sliced into dithered layers, and 15 ray-traced pixel-art planets across the five sectors (ringed and plain gas giants; ocean, lava, ice, rock, desert, toxic, crystal and industrial worlds; inhabited worlds with city lights along their coasts at night). Planets are shaded in flat light bands with short smooth blends between them rather than dithering, with a blended atmosphere at the limb, and rings are drawn as solid bands, brighter where they are denser. Worlds with air carry one or two cloud layers, each turning about the axis at its own speed, faster than the ground (the upper, wispier layer fastest): white weather on inhabited and ocean worlds, thin haze on ice, yellow-green murk on toxic worlds, dust storms on deserts, ash over lava, smog over industrial worlds, faster streaks along a gas giant's bands and a faint shimmer on crystal worlds. They are lit with the ground, dark over the night side, in a few flat steps of density. Each sector has its own skybox palette, nebula clouds, asteroid fields and light level.

Each sector also has its star, ported from the original game's sun (its disc, corona and lens flare, with the original's sizes and colours per sector): a yellow sun over Origin Reach, a red giant over Ember Reach, a small blue-white star over Azure Spur, a red dwarf over Cinder Veil. The star stands far outside the sector on the bearing the light comes from, a little below the flight plane, so it slides against the far stars as you cross the sector and the red giant visibly grows as you fly toward it. Its surface churns and darkens toward the limb; over it are a breathing corona with streamers, a long horizontal streak and a short vertical glint, and a chain of lens ghosts running through the centre of the screen. The glare is only as strong as the star is visible: a planet or a hull passing in front dims it and takes its glow, and it fades as the star leaves the screen. It shows in the chase view, from the cockpit and (turned toward it) the isometric view; looking straight down you do not see it.

The Maw has a black hole instead: a black horizon with a thin photon ring, an accretion disc seen nearly edge-on that swirls faster toward the middle and is brighter on the side turning toward you, the far side of the disc lifted over the top of the hole by its gravity with a dimmer copy folded underneath, and the sky itself bent round it, so stars near the hole smear into arcs and one directly behind it becomes a ring.

## Ship models from the original game

The 90 ships (9 races x 10 classes), the five station models (trading post, military outpost, research station, shipyard, sensor array) and the jump gate ring are the original Razzmatazz 3D models (GLB), converted into sprite stacks by `tools/voxelize.mjs`. It parses each GLB, applies the node hierarchy, scales the hull to a class resolution (fighter 20 texels up to dreadnought 340; the game then draws capitals at 2 to 3 world units per texel and stations at 4.5), surface-samples every triangle with its real texture or material color (sRGB-correct), fills the enclosed interior, quantizes to a small palette, detects engine glow, and writes run-length-encoded models to `public/models/`. The jump gate's source materials are near-black with no emissive parts, so the voxelizer lifts its hull to gunmetal and adds 18 light strips around the inner rim. The FullSet "starbase" GLBs are capital-ship-like hulls, so (like the original game) the stations do not use them.

Re-run it with:

```bash
node tools/voxelize.mjs --assets "<path to Razzmatazz/Assets>"
```

`--assets` defaults to a sibling `Razzmatazz` checkout; `--only <text>` filters models by id and `--preview <dir>` writes top/side view sheets for checking.

## Source map

- `src/main.ts`: boot, model loading, input, fixed-step loop, frame pipeline
- `src/render/camera.ts`: blended orthographic/perspective camera
- `src/render/stack.ts`: sprite-stack models and splat renderer
- `src/render/planets.ts`: ray-traced planets and rings
- `src/render/backdrop.ts`: skybox, starfield, space dust
- `src/render/sun.ts`: each sector's star (disc, corona, flare, lens ghosts) and The Maw's black hole (disc, lensing)
- `src/render/nebula.ts`: stacked nebula gas
- `src/render/particles.ts`: particles and laser beams
- `src/render/specialFx.ts`: what the race specials draw over the picture (rings, the mass driver's beam, tethers, the prism ward's shell)
- `src/render/post.ts`: ink outline pass
- `src/render/warp.ts`: jump-gate warp effect
- `src/render/cubemap.ts`, `framebuffer.ts`, `color.ts`: cube maps, framebuffer, palette helpers
- `src/world/sector.ts`: the five sector definitions (stations, planets, nebulae, asteroid fields, gate, traffic) and the baked nebula field and asteroid layout
- `src/game/world.ts`: simulation, AI roles, combat, turret batteries, carrier wings, warp drive, standing, trading, the docking / landing / boarding autopilots, planet ports, repairs, contracts
- `src/game/specials.ts`: the race specials: the `SPECIALS` table, what each does, the NPCs' rules for using them, and what they show (docs/specials.md)
- `src/game/pilot.ts`: a pilot: everything that is one player's own (ship, credits, cargo, standing, contracts, armory, and the state of their controls, locks, maneuvers and autopilots)
- `src/game/port.ts`: port actions, the one interface the port menus and the journal act through (carried out at once, or asked of the host on a guest)
- `src/game/boarding.ts`, `src/game/boardingArt.ts`: the inside of a boarded warship (deck generation, figures, crew AI, hacking, ship systems, its HUD)
- `src/game/weapons.ts`: weapon specs, per-class hardpoint layouts, turret placement and models
- `src/game/races.ts`: races, factions, hull classes (size, handling, durability)
- `src/game/shipModels.ts`: loads the voxelized models
- `src/game/economy.ts`: markets and contracts
- `src/game/quests.ts`: side jobs (the barkeeps' pitches, wreck names and logs, raider captains), where each job points, and the journal's entries
- `src/ui/journal.ts`: the journal screen
- `src/ui/map.ts`: the sector map and nav computer
- `src/render/sectorImage.ts`: the chart of a sector (nebulae and planets) behind the minimap and the map
- `src/game/story.ts`: The Inheritance: the story graph, its flags and reply choices, missions that can fail, the endings
- `src/ui/opening.ts`: a new game's opening scenes (Razz's cabin, the attorney's call) and the starter ship
- `src/game/cameraRig.ts`: view presets (including first-person) and spring blending
- `src/game/models.ts`: sprite stacks painted in code (asteroids, ore, crates, missiles, refinery, mining platform, pirate den, fallbacks)
- `src/ui/hud.ts`, `src/ui/font.ts`: HUD and 3x5 pixel font
- `src/ui/menus.ts`: click regions, the port screen (scene doors, service panels, repair bay, bar), story comms with replies, jump route and nav menus, target details panel, sector title card, health bars, objective waypoint
- `src/ui/baseScene.ts`, `src/ui/roomScene.ts`, `src/ui/scenes/`: the Privateer-style station and planet-side scenes and the rooms behind their doors: a set per station type, an architecture kit per race, the five rooms, animated actors, and the full-size figures of the rooms (`figures.ts`)
- `src/ui/barTalk.ts`: barkeep dialogue per race, live trade tips and trouble reports
- `src/ui/portraits.ts`: animated pixel portraits for story contacts and station quartermasters
- `src/ui/cockpit.ts`, `src/ui/cockpit/`: first-person cockpit and bridge interiors per race and hull class (plating and surface detail, dashboards and bridge decks, per-race props, glass) and everything drawn live into them (instruments, lamps, crew)
- `src/ui/traderLines.ts`: quartermaster dialogue per race
- `src/audio/music.ts`: the music: one transport, the instruments, the six songs, changes on the bar line, offline rendering for the judge
- `src/game/save.ts`, `src/ui/gameMenu.ts`, `src/ui/intro.ts`: saved games, the title and pause menus, the opening titles
- `src/audio/sound.ts`: the sound engine: loads the judged samples, 3D (HRTF) placement, distance filtering, reverb, round-robin takes, the engine and ambience loops, and a synthesized stand-in for each effect until its sample has loaded
- `public/sfx/`: the effects (48 kHz WAV) and their manifest
- `src/core/`: math, noise, input
- `tools/voxelize.mjs`: GLB to sprite-stack converter
- `tools/audio/`: the sound pipeline: `sounds.py` (every effect: its prompt, the caption it is judged against, length and takes) and `make_sfx.py` (generates takes with ElevenLabs, judges them with a local CLAP model, re-takes the weak ones, writes `public/sfx/` and `report.md`)
- `tools/gallery/`: headless renderers (Node) that save pictures of the sky, port scenes, cockpits, boarding interiors and the opening scenes to `gallery/`
- `tools/story/`: headless tests of the story (`npm run test:story`): every route through the graph, and the story played in a world
- `src/net/`: multiplayer: session codes (`code.ts`), the transports (`transport.ts`: WebRTC, a BroadcastChannel between tabs; `memory.ts`: an in-process one with latency, jitter and loss, for tests), signaling (`signal.ts`), clock sync (`clock.ts`), the messages (`protocol.ts`) and the host's and guest's sessions (`session.ts`)
- `tools/mp/specials.ts`: `npm run test:specials`: every race special on the host, a guest's through the host and on its mirror, and NPCs using theirs with a tell
- `tools/mp/net.ts`: `npm run test:net`, a host and guests' mirror worlds in one process over a bad line (joining, flying, fighting, dying, leaving, bandwidth, the beat; a guest docking, trading, buying a hull, fitting guns, taking and finishing contracts and side jobs; the party's gate jump; saving a session, loading it and rejoining by name; crewing; boarding together: the shared interior on the host and the guests' mirrors of it, a capture, a reactor breach, a stranded boarder, a death aboard, and what a guest aboard costs in bytes; `RAZZ_SHOTS=1` writes pictures of a guest's view aboard to `.gallery/mp-*.png`)
- `tools/mp/`: headless tests of the multi-pilot world (`npm run test:mp`: two pilots flying, firing on the beat, trading, fighting, docking and dying side by side, and saves from before there were pilots), `npm run trace:sp`, a scripted single-player session whose trace of the whole world can be compared before and after a change to the simulation, and `npm run trace:board`, the same for the inside of a boarded ship (a scripted boarder on eight ships, with and without the picture drawn); `tools/mp/boardbot.ts` is the scripted boarder the multiplayer tests walk the decks with
- `tools/judge.mjs`: shows a gallery to a local vision model (Ollama) and writes scores and a ranked report

## Looking at the art without the game

The renderer needs nothing from a browser, so pictures can be rendered in Node:

```bash
npm run gallery:scenes     # every station type for every race, and the planet ports
npm run gallery:cockpits   # every race's fighter, freighter, cruiser and dreadnought interiors
npm run gallery:boarding   # decks of boarded ships and derelicts
npm run gallery:rooms      # the rooms behind the port doors (bar, market, mission room, repair bay, yard office)
npm run gallery:opening    # a new game's opening, frame by frame, and the starter ship page
npm run gallery:sky        # the starfield from each view, before and after three seconds of flight
```

Pictures land in `gallery/<set>/` with a `manifest.json` saying what each one is meant to show. `npm run judge -- --dir gallery/scenes --pairs type` then shows each picture to a local vision model through Ollama (`qwen3.8:27b` by default) and writes `judge.json` and `judge.md` there: scores for clarity, detail, depth, identity, craft and overall, the first thing the judge would fix in each picture, and (with `--pairs`) how different pictures look that should be different places. Nothing leaves the machine.

The sound effects have their own judge. `tools/audio/make_sfx.py` (run with a Python that has torch, transformers, soundfile and scipy, such as the original game's audio environment) asks ElevenLabs for several takes of every effect in `tools/audio/sounds.py`, and scores each take locally with CLAP (`laion/clap-htsat-unfused` on the GPU), a model that places sounds and descriptions in one space. A take scores for how close it is to its own short caption, loses for sounding like noise, silence, speech or music, gains when its caption is the closest of all the game's captions, and is checked for clipping, dead air and a clean attack (or, for loops, a steady level). The original game's sounds set the bar (the median of their scores); anything under it is taken again with a firmer prompt, up to three rounds. Every paid response is kept in `tools/audio/raw/` and every processed take in `tools/audio/takes/` (both gitignored), so a re-run judges what it has before buying more; `--dry` buys nothing. The scores are in `tools/audio/report.md`.

The shipped set is made with `--licensed`: only takes bought on a paid ElevenLabs plan can win (the original game's sounds, and takes from the free plan, are not licensed for commercial use), and `public/sfx/` is replaced only once every sound has such a take, with any file not in the new set removed. `--takes N` plans at most N takes per sound and `--max-buys N` stops after N purchases (200 credits each). The set shipped on 21 November 2026 was bought that day on the Creator plan: `--licensed --rounds 3`, then `--more 4` for the weakest sounds, then `--licensed --dry` to judge all of them against one bar. The free-plan takes of 20 November are kept, unused, in the `free-tier-2026-11-20` folders under `raw/` and `takes/`.

The music has a judge too. The songs are rendered by the game's own engine in the browser (`renderSong` in `src/audio/music.ts`, sent to `gallery/music/` by a dev-only hook in `vite.config.ts`), and `tools/audio/judge_music.py` listens to them with CLAP and librosa: how close each song sounds to what its scene asks for and to the game's style, polished production against cheap MIDI, how much it changes across two minutes, how many of its four-bar stretches are near copies of another, how unlike the other songs it is, and where its energy sits.

## Debug hooks

In the browser console:

- `razz`: game objects (world, camera rig, camera, framebuffer, dock menu, journal, input, and `gfx`: per-sector render resources)
- `razz.prey(cls, armed)`: a raider warship (class 4 frigate to 9 dreadnought, default 4) dead in space off the local pilot's beam with her shields down for good, to board; her guns are wrecked unless `armed` is true. On the host of a session or in single player.
- `razz.addPilot()`: add a second pilot to the world, flown by the world as a wingman who follows you and fights (`razz.addPilot({ race: 6, cls: 0, name: 'KESTREL' })` picks the hull and name; `razz.world.removePilot(pilot)` takes them out again)
- `razz.net()`: the session this machine hosts or has joined (`host`, `guest`), and the transport in use; F3 adds a line for it (as a guest: round trip, clock offset, and the last correction to your own ship)
- `razzFreeze(true | false)`: freeze or resume the live loop
- `razzStep(n, dtMs)`: advance n frames synchronously (works while the tab is throttled)
