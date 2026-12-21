# Hosted architecture: render queue, render gateway, Python runner

Running KeyVi on a laptop, one process does everything and a render is one long HTTP request. Hosted, that breaks:
serverless request limits (minutes, a few MB), big base64 videos through the app's memory, and model-written Python
running inside the app that holds the database and bucket keys. This document is the design and the contracts between
the pieces.

```
 Claude ──MCP──▶ web app (Next.js) ──────────────── Postgres (render_jobs, versions, …)
                   │   │      ▲                      Bucket (R2 / S3 / MinIO)
                   │   │      │ job events                ▲      ▲
                   │   │      │ (callback)                │ PUT  │ GET input
                   │   ▼      │                           │      │ (presigned URLs)
                   │  render gateway ─── localhost ──▶ s2v service (unchanged)
                   │  services/render-gateway
                   ▼
                 Python runner (services/pyrunner): runs generators, holds no secrets
```

## Principles

- **The s2v service is unchanged.** The gateway is a separate process in front of it. Remove the gateway and point
  `S2V_URL` at s2v with `RENDER_MODE=direct`: everything works as before (synchronous renders).
- **Nothing large passes through the web app in queue mode.** The deck input goes to the bucket, the gateway fetches it
  with a presigned GET and uploads the outputs with presigned PUTs. The gateway holds no bucket or database credentials.
- **The queue lives in Postgres** (`render_jobs`). The web app never runs a background loop: work is driven by events
  (enqueue, job callbacks, status polls) plus an optional cron tick, so it fits serverless hosts.
- **Generated Python never runs in the web app.** The runner is its own service with no credentials; the web app sends
  it files and gets files back.

## Web app settings

| Variable | Meaning |
|---|---|
| `RENDER_MODE` | `direct` (default) or `queue`. |
| `S2V_URL`, `S2V_TOKEN` | s2v API for lint, frames, guide (the gateway proxies them). Token sent as `Authorization: Bearer`. |
| `RENDER_GATEWAY_URL`, `RENDER_GATEWAY_TOKEN` | Default to `S2V_URL` / `S2V_TOKEN`. |
| `RENDER_CALLBACK_URL` | Base URL the gateway reaches the app at; default `PUBLIC_APP_URL`. |
| `RENDER_WAIT_SECONDS` | How long MCP render calls wait inline before answering "still rendering" (default 40). |
| `CRON_SECRET` | Bearer token for `/api/render-jobs/tick`. |
| `GENERATOR_URL`, `GENERATOR_TOKEN` | The Python runner (default `http://localhost:8890`). |

## Contract 1: render gateway (`services/render-gateway`)

