# Local voice (Kokoro-82M)

A local alternative to ElevenLabs for narration: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0)
on CPU behind a small HTTP API. Everything (PyTorch CPU, Kokoro, model weights, 11 voices, spaCy's English model) is
baked into the image at build time; the container needs no network at run time. **Not wired into the platform's audio
step yet** (`src/lib/audio.ts` still calls ElevenLabs).

```bash
docker compose --profile tts build tts      # first build ~30–45 min on a slow line (downloads ~700 MB)
docker compose --profile tts up -d tts      # http://localhost:8880
```

## API

- `POST /tts` `{"lines": ["…", "…"], "voice": "af_heart", "speed": 1.0}` → `{"audio_base64": <WAV 24 kHz mono 16-bit>,
  "sample_rate", "duration", "lines": [{"start", "end"}], "model", "voice"}`. The lines are spoken as one take; each
  line's start/end (s) comes from Kokoro's token timestamps matched by character position, shifted by
  `TTS_ONSET_SHIFT_MS` (default 60: Kokoro's starts sit ~50–75 ms before the audible onset).
- `GET /voices`: `af_heart, af_bella, af_nicole, af_sarah, am_michael, am_adam, am_fenrir` (American),
  `bf_emma, bf_isabella, bm_george, bm_lewis` (British).
- `GET /health`. One synthesis at a time (a lock); one uvicorn worker.

## Measured (2026-11-23, Ryzen 7 6800H 8C/16T, 14 GB RAM, CPU only)

| | |
| --- | --- |
| Image | 3.09 GB (linux/amd64) |
| Start to healthy | 11 s |
| RAM | 407 MB idle; 1.7 GB peak while recording |
| CPU while recording | ~7 threads (PyTorch uses all available cores) |
| 5 lines, 7.6 s of audio | 4.8 s first request (model load), 1.8 s warm (4.2× real time) |
| 20 lines, 176 words, 59.3 s of audio | 20.5 s (2.9× real time), 20/20 lines timed |
| Line timing vs audible onset | within ~0–20 ms after the 60 ms shift (raw: 50–75 ms early); ElevenLabs: ~4 ms |
| Offline (`--network none`) | works |

Quality: clean and natural, flatter and less expressive than ElevenLabs. Samples:
`../html-video/build/voice-test/` (not in git).

## Requirements / hosting

- **CPU only, no GPU.** x86-64 image; for ARM (AWS Graviton) rebuild on ARM or with `docker buildx --platform linux/arm64`
  (PyTorch publishes ARM CPU wheels; not tried).
- **RAM:** at least 2 GB free for the container (1.7 GB peak), so a 4 GB machine for it alone. Running the whole
  platform on the same machine (web, Postgres, MinIO, s2v with Chrome and its 4 GB Node heap) needs 8 GB or more.
- **Disk:** 3.1 GB image plus Docker's layers; give the volume 20 GB+ (an 8 GB root volume is too small).
- **Speed scales with cores.** 8 cores here give 3–4× real time; 2 vCPUs should be roughly real time (estimate, not
  measured): a 1.5-minute narration in ~1.5 minutes, recorded once and cached.
- **EC2:** `t3.medium` (2 vCPU, 4 GB) can run it, but it is burstable: long synthesis spends CPU credits and slows
  down when they run out. A compute instance without credits (`c7i.large`, 2 vCPU / 4 GB; `c7i.xlarge`, 4 vCPU /
  8 GB for ~2× the speed) is the steadier choice. Sizes not tested on AWS.
