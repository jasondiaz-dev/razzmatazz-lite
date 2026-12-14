/**
 * The story's five keys (docs/story/WRITERS-GUIDE.md). A story beat hands each one over when it finishes (any
 * outcome); the key then opens a region, a shop's stock, a planet dive or a boarding while the campaign runs.
 * Free play, arenas and finished campaigns ignore them (World.keyHeld).
 */
export type KeyId = 'codes' | 'clearance' | 'skimmer' | 'clamp' | 'chart';

export const KEYS: Record<KeyId, { name: string; grants: string[]; heldFrom: number }> = {
  codes: { name: 'JUMP CODES', grants: ['manifest_lead', 'broker'], heldFrom: 6 },
  clearance: { name: 'NAVY CLEARANCE', grants: ['reyes', 'broker'], heldFrom: 6 },
  skimmer: { name: 'CLOUD-SKIMMER FIELD', grants: ['glasswake'], heldFrom: 6 },
  clamp: { name: 'BOARDING CLAMP', grants: ['wreck'], heldFrom: 8 },
  // (Held by the flag or by completion only: no stage is ever 12.)
  chart: { name: "CORWIN'S CHART", grants: ['ghost_signal'], heldFrom: 12 },
};

export const KEY_IDS = Object.keys(KEYS) as KeyId[];

/** The key a beat hands over when it finishes, as a flag. */
export const keyFlag = (id: KeyId): string => `key:${id}`;

/** The shield bonus a party ship carries while the skimmer field is held. */
export const SKIMMER_SHIELD = 1.15;
