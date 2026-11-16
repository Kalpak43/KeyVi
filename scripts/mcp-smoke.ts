/**
 * End-to-end check of the MCP surface, the way Claude would use it.
 *
 *   npx tsx scripts/mcp-smoke.ts            # needs the stack running (docker compose up) and the app on :3000
 *   MCP_URL=http://localhost:3000/api/mcp S2V_REPO=../html-video npx tsx scripts/mcp-smoke.ts
 *
 * Renders examples/revenue.html (+ fonts) from the tool repo twice, looks at frames, checks the links.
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
  for (const n of ['get_guide', 'create_project', 'list_projects', 'get_project', 'lint_deck', 'render', 'get_frames']) {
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

  // unknown project is a clean error
  const bad = await callTool({ name: 'render', arguments: { project_id: 'nope', entry: 'a.html', files: [{ path: 'a.html', content: '<html></html>' }] } });
  check(bad.isError === true && textOf(bad).includes('Unknown project_id'), 'render with an unknown project_id: clear error');

  // 4. lint_deck then render version 1
  const deck1 = await loadDeck(path.join(EXAMPLES, 'revenue.html'));
  console.log(`deck: ${deck1.files.map((f) => f.path).join(', ')}`);
  const lint = await callTool({ name: 'lint_deck', arguments: { project_id: projectId, ...deck1 } });
  check(!lint.isError && /^0 errors/.test(textOf(lint)), 'lint_deck: 0 errors', textOf(lint).split('\n')[0]);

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
  const frTimes = await callTool({ name: 'get_frames', arguments: { project_id: projectId, times: [1.5], width: 320 } });
  check(!frTimes.isError && imagesOf(frTimes).length === 1, 'get_frames by time (default: latest rendered version)');

  // 6. version 2 with a small change
  const deck2 = await loadDeck(path.join(EXAMPLES, 'revenue.html'), (h) => h.replace('Revenue 2025', 'Revenue 2026'));
  const r2 = await callTool({ name: 'render', arguments: { project_id: projectId, ...deck2, note: 'title 2026' } }, undefined, { timeout: 15 * 60_000 });
  check(!r2.isError && textOf(r2).includes('Rendered version 2') && imagesOf(r2).length === 1, 'render v2 succeeded (new version, sheet returned)');
  const v1video = links1['video'];
  const v2video = /^- video: (\S+)$/m.exec(textOf(r2))?.[1];
  check(!!v2video && v2video !== v1video && (await head(v1video)).status === 200 && (await head(v2video!)).status === 200, 'v1 and v2 videos both still downloadable');

  // 7. a deck with an error is stored as a failed version 3
  const broken = { entry: 'broken.html', files: [{ path: 'broken.html', content: '<main data-deck><section data-slide data-duration="0"><h1>x</h1></section></main>', encoding: 'utf8' as const }] };
  const r3 = await callTool({ name: 'render', arguments: { project_id: projectId, ...broken, note: 'broken on purpose' } });
  check(r3.isError === true && /FAILED/.test(textOf(r3)) && /bad-duration/.test(textOf(r3)), 'render of a broken deck: failed + diagnostics', textOf(r3).split('\n')[0]);

  // 8. get_project
  const gp = await callTool({ name: 'get_project', arguments: { project_id: projectId } });
  const gpText = textOf(gp);
  check(!gp.isError && /v1 rendered/.test(gpText) && /v2 rendered/.test(gpText) && /v3 failed/.test(gpText), 'get_project: versions 1, 2 (rendered) and 3 (failed)');
  check(gpText.includes('## Version 3') && gpText.includes('broken.html'), 'get_project: latest version (3) files inline');
  const gp2 = await callTool({ name: 'get_project', arguments: { project_id: projectId, version: 2 } });
  const gp2Text = textOf(gp2);
  check(gp2Text.includes('Revenue 2026') && gp2Text.includes('NotoSans-Bold.ttf') && /\(font\/ttf, \d+ bytes\): http/.test(gp2Text) && !gp2Text.includes('AAEAAAA'), 'get_project v2: html inline, fonts as links only');
  const ls = await callTool({ name: 'list_projects', arguments: {} });
  check(textOf(ls).includes(projectId), 'list_projects includes the project');

  // 9. the UI
  const page = await fetch(`${APP_URL}/projects/${projectId}`);
  const html = await page.text();
  check(page.status === 200 && html.includes('v1') && html.includes('v2') && html.includes('v3'), 'UI project page: 200 with v1, v2, v3');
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
