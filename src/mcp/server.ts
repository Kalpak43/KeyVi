import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import sharp from 'sharp';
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
import { renderAndStore, type RenderReport } from '@/lib/render';
import { annotationImages, describeAnnotations, spanLegend } from '@/lib/studio/annotations';
import { pendingMcpRequests, resolveRequests } from '@/lib/studio/messages';
import { buildContactSheet, SheetError, sheetLegend } from '@/lib/studio/sheet';
import { loadPlan } from '@/lib/studio/timeline';
import { listUploads } from '@/lib/studio/uploads';
import { Workspace } from '@/lib/studio/workspace';
import * as s2v from '@/lib/s2v';
import { getObject, internalUrl, publicUrl } from '@/lib/storage';

const INSTRUCTIONS = `This server turns HTML slide decks into MP4 videos with the s2v tool and keeps every version.

Workflow for a chat:
1. Call get_guide once and read it: it explains what s2v can do and how to write a deck.
2. Call create_project ONCE at the start of the chat (this server cannot see your chat) and remember the project_id; pass it in every later call.
3. Write the deck: one HTML file plus any sub-decks, stylesheets and small assets (SVG logos, images). Do NOT send font files: name Google Fonts in the \`fonts\` input of lint_deck/render and link fonts/fonts.css. Use lint_deck while drafting, then render.
4. Every render sends the WHOLE deck again (all files except the Google Fonts, which the server adds) and becomes a new version; nothing is overwritten.
5. render returns links (video, contact sheet, plan, project page) and the contact sheet image. Look at the sheet, show the user the links, and iterate. Use get_frames to inspect single frames.
6. In a new chat about an existing video, call list_projects and get_project to pick up the latest sources.
7. For a small fix to an existing version, use patch_render (edits to a few files) instead of resending the whole deck.
8. The user's own assets (uploaded in the web editor) are in the project's uploads: get_project lists them, and render, lint_deck and patch_render add them automatically at their assets/... paths.
9. LOOK at the video before and after editing: call get_contact_sheet (one labelled tile per keyframe by default; mode "range" zooms into a transition frame by frame) before changing an existing project, and check every render's sheet against what was asked.
10. The user may leave precise edit requests in the web editor (text plus marked frames and regions). Call list_edit_requests when they say so or when continuing a project, apply them, and pass the request ids in resolves_requests of render or patch_render.`;