Gateway settings: `PORT` (default 8080), `S2V_URL` (the s2v service, e.g. `http://localhost:8081`), `GATEWAY_TOKEN`,
`MAX_CONCURRENT` (default 1), `HEARTBEAT_SECONDS` (default 15), `JOB_TTL_SECONDS` (default 3600),
`SHUTDOWN_GRACE_SECONDS` (default 30: on SIGTERM stop accepting and wait this long for a running job), optional
`S2V_TOKEN` (bearer sent to s2v; the caller's gateway token is never forwarded). Without `GATEWAY_TOKEN` the gateway
refuses to start unless `GATEWAY_ALLOW_NO_AUTH=1`.

Auth: every route except `GET /health` needs `Authorization: Bearer <GATEWAY_TOKEN>`; otherwise `401`.

### Proxied s2v API (unchanged bodies, docs/SERVICE-API.md)

`GET /guide`, `POST /lint`, `POST /frames`, `POST /render` (synchronous) are forwarded to s2v as they are, streaming
the request and response bodies, with the same status codes. `GET /health` returns
`{ "ok": true, "gateway": { "running": n, "capacity": n }, "s2v": <s2v /health body or null> }`.

### `POST /jobs`

```json
{
  "id": "j_…",
  "input":   { "url": "<presigned GET of a JSON DeckInput: { entry, files, options?, sheet? }>" },
  "outputs": {
    "video.mp4":         { "url": "<presigned PUT>", "contentType": "video/mp4" },
    "sheet.png":         { "url": "<presigned PUT>", "contentType": "image/png" },
    "plan.json":         { "url": "<presigned PUT>", "contentType": "application/json" },
    "measurements.json": { "url": "<presigned PUT>", "contentType": "application/json" }
  },
  "callback": { "url": "https://app/api/render-jobs/j_…/events", "token": "<per-job secret>" }
}
```

- `202 { "ok": true, "id", "state": "accepted" }`: taken; the gateway works on it in the background.
- `200 { "ok": true, "id", "state", … }`: a job with this id is already known (idempotent re-dispatch); body as `GET /jobs/:id`.
- `429 { "ok": false, "error": { "code": "busy", … } }`: `MAX_CONCURRENT` jobs are running; try later.
- `400` invalid body (`413` over 1 MB). `callback` is optional.
- `503 { "ok": false, "error": { "code": "shutting_down" } }`: the gateway got SIGTERM; treat like `429`.

Work: fetch the input, `POST /render` it to s2v (body = the input JSON as is), then for each returned artifact whose
name is in `outputs`, `PUT` its decoded bytes to that URL with `Content-Type` exactly as given. Artifacts not in
`outputs` are dropped. Upload failures are retried 3 times.

### Job result

Done: the s2v success body with each artifact's `data` removed:
`{ "ok": true, frames, width, height, fps, seconds, renderSeconds, versions, verified, diagnostics, "artifacts": [{ name, contentType, size }] }`
(only the uploaded ones).

Failed: `{ "ok": false, "stage": "lint" | "render" | "verify" | "gateway", "message", "errors"?, "warnings"?, "diagnostics": [], "report"? }`.
s2v's own failure bodies map onto this (`422` lint: `message` = "the deck has errors"; `500`: its `stage` and
`message`). Input fetch, s2v transport and upload failures, and any other s2v status (e.g. `400` bad input:
`message` = "s2v answered 400: …"), are `stage: "gateway"`.

### `GET /jobs/:id`

`200 { "ok": true, "id", "state": "accepted" | "running" | "done" | "failed", "startedAt", "finishedAt"?, "result"? }`
(ISO times; `result` when done or failed). `404` when unknown: never seen, expired after `JOB_TTL_SECONDS`, or lost in a
restart. The web app treats a 404 for a job it dispatched as lost and re-queues it.

### Events (callback)

`POST <callback.url>` with `Authorization: Bearer <callback.token>` and
`{ "id", "state": "running" | "done" | "failed", "at": "<ISO>", "result"? }`.
`running` is sent on start and every `HEARTBEAT_SECONDS`; `done` / `failed` once, retried up to 5 times with backoff.
Callback failures never fail the job (the app also polls `GET /jobs/:id`).

## Contract 2: platform queue (web app)

Table `render_jobs`: `id` (text, `j_` + random), `version_id` (unique, FK versions, cascade), `project_id`, `state`
(`queued` | `dispatched` | `running` | `done` | `failed`), `attempts`, `input_key`, `callback_token_hash`
(sha256 hex), `resolves` (jsonb number[]: edit requests to mark done on success), `report` (text shown before the result,
e.g. the generator and sound reports), `sheet` (jsonb sheet options), `error`, `created_at`, `dispatched_at`,
`heartbeat_at`, `finished_at`. The version row stays `status = 'rendering'` until the job ends, then `rendered` / `failed`
exactly as the direct path writes it (lint, result, artifacts rows, error).

- **Enqueue** (inside render): reserve the version, store sources (as today), upload the DeckInput JSON to
  `jobs/<id>/input.json`, insert the job `queued`, then try to dispatch.
- **Dispatch**: oldest `queued` jobs first (`FOR UPDATE SKIP LOCKED`), presign input GET + output PUTs (2 h), `POST /jobs`.
  `202`/`200` → `dispatched`; `429` → stays `queued`; network error → stays `queued`. After 3 attempts a job is failed.
- **Events** `POST /api/render-jobs/:id/events`: check the bearer against the hash; `running` → `running` +
  `heartbeat_at`; `done` / `failed` → finalize (idempotent), then dispatch the next queued job.
- **Reconcile** (on status polls and the tick): a `dispatched` / `running` job with no event for 90 s is checked with
  `GET /jobs/:id`: done/failed → finalize; 404 → back to `queued` (attempts + 1); else keep waiting.
