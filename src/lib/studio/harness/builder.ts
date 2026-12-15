import { z } from 'zod';
import { FontError } from '../../fonts';
import { GeneratorError, runGenerator } from '../../generator';
import { getVersion, latestVersion } from '../../projects';
import { renderAndStore } from '../../render';
import * as s2v from '../../s2v';
import { getObjectOrNull } from '../../storage';
import { AudioError } from '../../audio';
import type { LlmTool } from '../llm/types';
import { afterAnnotations, changeGenerator, deckFor, executeTool, fmtDiag, missingAudio, type ToolContext, type ToolOutcome, type ToolPart } from '../tools';
import { loadPlan, videoKeyOf } from '../timeline';
import { beatFrames, beatSheets } from './beats';
import { eventLine, motionScan, scanLines, type ScanResult } from './motion-scan';

/**
 * The builder's tools: `build` (write or edit gen.py, run it with the kv runtime, render a version, return the
 * runtime's CHECK and one contact-sheet tile per beat), `frames` (beats at a large size) and `list_voices`.
 */
export const GEN = 'gen.py';
const MAX_CHECK_CHARS = 12_000;

const editsSchema = {
  type: 'array',
  description: 'Exact replacements in gen.py, applied in order: old_string must occur exactly once (copy it from gen.py). If any edit does not match, nothing is changed or run.',
  items: {
    type: 'object',
    properties: { old_string: { type: 'string' }, new_string: { type: 'string' } },
    required: ['old_string', 'new_string'],
  },
};

export const BUILD_TOOL: LlmTool = {
  name: 'build',
  description:
    'Write gen.py (first call: `code` = the whole program) or change it (every later call: `edits`; never the whole program again), run it with the kv runtime, check the deck, add fonts and sound, render a NEW version and return: what the program printed (the CHECK), the render line, and a contact sheet with ONE tile per beat ("beat n"). A traceback or deck errors come back as an error (your code and edits are kept): fix every cause in one call. `render: false` only runs and checks (no version).',
  inputSchema: {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'The whole gen.py: only to create it.' },
      edits: editsSchema,
      note: { type: 'string', description: 'One line saying what this version is or changes.' },
      render: { type: 'boolean', description: 'false: run and check only, no version (default true).' },
    },
    required: ['note'],
  },
};

export const FRAMES_TOOL: LlmTool = {
  name: 'frames',
  description:
    'Look closer: frames of the latest version at a large size (long side 960 px) for the beats you name, at the middle of the beat\'s hold ("hold", default), the middle of the transition into it ("transition") or both. At most 8 images per call.',
  inputSchema: {
    type: 'object',
    properties: {
      beats: { type: 'array', items: { type: 'integer' }, description: 'Beat numbers (beat n = slide n).' },
      at: { type: 'string', enum: ['hold', 'transition', 'both'] },
    },
    required: ['beats'],
  },
};

export const VOICES_TOOL: LlmTool = {
  name: 'list_voices',
  description: 'The narration voices. Only when the user asks for a particular voice.',
  inputSchema: { type: 'object', properties: {} },
};

export const BUILDER_TOOLS = [BUILD_TOOL, FRAMES_TOOL, VOICES_TOOL];

/** What the critic gets of a version's motion scan: the section's lines and one strip per top event. */
export interface ScanForCritic {
  lines: string[];
  events: number;
  /** one line per event, for the final message when nobody resolved them */
  eventLines: string[];
  strips: { label: string; png: string }[];
}

/** A build result: the runtime's CHECK and the motion scan go to the critic with the version. */
export type BuildOutcome = ToolOutcome & { check?: string; scan?: ScanForCritic };

/** Scan a rendered version's transitions for glitches (motion-scan.ts). Never throws. */
async function scanVersion(projectId: string, n: number): Promise<ScanResult | null> {
  try {
    const v = await getVersion(projectId, n);
    const plan = v ? await loadPlan(v) : null;
    const key = v ? await videoKeyOf(v) : null;
    const video = key ? await getObjectOrNull(key) : null;
    if (!plan || !video) return null;
    const r = await motionScan(video, plan);
    console.log(`[studio] motion scan of v${n}: ${r.skipped ? `skipped (${r.skipped})` : `${r.events.length} event(s) in ${r.transitions} transitions`}, ${r.ms} ms`);
    return r;
  } catch (e) {
    console.warn('[studio] motion scan failed:', e instanceof Error ? e.message : e);
    return null;
  }
}

const err = (text: string): BuildOutcome => ({ parts: [{ type: 'text', text }], isError: true, detail: text });

