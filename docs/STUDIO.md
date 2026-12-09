# Studio

Studio is the web editor of KeyVi. A user describes a video in a prompt box, an agent on the server writes the deck and renders it, and the user then edits the result by prompting: they pick a frame, a region of a frame or a stretch of time in the video, attach it to a message and say what to change. Every render is a new immutable version.

This file is the spec of what is built. The code is the final truth. The other docs:

- [README.md](../README.md): what the platform is, how to run it, the MCP surface.
- [SERVICE-API.md](SERVICE-API.md): the contract of the s2v render service the platform calls.
- [CLAUDE.md](../CLAUDE.md): working rules for an agent in this repo.

Naming: the UI says **keyframe**. The API, `plan.json` and the model's prompts say **slide**. Types such as `TimelineSlide` and fields such as `slide` are 1-based slide numbers; the UI shows them as `K1`, `K2`, and so on.

## Product flow

1. **Home (`/`).** A prompt box with an asset upload and a size picker (16:9 1920×1080, 9:16 1080×1920, 1:1 1080×1080). Cmd/Ctrl+Enter submits. Submitting calls `POST /api/projects` and moves to the workspace.
2. **Workspace (`/projects/[id]`).** Two resizable panels.
   - **Left: the conversation.** Messages, the live activity of the running job, and the composer. The sidebar header holds the project title and the link to the Claude chat that works on the project.
   - **Right: the video.** A version switcher (`v1`, `v2`, … with a status dot), the tabs **Preview** and **Editor**, and the buttons **Source**, **Assets**, **Plan** and **Download**. Until the first version exists the right side shows a generating state.
3. The URL carries the picked version and tab (`?v=3&tab=editor`). The page follows new versions while the user is on the newest one or a run is going.
4. Projects made over MCP open in the same workspace and can be edited the same way. Requests written in the editor can be handed to a Claude chat over MCP instead of the in-app agent.

The client polls `GET /api/projects/[id]/state` every 1.5 s while a job runs and every 8 s otherwise.

### Preview

The video player for the picked version.

### Editor

The editor shows one rendered version frame by frame. Other versions can be picked in the switcher; a version that is still rendering or failed shows a message instead.

- **Frame-accurate seeking.** The editor drives a paused `<video>` and seeks to the middle of frame `n`: `currentTime = (n + 0.5) / fps`. Arrow keys step 1 frame, Shift+arrow 10 frames, Space plays and pauses, Escape clears the selection. The transport also has previous and next keyframe.
- **Selection modes.** *Whole frame* shows a **Revise frame** button over the video. *Region* lets the user drag a rectangle (move and resize with eight handles) and press **Revise**. Both attach an annotation to the next message. The region is stored normalised (0..1 of the canvas, `x` and `y` are the top-left corner).
- **Span.** A span covers the frames `frame..toFrame` inclusive. The user drags on the timeline (the **Span** button makes every drag a span; otherwise a short click seeks and a drag selects) or Shift+clicks to extend from the playhead. Edges snap to keyframe and transition boundaries within 8 px; Alt disables snapping; the two handles resize it. **Revise span** attaches it. If a region is drawn, the span carries it ("this area during the span").
- **Timeline.** One block per hold (with a thumbnail and a `K<n>` label), one per transition (with its kind), a dashed marker for a cut, a ruler in seconds, zoom and fit. Markers under the track show annotations attached to the message being written (primary colour) and annotations of earlier requests (amber). A **Keyframes** view shows the thumbnails as a strip instead.
- **Annotations are chips** above the composer: a thumbnail, a number and `v3 · 0:02.10 · region` (spans: `v3 · 2.10–4.50 s · K2→K3`). Up to 12 per message. Chips in the conversation jump back to the frame or span in the editor.

### Source, Assets, Plan

- **Source** shows the text files of the picked version.
- **Assets** lists the version's binary files and the project's uploads (add, delete).
- **Plan** shows `plan.json` of the version.

### Conversation

- A user message shows its annotation chips, its text and the version it is about (`on v3`).
- An assistant message is one run: the model's text as it streams, a tool feed (`edit_file deck.html`, `render`, `contact_sheet`, …) with a one-line result per call and the contact sheet image of a render, the versions the run produced, the run time, and on failure the error with a **Retry** button (only on the newest failure).
- Requests that a running job took with *Send now* are grouped above the answer of the run that took them ("Added to current run"). Waiting messages are listed last.
- A request saved for a Claude chat shows a badge: "Saved · no model connected" (no key on the server) or "Waiting for Claude chat" (sent there on purpose). With an agent available and nothing running it has **Run now**. When the chat resolves it, the badge becomes "handled in v7".

### Composer

- **Enter** sends, Shift+Enter is a new line. The primary button reads **Send** (**Queue** while a run is going; **Save for Claude chat** when no agent is available). The paperclip uploads assets; files can also be dropped.
- While a run is going and the box is empty the action slot is **Stop**.
- The menu next to the button has **Send now** (only while a run is going; Alt+Enter) and **Send to Claude chat (MCP)**.
- *Queue paused · N waiting* with **Resume** appears when nothing runs and queued messages exist.

