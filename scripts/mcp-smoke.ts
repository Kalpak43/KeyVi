/**
 * End-to-end check of the MCP surface, the way Claude would use it.
 *
 *   npx tsx scripts/mcp-smoke.ts            # needs the stack running (docker compose up) and the app on :3000
 *   MCP_URL=http://localhost:3000/api/mcp S2V_REPO=../html-video npx tsx scripts/mcp-smoke.ts
 *
 * Renders examples/revenue.html (+ fonts) from the tool repo once, looks at frames, checks the links.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const MCP_URL = process.env.MCP_URL ?? 'http://localhost:3000/api/mcp';
const APP_URL = process.env.PUBLIC_APP_URL ?? 'http://localhost:3000';
const REPO = path.resolve(process.env.S2V_REPO ?? '../html-video');
const EXAMPLES = path.join(REPO, 'examples');

let failures = 0;
function check(ok: boolean, what: string, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}

type Content = { type: string; text?: string; data?: string; mimeType?: string };
type R = { content?: unknown; isError?: boolean };
const textOf = (r: R) =>
  ((r.content ?? []) as Content[]).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
const imagesOf = (r: R) => ((r.content ?? []) as Content[]).filter((c) => c.type === 'image');

const isPng = (b64: string) => Buffer.from(b64, 'base64').subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

/** The deck's files: the HTML plus every local url(...) it refers to. */
async function loadDeck(htmlPath: string, mutate?: (html: string) => string) {
  let html = await readFile(htmlPath, 'utf8');
  if (mutate) html = mutate(html);
  const files: { path: string; content: string; encoding: 'utf8' | 'base64' }[] = [
    { path: path.basename(htmlPath), content: html, encoding: 'utf8' },
  ];
  const refs = new Set([...html.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1]).filter((u) => !/^(data:|https?:|#)/.test(u)));
  for (const ref of refs) {
    const bytes = await readFile(path.join(path.dirname(htmlPath), ref));
    files.push({ path: ref, content: bytes.toString('base64'), encoding: 'base64' });
  }
  return { entry: path.basename(htmlPath), files };
}

async function head(url: string) {
  const r = await fetch(url);
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, type: r.headers.get('content-type') ?? '', size: buf.length, buf };
}

async function main() {
  const client = new Client({ name: 'mcp-smoke', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL)));
  const callTool = async (
    p: { name: string; arguments: Record<string, unknown> },
    _schema?: undefined,
    opts?: { timeout: number },
  ) => (await client.callTool(p, undefined, opts)) as unknown as R;

  // 1. list tools
  const tools = (await client.listTools()).tools;
  const names = tools.map((t) => t.name).sort();
  console.log('tools:', names.join(', '));
  for (const n of ['get_guide', 'create_project', 'list_projects', 'get_project', 'lint_deck', 'render', 'get_frames', 'patch_render', 'list_edit_requests']) {
    check(names.includes(n), `tool ${n} listed`);
  }
  const resources = (await client.listResources()).resources;
  check(resources.some((r) => r.uri === 's2v://guide'), 'resource s2v://guide listed');

  // 2. get_guide (tool and resource)
  const guide = await callTool({ name: 'get_guide', arguments: {} });
  const guideText = textOf(guide);
  check(!guide.isError && guideText.includes('One project per chat') && guideText.includes('# s2v: the video creation tool'), 'get_guide: platform note + s2v guide', `${guideText.length} chars`);
  const res = await client.readResource({ uri: 's2v://guide' });
  check((res.contents[0] as { text?: string }).text === guideText, 'guide resource equals the tool result');

  // 3. create_project
  const created = await callTool({ name: 'create_project', arguments: { title: `Smoke test ${new Date().toISOString().slice(0, 16)}` } });
  const createdText = textOf(created);
  const projectId = /project_id: (\S+)/.exec(createdText)?.[1] ?? '';
  check(!!projectId && createdText.includes(`${APP_URL}/projects/${projectId}`), 'create_project: id + page link', projectId);

  // 4. render version 1
  const deck1 = await loadDeck(path.join(EXAMPLES, 'revenue.html'));
  console.log(`deck: ${deck1.files.map((f) => f.path).join(', ')}`);
  const t0 = Date.now();
  const r1 = await callTool({ name: 'render', arguments: { project_id: projectId, ...deck1, note: 'first render' } }, undefined, { timeout: 15 * 60_000 });
  const r1Text = textOf(r1);
  console.log(`render v1 took ${((Date.now() - t0) / 1000).toFixed(1)}s\n${r1Text}\n`);
  check(!r1.isError && r1Text.includes('Rendered version 1'), 'render v1 succeeded');
  check(/verified: \d+ frames/.test(r1Text), 'render v1: verify line present');
  const sheetImgs = imagesOf(r1);
  check(sheetImgs.length === 1 && sheetImgs[0].mimeType === 'image/png' && isPng(sheetImgs[0].data!), 'render v1: contact sheet returned as PNG image content', `${sheetImgs[0] ? Buffer.from(sheetImgs[0].data!, 'base64').length : 0} bytes`);

  const links1 = Object.fromEntries([...r1Text.matchAll(/^- (video|contact sheet|plan|measurements): (\S+)$/gm)].map((m) => [m[1], m[2]]));
  const expect: [string, string, string][] = [
    ['video', 'video/mp4', `/projects/${projectId}/v1/output/video.mp4`],
    ['contact sheet', 'image/png', `/projects/${projectId}/v1/output/sheet.png`],
    ['plan', 'application/json', `/projects/${projectId}/v1/output/plan.json`],
    ['measurements', 'application/json', `/projects/${projectId}/v1/output/measurements.json`],
  ];
  for (const [k, type, suffix] of expect) {
    const url = links1[k];
    if (!url) {
      check(false, `link ${k} present`);
      continue;
    }
    const h = await head(url);
    check(h.status === 200 && h.type.startsWith(type) && url.endsWith(suffix) && h.size > 0, `link ${k}: 200 ${type}`, `${h.status} ${h.type} ${h.size} bytes`);
    if (k === 'video') check(h.buf.subarray(4, 8).toString() === 'ftyp', 'video link is an MP4 (ftyp box)');
    if (k === 'contact sheet') check(isPng(h.buf.toString('base64')), 'sheet link is a PNG');
  }

  // 5. get_frames (the s2v container reads the video from the bucket by its internal URL)
  const fr = await callTool({ name: 'get_frames', arguments: { project_id: projectId, version: 1, frames: [0, 100, 250], width: 480 } }, undefined, { timeout: 5 * 60_000 });
  const frImgs = imagesOf(fr);
  check(!fr.isError && frImgs.length === 3 && frImgs.every((i) => i.mimeType === 'image/png' && isPng(i.data!)), 'get_frames: 3 PNG images', fr.isError ? textOf(fr) : `${frImgs.length} images`);
  // list_edit_requests on a project with no editor requests
  const ler = await callTool({ name: 'list_edit_requests', arguments: { project_id: projectId } });
  check(!ler.isError && textOf(ler).includes('No pending edit requests'), 'list_edit_requests: none pending');
  // patch_render: change one string of version 1 and render a new version
  const pr = await callTool({ name: 'patch_render', arguments: { project_id: projectId, changes: [{ path: 'revenue.html', edits: [{ old_string: 'Revenue 2025', new_string: 'Revenue 2025 (patched)' }] }], note: 'smoke patch' } }, undefined, { timeout: 10 * 60_000 });
  check(!pr.isError && /Rendered version 2/.test(textOf(pr)), 'patch_render: version 2 rendered', pr.isError ? textOf(pr) : '');
  const prBad = await callTool({ name: 'patch_render', arguments: { project_id: projectId, changes: [{ path: 'revenue.html', edits: [{ old_string: 'no such text anywhere', new_string: 'x' }] }] } });
  check(!!prBad.isError && textOf(prBad).includes('Nothing was rendered'), 'patch_render: a non-matching edit is a tool error');
  // 8. get_project
  const gp = await callTool({ name: 'get_project', arguments: { project_id: projectId } });
  const gpText = textOf(gp);
  check(!gp.isError && /v1 rendered/.test(gpText) && gpText.includes('revenue.html') && gpText.includes('Revenue 2025'), 'get_project: version 1 and its html inline');
  check(gpText.includes('NotoSans-Bold.ttf') && /\(font\/ttf, \d+ bytes\): http/.test(gpText) && !gpText.includes('AAEAAAA'), 'get_project: fonts as links only');

  // 8b. Google Fonts: named, not sent. Two slides with a morph (needs embedded fonts), twice: the second render reuses the cache.
  const fontDeck = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="fonts/fonts.css"><style>
    .slide { background: #0f172a; color: #fff; font-family: "Montserrat", sans-serif; }
    h1 { position: absolute; margin: 0; white-space: nowrap; }
  </style></head><body>
  <main data-deck data-width="960" data-height="540" data-fps="30" data-background="#0f172a">
    <section data-slide class="slide" data-duration="1" data-transition="morph 0.5"><h1 data-id="t" style="left:60px; top:80px; font-size:48px; font-weight:200">Thin title</h1></section>
    <section data-slide class="slide" data-duration="1"><h1 data-id="t" style="left:200px; top:300px; font-size:96px; font-weight:800">Thin title</h1></section>
  </main></body></html>`;
  const fontArgs = {
    project_id: projectId,
    entry: 'fonts-deck.html',
    files: [{ path: 'fonts-deck.html', content: fontDeck, encoding: 'utf8' }],
    fonts: [{ family: 'Montserrat', weights: [200, 800] }],
  };
  const cacheUrl = (w: number) => `${process.env.PUBLIC_BUCKET_URL ?? 'http://localhost:9000/s2v'}/fonts/google/montserrat/${w}.ttf`;
  const lintF = await callTool({ name: 'lint_deck', arguments: fontArgs }, undefined, { timeout: 5 * 60_000 });
  check(!lintF.isError && /^0 errors/.test(textOf(lintF)), 'lint_deck with fonts: 0 errors', textOf(lintF).split('\n')[0]);
  const rf1 = await callTool({ name: 'render', arguments: { ...fontArgs, note: 'google fonts' } }, undefined, { timeout: 15 * 60_000 });
  check(!rf1.isError && /verified: \d+ frames/.test(textOf(rf1)), 'render with fonts: verified', rf1.isError ? textOf(rf1) : '');
  const stamp = async (w: number) => {
    const r = await fetch(cacheUrl(w));
    const size = (await r.arrayBuffer()).byteLength;
    return { status: r.status, size, modified: r.headers.get('last-modified') ?? '' };
  };
  const c1 = await Promise.all([200, 800].map(stamp));
  check(c1.every((h) => h.status === 200 && h.size > 10_000 && h.modified), 'fonts cached in the bucket', c1.map((h) => h.size).join(', '));
  await new Promise((r) => setTimeout(r, 1500)); // Last-Modified has one-second resolution
  const rf2 = await callTool({ name: 'render', arguments: { ...fontArgs, note: 'cache reuse' } }, undefined, { timeout: 15 * 60_000 });
  check(!rf2.isError && /verified: \d+ frames/.test(textOf(rf2)), 'second render with fonts: verified');
  const c2 = await Promise.all([200, 800].map(stamp));
  check(c2.every((h, i) => h.modified === c1[i].modified && h.size === c1[i].size), 'second render reused the cached fonts (objects untouched)');
  const gpf = textOf(await callTool({ name: 'get_project', arguments: { project_id: projectId } }));
  check(gpf.includes('fonts/Montserrat-200.ttf') && gpf.includes('fonts/Montserrat-800.ttf') && gpf.includes('fonts/fonts.css'), 'get_project lists the font files and fonts.css');
  const bad = await callTool({ name: 'render', arguments: { ...fontArgs, fonts: [{ family: 'Montserrat', weights: [200, 99] }] } });
  check(!!bad.isError && /Montserrat/.test(textOf(bad)) && /99/.test(textOf(bad)) && /Nothing was rendered/.test(textOf(bad)), 'unknown weight: clear tool error', textOf(bad).slice(0, 120));
  const bad2 = await callTool({ name: 'render', arguments: { ...fontArgs, fonts: [{ family: 'Nopefont Zzz' }] } });
  check(!!bad2.isError && /Nopefont Zzz/.test(textOf(bad2)), 'unknown family: clear tool error', textOf(bad2).slice(0, 120));

  // 9. the UI
  const page = await fetch(`${APP_URL}/projects/${projectId}`);
  const html = await page.text();
  check(page.status === 200 && /v3/.test(html), 'UI project page: 200, shows the latest version (v3)');
  const home = await (await fetch(APP_URL)).text();
  check(home.includes(projectId), 'UI home lists the project');

  await client.close();
  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  console.log(`project: ${APP_URL}/projects/${projectId}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