- **Tick** `GET|POST /api/render-jobs/tick` (bearer `CRON_SECRET`): reconcile + dispatch. Optional; Vercel Cron or
  Cloud Scheduler every minute makes the queue self-healing when nobody is polling.
- **Finalize**: artifacts rows for the uploaded outputs, version `rendered` (lint, result incl. video size) or `failed`,
  resolve the edit requests, delete `jobs/<id>/input.json`.

Details (src/lib/render-queue.ts):

- The callback token is made fresh at each dispatch (only its hash is stored, so a re-dispatch cannot resend the old one);
  events signed with an older token get `401` and the job is picked up by reconcile instead. `callback_token_hash` is null
  until the first dispatch.
- `attempts` counts failed hand-overs (network error or an unexpected status from `POST /jobs`) and lost jobs (`404` on
  reconcile); `429` does not count. A failed hand-over is retried after 15 s. The third attempt fails the job with stage
  `gateway`. A gateway that stays unreachable during reconcile leaves running jobs as they are.
- `project_id` has no foreign key (the version's cascade removes the job).
- While a request waits for a version it polls the row every 1.5 s and runs a tick about every 15 s.

### MCP behaviour in queue mode

`render` and `patch_render` enqueue and wait up to `RENDER_WAIT_SECONDS`. Finished in time → the same answer as today
(links, verify line, contact sheet image). Otherwise: "version N is rendering; call `get_render`". New tool
`get_render { project_id, version }` waits up to `RENDER_WAIT_SECONDS` and answers the same way (works in direct mode
too: it reports the stored version). Studio and effect previews wait for the job to finish (no inline limit).

## Contract 3: Python runner (`services/pyrunner`)

Python 3.11 standard library only. Settings: `PORT` (default 8890), `PYRUNNER_TOKEN`, `MAX_CONCURRENT` (default 4),
`PYTHON` (default `python3`). Without a token it refuses to start unless `PYRUNNER_ALLOW_NO_AUTH=1`.

`GET /health` → `{ "ok": true, "python": "3.11.x" }` (no auth).

`POST /run` (bearer auth):

```json
{ "generator": "gen.py", "files": [{ "path": "gen.py", "content": "…" }], "timeout_ms": 30000, "max_stdout": 40000,
  "max_files": 300, "max_bytes": 40000000 }
```

Files are UTF-8 text, relative paths (no `..`, no absolute paths, no backslashes). The runner writes them to a fresh
temp workspace, runs `python3 -I -B boot.py <generator>` there (boot.py = the audit-hook guard that used to live in
src/lib/generator.ts, moved verbatim) with an empty environment (only a fixed `PATH`, `HOME` = the workspace, `LANG`,
`TZ`; nothing inherited), kills it after `timeout_ms` (max 60000), and answers:

```json
{ "ok": true, "exit_code": 0, "timed_out": false, "seconds": 0.42,
  "stdout": "…", "stderr": "…", "calls": { "beat": 12 },
  "files": [{ "path": "deck.html", "size": 51234, "content": "<base64>" }], "unchanged": 1 }
```

- `files`: every file in the workspace after the run that is new or whose bytes differ from the input, except `*.py`,
  `*.pyc`, `__pycache__/` and symlinks; always base64, with `size` in bytes. `unchanged`: count of input files
  (non-.py) identical after the run (untouched or written back the same). Only collected when the exit code is 0 and
  the run did not time out (else `files: []`, `unchanged: 0`).
- `max_files` / `max_bytes` (optional, default and cap 1000 / 200 MB): when the changed files exceed either, the
  answer has `"omitted": true` and the `files` entries carry `path` and `size` but no `content`.
- `stdout` at most `max_stdout` characters (the head); `stderr` the last 60,000 characters with the `@@S2V-CALLS@@` line
  removed and parsed into `calls`.
- Temp paths are scrubbed from stdout/stderr: `<ws>/` → ``, `<ws>` → `.`, `<tmp>/` → `` (boot.py shows as `boot.py`).
- `400` bad request, `401` auth, `411` no Content-Length, `413` body over 64 MB, `503` when all slots stay busy for
  30 s, `500` the runner's own failure; error bodies are `{ "ok": false, "error": { "code", "message" } }`.

The web app keeps everything else: which files to send (kit, kv runtime), the GENERATOR CHECK, error messages for the
model and the limits on what the generator may write.
