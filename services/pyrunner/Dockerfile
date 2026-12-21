# syntax=docker/dockerfile:1
# KeyVi Python runner: runs model-written deck generators (docs/HOSTING.md, Contract 3). Standard library only.
FROM python:3.11-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8890 PYTHON=python3
RUN useradd --system --uid 10001 --home-dir /nonexistent --shell /usr/sbin/nologin pyrunner
WORKDIR /app
COPY server.py boot.py ./
USER pyrunner
EXPOSE 8890
CMD ["python3", "server.py"]
