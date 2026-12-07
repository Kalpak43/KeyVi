import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * The house-style kit (kit/s2v_kit.py) and its recipe (kit/RECIPE.md). Every generator can `from s2v_kit import *`
 * (runGenerator adds the file unless the model sent one of the same name), on the MCP route and in Studio alike.
 * Read fresh whenever a file changes: a cached copy made kit edits invisible until a restart.
 */
export const KIT_PATH = 's2v_kit.py';

const files = new Map<string, { mtimeMs: number; text: string }>();
function kitFile(name: string): string {
  const file = path.join(process.cwd(), 'kit', name);
  const mtimeMs = statSync(file).mtimeMs;
  const hit = files.get(name);
  if (hit && hit.mtimeMs === mtimeMs) return hit.text;
  const text = readFileSync(file, 'utf8');
  files.set(name, { mtimeMs, text });
  return text;
}

export function kitSource(): string {
  return kitFile(KIT_PATH);
}

export function recipe(): string {
  return kitFile('RECIPE.md');
}
