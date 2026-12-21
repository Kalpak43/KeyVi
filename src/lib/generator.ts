import { classify, pathProblem } from './files';
import { z } from 'zod';
import { env } from './env';
import { fontSpecSchema, type FontSpec } from './fonts';
import { importsKit, KIT_PATH, kitSource } from './kit';
import { importsKv, KV_PATH, kvSource } from './kv';

/**
 * Deck generators ("code mode"): the model writes a Python program that builds the deck (helpers for repeated parts,
 * one function per scene's keyframe, loops over states, computed layout) instead of hand-writing every keyframe.
 * The program runs in a temp copy of the deck's text files and writes its output with plain open(); every file it
 * creates or changes there is its output.
 *
 * Generated code never runs in this process or on this machine: the Python runner (services/pyrunner, GENERATOR_URL,
 * docs/HOSTING.md "Contract 3") runs it as a separate service that holds no credentials. There it gets a fixed, empty
 * environment, resource limits on CPU, memory, file size and processes, a wall-clock timeout, and an audit hook
 * (services/pyrunner/boot.py) that refuses processes, sockets, ctypes, writes outside the folder and reads outside the
 * folder and Python's own library. This module decides what to send (kit, kv runtime), checks what comes back and
 * words the errors for the model.
 */

export const GENERATOR_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_FILES = 300;
const MAX_OUTPUT_BYTES = 40_000_000;
const MAX_INPUT_FILE_BYTES = 4_000_000;
const MAX_LOG_CHARS = 4_000;   // the kit prints its summary, PICTURE CHECK and LAYOUT warnings
/** stdout kept for the fonts line even when the log shown is short (kv prints it after a long CHECK) */
const FONTS_LINE_ROOM = 40_000;

export const GENERATOR_HELP =
  'The generator is a Python 3 program (a .py file in the workspace, e.g. gen.py) that builds the deck: it writes deck.html (and subdecks/*.html, CSS…) with plain open(path, "w") at the paths the deck uses, relative to the workspace root. It may import other .py files of the workspace and read its text files (JSON data…); standard library only. It cannot start processes, use the network, or touch files outside the workspace; 30 s limit. Every file it creates or changes becomes part of the workspace. print() output (first 2,000 characters) is returned: print a one-line summary such as "62 keyframes, 95 s".';

export interface GeneratorInput {
  path: string;
  content: string;
  encoding?: 'utf8' | 'base64';
}
export interface GeneratedFile {
  path: string;
  /** utf8 text for source files, base64 otherwise */
  content: string;
  encoding: 'utf8' | 'base64';
}
export interface GeneratorRun {
  files: GeneratedFile[];
  logs: string;
  /** GENERATOR CHECK lines for the model: size, keyframes, expansion and what to fold into helpers and data */
  check: string;
  seconds: number;
  /** the fonts the kit printed ("fonts for render: [...]"); the render adds them to the fonts the model named */
  fonts: FontSpec[];
}
export class GeneratorError extends Error {}

/** The last "fonts for render: [...]" line the kit printed (read from the whole output, not the shortened log). */
function printedFonts(stdout: string): FontSpec[] {
  const m = [...stdout.matchAll(/^fonts for render: (\[.*\])\s*$/gm)].pop();
  if (!m) return [];
  try {
    const r = z.array(fontSpecSchema).safeParse(JSON.parse(m[1]!));
    return r.success ? r.data : [];
  } catch {
    return [];
  }
}

