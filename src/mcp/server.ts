import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { Diagnostic, Version } from '@/db/schema';
import { pathProblem } from '@/lib/files';
import { addGoogleFonts, FontError, fontsSchema, type FontSpec } from '@/lib/fonts';
import {
  artifactOf,
  createProject,
  getProject,
  getVersion,
  latestVersion,
  listProjects,
  listVersions,
  projectUrl,
  versionArtifacts,
  versionFiles,
  versionUrl,
} from '@/lib/projects';
import { renderAndStore } from '@/lib/render';
import * as s2v from '@/lib/s2v';
import { getObject, internalUrl, publicUrl } from '@/lib/storage';

const INSTRUCTIONS = `This server turns HTML slide decks into MP4 videos with the s2v tool and keeps every version.

Workflow for a chat:
1. Call get_guide once and read it: it explains what s2v can do and how to write a deck.
2. Call create_project ONCE at the start of the chat (this server cannot see your chat) and remember the project_id; pass it in every later call.
3. Write the deck: one HTML file plus any sub-decks, stylesheets and small assets (SVG logos, images). Do NOT send font files: name Google Fonts in the \`fonts\` input of lint_deck/render and link fonts/fonts.css. Use lint_deck while drafting, then render.
4. Every render sends the WHOLE deck again (all files except the Google Fonts, which the server adds) and becomes a new version; nothing is overwritten.
5. render returns links (video, contact sheet, plan, project page) and the contact sheet image. Look at the sheet, show the user the links, and iterate. Use get_frames to inspect single frames.
6. In a new chat about an existing video, call list_projects and get_project to pick up the latest sources.`;

const PLATFORM_NOTE = `# s2v platform: how to use it from chat

This is the platform around the s2v tool. The guide below describes the tool itself. How you use it here:

- **One project per chat.** Call \`create_project\` once at the start of the chat and pass the returned \`project_id\` to every later call. You cannot see the chat, so keep the id yourself. To continue earlier work in a new chat, use \`list_projects\` and \`get_project\` (it returns the latest sources).
- **Send the whole deck every time.** The render service is stateless. \`render\` and \`lint_deck\` take every file of the deck (the entry HTML, sub-decks, stylesheets, images) on each call. Text files go as \`encoding: "utf8"\`, binary files as \`"base64"\`. Paths are relative with forward slashes and are the paths the deck refers to. Small assets such as SVG logos can be sent as files.
- **Fonts: never send font files, name Google Fonts.** Pass \`fonts: [{ "family": "Montserrat", "weights": [200, 800] }]\` (weights default to 400 and 700; \`italic: true\` adds italics) to \`render\` and \`lint_deck\`. The server downloads and caches the TTFs and adds \`fonts/<Family>-<weight>.ttf\` and a generated \`fonts/fonts.css\` (one \`@font-face\` each) to the deck. In the deck link it: \`<link rel="stylesheet" href="fonts/fonts.css">\` (\`../fonts/fonts.css\` in sub-decks under \`subdecks/\`) and use \`font-family: "Montserrat", sans-serif\`. A file you send at the same path wins. An unknown family or weight is an error and nothing is rendered. Morph slides need embedded fonts, so always do this for text.
- **Always render through these tools.** Never run s2v or ffmpeg locally; \`lint_deck\` and \`render\` here are the way to check and produce the video.
- **Every render is a new version.** Sources, assets, plan, lint report, video and contact sheet are stored per version. A failed render is stored too, with its diagnostics.
- **Use the links.** Tool results contain bucket links to the video, the contact sheet and the plan, and a link to the project page in the web UI. Give the user the video link and the project page link, and describe what they will see.
- **Look at the result.** \`render\` returns the contact sheet as an image. Check it before claiming the video is good, and use \`get_frames\` for single frames when something looks off.
- **Fix errors, read warnings.** Errors stop the render. Warnings (fonts not embedded, overflow, ...) are worth fixing.

---

`;

type Content = CallToolResult['content'];

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] });
const fail = (t: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text: t }] });

