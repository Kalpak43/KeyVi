# syntax=docker/dockerfile:1
# The web app (UI + MCP endpoint) from the Next.js standalone build.
# Build it on the host first (`npm ci && npm run build`, or `npm run docker:up`): the image only copies
# .next/standalone, so building it needs no network and is fast.
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --chown=node:node .next/standalone ./
COPY --chown=node:node .next/static ./.next/static
COPY --chown=node:node public ./public
COPY --chown=node:node drizzle ./drizzle
USER node
EXPOSE 3000
# Migrations run on start (instrumentation.ts).
CMD ["node", "server.js"]
