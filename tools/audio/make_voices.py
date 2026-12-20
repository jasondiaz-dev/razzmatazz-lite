"""
Make the story characters' voices: lines spoken by ElevenLabs, then put through a worn-out comm channel
like the cockpit comms of a mid-90s space sim. The channel narrows the voice to a radio's band, crushes it
to a low sample rate and few bits, lays a breathing static under it with crackle and brief signal dips,
and opens and closes each transmission with a squelch.

Every paid response is kept untouched in tools/audio/voices/raw/ (named by a hash of voice, model,
settings and text, with a .json beside it saying what it is), so a re-run never buys a line twice:
change the channel and run again for free.

Run with the original game's audio environment (numpy, scipy, soundfile) and ffmpeg on PATH, with
ELEVENLABS_API_KEY set:
  "../Razzmatazz/tools/.audiocraft_env/Scripts/python.exe" tools/audio/make_voices.py test
writes tools/audio/voices/test/: for each candidate voice, Mara's test lines through the medium channel,
and one line through every strength of the channel (clean, light, medium, heavy), as .wav and .mp3.

  ... make_voices.py scene --who mara [--beats call il:deacon_price ep:locker side:ep_locker_dock ...] [--first N] [--buy]
voices a character's lines in those story beats for the game (src/audio/voice.ts plays them). The lines
come from the game itself (tools/audio/voicelines.ts), so the words are exactly what the comm shows. A
sentence the comm spreads over several lines is spoken as one take, so it keeps its flow, bought with a
timestamp for every character, put through the channel as one transmission, and cut where each comm line
ends: public/voice/<who>/<file>.mp3, listed in public/voice/manifest.json by speaker and exact words.
A line naming the pilot is made twice (Rasputin, Rasputina); a line naming the crew cannot be voiced and
keeps the babble. Without --buy it only says what it would buy.

  ... make_voices.py ab --voice valory-warm [--buy]
the same test lines in one voice on the full model and on the half-price Turbo model, back to back
through the same channel (one beep before the full model, two before Turbo), to hear whether Turbo is
good enough under the static.

  .../.voxcpm_env/Scripts/python.exe tools/audio/make_voices.py design --who locke [--force]
  .../.voxcpm_env/Scripts/python.exe tools/audio/make_voices.py cast --who local
  .../.voxcpm_env/Scripts/python.exe tools/audio/make_voices.py scene --who local [--device cuda] [--buy]
the local voices (everyone but Mara): VoxCPM2 on this machine, free, in its own environment (which also has
numpy, scipy and soundfile, so the whole script runs there). `design` makes a voice from its description in
DESIGNS and keeps the take as tools/audio/voice_refs/<voice>.flac; `cast` puts each voice's designed take and
first two story takes through the channel (tools/audio/voices/test/cast-local-medium.mp3); `scene` voices
their lines like Mara's, with each comm line spoken on its own, carrying on from the one before. --buy makes
them (it costs nothing but time: on the GPU a few times faster than real time, on the CPU about 2.5x slower).
Razz is made twice (razz-m, razz-f), and Corwin's recordings go through worn tape before the channel.

Shipping: lines made on a paid ElevenLabs plan carry its commercial licence (docs/hosting.md); the free
plan's are non-commercial. The key in use cannot read the plan, so check it on the account before
shipping any of these.
"""
import argparse
import contextlib
import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

import numpy as np
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "voices", "raw")
TEST = os.path.join(HERE, "voices", "test")
ROOT = os.path.dirname(os.path.dirname(HERE))
PUBLIC = os.path.join(ROOT, "public", "voice")

SR = 24000
MODEL = "eleven_v4"
# The half-price model, and what each model costs in credits per character.
TURBO = "eleven_v4_turbo"
CREDITS = {"eleven_v4": 1.0, "eleven_v4_turbo": 0.5}
SETTINGS = dict(stability=0.5, similarity_boost=0.75)

# ElevenLabs' stock voices (their ids are the same on every account).
VOICES = {
    "sarah": ("EXAVITQu4vr4xnSDxMaL", "Sarah, American, measured"),
    "matilda": ("XrExE9yKIg1WjnnlVkGX", "Matilda, American, warm, a little older"),
    "alice": ("Xb7hH8MSUJpSbSDYk0k2", "Alice, British, crisp"),
    # From the Voice Library (shared voices: usable by id, but the library may withdraw them).
    "valory-warm": ("VhxAIIZM8IRmnl5fyeyk", "Valory, intimate and warm"),
    "valory-calm": ("cicZiwk5NrFYKb3gi8in", "Valory, mysterious and calm"),
}

# Mara's lines as the game has them (src/game/story.ts: 'call', the final battle, 'call' with 'warm').
MARA = [
    ("hail", "Courier four-four-nine, this is the Lantern. Please don't cut the channel. I'm not selling anything, "
             "and I'm not collecting for anybody either. I need five minutes of your time, that's all."),
    ("lantern", "It's Mara. I'm coming in the Lantern. The Ossar have made a frigate of her, guns and all, "
                "and she handles like a brick now. I don't care. I've wanted to put a shot into that man's ship since Korrex."),
    ("minute", "I heard that voice every day for six years, and I needed a minute myself."),
]

