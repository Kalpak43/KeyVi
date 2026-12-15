import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { RUNTIME_DIR } from '../../kv';

/**
 * The harness's prompts: markdown files in `prompts/` (craft, director, builder, critic) plus the runtime's own
 * `runtime/REFERENCE.md` and one example program from `runtime/examples/`. Read from disk and re-read when a file
 * changes, so editing them changes the agent without a restart. A missing file only drops its section.
 */
const PROMPTS_DIR = path.join(process.cwd(), 'src', 'lib', 'studio', 'harness', 'prompts');

const cache = new Map<string, { mtimeMs: number; text: string }>();
function readCached(file: string): string {
  try {
    const mtimeMs = statSync(file).mtimeMs;
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) return hit.text;
    const text = readFileSync(file, 'utf8').trim();
    cache.set(file, { mtimeMs, text });
    return text;
  } catch {
    return '';
  }
}

export type PromptName = 'craft' | 'director' | 'builder' | 'critic';
export const promptText = (name: PromptName) => readCached(path.join(PROMPTS_DIR, `${name}.md`));

/** Canvas shape from a size: the example programs are named by it (`short_*.py`, `long_*.py`). */
export type Shape = 'short' | 'long' | 'square';
export const shapeOf = (c: { width: number; height: number }): Shape => (c.height > c.width ? 'short' : c.width > c.height ? 'long' : 'square');

/** The kind of video: a promo (ads, launches, announcements, kinetic type) or anything else. */
export type Kind = 'promo' | 'other';
const PROMO = /\b(promo|promotional|ad|ads|advert\w*|commercial|kinetic|announce\w*|launch\w*|trailer|teaser|sizzle|product video)\b/i;
const KINDS = /\b(explainer|data story|tutorial|walkthrough|other)\b/i;
/**
 * The kind: the treatment's format names it ("Promo · Short 1080x1920"); a format without a kind falls back to a
 * keyword in the other texts (the idea, the request).
 */
export function kindOf(format: string | undefined | null, ...texts: (string | undefined | null)[]): Kind {
  if (format && PROMO.test(format)) return 'promo';
  if (format && KINDS.test(format)) return 'other';
  return texts.some((t) => t && PROMO.test(t)) ? 'promo' : 'other';
}

/**
 * One example program: `promo_*` for a promo, else by the canvas shape (`short_*` vertical, `long_*` otherwise; square
 * uses long), then any example that is not a promo, then any.
 */
function example(shape: Shape, kind: Kind): { name: string; text: string } | null {
  const dir = path.join(RUNTIME_DIR, 'examples');
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.py')).sort();
  } catch {
    return null;
  }
  const byShape = shape === 'short' ? 'short_' : 'long_';
  const order = kind === 'promo' ? ['promo_', byShape] : [byShape];
  const name = order.map((pre) => names.find((n) => n.startsWith(pre))).find(Boolean) ?? names.find((n) => !n.startsWith('promo_')) ?? names[0];
  if (!name) return null;
  const text = readCached(path.join(dir, name));
  return text ? { name, text } : null;
}

const join = (sections: string[]) => sections.filter(Boolean).join('\n\n---\n\n');

export function directorSystem(): string {
  return join([promptText('director'), promptText('craft')]);
}

export function criticSystem(): string {
  return join([promptText('critic'), promptText('craft')]);
}

/** builder.md + craft.md + the runtime reference + one example program chosen by the kind and the canvas shape. */
export function builderSystem(shape: Shape, kind: Kind): string {
  const ref = readCached(path.join(RUNTIME_DIR, 'REFERENCE.md'));
  const ex = example(shape, kind);
  return join([
    promptText('builder'),
    promptText('craft'),
    ref ? `THE kv RUNTIME: REFERENCE\n\n${ref}` : '',
    ex ? `AN EXAMPLE PROGRAM (${ex.name}; its shape and style, not its content)\n\n\`\`\`python\n${ex.text}\n\`\`\`` : '',
  ]);
}
