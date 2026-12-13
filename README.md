# KeyVi

KeyVi is the platform around [s2v](../html-video), the tool that turns an HTML slide deck into an MP4.

- **Two ways to author.** (1) Connect this app to Claude as an **MCP server** and ask for a video in a chat: Claude reads the s2v guide, writes the deck, sends it over MCP and gets back links and a contact-sheet image. (2) **Studio**, the web editor: describe the video in a prompt box, watch an agent build it, then edit it precisely by prompting, with frames and dragged regions as annotations. Both work on the same projects and versions.
- **Every render is a new version.** Sources, assets, plan, lint report, video and contact sheet are stored per version. Nothing is overwritten. A failed render is stored too.
- **One project per chat.** The MCP server cannot see the chat, so Claude calls `create_project` at the start and passes the project id in later calls (the tool descriptions say so).
- **Studio.** The web UI is an editor, not a viewer. `/` is a prompt box (prompt, asset upload, canvas size); a project workspace has the conversation on the left and the video on the right: preview, a frame-accurate editor, sources, assets and plan. The user marks a frame, a region of a frame or a span of time, writes what to change, and a server-side agent (Gemini, Anthropic or OpenAI) edits the deck, renders a new version and checks the result. Without a model key the editor stores the requests and hands them to a Claude chat over MCP. Spec: [docs/STUDIO.md](docs/STUDIO.md).

## Architecture

```
Claude ──MCP (Streamable HTTP)──▶ web  /api/mcp ──HTTP──▶ s2v service (lint, render, frames)
                                   │  ├─ UI (Next.js) + /api/projects/** + the Studio agent ──▶ model API (Gemini / Anthropic / OpenAI)
                                   ├──▶ Postgres  (projects, versions, files, artifacts, uploads, messages)
                                   └──▶ MinIO     (public-read bucket "s2v": every file and output)
```

- `web`: Next.js (App Router, TypeScript, Tailwind). The MCP endpoint is stateless (`@modelcontextprotocol/sdk`, `WebStandardStreamableHTTPServerTransport`, JSON responses).
- `s2v`: the tool's HTTP service (`s2v serve`, contract in [docs/SERVICE-API.md](docs/SERVICE-API.md)), built from the tool repo.
- `postgres` + Drizzle ORM; migrations (`drizzle/`) are applied when the app starts.
- `minio`: the bucket is public-read, so links are plain URLs. `minio-init` creates it. The links the model gets are bucket URLs (`PUBLIC_BUCKET_URL`). For `get_frames` the s2v container fetches the video from the bucket by its internal URL (`S2V_BUCKET_URL`).

Bucket keys:

```
projects/<projectId>/v<n>/source/<path>                          the files exactly as the model sent them
projects/<projectId>/v<n>/output/{video.mp4,sheet.png,plan.json,measurements.json}
projects/<projectId>/v<n>/sheets/<hash>.png                      contact sheets (cached by their frames, columns, width, region)
projects/<projectId>/v<n>/thumbs/<frame>.png                     timeline thumbnails (320 px wide)
projects/<projectId>/v<n>/frames/<frame>-<w>.png                 single frames at width w
projects/<projectId>/uploads/assets/<name>                       the user's uploads
projects/<projectId>/annotations/<uuid>[-crop|-start].png        annotation images (outlined frame or span sheet, region crop, span start frame)
fonts/google/<family-slug>/<weight>[i].ttf                       Google Fonts cache (shared by all projects)
```

## Studio

Studio is the web editor. The full spec is [docs/STUDIO.md](docs/STUDIO.md); this is the short version.

