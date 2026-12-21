import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setImmediate } from 'node:timers/promises';
import { sound } from '../../src/audio/sound';
import { followVoice, preloadVoices, skipVoice, stopVoice, voiceKey, voiceMouth, voiceProgress, voiceSaid, voiceSpeaker } from '../../src/audio/voice';
import { Opening } from '../../src/ui/opening';

const enter = { pressed: (code: string) => code === 'Enter' };

function start(look: 'm' | 'f'): Opening {
  const opening = new Opening();
  opening.pickLook(look);
  assert.deepEqual(opening.voice, { who: '', text: '' });
  opening.confirmLook();
  opening.update(6);
  opening.update(3);
  assert.equal(opening.phase, 'grumble');
  return opening;
}

assert.equal(voiceSpeaker('razz', 'm'), 'razz-m');
assert.equal(voiceSpeaker('razz', 'f'), 'razz-f');
assert.equal(voiceSpeaker('telk', 'f'), 'telk');
const groups: { beat: string; path: string; lines: { who: string; say: string }[] }[] =
  JSON.parse(execFileSync(process.execPath, ['.gallery/voices-lines.mjs'], { encoding: 'utf8' }));
const openingScript = groups.find((group) => group.beat === 'opening' && group.path === 'opening');
assert.ok(openingScript);
assert.deepEqual(new Set(openingScript.lines.map((line) => line.who)), new Set(['telk', 'razz']));

for (const look of ['m', 'f'] as const) {
  const heard = new Set<string>();
  for (let path = 0; path < 4; path++) {
    const opening = start(look);
    let question = 0, serial = 0;
    for (let step = 0; step < 80 && opening.phase !== 'leave'; step++) {
      const { who, text } = opening.voice;
      if (opening.choosing) {
        // The last line stays on the channel while Razz chooses: its take still covers its words.
        assert.ok(who && text);
        assert.equal(opening.serial, serial);
        opening.choose(question++ === 0 ? path % 3 : path % 2);
      } else if (who) {
        assert.ok(opening.serial > serial);
        serial = opening.serial;
        heard.add(voiceKey(who, text));
        opening.update(20);
        opening.advance();
      } else {
        if (path === 3 && opening.phase === 'hangup') opening.flags.length = 0;
        opening.update(2);
      }
    }
    assert.equal(question, 2);
    assert.equal(opening.phase, 'leave');
  }
  const fullName = look === 'm' ? 'Rasputin' : 'Rasputina';
  const exported = openingScript.lines.map(({ who, say }) =>
    voiceKey(voiceSpeaker(who, look), say.replace('{fullname}', fullName)));
  assert.deepEqual(heard, new Set(exported));
}

let stopped = 0, started = 0;
const meter = { connect: () => {}, disconnect: () => {} };
const gain = { gain: { value: 0, setTargetAtTime: () => {} }, connect: () => meter };
const source = { connect: () => gain, start: () => { started++; }, stop: () => { stopped++; } };
const ac = {
  currentTime: 10, createBufferSource: () => source, createGain: () => gain,
  createAnalyser: () => meter, decodeAudioData: async () => ({ duration: 2 }),
};

const opening = start('f');
opening.update(20);
opening.advance();
opening.update(2);
opening.update(20);
opening.advance();
opening.update(2);
assert.equal(opening.phase, 'call');
const { who, text } = opening.voice;
const next = opening.nextVoice!;
const serial = opening.serial;
const fetched: string[] = [];
globalThis.fetch = async (url) => {
  const path = String(url);
  if (path.endsWith('manifest.json')) return Response.json({
    [voiceKey(who, text)]: 'call.mp3',
    [voiceKey(next.who, next.text)]: 'next.mp3',
  });
  fetched.push(path.split('/').at(-1)!);
  return new Response(new Uint8Array(1));
};

let muted = false;
preloadVoices();
await setImmediate();
Object.defineProperties(sound, {
  context: { get: () => ac }, speech: { get: () => ({}) },
  muted: { get: () => muted }, level: { get: () => 1 },
});
assert.equal(opening.hidesWords(false), false);
followVoice(who, text, serial, next);
await setImmediate();
assert.deepEqual(fetched, ['call.mp3', 'next.mp3']);
assert.equal(started, 1);
assert.equal(opening.hidesWords(false), true);
assert.equal(opening.hidesWords(true), false);

ac.currentTime += 1;
opening.paceVoice(voiceProgress(text));
assert.equal(voiceProgress(text), 0.5);
assert.equal(opening.waiting, false);
opening.handle(enter, null, false);
assert.equal(stopped, 1);
assert.equal(voiceProgress(text), 1);
// Said (or skipped), the line is still a voiced one: the mouth rests and the typewriter's babble keeps quiet.
assert.equal(voiceMouth(text), 0);
assert.equal(opening.serial, serial);
assert.equal(opening.waiting, true);
// Said (skipped here): the call moves on by itself, after a breath rather than at once.
opening.moveOnSaid();
assert.equal(opening.serial, serial);
await new Promise((done) => setTimeout(done, 500));
opening.moveOnSaid();
assert.ok(opening.serial > serial);
assert.deepEqual(opening.voice, next);
followVoice(next.who, next.text, opening.serial);
await setImmediate();
assert.equal(started, 2);
assert.deepEqual(fetched, ['call.mp3', 'next.mp3']);
// A line still being said, and one with the sound off, wait (the second for ENTER).
assert.equal(voiceSaid(next.text), false);
const nextSerial = opening.serial;
skipVoice();
muted = true;
// With the sound off the words come back, and with them the babble.
assert.equal(voiceMouth(next.text), -1);
await new Promise((done) => setTimeout(done, 1300));
opening.update(20);
opening.moveOnSaid();
assert.equal(opening.serial, nextSerial);
muted = false;
stopVoice();
assert.equal(opening.hidesWords(false), false);

console.log('Razz voices, opening subtitles and skip, transcript coverage, prefetch, and lines moving on once said passed.');
