import { z } from 'zod';
import { addGoogleFonts, FONTS_CSS_PATH, FontError, fontsSchema, mergeFonts, type FontSpec } from '../fonts';
import { isImage } from '../files';
import { artifactOf, getVersion, latestVersion } from '../projects';
import { renderAndStore } from '../render';
import * as s2v from '../s2v';
import { projectUrl, versionUrl } from '../projects';
import type { LlmTool } from './llm/types';
import type { RequestOptions } from './types';
import { extractFrames, loadPlan, videoKeyOf, type PlanLite } from './timeline';
import { publicUrl, putObject } from '../storage';
import type { Diagnostic, StoredAnnotation } from '@/db/schema';
import { summariseDiagnostics } from '../diagnostics';
import { GENERATOR_HELP, generatorReport, GeneratorError, runGenerator } from '../generator';
import { AudioError, listVoices, prepareAudio } from '../audio';
import { expandEffects } from '../effects';
import type { DeckFile } from '../s2v';
import { cropRegion } from './annotations';
import { buildContactSheet, sheetLegend, SheetError } from './sheet';
import type { Workspace } from './workspace';
import { MAX_DECK_WRITE, runSlideTool, SLIDE_TOOLS, slideIdsNote } from './slide-tools';
import { motionCheck } from './slides';
import { layoutCheck, layoutText, parseMeasurements } from './layout-check';
import type { ReviewSubject } from './review';

export type ToolPart = { type: 'text'; text: string } | { type: 'image'; mediaType: string; data: string };
export interface ToolOutcome {
  parts: ToolPart[];
  isError: boolean;
  /** short line for the activity feed */
  detail?: string;
  /** set by render */
  version?: { number: number; status: 'rendered' | 'failed' };
  /** public URL of a contact sheet image in the result (render, contact_sheet) */
  imageUrl?: string;
  /** a new output to review (a rendered version, or a storyboard draft): the agent loop hands it to the reviewer */
  review?: ReviewSubject;
}

export interface ToolContext {
  projectId: string;
  ws: Workspace;
  signal: AbortSignal;
  /** the annotations of the request being worked on (render shows their frames again after the change) */
  annotations?: StoredAnnotation[] | null;
  /** the request's toggles: with narration or sound off, the deck's voice or music and effects are removed before rendering */
  options?: RequestOptions;
  /** a storyboard draft: generate builds silently, renders a small preview (no version) and hands one frame per beat to onFrames */
  draft?: { beats: number; labels?: string[]; prefix: string; onFrames: (frames: (string | null)[], note: string) => Promise<void> };
  /** the user's request text (the layout check compares the canvas with what it asks for) */
  request?: string;
}

const fontsInput = {
  type: 'array',
  description:
    'Google Fonts to embed, e.g. [{"family":"Montserrat","weights":[400,800]}] (weights default [400,700]; italic:true adds italics). List EVERY family the deck uses on each call. The server adds fonts/<Family>-<weight>.ttf and a generated fonts/fonts.css, which the deck must link (<link rel="stylesheet" href="fonts/fonts.css">; "../fonts/fonts.css" in subdecks/). Never write font files yourself.',
  items: {
    type: 'object',
    properties: {
      family: { type: 'string' },
      weights: { type: 'array', items: { type: 'integer' } },
      italic: { type: 'boolean' },
    },
    required: ['family'],
  },
};

