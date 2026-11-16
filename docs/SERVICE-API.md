# s2v service API (v1)

`s2v serve [--port 8080] [--host 0.0.0.0]` runs s2v as an HTTP service, so other programs (the s2v platform's MCP
server) can lint and render decks without a shell. It is stateless: every request carries the whole deck, and every
response carries the results. Storage, versioning and links belong to the caller.

All bodies are JSON (`Content-Type: application/json`), UTF-8. Binary data travels as base64. Errors use HTTP status
codes plus a JSON body `{ "ok": false, "error": { "code": string, "message": string } }`. Requests are handled one at a
time (a simple in-process queue); later requests wait.

## Shared types

```ts
interface DeckFile {
  path: string;                  // relative, forward slashes, no "..", e.g. "deck.html", "subdecks/pulse.html", "fonts/Montserrat-800.ttf"
  content: string;
  encoding?: 'utf8' | 'base64';  // default 'utf8'; binary assets use 'base64'
}
interface DeckInput {
  entry: string;                 // path of the main deck among files, e.g. "deck.html"
  files: DeckFile[];             // the deck, its sub-decks, stylesheets, fonts, images
  options?: { fps?: number; size?: string; hold?: number; transition?: string };   // the CLI flags --fps, --size, --hold, --transition
}
interface Diagnostic { level: 'error' | 'warning'; code: string; message: string; slide?: number }   // slide is 1-based here, as printed
interface Artifact { name: string; contentType: string; size: number; data: string }                 // data = base64
```

## Endpoints

### `GET /health`
`200 { "ok": true, "s2v": string, "hyperframes": string, "chrome": string | null, "ffmpeg": string }`

### `GET /guide`
`200 text/markdown`: the current `docs/GUIDE.md` (what the tool does and offers). The platform hands this to the model.

### `POST /lint`
Body `DeckInput`. Runs `lint()` (parse, measure when there is a morph, Hyperframes lint on a temp build).
`200 { "ok": true, "errors": number, "warnings": number, "diagnostics": Diagnostic[], "report": string }`
(`ok` is true even when the deck has errors; `errors > 0` says the deck would not build.)

### `POST /render`
Body `DeckInput & { sheet?: { count?: number; columns?: number; width?: number } }`.
Parses, measures, plans and renders exactly like `s2v render`, then makes a contact sheet.

- Deck has errors → `422 { "ok": false, "stage": "lint", "errors", "warnings", "diagnostics", "report" }`.
- Render or verify fails → `500 { "ok": false, "stage": "render" | "verify", "message", "diagnostics" }`.
- Success → `200`:

```json
{
  "ok": true,
  "frames": 210, "width": 1920, "height": 1080, "fps": 30, "seconds": 7,
  "renderSeconds": 16.7,
  "versions": "hyperframes 0.8.169 · Chrome HeadlessChrome/… · FFmpeg …",
  "verified": "verified: 210 frames, 1920×1080, 30 fps, 7 s",
  "diagnostics": [ … warnings … ],
  "artifacts": [
    { "name": "video.mp4",         "contentType": "video/mp4",        "size": …, "data": "<base64>" },
    { "name": "sheet.png",         "contentType": "image/png",        "size": …, "data": "<base64>" },
    { "name": "plan.json",         "contentType": "application/json", "size": …, "data": "<base64>" },
    { "name": "measurements.json", "contentType": "application/json", "size": …, "data": "<base64>" }   // only when measured
  ]
}
```

Contact sheet: `count` frames (default 16) spread evenly from the first to the last frame, `columns` per row
(default 4), each tile `width` px wide (default 480), labelled with its frame number and time; PNG.

### `POST /frames`
Body `{ "video": string /* base64 MP4 */ | undefined, "videoUrl": string | undefined, "frames"?: number[], "times"?: number[], "width"?: number }`
(exactly one of `video`/`videoUrl`; frames are 0-based; times in seconds; at most 32 per request; `width` scales
each frame, default full size).
`200 { "ok": true, "frames": [ { "frame": number, "time": number, "png": "<base64>" } ] }`

## Limits

Request bodies up to 200 MB. No isolation, timeouts or authentication yet (local use only).
