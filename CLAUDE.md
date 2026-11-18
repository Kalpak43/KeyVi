# s2v platform

The platform around **s2v**, the tool in `../html-video` that turns an HTML slide deck into an MP4. It stores every render as a version, lets a Claude chat author videos over MCP, and has **Studio**, a web editor where a user prompts, picks frames, regions and spans of the video, and a server-side agent edits the deck and renders a new version.

Read these before changing things:

- `README.md`: what it is, how to run it, the MCP surface, env vars, data model.
- `docs/STUDIO.md`: the Studio spec (flow, data model, types, every HTTP route, the agent, providers, contact sheets, the queue, what is verified).
- `docs/SERVICE-API.md`: the contract of the s2v render service (`/lint`, `/render`, `/frames`, `/guide`).
- `../html-video/CLAUDE.md`: the tool's spec. `../html-video/docs/GUIDE.md` is what models read to write decks. `../html-video/docs/gaps.md` has a "Studio editor (s2v platform)" section with the known gaps.

## Architecture

```
Claude ──MCP──▶ web (Next.js)  /api/mcp ──HTTP──▶ s2v service (lint, render, frames, guide)
Browser ──────▶ web  UI + /api/projects/** + Studio agent
                 ├──▶ Postgres (projects, versions, files, artifacts, uploads, messages)
                 └──▶ MinIO    (public-read bucket "s2v": sources, outputs, sheets, thumbs, uploads)
```

- `src/mcp/server.ts`: the MCP tools. `src/app/api/**`: HTTP routes. `src/lib/studio/**`: Studio (agent loop, tools, workspace, annotations, contact sheets, timeline, queue, providers in `llm/`). `src/lib/s2v.ts`: client of the render service. `src/lib/render.ts`: `renderAndStore`, shared by MCP and the agent. `src/db/schema.ts` + `drizzle/`: schema and migrations.
- `src/components/workspace/**`: the workspace UI (sidebar, composer, messages, editor). `src/hooks/**`: client state polling.
- Migrations run when the server starts (`src/instrumentation.ts`).
- A Studio run lives in the web server process (one per project, in memory). A restart interrupts it; the next state read marks it failed.

## Commands

```
npm run dev                 # next dev (port 3000)
npx next dev -p 3100        # the dev server for agents, see the rules below
npm run build               # next build (standalone output)
npm run typecheck           # tsc --noEmit
npm run lint                # eslint .
npm run db:generate         # drizzle-kit generate, after editing src/db/schema.ts
npm run db:migrate          # apply migrations by hand
npm run smoke               # MCP client against a running server (scripts/mcp-smoke.ts)
npm run docker:up           # build on the host, then docker compose up -d --build
```

There is no test suite. Verify with typecheck, lint and a real pass of the flow you changed.

## Working rules

**Git and the running stack**

- Work on a branch. Commit only when asked. Never push or switch branches without being asked.
- Never touch the owner's running Docker stack: the containers on ports 3000, 8080, 5432 and 9000 stay as they are. No `docker compose` commands unless asked.
- The dev server for agents is `npx next dev -p 3100`. Only one `next dev` can run in this folder: check `curl -s localhost:3100/api/health` first and reuse a running one. Start it in the background with the log in a scratch file. Restart it by its pid. Never use `pkill -f "next dev"`: it kills the shell that called it. The dev server reads `.env`.

**Data**

- Migrations are additive only. Never drop or rewrite existing data. After a schema change run `npm run db:generate` and check the SQL.
- Every render is a new immutable version. Nothing overwrites a version.

**Design**

- Keep the provider layer vendor-neutral: the agent loop speaks `src/lib/studio/llm/types.ts`. A new provider is one adapter file plus one line in `REGISTRY` in `llm/index.ts`. No vendor types outside `llm/`.
- The plan decides vocabulary. The UI says **keyframe**; the API, `plan.json`, the tools and the prompts say **slide**. Do not rename API fields.
- `src/lib/studio/types.ts` is client-safe: no server imports in it.
- Do not spend real model credits in tests. Use `LLM_PROVIDER=fake` (a scripted provider that drives the real tools; prompt words `slow`, `fail`, `square`, `portrait` change it). It is dev-only and never auto-selected.
- Lean verification: typecheck, lint, one real pass of the changed flow, and a screenshot for UI work. No exhaustive matrices or repeated full runs.
- Keep `docs/STUDIO.md` and `README.md` in sync in the same change when you change a type, a route, a status code, an env var or the data model.
- If the deck format changes in `../html-video`, `docs/GUIDE.md` there must stay current: the agent and MCP clients read it through the service's `/guide`.

**UI**

- shadcn here is style `base-nova` on `@base-ui/react`, not Radix. There is no `asChild`: use the `render` prop (`<TooltipTrigger render={<Button />}>`) or `buttonVariants` on a link. Add components with `npx shadcn@latest add <name>`.
- `devIndicators: false` in `next.config.ts` on purpose: the Next dev badge floats over the composer and the editor controls.
- Icons from `lucide-react`, toasts from `sonner`, theme from `next-themes`.

**Code style**

- TypeScript, strict, single quotes, 2-space indent, semicolons, no trailing-comma churn. Do not run prettier over files: it rewrites whole files and hides the real diff.
- Route handlers set `runtime = 'nodejs'` and `dynamic = 'force-dynamic'`, return `json()` / `fail(status, message)` from `src/lib/studio/http.ts`.

## Things that are easy to get wrong

- Contact sheet labels are drawn by `sharp` (librsvg) with system fonts (`DejaVu Sans, Helvetica, Arial`). The web Docker image (`node:22-bookworm-slim`) has **no fonts**, so sheets made there will have missing or blank labels. Known gap; install a font package in the `Dockerfile` when asked to fix it. Local dev uses the host's fonts.
- The web image only copies `.next/standalone`; build on the host first (`npm run docker:up` does).
- Uploads always live at `assets/<name>` and the agent cannot overwrite or delete them.
- Frames are 0-based, slides in the API are 1-based, `plan.json` slides are 0-based (`locateFrame`, `coversOf` and `tileFor` convert).
- `ProjectState.agent.provider` can be `'fake'`.
- The canvas note `(Use 1920x1080, 30 fps.)` from the home prompt is stored in the message only for a parked request (no key); for a started run it is added to the run's text, not to the stored message.

## Known limitations

The full list is in `../html-video/docs/gaps.md`, section "Studio editor (s2v platform)". The main ones:

- Which element is under a region is the model's guess from the image and the source; nothing hit-tests it.
- A frame in the middle of a transition shows two slides; the attribution is by instruction only.
- Earlier conversation reaches the model as text only (last 16 messages, 2,500 characters each).
- The Anthropic and OpenAI adapters have never run; Gemini has.
- Runs live in the web process; a restart interrupts one. No cost or time limit per run beyond 40 model turns.
- Queue: a plain send while the queue is paused does not resume it; the paused bar can flash for a moment between runs; queued messages cannot be edited in place; the end-of-run race between *Send now* and a finishing run was checked by reading only.
- No authentication (single local user), no deleting of projects or versions.