export const TOOLS: LlmTool[] = [
  {
    name: 'list_files',
    description: 'List every file of the workspace (deck sources, sub-decks, styles, fonts, user uploads under assets/) with its size.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'read_file',
    description: 'Read a text file of the workspace (long files are returned in full up to ~120k characters; use offset/limit in lines for more). Image files are returned as an image.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        offset: { type: 'integer', description: '1-based first line (default 1)' },
        limit: { type: 'integer', description: 'number of lines (default: all)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: `Create or fully replace a text file (HTML, CSS, SVG, JSON...). A deck or sub-deck file may be at most ${MAX_DECK_WRITE} characters here: write its head and first slide, then use the slides tool. For small changes to other files use edit_file.`,
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
  },
  {
    name: 'edit_file',
    description: 'Replace an exact string in a text file. old_string must match exactly once (include enough context), unless replace_all is true. Prefer this for change requests: it leaves everything else untouched.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        old_string: { type: 'string' },
        new_string: { type: 'string' },
        replace_all: { type: 'boolean' },
      },
      required: ['path', 'old_string', 'new_string'],
    },
  },
  ...SLIDE_TOOLS,
  {
    name: 'delete_file',
    description: 'Delete a file from the workspace (not possible for user uploads).',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'render',
    description:
      'Render the workspace as it is to an MP4 and store it as a NEW version (takes seconds to minutes). Returns the verify line, warnings grouped by code and the contact sheet as an image: LOOK at it. On failure returns the diagnostics. Unrendered edits are lost, so always finish with a successful render. If the deck comes from a generator and you changed the generator, use generate instead.',
    inputSchema: {
      type: 'object',
      properties: {
        note: { type: 'string', description: 'One line saying what this version changes.' },
        fonts: fontsInput,
        entry: { type: 'string', description: 'Entry HTML file (default: the current entry).' },
      },
      required: ['note'],
    },
  },
  {
    name: 'generate',
    description: `Write or change the Python generator, run it, put the files it writes into the workspace, then render them exactly as render does (check first, new version, verify line, GENERATOR CHECK, warnings grouped by code, contact sheet): the whole cycle in ONE call. First time: pass the whole program as \`code\`. After that: pass \`edits\` (exact replacements in the generator) and never the whole program again. With neither, it runs the generator as it is. With render: false it only runs it and checks the deck (no version). Code and edits are kept even when the run fails; a failed run returns the traceback and leaves the generated files as they were. ${GENERATOR_HELP}`,
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'The whole generator program: only to create it (or, rarely, replace it entirely).' },
        edits: {
          type: 'array',
          description: 'Changes to the existing generator, applied in order before it runs: old_string must match exactly once (include enough context) unless replace_all. If any edit does not match, nothing is changed or run.',
          items: {
            type: 'object',
            properties: { old_string: { type: 'string' }, new_string: { type: 'string' }, replace_all: { type: 'boolean' } },
            required: ['old_string', 'new_string'],
          },
        },
        generator: { type: 'string', description: 'Path of the generator in the workspace (default "gen.py").' },
        note: { type: 'string', description: 'One line saying what this version changes.' },
        fonts: fontsInput,
        entry: { type: 'string', description: 'Entry HTML file the generator writes (default: the current entry, usually deck.html).' },
        render: { type: 'boolean', description: 'false: run and check only, no render (default true).' },
      },
      required: ['note'],
    },
  },
  {
    name: 'list_voices',
    description: 'The ElevenLabs voices available for narration. Only when the user asks for a particular voice: put its name in data-voice on the deck root.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'lint',
    description:
      'Check the deck without rendering or storing a version (a few seconds). Use it only to list ONE warning code in full (`code`, since render and generate group warnings by code). render and generate already check the deck first.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'List every diagnostic with this code (e.g. "morph-ancestor-paint").' },
        fonts: fontsInput,
      },
    },
  },
  {
    name: 'contact_sheet',
    description:
      'Look at the video as ONE image: a grid of labelled frames (frame number, time, keyframe). Default mode "keyframes": one tile per keyframe (middle of its hold) plus one per transition. Mode "range" shows `count` frames (default 12, max 32) evenly spread over from_frame..to_frame: use it to inspect one transition or hold frame by frame. Or pass `frames` explicitly. Then use get_frames for full-size single frames. Default version: the latest rendered one.',
    inputSchema: {
      type: 'object',
      properties: {
        version: { type: 'integer' },
        mode: { type: 'string', enum: ['keyframes', 'range'] },
        from_frame: { type: 'integer' },
        to_frame: { type: 'integer' },
        count: { type: 'integer', description: 'range mode: number of frames (default 12, max 32)' },
        frames: { type: 'array', items: { type: 'integer' }, description: 'explicit frame numbers (max 32); overrides mode' },
        columns: { type: 'integer', description: 'tiles per row (default 4)' },
        width: { type: 'integer', description: 'px width of one tile (default 400)' },
      },
    },
  },
  {
    name: 'get_frames',
    description: 'Look at frames of a rendered version as images (max 8 per call). Give frame numbers (0-based) or times in seconds. Default version: the latest rendered one.',
    inputSchema: {
      type: 'object',
      properties: {
        frames: { type: 'array', items: { type: 'integer' } },
        times: { type: 'array', items: { type: 'number' } },
        version: { type: 'integer' },
        width: { type: 'integer', description: 'px width of each frame (default 960)' },
      },
    },
  },
];

/**
 * The tools of a generator video (every new video, and changes to one with a gen.py): gen.py is the whole video, a free
 * Python program that writes the deck, so the agent only writes or edits it (generate), looks closer at a render, and
 * lists voices on request.
 */
const GEN_TOOL_NAMES = new Set(['generate', 'contact_sheet', 'get_frames', 'list_voices']);
export const GEN_TOOLS: LlmTool[] = TOOLS.filter((t) => GEN_TOOL_NAMES.has(t.name)).map((t) => {
  if (t.name === 'generate') {
    return {
      name: 'generate',
      description:
        'gen.py is the whole video: a Python program that writes deck.html (and any sub-decks, CSS, SVG). Write it (first call: `code` = the whole program) or change it (later: `edits`, exact replacements, never the whole program again), then the platform runs it, checks the deck, adds fonts and sound, renders a NEW version and returns: what the program printed, the GENERATOR CHECK, lint warnings grouped by code, the verify line (length, audio) and the contact sheet. One call per cycle. A failing program returns its traceback and keeps your code and edits; lint errors stop the render. `render: false` only builds and checks (no version).',
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'The whole gen.py: only to create it.' },
          edits: {
            type: 'array',
            description: 'Changes to gen.py, applied in order: old_string must match exactly once (copy it from gen.py) unless replace_all. If any edit does not match, nothing is changed or run.',
            items: {
              type: 'object',
              properties: { old_string: { type: 'string' }, new_string: { type: 'string' }, replace_all: { type: 'boolean' } },
              required: ['old_string', 'new_string'],
            },
          },
          note: { type: 'string', description: 'One line saying what this version is or changes.' },
          fonts: fontsInput,
          render: { type: 'boolean', description: 'false: build and check only, no render (default true).' },
        },
        required: ['note'],
      },
    };
  }
  if (t.name === 'list_voices') {
    return { ...t, description: 'The narration voices. Only when the user asks for a particular voice: then data-voice="<name>" on the deck root.' };
  }
  return t;
});