/** Run the generator at `genPath` among `inputs` and return the files it created or changed. Throws GeneratorError with a message for the model. */
export async function runGenerator(genPath: string, inputs: GeneratorInput[], opts: { maxLog?: number } = {}): Promise<GeneratorRun> {
  const maxLog = opts.maxLog ?? MAX_LOG_CHARS;
  const problem = pathProblem(genPath);
  if (problem) throw new GeneratorError(`bad generator path "${genPath}": ${problem}`);
  if (!genPath.endsWith('.py')) throw new GeneratorError(`the generator must be a Python file ending in .py (got "${genPath}")`);
  if (!inputs.some((f) => f.path === genPath)) throw new GeneratorError(`generator "${genPath}" is not in the workspace; write it first.`);
  // the house-style kit is importable by every generator (MCP and Studio); a file of the same name in the inputs wins
  // legacy: a gen.py written with the old kit still gets it (new generators are free Python and never import it)
  if (!inputs.some((f) => f.path === KIT_PATH) && inputs.some((f) => f.path.endsWith('.py') && importsKit(f.content))) inputs = [...inputs, { path: KIT_PATH, content: kitSource() }];
  // the kv runtime (runtime/kv.py, the Studio harness): added when a program imports it; a workspace kv.py wins
  if (!inputs.some((f) => f.path === KV_PATH) && inputs.some((f) => f.path.endsWith('.py') && importsKv(f.content))) {
    const kv = kvSource();
    if (kv === null) throw new GeneratorError('the program imports kv, but the kv runtime (runtime/kv.py) is not installed on this server.');
    inputs = [...inputs, { path: KV_PATH, content: kv }];
  }

  const started = Date.now();
  // text files only (assets stay here); a later file of the same path replaces an earlier one, as on a disk
  const send = new Map<string, string>();
  for (const f of inputs) {
    if ((f.encoding ?? 'utf8') !== 'utf8' || Buffer.byteLength(f.content) > MAX_INPUT_FILE_BYTES || pathProblem(f.path)) continue;
    send.set(f.path, f.content);
  }

  const res = await callRunner({
    generator: genPath,
    files: [...send].map(([path, content]) => ({ path, content })),
    timeout_ms: GENERATOR_TIMEOUT_MS,
    max_stdout: Math.max(maxLog, FONTS_LINE_ROOM),
    max_files: MAX_OUTPUT_FILES,
    max_bytes: MAX_OUTPUT_BYTES,
  });
  const stdout = res.stdout;
  const logs = stdout.slice(0, maxLog);
  const calls = res.calls;
  const printed = logs.trim() ? `\n\nprinted:\n${logs.trimEnd()}` : '';
  if (res.timed_out) throw new GeneratorError(`generator ${genPath} did not finish within ${GENERATOR_TIMEOUT_MS / 1000} s (an endless loop?); nothing was written.${printed}`);
  if (res.exit_code !== 0) {
    // drop the runner's own frames (boot.py, runpy) so the traceback starts at the generator
    const tb = res.stderr
      .trim()
      .split('\n')
      .filter((l) => !/^\s*File "(?:boot\.py|<frozen runpy>)"/.test(l));
    // the traceback's tail names the error and the line in the generator
    const tail = tb.length > 25 ? ['…', ...tb.slice(-25)] : tb;
    throw new GeneratorError(`generator ${genPath} failed (exit ${res.exit_code}); nothing was written.\n${tail.join('\n') || '(no error output)'}${printed}`);
  }

  for (const f of res.files) {
    const prob = pathProblem(f.path);
    if (prob) throw new GeneratorError(`generator ${genPath} wrote a bad path "${f.path}": ${prob}. Nothing was written.`);
  }
  const unchanged = res.unchanged;
  const count = res.files.length;
  const total = res.files.reduce((n, f) => n + f.size, 0);
  if (count === 0 && unchanged > 0) throw new GeneratorError(`generator ${genPath} wrote exactly the same files as before: the change did nothing to the video. Change what is on screen (elements, beats, lines), then generate again.${printed}`);
  if (count === 0) throw new GeneratorError(`generator ${genPath} ran but created or changed no files: it must write the deck with open(path, "w").${printed}`);
  if (count > MAX_OUTPUT_FILES) throw new GeneratorError(`generator ${genPath} wrote ${count} files (limit ${MAX_OUTPUT_FILES}); nothing was written.`);
  if (total > MAX_OUTPUT_BYTES) throw new GeneratorError(`generator ${genPath} wrote ${total} bytes (limit ${MAX_OUTPUT_BYTES}); nothing was written.`);
  if (res.omitted) throw new GeneratorError(`generator ${genPath} wrote too much (${count} files, ${total} bytes); nothing was written.`);

  const files: GeneratedFile[] = res.files.map((f) => {
    const content = f.content ?? '';
    return classify(f.path) === 'source'
      ? { path: f.path, content: Buffer.from(content, 'base64').toString('utf8'), encoding: 'utf8' }
      : { path: f.path, content, encoding: 'base64' };
  });
  const code_ = inputs.filter((f) => f.path.endsWith('.py') && f.path !== KIT_PATH && f.path !== KV_PATH).map((f) => f.content);
  return { files, logs, seconds: (Date.now() - started) / 1000, check: generatorCheck(genPath, code_, files, calls), fonts: printedFonts(stdout) };
}