function formatDiagnostics(ds: Diagnostic[]): string {
  if (ds.length === 0) return '(none)';
  return ds
    .map((d) => `- ${d.level} [${d.code}]${d.slide ? ` slide ${d.slide}` : ''}: ${d.message}`)
    .join('\n');
}

const fileSchema = z.object({
  path: z
    .string()
    .describe('Relative path with forward slashes, no "..", exactly as the deck refers to it, e.g. "deck.html", "subdecks/pulse.html", "logo.svg".'),
  content: z.string().describe('File content: text as is, or base64 for binary files.'),
  encoding: z
    .enum(['utf8', 'base64'])
    .default('utf8')
    .describe('"utf8" for text (HTML, CSS, SVG, JSON), "base64" for binary files (images). Do not send fonts: use the fonts input.'),
});

const optionsSchema = z
  .object({
    fps: z.number().int().optional().describe('Frame rate override: 24, 25, 30 or 60.'),
    size: z.string().optional().describe('Canvas override like "1920x1080".'),
    hold: z.number().optional().describe('Default hold in seconds for slides without data-duration.'),
    transition: z.string().optional().describe('Default transition for slides without data-transition, e.g. "fade 0.5".'),
  })
  .optional()
  .describe('Command-line style defaults. Usually omit: put everything in the deck.');

type FileInput = z.infer<typeof fileSchema>;

/** Check the files the model sent. Returns an error message or null. */
function checkDeck(entry: string, files: FileInput[]): string | null {
  if (files.length === 0) return 'files is empty: send every file of the deck.';
  const seen = new Set<string>();
  for (const f of files) {
    const p = pathProblem(f.path);
    if (p) return `bad path "${f.path}": ${p}`;
    if (seen.has(f.path)) return `duplicate path "${f.path}"`;
    seen.add(f.path);
    if (f.encoding === 'base64' && !/^[A-Za-z0-9+/=\s]*$/.test(f.content)) {
      return `"${f.path}" is marked base64 but its content is not valid base64`;
    }
  }
  if (!seen.has(entry)) return `entry "${entry}" is not among the files you sent (${[...seen].slice(0, 8).join(', ')}).`;
  return null;
}

/** Add the Google Fonts the model asked for; the model's own files win. A bad family or weight is a tool error. */
async function withGoogleFonts(
  files: FileInput[],
  fonts: FontSpec[] | undefined,
): Promise<{ files: FileInput[] } | { error: string }> {
  try {
    const r = await addGoogleFonts(files, fonts);
    return { files: r.files as FileInput[] };
  } catch (e) {
    if (e instanceof FontError) return { error: `fonts: ${e.message} Nothing was rendered.` };
    throw e;
  }
}

async function unknownProject(id: string): Promise<CallToolResult | null> {
  const p = await getProject(id);
  if (p) return null;
  return fail(
    `Unknown project_id "${id}". Call list_projects to see the existing ones, or create_project to start a new one.`,
  );
}

function describeVersion(v: Version, projectId: string): string {
  const parts = [`v${v.number} ${v.status}`];
  if (v.result) parts.push(`${v.result.frames} frames, ${v.result.seconds}s`);
  if (v.note) parts.push(`"${v.note}"`);
  parts.push(versionUrl(projectId, v.number));
  return parts.join(' · ');
}

const MAX_INLINE = 200_000;

