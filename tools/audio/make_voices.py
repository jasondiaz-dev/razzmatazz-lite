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

Shipping: lines made on a paid ElevenLabs plan carry its commercial licence (docs/hosting.md); the free
plan's are non-commercial. The key in use cannot read the plan, so check it on the account before
shipping any of these.
"""
import argparse
import hashlib
import json
import os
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

SR = 24000
MODEL = "eleven_v4"
SETTINGS = dict(stability=0.5, similarity_boost=0.75)

# ElevenLabs' stock voices (their ids are the same on every account).
VOICES = {
    "sarah": ("EXAVITQu4vr4xnSDxMaL", "Sarah, American, measured"),
    "matilda": ("XrExE9yKIg1WjnnlVkGX", "Matilda, American, warm, a little older"),
    "alice": ("Xb7hH8MSUJpSbSDYk0k2", "Alice, British, crisp"),
}

# Mara's lines as the game has them (src/game/story.ts: 'call', the final battle, 'call' with 'warm').
MARA = [
    ("hail", "Courier four-four-nine, this is the Lantern. Please don't cut the channel. I'm not selling anything, "
             "and I'm not collecting for anybody either. I need five minutes of your time, that's all."),
    ("lantern", "It's Mara. I'm coming in the Lantern. The Ossar have made a frigate of her, guns and all, "
                "and she handles like a brick now. I don't care. I've wanted to put a shot into that man's ship since Korrex."),
    ("minute", "I heard that voice every day for six years, and I needed a minute myself."),
]

# The channel's strengths:
#   lo, hi   the radio's band (Hz)          rate, bits  what it is crushed to
#   drive    saturation into the speaker    static      the hiss under the voice (dB against the voice)
#   crackle  pops a second                  drop        signal dips a second (the voice fades, the hiss swells)
LEVELS = {
    "light": dict(lo=250, hi=4200, rate=16000, bits=10, drive=1.6, static=-31, crackle=2.0, drop=0.0),
    "medium": dict(lo=320, hi=3400, rate=11025, bits=8, drive=2.6, static=-24, crackle=6.0, drop=0.15),
    "heavy": dict(lo=420, hi=2800, rate=8000, bits=7, drive=4.0, static=-18, crackle=14.0, drop=0.4),
}


def speak(key: str, voice_id: str, text: str) -> np.ndarray:
    """A line in this voice (float, SR), bought once and kept."""
    tag = hashlib.sha1(json.dumps([voice_id, MODEL, SETTINGS, text]).encode()).hexdigest()[:14]
    path = os.path.join(RAW, tag + ".pcm")
    if not os.path.exists(path):
        body = json.dumps(dict(text=text, model_id=MODEL, voice_settings=SETTINGS)).encode()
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
            json.dump(dict(voice_id=voice_id, model=MODEL, settings=SETTINGS, text=text, chars=len(text),
                           bought=time.strftime("%Y-%m-%d"), format=f"pcm_{SR} s16le mono"), f, indent=1)
        print(f"  bought {len(text)} chars -> {tag}")
    with open(path, "rb") as f:
        return np.frombuffer(f.read(), "<i2").astype(np.float64) / 32768.0


def band(lo: float, hi: float, rate: int, order: int = 4) -> np.ndarray:
    return signal.butter(order, [lo, min(hi, rate * 0.45)], "bandpass", fs=rate, output="sos")


def radio(x: np.ndarray, level: str, seed: int) -> np.ndarray:
    """A clean line (float, SR) as heard over the comm channel at this strength, back at SR."""
    p = LEVELS[level]
    rng = np.random.default_rng(seed)
    rate = p["rate"]
    g = np.gcd(SR, rate)
    y = signal.resample_poly(x, rate // g, SR // g)
    pre, post = int(0.14 * rate), int(0.24 * rate)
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


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["test"])
    ap.add_argument("--ladder-voice", default="sarah", choices=list(VOICES))
    ap.add_argument("--ladder-line", default="lantern", choices=[k for k, _ in MARA])
    a = ap.parse_args()
    key = os.environ.get("ELEVENLABS_API_KEY")
    if not key:
        sys.exit("ELEVENLABS_API_KEY is not set")
    test(key, a.ladder_voice, a.ladder_line)


if __name__ == "__main__":
    main()