**Flow.** The home prompt creates a project (origin `studio`) and starts a run. The workspace shows the conversation (messages, the running job's activity, the composer) next to the video. The video side has a version switcher, **Preview** and **Editor** tabs, and **Source**, **Assets** and **Plan**. In the editor the user steps through the video frame by frame (the player seeks to the middle of a frame), sees a timeline built from `plan.json` (holds, transitions, cuts, thumbnails) or a keyframe strip, and attaches an **annotation** to the next message: the whole frame (*Revise frame*), a dragged rectangle (*Revise*), or a span of time on the timeline (*Revise span*, optionally with a region). Several annotations fit in one message. The UI says "keyframe"; the API and the model say "slide".

**Agent.** A run is one assistant message. The agent (`src/lib/studio/agent.ts`) works on an in-memory workspace seeded from the base version's files plus the project's uploads (always at `assets/<name>`), with the tools `list_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, the slide tools `outline`, `read_slides` and `slides` (decks are read and changed one keyframe at a time; `write_file` refuses a deck over 16,000 characters), `render` (lints first; a deck with errors is not rendered and stores no version), `contact_sheet` and `get_frames`. Each run's tokens and estimated cost are logged and shown in the chat (`LLM_PRICE_*`). It starts an edit with the current video as a keyframes contact sheet. Each annotation arrives as text (frame, time, slide, hold or transition, a region in canvas px and in %), an outlined image and a crop; a span arrives as a contact sheet of the span with its tile legend and the slides and transitions it covers. `render` stores a new version and returns its sheet and, for annotated requests, the annotated frames of the new version for comparison. Limits: 40 model turns per run, one run per project, cancellable.

**Providers.** The loop is written against a small interface (`src/lib/studio/llm/`); each vendor is one adapter file plus one line in the registry.

| Provider | Adapter | Default model | Status |
| --- | --- | --- | --- |
| `gemini` | `gemini.ts` (`@google/genai`) | `gemini-3.8-flash` | has run end to end |
| `anthropic` | `anthropic.ts` (`@anthropic-ai/sdk`, prompt caching) | `claude-fable-5-2` | never run |
| `openai` | `openai.ts` (`openai`, Responses API) | `gpt-6-astra` | never run |
| `fake` | `fake.ts` | `fake-scripted` | dev only: `LLM_PROVIDER=fake`, never auto-selected; drives the real tools without a key |

`LLM_PROVIDER` picks one; unset, the first provider with a key wins (gemini, anthropic, openai). `LLM_MODEL` overrides the default model. A request's tier (the composer slider: Steer, Cruise, Autopilot) can move it to a stronger model; see "Tiers" in `docs/STUDIO.md`. With no key the editor still works for viewing and for requests handed to a Claude chat.

**Queue.** Requests sent while a run is going wait as `queued` (one run and one version each, in order). *Send now* adds one to the running job instead: the job takes it before its next model call and renders again. Stop or a failed run pauses the queue (*Resume*). A run still `running` after a server restart is marked `failed` ("interrupted by a server restart") the next time the state is read.

**Progress** is written to the assistant message (`events`: text, tool calls, versions; about every 700 ms). The client polls `GET /api/projects/[id]/state` every 1.5 s while a job runs and every 8 s otherwise.

### Studio HTTP API

Details, request and response shapes and status codes: [docs/STUDIO.md](docs/STUDIO.md#http-api).

| Route | Does |
| --- | --- |
| `POST /api/projects` | multipart `prompt`, `files`, optional `size`, `fps`: creates a project, stores uploads and the message, starts generation (`{ id }`, 201). Without a provider the message is stored for a Claude chat (`target: mcp`) |
| `GET /api/projects/[id]/state` | `ProjectState`: project, `agent: { available, provider, model }`, `running`, versions, messages, uploads |
| `PATCH /api/projects/[id]` | `{ title?, chatUrl? }` |
| `POST /api/projects/[id]/messages` | `{ text, annotations?, baseVersion?, target?, mode? }`: annotations are resolved against `plan.json` and their images made; `studio` starts a run (202), or queues when one is going (`mode: 'now'` = steer); `mcp` stores a pending request |
| `POST /api/projects/[id]/messages/[messageId]/send-now` | adds a queued request to the running job, or starts it when nothing runs |
| `POST /api/projects/[id]/messages/[messageId]/approve` | approves a planner's storyboard and starts the builder from it |
| `POST /api/projects/[id]/messages/[messageId]/run` | "Run now": starts an in-app run for a parked or pending MCP request, or retries a failed or cancelled one |
| `DELETE /api/projects/[id]/messages/[messageId]` | removes a request that is still queued or waiting to be added |
| `POST /api/projects/[id]/queue/resume` | starts the oldest queued request |
| `POST /api/projects/[id]/cancel` | cancels the running job |
| `POST /api/projects/[id]/uploads`, `DELETE …/uploads/[uploadId]` | user assets (max 25 MB each), stored as `assets/<sanitised name>` |
| `GET /api/projects/[id]/versions/[n]/timeline` | slides, holds and transitions from `plan.json`, thumbnails (320 px, cached) |
| `GET /api/projects/[id]/versions/[n]/frame/[frame]?w=960` | one frame as PNG (cached) |

Types for all of it are in `src/lib/studio/types.ts`.

## Run it

Needs Docker with Compose, and the tool repo next to this one (`../html-video`, or set `S2V_REPO`) with `s2v serve`.

```
cp .env.example .env
npm ci
npm run docker:up                 # npm run build, then docker compose up -d --build: postgres, minio (+ bucket), s2v, web
```

The `web` image only packages the Next.js standalone build (`.next/standalone`), so build the app on the host first; `npm run docker:up` does both. Rebuild with the same command after changing the code.

- App and MCP endpoint: http://localhost:3000 and http://localhost:3000/api/mcp
- Bucket: http://localhost:9000/s2v (console on http://localhost:9001, login `minioadmin`/`minioadmin`)
- s2v service: http://localhost:8080/health (the first build of the image is slow: FFmpeg and Chrome)

### Local development

```
docker compose up -d postgres minio minio-init s2v
npm install
npm run dev                        # http://localhost:3000, migrations run on start
```

`.env` is read by both Compose and `next dev`. To try Studio without a model key, set `LLM_PROVIDER=fake` in `.env` (a scripted provider that drives the real tools). Other scripts: `npm run lint`, `npm run build`, `npm run typecheck`, `npm run db:generate` (after editing `src/db/schema.ts`), `npm run smoke`.

### Smoke test

`npm run smoke` is an MCP client (`scripts/mcp-smoke.ts`) that does what Claude does: lists tools, `get_guide`, `create_project`, `render` of `examples/revenue.html` with its fonts from the tool repo, `get_frames`, `get_project`, a two-slide morph deck that names Montserrat in `fonts` (rendered twice: the second must reuse the cached fonts; unknown family and weight must give tool errors), then downloads every returned link and fetches the UI pages. Set `MCP_URL`, `PUBLIC_APP_URL`, `S2V_REPO` if they differ.

## Connect Claude

Claude Code:

```
claude mcp add --transport http s2v http://localhost:3000/api/mcp
```

Claude Desktop: Settings → Connectors → add a custom connector with the URL `http://localhost:3000/api/mcp`. (Versions that only read `claude_desktop_config.json` can use the `mcp-remote` bridge: `{"mcpServers":{"s2v":{"command":"npx","args":["-y","mcp-remote","http://localhost:3000/api/mcp"]}}}`.)

A render takes from seconds to minutes. If your client times out, raise its tool timeout (Claude Code: `MCP_TOOL_TIMEOUT=900000`).

### MCP surface

| Tool | Does |
| --- | --- |
| `get_guide` (also resource `s2v://guide`) | The s2v service's `/guide` markdown, prefixed with a platform note (project per chat, send the whole deck, use the links) |
| `create_project(title)` | New project; returns its id and page URL |
| `list_projects()` | Projects with version count and latest status |
| `get_project(project_id, version?)` | Versions and the files of one version (default latest): text sources inline, binary assets as links |
| `list_voices()` | ElevenLabs voices for `data-voice` |
| `lint_deck(project_id, entry, files, fonts?, options?, generator?, code?)` | Diagnostics from the service (warnings grouped by code; `code` lists one code in full); nothing stored |
| `render(project_id, entry, files, fonts?, note?, options?)` | Stores sources as version n, renders, stores outputs; returns the verify line, warnings, links (video, sheet, plan, measurements, project page) and the contact sheet as image content. A lint or render failure is stored as a `failed` version and returned with its diagnostics |
| `get_frames(project_id, version?, frames?, times?, width?, region?)` | PNG frames (image content) of a rendered version, up to 32; `region` crops each frame (normalised x, y, w, h) |
| `get_contact_sheet(project_id, version?, mode?, from_frame?, to_frame?, count?, frames?, columns?, width?)` | One labelled grid image plus a text legend (tile → frame, time, keyframe, hold/transition). `mode: "keyframes"` (default): a tile per keyframe and per non-cut transition; `"range"`: `count` frames spread over `from_frame..to_frame` to inspect a transition; or explicit `frames`. Cached in the bucket under `projects/<id>/v<n>/sheets/` |
| `patch_render(project_id, changes, base_version?, fonts?, note?, entry?, resolves_requests?)` | Builds a new version from a stored version (default: latest with files) plus `changes` (per file: `edits` = exact string replacements, `content`, or `delete`) and renders it, so a small fix does not resend the deck. A non-matching edit is a tool error and nothing is rendered |
| `list_edit_requests(project_id)` | The user's pending requests written in the web editor (target `mcp`): text, base version, each annotation in words (frame, time, slide, region in canvas px) with its outlined frame image (and a crop), after the contact sheet (keyframes) of the version the request is about |

`render`, `lint_deck` and `patch_render` take `generator: "gen.py"`: a Python generator among the files, run first with guards (`src/lib/generator.ts`); every file it writes is added to the deck (see `src/lib/generator.ts`). `render` and `patch_render` take `resolves_requests: number[]` (ids from `list_edit_requests`): those requests are marked done with the new version number when the render succeeds. `get_project` lists the user's uploads and the number of pending requests. `render`, `lint_deck` and `patch_render` add the project's uploads automatically at their `assets/...` paths (a file sent at the same path wins). Projects made by `create_project` have origin `mcp`.

`files` is `[{ path, content, encoding: 'utf8' | 'base64' }]`; paths are relative, forward slashes, no `..`.

### Google Fonts (`fonts`)

Font files are large, so the model does not send them. `render` and `lint_deck` take an optional

```json
"fonts": [{ "family": "Montserrat", "weights": [200, 800], "italic": false }]
```

(`weights` default `[400, 700]`; `italic: true` adds the italic face of every weight; at most 8 families and 24 files). Before calling the s2v service the platform (`src/lib/fonts.ts`) adds to the deck:

- `fonts/<FamilySlug>-<weight>[i].ttf` (`Open Sans` becomes `OpenSans`), and
- a generated `fonts/fonts.css` with one `@font-face` per file: `font-family: "<Family>"`, weight, style, `src: url("Montserrat-800.ttf")` (relative to the CSS file).

The deck links it (`<link rel="stylesheet" href="fonts/fonts.css">`, `../fonts/fonts.css` from `subdecks/`) and uses `font-family: "Montserrat", sans-serif`; s2v inlines local stylesheets. A file the model sends at the same path wins (its font is not fetched, its `fonts.css` replaces the generated one). An unknown family or weight is a tool error naming it, and nothing is rendered or stored.

Downloads go to `https://fonts.googleapis.com/css2?family=…` (a plain request returns TTF URLs) and then `fonts.gstatic.com`. Each TTF is cached in the bucket under `fonts/google/<family-slug>/<weight>[i].ttf`; later renders read the cache and need no network. The font files are stored with the version like any other file (`files` rows, kind `asset`, copied under `projects/<id>/v<n>/source/fonts/`), so the Assets tab shows them.

## Data model

```
projects   id (short slug), title, chat_url?, origin 'mcp' (default) | 'studio', created_at, updated_at
versions   id, project_id, number (unique per project), note, entry, options (json),
           status 'rendering' | 'rendered' | 'failed', lint (json: errors, warnings, diagnostics, report?),
           result (json: frames, width, height, fps, seconds, renderSeconds, verified, versions, size),
           error?, created_at
files      version_id, path, kind 'source' | 'asset' (by extension), size, content_type, key
artifacts  version_id, kind 'video' | 'sheet' | 'plan' | 'measurements', key, size, content_type
uploads    id, project_id, path ('assets/<name>', unique per project), size, content_type, key, created_at
messages   id, project_id, role 'user' | 'assistant', text, annotations (json, user), base_version?, target 'studio' | 'mcp'?,
           status 'pending' | 'queued' | 'steer' | 'running' | 'done' | 'failed' | 'cancelled',
           picked_by? (the assistant message whose run took a 'Send now' message), events (json, assistant), version_numbers (json),
           kind? 'storyboard' | 'approve', options (json, user: narration / sound / plan / tier, approves, beats = marks on storyboard frames), storyboard (json), error?, created_at, updated_at
```

Differences from the first sketch: `versions.status` also has a transient `rendering` (a row is reserved before the render, so two parallel renders get different numbers; a crash leaves it visible instead of lost), and `versions.options` records the render options. `uploads` and `messages` came with Studio (migrations `0001`, `0002`, both additive); `messages.usage` (migration `0003`) holds the tokens and cost of each Studio run (`LLM_PRICE_*` in `.env`); `messages.kind`, `options` and `storyboard` (migration `0005`) hold the composer toggles and the planner's storyboards. Sources are `.html .htm .css .js .mjs .json .txt .md .xml .csv .py`; everything else (fonts, images, SVG) is an asset.

## Environment variables

See `.env.example`.

- `DATABASE_URL`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`: the server's connection to Postgres and MinIO.
- `PUBLIC_BUCKET_URL`: links for the model and the browser.
- `S2V_BUCKET_URL`: the bucket as the s2v container sees it.
- `S2V_URL`: the render service.
- `LLM_PROVIDER` (`gemini`, `anthropic`, `openai`, or the dev-only `fake`), `LLM_MODEL` (overrides the provider's default), `GEMINI_API_KEY` (alias `GOOGLE_API_KEY`), `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`: Studio's agent. All optional; with no key the editor hands requests to a Claude chat.
- `LLM_MODEL_CRUISE`, `LLM_MODEL_AUTOPILOT`: the models of the Cruise and Autopilot tiers (defaults for Gemini: `gemini-4-hydrogen`, `gemini-4-carbon`; other providers: the Steer model).
- `LLM_PRICE_INPUT`, `LLM_PRICE_CACHED`, `LLM_PRICE_OUTPUT`: USD per million tokens of the Steer model, for the cost shown per Studio run (cached defaults to input; output also prices thinking). `LLM_PRICE_<MODEL>` (`"input,cached,output"`, e.g. `LLM_PRICE_GEMINI_4_CARBON`) prices another model; Gemini 3.8 Flash and the Gemini 4 models have built-in prices. Optional: without input and output prices only tokens are shown. Plain numbers, no comment on the same line.
- `PUBLIC_APP_URL`: project links.
- Compose only: `POSTGRES_*`, `MINIO_*`, `*_PORT`, `S2V_REPO`, `S2V_HEAP_MB`, `S2V_UID`/`S2V_GID`. The `web` container overrides the service URLs with its internal ones.

## Dependencies

| Package | Why |
| --- | --- |
| `next`, `react`, `react-dom` | UI and the MCP route in one app |
| `@modelcontextprotocol/sdk`, `zod` | The MCP server and tool input schemas |
| `drizzle-orm`, `pg`, `drizzle-kit` (dev) | Postgres access and migrations |
| `@aws-sdk/client-s3` | Talking to MinIO |
| `@google/genai`, `@anthropic-ai/sdk`, `openai` | The Studio agent's provider adapters |
| `sharp` | Annotation images (outlined frame, crops), contact sheets (labels, grid), `get_frames` regions |
| `highlight.js` | Syntax highlighting of sources and plan (core + 4 languages) |
| `tailwindcss`, `@tailwindcss/postcss` (dev), `tw-animate-css`, `class-variance-authority` | Styling |
| `@ui-sdk/react`, `@ui-sdk/core` (beta) | Behaviour of the UI components in `src/components/ui/` (unstyled [UI SDK](https://ui-sdk.dev) parts, styled there with Tailwind), toasts included |
| `shadcn` | Only its `tailwind.css` (state variants such as `data-open:`) |
| `lucide-react` | Icons (light/dark theme is UI SDK's `createColorScheme`) |
| `react-markdown`, `remark-gfm` | The model's messages in the conversation |
| `tsx` (dev) | Runs the smoke script and migrations from TypeScript |
| `typescript`, `eslint`, `eslint-config-next`, `@types/*` (dev) | Types and lint |

## Not now

Auth (single local user), isolation of untrusted decks, quotas, cost or time limits on a Studio run beyond its 40 model turns, deleting projects or versions, a hit-test that tells the model which element is under a marked region, sending annotation images of earlier requests to the model again, and fonts for the contact sheet labels in the web Docker image. More in "Studio editor (s2v platform)" in `../html-video/docs/gaps.md`.
