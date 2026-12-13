# KeyVi

**KeyVi** (repo and folder `s2v-platform`) is the platform around **s2v**, the tool in `../html-video` that turns an HTML slide deck into an MP4. It stores every render as a version, lets a Claude chat author videos over MCP, and has **Studio**, a web editor where a user prompts, picks frames, regions and spans of the video, and a server-side agent edits the deck and renders a new version.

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
- Do not spend real model credits in tests. Use `LLM_PROVIDER=fake` (a scripted provider that drives the real tools; prompt words `slow`, `fail`, `square`, `portrait`, `defect` change it). It is dev-only and never auto-selected.
- Lean verification: typecheck, lint, one real pass of the changed flow, and a screenshot for UI work. No exhaustive matrices or repeated full runs.
- Keep `docs/STUDIO.md` and `README.md` in sync in the same change when you change a type, a route, a status code, an env var or the data model.
- If the deck format changes in `../html-video`, `docs/GUIDE.md` there must stay current: the agent and MCP clients read it through the service's `/guide`.

**UI**

- Components are [UI SDK](https://ui-sdk.dev) (`@ui-sdk/react`, beta, pinned): unstyled parts that `src/components/ui/*` wrap with the app's Tailwind classes, using UI SDK's part names (`TabsTab`, `CollapsiblePanel`, `Menu`, `DialogBackdrop`, `Toggle` in `ToggleGroup`, `Resizable`). Its docs ship in `node_modules/@ui-sdk/react/docs/` (start at `llms.txt`). Import each component from its entry (`@ui-sdk/react/select`), never the root. Style from `data-slot` and state attributes (`data-open`, `data-pressed`, `data-highlighted`, `data-starting-style` / `data-ending-style` for transitions); `data-selected` is present-without-value, so write `data-[selected]:`, not shadcn's `data-selected:`. No `asChild`: use the `render` prop (`<TooltipTrigger render={<Button />}>`) or `buttonVariants` on a link. Popups use the top layer: no portals or z-index juggling. `npx shadcn add` would bring Base UI back; write a new wrapper on UI SDK instead.
- Menus run items through `onAction(value)` or an item's `onSelect`, not `onClick`. Fields take `onValueChange(value)`. A `Button` or menu item whose handler returns a Promise shows as pending until it settles, so wrap handlers in `void` when that is not wanted.
- Theme (`src/app/globals.css`): light-mode colours come from the six-colour gold palette (`--gold-900` … `--gold-100`), its shades and tints, or mixes of two of them; dark mode is neutral black and gray (chroma 0) with the golds only as accents (primary, ring, button gradient). Text-safe primary is a deep gold (`--primary`); the bright golds are fills. Primary buttons use the `btn-primary` utility (subtle gradient, lit top edge, layered shadow). Nothing is rounded: radius tokens are 0 and a base rule forces `border-radius: 0`, so `rounded-*` classes do nothing. Shadows (`shadow-xs` … `shadow-2xl`) are layered stacks of `--sh-1..3`: warm ink in light, stronger near-black in dark.
- Layout is flush: panels, toolbars, inputs, code blocks, lists and grids sit against their pane's edges with no outer padding, margin or inset box around them. Sections are divided by single 1 px borders (`border-b`, `border-r`); grids of cards share borders instead of gaps. Toolbar controls fill the bar's height as cells; the selected cell gets `bg-muted` plus a 2 px gold bottom bar (`shadow-[inset_0_-2px_0_var(--primary)]`), focus rings are `ring-inset`. Padding belongs only inside content (text in a cell, a chat bubble), around 12–16 px.
- `devIndicators: false` in `next.config.ts` on purpose: the Next dev badge floats over the composer and the editor controls.
- Icons from `lucide-react`, toasts from `toast()` in `@/components/ui/toast` (UI SDK, region in `Providers`), theme from UI SDK's `createColorScheme` (`src/lib/color-scheme.ts`, applied by `Preferences` in `Providers`, saved under the `theme` key; toggle with `colorScheme.set()`). It puts `data-color-scheme` on `<html>`: tokens are `light-dark()` pairs in `:root`, and the `dark:` variant matches Dark, or System when the device is dark. There is no `.dark` class. Do not bring back `next-themes`: its inline script triggers React's "Encountered a script tag" warning.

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
- Runs live in the web process; a restart interrupts one. Tokens and cost are logged per run, but nothing limits them beyond 40 model turns, and a single model call has no time limit (a slow Gemini call has taken 5 minutes with nothing on screen).
- Queue: a plain send while the queue is paused does not resume it; the paused bar can flash for a moment between runs; queued messages cannot be edited in place; the end-of-run race between *Send now* and a finishing run was checked by reading only.
- No authentication (single local user), no deleting of projects or versions.

## Agent cost and quality: progress and open problems (2026-11-18 → 21)

Started from the owner's report that one small Studio chat cost ₹150 on Gemini. Every figure below uses the prices set
in `.env` for `gemini-3.8-flash` (USD per million tokens: input 0.75, cached input 0.075, output and thinking 3.75) and,
unless noted, the same prompt: "create a video explaining trees in DSA, 1–2 min".

**Branch state.** Usage logging and the markdown chat are committed (`59d2ad0` on `studio-editor`, the restore point).
Everything else below is on branch `slide-tools`, **not committed**.

### Done

- **Usage logging** (committed). Every provider returns `LlmTurnResult.usage` (`input` incl. `cached`, `output`,
  `thoughts`); `src/lib/studio/usage.ts` sums it per run; each call logs `[studio] msg N call K (provider/model): in … (cached …) out … thoughts … | run: …`;
  the run's totals and per-call list are stored in `messages.usage` (migration `0003`) and shown after the step count
  ("· 1.24M tokens · $0.31", breakdown on hover). Cost needs `LLM_PRICE_INPUT`, `LLM_PRICE_OUTPUT` (and optionally
  `LLM_PRICE_CACHED`) in `.env`, plain numbers with no inline comment. Runs before 2026-11-18 have no usage.
- **Slide tools** (`src/lib/studio/slides.ts`, `slide-tools.ts`). `outline`, `read_slides` and a batch `slides` tool
  (insert html / `copy_of` + `count` + `edits`, edit, replace, delete, move, set duration/transition/name), all or
  nothing per call. The deck file stays an ordinary s2v deck: slides are cut out by exact text ranges and spliced back,
  everything else byte for byte (a comment before a slide travels with it). A slide's id is its `data-slide-name`
  (stored in the file; s2v and Hyperframes ignore it; `data-name` and `data-label` are taken by Hyperframes); unnamed
  slides get `s1, s2…` for the run. `write_file` refuses a deck over 16,000 characters; `write_file`/`edit_file`
  results on a deck list its slide ids.
- **No lint tool for the model.** `render` runs the service's lint first and, on errors, returns them without storing
  a version (no failed-version clutter, no separate lint calls).
- **Seen images leave the history** (`dropSeenImages()` in `agent.ts`): a tool image is sent once; before the next
  results go in it becomes a one-line note. The request's own images (current sheet, annotations) stay.
- **Prompt** (`PREAMBLE`): work slide by slide; name slides; "make a motion video, not a slideshow" (scenes and beats,
  one keyframe per beat via `copy_of` + edits, lasting elements on the same `data-id`, morphs of 0.4–1 s, holds of
  0.3–1.5 s, target shape for a 60–90 s explainer); "use the whole toolbox" (draw, stagger/delay, ease, sub-decks,
  spin, media, camera via a wrapper group).
- **Motion check** in every render result (`motionCheck()` in `slides.ts`): keyframes, transitions by kind, morph
  share, neighbours sharing a `data-id`, average hold, which per-element features are used; it calls a deck of 5+
  keyframes a SLIDESHOW when under half the transitions are morphs or most neighbours share nothing.

### Measured runs

| Project | Setup | Calls | Versions | Cost | Notes |
| --- | --- | --- | --- | --- | --- |
| `t72ia5kbei7p` | before everything (7 change requests) | ≈132 | 7 | ≈ $1.79 (owner's ₹150, not logged) | 56 `read_file`, 16 `get_frames`; ≈ 19 calls per version |
| `dkk89a0ehjwo` | whole-file writes | 13 + 10 | 2 | $0.301 + $0.169 wasted | each fix rewrote the 55–62 KB deck; the second request hit the 32K output cap and was cancelled |
| `xz0pbj6evraz` | slide tools | 37 | 5 | $0.419 | v1 $0.180; fixes $0.04–0.09 each (output 0.8–8.9K); context grew to 95K |
| `m5y1oqxasn75` | + no lint, images dropped | 18 | 2 | $0.478 | a rejected `after: "s1"` batch ($0.043, fixed); one cache miss after an image drop ($0.041); the polish replaced all 14 slides ($0.147); a slideshow (0 `data-id`s, 0 morphs) |
| `eetl01045usi` | + motion prompt, motion check | 36 | 2 | $0.526 | 18 keyframes, 71% morphs, `data-draw` on 67 elements; 174 lint warnings (57 KB) cost ≈ $0.11 |
| `4c5ela4vgsjm` | Claude Opus over MCP (reference) | – | 1 | not logged | 29 keyframes, 86% morphs, 3 sub-decks, 4 media, 105 draw, 31 stagger/delay, 104 ease: the quality target |

### Open problems

1. **Re-sent context is most of the bill.** In `eetl01045usi` the model wrote ≈50K tokens and read ≈2.76M: 36 calls
   × a context that grew from 12K to 154K. Opus making a video without the tool, in one pass, used much less (the owner's observation; not measured here).
   Levers: fewer loop rounds (write, render, fix clear defects only), shorter prompt, compact tool results.
2. **Diagnostic floods.** `render` (and the old lint) return every warning and the full report: 174 warnings, 57 KB,
   +46K tokens in one result, then cached in every later call (≈ 22% of that run). Fix: errors in full, warnings
   grouped by code with a count and a few examples. **Done 2026-11-21** (`src/lib/diagnostics.ts`): errors in full
   (25 max), warnings one line per code (count, slide ranges, first message), s2v's duplicate `report` text dropped;
   `lint` (Studio) / `lint_deck` (MCP) take `code` to list one code in full. A synthetic 174-warning flood: ≈56K chars → 0.5K.
3. **Gemini Flash's judgement.** Without the motion prompt it built slideshows; with it, structure improved but it
   still skips sub-decks and media, redesigns every slide in a polish round, and changes the heading on every beat of a
   scene (so the whole slide dims during text crossfades). Far below Opus on the same prompt.
4. **Layout mistakes it doesn't catch.** `eetl01045usi`: every tree edge 80 px below its nodes, because the CSS made
   the SVG 640 px tall while its `viewBox` was 480 (centred, `meet`); text spilling out of node circles; labels on
   nodes. The 400 px sheet tiles hide it and the model never checks a diagram at full size. Proposed: a prompt rule
   (nodes and connectors in one coordinate system, SVG CSS size = viewBox) and diagram helpers with computed geometry.
5. **Slow, silent calls.** Gemini answered at ≈ 30 tokens/s on 2026-11-19: a first call took 5 minutes with no bytes
   received (a tool call arrives whole at the end). No per-call timeout; the UI shows nothing meanwhile.
6. **Rejected batches waste output.** A whole `slides` batch is refused for one bad id or a missing `op`; the model
   then resends all of it. Ids are now returned after writes; a missing `op` still costs a resend.
7. **Possible cache misses after an image drop** (one seen, `m5y1oqxasn75` call 12: 9K of 60K cached). Watch; if it
   repeats, drop images less often.
8. **The snapshot format is verbose for models.** Every keyframe repeats the scene (Opus's deck: 61 KB for 29
   keyframes). Opus without the tool wrote a pycairo program (`draw(t)` per frame, ≈ 20 KB for 30 s, computed layout,
   ambient motion, sound effects) in one pass, which is why it was far cheaper. **Generators added 2026-11-21**
   (`src/lib/generator.ts`, "code mode", Python since the same day; a first JS version was replaced): the model writes a
   Python program (`gen.py`, standard library only) that writes `deck.html` and its other files with plain `open()`.
   Studio: the `generate` tool runs it, puts every file it creates or changes into the workspace and renders them in one
   call (`render: false` only checks); the prompt makes it the default for new videos (skeleton in `agent.ts`), and
   changes go into the generator (then `generate`) or straight into one keyframe (slide tools, then `render`), the
   model's choice per change. MCP: `render` / `lint_deck` / `patch_render` take `generator: "gen.py"`. Guards, not a hard
   sandbox: `python3 -I -B`, an empty environment, rlimits (CPU 40 s, 2 GB, 64 MB files), a 30 s wall clock and an
   audit hook that refuses processes, sockets, ctypes, writes outside the temp folder and reads outside it and Python's
   own library (tested: `/etc/passwd`, `../`, `/tmp` writes, subprocess, `os.system`, sockets, urllib, ctypes, listing `/`,
   endless loops). The image installs Debian's `python3`. Not yet measured against a hand-written deck on the same prompt.
   **Compact generators (2026-11-21).** Run 83 (`5pasbsav93hz`, $0.61) wrote a 53 KB `gen.py` that was a hand-written deck
   in Python: 23 single-use `build_slide_*` functions (62% of the file), 211 literal tags, a deck only 1.8x the code, and
   five whole-file rewrites ($0.40 of output). Now the prompt asks for the shortest program at equal quality (write nothing
   twice, scenes as functions of state, computed algorithm steps, terse code fine, edit_file after the first write and
   generate in the same turn; 14-line skeleton, 10 keyframes, 7x). Every generate result carries a GENERATOR CHECK: size,
   keyframes, deck/code ratio, functions that ran exactly once or never (counted with `sys.setprofile` during the run),
   literal tags. On run 83's file it flags all of that; the skeleton passes.
9. **Tool-side gaps found on the way** (in `../html-video/docs/gaps.md`): `data-draw="0"` leaves cap stubs,
   `morph-ancestor-paint` warns once per element per morph, no sound effects, still holds, typing/counters need a
   sub-deck file.

### Sound (Phase 9, 2026-11-22)

Spec and as-built notes: "Phase 9" in `../html-video/CLAUDE.md`. Here: `src/lib/audio.ts` reads `data-say` / `data-take` /
`data-sfx` / `data-music` / `data-voice` from the entry deck (same slide numbering as s2v's parse), records takes with
`/with-timestamps`, sound effects (14 presets, `SFX_PRESETS`, or `prompt: …`) and a music bed (music API, else a looped
sound-model bed: this account's free plan gets 402 from `/v1/music`), caches everything in the bucket under
`audio-cache/`, and adds the files plus `audio/manifest.json` to every lint and render (Studio `deckFor`, MCP
`withAudio`). Results carry one `audio:` line (and s2v's verify line its loudness). `list_voices` in Studio and MCP.
Checked end to end through the MCP connector (render with a generator, then `patch_render` of one line: only that take
re-recorded) and Studio's `generate`. Not yet: ElevenLabs credits in the run's cost (only characters in the line); the
Docker `s2v` image must be rebuilt to get the audio code.

### Output review harness (2026-12-13)

Run `wl2lm6drv6vj` (Gemini, "vertical short" on BSTs) built a 16:9 video with headings under tree nodes, a near-empty
keyframe and 16 px labels, and finished after ONE render ($0.05): the builder never looked, and the draft phase also
stopped at its first frames. Now every draft and version passes a deterministic layout check (measurements.json:
overlaps, off-canvas, small text, wrong canvas shape) and a separate reviewer call (own prompt and tool, sees frames, not
the builder's reasoning), and the run cannot finish before the review; problems go back as one fix request, at most 2
reviews per phase, leftovers listed in the final message. "Output review" in `docs/STUDIO.md`. Checked with the fake
provider (draft and build, both rounds); not yet measured on Gemini (cost per review, how strict it is).

### Tiers (2026-12-13)

A slider in the composers picks Steer / Cruise / Autopilot (Gemini 3.8 Flash / 4 Hydrogen / 4 Carbon by default, prices
from a vendor list, not Google's page). The UI never shows model names. "Tiers" in `docs/STUDIO.md`.

### Proposed next steps (not started)

1. ~~Summarise diagnostics in tool results (problem 2).~~ Done.
2. Per-call timeout and a "model is writing… 2 m 30 s" indicator (problem 5).
3. Prompt rules for diagrams and for keeping a scene's heading fixed; worked examples from the best Opus decks in the prompt.
4. A builder or helper layer with computed geometry (trees, graphs, charts, code listings) that emits deck HTML.
5. In s2v: fix the draw stubs and the warning flood; consider sound effects, life during holds, built-in micro-animations, delta keyframes.
6. Keep collecting good Opus runs: they are the examples for step 3 and a fine-tuning set if that is ever wanted.
