# syntax=docker/dockerfile:1
# Local narration voice: Kokoro-82M (Apache-2.0) on CPU behind a small HTTP API (server.py).
# Everything (PyTorch CPU, Kokoro, the model weights, the voices, spaCy's English model) is baked in at build time,
# so the container runs with no network. Build: docker compose build tts
FROM python:3.12-slim

ENV PIP_NO_CACHE_DIR=1 PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HF_HOME=/opt/hf \
    TTS_VOICES=af_heart,af_bella,af_nicole,af_sarah,am_michael,am_adam,am_fenrir,bf_emma,bf_isabella,bm_george,bm_lewis

RUN pip install torch==2.15.0 --index-url https://download.pytorch.org/whl/cpu \
 && pip install kokoro==0.9.4 soundfile==0.13.1 fastapi==0.115.12 "uvicorn[standard]==0.34.2"

# spaCy's small English model (Kokoro's text front end needs it; spaCy would otherwise download it at runtime).
# Hugging Face serves it under a file name pip rejects, so save it under a valid wheel name first.
RUN python -c "import urllib.request as u; u.urlretrieve('https://huggingface.co/spacy/en_core_web_sm/resolve/main/en_core_web_sm-any-py3-none-any.whl', '/tmp/en_core_web_sm-3.8.0-py3-none-any.whl')" \
 && pip install /tmp/en_core_web_sm-3.8.0-py3-none-any.whl && rm /tmp/*.whl

# espeak-ng (Kokoro's fallback for words missing from its dictionary) ships inside espeakng-loader, but its library
# looks for its data at the path it was built at. Point that path at the bundled data.
RUN python - <<'EOF'
import os, espeakng_loader
target = "/home/runner/work/espeakng-loader/espeakng-loader/espeak-ng/_dynamic/share"
os.makedirs(target, exist_ok=True)
os.symlink(espeakng_loader.get_data_path(), os.path.join(target, "espeak-ng-data"))
EOF

# Download the model and every voice now, then check one take works.
RUN python - <<'EOF'
import os
from kokoro import KPipeline
pipes = {"a": KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M"), "b": KPipeline(lang_code="b", repo_id="hexgrad/Kokoro-82M")}
for v in os.environ["TTS_VOICES"].split(","):
    p = pipes["b" if v[0] == "b" else "a"]
    p.load_voice(v)
n = sum(len(r.audio) for r in pipes["a"]("Build check.", voice="af_heart"))
assert n > 0, "no audio"
print("voices ready:", os.environ["TTS_VOICES"])
EOF

RUN useradd --uid 1001 --no-create-home --shell /usr/sbin/nologin tts && chmod -R a+rX /opt/hf
WORKDIR /app
COPY server.py /app/server.py
ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
USER tts
EXPOSE 8880
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8880", "--workers", "1"]
