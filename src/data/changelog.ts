/**
 * The CHANGELOG screen's entries (ui/changelog.ts, from the title and pause menus): each build that
 * went live, newest first, and what it ADDED, CHANGED and FIXED, in words for players.
 *
 * EACH DEPLOY ADDS ITS ENTRY HERE, at the top, in the commit that goes live:
 * - `date`: the day it went live, YYYY-MM-DD, in the maker's time (US Central). Small deploys on
 *   the same day can share one entry; a short `name` tells a day's builds apart.
 * - Short, plain lines a player understands: what they will see or feel. No commit hashes, file or
 *   code names, and nothing server-only (play reports, the stats page, email plumbing).
 * - Leave `build` out of the new entry: its id is the hash in the game script's name
 *   (assets/index-XXXXXXXX.js), known only once it is built, and filling it in would change it. The
 *   next deploy may fill it in for the entry below its own. The screen marks the entry whose `build`
 *   is the running one, or else the newest entry if it has no `build` (that is this build).
 * `npm run test:changelog` checks the entries.
 */

export interface ChangelogEntry {
  /** The day it went live: YYYY-MM-DD (US Central). */
  date: string;
  /** A few words that tell this build from the others of its day (optional). */
  name?: string;
  /** The build: the hash Vite puts in the game script's name; filled in after the build went live. */
  build?: string;
  added?: string[];
  changed?: string[];
  fixed?: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-20',
    name: 'Voices, fixed',
    fixed: [
      'A spoken line no longer ends with a squeak of the old made-up babble.',
    ],
  },
  {
    date: '2026-12-20',
    name: 'Voices',
    build: 'DISagkAj',
    added: [
      'The cast now speaks: every comm line is said aloud, over a crackly old radio channel.',
      'Razz has a voice for each look you can pick at the start.',
      'OPTIONS > DISPLAY > SUBTITLES shows the words as well. It starts off, so a voiced line shows just the face and name.',
    ],
    changed: [
      'A line said aloud moves on by itself after a breath. ENTER still skips ahead.',
      'Lines with no voice, or with the sound off, still show their words and wait for ENTER.',
    ],
  },
  {
    date: '2026-12-17',
    name: 'Friendly fire',
    build: 'D4TH_9f7',
    changed: [
      'Your shots no longer hurt friendly merchants or patrols by accident: they fly straight through to what is behind.',
      'A ship you hit by mistake hails you: WATCH YOUR FIRE. Answer OH, I AM SORRY, or say nothing, and no standing is lost.',
      'Answer DIE, VILE SCUM! and she turns on you (or runs), and your shots hit her while the fight lasts.',
      'Being bad is now a choice. Turning on a ship you were paid to escort or rescue fails that contract.',
      "A gunner in someone else's warship is only warned: she cannot start a fight on the helm's behalf.",
      'While a hail is up, keys 1 and 2 (or the d-pad up and down) answer it instead of changing the view.',
      'Your Null Pulse spares friendly ships, and your harpoon will not grab one.',
    ],
  },
  {
    date: '2026-12-16',
    name: 'Docking refusals',
    build: 'BxkS7ioc',
    changed: [
      'Coming in to a port too fast to dock, the HUD now tells you to slow down, as it does at the jump gate.',
    ],
    fixed: [
      'The HUD now says when a port will not let you dock because its people count you hostile.',
      'A ship waiting in a full port\'s queue is now turned away if the port\'s people turn hostile, not docked anyway.',
    ],
  },
  {
    date: '2026-12-16',
    name: 'A calmer picture',
    build: 'Dh3m7v1I',
    changed: [
      'Space looks calmer: ship hulls are shaded in smooth bands instead of speckles.',
      'Every ship has a dark outline, even far away.',
      'On most desktop screens, ships and space are drawn with finer pixels, so edges are smoother.',
      'The HUD stays the same size.',
      'If your computer cannot keep up, the game goes back to the old pixel size by itself.',
      'Less clutter: fewer dust specks, no lens-flare rings from the sun and no tiny asteroid specks.',
      'A darker sky behind the ships, and fewer dots in the gun arcs.',
      'The sun\'s glare, the sky\'s glow and the panel backgrounds of the HUD and menus are smooth instead of checkered.',
    ],
    fixed: [
      'Big ships no longer show black pinholes in their hulls.',
    ],
  },
  {
    date: '2026-12-16',
    name: 'Braking out of warp',
    build: 'D4Kiys46',
    changed: [
      'Big ships now come out of warp slow enough to stop at the station, instead of coasting a long way past it.',
    ],
    fixed: [
      'A big ship warping to the jump gate no longer drifts into its side posts and bounces off.',
      'A freighter making port now slips under a big ship lying over the dock, instead of being pinned against her.',
      'A story step that sends you to a station counts a big ship there once her bow is, or once she has docked.',
    ],
  },
  {
    date: '2026-12-16',
    name: 'Docking big ships',
    build: 'ETcDN2Sr',
    fixed: [
      'Big ships now get the dock prompt when their bow reaches a station, not only with it under their middle.',
    ],
    changed: [
      'In the repair bay, a big ship moored outside is now seen whole through the window, out in space.',
      'In port, the repair corner shows a big ship on the berth camera, out in space, not inside the bay.',
    ],
  },
  {
    date: '2026-12-15',
    name: 'The story, rewritten',
    build: 'DoY8Rc4G',
    added: [
      'Ninefold, Orm Tchakk and the Ixara fragment now speak for themselves, each with a face on the comms.',
      'When one of Corwin\'s old recordings plays, his face shows on the comms as a fuzzy, flickering recording.',
    ],
    changed: [
      'Every conversation in the story has been rewritten, from the first call to all four endings, side stories included.',
      'Conversations run longer, with more back and forth between Razz and whoever is on the comms.',
      'People bring up more of what you said and did: how you took the news about Corwin, whose side you took.',
      'After the fight at Graxis, the journal says what happened on your route.',
    ],
  },
  {
    date: '2026-12-15',
    name: 'Big ships',
    build: 'B86SlX2m',
    changed: [
      'Cruisers, battlecruisers, carriers and dreadnoughts now reach nearly a destroyer\'s top speed, and turn faster.',
      'They still take longer than a destroyer to get up to speed.',
      'Enemy ships of those classes are faster too, and so are the titans.',
      'Your ship rating weighs a big ship\'s guns against its armour: heavy armour with light guns rates lower.',
      'The story gates were rebalanced around both. On EASY, two late chapters ask for a slightly better ship.',
      'In a cruiser or bigger you now ease off the throttle to scan a survey point, as a destroyer already did.',
    ],
  },
  {
    date: '2026-12-15',
    name: 'Auto turrets',
    build: 'Cf3bRFDc',
    added: [
      'AUTO TURRETS: a shipyard upgrade for transports and anything bigger. They fire by themselves at whatever attacks you.',
      'Three levels. MK I is cheap and misses a lot; MK III aims well but costs 70% of the hull\'s price.',
      'They never fire at merchants, patrols or other pilots, and hold fire while one is in the way.',
      'Only MK III fires on capital ships, and only when nothing smaller is in reach.',
      'The HUD shows AUTO MK I, II or III. The line greys out while the turrets hold fire.',
    ],
    changed: [
      'Your ship rating counts auto turrets, and the story gates were rebalanced around them.',
    ],
  },
  {
    date: '2026-12-14',
    name: 'The story, retold',
    build: 'Bsh2MOxY',
    added: [
      'The whole story is rewritten: new scenes and dialogue, from the lawyer\'s call to the very last choice.',
      'Mara Jane and Captain Jax Strand both flirt with Razz. Your replies decide who Razz leans toward.',
      'In co-op the characters talk to your crew by name, and tease them.',
      'Five story keys to find: jump codes, a Navy clearance, a cloud-skimmer field, a boarding clamp and Corwin\'s chart.',
      'Chapters open behind gates: earn, do a job, hold the keys and reach a ship rating. The journal (J) lists what is left.',
      'Docks show your ship rating.',
      'A second gate on the way to the hive, so the work before the hive fight comes in two shorter halves.',
      'Optional side stories while you wait between chapters. Take the call now, or later.',
    ],
  },
  {
    date: '2026-12-01',
    name: 'Grand bridges',
    build: 'BFsbQzFu',
    added: [
      'Ossar, Thyren, Kaelos, Morvak, Dreyne and Ixara big ships get their own grander bridges too.',
      'Each class its own room: wider cruisers, martial battlecruisers, carrier flight ops, a dreadnought\'s dais.',
    ],
  },
  {
    date: '2026-12-01',
    name: 'Juice',
    build: 'C7XPYc35',
    added: [
      'Enemy pilots shout at you on the comms, each race in its own voice. Story calls always come first.',
      'Kills land harder: a confirm sound, a flash of the gunsight, a kick in the pad, a split-second hold.',
      'A quiet tick when your shots hit home.',
      'Boosting widens the view and the stars stream past as speed lines.',
      'Capital ships shot down now burn and drift for a few seconds before their reactor goes up.',
      'Phones buzz on hits, kills, missiles, shield loss and landing. Turn it off in OPTIONS: VIBRATION.',
      'OPTIONS: SCREEN SHAKE, off unless you want it, jolts the view on hits and blasts near you.',
    ],
  },
  {
    date: '2026-12-01',
    name: 'Bridges',
    build: 'DfGx_0Ks',
    added: [
      'Every race\'s destroyer now flies from its own real 3D bridge, like the Helios one.',
      'Cruisers, battlecruisers, carriers and dreadnoughts fly from their race\'s bridge too.',
      'Helios, Nadir and Vex big ships get grander rooms: more crew, a war room, flight ops, a flagship dais.',
    ],
  },
  {
    date: '2026-11-30',
    name: 'Helios bridge',
    build: '1N0SnG2A',
    added: [
      'The Helios destroyer now flies from a real 3D bridge: captain\'s chair, console tiers, crew posts, sweeping canopy.',
    ],
  },
  {
    date: '2026-11-29',
    name: 'Cockpits',
    build: 'B665L9RL',
    added: [
      'Real 3D cockpits for every fighter, shuttle and transport of all nine races, each in its own race\'s style.',
      'Metal canopies that sweep back over your head, screens turned toward you, and your ship\'s own nose ahead of the dash.',
      'Your pilot\'s gloved hands work the stick and throttle as you fly.',
      'Refreshing the page puts you back where you were, in flight or docked.',
    ],
    changed: [
      'On a computer, space now starts in third person. Phones still start in the isometric view.',
      'The game remembers the space view you last picked.',
      'On wide screens the cockpit fills the whole width.',
    ],
  },
  {
    date: '2026-11-28',
    name: 'Co-op story',
    build: 'D9M1QWR-',
    added: [
      'Co-op sessions now play the story: the host\'s campaign, with the whole party on every call.',
      'Replies are a party vote: every pilot picks, the majority wins and a tie goes to the host.',
      'Decisive fights start when the whole party is READY, or a little after the host is.',
      'Every pilot is paid each story reward in full, and story fights scale up for a bigger party.',
      'A story fight is only lost when the whole party is down at once.',
      'Co-op needs everyone on this build: older builds cannot join a session.',
    ],
    changed: [
      'Razz\'s skin tone is picked by colour alone, without names.',
    ],
    fixed: [
      'Over a planet you can fly, ENTER now takes you down to the surface instead of straight into its port.',
      'Its port is the main city down there: land at it to trade. Warp to a planet now stops over its surface.',
    ],
  },
  {
    date: '2026-11-28',
    name: 'itch.io',
    build: 'BSs_KYeS',
    added: [
      'Razzmatazz can now be played on itch.io too, multiplayer and the feedback form included.',
    ],
  },
  {
    date: '2026-11-24',
    name: 'Breathers',
    build: 'DaJw2sSf',
    added: [
      'The story takes a breather between chapters: the next call waits while you trade, take jobs and upgrade.',
      'The journal lists what to get done meanwhile, ticked off as you go; meet it all and the contact calls.',
      'CONTINUE THE STORY in the journal carries on at once, whenever you like.',
      'Meanwhile, ports offer well-paid jobs from the next contact\'s people.',
    ],
  },
  {
    date: '2026-11-24',
    name: 'Convoys',
    build: 'DBij0OyL',
    added: [
      'Escorts warp with you: CONVOY TO in the map jumps you both to her destination on the client\'s drive.',
      'Convoy jumps cost you no fuel and set no cooldown.',
      'Raiders now interdict a convoy partway along its jump: fight them off, then jump on.',
    ],
  },
  {
    date: '2026-11-24',
    name: 'Fair fights',
    build: 'B2Ra1GxS',
    added: [
      'Story fights are no longer lost to one death: shot down, you recover at the last dock and can try again.',
      'Before a decisive fight you are told what is at stake, and it waits until you answer READY.',
      'The journal and HUD mark decisive fights, with the hull and upgrades the game recommends.',
      'Halvarn\'s enforcers come in waves, and allies you have earned join you against the Ashgrave.',
      'Hitting the Bellows knocks the Ashgrave\'s shields out for a while: a window to board her.',
      'Story payouts are doubled, so a destroyer is within reach by the last chapter.',
      'After THE LONG GAME, Halvarn can be hunted down: a new chapter, with its own ending.',
      'Story hunters come back after a trip down to a planet, and the endings follow what really happened.',
    ],
  },
  {
    date: '2026-11-24',
    name: 'Wide sectors',
    build: 'BGtGmYw0',
    added: [
      'Every sector is laid out two and a half times as large: more space between stations, planets and fields.',
      'Warp fuel per jump and rewards are unchanged; old saves are moved onto the new layout.',
      'Shielded ships flare with a glowing blue shell where they are hit; the hit that drops the shields shatters it.',
      'Boarded ships and the hive have charging points: hold USE at one to refill your battery.',
      'With the battery low the HUD points to the nearest charging point.',
      'Co-op needs everyone on this build: older builds cannot join a session.',
    ],
  },
  {
    date: '2026-11-24',
    name: 'Trade-ins',
    build: 'Cz0s0LMc',
    fixed: [
      'Rocks no longer hit a ship in warp, from the charge to the arrival.',
      'Docking short of a delivery\'s goods tells you how many more are needed.',
      'Buying the missing goods at the delivery\'s own port completes the contract at once.',
    ],
    changed: [
      'Trading in a hull, or leaving it for a prize, now pays back half of what its systems upgrades cost, as guns do.',
      'The shipyard shows how much of its trade-in offer is your systems.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Code review',
    build: 'DqXogEhM',
    fixed: [
      'A boost held as the docking autopilot took over no longer drains the meter in port.',
      'Shot down mid-stunt, the new ship no longer carries the stunt on.',
      'A co-op guest coming back keeps their gold or chrome paint, true hull damage and Razz.',
      'The hosting lobby no longer closes a session that is still opening when you press Enter.',
      'Bug lancers let go of a pilot who goes into the hive or lands.',
      'Title music no longer stays muffled after quitting from the pause menu.',
      'The glow round thick lasers no longer vanishes against open space.',
      'Resizing the window no longer piles up painted cockpits in memory.',
      'Plus smaller fixes and a tidy-up of unused code from a full code review.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'The Seam',
    build: 'DbHXkY_w',
    added: [
      'Story: before the Ashgrave, Dr. Locke sends you down the Seam, a long cut in an ancient hull in the ring of Graxis.',
      'Slalom its barriers, barrel roll through its girders (or shoot them), and dodge rim guns firing on the beat.',
      'At its end the Bellows opens on the first beat of every bar: hit it while it is open before the cache wakes.',
      'Co-op parties fly the Seam together; anyone can practise it from OPTIONS, COMBAT TESTS.',
      'Co-op needs everyone on this build: older builds cannot join a session.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Market',
    build: 'B9u5f9Hd',
    fixed: [
      'Cargo promised to a delivery contract is marked in the market, and anything over it still sells.',
      'When a trade is refused the trader says why, instead of blaming your balance.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Warp and port',
    build: 'DntvF-hO',
    fixed: [
      'Docked at a station you no longer hear the ships fighting outside.',
      'Taking hits no longer sets a warp charge back.',
      'Caught charging the warp drive? Let go of the helm and push it again to break the charge off and fight or run.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Pad fixes',
    build: 'D7shw4YS',
    changed: [
      'Pad: the shoulder buttons turn the camera, and a sideways flick of the left stick jinks.',
      'Pad: d-pad up for the fast 180, left and right barrel roll, down the reverse kick.',
      'Pad: tap the view button for the map, hold it for help; click the left stick for the journal.',
      'CONTROLLER now sits under OPTIONS, CONTROLS.',
    ],
    fixed: [
      'Pad: B, START or the view button closes the help, instead of looping into the pause menu.',
      'Pad: a nudged or drifting right stick no longer takes over a menu with a pointer.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Gunner seats',
    build: '8pO7I1hJ',
    fixed: [
      'A gunner aboard a friend\'s warship can change battery now: A, D or S, or the stick.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Controllers',
    build: 'Bdry91uM',
    added: [
      'The whole game plays on a controller: every screen, the seats, ports, planets, the hive and multiplayer.',
      'Prompts show your pad\'s buttons (Xbox, PlayStation or Nintendo) and switch back when you use the keys.',
      'An on-screen keyboard for your name, session codes, chat and feedback.',
      'Rumble for shots on the beat, hits, boosts, the warp and landing; turn it down in the options.',
      'OPTIONS has a CONTROLLER page: steering, stick response, dead zone, invert, rumble and button swaps.',
      'A message when a pad connects or drops, and the game pauses if it drops mid-flight.',
    ],
    fixed: [
      'A saved difficulty is kept when you reload.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Fixed to the hull',
    build: 'B1Sz2LFD',
    fixed: [
      'In first person the cockpit or bridge is fixed to the hull: it banks, rolls and flips with your ship and its bow.',
      'Space turns round you instead, and aiming follows the rolled view.',
      'A gunner\'s turret ring stays fixed to the deck while the gun turns.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Own cockpits',
    build: 'nBrJzUXU',
    added: [
      'Every hull has its own cockpit or bridge now, each still in its race\'s style.',
      'Fighters get a gunsight and an arm switch; shuttles and freighters seat a co-pilot beside you.',
      'Transports watch the hold on a camera; freighters fly from tall glass with eyebrow windows.',
      'Destroyers fight from a narrow attack bridge, battlecruisers from armoured slits round a gunnery station.',
      'Carriers look down from a high well with launch boards; dreadnoughts command from two tiers round a plot table.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Bridge crew',
    build: 'CJ3NPUz6',
    fixed: [
      'Bridge crews show at their stations, heads and shoulders above the consoles.',
      'Morvak and Dreyne freighters no longer show a glowing strip of their own hull across the view.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Cockpits',
    build: 'Dk0wST4q',
    changed: [
      'Every race flies from its own cockpit and bridge: Helios arches, Kaelos crystal, Ixara honeycomb, and more.',
      'Cockpits grow with the hull, from a fighter\'s canopy to a hauler\'s cab; bridges from a frigate\'s to a dreadnought\'s.',
      'From every seat you look down on your own bow, and on a warship her forward turrets turn and fire in view.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Turrets',
    build: 'CI7IavVv',
    fixed: [
      'A warship\'s turrets stay on her hull while she docks, lands or dives to a planet; they used to float off.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Corwin\'s recorder',
    build: 'DHC5BRjb',
    added: [
      'A story detour after Graxis: Locke traces Corwin\'s last ping to the ground on LUMEN SHARD. Go down, or not.',
      'Bring down the broodmother, then find Corwin\'s recorder in the heart of the hive.',
      'What it holds changes what Halvarn can say to you, and every ending.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Warp',
    build: 'Dt54tLrO',
    changed: [
      'Gate jumps and the warp drive go to first person: streaks past the canopy, then the tunnel and the white-out.',
      'The warp keeps the beat: streaks pulse, rings launch and the last flash lands on it.',
      'After you arrive the camera goes back to the view you had, unless you changed it on the way.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'The hive',
    build: 'V3BLj0Yl',
    added: [
      'Land at the hive mouth on LUMEN SHARD and go in on foot: dark caves lit by your lamp and glowing growths.',
      'Shoot through resin membranes, burn egg clutches before they hatch, and fight crawlers, spitters and guardians.',
      'Deep in the heart a relic is sealed in resin. Cutting it free wakes the whole hive: hold the heart.',
      'Carry it out for 1200 CR, with XENO RESIN from every clutch. Die and you wake in orbit to try again.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Race pages',
    build: 'BoZadfN5',
    added: [
      'New-game race pages: each race\'s background, how they build ships, their factions and who should fly them.',
      'Each race\x27s ship special explained: what it does, how long it lasts, its recharge, the key and a tip.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Starters',
    build: 'CknDhZfR',
    changed: [
      'A new pilot starts in a fighter, a shuttle or a transport of any race; warships are bought later.',
      'In a session, a new pilot picks a race and one of those three hulls.',
      'Cruisers and bigger move and turn much faster: a dreadnought is slow, no longer stuck.',
    ],
    fixed: [
      'Sound no longer stays silent for a whole visit when your headphones or speakers switch as the game starts.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Bugs',
    build: 'DotqedEN',
    added: [
      'Giant flying bugs over LUMEN SHARD: skitter swarms that bite through shields, acid spitters, diving lancers.',
      'The broodmother rises from the cloud at the hive mouth: three phases, gland sacs to burst, a final charge.',
      'Roll to dodge a lancer\'s dive. Bug kills pay bounties to the party and can drop XENO RESIN, a new good.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Ship touch-ups',
    build: 'Bvsy47Mz',
    changed: [
      'Fighters, shuttles and transports end in one bold, glowing drive, easier to read from behind.',
      'Ossar hulls are deeper and chunkier: plated two-tier pontoons, heavier tool arms and gantries.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Combat tests',
    build: 'DXKBkYhG',
    added: [
      'COMBAT TESTS in the title\'s OPTIONS: try any matchup, from a duel to the Ashgrave, at any difficulty.',
    ],
    changed: [
      'Busy fights draw about a quarter faster.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Polish',
    build: 'H0XvLx4h',
    changed: [
      'First person: the dash and consoles have depth, and every hull sees its own nose ahead, fighters included.',
      'The turret sight shows its reload and the beat it fires on.',
      'Wide hulls glide in outside a station\'s arms and slide alongside the berth.',
    ],
    fixed: [
      'A cloaked ship now looks cloaked to her own crew.',
      'Big hulls no longer pass through a station on the way into a berth.',
    ],
  },
  {
    date: '2026-11-23',
    name: 'Difficulty',
    build: 'BcQvxRlv',
    added: [
      'Difficulty: EASY, NORMAL, HARD or ACE, in OPTIONS and when you start a new game. In a session the host\'s rules.',
      'A new game picks a race, then any of its hulls from fighter to dreadnought (less money for a bigger hull).',
    ],
    changed: [
      'Pirates fight back: fighters turn and fight, boost and jink, and gangs flank you while one draws your fire.',
      'A solo frigate is a long, hard fight: you need upgrades to win it. A fighter\'s guns do little to warship hulls.',
      'The shuttle is sturdier: a hauler that can hold its own against a lone pirate.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'Longer fights',
    build: 'Be13Mbiq',
    changed: [
      'Fights last longer: hulls and shields are tougher, with a real shields-down stretch (the boarding window).',
      'Your nose guns hit for less and pirates shoot back harder; warships hold range and turn broadside.',
      'Light hulls make attack passes and break away. A held missile rack fires every fourth beat.',
      'Repairs and bounties cost what they did.',
    ],
    fixed: [
      'Nose guns converge on your aim: on the new wide hulls both shots could pass either side of a fighter.',
      'Warship laser turrets no longer miss small craft.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'In the seat',
    build: 'C5LA1kpK',
    added: [
      'First person in real 3D: your ship\x27s own bow under the bridge glass, and window frames with depth.',
      'Crew a warship\x27s battery in first person and you sit in the turret, barrels swinging to your aim.',
      'The world keeps the beat: station, gate, engine, HUD, pickup, planet and deck lights pulse with the music.',
      'Doors, docking clamps, missile locks and gate jumps land on the beat (Options > Display > World Pulse).',
      'TAKE COMMAND of a ship you capture right from her deck, with a YES / NO check before your old ship goes.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'Upgrades',
    build: 'BRrQo8cN',
    added: [
      'An UPGRADES tab at shipyards: SHIELDS, ENGINES, the new THRUSTERS (turning) and BOOST.',
    ],
    changed: [
      'Each upgrade Mk is felt more: at MK III shields +60%, engines +30% speed, thrusters +40% turn, boost +60%.',
      'Your old ENGINES level carries over to THRUSTERS too.',
    ],
    fixed: [
      'Light hulls too wide for a landing pad dock at a berth alongside instead of clipping the station.',
      'Boarding the widest hulls no longer gives a deck twice the usual size.',
      'The fit button shows what a swap pays you as +CR instead of a double minus.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'Focus',
    build: 'RoljRxZC',
    fixed: [
      'Depth of field keeps nearby stations and ships sharp: only the far scenery softens.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'Light show',
    build: 'CXCPIA4S',
    added: [
      'Maneuvers light up on the beat: glowing ribbons on a barrel roll, a shockwave on the 180.',
      'A retro blast on the reverse kick, and afterimages and hot sparks on the jink.',
    ],
    changed: [
      'Depth of field is gentler (60% less blur when zoomed in).',
    ],
  },
  {
    date: '2026-11-22',
    name: 'New fleet',
    build: 'DxlCjM8U',
    changed: [
      'Every race\'s ships are rebuilt in a shape of their own: all 90 hulls, fighter to dreadnought.',
      'Helios sun rings, Nadir truss ladders, Vex sickles, Ossar tool frames, Thyren mantas and Kaelos crystal stars.',
      'Morvak scrap clumps, Dreyne art-deco liners and Ixara insects.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'Boarding views',
    build: 'BLw2O-Xn',
    added: [
      'Two views aboard a boarded ship: TOP-DOWN and ISOMETRIC (keys 1 and 2, or C to swap; VIEW on touch; Y on a pad).',
    ],
    changed: [
      'Aboard, people are smaller and the walls are thin partitions, so the rooms read as rooms.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'Steady guns',
    build: 'D0Yi2bQ8',
    changed: [
      'Weapons keep a steady beat: lasers on each eighth note, cannons on each beat, a held missile rack every other beat.',
      'In a session your pilot is kept by a key on this device: the same name on another device joins as a new pilot (NAME 2).',
      'Trying to join a full session now ends with THE HOST DID NOT ANSWER.',
      'The feedback form says when a session screenshot can show other pilots\' names and chat.',
    ],
    fixed: [
      'Guns no longer speed up and slow down with the drums.',
      'On the title, the save line under CONTINUE no longer runs into NEW GAME.',
      'A session holds up against a guest who floods it or sends broken data.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'Arcades',
    build: 'Dl239cRw',
    added: [
      'Arcades at some ports: play STARHAND DELUXE again (FLIGHT, WARSHIP or BOARDING) and chase a best score.',
      'A LEAVE SIM button in the simulator.',
      'Musical weapons: shots play in the song\'s key, lasers climbing the chord (Options > Sound).',
      'CHANGELOG in the title and pause menus: what each build added, changed and fixed.',
    ],
    fixed: [
      'Weapons land right on the beat, for guests too, and a busy fight no longer drops your own shots\' sounds.',
      'A guest joining with a broken pilot can no longer freeze the session.',
    ],
  },
  {
    date: '2026-11-22',
    name: 'Planets',
    build: 'T_m6Qchc',
    added: [
      'Planets: fly down to seven inhabited worlds and Lumen Shard, with 23 cities to fly between.',
      'Cities with goods of their own, contracts and shuttles, a patrol contract, and a chart of the surface.',
      'In a session the party goes down to a planet and back up together.',
    ],
    changed: [
      "Missiles leave a warship ahead or abeam and turn for the target: no need to face it.",
      'Hold F (MSL by touch, B on a pad) to keep missiles firing on the beat; a tap fires one salvo.',
    ],
    fixed: [
      'A missile press between beats is no longer lost: it launches on the next beat.',
      'Warship guns sound on their own beat.',
    ],
  },
  {
    date: '2026-11-21',
    name: 'Titans',
    build: 'DyTKeq-e',
    added: [
      'Titans: rare faction flagships that travel with escorts and a fighter wing.',
      'Three massive derelicts out in the sectors.',
      'Carriers and dreadnoughts launch a fighter wing (L).',
      'Boarding by touch: a move stick, FIRE with aim assist, tap to fire, USE, MENU and finger-sized hack pads.',
      'Boarding with a gamepad: move and aim on the sticks, everything else on the buttons.',
      'Flight school: a warship lesson (helm, turrets, targeting, locks) and a short boarding lesson.',
    ],
    fixed: [
      'Music and sound effects volumes are separate again: each setting stands alone.',
      "Clicking a setting's < turns it down and > turns it up.",
      'Big ships partly off the edge of the screen no longer vanish.',
    ],
  },
  {
    date: '2026-11-21',
    name: 'Guns and gear',
    added: [
      'Ship upgrades: shields, engines and boost, in three Marks at the shipyard.',
      'Warship guns keep the beat: cannons, missile launchers and laser turrets that fire pulsing beams.',
      "The warship helm shows each battery's arc, and the HUD lists the guns aboard.",
      'Boarding gear: personal kit and an arms shop, with batteries for suits and energy guns.',
      "Razz's skin tone: six to choose from at a new game or in OPTIONS > RAZZ.",
      'Free camera on desktop: drag with the right mouse button to swing the view (OPTIONS > DISPLAY).',
      'Depth of field: the scene softens around your ship as the camera zooms in (OPTIONS > DISPLAY).',
      'A BUG report in FEEDBACK can include a screenshot of the game.',
    ],
    changed: [
      'Targeting: the middle mouse button picks a target and T steps through them, nearest first. Chat moved to Y (or /).',
      'Cruisers and bigger warships carry more guns, and cannons fire faster.',
      'A missile lock needs a launcher, and it stays your target until you pick another.',
      'Boarding: clearer decks; hold the bridge and defeat the last of the crew to capture a ship.',
      'Stations are half the size, and their docks are busier: ships in port from the start, staying longer.',
      'Turrets are smaller.',
      'Idle raiders stay near where they came in.',
    ],
    fixed: [
      'Boarding: sprint no longer flickers on and off when you are out of breath.',
    ],
  },
  {
    date: '2026-11-21',
    name: 'Feedback',
    build: 'DEwPvLF2',
    added: [
      'FEEDBACK on the title menu and in OPTIONS: send a bug, an idea or anything else straight to the maker.',
      "Choose Razz's look: male or female.",
      'Razz walks between the ship and the port.',
      'Gold and chrome ships: rare elite enemies, and a paint job at the shipyard.',
      'Docking points: ships fly to pads and berths of their own, and other ships dock too.',
    ],
    changed: [
      'Sectors are more spread out: no station sits on a planet, and nothing crowds the map.',
      'The sector map is calmer, with whole labels and the key when you want it.',
      'OPTIONS is split into short pages.',
      'Boarding: a docking port you cannot miss, and rooms and fights that are easier to read.',
    ],
    fixed: [
      "Boarding: when it is time to go, the airlock's LEAVE comes first, not a locked door beside it.",
    ],
  },
  {
    date: '2026-11-21',
    name: 'Cockpits',
    added: [
      'Cockpit and bridge views: a wider view, cleaner surfaces and instruments you can read.',
      'MUTE on the touch controls, and U on a keyboard, to silence everything.',
      'Stations float in space, with moving parts.',
      'Razz is in every port room, and the repair bay is at true scale.',
    ],
    changed: [
      'Help (H) has tabbed pages, one control a line on keycaps, and it pauses a single-player game.',
      'Touch: BOOST, SPECIAL and MISSILE stand up the right edge, clear of the comms and chat.',
      "Saves: CONTINUE hosts your session again after a reload, and guests keep their pilot.",
    ],
  },
  {
    date: '2026-11-21',
    name: 'Flight school',
    added: [
      'Play on phones and foldables: hold the phone sideways and fly by touch, with aim assist.',
      'Gamepads: fly and work the menus with a controller.',
      'Flight school: a new game opens with an arcade flight sim that teaches the controls.',
      'The pause menu shows your session code, with SHARE INVITE to send friends a link.',
    ],
    changed: [
      'All eight space stations are rebuilt.',
      'Boarding is harder: capital ships carry bigger crews, and they muster against a bigger party.',
      'Warp: hostile ships nearby slow the drive instead of blocking it.',
      'Gunners pick the battery they crew; the helm keeps the forward guns.',
    ],
    fixed: [
      'A friend can always join you aboard a ship you have boarded.',
    ],
  },
  {
    date: '2026-11-21',
    name: 'New fleet',
    added: [
      "A new fleet: 90 ships of the game's own, sleek and colourful.",
      "Race specials: every race's ships carry a device of their own, used with Z: a cloak, an EMP, drones and more.",
      'The mouse pointer shows over the title and pause menus.',
    ],
    changed: [
      'The game is now called Razzmatazz.',
      'Every sound effect is a new take.',
    ],
  },
  {
    date: '2026-11-21',
    name: 'Launch',
    added: [
      'The first public build of Razzmatazz.',
      'Fly, trade, fight and board ships across five sectors joined by jump gates.',
      "Razz's branching story, The Inheritance, with an opening and a starter ship.",
      "Co-op for up to four pilots: host a session, share its code, and fly together.",
      "Crew a friend's warship as a gunner, or board a ship together.",
      'Session chat, and a panel that shows how your teammates are doing.',
      'Evasive moves: a barrel roll, a fast 180, a reverse kick and a jink that drops flares.',
      'Lawful ships let a stray shot go, but keep firing and they fight back; weak ships run.',
      'A new jump gate, with a turning ring.',
    ],
  },
];

/** Which entry the running build is: the one with its build id, else the newest if it has none; -1 if neither. */
export function currentEntry(build: string, log: ChangelogEntry[] = CHANGELOG): number {
  const i = log.findIndex((e) => e.build === build);
  if (i >= 0) return i;
  return log.length > 0 && !log[0].build ? 0 : -1;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** '2026-11-21' as '21 NOV 2026' (read from the string, so no time zone can move the day). */
export function showDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  return `${+m[3]} ${MONTHS[+m[2] - 1] ?? '?'} ${m[1]}`;
}