const ok = (text: string, detail?: string): ToolOutcome => ({ parts: [{ type: 'text', text }], isError: false, detail });
const err = (text: string): ToolOutcome => ({ parts: [{ type: 'text', text }], isError: true, detail: text });

export const fmtDiag = (ds: Diagnostic[], code?: string) => summariseDiagnostics(ds, { code, lintTool: 'lint' });

/** A one-line description for the activity feed. */
export function summarise(name: string, input: Record<string, unknown>): string {
  const p = typeof input.path === 'string' ? ` ${input.path}` : '';
  if (name === 'generate') {
    const g = typeof input.generator === 'string' ? input.generator : 'gen.py';
    const n = Array.isArray(input.edits) ? input.edits.length : 0;
    return `generate ${g}${typeof input.code === 'string' ? ` (new, ${input.code.length} chars)` : ''}${n ? ` (${n} edit${n === 1 ? '' : 's'})` : ''}`;
  }
  if (name === 'contact_sheet') {
    const f = input.frames as unknown[] | undefined;
    if (f?.length) return `contact_sheet ${f.length} frames`;
    if (input.mode === 'range') return `contact_sheet range ${input.from_frame ?? 0}–${input.to_frame ?? 'end'}`;
    return 'contact_sheet keyframes';
  }
  if (name === 'get_frames') {
    const n = ((input.frames as unknown[] | undefined)?.length ?? 0) + ((input.times as unknown[] | undefined)?.length ?? 0);
    return `get_frames ${n} frame${n === 1 ? '' : 's'}`;
  }
  if (name === 'slides') {
    const ops = Array.isArray(input.ops) ? (input.ops as { op?: string }[]) : [];
    const kinds = [...new Set(ops.map((o) => o.op))].join('/');
    return `slides${p} ${ops.length} op${ops.length === 1 ? '' : 's'}${kinds ? ` (${kinds})` : ''}`;
  }
  if (name === 'read_slides') {
    const ids = Array.isArray(input.ids) ? (input.ids as string[]) : [];
    return `read_slides${p} ${ids.slice(0, 6).join(' ')}${ids.length > 6 ? ' …' : ''}${input.head ? ' +head' : ''}`;
  }
  return `${name}${p}`;
}

const pathArg = z.object({ path: z.string() });

