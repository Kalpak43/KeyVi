"""KeyVi Python runner: runs model-written deck generators away from the web app (docs/HOSTING.md, Contract 3).

POST /run takes the workspace's text files, writes them to a fresh temp folder, runs
`python3 -I -B boot.py <generator>` there (boot.py: rlimits + an audit hook that refuses processes, sockets, native
code and file access outside the folder), and answers with what the program printed and the files it created or
changed. The runner holds no credentials; the child gets a small fixed environment, never this process's.

Standard library only (Python 3.11+).
"""

import base64
import hmac
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
BOOT = open(os.path.join(HERE, "boot.py"), encoding="utf-8").read()

MAX_BODY = 64 << 20
MAX_TIMEOUT_MS = 60_000
DEFAULT_TIMEOUT_MS = 30_000
DEFAULT_MAX_STDOUT = 40_000
MAX_STDOUT_LIMIT = 1_000_000
STDERR_TAIL = 60_000
SLOT_WAIT_S = 30
DEFAULT_MAX_FILES = 1_000
DEFAULT_MAX_BYTES = 200_000_000

# The child's whole environment: nothing of the runner's (or anyone's) settings or keys.
CHILD_ENV_BASE = {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8", "TZ": "UTC",
                  "PYTHONHASHSEED": "0", "PYTHONIOENCODING": "utf-8"}

CALLS_RE = re.compile(r"\n?@@S2V-CALLS@@(.*)\n?")


class BadRequest(Exception):
    pass


def path_problem(p):
    """Same rules as src/lib/files.ts pathProblem."""
    if not isinstance(p, str) or not p or len(p) > 300:
        return "path must be 1-300 characters"
    if "\\" in p:
        return "use forward slashes"
    if p.startswith("/"):
        return "path must be relative"
    if re.search(r"[\x00-\x1f]", p):
        return "path has control characters"
    if any(s in ("", ".", "..") for s in p.split("/")):
        return 'path must not contain empty, "." or ".." segments'
    return None


def int_field(body, key, default, lo, hi):
    v = body.get(key, default)
    if v is None:
        v = default
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise BadRequest("%s must be a number" % key)
    return max(lo, min(hi, int(v)))


def parse_request(body):
    if not isinstance(body, dict):
        raise BadRequest("body must be a JSON object")
    gen = body.get("generator")
    if not isinstance(gen, str) or path_problem(gen) or not gen.endswith(".py"):
        raise BadRequest("generator must be a relative path to a .py file")
    files = body.get("files")
    if not isinstance(files, list):
        raise BadRequest("files must be a list")
    inputs = {}
    for f in files:
        if not isinstance(f, dict) or not isinstance(f.get("content"), str):
            raise BadRequest("each file needs a path and a text content")
        p = f.get("path")
        prob = path_problem(p)
        if prob:
            raise BadRequest("bad path %r: %s" % (p, prob))
        try:
            inputs[p] = f["content"].encode("utf-8")
        except UnicodeEncodeError:
            raise BadRequest("file %r is not valid UTF-8 text" % p)
    if gen not in inputs:
        raise BadRequest("generator %r is not among the files" % gen)
    return {
        "generator": gen,
        "inputs": inputs,
        "timeout_ms": int_field(body, "timeout_ms", DEFAULT_TIMEOUT_MS, 1, MAX_TIMEOUT_MS),
        "max_stdout": int_field(body, "max_stdout", DEFAULT_MAX_STDOUT, 0, MAX_STDOUT_LIMIT),
        "max_files": int_field(body, "max_files", DEFAULT_MAX_FILES, 0, DEFAULT_MAX_FILES),
        "max_bytes": int_field(body, "max_bytes", DEFAULT_MAX_BYTES, 0, DEFAULT_MAX_BYTES),
    }


def read_head(path, chars):
    with open(path, "rb") as f:
        return f.read(chars * 4 + 4).decode("utf-8", "replace")[:chars] if chars else ""


def read_tail(path, chars):
    with open(path, "rb") as f:
        size = f.seek(0, os.SEEK_END)
        f.seek(max(0, size - chars * 4))
        return f.read().decode("utf-8", "replace")[-chars:]


def clean_name(rel):
    # file names the generator made that are not valid UTF-8 come back with U+FFFD (the web app checks the paths)
    return rel.encode("utf-8", "surrogateescape").decode("utf-8", "replace")


def collect(ws, inputs, max_files, max_bytes):
    """Files new or changed after the run (no .py/.pyc/__pycache__, no symlinks) and the count of unchanged inputs."""
    changed = []
    unchanged = 0
    for dirpath, dirnames, filenames in os.walk(ws, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if d != "__pycache__" and not os.path.islink(os.path.join(dirpath, d)))
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            if os.path.islink(full) or not os.path.isfile(full):
                continue
            rel = os.path.relpath(full, ws).replace(os.sep, "/")
            if rel.endswith(".py") or rel.endswith(".pyc"):
                continue
            size = os.path.getsize(full)
            before = inputs.get(rel)
            if before is not None and len(before) == size:
                with open(full, "rb") as fh:
                    if fh.read() == before:
                        unchanged += 1
                        continue
            changed.append((rel, full, size))
    total = sum(s for _, _, s in changed)
    omitted = len(changed) > max_files or total > max_bytes
    out = []
    for rel, full, size in changed:
        entry = {"path": clean_name(rel), "size": size}
        if not omitted:
            with open(full, "rb") as fh:
                entry["content"] = base64.b64encode(fh.read()).decode("ascii")
        out.append(entry)
    return out, unchanged, omitted


