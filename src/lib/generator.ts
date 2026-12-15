import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { classify, pathProblem } from './files';
import { z } from 'zod';
import { fontSpecSchema, type FontSpec } from './fonts';
import { importsKit, KIT_PATH, kitSource } from './kit';
import { importsKv, KV_PATH, kvSource } from './kv';

/**
 * Deck generators ("code mode"): the model writes a Python program that builds the deck (helpers for repeated parts,
 * one function per scene's keyframe, loops over states, computed layout) instead of hand-writing every keyframe.
 * The program runs with `python3` in a temp copy of the deck's text files and writes its output with plain open();
 * every file it creates or changes there is its output.
 *
 * Guards, not a hard sandbox: the environment is emptied (no API keys), resource limits cap CPU, memory, file size
 * and processes, a wall-clock timeout kills it, and an audit hook (boot script below) refuses processes, sockets,
 * ctypes, writes outside the folder and reads outside the folder and Python's own library. Audit hooks are not a
 * security boundary against hostile native code; they keep a model's program from reaching the host by accident or
 * by a casual attempt.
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

/** Runs before the generator: limits, the audit hook, then the generator as __main__. */
const BOOT = String.raw`
import os, sys, resource, runpy, sysconfig

root = os.path.realpath(os.getcwd())
gen = sys.argv[1]

def limit(r, v):
    try:
        resource.setrlimit(r, (v, v))
    except (ValueError, OSError):
        pass

limit(resource.RLIMIT_CPU, 40)
limit(resource.RLIMIT_AS, 2 << 30)
limit(resource.RLIMIT_FSIZE, 64 << 20)
limit(resource.RLIMIT_CORE, 0)

lib = set()
for k in ("stdlib", "platstdlib", "purelib", "platlib"):
    p = sysconfig.get_paths().get(k)
    if p:
        lib.add(os.path.realpath(p))
for p in sys.path:
    if p and os.path.isdir(p):
        lib.add(os.path.realpath(p))
lib.discard(os.path.realpath("/"))
READ = [root] + sorted(lib)
DEVICES = {"/dev/null", "/dev/urandom", "/dev/random"}

def inside(p, roots):
    if isinstance(p, int):
        return True
    if isinstance(p, bytes):
        p = os.fsdecode(p)
    p = os.path.realpath(os.path.join(root, os.fspath(p)))
    return p in DEVICES or any(p == r or p.startswith(r + os.sep) for r in roots)

BLOCKED_PREFIXES = ("subprocess.", "os.system", "os.exec", "os.posix_spawn", "os.spawn", "os.fork", "os.forkpty",
                    "os.kill", "os.killpg", "os.putenv", "os.unsetenv", "os.symlink", "os.link", "os.chroot",
                    "os.set", "pty.", "socket.", "ctypes.", "mmap.", "urllib.", "http.", "ftplib.", "smtplib.",
                    "poplib.", "imaplib.", "nntplib.", "telnetlib.", "webbrowser.", "sys.addaudithook",
                    "sys.remote_exec", "cpython.remote_debugger", "_posixsubprocess")
BLOCKED_MODULES = {"ctypes", "_ctypes", "_posixsubprocess", "mmap", "_multiprocessing"}
WRITE_FLAGS = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC
PATH_EVENTS = {"os.remove": 1, "os.rmdir": 1, "os.mkdir": 1, "os.chmod": 1, "os.chown": 1, "os.truncate": 1,
               "os.utime": 1, "shutil.rmtree": 1, "shutil.copyfile": 2, "shutil.copymode": 2, "shutil.copystat": 2,
               "shutil.copytree": 2, "shutil.move": 2, "shutil.chown": 1, "os.rename": 2, "os.replace": 2,
               "os.chdir": 1}

class Refused(PermissionError):
    pass

def hook(event, args):
    if event == "import":
        name = args[0] or ""
        if name.split(".")[0] in BLOCKED_MODULES:
            raise Refused("s2v generator: module '%s' is not available (no processes, sockets or native code)" % name)
        return
    if event.startswith(BLOCKED_PREFIXES):
        raise Refused("s2v generator: '%s' is not allowed (no processes, network or native code)" % event)
    if event == "open":
        p, mode, flags = args
        writing = (mode is not None and any(c in mode for c in "wax+")) or (mode is None and flags & WRITE_FLAGS)
        if writing:
            if not inside(p, [root]):
                raise Refused("s2v generator: writing outside the workspace is not allowed: %r" % (p,))
        elif not inside(p, READ):
            raise Refused("s2v generator: reading outside the workspace is not allowed: %r" % (p,))
        return
    if event in ("os.listdir", "os.scandir", "glob.glob", "os.walk"):
        if args and args[0] is not None and not inside(args[0], READ):
            raise Refused("s2v generator: listing outside the workspace is not allowed: %r" % (args[0],))
        return
    n = PATH_EVENTS.get(event)
    if n:
        for p in args[:n]:
            if p is not None and not isinstance(p, int) and not inside(p, [root]):
                raise Refused("s2v generator: '%s' outside the workspace is not allowed: %r" % (event, p))

for m in list(sys.modules):
    if m.split(".")[0] in BLOCKED_MODULES:
        del sys.modules[m]
import json
calls = {}
def profile(frame, event, arg):
    if event == "call":
        co = frame.f_code
        if co.co_filename.startswith(root) and not co.co_name.startswith("<"):
            k = co.co_name
            calls[k] = calls.get(k, 0) + 1

sys.addaudithook(hook)
sys.argv = [gen]
sys.path.insert(0, root)
sys.setprofile(profile)
try:
    runpy.run_path(os.path.join(root, gen), run_name="__main__")
finally:
    sys.setprofile(None)
    sys.stderr.write("\n@@S2V-CALLS@@" + json.dumps(calls) + "\n")
    sys.stderr.flush()
`;