export async function executeTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const ws = ctx.ws;
  try {
    switch (name) {
      case 'list_files': {
        const l = ws.list();
        return ok(l.length ? l.map((f) => `${f.path}  (${f.size} bytes)`).join('\n') : '(the workspace is empty)', `${l.length} files`);
      }
      case 'read_file': {
        const a = pathArg.extend({ offset: z.number().int().min(1).optional(), limit: z.number().int().min(1).optional() }).parse(rawInput);
        if (!ws.has(a.path)) return err(`no such file: ${a.path}. Call list_files.`);
        if (isImage(a.path) && !ws.isText(a.path)) {
          const bytes = await ws.readBytes(a.path);
          if (bytes.length > 4_000_000) return ok(`${a.path} is an image of ${bytes.length} bytes (too large to show).`);
          return { parts: [{ type: 'text', text: `${a.path} (${ws.contentType(a.path)}, ${bytes.length} bytes):` }, { type: 'image', mediaType: ws.contentType(a.path), data: bytes.toString('base64') }], isError: false };
        }
        if (!ws.isText(a.path)) return ok(`${a.path} is a binary file (${ws.contentType(a.path)}, ${ws.list().find((f) => f.path === a.path)?.size} bytes).`);
        let text = await ws.readText(a.path);
        if (a.offset || a.limit) {
          const lines = text.split('\n');
          text = lines.slice((a.offset ?? 1) - 1, a.limit ? (a.offset ?? 1) - 1 + a.limit : undefined).join('\n');
        }
        let note = '';
        if (text.length > ws.maxReadChars) {
          text = text.slice(0, ws.maxReadChars);
          note = `\n\n[truncated at ${ws.maxReadChars} characters; use offset/limit]`;
        }
        return ok(text + note, `${text.length} chars`);
      }
      case 'write_file': {
        const a = pathArg.extend({ content: z.string() }).parse(rawInput);
        // a generator (.py) holds deck markup in templates: it is the compact form, so no size limit
        if (a.content.length > MAX_DECK_WRITE && !a.path.endsWith('.py') && /<section\b[^>]*\sdata-slide/i.test(a.content)) {
          return err(
            `Not written: ${a.path} would be ${a.content.length} characters of deck in one write (limit ${MAX_DECK_WRITE}). Decks are built and changed slide by slide: write_file the head with the deck root and the first slide only, then add and change slides with the slides tool (insert, copy_of + edits, edit, replace). For an existing deck use outline, read_slides and slides.`,
          );
        }
        ws.write(a.path, a.content);
        return ok(`wrote ${a.path} (${Buffer.byteLength(a.content)} bytes)${await slideIdsNote(ws, a.path)}`, `${Buffer.byteLength(a.content)} bytes`);
      }
      case 'edit_file': {
        const a = pathArg.extend({ old_string: z.string(), new_string: z.string(), replace_all: z.boolean().optional() }).parse(rawInput);
        const n = await ws.edit(a.path, a.old_string, a.new_string, a.replace_all);
        return ok(`edited ${a.path} (${n} replacement${n === 1 ? '' : 's'})${await slideIdsNote(ws, a.path)}`, `${n} replacement${n === 1 ? '' : 's'}`);
      }
      case 'delete_file': {
        const a = pathArg.parse(rawInput);
        ws.delete(a.path);
        return ok(`deleted ${a.path}`);
      }
      case 'list_voices': {
        const v = await listVoices();
        return ok(v.length ? v.join('\n') : 'No voices available (is ELEVENLABS_API_KEY set?).', `${v.length} voices`);
      }
      case 'lint': {
        const a = z.object({ fonts: fontsSchema, code: z.string().optional() }).parse(rawInput ?? {});
        if (!ws.has(ws.entry)) return err(`entry "${ws.entry}" does not exist in the workspace.`);
        const { files, audio } = await deckFor(ws, a.fonts, false, ctx.options);
        const r = await s2v.lintDeck({ entry: ws.entry, files, options: undefined });
        return {
          parts: [{ type: 'text', text: `${audio ? `${audio}\n\n` : ''}${r.errors} error(s), ${r.warnings} warning(s)${r.errors ? ' (the deck would not render)' : ''}\n\n${fmtDiag(r.diagnostics, a.code)}` }],
          isError: false,
          detail: `${r.errors} errors, ${r.warnings} warnings`,
        };
      }
      case 'render':
      case 'generate': {
        const a = z
          .object({
            note: z.string().optional(),
            fonts: fontsSchema,
            entry: z.string().optional(),
            generator: z.string().optional(),
            render: z.boolean().optional(),
            code: z.string().optional(),
            edits: z.array(z.object({ old_string: z.string(), new_string: z.string(), replace_all: z.boolean().optional() })).optional(),
          })
          .parse(rawInput ?? {});
        if (a.entry) ws.entry = a.entry;
        const genPath = a.generator || 'gen.py';
        let changed = '';
        if (name === 'generate' && (a.code !== undefined || a.edits?.length)) {
          const r = await changeGenerator(ws, genPath, a.code, a.edits ?? []);
          if ('error' in r) return err(r.error);
          changed = r.done;
        }
        const gen = name === 'generate' ? await generate(ws, genPath) : null;
        if (gen && 'error' in gen) return err(`${changed ? `${changed} (kept)\n` : ''}${gen.error}`);
        if (gen && changed) gen.report = `${changed}\n${gen.report}`;
        let genHead = gen ? `${gen.report}\n\n` : '';
        if (!ws.has(ws.entry)) return err(`${genHead}entry "${ws.entry}" does not exist in the workspace. ${gen ? 'The generator must write it, or pass entry.' : 'Write it first or pass entry.'}`);
        const missing = ctx.options ? missingAudio(await ws.readText(ws.entry), ctx.options) : '';
        if (missing) genHead += `${missing}\n\n`;
        if (ctx.draft) return draftFrames(ctx, ctx.draft, genHead, mergeFonts(a.fonts, gen?.fonts));
        const { files, audio } = await deckFor(ws, mergeFonts(a.fonts, gen?.fonts), true, ctx.options);
        if (audio) genHead += `${audio}\n\n`;
        // check first, so a deck with errors costs no version (and the model needs no separate lint call)
        const pre = await s2v.lintDeck({ entry: ws.entry, files, options: undefined });
        if (gen && a.render === false) {
          return {
            parts: [{ type: 'text', text: `${genHead}Not rendered (render: false). ${pre.errors} error(s), ${pre.warnings} warning(s)${pre.errors ? ' (the deck would not render)' : ''}\n\n${fmtDiag(pre.diagnostics)}` }],
            isError: pre.errors > 0,
            detail: `generated; ${pre.errors} errors, ${pre.warnings} warnings`,
          };
        }
        if (pre.errors > 0) {
          return {
            parts: [{ type: 'text', text: `${genHead}Not rendered: the deck has ${pre.errors} error(s), ${pre.warnings} warning(s). No version was stored.\n\n${fmtDiag(pre.diagnostics)}\n\nFix the errors and render again.` }],
            isError: true,
            detail: `not rendered: ${pre.errors} lint errors`,
          };
        }
        const r = await renderAndStore({ projectId: ctx.projectId, entry: ws.entry, files, note: a.note?.slice(0, 500) });
        const v = r.version;
        const head = `version: ${v.number}\nthis version: ${versionUrl(ctx.projectId, v.number)}\nproject page: ${projectUrl(ctx.projectId)}`;
        if (!r.outcome.ok) {
          const o = r.outcome;
          return {
            parts: [{ type: 'text', text: `${genHead}Render FAILED at stage "${o.stage}" (stored as version ${v.number}, failed).\n${o.message}\n\n${head}\n\nDiagnostics:\n${fmtDiag(o.diagnostics)}\n\nFix the problem and render again.` }],
            isError: true,
            detail: `v${v.number} failed: ${o.message.slice(0, 160)}`,
            version: { number: v.number, status: 'failed' },
          };
        }
        ws.dirty = false;
        const o = r.outcome;
        const warnings = o.diagnostics.filter((d) => d.level === 'warning');
        const layout = layoutOf(o.artifacts, { width: o.width, height: o.height }, ctx.request);
        let motion: string | null = null;
        try {
          motion = motionCheck(await ws.readText(ws.entry));
        } catch {
          /* not a parseable deck: no check */
        }
        const parts: ToolPart[] = [
          {
            type: 'text',
            text: [
              ...(gen || audio ? [genHead.trimEnd(), ''] : []),
              `Rendered version ${v.number}.`,
              o.verified,
              `${o.width}×${o.height}, ${o.fps} fps, ${o.frames} frames, ${o.seconds}s; rendered in ${o.renderSeconds}s`,
              head,
              `Warnings (${warnings.length}):`,
              fmtDiag(warnings),
              ...(motion ? [motion] : []),
              layout,
              'The contact sheet follows as an image. Check it against the request.',
            ].join('\n'),
          },
        ];
        let imageUrl: string | undefined;
        try {
          const sheet = await buildContactSheet({ projectId: ctx.projectId, version: v.number, mode: 'keyframes', width: 400 });
          parts.push({ type: 'text', text: sheetLegend(sheet, 4) }, { type: 'image', mediaType: 'image/png', data: sheet.png.toString('base64') });
          imageUrl = sheet.url;
        } catch (e) {
          console.warn('[studio] contact sheet failed:', e instanceof Error ? e.message : e);
          if (r.sheetPng) parts.push({ type: 'image', mediaType: 'image/png', data: r.sheetPng.toString('base64') });
        }
        parts.push(...(await afterAnnotations(ctx, v.number)));
        return {
          parts,
          isError: false,
          detail: `v${v.number}: ${o.frames} frames, ${warnings.length} warnings`,
          version: { number: v.number, status: 'rendered' },
          imageUrl,
          review: { kind: 'version', number: v.number, canvas: { width: o.width, height: o.height }, layout },
        };
      }
      case 'contact_sheet': {
        const a = z
          .object({
            version: z.number().int().positive().optional(),
            mode: z.enum(['keyframes', 'range']).optional(),
            from_frame: z.number().int().min(0).optional(),
            to_frame: z.number().int().min(0).optional(),
            count: z.number().int().min(1).max(32).optional(),
            frames: z.array(z.number().int().min(0)).max(32).optional(),
            columns: z.number().int().min(1).max(8).optional(),
            width: z.number().int().min(160).max(1280).optional(),
          })
          .parse(rawInput ?? {});
        try {
          const sheet = await buildContactSheet({
            projectId: ctx.projectId,
            version: a.version,
            mode: a.mode,
            fromFrame: a.from_frame,
            toFrame: a.to_frame,
            count: a.count,
            frames: a.frames,
            columns: a.columns,
            width: a.width ?? 400,
          });
          return {
            parts: [{ type: 'text', text: sheetLegend(sheet, a.columns ?? 4) }, { type: 'image', mediaType: 'image/png', data: sheet.png.toString('base64') }],
            isError: false,
            detail: `${sheet.tiles.length} tiles of v${sheet.version}`,
            imageUrl: sheet.url,
          };
        } catch (e) {
          if (e instanceof SheetError) return err(e.message);
          throw e;
        }
      }
      case 'get_frames': {
        const a = z
          .object({
            frames: z.array(z.number().int().min(0)).optional(),
            times: z.array(z.number().min(0)).optional(),
            version: z.number().int().positive().optional(),
            width: z.number().int().min(64).max(1920).optional(),
          })
          .parse(rawInput ?? {});
        if (!a.frames?.length && !a.times?.length) return err('Give frames and/or times.');
        if ((a.frames?.length ?? 0) + (a.times?.length ?? 0) > 8) return err('At most 8 frames per call.');
        const v = a.version ? await getVersion(ctx.projectId, a.version) : await latestVersion(ctx.projectId, true);
        if (!v) return err(a.version ? `No version ${a.version}.` : 'No rendered version yet.');
        const vk = await videoKeyOf(v);
        const plan = await loadPlan(v);
        if (!vk || !plan) return err(`Version ${v.number} has no video.`);
        const frames = [...(a.frames ?? []), ...(a.times ?? []).map((t) => Math.round(t * plan.canvas.fps))].map((f) => Math.min(f, plan.totalFrames - 1));
        const got = await extractFrames(vk, frames, a.width ?? 960);
        const parts: ToolPart[] = [{ type: 'text', text: `${frames.length} frame(s) of version ${v.number} (${plan.totalFrames} frames at ${plan.canvas.fps} fps):` }];
        for (const f of frames) {
          const png = got.get(f);
          if (!png) continue;
          parts.push({ type: 'text', text: `frame ${f} at ${(f / plan.canvas.fps).toFixed(2)}s` }, { type: 'image', mediaType: 'image/png', data: png.toString('base64') });
        }
        void artifactOf;
        return { parts, isError: false, detail: `${frames.length} frames of v${v.number}` };
      }
      case 'outline':
      case 'read_slides':
      case 'slides': {
        const r = await runSlideTool(name, rawInput, ws);
        return ok(r.text, r.detail);
      }
      default:
        return err(`unknown tool "${name}"`);
    }
  } catch (e) {
    if (e instanceof z.ZodError) return err(`bad arguments for ${name}: ${e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`);
    if (e instanceof FontError) return err(`fonts: ${e.message} Nothing was rendered.`);
    if (e instanceof AudioError) return err(`${e.message}\nNothing was rendered.`);
    return err(e instanceof Error ? e.message : String(e));
  }
}

