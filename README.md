# KeyVi

**Describe a video. Get a real MP4. Point at what to change.**

<p align="center">
  <a href="https://kalpak-project-bucket.s3.eu-north-1.amazonaws.com/keyvi.mp4">
    <img src="docs/media/keyvi-launch.jpg" alt="KeyVi launch video: click to play" width="100%">
  </a>
  <br>
  <sub>▶ <a href="https://kalpak-project-bucket.s3.eu-north-1.amazonaws.com/keyvi.mp4">Watch the KeyVi launch video</a> (59 s)</sub>
</p>

KeyVi turns a written prompt into a finished motion-graphics video: animated diagrams, kinetic type, product UI, narration, music and sound effects, rendered to MP4. An AI agent writes the video as code, a renderer turns that code into frames, and every render is kept as a version. To change something, you mark a frame, drag a region or select a span of time on the timeline and say what you want; the agent edits the code and renders the next version.

You can use KeyVi in two ways:

- **Studio**, the web app: a prompt box, then a workspace with the conversation on one side and a frame-accurate video editor on the other.
- **MCP**: connect KeyVi to Claude (or any MCP client) and make videos from a chat.

## Examples

| [![Dijkstra's algorithm explainer](docs/media/dijkstra.jpg)](https://kalpak-project-bucket.s3.eu-north-1.amazonaws.com/explainer.mp4) | [![Product launch promo](docs/media/quorvi.jpg)](https://kalpak-project-bucket.s3.eu-north-1.amazonaws.com/quorvi.mp4) |
| :---: | :---: |
| **Explainer**: how Dijkstra's algorithm finds the shortest path (74 s, narrated) | **Promo**: a 30-second launch spot for a fictional SaaS product |

## Features

- **Prompt to video.** Describe the video, optionally attach images, logos or audio, and pick a canvas (16:9, 9:16, square). The agent plans it, builds it, renders it and reviews the result before showing it to you.
- **Storyboard first (optional).** Review the plan as a storyboard of beats, mark what to change, then approve it before the full build.
- **Edit by pointing.** Step through the video frame by frame and attach annotations to a message: a whole frame, a dragged region or a span of time. Several annotations fit in one request.
- **Versions.** Every render is a new, immutable version with its sources, video, contact sheet and render plan. Nothing is overwritten.
- **Real motion, not slides.** Objects persist between beats and morph, lines draw themselves, a camera pans and zooms, and elements in a group move as one.
- **Sound.** Narration (ElevenLabs, or a local Kokoro voice), sound effects and music beds from a royalty-free library, mixed to streaming loudness (-14 LUFS).
- **Self-checking.** After each render, a layout check, a frame-by-frame glitch scan of the transitions and a separate reviewer model look for problems, and the agent fixes them before it finishes.
- **Queue.** Send several requests in a row; each becomes its own version, in order. A request can also be added to the run in progress.
- **Bring your own model.** The agent runs on Gemini, Anthropic or OpenAI behind one provider interface.

## How it works

```mermaid
flowchart LR
    U([Prompt, assets,<br/>annotations]) --> D[Director<br/><i>treatment / storyboard</i>]
    D -->|approve| B[Builder<br/><i>writes gen.py with kv</i>]
    B --> G[Sandbox<br/><i>runs gen.py → HTML deck</i>]
    G --> R[s2v render<br/><i>deck → MP4 + audio</i>]
    R --> C{Checks<br/><i>kv CHECK, layout,<br/>motion scan</i>}
    C -->|problems| B
    C -->|clean| K[Critic<br/><i>one frame per beat</i>]
    K -->|fixes, max 2 rounds| B
    K -->|approved| V[(New version)]
    V -.->|mark a frame, region or span| U
```

1. **Director.** Reads the request and writes a treatment: the kind of video, the canvas, the look, and the beats with their narration. With planning on, this is the storyboard you approve.
2. **Builder.** Writes one Python program, `gen.py`, using **kv**, KeyVi's scene-graph runtime (`runtime/kv.py`). kv provides persistent objects, groups, layouts (trees, graphs, arrays, charts, code), verbs (`move`, `draw`, `travel`, `focus`, `count`, `type`, `camera`, …) and a look. Each beat compiles to one keyframe of an HTML deck.
3. **Render.** The program runs in a sandbox (`python3 -I`, standard library only, CPU, memory and time limits). Its deck goes to **s2v**, the render service, which matches elements across keyframes, animates the transitions in headless Chrome, mixes the audio and encodes the MP4.
4. **Checks.** kv reports beat timing, how full each frame is, text sizes and accidental splits of groups. s2v reports layout problems such as overlaps, off-canvas elements and small text. A motion scan decodes every transition and flags parts that jump or blink for a frame, with frame strips as evidence.
5. **Critic.** A separate model call sees one frame per beat and the check results, not the builder's reasoning, and returns concrete fixes. The builder applies them and renders again, up to two review rounds.

Edits work the same way. Your annotations become text (frame, time, keyframe, region in pixels) plus images of the marked frame, and the builder changes `gen.py` and renders the next version.

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        BR[Browser<br/><i>Studio</i>]
        MC[MCP client<br/><i>Claude chat</i>]
    end
    subgraph WEB[web · Next.js]
        UI[UI + HTTP API<br/><i>/api/projects/**</i>]
        MCP[MCP server<br/><i>/api/mcp</i>]
        AG[Studio agent<br/><i>director · builder · critic</i>]
        SB[gen.py sandbox<br/><i>kv runtime</i>]
        AU[Audio<br/><i>narration · sfx · music</i>]
    end
    BR --> UI
    MC --> MCP
    UI --> AG
    AG --> LLM[[Model API<br/><i>Gemini · Anthropic · OpenAI</i>]]
    AG --> SB
    MCP --> SB
    SB --> S2V[s2v render service<br/><i>lint · render · frames</i>]
    AU --> TTS[[ElevenLabs or<br/>local Kokoro TTS]]
    SB --> AU
    WEB --> PG[(Postgres<br/><i>projects · versions · messages</i>)]
    WEB --> S3[(MinIO / S3<br/><i>sources · videos · sheets · uploads</i>)]
    S2V --> S3
```

| Component | What it is |
| --- | --- |
| `web` | Next.js 16 (App Router, React 19, TypeScript, Tailwind) serving the UI, the HTTP API, the MCP endpoint and the Studio agent. The agent runs in the server process, one run per project. |
| `s2v` | The render service (a separate repository), an HTTP API over the HTML-deck-to-MP4 renderer. Contract: [docs/SERVICE-API.md](docs/SERVICE-API.md). |
| `postgres` | Projects, versions, files, artifacts, uploads and the conversation. Drizzle ORM; migrations run on server start. |
| `minio` | S3-compatible storage with a public-read bucket, so links to videos and images are plain URLs. |
| `tts` | Optional local narration voice (Kokoro-82M on CPU), started with the `tts` Compose profile. |

### Code map

```
src/app/                 pages and route handlers (/api/projects/**, /api/mcp)
src/components/          UI: workspace (chat, composer, player, editor, timeline, storyboard) and ui/ primitives
src/lib/studio/          the Studio agent
  harness/               director, builder, critic, motion scan and their prompts
  llm/                   provider adapters (gemini, anthropic, openai) behind one interface
src/lib/render.ts        render and store a version (shared by Studio and MCP)
src/lib/generator.ts     sandboxed gen.py runner
src/lib/audio.ts         narration, sound effects and music
src/mcp/server.ts        MCP tools
src/db/                  schema; drizzle/ has the migrations
runtime/                 kv.py (scene-graph runtime), REFERENCE.md, examples
audio-library/           royalty-free sound effects and music beds
tts/                     local voice service
```

The full Studio spec (data model, every HTTP route, the agent, the queue) is in [docs/STUDIO.md](docs/STUDIO.md).

## Getting started

**Requirements:** Docker with Compose, Node 22+, Python 3, and the s2v repository checked out next to this one (`../html-video`, or set `S2V_REPO`).

### Run everything in Docker

```bash
cp .env.example .env
npm ci
npm run docker:up
```

`docker:up` builds the Next.js app on the host and starts Postgres, MinIO, the s2v service and the web app.

- App: http://localhost:3000
- MCP endpoint: http://localhost:3000/api/mcp
- Storage console: http://localhost:9001

### Local development

```bash
docker compose up -d postgres minio minio-init s2v
npm install
npm run dev
```

Useful scripts: `npm run typecheck`, `npm run lint`, `npm run build`, `npm run db:generate` (after changing `src/db/schema.ts`), `npm run smoke` (an MCP client that exercises the tools end to end).

To try Studio without a model key, set `LLM_PROVIDER=fake`. It's a scripted provider that drives the real tools.

## Configuration

Copy `.env.example` to `.env`. The main settings:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | Model for the Studio agent. Without any key, Studio still stores requests and hands them to an MCP client. |
| `LLM_PROVIDER`, `LLM_MODEL` | Pick the provider and override its default model. |
| `LLM_MODEL_CRUISE`, `LLM_MODEL_AUTOPILOT` | Models for the stronger tiers chosen in the composer. |
| `LLM_PRICE_INPUT`, `LLM_PRICE_CACHED`, `LLM_PRICE_OUTPUT` | USD per million tokens, to show the cost of each run. |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Narration (and generated sound when `AUDIO_SOUNDS=elevenlabs`). |
| `AUDIO_VOICE_PROVIDER=local`, `TTS_URL`, `TTS_VOICE` | Use the local Kokoro voice instead of ElevenLabs. |
| `DATABASE_URL`, `S3_*`, `PUBLIC_BUCKET_URL`, `S2V_URL`, `S2V_BUCKET_URL`, `PUBLIC_APP_URL` | Service connections and public URLs. |
| `FFMPEG` | ffmpeg binary for the motion scan (default: the one on `PATH`). |

## Connect an MCP client

Claude Code:

```bash
claude mcp add --transport http keyvi http://localhost:3000/api/mcp
```

Claude Desktop: Settings → Connectors → add a custom connector with `http://localhost:3000/api/mcp`.

Renders take from seconds to a few minutes, so raise the client's tool timeout if it has one (Claude Code: `MCP_TOOL_TIMEOUT=900000`).

| Tool | Does |
| --- | --- |
| `get_guide` | How to write a deck or a kv program |
| `create_project`, `list_projects`, `get_project` | Projects, versions and their files |
| `lint_deck` | Check a deck or generator without rendering |
| `render` | Store the files as a new version and render it; returns the video link and a contact sheet |
| `patch_render` | Apply small edits to a stored version and render it |
| `get_frames`, `get_contact_sheet` | Inspect frames or a range of a rendered version |
| `list_voices` | Voices for narration |
| `list_edit_requests` | Requests a user wrote in Studio for the MCP client to handle |

Files can be an HTML deck or a Python generator (`generator: "gen.py"`). Google Fonts are fetched and cached by name (`fonts: [{ family, weights }]`), and uploaded assets are added automatically.
