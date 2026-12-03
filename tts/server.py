"""Local narration voice (Kokoro-82M) as a small HTTP service for the platform's audio step.

POST /tts    {"lines": [...], "voice": "af_heart", "speed": 1.0}
             -> {"audio_base64": <WAV, 24 kHz mono 16-bit>, "sample_rate": 24000, "duration": s,
                 "lines": [{"start": s, "end": s}, ...], "model": "kokoro-82m", "voice": ...}
GET  /voices -> the voices baked into the image
GET  /health

The lines are spoken as ONE take (joined with spaces), so the voice flows across them; each line's start and end come
from Kokoro's per-token timestamps, matched to the take text by character position. Kokoro's starts sit ~50-75 ms
before the audible onset (measured 2026-11-23); `onset_shift_ms` is added to every start and end to compensate.
"""
import base64
import io
import os
import re
import threading

import numpy as np
import soundfile as sf
from fastapi import FastAPI, HTTPException
from kokoro import KPipeline
from pydantic import BaseModel, Field

SAMPLE_RATE = 24000
VOICES = [v for v in os.environ.get("TTS_VOICES", "").split(",") if v]
ONSET_SHIFT_MS = float(os.environ.get("TTS_ONSET_SHIFT_MS", "60"))

app = FastAPI(title="s2v local voice")
_pipes: dict[str, KPipeline] = {}
_lock = threading.Lock()  # one synthesis at a time; the model is not shared across threads


def pipe_for(voice: str) -> KPipeline:
    lang = "b" if voice[:1] == "b" else "a"  # bf_/bm_ voices are British English, the rest American
    if lang not in _pipes:
        _pipes[lang] = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
    return _pipes[lang]


class TtsRequest(BaseModel):
    lines: list[str] = Field(min_length=1, max_length=200)
    voice: str = "af_heart"
    speed: float = Field(1.0, ge=0.5, le=2.0)


@app.get("/health")
def health():
    return {"ok": True, "model": "kokoro-82m", "voices": len(VOICES)}


@app.get("/voices")
def voices():
    return {"voices": VOICES}


GROUP_CHARS = int(os.environ.get("TTS_GROUP_CHARS", "200"))

@app.post("/tts")
def tts(req: TtsRequest):
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in req.lines]
    if any(not ln for ln in lines):
        raise HTTPException(400, "empty line")
    if VOICES and req.voice not in VOICES:
        raise HTTPException(400, f"unknown voice {req.voice!r}; available: {', '.join(VOICES)}")
    text = " ".join(lines)
    with _lock:
        pipe = pipe_for(req.voice)
        # Whole sentences grouped into pieces of ~200 characters, each synthesised on its own. Left to itself Kokoro
        # cuts the take into chunks near its 510-phoneme limit, mid-thought, and reads those long chunks rushed: the
        # narration audibly sped up after some chunk boundaries. Short, even pieces keep one steady pace.
        groups, cur_g = [], ""
        for sent in re.split(r"(?<=[.!?])\s+", text):
            if cur_g and len(cur_g) + 1 + len(sent) > GROUP_CHARS:
                groups.append(cur_g)
                cur_g = sent
            else:
                cur_g = (cur_g + " " + sent).strip()
        groups.append(cur_g)
        chunks, words, offset = [], [], 0.0
        for g in groups:
            for r in pipe(g, voice=req.voice, speed=req.speed, split_pattern=None):
                audio = r.audio.numpy() if hasattr(r.audio, "numpy") else np.asarray(r.audio)
                for tk in r.tokens or []:
                    if tk.start_ts is not None and tk.end_ts is not None and re.search(r"\w", tk.text):
                        words.append((tk.text, offset + tk.start_ts, offset + tk.end_ts))
                chunks.append(audio)
                offset += len(audio) / SAMPLE_RATE
    if not chunks:
        raise HTTPException(500, "no audio produced")
    audio = np.concatenate(chunks)

    # each line's first and last token, found by character position in the take text
    starts, at = [], 0
    for ln in lines:
        starts.append(at)
        at += len(ln) + 1
    out = [{"start": None, "end": None} for _ in lines]
    cur = 0
    for word, a0, a1 in words:
        k = text.find(word, cur)
        if k < 0:
            continue
        cur = k + len(word)
        li = max(i for i, st in enumerate(starts) if st <= k)
        if out[li]["start"] is None:
            out[li]["start"] = a0
        out[li]["end"] = a1
    shift = ONSET_SHIFT_MS / 1000
    dur = len(audio) / SAMPLE_RATE
    for i, o in enumerate(out):
        if o["start"] is None:  # a line with no timed token (punctuation only): place it after the previous one
            prev = out[i - 1]["end"] if i else 0.0
            o["start"], o["end"] = prev, prev
        o["start"] = round(min(dur, o["start"] + shift), 3)
        o["end"] = round(min(dur, o["end"] + shift), 3)

    buf = io.BytesIO()
    sf.write(buf, audio, SAMPLE_RATE, format="WAV", subtype="PCM_16")
    return {
        "audio_base64": base64.b64encode(buf.getvalue()).decode(),
        "sample_rate": SAMPLE_RATE,
        "duration": round(dur, 3),
        "lines": out,
        "model": "kokoro-82m",
        "voice": req.voice,
    }
