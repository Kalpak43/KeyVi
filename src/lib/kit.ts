import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * LEGACY. The old building-block kit (kit/s2v_kit.py). Agents no longer use it: they write gen.py freely (see
 * docs/video-pipeline/generator-guide.md). It is still added to a generator run when an older gen.py imports it, so
 * videos made with it can still be changed. Read fresh whenever the file changes.
 */
export const KIT_PATH = 's2v_kit.py';

let cache: { mtimeMs: number; text: string } | null = null;
export function kitSource(): string {
  const file = path.join(process.cwd(), 'kit', KIT_PATH);
  const mtimeMs = statSync(file).mtimeMs;
  if (cache?.mtimeMs !== mtimeMs) cache = { mtimeMs, text: readFileSync(file, 'utf8') };
  return cache.text;
}

/** A generator that still imports the kit (`from s2v_kit import ...` / `import s2v_kit`). */
export const importsKit = (code: string) => /^\s*(from\s+s2v_kit\s+import|import\s+s2v_kit\b)/m.test(code);
