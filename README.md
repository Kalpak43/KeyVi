# s2v platform

The platform around [s2v](../html-video), the tool that turns an HTML slide deck into an MP4.

- **Claude is the only author.** You connect this app to Claude as an **MCP server** and ask for a video. Claude reads the s2v guide, writes the deck (HTML, sub-decks, fonts, images), sends it over MCP, and gets back links and a contact-sheet image. It shows you the links and iterates.
- **Every render is a new version.** Sources, assets, plan, lint report, video and contact sheet are stored per version. Nothing is overwritten. A failed render is stored too.
- **One project per chat.** The MCP server cannot see the chat, so Claude calls `create_project` at the start and passes the project id in later calls (the tool descriptions say so).
- **The web UI is read-only** and has no AI. It shows the projects, their versions, the video, the sources, the assets and the plan. The only editable field is the link to the chat.

## Architecture

```
Claude ──MCP (Streamable HTTP)──▶ web  /api/mcp ──HTTP──▶ s2v service (lint, render, frames)
                                   │  └─ UI (Next.js, server components)
                                   ├──▶ Postgres  (projects, versions, files, artifacts)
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
fonts/google/<family-slug>/<weight>[i].ttf                       Google Fonts cache (shared by all projects)
```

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

`.env` is read by both Compose and `next dev`. Other scripts: `npm run lint`, `npm run build`, `npm run typecheck`, `npm run db:generate` (after editing `src/db/schema.ts`), `npm run smoke`.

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
| `lint_deck(project_id, entry, files, fonts?, options?)` | Diagnostics from the service; nothing stored |
| `render(project_id, entry, files, fonts?, note?, options?)` | Stores sources as version n, renders, stores outputs; returns the verify line, warnings, links (video, sheet, plan, measurements, project page) and the contact sheet as image content. A lint or render failure is stored as a `failed` version and returned with its diagnostics |
| `get_frames(project_id, version?, frames?, times?, width?)` | PNG frames (image content) of a rendered version, up to 32 |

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
projects   id (short slug), title, chat_url?, created_at, updated_at
versions   id, project_id, number (unique per project), note, entry, options (json),
           status 'rendering' | 'rendered' | 'failed', lint (json: errors, warnings, diagnostics, report?),
           result (json: frames, width, height, fps, seconds, renderSeconds, verified, versions, size),
           error?, created_at
files      version_id, path, kind 'source' | 'asset' (by extension), size, content_type, key
artifacts  version_id, kind 'video' | 'sheet' | 'plan' | 'measurements', key, size, content_type
```

Differences from the first sketch: `versions.status` also has a transient `rendering` (a row is reserved before the render, so two parallel renders get different numbers; a crash leaves it visible instead of lost), and `versions.options` records the render options. Sources are `.html .htm .css .js .mjs .json .txt .md .xml .csv`; everything else (fonts, images, SVG) is an asset.

## Environment variables

See `.env.example`.

- `DATABASE_URL`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`: the server's connection to Postgres and MinIO.
- `PUBLIC_BUCKET_URL`: links for the model and the browser.
- `S2V_BUCKET_URL`: the bucket as the s2v container sees it.
- `S2V_URL`: the render service.
- `PUBLIC_APP_URL`: project links.
- Compose only: `POSTGRES_*`, `MINIO_*`, `*_PORT`, `S2V_REPO`, `S2V_HEAP_MB`, `S2V_UID`/`S2V_GID`. The `web` container overrides the service URLs with its internal ones.

## Dependencies

| Package | Why |
| --- | --- |
| `next`, `react`, `react-dom` | UI and the MCP route in one app |
| `@modelcontextprotocol/sdk`, `zod` | The MCP server and tool input schemas |
| `drizzle-orm`, `pg`, `drizzle-kit` (dev) | Postgres access and migrations |
| `@aws-sdk/client-s3` | Talking to MinIO |
| `highlight.js` | Syntax highlighting of sources and plan (core + 4 languages) |
| `tailwindcss`, `@tailwindcss/postcss` (dev) | Styling |
| `tsx` (dev) | Runs the smoke script and migrations from TypeScript |
| `typescript`, `eslint`, `eslint-config-next`, `@types/*` (dev) | Types and lint |

## Not now

Auth (single local user), isolation of untrusted decks, quotas, timeouts on the render call, deleting projects or versions.