export function createMcpServer(): McpServer {
  const server = new McpServer({ name: 's2v-platform', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  // ---------------------------------------------------------------- guide
  const loadGuide = async () => PLATFORM_NOTE + (await s2v.guide());

  server.registerResource(
    'guide',
    's2v://guide',
    {
      title: 's2v guide',
      description: 'What the s2v tool does and how to write a deck, with a note on how to use this platform.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: await loadGuide() }] }),
  );

  server.registerTool(
    'get_guide',
    {
      title: 'Get the s2v guide',
      description:
        'Read this FIRST, once per chat. Returns the guide to s2v (the tool that turns an HTML deck into an MP4): the deck format, transitions, morph, sub-decks, media, fonts and limits, preceded by a short note on how to use this platform (one project per chat, send the whole deck every time, use the links you get back).',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return text(await loadGuide());
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
  );

  // ------------------------------------------------------------- projects
  server.registerTool(
    'create_project',
    {
      title: 'Create a project',
      description:
        'Call ONCE at the start of a chat about a new video. A project holds all versions of one video; this server cannot see your chat, so remember the returned project_id and pass it to lint_deck, render, get_frames and get_project for the rest of the chat. Do not create a second project for the same chat, and do not create one when continuing an existing video (use list_projects / get_project). Returns the id and a link to the project page in the web UI (give it to the user).',
      inputSchema: { title: z.string().min(1).max(200).describe('Short human title of the video, e.g. "Q3 revenue explainer".') },
    },
    async ({ title }) => {
      const p = await createProject(title.trim());
      return text(
        `Created project "${p.title}"\nproject_id: ${p.id}\nproject page: ${projectUrl(p.id)}\n\nPass this project_id in every later call of this chat.`,
      );
    },
  );

  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description:
        'List existing projects, newest activity first, with their id, title, number of versions and latest status. Use it when the user wants to continue an earlier video in a new chat; then call get_project to load its latest sources.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const ps = await listProjects();
      if (ps.length === 0) return text('No projects yet. Call create_project to start one.');
      return text(
        ps
          .map(
            (p) =>
              `- ${p.id} · "${p.title}" · ${p.versionCount} version${p.versionCount === 1 ? '' : 's'}${
                p.latestStatus ? ` (latest v${p.latestNumber} ${p.latestStatus})` : ''
              } · updated ${p.updatedAt.toISOString()} · ${projectUrl(p.id)}`,
          )
          .join('\n'),
      );
    },
  );

  server.registerTool(
    'get_project',
    {
      title: 'Get a project',
      description:
        'Show a project: its versions (status, note, links) and the files of one version (default: the latest). Text sources (the deck HTML, sub-decks, CSS) come back inline so you can continue editing them in a new chat; binary assets (fonts, images) come back as links only. To re-render after editing, send ALL files again with render, including the images (download them from the links if you need their bytes). Do not resend fonts/*: pass the same families in `fonts` again.',
      inputSchema: {
        project_id: z.string().describe('Id from create_project or list_projects.'),
        version: z.number().int().positive().optional().describe('Version number whose files to show. Default: the latest.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project_id, version }) => {
      const p = await getProject(project_id);
      if (!p) return (await unknownProject(project_id))!;
      const vs = await listVersions(project_id);
      const lines: string[] = [
        `# ${p.title}`,
        `project_id: ${p.id}`,
        `project page: ${projectUrl(p.id)}`,
        p.chatUrl ? `chat: ${p.chatUrl}` : '',
        '',
        `## Versions (${vs.length})`,
        ...(vs.length ? vs.map((v) => `- ${describeVersion(v, p.id)}`) : ['(none yet)']),
      ];
      const target = version ? vs.find((v) => v.number === version) : vs[0];
      if (version && !target) return fail(`Project ${project_id} has no version ${version}.`);
      const content: Content = [];
      if (target) {
        const [fs, arts] = await Promise.all([versionFiles(target.id), versionArtifacts(target.id)]);
        lines.push('', `## Version ${target.number} (${target.status}), entry: ${target.entry}`);
        if (target.note) lines.push(`note: ${target.note}`);
        if (target.options) lines.push(`options: ${JSON.stringify(target.options)}`);
        if (target.result) lines.push(`result: ${target.result.verified} · rendered in ${target.result.renderSeconds}s`);
        if (target.error) lines.push(`error: ${target.error}`);
        if (target.lint?.diagnostics.length) lines.push('', 'diagnostics:', formatDiagnostics(target.lint.diagnostics));
        if (arts.length) lines.push('', 'outputs:', ...arts.map((a) => `- ${a.kind}: ${publicUrl(a.key)}`));
        lines.push('', '## Sources');
        const sources = fs.filter((f) => f.kind === 'source');
        const assets = fs.filter((f) => f.kind === 'asset');
        for (const f of sources) {
          if (f.size > MAX_INLINE) {
            lines.push(`### ${f.path} (${f.size} bytes, too large to inline) ${publicUrl(f.key)}`);
            continue;
          }
          const body = (await getObject(f.key)).toString('utf8');
          const fence = body.includes('```') ? '~~~~' : '```';
          lines.push(`### ${f.path}`, `${fence}${f.path.split('.').pop() ?? ''}`, body, fence);
        }
        lines.push('', '## Assets (binary, links only)');
        lines.push(...(assets.length ? assets.map((f) => `- ${f.path} (${f.contentType}, ${f.size} bytes): ${publicUrl(f.key)}`) : ['(none)']));
      }
      content.push({ type: 'text', text: lines.filter((l) => l !== undefined).join('\n') });
      return { content };
    },
  );

  // ----------------------------------------------------------------- lint
  server.registerTool(
    'lint_deck',
    {
      title: 'Lint a deck',
      description:
        'Check a deck without rendering or storing anything (fast, a few seconds). Returns the diagnostics: errors stop a render, warnings are worth fixing. Send ALL files of the deck (entry HTML, sub-decks, stylesheets, small assets) but NOT font files: name Google Fonts in `fonts` and link fonts/fonts.css, exactly as for render. Use it while drafting; call render when it is clean.',
      inputSchema: {
        project_id: z.string().describe('Id from create_project (checked, but nothing is stored).'),
        entry: z.string().describe('Path of the main deck among files, e.g. "deck.html".'),
        files: z.array(fileSchema).describe('Every file of the deck except Google Fonts (those come from `fonts`).'),
        fonts: fontsSchema,
        options: optionsSchema,
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project_id, entry, files: sent, fonts, options }) => {
      const unknown = await unknownProject(project_id);
      if (unknown) return unknown;
      const withFonts = await withGoogleFonts(sent, fonts);
      if ('error' in withFonts) return fail(withFonts.error);
      const files = withFonts.files;
      const bad = checkDeck(entry, files);
      if (bad) return fail(bad);
      try {
        const r = await s2v.lintDeck({ entry, files, options });
        return {
          isError: false,
          content: [
            {
              type: 'text',
              text: `${r.errors} error${r.errors === 1 ? '' : 's'}, ${r.warnings} warning${r.warnings === 1 ? '' : 's'}${
                r.errors ? ' (the deck would not render)' : ''
              }\n\n${formatDiagnostics(r.diagnostics)}${r.report ? `\n\n${r.report}` : ''}`,
            },
          ],
        };
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
  );

  // --------------------------------------------------------------- render
  server.registerTool(
    'render',
    {
      title: 'Render a deck',
      description:
        'Render the deck to an MP4 and store it as a NEW version of the project (nothing is overwritten). Send ALL files of the deck every time: entry HTML, sub-decks, stylesheets and small assets such as SVG logos. Do NOT send font files: name Google Fonts in `fonts` (e.g. [{"family":"Montserrat","weights":[200,800]}]); the server downloads and caches them and adds fonts/<Family>-<weight>.ttf plus fonts/fonts.css, which the deck links with <link rel="stylesheet" href="fonts/fonts.css"> ("../fonts/fonts.css" in subdecks/). A file you send at the same path wins. Always render through this tool, never with local commands. Takes from seconds to several minutes. Returns the version number, the verify line, warnings, links to the video, contact sheet, plan and project page, plus the contact sheet as an image: look at it, then give the user the video and project links. If the deck has errors (or the render fails) the version is stored as failed and the diagnostics are returned; fix them and render again.',
      inputSchema: {
        project_id: z.string().describe('Id from create_project; the same for the whole chat.'),
        entry: z.string().describe('Path of the main deck among files, e.g. "deck.html".'),
        files: z.array(fileSchema).describe('Every file of the deck except Google Fonts (those come from `fonts`): text as utf8, images as base64.'),
        fonts: fontsSchema,
        note: z.string().max(500).optional().describe('One line saying what changed in this version, e.g. "slower morph, bigger title".'),
        options: optionsSchema,
      },
    },
    async ({ project_id, entry, files: sent, fonts, note, options }) => {
      const unknown = await unknownProject(project_id);
      if (unknown) return unknown;
      const withFonts = await withGoogleFonts(sent, fonts);
      if ('error' in withFonts) return fail(withFonts.error);
      const files = withFonts.files;
      const bad = checkDeck(entry, files);
      if (bad) return fail(bad);
      const r = await renderAndStore({ projectId: project_id, entry, files, note, options });
      const v = r.version;
      const head = `project_id: ${project_id}\nversion: ${v.number}\nproject page: ${projectUrl(project_id)}\nthis version: ${versionUrl(project_id, v.number)}`;
      if (!r.outcome.ok) {
        const o = r.outcome;
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Render FAILED at stage "${o.stage}" (stored as version ${v.number}, status failed).\n${o.message}\n\n${head}\n\nDiagnostics:\n${formatDiagnostics(o.diagnostics)}${o.report ? `\n\n${o.report}` : ''}\n\nFix the problem and call render again (it becomes version ${v.number + 1}).`,
            },
          ],
        };
      }
      const o = r.outcome;
      const warnings = o.diagnostics.filter((d) => d.level === 'warning');
      const content: Content = [
        {
          type: 'text',
          text: [
            `Rendered version ${v.number}.`,
            o.verified,
            `${o.width}×${o.height}, ${o.fps} fps, ${o.frames} frames, ${o.seconds}s; rendered in ${o.renderSeconds}s`,
            o.versions,
            '',
            head,
            '',
            'Links:',
            `- video: ${r.links.video}`,
            `- contact sheet: ${r.links.sheet}`,
            `- plan: ${r.links.plan}`,
            ...(r.links.measurements ? [`- measurements: ${r.links.measurements}`] : []),
            '',
            `Warnings (${warnings.length}):`,
            formatDiagnostics(warnings),
            '',
            'The contact sheet follows as an image. Check it, then share the video and project links with the user.',
          ].join('\n'),
        },
      ];
      if (r.sheetPng) content.push({ type: 'image', data: r.sheetPng.toString('base64'), mimeType: 'image/png' });
      return { content };
    },
  );

  // --------------------------------------------------------------- frames
  server.registerTool(
    'get_frames',
    {
      title: 'Get frames of a rendered video',
      description:
        'Look at specific frames of a rendered version as images (up to 32 per call). Give frame numbers (0-based) or times in seconds. Use it to check a transition, a morph or small text that the contact sheet cannot show. Set width (e.g. 960) to keep the images small.',
      inputSchema: {
        project_id: z.string().describe('Id of the project.'),
        version: z.number().int().positive().optional().describe('Version number. Default: the latest rendered version.'),
        frames: z.array(z.number().int().min(0)).max(32).optional().describe('0-based frame numbers.'),
        times: z.array(z.number().min(0)).max(32).optional().describe('Times in seconds.'),
        width: z.number().int().min(16).max(4096).optional().describe('Scale each frame to this width in px (default: full size).'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project_id, version, frames, times, width }) => {
      const unknown = await unknownProject(project_id);
      if (unknown) return unknown;
      if (!frames?.length && !times?.length) return fail('Give frames and/or times.');
      if ((frames?.length ?? 0) + (times?.length ?? 0) > 32) return fail('At most 32 frames per call.');
      const v = version ? await getVersion(project_id, version) : await latestVersion(project_id, true);
      if (!v) return fail(version ? `Project ${project_id} has no version ${version}.` : `Project ${project_id} has no rendered version yet.`);
      const video = await artifactOf(v.id, 'video');
      if (!video) return fail(`Version ${v.number} has no video (status ${v.status}).`);
      try {
        const imgs = await s2v.frames({ videoUrl: internalUrl(video.key), frames, times, width });
        const content: Content = [
          { type: 'text', text: `${imgs.length} frame${imgs.length === 1 ? '' : 's'} of version ${v.number}: ${imgs.map((i) => `#${i.frame} (${i.time.toFixed(2)}s)`).join(', ')}` },
        ];
        for (const i of imgs) {
          content.push({ type: 'text', text: `frame ${i.frame} at ${i.time.toFixed(2)}s` });
          content.push({ type: 'image', data: i.png, mimeType: 'image/png' });
        }
        return { content };
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
  );

  return server;
}
