/**
 * The KeyVi inline player: an MCP App (https://github.com/modelcontextprotocol/ext-apps) that hosts such as Claude show
 * inside the chat with the result of render, patch_render and get_render. It speaks the MCP Apps postMessage protocol by
 * hand (no SDK, no external scripts): ui/initialize, then it waits for ui/notifications/tool-result and plays the video
 * named in the result's structuredContent. Muted on purpose, with no volume control.
 */

export const PLAYER_URI = 'ui://keyvi/player.html';
export const APP_MIME = 'text/html;profile=mcp-app';

/** What render, patch_render and get_render put in structuredContent for the player. */
export type PlayerData =
  | {
      status: 'rendered';
      projectId: string;
      version: number;
      video: string;
      sheet: string;
      projectPage: string;
      width: number;
      height: number;
      fps: number;
      seconds: number;
    }
  | { status: 'rendering'; projectId: string; version: number; projectPage: string }
  | { status: 'failed'; projectId: string; version: number; projectPage: string; message: string };

/** The tool _meta that links a tool to the player (current key, plus the older flat key some hosts still read). */
export const playerToolMeta = { ui: { resourceUri: PLAYER_URI }, 'ui/resourceUri': PLAYER_URI };

/** The resource _meta: the player may load media and images from the bucket, nothing else. */
export function playerResourceMeta(bucketUrl: string) {
  let origin = bucketUrl;
  try {
    origin = new URL(bucketUrl).origin;
  } catch {}
  return { ui: { csp: { resourceDomains: [origin], connectDomains: [] }, prefersBorder: false } };
}

