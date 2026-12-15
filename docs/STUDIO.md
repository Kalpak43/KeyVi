# Studio

Studio is the web editor of KeyVi. A user describes a video in a prompt box, an agent on the server writes the deck and renders it, and the user then edits the result by prompting: they pick a frame, a region of a frame or a stretch of time in the video, attach it to a message and say what to change. Every render is a new immutable version.

This file is the spec of what is built. The code is the final truth. The other docs:

- [README.md](../README.md): what the platform is, how to run it, the MCP surface.
- [SERVICE-API.md](SERVICE-API.md): the contract of the s2v render service the platform calls.
- [CLAUDE.md](../CLAUDE.md): working rules for an agent in this repo.

Naming: the UI says **keyframe**. The API, `plan.json` and the model's prompts say **slide**. Types such as `TimelineSlide` and fields such as `slide` are 1-based slide numbers; the UI shows them as `K1`, `K2`, and so on.

## Product flow

1. **Home (`/`).** A prompt box with an asset upload and a **Video settings** popover (`VideoSettings` in `RequestToggles.tsx`): the format (16:9 1920×1080, 9:16 1080×1920, 1:1 1080×1080, as three cells), switches for narration, music and sound effects and plan first, and the model tier slider. Its trigger sums them up (`16:9 · Steer` and an icon per switch). Cmd/Ctrl+Enter submits. Submitting calls `POST /api/projects` and moves to the workspace.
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
| `POST /api/projects` | multipart: `prompt` (required), `files` (0..n), optional `size` (`1920x1080`), `fps` (24, 25, 30, 60) the toggles `narration`, `sound`, `plan` (`"0"` = off, missing = on) and `tier` (`steer` \| `cruise` \| `autopilot`, missing = `steer`; anything else `400`) | `201 { id }`. Creates the project (origin `studio`, title = the first ~60 chars of the prompt cut at a word), stores the uploads and the first message, and starts the run when an agent is available. Without one the message is stored parked (target `mcp`). `400`: no prompt, bad `size` or `fps`, a file over 25 MB, not multipart. `500`: uploads could not be stored. A run that fails to start is logged and the response is still `201` |
| `GET /api/projects/[id]/state` | | `200 ProjectState`. `404` unknown project. Also marks runs left over from a restart as failed (see "Run registry") |
| `PATCH /api/projects/[id]` | `{ title?, chatUrl? }` (`chatUrl`: an http(s) URL, `""` or `null` clears it) | `200 { ok: true }`. `400` invalid, `404` |
| `POST /api/projects/[id]/messages` | `{ text, annotations?, baseVersion?, target?, mode?, options? }`: `text` 1..20000 chars, up to 12 annotations, `target` `studio` \| `mcp`, `mode` `queue` \| `now`, `options` `{ narration?, sound?, plan?, tier? }` (booleans, missing = on; `tier` `steer` \| `cruise` \| `autopilot`, missing = `steer`), `beats` (up to 12 `{ storyboard, beat, region }` marks on storyboard frames; `400` when the storyboard or the beat's frame does not exist) | `202 { message }`. See below. `400` invalid body, bad annotation (version not rendered, frame out of range, region under 0.2% of the canvas, `toFrame` not greater than `frame`), or target `studio` without an agent. `404` unknown project. `409` a run could not be started because one is going. `500` the annotation images could not be made |
| `POST /api/projects/[id]/messages/[messageId]/send-now` | | `202 { message }`: a `queued` request becomes `steer`, or, with no run going, starts its own run (the assistant message is returned). A request already `steer` returns `202` unchanged. `409` no longer waiting. `404`, `400` bad id |
| `POST /api/projects/[id]/messages/[messageId]/approve` | optional JSON `{ tier }` | Approves a storyboard (`messageId` = its assistant message): stores a user message `kind: 'approve'` (`options.approves` = the storyboard id) and starts the builder with the storyboard and the request's toggles; a `tier` in the body replaces the request's (the composer sends the slider's tier; `400` for an unknown tier). `202 { message }`. `404` no storyboard with that id; `409` already approved, a newer storyboard exists, or a run is going; `400` no agent |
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

Code: `src/lib/studio/agent.ts` (registry, queue, routing, the old loop), `harness/` (the harness, below), `run-shared.ts`
(events, history, annotations, steer pickup, marks, seen images: shared by both loops), `tools.ts` (tools), `workspace.ts`,
`annotations.ts`, `sheet.ts`, `timeline.ts`, `llm/` (providers).

### Two loops

`runAgent` creates the workspace and routes the run (`usesHarness` in `harness/index.ts`):

- **Harness** (`runHarness`, code in `src/lib/studio/harness/`): every new video (no base version), every storyboard run
  (`mode: 'plan'`), every approval, and change requests whose base version's `gen.py` imports the kv runtime
  (`from kv import …` / `import kv`).
- **Old loop** (`runLegacy` in `agent.ts`, unchanged): change requests to hand-made decks and to free generators
  (a `gen.py` that does not import kv). Everything from "Workspace" to "Output review" below describes it, except where
  the harness section says otherwise.

### Harness

Phases: **direct** (new videos) → **build** ⇄ **critic**. Same registry, `EventLog`, queue, cancel, steer pickup (build
phase), usage, cutoffs, failed-build note and stop (4 / 6 failed `build` calls in a row), 40-turn limit and seen-image
dropping as the old loop.

- **Direct** (`harness/director.ts`): one conversation (history plus the request, the toggles, the uploads, the latest
  storyboard to revise, storyboard marks), system prompt `director.md` + `craft.md`, one tool `submit_treatment`
  (the `Storyboard` schema with the field descriptions in the runtime's terms; validated by `parseStoryboard`, toggles
  applied by `applyOptions`; at most 4 calls, one reminder). With `plan` on, the treatment is stored as a storyboard
  (`kind: 'storyboard'`) and the run ends: the user approves it as before, but there is no silent draft and no frames
  any more (`frames`, `draftKey`, `draftNote` stay for old storyboards). With `plan` off the treatment is kept on the
  assistant message (`storyboard`, no `kind`, so no card) and the same run goes on to build.
- **Build** (`harness/builder.ts`): a fresh conversation for a new video (the request, "beat n = the n-th `v.beat`",
  the canvas, the toggles in runtime terms, the uploads, the treatment), or history plus a change turn (the request,
  the current `gen.py`, the current video as one tile per beat, annotations with "a frame's slide number is its beat
  number", storyboard marks). An approval (`kind === 'approve'`) builds from the approved storyboard. System prompt:
  `builder.md` + `craft.md` + `runtime/REFERENCE.md` + ONE example program from `runtime/examples/`, chosen by the kind
  of video and the canvas (`kindOf`, `builderSystem` in `harness/prompts.ts`): the director writes the kind at the start
  of the treatment's `format` ("Promo · Short 1080x1920"; kinds explainer, promo, announcement, data story, tutorial,
  other; the Storyboard type is unchanged). A promo, ad, launch, announcement or kinetic-type video gets a `promo_*`
  example; otherwise, or when there is none, `short_*` for a vertical canvas and `long_*` for the others, then any
  example that is not a promo, then any. A format without a kind falls back to keywords in the idea and the request.
  The prompts frame the craft as general (explainers, promos, data stories, announcements, tutorials on the user's
  images); the runtime's layouts are helpers, and Image, Html, Svg and free CSS timelines are first-class. The s2v guide and the effects catalogue are not in it.
  Tools:

| Tool | Does |
| --- | --- |
| `build` | `{code?, edits?: [{old_string, new_string}], note, render?}`. Writes or edits `gen.py` (all edits or none; code and edits are kept when the run fails), runs it (`runGenerator`, which adds `runtime/kv.py` as `kv.py`), checks the deck, adds the fonts from the runtime's `fonts for render:` line and the sound, renders a new version (`renderAndStore`) and returns what the program printed (the runtime's CHECK, up to 12,000 characters, without the fonts line), the render line, deck warnings grouped by code, and contact sheets with ONE tile per beat labelled `beat n` (middle of the beat's hold; 360 px tiles 6 per row on a vertical canvas, 480 px 4 per row landscape, 400 px 5 per row square; 32 beats per sheet), plus the annotated frames again for annotated requests. A traceback, deck errors or a failed render come back as an error. `render: false` runs and checks only |
| `frames` | `{beats: number[], at?: 'hold' \| 'transition' \| 'both'}`: frames of the latest rendered version, long side 960 px, at the middle of each beat's hold and/or of the transition into it; at most 8 images |
| `list_voices` | As in the old loop |

  Beats come from the version's stored `beats.json` (`beats[].slide`, 1-based; written by the runtime), else one per
  slide of `plan.json` (`harness/beats.ts`).
- **Critic** (`harness/critic.ts`): when the builder ends its turn after a new rendered version, a separate call with
  `critic.md` + `craft.md` and one tool `submit_review {verdict: 'pass' | 'fix', fixes: [{beat, problem, fix}]}` (at
  most 8 fixes; `fix` without fixes counts as `pass`). It sees the request, the treatment (this run's, else the
  project's latest), the version's CHECK, one frame per beat (middle of the hold, long side 640 px, up to 40) and the
  version's motion scan (below) with its strips, never the builder's conversation. Fixes go to the builder as one `CRITIC REVIEW` turn ("one build with edits"); the next
  rendered version is reviewed again while rounds remain: at most **2** critic calls for a new video, **1** for a change
  request. Fixes that never landed in a new version (the builder stopped, or builds kept failing) are listed in the
  final message under "Still open after the critic's review". Each critic call is a `critic` event (`critic v3 (round 1
  of 2)`, detail `pass` or `2 fixes`) and its tokens count in the run's usage.
- **Nudges**: no video yet (new video: once), `gen.py` changed after the last render (once), steer messages not yet
  rendered (twice), critic fixes not built (once). A new video that ends without a rendered version fails the run.
- **Prompts** (`harness/prompts/*.md`: `craft.md` the shared craft card, `director.md`, `builder.md`, `critic.md`) and
  the runtime files are read from disk and re-read when they change (`harness/prompts.ts`); a missing file only drops
  its section. The Docker image copies `src/lib/studio/harness/prompts` and `runtime/`.
- The old loop's output review and layout check, the planner prompt, drafts, `PREAMBLE`, `GEN_PREAMBLE` and the house
  docs are not used by the harness.

### Motion scan

Code: `harness/motion-scan.ts`, called by `build` after every successful render. The critic sees hold frames only, so a
glitch inside a transition (a label that leaves its circle, jumps back to an earlier place and rejoins it during a
morph) would ship; the scan looks at the transitions themselves.

- **Input.** The version's `video.mp4` and `plan.json` from the bucket. Only transition segments are decoded (plus 2
  frames either side and 2 for context), once, by one ffmpeg call: grayscale, 320 px on the long side. `cut` transitions
  are skipped; in a `… cut` transition (`zoom-in cut`) the cut frame (the largest change) and its neighbours are skipped.
- **JUMP** (split or teleport). A pair (n−1, n) whose changed pixels (|Δ| > 16 gray levels, at least 40) are more than
  2× the average of its four neighbouring pairs. Then edge maps: regions whose edges vanished (P) and regions whose
  edges appeared (Q, strength change > 60), at least 12 px, centres at least 30 px apart (≈ 180 canvas px on 1920).
  Q's new pattern is looked for in frame n−1 around P, and P's old pattern in frame n around Q (±6 px). The far match
  must be under 0.63 × the better of two other explanations: the pattern at its own place (it stayed and changed style)
  and the pattern already at the far place in the same frame (a look-alike, such as two circles whose strokes thicken
  at once). It must land: Q's pattern is still near Q in frame n+1 (a fast move or a camera whip keeps going). In-place
  instant swaps (a recolour, a shape or a number changing at once) spike too but displace nothing, so they are not
  reported.
- **BLINK.** A patch of at least 40 px whose pixels in frame n differ from n−1 and n+1 while n−1 and n+1 agree; the
  area around it (12 px) must be still in n−2, n−1, n+1, n+2 (at most 0.2 changed pixels per patch pixel), and the
  patch's detail must not be found within 40 px in n−1 or n+1 (something flying through fast, or entering from off
  screen, also covers a spot for one frame), with the same look-alike rule as a jump.
- **Events** carry frame, time, transition (from beat → to beat, beat n = slide n, 1-based), kind and the changed
  region in canvas px (for a jump, where the content left and where it landed). Events closer than 3 frames are one.
- **Where it shows up.** The `build` result gets a `MOTION SCAN` section (one line per event, at most 6, or "no
  glitches found") and, for the 3 largest events, one image each: frames n−2, n−1, n, n+1 side by side, cropped around
  the region with a margin (at least 40% of the canvas each way), the region outlined in magenta, 420 px tiles (300 px
  on a vertical canvas). The build event's detail adds "N motion glitches". The critic gets the same section and
  strips; `critic.md` makes each event a hard problem unless the strip shows it is intended; `builder.md` names the
  usual causes (parts of one thing made as separate objects: group them; a text change overlapping a move) and says to
  fix them in `gen.py` and build again. When the last version still has events and no critic passed it (rounds used
  up, or the review was skipped), they are listed in the final message under "Motion glitches still in vN".
- **Calibration** (2026-12-15). `2r7aca6wn3hs` v1–v4 (1920×1080, 57 s, 20 transitions): the label jump in both morphs
  where it happens, 8 of 8, and nothing else; `l7c7wqf4ib0b` v1–v2 and `oflq7m7d5pi2` v8–v9 (1080×1920, 18–24
  transitions, a highlight box sliding over cells, camera pans, moving captions with text changes): no events. Real
  jumps score 0.37–0.59, the closest look-alikes 0.68. A synthetic one-frame vanish of a still object is found. No
  real blink was available to test.
- **Cost.** No model call. About 1.1–1.9 s for a 50–65 s video at 30 fps (decode ≈ 1 s, strips ≈ 0.1 s each), logged
  as `[studio] motion scan of vN: … ms`. The strips are up to 3 extra images in the build result and in the critic
  call. Without ffmpeg (`FFMPEG` overrides the binary) the section says "MOTION SCAN skipped: ffmpeg is not
  installed." and the build goes on; any other failure is skipped the same way. The web image installs ffmpeg.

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

Since harness v2 every storyboard run goes to the harness's **direct** phase (above): no planner prompt, no draft, no
frames. The toggles, the storyboard card and panel, marks and approval below still apply; what follows about the planner
prompt and the draft describes the old code, which no route reaches any more.

A request carries three toggles (`RequestOptions`: `narration`, `sound` = music and sound effects, `plan`), set as
switches in the Video settings popover (home and workspace composer, remembered in the browser; the workspace shows plan
first only before the first video) and stored in `messages.options`. It also carries a **tier** (`RequestOptions.tier`,
see "Tiers" under Providers), set with the slider in the same popover.
With `plan` on and no rendered version yet (`runMode` in `agent.ts`), the run is a **planner** run: `plannerPrompt()`
(how to interpret the request and plan scenes and beats, what the builder can draw, the essence of motion graphics),
one tool `submit_storyboard` (`src/lib/studio/storyboard.ts`), no workspace tools. The storyboard (title, idea, look,
format, seconds, audio, scenes of beats with picture, motion, say, words, sfx) is validated, the toggles are applied to
it (narration off drops the lines, sound off the music and effects), and it is stored on the assistant message
(`kind: 'storyboard'`, `storyboard`). The same run then **draws** it: a draft phase with a fresh conversation, the
generator prompt and only `generate` in draft mode (`ToolContext.draft`, `draftFrames` in `tools.ts`). The draft builds
gen.py (the final program, all numbered beats), renders it silently (no audio is made, slides without a duration hold
0.6 s, no version stored), takes one frame per beat (540 px wide) at the times the program wrote to `beats.json` (silent
decks only), else the middle of each slide's hold when slides and beats match, else evenly spread, and stores frames and gen.py under
`projects/<id>/storyboards/<message id>/`; `storyboard.frames` (one URL per beat), `draftKey` and `draftNote` (beats and
keyframes do not line up, or the draft failed: the storyboard can still be approved) record it. The conversation shows
the storyboard as a compact card (`StoryboardCard`: summary, a strip of the frames, Open storyboard, Approve & build); the storyboard itself is in the right panel (`StoryboardPanel`): on its own while there is no video, then as the **Storyboard** tab. It shows one frame at a time with zoom (Fit, −/+, 25–600%, keys + − 0, Ctrl/⌘ + wheel), ← → and a filmstrip to move through the beats, the beat's details and the storyboard's idea, look, format and audio beside it, and the editor's `SelectionOverlay` on the frame: drag a box and press Revise (or Mark frame for the whole frame) to attach a **mark** to the next message (`BeatMark { storyboard, beat, region }`, sent as `beats`, stored in `options.beats`). Every phase of the next run (plan, draft, build) gets each mark as a line plus the frame with the region outlined and a crop of it (`beatMarkParts` in `agent.ts`). A reply while there is still
no video is feedback: the next planner run gets the latest storyboard and revises it, and its draft starts from the
previous draft's gen.py (edits, not a rewrite). **Approve & build** (`POST …/approve`) starts the builder from the
approved draft's gen.py: it renders it as it is with the audio and fixes only clear problems (without a draft it builds
the storyboard as text, every numbered beat in order); a retry of that build recovers the storyboard from the approval.
The draft's gen.py is the final video with its audio (only the preview leaves the sound out), and every `generate`
result carries an AUDIO CHECK line when the toggles ask for narration or music that the deck lacks.
The toggles are also enforced on the deck: with narration off `muteDeck` removes `data-say`, `data-take` and
`data-voice`; with sound off `data-music` and `data-sfx`, before the audio is made.

### System prompt

**Generator mode** (`isGenVideo` in `agent.ts`; since harness v2 only change requests to a base version whose `gen.py` does not import kv reach it): gen.py is a free
Python program that writes the deck; no building-block library is imposed. The model gets `GEN_PREAMBLE` (role, the
new-video and change-request workflows, a few rules), the essence of motion graphics, **how to write gen.py**
(`docs/video-pipeline/generator-guide.md`, read by `generatorGuide()` in `src/lib/generator-guide.ts`: the deck, which
s2v feature makes which motion (media timelines, morph, draw-on lines, sub-decks, transitions, effects), a
one-timeline-per-element pattern, layout, timing, sound, `beats.json` for drafts), the approved **effects catalogue**
(`effectsCatalogue()`), and the **s2v guide** as the reference of every attribute; MCP's `get_video_recipe` returns the
generator guide and the catalogue. Four tools (`GEN_TOOLS` in `tools.ts`): `generate` (code / edits / note / fonts /
render), `contact_sheet`, `get_frames`, `list_voices`. The first user turn lists only the uploads and, for a change
request, includes the current `gen.py`. A call to any other tool is refused. A failed edit shows the current lines where
it probably belongs. The old kit (`kit/s2v_kit.py`) is legacy: it is added to a generator run only when an older gen.py
imports it, so videos made with it can still be changed. Hand-made decks (no `gen.py`) keep the full prompt and tools
described below.

`PREAMBLE` in `agent.ts` plus the s2v guide fetched from the render service (`GET /guide`, cached 10 minutes). The
preamble opens with **the essence of motion graphics** (`docs/video-pipeline/motion-essence.md`, read by `videoCraft()`
in `src/lib/video-craft.ts` and re-read when the file changes; the MCP guide gets the same text): show the verb of each
line as a physical change, things instead of labelled boxes, a word budget (no text that repeats the narration), a
physical change on every beat, one world that changes shape, camera moves, one big focal point. The default look has no
brand. Fonts named in `generate`'s `fonts` (and, for legacy kit generators, the fonts the kit prints) are added to every
render (`GeneratorRun.fonts`, `mergeFonts`), in Studio and over MCP. A run gets a note after 4 failed `generate`/`render` calls in a row and stops after 6. The preamble also says:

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
- **Nudges.** If the model ends its turn after changing files since the last render, it is told once to render and check. Then the newest version goes through the output review (below) before the run may finish. If it took *Send now* messages and has not rendered since, it is told at most twice to include them.
- **Output cut off.** On `max_tokens` the model is asked to continue with smaller steps (at most 3 times); a truncated tool call is answered with an error and not run.
- A refusal or an unexpected stop fails the run. A provider error fails it with a readable message (JSON error blobs are reduced to their `message`).
- **Events** are written to the message row about every 700 ms, so the client sees them by polling.
- **Seen images.** Before a turn's tool results are added, every image in earlier tool results is replaced by a one-line note ("image removed from the history: you already looked at it…"). The request's own images are not tool results and stay. Images used to be re-sent on every later call.
- **Usage.** Each model call's tokens (`input` incl. `cached`, `output`, `thoughts`, from the provider's own count) are added to the run's `StoredUsage` (`src/lib/studio/usage.ts`), logged as one console line, and stored with the events. `StoredUsage.tier` is the request's tier. `costUsd` uses the run's model's prices, USD per million tokens (output also prices thinking): `LLM_PRICE_<MODEL>` (`"input,cached,output"`, the model id in capitals with `-` and `.` as `_`), else for the Steer model `LLM_PRICE_INPUT`, `LLM_PRICE_CACHED` (default: input), `LLM_PRICE_OUTPUT`, else `PRICE_TABLE` in `usage.ts` (Gemini 3.8 Flash and the Gemini 4 models); null when none applies. The UI shows tokens and cost after the step count, with a breakdown on hover (the tier's name, never the model).
- **No time limit per model call.** A Gemini tool call arrives whole when it is finished, so a long call shows nothing until then (one took 5 minutes on a slow day).
- **Cancel** aborts the signal; the assistant message becomes `cancelled` ("cancelled by the user").
- On `done`, `version_numbers` of the assistant message and of every user message the run picked is the list of versions the run rendered.

### Output review

Old loop only (the harness has its critic). The old loop checks every output before the user sees it, in the draft phase (the storyboard frames) and the build phase
(each new version). Two sensors, after the pattern of generator/evaluator harnesses:

- **Layout check** (`src/lib/studio/layout-check.ts`, deterministic). It reads the `measurements.json` and `plan.json`
  s2v returns with a render (the draft's too) and reports text overlapping text (more than 15% of the smaller box), text
  more than 2 px off the canvas, text drawn under `minTextPx` (2.2% of the canvas's short side, at least 18 px; the font
  size times its own scale and any SVG viewBox scale), and a canvas whose shape does not match the request ("vertical",
  "9:16", "short", "reel"… on a landscape canvas, "square" on a non-square one). s2v measures only keyframes in a morph,
  so the block says how many keyframes it covered. The `LAYOUT CHECK:` block is added to every `generate`/`render` result
  and to the draft's result, so the builder gets it at once.
- **Reviewer** (`src/lib/studio/review.ts`, a model). A separate call with its own prompt (`REVIEW_PROMPT`: hard-fail
  criteria, rules against approving its own doubts, calibration examples from a real video) and one tool,
  `submit_review` (`defects` of `{ where, severity: hard|soft, problem, fix }`, `verdict`). It never sees the builder's
  conversation. It gets the request, the storyboard, the layout check and, labelled, one frame per keyframe hold of the
  version (≤ 16, 768 px on the long side) or the draft's beat frames (≤ 16). Any hard defect makes the verdict `fix`,
  whatever verdict the model gave. If it does not answer after one reminder, the review is skipped.

**The gate** (`reviewGate` in `agent.ts`). A tool result that carries `review` (a rendered version, or a draft with frames)
makes the output pending. The build phase cannot finish while a version is pending; the draft phase reviews right after
the draft. A review with problems (any measured problem, or verdict `fix`) sends the builder one `QA REVIEW` turn: every
problem, measured ones marked `[hard, measured]`, and the instruction to fix them in one `generate` with edits (hand-made
decks: one round of edits, then `render`), changing nothing else. The new output is reviewed again. At most
`REVIEW_ROUNDS` (2) reviews per phase; hard problems the last review found, or a fix that never landed, are listed in the
final message under "Still open after the output review". Each review is a `review` event in the feed (`review v3 (round
1 of 2)`, detail `2 hard, 1 soft, 4 measured` or `pass`), and its tokens count in the run's usage.

Not covered: the reviewer cannot hear the audio, judges only hold frames (not transitions), and is the same model as
the builder (a stricter or different model would be a separate provider call).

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
- `LLM_MODEL` overrides the default model of the chosen provider (the Steer tier).

**Tiers.** A slider in the Video settings popover of both composers (remembered with the toggles) picks how
much model a request gets, named after driving: **Steer** (fast and cheap, you guide it closely), **Cruise** (a stronger
model), **Autopilot** (the strongest). The UI shows only these names; the labels under the slider pick a tier too.
`modelForTier()` in `llm/index.ts` maps a tier to a model: Steer is the configured model; Cruise and Autopilot are
`LLM_MODEL_CRUISE` / `LLM_MODEL_AUTOPILOT`, else `TIER_MODELS` (Gemini: `gemini-4-hydrogen`, `gemini-4-carbon`), else
the Steer model (other providers have no table yet). `startRun` builds the run's provider from the request's tier, and
the output reviewer runs on the same model. Approving a storyboard sends the slider's tier, so a plan made on Steer can
be built on Autopilot. On a run the size of `oflq7m7d5pi2`'s last one (≈600K input, 400K of it cached, 60K output),
the table gives about $0.41 / $0.78 / $2.08. The Gemini 4 models are listed for this key but no run has used them yet.
- Keys: `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`.
- No key: no agent (`agent.available = false`). The editor still views and edits requests, and stores requests for a Claude chat.

**Fake provider.** `LLM_PROVIDER=fake` is never auto-selected. It runs a script that uses the real tools: lists files, looks at the sheet, writes a three-slide deck (a red, blue and green slide with a cut and a fade), lints, renders, and answers. Words in the prompt change it: `slow` (long pauses, to test Stop), `fail` (the run errors), `square` and `portrait` (canvas), `defect` (the first output review finds one hard problem, the fake generator fixes it
with an edit, and the second review passes). It also reports how many images and updates it received, to test *Send now*. Use it for UI and queue work; it costs nothing.

## Contact sheets

`buildContactSheet()` in `sheet.ts` makes one labelled grid image from a rendered version. The agent's `contact_sheet` tool, the automatic sheets above, annotation spans and the MCP tool `get_contact_sheet` all use it.

- **Modes.** `keyframes` (default): one tile per hold (its middle frame) and one per transition that is not a cut (its middle frame). `range`: `count` frames (default 12) spread evenly from `from_frame` to `to_frame`. Explicit `frames` override both.
- **Limits.** At most 32 tiles. A longer keyframes sheet keeps every hold and spreads the transitions that fit; with more than 32 holds it shows every n-th hold. The result says so in a note. Columns 1..8 (default 4), tile width 160..1280 (default 480).
- **Labels.** Each tile has a bar with `<n>  f<frame> · <time> s · K<slide>` or, in a transition, `K<from>→K<to> <kind>`. A text legend lists the same per tile, and the sheet URL. `labels` (one per tile, used by the harness's beat sheets: `beat n`) replace a tile's label in the image.
- **Caching.** The sheet is stored at `projects/<id>/v<n>/sheets/<hash>.png`. The hash is the SHA-1 (16 hex digits) of the frame list, columns, tile width, a format number, the region and the labels if given. A second request for the same sheet reads it from the bucket.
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

- **Harness v2 (2026-12-14, branch `harness-v2`).** Typecheck and lint clean. With `LLM_PROVIDER=fake` on the dev server: plan-first (director only, storyboard card), approve → build → critic, plan off with `defect` (direct → build v1 → critic finds 1 fix → build v2 with edits → critic pass), a change request with a region annotation on a kv video (harness path, current video as one tile per beat, annotation images, build v3, 1 critic round), a build with the runtime missing (the error comes back, the run fails as "finished without rendering"). The example choice by kind and shape was checked by calling `kindOf` / `builderSystem`. Not exercised: the `frames` tool, *Send now* during a harness run, a real model.

Not verified:

- **Anthropic and OpenAI adapters have never run.** They compile and follow their SDKs' documented shapes.
- Gemini images inside function responses with the fallback to a following user part.
- Concurrency under load, many projects running at once, very long runs.
- `npm run typecheck`, `npm run lint` and `npm run build` were not run for this document.
- The end-of-run race between *Send now* and a run that is finishing was checked by reading the code only.
- Deleting projects or versions (not built).
- Sheet labels in the Docker web image (see "Known limitations" in the repo CLAUDE.md): the image has no fonts.

For gaps in the idea itself (region to element, transition frames, cost limits) see "Studio editor (s2v platform)" in `../html-video/docs/gaps.md`.