## Data model

All changes to the schema are additive (migrations `0001` and `0002` in `drizzle/`). Existing data is never dropped or rewritten. Migrations run when the server starts (`src/instrumentation.ts`).

| Table.column | Notes |
| --- | --- |
| `projects.origin` | `'mcp'` (default, existing rows) or `'studio'`. Added in `0001`. |
| `uploads` | `id`, `project_id` (cascade), `path`, `size`, `content_type`, `key`, `created_at`; unique `(project_id, path)`. The user's assets. `path` is always `assets/<name>` with characters outside `A-Z a-z 0-9 . _ -` turned into `-`. Bucket key `projects/<id>/uploads/<path>`. Added in `0001`. |
| `messages` | `id`, `project_id` (cascade), `role` (`user` \| `assistant`), `text`, `annotations` (jsonb, user messages), `base_version`, `target` (`studio` \| `mcp`, user messages), `status`, `events` (jsonb, assistant messages), `version_numbers` (jsonb), `usage` (jsonb, assistant messages run in Studio: `StoredUsage`, added in `0003`), `error`, `created_at`, `updated_at`. Added in `0001`. |
| `messages.picked_by` | Integer, null by default: the assistant message whose run took this user message ("Send now"). Added in `0002`. |

`messages.status`:

| Status | On | Meaning |
| --- | --- | --- |
| `done` | user | A studio request that was sent, or one a run has taken. Default for target `studio` |
| `pending` | user | Target `mcp`: waiting for a Claude chat to resolve it. When an MCP render lists it in `resolves_requests` it becomes `done` and `version_numbers` = `[n]` |
| `queued` | user | Sent while a run was going; waits for a run of its own |
| `steer` | user | Sent with *Send now*; waits to be added to the running job |
| `running` | assistant | The run is going |
| `done` / `failed` / `cancelled` | assistant | How the run ended. `updated_at` is the end time (it is written last) |

A user message stored only because no agent is configured has `target = 'mcp'`, `status = 'pending'` and `error = 'parked: no model connected'` (the "parked" marker). A message the user sends to the chat on purpose has no marker.

`messages.annotations` holds `StoredAnnotation[]`: the `Annotation` plus what the server resolved (`time`, `slide`, `segment`, for spans `toTime` and `covers`) and bucket keys that never leave the server (`imageKey`, `cropKey`, and for spans `startKey`, the start frame with the region outlined). `events` holds `StoredEvent[]`: the `AgentEvent` kinds below.

The run registry is in memory (`globalThis.__s2vStudioRuns`, one entry per project). The database only knows the message status.

### Bucket keys added by Studio

```
projects/<id>/uploads/assets/<name>                 user assets
projects/<id>/annotations/<uuid>.png                the frame with the region outlined (spans: the 8-tile sheet of the span)
projects/<id>/annotations/<uuid>-crop.png           the region cut out of the frame (8% padding)
projects/<id>/annotations/<uuid>-start.png          spans: the start frame with the region outlined
projects/<id>/v<n>/thumbs/<frame>.png               timeline thumbnails, 320 px wide
projects/<id>/v<n>/frames/<frame>-<w>.png           single frames at width w (the frame route)
projects/<id>/v<n>/sheets/<hash>.png                contact sheets
```

The keys of the MCP side (`v<n>/source/…`, `v<n>/output/…`, `fonts/google/…`) are in the README.

## Types

Client-safe, in `src/lib/studio/types.ts` (no server imports).

```ts
interface Annotation {
  version: number;          // the version the frame belongs to
  frame: number;            // 0-based
  region: { x: number; y: number; w: number; h: number } | null;   // normalised 0..1; null = whole frame
  note?: string;            // max 1000 chars
  toFrame?: number;         // a span: frames frame..toFrame inclusive (toFrame > frame)
}
interface ResolvedAnnotation extends Annotation {   // what the server stores and returns
  time: number;             // seconds
  slide: number | null;     // 1-based slide in a hold; the outgoing slide in a transition
  segment: { type: 'hold'; slide: number } | { type: 'transition'; kind: string; from: number; to: number } | null;
  imageUrl: string | null;  // bucket URL (see "Bucket keys")
  toTime?: number;          // spans
  covers?: SpanCover[];     // spans: every segment touched, in order, with partial: boolean
}
type AgentEvent =
  | { t: 'text'; text: string }
  | { t: 'tool'; id: string; name: string; summary: string; status: 'running' | 'ok' | 'error'; detail?: string; imageUrl?: string }
  | { t: 'version'; number: number; status: 'rendered' | 'failed' }
  | { t: 'pickup'; ids: number[] };   // requests added with "Send now"
interface MessageDTO {
  id: number; role: 'user' | 'assistant'; text: string;
  annotations: ResolvedAnnotation[] | null; baseVersion: number | null; target: 'studio' | 'mcp' | null;
  status: 'pending' | 'queued' | 'steer' | 'running' | 'done' | 'failed' | 'cancelled';
  pickedBy: number | null; events: AgentEvent[]; versionNumbers: number[]; usage: StoredUsage | null; error: string | null;
  createdAt: string; finishedAt: string | null;   // finishedAt: assistant rows that are not running or pending
}
interface ProjectState {
  project: { id: string; title: string; origin: 'mcp' | 'studio'; chatUrl: string | null };
  agent: { available: boolean; provider: 'gemini' | 'anthropic' | 'openai' | 'fake' | null; model: string | null };
  running: boolean;                 // an assistant message is `running`
  versions: VersionDTO[];           // newest first
  messages: MessageDTO[];           // oldest first
  uploads: UploadDTO[];
}
```