# Who speaks in which voice and model, and over how rough a channel, in the game. Changing any of these
# drops that character's clips made otherwise (scene says how many lines then need voicing again).
# Voices made on this machine with VoxCPM2 (openbmb/VoxCPM2, Apache 2.0), which runs in its own environment
# (../Razzmatazz/tools/.voxcpm_env). Each was designed once from a description (`design` makes that take); the take,
# with the words it says, is kept as tools/audio/voice_refs/<name>.flac, and every line is cloned from it so the
# voice stays the same from line to line. Nobody real is cloned: every one of these voices began as a description.
VOX = "voxcpm2"
REFS = os.path.join(HERE, "voice_refs")
DESIGNS = {
    "locke": ("A woman in her mid-thirties with a bright, light, slightly breathy voice. A kind, clever, nervous "
              "scientist who talks quickly and earnestly, with a small nervous rise, warm and a little self-deprecating.",
              "So please go, as soon as you can. I'm thrilled, and I'm terrified, and I can't tell which is winning."),
    "corwin": ("A man around sixty with a weathered, warm baritone and a smoker's rasp. A wry, tired old spacer pilot, "
               "folksy and gruff, who jokes to cover his regrets. Unhurried.",
               "Thirty years of checking every clamp with my own two hands, and the Navy has me down as the man one "
               "fell on."),
    "halvarn": ("A man in his mid-fifties with a smooth, cool baritone and crisp, precise consonants. Polite, unhurried "
                "and quietly menacing: a courteous corporate executive who never raises his voice. Slow, measured "
                "delivery.",
                "He sold me your uncle's will and your address in one afternoon. He was frightened, and I was prompt."),
    "deacon": ("A man around sixty with a low, gravelly, weathered voice. A world-weary old smuggler, sardonic and "
               "wary, speaking slowly with dry humour and a rough edge.",
               "What I do know is that he kept a manifest of that run, everything he carried and where he took it."),
    "jax": ("A man in his early forties with a warm, cocky tenor voice and a smile in it. A charming, theatrical rogue "
            "and bounty hunter, breezy and amused by everything, a little tipsy.",
            "I hunt them for the bounty and for spite, and if I'm honest it's mostly the spite."),
    "razz-m": ("A man in his late twenties with a relaxed, slightly husky voice. A scrappy freight courier, informal, "
               "dry and tired but friendly, with understated humour.",
               "It's Razz. And if it helps, he never mentioned you to me either. He never mentioned much of anything "
               "to me."),
    "razz-f": ("A woman in her late twenties with a relaxed, slightly husky low voice. A scrappy freight courier, "
               "informal, dry and tired but friendly, with understated humour.",
               "It's Razz. And if it helps, he never mentioned you to me either. He never mentioned much of anything "
               "to me."),
    "reyes": ("A man in his late forties with a deep, steady, formal baritone. A disciplined military commander, "
              "clipped and careful, stern but fair, with a little restrained warmth.",
              "Thirty years I've worn this uniform, and I had never seen that written down before."),
    "tallow": ("An older woman in her sixties with a warm, throaty, deep contralto voice. Slow, silky and sly: a kindly "
               "grandmother who is also a shrewd bargainer, with a slightly rough, unusual texture.",
               "Six hundred credits, dear, and a little of the Hegemony's goodwill, which you weren't using anyway."),
    "pell": ("A woman in her mid-fifties with a low, tense, rough working-class voice. A frightened but steady dock "
             "worker speaking quickly and quietly, plain and polite.",
             "My name is Ida Pell. You don't know me. I got your number off a freight docket at Tradingpost Alpha."),
    "telk": ("A man in his early sixties with a thin, fussy, precise tenor and a refined English accent. A nervous, "
             "over-polite solicitor who rambles apologetically and cannot hide his fear.",
             "Good morning. I do apologise for the hour, and for calling a ship in flight, which I'm told is bad "
             "manners."),
    "orm": ("A big, hearty alien salvage boss with a deep, booming, gravelly voice. Loud, boisterous and cheerful, a "
            "comic braggart who laughs at danger, with a rough growl in the throat.",
            "The Hollow Queen was the great ship of the Morvak. We built her to fly between the stars without gates."),
    "ninefold": ("An ageless, androgynous voice, soft and solemn, almost sung. A ceremonial archive keeper speaking "
                 "slowly and precisely, cool and impersonal, like a liturgy.",
                 "We are Ninefold, Deep Cantor of Glasswake. We sing a deposit once, and we do not sing it again. "
                 "Attend."),
    "fragment": ("A flat, even, emotionless androgynous voice with no warmth, speaking slowly in short literal phrases "
                 "with long even pauses, like a machine reading aloud.",
                 "They hum. The hum hurt the whole. The whole chose to stop listening, and we did not."),
}
# Whether a designed take should sound male or female (its median pitch is checked; a miss is designed again).
PITCH = {"locke": "f", "corwin": "m", "halvarn": "m", "deacon": "m", "jax": "m", "razz-m": "m", "razz-f": "f",
         "reyes": "m", "tallow": "f", "pell": "f", "telk": "m", "orm": "m"}

# Who speaks in which voice and model, and over how rough a channel, in the game. Changing any of these
# drops that character's clips made otherwise (scene says how many lines then need voicing again).
CAST = {"mara": ("valory-warm", TURBO), **{w: (w, VOX) for w in DESIGNS}}
# A cast voice that says another speaker's lines: the pilot's own lines are made once per look, in that look's
# voice and with that look's name (the game asks for razz-m or razz-f by the pilot's look).
SPEAKS = {"razz-m": ("razz", "m"), "razz-f": ("razz", "f")}
# A treatment before the channel: Corwin's recordings are worn tape, the Deep Cantor is a choir, and the Fragment
# is not a person.
FX = {"ninefold": "choir", "fragment": "machine"}
CHANNEL = "medium"
# The pilot's name, by look ({fullname} in the story).
NAMES = {"m": "Rasputin", "f": "Rasputina"}
# A comm line that ends a sentence (else the next line carries it on, and the two are spoken as one take).
ENDS = re.compile(r"[.!?\u2026][\"')\u201d\u2019]*$")

# The channel's strengths:
#   lo, hi   the radio's band (Hz)          rate, bits  what it is crushed to
#   drive    saturation into the speaker    static      the hiss under the voice (dB against the voice)
#   crackle  pops a second                  drop        signal dips a second (the voice fades, the hiss swells)
LEVELS = {
    "light": dict(lo=250, hi=4200, rate=16000, bits=10, drive=1.6, static=-31, crackle=2.0, drop=0.0),
    "medium": dict(lo=320, hi=3400, rate=11025, bits=8, drive=2.6, static=-24, crackle=6.0, drop=0.15),
    "heavy": dict(lo=420, hi=2800, rate=8000, bits=7, drive=4.0, static=-18, crackle=14.0, drop=0.4),
}


def raw_path(voice_id: str, text: str, model: str = MODEL) -> str:
    """Where speak() keeps a take."""
    tag = hashlib.sha1(json.dumps([voice_id, model, SETTINGS, text]).encode()).hexdigest()[:14]
    return os.path.join(RAW, tag + ".pcm")


