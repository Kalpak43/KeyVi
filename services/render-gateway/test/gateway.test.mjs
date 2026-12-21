import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createGateway } from '../server.mjs';

const TOKEN = 'test-token';
const b64 = (s) => Buffer.from(s).toString('base64');

// ---- fakes ---------------------------------------------------------------------------------------------
function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}
function body(req) {
  return new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
}
function json(res, status, obj) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); }

let slowRelease = null;
const s2vSeen = [];
const fakeS2v = async (req, res) => {
  const raw = await body(req);
  s2vSeen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: raw.toString() });
  if (req.url === '/health') return json(res, 200, { ok: true, s2v: 'fake', hyperframes: 'x', chrome: null, ffmpeg: 'y' });
  if (req.url === '/guide') { res.writeHead(200, { 'content-type': 'text/markdown' }); return res.end('# Guide'); }
  const input = raw.length ? JSON.parse(raw) : {};
  if (req.url === '/lint') {
    if (input.entry === 'boom.html') return json(res, 500, { ok: false, error: { code: 'internal', message: 'lint crashed' } });
    return json(res, 200, { ok: true, errors: 0, warnings: 1, diagnostics: [], report: `linted ${input.entry}` });
  }
  if (req.url === '/render') {
    if (input.entry === 'bad.html') {
      return json(res, 422, { ok: false, stage: 'lint', errors: 1, warnings: 0,
        diagnostics: [{ level: 'error', code: 'no-slides', message: 'no slides' }], report: 'x' });
    }
    if (input.entry === 'boom.html') return json(res, 500, { ok: false, stage: 'render', message: 'chrome died', diagnostics: [] });
    if (input.entry === 'slow.html') await new Promise((r) => { slowRelease = r; });
    return json(res, 200, {
      ok: true, frames: 30, width: 640, height: 360, fps: 30, seconds: 1, renderSeconds: 0.1,
      versions: 'fake', verified: 'verified: 30 frames', diagnostics: [],
      artifacts: [
        { name: 'video.mp4', contentType: 'video/mp4', size: 9, data: b64('MP4-BYTES') },
        { name: 'sheet.png', contentType: 'image/png', size: 9, data: b64('PNG-BYTES') },
        { name: 'plan.json', contentType: 'application/json', size: 2, data: b64('{}') },
      ],
    });
  }
  json(res, 404, { ok: false, error: { code: 'not_found', message: 'nope' } });
};

const bucket = new Map(); // path -> { contentType, bytes }
const fakeBucket = async (req, res) => {
  const raw = await body(req);
  if (req.method === 'GET') {
    const o = bucket.get(req.url);
    if (!o) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(o.bytes);
  }
  if (req.method === 'PUT') {
    if (req.url.startsWith('/fail/')) { res.writeHead(500); return res.end('nope'); }
    bucket.set(req.url, { contentType: req.headers['content-type'], bytes: raw });
    res.writeHead(200); return res.end();
  }
  res.writeHead(405); res.end();
};

const events = [];
const fakeCallback = async (req, res) => {
  const raw = await body(req);
  events.push({ url: req.url, auth: req.headers.authorization, ...JSON.parse(raw) });
  res.writeHead(204); res.end();
};

