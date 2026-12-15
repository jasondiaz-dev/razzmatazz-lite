/**
 * The story's gate fights as the gate tests and the turret tuning stage them: a pilot's hull of any class
 * against the chapter's own enemies (`spawnStoryShips`). Shared by tools/gate/test.ts and tools/autos/tune.ts.
 */
import { deepEqual, ok } from 'node:assert/strict';
import { C_FIGHTER } from '../../src/game/races';
import type { Scenario, Staged } from '../../src/game/scenarios';
import type { World } from '../../src/game/world';

/** A lone pilot in a hull of this class, with nothing staged against them (the fight brings its own enemies). */
export function scenario(cls: number, key: string, limit: number): Scenario {
  return { key, name: key, a: [{ cls, pilot: true }], b: [], limit };
}

/** The story's own enemies for a fight: one Helios fighter, added to side B. */
export function storySetup(kind: 'tail' | 'enforcers'): (w: World, st: Staged) => void {
  return (w, st) => {
    const first = w.ships.length;
    ok(w.spawnStoryShips(kind), kind);
    const enemies = w.ships.slice(first);
    deepEqual(enemies.map((s) => s.cls), [C_FIGHTER], kind);
    st.b.push(...enemies);
  };
}