async function walk(dir: string, base = ''): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(path.join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (e.name !== '__pycache__') out.push(...(await walk(dir, rel)));
    } else if (e.isFile()) out.push(rel);
  }
  return out;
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
  const tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 's2v-gen-')));
  const dir = path.join(tmp, 'ws');
  const scrub = (s: string) => s.split(`${dir}/`).join('').split(dir).join('.').split(`${tmp}/`).join('');
  try {
    await mkdir(dir);
    const before = new Map<string, string>();
    for (const f of inputs) {
      if ((f.encoding ?? 'utf8') !== 'utf8' || Buffer.byteLength(f.content) > MAX_INPUT_FILE_BYTES || pathProblem(f.path)) continue;
      const to = path.join(dir, f.path);
      await mkdir(path.dirname(to), { recursive: true });
      await writeFile(to, f.content);
      before.set(f.path, f.content);
    }
    const boot = path.join(tmp, 'boot.py');
    await writeFile(boot, BOOT);

    const python = process.env.S2V_PYTHON || 'python3';
    const { stdout, stderr, code, timedOut } = await new Promise<{ stdout: string; stderr: string; code: number | null; timedOut: boolean }>(
      (resolve, reject) => {
        const child = spawn(python, ['-I', '-B', boot, genPath], {
          cwd: dir,
          // a fresh environment: none of the platform's keys or settings reach the generator
          env: { NODE_ENV: 'production', PATH: '/usr/local/bin:/usr/bin:/bin', HOME: dir, LANG: 'C.UTF-8', PYTHONHASHSEED: '0', PYTHONIOENCODING: 'utf-8', TZ: 'UTC' },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        let errText = '';
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGKILL');
        }, GENERATOR_TIMEOUT_MS);
        child.stdout.setEncoding('utf8').on('data', (c: string) => {
          if (out.length < Math.max(maxLog, FONTS_LINE_ROOM)) out += c;
        });
        child.stderr.setEncoding('utf8').on('data', (c: string) => {
          errText += c;
          if (errText.length > 60_000) errText = errText.slice(-60_000); // keep the tail: the traceback end and the call counts
        });
        child.on('error', (e) => {
          clearTimeout(timer);
          reject(new GeneratorError(`could not start ${python}: ${e.message}`));
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          resolve({ stdout: out, stderr: errText, code, timedOut });
        });
      },
    );
    const logs = scrub(stdout).slice(0, maxLog);
    // the boot script writes the call counts on one marked line; the traceback (if any) can come after it
    let calls: Record<string, number> = {};
    const errOut = stderr.replace(/\n?@@S2V-CALLS@@(.*)\n?/, (_, json: string) => {
      try {
        calls = JSON.parse(json) as Record<string, number>;
      } catch {
        /* no counts */
      }
      return '\n';
    });
    const printed = logs.trim() ? `\n\nprinted:\n${logs.trimEnd()}` : '';
    if (timedOut) throw new GeneratorError(`generator ${genPath} did not finish within ${GENERATOR_TIMEOUT_MS / 1000} s (an endless loop?); nothing was written.${printed}`);
    if (code !== 0) {
      // drop the runner's own frames (boot.py, runpy) so the traceback starts at the generator
      const tb = scrub(errOut.trim())
        .split('\n')
        .filter((l) => !/^\s*File "(?:boot\.py|<frozen runpy>)"/.test(l));
      // the traceback's tail names the error and the line in the generator
      const tail = tb.length > 25 ? ['…', ...tb.slice(-25)] : tb;
      throw new GeneratorError(`generator ${genPath} failed (exit ${code}); nothing was written.\n${tail.join('\n') || '(no error output)'}${printed}`);
    }

    const files: GeneratedFile[] = [];
    let total = 0;
    let unchanged = 0;
    for (const rel of await walk(dir)) {
      if (rel.endsWith('.py') || rel.endsWith('.pyc')) continue;
      const prob = pathProblem(rel);
      if (prob) throw new GeneratorError(`generator ${genPath} wrote a bad path "${rel}": ${prob}. Nothing was written.`);
      const bytes = await readFile(path.join(dir, rel));
      const text = classify(rel) === 'source' ? bytes.toString('utf8') : null;
      if (text !== null && before.get(rel) === text) {
        unchanged++; // unchanged input
        continue;
      }
      total += bytes.length;
      files.push(text !== null ? { path: rel, content: text, encoding: 'utf8' } : { path: rel, content: bytes.toString('base64'), encoding: 'base64' });
    }
    if (files.length === 0 && unchanged > 0) throw new GeneratorError(`generator ${genPath} wrote exactly the same files as before: the change did nothing to the video. Change what is on screen (elements, beats, lines), then generate again.${printed}`);
    if (files.length === 0) throw new GeneratorError(`generator ${genPath} ran but created or changed no files: it must write the deck with open(path, "w").${printed}`);
    if (files.length > MAX_OUTPUT_FILES) throw new GeneratorError(`generator ${genPath} wrote ${files.length} files (limit ${MAX_OUTPUT_FILES}); nothing was written.`);
    if (total > MAX_OUTPUT_BYTES) throw new GeneratorError(`generator ${genPath} wrote ${total} bytes (limit ${MAX_OUTPUT_BYTES}); nothing was written.`);
    const code_ = inputs.filter((f) => f.path.endsWith('.py') && f.path !== KIT_PATH && f.path !== KV_PATH).map((f) => f.content);
    return { files, logs, seconds: (Date.now() - started) / 1000, check: generatorCheck(genPath, code_, files, calls), fonts: printedFonts(stdout) };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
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
