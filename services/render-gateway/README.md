# KeyVi render gateway

A small HTTP service in front of an **unchanged** s2v service. It proxies the s2v API and adds async render jobs: it
fetches the deck from a presigned GET URL, renders it with s2v, and PUTs the outputs to presigned URLs, reporting
progress to a callback. It holds no database or bucket credentials and knows nothing about KeyVi beyond the contract in
[docs/HOSTING.md](../../docs/HOSTING.md) ("Contract 1: render gateway").

It is a detachable layer: remove it, point the web app's `S2V_URL` at s2v and set `RENDER_MODE=direct`, and everything
works as before (synchronous renders).

Node 22, one file (`server.mjs`), no npm dependencies, no build step.

## Run

```sh
S2V_URL=http://localhost:8090 GATEWAY_TOKEN=change-me PORT=8080 node server.mjs
```

| Variable | Default | Meaning |
|---|---|---|
| `PORT`, `HOST` | `8080`, `0.0.0.0` | Where to listen. |
| `S2V_URL` | `http://localhost:8081` | The s2v service. |
| `S2V_TOKEN` | (none) | Optional bearer sent to s2v (s2v itself has no auth today). |
| `GATEWAY_TOKEN` | (required) | Bearer token for every route except `GET /health`. |
| `GATEWAY_ALLOW_NO_AUTH` | | `1` to run without a token (local only). |
| `MAX_CONCURRENT` | `1` | Jobs running at once; more gets `429 busy`. s2v renders one at a time anyway. |
| `HEARTBEAT_SECONDS` | `15` | `running` callback interval. |
| `JOB_TTL_SECONDS` | `3600` | How long finished jobs stay visible on `GET /jobs/:id`. |
| `SHUTDOWN_GRACE_SECONDS` | `30` | On SIGTERM: stop accepting, wait this long for a running job. |

Routes: `GET /health` (open), `GET /guide`, `POST /lint`, `POST /frames`, `POST /render` (proxied to s2v, bodies
streamed, status codes unchanged), `POST /jobs`, `GET /jobs/:id`. Job state is in memory only: a restart loses it, and
`GET /jobs/:id` then answers `404`, which the web app treats as "lost, re-queue".

## Test

```sh
node --test test/*.test.mjs        # or: npm test (from this folder)
```

The tests run against a fake s2v, a fake bucket and a fake callback receiver; nothing external is needed.

## Docker

```sh
docker build -t keyvi-render-gateway .
docker run -p 8080:8080 -e S2V_URL=http://host.docker.internal:8090 -e GATEWAY_TOKEN=change-me keyvi-render-gateway
```

## Cloud Run

`cloudrun.yaml` deploys the gateway (ingress, port 8080) with s2v as a sidecar on `localhost:8081`, CPU always allocated, a 3600 s request timeout and at most 2 instances.

```sh
printf %s "$(openssl rand -hex 32)" | gcloud secrets create keyvi-gateway-token --data-file=-
# edit the two image paths in cloudrun.yaml, then
gcloud run services replace cloudrun.yaml --region <region>
```

Then set in the web app: `RENDER_MODE=queue`, `RENDER_GATEWAY_URL=https://<service url>`,
`RENDER_GATEWAY_TOKEN=<the secret>`. The service account needs `roles/secretmanager.secretAccessor` on the secret.

Resources: s2v gets 4 vCPU / 7 GiB (no `/dev/shm` volume: Chrome runs with `--disable-dev-shm-usage`), the gateway 1 vCPU / 1 GiB (enough to
parse a 100+ MB s2v response once and upload the artifacts one by one). Adjust to your quota.

**The Cloud Run caveat, plainly:** a job keeps running after `POST /jobs` has answered `202`, but Cloud Run only
guarantees an instance while requests are in flight. With CPU always allocated it usually keeps the instance, yet it may
still stop an instance that has no requests (scale-in, maintenance, a new revision). It sends SIGTERM and kills the
container 10 seconds later, so a render in progress is lost along with the in-memory job state. Nothing tells the web
app; it notices when `GET /jobs/:id` answers `404` (or the job sends no event for 90 s) and puts the job back in the
queue. That is why the platform re-queues lost jobs, and why a render can occasionally start over. Keep `minScale` at
1 if that matters more than the idle cost.
