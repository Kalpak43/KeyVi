import { z } from 'zod';
import { addGoogleFonts, FONTS_CSS_PATH, FontError, fontsSchema } from '../fonts';
import { isImage } from '../files';
import { artifactOf, getVersion, latestVersion } from '../projects';
import { renderAndStore } from '../render';
import * as s2v from '../s2v';
import { projectUrl, versionUrl } from '../projects';
import type { LlmTool } from './llm/types';
import { extractFrames, loadPlan, videoKeyOf } from './timeline';
import type { StoredAnnotation } from '@/db/schema';
import { cropRegion } from './annotations';
import { buildContactSheet, sheetLegend, SheetError } from './sheet';
import type { Workspace } from './workspace';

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
}

export interface ToolContext {
  projectId: string;
  ws: Workspace;
  signal: AbortSignal;
  /** the annotations of the request being worked on (render shows their frames again after the change) */
  annotations?: StoredAnnotation[] | null;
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
    description: 'Create or fully replace a text file (HTML, CSS, SVG, JSON...). For small changes to an existing file use edit_file instead.',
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
  {
    name: 'delete_file',
    description: 'Delete a file from the workspace (not possible for user uploads).',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'lint',
    description: 'Check the workspace with s2v lint without rendering (a few seconds). Errors stop a render; fix warnings too where they matter.',
    inputSchema: { type: 'object', properties: { fonts: fontsInput } },
  },
  {
    name: 'render',
    description:
      'Render the whole workspace to an MP4 and store it as a NEW version (takes seconds to minutes). Returns the verify line, warnings and the contact sheet as an image: LOOK at it. On failure returns the diagnostics. Unrendered edits are lost, so always finish with a successful render.',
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

const ok = (text: string, detail?: string): ToolOutcome => ({ parts: [{ type: 'text', text }], isError: false, detail });
const err = (text: string): ToolOutcome => ({ parts: [{ type: 'text', text }], isError: true, detail: text.slice(0, 200) });

const fmtDiag = (ds: { level: string; code: string; message: string; slide?: number }[]) =>
  ds.length ? ds.map((d) => `- ${d.level} [${d.code}]${d.slide ? ` slide ${d.slide}` : ''}: ${d.message}`).join('\n') : '(none)';

/** A one-line description for the activity feed. */
export function summarise(name: string, input: Record<string, unknown>): string {
  const p = typeof input.path === 'string' ? ` ${input.path}` : '';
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
        ws.write(a.path, a.content);
        return ok(`wrote ${a.path} (${Buffer.byteLength(a.content)} bytes)`, `${Buffer.byteLength(a.content)} bytes`);
      }
      case 'edit_file': {
        const a = pathArg.extend({ old_string: z.string(), new_string: z.string(), replace_all: z.boolean().optional() }).parse(rawInput);
        const n = await ws.edit(a.path, a.old_string, a.new_string, a.replace_all);
        return ok(`edited ${a.path} (${n} replacement${n === 1 ? '' : 's'})`, `${n} replacement${n === 1 ? '' : 's'}`);
      }
      case 'delete_file': {
        const a = pathArg.parse(rawInput);
        ws.delete(a.path);
        return ok(`deleted ${a.path}`);
      }
      case 'lint': {
        const a = z.object({ fonts: fontsSchema }).parse(rawInput ?? {});
        const files = await withFonts(ws, a.fonts);
        const r = await s2v.lintDeck({ entry: ws.entry, files, options: undefined });
        return {
          parts: [{ type: 'text', text: `${r.errors} error(s), ${r.warnings} warning(s)${r.errors ? ' (the deck would not render)' : ''}\n\n${fmtDiag(r.diagnostics)}${r.report ? `\n\n${r.report}` : ''}` }],
          isError: false,
          detail: `${r.errors} errors, ${r.warnings} warnings`,
        };
      }
      case 'render': {
        const a = z.object({ note: z.string().optional(), fonts: fontsSchema, entry: z.string().optional() }).parse(rawInput ?? {});
        if (a.entry) ws.entry = a.entry;
        if (!ws.has(ws.entry)) return err(`entry "${ws.entry}" does not exist in the workspace. Write it first or pass entry.`);
        const files = await withFonts(ws, a.fonts, true);
        const r = await renderAndStore({ projectId: ctx.projectId, entry: ws.entry, files, note: a.note?.slice(0, 500) });
        const v = r.version;
        const head = `version: ${v.number}\nthis version: ${versionUrl(ctx.projectId, v.number)}\nproject page: ${projectUrl(ctx.projectId)}`;
        if (!r.outcome.ok) {
          const o = r.outcome;
          return {
            parts: [{ type: 'text', text: `Render FAILED at stage "${o.stage}" (stored as version ${v.number}, failed).\n${o.message}\n\n${head}\n\nDiagnostics:\n${fmtDiag(o.diagnostics)}${o.report ? `\n\n${o.report}` : ''}\n\nFix the problem and render again.` }],
            isError: true,
            detail: `v${v.number} failed: ${o.message.slice(0, 160)}`,
            version: { number: v.number, status: 'failed' },
          };
        }
        ws.dirty = false;
        const o = r.outcome;
        const warnings = o.diagnostics.filter((d) => d.level === 'warning');
        const parts: ToolPart[] = [
          {
            type: 'text',
            text: [
              `Rendered version ${v.number}.`,
              o.verified,
              `${o.width}×${o.height}, ${o.fps} fps, ${o.frames} frames, ${o.seconds}s; rendered in ${o.renderSeconds}s`,
              head,
              `Warnings (${warnings.length}):`,
              fmtDiag(warnings),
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
        return { parts, isError: false, detail: `v${v.number}: ${o.frames} frames, ${warnings.length} warnings`, version: { number: v.number, status: 'rendered' }, imageUrl };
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
      default:
        return err(`unknown tool "${name}"`);
    }
  } catch (e) {
    if (e instanceof z.ZodError) return err(`bad arguments for ${name}: ${e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`);
    if (e instanceof FontError) return err(`fonts: ${e.message} Nothing was rendered.`);
    return err(e instanceof Error ? e.message : String(e));
  }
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
async function afterAnnotations(ctx: ToolContext, newVersion: number): Promise<ToolPart[]> {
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