/** What services/pyrunner answers to POST /run (docs/HOSTING.md, Contract 3). */
const runnerResultSchema = z.object({
  ok: z.literal(true),
  exit_code: z.number().int().nullable(),
  timed_out: z.boolean(),
  seconds: z.number(),
  stdout: z.string(),
  stderr: z.string(),
  calls: z.record(z.string(), z.number()),
  files: z.array(z.object({ path: z.string(), size: z.number().int().nonnegative(), content: z.string().optional() })),
  unchanged: z.number().int().nonnegative(),
  omitted: z.boolean().optional(),
});
type RunnerResult = z.infer<typeof runnerResultSchema>;

/** Room above the generator's own timeout: waiting for a free runner slot (up to 30 s), upload, start-up, the answer. */
const RUNNER_SLACK_MS = 45_000;

/** POST the workspace to the Python runner. Transport and runner failures become GeneratorErrors naming GENERATOR_URL. */
async function callRunner(body: {
  generator: string;
  files: { path: string; content: string }[];
  timeout_ms: number;
  max_stdout: number;
  max_files: number;
  max_bytes: number;
}): Promise<RunnerResult> {
  const url = `${env.generatorUrl}/run`;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (env.generatorToken) headers.authorization = `Bearer ${env.generatorToken}`;
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(body.timeout_ms + RUNNER_SLACK_MS) });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    const why = err.name === 'TimeoutError' ? `no answer within ${(body.timeout_ms + RUNNER_SLACK_MS) / 1000} s` : (err.cause?.code ?? err.cause?.message ?? err.message);
    throw new GeneratorError(`the Python runner that executes generators is unreachable at ${env.generatorUrl} (${why}); check GENERATOR_URL and that services/pyrunner is running. The generator did not run.`);
  }
  const text = await res.text();
  if (res.status === 503) throw new GeneratorError('the Python runner is busy with other generators; try again in a moment. The generator did not run.');
  if (res.status === 401) throw new GeneratorError(`the Python runner at ${env.generatorUrl} refused this server (401): GENERATOR_TOKEN does not match its PYRUNNER_TOKEN. The generator did not run.`);
  if (!res.ok) {
    let msg = text.slice(0, 300);
    try {
      msg = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? msg;
    } catch {
      /* not JSON */
    }
    throw new GeneratorError(`the Python runner at ${env.generatorUrl} (GENERATOR_URL) answered ${res.status}: ${msg}. The generator did not run.`);
  }
  let parsed: ReturnType<typeof runnerResultSchema.safeParse>;
  try {
    parsed = runnerResultSchema.safeParse(JSON.parse(text));
  } catch {
    throw new GeneratorError(`the Python runner at ${env.generatorUrl} (GENERATOR_URL) sent an answer that is not JSON; is GENERATOR_URL pointing at services/pyrunner?`);
  }
  if (!parsed.success) throw new GeneratorError(`the Python runner at ${env.generatorUrl} (GENERATOR_URL) sent an unexpected answer; is GENERATOR_URL pointing at services/pyrunner?`);
  return parsed.data;
}

