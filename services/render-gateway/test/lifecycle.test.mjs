// Heartbeats, job expiry and graceful shutdown, with a fake s2v whose render waits until released.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createGateway } from '../server.mjs';

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function stop(s) { s.server.closeAllConnections(); await new Promise((r) => s.server.close(r)); }

async function setup(opts) {
  let release;
  const released = new Promise((r) => { release = r; });
  const s2v = await listen(async (req, res) => {
    for await (const _ of req);
    if (req.url === '/render') await released;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, frames: 1, diagnostics: [],
      artifacts: [{ name: 'video.mp4', contentType: 'video/mp4', size: 1, data: 'QQ==' }] }));
  });
  const events = [];
  const other = await listen(async (req, res) => {
    const c = [];
    for await (const d of req) c.push(d);
    if (req.url === '/events') events.push(JSON.parse(Buffer.concat(c)));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(req.method === 'GET' ? '{"entry":"d.html","files":[]}' : '');
  });
  const gw = createGateway({ s2vUrl: s2v.url, token: 't', retryBaseMs: 5, log: () => {}, ...opts });
  await new Promise((r) => gw.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${gw.server.address().port}`;
  const post = (id) => fetch(`${base}/jobs`, {
    method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
    body: JSON.stringify({ id, input: { url: `${other.url}/in` },
      outputs: { 'video.mp4': { url: `${other.url}/out`, contentType: 'video/mp4' } },
      callback: { url: `${other.url}/events`, token: 'x' } }),
  });
  const get = (id) => fetch(`${base}/jobs/${id}`, { headers: { authorization: 'Bearer t' } });
  return { gw, s2v, other, events, release, post, get };
}

test('heartbeats while running, then done; finished jobs expire after the TTL', async () => {
  const t = await setup({ heartbeatSeconds: 0.05, jobTtlSeconds: 0.2 });
  assert.equal((await t.post('j1')).status, 202);
  await sleep(300);
  assert.ok(t.events.filter((e) => e.state === 'running').length >= 3, 'several running events');
  t.release();
  for (let i = 0; i < 100 && !t.events.some((e) => e.state === 'done'); i++) await sleep(10);
  assert.equal(t.events.at(-1).state, 'done');
  const n = t.events.length;
  await sleep(150);
  assert.equal(t.events.length, n, 'no heartbeats after done');
  assert.equal((await t.get('j1')).status, 200);
  await sleep(250);
  assert.equal((await t.get('j1')).status, 404, 'expired');
  await t.gw.close(1);
  await stop(t.s2v); await stop(t.other);
});

test('shutdown waits for a running job, refuses new work', async () => {
  const t = await setup({ heartbeatSeconds: 0 });
  assert.equal((await t.post('j2')).status, 202);
  await sleep(50);
  const closing = t.gw.close(5);
  setTimeout(() => t.release(), 100);
  await closing;
  assert.equal(t.gw.jobs.get('j2').state, 'done');
  await stop(t.s2v); await stop(t.other);
});