export function playerHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>KeyVi player</title>
<style>
  :root { color-scheme: light dark; --bg: #ffffff; --fg: #2d1b04; --muted: #8a7550; --line: #ecdcb6; --gold: #fcc724; --ink: #2d1b04; }
  :root[data-theme="dark"] { --bg: #141414; --fg: #f4f4f4; --muted: #a3a3a3; --line: #2a2a2a; --ink: #111111; }
  * { box-sizing: border-box; margin: 0; }
  html, body { overflow: hidden; background: transparent; color: var(--fg); font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
  .card { border: 1px solid var(--line); background: var(--bg); }
  .stage { position: relative; background: #000; aspect-ratio: 16 / 9; overflow: hidden; }
  video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
  video { cursor: pointer; }
  .big { position: absolute; inset: 0; margin: auto; width: 56px; height: 56px; border: 0; background: var(--gold); color: var(--ink);
    display: flex; align-items: center; justify-content: center; cursor: pointer; transition: transform .15s; }
  .big:hover { transform: scale(1.06); }
  .bar { position: absolute; left: 0; right: 0; bottom: 0; display: flex; align-items: center; gap: 10px; padding: 18px 10px 8px;
    background: linear-gradient(to top, rgba(0,0,0,.7), transparent); opacity: 0; transition: opacity .2s; }
  .stage:hover .bar, .stage.paused .bar { opacity: 1; }
  .bar button { background: none; border: 0; color: #fff; cursor: pointer; display: flex; padding: 0; }
  .track { position: relative; flex: 1; height: 5px; background: rgba(255,255,255,.25); cursor: pointer; }
  .fill { position: absolute; inset: 0 auto 0 0; width: 0; background: var(--gold); }
  .time { color: rgba(255,255,255,.8); font: 11px ui-monospace, SFMono-Regular, Menlo, monospace; min-width: 74px; text-align: right; }
  .meta { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-top: 1px solid var(--line); }
  .mark { width: 18px; height: 18px; background: var(--gold); flex: none; }
  .title { font-weight: 600; }
  .sub { color: var(--muted); font-size: 12px; }
  .grow { flex: 1; min-width: 0; }
  .btn { border: 1px solid var(--line); background: transparent; color: var(--fg); height: 28px; padding: 0 10px; font: inherit; font-size: 12px;
    font-weight: 500; cursor: pointer; white-space: nowrap; }
  .btn:hover { background: color-mix(in srgb, var(--fg) 6%, transparent); }
  .btn.primary { background: var(--gold); border-color: var(--gold); color: var(--ink); }
  .state { aspect-ratio: 16 / 9; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 20px;
    text-align: center; color: var(--muted); background: var(--bg); }
  .spin { width: 22px; height: 22px; border: 2px solid var(--line); border-top-color: var(--gold); border-radius: 50%; animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<div class="card" id="card">
  <div class="state" id="waiting"><div class="spin"></div><div>Waiting for the render…</div></div>

  <div id="player" hidden>
    <div class="stage paused" id="stage">
      <video id="video" muted playsinline preload="metadata"></video>
      <button class="big" id="big" aria-label="Play"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg></button>
      <div class="bar">
        <button id="toggle" aria-label="Play"></button>
        <div class="track" id="track" role="slider" aria-label="Seek" tabindex="0"><div class="fill" id="fill"></div></div>
        <span class="time" id="time">0:00 / 0:00</span>
      </div>
    </div>
  </div>

  <div class="meta">
    <div class="mark"></div>
    <div class="grow">
      <div class="title" id="title">KeyVi</div>
      <div class="sub" id="sub"></div>
    </div>
    <button class="btn" id="download" hidden>Download MP4</button>
    <button class="btn primary" id="open" hidden>Open project</button>
  </div>
</div>
<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const PLAY = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>';
  const PAUSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
  let nextId = 1;
  const pending = new Map();

  function send(msg) { window.parent.postMessage(msg, '*'); }
  function request(method, params) {
    const id = nextId++;
    send({ jsonrpc: '2.0', id, method, params });
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }
  function notify(method, params) { send({ jsonrpc: '2.0', method, params }); }

  function reportSize() {
    const el = $('card');
    notify('ui/notifications/size-changed', { width: Math.ceil(el.scrollWidth), height: Math.ceil(document.documentElement.scrollHeight) });
  }
  new ResizeObserver(reportSize).observe($('card'));

  function applyTheme(ctx) {
    if (ctx && ctx.theme) document.documentElement.dataset.theme = ctx.theme;
  }

  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const video = $('video');
  function sync() {
    const d = video.duration || 0, t = video.currentTime || 0;
    $('fill').style.width = (d ? (t / d) * 100 : 0) + '%';
    $('time').textContent = fmt(t) + ' / ' + fmt(d);
    const paused = video.paused;
    $('stage').classList.toggle('paused', paused);
    $('big').hidden = !paused;
    $('toggle').innerHTML = paused ? PLAY : PAUSE;
    $('toggle').setAttribute('aria-label', paused ? 'Play' : 'Pause');
  }
  const toggle = () => { if (video.paused) video.play().catch(() => {}); else video.pause(); };
  video.addEventListener('click', toggle);
  $('big').addEventListener('click', toggle);
  $('toggle').addEventListener('click', toggle);
  ['play', 'pause', 'timeupdate', 'loadedmetadata', 'ended'].forEach((e) => video.addEventListener(e, sync));
  $('track').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (video.duration) video.currentTime = ((e.clientX - r.left) / r.width) * video.duration;
  });
  $('track').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') video.currentTime += 5;
    if (e.key === 'ArrowLeft') video.currentTime -= 5;
  });

  function openLink(url) {
    request('ui/open-link', { url }).catch(() => { try { window.open(url, '_blank', 'noopener'); } catch (e) {} });
  }

  function show(data) {
    if (!data || !data.status) return;
    $('open').hidden = !data.projectPage;
    $('open').onclick = () => openLink(data.projectPage);
    $('title').textContent = 'KeyVi · version ' + data.version;
    if (data.status === 'rendered') {
      $('waiting').hidden = true;
      $('player').hidden = false;
      $('stage').style.aspectRatio = data.width + ' / ' + data.height;
      video.src = data.video + '#t=0.1'; // shows the first frame before play
      $('sub').textContent = data.width + '×' + data.height + ' · ' + data.fps + ' fps · ' + fmt(data.seconds);
      $('download').hidden = false;
      $('download').onclick = () => openLink(data.video);
      sync();
    } else if (data.status === 'rendering') {
      $('waiting').hidden = false;
      $('player').hidden = true;
      $('waiting').lastElementChild.textContent = 'Version ' + data.version + ' is still rendering…';
      $('sub').textContent = 'Rendering';
    } else {
      $('waiting').hidden = false;
      $('player').hidden = true;
      $('waiting').firstElementChild.hidden = true;
      $('waiting').lastElementChild.textContent = 'This render failed. Claude will fix it and render again.';
      $('sub').textContent = 'Failed';
    }
    reportSize();
  }

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!m || m.jsonrpc !== '2.0') return;
    if (m.id !== undefined && pending.has(m.id) && !m.method) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(m.error); else p.resolve(m.result);
      return;
    }
    if (m.method === 'ui/notifications/tool-result') show(m.params && m.params.structuredContent);
    else if (m.method === 'ui/notifications/host-context-changed') applyTheme(m.params);
    else if (m.method === 'ui/resource-teardown' && m.id !== undefined) { video.pause(); send({ jsonrpc: '2.0', id: m.id, result: {} }); }
    else if (m.id !== undefined && m.method) send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
  });

  request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'keyvi-player', title: 'KeyVi player', version: '1.0.0' },
    appCapabilities: {},
  }).then((res) => {
    applyTheme(res && res.hostContext);
    notify('ui/notifications/initialized', {});
    reportSize();
  }).catch(() => {});
})();
</script>
</body>
</html>`;
}
