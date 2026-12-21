# Python runner (`services/pyrunner`)

Runs the model-written Python deck generators for KeyVi, away from the web app. The web app
(`src/lib/generator.ts`) POSTs the workspace's text files to `/run`; the runner writes them to a fresh temp folder,
runs `python3 -I -B boot.py <generator>` there and answers with what it printed and the files it created or changed.
`boot.py` sets resource limits and an audit hook that refuses processes, sockets, native code and file access outside
the folder; the child gets a small fixed environment (no inherited variables). The contract is
[docs/HOSTING.md, "Contract 3"](../../docs/HOSTING.md). Python 3.11+ standard library only, no dependencies.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8890` | Listen port. |
| `PYRUNNER_TOKEN` | | Bearer token `POST /run` requires. The web app sends its `GENERATOR_TOKEN`. |
| `PYRUNNER_ALLOW_NO_AUTH` | | `1` lets it start without a token (local development only). |
| `MAX_CONCURRENT` | `4` | Generators run at once; a request waits up to 30 s for a slot, then `503`. |
| `PYTHON` | `python3` | Interpreter for the generators. |

## Run locally

```sh
PYRUNNER_ALLOW_NO_AUTH=1 python3 services/pyrunner/server.py
# the web app's default GENERATOR_URL is http://localhost:8890
curl localhost:8890/health
python3 -m unittest services/pyrunner/test_server.py
```

## Deploy (e.g. Cloud Run)

- Deploy it as its **own service** from this folder (`docker build services/pyrunner`), not inside the web app's image
  or container. Set `GENERATOR_URL` (its URL) and `GENERATOR_TOKEN` on the web app.
- Its environment holds **no secrets other than `PYRUNNER_TOKEN`**: no database URL, bucket keys or LLM keys. Give it a
  service account with no permissions, and no VPC access to the database if you can.
- Each generator may use up to 2 GB of address space and 40 s of CPU (boot.py rlimits). Suggested: 2 vCPU / 2-4 GiB
  memory, `MAX_CONCURRENT=2`-`4` and Cloud Run `--concurrency` equal to `MAX_CONCURRENT`, request timeout >= 120 s.
  It keeps no state, so it scales out freely.
