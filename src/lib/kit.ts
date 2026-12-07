import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * The kit (kit/s2v_kit.py) and its recipe (kit/RECIPE.md). Every generator can `from s2v_kit import *`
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

/** The recipe plus one complete example video (kit/EXAMPLE.py): models copy a worked example more than they follow rules. */
export function recipeWithExample(): string {
  return `${recipe()}\n\n## A complete example\nA whole Short made this way. Copy its craft (one world, pictograms, packets that travel, copies that come out of their source, a push-in, almost no words, the frame filled), not its topic or look.\n\n\`\`\`python\n${kitFile('EXAMPLE.py').trim()}\n\`\`\``;
}

/** The kit's pictogram names (the keys of ICONS in s2v_kit.py), for the planner. */
export function iconNames(): string[] {
  const src = kitSource();
  const start = src.indexOf('ICONS = {');
  if (start < 0) return [];
  const body = src.slice(start, src.indexOf('\n}', start));
  return [...body.matchAll(/^\s+"([a-z_]+)":/gm)].map((m) => m[1]!);
}