/** What the program printed, without the fonts line (the platform uses it), shortened. */
function checkText(logs: string): string {
  const t = logs
    .split('\n')
    .filter((l) => !l.startsWith('fonts for render:'))
    .join('\n')
    .trim();
  return t.length > MAX_CHECK_CHARS ? `${t.slice(0, MAX_CHECK_CHARS)}\n… (cut)` : t;
}

export async function runBuild(rawInput: unknown, ctx: ToolContext): Promise<BuildOutcome> {
  const ws = ctx.ws;
  try {
    const a = z
      .object({
        code: z.string().optional(),
        edits: z.array(z.object({ old_string: z.string(), new_string: z.string() })).optional(),
        note: z.string().optional(),
        render: z.boolean().optional(),
      })
      .parse(rawInput ?? {});
    let changed = '';
    if (a.code !== undefined || a.edits?.length) {
      const r = await changeGenerator(ws, GEN, a.code, a.edits ?? []);
      if ('error' in r) return err(r.error);
      changed = r.done;
    } else if (!ws.has(GEN)) {
      return err('There is no gen.py yet: pass the whole program as `code`.');
    }

    // run the program (the generator adds kv.py when it imports kv)
    let run;
    try {
      run = await runGenerator(GEN, await ws.deckFiles((p) => !ws.isText(p)), { maxLog: MAX_CHECK_CHARS + 2000 });
    } catch (e) {
      if (e instanceof GeneratorError) return err(`${changed ? `${changed} (kept)\n` : ''}${e.message}\nFix it with build {edits}.`);
      throw e;
    }
    for (const f of run.files) {
      if (f.encoding === 'utf8') ws.write(f.path, f.content);
      else ws.putBytes(f.path, Buffer.from(f.content, 'base64'));
    }
    ws.dirty = true;
    ws.entry = 'deck.html';
    const check = checkText(run.logs);
    let head = [changed, `gen.py ran in ${run.seconds.toFixed(1)} s and wrote ${run.files.length} file(s).`, check ? `\nThe program printed:\n${check}` : '\nThe program printed nothing (no CHECK).'].filter(Boolean).join('\n');
    if (!ws.has(ws.entry)) return err(`${head}\n\ngen.py did not write deck.html: end the program with v.build().`);
    const missing = ctx.options ? missingAudio(await ws.readText(ws.entry), ctx.options) : '';
    if (missing) head += `\n\n${missing}`;

    const { files, audio } = await deckFor(ws, run.fonts, true, ctx.options);
    if (audio) head += `\n\n${audio}`;
    const pre = await s2v.lintDeck({ entry: ws.entry, files, options: undefined });
    if (a.render === false) {
      return {
        parts: [{ type: 'text', text: `${head}\n\nNot rendered (render: false). Deck: ${pre.errors} error(s), ${pre.warnings} warning(s).\n${fmtDiag(pre.diagnostics)}` }],
        isError: pre.errors > 0,
        detail: `checked; ${pre.errors} errors, ${pre.warnings} warnings`,
      };
    }
    if (pre.errors > 0) {
      return {
        parts: [{ type: 'text', text: `${head}\n\nNot rendered: the deck has ${pre.errors} error(s). No version was stored.\n${fmtDiag(pre.diagnostics)}\n\nFix the causes in gen.py with build {edits}.` }],
        isError: true,
        detail: `not rendered: ${pre.errors} deck errors`,
      };
    }
    const r = await renderAndStore({ projectId: ctx.projectId, entry: ws.entry, files, note: a.note?.slice(0, 500) });
    const v = r.version;
    if (!r.outcome.ok) {
      const o = r.outcome;
      return {
        parts: [{ type: 'text', text: `${head}\n\nRender FAILED at stage "${o.stage}" (stored as version ${v.number}, failed): ${o.message}\n${fmtDiag(o.diagnostics)}\n\nFix it and build again.` }],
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
          head,
          '',
          `Rendered version ${v.number}: ${o.width}×${o.height}, ${o.fps} fps, ${o.seconds} s, ${o.frames} frames.`,
          o.verified,
          ...(warnings.length ? [`Deck warnings (${warnings.length}):`, fmtDiag(warnings)] : []),
        ].join('\n'),
      },
    ];
    let imageUrl: string | undefined;
    try {
      const stored = await getVersion(ctx.projectId, v.number);
      const bs = stored ? await beatSheets(ctx.projectId, stored) : null;
      if (bs) {
        parts.push({ type: 'text', text: bs.legend });
        for (const s of bs.sheets) parts.push({ type: 'image', mediaType: 'image/png', data: s.png.toString('base64') });
        imageUrl = bs.sheets[0]?.url;
      }
    } catch (e) {
      console.warn('[studio] beat sheet failed:', e instanceof Error ? e.message : e);
      if (r.sheetPng) parts.push({ type: 'image', mediaType: 'image/png', data: r.sheetPng.toString('base64') });
    }
    // the motion scan: glitches inside transitions that the hold frames cannot show
    let scan: ScanForCritic | undefined;
    const sr = await scanVersion(ctx.projectId, v.number);
    if (sr) {
      const lines = scanLines(sr);
      const stripParts = sr.strips.map((st) => ({ label: `Frames ${st.event.frame - 2}…${st.event.frame + 1} (${st.event.kind.toUpperCase()} at frame ${st.event.frame}, beat ${st.event.fromBeat} → ${st.event.toBeat}):`, png: st.png.toString('base64') }));
      parts.push({ type: 'text', text: lines.join('\n') });
      for (const st of stripParts) parts.push({ type: 'text', text: st.label }, { type: 'image', mediaType: 'image/png', data: st.png });
      scan = { lines, events: sr.events.length, eventLines: sr.events.map(eventLine), strips: stripParts };
    }
    parts.push(...(await afterAnnotations(ctx, v.number)));
    return {
      parts,
      isError: false,
      detail: `v${v.number}: ${o.seconds} s, ${o.frames} frames${warnings.length ? `, ${warnings.length} warnings` : ''}${scan?.events ? `, ${scan.events} motion glitch${scan.events === 1 ? '' : 'es'}` : ''}`,
      version: { number: v.number, status: 'rendered' },
      imageUrl,
      check: check || '(the program printed no CHECK)',
      scan,
    };
  } catch (e) {
    if (e instanceof z.ZodError) return err(`bad arguments for build: ${e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`);
    if (e instanceof FontError) return err(`fonts: ${e.message} Nothing was rendered.`);
    if (e instanceof AudioError) return err(`${e.message}\nNothing was rendered.`);
    return err(e instanceof Error ? e.message : String(e));
  }
}