/** Run a generator on the workspace's files and write its output into the workspace (nothing on failure). */
async function generate(ws: Workspace, genPath: string): Promise<{ report: string; fonts: FontSpec[] } | { error: string }> {
  if (!ws.has(genPath)) return { error: `no such generator: ${genPath}. Pass the program as code to create it.` };
  try {
    const run = await runGenerator(genPath, await ws.deckFiles((p) => !ws.isText(p)));
    for (const f of run.files) {
      if (f.encoding === 'utf8') ws.write(f.path, f.content);
      else ws.putBytes(f.path, Buffer.from(f.content, 'base64'));
      ws.slideIds.delete(f.path); // a regenerated deck starts its slide ids afresh
    }
    ws.dirty = true;
    const notes = await Promise.all(run.files.filter((f) => f.encoding === 'utf8').slice(0, 4).map((f) => slideIdsNote(ws, f.path)));
    return { report: generatorReport(genPath, run) + notes.join(''), fonts: run.fonts };
  } catch (e) {
    if (e instanceof GeneratorError) return { error: `${e.message}\nFix it: call generate again with edits to ${genPath}.` };
    throw e;
  }
}

/** 1-based line numbers where `needle` starts in `text`. */
function lineNumbers(text: string, needle: string): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(needle); i >= 0 && out.length < 10; i = text.indexOf(needle, i + 1)) out.push(text.slice(0, i).split('\n').length);
  return out;
}

