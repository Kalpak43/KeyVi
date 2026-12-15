import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * The kv runtime (`runtime/kv.py`): the Python module the Studio harness's builder writes videos with
 * (`from kv import *`). It is added to a generator run as `kv.py` when a program imports it (src/lib/generator.ts),
 * in Studio and over MCP. Read fresh whenever the file changes.
 */
export const KV_PATH = 'kv.py';
export const RUNTIME_DIR = path.join(process.cwd(), 'runtime');

let cache: { mtimeMs: number; text: string } | null = null;

/** The runtime's source, or null when runtime/kv.py is missing. */
export function kvSource(): string | null {
  const file = path.join(RUNTIME_DIR, KV_PATH);
  try {
    const mtimeMs = statSync(file).mtimeMs;
    if (cache?.mtimeMs !== mtimeMs) cache = { mtimeMs, text: readFileSync(file, 'utf8') };
    return cache.text;
  } catch {
    return null;
  }
}

/** A program that uses the runtime (`from kv import ...` / `import kv`). */
export const importsKv = (code: string) => /^\s*(from\s+kv\s+import\b|import\s+kv\b)/m.test(code);