const kb = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)} KB` : `${(n / 1000).toFixed(1)} KB`);

/**
 * How well the generator compresses the deck, and what to fold into helpers and data. Functions that ran exactly once
 * (counted while it ran) usually mean one function per keyframe; literal tags mean hand-typed markup; a deck that is
 * not several times the code's size means most of the code is typed-out content.
 */
export function generatorCheck(genPath: string, sources: string[], files: GeneratedFile[], calls: Record<string, number>): string {
  const code = sources.join('\n');
  const html = files.filter((f) => f.encoding === 'utf8' && /\.html?$/i.test(f.path));
  const out = html.reduce((n, f) => n + f.content.length, 0);
  const keyframes = html.filter((f) => !f.path.startsWith('subdecks/')).reduce((n, f) => n + (f.content.match(/<section\b[^>]*\bdata-slide\b/gi)?.length ?? 0), 0);
  const ratio = code.length ? out / code.length : 0;
  const lines = [
    `GENERATOR CHECK: ${genPath}${sources.length > 1 ? ` (+${sources.length - 1} more .py)` : ''} ${kb(code.length)}, ${code.split('\n').length} lines -> ${keyframes} keyframes, ${kb(out)} of HTML (${ratio.toFixed(1)}x the code).`,
  ];
  const defined = [...code.matchAll(/^[ \t]*def[ \t]+([A-Za-z_]\w*)/gm)].map((m) => m[1]);
  const once = [...new Set(defined)].filter((n) => calls[n] === 1);
  const never = [...new Set(defined)].filter((n) => !calls[n]);
  const tags = (code.match(/<(?:div|span|p|svg|path|section|h\d)\b/gi) ?? []).length;
  const styles = (code.match(/\bstyle\s*=/gi) ?? []).length;
  if (once.length >= 3)
    lines.push(`- ${once.length} functions ran exactly once (${once.slice(0, 8).join(', ')}${once.length > 8 ? ', …' : ''}): that is one function per keyframe or scene step. Replace them with one scene function of a state plus a list of states.`);
  if (never.length) lines.push(`- ${never.length} functions never ran (${never.slice(0, 6).join(', ')}): delete them.`);
  if (tags > 15) lines.push(`- ${tags} literal tags and ${styles} style= in the code: markup that repeats belongs in the element helper, content in data.`);
  if (ratio < 3 && keyframes > 3) lines.push(`- The deck is only ${ratio.toFixed(1)}x the code: most of the code is typed-out content. Move repetition into helpers, loops and data until the deck is many times the code.`);
  if (lines.length === 1) lines.push('- Compact: nothing to fold.');
  return lines.join('\n');
}

/** A few lines for the model: what the generator wrote, and what it printed. */
export function generatorReport(genPath: string, run: GeneratorRun): string {
  const size = (f: GeneratedFile) => (f.encoding === 'utf8' ? Buffer.byteLength(f.content) : Math.floor((f.content.length * 3) / 4));
  const list = run.files.slice(0, 12).map((f) => `${f.path} (${size(f)} bytes)`);
  if (run.files.length > 12) list.push(`… ${run.files.length - 12} more`);
  return `generator ${genPath} ran in ${run.seconds.toFixed(1)} s and wrote ${run.files.length} file${run.files.length === 1 ? '' : 's'}: ${list.join(', ')}${
    run.logs.trim() ? `\nprinted: ${run.logs.trimEnd()}` : ''
  }\n${run.check}`;
}

/** The deck files with the generator's output added (a generated file replaces one at the same path). */
export function withGenerated<T extends GeneratorInput>(files: T[], run: GeneratorRun): (T | GeneratedFile)[] {
  const generated = new Set(run.files.map((f) => f.path));
  return [...files.filter((f) => !generated.has(f.path)), ...run.files];
}
