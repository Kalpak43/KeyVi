// KeyVi render gateway: a small HTTP service in front of an unchanged s2v service.
// It proxies the s2v API and adds async jobs (POST /jobs, GET /jobs/:id) that read the deck from a
// presigned GET URL, render it with s2v and PUT the outputs to presigned URLs. Contract: docs/HOSTING.md
// ("Contract 1: render gateway"). No dependencies, no database, no bucket credentials.

import http from 'node:http';
import https from 'node:https';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const PROXY_ROUTES = new Set(['GET /guide', 'POST /lint', 'POST /frames', 'POST /render']);
const JOB_BODY_LIMIT = 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_.-]{1,200}$/;

export function configFromEnv(env = process.env) {
  const num = (name, def) => {
    const v = env[name];
    if (v === undefined || v === '') return def;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a non-negative number`);
    return n;
  };
  return {
    port: num('PORT', 8080),
    host: env.HOST || '0.0.0.0',
    s2vUrl: env.S2V_URL || 'http://localhost:8081',
    s2vToken: env.S2V_TOKEN || '',
    token: env.GATEWAY_TOKEN || '',
    allowNoAuth: env.GATEWAY_ALLOW_NO_AUTH === '1',
    maxConcurrent: Math.max(1, num('MAX_CONCURRENT', 1)),
    heartbeatSeconds: num('HEARTBEAT_SECONDS', 15),
    jobTtlSeconds: num('JOB_TTL_SECONDS', 3600),
    shutdownGraceSeconds: num('SHUTDOWN_GRACE_SECONDS', 30),
    retryBaseMs: 1000,
    log: (line) => console.log(`${new Date().toISOString()} ${line}`),
  };
}

export function createGateway(config) {
  const cfg = { ...configFromEnv({}), ...config };
  if (!cfg.token && !cfg.allowNoAuth) {
    throw new Error('GATEWAY_TOKEN is not set (set GATEWAY_ALLOW_NO_AUTH=1 to run without auth)');
  }
  const log = cfg.log;
  const s2vBase = cfg.s2vUrl.replace(/\/+$/, '');
  const tokenHash = cfg.token ? sha256(cfg.token) : null;
  /** @type {Map<string, any>} */
  const jobs = new Map();
  let shuttingDown = false;

  // ---- s2v transport: node:http directly, so there is no fetch/undici 5-minute body or header timeout.
  function s2vRequest(method, path, { headers = {}, body } = {}) {
    const url = new URL(s2vBase + path);
    const mod = url.protocol === 'https:' ? https : http;
    const h = { ...headers };
    if (cfg.s2vToken) h.authorization = `Bearer ${cfg.s2vToken}`;
    return new Promise((resolve, reject) => {
      const req = mod.request(url, { method, headers: h }, resolve);
      req.on('error', reject);
      if (body && typeof body.pipe === 'function') {
        body.on('error', (e) => req.destroy(e));
        body.pipe(req);
      } else req.end(body);
    });
  }

  const running = () => [...jobs.values()].filter((j) => j.state === 'accepted' || j.state === 'running').length;

  function authorized(req) {
    if (!tokenHash) return true;
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    return !!m && timingSafeEqual(sha256(m[1]), tokenHash);
  }

  async function health() {
    let s2v = null;
    try {
      const res = await withTimeout(s2vRequest('GET', '/health'), 5000);
      const body = await readAll(res);
      if (res.statusCode === 200) s2v = JSON.parse(body.toString('utf8'));
    } catch {}
    return { ok: true, gateway: { running: running(), capacity: cfg.maxConcurrent }, s2v };
  }

  async function proxy(req, res, path) {
    const headers = {};
    for (const k of ['content-type', 'content-length', 'accept']) if (req.headers[k]) headers[k] = req.headers[k];
    let up;
    try {
      up = await s2vRequest(req.method, path, { headers, body: req.method === 'GET' ? undefined : req });
    } catch (e) {
      if (!res.headersSent) sendJson(res, 502, err('s2v_unreachable', `s2v is not reachable: ${e.message}`));
      return;
    }
    const out = {};
    for (const k of ['content-type', 'content-length']) if (up.headers[k]) out[k] = up.headers[k];
    res.writeHead(up.statusCode || 502, out);
    up.pipe(res);
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
  }

  function jobView(job) {
    const v = { ok: true, id: job.id, state: job.state, startedAt: job.startedAt };
    if (job.finishedAt) v.finishedAt = job.finishedAt;
    if (job.result) v.result = job.result;
    return v;
  }

  function validateJob(b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return 'body must be a JSON object';
    if (typeof b.id !== 'string' || !ID_RE.test(b.id)) return 'id must be 1-200 characters of A-Z a-z 0-9 _ . -';
    if (!b.input || typeof b.input.url !== 'string' || !isHttpUrl(b.input.url)) return 'input.url must be an http(s) URL';
    if (!b.outputs || typeof b.outputs !== 'object' || Array.isArray(b.outputs)) return 'outputs must be an object';
    for (const [name, o] of Object.entries(b.outputs)) {
      if (!o || typeof o.url !== 'string' || !isHttpUrl(o.url)) return `outputs["${name}"].url must be an http(s) URL`;
      if (typeof o.contentType !== 'string' || !o.contentType) return `outputs["${name}"].contentType is required`;
    }
    if (b.callback !== undefined && b.callback !== null) {
      if (typeof b.callback.url !== 'string' || !isHttpUrl(b.callback.url)) return 'callback.url must be an http(s) URL';
      if (b.callback.token !== undefined && typeof b.callback.token !== 'string') return 'callback.token must be a string';
    }
    return null;
  }

  // ---- callbacks: one chain per job so events arrive in order; heartbeats are skipped while one is pending.
  async function postEvent(job, payload, attempts) {
    const cb = job.spec.callback;
    if (!cb) return;
    for (let i = 0; i < attempts; i++) {
      try {
        const r = await fetch(cb.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(cb.token ? { authorization: `Bearer ${cb.token}` } : {}) },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15000),
        });
        await r.arrayBuffer().catch(() => {});
        if (r.ok) return;
        if (i === attempts - 1) log(`job ${job.id} callback ${payload.state} failed: HTTP ${r.status}`);
      } catch (e) {
        if (i === attempts - 1) log(`job ${job.id} callback ${payload.state} failed: ${e.message}`);
      }
      if (i < attempts - 1) await sleep(cfg.retryBaseMs * 2 ** i);
    }
  }
  function sendEvent(job, state, result, attempts) {
    const payload = { id: job.id, state, at: new Date().toISOString(), ...(result ? { result } : {}) };
    job.cbChain = job.cbChain.then(() => postEvent(job, payload, attempts));
    return job.cbChain;
  }

  async function upload(job, name, bytes) {
    const o = job.spec.outputs[name];
    let last;
    for (let i = 0; i < 4; i++) { // first try + 3 retries
      try {
        const r = await fetch(o.url, {
          method: 'PUT',
          headers: { 'content-type': o.contentType }, // fetch sets Content-Length for a Buffer body
          body: bytes,
        });
        await r.arrayBuffer().catch(() => {});
        if (r.ok) return;
        last = new Error(`HTTP ${r.status}`);
      } catch (e) { last = e; }
      if (i < 3) await sleep(cfg.retryBaseMs * 2 ** i);
    }
    throw new Error(`upload of ${name} failed: ${last.message}`);
  }

  async function work(job) {
    const fail = (message) => ({ ok: false, stage: 'gateway', message, diagnostics: [] });
    // 1. input
    let input;
    try {
      const r = await fetch(job.spec.input.url);
      if (!r.ok) { await r.arrayBuffer().catch(() => {}); return fail(`input fetch failed: HTTP ${r.status}`); }
      input = Buffer.from(await r.arrayBuffer());
    } catch (e) { return fail(`input fetch failed: ${e.message}`); }
    // 2. render (body = the input JSON as is)
    let status, parsed;
    try {
      const res = await s2vRequest('POST', '/render', {
        headers: { 'content-type': 'application/json', 'content-length': String(input.length) },
        body: input,
      });
      input = null;
      status = res.statusCode;
      const raw = await readAll(res);
      try { parsed = JSON.parse(raw.toString('utf8')); } catch { parsed = null; }
    } catch (e) { return fail(`s2v request failed: ${e.message}`); }
    if (status === 422 && parsed) {
      return { ok: false, stage: 'lint', message: 'the deck has errors', errors: parsed.errors, warnings: parsed.warnings,
        diagnostics: parsed.diagnostics || [], report: parsed.report };
    }
    if (status === 500 && parsed && parsed.stage) {
      return { ok: false, stage: parsed.stage, message: parsed.message || 'render failed', diagnostics: parsed.diagnostics || [] };
    }
    if (status !== 200 || !parsed || parsed.ok !== true) {
      const msg = parsed?.error?.message || parsed?.message || 'unexpected response';
      return fail(`s2v answered ${status}: ${msg}`);
    }
    // 3. uploads: decode one artifact at a time and drop the base64 as soon as it is decoded
    const artifacts = parsed.artifacts || [];
    parsed.artifacts = [];
    const uploaded = [];
    try {
      for (let i = 0; i < artifacts.length; i++) {
        const a = artifacts[i];
        artifacts[i] = null;
        if (!Object.hasOwn(job.spec.outputs, a.name)) continue;
        const bytes = Buffer.from(a.data || '', 'base64');
        a.data = null;
        await upload(job, a.name, bytes);
        uploaded.push({ name: a.name, contentType: a.contentType, size: bytes.length });
      }
    } catch (e) { return fail(e.message); }
    return { ...parsed, artifacts: uploaded };
  }

  async function runJob(job) {
    job.state = 'running';
    log(`job ${job.id} running`);
    sendEvent(job, 'running', null, 1);
    const hb = cfg.heartbeatSeconds > 0 ? setInterval(() => {
      if (!job.hbPending) {
        job.hbPending = true;
        sendEvent(job, 'running', null, 1).finally(() => { job.hbPending = false; });
      }
    }, cfg.heartbeatSeconds * 1000) : null;
    let result;
    try { result = await work(job); } catch (e) { result = { ok: false, stage: 'gateway', message: e.message, diagnostics: [] }; }
    if (hb) clearInterval(hb);
    job.result = result;
    job.state = result.ok ? 'done' : 'failed';
    job.finishedAt = new Date().toISOString();
    job.finishedMs = Date.now();
    const secs = ((job.finishedMs - job.startedMs) / 1000).toFixed(1);
    log(result.ok
      ? `job ${job.id} done in ${secs}s (${result.artifacts.map((a) => `${a.name} ${a.size}B`).join(', ') || 'no uploads'})`
      : `job ${job.id} failed in ${secs}s stage=${result.stage}: ${result.message}`);
    await sendEvent(job, job.state, result, 6); // first try + 5 retries
  }

  function prune() {
    const cutoff = Date.now() - cfg.jobTtlSeconds * 1000;
    for (const [id, j] of jobs) if (j.finishedMs && j.finishedMs < cutoff) jobs.delete(id);
  }

  async function handle(req, res) {
    const path = new URL(req.url, 'http://x').pathname;
    const route = `${req.method} ${path}`;
    if (route === 'GET /health') return sendJson(res, 200, await health());
    if (!authorized(req)) return sendJson(res, 401, err('unauthorized', 'missing or wrong bearer token'));
    if (PROXY_ROUTES.has(route)) return proxy(req, res, path);
    if (route === 'POST /jobs') {
      let body;
      try { body = JSON.parse((await readAll(req, JOB_BODY_LIMIT)).toString('utf8')); }
      catch (e) { return sendJson(res, e.code === 'too_large' ? 413 : 400, err('bad_request', e.code === 'too_large' ? 'body too large' : 'invalid JSON')); }
      const problem = validateJob(body);
      if (problem) return sendJson(res, 400, err('bad_request', problem));
      prune();
      const known = jobs.get(body.id);
      if (known) return sendJson(res, 200, jobView(known));
      if (shuttingDown) return sendJson(res, 503, err('shutting_down', 'the gateway is shutting down'));
      if (running() >= cfg.maxConcurrent) {
        return sendJson(res, 429, err('busy', `${cfg.maxConcurrent} job(s) running; try later`));
      }
      const now = new Date();
      const job = { id: body.id, spec: body, state: 'accepted', startedAt: now.toISOString(), startedMs: now.getTime(),
        cbChain: Promise.resolve() };
      jobs.set(job.id, job);
      log(`job ${job.id} accepted (outputs: ${Object.keys(body.outputs).join(', ') || 'none'})`);
      sendJson(res, 202, { ok: true, id: job.id, state: 'accepted' });
      job.done = runJob(job);
      return;
    }
    const m = /^\/jobs\/([^/]+)$/.exec(path);
    if (m && req.method === 'GET') {
      prune();
      const job = jobs.get(decodeURIComponent(m[1]));
      return job ? sendJson(res, 200, jobView(job)) : sendJson(res, 404, err('not_found', 'unknown job'));
    }
    return sendJson(res, 404, err('not_found', `no route ${route}`));
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      log(`error on ${req.method} ${req.url}: ${e.stack || e.message}`);
      if (!res.headersSent) sendJson(res, 500, err('internal', e.message));
      else res.destroy();
    });
  });
  server.requestTimeout = 30 * 60 * 1000; // big /frames or /render uploads; responses are not limited
  const pruneTimer = setInterval(prune, 60_000);
  pruneTimer.unref();

  async function close(graceSeconds = cfg.shutdownGraceSeconds) {
    shuttingDown = true;
    clearInterval(pruneTimer);
    const closed = new Promise((r) => server.close(() => r()));
    server.closeIdleConnections?.();
    const active = [...jobs.values()].filter((j) => j.done && !j.finishedMs).map((j) => j.done);
    if (active.length) {
      log(`shutdown: waiting up to ${graceSeconds}s for ${active.length} running job(s)`);
      const all = Promise.allSettled(active).then(() => true);
      const finished = await Promise.race([all, sleep(graceSeconds * 1000).then(() => false)]);
      if (!finished) log('shutdown: grace period over, running jobs are lost (the web app re-queues them)');
    }
    server.closeAllConnections?.();
    await closed;
  }

  return { server, jobs, close, config: cfg };
}

// ---- helpers
function sha256(s) { return createHash('sha256').update(s).digest(); }
function err(code, message) { return { ok: false, error: { code, message } }; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function isHttpUrl(s) { try { return /^https?:$/.test(new URL(s).protocol); } catch { return false; } }
function sendJson(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': data.length });
  res.end(data);
}
function readAll(stream, limit = Infinity) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    stream.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        stream.destroy();
        reject(Object.assign(new Error('too large'), { code: 'too_large' }));
      } else chunks.push(c);
    });
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}
function withTimeout(p, ms) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); })])
    .finally(() => clearTimeout(t));
}

// ---- main
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let gw;
  try { gw = createGateway(configFromEnv()); } catch (e) { console.error(`render-gateway: ${e.message}`); process.exit(1); }
  const { config: cfg } = gw;
  gw.server.listen(cfg.port, cfg.host, () => {
    cfg.log(`render-gateway listening on ${cfg.host}:${cfg.port} -> s2v ${cfg.s2vUrl} (max ${cfg.maxConcurrent} job(s)${cfg.token ? '' : ', NO AUTH'})`);
  });
  let stopping = false;
  const stop = (sig) => {
    if (stopping) return;
    stopping = true;
    cfg.log(`${sig}: stopping (no new connections)`);
    gw.close().then(() => { cfg.log('stopped'); process.exit(0); });
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}
