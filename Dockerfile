# syntax=docker/dockerfile:1
# The web app (UI + MCP endpoint) from the Next.js standalone build.
# Build it on the host first (`npm ci && npm run build`, or `npm run docker:up`): the image only copies
# .next/standalone, so apart from the python3 and ffmpeg packages it needs no network and is fast.
FROM node:22-bookworm-slim
WORKDIR /app
# python3 runs the models' deck generators (src/lib/generator.ts); standard library only.
# ffmpeg decodes rendered videos for the Studio motion scan (src/lib/studio/harness/motion-scan.ts).
RUN apt-get update && apt-get install -y --no-install-recommends python3 ffmpeg && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --chown=node:node .next/standalone ./
COPY --chown=node:node .next/static ./.next/static
COPY --chown=node:node public ./public
COPY --chown=node:node drizzle ./drizzle
# Royalty-free sound effects and music beds (src/lib/audio.ts, audio-library/LICENSES.md).
COPY --chown=node:node audio-library ./audio-library
# The one-shot house-style kit and its recipe (src/mcp/server.ts: s2v_kit.py in every generator run, get_video_recipe).
COPY --chown=node:node kit ./kit
COPY --chown=node:node docs/video-pipeline ./docs/video-pipeline
# The Studio harness (src/lib/studio/harness): its prompts and the kv runtime (kv.py, REFERENCE.md, examples), read at run time.
COPY --chown=node:node src/lib/studio/harness/prompts ./src/lib/studio/harness/prompts
COPY --chown=node:node runtime ./runtime
USER node
EXPOSE 3000
# Migrations run on start (instrumentation.ts).
CMD ["node", "server.js"]