/**
 * For an edit that did not match: the current lines around where it was probably meant to go (the first line of
 * old_string that is still in the file, compared without indentation), so the model can copy them exactly.
 */
function nearText(text: string, oldString: string): string {
  const lines = text.split('\n');
  for (const probe of oldString.split('\n').map((l) => l.trim()).filter((l) => l.length >= 8)) {
    const at = lines.findIndex((l) => l.trim() === probe || l.includes(probe));
    if (at < 0) continue;
    const from = Math.max(0, at - 4);
    const to = Math.min(lines.length, at + Math.max(8, oldString.split('\n').length + 4));
    return ` The current lines ${from + 1}-${to} (around where it probably belongs):\n${lines.slice(from, to).join('\n')}\n`;
  }
  return '';
}

/** Create the generator from `code`, or apply `edits` to it; all edits apply or none. Returns a one-line note. */
export async function changeGenerator(
  ws: Workspace,
  genPath: string,
  code: string | undefined,
  edits: { old_string: string; new_string: string; replace_all?: boolean }[],
): Promise<{ done: string } | { error: string }> {
  if (!genPath.endsWith('.py')) return { error: `the generator must be a .py file (got "${genPath}"). Nothing was changed or run.` };
  let text = code;
  if (text === undefined) {
    if (!ws.has(genPath)) return { error: `no generator ${genPath} yet: pass the whole program as code first. Nothing was run.` };
    text = await ws.readText(genPath);
  }
  for (const [i, e] of edits.entries()) {
    const n = e.old_string ? text.split(e.old_string).length - 1 : 0;
    const which = `edit ${i + 1} of ${edits.length}`;
    if (!e.old_string) return { error: `${which}: old_string is empty. Nothing was changed or run.` };
    if (n === 0) return { error: `${which}: old_string not found in ${genPath}${code !== undefined ? ' (after code)' : ''}. Copy it exactly from the current text.${nearText(text, e.old_string)} Nothing was changed or run.` };
    if (n > 1 && !e.replace_all) return { error: `${which}: old_string occurs ${n} times in ${genPath} (lines ${lineNumbers(text, e.old_string).join(', ')}); add context or set replace_all. Nothing was changed or run.` };
    text = e.replace_all ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string);
  }
  ws.write(genPath, text);
  const what = code !== undefined ? `wrote ${genPath} (${Buffer.byteLength(text)} bytes)` : `applied ${edits.length} edit${edits.length === 1 ? '' : 's'} to ${genPath}`;
  return { done: code !== undefined && edits.length ? `${what}, then ${edits.length} edit(s)` : what };
}

/** The files to lint or render: workspace + Google Fonts (withFonts) + the sound the deck asks for (Phase 9), with its summary line. */
export async function deckFor(ws: Workspace, fonts: z.infer<typeof fontsSchema>, remember = false, options?: RequestOptions): Promise<{ files: DeckFile[]; audio: string }> {
  const fx = await expandEffects(await withFonts(ws, fonts, remember));
  const r = await prepareAudio(ws.entry, muteDeck(fx.files as DeckFile[], options));
  return { files: r.files, audio: [fx.report, r.summary].filter(Boolean).join('\n') };
}

