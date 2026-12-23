#!/usr/bin/env python3
"""Can a listener who does not know the script understand the voice?

Renders proof/listen-sentences.json with this checkout and with an older one, transcribes both with
Whisper (needs the faster-whisper Python package), and writes proof/listen.json. Dev-time only.

    git worktree add /tmp/before 602b4f0
    python3 scripts/listen.py /tmp/before
"""
import hashlib, json, pathlib, re, subprocess, sys, tempfile
from faster_whisper import WhisperModel

ROOT = pathlib.Path(__file__).resolve().parent.parent
BEFORE = pathlib.Path(sys.argv[1]).resolve()
SETS = json.loads((ROOT / "proof/listen-sentences.json").read_text())
MODEL = "base.en"
model = WhisperModel(MODEL, device="cpu", compute_type="int8")

ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "x x twenty thirty forty fifty sixty seventy eighty ninety".split()

def number(n):
    if n < 20: return ONES[n]
    if n < 100: return TENS[n // 10] + (" " + ONES[n % 10] if n % 10 else "")
    if n < 1000: return ONES[n // 100] + " hundred" + (" " + number(n % 100) if n % 100 else "")
    return number(n // 1000) + " thousand" + (" " + number(n % 1000) if n % 1000 else "")

def words(t):
    """Whisper writes digits and symbols; spell both sides out the same way."""
    t = t.lower().replace("\u2019", "'").replace("dr.", "doctor").replace("9-1-1", "911").replace("911", "nine one one")
    t = t.replace("july 4,", "july fourth").replace("4th", "fourth").replace("2026", "twenty twenty six").replace("good night", "goodnight").replace("smokey", "smoky")
    t = re.sub(r"(\d),(\d)", r"\1\2", t)
    t = re.sub(r"\$(\d+)", r"\1 dollars", t).replace("%", " percent").replace("\u00b0f", " degrees fahrenheit").replace("\u00b0", " degrees ")
    t = re.sub(r"(\d)\s?mg", r"\1 milligrams", t)
    t = re.sub(r"\b10\.30\b", "10 30", t)
    t = re.sub(r"(\d)\.(\d)", r"\1 point \2", t)
    t = re.sub(r"\d+", lambda m: f" {number(int(m[0]))} ", t)
    return re.sub(r"[^a-z' ]", " ", t).split()

def distance(a, b):
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        e = [i]
        for j, y in enumerate(b, 1): e.append(min(e[-1] + 1, d[j] + 1, d[j - 1] + (x != y)))
        d = e
    return d[-1]

def listen(checkout, sentences, tmp):
    wrong = total = perfect = 0
    misheard = []
    for text in sentences:
        wav = pathlib.Path(tmp) / "x.wav"
        subprocess.run(["node", str(checkout / "bin/s0-voice.mjs"), text, "--out", str(wav)], check=True, capture_output=True)
        heard = " ".join(s.text.strip() for s in model.transcribe(str(wav), language="en", beam_size=5, condition_on_previous_text=False)[0])
        ref = words(text)
        e = distance(ref, words(heard))
        wrong += e; total += len(ref); perfect += e == 0
        if e: misheard.append({"text": text, "heard": heard})
    return {"werPct": round(100 * wrong / total, 1), "perfect": perfect, "sentences": len(sentences), "words": total, "misheard": misheard}

out = {
    "schema": "s0-voice.listen.v1", "listener": f"faster-whisper {MODEL} (int8, CPU)",
    "before": subprocess.run(["git", "-C", str(BEFORE), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip(),
    "cartridgeSha256": hashlib.sha256((ROOT / "src/cartridges/en-hfc-26k/tiny_f16.bin").read_bytes()).hexdigest(),
    "note": "harvard = 40 standard IEEE Harvard sentences (neutral). everyday = 30 sentences written to exercise known mistakes, so its 'before' score is worse than typical. One speech recognizer, not people.",
    "sets": {}
}
with tempfile.TemporaryDirectory() as tmp:
    for name, sentences in SETS.items():
        out["sets"][name] = {"before": listen(BEFORE, sentences, tmp), "now": listen(ROOT, sentences, tmp)}
        print(name, {k: (v["werPct"], v["perfect"]) for k, v in out["sets"][name].items()}, flush=True)
(ROOT / "proof/listen.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
