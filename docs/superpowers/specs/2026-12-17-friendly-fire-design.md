# Friendly fire: a stray shot asks, it does not hurt (2026-12-17)

## Why

A pilot's own guns could hit any lawful ship, and every hit cost standing. A dreadnought's spread of turrets, flak and
rails near a busy station drained a race's standing to -100 without the player meaning any of it, and then that race's
stations refused to dock her. Players who want to be bad should still be able to: being bad becomes a choice, not an
accident.

## What the player sees

- A pilot's shot (nose guns, mounts and their flak, rails, lasers, missiles, the mass driver) that meets a FRIENDLY lawful
  ship does no harm and flies on through, to whatever is behind her.
- That ship hails the pilot on the comms strip (where pirate shouts show): `<SHIP>: WATCH YOUR FIRE` (the line players
  already know), with two replies, in the user's words:
  - `1  OH, I AM SORRY`
  - `2  DIE, VILE SCUM!`
  Answered with 1 or 2 (while the hail is up those keys answer it, not the camera views), a click or a tap.
- SORRY, or no answer within 8 s: nothing happens. No standing is lost; her hull is untouched; the pilot's shots keep
  passing through her. The same ship does not ask this pilot again for 30 s.
- DIE, VILE SCUM!: she turns on the pilot as a provoked ship does today: `<SHIP> RETURNS FIRE`, -0.6 standing, nearby
  patrols of her race join (callPatrols). While the fight lasts the pilot's shots hit her, at the usual costs (-0.6 a
  hit, -15 a kill), and she can be boarded and seized once her shields are down. The fight ends as a provoked ship's
  does (20 s without a hit, the pilot long gone or far off), though a ship running from the pilot is not away while the
  pilot's shots still land on her. Then she is friendly again, and a stray shot has her asking again. A carrier's
  fighter or a titan's escort told to die takes her whole group with her (the mother is provoked).

## Which ships

- FRIENDLY means: role merchant or patrol, not a pilot's (nor a pilot's wing or drone), not captured or a wreck, and not
  hostile to the shooting pilot (World.hostile: not provoked by her, her race's standing above -50). Through hostile(), an
  NPC carrier's fighters and a titan's escorts follow their mother.
- A ship already hostile (fighting her, or her race hates the pilot) takes hits as before: no hail, and no
  "WATCH YOUR FIRE" line from a ship that is already shooting at her.
- Story ships (tag 'vip': Mara's LANTERN; 'ally': the finale's allies) only warn: the hail has no replies, so the story
  cannot be broken. Contract ships (an escort, a distress call) get both replies; betraying one fails the contract.
- Pirates, bosses, fauna, captured ships and debug wrecks: unchanged.

## Around the edges

- Null Pulse spares friendly lawful ships (no shields stripped, no standing). Harpoon will not latch onto a friendly
  ship: it hails instead.
- A gunner aboard a friend's warship is judged by her own standing and grudges. A friendly ship her shot went through
  only warns her (no replies, as a story ship): a gunner does not start a war for the warship she rides in. Her shots
  also land on a ship fighting the warship, she can lock it, and it ticks as any enemy hit does; that is the helm's
  quarrel, so her hits cost her nothing and keep it going as the helm's own would, and her kill of such a ship costs
  the helm the usual standing (decided as she is shot down, for a capital that burns a while before she goes up).
- A missile whose target is no longer one its pilot may hit stops homing.
- Auto turrets still never shoot lawful ships (unchanged).
- Co-op: each pilot is hailed and answers for herself (a guest's answer goes to the host as a request naming the ship,
  taken for that ship's hail only); a ship one pilot declared war on is hostile to that pilot only, and one that two
  pilots told to die fights both (Ship.foes). Each of those quarrels ends on its own: a pilot who dies, docks, lands,
  jumps out or leaves is out of it at once, one who stays far off (over 2500) for 6 s without landing a hit is out
  of it and told she STANDS DOWN, as the pilot the ship is after is, and a ship that gets away from the pilot she ran
  from goes on fighting the other. A ship running from a pilot has not got away while that pilot's shots still land
  on her, from however far: she has got away once she is beyond 2,500 and that pilot's last hit (before or during the
  flight, or her being turned on by DIE or a patrol's call if none has landed) is 6 s old. Hits by anyone else do not
  hold her. Guests are told which pilots each lawful ship lets through (SF_SPARES), and which of them she is fighting
  (SF_ANGRY), so everyone's shots show on their screens as they land on the host.
- By pad the d-pad's up and down answer while the hail is up (not the flip and the kick then); by touch, a tap on a
  reply (a finger that lands on it and lifts there within a moment: a thumb coming down on the row and held there
  answers nothing, and on the stick's half of the screen it is the stick, as ever, unless a thumb already holds the
  stick: then a finger there taps the reply). A tap that answers is never half of a double-tap jink. Every answer, key, click, tap or d-pad, counts only once the hail has been up a moment (0.75 s),
  so a click, a key or a kick meant for the fight is not an answer.

## Approaches considered

1. Hostile-only pass-through, no way to turn on a friendly ship (rejected: players who want to be bad could not be).
2. The T-selected ship is always fair game (rejected by the user: a selected escort would still eat strays).
3. Chosen (the user's): a stray asks, and the pilot's answer decides.

## Text

No new dialogue: `WATCH YOUR FIRE` and `RETURNS FIRE` are live lines; the two replies are the user's own words.