/** What the request's audio toggles ask for but the deck lacks (a model once wrote music=None into a draft). */
export function missingAudio(deck: string, o: RequestOptions): string {
  const out: string[] = [];
  if (o.narration && !/\sdata-say=/.test(deck)) out.push('narration is ON but the deck has no spoken lines: give the keyframes data-say lines');
  if (o.sound && !/\sdata-music=/.test(deck)) out.push('music and sound effects are ON but the deck has no music: add data-music="<mood>" to <main data-deck> and data-sfx where things land');
  return out.length ? `AUDIO CHECK: ${out.join('; ')}. Fix it with edits before you finish.` : '';
}

/**
 * A storyboard draft: the deck rendered silently with short holds (no audio is made, no version is stored), then the middle of
 * each keyframe's hold as one frame per storyboard beat, stored under the storyboard's prefix in the bucket.
 */
async function draftFrames(ctx: ToolContext, d: NonNullable<ToolContext['draft']>, head: string, fonts: z.infer<typeof fontsSchema>): Promise<ToolOutcome> {
  const ws = ctx.ws;
  const fx = await expandEffects(await withFonts(ws, fonts, true));
  const files = muteDeck(fx.files as DeckFile[], { narration: false, sound: false });
  const pre = await s2v.lintDeck({ entry: ws.entry, files });
  if (pre.errors > 0) return { parts: [{ type: 'text', text: `${head}The draft has ${pre.errors} error(s):\n\n${fmtDiag(pre.diagnostics)}\n\nFix them with edits.` }], isError: true, detail: `${pre.errors} lint errors` };
  // full canvas size (--size changes the canvas, it does not scale); short holds keep it quick, frames are scaled on extraction
  const r = await s2v.renderDeck({ entry: ws.entry, files, options: { hold: 0.6 } }, { count: 12, columns: 6, width: 220 });
  if (!r.ok) return { parts: [{ type: 'text', text: `${head}The draft did not render (${r.stage}): ${r.message}\n\n${fmtDiag(r.diagnostics)}` }], isError: true, detail: `draft ${r.stage} failed` };
  const art = (n: string) => r.artifacts.find((a) => a.name === n);
  const plan = JSON.parse(Buffer.from(art('plan.json')!.data, 'base64').toString('utf8')) as PlanLite;
  const videoKey = `${d.prefix}/draft.mp4`;
  await putObject(videoKey, Buffer.from(art('video.mp4')!.data, 'base64'), 'video/mp4');
  const holds = new Map(plan.segments.filter((s) => s.type === 'hold').map((s) => [s.slide, s] as const));
  const slideMids = plan.clips.map((c) => {
    const hold = holds.get(c.slide);
    return hold ? hold.startFrame + Math.floor(hold.frames / 2) : Math.max(c.startFrame, c.endFrame - 1);
  });
  // one frame per beat: beats.json times (silent decks: the preview keeps their timing), else the middle of each slide
  // when slides and beats match, else evenly spread over the preview
  const last = Math.max(0, plan.totalFrames - 1);
  const fps = plan.canvas.fps || 30;
  const narrated = /\sdata-say=/.test(await ws.readText(ws.entry));
  let times: number[] | null = null;
  if (!narrated && ws.has('beats.json')) {
    try {
      const t = JSON.parse(await ws.readText('beats.json')) as unknown;
      if (Array.isArray(t) && t.length && t.every((x) => typeof x === 'number' && x >= 0)) times = t as number[];
    } catch {
      /* not JSON: ignored */
    }
  }
  const mids = times
    ? times.map((t) => Math.min(last, Math.round(t * fps)))
    : slideMids.length === d.beats
      ? slideMids
      : Array.from({ length: d.beats }, (_, i) => Math.min(last, Math.round(((i + 0.5) / d.beats) * plan.totalFrames)));
  const imgs = await extractFrames(videoKey, mids, 540);
  const stamp = Date.now();
  const urls = await Promise.all(
    mids.map(async (f, i) => {
      const png = imgs.get(f);
      if (!png) return null;
      const key = `${d.prefix}/frame-${stamp}-${i + 1}.png`;
      await putObject(key, png, 'image/png');
      return publicUrl(key);
    }),
  );
  const n = urls.length;
  const note =
    n !== d.beats
      ? `The storyboard has ${d.beats} beats but beats.json lists ${n} times, so frames and beats do not line up: one time per numbered beat.`
      : !times && slideMids.length !== d.beats
        ? narrated
          ? `The narrated draft has ${slideMids.length} slides for ${d.beats} beats, so the frames are evenly spread: give each numbered beat its own slide.`
          : `No beats.json and ${slideMids.length} slides for ${d.beats} beats, so the frames are evenly spread: write beats.json with one time per beat.`
        : '';
  await d.onFrames(urls, note);
  const sheet = art('sheet.png');
  const layout = layoutOf(r.artifacts, plan.canvas, ctx.request);
  return {
    parts: [
      { type: 'text', text: `${head}Draft rendered silently (no version) and ${n} frames attached to the storyboard for the user.${note ? ` ${note}` : ''}\n\n${layout}` },
      ...(sheet ? [{ type: 'image' as const, mediaType: 'image/png', data: sheet.data }] : []),
    ],
    isError: false,
    detail: `draft: ${n} frames for ${d.beats} beats`,
    review: { kind: 'draft', frames: urls, beats: d.labels ?? [], canvas: { width: plan.canvas.width, height: plan.canvas.height }, layout },
  };
}

