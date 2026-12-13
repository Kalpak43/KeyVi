import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { catalogueLine, listEffects } from './effects';

/**
 * How to write gen.py freely (docs/video-pipeline/generator-guide.md): the deck, which s2v tool makes which motion, a
 * timeline pattern, layout, timing, sound and storyboard drafts. Shared by the Studio agent and MCP's get_video_recipe.
 * Read fresh whenever the file changes, so editing it changes the agents without a restart.
 */
const FILE = path.join(process.cwd(), 'docs', 'video-pipeline', 'generator-guide.md');
let cache: { mtimeMs: number; text: string } | null = null;

export function generatorGuide(): string {
  try {
    const mtimeMs = statSync(FILE).mtimeMs;
    if (cache?.mtimeMs !== mtimeMs) cache = { mtimeMs, text: readFileSync(FILE, 'utf8').trim() };
    return cache.text;
  } catch {
    return cache?.text ?? '';
  }
}

/** The approved effects as prompt lines ("- name@N: what it does. Params: ..."); empty without a database or effects. */
export async function effectsCatalogue(): Promise<string> {
  try {
    const list = await listEffects();
    return list.length
      ? `THE EFFECTS LIBRARY (data-effect="name" on an element, params as data-effect-params='{...}'; the platform expands them into markup and CSS)\n\n${list.map((e) => `- ${catalogueLine(e)}`).join('\n')}`
      : '';
  } catch {
    return '';
  }
}
