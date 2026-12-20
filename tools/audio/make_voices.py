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

Shipping: lines made on a paid ElevenLabs plan carry its commercial licence (docs/hosting.md); the free
plan's are non-commercial. The key in use cannot read the plan, so check it on the account before
shipping any of these.
"""
import argparse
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
CAST = {"mara": ("valory-warm", "eleven_v4")}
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
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                data = json.loads(r.read())
        except urllib.error.HTTPError as e:
            sys.exit(f"ElevenLabs refused ({e.code}): {e.read()[:300]!r}")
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
    """Every script the story's beats can put on the comm (tools/audio/voicelines.ts), as the game has them."""
    out = os.path.join(ROOT, ".gallery", "voicelines.mjs")
    subprocess.run(f'npx rolldown tools/audio/voicelines.ts --file "{out}" --platform node',
                   shell=True, check=True, cwd=ROOT, capture_output=True)
    r = subprocess.run(["node", out], check=True, cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    return json.loads(r.stdout)


def takes_of(scripts: list[dict], who: str) -> list[dict]:
    """`who`'s lines, run together where a sentence carries on over the next comm line (same speaker and condition)."""
    out, cur = [], None
    for s in scripts:
        cur = None
        for line in s["lines"]:
            if line["who"] != who or line.get("rec"):
                cur = None
                continue
            cond = json.dumps(line.get("if"), sort_keys=True)
            if cur and cur["if"] == cond and not ENDS.search(cur["lines"][-1].rstrip()):
                cur["lines"].append(line["say"])
            else:
                cur = dict(beat=s["beat"], path=s["path"], **{"if": cond}, lines=[line["say"]])
                out.append(cur)
    return out


def filled(lines: list[str]) -> list[list[str]]:
    """A take's lines with the pilot's name filled in as the game would, once per look that changes them."""
    text = " ".join(lines)
    if "{crew}" in text or "{missing}" in text:
        return []
    looks = list(NAMES) if re.search(r"\{(fullname|FULLNAME)\}", text) else [None]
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


def scene(key: str, who: str, beats: list[str], first: int, buy: bool) -> None:
    voice, model = CAST[who]
    vid = VOICES[voice][0]

    def made(k: str) -> str:
        """The file a comm line's clip has in this character's voice, model and channel."""
        return f"{who}/{hashlib.sha1((vid + model + CHANNEL + k).encode()).hexdigest()[:12]}.mp3"

    scripts = story_scripts()
    every = takes_of(scripts, who)
    wanted = [t for t in every if not beats or t["beat"] in beats]
    seen, todo = set(), []
    for t in wanted:
        for lines in filled(t["lines"]):
            if tuple(lines) not in seen:
                seen.add(tuple(lines))
                todo.append((t, lines))
    if first:
        todo = todo[:first]
    skipped = [t for t in wanted if not filled(t["lines"])]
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
        print("  (run again with --buy to buy them)")
        return

    os.makedirs(os.path.join(PUBLIC, who), exist_ok=True)
    reel = []
    for t, lines in todo:
        x, starts, ends = speak_timed(key, vid, " ".join(lines), True, model)
        bounds = cuts(x, starts, ends, lines)
        y = radio(x, CHANNEL, seed=int(hashlib.sha1(" ".join(lines).encode()).hexdigest()[:8], 16))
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
            wav = os.path.join(TEST, "piece.wav")
            os.makedirs(TEST, exist_ok=True)
            sf.write(wav, piece, SR, subtype="PCM_16")
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", wav, "-ac", "1", "-ar", "22050", "-b:a", "48k",
                            os.path.join(PUBLIC, name)], check=True)
            manifest[k] = name
            reel += [piece, gap(0.5)]
        os.remove(wav)

    # Lines whose words have changed since they were voiced are dropped, and so are clips in another voice, model
    # or channel (one character never speaks in two voices), and files nothing lists.
    live = {f"{who}|{line}" for t in every for lines in filled(t["lines"]) for line in lines}
    manifest = {k: v for k, v in manifest.items() if not k.startswith(who + "|") or (k in live and v == made(k))}
    with open(mpath, "w", encoding="utf-8", newline="\n") as f:
        json.dump(dict(sorted(manifest.items())), f, indent=1, ensure_ascii=False)
        f.write("\n")
    used = set(manifest.values())
    for fn in os.listdir(os.path.join(PUBLIC, who)):
        if f"{who}/{fn}" not in used:
            os.remove(os.path.join(PUBLIC, who, fn))
    if reel:
        save(f"scene-{who}-{voice}-{'-'.join(beats) or 'all'}", np.concatenate(reel))
    print(f"  {sum(1 for k in manifest if k.startswith(who + '|'))} of {who}'s comm lines are voiced")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["test", "scene", "ab"])
    ap.add_argument("--voice", default="valory-warm", choices=list(VOICES), help="for ab")
    ap.add_argument("--ladder-voice", default="sarah", choices=list(VOICES))
    ap.add_argument("--ladder-line", default="lantern", choices=[k for k, _ in MARA])
    ap.add_argument("--who", default="mara", choices=list(CAST))
    ap.add_argument("--beats", nargs="*", default=[])
    ap.add_argument("--first", type=int, default=0, help="only the first N takes (a trial)")
    ap.add_argument("--buy", action="store_true", help="buy the takes not yet bought")
    a = ap.parse_args()
    key = os.environ.get("ELEVENLABS_API_KEY")
    if not key:
        sys.exit("ELEVENLABS_API_KEY is not set")
    if a.what == "test":
        test(key, a.ladder_voice, a.ladder_line)
    elif a.what == "ab":
        ab(key, a.voice, a.buy)
    else:
        scene(key, a.who, a.beats, a.first, a.buy)


if __name__ == "__main__":
    main()