/** The layout check of a render's artifacts (measurements.json and plan.json), as the text block for the result. */
function layoutOf(artifacts: { name: string; data: string }[], canvas: { width: number; height: number }, request?: string): string {
  const raw = (name: string) => {
    const a = artifacts.find((x) => x.name === name);
    return a ? Buffer.from(a.data, 'base64') : null;
  };
  let slides = 0;
  try {
    slides = (JSON.parse(raw('plan.json')?.toString('utf8') ?? '{}') as { clips?: unknown[] }).clips?.length ?? 0;
  } catch {
    /* no plan: count unknown */
  }
  return layoutText(layoutCheck(parseMeasurements(raw('measurements.json')), canvas, slides, request));
}

/**
 * The request's audio toggles, enforced on the deck itself: narration off removes the spoken lines (data-say, data-take,
 * data-voice), sound off removes music and effects (data-music, data-sfx), whatever the model wrote.
 */
function muteDeck(files: DeckFile[], o?: Pick<RequestOptions, 'narration' | 'sound'>): DeckFile[] {
  if (!o || (o.narration && o.sound)) return files;
  const attrs = [...(o.narration ? [] : ['say', 'take', 'voice']), ...(o.sound ? [] : ['music', 'sfx'])].join('|');
  const re = new RegExp(`\\s+data-(?:${attrs})(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?(?=[\\s/>])`, 'g');
  return files.map((f) => (f.encoding !== 'base64' && /\.html?$/i.test(f.path) ? { ...f, content: f.content.replace(re, '') } : f));
}

/** Workspace files + requested Google Fonts. A stale fonts/fonts.css is replaced by the generated one. */
async function withFonts(ws: Workspace, fonts: z.infer<typeof fontsSchema>, remember = false) {
  const base = await ws.deckFiles((p) => Boolean(fonts?.length) && p === FONTS_CSS_PATH);
  const have = new Set(base.map((f) => f.path));
  const r = await addGoogleFonts(base, fonts);
  if (remember && fonts?.length) {
    for (const f of r.files) {
      if (have.has(f.path)) continue;
      if (f.encoding === 'base64') ws.putBytes(f.path, Buffer.from(f.content, 'base64'));
      else ws.setText(f.path, f.content);
    }
  }
  return r.files;
}

/** For a request with annotations: the same frames of the NEW version, cropped to the marked region when there is one. */
export async function afterAnnotations(ctx: ToolContext, newVersion: number): Promise<ToolPart[]> {
  const anns = ctx.annotations ?? [];
  if (!anns.length) return [];
  const out: ToolPart[] = [];
  try {
    const v = await getVersion(ctx.projectId, newVersion);
    const vk = v ? await videoKeyOf(v) : null;
    const plan = v ? await loadPlan(v) : null;
    if (!v || !vk || !plan) return [];
    for (let i = 0; i < anns.length; i++) {
      const a = anns[i];
      if (a.toFrame != null) {
        const from = Math.min(a.frame, plan.totalFrames - 1);
        const to = Math.min(a.toFrame, plan.totalFrames - 1);
        const old = (await getVersion(ctx.projectId, a.version))?.result?.frames;
        const shifted = old != null && old !== plan.totalFrames;
        const sheet = await buildContactSheet({ projectId: ctx.projectId, version: newVersion, mode: 'range', fromFrame: from, toFrame: Math.max(from, to), count: 8, columns: 4, width: 480, region: a.region });
        out.push(
          {
            type: 'text',
            text: `Annotation ${i + 1} after your change — compare with the before sheet. Frames ${from}–${Math.max(from, to)} of version ${newVersion}${a.region ? ', region outlined' : ''}${to !== a.toFrame ? ` (the new version has only ${plan.totalFrames} frames, so the span was clamped from ${a.frame}–${a.toFrame})` : ''}.${shifted ? ` Timing changed: the new version has ${plan.totalFrames} frames in total (was ${old}), so frame numbers may have shifted.` : ''}\n${sheetLegend(sheet, 4)}`,
          },
          { type: 'image', mediaType: 'image/png', data: sheet.png.toString('base64') },
        );
        continue;
      }
      const frame = Math.min(a.frame, plan.totalFrames - 1);
      const clamped = frame !== a.frame ? ` (the new version has only ${plan.totalFrames} frames, so frame ${frame} is shown instead of ${a.frame})` : '';
      const png = (await extractFrames(vk, [frame], 1280)).get(frame);
      if (!png) continue;
      const img = a.region ? await cropRegion(png, a.region) : png;
      out.push(
        { type: 'text', text: `Annotation ${i + 1} after your change — compare with the before image. Frame ${frame} of version ${newVersion}${a.region ? ', cropped to the marked region' : ''}${clamped}:` },
        { type: 'image', mediaType: 'image/png', data: img.toString('base64') },
      );
    }
  } catch (e) {
    console.warn('[studio] after-images failed:', e instanceof Error ? e.message : e);
  }
  return out;
}