class Runner:
    def __init__(self, python, max_concurrent):
        self.python = python
        self.slots = threading.BoundedSemaphore(max_concurrent)

    def run(self, req):
        if not self.slots.acquire(timeout=SLOT_WAIT_S):
            return None
        try:
            return self._run(req)
        finally:
            self.slots.release()

    def _run(self, req):
        tmp = os.path.realpath(tempfile.mkdtemp(prefix="s2v-gen-"))
        ws = os.path.join(tmp, "ws")

        def scrub(s):
            return s.replace(ws + "/", "").replace(ws, ".").replace(tmp + "/", "")

        try:
            os.mkdir(ws)
            for rel, data in req["inputs"].items():
                to = os.path.join(ws, rel)
                os.makedirs(os.path.dirname(to), exist_ok=True)
                with open(to, "wb") as fh:
                    fh.write(data)
            boot = os.path.join(tmp, "boot.py")
            with open(boot, "w", encoding="utf-8") as fh:
                fh.write(BOOT)
            out_path, err_path = os.path.join(tmp, "stdout"), os.path.join(tmp, "stderr")
            env = dict(CHILD_ENV_BASE, HOME=ws)
            started = time.monotonic()
            timed_out = False
            with open(out_path, "wb") as out, open(err_path, "wb") as err:
                proc = subprocess.Popen([self.python, "-I", "-B", boot, req["generator"]], cwd=ws, env=env,
                                        stdin=subprocess.DEVNULL, stdout=out, stderr=err, start_new_session=True,
                                        close_fds=True)
                try:
                    proc.wait(timeout=req["timeout_ms"] / 1000)
                except subprocess.TimeoutExpired:
                    timed_out = True
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except OSError:
                        proc.kill()
                    proc.wait()
            seconds = round(time.monotonic() - started, 3)

            stdout = scrub(read_head(out_path, req["max_stdout"] + 4_000))[: req["max_stdout"]]
            stderr = read_tail(err_path, STDERR_TAIL)
            calls = {}
            m = CALLS_RE.search(stderr)
            if m:
                try:
                    parsed = json.loads(m.group(1))
                    if isinstance(parsed, dict):
                        calls = {str(k): v for k, v in parsed.items() if isinstance(v, int)}
                except ValueError:
                    pass
                stderr = stderr[: m.start()] + "\n" + stderr[m.end():]
            stderr = scrub(stderr)

            files, unchanged, omitted = [], 0, False
            if not timed_out and proc.returncode == 0:
                files, unchanged, omitted = collect(ws, req["inputs"], req["max_files"], req["max_bytes"])
            res = {"ok": True, "exit_code": proc.returncode, "timed_out": timed_out, "seconds": seconds,
                   "stdout": stdout, "stderr": stderr, "calls": calls, "files": files, "unchanged": unchanged}
            if omitted:
                res["omitted"] = True
            return res
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class Handler(BaseHTTPRequestHandler):
    server_version = "keyvi-pyrunner/1"
    protocol_version = "HTTP/1.1"

    def _send(self, status, body):
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _error(self, status, code, message):
        self.close_connection = True
        self._send(status, {"ok": False, "error": {"code": code, "message": message}})

    def log_message(self, fmt, *args):
        sys.stderr.write("pyrunner %s %s\n" % (self.address_string(), fmt % args))

    def _authorized(self):
        token = self.server.token
        if not token:
            return True
        got = self.headers.get("Authorization", "")
        return hmac.compare_digest(got.encode("utf-8", "replace"), ("Bearer " + token).encode("utf-8"))

    def do_GET(self):
        if self.path.split("?")[0] == "/health":
            v = sys.version_info
            return self._send(200, {"ok": True, "python": "%d.%d.%d" % (v.major, v.minor, v.micro)})
        self._error(404, "not_found", "no such route")

    def do_POST(self):
        if self.path.split("?")[0] != "/run":
            return self._error(404, "not_found", "no such route")
        if not self._authorized():
            return self._error(401, "unauthorized", "missing or wrong bearer token")
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._error(411, "length_required", "Content-Length is required")
        if length > MAX_BODY:
            return self._error(413, "too_large", "body over %d bytes" % MAX_BODY)
        try:
            req = parse_request(json.loads(self.rfile.read(length)))
        except ValueError as e:  # includes JSONDecodeError and UnicodeDecodeError
            return self._error(400, "bad_request", "invalid JSON: %s" % e)
        except BadRequest as e:
            return self._error(400, "bad_request", str(e))
        try:
            res = self.server.runner.run(req)
        except Exception as e:  # the runner's own failure (disk, exec), not the generator's
            return self._error(500, "runner_error", "%s: %s" % (type(e).__name__, e))
        if res is None:
            return self._error(503, "busy", "all runner slots stayed busy for %d s" % SLOT_WAIT_S)
        self._send(200, res)


def make_server(port, token, python, max_concurrent, host="0.0.0.0"):
    srv = ThreadingHTTPServer((host, port), Handler)
    srv.daemon_threads = True
    srv.token = token
    srv.runner = Runner(python, max_concurrent)
    return srv


def main():
    token = os.environ.get("PYRUNNER_TOKEN", "").strip()
    if not token and os.environ.get("PYRUNNER_ALLOW_NO_AUTH") != "1":
        sys.exit("pyrunner: set PYRUNNER_TOKEN (or PYRUNNER_ALLOW_NO_AUTH=1 for local development)")
    python = os.environ.get("PYTHON", "python3")
    resolved = shutil.which(python)
    if not resolved:
        sys.exit("pyrunner: python executable %r not found" % python)
    port = int(os.environ.get("PORT", "8890"))
    max_concurrent = max(1, int(os.environ.get("MAX_CONCURRENT", "4")))
    srv = make_server(port, token, resolved, max_concurrent)
    sys.stderr.write("pyrunner listening on :%d (python %s, %d slots%s)\n"
                     % (port, resolved, max_concurrent, "" if token else ", NO AUTH"))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
