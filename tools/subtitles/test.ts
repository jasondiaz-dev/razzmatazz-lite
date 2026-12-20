import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { followVoice, preloadVoices, skipVoice, stopVoice, voiceCovers, voiceProgress } from '../../src/audio/voice';
import { sound } from '../../src/audio/sound';
import { loadPrefs, savePrefs } from '../../src/core/controls';
import type { Input } from '../../src/core/input';
import type { World } from '../../src/game/world';
import type { FrameBuffer } from '../../src/render/framebuffer';
import { GameMenu, type MenuOptions } from '../../src/ui/gameMenu';
import { commsRect, commTextShown } from '../../src/ui/menus';

let saved: string | null = null;
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } },
});
assert.equal(loadPrefs().subtitles, undefined);
savePrefs({ ...loadPrefs(), subtitles: true });
assert.equal(loadPrefs().subtitles, true);
savePrefs({ ...loadPrefs(), subtitles: false });
assert.equal(loadPrefs().subtitles, undefined);
assert.equal(Object.hasOwn(JSON.parse(saved!), 'subtitles'), false);

for (const pref of [undefined, false, true]) {
  assert.equal(commTextShown(pref, false), true);
  assert.equal(commTextShown(pref, true), pref === true);
}
const fb = { width: 320, height: 240 } as FrameBuffer;
const world = { story: {
  speaker: 'mara', line: 0, text: 'A long line over the comm. '.repeat(10), replying: true, said: 'YES',
} } as unknown as World;
const shown = commsRect(fb, world)!;
const hidden = commsRect(fb, world, false, null, 0, true)!;
assert.deepEqual(hidden.lines, []);
assert.equal(hidden.textTop, shown.textTop - 7);
assert.ok(hidden.h < shown.h);
assert.deepEqual(commsRect(fb, world, false, { text: 'A hail' }, 0, true)?.lines, ['A hail']);

let toggles = 0;
const menu = new GameMenu('pause', {
  sharp: () => false, outlines: () => false, dof: () => true, worldPulse: () => true, freeCam: () => false,
  subtitles: () => toggles % 2 === 1, subtitlesToggle: () => { toggles++; },
} as unknown as MenuOptions);
menu.page = 'display';
const display = menu as unknown as { items(): { id: string; label: string; value?: string }[]; sel: number };
display.sel = display.items().findIndex((item) => item.id === 'subtitles');
assert.equal(display.items()[display.sel].label, 'SUBTITLES');
assert.equal(display.items()[display.sel].value, 'OFF');
const input = { pressed: (key: string) => key === 'ArrowRight', down: () => false, unpress: () => {} } as unknown as Input;
menu.handle(input, -100, -100, false);
assert.equal(toggles, 1);
assert.equal(display.items()[display.sel].value, 'ON');

let muted = false, level = 1, available = true, stopped = 0, faded = 0;
let clock = 0;
Object.defineProperty(performance, 'now', { value: () => clock });
const meter = { connect: () => {}, disconnect: () => {} };
const gain = { gain: { value: 0, setTargetAtTime: () => { faded++; } }, connect: () => meter };
const source = { onended: () => {}, connect: () => gain, start: () => {}, stop: () => { stopped++; } };
const ac = {
  currentTime: 10, createBufferSource: () => source, createGain: () => gain,
  createAnalyser: () => meter, decodeAudioData: async () => ({ duration: 2 }),
};
Object.defineProperties(sound, {
  context: { get: () => available ? ac : null }, speech: { get: () => ({}) },
  muted: { get: () => muted }, level: { get: () => level },
});
let resolveLate: ((response: Response) => void) | undefined;
globalThis.fetch = async (url) => {
  if (String(url).endsWith('manifest.json')) return Response.json({
    'mara|hello': 'hello.mp3', 'mara|broken': 'broken.mp3', 'mara|slow': 'slow.mp3',
  });
  if (String(url).endsWith('broken.mp3')) return new Response(null, { status: 404 });
  if (String(url).endsWith('slow.mp3')) return new Promise<Response>((resolve) => { resolveLate = resolve; });
  return new Response(new Uint8Array(1));
};

preloadVoices();
followVoice('mara', 'hello');
assert.equal(voiceCovers('mara', 'hello'), false);
assert.equal(voiceProgress('hello'), -1);
await setImmediate();
followVoice('mara', 'hello');
assert.equal(voiceCovers('mara', 'hello'), true);
assert.equal(voiceCovers('razz', 'hello'), false);
assert.equal(voiceProgress('other words'), -1);
assert.equal(voiceProgress('hello'), 0);
await setImmediate();
ac.currentTime += 1;
assert.equal(voiceProgress('hello'), 0.5);
source.onended();
assert.equal(voiceProgress('hello'), 1);
assert.equal(voiceCovers('mara', 'hello'), true);
for (const state of ['mute', 'volume', 'context']) {
  muted = state === 'mute';
  level = state === 'volume' ? 0 : 1;
  available = state !== 'context';
  assert.equal(voiceCovers('mara', 'hello'), false);
  assert.equal(voiceProgress('hello'), -1);
}
muted = false; level = 1; available = true;

stopVoice();
followVoice('mara', 'hello');
await setImmediate();
skipVoice();
assert.equal(stopped, 1);
assert.equal(faded, 1);
assert.equal(voiceCovers('mara', 'hello'), true);
assert.equal(voiceProgress('hello'), 1);

followVoice('mara', 'broken');
assert.equal(voiceProgress('broken'), 0);
await setImmediate();
assert.equal(voiceCovers('mara', 'broken'), false);
followVoice('mara', 'slow');
assert.equal(voiceProgress('slow'), 0);
clock += 1201;
followVoice('mara', 'slow');
assert.equal(voiceCovers('mara', 'slow'), false);
resolveLate?.(new Response(new Uint8Array(1)));
await setImmediate();
assert.equal(voiceProgress('slow'), -1);
followVoice('mara', 'unrecorded');
assert.equal(voiceCovers('mara', 'unrecorded'), false);
console.log('Subtitles preferences, display, comms layout and voice pacing passed.');