`StoredUsage` (in `src/db/schema.ts`): `provider`, `model`, `calls`, `input` (includes `cached`), `cached`, `output`, `thoughts`, `costUsd` (null without prices) and `turns` (one `{ input, cached, output, thoughts }` per model call). `UploadDTO` (`id`, `path`, `size`, `contentType`, `url`), `VersionDTO` (`number`, `status`, `note`, `entry`, `createdAt`, `error`, `result`, `warnings`, `errors`, `videoUrl`, `sheetUrl`), `Timeline` (`version`, `fps`, `totalFrames`, `width`, `height`, `videoUrl`, `slides: TimelineSlide[]`, `segments: TimelineSegment[]`) and `SpanCover` are in the same file. A `TimelineSlide` has `clipStart`, `clipEnd` (exclusive), `holdStart`, `holdFrames`, `thumbFrame` (the middle of the hold) and `thumbUrl`.

`agent.provider` can be `'fake'`; the UI shows it as "Fake (dev)".

## HTTP API

JSON unless noted. Errors are `{ "error": string }` with a 4xx or 5xx status. No authentication.

| Route | Request | Response |
| --- | --- | --- |
| `POST /api/projects` | multipart: `prompt` (required), `files` (0..n), optional `size` (`1920x1080`), `fps` (24, 25, 30, 60) and the toggles `narration`, `sound`, `plan` (`"0"` = off, missing = on) | `201 { id }`. Creates the project (origin `studio`, title = the first ~60 chars of the prompt cut at a word), stores the uploads and the first message, and starts the run when an agent is available. Without one the message is stored parked (target `mcp`). `400`: no prompt, bad `size` or `fps`, a file over 25 MB, not multipart. `500`: uploads could not be stored. A run that fails to start is logged and the response is still `201` |
| `GET /api/projects/[id]/state` | | `200 ProjectState`. `404` unknown project. Also marks runs left over from a restart as failed (see "Run registry") |
| `PATCH /api/projects/[id]` | `{ title?, chatUrl? }` (`chatUrl`: an http(s) URL, `""` or `null` clears it) | `200 { ok: true }`. `400` invalid, `404` |
| `POST /api/projects/[id]/messages` | `{ text, annotations?, baseVersion?, target?, mode?, options? }`: `text` 1..20000 chars, up to 12 annotations, `target` `studio` \| `mcp`, `mode` `queue` \| `now`, `options` `{ narration?, sound?, plan? }` (booleans, missing = on), `beats` (up to 12 `{ storyboard, beat, region }` marks on storyboard frames; `400` when the storyboard or the beat's frame does not exist) | `202 { message }`. See below. `400` invalid body, bad annotation (version not rendered, frame out of range, region under 0.2% of the canvas, `toFrame` not greater than `frame`), or target `studio` without an agent. `404` unknown project. `409` a run could not be started because one is going. `500` the annotation images could not be made |
| `POST /api/projects/[id]/messages/[messageId]/send-now` | | `202 { message }`: a `queued` request becomes `steer`, or, with no run going, starts its own run (the assistant message is returned). A request already `steer` returns `202` unchanged. `409` no longer waiting. `404`, `400` bad id |
| `POST /api/projects/[id]/messages/[messageId]/approve` | | Approves a storyboard (`messageId` = its assistant message): stores a user message `kind: 'approve'` (`options.approves` = the storyboard id) and starts the builder with the storyboard and the request's toggles. `202 { message }`. `404` no storyboard with that id; `409` already approved, a newer storyboard exists, or a run is going; `400` no agent |
| `POST /api/projects/[id]/messages/[messageId]/run` | | "Run now": `202 { message }` (the new assistant message). Starts an in-app run for a parked or `pending` MCP request (it becomes target `studio`, `done`), or retries a user request whose latest answer failed or was cancelled (or has none). `400` no agent, already answered, still queued; `404` no such request; `409` a run is going |
| `DELETE /api/projects/[id]/messages/[messageId]` | | `200 { ok: true }`. Removes a `queued` or `steer` message. `409` a run already took it. `404`, `400` |
| `POST /api/projects/[id]/queue/resume` | | `202 { message }`: starts the oldest `queued` request (steer messages first, see "The queue"). `404` nothing waiting, `409` a run is going, `400` no agent |
| `POST /api/projects/[id]/cancel` | | `200 { ok: true }` whether or not a run was going |
| `POST /api/projects/[id]/uploads` | multipart `files` | `200 { uploads: UploadDTO[] }`. Same path replaces the file. `400` no files or a file over 25 MB |
| `DELETE /api/projects/[id]/uploads/[uploadId]` | | `200 { ok: true }`. `404` unknown, `400` bad id |
| `GET /api/projects/[id]/versions/[n]/timeline` | | `200 Timeline`. Makes and caches the thumbnails on the first call. `404` the version is not rendered or has no plan or video |
| `GET /api/projects/[id]/versions/[n]/frame/[frame]?w=960` | `w` 16..3840 | `200 image/png`, cached in the bucket and with an immutable cache header. `404` version not rendered, frame outside `0..totalFrames-1`; `400` bad number or `w` |

Other routes: `GET /api/health`, `POST /api/mcp` (the MCP server, see the README).

What `POST /api/projects/[id]/messages` does:

- **Target.** Default `studio` when an agent is available, else `mcp`.
- **`baseVersion`.** The given one, else the version of the first annotation, else the latest rendered version.
- **Annotations are resolved before the message is stored** (images made, frame located in the plan).
- **Target `mcp`.** Stored `pending`, returned as the user message.
- **Target `studio`, no run going.** The user message is stored `done`, a run starts, the response carries the new (running) assistant message.
- **Target `studio`, a run going.** The message is stored `queued` (`mode: 'queue'`, the default) or `steer` (`mode: 'now'`) and returned as the user message. There is no 409.

## The agent

Code: `src/lib/studio/agent.ts` (loop), `tools.ts` (tools), `workspace.ts`, `annotations.ts`, `sheet.ts`, `timeline.ts`, `llm/` (providers).

### Workspace

A run works on an in-memory map of path to file. It is seeded from the base version's files (sources and assets, bucket keys; contents load when first read) plus the project's uploads. Uploads are always at `assets/<name>`, win over a version file of the same path, and cannot be overwritten or deleted by the model (an `edit_file` on them is also refused). With no base version the workspace holds only the uploads and the entry is `deck.html`. Otherwise the entry is the version's entry. Nothing is written to the bucket until `render`; unrendered edits are lost when the run ends.

### Tools

| Tool | Does |
| --- | --- |
| `list_files` | Every path with its size |
| `read_file` | A text file (up to 120,000 characters; `offset` and `limit` are lines). Images come back as images (under 4 MB) |
| `write_file`, `edit_file`, `delete_file` | Create or replace a file; replace an exact string (must match once unless `replace_all`); delete. `write_file` refuses an HTML file with slides over 16,000 characters (build decks slide by slide). On a deck, the results of `write_file` and `edit_file` list its slide ids |
| `outline` | The slides of a deck or sub-deck file (`path`, default the entry): id, position, duration, transition, `data-id`s, sub-deck links, size, the start of its text; head and tail sizes; how many slides have no name |
| `read_slides` | The HTML of slides by id; `head: true` adds everything before the first slide |
| `slides` | A batch of operations on one file, in order, all or nothing: `insert` (`html` of one or more slides after an id or `"start"`, or `copy_of` + `count` + `edits`), `edit` (exact replacements in one or more slides), `replace`, `delete`, `move`, `set` (`duration`, `transition`, `name`). Returns the new ids. See "Slides" below |
| `render` | Lints the workspace on the service first: with errors it returns them and stores **no** version. Otherwise renders and stores a new version (`renderAndStore`, the code the MCP tools use). Returns the verify line, warnings, a **motion check** of the entry deck (below), the keyframes contact sheet with its legend, and, for an annotated request, the annotated frames again (below). A render that fails after lint is stored as a `failed` version. Warnings are grouped by code (`src/lib/diagnostics.ts`). Inputs: `note` (required), `fonts`, `entry` |
| `generate` | The whole generator cycle in one call: `code` creates the program, `edits` (exact replacements, all or nothing) change it; then it runs the Python generator (`generator`, default `gen.py`; `src/lib/generator.ts`), puts every file it creates or changes into the workspace, adds a GENERATOR CHECK, and does exactly what `render` does. Code and edits are kept when the run fails. `render: false` runs and checks only. A failing generator returns its traceback and changes nothing. The default way to make a new video; `write_file` has no deck-size limit for `.py` files |
| `list_voices` | ElevenLabs voices for `data-voice` (only when the user asks for a voice) |

Sound (Phase 9): `generate`, `render` and `lint` first run the audio step (`src/lib/audio.ts`): `data-say` / `data-sfx` / `data-music` become cached ElevenLabs files plus `audio/manifest.json`, and the result gets one `audio:` line. The prompt's "STORY, SCRIPT, PICTURE" section makes narration the default.
| `lint` | Lint without rendering: `code` lists one diagnostic code in full |
| `contact_sheet` | Any version: mode `keyframes` or `range` (`from_frame`, `to_frame`, `count` up to 32) or explicit `frames` (up to 32); `columns` up to 8; `width` 160..1280 (default 400) |
| `get_frames` | Up to 8 frames or times of a version as images, width default 960 |

There is no `lint` tool for the model (its handler stays for the fake provider): `render` checks first.

**Slides** (`src/lib/studio/slides.ts`, `slide-tools.ts`). A deck file is a head, its `<section data-slide>` elements and a tail. They are found by exact text ranges (comments and `<style>`/`<script>` bodies masked), changed, and spliced back; everything outside a changed slide is kept byte for byte, and the text before a slide (a comment) moves and is deleted with it. A slide's id is its `data-slide-name` (lowercase letters, digits, `-`, `_`, up to 48, unique in the file, not of the form `s<n>`), kept in the file and ignored by s2v and Hyperframes. Unnamed slides, and slides with a duplicate name, get `s1, s2…` for the run (kept on the workspace while the count matches). Copies of a named slide are named `<name>-2`, `-3`… unless `names` are given. A batch that would leave an invalid or duplicate name, or a slide that is no longer exactly one section, changes nothing.

**Motion check** (`motionCheck()` in `slides.ts`), added to every successful `render` result: keyframes, transitions by kind, the share of morphs, the share of neighbouring keyframes that share a `data-id`, the average hold, and which per-element features the deck uses (sub-decks, media, `data-draw`, spin, delay/stagger, `data-ease`). A deck of 5 or more keyframes with under half morphs or under half neighbours sharing elements is called a SLIDESHOW with advice; an average hold over 3 s gets its own note; a deck of 6 or more keyframes using none of the features gets a nudge.

Google Fonts go in the `fonts` input of `render`, as for MCP (`src/lib/fonts.ts`). Fonts a render adds are remembered in the workspace for later renders of the run.

### Planner and storyboard

A request carries three toggles (`RequestOptions`: `narration`, `sound` = music and sound effects, `plan`), chosen in a
menu next to the prompt (home and workspace composer, remembered in the browser) and stored in `messages.options`.
With `plan` on and no rendered version yet (`runMode` in `agent.ts`), the run is a **planner** run: `plannerPrompt()`
(how to interpret the request and plan scenes and beats, what the builder can draw, the essence of motion graphics),
one tool `submit_storyboard` (`src/lib/studio/storyboard.ts`), no workspace tools. The storyboard (title, idea, look,
format, seconds, audio, scenes of beats with picture, motion, say, words, sfx) is validated, the toggles are applied to
it (narration off drops the lines, sound off the music and effects), and it is stored on the assistant message
(`kind: 'storyboard'`, `storyboard`). The same run then **draws** it: a draft phase with a fresh conversation, the kit
prompt and only `generate` in draft mode (`ToolContext.draft`, `draftFrames` in `tools.ts`). The draft builds gen.py
(one `v.beat` per numbered beat), renders it silently (no audio is made, holds of 0.6 s, no version stored), takes the
middle frame of each keyframe's hold (540 px wide) and stores frames and gen.py under
`projects/<id>/storyboards/<message id>/`; `storyboard.frames` (one URL per beat), `draftKey` and `draftNote` (beats and
keyframes do not line up, or the draft failed: the storyboard can still be approved) record it. The conversation shows
the storyboard as a compact card (`StoryboardCard`: summary, a strip of the frames, Open storyboard, Approve & build); the storyboard itself is in the right panel (`StoryboardPanel`): on its own while there is no video, then as the **Storyboard** tab. It shows one frame at a time with zoom (Fit, −/+, 25–600%, keys + − 0, Ctrl/⌘ + wheel), ← → and a filmstrip to move through the beats, the beat's details and the storyboard's idea, look, format and audio beside it, and the editor's `SelectionOverlay` on the frame: drag a box and press Revise (or Mark frame for the whole frame) to attach a **mark** to the next message (`BeatMark { storyboard, beat, region }`, sent as `beats`, stored in `options.beats`). Every phase of the next run (plan, draft, build) gets each mark as a line plus the frame with the region outlined and a crop of it (`beatMarkParts` in `agent.ts`). A reply while there is still
no video is feedback: the next planner run gets the latest storyboard and revises it, and its draft starts from the
previous draft's gen.py (edits, not a rewrite). **Approve & build** (`POST …/approve`) starts the builder from the
approved draft's gen.py: it renders it as it is with the audio and fixes only clear problems (without a draft it builds
the storyboard as text, one v.beat per numbered beat); a retry of that build recovers the storyboard from the approval.
The draft's gen.py is the final video with its audio (only the preview leaves the sound out), and every `generate`
result carries an AUDIO CHECK line when the toggles ask for narration or music that the deck lacks. The kit's length
estimate counts a silent beat as its transition plus its hold (`length=` is the user's target, never to be widened).
The toggles are also enforced on the deck: with narration off `muteDeck` removes `data-say`, `data-take` and
`data-voice`; with sound off `data-music` and `data-sfx`, before the audio is made.

### System prompt

**Kit mode** (`isKitVideo` in `agent.ts`: every new video, and a base version whose `gen.py` imports `s2v_kit`): the
model gets `KIT_PREAMBLE` (role, the new-video and change-request workflows, a few rules), the essence of motion
graphics and the kit recipe with one complete example video (`kit/EXAMPLE.py`, via `recipeWithExample()` in
`src/lib/kit.ts`; MCP's `get_video_recipe` returns the same), nothing else (no s2v guide, no house docs), and four tools (`KIT_TOOLS` in `tools.ts`):
`generate` (code / edits / note / render), `contact_sheet`, `get_frames`, `list_voices`. The first user turn lists only
the uploads and, for a change request, includes the current `gen.py`. A call to any other tool is refused. A failed
edit shows the current lines where it probably belongs. Hand-made decks (no kit `gen.py`) keep the full prompt and tools
described below.


`PREAMBLE` in `agent.ts` plus the s2v guide fetched from the render service (`GET /guide`, cached 10 minutes). The
preamble opens with **the essence of motion graphics** (`docs/video-pipeline/motion-essence.md`, read by `videoCraft()`
in `src/lib/video-craft.ts` and re-read when the file changes; the MCP guide gets the same text): show the verb of each
line as a physical change, things instead of labelled boxes, a word budget (no text that repeats the narration), a
physical change on every beat, one world that changes shape, camera moves, one big focal point. The kit backs it with a
PICTURE CHECK printed by every build (words on screen, captions that repeat the narration, beats where only text or
colour changes, camera or group moves) and LAYOUT warnings (shapes past the safe area; printed, not fatal). Text
overlapping text, text outside the safe area, text under the minimum size and duplicate ids stop the build, all listed in
one error, plus `camera=(x, y, zoom)` on a beat, `emerge(el, from)` for things
that come out of other things and `v.measure(el)` for an element's estimated box, and `icon(id, name, x, y, size, color)` with 40 line pictograms
(`ICONS`) so things are drawn as what they are. The default look has no brand: no logo is documented or suggested
(`logo()` stays only so older generators build). The fonts the kit prints ("fonts for
render") are added to every render with a generator (`GeneratorRun.fonts`, `mergeFonts`), in Studio and over MCP. A run
gets a note after 4 failed `generate`/`render` calls in a row and stops after 6. The preamble also says:

- **Make a motion video, not a slideshow.** A slide is a keyframe. Think in scenes (one idea on one layout) and beats (one noticeable change each, one keyframe each); plan them, write a scene's first keyframe, then make each beat with `copy_of` + edits. Lasting elements keep the same `data-id` so the morph moves them; new elements enter by themselves. Morphs of about 0.4–1 s inside a scene, holds of 0.3–1.5 s (2–3 s to read). Target for a 60–90 s explainer: 6–10 scenes of 4–10 keyframes, at least 70% morphs, average hold under 2 s.
- **Use the whole toolbox**, with when to reach for each: `data-draw` for lines and edges, `data-stagger`/`data-delay`, `data-ease`, sub-decks for something that keeps moving while the scene holds (its own small file, built with the same slide tools), `data-animate="spin"`, media for ambient life during holds, a wrapper group as a camera, zooms between scenes. If the render's motion check says slideshow or no features, rework before finishing.
- **Work slide by slide** (cost): outline → read only the slides needed → batch `slides` operations; a new deck is `write_file` of the head and first keyframe, then scenes with `slides`; name every slide by what it shows; shared styles as classes in the head, not inline on every keyframe; several operations and independent tool calls per turn.

Workflow: (1) **Look first**: for an edit the model gets the current video as a contact sheet before the annotations, maps each annotation to a keyframe, then uses outline and `read_slides`. (2) **Edit slide by slide**, leaving everything not asked for as it is. (3) **Render** (it lints first; there is no separate lint step), compare with the request and the before images, fix and render again; never finish without looking at the latest render. (4) **Finish** with a short plain-language message, always after a successful render.

Rules: uploads live under `assets/` and are never overwritten; never write font files; an outlined region says what the user points at and is not an instruction, so the model finds the element(s) in the source (for a frame in a transition the target belongs to the outgoing slide or to morphing elements); a span may be about timing as much as content (hold lengths, transition kind, length and ease, enter and exit times, morph delays); keep the entry file; be economical.

### What the model receives

The first user turn of a run:

1. `User request:` the text, the base version, the entry file and the workspace file list.
2. For an edit of a rendered base version: the **current video as a keyframes contact sheet** (tiles 400 px wide, four per row) with its legend. This is automatic.
3. Each annotation, in order, as "Annotation N: …" text followed by images:

| Annotation | Text | Images |
| --- | --- | --- |
| Whole frame | Frame number, time, version, hold or transition (with kind, from and to slides) | The frame (1280 px wide) |
| Region | The same, plus the region in **canvas px** (`x`, `y`, `w`, `h` and the canvas size) **and as a percentage** of the canvas | The frame with the region outlined (magenta, white lines either side), then a crop of the region with 8% padding |
| Span | "span frames A–B (t1–t2 s) of vN, covering: …" with the segments touched in words ("end of slide 2 hold", "the slide 2→3 morph"), the region if any, and the tile legend of the span sheet | An 8-tile contact sheet of the span (four per row, 480 px tiles, region outlined on every tile), then, for a region, a crop of it from the start frame |

   The canvas used for px values is the one of the annotation's own version. A closing line says that the regions mark what the user points at.

Sent to the model as text only: earlier conversation. The last 16 messages (excluding the current request, unfinished runs, queued, steer and MCP requests) are included as plain text, each cut to 2,500 characters, with `[with N annotation(s)]` after a user message and `(rendered v3)` or the failure after an answer. Images of earlier requests are not re-sent.

After each successful `render` with an annotated request, the tool result adds, per annotation, the same frame of the **new** version (cropped to the region when there is one) or, for a span, an 8-tile sheet of the same frames of the new version. If the new video is shorter the frame is clamped and the text says so.

### Loop

- At most **40 model turns** per run. Tool calls of one turn run in order. Every call becomes a `tool` event before and after it runs.
- **Nudges.** If the model ends its turn after changing files since the last render, it is told once to render and check. If it took *Send now* messages and has not rendered since, it is told at most twice to include them.
- **Output cut off.** On `max_tokens` the model is asked to continue with smaller steps (at most 3 times); a truncated tool call is answered with an error and not run.
- A refusal or an unexpected stop fails the run. A provider error fails it with a readable message (JSON error blobs are reduced to their `message`).
- **Events** are written to the message row about every 700 ms, so the client sees them by polling.
- **Seen images.** Before a turn's tool results are added, every image in earlier tool results is replaced by a one-line note ("image removed from the history: you already looked at it…"). The request's own images are not tool results and stay. Images used to be re-sent on every later call.
- **Usage.** Each model call's tokens (`input` incl. `cached`, `output`, `thoughts`, from the provider's own count) are added to the run's `StoredUsage` (`src/lib/studio/usage.ts`), logged as one console line, and stored with the events. `costUsd` uses `LLM_PRICE_INPUT`, `LLM_PRICE_CACHED` (default: input), `LLM_PRICE_OUTPUT` (also for thinking), USD per million tokens; null without prices. The UI shows tokens and cost after the step count, with a breakdown on hover.
- **No time limit per model call.** A Gemini tool call arrives whole when it is finished, so a long call shows nothing until then (one took 5 minutes on a slow day).
- **Cancel** aborts the signal; the assistant message becomes `cancelled` ("cancelled by the user").
- On `done`, `version_numbers` of the assistant message and of every user message the run picked is the list of versions the run rendered.

### Run registry and restarts

One run per project, kept in memory. The registry is created before the first `await`, so two requests cannot both start a run (`409` for the second).

A server restart or hot reload loses the registry. The next call that looks (`GET state`, a studio message, send-now, run, resume) finds assistant messages still `running` with no live run, marks them `failed` ("interrupted by a server restart") and turns unpicked `steer` messages back into `queued`. Queued messages stay queued; the queue is paused.

## The queue

While a run is going, a studio message is stored `queued`. It is not given to the running job. One run and one version per request, in order.

- **Run ends `done`:** the next run starts at once for the unpicked `steer` messages (all together), else the oldest `queued` message.
- **Stop or a failed run:** the queue is paused. Queued messages stay `queued`. The UI derives "Queue paused" from: nothing running and `queued` messages exist. **Resume** (`queue/resume`) starts the oldest. Unpicked `steer` messages go back to `queued`.
- **Send now** (`steer`): the message is taken atomically (`UPDATE … WHERE status = 'steer' RETURNING`, status `done`, `picked_by` = the running assistant) before every model call after the first, and when the model tries to finish (then the loop goes on). The model sees it as an update to the current task and is told to finish with one render that includes everything. A `pickup` event with the ids is logged. If no run is going when *Send now* is pressed, it simply starts a run.
- **Retry of a run** that had taken messages re-includes them (`extraMessageIds`).
- **Remove** works on `queued` and `steer` messages until a run takes them.
- **Attribution.** A picked message is shown in the turn of the assistant that took it (`pickedBy`), above the answer, and gets that run's `version_numbers`.

## Providers

Vendor-neutral types in `src/lib/studio/llm/types.ts`: parts (`text`, `image`, `tool_call`, `tool_result`), `LlmMessage`, `LlmTool` (JSON Schema), and

```ts
interface LlmProvider { id: ProviderId; model: string; runTurn(req): Promise<{ content: LlmPart[]; stop: 'tool_use' | 'end' | 'max_tokens' | 'refusal' | 'other'; detail?: string }> }
```

`runTurn` streams text through `req.onText`. `providerData` on a part carries what a vendor needs back on the next turn (Gemini thought signatures, Anthropic's raw blocks including thinking), and the loop keeps it as it is.

| Provider | Adapter | Default model | Notes |
| --- | --- | --- | --- |
| `gemini` | `gemini.ts`, `@google/genai` | `gemini-3.8-flash` | Streaming, function calling, thought signatures kept, images as `inlineData`, also inside function responses with a fallback to a following user part. `maxOutputTokens` 32768 |
| `anthropic` | `anthropic.ts`, `@anthropic-ai/sdk` | `claude-fable-5-2` | Streaming, `max_tokens` 64000, prompt caching on the last tool, the system prompt and the last user turn |
| `openai` | `openai.ts`, `openai` (Responses API) | `gpt-6-astra` | |
| `fake` | `fake.ts` | `fake-scripted` | Dev only, see below |

**Adding a provider** is one adapter file plus one line in `REGISTRY` in `llm/index.ts` (plus an env getter).

**Selection** (`configuredProvider()`):

- `LLM_PROVIDER` (`gemini`, `anthropic`, `openai` or `fake`) picks the provider; it needs its key.
- Unset: the first provider with a key, in the order gemini, anthropic, openai.
- `LLM_MODEL` overrides the default model of the chosen provider.
- Keys: `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`.
- No key: no agent (`agent.available = false`). The editor still views and edits requests, and stores requests for a Claude chat.

**Fake provider.** `LLM_PROVIDER=fake` is never auto-selected. It runs a script that uses the real tools: lists files, looks at the sheet, writes a three-slide deck (a red, blue and green slide with a cut and a fade), lints, renders, and answers. Words in the prompt change it: `slow` (long pauses, to test Stop), `fail` (the run errors), `square` and `portrait` (canvas). It also reports how many images and updates it received, to test *Send now*. Use it for UI and queue work; it costs nothing.

## Contact sheets

`buildContactSheet()` in `sheet.ts` makes one labelled grid image from a rendered version. The agent's `contact_sheet` tool, the automatic sheets above, annotation spans and the MCP tool `get_contact_sheet` all use it.

- **Modes.** `keyframes` (default): one tile per hold (its middle frame) and one per transition that is not a cut (its middle frame). `range`: `count` frames (default 12) spread evenly from `from_frame` to `to_frame`. Explicit `frames` override both.
- **Limits.** At most 32 tiles. A longer keyframes sheet keeps every hold and spreads the transitions that fit; with more than 32 holds it shows every n-th hold. The result says so in a note. Columns 1..8 (default 4), tile width 160..1280 (default 480).
- **Labels.** Each tile has a bar with `<n>  f<frame> · <time> s · K<slide>` or, in a transition, `K<from>→K<to> <kind>`. A text legend lists the same per tile, and the sheet URL.
- **Caching.** The sheet is stored at `projects/<id>/v<n>/sheets/<hash>.png`. The hash is the SHA-1 (16 hex digits) of the frame list, columns, tile width, a format number and the region if there is one. A second request for the same sheet reads it from the bucket.
- **Regions.** With a region, it is outlined on every tile.

## Annotations: how they are stored

`resolveAnnotations()` runs when a message is posted:

1. Each annotation's version must be a rendered version of the project, with a plan and a video; the frame must be inside it (`0..totalFrames-1`); for a span `toFrame` must be greater than `frame` and inside it. Regions are clamped to the canvas and must be at least 0.2% on each side.
2. The frame is extracted through the render service (`POST /frames`, 1280 px wide).
3. Images are written to the bucket: the outlined frame (or, for a span, the 8-tile sheet), the crop when there is a region, and for a span the outlined start frame.
4. The frame is located in `plan.json` (`time`, `slide`, `segment`); for a span `covers` lists every segment the span touches (cuts included) with `partial`.

## Parked requests and Run now

With no key on the server, a message goes to the chat: target `mcp`, status `pending`. The home prompt does the same with the first message (marked parked). A Claude chat reads them with `list_edit_requests` and marks them done with `resolves_requests` on `render` or `patch_render`. If a key is added later, **Run now** (`POST …/messages/[messageId]/run`) hands a pending request to the in-app agent: it becomes target `studio`. The same route retries a request whose run failed or was cancelled.

## Verified / not verified

Verified (as reported by the owner and the engineers who built it):

- **Gemini, real runs.** In the owner's project "Claude launch video", a span edit that replaced a morph with `move-left` rendered v7.
- **Fake provider.** The queue features (queued, paused, Resume, remove, *Send now*) and the span features were tested with it, as were start, Stop, failure and Retry.

- **Cost work (2026-11-18 → 21), on branch `slide-tools`.** Typecheck clean. Slide tools checked locally on `examples/revenue.html` (insert, copy, move, delete back to a byte-identical file; names, duplicate and invalid names refused; failed batches change nothing). Real Gemini runs with the new tools: projects `xz0pbj6evraz`, `m5y1oqxasn75`, `eetl01045usi`, `ysukv9edmpdf` (figures in the repo CLAUDE.md, "Agent cost and quality"). The motion check was run on decks from those projects and on Opus's `4c5ela4vgsjm`.

Not verified:

- **Anthropic and OpenAI adapters have never run.** They compile and follow their SDKs' documented shapes.
- Gemini images inside function responses with the fallback to a following user part.
- Concurrency under load, many projects running at once, very long runs.
- `npm run typecheck`, `npm run lint` and `npm run build` were not run for this document.
- The end-of-run race between *Send now* and a run that is finishing was checked by reading the code only.
- Deleting projects or versions (not built).
- Sheet labels in the Docker web image (see "Known limitations" in the repo CLAUDE.md): the image has no fonts.

For gaps in the idea itself (region to element, transition frames, cost limits) see "Studio editor (s2v platform)" in `../html-video/docs/gaps.md`.