export async function runFrames(rawInput: unknown, ctx: ToolContext): Promise<BuildOutcome> {
  const r = z.object({ beats: z.array(z.number().int().min(1)).min(1), at: z.enum(['hold', 'transition', 'both']).optional() }).safeParse(rawInput ?? {});
  if (!r.success) return err(`bad arguments for frames: ${r.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`);
  const at = r.data.at ?? 'hold';
  const per = at === 'both' ? 2 : 1;
  if (r.data.beats.length * per > 8) return err(`At most 8 images per call (${r.data.beats.length} beats × ${per}).`);
  const v = await latestVersion(ctx.projectId, true);
  if (!v) return err('There is no rendered version yet: build first.');
  const got = await beatFrames(v, r.data.beats, at, 960);
  if (!got.length) return err(`None of those beats is in version ${v.number}.`);
  const parts: ToolPart[] = [{ type: 'text', text: `${got.length} frame(s) of version ${v.number}:` }];
  for (const f of got) parts.push({ type: 'text', text: f.label }, { type: 'image', mediaType: 'image/png', data: f.png.toString('base64') });
  return { parts, isError: false, detail: `${got.length} frames of v${v.number}` };
}

/** Run one of the builder's tools. */
export async function runBuilderTool(name: string, input: unknown, ctx: ToolContext): Promise<BuildOutcome> {
  if (name === 'build') return runBuild(input, ctx);
  if (name === 'frames') return runFrames(input, ctx);
  if (name === 'list_voices') return executeTool('list_voices', input, ctx);
  return err(`There is no tool "${name}" here. Your tools: build, frames, list_voices.`);
}

export function summariseBuilderCall(name: string, input: Record<string, unknown>): string {
  if (name === 'build') {
    const n = Array.isArray(input.edits) ? input.edits.length : 0;
    return `build gen.py${typeof input.code === 'string' ? ` (new, ${input.code.length} chars)` : ''}${n ? ` (${n} edit${n === 1 ? '' : 's'})` : ''}${input.render === false ? ' (check only)' : ''}`;
  }
  if (name === 'frames') {
    const b = Array.isArray(input.beats) ? (input.beats as unknown[]) : [];
    return `frames of beat${b.length === 1 ? '' : 's'} ${b.slice(0, 8).join(', ')}${typeof input.at === 'string' && input.at !== 'hold' ? ` (${input.at})` : ''}`;
  }
  return name;
}