const PLATFORM_NOTE = `# s2v platform: how to use it from chat

This is the platform around the s2v tool. The guide below describes the tool itself. How you use it here:

- **One project per chat.** Call \`create_project\` once at the start of the chat and pass the returned \`project_id\` to every later call. You cannot see the chat, so keep the id yourself. To continue earlier work in a new chat, use \`list_projects\` and \`get_project\` (it returns the latest sources).
- **Send the whole deck every time.** The render service is stateless. \`render\` and \`lint_deck\` take every file of the deck (the entry HTML, sub-decks, stylesheets, images) on each call. Text files go as \`encoding: "utf8"\`, binary files as \`"base64"\`. Paths are relative with forward slashes and are the paths the deck refers to. Small assets such as SVG logos can be sent as files.
- **Fonts: never send font files, name Google Fonts.** Pass \`fonts: [{ "family": "Montserrat", "weights": [200, 800] }]\` (weights default to 400 and 700; \`italic: true\` adds italics) to \`render\` and \`lint_deck\`. The server downloads and caches the TTFs and adds \`fonts/<Family>-<weight>.ttf\` and a generated \`fonts/fonts.css\` (one \`@font-face\` each) to the deck. In the deck link it: \`<link rel="stylesheet" href="fonts/fonts.css">\` (\`../fonts/fonts.css\` in sub-decks under \`subdecks/\`) and use \`font-family: "Montserrat", sans-serif\`. A file you send at the same path wins. An unknown family or weight is an error and nothing is rendered. Morph slides need embedded fonts, so always do this for text.
- **Small fixes: \`patch_render\`.** To change an existing version, call \`patch_render\` with a few \`changes\` (an \`edits\` list of exact string replacements for a file, new \`content\` for a file, or \`delete\`) on top of a stored version (default: the latest that has files) instead of resending the whole deck. If an edit does not match, you get a clear error naming the file and nothing is rendered.
- **User uploads.** The user can attach images and other assets in the web editor. \`get_project\` lists them (path, size, link); \`render\`, \`lint_deck\` and \`patch_render\` include them automatically at their \`assets/...\` paths, so reference them as \`assets/<name>\` and do not resend them. A file you send at the same path wins.
- **Edit requests from the web editor.** The user may select a frame (or drag a rectangle on it) in the web editor and write what to change. Those requests wait for you: call \`list_edit_requests\` when the user says so or when continuing a project. Each request comes with the frame, time, slide, region in canvas px and the frame image with the region outlined. Find the matching elements in the deck source, apply the change (usually with \`patch_render\`) and pass the request ids in \`resolves_requests\` so they are marked done.
- **Always render through these tools.** Never run s2v or ffmpeg locally; \`lint_deck\` and \`render\` here are the way to check and produce the video.
- **Every render is a new version.** Sources, assets, plan, lint report, video and contact sheet are stored per version. A failed render is stored too, with its diagnostics.
- **Use the links.** Tool results contain bucket links to the video, the contact sheet and the plan, and a link to the project page in the web UI. Give the user the video link and the project page link, and describe what they will see.
- **Look at the video, before and after.** Before editing an existing project, call \`get_contact_sheet\` to see the current video (one labelled tile per keyframe and transition); \`list_edit_requests\` also includes it. \`render\` returns its contact sheet as an image: check it against what was asked before claiming the video is good. Use \`get_contact_sheet\` with \`mode: "range"\` to inspect one transition or hold frame by frame, then \`get_frames\` for full-size single frames.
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

/** The project's uploads, added to the files the model sent (a file at the same path wins). */
async function withUploads(projectId: string, files: FileInput[]): Promise<{ files: FileInput[]; added: string[] }> {
  const ups = await listUploads(projectId);
  const have = new Set(files.map((f) => f.path));
  const extra: FileInput[] = [];
  for (const u of ups) {
    if (have.has(u.path)) continue;
    extra.push({ path: u.path, content: (await getObject(u.key)).toString('base64'), encoding: 'base64' });
  }
  return { files: [...files, ...extra], added: extra.map((f) => f.path) };
}

const resolvesSchema = z
  .array(z.number().int().positive())
  .max(50)
  .optional()
  .describe('Ids of edit requests (from list_edit_requests) that this render fulfils. They are marked done with the new version number once the render succeeds.');

/** The text/image result of a render, shared by render and patch_render. */
async function renderResultContent(projectId: string, r: RenderReport, resolves?: number[]): Promise<CallToolResult> {
  const v = r.version;
  const head = `project_id: ${projectId}\nversion: ${v.number}\nproject page: ${projectUrl(projectId)}\nthis version: ${versionUrl(projectId, v.number)}`;
  if (!r.outcome.ok) {
    const o = r.outcome;
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `Render FAILED at stage "${o.stage}" (stored as version ${v.number}, status failed).\n${o.message}\n\n${head}\n\nDiagnostics:\n${formatDiagnostics(o.diagnostics)}${o.report ? `\n\n${o.report}` : ''}\n\nFix the problem and call render again (it becomes version ${v.number + 1}).${resolves?.length ? ' The edit requests you listed stay pending.' : ''}`,
        },
      ],
    };
  }
  const o = r.outcome;
  const warnings = o.diagnostics.filter((d) => d.level === 'warning');
  const resolved = resolves?.length ? await resolveRequests(projectId, resolves, v.number) : [];
  const ignored = (resolves ?? []).filter((id) => !resolved.includes(id));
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
        ...(resolved.length ? ['', `Marked done: edit request${resolved.length === 1 ? '' : 's'} ${resolved.join(', ')} (now version ${v.number}).`] : []),
        ...(ignored.length ? [`Not pending / unknown (ignored): ${ignored.join(', ')}.`] : []),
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
}

const ann = (title: string, extra: Partial<{ readOnlyHint: boolean; idempotentHint: boolean; destructiveHint: boolean; openWorldHint: boolean }> = {}) => ({
  title,
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
  ...extra,
});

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
      annotations: ann('Get the s2v guide', { readOnlyHint: true, idempotentHint: true, openWorldHint: true }),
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
      annotations: ann('Create a project'),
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
      annotations: ann('List projects', { readOnlyHint: true, idempotentHint: true }),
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
      annotations: ann('Get a project', { readOnlyHint: true, idempotentHint: true }),
    },
    async ({ project_id, version }) => {
      const p = await getProject(project_id);
      if (!p) return (await unknownProject(project_id))!;
      const [vs, ups, pending] = await Promise.all([listVersions(project_id), listUploads(project_id), pendingMcpRequests(project_id)]);
      const lines: string[] = [
        `# ${p.title}`,
        `project_id: ${p.id}`,
        `project page: ${projectUrl(p.id)}`,
        p.chatUrl ? `chat: ${p.chatUrl}` : '',
        '',
        pending.length
          ? `PENDING EDIT REQUESTS from the web editor: ${pending.length} (ids ${pending.map((m) => m.id).join(', ')}). Call list_edit_requests to read them.`
          : 'Pending edit requests from the web editor: none.',
        p.origin === 'studio' ? 'origin: started in the web editor (Studio)' : '',
        '',
        `## User uploads (${ups.length}): added automatically at these paths by render, lint_deck and patch_render`,
        ...(ups.length ? ups.map((u) => `- ${u.path} (${u.contentType}, ${u.size} bytes): ${publicUrl(u.key)}`) : ['(none)']),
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
      annotations: ann('Lint a deck', { readOnlyHint: true, idempotentHint: true }),
    },
    async ({ project_id, entry, files: sent, fonts, options }) => {
      const unknown = await unknownProject(project_id);
      if (unknown) return unknown;
      const withFonts = await withGoogleFonts(sent, fonts);
      if ('error' in withFonts) return fail(withFonts.error);
      const files = (await withUploads(project_id, withFonts.files)).files;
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
        'Render the deck to an MP4 and store it as a NEW version of the project (nothing is overwritten). Send ALL files of the deck every time: entry HTML, sub-decks, stylesheets and small assets such as SVG logos. Do NOT send font files: name Google Fonts in `fonts` (e.g. [{"family":"Montserrat","weights":[200,800]}]); the server downloads and caches them and adds fonts/<Family>-<weight>.ttf plus fonts/fonts.css, which the deck links with <link rel="stylesheet" href="fonts/fonts.css"> ("../fonts/fonts.css" in subdecks/). A file you send at the same path wins. The user\'s uploads (see get_project) are added automatically at their assets/... paths. Always render through this tool, never with local commands. Takes from seconds to several minutes. Returns the version number, the verify line, warnings, links to the video, contact sheet, plan and project page, plus the contact sheet as an image: look at it, then give the user the video and project links. If the deck has errors (or the render fails) the version is stored as failed and the diagnostics are returned; fix them and render again.',
      inputSchema: {
        project_id: z.string().describe('Id from create_project; the same for the whole chat.'),
        entry: z.string().describe('Path of the main deck among files, e.g. "deck.html".'),
        files: z.array(fileSchema).describe('Every file of the deck except Google Fonts (those come from `fonts`): text as utf8, images as base64.'),
        fonts: fontsSchema,
        note: z.string().max(500).optional().describe('One line saying what changed in this version, e.g. "slower morph, bigger title".'),
        options: optionsSchema,
        resolves_requests: resolvesSchema,
      },
      annotations: ann('Render a deck'),
    },
    async ({ project_id, entry, files: sent, fonts, note, options, resolves_requests }) => {
      const unknown = await unknownProject(project_id);
      if (unknown) return unknown;
      const withFonts = await withGoogleFonts(sent, fonts);
      if ('error' in withFonts) return fail(withFonts.error);
      const files = (await withUploads(project_id, withFonts.files)).files;
      const bad = checkDeck(entry, files);
      if (bad) return fail(bad);
      const r = await renderAndStore({ projectId: project_id, entry, files, note, options });
      return renderResultContent(project_id, r, resolves_requests);
    },
  );

  // --------------------------------------------------------- patch_render
  const changeSchema = z.object({
    path: z.string().describe('Relative path of the file to change, exactly as in the deck (see get_project).'),
    content: z.string().optional().describe('New full content of the file (creates or replaces it). Use edits instead for small changes.'),
    encoding: z.enum(['utf8', 'base64']).default('utf8').describe('Encoding of `content`: "utf8" for text, "base64" for binary files.'),
    edits: z
      .array(
        z.object({
          old_string: z.string().describe('Exact text to replace; must occur exactly once unless replace_all.'),
          new_string: z.string(),
          replace_all: z.boolean().optional(),
        }),
      )
      .optional()
      .describe('Exact string replacements applied in order to the existing text file.'),
    delete: z.boolean().optional().describe('true: remove the file.'),
  });

  server.registerTool(
    'patch_render',
    {
      title: 'Patch a version and render',
      description:
        'Make a small change without resending the deck: take a stored version (default: the latest that has files), apply `changes` (per file: `edits` = exact string replacements, or `content` = new full content, or `delete`), and render the result as a NEW version. The user\'s uploads are added automatically at their assets/... paths, and fonts work as in render (name every Google Font the deck uses in `fonts`; fonts/ files of the base version are kept). If an edit does not match exactly (or matches several times) you get an error naming the file and nothing is rendered. Pass `resolves_requests` with the ids from list_edit_requests that this render fulfils. Returns the same links, verify line and contact sheet as render.',
      inputSchema: {
        project_id: z.string().describe('Id of the project.'),
        base_version: z.number().int().positive().optional().describe('Version whose files to start from. Default: the latest version that has files.'),
        changes: z.array(changeSchema).min(1).max(100).describe('The changes to apply to the base files.'),
        fonts: fontsSchema,
        note: z.string().max(500).optional().describe('One line saying what changed in this version.'),
        entry: z.string().optional().describe('Entry HTML path. Default: the base version\'s entry.'),
        resolves_requests: resolvesSchema,
      },
      annotations: ann('Patch a version and render'),
    },
    async ({ project_id, base_version, changes, fonts, note, entry, resolves_requests }) => {
      const unknown = await unknownProject(project_id);
      if (unknown) return unknown;
      if (base_version && !(await getVersion(project_id, base_version))) return fail(`Project ${project_id} has no version ${base_version}.`);
      const ws = await Workspace.create(project_id, base_version);
      if (ws.baseVersion === null) return fail('This project has no stored files yet: use render with the full deck first.');
      const seen = new Set<string>();
      for (const c of changes) {
        const prob = pathProblem(c.path);
        if (prob) return fail(`bad path "${c.path}": ${prob}`);
        if (seen.has(c.path)) return fail(`path "${c.path}" appears twice in changes: merge them into one change.`);
        seen.add(c.path);
        const modes = [c.content !== undefined, Boolean(c.edits?.length), Boolean(c.delete)].filter(Boolean).length;
        if (modes !== 1) return fail(`change for "${c.path}" must have exactly one of content, edits, delete.`);
      }
      try {
        for (const c of changes) {
          if (c.delete) {
            if (!ws.has(c.path)) return fail(`cannot delete "${c.path}": no such file in version ${ws.baseVersion}.`);
            ws.deleteAny(c.path);
          } else if (c.content !== undefined) {
            if (c.encoding === 'base64') {
              if (!/^[A-Za-z0-9+/=\s]*$/.test(c.content)) return fail(`"${c.path}" is marked base64 but its content is not valid base64`);
              ws.putBytes(c.path, Buffer.from(c.content, 'base64'));
            } else ws.setText(c.path, c.content);
          } else {
            if (!ws.has(c.path)) return fail(`cannot edit "${c.path}": no such file in version ${ws.baseVersion}. Use content to create it.`);
            if (!ws.isText(c.path)) return fail(`cannot edit "${c.path}": it is not a text file; send new content instead.`);
            let i = 0;
            for (const e of c.edits!) {
              i++;
              try {
                await ws.edit(c.path, e.old_string, e.new_string, e.replace_all, true);
              } catch (err) {
                return fail(`edit ${i} of ${c.edits!.length} in "${c.path}" failed: ${err instanceof Error ? err.message : String(err)} Nothing was rendered.`);
              }
            }
          }
        }
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
      if (entry) ws.entry = entry;
      if (!ws.has(ws.entry)) return fail(`entry "${ws.entry}" does not exist after the changes.`);
      let files: FileInput[];
      try {
        const base = await ws.deckFiles((p) => Boolean(fonts?.length) && p === 'fonts/fonts.css');
        files = (await addGoogleFonts(base, fonts)).files as FileInput[];
      } catch (e) {
        if (e instanceof FontError) return fail(`fonts: ${e.message} Nothing was rendered.`);
        throw e;
      }
      const bad = checkDeck(ws.entry, files);
      if (bad) return fail(bad);
      const r = await renderAndStore({
        projectId: project_id,
        entry: ws.entry,
        files,
        note: note ?? `patch of v${ws.baseVersion}`,
      });
      return renderResultContent(project_id, r, resolves_requests);
    },
  );

  // ---------------------------------------------------- list_edit_requests
  server.registerTool(
    'list_edit_requests',
    {
      title: 'List edit requests from the web editor',
      description:
        'The user\'s pending edit requests for a project, written in the web editor and handed to a chat: each has an id, the request text, the version it is about, and its annotations (frame, time, slide, the region in canvas px) described in words, with the frame image where the region is outlined (and a crop of the region) as image content. An annotation can also be a SPAN of time (frames A–B, with the slides and transitions it covers): it comes with a contact sheet of the span, and the request may be about timing as much as content. Find the elements the regions point at in the deck source, apply the request (patch_render is usually best), and pass the ids in resolves_requests of render or patch_render so they are marked done. Call this when the user says they left requests, and when continuing a project.',
      inputSchema: { project_id: z.string().describe('Id of the project.') },
      annotations: ann('List edit requests', { readOnlyHint: true, idempotentHint: true }),
    },
    async ({ project_id }) => {
      const unknown = await unknownProject(project_id);
      if (unknown) return unknown;
      const pending = await pendingMcpRequests(project_id);
      if (!pending.length) return text('No pending edit requests for this project.');
      const content: Content = [
        { type: 'text', text: `${pending.length} pending edit request${pending.length === 1 ? '' : 's'} (ids ${pending.map((m) => m.id).join(', ')}). Pass the ids you fulfil in resolves_requests.` },
      ];
      for (const m of pending) {
        const descriptions = await describeAnnotations(project_id, m.annotations ?? []);
        content.push({
          type: 'text',
          text: `\n## Request ${m.id}${m.baseVersion ? ` (about version ${m.baseVersion})` : ''}\n${m.text}${m.annotations?.length ? `\n\nAnnotations (${m.annotations.length}): the region marks WHAT the user points at; find the matching element(s) in the source.` : ''}`,
        });
        if (m.baseVersion) {
          try {
            const sheet = await buildContactSheet({ projectId: project_id, version: m.baseVersion, mode: 'keyframes', width: 480 });
            content.push({ type: 'text', text: `The video this request is about (version ${m.baseVersion}, keyframes). ${sheetLegend(sheet, 4)}` });
            content.push({ type: 'image', data: sheet.png.toString('base64'), mimeType: 'image/png' });
          } catch (e) {
            content.push({ type: 'text', text: `(no contact sheet of version ${m.baseVersion}: ${e instanceof Error ? e.message : String(e)})` });
          }
        }
        let i = 0;
        for (const a of m.annotations ?? []) {
          i++;
          content.push({ type: 'text', text: `Annotation ${i} of request ${m.id}: ${descriptions[i - 1]}${a.toFrame != null ? `\nA span points at a stretch of time: the request may be about timing (data-duration, transition kind/length/ease, when elements enter or exit, morph delays) as much as content. Contact sheet of the span follows.\n${(await spanLegend(project_id, a)) ?? ''}` : ''}` });
          const imgs = await annotationImages(a);
          if (imgs.outlined) content.push({ type: 'image', data: imgs.outlined.toString('base64'), mimeType: 'image/png' });
          if (imgs.crop) {
            content.push({ type: 'text', text: `Crop of annotation ${i} (the marked region):` });
            content.push({ type: 'image', data: imgs.crop.toString('base64'), mimeType: 'image/png' });
          }
        }
      }
      return { content };
    },
  );

  // -------------------------------------------------------- contact sheet
  server.registerTool(
    'get_contact_sheet',
    {
      title: 'Look at the video as a contact sheet',
      description:
        'Look at the video before and after editing: ONE image with a grid of labelled frames (frame number, time, keyframe) plus a text legend. Default mode "keyframes": one tile per keyframe (middle of its hold) and one per transition (e.g. "K2→K3 morph"). Use mode "range" with from_frame/to_frame (and count, default 12, max 32) to inspect a transition or a hold frame by frame, or pass `frames` explicitly. Then use get_frames for full-size single frames. Works on rendered versions only (default: the latest).',
      inputSchema: {
        project_id: z.string().describe('Id of the project.'),
        version: z.number().int().positive().optional().describe('Version number. Default: the latest rendered version.'),
        mode: z.enum(['keyframes', 'range']).optional().describe('"keyframes" (default) or "range".'),
        from_frame: z.number().int().min(0).optional().describe('range mode: first frame (default 0).'),
        to_frame: z.number().int().min(0).optional().describe('range mode: last frame (default: the last frame of the video).'),
        count: z.number().int().min(1).max(32).optional().describe('range mode: number of frames, evenly spread (default 12).'),
        frames: z.array(z.number().int().min(0)).max(32).optional().describe('Explicit 0-based frame numbers; overrides mode.'),
        columns: z.number().int().min(1).max(8).optional().describe('Tiles per row (default 4).'),
        width: z.number().int().min(160).max(1280).optional().describe('Width of one tile in px (default 480).'),
      },
      annotations: ann('Look at the video as a contact sheet', { readOnlyHint: true, idempotentHint: true }),
    },
    async ({ project_id, version, mode, from_frame, to_frame, count, frames, columns, width }) => {
      const unknown = await unknownProject(project_id);
      if (unknown) return unknown;
      try {
        const sheet = await buildContactSheet({ projectId: project_id, version, mode, fromFrame: from_frame, toFrame: to_frame, count, frames, columns, width: width ?? 480 });
        return {
          content: [
            { type: 'text', text: sheetLegend(sheet, columns ?? 4) },
            { type: 'image', data: sheet.png.toString('base64'), mimeType: 'image/png' },
          ],
        };
      } catch (e) {
        if (e instanceof SheetError) return fail(e.message);
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
  );

  // --------------------------------------------------------------- frames
  server.registerTool(
    'get_frames',
    {
      title: 'Get frames of a rendered video',
      description:
        'Look at specific frames of a rendered version as images (up to 32 per call; for an overview use get_contact_sheet first). Give frame numbers (0-based) or times in seconds. Use it to check a transition, a morph or small text that the contact sheet cannot show. Set width (e.g. 960) to keep the images small.',
      inputSchema: {
        project_id: z.string().describe('Id of the project.'),
        version: z.number().int().positive().optional().describe('Version number. Default: the latest rendered version.'),
        frames: z.array(z.number().int().min(0)).max(32).optional().describe('0-based frame numbers.'),
        times: z.array(z.number().min(0)).max(32).optional().describe('Times in seconds.'),
        width: z.number().int().min(16).max(4096).optional().describe('Scale each frame to this width in px (default: full size).'),
        region: z
          .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.005).max(1), h: z.number().min(0.005).max(1) })
          .optional()
          .describe('Crop each frame to this rectangle, normalised 0..1 of the frame (x, y = top-left), e.g. to read small text. Applied after width scaling, so combine with a large width.'),
      },
      annotations: ann('Get frames of a rendered video', { readOnlyHint: true, idempotentHint: true }),
    },
    async ({ project_id, version, frames, times, width, region }) => {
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
          content.push({ type: 'text', text: `frame ${i.frame} at ${i.time.toFixed(2)}s${region ? ' (cropped)' : ''}` });
          let data = i.png;
          if (region) {
            const buf = Buffer.from(i.png, 'base64');
            const meta = await sharp(buf).metadata();
            const W = meta.width ?? 1;
            const H = meta.height ?? 1;
            const left = Math.min(W - 1, Math.floor(region.x * W));
            const top = Math.min(H - 1, Math.floor(region.y * H));
            data = (
              await sharp(buf)
                .extract({ left, top, width: Math.max(1, Math.min(W - left, Math.round(region.w * W))), height: Math.max(1, Math.min(H - top, Math.round(region.h * H))) })
                .png()
                .toBuffer()
            ).toString('base64');
          }
          content.push({ type: 'image', data, mimeType: 'image/png' });
        }
        return { content };
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
  );

  return server;
}