// ---- setup -----------------------------------------------------------------------------------------------
let s2v, bkt, cb, gw, base;
const logs = [];
before(async () => {
  s2v = await listen(fakeS2v);
  bkt = await listen(fakeBucket);
  cb = await listen(fakeCallback);
  const g = createGateway({ s2vUrl: s2v.url, token: TOKEN, maxConcurrent: 1, heartbeatSeconds: 0, retryBaseMs: 5,
    jobTtlSeconds: 3600, log: (l) => logs.push(l) });
  gw = g;
  await new Promise((r) => g.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${g.server.address().port}`;
});
after(async () => {
  await gw.close(1);
  for (const s of [s2v, bkt, cb]) { s.server.closeAllConnections(); await new Promise((r) => s.server.close(r)); }
});

const auth = { authorization: `Bearer ${TOKEN}` };
function api(path, { method = 'GET', body: b, headers = auth } = {}) {
  return fetch(base + path, {
    method, headers: { ...headers, ...(b ? { 'content-type': 'application/json' } : {}) },
    body: b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b),
  });
}
function putInput(name, deck) { bucket.set(`/in/${name}`, { bytes: Buffer.from(JSON.stringify(deck)) }); }
function jobSpec(id, entry, { outputs, callback = true } = {}) {
  putInput(id, { entry, files: [{ path: entry, content: '<section data-slide></section>' }] });
  return {
    id,
    input: { url: `${bkt.url}/in/${id}` },
    outputs: outputs || {
      'video.mp4': { url: `${bkt.url}/out/${id}/video.mp4`, contentType: 'video/mp4' },
      'sheet.png': { url: `${bkt.url}/out/${id}/sheet.png`, contentType: 'image/png' },
    },
    ...(callback ? { callback: { url: `${cb.url}/events/${id}`, token: `cb-${id}` } } : {}),
  };
}
async function waitJob(id, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const r = await (await api(`/jobs/${id}`)).json();
    if (r.state === 'done' || r.state === 'failed') {
      // let the final callback land
      for (let i = 0; i < 100 && id !== 'j_slow' && !events.some((e) => e.id === id && e.state === r.state); i++) await new Promise((x) => setTimeout(x, 10));
      return r;
    }
    if (Date.now() > end) throw new Error(`job ${id} did not finish`);
    await new Promise((x) => setTimeout(x, 20));
  }
}

// ---- tests -----------------------------------------------------------------------------------------------
test('auth: 401 without or with a wrong token, /health is open', async () => {
  assert.equal((await api('/guide', { headers: {} })).status, 401);
  assert.equal((await api('/jobs/x', { headers: { authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await api('/lint', { method: 'POST', body: {}, headers: {} })).status, 401);
  const h = await api('/health', { headers: {} });
  assert.equal(h.status, 200);
  const j = await h.json();
  assert.deepEqual(j.gateway, { running: 0, capacity: 1 });
  assert.equal(j.s2v.s2v, 'fake');
});

test('refuses to start without a token unless allowed', () => {
  assert.throws(() => createGateway({ s2vUrl: 'http://x', token: '' }), /GATEWAY_TOKEN/);
  const g = createGateway({ s2vUrl: 'http://x', token: '', allowNoAuth: true });
  assert.ok(g.server);
});

test('proxy passes status, content type and body through', async () => {
  const g = await api('/guide');
  assert.equal(g.status, 200);
  assert.match(g.headers.get('content-type'), /markdown/);
  assert.equal(await g.text(), '# Guide');

  const l = await api('/lint', { method: 'POST', body: { entry: 'a.html', files: [] } });
  assert.equal(l.status, 200);
  assert.equal((await l.json()).report, 'linted a.html');

  const e = await api('/lint', { method: 'POST', body: { entry: 'boom.html', files: [] } });
  assert.equal(e.status, 500);
  assert.equal((await e.json()).error.message, 'lint crashed');

  const r = await api('/render', { method: 'POST', body: { entry: 'bad.html', files: [] } });
  assert.equal(r.status, 422);
  assert.equal((await r.json()).stage, 'lint');

  // the gateway token is not forwarded to s2v
  assert.ok(s2vSeen.filter((s) => s.url === '/lint').every((s) => s.auth === undefined));
});

test('job happy path: uploads, result without data, events, GET /jobs/:id', async () => {
  const spec = jobSpec('j_ok', 'deck.html', {
    outputs: {
      'video.mp4': { url: `${bkt.url}/out/j_ok/video.mp4`, contentType: 'video/mp4' },
      'sheet.png': { url: `${bkt.url}/out/j_ok/sheet.png`, contentType: 'image/png' },
      'measurements.json': { url: `${bkt.url}/out/j_ok/m.json`, contentType: 'application/json' }, // not produced
    },
  });
  const r = await api('/jobs', { method: 'POST', body: spec });
  assert.equal(r.status, 202);
  assert.deepEqual(await r.json(), { ok: true, id: 'j_ok', state: 'accepted' });

  const job = await waitJob('j_ok');
  assert.equal(job.state, 'done');
  assert.ok(job.startedAt && job.finishedAt);
  assert.equal(job.result.ok, true);
  assert.equal(job.result.frames, 30);
  assert.deepEqual(job.result.artifacts, [
    { name: 'video.mp4', contentType: 'video/mp4', size: 9 },
    { name: 'sheet.png', contentType: 'image/png', size: 9 },
  ]);
  assert.ok(!JSON.stringify(job.result).includes('"data"'));

  assert.equal(bucket.get('/out/j_ok/video.mp4').contentType, 'video/mp4');
  assert.equal(bucket.get('/out/j_ok/video.mp4').bytes.toString(), 'MP4-BYTES');
  assert.equal(bucket.get('/out/j_ok/sheet.png').bytes.toString(), 'PNG-BYTES');
  assert.equal(bucket.has('/out/j_ok/m.json'), false);

  // s2v got the input JSON as is
  const sent = s2vSeen.filter((s) => s.url === '/render').at(-1);
  assert.equal(sent.body, bucket.get('/in/j_ok').bytes.toString());

  const ev = events.filter((e) => e.id === 'j_ok');
  assert.deepEqual(ev.map((e) => e.state), ['running', 'done']);
  assert.ok(ev.every((e) => e.auth === 'Bearer cb-j_ok' && e.url === '/events/j_ok' && e.at));
  assert.equal(ev[1].result.artifacts.length, 2);
});

test('artifacts not listed in outputs are dropped', async () => {
  const spec = jobSpec('j_drop', 'deck.html', {
    outputs: { 'plan.json': { url: `${bkt.url}/out/j_drop/plan.json`, contentType: 'application/json; charset=utf-8' } },
  });
  assert.equal((await api('/jobs', { method: 'POST', body: spec })).status, 202);
  const job = await waitJob('j_drop');
  assert.equal(job.state, 'done');
  assert.deepEqual(job.result.artifacts.map((a) => a.name), ['plan.json']);
  assert.equal(bucket.get('/out/j_drop/plan.json').contentType, 'application/json; charset=utf-8');
  assert.equal([...bucket.keys()].filter((k) => k.startsWith('/out/j_drop/')).length, 1);
});

test('lint failure -> failed with stage lint', async () => {
  assert.equal((await api('/jobs', { method: 'POST', body: jobSpec('j_lint', 'bad.html') })).status, 202);
  const job = await waitJob('j_lint');
  assert.equal(job.state, 'failed');
  assert.equal(job.result.ok, false);
  assert.equal(job.result.stage, 'lint');
  assert.equal(job.result.message, 'the deck has errors');
  assert.equal(job.result.errors, 1);
  assert.equal(job.result.diagnostics[0].code, 'no-slides');
  assert.deepEqual(events.filter((e) => e.id === 'j_lint').map((e) => e.state), ['running', 'failed']);
});

test('s2v 500 -> failed with its stage and message', async () => {
  assert.equal((await api('/jobs', { method: 'POST', body: jobSpec('j_boom', 'boom.html') })).status, 202);
  const job = await waitJob('j_boom');
  assert.equal(job.result.stage, 'render');
  assert.equal(job.result.message, 'chrome died');
});

test('upload failure -> failed with stage gateway after retries', async () => {
  const spec = jobSpec('j_up', 'deck.html', {
    outputs: { 'video.mp4': { url: `${bkt.url}/fail/video.mp4`, contentType: 'video/mp4' } },
  });
  assert.equal((await api('/jobs', { method: 'POST', body: spec })).status, 202);
  const job = await waitJob('j_up');
  assert.equal(job.state, 'failed');
  assert.equal(job.result.stage, 'gateway');
  assert.match(job.result.message, /upload of video\.mp4 failed: HTTP 500/);
});

test('input fetch failure -> failed with stage gateway', async () => {
  const spec = jobSpec('j_in', 'deck.html');
  spec.input.url = `${bkt.url}/in/missing`;
  assert.equal((await api('/jobs', { method: 'POST', body: spec })).status, 202);
  const job = await waitJob('j_in');
  assert.equal(job.result.stage, 'gateway');
  assert.match(job.result.message, /input fetch failed: HTTP 404/);
});

test('busy 429, idempotent re-POST, unknown 404', async () => {
  const slow = jobSpec('j_slow', 'slow.html', { callback: false });
  assert.equal((await api('/jobs', { method: 'POST', body: slow })).status, 202);

  const other = await api('/jobs', { method: 'POST', body: jobSpec('j_other', 'deck.html') });
  assert.equal(other.status, 429);
  assert.equal((await other.json()).error.code, 'busy');

  const again = await api('/jobs', { method: 'POST', body: slow });
  assert.equal(again.status, 200);
  const view = await again.json();
  assert.equal(view.id, 'j_slow');
  assert.ok(['accepted', 'running'].includes(view.state));

  const h = await (await api('/health')).json();
  assert.equal(h.gateway.running, 1);

  for (let i = 0; i < 200 && !slowRelease; i++) await new Promise((x) => setTimeout(x, 10));
  slowRelease();
  assert.equal((await waitJob('j_slow')).state, 'done');

  // a finished job is still known: re-POST returns its final state, not a new run
  const done = await api('/jobs', { method: 'POST', body: slow });
  assert.equal(done.status, 200);
  assert.equal((await done.json()).state, 'done');

  assert.equal((await api('/jobs/never-seen')).status, 404);
});

test('400 on invalid bodies', async () => {
  assert.equal((await api('/jobs', { method: 'POST', body: 'not json' })).status, 400);
  assert.equal((await api('/jobs', { method: 'POST', body: { id: 'x' } })).status, 400);
  assert.equal((await api('/jobs', { method: 'POST', body: { id: 'x', input: { url: 'ftp://a' }, outputs: {} } })).status, 400);
  assert.equal((await api('/jobs', { method: 'POST',
    body: { id: 'x', input: { url: 'http://a/b' }, outputs: { 'v.mp4': { url: 'http://a/c' } } } })).status, 400);
});

test('one log line per job transition', () => {
  const lines = logs.filter((l) => l.startsWith('job j_ok '));
  assert.equal(lines.length, 3);
  assert.match(lines[0], /accepted/);
  assert.match(lines[1], /running/);
  assert.match(lines[2], /done in/);
});