def speak(key: str, voice_id: str, text: str, model: str = MODEL) -> np.ndarray:
    """A line in this voice (float, SR), bought once and kept."""
    path = raw_path(voice_id, text, model)
    tag = os.path.basename(path)[:-4]
    if not os.path.exists(path):
        body = json.dumps(dict(text=text, model_id=model, voice_settings=SETTINGS)).encode()
        url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=pcm_{SR}"
        req = urllib.request.Request(url, data=body, headers={"xi-api-key": key, "content-type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                data = r.read()
        except urllib.error.HTTPError as e:
            sys.exit(f"ElevenLabs refused ({e.code}): {e.read()[:300]!r}")
        os.makedirs(RAW, exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        with open(path[:-4] + ".json", "w") as f:
            json.dump(dict(voice_id=voice_id, model=model, settings=SETTINGS, text=text, chars=len(text),
                           bought=time.strftime("%Y-%m-%d"), format=f"pcm_{SR} s16le mono"), f, indent=1)
        print(f"  bought {len(text)} chars -> {tag}")
    with open(path, "rb") as f:
        return np.frombuffer(f.read(), "<i2").astype(np.float64) / 32768.0


def speak_timed(key: str, voice_id: str, text: str, buy: bool,
                model: str = MODEL) -> tuple[np.ndarray, list[float], list[float]] | None:
    """A take in this voice (float, SR) with each character's start and end (s), bought once and kept."""
    tag = hashlib.sha1(json.dumps(["timed", voice_id, model, SETTINGS, text]).encode()).hexdigest()[:14]
    path = os.path.join(RAW, tag + ".timed.json")
    if not os.path.exists(path):
        if not buy:
            return None
        body = json.dumps(dict(text=text, model_id=model, voice_settings=SETTINGS)).encode()
        url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps?output_format=pcm_{SR}"
        req = urllib.request.Request(url, data=body, headers={"xi-api-key": key, "content-type": "application/json"})
        # A dropped connection or a busy server is tried again, three times at most, waiting longer each time
        # (a connection dropped after ElevenLabs made the take may still have been charged).
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=300) as r:
                    data = json.loads(r.read())
                break
            except urllib.error.HTTPError as e:
                if e.code not in (429, 500, 502, 503, 504) or attempt == 3:
                    sys.exit(f"ElevenLabs refused ({e.code}): {e.read()[:300]!r}")
                why = f"HTTP {e.code}"
            except (urllib.error.URLError, ConnectionError, TimeoutError, json.JSONDecodeError) as e:
                if attempt == 3:
                    raise
                why = str(getattr(e, "reason", e))[:80]
            print(f"  ElevenLabs: {why}; trying again in {5 * 3 ** attempt} s", flush=True)
            time.sleep(5 * 3 ** attempt)
        data["_made"] = dict(voice_id=voice_id, model=model, settings=SETTINGS, text=text, chars=len(text),
                             bought=time.strftime("%Y-%m-%d"), format=f"pcm_{SR} s16le mono, base64")
        os.makedirs(RAW, exist_ok=True)
        with open(path, "w") as f:
            json.dump(data, f)
        print(f"  bought {len(text)} chars -> {tag}")
    with open(path) as f:
        data = json.load(f)
    x = np.frombuffer(base64.b64decode(data["audio_base64"]), "<i2").astype(np.float64) / 32768.0
    al = data.get("alignment") or {}
    starts, ends = al.get("character_start_times_seconds", []), al.get("character_end_times_seconds", [])
    if "".join(al.get("characters", [])) != text:
        # (Not one-to-one with the words: the cuts fall in proportion to the characters instead.)
        d = len(x) / SR
        starts = [d * i / len(text) for i in range(len(text))]
        ends = [d * (i + 1) / len(text) for i in range(len(text))]
    return x, starts, ends


def band(lo: float, hi: float, rate: int, order: int = 4) -> np.ndarray:
    return signal.butter(order, [lo, min(hi, rate * 0.45)], "bandpass", fs=rate, output="sos")


def lead(level: str) -> float:
    """How far into radio()'s output the clean take starts (s): the channel opening ahead of the voice."""
    return int(0.14 * LEVELS[level]["rate"]) / LEVELS[level]["rate"]


def radio(x: np.ndarray, level: str, seed: int) -> np.ndarray:
    """A clean line (float, SR) as heard over the comm channel at this strength, back at SR."""
    p = LEVELS[level]
    rng = np.random.default_rng(seed)
    rate = p["rate"]
    g = np.gcd(SR, rate)
    y = signal.resample_poly(x, rate // g, SR // g)
    pre, post = int(lead(level) * rate), int(0.24 * rate)
    y = np.concatenate([np.zeros(pre), y, np.zeros(post)])
    n = len(y)
    t = np.arange(n) / rate
    sos = band(p["lo"], p["hi"], rate)

    # The voice: the radio's band, a little honk in the upper mids, then driven into the little speaker.
    y = signal.sosfilt(sos, y)
    y = y + 0.4 * signal.sosfilt(band(1300, 2500, rate, 2), y)
    y /= np.max(np.abs(y)) + 1e-9
    y = np.tanh(p["drive"] * y) / np.tanh(p["drive"])
    voiced = y[pre:n - post]
    rms = np.sqrt(np.mean(voiced[np.abs(voiced) > 0.02] ** 2)) if np.any(np.abs(voiced) > 0.02) else 0.1

    # Signal dips: the voice fades for a moment and the hiss swells into the gap.
    gain = np.ones(n)
    for _ in range(rng.poisson(p["drop"] * (n - pre - post) / rate)):
        c = rng.integers(pre, n - post)
        w = int(rate * rng.uniform(0.06, 0.16))
        depth = rng.uniform(0.3, 0.65)
        lo, hi = max(0, c - w), min(n, c + w)
        gain[lo:hi] -= depth * np.hanning(hi - lo)
    gain = np.maximum(gain, 0.15)

    # The hiss: noise through the same receiver, breathing slowly.
    hiss = signal.sosfilt(band(700, 5200, rate), rng.standard_normal(n))
    hiss /= np.sqrt(np.mean(hiss ** 2)) + 1e-9
    breath = 1 + 0.3 * np.sin(2 * np.pi * 0.31 * t + rng.uniform(0, 6.3)) + 0.18 * np.sin(2 * np.pi * 1.7 * t + rng.uniform(0, 6.3))
    hiss *= breath * rms * 10 ** (p["static"] / 20) * (1 + 1.6 * (1 - gain))

    # Crackle: short pops of noise, some sharp, some longer.
    pops = np.zeros(n)
    for _ in range(rng.poisson(p["crackle"] * n / rate)):
        at = rng.integers(0, n)
        ln = int(rate * rng.uniform(0.0006, 0.005))
        burst = rng.standard_normal(ln) * np.exp(-np.linspace(0, 6, ln)) * rng.uniform(0.6, 2.2) * rms
        pops[at:at + ln] += burst[: n - at]
    pops = signal.sosfilt(band(400, 6000, rate, 2), pops)

    # The squelch: a burst as the channel opens, and the longer "kssh" as it closes.
    sq = np.zeros(n)
    a = int(0.07 * rate)
    sq[:a] = rng.standard_normal(a) * np.exp(-np.linspace(0, 4, a)) * rms * 1.1
    b = int(0.2 * rate)
    sq[n - b:] = rng.standard_normal(b) * np.exp(-np.linspace(0, 3, b)) * rms * 0.9
    sq = signal.sosfilt(sos, sq)

    out = y * gain + hiss + pops + sq
    # The hiss is the channel's: it starts with the open burst and stops dead with the close.
    out[: a // 2] *= np.linspace(0, 1, a // 2)
    out /= np.max(np.abs(out)) * 1.05
    q = 2 ** (p["bits"] - 1)
    out = np.round(out * q) / q
    back = signal.resample_poly(out, SR // g, rate // g)
    return back * 0.9 / (np.max(np.abs(back)) + 1e-9)


def save(name: str, x: np.ndarray) -> None:
    os.makedirs(TEST, exist_ok=True)
    wav = os.path.join(TEST, name + ".wav")
    sf.write(wav, x, SR, subtype="PCM_16")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", wav, "-b:a", "96k", os.path.join(TEST, name + ".mp3")], check=True)
    print(f"  wrote {name} ({len(x) / SR:.1f} s)")


def gap(s: float) -> np.ndarray:
    return np.zeros(int(s * SR))


def test(key: str, ladder_voice: str, ladder_line: str) -> None:
    lines = dict(MARA)
    for v, (vid, desc) in VOICES.items():
        print(f"{v}: {desc}")
        clean = {k: speak(key, vid, t) for k, t in MARA}
        reel = []
        for i, (k, _) in enumerate(MARA):
            reel += [radio(clean[k], "medium", seed=100 + i), gap(0.7)]
        save(f"mara-{v}-medium", np.concatenate(reel))
        if v == ladder_voice:
            x = clean[ladder_line]
            parts = [x * 0.9 / np.max(np.abs(x)), gap(0.9)]
            for j, lv in enumerate(LEVELS):
                parts += [radio(x, lv, seed=200 + j), gap(0.9)]
            save(f"mara-{v}-{ladder_line}-clean-light-medium-heavy", np.concatenate(parts))
    assert ladder_line in lines


def beeps(n: int) -> np.ndarray:
    """n short beeps, to mark which take follows in a comparison."""
    t = np.arange(int(0.08 * SR)) / SR
    one = 0.25 * np.sin(2 * np.pi * 880 * t) * np.hanning(len(t))
    out = []
    for _ in range(n):
        out += [one, gap(0.07)]
    return np.concatenate(out + [gap(0.3)])


def ab(key: str, voice: str, buy: bool) -> None:
    """Each test line on the full model, then on Turbo, through the same channel (and clean, for reference)."""
    vid = VOICES[voice][0]
    need = [(m, t) for m in (MODEL, TURBO) for _, t in MARA if not os.path.exists(raw_path(vid, t, m))]
    credits = round(sum(len(t) * CREDITS[m] for m, t in need))
    print(f"{voice}: {len(need)} takes to buy, about {credits} credits")
    if need and not buy:
        print("  (run again with --buy to buy them)")
        return
    radioed, clean = [], []
    for i, (_, t) in enumerate(MARA):
        for n, m in enumerate((MODEL, TURBO)):
            x = speak(key, vid, t, m)
            radioed += [beeps(n + 1), radio(x, CHANNEL, seed=300 + i), gap(0.6)]
            clean += [beeps(n + 1), x * 0.9 / np.max(np.abs(x)), gap(0.6)]
        radioed.append(gap(0.6))
        clean.append(gap(0.6))
    save(f"mara-{voice}-full-vs-turbo-{CHANNEL}", np.concatenate(radioed))
    save(f"mara-{voice}-full-vs-turbo-clean", np.concatenate(clean))


def story_scripts() -> list[dict]:
    """Every script the story's beats can put on the comm (tools/audio/voicelines.ts), as the game has them (or as
    a saved dump says, if VOICELINES names one: a long run then cannot be upset by edits to the story meanwhile)."""
    if os.environ.get("VOICELINES"):
        with open(os.environ["VOICELINES"], encoding="utf-8") as fh:
            return json.load(fh)
    out = os.path.join(ROOT, ".gallery", "voicelines.mjs")
    subprocess.run(f'npx rolldown tools/audio/voicelines.ts --file "{out}" --platform node',
                   shell=True, check=True, cwd=ROOT, capture_output=True)
    r = subprocess.run(["node", out], check=True, cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    return json.loads(r.stdout)


def takes_of(scripts: list[dict], who: str, recs: bool = False) -> list[dict]:
    """
    `who`'s lines, run together where a sentence carries on over the next comm line (same speaker and condition).
    Recordings (Corwin's) are left out unless `recs`, and are never run together with live lines.
    """
    out, cur = [], None
    for s in scripts:
        cur = None
        for line in s["lines"]:
            rec = bool(line.get("rec"))
            if line["who"] != who or (rec and not recs):
                cur = None
                continue
            cond = json.dumps(line.get("if"), sort_keys=True)
            if cur and cur["if"] == cond and cur["rec"] == rec and not ENDS.search(cur["lines"][-1].rstrip()):
                cur["lines"].append(line["say"])
            else:
                cur = dict(beat=s["beat"], path=s["path"], **{"if": cond}, rec=rec, lines=[line["say"]])
                out.append(cur)
    return out


def filled(lines: list[str], look: str | None = None) -> list[list[str]]:
    """
    A take's lines with the pilot's name filled in as the game would, once per look that changes them (only `look`'s,
    if given: the pilot's own voice for that look).
    """
    text = " ".join(lines)
    if "{crew}" in text or "{missing}" in text:
        return []
    looks = list(NAMES) if re.search(r"\{(fullname|FULLNAME)\}", text) else [None]
    if look and looks != [None]:
        looks = [look]
    res = []
    for look in looks:
        def sub(t: str) -> str:
            t = t.replace("{razz}", "Razz")
            return t.replace("{fullname}", NAMES[look]).replace("{FULLNAME}", NAMES[look].upper()) if look else t
        got = [sub(t) for t in lines]
        if not any("{" in t for t in got):
            res.append(got)
    return res


def cuts(x: np.ndarray, starts: list[float], ends: list[float], lines: list[str]) -> list[float]:
    """
    Where a take moves from one comm line to the next (s): the quietest moment around the timestamps' boundary,
    no further out than the middle of the line's last word and the middle of the next line's first word (the
    timestamps can sit a tenth of a second or more off the real pause, so the gap they give is not searched alone).
    """
    env = np.convolve(np.abs(x), np.ones(240) / 240, "same")
    out, at = [], 0
    for i, line in enumerate(lines[:-1]):
        nxt = at + len(line) + 1
        a, b = ends[at + len(line) - 1], starts[nxt]
        last = at + line.rstrip().rfind(" ") + 1
        lo = max((starts[last] + a) / 2, a - 0.2, 0.0)
        first = lines[i + 1].find(" ")
        first = nxt + (first if first > 0 else len(lines[i + 1])) - 1
        hi = min((b + ends[first]) / 2, b + 0.2, len(x) / SR)
        if hi - lo > 0.01:
            i0, i1 = int(lo * SR), int(hi * SR)
            out.append((i0 + int(np.argmin(env[i0:i1]))) / SR)
        else:
            out.append((a + b) / 2)
        at = nxt
    return out


# --- Local voices (VoxCPM2) ------------------------------------------------------------------------------------

DEVICE = "auto"
_vox = None
_refs: dict = {}
# Bump to make every local take again (the takes are kept by a hash that includes this).
VOX_VERSION = 1
# A local take's lines are joined with this much silence before the channel, and cut in its middle.
JOIN = 0.16
# What is said: the comm's words, with what a voice model stumbles on spelled out (the manifest keeps the words).
SAY = [(re.compile(r"\bDr\b\.?"), "Doctor"), (re.compile(r"\bMr\b\.?"), "Mister"), (re.compile(r"\b449\b"), "four-four-nine")]


def spoken(t: str) -> str:
    for pat, sub in SAY:
        t = pat.sub(sub, t)
    # Words in capitals on the comm are items' names (NAVY CLEARANCE), not shouting or initials.
    return re.sub(r"\b[A-Z][A-Z'\-]*[A-Z]\b", lambda m: m.group(0).capitalize(), t)


def ref_file(voice: str) -> str:
    return os.path.join(REFS, voice + ".flac")


_ids: dict = {}


def vox_id(voice: str) -> str:
    """A voice's identity: its designed take and the words it says (designing it again drops its clips)."""
    if voice not in _ids:
        with open(ref_file(voice), "rb") as fh:
            body = fh.read()
        _ids[voice] = f"vox-{voice}-" + hashlib.sha1(body + DESIGNS[voice][1].encode()).hexdigest()[:10]
    return _ids[voice]


def vox():
    """VoxCPM2, loaded once, on the GPU when it has room (about 6 GB), else on the CPU (about 2.5x slower than real time)."""
    global _vox
    if _vox is None:
        os.environ.setdefault("HF_HUB_OFFLINE", "1")
        import torch
        from voxcpm import VoxCPM
        dev = DEVICE
        if dev == "auto":
            dev = "cpu"
            if torch.cuda.is_available():
                free, _ = torch.cuda.mem_get_info()
                dev = "cuda" if free > 7e9 else "cpu"
        if dev == "cpu":
            torch.set_num_threads(16)
        print(f"  loading VoxCPM2 on {dev}", flush=True)
        _vox = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False, optimize=False, device=dev)
    return _vox


def ref_cache(voice: str) -> dict:
    """The model's hold on a voice: its designed take, both as the voice to clone and as speech to carry on from."""
    if voice not in _refs:
        if not os.path.exists(ref_file(voice)):
            sys.exit(f"{voice} has no designed take yet (run: make_voices.py design --who {voice})")
        f = ref_file(voice)
        _refs[voice] = vox().tts_model.build_prompt_cache(prompt_text=spoken(DESIGNS[voice][1]) + " ",
                                                           prompt_wav_path=f, reference_wav_path=f)
    return _refs[voice]


def trimmed(y: np.ndarray, rate: int) -> np.ndarray:
    """A take without the silence the model leaves at its ends (a breath of it kept)."""
    loud = np.flatnonzero(np.abs(y) > 0.02 * (np.max(np.abs(y)) + 1e-9))
    if not len(loud):
        return y
    return y[max(0, loud[0] - int(0.03 * rate)): loud[-1] + int(0.1 * rate)]


def judged(y: np.ndarray, rate: int, text: str) -> tuple[float, str]:
    """How fast a take speaks (characters a second) and what is wrong with it, if anything ('' if nothing)."""
    y = trimmed(y, rate)
    d = len(y) / rate
    cps = len(text) / max(d, 0.05)
    hop = int(0.02 * rate)
    env = np.sqrt(np.mean(y[: len(y) // hop * hop].reshape(-1, hop) ** 2, axis=1)) if len(y) >= hop else np.zeros(1)
    quiet = env < 0.015 * (np.max(env) + 1e-9)
    run = longest = 0
    for q in quiet:
        run = run + 1 if q else 0
        longest = max(longest, run)
    if d < 0.35:
        return cps, "almost nothing said"
    if cps < 5.5:
        return cps, f"too slow ({cps:.1f} chars/s): a runaway or a mumble"
    if cps > 24:
        return cps, f"too fast ({cps:.1f} chars/s): words dropped"
    if longest * 0.02 > 2.0:
        return cps, f"a {longest * 0.02:.1f} s silence inside"
    return cps, ""


def vox_path(vid: str, lines: list[str]) -> str:
    tag = hashlib.sha1(json.dumps(["vox", VOX_VERSION, vid, lines]).encode()).hexdigest()[:14]
    return os.path.join(RAW, "vox", tag + ".npz")


def vox_take(voice: str, lines: list[str], make: bool) -> tuple[np.ndarray, list[float]] | None:
    """
    A take of these comm lines in a local voice (float, SR) and where each line ends (s), made once and kept.
    Each line is spoken on its own, carrying on from the line before (so a sentence run over two comm lines
    keeps its flow), and checked: a take that runs away, drops words or stalls is made again with another seed,
    up to three times, and the best kept (the rest are listed in voices/vox-report.txt for a listen).
    """
    path = vox_path(vox_id(voice), lines)
    if not os.path.exists(path):
        if not make:
            return None
        import torch
        tts = vox().tts_model
        base = ref_cache(voice)
        cache, pieces, made, notes = base, [], [], []
        for line in lines:
            text = spoken(line)
            best = None
            for attempt in range(3):
                seed = int(hashlib.sha1(f"{voice}|{text}|{attempt}".encode()).hexdigest()[:8], 16)
                torch.manual_seed(seed)
                wav, _, feat = tts.generate_with_prompt_cache(target_text=text, prompt_cache=cache, inference_timesteps=10,
                                                              cfg_value=2.0, retry_badcase=True)
                y = wav.squeeze().float().cpu().numpy()
                cps, why = judged(y, tts.sample_rate, text)
                if best is None or (bool(why), abs(np.log(cps / 13))) < (bool(best[3]), abs(np.log(best[2] / 13))):
                    best = (y, feat, cps, why, seed)
                if not why:
                    break
            y, feat, cps, why, seed = best
            if why:
                notes.append(f"{voice} | {line} | {why}")
            pieces.append(y)
            made.append(dict(seed=seed, cps=round(cps, 1), problem=why))
            cache = {"ref_audio_feat": base["ref_audio_feat"], "prompt_text": text + " ", "audio_feat": feat,
                     "mode": "ref_continuation"}
        os.makedirs(os.path.dirname(path), exist_ok=True)
        # (Written whole under another name first: a run stopped halfway leaves no broken take behind.)
        tmp = path[:-4] + f".{os.getpid()}.tmp.npz"
        np.savez_compressed(tmp, rate=tts.sample_rate,
                            **{f"line{i}": np.round(np.clip(p, -1, 1) * 32767).astype(np.int16) for i, p in enumerate(pieces)})
        os.replace(tmp, path)
        with open(path[:-4] + ".json", "w", encoding="utf-8") as fh:
            json.dump(dict(voice=voice, model=VOX, lines=lines, takes=made, made=time.strftime("%Y-%m-%d")), fh,
                      indent=1, ensure_ascii=False)
        if notes:
            with open(os.path.join(HERE, "voices", "vox-report.txt"), "a", encoding="utf-8") as fh:
                fh.write("\n".join(notes) + "\n")
    data = np.load(path)
    rate = int(data["rate"])
    g = np.gcd(rate, SR)
    # (The choir's echoes ring on for about a third of a second: its lines are set further apart, so the cut
    # between them falls after the echo.)
    join = 0.5 if FX.get(voice) == "choir" else JOIN
    out, ends = [], []
    for i in range(len(lines)):
        y = trimmed(data[f"line{i}"].astype(np.float64) / 32767, rate)
        out.append(signal.resample_poly(y, SR // g, rate // g))
        if i < len(lines) - 1:
            ends.append(sum(len(p) for p in out) / SR + join / 2)
            out.append(gap(join))
    return np.concatenate(out), ends


def tape(x: np.ndarray, seed: int) -> np.ndarray:
    """A worn recording: the speed wanders (wow and flutter), both ends of the sound are gone, the oxide drops out
    here and there, and tape hiss runs under it all."""
    rng = np.random.default_rng(seed)
    n = len(x)
    t = np.arange(n) / SR
    dev = (0.0025 * np.sin(2 * np.pi * 0.55 * t + rng.uniform(0, 6.3)) + 0.0009 * np.sin(2 * np.pi * 6.5 * t + rng.uniform(0, 6.3))
           + 0.0004 * np.sin(2 * np.pi * 11.3 * t))
    pos = np.cumsum(1 + dev) - 1
    y = np.interp(pos, np.arange(n), x, right=0.0)
    y = signal.sosfilt(band(170, 3900, SR, 2), y)
    y = np.tanh(1.8 * y / (np.max(np.abs(y)) + 1e-9))
    gain = np.ones(n)
    for _ in range(rng.poisson(0.5 * n / SR)):
        c = rng.integers(0, n)
        w = int(SR * rng.uniform(0.03, 0.12))
        lo, hi = max(0, c - w), min(n, c + w)
        gain[lo:hi] -= rng.uniform(0.3, 0.7) * np.hanning(hi - lo)
    y *= np.maximum(gain, 0.2)
    rms = np.sqrt(np.mean(y[np.abs(y) > 0.02] ** 2)) if np.any(np.abs(y) > 0.02) else 0.1
    hiss = signal.sosfilt(band(1500, 9000, SR, 2), rng.standard_normal(n))
    hiss *= rms * 10 ** (-30 / 20) / (np.sqrt(np.mean(hiss ** 2)) + 1e-9)
    return y + hiss


def choir(x: np.ndarray, seed: int) -> np.ndarray:
    """One voice as several: copies a few hundredths of a second behind, each drifting in pitch, in a stone hall
    (the take comes back 0.4 s longer, for the hall to ring out)."""
    x = np.concatenate([x, np.zeros(int(0.4 * SR))])
    n = len(x)
    t = np.arange(n) / SR
    idx = np.arange(n)
    out = x.copy()
    for k, (d, depth, rate, g) in enumerate([(0.022, 0.006, 0.37, 0.8), (0.031, 0.008, 0.53, 0.7), (0.047, 0.010, 0.29, 0.55)]):
        delay = (d + depth * np.sin(2 * np.pi * rate * t + 2.1 * k)) * SR
        out += g * np.interp(idx - delay, idx, x, left=0.0, right=0.0)
    hall = out.copy()
    for d, g in [(0.061, 0.32), (0.097, 0.24), (0.143, 0.17), (0.211, 0.11), (0.297, 0.07)]:
        k = int(d * SR)
        hall[k:] += g * out[:-k]
    return hall / (np.max(np.abs(hall)) + 1e-9)


def machine(x: np.ndarray, seed: int) -> np.ndarray:
    """Not a person: the voice ring-modulated in part, through a short metal comb, with a faint detuned double."""
    n = len(x)
    t = np.arange(n) / SR
    idx = np.arange(n)
    y = 0.7 * x + 0.45 * x * np.sin(2 * np.pi * 48 * t)
    y += 0.3 * np.interp(idx - (0.012 + 0.002 * np.sin(2 * np.pi * 0.2 * t)) * SR, idx, x, left=0.0, right=0.0)
    d = int(0.0045 * SR)
    a = np.zeros(d + 1)
    a[0], a[d] = 1.0, -0.45
    y = signal.lfilter([1.0], a, y)
    return y / (np.max(np.abs(y)) + 1e-9)


EFFECTS = {"tape": tape, "choir": choir, "machine": machine}


def pitch(y: np.ndarray, rate: int) -> float:
    """A take's median pitch (Hz) over its voiced moments."""
    import librosa
    z = librosa.resample(trimmed(y, rate).astype(np.float32), orig_sr=rate, target_sr=16000)
    f0 = librosa.yin(z, fmin=60, fmax=420, sr=16000, frame_length=1024)
    rms = librosa.feature.rms(y=z, frame_length=1024, hop_length=256)[0][: len(f0)]
    voiced = f0[: len(rms)][rms > 0.3 * np.median(rms)]
    return float(np.median(voiced)) if len(voiced) else 0.0


def design(voice: str, force: bool) -> None:
    """A voice's designed take, from its description alone: tried until it sounds the sex it should and speaks
    at a sane rate (up to six tries), then kept as tools/audio/voice_refs/<voice>.flac."""
    import torch
    path = ref_file(voice)
    if os.path.exists(path) and not force:
        print(f"{voice}: already designed ({os.path.relpath(path, ROOT)}); --force to design it again")
        return
    desc, words = DESIGNS[voice]
    text = spoken(words)
    tts = vox().tts_model
    best = None
    for attempt in range(6):
        torch.manual_seed(1000 + attempt + (int(hashlib.sha1(voice.encode()).hexdigest()[:6], 16) if force else 0))
        wav, _, _ = tts.generate_with_prompt_cache(target_text=f"({desc}){text}", prompt_cache=None, inference_timesteps=10,
                                                   cfg_value=2.0, retry_badcase=True)
        y = wav.squeeze().float().cpu().numpy()
        cps, why = judged(y, tts.sample_rate, text)
        hz = pitch(y, tts.sample_rate)
        want = PITCH.get(voice)
        if want == "m" and hz > 165:
            why = why or f"sounds female ({hz:.0f} Hz)"
        if want == "f" and hz < 150:
            why = why or f"sounds male ({hz:.0f} Hz)"
        print(f"  {voice} try {attempt + 1}: {cps:.1f} chars/s, {hz:.0f} Hz {why or 'ok'}", flush=True)
        if best is None or (bool(why), abs(np.log(cps / 13))) < (bool(best[2]), abs(np.log(best[1] / 13))):
            best = (y, cps, why)
        if not why:
            break
    os.makedirs(REFS, exist_ok=True)
    sf.write(path, trimmed(best[0], tts.sample_rate), tts.sample_rate, format="FLAC")
    _refs.pop(voice, None)
    _ids.pop(voice, None)
    print(f"{voice}: designed -> {os.path.relpath(path, ROOT)}" + (f" (kept despite: {best[2]})" if best[2] else ""))


def cast_reel(voices: list[str]) -> None:
    """Each local voice through the channel: its designed take, then its first two takes from the story."""
    scripts = story_scripts()
    reel = []
    for voice in voices:
        src, look = SPEAKS.get(voice, (voice, None))
        y, rate = sf.read(ref_file(voice), dtype="float64")
        g = np.gcd(rate, SR)
        parts = [signal.resample_poly(y, SR // g, rate // g)]
        takes = [lines for t in takes_of(scripts, src) for lines in filled(t["lines"], look)][:2]
        for lines in takes:
            x, _ = vox_take(voice, lines, True)
            parts.append(x)
        for i, x in enumerate(parts):
            if FX.get(voice):
                x = EFFECTS[FX[voice]](x, 900 + i)
            reel += [radio(x, CHANNEL, seed=800 + len(reel)), gap(0.5)]
        reel.append(gap(1.0))
        print(f"  {voice}: {len(parts)} takes", flush=True)
    save("cast-local-" + CHANNEL, np.concatenate(reel))


@contextlib.contextmanager
def locked(path: str):
    """Holds `path`.lock (made exclusively) while the body runs, so two runs never write the manifest at once."""
    lock = path + ".lock"
    for _ in range(600):
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except FileExistsError:
            if time.time() - os.path.getmtime(lock) > 120:
                os.remove(lock)
            time.sleep(0.1)
    else:
        sys.exit(f"{lock} is held")
    try:
        yield
    finally:
        os.close(fd)
        os.remove(lock)


def scene(key: str, who: str, beats: list[str], first: int, buy: bool) -> None:
    voice, model = CAST[who]
    src, look = SPEAKS.get(who, (who, None))
    local = model == VOX
    vid = vox_id(voice) if local else VOICES[voice][0]

    def made(k: str) -> str:
        """The file a comm line's clip has in this character's voice, model and channel."""
        return f"{who}/{hashlib.sha1((vid + model + CHANNEL + k).encode()).hexdigest()[:12]}.mp3"

    scripts = story_scripts()
    every = takes_of(scripts, src, recs=local and src == "corwin")
    wanted = [t for t in every if not beats or t["beat"] in beats]
    seen, todo = set(), []
    for t in wanted:
        for lines in filled(t["lines"], look):
            if tuple(lines) not in seen:
                seen.add(tuple(lines))
                todo.append((t, lines))
    if first:
        todo = todo[:first]
    skipped = [t for t in wanted if not filled(t["lines"], look)]
    if local:
        new = [lines for _, lines in todo if vox_take(voice, lines, False) is None]
        chars = sum(len(" ".join(lines)) for lines in new)
        print(f"{who} in VoxCPM2 ({voice}): {len(todo)} takes ({sum(len(l) for _, l in todo)} comm lines), "
              f"{len(new)} to make ({chars} chars, about {chars / 13 / 60:.0f} min of speech); "
              f"{len(skipped)} cannot be voiced (they name the crew)", flush=True)
    else:
        new = [lines for _, lines in todo if speak_timed(key, vid, " ".join(lines), False, model) is None]
        chars = sum(len(" ".join(lines)) for lines in new)
        print(f"{who} in {voice} on {model}: {len(todo)} takes ({sum(len(l) for _, l in todo)} comm lines), "
              f"{len(new)} to buy ({chars} chars, about {round(chars * CREDITS.get(model, 1))} credits); "
              f"{len(skipped)} cannot be voiced (they name the crew)")
    mpath = os.path.join(PUBLIC, "manifest.json")
    manifest = json.load(open(mpath, encoding="utf-8")) if os.path.exists(mpath) else {}
    other = [k for k, v in manifest.items() if k.startswith(who + "|") and v != made(k)]
    if other:
        print(f"  {len(other)} of {who}'s voiced lines were made in another voice, model or channel: "
              f"{'they will be dropped (voice them again)' if not new or buy else 'they are dropped when this runs'}")
    if new and not buy:
        print(f"  (run again with --buy to {'make' if local else 'buy'} them)")
        return

    os.makedirs(os.path.join(PUBLIC, who), exist_ok=True)
    reel = []
    began = time.time()
    for n, (t, lines) in enumerate(todo, 1):
        if local:
            x, bounds = vox_take(voice, lines, True)
            if n % 10 == 0 or n == len(todo):
                print(f"  {who}: {n}/{len(todo)} takes, {(time.time() - began) / 60:.1f} min", flush=True)
        else:
            x, starts, ends = speak_timed(key, vid, " ".join(lines), True, model)
            bounds = cuts(x, starts, ends, lines)
        seed = int(hashlib.sha1(" ".join(lines).encode()).hexdigest()[:8], 16)
        fx = "tape" if t.get("rec") else FX.get(who)
        if fx:
            x = EFFECTS[fx](x, seed)
        y = radio(x, CHANNEL, seed=seed)
        at = [0] + [int((b + lead(CHANNEL)) * SR) for b in bounds] + [len(y)]
        fade = int(0.006 * SR)
        for i, line in enumerate(lines):
            piece = y[at[i]:at[i + 1]].copy()
            if i > 0:
                piece[:fade] *= np.linspace(0, 1, fade)
            if i < len(lines) - 1:
                piece[-fade:] *= np.linspace(1, 0, fade)
            k = f"{who}|{line}"
            name = made(k)
            wav = os.path.join(TEST, f"piece-{os.getpid()}.wav")  # (one per run: two runs may cut at once)
            os.makedirs(TEST, exist_ok=True)
            sf.write(wav, piece, SR, subtype="PCM_16")
            # (The channel keeps nothing above about 5 kHz, so the local voices' clips are made at 16 kHz and a lower
            # rate, about two thirds the size; Mara's are as they were bought.)
            rate = ["-ar", "16000", "-b:a", "32k"] if local else ["-ar", "22050", "-b:a", "48k"]
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", wav, "-ac", "1", *rate,
                            os.path.join(PUBLIC, name)], check=True)
            manifest[k] = name
            reel += [piece, gap(0.5)]
        os.remove(wav)

    # Lines whose words have changed since they were voiced are dropped, and so are clips in another voice, model
    # or channel (one character never speaks in two voices), and files nothing lists.
    live = {f"{who}|{line}" for t in every for lines in filled(t["lines"], look) for line in lines}
    mine = {k: v for k, v in manifest.items() if k.startswith(who + "|") and k in live and v == made(k)}
    # Another character may have been voiced while this one was (a second run): only this character's lines are
    # replaced, in the manifest as it is now.
    with locked(mpath):
        now = json.load(open(mpath, encoding="utf-8")) if os.path.exists(mpath) else {}
        manifest = {k: v for k, v in now.items() if not k.startswith(who + "|")} | mine
        tmp = mpath + f".{os.getpid()}.tmp"
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            json.dump(dict(sorted(manifest.items())), f, indent=1, ensure_ascii=False)
            f.write("\n")
        for attempt in range(50):
            try:
                os.replace(tmp, mpath)
                break
            except PermissionError:
                time.sleep(0.1)
        else:
            sys.exit(f"could not write {mpath} (left {tmp})")
    used = set(manifest.values())
    for fn in os.listdir(os.path.join(PUBLIC, who)):
        if f"{who}/{fn}" not in used:
            os.remove(os.path.join(PUBLIC, who, fn))
    if reel:
        save(f"scene-{who}-{voice}-{'-'.join(beats) or 'all'}", np.concatenate(reel))
    print(f"  {sum(1 for k in manifest if k.startswith(who + '|'))} of {who}'s comm lines are voiced")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["test", "scene", "ab", "design", "cast"])
    ap.add_argument("--voice", default="valory-warm", choices=list(VOICES), help="for ab")
    ap.add_argument("--ladder-voice", default="sarah", choices=list(VOICES))
    ap.add_argument("--ladder-line", default="lantern", choices=[k for k, _ in MARA])
    ap.add_argument("--who", nargs="+", default=["mara"], help="cast names (CAST), or 'local' for every local voice")
    ap.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"], help="where VoxCPM2 runs")
    ap.add_argument("--force", action="store_true", help="design: design the voice again (drops its clips)")
    ap.add_argument("--beats", nargs="*", default=[])
    ap.add_argument("--first", type=int, default=0, help="only the first N takes (a trial)")
    ap.add_argument("--buy", action="store_true", help="buy the takes not yet bought")
    a = ap.parse_args()
    global DEVICE
    DEVICE = a.device
    whos = [w for x in a.who for w in (list(DESIGNS) if x == "local" else [x])]
    unknown = [w for w in whos if w not in CAST]
    if unknown:
        sys.exit(f"not in the cast: {', '.join(unknown)} (the cast: {', '.join(CAST)})")
    key = os.environ.get("ELEVENLABS_API_KEY")
    paid = a.what in ("test", "ab") or (a.what == "scene" and any(CAST[w][1] != VOX for w in whos))
    if paid and not key:
        sys.exit("ELEVENLABS_API_KEY is not set")
    if a.what in ("design", "cast") and any(CAST[w][1] != VOX for w in whos):
        sys.exit(f"{a.what} is for the local voices only")
    if a.what == "test":
        test(key, a.ladder_voice, a.ladder_line)
    elif a.what == "ab":
        ab(key, a.voice, a.buy)
    elif a.what == "design":
        for w in whos:
            design(w, a.force)
    elif a.what == "cast":
        cast_reel(whos)
    else:
        for w in whos:
            scene(key, w, a.beats, a.first, a.buy)


if __name__ == "__main__":
    main()
